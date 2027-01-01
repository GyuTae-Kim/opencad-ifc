/**
 * 나란한 관을 한 달대에 묶는 셈(127차, 순수 — DOM 없음): 사용자가 한 줄에 적은 말이 든 줄들 가운데 넣은 거리와 높이 차 안에서 나란한 것들을 한 묶음으로 만든다. 자리를 놓는 것은 hangjobs.ts, 넣은 값은 hangbook.ts.
 *
 * - 무엇을 묶을지는 앱이 정하지 않는다: 적은 말이 든 줄만 본다. 그 가운데 옆면의 사이가 넣은 거리 안이고 밑면의 높이 차가 넣은 만큼 안인 것끼리다. 적은 것을 묶지 못했으면 까닭을 준다
 * - 모두 함께 지나는 데에서만 묶는다. 그 앞뒤로 더 가는 관에는 저마다 행거를 단다
 * - 달대는 묶음의 두 바깥에 하나씩이고, 가로대는 가장 낮은 밑면에 댄다. 밑면이 더 높은 관은 그만큼 받쳐야 한다
 * - 가로대의 밑 40 mm 안에 다른 것이 지나면 거기에는 달 수 없다
 * - 결정(2027-01-01): 40 mm, 함께 지나는 데가 0.5 m는 되어야 묶는 것은 스스로 정했다
 * - 일의 양: 적은 줄마다 거기 맞는 관의 줄의 짝
 */
import type { ExpressId } from '../contracts';
import { namedIn } from './checkbook';
import type { HangPart, Stretch } from './hanggauge';
import type { HangLine, HangRun } from './hangjobs';
import type { HangBody, V3 } from './hangtop';
import { boxOf } from './shelf';
import { insideAt, type Surround, type Thing } from './surround';

/** 묶음에 든 줄 하나: 묶음의 자리 t = x0 + c × 줄의 자리 */
export interface TieArm {
  line: number;
  x0: number;
  c: number;
}
export interface TieSeed {
  row: string;
  /** 왼쪽에서 오른쪽으로 */
  arms: TieArm[];
  /** 기준 줄을 따라 함께 지나는 데 */
  from: number;
  to: number;
  body: HangBody;
  /** 밑면의 높이가 가장 많이 다른 만큼 */
  step: number;
}
/** 맞는 줄이 둘이 안 됨 · 가까이 나란한 것이 없음 · 높이 차가 큼 · 함께 지나는 데가 짧음 · 이미 다른 묶음에 듦 */
export type TieWhy = 'few' | 'apart' | 'high' | 'short' | 'taken';
export interface TieMiss {
  row: string;
  why: TieWhy;
  lines: number[];
}
const STRAIGHT = 0.9998;
const LEAST = 0.5;
const BAR = 0.04;
const E = 1e-6;

export const toTie = ({ x0, c }: TieArm, t: number): number => x0 + c * t;
export const toLine = ({ x0, c }: TieArm, t: number): number => (t - x0) / c;
/** 두 자리 사이를 옮겨 차례로 */
export const moved = (f: (t: number) => number, l: readonly Stretch[]): Stretch[] => ((m) => (m.length > 1 && m[0]![0] > m.at(-1)![0] ? m.reverse() : m))(l.map(([a, b]): Stretch => ((p, q) => (p <= q ? [p, q] : [q, p]))(f(a), f(b))));
export const clip = (l: readonly Stretch[], a: number, b: number): Stretch[] => l.flatMap(([x, y]): Stretch[] => ((p, q) => (q >= p ? [[p, q]] : []))(Math.max(a, x), Math.min(b, y)));
export const both = (l: readonly Stretch[], m: readonly Stretch[]): Stretch[] => l.flatMap(([a, b]) => clip(m, a, b));

interface Axis {
  at: V3;
  /** 줄을 따라 1 m 갈 때의 옮김 */
  d: V3;
  flat: number;
}
function axisOf(runs: readonly HangRun[], { pieces, long }: HangLine): Axis {
  const [p, q] = [pieces[0]!, pieces.at(-1)!].map((x, i): Readonly<V3> => runs[x.run]!.ends[x.flip === !i ? 1 : 0]) as [V3, V3];
  const d = [0, 1, 2].map((k) => (q[k]! - p[k]!) / long) as V3;
  return { at: p, d, flat: Math.hypot(d[0], d[1]) };
}

/** 적은 줄마다 묶음을 짓는다. ready는 달 수 있는 줄 */
export function tiesOf(runs: readonly HangRun[], lines: readonly HangLine[], ready: (line: number) => boolean, { ties = [], beside, level }: { ties?: readonly string[]; beside?: number; level?: number }): { seeds: TieSeed[]; misses: TieMiss[] } {
  const seeds: TieSeed[] = [];
  const misses: TieMiss[] = [];
  const taken = new Set<number>();
  if (beside === undefined || level === undefined) return { seeds, misses };
  for (const row of ties) {
    const named = lines.flatMap((l, i) => (!l.steep && ready(i) && l.pieces.some((p) => namedIn(row, runs[p.run]!.words)) ? [i] : []));
    const own = named.filter((i) => !taken.has(i));
    if (own.length < 2) {
      misses.push({ row, why: named.length > own.length ? 'taken' : 'few', lines: named });
      continue;
    }
    const axes = new Map(own.map((i) => [i, axisOf(runs, lines[i]!)]));
    /** i를 기준으로 본 j: 나란하지 않으면 null */
    const armOf = (i: number, j: number): TieArm | null => {
      const [a, b] = [axes.get(i)!, axes.get(j)!];
      if (Math.abs(a.d[0] * b.d[0] + a.d[1] * b.d[1] + a.d[2] * b.d[2]) < STRAIGHT * Math.hypot(...a.d) * Math.hypot(...b.d)) return null;
      const way = [a.d[0] / a.flat, a.d[1] / a.flat] as const;
      return { line: j, x0: ((b.at[0] - a.at[0]) * way[0] + (b.at[1] - a.at[1]) * way[1]) / a.flat, c: (b.d[0] * way[0] + b.d[1] * way[1]) / a.flat };
    };
    /** i의 자리 t에서 j가 옆으로 떨어진 거리와 높이 차 */
    const off = (i: number, arm: TieArm, t: number): readonly [number, number] => {
      const [a, b, s] = [axes.get(i)!, axes.get(arm.line)!, toLine(arm, t)];
      const [x, y, z] = [0, 1, 2].map((k) => b.at[k]! + b.d[k]! * s - a.at[k]! - a.d[k]! * t) as V3;
      return [(y * a.d[0] - x * a.d[1]) / a.flat, z];
    };
    const spanOf = (arm: TieArm): Stretch => moved((t) => toTie(arm, t), [[0, lines[arm.line]!.long]])[0]!;
    /** 자리 from ~ to에서 줄의 겉: 옆으로 반폭, 위와 밑 */
    const skinOf = (arm: TieArm, from: number, to: number): readonly [number, number, number] => lines[arm.line]!.pieces.reduce<readonly [number, number, number]>((m, p) => ((s, b) => (s[1] < from + E || s[0] > to - E ? m : [Math.max(m[0], b.left, b.right), Math.max(m[1], b.up), Math.max(m[2], b.down)]))(moved((t) => toTie(arm, t), [[p.from, p.to]])[0]!, runs[p.run]!.body), [0, 0, 0]);
    const near = (i: number, j: number): boolean => {
      const arm = armOf(i, j);
      if (!arm) return false;
      const self: TieArm = { line: i, x0: 0, c: 1 };
      const [a, b] = ((s) => [Math.max(0, s[0]), Math.min(lines[i]!.long, s[1])] as const)(spanOf(arm));
      if (b - a < E) return false;
      const [p, q] = [skinOf(self, a, b), skinOf(arm, a, b)];
      return [a, b].every((t) => ((o) => Math.abs(o[0]) - p[0] - q[0] <= beside + 1e-4 && Math.abs(o[1] - q[2] + p[2]) <= level + 1e-4)(off(i, arm, t)));
    };
    const left = new Set(own);
    const lone: number[] = [];
    for (const first of own) {
      if (!left.delete(first)) continue;
      const group = [first];
      for (const i of group) for (const j of [...left]) if (near(i, j)) (left.delete(j), group.push(j));
      if (group.length < 2) {
        lone.push(first);
        continue;
      }
      // 가장 긴 줄을 기준으로
      const base = group.reduce((m, i) => (lines[i]!.long > lines[m]!.long + E ? i : m));
      const arms = group.map((j): TieArm => (j === base ? { line: j, x0: 0, c: 1 } : armOf(base, j)!)).filter(Boolean);
      const spans = arms.map(spanOf);
      const [from, to] = [spans.reduce((m, s) => Math.max(m, s[0]), -Infinity), spans.reduce((m, s) => Math.min(m, s[1]), Infinity)];
      if (arms.length < group.length || to - from < LEAST) {
        misses.push({ row, why: 'short', lines: group });
        continue;
      }
      let [l, r, up, down, high] = [Infinity, -Infinity, -Infinity, -Infinity, Infinity];
      const mid = new Map<TieArm, number>();
      for (const arm of arms) {
        const [half, over, under] = skinOf(arm, from, to);
        for (const t of [from, to]) {
          const [x, z] = off(base, arm, t);
          mid.set(arm, x);
          [l, r, up, down, high] = [Math.min(l, x - half), Math.max(r, x + half), Math.max(up, z + over), Math.max(down, under - z), Math.min(high, under - z)];
        }
      }
      if (down - high > level + 1e-4) {
        misses.push({ row, why: 'high', lines: group });
        continue;
      }
      const { at, d, flat } = axes.get(base)!;
      for (const i of group) taken.add(i);
      const size = Math.hypot(...d);
      seeds.push({
        row, from, to, step: down - high, arms: arms.sort((a, b) => mid.get(a)! - mid.get(b)!),
        body: { at: [0, 1, 2].map((k) => at[k]! + d[k]! * from) as V3, way: [d[0] / flat, d[1] / flat], long: (to - from) * size, flat: flat / size, rise: d[2] / size, left: 0 - l, right: r, up, down, one: false },
      });
    }
    if (lone.length) misses.push({ row, why: 'apart', lines: lone });
  }
  return { seeds, misses };
}

/** 자리마다 묶음의 간격: 든 줄의 간격 가운데 가장 좁은 것 */
export function tieParts({ arms, from, to }: TieSeed, partsOf: (line: number) => readonly HangPart[]): HangPart[] {
  const all = arms.flatMap((a) => partsOf(a.line).map((p) => ((s): HangPart => ({ from: s[0] - from, to: s[1] - from, gap: p.gap }))(moved((t) => toTie(a, t), [[p.from, p.to]])[0]!)));
  const long = to - from;
  const stops = [...new Set([0, long, ...all.flatMap((p) => [p.from, p.to])].filter((x) => x >= 0 && x <= long))].sort((a, b) => a - b);
  const out: HangPart[] = [];
  for (let i = 1; i < stops.length; i++) {
    const [a, b] = [stops[i - 1]!, stops[i]!];
    if (b - a < E) continue;
    const gap = all.reduce((m, p) => (p.from < b - E && p.to > a + E ? Math.min(m, p.gap) : m), Infinity);
    const last = out.at(-1);
    if (gap === Infinity) continue;
    if (last && a - last.to < 2 * E && last.gap === gap) last.to = b;
    else out.push({ from: a, to: b, gap });
  }
  return out;
}

/** 가로대가 놓일 자리(밑면의 밑 40 mm, 두 달대의 사이)를 지나는 것들: 묶음의 처음에서 잰 구간과 그것 */
export function barred(around: Surround, { at, way: [x, y], long, flat, rise, left, right, down }: HangBody, room: number, skip: (t: Thing) => boolean): { from: number; to: number; id: ExpressId }[] {
  const [l0, l1] = [0 - left - room, right + room];
  const [x0, y0, x1, y1] = boxOf([0, long * flat].flatMap((a) => [l0, l1].flatMap((l) => [at[0] + x * a - y * l, at[1] + y * a + x * l])));
  const [z0, z1] = [at[2] - down + Math.min(0, long * rise), at[2] - down + Math.max(0, long * rise)];
  const lean = rise / flat;
  return around.at([x0 - room, y0 - room, z0 - BAR, x1 + room, y1 + room, z1 - 1e-3]).filter((t) => !skip(t)).flatMap((t) => {
    // 높이는 기운 밑면에서 잰다
    const S = around.soup(t);
    const P = new Float64Array(S.length);
    for (let o = 0; o < S.length; o += 3) {
      const [dx, dy] = [S[o]! - at[0], S[o + 1]! - at[1]];
      const a = dx * x + dy * y;
      [P[o], P[o + 1], P[o + 2]] = [a, dy * x - dx * y, S[o + 2]! - at[2] + down - a * lean];
    }
    const met: [number, number][] = [];
    for (let o = 0; o + 8 < P.length; o += 9) {
      let ring = [0, 3, 6].map((k) => [P[o + k]!, P[o + k + 1]!, P[o + k + 2]!] as const);
      for (const [k, lim, s] of [[1, l0, 1], [1, l1, -1], [2, 0 - BAR, 1], [2, -1e-3, -1]] as const) {
        ring = ring.flatMap((p, i) => ((q, u, v) => [...(u >= 0 ? [p] : []), ...(u >= 0 !== v >= 0 ? [[0, 1, 2].map((c) => p[c]! + ((q[c]! - p[c]!) * u) / (u - v)) as unknown as readonly [number, number, number]] : [])])(ring[(i + 1) % ring.length]!, (p[k]! - lim) * s, (ring[(i + 1) % ring.length]![k]! - lim) * s));
        if (!ring.length) break;
      }
      if (ring.length) met.push([ring.reduce((m, p) => Math.min(m, p[0]), Infinity), ring.reduce((m, p) => Math.max(m, p[0]), -Infinity)]);
    }
    met.sort((p, q) => p[0] - q[0]);
    const inside = (a: number): boolean => [l0, (l0 + l1) / 2, l1].some((l) => insideAt(P, a, l, 0 - BAR / 2));
    const out: [number, number][] = [];
    // 자리 전체가 그 속이면 겉이 걸리지 않는다
    if (!met.length) return inside((long * flat) / 2) ? [{ from: 0, to: long, id: t.of }] : [];
    for (const [a, b] of met) {
      const last = out.at(-1);
      if (last && (a <= last[1] + E || inside((a + last[1]) / 2))) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    if (inside((Math.min(0, out[0]![0]) + out[0]![0]) / 2) && out[0]![0] > 0) out[0]![0] = 0;
    return out.map(([a, b]) => ({ from: (a - room) / flat, to: (b + room) / flat, id: t.of }));
  });
}
