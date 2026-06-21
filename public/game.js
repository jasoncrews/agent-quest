// game.js — the NES Zelda-style overworld that animates a Claude Code session.
//
// Data flows in as a list of timeline events (see lib/parser.js). Each event is
// turned into something visual: spawning an agent walks an NPC onto the field,
// a Skill hands the hero an item, a tool use makes the hero swing/search, etc.

import { drawText, drawTextShadow, textWidth } from "./font.js";
import { drawSprite, drawSpriteOutlined, SPR, PAL } from "./sprites.js";
import * as audio from "./audio.js";
import {
  agentInfo,
  ITEM_FOR_CAT,
  toolIcons,
  agentCanUseSkills,
  ICON_FOR_CAT,
  CAT_LABEL,
} from "./registry.js";
import { api, openLive } from "./net.js";

// ---- virtual screen geometry ---------------------------------------------
const VW = 256;
const VH = 240;
const HUD_H = 56;
const PLAY_Y = HUD_H;
const CAVE = { x: 120, y: PLAY_Y + 2 };
const LINK_HOME = { x: 120, y: 176 };

// LIFE meter: a full row of hearts == the whole session context window; the row
// drains toward empty as the orchestrator's context fills with tokens.
const MAX_HEARTS = 8;
const HEART_X0 = 186; // first heart x (right of the "-LIFE-" label)
const HEART_STEP = 8; // 8px hearts sit shoulder-to-shoulder and still fit in 256

// remaining-budget fraction (0..1) -> target heart count
function heartsForContext(used, window) {
  const win = window > 0 ? window : 200000;
  const remaining = Math.max(0, Math.min(1, 1 - used / win));
  return remaining * MAX_HEARTS;
}

// agent posts on the field (top-left of a 16x16 sprite)
const SLOT_XS = [18, 58, 98, 158, 198, 230];
const SLOT_YS = [80, 116, 150];
const SLOTS = [];
for (const y of SLOT_YS) for (const x of SLOT_XS) SLOTS.push({ x, y });

const canvas = document.getElementById("screen");
const ctx = canvas.getContext("2d");
ctx.imageSmoothingEnabled = false;

// ---- deterministic RNG so scenery is stable across replays ----------------
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- scene state ----------------------------------------------------------
let scene;
function resetScene() {
  scene = {
    link: { x: LINK_HOME.x, y: LINK_HOME.y, facing: 1, bob: 0, hop: 0, swing: 0, step: 0 },
    focus: { x: CAVE.x, y: CAVE.y },
    agents: new Map(),
    floats: [],
    particles: [],
    decor: makeDecor(),
    dialogue: { speaker: "", color: "#fff", text: "", shown: 0, blip: 0 },
    banner: { text: "", sub: "", color: "#fff", life: 0 },
    oldman: 0, // >0 while skill-giver is visible
    flash: 0,
    hud: {
      tokens: 0,
      tokensShown: 0,
      agents: 0,
      skills: 0,
      actions: 0,
      // hearts == remaining session context budget (drains as tokens are spent)
      hearts: MAX_HEARTS,
      heartsTarget: MAX_HEARTS,
      maxHearts: MAX_HEARTS,
      ctxUsed: 0,
      ctxWindow: 200000,
      lowBlink: 0,
      level: "OVERWORLD",
      bItem: null,
      aItem: null,
    },
    title: "",
    project: "",
    liveSessionId: null,
  };
}

function makeDecor() {
  const rnd = mulberry32(1337);
  const items = [];
  const occupied = (x, y) => {
    if (Math.hypot(x - CAVE.x, y - CAVE.y) < 30) return true;
    if (Math.hypot(x - LINK_HOME.x, y - LINK_HOME.y) < 26) return true;
    for (const s of SLOTS) if (Math.abs(x - s.x) < 22 && Math.abs(y - s.y) < 22) return true;
    return false;
  };
  let tries = 0;
  while (items.length < 26 && tries < 600) {
    tries++;
    const x = 8 + Math.floor(rnd() * (VW - 24));
    const y = PLAY_Y + 16 + Math.floor(rnd() * (VH - PLAY_Y - 48));
    if (occupied(x, y)) continue;
    const roll = rnd();
    const kind = roll < 0.4 ? "bush" : roll < 0.62 ? "flower" : roll < 0.82 ? "rock" : "tree";
    items.push({ kind, x, y });
  }
  return items;
}

// ---------------------------------------------------------------------------
// Event application
// ---------------------------------------------------------------------------

function findFreeSlot() {
  const used = new Set();
  for (const a of scene.agents.values()) if (a.slotIdx != null) used.add(a.slotIdx);
  for (let i = 0; i < SLOTS.length; i++) if (!used.has(i)) return i;
  // none free: evict a finished agent
  for (const a of scene.agents.values()) {
    if (a.state === "done") {
      const idx = a.slotIdx;
      scene.agents.delete(a.id);
      return idx;
    }
  }
  return Math.floor(Math.random() * SLOTS.length);
}

function setDialogue(speaker, color, text, instant) {
  scene.dialogue = {
    speaker,
    color,
    text: text || "",
    shown: instant ? (text || "").length : 0,
    blip: 0,
  };
}

function setBanner(text, sub, color) {
  scene.banner = { text, sub: sub || "", color, life: 2.6 };
}

function extractLevel(text) {
  const m = String(text).match(/\b(\d{4,7})\b/);
  if (m) return "PBI " + m[1];
  return null;
}

function spawnBurst(x, y, color, n, spread = 60, up = 0) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 20 + Math.random() * spread;
    scene.particles.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - up,
      g: 90,
      life: 0.5 + Math.random() * 0.4,
      max: 0.9,
      color,
      size: 1 + Math.floor(Math.random() * 2),
    });
  }
}

function floatItem(sprite, x, y, pal) {
  scene.floats.push({ sprite, x, y, vy: -16, life: 1.1, max: 1.1, pal });
}

function findAgentForDone(ev) {
  if (ev.id && scene.agents.has(ev.id)) return scene.agents.get(ev.id);
  for (const a of scene.agents.values()) if (a.creatingSeq === ev.ref) return a;
  // fall back: oldest still-running agent of the same type
  let best = null;
  for (const a of scene.agents.values()) {
    if (a.type === ev.agentType && a.state !== "done") {
      if (!best || a.born < best.born) best = a;
    }
  }
  return best;
}

let bornCounter = 0;

function applyEvent(ev, opts = {}) {
  const instant = !!opts.instant;
  const hud = scene.hud;
  if (ev.tokTotal != null && ev.tokTotal > hud.tokens) hud.tokens = ev.tokTotal;
  // hearts track the session's remaining context budget
  if (ev.ctxUsed != null) {
    hud.ctxUsed = ev.ctxUsed;
    const prevTarget = hud.heartsTarget;
    hud.heartsTarget = heartsForContext(hud.ctxUsed, hud.ctxWindow);
    if (instant) {
      hud.hearts = hud.heartsTarget; // seeking snaps; playback eases
    } else if (hud.heartsTarget <= prevTarget - 0.75) {
      scene.flash = Math.max(scene.flash, 0.18); // a real "damage" beat on a big drop
    }
  }

  switch (ev.kind) {
    case "prompt": {
      const lvl = extractLevel(ev.text);
      if (lvl) hud.level = lvl;
      setBanner("NEW QUEST", lvl || "", "#fcd800");
      setDialogue("PLAYER", "#58d854", ev.text, instant);
      scene.focus = { x: LINK_HOME.x, y: LINK_HOME.y - 20 };
      if (!instant) audio.SFX.prompt();
      break;
    }
    case "skill": {
      hud.skills++;
      const lvl = extractLevel(ev.text);
      if (lvl) hud.level = lvl;
      hud.bItem = "triforce";
      scene.oldman = 4.0;
      setBanner("GOT A SKILL!", ev.skill.toUpperCase(), "#68f8d8");
      setDialogue("OLD MAN", "#68f8d8", "TAKE THIS! " + ev.skill, instant);
      if (!instant) {
        floatItem("triforce", scene.link.x, scene.link.y - 14);
        scene.link.hop = 0.5;
        spawnBurst(scene.link.x + 8, scene.link.y, "#fcd800", 14, 50, 20);
        audio.SFX.skill();
      }
      break;
    }
    case "agent": {
      hud.agents++;
      const info = agentInfo(ev.agentType);
      const slotIdx = findFreeSlot();
      const slot = SLOTS[slotIdx];
      const a = {
        id: ev.id || "seq" + ev.seq,
        creatingSeq: ev.seq,
        type: ev.agentType,
        info,
        slotIdx,
        x: instant ? slot.x : CAVE.x,
        y: instant ? slot.y : CAVE.y + 6,
        tx: slot.x,
        ty: slot.y,
        state: instant ? "work" : "enter",
        facing: 1,
        bobPhase: Math.random() * Math.PI * 2,
        result: null,
        born: bornCounter++,
        doneT: 0,
        label: ev.text || info.role,
        toolFlash: 0,
      };
      scene.agents.set(a.id, a);
      scene.focus = { x: slot.x + 8, y: slot.y + 8 };
      setDialogue(info.tag, info.pal.P, (info.role + ": " + (ev.text || "")).trim(), instant);
      if (!instant) {
        setBanner(info.role.toUpperCase() + " JOINS", info.tag, info.pal.P);
        audio.SFX.spawn();
      }
      break;
    }
    case "agentDone": {
      const a = findAgentForDone(ev);
      if (a) {
        a.result = ev.status === "error" ? "error" : "done";
        if (instant) {
          // seeking: drop the agent at once (hearts follow the budget, not result)
          scene.agents.delete(a.id);
        } else {
          a.state = "done";
          a.doneT = 0;
          scene.focus = { x: a.x + 8, y: a.y + 8 };
          if (a.result === "error") {
            scene.flash = 0.35;
            spawnBurst(a.x + 8, a.y + 6, "#f83838", 14);
            floatItem("xmark", a.x + 4, a.y - 12);
            audio.SFX.error();
          } else {
            spawnBurst(a.x + 8, a.y + 6, "#58d854", 12, 40, 10);
            floatItem("check", a.x + 4, a.y - 12);
            audio.SFX.done();
          }
        }
      }
      break;
    }
    case "tool": {
      hud.actions++;
      const item = ITEM_FOR_CAT[ev.cat] || ITEM_FOR_CAT.misc;
      hud.aItem = item.item;
      if (!instant) {
        floatItem(item.item, scene.link.x + 2, scene.link.y - 12);
        scene.link.swing = 0.28;
        if (ev.cat === "build") scene.link.step = 0.25;
        if (ev.cat === "bomb") spawnBurst(scene.link.x + 8, scene.link.y, "#fc9838", 8, 50, 15);
        audio.SFX[item.sfx] && audio.SFX[item.sfx]();
        // a passing rupee for flavor on token growth
        if (hud.tokens - hud.tokensShown > 400) {
          floatItem("rupee", scene.link.x + 14, scene.link.y - 6);
        }
      }
      break;
    }
    case "say": {
      setDialogue("LINK", "#9ad8ff", ev.text, instant);
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Update (animation) — dt in seconds
// ---------------------------------------------------------------------------

function approach(cur, target, rate, dt) {
  const d = target - cur;
  const step = rate * dt;
  if (Math.abs(d) <= step) return target;
  return cur + Math.sign(d) * step;
}

function update(dt) {
  const s = scene;
  s.tick = (s.tick || 0) + dt;

  // link: face focus, gently lean toward it, idle bob
  const lk = s.link;
  const wantX = LINK_HOME.x * 0.7 + s.focus.x * 0.3;
  lk.x = approach(lk.x, wantX, 60, dt);
  lk.facing = s.focus.x >= lk.x ? 1 : -1;
  lk.bob += dt;
  lk.hop = Math.max(0, lk.hop - dt);
  lk.swing = Math.max(0, lk.swing - dt);
  lk.step = Math.max(0, lk.step - dt);

  if (s.oldman > 0) s.oldman -= dt;
  if (s.flash > 0) s.flash = Math.max(0, s.flash - dt * 1.2);
  if (s.banner.life > 0) s.banner.life -= dt;

  // hud token counter eases toward target
  const hud = s.hud;
  if (hud.tokensShown < hud.tokens) {
    hud.tokensShown = Math.min(hud.tokens, hud.tokensShown + Math.max(7, (hud.tokens - hud.tokensShown) * 3 * dt));
  }

  // hearts ease toward the remaining-budget target; label pulses when low
  if (hud.hearts !== hud.heartsTarget) {
    hud.hearts = approach(hud.hearts, hud.heartsTarget, 2.2, dt);
  }
  hud.lowBlink = hud.hearts <= hud.maxHearts * 0.2 ? hud.lowBlink + dt : 0;

  // dialogue typewriter
  const dlg = s.dialogue;
  if (dlg.shown < dlg.text.length) {
    dlg.shown = Math.min(dlg.text.length, dlg.shown + 42 * dt);
    dlg.blip += dt;
    if (dlg.blip > 0.05) {
      dlg.blip = 0;
      audio.SFX.text();
    }
  }

  // agents
  for (const a of [...s.agents.values()]) {
    a.bobPhase += dt * 6;
    if (a.state === "enter") {
      a.x = approach(a.x, a.tx, 90, dt);
      a.y = approach(a.y, a.ty, 90, dt);
      a.facing = a.tx >= a.x ? 1 : -1;
      if (Math.abs(a.x - a.tx) < 0.6 && Math.abs(a.y - a.ty) < 0.6) a.state = "work";
    } else if (a.state === "done") {
      a.doneT += dt;
      // linger showing the result, then poof away and free the slot
      if (a.doneT > 1.4) {
        a.alpha = (a.alpha == null ? 1 : a.alpha) - dt * 2.2;
        if (a.doneT > 1.45 && !a._poofed) {
          a._poofed = true;
          spawnBurst(a.x + 8, a.y + 6, "#dcdcdc", 10);
        }
        if (a.alpha <= 0) scene.agents.delete(a.id);
      }
    }
  }

  // floats
  for (const f of s.floats) {
    f.y += f.vy * dt;
    f.life -= dt;
  }
  s.floats = s.floats.filter((f) => f.life > 0);

  // particles
  for (const p of s.particles) {
    p.vy += p.g * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  s.particles = s.particles.filter((p) => p.life > 0);
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

function render() {
  const s = scene;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, VW, VH);

  drawPlayfield();
  drawCave();
  if (s.oldman > 0) {
    const blink = s.oldman > 0.4 || Math.floor(s.tick * 8) % 2 === 0;
    if (blink) drawSpriteOutlined(ctx, "oldman", CAVE.x, CAVE.y + 18, 1);
  }

  // depth-sorted characters
  const chars = [...s.agents.values()].map((a) => ({ y: a.y, draw: () => drawAgent(a) }));
  chars.push({ y: s.link.y, draw: () => drawLink() });
  chars.sort((a, b) => a.y - b.y);
  for (const c of chars) c.draw();

  drawFloats();
  drawParticles();
  drawDialogue();
  drawBanner();
  drawHUD();

  if (s.flash > 0) {
    ctx.globalAlpha = s.flash;
    ctx.fillStyle = "#f83838";
    ctx.fillRect(0, PLAY_Y, VW, VH - PLAY_Y);
    ctx.globalAlpha = 1;
  }
}

function drawPlayfield() {
  // grass checker
  for (let y = PLAY_Y; y < VH; y += 16) {
    for (let x = 0; x < VW; x += 16) {
      const a = ((x / 16) ^ (y / 16)) & 1;
      ctx.fillStyle = a ? "#0a8f2a" : "#0c9a2e";
      ctx.fillRect(x, y, 16, 16);
    }
  }
  // a sandy clearing around the hero's home
  ctx.fillStyle = "#caa15a";
  ctx.fillRect(LINK_HOME.x - 22, LINK_HOME.y - 6, 60, 30);
  ctx.fillStyle = "#b88f48";
  ctx.fillRect(LINK_HOME.x - 22, LINK_HOME.y + 20, 60, 4);

  for (const d of scene.decor) {
    if (d.kind === "tree") drawSpriteOutlined(ctx, "tree", d.x, d.y, 1, { outlineColor: "#063d12" });
    else drawSprite(ctx, d.kind, d.x, d.y, 1);
  }
}

function drawCave() {
  drawSprite(ctx, "cave", CAVE.x - 8, CAVE.y - 2, 1);
}

function drawAgent(a) {
  const opts = { pal: a.info.pal, flip: a.facing < 0 };
  if (a.alpha != null) opts.alpha = Math.max(0, a.alpha);
  let yoff = 0;
  if (a.state === "work") yoff = Math.round(Math.sin(a.bobPhase) * 1.5 - 1);
  drawSpriteOutlined(ctx, a.info.sprite, a.x, a.y + yoff, 1, opts);

  // working indicator: a small blinking item over the head
  if (a.state === "work" && Math.floor(scene.tick * 3) % 2 === 0) {
    drawSprite(ctx, "star", a.x + 4, a.y - 9, 1, { tint: a.info.pal.P });
  }

  // name tag
  const tag = a.info.tag;
  const w = textWidth(tag, 1);
  const tx = Math.round(a.x + 8 - w / 2);
  const ty = a.y + 17;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(tx - 1, ty - 1, w + 1, 9);
  drawText(ctx, tag, tx, ty, a.state === "done" ? "#888" : a.info.pal.P, 1);

  // result badge
  if (a.state === "done") {
    drawSprite(ctx, a.result === "error" ? "xmark" : "check", a.x + 9, a.y - 2, 1);
  }
}

function drawLink() {
  const lk = scene.link;
  const hop = lk.hop > 0 ? -Math.round(Math.sin((1 - lk.hop / 0.5) * Math.PI) * 4) : 0;
  const bob = Math.round(Math.sin(lk.bob * 3) * 0.6);
  const stepX = lk.step > 0 ? lk.facing * 2 : 0;
  drawSpriteOutlined(ctx, "hero", Math.round(lk.x) + stepX, Math.round(lk.y) + hop + bob, 1, {
    flip: lk.facing < 0,
  });
  // sword swing flash
  if (lk.swing > 0) {
    drawSprite(ctx, "sword", lk.x + (lk.facing < 0 ? -6 : 14), lk.y + 2, 1, { flip: lk.facing < 0 });
  }
}

function drawFloats() {
  for (const f of scene.floats) {
    const a = Math.min(1, f.life / 0.4);
    drawSprite(ctx, f.sprite, Math.round(f.x), Math.round(f.y), 1, {
      alpha: a,
      pal: f.pal,
    });
  }
}

function drawParticles() {
  for (const p of scene.particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max));
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawDialogue() {
  const d = scene.dialogue;
  const bx = 8,
    by = 204,
    bw = VW - 16,
    bh = 30;
  ctx.fillStyle = "#000";
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = "#fcfcfc";
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);

  if (d.speaker) {
    drawText(ctx, d.speaker, bx + 4, by + 4, d.color, 1);
  }
  const shown = d.text.slice(0, Math.floor(d.shown));
  wrapText(ctx, shown, bx + 4, by + 14, bw - 8, "#fcfcfc", 1, 2);
}

function wrapText(ctx, text, x, y, maxW, color, scale, lines = 2) {
  const words = String(text).split(" ");
  let line = "";
  let row = 0;
  const lh = 9;
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + " " + words[i] : words[i];
    if (textWidth(test, scale) > maxW && line) {
      drawText(ctx, line, x, y + row * lh, color, scale);
      row++;
      line = words[i];
      if (row >= lines) {
        line = line.slice(0, 40);
        break;
      }
    } else {
      line = test;
    }
  }
  if (row < lines) drawText(ctx, line, x, y + row * lh, color, scale);
}

function drawBanner() {
  const b = scene.banner;
  if (b.life <= 0) return;
  const alpha = Math.min(1, b.life / 0.4);
  ctx.globalAlpha = alpha;
  const w1 = textWidth(b.text, 2);
  const cx = VW / 2;
  const y = 96;
  ctx.fillStyle = "rgba(0,0,0,0.78)";
  ctx.fillRect(cx - w1 / 2 - 8, y - 6, w1 + 16, b.sub ? 30 : 18);
  ctx.strokeStyle = b.color;
  ctx.strokeRect(cx - w1 / 2 - 8 + 0.5, y - 6 + 0.5, w1 + 16 - 1, (b.sub ? 30 : 18) - 1);
  drawTextShadow(ctx, b.text, cx - w1 / 2, y, b.color, 2);
  if (b.sub) {
    const w2 = textWidth(b.sub, 1);
    drawText(ctx, b.sub, cx - w2 / 2, y + 16, "#fcfcfc", 1);
  }
  ctx.globalAlpha = 1;
}

// ---- HUD ------------------------------------------------------------------
function pad(n, len) {
  let s = String(Math.floor(n));
  while (s.length < len) s = "0" + s;
  return s;
}

function itemBox(x, y, label, item) {
  ctx.fillStyle = "#000";
  ctx.fillRect(x, y, 22, 22);
  ctx.strokeStyle = "#7c7cf0";
  ctx.strokeRect(x + 0.5, y + 0.5, 21, 21);
  drawText(ctx, label, x + 2, y - 9, "#a0a0e0", 1);
  if (item) drawSprite(ctx, item, x + 7, y + 7, 1);
}

function drawHeart(x, y, fill) {
  if (fill >= 1) drawSprite(ctx, "heart", x, y, 1);
  else if (fill <= 0) drawSprite(ctx, "heart_empty", x, y, 1);
  else {
    drawSprite(ctx, "heart", x, y, 1);
    ctx.fillStyle = "#000";
    ctx.fillRect(x + 4, y, 4, 8); // mask right half
    drawSprite(ctx, "heart_empty", x, y, 1);
  }
}

function drawHUD() {
  const hud = scene.hud;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, VW, HUD_H);
  ctx.fillStyle = "#181838";
  ctx.fillRect(0, HUD_H - 3, VW, 3);

  // B / A item boxes
  itemBox(8, 18, "B", hud.bItem);
  itemBox(34, 18, "A", hud.aItem);

  // counters column
  let cx = 64;
  drawSprite(ctx, "rupee", cx, 12, 1);
  drawText(ctx, "X" + pad(hud.tokensShown, 6), cx + 10, 13, "#fcfcfc", 1);
  drawSprite(ctx, "key", cx, 24, 1);
  drawText(ctx, "X" + pad(hud.agents, 3) + " AGENTS", cx + 10, 25, "#fcfcfc", 1);
  drawSprite(ctx, "triforce", cx, 36, 1);
  drawText(ctx, "X" + pad(hud.skills, 3) + " SKILLS", cx + 10, 37, "#fcfcfc", 1);

  // center "map" panel: level + session/project
  const px = 150,
    py = 8,
    pw = 100,
    ph = 40;
  ctx.fillStyle = "#101030";
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = "#5050a0";
  ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
  drawText(ctx, hud.level, px + 4, py + 4, "#fcd800", 1);
  wrapText(ctx, (scene.title || "").toUpperCase(), px + 4, py + 14, pw - 8, "#bcd8ff", 1, 2);
  drawText(ctx, (scene.project || "").toUpperCase().slice(0, 16), px + 4, py + ph - 8, "#7c7cf0", 1);

  // LIFE hearts == remaining session context budget; label pulses when low
  const blinkOn = hud.lowBlink <= 0 || Math.floor(hud.lowBlink * 5) % 2 === 0;
  drawText(ctx, "-LIFE-", 150, py + ph + 2, blinkOn ? "#f86868" : "#fcd800", 1);
  for (let i = 0; i < hud.maxHearts; i++) {
    const fill = Math.round(Math.max(0, Math.min(1, hud.hearts - i)) * 2) / 2;
    drawHeart(HEART_X0 + i * HEART_STEP, py + ph + 1, fill);
  }
}

// ---------------------------------------------------------------------------
// Playback controller
// ---------------------------------------------------------------------------

const engine = {
  mode: "replay",
  events: [],
  idx: 0,
  playing: true,
  speed: 1,
  beat: 0.62, // seconds per event at 1x
  acc: 0,
  liveQueue: [],
  es: null,
};

function loadTimeline(meta, events, contextWindow) {
  resetScene();
  scene.title = meta.title || meta.sessionId || "";
  scene.project = meta.project || "";
  if (contextWindow) scene.hud.ctxWindow = contextWindow;
  engine.events = events || [];
  engine.idx = 0;
  engine.acc = 0;
  engine.playing = true;
  setDialogue("", "#fff", "");
  setBanner("PRESS START", scene.title.toUpperCase().slice(0, 22), "#58d854");
  updateScrub();
  updatePlayBtn();
}

function gotoIndex(n) {
  n = Math.max(0, Math.min(engine.events.length, n));
  if (n < engine.idx) {
    const title = scene.title,
      project = scene.project,
      ctxWindow = scene.hud.ctxWindow;
    resetScene();
    scene.title = title;
    scene.project = project;
    scene.hud.ctxWindow = ctxWindow;
    engine.idx = 0;
  }
  while (engine.idx < n) {
    applyEvent(engine.events[engine.idx], { instant: true });
    engine.idx++;
  }
  engine.acc = 0;
  // a clean settle after seeking: drop transient toasts/effects
  scene.banner.life = 0;
  scene.floats = [];
  scene.particles = [];
  scene.oldman = Math.min(scene.oldman, 0.5);
}

function tickEngine(dt) {
  if (engine.mode === "replay") {
    if (!engine.playing) return;
    engine.acc += dt * engine.speed;
    const spe = engine.beat;
    let guard = 0;
    while (engine.acc >= spe && engine.idx < engine.events.length && guard < 200) {
      applyEvent(engine.events[engine.idx], {});
      engine.idx++;
      engine.acc -= spe;
      guard++;
    }
    if (engine.idx >= engine.events.length) engine.playing = false;
    updateScrub();
  } else {
    // live: drain queue, faster if backed up
    engine.acc += dt;
    const spe = engine.liveQueue.length > 12 ? 0.12 : 0.4;
    let guard = 0;
    while (engine.liveQueue.length && engine.acc >= spe && guard < 200) {
      applyEvent(engine.liveQueue.shift(), {});
      engine.acc -= spe;
      guard++;
    }
  }
}

// ---------------------------------------------------------------------------
// Agent roster subscreen — a movie-credits scroll of every available agent
// (built-in + global + project) with the tools and skills it can reach. Data
// comes from /api/agents; agents/skills used in the loaded quest are starred.
// ---------------------------------------------------------------------------

const menu = {
  open: false,
  paused: false,
  scroll: 0, // px scrolled up from the start
  speed: 20, // px / second
  catalog: null, // { agents, skills, repoPath } from /api/agents
  reel: null, // { rows, contentH } laid-out render rows
  project: "",
};

async function loadCatalog(project) {
  menu.catalog = null;
  menu.reel = null;
  menu.project = project;
  try {
    const r = await api.agents(project);
    if (menu.project === project) {
      menu.catalog = r;
      menu.reel = null; // force a rebuild with fresh data
    }
  } catch (e) {
    if (menu.project === project) menu.catalog = { agents: [], skills: [], error: e.message };
  }
}

// What ran in the currently-loaded quest (for the ★ highlights).
function computeUsage() {
  const agents = new Map();
  const skills = new Map();
  const list = engine.mode === "live" ? [] : engine.events;
  for (const ev of list) {
    if (ev.kind === "agent") agents.set(ev.agentType, (agents.get(ev.agentType) || 0) + 1);
    else if (ev.kind === "skill") skills.set(ev.skill, (skills.get(ev.skill) || 0) + 1);
  }
  return { agents, skills };
}

// Lay the whole reel out into a flat list of rows, each drawn at a screen-y.
function buildReel() {
  const rows = [];
  let top = 0;
  const cx = VW / 2;
  const push = (h, draw) => {
    rows.push({ top, h, draw });
    top += h;
  };
  const gap = (h) => {
    top += h;
  };
  const cen = (text, scale) => Math.round(cx - textWidth(text, scale) / 2);
  const line = (text, scale, color, extra = 3) =>
    push(scale * 7 + extra, (sy) => drawText(ctx, text, cen(text, scale), sy, color, scale));
  const shadowLine = (text, scale, color, extra = 4) =>
    push(scale * 7 + extra, (sy) => drawTextShadow(ctx, text, cen(text, scale), sy, color, scale));
  const divider = (color = "#3a3a6a") =>
    push(7, (sy) => {
      ctx.fillStyle = color;
      ctx.fillRect(40, sy + 2, VW - 80, 1);
    });
  const wrapCentered = (text, color, scale = 1, maxW = VW - 36, maxLines = 3) => {
    const words = String(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let ln = "";
    for (const w of words) {
      const test = ln ? ln + " " + w : w;
      if (textWidth(test, scale) > maxW && ln) {
        lines.push(ln);
        ln = w;
        if (lines.length >= maxLines) break;
      } else ln = test;
    }
    if (ln && lines.length < maxLines) lines.push(ln);
    for (const l of lines) line(l, scale, color, 2);
  };
  const iconRow = (icons, step = 10, h = 11) =>
    push(h, (sy) => {
      let x = Math.round(cx - (icons.length * step) / 2);
      for (const ic of icons) {
        drawSprite(ctx, ic, x, sy, 1);
        x += step;
      }
    });
  // a centered "[icon] LABEL" row
  const iconLabel = (icon, label, color, h = 11) =>
    push(h, (sy) => {
      const w = textWidth(label, 1) + 11;
      const x = Math.round(cx - w / 2);
      drawSprite(ctx, icon, x, sy, 1);
      drawText(ctx, label, x + 11, sy + 1, color, 1);
    });

  const cat = menu.catalog;

  // ---- title card ----
  gap(8);
  shadowLine("AGENT QUEST", 2, "#fcd800");
  line("PARTY ROSTER", 1, "#bcd8ff", 4);
  if (scene.project) line(scene.project.toUpperCase().slice(0, 28), 1, "#7c7cf0", 4);

  if (!cat) {
    gap(20);
    line("LOADING ROSTER…", 1, "#9a9ad0");
    menu.reel = { rows, contentH: top };
    return;
  }
  if (cat.error) {
    gap(16);
    line("COULDN'T LOAD ROSTER", 1, "#f86868");
    wrapCentered(cat.error, "#9a9ad0");
    menu.reel = { rows, contentH: top };
    return;
  }

  const usage = computeUsage();
  line(cat.agents.length + " AGENTS  ·  " + cat.skills.length + " SKILLS", 1, "#9a9ad0", 6);
  divider("#5050a0");
  gap(6);

  // ---- agents ----
  let lastSource = null;
  for (const a of cat.agents) {
    const info = agentInfo(a.name);
    if (a.source !== lastSource) {
      lastSource = a.source;
      const lbl =
        a.source === "project"
          ? "— PROJECT AGENTS —"
          : a.source === "global"
          ? "— GLOBAL AGENTS —"
          : "— BUILT-IN AGENTS —";
      gap(4);
      line(lbl, 1, "#fcd800", 6);
      gap(2);
    }

    const name = a.name.toUpperCase();
    const nameScale = textWidth(name, 2) <= VW - 44 ? 2 : 1;
    push(nameScale * 7 + 6, (sy) => {
      const nx = cen(name, nameScale);
      drawSpriteOutlined(ctx, info.sprite, Math.max(2, nx - 22), sy - 4, 1, { pal: info.pal });
      drawTextShadow(ctx, name, nx, sy, info.pal.P, nameScale);
    });

    const sub =
      info.role + "  ·  " + a.source.toUpperCase() + (a.model ? "  ·  " + a.model.toUpperCase() : "");
    line(sub, 1, "#a0a0e0", 4);

    const ran = usage.agents.get(a.name);
    if (ran) line("★ RAN ×" + ran + " THIS QUEST", 1, "#fcd800", 4);

    if (a.description) wrapCentered(a.description, "#8a8ac0", 1, VW - 32, 2);

    // tools as item icons
    const ti = toolIcons(a.tools);
    line(ti.all ? "TOOLS — ALL" : "TOOLS", 1, "#68f8d8", 3);
    iconRow(ti.icons);

    // skills the agent can reach — omit the field entirely when there are none
    if (agentCanUseSkills(a.tools) && cat.skills.length)
      iconLabel("triforce", "SKILLS ×" + cat.skills.length, "#68f8d8");

    gap(6);
    divider();
    gap(6);
  }

  // ---- skills section ----
  gap(6);
  shadowLine("SKILLS", 2, "#68f8d8");
  gap(4);
  if (!cat.skills.length) {
    line("NONE INSTALLED", 1, "#6c6c8c");
  } else {
    for (const s of cat.skills) {
      const nm = s.name.toUpperCase();
      const ran = usage.skills.get(s.name) || usage.skills.get(s.name.toLowerCase());
      iconLabel("triforce", ran ? nm + " ★" : nm, ran ? "#fcd800" : "#9ad8ff");
      line(s.source.toUpperCase(), 1, "#5c5c8c", 3);
      if (s.description) wrapCentered(s.description, "#7a7a9c", 1, VW - 32, 2);
      gap(5);
    }
  }

  // ---- item legend ----
  gap(6);
  divider("#5050a0");
  line("— ITEM KEY —", 1, "#fcd800", 6);
  for (const c of ["build", "search", "bomb", "scroll", "mcp", "quest", "agent", "skill"]) {
    iconLabel(ICON_FOR_CAT[c], CAT_LABEL[c], "#cfcfe0");
  }

  gap(10);
  line("▲ AGENT QUEST ▲", 1, "#58d854", 6);
  gap(24);

  menu.reel = { rows, contentH: top };
}

function updateMenu(dt) {
  if (!menu.reel) buildReel();
  const wrap = menu.reel.contentH + VH + 8;
  if (!menu.paused) menu.scroll += menu.speed * dt;
  if (menu.scroll >= wrap) menu.scroll -= wrap;
  if (menu.scroll < 0) menu.scroll += wrap;
}

function renderMenu() {
  ctx.fillStyle = "#05050a";
  ctx.fillRect(0, 0, VW, VH);
  if (!menu.reel) buildReel();
  for (const row of menu.reel.rows) {
    const sy = Math.round(VH - menu.scroll + row.top);
    if (sy > VH || sy + row.h < 0) continue;
    row.draw(sy);
  }
  // fixed footer hint
  const h = 12;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, VH - h, VW, h);
  ctx.fillStyle = "#181838";
  ctx.fillRect(0, VH - h, VW, 1);
  const hint = menu.paused
    ? "PAUSED  +/- SPEED  M/ESC CLOSE"
    : "+/- SPEED  SPACE PAUSE  M/ESC CLOSE";
  drawText(ctx, hint, Math.round(VW / 2 - textWidth(hint, 1) / 2), VH - h + 3, "#7c7cf0", 1);
}

function openMenu() {
  menu.open = true;
  menu.scroll = 0;
  menu.reel = null; // rebuild with the latest catalog + usage
  buildReel();
}
function closeMenu() {
  menu.open = false;
}
function toggleMenu() {
  if (menu.open) closeMenu();
  else openMenu();
}

// ---------------------------------------------------------------------------
// ALL-projects dashboard — a cross-project overview that polls /api/overview
// and drills into a project's live overworld on click.
// ---------------------------------------------------------------------------

const dash = {
  open: false,
  data: null,
  rows: [],
  hoverId: null,
  pollTimer: null,
  t: 0,
  prevMode: "replay",
};

async function fetchOverview() {
  try {
    dash.data = await api.overview();
  } catch (e) {
    dash.data = { error: e.message, projects: [] };
  }
}

function openDash() {
  if (dash.open) return;
  dash.prevMode = engine.mode;
  dash.open = true;
  dash.t = 0;
  dash.data = null;
  fetchOverview();
  dash.pollTimer = setInterval(fetchOverview, 3000);
}

function closeDash() {
  dash.open = false;
  dash.hoverId = null;
  canvas.style.cursor = "";
  if (dash.pollTimer) {
    clearInterval(dash.pollTimer);
    dash.pollTimer = null;
  }
}

// The project <select> is populated once at boot; a project that became active
// afterward has no option, so add one (from dashboard data) before selecting it
// — otherwise the assignment is a silent no-op and we'd watch the wrong project.
function ensureProjectOption(id) {
  if ([...projectSel.options].some((o) => o.value === id)) return;
  const p = ((dash.data && dash.data.projects) || []).find((x) => x.id === id) || { id, name: id };
  const o = document.createElement("option");
  o.value = p.id;
  o.textContent = `${p.name} (live)`;
  projectSel.appendChild(o);
}

function drillInto(projectId) {
  closeDash();
  el("modeAll").classList.remove("on");
  el("modeReplay").classList.remove("on");
  el("modeLive").classList.add("on");
  transport.classList.add("hidden");
  sessionWrap.style.opacity = 0.4;
  sessionSel.disabled = true;
  ensureProjectOption(projectId);
  projectSel.value = projectId;
  loadCatalog(projectId);
  engine.mode = "live";
  startLive();
}

function fmtAgo(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return s + "S AGO";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "M AGO";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "H AGO";
  return Math.floor(h / 24) + "D AGO";
}

function dashCenter(text, y, color, scale = 1) {
  drawText(ctx, text, Math.round(VW / 2 - textWidth(text, scale) / 2), y, color, scale);
}

function dashFooter() {
  const h = 12;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, VH - h, VW, h);
  ctx.fillStyle = "#181838";
  ctx.fillRect(0, VH - h, VW, 1);
  const hint = "CLICK A PROJECT  ·  ESC BACK";
  drawText(ctx, hint, Math.round(VW / 2 - textWidth(hint, 1) / 2), VH - h + 3, "#7c7cf0", 1);
}

function drawProjectRow(p, y, h, now) {
  const hover = dash.hoverId === p.id;
  ctx.fillStyle = hover ? "#1c1c3c" : "#0e0e1e";
  ctx.fillRect(6, y, VW - 12, h - 2);
  ctx.strokeStyle = p.active ? "#f83838" : "#2a2a4a";
  ctx.strokeRect(6.5, y + 0.5, VW - 13, h - 3);

  // blinking LIVE dot
  if (p.active && Math.floor(dash.t * 2) % 2 === 0) {
    ctx.fillStyle = "#f83838";
    ctx.fillRect(12, y + 6, 5, 5);
  }
  drawText(ctx, (p.name || p.id).toUpperCase().slice(0, 15), 22, y + 4, p.active ? "#fcfcfc" : "#8a8ac0", 1);

  // running-agent sprites (cap at 5, then +N)
  let x = 120;
  const agents = p.runningAgents || [];
  for (let i = 0; i < Math.min(agents.length, 5); i++) {
    const info = agentInfo(agents[i].agentType);
    drawSpriteOutlined(ctx, info.sprite, x, y + 2, 1, { pal: info.pal });
    x += 11;
  }
  if (agents.length > 5) drawText(ctx, "+" + (agents.length - 5), x + 1, y + 4, "#fcd800", 1);

  // running count
  if (p.runningCount > 0) {
    drawSprite(ctx, "key", VW - 58, y + 3, 1);
    drawText(ctx, "X" + p.runningCount, VW - 47, y + 4, "#fcd800", 1);
  }

  // second line: status + age
  drawText(ctx, p.active ? "LIVE" : "IDLE", 22, y + 12, p.active ? "#f86868" : "#5c5c8c", 1);
  const ago = fmtAgo(now - p.lastModified);
  drawText(ctx, ago, VW - 12 - textWidth(ago, 1), y + 12, "#6c6c8c", 1);
}

function updateDash(dt) {
  dash.t += dt;
}

function renderDash() {
  ctx.fillStyle = "#05050a";
  ctx.fillRect(0, 0, VW, VH);
  dashCenter("ALL PROJECTS", 6, "#fcd800", 2);
  dash.rows = [];
  const data = dash.data;
  if (!data) {
    dashCenter("LOADING…", 120, "#9a9ad0");
    dashFooter();
    return;
  }
  if (data.error) {
    dashCenter("OVERVIEW ERROR", 110, "#f86868");
    dashCenter(String(data.error).slice(0, 38), 122, "#9a9ad0");
    dashFooter();
    return;
  }
  const projects = [...(data.projects || [])].sort(
    (a, b) => b.active - a.active || b.lastModified - a.lastModified
  );
  if (!projects.length) {
    dashCenter("NO PROJECTS FOUND", 120, "#6c6c8c");
    dashFooter();
    return;
  }
  const now = data.now || Date.now();
  let y = 26;
  const rowH = 22;
  for (const p of projects) {
    if (y + rowH > VH - 16) break;
    drawProjectRow(p, y, rowH, now);
    dash.rows.push({ y0: y, y1: y + rowH, projectId: p.id });
    y += rowH;
  }
  dashFooter();
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------

let last = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  if (dash.open) {
    updateDash(dt);
    renderDash();
  } else if (menu.open) {
    updateMenu(dt);
    renderMenu();
  } else {
    tickEngine(dt);
    update(dt);
    render();
  }
  updateStatus();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// Canvas scaling (integer pixel scale to fit the stage)
// ---------------------------------------------------------------------------
function fitCanvas() {
  const stage = document.getElementById("stage");
  const pad = 20;
  const sx = (stage.clientWidth - pad) / VW;
  const sy = (stage.clientHeight - pad) / VH;
  let scale = Math.max(1, Math.min(sx, sy));
  scale = scale >= 2 ? Math.floor(scale) : scale; // integer when big enough
  canvas.style.width = VW * scale + "px";
  canvas.style.height = VH * scale + "px";
}
window.addEventListener("resize", fitCanvas);

// ---------------------------------------------------------------------------
// DOM wiring
// ---------------------------------------------------------------------------
const el = (id) => document.getElementById(id);
const projectSel = el("projectSel");
const sessionSel = el("sessionSel");
const transport = el("transport");
const sessionWrap = el("sessionWrap");

let projects = [];

async function boot() {
  resetScene();
  fitCanvas();
  requestAnimationFrame(frame);

  try {
    const r = await api.projects();
    projects = r.projects || [];
  } catch (e) {
    setStatus("Cannot reach server: " + e.message);
  }
  projectSel.innerHTML = "";
  for (const p of projects) {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = `${p.name} (${p.sessions})`;
    projectSel.appendChild(o);
  }
  // default to cfsgateway if present
  const def = projects.find((p) => /cfsgateway/i.test(p.name)) || projects[0];
  if (def) {
    projectSel.value = def.id;
    await onProjectChange();
  } else {
    setStatus("No Claude Code projects found.");
  }
}

async function onProjectChange() {
  const project = projectSel.value;
  loadCatalog(project); // fire-and-forget; roster reads it lazily
  if (engine.mode === "live") {
    startLive();
    return;
  }
  setStatus("Loading sessions…");
  let sessions = [];
  try {
    const r = await api.sessions(project);
    sessions = r.sessions || [];
  } catch (e) {
    setStatus("Failed to list sessions: " + e.message);
    return;
  }
  // sort: most agent activity first (best demos), then recency
  sessions.sort((a, b) => b.agents + b.skills * 3 - (a.agents + a.skills * 3));
  sessionSel.innerHTML = "";
  for (const sn of sessions.slice(0, 80)) {
    const o = document.createElement("option");
    o.value = sn.id;
    const t = (sn.title || sn.id).slice(0, 40);
    o.textContent = `${sn.agents}A/${sn.skills}S · ${t}`;
    sessionSel.appendChild(o);
  }
  if (sessions.length) {
    sessionSel.value = sessions[0].id;
    await loadSelectedSession();
  } else {
    setStatus("No sessions in this project.");
  }
}

async function loadSelectedSession() {
  const project = projectSel.value;
  const session = sessionSel.value;
  setStatus("Loading quest…");
  try {
    const r = await api.timeline(project, session);
    loadTimeline(r.meta, r.events, r.contextWindow);
    setStatus("Loaded " + (r.events?.length || 0) + " events.");
  } catch (e) {
    setStatus("Failed to load session: " + e.message);
  }
}

function startLive() {
  stopLive();
  engine.mode = "live";
  engine.liveQueue = [];
  loadCatalog(projectSel.value);
  resetScene();
  scene.project = projectSel.options[projectSel.selectedIndex]?.textContent || "";
  setBanner("LIVE MODE", "WATCHING ACTIVE SESSION", "#f83838");
  setStatus("Connecting to live stream…");
  engine.es = openLive(projectSel.value, {
    onSession: (d) => {
      // jump to current state, then animate new events as they arrive
      resetScene();
      scene.title = d.meta?.title || "";
      scene.liveSessionId = d.meta?.sessionId || null; // for "resume current" sends
      scene.project = d.meta?.project || projects.find((p) => p.id === projectSel.value)?.name || "";
      if (d.contextWindow) scene.hud.ctxWindow = d.contextWindow;
      for (const ev of d.events || []) applyEvent(ev, { instant: true });
      if (d.outputTokens) scene.hud.tokens = d.outputTokens;
      setStatus("LIVE · " + (scene.title || "active session") + " · " + (d.events?.length || 0) + " events");
    },
    onEvents: (d) => {
      if (d.contextWindow) scene.hud.ctxWindow = d.contextWindow;
      for (const ev of d.events || []) engine.liveQueue.push(ev);
      if (d.outputTokens) scene.hud.tokens = Math.max(scene.hud.tokens, d.outputTokens);
    },
    onIdle: () => setStatus("LIVE · waiting for an active session…"),
    onError: () => setStatus("LIVE · connection lost, retrying…"),
  });
}

function stopLive() {
  if (engine.es) {
    engine.es.close();
    engine.es = null;
  }
}

function setMode(mode) {
  if (mode === "all") {
    if (dash.open) return;
    el("modeReplay").classList.remove("on");
    el("modeLive").classList.remove("on");
    el("modeAll").classList.add("on");
    openDash();
    return;
  }
  // normal mode (also the path back out of the dashboard)
  if (dash.open) closeDash();
  el("modeAll").classList.remove("on");
  el("modeReplay").classList.toggle("on", mode === "replay");
  el("modeLive").classList.toggle("on", mode === "live");
  if (mode === engine.mode) return;
  engine.mode = mode;
  transport.classList.toggle("hidden", mode === "live");
  sessionWrap.style.opacity = mode === "live" ? 0.4 : 1;
  sessionSel.disabled = mode === "live";
  if (mode === "live") startLive();
  else {
    stopLive();
    onProjectChange();
  }
}

// transport buttons
function updatePlayBtn() {
  el("btnPlay").textContent = engine.playing ? "⏸" : "▶";
}
function updateScrub() {
  const scrub = el("scrub");
  scrub.max = Math.max(1, engine.events.length);
  scrub.value = engine.idx;
}
let statusT = 0;
function updateStatus() {
  if (engine.mode === "replay") {
    el("stRight").textContent = `${engine.idx}/${engine.events.length} · ${engine.speed}×`;
  } else {
    el("stRight").textContent = `LIVE · queue ${engine.liveQueue.length}`;
  }
}
function setStatus(t) {
  el("stStatus").textContent = t;
}

// events
projectSel.addEventListener("change", onProjectChange);
sessionSel.addEventListener("change", loadSelectedSession);
el("modeReplay").addEventListener("click", () => setMode("replay"));
el("modeLive").addEventListener("click", () => setMode("live"));
el("btnPlay").addEventListener("click", () => {
  if (engine.idx >= engine.events.length) gotoIndex(0);
  engine.playing = !engine.playing;
  updatePlayBtn();
});
el("btnRestart").addEventListener("click", () => {
  gotoIndex(0);
  engine.playing = true;
  updatePlayBtn();
});
el("speedSel").addEventListener("change", (e) => {
  engine.speed = parseFloat(e.target.value);
});
el("scrub").addEventListener("input", (e) => {
  gotoIndex(parseInt(e.target.value, 10));
});
el("btnMute").addEventListener("click", () => {
  const on = !audio.isEnabled();
  audio.setEnabled(on);
  el("btnMute").textContent = on ? "🔊" : "🔇";
  if (on) audio.SFX.item(); // confirmation fanfare so you know sound is live
});

// Agent roster subscreen: button, keyboard, and wheel-scrub.
el("btnMenu").addEventListener("click", toggleMenu);
window.addEventListener("keydown", (e) => {
  const tag = (document.activeElement && document.activeElement.tagName) || "";
  if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
  if (e.key === "m" || e.key === "M") {
    toggleMenu();
    e.preventDefault();
    return;
  }
  if (dash.open) {
    if (e.key === "Escape") {
      setMode(dash.prevMode || "replay");
      e.preventDefault();
    }
    return;
  }
  if (!menu.open) return;
  if (e.key === "Escape") {
    closeMenu();
    e.preventDefault();
  } else if (e.key === "ArrowUp") {
    menu.speed = Math.min(120, menu.speed + 6);
    e.preventDefault();
  } else if (e.key === "ArrowDown") {
    menu.speed = Math.max(4, menu.speed - 6);
    e.preventDefault();
  } else if (e.key === "+" || e.key === "=") {
    menu.speed = Math.min(120, menu.speed + 6);
    e.preventDefault();
  } else if (e.key === "-" || e.key === "_") {
    menu.speed = Math.max(4, menu.speed - 6);
    e.preventDefault();
  } else if (e.key === " ") {
    menu.paused = !menu.paused;
    e.preventDefault();
  }
});
canvas.addEventListener(
  "wheel",
  (e) => {
    if (!menu.open) return;
    menu.scroll += e.deltaY * 0.5;
    e.preventDefault();
  },
  { passive: false }
);

// --- Send-command bar -------------------------------------------------------
const cmdInput = el("cmdInput");
const cmdSend = el("cmdSend");
const cmdTarget = el("cmdTarget");
let cmdMode = "new"; // "new" | "resume"

cmdTarget.addEventListener("click", () => {
  cmdMode = cmdMode === "new" ? "resume" : "new";
  cmdTarget.textContent = cmdMode === "new" ? "NEW" : "RESUME";
  cmdTarget.classList.toggle("on", cmdMode === "resume");
});

async function submitCommand() {
  const prompt = cmdInput.value.trim();
  if (!prompt) return;
  const project = projectSel.value;
  if (!project) {
    setStatus("Pick a project first.");
    return;
  }
  const opts = {};
  if (cmdMode === "resume") {
    const sid = engine.mode === "live" ? scene.liveSessionId : sessionSel.value;
    if (!sid) {
      setStatus(
        engine.mode === "live"
          ? "Live session not identified yet — wait a moment, then retry."
          : "No session to resume — switch to NEW or pick a session."
      );
      return;
    }
    opts.resume = sid;
  }
  cmdInput.disabled = true;
  cmdSend.disabled = true;
  setStatus("Sending command…");
  try {
    const r = await api.run(project, prompt, opts);
    cmdInput.value = "";
    audio.SFX.prompt && audio.SFX.prompt();
    setStatus((opts.resume ? "Resuming session" : "New run started") + " — watching LIVE…");
    // force LIVE on this project; close the dashboard first so the run is visible
    if (dash.open) closeDash();
    el("modeAll").classList.remove("on");
    if (engine.mode === "live") startLive();
    else setMode("live");
    if (r && r.runId) checkRunStarted(r.runId); // surface async spawn failures
  } catch (e) {
    setStatus("Command failed: " + e.message);
  } finally {
    cmdInput.disabled = false;
    cmdSend.disabled = false;
  }
}

// A spawn failure (e.g. `claude` not on PATH) surfaces only via the child
// 'error' event server-side, so /api/run still returns 200. Poll once to catch it.
async function checkRunStarted(runId) {
  setTimeout(async () => {
    try {
      const { runs } = await api.runs();
      const rec = (runs || []).find((x) => x.runId === runId);
      if (rec && rec.status === "error") {
        setStatus("Run failed to start: " + String(rec.errorMsg || rec.stderrTail || "spawn error").slice(0, 90));
      } else if (rec && rec.status === "exited" && rec.exitCode) {
        setStatus("Run ended early (exit " + rec.exitCode + ")" + (rec.stderrTail ? ": " + rec.stderrTail.slice(0, 60) : ""));
      }
    } catch {}
  }, 2000);
}

cmdSend.addEventListener("click", submitCommand);
cmdInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    submitCommand();
  }
});

// --- Dashboard (ALL mode) wiring + canvas hit-testing -----------------------
el("modeAll").addEventListener("click", () => {
  if (dash.open) setMode(dash.prevMode || "replay");
  else setMode("all");
});

function canvasToVirtual(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (VW / r.width), y: (e.clientY - r.top) * (VH / r.height) };
}
canvas.addEventListener("click", (e) => {
  if (!dash.open) return;
  const { y } = canvasToVirtual(e);
  for (const row of dash.rows) {
    if (y >= row.y0 && y < row.y1) {
      drillInto(row.projectId);
      return;
    }
  }
});
canvas.addEventListener("mousemove", (e) => {
  if (!dash.open) return;
  const { y } = canvasToVirtual(e);
  let id = null;
  for (const row of dash.rows) {
    if (y >= row.y0 && y < row.y1) {
      id = row.projectId;
      break;
    }
  }
  dash.hoverId = id;
  canvas.style.cursor = id ? "pointer" : "";
});

boot();
