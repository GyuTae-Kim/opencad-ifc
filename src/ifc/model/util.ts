/**
 * 모델 계층 공용 도우미: 이름으로 속성 읽기, 문자열·숫자 꺼내기, 정렬된 id 배열 집합 연산, 숫자 표시.
 * EntityStore(contracts)만 보고 일한다 — 파싱 계층 구현에 기대지 않는다.
 */
import type { EntityStore, ExpressId, SchemaApi, TypeCode } from '../../contracts';
import { StepRef, StepTyped, type StepValue } from '../../kernel/part21';

/** 형 이름 → TypeCode 기억(제품마다 isA를 여러 번 묻는다 — 이름을 대문자로 바꿔 찾는 일을 한 번만) */
const codeCache = new WeakMap<SchemaApi, Map<string, TypeCode>>();

/** 스키마에 없는 형 이름이면 -1 */
export function codeOf(store: EntityStore, name: string): TypeCode {
  let m = codeCache.get(store.schema);
  if (!m) codeCache.set(store.schema, (m = new Map()));
  let c = m.get(name);
  if (c === undefined) m.set(name, (c = store.schema.code(name)));
  return c;
}

/** 스키마에 그 형이 있을 때만 isA를 묻는다(판본마다 없는 형이 있다: IfcFacility는 IFC4X3만) */
export function isA(store: EntityStore, id: ExpressId, name: string): boolean {
  const c = codeOf(store, name);
  return c >= 0 && store.isA(id, c);
}

/** 그 형(하위형 포함)의 id들. 스키마에 없으면 빈 배열 */
export function idsOf(store: EntityStore, name: string, subtypes = true): Uint32Array {
  const c = codeOf(store, name);
  return c >= 0 ? store.idsOf(c, subtypes) : new Uint32Array(0);
}

/** 이름으로 속성 값(형에 그 속성이 없으면 undefined). IFC2X3·IFC4 사이에 번호가 달라도 이름은 같다 */
export function attr(store: EntityStore, id: ExpressId, name: string): StepValue | undefined {
  const t = store.type(id);
  if (t < 0) return undefined;
  const i = store.schema.attrIndex(t, name);
  return i < 0 ? undefined : store.attr(id, i);
}

/** 여러 이름 중 처음 있는 속성(판본마다 이름이 바뀐 것: ItemReference → Identification) */
export function attrAny(store: EntityStore, id: ExpressId, names: readonly string[]): StepValue | undefined {
  const t = store.type(id);
  if (t < 0) return undefined;
  for (const n of names) {
    const i = store.schema.attrIndex(t, n);
    if (i >= 0) return store.attr(id, i);
  }
  return undefined;
}

/** 문자열 값(형식 있는 값 IFCLABEL('x')도 푼다). 없으면 '' */
export function str(v: StepValue | undefined): string {
  if (typeof v === 'string') return v;
  if (v instanceof StepTyped) return str(v.value);
  return '';
}

/** 숫자 값(형식 있는 값도 푼다). 없으면 NaN */
export function numOf(v: StepValue | undefined): number {
  if (typeof v === 'number') return v;
  if (v instanceof StepTyped) return numOf(v.value);
  return NaN;
}

export function ref(v: StepValue | undefined): ExpressId {
  return v instanceof StepRef ? v.id : 0;
}

/** 참조 목록. 형식 있는 집합(IFC4 IfcPropertySetDefinitionSet((#1,#2)))과 단일 참조도 받는다 */
export function refs(v: StepValue | undefined): ExpressId[] {
  if (v instanceof StepRef) return [v.id];
  if (v instanceof StepTyped) return refs(v.value);
  if (!Array.isArray(v)) return [];
  const out: ExpressId[] = [];
  for (const x of v) if (x instanceof StepRef) out.push(x.id);
  return out;
}

export function textAttr(store: EntityStore, id: ExpressId, name: string): string {
  return str(attr(store, id, name));
}

/** 표시 이름: Name → LongName 순서 */
export function nameOf(store: EntityStore, id: ExpressId): string {
  return textAttr(store, id, 'Name') || textAttr(store, id, 'LongName');
}

/** 클래스 표시 이름: 스키마의 원래 표기(IfcWall — SchemaTable.display), 없으면 대문자 이름 */
export function className(store: EntityStore, code: TypeCode): string {
  if (code < 0) return '';
  const t = store.schema.table;
  return t.display?.[code] || t.names[code] || '';
}

export function classOf(store: EntityStore, id: ExpressId): string {
  return className(store, store.type(id)) || store.typeName(id);
}

/** 참조 값의 사람이 읽는 이름: Name이 있으면 그것, 없으면 「클래스 #id」 */
export function refLabel(store: EntityStore, id: ExpressId): string {
  if (!store.has(id)) return `#${id}`;
  return nameOf(store, id) || `${classOf(store, id)} #${id}`;
}

// ── 숫자 표시 ──

/** 유효 숫자 6자리 안팎으로 줄여 보인다(부동소수 찌꺼기 1499.9999999 → 1500) */
export function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  if (v === 0) return '0';
  const a = Math.abs(v);
  const intDigits = Math.floor(Math.log10(a)) + 1;
  const dec = Math.min(12, Math.max(0, 6 - intDigits));
  const s = String(Number(v.toFixed(dec)));
  return s === '-0' ? '0' : s;
}

/** 값과 단위 기호. 각도 기호(°)는 붙여 쓴다 */
export function withUnit(v: number, unit?: string): string {
  const s = formatNumber(v);
  if (!unit) return s;
  return unit === '°' || unit === '′' || unit === '″' ? s + unit : `${s} ${unit}`;
}

// ── 정렬된 id 배열 ──

export function sortedIds(src: Iterable<number>): Uint32Array {
  const a = Uint32Array.from(new Set(src));
  a.sort();
  return a;
}

export function intersect(a: Uint32Array, b: Uint32Array): Uint32Array {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i]! === b[j]!) {
      out.push(a[i]!);
      i++;
      j++;
    } else if (a[i]! < b[j]!) i++;
    else j++;
  }
  return Uint32Array.from(out);
}

export function union(a: Uint32Array, b: Uint32Array): Uint32Array {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (j >= b.length || (i < a.length && a[i]! < b[j]!)) out.push(a[i++]!);
    else if (i >= a.length || b[j]! < a[i]!) out.push(b[j++]!);
    else {
      out.push(a[i]!);
      i++;
      j++;
    }
  }
  return Uint32Array.from(out);
}

export function difference(a: Uint32Array, b: Uint32Array): Uint32Array {
  const out: number[] = [];
  let j = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    while (j < b.length && b[j]! < x) j++;
    if (j < b.length && b[j]! === x) continue;
    out.push(x);
  }
  return Uint32Array.from(out);
}

/** 사람에게 자연스러운 순서(「Level 2」 < 「Level 10」) */
const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}

/** 존의 갈래(ObjectType)가 방화구획인지(107차). 띄어 적거나 소문자로 적은 것까지 */
export const isFireZone = (kind: string): boolean => /^fire[\s_-]*compartment$/i.test(kind.trim());
/** 공간 구역(IfcSpatialZone)이 방화구획인지(108차): 종류(PredefinedType)가 FIRESAFETY이거나, 스스로 정한 종류의 이름이 방화구획이다 */
export const isFireSpace = (type: string, kind: string): boolean => type.toUpperCase() === 'FIRESAFETY' || isFireZone(kind);
