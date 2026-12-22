/**
 * 모형 전체의 이동 알아보기(41차 — 앞 판과 비교): 짝을 맞춘 요소들이 함께 옮겨 간 강체 이동(이동 + 회전) 하나를 찾는다. 순수 셈(DOM 없음).
 *
 * - 자리의 증거는 요소마다 하나: 형상 정의가 같으면 배치(원점과 축), 다르면 만든 형상의 넓이 중심(나누는 방식이나 적는 차례와 상관없이 형상을 따라간다).
 * - 이동은 원점이 아니라 모형 가운데(from → to)를 기준으로 쥔다. 측량 좌표(수백 km)에서는 축의 끝자리 1e-6이 원점에서 셈한 이동량을 0.5 m씩 흔든다.
 * - 좌표를 반올림해 적은 파일은 요소마다 그만큼씩 어긋난다. 어긋남의 가운데 값의 세 배까지(많아야 2 mm · 0.002 rad) 같은 자리로 본다. 끝자리까지 적은 파일은 0.1 mm · 1e-6 그대로다.
 */
export type P3 = [number, number, number];

/** 같은 자리로 보는 거리(m)와 축 방향의 차이, 반올림한 파일에서 더 봐주는 끝 */
export const NEAR = 1e-4;
export const TURN = 1e-6;
export const LOOSE = 2e-3;

/** 앞 판의 점 p → 지금 판의 점 r·(p − from) + to. r은 x·y·z축이 가는 곳(배치의 앞 9수와 같은 차례) */
export interface Motion {
  r: number[];
  from: P3;
  to: P3;
  /** 이 이동을 뺀 뒤 같은 자리로 보는 거리와 축 방향의 차이 */
  near: number;
  turn: number;
  /** 옮기지 않았고 좌표의 반올림만 다르다 */
  still: boolean;
  /** 배치가 아니라 형상의 점을 옮겨 적은 파일(배치가 그대로인 것이 제자리에 남은 것이 아니다) */
  points: boolean;
}

/** 요소 하나의 자리: 앞 판의 점 p와 지금 판의 점 q, 배치로 본 것이면 두 배치(12수) */
export interface Seen {
  p: P3;
  q: P3;
  at?: [old: readonly number[], now: readonly number[]];
}

const ONE = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const spin = (r: readonly number[], x: number, y: number, z: number): P3 => [r[0]! * x + r[3]! * y + r[6]! * z, r[1]! * x + r[4]! * y + r[7]! * z, r[2]! * x + r[5]! * y + r[8]! * z];
export const carryPoint = (m: Motion, x: number, y: number, z: number): P3 => {
  const p = spin(m.r, x - m.from[0], y - m.from[1], z - m.from[2]);
  return [p[0] + m.to[0], p[1] + m.to[1], p[2] + m.to[2]];
};
/** 배치(축 셋과 원점)를 옮긴다 */
export const carryPlace = (m: Motion, at: readonly number[]): number[] => [...[0, 3, 6].flatMap((k) => spin(m.r, at[k]!, at[k + 1]!, at[k + 2]!)), ...carryPoint(m, at[9]!, at[10]!, at[11]!)];
/** 거꾸로 */
export const undo = (m: Motion): Motion => ({ ...m, r: flip(m.r), from: m.to, to: m.from });

const flip = (r: readonly number[]): number[] => [0, 3, 6, 1, 4, 7, 2, 5, 8].map((k) => r[k]!);
/** 두 회전을 잇는다(b 다음에 a) */
const join = (a: readonly number[], b: readonly number[]): number[] => [0, 3, 6].flatMap((k) => spin(a, b[k]!, b[k + 1]!, b[k + 2]!));
/** 축 w 둘레로 |w| rad 도는 회전 */
function around(w: P3): number[] {
  const a = Math.hypot(...w);
  if (a < 1e-15) return ONE;
  const [x, y, z] = w.map((v) => v / a) as P3;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const t = 1 - c;
  return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, t * x * y - s * z, t * y * y + c, t * y * z + s * x, t * x * z + s * y, t * y * z - s * x, t * z * z + c];
}
/** 세 점이 놓인 틀(축 셋: a→b, 세 점의 평면 안, 그 평면의 수직). 거의 한 줄에 있으면 null */
function frame(a: P3, b: P3, c: P3): number[] | null {
  const [u, v] = [b, c].map((p) => [p[0] - a[0], p[1] - a[1], p[2] - a[2]] as P3) as [P3, P3];
  const n = cross(u, v);
  const [l, m] = [Math.hypot(...u), Math.hypot(...n)];
  if (!(m > 1e-3 * l * l)) return null;
  const [x, z] = [u.map((w) => w / l) as P3, n.map((w) => w / m) as P3];
  return [...x, ...cross(z, x), ...z];
}
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const apart = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
/** 두 축 묶음의 가장 큰 차이 */
export const twist = (a: readonly number[], b: readonly number[]): number => Math.max(...[0, 3, 6].map((k) => Math.hypot(a[k]! - b[k]!, a[k + 1]! - b[k + 1]!, a[k + 2]! - b[k + 2]!)));
export const median = (list: readonly number[]): number => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1]! : 0);

/** 목록에서 고르게 n개까지 */
export function spread<T>(list: readonly T[], n: number): T[] {
  return list.length <= n ? [...list] : Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]!);
}

/** 이만큼의 요소가 따르는 이동만 본다(마지막 판정은 모든 짝을 센 뒤 compare.ts) */
const MOST = 0.6;

/** 함께 옮겨 간 이동. 없거나, 옮기지 않았고 반올림도 다르지 않으면 null */
export function commonMotion(seen: readonly Seen[]): Motion | null {
  const enough = Math.max(1, MOST * seen.length);
  if (!seen.length) return null;
  type Guess = { r: number[]; p: P3; q: P3; in: Seen[] };
  const off = (s: Seen, g: Pick<Guess, 'r' | 'p' | 'q'>): number => {
    const v = spin(g.r, s.p[0] - g.p[0], s.p[1] - g.p[1], s.p[2] - g.p[2]);
    return Math.hypot(v[0] + g.q[0] - s.q[0], v[1] + g.q[1] - s.q[1], v[2] + g.q[2] - s.q[2]);
  };
  /** 돌아간 각까지 맞는지: 배치의 원점이 모두 한 수직선 위에 있는 파일(벽의 자리를 형상의 Position에 적는 프로그램)은 원점만으로 회전을 알 수 없다 */
  const turned = (s: Seen, r: readonly number[]): number => (s.at ? twist(join(r, s.at[0]), s.at[1]) : 0);
  /** 기울인 파일(42차): a와 far를 잇는 선에서 가장 먼 요소까지 셋이 놓인 틀을 앞뒤로 견준 회전. 요소의 배치가 없으면 수직축 둘레가 아닌 회전은 이것으로만 안다 */
  const tipped = (a: Seen, far: Seen): number[][] => {
    const wide = (s: Seen): number => Math.hypot(...cross([far.p[0] - a.p[0], far.p[1] - a.p[1], far.p[2] - a.p[2]], [s.p[0] - a.p[0], s.p[1] - a.p[1], s.p[2] - a.p[2]]));
    const side = seen.reduce((x, s) => (wide(s) > wide(x) ? s : x), a);
    const [f, g] = [frame(a.p, far.p, side.p), frame(a.q, far.q, side.q)];
    return f && g ? [join(g, flip(f))] : [];
  };
  // 몇 요소를 기준으로 삼아, 저마다의 회전(배치의 축 · 멀리 있는 요소를 본 방향 · 형상의 점만 있으면 세 요소가 놓인 틀 · 돌지 않음)을 다른 요소들이 따르는지 센다. 엄한 기준부터
  let best: Guess | null = null;
  const guesses: Omit<Guess, 'in'>[] = spread(seen, 8).flatMap((a) => {
    const far = seen.reduce((x, s) => (Math.hypot(s.p[0] - a.p[0], s.p[1] - a.p[1]) > Math.hypot(x.p[0] - a.p[0], x.p[1] - a.p[1]) ? s : x), a);
    const yaw = Math.atan2(far.q[1] - a.q[1], far.q[0] - a.q[0]) - Math.atan2(far.p[1] - a.p[1], far.p[0] - a.p[0]);
    return [ONE, ...(a.at ? [join(a.at[1], flip(a.at[0]))] : tipped(a, far)), ...(far === a ? [] : [around([0, 0, yaw])])].map((r) => ({ r, p: a.p, q: a.q }));
  });
  for (const [slack, angle] of [[() => NEAR, 5 * TURN], [() => LOOSE, LOOSE], [(d: number) => LOOSE + LOOSE * d, 2 * LOOSE]] as [(d: number) => number, number][]) {
    for (const g of guesses) {
      const has = seen.filter((s) => off(s, g) <= slack(apart(s.p, g.p)) && turned(s, g.r) <= angle);
      if (has.length >= enough && has.length > (best?.in.length ?? 0)) best = { ...g, in: has };
    }
    if (best) break;
  }
  if (!best) return null;

  // 따르는 요소들의 가운데로 기준을 옮기고, 회전을 최소 제곱으로 다듬는다. 돌지 않은 것이나 배치의 축 그대로로도 맞으면 그것을 쓴다(반올림의 어긋남을 회전으로 읽지 않는다)
  for (let round = 0; round < 3; round++) {
    const list: Seen[] = best.in;
    const mean = (pick: (s: Seen) => P3): P3 => [0, 1, 2].map((k) => pick(list[0]!)[k]! + list.reduce((n, s) => n + (pick(s)[k]! - pick(list[0]!)[k]!), 0) / list.length) as P3;
    const [p, q] = [mean((s) => s.p), mean((s) => s.q)];
    const turns: number[][] = [ONE, best.r, refine(list, best.r, p, q)];
    // 각의 어긋남은 모형의 끝에서 벌어지는 거리로 친다
    const reach = Math.max(1, ...list.map((s) => apart(s.p, p)));
    const mids = turns.map((r) => median(list.map((s) => off(s, { r, p, q }))) + reach * median(list.filter((s) => s.at).map((s) => turned(s, r))));
    const r: number[] = turns[mids.findIndex((v) => v <= 1.2 * Math.min(...mids) + NEAR / 10)]!;
    // 조금 옮기거나 두꺼워진 요소(2 mm 안)가 가운데를 끌지 않게, 어긋남의 가운데 값에서 멀리 벗어난 것은 다음 번에 뺀다
    const wide = Math.min(LOOSE, Math.max(NEAR, 5 * median(list.map((s) => off(s, { r, p, q })))));
    best = { r, p, q, in: seen.filter((s) => off(s, { r, p, q }) <= wide && turned(s, r) <= LOOSE) };
    if (best.in.length < enough) return null;
  }
  const { r, p, q } = best;
  const placed = best.in.filter((s) => s.at);
  const near = Math.min(LOOSE, Math.max(NEAR, 3 * median(best.in.map((s) => off(s, best!)))));
  // 형상의 점만 본 것이면 축을 견줄 수 없다: 모형의 끝에서 near만큼도 벌어지지 않는 각은 돌지 않은 것이다(반올림의 어긋남이 1e-6 rad쯤의 회전으로 읽힌다)
  const turn = Math.min(LOOSE, Math.max(TURN, placed.length ? 3 * median(placed.map((s) => turned(s, r))) : near / Math.max(1, ...best.in.map((s) => apart(s.p, p)))));
  const still = twist(r, ONE) <= turn && best.in.every((s) => apart(s.p, carryPoint({ r, from: p, to: q } as Motion, ...s.p)) <= near);
  if (still && near === NEAR && (turn === TURN || !placed.length)) return null;
  return { ...(still ? { r: ONE, from: [0, 0, 0], to: [0, 0, 0] } : { r, from: p, to: q }), near, turn, still, points: placed.length * 2 < best.in.length };
}

/** 회전 r을 조금 돌려(w) 어긋남의 제곱합을 줄인다. 한 줄로 늘어선 요소들처럼 정할 수 없는 축으로는 돌리지 않는다 */
function refine(list: readonly Seen[], r: readonly number[], p: P3, q: P3): number[] {
  const a = [0, 0, 0, 0, 0, 0];
  const b: P3 = [0, 0, 0];
  for (const s of list) {
    const [x, y, z] = spin(r, s.p[0] - p[0], s.p[1] - p[1], s.p[2] - p[2]);
    const e = [s.q[0] - q[0] - x, s.q[1] - q[1] - y, s.q[2] - q[2] - z] as const;
    [y * y + z * z, x * x + z * z, x * x + y * y, -x * y, -x * z, -y * z].forEach((v, k) => (a[k]! += v));
    [y * e[2] - z * e[1], z * e[0] - x * e[2], x * e[1] - y * e[0]].forEach((v, k) => (b[k]! += v));
  }
  const damp = 1e-6 * (a[0]! + a[1]! + a[2]!);
  if (!(damp > 0)) return [...r];
  const [d, e, f, g, h, i] = [a[0]! + damp, a[1]! + damp, a[2]! + damp, a[3]!, a[4]!, a[5]!];
  const [c0, c1, c2] = [e * f - i * i, h * i - g * f, g * i - e * h];
  const det = d * c0 + g * c1 + h * c2;
  if (!(Math.abs(det) > 0)) return [...r];
  const w: P3 = [
    (c0 * b[0] + c1 * b[1] + c2 * b[2]) / det,
    (c1 * b[0] + (d * f - h * h) * b[1] + (g * h - d * i) * b[2]) / det,
    (c2 * b[0] + (g * h - d * i) * b[1] + (d * e - g * g) * b[2]) / det,
  ];
  return join(around(w), r);
}

/** 돌아간 각(도). 수직축 둘레로만 돌았으면 upright이고, 위에서 볼 때 반시계 방향이 + */
export function angleOf(r: readonly number[]): { deg: number; upright: boolean } {
  const upright = r[8]! > 1 - 1e-9;
  const rad = upright ? Math.atan2(r[1]!, r[0]!) : 2 * Math.asin(Math.min(1, Math.hypot(...r.map((v, k) => v - ONE[k]!)) / Math.sqrt(8)));
  return { deg: (rad * 180) / Math.PI, upright };
}
