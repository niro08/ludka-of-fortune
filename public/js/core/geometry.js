// Геометрия колеса. Все углы — в градусах.
//
// Соглашения:
//  • 0° — верх колеса (там же стоит указатель-язычок), угол растёт по часовой стрелке.
//  • Точка на окружности радиуса r под углом a: x = cx + r·sin(a), y = cy − r·cos(a).
//  • Сектор i занимает [i·θ, (i+1)·θ), где θ = 360 / N.
//  • rot — накопленный угол поворота колеса (SVG rotate(rot) по часовой стрелке).
//    Сектор с колесным углом a оказывается на экране под углом a + rot.
//    Указатель смотрит на экранный угол 0, значит под ним колесный угол a = −rot (mod 360).

const DEG = Math.PI / 180;

export const TAU = 360;

export function normalize(deg) {
  return ((deg % TAU) + TAU) % TAU;
}

export function sectorAngle(n) {
  if (!Number.isInteger(n) || n < 2) throw new RangeError('Нужно минимум 2 сектора');
  return TAU / n;
}

/** Точка на окружности: угол от верха по часовой стрелке. */
export function polarToCartesian(cx, cy, r, angleDeg) {
  const a = angleDeg * DEG;
  return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) };
}

/**
 * SVG-путь кругового сектора от центра до радиуса r.
 * Большая дуга (large-arc) нужна, если сектор шире 180°.
 */
export function slicePath(cx, cy, r, startDeg, endDeg) {
  const p0 = polarToCartesian(cx, cy, r, startDeg);
  const p1 = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${cx} ${cy}`,
    `L ${p0.x.toFixed(3)} ${p0.y.toFixed(3)}`,
    `A ${r} ${r} 0 ${largeArc} 1 ${p1.x.toFixed(3)} ${p1.y.toFixed(3)}`,
    'Z',
  ].join(' ');
}

/** Индекс сектора, который сейчас под указателем, при накопленном повороте rot. */
export function sectorIndexAt(rot, n) {
  const theta = sectorAngle(n);
  const wheelAngle = normalize(-rot);
  // Защита от 360 из-за погрешности float
  return Math.min(n - 1, Math.floor(wheelAngle / theta));
}

/**
 * Конечный накопленный угол, при котором указатель стоит в точке wheelAngle колеса.
 * Требование: normalize(result) ≡ −wheelAngle (mod 360).
 * Результат строго больше fromRot + minTurns·360, поэтому колесо всегда докручивает вперёд.
 */
export function targetRotation(fromRot, wheelAngle, fullTurns) {
  // d ∈ [0, 360): сколько вперёд нужно довернуть от fromRot до нужной позиции
  const d = normalize(-wheelAngle - fromRot);
  return fromRot + fullTurns * TAU + d;
}

/**
 * Точка остановки внутри сектора k (не на границе).
 * ratio ∈ [0,1) — доля сектора; ограничиваем 15–85%, чтобы язычок не «лежал» на линии.
 */
export function pointInSector(n, k, ratio) {
  const theta = sectorAngle(n);
  const clamped = 0.15 + 0.7 * ratio;
  return k * theta + clamped * theta;
}
