---
description: Launch Agent Quest and open it in a new browser window
allowed-tools: Bash(node scripts/visualize.mjs:*)
---

Launch the Agent Quest visualizer.

!`node scripts/visualize.mjs`

The command above starts the local server (idempotent — it reuses the server if
one is already running) and opens Agent Quest in a fresh browser window.

Briefly confirm to the user that it's open at http://127.0.0.1:7777/ and that they
can pick a project/session and press START. If the launcher reported an error,
surface it and suggest a fix (e.g. another process owning the port — they can run
with a different one via `VIZ_PORT`).
