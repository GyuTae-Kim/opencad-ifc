/**
 * 물량 내역서(93차)에 쓸 재료의 양을 모은다(순수 — DOM 없음): 벽 · 바닥 · 기둥 · 계단 · 창호 · 방의 표들이 이미 잰 값을 재료마다 나누고, 표에 없는 것(기초 · 난간 · 형재)을 재어 더한다. 앱은 그것을 고를 때만 받는다. 더하는 것은 bill.ts, 종이에 놓는 것은 billsheet.ts.
 *
 * - 부피와 넓이는 표의 것이다. 켜가 있으면 부피는 켜의 두께의 비로 나누고(두께가 고르고 네모나게 끝나는 판에서는 켜의 두께 × 개구부를 뺀 넓이와 같다), 넓이는 켜마다 개구부를 뺀 넓이다. 두께가 0인 막은 넓이만 있다. 공기층은 재료가 아니라 넣지 않고 그 부피를 말한다
 * - 벽이나 바닥에 재질이 적혀 있지 않고 켜마다 부품(IfcBuildingElementPart)으로 나뉘어 있으면 부품의 재질로 나눈다. 넓이는 부품의 넓은 면이다
 * - 재료가 여럿인데 몫이 적혀 있지 않으면 나누지 않고 이름을 함께 적는다. 재료가 없으면 「재료 모름」이다
 * - 결정(2026-12-26) 서로 파고든 자리는 한 번만 센다. 한 점에 여럿이 들면 차례가 앞선 것이 갖는다: 형강과 형재 · 판재 · 난간, 기초, 바닥판과 지붕판, 기둥, 보, 벽, 계단, 그 밖, 마감. 같은 차례끼리는 GlobalId가 앞선 것이다(turns.ts — 103차).
 *   바닥판은 두께 × 온 넓이로 세고 기둥의 높이와 보의 춤에서 바닥판의 두께를 뺀다는 골조 물량의 관례를 따랐다(검색 요지 — 발주처마다 다르다고 한다). 속이 찬 단면이 아닌 기둥과 보는 콘크리트에 묻혀도 무게가 줄지 않으므로 맨 앞이다.
 *   모형에 그린 철근과 볼트는 겹친 자리를 보지 않는다: 콘크리트의 양에서 철근의 부피를 빼지 않는 것이 관례다(스스로 정함)
 *   벽끼리는 벽 종류표가 이미 나눴으므로(wallgauge.ts) 그것을 그대로 쓴다
 * - 넘겨준 부피는 어느 켜의 것인지까지 가린다(lapvolume.ts owner). 켜의 자리를 모르면 켜의 두께의 비로 나눈다
 * - 넓이는 구조와 벽에 넘겨준 만큼만 준다(넘겨준 부피 ÷ 켜의 두께). 스터드 같은 형재가 지나는 자리는 부피에서만 뺀다. 따로 그린 마감은 바닥판 속에 묻혀 그려졌어도 넓이를 그대로 둔다
 * - 방에 적힌 마감(글)은 그 방에 따로 그린 마감(IfcCovering)이 있거나 같은 이름의 재료가 이미 있으면 더하지 않고 말한다
 * - 일의 양: 표들을 만드는 일과, 표에 없는 요소마다 형상 한 번, 겹친 짝마다 두 요소의 삼각형의 수
 */
import type { DrawnLayers, ExpressId, LapSolid, ShapeQuantity, WallFact, Weights } from '../contracts';
import { AIR_LAYER, UNNAMED_LAYER } from '../contracts';
import type { BillPart } from './bill';
import { BoxTree, soup, type Soup } from './clashgeom';
import { floorsBy, type Counted, type CutHost } from './cutjobs';
import type { DecksFound } from './deckjobs';
import { pacer } from './dxf';
import type { FramesFound } from './framejobs';
import type { JoineryFloor } from './joinery';
import { type Body, type Cuts, lapVolumes, volumeOf } from './lapvolume';
import { fileOf, ownId, type Paced } from './plancut';
import { roomsIn, type RoomsFound } from './roomjobs';
import type { StairsFound } from './stairjobs';
import { byNumber, type Turn, turnOf } from './turns';
import { laps } from './twins';
import type { WallsFound } from './walljobs';

/** 겹친 자리를 넘겨준 것: 넘겨준 쪽과 받은 쪽의 번호, 부피(m³) */
export interface Given {
  from: string;
  to: string;
  volume: number;
}
/** 잰 요소 하나의 형상(101차 — 거푸집 넓이표가 쓴다). lean이면 단면이 얇은 형강과 형재와 판재다 */
export interface BillSolid {
  id: ExpressId;
  kind: 'footing' | 'pile' | 'slab' | 'roof' | 'column' | 'beam' | 'wall' | 'stair' | 'other' | 'skin';
  lean: boolean;
  /** 장면 좌표 */
  solids: readonly Soup[];
}
/** 재료마다 나눈 모든 것 */
export interface BillFound {
  parts: BillPart[];
  solids: BillSolid[];
  given: Given[];
  floors: readonly JoineryFloor[];
  /** 재질의 이름마다 적힌 밀도(kg/m³) */
  density: ReadonlyMap<string, number>;
  /** 공장이나 현장 밖에서 만든다고 적힌 요소(102차 거푸집) */
  made?: ReadonlySet<ExpressId>;
  /** 흙의 줄을 넣으라고 했지만 터파기를 셈하지 못했다(133차) */
  dry?: true;
  /** 흙의 줄을 셈한 지금 땅의 높이(글): 넣은 값은 다른 파일에서도 남아 있다 */
  groundAt?: string;
  /** 지금 땅이 점이나 지형이다(134차) */
  landed?: true;
  /** 땅고르기의 줄을 넣지 않은 까닭(134차) */
  soilSaid?: string;
  /** 처음 연 파일의 화폐(IfcMonetaryUnit — 99차). 고르는 칸에서 권하기만 한다 */
  currency?: string;
  area: { symbol: string; toSI: number };
  volume: { symbol: string; toSI: number };
  /** 표들과 표에 없는 것의 부피를 그대로 더한 것과, 공기층의 부피(m³) */
  whole: number;
  air: number;
  /** 모형에 그린 철근이나 볼트가 있는지: 그 자리는 콘크리트에서 빼지 않는다 */
  bars: boolean;
  /** 다른 것과 같은 자리에 적혀 세지 않은 것의 수(표들의 것까지) */
  twins: number;
  /** 넣지 않은 클래스마다의 수(설비 · 가구 — 재료가 아니라 물건으로 세는 것) */
  out: readonly (readonly [cls: string, count: number])[];
  /** 더하지 않은 방의 마감: 이름과 방의 수 */
  again: readonly (readonly [name: string, rooms: number])[];
  tables: { walls: WallsFound; frames: FramesFound; decks: DecksFound; stairs: StairsFound; rooms: RoomsFound };
  mute: readonly string[];
}

/** 재료를 세는 것과, 도면에 없는 것 */
export const BUILD = /^Ifc(Wall|Slab|Roof|Covering|Column|Beam|Member|Plate|CurtainWall|Footing|Pile|Railing|Stair|Ramp|Chimney|ShadingDevice|BuildingElement|Reinforc|Tendon|Fastener|MechanicalFastener|DiscreteAccessory|ElementAssembly|Bearing|Course|Kerb|Pavement|Rail|TrackElement|EarthworksFill|DeepFoundation|CaissonFoundation|VibrationDamper)/;
export const NONE = /^Ifc(Project|Site|Building$|BuildingStorey|Facility|Space|SpatialZone|External|Opening|Voiding|Virtual|Annotation|Grid|Zone|Group|System|DistributionSystem|Alignment|Referent|LinearElement|PositioningElement|SurfaceFeature|Projection|StructuralPoint|StructuralCurve|StructuralSurface|Port|DistributionPort|Door|Window|Geographic)/;
/** 콘크리트나 벽 속에 있어도 제 부피를 잃지 않는 것 */
const LEAN = /^Ifc(Member|Plate|CurtainWall|Railing)/;
/** 묻혀 있어도 그 자리를 콘크리트에서 빼지 않는 것(철근 · 볼트 — 콘크리트의 양에서 철근의 부피를 빼지 않는 관례) */
export const SMALL = /^Ifc(Reinforc|Tendon|Fastener|MechanicalFastener|DiscreteAccessory)/;
/** 넓이로 세는 것과 길이로 세는 것 */
const BROAD = /^Ifc(Plate|Covering|CurtainWall)/;
const LONG = /^Ifc(Member|Pile|Reinforc|Tendon|Beam|Column)/;
/** 차례: 앞선 것이 겹친 자리를 갖는다 */
const RANK = { lean: 0, footing: 1, slab: 2, column: 3, beam: 4, wall: 5, stair: 6, other: 7, skin: 8 } as const;
/** 속이 찬 단면으로 보는 몫(원은 0.785) */
const FULL = 0.6;
/** 한 번에 형상을 받는 수 */
const MOST = 64;

/** 요소 하나의 재료: 이름과 몫(더하면 1), 켜면 그 자리(두께가 있는 켜의 차례 — 막은 −1) */
interface Share {
  stuff: string;
  word?: true;
  part: number;
  slot: number;
}
const unknown = { stuff: '재료 모름', word: true as const };
/** 이름의 앞뒤 빈칸과 글자의 적는 법만 고른다 */
const plain = (s: string): string => s.normalize('NFC').replace(/\s+/g, ' ').trim();
const named = (name: string): Pick<Share, 'stuff' | 'word'> => ((s) => (s ? { stuff: s } : unknown))(plain(name));

/** 켜와 재질의 이름들을 몫으로. 공기층은 stuff가 빈 글이다 */
export function sharesOf({ layers, materials }: Pick<WallFact, 'layers' | 'materials'>): Share[] {
  const total = layers.reduce((s, l) => s + l.thick, 0);
  const say = (l: { name: string; word?: true }): Pick<Share, 'stuff' | 'word'> => (!l.word ? named(l.name) : l.name === AIR_LAYER ? { stuff: '' } : l.name === UNNAMED_LAYER ? unknown : { stuff: l.name, word: true });
  if (layers.length && total > 0 && Number.isFinite(total)) {
    let n = 0;
    return layers.map((l) => ({ ...say(l), part: l.thick / total, slot: l.thick > 0 ? n++ : -1 }));
  }
  const names = [...new Set((layers.length ? layers.filter((l) => !l.word).map((l) => l.name) : materials).map(plain).filter(Boolean))];
  return [{ ...(names.length ? { stuff: names.join(' + ') } : unknown), part: 1, slot: 0 }];
}

/** 곧은 난간의 길이: 위에서 보아 한 줄로 놓인 것만, 윗선을 따라. 꺾인 것은 없다. 일의 양: 삼각형의 수 */
export function railLong(solids: readonly Float64Array[]): number | undefined {
  // 가장 긴 변들 가운데 위에서 본 폭이 가장 좁아지는 방향
  const edges: [number, number, number][] = [];
  for (const P of solids)
    for (let o = 0; o < P.length; o += 9)
      for (const [i, j] of [[0, 3], [3, 6], [6, 0]] as const) {
        const [x, y] = [P[o + j]! - P[o + i]!, P[o + j + 1]! - P[o + i + 1]!];
        edges.push([x, y, Math.hypot(x, y)]);
      }
  edges.sort((a, b) => b[2] - a[2]);
  let best: { u: number; v: number; wide: number } | undefined;
  for (const [x, y, l] of edges.slice(0, 48)) {
    if (!(l > 0)) break;
    const [u, v] = [x / l, y / l];
    let [lo, hi] = [Infinity, -Infinity];
    for (const P of solids) for (let i = 0; i < P.length; i += 3) ((w) => ((lo = Math.min(lo, w)), (hi = Math.max(hi, w))))(P[i + 1]! * u - P[i]! * v);
    if (!best || hi - lo < best.wide) best = { u, v, wide: hi - lo };
  }
  if (!best) return undefined;
  const { u, v, wide } = best;
  const top: [number, number][] = [];
  for (const P of solids) for (let i = 0; i < P.length; i += 3) top.push([P[i]! * u + P[i + 1]! * v, P[i + 2]!]);
  top.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const span = top[top.length - 1]![0] - top[0]![0];
  if (!(wide <= 0.3 && span > 2 * wide)) return undefined;
  // 옆에서 본 윗선: 위로 볼록한 껍질
  const hull: [number, number][] = [];
  for (const p of top) {
    while (hull.length > 1 && ((q, r) => (r[0] - q[0]) * (p[1] - q[1]) - (r[1] - q[1]) * (p[0] - q[0]) >= 0)(hull[hull.length - 2]!, hull[hull.length - 1]!)) hull.pop();
    hull.push(p);
  }
  return hull.slice(1).reduce((s, p, i) => ((dx, dz) => (Math.abs(dz) > 3 * dx ? s : s + Math.hypot(dx, dz)))(p[0] - hull[i]![0], p[1] - hull[i]![1]), 0);
}

/** 겹친 자리를 나눌 요소 하나 */
interface Solid {
  id: ExpressId;
  rank: number;
  solids: Soup[];
  box: Float64Array;
  /** 벽이면 벽 종류표에서 자리를 넘겨준 벽들과, 그 넓이도 뺐는지 */
  to?: ReadonlyMap<ExpressId, boolean>;
  cuts?: Cuts;
  /** 표의 부피 ÷ 이 형상의 부피(성기게 나눈 원) */
  scale: number;
}
/** 요소마다, 켜의 자리마다 누구에게 얼마를 넘겨줬는지. 벽에게 넘겨준 자리에 구조도 들어 있으면 그것이 also다 */
type Lost = Map<ExpressId, { slot: number; by: ExpressId; also?: ExpressId; volume: number }[]>;

const boxOf = (l: readonly Soup[]): Float64Array => l.reduce((m, s) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, s.box[k]!)), new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]));
const boxesOf = (list: readonly Solid[]): Float64Array => Float64Array.from(list.flatMap((s) => [...s.box]));

/** 상자가 서로 닿는 짝이 있는, 켜가 여럿인 요소들 */
function* touching(list: readonly Solid[], layered: ReadonlySet<ExpressId>): Paced<ExpressId[]> {
  const boxes = boxesOf(list);
  const g = BoxTree.grow(list.length, boxes);
  let r = g.next();
  for (; !r.done; r = g.next()) yield;
  const tree = r.value;
  const out: ExpressId[] = [];
  for (const [i, s] of list.entries()) {
    if (i % 256 === 255) yield;
    if (layered.has(s.id) && tree.hits(s.box).some((j) => j !== i && [0, 1, 2].every((k) => Math.min(s.box[k + 3]!, list[j]!.box[k + 3]!) - Math.max(s.box[k]!, list[j]!.box[k]!) > 1e-4))) out.push(s.id);
  }
  return out;
}
/** 겹친 자리마다 차례가 앞선 것에게만 준다 */
export function* handOver(list: readonly Solid[], turn: Turn = byNumber): Paced<Lost> {
  const lost: Lost = new Map();
  if (list.length < 2) return lost;
  const at = new Map(list.map((s, i) => [s.id, i]));
  const ways = list.map((s) => s.to && new Set([...s.to.keys()].flatMap((id) => at.get(id) ?? [])));
  const before = (a: number, b: number): boolean => list[a]!.rank - list[b]!.rank < 0 || (list[a]!.rank === list[b]!.rank && turn(list[a]!.id, list[b]!.id) < 0);
  const owner = (m: number, others: readonly number[]): number => {
    const wall = list[m]!.rank === RANK.wall;
    let [mate, best] = [-1, -1];
    for (const h of others) if ((wall ? list[h]!.rank < RANK.wall : before(h, m)) && (best < 0 || before(h, best))) best = h;
    // 벽끼리의 것이 먼저다: 벽 종류표가 이미 뺀 자리를 다른 것에게 다시 넘기지 않는다. 벽 둘이 함께 든 자리면 넓이까지 뺀 벽이 앞선다(120차 — 두께의 일부만 겹친 벽의 것으로 적으면 구조 속에서 같은 넓이를 두 번 뺐다)
    const deep = (h: number): number => Number(list[m]!.to?.get(list[h]!.id) === true);
    if (wall) for (const h of others) if (ways[m]?.has(h) && (mate < 0 || deep(h) > deep(mate) || (deep(h) === deep(mate) && turn(list[h]!.id, list[mate]!.id) < 0))) mate = h;
    return mate < 0 ? best : mate + list.length * (best + 1);
  };
  const g = lapVolumes(list.length, boxesOf(list), function* (i): Generator<void, Body> {
    const { solids, box, cuts } = list[i]!;
    return { shape: { solids, box }, at: [0, 0, 0], ...(cuts ? { cuts } : {}) };
  }, {
    kin: () => 0,
    owner,
    taken: ({ m, s, by, volume }) => {
      const from = list[m]!;
      const also = Math.floor(by / list.length) - 1;
      const one = { slot: s, by: list[by % list.length]!.id, volume: volume * from.scale, ...(also < 0 ? {} : { also: list[also]!.id }) };
      lost.get(from.id)?.push(one) ?? lost.set(from.id, [one]);
    },
  });
  while (!g.next().done) yield;
  return lost;
}

/** 표에 없는 요소 하나를 잰 것 */
interface More {
  id: ExpressId;
  cls: string;
  mark: string;
  amounts: ShapeQuantity;
  solid: LapSolid;
}
const siOf = ({ values }: ShapeQuantity, key: 'volume' | 'face' | 'length'): number | undefined => values.find((v) => v.key === key)?.si;
/** 잰 요소 하나를 이룬 재료마다의 몫(더하면 1)과 넓이(m²). 공기층은 stuff가 빈 글이다 */
type Piece = Pick<Share, 'stuff' | 'word' | 'part'> & { area?: number; /** 넓이를 비웠다 */ vague?: true };
function piecesIn(amounts: ShapeQuantity): Piece[] {
  const list = amounts.split?.shares;
  const sum = list?.reduce((s, x) => s + x.volume, 0) ?? 0;
  const face = amounts.values.find((v) => v.key === 'face');
  const whole = face?.si === undefined ? {} : { area: face.si };
  if (!list?.length || !(sum > 0)) return [{ ...unknown, part: 1, ...whole }];
  // 몫의 넓이는 모형 단위로 온다
  const unit = face?.value ? face.si! / face.value : 0;
  // 재질이 여럿인데 넓이가 빈 것은 어느 쪽에 붙었는지 모르는 막이다: 요소의 넓은 면으로 채우지 않는다(108차)
  return list.map((x): Piece => ({ ...(!x.word ? named(x.name) : x.name === AIR_LAYER ? { stuff: '' } : unknown), part: x.volume / sum, ...(x.area !== undefined && unit ? { area: x.area * unit } : list.length > 1 && amounts.split?.reason ? { vague: true } : whole) }));
}

/** 모든 것을 모아 재료마다 나눈다. 숨기기 · 격리와 상관없다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function billIn(host: CutHost, stopped: () => boolean, counted: Counted): Promise<BillFound | null> {
  const { client, tree, builder } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const run = pacer(() => !stopped());
  const walls = await counted.walls(stopped);
  const decks = walls && (await counted.decks(stopped));
  const frames = decks && (await counted.frames(stopped));
  const stairs = frames && (await counted.stairs(stopped));
  const joinery = stairs && (await counted.joinery(stopped));
  const rooms = joinery && (await roomsIn(host, stopped, (_, s) => counted.joinery(s)));
  if (!rooms || stopped()) return null;
  const floorOf = floorsBy(host, over);
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const partsOf = (id: ExpressId): readonly ExpressId[] => (fileOf(id) ? over!.partsOf(id) : ((n) => (n >= 0 ? tree.subtreeIds(n) : [id]))(tree.nodeOf(id)));

  // 표들이 센 것과 그 부품
  const seen = new Set<ExpressId>([...decks.owner.keys(), ...frames.owner.keys(), ...joinery.owner.keys()]);
  for (const id of [...walls.survey.of.keys(), ...walls.survey.gone]) for (const p of partsOf(id)) seen.add(p);
  const climb = new Map<ExpressId, string>();
  for (const s of stairs.stairs) for (const p of partsOf(s.id)) if (!seen.has(p)) climb.set(p, s.mark);
  const scene = over ? over.scene(builder) : builder;
  const out = new Map<string, number>();
  const wanted: ExpressId[] = [];
  const bare: ExpressId[] = [];
  for (const id of [...new Set([...tree.t.ids, ...(over ? over.elements() : [])])]) {
    if (seen.has(id)) continue;
    const cls = className(id);
    const drawn = !!scene.products.get(id)?.meshes.length;
    if (!cls || NONE.test(cls) || !(drawn || partsOf(id).length < 2)) continue;
    if (BUILD.test(cls)) (drawn ? wanted : bare).push(id);
    else if (/^Ifc/.test(cls) && drawn) out.set(cls, (out.get(cls) ?? 0) + 1);
  }
  // 재질을 적지 않고 부품으로 나눈 것의 부품에서 그것으로
  const kids = new Map<ExpressId, ExpressId>();
  const bareOf = (items: readonly { id: ExpressId; fact: { materials: readonly string[]; layers?: readonly unknown[] } }[]): void => {
    for (const { id, fact } of items) if (!fact.materials.length && !fact.layers?.length) for (const p of partsOf(id)) if (p !== id && BUILD.test(className(p)) && scene.products.get(p)?.meshes.length) kids.set(p, id);
  };
  for (const k of [...walls.survey.kinds, ...decks.survey.kinds, ...frames.survey.kinds]) bareOf(k.items);
  /** 그런 것마다 부품들의 재료와 부피 */
  const inner = new Map<ExpressId, { volume: number; list: Piece[] }[]>();
  const more: More[] = [];
  const broken: string[] = [];
  for (let file = 0; file <= (over?.names.length ?? 0); file++) {
    const pieces = [...kids.keys()].filter((id) => fileOf(id) === file);
    if (pieces.length) {
      const ask = Uint32Array.from(pieces, ownId);
      const said = await (file ? over!.measure(ask, file, { stopped }) : client.measure(ask, { stopped })).catch(() => null);
      if (stopped()) return null;
      said?.forEach((a, k) => {
        const [of, volume] = [kids.get(pieces[k]!)!, siOf(a, 'volume')];
        if (volume) inner.get(of)?.push({ volume, list: piecesIn(a) }) ?? inner.set(of, [{ volume, list: piecesIn(a) }]);
      });
    }
    const own = wanted.filter((id) => fileOf(id) === file);
    if (!own.length) continue;
    // 전체와 부품이 함께 물은 것 안에 있어야 부품을 가린다. 형상은 나눠 받는다
    const got = await (async (): Promise<[ShapeQuantity[], LapSolid[]]> => {
      const ids = Uint32Array.from(own, ownId);
      const amounts = await (file ? over!.measure(ids, file, { stopped }) : client.measure(ids, { stopped }));
      const solids: LapSolid[] = [];
      for (let i = 0; i < ids.length; i += MOST) for (const s of await (file ? over!.solids(ids.slice(i, i + MOST), file, { stopped }) : client.solids(ids.slice(i, i + MOST), { stopped }))) solids.push(s);
      return [amounts, solids];
    })().catch(() => null);
    if (stopped() || (!got && !file)) return null;
    if (!got) broken.push(over!.names[file - 1]!);
    else own.forEach((id, k) => more.push({ id, cls: className(id), mark: climb.get(id) ?? className(id), amounts: got[0][k]!, solid: got[1][k]! }));
  }
  // 전체와 부품이 모두 형상을 가졌으면 부품이 값을 낸 것이 전체다: 부품은 세지 않는다
  const known = more.filter((m) => !m.amounts.within?.includes('volume'));
  const turn = await turnOf(host, [...known.map((m) => m.id), ...[...walls.survey.kinds, ...decks.survey.kinds, ...frames.survey.kinds].flatMap((k) => k.items.map((x) => x.id))]);
  const met = await run(laps(known.filter((m) => !m.solid.why).map(({ id, solid }) => ({ id, shape: solid })), turn));
  if (!met) return null;
  const extra = known.filter((m) => !met.gone.has(m.id));

  const list: Solid[] = [];
  const kinds = new Map<ExpressId, BillSolid['kind']>();
  const layered = new Set<ExpressId>();
  const place = (id: ExpressId, rank: number, { solids, at }: { solids: readonly Float64Array[]; at: readonly number[] }, volume: number, to?: Solid['to']): void => {
    if (!solids.length) return;
    const l = solids.map((P) => soup(P.map((v, i) => v + at[i % 3]!)));
    const is = l.reduce((s, x) => s + volumeOf(x.P), 0);
    list.push({ id, rank, solids: l, box: boxOf(l), scale: is > 0 && volume > 0 ? volume / is : 1, ...(to ? { to } : {}) });
  };
  for (const k of walls.survey.kinds) for (const w of k.items) if (!w.shape.why) (kinds.set(w.id, 'wall'), place(w.id, RANK.wall, w.shape, 0, w.gauge?.to), sharesOf(w.fact).filter((s) => s.slot >= 0).length > 1 && layered.add(w.id));
  for (const k of decks.survey.kinds) for (const d of k.items) if (d.shape.volume !== undefined) (kinds.set(d.id, k.skin ? 'skin' : k.role === 'roof' ? 'roof' : 'slab'), place(d.id, k.skin ? RANK.skin : RANK.slab, d.shape, 0), sharesOf(d.fact).filter((s) => s.slot >= 0).length > 1 && layered.add(d.id));
  for (const k of frames.survey.kinds) for (const f of k.items) if (!f.shape.why) kinds.set(f.id, k.beam ? 'beam' : 'column'), place(f.id, f.shape.section && f.shape.section.area < FULL * f.shape.section.w * f.shape.section.h ? RANK.lean : k.beam ? RANK.beam : RANK.column, f.shape, f.shape.volume);
  for (const m of extra) if (!m.solid.why && !SMALL.test(m.cls)) kinds.set(m.id, /^IfcFooting/.test(m.cls) ? 'footing' : /^Ifc(Pile|CaissonFoundation)/.test(m.cls) ? 'pile' : climb.has(m.id) ? 'stair' : /^IfcCovering/.test(m.cls) ? 'skin' : 'other'), place(m.id, LEAN.test(m.cls) ? RANK.lean : /^IfcFooting/.test(m.cls) ? RANK.footing : climb.has(m.id) ? RANK.stair : /^IfcCovering/.test(m.cls) ? RANK.skin : RANK.other, m.solid, 0);
  const near = await run(touching(list, layered));
  if (!near) return null;
  const by = new Map(list.map((s) => [s.id, s]));
  for (let file = 0; file <= (over?.names.length ?? 0); file++) {
    const own = near.filter((id) => fileOf(id) === file);
    for (let i = 0; i < own.length; i += MOST) {
      const ids = own.slice(i, i + MOST);
      const ask = Uint32Array.from(ids, ownId);
      const got: (DrawnLayers | null)[] | null = await (file ? over!.layers(ask, file, { stopped }) : client.layers(ask, { stopped })).catch(() => null);
      if (stopped()) return null;
      got?.forEach((l, k) => {
        const s = by.get(ids[k]!)!;
        if (!l?.cuts) return;
        s.cuts = l.cuts;
        if (l.solids) (s.solids = l.solids.map((P) => soup(P.map((v, j) => v + l.at![j % 3]!)))), (s.box = boxOf(s.solids));
      });
    }
  }
  const lost = await run(handOver(list, turn));
  if (!lost) return null;

  const parts: BillPart[] = [];
  const given = new Map<string, Given>();
  const markOf = new Map<ExpressId, string>([...[...walls.survey.of, ...decks.survey.of, ...frames.survey.of].map(([id, k]): [ExpressId, string] => [id, k.mark]), ...extra.map((m): [ExpressId, string] => [m.id, m.mark])]);
  let [whole, air] = [0, 0];
  /** 요소마다 겹친 데를 넘겨주기 전의 온 부피: 파일에 적힌 무게와 견준다(99차) */
  const bulk = new Map<ExpressId, number>();
  /** 표에서 아직 빼지 않은, 넘겨준 것 */
  const goneOf = (id: ExpressId): NonNullable<ReturnType<Lost['get']>> => ((s) => (lost.get(id) ?? []).filter((l) => !s?.to?.has(l.by)))(by.get(id));
  const note = (id: ExpressId): number => {
    let sum = 0;
    for (const l of goneOf(id)) {
      const [from, to] = [markOf.get(id)!, markOf.get(l.by)!];
      const one = given.get(`${from} > ${to}`) ?? { from, to, volume: 0 };
      given.set(`${from} > ${to}`, one);
      one.volume += l.volume;
      sum += l.volume;
    }
    return sum;
  };
  const total = (l: readonly { volume: number }[]): number => l.reduce((s, x) => s + x.volume, 0);
  /** 켜나 재질 하나인 판(벽 · 바닥 · 지붕 · 천장)을 재료마다 */
  const plate = (id: ExpressId, mark: string, floor: JoineryFloor | null, fact: Pick<WallFact, 'layers' | 'materials'>, is: { volume?: number; full?: number; area?: number; thick?: number }, skin: boolean): void => {
    const pieces = inner.get(id);
    const made = pieces?.reduce((s, p) => s + p.volume, 0) ?? 0;
    const shares: (Share & { area?: number })[] = pieces ? pieces.flatMap((p) => p.list.map((x) => ({ ...x, part: (x.part * p.volume) / made, slot: 0 }))) : sharesOf(fact);
    const { volume, full = volume, area, thick } = is;
    const gone = note(id);
    if (volume !== undefined) (whole += volume), bulk.set(id, volume);
    const s = by.get(id);
    const all = lost.get(id) ?? [];
    const cut = !!s?.cuts;
    // 넓이가 줄어드는 것: 구조와 벽에 넘겨준 자리. 벽끼리의 것은 표가 두께를 다 넣어 묻힌 데만 뺐으므로, 두께의 일부만 겹친 데가 구조 속이면 여기서 뺀다. 따로 그린 마감은 바닥판 속에 묻혔어도 그대로다
    const wide = all.filter((l) => {
      const mate = s!.to?.get(l.by);
      const host = mate === undefined ? l.by : mate ? undefined : l.also;
      return host !== undefined && ((r) => r > RANK.lean && r <= RANK.wall && !(skin && r === RANK.slab))(by.get(host)!.rank);
    });
    for (const l of shares) {
      const own = cut && l.slot >= 0;
      const v = volume === undefined ? undefined : own ? l.part * full! - total(all.filter((x) => x.slot === l.slot)) : l.part * (volume - gone);
      if (!l.stuff) {
        air += v ?? 0;
        continue;
      }
      const t = l.part * (thick ?? 0);
      const seen = pieces ? l.area : area;
      const less = !wide.length ? 0 : pieces ? ((seen ?? 0) * total(wide)) / (volume || Infinity) : own && t ? total(wide.filter((x) => x.slot === l.slot)) / t : thick ? total(wide) / thick : volume ? ((area ?? 0) * total(wide)) / volume : 0;
      const a = seen === undefined ? undefined : Math.max(0, seen - less);
      parts.push({ id, mark, floor, group: 'stuff', stuff: l.stuff, ...(l.word ? { word: l.word } : {}), amounts: { ...(v === undefined || l.slot < 0 ? {} : { volume: Math.max(0, v) }), ...(a === undefined ? {} : { area: a }) }, miss: [...(v === undefined && l.slot >= 0 ? (['volume'] as const) : []), ...(a === undefined ? (['area'] as const) : [])] });
    }
  };
  for (const k of walls.survey.kinds) for (const w of k.items) ((g) => plate(w.id, k.mark, w.floor, w.fact, g ? { volume: g.volume, full: g.whole.volume, ...(g.size ? { area: g.size.net } : {}), ...(g.thick === undefined ? {} : { thick: g.thick }) } : {}, false))(w.gauge);
  for (const k of decks.survey.kinds) for (const d of k.items) ((g) => plate(d.id, k.mark, d.floor, d.fact, { ...(g.volume === undefined ? {} : { volume: g.volume }), ...(g.net === undefined ? {} : { area: g.net }), ...(g.thick === undefined ? {} : { thick: g.thick }) }, k.skin))(d.shape);
  for (const k of frames.survey.kinds)
    for (const { id, floor, fact, shape } of k.items) {
      const { stuff, word } = inner.get(id)?.[0]?.list[0] ?? sharesOf({ layers: [], materials: fact.materials })[0]!;
      const gone = note(id);
      if (!shape.why) (whole += shape.volume), bulk.set(id, shape.volume);
      // 속이 찬 기둥과 보(콘크리트 · 목재)는 부피로 세고, 길이는 형강에만 적는다
      const long = by.get(id)?.rank === RANK.lean ? shape.long : undefined;
      parts.push({ id, mark: k.mark, floor, group: 'stuff', stuff, ...(word ? { word } : {}), amounts: { ...(shape.why ? {} : { volume: Math.max(0, shape.volume - gone) }), ...(long === undefined ? {} : { length: long }) }, miss: shape.why ? ['volume'] : [] });
    }
  for (const { id, cls, mark, amounts, solid } of extra) {
    const floor = floorOf(id);
    const [volume, long] = [siOf(amounts, 'volume'), /^IfcRailing/.test(cls) ? railLong(solid.solids) : LONG.test(cls) ? siOf(amounts, 'length') : undefined];
    const gone = note(id);
    if (volume !== undefined) (whole += volume), bulk.set(id, volume);
    piecesIn(amounts).forEach((x, i) => {
      const v = volume === undefined ? undefined : x.part * Math.max(0, volume - gone);
      if (!x.stuff) return void (air += v ?? 0);
      // 길이는 재료마다 나눌 수 없어 첫 재료에만 적는다
      parts.push({ id, mark, floor, group: 'stuff', stuff: x.stuff, ...(x.word ? { word: x.word } : {}), amounts: { ...(v === undefined ? {} : { volume: v }), ...(x.area === undefined || !BROAD.test(cls) ? {} : { area: x.area }), ...(long === undefined || i ? {} : { length: long }) }, miss: [...(v === undefined ? (['volume'] as const) : []), ...((/^IfcRailing/.test(cls) || LONG.test(cls)) && long === undefined && !i ? (['length'] as const) : []), ...(x.vague && BROAD.test(cls) ? (['area'] as const) : [])] });
    });
  }
  // 형상이 없는 것의 재료는 켜의 질의가 이름만 준다
  for (let file = 0; file <= (over?.names.length ?? 0); file++) {
    const own = bare.filter((id) => fileOf(id) === file);
    if (!own.length) continue;
    const ask = Uint32Array.from(own, ownId);
    const got = await (file ? over!.layers(ask, file, { stopped }) : client.layers(ask, { stopped })).catch(() => null);
    if (stopped()) return null;
    own.forEach((id, k) => parts.push({ id, mark: climb.get(id) ?? className(id), floor: floorOf(id), group: 'stuff', ...((l) => (l.length ? { stuff: l.join(' + ') } : unknown))((got?.[k]?.parts ?? []).flatMap((p) => (p.word ? [] : [plain(p.name)]))), amounts: {}, miss: ['volume'] }));
  }

  const again = roomParts(rooms, decks, parts);
  for (const k of joinery.survey.kinds) for (const i of k.items) parts.push({ id: i.id, mark: k.mark, floor: i.floor, group: 'joinery', stuff: k.type, size: { door: k.door, w: k.w, h: k.h }, amounts: { count: 1 }, miss: [] });
  const [mine, theirs] = await Promise.all([client.densities().catch(() => []), over ? over.densities() : []]);
  const [hefts, others] = await Promise.all([client.weights().catch(() => null), over ? over.weights() : []]);
  weigh(parts, [hefts, ...others].flatMap((w) => w?.list ?? []), bulk);
  const density = new Map<string, number>();
  for (const d of [mine, ...theirs]) for (const { name, density: v } of d ?? []) if (!density.has(plain(name))) density.set(plain(name), v);
  const floors = new Map(parts.flatMap((p) => (p.floor ? [[p.floor.key, p.floor] as const] : [])));
  return stopped() ? null : {
    parts,
    // 거푸집 넓이표(moldgauge.ts)는 차례가 같은 부재끼리 이 목록의 앞선 것이 겹친 면을 갖는다: 다시 내보내도 같게 놓는다(103차)
    solids: list.map(({ id, rank, solids }) => ({ id, kind: kinds.get(id)!, lean: rank === RANK.lean, solids })).sort((a, b) => turn(a.id, b.id)),
    // 맞닿은 면의 좌표가 끝자리에서 어긋난 것도 빼지만(10 cm³까지) 겹쳤다고 적지는 않는다
    given: [...given.values()].filter((g) => g.volume > 1e-5),
    floors: [...floors.values()].sort((a, b) => (a.house ?? '').localeCompare(b.house ?? '') || a.z - b.z),
    density,
    made: new Set([hefts, ...others].flatMap((w) => w?.made ?? [])),
    ...(hefts?.currency ? { currency: hefts.currency } : {}),
    area: walls.area,
    volume: walls.volume,
    whole,
    air,
    bars: extra.some((m) => SMALL.test(m.cls)),
    twins: walls.survey.gone.size + decks.twins + frames.twins + joinery.survey.twins + rooms.twins + met.gone.size,
    out: [...out].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    again,
    tables: { walls, frames, decks, stairs, rooms },
    mute: [...new Set([...walls.mute, ...decks.mute, ...frames.mute, ...stairs.mute, ...joinery.mute, ...rooms.mute, ...broken])],
  };
}

/** 파일에 적힌 무게를 재료 하나로 된 요소의 몫에 붙인다. 재료가 여럿인 요소의 무게는 나눌 수 없어 쓰지 않는다 */
function weigh(parts: readonly BillPart[], list: Weights['list'], full: ReadonlyMap<ExpressId, number>): void {
  if (!list.length) return;
  const own = new Map<ExpressId, BillPart | null>();
  for (const p of parts) if (p.group === 'stuff') own.set(p.id, own.has(p.id) ? null : p);
  for (const { id, kg, net } of list) ((p, volume) => p && volume && (p.heft = { kg, net, volume }))(own.get(id), full.get(id));
}
const COVERS = [['floor', 'floor', 'area'], ['wall', 'net', 'area'], ['ceiling', 'ceiling', 'area'], ['skirting', 'skirt', 'length']] as const;
/** 방에 적힌 마감. 따로 그린 마감이 그 방의 바닥이나 천장을 절반 넘게 덮거나, 같은 이름의 재료가 이미 있으면 더하지 않는다. 더하지 않은 이름과 방의 수를 준다 */
function roomParts({ rooms, gauges }: RoomsFound, { survey }: DecksFound, parts: BillPart[]): [string, number][] {
  const names = new Set(parts.map((p) => p.stuff));
  const skins = survey.kinds.flatMap((k) => (k.skin ? k.items.flatMap(({ floor, shape: { solids, at } }) => (solids.length ? [{ role: k.role, floor: floor?.key, box: boxOf(solids.map((P) => soup(P.map((v, i) => v + at[i % 3]!)))) }] : [])) : []));
  const again = new Map<string, number>();
  for (const { id, fact, floor, shape } of rooms) {
    const [g, b] = [gauges.get(id), shape?.bbox];
    for (const [part, key, measure] of COVERS) {
      const stuff = plain(fact.covers[part] ?? '');
      if (!stuff) continue;
      const covered = b && (part === 'floor' || part === 'ceiling') && skins.reduce((s, k) => (k.role !== part || k.floor !== floor?.key ? s : s + Math.max(0, Math.min(k.box[3]!, b[3]!) - Math.max(k.box[0]!, b[0]!)) * Math.max(0, Math.min(k.box[4]!, b[4]!) - Math.max(k.box[1]!, b[1]!))), 0) > 0.5 * (b[3]! - b[0]!) * (b[4]! - b[1]!);
      if (fact.drawn?.includes(part) || covered || names.has(stuff)) again.set(stuff, (again.get(stuff) ?? 0) + 1);
      else parts.push({ id, mark: fact.number || fact.name || `#${ownId(id)}`, floor, group: 'finish', stuff, amounts: g ? { [measure]: g[key] } : {}, miss: g ? [] : [measure] });
    }
  }
  return [...again];
}
