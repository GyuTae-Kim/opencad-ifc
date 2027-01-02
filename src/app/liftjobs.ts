/**
 * 양중 검토(127차): 들 부재를 모으고 저마다의 무게와 무게 중심을 낸 뒤, 크레인마다 정격 표와 견준다(순수 — DOM 없음). 부피와 재료와 켜의 자리는 물량 내역서(billjobs.ts)가 쓰는 질의(measure · solids)와 같은 것이고, 두 번 적은 것을 찾는 셈도 같다(twins.ts). 셈은 liftgauge.ts, 넣은 값은 liftbook.ts, 표와 그림은 liftsheet.ts.
 *
 * - 드는 것 하나: 모듈(IfcElementAssembly)에 든 것은 통째로, 그 밖에는 켜와 철근 같은 부품까지 품은 부재 하나다. 지붕 · 계단 · 경사로 · 커튼월은 이름뿐인 묶음으로 보아 그 아래의 것을 저마다 든다. 묶음을 풀어 부재마다 들 수도 있다(apart)
 * - 무게: 형상의 부피 × 재료의 단위 무게. 서로 파고든 자리를 빼지 않는다: 물량 내역서에서는 한 번만 세지만, 어느 쪽이 파였는지 모르므로 가볍게 보지 않는다. 둥근 것은 원을 나눈 만큼 가벼워지지 않게 0.04% 늘린다
 * - 파일에 적힌 무게(Qto의 NetWeight · GrossWeight)가 있으면 형상에서 낸 것과 나란히 적고 무거운 쪽으로 견준다. 사용자가 그 하나의 무게를 넣었으면 그것이다
 * - 모르는 것: 단위 무게를 모르는 재료, 형상이 닫히지 않아 부피가 없는 것, 무게를 적지 않은 설비(속이 빈 상자로 그린다). 하나라도 있으면 그 부재는 드는 것으로 세지 않는다. 아는 것만으로 이미 정격을 넘으면 못 드는 것이다
 * - 재료가 여럿인데 자리를 모르면 그 가운데 가장 무거운 것으로, 굽은 켜는 무게 중심이 두께의 반만큼 어긋날 수 있는 것으로 본다. 형상이 닫히지 않았는데 무게가 적힌 것은 상자의 어디든일 수 있다
 * - 무게만 적힌 설비의 무게 중심은 속이 고르다고 보아 형상의 한가운데다. 그렇다고 적는다(even)
 * - 128차: 야적장마다 쌓는 것을 나눠 넣으면 그 부재는 그곳에서만 잰다. 두 곳에 맞거나 이름이 틀린 야적장이면 어디에 있는지 모르므로 모든 곳에서 들 수 있어야 한다. 붐의 치수와 여유와 차례를 넣으면 길까지 보고(liftstage.ts), 놓을 수 있는 데를 넣으면 자리를 찾는다(liftplace.ts)
 * - 129차: 부재는 가장 넉넉히 드는 크레인의 것이고, 맡길 것을 넣으면 그 크레인으로만 답한다. 여러 대로 나누기를 켜면 놓을 수 있는 데에서 자리들을 고르고(liftcrew.ts), 그 자리마다 모든 부재를 처음부터 다시 재어 나눈다. 함께 서 있다고 한 크레인은 서로 겹치는지와 붐이 닿을 수 있는지를 본다
 * - 결정(2027-01-01): 무거운 쪽으로 견주는 것, 지붕과 계단을 풀어 드는 것은 스스로 정했다
 * - 일의 양: 드는 것들의 형상 한 번, 부재 × 크레인 × 표
 */
import { AIR_LAYER, type ExpressId, type LapSolid, type ShapeQuantity, type StandFact, UNNAMED_LAYER } from '../contracts';
import { plain, wordsOf } from './checkbook';
import { type Counted, type CutHost, floorsBy } from './cutjobs';
import { pacer } from './dxf';
import type { JoineryFloor } from './joinery';
import { shadowOf } from './areajobs';
import { type BodyRow, type BoomRow, type CraneRow, chartsFor, type LiftLack, type LiftSet, lacksOf, type SwingLack, swingLacks, unitFor, type WeightRow } from './liftbook';
import { type Bulk, bulkBelow, bulkOf, type LiftLoad, type LiftPost, type LiftState, type LiftTry, type LiftYard, better, type Looker, type P2, sumBulk, tryPost, type V3 } from './liftgauge';
import { crewOf, type CrewKind, type MissWhy, pairsOf, type Sweeper, type SweepPair } from './liftcrew';
import { type Arena, boomPart, column, hopOf, meetsOf, partsOf } from './liftmeet';
import { halfOf } from './liftpath';
import { type Block, type Place, placeIn, type Seated, seatIn, type SeatWhy, type Stand, type Zone } from './liftplace';
import { stagesOf, SwingDesk } from './liftstage';
import { areaOf, loopsIn, outlineOf, type Segs, segsOf } from './planarea';
import { type CutElement, drawnId, fileOf, ownId, planElements, toEnd } from './plancut';
import type { TreeModel } from './tree';
import { turnOf } from './turns';
import { laps } from './twins';

const SPATIAL = /^Ifc(Project|Site|Building|BuildingStorey|Space|SpatialZone|External.*|Facility|FacilityPart|Bridge|Road|Railway|MarineFacility)$/;
/** 들 것이 아닌 것 */
const NEVER = /^Ifc(Opening|Voiding|Virtual|Annotation|Grid|Geographic|Earthworks|Port|DistributionPort|Alignment|Referent|PositioningElement|LinearElement|SurfaceFeature|Projection)/;
/** 이름뿐인 묶음 */
const LOOSE = /^Ifc(Roof|Stair|Ramp|CurtainWall)$/;
const MODULE = /^IfcElementAssembly$/;
/** 형상이 곧 재료인 것: 설비와 가구는 겉만 그린다 */
const SOLID = /^Ifc(Wall|Slab|Roof|Covering|Column|Beam|Member|Plate|CurtainWall|Footing|Pile|Railing|Stair|Ramp|Chimney|ShadingDevice|Building(Element|ElementPart|ElementProxy)|Reinforc|Tendon|Fastener|MechanicalFastener|DiscreteAccessory|Bearing|Course|Kerb|Pavement|Rail|TrackElement|DeepFoundation|CaissonFoundation|BuiltElement)/;
/** 갈래의 말(다섯 언어): 이 말이면 이름이 아니라 종류로 본다 */
const KINDS: readonly (readonly [RegExp, RegExp])[] = [
  [/^(기둥|columns?|stützen?|säulen?|柱)$/, /^IfcColumn/], [/^(보|beams?|träger|balken|梁)$/, /^IfcBeam/], [/^(벽|벽체|walls?|wände?|wand|壁|墙|牆)$/, /^Ifc(Wall|CurtainWall)/],
  [/^(바닥|바닥판|슬래브|slabs?|decken?|bodenplatten?|スラブ|床|楼板|樓板)$/, /^IfcSlab/], [/^(계단|stairs?|treppen?|階段|楼梯|樓梯)$/, /^IfcStair/], [/^(기초|footings?|foundations?|fundamente?|基礎|基础)$/, /^IfcFooting/],
  [/^(모듈|묶음|assembl(y|ies)|modules?|baugruppen?|モジュール|模块|組件|组件)$/, MODULE], [/^(부재|형재|members?|stäbe?|部材|杆件)$/, /^IfcMember/], [/^(판재|plates?|platten?|プレート|板件)$/, /^IfcPlate/],
  [/^(설비|기기|장비|equipment|geräte?|設備|機器|设备)$/, /^Ifc(Energy|Flow(MovingDevice|Controller|StorageDevice|TreatmentDevice)|Unitary|Boiler|Chiller|Cooling|Pump|Fan|Tank|Transformer|Electric|Engine|Compressor|Condenser|Evaporat|HeatExchanger|AirToAir|Burner|Humidifier|SolarDevice|TransportElement)/],
];

/** 형상을 가진 것 하나 */
interface Leaf {
  id: ExpressId;
  cls: string;
  solid: LapSolid;
  amount: ShapeQuantity | undefined;
  /** 전체와 부품이 모두 형상을 가졌다: 전체로 센다 */
  within: boolean;
}
/** 무게를 모르는 까닭: 형상 · 재료의 단위 무게 · 적지 않은 설비 */
export type BlankWhy = 'shape' | 'stuff' | 'bare';
export interface LiftBlank {
  id: ExpressId;
  why: BlankWhy;
  stuff?: string;
}
/** 드는 것 하나 */
interface Unit {
  id: ExpressId;
  name: string;
  cls: string;
  words: string;
  floor: JoineryFloor | null;
  /** 형상을 가진 것들 */
  leaves: ExpressId[];
  /** 그것과 그 아래 모두 */
  all: ExpressId[];
}
export interface LiftSite {
  units: { whole: Unit[]; apart: Unit[] };
  facts: ReadonlyMap<ExpressId, StandFact>;
  boxes: ReadonlyMap<ExpressId, ArrayLike<number>>;
  /** 형상을 가진 모든 것: 평면에 그린다 */
  elements: readonly CutElement[];
  floorOf: (id: ExpressId) => JoineryFloor | null;
  classOf: (id: ExpressId) => string;
  nameOf: (id: ExpressId) => string;
  told: ReadonlyMap<ExpressId, number>;
  density: ReadonlyMap<string, number>;
  /** 형상이 없어 무엇인지 모르는 것의 수 */
  bare: ReadonlySet<ExpressId>;
  mute: readonly string[];
  /** 한 번 잰 것 */
  leaves: Map<ExpressId, Leaf>;
  /** 공정표의 일마다의 부재. 물었을 때만 */
  tasks?: { name: string; ids: ReadonlySet<ExpressId> }[];
  kin: (id: ExpressId) => readonly ExpressId[];
  /** 부재마다의 세모들과 위에서 본 그림자(128차). 쓸 때 만든다 */
  tris: Map<ExpressId, Float64Array>;
  shades: Map<ExpressId, Segs>;
}
export interface LiftPiece {
  no: string;
  id: ExpressId;
  name: string;
  type: string;
  cls: string;
  floor: JoineryFloor | null;
  /** 품은 것의 수(형상을 가진 것) */
  count: number;
  /** 놓인 자리의 밑과 위(장면 m) */
  low: number;
  top: number;
  cg: V3;
  /** 무게 중심이 수평으로 어긋날 수 있는 만큼 */
  slack: number;
  /** 견줄 무게(kg). 모르면 없다 */
  kg?: number;
  /** 형상에서 낸 것 · 파일에 적힌 것 · 사용자가 넣은 것 */
  drawn?: number;
  told?: number;
  given?: number;
  /** 아는 것만 더한 것 */
  least: number;
  blank: LiftBlank[];
  /** 무게 중심을 형상의 한가운데로 본 것이 들었다 */
  even?: true;
}
export interface LiftResult {
  piece: LiftPiece;
  /** 무게를 모르면 blind. 표에 댈 크레인이 없으면 best가 없다 */
  state: LiftState | 'blind';
  best?: LiftTry;
  /** 크레인마다 가장 나은 것(넣은 차례) */
  tries: LiftTry[];
  /** 들지 못할 때: 넣은 다른 자리로 옮기면 되는 크레인 */
  moves: { crane: string; to: string; try: LiftTry }[];
}
export interface LiftsFound {
  site: LiftSite;
  set: LiftSet;
  lacks: LiftLack[];
  results: LiftResult[];
  cranes: { row: CraneRow; post: LiftPost; lost: string[] }[];
  yards: readonly LiftYard[];
  /** 단위 무게를 모르는 재료와 그것이 든 부재의 수 */
  stuffs: { stuff: string; count: number }[];
  /** 셈에 쓴 재료마다의 단위 무게(kg/m³)와, 파일에 적힌 것인지 */
  dense: Map<string, { kg: number; file: boolean }>;
  /** 두 번 적혀 한 번만 든 것 */
  twins: number;
  /** 쓰이지 않은 무게의 줄 */
  idle: WeightRow[];
  /** 맞는 일이 없는 공정표의 말 */
  lostTasks: string[];
  bare: number;
  /** 쌓아 두는 곳에 없는 이름과, 맞는 부재가 없는 쌓는 것의 줄(128차) */
  lostYards: string[];
  idleStores: string[];
  /** 붐이 이미 선 것에 닿는지 본 것. 보지 않았으면 비운 것(128차) */
  desk?: SwingDesk;
  swingLacks: SwingLack[];
  /** 크레인마다 차지하는 크기가 걸리는지(넣은 차례). 크기를 넣지 않은 것은 없다 */
  seats: (Seated | undefined)[];
  /** 크레인마다 찾은 자리. 찾지 않았으면 없다 */
  places?: LiftPlace[];
  /** 여러 대로 나눈 것(129차). 나누지 않았으면 없다 */
  crew?: LiftCrew;
  /** 함께 서 있다고 넣은 크레인끼리. 그렇게 넣지 않았으면 없다 */
  pairs?: SweepPair[];
  /** 없는 크레인에 맡긴 줄의 이름과, 맞는 부재가 없는 맡길 것의 줄(129차) */
  lostHands: string[];
  idleHands: string[];
}
/** 나눈 크레인 하나 */
export interface LiftMate {
  name: string;
  /** 같은 정격 표와 크기를 쓰는 크레인의 줄 */
  crane: string;
  post: LiftPost;
  zone: Zone;
  angle?: number;
  body?: BodyRow;
  /** 맡은 것들: 드는 차례가 아니라 번호의 차례 */
  own: { piece: LiftPiece; try: LiftTry }[];
  /** 이 대만 들 수 있는 것의 수 */
  only: number;
}
export interface LiftMissed {
  piece: LiftPiece;
  why: MissWhy;
  need?: number;
  have?: number;
  seat?: SeatWhy;
  /** 길이 막힌 것 */
  try?: LiftTry;
}
export interface LiftCrew {
  mates: LiftMate[];
  missed: LiftMissed[];
  /** 무게를 아는 들 것의 수와, 무게를 몰라 넣지 않은 것의 수 */
  total: number;
  blind: number;
  least: number;
  apart: LiftPiece[];
  step: number;
  looked: boolean;
  /** 차례로 쓰는 것으로 보았으면 견주지 않는다 */
  pairs: SweepPair[] | null;
}
export interface LiftPlace {
  crane: string;
  best: Place | null;
  /** 들지 못하는 것들과, 무게를 몰라 세지 않은 것의 수 */
  missed: LiftPiece[];
  total: number;
  blind: number;
  /** 나눠 본 칸(m)과 놓을 수 있던 자리의 수 */
  step: number;
  seats: number;
  /** 길까지 보았는지 */
  looked: boolean;
}

/** 들 것들을 모은다. 숨기기 · 격리와 상관없다. 그만두었거나 해석이 멈췄으면 null */
export async function liftSite(host: CutHost, stopped: () => boolean): Promise<LiftSite | null> {
  const over = host.over?.names.length ? host.over : undefined;
  type Asked = Pick<CutHost['client'], 'query'>;
  const far = over?.piercing(host.index.shift) ?? [];
  const trees: TreeModel[] = [host.tree, ...far.map((f) => f.tree as TreeModel)];
  const files = [host.client as Asked, ...far.map((f) => f.client as unknown as Asked)];
  const [lists, mine, theirs, hefts, others] = await Promise.all([
    Promise.all(files.map((c) => c.query<StandFact[]>({ q: 'stands' }).catch(() => null))),
    host.client.densities().catch(() => []), over ? over.densities() : [], host.client.weights().catch(() => null), over ? over.weights() : [],
  ]);
  if (!lists[0] || stopped()) return null;
  const facts = new Map(lists.flatMap((l, f) => (l ?? []).map((x) => [drawnId(f, x.id), x] as const)));
  const at = (id: ExpressId): [TreeModel, number] => ((t) => [t, t.nodeOf(ownId(id))])(trees[fileOf(id)]!);
  const classOf = (id: ExpressId): string => (([t, n]) => (n < 0 ? '' : t.className(n)))(at(id));
  const nameOf = (id: ExpressId): string => (([t, n]) => (n < 0 ? '' : (t.t.names[n] ?? '')))(at(id));
  const kin = (id: ExpressId): readonly ExpressId[] => (([t, n]) => (n < 0 ? [id] : t.subtreeIds(n).map((x) => drawnId(fileOf(id), x))))(at(id));
  const scene = over ? over.scene(host.builder) : host.builder;
  const floorOf = floorsBy(host, over);
  const boxes = new Map<ExpressId, ArrayLike<number>>();
  const bare = new Set<ExpressId>();
  const seats = { whole: new Map<ExpressId, ExpressId[]>(), apart: new Map<ExpressId, ExpressId[]>() };
  const elements = planElements(scene.products, scene.meshes, () => true, classOf).filter((el) => !el.empty && el.bbox);
  for (const el of elements) if (!NEVER.test(el.layer) && !SPATIAL.test(el.layer)) boxes.set(el.id, el.bbox!);
  for (const id of boxes.keys()) {
    const [t, n] = at(id);
    if (n < 0) continue;
    const chain: number[] = [];
    for (let k = n; k >= 0 && !SPATIAL.test(t.className(k)); k = t.t.parent[k]!) chain.push(k);
    const own = (k: number): ExpressId => drawnId(fileOf(id), t.t.ids[k]!);
    // 가장 위의 모듈. 없으면 이름뿐인 묶음의 바로 아래까지
    const module = chain.reduce((m, k) => (MODULE.test(t.className(k)) ? k : m), -1);
    const stop = chain.findIndex((k, i) => i > 0 && (LOOSE.test(t.className(k)) || MODULE.test(t.className(k))));
    const alone = stop < 0 ? chain.at(-1)! : chain[stop - 1]!;
    for (const [to, k] of [[seats.whole, module < 0 ? alone : module], [seats.apart, alone]] as const) ((u) => (to.get(u) ?? to.set(u, []).get(u)!).push(id))(own(k));
  }
  const unitsOf = (m: ReadonlyMap<ExpressId, ExpressId[]>): Unit[] => [...m].map(([id, leaves]): Unit => {
    const cls = classOf(id);
    const name = nameOf(id);
    const all = [...kin(id)];
    for (const x of all) if (!boxes.has(x) && !kin(x).some((y) => boxes.has(y)) && SOLID.test(classOf(x))) bare.add(x);
    return { id, name, cls, words: [name, cls, ...(facts.get(id)?.words ?? [])].join(' '), floor: floorOf(id), leaves, all };
  });
  const units = { whole: unitsOf(seats.whole), apart: unitsOf(seats.apart) };
  // 형상이 없는 부재는 들 것에 나오지 않는다: 수를 말한다
  for (const id of facts.keys()) if (SOLID.test(classOf(id)) && !kin(id).some((x) => boxes.has(x)) && !LOOSE.test(classOf(id))) bare.add(id);
  const density = new Map<string, number>();
  for (const d of [mine, ...theirs]) for (const { name, density: v } of d ?? []) ((k) => !density.has(k) && density.set(k, v))(plain(name));
  return {
    units, facts, boxes, elements, floorOf, classOf, nameOf, kin, density, bare, leaves: new Map(), tris: new Map(), shades: new Map(),
    told: new Map([hefts, ...others].flatMap((w) => w?.list ?? []).map((w) => [w.id, w.kg])),
    mute: over ? over.names.filter((_, i) => !lists[i + 1]) : [],
  };
}

/** 고른 것을 위에서 본 둘레와 윗면의 높이(장면 m — 128차). 크레인을 놓을 수 있는 데의 줄로 더한다. 떨어진 것이 여럿이면 가장 넓은 것 */
export function rimOf(site: LiftSite, picked: readonly ExpressId[]): { z: number; ring: P2[] } | null {
  const shapes = new Map(site.elements.map((e) => [e.id, e]));
  // 대지처럼 제 형상이 있는 것은 그것만: 그 아래에 건물이 모두 든다
  const own = picked.flatMap((id) => (shapes.has(id) ? [id] : site.kin(id).filter((x) => shapes.has(x)))).map((id) => shapes.get(id)!);
  const segs = own.flatMap((e) => shadowOf(e));
  const rim = segs.length ? toEnd(outlineOf([segs], (has) => has(0))) : null;
  const ring = (rim ? loopsIn(rim) : []).reduce<number[] | null>((m, l) => (!m || areaOf(segsOf(l)) > areaOf(segsOf(m)) ? l : m), null);
  return ring && ring.length >= 6 ? { z: own.reduce((m, e) => Math.max(m, e.bbox![5]!), -Infinity), ring: Array.from({ length: ring.length / 2 }, (_, i): P2 => [ring[2 * i]!, ring[2 * i + 1]!]) } : null;
}

/** 적은 말에 맞는지. 갈래의 말이면 종류로, 아니면 이름과 형식에 든 글로 */
const fits = (words: readonly string[], own: string, cls: string): boolean => words.some((w) => w === '*' || ((k) => (k ? k[1].test(cls) : own.includes(w)))(KINDS.find(([r]) => r.test(w))));

/** 아직 재지 않은 것들의 부피와 형상을 묻는다. 전체와 부품을 가리려면 한꺼번에 물어야 한다 */
async function measured(host: CutHost, site: LiftSite, ids: readonly ExpressId[], stopped: () => boolean): Promise<boolean> {
  const over = host.over?.names.length ? host.over : undefined;
  const MOST = 64;
  for (let file = 0; file <= (over?.names.length ?? 0); file++) {
    const own = ids.filter((id) => fileOf(id) === file && !site.leaves.has(id));
    if (!own.length) continue;
    const ask = Uint32Array.from(own, ownId);
    const amounts = await (file ? over!.measure(ask, file, { stopped }) : host.client.measure(ask, { stopped })).catch(() => null);
    const solids: LapSolid[] = [];
    for (let i = 0; amounts && i < ask.length; i += MOST) {
      const got = await (file ? over!.solids(ask.slice(i, i + MOST), file, { stopped }) : host.client.solids(ask.slice(i, i + MOST), { stopped })).catch(() => null);
      if (stopped() || !got) break;
      for (const s of got) solids.push(s);
    }
    if (stopped() || (!file && solids.length < own.length)) return false;
    own.forEach((id, i) => site.leaves.set(id, { id, cls: site.classOf(id), amount: amounts?.[i], solid: solids[i] ?? { why: '-', solids: [], at: [0, 0, 0] }, within: !!amounts?.[i]?.within?.includes('volume') }));
  }
  return true;
}

/** 무게와 무게 중심. slack은 수평으로 어긋날 수 있는 만큼 */
interface Mass {
  kg: number;
  cg: V3;
  slack: number;
}
const centre = (b: ArrayLike<number>): V3 => [(b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2, (b[2]! + b[5]!) / 2];
const addMass = (l: readonly Mass[]): Mass => ((kg) => ({ kg, cg: [0, 1, 2].map((k) => l.reduce((s, m) => s + m.cg[k]! * m.kg, 0) / (kg || 1)) as V3, slack: l.reduce((s, m) => s + m.slack * m.kg, 0) / (kg || 1) }))(l.reduce((s, m) => s + m.kg, 0));

/** 형상 하나의 무게. 재료의 단위 무게를 모르면 그 이름들 */
function massOf({ solid, amount }: Leaf, box: ArrayLike<number>, denseOf: (stuff: string) => number | undefined): Mass | { blank: BlankWhy; stuffs: string[] } {
  const volume = amount?.values.find((v) => v.key === 'volume')?.si;
  if (solid.why || !solid.solids.length || !(volume! > 0)) return { blank: 'shape', stuffs: [] };
  const lumps = solid.solids.map((P) => bulkOf(P));
  const whole = sumBulk(lumps);
  if (!(whole.v > 0)) return { blank: 'shape', stuffs: [] };
  // 물량의 부피는 원을 128토막으로 나눠 0.04%까지 작다(worker/quantity.ts ROUND). 무게는 그만큼 가볍게 보지 않는다
  const bulk = Math.max(volume!, whole.v) * (curved(solid.solids) ? 1 + ((2 * Math.PI) / 128) ** 2 / 6 : 1);
  const scale = bulk / whole.v;
  const seat = (b: Bulk): V3 => [0, 1, 2].map((k) => b.m[k]! / (b.v || 1) + solid.at[k]!) as V3;
  const parts = solid.parts ?? [];
  const missing = new Set<string>();
  /** 켜의 이름마다. 공기층은 무게가 없다 */
  const dense = (p: { name: string; word?: true } | undefined): number => {
    if (p?.word && p.name === AIR_LAYER) return 0;
    const stuff = !p || (p.word && p.name !== UNNAMED_LAYER) || p.name === UNNAMED_LAYER ? '' : p.name;
    const v = denseOf(stuff);
    if (v === undefined) missing.add(stuff);
    return v ?? 0;
  };
  const made = (l: readonly Mass[]): ReturnType<typeof massOf> => (missing.size ? { blank: 'stuff', stuffs: [...missing] } : addMass(l));
  const { cuts } = solid;
  if (cuts && !('rows' in cuts) && parts.length === cuts.at.length + 1) {
    const below = cuts.at.map((c) => sumBulk(solid.solids.map((P) => bulkBelow(P, [...cuts.n], c))));
    const steps = [...below, whole];
    return made(steps.map((b, i): Mass => {
      const was = steps[i - 1] ?? { v: 0, m: [0, 0, 0] };
      const own: Bulk = { v: b.v - was.v, m: [0, 1, 2].map((k) => b.m[k]! - was.m[k]!) as V3 };
      return { kg: Math.max(0, own.v) * scale * dense(parts[i]), cg: own.v > 1e-12 ? seat(own) : seat(whole), slack: 0 };
    }));
  }
  if (solid.of && solid.of.length === lumps.length && parts.length) return made(lumps.map((b, i) => ({ kg: b.v * scale * dense(parts[solid.of![i]!]), cg: seat(b), slack: 0 })));
  const shares = amount!.split?.shares ?? [];
  const sum = shares.reduce((s, x) => s + x.volume, 0);
  if (shares.length > 1 && sum > 0) {
    // 켜의 자리를 평면으로 적지 못한 것(굽은 벽): 몫은 알지만 무게 중심이 켜의 쪽으로 치우친다
    const thick = parts.reduce((s, p) => s + (p.thick ?? 0), 0);
    return made([{ kg: shares.reduce((s, x) => s + (x.volume / sum) * bulk * dense(x), 0), cg: seat(whole), slack: thick > 0 ? thick / 2 : spread(box) }]);
  }
  // 재료가 여럿인데 몫을 모르면 가장 무거운 것으로
  const names = shares.length ? shares : parts.length ? parts : [undefined];
  const heavy = names.map(dense).reduce((a, b) => Math.max(a, b), 0);
  return made([{ kg: bulk * heavy, cg: seat(whole), slack: names.length > 1 ? spread(box) : 0 }]);
}
/** 면의 방향이 열둘을 넘는지: 원을 나눈 것이다(스무 모인 기둥도 그렇게 본다 — 0.04% 무거울 뿐이다) */
function curved(solids: readonly Float64Array[]): boolean {
  const ways = new Set<string>();
  for (const P of solids) for (let o = 0; o + 8 < P.length; o += 9) {
    const [ax, ay, az, bx, by, bz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
    const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const l = Math.hypot(...n);
    if (!(l > 1e-9)) continue;
    ways.add(n.map((v) => Math.round((v / l) * 1e3)).join());
    if (ways.size > 12) return true;
  }
  return false;
}
/** 상자의 가운데에서 가장 먼 귀까지(수평) */
const spread = (b: ArrayLike<number>): number => Math.hypot(b[3]! - b[0]!, b[4]! - b[1]!) / 2;

/** 넣은 값으로 셈한다 */
export async function liftsOf(host: CutHost, site: LiftSite, set: LiftSet, stopped: () => boolean, counted: Counted): Promise<LiftsFound | null> {
  const lacks = lacksOf(set);
  const [dx, dy, dz] = [host.index.shift[0]!, host.index.shift[1]!, host.index.shift[2] ?? 0];
  const cranes = (set.cranes ?? []).map((row) => ((c) => ({ row, post: { name: row.name, at: [row.x - dx, row.y - dy] as const, z: row.z - dz, charts: c.list }, lost: c.lost }))(chartsFor(set, row)));
  const yards = (set.yards ?? []).map((y): LiftYard => ({ name: y.name, box: [y.x - dx, y.y - dy, (y.x1 ?? y.x) - dx, (y.y1 ?? y.y) - dy] }));
  const out: LiftsFound = { site, set, lacks, results: [], cranes, yards, stuffs: [], dense: new Map(), twins: 0, idle: [], lostTasks: [], bare: site.bare.size, lostYards: [], idleStores: [], lostHands: [], idleHands: [], swingLacks: swingLacks(set), seats: [] };
  // 무게를 낼 것이 하나도 없으면 그것도 빈 것이다
  if (!set.stuffs && !set.each && !site.density.size && !site.told.size) lacks.push('weight');
  if (lacks.length) return out;
  // ───────── 들 것 ─────────
  const words = set.what!.trim() === '*' ? ['*'] : wordsOf(set.what!);
  const [leave, floors, tasks] = [wordsOf(set.leave ?? ''), wordsOf(set.floors ?? ''), wordsOf(set.task ?? '')];
  let due: Set<ExpressId> | null = null;
  if (tasks.length) {
    if (!site.tasks) {
      const plan = await (await import('./plandlg')).planNow(host, counted, stopped);
      if (!plan || stopped()) return null;
      site.tasks = plan.plan.tasks.map((t) => ({ name: plain(t.name), ids: new Set(plan.of.get(t.id) ?? []) }));
    }
    due = new Set(site.tasks.filter((t) => tasks.some((w) => t.name.includes(w))).flatMap((t) => [...t.ids]));
    out.lostTasks = tasks.filter((w) => !site.tasks!.some((t) => t.name.includes(w)));
  }
  const textOf = (id: ExpressId): string => plain([site.nameOf(id), site.classOf(id), ...(site.facts.get(id)?.words ?? [])].join(' '));
  const units = site.units[set.apart ? 'apart' : 'whole'].filter((u) => {
    if (leave.length && fits(leave, plain(u.words), u.cls)) return false;
    if (floors.length && !(u.floor && floors.some((w) => plain(u.floor!.name).includes(w)))) return false;
    if (due && !u.all.some((id) => due!.has(id))) return false;
    return fits(words, plain(u.words), u.cls) || u.leaves.some((id) => fits(words, textOf(id), site.classOf(id)));
  });
  if (!(await measured(host, site, units.flatMap((u) => u.leaves), stopped))) return null;
  const rootsOf = (u: Unit): Leaf[] => u.leaves.map((id) => site.leaves.get(id)!).filter((l) => !l.within);
  // ───────── 두 번 적은 것 ─────────
  const roots = units.flatMap((u) => rootsOf(u).filter((l) => !l.solid.why && l.solid.solids.length));
  const turn = await turnOf(host, roots.map((l) => l.id));
  // 모듈에 든 것이 따로 또 적혀 있으면 모듈의 것을 남긴다: 빼면 모듈이 가벼워진다
  const size = new Map(units.flatMap((u) => u.leaves.map((id) => [id, u.leaves.length] as const)));
  const met = await pacer(() => !stopped())(laps(roots.map(({ id, solid }) => ({ id, shape: solid })), (a, b) => size.get(b)! - size.get(a)! || turn(a, b)));
  if (!met) return null;
  const kept = units.filter((u) => ((l) => !l.length || l.some((x) => !met.gone.has(x.id)))(rootsOf(u)));
  out.twins = units.length - kept.length;
  // ───────── 무게 ─────────
  const used = new Set<WeightRow>();
  const rowOf = (rows: readonly WeightRow[] | undefined, own: string, cls: string): WeightRow | undefined => ((r) => (r && used.add(r), r))(rows?.find((r) => fits(r.what.trim() === '*' ? ['*'] : wordsOf(r.what), own, cls)));
  const denseOf = (stuff: string): number | undefined => {
    const key = plain(stuff);
    const row = set.stuffs?.find((r) => r.what.trim() === '*' || (!!key && wordsOf(r.what).some((w) => key.includes(w))));
    const kg = row?.kg ?? (key ? site.density.get(key) : undefined);
    if (row) used.add(row);
    if (kg !== undefined) out.dense.set(stuff, { kg, file: !row });
    return kg;
  };
  const blanks = new Map<string, Set<ExpressId>>();
  const steps = function* (): Generator<undefined, LiftPiece[]> {
    const pieces: LiftPiece[] = [];
    for (const u of kept) {
      yield;
      const box = u.leaves.map((id) => site.boxes.get(id)!).reduce<number[]>((m, b) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, b[k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
      const blank: LiftBlank[] = [];
      let even = false;
      /** 잰 것 하나씩: 견줄 무게, 형상에서 낸 것, 적힌 것 */
      const seen: { mass: Mass | null; drawn?: number | undefined; told?: number | undefined; share: Mass }[] = [];
      const look = (leaf: Leaf): void => {
        const own = site.boxes.get(leaf.id)!;
        const bulk = leaf.solid.solids.length ? sumBulk(leaf.solid.solids.map((P) => bulkOf(P))) : null;
        const mid: V3 = bulk && bulk.v > 0 ? ([0, 1, 2].map((k) => bulk.m[k]! / bulk.v + leaf.solid.at[k]!) as V3) : centre(own);
        /** 무게를 모르는 것의 자리: 부피만큼 */
        const share: Mass = { kg: bulk && bulk.v > 0 ? bulk.v : Math.max(1e-9, (own[3]! - own[0]!) * (own[4]! - own[1]!) * (own[5]! - own[2]!)), cg: mid, slack: bulk && bulk.v > 0 ? 0 : spread(own) };
        const row = leaf.id === u.id ? undefined : rowOf(set.each, textOf(leaf.id), leaf.cls);
        const told = site.told.get(leaf.id);
        const got = SOLID.test(leaf.cls) ? massOf(leaf, own, denseOf) : ({ blank: 'bare', stuffs: [] } as const);
        const drawn = 'kg' in got ? got : null;
        const kids = drawn || !('blank' in got) || got.blank !== 'stuff' ? [] : u.leaves.map((id) => site.leaves.get(id)!).filter((x) => x.within && x.id !== leaf.id && site.kin(leaf.id).includes(x.id));
        // 재질을 적지 않고 부품으로 나눈 것은 부품의 재료로
        if (!row && told === undefined && kids.length && kids.every((x) => SOLID.test(x.cls) && 'kg' in massOf(x, site.boxes.get(x.id)!, denseOf))) return kids.forEach(look);
        if (row) return void seen.push({ mass: { ...(drawn ?? share), kg: row.kg }, drawn: drawn?.kg, told, share });
        if (told !== undefined) {
          if (!drawn) even = true;
          return void seen.push({ mass: { ...(drawn ?? share), kg: Math.max(told, drawn?.kg ?? 0) }, drawn: drawn?.kg, told, share });
        }
        if (drawn) return void seen.push({ mass: drawn, drawn: drawn.kg, share });
        const { blank: why, stuffs } = got as { blank: BlankWhy; stuffs: string[] };
        for (const stuff of stuffs.length ? stuffs : [undefined]) blank.push({ id: leaf.id, why, ...(stuff === undefined ? {} : { stuff }) });
        seen.push({ mass: null, share });
      };
      for (const l of rootsOf(u)) look(l);
      // 모듈에 든 것 가운데 형상이 없는 부재
      for (const id of u.all) if (site.bare.has(id) && id !== u.id) ((kg) => (kg === undefined ? blank.push({ id, why: 'shape' }) : seen.push({ mass: { kg, cg: centre(box), slack: spread(box) }, told: kg, share: { kg: 1e-9, cg: centre(box), slack: 0 } })))(rowOf(set.each, textOf(id), site.classOf(id))?.kg ?? site.told.get(id));
      const masses = seen.flatMap((x) => (x.mass ? [x.mass] : []));
      const sum = addMass(masses);
      const mine = rowOf(set.each, plain(u.words), u.cls);
      const group = u.leaves.length !== 1 || u.leaves[0] !== u.id ? site.told.get(u.id) : undefined;
      const full = !blank.length && masses.length > 0;
      // 무게를 통째로 적었는데 속을 다 모르면 형상의 한가운데
      const spot = full ? sum : addMass(seen.map((x) => x.share));
      if (!full && (mine || group !== undefined)) even = true;
      const kg = mine ? mine.kg : full ? Math.max(sum.kg, group ?? 0) : group === undefined ? undefined : Math.max(group, sum.kg);
      const [drawn, told] = [seen.length && seen.every((x) => x.drawn !== undefined) && !blank.length ? seen.reduce((s, x) => s + x.drawn!, 0) : undefined, group ?? (seen.length && seen.every((x) => x.told !== undefined) ? seen.reduce((s, x) => s + x.told!, 0) : undefined)];
      if (kg === undefined) for (const b of blank) if (b.why === 'stuff') (blanks.get(b.stuff!) ?? blanks.set(b.stuff!, new Set()).get(b.stuff!)!).add(u.id);
      pieces.push({
        no: '', id: u.id, name: u.name, type: site.facts.get(u.id)?.words[0] ?? '', cls: u.cls, floor: u.floor, count: u.leaves.length, low: box[2]!, top: box[5]!, cg: spot.cg, slack: spot.slack,
        ...(kg === undefined ? {} : { kg }), ...(drawn === undefined ? {} : { drawn }), ...(told === undefined ? {} : { told }), ...(mine ? { given: mine.kg } : {}), least: sum.kg, blank: kg === undefined ? blank : [], ...(even ? { even: true as const } : {}),
      });
    }
    return pieces;
  };
  const pieces = await pacer(() => !stopped())(steps());
  if (!pieces) return null;
  pieces.sort((a, b) => (a.floor?.z ?? Infinity) - (b.floor?.z ?? Infinity) || (a.floor?.key ?? '').localeCompare(b.floor?.key ?? '') || a.name.localeCompare(b.name, 'en', { numeric: true }) || a.id - b.id);
  pieces.forEach((p, i) => (p.no = `P${i + 1}`));
  out.stuffs = [...blanks].map(([stuff, ids]) => ({ stuff, count: ids.size })).sort((a, b) => b.count - a.count || a.stuff.localeCompare(b.stuff));
  out.idle = [...(set.stuffs ?? []), ...(set.each ?? [])].filter((r) => !used.has(r));
  // ───────── 크레인마다 ─────────
  const rule = { use: set.use!, sling: set.sling, clear: set.clear, over: set.over === undefined ? undefined : set.over - dz };
  const ready = cranes.filter((c) => c.post.charts.length);
  // 야적장마다 쌓는 것
  const stores = set.noYard ? [] : (set.stores ?? []).map((r) => ({ row: r, words: r.what.trim() === '*' ? ['*'] : wordsOf(r.what), yard: yards.find((y) => plain(y.name) === plain(r.yard)), used: false }));
  out.lostYards = [...new Set(stores.filter((r) => !r.yard).map((r) => r.row.yard))];
  const unitOf = new Map(kept.map((u) => [u.id, u]));
  const from = new Map(pieces.map((p) => {
    const u = unitOf.get(p.id)!;
    const own = stores.filter((r) => fits(r.words, plain(u.words), u.cls) && ((r.used = true), true));
    const at = own.some((r) => !r.yard) ? yards : [...new Set(own.map((r) => r.yard!))];
    return [p, { yards: set.noYard ? null : own.length ? at : yards, every: own.length > 0 }] as const;
  }));
  out.idleStores = stores.filter((r) => !r.used).map((r) => `${r.row.yard} | ${r.row.what}`);
  // 크레인마다 맡길 것: 앞의 줄부터
  const hands = (set.hands ?? []).map((row) => ({ row, words: row.what.trim() === '*' ? ['*'] : wordsOf(row.what), crane: ready.find((c) => plain(c.row.name) === plain(row.crane))?.row.name, used: false }));
  out.lostHands = [...new Set(hands.filter((r) => !r.crane).map((r) => r.row.crane))];
  const held = new Map(pieces.map((p) => ((u) => [p, ((r) => (r ? ((r.used = true), r.crane) : undefined))(hands.find((r) => fits(r.words, plain(u.words), u.cls)))] as const)(unitOf.get(p.id)!)));
  out.idleHands = hands.filter((r) => !r.used).map((r) => `${r.row.crane} | ${r.row.what}`);
  // 이미 선 것
  if (!out.swingLacks.length) {
    const stages = await stagesOf(host, site, set, fits, stopped, counted);
    if (!stages) return null;
    if (stages.bare) out.swingLacks.push('order');
    else out.desk = new SwingDesk(site, set, stages, met.gone);
  }
  const { desk } = out;
  const loadOf = (piece: LiftPiece): LiftLoad => ({ kg: piece.kg ?? piece.least, more: set.hook! + set.gear!, at: [piece.cg[0], piece.cg[1]], slack: piece.slack, low: piece.low, top: piece.top });
  const lift = (piece: LiftPiece, post: LiftPost): LiftTry | null => {
    const load = loadOf(piece);
    const look: Looker | undefined = desk && ((was, chart, yard) => desk.look(piece, post, chart, yard, was, load.kg + load.more));
    const { yards: list, every } = from.get(piece)!;
    return tryPost(load, post, list, rule, look, every);
  };
  const answers = function* (): Generator<undefined, LiftResult[]> {
    const list: LiftResult[] = [];
    for (const piece of pieces) {
      yield;
      const tries = ready.flatMap((c) => lift(piece, c.post) ?? []);
      // 맡긴 크레인이 있으면 그것의 답이다
      const own = held.get(piece);
      const best = (own ? tries.filter((t) => t.crane === own) : [...tries]).sort(better)[0];
      // 아는 것만으로 이미 넘거나, 어디서도 닿지 않거나, 길이 막혔으면 무게를 몰라도 못 드는 것이다
      const state = !best ? 'blind' : piece.kg !== undefined || best.state === 'no' || best.state === 'out' || best.state === 'hit' ? best.state : 'blind';
      const moves: LiftResult['moves'] = [];
      if (state !== 'ok' && state !== 'blind') for (const c of ready) for (const to of cranes) {
        if (to === c) continue;
        yield;
        const t = lift(piece, { ...c.post, at: to.post.at, z: to.post.z });
        if (t?.state === 'ok') moves.push({ crane: c.row.name, to: to.row.name, try: t });
      }
      list.push({ piece, state, ...(best ? { best } : {}), tries, moves });
    }
    return list;
  };
  const results = await pacer(() => !stopped())(answers());
  if (!results) return null;
  out.results = results;
  // ───────── 차지하는 크기와 놓을 자리(128차) ─────────
  const zones = (set.zones ?? []).map((v): Zone => ({ name: v.name, z: v.z - dz, ring: v.ring.map(([x, y]) => [x - dx, y - dy] as const) }));
  const shapes = new Map(site.elements.map((e) => [e.id, e]));
  const blocks = [...site.boxes].map(([id, b]): Block => ({ id, top: b[5]!, box: [b[0]!, b[1]!, b[3]!, b[4]!], segs: () => site.shades.get(id) ?? site.shades.set(id, shadowOf(shapes.get(id)!)).get(id)! }));
  const bodyOf = (crane: string) => set.bodies?.find((b) => plain(b.name) === plain(crane));
  const stacks = set.noYard ? [] : yards;
  const together = set.stand === 'together';
  const seatOf = (i: number, others: readonly Stand[]): Seated | undefined => (({ row, post }, body) => (body || (zones.length && row.charts.length) ? seatIn(blocks, stacks, zones, post.at, post.z, body, others) : undefined))(cranes[i]!, bodyOf(cranes[i]!.row.name));
  const stood = (but: readonly number[]): Stand[] => cranes.flatMap(({ row, post }, k) => ((body, angle) => (!together || !row.charts.length || !body || angle === undefined || but.includes(k) ? [] : [{ name: row.name, at: post.at, angle, body }]))(bodyOf(row.name), out.seats[k]?.angle));
  cranes.forEach(({ row, post }, i) => {
    const seat = seatOf(i, row.charts.length ? stood([i]) : []);
    out.seats.push(seat);
    if (seat?.why !== 'crane') return;
    // 먼저 놓은 것을 다른 쪽으로 돌리면 둘 다 설 수 있는지
    const j = cranes.findIndex((c) => c.row.name === seat.crane);
    const alone = seatOf(i, stood([i, j]));
    const turned = alone?.angle === undefined ? undefined : seatOf(j, [...stood([i, j]), { name: row.name, at: post.at, angle: alone.angle, body: bodyOf(row.name)! }]);
    if (turned?.angle !== undefined) [out.seats[i], out.seats[j]] = [alone, turned];
  });
  /** 이 크레인이 이것을 드는 동안 붐과 매단 것이 가장 멀리 나가는 데까지(가운데에서) */
  const boxOf = new Map(pieces.map((p) => [p, unitOf.get(p.id)!.leaves.map((id) => site.boxes.get(id)!)]));
  const sweptBy = (p: LiftPiece, t: LiftTry): number => {
    const wide = boxOf.get(p)!.reduce((m, b) => Math.max(m, Math.hypot(Math.max(p.cg[0] - b[0]!, b[3]! - p.cg[0]), Math.max(p.cg[1] - b[1]!, b[4]! - p.cg[1]))), 0);
    const boom = set.booms?.find((b) => plain(b.name) === plain(t.chart));
    return Math.max(t.put, t.pick ?? 0, t.look?.path.at ?? 0) + Math.max(wide, boom ? halfOf(boom) : 0);
  };
  const boomOf = (chart: string): BoomRow | undefined => set.booms?.find((b) => plain(b.name) === plain(chart));
  /** 높이와 도는 쪽까지 보는 데 쓸 것(132차). 들어 올리는 데를 모르거나, 여러 야적장에서 들 수도 있는 것은 길을 모르는 것이다 */
  const arenaOf = (z: number, charts: readonly { name: string }[], body: BodyRow | undefined, own: readonly { piece: LiftPiece; try: LiftTry }[]): Arena | undefined => {
    if (!desk || !set.booms?.length) return undefined;
    const seen = own.map(({ piece, try: t }) => ((boom, { yards: list, every }) => (boom && t.look?.ok && t.look.ends?.pick && !(every && list!.length > 1) ? { boom, z, ends: t.look.ends, path: t.look.path, other: t.look.other } : null))(boomOf(t.chart), from.get(piece)!));
    const flats = charts.flatMap((c) => ((b) => (b?.flat ? [b] : []))(boomOf(c.name)));
    return {
      rest: [...(body ? [column(0, 2 * Math.PI, 0, Math.max(Math.hypot(body.long, body.wide) / 2, body.tail ?? 0), -Infinity, Infinity, 0)] : []), ...flats.map((b) => boomPart(b, z, 0, 2 * Math.PI, [0, b.long])), ...hopOf(seen.flatMap((x) => x ?? []))],
      works: seen.map((x) => x && { ways: [x.path, ...(x.other && !x.other.why ? [x.other] : [])].map((path) => partsOf(x.boom, z, x.ends, path)), round: partsOf(x.boom, z, x.ends, x.path, true) }),
    };
  };
  const sweeper = (name: string, { at, z, charts }: LiftPost, body: BodyRow | undefined, own: readonly { piece: LiftPiece; try: LiftTry }[]): Sweeper => {
    // 수평인 붐은 쉬고 있어도 다 뻗어 있다
    const level = (set.booms ?? []).filter((b) => b.flat && charts.some((c) => plain(c.name) === plain(b.name))).map((b) => Math.max(b.long, 0 - b.ahead) + halfOf(b));
    return { name, at, idle: [...level, ...(body ? [Math.hypot(body.long, body.wide) / 2, body.tail ?? 0] : [])].reduce((m, v) => Math.max(m, v), 0), works: own.map((o) => ({ no: o.piece.no, r: sweptBy(o.piece, o.try) })), arena: arenaOf(z, charts, body, own) };
  };
  const meet = (all: readonly Sweeper[]): Promise<SweepPair[] | null> => pacer(() => !stopped())(meetsOf(all, pairsOf(all, set.room ?? 0), set.room ?? 0));
  if (together && ready.length > 1) {
    const pairs = await meet(ready.map((c) => sweeper(c.row.name, c.post, bodyOf(c.row.name), results.flatMap((r) => (r.best?.crane === c.row.name && (r.state === 'ok' || r.state === 'tight') ? [{ piece: r.piece, try: r.best }] : [])))));
    if (!pairs) return null;
    out.pairs = pairs;
  }
  const able = pieces.filter((p) => p.kg !== undefined);
  const loads = able.map((p) => ({ load: loadOf(p), ...from.get(p)! }));
  // 창과 표가 적는 수로 맞춘다: 1 cm나 0.01 ft
  const grain = unitFor(host.index.lengthUnit.toMetre).m / 100;
  const snap = ([x, y]: P2): P2 => [Math.round((x + dx) / grain) * grain - dx, Math.round((y + dy) / grain) * grain - dy];
  /** 정격 표와 차지하는 크기가 같은 줄은 한 종류다 */
  const kindOf = ({ row, post }: { row: CraneRow; post: LiftPost }): string => ((b) => JSON.stringify([post.charts.map((c) => c.name).sort(), b?.long, b?.wide, b?.tail]))(bodyOf(row.name));
  const lookedAt = (post: LiftPost): boolean => !!desk && post.charts.some((c) => desk.booms.has(plain(c.name)));
  if (set.seek && zones.length) {
    out.places = [];
    for (const { row, post } of ready) {
      // 정격 표와 크기가 같으면 답도 같다(찾은 자리를 줄로 더한 크레인도 그렇다): 또 찾지 않는다
      if (out.places.some(({ crane }) => kindOf(ready.find((c) => c.row.name === crane)!) === kindOf({ row, post }))) continue;
      const got = await pacer(() => !stopped())(placeIn({ zones, blocks, yards: stacks, body: bodyOf(row.name), charts: post.charts, loads, rule, snap, lifts: (i, at: P2, z) => lift(able[i]!, { ...post, at, z })?.state === 'ok' }));
      if (!got) return null;
      out.places.push({ crane: row.name, best: got.best, missed: (got.best?.missed ?? []).map((i) => able[i]!), total: able.length, blind: pieces.length - able.length, step: got.step, seats: got.seats, looked: lookedAt(post) });
    }
  }
  // ───────── 여러 대로 나누기(129차) ─────────
  if (set.share && zones.length && able.length) {
    // 정격 표와 크기가 같은 줄은 한 종류다: 찾은 자리를 줄로 더해도 종류가 늘지 않는다
    const kinds: (CrewKind & { post: LiftPost; key: string })[] = [];
    for (const { row, post } of ready) {
      const key = kindOf({ row, post });
      if (!kinds.some((k) => k.key === key)) kinds.push({ name: row.name, charts: post.charts, body: bodyOf(row.name), post, key });
    }
    const turns = set.stand === 'turns';
    const got = await pacer(() => !stopped())(crewOf({ kinds, zones, blocks, yards: stacks, loads, rule, snap, turns, lifts: (k, i, at, z) => lift(able[i]!, { ...kinds[k]!.post, at, z })?.state === 'ok' }));
    if (!got) return null;
    const names = new Set(cranes.map((c) => plain(c.row.name)));
    const nth = new Map<string, number>();
    // 이미 그 자리에 줄로 더한 것이면 그 이름이다
    const fresh = (crane: string, { kind, at }: { kind: number; at: P2 }): string => {
      const was = ready.find(({ post }) => Math.hypot(post.at[0] - at[0], post.at[1] - at[1]) < 0.01 && post.charts.length === kinds[kind]!.charts.length && post.charts.every((c) => kinds[kind]!.charts.includes(c)));
      if (was) return was.row.name;
      for (let n = (nth.get(crane) ?? 0) + 1; ; n++) if (!names.has(plain(`${crane}-${n}`))) return (nth.set(crane, n), `${crane}-${n}`);
    };
    const mates = got.mates.sort((a, b) => a.kind - b.kind || a.at[0] - b.at[0] || a.at[1] - b.at[1]).map((m): LiftMate => ((k) => ((name) => ({ name, crane: k.name, post: { ...k.post, name, at: m.at, z: m.zone.z }, zone: m.zone, ...(m.angle === undefined ? {} : { angle: m.angle }), ...(k.body ? { body: k.body } : {}), own: [], only: 0 }))(fresh(k.name, m)))(kinds[m.kind]!));
    const missed: LiftMissed[] = got.missed.map(({ i, from: spot, ...rest }) => ((t) => ({ piece: able[i]!, ...rest, ...(t ? { try: t } : {}) }))(spot && lift(able[i]!, { ...kinds[spot.kind]!.post, at: spot.at, z: spot.zone.z })));
    // 고른 자리에 놓고 처음부터 다시 잰다: 저마다 가장 넉넉한 크레인이 맡는다
    for (const piece of able) {
      if (missed.some((m) => m.piece === piece)) continue;
      const tries = mates.flatMap((mate) => ((t) => (t ? [{ mate, t }] : []))(lift(piece, mate.post))).sort((a, b) => better(a.t, b.t));
      const good = tries.filter((x) => x.t.state === 'ok');
      if (good[0]) (good[0].mate.own.push({ piece, try: good[0].t }), good.length === 1 && good[0].mate.only++);
      else missed.push({ piece, why: 'path', ...(tries[0] ? { try: tries[0].t } : {}) });
    }
    missed.sort((a, b) => able.indexOf(a.piece) - able.indexOf(b.piece));
    // 다시 재니 나머지가 모두 더 넉넉히 드는 대는 부르지 않는다
    const needed = mates.filter((m) => m.own.length);
    const pairs = turns ? null : await meet(needed.map((m) => sweeper(m.name, m.post, m.body, m.own)));
    if (!turns && !pairs) return null;
    out.crew = {
      mates: needed, missed, total: able.length, blind: pieces.length - able.length, least: got.least, apart: got.apart.map((i) => able[i]!), step: got.step, looked: kinds.every((k) => lookedAt(k.post)),
      pairs,
    };
  }
  return out;
}
