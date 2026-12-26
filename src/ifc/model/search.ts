/**
 * 속성 조건 검색: contracts Filter → 맞는 제품 id(오름차순 Uint32Array).
 *
 * - class: 클래스(하위형 포함 선택)
 * - ids: 화면에서 고른 요소들(일람표의 「고른 요소」)
 * - tree: 공간 트리의 요소 또는 공간 구조(일람표의 「모든 요소」·「공간 구조」 — 상태 막대의 요소 수와 같은 표시 TREE_SPATIAL로 가른다)
 * - prop: Pset·Qto 속성 비교. 요소 세트 → 타입 세트 순서의 실효 값. pset이 '' 또는 '*'이면 아무 세트나
 *   - 숫자: 모형 단위 값으로 비교(속성에 따로 단위가 붙어 있으면 맞춘 뒤 — 모형이 그 종류 단위를 정하지 않았으면 붙은 단위 그대로).
 *     글로 준 값('3000')도 숫자로 읽고, 단위를 붙이면('3 m') 그 단위로 비교한다(27차). 범위 값의 '<'·'>'는 주어진 하한·상한 중 하나라도 맞으면 참,
 *     열거·목록 값의 '='·'<'·'>'는 낱낱의 값 중 하나라도 맞으면 참
 *   - 논리: true/false/yes/no/1/0과 속성 칸에 보이는 다섯 언어의 예·아니요·알 수 없음을 알아듣는다
 *   - 글: '='는 앞뒤 공백·대소문자 무시 같음, '~'는 대소문자 무시 포함. 다른 단위가 붙은 수·범위·목록은 속성 칸의 글(「0.24 m」)과 범례의 글(「240 mm」) 어느 쪽으로도 찾는다(35차)
 *   - '!='는 그 속성에 값이 있는 요소 중 다른 것(속성이 없거나 빈 요소는 뺀다), 'exists'는 값이 있는 것(범례 「(값 없음)」이 아닌 것)
 * - attr: Name·Tag·ObjectType·GlobalId·Description('=' 대소문자 무시, GlobalId만 대소문자 구별)
 * - storey: 그 층 밑의 모든 제품(실·부품·개구부 포함)
 * - and·or·not: not의 전체 집합은 모든 IfcProduct
 * 색인(속성 세트 연결·공간 트리·속성 값)은 처음 물을 때 만든다.
 */
import { TREE_SPATIAL, type EntityStore, type Filter } from '../../contracts';
import { cacheOf } from './context';
import { objectsWithSets, propEntry, type PropEntry } from './psets';
import { descendants, spatialTree } from './spatial';
import { convertUnit, typedUnit } from './units';
import { attr, difference, formatNumber, idsOf, intersect, isA, sortedIds, str, union } from './util';

const TRUE = new Set(['true', 't', '.t.', 'yes', 'y', '1', 'on', '예', '참', 'ja', 'はい', '是']);
const FALSE = new Set(['false', 'f', '.f.', 'no', 'n', '0', 'off', '아니오', '아니요', '거짓', 'nein', 'いいえ', '否']);
const UNKNOWN = new Set(['unknown', 'u', '.u.', '알 수 없음', 'unbekannt', '不明', '未知']);

/** 논리 값 글 → 참·거짓·알 수 없음(null). 속성 칸이 다섯 언어로 보이는 낱말도 읽는다(27차 — 전에는 독일어 화면의 「Ja」, 「알 수 없음」을 넣으면 찾지 못했다) */
function toBool(v: string | number | boolean | undefined): boolean | null | undefined {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  return TRUE.has(s) ? true : FALSE.has(s) ? false : UNKNOWN.has(s) ? null : undefined;
}

/** 수로 시작하는 글의 수와 그 뒤 글(「1 m」 → 1 · 「m」) */
interface Typed {
  n: number;
  unit: string;
}

function typed(v: string | number | boolean | undefined): Typed | undefined {
  if (typeof v === 'number') return { n: v, unit: '' };
  if (typeof v !== 'string') return undefined;
  // 쉼표가 든 수(「1,200」)는 앞의 1만 읽지 않는다(26차 — 화면이 읽어 수로 넘긴다)
  const s = v.trim();
  const m = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?/.exec(s);
  const rest = m && s.slice(m[0].length);
  return m && !/^[\d.]*,\d/.test(rest!) ? { n: Number(m[0]), unit: rest!.trim() } : undefined;
}

function approxEq(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

const fold = (s: string) => s.trim().toLowerCase();

/**
 * 속성의 수 a(e.scale 척도)와 넣은 수를 견준다: 작으면 음수, 같으면 0, 크면 양수, 견줄 수 없으면(모르는 단위) NaN.
 * 단위를 붙인 수는 그 단위로 바꿔 견준다. 27차: 전에는 단위 글을 버려 mm 모형의 「보다 큼 1 m」이 1 mm보다 큰 것을 모두 찾았다.
 * 넣은 수가 화면에 보이는 자리(formatNumber)까지 같으면 같은 값이다 — 속성 칸의 「12.3457 mm」(파일 값 12.3456789)를 그대로 넣어도 찾는다
 */
function compareNum(e: PropEntry, a: number, t: Typed): number {
  let x = a;
  if (t.unit) {
    const from = e.scale && typedUnit(t.unit, e.scale);
    if (!from) return NaN;
    x = convertUnit(a, e.scale!, from);
  }
  return approxEq(x, t.n) || formatNumber(x) === String(t.n) ? 0 : x - t.n;
}

function equals(e: PropEntry, value: string | number | boolean | undefined): boolean {
  if (e.bool !== undefined) {
    const b = toBool(value);
    if (b !== undefined) return e.bool === b;
  }
  const t = typed(value);
  if (t && e.norm !== undefined) {
    const c = compareNum(e, e.norm, t);
    if (!Number.isNaN(c)) return c === 0;
  }
  // 열거·목록 값은 숫자 하나라도 같으면 참(글 「30 mm」로도 아래 낱말 비교에서 맞는다)
  if (t && e.nums?.some((a) => compareNum(e, a, t) === 0)) return true;
  const want = fold(String(value ?? ''));
  if (e.texts.length && e.texts.some((x) => fold(x) === want)) return true;
  const v = e.view.value;
  if (v.k === 'text') return fold(v.v) === want;
  return fold(e.label) === want || (e.common !== undefined && fold(e.common) === want);
}

/** 날짜(IfcDate·IfcDateTime — ISO 8601, 앞자리부터 견주면 이른 차례) */
const ISO_DATE = /^\d{4}-\d{2}(?:-\d{2}(?:T.*)?)?$/;

/** 글 속성의 크기 비교: 날짜끼리는 이른 차례, 수로 시작하는 글(「90 min」)은 그 수 — 넣은 단위가 있으면 같은 단위일 때만 */
function compareText(label: string, value: string | number | boolean | undefined): number {
  const have = label.trim();
  const want = String(value ?? '').trim();
  if (ISO_DATE.test(have) && ISO_DATE.test(want)) return have < want ? -1 : have > want ? 1 : 0;
  const a = typed(have);
  const b = typed(value);
  return a && b && (!b.unit || fold(a.unit) === fold(b.unit)) ? a.n - b.n : NaN;
}

/** 속성 하나가 조건에 맞는지(검색과 화면 미리 보기가 함께 쓴다) */
export function matchProp(e: PropEntry | undefined, op: Extract<Filter, { k: 'prop' }>['op'], value?: string | number | boolean): boolean {
  // 빈 글('')과 값을 하나도 담지 않은 열거·목록은 범례 「(값 없음)」·일람표 빈칸과 같이 값이 없는 것이다(27차 — 전에는 「값이 있음」·「다름」이 찾았다)
  if (!e || e.view.value.k === 'none' || e.label === '') return false;
  switch (op) {
    case 'exists':
      return true;
    case '=':
      return equals(e, value);
    case '!=': {
      // 견줄 수 없는 단위(모르거나 종류가 다름)를 붙였으면 「=」·「<」·「>」처럼 찾지 않는다(35차 — 전에는 그 속성이 있는 요소를 모두 찾았다)
      const t = typed(value);
      const nums = e.norm !== undefined ? [e.norm] : (e.bounds ?? e.nums);
      if (t?.unit && nums?.length && nums.every((a) => Number.isNaN(compareNum(e, a, t)))) return false;
      return !equals(e, value);
    }
    case '<':
    case '>': {
      // 범위 값은 주어진 하한·상한 중 하나라도 맞으면 참(열거·목록의 「=」처럼) — 상한만 있는 범위(「~ 30 °C」)도 비교한다.
      // 열거·목록 값도 낱낱의 숫자 중 하나라도(표시 글의 첫 수만 읽으면 「10 mm, 30 mm」가 「> 20」에 빠졌다)
      const nums = e.bounds ?? e.nums ?? (e.norm === undefined ? undefined : [e.norm]);
      const t = typed(value);
      const cs = nums ? (t ? nums.map((a) => compareNum(e, a, t)) : []) : [compareText(e.label, value)];
      return cs.some((c) => (op === '<' ? c < 0 : c > 0));
    }
    case '~': {
      const want = fold(String(value ?? ''));
      // 논리 값은 화면에 보이는 낱말로(「포함 예」 — 표시 글은 「TRUE」). 낱말로 읽히면 표시 글은 보지 않는다(「no」가 「UNKNOWN」 속 글자에 맞지 않게)
      const b = e.bool === undefined || /\d/.test(want) ? undefined : toBool(want);
      if (b !== undefined) return b === e.bool;
      return fold(e.label).includes(want) || (e.common !== undefined && fold(e.common).includes(want)) || e.texts.some((t) => fold(t).includes(want));
    }
  }
}

/** attr 조건용 색인: 속성 이름 → (제품 → 글) */
function attrIndex(store: EntityStore, name: string): Map<number, string> {
  const c = cacheOf(store);
  c.attrs ??= new Map();
  let m = c.attrs.get(name);
  if (!m) {
    m = new Map();
    for (const id of idsOf(store, 'IfcProduct')) {
      const v = name === 'GlobalId' ? (store.guid(id) ?? str(attr(store, id, name))) : str(attr(store, id, name));
      if (v) m.set(id, v);
    }
    c.attrs.set(name, m);
  }
  return m;
}

function evaluate(store: EntityStore, f: Filter): Uint32Array {
  switch (f.k) {
    case 'class': {
      let out: Uint32Array = new Uint32Array(0);
      for (const t of f.cls) if (t >= 0) out = union(out, sortedIds(store.idsOf(t, f.subtypes)));
      return out;
    }
    case 'ids':
      return sortedIds(f.ids.filter((id) => store.has(id)));
    case 'tree': {
      const { ids, flags } = spatialTree(store).tree;
      return sortedIds(ids.filter((id, n) => id > 0 && !!(flags[n]! & TREE_SPATIAL) === f.spatial));
    }
    case 'prop': {
      const hits: number[] = [];
      for (const id of objectsWithSets(store)) {
        if (!isA(store, id, 'IfcProduct')) continue;
        if (matchProp(propEntry(store, id, f.pset, f.prop), f.op, f.value)) hits.push(id);
      }
      return sortedIds(hits);
    }
    case 'attr': {
      const hits: number[] = [];
      const idx = attrIndex(store, f.name);
      const want = f.name === 'GlobalId' ? f.value.trim() : fold(f.value);
      for (const [id, v] of idx) {
        const have = f.name === 'GlobalId' ? v : fold(v);
        if (f.op === '=' ? have === want : have.includes(want)) hits.push(id);
      }
      return sortedIds(hits);
    }
    case 'storey': {
      const t = spatialTree(store);
      const hits: number[] = [];
      for (const s of f.ids) {
        const n = t.nodeOf.get(s);
        if (n !== undefined) hits.push(...descendants(t, n));
      }
      return sortedIds(hits);
    }
    case 'and': {
      if (!f.of.length) return allProducts(store);
      let out = evaluate(store, f.of[0]!);
      for (let i = 1; i < f.of.length && out.length; i++) out = intersect(out, evaluate(store, f.of[i]!));
      return out;
    }
    case 'or': {
      let out: Uint32Array = new Uint32Array(0);
      for (const g of f.of) out = union(out, evaluate(store, g));
      return out;
    }
    case 'not':
      return difference(allProducts(store), evaluate(store, f.of));
  }
}

function allProducts(store: EntityStore): Uint32Array {
  return sortedIds(idsOf(store, 'IfcProduct'));
}

/** 조건에 맞는 제품 id(오름차순) */
export function search(store: EntityStore, filter: Filter): Uint32Array {
  return evaluate(store, filter);
}
