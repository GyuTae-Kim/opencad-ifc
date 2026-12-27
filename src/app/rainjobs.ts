/**
 * 물매와 고이는 자리(114차)에 쓸 것을 모아 잰다(순수 — DOM 없음): 맞닿은 판(바닥판 · 지붕 · 그 위의 켜)을 지붕 하나로 묶고, 위에서 보이는 면과 막는 것과 드레인을 raingauge.ts에 준다. 표와 그림은 rainsheet.ts, 넣은 값은 rainbook.ts, 드레인은 src/ifc/model/drains.ts.
 *
 * - 판: IfcSlab · IfcRoof와 그 부품, 천장이 아닌 눕힌 IfcCovering(마감 · 방수 · 단열), 넓고 눕힌 IfcPlate와 IfcBuildingElementProxy(기운 누름 콘크리트를 그렇게 적기도 한다). 보는 것은 언제나 맨 위에 드러난 면이다: 구조판이 평평해도 그 위의 켜가 기울었으면 그 기울기다
 * - 지붕 하나: 평면에서 닿고 위아래로 2 cm 안에서 닿은 판들이다. 층이 달라도 닿았으면 하나다
 * - 막는 것: 그 판에 선 벽 · 기둥 · 보 · 받침의 윗면이다. 떠 있는 것, 난간, 기기, 위에서 보아 0.02 m²가 안 되는 것은 막지 않는 것으로 본다
 * - 안과 밖: 층의 외곽선(areajobs.ts) 안이고 위를 다른 판이 덮은 데는 건물의 안이라 빼고, 그 둘레는 벽이다. 파라펫으로 둘러싸였어도 위가 트였으면 지붕이다. 외곽선을 찾지 못한 층은 위가 덮인 데를 모두 안으로 본다. 벽이 없는 층(주차장)은 위가 덮였어도 본다. 이름으로 고른 방도 본다
 * - 위가 덮인 데(발코니 밑의 발코니, 처마 밑)는 물이 지나는 데로는 보고, 넓이는 따로 적는다
 * - 드레인: 지붕의 자리에 있고(0.5 m 곁까지) 높이가 그 면에서 0.5 m 안인 것이다. 드레인을 놓으려고 판에 낸 구멍(1 m²까지)에 들었으면 그 구멍의 둘레가 드레인의 둘레다. 둘레는 위에서 본 것이고 한 쪽이 0.1 m보다 작으면 그만큼으로 본다
 * - 적힌 물매(115차 — Pset_SlabCommon의 PitchAngle)는 그 판의 윗면과 견준다. 위에 덮은 켜가 아니라 판 자신의 것이고, 0.05° 넘게 다른 데가 판의 1 %(와 0.1 m²)를 넘으면 다른 것이다
 * - 폭이 0.1 m가 안 되는 자투리(벽 밖으로 조금 나온 바닥판)와 0.5 m²가 안 되는 지붕은 넣지 않는다
 * - 결정(2026-12-27): 0.05°(물매 0.09 %. 도를 소수 첫째 자리까지 적은 글이 그 안에 든다) · 1 % · 2 cm · 0.02 m² · 0.5 m · 0.1 m · 0.5 m² · 층의 높이에서 위아래로 보는 거리는 스스로 정했다
 * - 일의 양: 판의 쌍의 수, 지붕마다 (면의 수)²에 겹친 변의 수, raingauge.ts
 */
import type { DrainFact, ExpressId } from '../contracts';
import { patchesOf } from './areagauge';
import { shadowOf } from './areajobs';
import { namedIn } from './checkbook';
import { lowest, sheetsOf } from './checkmath';
import type { Counted, CutHost } from './cutjobs';
import { floorsBy } from './cutjobs';
import { hullOf, soup } from './ductgauge';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { areaOf, Cover, lengthOf, loopsIn, outlineOf, segsOf, type Segs } from './planarea';
import { drawnId, fileOf, ownId, planElements, type CutElement, type Paced } from './plancut';
import { type P2, gaugeRain, type RainFace, type RainFound, type Sink, steep } from './raingauge';
import type { RainSet } from './rainbook';
import { northOf } from './sheetdlg';
import { bulkOf, normalOf, sideOf } from './stairtops';
import { baseOf } from './walkjobs';

export interface RainDrain extends DrainFact {
  at: P2;
  rim: Segs;
}
/** 물이 한 데로 가는 자리 */
export interface RainCatch {
  to: Sink;
  /** 어디인지 모르면 갈 수 있는 데들 */
  among: Sink[];
  area: number;
  /** 고였다가 넘어오는 넓이와, 위가 덮인 넓이 */
  via: number;
  covered: number;
  /** 그 자리에서 가장 완만한 물매(비). 얇은 자투리는 보지 않는다 */
  gentle: number;
  rim: Segs;
}
/** 지붕 하나 */
export interface RainRoof {
  /** 맨 위에 놓인 판이 든 층 */
  floor: JoineryFloor | null;
  /** 가장 높은 데(장면의 z) */
  top: number;
  /** 이 지붕의 셈이 쓴 원점(장면의 m) */
  origin: P2;
  found: RainFound;
  catches: RainCatch[];
  /** 웅덩이마다 물의 둘레와, 거기로 흘러드는 넓이 */
  pools: { rim: Segs; feed: number }[];
  drains: RainDrain[];
  /** 위를 다른 판이 덮은 자리 */
  lid: Segs;
  /** 그림에 그릴 막는 것과 건물의 안의 둘레 */
  blocks: Segs[];
  indoors: Segs;
  /** 면의 표(faces의 tag)마다 요소 */
  parts: ReadonlyMap<string, { id: ExpressId; mark: string }>;
}
/** 적힌 물매와 그린 윗면이 다른 판(115차). 각은 라디안, 넓이는 위에서 본 것 */
export interface RainTilt {
  id: ExpressId;
  mark: string;
  name: string;
  floor: JoineryFloor | null;
  /** 놓인 지붕(roofs의 차례). 어느 지붕에도 들지 않았으면 -1 */
  roof: number;
  said: number;
  /** 윗면의 가장 완만한 각과 가파른 각(넓이의 1 %씩은 뺀 것) */
  low: number;
  high: number;
  area: number;
  /** 적힌 것과 다른 넓이 */
  off: number;
}
export interface RainsFound {
  set: RainSet;
  roofs: RainRoof[];
  /** 물매가 적힌 판의 수와, 그 가운데 그린 것이 다른 판들 */
  told: number;
  tilts: RainTilt[];
  /** 어느 지붕에도 놓이지 않은 드레인, 셈하지 못한 지붕, 외곽선을 찾지 못한 층의 이름들 */
  stray: number;
  odd: number;
  blind: string[];
  /** 북쪽(장면의 x, y)과, 파일에 적혔는지 */
  north: P2;
  sure: boolean;
  mute: readonly string[];
}

const TOUCH = 0.02;
const REACH = 0.5;
const THIN = 0.1;
const LEAST = 0.5;
const STAND = /^Ifc(Wall|Column|Beam|Member|Plate|CurtainWall|Footing|Pile|Stair|Ramp|Chimney|BuildingElement|ElementAssembly|Course|Kerb|Pavement|Slab|Roof)/;
const TILT = (0.05 * Math.PI) / 180;
const LAID = /^Ifc(Slab|Roof|Pavement|Course)/;
const MAYBE = /^Ifc(Covering|Plate|BuildingElement)/;

interface Body {
  el: CutElement;
  box: ArrayLike<number>;
  shade: Segs;
}
const meets = (a: ArrayLike<number>, b: ArrayLike<number>, by: number): boolean => a[0]! < b[3]! + by && a[3]! > b[0]! - by && a[1]! < b[4]! + by && a[4]! > b[1]! - by;
/** 요소의 위를 보는 세모들(높이를 뒤집어 lowest가 가장 높은 면을 찾게). 닫히지 않은 것은 눕힌 세모 모두 */
function* topsOf({ el }: Body, tag: string, [ox, oy]: P2): Generator<{ tag: string; p: number[] }> {
  const { P, T } = soup(el);
  const side = sideOf(P, T, el.meshes.every((m) => m.closed));
  for (let t = 0; t + 2 < T.length; t += 3) {
    const n = normalOf(P, T[t]!, T[t + 1]!, T[t + 2]!);
    if (Math.abs(n[2]) < 0.05 * Math.hypot(...n) || (side && n[2] * side < 0)) continue;
    yield { tag, p: [0, 1, 2].flatMap((k) => [P[T[t + k]!]! - ox, P[T[t + k]! + 1]! - oy, 0 - P[T[t + k]! + 2]!]) };
  }
}
/** 기울어서 높이가 큰 켜인지(114차 검토): 두께(부피를 위에서 본 넓이로 나눈 것)가 폭(넓이의 두 배를 둘레로 나눈 것)보다 훨씬 작다. 벽의 단열재와 관의 보온은 위에서 본 폭이 좁아 들지 않는다 */
const sheet = ({ el, shade }: Body): boolean => el.meshes.every((m) => m.closed) && ((s) => s.T.length > 0 && Math.abs(bulkOf(s.P, s.T)) / areaOf(shade) < (0.3 * 2 * areaOf(shade)) / lengthOf(shade))(soup(el));
/** 판의 윗면이 적힌 물매와 다른 데. 다르지 않으면 null */
function tiltOf(body: Body, said: number): Pick<RainTilt, 'said' | 'low' | 'high' | 'area' | 'off'> | null {
  const faces: { angle: number; area: number }[] = [];
  for (const { p } of topsOf(body, '', [0, 0])) {
    const n = normalOf(p, 0, 3, 6);
    faces.push({ angle: Math.atan2(Math.hypot(n[0], n[1]), Math.abs(n[2])), area: Math.abs(n[2]) / 2 });
  }
  faces.sort((a, b) => a.angle - b.angle);
  const area = faces.reduce((s, f) => s + f.area, 0);
  const off = faces.reduce((s, f) => s + (Math.abs(f.angle - said) > TILT ? f.area : 0), 0);
  if (off <= Math.max(0.1, 0.01 * area)) return null;
  const at = (share: number): number => {
    let sum = 0;
    return (faces.find((f) => (sum += f.area) >= share * area) ?? faces.at(-1)!).angle;
  };
  return { said, low: at(0.01), high: at(0.99), area, off };
}
const moved = (segs: Segs, x: number, y: number): Segs => segs.map((v, i) => v + (i % 2 ? y : x));

interface Work {
  decks: Body[];
  stands: Body[];
  drains: { fact: DrainFact; box: ArrayLike<number>; rim: Segs }[];
  floors: readonly { z: number; outer: Segs | null; bare: boolean; name: string }[];
  /** 이름으로 고른 방들의 자리와 바닥의 높이 */
  open: readonly { z: number; segs: Segs }[];
  floorOf(id: ExpressId): JoineryFloor | null;
  markOf(id: ExpressId): string;
  gap: number;
}
/** 맞닿은 판들끼리 */
function groupsOf(decks: readonly Body[]): Body[][] {
  const up = decks.map((_, i) => i);
  const find = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]!]!;
    return i;
  };
  const sorted = decks.map((d, i) => ({ d, i })).sort((a, b) => a.d.box[0]! - b.d.box[0]!);
  sorted.forEach(({ d, i }, k) => {
    for (let j = k + 1; j < sorted.length && sorted[j]!.d.box[0]! <= d.box[3]! + 0.05; j++) {
      const o = sorted[j]!;
      if (meets(d.box, o.d.box, 0.05) && d.box[2]! <= o.d.box[5]! + TOUCH && o.d.box[2]! <= d.box[5]! + TOUCH) up[find(i)] = find(o.i);
    }
  });
  const by = new Map<number, Body[]>();
  decks.forEach((d, i) => ((k) => by.get(k)?.push(d) ?? by.set(k, [d]))(find(i)));
  return [...by.values()];
}

/** 지붕 하나. 볼 데가 없으면 undefined, 셈하지 못하면 null */
function* roofOf(own: readonly Body[], work: Work, blind: Set<string>, used: Set<number>): Paced<RainRoof | null | undefined> {
  const box = own.reduce<number[]>((m, { box: b }) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, b[k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  const o: P2 = [box[0]!, box[1]!];
  const shift = (s: Segs): Segs => moved(s, 0 - o[0], 0 - o[1]);
  const mine = new Set(own);
  const lids = work.decks.filter((d) => !mine.has(d) && meets(d.box, box, 0) && d.box[2]! > box[5]! + 1.2);
  const lid = lids.length ? yield* outlineOf([lids.flatMap((d) => shift(d.shade))], (has) => has(0)) : [];
  const deck = yield* outlineOf([own.flatMap((d) => shift(d.shade))], (has) => has(0));
  if (!lid || !deck) return null;
  // 건물의 안: 이 지붕의 높이에 바닥이 있는 층마다
  let indoors: Segs = [];
  if (lid.length)
    for (const f of work.floors) {
      if (f.z < box[2]! - 0.3 || f.z > box[5]! + 0.6 || f.bare) continue;
      if (!f.outer) blind.add(f.name);
      const rooms = work.open.filter((r) => Math.abs(r.z - f.z) < 1).flatMap((r) => shift(r.segs));
      const more = yield* outlineOf([lid, f.outer ? shift(f.outer) : [], rooms, indoors], (has) => has(3) || (has(0) && (!f.outer || has(1)) && !has(2)));
      if (!more) return null;
      indoors = more;
    }
  const near = work.stands.filter((b) => !mine.has(b) && meets(b.box, box, 0.05) && b.box[2]! < box[5]! + TOUCH && b.box[5]! > box[2]! + TOUCH);
  const blocks = near.map((b) => shift(b.shade));
  // 벽 밖으로 조금 나온 자투리와 너무 작은 데는 건물의 안과 같이 뺀다
  const rest = yield* outlineOf([deck, indoors, blocks.flat()], (has) => has(0) && !has(1));
  if (!rest) return null;
  const slim = patchesOf(loopsIn(rest)).filter((p) => p.area < LEAST || (2 * p.area) / lengthOf(p.loops.flatMap((l) => segsOf(l))) < THIN).flatMap((p) => p.loops.flatMap((l) => segsOf(l)));
  if (slim.length) {
    const more = yield* outlineOf([indoors, slim], (has) => has(0) || has(1));
    if (!more) return null;
    indoors = more;
  }
  const ground = yield* outlineOf([deck, ...(blocks.length ? [blocks.flat()] : [])], (has) => has(0) || (blocks.length > 0 && has(1)));
  if (!ground) return null;
  const left = yield* outlineOf([deck, indoors], (has) => has(0) && !has(1));
  if (!left) return null;
  if (!left.length || areaOf(left) < LEAST) return undefined;
  const parts = new Map<string, { id: ExpressId; mark: string }>();
  const tris = (list: readonly Body[], letter: string): { tag: string; p: number[] }[] => list.flatMap((b, i) => (parts.set(`${letter}${i}`, { id: b.el.id, mark: work.markOf(b.el.id) }), [...topsOf(b, `${letter}${i}`, o)]));
  const seen = yield* lowest(ground, [0, 0, 0], sheetsOf([...tris(own, 'd'), ...tris(near, 'b')]), true);
  if (!seen) return null;
  const faces = seen.pieces.map(({ tag, segs, plane }): RainFace => ({ tag, segs: segs!, plane: [0 - plane![0], 0 - plane![1], 0 - plane![2]], ...(tag.startsWith('b') ? { block: true as const } : {}) }));
  // 드레인
  const covers = faces.map((f) => new Cover(f.segs));
  const inside = new Cover(indoors);
  /** 판에 낸 구멍들(속이 왼쪽인 고리로) */
  const voids = loopsIn(deck).flatMap((l) => ((s) => (areaOf(s) < 0 && areaOf(s) > -1 ? [segsOf(Array.from({ length: l.length }, (_, i) => l[l.length - 2 - (i - (i % 2)) + (i % 2)]!))] : []))(segsOf(l)));
  const holes = voids.map((segs) => ({ segs, cover: new Cover(segs) }));
  const drains: RainDrain[] = [];
  for (const [k, d] of work.drains.entries()) {
    if (used.has(k) || !meets(d.box, box, REACH)) continue;
    const at: P2 = [(d.box[0]! + d.box[3]!) / 2 - o[0], (d.box[1]! + d.box[4]!) / 2 - o[1]];
    if (inside.has(...at)) {
      used.add(k);
      continue;
    }
    const spots: P2[] = [at, ...[0.1, 0.25, REACH].flatMap((r) => Array.from({ length: 8 }, (_, i): P2 => [at[0] + r * Math.cos((i * Math.PI) / 4), at[1] + r * Math.sin((i * Math.PI) / 4)]))];
    const f = spots.map((s) => faces.find((x, i) => !x.block && covers[i]!.has(...s))).find(Boolean);
    const z = f && f.plane[0] * at[0] + f.plane[1] * at[1] + f.plane[2];
    if (z === undefined || d.box[2]! > z + REACH || d.box[5]! < z - REACH) continue;
    used.add(k);
    const own = holes.filter((h) => h.cover.has(...at)).flatMap((h) => h.segs);
    const rim = own.length ? yield* outlineOf([shift(d.rim), own], (has) => has(0) || has(1)) : shift(d.rim);
    if (!rim) return null;
    drains.push({ ...d.fact, at, rim });
  }
  const found = yield* gaugeRain({ faces, drains: drains.map((d) => d.rim), indoors, gap: work.gap });
  if (!found) return null;
  // 층은 위에서 가장 넓게 보이는 판의 것
  const wide = new Map<ExpressId, number>();
  for (const p of found.pieces) ((id) => wide.set(id, (wide.get(id) ?? 0) + p.area))(parts.get(found.faces[p.face]!.tag)!.id);
  const [top] = [...wide].sort((a, b) => b[1] - a[1]);
  const catches = yield* catchesOf(found, lid);
  if (!catches) return null;
  const pools: RainRoof['pools'] = [];
  for (const [k, p] of found.ponds.entries()) {
    const rim = p.parts.length ? yield* outlineOf([p.parts.flat()], (has) => has(0)) : [];
    if (!rim) return null;
    pools.push({ rim, feed: found.pieces.reduce((s, x) => s + (x.pond === k ? x.area : 0), 0) });
  }
  return top ? { floor: work.floorOf(top[0]), top: box[5]!, origin: o, found, catches, pools, drains, lid, blocks: blocks.filter((s) => s.length), indoors, parts } : undefined;
}

/** 물이 가는 데마다 모은다 */
function* catchesOf({ pieces, faces }: RainFound, lid: Segs): Paced<RainCatch[] | null> {
  const by = new Map<Sink, { of: RainFound['pieces'] }>();
  for (const p of pieces) (by.get(p.to) ?? by.set(p.to, { of: [] }).get(p.to)!).of.push(p);
  const out: RainCatch[] = [];
  for (const [to, { of }] of by) {
    const rim = yield* outlineOf([of.flatMap((p) => p.segs)], (has) => has(0));
    const under = rim && lid.length ? yield* outlineOf([rim, lid], (has) => has(0) && has(1)) : [];
    if (!rim || !under) return null;
    const area = of.reduce((s, p) => s + p.area, 0);
    // 끝자리의 반올림으로 생긴 조각만 가는 데는 줄로 적지 않는다(드레인은 물이 오지 않아도 적는다)
    if (typeof to !== 'number' && area < 1e-3) continue;
    const each = new Map<number, number>();
    for (const p of of) each.set(p.face, (each.get(p.face) ?? 0) + p.area);
    const gentle = [...each].filter(([, a]) => a > Math.min(0.1, 0.01 * area)).reduce((m, [f]) => Math.min(m, steep(faces[f]!.plane)), Infinity);
    out.push({ to, among: [...new Set(of.flatMap((p) => p.among ?? []))].filter((s) => s !== 'level'), area, via: of.reduce((s, p) => s + (p.pond === undefined ? 0 : p.area), 0), covered: under.length ? areaOf(under) : 0, gentle: Number.isFinite(gentle) ? gentle : 0, rim });
  }
  return out;
}

/** 모아 잰다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function rainsIn(host: CutHost, stopped: () => boolean, counted: Counted, set: RainSet): Promise<RainsFound | null> {
  const { index, tree, builder } = host;
  const decks = await counted.decks(stopped);
  const areas = decks && (await counted.areas(stopped));
  const rooms = areas && (set.rooms ? await counted.rooms(stopped) : undefined);
  if (!areas || rooms === null || stopped()) return null;
  const over = host.over?.names.length ? host.over : undefined;
  const files = [host.client as Pick<CutHost['client'], 'query'>, ...(over?.piercing(index.shift) ?? []).map((f) => f.client as unknown as Pick<CutHost['client'], 'query'>)];
  const facts = await Promise.all(files.map((c) => c.query<DrainFact[]>({ q: 'drains' }).catch(() => null)));
  if (!facts[0] || stopped()) return null;
  const drains = new Map(facts.flatMap((l, f) => (l ?? []).map((x) => ((id) => [id, { ...x, id }] as const)(drawnId(f, x.id)))));
  const scene = over ? over.scene(builder) : builder;
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const trees = [tree, ...(over?.piercing(index.shift) ?? []).map((f) => f.tree)];
  const nameIn = (id: ExpressId): string => ((t) => ((n) => (n >= 0 ? t.label(n) : ''))(t.nodeOf(ownId(id))))(trees[fileOf(id)]!);
  const kindIn = (id: ExpressId) => ((d) => (d === undefined ? undefined : decks.survey.of.get(d)))(decks.owner.get(id));
  const work: Work = { decks: [], stands: [], drains: [], floors: [], open: [], floorOf: floorsBy(host, over), markOf: (id) => kindIn(id)?.mark ?? '', gap: set.gap ?? 0 };
  const gather = function* (): Paced<true> {
    for (const el of planElements(scene.products, scene.meshes, (id) => drains.has(id) || STAND.test(className(id)) || MAYBE.test(className(id)), className)) {
      if (el.empty || !el.bbox) continue;
      yield;
      const fact = drains.get(el.id);
      const shade = shadowOf(el);
      if (fact) {
        const ring = hullOf(shade.flatMap((_, i): P2[] => (i % 2 ? [] : [[shade[i]!, shade[i + 1]!]])), 1e-4);
        const b = el.bbox;
        const [cx, cy] = [(b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2];
        const small = Math.min(b[3]! - b[0]!, b[4]! - b[1]!) < THIN;
        work.drains.push({ fact, box: b, rim: small ? segsOf([cx - THIN / 2, cy - THIN / 2, cx + THIN / 2, cy - THIN / 2, cx + THIN / 2, cy + THIN / 2, cx - THIN / 2, cy + THIN / 2]) : segsOf(ring.flat()) });
        continue;
      }
      const kind = kindIn(el.id);
      if (kind?.role === 'ceiling' || !shade.length) continue;
      const area = areaOf(shade);
      const body: Body = { el, box: el.bbox, shade };
      const [w, d, h] = [0, 1, 2].map((k) => el.bbox![k + 3]! - el.bbox![k]!) as [number, number, number];
      // 덮개로 적은 것은 넓고 눕힌 것만 판이다: 벽의 단열재나 관의 보온이 아니다
      const laid = LAID.test(el.layer) || !!kind || (MAYBE.test(el.layer) && area > (el.layer === 'IfcCovering' ? LEAST : 2) && (h < 0.3 * Math.min(w, d) || (el.layer === 'IfcCovering' && sheet(body))));
      if (laid) work.decks.push(body);
      else if (area > 0.02 && STAND.test(el.layer)) work.stands.push(body);
    }
    return true;
  };
  if (!(await pacer(() => !stopped())(gather()))) return null;
  work.floors = areas.floors.map((f) => ({ z: f.floor.z, outer: f.why ? null : f.lines[0].flatMap((l) => segsOf(l)), bare: f.why === 'none', name: f.floor.name }));
  if (rooms) work.open = rooms.rooms.flatMap((r) => (r.shape?.bbox && namedIn(set.rooms, [r.fact.number, r.fact.name].join(' ')) ? [{ z: r.floor?.z ?? r.shape.bbox[2]!, segs: baseOf(r.shape) }] : []));
  const blind = new Set<string>();
  const used = new Set<number>();
  const roofs: RainRoof[] = [];
  let odd = 0;
  for (const own of groupsOf(work.decks).sort((a, b) => b[0]!.box[5]! - a[0]!.box[5]!)) {
    const got = await pacer(() => !stopped())(kept(roofOf(own, work, blind, used)));
    if (!got) return null;
    if (got.roof) roofs.push(got.roof);
    else if (got.roof === null) odd++;
  }
  const north = northOf(index, { z: 0, shift: index.shift, toMetre: 1 });
  let told = 0;
  const tilts: RainTilt[] = [];
  for (const b of work.decks) {
    const said = decks.pitched.get(b.el.id);
    if (said === undefined) continue;
    told++;
    const got = tiltOf(b, said);
    if (got) tilts.push({ ...got, id: b.el.id, mark: work.markOf(b.el.id), name: nameIn(b.el.id), floor: work.floorOf(b.el.id), roof: -1 });
  }
  const height = (r: RainRoof): number => r.floor?.z ?? Infinity;
  const size = (r: RainRoof): number => r.found.pieces.reduce((s, p) => s + p.area, 0);
  roofs.sort((a, b) => height(a) - height(b) || (Math.abs(a.top - b.top) > THIN ? a.top - b.top : size(b) - size(a)));
  for (const t of tilts) t.roof = roofs.findIndex((r) => [...r.parts.values()].some((p) => p.id === t.id));
  tilts.sort((a, b) => (a.roof < 0 ? 1 : 0) - (b.roof < 0 ? 1 : 0) || a.roof - b.roof || b.off - a.off);
  return { set, roofs, told, tilts, stray: work.drains.length - used.size, odd, blind: [...blind], north: north ?? [0, 1], sure: !!north, mute: [...new Set([...decks.mute, ...areas.mute, ...(over ? over.names.filter((_, i) => !facts[i + 1]) : [])])] };
}
/** pacer는 그만둔 것을 null로 준다: 셈하지 못한 null과 가른다 */
function* kept(run: Paced<RainRoof | null | undefined>): Paced<{ roof: RainRoof | null | undefined }> {
  return { roof: yield* run };
}
