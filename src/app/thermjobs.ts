/**
 * 열관류율 표(104차)에 쓸 부재와 창호와 층과 파일에 적힌 값을 모아, 부위마다의 넓이와 열관류율을 낸다(순수 — DOM 없음). 형상과 번호는 물량 내역서(billjobs.ts), 층마다의 외곽선은 넓이의 표(areajobs.ts), 문과 창은 창호표(joinery.ts)의 것을 그대로 쓴다. 재는 셈은 thermgauge.ts, 열관류율은 thermbook.ts, 표는 thermsheet.ts. 앱은 고를 때만 받는다.
 *
 * - 부위 하나는 뒤에 쌓인 부재들의 번호가 같은 것이다(WT1 + 공기층 40 + WT3). 창과 문은 창호표의 번호마다, 유리벽은 요소마다다
 * - 켜가 적힌 부재는 그 켜들, 재료 하나만 적힌 부재는 잰 두께의 그 재료다. 재료가 여럿인데 어디가 어느 것인지 적혀 있지 않으면 셈하지 않는다
 * - 켜의 이름이 공기층이라고 적힌 것(IsVentilated나 이름이 「공기층」 · 「air」인 것)은 재료가 아니라 공기층이다
 * - 파일에 적힌 열관류율(ThermalTransmittance)은 부위를 이루는 부재 가운데 가장 바깥 것의 것이다. 켜에서 낸 값과 1 %와 0.005를 넘게 다르면 다르다고 말한다
 * - 밖에 쓰는 것이라고 적힌 것(IsExternal)과 형상이 갈리면 어느 쪽인지 정하지 않고 말한다. 셈은 형상을 따른다
 * - 일의 양: 물량을 모으는 일과 thermgauge.ts
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, ThermalFacts } from '../contracts';
import { AIR_LAYER, UNNAMED_LAYER } from '../contracts';
import { namedIn } from './checkbook';
import { shadowOf, type AreasFound } from './areajobs';
import type { BillSolid } from './billjobs';
import { trianglesOf, finish } from './clashgeom';
import type { Counted, CutHost } from './cutjobs';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { fileOf } from './plancut';
import type { Segs } from './planarea';
import { plainStuff, solve, type Cold, type Layer, type Part, type Seam, type Solved, type ThermSet } from './thermbook';
import { gaugeTherm, type ThermBody, type ThermFound, type ThermHole, type ThermSite } from './thermgauge';
import { northOf } from './sheetdlg';
import { uiText } from './screen';

/** 부재 하나에서 쓰는 것 */
interface Piece {
  id: ExpressId;
  mark: string;
  /** 켜들(적힌 차례). 알 수 없으면 null */
  layers: Layer[] | null;
  /** 첫 켜에서 끝 켜로 가는 방향(113차 — 결로 보기). 적혀 있지 않으면 없다 */
  way?: readonly [number, number, number];
  /** 굽거나 꺾인 벽에서 way를 본 자리(장면 m): 다른 데서는 방향이 다르다 */
  spot?: readonly [number, number, number];
}
/** 모은 것: 넣은 값이 바뀌어도 다시 모으지 않는다 */
export interface ThermParts {
  bodies: ThermBody[];
  pieces: Piece[];
  holes: (ThermHole & { id: ExpressId; mark: string; door: boolean; rough: boolean })[];
  /** lumps는 부품마다의 삼각형들 */
  glasses: { id: ExpressId; P: Float64Array; level: number; lumps: readonly (readonly number[])[] }[];
  floors: AreasFound['floors'];
  rooms: { level: number; title: string; segs: Segs }[];
  known: ReadonlyMap<string, number>;
  /** 파일에 적힌 습기 저항(113차) */
  damp: ReadonlyMap<string, Omit<ThermalFacts['vapour'][number], 'name'>>;
  said: ReadonlyMap<ExpressId, ThermalFacts['said'][number]>;
  shift: number;
  north: readonly [number, number];
  /** 북쪽이 파일에 적혀 있는지 */
  sure: boolean;
  area: AreasFound['area'];
  mute: readonly string[];
}
/** 부위 하나 */
export interface ThermKind {
  key: string;
  name: string;
  part: Part;
  cold: Cold;
  layers: Layer[] | null;
  solved: Solved;
  area: number;
  /** 파일에 적힌 열관류율. 부재마다 다르면 여럿 */
  told: number[];
  ids: ExpressId[];
}
export interface ThermRow {
  kind: ThermKind;
  level: number;
  way: number;
  area: number;
  P: number[];
}
export interface ThermsFound {
  parts: ThermParts;
  set: ThermSet;
  kinds: ThermKind[];
  rows: ThermRow[];
  seams: { seam: Seam; level: number; long: number; ids: ExpressId[] }[];
  found: ThermFound;
  /** 밖인지가 속성과 형상에서 갈리는 요소들: 적히기는 밖(said)인데 형상은 아니거나 그 반대 */
  split: { id: ExpressId; mark: string; said: boolean }[];
  /** 난방하지 않는 방으로 본 방들의 이름 */
  cooled: string[];
}

const RANKS: Readonly<Record<BillSolid['kind'], number>> = { footing: 1, slab: 2, roof: 2, column: 3, beam: 4, wall: 5, stair: 6, other: 7, pile: 7, skin: 8 };
const AIR = /^(공기층?|중공층?|공기 층|air( ?(gap|layer|space|cavity))?|cavity|luft(schicht)?|空気層|空气层|中空層|中空层)$/i;
/** 층의 바닥이 이만큼 다르면 다른 층이다(m) */
const STEP = 1;

/** 켜나 재료에서. 재료 하나면 잰 두께의 것이다 */
export function layersOf(fact: { layers?: readonly { name: string; word?: true; thick: number }[]; materials: readonly string[] }, thick: number | undefined): Layer[] | null {
  const own = fact.layers ?? [];
  if (own.length) {
    if (own.some((l) => !Number.isFinite(l.thick))) return null;
    return own.map((l) => (l.word && l.name === UNNAMED_LAYER ? { name: '', thick: l.thick, bare: true as const } : (l.word && l.name === AIR_LAYER) || AIR.test(l.name.trim()) ? { name: l.name, thick: l.thick, air: true as const, ...(l.word ? { flow: true as const } : {}) } : { name: l.name, thick: l.thick }));
  }
  return fact.materials.length === 1 && thick !== undefined ? [{ name: fact.materials[0]!, thick }] : null;
}

/** 모은다. 그만두었거나 해석이 멈췄으면 null */
export async function thermParts(host: CutHost, stopped: () => boolean, counted: Counted): Promise<ThermParts | null> {
  const { index, tree, builder, client } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const bill = await counted.bill(stopped);
  const areas = bill && (await counted.areas(stopped));
  const joinery = areas && (await counted.joinery(stopped));
  const rooms = joinery && (await counted.rooms(stopped));
  if (!rooms || stopped()) return null;
  const facts = await client.query<ThermalFacts>({ q: 'thermal' }).catch(() => null);
  if (!facts || stopped()) return null;
  const { walls, decks, frames } = bill.tables;
  const scene = over ? over.scene(builder) : builder;
  const floors = areas.floors;
  const levelOf = (f: JoineryFloor | null): number => (f ? floors.findIndex((x) => x.floor.key === f.key) : -1);

  // 유리벽의 부품은 유리벽으로만 센다
  const glassOf = (id: ExpressId): ExpressId => {
    if (fileOf(id)) return 0;
    for (let n = tree.nodeOf(id); n >= 0; n = tree.t.parent[n]!) if (tree.className(n) === 'IfcCurtainWall') return tree.t.ids[n]!;
    return 0;
  };
  const meshes = new Map(scene.meshes.map((m) => [m.id, m]));
  const glass = new Map<ExpressId, number[][]>();
  for (const [id, p] of scene.products) {
    const own = p.meshes.length ? glassOf(id) : 0;
    if (own) for (const m of p.meshes) ((mesh) => mesh && (glass.get(own) ?? glass.set(own, []).get(own)!).push([...finish(trianglesOf({ ...mesh, color: [0, 0, 0, 1] } as Mesh3d))]))(meshes.get(m));
  }
  const marks = new Map(bill.parts.map((p) => [p.id, p.mark]));
  const about = new Map<ExpressId, { mark: string; layers: Layer[] | null; way?: readonly [number, number, number]; spot?: readonly [number, number, number]; thick?: number; ceiling?: true; flat?: true }>();
  for (const k of walls.survey.kinds) for (const w of k.items) {
    const thick = w.gauge?.thick ?? k.thick;
    about.set(w.id, { mark: k.mark, layers: layersOf(w.fact, thick), ...(w.shape.way && !w.shape.way.either ? { way: w.shape.way.d, ...(w.shape.bent ? { spot: w.shape.way.p } : {}) } : {}), ...(thick === undefined ? {} : { thick }) });
  }
  for (const k of decks.survey.kinds) for (const d of k.items) about.set(d.id, { mark: k.mark, layers: layersOf(d.fact, d.shape.thick), ...(d.shape.top ? { way: [0, 0, d.shape.top === 'first' ? -1 : 1] as const } : {}), ...(d.shape.thick === undefined ? {} : { thick: d.shape.thick }), ...(k.role === 'ceiling' ? { ceiling: true as const } : {}), ...(k.skin ? { flat: true as const } : {}) });
  for (const k of frames.survey.kinds) for (const f of k.items) about.set(f.id, { mark: k.mark, layers: f.fact.materials.length === 1 ? [{ name: f.fact.materials[0]!, thick: NaN }] : null });
  const solids = bill.solids.filter((s) => !glassOf(s.id) && !s.lean);
  const bodies = solids.map((s): ThermBody => ((a) => ({
    kind: s.kind === 'footing' || s.kind === 'pile' || s.kind === 'stair' ? 'none' : s.kind, solids: s.solids, rank: RANKS[s.kind],
    ...(a?.thick === undefined ? {} : { thick: a.thick }), ...(a?.ceiling ? { ceiling: true as const } : {}), ...(a?.flat ? { flat: true as const } : {}),
  }))(about.get(s.id)));
  const pieces = solids.map((s): Piece => ((a) => ({ id: s.id, mark: a?.mark ?? marks.get(s.id) ?? '', layers: a?.layers ?? null, ...(a?.way ? { way: a.way } : {}), ...(a?.spot ? { spot: a.spot } : {}) }))(about.get(s.id)));
  const holes = [...joinery.survey.of].flatMap(([id, { kind, one }]): ThermParts['holes'] => {
    const [X, Y, Z] = one.frame as [number[], number[], number[]];
    const deep = one.box ? (one.box[4] + one.box[5]) / 2 : undefined;
    if (deep === undefined || !one.by || glassOf(id)) return [];
    const [x, z] = [(one.sized[0] + one.sized[2]) / 2, (one.sized[1] + one.sized[3]) / 2];
    return [{ id, mark: kind.mark, door: kind.door, rough: !!one.sides, at: [0, 1, 2].map((k) => X[k]! * x + Y[k]! * deep + Z[k]! * z) as [number, number, number], dir: Y as [number, number, number], w: one.w, h: one.h, sides: [X, Z] as unknown as NonNullable<ThermHole['sides']> }];
  });
  const north = northOf(index, { z: 0, shift: index.shift, toMetre: 1 });
  const shapes = rooms.rooms.flatMap((r) => {
    const level = levelOf(r.floor);
    if (level < 0 || !r.shape) return [];
    return [{ level, title: [r.fact.number, r.fact.name].filter(Boolean).join(' '), segs: shadowOf(r.shape) }];
  });
  return {
    bodies, pieces, holes, floors, rooms: shapes,
    glasses: [...glass].map(([id, l]) => ({ id, P: Float64Array.from(l.flat()), level: -1, lumps: l })),
    known: new Map(facts.conductivity.map((c) => [plainStuff(c.name), c.value])), damp: new Map(facts.vapour.map(({ name, ...v }) => [plainStuff(name), v])), said: new Map(facts.said.map((s) => [s.id, s])),
    shift: index.shift[2] ?? 0, north: north ?? [0, 1], sure: !!north, area: areas.area, mute: [...new Set([...areas.mute, ...bill.mute])],
  };
}

/** 넣은 값으로 잴 것 */
export function siteOf(parts: ThermParts, set: ThermSet): ThermSite {
  const { floors, bodies, holes, glasses, rooms } = parts;
  const near = (a: JoineryFloor, b: JoineryFloor): boolean => (a.house ?? '') === (b.house ?? '');
  // 외곽선이 없는 층(벽이 없는 지붕층)은 층으로 보지 않는다
  const real = floors.map((f) => f.why !== 'none');
  return {
    bodies, holes, glasses, ground: (set.ground ?? 0) - parts.shift, north: parts.north,
    levels: floors.map((f, i) => {
      const others = floors.map((o, k) => ({ k, z: o.floor.z })).filter(({ k }) => k !== i && real[k] && near(floors[k]!.floor, f.floor));
      const up = others.filter((o) => o.z > f.floor.z + STEP).sort((a, b) => a.z - b.z)[0];
      const down = others.filter((o) => o.z < f.floor.z - STEP).sort((a, b) => b.z - a.z)[0];
      const outer = f.lines[0];
      return {
        z: f.floor.z, top: up?.z ?? Infinity, up: up?.k ?? -1, down: down?.k ?? -1, outer: f.why ? (f.why === 'none' ? [] : null) : outer,
        ...((own) => ({ cool: own.filter((r) => namedIn(set.cool, r.title)).flatMap((r) => r.segs), warm: own.filter((r) => !namedIn(set.cool, r.title)).flatMap((r) => r.segs) }))(set.cool ? rooms.filter((r) => r.level === i) : []),
      };
    }),
  };
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(5e-3, 0.01 * b);
/** 잰 것을 부위로 묶고 열관류율을 낸다. 그만두었으면 null */
export async function thermsOf(parts: ThermParts, set: ThermSet, stopped: () => boolean, was?: ThermsFound): Promise<ThermsFound | null> {
  // 열전도율이나 한계만 바뀌었으면 다시 재지 않는다
  const same = was && was.parts === parts && was.set.cool === set.cool && was.set.ground === set.ground;
  const found = same ? was.found : await pacer(() => !stopped())(gaugeTherm(siteOf(parts, set)));
  if (!found || stopped()) return null;
  const kinds = new Map<string, ThermKind>();
  const rows = new Map<string, ThermRow>();
  const outer = new Set<ExpressId>();
  const { pieces, holes, glasses, said, known } = parts;
  for (const i of found.idle.bodies) outer.add(pieces[i]!.id);
  for (const i of found.idle.holes) outer.add(holes[i]!.id);
  for (const f of found.faces) {
    const [part, name, ids, layers] = ((): [Part, string, ExpressId[], Layer[] | null] => {
      if (f.part === 'window') return ((h) => [h.door ? 'door' : 'window', h.mark, [h.id], null] as [Part, string, ExpressId[], null])(holes[f.body]!);
      if (f.part === 'glass') return ((g) => ['glass', uiText('유리벽'), [g.id], null] as [Part, string, ExpressId[], null])(glasses[f.body]!);
      const stack = f.stack ?? [f.body];
      const own = stack.filter((x) => x >= 0).map((x) => pieces[x]!);
      const parted = stack.map((x) => (x < 0 ? [{ name: '', thick: 0 - x, air: true as const }] : pieces[x]!.layers));
      const flat = f.stack && parted.every((l) => l) ? parted.flatMap((l) => l!) : null;
      return [f.part, stack.map((x) => (x < 0 ? `${uiText('공기층')} ${Math.round(-x * 1000)}` : pieces[x]!.mark)).join(' + '), own.map((p) => p.id), flat && flat.every((l) => Number.isFinite(l.thick)) ? flat : null];
    })();
    for (const id of ids) if (f.cold !== 'cool') outer.add(id);
    const key = `${name}`;
    const at = `${part} ${f.cold} ${key}`;
    let kind = kinds.get(at);
    if (!kind) kinds.set(at, (kind = { key, name, part, cold: f.cold, layers, solved: { lacks: [] }, area: 0, told: [], ids: [] }));
    // 첫 조각이 뒤를 알 수 없던 자리(밖에 드러난 안벽의 끝)여도 부위의 켜는 아는 조각에서(107차 — 전에는 온 부위의 켜를 모른다고 했다)
    kind.layers ??= layers;
    kind.area += f.area;
    const u = said.get(ids[0]!)?.u;
    if (u !== undefined && !kind.told.some((t) => near(t, u))) kind.told.push(u);
    for (const id of ids) if (!kind.ids.includes(id)) kind.ids.push(id);
    const spot = `${at} ${f.level} ${f.way}`;
    const row = rows.get(spot) ?? { kind, level: f.level, way: f.way, area: 0, P: [] };
    rows.set(spot, row);
    row.area += f.area;
    for (const v of f.P) row.P.push(v);
  }
  for (const k of kinds.values()) k.solved = solve(k.layers, k, set, known, k.told.length === 1 ? k.told[0] : undefined);
  const about = new Map<ExpressId, string>([...pieces.map((p, i) => [p.id, parts.bodies[i]!.kind === 'wall' || parts.bodies[i]!.kind === 'roof' ? p.mark : ''] as const), ...holes.map((h) => [h.id, h.mark] as const)]);
  const split = [...said.values()].flatMap(({ id, outer: x }) => ((mark) => (mark && x !== undefined && x !== outer.has(id) ? [{ id, mark, said: x }] : []))(about.get(id)));
  const seams = new Map<string, ThermsFound['seams'][number]>();
  for (const s of found.seams) {
    const id = s.seam === 'frame' ? holes[s.body]!.id : pieces[s.body]!.id;
    const own = seams.get(`${s.seam} ${s.level}`) ?? { seam: s.seam, level: s.level, long: 0, ids: [] };
    seams.set(`${s.seam} ${s.level}`, own);
    own.long += s.long;
    if (!own.ids.includes(id)) own.ids.push(id);
  }
  return { parts, set, kinds: [...kinds.values()], rows: [...rows.values()], seams: [...seams.values()], found, split, cooled: set.cool ? parts.rooms.filter((r) => namedIn(set.cool, r.title)).map((r) => r.title) : [] };
}
