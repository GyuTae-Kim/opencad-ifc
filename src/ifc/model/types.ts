/**
 * 타입: IfcRelDefinesByType(IFC2X3·IFC4 모두 RelatingType)으로 요소 ↔ 타입 객체(IfcWallType·IFC2X3 IfcDoorStyle 등)를 잇고,
 * 타입별 인스턴스와 클래스별 개수를 낸다.
 */
import type { EntityStore, ExpressId, ModelIndexData } from '../../contracts';
import { cacheOf } from './context';
import { attr, className, idsOf, nameOf, naturalCompare, ref, refs } from './util';

export interface TypeIndex {
  /** 요소 → 타입 객체 */
  typeOf: Map<ExpressId, ExpressId>;
  /** 타입 객체 → 인스턴스(관계 순서) */
  instances: Map<ExpressId, ExpressId[]>;
}

export function typeIndex(store: EntityStore): TypeIndex {
  const c = cacheOf(store);
  return (c.types ??= buildTypeIndex(store));
}

function buildTypeIndex(store: EntityStore): TypeIndex {
  const typeOf = new Map<ExpressId, ExpressId>();
  const instances = new Map<ExpressId, ExpressId[]>();
  for (const rel of idsOf(store, 'IfcRelDefinesByType')) {
    const t = ref(attr(store, rel, 'RelatingType'));
    if (!t) continue;
    let l = instances.get(t);
    if (!l) instances.set(t, (l = []));
    for (const o of refs(attr(store, rel, 'RelatedObjects'))) {
      // 한 요소에 타입이 둘이면(규정 위반) 처음 것
      if (typeOf.has(o)) continue;
      typeOf.set(o, t);
      l.push(o);
    }
  }
  return { typeOf, instances };
}

/** 요소의 타입 객체(없으면 0) */
export function typeObjectOf(store: EntityStore, id: ExpressId): ExpressId {
  return typeIndex(store).typeOf.get(id) ?? 0;
}

/** 타입 목록: 제품 타입(IfcTypeProduct 하위형) 전부 + 관계로 쓰인 타입. 클래스·이름 순 */
export function typeList(store: EntityStore): ModelIndexData['types'] {
  const idx = typeIndex(store);
  const seen = new Set<ExpressId>();
  const rows: ModelIndexData['types'] = [];
  const add = (id: ExpressId) => {
    if (seen.has(id) || !store.has(id)) return;
    seen.add(id);
    const inst = idx.instances.get(id) ?? [];
    rows.push({ id, cls: store.type(id), name: nameOf(store, id), instances: Uint32Array.from(inst).sort() });
  };
  for (const id of idsOf(store, 'IfcTypeProduct')) add(id);
  for (const id of idx.instances.keys()) add(id);
  rows.sort((a, b) => naturalCompare(className(store, a.cls), className(store, b.cls)) || naturalCompare(a.name, b.name) || a.id - b.id);
  return rows;
}

/** 클래스별 제품 수(정확한 클래스 기준, 하위형은 따로 센다). 이름 순 */
export function classList(store: EntityStore, products: Iterable<ExpressId>): ModelIndexData['classes'] {
  const counts = new Map<number, number>();
  for (const id of products) {
    const t = store.type(id);
    if (t >= 0) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  const rows = [...counts].map(([cls, count]) => ({ cls, name: className(store, cls), count }));
  rows.sort((a, b) => naturalCompare(a.name, b.name));
  return rows;
}
