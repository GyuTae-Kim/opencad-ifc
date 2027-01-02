/**
 * 기초와 지하층을 지을 구덩이의 도형(133차, 순수 — DOM 없음): 땅에 닿는 밑면마다 작업 폭만큼 넓힌 바닥에서 켜마다의 비탈로 올라온 것을 모두 더한 구덩이의 단면과, 그것을 높이로 쌓은 부피. 무엇이 묻히는지와 켜와 두께는 digjobs.ts, 넣은 값은 digbook.ts.
 *
 * - 밑면 하나의 구덩이는 높이 z에서 「밑면의 둘레를 작업 폭 + 거기까지 비탈로 벌어진 만큼 옮긴 것」이다. 귀에서는 두 면의 비탈이 만나는 데까지다. 60°보다 뾰족한 귀는 둘로 나눠 끊는다: 그래도 어느 쪽으로나 그만큼은 떨어져 있다
 * - 온 구덩이는 그것들을 더한 것이라 겹친 데는 한 번만 센다. 깊은 기초의 비탈이 얕은 기초의 밑으로 들어가는 것도 그대로 나온다
 * - 사이에 남는 흙: 어느 높이에서든 남는 흙의 폭이 넣은 값보다 좁으면 그 높이에서 함께 판다. 위로 갈수록 좁으므로 위가 남고 밑이 파이는 일은 없다
 * - 부피는 밑면마다 낸다: 그 밑면의 구덩이에서, 더 깊은 이웃 구덩이들과 겹친 데를 뺀 것을 높이로 쌓는다. 홀로 선 볼록한 밑면의 넓이는 「밑 + 둘레 × 폭 + 귀 × 폭²」의 식 그대로다. 사이에 남는 흙을 함께 파는 몫만 온 둘레에서 잰다
 * - 부피는 단면의 넓이를 높이로 쌓은 것이다. 비탈의 넓이는 높이의 제곱까지라 세 높이에서 재면 꼭 맞고, 구덩이들이 만나기 시작하는 높이에서는 반으로 나눠 다시 잰다
 * - 일의 양: 밑면마다 곁에 있는 밑면의 변의 수 × 재는 높이 몇
 */
import { patchesOf } from './areagauge';
import { areaOf, Cover, type Loops, loopsIn, outlineOf, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf } from './shelf';
import { shrunk } from './walkmath';

export type P2 = readonly [number, number];
/** 땅에 닿는 밑면 하나: 둘레(속이 왼쪽)와, 파는 바닥의 높이(버림과 잡석의 밑) */
export interface DigBed {
  loops: Loops;
  floor: number;
}
/** 켜 하나: 위와 밑의 높이, 세로 1에 가로로 벌어지는 만큼 */
export interface DigLayer {
  top: number;
  bottom: number;
  slope: number;
}

const meet = (a: readonly [number, number, number, number], b: readonly [number, number, number, number], by = 0): boolean => a[0] < b[2] + by && a[2] > b[0] - by && a[1] < b[3] + by && a[3] > b[1] - by;
/** 이보다 뾰족한 귀(바깥에서 꺾인 각의 코사인)는 둘로 나눠 끊는다: 속의 각 60°(그물의 반올림까지) */
const SHARP = -0.505;
/** 원으로 넓힐 때 한 바퀴의 변 */
const ROUND = 48;

/** 점이 변 위에 있다고 보는 거리(m) */
const ON = 1e-6;
type Edge = { a: P2; b: P2; n: P2; l: number };
const edgesIn = (p: readonly number[]): Edge[] => Array.from({ length: p.length / 2 }, (_, i): Edge => {
  const [a, b] = [[p[i * 2]!, p[i * 2 + 1]!], [p[(i * 2 + 2) % p.length]!, p[(i * 2 + 3) % p.length]!]] as [P2, P2];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { a, b, l, n: [(b[1] - a[1]) / l, (a[0] - b[0]) / l] };
}).filter((e) => e.l > 1e-6);
/** 귀 하나의 양옆 사이를 채우는 쪽들: 뾰족하면 둘로 */
function fans(m: P2, o: P2): [P2, P2][] {
  const [turn, cos] = [m[0] * o[1] - m[1] * o[0], m[0] * o[0] + m[1] * o[1]];
  if (turn <= 1e-9 && cos > -0.999999) return [];
  if (cos >= SHARP) return [[m, o]];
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
    all.forEach(({ a, b, n }, i) => {
      segsOf([a[0], a[1], a[0] + n[0] * d, a[1] + n[1] * d, b[0] + n[0] * d, b[1] + n[1] * d, b[0], b[1]], out);
      const o = all[(i + 1) % all.length]!.n;
      for (const [u, v] of fans(n, o)) {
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
  return out;
}
/** 점에서 고리들까지: widened로 얼마나 넓혀야 그 점이 드는지. 속이면 0 */
export function reachOf(loops: Loops, cover: Cover, x: number, y: number): number {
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

type Box = readonly [number, number, number, number];
/** 밑면 하나를 넓힌 넓이의 식(볼록한 고리 하나일 때만)과, 둘러싼 상자가 넓힌 폭의 몇 배까지 나가는지 */
interface Shape {
  box: Box;
  far: number;
  own?: { a: number; b: number; c: number };
}
function shapeOf(loops: Loops): Shape {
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
export class Pit {
  private readonly covers: Cover[];
  private readonly shapes: Shape[];
  /** beds는 깊은 것부터, layers는 위의 것부터. neck은 함께 파는 남는 흙의 폭(넣지 않았으면 0) */
  constructor(readonly beds: readonly DigBed[], readonly layers: readonly DigLayer[], readonly work: number, readonly neck = 0) {
    this.covers = beds.map((b) => new Cover(b.loops.flatMap((l) => segsOf(l))));
    this.shapes = beds.map((b) => shapeOf(b.loops));
  }
  /** 밑면 i의 구덩이를 높이 z에서 두르는 상자 */
  private reach(i: number, z: number): Box {
    const [{ box, far }, b] = [this.shapes[i]!, this.beds[i]!];
    const d = (this.work + this.run(b.floor, z)) * far;
    return [box[0] - d, box[1] - d, box[2] + d, box[3] + d];
  }
  /** 높이 a에서 b까지 파내는 부피. 셈하지 못하면 null */
  *volume(a: number, b: number): Paced<number | null> {
    const boxes = this.beds.map((_, i) => this.reach(i, b));
    let sum = 0;
    for (const [i, bed] of this.beds.entries()) {
      if (bed.floor >= b) continue;
      yield;
      // 깊은 것부터 놓여 있다: 앞선 것과 겹친 데는 앞선 것의 몫이다
      const near = boxes.flatMap((x, j) => (j < i && this.beds[j]!.floor < b && meet(x, boxes[i]!) ? [j] : []));
      const own = this.shapes[i]!.own;
      const area = function* (this: Pit, z: number): Paced<number | null> {
        const d = this.work + this.run(bed.floor, z);
        const mine = own && own.a + own.b * d + own.c * d * d;
        const here = this.reach(i, z);
        const others = near.filter((j) => this.beds[j]!.floor <= z && meet(this.reach(j, z), here));
        if (mine !== undefined && !others.length) return mine;
        const parts = widened(bed.loops, d);
        const rest: Segs = [];
        for (const j of others) widened(this.beds[j]!.loops, this.work + this.run(this.beds[j]!.floor, z), rest);
        return areaIn(yield* outlineOf([parts, rest], (has) => has(0) && !has(1)));
      }.bind(this);
      const stops = [Math.max(a, bed.floor), ...near.map((j) => this.beds[j]!.floor).filter((z) => z > Math.max(a, bed.floor) + 1e-6 && z < b - 1e-6), b].sort((p, q) => p - q);
      for (let k = 1; k < stops.length; k++) {
        const got = yield* stacked(area, stops[k - 1]!, stops[k]!);
        if (got === null) return null;
        sum += got;
      }
    }
    if (!(this.neck > 0)) return sum;
    // 사이에 남는 흙: 곁에 있는 것끼리 묶어 저마다
    for (const list of this.groups(b)) {
      if (list.length < 2 && this.shapes[list[0]!]!.own) continue;
      const more = function* (this: Pit, z: number): Paced<number | null> {
        const plain = yield* this.union(z, list);
        const shut = plain && (yield* this.closed(plain));
        return shut && areaOf(shut) - areaOf(plain);
      }.bind(this);
      // 새 바닥이 드는 높이에서 끊되 너무 잘게는 아니다: 한번 생긴 사이는 비탈이 만날 때까지 이어지므로 그 사이의 것은 밑의 나누기가 찾는다
      const stops = [...list.map((j) => this.beds[j]!.floor).filter((z) => z > a + 1e-6 && z < b - 1e-6).sort((p, q) => p - q).reduce<number[]>((l, z) => (z - l.at(-1)! < APART ? l : [...l, z]), [a]), b];
      for (let k = 1; k < stops.length; k++) {
        // 사이는 높이 neck ÷ (2 × 비탈) 안에 생겼다 없어진다: 그 안에 둘은 재게 나눈다
        const [x, y] = [stops[k - 1]!, stops[k]!];
        const parts = Math.max(1, Math.ceil((this.run(x, y) / this.neck) * 1.01));
        for (let i = 0; i < parts; i++) {
          const got = yield* stacked(more, x + ((y - x) * i) / parts, x + ((y - x) * (i + 1)) / parts, 1e-4);
          if (got === null) return null;
          sum += got;
        }
      }
    }
    return sum;
  }
  /** 높이 b까지 올라왔을 때 남는 흙의 폭 안에서 이어지는 밑면들 */
  private groups(b: number): number[][] {
    const boxes = this.beds.map((_, i) => this.reach(i, b));
    const root = this.beds.map((_, i) => i);
    const of = (i: number): number => (root[i] === i ? i : (root[i] = of(root[i]!)));
    boxes.forEach((x, i) => boxes.forEach((y, j) => j < i && this.beds[i]!.floor < b && this.beds[j]!.floor < b && meet(x, y, this.neck) && (root[of(i)] = of(j))));
    const by = new Map<number, number[]>();
    this.beds.forEach((bed, i) => bed.floor < b && ((r) => by.get(r)?.push(i) ?? by.set(r, [i]))(of(i)));
    return [...by.values()];
  }
  /** 그 밑면들의 구덩이를 더한 둘레 */
  private *union(z: number, list: readonly number[]): Paced<Segs | null> {
    const all: Segs = [];
    for (const i of list) if (this.beds[i]!.floor <= z) widened(this.beds[i]!.loops, this.work + this.run(this.beds[i]!.floor, z), all);
    return all.length ? yield* outlineOf([all], (has) => has(0)) : all;
  }
  /** 좁게 남는 흙까지 판 둘레: 반씩 넓혀 합쳐진 데를 다시 반씩 줄인다 */
  private *closed(own: Segs): Paced<Segs | null> {
    if (!own.length) return own;
    const half = this.neck / 2;
    const wide = yield* outlineOf([widened(loopsIn(own), half)], (has) => has(0));
    const back = wide && (yield* shrunk(wide, loopsIn(wide), half));
    return back && (yield* outlineOf([own, back], (has) => has(0) || has(1)));
  }
  /** 높이 a에서 b로 오르는 동안 비탈이 벌어진 만큼 */
  run(a: number, b: number): number {
    return this.layers.reduce((s, l) => s + Math.max(0, Math.min(b, l.top) - Math.max(a, l.bottom)) * l.slope, 0);
  }
  /** 높이 z의 단면의 둘레. 셈하지 못하면 null */
  *at(z: number): Paced<Segs | null> {
    const own = yield* this.union(z, this.beds.map((_, i) => i));
    return own && this.neck > 0 ? yield* this.closed(own) : own;
  }
  /** 점에서 구덩이의 바닥의 높이(사이에 남는 흙은 보지 않은 것). 파지 않는 데면 Infinity */
  under(x: number, y: number): number {
    let best = Infinity;
    this.beds.forEach((b, i) => {
      const { box: o, far } = this.shapes[i]!;
      if (b.floor >= best) return;
      const most = (this.work + this.run(b.floor, this.layers[0]!.top)) * far;
      if (Math.max(o[0] - x, x - o[2], o[1] - y, y - o[3]) > most) return;
      let rest = reachOf(b.loops, this.covers[i]!, x, y) - this.work;
      let z = b.floor;
      for (const l of [...this.layers].reverse()) {
        if (rest <= 0) break;
        const high = l.top - Math.max(z, l.bottom);
        if (high <= 0) continue;
        const go = l.slope * high;
        if (go >= rest) ((z = Math.max(z, l.bottom) + rest / l.slope), (rest = 0));
        else ((z = l.top), (rest -= go));
      }
      if (rest <= 0) best = Math.min(best, z);
    });
    return best;
  }
}

/** 재는 높이를 경계에서 띄우는 거리(m), 나누기를 그치는 몫, 나누는 횟수 */
export const OFF = 1e-5;
const NEAR = 2e-7;
/** 좁은 흙을 셀 때 높이를 끊는 가장 작은 간격(m) */
const APART = 0.25;
/** 토막 하나에서 이만큼은 다르지 않은 것으로(m³): 10 mL. 얇은 버림의 몫까지 그 몫의 백만분의 일로 재면 기운 밑면에서 몇 초가 더 든다 */
const DROP = 1e-5;
const DEEP = 9;
/** 넓이를 높이 a에서 b까지 쌓는다. 셈하지 못한 높이가 있으면 null */
export function* stacked(area: (z: number) => Paced<number | null>, a: number, b: number, near = NEAR): Paced<number | null> {
  const [lo, hi] = [a + OFF, b - OFF];
  if (!(hi > lo)) return 0;
  const part = function* (x: number, y: number, fx: number, fm: number, fy: number, depth: number): Paced<number | null> {
    const m = (x + y) / 2;
    const [p, q] = [yield* area((x + m) / 2), yield* area((m + y) / 2)];
    if (p === null || q === null) return null;
    const whole = ((y - x) / 6) * (fx + 4 * fm + fy);
    const halves = ((y - x) / 12) * (fx + 4 * p + 2 * fm + 4 * q + fy);
    // 사이의 흙을 함께 파기 시작하는 높이에서는 넓이가 뛴다: 끝까지 나눠도 맞지 않는 토막은 모자라지 않게 가장 넓은 것으로 센다
    const even = Math.abs(halves - whole) <= Math.max(near * Math.abs(halves), DROP);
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

/** 도형 what이 within을 얼마나 벗어나는지: within을 몇 m 넓히면 다 드는지(1 cm까지, 모자라지 않게). 벗어나지 않으면 0 */
export function* beyond(what: Segs, within: Segs): Paced<number | null> {
  const loops = loopsIn(within);
  const left = function* (d: number): Paced<number | null> {
    const got = yield* outlineOf([what, widened(loops, d, [], true)], (has) => has(0) && !has(1));
    return got && patchesOf(loopsIn(got)).reduce((s, p) => s + p.area, 0);
  };
  return yield* leastOf(left, within, what);
}
/** 도형 what에 든 other를 비키려면 what을 몇 m 물려야 하는지(1 cm까지, 모자라지 않게). 들지 않으면 0 */
export function* intrusion(what: Segs, other: Segs): Paced<number | null> {
  // 물린 what = what에서 둘레의 바깥을 그만큼 넓힌 것을 뺀 것
  const rims = loopsIn(what).map((l) => l.reduceRight<number[]>((m, _, k) => (k % 2 ? m : (m.push(l[k]!, l[k + 1]!), m)), []));
  const left = function* (d: number): Paced<number | null> {
    const bands: Segs = [];
    for (const l of rims) for (const s of [widened([l], d, [], true).slice(l.length * 2)]) for (const v of s) bands.push(v);
    const got = yield* outlineOf([what, other, bands], (has) => has(0) && has(1) && !has(2));
    return got && patchesOf(loopsIn(got)).reduce((s, p) => s + p.area, 0);
  };
  return yield* leastOf(left, what, other);
}
/** 남는 넓이가 없어지는 가장 작은 거리 */
function* leastOf(left: (d: number) => Paced<number | null>, a: Segs, b: Segs): Paced<number | null> {
  const first = yield* left(0);
  if (first === null) return null;
  if (first < 1e-4) return 0;
  const all = [...a, ...b];
  const [xs, ys] = [0, 1].map((k) => all.filter((_, i) => i % 2 === k)) as [number[], number[]];
  const wide = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity) - l.reduce((m, v) => Math.min(m, v), Infinity);
  let [lo, hi] = [0, Math.hypot(wide(xs), wide(ys))];
  while (hi - lo > 5e-3) {
    const m = (lo + hi) / 2;
    const got = yield* left(m);
    if (got === null) return null;
    if (got < 1e-6) hi = m;
    else lo = m;
  }
  return hi;
}
export const areaIn = (segs: Segs | null): number | null => segs && areaOf(segs);
/** 두 둘레 사이의 가장 가까운 거리 */
export function roomFor(a: Segs, b: Segs): number {
  let best = Infinity;
  const point = (px: number, py: number, s: Segs, i: number): number => {
    const [ax, ay, dx, dy] = [s[i]!, s[i + 1]!, s[i + 2]! - s[i]!, s[i + 3]! - s[i + 1]!];
    const k = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - ax - dx * k, py - ay - dy * k);
  };
  for (let i = 0; i + 3 < a.length; i += 4) for (let j = 0; j + 3 < b.length; j += 4) best = Math.min(best, point(a[i]!, a[i + 1]!, b, j), point(b[j]!, b[j + 1]!, a, i));
  return best;
}
