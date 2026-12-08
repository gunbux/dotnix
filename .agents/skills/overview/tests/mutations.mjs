// Mutation tests. Default: the synthetic fixture. Live: node tests/mutations.mjs snapshot.json brief.json
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildLedger} from '../ledger.mjs';
import {render} from '../render.mjs';
import {checkPage} from '../verify.mjs';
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
  assert(!new RegExp(`data-key="${mergeKey.replace(/[.#/]/g, '\\$&')}" data-merge="yes"`).test(r.overview), `${name}: page still advises merge`);
  assert.equal(r.report.merges, base.report.merges - 1);
  assert(r.overview.includes('Partial read:'), `${name}: no Partial read banner`);
  ok(name);
};
heldMerge(...mutate(s => { Object.assign(s.gh[mergeId], {ci: 'FAILURE', failed: ['unit']}); }), 'red CI holds the merge step in place');
heldMerge(...mutate(s => { const g = s.gh[mergeId]; g.head = 'e'.repeat(40); for (const x of Object.values(g.scores)) x.headMatch = false; }), 'new head holds the merge step in place');
heldMerge(...mutate(s => { delete s.gh[mergeId]; s.sourceGaps.push({source: 'GitHub gates', reason: `No PR result for ${mergeId}.`}); }), 'missing PR page holds the merge step in place');
if (fx.brief.steps[mergeIdx].head) heldMerge(...mutate(s => { s.gh[mergeId].head = 'd'.repeat(40); }), 'head differs from the brief: merge step held even with green gates');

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
  for (const st of b.steps.slice(1).filter(x => x.keys?.some(k => k.startsWith(`pr:${pr}`) || k.startsWith('wizard:')))) assert(st.keys.every(k => r.overview.includes(`data-key="${k}`)));
  ok('edited description: with step 1 rewritten, the merge and wizard steps for that PR still render');
} else { skip++; console.log(`SKIP [${label}] edited description: step 1 cites no line`); }

// Fail closed on placement, wizard pins and the stream cap.
{
  const i = fx.brief.steps.findIndex((x, j) => j > 0 && x.keys?.length);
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
  const [s, b] = mutate(() => {}, b => { b.streams = Array.from({length: 5}, (_, i) => ({name: `S${i}`, stages: ['a', 'b'], at: 1})); });
  const r = run(s, b);
  const brief = r.overview.split('<section id="queue"')[0];
  assert.equal((brief.match(/<svg id="rail-/g) ?? []).length, 3);
  assert(r.overview.includes('More streams'));
  ok('stream rails are capped at 3 on the Briefing tab');
}
{
  const page = base.overview.replace(/ data-key="[^"]+"/, '');
  assert(checkPage(page, buildLedger(fx.snapshot), base.report).some(e => /omits/.test(e)));
  ok('a page that drops a key fails verify');
}
console.log(`${pass} passed, ${skip} skipped [${label}]`);
