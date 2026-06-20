// parser.js — turn a Claude Code session .jsonl into a visualizer event timeline.
//
// A session log is newline-delimited JSON. The lines we care about:
//   { type:"assistant", message:{ content:[ {type:"text",text}, {type:"tool_use",name,id,input} ], usage }, timestamp }
//   { type:"user",      message:{ content: "..." | [ {type:"tool_result",tool_use_id,is_error,content} ] }, timestamp }
//   { type:"ai-title", aiTitle }
//   { type:"system", subtype, cwd, version, gitBranch, ... }
//
// Orchestration primitives:
//   Agent  tool_use  -> a subagent is spawned (input.subagent_type, input.description)
//   Skill  tool_use  -> a skill is invoked  (input.skill, input.args)
//   other  tool_use  -> the orchestrator used a normal tool (Read/Edit/Bash/...)
//   tool_result      -> the matching tool_use finished (match by tool_use_id)

const AGENT_TOOLS = new Set(["Agent", "Task"]);

// Claude context-window tiers (tokens). A session occupies one of these; we infer
// which by watching how high the prompt size climbs. Hearts read against this.
const CONTEXT_TIERS = [200000, 1000000];
function windowForPeak(peak) {
  for (const t of CONTEXT_TIERS) if (peak <= t) return t;
  return CONTEXT_TIERS[CONTEXT_TIERS.length - 1];
}

// How full the context window was for one assistant turn: everything fed to the
// model that turn (fresh input + cached prompt). This is the "context used"
// figure Claude Code shows for its auto-compact gauge; output isn't counted
// because it isn't in the window until the next turn re-sends it.
function contextOccupancy(usage) {
  if (!usage) return 0;
  return (
    (usage.input_tokens || 0) +
    (usage.cache_read_input_tokens || 0) +
    (usage.cache_creation_input_tokens || 0)
  );
}

// Map a raw tool name to a visual "item" category used by the frontend.
export function toolCategory(name) {
  if (!name) return "misc";
  if (AGENT_TOOLS.has(name)) return "agent";
  if (name === "Skill") return "skill";
  if (/^(Read|Glob|Grep|Explore|NotebookRead|ToolSearch)$/.test(name)) return "search";
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return "build";
  if (/^(Bash|PowerShell)$/.test(name)) return "bomb";
  if (/^(WebFetch|WebSearch)$/.test(name)) return "scroll";
  if (name.startsWith("mcp__")) return "mcp";
  if (/Task(Create|Update|Get|List|Output|Stop)/.test(name)) return "quest";
  return "misc";
}

function isMetaPrompt(text) {
  if (typeof text !== "string") return true;
  const t = text.trim();
  if (!t) return true;
  return (
    t.startsWith("<local-command") ||
    t.startsWith("<command-") ||
    t.startsWith("Caveat:") ||
    t.startsWith("<system-reminder") ||
    t.startsWith("[Request interrupted")
  );
}

// Short, human-friendly target for a tool call (a filename, a command, etc.)
function toolTarget(name, input) {
  if (!input || typeof input !== "object") return "";
  const base = (p) => (typeof p === "string" ? p.split(/[\\/]/).pop() : "");
  switch (name) {
    case "Read":
    case "Write":
    case "Edit":
    case "NotebookEdit":
      return base(input.file_path || input.notebook_path);
    case "Glob":
      return input.pattern || "";
    case "Grep":
      return input.pattern || "";
    case "Bash":
    case "PowerShell":
      return (input.description || input.command || "").slice(0, 48);
    case "WebFetch":
    case "WebSearch":
      return (input.url || input.query || "").slice(0, 48);
    case "Skill":
      return input.skill || "";
    default:
      return (input.description || "").slice(0, 48);
  }
}

function firstText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    for (const c of content) {
      if (c && c.type === "text" && c.text) return c.text;
    }
  }
  return "";
}

function trimText(s, n = 160) {
  if (!s) return "";
  s = String(s).replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

/**
 * Stateful streaming parser. Feed it raw lines (in order); it accumulates
 * events and meta. Works for both whole-file parse and incremental tailing.
 */
export class SessionParser {
  constructor() {
    this.meta = {
      sessionId: null,
      title: null,
      project: null,
      cwd: null,
      model: null,
      gitBranch: null,
      version: null,
      startTs: null, // epoch ms of first dated line
    };
    this.events = [];
    this.seq = 0;
    this.totalOutputTokens = 0;
    this.contextUsed = 0; // most-recent turn's window occupancy => HUD "hearts"
    this.peakContext = 0;
    this.contextWindow = CONTEXT_TIERS[0];
    this.pendingAgents = new Map(); // tool_use_id -> { idx, agentType, startMs }
    this.pendingTools = new Map(); // tool_use_id -> idx
    this._sawFirstPrompt = false;
  }

  _ms(ts) {
    if (!ts) return null;
    const ms = Date.parse(ts);
    if (Number.isNaN(ms)) return null;
    if (this.meta.startTs == null) this.meta.startTs = ms;
    return ms;
  }

  _push(ev) {
    ev.seq = this.seq++;
    ev.tokTotal = this.totalOutputTokens; // running output tokens => HUD "rupees"
    ev.ctxUsed = this.contextUsed; // window occupancy at this point => HUD "hearts"
    this.events.push(ev);
    return ev;
  }

  feedLine(line) {
    line = line && line.trim();
    if (!line) return;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      return;
    }
    this.feed(o);
  }

  feed(o) {
    const type = o && o.type;
    if (!type) return;

    if (type === "ai-title" && o.aiTitle) {
      this.meta.title = o.aiTitle;
      return;
    }
    if (type === "summary" && o.summary && !this.meta.title) {
      this.meta.title = o.summary;
      return;
    }

    const ms = this._ms(o.timestamp);
    const t = ms != null && this.meta.startTs != null ? ms - this.meta.startTs : null;

    if (type === "system") {
      if (!this.meta.cwd && o.cwd) this.meta.cwd = o.cwd;
      if (!this.meta.gitBranch && o.gitBranch) this.meta.gitBranch = o.gitBranch;
      if (!this.meta.version && o.version) this.meta.version = o.version;
      if (!this.meta.sessionId && o.sessionId) this.meta.sessionId = o.sessionId;
      return;
    }

    if (type === "user") {
      // Subagent-internal lines live in separate files; ignore sidechain noise.
      const msg = o.message || {};
      const content = msg.content;

      // tool results (array form)
      if (Array.isArray(content)) {
        for (const c of content) {
          if (c && c.type === "tool_result") {
            this._resolveResult(c.tool_use_id, c.is_error, c.content, t);
          }
        }
        return;
      }
      // a real human prompt (string form)
      if (typeof content === "string" && !isMetaPrompt(content)) {
        this._push({
          t,
          kind: "prompt",
          actor: "orchestrator",
          text: trimText(content, 220),
        });
        this._sawFirstPrompt = true;
      }
      return;
    }

    if (type === "assistant") {
      const msg = o.message || {};
      if (!this.meta.model && msg.model) this.meta.model = msg.model;
      if (msg.usage && typeof msg.usage.output_tokens === "number") {
        this.totalOutputTokens += msg.usage.output_tokens;
      }
      const occ = contextOccupancy(msg.usage);
      if (occ > 0) {
        this.contextUsed = occ;
        if (occ > this.peakContext) this.peakContext = occ;
        this.contextWindow = windowForPeak(this.peakContext);
      }
      const content = msg.content;
      if (!Array.isArray(content)) return;

      for (const c of content) {
        if (!c || typeof c !== "object") continue;

        if (c.type === "text" && c.text && c.text.trim()) {
          this._push({
            t,
            kind: "say",
            actor: "orchestrator",
            text: trimText(c.text, 200),
          });
        } else if (c.type === "tool_use") {
          const name = c.name;
          const input = c.input || {};
          const cat = toolCategory(name);

          if (cat === "agent") {
            const agentType = input.subagent_type || "claude";
            const ev = this._push({
              t,
              kind: "agent",
              actor: "orchestrator",
              agentType,
              tool: name,
              bg: !!input.run_in_background,
              text: trimText(input.description || agentType, 80),
              status: "running",
              durMs: null,
              id: c.id,
            });
            if (c.id) this.pendingAgents.set(c.id, { idx: ev.seq, agentType, startMs: ms });
          } else if (cat === "skill") {
            this._push({
              t,
              kind: "skill",
              actor: "orchestrator",
              skill: input.skill || "skill",
              text: trimText(
                (input.skill || "skill") + (input.args ? " " + input.args : ""),
                80
              ),
              id: c.id,
            });
          } else {
            const ev = this._push({
              t,
              kind: "tool",
              actor: "orchestrator",
              tool: name,
              cat,
              text: trimText(toolTarget(name, input) || name, 80),
              status: "running",
              id: c.id,
            });
            if (c.id) this.pendingTools.set(c.id, ev.seq);
          }
        }
      }
      return;
    }
  }

  _resolveResult(toolUseId, isError, content, t) {
    if (!toolUseId) return;
    if (this.pendingAgents.has(toolUseId)) {
      const info = this.pendingAgents.get(toolUseId);
      this.pendingAgents.delete(toolUseId);
      // Update the original agent event in place...
      const orig = this.events.find((e) => e.seq === info.idx);
      if (orig) {
        orig.status = isError ? "error" : "done";
        if (t != null && this.meta.startTs != null && info.startMs != null) {
          orig.durMs = this.meta.startTs + t - info.startMs;
        }
      }
      // ...and emit a discrete completion event so live viewers see the moment.
      this._push({
        t,
        kind: "agentDone",
        actor: info.agentType,
        agentType: info.agentType,
        ref: info.idx,
        id: toolUseId, // matches the spawning agent event's id
        status: isError ? "error" : "done",
        text: this._resultPreview(content),
      });
      return;
    }
    if (this.pendingTools.has(toolUseId)) {
      const idx = this.pendingTools.get(toolUseId);
      this.pendingTools.delete(toolUseId);
      const orig = this.events.find((e) => e.seq === idx);
      if (orig) orig.status = isError ? "error" : "done";
    }
  }

  _resultPreview(content) {
    let s = "";
    if (typeof content === "string") s = content;
    else if (Array.isArray(content)) {
      for (const c of content) {
        if (c && c.type === "text" && c.text) {
          s = c.text;
          break;
        }
      }
    }
    return trimText(s, 140);
  }

  result() {
    return {
      meta: this.meta,
      events: this.events,
      outputTokens: this.totalOutputTokens,
      contextUsed: this.contextUsed,
      contextWindow: this.contextWindow,
    };
  }
}

// Convenience: parse an entire file's text content at once.
export function parseSessionText(text) {
  const p = new SessionParser();
  const lines = text.split("\n");
  for (const ln of lines) p.feedLine(ln);
  return p.result();
}
