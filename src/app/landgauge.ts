/**
 * 기운 땅의 셈(134차, 순수 — DOM 없음): 세모들로 된 땅의 면에서 어느 둘레 속의 부피와 넓이, 어느 높이보다 높은 데의 둘레와 등고선, 둘레 속의 가장 높은 데와 낮은 데, 땅을 아는 데의 가. 점이나 지형에서 세모를 얻는 것은 landmesh.ts, 구덩이는 diggauge.ts, 땅고르기는 gradejobs.ts.
 *
 * - 세모는 위에서 보아 서로 겹치지 않고 반시계 방향이다. 세모마다 높이가 평면이라, 둘레를 세모로 잘라 식으로 더한 부피는 어림이 아니다
 * - 둘레는 고리들이다(바깥은 반시계, 구멍은 시계 방향). 세모마다 고리를 반평면으로 차례로 자른다: 오목한 고리는 자른 줄을 따라 되돌아오는 변이 생기지만 부호 있는 넓이에서는 지워지므로, 점이 속인지를 묻지 않는다.
 *   그래서 둘레가 세모의 변과 꼭 겹쳐도 두 번 세거나 빠뜨리지 않는다
 * - 세모가 없는 데의 땅은 모른다. 거기 든 둘레는 세지 않으므로, 부르는 쪽이 아는 넓이(known)와 견주어 말한다
 * - 일의 양: 둘레의 변의 수 + 세모의 수에 그 로그를 곱한 것. 세모를 반씩 갈라 그 상자로 둘레를 미리 자른다
 */
import { type Box, type Facet, meet, type P2 } from './digshape';
import { areaOf, Cover, type Loops, outlineOf, segsOf, type Segs, shadowIn } from './planarea';
import { toEnd } from './plancut';
import { boxOf, Shelf } from './shelf';

/** 볼록한 둘레에서 a·x + b·y + c ≥ 0인 쪽. 오목한 고리도 부호 있는 넓이는 맞는다 */
export function halfOf(p: readonly number[], a: number, b: number, c: number): number[] {
  const out: number[] = [];
  const n = p.length;
  if (!n) return out;
  let [x, y] = [p[n - 2]!, p[n - 1]!];
  let s = a * x + b * y + c;
  for (let i = 0; i < n; i += 2) {
    const [u, v] = [p[i]!, p[i + 1]!];
    const t = a * u + b * v + c;
    if ((s > 0 && t < 0) || (s < 0 && t > 0)) ((k) => out.push(x + (u - x) * k, y + (v - y) * k))(s / (s - t));
    if (t >= 0) out.push(u, v);
    [x, y, s] = [u, v, t];
  }
  return out;
}
/** 고리를 볼록한 고리 by(반시계)의 속으로 자른다 */
export function clippedBy(p: readonly number[], by: readonly number[]): number[] {
  let out = p as number[];
  for (let i = 0, j = by.length - 2; i < by.length && out.length; j = i, i += 2) {
    const [ax, ay, bx, by_] = [by[j]!, by[j + 1]!, by[i]!, by[i + 1]!];
    const [nx, ny] = [ay - by_, bx - ax];
    out = halfOf(out, nx, ny, 0 - nx * ax - ny * ay);
  }
  return out;
}
/** 고리의 부호 있는 넓이 */
export function ringArea(p: readonly number[]): number {
  const [ox, oy] = [p[0] ?? 0, p[1] ?? 0];
  let s = 0;
  for (let i = 2; i + 3 < p.length; i += 2) s += (p[i]! - ox) * (p[i + 3]! - oy) - (p[i + 2]! - ox) * (p[i + 1]! - oy);
  return s / 2;
}
/** 고리 속에서 a·x + b·y + c를 더한 것 */
export function under(p: readonly number[], a: number, b: number, c: number): number {
  const [ox, oy] = [p[0] ?? 0, p[1] ?? 0];
  const f0 = a * ox + b * oy + c;
  let s = 0;
  for (let i = 2; i + 3 < p.length; i += 2) {
    const [x1, y1, x2, y2] = [p[i]! - ox, p[i + 1]! - oy, p[i + 2]! - ox, p[i + 3]! - oy];
    s += (x1 * y2 - x2 * y1) * (3 * f0 + a * (x1 + x2) + b * (y1 + y2));
  }
  return s / 6;
}

/** 땅의 한 자리와 높이 */
export type Spot = readonly [x: number, y: number, z: number];
/** 상자들을 그 평균 크기의 칸에 나눠 담아, 상자에 걸친 것의 차례를 작은 것부터 준다 */
export function placesOf(boxes: readonly Box[]): (box: Box) => number[] {
  const size = Math.max(0.5, boxes.reduce((s, b) => s + Math.max(b[2] - b[0], b[3] - b[1]), 0) / (boxes.length || 1));
  const shelf = new Shelf<number>(size);
  boxes.forEach((b, i) => shelf.add([...b], i));
  return (box) => {
    const out = new Set<number>();
    shelf.some([...box], (i) => (out.add(i), false));
    return [...out].sort((a, b) => a - b);
  };
}
/** 둘레가 세모의 상자에 다 들었으면 더 자르지 않는 세모의 수 */
const FEW = 6;

export class Land {
  readonly count: number;
  /** 가장 낮은 데와 높은 데. 세모가 없으면 Infinity와 -Infinity */
  readonly low: number = Infinity;
  readonly high: number = -Infinity;
  /** 세모마다 높이의 평면 z = a·x + b·y + c */
  private readonly planes: Float64Array;
  private readonly boxes: Box[];
  private places: ((box: Box) => number[]) | null = null;
  private edge: Segs | null = null;
  /** T는 세모마다 점 xyz 셋씩(반시계) */
  constructor(readonly T: ArrayLike<number>) {
    this.count = Math.floor(T.length / 9);
    this.planes = new Float64Array(this.count * 3);
    this.boxes = [];
    for (let i = 0; i < this.count; i++) {
      const o = i * 9;
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = [T[o]!, T[o + 1]!, T[o + 2]!, T[o + 3]!, T[o + 4]!, T[o + 5]!, T[o + 6]!, T[o + 7]!, T[o + 8]!];
      const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      const a = ((bz - az) * (cy - ay) - (cz - az) * (by - ay)) / d;
      const b = ((cz - az) * (bx - ax) - (bz - az) * (cx - ax)) / d;
      this.planes.set([a, b, az - a * ax - b * ay], i * 3);
      this.boxes.push([Math.min(ax, bx, cx), Math.min(ay, by, cy), Math.max(ax, bx, cx), Math.max(ay, by, cy)]);
      this.low = Math.min(this.low, az, bz, cz);
      this.high = Math.max(this.high, az, bz, cz);
    }
  }
  private list(box: Box): number[] {
    if (this.count <= FEW) return this.boxes.flatMap((b, i) => (meet(b, box, 1e-9) ? [i] : []));
    return (this.places ??= placesOf(this.boxes))(box);
  }
  /** 상자에 걸친 세모들만 */
  near(box: Box): Land {
    const own = this.list(box);
    if (own.length === this.count) return this;
    const T = new Float64Array(own.length * 9);
    own.forEach((t, i) => {
      for (let k = 0; k < 9; k++) T[i * 9 + k] = this.T[t * 9 + k]!;
    });
    return new Land(T);
  }
  /** 위아래를 뒤집은 것: 돋우는 데를 파는 데처럼 셈한다 */
  flipped(): Land {
    return new Land(Float64Array.from(this.T, (v, i) => (i % 3 === 2 ? 0 - v : v)));
  }
  /** 세모의 둘레 */
  ring(t: number): number[] {
    const { T } = this;
    const o = t * 9;
    return [T[o]!, T[o + 1]!, T[o + 3]!, T[o + 4]!, T[o + 6]!, T[o + 7]!];
  }
  plane(t: number): [number, number, number] {
    return [this.planes[t * 3]!, this.planes[t * 3 + 1]!, this.planes[t * 3 + 2]!];
  }
  /** 그 자리의 땅의 높이(겹친 면이 있으면 가장 높은 것). 모르면 NaN */
  at(x: number, y: number): number {
    let best = NaN;
    for (const t of this.list([x - 1e-9, y - 1e-9, x + 1e-9, y + 1e-9])) {
      const [r, [a, b, c]] = [this.ring(t), this.plane(t)];
      let inside = true;
      for (let i = 0, j = 4; i < 6; j = i, i += 2) {
        const [dx, dy] = [r[i]! - r[j]!, r[i + 1]! - r[j + 1]!];
        if (dx * (y - r[j + 1]!) - dy * (x - r[j]!) < -1e-7 * Math.hypot(dx, dy)) inside = false;
      }
      if (inside && !(a * x + b * y + c <= best)) best = a * x + b * y + c;
    }
    return best;
  }
  /** 둘레와 세모가 겹친 데마다 one의 답을 더한다 */
  private sum(loops: Loops, one: (ring: readonly number[], t: number) => number): number {
    const all = loops.filter((l) => l.length >= 6);
    if (!all.length) return 0;
    const split = (rings: readonly (readonly number[])[], list: number[]): number => {
      if (!rings.length || !list.length) return 0;
      let box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const t of list) ((b) => (box = [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])]))(this.boxes[t]!);
      const own: (readonly number[])[] = [];
      for (const r of rings) {
        const b = boxOf(r);
        let p = r;
        if (b[0] < box[0]) p = halfOf(p, 1, 0, 0 - box[0]);
        if (b[2] > box[2]) p = halfOf(p, -1, 0, box[2]);
        if (b[1] < box[1]) p = halfOf(p, 0, 1, 0 - box[1]);
        if (b[3] > box[3]) p = halfOf(p, 0, -1, box[3]);
        if (p.length >= 6) own.push(p);
      }
      if (!own.length) return 0;
      if (list.length <= 2 || (list.length <= FEW && own.reduce((n, r) => n + r.length, 0) <= 24)) {
        let s = 0;
        for (const t of list) for (const r of own) ((p) => p.length >= 6 && (s += one(p, t)))(clippedBy(r, this.ring(t)));
        return s;
      }
      // 긴 쪽으로 세모의 가운데를 반씩
      const k = box[2] - box[0] > box[3] - box[1] ? 0 : 1;
      const mid = (t: number): number => this.boxes[t]![k]! + this.boxes[t]![k + 2]!;
      const order = [...list].sort((a, b) => mid(a) - mid(b));
      const half = order.length >> 1;
      return split(own, order.slice(0, half)) + split(own, order.slice(half));
    };
    return split(all, this.list(boxOf(all.flat())));
  }
  /** 둘레 속에서 땅을 아는 넓이 */
  known(loops: Loops): number {
    return this.sum(loops, (r) => ringArea(r));
  }
  /** 둘레 속에서 땅이 z보다 높은 넓이 */
  areaOver(loops: Loops, z: number): number {
    return this.sum(loops, (r, t) => ((a, b, c) => ringArea(halfOf(r, a, b, c - z)))(...this.plane(t)));
  }
  /** 둘레 속에서 높이 lo와 hi 사이에 든 땅의 부피 */
  volume(loops: Loops, lo: number, hi = Infinity): number {
    return this.sum(loops, (r, t) => {
      const [a, b, c] = this.plane(t);
      const over = halfOf(r, a, b, c - lo);
      if (over.length < 6) return 0;
      const whole = under(over, a, b, c - lo);
      if (hi === Infinity) return whole;
      const high = halfOf(over, a, b, c - hi);
      return high.length < 6 ? whole : whole - under(high, a, b, c - hi);
    });
  }
  /** 땅이 z보다 높은 데의 둘레의 토막들. within이 있으면 그 쪽의 평면보다 높은 데를 그 쪽 안에서만. 겹치지 않지만 맞닿은 변이 조금 남을 수 있다 */
  over(z: number, within?: readonly Facet[]): Segs {
    const P: number[] = [];
    const put = (p: readonly number[]): void => {
      for (let i = 2; i + 3 < p.length; i += 2) P.push(p[0]!, p[1]!, 0, p[i]!, p[i + 1]!, 0, p[i + 2]!, p[i + 3]!, 0);
    };
    if (!within) for (let t = 0; t < this.count; t++) ((a, b, c) => put(halfOf(this.ring(t), a, b, c - z)))(...this.plane(t));
    else for (const f of within) for (const t of this.list(boxOf(f.ring))) ((a, b, c) => put(halfOf(clippedBy(f.ring, this.ring(t)), a - f.at[0], b - f.at[1], c - z - f.at[2])))(...this.plane(t));
    return shadowIn(P, Array.from({ length: P.length / 3 }, (_, i) => i * 3));
  }
  /** 높이 z의 등고선의 토막들(높은 데가 왼쪽) */
  line(z: number): Segs {
    const out: Segs = [];
    for (let t = 0; t < this.count; t++) {
      const [a, b, c] = this.plane(t);
      const p = halfOf(this.ring(t), a, b, c - z);
      // 자른 줄 위에 놓인 변 하나
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const on = (k: number): boolean => Math.abs(a * p[k]! + b * p[k + 1]! + c - z) < 1e-9 * (1 + Math.abs(z) + Math.abs(c));
        if (on(i) && on(j) && Math.hypot(a, b) > 1e-12 && p.length >= 6 && Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!) > 1e-6) out.push(p[j]!, p[j + 1]!, p[i]!, p[i + 1]!);
      }
    }
    return out;
  }
  /** 땅을 아는 데의 가(바깥은 반시계, 구멍은 시계 방향) */
  rim(): Segs {
    if (this.edge) return this.edge;
    const all = shadowIn(this.T, Array.from({ length: this.count * 3 }, (_, i) => i * 3));
    return (this.edge = toEnd(outlineOf([all], (has) => has(0))) ?? all);
  }
  /** 토막이 세모들을 지나는 동안의 자리와 높이(세모의 변마다 끊어) */
  *along(ax: number, ay: number, bx: number, by: number): Generator<[from: number, to: number, zFrom: number, zTo: number]> {
    const l = Math.hypot(bx - ax, by - ay);
    if (!(l > 0)) return;
    const pad = 1e-6;
    for (const t of this.list([Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad])) {
      const [r, [a, b, c]] = [this.ring(t), this.plane(t)];
      let [lo, hi] = [0, 1];
      for (let i = 0, j = 4; i < 6 && lo < hi; j = i, i += 2) {
        const [dx, dy] = [r[i]! - r[j]!, r[i + 1]! - r[j + 1]!];
        const slack = 1e-9 * Math.hypot(dx, dy);
        const [s, e] = [dx * (ay - r[j + 1]!) - dy * (ax - r[j]!) + slack, dx * (by - r[j + 1]!) - dy * (bx - r[j]!) + slack];
        if (s < 0 && e < 0) [lo, hi] = [1, 0];
        else if (s < 0) lo = Math.max(lo, s / (s - e));
        else if (e < 0) hi = Math.min(hi, s / (s - e));
      }
      if (!(hi > lo)) continue;
      const z = (k: number): number => a * (ax + (bx - ax) * k) + b * (ay + (by - ay) * k) + c;
      yield [lo * l, hi * l, z(lo), z(hi)];
    }
  }
  /** 둘레 속의 가장 낮은 데와 높은 데: 세모의 귀 가운데 속에 든 것과, 둘레가 지나는 데. 아는 데가 없으면 null */
  ends(loops: Loops): { low: Spot; high: Spot } | null {
    const segs = loops.flatMap((l) => segsOf(l));
    const cover = new Cover(segs);
    let low: Spot = [0, 0, Infinity];
    let high: Spot = [0, 0, -Infinity];
    const see = (x: number, y: number, z: number): void => {
      if (z < low[2]) low = [x, y, z];
      if (z > high[2]) high = [x, y, z];
    };
    for (const t of this.list(boxOf(segs))) for (let k = 0; k < 9; k += 3) {
      const [x, y, z] = [this.T[t * 9 + k]!, this.T[t * 9 + k + 1]!, this.T[t * 9 + k + 2]!];
      if ((z < low[2] || z > high[2]) && cover.has(x, y)) see(x, y, z);
    }
    for (let i = 0; i + 3 < segs.length; i += 4) {
      const [ax, ay, bx, by] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
      const l = Math.hypot(bx - ax, by - ay);
      for (const [s, e, zs, ze] of this.along(ax, ay, bx, by)) (see(ax + ((bx - ax) * s) / l, ay + ((by - ay) * s) / l, zs), see(ax + ((bx - ax) * e) / l, ay + ((by - ay) * e) / l, ze));
    }
    return high[2] >= low[2] ? { low, high } : null;
  }
  /** 선 a → b를 따라 본 땅(거리와 높이). 모르는 데에서는 줄이 끊긴다 */
  profile(a: P2, b: P2): [number, number][][] {
    const parts = [...this.along(a[0], a[1], b[0], b[1])].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const out: [number, number][][] = [];
    let end = -Infinity;
    for (const [s, e, zs, ze] of parts) {
      if (e - s < 1e-7 || e <= end + 1e-7) continue;
      const last = out.at(-1);
      if (last && s - end < 1e-4) Math.abs(last.at(-1)![1] - zs) > 1e-4 ? last.push([s, zs], [e, ze]) : last.push([e, ze]);
      else out.push([[s, zs], [e, ze]]);
      end = e;
    }
    return out;
  }
}
export const areaIn = (segs: Segs | null): number | null => segs && areaOf(segs);
