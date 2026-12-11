// Mutation tests. Default: the synthetic fixture. Live: node tests/mutations.mjs snapshot.json brief.json
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildLedger} from '../ledger.mjs';
import {render} from '../render.mjs';
import {checkPage, keysOf, parseD, D_LITERAL, LIMITS, STREAM_LIMITS} from '../verify.mjs';
import {makeFixture} from './fixture.mjs';

const [snapPath, briefPath] = process.argv.slice(2);
const fx = snapPath ? {snapshot: JSON.parse(readFileSync(snapPath, 'utf8')), brief: JSON.parse(readFileSync(briefPath, 'utf8'))} : makeFixture();
const label = snapPath ? 'live' : 'fixture';
let pass = 0, skip = 0;
const run = (s, b) => render(buildLedger(s), b);
const ok = name => { pass++; console.log(`PASS [${label}] ${name}`); };
const throwsWith = (fn, re, name) => { assert.throws(fn, re, name); ok(name); };
const mutate = (fs = () => {}, fb = () => {}) => { const s = structuredClone(fx.snapshot), b = structuredClone(fx.brief); fs(s, b); fb(b, s); return [s, b]; };

const base = run(fx.snapshot, fx.brief);
assert.equal(base.report.held.length, 0, 'base brief must have no held step');
assert.equal(checkPage(base.overview, buildLedger(fx.snapshot), base.report).length, 0);
ok(`base renders ${base.report.keys} keys once, ${base.report.merges} merge steps`);
const mergeIdx = fx.brief.steps.findIndex(s => s.merge);
const mergeKey = fx.brief.steps[mergeIdx]?.keys.find(k => k.startsWith('pr:'));
const mergeId = mergeKey?.slice(3);
const s1 = fx.brief.steps[0];
const attrRows = (html, id) => JSON.parse(html.match(new RegExp(`<app-table id="${id}"[^>]* rows='([^']*)'`))[1].replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
const withD = (html, fn) => { const D = parseD(html); fn(D); return html.replace(D_LITERAL, () => `{const D=${JSON.stringify(D)};\n`); };

// Step-1 binding, checks 1 to 4.
throwsWith(() => run(...mutate(s => { s.newest_captain = {...s.newest_captain, event_id: 'evt-newer', at: s.finished}; })), /check 1: step 1 answers an older Captain message/, 'check 1: a newer Captain message fails the render');
throwsWith(() => run(...mutate(() => {}, b => { b.steps[0].source.quote = 'words the Captain never wrote'; })), /check 2/, 'check 2: a quote not in the Captain message fails the render');
if (s1.cites?.length) {
  throwsWith(() => run(...mutate(() => {}, b => { b.steps[0].cites[0].line += ' (altered)'; })), /check 3/, 'check 3: a cited line not in the live body fails the render');
  const [ws, wb] = mutate(() => {}, b => { b.steps[0].cites[0].line = '  ' + b.steps[0].cites[0].line.replace(/ /g, '   ') + ' '; });
  run(ws, wb); ok('check 3: a whitespace-only difference still matches');
} else { skip++; console.log(`SKIP [${label}] check 3: step 1 cites no line`); }
throwsWith(() => run(...mutate(() => {}, b => { b.steps[0].why = b.steps[0].why.replace(/\.$/, '') + ', see #987654321.'; })), /check 4: step 1 why names #987654321/, 'check 4: a why naming an unknown PR fails the render');
if (!snapPath) throwsWith(() => run(...mutate(() => {}, b => { b.steps[0].why = b.steps[0].why.replace('#90', '#91'); })), /check 4: step 1 why names #91/, 'check 4: why says #91 while the body line cites #90');

// Gates on merge advice.
const heldMerge = (s, b, name) => {
  const r = run(s, b);
  assert(r.report.held.some(h => h.keys.includes(mergeKey)), `${name}: step not held`);
  const D = parseD(r.overview);
  assert(D.s[mergeIdx].h && !D.s[mergeIdx].m, `${name}: page still advises merge`);
  assert(!/\bmerge\b(?! state)/i.test(attrRows(r.overview, 't-do')[mergeIdx][1]), `${name}: the Do cell still says merge`);
  assert(D.s[mergeIdx].k.includes(mergeKey), `${name}: the held step lost its key`);
  assert.equal(r.report.merges, base.report.merges - 1);
  assert(r.overview.includes('Partial read:'), `${name}: no Partial read banner`);
  ok(name);
};
if (mergeIdx >= 0) {
  heldMerge(...mutate(s => { Object.assign(s.gh[mergeId], {ci: 'FAILURE', failed: ['unit']}); }), 'red CI holds the merge step in place');
  heldMerge(...mutate(s => { const g = s.gh[mergeId]; g.head = 'e'.repeat(40); for (const x of Object.values(g.scores)) x.headMatch = false; }), 'new head holds the merge step in place');
  heldMerge(...mutate(s => { delete s.gh[mergeId]; s.sourceGaps.push({source: 'GitHub gates', reason: `No PR result for ${mergeId}.`}); }), 'missing PR page holds the merge step in place');
  if (fx.brief.steps[mergeIdx].head) heldMerge(...mutate(s => { s.gh[mergeId].head = 'd'.repeat(40); }), 'head differs from the brief: merge step held even with green gates');
} else { skip++; console.log(`SKIP [${label}] held merge steps: the brief has no merge step`); }

// Census and read failures.
{
  const [s, b] = mutate(s => { s.mac.prLimits.authored = s.mac.ops.prs.authored.length; });
  const r = run(s, b);
  assert(r.report.gaps.some(g => /cap/.test(g.reason)) && r.overview.includes('Partial read:'));
  ok('capped PR list shows a Partial read banner');
}
{
  const [s, b] = mutate(s => { s.crew[0].complete = false; s.sourceGaps.push({source: s.crew[0].code, reason: 'transcript read failed'}); });
  const r = run(s, b);
  assert(r.overview.includes('Partial read:') && r.report.gaps.length >= 1);
  const placed = new Set(keysOf(parseD(r.overview)));
  assert(buildLedger(s).rows.filter(x => x.kind === 'delivery').every(x => placed.has(x.key)));
  ok('failed crew read shows a Partial read banner and keeps deliveries');
}
{
  const [s, b] = mutate(s => { s.mac = null; s.census = s.census.filter(p => p.roles.some(r => r === 'captain-linked' || r.startsWith('crew:'))); s.sourceGaps.push({source: 'Mac ops-status', reason: 'exit 4'}); });
  const l = buildLedger(s);
  assert(l.gaps.some(g => g.source === 'Mac'));
  assert(!l.rows.some(r => r.kind === 'wizard' || r.kind === 'session'));
  assert.throws(() => render(l, b), /unknown key|check/);
  ok('failed Mac read leaves no wizard or session item, and a brief that names them fails');
}
{
  const l = buildLedger(fx.snapshot);
  assert(!l.gaps.some(g => g.source === 'Acks'));
  const d = l.rows.find(r => r.kind === 'delivery');
  if (d) {
    const seen = structuredClone(fx.snapshot); seen.mac.acks = {keys: [d.key]};
    assert.equal(buildLedger(seen).rows.find(r => r.key === d.key).lane, 'closed');
    seen.mac.acks = {keys: [{key: d.key, at: '2000-01-01T00:00:00Z'}]};
    assert.equal(buildLedger(seen).rows.find(r => r.key === d.key).lane, 'reports');
    seen.mac.acks = 'invalid';
    assert(buildLedger(seen).gaps.some(g => g.source === 'Acks'));
  }
  ok('missing acks file is an empty list; a seen key closes a delivery; an older ack does not; a broken file is a gap');
}

// Edited description: the cited step fails, the rest of the sequence survives on PR number and gates.
if (s1.cites?.length) {
  const pr = s1.cites[0].pr.toLowerCase();
  const edit = s => { s.gh[pr].body = s.gh[pr].body.split('\n').filter(x => !x.replace(/\s+/g, ' ').includes(s1.cites[0].line.replace(/\s+/g, ' ').trim())).join('\n') + '\nCorrected sentence.'; };
  throwsWith(() => run(...mutate(edit)), /check 3/, 'edited description: the old step 1 fails check 3');
  const [s, b] = mutate(edit, b => { b.steps[0] = {...b.steps[0], cites: [], why: 'The Captain asked; this reply settles it.', action: 'Reply to the Captain.'}; });
  const r = run(s, b);
  assert.equal(r.report.held.length, 0);
  assert.equal(r.report.merges, base.report.merges);
  const D = parseD(r.overview);
  b.steps.forEach((st, i) => { if (i && st.keys?.some(k => k.startsWith(`pr:${pr}`) || k.startsWith('wizard:'))) assert(st.keys.every(k => D.s[i].k.includes(k))); });
  ok('edited description: with step 1 rewritten, the merge and wizard steps for that PR still render');
} else { skip++; console.log(`SKIP [${label}] edited description: step 1 cites no line`); }

// Fail closed on placement, wizard pins and the stream cap.
{
  const action = new Set(buildLedger(fx.snapshot).rows.filter(r => r.lane === 'action').map(r => r.key));
  const i = fx.brief.steps.findIndex((x, j) => j > 0 && x.keys?.some(k => action.has(k)));
  const [s, b] = mutate(() => {}, b => { b.steps.splice(i, 1); });
  throwsWith(() => run(s, b), /unplaced action item|left items unplaced/, 'dropping a step that holds an action item fails the render');
}
{
  const wi = fx.brief.steps.findIndex(x => x.keys?.some(k => k.startsWith('wizard:')));
  if (wi >= 0) {
    const wk = fx.brief.steps[wi].keys.find(k => k.startsWith('wizard:'));
    const [s, b] = mutate(s => { const w = s.mac.ops.wizards.find(w => wk.endsWith(':' + w.path)); w.unresolved_shas = ['a'.repeat(40)]; });
    const r = run(s, b);
    assert(r.report.held.some(h => h.step === wi + 1 && /pinned SHA/.test(h.reason)));
    ok('an unresolved wizard pin holds the wizard step');
  } else { skip++; console.log(`SKIP [${label}] wizard pin: no wizard step`); }
}
{
  const [s, b] = mutate(() => {}, (b, s) => { b.streams = Object.fromEntries(s.streams.streams.map((x, i) => [x.id, {stages: ['a', 'b', 'c'], at: i % 4}])); });
  const D = parseD(run(s, b).overview), at = new Map(s.streams.streams.map((x, i) => [x.id, i % 4]));
  assert(D.sr.every(x => x.t?.length === 3 && x.a === at.get(x.id)));
  ok('every stream that the brief gives stages carries its stage track and position');
}

{
  const d = buildLedger(fx.snapshot).rows.find(r => r.kind === 'delivery');
  if (d) {
    const [s, b] = mutate(s => { s.mac.acks = {keys: [d.key]}; });
    const D = parseD(run(s, b).overview);
    assert(D.dl.i.some(x => (D.dl.g ?? '') + x.k === d.key && x.a === 1));
    ok('an acknowledged handoff stays placed, marked for the Show acknowledged toggle');
  } else { skip++; console.log(`SKIP [${label}] acknowledged handoff: no delivery`); }
}

const L0 = buildLedger(fx.snapshot);
const fails = (html, re, name, report = base.report) => { const e = checkPage(html, L0, report); assert(e.some(x => re.test(x)), `${name}: got ${JSON.stringify(e)}`); ok(name); };

// The stream registry. Today's real mistake: parked drift work (GRE-19) left an overview without a word to Chun.
{
  const reg = fx.snapshot.streams.streams;
  const drift = reg.find(x => x.issues?.includes('GRE-19')) ?? reg.find(x => x.state === 'parked' && x.issues?.length);
  const issue = drift.issues[0], dropFrom = (s, id) => { s.streams.streams = s.streams.streams.filter(x => x.id !== id); };
  const srOf = html => parseD(html).sr;
  {
    const [s, b] = mutate(() => {}, b => { b.streams = Object.fromEntries(Object.entries(b.streams ?? {}).filter(([id]) => id !== drift.id)); });
    const row = srOf(run(s, b).overview).find(x => x.id === drift.id);
    assert(row && row.s === 'parked' && !row.l);
    ok(`a brief that leaves out ${drift.id} (${issue}) still lists it as parked`);
  }
  const page = withD(base.overview, D => { D.sr = D.sr.filter(x => x.id !== drift.id); });
  fails(page, new RegExp(`stream ${drift.id} .*missing from the page\\. Ask Chun`), `a page without ${drift.id} fails verify and says to ask Chun`);
  throwsWith(() => run(...mutate(s => { dropFrom(s, drift.id); })), new RegExp(`open issue ${issue} maps to no stream.*Ask Chun`), `a registry without ${drift.id} fails: ${issue} maps to no stream`);
  throwsWith(() => run(...mutate(s => { s.streams.streams.find(x => x.id === drift.id).omit = {reason: 'Parked.'}; })), new RegExp(`stream ${drift.id} .*omitted without omit.approved\\. Ask Chun`), `omitting ${drift.id} without Chun's words fails`);
  {
    const [s, b] = mutate(s => { s.streams.streams.find(x => x.id === drift.id).omit = {reason: 'Parked.', approved: 'Leave drift out until January.'}; });
    const r = run(s, b), D = parseD(r.overview);
    assert(!D.sr.some(x => x.id === drift.id) && D.so.some(x => x.id === drift.id) && r.overview.includes('Leave drift out until January.'));
    assert(checkPage(withD(r.overview, D => { delete D.so; }), buildLedger(s), r.report).some(e => new RegExp(`stream ${drift.id} .*missing from the page; list it in Audit`).test(e)));
    ok('an omission with Chun\'s words moves the stream to Audit with his quote');
  }
  fails(withD(base.overview, D => { D.sr.find(x => x.id === drift.id).s = 'ongoing'; }), new RegExp(`stream ${drift.id} shows "ongoing"`), 'a page that misstates a stream state fails verify');
  throwsWith(() => run(...mutate(s => { s.streams = null; })), /no stream registry/, 'a missing registry fails the render');
  throwsWith(() => run(...mutate(() => {}, b => { b.streams = [{name: 'x', stages: ['a', 'b'], at: 0}]; })), /brief\.streams is a list/, 'the old brief.streams list fails the render');
  {
    const at = Date.parse(fx.snapshot.finished), s0 = fx.snapshot;
    const [s, b] = mutate(s => {
      const live = s.streams.streams.find(x => !['parked', 'done', 'handed-off'].includes(x.state) && x.issues?.length);
      live.state = 'ongoing'; live.owner = '';
      for (const i of s.issues) if (live.issues.includes(i.id) || live.issues.includes(i.parent)) { i.lastAt = new Date(at - 25 * 3600e3).toISOString(); i.threads = []; i.owner = 'unassigned'; }
      s.streams.streams.find(x => x.id === drift.id).state = 'parked';
      for (const i of s.issues) if (drift.issues.includes(i.id)) i.lastAt = new Date(at - 30 * 864e5).toISOString();
      s.liveId = live.id;
    });
    const sr = srOf(run(s, b).overview);
    assert.equal(sr.find(x => x.id === s.liveId).s, 'stalled');
    const x = sr.find(x => x.id === s.liveId);
    assert(x.s === 'stalled' && !x.l && x.i === '25h');
    assert.equal(sr.find(x => x.id === drift.id).s, 'parked');
    assert.equal(sr.find(x => x.s !== 'waiting-on-chun' && x.l !== 'you').s, 'stalled');
    ok('an ongoing stream idle 25 h shows as stalled, in the Stalled lane right after Needs you; a parked stream stays parked');
  }
  {
    const sub = fx.snapshot.issues.find(i => i.parent);
    if (sub) { assert(!buildLedger(fx.snapshot).streams.unmapped.includes(sub.id)); ok('a sub-issue maps to a stream through its parent'); }
    else { skip++; console.log(`SKIP [${label}] sub-issue: none open`); }
  }
}
// The Streams board. Chun, 12-11: "What happened to streams on overview? its so wordy and messy". Each stream was a
// table row with a long name and a where-plus-next sentence. Every stream field has a hard cap, and the tab has no table.
{
  const reg0 = fx.snapshot.streams.streams[0];
  for (const [f, n] of [['name', STREAM_LIMITS.name], ['owner', STREAM_LIMITS.owner], ['where', STREAM_LIMITS.where], ['next', STREAM_LIMITS.next]]) {
    const long = 'Sandbox node scale-in and bin-packing, 40 nodes vs about 20 needed, placeholder half live, sandbox half in the next release'.slice(0, n + 1);
    throwsWith(() => run(...mutate(s => { s.streams.streams[0][f] = long; })), new RegExp(`streams\\.json stream ${reg0.id}: ${f} is ${n + 1} characters, over the ${n}-character limit`), `a stream ${f} over ${n} characters fails the render and names the field and the limit`);
  }
  throwsWith(() => run(...mutate(() => {}, b => { b.streams = {[reg0.id]: {line: 'x'.repeat(STREAM_LIMITS.line + 1)}}; })), new RegExp(`brief\\.streams\\.${reg0.id}: line is ${STREAM_LIMITS.line + 1} characters, over the ${STREAM_LIMITS.line}`), 'a brief stream line over the cap fails the render');
  throwsWith(() => run(...mutate(() => {}, b => { b.streams = {[reg0.id]: {stages: ['Placeholder half', 'Done'], at: 0}}; })), /stage "Placeholder half" is 16 characters, over the 12-character limit/, 'a stage name over the cap fails the render');
  const panel = base.overview.slice(base.overview.indexOf('data-tab="Streams"'), base.overview.indexOf('data-tab="PRs"'));
  assert(!/<app-table/.test(panel) && /<div id="board"/.test(panel) && !/<app-select/.test(panel));
  const rows = parseD(base.overview).sr.filter(x => !['handed-off', 'done'].includes(x.s));
  assert(rows.length && rows.every(x => x.t.length >= 2 && Number.isInteger(x.a)));
  ok('the Streams tab is a board with no table and no picker, and every stream not handed off or done has a track line');
  {
    const D = parseD(run(...mutate(() => {}, b => { delete b.streams; })).overview);
    const live = D.sr.filter(x => !['handed-off', 'done'].includes(x.s));
    assert(live.length && live.every(x => x.t.length === 3 && x.t[0] === 'Started' && x.t[2] === 'Done' && x.a === 1));
    ok('with no brief stages, every stream not handed off or done gets the Started, lane, Done track');
  }
  fails(withD(base.overview, D => { delete D.sr.find(x => x.id === rows[0].id).t; }), new RegExp(`page stream ${rows[0].id} .*has no track line`), 'a stream row without a track line fails verify');
  const table = `<app-table id="t-st" columns='["Stream","State · idle","Where"]' rows='[]'></app-table>`;
  fails(base.overview.replace('<div id="board" class="bd"></div>', table), /the Streams tab holds an app-table/, 'a Streams tab rendered as a text table fails verify');
  const top = parseD(base.overview).sr[0].id;
  fails(withD(base.overview, D => { D.sr[0].r = [D.sr[0].n, 'ongoing · 2h', 'A long where sentence. Next: another one.']; }), new RegExp(`stream ${top} carries table row text`), 'stream row text in the page data fails verify');
  fails(withD(base.overview, D => { D.sr[0].w = 'w'.repeat(STREAM_LIMITS.where + 5); }), new RegExp(`page stream ${top}: where is ${STREAM_LIMITS.where + 5} characters`), 'a long where in the page data fails verify');
}
if (mergeIdx >= 0) {
  const [s, b] = mutate(s => { s.gh[mergeId].ci = 'FAILURE'; }, b => { b.steps[mergeIdx].what = 'Land the release change'; });
  const r = run(s, b), D = parseD(r.overview), row = attrRows(r.overview, 't-do')[mergeIdx];
  assert(row[1].startsWith('Held, do not act yet: Land the release change (') && D.s[mergeIdx].h && D.s[mergeIdx].y);
  ok('a held step shows its what, its hold reason and its why');
}

// Page checks on the rendered fragment.
{
  const page = withD(base.overview, D => { D.c.i.splice(0, 1); });
  fails(page, /omits/, 'a page that drops a key fails verify');
  fails(withD(base.overview, D => { D.c.i.push({...D.c.i[0]}); }), /2 times/, 'a key placed twice fails verify');
  fails(withD(base.overview, D => { D.x.push({k: 'pr:acme/widgets#999999', r: ['x', 'y']}); }), /unknown key/, 'a key the ledger lacks fails verify');
}
for (const t of ['table', 'button', 'input', 'select']) fails(base.overview.replace('<ul id="dt"', `<${t}></${t}><ul id="dt"`), new RegExp(`raw <${t}>`), `a raw <${t}> fails verify`);
for (const t of ['iframe', 'img', 'h2', 'canvas']) fails(base.overview.replace('<ul id="dt"', `<${t}></${t}><ul id="dt"`), new RegExp(`<${t}>, which is not an allowed tag`), `<${t}> is not an allowed tag`);
fails(base.overview.replaceAll('data-tab="Audit"', 'data-tab="Elsewhere"'), /option Audit has no panel/, 'an app-tabs option with no panel fails verify');
fails(base.overview.replace('<app-table id="t-pr"', '<app-table data-tab="PRs" id="t-pr"'), /<app-table> has a data-tab attribute/, 'data-tab on an app-table fails verify');
fails(base.overview.replace('<app-table id="t-out"', '<app-table data-if="others" id="t-out"'), /<app-table> has a data-if attribute/, 'data-if on an app-table fails verify');
fails(base.overview.replace('<app-toggle name="others"', '<app-toggle data-tab="PRs" name="others"'), /<app-toggle> has a data-tab attribute/, 'data-tab on an app-toggle fails verify');
fails(base.overview.replace('<app-select name="step" label="Step"', '<app-select name="step" label="Step" hint="x"'), /<app-select> has a hint attribute/, 'an undocumented attribute fails verify');
fails(base.overview.replace(' label="Other repos"', ''), /<app-toggle> has no label attribute/, 'a component missing a required attribute fails verify');
fails(base.overview.replace('<ul id="dt"', '<app-chart name="x"></app-chart><ul id="dt"'), /<app-chart> is not a show-visual component/, 'an undocumented app-* element fails verify');
fails(base.overview.replace('<div class="pn" data-tab="Audit" hidden>', '<div class="pn" data-tab="Audit" hidden></div><div class="pn" data-tab="Audit" hidden>'), /option Audit has 2 panels/, 'a tab with two panels fails verify');
fails(base.overview.replace('data-if="others" hidden', 'data-if="others"'), /data-if others is not hidden/, 'a toggle panel shown by default fails verify');
fails(base.overview.replace(/(data-tab="Streams") hidden/, '$1'), /panel Streams is not hidden/, 'a non-default panel shown by default fails verify');
fails(base.overview.replace(/(<p class="o">)/, '$1' + 'x'.repeat(LIMITS.bytes)), /over the 40000-byte limit/, 'a fragment over 40 KB fails verify');
fails(base.overview.replace('<ul id="dt"', '<a href="http://example.com/x">x</a><ul id="dt"'), /non-https/, 'a non-https link fails verify');
fails(base.overview.replace('<ul id="dt"', '<a href="https://github.com/acme/widgets/pull/1">GitHub</a><ul id="dt"'), /Greptile/, 'a GitHub link with no Greptile link fails verify');
fails(base.overview.replace('stroke="var(--border)"', 'stroke="#ff0000"'), /raw colour/, 'a hex colour in the SVG script fails verify');
fails(base.overview.replace('.ok{color:var(--positive)}', '.ok{color:green}'), /raw colour/, 'a named colour in the CSS fails verify');
fails(base.overview.replace('.ok{color:var(--positive)}', '.ok{color:rgb(0,128,0)}'), /raw colour/, 'an rgb() colour fails verify');
if (mergeIdx >= 0) fails(withD(base.overview, D => { D.s[mergeIdx].h = 'CI failure'; }), /advises merge for held step/, 'a held step that keeps its merge flag fails verify');
else { skip++; console.log(`SKIP [${label}] held step with merge flag: the brief has no merge step`); }
fails(base.overview.replace(/(<app-table id="t-do"[^>]* rows=')([^']*)'/, (_, a, r) => a + r.replace(/\["2","[^"]*"/, '["2","Held, do not act yet: merge it anyway"') + "'"), /held step 2 still reads as merge advice/, 'a held step whose Do cell says merge fails verify', {...base.report, held: [{step: 2, keys: [], reason: 'x'}]});
{
  const wi = fx.brief.steps.findIndex(x => x.keys?.some(k => k.startsWith('wizard:')));
  if (wi >= 0) {
    const page = withD(base.overview, D => { D.s[wi].w[0].p = '/nonexistent/wizard-gone.sh'; });
    assert(checkPage(page, L0, base.report).some(e => /path does not exist/.test(e)));
    ok('a wizard path that is not on this Mac fails verify');
  } else { skip++; console.log(`SKIP [${label}] wizard path: no wizard step`); }
}
fails(base.overview.replace('<ul id="dt"', `<p class="o">${'x'.repeat(LIMITS.line + 1)}</p><ul id="dt"`), /over the 1500-character limit/, 'a line over 1500 characters fails verify');
{
  // 60 extra threads on the small fixture; 30 on a live page, which starts near 30 KB of the 40 KB budget.
  const extra = snapPath ? 30 : 60;
  const [s, b] = mutate(s => {
    for (let i = 0; i < extra; i++) {
      s.roster.push({...s.roster[0], id: `jam_x${i}`, code: `DEMO-${100 + i}`, title: 'A long stale title '.repeat(6)});
      s.crew.push({id: `jam_x${i}`, code: `DEMO-${100 + i}`, complete: true, asks: [], doing: {at: s.finished, text: 'Watching the rollout at 5% & <checks> '.repeat(3)}, events: []});
    }
    s.fleet.crew.total_live += extra;
  });
  const r = run(s, b), lines = r.overview.split('\n');
  assert(r.overview.length > 3 * LIMITS.line && lines.every(l => l.length <= LIMITS.line), `longest line ${Math.max(...lines.map(l => l.length))}`);
  assert.equal(checkPage(r.overview, buildLedger(s), r.report).length, 0);
  assert.equal(parseD(r.overview).c.i.length, (parseD(base.overview).c.i?.length ?? 1) + extra);
  ok('a large crew renders with every line under 1500 characters and still verifies');
}
{
  const crewOf = s => { const c = parseD(run(s, fx.brief).overview).c; return c.i ?? [c]; };
  const live = fx.snapshot.roster.find(t => !t.archived && fx.snapshot.crew.some(c => c.code === t.code));
  const [s] = mutate(s => { s.crew.find(c => c.code === live.code).doing = {at: s.finished, text: 'Rollout at 5%; watching errors.'}; });
  assert(crewOf(s).some(x => x.d === 'Rollout at 5%; watching errors.'));
  assert(!crewOf(s).some(x => x.d === live.title));
  const [s2] = mutate(s => { for (const c of s.crew) c.doing = null; });
  assert(crewOf(s2).every(x => x.d.startsWith('No report yet. Title: ')) && crewOf(s2).some(x => x.d === `No report yet. Title: ${live.title}`));
  ok('crew Doing shows the newest report line, not the thread title');
}
{
  const crew = base.overview.slice(base.overview.indexOf('data-tab="Crew"'), base.overview.indexOf('data-tab="Audit"'));
  const at = id => crew.indexOf(id);
  assert(at('id="t-crew"') >= 0 && at('id="t-crew"') < at('id="t-is"') && at('id="t-is"') < at('name="handoffs"') && at('name="handoffs"') < at('data-if="handoffs" hidden') && at('data-if="handoffs" hidden') < at('id="t-dl"'));
  ok('the Crew tab shows threads and issues first, and handoffs only behind the Show handoffs toggle');
}
{
  const html = base.overview.replace(/<script>[\s\S]*<\/script>/, '');
  const stats = html.match(/<app-stat /g) ?? [];
  assert(stats.length >= 3 && stats.length <= 4);
  assert.equal(attrRows(html, 't-do').length, fx.brief.steps.length);
  assert(/<div class="pn" data-tab="Do now">\n<p class="o"><b class="[a-z]+">Merge-ready: /.test(html));
  assert(/<div class="pn" data-tab="Do now">\n<p class="o">[^]*?<app-table id="t-do" columns=/.test(html));
  ok('without the script, the stats and the Do now verdict and table are in the markup');
}
{
  assert(!base.overview.includes('label="Read gaps"'));
  const [s, b] = mutate(s => { s.mac.prLimits.authored = s.mac.ops.prs.authored.length; });
  const r = run(s, b);
  const tile = r.overview.match(/<app-stat label="Read gaps" value="(\d+)" note="([^"]*)"/);
  assert(tile && +tile[1] === r.report.gaps.length && tile[2].startsWith(r.report.gaps[0].source));
  ok('the Read gaps tile shows only when there are gaps and names the first gap');
}
{
  const labels = JSON.parse(base.overview.match(/<app-select name="step"[^>]* options='([^']*)'/)[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&')).map(o => o.label);
  assert.equal(labels.length, fx.brief.steps.length);
  assert(labels.every((l, i) => l.startsWith(`${i + 1} · `)));
  ok('the step picker has one numbered option per step');
}
console.log(`${pass} passed, ${skip} skipped [${label}]`);
