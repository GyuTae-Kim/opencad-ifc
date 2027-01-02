/**
 * 구덩이의 밑면을 넓히는 도형(134차에 diggauge.ts에서 옮김, 순수 — DOM 없음): 고리를 d만큼 넓힌 조각들과 줄이는 띠들, 점이 얼마나 떨어졌는지, 넓힌 넓이의 식, 비탈의 쪽들. 높이로 쌓는 것은 diggauge.ts, 사이에 좁게 남는 흙은 digridge.ts.
 *
 * - 넓힌 귀는 두 변을 옮긴 선이 만나는 데까지다. 60°보다 뾰족한 귀는 둘로 나눠 끊는다: 그래도 어느 쪽으로나 d만큼은 떨어져 있다
 * - 비탈의 쪽은 변마다의 네모와 귀마다의 세모꼴이고 저마다 평면이다: 거기서의 높이는 옮긴 거리로만 정해진다
 */
import { areaOf, type Cover, type Loops, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf } from './shelf';

export type P2 = readonly [number, number];
/** 땅에 닿는 밑면 하나: 둘레(속이 왼쪽)와, 파는 바닥의 높이(버림과 잡석의 밑) */
export interface DigBed {
  loops: Loops;
  floor: number;
  /** 기운 땅에서 켜마다 비탈이 다를 때(134차): 이것만의 켜와 작업 폭, 밑면의 변 하나에서 밖으로만 넓히는 것이면 그 변, 서로 겹치지 않는 조각들의 번호(볼록한 밑면 하나에서 나눈 것) */
  layers?: readonly DigLayer[];
  work?: number;
  side?: Side;
  foot?: number;
}
/** 변 하나의 바깥: 변 a → b와 바깥쪽 n, 두 끝이 옆의 비탈과 만나며 나가는 쪽(거리 1마다) */
export interface Side {
  a: P2;
  b: P2;
  n: P2;
  ma: P2;
  mb: P2;
}
/** 켜 하나: 위와 밑의 높이, 세로 1에 가로로 벌어지는 만큼 */
export interface DigLayer {
  top: number;
  bottom: number;
  slope: number;
}

export const meet = (a: Box, b: Box, by = 0): boolean => a[0] < b[2] + by && a[2] > b[0] - by && a[1] < b[3] + by && a[3] > b[1] - by;
/** 이보다 뾰족한 귀(바깥에서 꺾인 각의 코사인)는 둘로 나눠 끊는다: 속의 각 60°(그물의 반올림까지) */
const SHARP = -0.505;
/** 원으로 넓힐 때 한 바퀴의 변 */
const ROUND = 48;

/** 점이 변 위에 있다고 보는 거리(m) */
const ON = 1e-6;
export type Edge = { a: P2; b: P2; n: P2; l: number };
export const edgesIn = (p: readonly number[]): Edge[] => Array.from({ length: p.length / 2 }, (_, i): Edge => {
  const [a, b] = [[p[i * 2]!, p[i * 2 + 1]!], [p[(i * 2 + 2) % p.length]!, p[(i * 2 + 3) % p.length]!]] as [P2, P2];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { a, b, l, n: [(b[1] - a[1]) / l, (a[0] - b[0]) / l] };
}).filter((e) => e.l > 1e-6);
/** 귀 하나의 양옆 사이를 채우는 쪽들: 뾰족하면 둘로 */
function fans(m: P2, o: P2, sharp = SHARP): [P2, P2][] {
  const [turn, cos] = [m[0] * o[1] - m[1] * o[0], m[0] * o[0] + m[1] * o[1]];
  if (turn <= 1e-9 && cos > -0.999999) return [];
  if (cos >= sharp) return [[m, o]];
  const l = Math.hypot(m[0] + o[0], m[1] + o[1]);
  const mid: P2 = l > 1e-6 ? [(m[0] + o[0]) / l, (m[1] + o[1]) / l] : [0 - m[1], m[0]];
  return [[m, mid], [mid, o]];
}
/** 고리들(바깥은 반시계, 구멍은 시계 방향)을 바깥으로 d만큼 넓힌 것의 조각들: 서로 겹친다. round면 귀를 원으로(그 원에 내접해 조금 모자란다) */
export function widened(loops: Loops, d: number, out: Segs = [], round = false): Segs {
  for (const p of loops) {
    const all = d > 0 ? edgesIn(p) : [];
    // 볼록한 것은 넓힌 둘레 하나면 된다
    if (all.length > 2 && !round && all.every(({ n }, i) => ((o) => n[0] * o[1] - n[1] * o[0] > -1e-9 && n[0] * o[0] + n[1] * o[1] > -0.999)(all[(i + 1) % all.length]!.n)) && areaOf(segsOf(p)) > 0) {
      segsOf(all.flatMap(({ b, n }, i) => {
        const corners = fans(n, all[(i + 1) % all.length]!.n);
        return corners.length ? corners.flatMap(([u, v]) => ((k) => [b[0] + (u[0] + v[0]) * k, b[1] + (u[1] + v[1]) * k])(d / (1 + u[0] * v[0] + u[1] * v[1]))) : [b[0] + n[0] * d, b[1] + n[1] * d];
      }), out);
      continue;
    }
    segsOf(p, out);
    skirt(all, d, out, round);
  }
  return out;
}
/** 변마다 바깥으로 d만큼의 띠와, 귀를 채우는 쪽들 */
function skirt(all: readonly Edge[], d: number, out: Segs, round: boolean, sharp = SHARP): void {
  all.forEach(({ a, b, n }, i) => {
    segsOf([a[0], a[1], a[0] + n[0] * d, a[1] + n[1] * d, b[0] + n[0] * d, b[1] + n[1] * d, b[0], b[1]], out);
    const o = all[(i + 1) % all.length]!.n;
    for (const [u, v] of fans(n, o, sharp)) {
      if (round) {
        const from = Math.atan2(u[1], u[0]);
        const sweep = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
        const k = Math.max(1, Math.ceil((Math.abs(sweep) * ROUND) / (2 * Math.PI)));
        segsOf([b[0], b[1], ...Array.from({ length: k + 1 }, (_, j) => [b[0] + d * Math.cos(from + (sweep * j) / k), b[1] + d * Math.sin(from + (sweep * j) / k)]).flat()], out);
        continue;
      }
      const k = d / (1 + u[0] * v[0] + u[1] * v[1]);
      segsOf([b[0], b[1], b[0] + u[0] * d, b[1] + u[1] * d, b[0] + (u[0] + v[0]) * k, b[1] + (u[1] + v[1]) * k, b[0] + v[0] * d, b[1] + v[1] * d], out);
    }
  });
}
/** 줄일 때는 안으로 꺾인 90°보다 뾰족한 귀부터 나눠 끊는다: 두 구덩이가 비스듬히 만난 데의 뾰족한 흙도 얼마쯤 함께 판다 */
const BLUNT = -1e-3;
/** 둘레의 안쪽으로 d만큼의 띠들: 도형에서 이것을 빼면 d만큼 줄인 것이다 */
export function rimsOf(loops: Loops, d: number, round = false): Segs {
  const out: Segs = [];
  for (const l of loops) skirt(edgesIn(l.reduceRight<number[]>((m, _, k) => (k % 2 ? m : (m.push(l[k]!, l[k + 1]!), m)), [])), d, out, round, BLUNT);
  return out;
}
/** 고리들의 변마다, 그리고 뾰족해서 나눠 끊은 귀마다의 바깥 */
export function sidesOf(loops: Loops): Side[] {
  const out: Side[] = [];
  for (const p of loops) {
    const all = edgesIn(p);
    const turn = (u: P2, v: P2): P2 => ((k) => [(u[0] + v[0]) / k, (u[1] + v[1]) / k])(1 + u[0] * v[0] + u[1] * v[1]);
    const corners = all.map(({ n }, i) => fans(n, all[(i + 1) % all.length]!.n));
    all.forEach(({ a, b, n }, i) => {
      const [before, after] = [corners.at(i - 1)!, corners[i]!];
      out.push({ a, b, n, ma: before.length ? turn(...before.at(-1)!) : n, mb: after.length ? turn(...after[0]!) : n });
      if (after.length > 1) out.push({ a: b, b, n: after[0]![1], ma: turn(...after[0]!), mb: turn(...after[1]!) });
    });
  }
  return out;
}
/** 변 하나의 바깥을 거리 r0에서 r1까지 두른 것(반시계) */
export const stripOf = ({ a, b, ma, mb }: Side, r0: number, r1: number): number[] => [a[0] + ma[0] * r0, a[1] + ma[1] * r0, a[0] + ma[0] * r1, a[1] + ma[1] * r1, b[0] + mb[0] * r1, b[1] + mb[1] * r1, b[0] + mb[0] * r0, b[1] + mb[1] * r0];
/** 밑면 하나를 d만큼 넓힌 조각들 */
export const spread = (bed: DigBed, d: number, out: Segs = []): Segs => (bed.side ? (d > 0 ? segsOf(stripOf(bed.side, 0, d), out) : out) : widened(bed.loops, d, out));
/** 점에서 고리들까지: widened로 얼마나 넓혀야 그 점이 드는지. 속이면 0 */
export function reachOf(loops: Loops, cover: Cover, x: number, y: number, side?: Side): number {
  if (side) {
    const { a, b, n, ma, mb } = side;
    const r = (x - a[0]) * n[0] + (y - a[1]) * n[1];
    const along = (px: number, py: number): number => py * n[0] - px * n[1];
    return r >= 0 - ON && along(x - a[0] - ma[0] * r, y - a[1] - ma[1] * r) >= 0 - ON && along(x - b[0] - mb[0] * r, y - b[1] - mb[1] * r) <= ON ? Math.max(0, r) : Infinity;
  }
  if (cover.has(x, y)) return 0;
  let best = Infinity;
  for (const p of loops) {
    const all = edgesIn(p);
    all.forEach(({ a, b, n, l }, i) => {
      const t = (x - a[0]) * n[0] + (y - a[1]) * n[1];
      const s = (y - a[1]) * n[0] - (x - a[0]) * n[1];
      // 변 위에 꼭 놓인 점은 반올림으로 안도 밖도 아니다: 1 µm까지는 변 위로 본다
      if (t >= 0 - ON && t < best && s >= 0 - ON && s <= l + ON) best = Math.max(0, t);
      const [vx, vy] = [x - b[0], y - b[1]];
      for (const [u, v] of fans(n, all[(i + 1) % all.length]!.n)) if (u[0] * vy - u[1] * vx >= 0 - ON && vx * v[1] - vy * v[0] >= 0 - ON) best = Math.min(best, Math.max(0, vx * u[0] + vy * u[1], vx * v[0] + vy * v[1]));
    });
  }
  return best;
}

export type Box = readonly [number, number, number, number];
export const boxSegs = ([x0, y0, x1, y1]: Box): Segs => segsOf([x0, y0, x1, y0, x1, y1, x0, y1]);
/** 밑면 하나를 넓힌 넓이의 식(볼록한 고리 하나일 때만)과, 둘러싼 상자가 넓힌 폭의 몇 배까지 나가는지 */
export interface Shape {
  box: Box;
  far: number;
  own?: { a: number; b: number; c: number };
}
export function shapeOf(loops: Loops, side?: Side): Shape {
  if (side) {
    const { a, b, n, ma, mb } = side;
    return { box: boxOf([...a, ...b]), far: Math.max(Math.hypot(...ma), Math.hypot(...mb)), own: { a: 0, b: Math.hypot(b[0] - a[0], b[1] - a[1]), c: ((mb[1] - ma[1]) * n[0] - (mb[0] - ma[0]) * n[1]) / 2 } };
  }
  let far = 1;
  let [corners, around, area, round] = [0, 0, 0, loops.length === 1];
  for (const p of loops) {
    const all = edgesIn(p);
    all.forEach(({ n, l }, i) => {
      const o = all[(i + 1) % all.length]!.n;
      around += l;
      if (n[0] * o[1] - n[1] * o[0] < -1e-9) round = false;
      for (const [u, v] of fans(n, o)) {
        const k = 1 + u[0] * v[0] + u[1] * v[1];
        far = Math.max(far, Math.hypot(u[0] + v[0], u[1] + v[1]) / k);
        corners += Math.abs(u[0] * v[1] - u[1] * v[0]) / k;
      }
    });
    area += areaOf(segsOf(p));
  }
  return { box: boxOf(loops.flat()), far, ...(round ? { own: { a: area, b: around, c: corners } } : {}) };
}

/** 높이 a에서 b로 오르는 동안 비탈이 벌어진 만큼 */
export const runIn = (layers: readonly DigLayer[], a: number, b: number): number => layers.reduce((s, l) => s + Math.max(0, Math.min(b, l.top) - Math.max(a, l.bottom)) * l.slope, 0);

/** 비탈의 쪽 하나: 위에서 본 볼록한 둘레(반시계)와, 거기서의 높이 z = at[0]·x + at[1]·y + at[2] */
export interface Facet {
  ring: number[];
  at: [number, number, number];
}
/** 밑면을 work만큼 넓힌 바닥에서 높이 top까지 오르는 비탈의 쪽들. 곧게 선 켜에는 쪽이 없다 */
export function facetsOf({ loops, floor, side }: DigBed, layers: readonly DigLayer[], work: number, top: number): Facet[] {
  const steps: { r0: number; r1: number; z0: number; z1: number }[] = [];
  let r = work;
  for (const l of [...layers].reverse()) {
    const [z0, z1] = [Math.max(floor, l.bottom), Math.min(top, l.top)];
    if (!(z1 > z0) || !(l.slope > 0)) continue;
    steps.push({ r0: r, r1: r + (z1 - z0) * l.slope, z0, z1 });
    r += (z1 - z0) * l.slope;
  }
  const out: Facet[] = [];
  if (side) return steps.map(({ r0, r1, z0, z1 }) => ((k) => ({ ring: stripOf(side, r0, r1), at: [side.n[0] * k, side.n[1] * k, z0 - (r0 + side.a[0] * side.n[0] + side.a[1] * side.n[1]) * k] as Facet['at'] }))((z1 - z0) / (r1 - r0)));
  for (const p of loops) {
    const all = edgesIn(p);
    all.forEach(({ a, b, n }, i) => {
      for (const { r0, r1, z0, z1 } of steps) {
        const k = (z1 - z0) / (r1 - r0);
        /** 점 o에서 쪽 u로 r만큼 나간 데의 높이 */
        const at = (o: P2, u: P2): Facet['at'] => [u[0] * k, u[1] * k, z0 - (r0 + o[0] * u[0] + o[1] * u[1]) * k];
        out.push({ ring: [a[0] + n[0] * r0, a[1] + n[1] * r0, a[0] + n[0] * r1, a[1] + n[1] * r1, b[0] + n[0] * r1, b[1] + n[1] * r1, b[0] + n[0] * r0, b[1] + n[1] * r0], at: at(a, n) });
        for (const [u, v] of fans(n, all[(i + 1) % all.length]!.n)) {
          const c = 1 / (1 + u[0] * v[0] + u[1] * v[1]);
          const m: P2 = [(u[0] + v[0]) * c, (u[1] + v[1]) * c];
          const go = (w: P2, d: number): [number, number] => [b[0] + w[0] * d, b[1] + w[1] * d];
          out.push({ ring: [go(u, r0), go(u, r1), go(m, r1), go(m, r0)].flat(), at: at(b, u) }, { ring: [go(m, r0), go(m, r1), go(v, r1), go(v, r0)].flat(), at: at(b, v) });
        }
      }
    });
  }
  return out;
}

/** 재는 높이를 경계에서 띄우는 거리(m), 나누기를 그치는 몫, 나누는 횟수 */
export const OFF = 1e-5;
const NEAR = 2e-7;
/** 토막 하나에서 이만큼은 다르지 않은 것으로(m³): 10 mL. 얇은 버림의 몫까지 그 몫의 백만분의 일로 재면 기운 밑면에서 몇 초가 더 든다 */
const DROP = 1e-5;
const DEEP = 9;
/** 넓이를 높이 a에서 b까지 쌓는다. 셈하지 못한 높이가 있으면 null. near와 drop은 다르지 않은 것으로 보는 몫과 부피, off는 두 끝에서 띄우는 거리 */
export function* stacked(area: (z: number) => Paced<number | null>, a: number, b: number, near = NEAR, off = OFF, drop = DROP): Paced<number | null> {
  const [lo, hi] = [a + Math.min(off, (b - a) / 8), b - Math.min(off, (b - a) / 8)];
  if (!(hi > lo)) return 0;
  const part = function* (x: number, y: number, fx: number, fm: number, fy: number, depth: number): Paced<number | null> {
    const m = (x + y) / 2;
    const [p, q] = [yield* area((x + m) / 2), yield* area((m + y) / 2)];
    if (p === null || q === null) return null;
    const whole = ((y - x) / 6) * (fx + 4 * fm + fy);
    const halves = ((y - x) / 12) * (fx + 4 * p + 2 * fm + 4 * q + fy);
    // 사이의 흙을 함께 파기 시작하는 높이에서는 넓이가 뛴다: 끝까지 나눠도 맞지 않는 토막은 모자라지 않게 가장 넓은 것으로 센다
    const even = Math.abs(halves - whole) <= Math.max(near * Math.abs(halves), drop);
    if (depth >= DEEP && !even) return (y - x) * Math.max(fx, p, fm, q, fy);
    if (even) return halves + (halves - whole) / 15;
    const left = yield* part(x, m, fx, p, fm, depth + 1);
    const right = left === null ? null : yield* part(m, y, fm, q, fy, depth + 1);
    return left === null || right === null ? null : left + right;
  };
  const [fa, fm, fb] = [yield* area(lo), yield* area((lo + hi) / 2), yield* area(hi)];
  if (fa === null || fm === null || fb === null) return null;
  const got = yield* part(lo, hi, fa, fm, fb, 0);
  return got === null ? null : (got * (b - a)) / (hi - lo);
}
