// Fact ledger: places every collected item in exactly one lane, or throws.
// Usage: node ledger.mjs snapshot.json ledger.json  (prints a digest for the brief writer)
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const LANES = ['action', 'waits', 'parked', 'work', 'reports', 'crew', 'outside', 'closed'];
const iso = t => typeof t === 'string' && !Number.isNaN(Date.parse(t));

export function gateProblems(g, short = false) {
  if (!g) return ['gates unavailable'];
  const p = [];
  if (g.state !== 'OPEN') p.push(`state ${String(g.state).toLowerCase()}`);
  if (g.draft) p.push('draft');
  if (g.mergeable !== 'MERGEABLE') p.push(`mergeable ${String(g.mergeable).toLowerCase()}`);
  if (g.mergeState !== 'CLEAN') p.push(`merge state ${String(g.mergeState).toLowerCase()}`);
  if (g.review !== 'APPROVED') p.push(`review ${String(g.review ?? 'none').toLowerCase()}`);
  if (g.ci !== 'SUCCESS') p.push(`CI ${String(g.ci ?? 'unknown').toLowerCase()}${!g.failed?.length ? '' : short ? ` (${g.failed.length})` : ` (${g.failed.slice(0, 3).join(', ')})`}`);
  if (!g.checks) p.push('no checks');
  if (g.unresolved) p.push(`${g.unresolved} unresolved thread${g.unresolved === 1 ? '' : 's'}`);
  if (g.commentPartial || g.reviewThreadsPartial) p.push('gate evidence capped');
  const s = Object.values(g.scores ?? {});
  if (!s.length) p.push('no Greptile score');
  else if (s.some(x => !x.headMatch)) p.push(short ? 'score stale' : 'score does not name the current head');
  else if (s.some(x => x.score !== 5)) p.push(`score ${s.map(x => x.score + '/5').join(', ')}`);
  return p;
}
export const ready = g => gateProblems(g).length === 0;
export const safeWizard = (w, ops) => {
  if (!ops?.host || !iso(ops.at)) return 'Mac read unverified';
  if (w.host !== ops.host) return `listed for ${w.host}, read on ${ops.host}`;
  if (!w.path?.startsWith('/')) return 'path not absolute';
  if (!(w.stages_total > 0) || !(w.stages_done >= 0)) return 'stage count unreadable';
  if (w.stages_done >= w.stages_total) return 'already complete';
  if (!Array.isArray(w.unresolved_shas) || w.unresolved_shas.length) return 'a pinned SHA does not resolve';
  if (!w.next_stage) return 'next stage unreadable';
  return null;
};

export const STALL_MS = 24 * 3600e3;
export const STREAM_STATE = /^(ongoing|stalled|parked|handed-off|done|waiting-on-[a-z0-9-]+)$/;
const RESTING = ['parked', 'handed-off', 'done'];

// Every registry stream with its last activity: the newest update of its issues (and their sub-issues)
// and of the crew threads that those issues link or that its owner names. A stream that is not
// parked, handed off or done and has had no activity for 24 h shows as stalled.
export function buildStreams(s) {
  const reg = s.streams, now = Date.parse(s.finished);
  if (!reg || !Array.isArray(reg.streams)) return {missing: true, rows: [], unmapped: [], errors: []};
  const issues = s.issues ?? [], crewAt = new Map((s.roster ?? []).map(t => [t.code, t.updatedAt]));
  const errors = [];
  const rows = reg.streams.map(x => {
    if (!x.id || !x.name) errors.push(`stream ${x.id ?? x.name ?? '?'} needs an id and a name`);
    if (!STREAM_STATE.test(x.state ?? '')) errors.push(`stream ${x.id} has state "${x.state}"; use ongoing, waiting-on-<who>, stalled, parked, handed-off or done`);
    const own = issues.filter(i => (x.issues ?? []).includes(i.id) || (x.issues ?? []).includes(i.parent));
    const crew = [...new Set([...own.flatMap(i => [...(i.threads ?? []), ...[i.owner.match(/^@([A-Z]+-\d+)$/)?.[1]]]), ...String(x.owner ?? '').match(/\b[A-Z]+-\d+\b/g) ?? []])]
      .filter(c => c && c !== s.captain && crewAt.has(c));
    const times = [...own.map(i => i.lastAt), ...crew.map(c => crewAt.get(c))].filter(iso).sort();
    const lastAt = times.at(-1) ?? null;
    const idle = lastAt ? now - Date.parse(lastAt) : null;
    const shown = RESTING.includes(x.state) || idle == null || idle <= STALL_MS ? x.state : 'stalled';
    return {id: x.id, name: x.name, state: x.state, shown, ...(shown !== x.state ? {was: x.state} : {}), issues: own.map(i => i.id), crew, lastAt, idle,
      where: x.where ?? '', next: x.next ?? '', owner: x.owner ?? '', ...(x.omit ? {omit: x.omit} : {})};
  });
  const ids = rows.map(x => x.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) errors.push(`stream id ${id} is used twice`);
  const mapped = new Set(reg.streams.flatMap(x => x.issues ?? []));
  const unmapped = issues.filter(i => !mapped.has(i.id) && !mapped.has(i.parent)).map(i => i.id);
  return {rows, unmapped, errors};
}

export function buildLedger(s) {
  const gaps = [...(s.sourceGaps ?? [])];
  const gap = (source, reason) => gaps.push({source, reason});
  const rows = new Map();
  const put = (kind, id, lane, reason, data = {}) => {
    const key = `${kind}:${id}`;
    if (rows.has(key)) throw Error(`Ledger placed ${key} twice`);
    if (!LANES.includes(lane) || !reason) throw Error(`Invalid placement for ${key}`);
    rows.set(key, {key, kind, id, lane, reason, data});
  };
  const ops = s.mac?.ops;
  const work = new Set((s.workRepos ?? []).map(r => r.toLowerCase()));
  if (!ops) gap('Mac', 'ops-status unavailable: wizards, sessions and your PR list are unknown.');
  else if (!ops.host || !iso(ops.at)) gap('Mac', 'Host or read time unverified; no wizard or login step is safe.');
  for (const role of ['authored', 'review_requested']) {
    const list = ops?.prs?.[role];
    if (ops && !Array.isArray(list)) gap(`GitHub ${role}`, 'Search failed; count unknown.');
    const cap = s.mac?.prLimits?.[role] ?? 30;
    if (Array.isArray(list) && list.length >= cap) gap(`GitHub ${role}`, `Search hit its ${cap}-result cap; more PRs may exist.`);
  }
  for (const p of s.census ?? []) {
    const id = `${p.repo}#${p.number}`, g = s.gh?.[id];
    const data = {repo: p.repo, number: p.number, title: g?.title ?? p.title, roles: p.roles, gate: g ?? null};
    if (!work.has(p.repo)) put('pr', id, 'outside', 'Outside the Captain’s repositories.', data);
    else if (!g) { put('pr', id, 'waits', 'Current gates unavailable.', data); gap('GitHub gates', `${id}: no gate read.`); }
    else if (g.state !== 'OPEN') put('pr', id, 'closed', `GitHub says ${g.state.toLowerCase()}.`, data);
    else if (g.draft) put('pr', id, 'parked', 'Draft.', data);
    else if (p.roles.includes('review_requested')) put('pr', id, 'action', 'GitHub requests your review.', data);
    else if (ready(g)) put('pr', id, 'action', 'All merge gates pass at the current head.', data);
    else put('pr', id, 'waits', `Not ready: ${gateProblems(g).join('; ')}.`, data);
  }
  for (const c of s.mac?.closed ?? []) {
    const id = `${c.repo.toLowerCase()}#${c.number}`;
    if (!rows.has(`pr:${id}`)) put('pr', id, 'closed', 'Closed since the last read window.', {repo: c.repo.toLowerCase(), number: c.number, title: c.title, closedAt: c.closedAt, gate: s.gh?.[id] ?? null});
  }
  if (ops && !Array.isArray(ops.wizards)) gap('Wizards', 'Wizard list unavailable.');
  for (const w of ops?.wizards ?? []) {
    if (!w.host || !w.path) { gap('Wizards', 'A wizard row has no host or path.'); continue; }
    const id = `${w.host}:${w.path}`, unsafe = safeWizard(w, ops);
    if (w.complete) put('wizard', id, 'closed', 'Stage record complete.', w);
    else put('wizard', id, 'parked', unsafe ? `Do not run: ${unsafe}.` : 'Incomplete. No go-ahead is in this read. Do not run.', {...w, safe: !unsafe});
  }
  if (ops && !Array.isArray(ops.sessions)) gap('Sessions', 'Session probes unavailable.');
  for (const o of ops?.sessions ?? []) {
    const id = `${ops.host}:${o.name}`;
    if (o.ok === true) put('session', id, 'closed', 'Probe passed.', {...o, host: ops.host});
    else put('session', id, 'action', 'Login probe failed.', {...o, host: ops.host});
  }
  const capAsks = (s.capThread?.asks ?? []).map(a => ({...a, code: s.captain}));
  const crewAsks = (s.crew ?? []).flatMap(c => (c.asks ?? []).map(a => ({...a, code: c.code})));
  const fleet = s.fleet;
  if (fleet && (fleet.open_asks?.captain !== capAsks.length || fleet.open_asks?.crew !== crewAsks.length)) gap('Open asks', 'Fleet ask totals do not match the asks read.');
  if (fleet && fleet.crew && fleet.crew.total_live + fleet.crew.archived !== (s.roster ?? []).length) gap('Crew roster', 'Fleet and roster counts differ.');
  for (const a of [...capAsks, ...crewAsks]) put('ask', `${a.code}:${a.key}`, 'action', 'Open request in Capy; answer the existing card.', a);
  for (const i of s.issues ?? []) put('issue', i.id, i.state === 'Needs you' ? 'action' : i.state === 'Backlog' ? 'parked' : 'work', `${i.state} · ${i.owner}.`, i);
  const acks = s.mac?.acks;
  if (acks === 'invalid' || (acks != null && !Array.isArray(acks.keys))) gap('Acks', `${s.mac?.ackPath ?? 'acks.json'} is not {"keys": [...]}.`);
  const ackAt = new Map((Array.isArray(acks?.keys) ? acks.keys : []).map(k => typeof k === 'string' ? [k, null] : [k.key, k.at ?? null]));
  const files = new Set(s.files ?? []);
  const deliveries = new Map();
  const ART = /(?:drive:\/\/[^\s)>\]`]+|\/Users\/[^\s)>\]`]+\.(?:html|md|pdf|png)|\breports\/[\w.-]+\.(?:html|md|pdf))/g;
  for (const c of s.crew ?? []) {
    for (const e of c.events ?? []) {
      if (e.source !== 'assistant') continue;
      const fromText = (e.text?.match(ART) ?? []).map(x => x.replace(/[.,]+$/, ''));
      const refs = e.refs ?? [], att = e.files ?? [];
      if (!refs.length && !att.length && !fromText.length) continue;
      if (att.some(f => !f.name || !(f.size > 0))) gap(c.code, `Attachment metadata incomplete at ${e.id}.`);
      const artifact = refs[0]?.path ?? att[0]?.name ?? fromText[0].replace(/^drive:\/\/[^/]+\//, '').replace(/^\/Users\/[^/]+\/\.capy\/drive\/[^/]+\//, '');
      const id = `${c.code}:${artifact}`, old = deliveries.get(id);
      const rel = [...refs.map(r => `${r.location}/${r.path}`), ...fromText.filter(x => x.startsWith('drive://')).map(x => x.slice(8))];
      const paths = rel.map(p => [...files].find(f => f.endsWith('/.capy/drive/' + p))).filter(Boolean);
      deliveries.set(id, {thread: c.code, artifact, event: e.id, at: e.at, firstAt: old?.firstAt ?? e.at,
        names: [...new Set([...(old?.names ?? []), ...att.map(f => f.title || f.name).filter(Boolean), ...fromText])],
        paths: [...new Set([...(old?.paths ?? []), ...paths])], excerpt: (e.text ?? '').slice(0, 240)});
    }
    if (!c.complete) gap(c.code, 'Older deliveries may be missing from this read.');
  }
  for (const [id, d] of deliveries) {
    const key = `delivery:${id}`;
    const acked = ackAt.has(key) && (!ackAt.get(key) || ackAt.get(key) >= d.at);
    put('delivery', id, acked ? 'closed' : 'reports', acked ? 'You marked it seen.' : 'Sent by the crew; not marked seen.', d);
  }
  const said = new Map((s.crew ?? []).map(c => [c.code, c.doing]));
  for (const t of s.roster ?? []) put('crew', t.code, t.archived ? 'closed' : 'crew', t.archived ? 'Archived.' : `${t.status}.`, {...t, doing: said.get(t.code)?.text || null, doingAt: said.get(t.code)?.at ?? null});
  const sourceKeys = [...rows.keys()];
  if (new Set(sourceKeys).size !== rows.size) throw Error('Ledger key collision');
  const lanes = Object.fromEntries(LANES.map(l => [l, [...rows.values()].filter(r => r.lane === l).length]));
  return {at: s.finished, captain: s.captain, drive: s.drive, since: s.since, workRepos: s.workRepos, host: ops?.host ?? null, macAt: ops?.at ?? null,
    opsSource: s.mac?.opsSource ?? null, peers: s.mac?.peers ?? null, fleet: fleet ? {as_of: fleet.as_of, by_status: fleet.crew?.by_status} : null,
    newest_captain: s.newest_captain ?? null,
    bodies: Object.fromEntries(Object.entries(s.gh ?? {}).map(([k, g]) => [k, g.body ?? ''])),
    rows: [...rows.values()], sourceKeys, gaps, lanes, reads: s.reads ?? {}, streams: buildStreams(s)};
}

export function digest(l) {
  const brief = r => ({key: r.key, title: r.data.title ?? r.data.name ?? r.data.artifact ?? r.id, lane: r.lane, reason: r.reason,
    ...(r.kind === 'pr' && r.data.gate ? {head: r.data.gate.head?.slice(0, 10), reviewers: r.data.gate.reviewers, unresolvedThreads: r.data.gate.threadUrls} : {}),
    ...(r.kind === 'wizard' ? {path: r.data.path, stage: `${r.data.stages_done}/${r.data.stages_total}`, next: r.data.next_stage, safe: r.data.safe} : {}),
    ...(r.kind === 'delivery' ? {at: r.data.at, excerpt: r.data.excerpt} : {}),
    ...(r.kind === 'crew' ? {status: r.data.status, doing: r.data.doing, doingAt: r.data.doingAt} : {}),
    ...(r.kind === 'issue' ? {state: r.data.state, owner: r.data.owner} : {})});
  const want = ['action', 'waits', 'parked', 'work', 'reports', 'crew'];
  return {at: l.at, captain: l.captain, newest_captain: l.newest_captain, gaps: l.gaps, lanes: l.lanes,
    streams: l.streams.missing ? 'NO REGISTRY' : {unmapped: l.streams.unmapped, errors: l.streams.errors,
      rows: l.streams.rows.map(x => ({id: x.id, state: x.state, shown: x.shown, lastAt: x.lastAt, issues: x.issues, crew: x.crew, ...(x.omit ? {omit: x.omit} : {})}))},
    items: l.rows.filter(r => want.includes(r.lane) && !(r.kind === 'wizard' && r.lane === 'parked' && !r.data.safe)).map(brief),
    closedSince: l.rows.filter(r => r.kind === 'pr' && r.lane === 'closed' && r.data.closedAt).map(r => r.key)};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [snap = 'snapshot.json', out = 'ledger.json'] = process.argv.slice(2);
  const l = buildLedger(JSON.parse(readFileSync(snap, 'utf8')));
  writeFileSync(out, JSON.stringify(l) + '\n');
  console.log(JSON.stringify(digest(l)));
}
