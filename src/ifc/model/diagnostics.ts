/**
 * 모델 진단: 화면이 열자마자 보여 줄 모형 상태 점검. code는 화면 사전 열쇠로 쓰는 고정 낱말이고 detail은 자료(번역하지 않는다).
 *
 * | code | 뜻 |
 * |---|---|
 * | schema | 스키마(IFC2X3·IFC4·IFC4X3) |
 * | application | 작성 프로그램(IfcApplication → 머리 FILE_NAME originating_system) |
 * | lengthUnit | 길이 단위 기호 |
 * | noUnits | IfcUnitAssignment가 없다(SI로 봄) |
 * | truncated | 파일이 끝까지 오지 않았다 |
 * | noProject | IfcProject가 없다 |
 * | multipleProjects | IfcProject가 둘 이상 |
 * | proxyRatio | IfcBuildingElementProxy 비율(10% 넘으면 warn) |
 * | uncontained | 공간 구조에 담기지 않은 요소(「미배정」) |
 * | noQuantities | IfcElementQuantity가 하나도 없는 요소 |
 * | farFromOrigin | 원점에서 10 km 넘게 떨어진 제품(placement 콜백이 있을 때만) |
 * | mapScale | IfcMapConversion의 배율이 모형·지도 길이 단위의 비와 다르거나, 두 단위가 다른데 없다 |
 * | duplicateGuid | 같은 GlobalId를 쓰는 개체 |
 */
import type { EntityStore, ExpressId, ModelIndexData } from '../../contracts';
import { mapConversion } from './georef';
import { hasQuantities } from './psets';
import { spatialTree } from './spatial';
import { modelUnits } from './units';
import { attr, idsOf, isA, numOf, ref, str } from './util';

export type Diagnostic = ModelIndexData['diagnostics'][number];

export interface DiagnoseOptions {
  /** 제품의 세계 좌표 이동(m). 워커가 배치(IfcLocalPlacement)를 풀어 준다 */
  placement?: (id: ExpressId) => readonly [number, number, number] | null;
  /** 원점 거리 경계(m). 기본 10 km */
  farLimit?: number;
}

/** 작성 프로그램 이름: 프로젝트 OwnerHistory의 IfcApplication → 첫 IfcApplication → 머리 originating_system */
export function applicationName(store: EntityStore): string {
  const fromApp = (app: ExpressId) => {
    if (!app) return '';
    const full = str(attr(store, app, 'ApplicationFullName'));
    const ver = str(attr(store, app, 'Version'));
    return full ? (ver && !full.includes(ver) ? `${full} ${ver}` : full) : '';
  };
  for (const p of idsOf(store, 'IfcProject')) {
    const oh = ref(attr(store, p, 'OwnerHistory'));
    const name = oh ? fromApp(ref(attr(store, oh, 'OwningApplication'))) : '';
    if (name) return name;
  }
  for (const app of idsOf(store, 'IfcApplication')) {
    const name = fromApp(app);
    if (name) return name;
  }
  return store.header.originatingSystem || store.header.preprocessorVersion || '';
}

/** 공간·형상이 아닌 「요소」: IfcElement 하위형 중 개구부(뺄셈 형상)를 뺀 것 */
function elementIds(store: EntityStore): ExpressId[] {
  const out: ExpressId[] = [];
  for (const id of idsOf(store, 'IfcElement')) if (!isA(store, id, 'IfcFeatureElementSubtraction')) out.push(id);
  return out;
}

export function diagnose(store: EntityStore, opts: DiagnoseOptions = {}): Diagnostic[] {
  const out: Diagnostic[] = [];
  const units = modelUnits(store);
  out.push({ code: 'schema', level: 'info', detail: store.schemaId });
  const app = applicationName(store);
  if (app) out.push({ code: 'application', level: 'info', detail: app });
  out.push({ code: 'lengthUnit', level: 'info', detail: units.length.symbol });
  if (!units.assigned) out.push({ code: 'noUnits', level: 'warn' });
  if (store.truncated) out.push({ code: 'truncated', level: 'error' });

  const projects = idsOf(store, 'IfcProject');
  if (!projects.length) out.push({ code: 'noProject', level: 'error' });
  else if (projects.length > 1) out.push({ code: 'multipleProjects', level: 'warn', count: projects.length });

  const elements = elementIds(store);
  if (elements.length) {
    const proxies = idsOf(store, 'IfcBuildingElementProxy').length;
    const ratio = proxies / elements.length;
    out.push({ code: 'proxyRatio', level: ratio > 0.1 ? 'warn' : 'info', count: proxies, detail: `${Math.round(ratio * 1000) / 10}%` });
  }

  const tree = spatialTree(store, opts);
  if (tree.unassignedIds.length) out.push({ code: 'uncontained', level: 'warn', count: tree.unassignedIds.length });

  let noQto = 0;
  for (const id of elements) if (!hasQuantities(store, id)) noQto++;
  if (noQto) out.push({ code: 'noQuantities', level: noQto === elements.length ? 'warn' : 'info', count: noQto });

  if (opts.placement) {
    const limit = opts.farLimit ?? 10_000;
    let far = 0;
    for (const id of idsOf(store, 'IfcProduct')) {
      const rep = attr(store, id, 'Representation');
      if (rep === null || rep === undefined) continue;
      const p = opts.placement(id);
      if (p && Math.hypot(p[0], p[1], p[2]) > limit) far++;
    }
    if (far) out.push({ code: 'farFromOrigin', level: 'warn', count: far, detail: `${limit / 1000} km` });
  }

  const map = mapConversion(store);
  if (map?.odd) {
    const given = numOf(attr(store, map.id, 'Scale'));
    out.push({ code: 'mapScale', level: 'warn', detail: `${units.length.symbol} → ${map.unit.symbol}, Scale = ${Number.isFinite(given) ? given : '$'}` });
  }

  const seen = new Map<string, number>();
  for (const id of idsOf(store, 'IfcRoot')) {
    const g = store.guid(id);
    if (g) seen.set(g, (seen.get(g) ?? 0) + 1);
  }
  const dup: string[] = [];
  let dupCount = 0;
  for (const [g, n] of seen) {
    if (n > 1) {
      dupCount += n;
      if (dup.length < 5) dup.push(g);
    }
  }
  if (dupCount) out.push({ code: 'duplicateGuid', level: 'error', count: dupCount, detail: dup.join(', ') });
  return out;
}
