/**
 * 간섭 찾기(43차)가 묻는 요소의 갈래와 관계: 겹쳐 있는 것이 당연한 짝을 가르는 데 쓴다. 관계마다 한 번씩만 훑는다(짝을 모두 견주지 않는다).
 *
 * 관계의 속성 이름은 스키마 표(IFC2X3·IFC4·IFC4X3)에서 확인했다. 무엇을 당연하다고 볼지는 화면(app/clash.ts)의 결정이다.
 *
 * 구멍 요청(48차)은 buildingSMART의 글이 정한 표시만 본다:
 * - IFC2X3: 프록시의 ObjectType이 ProvisionForVoid (구현 합의 CV-2x3-157)
 * - IFC4: 프록시의 PredefinedType이 PROVISIONFORVOID. 형식(IfcBuildingElementProxyType)이 정했으면 형식의 것
 * - IFC4X3: 위의 것(폐기 예정)과, IfcVirtualElement의 PredefinedType이 PROVISIONFORVOID
 * 이름이나 다른 판의 ObjectType으로는 짐작하지 않는다
 */
import type { EntityStore, ExpressId, TieData } from '../../contracts';
import { TIE, TIED } from '../../contracts';
import { StepEnum } from '../../kernel/part21';
import { isSpatial, skipProduct } from './spatial';
import { typeObjectOf } from './types';
import { attr, idsOf, isA, ref, refs, textAttr } from './util';

/** 형상이 있어도 견줄 물건이 아닌 것 */
const SKIP = ['IfcSpatialElement', 'IfcSpatialStructureElement', 'IfcFeatureElementSubtraction', 'IfcSurfaceFeature', 'IfcVirtualElement', 'IfcAnnotation', 'IfcGrid', 'IfcPositioningElement'];
const CAST = ['IfcWall', 'IfcSlab', 'IfcBeam', 'IfcColumn', 'IfcFooting', 'IfcPile', 'IfcDeepFoundation', 'IfcStair', 'IfcStairFlight', 'IfcRamp', 'IfcRampFlight', 'IfcRoof', 'IfcBuildingElementPart'];
const GROUND = ['IfcGeotechnicalElement', 'IfcEarthworksElement', 'IfcEarthworksFill'];

const predefined = (store: EntityStore, id: ExpressId): string => {
  const v = attr(store, id, 'PredefinedType');
  return v instanceof StepEnum && v.value !== 'NOTDEFINED' ? v.value : '';
};
/** 구멍 요청인지 */
function asksHole(store: EntityStore, id: ExpressId): boolean {
  if (isA(store, id, 'IfcVirtualElement')) return predefined(store, id) === 'PROVISIONFORVOID';
  if (!isA(store, id, 'IfcBuildingElementProxy')) return false;
  if (store.schemaId === 'IFC2X3') return textAttr(store, id, 'ObjectType').trim().toUpperCase() === 'PROVISIONFORVOID';
  const type = typeObjectOf(store, id);
  return ((type && predefined(store, type)) || predefined(store, id)) === 'PROVISIONFORVOID';
}

function kindOf(store: EntityStore, id: ExpressId): number {
  const any = (names: readonly string[]): boolean => names.some((n) => isA(store, id, n));
  if (asksHole(store, id)) return TIE.ASK | (isA(store, id, 'IfcVirtualElement') ? TIE.SKIP : 0);
  if (skipProduct(store, id) || any(SKIP)) return TIE.SKIP;
  if (isA(store, id, 'IfcDistributionElement')) return TIE.MEP | (isA(store, id, 'IfcFlowSegment') ? TIE.RUN : any(['IfcFlowFitting', 'IfcFlowController']) ? TIE.JOINT : 0);
  if (isA(store, id, 'IfcReinforcingElement')) return TIE.REBAR;
  if (any(['IfcFastener', 'IfcMechanicalFastener'])) return TIE.BOLT;
  // 지형만 땅으로 본다(나무 같은 다른 지리 요소는 물건이다)
  const type = isA(store, id, 'IfcGeographicElement') ? attr(store, id, 'PredefinedType') : undefined;
  if (any(GROUND) || (type instanceof StepEnum && type.value === 'TERRAIN')) return TIE.GROUND;
  return any(CAST) ? TIE.CAST : isA(store, id, 'IfcCovering') ? TIE.COVER : 0;
}

export function ties(store: EntityStore, ids: Uint32Array): TieData {
  const pairs: number[] = [];
  const up: number[] = [];
  /** 관계마다 [한쪽, 다른 쪽]들. 한쪽은 하나, 다른 쪽은 여럿일 수 있다 */
  const each = (rel: string, one: string, many: string, run: (a: ExpressId, b: ExpressId, r: ExpressId) => void): void => {
    for (const r of idsOf(store, rel)) {
      const a = ref(attr(store, r, one));
      if (a) for (const b of refs(attr(store, r, many))) if (b !== a) run(a, b, r);
    }
  };
  /** 포트 → 그것이 달린 요소 */
  const owner = new Map<ExpressId, ExpressId>();
  for (const rel of ['IfcRelAggregates', 'IfcRelNests'])
    each(rel, 'RelatingObject', 'RelatedObjects', (whole, part) => {
      if (isA(store, part, 'IfcPort')) owner.set(part, whole);
      else if (isA(store, part, 'IfcProduct') && !isSpatial(store, whole)) up.push(part, whole);
    });
  each('IfcRelConnectsPortToElement', 'RelatedElement', 'RelatingPort', (element, port) => void owner.set(port, element));
  for (const r of idsOf(store, 'IfcRelConnectsPorts')) {
    const ends = ['RelatingPort', 'RelatedPort'].map((k) => owner.get(ref(attr(store, r, k))) ?? 0);
    // 두 포트 사이를 실제로 잇는 요소(이음쇠)
    const list = [...ends, ref(attr(store, r, 'RealizingElement'))].filter(Boolean);
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) if (list[i] !== list[j]) pairs.push(list[i]!, list[j]!, TIED.port);
  }
  each('IfcRelConnectsElements', 'RelatingElement', 'RelatedElement', (a, b, r) => {
    pairs.push(a, b, TIED.join);
    for (const c of refs(attr(store, r, 'RealizingElements'))) pairs.push(a, c, TIED.join, b, c, TIED.join);
  });
  const hosts = new Map<ExpressId, ExpressId>();
  each('IfcRelVoidsElement', 'RelatingBuildingElement', 'RelatedOpeningElement', (host, opening) => void hosts.set(opening, host));
  each('IfcRelFillsElement', 'RelatingOpeningElement', 'RelatedBuildingElement', (opening, filler) => {
    const host = hosts.get(opening);
    if (host) pairs.push(filler, host, TIED.fill);
  });
  each('IfcRelCoversBldgElements', 'RelatingBuildingElement', 'RelatedCoverings', (a, b) => void pairs.push(a, b, TIED.cover));
  each('IfcRelProjectsElement', 'RelatingElement', 'RelatedFeatureElement', (a, b) => void pairs.push(a, b, TIED.add));
  return { kind: Uint16Array.from(ids, (id) => kindOf(store, id)), up: Uint32Array.from(up), pairs: Uint32Array.from(pairs), holed: Uint32Array.from(new Set(hosts.values())) };
}
