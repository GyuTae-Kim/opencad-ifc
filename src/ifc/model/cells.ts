/**
 * 속성 표(105차)에 적을 열과 칸: 요소의 글자 속성 · 클래스 · 층 · 형식 · 분류의 코드 · 세트의 속성과 수량. 표로 내고 견주는 것은 src/app/celltable.ts, 고친 것을 적는 것은 src/ifc/write/cellwrite.ts
 *
 * - 값은 속성 칸과 같은 것이다: 요소의 세트에서 먼저 찾고, 없으면 형식의 세트에서(물려받은 값 — from). 이름이 같은 세트가 둘이면 그 속성이 든 앞의 것
 * - 한 열의 형과 단위는 가장 많은 요소가 쓴 것이다. 같은 갈래에서 단위만 다른 수는 열의 단위로 바꾸고, 되돌릴 셈(k)을 함께 준다. 갈래가 다르면(글과 수, 단위가 없는 수와 길이) 보이는 글만 주고 고치지 않는다(lock)
 * - 겹친 속성 · 표 값 · 참조 · 수량 · 미리 정한 세트는 보기만 한다. 목록과 범위와 열거는 한 칸의 글이다. 값 속에 「;」이 있어 나눌 수 없는 목록은 고치지 않는다
 * - 일의 양: 열을 모으는 일은 요소의 수 × 세트의 속성의 수, 칸을 읽는 일은 요소의 수 × (열의 수 + 제 세트의 속성의 수)
 */
import type { Cell, CellColumn, CellKind, CellRow, CellSaid } from '../../contracts/cells';
import type { EntityStore, ExpressId, PropValue } from '../../contracts';
import { valueBaseType } from '../write/encode';
import { classificationSystem, effectiveSets, guessType, parsedSet, psetIndex, type ParsedSet, type PropEntry } from './psets';
import { storeyOf } from './spatial';
import { typeIndex, typeObjectOf } from './types';
import { convertUnit, modelUnits, readUnit, typedUnit, unitForMeasure, type ModelUnits, type UnitInfo } from './units';
import { valueLabel } from './values';
import { attr, attrAny, classOf, idsOf, nameOf, naturalCompare, ref, str } from './util';

const ATTRS = ['Name', 'Description', 'ObjectType', 'Tag', 'LongName'];
/** 목록과 열거의 값들을 한 칸에 잇는 글 */
const JOIN = '; ';

/** 속성 하나를 칸에 적는 법: 꼴 · 형 · 단위 */
interface Sort {
  kind: CellKind;
  type?: string;
  unit?: UnitInfo;
}
/** 파일에 나온 단위들(종류와 기호마다). 칸을 물을 때는 기호만 온다 */
const unitsSeen = new WeakMap<EntityStore, Map<string, UnitInfo>>();
/** 형 type의 수에 붙은 단위의 기호 → 단위: 파일에 나온 것, 없으면 기호를 읽어서. 모르면 undefined */
function unitNamed(store: EntityStore, units: ModelUnits, type: string | undefined, symbol: string): UnitInfo | undefined {
  const model = type ? unitForMeasure(units, type) : undefined;
  if (model?.symbol === symbol) return model;
  return unitsSeen.get(store)?.get(`${model?.type ?? ''} ${symbol}`) ?? (model ? typedUnit(symbol, model) : undefined);
}

function kindOf(store: EntityStore, type: string): CellKind | null {
  switch (valueBaseType(type, store.schema)) {
    case 'STRING': return 'text';
    case 'BOOLEAN': return 'bool';
    case 'LOGICAL': return 'logic';
    case 'INTEGER': return 'int';
    case 'REAL': case 'NUMBER': return 'num';
    default: return null;
  }
}
function sortOf(store: EntityStore, units: ModelUnits, { view }: PropEntry): Sort {
  const { value, valueType: type, entity, id } = view;
  const read: Sort = { kind: 'read', ...(type ? { type } : {}) };
  if (!view.editable) return value.k === 'num' ? { ...read, unit: ownUnit(store, units, id, type) } : read;
  const kind = type && kindOf(store, type);
  const unit = kind === 'num' || kind === 'int' ? ownUnit(store, units, id, type) : undefined;
  const own = { ...(type ? { type } : {}), ...(unit?.symbol ? { unit } : {}) };
  if (entity === 'IfcPropertySingleValue') return !type ? { kind: 'text' } : kind && value.k !== 'list' ? { kind, ...own } : read;
  if (entity === 'IfcPropertyEnumeratedValue') return { kind: 'enum', ...(type ? { type } : {}) };
  if (entity === 'IfcPropertyListValue') return kind === 'text' || kind === 'num' || kind === 'int' ? { kind: kind === 'text' ? 'list' : 'nums', ...own } : read;
  if (entity === 'IfcPropertyBoundedValue') return view.bounds?.length && view.bounds.every((x) => typeof x !== 'string') ? { kind: 'range', ...own } : read;
  return read;
}
/** 속성에 붙은 단위, 없으면 측정 형의 모형 단위 */
function ownUnit(store: EntityStore, units: ModelUnits, prop: ExpressId, type: string | undefined): UnitInfo | undefined {
  const own = ref(attr(store, prop, 'Unit'));
  return (own ? readUnit(store, own) : undefined) ?? (type ? unitForMeasure(units, type) : undefined);
}
const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();
const round = (v: number): number => Number(v.toPrecision(12));
/** 단위 from의 수를 to로: 곱하고 더할 수 */
const line = (from: UnitInfo, to: UnitInfo): [number, number] => ((b) => [round(convertUnit(1, from, to) - b), round(b)])(convertUnit(0, from, to));
const same = (a: UnitInfo, b: UnitInfo): boolean => a.toSI === b.toSI && (a.offset ?? 0) === (b.offset ?? 0);

/** 열 하나를 모으는 동안 */
interface Tally {
  path: { set: string; prop: string };
  last: ExpressId;
  count: number;
  sorts: Map<string, { sort: Sort; n: number }>;
  lists: Map<ExpressId, NonNullable<CellColumn['lists']>[number]>;
}
/** 요소들에 있는 열들. said는 받은 표의 머리글이다: 파일에 없는 속성도 열로 준다(적힌 형이 없으면 찾아 보고, 알 수 없으면 type이 없다) */
export function cellColumns(store: EntityStore, ids: ArrayLike<ExpressId>, said: readonly CellSaid[] = []): CellColumn[] {
  const units = modelUnits(store);
  const seen = unitsSeen.get(store) ?? new Map<string, UnitInfo>();
  unitsSeen.set(store, seen);
  const by = new Map<string, Tally>();
  /** 세트마다, 그 속성이 드는 열과 적는 법 */
  const known = new Map<ExpressId, { t: Tally; key: string; name: string }[]>();
  const open = (set: ParsedSet): { t: Tally; key: string; name: string }[] =>
    set.entries.map((e) => {
      const key = `${set.name}\u0000${e.view.name}`.toLowerCase();
      const t = by.get(key) ?? { path: { set: set.name, prop: e.view.name }, last: 0, count: 0, sorts: new Map(), lists: new Map() };
      by.set(key, t);
      const sort = sortOf(store, units, e);
      const list = sort.kind === 'enum' ? ref(attr(store, e.view.id, 'EnumerationReference')) : 0;
      if (list && !t.lists.has(list)) t.lists.set(list, { ref: list, of: e.view.choices!.map(({ label, value }) => ({ label, value })) });
      if (sort.unit?.symbol) seen.set(`${sort.unit.type} ${sort.unit.symbol}`, sort.unit);
      const how = `${sort.kind} ${sort.type ?? ''} ${sort.unit?.symbol ?? ''}`;
      if (!t.sorts.has(how)) t.sorts.set(how, { sort, n: 0 });
      return { t, key: how, name: e.view.name.toLowerCase() };
    });
  const attrs = new Map<string, number>();
  const systems = new Map<string, number>();
  const has = new Map<number, string[]>();
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    const code = store.type(id);
    let own = has.get(code);
    if (!own) has.set(code, (own = ATTRS.filter((a) => store.schema.attrIndex(code, a) >= 0)));
    for (const a of own) attrs.set(a, (attrs.get(a) ?? 0) + (str(attr(store, id, a)) ? 1 : 0));
    for (const s of new Set([...codesOf(store, id)].map((c) => c.system))) systems.set(s, (systems.get(s) ?? 0) + 1);
    for (const { set, hide } of effectiveSets(store, id, typeObjectOf(store, id))) {
      let cols = known.get(set.id);
      if (!cols) known.set(set.id, (cols = open(set)));
      for (const { t, key, name } of cols) {
        if (t.last === id || hide?.has(name)) continue;
        t.last = id;
        t.count++;
        t.sorts.get(key)!.n++;
      }
    }
  }
  const named = new Set(Array.from(idsOf(store, 'IfcClassification'), (c) => nameOf(store, c)));
  // 그 체계의 코드가 있는 줄을 모두 지운 표에도 그 열이 있다
  for (const x of said) for (const c of x.system === undefined ? [] : named) if (tidy(c).toLowerCase() === x.system!.toLowerCase() && !systems.has(c)) systems.set(c, 0);
  const out: CellColumn[] = [
    ...ATTRS.flatMap((a): CellColumn[] => (attrs.has(a) ? [{ path: { attr: a }, kind: 'text', count: attrs.get(a)! }] : [])),
    ...(['cls', 'storey', 'type'] as const).map((info): CellColumn => ({ path: { info }, kind: 'read', count: ids.length })),
    // 체계를 알 수 없는 참조(IFC2X3에서 ReferencedSource를 비운 것)는 어디에 새 코드를 만들지 알 수 없어 보기만 한다
    ...[...systems].sort((a, b) => naturalCompare(a[0], b[0])).map(([system, count]): CellColumn => ({ path: { system }, kind: named.has(system) ? 'text' : 'read', count })),
  ];
  const heads = new Map(said.map((x) => [x.name.toLowerCase(), x]));
  /** 파일의 모든 세트를 이름(소문자)마다 */
  let bySet: Map<string, ExpressId[]> | undefined;
  const titled = (): Map<string, ExpressId[]> => {
    if (bySet) return bySet;
    bySet = new Map();
    for (const p of idsOf(store, 'IfcPropertySet')) ((n) => bySet!.get(n)?.push(p) ?? bySet!.set(n, [p]))(nameOf(store, p).toLowerCase());
    return bySet;
  };
  const shaped = ({ path, count, sorts, lists }: Pick<Tally, 'path' | 'count' | 'sorts' | 'lists'>): CellColumn => {
    const all = [...sorts.values()].sort((a, b) => b.n - a.n);
    const most = all.find((x) => x.sort.type || x.sort.kind === 'read') ?? all[0] ?? { sort: { kind: 'text' } as Sort };
    const own = heads.get(tidy(`${path.set}.${path.prop}`).toLowerCase());
    const told = own?.type && most.sort.kind !== 'read' ? own.type : undefined;
    // 머리글의 꼴과 형을 따른다. 그 꼴의 값이 이제 이 요소들에 없어도(그 줄을 지웠다) 같은 꼴로 새로 더한다
    const { sort } = told ? (all.find((x) => x.sort.type === told && (!own!.kind || x.sort.kind === own!.kind)) ?? { sort: { kind: own!.kind ?? kindOf(store, told) ?? 'read', type: told } as Sort }) : most;
    // 받은 표에 있는 요소만으로는 목록이 다 나오지 않는다(그 목록을 쓰는 줄을 지웠다)
    if (sort.kind === 'enum' && own) for (const l of listsOf(store, path, titled())) lists.has(l.ref) || lists.set(l.ref, l);
    const guess = sort.type || sort.kind !== 'text' ? undefined : guessType(store, path.set, path.prop);
    const type = sort.type ?? guess;
    const unit = told ? (own!.unit ? unitNamed(store, units, told, own!.unit) : undefined) : (sort.unit ?? (guess ? unitForMeasure(units, guess) : undefined));
    // 머리글의 단위를 읽지 못하면 표의 수가 몇인지 모른다
    if (told && own!.unit && !unit) return { path, kind: 'read', type: told, unit: own!.unit, count };
    const model = type && unitForMeasure(units, type);
    return {
      path,
      kind: guess ? (kindOf(store, guess) ?? 'text') : sort.kind,
      ...(type ? { type } : {}),
      ...(unit?.symbol ? { unit: unit.symbol } : {}),
      ...(sort.kind === 'enum' ? { lists: [...lists.values()] } : {}),
      ...(unit && model && !same(unit, model) ? { base: line(unit, model) } : {}),
      count,
    };
  };
  const sets = [...by.values()].filter((t) => t.count);
  const first = new Map<string, number>();
  for (const t of sets) if (!first.has(t.path.set.toLowerCase())) first.set(t.path.set.toLowerCase(), first.size);
  sets.sort((a, b) => naturalCompare(a.path.set, b.path.set) || first.get(a.path.set.toLowerCase())! - first.get(b.path.set.toLowerCase())!);
  out.push(...sets.map(shaped));
  // 이 요소들에 없는 것. 이름에 점이 든 세트는 파일에 있는 세트의 이름으로 가린다(가장 긴 것)
  const have = new Set(sets.map((t) => tidy(`${t.path.set}.${t.path.prop}`).toLowerCase()));
  const left = said.filter((x) => x.system === undefined && !have.has(x.name.toLowerCase()));
  const titles = new Map(left.length ? Array.from(idsOf(store, 'IfcPropertySet'), (p) => ((n) => [tidy(n).toLowerCase(), n] as const)(nameOf(store, p))) : []);
  for (const { name, set: named } of left) {
    const dots = [...name].flatMap((c, i) => (c === '.' ? [i] : [])).filter((i) => i > 0 && i < name.length - 1);
    const dot = dots.filter((i) => (named === undefined ? titles.has(name.slice(0, i).trim().toLowerCase()) : name.slice(0, i) === tidy(named))).pop() ?? dots[0];
    if (dot === undefined) continue;
    const own = name.slice(0, dot).trim();
    out.push(shaped({ path: { set: named ?? titles.get(own.toLowerCase()) ?? own, prop: name.slice(dot + 1).trim() }, count: 0, sorts: new Map(), lists: new Map() }));
  }
  return out;
}

/** 파일의 같은 이름의 속성이 따르는 고를 값의 목록들 */
function* listsOf(store: EntityStore, { set, prop }: { set: string; prop: string }, sets: ReadonlyMap<string, readonly ExpressId[]>): Generator<NonNullable<CellColumn['lists']>[number]> {
  const seen = new Set<ExpressId>();
  for (const p of sets.get(set.toLowerCase()) ?? [])
    for (const { view } of parsedSet(store, p)?.entries ?? []) {
      const at = view.choices && view.name.toLowerCase() === prop.toLowerCase() ? ref(attr(store, view.id, 'EnumerationReference')) : 0;
      if (at && !seen.has(at)) seen.add(at), yield { ref: at, of: view.choices!.map(({ label, value }) => ({ label, value })) };
    }
}

/** 요소에 걸린 분류의 코드들: 체계의 이름 · 참조 · 코드, 형식에 걸린 것이면 그 형식 */
function* codesOf(store: EntityStore, id: ExpressId): Generator<{ system: string; at: ExpressId; code: string; from?: ExpressId }> {
  const { classes } = psetIndex(store);
  const type = typeObjectOf(store, id);
  for (const [who, from] of [[id, undefined], [type, type]] as const)
    for (const at of (who && classes.get(who)) || []) {
      if (!store.has(at)) continue;
      yield { system: classificationSystem(store, at) || classOf(store, at), at, code: str(attrAny(store, at, ['Identification', 'ItemReference'])), ...(from ? { from } : {}) };
    }
}

const label = (v: PropValue): string => (v.k === 'none' ? '' : valueLabel(v));
/** 요소들의 칸(columns의 차례) */
export function cellsOf(store: EntityStore, ids: ArrayLike<ExpressId>, columns: readonly CellColumn[]): CellRow[] {
  const units = modelUnits(store);
  const { sharedBy } = psetIndex(store);
  /** 열마다의 단위와 고를 값 목록의 차례 */
  const plan = columns.map((c) => ({
    c,
    unit: c.unit ? unitNamed(store, units, c.type, c.unit) : undefined,
    lists: new Map((c.lists ?? []).map((l, i) => [l.ref, i])),
    key: 'set' in c.path ? [c.path.set.toLowerCase(), c.path.prop.toLowerCase()] : null,
  }));
  /** 세트의 속성은 요소의 세트를 한 번 훑어 찾는다 */
  const at = new Map<string, number>();
  plan.forEach(({ key }, i) => key && at.set(key.join('\u0000'), i));
  /** 세트마다, 거기 든 열의 번호와 속성(되풀이해 쓰는 형식의 세트를 다시 훑지 않게) */
  const known = new Map<ExpressId, { i: number; e: PropEntry; cell: Cell }[]>();
  const open = (set: ParsedSet): { i: number; e: PropEntry; cell: Cell }[] =>
    set.entries.flatMap((e) => {
      const i = at.get(`${set.name}\u0000${e.view.name}`.toLowerCase());
      return i === undefined || set.byName.get(e.view.name.toLowerCase()) !== e ? [] : [{ i, e, cell: cellOf(store, units, e, set.id, plan[i]!) }];
    });
  return Array.from(ids, (id): CellRow => {
    const cells: (Cell | null)[] = columns.map(() => null);
    const type = typeObjectOf(store, id);
    for (const { set, source } of effectiveSets(store, id, type)) {
      let cols = known.get(set.id);
      if (!cols) known.set(set.id, (cols = open(set)));
      for (const { i, cell } of cols) {
        if (cells[i]) continue;
        const n = source === 'type' ? (typeIndex(store).instances.get(type)?.length ?? 1) : (sharedBy.get(set.id) ?? 1);
        cells[i] = { ...cell, ...(source === 'type' ? { from: type } : {}), ...(n > 1 ? { n } : {}) };
      }
    }
    const codes = plan.some(({ c }) => 'system' in c.path) ? [...codesOf(store, id)] : [];
    plan.forEach(({ c: { path } }, i) => {
      if ('attr' in path) {
        const def = store.schema.attrIndex(store.type(id), path.attr);
        cells[i] = def < 0 ? { v: null, lock: true } : { v: str(attr(store, id, path.attr)) || null };
      } else if ('info' in path) {
        const who = path.info === 'storey' ? storeyOf(store, id) : type;
        cells[i] = { v: path.info === 'cls' ? classOf(store, id) : who ? nameOf(store, who) : null, lock: true };
      } else if ('system' in path) {
        const all = codes.filter((x) => x.system === path.system);
        const own = all.filter((x) => !x.from);
        const list = own.length ? own : all;
        if (list.length) cells[i] = { v: list.map((x) => x.code).join(JOIN) || null, at: list[0]!.at, ...(list[0]!.from ? { from: list[0]!.from } : {}), ...(list.length > 1 || !list[0]!.code ? { lock: true as const } : {}) };
      }
    });
    return { id, cells };
  });
}

function cellOf(store: EntityStore, units: ModelUnits, e: PropEntry, set: ExpressId, { c, unit, lists }: { c: CellColumn; unit: UnitInfo | undefined; lists: ReadonlyMap<ExpressId, number> }): Cell {
  const { view } = e;
  const { value } = view;
  const own = sortOf(store, units, e);
  const base = { at: set };
  const shown: Cell = { ...base, v: value.k === 'num' && (own.unit?.symbol ?? '') === (c.unit ?? '') ? value.v : label(value) || null, lock: true };
  /** 값이 비어 형을 모르는 속성은 열의 것이다 */
  const bare = own.kind === 'text' && !own.type;
  // 갈래가 다르면 고치지 않는다. 단위가 있는 수와 없는 수도 갈래가 다르다
  const numbers = (k: CellKind): boolean => k === 'num' || k === 'int';
  const near = own.kind === c.kind || (numbers(own.kind) && numbers(c.kind)) || (['bool', 'logic'].includes(own.kind) && ['bool', 'logic'].includes(c.kind));
  if (c.kind === 'read' || (!bare && (!near || !own.unit !== !unit || (own.unit && unit && own.unit.type !== unit.type)))) return shown;
  if (bare) {
    // 값이 비었으면 단위도 형도 없다: 넣을 수는 열의 단위에서 그 속성의 단위(없으면 파일의 단위)로 바꾼다
    const to = unit && ownUnit(store, units, view.id, c.type);
    const k = to && unit && !same(unit, to) ? { k: line(unit, to) } : {};
    return { ...base, v: null, ...(c.kind === 'text' || numbers(c.kind) || ['bool', 'logic'].includes(c.kind) ? k : { lock: true as const }) };
  }
  const conv = own.unit && unit && !same(own.unit, unit) ? { to: (v: number): number => round(convertUnit(v, own.unit!, unit)), k: line(unit, own.unit) } : null;
  const more = { ...base, ...(own.type && own.type !== c.type ? { type: own.type } : {}), ...(own.kind !== c.kind ? { kind: own.kind } : {}), ...(conv ? { k: conv.k } : {}) };
  const num = (v: number): number => (conv ? conv.to(v) : v);
  switch (own.kind) {
    case 'text': return { ...more, v: value.k === 'text' ? value.v || null : null };
    case 'int': case 'num': return { ...more, v: value.k === 'num' ? num(value.v) : null };
    case 'bool': case 'logic': return { ...more, v: value.k === 'bool' ? (value.v ?? 'U') : null };
    case 'enum': {
      const e_ = lists.get(ref(attr(store, view.id, 'EnumerationReference')));
      const words = view.choices!.filter((x) => x.on).map((x) => x.label);
      const split = view.choices!.every((x) => !x.label.includes(';'));
      return { ...more, v: words.join(JOIN) || null, ...(e_ ? { e: e_ } : {}), ...(split && e_ !== undefined ? {} : { lock: true as const }) };
    }
    case 'list': case 'nums': {
      const all = value.k === 'list' ? value.v : [];
      return { ...more, v: all.map((x) => (x.k === 'num' ? String(num(x.v)) : label(x))).join(JOIN) || null, ...(all.some((x) => x.k === 'text' && x.v.includes(';')) ? { lock: true as const } : {}) };
    }
    default: {
      const [lo = null, hi = null] = view.bounds as (number | null)[];
      return { ...more, v: lo === null && hi === null ? null : `${lo === null ? '' : `${num(lo)} `}~${hi === null ? '' : ` ${num(hi)}`}` };
    }
  }
}
