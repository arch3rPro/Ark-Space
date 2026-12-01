#!/usr/bin/env python3
"""ArkSpace MIT; adapted from repository-owned setup PTY fixtures, not external code.
Linux real PTY qualification for the v2 workbench (ADR 0023/0024) only.
No scratch imports, services, or real credentials. Grid reconstruction mirrors the
differential renderer: assertions read the visible terminal picture, not escape spew.
"""
import argparse
import hashlib
import json
import os
import pathlib
import re
import signal
import subprocess
import sys
import tempfile
import time

KEY = 'synthetic-pty?credential-only'
ANSI = re.compile(r'\x1b\[(\??)([\d;]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|([^\x1b]+|\x1b)')
checks = []


def check(name, condition):
    if not condition:
        raise AssertionError(name)
    checks.append(name)


def fingerprint(home):
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
            for p in home.iterdir() if p.is_file()}


def environment(home, trace):
    # Deliberate allowlist: no inherited keys, NODE_OPTIONS, proxies or user config.
    return {'PATH': os.environ.get('PATH', '/usr/bin:/bin'), 'HOME': str(home),
            'XDG_CONFIG_HOME': str(home), 'ARKSPACE_HOME': str(home),
            'TMPDIR': str(home), 'TERM': 'xterm-256color', 'LANG': 'C.UTF-8',
            'NO_COLOR': '1', 'ARKS_SETUP_FIXTURE_TRACE': str(trace),
            'NODE_OPTIONS': '--import=' + pathlib.Path(__file__).with_name('setup-pty-fetch-fixture.mjs').as_uri()}


class Grid:
    """Terminal picture reconstructed from the differential output stream."""

    def __init__(self, rows, columns):
        self.rows, self.columns, self.raw = rows, columns, b''

    def feed(self, data):
        self.raw += data

    def text(self):
        scr = [[' '] * self.columns for _ in range(self.rows)]
        row = col = 0
        for m in ANSI.finditer(self.raw.decode('utf-8', errors='replace')):
            if m.group(3):
                if m.group(1):
                    continue
                ps = [int(x) for x in m.group(2).split(';') if x]
                cmd = m.group(3)
                if cmd == 'H':
                    row = (ps[0] - 1 if ps else 0)
                    col = (ps[1] - 1) if len(ps) > 1 else 0
                elif cmd == 'J':
                    scr = [[' '] * self.columns for _ in range(self.rows)]
                elif cmd == 'K':
                    scr[row][col:] = [' '] * (self.columns - col)
            elif m.group(4):
                for ch in m.group(4):
                    if ch == '\x1b':
                        pass
                    elif ch == '\r':
                        col = 0
                    elif ch == '\n':
                        row = min(row + 1, self.rows - 1)
                        col = 0
                    elif ord(ch) < 32:
                        pass
                    else:
                        if 0 <= row < self.rows and 0 <= col < self.columns:
                            scr[row][col] = ch
                            col += 1
        return '\n'.join(''.join(r).rstrip() for r in scr)


class Session:
    def __init__(self, entry, home, trace, rows=24, columns=80, language='en', service=None, kitty=False, extra_env=None):
        self.kitty = kitty
        self.kitty_answered = False
        self.master, self.slave = pty.openpty()
        self.process = None
        self.grid = Grid(rows, columns)
        self.original = termios.tcgetattr(self.slave)
        try:
            command = [str(entry)] if entry.name == 'arks' else ['node', str(entry)]
            argv = ['setup'] + ([service] if service else []) + ['--lang', language]
            fcntl.ioctl(self.slave, termios.TIOCSWINSZ, struct.pack('HHHH', rows, columns, 0, 0))
            env = environment(home, trace)
            env.update(extra_env or {})
            if kitty:
                env['PI_PROGRAM_STATUS'] = '0'  # keep negotiation to the keyboard-protocol query only
            self.process = subprocess.Popen(command + argv,
                stdin=self.slave, stdout=self.slave, stderr=self.slave,
                env=env, cwd=home, start_new_session=True)
        except BaseException:
            os.close(self.master)
            os.close(self.slave)
            raise

    @property
    def proc(self):
        assert self.process is not None
        return self.process

    def read(self, duration=0.12):
        until = time.monotonic() + duration
        while time.monotonic() < until:
            if select.select([self.master], [], [], min(0.03, max(0, until - time.monotonic())))[0]:
                try:
                    data = os.read(self.master, 65536)
                except OSError:
                    break
                if not data:
                    break
                self.grid.feed(data)
                if self.kitty and not self.kitty_answered and b'\x1b[?u' in self.grid.raw:
                    # answer the kitty push like a flags-7 terminal, then the trailing DA1 query
                    self.kitty_answered = True
                    os.write(self.master, b'\x1b[?7u\x1b[?1;2c')
        return self.screen()

    def key(self, press, release):
        """Send a press and its kitty release event back to back, like flag-2 terminals do."""
        self.send(press + release)

    def screen(self):
        return self.grid.text()

    def send(self, keys, delay=0.18):
        # Each control sequence is a separate raw write, not a multi-command paste.
        if isinstance(keys, str):
            tokens = re.findall(r'\x1b\[[0-9;]*[A-Za-z~]|[\x00-\x1f\x7f]', keys)
            if len(tokens) > 1 and ''.join(tokens) == keys:
                for token in tokens:
                    self.send(token, 0.08)
                return self.read(delay)
        os.write(self.master, keys.encode() if isinstance(keys, str) else keys)
        return self.read(delay)

    def until(self, probe, description, timeout=6):
        assert self.process is not None
        deadline = time.monotonic() + timeout
        while not probe() and time.monotonic() < deadline:
            self.read(0.05)
            if self.process.poll() is not None:
                break
        if not probe():
            raise AssertionError('Timed out: ' + description + '\n' + self.screen())

    def wait(self, text):
        self.until(lambda: text in self.screen(), text)

    def finish(self, typed_secrets, revealed=False):
        assert self.process is not None
        try:
            if self.process.poll() is None:
                self.send('\x03')
            try:
                self.process.wait(timeout=4)
            except subprocess.TimeoutExpired:
                os.killpg(self.process.pid, signal.SIGKILL)
                self.process.wait()
                raise AssertionError('CLI cleanup deadline exceeded') from None
            self.read()
            flags = termios.ICANON | termios.ECHO
            check('terminal canonical/echo restored', termios.tcgetattr(self.slave)[3] & flags == self.original[3] & flags)
            raw = self.grid.raw
            check('alternate screen, cursor, mouse and paste restored', all(s.encode() in raw for s in ['\x1b[?1049l', '\x1b[?25h', '\x1b[?1000l', '\x1b[?1003l', '\x1b[?2004l']))
            for secret in typed_secrets + [KEY + '-b']:
                check('secret/hostile body absent from output stream', secret.encode() not in raw)
            if not revealed:
                check('no synthetic secret in terminal history', KEY.encode() not in raw)
        finally:
            if self.process.poll() is None:
                os.killpg(self.process.pid, signal.SIGKILL)
                self.process.wait()
            os.close(self.master)
            os.close(self.slave)


def prepare(entry, home, trace, count):
    home.mkdir(mode=0o700)
    trace.write_text('')
    command = [str(entry)] if entry.name == 'arks' else ['node', str(entry)]
    result = subprocess.run(command + ['setup'], cwd=home, env=environment(home, trace),
                            capture_output=True, timeout=10)
    check('non-TTY real entry initializes owned configuration offline', result.returncode == 0 and trace.read_text() == '')
    try:
        config = json.loads((home / 'config.json').read_text())
    except (OSError, ValueError):
        raise AssertionError('Real entry did not create valid owned config') from None
    variables = ['EXA_API_KEY'] + [f'EXA_API_KEY_{n}' for n in range(1, count)]
    config['providers']['exa']['enabled'] = True
    config['providers']['exa']['keyRefs'] = ['env:' + v for v in variables]
    (home / 'config.json').write_text(json.dumps(config))
    values = [KEY] + [KEY + '-' + c for c in 'bcd'[:count - 1]]
    credentials = home / 'credentials.json'
    credentials.write_text(json.dumps({'version': 1, 'values': dict(zip(variables, values, strict=True))}))
    credentials.chmod(0o600)


def run(entry):
    with tempfile.TemporaryDirectory(prefix='arks-setup-pty-') as temporary:
        base = pathlib.Path(temporary)
        trace = base / 'attempts.txt'

        # ---- empty standalone setup offers goals without configuring a service ----
        home = base / 'goals'
        prepare(entry, home, trace, 1)
        (home / 'credentials.json').unlink()
        before = fingerprint(home)
        session = Session(entry, home, trace, columns=100)
        try:
            session.wait('What would you like to set up?')
            check('empty standalone entry offers four outcome goals with Cancel selected', all(x in session.screen() for x in ['> Cancel', 'Web retrieval', 'Read X', 'WeKnora', 'UseGPT artifacts']))
            session.send('\r')
            session.wait('[SearXNG]')
            check('default goal cancel writes nothing and sends no request', fingerprint(home) == before and trace.read_text() == '')
            session.send('g\x1b[B\x1b[B\r')
            session.wait('API token')
            check('X goal routes to Nitter with capability and next-step guidance', 'Supports: X search' in session.screen() and 'Next: Select the endpoint' in session.screen())
            session.send('g\x1b[B\x1b[B\x1b[B\r')
            session.wait('default knowledge base')
            check('knowledge goal routes to WeKnora managed retrieval guidance', 'knowledge-base list/detail' in session.screen())
            session.send('g\x1b[B\x1b[B\x1b[B\x1b[B\r')
            session.wait('Artifact Hub')
            check('artifact goal explains required settings without starting services', 'Read reports and files' in session.screen() and 'Set Tunnel ID and API key' in session.screen())
            session.send('g\x1b[B\r')
            session.wait('[SearXNG]')
            session.send('\x1b[C')
            check('web goal leaves provider choice on the strip', 'TAVILY_API_KEY' in session.screen() and 'site mapping/crawling' in session.screen())
            check('all goal selections preserve files, enablement and order offline', fingerprint(home) == before and trace.read_text() == '')
        finally:
            session.finish([])

        home = base / 'goals-deep-link'
        prepare(entry, home, trace, 1)
        (home / 'credentials.json').unlink()
        session = Session(entry, home, trace, columns=100, service='weknora')
        try:
            session.wait('verify connection')
            check('empty explicit deep link skips automatic goals', 'What would you like' not in session.screen() and 'API endpoint' in session.screen())
        finally:
            session.finish([])

        # ---- main English session: six contexts, keys, tests, instances, order, exit ----
        home = base / 'en'
        prepare(entry, home, trace, 2)
        session = Session(entry, home, trace)
        try:
            session.wait('[SearXNG]')
            first = session.screen().splitlines()[0]
            check('top strip carries the four engines plus the order tab', all('[' + n + ']' in first for n in ['Exa', 'Tavily', 'Firecrawl', 'SearXNG', 'Order']) and 'WeKnora' not in first and 'UseGPT' not in first)
            check('menu lists the six pages', all(x in session.screen() for x in ['Search', 'Social media', 'Knowledge', 'Tools', 'Settings', 'Exit']) and '│   Order' not in session.screen() and '│   Diagnostics' not in session.screen())  # order rides the strip; diagnostics merged into engine pages
            session.send('\t')
            check('Tab from the strip enters content (menu -> top -> content -> menu)', 'env:EXA_API_KEY' in session.screen() and '[Space]' in session.screen())  # 80-col action row is keys-only

            # add key: masked entry persists a new reference with 0600 credentials
            session.send('a')
            session.wait('Add key')
            check('typing hint distinguishes finishing input from saving', all(x in session.screen() for x in ['[Enter]', '[Ctrl-S]', '[Esc]']))
            check('plaintext storage warning remains in the secret form', 'credential file' in session.screen())
            session.send(KEY + '-z')
            session.send('\r\x13')
            session.wait('key added: env:EXA_API_KEY_2')
            creds = json.loads((home / 'credentials.json').read_text())
            check('added key persists and stays masked', 'EXA_API_KEY_2' in creds['values'] and KEY + '-z' not in session.screen())
            check('credential file mode remains 0600', (home / 'credentials.json').stat().st_mode & 0o777 == 0o600)

            # replace with overwrite consent; cancel default must not write
            before = fingerprint(home)
            session.send('\x1b[B\x1b[B')   # down to the new env:EXA_API_KEY_2 row
            session.send('e')
            session.wait('Edit key')
            session.send(KEY + '-y')       # edit form opens already typing
            session.send('\r\x13')
            session.wait('Overwrite env:EXA_API_KEY_2?')
            session.send('\r')
            check('overwrite defaults Cancel and keeps the form open', fingerprint(home) == before and 'Edit key' in session.screen())
            session.send('\x13\x1b[B\r')
            session.wait('key replaced: env:EXA_API_KEY_2')

            # toggle enable/disable on row 0
            session.send('\x1b[A\x1b[A ')
            session.wait('env:EXA_API_KEY disabled')
            session.send(' ')
            session.wait('env:EXA_API_KEY enabled')

            # edit shows the stored value: masked by default, Ctrl-R reveals, leaving clears
            session.send('e')
            session.wait('local storage')
            check('edit form shows the stored value masked', 'local storage' in session.screen() and KEY not in session.screen())
            session.send('\x12')
            session.wait(KEY)
            session.send('\x1b')
            session.wait('env:EXA_API_KEY')
            check('stored value cleared when the edit form closes', KEY not in session.screen())

            # remove the synthetic third key again (its secret is unknown to the fixture)
            session.send('\x1b[B\x1b[B')
            session.send('d')
            session.wait('Remove env:EXA_API_KEY_2?')
            session.send('\x1b[B\r')
            session.wait('env:EXA_API_KEY_2 removed; related test results cleared.')
            check('confirmed remove deletes the reference', 'env:EXA_API_KEY_2' not in (home / 'config.json').read_text())

            # chooser cancel default makes zero requests
            session.send('t')
            session.wait('Test connection')
            check('test consent mentions billing/logging', 'billed and logged' in session.screen())
            session.send('\r')
            check('test chooser defaults Cancel with zero requests', trace.read_text() == '')

            # all-keys run: A passes, B fails 401 once each, nothing else mutated
            before = fingerprint(home)
            session.send('t\x1b[B\x1b[B\r')
            session.wait('Keys: 1/2 passed')
            check('all-key test attempts A then B exactly once', trace.read_text().splitlines() == ['A', 'B'])
            after = fingerprint(home)
            check('all-key diagnostics preserve config and credentials', all(after.get(n) == before.get(n) for n in ('config.json', 'credentials.json')))
            tested = json.loads((home / 'state.json').read_text())['providers']['exa']['keys']
            check('all-key diagnostics record a checked time per tested key', len(tested) == 2 and all(isinstance(k.get('lastCheckedAt'), int) for k in tested.values()))

            # P9: per-key results render under the keys on the engine page itself
            session.wait('failure')
            check('engine page keeps result rows with a reason only', 'failure' in session.screen() and 'env:EXA_API_KEY_1' in session.screen() and KEY + '-b' not in session.screen())
            session.wait('[Space]')
            session.send('t\x1b[B\r')
            session.wait('Connection success')
            session.wait('exa success')
            check('pool run issues exactly one request', trace.read_text().splitlines()[-1] == 'A')

            # order draft: swap shows unsaved, Ctrl-S persists
            session.send('\x1b')   # content -> top strip
            session.send('\x1b[C\x1b[C\x1b[C\x1b[C\r')   # strip: Exa -> ... -> [Order], Enter enters content
            session.wait('1.')
            session.send('\x1b[A')                 # cursor onto the first row
            before_order = json.loads((home / 'config.json').read_text())['providerOrder']
            session.send('d')
            session.wait('unsaved')
            session.send('\x13')
            session.wait('Adding SearXNG')  # implicit default-add consent appears once
            session.send('\x1b[B\r')
            session.wait('routing order saved')
            after_order = json.loads((home / 'config.json').read_text())['providerOrder']
            check('order save changed the persisted sequence', after_order != before_order)

            # searxng private endpoint requires an explicit per-instance grant
            session.send('\x1b')           # content -> top strip (page is Order via the pseudo tab)
            session.send('\x1b[D')         # left neighbour of [Order] is [SearXNG]
            session.send('\r')             # enter content so the page-scoped letters apply
            session.wait('no instances')
            session.send('a')
            session.send('http://127.0.0.1:8080')
            session.send('\r\x13')
            session.wait('Authorize 127.0.0.1/32')
            check('CIDR gate defaults Cancel', 'cancel' in session.screen().lower())
            session.send('\x1b[B\r')
            session.wait('instance added')
            instances = json.loads((home / 'config.json').read_text())['providers']['searxng']['instances']
            check('grant writes the exact /32 only', instances == [{'baseUrl': 'http://127.0.0.1:8080', 'allowRanges': ['127.0.0.1/32']}])

            # exit confirmation defaults Cancel, then restores cleanly
            before = fingerprint(home)
            session.send('q')
            session.wait('Exit ArkSpace Setup?')
            session.send('\r')
            check('exit defaults Cancel with no further writes', session.proc.poll() is None and fingerprint(home) == before)
            session.send('q\x1b[B\r')
            session.until(lambda: session.proc.poll() is not None, 'confirmed exit')
            check('confirmed exit returns 0', session.proc.returncode == 0)
            session.finish([KEY + '-z', KEY + '-y'], revealed=True)
        finally:
            if session.process and session.process.poll() is None:
                session.finish([KEY + '-z', KEY + '-y'], revealed=True)

        # ---- mid-run Esc keeps partial results and never submits pending keys ----
        home = base / 'cancel'
        prepare(entry, home, trace, 4)
        session = Session(entry, home, trace)
        try:
            session.wait('[SearXNG]')
            session.send('\t')
            before = fingerprint(home)
            session.send('t\x1b[B\x1b[B\r')
            session.until(lambda: trace.read_text().splitlines() == ['A', 'B', 'C'] and '2/4' in session.screen(),
                          'A/B completed, C in flight with visible completed count')
            check('current diagnostic target is C while completed count remains two', 'Testing EXA_API_KEY_2' in session.screen())
            session.send('\x1b')
            session.wait('Keys: 1/4 passed/stopped')
            session.wait('env:EXA_API_KEY_3')  # results stay on the engine page (P9)
            screen = session.screen()
            for reference, status in [('env:EXA_API_KEY', 'success'), ('env:EXA_API_KEY_1', 'failure'),
                                      ('env:EXA_API_KEY_2', 'cancelled'), ('env:EXA_API_KEY_3', 'not tested')]:
                check('partial result ' + reference + ' ' + status,
                      any(reference in line and status in line for line in screen.splitlines()))
            check('Esc never submits pending D', trace.read_text().splitlines() == ['A', 'B', 'C'])
            after = fingerprint(home)
            check('partial diagnostics preserve config and credentials', all(after.get(n) == before.get(n) for n in ('config.json', 'credentials.json')))
            session.send('q\x1b[B\r')
            session.until(lambda: session.proc.poll() is not None, 'exit after cancellation')
        finally:
            session.finish([KEY + '-z', KEY + '-y'])

        # ---- WeKnora deep link: independent masked key and endpoint saves, guards, consented verify cancel ----
        home = base / 'weknora'
        prepare(entry, home, trace, 1)
        session = Session(entry, home, trace, columns=100, service='weknora')
        try:
            session.wait('API endpoint')
            check('weknora deep link opens content focus on the endpoint field row', 'verify connection' in session.screen() and '[a] add' in session.screen() and '[Space]' not in session.screen())
            session.send('\x1b[B')
            session.send('a')
            session.wait('WeKnora API key')
            session.send(KEY)
            session.send('\r\x13')
            session.wait('WeKnora connection saved')
            check('key alone saves immediately, masked, without an endpoint', KEY not in session.screen() and 'connections' not in json.loads((home / 'config.json').read_text()) and trace.read_text() == '')
            session.send('\x1b[A')
            session.send('a')
            session.send('https://kb.example/api/v1')
            session.send('\r\x13')       # endpoint saves on its own, no key prompt
            session.wait('WeKnora connection saved')
            connection = json.loads((home / 'config.json').read_text())['connections']['weknora']
            check('endpoint saves independently and stores the prefix endpoint', connection['baseUrl'] == 'https://kb.example/api/v1' and 'WeKnora API key' not in session.screen())
            check('credential stored separately from config', json.loads((home / 'credentials.json').read_text())['values']['ARKSPACE_WEKNORA_API_KEY'] == KEY and KEY not in (home / 'config.json').read_text())
            session.send('\x1b[B\x1b[B')     # knowledge base row
            session.send('a')                 # empty field: a adds it, already typing
            session.send('kb-pty')
            session.send('\r\x13')
            session.wait('WeKnora connection saved')
            check('knowledge base row updates only the default', json.loads((home / 'config.json').read_text())['connections']['weknora']['defaultKnowledgeBaseId'] == 'kb-pty')
            # the singleton key row uses the same visible i/p/d/e/a vocabulary
            session.send('\x1b[A')          # default knowledge base -> API key
            check('WeKnora key actions are visible without pool/toggle fiction', all(x in session.screen() for x in ['[e]', '[d]']) and '[p]' not in session.screen() and '[Space]' not in session.screen() and '[t]' not in session.screen())
            before = fingerprint(home)
            session.send('e')
            session.wait('local storage')
            check('WeKnora edit shows the stored key masked and stays offline', KEY not in session.screen() and fingerprint(home) == before and trace.read_text() == '')
            session.send('\x1b')
            check('WeKnora key row has no separate details view', '[i]' not in session.screen() and 'local storage' in session.screen() and KEY not in session.screen())
            session.send('d')
            session.wait('Delete only the local key')
            session.send('\r')
            check('WeKnora key removal defaults Cancel', fingerprint(home) == before)
            session.send('d\x1b[B\r')
            session.wait('local key removed; connection settings kept')
            check('WeKnora key removal keeps connection settings', json.loads((home / 'config.json').read_text())['connections']['weknora'] == {**connection, 'defaultKnowledgeBaseId': 'kb-pty'} and 'ARKSPACE_WEKNORA_API_KEY' not in json.loads((home / 'credentials.json').read_text())['values'])
            session.send('a')
            session.wait('WeKnora API key')
            session.send(KEY)
            session.send('\r\x13')
            session.wait('WeKnora connection saved')
            before = fingerprint(home)
            session.send('\x1b[B\x1b[B\r')
            session.wait('GET /auth/me')
            session.send('\r')
            check('verify defaults Cancel with zero requests and no writes', trace.read_text() == '' and fingerprint(home) == before)
            session.send('\x1b[B\r')          # remove connection row
            session.wait('Remove the local WeKnora connection')
            session.send('\r')                # cancel default
            check('remove defaults Cancel and keeps the connection', fingerprint(home) == before and 'removed' not in session.screen())
            session.send('q\x1b[B\r')
            session.until(lambda: session.proc.poll() is not None, 'weknora exit')
        finally:
            session.finish([])

        # ---- Nitter deep link: address and token save independently; verify defaults Cancel ----
        home = base / 'nitter'
        prepare(entry, home, trace, 1)
        session = Session(entry, home, trace, columns=100, service='nitter')
        try:
            session.wait('API endpoint')
            check('nitter deep link opens the Nitter page', '[Nitter]' in session.screen() and 'API token' in session.screen() and 'verify connection' in session.screen())
            session.send('a')
            session.send('http://127.0.0.1:9')
            session.send('\r\x13')
            session.wait('Nitter connection saved')
            check('nitter address saves on its own without a token prompt', json.loads((home / 'config.json').read_text())['connections']['nitter']['baseUrl'] == 'http://127.0.0.1:9' and 'Nitter API token' not in session.screen() and trace.read_text() == '')
            session.send('\x1b[B')
            session.send('a')
            session.wait('Nitter API token')
            session.send(KEY)
            session.send('\r\x13')
            session.wait('Nitter connection saved')
            check('nitter token is stored separately and masked', json.loads((home / 'credentials.json').read_text())['values']['ARKSPACE_NITTER_API_TOKEN'] == KEY and KEY not in (home / 'config.json').read_text() and KEY not in session.screen())
            before = fingerprint(home)
            session.send('\x1b[B\r')
            session.wait('GET /api/v1/health')
            session.send('\r')
            check('nitter verify defaults Cancel, sends nothing and writes nothing', fingerprint(home) == before and trace.read_text() == '')
            session.send('q\x1b[B\r')
            session.until(lambda: session.proc.poll() is not None, 'nitter exit')
        finally:
            session.finish([KEY])

        # ---- UseGPT deep link: status, diagnosis, start consent defaults Cancel ----
        home = base / 'usegpt'
        prepare(entry, home, trace, 1)
        session = Session(entry, home, trace, columns=100, service='usegpt')
        try:
            session.wait('Artifact Hub')
            check('usegpt page lists services and actions', all(x in session.screen() for x in ['Artifact Hub', 'Tunnel', 'Diagnose connection']))
            check('usegpt page exposes the retired-shell config surface', all(x in session.screen() for x in ['Tunnel ID', 'Data directory', 'API key', 'Restore configuration']))
            empty = fingerprint(home)
            session.send('\r')              # unconfigured Artifact Hub start
            session.wait('complete UseGPT configuration first')
            session.send('\x1b[B\r')       # unconfigured Tunnel start
            session.wait('complete UseGPT configuration first')
            check('unconfigured individual starts have no network, file or process side effects', trace.read_text() == '' and fingerprint(home) == empty and not (home / '.arkspace').exists() and not any((home / p).exists() for p in ['tunnel.pid', 'hub.pid']))
            session.send('\x1b[B\r')
            session.wait('UseGPT diagnosis')
            diagnosis_screen = session.screen()
            has_artifact_hub_issue = bool(diagnosis_screen.count('Artifact Hub is not running.'))
            has_old_hub_label = bool(diagnosis_screen.replace('Artifact Hub is not running.', '').count('Hub is not running.'))
            check('diagnosis consistently names Artifact Hub', has_artifact_hub_issue and not has_old_hub_label)
            check('diagnosis uses Back instead of Cancel', 'back' in session.screen() and 'Cancel (default)' not in session.screen())
            session.send('y')
            check('diagnostic y cannot select a nonexistent confirm item', session.proc.poll() is None and 'UseGPT diagnosis' in session.screen())
            session.send('\x1b')             # close the diagnostic details
            session.send('\x1b[B\r')        # down from Diagnose to Tunnel ID
            session.wait('UseGPT Tunnel ID')
            empty = fingerprint(home)
            session.send('nope')               # the field form opens already typing
            session.send('\r\x13')
            check('invalid tunnel id is refused without writing', 'must be tunnel_' in session.screen() and fingerprint(home) == empty)
            session.send('\r')               # Enter resumes editing the retained draft
            session.send('\x7f\x7f\x7f\x7f')     # backspace over 'nope'
            session.send('tunnel_pty_00000001')
            session.send('\r\x13')
            session.wait('UseGPT configuration saved')
            check('valid tunnel id persists offline', json.loads((home / 'config.json').read_text())['connections']['usegpt']['tunnelId'] == 'tunnel_pty_00000001' and trace.read_text() == '')
            session.send('\x1b[B\r')       # Data directory row
            session.wait('UseGPT data directory')
            data_dir = str(home / 'My Files')
            session.send(data_dir)
            session.send('\r\x13')
            session.wait('UseGPT configuration saved')
            check('text field preserves spaces in the saved directory', json.loads((home / 'config.json').read_text())['connections']['usegpt']['dataDir'] == data_dir)
            session.send('\x1b[B' * 3 + '\r')  # Default storage location
            session.wait('Default storage location')
            save_dir = str(home / 'Saved reports')
            session.send(save_dir)
            session.send('\r\x13')
            session.wait('UseGPT configuration saved')
            check('named file directory is writable and independent of private data', os.path.isdir(save_dir) and json.loads((home / 'config.json').read_text())['connections']['usegpt']['saveDirectory'] == save_dir)
            session.send('\x1b[B\r')         # Remote library access
            session.wait('Set Agent URL')
            session.send('\x1b[B' * 2 + '\r')
            session.wait('Reachable Agent URL')
            session.send('https://example.test/mcp\r\x13')
            session.wait('Remote library access updated')
            session.send('\r')
            session.wait('https://example.test/mcp')
            session.send('\x1b[B' * 5 + '\r')
            session.wait('New Agent name')
            session.send('Reader B\r\x13')
            session.wait('terminal clipboard')
            access_path = home / 'usegpt-library-access.json'
            agents = json.loads(access_path.read_text())['agents']
            check('remote reader gets a named digest and URL separately from listener', len(agents) == 1 and agents[0]['name'] == 'Reader B' and len(agents[0]['digest']) == 64 and 'Bearer' not in access_path.read_text())
            session.send('\r')
            session.wait('Reader B')
            session.send('\x1b[B' * 6 + '\r')
            session.wait('Choose Agent to revoke')
            session.send('\x1b[B\r')
            session.wait('Remote library access updated')
            check('revocation removes just the selected reader', json.loads(access_path.read_text())['agents'] == [])
            session.send('\x1b[A' * 3)       # API key row
            session.send('e')
            session.wait('UseGPT API key')
            session.send(KEY)                   # secret form opens mid-typing
            check('secret entry never echoes', KEY not in session.screen())
            session.send('\r\x13')
            session.wait('UseGPT API key saved')
            check('UseGPT key row advertises consistent actions', all(x in session.screen() for x in ['[e]', '[d]']) and '[p]' not in session.screen() and '[Space]' not in session.screen())
            before_install = fingerprint(home)
            session.send('\x1b[A' * 4 + '\r')  # Tunnel row, missing client
            session.wait('Install and start Tunnel')
            check('Tunnel dependency consent shows official source and private destination', all(x in session.screen() for x in ['persistent.oaistatic.com', 'SHA-256', '0.0.21', 'tools']))
            session.send('\r')  # Cancel remains selected by default
            check('cancelled Tunnel dependency installation stays offline and writes nothing', fingerprint(home) == before_install and trace.read_text() == '')
            for attempt in (1, 2):
                session.send('\r')
                session.wait('Install and start Tunnel')
                session.send('\x1b[C\r')
                session.wait('Downloading 25%')
                check(f'Tunnel download {attempt} shows byte progress and a cancel action', '[Esc]' in session.screen() and 'cancel operation' in session.screen())
                session.send('\x1b')
                session.wait('Installation cancelled')
                session.until(lambda: 'cancel operation' not in session.screen(), 'input restored after cancelling Tunnel download')
            check('Tunnel installation retries in the same setup session', trace.read_text().splitlines() == ['TUNNEL:download'] * 2)
            trace.write_text('')
            session.send('\x1b[B' * 4)  # API key row
            before = fingerprint(home)
            session.send('e')
            session.wait('local storage')
            check('UseGPT edit shows the stored key masked and writes nothing', KEY not in session.screen() and fingerprint(home) == before)
            session.send('\x1b')
            check('UseGPT key row has no separate details view', '[i]' not in session.screen() and 'local storage' in session.screen())
            session.send('e')
            session.wait('UseGPT API key')
            session.send(KEY + '-changed')
            session.send('\r\x13')
            session.wait('Overwrite env:CONTROL_PLANE_API_KEY')
            session.send('\r')
            check('UseGPT replacement defaults Cancel', fingerprint(home) == before)
            session.send('\x1b\x1b[B\r')  # explicitly discard unsaved replacement
            session.send('d')                 # actual key row is 5, never Restore row 6
            session.wait('Delete only the local key')
            session.send('\r')
            check('UseGPT key removal defaults Cancel', fingerprint(home) == before)
            session.send('d\x1b[B\r')
            session.wait('UseGPT API key removed')
            check('UseGPT key removal really deletes only its key', 'CONTROL_PLANE_API_KEY' not in json.loads((home / 'credentials.json').read_text())['values'] and 'usegpt' in json.loads((home / 'config.json').read_text())['connections'])
            session.send('a')
            session.wait('UseGPT API key')
            session.send(KEY)
            session.send('\r\x13')
            session.wait('UseGPT API key saved')
            before = fingerprint(home)
            session.send('\x1b[B\r')       # Restore configuration row
            session.wait('Clear saved Tunnel ID')
            check('restore consent states data/key/process semantics', all(x in session.screen() for x in ['Keep directories, artifact files and local keys.', 'Processes are NOT stopped.']))
            session.send('\r')
            check('restore defaults Cancel without writes', fingerprint(home) == before)
            session.send('\r\x1b[B\r')
            session.wait('UseGPT configuration restored')
            check('restore clears only binding while keeping keys', 'usegpt' not in json.loads((home / 'config.json').read_text()).get('connections', {}) and json.loads((home / 'credentials.json').read_text())['values']['CONTROL_PLANE_API_KEY'] == KEY and trace.read_text() == '')
            session.send('q\x1b[B\r')
            session.until(lambda: session.proc.poll() is not None, 'usegpt exit')
        finally:
            session.finish([])

        # ---- kitty keyboard protocol session: press+release pairs and CSI-u printables ----
        home = base / 'kitty'
        prepare(entry, home, trace, 2)
        session = Session(entry, home, trace, kitty=True)
        try:
            session.wait('[SearXNG]')
            check('kitty negotiation was answered and activated', session.kitty_answered)
            session.key('\t', '\x1b[9;1:3~')       # top -> content
            session.key('\t', '\x1b[9;1:3~')       # content -> menu
            session.key('\x1b[B', '\x1b[1;1:3B')   # one down step; the release must not move again
            time.sleep(0.2)
            check('kitty release events do not double-step the menu',
                  '> Social media' in session.screen() and '> Knowledge' not in session.screen() and '> Settings' not in session.screen())
            session.key('\x1b[A', '\x1b[1;1:3A')   # back to Search so the key letters belong to the page
            session.key('\t', '\x1b[9;1:3~')       # menu -> top
            session.key('\t', '\x1b[9;1:3~')       # top -> content
            session.key('\x1b[97u', '\x1b[97;1:3u')  # 'a' as kitty sends it with flag 1
            session.wait('Add key')
            check('CSI-u printable letters drive the form', True)
            for cp in (115, 107, 45, 116, 121, 45, 57):  # "sk-tyy09"-ish via CSI-u: s k - t y y 0 9
                session.key('\x1b[' + str(cp) + 'u', '\x1b[' + str(cp) + ';1:3u')
            check('CSI-u typing counts characters without echo', '7 characters' in session.screen())
            session.send(KEY[:24])  # mixed legacy bytes are still plain printables
            session.send('\r')
            session.key('\x1b[115;5u', '\x1b[115;5:3u')  # ctrl+s press+release saves exactly once
            session.wait('key added')
            refs = json.loads((home / 'config.json').read_text())['providers']['exa']['keyRefs']
            check('kitty save wrote exactly one new reference', len(refs) == 3)
            session.send('q')
            session.wait('Exit ArkSpace Setup?')
            session.key('\x1b[B', '\x1b[1;1:3B')
            session.key('\r', '\x1b[13;1:3u')
            session.until(lambda: session.proc.poll() is not None, 'kitty confirmed exit')
            check('kitty confirmed exit returns 0', session.proc.returncode == 0)
            session.finish([KEY[:24]], revealed=True)
        finally:
            if session.process and session.process.poll() is None:
                session.finish([KEY[:24]], revealed=True)

        # ---- long provider list and real keyboard editing/modal navigation ----
        home = base / 'interaction'
        prepare(entry, home, trace, 2)
        config = json.loads((home / 'config.json').read_text())
        config['providers']['exa']['keyRefs'] = [f'env:EXA_KEY_{i:03}' for i in range(25)]
        (home / 'config.json').write_text(json.dumps(config))
        (home / 'credentials.json').write_text(json.dumps({'version': 1, 'values': {f'EXA_KEY_{i:03}': KEY for i in range(25)}}))
        session = Session(entry, home, trace)
        try:
            session.wait('[Exa]')
            session.send('\t')
            session.send('\x1b[B' * 24)
            session.wait('env:EXA_KEY_024')
            check('last key in a long list scrolls into the visible terminal', '/25]' in session.screen() and 'env:EXA_KEY_024' in session.screen() and 'search priority' in session.screen())
            # SGR mouse: first visible table row, global terminal row 4, column 30.
            visible = re.search(r'\[(\d+)-\d+/25\]', session.screen())
            check('viewport exposes a visible row range', visible is not None)
            first_key = f"env:EXA_KEY_{int(visible.group(1)) - 1:03}"
            session.send('\x1b[<0;30;4M')
            session.send('\x1b[<0;30;4m')
            session.send('e')
            session.wait('Edit key')
            check('mouse on a scrolled row edits the visible key', first_key in session.screen())
            session.send('\x1b')
            session.send('a')
            session.wait('Add key')
            edited_key = 'synthetic-edit-ABC'
            session.send('synthetic-edit-AC')
            session.send('\x1b[D')
            session.send('B')
            session.send('\x1b[H\x1b[3~')
            session.send('s')
            session.send('\x1b[F\x7f')
            session.send('C')
            session.send('\r\x13')
            session.wait('key added:')
            check('real entry supports insertion, Home/End, Delete and Backspace', edited_key in json.loads((home / 'credentials.json').read_text())['values'].values())
            session.send('q')
            session.wait('Exit ArkSpace Setup?')
            session.send('\t')
            check('Tab reaches affirmative modal item', '> Confirm' in session.screen())
            session.send('\x1b[Z')
            check('Shift+Tab returns to Cancel', '> Cancel' in session.screen())
            session.send('\x1b[C')
            check('Right reaches affirmative modal item', '> Confirm' in session.screen())
            session.send('\x1b[D')
            check('Left returns to Cancel', '> Cancel' in session.screen())
            session.send('\r')
            check('Enter on Cancel leaves setup running', session.proc.poll() is None and 'Exit ArkSpace Setup?' not in session.screen())
            check('editing and navigation remain offline', trace.read_text() == '')
        finally:
            session.finish(['synthetic-edit-AC', 'synthetic-edit-ABC'])

        # ---- one invalid connection must not hide the other service pages ----
        home = base / 'connection-error'
        prepare(entry, home, trace, 1)
        session = Session(entry, home, trace, columns=100, service='weknora', extra_env={'WEKNORA_BASE_URL': 'https://fixture.invalid/api/v1'})
        try:
            session.wait('Invalid connection')
            check('invalid external pair leaves its repair page visible', 'API endpoint' in session.screen() and 'verify connection' in session.screen())
            session.send('\t')             # Knowledge content -> menu
            session.send('\x1b[A\x1b[A')   # Knowledge -> Social media -> Search
            session.send('\t\t')          # Search menu -> strip -> content
            session.wait('env:EXA_API_KEY')
            check('an invalid connection leaves provider readiness usable', 'locally ready (not probed)' in session.screen())
            check('loading failed connection stays offline', trace.read_text() == '')
        finally:
            session.finish([])

        # ---- cancellable connection requests restore the terminal and stop the owned transport ----
        for service, row, label, variable, base_url in [
                ('weknora', 3, 'WEK_VERIFY', 'ARKSPACE_WEKNORA_API_KEY', 'http://127.0.0.1:9/api/v1'),
                ('nitter', 2, 'NITTER_VERIFY', 'ARKSPACE_NITTER_API_TOKEN', 'http://127.0.0.1:9')]:
            home = base / ('cancel-' + service)
            prepare(entry, home, trace, 1)
            config = json.loads((home / 'config.json').read_text())
            config.setdefault('connections', {})[service] = {'baseUrl': base_url, 'apiKeyRef': 'env:' + variable, **({'allowRanges': []} if service == 'weknora' else {})}
            (home / 'config.json').write_text(json.dumps(config))
            credentials = json.loads((home / 'credentials.json').read_text())
            credentials['values'][variable] = KEY
            (home / 'credentials.json').write_text(json.dumps(credentials))
            session = Session(entry, home, trace, columns=100, service=service)
            try:
                session.wait('verify connection')
                session.send('\x1b[B' * row)
                session.send('\r\x1b[C\r')
                session.until(lambda: label + ':request' in trace.read_text(), service + ' request started')
                session.send('\x1b')
                session.wait('Operation cancelled.')
                check(service + ' Esc aborts the active request and leaves setup open', label + ':abort' in trace.read_text() and session.proc.poll() is None)
                session.send('\r\x1b[C\r')
                session.until(lambda: trace.read_text().count(label + ':request') == 2, service + ' second request started')
                session.send('\x03')
                session.until(lambda: session.proc.poll() is not None, service + ' exits after cancelling verify')
                check(service + ' Ctrl-C aborts the owned transport before process exit', trace.read_text().count(label + ':abort') == 2 and 'DENIED' not in trace.read_text())
            finally:
                session.finish([])

        # ---- Chinese session at a small terminal: geometry holds and labels localize ----
        home = base / 'zh'
        prepare(entry, home, trace, 2)
        session = Session(entry, home, trace, rows=16, columns=60, language='zh')
        try:
            session.wait('[Exa]')
            check('窄屏下搜索标签完整可见', '[Firecrawl]' in session.screen() and '[Order]' in session.screen() and '[UseGPT]' not in session.screen())
            check('中文菜单渲染', all(x in session.screen() for x in ['搜索引擎', '知识库', '工具库']) and '诊断' not in session.screen())
            session.send('\t')
            session.wait('env:EXA_API_KEY')
            session.send('a')
            session.wait('添加密钥')
            check('小尺寸表单不溢出', len(max(session.screen().splitlines(), key=len)) <= 60)
            session.send('\x1b\x1b')
            session.send('q\x1b[B\r')
            session.until(lambda: session.proc.poll() is not None, 'zh exit')
        finally:
            session.finish([KEY + '-z'])
    return {'status': 'passed', 'platform': 'linux', 'qualification': 'real PTY against the v2 default entry; synthetic fetch only; no real services or human UX acceptance',
            'unverified': ['Windows real TTY', 'macOS real TTY'], 'logicalChecks': len(checks), 'checks': checks}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--entry', type=pathlib.Path, required=True)
    args = parser.parse_args()
    if sys.platform != 'linux':
        print(json.dumps({'status': 'skipped', 'platform': sys.platform, 'logicalChecks': 0, 'reason': 'Only Linux PTY qualified; Windows/macOS real TTY UNVERIFIED'}))
        sys.exit(0)
    import fcntl
    import pty
    import select
    import struct
    import termios
    def interrupted(_signal, _frame):
        raise KeyboardInterrupt('PTY qualification interrupted')
    signal.signal(signal.SIGTERM, interrupted)
    try:
        print(json.dumps(run(entry=args.entry.absolute())))
    except (Exception, KeyboardInterrupt) as error:
        print('Setup PTY qualification failed: ' + str(error), file=sys.stderr)
        print(json.dumps({'status': 'failed', 'platform': 'linux', 'logicalChecks': len(checks), 'checks': checks}))
        sys.exit(1)
