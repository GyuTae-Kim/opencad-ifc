/**
 * 겹친 파일을 합치며 이름과 내용이 모두 같은 재질·분류·도면층을 하나로 하기(65차 — merge.ts). 사용자가 켤 때만 하고, 무엇을 「내용이 같다」고 볼지를 여기서 정한다.
 *
 * 직접 읽은 것은 EXPRESS 세 판(그것들을 가리킬 수 있는 자리와 역속성의 개수)이다. 무엇이 같은 재질인지는 명세에 없으므로 규칙은 모두 스스로 정했다(README 「65차」의 표):
 * - 앞 파일의 것과만 견준다. 한 파일 안에 이미 같은 것이 둘이면 그 둘은 그대로다(처음 연 파일을 고치지 않는 것과 같은 규칙). 앞 파일에 같은 것이 있으면 둘 다 그것이 된다
 * - 이름은 글자까지 같아야 한다. 빈칸이나 대소문자만 달라도 따로 둔다: 하나로 하면 요소의 재질 이름이 바뀐다. 이름이 없는 것은 같은 것인지 알 수 없어 견주지 않는다
 *   (이름 칸이 선택인 켜 세트와, 이름이 없는 재질 목록은 내용만으로 견준다)
 * - 내용은 그것이 가진 칸 모두와, 그것을 설명하느라 바깥에서 가리키는 것(TAILS: 속성·색·분류·승인)까지다. 적지 않은 칸($)과 빈 글은 같다
 * - 수는 단위를 SI로 맞춰 유효 숫자 열 자리까지 견준다. 정수는 그대로 견준다
 * - 아래에서 위로 견준다: 켜 세트는 켜의 재질이, 분류 항목은 상위 항목과 체계가 먼저 같아야 한다. 그래서 내용의 글에는 재질이나 상위 항목이 아니라 그것의 열쇠(MergeSame.key)만 든다
 * - 켜·단면·구성은 저마다 세트 하나에만 든다(역속성 ToMaterialLayerSet이 하나). 세트가 같을 때 세트째로 하나로 하고, 켜만 따로 합치지 않는다
 * - 색의 표현이 든 형상 문맥은 종류와 이름만 본다(정밀도·진북은 색이 아니다)
 */
import type { ExpressId, MergeField, MergeKin, MergeNote, MergeSame } from '../../contracts';
import { DERIVED, StepBinary, StepEnum, StepRef, StepTyped, type StepValue } from '../../kernel/part21';
import { measureUnitType, modelUnits, readUnit, type UnitInfo } from '../model/units';
import { attr, ref, refs } from '../model/util';
import type { IfcStore } from '../parse/store';

export const keyOf = (name: string): string => name.normalize('NFC').trim().toLowerCase();

/** 이름들을 셋까지 */
export const few = (names: Iterable<string>): string => {
  const list = [...new Set(names)].filter(Boolean);
  return list.slice(0, 3).join(', ') + (list.length > 3 ? ' …' : '');
};

/** 유효 숫자 열 자리. 열두 자리에서 한 번 더 다듬어, 0.12345678905처럼 열한째가 5인 수가 단위를 바꾼 셈의 끝자리에 따라 갈리지 않게 한다 */
const ten = (v: number): string => String(Number(Number(v.toPrecision(12)).toPrecision(10)));

/** 내용의 글을 지을 때 다르게 다룰 것 */
interface Aside {
  /** 가리키는 것을 이 글로 갈음한다 */
  stand?: (id: ExpressId) => string | undefined;
  /** 그 개체에 덧붙일 내용 */
  more?: (id: ExpressId) => string;
  /** 내용이 아닌 인자 */
  skip?: (id: ExpressId, arg: number) => boolean;
}
/** 개체의 내용을 번호와 GlobalId를 빼고 적은 글. 값은 SI로 바꿔, 단위가 다른 파일의 같은 값이 같은 글이 되게 한다 */
export function contentOf(store: IfcStore, { stand, more, skip }: Aside = {}): { of: (id: ExpressId) => string; args: (id: ExpressId) => (i: number) => string } {
  const units = modelUnits(store).byType;
  const memo = new Map<ExpressId, string>();
  const reader = (id: ExpressId): ((i: number) => string) => {
    const e = store.get(id)!;
    const defs = store.schema.table.attrs[store.type(id)] ?? [];
    const unit = (name: string): boolean => ref(attr(store, id, name)) > 0;
    // 값마다 다른 단위를 적는 것은 수를 그대로 견준다
    const asIs = defs.some((d) => /.Unit$|^UnitComponent$/.test(d.name) && unit(d.name)) || !!ref(attr(store, ref(attr(store, id, 'EnumerationReference')), 'Unit'));
    const said = unit('Unit') ? readUnit(store, ref(attr(store, id, 'Unit'))) : undefined;
    const number = (v: number, measure: string): string => {
      const kind = measureUnitType(measure);
      const u: UnitInfo | undefined = asIs ? undefined : (said ?? (kind ? units.get(kind) : undefined));
      return u ? `${u.type}:${ten(v * u.toSI + (u.offset ?? 0))}` : Number.isInteger(v) ? String(v) : ten(v);
    };
    const text = (v: StepValue | undefined, measure = '', free = false): string => {
      if (Array.isArray(v)) {
        const list = v.map((x) => text(x, measure));
        return `(${(free ? list.sort() : list).join()})`;
      }
      if (typeof v === 'number') return number(v, measure);
      if (typeof v === 'string') return v || !stand ? JSON.stringify(v) : '$';
      if (v instanceof StepTyped) return `${v.type}(${text(v.value, v.type)})`;
      if (v instanceof StepEnum) return `.${v.value}.`;
      if (v instanceof StepBinary) return `"${v.hex}"`;
      if (v instanceof StepRef) return stand?.(v.id) ?? (store.isA(v.id, 'IFCOBJECTDEFINITION') ? `<${store.guid(v.id) ?? ''}>` : of(v.id));
      return v === DERIVED ? '*' : '$';
    };
    const root = store.isA(id, 'IFCROOT');
    return (i) => {
      const def = defs[i];
      if ((root && i < 2) || (def?.name === 'Unit' && (said || !unit('Unit'))) || skip?.(id, i)) return '';
      let type = def?.type;
      const free = type?.k === 'set';
      while (type && 'of' in type) type = type.of;
      return text(e.args[i], type?.k === 'defined' ? type.name : '', free);
    };
  };
  const of = (id: ExpressId): string => {
    const hit = memo.get(id);
    if (hit !== undefined) return hit;
    memo.set(id, '~');
    const e = store.get(id);
    if (!e) return '?';
    const read = reader(id);
    const out = `${e.type}{${e.args.map((_, i) => read(i)).join(';')}}${more?.(id) ?? ''}`;
    memo.set(id, out);
    return out;
  };
  return { of, args: reader };
}

// ───────────────────────── 무엇을 견주는지 ─────────────────────────

interface Kind {
  kin: MergeKin;
  /** 이름으로 볼 칸들(앞의 것이 비면 다음 것) */
  name: readonly string[];
  /** 이름이 없으면 견주지 않는다 */
  must: boolean;
  /** 칸 → 다르다고 말할 이름 */
  of: Readonly<Record<string, MergeField>>;
  /** 켜·단면·구성·표기의 조각이 든 칸과, 그것들의 칸 */
  parts?: string;
  cols?: Readonly<Record<string, MergeField>>;
}
const SAID = { Name: 'said', Description: 'said', Category: 'said', Priority: 'said' } as const;
const KINDS: Readonly<Record<string, Kind>> = {
  IFCMATERIAL: { kin: 'material', name: ['Name'], must: true, of: { Name: 'name', Description: 'text', Category: 'category' } },
  IFCMATERIALLAYERSET: { kin: 'build', name: ['LayerSetName'], must: false, of: { LayerSetName: 'name', Description: 'text' }, parts: 'MaterialLayers', cols: { ...SAID, Material: 'stuff', LayerThickness: 'thick', IsVentilated: 'vent' } },
  IFCMATERIALPROFILESET: { kin: 'build', name: ['Name'], must: false, of: { Name: 'name', Description: 'text', CompositeProfile: 'profile' }, parts: 'MaterialProfiles', cols: { ...SAID, Material: 'stuff', Profile: 'profile' } },
  IFCMATERIALCONSTITUENTSET: { kin: 'build', name: ['Name'], must: false, of: { Name: 'name', Description: 'text' }, parts: 'MaterialConstituents', cols: { ...SAID, Material: 'stuff', Fraction: 'share' } },
  IFCMATERIALLIST: { kin: 'build', name: [], must: false, of: { Materials: 'stuff' } },
  IFCCLASSIFICATION: { kin: 'class', name: ['Name'], must: true, of: { Name: 'name', Source: 'source', Edition: 'edition', EditionDate: 'edition', Description: 'text' } },
  IFCCLASSIFICATIONREFERENCE: { kin: 'class', name: ['Identification', 'ItemReference', 'Name'], must: true, of: { Identification: 'code', ItemReference: 'code', Name: 'title', ReferencedSource: 'parent', Description: 'text' } },
  IFCCLASSIFICATIONNOTATION: { kin: 'class', name: [], must: true, of: {}, parts: 'NotationFacets', cols: { NotationValue: 'code' } },
  IFCPRESENTATIONLAYERASSIGNMENT: { kin: 'sheet', name: ['Name'], must: true, of: { Name: 'name', Description: 'text', Identifier: 'ident', LayerOn: 'shown', LayerFrozen: 'shown', LayerBlocked: 'shown', LayerStyles: 'style' } },
};
const KINS: readonly MergeKin[] = ['material', 'build', 'class', 'sheet'];
/** 세트에 드는 조각들의 클래스 */
const PIECES = ['IFCMATERIALLAYER', 'IFCMATERIALPROFILE', 'IFCMATERIALCONSTITUENT', 'IFCCLASSIFICATIONNOTATIONFACET'];
/** 가리키는 것을 설명하는 관계: [클래스, 가리키는 칸, 다르다고 말할 이름]. 이름이 없으면 내용이 아니고, 가리키던 것이 빠질 때 목록에서 빼기만 한다 */
const TAILS: readonly (readonly [string, string, MergeField | ''])[] = [
  ['IFCMATERIALPROPERTIES', 'Material', 'props'],
  ['IFCPROFILEPROPERTIES', 'ProfileDefinition', 'props'],
  ['IFCMATERIALDEFINITIONREPRESENTATION', 'RepresentedMaterial', 'look'],
  ['IFCMATERIALCLASSIFICATIONRELATIONSHIP', 'ClassifiedMaterial', 'class'],
  ['IFCEXTERNALREFERENCERELATIONSHIP', 'RelatedResourceObjects', 'class'],
  ['IFCMATERIALRELATIONSHIP', 'RelatingMaterial', 'links'],
  ['IFCRESOURCEAPPROVALRELATIONSHIP', 'RelatedResourceObjects', 'links'],
  ['IFCRESOURCECONSTRAINTRELATIONSHIP', 'RelatedResourceObjects', 'links'],
  ['IFCAPPROVALPROPERTYRELATIONSHIP', 'ApprovedProperties', 'links'],
  ['IFCPROPERTYCONSTRAINTRELATIONSHIP', 'RelatedProperties', 'links'],
  ['IFCPROPERTYDEPENDENCYRELATIONSHIP', 'DependingProperty', 'links'],
  ['IFCPRESENTATIONLAYERASSIGNMENT', 'AssignedItems', ''],
];

/** 하나로 할 수 있는 것과 그 조각들의 번호(누가 가리키는지 모아 둘 것) */
export const sameIds = (store: IfcStore): ExpressId[] => [...Object.keys(KINDS), ...PIECES].flatMap((cls) => [...store.idsOf(cls, true)]);

/** 설명하는 관계 하나 */
interface Tail {
  rel: ExpressId;
  arg: number;
  field: MergeField | '';
}
export type Tails = ReadonlyMap<ExpressId, readonly Tail[]>;
function tailsOf(store: IfcStore): Tails {
  const out = new Map<ExpressId, Tail[]>();
  for (const [cls, name, field] of TAILS)
    for (const rel of store.idsOf(cls, true)) {
      const v = attr(store, rel, name);
      const arg = store.schema.attrIndex(store.type(rel), name);
      // 도면층에는 요소의 형상이 다 든다. 재질의 색에 닿는 것만 본다
      for (const id of Array.isArray(v) ? refs(v) : [ref(v)]) if (store.has(id) && (field || /^IFCSTYLED/.test(store.typeName(id)))) (out.get(id) ?? out.set(id, []).get(id)!).push({ rel, arg, field });
    }
  return out;
}

/** 이 파일의 재질·분류·도면층 하나 */
interface Found extends MergeSame {
  /** 이름이 없어 견주지 않는다 */
  blank: boolean;
}
const wordsOf = ({ kind, facets, parts }: MergeSame): string => JSON.stringify([kind, facets, parts]);

/** 이 파일의 것들(파일에 적힌 차례대로)과, 내용이 같은 것 가운데 맨 앞의 것(known에 있으면 그것) */
function describe(store: IfcStore, file: string, known: Map<string, MergeSame>, live: (id: ExpressId) => boolean, context: (id: ExpressId) => string | undefined): { all: Found[]; first: Map<ExpressId, MergeSame>; tails: Tails } {
  const tails = tailsOf(store);
  const first = new Map<ExpressId, MergeSame>();
  const found = new Map<ExpressId, Found>();
  const busy = new Set<ExpressId>();
  const { of, args } = contentOf(store, {
    stand: (id) => {
      const kind = kinds.get(id);
      if (!kind) return context(id);
      // 서로를 가리키면 어느 것도 다른 파일의 것과 같다고 하지 않는다
      return `<${busy.has(id) ? `${file}#${id}~` : see(id, kind).key}>`;
    },
    more: (id) => {
      const list = tails.get(id)?.filter((t) => t.field && live(t.rel));
      return list?.length ? `[${list.map((t) => of(t.rel)).sort().join()}]` : '';
    },
    skip: (id, i) => skips.has(`${store.type(id)}.${i}`),
  });
  const skips = new Set(TAILS.flatMap(([cls, name]) => store.schema.subtypes(store.schema.code(cls)).map((code) => `${code}.${store.schema.attrIndex(code, name)}`)));
  const kinds = new Map<ExpressId, string>();
  for (const cls of Object.keys(KINDS)) for (const id of store.idsOf(cls, true)) if (live(id)) kinds.set(id, cls);

  /** 개체의 칸들과 거기 달린 설명을 다름을 말할 이름마다 모은다 */
  const facetsOf = (id: ExpressId, names: Readonly<Record<string, MergeField>>, parts = ''): [MergeField, string][] => {
    const out = new Map<MergeField, string[]>();
    const add = (field: MergeField, text: string): void => void (out.get(field) ?? out.set(field, []).get(field)!).push(text);
    add('type', store.typeName(id));
    const arg = args(id);
    (store.schema.table.attrs[store.type(id)] ?? []).forEach(({ name }, i) => {
      if (name !== parts && !skips.has(`${store.type(id)}.${i}`)) add(names[name] ?? 'else', arg(i));
    });
    const said = new Map<MergeField, string[]>();
    for (const t of tails.get(id) ?? []) if (t.field && live(t.rel)) (said.get(t.field) ?? said.set(t.field, []).get(t.field)!).push(of(t.rel));
    for (const [field, list] of said) add(field, list.sort().join());
    return [...out].map(([field, list]): [MergeField, string] => [field, list.join(';')]).sort(([a], [b]) => (a < b ? -1 : 1));
  };
  /** 그것을 견줘 두고, 내용이 같은 맨 앞의 것을 준다 */
  function see(id: ExpressId, cls: string): MergeSame {
    const hit = first.get(id);
    if (hit) return hit;
    busy.add(id);
    const { name: names, must, of: fields, parts, cols } = KINDS[cls]!;
    // 표기(IFC2X3)의 이름은 조각의 글들이다
    const said = names.length || !must ? names.map((n) => attr(store, id, n)) : refs(attr(store, id, parts!)).map((p) => attr(store, p, 'NotationValue'));
    const name = said.find((v): v is string => typeof v === 'string' && !!v.trim()) ?? '';
    let list = parts && refs(attr(store, id, parts)).map((p) => (store.has(p) ? facetsOf(p, cols!) : [['else', '?']] as [MergeField, string][]));
    if (list && !/LAYERSET|PROFILESET/.test(cls)) list = list.map((p) => [JSON.stringify(p), p] as const).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, p]) => p);
    const me: Found = { kind: cls, key: `${file}#${id}`, id, name, facets: facetsOf(id, fields, parts), ...(list ? { parts: list } : {}), blank: must && !name };
    busy.delete(id);
    found.set(id, me);
    let to: MergeSame = me;
    if (!me.blank) {
      const words = wordsOf(me);
      to = known.get(words) ?? me;
      if (to === me) known.set(words, me);
    }
    first.set(id, to);
    return to;
  }
  const at = (id: ExpressId): number => {
    const q = store.file.slot(id);
    return q < 0 ? store.file.count + id : q;
  };
  for (const [id, cls] of [...kinds].sort(([a], [b]) => at(a) - at(b))) see(id, cls);
  return { all: [...kinds.keys()].map((id) => found.get(id)!), first, tails };
}

/** 처음 연 파일의 것들. 내용이 같은 것은 맨 앞의 것만 */
export function samesOf(store: IfcStore, context: (id: ExpressId) => string | undefined): MergeSame[] {
  const known = new Map<string, MergeSame>();
  describe(store, '', known, () => true, context);
  return [...known.values()].map(({ kind, key, id, name, facets, parts }) => ({ kind, key, id, name, facets, ...(parts ? { parts } : {}) }));
}

/** 이름이 같은 둘에서 다른 칸들 */
function unlike(a: MergeSame, b: MergeSame): Set<MergeField> {
  const out = new Set<MergeField>();
  const row = (x: readonly [MergeField, string][], y: readonly [MergeField, string][]): void => {
    const other = new Map(y);
    for (const [field, text] of x) if ((other.get(field) ?? '') !== text) out.add(field);
    for (const [field, text] of y) if (text && !x.some(([f]) => f === field)) out.add(field);
  };
  row(a.facets, b.facets);
  const [p, q] = [a.parts ?? [], b.parts ?? []];
  if (p.length !== q.length) out.add('count');
  else {
    const flat = (list: readonly (readonly [MergeField, string][])[]): string[] => list.map((x) => JSON.stringify(x));
    const [x, y] = [flat(p), flat(q)];
    if (x.join() !== y.join() && x.sort().join() === y.sort().join()) out.add('order');
    else p.forEach((part, i) => row(part, q[i]!));
  }
  return out;
}

/** 하나로 할 것 */
export interface Same {
  /** 이 파일의 것 → 앞에 담은 것 */
  pairs: Map<ExpressId, MergeSame>;
  /** 앞에 담은 것에 더할 것(이 파일에서 온 것) */
  fresh: MergeSame[];
  tails: Tails;
  notes: () => MergeNote[];
}
/**
 * 더할 파일의 것들을 앞에 담은 것과 견준다. links는 그것과 그 조각을 가리키는 [개체, 인자]들, live는 합친 파일에 남는지. notes는 다 뺀 뒤에 부른다
 */
export function joinSames(store: IfcStore, file: string, base: readonly MergeSame[], links: ReadonlyMap<ExpressId, readonly (readonly [ExpressId, number])[]>, live: (id: ExpressId) => boolean, context: (id: ExpressId) => string | undefined): Same {
  const known = new Map(base.map((s) => [wordsOf(s), s]));
  const before = new Set(base);
  const { all, first, tails } = describe(store, file, known, live, context);
  const pairs = new Map<ExpressId, MergeSame>();
  const describes = new Set([...tails.values()].flatMap((list) => list.map((t) => t.rel)));
  /** 세트와 함께 빠질 조각을 세트가 아닌 것이 가리키거나, 분류 체계에 항목의 나무(IFC2X3 IfcClassificationItem)가 달렸다 */
  const stuck = ({ id, kind }: MergeSame): boolean => {
    const { parts } = KINDS[kind]!;
    if (kind === 'IFCCLASSIFICATION') return links.get(id)!.some(([from]) => store.isA(from, 'IFCCLASSIFICATIONITEM') && live(from));
    return !!parts && refs(attr(store, id, parts)).some((p) => links.get(p)?.some(([from]) => live(from) && !store.isA(from, kind) && !describes.has(from)));
  };
  const held = new Set<ExpressId>();
  for (const s of all) {
    const to = first.get(s.id)!;
    if (!before.has(to)) continue;
    if (stuck(s)) held.add(s.id);
    else pairs.set(s.id, to);
  }
  const notes = (): MergeNote[] => {
    const out: MergeNote[] = [];
    const per = KINS.map((kin) => all.filter((s) => pairs.has(s.id) && KINDS[s.kind]!.kin === kin).length);
    out.push({ code: 'one', n: pairs.size, per });
    const named = new Map<string, MergeSame[]>();
    const by = (s: MergeSame): string => `${s.kind}|${keyOf(s.name)}`;
    for (const s of base) if (s.name) (named.get(by(s)) ?? named.set(by(s), []).get(by(s))!).push(s);
    const left = all.filter((s) => !pairs.has(s.id) && !held.has(s.id) && live(s.id));
    for (const kin of KINS) {
      const list = left.flatMap((s): [string, MergeField[]][] => {
        // 이름이 같은 것이 아주 많으면 앞의 것들에서 가장 가까운 것을 찾는다(말하는 데만 쓴다)
        const near = s.name && KINDS[s.kind]!.kin === kin ? named.get(by(s))?.slice(0, 50) : undefined;
        if (!near) return [];
        return [[s.name, [...near.map((b) => unlike(s, b)).reduce((a, b) => (b.size < a.size ? b : a))]]];
      });
      const kinds = [...new Map(list.map((x) => [JSON.stringify(x), x])).values()];
      if (list.length) out.push({ code: 'oneApart', n: list.length, of: kinds.length, kin, unlike: kinds.slice(0, 5) });
    }
    const blank = left.filter((s) => s.blank).length;
    if (blank) out.push({ code: 'oneBlank', n: blank });
    const kept = all.filter((s) => held.has(s.id));
    if (kept.length) out.push({ code: 'oneHeld', n: kept.length, detail: few(kept.map((s) => s.name || `#${s.id}`)) });
    return out;
  };
  const fresh = [...known.values()].filter((s) => !before.has(s)).map(({ kind, key, id, name, facets, parts }) => ({ kind, key, id, name, facets, ...(parts ? { parts } : {}) }));
  return { pairs, fresh, tails, notes };
}
