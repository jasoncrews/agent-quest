// audio.js — tiny NES-ish sound engine using WebAudio (no samples, all synth).
// Muted until the user enables it (browser autoplay policy + courtesy).

let ctx = null;
let enabled = false;
let master = null;

export function isEnabled() {
  return enabled;
}

export function setEnabled(on) {
  enabled = on;
  if (on && !ctx) init();
  // Browsers may create the context suspended; resume it on the enabling click.
  if (on && ctx && ctx.state === "suspended") ctx.resume();
  if (master && ctx) master.gain.value = on ? 0.18 : 0;
}

function init() {
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.18;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
}

function tone(freq, dur, type = "square", when = 0, vol = 1) {
  if (!enabled || !ctx) return;
  const t0 = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, when = 0, vol = 0.5) {
  if (!enabled || !ctx) return;
  const t0 = ctx.currentTime + when;
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = ((seed / 0x7fffffff) * 2 - 1) * (1 - i / n);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(g);
  g.connect(master);
  src.start(t0);
}

// --- Named cues ------------------------------------------------------------

export const SFX = {
  text() {
    tone(620, 0.03, "square", 0, 0.5);
  },
  spawn() {
    tone(330, 0.06, "square", 0, 0.7);
    tone(494, 0.06, "square", 0.06, 0.7);
    tone(660, 0.08, "square", 0.12, 0.7);
  },
  done() {
    tone(660, 0.07, "square", 0, 0.7);
    tone(880, 0.1, "square", 0.07, 0.7);
  },
  error() {
    tone(200, 0.12, "sawtooth", 0, 0.7);
    tone(150, 0.16, "sawtooth", 0.1, 0.7);
  },
  // The classic "you got an item" fanfare.
  item() {
    const seq = [659, 784, 988, 1319];
    seq.forEach((f, i) => tone(f, 0.12, "square", i * 0.09, 0.7));
  },
  skill() {
    const seq = [523, 659, 784, 1047, 1319];
    seq.forEach((f, i) => tone(f, 0.1, "triangle", i * 0.07, 0.8));
  },
  tool() {
    tone(440, 0.04, "square", 0, 0.4);
  },
  bomb() {
    noise(0.25, 0, 0.6);
    tone(90, 0.25, "sawtooth", 0, 0.6);
  },
  sword() {
    tone(880, 0.04, "square", 0, 0.5);
    noise(0.05, 0.02, 0.3);
  },
  rupee() {
    tone(1047, 0.05, "square", 0, 0.5);
    tone(1319, 0.07, "square", 0.05, 0.5);
  },
  prompt() {
    tone(392, 0.1, "triangle", 0, 0.7);
    tone(523, 0.12, "triangle", 0.1, 0.7);
  },
};
