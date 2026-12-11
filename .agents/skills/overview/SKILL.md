---
name: overview
description: Give Chun a verified overview and action order for one Captain's work, inline in chat. Use for "overview", "action order", "catch me up", "I'm back", and the daily wake of Chun's Captains. Works for any Captain; takes the Captain code and its drive folder.
---

# Overview

This procedure reads the current state of one Captain's work. It shows an action order and every stream of work, ongoing or stalled, inline. It changes only crew records and issues, in the refresh step.

## Rules

- Every overview is the `show_visual` visual. A text-only overview is a failure. If the visual cannot be shown, fix the cause and run the procedure again. Do not send a text summary in its place.
- Do not start work, run a wizard, renew a login, merge, or send a second ask card. The refresh step changes only crew records and issues, so that the read is true.
- Do not run `git fetch` in Chun's checkout. The collector calls `ops-status` on PATH. If it is not on PATH, the collector runs the dotnix script from the repo, then from `~/.capy/work/dotnix-am`.
- Use America/Los_Angeles for all times.
- Write each fact from the read. Do not write a number that the read does not show.
- Use this procedure for the daily wake. Give the full overview on a quiet day too.

## Inputs

- `CAPTAIN`: the Captain code, for example `GREP-109`.
- `DRIVE`: the Captain drive folder, for example `captain-k8s-sailor`.
- `REPOS` (optional): the work repositories. If you do not give them, the collector uses the repositories of the PRs that the Captain and crew link.
- `SKILL`: `/Users/chunyu/.capy/drive/user-chun-yu-lam/skills/overview`, the Drive mirror of dotnix main. Chun's dotnix checkout can be behind main, so do not run the scripts from it. `RUN`: `~/.capy/work/overview/<CAPTAIN>`.

## Procedure

1. **Refresh the crew and the issues.** The overview shows what the records say, so make the records true first. Read the crew with `tools.thread.list({captain: CAPTAIN})` and the open issues with `tools.issue.read({captain: CAPTAIN, status: 'open'})`. Check each one against its newest report and against live state:
   - Archive a crew thread when its work is done and nothing waits on it.
   - Rename a crew thread whose title no longer says what it does, for example a rollout percentage that changed.
   - Close an issue when its work is done. When only part is left, update the issue to say what is left, for example "Mac Mini done; MacBook Pro left".
   - Move an issue that waits on someone to Waiting, and say on whom.
   - Update `~/.capy/drive/<DRIVE>/streams.json` (see "Stream registry"). Each open issue must be in the `issues` of one stream. Add a stream for new work. Set the `state`, `where` and `next` of each stream from the newest reports.

   The Crew tab shows the newest report line of each thread as Doing, not its title. A thread with no report shows "No report yet" with its title.

2. **Collect.** Run one `execute`:

   ```js
   const SKILL = "/Users/chunyu/.capy/drive/user-chun-yu-lam/skills/overview", RUN = `/Users/chunyu/.capy/work/overview/${CAPTAIN}`;
   const body = (await tools.capy.bash({command: `cat ${SKILL}/collect.js`})).output;
   const run = new (Object.getPrototypeOf(async function () {}).constructor)("tools", "options", body);
   const snap = await run(tools, {captain: CAPTAIN, drive: DRIVE});
   await tools.capy.write({path: `${RUN}/snapshot.json`, content: JSON.stringify(snap)});
   return (await tools.capy.bash({command: `cd ${RUN} && node ${SKILL}/ledger.mjs snapshot.json ledger.json`})).output;
   ```

   The output is the digest: the newest Captain message, every open item with its lane and reason, and the gaps.

3. **Write `RUN/brief.json`.** Use the schema below. Put all judgment in this file. The scripts hold no facts about a day.

4. **Render and verify.** Run one `bash`:

   ```bash
   cd RUN && node SKILL/render.mjs ledger.json brief.json . && node SKILL/verify.mjs ledger.json brief.json overview.html
   ```

   If a check fails, correct `brief.json` and run this step again. If step 2 shows a crew thread or issue that step 1 missed, fix the record and run steps 2 to 4 again. A `HELD` line is not a failure. It means that a live gate failed, and the Do now table shows "Held, do not act yet" on that step.

5. **Read `RUN/overview.html` with the `read` tool.** The render keeps every line at 1,500 characters or fewer, and `verify.mjs` fails on a longer line, so the read returns the whole file. Do not rebuild, shorten or summarise the html. If the read shows a cut line, stop and fix `render.mjs`.

6. **Call `show_visual`.** This step is mandatory on every overview. Pass the content of `overview.html` exactly as the read returned it, as the html. Give it a title such as `GREP-109 overview, Dec 8 4:07 PM`. Do not add a title inside the html.

7. **Send the chat text.** Send the text of `RUN/chat.md` after the visual. If the newest Captain message asks Chun for a decision, send it as an ask card.

## Stream registry

Each Captain keeps one registry of its streams of work at `~/.capy/drive/<DRIVE>/streams.json`. The registry, not the brief, decides which streams the overview shows. The overview shows every stream in the registry.

```json
{
  "updated": "<ISO time>",
  "streams": [
    {"id": "release-path-drift", "name": "Prod release path drift", "issues": ["GRE-19"],
     "state": "parked", "where": "Where the work is now.", "next": "What comes next.", "owner": "GREP-123 / Chun",
     "omit": {"reason": "Why it is left out.", "approved": "<Chun's exact words>"}}
  ]
}
```

- `id`: a short, unique name. The brief uses it.
- `issues`: the issue codes of the stream. A sub-issue belongs to the stream of its parent issue.
- `state`: one of `ongoing`, `waiting-on-<who>` (for example `waiting-on-chun`), `stalled`, `parked`, `handed-off` or `done`.
- `owner`: free text. A crew thread code in it counts for the activity of the stream.
- **Caps.** `name` 32 characters, `owner` 16, `where` 90, `next` 60. The name is a row title, not a sentence: "Sandbox node bin-packing", not "Sandbox node scale-in / bin-packing (40 nodes vs ~20 needed)". `verify.mjs` fails on a longer field and names the stream, the field and the limit. Shorten the field; do not move the words to another field.
- `omit` (optional): use it only when Chun said to leave the stream out. `approved` holds his exact words.

The scripts apply these rules:

- **Last activity.** The newest update of the stream's issues and sub-issues, and of the crew threads that those issues link or that `owner` names. The Captain thread does not count. A comment, move or rename by the Captain on an issue does not count, so a refresh does not make a stream look active. The event that created the issue counts. A stream with no issue and no crew thread has an unknown age.
- **Stalled.** A stream that is not `parked`, `handed-off` or `done` and has no activity for 24 h shows as stalled, with its registry state in brackets.
- **Checks.** The render and `verify.mjs` fail when there is no registry, when an open issue is in no stream, when a stream is missing from the page, or when a stream has `omit` without `approved`. Each error names the stream or the issue. When you get one of these errors, do not remove the stream. Ask Chun if he wants to leave it out. If he says yes, put his words in `omit.approved`.

## brief.json

```json
{
  "captain": "CAPTAIN",
  "verdict": "One line, 60 characters or fewer.",
  "steps": [
    {"when": "Now", "where": "GitHub", "action": "Merge {pr:123}.", "why": "One or two lines.",
     "keys": ["pr:owner/repo#123"], "merge": true, "head": "first 10 of the head SHA",
     "source": {"event_id": "<newest Captain event id>", "quote": "<exact words from that event>"},
     "cites": [{"pr": "owner/repo#123", "line": "<exact line from the PR body>"}],
     "what": "What the step does, with no merge words. The Do cell shows it when the render holds the step."}
  ],
  "hold": {"<key>": "Why this open item has no step."},
  "notes": {"<key>": "A better reason for an item in the PRs or Audit tab."},
  "streams": {"<stream id>": {"line": "Short status.", "stages": ["A", "B", "C"], "at": 1}},
  "next": ["What comes next with no action from Chun. Three lines or fewer."],
  "deliveries": {"delivery:<CODE>:<artifact>": {"title": "Title", "summary": "One line.", "primary": true}}
}
```

Write the brief with these rules:

- **Step 1 answers the newest Captain message.** Copy `source.event_id` from the digest. Copy `quote` word for word from that message. Put each PR body line that step 1 relies on in `cites`, word for word. Do not name a PR in the step 1 `why` unless it is in a cited line or in the digest.
- **Order.** Put the steps that Chun can do now first. Put conditional steps after them. Each step has a real condition, a place, one action and a reason. The reason answers "do we need this?"
- **Every open item has one home.** Each item in the `action` lane goes in the `keys` of a step or in `hold`. The render stops if an item has no home.
- **Merge steps.** Set `merge: true`, give one PR key and the head from the digest. The render holds the step if CI is red, the head changed, or a gate is unknown. Give `what` so that a held step still says what it is. A held step shows its what, its hold reason and its why.
- **Wizards.** Put the wizard key in the step. The render prints the Mac name, the stage and the full path. Do not type a path.
- **Streams.** `streams` is optional and is keyed by registry stream id. A `line` (90 characters or fewer) replaces the registry `where` for that stream. `stages` (2 to 6 names, 12 characters each or fewer) and `at` replace the default Started, <lane>, Done track of that stream's row. The brief cannot remove a stream from the page.
- **Next.** The `next` lines show under the Streams board as "Runs without you".
- **Deliveries.** Mark a crew handoff `primary` when a crew thread sent it to Chun directly and it needs his attention. Primary handoffs come first in the Crew tab's handoff list, with the summary.
- **Links.** Write `{pr:N}` or `{pr:owner/repo#N}` for a PR, and `{t:ISO}` for a time. The render adds the GitHub and Greptile links.

## The visual

`overview.html` is a `show_visual` fragment of about 10 to 20 KB. The render fails above 40 KB. It follows the show-visual contract: only `app-*` components for controls and data, theme colour variables only, and no title, padding, cards or borders.

- `<app-tabs name="view">`: Do now, Streams, PRs, Crew and Audit. Do now is the default.
- A row of `<app-stat>` tiles above every tab: Your steps, Merge-ready, Crew running, and Read gaps when the read has a gap.
- **Do now:** the verdict line, the action order table (#, Do, Where), and a step picker. The panel under the picker shows the why, the gate line, the GitHub and Greptile links, and for a wizard the Mac and the full path. A held step shows its hold reason and no merge words.
- **Streams:** one row per stream, grouped by lane in this order: Needs you (`waiting-on-chun`, also when it stalls), Stalled, Waiting on others, Moving (`ongoing`), Parked. Each row shows the name in bold, the owner and idle age (red when stalled), a track line, a Next line and the where line. The track shows the brief's `stages` filled to `at`. A stream with no brief stages gets Started, <lane>, Done. Handed off and Done fold behind a toggle as one-line rows. The tab holds no table and no picker: `verify.mjs` fails on an `app-table` in the Streams tab and on a stream that is not handed off or done without a track, and `preview.mjs` fails when a stream row draws no track line. A stream omitted with Chun's approval shows in Audit with his words.
- **PRs:** the effort PRs (4 rows at most), a link list, and an Other repos toggle for open PRs outside the effort.
- **Crew:** the live crew threads (Thread, State, Doing from the newest report) and the open issues come first. A Show handoffs toggle, off by default, shows the crew handoffs, and inside it a Show acknowledged toggle adds the seen ones.
- **Audit:** the held and dropped items with reasons, the closed items as counts, the coverage line and the read sources.

Each tab is one `<div data-tab="…">` with its components inside, and an inactive tab's div has `hidden`. A table that a toggle shows sits in a nested `<div data-if="<toggle name>" hidden>`. The stats row is outside every tab. An `app-*` element carries only the attributes that show-visual documents for it, plus id, class, style, slot, hidden and title. The host rejects any other attribute, so never put `data-tab` or `data-if` on a component.

The stats, the verdict and the Do now table are in the markup, so the default tab needs no script. The other tabs are built by one inline script from one data literal, `const D={...}`. The render breaks `D`, the JSON attributes and long paragraphs between values, so no line is over 1,500 characters. Each item in `D` carries its ledger key in `k`. Done and closed items are one prefix tree of keys in `D.done`, shown as one count line in Audit. A `g` on an object is a prefix for the keys of that object and of the objects inside it, so a shared folder or repository is written once. `verify.mjs` reads the keys from `D` and checks that each ledger key is placed exactly once.

## Acknowledgments

When Chun says "seen", the Captain adds the delivery keys to `~/.capy/drive/<DRIVE>/overviews/acks.json` as `{"keys": ["delivery:..."]}`. A missing file means that Chun saw nothing yet. It is not a gap.

## Tests

Run `node SKILL/tests/mutations.mjs`. To test the live run, give the snapshot and brief: `node SKILL/tests/mutations.mjs RUN/snapshot.json RUN/brief.json`.

The tests cover the step-1 checks, the held merge steps, the read gaps, and the page checks in `verify.mjs`: each key placed once, only allowed tags, only documented attributes on each `app-*` element, one hidden `<div>` panel for each tab, no raw `table`, `button`, `input` or `select`, https links with a Greptile link for each GitHub link, no raw colours, existing paths, the 40 KB limit, and the 1,500-character line limit. They also check the stream registry: a brief that leaves out the parked GRE-19 stream still shows it, a page without it fails, an issue in no stream fails, an omission without Chun's words fails, and an idle stream shows as stalled. They check the Streams tab: a name, owner, where, next, brief line or stage over its cap fails with the field and the limit; a Streams tab with a table or table row text fails; and every stream that is not handed off or done has a track line. They also check that a large crew renders under the line limit, that Doing comes from the newest report, and that the Crew tab puts threads and issues before the handoff toggle.

To see the visual outside the chat, run `node SKILL/preview.mjs RUN/overview.html RUN/shots`. It writes `preview.html` with a stand-in for the `show_visual` frame and components, screenshots every tab at 430 and 760 px in light and dark, and fails on horizontal overflow at 320, 430 and 760 px. It also fails when a stream row on the Streams tab draws no track line, and it screenshots the Streams tab at 320 px too. The stand-in is close to the frame, but it is not the frame.
