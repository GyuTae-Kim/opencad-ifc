/**
 * 표현 층(CAD 레이어): IfcPresentationLayerAssignment.AssignedItems(IfcRepresentation 또는 IfcRepresentationItem)를
 * 제품으로 되짚는다. 제품 → IfcProductDefinitionShape → IfcShapeRepresentation → 항목, 그리고 사상 항목(IfcMappedItem)이
 * 가리키는 타입 표현(IfcRepresentationMap.MappedRepresentation)까지 한 겹 따라간다 — 층을 타입 표현에 거는 작성 프로그램이 많다.
 */
import type { EntityStore, ExpressId, ModelIndexData } from '../../contracts';
import { attr, idsOf, isA, naturalCompare, ref, refs, str } from './util';

export function layerList(store: EntityStore, products?: Iterable<ExpressId>): ModelIndexData['layers'] {
  const assignments = idsOf(store, 'IfcPresentationLayerAssignment');
  if (!assignments.length) return [];
  // 층에 걸린 것들만 기억해 두고 제품을 한 번 훑는다
  const layerOfItem = new Map<ExpressId, string[]>();
  const order: string[] = [];
  const members = new Map<string, Set<ExpressId>>();
  for (const a of assignments) {
    const name = str(attr(store, a, 'Name')) || str(attr(store, a, 'Identifier')) || `#${a}`;
    if (!members.has(name)) {
      members.set(name, new Set());
      order.push(name);
    }
    for (const it of refs(attr(store, a, 'AssignedItems'))) {
      let l = layerOfItem.get(it);
      if (!l) layerOfItem.set(it, (l = []));
      if (!l.includes(name)) l.push(name);
    }
  }
  const hit = (product: ExpressId, item: ExpressId) => {
    const l = layerOfItem.get(item);
    if (l) for (const n of l) members.get(n)!.add(product);
  };
  const visitRep = (product: ExpressId, rep: ExpressId, depth: number) => {
    hit(product, rep);
    for (const item of refs(attr(store, rep, 'Items'))) {
      hit(product, item);
      if (depth < 2 && isA(store, item, 'IfcMappedItem')) {
        const map = ref(attr(store, item, 'MappingSource'));
        const mapped = map ? ref(attr(store, map, 'MappedRepresentation')) : 0;
        if (mapped) visitRep(product, mapped, depth + 1);
      }
    }
  };
  for (const p of products ?? idsOf(store, 'IfcProduct')) {
    const shape = ref(attr(store, p, 'Representation'));
    if (!shape) continue;
    hit(p, shape);
    for (const rep of refs(attr(store, shape, 'Representations'))) visitRep(p, rep, 0);
  }
  return order
    .map((name) => ({ name, elements: Uint32Array.from(members.get(name)!).sort() }))
    .sort((a, b) => naturalCompare(a.name, b.name));
}
