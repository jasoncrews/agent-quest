#!/usr/bin/env node
// server.js — zero-dependency host for the Agent Zelda Visualizer.
//
//   node server.js [--port 7777] [--projects <dir>]
//
// Serves the static frontend and exposes:
//   GET /api/projects                      -> list of Claude Code projects
//   GET /api/sessions?project=ID           -> sessions (cached scan, with agent/skill counts)
//   GET /api/timeline?project=ID&session=S -> full parsed event timeline (for replay)
//   GET /api/live?project=ID               -> SSE stream that tails the active session
//   GET /api/agents?project=ID             -> available agents (tools/skills) for the roster
//
// It only ever READS ~/.claude/projects. No writes, no external network.

import http from "node:http";
import { promises as fs, createReadStream } from "node:fs";
import fssync from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { SessionParser, parseSessionText } from "./lib/parser.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--port" || a === "-p") out.port = Number(argv[++i]);
    else if (a === "--projects") out.projects = argv[++i];
    else if (a === "--host") out.host = argv[++i];
  }
  return out;
}
const ARGS = parseArgs(process.argv);
const PORT = ARGS.port || Number(process.env.PORT) || 7777;
const HOST = ARGS.host || "127.0.0.1";
const PROJECTS_DIR =
  ARGS.projects || path.join(os.homedir(), ".claude", "projects");
const HOME = os.homedir();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function friendlyProjectName(dir) {
  // Dir names look like "C--Users-jacrews-source-repos-cfsgateway".
  // Show the trailing repo-ish segment.
  let s = dir;
  const m = s.match(/repos-(.+)$/);
  if (m) return m[1];
  const parts = s.split("-").filter(Boolean);
  return parts[parts.length - 1] || dir;
}

async function listProjects() {
  let entries;
  try {
    entries = await fs.readdir(PROJECTS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const full = path.join(PROJECTS_DIR, e.name);
    let files;
    try {
      files = await fs.readdir(full);
    } catch {
      continue;
    }
    const sessions = files.filter((f) => f.endsWith(".jsonl"));
    if (!sessions.length) continue;
    let last = 0;
    for (const f of sessions) {
      try {
        const st = await fs.stat(path.join(full, f));
        if (st.mtimeMs > last) last = st.mtimeMs;
      } catch {}
    }
    out.push({
      id: e.name,
      name: friendlyProjectName(e.name),
      sessions: sessions.length,
      lastModified: last,
    });
  }
  out.sort((a, b) => b.lastModified - a.lastModified);
  return out;
}

// Lightweight session scan with a per-file mtime cache so the picker is snappy.
const scanCache = new Map(); // fullpath -> { mtimeMs, info }

function quickTitle(text) {
  // ai-title line, else first non-meta user prompt, else "(untitled)"
  const titleMatch = text.match(/"type"\s*:\s*"ai-title"[^\n]*"aiTitle"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (titleMatch) {
    try {
      return JSON.parse('"' + titleMatch[1] + '"');
    } catch {}
  }
  for (const line of text.split("\n")) {
    if (!line.includes('"type":"user"')) continue;
    try {
      const o = JSON.parse(line);
      const c = o.message && o.message.content;
      if (typeof c === "string" && c.trim() && !c.startsWith("<") && !c.startsWith("Caveat")) {
        return c.replace(/\s+/g, " ").trim().slice(0, 80);
      }
    } catch {}
  }
  return "(untitled)";
}

function countMatches(text, re) {
  let n = 0;
  re.lastIndex = 0;
  while (re.exec(text)) n++;
  return n;
}

async function scanSession(full) {
  let st;
  try {
    st = await fs.stat(full);
  } catch {
    return null;
  }
  const cached = scanCache.get(full);
  if (cached && cached.mtimeMs === st.mtimeMs) return cached.info;

  let text = "";
  try {
    text = await fs.readFile(full, "utf8");
  } catch {
    return null;
  }
  const agents = countMatches(text, /"subagent_type"\s*:/g);
  const skills = countMatches(text, /"name"\s*:\s*"Skill"/g);
  const agentTypes = new Set();
  let m;
  const reType = /"subagent_type"\s*:\s*"([^"]+)"/g;
  while ((m = reType.exec(text))) agentTypes.add(m[1]);

  const info = {
    id: path.basename(full).replace(/\.jsonl$/, ""),
    title: quickTitle(text),
    mtime: st.mtimeMs,
    size: st.size,
    agents,
    skills,
    agentTypes: [...agentTypes],
  };
  scanCache.set(full, { mtimeMs: st.mtimeMs, info });
  return info;
}

async function listSessions(projectId) {
  const dir = path.join(PROJECTS_DIR, projectId);
  let files;
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  files = files.filter((f) => f.endsWith(".jsonl"));
  const out = [];
  for (const f of files) {
    const info = await scanSession(path.join(dir, f));
    if (info) out.push(info);
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out;
}

function safeSessionPath(projectId, sessionId) {
  // Prevent path traversal: ids must be plain basenames.
  if (/[\\/]/.test(projectId) || /[\\/]/.test(sessionId)) return null;
  if (projectId.includes("..") || sessionId.includes("..")) return null;
  return path.join(PROJECTS_DIR, projectId, sessionId + ".jsonl");
}

async function newestSessionFile(projectId) {
  const dir = path.join(PROJECTS_DIR, projectId);
  let files;
  try {
    files = await fs.readdir(dir);
  } catch {
    return null;
  }
  files = files.filter((f) => f.endsWith(".jsonl"));
  let best = null;
  for (const f of files) {
    const full = path.join(dir, f);
    try {
      const st = await fs.stat(full);
      if (!best || st.mtimeMs > best.mtimeMs) best = { full, mtimeMs: st.mtimeMs, size: st.size };
    } catch {}
  }
  return best;
}

// ---------------------------------------------------------------------------
// Agent / skill catalog  (powers the in-canvas movie-credits roster subscreen)
// ---------------------------------------------------------------------------

// Built-in Claude Code agent types. The core agents aren't defined by files we
// can read, so their tool sets are approximate — enough to give sensible icons.
const BUILTIN_AGENTS = [
  { name: "general-purpose", description: "Researches complex questions, searches for code, and executes multi-step tasks.", tools: ["*"], model: null },
  { name: "claude", description: "Catch-all for any task that doesn't fit a more specific agent.", tools: ["*"], model: null },
  { name: "Explore", description: "Read-only search agent for broad fan-out searches across many files.", tools: ["Read", "Glob", "Grep", "Bash", "WebFetch", "WebSearch", "ToolSearch", "NotebookRead"], model: null },
  { name: "Plan", description: "Software architect agent for designing implementation plans.", tools: ["Read", "Glob", "Grep", "Bash", "WebFetch", "WebSearch", "ToolSearch"], model: null },
  { name: "claude-code-guide", description: "Answers questions about Claude Code, the Agent SDK, and the Claude API.", tools: ["Glob", "Grep", "Read", "WebFetch", "WebSearch"], model: null },
  { name: "statusline-setup", description: "Configures the Claude Code status line setting.", tools: ["Read", "Edit"], model: null },
];

// Minimal YAML-ish frontmatter parser (key: value lines between --- fences).
function parseFrontmatter(text) {
  const m = String(text).match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const lines = m[1].split(/\r?\n/);
  const fm = {};
  for (let i = 0; i < lines.length; i++) {
    const mm = lines[i].match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (!mm) continue;
    let v = mm[2].trim();
    if (/^[|>][-+]?$/.test(v)) {
      // YAML block scalar (key: | or key: >): gather the indented lines below.
      const fold = v[0] === ">";
      const block = [];
      let indent = null;
      let j = i + 1;
      for (; j < lines.length; j++) {
        if (lines[j].trim() === "") {
          block.push("");
          continue;
        }
        const lead = lines[j].match(/^(\s*)/)[1].length;
        if (indent === null) indent = lead;
        if (lead < indent) break;
        block.push(lines[j].slice(indent));
      }
      i = j - 1;
      v = block.join(fold ? " " : "\n");
    } else if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    fm[mm[1]] = v;
  }
  return fm;
}

// An agent's `tools:` frontmatter -> array. Omitted or "*" means "inherits all".
function toolList(raw) {
  if (raw == null || raw === "") return ["*"];
  const s = String(raw).trim();
  if (s === "*" || /^all$/i.test(s)) return ["*"];
  return s.replace(/^\[|\]$/g, "").split(/[,\s]+/).filter(Boolean);
}

async function readAgentDir(dir, source) {
  let files;
  try {
    files = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const f of files) {
    if (!f.endsWith(".md")) continue;
    let text;
    try {
      text = await fs.readFile(path.join(dir, f), "utf8");
    } catch {
      continue;
    }
    const fm = parseFrontmatter(text);
    if (!fm) continue;
    out.push({
      name: fm.name || f.replace(/\.md$/, ""),
      description: (fm.description || "").replace(/\s+/g, " ").trim().slice(0, 240),
      tools: toolList(fm.tools),
      model: fm.model || null,
      source,
    });
  }
  return out;
}

async function readSkillDir(dir, source) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    let mdPath, fallback;
    if (e.isDirectory()) {
      mdPath = path.join(dir, e.name, "SKILL.md");
      fallback = e.name;
    } else if (e.isFile() && e.name.endsWith(".md")) {
      mdPath = path.join(dir, e.name);
      fallback = e.name.replace(/\.md$/, "");
    } else continue;
    let text;
    try {
      text = await fs.readFile(mdPath, "utf8");
    } catch {
      continue;
    }
    const fm = parseFrontmatter(text) || {};
    out.push({
      name: fm.name || fallback,
      description: (fm.description || "").replace(/\s+/g, " ").trim().slice(0, 240),
      source,
    });
  }
  return out;
}

function readHead(file, bytes = 65536) {
  return new Promise((resolve) => {
    const chunks = [];
    const rs = createReadStream(file, { start: 0, end: bytes - 1, encoding: "utf8" });
    rs.on("data", (d) => chunks.push(d));
    rs.on("end", () => resolve(chunks.join("")));
    rs.on("error", () => resolve(chunks.join("")));
  });
}

// Session logs live in ~/.claude/projects, but agent/skill *definitions* live in
// the real repo. Recover that repo path from a recent session's `cwd` field.
async function repoPathForProject(projectId) {
  const newest = await newestSessionFile(projectId);
  if (!newest) return null;
  const head = await readHead(newest.full);
  const m = head.match(/"cwd"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (!m) return null;
  try {
    return JSON.parse('"' + m[1] + '"');
  } catch {
    return m[1];
  }
}

// Merge built-in + global + project agents (project wins on name clash) and the
// project + global skills. Used by GET /api/agents.
async function buildCatalog(projectId) {
  const repo = await repoPathForProject(projectId);

  const agents = [];
  const idx = new Map(); // name -> position; later (higher-priority) source wins
  const addAgent = (a) => {
    if (idx.has(a.name)) agents[idx.get(a.name)] = a;
    else {
      idx.set(a.name, agents.length);
      agents.push(a);
    }
  };
  for (const a of BUILTIN_AGENTS) addAgent({ ...a, source: "core" });
  for (const a of await readAgentDir(path.join(HOME, ".claude", "agents"), "global")) addAgent(a);
  if (repo) for (const a of await readAgentDir(path.join(repo, ".claude", "agents"), "project")) addAgent(a);

  const skills = [];
  const seen = new Set();
  const addSkill = (s) => {
    if (s.name && !seen.has(s.name)) {
      seen.add(s.name);
      skills.push(s);
    }
  };
  if (repo) for (const s of await readSkillDir(path.join(repo, ".claude", "skills"), "project")) addSkill(s);
  for (const s of await readSkillDir(path.join(HOME, ".claude", "skills"), "global")) addSkill(s);

  const rank = { project: 0, global: 1, core: 2 };
  agents.sort((a, b) => (rank[a.source] - rank[b.source]) || a.name.localeCompare(b.name));
  skills.sort((a, b) => (rank[a.source] - rank[b.source]) || a.name.localeCompare(b.name));

  return { repoPath: repo, agents, skills };
}

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

async function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split("?")[0]);
  if (rel === "/" || rel === "") rel = "/index.html";
  const full = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!full.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  try {
    const st = await fs.stat(full);
    if (st.isDirectory()) throw new Error("dir");
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(full)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    createReadStream(full).pipe(res);
  } catch {
    res.writeHead(404);
    res.end("not found");
  }
}

// SSE live tailing of the active session in a project.
async function handleLive(req, res, projectId) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(": connected\n\n");

  const send = (event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  let current = null; // { full, offset, parser, sentSeq, mtimeMs }
  let alive = true;

  async function switchTo(file) {
    // Parse the whole file once, send a catch-up snapshot, then tail.
    let text = "";
    try {
      text = await fs.readFile(file.full, "utf8");
    } catch {
      return;
    }
    const parser = new SessionParser();
    for (const ln of text.split("\n")) parser.feedLine(ln);
    const { meta, events, outputTokens, contextWindow } = parser.result();
    meta.sessionId = meta.sessionId || path.basename(file.full).replace(/\.jsonl$/, "");
    meta.project = friendlyProjectName(projectId);
    current = {
      full: file.full,
      offset: Buffer.byteLength(text, "utf8"),
      parser,
      sentSeq: events.length,
      mtimeMs: file.mtimeMs,
      leftover: text.endsWith("\n") ? "" : (text.split("\n").pop() || ""),
    };
    // If the file didn't end with newline, our offset includes the partial
    // line; back it up so we re-read that partial line next poll.
    if (current.leftover) {
      current.offset -= Buffer.byteLength(current.leftover, "utf8");
      // Drop the partial-line event(s) we may have parsed (rare); keep it simple
      // by trusting JSON.parse to have skipped a malformed partial line.
    }
    send("session", {
      meta,
      outputTokens,
      contextWindow,
      events,
      catchup: true,
    });
  }

  async function poll() {
    if (!alive) return;
    try {
      const newest = await newestSessionFile(projectId);
      if (!newest) {
        if (!current) send("idle", { msg: "No sessions yet in this project." });
        return;
      }
      // Switch to a newer session if one appeared / became active.
      if (!current || (newest.full !== current.full && newest.mtimeMs > current.mtimeMs)) {
        await switchTo(newest);
        return;
      }
      // Tail the current file if it grew.
      let st;
      try {
        st = await fs.stat(current.full);
      } catch {
        return;
      }
      current.mtimeMs = st.mtimeMs;
      if (st.size <= current.offset) return;

      const chunk = await readSlice(current.full, current.offset, st.size);
      current.offset = st.size;
      let buf = current.leftover + chunk;
      const parts = buf.split("\n");
      current.leftover = parts.pop(); // last is partial (no trailing newline yet)
      const beforeLen = current.parser.events.length;
      for (const ln of parts) current.parser.feedLine(ln);
      const all = current.parser.events;
      if (all.length > current.sentSeq) {
        const fresh = all.slice(current.sentSeq);
        current.sentSeq = all.length;
        send("events", {
          events: fresh,
          outputTokens: current.parser.totalOutputTokens,
          contextWindow: current.parser.contextWindow,
        });
      } else if (all.length !== beforeLen) {
        current.sentSeq = all.length;
      }
    } catch (e) {
      // keep the stream alive; transient FS errors are normal while a file is written
    }
  }

  const pollTimer = setInterval(poll, 1000);
  const ping = setInterval(() => alive && res.write(": ping\n\n"), 15000);
  poll();

  req.on("close", () => {
    alive = false;
    clearInterval(pollTimer);
    clearInterval(ping);
  });
}

function readSlice(file, start, end) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const rs = createReadStream(file, { start, end: end - 1, encoding: "utf8" });
    rs.on("data", (d) => chunks.push(d));
    rs.on("end", () => resolve(chunks.join("")));
    rs.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  const p = u.pathname;
  try {
    if (p === "/api/projects") {
      return sendJSON(res, 200, { projects: await listProjects() });
    }
    if (p === "/api/sessions") {
      const project = u.searchParams.get("project");
      if (!project) return sendJSON(res, 400, { error: "project required" });
      return sendJSON(res, 200, { sessions: await listSessions(project) });
    }
    if (p === "/api/agents") {
      const project = u.searchParams.get("project");
      if (!project) return sendJSON(res, 400, { error: "project required" });
      return sendJSON(res, 200, await buildCatalog(project));
    }
    if (p === "/api/timeline") {
      const project = u.searchParams.get("project");
      const session = u.searchParams.get("session");
      if (!project || !session)
        return sendJSON(res, 400, { error: "project and session required" });
      const full = safeSessionPath(project, session);
      if (!full || !fssync.existsSync(full))
        return sendJSON(res, 404, { error: "session not found" });
      const text = await fs.readFile(full, "utf8");
      const parsed = parseSessionText(text);
      parsed.meta.sessionId = parsed.meta.sessionId || session;
      parsed.meta.project = friendlyProjectName(project);
      return sendJSON(res, 200, parsed);
    }
    if (p === "/api/live") {
      const project = u.searchParams.get("project");
      if (!project) return sendJSON(res, 400, { error: "project required" });
      return handleLive(req, res, project);
    }
    if (p.startsWith("/api/")) {
      return sendJSON(res, 404, { error: "unknown endpoint" });
    }
    return serveStatic(req, res, p);
  } catch (e) {
    sendJSON(res, 500, { error: String((e && e.message) || e) });
  }
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}/`;
  console.log("┌──────────────────────────────────────────────┐");
  console.log("│   AGENT ZELDA VISUALIZER                       │");
  console.log("└──────────────────────────────────────────────┘");
  console.log(`  Serving:  ${url}`);
  console.log(`  Projects: ${PROJECTS_DIR}`);
  console.log("  Press Ctrl+C to stop.");
});
