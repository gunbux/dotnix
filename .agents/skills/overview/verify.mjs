// Checks for brief.json against the ledger, and for the rendered page.
// Usage: node verify.mjs ledger.json brief.json overview.html   (exit 1 on any failure)
import {readFileSync, existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const LIMITS = {verdict: 60, action: 120, why: 130, briefNext: 3, bytes: 40000, line: 1500};
// The Streams board shows a name, an idle age and an owner per stream; where and next show only for the picked stream.
// Each field has a hard cap, so a stream cannot turn back into a sentence.
export const STREAM_LIMITS = {name: 32, owner: 16, where: 90, next: 60, line: 90, stage: 12, stages: 6};
const over = (what, field, v, limit) => `${what}: ${field} is ${v.length} characters, over the ${limit}-character limit. Shorten it; keep the meaning.`;
export const TABS = ['Do now', 'Streams', 'PRs', 'Crew', 'Audit'];
const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const plain = s => String(s ?? '').replace(/\{pr:(?:[^}#]+#)?(\d+)\}/g, '#$1').replace(/\{t:[^}]+\}/g, '00:00 PST').replace(/\*\*/g, '');
const prNumbers = s => [...new Set([...plain(s).matchAll(/#(\d+)\b/g)].map(m => m[1]))];

// Step-1 binding: the four checks. Each failure names its check.
export function checkStep1(ledger, brief) {
  const errors = [];
  const step = brief.steps?.[0];
  if (!step) return ['step 1 missing: the brief has no steps'];
  const nc = ledger.newest_captain;
  const src = step.source;
  if (!src?.event_id || !src?.quote) errors.push('check 1/2: step 1 has no source.event_id and source.quote');
  else {
    if (!nc || src.event_id !== nc.event_id) errors.push(`check 1: step 1 answers an older Captain message (brief ${src.event_id}, newest ${nc?.event_id ?? 'unread'})`);
    else if (!nc.text.includes(src.quote)) errors.push('check 2: step 1 source.quote is not in the newest Captain message');
  }
  const cites = step.cites ?? [];
  if (!Array.isArray(cites)) errors.push('check 3: step 1 cites must be an array');
  for (const c of Array.isArray(cites) ? cites : []) {
    const id = String(c.pr ?? '').toLowerCase();
    const body = ledger.bodies?.[id];
    if (body == null) errors.push(`check 3: step 1 cites ${c.pr}, which has no live body in the ledger`);
    else if (!c.line || !norm(body).includes(norm(c.line))) errors.push(`check 3: step 1 cited line is not in the live body of ${c.pr}`);
  }
  const inLedger = new Set(ledger.rows.filter(r => r.kind === 'pr').map(r => String(r.data.number)));
  const inCites = new Set((Array.isArray(cites) ? cites : []).flatMap(c => [...prNumbers(c.line), String(c.pr ?? '').split('#')[1]]));
  for (const n of prNumbers(step.why)) if (!inCites.has(n) && !inLedger.has(n)) errors.push(`check 4: step 1 why names #${n}, which is in no cited line and not in the ledger`);
  return errors;
}

export function checkBrief(ledger, brief) {
  const errors = [...checkStep1(ledger, brief)];
  if (brief.captain && brief.captain !== ledger.captain) errors.push(`brief is for ${brief.captain}, ledger is for ${ledger.captain}`);
  if (!brief.verdict || plain(brief.verdict).length > LIMITS.verdict) errors.push(`verdict must be 1 to ${LIMITS.verdict} characters`);
  const rows = new Map(ledger.rows.map(r => [r.key, r]));
  const used = new Map();
  const use = (k, where) => {
    if (!rows.has(k)) errors.push(`${where} names unknown key ${k}`);
    else if (used.has(k)) errors.push(`${k} is placed twice (${used.get(k)}, ${where})`);
    else used.set(k, where);
  };
  (brief.steps ?? []).forEach((s, i) => {
    for (const f of ['when', 'where', 'action', 'why']) if (!norm(s[f])) errors.push(`step ${i + 1} has no ${f}`);
    if (plain(s.action).length > LIMITS.action) errors.push(`step ${i + 1} action is over ${LIMITS.action} characters`);
    if (plain(s.why).length > LIMITS.why) errors.push(`step ${i + 1} why is over ${LIMITS.why} characters`);
    for (const k of s.keys ?? []) use(k, `step ${i + 1}`);
    if (s.merge && (s.keys ?? []).filter(k => k.startsWith('pr:')).length !== 1) errors.push(`step ${i + 1} is a merge step and must name exactly one PR key`);
  });
  for (const [k, why] of Object.entries(brief.hold ?? {})) { use(k, 'hold'); if (!norm(why)) errors.push(`hold ${k} has no reason`); }
  for (const k of Object.keys(brief.deliveries ?? {})) if (!rows.has(k) || rows.get(k).kind !== 'delivery') errors.push(`deliveries names unknown delivery ${k}`);
  for (const k of Object.keys(brief.notes ?? {})) if (!rows.has(k)) errors.push(`notes names unknown key ${k}`);
  for (const r of ledger.rows) if (r.lane === 'action' && !used.has(r.key)) errors.push(`unplaced action item ${r.key}: put it in a step or in hold`);
  if ((brief.next ?? []).length > LIMITS.briefNext) errors.push(`next holds over ${LIMITS.briefNext} lines`);
  errors.push(...checkStreams(ledger));
  const reg = new Set((ledger.streams?.rows ?? []).map(x => x.id));
  if (Array.isArray(brief.streams)) errors.push('brief.streams is a list; key it by registry stream id: {"<id>": {"line", "stages", "at"}}');
  else for (const [id, s] of Object.entries(brief.streams ?? {})) {
    if (!reg.has(id)) errors.push(`brief.streams names ${id}, which is not in streams.json`);
    if (s.stages && (!Array.isArray(s.stages) || s.stages.length < 2 || !Number.isInteger(s.at) || s.at < 0 || s.at > s.stages.length)) errors.push(`brief stream ${id} needs 2+ stages and an integer at`);
    if (s.line != null && plain(s.line).length > STREAM_LIMITS.line) errors.push(over(`brief.streams.${id}`, 'line', plain(s.line), STREAM_LIMITS.line));
    if (Array.isArray(s.stages) && s.stages.length > STREAM_LIMITS.stages) errors.push(`brief.streams.${id}: stages has ${s.stages.length} names, over the ${STREAM_LIMITS.stages}-stage limit`);
    for (const g of Array.isArray(s.stages) ? s.stages : []) if (String(g).length > STREAM_LIMITS.stage) errors.push(over(`brief.streams.${id}`, `stage "${g}"`, String(g), STREAM_LIMITS.stage));
  }
  return errors;
}

const ASK = 'Ask Chun before you leave it out';
// The stream registry: every open issue maps to a stream, and a stream leaves the page only with Chun's words.
export function checkStreams(ledger) {
  const s = ledger.streams;
  if (!s || s.missing) return [`no stream registry at ${ledger.drive}/streams.json: create it with every stream of work`];
  const errors = [...s.errors];
  for (const id of s.unmapped) errors.push(`open issue ${id} maps to no stream: add it to the issues of a stream in streams.json. ${ASK} with omit.approved.`);
  for (const x of s.rows) if (x.omit && !norm(x.omit.approved)) errors.push(`stream ${x.id} (${x.name}) is omitted without omit.approved. ${ASK}, and put his words in omit.approved.`);
  const names = s.rows.map(x => x.name);
  for (const n of new Set(names.filter((x, i) => names.indexOf(x) !== i))) errors.push(`streams.json: name "${n}" is used twice; the Stream picker needs each name once`);
  for (const x of s.rows) for (const f of ['name', 'owner', 'where', 'next']) {
    const v = plain(x[f]);
    if (v.length > STREAM_LIMITS[f]) errors.push(over(`streams.json stream ${x.id}`, f, v, STREAM_LIMITS[f]));
  }
  return errors;
}

const dec = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
const TAGS = new Set(['div', 'p', 'span', 'b', 'a', 'pre', 'code', 'ul', 'li', 'small', 'script', 'style',
  'svg', 'g', 'line', 'circle', 'rect', 'path', 'polyline', 'polygon', 'text', 'tspan', 'title']);
const MERGE_ADVICE = /\bmerge\b(?! state)/i;
// The show-visual contract: each component's documented attributes, required ones first, plus the global ones.
export const COMPONENTS = {
  'app-tabs': [['name', 'options'], ['value']],
  'app-select': [['name', 'options'], ['label', 'value']],
  'app-slider': [['name', 'min', 'max'], ['label', 'step', 'value', 'format']],
  'app-toggle': [['name', 'label'], ['checked']],
  'app-input': [['name'], ['label', 'type', 'value', 'placeholder']],
  'app-button': [['name', 'label'], ['variant']],
  'app-stat': [['label', 'value'], ['delta', 'note']],
  'app-table': [['columns', 'rows'], []],
  'app-legend': [['items'], []],
};
const GLOBAL_ATTRS = ['id', 'class', 'style', 'slot', 'hidden', 'title'];

// The fragment's data literal: `const D=<JSON>;` at the top of its one script, wrapped over lines.
export const D_LITERAL = /\{const D=([\s\S]*?);\n/;
export function parseD(html) {
  const m = html.match(new RegExp('<script>\n' + D_LITERAL.source));
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

// Every placed key. Each object in D with `k` places k (a key or a list of keys). A `g` on an object prefixes
// the keys of that object and of every object nested in it, so a shared folder or repository is written once.
export function keysOf(d) {
  const out = [];
  const walk = (o, p) => {
    if (Array.isArray(o)) return o.forEach(x => walk(x, p));
    if (!o || typeof o !== 'object') return;
    p += o.g ?? '';
    if ('k' in o) for (const k of [].concat(o.k)) out.push(p + k);
    for (const [f, v] of Object.entries(o)) if (f !== 'k' && f !== 'g') walk(v, p);
  };
  walk(d, '');
  return out;
}

const attrJson = (tag, name) => { const m = tag.match(new RegExp(` ${name}='([^']*)'`)); try { return m ? JSON.parse(dec(m[1])) : null; } catch { return null; } };

export function checkPage(html, ledger, report) {
  const errors = [];
  const D = parseD(html);
  if (!D) return ['fragment has no parseable `const D=` data literal'];
  const counts = keysOf(D).reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map());
  const want = new Set(ledger.sourceKeys);
  for (const k of want) if (!counts.has(k)) errors.push(`page omits ${k}`);
  for (const [k, n] of counts) { if (!want.has(k)) errors.push(`page shows unknown key ${k}`); else if (n > 1) errors.push(`page shows ${k} ${n} times`); }

  const shown = new Map((D.sr ?? []).map(x => [x.id, x]));
  const omitted = new Set((D.so ?? []).map(x => x.id));
  for (const x of ledger.streams?.rows ?? []) {
    const ok = norm(x.omit?.approved);
    if (ok && !omitted.has(x.id) && !shown.has(x.id)) errors.push(`stream ${x.id} (${x.name}) is missing from the page; list it in Audit as omitted`);
    else if (!ok && !shown.has(x.id)) errors.push(`stream ${x.id} (${x.name}) is missing from the page. ${ASK}, and put his words in omit.approved.`);
    else if (!ok && shown.get(x.id).s !== x.shown) errors.push(`stream ${x.id} shows "${shown.get(x.id).s}", but its state is "${x.shown}"`);
  }
  for (const id of shown.keys()) if (!(ledger.streams?.rows ?? []).some(x => x.id === id)) errors.push(`page shows stream ${id}, which is not in streams.json`);
  const streamsPanel = html.match(/<div[^>]* data-tab="Streams"[^>]*>([\s\S]*?)\n<\/div>\n(?:<div[^>]* data-tab=|<script>)/)?.[1] ?? '';
  if (/<app-table\b/.test(streamsPanel)) errors.push('the Streams tab holds an app-table; each stream is a row with its track line, not a table row');
  for (const x of D.sr ?? []) {
    if (x.r) errors.push(`stream ${x.id} carries table row text (r); a stream row takes n, i, o, t, a, x and w`);
    if (!['handed-off', 'done'].includes(x.s) && !(Array.isArray(x.t) && x.t.length >= 2)) errors.push(`page stream ${x.id} (${x.n}) has no track line; every stream that is not handed off or done shows its stages`);
    for (const [f, k] of [['name', 'n'], ['owner', 'o'], ['where', 'w'], ['next', 'x']]) if (String(x[k] ?? '').length > STREAM_LIMITS[f]) errors.push(over(`page stream ${x.id}`, f, String(x[k]), STREAM_LIMITS[f]));
  }

  const doTable = html.match(/<app-table id="t-do"[^>]*>/)?.[0] ?? '';
  const doRows = attrJson(doTable, 'rows') ?? [];
  const select = html.match(/<app-select name="step"[^>]*>/)?.[0] ?? '';
  const labels = (attrJson(select, 'options') ?? []).map(o => o.label ?? o);
  if (select && !(attrJson(select, 'options') ?? []).some(o => (o.value ?? o) === select.match(/ value="([^"]*)"/)?.[1])) errors.push('the step picker value is not one of its options');
  if (doRows.length !== (D.s ?? []).length) errors.push(`Do now table has ${doRows.length} rows for ${(D.s ?? []).length} steps`);
  (D.s ?? []).forEach((s, i) => {
    const heldInReport = report?.held?.some(h => h.step === i + 1);
    if (s.m && (s.h || heldInReport)) errors.push(`page advises merge for held step ${i + 1}`);
    if (s.h || heldInReport) {
      if (MERGE_ADVICE.test(doRows[i]?.[1] ?? '') || MERGE_ADVICE.test(labels[i] ?? '')) errors.push(`held step ${i + 1} still reads as merge advice`);
      if (!s.h) errors.push(`held step ${i + 1} shows no hold reason`);
    }
  });

  const handoffs = (D.dl?.i ?? []).map(d => ({d, artifact: ((D.dl.g ?? '') + d.k).split(':').slice(2).join(':')}));
  const paths = [...(D.s ?? []).flatMap(s => (s.w ?? []).map(w => w.p)), ...handoffs.flatMap(({d, artifact}) => (d.p ?? [artifact]).map(p => (D.dp ?? '') + p)),
    ...[...html.replace(/<script>[\s\S]*?<\/script>/g, '').matchAll(/<pre>([^<]+)<\/pre>/g)].map(m => dec(m[1]))];
  if (process.env.OVERVIEW_SKIP_PATHS !== '1') for (const p of paths) if (!existsSync(p)) errors.push(`path does not exist on this Mac: ${p}`);

  const tags = new Set([...html.matchAll(/<\/?([a-zA-Z][\w-]*)/g)].map(m => m[1].toLowerCase()));
  for (const t of tags) if (/^(table|button|input|select|textarea)$/.test(t)) errors.push(`fragment uses a raw <${t}>; use the app-* component`);
  for (const t of tags) if (!TAGS.has(t) && !t.startsWith('app-') && !/^(table|button|input|select|textarea)$/.test(t)) errors.push(`fragment uses <${t}>, which is not an allowed tag`);

  const markup = html.replace(/<script>[\s\S]*?<\/script>/g, '').replace(/<style>[\s\S]*?<\/style>/g, '');
  for (const m of markup.matchAll(/<(app-[\w-]+)((?:\s+[^\s=>]+(?:=(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*>/g)) {
    const spec = COMPONENTS[m[1]];
    if (!spec) { errors.push(`<${m[1]}> is not a show-visual component`); continue; }
    const names = [...m[2].matchAll(/\s+([^\s=>]+)(?:=(?:"[^"]*"|'[^']*'|[^\s>"']+))?/g)].map(a => a[1].toLowerCase());
    for (const a of names) if (!spec[0].includes(a) && !spec[1].includes(a) && !GLOBAL_ATTRS.includes(a)) errors.push(`<${m[1]}> has a ${a} attribute; it takes ${[...spec[0], ...spec[1]].join(', ')}`);
    for (const a of spec[0]) if (!names.includes(a)) errors.push(`<${m[1]}> has no ${a} attribute, which it requires`);
  }

  const tabs = markup.match(/<app-tabs name="view"[^>]*>/)?.[0];
  const options = tabs ? attrJson(tabs, 'options') ?? [] : [];
  const value = tabs?.match(/ value="([^"]*)"/)?.[1];
  if (!tabs || !options.length) errors.push('fragment has no app-tabs view switch');
  else if (!options.includes(value)) errors.push(`app-tabs value ${value} is not one of its options`);
  const panels = [...markup.matchAll(/<([a-z][\w-]*)\b[^>]* data-tab="([^"]*)"[^>]*>/g)];
  for (const [tag, t, name] of panels) {
    if (t !== 'div') errors.push(`panel ${name} is a <${t}>; a panel is one <div data-tab>`);
    if (!options.includes(name)) errors.push(`panel ${name} is not an app-tabs option`);
  }
  for (const o of options) {
    const mine = panels.filter(p => p[2] === o).map(p => p[0]);
    if (!mine.length) errors.push(`app-tabs option ${o} has no panel`);
    else if (mine.length > 1) errors.push(`app-tabs option ${o} has ${mine.length} panels; wrap them in one <div data-tab>`);
    else if (o !== value && !/ hidden[ >]/.test(mine[0])) errors.push(`panel ${o} is not hidden by default`);
    else if (o === value && / hidden[ >]/.test(mine[0])) errors.push(`default panel ${o} is hidden`);
  }
  const toggles = [...markup.matchAll(/<app-toggle name="([^"]+)"/g)].map(m => m[1]);
  for (const m of markup.matchAll(/<([a-z][\w-]*)\b[^>]* data-if="([^"]*)"[^>]*>/g)) {
    if (m[1] !== 'div') errors.push(`data-if ${m[2]} is on a <${m[1]}>; put it on a <div>`);
    if (!toggles.includes(m[2])) errors.push(`data-if ${m[2]} names no app-toggle`);
    if (!/ hidden[ >]/.test(m[0])) errors.push(`data-if ${m[2]} is not hidden by default`);
  }

  if (/<a href="(?!https:\/\/)/i.test(html) || /href='(?!https:\/\/)/i.test(html)) errors.push('fragment has a non-https link');
  const gh = (html.match(/https:\/\/github\.com\//g) ?? []).length, gt = (html.match(/https:\/\/app\.greptile\.com\//g) ?? []).length;
  if (gh !== gt) errors.push(`fragment builds ${gh} GitHub links and ${gt} Greptile links`);
  for (const m of html.matchAll(/<a href="https:\/\/github\.com\/([^"]+)\/pull\/(\d+)">GitHub<\/a>/g)) if (!html.includes(`https://app.greptile.com/${m[1]}/pull/${m[2]}`)) errors.push(`#${m[2]} has a GitHub link and no Greptile link`);
  for (const i of [...(D.s ?? []).flatMap(s => s.i ?? []), ...(D.pr ?? []).map(p => p.i ?? p.k?.slice(3)), ...keysOf(D.x ?? []).filter(k => k.startsWith('pr:')).map(k => k.slice(3))]) if (!/^[\w.-]+\/[\w.-]+#\d+$/.test(i)) errors.push(`PR link id ${i} is not owner/repo#N`);

  const style = (html.match(/<style>[\s\S]*?<\/style>/g) ?? []).join('');
  const script = (html.match(/<script>[\s\S]*?<\/script>/g) ?? []).join('').replace(D_LITERAL, '');
  const code = style + script + [...html.matchAll(/ (?:fill|stroke|color|style)="([^"]*)"/g)].map(m => m[1]).join(';');
  if (/#[0-9a-f]{3,8}\b(?![\w-])/i.test(style) || /(?:fill|stroke|color)\s*[:=]\s*["']?#/i.test(code) || /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/i.test(code)
    || /(?:color|fill|stroke|background)[^;{}]*?[:=]\s*["']?(?:white|black|red|green|blue|gray|grey|orange|yellow|purple|pink)\b/i.test(code)) errors.push('fragment uses a raw colour; use theme variables');

  html.split('\n').forEach((l, i) => { if (l.length > LIMITS.line) errors.push(`line ${i + 1} is ${l.length} characters, over the ${LIMITS.line}-character limit; the read tool cuts it`); });
  const bytes = Buffer.byteLength(html);
  if (bytes > LIMITS.bytes) errors.push(`fragment is ${bytes} bytes, over the ${LIMITS.bytes}-byte limit`);
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [lp = 'ledger.json', bp = 'brief.json', hp = 'overview.html', rp = 'report.json'] = process.argv.slice(2);
  const ledger = JSON.parse(readFileSync(lp, 'utf8')), brief = JSON.parse(readFileSync(bp, 'utf8'));
  const report = existsSync(rp) ? JSON.parse(readFileSync(rp, 'utf8')) : null;
  const errors = [...checkBrief(ledger, brief), ...checkPage(readFileSync(hp, 'utf8'), ledger, report)];
  for (const h of report?.held ?? []) console.log(`HELD step ${h.step}: ${h.reason}`);
  if (errors.length) { for (const e of errors) console.log('FAIL ' + e); process.exit(1); }
  const html = readFileSync(hp, 'utf8');
  console.log(`PASS ${ledger.sourceKeys.length} keys, each placed once; ${Buffer.byteLength(html)} bytes; step 1 bound to ${ledger.newest_captain?.event_id}; ${report?.held?.length ?? 0} held steps; ${ledger.gaps.length} gaps`);
}
