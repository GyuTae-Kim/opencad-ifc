/**
 * 속성 패널 자료: 기본 속성(GlobalId·Name·Tag·PredefinedType…), Pset, Qto(단위 포함), 타입에서 물려받은 세트, 재질, 분류.
 *
 * - Pset·Qto는 IfcRelDefinesByProperties로 붙는다. 타입 객체의 세트는 IfcTypeObject.HasPropertySets(IFC2X3·IFC4)와
 *   타입에 직접 건 IfcRelDefinesByProperties 둘 다 본다.
 * - 같은 이름의 세트가 타입과 요소에 모두 있으면 요소 쪽 속성이 같은 이름의 타입 속성을 덮는다(IFC 규정).
 *   패널에는 요소 세트를 그대로, 타입 세트는 덮이지 않은 속성만 「type」으로 보인다.
 * - 재질은 요소에 없을 때 타입 것을 물려받는다. 분류는 둘 다 보인다.
 */
import type { ElementInfo, EntityStore, ExpressId, PropValue, PropertySetView, PropertyView } from '../../contracts';
import { StepEnum, StepRef, StepTyped, type StepValue } from '../../kernel/part21';
import { cacheOf } from './context';
import { relationViews } from './relations';
import { containerOf } from './spatial';
import { typeIndex, typeObjectOf } from './types';
import { modelUnits, QUANTITY_UNIT, readUnit, scaleUnit, toModelUnit, unitForMeasure, type ModelUnits, type UnitInfo } from './units';
import { decodeValue, valueLabel, type Decoded } from './values';
import { attr, attrAny, classOf, idsOf, isA, nameOf, naturalCompare, numOf, ref, refs, str } from './util';

/** 속성 하나와 검색·색칠용으로 미리 풀어 둔 값 */
export interface PropEntry {
  view: PropertyView;
  /** 표시 글(단위 포함) */
  label: string;
  /** 모형 단위로 맞춘 표시 글 — 색칠 범례·일람표의 글(속성에 다른 단위가 붙어 label과 다를 때만) */
  common?: string;
  /** 숫자면 모형 단위로 맞춘 값 */
  norm?: number;
  /** 숫자의 단위 종류(LENGTHUNIT…) */
  unitType?: string;
  /** norm·bounds·nums의 단위(모형 단위, 모형이 그 종류를 정하지 않았으면 속성에 붙은 단위) — 색칠 범례·일람표 머리, 검색에 단위를 붙인 수 */
  scale?: UnitInfo;
  /** 범위 값(IfcPropertyBoundedValue)의 주어진 하한·상한(norm과 같은 척도) — 「<」·「>」 비교 */
  bounds?: number[];
  /** 열거·목록 값 낱낱의 숫자(norm과 같은 척도) — 「=」·「<」·「>」에 하나라도 맞으면 참 */
  nums?: number[];
  /** 논리 값이면 그 값 */
  bool?: boolean | null;
  /** 열거·목록 값의 낱말들(「=」 비교에 하나라도 맞으면 참) */
  texts: string[];
}

export interface ParsedSet {
  id: ExpressId;
  name: string;
  kind: 'pset' | 'qto';
  entries: PropEntry[];
  /** 소문자 속성 이름 → 속성 */
  byName: Map<string, PropEntry>;
}

export interface PsetIndex {
  /** 개체(요소·타입) → IfcRelDefinesByProperties로 붙은 세트 */
  defs: Map<ExpressId, ExpressId[]>;
  /** 세트 → 관계로 붙은 개체 수 */
  sharedBy: Map<ExpressId, number>;
  /** 개체 → IfcRelAssociatesMaterial의 RelatingMaterial */
  materials: Map<ExpressId, ExpressId[]>;
  /** 개체 → IfcRelAssociatesClassification의 RelatingClassification */
  classes: Map<ExpressId, ExpressId[]>;
  /** 재질·분류 → 관계로 붙은 개체 수 */
  assocShare: Map<ExpressId, number>;
  /** 타입 객체 → 세트(HasPropertySets + 관계) */
  typeSets: Map<ExpressId, ExpressId[]>;
  parsed: Map<ExpressId, ParsedSet | null>;
  /** 재질 정의 → 풀어 둔 재질(여러 요소가 같은 층 세트를 쓴다) */
  materialRead: Map<ExpressId, MaterialRead | null>;
  /** 재질 → 거기 걸린 분류와 속성 세트(처음 재질을 읽을 때 만든다) */
  materialMore?: Map<ExpressId, ExpressId[]>;
}

const push = (m: Map<ExpressId, ExpressId[]>, k: ExpressId, v: ExpressId) => {
  let l = m.get(k);
  if (!l) m.set(k, (l = []));
  if (!l.includes(v)) l.push(v);
};

export function psetIndex(store: EntityStore): PsetIndex {
  const c = cacheOf(store);
  return (c.psets ??= buildPsetIndex(store));
}

function buildPsetIndex(store: EntityStore): PsetIndex {
  const defs = new Map<ExpressId, ExpressId[]>();
  const sharedBy = new Map<ExpressId, number>();
  for (const rel of idsOf(store, 'IfcRelDefinesByProperties')) {
    const objs = refs(attr(store, rel, 'RelatedObjects'));
    // IFC4는 RelatingPropertyDefinition이 세트 묶음(IfcPropertySetDefinitionSet)일 수 있다
    for (const s of refs(attr(store, rel, 'RelatingPropertyDefinition'))) {
      sharedBy.set(s, (sharedBy.get(s) ?? 0) + objs.length);
      for (const o of objs) push(defs, o, s);
    }
  }
  const assocShare = new Map<ExpressId, number>();
  const assoc = (relType: string, relating: string, into: Map<ExpressId, ExpressId[]>) => {
    for (const rel of idsOf(store, relType)) {
      const m = ref(attr(store, rel, relating));
      if (!m) continue;
      const objs = refs(attr(store, rel, 'RelatedObjects'));
      assocShare.set(m, (assocShare.get(m) ?? 0) + objs.length);
      for (const o of objs) push(into, o, m);
    }
  };
  const materials = new Map<ExpressId, ExpressId[]>();
  assoc('IfcRelAssociatesMaterial', 'RelatingMaterial', materials);
  const classes = new Map<ExpressId, ExpressId[]>();
  assoc('IfcRelAssociatesClassification', 'RelatingClassification', classes);
  return { defs, sharedBy, materials, classes, assocShare, typeSets: new Map(), parsed: new Map(), materialRead: new Map() };
}

/** 타입 객체의 세트 id들 */
export function typeSetIds(store: EntityStore, type: ExpressId): ExpressId[] {
  if (!type) return [];
  const idx = psetIndex(store);
  let l = idx.typeSets.get(type);
  if (!l) {
    l = refs(attr(store, type, 'HasPropertySets'));
    for (const s of idx.defs.get(type) ?? []) if (!l.includes(s)) l.push(s);
    idx.typeSets.set(type, l);
  }
  return l;
}

/** 세트 하나를 풀어 캐시한다(Pset·Qto가 아니면 null) */
export function parsedSet(store: EntityStore, id: ExpressId): ParsedSet | null {
  const idx = psetIndex(store);
  let p = idx.parsed.get(id);
  if (p === undefined) {
    p = parseSet(store, id, modelUnits(store));
    idx.parsed.set(id, p);
  }
  return p;
}

/** num: 숫자 값의 맞춘 값·단위 종류·척도 단위(decodeValue 결과) */
function entry(view: PropertyView, num?: Pick<Decoded, 'norm' | 'unitType' | 'scale'>): PropEntry {
  const v = view.value;
  const e: PropEntry = { view, label: valueLabel(v), texts: [] };
  if (num?.norm !== undefined && Number.isFinite(num.norm)) e.norm = num.norm;
  if (num?.unitType) e.unitType = num.unitType;
  if (num?.scale) e.scale = num.scale;
  if (e.norm !== undefined) setCommon(e, inScale(e.norm, e.scale));
  if (v.k === 'bool') e.bool = v.v;
  if (v.k === 'enum') e.texts = v.v;
  else if (v.k === 'list') e.texts = v.v.map(valueLabel);
  return e;
}

const inScale = (v: number, scale: UnitInfo | undefined): PropValue => (scale?.symbol ? { k: 'num', v, unit: scale.symbol } : { k: 'num', v });

function setCommon(e: PropEntry, v: PropValue): void {
  const text = valueLabel(v);
  if (text !== e.label) e.common = text;
}

function parseSet(store: EntityStore, id: ExpressId, units: ModelUnits): ParsedSet | null {
  if (!store.has(id)) return null;
  const name = str(attr(store, id, 'Name'));
  const entries: PropEntry[] = [];
  let kind: ParsedSet['kind'] = 'pset';
  if (isA(store, id, 'IfcPropertySet')) {
    for (const p of refs(attr(store, id, 'HasProperties'))) parseProperty(store, p, units, '', entries, 0);
  } else if (isA(store, id, 'IfcElementQuantity')) {
    kind = 'qto';
    for (const q of refs(attr(store, id, 'Quantities'))) parseQuantity(store, q, units, '', entries, 0);
  } else if (isA(store, id, 'IfcPropertySetDefinition')) {
    // 미리 정한 세트(IfcDoorLiningProperties 등): IfcRoot 뒤의 속성을 그대로 보인다
    fixedEntries(store, id, units, 4, '', entries);
  } else return null;
  const byName = new Map<string, PropEntry>();
  for (const e of entries) if (!byName.has(e.view.name.toLowerCase())) byName.set(e.view.name.toLowerCase(), e);
  return { id, name: name || classOf(store, id), kind, entries, byName };
}

/** 개체의 from번째부터의 속성을 줄로(미리 정한 세트, IFC2X3의 재질 속성 — 다른 개체를 가리키는 것은 뺀다) */
function fixedEntries(store: EntityStore, id: ExpressId, units: ModelUnits, from: number, prefix: string, out: PropEntry[]): void {
  const defs = store.schema.table.attrs[store.type(id)] ?? [];
  for (let i = from; i < defs.length; i++) {
    const v = store.attr(id, i);
    if (v === null || v === undefined || v instanceof StepRef || (Array.isArray(v) && v[0] instanceof StepRef)) continue;
    const def = defs[i]!;
    const measure = def.type.k === 'defined' ? def.type.name : undefined;
    const d = decodeValue(store, v, units, undefined, measure);
    const view: PropertyView = { id, name: prefix + def.name, value: d.value, entity: classOf(store, id), editable: false };
    if (measure) view.valueType = measure.toUpperCase();
    out.push(entry(view, d));
  }
}

function parseProperty(store: EntityStore, id: ExpressId, units: ModelUnits, prefix: string, out: PropEntry[], depth: number): void {
  if (!store.has(id) || depth > 8) return;
  const own = str(attr(store, id, 'Name'));
  const name = prefix ? `${prefix}.${own}` : own;
  const description = str(attr(store, id, 'Description')) || undefined;
  const entity = classOf(store, id);
  const unitRef = ref(attr(store, id, 'Unit'));
  const explicit = unitRef ? readUnit(store, unitRef) : undefined;
  // 겹친 속성(IfcComplexProperty) 안의 값은 고치지 않는다: 편집 명령(setProp)은 세트 바로 아래 속성만 이름으로 찾아,
  // 「Hardware.Handle」을 고치면 겹친 값은 그대로 두고 그 이름의 새 속성을 세트에 더해 파일에 없던 속성이 생겼다
  const make = (value: PropValue, valueType: string | undefined, editable: boolean, num?: Decoded) => {
    const view: PropertyView = { id, name, value, entity, editable: editable && depth === 0 };
    if (depth) view.nested = true;
    if (description) view.description = description;
    if (valueType) view.valueType = valueType;
    const e = entry(view, num);
    out.push(e);
    return e;
  };
  if (isA(store, id, 'IfcPropertySingleValue')) {
    const d = decodeValue(store, attr(store, id, 'NominalValue'), units, explicit);
    // 도·분·초로 보이는 각은 목록이라 글 칸에서 고치지 않는다
    make(d.value, d.valueType, d.valueType !== 'IFCCOMPOUNDPLANEANGLEMEASURE', d);
  } else if (isA(store, id, 'IfcPropertyEnumeratedValue')) {
    const vals = attr(store, id, 'EnumerationValues');
    // 값의 단위는 열거 정의(IfcPropertyEnumeration.Unit)에 있다 — 있으면 모형 단위 대신 그것(없으면 측정 형의 모형 단위)
    const enumRef = ref(attr(store, id, 'EnumerationReference'));
    const enumUnit = enumRef ? ref(attr(store, enumRef, 'Unit')) : 0;
    const unit = enumUnit ? readUnit(store, enumUnit) : undefined;
    const ds = (Array.isArray(vals) ? vals : vals === null || vals === undefined ? [] : [vals as StepValue]).map((x) => decodeValue(store, x, units, unit));
    // 고를 값은 열거 정의에 적힌 것뿐이다(IfcPropertyEnumeratedValue WR21). 정의가 없거나 값이 글·수가 아니면 고치지 않는다(36차)
    const all = enumRef ? attr(store, enumRef, 'EnumerationValues') : null;
    const choices: NonNullable<PropertyView['choices']> = [];
    let plain = Array.isArray(all) && all.length > 0;
    for (const x of Array.isArray(all) ? all : []) {
      const value = x instanceof StepTyped ? x.value : null;
      if (typeof value === 'string' || typeof value === 'number') choices.push({ label: valueLabel(decodeValue(store, x, units, unit).value), value, on: (Array.isArray(vals) ? vals : []).some((y) => y instanceof StepTyped && y.value === value) });
      else plain = false;
    }
    const first = Array.isArray(all) && all[0] instanceof StepTyped ? all[0].type : undefined;
    const e = make({ k: 'enum', v: ds.map((d) => valueLabel(d.value)) }, ds[0]?.valueType ?? first, plain);
    if (e.view.editable) e.view.choices = choices;
    if (ds.some((d) => d.value.k !== 'text')) e.view.values = ds.map((d) => d.value);
    withNums(e, ds);
  } else if (isA(store, id, 'IfcPropertyBoundedValue')) {
    const up = decodeValue(store, attr(store, id, 'UpperBoundValue'), units, explicit);
    const lo = decodeValue(store, attr(store, id, 'LowerBoundValue'), units, explicit);
    // IFC4부터 설정값(SetPointValue — 운전 설정값)이 붙는다(IFC2X3에는 속성이 없어 undefined). 범위 꼴에 자리가 없어 「이름.SetPointValue」 줄로 잇는다
    const sp = decodeValue(store, attr(store, id, 'SetPointValue'), units, explicit);
    const given = [lo, up].filter((d) => d.value.k !== 'none');
    const valueType = up.valueType ?? lo.valueType ?? sp.valueType;
    // 셋 다 수이고 형이 같으면(명세의 WHERE 규칙) 여기서 고친다(37차). 설정값 자리가 없는 줄(IFC2X3)은 하한·상한만
    const three = attr(store, id, 'SetPointValue') === undefined ? [lo, up] : [lo, up, sp];
    const said = three.filter((d) => d.value.k !== 'none');
    // 38차: 날짜·시간·이름처럼 한 줄짜리 글이어도(전에는 수만)
    const plain = said.length > 0 && said.every((d) => plainOf(d) !== null && d.valueType === valueType);
    const editBounds = (e: PropEntry): PropEntry => {
      if (e.view.editable) e.view.bounds = three.map(plainOf);
      return e;
    };
    if (!given.length) {
      // 상한·하한이 모두 없으면(설정값만 있는 속성) 빈 범위 「~」가 아니라 값 없음
      editBounds(make({ k: 'none' }, valueType, plain));
    } else if (given.every((d) => d.value.k === 'num')) {
      const value: PropValue = { k: 'range' };
      if (lo.value.k === 'num') value.lower = lo.value.v;
      if (up.value.k === 'num') value.upper = up.value.v;
      const unit = up.value.k === 'num' ? up.value.unit : lo.value.k === 'num' ? lo.value.unit : undefined;
      if (unit) value.unit = unit;
      const e = editBounds(make(value, valueType, plain));
      // 「<」·「>」 검색은 주어진 하한·상한 중 하나라도 맞으면 참(search) — 표시 글에서 하한만 읽으면 「> 20」이 「10 – 30」을 빠뜨렸다
      const bounds = given.map((d) => d.norm ?? NaN).filter(Number.isFinite);
      if (bounds.length) e.bounds = bounds;
      setScale(e, given);
      if (bounds.length === given.length) {
        const common: PropValue = { k: 'range' };
        if (lo.value.k === 'num') common.lower = lo.norm!;
        if (up.value.k === 'num') common.upper = up.norm!;
        if (e.scale?.symbol) common.unit = e.scale.symbol;
        setCommon(e, common);
      }
    } else {
      // 상한·하한은 IfcValue라 글(IfcLabel·IfcDate…)일 수도 있다 — 범위 꼴(contracts)은 숫자만 받아 버려지고 빈칸이 되었으니 속성 칸의 범위 꼴(「하한 ~ 상한」) 글로 보인다
      const text = (d: Decoded) => valueLabel(d.value);
      editBounds(make({ k: 'text', v: `${text(lo)} ~ ${text(up)}`.trim() }, valueType, plain));
    }
    if (sp.value.k !== 'none') {
      const view: PropertyView = { id, name: `${name}.SetPointValue`, value: sp.value, entity, editable: false };
      // 고칠 때는 위의 범위 줄에서 함께(빈 목록이 그 표시)
      if (plain && !depth) view.bounds = [];
      if (sp.valueType) view.valueType = sp.valueType;
      out.push(entry(view, sp));
    }
  } else if (isA(store, id, 'IfcPropertyListValue')) {
    const vals = attr(store, id, 'ListValues');
    const ds = (Array.isArray(vals) ? vals : []).map((x) => decodeValue(store, x, units, explicit));
    // 형이 하나인 글·수 목록만 한 줄에 값 하나로 고친다(36차). 빈 글이나 줄바꿈이 든 글은 줄로 나눌 수 없다
    const plain = ds.length > 0 && oneType(ds);
    withNums(make({ k: 'list', v: ds.map((d) => d.value) }, ds[0]?.valueType, plain), ds);
  } else if (isA(store, id, 'IfcPropertyTableValue')) {
    const a = attr(store, id, 'DefiningValues');
    const b = attr(store, id, 'DefinedValues');
    // 정의하는 값·정의된 값의 단위는 따로 붙는다(DefiningUnit·DefinedUnit). 없으면 측정 형의 모형 단위
    const unitOf = (name: string) => {
      const u = ref(attr(store, id, name));
      return u ? readUnit(store, u) : undefined;
    };
    const ua = unitOf('DefiningUnit');
    const ub = unitOf('DefinedUnit');
    const da = (Array.isArray(a) ? a : []).map((x) => decodeValue(store, x, units, ua));
    const db = (Array.isArray(b) ? b : []).map((x) => decodeValue(store, x, units, ub));
    const rows: PropValue[] = da.map((x, i) => ({ k: 'list', v: [x.value, db[i]?.value ?? { k: 'none' }] }));
    // 두 열의 길이가 같고 열마다 형이 하나이면(명세 WHERE 규칙) 줄마다 고친다(38차)
    const e = make({ k: 'list', v: rows }, undefined, da.length === db.length && oneType(da) && oneType(db));
    const unit = (d: Decoded | undefined): string => (d?.value.k === 'num' ? (d.value.unit ?? '') : '');
    if (e.view.editable) e.view.table = { types: [da[0]!.valueType!, db[0]!.valueType!], units: [unit(da[0]), unit(db[0])], rows: da.map((d, i) => [plainOf(d)!, plainOf(db[i]!)!]) };
  } else if (isA(store, id, 'IfcPropertyReferenceValue')) {
    const r = ref(attr(store, id, 'PropertyReference'));
    make(r ? { k: 'ref', id: r, label: refLabelOf(store, r, units) } : { k: 'none' }, undefined, false);
  } else if (isA(store, id, 'IfcComplexProperty')) {
    for (const p of refs(attr(store, id, 'HasProperties'))) parseProperty(store, p, units, name, out, depth + 1);
  } else {
    make({ k: 'none' }, undefined, false);
  }
}

/** 글 칸 하나에서 고칠 수 있는 값(수나 한 줄짜리 글). 아니면 null — 빈 글, 줄바꿈이나 앞뒤 빈칸이 든 글, 도·분·초로 보이는 각 */
const plainOf = (d: Decoded): number | string | null =>
  d.valueType === 'IFCCOMPOUNDPLANEANGLEMEASURE' ? null : d.value.k === 'num' ? d.value.v : d.value.k === 'text' && /^[^\r\n]+$/.test(d.value.v) && d.value.v.trim() === d.value.v ? d.value.v : null;
/** 값이 하나 이상이고 모두 형이 같은, 칸에서 고칠 수 있는 값인지 */
const oneType = (ds: readonly Decoded[]): boolean => ds.length > 0 && ds.every((d) => d.valueType && d.valueType === ds[0]!.valueType && plainOf(d) !== null);

/**
 * 열거·목록 값의 숫자들을 검색용으로 단다. 표시 글(「10 mm, 30 mm」)만 두면 「= 30」은 단위를 붙여야만 맞고
 * 「<」·「>」는 글 맨 앞 수(첫 값)만 비교했다 — 범위 값과 같은 「하나라도」 규칙으로 모형 단위 값을 비교한다
 */
function withNums(e: PropEntry, ds: readonly Decoded[]): void {
  const nums = ds.map((d) => (d.value.k === 'num' ? (d.norm ?? NaN) : NaN)).filter(Number.isFinite);
  if (nums.length) e.nums = nums;
  setScale(e, ds);
  // 값이 모두 수일 때만 — 글이 섞인 목록은 적힌 글 그대로 둔다
  if (nums.length && nums.length === ds.length) setCommon(e, { k: 'list', v: nums.map((x) => inScale(x, e.scale)) });
}

/** 범위·열거·목록 값의 척도 단위(검색에 단위를 붙여 넣은 수를 맞출 때 — 27차) */
function setScale(e: PropEntry, ds: readonly Decoded[]): void {
  const scale = ds.find((d) => d.scale)?.scale;
  if (scale) e.scale = scale;
}

/**
 * 참조 속성이 가리키는 것의 이름. Name이 없는 것은 제 속성으로 적는다(30차 — 전에는 사람·주소·재질 층·날짜가 「IfcPerson #70」처럼 번호로만 보였다).
 * 고를 수 있는 것은 IfcObjectReferenceSelect(IFC2X3은 날짜·시각도)
 */
function refLabelOf(store: EntityStore, id: ExpressId, units: ModelUnits): string {
  return nameOf(store, id) || ownLabel(store, id, units) || str(attrAny(store, id, ['Identification', 'Id', 'ItemReference', 'Location'])) || `${classOf(store, id)} #${id}`;
}

function ownLabel(store: EntityStore, id: ExpressId, units: ModelUnits): string {
  const of = (name: string): string => str(attr(store, id, name));
  const at = (name: string): ExpressId => ref(attr(store, id, name));
  const two = (name: string): string => String(numOf(attr(store, id, name)) || 0).padStart(2, '0');
  const join = (l: string[], by: string): string => l.filter(Boolean).join(by);
  if (isA(store, id, 'IfcPerson')) return join([of('GivenName'), of('FamilyName')], ' ');
  if (isA(store, id, 'IfcPersonAndOrganization')) return join([at('ThePerson'), at('TheOrganization')].map((x) => (x ? refLabelOf(store, x, units) : '')), ', ');
  if (isA(store, id, 'IfcAddress')) {
    // 앞 셋(Purpose·Description·UserDefinedPurpose) 뒤의 글과 글 목록(우편 주소의 줄·도시·나라, 전화·전자 우편)
    const n = store.schema.table.attrs[store.type(id)]?.length ?? 0;
    const parts: string[] = [];
    for (let i = 3; i < n; i++) {
      const v = store.attr(id, i);
      if (Array.isArray(v)) parts.push(...v.map(str));
      else if (typeof v === 'string') parts.push(v);
    }
    return join(parts, ', ');
  }
  if (isA(store, id, 'IfcCalendarDate')) return `${numOf(attr(store, id, 'YearComponent'))}-${two('MonthComponent')}-${two('DayComponent')}`;
  if (isA(store, id, 'IfcLocalTime')) return `${two('HourComponent')}:${two('MinuteComponent')}`;
  if (isA(store, id, 'IfcDateAndTime')) return join([at('DateComponent'), at('TimeComponent')].map((x) => (x ? refLabelOf(store, x, units) : '')), ' ');
  return readMaterial(store, id, units)?.label ?? '';
}

const QUANTITY_VALUE = ['LengthValue', 'AreaValue', 'VolumeValue', 'CountValue', 'WeightValue', 'TimeValue', 'NumberValue'];
const QUANTITY_MEASURE: Record<string, string> = {
  IFCQUANTITYLENGTH: 'IFCLENGTHMEASURE', IFCQUANTITYAREA: 'IFCAREAMEASURE', IFCQUANTITYVOLUME: 'IFCVOLUMEMEASURE',
  IFCQUANTITYCOUNT: 'IFCCOUNTMEASURE', IFCQUANTITYWEIGHT: 'IFCMASSMEASURE', IFCQUANTITYTIME: 'IFCTIMEMEASURE',
  IFCQUANTITYNUMBER: 'IFCNUMERICMEASURE',
};

function parseQuantity(store: EntityStore, id: ExpressId, units: ModelUnits, prefix: string, out: PropEntry[], depth: number): void {
  if (!store.has(id) || depth > 8) return;
  const own = str(attr(store, id, 'Name'));
  const name = prefix ? `${prefix}.${own}` : own;
  if (isA(store, id, 'IfcPhysicalComplexQuantity')) {
    for (const q of refs(attr(store, id, 'HasQuantities'))) parseQuantity(store, q, units, name, out, depth + 1);
    return;
  }
  const cls = classOf(store, id).toUpperCase();
  const raw = numOf(attrAny(store, id, QUANTITY_VALUE));
  const unitRef = ref(attr(store, id, 'Unit'));
  const explicit = unitRef ? readUnit(store, unitRef) : undefined;
  const unitType = explicit?.type || QUANTITY_UNIT[cls];
  const unit = explicit ?? (unitType ? units.byType.get(unitType) : undefined);
  const scale = scaleUnit(units, explicit, unitType);
  const value: PropValue = Number.isFinite(raw) ? (unit?.symbol ? { k: 'num', v: raw, unit: unit.symbol } : { k: 'num', v: raw }) : { k: 'none' };
  const view: PropertyView = { id, name, value, entity: cls, editable: false };
  const description = str(attr(store, id, 'Description'));
  if (description) view.description = description;
  if (QUANTITY_MEASURE[cls]) view.valueType = QUANTITY_MEASURE[cls];
  out.push(entry(view, Number.isFinite(raw) ? { norm: toModelUnit(units, raw, explicit), unitType, scale } : undefined));
}

// ── 실효 속성(요소 → 타입 순서) ──

function setNameMatches(want: string, name: string): boolean {
  return want === '' || want === '*' || want.toLowerCase() === name.toLowerCase();
}

/**
 * 요소의 실효 속성 값: 요소 세트에서 먼저 찾고 없으면 타입 세트에서.
 * pset이 '' 또는 '*'이면 아무 세트나. 세트·속성 이름은 대소문자를 가리지 않는다. Qto도 같은 길로 찾는다.
 * 「세트.속성」 글은 첫 점에서 나뉘어 온다 — 그 이름으로 없으면 세트 이름에 점이 든 것으로 보고 다음 점에서 다시 나눈다
 * (34차 — 전에는 「Set v1.2」의 「Width」가 일람표·색칠에서 알림 없이 빈칸이었다)
 */
export function propEntry(store: EntityStore, id: ExpressId, pset: string, prop: string): PropEntry | undefined {
  let e = namedEntry(store, id, pset, prop);
  while (!e && pset && pset !== '*' && prop.includes('.')) {
    const dot = prop.indexOf('.');
    pset += `.${prop.slice(0, dot)}`;
    prop = prop.slice(dot + 1);
    e = namedEntry(store, id, pset, prop);
  }
  return e;
}

function namedEntry(store: EntityStore, id: ExpressId, pset: string, prop: string): PropEntry | undefined {
  const idx = psetIndex(store);
  const key = prop.toLowerCase();
  for (const sid of idx.defs.get(id) ?? []) {
    const s = parsedSet(store, sid);
    if (s && setNameMatches(pset, s.name)) {
      const e = s.byName.get(key);
      if (e) return e;
    }
  }
  for (const sid of typeSetIds(store, typeObjectOf(store, id))) {
    const s = parsedSet(store, sid);
    if (s && setNameMatches(pset, s.name)) {
      const e = s.byName.get(key);
      if (e) return e;
    }
  }
  return undefined;
}

/** Pset이나 Qto가 붙은 개체(요소 + 세트가 있는 타입의 인스턴스) — 속성 검색의 후보 */
export function objectsWithSets(store: EntityStore): Set<ExpressId> {
  const idx = psetIndex(store);
  const out = new Set<ExpressId>(idx.defs.keys());
  for (const [type, inst] of typeIndex(store).instances) if (typeSetIds(store, type).length) for (const i of inst) out.add(i);
  return out;
}

/** 요소(또는 그 타입)에 IfcElementQuantity가 하나라도 있는지 */
export function hasQuantities(store: EntityStore, id: ExpressId): boolean {
  const idx = psetIndex(store);
  const ids = (idx.defs.get(id) ?? []).concat(typeSetIds(store, typeObjectOf(store, id)));
  return ids.some((s) => isA(store, s, 'IfcElementQuantity'));
}

// ── 재질 ──

export interface MaterialInfo {
  views: PropertySetView[];
  /** 색칠·일람표용 이름(층 세트 이름 → 재질 이름들) */
  name: string;
  /** 층 세트의 두께 합(모형 길이 단위). 층 세트가 아니면 undefined */
  thickness?: number;
  source: 'occurrence' | 'type';
}

/** 요소의 재질(요소에 없으면 타입 것). 없으면 undefined */
export function materialOf(store: EntityStore, id: ExpressId): MaterialInfo | undefined {
  const idx = psetIndex(store);
  let source: MaterialInfo['source'] = 'occurrence';
  let mats = idx.materials.get(id);
  if (!mats?.length) {
    const t = typeObjectOf(store, id);
    mats = t ? idx.materials.get(t) : undefined;
    source = 'type';
  }
  if (!mats?.length) return undefined;
  const units = modelUnits(store);
  const views: PropertySetView[] = [];
  const names: string[] = [];
  let thickness: number | undefined;
  for (const m of mats) {
    let r = idx.materialRead.get(m);
    if (r === undefined) {
      r = readMaterial(store, m, units) ?? null;
      if (r) r = { ...r, props: [...r.props, ...materialMore(store, m, units)] };
      idx.materialRead.set(m, r);
    }
    if (!r) continue;
    views.push({ id: r.id, name: r.name, kind: 'material', source, sharedBy: idx.assocShare.get(m) ?? 1, props: r.props });
    names.push(r.label);
    if (r.thickness !== undefined) thickness = (thickness ?? 0) + r.thickness;
  }
  if (!views.length) return undefined;
  const info: MaterialInfo = { views, name: names.join(', '), source };
  if (thickness !== undefined) info.thickness = thickness;
  return info;
}

export interface MaterialRead {
  id: ExpressId;
  name: string;
  label: string;
  props: PropertyView[];
  thickness?: number;
}

/** 재질 정의에 든 재질(IfcMaterial)들 */
function materialsIn(store: EntityStore, id: ExpressId, depth = 0): ExpressId[] {
  if (!store.has(id) || depth > 4) return [];
  if (isA(store, id, 'IfcMaterial')) return [id];
  const at = ['ForLayerSet', 'ForProfileSet', 'ForProfileEndSet', 'MaterialLayers', 'MaterialProfiles', 'MaterialConstituents', 'Materials', 'Material'];
  return [...new Set(at.flatMap((a) => refs(attr(store, id, a))).flatMap((x) => materialsIn(store, x, depth + 1)))];
}

/**
 * 재질에 걸린 분류(IFC4 IfcExternalReferenceRelationship, IFC2X3 IfcMaterialClassificationRelationship)와 재질의 속성(IfcMaterialProperties)을 재질 줄 뒤에 잇는다.
 * 36차 — 전에는 재질에 적은 분류와 밀도·열전도율이 어디에도 보이지 않았다
 */
function materialMore(store: EntityStore, id: ExpressId, units: ModelUnits): PropertyView[] {
  const idx = psetIndex(store);
  let of = idx.materialMore;
  if (!of) {
    idx.materialMore = of = new Map();
    for (const r of idsOf(store, 'IfcExternalReferenceRelationship')) {
      const c = ref(attr(store, r, 'RelatingReference'));
      if (c && isA(store, c, 'IfcClassificationReference')) for (const m of refs(attr(store, r, 'RelatedResourceObjects'))) push(of, m, c);
    }
    for (const r of idsOf(store, 'IfcMaterialClassificationRelationship')) for (const c of refs(attr(store, r, 'MaterialClassifications'))) push(of, ref(attr(store, r, 'ClassifiedMaterial')), c);
    for (const p of idsOf(store, 'IfcMaterialProperties')) push(of, ref(attr(store, p, 'Material')), p);
  }
  const out: PropEntry[] = [];
  for (const m of materialsIn(store, id)) {
    const lead = m === id ? '' : `${nameOf(store, m)}.`;
    for (const x of of.get(m) ?? []) {
      if (isA(store, x, 'IfcMaterialProperties')) {
        const list = refs(attrAny(store, x, ['Properties', 'ExtendedProperties']));
        for (const p of list) parseProperty(store, p, units, lead + (nameOf(store, x) || classOf(store, x)), out, 1);
        // IFC2X3은 IfcMechanicalMaterialProperties처럼 속성을 클래스에 바로 적는다
        if (!list.length) fixedEntries(store, x, units, 1, lead, out);
        continue;
      }
      const code = isA(store, x, 'IfcClassificationNotation') ? refs(attr(store, x, 'NotationFacets')).map((f) => str(attr(store, f, 'NotationValue'))).join(' ') : codeLabel(store, x);
      const system = classificationSystem(store, x);
      out.push(entry({ id: x, name: `${lead}Classification`, value: { k: 'text', v: system ? `${system}: ${code}` : code }, entity: classOf(store, x), editable: false }));
    }
  }
  return out.map((e) => e.view);
}

/** 분류 참조의 「코드 이름」 */
const codeLabel = (store: EntityStore, id: ExpressId): string => [str(attrAny(store, id, ['Identification', 'ItemReference'])), str(attr(store, id, 'Name'))].filter(Boolean).join(' ');

function readMaterial(store: EntityStore, id: ExpressId, units: ModelUnits): MaterialRead | undefined {
  if (!store.has(id)) return undefined;
  const cls = classOf(store, id);
  const text = (v: string): PropValue => ({ k: 'text', v });
  const matName = (m: ExpressId) => str(attr(store, m, 'Name')) || (m ? `${classOf(store, m)} #${m}` : '');
  if (isA(store, id, 'IfcMaterial')) {
    const name = matName(id);
    const props: PropertyView[] = [{ id, name: 'Name', value: text(name), entity: cls, editable: false }];
    for (const a of ['Category', 'Description']) {
      const v = str(attr(store, id, a));
      if (v) props.push({ id, name: a, value: text(v), entity: cls, editable: false });
    }
    return { id, name, label: name, props };
  }
  // 세트 사용(IfcMaterialLayerSetUsage·IfcMaterialProfileSetUsage) → 세트의 줄 뒤에 놓는 값: 층을 쌓는 축과 방향, 기준선에서 떨어진
  // 길이(부호가 있다 — 양수면 축의 양의 쪽), 단면의 기준점 번호. 31차: 전에는 층 두께만 보여 어느 쪽부터 쌓는지 알 수 없었다
  const usage = (set: 'ForLayerSet' | 'ForProfileSet' | 'ForProfileEndSet', names: string[]): MaterialRead | undefined => {
    const r = readMaterial(store, ref(attr(store, id, set)), units);
    if (!r) return undefined;
    const props = [...r.props];
    for (const name of names) {
      const v = attr(store, id, name);
      const n = numOf(v);
      if (Number.isFinite(n)) props.push({ id, name, value: name.startsWith('Cardinal') ? { k: 'num', v: n } : { k: 'num', v: n, unit: units.length.symbol }, entity: cls, editable: false });
      else if (v instanceof StepEnum) props.push({ id, name, value: text(v.value), entity: cls, editable: false });
    }
    return { ...r, props };
  };
  if (isA(store, id, 'IfcMaterialLayerSetUsage')) return usage('ForLayerSet', ['LayerSetDirection', 'DirectionSense', 'OffsetFromReferenceLine', 'ReferenceExtent']);
  if (isA(store, id, 'IfcMaterialProfileSetUsage')) {
    const r = usage('ForProfileSet', ['CardinalPoint', 'ReferenceExtent']);
    // 끝으로 가며 단면이 바뀌는 부재(IfcMaterialProfileSetUsageTapering)는 끝 단면과 그 기준점도(36차)
    const end = r && isA(store, id, 'IfcMaterialProfileSetUsageTapering') ? usage('ForProfileEndSet', ['CardinalEndPoint']) : undefined;
    return r && end ? { ...r, props: [...r.props, ...end.props.map((p) => (p.name === 'CardinalEndPoint' ? p : { ...p, name: `ForProfileEndSet.${p.name}` }))] } : r;
  }
  const layerRow = (layer: ExpressId): [PropertyView, number] => {
    const m = ref(attr(store, layer, 'Material'));
    const t = numOf(attr(store, layer, 'LayerThickness'));
    const own = str(attr(store, layer, 'Name'));
    const view: PropertyView = {
      id: layer,
      name: m ? matName(m) : own || `#${layer}`,
      value: Number.isFinite(t) ? { k: 'num', v: t, unit: units.length.symbol } : { k: 'none' },
      entity: classOf(store, layer),
      valueType: 'IFCLENGTHMEASURE',
      editable: false,
    };
    if (own && m) view.description = own;
    return [view, Number.isFinite(t) ? t : 0];
  };
  if (isA(store, id, 'IfcMaterialLayerSet')) {
    const props: PropertyView[] = [];
    let total = 0;
    const mats: string[] = [];
    for (const l of refs(attr(store, id, 'MaterialLayers'))) {
      const [v, t] = layerRow(l);
      props.push(v);
      mats.push(v.name);
      total += t;
    }
    const setName = str(attr(store, id, 'LayerSetName'));
    return { id, name: setName || cls, label: setName || mats.join(', '), props, thickness: total };
  }
  if (isA(store, id, 'IfcMaterialLayer')) {
    const [v, t] = layerRow(id);
    return { id, name: v.name, label: v.name, props: [v], thickness: t };
  }
  if (isA(store, id, 'IfcMaterialProfileSet')) {
    const props: PropertyView[] = [];
    const mats: string[] = [];
    for (const p of refs(attr(store, id, 'MaterialProfiles'))) {
      const m = ref(attr(store, p, 'Material'));
      const prof = ref(attr(store, p, 'Profile'));
      const profName = prof ? str(attr(store, prof, 'ProfileName')) : '';
      const name = m ? matName(m) : str(attr(store, p, 'Name')) || `#${p}`;
      const view: PropertyView = { id: p, name, value: profName ? text(profName) : { k: 'none' }, entity: classOf(store, p), editable: false };
      const own = str(attr(store, p, 'Name'));
      if (own && m) view.description = own;
      props.push(view);
      mats.push(name);
    }
    const setName = str(attr(store, id, 'Name'));
    return { id, name: setName || cls, label: setName || mats.join(', '), props };
  }
  if (isA(store, id, 'IfcMaterialConstituentSet')) {
    const props: PropertyView[] = [];
    const mats: string[] = [];
    for (const c of refs(attr(store, id, 'MaterialConstituents'))) {
      const m = ref(attr(store, c, 'Material'));
      const own = str(attr(store, c, 'Name'));
      const mn = m ? matName(m) : '';
      const fraction = numOf(attr(store, c, 'Fraction'));
      // 구성의 이름과 재질이 다르면 재질을 값에 적고 비율을 잇는다(36차 — 전에는 비율이 있으면 재질이 풍선 도움말에만 있었다)
      const share: PropValue[] = Number.isFinite(fraction) ? [{ k: 'num', v: fraction }] : [];
      const parts = mn && own ? [text(mn), ...share] : share;
      const value: PropValue = parts.length > 1 ? { k: 'list', v: parts } : (parts[0] ?? { k: 'none' });
      const view: PropertyView = { id: c, name: own || mn || `#${c}`, value, entity: classOf(store, c), editable: false };
      if (own && mn) view.description = mn;
      props.push(view);
      mats.push(mn || own);
    }
    const setName = str(attr(store, id, 'Name'));
    return { id, name: setName || cls, label: setName || mats.join(', '), props };
  }
  if (isA(store, id, 'IfcMaterialList')) {
    const props: PropertyView[] = [];
    const mats: string[] = [];
    for (const m of refs(attr(store, id, 'Materials'))) {
      const n = matName(m);
      props.push({ id: m, name: 'Material', value: text(n), entity: classOf(store, m), editable: false });
      mats.push(n);
    }
    return { id, name: cls, label: mats.join(', '), props };
  }
  return undefined;
}

// ── 분류 ──

/** 분류 체계 이름: ReferencedSource를 거슬러 IfcClassification.Name까지(IFC4는 참조가 층층이 걸릴 수 있다) */
export function classificationSystem(store: EntityStore, id: ExpressId): string {
  let cur = id;
  for (let guard = 0; guard < 16 && cur; guard++) {
    if (isA(store, cur, 'IfcClassification')) return str(attr(store, cur, 'Name'));
    cur = ref(attr(store, cur, 'ReferencedSource'));
  }
  return '';
}

function classificationViews(store: EntityStore, ids: readonly ExpressId[], source: 'occurrence' | 'type'): PropertySetView[] {
  const idx = psetIndex(store);
  const out: PropertySetView[] = [];
  const text = (v: string): PropValue => ({ k: 'text', v });
  for (const c of ids) {
    if (!store.has(c)) continue;
    const cls = classOf(store, c);
    const props: PropertyView[] = [];
    const add = (name: string, v: string) => {
      if (v) props.push({ id: c, name, value: text(v), entity: cls, editable: false });
    };
    let system = '';
    if (isA(store, c, 'IfcClassificationReference')) {
      // IFC2X3 ItemReference, IFC4 Identification
      const idAttr = store.schema.attrIndex(store.type(c), 'Identification') >= 0 ? 'Identification' : 'ItemReference';
      add(idAttr, str(attr(store, c, idAttr)));
      add('Name', str(attr(store, c, 'Name')));
      add('Location', str(attr(store, c, 'Location')));
      add('Description', str(attr(store, c, 'Description')));
      system = classificationSystem(store, c);
      // 참조가 층층이 걸렸으면(IFC4) 상위 단계를 가까운 것부터(36차)
      let up = ref(attr(store, c, 'ReferencedSource'));
      for (let guard = 0; guard < 16 && up && isA(store, up, 'IfcClassificationReference'); guard++) {
        add('ReferencedSource', codeLabel(store, up));
        up = ref(attr(store, up, 'ReferencedSource'));
      }
    } else if (isA(store, c, 'IfcClassification')) {
      system = str(attr(store, c, 'Name'));
      add('Name', system);
      add('Edition', str(attr(store, c, 'Edition')));
      add('Source', str(attr(store, c, 'Source')));
    } else continue;
    out.push({ id: c, name: system || cls, kind: 'classification', source, sharedBy: idx.assocShare.get(c) ?? 1, props });
  }
  return out;
}

/** 요소의 분류(요소 + 타입). 색칠·일람표용 「체계: 번호」 글도 함께 */
export function classificationsOf(store: EntityStore, id: ExpressId): PropertySetView[] {
  const idx = psetIndex(store);
  const own = idx.classes.get(id) ?? [];
  const t = typeObjectOf(store, id);
  const inherited = (t ? (idx.classes.get(t) ?? []) : []).filter((c) => !own.includes(c));
  return classificationViews(store, own, 'occurrence').concat(classificationViews(store, inherited, 'type'));
}

// ── 기본 속성 ──

/** 패널에 보이지 않는 연결 속성(형상·배치·이력은 다른 화면이 다룬다) */
const HIDDEN_ATTRS = new Set(['OwnerHistory', 'ObjectPlacement', 'Representation', 'HasPropertySets', 'RepresentationMaps']);
/** 편집 명령(setAttr)이 고칠 수 있는 속성 */
export const EDITABLE_ATTRS = new Set(['Name', 'Description', 'ObjectType', 'Tag', 'LongName']);
/** 이 세트의 이름(화면 사전 열쇠) */
export const ATTRIBUTES_SET_NAME = '기본 속성';

export function attributeSet(store: EntityStore, id: ExpressId, units: ModelUnits = modelUnits(store)): PropertySetView {
  const t = store.type(id);
  const defs = t >= 0 ? (store.schema.table.attrs[t] ?? []) : [];
  const entity = classOf(store, id);
  const props: PropertyView[] = [];
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i]!;
    if (HIDDEN_ATTRS.has(def.name)) continue;
    const v = store.attr(id, i);
    const editable = EDITABLE_ATTRS.has(def.name);
    if (v instanceof StepRef || (Array.isArray(v) && v.some((x) => x instanceof StepRef))) continue;
    if ((v === null || v === undefined) && !editable) continue;
    const typeName = def.type.k === 'defined' || def.type.k === 'enum' || def.type.k === 'select' ? def.type.name : undefined;
    const d = decodeValue(store, v, units, undefined, def.type.k === 'base' ? def.type.base : typeName);
    const view: PropertyView = { id, name: def.name, value: d.value, entity, editable };
    const vt = d.valueType ?? typeName?.toUpperCase() ?? (def.type.k === 'base' ? def.type.base : undefined);
    if (vt) view.valueType = vt;
    props.push(view);
  }
  return { id, name: ATTRIBUTES_SET_NAME, kind: 'attributes', source: 'occurrence', sharedBy: 1, props };
}

// ── 속성 패널 전체 ──

function setView(s: ParsedSet, source: 'occurrence' | 'type', sharedBy: number, hide?: Set<string>): PropertySetView | null {
  const props = s.entries.filter((e) => !hide?.has(e.view.name.toLowerCase())).map((e) => e.view);
  if (hide && !props.length) return null;
  return { id: s.id, name: s.name, kind: s.kind, source, sharedBy, props };
}

/** 파일의 속성 세트 이름(소문자) → 세트들, 그리고 물어본 세트 이름마다 속성 이름(소문자) → 값의 형(갈리면 null) */
interface SeenTypes {
  sets: Map<string, ExpressId[]>;
  types: Map<string, Map<string, string | null>>;
}

/** 세트를 모두 훑으므로 편집 뒤에도 버리지 않는다(고른 요소의 값이 바뀌어도 파일의 다른 값이 쓴 형은 그대로다) */
const seenTypes = new WeakMap<EntityStore, SeenTypes>();

/** 같은 파일의 같은 이름의 세트에서 그 속성의 값들이 쓴 형. 값이 하나도 없거나 형이 갈리면 undefined */
function likelyType(store: EntityStore, set: string, prop: string): string | undefined {
  let seen = seenTypes.get(store);
  if (!seen) {
    seenTypes.set(store, (seen = { sets: new Map(), types: new Map() }));
    for (const id of idsOf(store, 'IfcPropertySet')) {
      const name = nameOf(store, id).toLowerCase();
      const same = seen.sets.get(name);
      if (same) same.push(id);
      else seen.sets.set(name, [id]);
    }
  }
  const key = set.toLowerCase();
  let types = seen.types.get(key);
  if (!types) {
    seen.types.set(key, (types = new Map()));
    for (const id of seen.sets.get(key) ?? [])
      for (const p of refs(attr(store, id, 'HasProperties'))) {
        const v = attr(store, p, 'NominalValue');
        if (!(v instanceof StepTyped)) continue;
        const name = nameOf(store, p).toLowerCase();
        const had = types.get(name);
        types.set(name, had === undefined || had === v.type ? v.type : null);
      }
  }
  return types.get(prop.toLowerCase()) ?? undefined;
}

/**
 * 표준 세트의 속성 형(36차) — buildingSMART IFC4.3 명세의 세트 쪽(Pset_WallCommon·SlabCommon·ColumnCommon·BeamCommon·DoorCommon·WindowCommon·SpaceCommon)에
 * 적힌 것과 IFC4 ADD2 TC1 명세의 Pset_StairCommon·Pset_CoveringCommon 쪽에 적힌 것(37차)만. 같은 이름의 속성은 이 아홉 세트에서 형이 같다.
 * 열거로 적는 Status는 뺀다. 읽지 않은 세트의 형은 넘겨짚지 않는다
 */
const STANDARD_SETS = /^pset_(wall|slab|column|beam|door|window|space|stair|covering)common$/i;
const STANDARD_TYPES: Record<string, string> = {
  IFCIDENTIFIER: 'reference',
  IFCLABEL: 'firerating acousticrating surfacespreadofflame securityrating durabilityrating hygrothermalrating watertightnessrating mechanicalloadrating windloadrating flammabilityrating fragilityrating',
  IFCTEXT: 'finish',
  IFCBOOLEAN: 'isexternal loadbearing combustible extendtostructure compartmentation handicapaccessible publiclyaccessible fireexit hasdrive selfclosing smokestop hassillexternal hassillinternal hasnonskidsurface',
  IFCTHERMALTRANSMITTANCEMEASURE: 'thermaltransmittance',
  IFCVOLUMETRICFLOWRATEMEASURE: 'infiltration',
  IFCPOSITIVERATIOMEASURE: 'glazingareafraction',
  IFCPLANEANGLEMEASURE: 'pitchangle slope roll',
  IFCPOSITIVELENGTHMEASURE: 'span riserheight treadlength walkinglineoffset treadlengthatoffset treadlengthatinnerside waistthickness requiredheadroom',
  IFCLENGTHMEASURE: 'nosinglength',
  IFCCOUNTMEASURE: 'numberofriser numberoftreads',
  IFCAREAMEASURE: 'grossplannedarea netplannedarea',
};

function standardType(set: string, prop: string): string | undefined {
  return STANDARD_SETS.test(set) ? Object.keys(STANDARD_TYPES).find((t) => STANDARD_TYPES[t]!.split(' ').includes(prop.toLowerCase())) : undefined;
}
/** 값이 하나도 적히지 않은 속성에 어울리는 형: 파일의 같은 이름의 속성이 쓴 것, 없으면 표준 세트의 것. 모르면 undefined */
export const guessType = (store: EntityStore, set: string, prop: string): string | undefined => likelyType(store, set, prop) ?? standardType(set, prop);

/** 요소에 붙은 세트와, 형식에서 물려받은 세트(hide — 같은 이름의 요소 세트가 덮은 속성, 소문자) */
export function effectiveSets(store: EntityStore, id: ExpressId, type: ExpressId): { set: ParsedSet; source: 'occurrence' | 'type'; hide?: Set<string> }[] {
  // 타입 객체를 고르면 그 타입의 세트(HasPropertySets 포함)가 자기 세트다
  const ownIds = isA(store, id, 'IfcTypeObject') ? typeSetIds(store, id) : (psetIndex(store).defs.get(id) ?? []);
  const occ = ownIds.map((s) => parsedSet(store, s)).filter((s): s is ParsedSet => !!s);
  const typeSets = typeSetIds(store, type)
    .map((s) => parsedSet(store, s))
    .filter((s): s is ParsedSet => !!s && !occ.some((o) => o.id === s.id));
  return [
    ...occ.map((set) => ({ set, source: 'occurrence' as const })),
    ...typeSets.map((set) => {
      const hide = new Set<string>();
      for (const o of occ) if (o.name.toLowerCase() === set.name.toLowerCase()) for (const k of o.byName.keys()) hide.add(k);
      return { set, source: 'type' as const, ...(hide.size ? { hide } : {}) };
    }),
  ];
}

/** 풀어 둔 세트가 most보다 많으면 버린다(모형 전체를 한 번씩 훑는 일 뒤 — 다시 쓰면 다시 푼다) */
export function forgetSets(store: EntityStore, most: number): void {
  const { parsed } = psetIndex(store);
  if (parsed.size > most) parsed.clear();
}

/** 요소 하나의 속성 패널 자료(contracts ElementInfo) */
export function elementInfo(store: EntityStore, id: ExpressId, units: ModelUnits = modelUnits(store), model = 0): ElementInfo {
  const idx = psetIndex(store);
  const info: ElementInfo = {
    ref: { model, id },
    guid: store.guid(id) ?? str(attr(store, id, 'GlobalId')),
    cls: classOf(store, id),
    name: nameOf(store, id),
    sets: [attributeSet(store, id, units)],
  };
  const type = typeObjectOf(store, id);
  if (type) info.type = { id: type, name: nameOf(store, type), cls: classOf(store, type) };
  const container = containerOf(store, id);
  if (container) info.container = { id: container, name: nameOf(store, container) };

  const typeShare = type ? Math.max(1, typeIndex(store).instances.get(type)?.length ?? 0) : 1;
  const views: PropertySetView[] = [];
  for (const { set, source, hide } of effectiveSets(store, id, type)) {
    const v = setView(set, source, source === 'type' ? typeShare : (idx.sharedBy.get(set.id) ?? 1), hide);
    if (v) views.push(v);
  }
  // 값이 빈 속성은 형도 적혀 있지 않다. 고칠 때 쓸 형을 같은 파일에서 찾고, 없거나 갈리면 표준 세트의 형으로 둔다
  for (const v of views)
    v.props = v.props.map((p) => {
      const likely = p.editable && p.value.k === 'none' && !p.valueType ? guessType(store, v.name, p.name) : undefined;
      if (!likely) return p;
      const likelyUnit = unitForMeasure(units, likely)?.symbol;
      return likelyUnit ? { ...p, likely, likelyUnit } : { ...p, likely };
    });
  const rank = (v: PropertySetView) => (v.kind === 'pset' ? 0 : 1);
  views.sort((a, b) => rank(a) - rank(b) || naturalCompare(a.name, b.name) || (a.source === b.source ? 0 : a.source === 'occurrence' ? -1 : 1));
  info.sets.push(...views);

  const mat = materialOf(store, id);
  if (mat) info.sets.push(...mat.views);
  info.sets.push(...classificationsOf(store, id));
  const relations = relationViews(store, id);
  if (relations.length) info.relations = relations;
  return info;
}
