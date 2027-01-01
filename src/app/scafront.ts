/**
 * 비계가 설 면을 바깥에서 곧게 본 것(131차, 순수 — DOM 없음): 면의 곁에 있는 것들의 삼각형을 면의 축(s) · 바깥(t, 편 둘레가 0) · 높이(z)로 옮겨, 어디까지 솟았는지 · 먼저 닿는 것이 무엇인지 · 트인 데가 어디인지 답한다. 모으는 것은 scafjobs.ts.
 *
 * - 꼭대기: 서 있는 면(수평에서 60°보다 선 것)과 맨 가장자리의 가장 높은 데다. 지붕의 기운 면을 따라 안으로 올라간 높이는 세지 않는다: 처마 쪽은 처마까지, 박공 쪽은 꼭대기까지다
 * - 일의 양: 면마다 그 곁의 삼각형의 수
 */
import type { ExpressId } from '../contracts';
import type { P2, Side } from './scafgauge';
import type { Box } from './shelf';
import type { Surround, Thing } from './surround';

interface Tri {
  /** s, t, z를 셋씩 */
  p: number[];
  steep: boolean;
  of: Thing;
  lo: number;
  hi: number;
}
type V3 = readonly [number, number, number];
const EDGE = 0.05;
/** 벽을 찾으러 들어가 보는 거리(m) */
export const REACH = 3;
const BIN = 1;
/** 문과 창이 든 벽의 가장 두꺼운 두께(m) */
const THICK = 1;
/** 다각형을 한 반공간으로 자른다 */
const clip = (poly: readonly V3[], far: (p: V3) => number): V3[] => poly.flatMap((p, i): V3[] => {
  const q = poly[(i + 1) % poly.length]!;
  const [a, b] = [far(p), far(q)];
  const own = a >= 0 ? [p] : [];
  return a >= 0 === b >= 0 ? own : [...own, ((k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k] as const)(a / (a - b))];
});

/** 범위에서 덮이지 않고 남은 것 */
const gaps = (spans: readonly (readonly [number, number])[], s0: number, s1: number): [number, number][] => {
  const out: [number, number][] = [];
  let to = s0;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (to >= s1) break;
    if (a > to) out.push([to, Math.min(a, s1)]);
    to = Math.max(to, b);
  }
  if (to < s1) out.push([to, s1]);
  return out;
};

export class Front {
  private readonly bins = new Map<number, Tri[]>();
  /** 문과 창마다 이 면에서 본 폭과 깊이의 범위 */
  private readonly fills = new Map<ExpressId, [number, number, number, number]>();
  /** side는 바깥 줄의 변이고 wide는 거기서 편 둘레까지의 거리. hull은 비킬 것들, rough는 그 가운데 형상을 끝까지 만들지 못해 구멍이 막혀 있을 수 있는 것 */
  constructor(readonly side: Side, readonly wide: number, around: Surround, hull: ReadonlySet<Thing>, low: number, private readonly rough: ReadonlySet<Thing> = new Set()) {
    const { a, b, u, n } = side;
    // 발코니 곁의 짧은 면에서는 벽의 끝이 변의 밖에 있다: 변의 양쪽으로 wide만큼 더 모은다
    const xs = [[a, 0 - wide], [b, wide]].map(([p, by]) => ((q: P2, k: number): P2 => [q[0] + u[0] * k, q[1] + u[1] * k])(p as P2, by as number)).flatMap(([x, y]) => [[x, y], [x - n[0] * (wide + REACH), y - n[1] * (wide + REACH)]]);
    const box: Box = [Math.min(...xs.map((p) => p[0]!)), Math.min(...xs.map((p) => p[1]!)), Math.max(...xs.map((p) => p[0]!)), Math.max(...xs.map((p) => p[1]!))];
    for (const t of around.at([box[0], box[1], low, box[2], box[3], Infinity])) {
      if (!hull.has(t)) continue;
      const P = around.local(t, box);
      for (let o = 0; o + 8 < P.length; o += 9) {
        const p = [0, 3, 6].flatMap((e) => ((dx, dy) => [dx * u[0] + dy * u[1], dx * n[0] + dy * n[1] + wide, P[o + e + 2]!])(P[o + e]! - a[0], P[o + e + 1]! - a[1]));
        const [s0, s1, t0, t1] = [Math.min(p[0]!, p[3]!, p[6]!), Math.max(p[0]!, p[3]!, p[6]!), Math.min(p[1]!, p[4]!, p[7]!), Math.max(p[1]!, p[4]!, p[7]!)];
        if (s1 < 0 - wide || s0 > side.l + wide || t1 < 0 - REACH || t0 > wide || Math.max(p[2]!, p[5]!, p[8]!) < low) continue;
        const [e, f] = [3, 6].map((k) => [p[k]! - p[0]!, p[k + 1]! - p[1]!, p[k + 2]! - p[2]!]) as [number[], number[]];
        const nz = e[0]! * f[1]! - e[1]! * f[0]!;
        const l = Math.hypot(e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, nz);
        if (!(l > 1e-12)) continue;
        if (t.role === 'door' || t.role === 'window') ((m) => this.fills.set(t.of, m ? [Math.min(m[0], s0), Math.max(m[1], s1), Math.min(m[2], t0), Math.max(m[3], t1)] : [s0, s1, t0, t1]))(this.fills.get(t.of));
        const tri: Tri = { p, steep: Math.abs(nz) < 0.5 * l, of: t, lo: s0, hi: s1 };
        for (let k = Math.floor(Math.max(0 - wide, s0) / BIN); k <= Math.floor(Math.min(side.l + wide, s1) / BIN); k++) this.bins.get(k)?.push(tri) ?? this.bins.set(k, [tri]);
      }
    }
  }
  private *near(s0: number, s1: number): Generator<Tri> {
    const seen = new Set<Tri>();
    for (let k = Math.floor(Math.max(0 - this.wide, s0) / BIN); k <= Math.floor(s1 / BIN); k++) for (const t of this.bins.get(k) ?? []) if (t.lo <= s1 && t.hi >= s0 && !seen.has(t)) (seen.add(t), yield t);
  }
  /** 범위의 속(양 끝의 1 cm는 뺀다: 경계에 꼭 닿은 것은 옆 칸의 것이다)에서 가장 높이 솟은 데. 아무것도 없으면 -Infinity. deep은 안으로 들어가 보는 거리 */
  top(from: number, to: number, deep: number): number {
    const [s0, s1] = [Math.min(from + 0.01, (from + to) / 2), Math.max(to - 0.01, (from + to) / 2)];
    let best = -Infinity;
    for (const { p, steep } of this.near(s0, s1)) {
      if (Math.max(p[2]!, p[5]!, p[8]!) <= best) continue;
      const poly = [(v: V3) => v[0] - s0, (v: V3) => s1 - v[0], (v: V3) => v[1] + (steep ? deep - 1e-3 : EDGE)].reduce<V3[]>((l, f) => (l.length ? clip(l, f) : l), [[p[0]!, p[1]!, p[2]!], [p[3]!, p[4]!, p[5]!], [p[6]!, p[7]!, p[8]!]]);
      for (const v of poly) best = Math.max(best, v[2]);
    }
    return best;
  }
  /** 바깥에서 곧게 들어가 처음 닿는 것과 그 자리의 t. 구멍이 덜 뚫린 벽이면 그 벽에 들어 이 면을 바라보는 문과 창을 먼저 본다 */
  hit(s: number, z: number): { t: number; thing: Thing } | null {
    let best: { t: number; thing: Thing } | null = null;
    let fill: { t: number; thing: Thing } | null = null;
    for (const { p, of } of this.near(s, s)) {
      const [as, at, az, bs, bt, bz, cs, ct, cz] = p as [number, number, number, number, number, number, number, number, number];
      const [u, v, w] = [(bs - s) * (cz - z) - (bz - z) * (cs - s), (cs - s) * (az - z) - (cz - z) * (as - s), (as - s) * (bz - z) - (az - z) * (bs - s)];
      const sum = u + v + w;
      if (Math.abs(sum) < 1e-12 || !((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue;
      const t = (at * u + bt * v + ct * w) / sum;
      if (!best || t > best.t) best = { t, thing: of };
      const m = this.fills.get(of.of);
      if (m && m[1] - m[0] >= m[3] - m[2] && (!fill || t > fill.t)) fill = { t, thing: of };
    }
    return best && fill && this.rough.has(best.thing) && best.t - fill.t < THICK ? fill : best;
  }
  /** 그 높이에서 선 것이 없고 그 위에는 무엇이 있는 범위들: deep까지 들어가도 아무것도 없는 데. 위에도 없으면 건물의 끝을 지난 허공이라 드나드는 데가 아니다 */
  open(z: number, s0: number, s1: number, deep: number): [number, number][] {
    const spans: [number, number][] = [];
    for (const { p, steep } of this.near(s0, s1)) {
      if (!steep) continue;
      const on = [0, 3, 6].flatMap((e, i): [number, number][] => ((f) => {
        const [a, b] = [p[e + 2]! - z, p[f + 2]! - z];
        if (a > 0 === b > 0) return [];
        const k = a / (a - b);
        return [[p[e]! + (p[f]! - p[e]!) * k, p[e + 1]! + (p[f + 1]! - p[e + 1]!) * k]];
      })([3, 6, 0][i]!));
      if (on.length < 2) continue;
      // 깊이 들어간 데는 뺀다
      let [q, r] = on as [[number, number], [number, number]];
      if (q[1] < 0 - deep && r[1] < 0 - deep) continue;
      if (q[1] < 0 - deep !== r[1] < 0 - deep) ((k) => ((m: [number, number]) => (q[1] < 0 - deep ? (q = m) : (r = m)))([q[0] + (r[0] - q[0]) * k, 0 - deep]))((q[1] + deep) / (q[1] - r[1]));
      spans.push([Math.min(q[0], r[0]), Math.max(q[0], r[0])]);
    }
    const above: [number, number][] = [];
    for (const { p } of this.near(s0, s1)) {
      const poly = [(v: V3) => v[2] - z, (v: V3) => v[1] + deep].reduce<V3[]>((l, f) => (l.length ? clip(l, f) : l), [[p[0]!, p[1]!, p[2]!], [p[3]!, p[4]!, p[5]!], [p[6]!, p[7]!, p[8]!]]);
      if (poly.length) above.push([Math.min(...poly.map((v) => v[0])), Math.max(...poly.map((v) => v[0]))]);
    }
    return gaps([...spans, ...gaps(above, s0, s1)], s0, s1);
  }
  /** 범위 안에서 가장 바깥으로 나온 것 */
  edge(s0: number, s1: number): Thing | null {
    let [most, best]: [number, Thing | null] = [-Infinity, null];
    for (const { p, of } of this.near(s0, s1)) ((t) => t > most + 1e-4 && ([most, best] = [t, of]))(Math.max(p[1]!, p[4]!, p[7]!));
    return best;
  }
}
