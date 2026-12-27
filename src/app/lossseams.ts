/**
 * 열이 새는 이음을 닿은 방에 나누는 셈(114차 — 방마다의 열손실, 순수 — DOM 없음): 벽면에 드러난 바닥판의 옆면 · 밖으로 이어진 바닥판 · 기둥 · 보. 이음의 자리는 thermgauge.ts, 방의 면은 lossgauge.ts, W는 lossjobs.ts.
 *
 * - 누운 이음(바닥판 · 발코니 · 보)은 벽을 따라 자리마다 그 위의 방과 아래의 방에 반씩 나눈다. 위나 아래에 건물이 없으면(땅에 닿은 바닥, 맨 위의 지붕판) 온통 다른 쪽의 것이다. 방의 벽면이 이음의 위아래를 다 지나면(벽 가운데의 인방보, 두 층 높이의 방) 그 방의 것이다
 *   바닥판 밑에 놓인 보는 아래 방의 것이다. 바닥판이 보의 옆에 닿으면 두 방에 반씩이다(thermgauge.ts가 위아래가 막혔는지를 준다)
 * - 선 이음(기둥)은 높이마다 그 뒤에 닿은 방들에 똑같이 나눈다. 귀의 기둥은 드러난 두 면의 방을 함께 본다
 * - 칸막이의 끝과 바깥벽의 귀처럼 방의 면이 닿지 않는 좁은 띠(0.65 m까지)는 가까운 방의 것이다. 더 넓으면 방으로 적히지 않은 데라 나누지 않는다
 * - 결정(2026-12-27): 반씩 나누는 것은 스스로 정했다. 방마다의 셈에서 층 사이 이음을 두 방에 어떻게 나누라는 규격의 글은 찾지 못했다
 * - 일의 양: 이음의 조각마다 곁의 방의 면의 수
 */
import type { SeamSpot } from './thermgauge';

type P2 = readonly [number, number];
/** 방의 선 면 하나: 밖을 보는 쪽과 그 자리(위에서 본), 높이, 벽을 따라 덮은 두 끝의 자리들(위에서 본 점) */
export interface SeamSide {
  room: number;
  n: P2;
  at: number;
  z: P2;
  runs: readonly (readonly [P2, P2])[];
}
export interface SeamIn {
  seam: string;
  spots?: readonly SeamSpot[] | undefined;
}
export type Shares = Map<number, number>;

const SKIN = 1.5;
const SUNK = 0.3;
const STOREY = 1.5;
const LEAN = Math.cos((10 * Math.PI) / 180);
const NARROW = 0.65;
/** 이음의 위아래를 다 지난다고 보는 남은 높이 */
const PAST = 0.1;

interface Seen {
  room: number;
  /** 벽을 따라 덮은 구간과, 이음의 면까지의 거리 */
  u: P2;
  d: number;
  z: P2;
}
const spread = (l: readonly number[]): P2 => [l.reduce((m, v) => Math.min(m, v), Infinity), l.reduce((m, v) => Math.max(m, v), -Infinity)];

/** 이음의 면 뒤에 있는 방의 면들 */
function behind(spot: SeamSpot, sides: readonly SeamSide[]): Seen[] {
  const { n, at, u } = spot;
  const mid = (u[0] + u[1]) / 2;
  const [x, y] = [n[0] * at - n[1] * mid, n[1] * at + n[0] * mid];
  return sides.flatMap((s): Seen[] => {
    if (s.n[0] * n[0] + s.n[1] * n[1] < LEAN) return [];
    const d = x * s.n[0] + y * s.n[1] - s.at;
    if (d < 0 - SUNK || d > SKIN) return [];
    return s.runs.map((r) => ({ room: s.room, d, z: s.z, u: spread(r.map((p) => p[1] * n[0] - p[0] * n[1])) }));
  });
}
const apart = ([a, b]: P2, [c, d]: P2): number => Math.max(0, a - d, c - b);
/** 가장 작은 것들. 앞의 셈에서 갈린 것이 같으면 뒤의 셈으로 */
function least<T>(list: readonly T[], ...by: ((x: T) => number)[]): T | undefined {
  return [...list].sort((a, b) => by.reduce((r, f) => r || ((v) => (Math.abs(v) < 1e-3 ? 0 : v))(f(a) - f(b)), 0))[0];
}

/** 가까운 방이 바뀔 수 있는 자리: 방의 면의 끝과, 가까운 두 끝마다의 가운데(칸막이나 바닥판의 두께는 반씩) */
function cutsAt(all: readonly number[], reach: number, out: Set<number>): void {
  const ends = [...new Set(all)].sort((a, b) => a - b);
  ends.forEach((v, i) => {
    out.add(v);
    for (let k = i + 1; k < ends.length && ends[k]! - v <= reach; k++) out.add((v + ends[k]!) / 2);
  });
}

/** 누운 이음: 벽을 따라 나눈 토막마다 위와 아래의 방. line은 같은 벽면의 같은 높이에 놓인 모든 이음의 조각: 위층이 끝나 층이 갈린 데에서도 아래의 건물은 이어진다 */
function along(spots: readonly SeamSpot[], line: readonly SeamSpot[], sides: readonly SeamSide[], out: Shares): void {
  const seen = spots.map((s) => ({ s, list: behind(s, sides) }));
  const cuts = new Set<number>();
  for (const { s, list } of seen) {
    for (const v of s.u) cuts.add(v);
    cutsAt(list.flatMap((x) => x.u), NARROW, cuts);
  }
  const at = [...cuts].sort((a, b) => a - b);
  /** 위나 아래로 건물이 이어지는 구간들(맞닿은 조각은 잇는다) */
  const reach = (way: 'up' | 'down'): [number, number][] => {
    const all: [number, number][] = [];
    for (const { u } of line.filter((s) => s[way]).sort((p, q) => p.u[0] - q.u[0])) ((last) => (last && u[0] <= last[1] + 1e-3 ? (last[1] = Math.max(last[1], u[1])) : all.push([u[0], u[1]])))(all.at(-1));
    return all;
  };
  const reaches = { up: reach('up'), down: reach('down') };
  for (let i = 1; i < at.length; i++) {
    const [a, b] = [at[i - 1]!, at[i]!];
    const mid = (a + b) / 2;
    const here = seen.filter(({ s }) => s.u[0] < mid && s.u[1] > mid);
    if (b - a < 1e-9 || !here.length) continue;
    const [low, high] = spread(here.flatMap(({ s }) => [...s.z]));
    const gap = (x: Seen): number => apart(x.u, [mid, mid]);
    /** 그 자리에 닿은 면들. 없으면 좁은 띠의 두 끝에 있는 것 */
    const near = (way: 'up' | 'down', test: (x: Seen) => boolean): Seen[] => {
      const all = here.flatMap(({ list }) => list).filter(test);
      const on = all.filter((x) => gap(x) < 1e-6);
      if (on.length) return on;
      const [left, right] = [least(all.filter((x) => x.u[1] < mid), gap), least(all.filter((x) => x.u[0] > mid), gap)];
      const [start, end] = reaches[way].find(([p, q]) => p <= mid && q >= mid)!;
      // 한쪽에만 있으면 그 건물의 끝까지, 두 쪽에 있으면 서로까지가 띠다. 띠가 넓으면 방으로 적히지 않은 데다
      const wide = (right ? right.u[0] : end) - (left ? left.u[1] : start);
      return wide > NARROW ? [] : [left, right].flatMap((x) => (x ? [x] : []));
    };
    const past = (x: Seen): boolean => x.z[0] < low - PAST && x.z[1] > high + PAST;
    const centre = (low + high) / 2;
    const above = (x: Seen): boolean => (x.z[0] + x.z[1]) / 2 > centre;
    const rooms = ([['up', (x: Seen): boolean => above(x) && Math.abs(x.z[0] - high) < STOREY, 0, high], ['down', (x: Seen): boolean => !above(x) && Math.abs(x.z[1] - low) < STOREY, 1, low]] as const)
      .filter(([way]) => here.some(({ s }) => s[way]))
      .map(([way, test, k, z]) => least(near(way, (x) => past(x) || test(x)), gap, (x) => (past(x) ? 0 : Math.abs(x.z[k] - z)), (x) => x.d));
    for (const x of rooms) if (x) out.set(x.room, (out.get(x.room) ?? 0) + (b - a) / rooms.length);
  }
}

/** 선 이음: 높이로 나눈 토막마다 뒤에 닿은 방들 */
function upright(spots: readonly SeamSpot[], sides: readonly SeamSide[], out: Shares): void {
  const [low, high] = spread(spots.flatMap((s) => [...s.z]));
  const seen = spots.map((s) => {
    // 기둥이 선 높이에 있는 방만: 위층이나 아래층의 방은 그 층의 기둥이 갖는다
    const all = behind(s, sides).filter((x) => Math.min(x.z[1], high) - Math.max(x.z[0], low) > 0.01);
    const on = all.filter((x) => Math.min(x.u[1], s.u[1]) - Math.max(x.u[0], s.u[0]) > 0.01);
    if (on.length) return { s, list: on };
    // 칸막이나 귀에 온통 묻힌 기둥: 양옆의 가까운 방. 기둥을 뺀 띠가 넓으면 방으로 적히지 않은 데에 선 것이다
    const gap = (x: Seen): number => apart(x.u, s.u);
    const [left, right] = [all.filter((x) => x.u[1] <= s.u[0] + 0.01), all.filter((x) => x.u[0] >= s.u[1] - 0.01)].map((l) => l.reduce((m, x) => Math.min(m, gap(x)), Infinity)) as [number, number];
    const corner = spots.some((o) => o.n[0] * s.n[0] + o.n[1] * s.n[1] < 0.5);
    const first = Math.min(left, right);
    return { s, list: (corner ? first : left + right) > NARROW ? [] : all.filter((x) => gap(x) < first + 0.05) };
  });
  const cuts = new Set<number>();
  for (const { s, list } of seen) {
    for (const v of s.z) cuts.add(v);
    cutsAt(list.flatMap((x) => x.z), STOREY, cuts);
  }
  const at = [...cuts].sort((a, b) => a - b);
  for (let i = 1; i < at.length; i++) {
    const [a, b] = [at[i - 1]!, at[i]!];
    const mid = (a + b) / 2;
    const here = seen.filter(({ s }) => s.z[0] < mid && s.z[1] > mid);
    if (b - a < 1e-9 || !here.length) continue;
    const rooms = new Set(here.flatMap(({ s, list }) => {
      const gap = (x: Seen): number => apart(x.z, [mid, mid]);
      // 위아래로 놓인 방 가운데 가까운 것. 옆으로 나란한 방은 천장이 낮아도 제 자리에 닿은 것이다
      const own = list.filter((x) => gap(x) < STOREY && list.every((o) => gap(o) > gap(x) - 1e-6 || Math.min(o.u[1], x.u[1], s.u[1]) - Math.max(o.u[0], x.u[0], s.u[0]) < 0.01)).sort((p, q) => p.d - q.d);
      // 앞의 방에 온통 가린 뒤의 방은 닿은 것이 아니다
      return own.filter((x, k) => {
        const [lo, hi] = [Math.max(x.u[0], s.u[0]), Math.min(x.u[1], s.u[1])];
        return hi <= lo || own.slice(0, k).every((o) => o.room === x.room || o.d > x.d - 0.05 || o.u[0] > lo + 0.01 || o.u[1] < hi - 0.01);
      }).map((x) => x.room);
    }));
    for (const r of rooms) out.set(r, (out.get(r) ?? 0) + (b - a) / rooms.size);
  }
}

/** 이음마다 방의 차례와 그 몫의 길이(m) */
export function seamShares(seams: readonly SeamIn[], sides: readonly SeamSide[]): Shares[] {
  const lying = seams.flatMap(({ seam, spots }) => (seam !== 'column' && spots?.length ? [spots] : []));
  const same = (a: SeamSpot, b: SeamSpot): boolean => Math.abs(a.at - b.at) < 5e-3 && a.n[0] * b.n[0] + a.n[1] * b.n[1] > 0.9999 && a.z[0] < b.z[1] && b.z[0] < a.z[1];
  return seams.map(({ seam, spots }) => {
    const out: Shares = new Map();
    if (!spots?.length) return out;
    if (seam === 'column') upright(spots, sides, out);
    else along(spots, lying.flatMap((l) => (same(l[0]!, spots[0]!) ? l : [])), sides, out);
    return out;
  });
}
