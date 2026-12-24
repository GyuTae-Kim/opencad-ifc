/**
 * 겹친 파일을 합치며 같은 층(60차)과 같은 건물·대지(63차)를 하나로 묶기(merge.ts). 사용자가 켤 때만 하고, 무엇이 같은 것인지와 옮길 것·버릴 것을 여기서 정한다.
 * 층·건물·대지는 같은 틀 하나로 다룬다: 다른 것은 클래스, 든 곳(층은 건물, 건물은 대지), 견주는 자리(층은 높이, 건물·대지는 놓인 점), 빠지는 글(TEXTS)뿐이다.
 *
 * 직접 읽은 것은 EXPRESS 세 판(층·건물·대지를 가리킬 수 있는 자리와 역속성의 개수 — 셋이 똑같다)이고, IFC4.3 문서의 IfcBuildingStorey·IfcLocalPlacement·IfcBuilding·
 * IfcRelAssociatesMaterial 쪽은 웹 도구가 옮긴 요지로 보았다. 어느 층이 같은 층인지는 명세에 없으므로 모두 스스로 정했다:
 * - 이름: Name만 본다. 앞뒤 빈칸과 대소문자만 다른 것은 같은 이름이고, 빈 이름은 묶지 않는다
 * - 높이: 층 목록과 같은 셈(storeyLevels)으로 낸 바닥 높이를, 맞춘 자리까지 넣어 처음 연 파일의 모형 좌표에서 견준다. 5 mm까지 같은 높이로 본다(반올림의 차이.
 *   구조체와 마감의 차이는 그보다 크다). 두 층에 모두 Elevation이 있으면 건물 + Elevation도 그만큼 같아야 한다
 * - 건물과 대지는 높이가 아니라 배치의 원점(세 축)이 5 mm까지 같아야 한다. 두 쪽에 모두 적혀 있으면 기준 높이(ElevationOfRefHeight·RefElevation)도 그만큼, 위도·경도는 1초(약 30 m)까지 같아야 한다
 * - 두 쪽에 그런 층이 하나씩만 있어야 한다. 여럿이면 건물 이름까지 같은 것으로 좁혀 하나씩일 때만 묶는다
 * - 층 안의 층과 프로젝트에 이어지지 않은 층은 묶지 않는다. 안의 층은 바깥 층이 묶이면 그 밑으로 따라간다
 * - 바깥 것부터 묶는다. 든 건물이 묶인 층은 남는 건물의 층하고만 저절로 묶인다: 사람이 별관이라고 한 건물의 1층이 본관의 1층에 묶이지 않게
 * - 이름과 높이로 묶이지 않은 층은 사람이 앞의 층과 짝지을 수 있다(61차). 짝은 파일과 그 파일의 번호로 적고, 여러 층을 한 층에 묶을 수 있다. 사람이 고른 것이
 *   이름·높이보다 앞서지만, 고른 짝이 같은 파일의 다른 층이 저절로 묶이는 것을 바꾸지는 않는다. 구조 때문에 묶지 않는 층(stuckOf)은 골라도 묶지 않는다.
 *   뒤에 오는 파일의 층이 사람이 묶은 층과 이름·높이가 같으면(also) 그것이 묶인 층에 묶는다: 같은 말을 파일마다 되풀이하지 않게.
 *   저절로 묶이는 것도 묶지 않기로 고를 수 있다(63차 — 창에서는 건물·대지만)
 * - 건물이 묶이면 그 건물의 남은 층은 Elevation을 남는 건물의 높이에서 잰 값으로 다시 적는다(건물 + Elevation이 그대로이게)
 * 층을 가리키는 관계는 표(fateOf)에 있는 자리만 옮긴다. 한 층에 여럿일 수 있는(역속성 [0:?]) 것은 남는 층을 가리키게 하고, 하나뿐이어야 하는 것 가운데
 * 층이 든 건물(Decomposes [0:1])은 남는 층의 것을 쓴다. 재질은 명세가 층·건물에 다는 것을 허락하지 않지만(AllowedElements) 단 파일이 있으면 세트처럼 하나만 남긴다.
 * 표에 없는 자리가 층을 가리키면 묶지 않는다
 */
import type { ExpressId, MergeApart, MergeLevel, MergeLoose, MergeNote, MergePlace, MergeRank } from '../../contracts';
import { identity, mul, transformPoint, type M4 } from '../../kernel/math';
import { DERIVED, StepBinary, StepEnum, StepRef, StepTyped, type StepValue } from '../../kernel/part21';
import { worldMatrix } from '../geom/objectplacement';
import { SAME_HEIGHT, storeyLevels } from '../model/spatial';
import { measureUnitType, modelUnits, readUnit, type UnitInfo } from '../model/units';
import { attr, formatNumber, numOf, ref, refs, str } from '../model/util';
import type { IfcStore } from '../parse/store';

/** 바깥 것부터 */
export const RANKS: readonly MergeRank[] = ['site', 'building', 'storey'];
export const CLASS: Record<MergeRank, string> = { site: 'IFCSITE', building: 'IFCBUILDING', storey: 'IFCBUILDINGSTOREY' };
/** 그것이 드는 곳의 클래스들 */
const OUTER: Record<MergeRank, readonly string[]> = { site: [], building: ['IFCSITE'], storey: ['IFCBUILDING', 'IFCFACILITY'] };
/** 앞의 것과 다르면 빠지는 글. 층의 Elevation은 적혔는지만 본다(높이는 따로 견준다) */
const TEXTS: Record<MergeRank, readonly string[]> = {
  site: ['Description', 'ObjectType', 'LongName', 'RefLatitude', 'RefLongitude', 'RefElevation', 'LandTitleNumber', 'SiteAddress'],
  building: ['Description', 'ObjectType', 'LongName', 'ElevationOfRefHeight', 'ElevationOfTerrain', 'BuildingAddress'],
  storey: ['Description', 'ObjectType', 'LongName', 'Elevation'],
};
/** 같은 높이로 볼 차이(m) */
const LEVEL = 0.005 + 1e-9;
/** 같은 위도·경도로 볼 차이(초) */
const ARC = 1;
/** 층 안의 층, 프로젝트에 이어지지 않은 층 */
const [INNER, LOOSE] = ['-', '?'];
const MATERIAL = 'IfcRelAssociatesMaterial';

/** 층을 가리키는 자리를 묶을 때 어떻게 하는지: 남는 층으로 옮김 / 목록에서 뺌 / 이름마다 하나인 것(속성 세트·재질) / 모름 */
export function fateOf(cls: string, name: string): 'move' | 'leave' | 'sets' | null {
  const at = `${cls}.${name}`;
  if (at === 'IFCRELAGGREGATES.RelatedObjects') return 'leave';
  if (at === 'IFCRELDEFINESBYPROPERTIES.RelatedObjects' || at === 'IFCRELASSOCIATESMATERIAL.RelatedObjects') return 'sets';
  return /^IFCREL((CONTAINEDIN|REFERENCEDIN)SPATIALSTRUCTURE\.RelatingStructure|REFERENCEDINSPATIALSTRUCTURE\.RelatedElements|(AGGREGATES|NESTS)\.RelatingObject|SERVICESBUILDINGS\.RelatedBuildings|ASSIGNSTOPRODUCT\.RelatingProduct|(ASSIGNS\w+|SCHEDULESCOSTITEMS|OCCUPIESSPACES|ASSOCIATES(CLASSIFICATION|DOCUMENT|LIBRARY|APPROVAL|CONSTRAINT|APPLIEDVALUE))\.RelatedObjects)$/.test(at) ? 'move' : null;
}

// ───────────────────────── 층 읽기 ─────────────────────────

const keyOf = (name: string): string => name.normalize('NFC').trim().toLowerCase();

/** 개체의 내용을 번호와 GlobalId를 빼고 적은 글. 값은 SI로 바꿔, 단위가 다른 파일의 같은 값이 같은 글이 되게 한다 */
function contentOf(store: IfcStore): (id: ExpressId) => string {
  const units = modelUnits(store).byType;
  const memo = new Map<ExpressId, string>();
  const of = (id: ExpressId): string => {
    const hit = memo.get(id);
    if (hit !== undefined) return hit;
    memo.set(id, '~');
    const e = store.get(id);
    if (!e) return '?';
    const defs = store.schema.table.attrs[store.type(id)] ?? [];
    const unit = (name: string): boolean => ref(attr(store, id, name)) > 0;
    // 값마다 다른 단위를 적는 것은 수를 그대로 견준다
    const asIs = defs.some((d) => /.Unit$|^UnitComponent$/.test(d.name) && unit(d.name)) || !!ref(attr(store, ref(attr(store, id, 'EnumerationReference')), 'Unit'));
    const said = unit('Unit') ? readUnit(store, ref(attr(store, id, 'Unit'))) : undefined;
    const number = (v: number, measure: string): string => {
      const kind = measureUnitType(measure);
      const u: UnitInfo | undefined = asIs ? undefined : (said ?? (kind ? units.get(kind) : undefined));
      return u ? `${u.type}:${(v * u.toSI + (u.offset ?? 0)).toPrecision(10)}` : String(v);
    };
    const text = (v: StepValue | undefined, measure = '', free = false): string => {
      if (Array.isArray(v)) {
        const list = v.map((x) => text(x, measure));
        return `(${(free ? list.sort() : list).join()})`;
      }
      if (typeof v === 'number') return number(v, measure);
      if (typeof v === 'string') return JSON.stringify(v);
      if (v instanceof StepTyped) return `${v.type}(${text(v.value, v.type)})`;
      if (v instanceof StepEnum) return `.${v.value}.`;
      if (v instanceof StepBinary) return `"${v.hex}"`;
      if (v instanceof StepRef) return store.isA(v.id, 'IFCOBJECTDEFINITION') ? `<${store.guid(v.id) ?? ''}>` : of(v.id);
      return v === DERIVED ? '*' : '$';
    };
    const root = store.isA(id, 'IFCROOT');
    const out = `${e.type}{${e.args
      .map((v, i) => {
        const def = defs[i];
        if ((root && i < 2) || (def?.name === 'Unit' && (said || !unit('Unit')))) return '';
        return text(v, def?.type.k === 'defined' ? def.type.name : '', def?.type.k === 'set');
      })
      .join(';')}}`;
    memo.set(id, out);
    return out;
  };
  return of;
}

/** 관계에 달린 속성·수량 세트들(IFC4는 여럿을 한 번에 적을 수 있다)이나 재질의 이름과 내용 */
function wornIn(store: IfcStore, rel: ExpressId, content: (id: ExpressId) => string): [string, string][] {
  if (store.isA(rel, 'IFCRELASSOCIATESMATERIAL')) return [[MATERIAL, content(ref(attr(store, rel, 'RelatingMaterial')))]];
  const v = attr(store, rel, 'RelatingPropertyDefinition');
  return refs(v instanceof StepTyped ? v.value : Array.isArray(v) ? v : v ? [v] : [])
    .filter((id) => store.has(id))
    .map((set) => [str(attr(store, set, 'Name')), content(set)]);
}
/** 도·분·초(와 백만분의 초)를 초로. 적지 않았으면 NaN */
const arcOf = (v: StepValue | undefined): number => (Array.isArray(v) && v.length ? v.reduce((sum: number, x, i) => sum + numOf(x) * ([3600, 60, 1, 1e-6][i] ?? NaN), 0) : NaN);

/** 놓을 자리와 단위 */
export interface PlaceFrame {
  /** 그 파일의 배치 좌표 → 처음 연 파일의 배치 좌표 */
  S: M4;
  /** 그 파일의 배치 좌표 → 처음 연 파일의 모형 좌표(형상 문맥의 좌표계와 맞춘 자리) */
  model: M4;
  /** 그 파일의 길이에 곱할 배율 */
  by: number;
  /** 처음 연 파일의 길이 단위(m) */
  k: number;
  /** 배치가 없는 건물의 높이(m) */
  ground: number;
  /** 층의 열쇠에 적을 파일의 이름표(처음 연 파일은 빈 글) */
  file: string;
}

/** 파일의 층들을 처음 연 파일의 좌표로. 건물이나 대지도 묶으면 그것들까지, 바깥 것부터 */
export function placesOf(store: IfcStore, join: readonly MergeRank[], { S, model, by, k, ground, file }: PlaceFrame): MergePlace[] {
  const ranks = RANKS.filter((r) => r === 'storey' || join.includes(r)).map((rank) => [rank, store.idsOf(CLASS[rank])] as const);
  if (!ranks.some(([, ids]) => ids.length)) return [];
  const parentOf = new Map<ExpressId, ExpressId>();
  for (const rel of store.idsOf('IFCRELAGGREGATES')) {
    const parent = ref(attr(store, rel, 'RelatingObject'));
    for (const id of refs(attr(store, rel, 'RelatedObjects'))) if (store.has(parent) && id !== parent && !parentOf.has(id)) parentOf.set(id, parent);
  }
  const placed = new Map<ExpressId, M4 | null>();
  /** 배치의 행렬(그 파일의 단위 → 처음 연 파일의 단위). 배치가 없거나 셈할 수 없으면 null */
  const matrix = (id: ExpressId): M4 | null => {
    const at = ref(attr(store, id, 'ObjectPlacement'));
    let m = placed.get(at);
    if (m === undefined) {
      let sure = store.has(at);
      const w = sure ? worldMatrix(store, at, { warn: () => (sure = false) }) : identity();
      placed.set(at, (m = sure && w.every(Number.isFinite) ? w.map((v, i) => (i > 11 && i < 15 ? v * by : v)) : null));
    }
    return m;
  };
  /** 배치의 원점(처음 연 파일의 모형 좌표 m) */
  const spotOf = (id: ExpressId): number[] | undefined => {
    const m = id ? matrix(id) : null;
    return m ? transformPoint(model, [m[12]!, m[13]!, m[14]!]).map((v) => v * k) : undefined;
  };
  const heightOf = (id: ExpressId): number | undefined => spotOf(id)?.[2];
  const levels = storeyLevels(store, parentOf, heightOf, ground);
  const content = contentOf(store);
  const sets = new Map<ExpressId, [string, string][]>(ranks.flatMap(([, ids]) => Array.from(ids, (id): [ExpressId, [string, string][]] => [id, []])));
  for (const cls of ['IFCRELDEFINESBYPROPERTIES', 'IFCRELASSOCIATESMATERIAL'])
    for (const rel of store.idsOf(cls, true)) {
      const on = refs(attr(store, rel, 'RelatedObjects')).filter((id) => sets.has(id));
      if (on.length) for (const set of wornIn(store, rel, content)) for (const id of on) sets.get(id)!.push(set);
    }
  const project = store.idsOf('IFCPROJECT')[0];
  const metre = modelUnits(store).toMetre;
  // 합친 파일의 층 목록은 배치가 없는 건물을 0에 둔다
  const groundOf = (hall: ExpressId): number => heightOf(hall) ?? 0;
  /** 건물마다 든 IfcFacilityPart의 높이들 */
  const parts = new Map<ExpressId, number[]>();
  for (const id of store.idsOf('IFCFACILITYPART', true)) {
    const [own, { house }] = [heightOf(id), levels(id)];
    if (own !== undefined) (parts.get(house) ?? parts.set(house, []).get(house)!).push(own);
  }
  const textOf = (id: ExpressId, name: string): string => {
    const v = attr(store, id, name);
    if (name === 'Elevation') return typeof v === 'number' ? name : '';
    if (typeof v === 'number') return String(Number((v * metre).toPrecision(12)));
    if (Array.isArray(v)) return Number.isFinite(arcOf(v)) ? String(Number(arcOf(v).toFixed(6))) : '';
    const said = ref(v) ? content(ref(v)) : str(v).trim();
    // 칸을 하나도 채우지 않은 주소는 적지 않은 것이다
    return ref(v) && !/[^$;]/.test(said.replace(/^\w+\{|\}$/g, '')) ? '' : said;
  };
  return ranks.flatMap(([rank, ids]) =>
    Array.from(ids, (id): MergePlace => {
      let [kind, house, houseName, hall]: [string, string | null, string, ExpressId] = [(attr(store, id, 'CompositionType') as StepEnum | null)?.value ?? 'ELEMENT', null, '', 0];
      let top = id;
      const inside: ExpressId[] = [];
      for (let p = parentOf.get(id), guard = 0; p !== undefined && guard < 10_000; p = parentOf.get(p), guard++) {
        const up = (top = p);
        if (store.isA(up, CLASS[rank])) inside.push(up);
        if (house === null && OUTER[rank].some((cls) => store.isA(up, cls))) house = keyOf((houseName = str(attr(store, (hall = up), 'Name'))));
      }
      if (inside.length) kind = INNER;
      else if (top !== project) kind = LOOSE;
      const at = ref(attr(store, id, 'ObjectPlacement'));
      const own = matrix(id);
      const label = str(attr(store, id, 'Name')).trim();
      const same = { rank, id, from: [`${file}#${id}`], label, name: keyOf(label), kind, house, houseName: houseName.trim(), seat: own ? at : 0, at: Array.from(own ? mul(S, own) : identity()), sets: sets.get(id)!, texts: TEXTS[rank].map((n) => textOf(id, n)), own: heightOf(id) ?? NaN, hall: hall ? `${file}#${hall}` : '', inside };
      if (rank !== 'storey') {
        const [x = NaN, y = NaN, z = NaN] = spotOf(id) ?? [];
        const site = rank === 'site';
        return { ...same, z, said: numOf(attr(store, id, site ? 'RefElevation' : 'ElevationOfRefHeight')) * metre, spot: [x, y], ...(site ? { geo: [arcOf(attr(store, id, 'RefLatitude')), arcOf(attr(store, id, 'RefLongitude'))] } : {}), rise: NaN, ground: 0, parts: parts.get(id) ?? [] };
      }
      // 셈할 수 없는 배치는 높이도 자리도 알 수 없다
      const { z, said } = at && !own ? { z: NaN, said: NaN } : levels(id);
      return { ...same, z, said, rise: numOf(attr(store, id, 'Elevation')) * metre, ground: groundOf(hall), parts: parts.get(hall) ?? [] };
    }),
  );
}

/** 층 배치가 건물 높이와 다르다(storeyLevels와 같은 자) */
const lifts = ({ own, parts, ground }: MergePlace): boolean => [own, ...parts].some((z) => Math.abs(z - ground) > SAME_HEIGHT);
/** 합친 파일의 층 목록이 셈할 높이(model/spatial.ts storeyLevels와 같은 셈) */
function heights(list: readonly MergePlace[]): number[] {
  const carries = new Set(list.filter(lifts).map((s) => s.hall));
  return list.map((s) => (Number.isFinite(s.own) && (carries.has(s.hall) || !Number.isFinite(s.rise)) ? s.own : s.ground + s.rise));
}

// ───────────────────────── 짝짓기 ─────────────────────────

/** 층을 가리키는 [개체, 인자 자리]들 */
export type Links = ReadonlyMap<ExpressId, readonly (readonly [ExpressId, number])[]>;
export interface Joined {
  /** 이 파일의 층·건물·대지 → 남는 것 */
  pairs: Map<ExpressId, [mine: MergePlace, to: MergePlace]>;
  /** 목록에서 뺄 층: 관계 → [인자 자리, 층들]. 같은 층에 묶은 층이 한 목록에 여럿이면 하나만 남긴다 */
  leave: Map<ExpressId, [number, Set<ExpressId>]>;
  /** 건물이 묶여 남은 층: 남는 건물에서 잰 Elevation(m). 적힌 값 그대로면 undefined */
  rises: Map<ExpressId, number | undefined>;
  /** 앞에 담은 것의 기록(옮겨 붙는 세트와 묶은 층까지) */
  before: MergePlace[];
  /** 이 파일에서 남는 것 */
  rest: MergePlace[];
  /** 사람이 짝지을 수 있는 것 */
  loose: MergeLoose[];
  notes: MergeNote[];
}

const close = (a: number, b: number): boolean => Math.abs(a - b) <= LEVEL;
/** 이름들을 셋까지 */
const few = (names: Iterable<string>): string => {
  const list = [...new Set(names)].filter(Boolean);
  return list.slice(0, 3).join(', ') + (list.length > 3 ? ' …' : '');
};

/** 견줄 것 하나와 그것이 가리키는 층. 사람이 묶은 층(also)은 묶인 층을 가리킨다 */
type Entry = readonly [MergeLevel, MergePlace];

/** 줄 세울 값. 건물·대지는 세 축을 기울여 더해, 같은 높이에 줄지어 선 같은 이름의 건물들도 서로 떨어지게 한다(5 mm 안의 두 점은 9 mm 안에 온다) */
const along = ({ z, spot }: MergeLevel): number => (spot ? z + 0.6180339887 * spot[0] + 0.3247179572 * spot[1] : z);
/** 이름이 같은 층들을 높이 차례로 두고, 가까운 높이의 것만 본다 */
class Levels {
  /** 높이를 아는 것만, along의 차례로 */
  private readonly named = new Map<string, Entry[]>();
  private readonly names = new Set<string>();
  constructor(list: readonly MergePlace[]) {
    for (const to of list)
      for (const s of [to, ...(to.also ?? [])]) {
        if (!s.name) continue;
        this.names.add(s.name).add(`${s.name}\n${s.kind}`);
        if (Number.isFinite(s.z)) (this.named.get(s.name) ?? this.named.set(s.name, []).get(s.name)!).push([s, to]);
      }
    for (const l of this.named.values()) l.sort(([a], [b]) => along(a) - along(b));
  }
  /** 그 이름(과 종류)의 층이 있는지 */
  has(name: string, kind?: string): boolean {
    return this.names.has(kind === undefined ? name : `${name}\n${kind}`);
  }
  /** 그 이름의, 높이를 아는 것들 */
  high(name: string): readonly Entry[] {
    return this.named.get(name) ?? [];
  }
  /** 조건에 맞는 서로 다른 층을 둘까지 */
  two(s: MergeLevel, fits: (x: MergeLevel, to: MergePlace) => boolean): Set<MergePlace> {
    const out = new Set<MergePlace>();
    const l = this.high(s.name);
    const [at, slack] = [along(s), s.spot ? 2 * LEVEL : LEVEL];
    let [lo, hi] = [0, l.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (along(l[mid]![0]) < at - slack) lo = mid + 1;
      else hi = mid;
    }
    for (; lo < l.length && along(l[lo]![0]) <= at + slack && out.size < 2; lo++) if (fits(...l[lo]!)) out.add(l[lo]![1]);
    return out;
  }
}

const whole = (s: MergeLevel): boolean => s.kind !== INNER && s.kind !== LOOSE;
/** 높이가 같은지. 건물·대지는 놓인 점이 같은지 */
const level = (s: MergeLevel, b: MergeLevel): boolean => close(s.z, b.z) && (s.spot ?? []).every((v, i) => close(v, b.spot?.[i] ?? NaN));
/** 이 파일의 층 s를 앞의 층 b에 묶을 수 있는지(이름은 이미 본 뒤) */
const levelFits = (s: MergeLevel, b: MergeLevel): boolean => whole(s) && s.kind === b.kind && level(s, b);
/** 둘 다 적었는데 다르지 않은지 */
const saidFits = (s: MergeLevel, b: MergeLevel): boolean => !(Math.abs(s.said - b.said) > LEVEL) && !(s.geo ?? []).some((v, i) => Math.abs(v - (b.geo?.[i] ?? NaN)) > ARC);
/** 두 점의 거리(m) */
const apartBy = (s: MergeLevel, b: MergeLevel): number => Math.hypot(s.z - b.z, ...(s.spot ?? []).map((v, i) => v - (b.spot?.[i] ?? NaN)));
type Fits = (s: MergeLevel, b: MergeLevel) => boolean;
type Talk = 'hall' | 'storey';
const talkOf = (rank: MergeRank): Talk => (rank === 'storey' ? 'storey' : 'hall');
/** 열쇠에 적힌, 그 파일의 번호 */
const idIn = (key: string): ExpressId => Number(key.slice(key.lastIndexOf('#') + 1));

/**
 * picks는 사람이 고른 짝 [이 파일의 것, 앞에 담은 것의 열쇠]이고 열쇠가 빈 글이면 묶지 않기로 고른 것이다.
 * unit은 말에 적을 길이의 단위와, 이 파일에서 배치가 없는 건물이 겹쳐 본 자리에서 놓이는 높이(m)다
 */
export function joinPlaces(store: IfcStore, join: readonly MergeRank[], before: readonly MergePlace[], all: readonly MergePlace[], links: Links, picks: readonly (readonly [ExpressId, string])[], unit: { k: number; symbol: string; ground: number }): Joined {
  const content = contentOf(store);
  const pairs: Joined['pairs'] = new Map();
  const apart: [why: MergeApart, s: MergePlace, more: string][] = [];
  const aside = (why: MergeApart, s: MergePlace, more = ''): void => void apart.push([why, s, more]);
  /** 앞에 담은 것의 열쇠 → 그것 */
  const fronts = new Map(before.flatMap((b) => b.from.map((key) => [key, b])));

  // 돌리고 옮긴 셈의 끝자리(1e-10 m)는 0이다
  const figure = (v: number): string => (Number.isFinite(v) ? formatNumber(Number(v.toFixed(7)) / unit.k) : '?');
  const length = (v: number): string => `${figure(v)} ${unit.symbol}`.trim();
  const show = (id: ExpressId): string => store.schema.table.display[store.type(id)] ?? store.typeName(id);
  const fate = (id: ExpressId, arg: number): ReturnType<typeof fateOf> => {
    const code = store.type(id);
    return fateOf(code < 0 ? '' : store.schema.table.names[code]!, store.schema.table.attrs[code]?.[arg]?.name ?? '');
  };
  /** 어느 층과도 묶을 수 없게 하는 구조 */
  const stuckOf = (s: MergePlace): Pick<MergeLoose, 'stuck' | 'detail'> => {
    if (!whole(s)) return { stuck: s.kind === INNER ? 'inner' : 'loose' };
    if (ref(attr(store, s.id, 'Representation'))) return { stuck: 'shape' };
    const odd = (links.get(s.id) ?? []).filter(([id, arg]) => !fate(id, arg)).map(([id]) => show(id));
    return odd.length ? { stuck: 'link', detail: few(odd) } : {};
  };

  // ── 사람이 고른 짝 ──
  const chosen = new Map<ExpressId, MergePlace>();
  /** 묶지 않기로 고른 것 */
  const barred = new Set<ExpressId>();
  if (picks.length) {
    const own = new Map(all.map((s) => [s.id, s]));
    for (const [id, key] of picks) {
      const [s, to] = [own.get(id), fronts.get(key)];
      if (!s || !join.includes(s.rank)) continue;
      if (!key) barred.add(id);
      else if (to && to.rank === s.rank && whole(to) && !stuckOf(s).stuck) chosen.set(id, to);
    }
  }

  const leave: Joined['leave'] = new Map();
  /** 남는 층마다 옮겨 붙은 것까지의 세트 */
  const worn = new Map<ExpressId, [string, string][]>();
  const lost: Record<Talk, string[]> = { hall: [], storey: [] };
  /** 묶은 층을 가리키는 관계와 남는 층 → 인자 자리들. 여러 층을 한 층에 묶을 때 본다 */
  const held = new Map<string, Set<number>>();
  /** s를 to에 묶는다. 옮길 수 없는 것이 달렸으면 묶지 않고 그 클래스들을 준다 */
  const tie = (s: MergePlace, to: MergePlace): string[] => {
    const has0 = worn.get(to.id) ?? to.sets;
    const [drops, moves]: [[ExpressId, number][], [string, number][]] = [[], []];
    const [gain, gone]: [[string, string][], string[]] = [[], []];
    const odd: string[] = [];
    for (const [id, arg] of links.get(s.id) ?? []) {
      const what = fate(id, arg);
      if (what === 'leave') drops.push([id, arg]);
      else if (what === 'sets') {
        const sets = wornIn(store, id, content);
        const has = sets.filter(([name, text]) => has0.some(([n, t]) => (name ? n === name : t === text)));
        if (!has.length) for (const set of sets) gain.push(set);
        else if (has.length === sets.length) {
          drops.push([id, arg]);
          for (const [name, text] of has) if (!has0.some(([n, t]) => n === name && t === text)) gone.push(name);
        } else odd.push(show(id));
      } else {
        // 이미 같은 층에 묶은 다른 층과 함께 가리키는 관계: 한 목록이면 하나만 남기고, 서로를 잇는 것이면 제 자신을 잇게 되므로 묶지 않는다
        const key = `${id} ${to.id}`;
        const kin = held.get(key);
        if (!what || (kin && (kin.size > 1 || !kin.has(arg)))) odd.push(show(id));
        else if (kin) drops.push([id, arg]);
        else moves.push([key, arg]);
      }
    }
    if (odd.length) return odd;
    pairs.set(s.id, [s, to]);
    claimed.add(to.from[0]!);
    for (const [id, arg] of drops) (leave.get(id) ?? leave.set(id, [arg, new Set()]).get(id)!)[1].add(s.id);
    for (const [key, arg] of moves) (held.get(key) ?? held.set(key, new Set()).get(key)!).add(arg);
    if (gain.length) {
      const own = worn.get(to.id) ?? worn.set(to.id, [...to.sets]).get(to.id)!;
      for (const set of gain) own.push(set);
    }
    for (const name of gone) lost[talkOf(s.rank)].push(name);
    return odd;
  };

  /** 든 건물(대지)이 묶였으면 남는 것에 든 것으로 */
  const housed = (s: MergePlace): MergePlace => {
    const to = pairs.get(idIn(s.hall))?.[1];
    return to ? { ...s, hall: to.from[0]!, house: to.name, houseName: to.label } : s;
  };
  /** 이 파일의 건물이 묶인 앞의 건물들. 그 층은 그 건물의 층하고만 저절로 묶인다 */
  const claimed = new Set<string>();
  const known = (s: MergeLevel): boolean => claimed.has(s.hall);
  /** 묶지 않기로 고른 건물의 층은 저절로 묶지 않는다 */
  const houseFits: Fits = (s, b) => (known(s) || known(b) ? b.hall === s.hall : (b.house !== null || s.house === null) && !barred.has(idIn(s.hall)));
  const fits: Fits = (s, b) => levelFits(s, b) && saidFits(s, b) && houseFits(s, b);
  const sameHouse: Fits = (s, b) => !!s.house && s.house === b.house;
  const failed = new Map<ExpressId, string>();
  /** 이름과 높이가 같은 짝이 있는 것 */
  const autos = new Set<ExpressId>();
  /** 사람이 달리 고르지 않았으면 묶였을 것 */
  const rivals = new Map<ExpressId, MergePlace>();

  // ── 이름과 높이가 같은 층: 바깥 것부터 ──
  for (const rank of RANKS) {
    if (!join.includes(rank)) continue;
    const mine = all.filter((s) => s.rank === rank).map(housed);
    const [theirs, ours] = [new Levels(before.filter((b) => b.rank === rank)), new Levels(mine)];
    /** 서로 하나씩인 짝 */
    const only = (s: MergePlace, ok: Fits): MergePlace | undefined => {
      const near: MergeLevel[] = [];
      const [to, more] = theirs.two(s, (b) => ok(s, b) && !!near.push(b));
      // 사람이 여러 층을 묶은 층이면 견줄 것마다 따로 센다: 「중층」도 1층에 묶었다고 뒤 파일의 1층이 묶이지 않으면 안 된다
      return to && !more && near.every((b) => ours.two(b, (x) => ok(x, b)).size === 1) ? to : undefined;
    };
    const taken = new Set<ExpressId>();
    const waiting: MergePlace[] = [];
    /** 저절로 묶일 층. 사람이 고른 층이면 그 짝부터 해 보고 나서 */
    const later: [MergePlace, MergePlace][] = [];
    const settle = (s: MergePlace, to: MergePlace): void => {
      if (ref(attr(store, s.id, 'Representation'))) return aside('apartShape', s);
      const odd = barred.has(s.id) ? stuckOf(s).detail : few(tie(s, to));
      if (odd) return aside('apartLink', s, odd);
      autos.add(s.id);
      if (barred.has(s.id)) {
        rivals.set(s.id, to);
        aside('apartPick', s);
      }
    };
    for (const s of mine) {
      if (!s.name) aside('apartBlank', s);
      else if (!theirs.has(s.name)) aside('apartNew', s);
      else if (!whole(s) || !theirs.has(s.name, s.kind)) aside('apartPart', s);
      else if (!Number.isFinite(s.z) || !theirs.high(s.name).length) aside('apartHigh', s);
      else if (!theirs.two(s, (b) => levelFits(s, b)).size) aside('apartLevel', s, s.spot && theirs.high(s.name).length === 1 ? length(apartBy(s, theirs.high(s.name)[0]![0])) : '');
      else if (!theirs.two(s, (b) => levelFits(s, b) && saidFits(s, b)).size) aside('apartSaid', s);
      else if (!theirs.two(s, (b) => fits(s, b)).size) aside('apartHouse', s);
      else {
        const to = only(s, fits) ?? only(s, (x, b) => fits(x, b) && sameHouse(x, b));
        if (!to) waiting.push(s);
        else {
          taken.add(to.id);
          if (chosen.has(s.id)) later.push([s, to]);
          else settle(s, to);
        }
      }
    }
    for (const s of mine) {
      const to = chosen.get(s.id);
      const odd = to ? tie(s, to) : [];
      if (odd.length) failed.set(s.id, few(odd));
    }
    for (const [s, to] of later)
      if (!pairs.has(s.id)) settle(s, to);
      else if (!stuckOf(s).stuck) {
        autos.add(s.id);
        if (pairs.get(s.id)![1] !== to) rivals.set(s.id, to);
      }
    // 짝을 하나로 정하지 못한 층: 맞는 층이 모두 다른 건물의 것이고 저마다 제 건물의 층과 짝이 되었으면 건물이 다른 층이다
    for (const s of waiting) {
      const found = theirs.two(s, (b, to) => fits(s, b) && !(s.house && b.house && b.house !== s.house && taken.has(to.id)));
      aside(found.size ? 'apartTwice' : 'apartHouse', s);
    }
  }

  // ── 남은 층의 든 곳과 높이 ──
  /** 묶인 건물에 든 IfcFacilityPart의 높이까지 */
  const deep = new Map<string, number[]>();
  for (const [s, to] of pairs.values()) if (s.rank === 'building') deep.set(to.from[0]!, [...(deep.get(to.from[0]!) ?? to.parts), ...s.parts]);
  const grown = new Map(
    before.map((b) => {
      const parts = deep.get(b.rank === 'building' ? b.from[0]! : b.hall);
      return [b, { ...b, ...(worn.has(b.id) ? { sets: worn.get(b.id)! } : {}), ...(parts ? { parts } : {}) }];
    }),
  );
  /** 겹쳐 본 자리에서 건물의 0 높이. 배치가 없으면 파일과 함께 옮겨진 자리다 */
  const zero = (house: MergePlace): number => (Number.isFinite(house.own) ? house.own : unit.ground);
  const rises: Joined['rises'] = new Map();
  const rest = all.filter((s) => !pairs.has(s.id)).map((was) => {
    const s = housed(was);
    if (s.rank !== 'storey') return s;
    const house = pairs.get(idIn(was.hall));
    // 층 안의 층은 바깥 층이 묶인 층의 건물로 간다
    const outer = pairs.get(was.inside.find((id) => pairs.has(id)) ?? 0)?.[1];
    if (!house && !outer) return s;
    const { hall, ground } = outer ?? { hall: s.hall, ground: Number.isFinite(house![1].own) ? house![1].own : 0 };
    const now = { ...s, hall, ground, parts: deep.get(hall) ?? outer?.parts ?? house![1].parts };
    if (!house || !Number.isFinite(was.rise)) return now;
    const rise = was.rise + zero(house[0]) - ground;
    const same = Math.abs(rise - was.rise) <= SAME_HEIGHT;
    rises.set(was.id, same ? undefined : rise);
    return same ? now : { ...now, rise };
  });

  // ── 말 ──
  const notes: MergeNote[] = [];
  /** 이름이 없으면 그 파일의 번호로. 건물·대지는 클래스까지 */
  const called = (s: MergePlace): string => (s.rank === 'storey' ? '' : `${show(s.id)} `) + (s.label || s.from[0]!.slice(s.from[0]!.lastIndexOf('#')));
  /** 이름과 두 높이 「1F 0 → 150 mm」 */
  const from = (s: MergePlace, a: number, b: number): string => `${called(s)} ${figure(a)} → ${length(b)}`;
  /** 묶인 건물의 층은 겹쳐 본 자리의 높이에서 달라졌는지 본다 */
  const shifted = (): string[] => {
    const floors = (list: readonly MergePlace[]): MergePlace[] => list.filter((s) => s.rank === 'storey');
    const mine = floors(all).map((s) => {
      const house = pairs.get(idIn(s.hall));
      return house ? { ...s, ground: zero(house[0]) } : s;
    });
    const old = [...floors(before), ...mine];
    const was = new Map(heights(old).map((z, i) => [old[i]!.from[0]!, z]));
    const left = floors([...grown.values(), ...rest]);
    const now = heights(left);
    return left.flatMap((s, i) => {
      const [a, b] = [was.get(s.from[0]!)!, now[i]!];
      return close(a, b) || (Number.isNaN(a) && Number.isNaN(b)) ? [] : [from(s, a, b)];
    });
  };
  for (const talk of ['hall', 'storey'] as const) {
    const note = (code: MergeNote['code'], names: readonly string[]): void => {
      const detail = few(names);
      if (names.length) notes.push({ ...(talk === 'hall' ? { on: talk } : {}), code, n: names.length, ...(detail ? { detail } : {}) });
    };
    const floors = talk === 'storey';
    if (join.some((r) => talkOf(r) === talk)) {
      const both = [...pairs.values()].filter(([s]) => talkOf(s.rank) === talk);
      const labels = (list: readonly (readonly [MergePlace, MergePlace])[]): string[] => list.map(([s]) => called(s));
      /** 앞의 것과 달라 빠지는 것들의 이름 */
      const dropped = (s: MergePlace, to: MergePlace): string[] => [...TEXTS[s.rank].filter((_, i) => s.texts[i] && s.texts[i] !== to.texts[i]), ...(s.kind !== to.kind ? ['CompositionType'] : [])];
      notes.push({ ...(floors ? {} : { on: 'hall' as const }), code: 'group', n: both.length, of: all.filter((s) => talkOf(s.rank) === talk).length - both.length });
      const byHand = both.filter(([s, to]) => chosen.get(s.id) === to);
      if (byHand.length) notes.push({ ...(floors ? {} : { on: 'hall' as const }), code: 'groupPick', n: byHand.length });
      note('groupLevel', both.filter(([s, to]) => !level(s, to)).map(([s, to]) => (floors ? from(s, s.z, to.z) : `${called(s)} ${length(apartBy(s, to))}`)));
      note('groupHouse', both.filter(([s, to]) => s.house && to.house && s.house !== to.house).map(([s, to]) => `${to.houseName} · ${s.houseName}`));
      note('groupBare', labels(both.filter(([s, to]) => s.house !== null && to.house === null)));
      note('groupSet', lost[talk]);
      note('groupText', both.filter(([s, to]) => dropped(s, to).length || (floors && !saidFits(s, to))).map(([s, to]) => (floors ? called(s) : `${called(s)} ${dropped(s, to).join('·')}`)));
      note('groupEmpty', emptied(store, pairs, floors ? 'storey' : 'building').map((id) => `${floors ? '' : show(id)} ${str(attr(store, id, 'Name'))}`.trim()));
    }
    if (floors && pairs.size) {
      note('groupRise', all.flatMap((s) => (rises.get(s.id) === undefined ? [] : [from(s, s.rise, rises.get(s.id)!)])));
      note('groupShift', shifted());
    }
    const reasons = new Map<MergeApart, string[]>();
    for (const [why, s, more] of apart) if (!pairs.has(s.id) && talkOf(s.rank) === talk) (reasons.get(why) ?? reasons.set(why, []).get(why)!).push([floors ? s.label : called(s), more].filter(Boolean).join(' '));
    for (const [why, names] of reasons) note(why, names);
  }

  for (const [s, to] of pairs.values()) {
    const now = grown.get(to)!;
    const { name, kind, z, said, house, hall, spot, geo } = s;
    grown.set(to, { ...now, from: [...now.from, ...s.from], ...(chosen.get(s.id) === to ? { also: [...(now.also ?? []), { name, kind, z, said, house, hall, spot, geo }] } : {}) });
  }
  // 건물과 대지는 몇 안 되므로 저절로 묶인 것도 보여, 다른 건물이면 사람이 풀 수 있게 한다
  const loose = all
    .filter((s) => join.includes(s.rank) && (s.rank !== 'storey' || !pairs.has(s.id) || failed.has(s.id) || chosen.get(s.id) === pairs.get(s.id)![1]))
    .map((s): MergeLoose => {
      const [to, bad, rival] = [pairs.get(s.id)?.[1].from[0], failed.get(s.id), rivals.get(s.id)?.from[0]];
      return { rank: s.rank, id: s.id, name: s.label, z: s.z, ...(s.spot ? { spot: s.spot } : {}), ...(s.rank !== 'storey' && autos.has(s.id) ? { auto: true } : {}), ...stuckOf(s), ...(to ? { to } : {}), ...(bad ? { failed: bad } : {}), ...(rival ? { rival } : {}) };
    });
  return { pairs, leave, rises, before: [...grown.values()], rest, loose, notes };
}

/** 바로 든 층이 모두 묶인 건물들(건물이 모두 묶인 대지들). 저도 묶인 것은 남지 않으므로 뺀다 */
function emptied(store: IfcStore, pairs: Joined['pairs'], rank: 'building' | 'storey'): ExpressId[] {
  const left = new Map<ExpressId, boolean>();
  if (pairs.size)
    for (const rel of store.idsOf('IFCRELAGGREGATES')) {
      const house = ref(attr(store, rel, 'RelatingObject'));
      if (!pairs.has(house) && store.isA(house, OUTER[rank][0]!)) for (const id of refs(attr(store, rel, 'RelatedObjects'))) if (store.isA(id, CLASS[rank])) left.set(house, (left.get(house) ?? false) || !pairs.has(id));
    }
  return [...left].filter(([, some]) => !some).map(([id]) => id);
}
