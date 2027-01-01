/**
 * 천장도(108차)에 쓸 것을 모아 잰다(순수 — DOM 없음): 방마다 올려다보아 보이는 천장 · 바닥판의 밑 · 보와 그 높이, 천장에 달린 등과 기구, 판의 나눔. 그림과 표는 ceilingsheet.ts, 판의 나눔은 tilegauge.ts, 천장에 달 수 있는 요소를 고르는 것은 src/ifc/model/ceiling.ts.
 *
 * - 자리: 바닥 평면과 같은 방향의 도면 좌표 그대로다. 올려다본 것이라고 거울처럼 뒤집지 않는다
 * - 방의 자리: 방 요소의 바닥을 벽면까지 옮긴 것(열손실의 표와 같다 — lossgauge.ts settled)에서, 그 천장의 바로 아래에 선 벽과 기둥을 뺀 것이다. 천장까지 닿지 않는 낮은 칸막이는 빼지 않는다
 * - 천장: 방의 바닥에서 1.2 m보다 위에 있는 천장(IfcCovering CEILING) · 바닥판 · 지붕 · 보의 아랫면 가운데 밑에서 보이는 것이다(checkmath.ts lowest). 방 요소의 윗면에서 1.5 m 위까지만 본다. 거기까지 아무것도 없으면 천장이 없는 데다
 *   천장에 끼운 등이 뚫은 자리로 보이는 윗바닥은 천장이 아니다: 천장에 닿거나 걸친 기구의 자리는 천장이 아닌 면에서 뺀다
 * - 높이를 잰 데: 방의 바닥에 놓인 바닥 마감(IfcCovering FLOORING)이나 바닥판의 윗면 가운데 가장 넓게 보이는 높이다. 둘 다 방의 3할을 덮지 못하면 방 요소의 밑이다. 무엇에서 쟀는지 함께 준다
 * - 재료: 보이는 면의 켜, 곧 맨 밑의 켜다. 쌓은 쪽이 적혀 있지 않은 여러 켜는 어느 것이 밑인지 몰라 모두 적는다
 * - 달린 것: 위에서 본 가운데가 방 안이고 천장보다 위에 숨지 않은 것이다. 윗면이 천장 위로 올라간 것은 묻힌 것, 3 cm 안에서 닿은 것은 붙은 것, 그보다 낮고 바닥에서 1.8 m보다 높은 것은 매단 것이다. 매단 것 가운데 벽에 닿은 것은 벽에 단 등이라 넣지 않고 수만 말한다
 * - 판은 평평한 천장(IfcCovering)에만 놓는다. 같은 방에서 높이와 재료가 같으면 여러 요소여도 한 천장이고, 묻힌 기구의 자리는 뺀다
 * - 드러난 덕트와 배관(109차): 천장이 아닌 면(바닥판이나 지붕의 밑)보다 3 cm 넘게 낮고 방의 바닥에서 1.2 m보다 높은 데를 지나는 덕트 · 배관 · 케이블 받침이다. 천장 밑으로 지나는 것도 같다. 그 자리에서 보이는 면보다 위에 있으면 숨은 것이라 넣지 않는다.
 *   바닥까지 내려오는 곧게 선 관은 천장도의 것이 아니다. 밑의 높이는 그 방에 든 만큼에서 가장 낮은 데이고, 그것을 덮은 보온의 밑이 더 낮으면 보온의 것이다
 * - 결정(2026-12-27): 1.2 m · 1.5 m(열손실의 위아래 방과 같다) · 1.8 m · 3 cm · 3할 · 폭 1 cm가 안 되는 자투리를 적지 않는 것은 스스로 정했다
 * - 일의 양: 방마다 그 위에 걸친 면의 수(checkmath.ts)와 곁의 벽의 수, 기구마다 그 방의 면의 수, 지나가는 것마다 그 상자에 걸친 방의 면의 수와 (제 세모의 수 × 그 방에 든 둘레의 토막의 수)
 */
import { AIR_LAYER, type ExpressId, type FixtureFact, type FixtureKind, type RunKind } from '../contracts';
import { regionSegs } from './areagauge';
import { bodyAt, shadowOf } from './areajobs';
import { keptIn, RoomGroups } from './areagroups';
import { type CeilingSet, tileOf, TILES_KEY, tileText } from './ceilingbook';
import { lowest, type Plane, sheetsOf } from './checkmath';
import type { Counted, CutHost } from './cutjobs';
import { hullOf, soup } from './ductgauge';
import { pacer } from './dxf';
import type { DeckKind } from './decktypes';
import type { JoineryFloor } from './joinery';
import { settled } from './lossgauge';
import { bare } from './lossjobs';
import { areaOf, Cover, lengthOf, outlineOf, shadowIn, type Segs } from './planarea';
import { drawnId, type CutElement, type Paced } from './plancut';
import { areaOf as ringArea, type Face, type RoomIn } from './roomgauge';
import { boxOf, Seats, Shelf, type Box } from './shelf';
import { normalOf, sideOf } from './stairtops';
import { gridOn, strayOf, type TileAsk, tilesOn, type P2, type Tiled } from './tilegauge';
import { uiText } from './screen';

export type Over = 'ceiling' | 'slab' | 'roof' | 'beam';
/** 밑에서 보이는 면 하나. 높이는 잰 데에서(m) */
export interface Patch {
  over: Over;
  id: ExpressId;
  /** 재료. 적혀 있지 않으면 빈 글 */
  stuff: string;
  mark: string;
  plane: Plane;
  segs: Segs;
  /** 위에서 본 넓이와 면을 따라 잰 넓이 */
  plan: number;
  area: number;
  low: number;
  high: number;
  /** 가장 낮은 자리와 높은 자리(기울었을 때) */
  ends?: [P2, P2];
}
export type Datum = 'finish' | 'slab' | 'room';
export type Fixed = 'in' | 'on' | 'hung';
export interface Fixture {
  id: ExpressId;
  kind: FixtureKind;
  name: string;
  pre?: string;
  /** rooms의 차례 */
  room: number;
  fixed: Fixed;
  at: P2;
  /** 밑의 높이(잰 데에서)와, 그것이 달린 천장의 높이(장면의 z) */
  h: number;
  top: number;
  rim: Segs;
  /** 위에서 본 네모의 두 변(도면의 축) */
  box: Box;
}
/** 방 하나에 드러나 지나가는 것들: 갈래와 이름이 같은 것끼리(109차). low는 밑의 높이(잰 데에서), segs는 위에서 본 둘레. 보온은 of */
export interface Exposed {
  kind: RunKind;
  name: string;
  room: number;
  low: number;
  parts: { id: ExpressId; layer: string; low: number; segs: Segs; of?: ExpressId }[];
}
export interface CeilingRoom {
  room: RoomIn;
  title: string;
  segs: Segs;
  /** 문 없이 트인 데가 있는 면(보나 벽이 위에만 걸친 데)은 그려진 대로 둔 테두리(122차 닿는 범위 — 옆방과 맞닿았는지 볼 때). segs와 같으면 없다 */
  drawn?: Segs;
  /** 높이를 잰 데(장면의 z)와 그것이 무엇인지. mixed면 방의 바닥 높이가 여럿이다 */
  base: number;
  datum: Datum;
  mixed?: true;
  patches: Patch[];
  /** 위에 아무것도 없는 넓이 */
  open: number;
}
/** 층마다 자른 높이(장면의 z)와 벽들 */
export interface CeilingFloor {
  floor: JoineryFloor | null;
  rooms: number[];
  cut: number;
  walls: { id: ExpressId; layer: string; segs: Segs }[];
}
export interface CeilingSite {
  rooms: CeilingRoom[];
  fixtures: Fixture[];
  exposed: Exposed[];
  floors: CeilingFloor[];
  /** 천장 위에 숨은 것, 벽에 단 것, 어느 방에도 들지 않은 것의 수 */
  hidden: number;
  walled: number;
  loose: number;
  bare: number;
  outside: number;
  /** 형상을 셈하지 못한 방 */
  odd: number;
  mute: readonly string[];
}
/** 판을 놓은 천장 하나: 방과 그 높이와 재료, 놓은 판, 판의 가운데에서 비킨 기구들 */
export interface TiledCeiling {
  room: number;
  h: number;
  stuff: string;
  area: number;
  ask: TileAsk;
  tiled: Tiled;
  stray: { fixture: number; by: P2 }[];
}
export interface CeilingFound {
  site: CeilingSite;
  set: CeilingSet;
  tiles: TiledCeiling[];
  /** 나누지 못한 천장의 수 */
  untiled: number;
  /** 함께 그릴 행거(126차 — hangsheet.ts marks). 넣지 않기로 했으면 없다 */
  hangs?: readonly HangMark[];
}
/** 평면에 적을 행거 하나: 번호와 자리, 관을 가로지르는 쪽과 관의 반폭, 층의 열쇠 */
export interface HangMark {
  no: string;
  at: readonly [number, number];
  way: readonly [number, number];
  half: number;
  floor: string;
  drawn: boolean;
}

const HEAD = 1.2;
const PAST = 1.5;
const STAND = 1.8;
const TOUCH = 0.03;
const THIN = 0.01;
const COVERED = 0.3;
/** 바닥의 높이가 다르다고 보는 차이와, 여럿이라고 말할 몫 */
const STEP = 5e-3;
/** 드러나 지나가는 것의 갈래들(적는 차례) */
export const RUN_KINDS: readonly RunKind[] = ['duct', 'pipe', 'cable', 'run'];
const PART = 0.1;
/** 비켰다고 말하는 가장 작은 거리(m) */
export const STRAY = 5e-3;

interface Tri {
  tag: string;
  p: number[];
  low: number;
  top: number;
}
/** 요소의 아래(face −1)나 위(1)를 보는 세모들. 닫히지 않은 것은 모든 눕힌 세모 */
function facing(el: CutElement, face: 1 | -1, tag: string, out: Shelf<Tri>): void {
  const { P, T } = soup(el);
  const side = sideOf(P, T, el.meshes.every((m) => m.closed));
  for (let t = 0; t + 2 < T.length; t += 3) {
    const n = normalOf(P, T[t]!, T[t + 1]!, T[t + 2]!);
    if (Math.abs(n[2]) < 0.1 * Math.hypot(...n) || (side && n[2] * side * face < 0)) continue;
    const p = [0, 1, 2].flatMap((k) => [0, 1, 2].map((i) => P[T[t + k]! + i]!));
    out.add(boxOf([p[0]!, p[1]!, p[3]!, p[4]!, p[6]!, p[7]!]), { tag, p, low: Math.min(p[2]!, p[5]!, p[8]!), top: Math.max(p[2]!, p[5]!, p[8]!) });
  }
}
const heightOf = (p: Plane, x: number, y: number): number => p[0] * x + p[1] * y + p[2];
const thin = (segs: Segs): boolean => (2 * Math.abs(areaOf(segs))) / (lengthOf(segs) || 1) < THIN;
const moved = (segs: Segs, x: number, y: number): Segs => segs.map((v, i) => v + (i % 2 ? y : x));

/** 보이는 면의 재료 */
function stuffOf({ layers, materials, order }: DeckKind): string {
  const say = (l: DeckKind['layers'][number]): string => (l.word ? (l.name === AIR_LAYER ? '' : uiText(l.name)) : l.name.trim());
  const seen = layers.map(say).filter(Boolean);
  if (!layers.length) return [...new Set(materials.map((m) => m.trim()).filter(Boolean))].join(' + ');
  return order === 'unknown' ? [...new Set(seen)].join(' + ') : (seen.at(-1) ?? '');
}

interface Work {
  over: Shelf<Tri>;
  under: Shelf<Tri>;
  info: ReadonlyMap<string, Pick<Patch, 'over' | 'id' | 'stuff' | 'mark'>>;
  walls: Shelf<CutElement>;
  /** 벽이 그 높이에서 차지한 자리(한 번만 자른다) */
  slice(el: CutElement, z: number): Segs;
}

type Offs = Parameters<typeof settled>[0]['offs'];
/** 방 하나. solid는 문 없이 트이지 않은 면의 것만. 형상이 없거나 셈하지 못하면 null */
function* roomOf(room: RoomIn, title: string, offs: Offs, solid: Offs, work: Work): Paced<CeilingRoom | null> {
  const shape = room.shape!;
  const { P: raw, T } = soup(shape);
  const P = settled({ P: raw, T, offs });
  const side = sideOf(P, T, true) || 1;
  const bottom: number[] = [];
  let [base, most] = [shape.bbox![2]!, 0];
  const levels = new Map<number, number>();
  for (let t = 0; t + 2 < T.length; t += 3) {
    const n = normalOf(P, T[t]!, T[t + 1]!, T[t + 2]!);
    if (n[2] * side > -0.5 * Math.hypot(...n)) continue;
    bottom.push(T[t]!, T[t + 1]!, T[t + 2]!);
    const z = (P[T[t]! + 2]! + P[T[t + 1]! + 2]! + P[T[t + 2]! + 2]!) / 3;
    const k = Math.round(z * 1e3);
    levels.set(k, (levels.get(k) ?? 0) + Math.abs(n[2]) / 2);
  }
  // 바닥이 여러 높이인 방은 가장 넓은 것에서
  for (const [k, a] of levels) if (a > most + 1e-9) [base, most] = [k / 1e3, a];
  const all = shadowIn(P, bottom.length ? bottom : T);
  if (!all.length || !(areaOf(all) > 1e-3)) return null;
  const drawn = solid.length < offs.length ? shadowIn(settled({ P: raw, T, offs: solid }), bottom.length ? bottom : T) : null;
  const box = boxOf(all);
  const [ox, oy] = [box[0], box[1]];
  const ground = moved(all, -ox, -oy);
  const size = areaOf(ground);
  const pick = (from: Shelf<Tri>, test: (t: Tri) => boolean, turn: 1 | -1): ReturnType<typeof sheetsOf> => {
    const near: Tri[] = [];
    from.some(box, (t) => (test(t) && near.push(t), false));
    return sheetsOf([...new Set(near)].map(({ tag, p }) => ({ tag, p: p.map((v, i) => (i % 3 === 0 ? v - ox : i % 3 === 1 ? v - oy : v * turn)) })));
  };
  // 1. 높이를 잴 데: 위에서 내려다본 바닥(높이를 뒤집어 가장 낮은 면으로 찾는다)
  const floor = yield* lowest(ground, [0, 0, 0], pick(work.under, (t) => t.top > base - 0.35 && t.top < base + 0.3, -1));
  if (!floor) return null;
  const tops = new Map<number, { area: number; finish: number; sum: number }>();
  for (const p of floor.pieces) {
    const z = 0 - p.bulk / p.area;
    const k = [...tops.keys()].find((o) => Math.abs(o / 1e4 - z) < STEP) ?? Math.round(z * 1e4);
    const own = tops.get(k) ?? { area: 0, finish: 0, sum: 0 };
    tops.set(k, { area: own.area + p.area, finish: own.finish + (p.tag === 'finish' ? p.area : 0), sum: own.sum + z * p.area });
  }
  const [main, ...others] = [...tops.values()].sort((a, b) => b.area - a.area);
  let datum: Datum = 'room';
  const firm = main && [...tops.values()].reduce((s, o) => s + o.area, 0) > COVERED * size;
  if (firm) [base, datum] = [main.sum / main.area, main.finish > main.area / 2 ? 'finish' : 'slab'];
  // 2. 올려다본 면들
  const cap = shape.bbox![5]! + PAST;
  const seen = yield* lowest(ground, [0, 0, 0], pick(work.over, (t) => t.top > base + HEAD && t.low < cap, 1), true);
  if (!seen) return null;
  const patches: Patch[] = [];
  const near: CutElement[] = [];
  work.walls.some(box, (el) => (near.push(el), false));
  for (const p of seen.pieces) {
    const [segs, plane] = [p.segs!, p.plane!];
    const lo = p.low?.h ?? p.high;
    // 천장 바로 아래에 선 벽과 기둥은 뺀다
    const cut = [...new Set(near)].filter((el) => el.bbox![2]! < lo - 0.02 && el.bbox![5]! > lo - 0.02).flatMap((el) => work.slice(el, lo - 0.02));
    const left = cut.length ? yield* outlineOf([segs, moved(cut, -ox, -oy)], (has) => has(0) && !has(1)) : segs;
    if (!left) return null;
    const plan = left.length ? areaOf(left) : 0;
    if (plan < 1e-4 || thin(left)) continue;
    let [low, high] = [Infinity, -Infinity];
    let ends: [P2, P2] = [[0, 0], [0, 0]];
    for (let i = 0; i + 1 < left.length; i += 2) {
      const h = heightOf(plane, left[i]!, left[i + 1]!);
      const at: P2 = [left[i]! + ox, left[i + 1]! + oy];
      if (h < low) [low, ends] = [h, [at, ends[1]]];
      if (h > high) [high, ends] = [h, [ends[0], at]];
    }
    const flat = !plane[0] && !plane[1];
    patches.push({ ...work.info.get(p.tag)!, plane: [plane[0], plane[1], plane[2] - plane[0] * ox - plane[1] * oy], segs: moved(left, ox, oy), plan, area: plan * Math.hypot(1, plane[0], plane[1]), low: low - base, high: high - base, ...(flat ? {} : { ends }) });
  }
  return { room, title, segs: all, ...(drawn?.length ? { drawn } : {}), base, datum, ...(firm && others.some((o) => o.area > PART * size) ? { mixed: true as const } : {}), patches, open: seen.rest.length && !thin(seen.rest) ? areaOf(seen.rest) : 0 };
}

const coversOf = new WeakMap<CeilingRoom, { p: Patch; cover: Cover }[]>();
/** 기구가 어느 방의 어느 천장에 어떻게 달렸는지 */
function placed(fact: FixtureFact, el: CutElement, at: readonly [CeilingRoom, number, Cover][]): Fixture | 'hidden' | 'low' | null {
  const [x0, y0, z0, x1, y1, z1] = el.bbox as unknown as [number, number, number, number, number, number];
  const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
  // 위아래로 겹친 방이면 밑이 바닥 위인 것 가운데 바닥이 가장 높은 방
  const own = at.filter(([r, , c]) => c.has(x, y) && z0 > r.base - 0.05).sort((a, b) => b[0].base - a[0].base)[0];
  if (!own) return null;
  const [room, i] = own;
  const covers = coversOf.get(room) ?? room.patches.map((p) => ({ p, cover: new Cover(p.segs) }));
  coversOf.set(room, covers);
  const e = 0.05;
  // 기구를 위에서 본 둘레의 바로 밖: 돌린 건물에서는 놓인 상자의 귀가 긴 등에서 멀리 벗어나 곁의 낮은 천장을 본다(126차)
  const { P } = soup(el);
  const rim = hullOf(Array.from({ length: P.length / 3 }, (_, k): P2 => [P[k * 3]!, P[k * 3 + 1]!]), 1e-3);
  const out = ([u, v]: Readonly<P2>): P2 => ((l) => [u + ((u - x) * e) / l, v + ((v - y) * e) / l])(Math.hypot(u - x, v - y) || 1);
  const spots: P2[] = [[x, y], ...rim.flatMap((p, k): P2[] => ((q) => [out(p), out([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])])(rim[(k + 1) % rim.length]!))];
  const hits = spots.map((s) => covers.find(({ cover }) => cover.has(...s))?.p);
  // 등이 뚫은 자리로 그 위의 것이 보이면, 등을 두른 천장이 이 등의 천장이다: 둘레의 6할 넘게 같은 높이이고 등이 거기까지 올라갔을 때
  const round = hits.slice(1).flatMap((p) => (p ? [{ p, z: heightOf(p.plane, x, y) }] : []));
  const mid = hits[0] ? heightOf(hits[0].plane, x, y) : Infinity;
  const ring = round.find(({ p, z }) => p.over === 'ceiling' && z < mid - TOUCH && z1 > z - e && round.filter((o) => Math.abs(o.z - z) < TOUCH).length > 0.6 * round.length)?.p;
  const over = ring ?? hits[0] ?? hits.find(Boolean);
  const top = over ? heightOf(over.plane, x, y) : Infinity;
  if (z0 > top + TOUCH) return 'hidden';
  const fixed: Fixed = z1 > top + TOUCH ? 'in' : z1 >= top - TOUCH ? 'on' : 'hung';
  if (fixed === 'hung' && z0 < room.base + STAND) return 'low';
  if (!over) return 'low';
  return { id: fact.id, kind: fact.kind as FixtureKind, name: fact.name, ...(fact.pre ? { pre: fact.pre } : {}), room: i, fixed, at: [x, y], h: z0 - room.base, top, rim: shadowOf(el), box: [x0, y0, x1, y1] };
}

/** 요소의 밑이 위에서 본 자리 segs 안에서 가장 낮은 데. 세모마다 안에 든 귀, 둘레의 귀가 놓인 데, 둘레와 만나는 데를 본다 */
export function lowIn(el: CutElement, segs: Segs): number {
  const { P, T } = soup(el);
  const inside = new Cover(segs);
  let low = Infinity;
  for (let t = 0; t + 2 < T.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [P[T[t + k]!]!, P[T[t + k]! + 1]!, P[T[t + k]! + 2]!] as const) as [Readonly<Spot>, Readonly<Spot>, Readonly<Spot>];
    if (Math.min(a[2], b[2], c[2]) >= low) continue;
    for (const p of [a, b, c]) if (p[2] < low && inside.has(p[0], p[1])) low = p[2];
    const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let i = 0; i + 3 < segs.length; i += 4) {
      const [x, y, u, v] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
      if (Math.abs(d) > 1e-12) {
        const s = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / d;
        const r = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / d;
        if (s >= 0 && r >= 0 && s + r <= 1) low = Math.min(low, a[2] + s * (b[2] - a[2]) + r * (c[2] - a[2]));
      }
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
        const e = (q[0] - p[0]) * (v - y) - (q[1] - p[1]) * (u - x);
        if (Math.abs(e) < 1e-12) continue;
        const k = ((x - p[0]) * (v - y) - (y - p[1]) * (u - x)) / e;
        const m = ((x - p[0]) * (q[1] - p[1]) - (y - p[1]) * (q[0] - p[0])) / e;
        if (k >= 0 && k <= 1 && m >= 0 && m <= 1) low = Math.min(low, p[2] + k * (q[2] - p[2]));
      }
    }
  }
  return low;
}
type Spot = [number, number, number];

/** 방마다 드러나 지나가는 것들 */
function* exposedIn(rooms: readonly CeilingRoom[], seats: Seats, runs: readonly FixtureFact[], shapes: ReadonlyMap<ExpressId, CutElement>): Paced<Exposed[]> {
  const by = new Map<string, Exposed>();
  for (const f of runs) {
    const el = shapes.get(f.id);
    const b = el?.bbox;
    if (!el || !b || el.empty) continue;
    yield;
    let shade: Segs | null = null;
    for (const i of seats.at([b[0]!, b[1]!, b[3]!, b[4]!])) {
      const r = rooms[i]!;
      if (b[5]! < r.base + HEAD) continue;
      for (const p of r.patches) {
        // 보 밑으로 지나는 것은 보의 밑보다 낮을 때만 드러난 것이다. 보의 옆이나 속은 다른 면이 본다
        if (b[2]! > r.base + p.high - TOUCH) continue;
        const o = boxOf(p.segs);
        if (o[0] >= b[3]! || o[2] <= b[0]! || o[1] >= b[4]! || o[3] <= b[1]!) continue;
        shade ??= shadowOf(el);
        const segs = yield* outlineOf([p.segs, shade], (has) => has(0) && has(1));
        const plan = segs?.length ? areaOf(segs) : 0;
        if (!segs || plan < 1e-4) continue;
        const low = lowIn(el, segs);
        const box = boxOf(segs);
        if (!(low < heightOf(p.plane, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2) - TOUCH) || low < r.base + HEAD) continue;
        const key = `${i} ${f.kind} ${f.name}`;
        const own = by.get(key) ?? by.set(key, { kind: f.kind as RunKind, name: f.name, room: i, low: Infinity, parts: [] }).get(key)!;
        own.low = Math.min(own.low, low - r.base);
        own.parts.push({ id: f.id, layer: el.layer, low: low - r.base, segs, ...(f.of ? { of: f.of } : {}) });
      }
    }
  }
  // 보온만 걸친 방에는 그것이 덮은 것이 없다: 함께 보이는 것만 적는다
  return [...by.values()].filter((e) => e.parts.some((p) => !p.of));
}

function* gauged(own: readonly { room: RoomIn; title: string; offs: Offs; solid: Offs }[], facts: readonly FixtureFact[], shapes: ReadonlyMap<ExpressId, CutElement>, work: Work): Paced<Pick<CeilingSite, 'rooms' | 'fixtures' | 'exposed' | 'floors' | 'hidden' | 'walled' | 'loose' | 'odd'>> {
  const rooms: CeilingRoom[] = [];
  let odd = 0;
  for (const { room, title, offs, solid } of own) {
    yield;
    const got = yield* roomOf(room, title, offs, solid, work);
    got ? rooms.push(got) : odd++;
  }
  const seats = new Seats(rooms.map((r) => boxOf(r.segs)));
  const covers = rooms.map((r) => new Cover(r.segs));
  const fixtures: Fixture[] = [];
  let [hidden, walled, loose] = [0, 0, 0];
  const passing = (f: FixtureFact): boolean => RUN_KINDS.includes(f.kind as RunKind);
  for (const f of facts) {
    const el = shapes.get(f.id);
    if (!el?.bbox || el.empty || passing(f)) continue;
    yield;
    const b = el.bbox;
    const got = placed(f, el, seats.at([b[0]!, b[1]!, b[3]!, b[4]!]).map((i) => [rooms[i]!, i, covers[i]!]));
    if (got === null) loose++;
    else if (got === 'hidden') hidden++;
    else if (typeof got === 'object') {
      // 벽에 단 등: 밑에서 위까지 어느 높이에서든 벽에 닿았다
      const by = 0.02;
      /** 둘레의 귀와 변의 가운데에서 2 cm 밖(상자로 보면 돌린 집에서 벽 가까이의 등이 벽에 닿은 것이 된다) */
      const round = got.rim.flatMap((_, i, l): P2[] => (i % 4 ? [] : [[l[i]!, l[i + 1]!], [(l[i]! + l[i + 2]!) / 2, (l[i + 1]! + l[i + 3]!) / 2]])).map(([x, y]): P2 => ((d) => [x + ((x - got.at[0]) * by) / d, y + ((y - got.at[1]) * by) / d])(Math.hypot(x - got.at[0], y - got.at[1]) || 1));
      const touching = got.fixed === 'hung' && work.walls.some([b[0]! - by, b[1]! - by, b[3]! + by, b[4]! + by], (w) => {
        const z = (b[2]! + b[5]!) / 2;
        if (w.bbox![2]! > z || w.bbox![5]! < z) return false;
        const at = new Cover(work.slice(w, z));
        return round.some((q) => at.has(...q));
      });
      // 윗면과 아랫면의 그림자가 겹친 것을 둘레 하나로
      if (touching) walled++;
      else fixtures.push({ ...got, rim: (yield* outlineOf([got.rim], (has) => has(0))) ?? got.rim });
    }
  }
  // 천장에 끼운 것이 뚫은 자리로 보이는 것(윗바닥이나 그 위의 다른 천장)은 뺀다
  for (const [i, r] of rooms.entries()) {
    const mine = fixtures.filter((f) => f.room === i && f.fixed !== 'hung');
    if (!mine.length) continue;
    const next: Patch[] = [];
    for (const p of r.patches) {
      const gone = mine.filter((f) => heightOf(p.plane, ...f.at) > f.top + TOUCH).flatMap((f) => f.rim);
      if (!gone.length) {
        next.push(p);
        continue;
      }
      yield;
      const segs = yield* outlineOf([p.segs, gone], (has) => has(0) && !has(1));
      const plan = segs?.length ? areaOf(segs) : 0;
      if (segs && (plan < 1e-4 || thin(segs))) continue;
      next.push(segs ? { ...p, segs, plan, area: (p.area * plan) / p.plan } : p);
    }
    r.patches = next;
  }
  const exposed = yield* exposedIn(rooms, seats, facts.filter(passing), shapes);
  const by = new Map<string, CeilingFloor>();
  rooms.forEach((r, i) => ((f) => (by.get(f?.key ?? '') ?? by.set(f?.key ?? '', { floor: f, rooms: [], cut: 0, walls: [] }).get(f?.key ?? '')!).rooms.push(i))(r.room.floor));
  for (const f of by.values()) {
    yield;
    // 자르는 높이: 넓이로 한가운데인 천장의 5 cm 아래
    const list = f.rooms.flatMap((i) => rooms[i]!.patches.flatMap((p) => (p.over === 'beam' ? [] : [{ z: rooms[i]!.base + p.low, a: p.plan }]))).sort((a, b) => a.z - b.z);
    let left = list.reduce((s, x) => s + x.a, 0) / 2;
    f.cut = (list.find((x) => (left -= x.a) <= 0)?.z ?? rooms[f.rooms[0]!]!.base + 2.4) - 0.05;
    const box = f.rooms.reduce<Box>((m, i) => ((b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])] as Box)(boxOf(rooms[i]!.segs)), [Infinity, Infinity, -Infinity, -Infinity]);
    const near = new Set<CutElement>();
    work.walls.some([box[0] - 1, box[1] - 1, box[2] + 1, box[3] + 1], (el) => (el.bbox![2]! < f.cut && el.bbox![5]! > f.cut && near.add(el), false));
    f.walls = [...near].map((el) => ({ id: el.id, layer: el.layer, segs: work.slice(el, f.cut) })).filter((w) => w.segs.length);
  }
  return { rooms, fixtures, exposed, floors: [...by.values()].sort((a, b) => (a.floor?.z ?? Infinity) - (b.floor?.z ?? Infinity)), hidden, walled, loose, odd };
}

const WALL = /^Ifc(Wall|Column|CurtainWall|Pile)/;
const offOf = ({ n, at, off }: Face): Offs[number] => ({ n, at, off });
/** 문이나 창 없이 열에 하나 넘게 트인 면인지: 보나 벽이 위에만 걸친 데. 거기서 잰 거리는 걸친 보의 것일 수 있어 온 면을 옮기지 않는다 */
const passed = (f: Face): boolean => f.holes.reduce((s, h) => s + (h.id === undefined && !h.glass ? Math.abs(ringArea(h.ring)) : 0), 0) > f.area / 10;
/** 모아 잰다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function ceilingSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<CeilingSite | null> {
  const got = await counted.shelled(stopped);
  const decks = got && (await counted.decks(stopped));
  if (!got || !decks || stopped()) return null;
  const { found, around } = got;
  const over = host.over?.names.length ? host.over : undefined;
  const files = [host.client as Pick<CutHost['client'], 'query'>, ...(over?.piercing(host.index.shift) ?? []).map((f) => f.client as unknown as Pick<CutHost['client'], 'query'>)];
  const facts = await Promise.all(files.map((c) => c.query<FixtureFact[]>({ q: 'fixtures' }).catch(() => null)));
  if (!facts[0] || stopped()) return null;
  const list = facts.flatMap((l, f) => (l ?? []).map((x) => ({ ...x, id: drawnId(f, x.id) })));
  const hung = new Set(list.map((f) => f.id));
  const shapes = new Map<ExpressId, CutElement>();
  const [above, under, walls] = [new Shelf<Tri>(), new Shelf<Tri>(), new Shelf<CutElement>()];
  const info = new Map<string, Pick<Patch, 'over' | 'id' | 'stuff' | 'mark'>>();
  for (const el of around.all) {
    if (!el.bbox || el.empty) continue;
    if (hung.has(el.id)) {
      // 한 요소의 부품이 여럿이면 한 형상으로
      const was = shapes.get(el.id);
      shapes.set(el.id, was ? { ...was, meshes: [...was.meshes, ...el.meshes], bbox: Array.from(el.bbox, (v, k) => (k < 3 ? Math.min : Math.max)(v, was.bbox![k]!)) } : el);
    }
    const deck = decks.owner.get(el.id);
    const kind = deck === undefined ? undefined : decks.survey.of.get(deck);
    if (kind) {
      const role: Over = kind.role === 'ceiling' ? 'ceiling' : kind.role === 'roof' ? 'roof' : 'slab';
      const tag = String(deck);
      info.set(tag, { over: role, id: deck!, stuff: stuffOf(kind), mark: kind.mark });
      facing(el, -1, tag, above);
      if (kind.role !== 'ceiling') facing(el, 1, kind.skin ? 'finish' : 'slab', under);
    } else if (el.layer === 'IfcBeam') {
      const tag = String(el.id);
      info.set(tag, { over: 'beam', id: el.id, stuff: '', mark: '' });
      facing(el, -1, tag, above);
    } else if (WALL.test(el.layer)) walls.add([el.bbox[0]!, el.bbox[1]!, el.bbox[3]!, el.bbox[4]!], el);
  }
  const cuts = new Map<CutElement, Map<number, Segs>>();
  const slice = (el: CutElement, z: number): Segs => {
    const own = cuts.get(el) ?? cuts.set(el, new Map()).get(el)!;
    const k = Math.round(z * 1e3);
    if (!own.has(k)) own.set(k, bodyAt(el, k / 1e3 + 1.3e-4).regions.reduce<Segs>((l, r) => regionSegs(r, l), []));
    return own.get(k)!;
  };
  const inside = found.rooms.filter((r) => !r.fact.outside);
  const own = inside.filter((r) => r.shape?.bbox).map((room) => ({ room, title: [room.fact.number, room.fact.name === room.fact.number ? '' : room.fact.name].filter(Boolean).join(' '), ...((faces) => ({ offs: faces.map(offOf), solid: faces.filter((f) => !passed(f)).map(offOf) }))((around.shells.get(room.id)?.faces ?? []).filter((f) => f.wall && !bare(f))) }));
  const made = await pacer(() => !stopped())(gauged(own, list, shapes, { over: above, under, info, walls, slice }));
  return made && { ...made, bare: inside.length - own.length, outside: found.rooms.length - inside.length, mute: [...new Set([...found.mute, ...decks.mute, ...(over ? over.names.filter((_, i) => !facts[i + 1]) : [])])] };
}

/** 방마다 붙인 판의 크기(109차 — 글): kept가 있으면(틀의 것) 그것, 없으면 이 브라우저의 것. groups는 고치는 칸에 줄 것, lost와 twice는 맞는 방을 찾지 못한 것 */
export async function tileRooms(host: CutHost, { rooms }: CeilingSite, kept?: readonly (readonly [spot: string, group: string])[]): Promise<{ of: ReadonlyMap<ExpressId, string>; groups: RoomGroups; lost: string[]; twice: string[] }> {
  const groups = await RoomGroups.of(host, rooms.map(({ room, segs }) => ({ id: room.id, floor: room.floor?.name ?? '', number: room.fact.number, name: room.fact.name, area: areaOf(segs) })), TILES_KEY);
  return { ...(kept ? keptIn(groups.rooms, kept) : { of: groups.of, lost: [], twice: [] }), groups };
}
/** 붙인 글에서 판의 크기를. 읽을 수 없는 글은 붙이지 않은 것이다 */
export const tilesFrom = (of: ReadonlyMap<ExpressId, string>, unit: CutHost['index']['lengthUnit']): Map<ExpressId, Pick<TileAsk, 'w' | 'h'> | null> => new Map([...of].flatMap(([id, s]) => ((t) => (t === undefined ? [] : [[id, t] as const]))(tileText(s, unit))));

/** 넣은 크기로 판을 놓는다. 크기를 넣지 않았으면 놓지 않는다. own은 방마다 따로 정한 판(null이면 그 방은 나누지 않는다 — 109차). 그만두었으면 null */
export async function ceilingOf(site: CeilingSite, set: CeilingSet, stopped: () => boolean, own: ReadonlyMap<ExpressId, Pick<TileAsk, 'w' | 'h'> | null> = new Map()): Promise<CeilingFound | null> {
  const usual = tileOf(set);
  const asks = site.rooms.map(({ room }) => ((x) => (x === undefined ? usual : x && tileOf({ ...set, ...x })))(own.get(room.id)));
  if (!asks.some(Boolean)) return { site, set, tiles: [], untiled: 0 };
  let untiled = 0;
  const lay = function* (): Paced<TiledCeiling[]> {
    const out: TiledCeiling[] = [];
    for (const [i, r] of site.rooms.entries()) {
      const ask = asks[i];
      if (!ask) continue;
      const mine = site.fixtures.flatMap((f, k) => (f.room === i ? [{ f, k }] : []));
      for (const list of alike(r.patches.filter((p) => p.over === 'ceiling' && !p.ends))) {
        yield;
        const [first] = list as [Patch];
        const all = list.flatMap((p) => p.segs);
        const whole = list.length > 1 ? yield* outlineOf([all], (has) => has(0)) : all;
        // 줄은 등을 빼기 전의 천장에서 놓는다: 등이 하나 있고 없고에 따라 줄이 옮겨 가지 않는다
        const grid = whole && gridOn(whole, ask);
        const own = mine.filter(({ f }) => f.fixed !== 'hung' && Math.abs(f.top - r.base - first.low) < TOUCH);
        const gone = own.filter(({ f }) => f.fixed === 'in').flatMap(({ f }) => f.rim);
        const ground = whole && gone.length ? yield* outlineOf([whole, gone], (has) => has(0) && !has(1)) : whole;
        const tiled = grid && ground && (ground.length ? yield* tilesOn(ground, grid) : null);
        if (!tiled) {
          untiled++;
          continue;
        }
        const cover = new Cover(whole);
        const near = own.filter(({ f }) => ([[f.at[0], f.at[1]], [f.box[0] - 0.05, f.at[1]], [f.box[2] + 0.05, f.at[1]], [f.at[0], f.box[1] - 0.05], [f.at[0], f.box[3] + 0.05]] as P2[]).some((p) => cover.has(...p)));
        out.push({ room: i, h: first.low, stuff: first.stuff, area: areaOf(whole), ask, tiled, stray: near.flatMap(({ f, k }) => ((by) => (Math.max(...by) > STRAY ? [{ fixture: k, by }] : []))(strayOf(tiled.grid, f.rim))) });
      }
    }
    return out;
  };
  const tiles = await pacer(() => !stopped())(lay());
  return tiles && { site, set, tiles, untiled };
}
/** 방의 천장들을 높이와 재료마다. 넓은 것부터 */
export interface Height {
  over: Over;
  stuff: string;
  marks: string[];
  low: number;
  high: number;
  area: number;
  patches: Patch[];
}
/** 한 천장의 조각들끼리: 평평한 것은 재료와 높이가, 기운 것은 요소와 면이 같다(1 mm 안). 수를 반올림한 글로 견주면 끝자리의 반올림으로 한 천장이 둘로 갈리는 자리가 생긴다(114차 검토) */
function alike(patches: readonly Patch[]): Patch[][] {
  const out: Patch[][] = [];
  for (const p of patches) {
    const own = out.find(([o]) => o!.over === p.over && !o!.ends === !p.ends && (p.ends ? o!.id === p.id : o!.stuff === p.stuff) && p.segs.every((x, i) => i % 2 > 0 || Math.abs(heightOf(o!.plane, x, p.segs[i + 1]!) - heightOf(p.plane, x, p.segs[i + 1]!)) < 1e-3));
    if (own) own.push(p);
    else out.push([p]);
  }
  return out;
}
export function heightsOf({ patches }: CeilingRoom): Height[] {
  const heights = alike(patches).map((own): Height => ({ over: own[0]!.over, stuff: own[0]!.stuff, marks: [...new Set(own.map((p) => p.mark).filter(Boolean))], low: own.reduce((m, p) => Math.min(m, p.low), Infinity), high: own.reduce((m, p) => Math.max(m, p.high), -Infinity), area: own.reduce((s, p) => s + p.area, 0), patches: own }));
  return heights.sort((a, b) => Number(a.over === 'beam') - Number(b.over === 'beam') || b.area - a.area);
}
