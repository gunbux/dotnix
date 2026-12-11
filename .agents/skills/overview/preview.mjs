// preview.html: the fragment in a stand-in for the show_visual frame (theme variables, app-* components, window.visual).
// Usage: node preview.mjs overview.html outDir   (CHROMIUM=<binary> to override)
// Writes outDir/preview.html, then screenshots every tab at 430 and 760 px in light and dark,
// and fails on horizontal overflow at 320, 430 and 760 px.
import {spawn} from 'node:child_process';
import {mkdtemp, writeFile, readFile, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

const SHIM_CSS = String.raw`:root{color-scheme:light dark;--font:-apple-system,BlinkMacSystemFont,"Inter",system-ui,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,monospace;
--text:light-dark(#1d2433,#e7eaf0);--muted:light-dark(#5b6678,#a3adbf);--faint:light-dark(#8a94a6,#717c8f);--border:light-dark(#c9d2df,#3d4859);--grid:light-dark(#e3e8ef,#2c3544);
--accent:light-dark(#2457c5,#8fb2ff);--positive:light-dark(#137a4b,#6fd3a2);--negative:light-dark(#b42318,#ff8a80);--warning:light-dark(#9a5b00,#f2b866);--surface:light-dark(#f2f5f9,#1b2330);
--chart-1:light-dark(#2f6fe0,#6f9cff);--chart-2:light-dark(#d9480f,#ff9a62);--chart-3:light-dark(#1f9d6b,#52cf98);--chart-4:light-dark(#c92a2a,#ff7b7b);--chart-5:light-dark(#94a0b4,#66738a);--chart-6:light-dark(#7048e8,#a98bff);--chart-7:light-dark(#0c8599,#4fc6d8);--chart-8:light-dark(#e8590c,#ffb05a)}
*{box-sizing:border-box}body{margin:0;background:light-dark(#ffffff,#10151e);color:var(--text);font:13px/1.45 var(--font)}
.frame{max-width:760px;margin:0 auto;padding:14px 12px}
.head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;margin-bottom:14px}.head h1{margin:0;font:600 14px/1.3 var(--font)}
#frag{display:flex;flex-direction:column;gap:14px}:where(#frag) div{display:flex;flex-wrap:wrap;gap:10px 24px}
[hidden]{display:none!important}
app-tabs{display:inline-flex;flex-wrap:wrap;gap:2px;background:var(--surface);border-radius:8px;padding:2px}
app-tabs span{font:500 12px/1.2 var(--font);color:var(--muted);padding:5px 9px;border-radius:6px;cursor:pointer;white-space:nowrap}app-tabs span[aria-selected=true]{background:light-dark(#fff,#2a3446);color:var(--text)}
app-stat{display:flex;flex-direction:column;min-width:96px}app-stat .l{font-size:12px;color:var(--muted)}app-stat .v{font:600 22px/1.2 var(--font)}app-stat .n{font-size:12px;color:var(--muted)}
app-table{display:block;overflow-x:auto}app-table table{width:100%;border-collapse:collapse;font-size:13px}
app-table th{font:500 12px/1.3 var(--font);color:var(--muted);text-align:left;padding:0 10px 6px 0;border-bottom:1px solid var(--grid)}
app-table td{padding:6px 10px 6px 0;border-bottom:1px solid var(--grid);vertical-align:top;overflow-wrap:break-word}
app-select,app-toggle{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted)}
app-select select{font:13px var(--font);color:var(--text);background:transparent;border:1px solid var(--border);border-radius:6px;padding:4px 6px;max-width:100%;min-width:0}
app-toggle label{display:flex;align-items:center;gap:8px;cursor:pointer}app-toggle i{width:28px;height:16px;border-radius:8px;background:var(--border);position:relative}app-toggle i::after{content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:6px;background:light-dark(#fff,#dfe5ee);transition:left .15s}app-toggle[aria-checked=true] i{background:var(--accent)}app-toggle[aria-checked=true] i::after{left:14px}
app-legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:var(--muted)}app-legend span{display:inline-flex;align-items:center;gap:6px}app-legend i{width:8px;height:8px;border-radius:4px}
`;

const SHIM_JS = String.raw`(()=>{const state={},fns=[];const fire=n=>fns.forEach(f=>f({...state},n));
const J=(e,a)=>{try{return JSON.parse(e.getAttribute(a)||'null')}catch{return null}};
const set=(n,v,quiet)=>{state[n]=v;document.querySelectorAll('[name="'+n+'"]').forEach(e=>e.sync?.());if(!quiet)fire(n)};
window.visual={get state(){return {...state}},get:n=>state[n],set:(n,v)=>set(n,v),on:(e,f)=>{if(e==='change')fns.push(f)},
render:(svg,m)=>{svg.innerHTML=m},inset:()=>({top:8,right:8,bottom:22,left:40}),color:i=>getComputedStyle(document.documentElement).getPropertyValue('--chart-'+(i+1))};
const opt=o=>typeof o==='string'?{value:o,label:o}:o;
const def=(tag,init,obs=[])=>customElements.define(tag,class extends HTMLElement{static observedAttributes=obs;connectedCallback(){init(this)}attributeChangedCallback(){if(this.isConnected)init(this)}});
def('app-tabs',e=>{const n=e.getAttribute('name');if(!(n in state))state[n]=e.getAttribute('value');e.sync=()=>e.querySelectorAll('span').forEach(s=>s.setAttribute('aria-selected',s.dataset.v===state[n]));
e.innerHTML='';for(const o of (J(e,'options')||[]).map(opt)){const s=document.createElement('span');s.dataset.v=o.value;s.textContent=o.label;s.onclick=()=>set(n,o.value);e.append(s)}e.sync();
const h=document.querySelector('.head');if(h&&e.parentElement?.id==='frag'&&![...e.parentElement.children].slice(0,[...e.parentElement.children].indexOf(e)).some(x=>!/^(STYLE|SCRIPT)$/.test(x.tagName)))h.append(e)});
def('app-stat',e=>{e.innerHTML='<span class="l"></span><span class="v"></span><span class="n"></span>';const [l,v,n]=e.children;l.textContent=e.getAttribute('label');v.textContent=e.getAttribute('value');n.textContent=e.getAttribute('note')||''},['label','value','note']);
def('app-table',e=>{const cols=(J(e,'columns')||[]).map(c=>typeof c==='string'?{key:c,label:c}:c),rows=J(e,'rows')||[];
const t=document.createElement('table');t.innerHTML='<thead><tr></tr></thead><tbody></tbody>';
for(const c of cols){const th=document.createElement('th');th.textContent=c.label;if(c.align==='end')th.style.textAlign='right';t.tHead.rows[0].append(th)}
for(const r of rows){const tr=t.tBodies[0].insertRow();cols.forEach((c,i)=>{const td=tr.insertCell();td.textContent=Array.isArray(r)?r[i]:r[c.key]})}
e.replaceChildren(t)},['rows','columns']);
def('app-select',e=>{const n=e.getAttribute('name');if(!(n in state))state[n]=e.getAttribute('value');const s=document.createElement('select');
for(const o of (J(e,'options')||[]).map(opt)){const x=document.createElement('option');x.value=o.value;x.textContent=o.label;s.append(x)}
s.value=state[n];s.onchange=()=>set(n,s.value);e.sync=()=>{s.value=state[n]};e.replaceChildren(...(e.getAttribute('label')?[Object.assign(document.createElement('span'),{textContent:e.getAttribute('label')})]:[]),s)});
def('app-toggle',e=>{const n=e.getAttribute('name');if(!(n in state))state[n]=e.hasAttribute('checked');e.sync=()=>e.setAttribute('aria-checked',!!state[n]);
const l=document.createElement('label');l.innerHTML='<i></i><span></span>';l.lastChild.textContent=e.getAttribute('label');l.onclick=()=>set(n,!state[n]);e.replaceChildren(l);e.sync()});
def('app-legend',e=>{e.innerHTML='';for(const it of J(e,'items')||[]){const s=document.createElement('span');s.innerHTML='<i></i>';s.firstChild.style.background='var(--chart-'+it.color+')';s.append(it.label);e.append(s)}});
})();`;

export function page(fragment, title) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>${SHIM_CSS}</style><script>${SHIM_JS}</script></head>
<body><div class="frame"><div class="head"><h1>${esc(title)}</h1></div><div id="frag">
${fragment}</div></div></body></html>
`;
}

async function shoot(fragmentPath, out) {
  await mkdir(out, {recursive: true});
  const html = page(await readFile(fragmentPath, 'utf8'), 'Overview');
  const pagePath = join(out, 'preview.html');
  await writeFile(pagePath, html);
  const tabs = JSON.parse(html.match(/<app-tabs name="view" options='([^']*)'/)[1].replace(/&quot;/g, '"'));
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
  const shots = [];
  try {
    const {targetId} = await send('Target.createTarget', {url: 'about:blank'});
    const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
    const on = (m, p) => send(m, p, sessionId);
    const run = async expression => { const r = await on('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true}); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    await on('Page.enable');
    const loaded = new Promise(ok => events.set('Page.loadEventFired', ok));
    await on('Page.navigate', {url: pathToFileURL(resolve(pagePath)).href}); await loaded;
    const measure = `new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const W=innerWidth,bad=[...document.querySelectorAll('#frag *')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>W+0.5).map(e=>e.tagName+(e.id?'#'+e.id:''));
ok({w:document.documentElement.scrollWidth,bad:bad.slice(0,5),h:Math.ceil(document.documentElement.getBoundingClientRect().height),shown:[...new Set([...document.querySelectorAll('[data-tab]')].filter(e=>!e.hasAttribute('hidden')).map(e=>e.dataset.tab))]})})))`;
    const slug = t => t.toLowerCase().replace(/\W+/g, '-');
    const picks = await run(`(()=>{const opts=JSON.parse(document.querySelector('app-select[name=step]').getAttribute('options')),out=[];
for(const o of opts){visual.set('step',o.value);const d=document.getElementById('dt');out.push({v:o.value,held:o.label.includes('Held'),items:d.children.length,text:d.textContent})}visual.set('step',opts[0].value);
const rows=id=>JSON.parse(document.getElementById(id).getAttribute('rows')).length,a=rows('t-dl');visual.set('acked',true);const b=rows('t-dl');visual.set('acked',false);
const so=JSON.parse(document.querySelector('app-select[name=stream]')?.getAttribute('options')||'[]').map(o=>({value:o.value??o})),bt=[...document.querySelectorAll('.bd')].map(e=>e.textContent).join(' '),sd=[];
for(const o of so){visual.set('stream',o.value);const t=document.getElementById('sd').textContent,w=(t.split('Where: ')[1]||'').split('Next: ')[0].trim();sd.push({v:o.value,w,board:!!w&&bt.includes(w),on:document.querySelector('.c.on')?.dataset.id})}if(so[0])visual.set('stream',so[0].value);
return {opts:out,sd,dl:[a,b,rows('t-dl')],filled:['t-pr','t-crew','t-x'].map(rows),chips:document.querySelectorAll('.bd .c').length}})()`);
    for (const x of picks.sd) {
      assert(x.w, `stream ${x.v}: the picker shows no Where`);
      assert(!x.board, `stream ${x.v}: its Where text shows on the board; it belongs in the picker panel only`);
      assert.equal(x.on, x.v, `stream ${x.v}: picking it does not mark its chip`);
    }
    for (const p of picks.opts) {
      assert(p.items > 0, `step ${p.v}: the detail panel is empty`);
      if (p.held) assert(!/\bmerge\b(?! state)/i.test(p.text), `step ${p.v} is held and its panel says merge`);
    }
    assert(picks.dl[1] >= picks.dl[0] && picks.dl[2] === picks.dl[0], `Show acknowledged does not add and remove rows: ${picks.dl}`);
    console.log(`step picker: ${picks.opts.length} steps, each with a detail panel; handoff rows ${picks.dl.join(' → ')}; tables filled ${picks.filled.join(', ')}; ${picks.chips} stream chips, each picked stream shows Where only in its panel`);
    for (const [width, height] of [[320, 700], [430, 932], [760, 900]]) {
      await on('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 2, mobile: width < 500});
      for (const theme of ['light', 'dark']) {
        await on('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: theme}]});
        for (const toggles of [false, true]) {
          await run(`visual.set('others',${toggles});visual.set('handoffs',${toggles});visual.set('acked',${toggles});visual.set('folded',${toggles});visual.set('step','1');
{const so=JSON.parse(document.querySelector('app-select[name=stream]')?.getAttribute('options')||'[]').map(o=>o.value??o);
if(so.length){visual.set('view','Streams');visual.set('stream',so[0]);if(${toggles})for(const o of so){visual.set('stream',o);if(document.getElementById('road'))break}}}`);
          for (const tab of tabs) {
            const m = await run(`visual.set('view',${JSON.stringify(tab)});dispatchEvent(new Event('resize'));${measure}`);
            assert.deepEqual(m.shown, [tab], `${width}px ${theme} ${tab}: shown ${m.shown}`);
            assert(m.w <= width && !m.bad.length, `${width}px ${theme} ${tab}${toggles ? ' (toggles on)' : ''}: horizontal overflow ${m.w}px ${m.bad.join(' ')}`);
            if (width === 320 || (toggles && !['Streams', 'PRs', 'Crew'].includes(tab))) continue;
            const file = `${slug(tab)}${toggles ? '-toggled' : ''}-${width}-${theme}.png`;
            const {data} = await on('Page.captureScreenshot', {format: 'png', captureBeyondViewport: true, clip: {x: 0, y: 0, width, height: Math.max(200, m.h), scale: 1}});
            await writeFile(join(out, file), Buffer.from(data, 'base64'));
            shots.push(`${file} ${m.h}px`);
          }
        }
      }
      console.log(`${width}px: ${tabs.length} tabs, 2 themes, toggles off and on, no overflow`);
    }
  } finally { proc.kill(); }
  for (const s of shots) console.log('shot ' + s);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [fragment = 'overview.html', out = '.'] = process.argv.slice(2);
  await shoot(fragment, out);
}
