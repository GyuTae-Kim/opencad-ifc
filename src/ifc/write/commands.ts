/**
 * 편집 명령(EditCommand) → 거래(Transaction).
 *
 * 속성 세트는 여러 요소가 함께 쓰는 일이 흔하다(IfcRelDefinesByProperties 하나에 요소 여럿, 타입의 HasPropertySets).
 * 고르지 않은 요소의 값까지 바뀌지 않게, 세트를 쓰는 개체가 모두 대상일 때만 제자리에서 고치고
 * 아니면 대상만 새 세트(속성 사본 포함)와 새 관계로 옮긴다(쓸 때 베끼기). 옛 관계에서 대상을 빼고, 비면 관계를 지운다.
 * 갈라 새로 단 세트는 관계의 번호가 뒤라, 한 요소에 이름이 같은 세트가 둘이면 다른 세트의 값이 앞으로 온다. 그런 요소에는 세트들을 앞의 차례대로 다시 단다(105차 표, 106차 속성 칸 — keepOrder).
 * 속성 개체(IfcPropertySingleValue)도 다른 세트가 함께 쓰면 제자리에서 고치지 않고 새 속성으로 바꿔 끼운다.
 *
 * 원본에서 온 속성 개체는 세트에서 빠져도 지우지 않는다. 다른 개체(복합 속성·의존 관계 등)가 가리킬 수 있는데
 * 그 역참조를 모두 알 수 없어서다 — 아무도 가리키지 않는 속성은 유효한 IFC다. 세션에서 만든 것은 지운다.
 */
import type { EditCommand, PropInput, RawArg, Skipped, Transaction } from '../../contracts/edit';
import type { ExpressId } from '../../contracts/ids';
import { StepEnum, StepTyped, type StepValue } from '../../kernel/part21';
import { formatValue, optStrRaw, refListRaw, refRaw, strRaw, valueBaseType } from './encode';
import { EditError, fileValue } from './errors';
import type { OwnerHistories } from './ownerhistory';
import { parseRaw, refOf, refsIn, refsOf, textOf } from './raw';
import { writeCells } from './cellwrite';
import { writeTasks } from './taskwrite';
import { writeZones } from './zonewrite';
import { buildArgs, type ModelView, type TxBuilder } from './view';

export const REL_PROPS = 'IFCRELDEFINESBYPROPERTIES';
const REL_TYPE = 'IFCRELDEFINESBYTYPE';
export const REL_CLASS = 'IFCRELASSOCIATESCLASSIFICATION';
const PSET = 'IFCPROPERTYSET';
/** 값의 꼴 → 속성 클래스와 값이 든 속성들(36차 — 열거·목록 값, 37차 — 범위 값의 하한·상한·설정값, 38차 — 표 값의 두 열) */
export const SHAPE = {
  one: ['IFCPROPERTYSINGLEVALUE', 'NominalValue'],
  enum: ['IFCPROPERTYENUMERATEDVALUE', 'EnumerationValues'],
  list: ['IFCPROPERTYLISTVALUE', 'ListValues'],
  range: ['IFCPROPERTYBOUNDEDVALUE', 'LowerBoundValue', 'UpperBoundValue', 'SetPointValue'],
  table: ['IFCPROPERTYTABLEVALUE', 'DefiningValues', 'DefinedValues'],
} as const;
/** 단위가 든 속성들. 표 값은 열마다 따로다 */
export const unitsAt = (shape: keyof typeof SHAPE): readonly string[] => (shape === 'table' ? ['DefiningUnit', 'DefinedUnit'] : shape === 'enum' ? [] : ['Unit']);

/** 속성 세트를 다는 자리: 요소(관계로) 또는 타입(HasPropertySets로) */
export interface Holder {
  kind: 'occ' | 'type';
  id: ExpressId;
}
interface Users {
  rels: ExpressId[];
  /** 관계(RelatedObjects)로 쓰는 개체 — IFC4부터 타입도 들 수 있다 */
  occ: Set<ExpressId>;
  /** HasPropertySets로 쓰는 타입 */
  types: Set<ExpressId>;
}
/** 속성 하나에 적을 것. nominal: 값이 든 속성마다 하나(범위 값은 둘이나 셋, 표 값은 둘). units: 넣은 수의 단위(unitsAt 차례) — 없으면 속성마다 제 단위를 지킨다. from: 새로 만드는 열거 속성이 따를 고를 값 목록(EnumerationReference) */
export interface Put {
  shape: keyof typeof SHAPE;
  prop: string;
  nominal: RawArg[];
  type: string;
  defined?: string;
  units?: RawArg[];
  from?: RawArg;
}
type PsetEdit = ({ kind: 'set' } & Put) | { kind: 'delete'; prop: string };
/** 값의 IFC 형(표 값이면 defined가 둘째 열의 형)과 파일에 적을 글 */
interface Typed {
  type: string;
  defined?: string;
  nominal: RawArg[];
}

export class Ctx {
  // 명령 하나 동안 쓰는 역참조 색인. 명령 안에서 낡아도 「함께 씀」을 더 많이 보는 쪽이라(지운 연결이 남음) 안전하다
  private typeIdx: Map<ExpressId, ExpressId[]> | null = null;
  private propIdx: Map<ExpressId, ExpressId[]> | null = null;

  /** 고칠 수 없어 건너뛴 대상과 까닭(36차) */
  readonly refused: { e: EditError; ids: ExpressId[] }[] = [];

  constructor(
    readonly b: TxBuilder,
    readonly oh: OwnerHistories,
  ) {}

  get v(): ModelView {
    return this.b.view;
  }

  /** 세트 → 그것을 HasPropertySets에 둔 타입들 */
  typeUsers(p: ExpressId): ExpressId[] {
    if (!this.typeIdx) {
      const m = new Map<ExpressId, ExpressId[]>();
      for (const t of this.v.idsOf('IFCTYPEOBJECT')) for (const s of refsOf(this.v.attr(t, 'HasPropertySets'))) push(m, s, t);
      this.typeIdx = m;
    }
    return this.typeIdx.get(p) ?? [];
  }

  /** 속성 → 그것을 HasProperties에 둔 세트들 */
  psetsWithProp(x: ExpressId): ExpressId[] {
    if (!this.propIdx) {
      const m = new Map<ExpressId, ExpressId[]>();
      const v = this.v;
      for (const p of v.idsOf(PSET)) {
        if (!v.state.patched.has(p)) {
          // 손대지 않은 원본은 값을 만들지 않고 참조만 훑는다(세트가 수십만 개인 파일)
          const hi = v.attrIndex(p, 'HasProperties');
          v.store.forEachRef(p, (ref, arg) => {
            if (arg === hi) push(m, ref, p);
          });
        } else for (const r of refsOf(v.attr(p, 'HasProperties'))) push(m, r, p);
      }
      this.propIdx = m;
    }
    return this.propIdx.get(x) ?? [];
  }
}

function push<K>(m: Map<K, ExpressId[]>, k: K, v: ExpressId): void {
  let l = m.get(k);
  if (!l) m.set(k, (l = []));
  if (!l.includes(v)) l.push(v);
}

function unique(ids: readonly ExpressId[]): ExpressId[] {
  return [...new Set(ids)];
}

// ── 찾기 ──

function typeOf(v: ModelView, el: ExpressId): ExpressId {
  for (const r of v.relationsOf(el, REL_TYPE)) if (refsOf(v.attr(r, 'RelatedObjects')).includes(el)) return refOf(v.attr(r, 'RelatingType'));
  return 0;
}

function resolveHolders(ctx: Ctx, targets: readonly ExpressId[], scope: 'occurrence' | 'type'): Holder[] {
  const v = ctx.v;
  const out: Holder[] = [];
  const seen = new Set<string>();
  if (!targets.length) throw new EditError('target.empty', '고를 개체가 없습니다');
  for (const t of targets) {
    if (!v.has(t)) throw new EditError('target.missing', `#${t} 개체가 없습니다`, t);
    let h: Holder;
    if (v.isA(t, 'IFCTYPEOBJECT')) h = { kind: 'type', id: t };
    else if (scope === 'type') {
      const ty = typeOf(v, t);
      if (!ty) throw new EditError('type.missing', `#${t}에 타입이 없습니다`, t);
      h = { kind: 'type', id: ty };
    } else {
      if (!v.isA(t, 'IFCOBJECTDEFINITION')) throw new EditError('target.kind', `#${t} ${v.typeName(t)}에는 속성 세트를 달 수 없습니다`, t);
      h = { kind: 'occ', id: t };
    }
    const key = `${h.kind}:${h.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(h);
    }
  }
  return out;
}

/**
 * setProp이 값을 적을 자리. 형식의 값은 고른 요소마다 그 값이 보이는 곳에 적는다: 같은 속성을 요소에 따로 적었으면 그 요소, 물려받으면 그 형식, 형식이 없으면 요소.
 * 35차 전에는 모두 형식에만 적어, 따로 적은 요소는 함께 골라도 옛 값 그대로였고 형식 없는 요소가 하나라도 섞이면 모두 거절했다
 */
function propHolders(ctx: Ctx, cmd: Extract<EditCommand, { c: 'setProp' }>): Holder[] {
  if (cmd.scope !== 'type') return resolveHolders(ctx, cmd.targets, cmd.scope);
  const v = ctx.v;
  const own: ExpressId[] = [];
  const bare: ExpressId[] = [];
  const typed: ExpressId[] = [];
  for (const t of cmd.targets) {
    const occ = v.has(t) && v.isA(t, 'IFCOBJECTDEFINITION') && !v.isA(t, 'IFCTYPEOBJECT');
    const p = occ ? findPset(v, { kind: 'occ', id: t }, cmd.pset, cmd.prop) : 0;
    if (p && propNamed(v, p, cmd.prop)) own.push(t);
    else if (occ && !typeOf(v, t)) bare.push(t);
    else typed.push(t);
  }
  // 고른 것 어디에도 형식이 없으면 형식에 적을 수 없다(resolveHolders가 거절한다)
  if (!typed.length && !own.some((t) => typeOf(v, t))) return resolveHolders(ctx, cmd.targets, 'type');
  const occ = [...own, ...bare];
  return [...(typed.length ? resolveHolders(ctx, typed, 'type') : []), ...(occ.length ? resolveHolders(ctx, occ, 'occurrence') : [])];
}

/** 관계가 다는 세트들. IFC4는 세트 묶음(IFCPROPERTYSETDEFINITIONSET((#1,#2)) — 형식 있는 목록)일 수 있다 */
export const defsOf = (v: ModelView, rel: ExpressId): ExpressId[] => refsIn(v.attr(rel, 'RelatingPropertyDefinition'));

/** 속성 칸이 보이는 것과 같은 세트들(model/psets defs·typeSetIds): 타입은 HasPropertySets와 타입에 직접 건 관계 둘 다 */
export function psetsOf(v: ModelView, h: Holder): ExpressId[] {
  const out: ExpressId[] = h.kind === 'type' ? refsOf(v.attr(h.id, 'HasPropertySets')) : [];
  for (const r of v.relationsOf(h.id, REL_PROPS)) {
    if (!refsOf(v.attr(r, 'RelatedObjects')).includes(h.id)) continue;
    for (const p of defsOf(v, r)) if (!out.includes(p)) out.push(p);
  }
  return out;
}

/**
 * 고칠 세트: 속성 칸에서 고른 그 세트(set)가 달려 있으면 그것, 아니면 이름이 같은 세트 가운데 그 속성이 든 것(없으면 첫 것).
 * 이름이 같은 세트가 둘인 파일이 있다 — 28차 전에는 늘 첫 세트를 골라, 둘째 세트의 값을 고치면 보이던 값은 그대로이고 첫 세트에 없던 속성이 생겼다
 * 이름이 똑같은 것이 없으면 대소문자만 다른 것을 고친다(35차 — 속성 칸·검색이 같은 이름으로 읽는 것과 같게. 전에는 뜻이 같은 세트·속성이 하나 더 생겼다)
 */
export function findPset(v: ModelView, h: Holder, name: string, prop: string, set = 0): ExpressId {
  const all = psetsOf(v, h).filter((p) => v.isA(p, PSET));
  if (set && all.includes(set)) return set;
  const named = sameNamed(v, all, name);
  return named.find((p) => propNamed(v, p, prop)) ?? named[0] ?? 0;
}

/** 이름이 name인 것들(없으면 대소문자만 다른 것들) */
function sameNamed(v: ModelView, ids: readonly ExpressId[], name: string): ExpressId[] {
  const names = ids.map((x) => textOf(v.attr(x, 'Name')));
  const exact = ids.filter((_, i) => names[i] === name);
  return exact.length ? exact : ids.filter((_, i) => names[i]?.toLowerCase() === name.toLowerCase());
}

export function propNamed(v: ModelView, p: ExpressId, name: string): ExpressId {
  return sameNamed(v, refsOf(v.attr(p, 'HasProperties')), name)[0] ?? 0;
}

export function psetUsers(ctx: Ctx, p: ExpressId): Users {
  const v = ctx.v;
  const rels = v.relationsOf(p, REL_PROPS).filter((r) => defsOf(v, r).includes(p));
  const occ = new Set<ExpressId>();
  for (const r of rels) for (const o of refsOf(v.attr(r, 'RelatedObjects'))) occ.add(o);
  return { rels, occ, types: new Set(ctx.typeUsers(p)) };
}

/** 세트를 쓰는 개체가 모두 이 대상들인지(그러면 제자리에서 고친다) */
function coveredBy(users: Users, hs: readonly Holder[]): boolean {
  const ids = new Set(hs.map((h) => h.id));
  return [...users.occ, ...users.types].every((id) => ids.has(id));
}

// ── 만들기 ──

/** 값의 속성 이름과 적을 글의 짝(설정값을 적을 수 없는 IFC2X3은 하한·상한뿐) */
export function shapeCells(put: Put): [string, RawArg][] {
  return put.nominal.map((raw, i) => [SHAPE[put.shape][i + 1]!, raw]);
}

export function newProp(ctx: Ctx, put: Put): ExpressId {
  const cls = SHAPE[put.shape][0];
  const rest: Record<string, RawArg> = put.shape === 'enum' ? { EnumerationReference: put.from ?? '$' } : Object.fromEntries(unitsAt(put.shape).map((at, i) => [at, put.units?.[i] ?? '$']));
  return ctx.b.create(cls, buildArgs(ctx.b.schema, cls, { Name: strRaw(put.prop), ...Object.fromEntries(shapeCells(put)), ...rest }));
}

export function newPset(ctx: Ctx, nameRaw: RawArg, descRaw: RawArg, props: readonly ExpressId[]): ExpressId {
  const b = ctx.b;
  return b.create(
    PSET,
    buildArgs(b.schema, PSET, {
      GlobalId: strRaw(b.guid()),
      OwnerHistory: ctx.oh.forNew(b),
      Name: nameRaw,
      Description: descRaw,
      HasProperties: refListRaw(props),
    }),
  );
}

export function newRelProps(ctx: Ctx, objects: readonly ExpressId[], p: ExpressId): void {
  const b = ctx.b;
  // 스키마 표가 RelatedObjects를 SET [1:1]로 적었으면(IFC4 첫 판) 대상마다 관계 하나
  const s = b.schema;
  const c = s.code(REL_PROPS);
  const t = s.table.attrs[c]?.[s.attrIndex(c, 'RelatedObjects')]?.type;
  const single = !!t && (t.k === 'set' || t.k === 'list' || t.k === 'array') && t.max === 1;
  for (const group of single ? objects.map((o) => [o]) : [objects])
    b.create(
      REL_PROPS,
      buildArgs(s, REL_PROPS, {
        GlobalId: strRaw(b.guid()),
        OwnerHistory: ctx.oh.forNew(b),
        RelatedObjects: refListRaw(group),
        RelatingPropertyDefinition: refRaw(p),
      }),
    );
}

/** 속성 x의 단위들(unitsAt 차례). 값 형식이 바뀌면 옛 단위는 맞지 않으므로 뺀다 */
function unitsFor(v: ModelView, x: ExpressId, next: Pick<Typed, 'type' | 'defined'>, shape: Put['shape']): RawArg[] {
  const old = typesOf(v, x, shape);
  return unitsAt(shape).map((at, i) => (old[i] && old[i] !== (i ? next.defined! : next.type).toUpperCase() ? '$' : (v.attrRaw(x, at) ?? '$')));
}

/** 속성 x에 적힌 값의 형(목록이면 첫 값, 범위면 적힌 첫 값, 표 값이면 열마다). 값이 없으면 빈 글 */
function typesOf(v: ModelView, x: ExpressId, shape: Put['shape']): string[] {
  const first = (ats: readonly string[]): string => {
    const old = ats.flatMap((at) => v.attr(x, at) ?? [])[0];
    return old instanceof StepTyped ? old.type : '';
  };
  const ats = SHAPE[shape].slice(1);
  return shape === 'table' ? ats.map((at) => first([at])) : [first(ats)];
}

/** 속성 x의 사본에 새 값을 넣는다 */
function copyPropWith(ctx: Ctx, x: ExpressId, put: Put): ExpressId {
  const v = ctx.v;
  const args = v.raw(x)!.slice();
  for (const [at, raw] of shapeCells(put)) args[v.attrIndex(x, at)] = raw;
  const units = put.units ?? unitsFor(v, x, put, put.shape);
  unitsAt(put.shape).forEach((at, i) => (args[v.attrIndex(x, at)] = units[i]!));
  return ctx.b.create(v.typeName(x), args);
}

/** 세트 p의 사본(속성 사본 포함)에 edit을 적용해 만든다. 속성이 하나도 남지 않으면 0 */
function clonePset(ctx: Ctx, p: ExpressId, edit: PsetEdit): ExpressId {
  const v = ctx.v;
  const props: ExpressId[] = [];
  const at = propNamed(v, p, edit.prop);
  for (const x of refsOf(v.attr(p, 'HasProperties'))) {
    if (x === at) {
      if (edit.kind === 'delete') continue;
      props.push(copyPropWith(ctx, x, edit));
      continue;
    }
    // 고르지 않은 요소와 속성 개체를 함께 쓰지 않게 모두 베낀다(인자 원문 그대로 — 단위·하위 속성 참조는 함께 쓴다)
    props.push(ctx.b.create(v.typeName(x), v.raw(x)!.slice()));
  }
  if (edit.kind === 'set' && !at) props.push(newProp(ctx, edit));
  if (!props.length) return 0;
  return newPset(ctx, v.attrRaw(p, 'Name') ?? '$', v.attrRaw(p, 'Description') ?? '$', props);
}

type Member = (r: ExpressId, id: ExpressId) => boolean;
/** 관계 r이 개체 id에 거는지. 5,000개가 관계 하나를 함께 쓰면 요소마다 그 목록을 훑는 일이 수의 제곱이 되므로 관계마다 한 번만 읽는다(읽은 뒤에 고친 것은 모른다) */
export function memberIn(v: ModelView): Member {
  const members = new Map<ExpressId, ReadonlySet<ExpressId>>();
  return (r, id) => (members.get(r) ?? members.set(r, new Set(refsOf(v.attr(r, 'RelatedObjects')))).get(r)!).has(id);
}

/** 개체에 관계로 단 세트들을 관계의 번호 차례로: 읽는 쪽(model/psets.ts)이 앞의 것을 먼저 본다 */
export function orderOf(v: ModelView, id: ExpressId, has: Member): ExpressId[] {
  const rels = v.relationsOf(id, REL_PROPS).filter((r) => has(r, id));
  return [...rels].sort((a, b) => a - b).flatMap((r) => defsOf(v, r));
}

/** 한 개체에 단 세트들의 차례와, 그 가운데 이름이 같은 것들 */
export interface Twins {
  all: ExpressId[];
  groups: ExpressId[][];
}
/** 개체들에서 이름(대소문자 무시)이 같은 세트가 둘 이상인 것과, 그 개체에 단 세트들의 지금 차례 */
export function twinSets(v: ModelView, ids: Iterable<ExpressId>, has = memberIn(v)): Map<ExpressId, Twins> {
  const titles = new Map<ExpressId, string>();
  const titled = (p: ExpressId): string => titles.get(p) ?? titles.set(p, v.isA(p, PSET) ? (textOf(v.attr(p, 'Name')) ?? '').toLowerCase() : '').get(p)!;
  const out = new Map<ExpressId, Twins>();
  for (const id of ids) {
    const all = orderOf(v, id, has);
    const by = new Map<string, ExpressId[]>();
    for (const p of all) if (titled(p)) push(by, titled(p), p);
    const groups = [...by.values()].filter((l) => l.length > 1);
    if (groups.length) out.set(id, { all, groups });
  }
  return out;
}

/**
 * 이름이 같은 세트들이 앞의 차례(twins)를 잃었으면 세트들을 그 차례대로 다시 단다. now는 세트가 그 개체에서 무엇이 되었는지(그대로면 저 자신, 없어졌으면 0).
 * 한 관계가 세트 여럿을 달 수 있어(IFC4), 하나를 떼면 그 관계의 다른 세트도 뒤로 간다. 그래서 어긋난 것부터 끝까지, 그 뒤의 것과 관계를 나눠 쓰는 앞의 세트까지 차례대로 다시 단다. 일의 양: 개체마다 단 세트의 수, 차례가 같은 개체끼리 관계 하나
 */
export function keepOrder(ctx: Ctx, twins: ReadonlyMap<ExpressId, Twins>, now: (id: ExpressId, p: ExpressId) => ExpressId): void {
  const { v } = ctx;
  const has = memberIn(v);
  const same = new Map<string, { sets: ExpressId[]; ids: ExpressId[] }>();
  for (const [id, { all, groups }] of twins) {
    const own = orderOf(v, id, has);
    const want = all.map((p) => now(id, p));
    let from = want.length;
    for (const l of groups) {
      const mine = l.map((p) => now(id, p)).filter((p) => p);
      const have = own.filter((p) => mine.includes(p));
      const at = mine.findIndex((p, i) => p !== have[i]);
      if (at >= 0) from = Math.min(from, want.indexOf(mine[at]!));
    }
    if (from === want.length) continue;
    const shared = v.relationsOf(id, REL_PROPS).flatMap((r) => (has(r, id) ? [defsOf(v, r).map((p) => want.indexOf(p)).filter((i) => i >= 0)] : [])).filter((l) => l.length > 1);
    for (let was = -1; was !== from; ) {
      was = from;
      for (const l of shared) if (l.some((i) => i >= from)) from = l.reduce((m, i) => Math.min(m, i), from);
    }
    const sets = want.slice(from).filter((p) => p);
    const key = sets.join();
    (same.get(key) ?? same.set(key, { sets, ids: [] }).get(key)!).ids.push(id);
  }
  for (const { sets, ids } of same.values())
    for (const p of sets) {
      untie(ctx, p, new Set(ids), psetUsers(ctx, p).rels);
      newRelProps(ctx, ids, p);
    }
}

/** 개체들을 관계 rels(세트 p를 단 것들)에서 뗀다. 뗀 것들을 준다 */
export function untie(ctx: Ctx, p: ExpressId, ids: ReadonlySet<ExpressId>, rels: readonly ExpressId[]): Set<ExpressId> {
  const { b, v } = ctx;
  const gone = new Set<ExpressId>();
  for (const r of rels) {
    const list = refsOf(v.attr(r, 'RelatedObjects'));
    const out = list.filter((id) => ids.has(id));
    if (!out.length) continue;
    // 세트 여럿을 한 관계로 단 것(IFC4 IfcPropertySetDefinitionSet)은 대상을 빼면 다른 세트까지 떨어지므로 그 세트들을 새 관계로 다시 단다
    const others = defsOf(v, r).filter((q) => q !== p);
    if (out.length < list.length) b.setAttr(r, 'RelatedObjects', refListRaw(list.filter((id) => !ids.has(id))));
    else b.remove(r);
    for (const q of others) newRelProps(ctx, out, q);
    for (const id of out) gone.add(id);
  }
  return gone;
}

/** 대상들을 세트 p에서 떼고 p2(있으면)에 단다 */
function detach(ctx: Ctx, hs: readonly Holder[], p: ExpressId, users: Users, p2: ExpressId): void {
  const { b, v } = ctx;
  const ids = new Set(hs.map((h) => h.id));
  const twins = twinSets(v, ids);
  const moved = untie(ctx, p, ids, users.rels);
  const occ = [...ids].filter((id) => moved.has(id));
  if (p2 && occ.length) newRelProps(ctx, occ, p2);
  for (const h of hs) {
    if (h.kind !== 'type' || !users.types.has(h.id)) continue;
    const next = refsOf(v.attr(h.id, 'HasPropertySets')).flatMap((x) => (x === p ? (p2 ? [p2] : []) : [x]));
    b.setAttr(h.id, 'HasPropertySets', next.length ? refListRaw(next) : '$');
  }
  keepOrder(ctx, twins, (id, q) => (q === p && moved.has(id) ? p2 : q));
}

/** 새 세트 p를 대상들에 단다 */
function attach(ctx: Ctx, hs: readonly Holder[], p: ExpressId): void {
  const occ = hs.filter((h) => h.kind === 'occ').map((h) => h.id);
  if (occ.length) newRelProps(ctx, occ, p);
  for (const h of hs) {
    if (h.kind !== 'type') continue;
    const list = refsOf(ctx.v.attr(h.id, 'HasPropertySets'));
    if (!list.includes(p)) ctx.b.setAttr(h.id, 'HasPropertySets', refListRaw([...list, p]));
  }
}

/** 세션에서 만든 속성이 어느 세트에도 남지 않으면 지운다 */
export function dropOrphanProp(ctx: Ctx, x: ExpressId): void {
  const { b, v } = ctx;
  if (!b.isCreated(x)) return;
  // 세션에서 만든 속성은 세션에서 만든 세트만 가리킨다(원본은 새 번호를 모른다)
  for (const [id, e] of v.state.patched) if (v.isTypeA(e.type, PSET) && refsOf(v.attr(id, 'HasProperties')).includes(x)) return;
  b.remove(x);
}

/** 세트 p를 통째로 지운다(쓰는 개체가 모두 대상일 때) */
function removePset(ctx: Ctx, p: ExpressId, users: Users): void {
  const { b, v } = ctx;
  for (const r of users.rels) {
    const others = defsOf(v, r).filter((q) => q !== p);
    if (others.length) b.setAttr(r, 'RelatingPropertyDefinition', `IFCPROPERTYSETDEFINITIONSET(${refListRaw(others)})`);
    else b.remove(r);
  }
  for (const t of users.types) {
    const next = refsOf(v.attr(t, 'HasPropertySets')).filter((x) => x !== p);
    b.setAttr(t, 'HasPropertySets', next.length ? refListRaw(next) : '$');
  }
  const props = refsOf(v.attr(p, 'HasProperties'));
  b.remove(p);
  for (const x of props) dropOrphanProp(ctx, x);
}

/** 지금 값이 넣은 값과 같은지(글자 꼴 — `1.50`과 `1.5`, 날 UTF-8과 \X2\ — 만 다르면 같다) */
export function sameValue(cur: StepValue | undefined, nominal: RawArg): boolean {
  return equal(cur, parseRaw(nominal));
}

function equal(cur: StepValue | undefined, next: StepValue | undefined): boolean {
  if (cur == null || next == null) return cur == null && next == null;
  if (Array.isArray(cur) && Array.isArray(next)) return cur.length === next.length && cur.every((x, i) => equal(x, next[i]));
  if (!(cur instanceof StepTyped) || !(next instanceof StepTyped) || cur.type !== next.type) return false;
  const [a, b] = [cur.value, next.value];
  return a instanceof StepEnum && b instanceof StepEnum ? a.value === b.value : a === b;
}

/** 값의 갈래가 같은 IFC 형의 이름표: 글(IfcLabel·IfcText·IfcIdentifier), 예/아니요, 단위 없는 수, 값 범위만 다른 형(IfcPositiveLengthMeasure와 IfcLengthMeasure 등) */
function kindOf(type: string): string {
  if (/^IFC(LABEL|TEXT|IDENTIFIER)$/.test(type)) return 'text';
  if (/^IFC(BOOLEAN|LOGICAL)$/.test(type)) return 'bool';
  if (/^IFC(REAL|INTEGER)$/.test(type)) return 'number';
  return type.replace(/^IFC(POSITIVE|NONNEGATIVE|NORMALISED)?/, '');
}

/** 넣은 값 → 값이 든 속성마다의 글 */
export function rawValues(v: ModelView, { type, value, of, defined }: PropInput): RawArg[] {
  if (of === 'table') return [type, defined!].map((t, at) => formatValue({ type: t, value: (value as (string | number)[]).filter((_, i) => i % 2 === at) }, v.schema));
  return (of === 'range' ? (value as (number | null)[]) : [value]).map((x) => formatValue({ type, value: x }, v.schema));
}

/**
 * 속성 x에 넣을 값의 형. 속성 칸에 보인 속성과 갈래가 같은 형이면 x의 형을 지키고, 그 형에 넣을 수 없는 값이거나 갈래가 다르면 보인 속성의 형으로 적는다
 * (35차 — 전에는 늘 보인 속성의 형으로 바꿔, 함께 고른 IfcText·IfcIdentifier가 IfcLabel이, 정수가 IfcReal이 되었다)
 */
function typedFor(v: ModelView, x: ExpressId, value: PropInput, next: Typed, shape: Put['shape']): Typed {
  if (!x || next.nominal.every((raw) => raw === '$')) return next;
  const old = typesOf(v, x, shape);
  const keep = (i: number, type: string): string => (old[i] && kindOf(old[i]) === kindOf(type) ? old[i] : type);
  const own = { type: keep(0, next.type), ...(next.defined ? { defined: keep(1, next.defined) } : {}) };
  if (own.type === next.type && own.defined === next.defined) return next;
  try {
    return { ...own, nominal: rawValues(v, { ...value, ...own }) };
  } catch (e) {
    if (e instanceof EditError) return next;
    throw e;
  }
}

/**
 * 이미 있는 속성 x에 적을 것. 넣을 수 없으면 EditError(값의 꼴이 다르거나, 열거 정의에 그 값이 없거나 단위가 다름).
 * 속성 칸에 보인 속성(own)은 사용자가 고른 형으로, 함께 고른 것은 제 형을 지킨다
 */
export function putFor(v: ModelView, x: ExpressId, own: boolean, value: PropInput, fresh: Put): Put {
  if (!v.isA(x, SHAPE[fresh.shape][0])) {
    if (fresh.shape === 'one') throw new EditError('prop.kind', `#${x} ${v.typeName(x)}는 값 하나짜리 속성이 아니라 고칠 수 없습니다`, x);
    throw new EditError('prop.kind', `#${x} ${v.typeName(x)}는 값의 종류가 달라 고칠 수 없습니다`, x);
  }
  if (fresh.shape !== 'enum') return own ? fresh : { ...fresh, ...typedFor(v, x, value, fresh, fresh.shape) };
  // 열거 값은 그 속성이 따르는 목록(EnumerationReference)에 있는 것만 적을 수 있다(명세 IfcPropertyEnumeratedValue WR21)
  const no = (): never => {
    throw new EditError('prop.choice', `#${x} ${v.typeName(x)}의 고를 값 목록에 없는 값입니다`, x);
  };
  const ref = refOf(v.attr(x, 'EnumerationReference'));
  const list = ref ? v.attr(ref, 'EnumerationValues') : null;
  if (!Array.isArray(list)) return no();
  const vals = (value.value as (string | number)[]).map((want) => list.find((e): e is StepTyped => e instanceof StepTyped && e.value === want) ?? no());
  const base = refOf(parseRaw(fresh.from!));
  if (ref !== base && vals.some((e) => typeof e.value === 'number') && (v.attrRaw(ref, 'Unit') ?? '$') !== (v.attrRaw(base, 'Unit') ?? '$')) return no();
  return vals.length ? { ...fresh, nominal: [`(${vals.map((e) => formatValue({ type: e.type, value: e.value as string | number }, v.schema)).join(',')})`] } : fresh;
}

/** 고른 열거 값들이 차례만 다르고 같은지 */
function sameChoice(cur: StepValue | undefined, nominal: RawArg): boolean {
  const next = parseRaw(nominal);
  return Array.isArray(cur) && Array.isArray(next) && cur.length === next.length && next.every((n) => cur.some((c) => equal(c, n)));
}

/** 자리 h의 값을 고치려던 대상들: 요소는 저 자신, 형식은 그 형식의 값이 보이는(값을 요소에 따로 적지 않은) 고른 요소 */
function targetsAt(v: ModelView, h: Holder, targets: readonly ExpressId[], holders: readonly Holder[]): ExpressId[] {
  if (h.kind === 'occ') return [h.id];
  const own = new Set(holders.filter((o) => o.kind === 'occ').map((o) => o.id));
  return unique(targets).filter((t) => t === h.id || (!own.has(t) && typeOf(v, t) === h.id));
}

// ── 명령 ──

function setProp(ctx: Ctx, cmd: Extract<EditCommand, { c: 'setProp' }>): void {
  const v = ctx.v;
  if (!cmd.pset.trim() || !cmd.prop.trim()) throw new EditError('prop.name', '속성 세트 이름과 속성 이름이 있어야 합니다');
  const { of: many, value } = cmd.value;
  const shape: Put['shape'] = many ?? 'one';
  const [cls, at] = SHAPE[shape];
  if (Array.isArray(value) !== !!many) throw new EditError('value.type', `값 형식 이름이 올바르지 않습니다: ${fileValue(String(cmd.value.type))}`);
  const empty = Array.isArray(value) && !value.length;
  if (many === 'range') {
    const [lower = null, upper = null] = value as (number | string | null)[];
    if ((value as unknown[]).every((x) => x === null)) throw new EditError('value.empty', '이 속성은 값이 하나 이상 있어야 합니다');
    // 수이면 상한이 하한보다 커야 한다(명세 IfcPropertyBoundedValue의 비공식 규칙). 같은 값(폭 없는 범위)은 둔다
    if (lower !== null && upper !== null && valueBaseType(cmd.value.type, v.schema) !== 'STRING' && Number(lower) > Number(upper)) throw new EditError('value.order', '하한이 상한보다 큽니다');
  }
  // 값이 하나도 없는 열거·목록은 파일에 「$」로 적는다(IFC4 선택 속성). IFC2X3은 하나 이상 있어야 한다
  else if (empty && !v.schema.table.attrs[v.schema.code(cls)]?.[v.schema.attrIndex(v.schema.code(cls), at)]?.optional) throw new EditError('value.empty', '이 속성은 값이 하나 이상 있어야 합니다');
  if (many === 'table') {
    const list = value as (string | number)[];
    if (list.length % 2 || !cmd.value.defined || list.some((x) => x === null || x === '')) throw new EditError('value.row', '표 값은 줄마다 두 칸을 모두 채워야 합니다');
    // 정의하는 값은 겹치지 않는다(명세 IfcPropertyTableValue — LIST OF UNIQUE)
    if (new Set(list.filter((_, i) => i % 2 === 0)).size * 2 < list.length) throw new EditError('value.unique', '정의하는 값이 겹칩니다');
  }
  const next: Typed = {
    type: String(cmd.value.type ?? '').trim().toUpperCase(),
    ...(many === 'table' ? { defined: cmd.value.defined!.trim().toUpperCase() } : {}),
    nominal: empty ? SHAPE[shape].slice(1).map(() => '$') : rawValues(v, cmd.value),
  };
  const holders = propHolders(ctx, cmd);
  // 넣은 수는 속성 칸에 보인 단위의 값이다. 함께 고른 다른 요소의 속성은 단위가 다르거나 없을 수 있어 그 단위도 같이 적는다
  // (34차 — 전에는 수만 적어, 200 mm 벽과 0.24 m 벽을 함께 골라 300을 넣으면 뒤의 벽이 300 m가 되었다)
  const shown = cmd.set && next.nominal.some((raw) => raw !== '$') && v.has(cmd.set) && v.isA(cmd.set, PSET) ? propNamed(v, cmd.set, cmd.prop) : 0;
  const units = shown && shape !== 'enum' && v.isA(shown, cls) ? unitsFor(v, shown, next, shape) : undefined;
  const from = cmd.set && shape === 'enum' ? (v.attrRaw(propNamed(v, cmd.set, cmd.prop), 'EnumerationReference') ?? '$') : '$';
  if (shape === 'enum' && from === '$') throw new EditError('prop.choice', '고를 값 목록이 없는 속성입니다');
  const fresh: Put = { shape, prop: cmd.prop, ...next, units, from };
  // 먼저 모두 읽고(세트별로 묶기) 나서 쓴다
  const groups = new Map<ExpressId, Holder[]>();
  const missing: Holder[] = [];
  for (const h of holders) {
    const p = findPset(v, h, cmd.pset, cmd.prop, cmd.set);
    if (!p) missing.push(h);
    else {
      let g = groups.get(p);
      if (!g) groups.set(p, (g = []));
      g.push(h);
    }
  }
  // 그 속성이 있어도 넣을 수 없는 대상(값의 꼴이 다른 속성, 고를 값 목록에 그 값이 없는 열거)은 건너뛰고 나머지를 고친다. 고칠 수 있는 것이 하나도 없으면 거절한다
  // (36차 — 전에는 하나라도 섞이면 모두 거절했다)
  const puts = new Map<ExpressId, Put>();
  for (const [p, hs] of groups) {
    const had = propNamed(v, p, cmd.prop);
    try {
      puts.set(p, had ? putFor(v, had, had === shown || !shown, cmd.value, fresh) : fresh);
    } catch (e) {
      if (!(e instanceof EditError)) throw e;
      ctx.refused.push({ e, ids: hs.flatMap((h) => targetsAt(v, h, cmd.targets, holders)) });
    }
  }
  if (!puts.size && !missing.length && ctx.refused.length) throw ctx.refused[0]!.e;
  for (const [p, put] of puts) {
    const hs = groups.get(p)!;
    const had = propNamed(v, p, cmd.prop);
    // 고치지 않고 「적용」만 누른 값은 그대로 둔다 — 함께 쓰는 세트를 까닭 없이 베끼거나 원본 글자를 바꾸지 않게
    if (had && (shapeCells(put).every(([a, raw]) => sameValue(v.attr(had, a), raw)) || (many === 'enum' && sameChoice(v.attr(had, at), put.nominal[0]!))) && (!units || unitsAt(shape).every((a, i) => units[i] === (v.attrRaw(had, a) ?? '$')))) continue;
    const users = psetUsers(ctx, p);
    if (!coveredBy(users, hs)) {
      detach(ctx, hs, p, users, clonePset(ctx, p, { kind: 'set', ...put }));
      continue;
    }
    const props = refsOf(v.attr(p, 'HasProperties'));
    const x = had;
    if (!x) {
      ctx.b.setAttr(p, 'HasProperties', refListRaw([...props, newProp(ctx, put)]));
      continue;
    }
    if (ctx.psetsWithProp(x).some((q) => q !== p)) {
      // 다른 세트도 이 속성 개체를 쓴다: 새 속성으로 바꿔 끼운다
      const x2 = copyPropWith(ctx, x, put);
      ctx.b.setAttr(p, 'HasProperties', refListRaw(props.map((q) => (q === x ? x2 : q))));
    } else {
      const own = units ?? unitsFor(v, x, put, shape);
      for (const [a, raw] of shapeCells(put)) ctx.b.setAttr(x, a, raw);
      unitsAt(shape).forEach((a, i) => ctx.b.setAttr(x, a, own[i]!));
    }
  }
  // 요소들은 새 세트 하나를 함께 쓰고, 형식에는 하나씩 단다(IFC2X3은 한 세트를 두 형식의 HasPropertySets에 둘 수 없다 — IfcPropertySetDefinition.DefinesType SET [0:1])
  const occ = missing.filter((h) => h.kind === 'occ');
  for (const hs of [...(occ.length ? [occ] : []), ...missing.filter((h) => h.kind === 'type').map((h) => [h])])
    attach(ctx, hs, newPset(ctx, strRaw(cmd.pset), '$', [newProp(ctx, fresh)]));
}

function deleteProp(ctx: Ctx, cmd: Extract<EditCommand, { c: 'deleteProp' }>): void {
  const v = ctx.v;
  const groups = new Map<ExpressId, Holder[]>();
  for (const h of resolveHolders(ctx, cmd.targets, 'occurrence')) {
    const p = findPset(v, h, cmd.pset, cmd.prop);
    if (!p || !propNamed(v, p, cmd.prop)) continue;
    let g = groups.get(p);
    if (!g) groups.set(p, (g = []));
    g.push(h);
  }
  for (const [p, hs] of groups) {
    const users = psetUsers(ctx, p);
    if (!coveredBy(users, hs)) {
      detach(ctx, hs, p, users, clonePset(ctx, p, { kind: 'delete', prop: cmd.prop }));
      continue;
    }
    const x = propNamed(v, p, cmd.prop);
    const rest = refsOf(v.attr(p, 'HasProperties')).filter((q) => q !== x);
    // HasProperties는 SET [1:?]: 마지막 속성을 빼면 세트와 그 관계를 지운다
    if (!rest.length) removePset(ctx, p, users);
    else {
      ctx.b.setAttr(p, 'HasProperties', refListRaw(rest));
      dropOrphanProp(ctx, x);
    }
  }
}

export const STRING_ATTRS = new Set(['Name', 'Description', 'ObjectType', 'Tag', 'LongName']);
/** 스키마에서 Name은 선택 속성이지만 WHERE 규칙이 꼭 있어야 한다고 적은 것(IfcProject HasName · IfcTypeObject NameRequired · IfcBuildingElementProxy HasObjectName) */
const NAMED = ['IFCPROJECT', 'IFCTYPEOBJECT', 'IFCBUILDINGELEMENTPROXY'];

/** 비우면 WHERE 규칙에 어긋나는 글자 속성인지: 위의 이름, PredefinedType이 USERDEFINED인 요소의 ObjectType(그 종류를 적는 자리) */
export function needed(v: ModelView, id: ExpressId, attr: string): boolean {
  if (attr === 'Name') return NAMED.some((t) => v.isA(id, t));
  const kind = attr === 'ObjectType' ? v.attr(id, 'PredefinedType') : undefined;
  return kind instanceof StepEnum && kind.value === 'USERDEFINED';
}

function setAttr(ctx: Ctx, cmd: Extract<EditCommand, { c: 'setAttr' }>): void {
  const v = ctx.v;
  if (!STRING_ATTRS.has(cmd.attr)) throw new EditError('attr.unsupported', `고칠 수 없는 속성입니다: ${fileValue(String(cmd.attr))}`);
  const targets = unique(cmd.targets);
  if (!targets.length) throw new EditError('target.empty', '고를 개체가 없습니다');
  // 그 속성이 없는 클래스(Tag 없는 층·공간 등)나 비울 수 없는 것이 섞이면 건너뛰고 나머지를 고친다(36차 — 전에는 하나라도 섞이면 모두 거절했다)
  const refuse = (e: EditError, id: ExpressId): void => void ctx.refused.push({ e, ids: [id] });
  for (const id of targets) {
    if (!v.has(id)) throw new EditError('target.missing', `#${id} 개체가 없습니다`, id);
    const def = v.attrDef(id, cmd.attr);
    if (!def) {
      refuse(new EditError('attr.missing', `#${id} ${v.typeName(id)}에는 ${cmd.attr} 속성이 없습니다`, id), id);
      continue;
    }
    if (def.type.k === 'entity' || def.type.k === 'select' || def.type.k === 'enum' || def.type.k === 'list' || def.type.k === 'set' || def.type.k === 'array')
      throw new EditError('attr.type', `#${id} ${cmd.attr}는 글자 속성이 아닙니다`, id);
    // 고치지 않고 「적용」만 누른 값은 원본 글자까지 그대로 둔다
    if ((v.attr(id, cmd.attr) ?? null) === cmd.value) continue;
    if (cmd.value === null && (!def.optional || needed(v, id, cmd.attr))) {
      refuse(new EditError('attr.required', `#${id} ${cmd.attr}는 비울 수 없습니다`, id), id);
      continue;
    }
    ctx.b.setAttr(id, cmd.attr, optStrRaw(cmd.value));
  }
  if (ctx.refused.length === targets.length) throw ctx.refused[0]!.e;
}

export function idAttrName(ctx: Ctx): string {
  // IFC2X3 IfcExternalReference.ItemReference → IFC4부터 Identification
  const s = ctx.b.schema;
  const c = s.code('IFCCLASSIFICATIONREFERENCE');
  return c >= 0 && s.attrIndex(c, 'Identification') >= 0 ? 'Identification' : 'ItemReference';
}

export function findClassification(v: ModelView, system: { name: string; edition?: string }): ExpressId {
  for (const c of v.idsOf('IFCCLASSIFICATION')) {
    if (textOf(v.attr(c, 'Name')) !== system.name) continue;
    if (system.edition != null && textOf(v.attr(c, 'Edition')) !== system.edition) continue;
    return c;
  }
  return 0;
}

/** 체계 cls에서 코드가 ident인 참조들(요소마다 참조를 따로 만드는 파일은 같은 코드가 여럿이다) */
function findReferences(ctx: Ctx, cls: ExpressId, ident: string): ExpressId[] {
  const v = ctx.v;
  const key = idAttrName(ctx);
  return [...v.idsOf('IFCCLASSIFICATIONREFERENCE')].filter((r) => refOf(v.attr(r, 'ReferencedSource')) === cls && textOf(v.attr(r, key)) === ident);
}

/** 필수 글자 속성(IFC2X3 IfcClassification.Source·Edition)은 값이 없으면 빈 글로 채운다 */
function optOrEmpty(ctx: Ctx, type: string, attr: string, s: string | undefined): RawArg {
  if (s != null) return strRaw(s);
  const sc = ctx.b.schema;
  const c = sc.code(type);
  const i = c >= 0 ? sc.attrIndex(c, attr) : -1;
  return i >= 0 && !sc.table.attrs[c]![i]!.optional ? "''" : '$';
}

/** 분류 체계를 찾거나 새로 만든다 */
function classificationFor(ctx: Ctx, sys: { name: string; edition?: string; source?: string }): ExpressId {
  const { b, v } = ctx;
  return (
    findClassification(v, sys) ||
    b.create(
      'IFCCLASSIFICATION',
      buildArgs(b.schema, 'IFCCLASSIFICATION', {
        Source: optOrEmpty(ctx, 'IFCCLASSIFICATION', 'Source', sys.source),
        Edition: optOrEmpty(ctx, 'IFCCLASSIFICATION', 'Edition', sys.edition),
        Name: strRaw(sys.name),
      }),
    )
  );
}
/** 체계에 코드의 참조를 새로 만든다 */
export function buildClassReference(ctx: Ctx, sys: { name: string; edition?: string; source?: string }, ref: { identification: string; name?: string; location?: string }): ExpressId {
  const { b } = ctx;
  const cls = classificationFor(ctx, sys);
  return b.create(
    'IFCCLASSIFICATIONREFERENCE',
    buildArgs(b.schema, 'IFCCLASSIFICATIONREFERENCE', {
      Location: optStrRaw(ref.location),
      [idAttrName(ctx)]: strRaw(ref.identification),
      Name: optStrRaw(ref.name),
      ReferencedSource: refRaw(cls),
    }),
  );
}

function classify(ctx: Ctx, cmd: Extract<EditCommand, { c: 'classify' }>): void {
  const { b, v } = ctx;
  const sys = cmd.system;
  if (!sys.name?.trim()) throw new EditError('class.name', '분류 체계 이름이 있어야 합니다');
  if (!cmd.ref.identification?.trim()) throw new EditError('class.code', '분류 코드가 있어야 합니다');
  const targets = unique(cmd.targets);
  if (!targets.length) throw new EditError('target.empty', '고를 개체가 없습니다');
  for (const t of targets) {
    if (!v.has(t)) throw new EditError('target.missing', `#${t} 개체가 없습니다`, t);
    if (!v.isA(t, 'IFCROOT')) throw new EditError('target.kind', `#${t} ${v.typeName(t)}는 분류할 수 없습니다`, t);
  }
  const cls = classificationFor(ctx, sys);
  const same = findReferences(ctx, cls, cmd.ref.identification);
  const ref = same[0] ?? buildClassReference(ctx, sys, cmd.ref);
  const relsOf = (x: ExpressId): ExpressId[] => v.relationsOf(x, REL_CLASS).filter((r) => refOf(v.attr(r, 'RelatingClassification')) === x);
  const rels = relsOf(ref);
  // 코드가 같은 다른 참조로 이미 붙은 요소도 다시 붙이지 않는다(35차 — 전에는 첫 참조만 봐서 같은 분류가 두 번 붙었다)
  const already = new Set<ExpressId>();
  for (const x of same) for (const r of relsOf(x)) for (const o of refsOf(v.attr(r, 'RelatedObjects'))) already.add(o);
  const todo = targets.filter((t) => !already.has(t));
  if (!todo.length) return;
  if (rels.length) {
    const r = rels[0]!;
    b.setAttr(r, 'RelatedObjects', refListRaw([...refsOf(v.attr(r, 'RelatedObjects')), ...todo]));
    return;
  }
  b.create(
    REL_CLASS,
    buildArgs(b.schema, REL_CLASS, {
      GlobalId: strRaw(b.guid()),
      OwnerHistory: ctx.oh.forNew(b),
      RelatedObjects: refListRaw(todo),
      RelatingClassification: refRaw(ref),
    }),
  );
}

function unclassify(ctx: Ctx, cmd: Extract<EditCommand, { c: 'unclassify' }>): void {
  const { b, v } = ctx;
  if (!v.has(cmd.ref) || !(v.isA(cmd.ref, 'IFCCLASSIFICATIONREFERENCE') || v.isA(cmd.ref, 'IFCCLASSIFICATION')))
    throw new EditError('class.ref', `#${cmd.ref}는 분류 참조가 아닙니다`, cmd.ref);
  const drop = new Set(cmd.targets);
  for (const r of v.relationsOf(cmd.ref, REL_CLASS)) {
    if (refOf(v.attr(r, 'RelatingClassification')) !== cmd.ref) continue;
    const list = refsOf(v.attr(r, 'RelatedObjects'));
    const kept = list.filter((x) => !drop.has(x));
    if (kept.length === list.length) continue;
    if (kept.length) b.setAttr(r, 'RelatedObjects', refListRaw(kept));
    else b.remove(r);
  }
}

/** 인자를 고친 원본 IfcRoot에 세션 MODIFIED 이력을 단다 */
function stampModified(ctx: Ctx): void {
  const { b, v } = ctx;
  const touched = new Set<ExpressId>();
  for (const op of b.ops) {
    if (op.k !== 'arg' || touched.has(op.id) || b.isCreated(op.id) || !v.has(op.id) || !v.isA(op.id, 'IFCROOT')) continue;
    if (op.arg !== v.attrIndex(op.id, 'OwnerHistory')) touched.add(op.id);
  }
  for (const id of touched) ctx.oh.touch(b, id);
}

function labelOf(cmd: EditCommand): string {
  switch (cmd.c) {
    case 'setProp':
      return `속성 설정: ${fileValue(`${cmd.pset}.${cmd.prop}`)}`;
    case 'deleteProp':
      return `속성 삭제: ${fileValue(`${cmd.pset}.${cmd.prop}`)}`;
    case 'setAttr':
      return `${cmd.attr} 바꾸기`;
    case 'classify':
      return `분류 지정: ${fileValue(cmd.ref.identification)}`;
    case 'unclassify':
      return '분류 해제';
    case 'schedule':
      return '공정표 적기';
    case 'cells':
      return '속성 표 넣기';
    case 'zones':
      return '방화구획 적기';
  }
}

/** 명령 하나를 거래로 만든다(builder의 사본 덧층에 이미 적용된 상태). 틀린 명령은 EditError */
export function buildTransaction(b: TxBuilder, oh: OwnerHistories, cmd: EditCommand): Transaction {
  const ctx = new Ctx(b, oh);
  switch (cmd.c) {
    case 'setProp':
      setProp(ctx, cmd);
      break;
    case 'deleteProp':
      deleteProp(ctx, cmd);
      break;
    case 'setAttr':
      setAttr(ctx, cmd);
      break;
    case 'classify':
      classify(ctx, cmd);
      break;
    case 'unclassify':
      unclassify(ctx, cmd);
      break;
    case 'schedule':
      writeTasks(b, oh, cmd);
      break;
    case 'cells':
      writeCells(ctx, cmd.changes);
      break;
    case 'zones':
      writeZones(b, oh, cmd);
      break;
    default:
      throw new EditError('command.unknown', `알 수 없는 편집 명령입니다: ${(cmd as { c?: string }).c}`);
  }
  stampModified(ctx);
  const tx: Transaction = { label: labelOf(cmd), ops: b.ops, elements: unique(cmd.targets) };
  // 건너뛴 대상을 까닭마다 묶는다
  const skipped = new Map<string, Skipped>();
  for (const { e, ids } of ctx.refused) {
    const s = skipped.get(e.code) ?? { code: e.code, ids: [] };
    skipped.set(e.code, { ...s, ids: unique([...s.ids, ...ids]) });
  }
  if (skipped.size) tx.skipped = [...skipped.values()];
  return tx;
}
