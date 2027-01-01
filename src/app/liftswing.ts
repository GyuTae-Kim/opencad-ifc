/**
 * 붐이 도는 길의 셈(128차, 순수 — DOM 없음): 크레인이 한 바퀴의 어느 만큼을 돌거나 붐을 눕히고 세우는 동안, 붐이 지나는 데에서 이미 선 것까지의 가장 가까운 거리와, 매단 부재가 넘어가야 할 높이. 어느 길로 도는지는 liftpath.ts, 넣은 값은 liftbook.ts.
 *
 * - 걸음으로 나눠 돌려 보지 않는다. 붐은 늘 도는 축을 지나는 선 평면 안에 있으므로, 축에서의 거리와 높이(ρ, z)의 평면에서는 돌아도 그 자리 그대로다. 도는 각 안에 있는 점에서 붐까지의 가장 가까운 거리는 그 평면에서 잰 거리이고,
 *   밖에 있는 점은 두 끝의 각에 선 붐까지의 거리다. 눕히고 세우는 것은 밑 점에서 펼친 부채꼴이다
 * - 세모 하나에서 가장 가까운 점은 반씩 나눠 찾는다. 나눈 조각마다 그보다 가까울 수 없는 값(볼록한 거리의 접평면)을 내어, 이미 찾은 것보다 먼 조각은 버린다. 답은 0.5 mm까지 맞고, 참값보다 그만큼 멀게 나올 수 있으므로 견줄 때는 그만큼 뺀 것(SURE)으로 한다
 * - 붐은 한 변이 넣은 두께인 네모난 막대로 보고 그 귀까지(두께 ÷ √2) 본다
 * - 일의 양: 선 것을 열둘쯤씩 묶은 묶음의 수 + 가까운 묶음의 세모의 수 × 나눈 수. 나눈 수는 가장 가까운 데의 둘레에서만 는다
 */
import type { V3 } from './liftgauge';

type P2 = readonly [number, number];
/** 찾은 것이 참값보다 멀 수 있는 만큼(m) */
export const SURE = 5e-4;
/** 이보다 작은 조각은 나누지 않는다(m). 높이를 찾을 때의 어림은 이만큼이다 */
const GRAIN = 2e-3;
const TAU = 2 * Math.PI;
/** −π에서 π로 */
export const turned = (a: number): number => a - TAU * Math.round(a / TAU);

/** (ρ, z)의 평면에 놓인 볼록한 것: 가장 가까운 점을 near에 적는다 */
export interface Flat {
  seek(x: number, z: number): void;
}
const near = { x: 0, z: 0 };
/** 밑 점(e, h)에서 길이 l로 편 붐. 세운 각이 a0에서 a1까지(라디안, 0은 누운 것) */
export class Fan implements Flat {
  private readonly lo: P2;
  private readonly hi: P2;
  constructor(private readonly e: number, private readonly h: number, private readonly l: number, private readonly a0: number, private readonly a1: number) {
    [this.lo, this.hi] = [[l * Math.cos(a0), l * Math.sin(a0)], [l * Math.cos(a1), l * Math.sin(a1)]];
  }
  seek(x: number, z: number): void {
    const [u, v] = [x - this.e, z - this.h];
    const a = Math.atan2(v, u);
    const d = Math.hypot(u, v);
    if (a >= this.a0 && a <= this.a1) {
      const k = d > this.l ? this.l / d : 1;
      near.x = this.e + u * k;
      near.z = this.h + v * k;
      return;
    }
    let least = Infinity;
    for (const [p, q] of [this.lo, this.hi]) {
      const k = Math.min(1, Math.max(0, (u * p + v * q) / (this.l * this.l)));
      const far = (u - p * k) ** 2 + (v - q * k) ** 2;
      if (far < least) ((least = far), (near.x = this.e + p * k), (near.z = this.h + q * k));
    }
  }
}
/** 네모: 수평 붐과, 높이를 가리지 않는 띠 */
export class Bar implements Flat {
  constructor(private readonly x0: number, private readonly x1: number, private readonly z0 = -Infinity, private readonly z1 = Infinity) {}
  seek(x: number, z: number): void {
    near.x = Math.min(this.x1, Math.max(this.x0, x));
    near.z = Math.min(this.z1, Math.max(this.z0, z));
  }
}

/** 축을 두고 from에서 to까지(라디안, to ≥ from) 도는 것. back은 축의 뒤로 넘어간 것이 있다(밑 점이 도는 가운데보다 뒤) */
export interface Sweep {
  from: number;
  to: number;
  of: Flat;
  back?: boolean;
}

/** 재는 법 하나: 0은 도는 각 안의 점, 1은 선 평면 하나에 놓인 것, 2는 축의 뒤쪽 */
type Kind = 0 | 1 | 2;
/** 지금 재는 것 */
let [kind, cos, sin]: [Kind, number, number] = [0, 1, 0];
let of: Flat = new Bar(0, 0);
/** 잰 거리와 기울기(0과 2는 ρ와 z, 1은 x · y · z) */
let [dist, g0, g1, g2, mid]: [number, number, number, number, number] = [0, 0, 0, 0, 0];
function probe(x: number, y: number, z: number): number {
  if (kind === 1) {
    const [a, w] = [x * cos + y * sin, y * cos - x * sin];
    of.seek(a, z);
    const [p, q] = [a - near.x, z - near.z];
    dist = Math.hypot(p, w, q);
    if (dist > 0) ((g0 = (p * cos - w * sin) / dist), (g1 = (p * sin + w * cos) / dist), (g2 = q / dist));
    return dist;
  }
  mid = Math.hypot(x, y);
  const s = kind === 2 ? 0 - mid : mid;
  of.seek(s, z);
  const [p, q] = [s - near.x, z - near.z];
  dist = Math.hypot(p, q);
  if (dist > 0) ((g0 = (kind === 2 ? 0 - p : p) / dist), (g2 = q / dist));
  return dist;
}
/** 세모에서 이보다 가까울 수 없는 거리. 가운데(c)를 잰 바로 뒤에 부른다 */
function least(t: Readonly<Tri>, cx: number, cy: number, cz: number): number {
  if (!(dist > 0)) return 0;
  const [d, rho] = [dist, mid];
  let low = Infinity;
  for (let i = 0; i < 9; i += 3) {
    const [x, y, z] = [t[i]!, t[i + 1]!, t[i + 2]!];
    // 축에서의 거리는 볼록하다: 멀수록 먼 것이면 접평면이 아래이고, 멀수록 가까운 것이면 세 귀를 이은 평면이 위다
    const by = kind === 1 ? g0 * (x - cx) + g1 * (y - cy) : g0 * ((g0 < 0 ? Math.hypot(x, y) : rho > 1e-9 ? (x * cx + y * cy) / rho : 0) - rho);
    low = Math.min(low, by + g2 * (z - cz));
  }
  return Math.max(0, d + low);
}
/** 세모 하나: 세 점의 x · y · z(도는 축에서) */
type Tri = [number, number, number, number, number, number, number, number, number];
/** 가장 긴 변을 반으로: 나눈 두 세모와 그 변의 길이 */
function halves(t: Readonly<Tri>): [Tri, Tri, number] {
  const side = (i: number, j: number): number => (t[i]! - t[j]!) ** 2 + (t[i + 1]! - t[j + 1]!) ** 2 + (t[i + 2]! - t[j + 2]!) ** 2;
  const [ab, bc, ca] = [side(0, 3), side(3, 6), side(6, 0)];
  const [i, j, k] = ab >= bc && ab >= ca ? [0, 3, 6] : bc >= ca ? [3, 6, 0] : [6, 0, 3];
  const m = [(t[i]! + t[j]!) / 2, (t[i + 1]! + t[j + 1]!) / 2, (t[i + 2]! + t[j + 2]!) / 2] as const;
  return [[t[i]!, t[i + 1]!, t[i + 2]!, ...m, t[k]!, t[k + 1]!, t[k + 2]!], [...m, t[j]!, t[j + 1]!, t[j + 2]!, t[k]!, t[k + 1]!, t[k + 2]!], Math.sqrt(Math.max(ab, bc, ca))];
}

/** 선 것 하나: 세모들(아홉 수씩, 장면 m)과 상자 */
export interface Stood {
  id: number;
  tris: () => Float64Array;
  box: ArrayLike<number>;
}
/** 크레인의 축에서 본 상자: 축에서의 거리 · 높이 · 향한 각과 그 반 */
export interface Seat {
  of: Stood;
  r0: number;
  r1: number;
  z0: number;
  z1: number;
  mid: number;
  half: number;
}
export function seatOf(of: Stood, [cx, cy]: P2): Seat {
  const b = of.box;
  const [x0, y0, x1, y1] = [b[0]! - cx, b[1]! - cy, b[3]! - cx, b[4]! - cy];
  const r0 = Math.hypot(Math.max(x0, 0 - x1, 0), Math.max(y0, 0 - y1, 0));
  const r1 = Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(y0), Math.abs(y1)));
  const at = Math.atan2((y0 + y1) / 2, (x0 + x1) / 2);
  const half = r0 > 0 ? [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].reduce((m, [x, y]) => Math.max(m, Math.abs(turned(Math.atan2(y!, x!) - at))), 0) : Math.PI;
  return { of, r0, r1, z0: b[2]!, z1: b[5]!, mid: at, half };
}
/** 선 것들을 가까운 것끼리 묶은 것: 묶음마다 먼저 재어, 멀면 속을 보지 않는다 */
export interface Crowd {
  axis: P2;
  groups: readonly { seat: Seat; list: readonly Seat[] }[];
}
export function crowdOf(all: readonly Stood[], axis: P2): Crowd {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { box: b } of all) ((box[0] = Math.min(box[0]!, b[0]!)), (box[1] = Math.min(box[1]!, b[1]!)), (box[2] = Math.max(box[2]!, b[3]!)), (box[3] = Math.max(box[3]!, b[4]!)));
  const cell = Math.max(1, Math.sqrt(((box[2]! - box[0]!) * (box[3]! - box[1]!) * 12) / Math.max(1, all.length)));
  const by = new Map<string, Seat[]>();
  for (const s of all) {
    const key = [(s.box[0]! + s.box[3]!) / 2 / cell, (s.box[1]! + s.box[4]!) / 2 / cell, (s.box[2]! + s.box[5]!) / 2 / cell].map(Math.floor).join(' ');
    (by.get(key) ?? by.set(key, []).get(key)!).push(seatOf(s, axis));
  }
  const groups = [...by.values()].map((list) => ({
    seat: seatOf({ id: 0, tris: () => new Float64Array(), box: list.reduce<number[]>((m, { of: { box: b } }) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, b[k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]) }, axis),
    list: list.sort((p, q) => q.z1 - p.z1),
  }));
  return { axis, groups: groups.sort((p, q) => q.seat.z1 - p.seat.z1) };
}
/** 상자에서 도는 것까지 이보다 가까울 수 없는 거리 */
function farBox(s: Seat, w: Sweep): number {
  /** 도는 각의 밖에 있으면 끝의 선 평면까지보다 멀다. 뒤로 넘어간 것은 반 바퀴 돌려 본다 */
  const side = (turn: number): number => {
    const gap = Math.max(0, Math.abs(turned(s.mid - turn - (w.from + w.to) / 2)) - s.half - (w.to - w.from) / 2);
    return gap > 0 ? s.r0 * Math.sin(Math.min(gap, Math.PI / 2)) : 0;
  };
  const flat = (back: 1 | -1): number => {
    const [x, z] = [(back * (s.r0 + s.r1)) / 2, (s.z0 + s.z1) / 2];
    w.of.seek(x, z);
    const [p, q] = [x - near.x, Number.isFinite(near.z) ? z - near.z : 0];
    const d = Math.hypot(p, q);
    return d > 0 ? d - ((Math.abs(p) * (s.r1 - s.r0)) / 2 + (Math.abs(q) * (s.z1 - s.z0)) / 2) / d : 0;
  };
  return Math.max(0, w.back ? Math.min(side(0), side(Math.PI)) : side(0), w.back ? Math.min(flat(1), flat(-1)) : flat(1));
}
/** 축을 지나는 선 평면의 왼쪽만 남긴다(각 a의 왼쪽이 +) */
function cutAt(ring: readonly V3[], a: number, sign: 1 | -1): V3[] {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const out: V3[] = [];
  const side = ring.map((p) => sign * (c * p[1] - s * p[0]));
  ring.forEach((p, i) => {
    const j = (i + 1) % ring.length;
    const [q, x, y] = [ring[j]!, side[i]!, side[j]!];
    if (x >= 0) out.push(p);
    if (x >= 0 !== y >= 0) ((k) => out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k]))(x / (x - y));
  });
  return out;
}
/** 재는 법마다 세모(도는 각 안만은 그만큼 자른 것)를 준다 */
function asked(t: Readonly<Tri>, w: Sweep, run: (t: Readonly<Tri>) => void): void {
  of = w.of;
  const span = w.to - w.from;
  const all: V3[] = [[t[0], t[1], t[2]], [t[3], t[4], t[5]], [t[6], t[7], t[8]]];
  // 축의 뒤로 넘어간 것은 반 바퀴 건너편의 점에 가깝다
  for (const way of w.back ? ([0, 2] as const) : ([0] as const)) {
    kind = way;
    const from = w.from + (way ? Math.PI : 0);
    if (span >= TAU) run(t);
    else for (let i = 0, n = span > Math.PI ? 2 : 1; i < n; i++) {
      const [a, b] = [from + (span * i) / n, from + (span * (i + 1)) / n];
      // 각이 0이면 두 평면이 하나라 건너편의 반쪽까지 남는다: 앞쪽만
      const ring = cutAt(cutAt(cutAt(all, (a + b - Math.PI) / 2, 1), a, 1), b, -1);
      for (let k = 1; k + 1 < ring.length; k++) run([...ring[0]!, ...ring[k]!, ...ring[k + 1]!]);
    }
  }
  if (span >= TAU) return;
  kind = 1;
  for (const a of span > 0 ? [w.from, w.to] : [w.from]) {
    [cos, sin] = [Math.cos(a), Math.sin(a)];
    run(t);
  }
}
const triAt = (P: Float64Array, o: number, [cx, cy]: P2): Tri => [P[o]! - cx, P[o + 1]! - cy, P[o + 2]!, P[o + 3]! - cx, P[o + 4]! - cy, P[o + 5]!, P[o + 6]! - cx, P[o + 7]! - cy, P[o + 8]!];

/** 가장 가까운 데: 거리와 그 자리(장면)와 그것 */
export interface Nearest {
  d: number;
  at?: V3;
  id?: number;
  /** 몇째 도는 것에서인지 */
  turn?: number;
}
/** 도는 것들에서 선 것들까지의 가장 가까운 거리. skip은 빼고, cap보다 먼 것은 찾지 않는다 */
export function nearestTo({ axis, groups }: Crowd, sweeps: readonly Sweep[], skip: ReadonlySet<number>, cap = Infinity): Nearest {
  const best: Nearest = { d: cap };
  let here: readonly [id: number, turn: number] = [0, 0];
  const take = (x: number, y: number, z: number): void => {
    if (probe(x, y, z) < best.d) Object.assign(best, { d: dist, at: [x + axis[0], y + axis[1], z], id: here[0], turn: here[1] });
  };
  /** 가운데를 재고, 이보다 가까울 수 없는 거리를 준다 */
  const low = (t: Readonly<Tri>): number => {
    const [x, y, z] = [(t[0] + t[3] + t[6]) / 3, (t[1] + t[4] + t[7]) / 3, (t[2] + t[5] + t[8]) / 3];
    take(x, y, z);
    return least(t, x, y, z);
  };
  const hunt = (t: Readonly<Tri>): void => {
    const [p, q, long] = halves(t);
    if (long < GRAIN / 8) return;
    const [a, b] = [low(p), low(q)];
    for (const [u, v] of a < b ? [[p, a] as const, [q, b] as const] : [[q, b] as const, [p, a] as const]) if (v < best.d - SURE) hunt(u);
  };
  const run = (t: Readonly<Tri>): void => {
    if (low(t) >= best.d - SURE) return;
    for (let i = 0; i < 9; i += 3) take(t[i]!, t[i + 1]!, t[i + 2]!);
    hunt(t);
  };
  // 가까울 수 있는 것부터: 뒤의 것은 보지 않고 버린다
  const near_ = <T>(list: readonly T[], far: (x: T) => number): (readonly [T, number])[] => list.map((x) => [x, far(x)] as const).filter(([, d]) => d < best.d).sort((a, b) => a[1] - b[1]);
  for (const [{ g, w, turn }, far] of near_(sweeps.flatMap((w, turn) => groups.map((g) => ({ g, w, turn }))), ({ g, w }) => farBox(g.seat, w))) {
    if (far >= best.d - SURE) break;
    for (const [s, d] of near_(g.list, (x) => farBox(x, w))) {
      if (d >= best.d - SURE || best.d <= 0) break;
      if (skip.has(s.of.id)) continue;
      here = [s.of.id, turn];
      const P = s.of.tris();
      for (let o = 0; o + 8 < P.length; o += 9) asked(triAt(P, o, axis), w, run);
    }
  }
  return best;
}
/** 도는 띠(축에서 [r0, r1])에서 수평으로 wide 안에 있는 것 가운데 가장 높은 데. 2 mm까지 높게 나올 수 있다 */
export function highestIn({ axis, groups }: Crowd, w: { from: number; to: number; r0: number; r1: number }, wide: number, skip: ReadonlySet<number>): { z: number; id?: number } {
  const sweep: Sweep = { from: w.from, to: w.to, of: new Bar(w.r0, w.r1) };
  const best: { z: number; id?: number } = { z: -Infinity };
  let id = 0;
  const hunt = (t: Readonly<Tri>): void => {
    const top = t[2] >= t[5] && t[2] >= t[8] ? 0 : t[5] >= t[8] ? 3 : 6;
    if (t[top + 2]! <= best.z) return;
    if (probe(t[top]!, t[top + 1]!, t[top + 2]!) <= wide) return void ((best.z = t[top + 2]!), (best.id = id));
    const [x, y, z] = [(t[0] + t[3] + t[6]) / 3, (t[1] + t[4] + t[7]) / 3, (t[2] + t[5] + t[8]) / 3];
    probe(x, y, z);
    if (least(t, x, y, z) > wide) return;
    const [p, q, long] = halves(t);
    if (long < GRAIN) return void ((best.z = t[top + 2]!), (best.id = id));
    hunt(p);
    hunt(q);
  };
  for (const g of groups) {
    if (g.seat.z1 <= best.z) break;
    if (farBox(g.seat, sweep) > wide) continue;
    for (const s of g.list) {
      if (s.z1 <= best.z) break;
      if (skip.has(s.of.id) || farBox(s, sweep) > wide) continue;
      id = s.of.id;
      const P = s.of.tris();
      for (let o = 0; o + 8 < P.length; o += 9) if (Math.max(P[o + 2]!, P[o + 5]!, P[o + 8]!) > best.z) asked(triAt(P, o, axis), sweep, hunt);
    }
  }
  return best;
}
/** 축을 지나는 선 평면(각 a)에서 자른 선들: 축에서의 거리와 높이(x0, z0, x1, z1 차례) */
export function sliceAt(list: readonly Stood[], axis: P2, a: number): number[] {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const out: number[] = [];
  for (const one of list) {
    const b = one.box;
    const sides = [[b[0]!, b[1]!], [b[3]!, b[1]!], [b[3]!, b[4]!], [b[0]!, b[4]!]].map(([x, y]) => c * (y! - axis[1]) - s * (x! - axis[0]));
    if (sides.every((v) => v > 0) || sides.every((v) => v < 0)) continue;
    const P = one.tris();
    for (let o = 0; o + 8 < P.length; o += 9) {
      const t = triAt(P, o, axis);
      const cut: number[] = [];
      for (const [i, j] of [[0, 3], [3, 6], [6, 0]] as const) {
        const [p, q] = [c * t[i + 1]! - s * t[i]!, c * t[j + 1]! - s * t[j]!];
        if (p >= 0 === q >= 0) continue;
        const k = p / (p - q);
        cut.push(c * (t[i]! + (t[j]! - t[i]!) * k) + s * (t[i + 1]! + (t[j + 1]! - t[i + 1]!) * k), t[i + 2]! + (t[j + 2]! - t[i + 2]!) * k);
      }
      if (cut.length === 4 && (cut[0]! > 0 || cut[2]! > 0)) for (const v of cut) out.push(v);
    }
  }
  return out;
}
