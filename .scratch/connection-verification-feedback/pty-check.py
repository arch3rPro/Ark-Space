import importlib.util
import pathlib
import tempfile
import json
import fcntl
import pty
import select
import struct
import termios
import sys

root = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('setupcheck', root / 'scripts/setup-pty-check.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
for name in ['fcntl', 'pty', 'select', 'struct', 'termios']:
    setattr(m, name, globals()[name])
entry = pathlib.Path(sys.argv[1]).absolute() if len(sys.argv) > 1 else root / 'dist/cli/main.js'
results = []
with tempfile.TemporaryDirectory(prefix='arks-verification-feedback-') as temporary:
    base = pathlib.Path(temporary)
    for language, outcome in [('en', 'success'), ('zh', 'success'), ('en', 'failure')]:
        home = base / (language + '-' + outcome)
        trace = base / ('trace-' + language + '-' + outcome)
        m.prepare(entry, home, trace, 1)
        config = json.loads((home / 'config.json').read_text())
        config.setdefault('connections', {})['nitter'] = {'baseUrl': 'http://127.0.0.1:9', 'apiKeyRef': 'env:ARKSPACE_NITTER_API_TOKEN'}
        (home / 'config.json').write_text(json.dumps(config))
        credentials = json.loads((home / 'credentials.json').read_text())
        credentials['values']['ARKSPACE_NITTER_API_TOKEN'] = m.KEY
        (home / 'credentials.json').write_text(json.dumps(credentials))
        before = m.fingerprint(home)
        session = m.Session(entry, home, trace, columns=100, service='nitter', language=language,
            extra_env={'NODE_OPTIONS': '--import=' + pathlib.Path(__file__).resolve().with_name('fixture.mjs').as_uri(), 'ARKS_FEEDBACK_FIXTURE': outcome})
        try:
            session.wait('验证连接' if language == 'zh' else 'verify connection')
            session.send('\x1b[B\x1b[B\r\x1b[C\r')
            expected = ('连接已验证' if language == 'zh' else 'Connection verified') if outcome == 'success' else 'Verification failed: auth'
            session.wait(expected)
            picture = session.screen()
            result_rows = [line for line in picture.splitlines() if expected in line]
            assert result_rows and all(line.index(expected) > 22 for line in result_rows), 'feedback belongs to right content pane'
            assert expected not in picture.splitlines()[-1], 'footer contains navigation rather than verification results'
            assert '未验证连接' not in picture and '不代表已通过联网验证' not in picture
            assert 'locally ready (not probed)' not in picture
            assert trace.read_text().splitlines() == ['/api/v1/health', '/api/v1/tools']
            assert m.fingerprint(home) == before, 'verification evidence must not write local files'
            if outcome == 'success':
                assert ('验证成功 / ' if language == 'zh' else 'Verified / ') in picture
                session.send('\t')             # content -> menu
                session.send('\x1b[B')        # Social -> Knowledge
                session.send('\x1b[A')        # Knowledge -> Social
                session.send('\r')
                session.wait(expected)
                assert expected in session.screen(), 'navigation retains verification evidence'
            else:
                assert 'HTTP 401' in picture and 'Connection verified' not in picture
            results.append({'language': language, 'outcome': outcome, 'status': 'passed'})
        finally:
            session.finish([])
print(json.dumps({'status': 'passed', 'scenarios': results, 'terminalChecks': len(m.checks)}))
