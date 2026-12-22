/**
 * 속성 조건 검색: contracts Filter → 맞는 제품 id(오름차순 Uint32Array).
 *
 * - class: 클래스(하위형 포함 선택)
 * - tree: 공간 트리의 요소 또는 공간 구조(일람표의 「모든 요소」·「공간 구조」 — 상태 막대의 요소 수와 같은 표시 TREE_SPATIAL로 가른다)
 * - prop: Pset·Qto 속성 비교. 요소 세트 → 타입 세트 순서의 실효 값. pset이 '' 또는 '*'이면 아무 세트나
 *   - 숫자: 모형 단위 값으로 비교(속성에 따로 단위가 붙어 있으면 맞춘 뒤 — 모형이 그 종류 단위를 정하지 않았으면 붙은 단위 그대로).
 *     글로 준 값('3000', '3000 mm')도 숫자로 읽는다. 범위 값의 '<'·'>'는 주어진 하한·상한 중 하나라도 맞으면 참,
 *     열거·목록 값의 '='·'<'·'>'는 낱낱의 값 중 하나라도 맞으면 참
 *   - 논리: true/false/yes/no/1/0/예/아니오 를 알아듣는다
 *   - 글: '='는 앞뒤 공백·대소문자 무시 같음, '~'는 대소문자 무시 포함
 *   - '!='는 그 속성이 있는 요소 중 다른 것(속성이 없는 요소는 뺀다), 'exists'는 값이 있는 것
 * - attr: Name·Tag·ObjectType·GlobalId·Description('=' 대소문자 무시, GlobalId만 대소문자 구별)
 * - storey: 그 층 밑의 모든 제품(실·부품·개구부 포함)
 * - and·or·not: not의 전체 집합은 모든 IfcProduct
 * 색인(속성 세트 연결·공간 트리·속성 값)은 처음 물을 때 만든다.
 */
import { TREE_SPATIAL, type EntityStore, type Filter } from '../../contracts';
import { cacheOf } from './context';
import { objectsWithSets, propEntry, type PropEntry } from './psets';
import { descendants, spatialTree } from './spatial';
import { attr, difference, idsOf, intersect, isA, sortedIds, str, union } from './util';

const TRUE = new Set(['true', 't', '.t.', 'yes', 'y', '1', 'on', '예', '참']);
const FALSE = new Set(['false', 'f', '.f.', 'no', 'n', '0', 'off', '아니오', '아니요', '거짓']);

function toBool(v: string | number | boolean | undefined): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  return TRUE.has(s) ? true : FALSE.has(s) ? false : undefined;
}

function toNum(v: string | number | boolean | undefined): number {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return NaN;
  const s = v.trim();
  // 쉼표가 든 수(「1,200」)는 앞의 1만 읽지 않는다(26차 — 화면이 읽어 수로 넘긴다)
  return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?(?![\d.]*,\d)/.test(s) ? parseFloat(s) : NaN;
}

function approxEq(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

const fold = (s: string) => s.trim().toLowerCase();

function equals(e: PropEntry, value: string | number | boolean | undefined): boolean {
  if (e.bool !== undefined) {
    const b = toBool(value);
    if (b !== undefined) return e.bool === b;
  }
  if (e.norm !== undefined) {
    const n = toNum(value);
    if (Number.isFinite(n)) return approxEq(e.norm, n);
  }
  // 열거·목록 값은 숫자 하나라도 같으면 참(글 「30 mm」로도 아래 낱말 비교에서 맞는다)
  if (e.nums) {
    const n = toNum(value);
    if (Number.isFinite(n) && e.nums.some((a) => approxEq(a, n))) return true;
  }
  const want = fold(String(value ?? ''));
  if (e.texts.length && e.texts.some((t) => fold(t) === want)) return true;
  const v = e.view.value;
  if (v.k === 'text') return fold(v.v) === want;
  return fold(e.label) === want;
}

/** 속성 하나가 조건에 맞는지(검색과 화면 미리 보기가 함께 쓴다) */
export function matchProp(e: PropEntry | undefined, op: Extract<Filter, { k: 'prop' }>['op'], value?: string | number | boolean): boolean {
  if (op === 'exists') return !!e && e.view.value.k !== 'none';
  if (!e || e.view.value.k === 'none') return false;
  switch (op) {
    case '=':
      return equals(e, value);
    case '!=':
      return !equals(e, value);
    case '<':
    case '>': {
      const b = toNum(value);
      if (!Number.isFinite(b)) return false;
      // 범위 값은 주어진 하한·상한 중 하나라도 맞으면 참(열거·목록의 「=」처럼) — 상한만 있는 범위(「~ 30 °C」)도 비교한다.
      // 열거·목록 값도 낱낱의 숫자 중 하나라도(표시 글의 첫 수만 읽으면 「10 mm, 30 mm」가 「> 20」에 빠졌다)
      const as = e.bounds ?? e.nums ?? [e.norm ?? toNum(e.label)];
      return as.some((a) => Number.isFinite(a) && (op === '<' ? a < b : a > b));
    }
    case '~': {
      const want = fold(String(value ?? ''));
      return fold(e.label).includes(want) || e.texts.some((t) => fold(t).includes(want));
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
