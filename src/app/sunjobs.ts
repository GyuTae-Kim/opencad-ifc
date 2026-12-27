/**
 * 해와 그늘(112차)에 쓸 창과 방과 해를 막는 것들을 모으고, 넣은 날과 시각으로 창과 방마다 해가 드는 때와 땅의 그늘을 낸다(순수 — DOM 없음). 해의 자리는 sunpath.ts, 재는 것은 sungauge.ts, 넣은 값은 sunbook.ts, 표와 그림은 sunsheet.ts.
 *
 * - 막는 것: 모든 파일의 모든 형상. 방 · 개구부처럼 재질이 없는 것과, 창과 유리벽의 유리는 해가 지난다. 숨기거나 격리한 것과 상관없다. 유리 난간처럼 재료가 유리인 다른 것은 막는 것으로 본다: 드는 시간을 길게 말하지 않는다
 * - 밖을 보는 쪽: 한쪽에만 방이 있으면 다른 쪽이다. 두 쪽에 방이 있으면(방으로 그린 발코니 너머) 고를 때만 세고, 하늘이 더 보이는 쪽이 밖이다. 어느 쪽에서도 하늘이 보이지 않으면 밖으로 난 창이 아니다. 위로 기운 창은 위쪽이 밖이다
 * - 유리벽은 유리 판에 고르게 둔 점을 방마다 모아 창 하나로 센다(113차 — sunglass.ts)
 * - 벽에 구멍을 뚫지 않고 창을 묻어 그린 파일에서는 제 벽이 늘 해를 막는다. 유리가 입체의 속이면 0시간이라고 하지 않고 모른다고 한다
 * - 방에 드는 때는 그 방의 창마다의 때를 합친 것이다. 두 창에 함께 드는 때는 한 번이다. 모르는 창이 있으면 방의 시간은 「적어도」다
 * - 땅의 높이: 넣은 것, 없으면 높이가 0에서 1.5 m 안인 층 가운데 0에 가장 가까운 것, 그런 층이 없으면(해발로 그린 파일) 밖으로 난 창이 있는 가장 낮은 층의 바닥. 무엇으로 보았는지 종이에 적는다
 * - 땅의 그늘에서는 창과 유리벽도 막는 것으로 본다(건물의 그늘). 방 안의 가구와 기기는 뺀다
 * - 일의 양: 창마다 하늘을 보는 선 60개, 그리고 sungauge.ts의 셈
 */
import type { ExpressId, SitePlace } from '../contracts';
import { shadowOf } from './areajobs';
import { RoomFinder } from './assetjobs';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import { soup } from './ductgauge';
import { pacer } from './dxf';
import { Print } from './firegauge';
import type { JoineryFloor } from './joinery';
import { outlineOf, type Segs } from './planarea';
import type { Day } from './plandays';
import { fileOf, ownId, planElements, type CutElement, type CutMesh, type Paced } from './plancut';
import type { Box } from './shelf';
import { northOf } from './sheetdlg';
import { dayOfSet, type Neighbor, short, type SunSet } from './sunbook';
import { groundShade, hoursOf, lit, type Pane, pointsOn, Shade, type Spans, spansOf, timesIn, unionOf, type V3 } from './sungauge';
import { glazed, spotsOn } from './sunglass';
import { anglesOf, daylight, type Spot, sunWay } from './sunpath';
import type { TreeModel } from './tree';
import { baseOf } from './walkjobs';

type P2 = [number, number];
export interface SunRoom {
  id: ExpressId;
  number: string;
  name: string;
  floor: JoineryFloor | null;
}
/** 창 하나. room은 안쪽의 방(site.rooms의 차례, 없으면 -1) */
export interface SunWindow {
  id: ExpressId;
  mark: string;
  name: string;
  door: boolean;
  /** 유리벽의 유리(방마다 하나 — 113차) */
  glass?: true;
  plates?: ExpressId[];
  floor: JoineryFloor | null;
  room: number;
  /** 두 쪽이 모두 방인지 */
  inner: boolean;
  w: number;
  h: number;
  pane: Pane;
  /** 유리가 입체의 속에 있어 알 수 없다 */
  buried: boolean;
}
export interface SunSite {
  windows: SunWindow[];
  rooms: SunRoom[];
  shade: Shade;
  /** 땅에 그늘을 지우는 것들의 삼각형 */
  bodies: Float64Array[];
  /** 위에서 본 모든 파일의 건물의 둘레(장면 m)와 그 상자와 가장 높은 데, 처음 연 파일의 상자(옆 건물을 놓는 자리는 여기서 잰다) */
  foot: Segs;
  whole: Box;
  top: number;
  box: Box;
  /** 하늘이 보이지 않는 창, 형상이 없는 창의 수 */
  dark: number;
  bare: number;
  /** 창으로 센 유리벽과, 유리 판을 찾지 못해 세지 못한 유리벽과, 비치는 판이 없어 모든 판을 유리로 본 유리벽의 수 */
  glazed: number;
  curtains: number;
  guessed: number;
  places: SitePlace[];
  /** 북쪽(도면의 방향)과 어디서 알았는지 */
  north: { way: P2; by: 'map' | 'file' } | null;
  floors: readonly JoineryFloor[];
  shift: number;
  houses: string[];
  mute: readonly string[];
}
/** 방 안에 있어도 그늘에 넣는 것 */
const HULL = /^Ifc(Wall|Slab|Roof|Column|Beam|Stair|Ramp|Railing|CurtainWall|Member|Plate|Footing|Pile|Door|Window|Covering|BuildingElement|Building|Shading|Chimney)/;
/** 하늘을 보는 선들: 보는 쪽에서 좌우 75°까지, 높이 5° ~ 85° */
const looks = (sides: readonly number[], highs: readonly number[]): (readonly [number, number])[] => sides.flatMap((a) => highs.map((h) => [(a * Math.PI) / 180, (h * Math.PI) / 180] as const));
const LOOKS = looks([-75, -45, -15, 15, 45, 75], [5, 15, 30, 50, 85]);
/** 거기서 하늘이 보이지 않으면 더 촘촘히: 바로 앞에 높은 옆 건물이 선 창도 밖으로 난 창이다 */
const CLOSE = looks(Array.from({ length: 18 }, (_, i) => i * 10 - 85), [2, 5, 10, 20, 35, 50, 65, 80, 88]);

/** 삼각형들(아홉 수씩, 장면 m) */
const trianglesIn = (e: CutElement): Float64Array => (({ P, T }) => Float64Array.from({ length: T.length * 3 }, (_, i) => P[T[Math.floor(i / 3)]! + (i % 3)]!))(soup(e));

/** 모은다. 그만두었거나 해석이 멈췄으면 null */
export async function sunSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<SunSite | null> {
  const { client, tree, builder, index } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const places = await client.query<SitePlace[]>({ q: 'places' }).catch(() => null);
  const joinery = places && !stopped() ? await counted.joinery(stopped) : null;
  const found = joinery && (await counted.rooms(stopped));
  if (!found || stopped()) return null;
  const classIn = (t: TreeModel, id: ExpressId): string => ((n) => (n >= 0 ? t.className(n) : ''))(t.nodeOf(id));
  const classOf = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : classIn(tree, id));
  const trees = [tree, ...(over?.piercing(index.shift) ?? []).map((f) => f.tree as TreeModel)];
  /** 판이 든 유리벽(없으면 null). 유리벽은 저 자신 */
  const clad = (id: ExpressId): ExpressId | null => {
    const t = trees[fileOf(id)];
    for (let n = t?.nodeOf(ownId(id)) ?? -1; n >= 0; n = t!.t.parent[n]!) if (t!.className(n) === 'IfcCurtainWall') return id - ownId(id) + t!.t.ids[n]!;
    return null;
  };
  const rooms = found.rooms.map((r) => ({ r, segs: r.shape?.bbox ? baseOf(r.shape) : [] }));
  const prints = rooms.map(({ r, segs }) => ({ print: segs.length ? new Print(segs) : null, lo: r.shape?.bbox?.[2] ?? NaN, hi: r.shape?.bbox?.[5] ?? NaN }));
  const scene = over ? over.scene(builder) : builder;
  const all = planElements(scene.products, scene.meshes, () => true, classOf).filter((e) => !e.empty && e.bbox);
  const finder = new RoomFinder(prints, all.filter((e) => /^Ifc(Slab|Roof)/.test(e.layer)), all.filter((e) => /^Ifc(Wall|CurtainWall)/.test(e.layer)));

  // 막는 것들. 문은 저 자신을 뺄 수 있게 문의 번호로 묶는다
  const number = new Map<ExpressId, number>();
  const nth = (id: ExpressId): number => ((own) => number.get(own) ?? number.set(own, number.size).get(own)!)(joinery!.owner.get(id) ?? id);
  const windows = new Set([...joinery!.survey.of].flatMap(([id, { kind }]) => (kind.door ? [] : [id])));
  // 유리벽마다의 판의 그물들. 비치는 그물이 있으면 비치지 않는 그물은 막힌 판이나 틀이다
  const curtains = new Map<ExpressId, CutElement[]>();
  for (const e of all) {
    const wall = e.layer === 'IfcCurtainWall' ? e.id : e.layer === 'IfcPlate' ? clad(e.id) : null;
    if (wall !== null) (curtains.get(wall) ?? curtains.set(wall, []).get(wall)!).push(e);
  }
  const clear = (m: CutMesh): boolean => ((m as { color?: readonly number[] }).color?.[3] ?? 1) < 0.95;
  const panes = new Map<ExpressId, CutElement[]>();
  const solid = new Map<ExpressId, CutElement>();
  let guessed = 0;
  for (const [wall, list] of curtains) {
    const some = list.some((e) => e.meshes.some(clear));
    if (!some) guessed++;
    panes.set(wall, list.flatMap((e) => ((meshes) => (meshes.length ? [{ ...e, meshes }] : []))(some ? e.meshes.filter(clear) : e.meshes)));
    for (const e of list) solid.set(e.id, { ...e, meshes: some ? e.meshes.filter((m) => !clear(m)) : [] });
  }
  const [tris, owns]: [number[][], [from: number, own: number][]] = [[], []];
  const bodies: Float64Array[] = [];
  const flat: Segs = [];
  const [box, whole] = [0, 1].map((): [number, number, number, number] => [Infinity, Infinity, -Infinity, -Infinity]) as [[number, number, number, number], [number, number, number, number]];
  let [top, count] = [-Infinity, 0];
  for (const e of all) {
    const glass = e.layer.startsWith('IfcWindow') || windows.has(joinery!.owner.get(e.id) ?? e.id);
    const own = trianglesIn(e);
    const block = glass ? null : solid.has(e.id) ? trianglesIn(solid.get(e.id)!) : own;
    if (block?.length) (owns.push([count, nth(e.id)]), tris.push(block as unknown as number[]), (count += block.length / 9));
    // 대지의 땅은 그늘이 지는 데이지 지우는 것이 아니다
    if (e.layer === 'IfcSite' || (!HULL.test(e.layer) && ['in', 'above'].includes(finder.of(e.bbox!).by))) continue;
    bodies.push(own);
    for (const v of shadowOf(e)) flat.push(v);
    for (const b of fileOf(e.id) ? [whole] : [whole, box]) for (const k of [0, 1] as const) (b[k] = Math.min(b[k], e.bbox![k]!)), (b[k + 2] = Math.max(b[k + 2]!, e.bbox![k + 3]!));
    top = Math.max(top, e.bbox![5]!);
  }
  const P = new Float64Array(count * 9);
  const own = new Uint32Array(count);
  owns.forEach(([from, id], i) => (P.set(tris[i]!, from * 9), own.fill(id, from, from + tris[i]!.length / 9)));
  const flanksAt = (at: V3, n: readonly number[], high: number): [back: number, front: number] => ((l) => finder.flanks([at[0], at[1]], [n[0]! / l, n[1]! / l], [at[2] - high / 2, at[2] + high / 2]))(Math.hypot(n[0]!, n[1]!));
  const live = pacer(() => !stopped());
  const shade = await live(Shade.grow(P, own));
  const foot = shade && (await live(outlineOf([flat], (has) => has(0))));
  if (!shade || stopped()) return null;

  let [dark, bare] = [0, 0];
  const list: SunWindow[] = [];
  /** 밖을 보는 쪽과 안쪽의 방. 하늘이 보이지 않으면 null. Y는 유리에 수직인 방향, pair는 그 뒤와 앞의 방 */
  const outward = (mid: V3, Y: readonly number[], self: number, buried: boolean, pair: () => readonly [back: number, front: number]): { room: number; out: V3; inner: boolean; open: readonly [number, number] } | null => {
    const flip = (k: 0 | 1): V3 => Y.map((v) => (k ? v : -v)) as unknown as V3;
    const long = Math.hypot(Y[0]!, Y[1]!);
    const sky = (out: V3, list = LOOKS): number => list.filter(([a, up]) => {
      const [c, e] = [Math.cos(a), Math.sin(a)];
      const [x, y] = [(out[0] * c - out[1] * e) / long, (out[0] * e + out[1] * c) / long];
      return !shade.hit(mid, [x * Math.cos(up), y * Math.cos(up), Math.sin(up)], self);
    }).length;
    if (Math.abs(Y[2]!) > 0.3) {
      // 기운 창과 천창: 위쪽이 밖이고, 방은 그 밑이다
      const out = flip(Y[2]! > 0 ? 1 : 0);
      const at = [0, 1, 2].map((k) => mid[k]! - out[k]! * 0.4) as [number, number, number];
      const room = finder.of([...at, ...at]).rooms[0] ?? -1;
      return !buried && shade.hit(mid, [out[0] * 0.05, out[1] * 0.05, 1], self) && (long < 1e-6 || !sky(out)) ? null : { room, out, inner: false, open: [0, 0] };
    }
    const [back, front] = pair();
    let open = [sky(flip(0)), sky(flip(1))] as const;
    // 방을 그리지 않은 파일에서도 바로 앞에 옆 건물이 선 창을 잃지 않게
    if (back < 0 && front < 0 && !open[0] && !open[1]) open = [sky(flip(0), CLOSE), sky(flip(1), CLOSE)];
    const k = back >= 0 === front >= 0 ? (open[1] >= open[0] ? 1 : 0) : back >= 0 ? 1 : 0;
    if (!buried && !open[k] && !(back >= 0 !== front >= 0 && sky(flip(k), CLOSE))) return null;
    return { room: k ? back : front, out: flip(k), inner: back >= 0 && front >= 0 && back !== front, open };
  };
  for (const [id, { kind, one }] of joinery!.survey.of) {
    const [X, Y, Z] = one.frame as [number[], number[], number[]];
    const { sized, box: b } = one;
    const [w, h] = [sized[2] - sized[0], sized[3] - sized[1]];
    if (!b || !(w > 0) || !(h > 0)) {
      if (!kind.door) bare++;
      continue;
    }
    const [s, t, d] = [(sized[0] + sized[2]) / 2, (sized[1] + sized[3]) / 2, (b[4] + b[5]) / 2];
    const mid = [0, 1, 2].map((k) => X[k]! * s + Y[k]! * d + Z[k]! * t) as unknown as V3;
    const self = number.get(id) ?? -1;
    // 유리가 입체의 속이면 두 쪽 모두 같은 입체에서 나가는 면을 먼저 만난다
    const [fore, aft] = [1, -1].map((k) => shade.first(mid, Y.map((v) => v * k) as unknown as V3, self));
    const buried = !!(fore?.out && aft?.out && fore.own === aft.own);
    const faced = outward(mid, Y, self, buried, () => flanksAt(mid, Y, h));
    if (!faced) {
      dark++;
      continue;
    }
    const { room, out, inner, open } = faced;
    // 방을 그리지 않은 파일의 안쪽 문은 어느 쪽이 밖인지 모른다
    if (kind.door && (inner || (room < 0 && open[0] && open[1]))) continue;
    const pane: Pane = { out, points: pointsOn(mid, X as unknown as V3, Z as unknown as V3, w, h), self };
    const said = one.said;
    list.push({ id, mark: kind.mark, name: tree && !fileOf(id) ? tree.label(tree.nodeOf(id)) : said.type, door: kind.door, floor: one.floor, room, inner, w, h, pane, buried });
  }
  let [glazing, unglazed] = [0, 0];
  const floorOf = floorsBy(host, over);
  for (const [wall, plates] of panes) {
    const parts = glazed(plates.flatMap((e) => spotsOn(soup(e), e.id)), (at, n) => (Math.abs(n[2]) > 0.3 ? [finder.of([at[0], at[1], at[2] - 0.4, at[0], at[1], at[2] - 0.4]).rooms[0] ?? -1, -1] : flanksAt(at, n, 0.04)));
    parts.length ? glazing++ : unglazed++;
    for (const g of parts) {
      const mid = g.points[0]!;
      const faced = outward(mid, g.axes[1], -1, false, () => [g.back, g.front]);
      if (!faced) {
        dark++;
        continue;
      }
      const t = trees[fileOf(wall)];
      list.push({ id: wall, mark: '', name: t ? t.label(t.nodeOf(ownId(wall))) : '', door: false, glass: true, plates: g.plates, floor: found.rooms[faced.room]?.floor ?? floorOf(wall), room: faced.room, inner: faced.inner, w: g.w, h: g.h, pane: { out: faced.out, points: g.points, self: -1 }, buried: false });
    }
    if (stopped()) return null;
  }
  const way = northOf(index, { z: 0, shift: index.shift, toMetre: 1 });
  const floors = [...new Map([...list.map((x) => x.floor), ...found.rooms.map((r) => r.floor)].flatMap((f) => (f ? [[f.key, f] as const] : []))).values()].sort((a, b) => a.z - b.z);
  return {
    windows: list, rooms: found.rooms.map((r) => ({ id: r.id, number: r.fact.number, name: r.fact.name, floor: r.floor })), shade, bodies, foot: foot ?? [], whole, box, top, dark, bare, glazed: glazing, curtains: unglazed, guessed, places: places!,
    north: way ? { way: [way[0], way[1]], by: index.map ? 'map' : 'file' } : null, floors, shift: index.shift[2] ?? 0, houses: [...new Set(list.flatMap((x) => x.floor?.house ?? []))], mute: [...new Set([...joinery!.mute, ...found.mute])],
  };
}

/** 없으면 셈할 수 없는 것 */
export type Lack = 'place' | 'zone' | 'north';
export interface SunSpans {
  spans: Spans;
  all: number;
  run: number;
  /** 넣은 시간보다 모자란지 */
  lacks: boolean;
}
export interface SunRow extends SunSpans {
  of: SunWindow;
}
export interface SunRoomRow extends SunSpans {
  room: number;
  /** rows의 차례 */
  rows: number[];
  /** 모르는 창이 있어 적어도 그만큼인지 */
  least: boolean;
}
export interface SunFound {
  site: SunSite;
  set: SunSet;
  lack: Lack[];
  /** 셈한 것. 모자란 값이 있으면 없다 */
  sun?: SunAnswer;
}
/** 그 시각의 해와 땅의 그늘. cut이면 REACH배보다 먼 데를 잘랐다 */
export interface Shown {
  hour: number;
  high: number;
  way: number;
  segs: Segs | null;
  cut: boolean;
}
export interface SunAnswer {
  spot: Spot;
  /** 위도와 경도를 어디서 알았는지 */
  by: 'file' | 'own';
  north: P2;
  day: Day;
  light: [number, number] | null;
  /** 본 때. 해가 뜨지 않는 날이면 null */
  look: [number, number] | null;
  ground: number;
  rows: SunRow[];
  rooms: SunRoomRow[];
  /** 옆 건물의 자리 */
  boxes: Box[];
  /** 시각마다의 해와 땅의 그늘. segs가 null이면 둘레를 잇지 못했거나 해가 낮아 그리지 않았다 */
  hours: Shown[];
  now: Shown;
}
/** 이보다 낮은 해의 그늘은 그리지 않는다(도): 끝없이 길다 */
export const LOW = 3;
/** 그늘을 그리는 데: 건물에서 가장 높은 데의 이만큼까지 */
export const REACH = 4;
/** 그늘을 그릴 테두리 */
export function frameOf(site: SunSite, ground: number, boxes: readonly Box[], highs: readonly number[]): Box {
  const [x0, y0, x1, y1] = boxes.reduce<Box>((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], site.whole);
  const far = REACH * highs.reduce((m, h) => Math.max(m, h), Math.max(3, site.top - ground));
  return [x0 - far, y0 - far, x1 + far, y1 + far];
}

export function groundOf(site: SunSite, set: Pick<SunSet, 'ground'>): number {
  if (set.ground !== undefined) return set.ground - site.shift;
  const near = site.floors.filter((f) => Math.abs(f.z + site.shift) <= 1.5).sort((a, b) => Math.abs(a.z + site.shift) - Math.abs(b.z + site.shift))[0];
  return (near ?? site.windows.flatMap((w) => w.floor ?? []).sort((a, b) => a.z - b.z)[0] ?? site.floors[0])?.z ?? 0 - site.shift;
}
/** 옆 건물의 네모(장면 m): 이 건물을 두르는 네모의 그 쪽에서 */
export function boxAt([x0, y0, x1, y1]: Box, { side, gap, wide, deep, slide }: Neighbor): Box {
  if (side === 'up' || side === 'down') {
    const [x, y] = [(x0 + x1) / 2 + slide, side === 'up' ? y1 + gap : y0 - gap - deep];
    return [x - wide / 2, y, x + wide / 2, y + deep];
  }
  const [x, y] = [side === 'right' ? x1 + gap : x0 - gap - deep, (y0 + y1) / 2 + slide];
  return [x, y - wide / 2, x + deep, y + wide / 2];
}
/** 네모 기둥의 삼각형들. 면은 밖을 본다 */
export function blockOf([x0, y0, x1, y1]: Box, z0: number, z1: number): number[] {
  const [a, b, c, d] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const;
  const quad = (...p: readonly (readonly number[])[]): number[] => [p[0]!, p[1]!, p[2]!, p[0]!, p[2]!, p[3]!].flat();
  const at = (p: readonly number[], z: number): number[] => [p[0]!, p[1]!, z];
  return [...quad(at(a, z0), at(d, z0), at(c, z0), at(b, z0)), ...quad(at(a, z1), at(b, z1), at(c, z1), at(d, z1)), ...[[a, b], [b, c], [c, d], [d, a]].flatMap(([p, q]) => quad(at(p!, z0), at(q!, z0), at(q!, z1), at(p!, z1)))];
}
/** 해 쪽의 방향을 도면으로: 북쪽이 도면의 north일 때 */
export const intoPlan = ([e, n, u]: readonly [number, number, number], [x, y]: P2): V3 => [e * y + n * x, n * y - e * x, u];
/** 도면의 위에서 시계 방향으로 잰 각의 방향 */
export const northAt = (deg: number): P2 => ((a) => [Math.sin(a), Math.cos(a)] as P2)((deg * Math.PI) / 180);
export const degOf = ([x, y]: P2): number => (Math.atan2(x, y) * 180) / Math.PI;

type Solved = Pick<SunAnswer, 'light' | 'look' | 'ground' | 'boxes' | 'hours' | 'now'> & { spans: Map<SunWindow, Spans> };
/** 넣은 시간만 바뀌면 다시 재지 않는다 */
const known = new WeakMap<SunSite, { key: string; got: Solved }>();

/** 넣은 값으로 셈한다. 그만두었으면 null */
export async function sunOf(site: SunSite, set: SunSet, stopped: () => boolean): Promise<SunFound | null> {
  const place = site.places.find((p) => p.lat !== undefined && p.lon !== undefined);
  const [lat, lon] = [set.lat ?? place?.lat, set.lon ?? place?.lon];
  const north = set.north === undefined ? site.north?.way : northAt(set.north);
  const lack: Lack[] = [...(lat === undefined || lon === undefined ? ['place' as const] : []), ...(set.zone === undefined ? ['zone' as const] : []), ...(north ? [] : ['north' as const])];
  if (lack.length) return { site, set, lack };
  const spot: Spot = { lat: lat!, lon: lon!, ...(set.zone === 'solar' ? {} : { zone: set.zone as number }) };
  const day = dayOfSet(set, spot);
  const wanted = site.windows.filter((w) => (!w.door || set.doors) && (!w.inner || set.inner) && (!set.house || w.floor?.house === set.house));
  const key = JSON.stringify([spot, north, day, set.from, set.to, set.step, set.at, set.part, set.doors, set.inner, set.house, set.ground, set.boxes]);
  let solved = known.get(site);
  if (solved?.key !== key) {
    const got = await pacer(() => !stopped())(solveSun(site, set, spot, north!, day, wanted));
    if (!got || stopped()) return null;
    known.set(site, (solved = { key, got }));
  }
  const { spans, ...rest } = solved!.got;
  const told = (list: Spans): SunSpans => ((t) => ({ spans: list, ...t, lacks: short(t.all, set.need) || short(t.run, set.run) }))(hoursOf(list));
  const rows = wanted.map((of): SunRow => ({ of, ...told(spans.get(of) ?? []), ...(of.buried ? { lacks: false } : {}) }));
  const by = new Map<number, number[]>();
  rows.forEach((r, i) => r.of.room >= 0 && (by.get(r.of.room) ?? by.set(r.of.room, []).get(r.of.room)!).push(i));
  const rooms = site.rooms.flatMap((_, room): SunRoomRow[] => {
    const own = by.get(room);
    if (!own) return [];
    const least = own.some((i) => rows[i]!.of.buried);
    return [((t) => ({ room, rows: own, least, ...t, ...(least ? { lacks: false } : {}) }))(told(unionOf(own.map((i) => rows[i]!.spans))))];
  });
  return { site, set, lack, sun: { spot, by: set.lat === undefined && set.lon === undefined ? 'file' : 'own', north: north!, day, ...rest, rows, rooms } };
}

function* solveSun(site: SunSite, set: SunSet, spot: Spot, north: P2, day: Day, windows: readonly SunWindow[]): Paced<Solved> {
  const ground = groundOf(site, set);
  const boxes = set.boxes.map((b) => boxAt(site.box, b));
  const blocks = boxes.map((b, i) => Float64Array.from(blockOf(b, ground, ground + set.boxes[i]!.high)));
  const more = blocks.length ? [yield* Shade.grow(Float64Array.from(blocks.flatMap((b) => [...b])), new Int32Array(blocks.length * 12).fill(-2))] : [];
  const shades = [site.shade, ...more];
  const sun = (hour: number): [number, number, number] => sunWay(spot, day, hour);
  const wayAt = (hour: number): V3 => intoPlan(sun(hour), north);
  const light = daylight(spot, day);
  const [from, to] = [Math.max(set.from ?? 0, light?.[0] ?? 24), Math.min(set.to ?? 24, light?.[1] ?? 0)];
  const look: [number, number] | null = to > from ? [from, to] : null;
  const spans = new Map<SunWindow, Spans>();
  if (look) {
    const times = timesIn(from, to, set.step);
    const ways = times.map(wayAt);
    for (const w of windows) {
      if (!w.buried) spans.set(w, spansOf((d) => lit(w.pane, d, shades, set.part), times, ways, wayAt));
      yield;
    }
  }
  const frame = frameOf(site, ground, boxes, set.boxes.map((b) => b.high));
  const all = [...site.bodies, ...blocks];
  const shadeAt = function* (hour: number): Paced<Shown> {
    const { high, way } = anglesOf(sun(hour));
    return { hour, high, way, cut: Math.tan((high * Math.PI) / 180) * REACH < 1, segs: high < LOW ? null : yield* groundShade(all, wayAt(hour), ground, frame) };
  };
  const hours: SunAnswer['hours'] = [];
  if (look && Number.isFinite(site.box[0])) for (let h = Math.ceil(from - 1e-9); h <= to + 1e-9; h++) hours.push(yield* shadeAt(h));
  return { light, look, ground, boxes, hours, now: yield* shadeAt(set.at), spans };
}
