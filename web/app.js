// BOWED KEYS — cyberpunk synth. Keyboard = notes, lid motion = bow.
// The bow sweeps a resonant filter and pushes analog drive; wide-open lid
// cranks resonance. Voices are detuned supersaws + a sub, run through
// drive → delay → reverb for a dark synthwave character.

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const KEYMAP = { a:0, w:1, s:2, e:3, d:4, f:5, t:6, g:7, y:8, h:9, u:10, j:11,
                 k:12, o:13, l:14, p:15, ";":16 };
const WHITE = ["a","s","d","f","g","h","j","k","l",";"];
const BLACK = { 0:"w", 1:"e", 3:"t", 4:"y", 5:"u", 7:"o", 8:"p" };
const NAMES = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const noteName = (m) => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

let baseOct = 4;
const baseMidi = () => 12 * (baseOct + 1);

// ---- piano UI (unchanged monochrome look) -------------------------------
const piano = $("piano");
const WK_W = 58, BK_W = 36;
const keyEls = {};
WHITE.forEach((ch) => {
  const el = document.createElement("div");
  el.className = "wk key"; el.dataset.k = ch;
  el.innerHTML = `<span class="note"></span><span class="letter">${ch}</span>`;
  piano.appendChild(el); keyEls[ch] = el;
});
Object.entries(BLACK).forEach(([wi, ch]) => {
  const el = document.createElement("div");
  el.className = "bk key"; el.dataset.k = ch;
  el.style.left = (Number(wi) + 1) * WK_W - BK_W / 2 + "px";
  el.innerHTML = `<span class="note"></span><span class="letter">${ch}</span>`;
  piano.appendChild(el); keyEls[ch] = el;
});
piano.style.width = WHITE.length * WK_W + "px";
function labelNotes() {
  for (const [ch, off] of Object.entries(KEYMAP))
    if (keyEls[ch]) keyEls[ch].querySelector(".note").textContent = noteName(baseMidi() + off);
}
labelNotes();

// ---- audio graph (cyberpunk chain) --------------------------------------
let ctx, bowBus, filter, preDrive, shaper, postDrive, delay, fbGain, delayWet,
    reverbWet, dry, sum, comp, master, feedbackFromAngle = 0.3;
let started = false;

function distCurve(k) {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (2 * i) / (n - 1) - 1; c[i] = Math.tanh(k * x); }
  return c;
}
function makeReverbIR(seconds, decay) {
  const rate = ctx.sampleRate, len = rate * seconds;
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

function startAudio() {
  if (started) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();

  bowBus = ctx.createGain(); bowBus.gain.value = 0.1;         // bow expression
  filter = ctx.createBiquadFilter(); filter.type = "lowpass";
  filter.frequency.value = 400; filter.Q.value = 6;           // resonant
  preDrive = ctx.createGain(); preDrive.gain.value = 1;       // push into shaper
  shaper = ctx.createWaveShaper(); shaper.curve = distCurve(3); shaper.oversample = "4x";
  postDrive = ctx.createGain(); postDrive.gain.value = 0.55;  // makeup

  delay = ctx.createDelay(1.0); delay.delayTime.value = 0.26; // synced-ish echo
  fbGain = ctx.createGain(); fbGain.gain.value = 0.32;
  delayWet = ctx.createGain(); delayWet.gain.value = 0.32;

  const conv = ctx.createConvolver(); conv.buffer = makeReverbIR(2.4, 3.0);
  reverbWet = ctx.createGain(); reverbWet.gain.value = 0.22;

  dry = ctx.createGain(); dry.gain.value = 0.85;
  sum = ctx.createGain();
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.18;
  master = ctx.createGain(); master.gain.value = 0.85;

  // voices → bowBus → filter → drive
  bowBus.connect(filter); filter.connect(preDrive); preDrive.connect(shaper); shaper.connect(postDrive);
  // drive → dry + delay + reverb → sum
  postDrive.connect(dry); dry.connect(sum);
  postDrive.connect(delay); delay.connect(fbGain); fbGain.connect(delay); delay.connect(delayWet); delayWet.connect(sum);
  postDrive.connect(conv); conv.connect(reverbWet); reverbWet.connect(sum);
  // sum → comp → master → out
  sum.connect(comp); comp.connect(master); master.connect(ctx.destination);

  started = true;
  $("hint").style.display = "none";
}

const voices = {}; // midi -> {oscs:[...], gain}
function noteOn(midi) {
  if (voices[midi]) return;
  const f = mtof(midi);
  const gain = ctx.createGain(); gain.gain.value = 0; gain.connect(bowBus);
  const oscs = [];
  // detuned supersaw
  for (const cents of [-14, -6, 0, 7, 15]) {
    const o = ctx.createOscillator(); o.type = "sawtooth";
    o.frequency.value = f; o.detune.value = cents; o.connect(gain); o.start();
    oscs.push(o);
  }
  // sub sine one octave down
  const sub = ctx.createOscillator(); sub.type = "sine";
  sub.frequency.value = f / 2;
  const subG = ctx.createGain(); subG.gain.value = 0.6;
  sub.connect(subG); subG.connect(gain); sub.start(); oscs.push(sub);

  gain.gain.setTargetAtTime(0.16, ctx.currentTime, 0.01);
  voices[midi] = { oscs, gain };
}
function noteOff(midi) {
  const v = voices[midi]; if (!v) return;
  const t = ctx.currentTime;
  v.gain.gain.setTargetAtTime(0, t, 0.14);
  v.oscs.forEach((o) => o.stop(t + 0.8));
  delete voices[midi];
}

// ---- lid → bow + filter sweep -------------------------------------------
let angle = 90, prevAngle = 90, lastT = performance.now();
let bow = 0, sustain = false;

function loop() {
  const now = performance.now();
  const dt = Math.max(1, now - lastT) / 1000; lastT = now;
  const vel = Math.abs(angle - prevAngle) / dt; prevAngle = angle;
  const target = clamp(vel / 80, 0, 1);
  bow += ((sustain ? Math.max(target, 0.55) : target) - bow) * 0.2;

  if (started) {
    const t = ctx.currentTime;
    const angN = clamp((angle - 10) / 160, 0, 1);
    // expression
    bowBus.gain.setTargetAtTime(0.08 + 0.92 * bow, t, 0.03);
    // resonant sweep: bow drives cutoff (exponential), open lid cranks resonance
    const cutoff = 180 * Math.pow(46, bow * 0.82 + angN * 0.18); // ~180Hz..~8kHz
    filter.frequency.setTargetAtTime(cutoff, t, 0.03);
    filter.Q.setTargetAtTime(3 + angN * 14, t, 0.05);
    // grit: more bow = hotter into the distortion
    preDrive.gain.setTargetAtTime(1 + bow * 5.5, t, 0.04);
    // longer echo tail as the lid opens
    fbGain.gain.setTargetAtTime(0.22 + angN * 0.34, t, 0.1);
  }
  $("deg").textContent = angle.toFixed(0);
  $("bow").style.width = (bow * 100).toFixed(0) + "%";
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---- input --------------------------------------------------------------
addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (e.repeat) return;
  if (k === "z") { baseOct = Math.max(1, baseOct - 1); $("oct").textContent = baseOct; labelNotes(); return; }
  if (k === "x") { baseOct = Math.min(7, baseOct + 1); $("oct").textContent = baseOct; labelNotes(); return; }
  if (k === " ") { sustain = true; e.preventDefault(); return; }
  if (!(k in KEYMAP)) return;
  startAudio();
  noteOn(baseMidi() + KEYMAP[k]);
  keyEls[k]?.classList.add("on");
});
addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === " ") { sustain = false; return; }
  if (!(k in KEYMAP)) return;
  noteOff(baseMidi() + KEYMAP[k]);
  keyEls[k]?.classList.remove("on");
});

// ---- lid angle feed (SSE) ----------------------------------------------
const es = new EventSource("/stream");
es.onmessage = (e) => {
  try { const d = JSON.parse(e.data); angle = d.angle;
    $("status").textContent = d.source === "sensor" ? "sensor" : "simulator";
  } catch (_) {}
};
es.onerror = () => { $("status").textContent = "offline"; };
