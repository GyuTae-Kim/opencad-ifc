/**
 * 걸을 수 있는 바닥에서 가장 짧은 길과 가장 먼 자리(96차, 순수 — DOM 없음). 무엇이 바닥이고 문인지는 walkjobs.ts가 정한다. 좌표는 모두 장면의 m.
 *
 * - 바닥은 고리들이다(속이 왼쪽 — planarea.ts). 벽에서 d만큼 뗀 바닥은 변마다 폭 d의 띠를 빼고, 튀어나온 귀마다 두 띠의 바깥 변이 만나는 데까지 뺀 것이다. 90°보다 뾰족하게 튀어나온 귀는 가운데에서 한 번 더 꺾는다(끝이 멀리 뻗지 않게)
 * - 길은 귀에서 귀로 곧게 간다: 두 점이 서로 보이면(사이가 모두 바닥이면) 그 사이는 직선이고, 아니면 튀어나온 귀들을 돈다. 그래서 어림이 아니다
 * - 목적지에서 거꾸로 퍼져 나간다. 귀마다 가까운 목적지 둘까지 거리와 앞의 귀를 들고 있다
 * - 가장 먼 자리는 귀가 아닐 수 있다(두 길의 거리가 같아지는 데). 방을 세모로 나누고, 세모의 속은 그 한 점의 거리에 세모의 크기를 더한 것보다 멀 수 없다는 것으로, 더 멀 수 있는 세모만 반으로 나눠 간다. 0.2 mm까지 좁힌다
 * - 좁은 데는 서로 마주 보는 두 벽의 가장 가까운 사이다: 튀어나온 귀에서 맞은편 벽이나 귀까지, 나란한(6° 안) 두 벽 사이. 방의 구석으로 갈수록 좁아지는 것은 지나가는 데가 아니라 세지 않는다. 5 m보다 넓은 데는 적지 않는다
 * - 일의 양: 한 바닥(문으로 나뉜 데)마다 (귀의 수)²에서 더 가까워질 수 없는 짝을 뺀 것 × 그 사이의 칸에 든 벽의 수
 */
import earcut from 'earcut';
import { Cover, outlineOf, segsOf, type Loops, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf, type Box } from './shelf';

export type P2 = [number, number];
/** 같은 자리로 보는 거리(m): 고리를 다듬을 때 0.2 mm까지 어긋난다(planarea.ts) */
export const SAME = 3e-4;
/** 적는 가장 넓은 데와, 나란하다고 보는 각의 sin */
export const WIDEST = 5;
const LEVEL = 0.105;
/** 가장 먼 거리를 좁히는 데까지(m) */
const SHARP = 2e-4;

const cross = (ax: number, ay: number, bx: number, by: number): number => ax * by - ay * bx;
export const gap = (a: Readonly<P2>, b: Readonly<P2>): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 고리들에서 d만큼 뗀 둘레. 넓이가 남지 않으면 빈 줄, 셈하지 못하면 null */
export function* shrunk(floor: Segs, loops: Loops, d: number): Paced<Segs | null> {
  if (!(d > 0)) return floor;
  const band: Segs = [];
  for (const p of loops) {
    const n = p.length / 2;
    const at = (i: number): P2 => [p[((i + n) % n) * 2]!, p[((i + n) % n) * 2 + 1]!];
    const side = (i: number): P2 => ((a, b) => ((l) => [(a[1] - b[1]) / l, (b[0] - a[0]) / l] as P2)(gap(a, b) || 1))(at(i), at(i + 1));
    for (let i = 0; i < n; i++) {
      const [a, b, m, o] = [at(i), at(i + 1), side(i), side(i + 1)];
      segsOf([...a, ...b, b[0] + m[0] * d, b[1] + m[1] * d, a[0] + m[0] * d, a[1] + m[1] * d], band);
      // 튀어나온 귀(속에서 보아 180°를 넘는 데): 두 띠의 사이를 채운다
      const turn = cross(m[0], m[1], o[0], o[1]);
      const cos = m[0] * o[0] + m[1] * o[1];
      if (turn >= 0 && cos > -0.999999) continue;
      const wedge = (p1: P2, p2: P2): void => {
        const k = d / (1 + p1[0] * p2[0] + p1[1] * p2[1]);
        segsOf([...b, b[0] + p2[0] * d, b[1] + p2[1] * d, b[0] + (p1[0] + p2[0]) * k, b[1] + (p1[1] + p2[1]) * k, b[0] + p1[0] * d, b[1] + p1[1] * d], band);
      };
      if (cos >= -1e-3) wedge(m, o);
      else {
        // 가운데 방향: 얇은 벽의 끝처럼 되돌아서면 가던 쪽이다
        const l = Math.hypot(m[0] + o[0], m[1] + o[1]);
        const mid: P2 = l > 1e-6 ? [(m[0] + o[0]) / l, (m[1] + o[1]) / l] : [m[1], 0 - m[0]];
        wedge(m, mid);
        wedge(mid, o);
      }
    }
    yield;
  }
  return yield* outlineOf([floor, band], (has) => has(0) && !has(1));
}

/** 한 덩어리 바닥에서 두 점이 서로 보이는지 묻는 것 */
export class Sight {
  /** 변마다 넷(a, b — 속이 왼쪽) */
  readonly edges: number[] = [];
  readonly box: Box;
  private readonly cover: Cover;
  private readonly bins = new Map<number, number[]>();
  private readonly size: number;
  private readonly cols: number;
  private stamp: Uint32Array;
  private turn = 0;
  constructor(readonly loops: Loops) {
    for (const l of loops) segsOf(l, this.edges);
    this.box = boxOf(loops.flat());
    this.cover = new Cover(this.edges);
    const [w, h] = [this.box[2] - this.box[0], this.box[3] - this.box[1]];
    // 칸 하나에 변이 두셋이게
    this.size = Math.max(0.5, Math.sqrt((w * h) / (this.edges.length / 8 + 1)));
    this.cols = Math.ceil(w / this.size) + 3;
    this.stamp = new Uint32Array(this.edges.length / 4);
    for (let i = 0; i < this.edges.length; i += 4) this.walk(this.edges[i]!, this.edges[i + 1]!, this.edges[i + 2]!, this.edges[i + 3]!, (key) => void (this.bins.get(key)?.push(i) ?? this.bins.set(key, [i])));
  }
  /** 토막이 지나는 칸들(가장자리에 붙은 것까지) */
  private walk(ax: number, ay: number, bx: number, by: number, visit: (key: number) => boolean | void): boolean {
    const { size, cols } = this;
    const cell = (v: number, o: number): number => Math.floor((v - o) / size) + 1;
    const [ox, oy] = [this.box[0], this.box[1]];
    const pad = SAME * 2;
    const [x0, x1] = [cell(Math.min(ax, bx) - pad, ox), cell(Math.max(ax, bx) + pad, ox)];
    for (let x = x0; x <= x1; x++) {
      let [lo, hi] = [Math.min(ay, by), Math.max(ay, by)];
      if (Math.abs(bx - ax) > 1e-9 && x1 > x0) {
        const at = (v: number): number => ay + ((by - ay) * (Math.min(Math.max(v, Math.min(ax, bx)), Math.max(ax, bx)) - ax)) / (bx - ax);
        const [p, q] = [at(ox + (x - 1) * size - pad), at(ox + x * size + pad)];
        [lo, hi] = [Math.min(p, q), Math.max(p, q)];
      }
      for (let y = cell(lo - pad, oy); y <= cell(hi + pad, oy); y++) if (visit(y * cols + x)) return true;
    }
    return false;
  }
  private each(ax: number, ay: number, bx: number, by: number, visit: (i: number) => boolean | void): boolean {
    const turn = ++this.turn;
    return this.walk(ax, ay, bx, by, (key) => {
      for (const i of this.bins.get(key) ?? []) {
        if (this.stamp[i / 4] === turn) continue;
        this.stamp[i / 4] = turn;
        if (visit(i)) return true;
      }
      return false;
    });
  }
  /** 속이거나 가장자리(1.5배까지)에 있는지 */
  has(x: number, y: number, by = SAME * 1.5): boolean {
    if (this.cover.has(x, y)) return true;
    const e = this.edges;
    return this.each(x - by, y - by, x + by, y + by, (i) => {
      const [dx, dy] = [e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!];
      const t = Math.max(0, Math.min(1, ((x - e[i]!) * dx + (y - e[i + 1]!) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - e[i]! - dx * t, y - e[i + 1]! - dy * t) <= by;
    });
  }
  /** p에서 q까지 곧은 길이 모두 바닥인지. 가장자리에 닿거나 따라가는 것은 된다 */
  sees([px, py]: Readonly<P2>, [qx, qy]: Readonly<P2>): boolean {
    const l = Math.hypot(qx - px, qy - py);
    if (l <= SAME) return true;
    const [ux, uy] = [(qx - px) / l, (qy - py) / l];
    const e = this.edges;
    const stops: number[] = [0, l];
    const hit = this.each(px, py, qx, qy, (i) => {
      const [ax, ay, bx, by] = [e[i]! - px, e[i + 1]! - py, e[i + 2]! - px, e[i + 3]! - py];
      const [sa, sb] = [cross(ux, uy, ax, ay), cross(ux, uy, bx, by)];
      if ((sa > SAME && sb > SAME) || (sa < -SAME && sb < -SAME)) return false;
      const [ta, tb] = [ux * ax + uy * ay, ux * bx + uy * by];
      if (Math.abs(sa) <= SAME || Math.abs(sb) <= SAME) {
        for (const [s, t] of [[sa, ta], [sb, tb]] as const) if (Math.abs(s) <= SAME && t > SAME && t < l - SAME) stops.push(t);
        return false;
      }
      const t = ta + ((tb - ta) * sa) / (sa - sb);
      if (t < 0 || t > l) return false;
      // 두 끝에서 그 벽의 직선까지: 벽의 뒤로 나가면 막힌 것이다
      const long = Math.hypot(bx - ax, by - ay);
      const [dp, dq] = [cross(bx - ax, by - ay, 0 - ax, 0 - ay) / long, cross(bx - ax, by - ay, qx - px - ax, qy - py - ay) / long];
      if (Math.min(dp, dq) < -SAME) return true;
      stops.push(t);
      return false;
    });
    if (hit) return false;
    stops.sort((a, b) => a - b);
    for (let i = 1; i < stops.length; i++) {
      if (stops[i]! - stops[i - 1]! <= SAME * 4) continue;
      const m = (stops[i]! + stops[i - 1]!) / 2;
      if (!this.has(px + ux * m, py + uy * m)) return false;
    }
    return true;
  }
  /** 상자에 닿는 변들 */
  near(b: Box): number[] {
    const out: number[] = [];
    const e = this.edges;
    // 상자를 칸의 줄마다
    const turn = ++this.turn;
    const { size, cols } = this;
    const [ox, oy] = [this.box[0], this.box[1]];
    const cell = (v: number, o: number, most: number): number => Math.max(0, Math.min(most, Math.floor((v - o) / size) + 1));
    const rows = Math.ceil((this.box[3] - oy) / size) + 2;
    for (let y = cell(b[1], oy, rows); y <= cell(b[3], oy, rows); y++)
      for (let x = cell(b[0], ox, cols - 1); x <= cell(b[2], ox, cols - 1); x++)
        for (const i of this.bins.get(y * cols + x) ?? []) {
          if (this.stamp[i / 4] === turn) continue;
          this.stamp[i / 4] = turn;
          if (Math.min(e[i]!, e[i + 2]!) <= b[2] && Math.max(e[i]!, e[i + 2]!) >= b[0] && Math.min(e[i + 1]!, e[i + 3]!) <= b[3] && Math.max(e[i + 1]!, e[i + 3]!) >= b[1]) out.push(i);
        }
    return out;
  }
  /** 튀어나온 귀들: 자리와 앞뒤의 귀 */
  horns(): { at: P2; prev: P2; next: P2 }[] {
    const out: { at: P2; prev: P2; next: P2 }[] = [];
    for (const p of this.loops) {
      const n = p.length / 2;
      for (let i = 0; i < n; i++) {
        const [a, b, c] = [i + n - 1, i, i + 1].map((k): P2 => [p[(k % n) * 2]!, p[(k % n) * 2 + 1]!]) as [P2, P2, P2];
        const turn = cross(b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]);
        if (turn < -1e-9 * gap(a, b) * gap(b, c) || (Math.abs(turn) <= 1e-9 && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0)) out.push({ at: b, prev: a, next: c });
      }
    }
    return out;
  }
  /** 바닥에서 p에 가장 가까운 자리들(가장자리의 점, 가까운 것부터). 바닥의 속이면 그 점 */
  closest(p: Readonly<P2>, most: number): P2[] {
    if (this.cover.has(p[0], p[1])) return [[p[0], p[1]]];
    const e = this.edges;
    return this.near([p[0] - most, p[1] - most, p[0] + most, p[1] + most]).map((i): P2 => {
      const [dx, dy] = [e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!];
      const t = Math.max(0, Math.min(1, ((p[0] - e[i]!) * dx + (p[1] - e[i + 1]!) * dy) / (dx * dx + dy * dy || 1)));
      return [e[i]! + dx * t, e[i + 1]! + dy * t];
    }).filter((q) => gap(p, q) <= most).sort((a, b) => gap(p, a) - gap(p, b));
  }
}

/** 좁은 데 하나: 마주 보는 두 점과 그 사이 */
export interface Neck {
  a: P2;
  b: P2;
  w: number;
}
/** 튀어나온 귀에서 맞은편까지 가장 가까운 사이들(most까지). 다가가거나 물러서면 넓어지는 데만. slack은 나란한 것으로 보는 기울기: 나란한 두 면의 틈은 두 끝이 다 좁은 데다 */
export function* necksIn(sight: Sight, most: number, slack = 1e-4): Paced<Neck[]> {
  const out: Neck[] = [];
  const e = sight.edges;
  const horns = sight.horns();
  const corner = new Map(horns.map((h, i) => [`${h.at[0]},${h.at[1]}`, i]));
  /** 귀 h에서 g 쪽으로: 두 벽을 따라 물러서면 가까워지지 않는지 */
  const free = ({ at, prev, next }: (typeof horns)[number], gx: number, gy: number): boolean => [prev, next].every((o) => ((o[0] - at[0]) * gx + (o[1] - at[1]) * gy) / (gap(o, at) || 1) <= slack);
  for (const [n, h] of horns.entries()) {
    if (n % 32 === 31) yield;
    const [x, y] = h.at;
    for (const i of sight.near([x - most, y - most, x + most, y + most])) {
      const [dx, dy] = [e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!];
      const long = dx * dx + dy * dy;
      const t = ((x - e[i]!) * dx + (y - e[i + 1]!) * dy) / (long || 1);
      // 끝에 걸리면 그 귀에서 본다(변마다 첫 귀만)
      if (t >= 1) continue;
      const q: P2 = t <= 0 ? [e[i]!, e[i + 1]!] : [e[i]! + dx * t, e[i + 1]! + dy * t];
      const w = gap(h.at, q);
      if (w > most || w <= SAME * 2) continue;
      const [gx, gy] = [(q[0] - x) / w, (q[1] - y) / w];
      if (!free(h, gx, gy)) continue;
      if (t <= 0) {
        const o = corner.get(`${q[0]},${q[1]}`);
        if (o === undefined || o <= n || !free(horns[o]!, -gx, -gy)) continue;
      } else if (cross(dx, dy, x - e[i]!, y - e[i + 1]!) <= 0) continue;
      if (sight.sees(h.at, q)) out.push({ a: h.at, b: q, w });
    }
  }
  return out;
}

/** 길의 한 토막(p에서 q)이 지나는 가장 좁은 데 */
export function narrowest(sight: Sight, necks: { near(b: Box): readonly Neck[] }, p: P2, q: P2, best: Neck | null): Neck | null {
  const l = gap(p, q);
  const [ux, uy] = l > SAME ? [(q[0] - p[0]) / l, (q[1] - p[1]) / l] : [1, 0];
  for (const n of necks.near(boxOf([...p, ...q]))) {
    if (best && n.w >= best.w) continue;
    // 두 토막이 닿는지
    const [sa, sb] = [cross(ux, uy, n.a[0] - p[0], n.a[1] - p[1]), cross(ux, uy, n.b[0] - p[0], n.b[1] - p[1])];
    if ((sa > SAME && sb > SAME) || (sa < -SAME && sb < -SAME)) continue;
    const k = sa === sb ? 0 : sa / (sa - sb);
    const at = ux * (n.a[0] + (n.b[0] - n.a[0]) * k - p[0]) + uy * (n.a[1] + (n.b[1] - n.a[1]) * k - p[1]);
    if (at >= -SAME && at <= l + SAME) best = n;
  }
  // 나란한 두 벽 사이
  const most = Math.min(WIDEST, best?.w ?? WIDEST);
  const e = sight.edges;
  const list = sight.near(((b) => [b[0] - most, b[1] - most, b[2] + most, b[3] + most] as Box)(boxOf([...p, ...q])));
  const walls = list.map((i) => ((dx, dy) => ((w) => ({ x: e[i]!, y: e[i + 1]!, dx: dx / w, dy: dy / w, w }))(Math.hypot(dx, dy) || 1))(e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!));
  for (const [i, f] of walls.entries()) {
    /** 벽 f의 앞으로 떨어진 거리와 그 벽을 따라간 자리 */
    const off = ([x, y]: Readonly<P2>): number => cross(f.dx, f.dy, x - f.x, y - f.y);
    const on = ([x, y]: Readonly<P2>): number => f.dx * (x - f.x) + f.dy * (y - f.y);
    const [op, oq, sp, sq] = [off(p), off(q), on(p), on(q)];
    if (Math.max(op, oq) < -SAME || Math.min(op, oq) > most || Math.max(sp, sq) < 0 || Math.min(sp, sq) > f.w) continue;
    for (let j = i + 1; j < walls.length; j++) {
      const g = walls[j]!;
      if (f.dx * g.dx + f.dy * g.dy > -0.99 || Math.abs(cross(f.dx, f.dy, g.dx, g.dy)) > LEVEL) continue;
      const [a, b]: [P2, P2] = [[g.x, g.y], [g.x + g.dx * g.w, g.y + g.dy * g.w]];
      const [s0, s1, h0, h1] = [on(b), on(a), off(b), off(a)];
      const [lo, hi] = [Math.max(0, Math.min(sp, sq), Math.min(s0, s1)), Math.min(f.w, Math.max(sp, sq), Math.max(s0, s1))];
      if (hi - lo < -SAME) continue;
      for (const s of [lo, hi]) {
        const wide = Math.abs(s1 - s0) < 1e-9 ? h0 : h0 + ((h1 - h0) * (s - s0)) / (s1 - s0);
        const own = Math.abs(sq - sp) < 1e-9 ? op : op + ((oq - op) * (s - sp)) / (sq - sp);
        if (wide <= SAME || own < -SAME || own > wide + SAME || wide > WIDEST || (best && wide >= best.w - 1e-9)) continue;
        const foot: P2 = [f.x + f.dx * s, f.y + f.dy * s];
        best = { a: foot, b: [foot[0] - f.dy * wide, foot[1] + f.dx * wide], w: wide };
      }
    }
  }
  return best;
}

/** 길을 잇는 점 하나. area는 든 바닥(문의 속이면 -1), to는 문이나 계단으로 곧게 이어진 점들 */
export interface Spot {
  at: P2;
  area: number;
  to: { spot: number; long: number }[];
  /** 목적지면 그 차례 */
  goal?: number;
  /** 문의 두 면 가운데 하나면 그 문의 차례 */
  door?: number;
}
/** 점에서 목적지 하나까지: 거리와 그 앞의 점(없으면 -1) */
export interface Reach {
  goal: number;
  long: number;
  next: number;
}
/** 목적지들에서 거꾸로 퍼져, 점마다 가까운 목적지 둘까지 */
export function* spread(areas: readonly Sight[], spots: readonly Spot[]): Paced<Reach[][]> {
  const out: Reach[][] = spots.map(() => []);
  const byArea = areas.map(() => [] as number[]);
  spots.forEach((s, i) => s.area >= 0 && byArea[s.area]!.push(i));
  /** 지금까지 안 가장 짧은 것(점마다 목적지마다) */
  const known: Map<number, number>[] = spots.map(() => new Map());
  const heap: { long: number; spot: number; goal: number; next: number }[] = [];
  const less = (i: number, j: number): boolean => heap[i]!.long < heap[j]!.long;
  const swap = (i: number, j: number): void => void ([heap[i], heap[j]] = [heap[j]!, heap[i]!]);
  const push = (x: (typeof heap)[number]): void => {
    const was = known[x.spot]!.get(x.goal);
    if (was !== undefined && was <= x.long) return;
    known[x.spot]!.set(x.goal, x.long);
    let i = heap.push(x) - 1;
    while (i && less(i, (i - 1) >> 1)) (swap(i, (i - 1) >> 1), (i = (i - 1) >> 1));
  };
  const pop = (): (typeof heap)[number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let m = i;
        for (const c of [i * 2 + 1, i * 2 + 2]) if (c < heap.length && less(c, m)) m = c;
        if (m === i) break;
        swap(i, m);
        i = m;
      }
    }
    return top;
  };
  spots.forEach((s, i) => s.goal !== undefined && push({ long: 0, spot: i, goal: s.goal, next: -1 }));
  const seen = new Map<number, boolean>();
  const sees = (i: number, j: number): boolean => {
    const key = i < j ? i * spots.length + j : j * spots.length + i;
    let v = seen.get(key);
    if (v === undefined) seen.set(key, (v = areas[spots[i]!.area]!.sees(spots[i]!.at, spots[j]!.at)));
    return v;
  };
  for (let n = 1; heap.length; n++) {
    if (n % 32 === 0) yield;
    const { long, spot, goal, next } = pop();
    const own = out[spot]!;
    if (own.length > 1 || own.some((r) => r.goal === goal) || known[spot]!.get(goal)! < long) continue;
    own.push({ goal, long, next });
    const s = spots[spot]!;
    for (const t of s.to) if (out[t.spot]!.length < 2) push({ long: long + t.long, spot: t.spot, goal, next: spot });
    if (s.area < 0) continue;
    for (const j of byArea[s.area]!) {
      if (j === spot || out[j]!.length > 1 || out[j]!.some((r) => r.goal === goal)) continue;
      const far = long + gap(s.at, spots[j]!.at);
      if (far < (known[j]!.get(goal) ?? Infinity) && sees(spot, j)) push({ long: far, spot: j, goal, next: spot });
    }
  }
  return out;
}

/** 바닥 하나의 어느 자리에서든 목적지까지의 거리를 묻는 것 */
export class Field {
  /** 닿은 점들과 목적지마다의 거리, 가까운 것부터 */
  private readonly list: { spot: number; at: P2; reach: Reach }[];
  private last = 0;
  constructor(
    private readonly sight: Sight,
    area: number,
    spots: readonly Spot[],
    reaches: readonly (readonly Reach[])[],
  ) {
    this.list = spots.flatMap((s, i) => (s.area === area ? reaches[i]!.map((reach) => ({ spot: i, at: s.at, reach })) : [])).sort((a, b) => a.reach.long - b.reach.long);
  }
  get empty(): boolean {
    return !this.list.length;
  }
  /** p에서 가장 가까운 목적지(but이면 그것 말고)까지: 거리와 첫 귀. 보이는 것이 없으면 null */
  from(p: Readonly<P2>, but = -1): { long: number; spot: number; goal: number } | null {
    let best: { long: number; spot: number; goal: number } | null = null;
    const look = (i: number): void => {
      const { spot, at, reach } = this.list[i]!;
      if (reach.goal === but) return;
      const long = reach.long + gap(p, at);
      if ((!best || long < best.long - 1e-12) && this.sight.sees(p, at)) (best = { long, spot, goal: reach.goal }), (this.last = i);
    };
    // 이웃한 자리는 대개 같은 귀로 간다
    if (this.last < this.list.length) look(this.last);
    for (let i = 0; i < this.list.length; i++) {
      if (best && this.list[i]!.reach.long >= (best as { long: number }).long) break;
      look(i);
    }
    return best;
  }
}

/** 바닥의 한 조각(고리들)에서 목적지가 가장 먼 자리. 닿는 데가 없으면 null */
export function* farthest(field: Field, loops: Loops): Paced<{ at: P2; long: number } | null> {
  if (field.empty) return null;
  const flat = loops.flat();
  const holes = loops.slice(1).reduce<number[]>((l, _, i) => [...l, (l.at(-1) ?? 0) + loops[i]!.length / 2], []);
  const T = earcut(flat, holes);
  const known = new Map<string, number>();
  let best: { at: P2; long: number } | null = null;
  const value = (p: P2): number => {
    const key = `${p[0]},${p[1]}`;
    let v = known.get(key);
    if (v === undefined) {
      v = field.from(p)?.long ?? -Infinity;
      known.set(key, v);
      if (v > (best?.long ?? -Infinity)) best = { at: p, long: v };
    }
    return v;
  };
  /** 세모와 그 속에서 가장 멀 수 있는 거리 */
  type Part = { p: [P2, P2, P2]; most: number };
  const heap: Part[] = [];
  const add = (p: [P2, P2, P2]): void => {
    const v = p.map(value);
    // 세모의 속은 어느 귀에서나 그 귀까지의 거리만큼만 더 멀다
    const most = v.reduce((m, x, i) => (x === -Infinity ? m : Math.min(m, x + Math.max(gap(p[i]!, p[(i + 1) % 3]!), gap(p[i]!, p[(i + 2) % 3]!)))), Infinity);
    if (most === Infinity || most <= (best?.long ?? -Infinity) + SHARP) return;
    let i = heap.push({ p, most }) - 1;
    while (i && heap[i]!.most > heap[(i - 1) >> 1]!.most) ([heap[i], heap[(i - 1) >> 1]] = [heap[(i - 1) >> 1]!, heap[i]!]), (i = (i - 1) >> 1);
  };
  for (let t = 0; t + 2 < T.length; t += 3) add([0, 1, 2].map((k): P2 => [flat[T[t + k]! * 2]!, flat[T[t + k]! * 2 + 1]!]) as [P2, P2, P2]);
  for (let n = 1; heap.length; n++) {
    if (n % 64 === 0) yield;
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let m = i;
        for (const c of [i * 2 + 1, i * 2 + 2]) if (c < heap.length && heap[c]!.most > heap[m]!.most) m = c;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m]!, heap[i]!];
        i = m;
      }
    }
    if (top.most <= best!.long + SHARP) break;
    // 가장 긴 변의 가운데에서 둘로
    const { p } = top;
    const long = [0, 1, 2].reduce((m, i) => (gap(p[i]!, p[(i + 1) % 3]!) > gap(p[m]!, p[(m + 1) % 3]!) ? i : m), 0);
    const [a, b, c] = [p[long]!, p[(long + 1) % 3]!, p[(long + 2) % 3]!];
    const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    add([a, mid, c]);
    add([mid, b, c]);
  }
  return best && (best as { long: number }).long > -Infinity ? best : null;
}
