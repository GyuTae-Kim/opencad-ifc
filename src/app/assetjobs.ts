/**
 * 준공 인수인계 장부(111차)에 적을 것을 모은다(순수 — DOM 없음): 관리할 기기와 문과 창을 하나하나 방 · 층 · 구역 · 계통과 함께, 형식마다 묶고, 빠진 칸과 앞으로 열두 달의 점검 날과 보증이 끝나는 날과 수명이 다하는 해를 센다. 적힌 것은 src/ifc/model/assets.ts, 날의 셈과 넣은 것은 assetbook.ts, 표는 assetsheet.ts.
 *
 * - 방: 파일의 관계(방에 담김 · 방을 가리킴)가 먼저다. 형상의 방이 다르면 그렇다고 적는다. 관계가 없으면 형상의 상자의 가운데로 찾는다:
 *   그 자리를 덮은 방 가운데 바닥이 가장 가까이 아래에 있는 방이다. 방 요소의 윗면보다 위에 있으면 천장 속으로 보아 그 아래 방의 것이다. 다만 그 사이에 바닥판이나 지붕이 있으면 그 위에 놓인 것(옥상의 실외기)이라 그 방의 것이 아니다
 *   그런 방이 없으면(벽에 묻거나 붙인 스위치 · 세면기) 0.35 m 안의 가장 가까운 방이고, 두 방까지가 같으면 두 방 사이의 것으로 둘 다 적는다. 다만 그 사이를 벽이 막았거나 벽 속에서 다른 쪽 면에 더 가까우면 벽 너머의 방이라 그 방의 것이 아니다: 방을 그리지 않은 복도의 스위치를 옆방의 것으로 적지 않는다
 * - 문과 창은 두 쪽의 방이다: 문의 가운데에서 두 쪽으로 1.2 m 안의 첫 방(방화구획도 106차와 같은 거리). 관계(방의 경계 · 담김)는 곁의 방이라는 말일 뿐 다른 쪽에 방이 없다는 말이 아니므로 두 쪽을 함께 적는다. 관계의 방이 곁에 없으면 관계를 따르고 다르다고 말한다
 * - 두 방 사이의 문은 두 방에 저마다 적고 온 건물의 합에는 한 번이다
 * - 형식: 형식 개체의 GlobalId로 묶는다. 이름이 같아도 다른 형식이면 다른 것이다. 형식이 없으면 클래스와 종류로 묶는다
 * - 같은 자리(1 mm)에 같은 클래스로 두 번 적은 것은 한 번만 센다(겹친 파일까지)
 * - 점검을 시작한 날: 넣은 날이 먼저이고, 없으면 기기마다 쓰기 시작한 날, 그다음 설치한 날이다. 둘 다 없으면 언제인지 알 수 없어 달력에 넣지 않고 그 수를 말한다
 * - 점검한 기록(112차 — assetlog.ts): 기록이 있는 기기는 마지막으로 한 날 뒤에 남은 날만 달력에 넣고, 달력의 첫날보다 앞에 남은 날이 있으면 밀린 점검이다. 기록이 없으면 지난 점검을 했는지 알 수 없어 밀렸다고 하지 않는다
 * - 파일에 적힌 유지 보수의 일(112차 — src/ifc/model/upkeep.ts): 정기 점검과 따로 저마다의 날로 넣는다. 한 번 하는 일은 마친 날이 적혀 있거나 그 일을 했다고 적었으면 뺀다. 자산(IfcAsset)에 적힌 편입한 날은 설치한 날이 없을 때만 쓴다
 * - 결정(2026-12-27): 0.35 m와, 바닥보다 0.5 m 아래까지 묻힌 것(바닥 배수구)은 윗면이 바닥에 닿으면 그 방의 것으로 보는 것은 스스로 정했다
 * - 일의 양: 기기마다 그 자리에 걸친 방과 바닥판의 수(어느 방에도 들지 않으면 그 곁의 벽의 수), 문마다 그 곁의 방의 변의 수
 */
import type { AssetDeed, AssetDoc, AssetFact, AssetGroup, AssetJob, AssetList, ExpressId } from '../contracts';
import { addSpan, type AssetBook, cycleOf, dateOf, datesIn, filled, GROUPS, type Need, NEEDS, sayOf, type Span, spanIn, spanOf } from './assetbook';
import { dueAfter, emptyLog, fixedDays, linkKeys, type Look, repeatDays, undoneOf, type Visit, type VisitLog } from './assetlog';
import { shadowOf } from './areajobs';
import { type Counted, type CutHost, floorsBy } from './cutjobs';
import { levelsAt, type P2, Print } from './firegauge';
import type { JoineryFloor } from './joinery';
import type { Day } from './plandays';
import { drawnId, fileOf, planElements, type CutElement } from './plancut';
import type { RoomIn } from './roomgauge';
import { Seats } from './shelf';
import type { TreeModel } from './tree';
import { baseOf, doorOf } from './walkjobs';

export interface AssetRoom {
  id: ExpressId;
  number: string;
  name: string;
  floor: JoineryFloor | null;
  zones: string[];
  room: RoomIn;
  lo: number;
  hi: number;
  print: Print | null;
}
/** 방을 어떻게 알았는지: 파일의 관계 · 방 안 · 천장 속 · 가까운 방 · 두 방 사이 · 문과 창의 두 쪽 · 모름 */
export type By = 'said' | 'in' | 'above' | 'near' | 'between' | 'sides' | 'none';
/** 모은 것 하나. 갈래를 고르거나 주기를 넣는 것과 상관없다 */
export interface Thing {
  id: ExpressId;
  file: number;
  fact: AssetFact;
  kind: Kind;
  floor: JoineryFloor | null;
  /** site.rooms의 차례 */
  rooms: number[];
  by: By;
  /** 파일의 관계와 다른, 형상으로 본 방 */
  apart?: number[];
  zones: string[];
  /** 창호표의 번호 */
  mark: string;
}
export interface Kind {
  key: string;
  /** 갈래와 이름: 형식의 GlobalId가 바뀐 판에서 잇는다 */
  alt: string;
  group: AssetGroup;
  cls: string;
  pre: string;
  name: string;
}
/** 파일에 적힌 유지 보수의 일과 자산 대장의 줄. of는 things의 차례 */
export type Job = Omit<AssetJob, 'items' | 'start' | 'done'> & { of: number[]; start?: Day; done?: Day; /** 읽지 못한 날의 글 */ unread?: string };
export type Deed = Omit<AssetDeed, 'items' | 'since'> & { of: number[]; since?: Day; money: string };
export interface AssetSite {
  things: Thing[];
  /** 기록에 적을 열쇠와 보이는 것(things의 차례) */
  marks: readonly { key: string; look: Look }[];
  jobs: Job[];
  deeds: Deed[];
  kinds: Kind[];
  rooms: AssetRoom[];
  floors: readonly JoineryFloor[];
  found: Awaited<ReturnType<Counted['rooms']>>;
  /** 두 번 적힌 것, 형상이 없는 방, 형상이 없는 것의 수 */
  twins: number;
  bare: number;
  mute: readonly string[];
}

/** 위를 덮는 것과 방을 막는 것(켜마다 나눈 벽의 부품까지) */
const STANDS = /^Ifc(Slab|Roof|Wall|CurtainWall|Column|BuildingElementPart)/;
const NEAR = 0.35;
const REACH = 1.2;
const SAME = 1e-3;
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** 점에서 둘레까지의 거리와, 거기로 가는 쪽 */
function rimGap(segs: readonly number[], x: number, y: number): { d: number; way: P2 } {
  let best: { d: number; way: P2 } = { d: Infinity, way: [1, 0] };
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [ax, ay, dx, dy] = [segs[i]!, segs[i + 1]!, segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const [u, v] = [ax + dx * t - x, ay + dy * t - y];
    const d = Math.hypot(u, v);
    if (d < best.d) best = { d, way: d > 1e-9 ? [u / d, v / d] : best.way };
  }
  return best;
}
/** 방을 찾는 셈 */
export class RoomFinder {
  private readonly seats: Seats;
  private readonly at: number[];
  private readonly plates: { el: CutElement; seat: [number, number, number, number] }[];
  private readonly shelf: Seats;
  private readonly fence: Seats;
  private readonly prints = new Map<number, Print>();
  constructor(private readonly rooms: readonly Pick<AssetRoom, 'print' | 'lo' | 'hi'>[], plates: readonly CutElement[], private readonly walls: readonly CutElement[]) {
    this.at = rooms.flatMap((r, i) => (r.print ? [i] : []));
    this.seats = new Seats(this.at.map((i) => rooms[i]!.print!.box));
    this.plates = plates.flatMap((el) => (el.bbox ? [{ el, seat: [el.bbox[0]!, el.bbox[1]!, el.bbox[3]!, el.bbox[4]!] as [number, number, number, number] }] : []));
    this.shelf = new Seats(this.plates.map((p) => p.seat));
    this.fence = new Seats(walls.map((el) => [el.bbox![0]!, el.bbox![1]!, el.bbox![3]!, el.bbox![4]!]));
  }
  /** 점에서 방의 둘레까지(way 쪽으로 d) 벽이 막았거나, 벽 속에서 다른 쪽 면에 더 가까운지 */
  private barred(x: number, y: number, z: number, { d, way }: { d: number; way: P2 }): boolean {
    const [u, v] = [x + way[0] * d, y + way[1] * d];
    return this.fence.at([Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)]).some((k) => {
      const el = this.walls[k]!;
      if (z < el.bbox![2]! || z > el.bbox![5]!) return false;
      const print = this.prints.get(k) ?? this.prints.set(k, new Print(shadowOf(el))).get(k)!;
      return print.along([x, y], way).some(([s, t]) => (s > SAME ? s < d - SAME : t > SAME && t > 5e-3 - s));
    });
  }
  private near(x: number, y: number, by: number): number[] {
    return this.seats.at([x - by, y - by, x + by, y + by]).map((k) => this.at[k]!);
  }
  /** 방의 바닥에서 1 m 위와 z 사이에 바닥판이나 지붕이 있는지 */
  private roofed(x: number, y: number, lo: number, z: number): boolean {
    return this.shelf.at([x, y, x, y]).some((k) => ((l) => l.length > 1 && l.some((v) => v > lo + 1) && l.every((v) => v <= z + SAME))(levelsAt(this.plates[k]!.el, x, y)));
  }
  /** 상자의 가운데로 방을 */
  of(box: ArrayLike<number>): { rooms: number[]; by: By } {
    const [x, y, z] = [0, 1, 2].map((k) => (box[k]! + box[k + 3]!) / 2) as [number, number, number];
    const stands = (r: Pick<AssetRoom, 'lo'>): boolean => box[5]! >= r.lo - 0.02 && z >= r.lo - 0.5;
    const over = this.near(x, y, 0).filter((i) => stands(this.rooms[i]!) && this.rooms[i]!.print!.cover.has(x, y)).sort((i, j) => this.rooms[j]!.lo - this.rooms[i]!.lo || i - j);
    if (over.length) {
      const i = over[0]!;
      const r = this.rooms[i]!;
      if (z <= r.hi + 0.02) return { rooms: [i], by: 'in' };
      if (!this.roofed(x, y, r.lo, box[2]!)) return { rooms: [i], by: 'above' };
    }
    const beside = this.near(x, y, NEAR).flatMap((i) => ((r) => (stands(r) && z <= r.hi + 0.02 && !r.print!.cover.has(x, y) ? [{ i, ...rimGap(r.print!.segs, x, y) }] : []))(this.rooms[i]!)).filter((r) => r.d <= NEAR && !this.barred(x, y, z, r)).sort((a, b) => a.d - b.d || a.i - b.i);
    const same = beside.filter((r) => r.d <= beside[0]!.d + 5e-3);
    return same.length ? { rooms: same.map((r) => r.i), by: same.length > 1 ? 'between' : 'near' } : { rooms: [], by: 'none' };
  }
  /** 문이나 창의 두 쪽의 방: 보는 쪽(n)의 뒤와 앞. 없으면 -1(112차 — 해와 그늘도 쓴다) */
  flanks(o: P2, n: P2, [z0, z1]: readonly [number, number]): [back: number, front: number] {
    const best: [number, number][] = [[-1, Infinity], [-1, Infinity]];
    for (const i of this.near(o[0], o[1], REACH)) {
      const r = this.rooms[i]!;
      if (Math.min(r.hi, z1) - Math.max(r.lo, z0) < Math.min(0.1, 0.5 * (z1 - z0))) continue;
      for (const [s, t] of r.print!.along(o, n)) ((k, d) => d < Math.min(REACH, best[k]![1]) && (best[k] = [i, d]))((s + t) / 2 > 0 ? 1 : 0, Math.max(0, (s + t) / 2 > 0 ? s : -t));
    }
    return [best[0]![0], best[1]![0]];
  }
  sides(o: P2, n: P2, z: readonly [number, number]): number[] {
    return [...new Set(this.flanks(o, n, z).filter((i) => i >= 0))];
  }
}

/** 모은다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function assetSite(host: CutHost, stopped: () => boolean, counted: Counted): Promise<AssetSite | null> {
  const { client, tree, builder, index } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const files = [{ client: client as Pick<CutHost['client'], 'query'>, tree }, ...(over?.piercing(index.shift) ?? []).map((f) => ({ client: f.client as unknown as Pick<CutHost['client'], 'query'>, tree: f.tree as TreeModel }))];
  const lists = await Promise.all(files.map((f) => f.client.query<AssetList>({ q: 'assets' }).catch(() => null)));
  if (!lists[0] || stopped()) return null;
  const found = await counted.rooms(stopped);
  const joinery = found && (await counted.joinery(stopped));
  if (!joinery || stopped()) return null;
  const floorOf = floorsBy(host, over);
  const zoned = new Map<ExpressId, string[]>();
  lists.forEach((l, f) => l?.zones.forEach((z) => z.rooms.forEach((r) => ((id) => ((o) => (o ? o.includes(z.name) || o.push(z.name) : zoned.set(id, [z.name])))(zoned.get(id)))(drawnId(f, r)))));
  const rank = new Map(floorOf.all.map((f, i) => [f.key, i]));
  const rooms = found!.rooms.map((room): AssetRoom => {
    const b = room.shape?.bbox;
    const segs = b ? baseOf(room.shape!) : [];
    return { id: room.id, number: room.fact.number, name: room.fact.name, floor: room.floor, zones: zoned.get(room.id) ?? [], room, lo: b?.[2] ?? NaN, hi: b?.[5] ?? NaN, print: segs.length ? new Print(segs) : null };
  }).sort((a, b) => (rank.get(a.floor?.key ?? '') ?? Infinity) - (rank.get(b.floor?.key ?? '') ?? Infinity) || (a.floor?.z ?? 0) - (b.floor?.z ?? 0) || natural.compare(a.number, b.number) || natural.compare(a.name, b.name) || a.id - b.id);
  const roomAt = new Map(rooms.map((r, i) => [r.id, i]));

  const all = lists.flatMap((l, file) => (l?.assets ?? []).map((fact) => ({ id: drawnId(file, fact.id), file, fact })));
  const scene = over ? over.scene(builder) : builder;
  // 제 형상이 없이 부품으로 이룬 것까지
  const owner = new Map<ExpressId, ExpressId>();
  for (const { id } of all) {
    const n = fileOf(id) ? -1 : tree.nodeOf(id);
    for (const p of fileOf(id) ? over!.partsOf(id) : n >= 0 ? tree.subtreeIds(n) : [id]) owner.set(p, id);
  }
  const classOf = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const boxes = new Map<ExpressId, number[]>();
  const [plates, walls]: [CutElement[], CutElement[]] = [[], []];
  for (const e of planElements(scene.products, scene.meshes, (id) => owner.has(id) || STANDS.test(classOf(id)), () => '')) {
    if (!e.bbox || e.empty) continue;
    const id = owner.get(e.id);
    if (id === undefined) (/^Ifc(Slab|Roof)/.test(classOf(e.id)) ? plates : walls).push(e);
    else boxes.set(id, ((was) => (was ? was.map((v, k) => (k < 3 ? Math.min : Math.max)(v, e.bbox![k]!)) : Array.from(e.bbox!)))(boxes.get(id)));
  }
  const finder = new RoomFinder(rooms, plates, walls);

  const kinds = new Map<string, Kind>();
  const kindOf = ({ cls, pre, group, type }: AssetFact): Kind => {
    const alt = JSON.stringify([cls, pre, type?.name ?? '']);
    const key = type?.guid || alt;
    return kinds.get(key) ?? kinds.set(key, { key, alt, group, cls, pre, name: type?.name ?? '' }).get(key)!;
  };
  const spots = new Set<string>();
  let [twins, bare] = [0, 0];
  const things = all.flatMap(({ id, file, fact }): Thing[] => {
    const box = boxes.get(id);
    if (box) {
      // 반올림이 갈리는 자리를 피하려고 칸을 1 mm로 잡고 이웃한 칸까지 보지 않는다: 두 번 적은 것은 같은 수에서 온 것이라 꼭 같다
      const spot = `${fact.cls} ${box.map((v) => Math.round(v / SAME)).join()}`;
      if (spots.has(spot)) return (twins++, []);
      spots.add(spot);
    } else bare++;
    const known = (l: readonly ExpressId[] | undefined): number[] => [...new Set((l ?? []).flatMap((r) => roomAt.get(drawnId(file, r)) ?? []))];
    const [held, bound] = [known(fact.held), known(fact.bound)];
    const said = [...new Set([...bound, ...held])];
    const leaf = fact.group === 'door' || fact.group === 'window';
    const one = leaf ? joinery.survey.of.get(id) : undefined;
    let where: Pick<Thing, 'rooms' | 'by' | 'apart'>;
    if (leaf) {
      const d = one && doorOf(id, one.kind.mark, one.one);
      const seen = d ? finder.sides(d.c, d.n, [d.z, d.top]) : box ? finder.of(box).rooms : [];
      const fits = said.every((r) => seen.includes(r));
      where = said.length && (!fits || !seen.length) ? { rooms: said, by: 'said', ...(seen.length ? { apart: seen } : {}) } : seen.length ? { rooms: said.length ? [...said, ...seen.filter((r) => !said.includes(r))] : seen, by: said.length ? 'said' : 'sides' } : { rooms: [], by: 'none' };
    } else {
      const seen = box ? finder.of(box) : { rooms: [], by: 'none' as const };
      where = said.length ? { rooms: said, by: 'said', ...(seen.rooms.length && !seen.rooms.some((r) => said.includes(r)) ? { apart: seen.rooms } : {}) } : seen;
    }
    where.rooms.sort((a, b) => a - b);
    const own = floorOf(id);
    // 문과 창은 제 층, 기기는 든 방의 층이다. 두 층의 방 사이의 것은 파일에 적힌 층이 그 가운데 있으면 그것이다
    const floors = where.rooms.flatMap((r) => rooms[r]!.floor ?? []);
    const floor = (leaf || floors.some((f) => f.key === own?.key) ? own : null) ?? floors[0] ?? own;
    return [{ id, file, fact, kind: kindOf(fact), floor, ...where, zones: [...new Set(where.rooms.flatMap((r) => rooms[r]!.zones))], mark: one?.kind.mark ?? '' }];
  });
  const order = (t: Thing): [number, number, number] => [GROUPS.indexOf(t.kind.group), rank.get(t.floor?.key ?? '') ?? Infinity, t.rooms[0] ?? Infinity];
  things.sort((a, b) => ((p, q) => p[0] - q[0] || natural.compare(a.kind.name || a.kind.cls, b.kind.name || b.kind.cls) || (a.kind.key < b.kind.key ? -1 : a.kind.key > b.kind.key ? 1 : 0) || (p[1] === q[1] ? 0 : p[1] - q[1]) || (p[2] === q[2] ? 0 : p[2] - q[2]) || natural.compare(a.fact.tag || a.fact.name, b.fact.tag || b.fact.name) || a.id - b.id)(order(a), order(b)));
  const seenFloors = new Map([...floorOf.all, ...things.flatMap((t) => t.floor ?? []), ...rooms.flatMap((r) => r.floor ?? [])].map((f) => [f.key, f]));
  const nth = new Map(things.map((t, i) => [t.id, i]));
  const placed = (file: number, ids: readonly ExpressId[]): number[] => ids.flatMap((id) => nth.get(drawnId(file, id)) ?? []).sort((a, b) => a - b);
  const jobs = lists.flatMap((l, file) => (l?.jobs ?? []).map(({ items, start, done, ...job }): Job => {
    const [from, to] = [dateOf(start ?? ''), dateOf(done ?? '')];
    const odd = [from === null ? start : '', to === null ? done : ''].filter(Boolean).join(', ');
    return { ...job, of: placed(file, items), ...(typeof from === 'number' ? { start: from } : {}), ...(typeof to === 'number' ? { done: to } : {}), ...(odd ? { unread: odd } : {}) };
  }));
  const deeds = lists.flatMap((l, file) => (l?.deeds ?? []).map(({ items, since, ...deed }): Deed => ((d) => ({ ...deed, money: l!.currency, of: placed(file, items), ...(typeof d === 'number' ? { since: d } : {}) }))(dateOf(since ?? ''))));
  return { things, marks: marksOf(things, rooms), jobs, deeds, kinds: [...new Set(things.map((t) => t.kind))], rooms, floors: [...seenFloors.values()], found, twins, bare, mute: over ? over.names.filter((_, i) => !lists[i + 1]) : [] };
}

/** 기록에 적을 열쇠: GlobalId. 비었거나 두 번 쓰였으면 보이는 것이고, 그것도 같으면 번호까지 */
function marksOf(things: readonly Thing[], rooms: readonly AssetRoom[]): AssetSite['marks'] {
  const looks = things.map((t): Look => [t.kind.alt, t.fact.tag || t.fact.name, t.floor?.name ?? '', t.rooms.map((i) => [rooms[i]!.number, rooms[i]!.name].join(' ').trim()).join(' / ')]);
  const count = (l: readonly string[]): Map<string, number> => l.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());
  const texts = looks.map((l) => JSON.stringify(l));
  const [guids, seen] = [count(things.map((t) => t.fact.guid)), count(texts)];
  return things.map(({ id, fact: { guid } }, i) => ({ look: looks[i]!, key: guid && guids.get(guid) === 1 ? guid : seen.get(texts[i]!) === 1 ? texts[i]! : `${texts[i]!} #${id}` }));
}

/** 하나의 값들과 빠진 칸 */
export interface Asset {
  thing: Thing;
  maker: string;
  model: string;
  article: string;
  serial: string;
  code: string;
  contact: string;
  installed?: Day;
  start?: Day;
  /** 보증이 끝나는 날과, 적힌 것인지 셈한 것인지 */
  end?: Day;
  made?: true;
  /** 수명이 다하는 날 */
  life?: Day;
  span?: Span;
  /** 주기를 어디서 알았는지와, 점검을 시작한 날 */
  how?: 'file' | 'own';
  from?: Day;
  /** 마지막으로 한 정기 점검(112차) */
  last?: Visit;
  /** 설치한 날이 없어 자산의 편입한 날을 쓴 것 */
  deeded?: true;
  docs: readonly AssetDoc[];
  missing: Need[];
  /** 형식에 적힌 것과 다르게 적힌 칸이 있는지, 읽지 못한 날이나 기간의 글들 */
  over: boolean;
  unread: string[];
}
export type What = 'check' | 'job' | 'warranty' | 'life';
/** 달력의 한 줄: 하는 일과 층과 방과 형식이 같고 날이 같은 것들 */
export interface Due {
  /** yyyy-mm. 밀린 것이면 빈 글 */
  month: string;
  what: What;
  days: Day[];
  items: Asset[];
  /** 파일에 적힌 일. 장부의 기기에 잇지 않은 일이면 items가 비었다 */
  job?: Job;
}
export interface AssetsFound {
  site: AssetSite;
  book: AssetBook;
  /** 달력의 첫날과 끝(들지 않는다) */
  day: Day;
  until: Day;
  assets: Asset[];
  kinds: { kind: Kind; items: Asset[] }[];
  dues: Due[];
  /** 달력의 첫날보다 앞인데 하지 않은 점검과 일(112차) */
  late: Due[];
  /** 보증이 이미 끝난 것, 주기는 있는데 시작한 날을 모르는 것 */
  ended: number;
  adrift: number;
  /** 이 모형의 기기에 이은 기록들과, 이은 법 */
  log: { visits: { visit: Visit; items: Asset[]; job?: Job }[]; base: VisitLog['base']; guessed: number; lost: number; /** 시작한 날보다 앞이라 세지 않은 기기와, 주기는 있는데 기록이 없는 기기의 수 */ stale: number; blind: number };
}
const YEAR: Span = { months: 12, days: 0 };
const monthOf = (d: Day): string => new Date(d * 86_400_000).toISOString().slice(0, 7);

/** 고른 갈래와 넣은 주기로 장부를 짓는다 */
export function assetsOf(site: AssetSite, book: AssetBook, day: Day, log: VisitLog = emptyLog()): AssetsFound {
  const until = addSpan(day, YEAR);
  const here = new Set(site.kinds.map((k) => k.key));
  const alike = new Map<string, number>();
  for (const k of site.kinds) alike.set(k.alt, (alike.get(k.alt) ?? 0) + 1);
  const cycles = new Map(site.kinds.map((k) => [k, cycleOf(book.cycles, k, here, alike.get(k.alt)!)]));
  const linked = linkKeys(log, site.marks);
  /** 기기와 일마다 마지막으로 한 것: 정기 점검이면 빈 글, 아니면 일의 GlobalId */
  const done = site.things.map(() => new Map<string, Visit>());
  for (const v of log.visits) for (const k of v.keys) ((i) => i !== undefined && ((m) => ((w) => (!w || v.day > w.day || (v.day === w.day && v.at > w.at)) && m.set(v.work, v))(m.get(v.work)))(done[i]!))(linked.of.get(k));
  const since = new Map<number, Day>();
  for (const d of site.deeds) if (d.since !== undefined) for (const i of d.of) since.set(i, Math.max(since.get(i) ?? -Infinity, d.since));
  const all = site.things.map((thing, at) => ({ thing, at })).filter(({ thing: t }) => book.groups.has(t.kind.group)).map(({ thing, at }): [number, Asset] => {
    const { said, docs = [] } = thing.fact;
    const unread: string[] = [];
    let over = false;
    const text = (f: keyof typeof said): string => ((s) => ((over ||= !!s.over), s.v))(sayOf(said[f]));
    const date = (f: keyof typeof said): Day | undefined => ((t, d) => (d === null ? (unread.push(t), undefined) : d))(...((t: string): [string, Day | null | undefined] => [t, dateOf(t)])(text(f)));
    const long = (f: keyof typeof said): Span | undefined => ((t) => (t ? (spanOf(t) ?? (unread.push(t), undefined)) : undefined))(text(f));
    const [installed, running, start, told, period, life, told2] = [date('installed'), date('running'), date('start'), date('end'), long('period'), long('life'), long('cycle')];
    const end = told ?? (start !== undefined && period ? addSpan(start, period) : undefined);
    const own = cycles.get(thing.kind);
    const span = own ? spanIn(own) : told2;
    const deeded = running === undefined && installed === undefined ? since.get(at) : undefined;
    const begun = running ?? installed ?? deeded;
    const from = own?.from ?? begun;
    const last = done[at]!.get('');
    const row = {
      thing, maker: text('maker'), model: text('model'), article: text('article'), serial: text('serial'), code: text('code'), contact: text('contact'),
      ...(installed === undefined ? {} : { installed }), ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end, ...(told === undefined ? { made: true as const } : {}) }),
      ...(life && begun !== undefined ? { life: addSpan(begun, life) } : {}), ...(span ? { span, how: own ? ('own' as const) : ('file' as const) } : {}), ...(from === undefined ? {} : { from }), ...(last ? { last } : {}), ...(deeded === undefined ? {} : { deeded: true as const }),
      docs: docs.filter((d) => filled(d.name) || filled(d.url)), unread,
    };
    const lacks: Record<Need, boolean> = { maker: !row.maker, model: !row.model && !row.article, serial: !row.serial, installed: begun === undefined, end: end === undefined, life: !life, cycle: !span, docs: !row.docs.length };
    return [at, { ...row, over, missing: NEEDS.filter((n) => book.needs.has(n) && lacks[n]) }];
  });
  const assets = all.map(([, a]) => a);
  const rowOf = new Map(all);
  const kinds = new Map<Kind, Asset[]>();
  for (const a of assets) (kinds.get(a.thing.kind) ?? kinds.set(a.thing.kind, []).get(a.thing.kind)!).push(a);

  const dues = new Map<string, Due>();
  const late = new Map<string, Due>();
  const put = (what: What, a: Asset | undefined, days: readonly Day[], job?: Job): void => {
    const by = new Map<string, Day[]>();
    // 밀린 것은 달로 나누지 않는다
    for (const d of days) ((m) => (by.get(m) ?? by.set(m, []).get(m)!).push(d))(d < day ? '' : monthOf(d));
    for (const [month, l] of by) {
      const to = month ? dues : late;
      const key = JSON.stringify([month, what, job?.guid ?? '', a?.thing.floor?.key ?? '', a?.thing.rooms ?? [], a?.thing.kind.key ?? '', l]);
      const own = to.get(key) ?? to.set(key, { month, what, days: l, items: [], ...(job ? { job } : {}) }).get(key)!;
      if (a) own.items.push(a);
    }
  };
  let [ended, adrift, stale, blind] = [0, 0, 0, 0];
  for (const a of assets) {
    // 시작한 날보다 앞의 기록은 갈기 전의 기기의 것이다
    const last = a.last && (a.from === undefined || a.last.day >= a.from) ? a.last.day : undefined;
    if (a.span && last !== undefined) put('check', a, dueAfter(log.base === 'done' ? last : (a.from ?? last), a.span, last, until));
    else if (a.span && a.from !== undefined) put('check', a, datesIn(a.from, a.span, day, until));
    else if (a.span) adrift++;
    if (a.span) a.last ? last === undefined && stale++ : blind++;
    if (a.end !== undefined) a.end < day ? ended++ : a.end < until && put('warranty', a, [a.end]);
    if (a.life !== undefined && a.life >= day && a.life < until) put('life', a, [a.life]);
  }
  for (const job of site.jobs) {
    const { every, start, done: over } = job;
    if (job.odd || (every ? start === undefined && !fixedDays(every) : start === undefined || over !== undefined)) continue;
    const daysFor = (last: Day | undefined): Day[] => {
      if (!every) return last === undefined ? [start!] : [];
      const seen = Math.max(last ?? -Infinity, over ?? -Infinity);
      const list = repeatDays(every, start ?? Math.min(day, Number.isFinite(seen) ? seen : day), until);
      return Number.isFinite(seen) ? undoneOf(every, list, seen) : list.filter((d) => d >= day);
    };
    const own = job.of.flatMap((i) => ((a) => (a ? [[i, a] as const] : []))(rowOf.get(i)));
    // 기기에 잇지 않았거나 장부에 없는 요소의 일도 달력에는 있어야 한다
    if (!job.of.length) put('job', undefined, daysFor(undefined), job);
    for (const [i, a] of own) put('job', a, daysFor(done[i]!.get(job.guid)?.day), job);
  }
  const rank = new Map(site.floors.map((f, i) => [f.key, i]));
  const WHATS: readonly What[] = ['check', 'job', 'warranty', 'life'];
  const place = ({ items: [a] }: Due): [number, number] => [rank.get(a?.thing.floor?.key ?? '') ?? Infinity, a?.thing.rooms[0] ?? Infinity];
  const order = (p: Due, q: Due): number => (p.month < q.month ? -1 : p.month > q.month ? 1 : ((a, b) => (a[0] === b[0] ? 0 : a[0] - b[0]) || (a[1] === b[1] ? 0 : a[1] - b[1]))(place(p), place(q)) || WHATS.indexOf(p.what) - WHATS.indexOf(q.what) || p.days[0]! - q.days[0]!);
  const jobOf = new Map(site.jobs.map((j) => [j.guid, j]));
  const visits = [...log.visits].sort((a, b) => b.day - a.day || (a.at < b.at ? 1 : -1)).flatMap((visit) => {
    const items = [...new Set(visit.keys.flatMap((k) => ((i) => (i === undefined ? [] : (rowOf.get(i) ?? [])))(linked.of.get(k))))];
    return items.length ? [{ visit, items, ...((j) => (j ? { job: j } : {}))(jobOf.get(visit.work)) }] : [];
  });
  return {
    site, book, day, until, assets, kinds: [...kinds].map(([kind, items]) => ({ kind, items })), dues: [...dues.values()].sort(order), late: [...late.values()].sort((p, q) => p.days[0]! - q.days[0]! || order(p, q)),
    ended, adrift, log: { visits, base: log.base, guessed: linked.guessed, lost: linked.lost, stale, blind },
  };
}
