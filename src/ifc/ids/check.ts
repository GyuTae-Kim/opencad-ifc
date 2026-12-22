/**
 * IDS 검사(40차) — 모델 워커 쪽: 대상 조건(applicability)에 맞는 개체를 찾아 요구(requirements)에 대고, 어긋난 것과 그 까닭을 낸다. IDS를 쓸 때 나눠 받는다.
 * 근거: buildingSMART IDS 1.0의 ids.xsd와 Documentation(entity·attribute·property·classification·material·partof·IFC2X3 대응 표), IFC4 ADD2 TC1의 Object Typing·
 * Property Sets for Objects·Material Association. 다른 검사기의 코드·시험은 보지 않았다. 문서가 정하지 않은 곳의 판단은 README 「IDS 검사」에 적는다.
 *
 * - 클래스 이름은 상속을 보지 않는다(IFCWALL은 IfcWallStandardCase를 잡지 않는다)
 * - 속성 칸(model/psets.ts)은 이름의 대소문자를 가리지 않고 모형 단위로 보이므로 쓰지 않고, 여기서 파일에 적힌 그대로 읽는다
 */
import type { AttrType, EntityStore, ExpressId, IdsCandidates, IdsChecked, IdsEntity, IdsFacet, IdsMiss, IdsNeed, IdsRow, IdsTrouble, IdsWhy } from '../../contracts';
import { DERIVED, StepBinary, StepEnum, StepRef, StepTyped, type StepValue } from '../../kernel/part21';
import { cacheOf, type ModelCache } from '../model/context';
import { psetIndex, typeSetIds } from '../model/psets';
import { typeObjectOf } from '../model/types';
import { defaultUnit, modelUnits, readUnit, unitForMeasure, type UnitInfo } from '../model/units';
import { attr, attrAny, classOf, idsOf, isA, nameOf, ref, refs, str, withUnit } from '../model/util';
import { IFC2X3_NAMES } from './ifc2x3';
import { tester, Unsure, type IfcValue, type Tester } from './value';

/** 조건 하나를 개체 하나에 댄 결과. any: 그런 것이 있기는 하다, hit: 조건에 맞는 것이 있다, 맞지 않으면 까닭(why)과 파일에 적힌 것(detail — 있으면 안 되는 요구에서도 보인다) */
interface Look {
  any: boolean;
  hit: boolean;
  why: IdsWhy;
  detail: string;
}
type Looker = (id: ExpressId) => Look;

/** 풀어 둔 속성 세트. fixed는 IFC가 미리 정한 세트(IfcDoorLiningProperties 등 — IDS가 다루지 않는다) */
interface RawSet {
  name: string;
  fixed: boolean;
  props: [name: string, id: ExpressId][];
}

/** 풀어 둔 세트를 이만큼까지만 쥔다(요소마다 세트가 따로인 큰 모형에서 메모리를 지킨다) */
const KEEP_SETS = 20_000;
/** 까닭에 적는 값의 수 */
const SHOWN = 5;

const PARTS: Record<string, [child: string, whole: string]> = {
  IFCRELAGGREGATES: ['RelatedObjects', 'RelatingObject'],
  IFCRELNESTS: ['RelatedObjects', 'RelatingObject'],
  IFCRELASSIGNSTOGROUP: ['RelatedObjects', 'RelatingGroup'],
  IFCRELCONTAINEDINSPATIALSTRUCTURE: ['RelatedElements', 'RelatingStructure'],
  IFCRELVOIDSELEMENT: ['RelatedOpeningElement', 'RelatingBuildingElement'],
  IFCRELFILLSELEMENT: ['RelatedBuildingElement', 'RelatingOpeningElement'],
};
const QUANTITY: Record<string, string> = {
  IFCQUANTITYLENGTH: 'IFCLENGTHMEASURE', IFCQUANTITYAREA: 'IFCAREAMEASURE', IFCQUANTITYVOLUME: 'IFCVOLUMEMEASURE', IFCQUANTITYCOUNT: 'IFCCOUNTMEASURE',
  IFCQUANTITYWEIGHT: 'IFCMASSMEASURE', IFCQUANTITYTIME: 'IFCTIMEMEASURE', IFCQUANTITYNUMBER: 'IFCNUMERICMEASURE',
};

const listed = (all: Iterable<string>): string => {
  const u = [...new Set(all)];
  return u.slice(0, SHOWN).join(', ') + (u.length > SHOWN ? ', …' : '');
};
const enumOf = (v: StepValue | undefined): string => (v instanceof StepEnum ? v.value : '');
const pushTo = (m: Map<ExpressId, ExpressId[]>, k: ExpressId, v: ExpressId): void => void (m.get(k)?.push(v) ?? m.set(k, [v]));

class Checker {
  private readonly sets = new Map<ExpressId, RawSet | null>();
  private readonly up = new Map<string, Map<ExpressId, ExpressId[]>>();
  private resources?: { classes: Map<ExpressId, ExpressId[]>; sets: Map<ExpressId, ExpressId[]> };
  /** 이번 묶음에서 UNKNOWN을 값으로 본 개체 */
  readonly unknown = new Set<ExpressId>();
  private readonly old: boolean;

  constructor(private readonly store: EntityStore) {
    this.old = store.schemaId === 'IFC2X3';
  }

  // ───────────────────────── 값 읽기 ─────────────────────────

  /** 적힌 값 → 견줄 값들. type은 값에 형이 적히지 않았을 때의 형, unit은 속성에 따로 붙은 단위 */
  private values(v: StepValue | undefined, type: string, unit?: UnitInfo): IfcValue[] {
    if (v === null || v === undefined || v === DERIVED) return [];
    if (v instanceof StepTyped) return this.values(v.value, v.type.toUpperCase(), unit);
    if (Array.isArray(v)) return v.flatMap((x) => this.values(x, type, unit));
    if (typeof v === 'string') return [{ k: 'text', type, v, si: NaN, shown: v }];
    if (v instanceof StepBinary) return [{ k: 'text', type, v: v.hex, si: NaN, shown: v.hex }];
    if (v instanceof StepRef) return [{ k: 'ref', type, v: v.id, si: NaN, shown: this.store.has(v.id) ? nameOf(this.store, v.id) || classOf(this.store, v.id) : '' }];
    const base = this.store.schema.table.defined.get(type);
    if (typeof v === 'number') {
      if (base === 'INTEGER' || (type === 'IFCCOUNTMEASURE' && Number.isInteger(v))) return [{ k: 'int', type, v, si: v, shown: String(v) }];
      const own = unitForMeasure(modelUnits(this.store), type);
      const u = own && (unit ?? own);
      if (!u) return [{ k: 'real', type, v, si: v, shown: String(v) }];
      const changed = u.toSI !== 1 || !!u.offset;
      // 배율을 곱하며 생긴 끝자리(2.4000000000000004)만 없앤다 — 범위 제한은 오차 없이 견준다
      const si = changed ? Number((v * u.toSI + (u.offset ?? 0)).toPrecision(15)) : v;
      return [{ k: 'real', type, v, si, shown: withUnit(v, u.symbol) + (changed ? ` = ${withUnit(si, defaultUnit(own.type).symbol)}` : '') }];
    }
    const name = enumOf(v);
    if (base === 'BOOLEAN' || base === 'LOGICAL') {
      const b = name === 'T' || name === 'TRUE' ? true : name === 'F' || name === 'FALSE' ? false : null;
      return [{ k: 'logic', type, v: b, si: NaN, shown: b === null ? 'UNKNOWN' : b ? 'TRUE' : 'FALSE' }];
    }
    return [{ k: 'text', type, v: name, si: NaN, shown: name }];
  }

  /** 값들이 조건에 맞는지. 조건이 없으면 비지 않은 것이 하나라도 있는지 */
  private fits(id: ExpressId, vals: readonly IfcValue[], want: Tester | null): 'hit' | 'empty' | 'value' {
    const full = vals.filter((x) => x.v !== '');
    if (!full.length) return 'empty';
    if (full.some((x) => x.k === 'logic' && x.v === null)) this.unknown.add(id);
    return !want || (want.every ? full.every(want.test) : full.some(want.test)) ? 'hit' : 'value';
  }

  // ───────────────────────── 갈래 ─────────────────────────

  /** 이 스키마에서 이름 조건에 맞는 클래스들과, 그 이름이 IFC2X3 대응 표의 것이면 형식의 클래스 */
  classes(name: Tester): { codes: Set<number>; mapped: Map<string, string[]> } {
    const { names } = this.store.schema.table;
    const text = (v: string): IfcValue => ({ k: 'text', type: '', v, si: NaN, shown: v });
    const codes = new Set<number>();
    names.forEach((n, i) => name.test(text(n)) && codes.add(i));
    // 표: 요소 클래스 → 형식 클래스들(이름 + TYPE)
    const mapped = new Map<string, string[]>();
    if (this.old) for (const [cls, list] of Object.entries(IFC2X3_NAMES)) for (const n of list) if (name.test(text(n))) mapped.set(cls, [...(mapped.get(cls) ?? []), `${n}TYPE`]);
    return { codes, mapped };
  }

  private predefined(id: ExpressId): string[] {
    const { store } = this;
    const said = (x: ExpressId, texts: string[]): string[] => {
      const p = enumOf(attr(store, x, 'PredefinedType'));
      return p === 'USERDEFINED' ? [p, str(attrAny(store, x, texts))] : p ? [p] : [];
    };
    // 형식이 정하면 형식의 것, 정하지 않았으면(없거나 NOTDEFINED) 요소의 것
    const type = typeObjectOf(store, id);
    const own = (): string[] => said(id, isA(store, id, 'IfcTypeObject') ? ['ElementType', 'ProcessType', 'ResourceType'] : ['ObjectType']);
    const typed = type ? said(type, ['ElementType', 'ProcessType', 'ResourceType']) : [];
    return typed.length && typed[0] !== 'NOTDEFINED' ? typed : own().length ? own() : typed;
  }

  entity(f: IdsEntity): Looker {
    const { store } = this;
    // 문서: 클래스 이름은 대문자로 적는다
    for (const n of f.name.one !== undefined ? [f.name.one] : (f.name.enums ?? [])) if (n !== n.toUpperCase()) throw new Unsure('case', n);
    const { codes, mapped } = this.classes(tester(f.name));
    const want = f.predefined && tester(f.predefined);
    return (id) => {
      const legacy = mapped.get(store.typeName(id));
      if (!codes.has(store.type(id)) && !legacy?.includes(store.typeName(typeObjectOf(store, id)))) return { any: true, hit: false, why: 'class', detail: classOf(store, id) };
      if (!want) return { any: true, hit: true, why: 'class', detail: classOf(store, id) };
      const has = this.predefined(id).filter(Boolean);
      const hit = has.some((v) => want.test({ k: 'text', type: '', v, si: NaN, shown: v }));
      return { any: true, hit, why: 'predefined', detail: listed(has) };
    };
  }

  /** 속성 이름 → 형마다의 자리(이름이 제한이면 여럿일 수 있다) */
  attributes(name: Tester): (code: number) => number[] {
    const { attrs } = this.store.schema.table;
    const seen = new Map<number, number[]>();
    return (code) => {
      let at = seen.get(code);
      if (!at) seen.set(code, (at = (attrs[code] ?? []).flatMap((a, i) => (name.test({ k: 'text', type: '', v: a.name, si: NaN, shown: '' }) ? [i] : []))));
      return at;
    };
  }

  private attribute(f: Extract<IdsFacet, { k: 'attribute' }>): Looker {
    const { store } = this;
    const at = this.attributes(tester(f.name));
    const want = f.value ? tester(f.value) : null;
    const typeOf = (t: AttrType): string => ('of' in t ? typeOf(t.of) : 'name' in t ? t.name.toUpperCase() : '');
    return (id) => {
      const defs = store.schema.table.attrs[store.type(id)] ?? [];
      const out: Look = { any: false, hit: false, why: 'none', detail: '' };
      for (const i of at(store.type(id))) {
        const raw = store.attr(id, i);
        if (raw === null || raw === undefined || raw === DERIVED) continue;
        const vals = this.values(raw, typeOf(defs[i]!.type));
        const fit = this.fits(id, vals, want);
        if (out.any && fit !== 'hit') continue;
        Object.assign(out, { any: true, hit: fit === 'hit', why: fit === 'hit' ? 'value' : fit, detail: listed(vals.map((v) => v.shown)) });
        if (out.hit) return out;
      }
      return out;
    };
  }

  private raw(id: ExpressId): RawSet | null {
    const { store } = this;
    let s = this.sets.get(id);
    if (s !== undefined) return s;
    if (this.sets.size >= KEEP_SETS) this.sets.clear();
    const props = refs(attrAny(store, id, ['HasProperties', 'Quantities', 'Properties', 'ExtendedProperties'])).filter((p) => store.has(p));
    const fixed = isA(store, id, 'IfcPropertySetDefinition') && !isA(store, id, 'IfcPropertySet') && !isA(store, id, 'IfcElementQuantity');
    s = store.has(id) ? { name: str(attr(store, id, 'Name')), fixed, props: props.map((p) => [str(attr(store, p, 'Name')), p]) } : null;
    this.sets.set(id, s);
    return s;
  }

  /** 재질·프로파일·분류처럼 IfcRoot가 아닌 것에 걸린 속성 세트와 분류(처음 물을 때 만든다) */
  private resource(): { classes: Map<ExpressId, ExpressId[]>; sets: Map<ExpressId, ExpressId[]> } {
    if (this.resources) return this.resources;
    const { store } = this;
    const r = (this.resources = { classes: new Map<ExpressId, ExpressId[]>(), sets: new Map<ExpressId, ExpressId[]>() });
    for (const [cls, owner] of [['IfcMaterialProperties', ['Material']], ['IfcProfileProperties', ['ProfileDefinition']]] as const) for (const p of idsOf(store, cls)) pushTo(r.sets, ref(attrAny(store, p, owner)), p);
    for (const x of idsOf(store, 'IfcExternalReferenceRelationship')) for (const o of refs(attr(store, x, 'RelatedResourceObjects'))) pushTo(r.classes, o, ref(attr(store, x, 'RelatingReference')));
    for (const x of idsOf(store, 'IfcMaterialClassificationRelationship')) for (const c of refs(attr(store, x, 'MaterialClassifications'))) pushTo(r.classes, ref(attr(store, x, 'ClassifiedMaterial')), c);
    return r;
  }

  /** 개체에 걸린 세트들: 요소 것 다음에 형식 것(형식 개체면 자기 것) */
  private setsOf(id: ExpressId): { own: RawSet[]; typed: RawSet[] } {
    const { store } = this;
    const read = (ids: readonly ExpressId[]): RawSet[] => ids.map((s) => this.raw(s)).filter((s) => s !== null);
    if (!isA(store, id, 'IfcRoot')) return { own: read(this.resource().sets.get(id) ?? []), typed: [] };
    if (isA(store, id, 'IfcTypeObject')) return { own: read(typeSetIds(store, id)), typed: [] };
    return { own: read(psetIndex(store).defs.get(id) ?? []), typed: read(typeSetIds(store, typeObjectOf(store, id))) };
  }

  private property(f: Extract<IdsFacet, { k: 'property' }>): Looker {
    const text = (v: string): IfcValue => ({ k: 'text', type: '', v, si: NaN, shown: v });
    const [set, name] = [tester(f.set), tester(f.name)];
    const want = f.value ? tester(f.value) : null;
    return (id) => {
      const { own, typed } = this.setsOf(id);
      const named = own.filter((s) => set.test(text(s.name)));
      // 같은 세트의 같은 속성은 요소 것이 형식 것을 덮는다
      const covered = new Set(named.flatMap((s) => s.props.map((p) => `${s.name}\0${p[0]}`)));
      const below = typed.filter((s) => set.test(text(s.name)));
      const sets = [...named, ...below];
      const props = [...named.flatMap((s) => s.props), ...below.flatMap((s) => s.props.filter((p) => !covered.has(`${s.name}\0${p[0]}`)))].filter((p) => name.test(text(p[0])));
      if (!props.length) {
        const fixed = sets.length > 0 && sets.every((s) => s.fixed);
        return { any: false, hit: false, why: fixed ? 'kind' : sets.length ? 'none' : 'noSet', detail: '' };
      }
      let miss: Look | null = null;
      for (const [, p] of props) {
        const l = this.propertyValue(id, p, f.type, want);
        if (l.hit) return l;
        miss ??= l;
      }
      return miss!;
    };
  }

  private propertyValue(id: ExpressId, p: ExpressId, type: string | undefined, want: Tester | null): Look {
    const { store } = this;
    const cls = store.typeName(p);
    const unitAt = (name: string): UnitInfo | undefined => {
      const u = ref(attr(store, p, name));
      return u ? readUnit(store, u) : undefined;
    };
    let vals: IfcValue[];
    let ends: [IfcValue | null, IfcValue | null] | null = null;
    if (QUANTITY[cls]) vals = this.values(store.attr(p, 3), QUANTITY[cls]!, unitAt('Unit'));
    else if (cls === 'IFCPROPERTYSINGLEVALUE') vals = this.values(attr(store, p, 'NominalValue'), '', unitAt('Unit'));
    else if (cls === 'IFCPROPERTYLISTVALUE') vals = this.values(attr(store, p, 'ListValues'), '', unitAt('Unit'));
    else if (cls === 'IFCPROPERTYENUMERATEDVALUE') {
      const e = ref(attr(store, p, 'EnumerationReference'));
      const u = e ? ref(attr(store, e, 'Unit')) : 0;
      vals = this.values(attr(store, p, 'EnumerationValues'), '', u ? readUnit(store, u) : undefined);
    } else if (cls === 'IFCPROPERTYTABLEVALUE') vals = [...this.values(attr(store, p, 'DefiningValues'), '', unitAt('DefiningUnit')), ...this.values(attr(store, p, 'DefinedValues'), '', unitAt('DefinedUnit'))];
    else if (cls === 'IFCPROPERTYBOUNDEDVALUE') {
      const u = unitAt('Unit');
      ends = [this.values(attr(store, p, 'LowerBoundValue'), '', u)[0] ?? null, this.values(attr(store, p, 'UpperBoundValue'), '', u)[0] ?? null];
      vals = ends.filter((x) => x !== null);
    } else return { any: true, hit: false, why: 'kind', detail: classOf(store, p) };
    const shown = ends ? `${ends[0]?.shown ?? ''} ~ ${ends[1]?.shown ?? ''}`.trim() : listed(vals.map((v) => v.shown));
    if (!vals.some((v) => v.v !== '')) return { any: true, hit: false, why: 'empty', detail: '' };
    if (type) {
      const right = vals.filter((v) => v.type === type);
      if (!right.length) return { any: true, hit: false, why: 'type', detail: listed(vals.map((v) => v.type)) };
      vals = right;
    }
    if (ends) return { any: true, hit: !want || want.ends(...ends), why: 'value', detail: shown };
    const fit = this.fits(id, vals, want);
    return { any: true, hit: fit === 'hit', why: fit === 'empty' ? 'empty' : 'value', detail: shown };
  }

  private classification(f: Extract<IdsFacet, { k: 'classification' }>): Looker {
    const { store } = this;
    const system = tester(f.system);
    const code = f.value ? tester(f.value) : null;
    const text = (v: string): IfcValue => ({ k: 'text', type: '', v, si: NaN, shown: v });
    const read = (c: ExpressId): [system: string, code: string] => {
      let top = c;
      // 참조가 층층이 걸렸으면 맨 위의 분류 체계까지
      for (let guard = 0; guard < 32 && top && !isA(store, top, 'IfcClassification'); guard++) top = ref(attr(store, top, 'ReferencedSource'));
      return [top ? str(attr(store, top, 'Name')) : '', str(attrAny(store, c, ['Identification', 'ItemReference']))];
    };
    return (id) => {
      const idx = psetIndex(store).classes;
      const type = typeObjectOf(store, id);
      const ids = isA(store, id, 'IfcRoot') ? [...(idx.get(id) ?? []), ...(type ? (idx.get(type) ?? []) : [])] : (this.resource().classes.get(id) ?? []);
      const all = ids.filter((c) => store.has(c)).map(read);
      if (!all.length) return { any: false, hit: false, why: 'noClassification', detail: '' };
      const inside = all.filter((c) => system.test(text(c[0])));
      if (!inside.length) return { any: false, hit: false, why: 'system', detail: listed(all.map((c) => c[0] || '-')) };
      return { any: true, hit: !code || inside.some((c) => code.test(text(c[1]))), why: 'code', detail: listed(inside.map((c) => c[1])) };
    };
  }

  /** 재질 정의 안의 이름과 갈래들(재질·층·프로파일·구성) */
  private materialNames(root: ExpressId): string[] {
    const { store } = this;
    const out: string[] = [];
    const seen = new Set<ExpressId>([root]);
    for (const m of seen) {
      if (!store.has(m)) continue;
      if (['IfcMaterial', 'IfcMaterialLayer', 'IfcMaterialProfile', 'IfcMaterialConstituent'].some((c) => isA(store, m, c))) for (const a of ['Name', 'Category']) out.push(str(attr(store, m, a)));
      for (const a of ['ForLayerSet', 'ForProfileSet', 'ForProfileEndSet', 'MaterialLayers', 'MaterialProfiles', 'MaterialConstituents', 'Materials', 'Material']) for (const x of refs(attr(store, m, a))) seen.add(x);
    }
    return out.filter(Boolean);
  }

  private material(f: Extract<IdsFacet, { k: 'material' }>): Looker {
    const { store } = this;
    const want = f.value ? tester(f.value) : null;
    const known = new Map<ExpressId, string[]>();
    return (id) => {
      const idx = psetIndex(store).materials;
      const own = idx.get(id) ?? idx.get(typeObjectOf(store, id)) ?? [];
      if (!own.length) return { any: false, hit: false, why: 'noMaterial', detail: '' };
      const names = own.flatMap((m) => known.get(m) ?? known.set(m, this.materialNames(m)).get(m)!);
      return { any: true, hit: !want || names.some((v) => want.test({ k: 'text', type: '', v, si: NaN, shown: v })), why: 'value', detail: listed(names) };
    };
  }

  /** 관계 하나의 「부분 → 전체」 */
  private wholes(rel: string): Map<ExpressId, ExpressId[]> {
    let m = this.up.get(rel);
    if (m) return m;
    this.up.set(rel, (m = new Map()));
    const [child, whole] = PARTS[rel]!;
    for (const r of idsOf(this.store, rel)) {
      const w = ref(attr(this.store, r, whole));
      if (w) for (const c of refs(attr(this.store, r, child))) pushTo(m, c, w);
    }
    return m;
  }

  private partOf(f: Extract<IdsFacet, { k: 'partOf' }>): Looker {
    const rels = f.relation ? f.relation.trim().split(/\s+/) : Object.keys(PARTS);
    const bad = rels.find((r) => !PARTS[r]);
    if (bad !== undefined) throw new Unsure('setting', bad);
    const is = this.entity(f.entity);
    return (id) => {
      const seen = new Set<ExpressId>([id]);
      for (const x of seen) for (const r of rels) for (const w of this.wholes(r).get(x) ?? []) if (this.store.has(w)) seen.add(w);
      seen.delete(id);
      if (!seen.size) return { any: false, hit: false, why: 'noWhole', detail: '' };
      const hit = [...seen].find((w) => is(w).hit);
      return { any: true, hit: !!hit, why: 'whole', detail: hit ? classOf(this.store, hit) : listed([...seen].map((w) => classOf(this.store, w))) };
    };
  }

  looker(f: IdsFacet): Looker {
    switch (f.k) {
      case 'entity':
        return this.entity(f);
      case 'attribute':
        return this.attribute(f);
      case 'property':
        return this.property(f);
      case 'classification':
        return this.classification(f);
      case 'material':
        return this.material(f);
      case 'partOf':
        return this.partOf(f);
      case 'broken':
        throw new Unsure(f.why, f.detail);
    }
  }

  /** 분류가 걸린, IfcRoot가 아닌 것 */
  classified(): Iterable<ExpressId> {
    return this.resource().classes.keys();
  }
}

/** 편집하면 모델 색인과 함께 버린다(model/context.ts) */
const checkers = new WeakMap<ModelCache, Checker>();
function checkerOf(store: EntityStore): Checker {
  const key = cacheOf(store);
  let c = checkers.get(key);
  if (!c) checkers.set(key, (c = new Checker(store)));
  return c;
}

/** 조건들을 풀어 둔다. 셈할 수 없는 것은 null로 두고 troubles에 적는다 */
function lookers(c: Checker, facets: readonly IdsFacet[], troubles: IdsTrouble[], at?: number): (Looker | null)[] {
  return facets.map((f, i) => {
    try {
      return c.looker(f);
    } catch (e) {
      if (!(e instanceof Unsure)) throw e;
      troubles.push([at ?? i, e.why, e.detail]);
      return null;
    }
  });
}

/** 대상 조건에 맞을 수 있는 개체를 형으로 추린다 */
export function idsFind(store: EntityStore, applies: readonly IdsFacet[]): IdsCandidates {
  const c = checkerOf(store);
  const troubles: IdsTrouble[] = [];
  const none = { ids: new Uint32Array(0), troubles, strange: [] };
  if (!applies.length) return { ...none, troubles: [[-1, 'everything', '']] };
  lookers(c, applies, troubles, -1);
  if (troubles.length) return none;
  const ids = new Set<ExpressId>();
  const add = (list: Iterable<ExpressId>): void => {
    for (const id of list) ids.add(id);
  };
  const { table } = store.schema;
  const strange: string[] = [];
  const entity = applies.find((f) => f.k === 'entity');
  const attribute = applies.find((f) => f.k === 'attribute');
  if (entity) {
    const { codes, mapped } = c.classes(tester(entity.name));
    for (const code of codes) add(store.idsOf(code, false));
    for (const cls of mapped.keys()) add(store.idsOf(cls, false));
    const known = new Set([...table.names, ...(store.schemaId === 'IFC2X3' ? Object.values(IFC2X3_NAMES).flat() : [])]);
    for (const n of entity.name.one !== undefined ? [entity.name.one] : (entity.name.enums ?? [])) if (!known.has(n)) strange.push(n);
  } else if (attribute) {
    const at = c.attributes(tester(attribute.name));
    table.names.forEach((_, code) => at(code).length && add(store.idsOf(code, false)));
  } else {
    add(idsOf(store, 'IfcObjectDefinition'));
    if (applies.some((f) => f.k === 'classification')) {
      add(psetIndex(store).classes.keys());
      add(c.classified());
    }
    if (applies.some((f) => f.k === 'property')) for (const cls of ['IfcMaterialDefinition', 'IfcMaterial', 'IfcProfileDef']) add(idsOf(store, cls));
  }
  return { ids: Uint32Array.from(ids).sort(), troubles, strange };
}

/** 후보 ids를 대상 조건과 요구에 댄다. needs가 null이면 대상이 있으면 안 되는 요구라 대상 모두가 어긋난 것 */
export function idsCheck(store: EntityStore, ids: ArrayLike<ExpressId>, applies: readonly IdsFacet[], needs: readonly IdsNeed[] | null): IdsChecked {
  const c = checkerOf(store);
  c.unknown.clear();
  const troubles: IdsTrouble[] = [];
  const scope = lookers(c, applies, [], -1);
  const wants = lookers(c, needs ?? [], troubles);
  const said = new Set<string>();
  /** 셈하다 만난 셈할 수 없는 조건은 한 번만 적는다 */
  const attempt = <T>(at: number, run: () => T): T | null => {
    try {
      return run();
    } catch (e) {
      if (!(e instanceof Unsure)) throw e;
      const key = `${at}\0${e.why}\0${e.detail}`;
      if (!said.has(key)) troubles.push([at, e.why, e.detail]);
      said.add(key);
      return null;
    }
  };
  const applied: ExpressId[] = [];
  const rows: IdsRow[] = [];
  let unknown = 0;
  for (const id of Array.from(ids)) {
    if (!store.has(id) || !attempt(-1, () => scope.every((l) => !!l && l(id).hit))) continue;
    applied.push(id);
    const misses: IdsMiss[] = [];
    needs?.forEach((n, i) => {
      const look = wants[i] && attempt(i, () => wants[i]!(id));
      if (!look) return;
      // 값을 적지 않은 「있으면 안 됨」은 비어 있어도 있는 것이다
      const valued = ('value' in n && n.value !== undefined) || (n.k === 'property' && !!n.type);
      const there = look.hit || (look.any && !valued && (n.k === 'attribute' || n.k === 'property'));
      if (n.must === 'prohibited' ? there : !look.hit && (n.must === 'required' || look.any)) misses.push([i, n.must === 'prohibited' ? 'present' : look.why, look.detail]);
    });
    if (c.unknown.has(id)) unknown++;
    if (misses.length || !needs) rows.push({ id, guid: store.guid(id) ?? '', name: nameOf(store, id), cls: classOf(store, id), misses });
  }
  return { applied: Uint32Array.from(applied), rows, troubles, unknown };
}
