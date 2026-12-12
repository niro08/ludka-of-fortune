// Звук без файлов: всё синтезируется через Web Audio API.
// AudioContext создаётся только после жеста пользователя (требование браузеров).

let ctx = null;
let master = null;
let noiseBuffer = null;
let muted = true; // звук выключен по умолчанию

function ensure() {
  if (ctx) return ctx;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.9;
  master.connect(ctx.destination);

  // Короткий белый шум для «металлической» части щелчка
  const len = Math.floor(ctx.sampleRate * 0.03);
  noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return ctx;
}

/** Вызывать из обработчика клика — разблокирует звук. */
export function unlock() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
  return !!c;
}

export function setMuted(value) {
  muted = value;
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.01);
}

export function isMuted() {
  return muted;
}

/**
 * Щелчок язычка: деревянный стук (треугольник ~1.1 кГц, быстрый спад)
 * + металлический «звяк» (полосовой шум). volume ∈ (0, 1].
 */
export function playTick(volume = 0.6) {
  const c = ensure();
  if (!c || muted) return;
  const t = c.currentTime;
  const v = Math.max(0.05, Math.min(1, volume));

  // Дерево
  const osc = c.createOscillator();
  const oscGain = c.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1150 + Math.random() * 120, t);
  osc.frequency.exponentialRampToValueAtTime(420, t + 0.03);
  oscGain.gain.setValueAtTime(0.0001, t);
  oscGain.gain.exponentialRampToValueAtTime(0.5 * v, t + 0.002);
  oscGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
  osc.connect(oscGain).connect(master);
  osc.start(t);
  osc.stop(t + 0.04);

  // Металл
  const src = c.createBufferSource();
  src.buffer = noiseBuffer;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 3200 + Math.random() * 800;
  bp.Q.value = 6;
  const nGain = c.createGain();
  nGain.gain.setValueAtTime(0.0001, t);
  nGain.gain.exponentialRampToValueAtTime(0.35 * v, t + 0.001);
  nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
  src.connect(bp).connect(nGain).connect(master);
  src.start(t);
  src.stop(t + 0.03);
}

/**
 * Победная фанфара: арпеджио до мажора + аккорд с «блеском».
 */
export function playFanfare() {
  const c = ensure();
  if (!c || muted) return;
  const t0 = c.currentTime + 0.02;
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6

  notes.forEach((f, i) => {
    const start = t0 + i * 0.09;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'square';
    osc.frequency.value = f;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(0.18, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    osc.connect(lp).connect(g).connect(master);
    osc.start(start);
    osc.stop(start + 0.25);
  });

  // Финальный аккорд
  const chordAt = t0 + notes.length * 0.09;
  [523.25, 659.25, 783.99, 1046.5].forEach((f) => {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'triangle';
    osc.frequency.value = f;
    g.gain.setValueAtTime(0.0001, chordAt);
    g.gain.exponentialRampToValueAtTime(0.12, chordAt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, chordAt + 1.6);
    osc.connect(g).connect(master);
    osc.start(chordAt);
    osc.stop(chordAt + 1.7);
  });

  // Блеск: высокие «колокольчики»
  for (let i = 0; i < 6; i++) {
    const start = chordAt + 0.1 + i * 0.12;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = 2093 + Math.random() * 1400;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(0.08, start + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);
    osc.connect(g).connect(master);
    osc.start(start);
    osc.stop(start + 0.55);
  }
}
