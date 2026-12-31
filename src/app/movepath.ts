/**
 * 긴 몸이 나가는 길을 그릴 수 있게 꺼내는 셈(123차 — 설비를 꺼내 갈 길, 순수 — DOM 없음). 갈 수 있는지는 wheelturn.ts가 이미 정했고, 여기서는 그때 만든 자리들을 이어 몸의 가운데와 각의 차례로 적는다.
 *
 * - 자리(PathCell) 하나는 몸의 가운데가 그 속 어디에 있어도, 그 각의 사이 어느 각이어도 되는 데다. 그러니 겹친 자리에서 다음 자리로 건너가면, 그 사이는 모두 갈 수 있는 자리다
 * - 옮긴 거리(와 돌린 각의 몫)가 적은 차례로 퍼진다. 자리 속에서는 귀를 도는 가장 짧은 꺾은 선이다. 온 길의 가장 짧은 것이라고는 하지 않는다: 건너는 점은 앞의 점에서 가장 가까운 데로 정한다
 * - 끝으로 곧게 갈 수 있는 데는 곧게 편다: 두 자리 사이를 고르게 가며 도는 몸을 잘게 나눠, 조각마다 쓸고 간 볼록한 것에 벽이 들지 않고 문 자리에서 선 문짝에 닿지 않을 때만
 * - 일의 양: 가 본 자리 × 그 이웃의 수. 곧게 펴는 것은 꺾인 데의 수의 제곱 × 곁의 벽의 수
 */
import { hullOf } from './ductgauge';
import { Cover, type Loops, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { Near, type Box } from './shelf';
import { gap, Sight } from './walkmath';
import type { Area, TurnPose, TurnSheet } from './wheelturn';
import { overlap, sameTurn, swept } from './wheelturn';

type P2 = [number, number];
/** 가운데가 이어서 갈 수 있는 자리. from ~ to의 각에서 된다. 각이 없으면 어느 각이어도 된다(spins의 차례가 곧 cells의 차례다) */
export interface PathCell {
  sheet: number;
  area: Area;
  from?: number;
  to?: number;
  zone?: number;
  spins?: readonly number[];
  seams?: readonly number[];
}
export interface PathSite {
  cells: readonly PathCell[];
  /** 떠나는 자리들과 그 데 */
  from: readonly number[];
  areas: readonly { sheet: number; area: Area }[];
  pose?: { at: P2; turn?: number } | undefined;
  /** 판과 판의 이음: a 쪽의 줄과 b 쪽의 줄들 */
  links: readonly { a: number; b: number; from: P2; to: readonly P2[]; u: P2; long: number }[];
  /** 엘리베이터의 칸들과, 그 각으로 선 몸의 가운데가 들 수 있는 데 */
  rides: readonly { lift: number; sheet: number; ring: readonly P2[] }[];
  inside(ring: readonly P2[], turn: number): P2[];
  /** 길이 끝나는 자리들 */
  ends: readonly { start: number; cell: number; areas: readonly Area[]; turn?: number; late?: true }[];
  sheets: readonly TurnSheet[];
  /** 몸의 반 길이와 반 폭 */
  body: readonly [number, number];
}
const HALF = Math.PI;
/** 1 rad 도는 것을 몇 m 가는 것으로 보는지 */
const TURNING = 0.6;
/** 문의 바로 앞이 아니라 곁으로 비켜 끝나는 것을 몇 m 더 먼 것으로 보는지 */
const LATE = 20;
/** 벽에 닿아 가는 길에 봐주는 것 */
const TOUCH = 4e-4;

/** 점에서 도형들까지 가장 가까운 속의 점 */
function nearest(areas: readonly Area[], p: P2): P2 | null {
  if (areas.some((a) => a.print.cover.has(...p))) return p;
  let best: { far: number; at: P2; area: Area } | null = null;
  for (const area of areas) for (const l of area.loops) for (let i = 0; i < l.length; i += 2) {
    const [a, b]: [P2, P2] = [[l[i]!, l[i + 1]!], [l[(i + 2) % l.length]!, l[(i + 3) % l.length]!]];
    const d: P2 = [b[0] - a[0], b[1] - a[1]];
    const s = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1)));
    const at: P2 = [a[0] + d[0] * s, a[1] + d[1] * s];
    const far = gap(p, at);
    if (!best || far < best.far) best = { far, at, area };
  }
  if (!best) return null;
  const { at, area } = best;
  for (const r of [5e-3, 1e-3, 2e-4, 5e-5]) for (let k = 0; k < 16; k++) {
    const q: P2 = [at[0] + Math.cos((k * Math.PI) / 8 + 0.13) * r, at[1] + Math.sin((k * Math.PI) / 8 + 0.13) * r];
    if (area.print.cover.has(...q)) return q;
  }
  return area.at;
}
/** 도형들에 모두 든 점 가운데 p에 가장 가까운 것. 겹친 데의 가장자리는 어느 하나의 변이거나 변과 변이 만나는 데다. 같은 벽을 나눠 가진 도형끼리라 겹친 데를 도형으로 짓지 않고 점으로 찾는다 */
function inAll(list: readonly { loops: Loops; has(x: number, y: number): boolean }[], p: P2): P2 | null {
  const all = (x: number, y: number): boolean => list.every((r) => r.has(x, y));
  if (all(...p)) return p;
  const edges = list.map(({ loops }) => loops.flatMap((l) => Array.from({ length: l.length / 2 }, (_, i) => [l[i * 2]!, l[i * 2 + 1]!, l[(i * 2 + 2) % l.length]!, l[(i * 2 + 3) % l.length]!] as const)));
  const spots: { far: number; at: P2 }[] = [];
  const put = (x: number, y: number): void => void spots.push({ far: Math.hypot(x - p[0], y - p[1]), at: [x, y] });
  for (const [k, own] of edges.entries()) for (const [ax, ay, bx, by] of own) {
    const [dx, dy] = [bx - ax, by - ay];
    const s = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
    put(ax + dx * s, ay + dy * s);
    put(ax, ay);
    for (const more of edges.slice(k + 1)) for (const [cx, cy, ex, ey] of more) {
      if (Math.max(cx, ex) < Math.min(ax, bx) || Math.min(cx, ex) > Math.max(ax, bx) || Math.max(cy, ey) < Math.min(ay, by) || Math.min(cy, ey) > Math.max(ay, by)) continue;
      const cross = dx * (ey - cy) - dy * (ex - cx);
      if (Math.abs(cross) < 1e-15) continue;
      const t = ((cx - ax) * (ey - cy) - (cy - ay) * (ex - cx)) / cross;
      if (t >= 0 && t <= 1) put(ax + dx * t, ay + dy * t);
    }
  }
  spots.sort((a, b) => a.far - b.far);
  for (const r of [5e-3, 1e-3, 2e-4, 5e-5]) for (const { at } of spots) for (let k = 0; k < 16; k++) {
    const q: P2 = [at[0] + Math.cos((k * Math.PI) / 8 + 0.13) * r, at[1] + Math.sin((k * Math.PI) / 8 + 0.13) * r];
    if (all(...q)) return q;
  }
  return null;
}
const shape = ({ loops, print }: Area): { loops: Loops; has(x: number, y: number): boolean } => ({ loops, has: (x, y) => print.cover.has(x, y) });
/** 자리 속에서 p에서 q까지 귀를 도는 가장 짧은 꺾은 선(p는 빼고) */
function walked({ sight, turns }: { sight: Sight; turns: readonly P2[] }, p: P2, q: P2): P2[] {
  if (sight.sees(p, q)) return [q];
  const nodes = [...turns, q];
  const dist = nodes.map((n) => (sight.sees(p, n) ? gap(p, n) : Infinity));
  const from = nodes.map(() => -1);
  const done = nodes.map(() => false);
  for (;;) {
    let i = -1;
    for (let k = 0; k < nodes.length; k++) if (!done[k] && Number.isFinite(dist[k]!) && (i < 0 || dist[k]! + gap(nodes[k]!, q) < dist[i]! + gap(nodes[i]!, q))) i = k;
    // 셈의 끝자리로 보이지 않으면 곧게: 온 자리가 갈 수 있는 데라 크게 어긋나지 않고, 길을 적기 전에 다시 본다
    if (i < 0) return [q];
    if (i === nodes.length - 1) break;
    done[i] = true;
    for (let k = 0; k < nodes.length; k++) {
      const far = dist[i]! + gap(nodes[i]!, nodes[k]!);
      if (!done[k] && far < dist[k]! - 1e-9 && sight.sees(nodes[i]!, nodes[k]!)) [dist[k], from[k]] = [far, i];
    }
  }
  const out: P2[] = [];
  for (let k = nodes.length - 1; k >= 0; k = from[k]!) out.unshift(nodes[k]!);
  return out;
}
/** 두 볼록한 것(반시계)이 slack보다 깊이 겹치는지 */
export function clash(a: readonly P2[], b: readonly P2[], slack = 1e-4): boolean {
  const apart = (s: readonly P2[], o: readonly P2[]): boolean => s.some((p, i) => {
    const q = s[(i + 1) % s.length]!;
    const l = gap(p, q);
    if (l < 1e-9) return false;
    const [nx, ny] = [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
    return o.every((v) => (v[0] - p[0]) * nx + (v[1] - p[1]) * ny > -slack);
  });
  return !apart(a, b) && !apart(b, a);
}
const ringOf = (s: Segs): P2[] => Array.from({ length: s.length / 4 }, (_, i): P2 => [s[i * 4]!, s[i * 4 + 1]!]);
/** 토막이 볼록한 고리의 속을 지나는지 */
function cuts(ring: readonly P2[], ax: number, ay: number, bx: number, by: number): boolean {
  let [s, t] = [0, 1];
  const [dx, dy] = [bx - ax, by - ay];
  for (let k = 0; k < ring.length && s < t; k++) {
    const [u, v] = [ring[k]!, ring[(k + 1) % ring.length]!];
    const [nx, ny] = [v[1] - u[1], u[0] - v[0]];
    const [p, d] = [(ax - u[0]) * nx + (ay - u[1]) * ny, dx * nx + dy * ny];
    if (Math.abs(d) < 1e-15) p > 0 && (t = s);
    else if (d > 0) t = Math.min(t, -p / d);
    else s = Math.max(s, -p / d);
  }
  return (t - s) * Math.hypot(dx, dy) > 1e-5;
}
/** 판마다 두 자리 사이를 고르게 가며 도는 몸이 걸리지 않는지 */
export function mover(sheets: readonly TurnSheet[], [p, q]: readonly [number, number]): (a: TurnPose, b: TurnPose) => boolean {
  const kept = sheets.map((): { near: Near; doors: { hole: P2[]; leaves: P2[][] }[] } | null => null);
  const of = (k: number): NonNullable<(typeof kept)[number]> => (kept[k] ??= { near: new Near(sheets[k]!.whole), doors: sheets[k]!.doors.map((d) => ({ hole: ringOf(d.hole), leaves: d.leaves.map(ringOf) })) });
  return (a, b) => {
    if (a.sheet !== b.sheet) return false;
    const { near, doors } = of(a.sheet);
    const { whole } = sheets[a.sheet]!;
    const n = Math.max(1, Math.ceil(Math.abs(b.turn - a.turn) / 0.03), Math.ceil(gap(a.at, b.at) / 0.25));
    const mix = (x: number, y: number, k: number): number => x + ((y - x) * k) / n;
    const list = near.at(((r) => [Math.min(a.at[0], b.at[0]) - r, Math.min(a.at[1], b.at[1]) - r, Math.max(a.at[0], b.at[0]) + r, Math.max(a.at[1], b.at[1]) + r] as Box)(Math.hypot(p, q) + 0.01));
    for (let k = 0; k < n; k++) {
      const body = swept(p - TOUCH, q - TOUCH, Math.min(mix(a.turn, b.turn, k), mix(a.turn, b.turn, k + 1)), Math.max(mix(a.turn, b.turn, k), mix(a.turn, b.turn, k + 1)));
      const ring = hullOf([k, k + 1].flatMap((m) => body.map(([x, y]): P2 => [x + mix(a.at[0], b.at[0], m), y + mix(a.at[1], b.at[1], m)])), 0);
      if (list.some((i) => cuts(ring, whole[i]!, whole[i + 1]!, whole[i + 2]!, whole[i + 3]!))) return false;
      if (doors.some((d) => clash(ring, d.hole, 1e-3) && d.leaves.every((l) => clash(ring, l, 1e-3)))) return false;
    }
    return true;
  };
}

/** 떠나는 자리에서 가까운 끝까지의 길. 이어 적지 못하면 undefined */
export function* pathFrom({ cells, from, areas, pose, links, rides, inside, ends, sheets, body }: PathSite): Paced<{ poses: TurnPose[]; start: number } | undefined> {
  const [zones, seams, spun, over] = [new Map<number, number[]>(), new Map<number, number[]>(), new Map<number, number[]>(), new Map<number, number[]>()];
  const add = (to: Map<number, number[]>, key: number, i: number): void => void (to.get(key)?.push(i) ?? to.set(key, [i]));
  cells.forEach((c, i) => {
    add(over, c.sheet, i);
    if (c.zone !== undefined) add(zones, c.zone, i);
    for (const s of c.seams ?? []) add(seams, s, i);
    for (const s of c.spins ?? []) add(spun, s, i);
  });
  /** 두 자리에 같이 있는 각 가운데 지금의 각에서 가장 가까운 것 */
  const shared = (a: PathCell, b: PathCell, turn: number): number | null => {
    const home = a.from === undefined ? null : [0, 1, -1, 2, -2, 3, -3].map((k) => [a.from! + k * HALF, a.to! + k * HALF] as const).reduce((m, x) => ((d) => (d(x) < d(m) - 1e-12 ? x : m))((r: readonly [number, number]) => Math.max(0, r[0] - turn, turn - r[1])));
    if (b.from === undefined) return turn;
    const k0 = Math.round((turn - (b.from + b.to!) / 2) / HALF);
    let best: number | null = null;
    for (const k of [k0, k0 - 1, k0 + 1]) {
      const [lo, hi] = [Math.max(home?.[0] ?? -Infinity, b.from + k * HALF), Math.min(home?.[1] ?? Infinity, b.to! + k * HALF)];
      if (lo > hi + 2.1e-4) continue;
      const t = lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, turn));
      if (best === null || Math.abs(t - turn) < Math.abs(best - turn)) best = t;
    }
    return best;
  };
  /** 두 자리가 겹친 데에서 p에 가장 가까운 점 */
  const meet = (i: number, j: number, p: P2, more?: readonly P2[]): P2 | null => {
    const [a, b] = [cells[i]!.area, cells[j]!.area];
    if (!more && b.print.cover.has(...p)) return p;
    return overlap(a, b) ? inAll([shape(a), shape(b), ...(more ? [((c) => ({ loops: [more.flat()], has: (x: number, y: number) => c.has(x, y) }))(new Cover(segsOf(more.flat())))] : [])], p) : null;
  };
  interface Step {
    cell: number;
    /** 들어선 자리와 각. 앞의 자리에서 나온 점(판을 건널 때만 다르다) */
    at: P2;
    turn: number;
    left: P2;
    far: number;
    was: Step | null;
    end?: number;
  }
  const queue: Step[] = [];
  const met = new Set<number>();
  for (const i of from) {
    const c = cells[i]!;
    const turn = pose?.turn ?? (c.from === undefined ? 0 : (c.from + c.to!) / 2);
    const goal = pose?.at ?? c.area.at;
    const own = areas.filter((a) => a.sheet === c.sheet && overlap(a.area, c.area));
    let at: P2 | null = null;
    for (const a of own) {
      const p = inAll([shape(c.area), shape(a.area)], goal);
      if (p && (!at || gap(p, goal) < gap(at, goal))) at = p;
    }
    if (at) queue.push({ cell: i, at, turn, left: at, far: gap(at, goal), was: null });
  }
  const ending = new Map<number, number[]>();
  ends.forEach((e, k) => add(ending, e.cell, k));
  let last: Step | null = null;
  while (queue.length) {
    yield;
    let k = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i]!.far < queue[k]!.far) k = i;
    const now = queue[k]!;
    queue[k] = queue.at(-1)!;
    queue.pop();
    if (now.end !== undefined) {
      last = now;
      break;
    }
    if (met.has(now.cell)) continue;
    met.add(now.cell);
    const c = cells[now.cell]!;
    const push = (cell: number, left: P2, at: P2, turn: number, end?: number, more = 0): void => void queue.push({ cell, at, turn, left, was: now, far: now.far + gap(now.at, left) + TURNING * Math.abs(turn - now.turn) + more, ...(end === undefined ? {} : { end }) });
    for (const e of ending.get(now.cell) ?? []) {
      const { areas: own, turn: way, late } = ends[e]!;
      const at = nearest(own, now.at);
      const turn = way === undefined ? now.turn : way + HALF * Math.round((now.turn - way) / HALF);
      if (at) push(now.cell, at, at, turn, e, late ? LATE : 0);
    }
    const next = new Set([...(c.zone === undefined ? (spun.get(now.cell) ?? []) : [...zones.get(c.zone)!, ...(c.spins ?? []), ...(c.seams ?? []).flatMap((s) => seams.get(s)!)])]);
    for (const j of next) {
      if (met.has(j)) continue;
      const turn = shared(c, cells[j]!, now.turn);
      if (turn === null) continue;
      const at = meet(now.cell, j, now.at);
      if (at) push(j, at, at, turn);
    }
    for (const l of links) for (const flip of [false, true]) {
      if ((flip ? l.b : l.a) !== c.sheet) continue;
      for (const o of flip ? l.to : [l.from]) {
        const mine = c.area.print.along(o, l.u);
        if (!mine.length) continue;
        for (const j of over.get(flip ? l.a : l.b) ?? []) {
          if (met.has(j)) continue;
          const turn = shared(c, cells[j]!, now.turn);
          if (turn === null) continue;
          for (const to of flip ? [l.from] : l.to) for (const [p0, p1] of mine) for (const [q0, q1] of cells[j]!.area.print.along(to, l.u)) {
            const [lo, hi] = [Math.max(0, p0, q0), Math.min(l.long, p1, q1)];
            if (hi - lo < 1e-4) continue;
            const s = Math.max(lo + 5e-5, Math.min(hi - 5e-5, (now.at[0] - o[0]) * l.u[0] + (now.at[1] - o[1]) * l.u[1]));
            push(j, [o[0] + l.u[0] * s, o[1] + l.u[1] * s], [to[0] + l.u[0] * s, to[1] + l.u[1] * s], turn);
          }
        }
      }
    }
    for (const r of rides) {
      if (r.sheet !== c.sheet) continue;
      for (const o of rides) {
        if (o.lift !== r.lift || o.sheet === r.sheet) continue;
        const way = Math.atan2(r.ring[1]![1] - r.ring[0]![1], r.ring[1]![0] - r.ring[0]![0]);
        for (const t of [way, way + HALF / 2]) {
          const turn = t + HALF * Math.round((now.turn - t) / HALF);
          const exact = { from: turn, to: turn };
          if (c.from !== undefined && !sameTurn({ from: c.from, to: c.to! }, exact)) continue;
          const room = inside(r.ring, t);
          if (room.length < 3) continue;
          for (const j of over.get(o.sheet) ?? []) {
            const d = cells[j]!;
            if (met.has(j) || (d.from !== undefined && !sameTurn({ from: d.from, to: d.to! }, exact))) continue;
            const at = meet(now.cell, j, now.at, room);
            if (at) push(j, at, at, turn);
          }
        }
      }
    }
  }
  if (!last) return undefined;
  // 자리마다 그 속의 꺾은 선으로. 각은 간 거리에 맞춰 고르게 돈다
  const steps: Step[] = [];
  for (let s: Step | null = last; s; s = s.was) steps.unshift(s);
  const sights = new Map<number, { sight: Sight; turns: P2[] }>();
  const sightOf = (i: number): { sight: Sight; turns: P2[] } => sights.get(i) ?? sights.set(i, ((loops) => ({
    sight: new Sight(loops),
    turns: loops.flatMap((l) => Array.from({ length: l.length / 2 }, (_, k): P2 | null => {
      const n = l.length;
      const [a, b, d] = [k * 2 + n - 2, k * 2, k * 2 + 2].map((x): P2 => [l[x % n]!, l[(x % n) + 1]!]) as [P2, P2, P2];
      return (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]) < -1e-9 ? b : null;
    }).filter((p): p is P2 => !!p)),
  }))(cells[i]!.area.loops)).get(i)!;
  const [head] = steps;
  const poses: TurnPose[] = [{ sheet: cells[head!.cell]!.sheet, at: head!.at, turn: head!.turn }];
  for (const [i, s] of steps.entries()) {
    const was = steps[i - 1];
    if (!was) continue;
    yield;
    const line = walked(sightOf(was.cell), was.at, s.left);
    const long = line.reduce((n, p, k) => n + gap(k ? line[k - 1]! : was.at, p), 0);
    let done = 0;
    line.forEach((p, k) => {
      done += gap(k ? line[k - 1]! : was.at, p);
      poses.push({ sheet: cells[was.cell]!.sheet, at: p, turn: was.turn + (s.turn - was.turn) * (long > 1e-9 ? done / long : 1) });
    });
    if (cells[s.cell]!.sheet !== cells[was.cell]!.sheet) poses.push({ sheet: cells[s.cell]!.sheet, at: s.at, turn: s.turn });
  }
  yield;
  // 곧게 편다: 잘게 나눈 자리들 가운데 곧게 갈 수 있는 가장 먼 데로 건너뛰기를 두 번
  const free = mover(sheets, body);
  let out = poses;
  for (let pass = 0; pass < 2; pass++) {
    const fine: TurnPose[] = [];
    out.forEach((b, i) => {
      const a = out[i - 1];
      const n = a && a.sheet === b.sheet ? Math.max(1, Math.ceil(gap(a.at, b.at) / 0.4), Math.ceil(Math.abs(b.turn - a.turn) / 0.4)) : 1;
      for (let k = 1; k < n; k++) fine.push({ sheet: b.sheet, at: [a!.at[0] + ((b.at[0] - a!.at[0]) * k) / n, a!.at[1] + ((b.at[1] - a!.at[1]) * k) / n], turn: a!.turn + ((b.turn - a!.turn) * k) / n });
      fine.push(b);
    });
    out = [fine[0]!];
    for (let i = 0; i < fine.length - 1; ) {
      yield;
      let j = i + 1;
      for (let k = fine.length - 1; k > i + 1; k--) if (fine[k]!.sheet === fine[i]!.sheet && free(fine[i]!, fine[k]!)) {
        j = k;
        break;
      }
      const [a, b] = [fine[i]!, fine[j]!];
      if (a.sheet !== b.sheet || gap(a.at, b.at) > 1e-6 || Math.abs(a.turn - b.turn) > 1e-6) out.push(b);
      i = j;
    }
  }
  return { poses: out, start: ends[last.end!]!.start };
}
