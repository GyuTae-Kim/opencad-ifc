/**
 * 층마다의 바닥 넓이를 모은다(91차, 순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일의 벽 · 바닥판 · 방을 층마다 묶어 잰다. 앱은 넓이의 표를 고를 때만 받는다. 재는 선은 areagauge.ts, 표와 그림은 areasheet.ts.
 *
 * - 층의 것: 그 층에 든 것 가운데 절단 높이(바닥 + 1.2 m)에 걸친 것. 다른 층에 든 벽도 이 층의 바닥(0.3 m 위까지)부터 2 m 위까지 걸쳐 있으면 넣는다(여러 층을 지나는 벽). 반 층 어긋난 옆 층의 벽은 그래서 들지 않는다
 * - 뚫린 데: 안쪽 면 안에서 이 층의 바닥판도 벽도 없는 데(계단 · 샤프트 · 두 층 높이의 방). 바닥판은 윗면이 층의 바닥에서 0.9 m 아래 ~ 0.6 m 위에 있는 것이다. 0.1 m²가 안 되거나 폭이 5 cm가 안 되는 틈은 빼지 않는다(배관이 지나는 구멍, 벽과 바닥판의 틈).
 *   바닥판이 안쪽의 1할도 덮지 않으면 바닥판을 그리지 않은 층이라 뚫린 데를 말하지 않는다(null)
 * - 안마당: 벽으로 둘린 방 가운데 그 위에 바닥판 · 지붕 · 유리 천장이 1할도 없는 데. 모든 방이 그러면 지붕을 그리지 않은 것으로 보고 방으로 센다
 * - 벽이 둘러싸지 않은 데는 넓이에 넣지 않고 따로 준다: 외곽선 밖의 이 층 바닥판(발코니 · 테라스 · 바깥 계단참)과, 바로 위층의 외곽선 밑인데 이 층의 벽 밖인 데(필로티)
 * - 결정(2026-12-26): 위에서 본 건물의 넓이는 바닥이 건물의 기준 높이(0)보다 0.5 m 넘게 낮은 층을 지하로 보고 뺀다. 뺀 층의 이름을 적는다
 * - 일의 양: 층마다 그 층의 벽과 바닥판의 변의 수, 안마당을 볼 때 그 위의 바닥판의 삼각형의 수
 */
import type { ExpressId, FloorSaid, RoomList } from '../contracts';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { cutEdges, fileOf, joinSegments, joinTol, planElements, straddles, type CutElement, type Paced } from './plancut';
import { cutRegions } from './beyond';
import { measureOf, NONE, outlineFloor, patchesOf, type AreaWhy, type Body, type FloorOutline, type Patch } from './areagauge';
import { areaOf, Cover, lengthOf, loopsIn, outlineOf, segsOf, type Loops, type Segs } from './planarea';
import type { RoomIn } from './roomgauge';
import { roomsIn } from './roomjobs';
import { PLAN_CUT_HEIGHT } from './section';

/** 한 층을 잰 것(m² · m, 장면 좌표) */
export interface AreaFloor extends Omit<FloorOutline, 'lines'> {
  floor: JoineryFloor;
  /** 바깥 면 · 중심선 · 안쪽 면의 고리들과 넓이와 둘레. 재지 못했으면 빈 줄과 null */
  lines: readonly [Loops, Loops, Loops];
  sizes: readonly { area: number; around: number }[] | null;
  /** 벽과 기둥이 바깥 면 안에서 차지한 넓이(문과 창의 자리까지) */
  walls: number;
  /** 뚫린 데들과, 작아서 빼지 않은 구멍의 수. 바닥판을 그리지 않은 층이면 null */
  voids: readonly Patch[] | null;
  small: number;
  /** 벽 밖의 바닥판, 위층 밑의 벽 밖 */
  outside: readonly Patch[];
  under: readonly Patch[];
  /** 든 방들과, 외곽선 밖에 있는 방의 수 */
  rooms: readonly { room: RoomIn; area: number }[];
  bare: number;
  astray: number;
  said?: FloorSaid;
  /** 그림에 그릴 잘린 벽과 기둥의 면들 */
  cut: readonly number[][][];
}
export interface AreasFound {
  floors: readonly AreaFloor[];
  area: RoomList['areaUnit'];
  /** 위에서 본 건물의 넓이: 외곽선들을 겹친 것, 지붕과 바닥판까지. 빼거나 재지 못한 층의 이름들 */
  top: { bare: number; eaves: number; sunk: string[]; missing: string[] } | null;
  /** 바닥판을 묻지 못했는지, 해석이 멈춘 겹친 파일들 */
  deckless: boolean;
  mute: readonly string[];
}

const SOLID = /^Ifc(Wall|Column|CurtainWall|Plate|Member|Door|Window)/;
/** 안마당인지 볼 때 위를 덮는 것 */
const LID = /^Ifc(Plate|Window|BuildingElementProxy)/;
/** 빼는 구멍의 가장 작은 넓이(m²)와 폭(m) */
const LEAST = 0.1;
const SLIM = 0.05;

/** 위에서 본 그림자의 둘레: 서지 않은 삼각형들의 변에서 맞닿은 것을 지운 것 */
export function shadowOf(el: CutElement): Segs {
  const { P, T } = soup(el);
  const at = new Map<string, number>();
  const spots: number[] = [];
  const node = (i: number): number => {
    const key = `${Math.round(P[i]! * 1e4)},${Math.round(P[i + 1]! * 1e4)}`;
    let n = at.get(key);
    if (n === undefined) (at.set(key, (n = spots.length / 2)), spots.push(P[i]!, P[i + 1]!));
    return n;
  };
  const edges = new Map<string, { a: number; b: number; n: number }>();
  for (let t = 0; t + 2 < T.length; t += 3) {
    const [a, b, c] = [node(T[t]!), node(T[t + 1]!), node(T[t + 2]!)];
    const twice = (spots[b * 2]! - spots[a * 2]!) * (spots[c * 2 + 1]! - spots[a * 2 + 1]!) - (spots[b * 2 + 1]! - spots[a * 2 + 1]!) * (spots[c * 2]! - spots[a * 2]!);
    if (Math.abs(twice) < 1e-9 || a === b || b === c || c === a) continue;
    for (const [p, q] of twice > 0 ? [[a, b], [b, c], [c, a]] : [[b, a], [c, b], [a, c]]) {
      const [lo, hi] = p! < q! ? [p!, q!] : [q!, p!];
      const e = edges.get(`${lo},${hi}`) ?? { a: lo, b: hi, n: 0 };
      e.n += p === lo ? 1 : -1;
      edges.set(`${lo},${hi}`, e);
    }
  }
  const out: Segs = [];
  for (const { a, b, n } of edges.values()) for (let i = Math.abs(n); i > 0; i--) ((p, q) => out.push(spots[p * 2]!, spots[p * 2 + 1]!, spots[q * 2]!, spots[q * 2 + 1]!))(n > 0 ? a : b, n > 0 ? b : a);
  return out;
}
/** 요소를 높이 z에서 자른 면들 */
function bodyAt(el: CutElement, z: number): Body {
  const out: Body = { id: el.id, layer: el.layer, regions: [], lines: [] };
  for (const m of el.meshes) {
    const seg: number[] = [];
    cutEdges(m, { z, shift: [0, 0, 0], toMetre: 1 }, seg);
    if (!seg.length) continue;
    const got = cutRegions(m, seg, undefined);
    if (got.length) out.regions.push(...got);
    else out.lines!.push(...joinSegments(seg, joinTol(seg)).map((l) => (l.closed ? [...l.points, l.points[0]!, l.points[1]!] : l.points)));
  }
  return out;
}
const segsAll = (loops: Loops): Segs => loops.reduce<Segs>((l, p) => segsOf(p, l), []);

/** 층마다 재는 셈. decks는 바닥판과 지붕(role)의 형상 */
function* gaugeFloors(floors: readonly { floor: JoineryFloor; solids: CutElement[]; rooms: { room: RoomIn; area: number; shape: CutElement }[]; bare: number; said?: FloorSaid | undefined }[], decks: readonly { el: CutElement; role: string; floor: JoineryFloor | null }[] | null, lids: readonly CutElement[]): Paced<AreaFloor[]> {
  const shades = new Map<CutElement, Segs>();
  const shade = (el: CutElement): Segs => shades.get(el) ?? (shades.set(el, shadowOf(el)), shades.get(el)!);
  const near = (a: string | undefined, b: string | undefined): boolean => a === undefined || b === undefined || a === b;
  const out: (AreaFloor & { segs: Segs; slabs: Segs })[] = [];
  for (const { floor, solids, rooms, bare, said } of floors) {
    yield;
    const { z, house } = floor;
    const bodies = solids.map((el) => bodyAt(el, z + PLAN_CUT_HEIGHT));
    const above = [...(decks ?? []).map((d) => d.el), ...lids].filter((el) => el.bbox![2]! > z + 1.9);
    let cover: Segs | undefined;
    const roofed = function* (own: Segs, size: number): Paced<boolean> {
      const met = yield* outlineOf([own, (cover ??= above.flatMap(shade))], (has) => has(0) && has(1));
      return !met || areaOf(met) >= 0.1 * size;
    };
    const { solids: walls, ...o } = yield* outlineFloor(bodies, roofed);
    const fine = !o.why;
    const [outer, , inner] = o.lines.map(segsAll) as [Segs, Segs, Segs];
    const slabs = (decks ?? []).filter((d) => d.role === 'floor' && near(d.floor?.house, house) && d.el.bbox![5]! > z - 0.9 && d.el.bbox![5]! < z + 0.6).flatMap((d) => shade(d.el));
    const patches = function* (groups: Segs[], inside: (has: (g: number) => boolean) => boolean): Paced<{ list: Patch[]; small: number }> {
      const got = yield* outlineOf(groups, inside);
      const all = got ? patchesOf(loopsIn(got)) : [];
      const wide = all.filter((p) => (2 * p.area) / lengthOf(segsAll(p.loops)) >= SLIM);
      const list = wide.filter((p) => p.area >= LEAST);
      return { list, small: wide.length - list.length };
    };
    let voids: { list: Patch[]; small: number } | null = null;
    if (fine && slabs.length) {
      const laid = yield* outlineOf([inner, slabs], (has) => has(0) && has(1));
      if (laid && areaOf(laid) >= 0.1 * areaOf(inner)) voids = yield* patches([inner, slabs, walls], (has) => has(0) && !has(1) && !has(2));
    }
    const filled = fine ? yield* outlineOf([outer, walls], (has) => has(0) && has(1)) : null;
    const within = new Cover(outer);
    const astray = fine
      ? rooms.filter(({ shape }) => {
          const { P, T } = soup(shape);
          let [all, on] = [0, 0];
          for (let t = 0; t + 2 < T.length; t += 3) {
            const [a, b, c] = [T[t]!, T[t + 1]!, T[t + 2]!];
            const size = Math.abs((P[b]! - P[a]!) * (P[c + 1]! - P[a + 1]!) - (P[b + 1]! - P[a + 1]!) * (P[c]! - P[a]!));
            all += size;
            if (size && within.has((P[a]! + P[b]! + P[c]!) / 3, (P[a + 1]! + P[b + 1]! + P[c + 1]!) / 3)) on += size;
          }
          return on < all / 2;
        }).length
      : 0;
    out.push({
      ...o,
      floor,
      lines: fine ? o.lines : NONE,
      sizes: fine ? o.lines.map(measureOf) : null,
      walls: filled ? areaOf(filled) : 0,
      voids: voids?.list ?? null,
      small: voids?.small ?? 0,
      outside: fine || o.why === 'none' ? (yield* patches([outer, slabs], (has) => !has(0) && has(1))).list : [],
      under: [],
      rooms: rooms.map(({ room, area }) => ({ room, area })),
      bare,
      astray,
      ...(said ? { said } : {}),
      cut: bodies.filter((b) => /^Ifc(Wall|Column|CurtainWall|Plate|Member)/.test(b.layer)).flatMap((b) => b.regions),
      segs: outer,
      slabs,
    });
  }
  // 바로 위층의 외곽선 밑
  for (const f of out) {
    if (f.why && f.why !== 'none') continue;
    const next = out.filter((o) => near(o.floor.house, f.floor.house) && o.floor.z > f.floor.z + 1).sort((a, b) => a.floor.z - b.floor.z)[0];
    if (!next?.sizes) continue;
    const got = yield* outlineOf([f.segs, next.segs], (has) => !has(0) && has(1));
    const all = got ? patchesOf(loopsIn(got)) : [];
    f.under = all.filter((p) => p.area >= LEAST && (2 * p.area) / lengthOf(segsAll(p.loops)) >= SLIM);
  }
  return out.map(({ segs: _, slabs: __, ...f }) => f);
}

/** 처음 연 파일과 보이는 겹친 파일의 층마다의 넓이. 표들처럼 숨기기 · 격리와 상관없다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function areasIn(host: CutHost, stopped: () => boolean, counted: Counted): Promise<AreasFound | null> {
  const { builder, tree, index } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const found = await roomsIn(host, stopped, (_, s) => counted.joinery(s));
  if (!found || stopped()) return null;
  const laid = await counted.decks(stopped);
  if (stopped()) return null;
  const floorOf = floorsBy(host, over);
  const scene = over ? over.scene(builder) : builder;
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const wanted = new Set(found.rooms.map((r) => r.id));
  const deckOf = (id: ExpressId): ExpressId | undefined => laid?.owner.get(id);
  const all = planElements(scene.products, scene.meshes, (id) => wanted.has(id) || deckOf(id) !== undefined || ((c) => SOLID.test(c) || LID.test(c))(className(id)), className).filter((e) => e.bbox);
  const shapes = new Map(all.map((e) => [e.id, e]));
  const decks = laid && all.flatMap((el) => ((id) => ((kind) => (kind ? [{ el, role: kind.role as string, floor: floorOf(id ?? el.id) }] : []))(id === undefined ? undefined : laid.survey.of.get(id)))(deckOf(el.id)));
  const solids = all.filter((e) => SOLID.test(e.layer) && !wanted.has(e.id)).map((el) => ({ el, floor: floorOf(el.id) }));
  // 벽이나 바닥판이나 방이 든 층들
  const floors = new Map<string, JoineryFloor>();
  for (const f of [...solids.map((s) => s.floor), ...(decks ?? []).filter((d) => d.role === 'floor').map((d) => d.floor), ...found.rooms.map((r) => r.floor)]) if (f && Number.isFinite(f.z) && !floors.has(f.key)) floors.set(f.key, f);
  const said = new Map(found.levels.map(({ id, said }) => [fileOf(id) ? '' : String(id), said]));
  const order = [...floors.values()].sort((a, b) => (a.house ?? '').localeCompare(b.house ?? '') || a.z - b.z);
  const list = order.map((floor) => {
    const own = found.rooms.filter((r) => r.floor?.key === floor.key);
    return {
      floor,
      solids: solids.filter(({ el, floor: f }) => (f?.key === floor.key || ((!f || (f.house ?? '') === (floor.house ?? '')) && el.bbox![2]! <= floor.z + 0.3 && el.bbox![5]! >= floor.z + 2)) && straddles(el.bbox, floor.z + PLAN_CUT_HEIGHT, 2)).map((s) => s.el),
      rooms: own.flatMap((room) => ((g, shape) => (g && shape ? [{ room, area: g.floor, shape }] : []))(found.gauges.get(room.id), shapes.get(room.id))),
      bare: own.filter((r) => !found.gauges.get(r.id)).length,
      said: said.get(floor.key),
    };
  });
  const lids = all.filter((e) => LID.test(e.layer) && !wanted.has(e.id) && deckOf(e.id) === undefined);
  const run = pacer(() => !stopped());
  const got = await run(gaugeFloors(list, decks, lids));
  if (!got) return null;
  // 층의 것이 아무것도 없는 층은 적지 않는다
  const kept = got.filter((f) => f.sizes || f.why !== 'none' || f.outside.length || f.under.length || f.rooms.length);
  const ground = -0.5 - (index.shift[2] ?? 0);
  const [up, sunk] = [true, false].map((want) => kept.filter((f) => f.floor.z >= ground === want)) as [AreaFloor[], AreaFloor[]];
  const top = await run(topOf(up, (decks ?? []).filter((d) => d.role !== 'ceiling' && d.el.bbox![5]! >= ground)));
  if (stopped()) return null;
  return { floors: kept, area: found.area, top: top && { ...top, sunk: sunk.map((f) => f.floor.name), missing: up.filter((f) => f.why && f.why !== 'none').map((f) => f.floor.name) }, deckless: !laid, mute: found.mute };
}
function* topOf(floors: readonly AreaFloor[], decks: readonly { el: CutElement }[]): Paced<{ bare: number; eaves: number } | null> {
  const lines = floors.flatMap((f) => segsAll(f.lines[0]));
  if (!lines.length) return null;
  const roofs = decks.flatMap((d) => shadowOf(d.el));
  const bare = yield* outlineOf([lines], (has) => has(0));
  const eaves = yield* outlineOf([lines, roofs], (has) => has(0) || has(1));
  return bare && eaves && { bare: areaOf(bare), eaves: areaOf(eaves) };
}
export type { AreaWhy };
