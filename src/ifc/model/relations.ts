/**
 * 요소에 적힌 관계(37차 — 속성 칸의 「관계」): 모음의 위아래, 끼움, 구멍과 채운 문·창, 여러 층 참조, 존·시스템·그룹, 문서.
 *
 * 근거: buildingSMART IFC4 ADD2 TC1 「IfcZone」(실·부분 실·다른 존을 IfcRelAssignsToGroup으로 묶고, 한 실이 여러 존에 들 수 있으며 존은 층층이 나뉘지 않을 수 있다).
 * 결정(2026-12-23 — 원칙: 트리·속성 칸에 이미 보이는 것은 되풀이하지 않음): 공간 구조끼리의 모음(건물 → 층 → 실)은 트리와 「위치」 줄이 보이므로 넣지 않는다.
 */
import type { EntityStore, ExpressId, GroupMembers, RelationItem, RelationView } from '../../contracts';
import { cacheOf } from './context';
import { isSpatial, skipProduct } from './spatial';
import { typeObjectOf } from './types';
import { attr, attrAny, classOf, idsOf, isA, nameOf, ref, refs, str } from './util';

/** 화면에서 고를 수 있는 것: 트리에 드는 제품 */
const pickable = (store: EntityStore, id: ExpressId): boolean => isA(store, id, 'IfcProduct') && !skipProduct(store, id);

/** 없는 개체를 가리키면 이름·클래스가 빈 항목(화면이 그렇게 알린다) */
function item(store: EntityStore, id: ExpressId): RelationItem {
  if (!store.has(id)) return { id, name: '', cls: '' };
  return { id, name: nameOf(store, id), cls: classOf(store, id), ...(pickable(store, id) ? { go: true } : {}) };
}

/** 그 개체를 from으로 적은 관계(rel)의 맞은편 개체들. 한 관계의 to는 하나일 수도 목록일 수도 있다 */
function across(store: EntityStore, id: ExpressId, rel: string, from: string, to: string): ExpressId[] {
  const out = new Set<ExpressId>();
  for (const r of store.relationsOf(id, rel)) if (refs(attr(store, r, from)).includes(id)) for (const x of refs(attr(store, r, to))) if (x !== id) out.add(x);
  return [...out];
}

const groupsOf = (store: EntityStore, id: ExpressId): ExpressId[] => across(store, id, 'IfcRelAssignsToGroup', 'RelatedObjects', 'RelatingGroup');
const inGroup = (store: EntityStore, id: ExpressId): ExpressId[] => across(store, id, 'IfcRelAssignsToGroup', 'RelatingGroup', 'RelatedObjects');
const openingsOf = (store: EntityStore, id: ExpressId): ExpressId[] => across(store, id, 'IfcRelVoidsElement', 'RelatingBuildingElement', 'RelatedOpeningElement');
const fillersOf = (store: EntityStore, id: ExpressId): ExpressId[] => across(store, id, 'IfcRelFillsElement', 'RelatingOpeningElement', 'RelatedBuildingElement');

/** 존·시스템·그룹에 든 요소들(안에 든 그룹의 것까지). 포트처럼 트리에 없는 것은 뺀다 */
export function groupMembers(store: EntityStore, group: ExpressId): ExpressId[] {
  const cache = (cacheOf(store).groups ??= new Map());
  let out = cache.get(group);
  if (out) return out;
  const found = new Set<ExpressId>();
  const seen = new Set([group]);
  // 서로를 담은 그룹이 있어도 한 번씩만 본다(보는 동안 늘어난 것까지 돈다)
  for (const g of seen)
    for (const x of inGroup(store, g)) {
      if (isA(store, x, 'IfcGroup')) seen.add(x);
      else if (pickable(store, x)) found.add(x);
    }
  cache.set(group, (out = [...found]));
  return out;
}

/** 모형의 존·시스템·그룹마다 바로 담은 것(41차 — 두 판 견주기) */
export function groupLists(store: EntityStore): GroupMembers[] {
  return Array.from(idsOf(store, 'IfcGroup'), (id) => ({ id, members: Uint32Array.from(inGroup(store, id).filter((x) => store.has(x))) }));
}

/** 요소가 든 그룹들: 바로 든 것 다음에 그것을 담은 그룹 */
function groups(store: EntityStore, id: ExpressId): { kind: 'zone' | 'system' | 'group'; item: RelationItem }[] {
  const direct = groupsOf(store, id);
  const all = new Set(direct);
  for (const g of all) for (const up of groupsOf(store, g)) if (up !== id) all.add(up);
  return [...all].map((g) => {
    const it: RelationItem = { ...item(store, g), members: groupMembers(store, g).length };
    if (!direct.includes(g)) it.outer = true;
    // IFC4부터 존은 시스템의 하위형이라 존을 먼저 본다
    return { kind: isA(store, g, 'IfcZone') ? 'zone' : isA(store, g, 'IfcSystem') ? 'system' : 'group', item: it };
  });
}

/** 문서(IfcDocumentReference·IfcDocumentInformation): 이름이 없으면 문서 정보의 이름, 번호, 자리 차례로 */
function documentItem(store: EntityStore, id: ExpressId): RelationItem {
  if (!store.has(id)) return item(store, id);
  const text = (x: ExpressId, names: string[]): string => str(attrAny(store, x, names)).trim();
  // IFC2X3은 문서 정보가 참조를 가리킨다(DocumentReferences), IFC4부터 참조가 정보를 가리킨다
  const info = isA(store, id, 'IfcDocumentInformation') ? 0 : ref(attr(store, id, 'ReferencedDocument')) || [...idsOf(store, 'IfcDocumentInformation')].find((d) => refs(attr(store, d, 'DocumentReferences')).includes(id)) || 0;
  const of = (names: string[]): string[] => [id, info].filter(Boolean).map((x) => text(x, names));
  const said = [...new Set([...of(['Name']), ...of(['Identification', 'ItemReference', 'DocumentId']), ...of(['Location'])].filter(Boolean))];
  return { id, name: said[0] ?? '', cls: classOf(store, id), ...(said.length > 1 ? { detail: said.slice(1).join(' · ') } : {}) };
}

/** 요소 하나의 관계(없으면 빈 목록). 갈래 차례는 화면 차례 */
export function relationViews(store: EntityStore, id: ExpressId): RelationView[] {
  const out: RelationView[] = [];
  const add = (kind: RelationView['kind'], items: RelationItem[]): void => {
    if (items.length) out.push({ kind, items });
  };
  const list = (ids: readonly ExpressId[]): RelationItem[] => ids.map((x) => item(store, x));
  // 공간 구조끼리의 모음은 트리에 있다
  const other = (ids: ExpressId[]): ExpressId[] => (isSpatial(store, id) ? ids.filter((x) => !isSpatial(store, x)) : ids);
  add('whole', list(other(across(store, id, 'IfcRelAggregates', 'RelatedObjects', 'RelatingObject'))));
  add('parts', list(other(across(store, id, 'IfcRelAggregates', 'RelatingObject', 'RelatedObjects'))));
  add('nestIn', list(across(store, id, 'IfcRelNests', 'RelatedObjects', 'RelatingObject')));
  add('nested', list(across(store, id, 'IfcRelNests', 'RelatingObject', 'RelatedObjects')));
  // 문·창은 채운 구멍을 지나 벽까지, 벽은 구멍을 지나 문·창까지 잇는다
  const filled = across(store, id, 'IfcRelFillsElement', 'RelatedBuildingElement', 'RelatingOpeningElement');
  const own = openingsOf(store, id);
  const cut = [...new Set([id, ...filled].flatMap((o) => across(store, o, 'IfcRelVoidsElement', 'RelatedOpeningElement', 'RelatingBuildingElement')))];
  add('host', list(cut));
  add('openings', list([...new Set([...filled, ...own])]));
  add('fillers', list([...new Set([id, ...own].flatMap((o) => fillersOf(store, o)))]));
  add('spans', list(across(store, id, 'IfcRelReferencedInSpatialStructure', 'RelatedElements', 'RelatingStructure')));
  add('spanned', list(across(store, id, 'IfcRelReferencedInSpatialStructure', 'RelatingStructure', 'RelatedElements')));
  const within = groups(store, id);
  for (const kind of ['zone', 'system', 'group'] as const) add(kind, within.filter((g) => g.kind === kind).map((g) => g.item));
  const documents = (x: ExpressId): ExpressId[] => across(store, x, 'IfcRelAssociatesDocument', 'RelatedObjects', 'RelatingDocument');
  const mine = documents(id);
  const type = typeObjectOf(store, id);
  const typed = type ? documents(type).filter((d) => !mine.includes(d)) : [];
  add('document', [...mine.map((d) => documentItem(store, d)), ...typed.map((d): RelationItem => ({ ...documentItem(store, d), typed: true }))]);
  return out;
}
