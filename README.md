# Debrief

A local, visual flight recorder for Claude Code sessions.

> [!WARNING]
> **Debrief is under active development.** It works on real sessions today, but the
> UI, the CLI and the API can still change without notice. Expect rough edges, and
> please open an issue if a transcript renders wrong.

Claude Code writes everything it does to a JSONL transcript: every file read, every
edit, every shell command, every retry. It is complete and almost unreadable. Debrief
turns one of those transcripts into a page you can understand in under a minute:
what the goal was, what changed, what failed, and where to look.

![Debrief Story view: a session split into three chapters, the last one still open with a failed typecheck and a question waiting on you](docs/screenshots/story-dark.png)

## Screenshots

The screenshots use a made-up demo session, not a real transcript.

| Story (light theme) | Chat |
| --- | --- |
| ![Story view in the light theme](docs/screenshots/story-light.png) | ![Chat view: your prompts and the agent's outcome for each turn](docs/screenshots/chat-dark.png) |
| **Story** — one chapter per prompt. Failures and open questions stay visible. | **Chat** — the session as a conversation, with what changed under each reply. |

| Map |
| --- |
| ![Map view: a treemap of the files the session changed, sized by how much work landed there](docs/screenshots/map-dark.png) |
| **Map** — which files and folders carry the change, and in which turn. |

## Why

- **Deciding whether to trust a long unattended run.** You kick off a session and come
  back to hundreds of events. The verdict line — "3 problems still open, changed 14
  files, tests none run" — answers "is this safe to merge?" before you've read a single
  diff.
- **Finding where a run went wrong.** A chapter opens itself only if it failed or is
  waiting on you, so a bad session takes you straight to the turn that broke instead of
  making you replay the whole transcript.
- **Handing agent work to a human reviewer.** The file heatmap and the per-chapter
  outcome ("+212/−47, 34 tests passing") give a teammate — or you, next week — a reviewable
  summary instead of a raw diff with no narrative behind it.
- **Catching a session that looks done but skipped verification.** "Tests none run" is
  called out explicitly, because a completed-looking run that never actually ran the
  suite is one of the most common ways an agentic session goes wrong unnoticed.
- **Auditing sessions that touched sensitive code.** Nothing is written to disk and
  nothing leaves the machine, so it's safe to point at transcripts you wouldn't want to
  paste into a browser tool — reviewing what shell commands ran and what they read vs.
  changed stays local.
- **Building a feel for your own agent workflows.** Since chapters cut on your own
  prompts, browsing a week of sessions surfaces patterns — which kinds of asks reliably
  spin up long investigations versus a quick single-turn edit.

It works on one session's transcript at a time, however long or noisy — it does not
(yet) aggregate across parallel agents or many sessions at once; see
[Status and roadmap](#status-and-roadmap).

## Quick start

Requires Node 18+ (a `.nvmrc` pins 22).

```bash
npm install
npm run build
npm start          # serves the UI and opens it
```

For development with hot reload:

```bash
npm run dev        # API on :4319, UI on :4320
```

## Views and levels of detail

A session opens in one of four views, picked from the tabs at the top right:

| View     | Best for                                                        |
| -------- | --------------------------------------------------------------- |
| Story    | Reading the run turn by turn. The default.                      |
| Chat     | Seeing the run as a conversation: your prompts, the agent's results |
| Map      | Finding which files and folders carry the change                |
| Advanced | Experimental views across sessions. Expect these to change.     |

Inside Story, the page is built so that reading stops as soon as your question is answered.

| Level        | What it shows                                              | Default |
| ------------ | ---------------------------------------------------------- | ------- |
| Verdict      | Goal, one sentence on whether it is safe to keep, three numbers, risk | always  |
| Session strip| The whole run drawn to scale, marked where it broke        | always  |
| Chapters     | One row per turn: what you asked, what came of it          | collapsed |
| Activities   | What the agent did inside a turn                           | on click |
| Events       | Individual calls, diffs, raw output                        | on click |

A chapter opens itself only when it failed or is waiting on you — disclosure by
exception. One real session renders as 161 events, 58 activities, **7 chapters**.

Three controls change how much you see: a detail level (summary / detail /
everything), a "problems only" toggle, and expand-all.

## Theme and colour

Three themes — light, dark and `command` (a high-contrast dark variant) — cycled from
the button in the sidebar footer. The app follows
your OS setting until you pick one yourself, after which your choice is remembered and
wins over the system. An inline script in `index.html` applies the theme before first
paint, so reloading never flashes the wrong colours.

Components never name a colour. The chrome is described semantically — `bg-canvas`,
`bg-panel`, `border-line`, `text-ink-mid` — as Tailwind theme tokens in
`apps/web/src/index.css`, and a theme is one override block rather than a `dark:`
prefix on every class in the app.

Beyond the greys there is a budget of exactly three accents, defined in `kinds.tsx`:
rose for something that broke, amber for something waiting on you, emerald for
something that changed in your repository. Categories are carried by icon shape
instead, because colour only pops out while it is rare — an earlier version tinted all
eight activity kinds and the effect was that nothing stood out at all.

## CLI

```bash
debrief start [--port <n>] [--no-open]   # serve the timeline UI
debrief list                             # every session found, newest first
debrief tail [<session-id>]              # stream normalized events to stdout
```

`npm start`, `npm run list` and `node packages/server/dist/cli.js tail` work without
installing the binary globally.

Sessions are discovered in `~/.claude/projects` (override with `CLAUDE_CONFIG_DIR`).
Nothing is written to disk and nothing leaves the machine — transcripts are only read.

## How it works

```
~/.claude/projects/**.jsonl
        │
        │  tail from the last byte offset, 500 ms stat poll
        ▼
   SessionParser          raw records → typed AgentEvents
        │
        ▼
   aggregate()            events → activities (the noise reduction)
        │
        ▼
   buildTurns()           activities → chapters, one per request
        │
        ├── buildHeatmap()   which files carry the change
        ├── buildIssues()    what failed, and whether it was fixed
        ├── buildSummary()   goal, counts, risk, progress
        └── salience.ts      what is worth showing when space runs out
        │
        ▼
   HTTP + WebSocket → React
```

### Packages

| Package                 | What lives there                                                    |
| ----------------------- | ------------------------------------------------------------------- |
| `packages/core`         | Parsing, aggregation, heatmap, summary. Pure, no I/O, fully tested.  |
| `packages/server`       | Session discovery, live tailing, HTTP + WebSocket API, CLI.          |
| `apps/web`              | React + Tailwind + Zustand interface.                                |

`core` has no dependencies and no knowledge of Claude beyond its adapter: the event
vocabulary is `AgentEvent`, not `ClaudeEvent`, so adding Codex or Aider later means
writing one parser, not a second product.

## The decisions that make it readable

Most of the work is deciding what *not* to show. The interesting parts:

**The turn is the unit, not the tool call.** Activities alone are still a flat list —
one real session collapses 161 events into 58 of them, which is a shorter inbox rather
than a story. The only boundary in a transcript where intent actually changes is the
user's own prompt, so chapters cut there, and the same session becomes seven of them.
Each chapter carries a rules-based outcome ("Changed 5 files (+212/−47), 34 tests
passing") ordered by what would stop a reviewer: anything still open, then anything
that changed, then work that left no trace.

**Nothing that failed is ever folded away.** Long runs are shortened by keeping the
most interesting few events and collapsing the rest behind "12 more" (`salience.ts`
scores them, and errors, questions and pending calls sit above the fold-away
threshold). Shortening a list can never hide the reason you opened it, and the events
that survive stay in chronological order — sorting them by score would destroy the
sequence they exist to show.

**Narration doesn't break a run.** Claude thinks out loud before nearly every tool
call, so a transcript reads read/think/read/think. Grouping consecutive events of the
same kind therefore finds no runs at all — one real session went from 228 events to
178 "activities", which is not a summary of anything. Thinking is held aside and
attached to the action it introduces, which is both what a reader expects and what
makes the bursts visible.

**Reading and searching are one phase.** Agents investigate by ping-ponging between
`Read`, `Grep` and `ls`. Keeping those apart produced a dozen one-line rows that all
meant "it was looking around", so they collapse into a single investigation activity
titled after whatever dominated it.

**Most shell commands aren't actions.** `ls`, `cat`, `git diff` and `echo` separators
are the agent looking, not doing; they are classified as reading, while `git commit`,
`mkdir` and redirects into files stay commands. `2>/dev/null` is not a mutation.

**Failed probes are not issues.** `ls` on a path that turns out not to exist, or a
`grep` with no matches, returns a non-zero exit. Counting those as failures fills the
issue list with noise and paints the timeline red. Exploration failures are shown in
the drill-down but never rolled up. A tool call the user declined is a decision, not
a failure, either.

**Test results are found wherever they land.** Long suites get pushed to the
background, so the command that started them returns "moved to the background" and the
real summary appears minutes later when the agent reads the task's log. Any tool output
containing a recognisable summary — jest, vitest, pytest (both formats), go, cargo,
rspec, mocha, dotnet — is parsed and re-labelled as a test result.

Two tuning choices that are not obvious:

- The grouping window is **120 s**, not 30 s. A model streaming a long reasoning block
  routinely leaves a minute between two halves of what is plainly one burst of reading,
  and 30 s put identical rows next to each other. It is configurable per call.
- File importance is `edits × 3 + reads + command mentions`. Edits dominate because a
  rewritten file matters more than a skimmed one, and with no import graph yet,
  "named in a shell command" stands in for a dependency count.

## Live mode

The session file is tailed from its last byte offset and pushed over a WebSocket, so a
running session updates in place — progress moves, new activities appear, the status
pill pulses. Polling `stat` every 500 ms is used instead of `fs.watch`, which is
unreliable for appends across platforms, and it only runs while someone is watching.

## API

| Endpoint                | Returns                                        |
| ----------------------- | ---------------------------------------------- |
| `GET /api/sessions`     | `SessionMeta[]`, newest first                  |
| `GET /api/sessions/:id` | Full `SessionView`                             |
| `GET /api/health`       | `{ ok: true }`                                 |
| `WS /ws`                | `{ type: 'watch-sessions' \| 'watch-session' }` |

## Tests

```bash
npm test
```

67 tests over the parser, the command classifier, every test-output dialect, the
aggregation rules, chapter segmentation, salience scoring and the summary heuristics.
One of them is the headline number: a session whose activity list runs past ten rows
must still produce fewer than ten chapters. The fixtures are shaped exactly like the
records Claude Code writes, including the awkward ones: slash-command wrappers, skill
preambles injected as user messages, background task notifications, declined tool
calls, and results that arrive several lines after their call.

## Status and roadmap

Debrief is under active development. Not in this version yet: replay with a scrubber,
adapters for other agents (Codex, Aider), aggregation across many sessions, and
LLM-written summaries. The summary is
rules-based on purpose — it is instant, free, and never invents a fact that isn't in the
transcript.
