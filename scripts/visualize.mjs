#!/usr/bin/env node
// visualize.mjs — one-shot launcher for Agent Quest.
//
//   node scripts/visualize.mjs            (port 7777)
//   VIZ_PORT=8080 node scripts/visualize.mjs
//   VIZ_BROWSER=edge|chrome|default node scripts/visualize.mjs
//
// Idempotent: if the server is already up it just opens a window; otherwise it
// starts server.js *detached* (so it outlives this process) and waits for it to
// answer before opening the browser. Zero dependencies — Node builtins only.

import http from "node:http";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SERVER = path.join(ROOT, "server.js");

const PORT = Number(process.env.VIZ_PORT) || 7777;
const HOST = "127.0.0.1";
const URL = `http://${HOST}:${PORT}/`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Resolve true if something answers HTTP on the port within `timeout` ms.
function ping(timeout = 700) {
  return new Promise((resolve) => {
    const req = http.get(URL, { timeout }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

function startServerDetached() {
  const child = spawn(process.execPath, [SERVER, "--port", String(PORT)], {
    cwd: ROOT,
    detached: true,
    stdio: "ignore",
  });
  child.unref(); // let it keep running after we exit
}

async function waitUntilUp(maxMs = 12000) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    if (await ping()) return true;
    await sleep(300);
  }
  return false;
}

// First existing path wins.
function firstExisting(paths) {
  for (const p of paths) if (p && existsSync(p)) return p;
  return null;
}

function chromiumNewWindow() {
  const pf = process.env["ProgramFiles"] || "C:\\Program Files";
  const pfx86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const local = process.env["LOCALAPPDATA"] || "";
  const want = (process.env.VIZ_BROWSER || "").toLowerCase();

  const chrome = firstExisting([
    path.join(pf, "Google/Chrome/Application/chrome.exe"),
    path.join(pfx86, "Google/Chrome/Application/chrome.exe"),
    local && path.join(local, "Google/Chrome/Application/chrome.exe"),
  ]);
  const edge = firstExisting([
    path.join(pfx86, "Microsoft/Edge/Application/msedge.exe"),
    path.join(pf, "Microsoft/Edge/Application/msedge.exe"),
  ]);

  if (want === "default") return null;
  if (want === "edge") return edge;
  if (want === "chrome") return chrome;
  return chrome || edge; // prefer Chrome if present, else Edge (always on Win11)
}

// Open the URL in a brand-new browser window, respecting the platform.
function openWindow() {
  if (process.platform === "win32") {
    const exe = chromiumNewWindow();
    if (exe) {
      const c = spawn(exe, ["--new-window", URL], { detached: true, stdio: "ignore" });
      c.unref();
      return path.basename(exe);
    }
    // Fall back to the default handler ("" is the required title arg for start).
    const c = spawn("cmd", ["/c", "start", "", URL], { detached: true, stdio: "ignore" });
    c.unref();
    return "default browser";
  }
  // mac / linux
  const opener = process.platform === "darwin" ? "open" : "xdg-open";
  const c = spawn(opener, [URL], { detached: true, stdio: "ignore" });
  c.unref();
  return "default browser";
}

async function main() {
  const already = await ping();
  if (already) {
    console.log(`Agent Quest already running at ${URL}`);
  } else {
    console.log(`Starting Agent Quest server on ${URL} …`);
    startServerDetached();
    const up = await waitUntilUp();
    if (!up) {
      console.error(`Server did not come up on port ${PORT}. Check that nothing else owns it.`);
      process.exit(1);
    }
    console.log("Server is up.");
  }
  const via = openWindow();
  console.log(`Opened a new window via ${via} → ${URL}`);
}

main().catch((e) => {
  console.error("visualize launcher failed:", e && e.message ? e.message : e);
  process.exit(1);
});
