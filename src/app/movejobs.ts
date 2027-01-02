/**
 * 설비를 꺼내 갈 길(123차): 보일러나 공조기나 변압기를 통째로 끌어낼 때, 놓인 자리에서 고른 문까지 가는 길이 있는지와 가장 빠듯한 데, 길이 없으면 무엇 하나를 떼면 되는지를 찾는다(순수 — DOM 없음). 길의 셈은 바퀴로 갈 수 있는 길(116 · 117차 wheelgauge.ts · wheelturn.ts)의 것이고, 길을 적는 것은 movepath.ts, 넣은 값은 movebook.ts, 표와 그림은 movesheet.ts.
 *
 * - 옮길 크기: 설비를 이루는 부품과 거기 두른 보온까지 위에서 두른 가장 작은 네모(돌아 놓였으면 돌아간 채로)와 높이다. 사용자가 적은 크기가 있으면 그것이다. 여기에 여유를 양옆과 앞뒤와 위에 더하고, 바닥에서 끄는 높이만큼 띄운다
 * - 놓인 자리에서 떠난다: 놓인 각 그대로 여유만큼까지만 비켜 선 데에서 이어져야 한다. 방에 그만한 자리가 있다는 것으로는 나간다고 하지 않는다. 눕혀도 되는 것으로 켰으면 눕힌 크기는 어느 각에서 떠나도 되는 것으로 본다(눕히는 데 드는 자리는 보지 않는다)
 * - 높이: 바닥에서 옮기는 높이까지에 있는 것은 모두 막는 것이고, 문은 머리에서 뺄 값을 뺀 높이가 그보다 낮으면 지나지 않는다. 턱과 물매는 바퀴의 셈과 같다. 계단으로는 가지 않는다
 * - 나갈 데: 문, 벽에 뚫고 아무것도 끼우지 않은 개구부, 방 가운데 사용자가 고른 것이다
 * - 고르지 않은 바깥 문으로 나가 고른 문 앞에 서는 것은 나간 것으로 세지 않는다: 그런 길이 나오면 그 문을 닫고 다시 본다
 * - 나간 것: 고른 문을 몸이 다 지나 그 밖에 선 것, 또는 고른 방에서 문 자리에 걸치지 않고 선 것이다. 층은 경사로와, 적힌 칸의 안 치수(폭 · 깊이 · 높이)에 몸이 드는 고른 엘리베이터로만 건넌다. 안 치수가 다 적히지 않은 엘리베이터는 쓰지 않고 그렇다고 한다
 * - 붙은 관: 포트로 이어졌거나 설비에 20 mm까지 닿은 관은 설비가 놓인 자리의 둘레(여유의 두 배까지)에서만 뗀 것으로 본다. 그 밖에서는 그려진 대로 막는다. 붙은 관의 수를 말한다
 * - 받침: 설비 밑에 꼭 맞닿은 작은 판이나 덩어리(넓이가 설비의 네 배, 높이 0.5 m까지)는 막는 것으로 보지 않고, 설비가 그 높이에서 내려와야 한다고 적는다. 바닥에서 떠 있는 것도 그 높이를 적는다
 * - 사방으로 더 남는 만큼: 찾은 길의 둘레에서 여유를 0.3 m까지 늘려 보아 걸리기 바로 앞의 값(5 mm까지)이고, 걸리는 데가 가장 빠듯한 데다. 여유를 넣고는 못 나가지만 여유 없이 나가면 그렇게 적는다
 * - 머리 위: 길을 따라 몸이 쓸고 간 데의 위에 있는 것 가운데 가장 낮은 데까지의 높이다. 문은 머리의 높이다
 * - 떼면 나가는 것: 떼어도 된다고 적은 것 하나하나를 빼고 다시 셈한다. 하나로 되는 것을 모두 적는다. 몸이 닿을 수 없는 데에 있는 것은 세지 않는다. 하나로 안 되면 다 떼고 찾은 길에 걸리는 것들에서 빼도 되는 것을 하나씩 덜어, 하나도 뺄 수 없는 묶음을 적는다(가장 적은 묶음이라고는 하지 않는다). 벽을 떼면 거기에 난 문과 창도 없어진다. 문은 문짝과 문틀만 뗀다
 * - 모르는 것은 모른다고 한다: 설비 밑이나 지나야 하는 방에 바닥이 그려지지 않음(그 방에 바닥이 있다면 나가는 때만), 형상이 없는 벽이 있는 층, 어느 쪽으로 열리는지 모르는 문이 답을 가름
 * - 말하지 않는 것: 바닥이 무게를 견디는지, 들어 올려 넘기는 것, 기울여 도는 것, 경사로가 꺾이는 데에서 밑이 닿는 것
 * - 결정(2026-12-28): 20 mm · 네 배 · 0.5 m · 0.3 m · 5 mm는 스스로 정했다
 * - 일의 양: 설비마다 길의 셈을 한 번에서 열 번 남짓. 떼어도 되는 것은 몸이 닿는 데의 것마다 한 번 더. 꼴이 같은 좁은 데의 답은 나눠 쓴다
 */
import type { ExpressId, FireFacts } from '../contracts';
import { namedIn } from './checkbook';
import type { Counted, CutHost } from './cutjobs';
import { hullOf } from './ductgauge';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { MOVE_NEEDS, type MoveSet } from './movebook';
import { clash } from './movepath';
import { areaOf, Cover, outlineOf, segsOf, type Segs } from './planarea';
import { type CutElement, drawnId, type Paced } from './plancut';
import { bareOf } from './roomgauge';
import { boxOf, type Box, meets, Near } from './shelf';
import { namedBy, type SpaceSite } from './spacejobs';
import { printOf } from './walkjobs';
import { gaugeWheels, type P2, type P3, type WheelBar, type WheelBody, type WheelDoor, type WheelFloor, type WheelRoute, type WheelSeen, type WheelSolved, type WheelTop, type WheelWorld } from './wheelgauge';
import type { WheelRoomIn, WheelSite } from './wheeljobs';
import { go, turnMemo, type TurnMemo } from './wheelturn';

/** 한 번 모아 두고 값을 바꿔도 다시 쓰는 것 */
export interface MoveSite {
  wheel: WheelSite;
  space: SpaceSite;
  /** 벽에 뚫고 문도 창도 끼우지 않은 개구부 가운데 몸이 지날 만한 것(폭 0.6 m · 높이 1 m부터): 나갈 데로 고를 수 있다 */
  holes: readonly MoveHole[];
  mute: readonly string[];
}
export interface MoveHole {
  id: ExpressId;
  /** 난 벽의 이름 */
  name: string;
  floor: JoineryFloor | null;
  wide: number;
  door: WheelDoor;
}
/** 옮길 크기 */
export interface MoveSize {
  long: number;
  wide: number;
  high: number;
}
/** 꺼낼 설비 하나 */
export interface MoveItem {
  id: ExpressId;
  name: string;
  cls: string;
  floor: JoineryFloor | null;
  /** 위에서 두른 가장 작은 네모의 가운데와 긴 쪽의 각, 그려진 크기 */
  at: P2;
  turn: number;
  drawn: MoveSize;
  /** 밑면과 선 바닥의 높이, 받침의 높이 */
  lo: number;
  base: number | null;
  pad?: number;
  /** 붙은 관의 수 */
  tied: number;
  rule: number;
}
/** 빠듯한 데: 문의 폭 · 문의 높이 · 머리 위의 것 · 탄 엘리베이터의 칸(폭과 깊이와 높이 가운데 가장 덜 남는 것) · 사방으로 가장 빠듯한 데(has는 거기까지 되는 여유) */
export interface MoveSpot {
  kind: 'door' | 'head' | 'over' | 'cabin' | 'tight';
  line: [P3, P3];
  has: number;
  need: number;
  id?: ExpressId;
  /** tight: 무엇에 걸리는지 */
  bar?: WheelBar;
}
export type MoveState = 'out' | 'tight' | 'no' | 'unknown';
/** 까닭: 바닥이 없음 · 형상이 없는 벽 · 여는 쪽을 모르는 문 · 도형을 셈하지 못함 · 이어진 데가 없음 · 제자리에서 여유를 두고 서지 못함 · 나갈 문의 밖에 다 나올 자리가 없음 */
export type MoveWhy = 'floor' | /** 바닥이 그려지지 않은 방을 지나야 함 */ 'void' | 'blind' | 'swing' | 'math' | 'apart' | 'fit' | 'start';
export interface MoveRow {
  item: number;
  /** 옮길 크기와, 세워 놓인 것이 아니면 눕히거나 세운 것 */
  size: MoveSize;
  laid?: true;
  state: MoveState;
  why?: MoveWhy;
  route?: WheelRoute;
  /** 길의 길이 */
  long?: number;
  /** 되는 가장 큰 여유(5 mm까지). most면 그보다 크다 */
  gap?: number;
  most?: true;
  spots: MoveSpot[];
  /** 막는 것들(state가 no일 때): 모두 고쳐야 한다 */
  bars: WheelBar[];
  /** 높이를 이만큼으로 낮추면 나감(끄는 높이와 여유까지)과, 그때 머리 위에 있는 것 */
  high?: number;
  under?: ExpressId;
  /** 제자리에서 걸린 것들과, 밖이 어느 쪽인지 모르거나 밖에 나와 설 자리가 없어 쓰지 못한 나갈 문 */
  held: ExpressId[];
  shut?: ExpressId[];
  /** 그림에 쓸 바닥들: 옮기는 높이까지에서 막는 것 */
  floors?: readonly WheelFloor[];
  /** 떼면 나가는 것: 하나로 되는 것들, 하나로 안 되면 함께 떼야 하는 것들. 볼 것이 없었으면 없다 */
  free?: { one: ExpressId[]; all: ExpressId[]; /** 다 떼어도 못 나감 · 떼도 여유는 두지 못함 */ never?: true; tight?: true };
}
export interface MovePicks {
  doors: ReadonlySet<ExpressId>;
  lifts: ReadonlySet<ExpressId>;
  items: ReadonlySet<ExpressId>;
}
export interface MovesFound {
  site: MoveSite;
  set: MoveSet;
  picks: MovePicks;
  items: MoveItem[];
  /** 값이 비었거나 나갈 데를 고르지 않았으면 null */
  rows: MoveRow[] | null;
  /** 말에 맞는 나갈 방들 */
  rooms: WheelRoomIn[];
  /** 규칙마다 걸린 수, 형상이 없는 것, 이름은 맞지만 관이나 벽이라 넣지 않은 수 */
  counts: number[];
  bare: { id: ExpressId; name: string }[];
  runs: number;
  /** 고른 엘리베이터 가운데 안 치수가 다 적히지 않은 것 */
  mutes: ExpressId[];
  /** 밖의 땅이 그려지지 않아 안과 같은 높이로 본 문 */
  level: ExpressId[];
}

const TIED = 0.02;
const WIDER = 0.3;
const FINE = 5e-3;
const HAIR = 5e-4;

/** 점들을 두른 가장 작은 네모: 둘레의 변마다 거기에 나란한 네모를 재어 넓이가 가장 작은 것 */
export function boxAround(points: readonly P2[]): { at: P2; turn: number; long: number; wide: number } | null {
  const ring = hullOf([...points] as P2[], 1e-5);
  if (ring.length < 3) return null;
  let best: { at: P2; turn: number; long: number; wide: number; area: number } | null = null;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 1e-6) return;
    const u: P2 = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    let [s0, s1, t0, t1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of ring) ((s, t) => ([s0, s1, t0, t1] = [Math.min(s0, s), Math.max(s1, s), Math.min(t0, t), Math.max(t1, t)]))(x * u[0] + y * u[1], y * u[0] - x * u[1]);
    const area = (s1 - s0) * (t1 - t0);
    if (best && area > best.area - 1e-9) return;
    const at: P2 = [(u[0] * (s0 + s1) - u[1] * (t0 + t1)) / 2, (u[1] * (s0 + s1) + u[0] * (t0 + t1)) / 2];
    const flat = s1 - s0 >= t1 - t0;
    best = { at, turn: Math.atan2(u[1], u[0]) + (flat ? 0 : Math.PI / 2), long: Math.max(s1 - s0, t1 - t0), wide: Math.min(s1 - s0, t1 - t0), area };
  });
  return best;
}
/** 가운데와 각과 반 길이 · 반 폭의 네모(반시계) */
export const ringAt = (at: Readonly<P2>, turn: number, p: number, q: number): P2[] => {
  const [u, n]: [P2, P2] = [[Math.cos(turn), Math.sin(turn)], [-Math.sin(turn), Math.cos(turn)]];
  return [go(at, u, -p, n, -q), go(at, u, p, n, -q), go(at, u, p, n, q), go(at, u, -p, n, q)];
};
/** 점이 볼록한 고리(반시계)의 속인지 */
const inRing = (ring: readonly P2[], x: number, y: number): boolean => ring.every((a, i) => ((b) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0)(ring[(i + 1) % ring.length]!));
/** 도형의 어느 변이나 속이 볼록한 고리에 닿는지 */
function touches(segs: Segs, near: Near, ring: readonly P2[]): boolean {
  if (!segs.length) return false;
  if (new Cover(segs).has(...ring[0]!)) return true;
  return near.at(boxOf(ring.flat())).some((i) => {
    const [a, b]: [P2, P2] = [[segs[i]!, segs[i + 1]!], [segs[i + 2]!, segs[i + 3]!]];
    return clash([a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]], ring, 0) || inRing(ring, ...a) || inRing(ring, ...b);
  });
}

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function moveSite({ client, over, index }: CutHost, stopped: () => boolean, counted: Counted): Promise<MoveSite | null> {
  const wheel = await counted.wheelbase(stopped);
  const space = wheel && (await counted.clearings(stopped));
  if (!space || stopped()) return null;
  const files = [client as Pick<CutHost['client'], 'query'>, ...(over?.names.length ? over.piercing(index.shift) : []).map((f) => f.client as unknown as Pick<CutHost['client'], 'query'>)];
  const lists = await Promise.all(files.map((c) => c.query<FireFacts>({ q: 'fire' }).catch(() => null)));
  if (stopped()) return null;
  const { around } = space;
  const holes = lists.flatMap((l, f) => (l?.holes ?? []).flatMap((h): MoveHole[] => {
    const host = h.host && drawnId(f, h.host);
    const own = host ? around.partsOf(host) : null;
    const wall = own && wheel.bare.find((b) => own.has(b.id))?.el;
    return bareOf({ points: h.points, wall: wall ?? null, empty: true }).flatMap(({ n, mid, ring }): MoveHole[] => {
      const long = Math.hypot(n[0], n[1]);
      if (long < 0.9) return [];
      const way: P2 = [n[0] / long, n[1] / long];
      const u: P2 = [way[1], 0 - way[0]];
      const ends = (l: readonly number[]): P2 => l.reduce<P2>((m, v) => [Math.min(m[0], v), Math.max(m[1], v)], [Infinity, -Infinity]);
      const [s, [low, high]] = [ends(ring.map((p) => p[0] * u[0] + p[1] * u[1])), ends(ring.map((p) => p[2]))];
      const half = (s[1] - s[0]) / 2;
      const id = drawnId(f, h.id);
      return half < 0.3 || high - low < 1 ? [] : [{ id, name: around.whom(host as ExpressId).name, floor: around.floorOf(host as ExpressId), wide: 2 * half, door: { id, c: [mid[0], mid[1]], u, n: way, half, deep: 0.1, z: low, slide: true, rise: high - low, bare: true } }];
    });
  }));
  return { wheel, space, holes, mute: [...new Set([...wheel.mute, ...space.mute])] };
}

/** 설비 하나와, 그것을 옮길 때의 세상 */
interface Staged {
  item: MoveItem;
  world: WheelWorld;
  /** 다른 층까지 다 든 것 */
  full: WheelWorld;
}

/** 설비마다의 크기와 자리, 붙은 관과 받침, 옮길 때의 둘레를 정한다. 형상이 없으면 null */
function stage(site: MoveSite, set: MoveSet, id: ExpressId, rule: number, rides: boolean): Staged | null {
  const { wheel, space } = site;
  const { around, facts } = space;
  const own = around.partsOf(id);
  // 설비에 두른 보온까지 함께 옮긴다
  for (const [k, f] of facts) if (f.hosts?.some((h) => own.has(h))) own.add(k);
  const things = around.things.filter((t) => own.has(t.id));
  if (!things.length) return null;
  const points: P2[] = [];
  let [lo, hi] = [Infinity, -Infinity];
  for (const t of things) {
    const P = around.soup(t);
    for (let i = 0; i < P.length; i += 3) (points.push([P[i]!, P[i + 1]!]), ([lo, hi] = [Math.min(lo, P[i + 2]!), Math.max(hi, P[i + 2]!)]));
  }
  const box = boxAround(points);
  if (!box || hi - lo < 1e-3) return null;
  const drawn: MoveSize = { long: box.long, wide: box.wide, high: hi - lo };
  const foot = ringAt(box.at, box.turn, box.long / 2, box.wide / 2);
  const near = ringAt(box.at, box.turn, box.long / 2 + TIED, box.wide / 2 + TIED);
  const flat = boxOf(near.flat());
  const beside = around.at([flat[0], flat[1], lo - TIED, flat[2], flat[3], hi + TIED]).filter((t) => !own.has(t.id));
  // 받침: 꼭 밑에 맞닿은 작은 것
  const [area, spread] = [box.long * box.wide, (b: ArrayLike<number>): number => (b[3]! - b[0]!) * (b[4]! - b[1]!)];
  const foots = new Set(beside.filter(({ box: b, role }) => Math.abs(b[5]! - lo) < 0.01 && role !== 'wall' && spread(b) <= 4 * Math.max(area, 0.1) && b[5]! - b[2]! < 1.5).map((t) => t.id));
  /** 그 자리의 바닥: 받침이 아닌 윗면 가운데 설비의 밑보다 높지 않은 가장 높은 것 */
  const under = (skip: ReadonlySet<ExpressId>): number | null => {
    const near_ = wheel.world.tops.flatMap((t) => ((b) => (skip.has(t.id) || b[0] > flat[2] + 0.5 || b[2] < flat[0] - 0.5 || b[1] > flat[3] + 0.5 || b[3] < flat[1] - 0.5 ? [] : [{ t, cover: new Cover(t.bare) }]))(boxOf(t.bare)));
    // 설비의 밑, 거기가 뚫렸으면 바로 곁
    for (const spots of [[box.at, ...foot], ringAt(box.at, box.turn, box.long / 2 + 0.3, box.wide / 2 + 0.3)]) {
      const zs = near_.flatMap(({ t, cover }) => spots.flatMap((p) => ((z) => (z < lo + 0.02 && z > lo - 6 && cover.has(...p) ? [z] : []))(t.at(p))));
      if (zs.length) return zs.reduce((m, z) => Math.max(m, z));
    }
    return null;
  };
  const bed = foots.size ? under(foots) : null;
  const padded = bed !== null && lo - bed > 0.01 && lo - bed <= 0.5;
  const pads = padded ? foots : new Set<ExpressId>();
  const base = padded ? bed : under(new Set());
  // 붙은 관: 포트로 이어진 것과 닿은 것, 거기 두른 보온
  const tied = new Set<ExpressId>([...own].flatMap((p) => facts.get(p)?.joins ?? []));
  for (const t of beside) if (t.role === 'run' && !tied.has(t.id) && touchesRing(t.el, near, lo - TIED, hi + TIED)) tied.add(t.id);
  for (const [k, f] of facts) if (f.hosts?.some((h) => tied.has(h))) tied.add(k);
  for (const k of own) tied.delete(k);
  const gap = set.gap ?? 0;
  const spot = ringAt(box.at, box.turn, gap + 0.01, gap + 0.01);
  const floor = around.floorOf(id);
  const out = (k: ExpressId): boolean => own.has(k) || pads.has(k);
  const world: WheelWorld = {
    ...wheel.world, lifts: wheel.world.lifts.filter((l) => !out(l.id)),
    bodies: (set.furniture ? wheel.world.bodies : wheel.bare).flatMap((b): WheelBody[] => (out(b.id) ? [] : [tied.has(b.id) ? { ...b, tied: true } : b])),
    tops: wheel.world.tops.flatMap((t): WheelTop[] => (pads.has(t.id) ? [{ ...t, at: () => base! }] : [t])),
    shy: segsOf(ringAt(box.at, box.turn, box.long / 2 + 2 * gap + 0.05, box.wide / 2 + 2 * gap + 0.05).flat()),
    rooms: base === null ? [] : [{ id, segs: segsOf(spot.flat()), lo: base, hi: base + 3, pose: { at: box.at, turn: box.turn }, ...(wheel.blind.some((b) => (b.floor?.key ?? '') === (floor?.key ?? '')) ? { blind: true as const } : {}) }],
  };
  const { name, cls } = around.whom(id);
  const label = name || facts.get(id)?.words[0] || cls;
  return { item: { id, name: label, cls, floor, at: box.at, turn: box.turn, drawn, lo, base, ...(pads.size ? { pad: lo - base! } : {}), tied: tied.size, rule }, world: rides ? world : nearby(world, base ?? lo, flat), full: world };
}
/** 요소가 그 높이 사이에서 볼록한 고리에 닿는지 */
function touchesRing(el: CutElement, ring: readonly P2[], lo: number, hi: number): boolean {
  const segs = printOf(el, lo, hi);
  return touches(segs, new Near(segs), ring);
}

/** 문의 어느 쪽이 밖인지: 두 쪽에서 부채꼴로 줄을 그어, 벽에 닿지 않고 건물을 벗어나는 줄이 많은 쪽이다. 같으면 모른다. 문 위의 벽까지 보므로 방의 문으로는 새지 않는다 */
function* outside({ world: { bodies } }: WheelSite, { c, n, deep, z }: WheelDoor): Paced<0 | 1 | undefined> {
  const segs: Segs = [];
  for (const { el } of bodies) {
    if (!/^Ifc(Wall|CurtainWall|Window|Plate|Column|BuildingElementPart)/.test(el.layer) || el.bbox![2]! > z + 2.5 || el.bbox![5]! < z + 0.5) continue;
    yield;
    for (const v of printOf(el, z + 0.1, z + 3)) segs.push(v);
  }
  if (!segs.length) return undefined;
  const [x0, y0, x1, y1] = boxOf(segs);
  const far = Math.hypot(x1 - x0, y1 - y0) + 2;
  const free = [-1, 1].map((s) => {
    const from = go(c, n, s * (Math.max(deep, 0.1) + 0.4));
    return Array.from({ length: 15 }, (_, k) => ((k - 7) * Math.PI) / 18).filter((a) => {
      const way: P2 = [s * (n[0] * Math.cos(a) - n[1] * Math.sin(a)), s * (n[1] * Math.cos(a) + n[0] * Math.sin(a))];
      const to = go(from, way, far);
      for (let i = 0; i + 3 < segs.length; i += 4) if (meets([...from, ...to], [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!])) return false;
      return true;
    }).length;
  }) as [number, number];
  return free[0] === free[1] ? undefined : free[0] > free[1] ? 0 : 1;
}

/** 이 바닥에서 경사로와 엘리베이터로 이어질 수 있는 층만 남긴다: 다른 층까지 셈하지 않는다 */
function nearby(world: WheelWorld, base: number, from: Box): WheelWorld {
  const tops = world.tops.map((t) => {
    const b = boxOf(t.bare);
    const zs = ([[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]] as P2[]).map(t.at);
    return { t, b, lo: Math.min(...(zs as [number, number, number, number])), hi: Math.max(...(zs as [number, number, number, number])) };
  });
  const over = (a: Readonly<Box>, b: Readonly<Box>): boolean => a[0] < b[2] + 1.2 && a[2] > b[0] - 1.2 && a[1] < b[3] + 1.2 && a[3] > b[1] - 1.2;
  const line = tops.filter((x) => over(x.b, from) && x.lo < base + 0.7 && x.hi > base - 0.7);
  const met = new Set(line);
  for (let i = 0; i < line.length; i++) for (const x of tops) if (!met.has(x) && x.lo < line[i]!.hi + 1.2 && x.hi > line[i]!.lo - 1.2 && over(x.b, line[i]!.b)) (met.add(x), line.push(x));
  const [lo, hi] = [line.reduce((m, x) => Math.min(m, x.lo), Infinity), line.reduce((m, x) => Math.max(m, x.hi), -Infinity)];
  return { ...world, tops: world.tops.filter((_, i) => met.has(tops[i]!)), doors: world.doors.filter((d) => d.z > lo - 1.5 && d.z < hi + 1.5) };
}

/** 길을 따라 몸이 쓸고 가는 볼록한 고리들(곁의 고리와 겹친다) */
function* sweep(route: WheelRoute, p: number, q: number): Generator<{ ring: P2[]; at: P3; turn: number }> {
  for (const [i, b] of route.poses.entries()) {
    const a = route.poses[i - 1];
    if (!a) continue;
    const far = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]);
    // 엘리베이터로 층을 건너는 데
    if (far < 1e-6 && Math.abs(b.at[2] - a.at[2]) > 0.3) continue;
    const n = Math.max(1, Math.ceil(far / 0.1), Math.ceil(Math.abs(b.turn - a.turn) / 0.03));
    const mix = (k: number): { at: P3; turn: number } => ({ at: [0, 1, 2].map((j) => a.at[j]! + ((b.at[j]! - a.at[j]!) * k) / n) as P3, turn: a.turn + ((b.turn - a.turn) * k) / n });
    for (let k = 0; k < n; k++) {
      const [s, t] = [mix(k), mix(k + 1)];
      yield { ring: hullOf([...ringAt([s.at[0], s.at[1]], s.turn, p, q), ...ringAt([t.at[0], t.at[1]], t.turn, p, q)], 0), at: s.at, turn: s.turn };
    }
  }
}
/** 삼각형을 볼록한 고리로 자른 데에서 가장 낮은 높이. 닿지 않으면 Infinity */
function lowestIn(P: Float64Array, i: number, ring: readonly P2[]): { z: number; at: P2 } | null {
  let poly = [0, 3, 6].map((k): P3 => [P[i + k]!, P[i + k + 1]!, P[i + k + 2]!]);
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length]!;
    const side = (v: P3): number => (b[0] - a[0]) * (v[1] - a[1]) - (b[1] - a[1]) * (v[0] - a[0]);
    poly = poly.flatMap((v, m): P3[] => {
      const w = poly[(m + 1) % poly.length]!;
      const [d, e] = [side(v), side(w)];
      return [...(d >= 0 ? [v] : []), ...(d >= 0 !== e >= 0 ? [[0, 1, 2].map((j) => v[j]! + ((w[j]! - v[j]!) * d) / (d - e)) as P3] : [])];
    });
  });
  return poly.length ? ((v) => ({ z: v[2], at: [v[0], v[1]] as P2 }))(poly.reduce((m, v) => (v[2] < m[2] ? v : m))) : null;
}

/** 고른 엘리베이터 가운데 적힌 칸의 안 치수에 몸이 드는 것 */
const cabinFits = (c: { wide?: number; deep?: number; high?: number } | undefined, long: number, wide: number, high: number): boolean => !!c && c.wide !== undefined && c.deep !== undefined && c.high !== undefined && high <= c.high + HAIR && ((wide <= c.wide + HAIR && long <= c.deep + HAIR) || (long <= c.wide + HAIR && wide <= c.deep + HAIR));

/** 설비마다 길을 찾는다. 그만두었으면 null */
export async function movesOf(given: MoveSite, set: MoveSet, picks: MovePicks, stopped: () => boolean): Promise<MovesFound | null> {
  // 개구부는 문짝 없는 문이다: 폭과 머리의 높이를 문처럼 말한다
  const holes = given.holes.map((x) => x.door);
  const site: MoveSite = holes.length ? { ...given, wheel: { ...given.wheel, world: { ...given.wheel.world, doors: [...given.wheel.world.doors, ...holes] } } } : given;
  const { wheel, space } = site;
  const rules = set.rules ?? [];
  const { found, runs } = namedBy(space, rules.map((r) => r.what), picks.items);
  const bare: MovesFound['bare'] = [];
  const staged: Staged[] = [];
  const rooms = wheel.rooms.filter((r) => set.rooms && namedIn(set.rooms, [r.number, r.name].join(' ')));
  const mutes = [...picks.lifts].filter((id) => ((c) => !c || c.wide === undefined || c.deep === undefined || c.high === undefined)(space.facts.get(id)?.cabin));
  const gather = function* (): Paced<true> {
    for (const [id, own] of found) {
      if (!own.length) continue;
      yield;
      const s = stage(site, set, id, own[0]!, picks.lifts.size > 0);
      if (!s) {
        bare.push({ id, name: space.around.whom(id).name || space.around.whom(id).cls });
        continue;
      }
      // 같은 자리에 두 번 적은 것
      if (staged.some(({ item: o }) => o.cls === s.item.cls && Math.hypot(o.at[0] - s.item.at[0], o.at[1] - s.item.at[1]) < 1e-3 && Math.abs(o.lo - s.item.lo) < 1e-3 && Math.abs(o.drawn.long - s.item.drawn.long) < 1e-3)) continue;
      staged.push(s);
    }
    return true;
  };
  if (!(await pacer(() => !stopped())(gather()))) return null;
  staged.sort((a, b) => (a.item.floor?.z ?? 0) - (b.item.floor?.z ?? 0) || a.item.name.localeCompare(b.item.name, undefined, { numeric: true }) || a.item.id - b.item.id);
  const counts = rules.map((_, i) => staged.filter((s) => s.item.rule === i).length);
  const level = new Set<ExpressId>();
  const base = { site, set, picks, items: staged.map((s) => s.item), rooms, counts, bare, runs, mutes, level: [] };
  if (MOVE_NEEDS.some((k) => set[k] === undefined) || (!picks.doors.size && !rooms.length)) return { ...base, rows: null };
  const memo = turnMemo();
  const rows: MoveRow[] = [];
  const work = function* (): Paced<true> {
    const ways = new Map<ExpressId, 0 | 1 | undefined>();
    const wayOf = function* (d: WheelDoor): Paced<0 | 1 | undefined> {
      if (!ways.has(d.id)) ways.set(d.id, yield* outside(wheel, d));
      return ways.get(d.id);
    };
    for (const d of wheel.world.doors) if (picks.doors.has(d.id)) yield* wayOf(d);
    const sided = (w: WheelWorld): WheelWorld => ({ ...w, doors: w.doors.map((d) => ((o) => (o === undefined ? d : { ...d, out: o }))(ways.get(d.id))) });
    for (const s of staged) Object.assign(s, { world: sided(s.world), full: sided(s.full) });
    for (const [i, s] of staged.entries()) rows.push(yield* moved(site, set, picks, rooms, s, i, memo, level, wayOf));
    return true;
  };
  return (await pacer(() => !stopped())(work())) && !stopped() ? { ...base, rows, level: [...level] } : null;
}

/** 설비 하나의 답 */
function* moved({ wheel, space }: MoveSite, set: MoveSet, picks: MovePicks, rooms: readonly WheelRoomIn[], { item, world: stage_, full }: Staged, index: number, memo: TurnMemo, level: Set<ExpressId>, wayOf: (d: WheelDoor) => Paced<0 | 1 | undefined>): Paced<MoveRow> {
  const { gap = 0, lift = 0, step = 0, slope = 0, less = 0, drop = 0 } = set;
  const r = set.rules![item.rule]!;
  // 이미 그 방에 놓인 설비에는 그 방이 나갈 데가 아니다
  const yards = rooms.flatMap(({ id }) => ((o) => (o && !(item.base !== null && item.base > o.lo - 0.5 && item.base < o.hi && new Cover(o.segs).has(...item.at)) ? [{ id, segs: o.segs, lo: o.lo }] : []))(wheel.world.rooms.find((x) => x.id === id)));
  const given: MoveSize = ((l, w) => ({ long: Math.max(l, w), wide: Math.min(l, w), high: r.high ?? item.drawn.high }))(r.long ?? item.drawn.long, r.wide ?? item.drawn.wide);
  // 세워 놓인 대로 먼저, 눕혀도 되면 다른 두 꼴도: 낮은 것부터
  const flat = (a: number, b: number, high: number): MoveSize => ({ long: Math.max(a, b), wide: Math.min(a, b), high });
  const sizes: { size: MoveSize; laid?: true }[] = [{ size: given }, ...(set.lay ? [flat(given.long, given.high, given.wide), flat(given.wide, given.high, given.long)].filter((x) => x.high !== given.high).map((size) => ({ size, laid: true as const })) : [])];
  const blank: Pick<MoveRow, 'item' | 'spots' | 'bars' | 'held' | 'shut'> = { item: index, spots: [], bars: [], held: [] };
  if (item.base === null) return { ...blank, size: given, state: 'unknown', why: 'floor' };
  type Ask = { size: MoveSize; laid?: true | undefined; by?: number; head?: number; world?: WheelWorld; within?: Segs; back?: true; /** 갈 수 있는지만, 또는 길까지만 */ ask?: 'ask' | 'way' };
  /** 닫아 둔 고르지 않은 바깥 문들 */
  const closed = new Set<ExpressId>();
  const headOf = (size: MoveSize): number => size.high + lift + gap;
  const run = function* ({ size, laid, by = gap, head = headOf(size), world: whole = stage_, within, back, ask }: Ask): Paced<{ seen: WheelSeen; solved: WheelSolved } | null> {
    const [long, wide] = [size.long + 2 * by, size.wide + 2 * by];
    const world = closed.size ? { ...whole, doors: whole.doors.map((d): WheelDoor => (closed.has(d.id) ? { ...d, shut: true } : d)) } : whole;
    const [room] = world.rooms;
    const mine = laid ? { ...room!, pose: { at: room!.pose!.at } } : room!;
    const spots = by === gap ? mine : { ...mine, segs: segsOf(ringAt(item.at, item.turn, by + 0.01, by + 0.01).flat()) };
    const lifts = new Set([...picks.lifts].filter((id) => cabinFits(space.facts.get(id)?.cabin, long, wide, size.high + lift + by)));
    const solved = yield* gaugeWheels(
      back ? { ...world, rooms: [], yards: [{ id: item.id, segs: spots.segs, lo: spots.lo, ...(laid ? {} : { turn: item.turn }) }] } : { ...world, rooms: [spots], yards },
      { wide, long, turn: wide, step, slope, less, pair: set.pair, from: back ? new Set() : picks.doors, lifts, haul: { head, drop, ...(within ? { within } : {}), ...(ask ? { ask } : {}) } }, wheel.cache, memo,
    );
    return solved && { seen: solved.rooms[0] ?? { room: 0, state: 'no', bars: [], other: 0 }, solved };
  };

  const tries: { ask: Ask; got: { seen: WheelSeen; solved: WheelSolved } }[] = [];
  for (const { size, laid } of sizes) {
    const got = (yield* quick(size, laid)) ?? (yield* led({ size, laid }));
    if (!got) continue;
    tries.push({ ask: { size, laid }, got });
    if (got.seen.state === 'yes') break;
  }
  for (const t of tries) for (const id of t.got.solved.level) level.add(id);
  const shut = (tries[0]?.got.solved.shut ?? []).filter((id) => picks.doors.has(id));
  if (shut.length) Object.assign(blank, { shut });
  let best = tries.find((t) => t.got.seen.state === 'yes');
  let state: MoveState = 'out';
  if (!best && gap > 0) {
    for (const t of tries) {
      if (t.got.seen.state === 'unknown') continue;
      const got = yield* led({ ...t.ask, by: 0, head: headOf(t.ask.size) - gap });
      if (got?.seen.state !== 'yes') continue;
      [best, state] = [{ ask: t.ask, got }, 'tight'];
      break;
    }
  }
  // 한계의 바로 곁에서는 먼 좌표의 반올림으로 나가는 줄은 알아도 길을 적지 못해 여유가 비었다(134차): 조금 덜 두고 그 길을 찾는다. 된다는 것은 이미 보았다
  if (best && state === 'out' && !best.got.seen.route) for (const less of [1e-3, 5e-3, 1e-2]) {
    const got = less < gap ? yield* led({ ...best.ask, by: gap - less, ask: 'way' }) : null;
    if (got?.seen.state !== 'yes' || !got.seen.route) continue;
    best = { ask: best.ask, got };
    break;
  }
  if (best?.got.seen.route) {
    const { ask: { size, laid }, got: { seen } } = best;
    const own: MoveRow = { ...blank, size, ...(laid ? { laid } : {}), state, floors: best.got.solved.floors, ...(yield* along(seen.route!, size, laid)) };
    if (state !== 'tight') return own;
    // 여유가 모자란 것도 무엇을 떼면 여유를 두고 나가는지
    const first = tries.find((t) => t.ask === best!.ask)!;
    const free = yield* freed(first.ask, first.got.solved, gap);
    return free ? { ...own, free } : own;
  }
  // 길은 있지만 적지 못했으면 나간다고만 한다
  if (best) return { ...blank, floors: best.got.solved.floors, size: best.ask.size, ...(best.ask.laid ? { laid: true as const } : {}), state };
  const lost = tries.find((t) => t.got.seen.state === 'unknown');
  if (lost || !tries.length) return { ...blank, size: (lost?.ask.size ?? given), ...(lost?.ask.laid ? { laid: true as const } : {}), state: 'unknown', why: lost ? (lost.got.seen.why as MoveWhy) : 'math' };
  const { ask, got: { seen, solved } } = tries.reduce((m, t) => (t.got.seen.bars.length && (!m.got.seen.bars.length || t.got.seen.bars.length < m.got.seen.bars.length) ? t : m));
  const held = pinned(ask.size, !!ask.laid);
  // 바닥이 그려지지 않은 방에 바닥이 있다면 나가는지: 그렇다면 못 나가는 것이 아니라 모르는 것이다
  const laid_ = yield* laying();
  if (laid_ && (yield* led({ ...ask, world: laid_, ask: 'way' }))?.seen.state === 'yes') return { ...blank, size: ask.size, ...(ask.laid ? { laid: true as const } : {}), floors: solved.floors, state: 'unknown', why: 'void' };
  const own: MoveRow = { ...blank, size: ask.size, ...(ask.laid ? { laid: true as const } : {}), state: 'no', floors: solved.floors, bars: seen.bars.map((b) => solved.bars[b]!), held, ...(seen.bars.length ? {} : { why: held.length ? ('fit' as const) : ((w) => (w === 'start' || w === 'fit' ? w : 'apart'))(seen.why) }) };
  Object.assign(own, yield* lower(ask));
  let free = yield* freed(ask, solved, gap);
  // 다 떼어도 여유를 두고는 못 나가면 여유 없이는 되는지
  if (free?.never && gap > 0) {
    const bare = yield* run({ ...ask, by: 0, head: headOf(ask.size) - gap });
    const less_ = bare && (yield* freed({ ...ask, by: 0, head: headOf(ask.size) - gap }, bare.solved, 0));
    if (less_ && !less_.never) free = { ...less_, tight: true };
  }
  return free ? { ...own, free } : own;

  /** 고른 문을 지나 나간 것만: 고르지 않은 바깥 문으로 나가 고른 문의 앞에 선 길이면, 그 문을 닫고 다시 본다. 닫을 문이 없으면(문이 아닌 틈) 나간 것이 아니다 */
  function* led(ask: Ask): Paced<{ seen: WheelSeen; solved: WheelSolved } | null> {
    for (;;) {
      const got = yield* run(ask);
      const route = got?.seen.state === 'yes' ? got.seen.route : undefined;
      if (!got || !route || !picks.doors.has(route.exit)) return got;
      const last = route.gates.at(-1)?.id;
      if (last === route.exit) return got;
      if (last !== undefined && picks.doors.has(last)) return { ...got, seen: { ...got.seen, route: { ...route, exit: last } } };
      let leak: ExpressId | undefined;
      for (const g of [...route.gates].reverse()) {
        const d = stage_.doors.find((x) => x.id === g.id);
        if (leak === undefined && d && !picks.doors.has(g.id) && (yield* wayOf(d)) !== undefined) leak = g.id;
      }
      leak ??= last;
      if (leak === undefined) return { ...got, seen: { room: 0, state: 'no', bars: [], other: 0 } };
      closed.add(leak);
    }
  }
  /**
   * 길 둘레에서만 먼저: 폭 넓이의 네모가 나가는 길을 찾고, 그 둘레에서 긴 몸이 나가면 나가는 것이다(좁혀 본 데에서 되면 온 층에서도 된다).
   * 온 층의 문마다 긴 몸이 도는지를 보지 않게 한다. 거기서 안 되면 온 층에서 다시 본다
   */
  function* quick(size: MoveSize, laid?: true): Paced<{ seen: WheelSeen; solved: WheelSolved } | null> {
    if (size.long < size.wide * 1.05) return null;
    const near = yield* led({ size: { ...size, long: size.wide }, laid, ask: 'way' });
    const route = near?.seen.state === 'yes' ? near.seen.route : undefined;
    if (!route) return null;
    const got = yield* led({ size, laid, ask: 'way', within: around_(route, Math.hypot(size.long + 2 * gap, size.wide + 2 * gap) + 0.5) });
    return got?.seen.state === 'yes' && got.seen.route ? got : null;
  }
  /** 길에서 far까지의 둘레 */
  function around_(route: WheelRoute, far: number): Segs {
    const out: Segs = [];
    const eight = (o: P3): P2[] => Array.from({ length: 8 }, (_, k): P2 => [o[0] + (Math.cos((k * Math.PI) / 4) * far) / Math.cos(Math.PI / 8), o[1] + (Math.sin((k * Math.PI) / 4) * far) / Math.cos(Math.PI / 8)]);
    route.poses.forEach((s, i) => i && segsOf(hullOf([...eight(route.poses[i - 1]!.at), ...eight(s.at)], 0).flat(), out));
    return out;
  }

  /** 바닥이 그려지지 않은 방에 방의 밑면을 깐 세상. 그런 방이 없으면 null */
  function* laying(): Paced<WheelWorld | null> {
    const more: WheelTop[] = [];
    for (const r of wheel.world.rooms) {
      if (Math.abs(r.lo - item.base!) > 1.5) continue;
      yield;
      const box = boxOf(r.segs);
      const near = full.tops.filter((t) => ((b, z) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1] && z > r.lo - 0.35 && z < r.lo + 1.2)(boxOf(t.bare), t.at([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2])));
      const rest = near.length ? yield* outlineOf([r.segs, near.flatMap((t) => t.bare)], (has) => has(0) && !has(1)) : r.segs;
      if (rest && areaOf(rest) > 0.5 * Math.abs(areaOf(r.segs))) more.push({ id: r.id, at: () => r.lo, bare: rest });
    }
    if (!more.length) return null;
    const all = { ...full, tops: [...full.tops, ...more] };
    return picks.lifts.size ? all : nearby(all, item.base!, boxOf(full.rooms[0]!.segs));
  }

  /** 제자리에 여유를 두고 섰을 때 걸리는 것들 */
  function pinned(size: MoveSize, laid: boolean): ExpressId[] {
    if (laid) return [];
    const ring = ringAt(item.at, item.turn, size.long / 2 + gap - HAIR, size.wide / 2 + gap - HAIR);
    // 여유만큼은 비켜 설 수 있으니, 반대쪽의 둘이 함께 모자랄 때만 걸린 것이다
    const hit = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([u, v]) => ringAt(go(item.at, [Math.cos(item.turn), Math.sin(item.turn)], u! * gap, [-Math.sin(item.turn), Math.cos(item.turn)], v! * gap), item.turn, size.long / 2 + gap - HAIR, size.wide / 2 + gap - HAIR));
    const by = stage_.bodies.filter((b) => !b.tied && !b.floor && b.el.bbox![2]! < item.base! + headOf(size) && b.el.bbox![5]! > item.base! + step + HAIR && touchesRing(b.el, ring, item.base! + step + HAIR, item.base! + headOf(size)));
    return hit.every((h) => by.some((b) => touchesRing(b.el, h, item.base! + step + HAIR, item.base! + headOf(size)))) ? [...new Set(by.map((b) => b.id))] : [];
  }

  /** 길을 따라 몸의 사방에 by를 두면 옆의 것에 닿는지. 층을 오가는 길은 보지 않고 닿는 것으로 한다 */
  function* thin({ poses, gates }: WheelRoute, size: MoveSize, by: number): Paced<boolean> {
    if (gates.some((g) => (g.clear - size.wide) / 2 < by - 1e-3)) return true;
    const zs = poses.map((s) => s.at[2]);
    const [z0, z1] = [zs.reduce((m, z) => Math.min(m, z), Infinity), zs.reduce((m, z) => Math.max(m, z), -Infinity)];
    if (z1 - z0 > 0.02) return true;
    const rings = [...sweep({ poses } as WheelRoute, size.long / 2 + by - 2e-3, size.wide / 2 + by - 2e-3)].map(({ ring }) => ({ ring, box: boxOf(ring.flat()) }));
    const [lo, hi] = [z1 + step + HAIR, z0 + size.high];
    for (const { el, tied, floor } of stage_.bodies) {
      const b = el.bbox!;
      if (tied || floor || b[2]! >= hi || b[5]! <= lo) continue;
      const mine = rings.filter(({ box: c }) => b[0]! < c[2] && b[3]! > c[0] && b[1]! < c[3] && b[4]! > c[1]);
      if (!mine.length) continue;
      yield;
      const segs = printOf(el, lo, hi);
      const near = new Near(segs);
      if (mine.some(({ ring }) => touches(segs, near, ring))) return true;
    }
    return false;
  }

  /** 길을 따라 문과 머리 위와 사방의 여유 */
  function* along(first: WheelRoute, size: MoveSize, laid?: true): Paced<Pick<MoveRow, 'route' | 'long' | 'gap' | 'most' | 'spots'>> {
    const [p, q, head] = [size.long / 2 + gap, size.wide / 2 + gap, headOf(size)];
    const spots: MoveSpot[] = [];
    // 사방의 여유
    const within = around_(first, Math.hypot(size.long + 2 * gap + 2 * WIDER, size.wide + 2 * gap + 2 * WIDER) / 2 + 0.4);
    const near_ = (by: number): Ask => ({ size, laid, by, head: state === 'tight' ? headOf(size) - gap : headOf(size), within });
    const test = function* (by: number): Paced<boolean> {
      return (yield* run({ ...near_(by), ask: 'ask' }))?.seen.state === 'yes';
    };
    // 여유가 모자란 것이 높이뿐이면 옆으로는 넣은 여유보다도 남는다
    const side = state !== 'tight' || (yield* test(gap));
    let [low, high] = side ? [gap, gap + WIDER] : [0, gap];
    let stop = yield* run(near_(high));
    const most = stop?.seen.state === 'yes';
    if (most) low = high;
    // 문과 좁은 데에 걸리면 되는 여유는 그 폭에서 안다: 그 바로 앞뒤만 본다
    const slack = (l: readonly WheelBar[]): number | null => (l.length && l.every((b) => b.kind === 'door' || b.kind === 'neck') ? l.reduce((m, b) => Math.min(m, (b.has - size.wide) / 2), Infinity) : null);
    const at = stop && !most ? slack(stop.seen.bars.map((b) => stop!.solved.bars[b]!)) : null;
    if (at !== null && at > low + 1e-6 && at < high) {
      // 꼭 그 값은 셈의 끝자리에 갈리고 각을 끝없이 나눠 오래 걸린다: 1 mm 덜 준 것으로 본다
      if (!(yield* test(at - 1e-3))) high = at;
      else if (yield* test(at + FINE)) low = at + FINE;
      else [low, high] = [at, at + FINE];
    }
    const top = high;
    while (!most && high - low > FINE + 1e-9) ((yield* test((low + high) / 2)) ? (low = (low + high) / 2) : (high = (low + high) / 2));
    if (!most && high < top) stop = yield* run(near_(high));
    let last = !most && stop ? stop.seen.bars.map((b) => stop!.solved.bars[b]!) : [];
    // 걸린 것이 여럿이면 가장 좁은 것이 정한다
    let exact = slack(last);
    // 그 폭까지 되는지 본 것이 아니면 그 바로 앞에서 본다(133차): 꺾인 데에서 먼저 걸리는데 문의 폭만큼 남는다고 했다
    if (exact !== null && Math.min(high, exact) > low + 1e-6 && !(yield* test(Math.min(high, exact) - 1e-3))) {
      stop = yield* run(near_(Math.min(high, exact) - 1e-3));
      last = stop ? stop.seen.bars.map((b) => stop!.solved.bars[b]!) : [];
      exact = slack(last);
      if (exact !== null && exact > low) exact = null;
    }
    const bar = exact === null ? last[0] : last.reduce((m, b) => (b.has < m.has ? b : m));
    if (exact !== null) low = Math.max(low, Math.min(high, exact));
    if (!most && bar) spots.push({ kind: 'tight', line: bar.line, has: low, need: gap, bar, ...(bar.id === undefined ? {} : { id: bar.id }) });
    // 길이 아니라 놓인 자리의 둘레가 먼저 모자란 것
    else if (!most && stop?.seen.why === 'fit') ((o: P3) => spots.push({ kind: 'tight', line: [o, o], has: low, need: gap }))([item.at[0], item.at[1], item.base!]);
    // 말한 여유는 바로 곁의 다른 길(옆 문)의 것일 수 있다: 그만큼 두고 가는 길로 바꿔 그린다
    // 한계에서 1 cm 안에서는 나눈 각의 자리에 따라 되는 것을 놓치기도 해, 된다고 본 값부터 조금씩 줄여 본다
    let route = first;
    for (const less of low > 5e-3 && (yield* thin(first, size, low)) ? [0, 1e-3, 5e-3, 1e-2, 2e-2] : []) {
      const got = (yield* run({ ...near_(Math.max(0, low - less)), ask: 'way' }))?.seen.route;
      if (!got) continue;
      route = got;
      break;
    }
    const long = route.poses.reduce((n, b, i) => (i ? ((a) => n + Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]))(route.poses[i - 1]!) : n), 0);
    for (const g of route.gates) {
      spots.push({ kind: 'door', line: g.line, has: g.clear, need: 2 * q, id: g.id });
      if (g.high !== undefined) spots.push({ kind: 'head', line: g.line, has: g.high, need: head, id: g.id });
    }
    // 층을 건넌 데마다 그 칸
    route.poses.forEach((b, i) => {
      const a = route.poses[i - 1];
      if (!a || Math.abs(b.at[2] - a.at[2]) < 0.3 || Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) > 1e-6) return;
      const ridden = stage_.lifts.find(({ id, el: { bbox: o } }) => picks.lifts.has(id) && a.at[0] > o![0]! && a.at[0] < o![3]! && a.at[1] > o![1]! && a.at[1] < o![4]!);
      const cabin = ridden && space.facts.get(ridden.id)?.cabin;
      if (!cabin) return;
      const ways = [[[cabin.wide!, 2 * q], [cabin.deep!, 2 * p]], [[cabin.wide!, 2 * p], [cabin.deep!, 2 * q]]].map((l) => [...l, [cabin.high!, head]].reduce((m, x) => (x[0]! - x[1]! < m[0]! - m[1]! ? x : m)));
      const [has, need] = ways.reduce((m, x) => (x[0]! - x[1]! > m[0]! - m[1]! ? x : m)) as [number, number];
      spots.push({ kind: 'cabin', line: [a.at, a.at], has, need, id: ridden!.id });
    });
    // 머리 위: 0.3 m까지 남는 것마다 가장 낮은 데
    const over = new Map<ExpressId, MoveSpot>();
    const [x0, y0, x1, y1] = boxOf(route.poses.flatMap((s) => [s.at[0], s.at[1]]));
    const reach = Math.hypot(p, q);
    const above = stage_.bodies.filter(({ el: { bbox: b } }) => b![0]! < x1 + reach && b![3]! > x0 - reach && b![1]! < y1 + reach && b![4]! > y0 - reach);
    const seen = new Map(space.around.things.map((t) => [`${t.id} ${Array.from(t.box).join()}`, t]));
    // 옆을 스치는 것은 머리 위의 것이 아니다
    const slim = (state === 'tight' ? gap : 0) + 2e-3;
    const rings = [...sweep(route, p - slim, q - slim)];
    for (const b of above) {
      const t = seen.get(`${b.id} ${Array.from(b.el.bbox!).join()}`);
      if (!t) continue;
      yield;
      for (const { ring, at } of rings) {
        const c = boxOf(ring.flat());
        const o = t.box;
        if (o[0]! > c[2] || o[3]! < c[0] || o[1]! > c[3] || o[4]! < c[1] || o[2]! > at[2] + head + WIDER || o[5]! < at[2] + head - gap - 0.01) continue;
        const P = space.around.local(t, c);
        let low: { z: number; at: P2 } | null = null;
        for (let i = 0; i + 8 < P.length; i += 9) {
          if (Math.min(P[i + 2]!, P[i + 5]!, P[i + 8]!) > (low?.z ?? at[2] + head + WIDER) || Math.max(P[i]!, P[i + 3]!, P[i + 6]!) < c[0] || Math.min(P[i]!, P[i + 3]!, P[i + 6]!) > c[2] || Math.max(P[i + 1]!, P[i + 4]!, P[i + 7]!) < c[1] || Math.min(P[i + 1]!, P[i + 4]!, P[i + 7]!) > c[3]) continue;
          const one = lowestIn(P, i, ring);
          if (one && (!low || one.z < low.z)) low = one;
        }
        // 몸의 높이에도 걸친 것은 옆에 선 것이다
        if (!low || low.z < at[2] + head - gap - 0.01 || low.z - at[2] > head + WIDER) continue;
        const has = low.z - at[2];
        const old = over.get(b.id);
        if (!old || has < old.has) over.set(b.id, { kind: 'over', line: [[...low.at, low.z], [...low.at, low.z]], has, need: head, id: b.id });
      }
    }
    // 바닥판과 문이 난 벽의 머리는 문의 높이로 이미 말했다
    for (const s of over.values()) if (!stage_.bodies.some((b) => b.id === s.id && b.wall)) spots.push(s);
    return { route, long, gap: low, ...(most ? { most: true as const } : {}), spots };
  }

  /** 높이가 낮았다면 나가는지: 머리 위의 것과 문의 머리의 높이들에서 찾는다 */
  function* lower(ask: Ask): Paced<Pick<MoveRow, 'high' | 'under'>> {
    const head = headOf(ask.size);
    const marks = new Map<number, ExpressId>();
    const zs = stage_.tops.map((t) => ((b) => t.at([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]))(boxOf(t.bare)));
    const add = (z: number, id: ExpressId): void => {
      for (const o of zs) ((h) => h > step + 0.2 && h < head - 1e-3 && marks.set(Math.round(h * 1e4) / 1e4, id))(z - o);
    };
    for (const b of stage_.bodies) add(b.el.bbox![2]!, b.id);
    for (const d of stage_.doors) if (d.rise !== undefined) add(d.z + d.rise - (d.bare ? 0 : drop), d.id);
    const list = [...marks.keys()].sort((a, b) => a - b);
    let [lo, hi] = [-1, list.length];
    while (hi - lo > 1) {
      const k = Math.floor((lo + hi) / 2);
      const got = yield* led({ ...ask, head: list[k]!, ask: 'way' });
      if (got?.seen.state === 'yes') lo = k;
      else hi = k;
    }
    return lo < 0 ? {} : { high: list[lo]!, under: marks.get(list[lo]!)! };
  }

  /** 떼면 나가는 것 */
  function* freed(ask: Ask, first: WheelSolved, by: number): Paced<MoveRow['free'] | null> {
    const words = (id: ExpressId): string => ((w) => [w.name, w.cls, ...(space.facts.get(id)?.words ?? [])].join(' '))(space.around.whom(id));
    const named = (id: ExpressId): boolean => !!set.off && namedIn(set.off, words(id));
    // 켜의 부품으로 나뉜 벽은 온 벽을 뗀다
    const groups = new Map<ExpressId, Set<ExpressId>>();
    for (const b of stage_.bodies) {
      const whole = named(b.id) ? b.id : space.around.wholeOf(b.id);
      const key = named(whole) ? space.around.wholeOf(whole, (x) => !named(x)) : -1;
      if (key >= 0) (groups.get(key) ?? groups.set(key, new Set()).get(key)!).add(b.id);
    }
    const doors = stage_.doors.filter((d) => !d.spin && !d.bare && (set.leaf || named(d.id)));
    if (!groups.size && !doors.length) return null;
    const without = (ids: ReadonlySet<ExpressId>): WheelWorld => {
      const off = new Set([...ids].flatMap((k) => [...(groups.get(k) ?? [])]));
      const gone = stage_.bodies.filter((b) => off.has(b.id));
      const inGone = ([x, y]: Readonly<P2>, z: number): boolean => gone.some(({ wall, el }) => wall && ((b) => x > b[0]! - 0.01 && x < b[3]! + 0.01 && y > b[1]! - 0.01 && y < b[4]! + 0.01 && z > b[2]! - 0.1 && z < b[5]! + 0.1)(el.bbox!) && touches_(el, [x, y]));
      return {
        ...stage_,
        bodies: stage_.bodies.filter((b) => !off.has(b.id) && !(gone.length && /^IfcWindow/.test(b.el.layer) && ((o) => inGone([(o[0]! + o[3]!) / 2, (o[1]! + o[4]!) / 2], (o[2]! + o[5]!) / 2))(b.el.bbox!))),
        doors: stage_.doors.flatMap((d): WheelDoor[] => (inGone(d.c, d.z + 1) ? [] : [ids.has(d.id) ? { ...d, bare: true } : d])),
      };
    };
    /** 문의 가운데가 벽의 자리에 있는지: 벽의 상자는 비스듬한 벽에서 크다. 개구부로 뚫린 데라 네 쪽 2 m 안에 그 벽이 있는지로 본다 */
    function touches_(el: CutElement, [x, y]: Readonly<P2>): boolean {
      const b = el.bbox!;
      if (Math.min(b[3]! - b[0]!, b[4]! - b[1]!) < 0.6) return true;
      const segs = printOf(el, b[2]!, b[5]!);
      return touches(segs, new Near(segs), ringAt([x, y], 0, 0.05, 0.05));
    }
    const back = yield* run({ ...ask, back: true, ask: 'ask' });
    const reach = Math.hypot(ask.size.long / 2 + by, ask.size.wide / 2 + by) + 0.05;
    const sides = [first.gone, back?.solved.gone].map((g) => (g?.length ? { segs: g, near: new Near(g) } : null));
    /** 몸이 닿을 수 있는 데에 있는지: 두 쪽에서 다 닿아야 그것 하나로 이어진다 */
    const close = (b: Box): boolean => sides.every((s) => !!s && touches(s.segs, s.near, [[b[0] - reach, b[1] - reach], [b[2] + reach, b[1] - reach], [b[2] + reach, b[3] + reach], [b[0] - reach, b[3] + reach]]));
    const boxes = new Map<ExpressId, Box>([...[...groups].map(([k, ids]): [ExpressId, Box] => [k, boxOf(stage_.bodies.filter((b) => ids.has(b.id)).flatMap(({ el: { bbox: b } }) => [b![0]!, b![1]!, b![3]!, b![4]!]))]), ...doors.map((d): [ExpressId, Box] => [d.id, ((r) => [d.c[0] - r, d.c[1] - r, d.c[0] + r, d.c[1] + r] as Box)(d.half + 0.5)])]);
    const one: ExpressId[] = [];
    for (const [k, b] of boxes) {
      if (!close(b)) continue;
      const got = yield* led({ ...ask, world: without(new Set([k])), ask: 'way' });
      if (got?.seen.state === 'yes') one.push(k);
    }
    if (one.length) return { one, all: [] };
    const every = new Set(boxes.keys());
    const got = yield* led({ ...ask, world: without(every), ask: 'way' });
    if (got?.seen.state !== 'yes') return { one, all: [], never: true };
    // 다 떼고 찾은 길에 걸리는 것들에서 하나씩 덜어 본다
    let need = new Set(every);
    const route = got.seen.route;
    if (route) {
      const rings = [...sweep(route, ask.size.long / 2 + by, ask.size.wide / 2 + by)].map((x) => x.ring);
      const own = new Set([...every].filter((k) => ((b) => rings.some((r) => ((c) => c[0] < b[2] && c[2] > b[0] && c[1] < b[3] && c[3] > b[1])(boxOf(r.flat()))))(boxes.get(k)!)));
      if ((yield* led({ ...ask, world: without(own), ask: 'way' }))?.seen.state === 'yes') need = own;
    }
    for (const k of [...need]) {
      if (need.size < 3) break;
      const less_ = new Set([...need].filter((x) => x !== k));
      if ((yield* led({ ...ask, world: without(less_), ask: 'way' }))?.seen.state === 'yes') need = less_;
    }
    return { one, all: [...need] };
  }
}
/** 넓이(표에 쓴다) */
export const footOf = ({ long, wide }: MoveSize): number => Math.abs(areaOf(segsOf(ringAt([0, 0], 0, long / 2, wide / 2).flat())));
