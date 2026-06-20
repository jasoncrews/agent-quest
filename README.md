# ▲ Agent Quest — a NES-Zelda visualizer for Claude Code

Watch your Claude Code agents adventure together. Each orchestration session is
rendered as a *Legend of Zelda*–style overworld:

- **Link** is the orchestrator (the main session).
- **NPCs / enemies** are subagents — each agent type gets its own sprite, color,
  and name tag. They walk out of the cave to a post, work (bobbing + a sparkle),
  and poof with a ✓ (success) or ✗ (failure) when they finish.
- **The old man in the cave** appears when a **skill** is invoked — *"TAKE THIS!"*
  — and hands you the Triforce (the skill becomes your **B** item).
- **Items** = tool use: a sword for edits, a bomb for shell commands, a lantern
  for searches, a scroll for web, a wand for MCP calls.
- **HUD**: rupees = output tokens, keys = agents spawned, triforces = skills used,
  hearts = the session's remaining context budget — a full row is an empty window,
  and the LIFE bar drains toward zero as tokens fill the context (it refills when
  the session compacts, and pulses when the budget runs low). The window size is
  auto-detected (200K, or 1M for big sessions). The "map" panel shows the current
  quest (auto-detected PBI #) + session title.
- 8-bit sound effects (off until you click 🔇 → 🔊).

It reads your local Claude Code logs in `~/.claude/projects` — **read only**, no
writes, no network calls off your machine, and **zero npm dependencies**.

## Run it

```sh
npm start
# or: node server.js --port 7777
```

Then open <http://127.0.0.1:7777/>.

Options:

```sh
node server.js --port 8080            # pick a port
node server.js --projects "D:/logs"   # point at a different projects dir
```

## Modes

- **REPLAY** (default): pick a project + session and watch it play out. Sessions
  are sorted so the most agent-heavy ones (best demos) are first. Use
  ⏮ restart, ⏯ play/pause, the speed selector, and the scrubber to seek.
  > Tip: the `cfsgateway` project's `sync-pbi-…` session is a great showcase —
  > it drives the full `sp3-*` pipeline (spec → scout → map → research → plan →
  > review → implement → refactor → UI → harden) plus a 17-agent audit sweep.

- **● LIVE**: tails the *currently active* session in the selected project. It
  catches up to the present instantly, then animates new agent/skill/tool events
  as Claude Code writes them. Start a Claude Code session in that repo and watch
  it play in real time.

## How it works

```
~/.claude/projects/<proj>/<session>.jsonl   (Claude Code session log)
        │
        ▼
  lib/parser.js     turns raw JSONL into a timeline of events:
                    prompt · say · skill · agent · agentDone · tool
        │
        ▼
  server.js         /api/timeline (replay)  ·  /api/live (SSE tail)
        │
        ▼
  public/game.js    canvas overworld: sprites.js + font.js + audio.js + registry.js
```

### Adding / restyling agents

Agent looks live in `public/registry.js`. Add an entry to `AGENTS`:

```js
"my-new-agent": { sprite: "knight", c: "crimson", tag: "NEW", role: "My Agent" },
```

`sprite` ∈ `npc | wizard | knight | critter`; `c` is a color key from `COLORS`.
Unknown agents get a sprite inferred from their name and a stable color, so it
works even before you register them.

## Files

| File | Role |
|------|------|
| `server.js` | zero-dep HTTP server: static files, session scan, replay JSON, live SSE |
| `lib/parser.js` | JSONL → visualizer event timeline |
| `public/game.js` | scene, animation, playback engine, networking |
| `public/sprites.js` | hand-drawn pixel sprites + draw kit |
| `public/font.js` | 5×7 bitmap font (drawn to canvas; no web font) |
| `public/registry.js` | agent identities + tool→item mapping |
| `public/audio.js` | WebAudio NES-style sound synth |
| `public/net.js` | fetch + SSE helpers |
