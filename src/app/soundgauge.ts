/**
 * 두 방 사이의 뚫린 틈을 형상에서 재는 셈(118차 — 방과 방 사이의 소리, 순수 — DOM 없음). 면과 넓이는 lossgauge.ts, 벽의 끝의 좁은 틈과 두 겹 벽의 속은 firegauge.ts가 찾은 것이고, 여기서는 두 방의 천장보다 높은 데를 본다. 좌표는 장면의 m.
 *
 * - 방 요소는 대개 반자까지만 있어, 방의 면만 보면 천장 속에서 두 방이 이어진 것이 보이지 않는다. 두 방 사이의 벽을 따라가며, 낮은 쪽 방의 천장부터 두 쪽의 위에 처음 놓인 바닥판이나 지붕의 밑까지를 높이마다 가로로 지나 본다:
 *   아무 부재도 없는 높이가 트인 데다. 위에 닿아 있으면 벽이 위에 닿지 않는 것이고, 아니면 천장 속의 벽에 난 구멍이다
 * - 자리는 곁의 부재의 꼭짓점마다 나눈다. 그 사이에서 벽의 위와 판의 밑은 곧은 선이라, 셋을 재어 고른 것이 온 넓이다(기운 지붕 밑의 세모도). 셋이 한 줄에 놓이지 않으면 더 나눈다
 * - 반자는 막는 것으로 보지 않는다. 위에 판이 없으면 닫혔는지 모르는 것이다
 * - 결정(2026-12-28): 5 mm까지의 사이는 닿은 것으로 본다. 위의 판은 8 m까지 찾는다. 스스로 정했다
 * - 일의 양: 벽의 토막마다 그 곁의 부재의 꼭짓점의 수 × 높이의 갈래 × 그 곁의 부재의 삼각형의 수
 */
import type { LossPlace, V3 } from './lossgauge';
import type { Paced } from './plancut';
import { Rays, type ThermBody } from './thermgauge';

type P2 = [number, number];
/** 두 방 사이의 벽의 토막: i의 방의 면에서 j 쪽을 본다 */
export interface Strip {
  from: P2;
  to: P2;
  n: P2;
  deep: number;
}
/** 천장보다 높은 데의 틈 하나 */
export interface Above {
  /** 위의 판까지 트였는지 */
  top: boolean;
  line: [P2, P2];
  z: [number, number];
  /** 가장 높은 틈의 높이와 넓이 */
  high: number;
  area: number;
}
export interface AboveFound {
  gaps: Above[];
  /** 위에 판이 없어 모르는 길이(m) */
  blind: number;
  /** 천장 속이 있는 길이(m) */
  hollow: number;
  /** 본 가장 높은 데 */
  roof: number;
}

const TOUCH = 5e-3;
const FAR = 8;
const BY = 0.05;
const go = (o: Readonly<P2>, u: Readonly<P2>, s: number, n: Readonly<P2> = u, t = 0): P2 => [o[0] + u[0] * s + n[0] * t, o[1] + u[1] * s + n[1] * t];

/** 벽면의 토막들을 한 줄에 놓인 것끼리 잇는다 */
export function stripsOf(places: readonly LossPlace[]): Strip[] {
  const lines: { n: P2; at: number; deep: number; list: P2[] }[] = [];
  for (const { n: m, runs, deep } of places) {
    const l = Math.hypot(m[0], m[1]) || 1;
    const n: P2 = [m[0] / l, m[1] / l];
    for (const [a, b] of runs) {
      const at = a[0] * n[0] + a[1] * n[1];
      const s = [a, b].map((p) => p[1] * n[0] - p[0] * n[1]).sort((x, y) => x - y) as P2;
      if (s[1] - s[0] < 1e-3) continue;
      const own = lines.find((x) => x.n[0] * n[0] + x.n[1] * n[1] > 0.9999 && Math.abs(x.at - at) < 5e-3);
      if (own) (own.list.push(s), (own.deep = Math.max(own.deep, deep)));
      else lines.push({ n, at, deep, list: [s] });
    }
  }
  return lines.flatMap(({ n, at, deep, list }) => list.sort((a, b) => a[0] - b[0]).reduce<P2[]>((l, [a, b]) => ((last) => (last && a <= last[1] + 5e-3 ? ((last[1] = Math.max(last[1], b)), l) : [...l, [a, b]]))(l.at(-1)), []).map(([a, b]): Strip => ({ from: [n[0] * at - n[1] * a, n[1] * at + n[0] * a], to: [n[0] * at - n[1] * b, n[1] * at + n[0] * b], n, deep })));
}

/** 천장보다 높은 데. top은 방의 천장의 높이(방의 차례 0 · 1과 자리에서), bodies는 곁의 부재들 */
export function* gaugeAbove(strips: readonly Strip[], bodies: readonly ThermBody[], top: (side: 0 | 1, p: Readonly<P2>) => number): Paced<AboveFound> {
  const walls = bodies.filter((b) => b.kind !== 'none' && !b.ceiling);
  const rays = new Rays(walls);
  const found: AboveFound = { gaps: [], blind: 0, hollow: 0, roof: -Infinity };
  const plate = (body: number): boolean => ((k) => k === 'slab' || k === 'roof')(walls[body]!.kind);
  /** 그 자리의 위에 처음 놓인 판의 밑. 없으면 null */
  const lidAt = (p: Readonly<P2>, z: number): number | null => {
    const hit = rays.through([p[0], p[1], z - 0.02], [0, 0, 1], FAR).find((x) => plate(x.body));
    return hit ? Math.max(z, z - 0.02 + hit.from) : null;
  };
  for (const { from, to, n, deep } of strips) {
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (long < 1e-3) continue;
    const u: P2 = [(to[0] - from[0]) / long, (to[1] - from[1]) / long];
    const near: number[] = [];
    const box = [[0, -BY], [long, -BY], [0, deep + BY], [long, deep + BY]].map(([s, t]) => go(from, u, s!, n, t!));
    const low = Math.min(top(0, go(from, u, long / 2)), top(1, go(from, u, long / 2)));
    const levels = new Set<number>();
    for (const s of rays.beside([Math.min(...box.map((p) => p[0])), Math.min(...box.map((p) => p[1])), low - 2], [Math.max(...box.map((p) => p[0])), Math.max(...box.map((p) => p[1])), low + FAR]))
      for (let o = 0; o < s.P.length; o += 3) {
        const [x, y] = [s.P[o]! - from[0], s.P[o + 1]! - from[1]];
        const [a, t] = [x * u[0] + y * u[1], x * n[0] + y * n[1]];
        if (a > 5e-3 && a < long - 5e-3 && t > -1 && t < deep + 1) near.push(a);
        levels.add(Math.round(s.P[o + 2]! * 1e5) / 1e5);
      }
    const stops = [0];
    for (const a of near.sort((p, q) => p - q)) if (a - stops.at(-1)! > 1e-3) stops.push(a);
    stops.push(long);
    const heights = [...levels].sort((p, q) => p - q);
    /** 한 자리에서 트인 높이들과 위의 판 */
    const column = (s: number): { roof: number; low: number; open: { z: P2; top: boolean }[] } | null => {
      const [a, b] = [go(from, u, s, n, -BY), go(from, u, s, n, deep + BY)];
      const [ta, tb] = [top(0, a), top(1, b)];
      const [ra, rb] = [lidAt(a, ta), lidAt(b, tb)];
      if (ra === null || rb === null) return null;
      const [zc, zs] = [Math.min(ta, tb), Math.min(ra, rb)];
      if (zs - zc <= TOUCH) return { roof: zs, low: zc, open: [] };
      // 이 자리에서 벽들의 위와 아래: 높이가 자리마다 달라지는 것(기운 벽머리)까지
      const cuts = [zc, zs, ...heights.filter((z) => z > zc && z < zs)];
      for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const x of rays.through([...go(from, u, s, n, deep * k), zc - 1], [0, 0, 1], zs - zc + 2)) for (const z of [zc - 1 + x.from, zc - 1 + x.to]) if (z > zc && z < zs) cuts.push(z);
      cuts.sort((p, q) => p - q);
      const open: { z: P2; top: boolean }[] = [];
      for (let i = 1; i < cuts.length; i++) {
        const [z0, z1] = [cuts[i - 1]!, cuts[i]!];
        if (z1 - z0 < 1e-5) continue;
        const way: V3 = [n[0], n[1], 0];
        if (rays.through([...a, (z0 + z1) / 2], way, deep + 2 * BY).some((x) => x.to - x.from > 1e-3)) continue;
        const last = open.at(-1);
        if (last && z0 - last.z[1] < 1e-4) last.z[1] = z1;
        else open.push({ z: [z0, z1], top: false });
      }
      for (const o of open) o.top = zs - o.z[1] < 1e-4;
      return { roof: zs, low: zc, open: open.filter((o) => o.z[1] - o.z[0] > TOUCH) };
    };
    type Column = NonNullable<ReturnType<typeof column>>;
    const live: { gap: Above; end: number }[] = [];
    const lay = (a: number, b: number, l: readonly Column[]): void => {
      found.hollow += l.some((c) => c.roof - c.low > TOUCH) ? b - a : 0;
      for (const c of l) found.roof = Math.max(found.roof, c.roof);
      // 가운데 자리의 트인 데마다 양옆의 짝을 찾아 고른다
      const mid = l.reduce((m, c) => (c.open.length > m.open.length ? c : m));
      for (const o of mid.open) {
        const same = l.map((c) => c.open.find((x) => x.top === o.top && x.z[0] < o.z[1] && x.z[1] > o.z[0]));
        const highs = same.map((x) => (x ? x.z[1] - x.z[0] : 0));
        const z: P2 = [Math.min(...same.flatMap((x) => (x ? [x.z[0]] : []))), Math.max(...same.flatMap((x) => (x ? [x.z[1]] : [])))];
        const area = (highs.reduce((m, v) => m + v, 0) / highs.length) * (b - a);
        const was = live.find((x) => Math.abs(x.end - a) < 1e-6 && x.gap.top === o.top && x.gap.z[0] < z[1] && x.gap.z[1] > z[0]);
        if (was) {
          was.end = b;
          was.gap.line[1] = go(from, u, b, n, deep / 2);
          was.gap.z = [Math.min(was.gap.z[0], z[0]), Math.max(was.gap.z[1], z[1])];
          was.gap.high = Math.max(was.gap.high, ...highs);
          was.gap.area += area;
        } else {
          const gap: Above = { top: o.top, line: [go(from, u, a, n, deep / 2), go(from, u, b, n, deep / 2)], z, high: Math.max(...highs), area };
          live.push({ gap, end: b });
          found.gaps.push(gap);
        }
      }
    };
    /** 한 구간: 셋이 한 줄에 놓이지 않으면 반으로 */
    const span = function* (a: number, b: number, more: number): Paced<void> {
      yield;
      const l = [1 / 6, 1 / 2, 5 / 6].map((k) => column(a + (b - a) * k));
      if (l.some((c) => !c)) {
        if (more > 0 && l.some((c) => c)) return yield* halves(a, b, more);
        found.blind += b - a;
        return;
      }
      const all = (l as Column[]).map((c) => c.open.reduce((m, o) => m + o.z[1] - o.z[0], 0)) as [number, number, number];
      const kinds = new Set((l as Column[]).map((c) => c.open.map((o) => o.top).join()));
      if (more > 0 && b - a > 0.01 && (kinds.size > 1 || Math.abs((all[0] + all[2]) / 2 - all[1]) > 1e-3)) return yield* halves(a, b, more);
      lay(a, b, l as Column[]);
    };
    const halves = function* (a: number, b: number, more: number): Paced<void> {
      yield* span(a, (a + b) / 2, more - 1);
      yield* span((a + b) / 2, b, more - 1);
    };
    for (let i = 1; i < stops.length; i++) if (stops[i]! - stops[i - 1]! > 1e-4) yield* span(stops[i - 1]!, stops[i]!, 6);
  }
  return found;
}
