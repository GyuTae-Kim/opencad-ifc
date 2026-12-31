/**
 * 걸을 수 있는 바닥에서 가장 짧은 길과 가장 먼 자리(96차, 순수 — DOM 없음). 무엇이 바닥이고 문인지는 walkjobs.ts가 정한다. 좌표는 모두 장면의 m.
 *
 * - 바닥은 고리들이다(속이 왼쪽 — planarea.ts). 벽에서 d만큼 뗀 바닥은 변마다 폭 d의 띠를 빼고, 튀어나온 귀마다 두 띠의 바깥 변이 만나는 데까지 뺀 것이다. 90°보다 뾰족하게 튀어나온 귀는 가운데에서 한 번 더 꺾는다(끝이 멀리 뻗지 않게)
 * - 길은 귀에서 귀로 곧게 간다: 두 점이 서로 보이면(사이가 모두 바닥이면) 그 사이는 직선이고, 아니면 튀어나온 귀들을 돈다. 그래서 어림이 아니다
 * - 목적지에서 거꾸로 퍼져 나간다. 귀마다 가까운 목적지 둘까지 거리와 앞의 귀를 들고 있다. 가장 짧은 길은 튀어나온 귀를 감아 돌 때만 꺾이므로, 감아 돌지 않는 짝은 서로 보이는지 묻지 않는다(98차)
 * - 가장 먼 자리는 귀가 아닐 수 있다(두 길의 거리가 같아지는 데). 방을 세모로 나누고, 더 멀 수 있는 세모만 반으로 나눠 간다. 0.001 mm까지 좁힌다. 세모의 속이 얼마나 멀 수 있는지는 둘로 안다:
 *   한 점의 거리에 세모의 크기를 더한 것보다 멀 수 없고, 세모의 모든 곳에서 보이는 귀를 도는 거리는 세모의 세 끝 가운데 하나에서 가장 멀다(한 점까지의 거리는 볼록하다). 두 귀나 세 귀를 도는 거리의 평균도 그렇다(98차):
 *   양 끝에 나가는 데가 있는 긴 복도의 한가운데처럼 거리가 거의 같은 데가 넓어도, 끝없이 나누지 않는다
 * - 좁은 데는 서로 마주 보는 두 벽의 가장 가까운 사이다: 튀어나온 귀에서 맞은편 벽이나 귀까지, 나란한(6° 안) 두 벽 사이. 방의 구석으로 갈수록 좁아지는 것은 지나가는 데가 아니라 세지 않는다. 5 m보다 넓은 데는 적지 않는다
 * - 일의 양: 한 바닥(문으로 나뉜 데)마다 (귀의 수)²에서 더 가까워질 수 없는 짝을 뺀 것 × 그 사이의 칸에 든 벽의 수
 */
import earcut from 'earcut';
import { Cover, outlineOf, segsOf, spaced, type Loops, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf, Shelf, type Box } from './shelf';

export type P2 = [number, number];
/** 같은 자리로 보는 거리(m): 고리를 다듬을 때 0.2 mm까지 어긋난다(planarea.ts) */
export const SAME = 3e-4;
/** 적는 가장 넓은 데와, 나란하다고 보는 각의 sin */
export const WIDEST = 5;
const LEVEL = 0.105;
/** 가장 먼 거리를 좁히는 데까지(m) */
const SHARP = 1e-6;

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
  /** 토막이 지나는 칸들(가장자리에 붙은 것까지). 두 끝에서 가운데로 본다: 막는 벽은 대개 어느 한 끝의 곁에 있어, 긴 복도 건너의 점을 물을 때 온 복도를 훑지 않는다(98차) */
  private walk(ax: number, ay: number, bx: number, by: number, visit: (key: number) => boolean | void): boolean {
    const { size, cols, box } = this;
    // 더 긴 축을 따라
    const flip = Math.abs(by - ay) > Math.abs(bx - ax);
    const [a0, b0, a1, b1, o0, o1] = flip ? [ay, ax, by, bx, box[1], box[0]] : [ax, ay, bx, by, box[0], box[1]];
    const cell = (v: number, o: number): number => Math.floor((v - o) / size) + 1;
    const pad = SAME * 2;
    const [low, high] = [Math.min(a0, a1), Math.max(a0, a1)];
    const [from, to] = [cell(low - pad, o0), cell(high + pad, o0)];
    const line = (m: number): boolean => {
      let [lo, hi] = [Math.min(b0, b1), Math.max(b0, b1)];
      if (high - low > 1e-9 && to > from) {
        const at = (v: number): number => b0 + ((b1 - b0) * (Math.min(Math.max(v, low), high) - a0)) / (a1 - a0);
        const [p, q] = [at(o0 + (m - 1) * size - pad), at(o0 + m * size + pad)];
        [lo, hi] = [Math.min(p, q), Math.max(p, q)];
      }
      for (let n = cell(lo - pad, o1); n <= cell(hi + pad, o1); n++) if (visit(flip ? m * cols + n : n * cols + m)) return true;
      return false;
    };
    for (let i = from, j = to; i <= j; i++, j--) if (line(i) || (j > i && line(j))) return true;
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
    return this.cover.has(x, y) || this.beside(x, y, by) >= 0;
  }
  /** by 안에 있는 변(없으면 -1) */
  private beside(x: number, y: number, by: number): number {
    const e = this.edges;
    let own = -1;
    this.each(x - by, y - by, x + by, y + by, (i) => {
      const [dx, dy] = [e[i + 2]! - e[i]!, e[i + 3]! - e[i + 1]!];
      const t = Math.max(0, Math.min(1, ((x - e[i]!) * dx + (y - e[i + 1]!) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - e[i]! - dx * t, y - e[i + 1]! - dy * t) <= by && ((own = i), true);
    });
    return own;
  }
  /** 마지막으로 물은 길을 막은 변(막히지 않았으면 -1) */
  wall = -1;
  /** 변 i가 p에서 q까지의 곧은 길을 막는지. 닿거나 스치면 그 자리를 stops에 넣는다 */
  private blocks(i: number, [px, py]: Readonly<P2>, [qx, qy]: Readonly<P2>, l: number, stops: number[] | null): boolean {
    const [ux, uy] = [(qx - px) / l, (qy - py) / l];
    const e = this.edges;
    const [ax, ay, bx, by] = [e[i]! - px, e[i + 1]! - py, e[i + 2]! - px, e[i + 3]! - py];
    const [sa, sb] = [cross(ux, uy, ax, ay), cross(ux, uy, bx, by)];
    if ((sa > SAME && sb > SAME) || (sa < -SAME && sb < -SAME)) return false;
    const [ta, tb] = [ux * ax + uy * ay, ux * bx + uy * by];
    if (Math.abs(sa) <= SAME || Math.abs(sb) <= SAME) {
      if (stops) for (const [s, t] of [[sa, ta], [sb, tb]] as const) if (Math.abs(s) <= SAME && t > SAME && t < l - SAME) stops.push(t);
      return false;
    }
    const t = ta + ((tb - ta) * sa) / (sa - sb);
    if (t < 0 || t > l) return false;
    // 두 끝에서 그 벽의 직선까지: 벽의 뒤로 나가면 막힌 것이다
    const long = Math.hypot(bx - ax, by - ay);
    const [dp, dq] = [cross(bx - ax, by - ay, 0 - ax, 0 - ay) / long, cross(bx - ax, by - ay, qx - px - ax, qy - py - ay) / long];
    if (Math.min(dp, dq) < -SAME) return true;
    stops?.push(t);
    return false;
  }
  /** p에서 q까지 곧은 길이 모두 바닥인지. 가장자리에 닿거나 따라가는 것은 된다. guess는 먼저 볼 변들: 곁의 기둥 하나가 복도의 거의 모든 점을 가린다(98차) */
  sees(p: Readonly<P2>, q: Readonly<P2>, ...guess: number[]): boolean {
    this.wall = -1;
    const [px, py] = p;
    const l = Math.hypot(q[0] - px, q[1] - py);
    if (l <= SAME) return true;
    const [ux, uy] = [(q[0] - px) / l, (q[1] - py) / l];
    for (const i of guess) if (i >= 0 && this.blocks(i, p, q, l, null)) return (this.wall = i), false;
    const stops: number[] = [0, l];
    if (this.each(px, py, q[0], q[1], (i) => this.blocks(i, p, q, l, stops) && ((this.wall = i), true))) return false;
    stops.sort((a, b) => a - b);
    const e = this.edges;
    /**
     * from ~ to 사이가 바닥인지. 가운데가 바닥 밖이어도 변에 닿을 만큼 가까우면 그 변을 따라가는 것이다: 그 변의 두 끝 사이까지만이고, 그 너머는 따로 본다.
     * 전에는(98차) 거기까지 다 바닥으로 보아, 벽면과 1 mm 안에서 나란한 줄이 그 벽 끝의 튀어나온 벽을 뚫고 보인다고 했다(123차)
     */
    const clear = (from: number, to: number): boolean => {
      if (to - from <= SAME * 4) return true;
      const m = (from + to) / 2;
      const [x, y] = [px + ux * m, py + uy * m];
      if (this.cover.has(x, y)) return true;
      const i = this.beside(x, y, SAME * 1.5);
      if (i < 0) return false;
      const [s, t] = [0, 2].map((k) => (e[i + k]! - px) * ux + (e[i + k + 1]! - py) * uy) as [number, number];
      const [a, b] = [Math.max(from, Math.min(s, t)), Math.min(to, Math.max(s, t))];
      // 줄에 거의 곧게 선 변의 끝을 스친 것: 그 양쪽을 따로 본다
      if (b - a <= SAME * 4) return clear(from, Math.min(a, m) - SAME * 2) && clear(Math.max(b, m) + SAME * 2, to);
      return [a, b].every((v) => this.has(px + ux * v, py + uy * v, SAME * 4)) && clear(from, a) && clear(b, to);
    };
    for (let i = 1; i < stops.length; i++) if (!clear(stops[i - 1]!, stops[i]!)) return false;
    return true;
  }
  private islands: Shelf<P2> | null = null;
  /** h에서 세모(바닥의 속)의 모든 곳이 보이는지: 세 끝이 보이고 그 사이에 따로 선 것이 없다 */
  fan(h: P2, tri: readonly P2[], sees: (v: P2) => boolean): boolean {
    if (!tri.every(sees)) return false;
    if (this.loops.length < 2) return true;
    if (!this.islands) {
      this.islands = new Shelf<P2>();
      for (const l of this.loops.slice(1)) this.islands.add([l[0]!, l[1]!, l[0]!, l[1]!], [l[0]!, l[1]!]);
    }
    const within = (p: P2, a: P2, b: P2, c: P2): boolean => ((s, t, u) => (s >= 0 && t >= 0 && u >= 0) || (s <= 0 && t <= 0 && u <= 0))(cross(b[0] - a[0], b[1] - a[1], p[0] - a[0], p[1] - a[1]), cross(c[0] - b[0], c[1] - b[1], p[0] - b[0], p[1] - b[1]), cross(a[0] - c[0], a[1] - c[1], p[0] - c[0], p[1] - c[1]));
    return !this.islands.some(boxOf([...h, ...tri.flat()]), (p) => tri.some((a, i) => within(p, h, a, tri[(i + 1) % 3]!)));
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

/** 나란한 두 벽(f의 앞에 g): f의 처음과 방향과 길이, f를 따라 잰 g의 두 끝과 거기까지의 거리 */
interface Pair {
  x: number;
  y: number;
  dx: number;
  dy: number;
  long: number;
  s: P2;
  h: P2;
}
/**
 * 한 바닥의 좁은 데를 모두 담아 두고, 길의 한 토막이 지나는 가장 좁은 데를 묻는 것(98차). 귀에서 맞은편까지(necksIn)와 나란한(6° 안) 두 벽 사이다.
 * 가까운 것끼리 묶은 나무에 묶음마다 가장 좁은 폭을 적어, 이미 찾은 것보다 좁을 수 없는 묶음은 보지 않는다. 앞에서는 토막마다 그 곁의 벽을 둘씩 모두 짝지어, 기둥이 늘어선 긴 복도에서 방의 수의 세제곱이었다
 */
export class Straits {
  private readonly nodes: { box: Box; w: number }[];
  private readonly size: number;
  private constructor(private readonly items: readonly { box: Box; w: number; is: Neck | Pair }[]) {
    let size = 1;
    while (size < items.length) size *= 2;
    this.size = size;
    this.nodes = Array.from({ length: size * 2 }, () => ({ box: [Infinity, Infinity, -Infinity, -Infinity], w: Infinity }));
    items.forEach(({ box, w }, i) => (this.nodes[size + i] = { box, w }));
    for (let k = size - 1; k > 0; k--) this.nodes[k] = ((p, q) => ({ box: [Math.min(p.box[0], q.box[0]), Math.min(p.box[1], q.box[1]), Math.max(p.box[2], q.box[2]), Math.max(p.box[3], q.box[3])], w: Math.min(p.w, q.w) }))(this.nodes[k * 2]!, this.nodes[k * 2 + 1]!);
  }
  static *of(sight: Sight): Paced<Straits> {
    const items = (yield* necksIn(sight, WIDEST)).map((n): { box: Box; w: number; is: Neck | Pair } => ({ box: boxOf([...n.a, ...n.b]), w: n.w, is: n }));
    const e = sight.edges;
    for (let i = 0; i < e.length; i += 4) {
      if (i % 128 === 124) yield;
      const [x, y] = [e[i]!, e[i + 1]!];
      const long = Math.hypot(e[i + 2]! - x, e[i + 3]! - y) || 1;
      const [dx, dy] = [(e[i + 2]! - x) / long, (e[i + 3]! - y) / long];
      const [lx, hx, ly, hy] = [Math.min(x, e[i + 2]!), Math.max(x, e[i + 2]!), Math.min(y, e[i + 3]!), Math.max(y, e[i + 3]!)];
      for (const j of sight.near([lx - WIDEST, ly - WIDEST, hx + WIDEST, hy + WIDEST])) {
        if (j <= i) continue;
        const l = Math.hypot(e[j + 2]! - e[j]!, e[j + 3]! - e[j + 1]!) || 1;
        const [gx, gy] = [(e[j + 2]! - e[j]!) / l, (e[j + 3]! - e[j + 1]!) / l];
        if (dx * gx + dy * gy > -0.99 || Math.abs(cross(dx, dy, gx, gy)) > LEVEL) continue;
        const [px, py, qx, qy] = [e[j + 2]! - x, e[j + 3]! - y, e[j]! - x, e[j + 1]! - y];
        const is: Pair = { x, y, dx, dy, long, s: [dx * px + dy * py, dx * qx + dy * qy], h: [cross(dx, dy, px, py), cross(dx, dy, qx, qy)] };
        const [lo, hi] = [Math.max(0, Math.min(...is.s)), Math.min(long, Math.max(...is.s))];
        if (hi - lo < -SAME) continue;
        const [u, v] = [wideAt(is, lo), wideAt(is, hi)];
        if (Math.max(u, v) <= SAME || Math.min(u, v) > WIDEST) continue;
        items.push({ box: boxOf([lo, hi].flatMap((t, k) => [x + dx * t, y + dy * t, x + dx * t - dy * (k ? v : u), y + dy * t + dx * (k ? v : u)])), w: Math.max(0, Math.min(u, v)), is });
      }
    }
    const [x0, y0, x1, y1] = items.reduce<Box>((m, { box: b }) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const code = ({ box: b }: { box: Box }): number => spaced(((b[0] + b[2]) / 2 - x0) * (65535 / (x1 - x0 || 1))) + spaced(((b[1] + b[3]) / 2 - y0) * (65535 / (y1 - y0 || 1))) * 2;
    return new Straits(items.map((x, i) => ({ x, i, z: code(x) })).sort((p, q) => p.z - q.z || p.i - q.i).map(({ x }) => x));
  }
  /** 토막 pq가 지나는 가장 좁은 데. 없으면 null */
  at(p: P2, q: P2): Neck | null {
    let best: Neck | null = null;
    const box = boxOf([...p, ...q]);
    const look = (k: number): void => {
      const { box: b, w } = this.nodes[k]!;
      if (b[0] > box[2] + SAME || b[2] < box[0] - SAME || b[1] > box[3] + SAME || b[3] < box[1] - SAME || (best && w >= best.w - 1e-9)) return;
      if (k >= this.size) {
        const { is } = this.items[k - this.size]!;
        const got = 'a' in is ? (crosses(p, q, is) ? is : null) : between(p, q, is);
        if (got && (!best || got.w < best.w - 1e-9)) best = got;
        return;
      }
      // 더 좁을 수 있는 쪽부터
      const first = this.nodes[k * 2]!.w <= this.nodes[k * 2 + 1]!.w ? 0 : 1;
      look(k * 2 + first);
      look(k * 2 + 1 - first);
    };
    if (this.items.length) look(1);
    return best;
  }
}
/** f를 따라 s에서 g까지의 거리 */
const wideAt = ({ s: [s0, s1], h: [h0, h1] }: Pair, s: number): number => (Math.abs(s1 - s0) < 1e-9 ? h0 : h0 + ((h1 - h0) * (s - s0)) / (s1 - s0));
/** 두 토막이 닿는지 */
function crosses(p: P2, q: P2, n: Neck): boolean {
  const l = gap(p, q);
  const [ux, uy] = l > SAME ? [(q[0] - p[0]) / l, (q[1] - p[1]) / l] : [1, 0];
  const [sa, sb] = [cross(ux, uy, n.a[0] - p[0], n.a[1] - p[1]), cross(ux, uy, n.b[0] - p[0], n.b[1] - p[1])];
  if ((sa > SAME && sb > SAME) || (sa < -SAME && sb < -SAME)) return false;
  const k = sa === sb ? 0 : sa / (sa - sb);
  const at = ux * (n.a[0] + (n.b[0] - n.a[0]) * k - p[0]) + uy * (n.a[1] + (n.b[1] - n.a[1]) * k - p[1]);
  return at >= -SAME && at <= l + SAME;
}
/** 토막이 나란한 두 벽 사이를 지나면 거기서 더 좁은 끝 */
function between(p: P2, q: P2, f: Pair): Neck | null {
  /** 벽 f의 앞으로 떨어진 거리와 그 벽을 따라간 자리 */
  const off = ([x, y]: Readonly<P2>): number => cross(f.dx, f.dy, x - f.x, y - f.y);
  const on = ([x, y]: Readonly<P2>): number => f.dx * (x - f.x) + f.dy * (y - f.y);
  const [op, oq, sp, sq] = [off(p), off(q), on(p), on(q)];
  if (Math.max(op, oq) < -SAME) return null;
  const [lo, hi] = [Math.max(0, Math.min(sp, sq), Math.min(...f.s)), Math.min(f.long, Math.max(sp, sq), Math.max(...f.s))];
  if (hi - lo < -SAME) return null;
  let best: Neck | null = null;
  for (const s of [lo, hi]) {
    const wide = wideAt(f, s);
    const own = Math.abs(sq - sp) < 1e-9 ? op : op + ((oq - op) * (s - sp)) / (sq - sp);
    if (wide <= SAME || own < -SAME || own > wide + SAME || wide > WIDEST || (best && wide >= best.w - 1e-9)) continue;
    const foot: P2 = [f.x + f.dx * s, f.y + f.dy * s];
    best = { a: foot, b: [foot[0] - f.dy * wide, foot[1] + f.dx * wide], w: wide };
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
  /** 튀어나온 귀면 그 앞뒤의 귀, 가장 짧은 길이 꺾일 수 없는 자리면 null. 적지 않으면 모른다 */
  bend?: readonly [P2, P2] | null;
}
/** s에서 꺾어 t로 가는 길이 가장 짧을 수 있는지: 벽의 귀가 꺾인 쪽의 안에 있어야 한다(아니면 귀를 돌지 않고 질러간다) */
function taut(s: P2, [a, b]: readonly [P2, P2], j: P2, t: P2): boolean {
  const [J, T] = [[j[0] - s[0], j[1] - s[1]], [t[0] - s[0], t[1] - s[1]]] as [P2, P2];
  const [lj, lt] = [Math.hypot(...J) || 1, Math.hypot(...T) || 1];
  const turn = cross(...J, ...T) / (lj * lt);
  // 거의 곧게 지나는 것은 둔다
  if (Math.abs(turn) < 1e-3) return true;
  const way = Math.sign(turn);
  return [a, b].every((p) => ((x, y) => ((l) => (way * cross(...J, x, y)) / (lj * l) > -1e-3 && (way * cross(x, y, ...T)) / (lt * l) > -1e-3)(Math.hypot(x, y) || 1))(p[0] - s[0], p[1] - s[1]));
}
/** s에서 온 길이 귀 j를 스쳐 더 갈 수 있는지: 귀의 두 변이 길의 한쪽에 있어야 한다 */
function skims(j: P2, [a, b]: readonly [P2, P2], s: P2): boolean {
  const [x, y] = [j[0] - s[0], j[1] - s[1]];
  const l = Math.hypot(x, y) || 1;
  const [p, q] = [a, b].map((v) => cross(x, y, v[0] - j[0], v[1] - j[1]) / (l * (gap(v, j) || 1))) as [number, number];
  return !((p > 1e-3 && q < -1e-3) || (p < -1e-3 && q > 1e-3));
}
/** 점에서 목적지 하나까지: 거리와 그 앞의 점(없으면 -1) */
export interface Reach {
  goal: number;
  long: number;
  next: number;
}
/** 작은 것부터 꺼내는 더미 */
class Heap<T> {
  private readonly list: T[] = [];
  constructor(private readonly less: (a: T, b: T) => boolean) {}
  push(x: T): void {
    const { list, less } = this;
    let i = list.push(x) - 1;
    for (let p = (i - 1) >> 1; i && less(list[i]!, list[p]!); i = p, p = (i - 1) >> 1) [list[i], list[p]] = [list[p]!, list[i]!];
  }
  pop(): T | undefined {
    const { list, less } = this;
    const [top, last] = [list[0], list.pop()];
    if (!list.length) return top;
    list[0] = last!;
    for (let i = 0; ; ) {
      let m = i;
      for (const c of [i * 2 + 1, i * 2 + 2]) if (c < list.length && less(list[c]!, list[m]!)) m = c;
      if (m === i) return top;
      [list[i], list[m]] = [list[m]!, list[i]!];
      i = m;
    }
  }
}

/** 점들과, 한 바닥의 두 점이 서로 보이는지(물은 것은 기억한다) */
export class Web {
  readonly byArea: number[][];
  private readonly seen = new Map<number, boolean>();
  /** 점마다 마지막으로 그 점을 가린 변 */
  private readonly walls: Int32Array;
  constructor(
    readonly areas: readonly Sight[],
    readonly spots: readonly Spot[],
  ) {
    this.byArea = areas.map(() => []);
    spots.forEach((s, i) => s.area >= 0 && this.byArea[s.area]!.push(i));
    this.walls = new Int32Array(spots.length).fill(-1);
  }
  sees(i: number, j: number): boolean {
    const { spots, walls, seen } = this;
    const sight = this.areas[spots[i]!.area]!;
    const key = i < j ? i * spots.length + j : j * spots.length + i;
    let v = seen.get(key);
    if (v !== undefined) return v;
    const [p, q] = [spots[i]!.at, spots[j]!.at];
    v = sight.sees(p, q, walls[j]!, walls[i]!);
    if (sight.wall >= 0 && (sight.wall === walls[j] || sight.wall === walls[i])) return false;
    // 두 점 가운데 가까운 쪽을 가린 것으로
    if (sight.wall >= 0) ((a) => (walls[gap(a, p) < gap(a, q) ? i : j] = sight.wall))([sight.edges[sight.wall]!, sight.edges[sight.wall + 1]!] as P2);
    seen.set(key, v);
    return v;
  }
}
/** 목적지들에서 거꾸로 퍼져, 점마다 가까운 목적지 둘까지. 가장 짧은 길이 꺾일 수 없는 귀에는 적지 않는다. only면 그 목적지 하나까지를 모든 귀에 적는다 */
export function* spread(web: Web, only?: number): Paced<Reach[][]> {
  const { spots, byArea } = web;
  const out: Reach[][] = spots.map(() => []);
  /** 지금까지 안 가장 짧은 것(점마다 목적지마다) */
  const known: Map<number, number>[] = spots.map(() => new Map());
  const heap = new Heap<{ long: number; spot: number; goal: number; next: number }>((a, b) => a.long < b.long);
  const push = (x: { long: number; spot: number; goal: number; next: number }): void => {
    const was = known[x.spot]!.get(x.goal);
    if (was !== undefined && was <= x.long) return;
    known[x.spot]!.set(x.goal, x.long);
    heap.push(x);
  };
  spots.forEach((s, i) => s.goal !== undefined && (only === undefined || s.goal === only) && push({ long: 0, spot: i, goal: s.goal, next: -1 }));
  for (let n = 1, x = heap.pop(); x; x = heap.pop(), n++) {
    if (n % 32 === 0) yield;
    const { long, spot, goal, next } = x;
    const own = out[spot]!;
    if (own.length > 1 || own.some((r) => r.goal === goal) || known[spot]!.get(goal)! < long) continue;
    own.push({ goal, long, next });
    const s = spots[spot]!;
    for (const t of s.to) if (out[t.spot]!.length < 2) push({ long: long + t.long, spot: t.spot, goal, next: spot });
    if (s.area < 0) continue;
    /** 이 바닥 안에서 왔으면 앞의 점 */
    const back = next >= 0 && spots[next]!.area === s.area ? spots[next]!.at : null;
    if (back && s.bend === null) continue;
    for (const j of byArea[s.area]!) {
      if (j === spot || out[j]!.length > 1 || out[j]!.some((r) => r.goal === goal)) continue;
      const { at, bend } = spots[j]!;
      const far = long + gap(s.at, at);
      if (far >= (known[j]!.get(goal) ?? Infinity) || (back && s.bend && !taut(s.at, s.bend, at, back)) || (only === undefined && bend && !skims(at, bend, s.at))) continue;
      if (web.sees(spot, j)) push({ long: far, spot: j, goal, next: spot });
    }
  }
  return out;
}
/** 길의 한 점: 점의 차례와 거기까지 걸은 거리 */
export interface Step {
  spot: number;
  done: number;
}
/**
 * 바닥 area의 자리 p에서, pass가 거짓인 토막(i에서 j로 — p에서 떠나면 i는 -1)을 지나지 않고 end가 참인 목적지까지 가는 가장 짧은 길(98차). 없으면 null.
 *
 * least는 막지 않았을 때 그 목적지들까지의 거리다: 막으면 더 멀어질 뿐이라, 지금까지 걸은 거리에 그것을 더한 것이 작은 점부터 본다. 토막이 보이는지와 지나도 되는지는 그 점의 차례가 왔을 때에만 묻는다: 긴 복도의 끝으로 곧게 갈 때 복도의 모든 점을 묻지 않는다
 */
export function* around(web: Web, least: (spot: number) => number, p: P2, area: number, pass: (i: number, j: number) => boolean, end: (goal: number) => boolean): Paced<{ long: number; steps: Step[] } | null> {
  const { spots, byArea, areas } = web;
  const known = new Map<number, { long: number; from: number }>();
  const heap = new Heap<{ sum: number; long: number; spot: number; from: number; link: boolean }>((a, b) => a.sum < b.sum - 1e-9 || (a.sum <= b.sum + 1e-9 && a.long > b.long));
  const push = (spot: number, long: number, from: number, link: boolean): void => {
    const rest = known.has(spot) ? Infinity : least(spot);
    if (rest < Infinity) heap.push({ sum: long + rest, long, spot, from, link });
  };
  /** s에서 바닥 안의 점들로. back은 앞의 점의 자리(모르면 null) */
  const spreadOut = (s: Pick<Spot, 'at' | 'bend'>, own: number, long: number, from: number, back: P2 | null): void => {
    for (const j of byArea[own]!) {
      const { at, bend } = spots[j]!;
      if ((back && s.bend && !taut(s.at, s.bend, at, back)) || (bend && !skims(at, bend, s.at))) continue;
      push(j, long + gap(s.at, at), from, false);
    }
  };
  spreadOut({ at: p }, area, 0, -1, null);
  for (let n = 1, x = heap.pop(); x; x = heap.pop(), n++) {
    if (n % 32 === 0) yield;
    const { spot, long, from, link } = x;
    if (known.has(spot) || !(link || (from < 0 ? areas[area]!.sees(p, spots[spot]!.at) : web.sees(from, spot))) || !pass(from, spot)) continue;
    known.set(spot, { long, from });
    const s = spots[spot]!;
    if (s.goal !== undefined) {
      if (!end(s.goal)) continue;
      const steps: Step[] = [];
      for (let k = spot; k >= 0; k = known.get(k)!.from) steps.push({ spot: k, done: known.get(k)!.long });
      return { long, steps: steps.reverse() };
    }
    for (const t of s.to) push(t.spot, long + t.long, spot, true);
    if (s.area < 0) continue;
    const back = from < 0 ? p : spots[from]!.area === s.area ? spots[from]!.at : null;
    if (!back || s.bend !== null) spreadOut(s, s.area, long, spot, back);
  }
  return null;
}

/** 어느 자리에서 목적지까지: 거리, 첫 귀와 그 자리, 그 귀에서부터의 거리 */
export interface Seen {
  long: number;
  spot: number;
  goal: number;
  at: P2;
  base: number;
}
/** 바닥 하나의 어느 자리에서든 목적지까지의 거리를 묻는 것 */
export class Field {
  /** 닿은 점들과 목적지마다의 거리, 가까운 것부터 */
  private readonly list: { spot: number; at: P2; reach: Reach }[];
  private last = 0;
  constructor(
    readonly sight: Sight,
    area: number,
    spots: readonly Spot[],
    reaches: readonly (readonly Reach[])[],
    /** 이 바닥의 점들(이미 가려 두었으면) */
    own?: readonly number[],
  ) {
    this.list = (own ?? spots.flatMap((s, i) => (s.area === area ? [i] : []))).flatMap((i) => reaches[i]!.map((reach) => ({ spot: i, at: spots[i]!.at, reach }))).sort((a, b) => a.reach.long - b.reach.long);
  }
  get empty(): boolean {
    return !this.list.length;
  }
  /** 점들의 자리에서 목적지까지의 거리 */
  known(): Map<string, number> {
    const out = new Map<string, number>();
    for (const { at, reach } of this.list) ((key) => !out.has(key) && out.set(key, reach.long))(`${at[0]},${at[1]}`);
    return out;
  }
  /** p에서 가장 가까운 목적지(but이면 그것 말고)까지: 거리와 첫 귀. 보이는 것이 없으면 null */
  from(p: Readonly<P2>, but = -1): Seen | null {
    let best: Seen | null = null;
    const look = (i: number): void => {
      const { spot, at, reach } = this.list[i]!;
      if (reach.goal === but) return;
      const long = reach.long + gap(p, at);
      if ((!best || long < best.long - 1e-12) && this.sight.sees(p, at)) (best = { long, spot, goal: reach.goal, at, base: reach.long }), (this.last = i);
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

/** 귀가 이보다 많은 바닥은 귀마다의 거리를 처음부터 모두 묻지 않는다 */
const MANY = 64;
/**
 * 바닥의 한 조각(고리들)에서 목적지가 가장 먼 자리. 닿는 데가 없으면 null.
 *
 * 귀가 많으면(기둥이 늘어선 긴 복도 — 98차) 아는 점의 거리에 둘레를 따라간 길이를 더한 것으로 귀마다 가장 멀 수 있는 거리를 먼저 어림하고, 그것으로도 가장 멀 수 있는 세모부터 묻는다
 */
export function* farthest(field: Field, loops: Loops): Paced<{ at: P2; long: number } | null> {
  if (field.empty) return null;
  const flat = loops.flat();
  const holes = loops.slice(1).reduce<number[]>((l, _, i) => [...l, (l.at(-1) ?? 0) + loops[i]!.length / 2], []);
  const T = earcut(flat, holes);
  const known = new Map<string, { seen: Seen | null; id: number }>();
  let best: { at: P2; long: number } | null = null;
  const ask = (p: P2): { seen: Seen | null; id: number } => {
    const key = `${p[0]},${p[1]}`;
    let v = known.get(key);
    if (v === undefined) {
      known.set(key, (v = { seen: field.from(p), id: known.size }));
      if (v.seen && v.seen.long > (best?.long ?? -Infinity)) best = { at: p, long: v.seen.long };
    }
    return v;
  };
  const seen = new Map<number, boolean>();
  /** 세 끝의 첫 귀들 가운데 세모의 모든 곳에서 보이는 것으로 안, 세모의 속에서 가장 멀 수 있는 거리 */
  const curved = (p: Part['p'], own: readonly { seen: Seen | null; id: number }[]): number => {
    const ways: number[][] = [];
    own.forEach(({ seen: s }, i) => {
      if (!s || own.some((o, j) => j < i && o.seen?.spot === s.spot && o.seen.goal === s.goal)) return;
      const sees = (v: P2): boolean => {
        const { id } = own[p.indexOf(v)]!;
        const key = s.spot * 2 ** 24 + id;
        let got = seen.get(key);
        if (got === undefined) seen.set(key, (got = field.sight.sees(s.at, v)));
        return got;
      };
      if (field.sight.fan(s.at, p, sees)) ways.push(p.map((v) => s.base + gap(s.at, v)));
    });
    const top = (...of: number[][]): number => [0, 1, 2].reduce((m, i) => Math.max(m, of.reduce((s, w) => s + w[i]!, 0) / of.length), -Infinity);
    const [a, b, c] = ways;
    return [...ways.map((w) => top(w)), ...(a && b ? [top(a, b)] : []), ...(a && b && c ? [top(b, c), top(a, c), top(a, b, c)] : [])].reduce((m, v) => Math.min(m, v), Infinity);
  };
  /** 세모와 그 속에서 가장 멀 수 있는 거리 */
  type Part = { p: [P2, P2, P2]; most: number; rough?: true };
  const heap = new Heap<Part>((a, b) => a.most > b.most);
  /** 세모의 속은 어느 귀에서나 그 귀까지의 거리만큼만 더 멀다 */
  const mostOf = (p: Part['p'], v: readonly number[]): number => v.reduce((m, x, i) => (x === -Infinity ? m : Math.min(m, x + Math.max(gap(p[i]!, p[(i + 1) % 3]!), gap(p[i]!, p[(i + 2) % 3]!)))), Infinity);
  const add = (p: Part['p']): void => {
    const own = p.map(ask);
    const least = (best?.long ?? -Infinity) + SHARP;
    const wide = mostOf(p, own.map((o) => o.seen?.long ?? -Infinity));
    if (wide === Infinity || wide <= least) return;
    const most = Math.min(wide, curved(p, own));
    if (most > least) heap.push({ p, most });
  };
  const rough = flat.length > MANY * 2 ? roughly(field, loops) : null;
  for (let t = 0; t + 2 < T.length; t += 3) {
    const p = [0, 1, 2].map((k): P2 => [flat[T[t + k]! * 2]!, flat[T[t + k]! * 2 + 1]!]) as Part['p'];
    const most = rough ? mostOf(p, [0, 1, 2].map((k) => rough[T[t + k]!]!)) : Infinity;
    if (most < Infinity) heap.push({ p, most, rough: true });
    else add(p);
  }
  for (let n = 1, top = heap.pop(); top; top = heap.pop(), n++) {
    if (n % 64 === 0) yield;
    if (best && top.most <= (best as { long: number }).long + SHARP) break;
    if (top.rough) {
      add(top.p);
      continue;
    }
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
/** 고리들의 귀마다 목적지까지 많아야 얼마인지: 아는 점에서 둘레를 따라간다 */
function roughly(field: Field, loops: Loops): number[] {
  const known = field.known();
  return loops.flatMap((l) => {
    const n = l.length / 2;
    const at = (i: number): P2 => [l[(i % n) * 2]!, l[(i % n) * 2 + 1]!];
    const out = Array.from({ length: n }, (_, i) => known.get(`${l[i * 2]},${l[i * 2 + 1]}`) ?? Infinity);
    // 앞으로 두 바퀴, 뒤로 두 바퀴
    for (let i = 1; i < 2 * n; i++) out[i % n] = Math.min(out[i % n]!, out[(i - 1) % n]! + gap(at(i), at(i - 1)));
    for (let i = 2 * n - 2; i >= 0; i--) out[i % n] = Math.min(out[i % n]!, out[(i + 1) % n]! + gap(at(i), at(i + 1)));
    return out;
  });
}
/** 꺾은선(점마다 걸은 거리)에서 처음부터 long까지 */
export function headOf(line: readonly { at: P2; done: number }[], long: number): P2[] {
  const out: P2[] = [];
  for (const [i, { at, done }] of line.entries()) {
    if (done <= long + 1e-9) {
      out.push(at);
      continue;
    }
    const last = line[i - 1]!;
    const t = (long - last.done) / (done - last.done || 1);
    if (t > 1e-9) out.push([last.at[0] + (at[0] - last.at[0]) * t, last.at[1] + (at[1] - last.at[1]) * t]);
    break;
  }
  return out;
}
/** 꺾은선을 걸은 거리 long에서 둘로 */
export function partedAt(points: readonly P2[], long: number): [P2[], P2[]] {
  let done = 0;
  const line = points.map((at, i) => ({ at, done: (done += i ? gap(points[i - 1]!, at) : 0) }));
  const head = headOf(line, long);
  const last = head.at(-1)!;
  return [head, [last, ...line.filter((x) => x.done > long + 1e-6).map((x) => x.at)]];
}
