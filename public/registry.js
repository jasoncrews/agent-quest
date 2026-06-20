// registry.js — identity for each agent type (sprite + colors + short tag)
// and the mapping from tool category -> item icon + sound cue.

const COLORS = {
  blue: { P: "#3cbcfc", S: "#0058d8" },
  red: { P: "#f85838", S: "#a81000" },
  purple: { P: "#c068e8", S: "#6818b0" },
  orange: { P: "#fc9838", S: "#c84810" },
  teal: { P: "#28c0c0", S: "#007878" },
  pink: { P: "#f878b8", S: "#c03878" },
  lime: { P: "#a8e800", S: "#588800" },
  gray: { P: "#cfcfcf", S: "#6c6c6c" },
  brown: { P: "#d09858", S: "#885818" },
  green: { P: "#58d854", S: "#108800" },
  gold: { P: "#fcd800", S: "#b08000" },
  cyan: { P: "#68f8d8", S: "#00b098" },
  crimson: { P: "#f85878", S: "#a01030" },
  indigo: { P: "#8088f8", S: "#3838b0" },
};

// Explicit identities for the cfsgateway agent family (and common built-ins).
const AGENTS = {
  Explore: { sprite: "critter", c: "green", tag: "SCT", role: "Scout" },
  Plan: { sprite: "wizard", c: "purple", tag: "PLN", role: "Planner" },
  "general-purpose": { sprite: "npc", c: "blue", tag: "GEN", role: "Generalist" },
  claude: { sprite: "npc", c: "blue", tag: "CLD", role: "Claude" },
  "claude-code-guide": { sprite: "wizard", c: "cyan", tag: "GDE", role: "Guide" },
  "statusline-setup": { sprite: "npc", c: "gray", tag: "CFG", role: "Config" },

  "agent-auditor": { sprite: "knight", c: "gray", tag: "AUD", role: "Auditor" },
  "azure-devops-business-analyst": { sprite: "wizard", c: "indigo", tag: "BA", role: "Business Analyst" },
  "jira-triage-analyst": { sprite: "npc", c: "orange", tag: "JRA", role: "Triage" },
  "mind-meld-curator": { sprite: "wizard", c: "pink", tag: "MMC", role: "Curator" },
  "mind-meld-learner": { sprite: "wizard", c: "cyan", tag: "MML", role: "Learner" },
  "plan-reviewer": { sprite: "wizard", c: "gold", tag: "PRV", role: "Plan Reviewer" },
  "retro-analyst": { sprite: "npc", c: "teal", tag: "RET", role: "Retro" },
  "sprint-review-analyst": { sprite: "npc", c: "lime", tag: "SRV", role: "Sprint Review" },

  "sp3-spec-validator": { sprite: "knight", c: "gold", tag: "SPEC", role: "Spec Validator" },
  "sp3-analog-scout": { sprite: "critter", c: "green", tag: "ANLG", role: "Analog Scout" },
  "sp3-dependency-mapper": { sprite: "critter", c: "teal", tag: "DEP", role: "Dependency Mapper" },
  "sp3-standards-rivet-researcher": { sprite: "wizard", c: "cyan", tag: "STD", role: "Standards Researcher" },
  "sp3-implementation-planner": { sprite: "wizard", c: "purple", tag: "PLAN", role: "Planner" },
  "sp3-implementation-plan-reviewer": { sprite: "wizard", c: "gold", tag: "REVW", role: "Plan Reviewer" },
  "sp3-tdd-implementer": { sprite: "knight", c: "blue", tag: "TDD", role: "TDD Implementer" },
  "sp3-refactorer": { sprite: "knight", c: "orange", tag: "RFAC", role: "Refactorer" },
  "sp3-rivet-ui-builder": { sprite: "knight", c: "pink", tag: "UI", role: "UI Builder" },
  "sp3-hardener": { sprite: "knight", c: "red", tag: "HARD", role: "Hardener" },
  "sp3-legacy-analyst": { sprite: "wizard", c: "brown", tag: "LEG", role: "Legacy Analyst" },
  "sp3-legacy-coverage-validator": { sprite: "knight", c: "lime", tag: "LCOV", role: "Coverage Validator" },
};

const COLOR_KEYS = Object.keys(COLORS);

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function inferSprite(name) {
  if (/scout|mapper|crawl|finder|explore/i.test(name)) return "critter";
  if (/plan|review|research|analy|validat|curat|learn|audit|spec|standards/i.test(name)) return "wizard";
  if (/implement|refactor|ui|build|harden|fix|coverage|test/i.test(name)) return "knight";
  return "npc";
}

function makeTag(name) {
  const cleaned = name.replace(/^sp3-/, "").replace(/[^a-z0-9]+/gi, " ").trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1].slice(0, 3)).toUpperCase();
  return cleaned.slice(0, 4).toUpperCase();
}

export function agentInfo(type) {
  const name = type || "claude";
  const base = AGENTS[name];
  if (base) {
    return { ...base, name, pal: COLORS[base.c] || COLORS.blue };
  }
  const cKey = COLOR_KEYS[hashStr(name) % COLOR_KEYS.length];
  return {
    name,
    sprite: inferSprite(name),
    c: cKey,
    tag: makeTag(name),
    role: name,
    pal: COLORS[cKey],
  };
}

// tool category -> item sprite + sound cue name
export const ITEM_FOR_CAT = {
  search: { item: "lantern", sfx: "tool", label: "SEARCH" },
  build: { item: "sword", sfx: "sword", label: "EDIT" },
  bomb: { item: "bomb", sfx: "bomb", label: "RUN" },
  scroll: { item: "scroll", sfx: "tool", label: "WEB" },
  mcp: { item: "wand", sfx: "tool", label: "MCP" },
  quest: { item: "map", sfx: "tool", label: "TASK" },
  skill: { item: "triforce", sfx: "skill", label: "SKILL" },
  misc: { item: "rupee", sfx: "rupee", label: "TOOL" },
};

// ---------------------------------------------------------------------------
// Tool capability -> item icon mapping (used by the agent roster subscreen).
// Mirrors lib/parser.js toolCategory so the frontend can icon-ify a raw tool
// allowlist taken from an agent definition's `tools:` frontmatter.
// ---------------------------------------------------------------------------

export function toolCategory(name) {
  if (!name) return "misc";
  if (name === "Agent" || name === "Task") return "agent";
  if (name === "Skill") return "skill";
  if (/^(Read|Glob|Grep|Explore|NotebookRead|ToolSearch)$/.test(name)) return "search";
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return "build";
  if (/^(Bash|PowerShell)$/.test(name)) return "bomb";
  if (/^(WebFetch|WebSearch)$/.test(name)) return "scroll";
  if (name.startsWith("mcp__")) return "mcp";
  if (/^Task(Create|Update|Get|List|Output|Stop)$/.test(name)) return "quest";
  return "misc";
}

// category -> sprite (extends ITEM_FOR_CAT with the agent-spawning "key")
export const ICON_FOR_CAT = {
  search: "lantern",
  build: "sword",
  bomb: "bomb",
  scroll: "scroll",
  mcp: "wand",
  quest: "map",
  skill: "triforce",
  agent: "key",
  misc: "rupee",
};

const ALL_CATS = ["search", "build", "bomb", "scroll", "mcp", "quest", "agent", "skill"];

// "*" (or empty) means the agent inherits every tool. Otherwise collapse the
// allowlist to the unique set of item icons it maps to (first-seen order).
export function toolIcons(tools) {
  const all = !tools || !tools.length || tools.includes("*");
  const cats = all ? ALL_CATS.slice() : [];
  if (!all) {
    for (const t of tools) {
      const c = toolCategory(t);
      if (!cats.includes(c)) cats.push(c);
    }
  }
  return { all, icons: cats.map((c) => ICON_FOR_CAT[c]) };
}

// An agent can invoke skills only if it inherits all tools or has the Skill tool.
export function agentCanUseSkills(tools) {
  return !tools || !tools.length || tools.includes("*") || tools.includes("Skill");
}

// Human-readable labels for the item legend at the foot of the roster.
export const CAT_LABEL = {
  search: "SEARCH",
  build: "EDIT",
  bomb: "SHELL",
  scroll: "WEB",
  mcp: "MCP",
  quest: "TASK",
  agent: "SPAWN",
  skill: "SKILL",
  misc: "TOOL",
};

export { COLORS };
