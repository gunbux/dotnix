// Render the overview from the ledger (facts) and brief.json (judgment).
// Usage: node render.mjs ledger.json brief.json [outDir]
// Writes overview.html (show_visual fragment), preview.html, chat.md and report.json.
// Throws when the brief fails a check; holds a step in place when its live gate fails.
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gateProblems, safeWizard} from './ledger.mjs';
import {checkBrief, checkPage, keysOf, LIMITS, TABS} from './verify.mjs';
import {page} from './preview.mjs';

const TZ = 'America/Los_Angeles';
const PR = /\{pr:(?:([^}#]+)#)?(\d+)\}/g, T = /\{t:([^}]+)\}/g;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// JSON that breaks between values, never inside a string, so that each line stays well under LIMITS.line after escaping.
const WRAP = LIMITS.line * 0.6;
const json = v => {
  const s = JSON.stringify(v) ?? 'null';
  if (s.length <= WRAP || v === null || typeof v !== 'object') return s;
  const a = Array.isArray(v), parts = a ? v.map(json) : Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => JSON.stringify(k) + ':' + json(x));
  return (a ? '[' : '{') + '\n' + parts.join(',\n') + '\n' + (a ? ']' : '}');
};
// Text for a <p>: break at spaces so no line passes WRAP.
const para = s => s.split(' ').reduce((o, w) => { if (o.at(-1) && o.at(-1).length + w.length + 1 > WRAP) o.push(w); else o[o.length - 1] = o.at(-1) ? o.at(-1) + ' ' + w : w; return o; }, ['']).join('\n');
const attr = v => json(v).replace(/[&<>']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;'}[c]));
const literal = v => json(v).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const iso = t => typeof t === 'string' && !Number.isNaN(Date.parse(t));
const fmt = (t, o) => iso(t) ? new Intl.DateTimeFormat('en-US', {timeZone: TZ, ...o}).format(new Date(t)) : 'time unverified';
const hm = t => fmt(t, {hour: 'numeric', minute: '2-digit', timeZoneName: 'short'});
const clock = t => fmt(t, {hour: 'numeric', minute: '2-digit'});
const dayHm = t => fmt(t, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
const macName = h => !h ? 'Mac unverified' : /mac-?mini/i.test(h) ? 'Mac Mini' : /macbook-?pro/i.test(h) ? 'MacBook Pro' : /macbook-?air/i.test(h) ? 'MacBook Air' : h;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const lcp = xs => xs.reduce((p, x) => { let i = 0; while (i < p.length && p[i] === x[i]) i++; return p.slice(0, i); }, xs[0] ?? '');
// Write a set of keys as a prefix tree so a shared folder or repository is written once:
// {g: prefix, k: [suffixes], c: [subtrees]}. Each key is the g of its node and of every enclosing node, then k.
const pack = keys => {
  keys = [...keys].sort();
  if (keys.length === 1) return {k: keys[0]};
  let g = lcp(keys);
  g = g.slice(0, Math.max(...[...'/#:-'].map(c => g.lastIndexOf(c))) + 1);
  const parts = new Map();
  for (const r of keys.map(k => k.slice(g.length))) { const seg = r.match(/^[^/#:-]+[/#:-]/)?.[0] ?? ''; parts.set(seg, [...(parts.get(seg) ?? []), r]); }
  const k = [], c = [];
  for (const [seg, rs] of parts) if (seg && (rs.length - 1) * seg.length > 16) c.push(pack(rs)); else k.push(...rs);
  return {...(g ? {g} : {}), ...(k.length ? {k} : {}), ...(c.length ? {c} : {})};
};
const base = p => String(p).split('/').pop();
const prefix = keys => { if (keys.length < 2) return ''; const g = lcp(keys); return g.slice(0, Math.max(...[...'/#:-'].map(c => g.lastIndexOf(c))) + 1); };
// A list whose items share a key prefix: {g: prefix, i: [items, each k without the prefix]}.
const list = items => { const g = prefix(items.map(x => x.k)); return {...(g ? {g} : {}), i: items.map(x => ({...x, k: x.k.slice(g.length)}))}; };
const LIST = 12;
// The Streams board: one lane per state, in the order Chun reads them. A waiting-on-chun stream stays in
// Needs you when it stalls, with its idle age in the stall colour. Handed off and done fold behind a toggle.
export const LANES = [['you', 'Needs you', 'warning'], ['stalled', 'Stalled', 'negative'], ['waiting', 'Waiting on others', 'chart-5'],
  ['moving', 'Moving', 'positive'], ['parked', 'Parked', 'faint'], ['handed-off', 'Handed off', 'chart-6'], ['done', 'Done', 'chart-3']];
const LANE_IDS = LANES.map(l => l[0]), FOLDED = ['handed-off', 'done'];
export const laneOf = x => x.state === 'waiting-on-chun' ? 'you' : x.shown === 'stalled' ? 'stalled' : x.shown.startsWith('waiting-on-') ? 'waiting' : x.shown === 'ongoing' ? 'moving' : x.shown;
const cut = (s, n = 40, clause = true) => { if (clause) s = s.replace(/\.$/, '').split(/,\s|;\s|\.\s/)[0]; return s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n - 1)) + '…'; };

export function render(ledger, brief) {
  const errors = checkBrief(ledger, brief);
  if (errors.length) throw Error('brief.json failed verify:\n' + errors.join('\n'));
  const repo0 = (ledger.workRepos?.[0] ?? '').toLowerCase();
  const prId = (r, n) => `${(r ?? repo0).toLowerCase()}#${n}`;
  const short = id => { const [r, n] = id.split('#'); return r === repo0 ? '#' + n : `${r.split('/')[1]}#${n}`; };
  const txt = s => String(s ?? '').replace(PR, (_, r, n) => short(prId(r, n))).replace(T, (_, t) => hm(t)).replace(/\*\*([^*]+)\*\*/g, '$1');
  const rows = new Map(ledger.rows.map(r => [r.key, r]));
  const placed = new Set();
  const take = keys => { for (const k of keys) { if (placed.has(k)) throw Error(`render placed ${k} twice`); placed.add(k); } return keys; };
  const rest = pred => ledger.rows.filter(r => !placed.has(r.key) && pred(r));
  const hold = brief.hold ?? {}, notes = brief.notes ?? {};
  const why = r => notes[r.key] ?? hold[r.key] ?? r.reason;
  const gateShort = g => { if (!g) return 'gates unread'; const p = gateProblems(g, true); return p.length ? p.join(', ') : 'Ready'; };
  const gateLine = r => {
    const g = r.data.gate, p = gateProblems(g, true), s = Object.values(g?.scores ?? {});
    return `${short(r.id)} ${g?.head?.slice(0, 10) ?? 'head?'} · ${p.length ? p.join(' · ') : `Greptile ${s.map(x => x.score + '/5').join(' ')} · CI green · 0 threads`}`;
  };
  const ops = {host: ledger.host, at: ledger.macAt};
  const held = [];

  const steps = (brief.steps ?? []).map((s, i) => {
    const keys = take(s.keys ?? []);
    const items = keys.map(k => rows.get(k));
    const prs = items.filter(r => r.kind === 'pr'), wiz = items.filter(r => r.kind === 'wizard');
    const reasons = [];
    if (s.merge) {
      const g = prs[0]?.data.gate, p = gateProblems(g);
      if (p.length) reasons.push(`${short(prs[0].id)}: ${p.join(', ')}`);
      if (s.head && g?.head && !g.head.startsWith(s.head)) reasons.push(`head is ${g.head.slice(0, 10)}, brief read ${s.head}`);
    }
    for (const w of wiz) { const bad = safeWizard(w.data, ops); if (bad) reasons.push(`${w.data.name}: ${bad}`); }
    const h = reasons.join('; ');
    if (h) held.push({step: i + 1, keys, reason: h});
    const o = {};
    if (keys.length) o.k = keys;
    if (h) o.h = h;
    o.y = txt(s.why);
    if (s.merge && !h) o.m = 1;
    const g = prs.filter(r => r.data.gate).map(gateLine);
    if (g.length) o.q = g;
    const ids = [...new Set([...prs.map(r => r.id), ...[...String(s.action).matchAll(PR)].map(m => prId(m[1], m[2]))])];
    if (ids.length) o.i = ids;
    const w = wiz.map(r => ({m: macName(r.data.host), s: `${r.data.stages_done}/${r.data.stages_total} stages done · next: ${r.data.next_stage ?? 'unverified'}`, p: r.data.path}));
    if (w.length) o.w = w;
    return {o, row: [String(i + 1), h ? `Held, do not act yet: ${s.what ? txt(s.what) + ' ' : ''}(${h}).` : `${txt(s.when)}: ${txt(s.action)}`, txt(s.where)],
      label: `${i + 1} · ${h ? (s.what ? 'Held: ' + cut(txt(s.what), 28) : 'Held') : cut(txt(s.action), 34)}`};
  });
  const merges = steps.filter(x => x.o.m);
  const stepOf = new Map(steps.flatMap((x, i) => (x.o.k ?? []).map(k => [k, i + 1])));
  const gaps = [...ledger.gaps, ...held.map(h => ({source: `Step ${h.step}`, reason: `held: ${h.reason}`}))];

  const nextLines = (brief.next ?? []).map(txt);
  const crew = rest(r => r.kind === 'crew' && r.lane === 'crew').map(r => {
    take([r.key]);
    const d = r.data;
    return {k: r.key, s: d.status, d: d.doing ? txt(d.doing) : `No report yet. Title: ${txt(d.title ?? '')}`, at: clock(d.doingAt ?? d.updatedAt)};
  }).sort((a, b) => (a.s === 'idle') - (b.s === 'idle'));

  const effort = [
    ...steps.flatMap((x, i) => (x.o.k ?? []).map(k => rows.get(k)).filter(r => r.kind === 'pr').map(r => ({i: r.id, r: [short(r.id), r.data.title ?? '', gateShort(r.data.gate), x.o.h ? `Step ${i + 1}, held` : `Step ${i + 1}`]}))),
    ...rest(r => r.kind === 'pr' && ['action', 'waits', 'parked'].includes(r.lane) && !(r.key in hold))
      .map(r => ({k: take([r.key])[0], r: [short(r.id), r.data.title ?? '', gateShort(r.data.gate), txt(why(r))]}))];

  const label = r => {
    const d = r.data ?? {};
    if (r.kind === 'pr') return `${short(r.id)} ${cut(d.title ?? '', 60, false)}`;
    if (r.kind === 'wizard') return d.name;
    if (r.kind === 'session') return `${d.name} login · ${macName(d.host)}`;
    if (r.kind === 'ask') return `${d.code} ask: ${d.title}`;
    if (r.kind === 'issue') return `${r.id} ${cut(d.title ?? '', 60, false)}`;
    if (r.kind === 'crew') return `${r.id} ${d.title ?? ''}`;
    if (r.kind === 'delivery') return d.names?.[0] ?? d.artifact;
    return r.key;
  };
  const dropped = Object.keys(hold).map(k => rows.get(k)).map(r => ({k: take([r.key])[0], r: [label(r), txt(hold[r.key])]}));

  const dnote = brief.deliveries ?? {};
  const dels = rest(r => r.kind === 'delivery' && ['reports', 'closed'].includes(r.lane))
    .sort((a, b) => !!dnote[b.key]?.primary - !!dnote[a.key]?.primary || String(b.data.at).localeCompare(String(a.data.at)));
  const allPaths = dels.flatMap(r => r.data.paths ?? []);
  const dp = lcp(allPaths).replace(/[^/]*$/, '');
  const deliveries = dels.map(r => {
    take([r.key]);
    const d = r.data, n = dnote[r.key] ?? {};
    const name = d.names?.[0] && !d.names[0].includes('://') && d.names[0] !== d.artifact ? d.names[0] : base(d.artifact);
    const p = (d.paths ?? []).map(p => p.slice(dp.length));
    return {k: r.key, r: [(n.title ?? name) + (n.summary ? `: ${txt(n.summary)}` : ''), dayHm(d.at)], ...(p.length === 1 && p[0] === d.artifact ? {} : {p}), ...(r.lane === 'closed' ? {a: 1} : {})};
  });
  const issues = rest(r => r.kind === 'issue' && r.lane !== 'closed').map(r => ({k: take([r.key])[0], r: [txt(r.reason).replace(/\.$/, ''), r.data.title ?? '']}));

  const outRows = rest(r => r.lane === 'outside');
  take(outRows.map(r => r.key));
  const others = outRows.length ? {...pack(outRows.map(r => r.key)), v: outRows.filter(r => r.data.roles?.includes('review_requested')).map(r => r.id)} : {};
  const outRepos = new Set(outRows.map(r => r.data.repo)).size;

  const nouns = {pr: 'PR', wizard: 'wizard', crew: 'crew thread', session: 'login', issue: 'issue', ask: 'ask', delivery: 'crew handoff'};
  const grouped = pred => {
    const groups = new Map();
    for (const r of rest(pred)) { const id = r.kind + '|' + why(r); groups.set(id, [...(groups.get(id) ?? []), r]); }
    return [...groups.values()].map(rs => {
      if (rs.length === 1 && rs[0].lane !== 'closed') return {k: take([rs[0].key])[0], r: [label(rs[0]), txt(why(rs[0]))]};
      const keys = take(rs.map(r => r.key));
      return {...pack(keys), r: [plural(rs.length, nouns[rs[0].kind] ?? rs[0].kind), txt(why(rs[0])).replace(/\.$/, '')], ...(keys.length <= LIST ? {l: 1} : {})};
    });
  };
  const closed = rest(r => r.lane === 'closed');
  take(closed.map(r => r.key));
  const done = closed.length ? pack(closed.map(r => r.key)) : {};
  const doneBy = Object.entries(closed.reduce((m, r) => ({...m, [r.kind]: (m[r.kind] ?? 0) + 1}), {})).map(([k, n]) => plural(n, nouns[k] ?? k)).join(', ');
  dropped.push(...grouped(() => true));
  const unplaced = ledger.rows.filter(r => !placed.has(r.key));
  if (unplaced.length) throw Error('render left items unplaced: ' + unplaced.map(r => r.key).join(', '));

  const reg = ledger.streams.rows, bs = brief.streams ?? {};
  const idleText = ms => ms == null ? '?' : ms < 3600e3 ? Math.max(1, Math.round(ms / 60e3)) + 'm' : ms < 48 * 3600e3 ? Math.round(ms / 3600e3) + 'h' : Math.round(ms / 864e5) + 'd';
  const listed = reg.filter(x => !x.omit).map(x => ({...x, lane: laneOf(x)}))
    .sort((a, b) => LANE_IDS.indexOf(a.lane) - LANE_IDS.indexOf(b.lane) || (b.idle ?? -1) - (a.idle ?? -1));
  const sr = listed.map(x => {
    const b = bs[x.id] ?? {}, next = x.next && x.next !== '-' ? txt(x.next) : '';
    return {id: x.id, s: x.shown, ...(x.lane !== laneOf({state: x.shown, shown: x.shown}) ? {l: x.lane} : {}), n: x.name, i: idleText(x.idle), ...(x.owner && x.owner !== '-' ? {o: x.owner} : {}),
      w: txt(b.line ?? x.where), ...(next ? {x: next} : {}), ...(x.issues.length ? {is: x.issues} : {}), ...(b.stages ? {t: b.stages, a: b.at} : {})};
  });
  const so = reg.filter(x => x.omit).map(x => ({id: x.id, r: [x.name, `${x.omit.reason ?? 'no reason'} (you said: “${x.omit.approved ?? ''}”)`]}));
  const count = id => listed.filter(x => x.lane === id).length;
  const tally = LANES.filter(([id]) => count(id)).map(([id, label]) => `${count(id)} ${label.toLowerCase()}`).join(', ');
  const streamLine = `${plural(reg.length, 'stream')}: ${tally}${so.length ? `, ${so.length} omitted with your approval` : ''}.`;
  const stalled = listed.filter(x => x.shown === 'stalled');
  const folded = listed.filter(x => FOLDED.includes(x.lane)).length;
  const D = {r: repo0, s: steps.map(x => x.o), sr, ...(so.length ? {so} : {}),
    c: list(crew), pr: effort, out: others, dl: list(deliveries), dp, is: list(issues), x: dropped, done};
  const size = o => keysOf(o).length;

  const coverage = `${ledger.sourceKeys.length} items read, each placed once: ${steps.reduce((n, x) => n + (x.o.k?.length ?? 0), 0)} in steps, ${size(effort)} more PRs, ${crew.length} live crew, ${deliveries.length} handoffs, ${issues.length} issues, ${size(dropped)} held or dropped, ${outRows.length} PRs in ${outRepos} other repos, ${closed.length} done or closed${doneBy ? ` (${doneBy})` : ''}.`;
  const peers = Array.isArray(ledger.peers) ? ledger.peers.map(p => `${macName(p.name)} ${p.online ? 'online' : 'offline'}, seen ${dayHm(p.lastSeen)}`).join('; ') : 'Tailscale read unavailable';
  const sources = `Read ${dayHm(ledger.at)} on the ${macName(ledger.host)}; Mac state ${hm(ledger.macAt)} via ${String(ledger.opsSource ?? 'ops-status unavailable').split('/').pop()}; newest Captain message ${hm(ledger.newest_captain?.at)}. Reads: ${Object.entries(ledger.reads ?? {}).map(([k, v]) => `${k} ${v}`).join(', ')}. ${peers}.`;

  const running = crew.filter(c => c.s !== 'idle');
  const stats = [
    ['Your steps', steps.length, [steps.filter((x, i) => !x.o.h && /^now\b/i.test(brief.steps[i].when)).length + ' now', held.length ? held.length + ' held' : ''].filter(Boolean).join(' · ')],
    ['Merge-ready', merges.length, merges.map(x => short(x.o.i[0])).join(' ') || 'none'],
    ['Crew running', running.length, running.map(c => c.k.slice(5)).join(' ') || 'none'],
    ...(gaps.length ? [['Read gaps', gaps.length, cut(`${gaps[0].source}: ${gaps[0].reason}`, 44)]] : [])];
  const panel = (t, ...body) => `<div class="pn" data-tab="${t}"${t === TABS[0] ? '' : ' hidden'}>\n${body.filter(Boolean).join('\n')}\n</div>`;
  const table = (id, cols, rs = []) => `<app-table id="${id}" columns='${attr(cols)}' rows='${attr(rs)}'></app-table>`;
  const verdict = `<b class="${merges.length ? 'ok' : 'wn'}">Merge-ready: ${merges.length ? plural(merges.length, 'PR') : 'none'}.</b> ${esc(txt(brief.verdict))}` +
    (gaps.length ? ` <span class="wn"><b>Partial read:</b> ${plural(gaps.length, 'gap')} (${esc([...new Set(gaps.map(g => g.source))].slice(0, 3).join(', '))}), in Audit. An unknown is not zero.</span>` : '');
  const css = `<style>
[hidden]{display:none!important}
.pn{display:flex;flex-direction:column;gap:12px}
.o,.l,#dt,#sd{margin:0;padding:0;font:13px/1.45 var(--font);color:var(--text);overflow-wrap:anywhere}
.l,#dt,#sd{list-style:none;display:grid;gap:3px}.l{display:flex;flex-wrap:wrap;column-gap:16px}
.m{color:var(--muted);font-size:12px}
.ok{color:var(--positive)}.wn b,b.wn{color:var(--warning)}
.o a,.l a,#dt a,#sd a{color:var(--accent)}
#dt code,#dt pre,.o code{font:12px/1.45 var(--mono);color:var(--muted)}
#dt pre{margin:0;color:var(--text);white-space:pre-wrap;overflow-wrap:anywhere;user-select:all}
.bd{display:flex;flex-direction:column;gap:10px}.ln{display:flex;flex-direction:column;gap:5px}
.lh{display:flex;align-items:center;gap:6px;font:600 12px/1.3 var(--font);color:var(--muted)}.lh b{color:var(--text)}
.cs{display:flex;flex-wrap:wrap;gap:5px}
.c{display:inline-flex;flex-wrap:wrap;align-items:center;gap:2px 6px;max-width:100%;padding:3px 9px;border-radius:12px;background:var(--surface);font:12px/1.4 var(--font);color:var(--text);cursor:pointer}
.c.on{color:var(--accent);font-weight:600}.c .a{color:var(--muted)}.c .a.z{color:var(--negative)}.c .w{font:11px var(--mono);color:var(--faint)}
.d,.t span{display:inline-block;width:7px;height:7px;border-radius:4px;flex:none}.t{display:inline-flex;gap:3px;align-items:center}
.t .s0{background:var(--chart-3)}.t .s1{background:var(--chart-1);width:9px;height:9px;border-radius:5px}.t .s2{background:var(--grid)}
#road{display:block;overflow:visible}#road text{font:12px var(--font);fill:var(--muted)}#road .n{fill:var(--text);font-weight:600}
</style>`;
  const markup = [
    css,
    `<app-tabs name="view" options='${attr(TABS)}' value="${TABS[0]}"></app-tabs>`,
    `<div>${stats.map(([l, v, n]) => `<app-stat label="${esc(l)}" value="${esc(v)}" note="${esc(n)}"></app-stat>`).join('')}</div>`,
    panel('Do now',
      `<p class="o">${para(verdict)}</p>`,
      table('t-do', ['#', 'Do', 'Where'], steps.map(x => x.row)),
      `<app-select name="step" label="Step" options='${attr(steps.map((x, i) => ({value: String(i + 1), label: x.label})))}' value="1"></app-select>`,
      '<ul id="dt"></ul>'),
    panel('Streams',
      '<div id="board" class="bd"></div>',
      `<app-select name="stream" label="Stream" options='${attr(sr.map(x => x.n))}' value="${esc(sr[0]?.n ?? '')}"></app-select>`,
      '<ul id="sd"></ul>',
      folded ? `<app-toggle name="folded" label="Show handed off and done (${folded})"></app-toggle>` : '',
      folded ? '<div id="board2" class="bd" data-if="folded" hidden></div>' : '',
      nextLines.length ? `<p class="o m">${para(`Runs without you: ${esc(nextLines.join(' '))}`)}</p>` : ''),
    panel('PRs',
      table('t-pr', ['PR', 'What', 'Gate', 'Next']),
      '<ul id="l-pr" class="l"></ul>',
      '<app-toggle name="others" label="Other repos"></app-toggle>',
      `<div class="pn" data-if="others" hidden>${table('t-out', ['Repo', 'Open', 'PRs'])}</div>`),
    panel('Crew',
      table('t-crew', ['Thread', 'State', 'Doing']),
      table('t-is', ['Issue', 'State', 'What']),
      `<app-toggle name="handoffs" label="Show handoffs (${deliveries.filter(d => !d.a).length})"></app-toggle>`,
      `<div class="pn" data-if="handoffs" hidden>`,
      table('t-dl', ['From', 'What', 'Sent', 'Path']),
      `<p class="o m">${para(`${dp ? `Paths are under <code>${esc(dp)}</code>. ` : ''}When Chun says “seen”, the Captain adds the keys to ${esc(ledger.drive)}/overviews/acks.json.`)}</p>`,
      '<app-toggle name="acked" label="Show acknowledged"></app-toggle>',
      '</div>'),
    panel('Audit',
      table('t-x', ['Item', 'Why']),
      so.length ? `<p class="o"><b>Streams left out with your approval:</b> ${para(esc(so.map(x => x.r.join(': ')).join('; ')))}</p>` : '',
      '<ul id="l-x" class="l"></ul>',
      `<p class="o">${para(esc(coverage))}</p>`,
      `<p class="o m">${para(esc(sources))}</p>`,
      ...gaps.map(g => `<p class="o wn"><b>${esc(g.source)}:</b> ${para(esc(g.reason))}</p>`)),
  ].filter(Boolean).join('\n');
  const script = `<script>
{const D=${literal(D)};
` + SCRIPT + '}\n</script>';
  const overview = markup + '\n' + script + '\n';
  const report = {held, gaps, merges: merges.length, steps: steps.length, keys: placed.size, bytes: Buffer.byteLength(overview)};
  const pageErrors = checkPage(overview, ledger, report);
  if (pageErrors.length) throw Error('page failed verify:\n' + pageErrors.join('\n'));
  const s1 = brief.steps?.[0];
  const chat = [`**Merge-ready: ${merges.length ? plural(merges.length, 'PR') : 'none'}.** ${txt(brief.verdict)}`,
    `${streamLine}${stalled.length ? ` Stalled: ${stalled.map(x => x.name).join('; ')}.` : ''}`,
    s1 ? `First: ${txt(s1.action)}${held.some(h => h.step === 1) ? ' (held: see the overview)' : ''}` : 'No action is due.',
    gaps.length ? `Partial read: ${plural(gaps.length, 'gap')}, listed in Audit.` : null].filter(Boolean).join('\n') + '\n';
  return {overview, chat, report};
}

// The fragment's one script. It reads D, fills the tables, shows the selected tab, step and stream, and draws the Streams board.
const SCRIPT = String.raw`const $=i=>document.getElementById(i),V=()=>window.visual,st=()=>V()?.state??{},
E=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),
K=(o,p='')=>{p+=o.g??'';return[...[].concat(o.k??[]).map(k=>p+k),...(o.c??[]).flatMap(c=>K(c,p))]},
I=o=>(o.i??[]).map(x=>({...x,K:K(x,o.g)})),C=I(D.c),id=x=>x.K[0].split(':')[1],
S=k=>k.startsWith('pr:')?k.slice(3).replace(D.r+'#','#').replace(/^[^/]+\//,''):k.split(/[/:]/).pop().replace(/\.sh$/,''),
L=i=>{const[r,n]=i.split('#');return'<li>'+E(S('pr:'+i))+' <a href="https://github.com/'+E(r)+'/pull/'+n+'">GitHub</a> · <a href="https://app.greptile.com/'+E(r)+'/pull/'+n+'">Greptile</a></li>'},
B=c=>String(c).replace(/([/_.-])(?=\S)/g,'$1\u200b').replace(/[^\s\u200b]{10}(?=[^\s\u200b])/g,'$&\u200b'),
R=(i,a)=>{const e=$(i),n=e.cloneNode();n.setAttribute('rows',JSON.stringify(a.map(r=>r.map(B))));e.replaceWith(n)};
const LN=${JSON.stringify(LANES)},FO=['handed-off','done'],
tk=x=>x.t?'<span class="t">'+x.t.map((_,j)=>'<span class="s'+(x.a>j?0:j===x.a?1:2)+'"></span>').join('')+'</span>':'',
chip=x=>'<span class="c" data-id="'+E(x.n)+'">'+E(x.n)+tk(x)+(x.i==='?'&&FO.includes(ln(x))?'':'<span class="a'+(x.s==='stalled'?' z':'')+'">'+E(x.i)+'</span>')+(x.o?'<span class="w">'+E(x.o)+'</span>':'')+'</span>',
ln=x=>x.l??(x.s==='waiting-on-chun'?'you':x.s.startsWith('waiting-on-')?'waiting':x.s==='ongoing'?'moving':x.s),
lanes=f=>LN.filter(l=>f(l[0])).map(([l,t,c])=>{const xs=D.sr.filter(x=>ln(x)===l);return xs.length?'<div class="ln"><div class="lh"><span class="d" style="background:var(--'+c+')"></span> <b>'+xs.length+'</b> '+E(t)+'</div><div class="cs">'+xs.map(chip).join('')+'</div></div>':''}).join(''),
board=()=>{$('board').innerHTML=lanes(l=>!FO.includes(l));const b=$('board2');if(b)b.innerHTML=lanes(l=>FO.includes(l))};
const fill=()=>{const a=!!st().acked,o=new Map();board();
R('t-crew',C.map(x=>[id(x),x.s+' · '+x.at,x.d]));
R('t-pr',D.pr.slice(0,4).map(p=>p.r));$('l-pr').innerHTML=D.pr.map(p=>L(p.i??p.k.slice(3))).join('');
for(const k of K(D.out)){const r=k.slice(3,k.lastIndexOf('#'));o.set(r,[...o.get(r)??[],k.split('#')[1]])}
R('t-out',[...o].sort((x,y)=>y[1].length-x[1].length).map(([r,n])=>[r,String(n.length),n.sort((x,y)=>x-y).map(x=>'#'+x+(D.out.v?.includes(r+'#'+x)?' (review)':'')).join(' ')]));
R('t-dl',I(D.dl).filter(d=>a||!d.a).map(d=>[id(d),d.r[0],d.r[1]+(d.a?' · seen':''),(d.p??[d.K[0].split(':').slice(2).join(':')]).join(' ')||'–']));
R('t-is',I(D.is).map(x=>[id(x),...x.r]));
R('t-x',D.x.map(x=>x.l?[x.r[0],x.r[1]+': '+K(x).map(S).join(' ')]:x.r));
$('l-x').innerHTML=D.x.flatMap(x=>K(x)).filter(k=>k.startsWith('pr:')).map(k=>L(k.slice(3))).join('')};
const step=()=>{const s=D.s[(+st().step||1)-1];if(!s)return;
let h=(s.h?'<li class="wn"><b>Held, do not act yet:</b> '+E(s.h)+'</li>':'')+'<li><b>Why:</b> '+E(s.y)+'</li>';
for(const g of s.q??[])h+='<li><code>'+E(g)+'</code></li>';
for(const i of s.i??[])h+=L(i);
for(const w of s.w??[])h+='<li>'+E(w.m+' · '+w.s)+'<pre>'+E(w.p)+'</pre></li>';
$('dt').innerHTML=h};
const cur=()=>D.sr.find(x=>x.n===st().stream)??D.sr[0];
const pick=()=>{const x=cur(),e=$('sd');if(!x||!e)return;const L=LN.find(l=>l[0]===ln(x));
let h='<li><b>'+E(L[1])+'</b> · idle '+E(x.i)+(x.s==='stalled'?' · <b class="wn">stalled</b>':'')+(x.o?' · '+E(x.o):'')+(x.is?' · '+E(x.is.join(' ')):'')+'</li>';
if(x.t)h+='<li><svg id="road" width="100%" height="0" role="img" aria-label="Stages"></svg></li>';
h+='<li><b>Where:</b> '+E(x.w)+'</li>'+(x.x?'<li><b>Next:</b> '+E(x.x)+'</li>':'');
e.innerHTML=h;document.querySelectorAll('.c').forEach(c=>c.classList.toggle('on',c.dataset.id===x.n));road()};
const road=()=>{const v=V(),s=$('road'),t=cur();if(!v||!s||!t?.t||s.closest('[hidden]'))return;
const w=Math.max(240,s.getBoundingClientRect().width||document.body.clientWidth),n=t.t.length,dx=(w-16)/Math.max(1,n-1),X=j=>8+j*dx,cy=8;
const tx=(x,c,b)=>{const h=c.length*3.3;return'<text'+(b?' class="n"':'')+' x="'+Math.min(Math.max(x,h),w-h)+'" y="'+(cy+20)+'" text-anchor="middle">'+E(c)+'</text>'};
let m='<line id="rt" x1="8" y1="'+cy+'" x2="'+(w-8)+'" y2="'+cy+'" stroke="var(--grid)" stroke-width="2"></line>';
if(t.a>0)m+='<line id="rp" x1="8" y1="'+cy+'" x2="'+X(Math.min(t.a,n-1))+'" y2="'+cy+'" stroke="var(--chart-3)" stroke-width="2"></line>';
t.t.forEach((g,j)=>{const k=t.a>j?0:j===t.a?1:2,lab=k===1||(n<=4&&j!==t.a-1&&j!==t.a+1)||j===0||j===n-1;
m+='<circle id="rd'+j+'" data-series="'+E(t.n)+'" data-label="'+E(g)+'" data-value="'+['Done','Now','Next'][k]+'" cx="'+X(j)+'" cy="'+cy+'" r="'+(k===1?6:4.5)+'" fill="var(--chart-'+[3,1,5][k]+')"></circle>';
if(lab)m+=tx(X(j),g,k===1)});
s.setAttribute('viewBox','0 0 '+w+' 34');s.setAttribute('height',34);v.render(s,m)};
const show=()=>{const o=st(),t=o.view||'Do now';
document.querySelectorAll('[data-tab]').forEach(e=>e.hidden=e.dataset.tab!==t);
document.querySelectorAll('[data-if]').forEach(e=>e.hidden=!o[e.dataset.if]);road()};
const init=()=>{fill();step();pick();show();const v=V();if(!v)return;
document.querySelectorAll('.bd').forEach(b=>b.addEventListener('click',ev=>{const c=ev.target.closest('[data-id]');if(c)v.set('stream',c.dataset.id)}));
v.on('change',(_,n)=>{if(n==='step')step();if(n==='stream')pick();if(n==='acked'){fill();pick()}show()});
addEventListener('resize',road);addEventListener('themechange',road)};
if(V())init();else{fill();step();pick();addEventListener('load',init,{once:true})}
`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [lp = 'ledger.json', bp = 'brief.json', out = '.'] = process.argv.slice(2);
  const ledger = JSON.parse(readFileSync(lp, 'utf8')), brief = JSON.parse(readFileSync(bp, 'utf8'));
  const {overview, chat, report} = render(ledger, brief);
  writeFileSync(join(out, 'overview.html'), overview);
  writeFileSync(join(out, 'preview.html'), page(overview, `${ledger.captain} overview`));
  writeFileSync(join(out, 'chat.md'), chat);
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1) + '\n');
  for (const h of report.held) console.log(`HELD step ${h.step}: ${h.reason}`);
  console.log(`rendered ${report.keys} keys, ${report.steps} steps, ${report.merges} merges, ${report.gaps.length} gaps, ${report.bytes} bytes`);
}
