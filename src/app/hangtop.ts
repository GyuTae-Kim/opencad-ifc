/**
 * 관의 한 자리에서 곧게 위로 올라가 처음 닿는 것을 찾는 셈(126차, 순수 — DOM 없음): 곧은 관 하나를 따라 어디에 달 수 있고, 왜 달 수 없고, 달대가 어디까지 올라가는지. 부르는 쪽은 hangjobs.ts.
 *
 * - 달대: 둥근 것은 가운데에 하나(관의 윗면에서), 그 밖은 양쪽에 둘(밑면에서 — 옆면과 달대 사이에 비울 거리 r). 달대의 둘레 r 안(정사각형)에 다른 것이 걸리면 막힌 것이다
 * - 달 수 있는 데: 처음 닿은 것이 바닥판 · 지붕이나 보의 밑이고, 달대의 둘레(r)가 빈틈없이 그 밑일 때다. 가에 반만 걸친 자리는 아니다. 바닥판이나 보의 밑에 바로 붙은 얇은 판(데크 · 마감 — 10 mm 안에 붙고 0.1 m보다 얇음)은 그 밑에 다는 것으로 본다. 천장판이라고 적힌 것은 바닥판에 붙어 있어도 달 데가 아니다
 * - 보의 옆: 넣은 거리 안에 보의 옆면이 관을 따라서나 옆으로 있고 보의 밑까지 막는 것이 없으면 거기 단다. 달대의 길이는 보의 밑까지다
 * - 구멍: 처음 닿은 것보다 낮은 바닥판이 마주 보는 두 쪽(관을 따라, 또는 옆으로 — 30 m까지)에 있으면 바닥판의 구멍이나 샤프트를 지나 올라간 것이다. 달 수 없는 데로 본다. 한쪽에만 있으면(높이가 트인 데의 중간층) 그대로 올라간다
 * - 시작하는 자리가 벽이나 바닥판의 속이면 묻힌 것이다
 * - 자리의 나눔은 막는 것의 모서리(한 평면 위의 두 세모를 가르는 선은 뺀다)를 달대가 쓸고 가는 띠로 잘라 얻은 끝점들에서 정한다: 몇 cm마다 재지 않는다. 기운 것이 있으면 그 사이에서도 답이 갈릴 수 있어 두 끝을 더 보고 반으로 나누며 찾는다
 * - 일의 양: 끝점의 수 × 그 띠에 걸친 세모의 수
 */
import type { ExpressId } from '../contracts';
import type { Stretch } from './hanggauge';
import { insideAt, plumb, type Surround, type Thing } from './surround';
import { type Box, boxOf } from './shelf';

export type V3 = [number, number, number];
/** 위에 아무것도 없음 · 바닥판의 구멍 · 달 데의 가에 걸림 · 다른 것에 막힘 · 벽이나 바닥판 속 · 천장판 · 달지 않기로 한 데 */
export type HangWhy = 'none' | 'hole' | 'edge' | 'body' | 'inside' | 'ceiling' | 'barred';
export type HangHost = 'floor' | 'beam' | 'side';
/** 달대 하나: 아래와 위의 높이, 무엇에 다는지 */
export interface HangRod {
  /** 축에서 옆으로 비킨 거리 */
  off: number;
  low: number;
  high: number;
  id: ExpressId;
  by: HangHost;
}
export type HangSeen = { rods: HangRod[]; why?: undefined } | { rods?: undefined; why: HangWhy; id: ExpressId };
/** 곧은 관 하나: 축의 처음 점과 위에서 본 쪽, 길이(축을 따라)와 물매, 축에서 겉까지 */
export interface HangBody {
  at: Readonly<V3>;
  way: readonly [number, number];
  long: number;
  /** 축을 따라 1 m 갈 때 위에서 본 거리와 오르는 높이 */
  flat: number;
  rise: number;
  /** 옆으로 가장 먼 데와, 축의 곧은 위아래로 겉까지(기운 관은 그만큼 길다) */
  left: number;
  right: number;
  up: number;
  down: number;
  /** 달대를 가운데에 하나만 */
  one: boolean;
}
export interface HangAsk {
  room: number;
  slab: boolean;
  beam: boolean;
  side?: number;
  /** 막는 것으로 보지 않는 것과, 보로 볼 것 */
  skip(t: Thing): boolean;
  girder(t: Thing): boolean;
}
const EPS = 1e-6;
const SAME = 1e-3;
const THIN = { gap: 0.01, deep: 0.1 };
const WIDE = 30;
/** 바닥의 갈래이지만 달 수 있는 바닥판이 아닌 것 */
const GROUND = /^Ifc(Stair|Ramp|Site|Geographic|Earthworks|Pavement|Course|Footing|Covering)/;
const SKIN = /^Ifc(Plate|Covering|BuildingElementPart)$/;

/** 둘레의 것 하나를 관의 틀(따라 a · 옆 l · 높이 z)로 옮긴 세모들 */
interface Piece {
  t: Thing;
  P: Float64Array;
}
/** 모서리들(a와 l의 두 끝)과, 눕지도 서지도 않은 면이 있는지 */
function edgesOf(P: Float64Array): { edges: number[]; lean: boolean } {
  const own = new Map<string, { at: number[]; n: [number, number, number]; count: number; flat: boolean }>();
  let lean = false;
  const key = (o: number): string => `${Math.round(P[o]! * 1e5)},${Math.round(P[o + 1]! * 1e5)},${Math.round(P[o + 2]! * 1e5)}`;
  for (let o = 0; o + 8 < P.length; o += 9) {
    const [ux, uy, uz, vx, vy, vz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(x, y, z);
    if (!(l > 1e-14)) continue;
    const n: [number, number, number] = [x / l, y / l, z / l];
    if (Math.abs(n[2]) > 1e-4 && Math.abs(n[2]) < 1 - 1e-7) lean = true;
    const names = [key(o), key(o + 3), key(o + 6)] as const;
    for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) {
      const name = names[i] < names[j] ? `${names[i]} ${names[j]}` : `${names[j]} ${names[i]}`;
      const was = own.get(name);
      if (was) (was.count++, (was.flat = was.count === 2 && was.n[0] * n[0] + was.n[1] * n[1] + was.n[2] * n[2] > 1 - 1e-9));
      else own.set(name, { at: [P[o + i * 3]!, P[o + i * 3 + 1]!, P[o + j * 3]!, P[o + j * 3 + 1]!], n, count: 1, flat: false });
    }
  }
  return { edges: [...own.values()].flatMap((e) => (e.flat ? [] : e.at)), lean };
}
/** 모서리들을 옆의 띠 l0 ~ l1로 잘라 그 끝들의 a를 준다 */
function strip(edges: readonly number[], l0: number, l1: number, each: (a: number) => void): void {
  for (let i = 0; i + 3 < edges.length; i += 4) {
    const [a, l, b, m] = [edges[i]!, edges[i + 1]!, edges[i + 2]!, edges[i + 3]!];
    if (Math.max(l, m) < l0 || Math.min(l, m) > l1) continue;
    const d = m - l;
    const [s, t] = Math.abs(d) < 1e-12 ? [0, 1] : [(l0 - l) / d, (l1 - l) / d];
    const [p, q] = [Math.max(0, Math.min(s, t)), Math.min(1, Math.max(s, t))];
    each(a + (b - a) * (Math.abs(d) < 1e-12 ? 0 : p));
    each(a + (b - a) * (Math.abs(d) < 1e-12 ? 1 : q));
  }
}
/** 세모를 a와 l의 네모로 자른 것의 높이(가장 낮은 데와 높은 데). 걸치지 않으면 null */
function slice(P: Float64Array, o: number, a0: number, a1: number, l0: number, l1: number, each?: (a: number) => void): readonly [number, number] | null {
  let [from, to] = [RINGS[0], RINGS[1]];
  let n = 9;
  for (let i = 0; i < 9; i++) from[i] = P[o + i]!;
  for (let side = 0; side < 4; side++) {
    const k = side >> 1;
    const s = side % 2 ? -1 : 1;
    const lim = side === 0 ? a0 : side === 1 ? a1 : side === 2 ? l0 : l1;
    if (lim === Infinity || lim === -Infinity) continue;
    let m = 0;
    for (let i = 0; i < n; i += 3) {
      const j = i + 3 === n ? 0 : i + 3;
      const p = (from[i + k]! - lim) * s;
      const q = (from[j + k]! - lim) * s;
      if (p >= 0) for (let c = 0; c < 3; c++) to[m++] = from[i + c]!;
      if (p >= 0 !== q >= 0) for (let c = 0; c < 3; c++) to[m++] = from[i + c]! + ((from[j + c]! - from[i + c]!) * p) / (p - q);
    }
    if (!m) return null;
    n = m;
    [from, to] = [to, from];
  }
  SPAN[0] = Infinity;
  SPAN[1] = -Infinity;
  PLAN.area = 0;
  for (let i = 0, j = n - 3; i < n; j = i, i += 3) PLAN.area += (from[j]! * from[i + 1]! - from[i]! * from[j + 1]!) / 2;
  for (let i = 0; i < n; i += 3) {
    if (from[i + 2]! < SPAN[0]) SPAN[0] = from[i + 2]!;
    if (from[i + 2]! > SPAN[1]) SPAN[1] = from[i + 2]!;
    each?.(from[i]!);
  }
  return SPAN;
}
/** 자르는 동안 쓰는 자리: 세모를 네 변으로 자르면 점이 일곱을 넘지 않는다. 답은 바로 읽고 간직하지 않는다 */
const RINGS = [new Float64Array(27), new Float64Array(27)] as const;
const SPAN: [number, number] = [0, 0];
/** 위에서 본 넓이(아래를 보는 면이면 음수) */
const PLAN = { area: 0 };

/** 곧은 관 하나의 위를 묻는 것 */
export class HangTop {
  private readonly pieces: Piece[];
  private readonly offs: number[];
  private slabs: Piece[] | null = null;
  /** 둘레의 바닥판 가운데 가장 낮은 윗면 */
  private lower: number | null = null;
  /** 옆으로 비울 거리: 나란히 꼭 그만큼 떨어진 것은 막지 않는다(먼 자리의 좌표에서 0.1 mm까지) */
  private readonly r: number;
  constructor(private readonly around: Surround, private readonly body: HangBody, private readonly ask: HangAsk) {
    const { room, side = 0 } = ask;
    this.r = Math.max(1e-4, room - 1e-4);
    this.offs = body.one ? [0] : [0 - body.left - room, body.right + room];
    this.pieces = this.near(Math.max(room, side), this.zAt(0), true);
  }
  /** s(축을 따라)에서 달대가 시작하는 높이 */
  private zAt(s: number): number {
    const { at, rise, up, down, one } = this.body;
    return at[2] + s * rise + (one ? up : 0 - down);
  }
  private spot(s: number, off: number): [number, number] {
    const { at, way: [x, y], flat } = this.body;
    return [at[0] + x * s * flat - y * off, at[1] + y * s * flat + x * off];
  }
  /** 관의 둘레 by 안에서 관보다 위까지 올라간 것들을 관의 틀로. a는 위에서 본 거리다 */
  private near(by: number, from: number, all: boolean): Piece[] {
    const { around, body: { long, flat, rise, way: [x, y], at }, ask } = this;
    const pts = [0, long].flatMap((s) => [this.offs[0]! - by, this.offs[this.offs.length - 1]! + by].map((o) => this.spot(s, o)));
    const [far, xs, ys] = [by, pts.map((p) => p[0]), pts.map((p) => p[1])];
    const box: [number, number, number, number, number, number] = [xs.reduce((a, b) => Math.min(a, b)) - far, ys.reduce((a, b) => Math.min(a, b)) - far, from - Math.abs(long * rise) - SAME, xs.reduce((a, b) => Math.max(a, b)) + far, ys.reduce((a, b) => Math.max(a, b)) + far, Infinity];
    const [lo, hi] = [0 - by, long * flat + by];
    const [near, off] = [this.offs[0]! - by, this.offs[this.offs.length - 1]! + by];
    return around.at(box).filter((t) => (all || this.hostOf(t) === 'floor') && !ask.skip(t)).flatMap((t) => {
      const S = around.local(t, [box[0], box[1], box[3], box[4]] satisfies Box);
      const out: number[] = [];
      for (let o = 0; o + 8 < S.length; o += 9) {
        const own: number[] = [];
        for (let k = 0; k < 9; k += 3) ((dx, dy) => own.push(dx * x + dy * y, dy * x - dx * y, S[o + k + 2]!))(S[o + k]! - at[0], S[o + k + 1]! - at[1]);
        if (Math.max(own[0]!, own[3]!, own[6]!) < lo || Math.min(own[0]!, own[3]!, own[6]!) > hi || Math.max(own[1]!, own[4]!, own[7]!) < near || Math.min(own[1]!, own[4]!, own[7]!) > off) continue;
        for (const v of own) out.push(v);
      }
      return out.length ? [{ t, P: Float64Array.from(out) }] : [];
    });
  }
  private hostOf(t: Thing): HangHost | null {
    return t.role === 'floor' && !GROUND.test(t.cls) ? 'floor' : this.ask.girder(t) ? 'beam' : null;
  }
  /** 더 낮은 바닥판이 마주 보는 두 쪽에 있는지 */
  private passes(a: number, off: number, low: number, high: number): boolean {
    // 바닥판마다 상자로 먼저 본다: 처음 닿은 것보다 낮은 바닥판이 둘레에 없는 데가 거의 다다
    this.lower ??= ((b) => this.around.at([b[0] - WIDE, b[1] - WIDE, low - Math.abs(this.body.long * this.body.rise), b[2] + WIDE, b[3] + WIDE, Infinity]).filter((t) => this.hostOf(t) === 'floor').reduce((m, t) => (t.box[2]! > low - SAME ? Math.min(m, t.box[5]!) : m), Infinity))(boxOf([...this.spot(0, 0), ...this.spot(this.body.long, 0)]));
    if (this.lower >= high - SAME) return false;
    this.slabs ??= this.near(WIDE, low, false);
    const { r } = this;
    const met = [false, false, false, false];
    for (const { P } of this.slabs) for (let o = 0; o + 8 < P.length; o += 9) {
      if (Math.max(P[o + 2]!, P[o + 5]!, P[o + 8]!) >= high - SAME || Math.min(P[o + 2]!, P[o + 5]!, P[o + 8]!) <= low) continue;
      slice(P, o, -Infinity, Infinity, off - r, off + r, (x) => void (met[x < a ? 0 : 1] = true));
      if (slice(P, o, a - r, a + r, -Infinity, off)) met[2] = true;
      if (slice(P, o, a - r, a + r, off, Infinity)) met[3] = true;
    }
    return (met[0]! && met[1]!) || (met[2]! && met[3]!);
  }
  private rod(s: number, off: number): HangRod | { why: HangWhy; id: ExpressId } {
    const { ask, body: { flat } } = this;
    const a = s * flat;
    const z = this.zAt(s);
    const { r } = this;
    const { room } = ask;
    const seen: { p: Piece; low: number; high: number }[] = [];
    for (const p of this.pieces) {
      const { P, t } = p;
      let [low, high] = [Infinity, -Infinity];
      for (let o = 0; o + 8 < P.length; o += 9) {
        if (Math.max(P[o]!, P[o + 3]!, P[o + 6]!) < a - room || Math.min(P[o]!, P[o + 3]!, P[o + 6]!) > a + room || Math.max(P[o + 1]!, P[o + 4]!, P[o + 7]!) < off - r || Math.min(P[o + 1]!, P[o + 4]!, P[o + 7]!) > off + r || Math.max(P[o + 2]!, P[o + 5]!, P[o + 8]!) < z - SAME) continue;
        const got = slice(P, o, a - room, a + room, off - r, off + r);
        if (!got || got[1] < z - SAME) continue;
        // 시작하는 높이에 걸친 것은 바로 곁에 붙은 것이다
        low = Math.min(low, Math.max(z, got[0]));
        high = Math.max(high, got[1]);
      }
      // 밑에서 받치거나 닿기만 한 것은 막지 않는다
      if (high <= z + SAME) continue;
      if (insideAt(P, a, off, z - SAME)) return { why: t.role === 'ceiling' ? 'ceiling' : t.role === 'wall' || t.role === 'floor' || t.role === 'beam' ? 'inside' : 'body', id: t.of };
      seen.push({ p, low, high });
    }
    const first = seen.reduce<(typeof seen)[number] | null>((m, x) => (!m || x.low < m.low - SAME || (x.low < m.low + SAME && !this.hostOf(m.p.t) && this.hostOf(x.p.t)) ? x : m), null);
    const bad = ((): { why: HangWhy; id: ExpressId } | HangRod => {
      if (!first) return { why: 'none', id: 0 };
      const { t } = first.p;
      let by = this.hostOf(t);
      const hosts = new Set<Piece>([first.p]);
      if (!by && t.role !== 'ceiling' && SKIN.test(t.cls)) {
        // 바닥판이나 보의 밑에 바로 붙은 얇은 판
        const tops = plumb(first.p.P, a, off);
        const on = seen.find((x) => x !== first && this.hostOf(x.p.t) && tops.length > 1 && tops.at(-1)! - tops[0]! <= THIN.deep && Math.abs(x.low - tops.at(-1)!) <= THIN.gap);
        if (on) (by = this.hostOf(on.p.t)), hosts.add(on.p);
      }
      if (!by) return { why: t.role === 'ceiling' ? 'ceiling' : 'body', id: t.of };
      if (by === 'floor' ? !ask.slab : !ask.beam) return { why: 'barred', id: t.of };
      for (const x of seen) if (this.hostOf(x.p.t) === by && x.low <= first.low + 2 * r + 5e-3) hosts.add(x.p);
      // 가운데의 높이와, 달대의 둘레가 빈틈없이 그 밑인지: 가운데의 면과 한 평면인 것만 더한다. 높이가 다른 보와 보가 나눠 덮은 자리는 아니다
      // 붙은 판의 밑에 달면 그 판들이 빈틈없어야 한다
      const flat = this.hostOf(t) ? [...hosts] : seen.filter((x) => SKIN.test(x.p.t.cls) && Math.abs(x.low - first.low) <= 5e-3).map((x) => x.p);
      const under = (u: number, v: number): number => flat.reduce((m, h) => plumb(h.P, u, v).reduce((k, w) => (w >= z - SAME ? Math.min(k, w) : k), m), Infinity);
      const mid = under(a, off);
      // 단 데보다 낮은 것이 둘레에 걸렸으면 달대가 그 옆면에 닿는다
      const beneath = seen.find((x) => x.low < mid - 5e-3 && !plumb(x.p.P, a, off).some((w) => Math.abs(w - mid) <= SAME));
      if (beneath) return { why: 'edge', id: beneath.p.t.of };
      const slack = 5e-3 + (this.hostOf(t) ? 0 : THIN.deep);
      const faces = { down: 0, up: 0 };
      for (const { P } of flat) for (let o = 0; o + 8 < P.length; o += 9) {
        if (!slice(P, o, a - room, a + room, off - r, off + r) || !PLAN.area) continue;
        const { area } = PLAN;
        const [u, v, w, x] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!];
        const d = u * x - v * w;
        const [e, f] = [((a - P[o]!) * x - (off - P[o + 1]!) * w) / d, ((off - P[o + 1]!) * u - (a - P[o]!) * v) / d];
        if (Math.abs(P[o + 2]! + e * (P[o + 5]! - P[o + 2]!) + f * (P[o + 8]! - P[o + 2]!) - mid) > slack) continue;
        area < 0 ? (faces.down -= area) : (faces.up += area);
      }
      const k = 1 - 1e-6;
      if (!(Math.max(faces.down, faces.up) >= 4 * room * r * (1 - 1e-3)) || ![[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([p, q]) => under(a + p! * room * k, off + q! * r * k) < Infinity)) return { why: 'edge', id: t.of };
      if (this.passes(a, off, z, mid)) return { why: 'hole', id: t.of };
      return { off, low: z, high: Math.max(z, mid), id: t.of, by };
    })();
    if (!('why' in bad) || ask.side === undefined) return bad;
    return this.beside(a, off, z, first?.low ?? Infinity) ?? bad;
  }
  /** 보의 옆 */
  private beside(a: number, off: number, z: number, free: number): HangRod | null {
    const { r, ask: { side = 0 } } = this;
    let best: HangRod | null = null;
    for (const { t, P } of this.pieces) {
      if (this.hostOf(t) !== 'beam') continue;
      let low = Infinity;
      for (let o = 0; o + 8 < P.length; o += 9) for (const [u, v] of [[side, r], [r, side]] as const) {
        if (Math.max(P[o]!, P[o + 3]!, P[o + 6]!) < a - u || Math.min(P[o]!, P[o + 3]!, P[o + 6]!) > a + u) continue;
        const got = slice(P, o, a - u, a + u, off - v, off + v);
        if (got) low = Math.min(low, got[0]);
      }
      if (low < z - SAME || low > free + SAME || low === Infinity || (best && best.high <= low) || this.passes(a, off, z, low)) continue;
      best = { off, low: z, high: low, id: t.of, by: 'side' };
    }
    return best;
  }
  /** 한 자리에서 */
  at(s: number): HangSeen {
    const rods: HangRod[] = [];
    for (const off of this.offs) {
      const got = this.rod(s, off);
      if ('why' in got) return got;
      rods.push(got);
    }
    return { rods };
  }
  /** from에서 to까지를 달 수 있는 데와 없는 데(까닭)로 나눈다 */
  split(from: number, to: number): { free: Stretch[]; shut: { from: number; to: number; why: HangWhy; id: ExpressId }[] } {
    const { r, body: { flat }, ask: { side, room } } = this;
    const stops = new Set<number>([from, to]);
    const add = (a: number): void => ((s) => void (s > from && s < to && stops.add(s)))(a / flat);
    const base = Math.min(this.zAt(from), this.zAt(to)) - SAME;
    let lean = Math.abs(this.body.rise) > 1e-9;
    for (const { t, P } of this.pieces) {
      if (t.box[5]! < base) continue;
      const { edges, lean: own } = edgesOf(P);
      lean ||= own;
      for (const off of this.offs) {
        strip(edges, off - r, off + r, (a) => (add(a), add(a - room), add(a + room)));
        if (side !== undefined && this.hostOf(t) === 'beam') strip(edges, off - side, off + side, (a) => (add(a - side), add(a + side), add(a - r), add(a + r)));
      }
    }
    const list = [...stops].sort((a, b) => a - b).filter((s, i, l) => !i || s - l[i - 1]! > EPS);
    if (list.at(-1)! < to) list.push(to);
    const free: [number, number][] = [];
    const shut: { from: number; to: number; why: HangWhy; id: ExpressId }[] = [];
    const key = (x: HangSeen): string => (x.rods ? 'ok' : `${x.why} ${x.id}`);
    const put = (a: number, b: number, x: HangSeen): void => {
      if (x.rods) {
        const was = free.at(-1);
        was && a - was[1] <= 3 * EPS ? (was[1] = b) : free.push([a, b]);
      } else {
        const was = shut.at(-1);
        was && a - was.to <= 3 * EPS && was.why === x.why && was.id === x.id ? (was.to = b) : shut.push({ from: a, to: b, why: x.why, id: x.id });
      }
    };
    /** a의 답 x가 끝나는 데 */
    const edge = (a: number, x: HangSeen, b: number): number => {
      let [lo, hi] = [a, b];
      while (hi - lo > EPS) ((m) => (key(this.at(m)) === key(x) ? (lo = m) : (hi = m)))((lo + hi) / 2);
      return hi;
    };
    for (let i = 0; i + 1 < list.length; i++) {
      const [a, b] = [list[i]!, list[i + 1]!];
      const e = Math.min(EPS, (b - a) / 4);
      const mid = (a + b) / 2;
      const seen = this.at(mid);
      const spots = (lean ? [a + e, mid, b - e] : [mid]).map((s) => [s, s === mid ? seen : this.at(s)] as const);
      let begin = a + e;
      for (let k = 0; k + 1 < spots.length; k++) {
        const [[p, x], [q, y]] = [spots[k]!, spots[k + 1]!];
        if (key(x) !== key(y)) ((cut) => (put(begin, cut - EPS, x), (begin = cut)))(edge(p, x, q));
      }
      put(begin, b - e, spots.at(-1)![1]);
    }
    return { free, shut };
  }
}
