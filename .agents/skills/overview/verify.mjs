// Checks for brief.json against the ledger, and for the rendered page.
// Usage: node verify.mjs ledger.json brief.json overview.html   (exit 1 on any failure)
import {readFileSync, existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const LIMITS = {verdict: 60, action: 120, why: 130, briefStreams: 3, briefNext: 3, briefDeliveries: 3};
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
  (brief.streams ?? []).forEach((s, i) => {
    if (!s.name || !Array.isArray(s.stages) || s.stages.length < 2 || !Number.isInteger(s.at) || s.at < 0 || s.at > s.stages.length) errors.push(`stream ${i + 1} needs name, 2+ stages and an integer at`);
  });
  return errors;
}

export function checkPage(html, ledger, report) {
  const errors = [];
  const dec = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  const seen = [...html.matchAll(/ data-key="([^"]+)"/g)].map(m => dec(m[1]));
  const want = new Set(ledger.sourceKeys);
  const counts = seen.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map());
  for (const k of want) if (!counts.has(k)) errors.push(`page omits ${k}`);
  for (const [k, n] of counts) { if (!want.has(k)) errors.push(`page shows unknown key ${k}`); else if (n > 1) errors.push(`page shows ${k} ${n} times`); }
  const byKey = new Map(ledger.rows.map(r => [r.key, r]));
  for (const m of html.matchAll(/<li class="step" data-key="([^"]+)" data-merge="yes"/g)) {
    const r = byKey.get(dec(m[1]).split(' ').find(k => k.startsWith('pr:')));
    if (!r || report?.held?.some(h => h.keys.includes(r.key))) errors.push(`page advises merge for held ${r?.key}`);
  }
  for (const m of html.matchAll(/<pre class="path">([^<]+)<\/pre>/g)) if (process.env.OVERVIEW_SKIP_PATHS !== '1' && !existsSync(dec(m[1]))) errors.push(`path block does not exist on this Mac: ${dec(m[1])}`);
  if (/<(?:button|input|select|textarea|table|iframe|img|link)\b/i.test(html)) errors.push('fragment uses a forbidden element');
  if (/<a href="(?!https:\/\/)/i.test(html)) errors.push('fragment has a non-https link');
  if (/#[0-9a-f]{6}\b|(?:rgb|hsl|oklch)\(/i.test(html.split('</style>')[0])) errors.push('fragment CSS uses a raw colour; use theme variables');
  for (const m of html.matchAll(/<a href="https:\/\/github\.com\/([^"]+)\/pull\/(\d+)">GitHub<\/a>/g)) if (!html.includes(`https://app.greptile.com/${m[1]}/pull/${m[2]}`)) errors.push(`#${m[2]} has a GitHub link and no Greptile link`);
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [lp = 'ledger.json', bp = 'brief.json', hp = 'overview.html', rp = 'report.json'] = process.argv.slice(2);
  const ledger = JSON.parse(readFileSync(lp, 'utf8')), brief = JSON.parse(readFileSync(bp, 'utf8'));
  const report = existsSync(rp) ? JSON.parse(readFileSync(rp, 'utf8')) : null;
  const errors = [...checkBrief(ledger, brief), ...checkPage(readFileSync(hp, 'utf8'), ledger, report)];
  for (const h of report?.held ?? []) console.log(`HELD step ${h.step}: ${h.reason}`);
  if (errors.length) { for (const e of errors) console.log('FAIL ' + e); process.exit(1); }
  console.log(`PASS ${ledger.sourceKeys.length} keys, each shown once; step 1 bound to ${ledger.newest_captain?.event_id}; ${report?.held?.length ?? 0} held steps; ${ledger.gaps.length} gaps`);
}
