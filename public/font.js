// font.js — a self-contained 5x7 pixel font (NES-style, uppercase).
// Each glyph is 7 rows of 5 columns; 'X' = pixel on.
// Rendered directly to canvas so we need no external font file (CSP/offline safe).

const G = {
  " ": ["     ", "     ", "     ", "     ", "     ", "     ", "     "],
  A: [".XXX.", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"],
  B: ["XXXX.", "X...X", "XXXX.", "X...X", "X...X", "X...X", "XXXX."],
  C: [".XXX.", "X...X", "X....", "X....", "X....", "X...X", ".XXX."],
  D: ["XXXX.", "X...X", "X...X", "X...X", "X...X", "X...X", "XXXX."],
  E: ["XXXXX", "X....", "XXXX.", "X....", "X....", "X....", "XXXXX"],
  F: ["XXXXX", "X....", "XXXX.", "X....", "X....", "X....", "X...."],
  G: [".XXX.", "X...X", "X....", "X.XXX", "X...X", "X...X", ".XXX."],
  H: ["X...X", "X...X", "X...X", "XXXXX", "X...X", "X...X", "X...X"],
  I: ["XXXXX", "..X..", "..X..", "..X..", "..X..", "..X..", "XXXXX"],
  J: ["XXXXX", "...X.", "...X.", "...X.", "X..X.", "X..X.", ".XX.."],
  K: ["X...X", "X..X.", "X.X..", "XX...", "X.X..", "X..X.", "X...X"],
  L: ["X....", "X....", "X....", "X....", "X....", "X....", "XXXXX"],
  M: ["X...X", "XX.XX", "X.X.X", "X...X", "X...X", "X...X", "X...X"],
  N: ["X...X", "XX..X", "X.X.X", "X..XX", "X...X", "X...X", "X...X"],
  O: [".XXX.", "X...X", "X...X", "X...X", "X...X", "X...X", ".XXX."],
  P: ["XXXX.", "X...X", "X...X", "XXXX.", "X....", "X....", "X...."],
  Q: [".XXX.", "X...X", "X...X", "X...X", "X.X.X", "X..X.", ".XX.X"],
  R: ["XXXX.", "X...X", "X...X", "XXXX.", "X.X..", "X..X.", "X...X"],
  S: [".XXXX", "X....", "X....", ".XXX.", "....X", "....X", "XXXX."],
  T: ["XXXXX", "..X..", "..X..", "..X..", "..X..", "..X..", "..X.."],
  U: ["X...X", "X...X", "X...X", "X...X", "X...X", "X...X", ".XXX."],
  V: ["X...X", "X...X", "X...X", "X...X", "X...X", ".X.X.", "..X.."],
  W: ["X...X", "X...X", "X...X", "X...X", "X.X.X", "XX.XX", "X...X"],
  X: ["X...X", "X...X", ".X.X.", "..X..", ".X.X.", "X...X", "X...X"],
  Y: ["X...X", "X...X", ".X.X.", "..X..", "..X..", "..X..", "..X.."],
  Z: ["XXXXX", "....X", "...X.", "..X..", ".X...", "X....", "XXXXX"],
  0: [".XXX.", "X...X", "X..XX", "X.X.X", "XX..X", "X...X", ".XXX."],
  1: ["..X..", ".XX..", "..X..", "..X..", "..X..", "..X..", "XXXXX"],
  2: [".XXX.", "X...X", "....X", "..XX.", ".X...", "X....", "XXXXX"],
  3: ["XXXXX", "...X.", "..X..", "...X.", "....X", "X...X", ".XXX."],
  4: ["...X.", "..XX.", ".X.X.", "X..X.", "XXXXX", "...X.", "...X."],
  5: ["XXXXX", "X....", "XXXX.", "....X", "....X", "X...X", ".XXX."],
  6: [".XXX.", "X....", "X....", "XXXX.", "X...X", "X...X", ".XXX."],
  7: ["XXXXX", "....X", "...X.", "..X..", ".X...", ".X...", ".X..."],
  8: [".XXX.", "X...X", "X...X", ".XXX.", "X...X", "X...X", ".XXX."],
  9: [".XXX.", "X...X", "X...X", ".XXXX", "....X", "....X", ".XXX."],
  ".": ["     ", "     ", "     ", "     ", "     ", ".XX..", ".XX.."],
  ",": ["     ", "     ", "     ", "     ", ".XX..", ".XX..", ".X..."],
  ":": ["     ", ".XX..", ".XX..", "     ", ".XX..", ".XX..", "     "],
  ";": ["     ", ".XX..", ".XX..", "     ", ".XX..", ".XX..", ".X..."],
  "!": ["..X..", "..X..", "..X..", "..X..", "..X..", "     ", "..X.."],
  "?": [".XXX.", "X...X", "...X.", "..X..", "..X..", "     ", "..X.."],
  "-": ["     ", "     ", "     ", "XXXXX", "     ", "     ", "     "],
  "+": ["     ", "..X..", "..X..", "XXXXX", "..X..", "..X..", "     "],
  "/": ["....X", "...X.", "...X.", "..X..", ".X...", ".X...", "X...."],
  "'": ["..X..", "..X..", "..X..", "     ", "     ", "     ", "     "],
  '"': [".X.X.", ".X.X.", ".X.X.", "     ", "     ", "     ", "     "],
  "(": ["..XX.", ".X...", ".X...", ".X...", ".X...", ".X...", "..XX."],
  ")": [".XX..", "...X.", "...X.", "...X.", "...X.", "...X.", ".XX.."],
  "%": ["XX..X", "XX.X.", "..X..", ".X...", "X.XX.", "..X.X", "..X.X"],
  "*": ["     ", "X.X.X", ".XXX.", "XXXXX", ".XXX.", "X.X.X", "     "],
  "#": [".X.X.", ".X.X.", "XXXXX", ".X.X.", "XXXXX", ".X.X.", ".X.X."],
  "<": ["...X.", "..X..", ".X...", "X....", ".X...", "..X..", "...X."],
  ">": [".X...", "..X..", "...X.", "....X", "...X.", "..X..", ".X..."],
  "=": ["     ", "     ", "XXXXX", "     ", "XXXXX", "     ", "     "],
  "[": ["XXX..", "X....", "X....", "X....", "X....", "X....", "XXX.."],
  "]": ["..XXX", "....X", "....X", "....X", "....X", "....X", "..XXX"],
  "»": ["X.X..", ".X.X.", "..X.X", ".X.X.", "X.X..", "     ", "     "],
  "_": ["     ", "     ", "     ", "     ", "     ", "     ", "XXXXX"],
  "@": [".XXX.", "X...X", "X.XXX", "X.X.X", "X.XXX", "X....", ".XXX."],
};

export const FONT_W = 5;
export const FONT_H = 7;

// Map punctuation we can't draw down to ASCII the font has.
const NORM = {
  0x2018:"'",0x2019:"'",0x201C:'"',0x201D:'"',0x0060:"'",
  0x2013:'-',0x2014:'-',0x2026:'...',0x00A0:' ',
  0x2022:'*',0x2192:'>',0x2190:'<',0x0026:'+',
  0x00b7:'/',0x2605:'*',0x00d7:'X',0x25b2:'*',
};
function normalize(s) {
  let out = '';
  for (const ch of String(s)) out += NORM[ch.codePointAt(0)] ?? ch;
  return out;
}

// Draw a single line of text. Returns the width drawn (in source pixels).
export function drawText(ctx, text, x, y, color, scale = 1, letterSpacing = 1) {
  text = normalize(text).toUpperCase();
  let cx = x;
  const px = scale;
  ctx.fillStyle = color;
  for (const ch of text) {
    const g = G[ch] || G["?"];
    for (let r = 0; r < FONT_H; r++) {
      const row = g[r];
      for (let c = 0; c < FONT_W; c++) {
        if (row[c] === "X") {
          ctx.fillRect(cx + c * px, y + r * px, px, px);
        }
      }
    }
    cx += (FONT_W + letterSpacing) * px;
  }
  return cx - x;
}

export function textWidth(text, scale = 1, letterSpacing = 1) {
  return String(text).length * (FONT_W + letterSpacing) * scale;
}

// Draw text with a 1px drop shadow for readability over busy backgrounds.
export function drawTextShadow(ctx, text, x, y, color, scale = 1, shadow = "#000", ls = 1) {
  drawText(ctx, text, x + scale, y + scale, shadow, scale, ls);
  drawText(ctx, text, x, y, color, scale, ls);
}
