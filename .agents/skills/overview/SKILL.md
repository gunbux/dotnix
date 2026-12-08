---
name: overview
description: Give Chun a verified overview and action order for one Captain's work, inline in chat. Use for "overview", "action order", "catch me up", "I'm back", and the daily wake of Chun's Captains. Works for any Captain; takes the Captain code and its drive folder.
---

# Overview

This procedure reads the current state of one Captain's work. It shows an action order and the stream progress inline. It is read-only.

## Rules

- Do not start work, run a wizard, renew a login, merge, or send a second ask card.
- Do not run `git fetch` in Chun's checkout. The collector calls `ops-status` on PATH. If it is not on PATH, the collector runs the dotnix script from the repo, then from `~/.capy/work/dotnix-am`.
- Use America/Los_Angeles for all times.
- Write each fact from the read. Do not write a number that the read does not show.
- Use this procedure for the daily wake. Give the full overview on a quiet day too.

## Inputs

- `CAPTAIN`: the Captain code, for example `GREP-109`.
- `DRIVE`: the Captain drive folder, for example `captain-k8s-sailor`.
- `REPOS` (optional): the work repositories. If you do not give them, the collector uses the repositories of the PRs that the Captain and crew link.
- `SKILL`: the folder of this file. `RUN`: `~/.capy/work/overview/<CAPTAIN>`.

## Procedure (6 tool calls)

1. **Collect.** Run one `execute`:

   ```js
   const SKILL = "/Users/chunyu/repo/dotnix/.agents/skills/overview", RUN = `/Users/chunyu/.capy/work/overview/${CAPTAIN}`;
   const body = (await tools.capy.bash({command: `cat ${SKILL}/collect.js`})).output;
   const run = new (Object.getPrototypeOf(async function () {}).constructor)("tools", "options", body);
   const snap = await run(tools, {captain: CAPTAIN, drive: DRIVE});
   await tools.capy.write({path: `${RUN}/snapshot.json`, content: JSON.stringify(snap)});
   return (await tools.capy.bash({command: `cd ${RUN} && node ${SKILL}/ledger.mjs snapshot.json ledger.json`})).output;
   ```

   The output is the digest: the newest Captain message, every open item with its lane and reason, and the gaps.

2. **Write `RUN/brief.json`.** Use the schema below. Put all judgment in this file. The scripts hold no facts about a day.

3. **Render and verify.** Run one `bash`:

   ```bash
   cd RUN && node SKILL/render.mjs ledger.json brief.json . && node SKILL/verify.mjs ledger.json brief.json overview.html
   ```

   If a check fails, correct `brief.json` and run this step again. A `HELD` line is not a failure. It means that a live gate failed, and the page shows "Hold" on that step.

4. **Read `RUN/overview.html`.**

5. **Call `show_visual`** with the full text of `overview.html`.

6. **Send the chat text.** Send the text of `RUN/chat.md`. If step 1 asks Chun for a decision, send it as an ask card.

## brief.json

```json
{
  "captain": "CAPTAIN",
  "verdict": "One line, 60 characters or fewer.",
  "steps": [
    {"when": "Now", "where": "GitHub", "action": "Merge {pr:123}.", "why": "One or two lines.",
     "keys": ["pr:owner/repo#123"], "merge": true, "head": "first 10 of the head SHA",
     "source": {"event_id": "<newest Captain event id>", "quote": "<exact words from that event>"},
     "cites": [{"pr": "owner/repo#123", "line": "<exact line from the PR body>"}]}
  ],
  "hold": {"<key>": "Why this open item has no step."},
  "notes": {"<key>": "A better reason for an item in Queue or Audit."},
  "streams": [{"name": "Stream", "line": "Short status.", "stages": ["A", "B", "C"], "at": 1}],
  "next": ["What comes next with no action from Chun. Three lines or fewer."],
  "deliveries": {"delivery:<CODE>:<artifact>": {"title": "Title", "summary": "One line.", "primary": true}}
}
```

Write the brief with these rules:

- **Step 1 answers the newest Captain message.** Copy `source.event_id` from the digest. Copy `quote` word for word from that message. Put each PR body line that step 1 relies on in `cites`, word for word. Do not name a PR in the step 1 `why` unless it is in a cited line or in the digest.
- **Order.** Put the steps that Chun can do now first. Put conditional steps after them. Each step has a real condition, a place, one action and a reason. The reason answers "do we need this?"
- **Every open item has one home.** Each item in the `action` lane goes in the `keys` of a step or in `hold`. The render stops if an item has no home.
- **Merge steps.** Set `merge: true`, give one PR key and the head from the digest. The render holds the step if CI is red, the head changed, or a gate is unknown.
- **Wizards.** Put the wizard key in the step. The render prints the Mac name, the stage and the full path. Do not type a path.
- **Streams.** Give the streams that changed or that have a step. The Briefing tab shows 3. The Queue tab shows the others.
- **Deliveries.** Mark a crew handoff `primary` when a crew thread sent it to Chun directly and it needs his attention. The Briefing tab shows 3.
- **Links.** Write `{pr:N}` or `{pr:owner/repo#N}` for a PR, and `{t:ISO}` for a time. The render adds the GitHub and Greptile links.

## Acknowledgments

When Chun says "seen", the Captain adds the delivery keys to `~/.capy/drive/<DRIVE>/overviews/acks.json` as `{"keys": ["delivery:..."]}`. A missing file means that Chun saw nothing yet. It is not a gap.

## Tests

Run `node SKILL/tests/mutations.mjs`. To test the live run, give the snapshot and brief: `node SKILL/tests/mutations.mjs RUN/snapshot.json RUN/brief.json`.
