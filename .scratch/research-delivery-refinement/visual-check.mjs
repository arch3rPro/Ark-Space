import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

// Owned local browser; no package installation or project runtime execution.
const html = resolve(process.argv[2]);
const out = resolve('.scratch/research-delivery-refinement/visual-qa');
await mkdir(out, { recursive: true });
const profile = await mkdtemp(join(tmpdir(), 'research-visual-'));
const browser = spawn('/usr/bin/chromium', ['--headless', '--no-sandbox', '--disable-gpu', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run', '--no-default-browser-check', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws;
const pending = new Map();
let nextId = 0;
function call(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => { pending.delete(id); reject(Error(`${method} timed out`)); }, 8000);
    pending.set(id, { resolve, reject, timeout });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}
const report = { cases: [], errors: [], networkAttempts: [], browserClosed: false };
try {
  let port;
  for (let i = 0; i < 100; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); break; } catch { await pause(50); }
  }
  assert(port, 'Chromium debugging port unavailable');
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  report.browser = version.Browser;
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const message = JSON.parse(String(event.data));
    if (message.id) {
      const entry = pending.get(message.id);
      if (entry) { clearTimeout(entry.timeout); pending.delete(message.id); message.error ? entry.reject(Error(message.error.message)) : entry.resolve(message.result); }
    } else if (message.method === 'Runtime.exceptionThrown') report.errors.push(message.params.exceptionDetails);
    else if (message.method === 'Network.requestWillBeSent' && /^https?:/.test(message.params.request.url)) report.networkAttempts.push(message.params.request.url);
  });
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => call(method, params, sessionId);
  await page('Page.enable');
  await page('Runtime.enable');
  await page('Network.enable');
  await page('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] });
  const evaluate = async expression => {
    const result = await page('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  for (const [width, theme, view] of [[1000, 'light', 'deps'], [1000, 'dark', 'deps'], [390, 'light', 'deps'], [390, 'dark', 'deps'], [1000, 'dark', 'rounds'], [390, 'light', 'rounds']]) {
    const name = `${view}-${width}-${theme}`;
    await page('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    await page('Page.navigate', { url: `${pathToFileURL(html).href}?theme=${theme}&view=${view}` });
    for (let i = 0; i < 50; i++) {
      if (await evaluate('document.readyState === "complete" && !!document.querySelector("#tab-deps")')) break;
      await pause(30);
    }
    await evaluate('document.fonts.ready.then(() => true)');
    const geometry = await evaluate(`(() => ({width: innerWidth, contentWidth: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, selected: document.querySelector('button[aria-pressed="true"]').id, desktopGraph: getComputedStyle(document.querySelector('.desktop-graph')).display, mobileGraph: getComputedStyle(document.querySelector('.mobile-relations')).display, edgeCount: document.querySelectorAll('path.edge').length, sourceLinks: [...document.querySelectorAll('footer a')].map(a=>a.href), clippedText: [...document.querySelectorAll('p,h1,h2,button,.choice,.relation-card')].filter(e=>e.getClientRects().length && e.scrollWidth > e.clientWidth + 1).map(e=>e.tagName+':'+e.textContent.slice(0,50))}))()`);
    assert(geometry.contentWidth <= width, `${name}: horizontal page overflow`);
    assert.equal(geometry.clippedText.length, 0, `${name}: clipped text`);
    assert.equal(geometry.edgeCount, 3);
    assert.equal(geometry.sourceLinks.length, 5);
    assert(geometry.sourceLinks.every(url => url.includes('/6f7f7831a625f040a8e06a0e7954826b87ce775a/')));
    assert.equal(geometry.selected, view === 'rounds' ? 'tab-rounds' : 'tab-deps');
    assert.equal(width < 600 ? geometry.desktopGraph : geometry.mobileGraph, 'none');
    // Exercise both actual UI event handlers using the DOM click action.
    assert(await evaluate(`(() => { document.getElementById('tab-rounds').click(); const round = !document.getElementById('rounds').hidden; document.getElementById('tab-deps').click(); return round && !document.getElementById('dependencies').hidden; })()`));
    await evaluate(`document.getElementById('${view === 'rounds' ? 'tab-rounds' : 'tab-deps'}').click()`);
    const screenshot = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: geometry.height, scale: 1 } });
    await writeFile(join(out, `${name}.png`), Buffer.from(screenshot.data, 'base64'));
    report.cases.push({ name, status: 'passed', geometry });
  }
  assert.equal(report.errors.length, 0, 'page errors');
  assert.equal(report.networkAttempts.length, 0, 'external network requests');
  await call('Target.closeTarget', { targetId });
  await call('Browser.close');
  await Promise.race([new Promise(resolve => browser.once('exit', resolve)), pause(1000)]);
  report.browserClosed = browser.exitCode !== null;
} catch (error) {
  report.failure = String(error.stack || error);
  process.exitCode = 1;
} finally {
  if (ws) ws.close();
  if (browser.exitCode === null) { browser.kill('SIGTERM'); await Promise.race([new Promise(resolve => browser.once('exit', resolve)), pause(1500)]); }
  if (browser.exitCode === null) { browser.kill('SIGKILL'); await new Promise(resolve => browser.once('exit', resolve)); }
  report.browserClosed = browser.exitCode !== null || browser.signalCode !== null;
  await rm(profile, { recursive: true, force: true });
  for (const entry of pending.values()) clearTimeout(entry.timeout);
  await writeFile(join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ browser: report.browser, cases: report.cases.length, errors: report.errors.length, networkAttempts: report.networkAttempts.length, browserClosed: report.browserClosed, failure: report.failure }));
}
