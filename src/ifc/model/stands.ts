/**
 * 설비와 기구 앞에 비워 둘 자리(121차)에 쓸, 요소마다의 형식과 종류와 틀의 축. 처음 쓸 때 나눠 받는다. 앞을 정하는 것은 src/app/spacegauge.ts다.
 *
 * - 틀은 배치(IfcLocalPlacement)이고, 본체가 되풀이한 형식(IfcMappedItem) 하나면 그 형식의 축까지다: 거울로 되풀이한 것은 축이 뒤집힌다. 배율은 뺀다
 * - 형식의 열쇠: 되풀이한 형상이면 그 형상(IfcRepresentationMap), 아니면 타입 객체다. 둘 다 없으면 없다
 * - 덮개(IfcCovering)는 덮은 것을 함께 준다: 이어진 관의 보온은 막는 것이 아니다
 */
import type { EntityStore, ExpressId, StandAxes, StandFact } from '../../contracts';
import { type GeomOptions, Geo, mappedInfo, newCaches, productBody, productMatrix } from '../geom';
import { type M4, mul } from '../../kernel/math';
import { kindOf } from './plansymbols';
import { typeObjectOf } from './types';
import { attr, idsOf, isA, nameOf, ref, refs, textAttr } from './util';

export function standFacts(store: EntityStore): StandFact[] {
  const hosts = new Map<ExpressId, ExpressId[]>();
  for (const r of idsOf(store, 'IfcRelCoversBldgElements')) {
    const host = ref(attr(store, r, 'RelatingBuildingElement'));
    if (host) for (const c of refs(attr(store, r, 'RelatedCoverings'))) hosts.get(c)?.push(host) ?? hosts.set(c, [host]);
  }
  return [...idsOf(store, 'IfcElement')].filter((id) => !isA(store, id, 'IfcFeatureElement')).map((id): StandFact => {
    const type = typeObjectOf(store, id);
    const pre = kindOf(store, id, 'PredefinedType');
    const words = [nameOf(store, type), textAttr(store, id, 'ObjectType'), type ? textAttr(store, type, 'ElementType') : '', /^(NOT|USER)DEFINED$/.test(pre) ? '' : pre];
    const covers = hosts.get(id);
    return { id, words: [...new Set(words.map((s) => s.trim()).filter(Boolean))], ...(covers ? { hosts: covers } : {}) };
  });
}

/** 요소마다의 틀의 세 축(장면의 방향, 단위 벡터)과 형식의 열쇠. 배치를 풀지 못하면 null */
export function standAxes(store: EntityStore, geom: GeomOptions, ids: ArrayLike<ExpressId>): (StandAxes | null)[] {
  const g = new Geo(store, geom, newCaches());
  return Array.from(ids, (id) => {
    if (!store.has(id) || !ref(attr(store, id, 'ObjectPlacement'))) return null;
    try {
      let m: M4 = productMatrix(store, id);
      const items = productBody(store, id)?.items ?? [];
      const one = items.length === 1 && store.typeName(items[0]!) === 'IFCMAPPEDITEM' ? mappedInfo(g, items[0]!) : null;
      if (one) m = mul(m, one.m);
      const axes = [0, 4, 8].map((c) => ((l) => [0, 1, 2].map((k) => m[c + k]! / l) as [number, number, number])(Math.hypot(m[c]!, m[c + 1]!, m[c + 2]!)));
      if (!axes.flat().every(Number.isFinite)) return null;
      const kind = one?.map || typeObjectOf(store, id);
      return { axes: axes as StandAxes['axes'], ...(kind ? { kind } : {}) };
    } catch {
      return null;
    }
  });
}
