// Overview collector. Body of an AsyncFunction(tools, options). Read-only.
// options: { captain (code, required), drive (Captain drive folder, required),
//   repos? (work repos), machine? (bash machine handle), since? (ISO), maxPages? }
// Returns a snapshot. Every failed or partial read lands in sourceGaps.
const captain = options.captain;
const drive = options.drive;
if (!captain || !drive) throw Error('collect: options.captain and options.drive are required');
const sourceGaps = [];
const reads = {};
const started = new Date().toISOString();
const since = options.since ?? new Date(Date.now() - 24 * 3600e3).toISOString();
const gap = (source, reason) => sourceGaps.push({source, reason: String(reason).slice(0, 240)});
const read = async (key, fn) => {
  try { const v = await fn(); reads[key] = (reads[key] ?? 0) + 1; return v; }
  catch (e) { gap(key, e); return null; }
};
const sh = s => "'" + String(s).replaceAll("'", "'\\''") + "'";
const machine = options.machine ? {machine: options.machine} : {};
const macRead = async (command, description) => {
  const r = await tools.capy.bash({command, description, timeout: 180, ...machine});
  if (r.exit_code !== 0) throw Error('exit ' + r.exit_code + ': ' + String(r.output ?? '').slice(-200));
  return JSON.parse(r.output);
};
const REPO_OPS = '/Users/chunyu/repo/dotnix/config/ops-status/ops-status.sh';
const TREE_OPS = '$HOME/.capy/work/dotnix-am/config/ops-status/ops-status.sh';
const macCmd = [
  'set -o pipefail',
  'if command -v ops-status >/dev/null 2>&1; then src=$(command -v ops-status); ops=$(ops-status)',
  'elif [ -f ' + REPO_OPS + ' ]; then src=' + REPO_OPS + '; ops=$(bash "$src")',
  'elif [ -f "' + TREE_OPS + '" ]; then src="' + TREE_OPS + '"; ops=$(bash "$src")',
  'else echo "ops-status not found" >&2; exit 3; fi || exit 4',
  'acks="$HOME/.capy/drive/' + drive + '/overviews/acks.json"',
  'if [ -f "$acks" ]; then a=$(jq -c . "$acks" 2>/dev/null) || a=\'"invalid"\'; else a=null; fi',
  'peers=$(tailscale status --json 2>/dev/null | jq -c \'.Self.UserID as $me|[.Peer[]?|select(.UserID==$me and .OS=="macOS")|{name:(.DNSName|split(".")[0]),online:.Online,lastSeen:.LastSeen}]\') || peers=null',
  'closed=$(gh search prs --author=@me --state=closed --sort=updated --limit 100 --json repository,number,title,closedAt --jq \'[.[]|select(.closedAt > ' + JSON.stringify(since) + ')|{repo:.repository.nameWithOwner,number,title,closedAt}]\' 2>/dev/null) || closed=null',
  'limits=$(awk \'/gh search prs/ { k=($0 ~ /--review-requested/)?"review_requested":($0 ~ /--author/)?"authored":""; if(!k) next; c=30; for(i=1;i<NF;i++) if($i=="--limit") c=$(i+1); print k, c }\' "$src" | jq -Rnc \'[inputs|split(" ")|{key:.[0],value:(.[1]|tonumber)}]|from_entries\') || limits=null',
  'jq -nc --argjson ops "$ops" --arg src "$src" --argjson acks "$a" --arg ackPath "$acks" --argjson peers "${peers:-null}" --argjson closed "${closed:-null}" --argjson limits "${limits:-null}" \'{ops:$ops,opsSource:$src,acks:$acks,ackPath:$ackPath,peers:$peers,closed:$closed,prLimits:$limits}\''
].join('\n');
const macP = read('Mac ops-status', () => macRead(macCmd, 'Read Mac wizards, sessions, PRs and peers'));
const fleetP = read('fleet', () => tools.captain.status({captain}));
const rootP = read('Captain transcript', () => tools.thread.get({thread_id: captain, transcript: {limit: 100}}));
const rosterP = (async () => {
  let cursor; const seen = new Set(), rows = [];
  do {
    const r = await read('crew roster', () => tools.thread.list({captain, include_archived: true, limit: 100, ...(cursor ? {cursor} : {})}));
    if (!r) break;
    if (!Array.isArray(r.items) || r.degraded) gap('crew roster', 'Roster page incomplete or degraded.');
    rows.push(...(r.items ?? []));
    cursor = r.cursor;
    if (cursor && seen.has(cursor)) { gap('crew roster', 'Repeated cursor.'); break; }
    seen.add(cursor);
  } while (cursor);
  return rows;
})();
const issuesP = (async () => {
  const rows = []; let cursor; const seen = new Set();
  do {
    const r = await read('Captain issues', () => tools.issue.read({captain, status: 'open', ...(cursor ? {cursor} : {})}));
    if (!r) break;
    const lines = String(r.text ?? '').split('\n');
    let top = null;
    for (const line of lines.filter(s => /^\s*- /.test(s))) {
      const sub = /^\s+- /.test(line), seg = line.replace(/^\s*- /, '').split(' · ').map(x => x.trim());
      if (!/^[A-Z]+-\d+$/.test(seg[0]) || seg.length < 3) { gap('Captain issues', 'Issue row did not match the list schema.'); continue; }
      if (!sub) top = seg[0];
      const extra = seg.slice(2), owner = extra.find(x => /^@|^unassigned$/.test(x)) ?? 'unassigned';
      const title = extra.filter(x => x !== owner && !/^labels:/.test(x) && !/^(urgent|high|normal|low)$/.test(x) && !/sub-issues|^\d+[mhdw]$/.test(x)).sort((a, b) => b.length - a.length)[0] ?? '';
      rows.push({id: seg[0], state: seg[1], owner, title, ...(sub && top ? {parent: top} : {})});
    }
    cursor = lines.find(x => /^next cursor:/i.test(x))?.split(':').slice(1).join(':').trim();
    if (cursor && seen.has(cursor)) { gap('Captain issues', 'Repeated cursor.'); break; }
    seen.add(cursor);
  } while (cursor);
  return rows;
})();
// A Capy event id ends in a ULID; its first 10 characters are the event time in ms.
const ulidAt = id => { const u = String(id).split('_').pop().slice(0, 10).toUpperCase(), A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  if (!/^[0-9A-HJKMNP-TV-Z]{10}$/.test(u)) return null; return new Date([...u].reduce((n, c) => n * 32 + A.indexOf(c), 0)).toISOString(); };
// Each open issue's newest timeline event and its linked threads, for stream activity. The Captain's own
// comments, moves and renames do not count as activity on the work, except the event that created the issue.
const issueDetail = async i => {
  const r = await read('issue detail', () => tools.issue.read({issue: i.id}));
  const t = String(r?.text ?? '');
  const tl = [...(t.split(/\nTimeline, newest first:\n/)[1] ?? '').matchAll(/^\[([a-z]+_[0-9A-Z]+)\] (\S+?)(,| )(.*)$/gm)];
  const first = (tl.find(m => m[2] !== captain || /^created the issue/.test(m[4])) ?? tl.at(-1))?.[1];
  const th = t.split(/\nThreads:\n/)[1]?.split(/\n\n|\nTimeline/)[0] ?? '';
  const lastAt = first ? ulidAt(first) : null;
  if (!lastAt) gap(i.id, 'Last update time unreadable.');
  return {...i, lastAt, threads: [...th.matchAll(/^- ([A-Z]+-\d+)/gm)].map(m => m[1])};
};
const streamsPath = '$HOME/.capy/drive/' + drive + '/streams.json';
const streamsP = read('stream registry', () => macRead('[ -f "' + streamsPath + '" ] || { echo "no stream registry at ' + streamsPath + '" >&2; exit 3; }; jq -c . "' + streamsPath + '"', 'Read the stream registry'));
const [mac, fleet, root, roster, issueRows, streams] = await Promise.all([macP, fleetP, rootP, rosterP, issuesP, streamsP]);
const issues = [];
for (let i = 0; i < issueRows.length; i += 6) issues.push(...await Promise.all(issueRows.slice(i, i + 6).map(issueDetail)));
const cut = s => (s ?? '').length > 1500 ? s.slice(0, 1500) + ' […]' : (s ?? '');
const compact = x => ({id: x.id, at: x.createdAt, source: x.source, sender: x.sender?.id ?? null,
  human: x.source === 'user' && !x.sender && Boolean(x.clientKey || x.authorName), text: cut(x.text),
  ...(x.attachments?.length ? {files: x.attachments.map(a => ({id: a.file?.fileId ?? null, name: a.file?.name ?? null, title: a.title ?? null, size: a.file?.sizeBytes ?? null}))} : {}),
  ...(x.references?.length ? {refs: x.references.map(a => ({location: a.location, path: a.path}))} : {}),
  ...(x.tool ? {tool: x.tool} : {})});
const capEvents = (root?.transcript?.items ?? []).filter(x => x.source !== 'tool');
const newestRaw = capEvents.filter(x => x.source === 'assistant' && (x.text ?? '').trim()).at(-1);
const newest_captain = newestRaw ? {event_id: newestRaw.id, at: newestRaw.createdAt, text: newestRaw.text} : null;
if (!newest_captain) gap('Captain transcript', 'Newest Captain message not available.');
const capThread = {id: root?.id ?? null, code: captain, asks: root?.open_asks ?? [], askCount: root?.open_asks_count ?? 0,
  prs: root?.pull_requests ?? [], events: capEvents.slice(-20).map(compact)};
const keyOf = p => p.repo.toLowerCase() + '#' + p.number;
const census = new Map();
const add = (p, role) => {
  if (!p?.repo || !Number.isInteger(p.number)) return;
  const k = keyOf(p), r = census.get(k) ?? {repo: p.repo.toLowerCase(), number: p.number, title: p.title ?? null, isDraft: p.isDraft ?? null, roles: []};
  if (!r.roles.includes(role)) r.roles.push(role);
  census.set(k, r);
};
for (const role of ['authored', 'review_requested']) for (const p of mac?.ops?.prs?.[role] ?? []) add(p, role);
for (const p of capThread.prs) if ((p.state ?? 'open') === 'open') add(p, 'captain-linked');
for (const t of roster) for (const p of t.open_pull_requests ?? []) add(p, 'crew:' + t.code);
const linked = [...census.values()].filter(p => p.roles.some(r => r === 'captain-linked' || r.startsWith('crew:'))).map(p => p.repo);
const freq = a => Object.entries(a.reduce((m, x) => (m[x] = (m[x] ?? 0) + 1, m), {})).sort((x, y) => y[1] - x[1]).map(x => x[0]);
const workRepos = (options.repos ?? []).map(r => r.toLowerCase());
if (!workRepos.length) workRepos.push(...(linked.length ? freq(linked) : freq((mac?.ops?.prs?.authored ?? []).map(p => p.repo.toLowerCase())).slice(0, 1)));
const mentioned = new Set();
for (const m of (newest_captain?.text ?? '').matchAll(/#(\d{2,7})\b/g)) if (workRepos[0]) mentioned.add(workRepos[0] + '#' + m[1]);
const targets = [...new Set([...census.keys(), ...mentioned])];
const fields = 'number title state isDraft mergeable mergeStateStatus reviewDecision headRefOid updatedAt mergedAt closedAt body ' +
  'reviewRequests(first:25){totalCount nodes{requestedReviewer{... on User{login}}}} ' +
  'comments(last:100){pageInfo{hasPreviousPage} nodes{author{login} updatedAt body}} ' +
  'reviewThreads(first:100){pageInfo{hasNextPage} nodes{isResolved comments(first:1){nodes{url}}}} ' +
  'commits(last:1){nodes{commit{committedDate statusCheckRollup{state contexts(first:100){totalCount nodes{... on CheckRun{name conclusion status} ... on StatusContext{context state}}}}}}}';
const gh = {};
const BAD = ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'];
for (let i = 0; i < targets.length; i += 15) {
  const slice = targets.slice(i, i + 15);
  const q = 'query{' + slice.map((k, j) => {
    const [repo, n] = k.split('#'); const [o, r] = repo.split('/');
    return 'p' + j + ':repository(owner:' + JSON.stringify(o) + ',name:' + JSON.stringify(r) + '){pullRequest(number:' + Number(n) + '){' + fields + '}}';
  }).join(' ') + '}';
  const res = await read('GitHub gates', () => macRead('printf %s ' + sh(JSON.stringify({query: q})) + ' | gh api graphql --input - 2>/dev/null | jq -c . || echo null', 'Read PR heads, bodies and gates'));
  slice.forEach((k, j) => {
    const p = res?.data?.['p' + j]?.pullRequest;
    if (!p) { gap('GitHub gates', 'No PR result for ' + k + '.'); return; }
    const head = p.commits?.nodes?.[0]?.commit;
    const scores = {};
    for (const c of p.comments.nodes) {
      const login = (c.author?.login ?? '').replace(/\[bot\]$/, '');
      const m = /^greptile/.test(login) && c.body.match(/Confidence Score:\s*([0-5])\/5/i);
      if (m && (!scores[login] || c.updatedAt > scores[login].at)) scores[login] = {score: Number(m[1]), at: c.updatedAt, headMatch: c.body.includes(p.headRefOid) && c.updatedAt >= (head?.committedDate ?? '')};
    }
    gh[k] = {repo: k.split('#')[0], number: p.number, title: p.title, state: p.state, draft: p.isDraft, mergeable: p.mergeable, mergeState: p.mergeStateStatus,
      review: p.reviewDecision, head: p.headRefOid, updatedAt: p.updatedAt, mergedAt: p.mergedAt, closedAt: p.closedAt, body: p.body ?? '',
      reviewers: p.reviewRequests.nodes.map(x => x.requestedReviewer?.login).filter(Boolean), reviewRequestsPartial: p.reviewRequests.totalCount > 25,
      commentPartial: p.comments.pageInfo.hasPreviousPage, reviewThreadsPartial: p.reviewThreads.pageInfo.hasNextPage,
      unresolved: p.reviewThreads.nodes.filter(x => !x.isResolved).length,
      threadUrls: p.reviewThreads.nodes.filter(x => !x.isResolved).flatMap(x => x.comments.nodes.map(c => c.url)).slice(0, 5),
      scores, ci: head?.statusCheckRollup?.state ?? null, checks: head?.statusCheckRollup?.contexts?.totalCount ?? 0,
      failed: (head?.statusCheckRollup?.contexts?.nodes ?? []).filter(x => BAD.includes(x.state ?? x.conclusion)).map(x => x.name ?? x.context)};
  });
}
const ART = /(?:drive:\/\/[^\s)>\]`]+|\/Users\/[^\s)>\]`]+\.(?:html|md|pdf|png)|\breports\/[\w.-]+\.(?:html|md|pdf))/;
// A crew thread's Doing line: the first plain line of its newest report, because a thread title goes stale.
const statusLine = t => {
  const ls = String(t).split('\n').map(l => l.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]+/g, '').replace(/^\s*(?:#+|[-*>]|\d+[.)])\s*/, '').trim())
    .filter(l => l && !/^(outcome|status|summary|pr|needs|cost|lesson)s?:?$/i.test(l));
  const l = ls[0] ?? '';
  return l.length > 140 ? l.slice(0, 139).replace(/\s+\S*$/, '') + '…' : l;
};
const scanCrew = async row => {
  const events = [], seen = new Set(); let cursor, complete = false, meta = null;
  for (let page = 0; page < (options.maxPages ?? 12); page++) {
    const r = await read('crew transcript', () => tools.thread.get({thread_id: row.id, transcript: {limit: 100, ...(cursor ? {before: cursor} : {})}}));
    if (!r?.transcript) break;
    meta ??= r;
    for (const x of r.transcript.items) if ((x.source === 'assistant' || x.source === 'user') && !seen.has(x.id)) { seen.add(x.id); events.push(compact(x)); }
    const next = r.transcript.beforeCursor;
    if (!next) { complete = true; break; }
    if (next === cursor) break;
    cursor = next;
  }
  if (!complete) gap(row.code, 'Crew history incomplete' + (cursor ? ' (older pages remain).' : ' (transcript unavailable).'));
  const asks = meta?.open_asks ?? [];
  if (asks.length < (meta?.open_asks_count ?? row.open_asks_count ?? 0)) gap(row.code, 'Open ask preview omits keys.');
  const kept = events.filter(e => e.human || (e.source === 'assistant' && (e.files || e.refs || ART.test(e.text ?? ''))));
  const said = [...(meta?.recent ?? []).filter(x => x.role === 'report').map(x => ({at: x.created_at, text: x.text})),
    ...events.filter(x => x.source === 'assistant' && x.text).map(x => ({at: x.at, text: x.text}))].sort((a, b) => b.at.localeCompare(a.at))[0];
  return {id: row.id, code: row.code, complete, asks, doing: said ? {at: said.at, text: statusLine(said.text)} : null, events: kept.sort((a, b) => a.at.localeCompare(b.at))};
};
const crew = [];
for (let i = 0; i < roster.length; i += 5) crew.push(...await Promise.all(roster.slice(i, i + 5).map(scanCrew)));
const refPaths = [...new Set(crew.flatMap(c => c.events.flatMap(e => [...(e.refs ?? []).map(r => r.location + '/' + r.path), ...[...(e.text ?? '').matchAll(/drive:\/\/([^\s)>\]`]+)/g)].map(m => m[1].replace(/[.,]+$/, ''))])))];
const files = refPaths.length ? await read('report paths', () => macRead(
  'cd "$HOME/.capy/drive" && for f in ' + refPaths.map(sh).join(' ') + '; do [ -s "$f" ] && printf "%s\\n" "$HOME/.capy/drive/$f"; done | jq -Rsc \'split("\\n")|map(select(length>0))\'',
  'Check delivered report paths')) : [];
return {schema: 1, started, finished: new Date().toISOString(), since, captain, drive, workRepos, mac, fleet, newest_captain, capThread,
  roster: roster.map(t => ({id: t.id, code: t.code, title: t.title, status: t.status, archived: t.status === 'archived' || Boolean(t.archived), updatedAt: t.last_activity_at, asks: t.open_asks_count ?? 0, prs: t.open_pull_requests ?? [], reportAt: t.last_report?.at ?? null})),
  census: [...census.values()], issues, streams, gh, crew, files, sourceGaps, reads};
