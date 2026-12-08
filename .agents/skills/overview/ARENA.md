# Overview skill: final build

The shipped skill is `final/overview/`. Copy it to dotnix as `.agents/skills/overview/`. Live output from GREP-109 at 3:24 PM PST on Dec 8 is in `final/` (`overview.html`, `chat.md`, `preview.png`, `preview-wide.png`). The run files are in `final/live/`.

## Base

The base is **X** (`r2-A`), which scored 58 against Y's 54. From X the build keeps the collector's read pattern: one Mac read, a batched GraphQL gate read, full crew paging, and attachment and drive-ref delivery detection. It also keeps X's ready rule (CLEAN, approved, CI green, 0 threads, every Greptile score 5/5 naming the current head), the ledger that places each item once or throws, `data-key` placement in the render, X's phone layout, and X's sandbox contract checks.

## Pipeline

`collect.js` (Capy tools, read-only) → `snapshot.json` → `ledger.mjs` (facts only: lanes and reasons; throws on a double placement) → `brief.json` (all judgment, written by the agent on each run) → `render.mjs` (runs `verify.mjs` checks before and after rendering) → `overview.html`, `chat.md`, `report.json`. `preview.mjs` takes optional screenshots.

## Grafts and fixes

| # | Change | Source |
|---|---|---|
| 1 | All judgment is in `brief.json`: steps, whys, holds, notes, streams, next, delivery titles. The scripts hold no PR numbers, dates, step text, rail text, wizard names, report paths or Tailscale names. Tailscale peers are now "your own macOS peers" (`Self.UserID`). The work repos come from the PRs that the Captain and crew link, and `REPOS` overrides them. | Fable's blocker for X; Y's `brief.json` |
| 2 | Merge steps are keyed on the PR key plus the live gates. `merge: true` with a failing gate (red CI, a new head whose scores don't name it, a missing gate read) or a head that differs from `brief.head` is **held in place**. The page shows "Hold, do not act yet" with the reason, drops it from the merge count, adds a Partial read banner, and `verify.mjs` fails if the page still marks it as a merge. A description edit only affects the step that cites the line (check 3). The other steps in the sequence still render. | Astra's point; X's stale-head rule |
| 3 | Step-1 binding uses the contract the parent set: `source {event_id, quote}` and `cites [{pr, line}]`. `verify.mjs` checks 1 to 4 fail the render with named messages. `collect.js` records `newest_captain {event_id, at, text}` and the live body of every PR in the census, plus each PR that the newest Captain message names. | Y's anchor idea, graft per judge A; parent's contract |
| 3 | Optional `streams` rails, capped at 3 on Briefing. Extra streams go to Queue as text. | Y |
| 3 | A "Partial read: N gaps (sources)" banner appears whenever a source gap or held step exists. A missing `~/.capy/drive/<DRIVE>/overviews/acks.json` is an empty list, not a gap. A broken file is a gap. Acks accept `"key"` or `{"key", "at"}`. An ack older than a newer delivery does not close it. | Y, with the parent's change |
| 4 | Phone density: one-line verdict (code limit 60 chars), whys of 130 chars or fewer, gate facts on one mono line (`7c155e18eb · 5/5/5 × 2 · CI green · 0 threads`, or the short problems). Briefing at 430 px: **1,379 px = 1.48 screens**. | X, per Y graft list |
| 5 | `ops-status` from PATH, then `/Users/chunyu/repo/dotnix/config/ops-status/ops-status.sh`, then `~/.capy/work/dotnix-am/...`. The search-cap check reads `--limit` from whichever ran. There is no `git fetch` anywhere. Today it ran from `dotnix-am`, because the repo checkout has no `config/ops-status/` yet. | Parent |
| 6 | `options.captain` and `options.drive` are required inputs. No Captain code, drive or machine ID is in a script. | Parent; judge A on Y's hard-coded machine ID |
| 7 | All times are `America/Los_Angeles`. Every PR link renders as `#N (GitHub, Greptile)`, and `verify.mjs` fails a GitHub link that has no Greptile link. A wizard key in a step renders the Mac name, the stage and the full absolute path in its own `user-select:all` block. `verify.mjs` fails if a path block does not exist on the Mac. | Parent; X's wizard block |
| 8 | SKILL.md is a 6-call procedure in ASD-STE100 style: one collect `execute`, write the brief, render plus verify, read the HTML, `show_visual`, chat. | Parent |
| + | Every `action`-lane item (ready PR, review request, failed login, open ask, "Needs you" issue) must sit in a step or in `hold` with a reason, or the render stops. This fixes judge F's "asks never reach the action order". | Y's fail-closed rule, applied to X's lanes |
| + | `chat.md` is generated from the same brief, so chat and page cannot disagree. | New |

## Rejected

- **X's `policy.json` and per-day literals** (cutover PR, `decisionLine`, delta PRs, rails text, the incident path, GREP-123 sweep regexes, the MBP DNS name). All moved to the brief or made general.
- **X's `prior` snapshot cache.** It needs a 275 KB snapshot carried between runs. A cold collect takes 33 to 45 s (about 43 reads), which is acceptable.
- **X's base64 chunk writes.** The snapshot goes through one `tools.capy.write` (275 KB).
- **Y's per-PR `pr.getOverview`/`pr.getChecks` plus the `gh` loop**, Y's 24 h Captain window, implicit filename acks through thread search, host inference from `/Users/chun`, and the hard-coded machine ID.
- **Y's `git fetch` fallback** (judge A: it writes to Chun's checkout).
- **Downgrading a stale step 1.** The parent's contract makes checks 1 to 4 hard failures. Gate failures on merge or wizard steps are held in place instead, because the gates can change between writing the brief and rendering.
- **"Merge now: yes (N)".** The count includes conditional merges, so the label is now "Merge-ready: N PRs".

## Verify results

- **Live procedure, GREP-109.** Collect: 33.1 s, 43 reads (7 GitHub GraphQL, 30 crew transcripts), 0 gaps, 94 PRs in the census, 17 crew threads. Render: 180 keys, each shown once, 5 steps, 3 merge-ready, 0 held, 0 gaps. `verify.mjs`: PASS (`live/verify-output.txt`).
- **Fail-closed on live drift.** The Captain posted twice during the build. The re-run with the old brief stopped on `check 1: step 1 answers an older Captain message` and on `unplaced action item #22374` (its gates had just passed). See `live/stale-brief-run.txt`. I rewrote the brief and it passed.
- **Mutation tests** (`live/mutations-output.txt`, 59 PASS, 0 FAIL):
  - Synthetic fixture: 21/21. Step-1 checks 1, 2, 3 and 4 (including "why says #91, body line cites #90"), whitespace-normalized match, red CI, new head, missing PR page, head ≠ brief head, capped list, failed crew read, failed Mac read, acks (missing, seen, older, broken), edited description (the old step fails check 3; with step 1 rewritten, the PR's merge and wizard steps still render), unplaced action item, wizard pin, 3-rail cap, dropped key.
  - Live snapshot and brief: 16 pass, 2 skipped. The live step 1 cites no PR line, so check 3 and the edited-description case are skipped there.
  - Live replay of the 2:16 PM state (`live/make-1416-case.mjs`: X's captured Captain event and the real Dec 5 body of #22117 from GitHub's edit history): 19 pass, 1 skipped (no wizard step). `live/case-20345.mjs` shows that a why saying **#20345** while the cited line says **#20750** fails on check 4, and that a cited line "#20345" fails check 3.
- **No day facts in scripts.** `grep -Eif live/grep-patterns.txt` ran over every `.js`/`.mjs` file in the skill with 161 patterns: the 22 work-repo PR numbers in the live census plus 20750 and 20345, 27 issue, thread and event IDs, 94 live head SHAs, and day words such as `2026-12`, `Dec 8`, `GREP-`, `sailor`, `greptilia`, `cutover`, `T-Rex`, `PostHog`, `helmfile`. Result: exit 1, no match (`live/grep-proof.txt`). The test fixture uses `acme/widgets` and invented numbers.
- **Screens** (`preview.mjs`, headless Chromium with a `window.visual` shim): 320, 430, 760 and 1200 px, light and dark, all 3 tabs, no horizontal overflow. Briefing heights: 2.39, 1.48, 1.14 and 1.02 screens.

## Not verified

- I could not call `show_visual` from this subagent. The PNGs come from the standalone preview with a shim, not from the inline host.
- `tools.capy.write` to an absolute `~/.capy/work` path worked here. A Captain thread on another machine needs `options.machine` and the same write.
- Collector timing comes from 4 cold runs (33 to 45 s). I did not measure a warm run.
