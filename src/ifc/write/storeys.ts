/**
 * 겹친 파일을 합치며 이름과 높이가 같은 층을 하나로 묶기(60차 — merge.ts). 사용자가 켤 때만 하고, 무엇이 같은 층인지와 옮길 것·버릴 것을 여기서 정한다.
 *
 * 직접 읽은 것은 EXPRESS 세 판(층을 가리킬 수 있는 자리와 역속성의 개수)이고, IFC4.3 문서의 IfcBuildingStorey·IfcLocalPlacement 쪽은 웹 도구가 옮긴 요지로 보았다.
 * 어느 층이 같은 층인지는 명세에 없으므로 모두 스스로 정했다:
 * - 이름: Name만 본다. 앞뒤 빈칸과 대소문자만 다른 것은 같은 이름이고, 빈 이름은 묶지 않는다
 * - 높이: 층 목록과 같은 셈(storeyLevels)으로 낸 바닥 높이를, 맞춘 자리까지 넣어 처음 연 파일의 모형 좌표에서 견준다. 5 mm까지 같은 높이로 본다(반올림의 차이.
 *   구조체와 마감의 차이는 그보다 크다). 두 층에 모두 Elevation이 있으면 건물 + Elevation도 그만큼 같아야 한다
 * - 두 쪽에 그런 층이 하나씩만 있어야 한다. 여럿이면 건물 이름까지 같은 것으로 좁혀 하나씩일 때만 묶는다
 * - 층 안의 층과 프로젝트에 이어지지 않은 층은 묶지 않는다. 안의 층은 바깥 층이 묶이면 그 밑으로 따라간다
 * - 대지와 건물은 묶지 않는다(주소·기준 높이·속성이 파일마다 다르고, 같은 건물인지 이름으로 알 수 없다)
 * - 이름과 높이로 묶이지 않은 층은 사람이 앞의 층과 짝지을 수 있다(61차). 짝은 파일과 그 파일의 번호로 적고, 여러 층을 한 층에 묶을 수 있다. 사람이 고른 것이
 *   이름·높이보다 앞서지만, 고른 짝이 같은 파일의 다른 층이 저절로 묶이는 것을 바꾸지는 않는다. 구조 때문에 묶지 않는 층(stuckOf)은 골라도 묶지 않는다.
 *   뒤에 오는 파일의 층이 사람이 묶은 층과 이름·높이가 같으면(also) 그것이 묶인 층에 묶는다: 같은 말을 파일마다 되풀이하지 않게
 * 층을 가리키는 관계는 표(fateOf)에 있는 자리만 옮긴다. 한 층에 여럿일 수 있는(역속성 [0:?]) 것은 남는 층을 가리키게 하고, 하나뿐이어야 하는 것 가운데
 * 층이 든 건물(Decomposes [0:1])은 남는 층의 것을 쓴다. 표에 없는 자리가 층을 가리키면 묶지 않는다
 */
import type { ExpressId, MergeApart, MergeLevel, MergeLoose, MergeNote, MergeStorey } from '../../contracts';
import { identity, mul, transformPoint, type M4 } from '../../kernel/math';
import { DERIVED, StepBinary, StepEnum, StepRef, StepTyped, type StepValue } from '../../kernel/part21';
import { worldMatrix } from '../geom/objectplacement';
import { SAME_HEIGHT, storeyLevels } from '../model/spatial';
import { measureUnitType, modelUnits, readUnit, type UnitInfo } from '../model/units';
import { attr, formatNumber, numOf, ref, refs, str } from '../model/util';
import type { IfcStore } from '../parse/store';

const STOREY = 'IFCBUILDINGSTOREY';
/** 같은 높이로 볼 차이(m) */
const LEVEL = 0.005 + 1e-9;
/** 층 안의 층, 프로젝트에 이어지지 않은 층 */
const [INNER, LOOSE] = ['-', '?'];

/** 층을 가리키는 자리를 묶을 때 어떻게 하는지: 남는 층으로 옮김 / 목록에서 뺌 / 속성 세트 / 모름 */
export function fateOf(cls: string, name: string): 'move' | 'leave' | 'sets' | null {
  const at = `${cls}.${name}`;
  if (at === 'IFCRELAGGREGATES.RelatedObjects') return 'leave';
  if (at === 'IFCRELDEFINESBYPROPERTIES.RelatedObjects') return 'sets';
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

/** 관계에 달린 속성·수량 세트들(IFC4는 여럿을 한 번에 적을 수 있다) */
function setsIn(store: IfcStore, rel: ExpressId): ExpressId[] {
  const v = attr(store, rel, 'RelatingPropertyDefinition');
  return refs(v instanceof StepTyped ? v.value : Array.isArray(v) ? v : v ? [v] : []).filter((id) => store.has(id));
}

/** 놓을 자리와 단위 */
export interface StoreyFrame {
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

/** 파일의 층들을 처음 연 파일의 좌표로 */
export function storeysOf(store: IfcStore, { S, model, by, k, ground, file }: StoreyFrame): MergeStorey[] {
  const ids = store.idsOf(STOREY);
  if (!ids.length) return [];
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
  const heightOf = (id: ExpressId): number | undefined => {
    const m = id ? matrix(id) : null;
    return m ? transformPoint(model, [m[12]!, m[13]!, m[14]!])[2] * k : undefined;
  };
  const levels = storeyLevels(store, parentOf, heightOf, ground);
  const content = contentOf(store);
  const sets = new Map<ExpressId, [string, string][]>(Array.from(ids, (id) => [id, []]));
  for (const rel of store.idsOf('IFCRELDEFINESBYPROPERTIES', true)) {
    const on = refs(attr(store, rel, 'RelatedObjects')).filter((id) => sets.has(id));
    if (on.length) for (const set of setsIn(store, rel)) for (const id of on) sets.get(id)!.push([str(attr(store, set, 'Name')), content(set)]);
  }
  const project = store.idsOf('IFCPROJECT')[0];
  const metre = modelUnits(store).toMetre;
  // 합친 파일의 층 목록은 배치가 없는 건물을 0에 둔다
  const groundOf = (hall: ExpressId): number => heightOf(hall) ?? 0;
  const lifted = new Set<ExpressId>();
  for (const id of store.idsOf('IFCFACILITYPART', true)) {
    const [own, { house }] = [heightOf(id), levels(id)];
    if (own !== undefined && Math.abs(own - groundOf(house)) > SAME_HEIGHT) lifted.add(house);
  }
  return Array.from(ids, (id): MergeStorey => {
    let [kind, house, houseName]: [string, string | null, string] = [(attr(store, id, 'CompositionType') as StepEnum | null)?.value ?? 'ELEMENT', null, ''];
    let top = id;
    const inside: ExpressId[] = [];
    for (let p = parentOf.get(id), guard = 0; p !== undefined && guard < 10_000; p = parentOf.get(p), guard++) {
      top = p;
      if (store.isA(p, STOREY)) inside.push(p);
      if (house === null && (store.isA(p, 'IFCBUILDING') || store.isA(p, 'IFCFACILITY'))) house = keyOf((houseName = str(attr(store, p, 'Name'))));
    }
    if (inside.length) kind = INNER;
    else if (top !== project) kind = LOOSE;
    const at = ref(attr(store, id, 'ObjectPlacement'));
    const own = matrix(id);
    // 셈할 수 없는 배치는 높이도 자리도 알 수 없다
    const level = levels(id);
    const { z, said } = at && !own ? { z: NaN, said: NaN } : level;
    const label = str(attr(store, id, 'Name')).trim();
    const texts = ['Description', 'ObjectType', 'LongName'].map((n) => str(attr(store, id, n)).trim());
    texts.push(typeof attr(store, id, 'Elevation') === 'number' ? 'Elevation' : '');
    const hall = level.house;
    return {
      id, from: [`${file}#${id}`], label, name: keyOf(label), kind, z, said, house, houseName: houseName.trim(), seat: own ? at : 0, at: Array.from(own ? mul(S, own) : identity()), sets: sets.get(id)!, texts,
      own: heightOf(id) ?? NaN, rise: numOf(attr(store, id, 'Elevation')) * metre, ground: groundOf(hall), hall: hall ? `${file}#${hall}` : '', parts: lifted.has(hall), inside,
    };
  });
}

/** 층 배치가 건물 높이와 다르다(storeyLevels와 같은 자) */
const lifts = (s: MergeStorey): boolean => Math.abs(s.own - s.ground) > SAME_HEIGHT;
/** 합친 파일의 층 목록이 셈할 높이(model/spatial.ts storeyLevels와 같은 셈) */
function heights(list: readonly MergeStorey[]): number[] {
  const carries = new Set(list.filter((s) => s.parts || lifts(s)).map((s) => s.hall));
  return list.map((s) => (Number.isFinite(s.own) && (carries.has(s.hall) || !Number.isFinite(s.rise)) ? s.own : s.ground + s.rise));
}

// ───────────────────────── 짝짓기 ─────────────────────────

/** 층을 가리키는 [개체, 인자 자리]들 */
export type Links = ReadonlyMap<ExpressId, readonly (readonly [ExpressId, number])[]>;
export interface Joined {
  /** 이 파일의 층 → 남는 층 */
  pairs: Map<ExpressId, [mine: MergeStorey, to: MergeStorey]>;
  /** 목록에서 뺄 층: 관계 → [인자 자리, 층들]. 같은 층에 묶은 층이 한 목록에 여럿이면 하나만 남긴다 */
  leave: Map<ExpressId, [number, Set<ExpressId>]>;
  /** 앞에 담은 층의 기록(옮겨 붙는 세트와 묶은 층까지) */
  before: MergeStorey[];
  /** 이 파일에서 남는 층 */
  rest: MergeStorey[];
  /** 사람이 짝지을 수 있는 층 */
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
type Entry = readonly [MergeLevel, MergeStorey];

/** 이름이 같은 층들을 높이 차례로 두고, 가까운 높이의 것만 본다 */
class Levels {
  /** 높이를 아는 것만 */
  private readonly named = new Map<string, Entry[]>();
  private readonly names = new Set<string>();
  constructor(list: readonly MergeStorey[]) {
    for (const to of list)
      for (const s of [to, ...(to.also ?? [])]) {
        if (!s.name) continue;
        this.names.add(s.name).add(`${s.name}\n${s.kind}`);
        if (Number.isFinite(s.z)) (this.named.get(s.name) ?? this.named.set(s.name, []).get(s.name)!).push([s, to]);
      }
    for (const l of this.named.values()) l.sort(([a], [b]) => a.z - b.z);
  }
  /** 그 이름(과 종류)의 층이 있는지 */
  has(name: string, kind?: string): boolean {
    return this.names.has(kind === undefined ? name : `${name}\n${kind}`);
  }
  /** 그 가운데 높이를 아는 것이 있는지 */
  high(name: string): boolean {
    return this.named.has(name);
  }
  /** 조건에 맞는 서로 다른 층을 둘까지 */
  two(s: MergeLevel, fits: (x: MergeLevel, to: MergeStorey) => boolean): Set<MergeStorey> {
    const out = new Set<MergeStorey>();
    const l = this.named.get(s.name) ?? [];
    let [lo, hi] = [0, l.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (l[mid]![0].z < s.z - LEVEL) lo = mid + 1;
      else hi = mid;
    }
    for (; lo < l.length && l[lo]![0].z <= s.z + LEVEL && out.size < 2; lo++) if (fits(...l[lo]!)) out.add(l[lo]![1]);
    return out;
  }
}

const whole = (s: MergeLevel): boolean => s.kind !== INNER && s.kind !== LOOSE;
/** 이 파일의 층 s를 앞의 층 b에 묶을 수 있는지(이름과 높이는 이미 본 뒤) */
const kindFits = (s: MergeLevel, b: MergeLevel): boolean => whole(s) && s.kind === b.kind;
const saidFits = (s: MergeLevel, b: MergeLevel): boolean => !(Number.isFinite(s.said) && Number.isFinite(b.said)) || close(s.said, b.said);
const houseFits = (s: MergeLevel, b: MergeLevel): boolean => b.house !== null || s.house === null;
const fits = (s: MergeLevel, b: MergeLevel): boolean => kindFits(s, b) && saidFits(s, b) && houseFits(s, b);
const sameHouse = (s: MergeLevel, b: MergeLevel): boolean => !!s.house && s.house === b.house;

/** picks는 사람이 고른 짝 [이 파일의 층, 앞에 담은 층의 열쇠], unit은 말에 적을 길이의 단위 */
export function joinStoreys(store: IfcStore, before: readonly MergeStorey[], mine: readonly MergeStorey[], links: Links, picks: readonly (readonly [ExpressId, string])[], unit: { k: number; symbol: string }): Joined {
  const [theirs, ours] = [new Levels(before), new Levels(mine)];
  const content = contentOf(store);
  const pairs: Joined['pairs'] = new Map();
  const apart: [why: MergeApart, s: MergeStorey, more: string][] = [];
  const aside = (why: MergeApart, s: MergeStorey, more = ''): void => void apart.push([why, s, more]);

  /** 서로 하나씩인 짝 */
  const only = (s: MergeStorey, ok: (s: MergeLevel, b: MergeLevel) => boolean): MergeStorey | undefined => {
    const near: MergeLevel[] = [];
    const [to, more] = theirs.two(s, (b) => ok(s, b) && !!near.push(b));
    // 사람이 여러 층을 묶은 층이면 견줄 것마다 따로 센다: 「중층」도 1층에 묶었다고 뒤 파일의 1층이 묶이지 않으면 안 된다
    return to && !more && near.every((b) => ours.two(b, (x) => ok(x, b)).size === 1) ? to : undefined;
  };
  const show = (id: ExpressId): string => store.schema.table.display[store.type(id)] ?? store.typeName(id);
  const fate = (id: ExpressId, arg: number): ReturnType<typeof fateOf> => {
    const code = store.type(id);
    return fateOf(code < 0 ? '' : store.schema.table.names[code]!, store.schema.table.attrs[code]?.[arg]?.name ?? '');
  };
  /** 어느 층과도 묶을 수 없게 하는 구조 */
  const stuckOf = (s: MergeStorey): Pick<MergeLoose, 'stuck' | 'detail'> => {
    if (!whole(s)) return { stuck: s.kind === INNER ? 'inner' : 'loose' };
    if (ref(attr(store, s.id, 'Representation'))) return { stuck: 'shape' };
    const odd = (links.get(s.id) ?? []).filter(([id, arg]) => !fate(id, arg)).map(([id]) => show(id));
    return odd.length ? { stuck: 'link', detail: few(odd) } : {};
  };

  // ── 사람이 고른 짝 ──
  const chosen = new Map<ExpressId, MergeStorey>();
  if (picks.length) {
    const keyed = new Map(before.flatMap((b) => b.from.map((key) => [key, b])));
    const own = new Map(mine.map((s) => [s.id, s]));
    for (const [id, key] of picks) {
      const [s, to] = [own.get(id), keyed.get(key)];
      if (s && to && whole(to) && !stuckOf(s).stuck) chosen.set(id, to);
    }
  }

  const leave: Joined['leave'] = new Map();
  /** 남는 층마다 옮겨 붙은 것까지의 세트 */
  const worn = new Map<ExpressId, [string, string][]>();
  const lost: string[] = [];
  /** 묶은 층을 가리키는 관계와 남는 층 → 인자 자리들. 여러 층을 한 층에 묶을 때 본다 */
  const held = new Map<string, Set<number>>();
  /** s를 to에 묶는다. 옮길 수 없는 것이 달렸으면 묶지 않고 그 클래스들을 준다 */
  const join = (s: MergeStorey, to: MergeStorey): string[] => {
    const has0 = worn.get(to.id) ?? to.sets;
    const [drops, moves]: [[ExpressId, number][], [string, number][]] = [[], []];
    const [gain, gone]: [[string, string][], string[]] = [[], []];
    const odd: string[] = [];
    for (const [id, arg] of links.get(s.id) ?? []) {
      const what = fate(id, arg);
      if (what === 'leave') drops.push([id, arg]);
      else if (what === 'sets') {
        const sets = setsIn(store, id).map((set): [string, string] => [str(attr(store, set, 'Name')), content(set)]);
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
    for (const [id, arg] of drops) (leave.get(id) ?? leave.set(id, [arg, new Set()]).get(id)!)[1].add(s.id);
    for (const [key, arg] of moves) (held.get(key) ?? held.set(key, new Set()).get(key)!).add(arg);
    if (gain.length) {
      const own = worn.get(to.id) ?? worn.set(to.id, [...to.sets]).get(to.id)!;
      for (const set of gain) own.push(set);
    }
    for (const name of gone) lost.push(name);
    return odd;
  };

  // ── 이름과 높이가 같은 층 ──
  const taken = new Set<ExpressId>();
  const waiting: MergeStorey[] = [];
  /** 저절로 묶일 층. 사람이 고른 층이면 그 짝부터 해 보고 나서 */
  const later: [MergeStorey, MergeStorey][] = [];
  const settle = (s: MergeStorey, to: MergeStorey): void => {
    if (ref(attr(store, s.id, 'Representation'))) return aside('apartShape', s);
    const odd = join(s, to);
    if (odd.length) aside('apartLink', s, few(odd));
  };
  for (const s of mine) {
    if (!s.name) aside('apartBlank', s);
    else if (!theirs.has(s.name)) aside('apartNew', s);
    else if (!whole(s) || !theirs.has(s.name, s.kind)) aside('apartPart', s);
    else if (!Number.isFinite(s.z) || !theirs.high(s.name)) aside('apartHigh', s);
    else if (!theirs.two(s, (b) => kindFits(s, b)).size) aside('apartLevel', s);
    else if (!theirs.two(s, (b) => kindFits(s, b) && saidFits(s, b)).size) aside('apartSaid', s);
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
  const failed = new Map<ExpressId, string>();
  for (const s of mine) {
    const to = chosen.get(s.id);
    const odd = to ? join(s, to) : [];
    if (odd.length) failed.set(s.id, few(odd));
  }
  for (const [s, to] of later) if (!pairs.has(s.id)) settle(s, to);
  // 짝을 하나로 정하지 못한 층: 맞는 층이 모두 다른 건물의 것이고 저마다 제 건물의 층과 짝이 되었으면 건물이 다른 층이다
  for (const s of waiting) {
    const found = theirs.two(s, (b, to) => fits(s, b) && !(s.house && b.house && b.house !== s.house && taken.has(to.id)));
    aside(found.size ? 'apartTwice' : 'apartHouse', s);
  }

  const notes: MergeNote[] = [{ code: 'group', n: pairs.size, of: mine.length - pairs.size }];
  const note = (code: MergeNote['code'], names: readonly string[]): void => {
    const detail = few(names);
    if (names.length) notes.push({ code, n: names.length, ...(detail ? { detail } : {}) });
  };
  const both = [...pairs.values()];
  /** 이름이 없으면 그 파일의 번호로 */
  const called = (s: MergeStorey): string => s.label || s.from[0]!.slice(s.from[0]!.lastIndexOf('#'));
  const labels = (list: readonly (readonly [MergeStorey, MergeStorey])[]): string[] => list.map(([s]) => called(s));
  /** 이름과 두 높이 「1F 0 → 150 mm」 */
  const from = (s: MergeStorey, a: number, b: number): string => `${called(s)} ${[a, b].map((v) => (Number.isFinite(v) ? formatNumber(v / unit.k) : '?')).join(' → ')} ${unit.symbol}`.trim();
  const byHand = both.filter(([s, to]) => chosen.get(s.id) === to);
  if (byHand.length) notes.push({ code: 'groupPick', n: byHand.length });
  note('groupLevel', both.filter(([s, to]) => !close(s.z, to.z)).map(([s, to]) => from(s, s.z, to.z)));
  note('groupHouse', both.filter(([s, to]) => s.house && to.house && s.house !== to.house).map(([s, to]) => `${to.houseName} · ${s.houseName}`));
  note('groupBare', labels(both.filter(([s, to]) => s.house !== null && to.house === null)));
  note('groupSet', lost);
  note('groupText', labels(both.filter(([s, to]) => s.texts.some((t, i) => t && t !== to.texts[i]) || s.kind !== to.kind || !saidFits(s, to))));
  note('groupEmpty', emptied(store, pairs));

  // 묶어서 높이를 싣던 층이 빠지거나 층 안의 층이 다른 건물로 가면, 남은 층의 높이가 달리 읽힐 수 있다
  const rest = mine.filter((s) => !pairs.has(s.id)).map((s) => {
    const to = pairs.get(s.inside.find((id) => pairs.has(id)) ?? 0)?.[1];
    return to ? { ...s, hall: to.hall, ground: to.ground, parts: to.parts } : s;
  });
  if (pairs.size) {
    const [was, now] = [heights([...before, ...mine]), heights([...before, ...rest])];
    const old = new Map([...before, ...mine].map((s, i) => [s, was[i]!]));
    const names: string[] = [];
    [...before, ...mine.filter((s) => !pairs.has(s.id))].forEach((s, i) => {
      const [a, b] = [old.get(s)!, now[i]!];
      if (!close(a, b) && !(Number.isNaN(a) && Number.isNaN(b))) names.push(from(s, a, b));
    });
    note('groupShift', names);
  }

  const reasons = new Map<MergeApart, string[]>();
  for (const [why, s, more] of apart) if (!pairs.has(s.id)) (reasons.get(why) ?? reasons.set(why, []).get(why)!).push([s.label, more].filter(Boolean).join(' '));
  for (const [why, names] of reasons) note(why, names);

  const grown = new Map(before.map((b) => [b, worn.has(b.id) ? { ...b, sets: worn.get(b.id)! } : b]));
  for (const [s, to] of both) {
    const now = grown.get(to)!;
    const { name, kind, z, said, house } = s;
    grown.set(to, { ...now, from: [...now.from, ...s.from], ...(chosen.get(s.id) === to ? { also: [...(now.also ?? []), { name, kind, z, said, house }] } : {}) });
  }
  const loose = mine
    .filter((s) => !pairs.has(s.id) || failed.has(s.id) || chosen.get(s.id) === pairs.get(s.id)![1])
    .map((s): MergeLoose => {
      const [to, bad] = [pairs.get(s.id)?.[1].from[0], failed.get(s.id)];
      return { id: s.id, name: s.label, z: s.z, ...stuckOf(s), ...(to ? { to } : {}), ...(bad ? { failed: bad } : {}) };
    });
  return { pairs, leave, before: [...grown.values()], rest, loose, notes };
}

/** 바로 든 층이 모두 묶인 건물들의 이름 */
function emptied(store: IfcStore, pairs: Joined['pairs']): string[] {
  const left = new Map<ExpressId, boolean>();
  if (pairs.size)
    for (const rel of store.idsOf('IFCRELAGGREGATES')) {
      const house = ref(attr(store, rel, 'RelatingObject'));
      if (store.isA(house, 'IFCBUILDING')) for (const id of refs(attr(store, rel, 'RelatedObjects'))) if (store.isA(id, STOREY)) left.set(house, (left.get(house) ?? false) || !pairs.has(id));
    }
  return [...left].filter(([, some]) => !some).map(([id]) => str(attr(store, id, 'Name')).trim());
}
