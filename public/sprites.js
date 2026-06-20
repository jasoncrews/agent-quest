// sprites.js — hand-authored pixel sprites + a tiny drawing kit.
// Sprites are grids of single-char palette keys ('.' = transparent).
// Characters can be recolored at draw time (NES-style palette swaps).

export const PAL = {
  o: "#101010", // outline / black
  k: "#f8b870", // skin
  h: "#883800", // hair (brown)
  b: "#5a2d00", // boots / dark brown
  w: "#fcfcfc", // white
  e: "#101010", // eye
  r: "#d82800", // red
  R: "#fc6868", // light red
  g: "#00a800", // green
  G: "#58d854", // light green
  y: "#fcd800", // gold / yellow
  Y: "#fcfca0", // light gold
  c: "#c8c8c8", // silver
  P: "#3cbcfc", // primary (overridden per agent)
  S: "#0078f8", // secondary (overridden per agent)
  t: "#a04000", // trunk
  m: "#7c7c7c", // stone
  M: "#bcbcbc", // light stone
  d: "#006800", // dark green
};

// --- Characters (16x16) ----------------------------------------------------

const HERO = [
  "................",
  "....gggggg......",
  "...gggggggg.....",
  "...ghhhhhhg.....",
  "...hkkkkkkh.....",
  "...hkekkekh.....",
  "...hkkkkkkh.....",
  "....kkkkkk......",
  "..ggggggggg.....",
  ".kgggggggggk....",
  ".kggSSSSggggk...",
  "..bgggggggb.....",
  "...gggggggg.....",
  "...ggg..ggg.....",
  "...bbb..bbb.....",
  "...bb....bb.....",
];

const NPC = [
  "................",
  "....hhhhhh......",
  "...hhhhhhhh.....",
  "...hkkkkkkh.....",
  "...hkekkekh.....",
  "...hkkkkkkh.....",
  "....kkkkkk......",
  "...PPPPPPPP.....",
  "..kPPPPPPPPk....",
  "..kPSSSSSSPk....",
  "..kPSSSSSSPk....",
  "..bPPPPPPPPb....",
  "...PPPPPPPP.....",
  "...PPP..PPP.....",
  "...bbb..bbb.....",
  "...bb....bb.....",
];

const WIZARD = [
  ".......P........",
  "......PPP.......",
  "......PPP.......",
  ".....PPPPP......",
  "....PPPPPPP.....",
  "....kkkkkk......",
  "....kekkek......",
  "....wwwwww......",
  "...PwwwwwwP.....",
  "..PPwwwwwwPP....",
  "..PPPSSSSPPP....",
  "..PPPPPPPPPP....",
  "..PPPPPPPPPP....",
  "...PPPPPPPP.....",
  "...PPPPPPPP.....",
  "...bb....bb.....",
];

const CRITTER = [
  "................",
  "................",
  "....PPPPPP......",
  "...PPPPPPPP.....",
  "..PPPPPPPPPP....",
  "..PwePPPPewP....",
  "..PPPPPPPPPP....",
  "..PPSSSSSSPP....",
  "..PPPPPPPPPP....",
  "..PPPPPPPPPP....",
  "...PPPPPPPP.....",
  "..b.b.bb.b.b....",
  "................",
  "................",
  "................",
  "................",
];

const KNIGHT = [
  "................",
  "....mmmmmm......",
  "...mMMMMMMm.....",
  "...mMkkkkMm.....",
  "...mMekkeMm.....",
  "...mMkkkkMm.....",
  "....MMMMMM......",
  "...PPPPPPPP.....",
  "..mPPPPPPPPm....",
  "..cPSSSSSSPc....",
  "..cPSSSSSSPc....",
  "..mPPPPPPPPm....",
  "...PPPPPPPP.....",
  "...PPP..PPP.....",
  "...mmm..mmm.....",
  "...mm....mm.....",
];

const OLDMAN = [
  ".....mmmm.......",
  "....mmmmmm......",
  "....mkkkkm......",
  "....keekek......",
  "....kkkkkk......",
  "....wwwwww......",
  "...wwwwwwww.....",
  "..rwwwwwwwwr....",
  "..rrwwwwwwrr....",
  "..rrwwwwwwrr....",
  "..rrrwwwwrrr....",
  "..rrrrrrrrrr....",
  "...rrrrrrrr.....",
  "...rrrrrrrr.....",
  "...rr....rr.....",
  "...mm....mm.....",
];

// --- Items (8x8) -----------------------------------------------------------

const HEART = [
  ".rr..rr.",
  "rRRrrRRr",
  "rRRRRRRr",
  "rRRRRRRr",
  ".rRRRRr.",
  "..rRRr..",
  "...rr...",
  "........",
];
const HEART_EMPTY = [
  ".oo..oo.",
  "o..oo..o",
  "o......o",
  "o......o",
  ".o....o.",
  "..o..o..",
  "...oo...",
  "........",
];
const RUPEE = [
  "...gg...",
  "..gGGg..",
  ".gGGGGg.",
  "gGGGGGGg",
  ".gGGGGg.",
  "..gGGg..",
  "...gg...",
  "........",
];
const KEY = [
  "..yyy...",
  ".y...y..",
  ".y...y..",
  "..yyy...",
  "...y....",
  "...yy...",
  "...y....",
  "...yy...",
];
const SWORD = [
  "...c....",
  "...c....",
  "..ccc...",
  "..ccc...",
  ".yyyyy..",
  "...b....",
  "...b....",
  "...b....",
];
const BOMB = [
  ".....yr.",
  "....y...",
  "..ooo...",
  ".ooooo..",
  ".oowoo..",
  ".ooooo..",
  "..ooo...",
  "........",
];
const LANTERN = [
  "...r....",
  "..ryr...",
  "..yyy...",
  "...y....",
  "..ccc...",
  "..c.c...",
  "..ccc...",
  "........",
];
const SCROLL = [
  ".oooooo.",
  ".owwwwo.",
  ".owrrwo.",
  ".owwwwo.",
  ".owrrwo.",
  ".owwwwo.",
  ".oooooo.",
  "........",
];
const TRIFORCE = [
  "...yy...",
  "..yYYy..",
  ".yYYYYy.",
  "yYYYYYYy",
  "yYy..yYy",
  "yy....yy",
  "........",
  "........",
];
const WAND = [
  "...y....",
  ".y.y.y..",
  "..yyy...",
  "yyYYYyy.",
  "..yyy...",
  ".y.y.y..",
  "...y....",
  "........",
];
const MAPI = [
  ".oooooo.",
  ".owowwo.",
  ".owwrwo.",
  ".owrwwo.",
  ".owwwwo.",
  ".owwowo.",
  ".oooooo.",
  "........",
];
const CHECK = [
  "......g.",
  ".....gg.",
  "g...gg..",
  "gg.gg...",
  ".ggg....",
  "..g.....",
  "........",
  "........",
];
const XMARK = [
  "r.....r.",
  ".r...r..",
  "..r.r...",
  "...r....",
  "..r.r...",
  ".r...r..",
  "r.....r.",
  "........",
];
const STAR = [
  "...y....",
  "...y....",
  "yyyYyyy.",
  ".yYYYy..",
  "..yYy...",
  ".yy.yy..",
  ".y...y..",
  "........",
];

// --- Scenery ---------------------------------------------------------------

const TREE = [
  "...gggg.....",
  "..gggggg....",
  ".gggGggggg..",
  ".ggggggggg..",
  "gggggGggggg.",
  "ggggggggggg.",
  ".gggggGgggg.",
  ".ggggggggg..",
  "..ggg ggg...",
  "....tt......",
  "....tt......",
  "...tttt.....",
];
const BUSH = [
  ".gggggg.",
  "gggGgggg",
  "ggggggGg",
  "gggGgggg",
  "ggggggGg",
  ".gggggg.",
  "........",
  "........",
];
const ROCK = [
  "..mmmm..",
  ".mMMMMm.",
  "mMMMMMMm",
  "mMMmMMMm",
  "mMMMMMMm",
  ".mmmmmm.",
  "........",
  "........",
];
const FLOWER = [
  "........",
  "..r.r...",
  ".ryr....",
  "..r.r...",
  "...g....",
  "..ggg...",
  "...g....",
  "........",
];
const CAVE = [
  "mmmmmmmmmmmmmmmm",
  "mMMMMMMMMMMMMMMm",
  "mMMmmmmmmmmmmMMm",
  "mMmmoooooooommMm",
  "mMmoooooooooomMm",
  "mMmoooooooooomMm",
  "mMmoooooooooomMm",
  "mMmoooooooooomMm",
  "mMmoooooooooomMm",
  "mMmoooooooooomMm",
  "mMmoooooooooomMm",
  "mMmoooooooooomMm",
  "mmmoooooooooommm",
  "oooooooooooooooo",
  "................",
  "................",
];

export const SPR = {
  hero: { w: 16, h: 16, rows: HERO },
  npc: { w: 16, h: 16, rows: NPC },
  wizard: { w: 16, h: 16, rows: WIZARD },
  critter: { w: 16, h: 16, rows: CRITTER },
  knight: { w: 16, h: 16, rows: KNIGHT },
  oldman: { w: 16, h: 16, rows: OLDMAN },
  heart: { w: 8, h: 8, rows: HEART },
  heart_empty: { w: 8, h: 8, rows: HEART_EMPTY },
  rupee: { w: 8, h: 8, rows: RUPEE },
  key: { w: 8, h: 8, rows: KEY },
  sword: { w: 8, h: 8, rows: SWORD },
  bomb: { w: 8, h: 8, rows: BOMB },
  lantern: { w: 8, h: 8, rows: LANTERN },
  scroll: { w: 8, h: 8, rows: SCROLL },
  triforce: { w: 8, h: 8, rows: TRIFORCE },
  wand: { w: 8, h: 8, rows: WAND },
  map: { w: 8, h: 8, rows: MAPI },
  check: { w: 8, h: 8, rows: CHECK },
  xmark: { w: 8, h: 8, rows: XMARK },
  star: { w: 8, h: 8, rows: STAR },
  tree: { w: 12, h: 12, rows: TREE },
  bush: { w: 8, h: 8, rows: BUSH },
  rock: { w: 8, h: 8, rows: ROCK },
  flower: { w: 8, h: 8, rows: FLOWER },
  cave: { w: 16, h: 16, rows: CAVE },
};

// --- Drawing ---------------------------------------------------------------

export function drawSprite(ctx, name, x, y, scale = 1, opts = {}) {
  const spr = SPR[name];
  if (!spr) return;
  const pal = opts.pal ? { ...PAL, ...opts.pal } : PAL;
  const { rows, w, h } = spr;
  const flip = opts.flip;
  if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
  for (let r = 0; r < h; r++) {
    const row = rows[r] || "";
    for (let c = 0; c < w; c++) {
      const ch = row[c];
      if (!ch || ch === ".") continue;
      const color = opts.tint || pal[ch];
      if (!color) continue;
      const cc = flip ? w - 1 - c : c;
      ctx.fillStyle = color;
      ctx.fillRect(x + cc * scale, y + r * scale, scale, scale);
    }
  }
  if (opts.alpha != null) ctx.globalAlpha = 1;
}

// Draw a black 1px silhouette behind a sprite so characters separate from
// the grass. Cheap 4-direction offset outline.
export function drawSpriteOutlined(ctx, name, x, y, scale = 1, opts = {}) {
  const s = scale;
  const sil = { ...opts, tint: opts.outlineColor || "#101010" };
  drawSprite(ctx, name, x - s, y, scale, sil);
  drawSprite(ctx, name, x + s, y, scale, sil);
  drawSprite(ctx, name, x, y - s, scale, sil);
  drawSprite(ctx, name, x, y + s, scale, sil);
  drawSprite(ctx, name, x, y, scale, opts);
}
