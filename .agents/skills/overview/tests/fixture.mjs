// Synthetic snapshot and brief. No live data: repo acme/widgets, invented numbers.
import {mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export function makeFixture() {
  const dir = join(tmpdir(), 'overview-fixture');
  mkdirSync(dir, {recursive: true});
  const wizPath = join(dir, 'wizard-demo-switch.sh');
  const reportPath = join(dir, '.capy', 'drive', 'captain-demo', 'reports', 'DEMO-3.html');
  mkdirSync(join(dir, '.capy', 'drive', 'captain-demo', 'reports'), {recursive: true});
  writeFileSync(wizPath, '#!/bin/bash\nTOTAL_STAGES=3\n');
  writeFileSync(reportPath, '<p>report</p>\n');
  const at = '2030-01-02T17:00:00Z';
  const head = n => String(n).repeat(40).slice(0, 40);
  const gate = (n, extra = {}) => ({repo: 'acme/widgets', number: n, title: `Change ${n}`, state: 'OPEN', draft: false, mergeable: 'MERGEABLE', mergeState: 'CLEAN',
    review: 'APPROVED', head: head(n), updatedAt: at, mergedAt: null, closedAt: null, body: `Change ${n}.`, reviewers: [], reviewRequestsPartial: false,
    commentPartial: false, reviewThreadsPartial: false, unresolved: 0, threadUrls: [], ci: 'SUCCESS', checks: 4, failed: [],
    scores: {'greptile-apps': {score: 5, at, headMatch: true}, 'greptile-apps-staging': {score: 5, at, headMatch: true}}, ...extra});
  const snapshot = {
    schema: 1, started: at, finished: at, since: '2030-01-01T17:00:00Z', captain: 'DEMO-1', drive: 'captain-demo', workRepos: ['acme/widgets'],
    mac: {
      ops: {host: 'mac-mini', at, sessions: [{name: 'gh', ok: true, login: null}],
        wizards: [
          {name: 'wizard-demo-switch', path: wizPath, host: 'mac-mini', stages_total: 3, stages_done: 0, next_stage: 'Gate', complete: false, unresolved_shas: []},
          {name: 'wizard-demo-old', path: join(dir, 'wizard-demo-old.sh'), host: 'mac-mini', stages_total: 2, stages_done: 2, next_stage: null, complete: true, unresolved_shas: []}],
        prs: {authored: [101, 102, 104, 105].map(n => ({repo: 'acme/widgets', number: n, title: `Change ${n}`})).concat([{repo: 'acme/other', number: 7, title: 'Other'}]),
          review_requested: [{repo: 'acme/widgets', number: 103, title: 'Change 103'}]}},
      opsSource: 'ops-status', acks: null, ackPath: join(dir, 'drive/captain-demo/overviews/acks.json'),
      peers: [{name: 'demo-macbook-pro', online: false, lastSeen: at}], closed: [{repo: 'acme/widgets', number: 99, title: 'Old change', closedAt: at}],
      prLimits: {authored: 1000, review_requested: 1000}},
    fleet: {as_of: at, crew: {total_live: 1, archived: 0, by_status: {working: 1}}, open_asks: {captain: 0, crew: 0}},
    newest_captain: {event_id: 'evt-new', at, text: 'Keep the design. The body of #102 cites #91 by mistake. Want the crew to fix that sentence?'},
    capThread: {id: 'jam_demo', code: 'DEMO-1', asks: [], askCount: 0, prs: [], events: []},
    roster: [{id: 'jam_crew', code: 'DEMO-3', title: 'Demo crew', status: 'working', archived: false, updatedAt: at, asks: 0, prs: [], reportAt: at}],
    census: [101, 102, 104, 105].map(n => ({repo: 'acme/widgets', number: n, title: `Change ${n}`, roles: ['authored']}))
      .concat([{repo: 'acme/widgets', number: 103, title: 'Change 103', roles: ['review_requested']}, {repo: 'acme/other', number: 7, title: 'Other', roles: ['authored']}]),
    issues: [{id: 'DEM-1', state: 'In progress', owner: '@DEMO-3', title: 'Demo issue', lastAt: at, threads: ['DEMO-3']},
      {id: 'DEM-5', state: 'Todo', owner: 'unassigned', title: 'Demo sub-issue', parent: 'DEM-1', lastAt: at, threads: []},
      {id: 'DEM-2', state: 'Waiting', owner: '@Chun Yu Lam', title: 'Quiet issue', lastAt: '2029-12-30T17:00:00Z', threads: []},
      {id: 'DEM-4', state: 'Backlog', owner: '@Chun Yu Lam', title: 'Drift map', lastAt: '2029-12-30T17:00:00Z', threads: []}],
    streams: {streams: [
      {id: 'rollout', name: 'Rollout', issues: ['DEM-1'], state: 'ongoing', where: 'At 5%.', next: '10%', owner: 'DEMO-3'},
      {id: 'capacity', name: 'Capacity', issues: [], state: 'waiting-on-chun', where: 'Wizard ready.', next: 'Run it', owner: 'Chun'},
      {id: 'quiet', name: 'Quiet work', issues: ['DEM-2'], state: 'waiting-on-chun', where: 'Draft sent.', next: 'Reply', owner: 'Chun'},
      {id: 'drift', name: 'Release path drift', issues: ['DEM-4'], state: 'parked', where: 'Parked by Chun.', next: 'Your call', owner: 'unowned'}]},
    gh: {
      'acme/widgets#101': gate(101),
      'acme/widgets#102': gate(102, {body: 'Moves the release path.\n\nThis reuses   the design of #90.\n'}),
      'acme/widgets#103': gate(103, {review: 'REVIEW_REQUIRED', reviewers: ['me']}),
      'acme/widgets#104': gate(104, {draft: true}),
      'acme/widgets#105': gate(105, {ci: 'FAILURE', failed: ['unit']}),
      'acme/widgets#90': gate(90, {state: 'CLOSED'})},
    crew: [{id: 'jam_crew', code: 'DEMO-3', complete: true, asks: [], events: [
      {id: 'evt-d1', at, source: 'assistant', text: 'Report sent.', refs: [{location: 'captain-demo', path: 'reports/DEMO-3.html'}], files: [{id: 'f1', name: 'DEMO-3.html', title: 'Demo report', size: 12}]}]}],
    files: [reportPath],
    sourceGaps: [], reads: {fixture: 1}};
  const k = n => `pr:acme/widgets#${n}`;
  const brief = {
    captain: 'DEMO-1',
    verdict: 'Two PRs are ready. Answer the Captain first.',
    steps: [
      {when: 'Now', where: 'DEMO-1 chat', action: 'Tell the Captain yes: fix the {pr:102} description.',
        why: 'The body says it reuses #90, which closed unmerged. The edit changes no code.',
        source: {event_id: 'evt-new', quote: 'Want the crew to fix that sentence?'},
        cites: [{pr: 'acme/widgets#102', line: "This reuses the design of #90."}]},
      {when: 'Now', where: 'GitHub', action: 'Merge {pr:101}.', why: 'Ready at its head.', keys: [k(101)], merge: true, head: '1011011011'},
      {when: 'Now', where: 'GitHub', action: 'Review {pr:103}.', why: 'GitHub requests your review.', keys: [k(103)]},
      {when: 'When the edit lands', where: 'GitHub', action: 'Merge {pr:102}.', why: 'It moves the release path.', keys: [k(102)], merge: true},
      {when: 'When #102 is merged', where: 'Mac Mini', action: 'Run the switch wizard.', why: 'It switches the release.', keys: [`wizard:mac-mini:${wizPath}`]}],
    hold: {},
    streams: Object.fromEntries(['rollout', 'capacity', 'quiet', 'drift'].map(id => [id, {line: 'Demo.', stages: ['A', 'B', 'C'], at: 1}])),
    next: ['The crew checks the release.'],
    deliveries: {'delivery:DEMO-3:reports/DEMO-3.html': {title: 'Demo report', summary: 'A demo summary.', primary: true}}};
  return {snapshot, brief, dir};
}
