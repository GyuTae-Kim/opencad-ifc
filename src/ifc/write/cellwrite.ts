/**
 * 표에서 고친 속성들을 한 번에 적기(105차 — EditCommand 'cells'). 무엇이 달라졌는지는 화면 쪽(src/app/celltable.ts)이 견주고, 여기서는 받은 것을 그대로 적는다. 되돌리기 한 번이 모두를 되돌린다
 *
 * - 세트마다 그것을 단 요소들의 고친 것을 모아, 고친 것이 모두 같은 요소끼리 세트 하나를 나눠 쓴다. 세트를 쓰는 요소가 다 고쳐졌으면 가장 큰 무리는 원래 세트를 제자리에서 고치고, 고치지 않은 요소가 하나라도 있으면
 *   원래 세트는 그대로 두고 무리마다 사본을 단다(commands.ts의 쓸 때 베끼기와 같은 뜻). 그래서 고르지 않은 요소의 값은 바뀌지 않는다
 * - 속성 하나씩 setProp을 부르지 않는 까닭: 5,000개가 세트 하나를 함께 쓰고 값이 저마다 다르면, 하나를 뗄 때마다 5,000개의 목록을 다시 적어 수의 제곱이 된다. 여기서는 관계마다 한 번 적는다
 * - 값의 형과 단위는 그 속성에 적힌 것을 지킨다(화면 쪽이 제 형과 제 단위의 수로 준다). 형식의 값을 요소에 따로 적는 것은 그 요소에 같은 이름의 세트를 새로 다는 것이다(요소의 값이 형식의 값을 덮는다)
 * - 결정(2026-12-26) 한 요소에 이름이 같은 세트가 둘이고 둘 다 그 속성이 있으면 둘을 같은 값으로 고친다. 어느 것이 먼저인지 파일이 말하지 않아, 하나만 고치면 다른 프로그램은 옛 값을 읽는다.
 *   세트를 갈라 새로 달면 그 세트가 뒤로 가, 고치지 않은 속성까지 둘째 세트의 값으로 읽히므로 그런 요소에는 세트들을 앞의 차례대로 다시 단다
 * - 하나를 적지 못해도(고를 값에 없는 값, 비울 수 없는 속성) 나머지는 적고, 그 요소와 까닭을 알린다
 * - 일의 양: 고친 칸의 수 + 고친 세트를 쓰는 개체의 수 + 그 세트의 속성의 수 × 갈라진 무리의 수
 */
import type { CellChange } from '../../contracts/cells';
import type { ExpressId } from '../../contracts/ids';
import type { RawArg } from '../../contracts/edit';
import {
  buildClassReference,
  type Ctx,
  defsOf,
  dropOrphanProp,
  findClassification,
  findPset,
  type Holder,
  idAttrName,
  needed,
  newProp,
  newPset,
  newRelProps,
  propNamed,
  psetsOf,
  psetUsers,
  type Put,
  putFor,
  rawValues,
  REL_CLASS,
  REL_PROPS,
  sameValue,
  SHAPE,
  shapeCells,
  STRING_ATTRS,
  unitsAt,
} from './commands';
import { buildArgs } from './view';
import { optStrRaw, refListRaw, refRaw, strRaw } from './encode';
import { EditError, fileValue } from './errors';
import { refOf, refsOf, textOf } from './raw';

interface Work {
  h: Holder;
  puts: Put[];
}
const signOf = (puts: readonly Put[]): string => JSON.stringify(puts.map((p) => [p.shape, p.prop.toLowerCase(), p.nominal, p.from ?? '', p.units ?? '']).sort());
const push = <K, V>(m: Map<K, V[]>, k: K, v: V): void => void (m.get(k)?.push(v) ?? m.set(k, [v]));

export function writeCells(ctx: Ctx, changes: readonly CellChange[]): void {
  const v = ctx.v;
  const refuse = (e: EditError, id: ExpressId): void => void ctx.refused.push({ e, ids: [id] });
  /** 세트마다, 그것을 단 자리마다 고칠 것 */
  const sets = new Map<ExpressId, Map<ExpressId, Work>>();
  /** 세트가 없던 자리: 세트의 이름마다, 자리마다 */
  const fresh = new Map<string, { name: string; at: Map<ExpressId, Work> }>();
  const own = new Map<ExpressId, ReadonlySet<ExpressId>>();
  let done = 0;
  const titles = new Map<ExpressId, string>();
  /** 세트의 이름(소문자). 속성 세트가 아니면 빈 글 */
  const titled = (p: ExpressId): string => titles.get(p) ?? (titles.set(p, v.isA(p, 'IFCPROPERTYSET') ? (textOf(v.attr(p, 'Name')) ?? '').toLowerCase() : ''), titles.get(p)!);
  const same = (x: ExpressId, put: Put): boolean => shapeCells(put).every(([at, raw]) => sameValue(v.attr(x, at), raw)) && (!put.units || unitsAt(put.shape).every((a, i) => put.units![i] === (v.attrRaw(x, a) ?? '$')));
  const work = (m: Map<ExpressId, Work>, h: Holder, put: Put): void => {
    const w = m.get(h.id);
    if (w) w.puts.push(put);
    else m.set(h.id, { h, puts: [put] });
    done++;
  };
  /** 관계마다의 대상. 5,000개가 관계 하나를 함께 쓰면 요소마다 그 목록을 훑는 일이 수의 제곱이 된다 */
  const members = new Map<ExpressId, ReadonlySet<ExpressId>>();
  const has = (r: ExpressId, id: ExpressId): boolean => (members.get(r) ?? members.set(r, new Set(refsOf(v.attr(r, 'RelatedObjects')))).get(r)!).has(id);
  // 먼저 모두 읽고 나서 쓴다
  for (const ch of changes) {
    const { path } = ch;
    if (!('set' in path)) continue;
    if (!path.set.trim() || !path.prop.trim()) throw new EditError('prop.name', '속성 세트 이름과 속성 이름이 있어야 합니다');
    const shape: Put['shape'] = ch.of ?? 'one';
    const none = ch.value === null || (Array.isArray(ch.value) && ch.value.every((x) => x === null));
    let nominal: RawArg[] = shape === 'range' ? ['$', '$'] : ['$'];
    try {
      if (!none) nominal = rawValues(v, { type: ch.type ?? '', value: ch.value, ...(ch.of ? { of: ch.of } : {}) });
    } catch (e) {
      if (!(e instanceof EditError)) throw e;
      ctx.refused.push({ e, ids: [...ch.ids] });
      continue;
    }
    const base: Put = { shape, prop: path.prop, nominal, type: (ch.type ?? '').trim().toUpperCase(), from: ch.ref ? refRaw(ch.ref) : '$' };
    ch.ids.forEach((id, i) => {
      try {
        if (!v.has(id)) throw new EditError('target.missing', `#${id} 개체가 없습니다`, id);
        const h: Holder = { kind: v.isA(id, 'IFCTYPEOBJECT') ? 'type' : 'occ', id };
        let mine = own.get(id);
        if (!mine) own.set(id, (mine = new Set(h.kind === 'type' ? psetsOf(v, h) : orderOf(ctx, id, has))));
        const p = mine.has(ch.at[i]!) ? ch.at[i]! : findPset(v, h, path.set, path.prop);
        const x = p ? propNamed(v, p, path.prop) : 0;
        if (!x) {
          if (none) return;
          if (shape === 'enum' && base.from === '$') throw new EditError('prop.choice', '고를 값 목록이 없는 속성입니다', id);
          if (p) return work(sets.get(p) ?? sets.set(p, new Map()).get(p)!, h, base);
          const key = path.set.toLowerCase();
          return work((fresh.get(key) ?? fresh.set(key, { name: path.set, at: new Map() }).get(key)!).at, h, base);
        }
        const put = none ? emptied(ctx, x, base) : shape === 'enum' ? putFor(v, x, true, { type: base.type, value: ch.value, of: 'enum' }, { ...base, from: v.attrRaw(x, 'EnumerationReference') ?? '$' }) : putFor(v, x, true, { type: base.type, value: ch.value }, base);
        if (!same(x, put)) work(sets.get(p) ?? sets.set(p, new Map()).get(p)!, h, put);
        for (const q of mine) {
          const twin = q !== p && titled(q) === path.set.toLowerCase() ? propNamed(v, q, path.prop) : 0;
          if (!twin || !v.isA(twin, SHAPE[shape][0])) continue;
          const too: Put = { ...put, units: unitsAt(shape).map((a) => v.attrRaw(x, a) ?? '$') };
          if (!same(twin, too)) work(sets.get(q) ?? sets.set(q, new Map()).get(q)!, h, too);
        }
      } catch (e) {
        if (!(e instanceof EditError)) throw e;
        refuse(e, id);
      }
    });
  }
  /** 이름이 같은 세트가 둘인 요소들: 그 세트들의 차례 */
  const twins = new Map<ExpressId, ExpressId[][]>();
  for (const id of new Set([...sets.values()].flatMap((at) => [...at.values()].flatMap((w) => (w.h.kind === 'occ' ? [w.h.id] : []))))) {
    const by = new Map<string, ExpressId[]>();
    for (const p of own.get(id)!) if (titled(p)) push(by, titled(p), p);
    const more = [...by.values()].filter((l) => l.length > 1);
    if (more.length) twins.set(id, more);
  }
  const copies = new Map<ExpressId, Map<ExpressId, ExpressId>>();
  for (const [p, at] of sets) for (const [id, copy] of rewrite(ctx, p, at)) if (twins.has(id)) (copies.get(id) ?? copies.set(id, new Map()).get(id)!).set(p, copy);
  for (const [id, groups] of twins)
    for (const l of groups) {
      const want = l.map((p) => copies.get(id)?.get(p) ?? p);
      const now = orderOf(ctx, id).filter((p) => want.includes(p));
      const from = want.findIndex((p, i) => p !== now[i]);
      if (from < 0) continue;
      for (const p of want.slice(from)) {
        untie(ctx, p, new Set([id]));
        newRelProps(ctx, [id], p);
      }
    }
  for (const { name, at } of fresh.values()) {
    const same = new Map<string, Work[]>();
    // 요소들은 값이 같으면 새 세트 하나를 함께 쓰고, 형식에는 하나씩 단다
    for (const w of at.values()) push(same, w.h.kind === 'type' ? `#${w.h.id}` : signOf(w.puts), w);
    for (const list of same.values()) {
      const p = newPset(ctx, strRaw(name), '$', list[0]!.puts.map((put) => newProp(ctx, put)));
      const { h } = list[0]!;
      if (h.kind === 'occ') newRelProps(ctx, list.map((w) => w.h.id), p);
      else ctx.b.setAttr(h.id, 'HasPropertySets', refListRaw([...refsOf(v.attr(h.id, 'HasPropertySets')), p]));
    }
  }
  for (const ch of changes) if ('attr' in ch.path) done += writeAttr(ctx, ch, ch.path.attr, refuse);
  done += writeCodes(ctx, changes, refuse);
  if (!done && ctx.refused.length) throw ctx.refused[0]!.e;
}

/** 비울 때 적을 것. 값이 하나 이상 있어야 하는 속성(IFC2X3의 열거와 목록)은 비울 수 없다 */
function emptied({ v }: Ctx, x: ExpressId, base: Put): Put {
  const [cls, at] = SHAPE[base.shape];
  if (!v.isA(x, cls)) throw new EditError('prop.kind', `#${x} ${v.typeName(x)}는 값의 종류가 달라 고칠 수 없습니다`, x);
  if (base.shape === 'range' || (base.shape !== 'one' && !v.attrDef(x, at)?.optional)) throw new EditError('value.empty', '이 속성은 값이 하나 이상 있어야 합니다', x);
  return base;
}

/** 요소에 단 세트들을 관계의 번호 차례로: 읽는 쪽(model/psets.ts)이 앞의 것을 먼저 본다 */
function orderOf({ v }: Ctx, id: ExpressId, has = (r: ExpressId, id: ExpressId): boolean => refsOf(v.attr(r, 'RelatedObjects')).includes(id)): ExpressId[] {
  const rels = v.relationsOf(id, REL_PROPS).filter((r) => has(r, id));
  return [...rels].sort((a, b) => a - b).flatMap((r) => defsOf(v, r));
}

/** 요소들을 세트 p에서 뗀다. 뗀 것들을 준다 */
function untie(ctx: Ctx, p: ExpressId, ids: ReadonlySet<ExpressId>, rels: readonly ExpressId[] = psetUsers(ctx, p).rels): Set<ExpressId> {
  const { b, v } = ctx;
  const gone = new Set<ExpressId>();
  for (const r of rels) {
    const list = refsOf(v.attr(r, 'RelatedObjects'));
    const out = list.filter((id) => ids.has(id));
    if (!out.length) continue;
    // 세트 여럿을 한 관계로 단 것은, 떠나는 요소에 다른 세트들을 새 관계로 다시 단다
    const others = defsOf(v, r).filter((q) => q !== p);
    if (out.length < list.length) b.setAttr(r, 'RelatedObjects', refListRaw(list.filter((id) => !ids.has(id))));
    else b.remove(r);
    for (const q of others) newRelProps(ctx, out, q);
    for (const id of out) gone.add(id);
  }
  return gone;
}

/** 세트 p를 단 자리들(at)의 고친 것을 적는다. 사본으로 옮긴 자리마다 그 사본을 준다 */
function rewrite(ctx: Ctx, p: ExpressId, at: ReadonlyMap<ExpressId, Work>): Map<ExpressId, ExpressId> {
  const { b, v } = ctx;
  const users = psetUsers(ctx, p);
  const same = new Map<string, Work[]>();
  for (const w of at.values()) push(same, signOf(w.puts), w);
  const groups = [...same.values()].sort((x, y) => y.length - x.length);
  const whole = [...users.occ, ...users.types].every((id) => at.has(id));
  const stay = whole ? groups.shift()! : null;
  // 사본을 먼저 만든다: 제자리에서 고치기 전의 속성에서 베낀다
  const moved = new Map<ExpressId, ExpressId>();
  const copies = groups.map((list) => {
    const copy = copied(ctx, p, list[0]!.puts);
    for (const { h } of list) moved.set(h.id, copy);
    return { copy, list };
  });
  if (stay) {
    const props = refsOf(v.attr(p, 'HasProperties'));
    const before = props.join();
    const gone: ExpressId[] = [];
    for (const put of stay[0]!.puts) {
      const x = propNamed(v, p, put.prop);
      if (!x) props.push(newProp(ctx, put));
      else if (ctx.psetsWithProp(x).some((q) => q !== p)) (props[props.indexOf(x)] = withValue(ctx, x, put)), gone.push(x);
      else for (const [name, raw] of fieldsOf(put)) b.setAttr(x, name, raw);
    }
    if (props.join() !== before) b.setAttr(p, 'HasProperties', refListRaw(props));
    for (const x of gone) dropOrphanProp(ctx, x);
  }
  if (!moved.size) return moved;
  const tied = untie(ctx, p, new Set(moved.keys()), users.rels);
  for (const { copy, list } of copies) {
    const ids = list.map((w) => w.h.id).filter((id) => tied.has(id));
    if (ids.length) newRelProps(ctx, ids, copy);
  }
  for (const [id, copy] of moved)
    if (users.types.has(id)) b.setAttr(id, 'HasPropertySets', refListRaw(refsOf(v.attr(id, 'HasPropertySets')).map((q) => (q === p ? copy : q))));
  return moved;
}

/** 고칠 인자들: 값과, 단위까지 맞추는 것이면 단위 */
const fieldsOf = (put: Put): [string, RawArg][] => [...shapeCells(put), ...(put.units ? unitsAt(put.shape).map((at, i): [string, RawArg] => [at, put.units![i]!]) : [])];
/** 속성 x의 사본에 새 값을. 다른 인자는 그대로다 */
function withValue({ b, v }: Ctx, x: ExpressId, put: Put): ExpressId {
  const args = v.raw(x)!.slice();
  for (const [at, raw] of fieldsOf(put)) args[v.attrIndex(x, at)] = raw;
  return b.create(v.typeName(x), args);
}
/** 세트 p의 사본(속성까지)에 고친 것을 */
function copied(ctx: Ctx, p: ExpressId, puts: readonly Put[]): ExpressId {
  const { b, v } = ctx;
  const next = new Map(puts.map((put) => [propNamed(v, p, put.prop), put]));
  const props = refsOf(v.attr(p, 'HasProperties')).map((x) => ((put) => (put ? withValue(ctx, x, put) : b.create(v.typeName(x), v.raw(x)!.slice())))(next.get(x)));
  for (const put of puts) if (!propNamed(v, p, put.prop)) props.push(newProp(ctx, put));
  return newPset(ctx, v.attrRaw(p, 'Name') ?? '$', v.attrRaw(p, 'Description') ?? '$', props);
}

/** 요소의 글자 속성. 고친 수를 준다 */
function writeAttr({ b, v }: Ctx, { ids, value }: CellChange, attr: string, refuse: (e: EditError, id: ExpressId) => void): number {
  if (!STRING_ATTRS.has(attr)) throw new EditError('attr.unsupported', `고칠 수 없는 속성입니다: ${fileValue(attr)}`);
  const text = value === null ? null : String(value);
  let n = 0;
  for (const id of ids) {
    if (!v.has(id)) refuse(new EditError('target.missing', `#${id} 개체가 없습니다`, id), id);
    else {
      const def = v.attrDef(id, attr);
      if (!def) refuse(new EditError('attr.missing', `#${id} ${v.typeName(id)}에는 ${attr} 속성이 없습니다`, id), id);
      else if ((v.attr(id, attr) ?? null) === text) continue;
      else if (text === null && (!def.optional || needed(v, id, attr))) refuse(new EditError('attr.required', `#${id} ${attr}는 비울 수 없습니다`, id), id);
      else (b.setAttr(id, attr, optStrRaw(text)), n++);
    }
  }
  return n;
}

/** 분류의 코드: 앞의 참조에서 떼고, 체계에 그 코드의 참조가 있으면 거기에, 없으면 새로 만들어 단다. 관계마다 한 번만 고친다 */
function writeCodes(ctx: Ctx, changes: readonly CellChange[], refuse: (e: EditError, id: ExpressId) => void): number {
  const { b, v } = ctx;
  const list = changes.flatMap((ch) => ('system' in ch.path ? [{ ...ch, system: ch.path.system }] : []));
  if (!list.length) return 0;
  const key = idAttrName(ctx);
  /** 참조를 거슬러 체계까지(IFC4는 층층이 걸릴 수 있다) */
  const rootOf = (id: ExpressId): ExpressId => {
    let at = id;
    for (let n = 0; n < 16 && at && v.has(at) && !v.isA(at, 'IFCCLASSIFICATION'); n++) at = refOf(v.attr(at, 'ReferencedSource'));
    return at;
  };
  const known = new Map<string, ExpressId>();
  const of = (system: ExpressId, code: string): string => `${system} ${code}`;
  for (const r of [...v.idsOf('IFCCLASSIFICATIONREFERENCE')]) ((k) => known.has(k) || known.set(k, r))(of(rootOf(r), textOf(v.attr(r, key)) ?? ''));
  const [off, on] = [new Map<ExpressId, Set<ExpressId>>(), new Map<ExpressId, ExpressId[]>()];
  let n = 0;
  for (const { system, value, ids, at } of list) {
    const code = value === null ? null : String(value);
    let ref = 0;
    if (code !== null) {
      const root = findClassification(v, { name: system });
      ref = (root && known.get(of(root, code))) || 0;
      if (!ref) {
        ref = buildClassReference(ctx, { name: system }, { identification: code });
        known.set(of(rootOf(ref), code), ref);
      }
    }
    ids.forEach((id, i) => {
      if (!v.has(id)) return refuse(new EditError('target.missing', `#${id} 개체가 없습니다`, id), id);
      const was = at[i]!;
      if (was === ref) return;
      if (was) (off.get(was) ?? off.set(was, new Set()).get(was)!).add(id);
      if (ref) push(on, ref, id);
      n++;
    });
  }
  const relsOf = (x: ExpressId): ExpressId[] => v.relationsOf(x, REL_CLASS).filter((r) => refOf(v.attr(r, 'RelatingClassification')) === x);
  for (const [x, ids] of off)
    for (const r of relsOf(x)) {
      const had = refsOf(v.attr(r, 'RelatedObjects'));
      const left = had.filter((id) => !ids.has(id));
      if (left.length === had.length) continue;
      if (left.length) b.setAttr(r, 'RelatedObjects', refListRaw(left));
      else b.remove(r);
    }
  for (const [x, ids] of on) {
    const [r] = relsOf(x);
    if (r) b.setAttr(r, 'RelatedObjects', refListRaw([...new Set([...refsOf(v.attr(r, 'RelatedObjects')), ...ids])]));
    else b.create(REL_CLASS, buildArgs(b.schema, REL_CLASS, { GlobalId: strRaw(b.guid()), OwnerHistory: ctx.oh.forNew(b), RelatedObjects: refListRaw(ids), RelatingClassification: refRaw(x) }));
  }
  return n;
}
