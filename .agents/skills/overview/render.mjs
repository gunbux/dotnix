// Render the overview from the ledger (facts) and brief.json (judgment).
// Usage: node render.mjs ledger.json brief.json [outDir]
// Writes overview.html (show_visual fragment), preview.html, chat.md and report.json.
// Throws when the brief fails a check; holds a step in place when its live gate fails.
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gateProblems, safeWizard} from './ledger.mjs';
import {checkBrief, checkPage, LIMITS} from './verify.mjs';

const TZ = 'America/Los_Angeles';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const iso = t => typeof t === 'string' && !Number.isNaN(Date.parse(t));
const fmt = (t, o) => iso(t) ? new Intl.DateTimeFormat('en-US', {timeZone: TZ, ...o}).format(new Date(t)) : 'time unverified';
const hm = t => fmt(t, {hour: 'numeric', minute: '2-digit', timeZoneName: 'short'});
const dayHm = t => fmt(t, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'});
const macName = h => !h ? 'Mac unverified' : /mac-?mini/i.test(h) ? 'Mac Mini' : /macbook-?pro/i.test(h) ? 'MacBook Pro' : /macbook-?air/i.test(h) ? 'MacBook Air' : h;
const gh = (repo, n) => `https://github.com/${repo}/pull/${n}`;
const gt = (repo, n) => `https://app.greptile.com/${repo}/pull/${n}`;
const prLinks = id => { const [repo, n] = id.split('#'); return `#${esc(n)} (<a href="${esc(gh(repo, n))}">GitHub</a>, <a href="${esc(gt(repo, n))}">Greptile</a>)`; };
const attr = keys => keys.length ? ` data-key="${esc(keys.join(' '))}"` : '';

export function render(ledger, brief) {
  const errors = checkBrief(ledger, brief);
  if (errors.length) throw Error('brief.json failed verify:\n' + errors.join('\n'));
  const repo0 = ledger.workRepos?.[0] ?? '';
  const fill = (s, links = true) => esc(s)
    .replace(/\{pr:(?:([^}#]+)#)?(\d+)\}/g, (_, r, n) => links ? prLinks(`${(r ?? repo0).toLowerCase()}#${n}`) : `#${n}`)
    .replace(/\{t:([^}]+)\}/g, (_, t) => hm(t)).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  const rows = new Map(ledger.rows.map(r => [r.key, r]));
  const placed = new Set();
  const take = keys => { for (const k of keys) { if (placed.has(k)) throw Error(`render placed ${k} twice`); placed.add(k); } return attr(keys); };
  const rest = pred => ledger.rows.filter(r => !placed.has(r.key) && pred(r));
  const ops = {host: ledger.host, at: ledger.macAt};
  const held = [];
  const gateLine = (g, short = false) => {
    const p = gateProblems(g, short);
    const s = Object.values(g.scores ?? {});
    return `<p class="gate">${esc(g.head?.slice(0, 10) ?? 'head?')} · ${p.length ? esc(p.join(' · ')) : `${s.map(x => x.score).join('/')}/5 × ${s.length} · CI green · 0 threads`}</p>`;
  };
  const wizardBlock = w => `<p class="meta">${esc(macName(w.host))} · ${w.stages_done}/${w.stages_total} stages · next: ${esc(w.next_stage ?? 'unverified')}</p><pre class="path">${esc(w.path)}</pre>`;

  const steps = (brief.steps ?? []).map((s, i) => {
    const keys = s.keys ?? [];
    const prs = keys.map(k => rows.get(k)).filter(r => r.kind === 'pr');
    const wiz = keys.map(k => rows.get(k)).filter(r => r.kind === 'wizard');
    const reasons = [];
    if (s.merge) {
      const g = prs[0]?.data.gate, p = gateProblems(g);
      if (p.length) reasons.push(`${prs[0].id.split('#')[1]}: ${p.join('; ')}`);
      if (s.head && g?.head && !g.head.startsWith(s.head)) reasons.push(`head is ${g.head.slice(0, 10)}, brief read ${s.head}`);
    }
    for (const w of wiz) { const bad = safeWizard(w.data, ops); if (bad) reasons.push(`${w.data.name}: ${bad}`); }
    if (reasons.length) held.push({step: i + 1, keys, reason: reasons.join('; ')});
    const actionHtml = fill(s.action) + prs.filter(r => !String(s.action).includes(`{pr:`)).map(r => ' ' + prLinks(r.id)).join('');
    const body = reasons.length
      ? `<h3><span class="hold">Hold, do not act yet.</span> <s>${actionHtml}</s></h3><p class="why"><b>Why held:</b> ${esc(reasons.join('; '))}.</p>`
      : `<h3>${actionHtml}</h3><p class="why"><b>Why:</b> ${fill(s.why, false)}</p>`;
    return `<li class="step"${take(keys)}${s.merge && !reasons.length ? ' data-merge="yes"' : ''}><span class="n">${i + 1}</span><div><p class="when"><b>${fill(s.when, false)}</b> · ${fill(s.where, false)}</p>${body}${prs.map(r => r.data.gate ? gateLine(r.data.gate, true) : '').join('')}${wiz.map(w => wizardBlock(w.data)).join('')}</div></li>`;
  }).join('');
  const merges = (brief.steps ?? []).filter((s, i) => s.merge && !held.some(h => h.step === i + 1)).length;
  const gaps = [...ledger.gaps, ...held.map(h => ({source: `Step ${h.step}`, reason: `held: ${h.reason}`}))];
  const verdict = `<p class="verdict"><b class="${merges ? 'good' : 'hold'}">Merge-ready: ${merges ? `${merges} PR${merges === 1 ? '' : 's'}` : 'none'}.</b> ${fill(brief.verdict, false)}</p>`;
  const banner = gaps.length ? `<p class="partial"><b>Partial read:</b> ${gaps.length} ${gaps.length === 1 ? 'gap' : 'gaps'} (${esc([...new Set(gaps.map(g => g.source))].slice(0, 4).join(', '))}). See Audit. An unknown is not zero.</p>` : '';

  const streams = brief.streams ?? [];
  const railHtml = (s, i) => `<article class="rail"><p><b>${esc(s.name)}</b>${s.line ? ` <span class="meta">· ${fill(s.line, false)}</span>` : ''}</p><svg id="rail-${i}" role="img" aria-label="${esc(s.stages.map((x, j) => `${x}: ${j < s.at ? 'done' : j === s.at ? 'now' : 'later'}`).join(', '))}"></svg><p class="rail-labels" aria-hidden="true">${s.stages.map((x, j) => `<span class="${j === s.at ? 'now' : ''}">${esc(x)}</span>`).join('')}</p></article>`;
  const briefRails = streams.slice(0, LIMITS.briefStreams);
  const moreStreams = streams.slice(LIMITS.briefStreams);
  const next = (brief.next ?? []).map(x => `<li>${fill(x, false)}</li>`).join('');
  const dnote = brief.deliveries ?? {};
  const delivery = (r, full) => {
    const n = dnote[r.key] ?? {};
    const d = r.data;
    return `<article class="line"${take([r.key])}><h3>${esc(n.title ?? d.names?.[0] ?? d.artifact)}</h3><p class="meta">${esc(d.thread)} · sent ${esc(dayHm(d.at))} · not marked seen</p>${n.summary ? `<p>${fill(n.summary, false)}</p>` : ''}${full || n.primary ? d.paths.map(p => `<pre class="path">${esc(p)}</pre>`).join('') : ''}</article>`;
  };
  const primary = rest(r => r.lane === 'reports' && dnote[r.key]?.primary).slice(0, LIMITS.briefDeliveries);
  const otherReports = ledger.rows.filter(r => r.lane === 'reports' && !primary.includes(r));
  const day = fmt(ledger.at, {weekday: 'short', month: 'short', day: 'numeric'});

  const briefing = `<section id="brief" aria-label="Briefing">
<p class="meta">${esc(day)} · ${esc(hm(ledger.at))} · ${esc(ledger.captain)} · read on the ${esc(macName(ledger.host))}</p>
${verdict}
${banner}
<h2>Action order <span class="meta">${(brief.steps ?? []).length} steps</span></h2>
${steps ? `<ol class="steps">${steps}</ol>` : '<p class="line">No action is due.</p>'}
${briefRails.length ? `<h2>Streams</h2><div class="rails">${briefRails.map(railHtml).join('')}</div>` : ''}
${next ? `<h2>Comes next, no action from you</h2><ul class="next">${next}</ul>` : ''}
${primary.length ? `<h2>Sent to you directly</h2>${primary.map(r => delivery(r, true)).join('')}` : ''}
<p class="meta line">${otherReports.length} more crew handoffs, the queue and the census are in the other tabs.</p>
</section>`;

  const holdNote = brief.hold ?? {}, notes = brief.notes ?? {};
  const why = r => notes[r.key] ?? holdNote[r.key] ?? r.reason;
  const item = (r, inner) => `<article class="line"${take([r.key])}>${inner}</article>`;
  const prItem = r => item(r, `<h3>${prLinks(r.id)} ${esc(r.data.title ?? '')}</h3><p>${esc(why(r))}</p>${r.data.gate && r.data.gate.state === 'OPEN' ? gateLine(r.data.gate) : ''}`);
  const generic = r => {
    if (r.kind === 'pr') return prItem(r);
    if (r.kind === 'wizard') return item(r, `<h3>${esc(r.data.name)}</h3><p>${esc(why(r))}</p>${wizardBlock(r.data)}`);
    if (r.kind === 'session') return item(r, `<h3>${esc(r.data.name)} login · ${esc(macName(r.data.host))}</h3><p>${esc(why(r))}</p>${r.data.login ? `<pre>${esc(r.data.login)}</pre>` : ''}`);
    if (r.kind === 'ask') return item(r, `<h3>${esc(r.data.title)}</h3><p class="meta">${esc(r.data.code)} · asked ${esc(dayHm(r.data.asked_at))}</p><p>${esc(why(r))}</p>`);
    if (r.kind === 'issue') return item(r, `<h3>${esc(r.id)} · ${esc(r.data.title)}</h3><p class="meta">${esc(why(r))}</p>`);
    if (r.kind === 'crew') return item(r, `<p><b>${esc(r.id)}</b> · ${esc(r.data.status)} · ${esc(r.data.title ?? '')}</p>`);
    return item(r, `<p>${esc(r.key)} · ${esc(why(r))}</p>`);
  };
  const heldItems = Object.keys(holdNote).map(k => rows.get(k)).map(generic).join('');
  const waits = rest(r => ['waits', 'parked', 'action'].includes(r.lane) && r.kind === 'pr').map(generic).join('');
  const asks = rest(r => r.lane === 'action' && ['ask', 'session'].includes(r.kind)).map(generic).join('');
  const wizards = rest(r => r.kind === 'wizard' && r.lane === 'parked').map(generic).join('');
  const issues = rest(r => r.kind === 'issue').map(generic).join('');
  const crew = rest(r => r.kind === 'crew' && r.lane === 'crew').map(generic).join('');
  const peers = Array.isArray(ledger.peers) ? ledger.peers.map(p => `${macName(p.name)} (${p.name}): ${p.online ? 'online' : 'offline'}, last seen ${dayHm(p.lastSeen)}`).join('; ') : 'Tailscale read unavailable';
  const queue = `<section id="queue" aria-label="Queue" hidden>
${heldItems ? `<h2>Held on purpose</h2>${heldItems}` : ''}
<h2>Other PRs in scope</h2>${waits || '<p class="line">None.</p>'}
${asks ? `<h2>Asks and logins</h2>${asks}` : ''}
<h2>Incomplete wizards: do not run</h2>${wizards || '<p class="line">None in this read.</p>'}
<h2>Macs</h2><p class="line">${esc(macName(ledger.host))}: read ${esc(hm(ledger.macAt))}. ${esc(peers)}. Wizard state on another Mac is not read.</p>
${moreStreams.length ? `<h2>More streams</h2>${moreStreams.map(s => `<p class="line"><b>${esc(s.name)}</b> · ${esc(s.stages[s.at] ?? 'done')} (${Math.min(s.at, s.stages.length)}/${s.stages.length})${s.line ? ` · ${fill(s.line, false)}` : ''}</p>`).join('')}` : ''}
${issues ? `<h2>Issues</h2>${issues}` : ''}
${crew ? `<h2>Live crew</h2>${crew}` : ''}
</section>`;

  const closed = rest(r => r.lane === 'closed');
  const closedHtml = closed.map(r => r.kind === 'pr'
    ? `<p class="line"${take([r.key])}>${prLinks(r.id)} ${esc(r.data.title ?? '')} · ${esc(r.reason)}${r.data.closedAt ? ` ${esc(dayHm(r.data.closedAt))}` : ''}</p>`
    : `<p class="mono"${take([r.key])}>${esc(r.kind)} · ${esc(r.kind === 'wizard' ? r.data.path : r.id)} · ${esc(r.reason)}</p>`).join('');
  const reportsHtml = rest(r => r.lane === 'reports').map(r => delivery(r, true)).join('');
  const outside = new Map();
  for (const r of rest(r => r.lane === 'outside')) { if (!outside.has(r.data.repo)) outside.set(r.data.repo, []); outside.get(r.data.repo).push(r); }
  const outsideHtml = [...outside].sort(([a], [b]) => a.localeCompare(b)).map(([repo, rs]) => `<article class="line"><h3>${esc(repo)} <span class="meta">${rs.length}</span></h3><p class="outside">${rs.map(r => `<span${take([r.key])}>${prLinks(r.id)}${r.data.roles.includes('review_requested') ? ' · review request' : ''}</span>`).join(' ')}</p></article>`).join('');
  const audit = `<section id="audit" aria-label="Audit" hidden>
<h2>Crew handoffs not marked seen <span class="meta">${otherReports.length}</span></h2>${reportsHtml || '<p class="line">None.</p>'}
<p class="meta line">When Chun says “seen”, the Captain adds these keys to ${esc(ledger.drive)}/overviews/acks.json.</p>
<h2>Sources and gaps</h2>
<p class="line">Read ${esc(dayHm(ledger.at))}. Mac ${esc(hm(ledger.macAt))} via ${esc(ledger.opsSource ?? 'ops-status unavailable')}. Newest Captain message ${esc(hm(ledger.newest_captain?.at))}. ${ledger.sourceKeys.length} items; reads: ${esc(Object.entries(ledger.reads).map(([k, v]) => `${k} ${v}`).join(', '))}.</p>
${gaps.map(g => `<p class="line gap"><b>${esc(g.source)}:</b> ${esc(g.reason)}</p>`).join('') || '<p class="line meta">No known gap.</p>'}
<h2>Done or closed <span class="meta">${closed.length}</span></h2>${closedHtml}
<h2>Open PRs outside this effort <span class="meta">${[...outside.values()].flat().length}</span></h2>${outsideHtml}
</section>`;

  const unplaced = ledger.rows.filter(r => !placed.has(r.key));
  if (unplaced.length) throw Error('render left items unplaced: ' + unplaced.map(r => r.key).join(', '));
  const css = `<style>
#brief,#queue,#audit{font:13px/1.42 var(--font);color:var(--text);overflow-wrap:anywhere}
#brief[hidden],#queue[hidden],#audit[hidden]{display:none}
#brief :is(p,h2,h3,ul,ol),#queue :is(p,h2,h3),#audit :is(p,h2,h3){margin:0;font-size:inherit}
#brief a,#queue a,#audit a{color:var(--accent);text-underline-offset:2px}
#brief h2,#queue h2,#audit h2{border-bottom:1px solid var(--border);color:var(--accent);font-weight:650;padding:8px 0 4px;display:flex;justify-content:space-between;gap:8px}
#brief h3,#queue h3,#audit h3{font-weight:620}
#brief pre,#queue pre,#audit pre{font:12px/1.45 var(--mono);background:var(--surface);color:var(--text);white-space:pre-wrap;overflow-wrap:anywhere;margin:3px 0 0;padding:3px 6px;user-select:all}
.good{color:var(--positive)}.hold,.partial b,.gap b{color:var(--warning)}
.meta,.gate,.when,.why{font-size:12px;color:var(--muted)}
.why b{color:var(--text);font-weight:600}.when b{color:var(--text);font-weight:600}
.gate,.mono{font:12px/1.45 var(--mono);color:var(--muted)}
.verdict{padding:4px 0}.partial{font-size:12px;padding:2px 0 4px}
.line{border-bottom:1px solid var(--grid);padding:5px 0}
.steps{list-style:none;padding:0}
.steps li{display:grid;grid-template-columns:20px minmax(0,1fr);border-bottom:1px solid var(--grid);padding:5px 0}
.steps .n{color:var(--accent);font:12px/1.6 var(--mono)}
.next{padding-left:16px}.next li{padding:2px 0}
.rails{display:grid;grid-template-columns:minmax(0,1fr);column-gap:14px}
.rail{padding:4px 0}.rail svg{display:block;width:100%;height:14px}
.rail-labels{display:flex;justify-content:space-between;gap:6px;font-size:11px;line-height:1.3;color:var(--muted)}.rail-labels span{overflow-wrap:normal;text-align:center}.rail-labels span:first-child{text-align:left}.rail-labels span:last-child{text-align:right}.rail-labels .now{color:var(--text);font-weight:600}
.outside span{display:inline-block;padding-inline-end:10px}
@media (min-width:650px){.rails{grid-template-columns:repeat(${Math.max(1, briefRails.length)},minmax(0,1fr))}}
</style>`;
  const rails = briefRails.map((s, i) => ({id: i, n: s.stages.length, at: s.at, names: s.stages}));
  const script = `<script>
(() => {
 const rails=${JSON.stringify(rails).replaceAll('<', '\\u003c')};
 const ids={Briefing:'brief',Queue:'queue',Audit:'audit'};
 const show=v=>Object.entries(ids).forEach(([n,id])=>{document.getElementById(id).hidden=n!==v;});
 const fill=['var(--positive)','var(--warning)','var(--border)'];
 const draw=()=>{
  if(!window.visual||document.getElementById('brief').hidden)return;
  for(const r of rails){
   const svg=document.getElementById('rail-'+r.id); if(!svg)continue;
   const w=svg.clientWidth||300, inner=w-12;
   svg.setAttribute('viewBox','0 0 '+w+' 14');
   let m='<line x1="6" y1="7" x2="'+(w-6)+'" y2="7" stroke="var(--grid)" stroke-width="2"></line>';
   for(let i=0;i<r.n;i++){const st=i<r.at?0:i===r.at?1:2,x=6+i*inner/Math.max(1,r.n-1);
    m+='<circle id="rail-'+r.id+'-'+i+'" data-series="'+r.id+'" data-label="'+r.names[i].replace(/"/g,'')+'" data-value="'+['done','now','later'][st]+'" cx="'+x+'" cy="7" r="'+(st===1?5:4)+'" fill="'+fill[st]+'"></circle>';}
   window.visual.render(svg,m);
  }
 };
 const init=()=>{if(!window.visual)return;show(window.visual.get('overview-view')||'Briefing');draw();
  window.visual.on('change',(s,n)=>{if(n==='overview-view'){show(s[n]);draw();}});
  window.addEventListener('resize',draw);window.addEventListener('themechange',draw);};
 if(window.visual)init();else window.addEventListener('load',init,{once:true});
})();
</script>`;
  const overview = `${css}
<app-tabs name="overview-view" options='["Briefing","Queue","Audit"]' value="Briefing"></app-tabs>
${briefing}
${queue}
${audit}
${script}`;
  const report = {held, gaps, merges, steps: (brief.steps ?? []).length, keys: placed.size};
  const pageErrors = checkPage(overview, ledger, report);
  if (pageErrors.length) throw Error('page failed verify:\n' + pageErrors.join('\n'));
  const chatPlain = s => String(s).replace(/\{pr:(?:([^}#]+)#)?(\d+)\}/g, (_, r, n) => `${(r ?? repo0).split('/')[1] ?? ''}#${n}`).replace(/\{t:([^}]+)\}/g, (_, t) => hm(t));
  const s1 = brief.steps?.[0];
  const chat = [`**Merge-ready: ${merges ? `${merges} PR${merges === 1 ? '' : 's'}` : 'none'}.** ${chatPlain(brief.verdict)}`,
    s1 ? `First: ${chatPlain(s1.action)}${held.some(h => h.step === 1) ? ' (held: see the overview)' : ''}` : 'No action is due.',
    gaps.length ? `Partial read: ${gaps.length} ${gaps.length === 1 ? 'gap' : 'gaps'}, listed in Audit.` : null].filter(Boolean).join('\n') + '\n';
  return {overview, chat, report};
}

export function preview(overview, title) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark;--font:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;--mono:ui-monospace,SFMono-Regular,monospace;--text:light-dark(#202636,#e6e9f0);--muted:light-dark(#526075,#aeb9ce);--border:light-dark(#bdcadd,#5a6980);--grid:light-dark(#dbe3ed,#384659);--accent:light-dark(#254f9a,#9ebeff);--positive:light-dark(#116344,#78dcae);--warning:light-dark(#884900,#f4b86b);--surface:light-dark(#ebf1f8,#202b3d)}
*{box-sizing:border-box}body{margin:0;background:light-dark(#f8faff,#131c29);color:var(--text)}main{max-width:760px;margin:auto;padding:14px}
nav{display:flex;gap:2px;border-bottom:1px solid var(--border);margin-bottom:4px}nav button{font:600 13px/1.4 var(--font);background:none;border:0;color:var(--muted);padding:6px 8px}nav button[aria-pressed="true"]{color:var(--accent);box-shadow:0 1px var(--accent)}app-tabs{display:none}</style></head>
<body><main><nav><button aria-pressed="true">Briefing</button><button aria-pressed="false">Queue</button><button aria-pressed="false">Audit</button></nav>
<script>window.visual=(()=>{let v='Briefing';const ls=[];document.querySelectorAll('nav button').forEach(b=>b.addEventListener('click',()=>{v=b.textContent;document.querySelectorAll('nav button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));ls.forEach(f=>f({'overview-view':v},'overview-view'));}));return{get:()=>v,on:(e,f)=>{if(e==='change')ls.push(f);},render:(svg,m)=>{svg.innerHTML=m;}};})();</script>
${overview}</main></body></html>\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [lp = 'ledger.json', bp = 'brief.json', out = '.'] = process.argv.slice(2);
  const ledger = JSON.parse(readFileSync(lp, 'utf8')), brief = JSON.parse(readFileSync(bp, 'utf8'));
  const {overview, chat, report} = render(ledger, brief);
  writeFileSync(join(out, 'overview.html'), overview);
  writeFileSync(join(out, 'preview.html'), preview(overview, `${ledger.captain} overview`));
  writeFileSync(join(out, 'chat.md'), chat);
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1) + '\n');
  for (const h of report.held) console.log(`HELD step ${h.step}: ${h.reason}`);
  console.log(`rendered ${report.keys} keys, ${report.steps} steps, ${report.merges} merges, ${report.gaps.length} gaps, ${Buffer.byteLength(overview)} bytes`);
}
