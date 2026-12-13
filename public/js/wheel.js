import { t } from './i18n.js';
// Колесо фортуны: отрисовка SVG, физика GSAP, указатель-язычок, щелчки.
//
// Честность: победитель выбирается ДО анимации криптогенератором (randomIndex),
// анимация лишь доводит колесо до уже выбранного угла. Визуальная физика не влияет на исход.

import { TAU, sectorLayout, sectorAtAngle, slicePath, sectorIndexAt, targetRotation, pointInSector } from './core/geometry.js';
import { randomIndex, randomFloat } from './core/rng.js';
import { playTick } from './audio.js';

const gsap = window.gsap;
const SVG_NS = 'http://www.w3.org/2000/svg';

// Координаты во viewBox 0 0 500 540
const VB = { w: 500, h: 540, cx: 250, cy: 282 };
const RIM_R = 232;
const BULB_R = 222;
const SECTOR_R = 210;
const HUB_R = 44;
const TEXT_START = HUB_R + 8;
const TEXT_LEN = SECTOR_R - 6 - TEXT_START;
const BULB_COUNT = 36;
// Больше секторов — подписи не рисуем (иначе нечитаемы); сектора и результат остаются
const LABEL_MAX_SECTORS = 40;
const PIVOT = { x: 250, y: 14 };

// Пружина язычка: a'' = -K·a − C·a'  (ζ ≈ 0.18, ω ≈ 30 рад/с)
const NEEDLE_K = 900;
const NEEDLE_C = 10.8;
const NEEDLE_MAX_DEG = 14;
// Откат в конце: колесо проскакивает цель на OVERSHOOT° и возвращается назад
const OVERSHOOT_DEG = 2.5;
const REBOUND_SEC = 0.7;
// Блик на ободе движется медленнее колеса (параллакс)
const GLINT_PARALLAX = 0.12;
const GLINT_BASE_DEG = -70;

const THEMES = {
  casino: {
    palette: ['#0d6b47', '#121212', '#8a1630'], // изумруд, чёрный, рубин
    spare: null,
    strokeGold: '#e9c46a',
    textFor: () => '#fff4d6',
  },
  gold: {
    palette: ['#e7c35c', '#16100a'], // золото / чёрный
    spare: '#9c7424', // тёмное золото — только для стыка при нечётном числе секторов
    strokeGold: '#fff0b8',
    textFor: (fill) => (fill === '#16100a' ? '#f6d77a' : '#2a1a00'),
  },
};

let uid = 0;

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

/**
 * Цвета секторов: циклический перебор палитры.
 * Если последний сектор совпал по цвету с первым, берём запасной цвет (или любой свободный из палитры).
 */
function pickFills(n, palette, spare) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(palette[i % palette.length]);
  if (n > 1 && out[n - 1] === out[0]) {
    const alt = palette.find((c) => c !== out[0] && c !== out[n - 2]) ?? spare;
    if (alt) out[n - 1] = alt;
  }
  return out;
}

export class Wheel {
  /**
   * @param {HTMLElement} container
   * @param {{ theme?: 'casino'|'gold', ariaLabel?: string }} options
   */
  constructor(container, { theme = 'casino', ariaLabel = t('wheel.aria') } = {}) {
    if (!gsap) throw new Error('GSAP не загружен');
    this.container = container;
    this.theme = THEMES[theme] ? theme : 'casino';
    this.id = `w${++uid}`;
    this.items = [];
    this.rot = 0; // накопленный угол, градусы
    this.busy = false;
    this.lastIdx = -1;
    this.proxy = { rot: 0 };
    this.onFrameBound = () => this.onFrame();
    this.needle = { a: 0, v: 0, raf: 0, last: 0 };
    this.needleStepBound = (t) => this.needleStep(t);

    container.classList.add('wheel', `wheel--${this.theme}`);
    container.innerHTML = '';

    this.svg = el('svg', {
      viewBox: `0 0 ${VB.w} ${VB.h}`,
      role: 'img',
      'aria-label': ariaLabel,
      class: 'wheel__svg',
    }, container);

    this.buildStatic();

    this.spinBtn = document.createElement('button');
    this.spinBtn.type = 'button';
    this.spinBtn.className = 'spin-btn';
    this.spinBtn.textContent = 'SPIN';
    this.spinBtn.setAttribute('aria-label', t('wheel.spinAria'));
    container.appendChild(this.spinBtn);
  }

  /** Статичные слои: ободок, лампочки, указатель, блик, ступица. */
  buildStatic() {
    const { id, svg } = this;
    const defs = el('defs', {}, svg);

    const rim = el('linearGradient', { id: `${id}-rim`, x1: '0', y1: '0', x2: '1', y2: '1' }, defs);
    [['0', '#6b4312'], ['0.25', '#f8e497'], ['0.5', '#b07c22'], ['0.75', '#fff3c4'], ['1', '#5a3a0e']]
      .forEach(([o, c]) => el('stop', { offset: o, 'stop-color': c }, rim));

    const hub = el('radialGradient', { id: `${id}-hub` }, defs);
    el('stop', { offset: '0', 'stop-color': '#fff6cf' }, hub);
    el('stop', { offset: '0.6', 'stop-color': '#d4a13a' }, hub);
    el('stop', { offset: '1', 'stop-color': '#6b4312' }, hub);

    const sheen = el('radialGradient', { id: `${id}-sheen`, cx: '0.35', cy: '0.25', r: '0.9' }, defs);
    el('stop', { offset: '0', 'stop-color': '#ffffff', 'stop-opacity': '0.22' }, sheen);
    el('stop', { offset: '0.5', 'stop-color': '#ffffff', 'stop-opacity': '0.04' }, sheen);
    el('stop', { offset: '1', 'stop-color': '#000000', 'stop-opacity': '0.35' }, sheen);

    const glow = el('filter', { id: `${id}-glow`, x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: '4', result: 'b' }, glow);
    const merge = el('feMerge', {}, glow);
    el('feMergeNode', { in: 'b' }, merge);
    el('feMergeNode', { in: 'SourceGraphic' }, merge);

    const shadow = el('filter', { id: `${id}-shadow`, x: '-30%', y: '-30%', width: '160%', height: '160%' }, defs);
    el('feGaussianBlur', { stdDeviation: '9' }, shadow);

    const soft = el('filter', { id: `${id}-soft`, x: '-20%', y: '-20%', width: '140%', height: '140%' }, defs);
    el('feGaussianBlur', { stdDeviation: '3' }, soft);

    // Тень колеса на подставке
    el('circle', {
      cx: VB.cx + 3, cy: VB.cy + 14, r: RIM_R, fill: '#000', 'fill-opacity': 0.6, filter: `url(#${id}-shadow)`,
    }, svg);

    // Ободок: объём — градиент, светлая фаска сверху и тёмная фаска внутри
    el('circle', { cx: VB.cx, cy: VB.cy, r: RIM_R, fill: `url(#${id}-rim)`, class: 'wheel__rim' }, svg);
    el('circle', { cx: VB.cx, cy: VB.cy, r: RIM_R - 2, fill: 'none', stroke: '#fff3c4', 'stroke-opacity': 0.55, 'stroke-width': 2 }, svg);
    el('circle', { cx: VB.cx, cy: VB.cy, r: BULB_R + 9, fill: 'none', stroke: '#000', 'stroke-opacity': 0.6, 'stroke-width': 6, filter: `url(#${id}-soft)` }, svg);
    el('circle', { cx: VB.cx, cy: VB.cy, r: BULB_R + 7, fill: '#1c0b06' }, svg);

    // Лампочки по ободу
    const bulbs = el('g', { class: 'wheel__bulbs' }, svg);
    for (let i = 0; i < BULB_COUNT; i++) {
      const a = (i / BULB_COUNT) * 360;
      const rad = (a * Math.PI) / 180;
      const b = el('circle', {
        cx: (VB.cx + BULB_R * Math.sin(rad)).toFixed(2),
        cy: (VB.cy - BULB_R * Math.cos(rad)).toFixed(2),
        r: 5.2,
        class: i % 2 ? 'bulb bulb--a' : 'bulb bulb--b',
      }, bulbs);
      b.style.setProperty('--i', String(i));
    }

    // Вращающийся слой (сектора + подписи)
    this.rotor = el('g', { class: 'wheel__rotor' }, svg);
    this.rotor.setAttribute('transform', `rotate(0 ${VB.cx} ${VB.cy})`);
    this.sectorsLayer = el('g', {}, this.rotor);

    // Блик поверх (статичный) и две бегущие по ободу полосы света (двигаются вместе с вращением)
    el('circle', { cx: VB.cx, cy: VB.cy, r: SECTOR_R, fill: `url(#${id}-sheen)`, class: 'wheel__sheen' }, svg);
    const glintR = SECTOR_R - 3;
    const circ = 2 * Math.PI * glintR;
    const arc = circ * (28 / 360);
    this.glint = el('circle', {
      cx: VB.cx,
      cy: VB.cy,
      r: glintR,
      fill: 'none',
      stroke: '#ffffff',
      'stroke-width': 12,
      'stroke-linecap': 'round',
      'stroke-opacity': 0.22,
      'stroke-dasharray': `${arc.toFixed(2)} ${(circ / 2 - arc).toFixed(2)} ${arc.toFixed(2)} ${(circ / 2 - arc).toFixed(2)}`,
      filter: `url(#${id}-soft)`,
      class: 'wheel__glint',
      transform: `rotate(${GLINT_BASE_DEG} ${VB.cx} ${VB.cy})`,
    }, svg);

    // Ступица
    el('circle', { cx: VB.cx, cy: VB.cy, r: HUB_R + 6, fill: '#140804', stroke: '#d4a13a', 'stroke-width': 2 }, svg);
    el('circle', { cx: VB.cx, cy: VB.cy, r: HUB_R, fill: `url(#${id}-hub)`, class: 'wheel__hub' }, svg);

    // Указатель-язычок: ось вращения вверху, кончик касается ободка
    this.flapper = el('g', { class: 'wheel__flapper' }, svg);
    el('path', {
      d: `M ${PIVOT.x - 7} ${PIVOT.y} L ${PIVOT.x + 7} ${PIVOT.y} L ${PIVOT.x + 3.5} ${PIVOT.y + 30} L ${PIVOT.x} ${PIVOT.y + 40} L ${PIVOT.x - 3.5} ${PIVOT.y + 30} Z`,
      fill: 'url(#' + id + '-hub)',
      stroke: '#3a2208',
      'stroke-width': 1.5,
      filter: `url(#${id}-glow)`,
    }, this.flapper);
    el('circle', { cx: PIVOT.x, cy: PIVOT.y, r: 9, fill: '#1c0b06', stroke: '#f3d77a', 'stroke-width': 2.5 }, this.flapper);
  }

  /**
   * Перерисовать сектора. items: массив строк (подписей), длина 2–20.
   */
  setSectors(labels, weights = null) {
    if (labels.length < 2) throw new RangeError(t('wheel.minSectors'));
    const n = labels.length;
    const layout = sectorLayout(n, weights);
    this.layout = layout;
    this.items = labels.slice();
    this.sectorsLayer.innerHTML = '';
    this.groups = [];

    const theme = THEMES[this.theme];
    const colors = pickFills(n, theme.palette, theme.spare);
    const fontSize = n > 16 ? 10.5 : n > 12 ? 11.5 : 12.5;
    const showText = n <= LABEL_MAX_SECTORS;

    const textNodes = [];
    labels.forEach((label, i) => {
      const start = layout.starts[i];
      const end = start + layout.angles[i];
      const center = start + layout.angles[i] / 2;
      const fill = colors[i];

      const g = el('g', { class: 'sector', 'data-index': i }, this.sectorsLayer);
      el('path', {
        d: slicePath(VB.cx, VB.cy, SECTOR_R, start, end),
        fill,
        stroke: theme.strokeGold,
        'stroke-width': 1.4,
        'stroke-linejoin': 'round',
      }, g);

      if (!showText) {
        this.groups.push(g);
        return;
      }

      const textColor = theme.textFor(fill);

      const tg = el('g', { transform: `rotate(${center} ${VB.cx} ${VB.cy})`, class: 'sector__label' }, g);
      const ay = VB.cy - TEXT_START;
      const t = el('text', {
        x: VB.cx,
        y: ay,
        transform: `rotate(-90 ${VB.cx} ${ay})`,
        'font-size': fontSize,
        'font-family': 'Trebuchet MS, Verdana, sans-serif',
        'font-weight': 700,
        fill: textColor,
        'text-anchor': 'start',
        'dominant-baseline': 'middle',
      }, tg);
      t.textContent = label;
      t.dataset.full = label;
      textNodes.push(t);
      this.groups.push(g);
    });

    // Точная обрезка по реальной длине (после вставки в DOM).
    // Хвост « • коэффициент» сохраняем всегда: режем название рынка, а не цену.
    textNodes.forEach((t) => this.fitText(t));
    // Если колесо сейчас скрыто, текст не измеряется. Повторяем обрезку, когда экран уже показан.
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => textNodes.forEach((t) => this.fitText(t)));
    }
  }

  /** Подгоняет текст под TEXT_LEN: многоточие ставится в название, хвост « • 1.95» остаётся. */
  fitText(t) {
    const full = t.dataset.full;
    const cut = full.lastIndexOf(' • ');
    const head = cut >= 0 ? full.slice(0, cut) : full;
    const tail = cut >= 0 ? full.slice(cut) : '';
    let h = head;
    t.textContent = h + tail;
    let guard = 0;
    while (t.getComputedTextLength() > TEXT_LEN && h.length > 1 && guard++ < 200) {
      h = h.slice(0, -1);
      t.textContent = h.trimEnd() + '…' + tail;
    }
  }

  /** Применить угол к повёрнутому слою. */
  apply(rot) {
    this.rot = rot;
    this.rotor.setAttribute('transform', `rotate(${rot} ${VB.cx} ${VB.cy})`);
    this.glint.setAttribute('transform', `rotate(${GLINT_BASE_DEG - rot * GLINT_PARALLAX} ${VB.cx} ${VB.cy})`);
  }

  /** Индекс сектора под указателем в текущий момент. */
  currentIndex() {
    return sectorIndexAt(this.rot, this.layout);
  }

  /**
   * Пружинный язычок: при пересечении границы сектора получает толчок
   * в сторону движения колеса и затухает. Щелчки идут по всему пути вращения.
   */
  kickNeedle(dir, speed) {
    const nd = this.needle;
    const push = Math.min(260, 60 + 8 * speed);
    nd.v = Math.max(-400, Math.min(400, nd.v - dir * push));
    if (!nd.raf) {
      nd.last = performance.now();
      nd.raf = requestAnimationFrame(this.needleStepBound);
    }
  }

  needleStep(now) {
    const nd = this.needle;
    const dt = Math.min(1 / 30, Math.max(0, (now - nd.last) / 1000));
    nd.last = now;
    nd.v += (-NEEDLE_K * nd.a - NEEDLE_C * nd.v) * dt;
    nd.a = Math.max(-NEEDLE_MAX_DEG, Math.min(NEEDLE_MAX_DEG, nd.a + nd.v * dt));
    if (Math.abs(nd.a) < 0.02 && Math.abs(nd.v) < 0.5) {
      nd.a = 0;
      nd.v = 0;
      nd.raf = 0;
      this.setNeedle(0);
      return;
    }
    this.setNeedle(nd.a);
    nd.raf = requestAnimationFrame(this.needleStepBound);
  }

  setNeedle(deg) {
    this.flapper.setAttribute('transform', `rotate(${deg.toFixed(3)} ${PIVOT.x} ${PIVOT.y})`);
  }

  onFrame() {
    const rot = this.proxy.rot;
    const dir = Math.sign(rot - this.lastRot);
    const speed = Math.abs(rot - this.lastRot);
    this.lastRot = rot;
    this.apply(rot);

    const idx = this.currentIndex();
    if (idx !== this.lastIdx) {
      this.lastIdx = idx;
      this.kickNeedle(dir, speed);
      playTick(Math.min(1, Math.max(0.2, speed / 9)));
    }
  }

  /**
   * Крутить колесо.
   * Возвращает Promise<{ index, label }> — выбранный сектор после остановки.
   */
  spin({ minTurns = 6, maxTurns = 9, duration = 6 } = {}) {
    if (this.busy) return Promise.reject(new Error(t('wheel.busy')));
    if (!this.items.length) return Promise.reject(new Error(t('wheel.noSectors')));

    const n = this.items.length;
    this.busy = true;
    this.spinBtn.disabled = true;
    this.clearWinner();

    // 1) Честный выбор победителя ДО анимации
    // Точка на круге выбирается равномерно; сектор, в который она попала, шире — выпадает чаще.
    const u = randomFloat() * TAU;
    const k = sectorAtAngle(u, this.layout);
    const ratio = (u - this.layout.starts[k]) / this.layout.angles[k];
    const wheelAngle = pointInSector(this.layout, k, ratio);
    const turns = minTurns + randomIndex(maxTurns - minTurns + 1);

    // 2) Траектория: откат −15° → разгон и долгое замедление → проскок и откат к цели.
    // Визуальная физика не меняет исход: конечный угол уже выбран выше.
    const start = this.rot;
    const back = start - 15;
    const final = targetRotation(start, wheelAngle, turns);
    const slowDur = duration - 0.3 - REBOUND_SEC;

    this.proxy.rot = start;
    this.lastRot = start;
    this.lastIdx = sectorIndexAt(start, this.layout);

    return new Promise((resolve) => {
      const tl = gsap.timeline({
        onComplete: () => {
          this.apply(final);
          this.busy = false;
          this.spinBtn.disabled = false;
          this.markWinner(k);
          resolve({ index: k, label: this.items[k] });
        },
      });
      tl.to(this.proxy, { rot: back, duration: 0.3, ease: 'power2.out', onUpdate: this.onFrameBound })
        .to(this.proxy, { rot: final + OVERSHOOT_DEG, duration: slowDur, ease: 'power4.out', onUpdate: this.onFrameBound })
        .to(this.proxy, { rot: final, duration: REBOUND_SEC, ease: 'sine.inOut', onUpdate: this.onFrameBound });
    });
  }

  markWinner(k) {
    this.clearWinner();
    const g = this.groups[k];
    if (!g) return;
    g.classList.add('is-winner');
    g.setAttribute('filter', `url(#${this.id}-glow)`);
    gsap.fromTo(g, { opacity: 0.55 }, { opacity: 1, duration: 0.5, repeat: 5, yoyo: true, ease: 'sine.inOut' });
  }

  clearWinner() {
    this.groups?.forEach((g) => {
      g.classList.remove('is-winner');
      g.removeAttribute('filter');
      gsap.killTweensOf(g);
      g.style.opacity = '';
    });
  }

  setSpinEnabled(on) {
    this.spinBtn.disabled = !on || this.busy;
  }
}
