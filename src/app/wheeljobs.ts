/**
 * 바퀴로 갈 수 있는 길(116차)에 쓸 것을 모은다(순수 — DOM 없음): 바닥의 윗면, 막는 것, 문과 여는 방식, 엘리베이터, 방, 땅. 셈은 wheelgauge.ts, 표와 그림은 wheelsheet.ts, 넣은 값은 wheelbook.ts.
 *
 * - 바닥의 윗면은 떨어질 수 있는 가장자리(115차 — falljobs.ts)의 것과 같다: 바닥판과 지붕과 깐 마감과 경사로에서 위에 덮이지 않은 데. 높이가 1 mm 넘게 다르면 다른 면이고, 서기에는 좁은 것(문턱의 돌)까지 쓴다. 계단(IfcStair)의 디딤판과 참은 바퀴가 가는 바닥이 아니라 막는 것이다
 * - 바닥판 위에 얹은 경사로는 그 밑의 바닥판을 덮는다(123차): 경사로의 처음에서 오르고, 0.5 m까지 솟은 옆구리는 턱이다
 * - 막는 것은 방과 문과 개구부와 땅을 뺀 모든 요소다: 벽 · 창 · 기둥 · 난간 · 위생기구 · 관 · 갈래를 정하지 않은 것. 가구(IfcFurniture)를 볼지는 고른다. 보이는 겹친 파일의 것도 함께 본다. 숨기거나 격리한 것과 상관없다
 * - 문은 나가는 길(96차 — walkjobs.ts doorOf)과 같은 자리다. 여는 방식은 적힌 것이고, 문틀의 밑틀은 문의 형상에서 폭의 6할 넘게 걸친 위를 보는 면(바닥에서 0.3 m 안)으로 안다
 * - 형상이 없는 벽과 기둥은 어디를 막는지 모른다: 그 층의 방은 갈 수 있다고 하지 않고 모른다고 한다
 * - 일의 양: 요소마다 한 번
 */
import type { ExpressId } from '../contracts';
import type { Counted, CutHost } from './cutjobs';
import { LEAVES, SHIFTS } from './doorswing';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { outlineOf, segsOf, type Segs } from './planarea';
import { drawnId, fileOf, ownId, planElements, type CutElement, type Paced } from './plancut';
import { boxOf } from './shelf';
import { normalOf, sideOf, topsIn } from './stairtops';
import type { TreeModel } from './tree';
import { baseOf, countBare, CRAWL, doorOf } from './walkjobs';
import { WHEEL_NEEDS, type WheelSet } from './wheelbook';
import { gaugeWheels, type P2, type WheelBody, type WheelCache, type WheelDoor, type WheelLift, type WheelRoom, type WheelSolved, type WheelTop, type WheelWorld } from './wheelgauge';

export interface WheelRoomIn {
  id: ExpressId;
  number: string;
  name: string;
  floor: JoineryFloor | null;
}
export interface WheelDoorIn {
  id: ExpressId;
  mark: string;
  name: string;
  floor: JoineryFloor | null;
  /** 바깥 문이라고 적힘 */
  outer: boolean;
  /** 개구부의 폭 */
  wide: number;
}
export interface WheelSite {
  world: WheelWorld;
  /** 가구를 뺀 것 */
  bare: readonly WheelBody[];
  rooms: readonly WheelRoomIn[];
  doors: readonly WheelDoorIn[];
  lifts: readonly { id: ExpressId; name: string }[];
  floors: readonly JoineryFloor[];
  whom(id: ExpressId): { name: string; cls: string };
  floorOf(id: ExpressId): JoineryFloor | null;
  /** 형상이 없는 방의 수, 여는 쪽을 모르는 문의 수, 자리를 재지 못한 문의 수, 형상이 없는 벽과 기둥이 든 층마다의 수 */
  shapeless: number;
  vague: number;
  lost: number;
  blind: readonly { floor: JoineryFloor | null; count: number }[];
  mute: readonly string[];
  cache: WheelCache;
}
export interface WheelPicks {
  doors: ReadonlySet<ExpressId>;
  lifts: ReadonlySet<ExpressId>;
}
export interface WheelsFound {
  set: WheelSet;
  site: WheelSite;
  picks: WheelPicks;
  /** 값이 비었거나 들어가는 문을 고르지 않았으면 null. odd면 도형을 셈하지 못한 것이다 */
  solved: WheelSolved | null;
  odd?: true;
}

const OUT = /^Ifc(Space|SpatialZone|External|Opening|Voiding|Virtual|Annotation|Grid|Site|Geographic|Door|Reinforc|Tendon|Alignment|Referent|DistributionPort|Port|Earth)/;
const FURNITURE = /^Ifc(Furni|SystemFurniture)/;
const FLOOR = /^Ifc(Slab|Roof|Pavement|Course|Footing)/;
const WALL = /^Ifc(Wall|CurtainWall|Plate|Member|Covering|BuildingElementPart)/;
const BLIND = /^Ifc(Wall|Column|CurtainWall)/;
const OTHER = /ROLL|LIFT|SLID|FOLD|SWING_UP|OVERHEAD/;
/** 밑틀로 보는 걸친 폭의 몫과 가장 높은 데 */
const SPAN = 0.6;
const LIP = 0.3;
/** 위에 얹힌 경사로에 덮인 것으로 보는 높이(m): 막는 것으로 보는 바닥 요소의 높이(wheelgauge.ts)와 같다 */
const OVER = 0.5;
/** 한 면으로 묶는 높이 차: 턱을 재는 것이라 다른 셈(5 mm)보다 좁다 */
const LEVEL = 1e-3;

/** 문의 형상에서 밑틀의 윗면의 높이. 없으면 undefined */
export function sillOf(parts: readonly CutElement[], { c, u, half, z }: { c: readonly [number, number]; u: readonly [number, number]; half: number; z: number }): number | undefined {
  const met: { z: number; from: number; to: number }[] = [];
  for (const el of parts)
    for (const m of el.meshes) {
      const { P, T } = soup({ ...el, meshes: [m] });
      const side = sideOf(P, T, m.closed);
      for (let t = 0; t + 2 < T.length; t += 3) {
        const tri = [T[t]!, T[t + 1]!, T[t + 2]!] as const;
        const at = tri.map((i) => P[i + 2]!);
        if (at.some((v) => v < z - 0.05 || v > z + LIP || Math.abs(v - at[0]!) > 2e-3)) continue;
        const n = normalOf(P, ...tri);
        // 닫히지 않은 형상은 위아래를 모른다: 바닥에 붙은 것이 아니면 윗면으로 본다
        if (side ? n[2] * side <= 0 : at[0]! < z + 2e-3) continue;
        const s = tri.map((i) => (P[i]! - c[0]) * u[0] + (P[i + 1]! - c[1]) * u[1]);
        met.push({ z: at[0]!, from: Math.max(-half, Math.min(...(s as [number, number, number]))), to: Math.min(half, Math.max(...(s as [number, number, number]))) });
      }
    }
  met.sort((a, b) => a.z - b.z);
  let best: number | undefined;
  for (let i = 0; i < met.length; ) {
    let j = i;
    while (j < met.length && met[j]!.z - met[i]!.z < 3e-3) j++;
    const list = met.slice(i, j).sort((a, b) => a.from - b.from);
    let [wide, end] = [0, -Infinity];
    for (const { from, to } of list) if (to > end) ((wide += to - Math.max(from, end)), (end = to));
    if (wide > 2 * half * SPAN) best = met[j - 1]!.z;
    i = j;
  }
  return best;
}

/** 바닥의 윗면에서, 바로 위(OVER까지)에 경사로의 윗면이 놓인 데를 뺀 것. 뺄 것이 없으면 null */
function* uncovered(t: WheelTop, r: WheelTop): Paced<Segs | null> {
  const [a, b] = [boxOf(t.bare), boxOf(r.bare)];
  if (a[0] >= b[2] || a[2] <= b[0] || a[1] >= b[3] || a[3] <= b[1]) return null;
  const mid: P2 = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const over = (x: number, y: number): number => r.at([x, y]) - t.at([x, y]);
  const z = over(...mid);
  const lean: P2 = [over(mid[0] + 1, mid[1]) - z, over(mid[0], mid[1] + 1) - z];
  const slope = Math.hypot(...lean);
  // 높이의 차가 -1 mm ~ OVER인 띠: 경사로의 윗면이 고른 면이라 곧은 두 줄 사이다
  const far = Math.hypot(b[2] - b[0], b[3] - b[1]) + 1;
  const up: P2 = slope > 1e-6 ? [lean[0] / slope, lean[1] / slope] : [1, 0];
  const [s0, s1] = slope > 1e-6 ? [Math.max(-far, (-1e-3 - z) / slope), Math.min(far, (OVER - z) / slope)] : z >= -1e-3 && z <= OVER ? [-far, far] : [0, 0];
  if (s1 - s0 < 1e-3) return null;
  const corner = (s: number, w: number): P2 => [mid[0] + up[0] * s - up[1] * w, mid[1] + up[1] * s + up[0] * w];
  const band = segsOf([...corner(s0, -far), ...corner(s1, -far), ...corner(s1, far), ...corner(s0, far)]);
  return yield* outlineOf([t.bare, r.bare, band], (has) => has(0) && !(has(1) && has(2)));
}

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function wheelSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<WheelSite | null> {
  const { index, tree, builder } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const fall = await counted.ledges(stopped);
  const rooms = fall && (await counted.rooms(stopped));
  const joinery = rooms && (await counted.joinery(stopped));
  if (!joinery || stopped()) return null;
  const trees: TreeModel[] = [tree, ...(over?.piercing(index.shift) ?? []).map((f) => f.tree as TreeModel)];
  const nodeOf = (id: ExpressId): [TreeModel, number] => ((t) => [t, t.nodeOf(ownId(id))])(trees[fileOf(id)]!);
  const className = (id: ExpressId): string => ((t, n) => (n >= 0 ? t.className(n) : ''))(...nodeOf(id));
  const partOf = (id: ExpressId): { whole?: ExpressId } => ((t, n) => ((p) => (p >= 0 ? { whole: drawnId(fileOf(id), t.t.ids[p]!) } : {}))(n >= 0 ? t.t.parent[n]! : -1))(...nodeOf(id));
  const scene = over ? over.scene(builder) : builder;
  const { floorOf, whom } = fall;
  const spaces = new Set(rooms.rooms.map((r) => r.id));
  const ofDoor = (id: ExpressId): ExpressId | undefined => ((o) => (o !== undefined && joinery.survey.of.get(o)?.kind.door ? o : undefined))(joinery.owner.get(id));
  // 계단이 아닌 것의 윗면
  const laid = new Set(fall.laid.map((el) => el.id));
  const tops: WheelTop[] = [];
  const cover = function* (): Paced<true> {
    for (const [id, list] of [[undefined, fall.laid] as const, ...fall.steps]) {
      if (id !== undefined && whom(id).cls.startsWith('IfcStair')) continue;
      for (const top of yield* topsIn(list, true, undefined, LEVEL)) tops.push({ id: [...top.ids][0]!, at: top.at, bare: top.bare, ...(id === undefined ? {} : { ramp: true as const }) });
      if (id !== undefined) for (const el of list) laid.add(el.id);
    }
    // 바닥판 위에 얹은 경사로: 그 밑의 바닥판은 드러난 바닥이 아니다. 빼지 않으면 경사로의 처음에 이음이 없어 오르지 못하고, 옆구리는 뚫고 지난다(123차)
    for (const r of tops) if (r.ramp) for (const t of tops) if (!t.ramp && t.bare.length) {
      yield;
      const left = yield* uncovered(t, r);
      if (left) t.bare = left;
    }
    return true;
  };
  if (!(await pacer(() => !stopped())(cover()))) return null;
  const bodies: (WheelBody & { soft: boolean })[] = [];
  const lifts: WheelLift[] = [];
  const frames = new Map<ExpressId, CutElement[]>();
  const gather = function* (): Paced<true> {
    for (const el of planElements(scene.products, scene.meshes, (id) => !spaces.has(id), className)) {
      if (el.empty || !el.bbox) continue;
      const { id, layer } = el;
      const door = ofDoor(id);
      if (door !== undefined) {
        frames.get(door)?.push(el) ?? frames.set(door, [el]);
        continue;
      }
      if (OUT.test(layer)) continue;
      yield;
      if (/^IfcTransportElement/.test(layer)) lifts.push({ id, el });
      const floor = laid.has(id) || FLOOR.test(layer);
      bodies.push({ id, el, soft: FURNITURE.test(layer), ...(floor ? { floor: true as const } : WALL.test(layer) ? { wall: true as const } : {}), ...(/^IfcBuildingElementPart/.test(layer) ? partOf(id) : {}) });
    }
    return true;
  };
  if (!(await pacer(() => !stopped())(gather()))) return null;
  // 형상이 없는 벽과 기둥: 제 것도 부품의 것도 없다
  const blind = countBare(trees, scene.products, BLIND, floorOf);
  const list: WheelRoomIn[] = [];
  const shapes: WheelRoom[] = [];
  let shapeless = 0;
  for (const r of rooms.rooms) {
    const segs = r.shape?.bbox ? baseOf(r.shape) : [];
    if (!segs.length) {
      shapeless++;
      continue;
    }
    list.push({ id: r.id, number: r.fact.number, name: r.fact.name, floor: r.floor });
    shapes.push({ id: r.id, segs, lo: r.shape!.bbox![2]!, hi: r.shape!.bbox![5]!, ...(blind.has(r.floor?.key ?? '') ? { blind: true as const } : {}) });
  }
  const doors: WheelDoor[] = [];
  const named: WheelDoorIn[] = [];
  let [vague, lost] = [0, 0];
  for (const [id, { kind, one }] of joinery.survey.of) {
    if (!kind.door) continue;
    const at = doorOf(id, kind.mark, one);
    if (!at) {
      lost++;
      continue;
    }
    const { operation, split } = one.said;
    const swing = LEAVES[operation];
    const slide = !!SHIFTS[operation] || OTHER.test(operation);
    const spin = /REVOLV/.test(operation);
    if (!swing && !slide && !spin) vague++;
    const two = /^DOUBLE_(DOOR|PANEL)|^SWING_FIXED/.test(operation);
    const sill = sillOf(frames.get(id) ?? [], at);
    doors.push({
      id, c: at.c, u: at.u, n: at.n, half: at.half, deep: at.deep, z: at.z,
      ...(sill === undefined ? {} : { sill }), ...(swing ? { swing } : {}), ...(slide ? { slide: true as const } : {}), ...(spin ? { spin: true as const } : {}), rise: at.top - at.z, ...((h) => (h > 0.05 && h < CRAWL ? { tall: h } : {}))(at.top - at.z),
      ...(two ? { split: split > 0 && split < 1 ? split : 0.5 } : {}), ...(operation === 'SWING_FIXED_LEFT' ? { only: 0 as const } : operation === 'SWING_FIXED_RIGHT' ? { only: 1 as const } : {}),
    });
    named.push({ id, mark: kind.mark, name: whom(id).name, floor: at.floor, outer: at.outer === true, wide: 2 * at.half });
  }
  const bare = bodies.filter((b) => !b.soft);
  return {
    world: { tops, bodies, doors, rooms: shapes, lifts, ground: fall.world.ground }, bare, rooms: list, doors: named, lifts: lifts.map(({ id }) => ({ id, name: whom(id).name })), floors: fall.floors, whom, floorOf, shapeless, vague, lost,
    blind: [...blind.values()], mute: [...new Set([...fall.mute, ...rooms.mute, ...joinery.mute])], cache: new Map(),
  };
}

/** 넣은 값과 고른 문으로 셈한다. 그만두었으면 null */
export async function wheelsOf(site: WheelSite, set: WheelSet, picked: ReadonlyMap<ExpressId, boolean>, stopped: () => boolean): Promise<WheelsFound | null> {
  const on = (l: readonly { id: ExpressId }[]): ReadonlySet<ExpressId> => new Set(l.flatMap(({ id }) => (picked.get(id) ? [id] : [])));
  const picks: WheelPicks = { doors: on(site.doors), lifts: on(site.lifts) };
  const { wide, turn, step, slope, less, ramp, pair, swing, base, long, side, front, flat } = set;
  if (WHEEL_NEEDS.some((k) => set[k] === undefined) || !picks.doors.size) return { set, site, picks, solved: null };
  const world: WheelWorld = set.furniture ? site.world : { ...site.world, bodies: site.bare };
  const solved = await pacer(() => !stopped())(gaugeWheels(world, { wide: wide!, turn: turn!, step: step!, slope: slope!, less: less!, ramp, pair, swing, base, long, side, front, flat, from: picks.doors, lifts: picks.lifts }, site.cache));
  return stopped() ? null : { set, site, picks, solved, ...(solved ? {} : { odd: true as const }) };
}
