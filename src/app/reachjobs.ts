/**
 * 감지기와 스프링클러가 닿는 범위(122차): 규칙에 걸린 기구를 방에 넣고, 막는 것을 모아 방마다 덮이지 않은 데와 벗어난 간격을 찾는다(순수 — DOM 없음). 셈은 reachgauge.ts, 규칙은 reachbook.ts, 표와 그림은 reachsheet.ts.
 *
 * - 방: 천장도(108차 ceilingjobs.ts)의 것이다. 테두리는 벽면까지이고, 방의 바닥과 올려다본 천장의 높이를 안다. 넓이는 거기서 막는 것이 차지한 데를 뺀 것이다
 * - 기구: 규칙의 말이 클래스 · 종류 · 형식 · 이름에 든 요소(spacejobs.ts namedBy — 관과 벽은 넣지 않는다). 자리는 위에서 본 상자의 가운데다. 같은 자리에 두 번 적은 것은 한 번만 센다. 보이는 겹친 파일의 것까지이고 숨기기 · 격리와 상관없다
 * - 어느 방의 것: 가운데가 든 방(위아래로 겹치면 바닥이 가장 높은 것). 벽에 박혀 가운데가 벽 속이면 몸이 걸친 방이 하나일 때만 그 방이다. 천장보다 위의 것 · 방 밖의 것 · 벽 속이라 모르는 것은 어느 방도 덮지 않고 따로 적는다
 * - 막는 것: 벽 · 기둥 · 판 · 문 · 창과 바닥에서 선 부재와 덩어리(IfcMember · IfcBuildingElementProxy)가 바닥에서 1.8 m(고칠 수 있다)와 천장 사이에서 차지한 자리다. 문은 닫힌 것으로 본다. 더 낮은 기구가 있으면 그 가운데의 높이부터 본다. 가구 · 설비 · 덕트는 막는 것이 아니다
 *   보까지 볼 때는 천장에서 넣은 높이보다 내려온 보의 자리와, 그보다 층진 천장의 경계도 막는다
 * - 옆방의 기구: 벽 없이 맞닿은(5 cm까지) 방의 것만 막는 것이 없을 때 덮는다. 형상이 없는 벽이 있거나 벽을 하나도 그리지 않은 층에서는 방마다 따로 본다: 방의 테두리가 벽이다
 * - 걷는 거리: 나가는 길(96차 walkjobs.ts)의 바닥과 문을 지나 가장 가까운 기구까지다. 같은 바닥의 것만이고 계단과 단차는 지나지 않는다. 가구는 피하지 않는다
 * - 덮이지 않은 데: 방에서 기구마다의 보이는 데를 뺀 것(planarea.ts outlineOf). 폭이 1 mm가 안 되거나 닿는 값을 1 mm 늘리면 덮이는 조각은 덮인 것으로 본다. 도형을 셈하지 못하면 모른다고 한다
 * - 벽까지: 벽이 있는 테두리(문과 창까지)만 본다. 기둥의 면은 아니다. 가장 먼 것은 0.3 m가 넘는 벽면마다 그것을 마주 보는 가장 가까운 기구까지다
 * - 형상이 없는 벽이 있는 층은 비는 데가 없어도 덮였다고 하지 않는다
 * - 결정(2026-12-28): 1.8 m · 1 mm · 5 cm · 0.3 m · 값과 0.5 mm까지 같은 것은 벗어나지 않은 것으로 보는 것은 스스로 정했다
 * - 일의 양: 기구마다 그 곁의 벽의 변의 수, 방마다 거기 걸친 기구의 테두리의 변의 수
 */
import type { ExpressId, StandFact } from '../contracts';
import { patchesOf, type Patch } from './areagauge';
import { shadowOf } from './areajobs';
import type { CeilingRoom, CeilingSite, Patch as Seen } from './ceilingjobs';
import { namedIn } from './checkbook';
import type { Counted } from './cutjobs';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { areaOf, Cover, loopsIn, Mass, outlineOf, segsOf, type Loops, type Segs } from './planarea';
import type { Paced } from './plancut';
import { LOW, type ReachRule, type ReachSet } from './reachbook';
import { farthestIn, neighbours, type P2, Rim, rimOf, starOf, STEP_IN } from './reachgauge';
import type { RoomIn } from './roomgauge';
import { type Box, boxOf, Near, Seats } from './shelf';
import { namedBy } from './spacejobs';
import type { Surround, Thing } from './surround';
import { decksOf, deckFloor, printOf, type WalkSite } from './walkjobs';
import { farthest, Field, gap, Sight, type Spot, spread, Web } from './walkmath';
import { HOLE, pour, SLIM, width } from './walksolve';

/** 한 번 모아 두고 규칙을 바꿔도 다시 쓰는 것 */
export interface ReachSite {
  around: Surround;
  facts: ReadonlyMap<ExpressId, StandFact>;
  lifted: CeilingSite;
  /** 형상이 없어 보지 못한 방 */
  bare: readonly RoomIn[];
  /** 걸을 수 있는 바닥. 걷는 거리의 규칙이 있을 때만 모은다 */
  walks(): Promise<WalkSite | null>;
  prints: Map<string, Segs>;
  spaces: Map<string, Open | null>;
  mute: readonly string[];
}
export type LooseWhy = 'out' | 'hidden' | 'wall';
/** 규칙에 걸린 기구 하나 */
export interface ReachEye {
  id: ExpressId;
  name: string;
  cls: string;
  floor: JoineryFloor | null;
  at: P2;
  /** 가운데의 높이(장면의 z) */
  z: number;
  /** 든 방(site.lifted.rooms의 차례). 모르면 -1이고 why가 까닭이다 */
  room: number;
  why?: LooseWhy;
  rules: number[];
}
/** 덮이지 않은 조각 하나 */
export interface ReachGap {
  loops: Loops;
  area: number;
  /** 가장 먼 점과, 거기서 가장 가까운 기구(eyes의 차례)와 그 거리. 볼 기구가 없으면 eye는 -1 */
  at: P2;
  eye: number;
  d: number;
  /** 닿는 값 안인데 막혀서 비는 것 */
  hidden: boolean;
}
/** 벗어난 것 하나: 두 기구가 가깝거나 멂, 기구와 벽이 가깝거나 멂 */
export interface ReachOff {
  kind: 'close' | 'apart' | 'near' | 'far';
  /** 기구들(eyes의 차례). 마주 보는 기구가 없는 벽이면 비었다 */
  eyes: number[];
  /** 잰 값. 마주 보는 기구가 없으면 없다 */
  d?: number;
  /** 두 끝(평면). 벽이 멀 때는 벽면의 두 끝 */
  line: [P2, P2];
}
/** 기구가 없음 · 비는 데가 있음 · 간격이나 맡는 넓이가 벗어남 · 형상이 없는 벽이 있어 모름 · 셈하지 못함 · 형상이 없는 방 · 벗어난 것이 없음 */
export type ReachState = 'none' | 'gap' | 'off' | 'blind' | 'math' | 'bare' | 'fine';
/** 규칙 하나와 방 하나 */
export interface ReachRow {
  rule: number;
  /** site.lifted.rooms의 차례. 형상이 없는 방이면 -1이고 lost가 그 방이다 */
  room: number;
  lost?: RoomIn;
  state: ReachState;
  /** 이 방의 기구들(eyes의 차례) */
  own: number[];
  /** 덮어야 하는 넓이와, 덮이지 않은 넓이(닿는 값이 없으면 없다) */
  area: number;
  open?: number;
  gaps: ReachGap[];
  offs: ReachOff[];
  /** 하나가 맡는 넓이가 넣은 값보다 크다 */
  broad?: true;
  /** 옆방의 기구가 덮은 방(제 기구가 없다) */
  shared?: true;
}
/** 그림에 쓸 기구마다의 닿는 데 */
export interface ReachStar {
  rule: number;
  eye: number;
  ring: P2[];
}
export interface ReachesFound {
  site: ReachSite;
  set: ReachSet;
  eyes: ReachEye[];
  rows: ReachRow[];
  stars: ReachStar[];
  /** 규칙마다 걸린 기구와 방의 수 */
  counts: { eyes: number; rooms: number }[];
  runs: number;
  twins: number;
  /** 형상이 없는 기구(이름) */
  shapeless: string[];
}

/** 벽 없이 맞닿은 방들과 거기서 막는 것을 뺀 바닥 */
interface Open {
  /** 바닥의 둘레와, 거기에 막는 줄을 더한 것 */
  rim: Rim;
  segs: Segs;
  /** 막는 것(보까지)의 자리 */
  solid: Mass;
  /** 벽면들: 두 끝(속이 왼쪽). 기둥은 없다 */
  walls: [P2, P2][];
}
const TOUCHES = 0.05;
const TIE = 5e-4;
const FACE = 0.3;
const SLACK = 1e-3;
const HIDE = 0.03;
const HUNG = 1.5;
const STANDS = 0.5;

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function reachSite(stopped: () => boolean, counted: Counted): Promise<ReachSite | null> {
  const space = await counted.clearings(stopped);
  const lifted = space && (await counted.lifted(stopped));
  const shelled = lifted && (await counted.shelled(stopped));
  if (!space || !lifted || !shelled || stopped()) return null;
  const known = new Set(lifted.rooms.map((r) => r.room.id));
  return {
    around: space.around, facts: space.facts, lifted, bare: shelled.found.rooms.filter((r) => !r.fact.outside && !known.has(r.id)),
    walks: () => counted.walks(stopped), prints: new Map(), spaces: new Map(), mute: [...new Set([...space.mute, ...lifted.mute])],
  };
}

const heightAt = (p: Seen, [x, y]: Readonly<P2>): number => p.plane[0] * x + p.plane[1] * y + p.plane[2];
/** 방의 테두리. 벽 없이 트인 면은 그려진 대로다 */
export const rimIn = (r: CeilingRoom): Segs => r.drawn ?? r.segs;
const covers = new WeakMap<object, Cover>();
const coverOf = (o: { segs: Segs; drawn?: Segs }): Cover => covers.get(o) ?? covers.set(o, new Cover(o.drawn ?? o.segs)).get(o)!;
/** 방의 천장의 가장 높은 데(장면의 z). 천장이 없으면 방 요소의 윗면 */
const topOf = (r: CeilingRoom): number => r.patches.reduce((m, p) => Math.max(m, r.base + p.high), r.room.shape!.bbox![5]!);

/** 규칙에 걸린 기구들과 든 방 */
function* eyesOf({ around, facts, lifted: { rooms } }: ReachSite, rules: readonly ReachRule[]): Paced<Pick<ReachesFound, 'eyes' | 'runs' | 'twins' | 'shapeless'>> {
  const { found, runs } = namedBy({ around, facts }, rules.map((r) => r.what), new Set());
  const byId = new Map<ExpressId, Thing[]>();
  for (const t of around.things) byId.get(t.id)?.push(t) ?? byId.set(t.id, [t]);
  const seats = new Seats(rooms.map((r) => boxOf(rimIn(r))));
  const eyes: ReachEye[] = [];
  const boxes: { cls: string; box: number[] }[] = [];
  const shapeless: string[] = [];
  let twins = 0;
  for (const [id, own] of found) {
    yield;
    const { name, cls } = around.whom(id);
    const label = name || facts.get(id)?.words[0] || cls;
    const things = [...around.partsOf(id)].flatMap((p) => byId.get(p) ?? []);
    if (!things.length) {
      shapeless.push(label);
      continue;
    }
    const box = [0, 1, 2, 3, 4, 5].map((k) => things.reduce((m, t) => (k < 3 ? Math.min : Math.max)(m, t.box[k]!), k < 3 ? Infinity : -Infinity));
    if (boxes.some((b) => b.cls === cls && b.box.every((v, k) => Math.abs(v - box[k]!) <= 1e-3))) {
      twins++;
      continue;
    }
    boxes.push({ cls, box });
    const [x0, y0, z0, x1, y1, z1] = box as [number, number, number, number, number, number];
    const at: P2 = [(x0 + x1) / 2, (y0 + y1) / 2];
    const floor = around.floorOf(id);
    /** 점이 든 방들: 밑이 바닥보다 위인 것 */
    const inside = (p: Readonly<P2>): number[] => seats.at([p[0], p[1], p[0], p[1]]).filter((i) => (z0 + z1) / 2 > rooms[i]!.base - 0.05 && coverOf(rooms[i]!).has(...p));
    const highest = (l: readonly number[]): number => l.reduce((m, i) => (m < 0 || rooms[i]!.base > rooms[m]!.base ? i : m), -1);
    let room = highest(inside(at));
    let why: LooseWhy | undefined;
    if (room < 0) {
      // 가운데가 벽 속이다: 몸이 걸친 방이 하나면 그 방
      const met = new Set<number>();
      for (const t of things) ((P) => { for (let o = 0; o + 2 < P.length; o += 3 * Math.max(1, Math.floor(P.length / 3 / 600))) ((i) => i >= 0 && met.add(i))(highest(inside([P[o]!, P[o + 1]!]))); })(around.soup(t));
      if (met.size === 1) [room] = met as unknown as [number];
      else why = met.size || seats.at([x0 - FACE, y0 - FACE, x1 + FACE, y1 + FACE]).some((i) => z1 > rooms[i]!.base && z0 < topOf(rooms[i]!)) ? 'wall' : 'out';
    }
    if (room >= 0) {
      const r = rooms[room]!;
      const over = r.patches.filter((p) => coverOf(p).has(...at)).reduce((m, p) => Math.min(m, heightAt(p, at)), Infinity);
      const top = over < Infinity ? over : topOf(r);
      if (z0 > top + HIDE) (why = z0 < top + HUNG && (!floor || !r.room.floor || floor.key === r.room.floor.key) ? 'hidden' : 'out'), (room = -1);
    }
    eyes.push({ id, name: label, cls, floor: room >= 0 ? rooms[room]!.room.floor : floor, at, z: (z0 + z1) / 2, room, ...(why ? { why } : {}), rules: own });
  }
  return { eyes, runs, twins, shapeless };
}

/** 두 방이 벽 없이 맞닿은 데를 잇는 네모들과, 이어진 방들의 묶음 */
function joined(rooms: readonly CeilingRoom[], list: readonly number[]): { groups: number[][]; bridges: Map<number, Segs> } {
  const edges: Segs = [];
  const own: number[] = [];
  for (const i of list) {
    for (const l of loopsIn(rimIn(rooms[i]!))) segsOf(l, edges);
    while (own.length < edges.length / 4) own.push(i);
  }
  const near = new Near(edges);
  const up = new Map(list.map((i) => [i, i]));
  const root = (i: number): number => ((p) => (p === i ? i : root(p)))(up.get(i)!);
  const spans: { i: number; segs: Segs }[] = [];
  for (let i = 0; i < edges.length; i += 4) {
    const [ax, ay, bx, by] = [edges[i]!, edges[i + 1]!, edges[i + 2]!, edges[i + 3]!];
    const l = Math.hypot(bx - ax, by - ay);
    if (l < TOUCHES) continue;
    const [ux, uy] = [(bx - ax) / l, (by - ay) / l];
    for (const j of near.at([Math.min(ax, bx) - TOUCHES, Math.min(ay, by) - TOUCHES, Math.max(ax, bx) + TOUCHES, Math.max(ay, by) + TOUCHES])) {
      const [a, b] = [own[i / 4]!, own[j / 4]!];
      if (j <= i || a === b || Math.abs(rooms[a]!.base - rooms[b]!.base) > 0.25) continue;
      const [cx, cy, dx, dy] = [edges[j]! - ax, edges[j + 1]! - ay, edges[j + 2]! - ax, edges[j + 3]! - ay];
      const m = Math.hypot(dx - cx, dy - cy);
      if (m < TOUCHES || (ux * (dx - cx) + uy * (dy - cy)) / m > -0.9999) continue;
      // 바깥(오른쪽)으로 떨어진 거리
      const [g0, g1] = [cx * uy - cy * ux, dx * uy - dy * ux];
      if (Math.min(g0, g1) < -TOUCHES || Math.max(g0, g1) > TOUCHES) continue;
      const [lo, hi] = [Math.max(0, ux * dx + uy * dy), Math.min(l, ux * cx + uy * cy)];
      if (hi - lo < TOUCHES) continue;
      const far = Math.max(g0, g1, 0) + SLACK;
      const at = (s: number, t: number): number[] => [ax + ux * s + uy * t, ay + uy * s - ux * t];
      spans.push({ i: a, segs: segsOf([...at(lo, far), ...at(hi, far), ...at(hi, 0 - SLACK), ...at(lo, 0 - SLACK)]) });
      up.set(root(a), root(b));
    }
  }
  const groups = new Map<number, number[]>();
  for (const i of list) groups.get(root(i))?.push(i) ?? groups.set(root(i), [i]);
  const bridges = new Map<number, Segs>();
  for (const { i, segs } of spans) ((first) => pour(bridges.get(first) ?? bridges.set(first, []).get(first)!, segs))(groups.get(root(i))![0]!);
  return { groups: [...groups.values()], bridges };
}
const swell = (b: Box, by: number): Box => [b[0] - by, b[1] - by, b[2] + by, b[3] + by];
/** 한 묶음의 바닥에서 막는 것을 뺀다. bodies는 기구들의 몸(제 몸은 막지 않는다). 셈하지 못하면 null */
function* openIn({ around, lifted: { rooms }, prints }: ReachSite, group: readonly number[], bridge: Segs, lo: number, drop: number | undefined, walled: boolean, bodies: ReadonlySet<ExpressId>): Paced<Open | null> {
  const own = group.map((i) => rooms[i]!);
  const box = own.map((r) => boxOf(rimIn(r))).reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const base = own[0]!.base;
  const hi = own.reduce((m, r) => Math.max(m, topOf(r)), -Infinity);
  const [walls, posts, beams]: [Segs, Segs, Segs] = [[], [], []];
  for (const t of around.at([box[0] - FACE, box[1] - FACE, lo, box[2] + FACE, box[3] + FACE, hi])) {
    if (t.box[2]! >= hi - 1e-3 || t.box[5]! <= lo + 1e-3 || bodies.has(t.id)) continue;
    const stands = (t.role === 'beam' || /^IfcBuildingElementProxy$/.test(t.cls)) && (t.box[2]! < base + STANDS || (/^IfcMember$/.test(t.cls) && /^IfcCurtainWall/.test(around.whom(around.wholeOf(t.id)).cls)));
    if (!stands && t.role !== 'wall' && t.role !== 'door' && t.role !== 'window') continue;
    yield;
    const key = `${t.id} ${Math.round(lo * 1e4)} ${Math.round(hi * 1e4)}`;
    const segs = prints.get(key) ?? prints.set(key, printOf(t.el, lo, hi)).get(key)!;
    const to = /^Ifc(Column|Pile|Member|BuildingElementProxy)/.test(t.cls) ? posts : walls;
    pour(to, segs);
  }
  const steps: Segs = [];
  if (drop !== undefined) {
    const over = own.flatMap((r) => r.patches.filter((p) => p.over !== 'beam'));
    // 두 방의 경계에 걸친 보는 어느 방의 천장에도 들지 않으므로 요소에서 바로 본다
    for (const t of around.at([box[0], box[1], base + STANDS, box[2], box[3], hi])) {
      if (t.role !== 'beam') continue;
      yield;
      const segs = shadowOf(t.el);
      if (ceilingBy(segs, over, hi) - t.box[2]! > drop + TIE) pour(beams, segs);
    }
    for (const r of own) pour(steps, stepsIn(r.patches.filter((p) => p.over !== 'beam'), drop));
  }
  const union: Segs = [...own.flatMap(rimIn), ...bridge];
  const solid = new Mass([...walls, ...posts, ...beams]);
  const segs = yield* outlineOf([union, solid], (has) => has(0) && !has(1));
  // 벽까지는 기둥과 보를 보지 않는다
  const plain = !segs || (!posts.length && !beams.length) ? segs : yield* outlineOf([union, new Mass(walls)], (has) => has(0) && !has(1));
  if (!segs || !plain) return null;
  return { rim: new Rim(segs, steps), segs, solid, walls: facesOf(plain, walled ? new Mass(walls) : null) };
}
/** 보의 곁(5 cm 밖)의 천장 가운데 가장 높은 것(장면의 z). 곁에 천장이 없으면 top */
function ceilingBy(segs: Segs, over: readonly Seen[], top: number): number {
  let best = -Infinity;
  for (let k = 0; k + 3 < segs.length; k += 4) {
    const [x, y, u, v] = [segs[k]!, segs[k + 1]!, segs[k + 2]!, segs[k + 3]!];
    const h = Math.hypot(u - x, v - y) || 1;
    for (const f of [0.02, 0.25, 0.5, 0.75, 0.98]) {
      const o: P2 = [x + (u - x) * f + ((v - y) / h) * TOUCHES, y + (v - y) * f - ((u - x) / h) * TOUCHES];
      for (const c of over) if (coverOf(c).has(...o)) best = Math.max(best, heightAt(c, o));
    }
  }
  return best > -Infinity ? best : top;
}
/** 넣은 높이보다 층진 두 천장의 경계 */
function stepsIn(over: readonly Seen[], drop: number): Segs {
  const out: Segs = [];
  const nears = over.map((p) => new Near(p.segs));
  over.forEach((p, i) => {
    for (let k = 0; k + 3 < p.segs.length; k += 4) {
      const [ax, ay, bx, by] = [p.segs[k]!, p.segs[k + 1]!, p.segs[k + 2]!, p.segs[k + 3]!];
      const l = Math.hypot(bx - ax, by - ay);
      if (l < 1e-3) continue;
      const [ux, uy] = [(bx - ax) / l, (by - ay) / l];
      over.forEach((q, j) => {
        if (j <= i) return;
        for (const n of nears[j]!.at(swell(boxOf([ax, ay, bx, by]), HIDE))) {
          const [cx, cy, dx, dy] = [q.segs[n]! - ax, q.segs[n + 1]! - ay, q.segs[n + 2]! - ax, q.segs[n + 3]! - ay];
          const m = Math.hypot(dx - cx, dy - cy);
          if (m < 1e-3 || (ux * (dx - cx) + uy * (dy - cy)) / m > -0.999 || [cx * uy - cy * ux, dx * uy - dy * ux].some((g) => Math.abs(g) > HIDE)) continue;
          const [lo, hi] = [Math.max(0, ux * dx + uy * dy), Math.min(l, ux * cx + uy * cy)];
          if (hi - lo < 1e-3) continue;
          const at = (s: number): P2 => [ax + ux * s, ay + uy * s];
          if ([at(lo), at(hi)].some((x) => Math.abs(heightAt(p, x) - heightAt(q, x)) > drop + TIE)) out.push(...at(lo), ...at(hi));
        }
      });
    }
  });
  return out;
}
/** 둘레 가운데 벽이 선 데(두 끝, 속이 왼쪽). 벽을 그리지 않은 층이면 온 둘레 */
function facesOf(segs: Segs, walls: Mass | null): [P2, P2][] {
  return loopsIn(segs).flatMap((l) => Array.from({ length: l.length / 2 }, (_, i): [P2, P2] => [[l[i * 2]!, l[i * 2 + 1]!], [l[(i * 2 + 2) % l.length]!, l[(i * 2 + 3) % l.length]!]])).flatMap(([a, b]): [P2, P2][] => {
    const l = gap(a, b);
    if (l < 1e-6) return [];
    if (!walls) return [[a, b]];
    const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    // 1 cm 밖의 줄이 벽 속인 데
    const o: P2 = [a[0] + uy * 0.01, a[1] - ux * 0.01];
    const stops = [0, l];
    const near = walls.in(swell(boxOf([...a, ...b]), 0.02));
    for (let i = 0; i + 3 < near.length; i += 4) {
      const [px, py, qx, qy] = [near[i]! - o[0], near[i + 1]! - o[1], near[i + 2]! - o[0], near[i + 3]! - o[1]];
      const [s, t] = [ux * py - uy * px, ux * qy - uy * qx];
      if (s > 0 !== t > 0) ((x) => x > 0 && x < l && stops.push(x))(((k) => (px + (qx - px) * k) * ux + (py + (qy - py) * k) * uy)(s / (s - t)));
    }
    stops.sort((x, y) => x - y);
    const out: [number, number][] = [];
    for (let i = 1; i < stops.length; i++) {
      const [s, t] = [stops[i - 1]!, stops[i]!];
      if (t - s < 1e-6 || !walls.has(o[0] + (ux * (s + t)) / 2, o[1] + (uy * (s + t)) / 2)) continue;
      const last = out.at(-1);
      // 벽과 문의 사이의 실틈은 잇는다
      if (last && s - last[1] < 0.02) last[1] = t;
      else out.push([s, t]);
    }
    return out.map(([s, t]) => [[a[0] + ux * s, a[1] + uy * s], [a[0] + ux * t, a[1] + uy * t]]);
  });
}
/** 방의 변이 가장 많이 놓인 방향(직각인 두 방향은 하나로 본다): 네모를 나란히 놓는다 */
function wayOf(segs: Segs): P2 {
  const ways: { u: P2; long: number; sum: number }[] = [];
  for (const l of loopsIn(segs)) for (let i = 0; i < l.length; i += 2) {
    const [dx, dy] = [l[(i + 2) % l.length]! - l[i]!, l[(i + 3) % l.length]! - l[i + 1]!];
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) continue;
    const u: P2 = [dx / d, dy / d];
    const own = ways.find((w) => Math.min(Math.abs(w.u[0] * u[0] + w.u[1] * u[1]), Math.abs(w.u[0] * u[1] - w.u[1] * u[0])) < 0.005) ?? ways[ways.push({ u, long: 0, sum: 0 }) - 1]!;
    own.sum += d;
    if (d > own.long) (own.long = d), (own.u = u);
  }
  return ways.reduce<{ u: P2; sum: number }>((m, w) => (w.sum > m.sum + 1e-6 ? w : m), { u: [1, 0], sum: 0 }).u;
}
const flat = (loops: Loops): Segs => loops.reduce<Segs>((l, p) => segsOf(p, l), []);
const meet = (a: Box, b: Box): boolean => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
/** 점에서 토막까지의 발 */
const foot = ([a, b]: readonly [P2, P2], p: Readonly<P2>): P2 => ((dx, dy) => ((t) => [a[0] + dx * t, a[1] + dy * t] as P2)(Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))))(b[0] - a[0], b[1] - a[1]);

/**
 * 바닥(floor)에서 별들을 뺀 조각들. grown은 닿는 값을 1 mm 늘린 별들을 준다(작은 조각이 남았을 때만 부른다). 셈하지 못하면 null
 */
function* bared(floor: Segs, stars: Segs, grown: () => Segs): Paced<Patch[] | null> {
  const left = stars.length ? yield* outlineOf([floor, stars], (has) => has(0) && !has(1)) : floor;
  if (!left) return null;
  const pieces = patchesOf(loopsIn(left)).filter((p) => p.area > 1e-7 && width(flat(p.loops)) >= SLACK);
  const small = (p: Patch): boolean => p.area < 0.05 || width(flat(p.loops)) < 0.05;
  if (!stars.length || !pieces.some(small)) return pieces;
  const still = yield* outlineOf([floor, grown()], (has) => has(0) && !has(1));
  if (!still) return null;
  const out: Patch[] = [];
  for (const p of pieces) {
    if (small(p)) {
      const both = still.length ? yield* outlineOf([flat(p.loops), still], (has) => has(0) && has(1)) : [];
      if (!both) return null;
      if (!(Math.abs(areaOf(both)) > 1e-7)) continue;
    }
    out.push(p);
  }
  return out;
}

/** 넣은 규칙으로 본다. 그만두었으면 null */
export async function reachesOf(site: ReachSite, set: ReachSet, stopped: () => boolean): Promise<ReachesFound | null> {
  const rules = set.rules ?? [];
  const walks = rules.some((r) => r.way === 'walk' && r.reach) ? await site.walks() : null;
  if (stopped()) return null;
  return pacer(() => !stopped())(solve(site, set, rules, walks));
}
function* solve(site: ReachSite, set: ReachSet, rules: readonly ReachRule[], walks: WalkSite | null): Paced<ReachesFound> {
  const { around, lifted: { rooms } } = site;
  const { eyes, ...rest } = yield* eyesOf(site, rules);
  const low = set.low ?? LOW;
  const blind = new Set(around.blind.map((b) => b.floor?.key ?? ''));
  const floorKey = (i: number): string => rooms[i]!.room.floor?.key ?? '';
  // 벽을 그린 층인지: 방들의 자리에 벽이 하나라도 있다
  const floors = [...new Set(rooms.map((_, i) => floorKey(i)))].map((key) => {
    const list = rooms.flatMap((_, i) => (floorKey(i) === key ? [i] : []));
    const box = boxOf(list.flatMap((i) => boxOf(rimIn(rooms[i]!)) as number[]));
    const [z0, z1] = [list.reduce((m, i) => Math.min(m, rooms[i]!.base), Infinity) + 0.5, list.reduce((m, i) => Math.max(m, topOf(rooms[i]!)), -Infinity)];
    const walled = list.length > 0 && around.at([box[0] - FACE, box[1] - FACE, z0, box[2] + FACE, box[3] + FACE, z1]).some((t) => t.role === 'wall' && /^Ifc(Wall|CurtainWall|Plate)/.test(t.cls));
    const { groups, bridges } = walled && !blind.has(key) ? joined(rooms, list) : { groups: list.map((i) => [i]), bridges: new Map<number, Segs>() };
    return { key, list, walled, groups, bridges };
  });
  const open = function* (floor: (typeof floors)[number], group: readonly number[], lo: number, drop: number | undefined, bodies: ReadonlySet<ExpressId>): Paced<Open | null> {
    // 덩어리(IfcBuildingElementProxy)로 적은 소화기처럼 막는 것이 될 수 있는 기구의 몸만 답을 바꾼다
    const key = `${group[0]} ${Math.round(lo * 1e3)} ${drop ?? '-'} ${[...bodies].filter((id) => /^Ifc(BuildingElementProxy|Member)/.test(around.whom(id).cls)).join()}`;
    const was = site.spaces.get(key);
    if (was !== undefined) return was;
    const made = yield* openIn(site, group, floor.bridges.get(group[0]!) ?? [], lo, drop, floor.walled, bodies);
    site.spaces.set(key, made);
    return made;
  };
  const rows: ReachRow[] = [];
  const stars: ReachStar[] = [];
  const counts: ReachesFound['counts'] = [];
  for (const [n, rule] of rules.entries()) {
    const mine = eyes.flatMap((e, i) => (e.rules.includes(n) ? [i] : []));
    const wants = (r: RoomIn): boolean => !rule.rooms || namedIn(rule.rooms, [r.fact.number, r.fact.name].join(' '));
    const asked = rooms.flatMap((r, i) => (wants(r.room) ? [i] : []));
    const lost = site.bare.filter(wants);
    counts.push({ eyes: mine.length, rooms: asked.length + lost.length });
    if (!mine.length) continue;
    // 기구의 제 몸은 막지 않는다
    const bodies = new Set(mine.flatMap((i) => [...around.partsOf(eyes[i]!.id)]));
    const walk = rule.way === 'walk' && rule.reach !== undefined ? yield* walked(walks && { ...walks, solids: walks.solids.filter((s) => !bodies.has(s.el.id)) }, new Map(rooms.map((r) => [r.room.id, rimIn(r)])), rule.reach, mine.filter((i) => eyes[i]!.room >= 0).map((i) => ({ i, at: eyes[i]!.at, room: rooms[eyes[i]!.room]!.room.id }))) : null;
    for (const floor of floors) for (const group of floor.groups) {
      const here = group.filter((i) => asked.includes(i));
      if (!here.length) continue;
      yield;
      const inGroup = mine.filter((i) => group.includes(eyes[i]!.room));
      const base = rooms[group[0]!]!.base;
      const lo = Math.max(base + 0.02, Math.min(base + low, ...inGroup.map((i) => eyes[i]!.z)));
      const plan = yield* open(floor, group, lo, rule.block === 'beam' ? rule.drop : undefined, bodies);
      if (!plan) {
        for (const room of here) rows.push({ rule: n, room, state: 'math', own: mine.filter((i) => eyes[i]!.room === room), area: Math.abs(areaOf(rimIn(rooms[room]!))), gaps: [], offs: [] });
        continue;
      }
      // 막는 것이 없으면 같은 층의 기구를 모두
      const near = rule.block === 'none' ? mine.filter((i) => eyes[i]!.room >= 0 && floor.list.includes(eyes[i]!.room) && Math.abs(rooms[eyes[i]!.room]!.base - base) < 1.2) : inGroup;
      const seat = new Map(near.map((i) => [i, rule.block === 'none' ? eyes[i]!.at : plan.rim.seat(eyes[i]!.at, 0.5)] as const));
      const seen = near.filter((i) => seat.get(i));
      const ways = new Map<number, P2>();
      const wayIn = (i: number): P2 => ways.get(eyes[i]!.room) ?? ways.set(eyes[i]!.room, wayOf(rimIn(rooms[eyes[i]!.room]!))).get(eyes[i]!.room)!;
      const starred = (by: number): { i: number; ring: P2[]; box: Box }[] => (rule.reach === undefined || rule.way === 'walk' ? [] : seen.map((i) => {
        const rim = rimOf(rule.way as 'round' | 'square', eyes[i]!.at, rule.reach! + (rule.way === 'square' ? 2 * by : by), rule.way === 'square' ? wayIn(i) : undefined);
        const ring = rule.block === 'none' ? rim : starOf(plan.rim, seat.get(i)!, rim);
        return { i, ring, box: boxOf(ring.flat()) };
      }));
      const lit = starred(0);
      yield;
      for (const s of lit) if (!stars.some((x) => x.rule === n && x.eye === s.i)) stars.push({ rule: n, eye: s.i, ring: s.ring });
      let more: ReturnType<typeof starred> | null = null;
      const sees = (i: number, j: number): boolean => rule.block === 'none' || plan.rim.sees(seat.get(i)!, seat.get(j)!);
      const pairs = rule.apart ? neighbours(seen.map((i) => eyes[i]!.at), (a, b) => sees(seen[a]!, seen[b]!)).map(({ i, j, d }) => ({ i: seen[i]!, j: seen[j]!, d })) : [];
      for (const room of here) {
        yield;
        const r = rooms[room]!;
        const own = mine.filter((i) => eyes[i]!.room === room);
        const row: ReachRow = { rule: n, room, state: 'fine', own, area: 0, gaps: [], offs: [] };
        rows.push(row);
        const floorOf = group.length === 1 ? plan.segs : yield* outlineOf([rimIn(r), plan.solid], (has) => has(0) && !has(1));
        const box = boxOf(rimIn(r));
        let failed = !floorOf;
        row.area = Math.abs(areaOf(floorOf ?? rimIn(r)));
        if (floorOf && rule.reach !== undefined && rule.way !== 'walk') {
          const nearby = (l: typeof lit): Segs => l.filter((s) => meet(s.box, box)).flatMap((s) => segsOf(s.ring.flat()));
          const left = yield* bared(floorOf, nearby(lit), () => nearby((more ??= starred(SLACK))));
          if (!left) failed = true;
          else {
            const spots = seen.map((i) => eyes[i]!.at);
            row.gaps = left.map((p): ReachGap => {
              const got = farthestIn(p.loops, spots);
              const at: P2 = got?.at ?? [p.loops[0]![0]!, p.loops[0]![1]!];
              // 닿는 테두리의 속인데 비었으면 막힌 것이다
              const hidden = !!got && seen.some((i) => ((e) => (rule.way === 'round' ? gap(e, at) <= rule.reach! : ((u) => [[u[0], u[1]], [0 - u[1], u[0]]].every(([x, y]) => Math.abs((at[0] - e[0]) * x! + (at[1] - e[1]) * y!) <= rule.reach! / 2))(wayIn(i))))(eyes[i]!.at));
              return { loops: p.loops, area: p.area, at, eye: got ? seen[got.eye]! : -1, d: got?.d ?? Infinity, hidden };
            });
          }
        } else if (rule.way === 'walk' && rule.reach !== undefined) {
          const got = walk?.get(r.room.id);
          if (!got) failed = true;
          else (row.gaps = got.gaps), (row.area = got.area);
        }
        if (own.length) {
          for (const { i, j, d } of pairs) {
            // 다른 방의 기구와의 짝은 두 방에 다 적는다
            if (eyes[i]!.room !== room && eyes[j]!.room !== room) continue;
            const line: [P2, P2] = [eyes[i]!.at, eyes[j]!.at];
            if (rule.apart!.near !== undefined && d < rule.apart!.near - TIE) row.offs.push({ kind: 'close', eyes: [i, j], d, line });
            if (rule.apart!.far !== undefined && d > rule.apart!.far + TIE) row.offs.push({ kind: 'apart', eyes: [i, j], d, line });
          }
          if (rule.wall?.near !== undefined) for (const i of own) {
            const at = eyes[i]!.at;
            const best = plan.walls.reduce<{ d: number; p: P2 } | null>((m, w) => ((p) => ((d) => (m && m.d <= d ? m : { d, p }))(gap(at, p)))(foot(w, at)), null);
            if (best && best.d < rule.wall.near - TIE) row.offs.push({ kind: 'near', eyes: [i], d: best.d, line: [at, best.p] });
          }
          if (rule.wall?.far !== undefined) {
            const cover = coverOf(r);
            for (const w of plan.walls) {
              const [a, b] = w;
              const l = gap(a, b);
              const inward = (p: Readonly<P2>, by: number): P2 => [p[0] - ((b[1] - a[1]) / l) * by, p[1] + ((b[0] - a[0]) / l) * by];
              if (l < FACE || !cover.has(...inward([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 5e-3))) continue;
              let best: { d: number; i: number } | null = null;
              for (const i of seen) {
                const at = eyes[i]!.at;
                const p = foot(w, at);
                const d = gap(at, p);
                if ((best && d >= best.d) || (b[0] - a[0]) * (at[1] - a[1]) - (b[1] - a[1]) * (at[0] - a[0]) < 0 - STEP_IN * l) continue;
                // 벽의 끝이면 가운데 쪽으로 조금 옮겨, 이웃한 벽에 걸리지 않게
                const to = gap(p, a) < gap(p, b) ? b : a;
                if (rule.block === 'none' || plan.rim.sees(seat.get(i)!, inward([p[0] + ((to[0] - p[0]) * STEP_IN) / l, p[1] + ((to[1] - p[1]) * STEP_IN) / l], STEP_IN))) best = { d, i };
              }
              if (!best) row.offs.push({ kind: 'far', eyes: [], line: [a, b] });
              else if (best.d > rule.wall.far + TIE) row.offs.push({ kind: 'far', eyes: [best.i], d: best.d, line: [a, b] });
            }
          }
          if (rule.area !== undefined && row.area / own.length > rule.area * (1 + 1e-6)) row.broad = true;
        }
        if (rule.reach !== undefined && !failed) row.open = row.gaps.reduce((s, g) => s + g.area, 0);
        const covered = rule.reach !== undefined && !failed && !row.gaps.length;
        if (!own.length && covered) row.shared = true;
        row.state = failed ? 'math' : !own.length && !covered && rule.way !== 'walk' ? 'none' : row.gaps.length ? 'gap' : row.offs.length || row.broad ? 'off' : blind.has(floor.key) ? 'blind' : 'fine';
      }
    }
    for (const r of lost) rows.push({ rule: n, room: -1, lost: r, state: 'bare', own: [], area: 0, gaps: [], offs: [] });
  }
  return { site, set, eyes, rows, stars, counts, ...rest };
}

/** 걷는 거리: 방마다 덮이지 않은 조각들과 걸을 수 있는 넓이. 바닥을 셈하지 못한 방은 없다 */
function* walked(site: WalkSite | null, rooms: ReadonlyMap<ExpressId, Segs>, reach: number, eyes: readonly { i: number; at: P2; room: ExpressId }[]): Paced<Map<ExpressId, { gaps: ReachGap[]; area: number }>> {
  const out = new Map<ExpressId, { gaps: ReachGap[]; area: number }>();
  for (const d of site ? decksOf(site) : []) {
    const got = yield* deckFloor(site!, d, { furniture: false, picked: new Map() });
    if (!got) continue;
    const { deck, doors } = got;
    const areas = patchesOf(loopsIn(deck.floor)).filter((p) => p.area > 1e-4).map((p) => new Sight(p.loops));
    const at = (p: Readonly<P2>): number => areas.findIndex((s) => s.has(p[0], p[1], 5e-3));
    const spots: Spot[] = areas.flatMap((s, area) => s.horns().map((h): Spot => ({ at: h.at, area, to: [], bend: [h.prev, h.next] })));
    const join = (a: number, b: number, long: number): void => void (spots[a]!.to.push({ spot: b, long }), spots[b]!.to.push({ spot: a, long }));
    for (const { mouths } of doors) {
      const ends = mouths.map(({ at: p, way }) => ((area) => (area < 0 ? -1 : spots.push({ at: p, area, to: [] }) - 1))(at([p[0] + way[0] * STEP_IN, p[1] + way[1] * STEP_IN])));
      if (ends[0]! >= 0 && ends[1]! >= 0) join(ends[0]!, ends[1]!, gap(mouths[0].at, mouths[1].at));
    }
    const ids = new Set(deck.rooms.map((r) => r.room.id));
    const goals = eyes.filter((e) => ids.has(e.room));
    for (const [goal, e] of goals.entries()) {
      // 벽에 건 것은 그 앞의 바닥까지 걷는다
      const near = areas.flatMap((s, area) => s.closest(e.at, 1).slice(0, 1).map((p) => ({ p, area, d: gap(p, e.at) }))).sort((a, b) => a.d - b.d)[0];
      if (!near) continue;
      const s = spots.push({ at: near.p, area: near.area, to: [] }) - 1;
      join(spots.push({ at: e.at, area: -1, to: [], goal }) - 1, s, near.d);
    }
    const web = new Web(areas, spots);
    const reaches = yield* spread(web);
    const fields = areas.map((s, area) => new Field(s, area, spots, reaches, web.byArea[area]!));
    const rims = areas.map((s) => new Rim(s.edges));
    /** 점마다 남은 거리만큼 보이는 데 */
    const lit = (by: number): { area: number; ring: P2[]; box: Box }[] => spots.flatMap((s, i) => {
      const left = reach + by - (reaches[i]![0]?.long ?? Infinity);
      if (s.area < 0 || !(left > STEP_IN)) return [];
      const o = eyeAt(s, rims[s.area]!);
      const ring = o ? starOf(rims[s.area]!, o, rimOf('round', s.at, left)) : [];
      return ring.length ? [{ area: s.area, ring, box: boxOf(ring.flat()) }] : [];
    });
    const first = lit(0);
    yield;
    let more: typeof first | null = null;
    for (const r of deck.rooms) {
      const segs = rooms.get(r.room.id);
      const floor = segs && (yield* outlineOf([segs, deck.floor], (has) => has(0) && has(1)));
      if (!floor) continue;
      const box = boxOf(segs);
      // 물건의 뒤나 벽의 귀에 남은 자투리는 사람이 설 데가 아니다. 방의 가장 넓은 조각은 남긴다
      const own = patchesOf(loopsIn(floor)).sort((a, b) => b.area - a.area).filter((p, i) => width(flat(p.loops)) >= SLACK && (!i || p.area >= HOLE || width(flat(p.loops)) >= SLIM));
      const row: { gaps: ReachGap[]; area: number } = { gaps: [], area: own.reduce((s, p) => s + p.area, 0) };
      let failed = false;
      for (const p of own) {
        const area = areas.findIndex((s) => s.has(p.loops[0]![0]!, p.loops[0]![1]!) && s.has(p.loops[0]![2]!, p.loops[0]![3]!));
        const nearby = (l: typeof first): Segs => l.filter((s) => s.area === area && meet(s.box, box)).flatMap((s) => segsOf(s.ring.flat()));
        const left = yield* bared(flat(p.loops), nearby(first), () => nearby((more ??= lit(SLACK))));
        if (!left || area < 0) {
          failed = true;
          break;
        }
        for (const g of left) {
          const most = yield* farthest(fields[area]!, g.loops);
          const goal = most && fields[area]!.from(most.at)?.goal;
          row.gaps.push({ loops: g.loops, area: g.area, at: most?.at ?? [g.loops[0]![0]!, g.loops[0]![1]!], eye: goal === null || goal === undefined ? -1 : goals[goal]!.i, d: most?.long ?? Infinity, hidden: false });
        }
      }
      if (!failed) out.set(r.room.id, row);
    }
  }
  return out;
}
/** 길이 꺾이는 귀에서 바닥 쪽으로 들어선 점: 두 벽을 다 따라 본다. 귀가 아니면 곁의 바닥 */
function eyeAt({ at, bend }: Spot, rim: Rim): P2 | null {
  if (bend) {
    const [p, q] = bend.map((b): P2 => ((l) => [(b[0] - at[0]) / l, (b[1] - at[1]) / l])(gap(b, at) || 1)) as [P2, P2];
    const [x, y] = [0 - p[0] - q[0], 0 - p[1] - q[1]];
    const l = Math.hypot(x, y);
    if (l > 1e-3) {
      const o: P2 = [at[0] + (x / l) * 1e-3, at[1] + (y / l) * 1e-3];
      if (rim.has(o)) return o;
    }
  }
  return rim.seat(at, 0.01);
}
