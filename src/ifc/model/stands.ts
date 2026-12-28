/**
 * 설비와 기구 앞에 비워 둘 자리(121차)에 쓸, 요소마다의 형식과 종류와 틀의 축. 처음 쓸 때 나눠 받는다. 앞을 정하는 것은 src/app/spacegauge.ts다.
 *
 * - 틀은 배치(IfcLocalPlacement)이고, 본체가 되풀이한 형식(IfcMappedItem) 하나면 그 형식의 축까지다: 거울로 되풀이한 것은 축이 뒤집힌다. 배율은 뺀다
 * - 형식의 열쇠: 되풀이한 형상이면 그 형상(IfcRepresentationMap), 아니면 타입 객체다. 둘 다 없으면 없다
 * - 덮개(IfcCovering)는 덮은 것을 함께 준다: 이어진 관의 보온은 막는 것이 아니다
 * - 파일에 적힌 빈 자리(122차에 읽음 — buildingSMART IFC4.3의 「IfcShapeRepresentation」): 표현 이름이 Clearance인 것은 요소의 비워 둘 입체이고, 다른 요소의 Body와 겹치면 안 되지만 다른 요소의 Clearance와는 겹쳐도 된다.
 *   형식에도 적을 수 있는지는 그 쪽에 없다: 형식에만 적히고 요소에는 없는 것은 만들지 않고 그렇다고 준다. 비워 둘 자리만 적은 가상 요소(IfcVirtualElement의 CLEARANCE)는 Clearance가 없으면 Body가 그 입체다
 */
import type { ClearShape, EntityStore, ExpressId, StandAxes, StandFact } from '../../contracts';
import { type BodyChoice, buildProducts, type GeomOptions, Geo, mappedInfo, newCaches, planProductJob, productBody, productMatrix, resetGeometrySession } from '../geom';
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
    const clear = clearBody(store, id) ? 'own' : type && refs(attr(store, type, 'RepresentationMaps')).some((m) => isClear(store, ref(attr(store, m, 'MappedRepresentation')))) ? 'type' : undefined;
    return { id, words: [...new Set(words.map((s) => s.trim()).filter(Boolean))], ...(covers ? { hosts: covers } : {}), ...(isA(store, id, 'IfcDistributionElement') ? { mep: true as const } : {}), ...(clear ? { clear } : {}) };
  });
}
const isClear = (store: EntityStore, rep: ExpressId): boolean => !!rep && textAttr(store, rep, 'RepresentationIdentifier').trim().toLowerCase() === 'clearance';
/** 비워 둘 입체의 표현 */
function clearBody(store: EntityStore, id: ExpressId): BodyChoice | null {
  const shape = ref(attr(store, id, 'Representation'));
  const reps = shape ? refs(attr(store, shape, 'Representations')).filter((r) => isClear(store, r)) : [];
  const [rep] = reps;
  if (rep) return { rep, items: reps.flatMap((r) => refs(attr(store, r, 'Items'))), identifier: 'Clearance', context: ref(attr(store, rep, 'ContextOfItems')) };
  return isA(store, id, 'IfcVirtualElement') && kindOf(store, id, 'PredefinedType') === 'CLEARANCE' ? productBody(store, id) : null;
}
/** 비워 둘 입체들. 요소마다 형상 기록을 비운다: 화면에 보낸 그물의 기록과 섞이지 않는다(worker/quantity.ts build와 같다) */
export function clearShapes(store: EntityStore, geom: GeomOptions, ids: ArrayLike<ExpressId>): ClearShape[] {
  return Array.from(ids, (id): ClearShape => {
    const body = store.has(id) ? clearBody(store, id) : null;
    if (!body) return { id, parts: [] };
    resetGeometrySession(store);
    try {
      const job = planProductJob(store, id, geom, body);
      const batch = job && buildProducts(store, [job], geom);
      // 일부만 만든 입체로는 비었다고 할 수 없다
      if (!batch || batch.products[0]!.status !== 'ok') return { id, parts: [] };
      const meshes = new Map(batch.meshes.map((m) => [m.key, m]));
      return { id, parts: batch.products[0]!.pieces.flatMap(({ mesh, matrix: M }) => {
        const m = meshes.get(mesh);
        if (!m) return [];
        const n = m.indices.length;
        if (!n) return [];
        const spot = (i: number): number[] => ((p) => (M ? [0, 1, 2].map((k) => M[k]! * p[0]! + M[k + 4]! * p[1]! + M[k + 8]! * p[2]! + M[k + 12]!) : p))([0, 1, 2].map((k) => m.positions[m.indices[i]! * 3 + k]! + (m.origin?.[k] ?? 0)));
        const origin = spot(0) as [number, number, number];
        const positions = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) spot(i).forEach((v, k) => (positions[i * 3 + k] = v - origin[k]!));
        return [{ origin, positions, closed: !!m.closed }];
      }) };
    } catch {
      return { id, parts: [] };
    } finally {
      resetGeometrySession(store);
    }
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
