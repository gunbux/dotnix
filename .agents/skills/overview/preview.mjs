// Optional: screenshot preview.html at phone and wide widths with headless Chromium.
// Usage: node preview.mjs preview.html outDir   (CHROMIUM=<binary> to override)
import {spawn} from 'node:child_process';
import {mkdtemp, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const [page = 'preview.html', out = '.'] = process.argv.slice(2);
const tmp = await mkdtemp(join(tmpdir(), 'overview-preview-'));
const binary = process.env.CHROMIUM ?? `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const proc = spawn(binary, ['--remote-debugging-pipe', '--no-first-run', '--hide-scrollbars', '--disable-background-networking', `--user-data-dir=${tmp}`, 'about:blank'], {stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe']});
const pending = new Map(), events = new Map(); let id = 0, buf = '';
proc.stdio[4].on('data', d => {
  buf += d.toString(); let end;
  while ((end = buf.indexOf('\0')) >= 0) {
    const m = JSON.parse(buf.slice(0, end)); buf = buf.slice(end + 1);
    const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p[1](Error(JSON.stringify(m.error))) : p[0](m.result); }
    if (m.method && events.has(m.method)) { events.get(m.method)(m); events.delete(m.method); }
  }
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { pending.set(++id, [ok, no]); proc.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + '\0'); });
try {
  const {targetId} = await send('Target.createTarget', {url: 'about:blank'});
  const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
  const on = (m, p) => send(m, p, sessionId);
  const run = async expression => { const r = await on('Runtime.evaluate', {expression, returnByValue: true}); if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value; };
  await on('Page.enable');
  const loaded = new Promise(ok => events.set('Page.loadEventFired', ok));
  await on('Page.navigate', {url: pathToFileURL(resolve(page)).href}); await loaded;
  for (const [width, height, file] of [[320, 700], [430, 932, 'preview.png'], [760, 900], [1200, 1000, 'preview-wide.png']]) {
    await on('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: width < 500});
    for (const theme of ['dark', 'light']) {
      await on('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: theme}]});
      for (const [i, tab] of ['brief', 'queue', 'audit'].entries()) {
        const m = await run(`document.querySelectorAll('nav button')[${i}].click(); window.dispatchEvent(new Event('resize')); ({w: document.documentElement.scrollWidth, shown: [...document.querySelectorAll('main > section')].filter(x => !x.hidden).map(x => x.id)})`);
        assert.deepEqual(m.shown, [tab]); assert(m.w <= width, `${width}px ${theme} ${tab}: horizontal overflow ${m.w}px`);
      }
    }
    await run(`document.querySelectorAll('nav button')[0].click(); window.dispatchEvent(new Event('resize'))`);
    await on('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: 'light'}]});
    const h = await run(`Math.ceil(document.documentElement.getBoundingClientRect().height)`);
    console.log(`${width}px: 3 tabs, 2 themes, no overflow; Briefing ${h}px = ${(h / height).toFixed(2)} screens`);
    if (file) {
      const {data} = await on('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true, clip: {x: 0, y: 0, width, height: Math.max(height, h), scale: 1}});
      await writeFile(join(out, file), Buffer.from(data, 'base64'));
    }
  }
} finally { proc.kill(); }
