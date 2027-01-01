/**
 * 양중의 셈(127차, 순수 — DOM 없음): 닫힌 형상의 부피와 무게 중심, 정격 표에서 반경이 허락하는 무게, 크레인 하나가 부재 하나를 드는지. 모으는 것은 liftjobs.ts, 넣은 값은 liftbook.ts.
 *
 * - 못 드는데 든다고 하지 않는 쪽으로 센다: 표의 두 줄 사이는 더 먼 줄의 값이고 사이를 곧게 나누지 않는다. 더 가까운 줄의 값이 오히려 작으면(잘못 적은 표) 그 작은 값이다. 마지막 줄보다 먼 데와 가장 짧은 반경보다 가까운 데는 들 수 없는 것이다
 * - 한 번 들 때 붐은 그대로다: 들어 올리는 데와 내려놓는 데를 같은 표로 보고, 드는 무게는 둘 가운데 작은 것이다
 * - 반경은 크레인의 도는 가운데에서 부재의 무게 중심까지의 수평 거리다. 무게 중심이 어긋날 수 있는 만큼(slack)은 먼 쪽과 가까운 쪽으로 다 본다. 네모로 넣은 쌓아 두는 곳은 가장 먼 귀와 가장 가까운 데로 본다
 * - 후크의 높이: 내려놓는 데에서는 부재의 윗면(넘어가야 할 높이를 넣었으면 그 위에 올린 부재의 윗면)에 비울 높이와 매다는 길이를 더한 것이다. 표에 높이가 없으면 견주지 않는다
 * - 쌓는 것을 나눠 넣은 부재가 두 곳에 맞으면 어느 쪽에 있는지 모르므로 모든 곳에서 들 수 있어야 한다(128차)
 * - 붐이 이미 선 것에 닿는지까지 보면(liftstage.ts) 들 수 있다고 한 것 가운데 길이 막힌 것을 가린다
 * - 일의 양: 부재 × 크레인 × 표 × 쌓아 두는 곳 × 표의 줄의 수
 */
import type { RateChart } from './liftbook';
import type { Look } from './liftstage';

export type V3 = [number, number, number];
export type P2 = readonly [number, number];
/** 부피와, 부피 × 무게 중심 */
export interface Bulk {
  v: number;
  m: V3;
}
export const sumBulk = (l: readonly Bulk[]): Bulk => l.reduce((s, b) => ({ v: s.v + b.v, m: [s.m[0] + b.m[0], s.m[1] + b.m[1], s.m[2] + b.m[2]] }), { v: 0, m: [0, 0, 0] });
/** 닫힌 그물(삼각형마다 아홉 수)의 부피와 무게 중심. 첫 점에서 재어 먼 좌표의 반올림을 피한다 */
export function bulkOf(P: ArrayLike<number>): Bulk {
  const [x, y, z] = [P[0] ?? 0, P[1] ?? 0, P[2] ?? 0];
  let [v, mx, my, mz] = [0, 0, 0, 0];
  for (let o = 0; o + 8 < P.length; o += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [P[o]! - x, P[o + 1]! - y, P[o + 2]! - z, P[o + 3]! - x, P[o + 4]! - y, P[o + 5]! - z, P[o + 6]! - x, P[o + 7]! - y, P[o + 8]! - z];
    const d = (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    v += d;
    mx += (d * (ax + bx + cx)) / 4;
    my += (d * (ay + by + cy)) / 4;
    mz += (d * (az + bz + cz)) / 4;
  }
  return { v, m: [mx + v * x, my + v * y, mz + v * z] };
}
/** n·p ≤ c인 쪽만의 부피와 무게 중심. 자른 평면 위의 점에서 재면 뚜껑의 몫이 0이라 뚜껑을 만들지 않는다 */
export function bulkBelow(P: ArrayLike<number>, n: Readonly<V3>, c: number): Bulk {
  const l = n[0] * n[0] + n[1] * n[1] + n[2] * n[2];
  // 평면 위에서 그물의 첫 점에 가장 가까운 점
  const k = (c - n[0] * (P[0] ?? 0) - n[1] * (P[1] ?? 0) - n[2] * (P[2] ?? 0)) / l;
  const o: V3 = [(P[0] ?? 0) + n[0] * k, (P[1] ?? 0) + n[1] * k, (P[2] ?? 0) + n[2] * k];
  let [v, mx, my, mz] = [0, 0, 0, 0];
  for (let t = 0; t + 8 < P.length; t += 9) {
    const ring: V3[] = [];
    const at = [0, 3, 6].map((i): V3 => [P[t + i]! - o[0], P[t + i + 1]! - o[1], P[t + i + 2]! - o[2]]);
    const side = at.map((p) => p[0] * n[0] + p[1] * n[1] + p[2] * n[2]);
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const [p, q, a, b] = [at[i]!, at[j]!, side[i]!, side[j]!];
      if (a <= 0) ring.push(p);
      if (a <= 0 !== b <= 0) ((s) => ring.push([p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, p[2] + (q[2] - p[2]) * s]))(a / (a - b));
    }
    for (let i = 1; i + 1 < ring.length; i++) {
      const [a, b, d] = [ring[0]!, ring[i]!, ring[i + 1]!];
      const w = (a[0] * (b[1] * d[2] - b[2] * d[1]) + a[1] * (b[2] * d[0] - b[0] * d[2]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6;
      v += w;
      mx += (w * (a[0] + b[0] + d[0])) / 4;
      my += (w * (a[1] + b[1] + d[1])) / 4;
      mz += (w * (a[2] + b[2] + d[2])) / 4;
    }
  }
  return { v, m: [mx + v * o[0], my + v * o[1], mz + v * o[2]] };
}

const E = 1e-6;
/** 정격 표가 허락하는 무게와 후크의 높이. near는 너무 가까움, far는 표보다 멂 */
export type Rated = { kg: number; high?: number; why?: undefined } | { why: 'near' | 'far' };
/** 반경이 r0에서 r1 사이 어디일 수 있을 때. 걸친 줄 가운데 가장 작은 값이다 */
export function ratedAt({ rows, near }: RateChart, r0: number, r1 = r0): Rated {
  if (r0 < (near ?? rows[0]?.r ?? Infinity) - E) return { why: 'near' };
  const last = rows.findIndex((x) => x.r >= r1 - E);
  if (last < 0) return { why: 'far' };
  let first = last;
  while (first > 0 && rows[first]!.r > r0 + E) first--;
  const own = rows.slice(first, last + 1);
  const high = own.some((x) => x.high === undefined) ? undefined : own.reduce((m, x) => Math.min(m, x.high!), Infinity);
  return { kg: own.reduce((m, x) => Math.min(m, x.kg), Infinity), ...(high === undefined ? {} : { high }) };
}

/** 드는 부재 하나: 무게(kg)와 거기 더할 것, 무게 중심의 평면 자리와 어긋날 수 있는 만큼, 놓일 자리의 밑과 위 */
export interface LiftLoad {
  kg: number;
  more: number;
  at: P2;
  slack: number;
  low: number;
  top: number;
}
export interface LiftPost {
  name: string;
  at: P2;
  z: number;
  charts: readonly RateChart[];
}
/** 쌓아 두는 곳의 네모 */
export interface LiftYard {
  name: string;
  box: readonly [x0: number, y0: number, x1: number, y1: number];
}
export interface LiftRule {
  /** 정격에서 쓸 몫 */
  use: number;
  /** 둘 다 있어야 후크의 높이를 낸다 */
  sling?: number | undefined;
  clear?: number | undefined;
  over?: number | undefined;
}
/** 든다 · 정격 안이지만 쓸 몫을 넘는다 · 도는 길이 막혔다(128차) · 무게는 되나 후크가 모자란다 · 정격을 넘는다 · 반경이 표 밖이다 */
export type LiftState = 'ok' | 'tight' | 'hit' | 'low' | 'no' | 'out';
export const STATES: readonly LiftState[] = ['ok', 'tight', 'hit', 'low', 'no', 'out'];
/** 크레인 하나와 표 하나와 쌓아 두는 곳 하나로 본 것 */
export interface LiftTry {
  state: LiftState;
  crane: string;
  chart: string;
  yard?: string;
  /** 내려놓는 데와 들어 올리는 데의 반경(어긋날 수 있는 만큼 더한 것) */
  put: number;
  pick?: number;
  /** 표가 허락하는 무게. 반경이 표 밖이면 없고 까닭이 있다 */
  rated?: number;
  out?: { why: 'near' | 'far'; at: 'put' | 'pick'; r: number };
  /** 무게 ÷ (정격 × 쓸 몫) */
  share?: number;
  /** 크레인이 놓인 바닥에서 잰, 후크가 올라가야 하는 높이와 표의 높이 */
  need?: number;
  have?: number;
  /** 집어 돌리고 내려놓는 길(128차). 붐의 치수를 넣은 표만 */
  look?: Look;
}
const farFrom = ([x, y]: P2, [x0, y0, x1, y1]: LiftYard['box']): readonly [number, number] => [Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(y0 - y, y - y1, 0)), Math.hypot(Math.max(Math.abs(x - x0), Math.abs(x - x1)), Math.max(Math.abs(y - y0), Math.abs(y - y1)))];

function tryOne({ kg, more, at, slack, low, top }: LiftLoad, post: LiftPost, chart: RateChart, yard: LiftYard | null, { use, sling, clear, over }: LiftRule): LiftTry {
  const put = Math.hypot(at[0] - post.at[0], at[1] - post.at[1]);
  const spans = { put: [Math.max(0, put - slack), put + slack] as const, ...(yard ? { pick: farFrom(post.at, yard.box) } : {}) };
  const got = { put: ratedAt(chart, ...spans.put), ...(spans.pick ? { pick: ratedAt(chart, ...spans.pick) } : {}) };
  const base = { crane: post.name, chart: chart.name, ...(yard ? { yard: yard.name } : {}), put: spans.put[1], ...(spans.pick ? { pick: spans.pick[1] } : {}) };
  const high = (['put', 'pick'] as const).flatMap((k) => ((g) => (g && !g.why ? [[k, g.high] as const] : []))(got[k]));
  /** 부재의 윗면이 지나는 높이마다 */
  const needs = sling === undefined || clear === undefined ? [] : [['put', top] as const, ...(yard ? [['pick', post.z + top - low] as const] : []), ...(over === undefined ? [] : ([['put', over + top - low], ['pick', over + top - low]] as const).filter(([k]) => k === 'put' || yard))].map(([k, z]) => [k, z + clear + sling - post.z] as const);
  // 가장 빠듯한 데를 적는다. 표에 높이가 없는 데가 있으면 가장 높이 올라가야 하는 것만
  const rooms = needs.map(([k, v]) => ({ need: v, have: high.find((x) => x[0] === k)?.[1] }));
  const worst = rooms.reduce<(typeof rooms)[number] | undefined>((m, x) => (!m || (x.have !== undefined && m.have !== undefined ? x.have - x.need < m.have - m.need : x.need > m.need) ? x : m), undefined);
  const tall = worst ? (rooms.every((x) => x.have !== undefined) ? { need: worst.need, have: worst.have! } : { need: rooms.reduce((m, x) => Math.max(m, x.need), -Infinity) }) : {};
  for (const k of ['put', 'pick'] as const) {
    const g = got[k];
    if (g?.why) return { ...base, ...tall, state: 'out', out: { why: g.why, at: k, r: g.why === 'near' ? spans[k]![0] : spans[k]![1] } };
  }
  const rated = Math.min((got.put as { kg: number }).kg, (got.pick as { kg: number } | undefined)?.kg ?? Infinity);
  const load = kg + more;
  const short = rooms.some((x) => x.have !== undefined && x.need > x.have + E);
  const state: LiftState = load > rated * (1 + 1e-9) ? 'no' : short ? 'low' : load > rated * use * (1 + 1e-9) ? 'tight' : 'ok';
  return { ...base, ...tall, state, rated, share: load / (rated * use) };
}
/** 나은 것이 앞: 되는 차례로, 길까지 본 것이 앞, 같으면 남는 몫이 큰 것. 표 밖이면 덜 먼 것 */
export const better = (a: LiftTry, b: LiftTry): number => STATES.indexOf(a.state) - STATES.indexOf(b.state) || Number(!a.look) - Number(!b.look) || (a.share ?? 0) - (b.share ?? 0) || Math.max(a.put, a.pick ?? 0) - Math.max(b.put, b.pick ?? 0);
/** 길까지 본다: 들 수 있다고 한 것을 받아 막혔으면 hit으로 */
export type Looker = (was: LiftTry, chart: RateChart, yard: LiftYard | null) => LiftTry;
/** 크레인 하나로 가장 나은 것. 쌓아 두는 곳이 여럿이면 그 가운데 어디서 들어도 된다. every면 모두에서 들 수 있어야 하므로 그 가운데 가장 못한 것이다 */
export function tryPost(load: LiftLoad, post: LiftPost, yards: readonly LiftYard[] | null, rule: LiftRule, look?: Looker, every = false): LiftTry | null {
  const best = (list: readonly (LiftYard | null)[]): LiftTry | null => {
    const all = post.charts.flatMap((chart) => list.map((yard) => ({ chart, yard, t: tryOne(load, post, chart, yard, rule) }))).sort((a, b) => better(a.t, b.t));
    let top: LiftTry | null = null;
    for (const { chart, yard, t } of all) {
      // 길이 막히지 않은 것이 나오면 뒤의 것은 더 나을 수 없다. 길을 보지 않는 표는 길까지 본 것에 밀린다
      const got = look && (t.state === 'ok' || t.state === 'tight') ? look(t, chart, yard) : t;
      if (!top || better(got, top) < 0) top = got;
      if (got.state === t.state && (got.look || !look)) break;
    }
    return top;
  };
  if (!every || !yards) return best(yards ?? [null]);
  return yards.reduce<LiftTry | null>((m, y) => ((t) => (t && (!m || better(t, m) > 0) ? t : m))(best([y])), null);
}
