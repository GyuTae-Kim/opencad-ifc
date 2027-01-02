/**
 * 방마다 밖이나 계단까지 걸어 나가는 길(96차, 순수 — DOM 없음): 무엇이 걸을 수 있는 바닥이고 어디로 나가는지. 앱은 나가는 길의 표를 고를 때만 받는다. 방마다의 길을 셈하는 것은 walksolve.ts · walkmath.ts, 표와 그림은 walksheet.ts.
 *
 * - 바닥: 방(IfcSpace)의 밑면에서 벽 · 기둥 · 창 · 난간 · 위생기구 같은 것이 차지한 데를 뺀 것이다. 바닥에서 0.1 ~ 1.8 m에 있는 것만 본다: 문턱과 걸레받이는 넘고, 높이 달린 것의 밑은 지난다. 가구(IfcFurniture)를 피할지는 고른다.
 *   방의 테두리가 벽의 가운데 선이어도 벽을 빼므로 벽면까지다. 바닥판을 그린 층이면(방들의 7할 넘게 덮음) 바닥판이 없는 데를 뚫린 데로 보고 빼며, 방으로 적히지 않았지만 바닥판이 있는 데(복도에 방을 그리지 않은 파일)도 걷는다
 *   이 바닥을 뚫고 내려가는 계단은 바닥에서 2 m 안쪽에 있는 단의 자리를 허공으로 본다. 그보다 낮은 단의 위는 바닥판을 그린 층에서만 뚫렸는지 안다
 * - 트인 방끼리: 벽 없이 맞닿은 두 방은 이어지고, 방과 방 사이(1 m까지)의 벽이 문 없이 뚫렸으면 거기로도 간다. 폭이 0.4 m가 안 되는 틈으로는 가지 않는다
 * - 문: 폭의 가운데를 벽에 곧게 지난다. 폭은 창호표(joinery.ts)의 것이다: 개구부나 문틀의 바깥이라, 문틀과 열린 문짝이 차지하는 만큼 좁아지는 것은 넣지 않는다
 * - 높이: 바닥의 높이가 0.25 m 안에서 이어지는 방들을 한 바닥으로 본다. 1.2 m보다 낮은 계단은 바닥과 바닥을 잇는 길이고, 그보다 높은 계단이 목적지다
 * - 목적지: 불이 났을 때 나가는 문이라고 적힌 문(FireExit)은 어느 층에서나, 바깥 문은 드나드는 층에서만. 바깥 문은 적힌 것(IsExternal)이거나 형상으로 안 것(한쪽은 방이고 한쪽은 외곽선의 밖)이다. 마당의 바닥판이 이어져 밖도 걷는 바닥이어도 그렇다(119차).
 *   드나드는 층은 적힌 것(EntranceLevel)이고, 적히지 않았으면 바깥 문이 있는 층 가운데 기준 높이에서 0.5 m보다 더 묻히지 않은 가장 낮은 층이다. 그 위의 층에서는 내려가는 계단, 그 아래의 층에서는 올라가는 계단까지다
 * - 나가는 데의 차례(99차): 「나감 1」 · 「나감 2」로 부를 번호다. 파일과 형상에서 안 것을 건물, 낮은 바닥, 자리의 차례로 매기고, 사용자가 켠 것은 그 뒤에 잇는다: 켜고 꺼도 나머지의 번호는 그대로다
 * - 짐작하지 않는다: 드나드는 층이 아닌 층의 바깥 문(발코니일 수 있다), 안마당으로 난 문, 방도 밖도 아닌 데로 난 문은 쓰지 않고 그렇다고 한다. 나가는 문이 아니라고 적힌 것도 쓰지 않는다. 사용자가 문과 계단마다 켜고 끈다
 * - 지나지 않는 문(119차): 머리가 바닥에서 1.5 m보다 낮거나 밑이 0.25 m보다 높이 뜬 문은 점검구나 배식구로 보고 벽과 같다. 밖으로 난 것은 비상구로 적혔거나 사용자가 켜면 나가는 데다. 말아 올리는 문(셔터)은 밖으로 났어도 나가는 데로 짐작하지 않고, 안에서 지나면 그렇다고 적는다
 * - 비상구로 적힌 창(120차 — Pset_WindowCommon의 FireExit)은 문과 계단의 목록에 두고 처음에는 끈다: 창은 넘어가야 하는 데라 나가는 문으로 저절로 세지 않는다. 켜면 그 층의 나가는 데가 되고, 창턱의 높이를 함께 적는다
 * - 형상이 없는 벽(119차): 그 층에서 문이 아닌 데로 방의 테두리를 건너는 길은, 거기 벽이 서 있을 수 있다고 적는다. 133차부터는 문이 아닌 데를 모두 막고 한 번 더 셈해, 막혔으면 얼마나 먼지를 함께 준다: 고른 길이 문으로 가도 가장 먼 자리가 달라져 더 멀어질 수 있다
 * - 벽에서 띄우는 거리는 사용자가 넣는다(없으면 0 — 벽을 스친다). 그만큼 띄우면 지나갈 수 없는 방은 띄우는 거리를 반씩 줄여 보고, 얼마로 줄였는지 말한다
 * - 결정(2026-12-26): 0.1 · 1.8 · 0.4 · 0.25 · 1.2 · 0.5 m는 스스로 정했다. 1.5 m와 뜬 문의 0.25 m도(2026-12-28)
 * - 일의 양: 바닥마다 거기 걸친 요소의 변의 수, 문으로 나뉜 데마다 귀의 수의 제곱. 방과 문마다 층의 모든 것을 다시 보지 않는다(98차): 막는 것과 바닥은 한 번 나눠 담고(planarea.ts Mass) 곁의 것만 꺼낸다
 */
import type { ExpressId } from '../contracts';
import { patchesOf, regionSegs } from './areagauge';
import { bodyAt, shadowOf } from './areajobs';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import { hullOf, soup } from './ductgauge';
import type { Gauged, JoineryFloor } from './joinery';
import { areaOf, Cover, loopsIn, Mass, outlineOf, segsOf, shadowIn, type Loops, type Segs } from './planarea';
import { drawnId, fileOf, planElements, type CutElement, type Paced } from './plancut';
import type { RoomIn } from './roomgauge';
import { boxOf, Near, Seats, type Box } from './shelf';
import type { StairIn } from './stairjobs';
import { normalOf, sideOf } from './stairtops';
import type { TreeModel } from './tree';
import { all, HOLE, pour, SHORT, slab, SLIM, solveAt, width } from './walksolve';
import { gap, necksIn, Sight, type Neck, type P2 } from './walkmath';

/** 고르는 것: 벽에서 띄우는 거리(m), 가구를 피할지, 사용자가 켜고 끈 문과 계단 */
export interface WalkAsk {
  off: number;
  /** 한 길로 보는 폭(m, 98차): 마주 보는 두 벽의 사이가 이보다 좁은 데는 막히면 지나갈 수 없는 데다. 없으면 LANE */
  lane?: number;
  furniture: boolean;
  picked: ReadonlyMap<ExpressId, boolean>;
}
/** 문이나 계단이 목적지인 까닭: 적힌 비상구, 적힌 바깥 문, 형상으로 안 바깥 문, 계단, 사용자가 켬 */
export type GateYes = 'exit' | 'outer' | 'shape' | 'stair' | 'picked';
/** 아닌 까닭: 나가는 데가 아니라고 적힘, 안마당으로 남, 드나드는 층이 아닌 층의 바깥 문, 방도 밖도 아닌 데로 난 문, 반대쪽으로 가는 계단, 사용자가 끔, 안의 문, 말아 올리는 문, 낮거나 바닥에서 뜬 문(119차), 비상구로 적힌 창(120차) */
export type GateNo = 'denied' | 'yard' | 'upper' | 'blind' | 'away' | 'dropped' | 'inner' | 'roll' | 'low' | 'pane';
/** 문이나 계단 하나 */
export interface Gate {
  id: ExpressId;
  door: boolean;
  mark: string;
  name: string;
  floor: string;
  yes?: GateYes;
  no?: GateNo;
  /** 나가는 데의 번호(1부터 — 99차). 나가는 데가 아닌 것에는 없다 */
  nth?: number;
  /** 문의 폭이나 계단의 가장 좁은 단의 폭(m — 119차) */
  wide?: number;
  /** 창이면 그 층의 바닥에서 창턱까지(m — 120차) */
  sill?: number;
}
/** 밖까지의 모든 길이 지나는 한 데(99차): 다른 층의 문이나 계단. 안의 문은 번호가 종류의 것이라 어느 방과 방의 사이인지로 안다. sole이면 이 층의 계단 가운데 밖까지 이어지는 것이 그것뿐이다 */
export interface Funnel {
  gate: Gate;
  between?: readonly string[];
  sole?: true;
}
/** 목적지까지의 길 하나 */
export interface Way {
  gate: Gate;
  long: number;
  /** 가장 먼 자리에서 목적지까지(장면 좌표)와 그 높이 */
  points: P2[];
  heights: number[];
  /** 지나는 문들(나가는 문까지)과 그 폭. low는 1.8 m보다 낮은 문의 높이, roll은 말아 올리는 문(119차) */
  doors: { id: ExpressId; mark: string; w: number; low?: number; roll?: true }[];
  /** 문을 뺀 길에서 가장 좁은 데 */
  neck: Neck | null;
}
/** 길이 없는 까닭: 형상이 없음, 바닥이 뚫림, 붙은 것이 다 차지함, 나가는 데가 닫힘, 이 바닥에서 이어진 목적지가 없음, 도형을 셈하지 못함(103차 — 이어지지 않는다고 하지 않는다) */
export type WalkWhy = 'bare' | 'void' | 'full' | 'shut' | 'cut' | 'math';
export interface WalkRoom {
  /** 바닥의 넓이(m² — 119차 사람 수) */
  area?: number;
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
  /** 형상이 없는 벽이 있는 층에서, 문이 아닌 데를 벽이 막고 있으면 나빠지는 방(119차): 막혔을 때의 답(133차). long이 없으면 나갈 길이 없다 */
  maybe?: { long?: number; ways?: 1 | 2; alone?: number };
  /** 서로 다른 나가는 데로 겹치지 않고 가는 길의 수(둘까지 센다. 계단실이면 적지 않는다)와, 처음부터 길이 하나뿐인 길이(m — 하나면 온 길이. 98차 walkforks.ts) */
  ways?: 1 | 2;
  alone?: number;
  /** 둘째로 가까운 나가는 데까지의 길이 갈라진 뒤에 첫째 길과 다시 만나면, 첫째 길과 겹치지 않고 다른 나가는 데로 가는 가장 짧은 길. 그런 길이 없으면 again */
  other?: Way;
  again?: true;
  /** 첫째 길이 지나는 다른 방들(차례대로) */
  through?: readonly ExpressId[];
  /** 방의 귀 가운데 길이 하나뿐인 데가 가장 긴 것과 거기까지의 길. 다른 방들이 이 방을 지날 때만(막다른 복도) */
  dead?: { long: number; points: P2[]; z: number };
  /** 가장 먼 자리에서 계단으로 밖까지: 거리와 그 가운데 계단의 길이, 지나는 계단들, 밖으로 난 문 */
  out?: { long: number; stairs: number; marks: readonly string[]; gate: Gate } | undefined;
  /** 이 층에서는 길이 둘로 갈라지지만 밖까지는 모두 지나는 한 데(99차) */
  via?: Funnel;
}
/** 한 층의 서로 다른 두 나가는 데 가운데 가장 떨어진 것(98차): 곧게 잰 사이와, 층의 외곽선에서 가장 먼 두 점의 사이. 하나뿐이면 b가 없다 */
export interface Apart {
  a: Gate;
  b?: Gate;
  long: number;
  span: number;
  points: P2[];
  /** 두 길이 있는 방마다 밖까지는 한 데를 지나면 그것(99차) */
  via?: Funnel;
}
export interface WalksFound {
  rooms: readonly WalkRoom[];
  gates: readonly Gate[];
  /** 한 길로 본 폭(m) */
  lane: number;
  /** 재지 못해 목적지로 쓰지 못한 계단의 수, 해석이 멈춘 겹친 파일들 */
  blind: number;
  mute: readonly string[];
  /** 지나지 않은 낮거나 뜬 안의 문들과, 형상이 없는 벽이 있는 층들(119차) */
  low: readonly { mark: string; floor: string }[];
  ghosts: readonly { floor: string; count: number }[];
  /** 층마다 그림에 그릴 것: 벽과 붙은 것의 둘레 */
  floors: readonly { floor: JoineryFloor; solid: Loops; rooms: readonly WalkRoom[]; apart?: Apart; gates: readonly { gate: Gate; at: P2 }[] }[];
  /** 셈하지 못한 바닥의 층 이름들 */
  failed: readonly string[];
}

const touching = (a: Box, b: Box, by = 0): boolean => a[0] <= b[2] + by && a[2] >= b[0] - by && a[1] <= b[3] + by && a[3] >= b[1] - by;
const inBox4 = (b: Box, x: number, y: number): boolean => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
const flatBox = (b: ArrayLike<number>): Box => [b[0]!, b[1]!, b[3]!, b[4]!];
/** 보는 높이(바닥에서), 한 바닥으로 보는 높이의 차이, 방 사이의 벽의 가장 큰 두께(m) */
export const [LOW, HIGH] = [0.1, 1.8];
const STEP = 0.25;
/** 이보다 낮은 문과, 이보다 높이 뜬 문은 걸어서 지나지 않는다(m) */
export const CRAWL = 1.5;
const LIFTED = 0.25;
/** 감아 올리거나 들어 올려 여는 문(IfcDoorTypeOperationEnum) */
const ROLLS = /^(ROLLINGUP|(DOUBLE_DOOR_)?LIFTING_)/;
const GHOST = /^Ifc(Wall|Column|CurtainWall)/;
/** 한 길로 보는 폭을 넣지 않았을 때(m) */
export const LANE = 3;
const THICK = 1;
/** 문의 자리에서 양옆의 벽을 찾는 거리(m): 문짝을 연 꼴로 그린 문은 벽에서 떨어져 있다 */
const REACH = 1.5;
/** 이보다 두꺼우면 문이 끼워진 벽인지 의심하는 두께(m) */
const STOUT = 0.6;
/** 띄우는 거리의 꼭 두 배인 데를 지나가 보려고 덜 띄우는 만큼(m). 원점에서 멀면 도형을 더하고 빼는 셈이 점을 하나로 보는 거리(planarea.ts)의 네 배까지 */
const HAIR = 3e-4;
/** 방의 테두리를 막아 볼 때 바깥쪽에서 떼는 두께와, 두 길이가 같다고 보는 차이(m — 133차) */
const HEM = 2e-3;
const SAME = 1e-3;
/** 층의 바닥판을 믿는 비, 뚫린 데로 보는 폭(m) */
const LAID = 0.7;
const WIDE = 0.3;

const OUT = /^Ifc(Space|SpatialZone|External|Opening|Voiding|Virtual|Annotation|Grid|Site|Geographic|Door|Reinforc|Tendon|Alignment|Referent|DistributionPort|Port|Slab|Pavement|Course|Earth)/;
const FURNITURE = /^Ifc(Furni|SystemFurniture)/;
/** 위에서 본 볼록한 둘레로 보는 것: 잘게 굽은 기구들 */
const ROUND = /^Ifc(Furni|SystemFurniture|Sanitary|FlowTerminal|ElectricAppliance|Medical|Lamp|LightFixture|Outlet|Valve|Pump|Tank|Boiler|UnitaryEquipment|FlowMovingDevice|EnergyConversion)/;

export interface Door {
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
  roll?: true;
  /** 비상구로 적힌 창(120차) */
  pane?: true;
}
/** 바닥에서 본 문의 높이 */
export const headOver = ({ z, top }: Pick<Door, 'z' | 'top'>, floor: number): number => top - Math.max(z, floor);
/** 걸어서 지나지 않는 문. 높이를 모르는 문은 막지 않는다 */
const crawls = (d: Door, floor: number): boolean => ((h) => (h > 0.05 && h < CRAWL) || d.z > floor + LIFTED)(headOver(d, floor));
/** 한 번 모아 두고 고르기를 바꿔도 다시 쓰는 것 */
export interface WalkSite {
  rooms: { room: RoomIn; segs: Segs; z: number; house: string }[];
  bare: RoomIn[];
  doors: Door[];
  /** 비상구로 적힌 창들(120차). 문을 보는 다른 점검에 섞이지 않게 따로 둔다 */
  panes: Door[];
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
  /** 형상이 없는 벽이나 기둥이 있는 층마다의 수(119차) */
  ghosts: ReadonlyMap<string, { floor: JoineryFloor | null; count: number }>;
}
/** 층마다 형상이 없는 요소의 수: 제 것도 부품의 것도 없는 것 */
export function countBare(trees: readonly TreeModel[], products: ReadonlyMap<ExpressId, { meshes: ArrayLike<unknown> }>, of: RegExp, floorOf: (id: ExpressId) => JoineryFloor | null): Map<string, { floor: JoineryFloor | null; count: number }> {
  const out = new Map<string, { floor: JoineryFloor | null; count: number }>();
  trees.forEach((t, f) => {
    for (let n = 0; n < t.t.ids.length; n++) {
      if (!of.test(t.className(n)) || t.subtreeIds(n).some((id) => (products.get(drawnId(f, id))?.meshes.length ?? 0) > 0)) continue;
      const floor = floorOf(drawnId(f, t.t.ids[n]!));
      (out.get(floor?.key ?? '') ?? out.set(floor?.key ?? '', { floor, count: 0 }).get(floor?.key ?? '')!).count++;
    }
  });
  return out;
}

/** 방의 밑면(아래를 보는 면)의 둘레. 닫히지 않은 형상은 위에서 본 그림자 */
export function baseOf(shape: CutElement): Segs {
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
export function printOf(el: CutElement, lo: number, hi: number): Segs {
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
/** 고리를 거꾸로 */
const turned = (p: readonly number[]): number[] => Array.from({ length: p.length }, (_, i) => p[p.length - 2 - (i - (i % 2)) + (i % 2)]!);

/** 문 하나를 평면에서: 개구부의 가운데와 폭의 방향 */
export function doorOf(id: ExpressId, mark: string, { frame, sized, box, said, floor, w }: Gauged): Door | null {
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
    ...(ROLLS.test(said.operation) ? { roll: true as const } : {}),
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
    panes: joinery ? [...joinery.survey.of].flatMap(([id, { kind, one }]) => ((d) => (d ? [{ ...d, pane: true as const }] : []))(!kind.door && one.said.exit ? doorOf(id, kind.mark, one) : null)) : [],
    stairs: stairs?.stairs ?? [],
    solids: every.filter((e) => roleOf(e.id) !== 'floor' && !inDoor(e.id)).map((el) => ({ el, soft: FURNITURE.test(el.layer) })),
    slabs: every.filter((e) => roleOf(e.id) === 'floor').map((el) => ({ el, house: '' })),
    rims: (areas?.floors ?? []).filter((f) => f.sizes).map((f) => ({ floor: f.floor, outer: f.lines[0].filter((l) => areaOf(segsOf(l)) > 0), yards: f.lines[0].filter((l) => areaOf(segsOf(l)) < 0) })),
    entrances: found.entrances.map(String),
    ground: -0.5 - (index.shift[2] ?? 0),
    mute: [...new Set([...found.mute, ...(joinery?.mute ?? []), ...(stairs?.mute ?? [])])],
    prints: new Map(),
    ghosts: found.rooms.length ? countBare([tree, ...(over?.piercing(index.shift) ?? []).map((f) => f.tree as TreeModel)], scene.products, GHOST, floorsBy(host, over)) : new Map(),
  };
}

/** 한 바닥: 높이가 이어지는 방들 */
export interface Deck {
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
export interface Mouth {
  at: P2;
  way: P2;
}

/** 방들을 높이가 이어지는 것끼리 */
export function decksOf(site: WalkSite): Pick<Deck, 'z' | 'house' | 'rooms' | 'box'>[] {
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
const mid = (s: Segs): P2 => [(s[0]! + s[4]!) / 2, (s[1]! + s[5]!) / 2];
/** 두 방의 벽 없이 뚫린 사이들. solids는 막는 것 */
function* jointsOf(rooms: WalkSite['rooms'], solids: Mass): Paced<Segs | null> {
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
      const open = solids.in(boxOf(patch)).length || solids.has(...mid(patch)) ? yield* outlineOf([patch, solids], (has) => has(0) && !has(1)) : patch;
      // 셈하지 못한 것을 두 방 사이가 막힌 것으로 보지 않는다(103차)
      if (!open) return null;
      for (const p of patchesOf(loopsIn(open))) {
        // 두 방에 다 닿은 것만: 벽과 방의 테두리 사이의 틈은 지나는 데가 아니다
        const depth = p.loops[0]!.reduce<[number, number]>((d, v, k, a) => (k % 2 ? d : ((t) => [Math.min(d[0], t), Math.max(d[1], t)])((v - ax) * uy - (a[k + 1]! - ay) * ux)), [Infinity, -Infinity]);
        if (depth[0] < 2e-3 && depth[1] > Math.min(g0, g1) - 2e-3) pour(out, all(p.loops));
      }
    }
  }
  return out;
}

export interface DeckDoors {
  deck: Deck;
  doors: { door: Door; mouths: [Mouth, Mouth] }[];
  /** 걸어서 지나지 않는 문들: 벽과 같다 */
  low: { door: Door; mouths: [Mouth, Mouth] }[];
  /** 문이 아닌 데로는 방의 테두리를 건너지 못하게 막은 바닥(133차). 그렇게 막을 데가 없으면 없다 */
  shut?: Segs;
}
/** 바닥 하나를 짓는다. blocks는 문의 자리들. ghost면 문이 아닌 데를 막은 바닥도 짓는다 */
export function* deckFloor(site: WalkSite, d: Pick<Deck, 'z' | 'house' | 'rooms' | 'box'>, ask: Pick<WalkAsk, 'furniture' | 'picked'>, ghost = false): Paced<DeckDoors | null> {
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
  if (!union || (plates.length && !met)) return null;
  const laid = !!met && areaOf(met) >= LAID * areaOf(union);
  if (laid) d = { ...d, box };
  const solids: Segs = [];
  const block = (s: Segs): void => pour(solids, s);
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
  const hard = site.solids.filter((s) => !s.soft).map((s) => s.el);
  let seats: Seats | undefined;
  const slices = new Map<string, Segs>();
  /** 높이 z에서 자른 요소의 면들 */
  const sliceOf = (el: CutElement, z: number): Segs => {
    const key = `${el.id} ${z}`;
    let got = slices.get(key);
    if (!got) {
      slices.set(key, (got = []));
      for (const r of bodyAt(el, z).regions) regionSegs(r, got);
    }
    return got;
  };
  const jamb = (o: P2, n: P2): Span | null => spanOn(solid, rays.at(boxOf([o[0] - n[0] * REACH, o[1] - n[1] * REACH, o[0] + n[0] * REACH, o[1] + n[1] * REACH])), within, o, n);
  const inRoom = new Cover(union);
  const onPlate = laid ? new Cover(plates) : null;
  const every = [...site.doors, ...site.panes].flatMap((door): { door: Door; mouths: [Mouth, Mouth] }[] => {
    if (door.z < d.z - 0.3 || door.z > d.z + (door.pane ? HIGH : 0.5) || (d.house && door.floor?.house && door.floor.house !== d.house) || !touching([door.c[0], door.c[1], door.c[0], door.c[1]], d.box, THICK)) return [];
    // 양옆 벽의 두께: 한쪽이 직각인 벽에 붙었으면 다른 쪽의 것이 된다
    const sides = [1, -1].flatMap((side) => ((j) => (j ? [j] : []))(jamb([door.c[0] + door.u[0] * side * (door.half + 0.03), door.c[1] + door.u[1] * side * (door.half + 0.03)], door.n)));
    let [lo, hi] = [sides.reduce((m, j) => Math.max(m, j[0]), -Infinity), sides.reduce((m, j) => Math.min(m, j[1]), Infinity)];
    if (lo >= hi) [lo, hi] = sides.reduce((m, j) => (j[1] - j[0] < m[1] - m[0] ? j : m));
    /** 문의 가운데 줄에서 t만큼 간 데가 방 안인지 */
    const roomy = (t: number, on = inRoom): boolean => on.wind(door.c[0] + door.n[0] * t, door.c[1] + door.n[1] * t) > 0;
    /** t가 걷는 바닥인지(110차 검토): 방을 그리지 않은 복도면 옆벽이 끊긴 데를 지난 자리(end)도 방이 아닌 바닥판이다. 거기가 방이면 벽을 얇게 판 데라 문틀이고, 바닥판이 없으면 집 밖이다 */
    const walked = (t: number, end: number): boolean => roomy(t) || (!!onPlate && roomy(t, onPlate) && roomy(end, onPlate) && !roomy(end));
    if (!(hi - lo < STOUT) || walked(hi - 0.01, hi + 0.3) || walked(lo + 0.01, lo - 0.3)) {
      // 폭이 문과 같은 복도의 끝에 있는 문은 양옆이 다 직각인 벽이다(그 벽도 옆방의 문에서 끊긴다). 문 위에 걸친 벽의 두께를 본다
      const lintel: Segs = [];
      for (const i of (seats ??= new Seats(hard.map((el) => flatBox(el.bbox!)))).at([door.c[0] - 0.6, door.c[1] - 0.6, door.c[0] + 0.6, door.c[1] + 0.6])) if (hard[i]!.bbox![2]! < door.top && hard[i]!.bbox![5]! > door.top + 0.07) pour(lintel, sliceOf(hard[i]!, door.top + 0.05));
      const over = spanOn(lintel, lintel.flatMap((_, i) => (i % 4 ? [] : [i])), new Cover(lintel), door.c, door.n);
      // 옆방의 문이 가까워 짧게 끊긴 벽은 두꺼운 벽과 가릴 수 없다: 문 위의 벽보다 나온 데가 방 안이면 그만큼은 문이 아니라 복도다(101차 검토)
      if (hi - lo < STOUT) {
        if (over && over[1] < hi - 0.01 && walked(over[1] + 0.005, hi + 0.3)) hi = over[1];
        if (over && over[0] > lo + 0.01 && walked(over[0] - 0.005, lo - 0.3)) lo = over[0];
      } else if (over && over[1] - over[0] < THICK) [lo, hi] = over;
      else if (!(hi - lo < THICK)) [lo, hi] = [-door.deep, door.deep];
    }
    const mouth = (sign: 1 | -1, t: number): Mouth => ({ at: [door.c[0] + door.n[0] * t, door.c[1] + door.n[1] * t], way: [door.n[0] * sign, door.n[1] * sign] });
    return [{ door, mouths: [mouth(1, hi), mouth(-1, lo)] }];
  });
  // 비상구로 적혔거나 사용자가 켠 문은 낮아도 나가는 데다. 창은 켠 것만
  const [low, doors] = [true, false].map((want) => every.filter(({ door }) => ((door.pane ?? (crawls(door, d.z) && !door.exit)) && !ask.picked.get(door.id)) === want)) as [typeof every, typeof every];
  const blocks: Segs = [];
  for (const { door: { u, half }, mouths: [a, b] } of doors) {
    const s = segsOf([[a.at, -1], [a.at, 1], [b.at, 1], [b.at, -1]].flatMap(([p, k]) => [(p as P2)[0] + u[0] * half * (k as number), (p as P2)[1] + u[1] * half * (k as number)]));
    const own = areaOf(s) > 0 ? s : segsOf([[b.at, -1], [b.at, 1], [a.at, 1], [a.at, -1]].flatMap(([p, k]) => [(p as P2)[0] + u[0] * half * (k as number), (p as P2)[1] + u[1] * half * (k as number)]));
    pour(blocks, own);
  }
  const pick = function* (inside: (has: (g: number) => boolean) => boolean, least: number, slim: number): Paced<Segs | null> {
    const got = yield* outlineOf([rooms, plates, solids, blocks], inside);
    return got && patchesOf(loopsIn(got)).filter((p) => p.area >= least && width(all(p.loops)) >= slim).flatMap((p) => all(p.loops));
  };
  const voids = laid ? yield* pick((has) => has(0) && !has(1) && !has(2) && !has(3), HOLE, WIDE / 2) : [];
  const extra = laid ? yield* pick((has) => !has(0) && has(1) && !has(2) && !has(3), HOLE, SLIM / 2) : [];
  // 고르지 못한 것을 더할 바닥이 없는 것으로 보면, 방을 그리지 않은 복도가 사라져 길이 없다고 한다
  if (!voids || !extra) return null;
  const joints = yield* jointsOf(d.rooms, new Mass([...solids, ...blocks]));
  if (!joints) return null;
  const first = yield* outlineOf([rooms, extra, joints, solids, blocks, voids], (has) => (has(0) || has(1) || has(2)) && !has(3) && !has(4) && !has(5));
  if (!first) return null;
  // 사람이 지나지 못하는 틈을 막는다
  const sealed = function* (open: Segs): Paced<Segs | null> {
    const cracks: Segs = [];
    for (const p of patchesOf(loopsIn(open))) for (const n of yield* necksIn(new Sight(p.loops), SLIM - 1e-4, 0.02)) slab(n.a, n.b, 1e-3, cracks);
    return cracks.length ? yield* outlineOf([open, cracks], (has) => has(0) && !has(1)) : open;
  };
  const floor = yield* sealed(first);
  if (!floor) return null;
  const made: DeckDoors = { deck: { ...d, solid, floor, extra: extra.length ? new Cover(extra) : null, laid }, doors, low };
  if (!ghost) return made;
  // 방의 테두리마다 바깥쪽을 얇게 뗀다: 벽이 선 데에서는 이미 벽이라 방이 좁아지지 않고, 맞닿은 방이나 복도와는 떨어진다
  const hems: Segs = [];
  for (const r of d.rooms)
    for (let i = 0; i < r.segs.length; i += 4) {
      const [ax, ay, bx, by] = [r.segs[i]!, r.segs[i + 1]!, r.segs[i + 2]!, r.segs[i + 3]!];
      const l = Math.hypot(bx - ax, by - ay);
      if (!l) continue;
      const [nx, ny] = [((by - ay) / l) * HEM, ((ax - bx) / l) * HEM];
      segsOf([ax, ay, ax + nx, ay + ny, bx + nx, by + ny, bx, by], hems);
    }
  const apart = yield* outlineOf([rooms, extra, hems, solids, blocks, voids], (has) => (has(0) || has(1)) && !has(2) && !has(3) && !has(4) && !has(5));
  if (!apart) return null;
  if (Math.abs(areaOf(first) - areaOf(apart)) < 1e-6) return made;
  const shut = yield* sealed(apart);
  return shut && { ...made, shut };
}

export interface Goal {
  gate: Gate;
}
/** 목적지로 쓸 문이나 계단의 끝 */
export interface Usable {
  deck: number;
  goal: number;
  door?: Door;
  mouth?: Mouth;
}
/** 바닥과 바닥을 잇는 낮은 계단: 두 끝과 그 사이의 길이(위에서 본 것) */
export interface Link {
  ends: readonly [{ deck: number; mouth: Mouth }, { deck: number; mouth: Mouth }];
  long: number;
}
/** 바닥과 바닥을 잇는 높은 계단(98차): 바닥에 닿는 자리들과, 첫 단에서 단의 앞 끝에서 앞 끝까지 곧게 이어 잰 길이 */
export interface Climb {
  gate: Gate;
  stops: readonly { deck: number; mouth: Mouth; at: number }[];
}

/** 방마다의 길. site는 한 번 모은 것 */
export function* walkOut(site: WalkSite, ask: WalkAsk): Paced<WalksFound> {
  const failed: string[] = [];
  const floors: DeckDoors[] = [];
  const haunted = (key: string | undefined): boolean => site.ghosts.has(key ?? '');
  for (const d of decksOf(site)) {
    const got = yield* deckFloor(site, d, ask, d.rooms.some((r) => haunted(r.room.floor?.key)));
    if (got) floors.push(got);
    else for (const name of new Set(d.rooms.map((r) => r.room.floor?.name ?? ''))) failed.push(name);
  }
  const decks = floors.map((f) => f.deck);
  const { gates, blind, low, closed, ...ways } = gatesOf(site, floors, ask);
  for (const f of floors) if (closed.size) f.doors = f.doors.filter((d) => !closed.has(d.door));
  const lane = ask.lane ?? LANE;
  const { rooms: best, pairs } = yield* solveAt(floors, ways, ask.off, lane);
  const gateOf = new Map(gates.map((g) => [g.id, g]));
  /** 한 데로 모이는 문이나 계단: 나가는 데가 아닌 안의 문이면 번호 없이 양쪽의 방으로 부른다 */
  const funnels = new Map<ExpressId, Funnel>();
  const funnel = ({ id, sole }: { id: ExpressId; sole?: true }): Funnel => {
    let own = funnels.get(id);
    if (!own) {
      const gate = gateOf.get(id)!;
      const door = gate.nth ? undefined : site.doors.find((d) => d.id === id);
      const between = door && [1, -1].flatMap((side) => {
        const [x, y] = [0, 1].map((k) => door.c[k]! + door.n[k]! * side * (door.deep + 0.3)) as P2;
        const room = site.rooms.find((r) => Math.abs(r.z - door.z) < STEP + 0.05 && inBox4(boxOf(r.segs), x, y) && new Cover(r.segs).has(x, y))?.room.fact;
        return room ? [room.number || room.name || ''] : [];
      }).filter(Boolean);
      funnels.set(id, (own = { gate, ...(between?.length ? { between } : {}) }));
    }
    return sole ? { ...own, sole } : own;
  };
  const solve = function* (off: number, only: ReadonlySet<ExpressId>, on: readonly DeckDoors[] = floors): Paced<typeof best> {
    return (yield* solveAt(on, ways, off, lane, only)).rooms;
  };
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
    ...site.rooms.map(({ room, segs }): WalkRoom => ({ room, area: Math.abs(areaOf(segs)), floor: room.floor, ...((got) => (got ? ((({ via, ...rest }) => ({ ...rest, ...(via && gateOf.has(via.id) ? { via: funnel(via) } : {}) }))(got)) : { why: 'cut' as const }))(best.get(room.id)) })).map((r) => (r.why === 'cut' && failed.length ? { ...r, why: 'math' as const } : r)),
    ...site.bare.map((room): WalkRoom => ({ room, floor: room.floor, why: 'bare' })),
  ];
  const order = new Intl.Collator('en', { numeric: true });
  rooms.sort((a, b) => (a.floor?.house ?? '').localeCompare(b.floor?.house ?? '') || (a.floor?.z ?? 0) - (b.floor?.z ?? 0) || order.compare(a.room.fact.number, b.room.fact.number) || a.room.id - b.room.id);
  // 다른 방들이 지나는 방만 막다른 거리를 적는다: 방 하나의 막다른 구석은 함께 가는 길로 안다
  const corridors = new Set([...best.values()].flatMap((r) => r.through ?? []));
  for (const r of rooms) if (r.dead && !corridors.has(r.room.id)) delete r.dead;
  if (floors.some((f) => f.shut)) {
    // 문이 아닌 데를 모두 막고 다시: 가장 먼 자리에서 가는 길이 문으로 나 있어도, 다른 자리가 더 멀어질 수 있다(133차)
    const walled = floors.map((f) => (f.shut ? { ...f, deck: { ...f.deck, floor: f.shut } } : f));
    const cross = crossing(site, floors);
    const asked = rooms.filter((r) => r.first && haunted(r.floor?.key));
    for (const off of new Set(asked.map((r) => r.tight ?? ask.off))) {
      const own = asked.filter((r) => (r.tight ?? ask.off) === off);
      const got = yield* solve(off, new Set(own.map((r) => r.room.id)), walled);
      // 띄워서만 지나지 못하는 방을 나갈 수 없다고 하지 않는다
      const lost = own.filter((r) => !got.get(r.room.id)?.first).map((r) => r.room.id);
      const bare = off && lost.length ? yield* solve(0, new Set(lost), walled) : null;
      for (const r of own) {
        const now = ((g) => (g?.first ? g : bare?.get(r.room.id)))(got.get(r.room.id));
        const first = now?.first;
        if (first && first.long <= r.first!.long + SAME && (now.ways ?? 2) >= (r.ways ?? 1) && (now.alone ?? 0) <= (r.alone ?? 0) + SAME && !cross(r.room.id, first)) continue;
        r.maybe = { ...(first ? { long: Math.max(first.long, r.first!.long) } : {}), ...(r.ways && first ? { ways: Math.min(r.ways, now.ways ?? r.ways) as 1 | 2, alone: Math.max(r.alone ?? 0, now.alone ?? 0) } : {}) };
      }
    }
  }
  const byFloor = new Map<string, { floor: JoineryFloor; solid: Loops; rooms: WalkRoom[]; apart?: Apart; gates: { gate: Gate; at: P2 }[] }>();
  for (const r of rooms) {
    if (!r.floor) continue;
    const own = byFloor.get(r.floor.key) ?? { floor: r.floor, solid: [], rooms: [], gates: [] };
    byFloor.set(r.floor.key, own);
    own.rooms.push(r);
  }
  for (const f of byFloor.values()) {
    const own = decks.map((d, i) => ({ d, i, size: d.rooms.reduce((s, r) => s + (r.room.floor?.key === f.floor.key ? Math.abs(areaOf(r.segs)) : 0), 0) })).filter((x) => x.size > 0);
    f.solid = own.flatMap(({ d }) => loopsIn(d.solid));
    f.gates = ways.usable.flatMap(({ deck, goal, door, mouth }) => (own.some((x) => x.i === deck) ? [{ gate: ways.goals[goal]!.gate, at: door?.c ?? mouth!.at }] : []));
    // 이 층의 바닥을 하나도 셈하지 못했다(103차 — 전에는 여기서 멈춰 다른 층의 길도 나오지 않았다)
    if (!own.length) continue;
    // 높이가 갈린 층이면 가장 넓은 바닥의 것
    const { d, i } = own.reduce((m, x) => (x.size > m.size ? x : m));
    const pair = pairs[i];
    if (!pair) continue;
    const rim = site.rims.find((r) => r.floor.key === f.floor.key && r.outer.length)?.outer ?? d.rooms.flatMap((r) => loopsIn(r.segs));
    f.apart = { a: pair.a, ...(pair.b ? { b: pair.b } : {}), long: pair.ends ? gap(...pair.ends) : 0, span: spanOf(rim.flat()), points: pair.ends ?? [] };
    // 두 길이 있는 모든 방이 같은 데를 지날 때만
    const vias = f.rooms.flatMap((r) => (r.ways === 2 ? [r.via] : []));
    if (pair.b && vias[0] && vias.every((v) => v?.gate === vias[0]!.gate)) f.apart.via = vias[0];
  }
  return { rooms, gates, lane, blind, mute: site.mute, low, ghosts: [...site.ghosts.values()].map(({ floor, count }) => ({ floor: floor?.name ?? '-', count })), floors: [...byFloor.values()], failed };
}
/** 길이 문이 아닌 데로 방의 테두리를 건너는지(119차. 133차부터는 문이 아닌 데를 막은 바닥의 길에서 본다: 낮은 계단으로 건너는 것이 남는다). 길을 2 cm마다 짚는다: 벽을 스치는 길이라 방에서 5 mm까지는 그 방이다 */
function crossing(site: WalkSite, floors: readonly DeckDoors[]): (from: ExpressId, way: Way) => boolean {
  const own = site.rooms.map((r) => ({ id: r.room.id, z: r.z, box: boxOf(r.segs), cover: new Cover(r.segs) }));
  const gates = new Map<ExpressId, { door: Door; mouths: [Mouth, Mouth] }[]>();
  for (const { doors } of floors) for (const d of doors) gates.get(d.door.id)?.push(d) ?? gates.set(d.door.id, [d]);
  const within = (r: (typeof own)[number], [x, y]: Readonly<P2>): boolean => touching([x, y, x, y], r.box, 5e-3) && [[0, 0], [5e-3, 0], [-5e-3, 0], [0, 5e-3], [0, -5e-3]].some(([dx, dy]) => r.cover.has(x + dx!, y + dy!));
  return (from, { points, heights, doors }) => {
    const passes = doors.flatMap((d) => gates.get(d.id) ?? []);
    /** 문의 두께 안(2 cm까지) */
    const inDoor = ([x, y]: Readonly<P2>): boolean => passes.some(({ door: { c, u, n, half }, mouths }) => {
      const [s, t] = [(x - c[0]) * u[0] + (y - c[1]) * u[1], (x - c[0]) * n[0] + (y - c[1]) * n[1]];
      const ends = mouths.map((m) => (m.at[0] - c[0]) * n[0] + (m.at[1] - c[1]) * n[1]) as [number, number];
      return Math.abs(s) < half + 0.02 && t > Math.min(...ends) - 0.02 && t < Math.max(...ends) + 0.02;
    });
    let here: (typeof own)[number] | 'door' | null = own.find((r) => r.id === from) ?? null;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1]!, points[i]!];
      const steps = Math.max(1, Math.ceil(gap(a, b) / 0.02));
      for (let k = 1; k <= steps; k++) {
        const p: P2 = [a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps];
        if (here && here !== 'door' && within(here, p)) continue;
        if (inDoor(p)) {
          here = 'door';
          continue;
        }
        const next: (typeof own)[number] | null = own.find((r) => Math.abs(r.z - heights[i]!) < STEP + 0.05 && within(r, p)) ?? null;
        if (here !== 'door' && here !== next) return true;
        here = next;
      }
    }
    return false;
  };
}

/** 점들(x, y 차례) 가운데 가장 먼 둘의 사이 */
function spanOf(flat: readonly number[]): number {
  const ring = hullOf(Array.from({ length: flat.length / 2 }, (_, i): P2 => [flat[i * 2]!, flat[i * 2 + 1]!]), 1e-3);
  let most = 0;
  ring.forEach((a, i) => ring.slice(i + 1).forEach((b) => (most = Math.max(most, gap(a, b)))));
  return most;
}

/** 문과 계단이 어디로 나는지 정한다. usable은 바닥마다 목적지로 쓸 문과 계단의 끝들 */
function gatesOf(site: WalkSite, floors: readonly DeckDoors[], { picked }: WalkAsk): { gates: Gate[]; goals: Goal[]; usable: Usable[]; links: Link[]; climbs: Climb[]; blind: number; low: WalksFound['low']; /** 밖으로 났지만 나가는 데가 아닌 문: 마당을 돌아 다른 문의 바깥쪽에 닿지 않게 지나지 않는다(119차) */ closed: ReadonlySet<Door> } {
  const covers = floors.map((f) => new Cover(f.deck.floor));
  const homes = floors.map((f) => new Cover(f.deck.rooms.flatMap((r) => r.segs)));
  const inside = (i: number, { at, way }: Mouth): boolean => [0.02, 0.1, 0.3].some((t) => covers[i]!.has(at[0] + way[0] * t, at[1] + way[1] * t));
  /** 문마다 그것을 지나는 바닥들 */
  const through = new Map<Door, number[]>();
  floors.forEach((f, i) => f.doors.forEach(({ door }) => through.get(door)?.push(i) ?? through.set(door, [i])));
  /** 외곽선의 고리마다 한 번만 나눠 담는다 */
  const rounds = new Map<Loops, Cover[]>();
  const inLoop = (l: Loops, x: number, y: number): boolean => {
    let own = rounds.get(l);
    if (!own) rounds.set(l, (own = l.map((p) => new Cover(segsOf(areaOf(segsOf(p)) > 0 ? p : turned(p))))));
    return own.some((c) => c.has(x, y));
  };
  type Seen = { door: Door; deck: number; side: 'both' | 'out' | 'yard' | 'blind'; key: string; low?: true; /** 문 밖도 걷는 바닥 */ yard?: true };
  const seen: Seen[] = [];
  floors.forEach((f, i) => {
    for (const { door, mouths, low } of [...f.doors.map((d) => ({ ...d, low: false })), ...f.low.map((d) => ({ ...d, low: true }))]) {
      const on = mouths.map((m) => inside(i, m) || (through.get(door) ?? []).some((j) => j !== i && inside(j, m)));
      if (!on.some(Boolean)) continue;
      const rim = site.rims.filter((r) => (r.floor.house ?? '') === f.deck.house || !r.floor.house).sort((a, b) => Math.abs(a.floor.z - f.deck.z) - Math.abs(b.floor.z - f.deck.z))[0];
      const known = rim && Math.abs(rim.floor.z - f.deck.z) < 1;
      const past = ({ at, way }: Mouth): P2 => [at[0] + way[0] * 0.4, at[1] + way[1] * 0.4];
      // 마당이나 테라스의 바닥판까지 걷는 바닥이면 양쪽이 다 바닥이다(119차): 한쪽이 방이 아니고 외곽선의 밖이면 밖으로 난 문이다
      const yonder = on[0] && on[1] && known ? mouths.findIndex((m) => ((p) => !homes[i]!.has(...p) && !inLoop(rim.outer, ...p))(past(m))) : -1;
      const [x, y] = past(mouths[yonder >= 0 ? yonder : on[0] ? 1 : 0]!);
      const key = f.deck.rooms[0]!.room.floor?.key ?? '';
      seen.push({ door, deck: i, key, side: on[0] && on[1] && yonder < 0 ? 'both' : known && inLoop(rim.yards, x, y) ? 'yard' : known && !inLoop(rim.outer, x, y) ? 'out' : 'blind', ...(low ? { low } : {}), ...(yonder >= 0 ? { yard: true as const } : {}) });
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
    const doored = own.filter((x) => seen.some((s) => s.deck === x.i && !s.low && !s.door.pane && outward(s) && s.door.exit !== false));
    const up = doored.filter((x) => x.f.deck.z >= site.ground);
    const low = (up.length ? up : doored).reduce((m, x) => Math.min(m, x.f.deck.z), Infinity);
    if (Number.isFinite(low)) entrance.set(house, [low]);
  }
  const at = (deck: number): number => ((d) => ((l) => (l ? (l.some((z) => Math.abs(z - d.z) <= STEP) ? 0 : Math.sign(d.z - l.reduce((m, z) => (Math.abs(z - d.z) < Math.abs(m - d.z) ? z : m)))) : NaN))(entrance.get(d.house)))(floors[deck]!.deck);
  const gates: Gate[] = [];
  const goals: Goal[] = [];
  const usable: Usable[] = [];
  const links: Link[] = [];
  const climbs: Climb[] = [];
  const nameOf = (deck: number): string => floors[deck]!.deck.rooms[0]!.room.floor?.name ?? '';
  const made = new Map<ExpressId, Gate>();
  const low: { door: Door; mark: string; floor: string }[] = [];
  const closed = new Set<Door>();
  /** 나가는 데마다: 파일과 형상에서 안 것인지, 가장 낮은 바닥과 거기서의 자리 */
  const spots: { gate: Gate; told: boolean; deck: number; at: P2 }[] = [];
  for (const s of seen) {
    const { door } = s;
    if (made.has(door.id)) continue;
    if (s.low && s.side === 'both') {
      if (!door.pane && !low.some((l) => l.door === door)) low.push({ door, mark: door.mark, floor: door.floor?.name ?? nameOf(s.deck) });
      continue;
    }
    const said = picked.get(door.id);
    const gate: Gate = { id: door.id, door: true, mark: door.mark, name: door.name, floor: door.floor?.name ?? nameOf(s.deck), wide: door.w, ...(door.pane ? { sill: Math.max(0, door.z - floors[s.deck]!.deck.z) } : {}) };
    const level = at(s.deck);
    /** 파일과 형상에서 안 것 */
    const own: Pick<Gate, 'yes' | 'no'> = door.pane ? { no: 'pane' } : s.low ? { no: 'low' } : door.exit ? { yes: 'exit' } : s.side === 'both' ? { no: 'inner' } : door.exit === false ? { no: 'denied' } : outward(s) ? (level !== 0 ? { no: 'upper' } : door.roll ? { no: 'roll' } : { yes: door.outer ? 'outer' : 'shape' }) : { no: s.side === 'yard' ? 'yard' : 'blind' };
    Object.assign(gate, said === undefined ? own : said ? { yes: 'picked' } : { no: 'dropped' });
    made.set(door.id, gate);
    if (s.yard && gate.no && gate.no !== 'upper') closed.add(door);
    gates.push(gate);
    if (own.yes || gate.yes) spots.push({ gate, told: !!own.yes, deck: s.deck, at: door.c });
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
    const wide = gauge.runs.reduce((m, r) => r.treads.reduce((v, t) => (t.landing ? v : Math.min(v, t.wide)), m), Infinity);
    const gate: Gate = { id, door: false, mark, name, floor: stair.floor?.name ?? '', ...(Number.isFinite(wide) ? { wide } : {}) };
    const said = picked.get(id);
    const ends: { deck: number; mouth: Mouth; down: boolean; at: number }[] = [];
    const runs: Climb['stops'][] = [];
    let tall = 0;
    for (const r of gauge.runs) {
      const { noses, treads, rises, stations } = r;
      const since = ends.length;
      const low = r.ends[0]?.z ?? treads[0]!.z - (rises[0] ?? 0.17);
      const high = r.ends[1]?.z ?? treads.at(-1)!.z + (rises.at(-1) ?? 0.17);
      tall = Math.max(tall, high - low);
      const back = (n: Readonly<P2>): P2 => [0 - n[0], 0 - n[1]];
      const on = (z: number, box: P2): number => floors.findIndex((f) => Math.abs(f.deck.z - z) <= STEP + 0.05 && touching([...box, ...box], f.deck.box, 1) && (!f.deck.house || !stair.floor?.house || f.deck.house === stair.floor.house));
      // 단의 앞 끝에서 앞 끝까지 곧게 이은 길이
      const along = [0];
      for (let i = 1; i < noses.length; i++) along.push(along[i - 1]! + Math.hypot((stations[i] ?? 0) - (stations[i - 1] ?? 0), (treads[i]?.z ?? high) - treads[i - 1]!.z));
      const put = (deck: number, i: number, way: P2, down: boolean): void => void (deck >= 0 && ends.push({ deck, mouth: { at: noses[i]!.m, way }, down, at: along[i]! }));
      put(on(low, noses[0]!.m), 0, noses[0]!.n, false);
      put(on(high, noses.at(-1)!.m), noses.length - 1, back(noses.at(-1)!.n), true);
      // 층의 높이와 같은 참에서도 오르내린다
      treads.forEach((t, i) => {
        if (!t.landing || i === 0 || i === treads.length - 1) return;
        const deck = floors.findIndex((f) => Math.abs(f.deck.z - t.z) <= 0.05 && touching([...noses[i]!.m, ...noses[i]!.m], f.deck.box, 1));
        put(deck, i, back(noses[i]!.n), true);
        put(deck, i + 1, noses[i + 1]!.n, false);
      });
      runs.push(ends.slice(since).sort((a, b) => a.at - b.at));
    }
    if (tall < SHORT) {
      const [low, high] = [ends.find((e) => !e.down), ends.find((e) => e.down)];
      if (low && high) links.push({ ends: [low, high], long: gauge.runs[0]!.path.reduce((s, p, i, l) => s + (i ? gap(l[i - 1]!, p) : 0), 0) });
      continue;
    }
    // 드나드는 층의 위에서는 내려가는 쪽, 밑에서는 오르는 쪽. 드나드는 층을 모르면 둘 다
    const own = ends.filter((e) => ((level) => Number.isNaN(level) || (level > 0 && e.down) || (level < 0 && !e.down))(at(e.deck)));
    const fit = said ? ends : own;
    if (said === false) gate.no = 'dropped';
    else if (said === undefined && stair.exit === false) gate.no = 'denied';
    else if (!fit.length) gate.no = 'away';
    else {
      gate.yes = said ? 'picked' : stair.exit ? 'exit' : 'stair';
      const goal = goals.push({ gate }) - 1;
      for (const e of fit) usable.push({ deck: e.deck, goal, mouth: e.mouth });
    }
    gates.push(gate);
    const told = stair.exit !== false && own.length > 0;
    if (told || gate.yes) spots.push(((e) => ({ gate, told, deck: e.deck, at: e.mouth.at }))((told ? own : fit).reduce((m, e) => (e.deck < m.deck ? e : m))));
    if (gate.no !== 'dropped' && gate.no !== 'denied') for (const stops of runs) if (stops.length > 1) climbs.push({ gate, stops });
  }
  // 바닥은 건물과 높이의 차례다. 자리는 0.1 m까지: 같은 줄에 놓인 두 문의 차례가 좌표의 반올림으로 바뀌지 않게
  const by = (v: number): number => Math.round(v * 10);
  spots.sort((a, b) => Number(b.told) - Number(a.told) || a.deck - b.deck || by(a.at[0]) - by(b.at[0]) || by(a.at[1]) - by(b.at[1]) || a.gate.id - b.gate.id);
  spots.forEach(({ gate }, i) => (gate.nth = i + 1));
  return { gates, goals, usable, links, climbs, blind, closed, low: low.map(({ mark, floor }) => ({ mark, floor })) };
}
