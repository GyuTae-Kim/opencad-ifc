/**
 * 방마다 밖이나 계단까지 걸어 나가는 길(96차, 순수 — DOM 없음): 무엇이 걸을 수 있는 바닥이고 어디로 나가는지. 앱은 나가는 길의 표를 고를 때만 받는다. 길을 셈하는 것은 walkmath.ts, 표와 그림은 walksheet.ts.
 *
 * - 바닥: 방(IfcSpace)의 밑면에서 벽 · 기둥 · 창 · 난간 · 위생기구 같은 것이 차지한 데를 뺀 것이다. 바닥에서 0.1 ~ 1.8 m에 있는 것만 본다: 문턱과 걸레받이는 넘고, 높이 달린 것의 밑은 지난다. 가구(IfcFurniture)를 피할지는 고른다.
 *   방의 테두리가 벽의 가운데 선이어도 벽을 빼므로 벽면까지다. 바닥판을 그린 층이면(방들의 7할 넘게 덮음) 바닥판이 없는 데를 뚫린 데로 보고 빼며, 방으로 적히지 않았지만 바닥판이 있는 데(복도에 방을 그리지 않은 파일)도 걷는다
 *   이 바닥을 뚫고 내려가는 계단은 바닥에서 2 m 안쪽에 있는 단의 자리를 허공으로 본다. 그보다 낮은 단의 위는 바닥판을 그린 층에서만 뚫렸는지 안다
 * - 트인 방끼리: 벽 없이 맞닿은 두 방은 이어지고, 방과 방 사이(1 m까지)의 벽이 문 없이 뚫렸으면 거기로도 간다. 폭이 0.4 m가 안 되는 틈으로는 가지 않는다
 * - 문: 폭의 가운데를 벽에 곧게 지난다. 폭은 창호표(joinery.ts)의 것이다: 개구부나 문틀의 바깥이라, 문틀과 열린 문짝이 차지하는 만큼 좁아지는 것은 넣지 않는다
 * - 높이: 바닥의 높이가 0.25 m 안에서 이어지는 방들을 한 바닥으로 본다. 1.2 m보다 낮은 계단은 바닥과 바닥을 잇는 길이고, 그보다 높은 계단이 목적지다
 * - 목적지: 불이 났을 때 나가는 문이라고 적힌 문(FireExit)은 어느 층에서나, 바깥 문은 드나드는 층에서만. 바깥 문은 적힌 것(IsExternal)이거나 형상으로 안 것(한쪽은 방이고 한쪽은 외곽선의 밖)이다.
 *   드나드는 층은 적힌 것(EntranceLevel)이고, 적히지 않았으면 바깥 문이 있는 층 가운데 기준 높이에서 0.5 m보다 더 묻히지 않은 가장 낮은 층이다. 그 위의 층에서는 내려가는 계단, 그 아래의 층에서는 올라가는 계단까지다
 * - 짐작하지 않는다: 드나드는 층이 아닌 층의 바깥 문(발코니일 수 있다), 안마당으로 난 문, 방도 밖도 아닌 데로 난 문은 쓰지 않고 그렇다고 한다. 나가는 문이 아니라고 적힌 것도 쓰지 않는다. 사용자가 문과 계단마다 켜고 끈다
 * - 벽에서 띄우는 거리는 사용자가 넣는다(없으면 0 — 벽을 스친다). 그만큼 띄우면 지나갈 수 없는 방은 띄우는 거리를 반씩 줄여 보고, 얼마로 줄였는지 말한다
 * - 결정(2026-12-26): 0.1 · 1.8 · 0.4 · 0.25 · 1.2 · 0.5 m는 스스로 정했다
 * - 일의 양: 바닥마다 거기 걸친 요소의 변의 수, 문으로 나뉜 데마다 귀의 수의 제곱
 */
import type { ExpressId } from '../contracts';
import { patchesOf, regionSegs, type Patch } from './areagauge';
import { bodyAt, shadowOf } from './areajobs';
import { type Counted, type CutHost } from './cutjobs';
import { hullOf, soup } from './ductgauge';
import type { Gauged, JoineryFloor } from './joinery';
import { areaOf, Cover, lengthOf, loopsIn, outlineOf, segsOf, shadowIn, type Loops, type Segs } from './planarea';
import { fileOf, planElements, type CutElement, type Paced } from './plancut';
import type { RoomIn } from './roomgauge';
import { boxOf, Near, Shelf, type Box } from './shelf';
import type { StairIn } from './stairjobs';
import { normalOf, sideOf } from './stairtops';
import { farthest, Field, gap, narrowest, necksIn, shrunk, Sight, spread, WIDEST, type Neck, type P2, type Reach, type Spot } from './walkmath';

/** 고르는 것: 벽에서 띄우는 거리(m), 가구를 피할지, 사용자가 켜고 끈 문과 계단 */
export interface WalkAsk {
  off: number;
  furniture: boolean;
  picked: ReadonlyMap<ExpressId, boolean>;
}
/** 문이나 계단이 목적지인 까닭: 적힌 비상구, 적힌 바깥 문, 형상으로 안 바깥 문, 계단, 사용자가 켬 */
export type GateYes = 'exit' | 'outer' | 'shape' | 'stair' | 'picked';
/** 아닌 까닭: 나가는 데가 아니라고 적힘, 안마당으로 남, 드나드는 층이 아닌 층의 바깥 문, 방도 밖도 아닌 데로 난 문, 반대쪽으로 가는 계단, 사용자가 끔, 안의 문 */
export type GateNo = 'denied' | 'yard' | 'upper' | 'blind' | 'away' | 'dropped' | 'inner';
/** 문이나 계단 하나 */
export interface Gate {
  id: ExpressId;
  door: boolean;
  mark: string;
  name: string;
  floor: string;
  yes?: GateYes;
  no?: GateNo;
}
/** 목적지까지의 길 하나 */
export interface Way {
  gate: Gate;
  long: number;
  /** 가장 먼 자리에서 목적지까지(장면 좌표)와 그 높이 */
  points: P2[];
  heights: number[];
  /** 지나는 문들(나가는 문까지)과 그 폭 */
  doors: { id: ExpressId; mark: string; w: number }[];
  /** 문을 뺀 길에서 가장 좁은 데 */
  neck: Neck | null;
}
/** 길이 없는 까닭: 형상이 없음, 바닥이 뚫림, 붙은 것이 다 차지함, 나가는 데가 닫힘, 이 바닥에서 이어진 목적지가 없음 */
export type WalkWhy = 'bare' | 'void' | 'full' | 'shut' | 'cut';
export interface WalkRoom {
  room: RoomIn;
  floor: JoineryFloor | null;
  why?: WalkWhy;
  /** 가장 먼 자리에서 가장 가까운 목적지와 둘째로 가까운 목적지까지 */
  first?: Way;
  second?: Way;
  /** 띄우는 거리를 줄였으면 줄인 값(m) */
  tight?: number;
  /** 닿지 못한 데의 넓이(m² — 1 m²가 넘을 때만) */
  lost?: number;
  /** 길이 방으로 적히지 않은 바닥을 지남 */
  loose?: true;
}
export interface WalksFound {
  rooms: readonly WalkRoom[];
  gates: readonly Gate[];
  /** 재지 못해 목적지로 쓰지 못한 계단의 수, 해석이 멈춘 겹친 파일들 */
  blind: number;
  mute: readonly string[];
  /** 층마다 그림에 그릴 것: 벽과 붙은 것의 둘레 */
  floors: readonly { floor: JoineryFloor; solid: Loops; rooms: readonly WalkRoom[] }[];
  /** 셈하지 못한 바닥의 층 이름들 */
  failed: readonly string[];
}

/** 보는 높이(바닥에서), 지나갈 수 있는 가장 좁은 틈, 한 바닥으로 보는 높이의 차이, 바닥을 잇는 계단의 가장 큰 높이, 방 사이의 벽의 가장 큰 두께(m) */
const [LOW, HIGH] = [0.1, 1.8];
const SLIM = 0.4;
const STEP = 0.25;
const SHORT = 1.2;
const THICK = 1;
/** 문의 자리에서 양옆의 벽을 찾는 거리(m): 문짝을 연 꼴로 그린 문은 벽에서 떨어져 있다 */
const REACH = 1.5;
/** 이보다 두꺼우면 문이 끼워진 벽인지 의심하는 두께(m) */
const STOUT = 0.6;
/** 띄우는 거리의 꼭 두 배인 데를 지나가 보려고 덜 띄우는 만큼(m). 원점에서 멀면 도형을 더하고 빼는 셈이 점을 하나로 보는 거리(planarea.ts)의 네 배까지 */
const HAIR = 3e-4;
/** 층의 바닥판을 믿는 비, 뚫린 데로 보는 가장 작은 넓이(m²)와 폭(m) */
const LAID = 0.7;
const HOLE = 0.5;
const WIDE = 0.3;

const OUT = /^Ifc(Space|SpatialZone|External|Opening|Voiding|Virtual|Annotation|Grid|Site|Geographic|Door|Reinforc|Tendon|Alignment|Referent|DistributionPort|Port|Slab|Pavement|Course|Earth)/;
const FURNITURE = /^Ifc(Furni|SystemFurniture)/;
/** 위에서 본 볼록한 둘레로 보는 것: 잘게 굽은 기구들 */
const ROUND = /^Ifc(Furni|SystemFurniture|Sanitary|FlowTerminal|ElectricAppliance|Medical|Lamp|LightFixture|Outlet|Valve|Pump|Tank|Boiler|UnitaryEquipment|FlowMovingDevice|EnergyConversion)/;

interface Door {
  id: ExpressId;
  mark: string;
  name: string;
  floor: JoineryFloor | null;
  z: number;
  top: number;
  c: P2;
  u: P2;
  n: P2;
  half: number;
  deep: number;
  w: number;
  exit?: boolean;
  outer?: boolean;
}
/** 한 번 모아 두고 고르기를 바꿔도 다시 쓰는 것 */
export interface WalkSite {
  rooms: { room: RoomIn; segs: Segs; z: number; house: string }[];
  bare: RoomIn[];
  doors: Door[];
  stairs: readonly StairIn[];
  solids: { el: CutElement; soft: boolean }[];
  slabs: { el: CutElement; house: string }[];
  /** 층마다의 외곽선(바깥 고리들과 안마당들) */
  rims: { floor: JoineryFloor; outer: Loops; yards: Loops }[];
  entrances: readonly string[];
  ground: number;
  mute: readonly string[];
  /** 요소를 바닥 z에서 본 자리(고르기를 바꿔도 다시 쓴다) */
  prints: Map<string, Segs>;
}

const width = (segs: Segs): number => (2 * Math.abs(areaOf(segs))) / (lengthOf(segs) || 1);
const all = (loops: Loops): Segs => loops.reduce<Segs>((l, p) => segsOf(p, l), []);
const touching = (a: Box, b: Box, by = 0): boolean => a[0] <= b[2] + by && a[2] >= b[0] - by && a[1] <= b[3] + by && a[3] >= b[1] - by;
const flatBox = (b: ArrayLike<number>): Box => [b[0]!, b[1]!, b[3]!, b[4]!];

/** 방의 밑면(아래를 보는 면)의 둘레. 닫히지 않은 형상은 위에서 본 그림자 */
function baseOf(shape: CutElement): Segs {
  const { P, T } = soup(shape);
  const side = sideOf(P, T, shape.meshes.every((m) => m.closed));
  if (!side) return shadowOf(shape);
  const own: number[] = [];
  for (let t = 0; t + 2 < T.length; t += 3) {
    const n = normalOf(P, T[t]!, T[t + 1]!, T[t + 2]!);
    if (n[2] * side < -0.5 * Math.hypot(...n)) own.push(T[t]!, T[t + 1]!, T[t + 2]!);
  }
  return own.length ? shadowIn(P, own) : shadowOf(shape);
}
/** 요소가 높이 lo와 hi 사이에서 차지한 자리: 그 사이의 단면들과, 서지 않은 면의 그림자 */
function printOf(el: CutElement, lo: number, hi: number): Segs {
  const { P, T } = soup(el);
  const out: Segs = [];
  /** 삼각형을 높이 사이로 자른 것 */
  const cut = (t: number): P3[] => {
    let ring = [0, 1, 2].map((k): P3 => [P[T[t + k]!]!, P[T[t + k]! + 1]!, P[T[t + k]! + 2]!]);
    for (const [z, up] of [[lo, 1], [hi, -1]] as const) {
      const next: P3[] = [];
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        const [da, db] = [(a[2] - z) * up, (b[2] - z) * up];
        if (da >= 0) next.push(a);
        if (da >= 0 !== db >= 0) next.push([0, 1, 2].map((k) => a[k]! + ((b[k]! - a[k]!) * da) / (da - db)) as P3);
      });
      ring = next;
    }
    return ring;
  };
  if (ROUND.test(el.layer)) {
    const points: P2[] = [];
    for (let t = 0; t + 2 < T.length; t += 3) for (const p of cut(t)) points.push([p[0], p[1]]);
    return points.length > 2 ? segsOf(hullOf(points, 1e-3).flat()) : out;
  }
  const levels = new Set<number>();
  const lean: number[] = [];
  for (let t = 0; t + 2 < T.length; t += 3) {
    const z = [0, 1, 2].map((k) => P[T[t + k]! + 2]!);
    if (z.every((v) => v <= lo) || z.every((v) => v >= hi)) continue;
    for (const v of z) if (v > lo + 5e-3 && v < hi - 5e-3) levels.add(Math.round(v * 200) / 200);
    const n = normalOf(P, T[t]!, T[t + 1]!, T[t + 2]!);
    if (Math.abs(n[2]) > 1e-4 * Math.hypot(...n)) lean.push(t);
  }
  let stops = [lo, ...[...levels].sort((a, b) => a - b), hi];
  if (stops.length > 9) stops = Array.from({ length: 9 }, (_, i) => lo + ((hi - lo) * i) / 8);
  for (let i = 1; i < stops.length; i++) {
    const { regions, lines } = bodyAt(el, (stops[i]! + stops[i - 1]!) / 2 + 1.3e-4);
    for (const r of regions) regionSegs(r, out);
    // 두께가 없는 면은 1 cm로
    for (const p of lines ?? []) for (let k = 0; k + 3 < p.length; k += 2) slab([p[k]!, p[k + 1]!], [p[k + 2]!, p[k + 3]!], 5e-3, out);
  }
  if (lean.length > 600) pour(out, shadowIn(P, lean.flatMap((t) => [T[t]!, T[t + 1]!, T[t + 2]!])));
  else
    for (const t of lean) {
      const p = cut(t).flatMap((q) => [q[0], q[1]]);
      const s = segsOf(p);
      const size = areaOf(s);
      if (Math.abs(size) < 1e-6) continue;
      pour(out, size > 0 ? s : segsOf(turned(p)));
    }
  return out;
}
type P3 = [number, number, number];
const pour = (to: Segs, from: Segs): void => {
  for (const v of from) to.push(v);
};
/** 고리를 거꾸로 */
const turned = (p: readonly number[]): number[] => Array.from({ length: p.length }, (_, i) => p[p.length - 2 - (i - (i % 2)) + (i % 2)]!);
/** 토막을 양옆과 양 끝으로 by만큼 넓힌 네모 */
function slab([ax, ay]: Readonly<P2>, [bx, by_]: Readonly<P2>, by: number, out: Segs): void {
  const l = Math.hypot(bx - ax, by_ - ay);
  if (!l) return;
  const [ux, uy] = [((bx - ax) / l) * by, ((by_ - ay) / l) * by];
  segsOf([ax - ux + uy, ay - uy - ux, bx + ux + uy, by_ + uy - ux, bx + ux - uy, by_ + uy + ux, ax - ux - uy, ay - uy + ux], out);
}

/** 문 하나를 평면에서: 개구부의 가운데와 폭의 방향 */
function doorOf(id: ExpressId, mark: string, { frame, sized, box, said, floor, w }: Gauged): Door | null {
  const [X, Y, Z] = frame as [number[], number[], number[]];
  if (Math.abs(Z[2]!) < 0.99 || !(w > 0)) return null;
  const [front, back] = box ? [box[4], box[5]] : ((p) => (p.length ? [p.reduce((m, v) => Math.min(m, v)), p.reduce((m, v) => Math.max(m, v))] : [0, 0]))((said.opening ?? []).flatMap((_, i, P) => (i % 3 ? [] : [Y[0]! * P[i]! + Y[1]! * P[i + 1]! + Y[2]! * P[i + 2]!])));
  const [s, t] = [(sized[0] + sized[2]) / 2, (front! + back!) / 2];
  return {
    id,
    mark,
    name: said.type,
    floor,
    z: sized[1] * Z[2]!,
    top: sized[3] * Z[2]!,
    c: [X[0]! * s + Y[0]! * t, X[1]! * s + Y[1]! * t],
    u: [X[0]!, X[1]!],
    n: [Y[0]!, Y[1]!],
    half: (sized[2] - sized[0]) / 2,
    deep: (back! - front!) / 2,
    w,
    ...(said.exit === undefined ? {} : { exit: said.exit }),
    ...(said.outer === undefined ? {} : { outer: said.outer }),
  };
}

/** 처음 연 파일과 보이는 겹친 파일의 방과 문과 계단과 막는 것들. 표들처럼 숨기기 · 격리와 상관없다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function walkSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<WalkSite | null> {
  const { builder, tree, index } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const found = await counted.rooms(stopped);
  if (!found || stopped()) return null;
  const joinery = found.rooms.length ? await counted.joinery(stopped) : null;
  const stairs = found.rooms.length ? await counted.stairs(stopped) : null;
  const areas = found.rooms.length ? await counted.areas(stopped) : null;
  const decks = found.rooms.length ? await counted.decks(stopped) : null;
  if (stopped() || (found.rooms.length && (!joinery || !areas))) return null;
  const scene = over ? over.scene(builder) : builder;
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const rooms = new Set(found.rooms.map((r) => r.id));
  const roleOf = (id: ExpressId): string | undefined => ((d) => (d === undefined ? undefined : decks?.survey.of.get(d)?.role))(decks?.owner.get(id));
  const every = planElements(scene.products, scene.meshes, (id) => !rooms.has(id) && (roleOf(id) !== undefined || !OUT.test(className(id))), className).filter((e) => e.bbox && !e.empty);
  const inDoor = (id: ExpressId): boolean => ((o) => o !== undefined && !!joinery?.survey.of.get(o)?.kind.door)(joinery?.owner.get(id));
  const houseAt = (floor: JoineryFloor | null): string => floor?.house ?? '';
  const kept = found.rooms.filter((r) => r.shape?.bbox);
  return {
    rooms: kept.map((room) => ({ room, segs: baseOf(room.shape!), z: room.shape!.bbox![2]!, house: houseAt(room.floor) })),
    bare: found.rooms.filter((r) => !kept.includes(r)),
    doors: joinery ? [...joinery.survey.of].flatMap(([id, { kind, one }]) => (kind.door ? (doorOf(id, kind.mark, one) ?? []) : [])) : [],
    stairs: stairs?.stairs ?? [],
    solids: every.filter((e) => roleOf(e.id) !== 'floor' && !inDoor(e.id)).map((el) => ({ el, soft: FURNITURE.test(el.layer) })),
    slabs: every.filter((e) => roleOf(e.id) === 'floor').map((el) => ({ el, house: '' })),
    rims: (areas?.floors ?? []).filter((f) => f.sizes).map((f) => ({ floor: f.floor, outer: f.lines[0].filter((l) => areaOf(segsOf(l)) > 0), yards: f.lines[0].filter((l) => areaOf(segsOf(l)) < 0) })),
    entrances: found.entrances.map(String),
    ground: -0.5 - (index.shift[2] ?? 0),
    mute: [...new Set([...found.mute, ...(joinery?.mute ?? []), ...(stairs?.mute ?? [])])],
    prints: new Map(),
  };
}

/** 한 바닥: 높이가 이어지는 방들 */
interface Deck {
  z: number;
  house: string;
  rooms: WalkSite['rooms'];
  box: Box;
  /** 막는 것의 둘레, 걸을 수 있는 바닥 */
  solid: Segs;
  floor: Segs;
  /** 방이 아닌 바닥 */
  extra: Cover | null;
  laid: boolean;
}
/** 문의 한쪽: 벽면의 점과 밖으로 나가는 방향 */
interface Mouth {
  at: P2;
  way: P2;
}

/** 방들을 높이가 이어지는 것끼리 */
function decksOf(site: WalkSite): Pick<Deck, 'z' | 'house' | 'rooms' | 'box'>[] {
  const out: Pick<Deck, 'z' | 'house' | 'rooms' | 'box'>[] = [];
  let last = -Infinity;
  for (const r of [...site.rooms].sort((a, b) => a.house.localeCompare(b.house) || a.z - b.z)) {
    const own = out.at(-1);
    const box = boxOf(r.segs);
    if (own && own.house === r.house && r.z - last <= STEP) (own.rooms.push(r), (own.box = [Math.min(own.box[0], box[0]), Math.min(own.box[1], box[1]), Math.max(own.box[2], box[2]), Math.max(own.box[3], box[3])]));
    else out.push({ z: r.z, house: r.house, rooms: [r], box });
    last = r.z;
  }
  // 가장 넓은 높이를 바닥으로
  for (const d of out) {
    const by = new Map<number, number>();
    for (const r of d.rooms) ((k) => by.set(k, (by.get(k) ?? 0) + Math.abs(areaOf(r.segs))))(Math.round(r.z * 100) / 100);
    d.z = [...by].reduce((m, x) => (x[1] > m[1] ? x : m))[0];
  }
  return out;
}

type Span = [number, number];
/** 점 o를 지나 n을 따라가는 줄에서 도형(segs — at은 볼 토막들)의 속인 구간 가운데 o에 가장 가까운 것 */
function spanOn(segs: Segs, at: readonly number[], within: Cover, o: P2, n: P2): Span | null {
  const stops: number[] = [];
  for (const i of at) {
    const [ax, ay, bx, by] = [segs[i]! - o[0], segs[i + 1]! - o[1], segs[i + 2]! - o[0], segs[i + 3]! - o[1]];
    const [sa, sb] = [n[0] * ay - n[1] * ax, n[0] * by - n[1] * bx];
    if (sa > 0 === sb > 0) continue;
    const k = sa / (sa - sb);
    const t = n[0] * (ax + (bx - ax) * k) + n[1] * (ay + (by - ay) * k);
    if (Math.abs(t) < REACH) stops.push(t);
  }
  stops.sort((a, b) => a - b);
  const far = ([a, b]: Readonly<Span>): number => Math.max(0, a, 0 - b);
  let best: Span | null = null;
  [-REACH, ...stops].forEach((a, i, l) => {
    const b = l[i + 1] ?? REACH;
    const m = (a + b) / 2;
    if (b - a > 1e-4 && within.has(o[0] + n[0] * m, o[1] + n[1] * m) && (!best || far([a, b]) < far(best))) best = [a, b];
  });
  return best;
}
/** 두 방의 벽 없이 뚫린 사이들. solids는 상자마다의 막는 것 */
function* jointsOf(rooms: WalkSite['rooms'], solids: Shelf<Segs>): Paced<Segs> {
  const edges: number[] = [];
  const own: number[] = [];
  rooms.forEach((r, i) => {
    for (const l of loopsIn(r.segs)) segsOf(l, edges);
    while (own.length < edges.length / 4) own.push(i);
  });
  const near = new Near(edges);
  const out: Segs = [];
  for (let i = 0; i < edges.length; i += 4) {
    if (i % 128 === 0) yield;
    const [ax, ay, bx, by] = [edges[i]!, edges[i + 1]!, edges[i + 2]!, edges[i + 3]!];
    const l = Math.hypot(bx - ax, by - ay);
    if (l < 0.05) continue;
    const [ux, uy] = [(bx - ax) / l, (by - ay) / l];
    for (const j of near.at([Math.min(ax, bx) - THICK, Math.min(ay, by) - THICK, Math.max(ax, bx) + THICK, Math.max(ay, by) + THICK])) {
      if (j <= i || own[j / 4] === own[i / 4]) continue;
      const [cx, cy, dx, dy] = [edges[j]! - ax, edges[j + 1]! - ay, edges[j + 2]! - ax, edges[j + 3]! - ay];
      const m = Math.hypot(dx - cx, dy - cy);
      if (m < 0.05 || (ux * (dx - cx) + uy * (dy - cy)) / m > -0.999) continue;
      // 바깥(오른쪽)으로 떨어진 거리
      const [g0, g1] = [cx * uy - cy * ux, dx * uy - dy * ux];
      const far = Math.max(g0, g1);
      if (Math.min(g0, g1) < -0.02 || far > THICK || far < 1e-4) continue;
      const [lo, hi] = [Math.max(0, ux * dx + uy * dy), Math.min(l, ux * cx + uy * cy)];
      if (hi - lo < (far < 0.06 ? 0.05 : 0.3)) continue;
      const at = (s: number, t: number): number[] => [ax + ux * s + uy * t, ay + uy * s - ux * t];
      const wall = (s: number): number => g1 + ((g0 - g1) * (s - (ux * dx + uy * dy))) / (ux * (cx - dx) + uy * (cy - dy));
      const patch = segsOf([...at(lo, 0), ...at(lo, wall(lo)), ...at(hi, wall(hi)), ...at(hi, 0)]);
      const box = boxOf(patch);
      const blocks: Segs = [];
      solids.some(box, (s) => {
        pour(blocks, s);
        return false;
      });
      const open = blocks.length ? yield* outlineOf([patch, blocks], (has) => has(0) && !has(1)) : patch;
      for (const p of open ? patchesOf(loopsIn(open)) : []) {
        // 두 방에 다 닿은 것만: 벽과 방의 테두리 사이의 틈은 지나는 데가 아니다
        const depth = p.loops[0]!.reduce<[number, number]>((d, v, k, a) => (k % 2 ? d : ((t) => [Math.min(d[0], t), Math.max(d[1], t)])((v - ax) * uy - (a[k + 1]! - ay) * ux)), [Infinity, -Infinity]);
        if (depth[0] < 2e-3 && depth[1] > Math.min(g0, g1) - 2e-3) pour(out, all(p.loops));
      }
    }
  }
  return out;
}

/** 바닥 하나를 짓는다. blocks는 문의 자리들 */
function* deckFloor(site: WalkSite, d: Pick<Deck, 'z' | 'house' | 'rooms' | 'box'>, ask: Pick<WalkAsk, 'furniture'>): Paced<{ deck: Deck; doors: { door: Door; mouths: [Mouth, Mouth] }[] } | null> {
  const [lo, hi] = [d.z + LOW, d.z + HIGH];
  const print = (el: CutElement, from: number, to: number): Segs => {
    const key = `${el.id} ${from} ${to}`;
    let got = site.prints.get(key);
    if (!got) site.prints.set(key, (got = printOf(el, from, to)));
    return got;
  };
  // 바닥판. 방들을 거의 덮으면 방이 아닌 데까지 이 바닥이다
  const plates: Segs = [];
  const box: Box = [...d.box];
  for (const { el } of site.slabs) {
    const b = el.bbox!;
    if (b[5]! <= d.z - STEP || b[5]! >= d.z + STEP || !touching(flatBox(b), d.box)) continue;
    pour(plates, shadowOf(el));
    [box[0], box[1], box[2], box[3]] = [Math.min(box[0], b[0]!), Math.min(box[1], b[1]!), Math.max(box[2], b[3]!), Math.max(box[3], b[4]!)];
  }
  for (const s of site.stairs) for (const t of s.gauge.runs.flatMap((r) => r.treads)) if (Math.abs(t.z - d.z) <= LOW && t.loops.length && touching(boxOf(t.loops.flat()), d.box)) pour(plates, all(t.loops));
  const rooms: Segs = [];
  for (const r of d.rooms) pour(rooms, r.segs);
  yield;
  const met = plates.length ? yield* outlineOf([rooms, plates], (has) => has(0) && has(1)) : null;
  const union = yield* outlineOf([rooms], (has) => has(0));
  if (!union) return null;
  const laid = !!met && areaOf(met) >= LAID * areaOf(union);
  if (laid) d = { ...d, box };
  const shelf = new Shelf<Segs>();
  const solids: Segs = [];
  const block = (s: Segs): void => {
    if (!s.length) return;
    shelf.add(boxOf(s), s);
    pour(solids, s);
  };
  for (const { el, soft } of site.solids) {
    const b = el.bbox!;
    if ((soft && !ask.furniture) || b[2]! >= hi || b[5]! <= lo || !touching(flatBox(b), d.box, THICK)) continue;
    yield;
    block(print(el, lo, hi));
  }
  // 이 바닥을 뚫고 내려가는 계단: 머리 위가 모자란 디딤판의 자리는 허공이다
  for (const s of site.stairs)
    for (const t of s.gauge.runs.flatMap((r) => r.treads)) {
      const own = all(t.loops);
      if (!own.length || !touching(boxOf(own), d.box)) continue;
      if (t.z < d.z - LOW && t.z > d.z - 2) block(own);
    }
  const solid = solids.length ? yield* outlineOf([solids], (has) => has(0)) : [];
  if (!solid) return null;
  const within = new Cover(solid);
  const rays = new Near(solid);
  const jamb = (o: P2, n: P2): Span | null => spanOn(solid, rays.at(boxOf([o[0] - n[0] * REACH, o[1] - n[1] * REACH, o[0] + n[0] * REACH, o[1] + n[1] * REACH])), within, o, n);
  const doors = site.doors.flatMap((door): { door: Door; mouths: [Mouth, Mouth] }[] => {
    if (door.z < d.z - 0.3 || door.z > d.z + 0.5 || (d.house && door.floor?.house && door.floor.house !== d.house) || !touching([door.c[0], door.c[1], door.c[0], door.c[1]], d.box, THICK)) return [];
    // 양옆 벽의 두께: 한쪽이 직각인 벽에 붙었으면 다른 쪽의 것이 된다
    const sides = [1, -1].flatMap((side) => ((j) => (j ? [j] : []))(jamb([door.c[0] + door.u[0] * side * (door.half + 0.03), door.c[1] + door.u[1] * side * (door.half + 0.03)], door.n)));
    let [lo, hi] = [sides.reduce((m, j) => Math.max(m, j[0]), -Infinity), sides.reduce((m, j) => Math.min(m, j[1]), Infinity)];
    if (lo >= hi) [lo, hi] = sides.reduce((m, j) => (j[1] - j[0] < m[1] - m[0] ? j : m));
    if (!(hi - lo < STOUT)) {
      // 폭이 문과 같은 복도의 끝에 있는 문은 양옆이 다 직각인 벽이다(그 벽도 옆방의 문에서 끊긴다). 문 위에 걸친 벽의 두께를 본다
      const lintel: Segs = [];
      for (const { el, soft } of site.solids) if (!soft && el.bbox![2]! < door.top && el.bbox![5]! > door.top + 0.07 && touching(flatBox(el.bbox!), [door.c[0], door.c[1], door.c[0], door.c[1]], 0.6)) for (const r of bodyAt(el, door.top + 0.05).regions) regionSegs(r, lintel);
      const over = spanOn(lintel, lintel.flatMap((_, i) => (i % 4 ? [] : [i])), new Cover(lintel), door.c, door.n);
      if (over && over[1] - over[0] < THICK) [lo, hi] = over;
      else if (!(hi - lo < THICK)) [lo, hi] = [-door.deep, door.deep];
    }
    const mouth = (sign: 1 | -1, t: number): Mouth => ({ at: [door.c[0] + door.n[0] * t, door.c[1] + door.n[1] * t], way: [door.n[0] * sign, door.n[1] * sign] });
    return [{ door, mouths: [mouth(1, hi), mouth(-1, lo)] }];
  });
  const blocks: Segs = [];
  for (const { door: { u, half }, mouths: [a, b] } of doors) {
    const s = segsOf([[a.at, -1], [a.at, 1], [b.at, 1], [b.at, -1]].flatMap(([p, k]) => [(p as P2)[0] + u[0] * half * (k as number), (p as P2)[1] + u[1] * half * (k as number)]));
    const own = areaOf(s) > 0 ? s : segsOf([[b.at, -1], [b.at, 1], [a.at, 1], [a.at, -1]].flatMap(([p, k]) => [(p as P2)[0] + u[0] * half * (k as number), (p as P2)[1] + u[1] * half * (k as number)]));
    pour(blocks, own);
    shelf.add(boxOf(own), own);
  }
  const pick = function* (inside: (has: (g: number) => boolean) => boolean, least: number, slim: number): Paced<Segs> {
    const got = yield* outlineOf([rooms, plates, solids, blocks], inside);
    return (got ? patchesOf(loopsIn(got)) : []).filter((p) => p.area >= least && width(all(p.loops)) >= slim).flatMap((p) => all(p.loops));
  };
  const voids = laid ? yield* pick((has) => has(0) && !has(1) && !has(2) && !has(3), HOLE, WIDE / 2) : [];
  const extra = laid ? yield* pick((has) => !has(0) && has(1) && !has(2) && !has(3), HOLE, SLIM / 2) : [];
  const joints = yield* jointsOf(d.rooms, shelf);
  const first = yield* outlineOf([rooms, extra, joints, solids, blocks, voids], (has) => (has(0) || has(1) || has(2)) && !has(3) && !has(4) && !has(5));
  if (!first) return null;
  // 사람이 지나지 못하는 틈을 막는다
  const cracks: Segs = [];
  for (const p of patchesOf(loopsIn(first))) for (const n of yield* necksIn(new Sight(p.loops), SLIM - 1e-4, 0.02)) slab(n.a, n.b, 1e-3, cracks);
  const floor = cracks.length ? yield* outlineOf([first, cracks], (has) => has(0) && !has(1)) : first;
  return floor && { deck: { ...d, solid, floor, extra: extra.length ? new Cover(extra) : null, laid }, doors };
}

interface Goal {
  gate: Gate;
}
/** 목적지로 쓸 문이나 계단의 끝 */
interface Usable {
  deck: number;
  goal: number;
  door?: Door;
  mouth?: Mouth;
}
/** 바닥과 바닥을 잇는 낮은 계단: 두 끝과 그 사이의 길이(위에서 본 것) */
interface Link {
  ends: readonly [{ deck: number; mouth: Mouth }, { deck: number; mouth: Mouth }];
  long: number;
}
/** 셈할 것을 모두 이은 그림: 바닥의 덩어리들과 점들 */
interface Net {
  areas: Sight[];
  decks: number[];
  spots: Spot[];
  heights: number[];
}

/** 방마다의 길. site는 한 번 모은 것 */
export function* walkOut(site: WalkSite, ask: WalkAsk): Paced<WalksFound> {
  const failed: string[] = [];
  const floors: { deck: Deck; doors: { door: Door; mouths: [Mouth, Mouth] }[] }[] = [];
  for (const d of decksOf(site)) {
    const got = yield* deckFloor(site, d, ask);
    if (got) floors.push(got);
    else for (const name of new Set(d.rooms.map((r) => r.room.floor?.name ?? ''))) failed.push(name);
  }
  const decks = floors.map((f) => f.deck);
  const { gates, goals, usable, links, blind } = gatesOf(site, floors, ask);
  type Solved = Omit<WalkRoom, 'room' | 'floor'>;
  const solve = (off: number, only?: ReadonlySet<ExpressId>): Paced<Map<ExpressId, Solved>> => solveAt(floors, goals, usable, links, off, only);
  const best = yield* solve(ask.off);
  // 띄우면 닿지 못하거나 일부에만 닿는 방: 띄우지 않으면 나아지는지 보고, 나아지면 꼭 두 배인 사이부터 반씩 줄여 본다
  if (ask.off > 0) {
    let left = new Set([...best].flatMap(([id, r]) => (r.first && !r.lost ? [] : [id])));
    if (left.size) {
      const bare = yield* solve(0, left);
      left = new Set([...left].filter((id) => ((was, now) => (was.first ? !!now?.first && (now.lost ?? 0) < was.lost! / 2 : !!now?.first || now?.why !== was.why))(best.get(id)!, bare.get(id))));
      const most = decks.reduce((m, d) => d.box.reduce((n, v) => Math.max(n, Math.abs(v)), m), 0);
      const nearly = ask.off - Math.min(ask.off / 4, Math.max(HAIR, most * 2 ** -18));
      for (const off of [nearly, ask.off / 2, ask.off / 4, 0]) {
        if (!left.size) break;
        const got = off ? yield* solve(off, left) : bare;
        for (const id of [...left]) {
          const r = got.get(id);
          if (!r || (off && (!r.first || r.lost))) continue;
          best.set(id, r.first && off < nearly ? { ...r, tight: off } : r);
          left.delete(id);
        }
      }
    }
  }
  const rooms: WalkRoom[] = [
    ...site.rooms.map(({ room }): WalkRoom => ({ room, floor: room.floor, ...(best.get(room.id) ?? { why: 'cut' as const }) })),
    ...site.bare.map((room): WalkRoom => ({ room, floor: room.floor, why: 'bare' })),
  ];
  const order = new Intl.Collator('en', { numeric: true });
  rooms.sort((a, b) => (a.floor?.house ?? '').localeCompare(b.floor?.house ?? '') || (a.floor?.z ?? 0) - (b.floor?.z ?? 0) || order.compare(a.room.fact.number, b.room.fact.number) || a.room.id - b.room.id);
  const byFloor = new Map<string, { floor: JoineryFloor; solid: Loops; rooms: WalkRoom[] }>();
  for (const r of rooms) {
    if (!r.floor) continue;
    const own = byFloor.get(r.floor.key) ?? { floor: r.floor, solid: [], rooms: [] };
    byFloor.set(r.floor.key, own);
    own.rooms.push(r);
  }
  for (const f of byFloor.values()) f.solid = decks.filter((d) => d.rooms.some((r) => r.room.floor?.key === f.floor.key)).flatMap((d) => loopsIn(d.solid));
  return { rooms, gates, blind, mute: site.mute, floors: [...byFloor.values()], failed };
}

/** 문과 계단이 어디로 나는지 정한다. usable은 바닥마다 목적지로 쓸 문과 계단의 끝들 */
function gatesOf(site: WalkSite, floors: readonly { deck: Deck; doors: { door: Door; mouths: [Mouth, Mouth] }[] }[], { picked }: WalkAsk): { gates: Gate[]; goals: Goal[]; usable: Usable[]; links: Link[]; blind: number } {
  const covers = floors.map((f) => new Cover(f.deck.floor));
  const inside = (i: number, { at, way }: Mouth): boolean => [0.02, 0.1, 0.3].some((t) => covers[i]!.has(at[0] + way[0] * t, at[1] + way[1] * t));
  type Seen = { door: Door; deck: number; side: 'both' | 'out' | 'yard' | 'blind'; key: string };
  const seen: Seen[] = [];
  floors.forEach((f, i) => {
    for (const { door, mouths } of f.doors) {
      const on = mouths.map((m) => inside(i, m) || floors.some((o, j) => j !== i && o.doors.some((x) => x.door === door) && inside(j, m)));
      if (!on.some(Boolean)) continue;
      const rim = site.rims.filter((r) => (r.floor.house ?? '') === f.deck.house || !r.floor.house).sort((a, b) => Math.abs(a.floor.z - f.deck.z) - Math.abs(b.floor.z - f.deck.z))[0];
      const { at, way } = mouths[on[0] ? 1 : 0];
      const [x, y] = [at[0] + way[0] * 0.4, at[1] + way[1] * 0.4];
      const inLoop = (l: Loops): boolean => l.some((p) => new Cover(segsOf(areaOf(segsOf(p)) > 0 ? p : turned(p))).has(x, y));
      const known = rim && Math.abs(rim.floor.z - f.deck.z) < 1;
      const key = f.deck.rooms[0]!.room.floor?.key ?? '';
      seen.push({ door, deck: i, key, side: on[0] && on[1] ? 'both' : known && inLoop(rim.yards) ? 'yard' : known && !inLoop(rim.outer) ? 'out' : 'blind' });
    }
  });
  const outward = (s: Seen): boolean => s.side === 'out' || (s.side !== 'both' && s.side !== 'yard' && s.door.outer === true);
  // 드나드는 층의 높이: 건물마다
  const entrance = new Map<string, number[]>();
  for (const house of new Set(floors.map((f) => f.deck.house))) {
    const own = floors.map((f, i) => ({ f, i })).filter((x) => x.f.deck.house === house);
    const told = own.filter((x) => x.f.deck.rooms.some((r) => site.entrances.includes(r.room.floor?.key ?? '')));
    if (told.length) {
      entrance.set(house, told.map((x) => x.f.deck.z));
      continue;
    }
    const doored = own.filter((x) => seen.some((s) => s.deck === x.i && outward(s) && s.door.exit !== false));
    const up = doored.filter((x) => x.f.deck.z >= site.ground);
    const low = (up.length ? up : doored).reduce((m, x) => Math.min(m, x.f.deck.z), Infinity);
    if (Number.isFinite(low)) entrance.set(house, [low]);
  }
  const at = (deck: number): number => ((d) => ((l) => (l ? (l.some((z) => Math.abs(z - d.z) <= STEP) ? 0 : Math.sign(d.z - l.reduce((m, z) => (Math.abs(z - d.z) < Math.abs(m - d.z) ? z : m)))) : NaN))(entrance.get(d.house)))(floors[deck]!.deck);
  const gates: Gate[] = [];
  const goals: Goal[] = [];
  const usable: Usable[] = [];
  const links: Link[] = [];
  const nameOf = (deck: number): string => floors[deck]!.deck.rooms[0]!.room.floor?.name ?? '';
  const made = new Map<ExpressId, Gate>();
  for (const s of seen) {
    const { door } = s;
    if (made.has(door.id)) continue;
    const said = picked.get(door.id);
    const gate: Gate = { id: door.id, door: true, mark: door.mark, name: door.name, floor: door.floor?.name ?? nameOf(s.deck) };
    const level = at(s.deck);
    if (said !== undefined) said ? (gate.yes = 'picked') : (gate.no = 'dropped');
    else if (door.exit) gate.yes = 'exit';
    else if (s.side === 'both') gate.no = 'inner';
    else if (door.exit === false) gate.no = 'denied';
    else if (outward(s)) level === 0 ? (gate.yes = door.outer ? 'outer' : 'shape') : (gate.no = 'upper');
    else gate.no = s.side === 'yard' ? 'yard' : 'blind';
    made.set(door.id, gate);
    gates.push(gate);
    if (gate.yes) usable.push({ deck: s.deck, goal: goals.push({ gate }) - 1, door });
  }
  // 계단의 두 끝
  let blind = 0;
  for (const stair of site.stairs) {
    const { gauge, mark, name, id } = stair;
    if (!gauge.runs.length) {
      blind++;
      continue;
    }
    const gate: Gate = { id, door: false, mark, name, floor: stair.floor?.name ?? '' };
    const said = picked.get(id);
    const ends: { deck: number; mouth: Mouth; down: boolean }[] = [];
    let tall = 0;
    for (const r of gauge.runs) {
      const { noses, treads, rises } = r;
      const low = r.ends[0]?.z ?? treads[0]!.z - (rises[0] ?? 0.17);
      const high = r.ends[1]?.z ?? treads.at(-1)!.z + (rises.at(-1) ?? 0.17);
      tall = Math.max(tall, high - low);
      const back = (n: Readonly<P2>): P2 => [0 - n[0], 0 - n[1]];
      const on = (z: number, box: P2): number => floors.findIndex((f) => Math.abs(f.deck.z - z) <= STEP + 0.05 && touching([...box, ...box], f.deck.box, 1) && (!f.deck.house || !stair.floor?.house || f.deck.house === stair.floor.house));
      const put = (deck: number, m: P2, way: P2, down: boolean): void => void (deck >= 0 && ends.push({ deck, mouth: { at: m, way }, down }));
      put(on(low, noses[0]!.m), noses[0]!.m, noses[0]!.n, false);
      put(on(high, noses.at(-1)!.m), noses.at(-1)!.m, back(noses.at(-1)!.n), true);
      // 층의 높이와 같은 참에서도 오르내린다
      treads.forEach((t, i) => {
        if (!t.landing || i === 0 || i === treads.length - 1) return;
        const deck = floors.findIndex((f) => Math.abs(f.deck.z - t.z) <= 0.05 && touching([...noses[i]!.m, ...noses[i]!.m], f.deck.box, 1));
        put(deck, noses[i]!.m, back(noses[i]!.n), true);
        put(deck, noses[i + 1]!.m, noses[i + 1]!.n, false);
      });
    }
    if (tall < SHORT) {
      const [low, high] = [ends.find((e) => !e.down), ends.find((e) => e.down)];
      if (low && high) links.push({ ends: [low, high], long: gauge.runs[0]!.path.reduce((s, p, i, l) => s + (i ? gap(l[i - 1]!, p) : 0), 0) });
      continue;
    }
    // 드나드는 층의 위에서는 내려가는 쪽, 밑에서는 오르는 쪽. 드나드는 층을 모르면 둘 다
    const fit = ends.filter((e) => ((level) => Number.isNaN(level) || (level > 0 && e.down) || (level < 0 && !e.down) || said === true)(at(e.deck)));
    if (said === false) gate.no = 'dropped';
    else if (said === undefined && stair.exit === false) gate.no = 'denied';
    else if (!fit.length) gate.no = 'away';
    else {
      gate.yes = said ? 'picked' : stair.exit ? 'exit' : 'stair';
      const goal = goals.push({ gate }) - 1;
      for (const e of fit) usable.push({ deck: e.deck, goal, mouth: e.mouth });
    }
    gates.push(gate);
  }
  return { gates, goals, usable, links, blind };
}

/** 벽에서 off만큼 띄워 모든 방(only가 있으면 그 방들)의 길을 */
function* solveAt(floors: readonly { deck: Deck; doors: { door: Door; mouths: [Mouth, Mouth] }[] }[], goals: readonly Goal[], usable: readonly Usable[], links: readonly Link[], off: number, only?: ReadonlySet<ExpressId>): Paced<Map<ExpressId, Omit<WalkRoom, 'room' | 'floor'>>> {
  const net: Net = { areas: [], decks: [], spots: [], heights: [] };
  const wides: Sight[][] = [];
  for (const [i, { deck }] of floors.entries()) {
    const loops = loopsIn(deck.floor);
    wides.push(patchesOf(loops).map((p) => new Sight(p.loops)));
    const segs = off ? yield* shrunk(deck.floor, loops, off) : deck.floor;
    for (const p of segs ? patchesOf(loopsIn(segs)) : []) {
      if (p.area < 1e-4) continue;
      net.decks.push(i);
      net.areas.push(new Sight(p.loops));
    }
    yield;
  }
  const put = (spot: Spot, z: number): number => (net.heights.push(z), net.spots.push(spot) - 1);
  const join = (a: number, b: number, long = gap(net.spots[a]!.at, net.spots[b]!.at)): void => {
    net.spots[a]!.to.push({ spot: b, long });
    net.spots[b]!.to.push({ spot: a, long });
  };
  net.areas.forEach((s, area) => s.horns().forEach((h) => put({ at: h.at, area, to: [] }, floors[net.decks[area]!]!.deck.z)));
  /** 벽면의 점에서 바닥으로 들어선 점. 없으면 -1 */
  const seat = (deck: number, { at, way }: Mouth): number => {
    const to: P2 = [at[0] + way[0] * off, at[1] + way[1] * off];
    const near = net.areas.flatMap((s, area) => (net.decks[area] === deck && touching([...to, ...to], s.box, off + 0.3) ? s.closest(to, off + 0.3).slice(0, 12).map((p) => ({ p, area, far: gap(p, to) })) : [])).sort((a, b) => a.far - b.far);
    const own = wides[deck]!.find((s) => s.has(at[0] + way[0] * 1e-3, at[1] + way[1] * 1e-3, 5e-3)) ?? null;
    const got = near.find((x) => x.far < 1e-3 || !own || own.sees(at, x.p) || own.sees([at[0] + way[0] * 2e-3, at[1] + way[1] * 2e-3], x.p));
    return got ? put({ at: got.p, area: got.area, to: [] }, floors[deck]!.deck.z) : -1;
  };
  /** 목적지인 문 */
  const exits = new Map(usable.flatMap((u) => (u.door ? [[u.door.id, u.goal] as const] : [])));
  const hubs = new Map<ExpressId, number>();
  const doorAt: Door[] = [];
  for (const [i, f] of floors.entries())
    for (const { door, mouths: [a, b] } of f.doors) {
      const z = f.deck.z;
      let hub = hubs.get(door.id);
      if (hub === undefined) {
        const goal = exits.get(door.id);
        hub = put({ at: [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2], area: -1, to: [], door: doorAt.push(door) - 1, ...(goal === undefined ? {} : { goal }) }, z);
        hubs.set(door.id, hub);
      }
      for (const m of [a, b]) {
        const s = seat(i, m);
        if (s < 0) continue;
        const face = put({ at: m.at, area: -1, to: [] }, z);
        join(face, hub);
        join(face, s);
      }
    }
  for (const { deck, goal, mouth } of usable) {
    if (!mouth) continue;
    const end = put({ at: mouth.at, area: -1, to: [], goal }, floors[deck]!.deck.z);
    const s = seat(deck, mouth);
    if (s >= 0) join(end, s);
  }
  for (const { ends, long } of links) {
    const [a, b] = ends.map(({ deck, mouth }) => {
      const end = put({ at: mouth.at, area: -1, to: [] }, floors[deck]!.deck.z);
      const s = seat(deck, mouth);
      if (s >= 0) join(end, s);
      return end;
    }) as [number, number];
    join(a, b, long);
  }
  yield;
  const reaches = yield* spread(net.areas, net.spots);
  const fields = net.areas.map((s, area) => new Field(s, area, net.spots, reaches));
  const necks = new Map<Sight, Shelf<Neck>>();
  const out = new Map<ExpressId, Omit<WalkRoom, 'room' | 'floor'>>();
  /** 자리 at에서 목적지까지의 길을 되짚는다 */
  const wayOf = function* (deck: number, at: P2, { long, spot, goal }: { long: number; spot: number; goal: number }): Paced<{ way: Way; loose: boolean }> {
    const [points, heights, doors]: [P2[], number[], Way['doors']] = [[at], [floors[deck]!.deck.z], []];
    let neck: Neck | null = null;
    let loose = false;
    let on = deck;
    let from: Pick<Spot, 'at' | 'area' | 'door'> = { at, area: net.spots[spot]!.area };
    for (let s = spot; s >= 0; ) {
      const own = net.spots[s]!;
      const reach: Reach = reaches[s]!.find((r) => r.goal === goal)!;
      if (own.area >= 0) on = net.decks[own.area]!;
      // 문과 낮은 계단의 속이 아닌 토막에서. 문 앞에서 띄운 자리까지도 바닥이다
      if (own.door !== undefined) ((d) => doors.push({ id: d.id, mark: d.mark, w: d.w }))(doorAt[own.door]!);
      else if (from.door === undefined && (own.area >= 0 || from.area >= 0) && gap(from.at, own.at) > 1e-6) {
        const m: P2 = [(from.at[0] + own.at[0]) / 2, (from.at[1] + own.at[1]) / 2];
        const wide = wides[on]!.find((w) => w.has(...m));
        if (wide) {
          let shelf = necks.get(wide);
          if (!shelf) {
            necks.set(wide, (shelf = new Shelf<Neck>()));
            for (const n of yield* necksIn(wide, WIDEST)) shelf.add(boxOf([...n.a, ...n.b]), n);
          }
          neck = narrowest(wide, { near: (b) => ((l: Neck[]) => (shelf!.some(b, (n) => (l.push(n), false)), l))([]) }, from.at, own.at, neck);
        }
        const { extra } = floors[on]!.deck;
        if (extra) for (let k = 1; k < 8 && !loose; k++) loose = extra.has(from.at[0] + ((own.at[0] - from.at[0]) * k) / 8, from.at[1] + ((own.at[1] - from.at[1]) * k) / 8);
      }
      if (gap(points.at(-1)!, own.at) > 1e-6 || heights.at(-1) !== net.heights[s]) {
        points.push(own.at);
        heights.push(net.heights[s]!);
      }
      from = own;
      s = reach.next;
    }
    return { way: { gate: goals[goal]!.gate, long, ...straight(points, heights), doors, neck }, loose };
  };
  for (const [i, { deck, doors }] of floors.entries()) {
    const areas = net.areas.flatMap((_, area) => (net.decks[area] === i ? [area] : []));
    for (const { room, segs } of deck.rooms) {
      if (only && !only.has(room.id)) continue;
      yield;
      const box = boxOf(segs);
      const cover = new Cover(segs);
      const parts: { area: number; patch: Patch }[] = [];
      for (const area of areas) {
        const s = net.areas[area]!;
        if (!touching(box, s.box)) continue;
        // 덩어리가 모두 이 방의 것이면 그대로, 여러 방이 트였으면 이 방의 몫만
        const whole = s.loops.every((l) => l.every((v, k) => k % 2 || cover.has(v, l[k + 1]!) || onRim(segs, v, l[k + 1]!)));
        if (whole) {
          parts.push({ area, patch: { loops: s.loops, area: areaOf(s.edges) } });
          continue;
        }
        const own = yield* outlineOf([s.edges, segs], (has) => has(0) && has(1));
        for (const patch of own ? patchesOf(loopsIn(own)) : []) if (patch.area > 1e-4) parts.push({ area, patch });
      }
      if (!parts.length) {
        // 바닥이 없는 까닭: 뚫렸거나, 붙은 것이 다 차지했거나
        const free = yield* outlineOf([segs, deck.solid], (has) => has(0) && !has(1));
        out.set(room.id, { why: free && areaOf(free) > 0.25 && deck.laid && !off ? 'void' : 'full' });
        continue;
      }
      // 띄운 바닥이 방의 좁은 데를 빠뜨렸는지: 그러면 띄우는 거리를 줄여야 한다
      if (off && (yield* missed(segs, wides[i]!, parts, off))) {
        out.set(room.id, { why: 'full' });
        continue;
      }
      let far: { at: P2; long: number; area: number } | null = null;
      let lost = 0;
      for (const { area, patch } of parts) {
        const got = yield* farthest(fields[area]!, patch.loops);
        if (!got) lost += patch.area;
        else if (!far || got.long > far.long) far = { ...got, area };
      }
      if (!far) {
        const open = parts.some(({ area }) => net.spots.some((s) => s.area === area && s.to.length));
        const linked = open || doors.some(({ mouths }) => mouths.some((m) => cover.has(m.at[0] + m.way[0] * 0.05, m.at[1] + m.way[1] * 0.05))) || parts.some(({ area }) => net.areas[area]!.edges.some((v, k, e) => k % 2 === 0 && !cover.has(v, e[k + 1]!) && !onRim(segs, v, e[k + 1]!)));
        out.set(room.id, { why: linked ? 'cut' : 'shut' });
        continue;
      }
      const field = fields[far.area]!;
      const one = field.from(far.at)!;
      const two = field.from(far.at, one.goal);
      const first = yield* wayOf(i, far.at, one);
      const second = two && (yield* wayOf(i, far.at, two));
      out.set(room.id, { first: first.way, ...(second ? { second: second.way } : {}), ...(lost > 1 ? { lost } : {}), ...(first.loose ? { loose: true as const } : {}) });
    }
  }
  return out;
}
/** 방에서 벽에서 off만큼 띄워 설 수 없는 넓은 데가 있는지: 띄운 바닥을 다시 부풀려도 덮이지 않는 데 */
function* missed(segs: Segs, floor: readonly Sight[], parts: readonly { patch: Patch }[], off: number): Paced<boolean> {
  const band: Segs = [];
  for (const { patch } of parts) {
    const rim = all(patch.loops);
    pour(band, rim);
    for (let i = 0; i + 3 < rim.length; i += 4) slab([rim[i]!, rim[i + 1]!], [rim[i + 2]!, rim[i + 3]!], off * 1.5, band);
  }
  const box = boxOf(segs);
  const own: Segs = [];
  for (const s of floor) if (touching(s.box, box)) pour(own, s.edges);
  const left = yield* outlineOf([segs, own, band], (has) => has(0) && has(1) && !has(2));
  return (left ? patchesOf(loopsIn(left)) : []).some((p) => p.area >= HOLE && width(all(p.loops)) >= SLIM / 2);
}
/** 점이 둘레의 토막에 붙었는지 */
function onRim(segs: Segs, x: number, y: number): boolean {
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [dx, dy] = [segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
    const t = Math.max(0, Math.min(1, ((x - segs[i]!) * dx + (y - segs[i + 1]!) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(x - segs[i]! - dx * t, y - segs[i + 1]! - dy * t) <= 1e-3) return true;
  }
  return false;
}
/** 한 직선에 놓인 가운데 점을 뺀다 */
function straight(points: P2[], heights: number[]): { points: P2[]; heights: number[] } {
  const [out, high]: [P2[], number[]] = [[], []];
  points.forEach((p, i) => {
    const h = heights[i]!;
    // 같은 자리에 거듭 놓인 점은 하나로
    if (out.length && high.at(-1) === h && gap(out.at(-1)!, p) < 1e-4 && i < points.length - 1) return;
    const [a, b] = [out.at(-2), out.at(-1)];
    if (a && b && high.at(-1) === h && high.at(-2) === h && gap(a, b) + gap(b, p) - gap(a, p) <= 1e-7) (out.pop(), high.pop());
    out.push(p);
    high.push(h);
  });
  return { points: out, heights: high };
}
