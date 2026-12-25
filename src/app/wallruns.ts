/**
 * 도면에서 이어진 같은 종류의 벽을 한 무리로 묶는다(83차 wallmarks.ts에서 옮김, 순수 — DOM 없음): 벽 번호는 무리마다 하나다.
 *
 * - 같은 종류의 벽이 도면에서 2 cm 안으로 닿으면 한 무리이고, 문이나 창으로 끊긴 한 벽도 한 무리다. 다른 종류의 벽을 사이에 둔 것은 따로다
 * - 문이나 창을 사이에 두고 따로 그린 벽(84차): 두 벽의 끝이 같은 줄에서 마주 보고(walllegs.ts facing) 그 사이를 문 · 창 · 같은 종류의 벽이 채우면 한 무리다. 문 너머가 다른 방이어도 같다.
 *   절단 높이에 걸리지 않는 인방과 창턱 밑의 벽도 채운 것이다. 결정(2026-12-25): 사이가 그냥 비었거나 다른 종류의 벽이나 기둥이 있으면 따로다 — 한 벽이라고 말해 주는 것이 도면에 없다
 * - 일의 양: 벽의 면마다 가까운 벽의 면의 수, 벽의 끝마다 다음 벽 끝까지 놓인 문과 벽의 변의 수
 */
import type { ExpressId } from '../contracts';
import { inLoop } from './beyond';
import type { Paced, PlanCut } from './plancut';
import { boxOf, meets, Shelf, type Box } from './shelf';
import { intoFrame, type Frame } from './turnedcut';
import { edgesOf, type Edge } from './walldims';
import { cross, facing, SLIT } from './walllegs';
import type { WallKind, WallSurvey } from './walltypes';

/** 벽 종류표의 것과, 요소가 문이나 창(그 부품까지)이면 그 문이나 창 */
export type WallMarkSource = Pick<WallSurvey, 'of' | 'gone'> & { gate?: (id: ExpressId) => ExpressId | undefined };
type P2 = [number, number];
type Line = readonly [number, number, number, number];
/** 이어졌다고 보는 틈과, 벽 끝과 문 사이 · 문과 문 사이에 남아도 되는 틈(m) */
const TOUCH = 0.02;
const SHIM = 0.1;

/** 점과 선분 사이 */
function away([x, y]: P2, a: number, b: number, c: number, d: number): number {
  const [ux, uy] = [c - a, d - b];
  const t = Math.max(0, Math.min(1, ((x - a) * ux + (y - b) * uy) / (ux * ux + uy * uy || 1)));
  return Math.hypot(x - a - ux * t, y - b - uy * t);
}
export const points = (p: readonly number[]): P2[] => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2]!, p[i * 2 + 1]!]);
/** 꺾은선의 변들 */
const sides = (p: readonly number[], closed = true): Line[] => Array.from({ length: Math.max(0, p.length / 2 - (closed ? 0 : 1)) }, (_, i): Line => [p[i * 2]!, p[i * 2 + 1]!, p[(i * 2 + 2) % p.length]!, p[(i * 2 + 3) % p.length]!]);
/** 두 고리가 닿거나 겹치는지 */
function touching(p: readonly number[], q: readonly number[]): boolean {
  const near = (from: readonly number[], to: readonly number[]): boolean => points(from).some((v) => inLoop(to, ...v) || sides(to).some((s) => away(v, ...s) <= TOUCH));
  return near(p, q) || near(q, p) || sides(p).some((a) => sides(q).some((b) => meets([...a], [...b])));
}

/** 벽의 끝 하나 */
interface End {
  e: Edge;
  kind: WallKind;
}
/** 벽 끝의 앞에 놓인 것: 문과 창(kind가 null), 벽, 기둥과 종류를 모르는 벽(kind가 없다). links면 이것이 두 벽을 이어 준다(문 · 창과, 절단 높이에 걸리지 않는 벽) */
interface Stop {
  kind: WallKind | null | undefined;
  links: boolean;
  lines: readonly Line[];
}
/** 벽 끝 e의 앞으로 뻗은 띠(끝의 두 귀를 pad만큼 넓힌 것)에 든 선들이 e에서 떨어진 가장 가까운 거리와 가장 먼 거리. 없으면 [∞, −∞] */
function reachOf({ p, q, n, len }: Edge, lines: readonly Line[], pad: number): P2 {
  const seat = (x: number, y: number): P2 => [((x - p[0]) * (q[0] - p[0]) + (y - p[1]) * (q[1] - p[1])) / len, (x - p[0]) * n[0] + (y - p[1]) * n[1]];
  const out: P2 = [Infinity, -Infinity];
  for (const [a, b, c, d] of lines) {
    const [[s, v], [t, w]] = [seat(a, b), seat(c, d)];
    const [lo, hi] = [-pad, len + pad];
    if ((s < lo && t < lo) || (s > hi && t > hi)) continue;
    for (const x of [s, t]) {
      const at = Math.max(lo, Math.min(hi, x));
      const z = x === at ? (x === s ? v : w) : v + ((w - v) * (at - s)) / (t - s);
      [out[0], out[1]] = [Math.min(out[0], z), Math.max(out[1], z)];
    }
  }
  return out;
}
/** 문이나 창 너머로 같은 줄에 이어지는 벽 끝들의 짝 */
function* across(ends: readonly End[], stops: readonly Stop[]): Paced<[Edge, Edge][]> {
  const [caps, shelf] = [new Shelf<End>(), new Shelf<Stop>()];
  for (const x of ends) caps.add(boxOf([...x.e.p, ...x.e.q]), x);
  for (const s of stops) if (s.lines.length) shelf.add(boxOf(s.lines.flat()), s);
  const out: [Edge, Edge][] = [];
  for (const { e, kind } of ends) {
    yield;
    /** 끝의 앞 from에서 to까지를 덮는 상자 */
    const band = (from: number, to: number): Box => {
      const [a, b, c, d] = boxOf([from, to].flatMap((z) => [e.p, e.q].flatMap((v) => [v[0] + e.n[0] * z, v[1] + e.n[1] * z])));
      return [a - SHIM, b - SHIM, c + SHIM, d + SHIM];
    };
    let [reach, linked] = [0, false];
    for (;;) {
      // 채워진 데까지에서 마주 보는 가장 가까운 끝
      let [far, to]: [number, Edge | null] = [reach + SHIM, null];
      caps.some(band(0, reach), (x) => {
        const d = x.kind === kind && x.e !== e ? facing(e, x.e) : Infinity;
        if (d <= far) [far, to] = [d, x.e];
        return false;
      });
      if (to) {
        const shut = shelf.some(band(0, far), (s) => s.kind !== null && s.kind !== kind && ((r) => r[0] < far - SLIT && r[1] > SLIT)(reachOf(e, s.lines, -SLIT)));
        if (linked && !shut) out.push([e, to]);
        break;
      }
      let next = reach;
      shelf.some(band(reach, reach), (s) => {
        if (s.kind !== null && s.kind !== kind) return false;
        const [lo, hi] = reachOf(e, s.lines, s.kind ? -SLIT : SHIM);
        if (lo <= reach + SHIM && hi > reach + 1e-6) {
          next = Math.max(next, hi);
          linked ||= s.links;
        }
        return false;
      });
      if (next === reach) break;
      reach = next;
    }
  }
  return out;
}

/** 잘린 벽 하나: 고리들(바깥 것만, 도면의 m)과 무리의 번호 */
export interface RunWall {
  id: ExpressId;
  kind: WallKind | undefined;
  loops: number[][];
  run: number;
}
/** 도면에 잘린 벽들을 무리로 묶는다. metre는 도면 좌표를 m로, F는 돌린 도면의 틀, own은 이 층에 그리는 요소인지. joined는 문이나 창 너머까지 묶은 무리들의 번호 */
export function* wallRuns(plan: PlanCut, metre: (p: readonly number[]) => number[], F: Frame | undefined, { of, gone, gate }: WallMarkSource, own: (id: ExpressId) => boolean): Paced<{ walls: RunWall[]; joined: ReadonlySet<number> }> {
  const solids = (plan.fills ?? []).filter((e) => /^Ifc(Wall|Column)/.test(e.layer) && !gone.has(e.id)).map((e) => ({ id: e.id, wall: e.layer.startsWith('IfcWall'), kind: of.get(e.id), regions: e.regions.map((r) => r.map(metre)) }));
  const walls = solids.filter((s) => s.wall);
  const up = walls.map((_, i) => i);
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]!]!;
    return i;
  };
  const shelf = new Shelf<{ i: number; loop: number[] }>();
  for (const [i, w] of walls.entries()) {
    if (i % 32 === 31) yield;
    if (!w.kind) continue;
    for (const [loop] of w.regions) {
      const [a, b, c, d] = boxOf(loop!);
      shelf.some([a - TOUCH, b - TOUCH, c + TOUCH, d + TOUCH], (o) => {
        if (walls[o.i]!.kind === w.kind && root(o.i) !== root(i) && touching(loop!, o.loop)) up[root(o.i)] = root(i);
        return false;
      });
      shelf.add([a, b, c, d], { i, loop: loop! });
    }
  }
  // 문이나 창을 사이에 두고 따로 그린 것
  const doors = new Map<ExpressId, Line[]>();
  for (const e of gate ? [...plan.elements, ...(plan.beyond ?? [])] : []) {
    const id = gate!(e.id);
    if (id === undefined) continue;
    const list = doors.get(id) ?? [];
    doors.set(id, list);
    for (const l of e.lines) list.push(...sides(metre(l.points), l.closed));
  }
  yield;
  const at = new Map<Edge, number>();
  const ends = walls.flatMap(({ id, kind, regions }, i): End[] => {
    if (!kind) return [];
    const list = edgesOf(regions, id, 0, true).filter((e) => (kind.thick ? Math.abs(e.len - kind.thick) <= TOUCH : e.cap) && cross(e.beside[0]!.n, e.n) > 0.7 && cross(e.n, e.beside[1]!.n) > 0.7);
    for (const e of list) at.set(e, i);
    return list.map((e) => ({ e, kind }));
  });
  const joined = new Set<number>();
  if (doors.size || walls.length < of.size) {
    const cut = new Set(walls.map((w) => w.id));
    const high = [...of].flatMap(([id, kind]): Stop[] => {
      if (cut.has(id) || !own(id)) return [];
      const { solids: list = [], at: [x, y, z] } = kind.items.find((w) => w.id === id)!.shape;
      const flat = (P: Float64Array, o: number): P2 => ((p) => (F ? intoFrame(F, p) : p).slice(0, 2) as P2)([P[o]! + x, P[o + 1]! + y, P[o + 2]! + z]);
      return [{ kind, links: true, lines: list.flatMap((P) => Array.from({ length: P.length / 9 }, (_, i) => sides([0, 3, 6].flatMap((o) => flat(P, i * 9 + o)))).flat()) }];
    });
    const stops: Stop[] = [...[...doors.values()].map((lines) => ({ kind: null, links: true, lines })), ...high, ...solids.map(({ kind, regions }) => ({ kind, links: false, lines: regions.flatMap((r) => r.flatMap((l) => sides(l))) }))];
    const pairs = yield* across(ends, stops);
    const met: number[] = [];
    for (const pair of pairs) {
      const [a, b] = pair.map((e) => root(at.get(e)!)) as [number, number];
      if (a === b) continue;
      up[a] = b;
      met.push(b);
    }
    for (const i of met) joined.add(root(i));
  }
  return { walls: walls.map(({ id, kind, regions }, i) => ({ id, kind, loops: regions.map((r) => r[0]!), run: root(i) })), joined };
}
