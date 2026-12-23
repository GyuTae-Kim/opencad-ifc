/**
 * 모델 계층(src/ifc/model): EntityStore 위에서 공간 트리·타입·속성·재질·분류·층·진단·검색·색칠·일람표를 만든다.
 * DOM 없이 워커에서 돈다. 워커는 열 때 buildModelIndex 한 번, 질의마다 elementInfo·search·colorBy·schedule을 부른다.
 * 편집 뒤에는 invalidateModel(store)로 캐시를 버린다.
 */
import type { EntityStore, ExpressId, ModelId, ModelIndexData } from '../../contracts';
import { applicationName, diagnose } from './diagnostics';
import { layerList } from './layers';
import { spatialTree } from './spatial';
import { classList, typeList } from './types';
import { modelUnits } from './units';
import { idsOf, nameOf } from './util';

export interface BuildModelIndexOptions {
  model: ModelId;
  /** 프로젝트 이름이 비었을 때 쓸 이름(파일 이름) */
  name?: string;
  /** 제품의 세계 좌표 이동(m, shift 전). 층 바닥 높이(모형 z — 11차)와 원점 거리 진단에 쓴다. 워커가 배치를 풀어 준다 */
  placement?: (id: ExpressId) => readonly [number, number, number] | null;
}

export function buildModelIndex(store: EntityStore, opts: BuildModelIndexOptions): ModelIndexData {
  const units = modelUnits(store);
  const tree = spatialTree(store, opts);
  const project = idsOf(store, 'IfcProject')[0] ?? 0;
  const data: ModelIndexData = {
    model: opts.model,
    schema: store.schemaId,
    name: (project && nameOf(store, project)) || opts.name || '',
    lengthUnit: { name: units.length.symbol, toMetre: units.toMetre },
    // 면적 측정 글의 단위(8차): 속성 칸 Qto 넓이와 같은 읽기 — 모형이 AREAUNIT을 정하지 않았으면 SI 기본(m²)
    areaUnit: { name: units.area.symbol, toSquareMetre: units.area.toSI },
    // 원점에서 먼 모형의 shift는 배치를 아는 워커가 정한다
    shift: [0, 0, 0],
    tree: tree.tree,
    storeys: tree.storeys,
    types: typeList(store),
    classes: classList(store, tree.products),
    layers: layerList(store, tree.products),
    diagnostics: diagnose(store, opts),
  };
  const app = applicationName(store);
  if (app) data.application = app;
  return data;
}

export { invalidateModel } from './context';
export { applicationName, diagnose, type DiagnoseOptions, type Diagnostic } from './diagnostics';
export { colorBy, colorTargets, MAX_GROUPS, NO_VALUE_LABEL, OTHER_LABEL } from './colorby';
export { mapConversion, mapSet, sceneMap, toMap, trueNorth, type MapConversion } from './georef';
export { layerList } from './layers';
export { materialForm, type MaterialForm, type MaterialName, materialSet } from './materialform';
export { pathHeader, pathValue, setShapeValues, type PathValue } from './paths';
export {
  ATTRIBUTES_SET_NAME,
  attributeSet,
  classificationsOf,
  EDITABLE_ATTRS,
  effectiveSets,
  elementInfo,
  forgetSets,
  hasQuantities,
  materialOf,
  propEntry,
  type MaterialInfo,
  type PropEntry,
} from './psets';
export { COUNT_HEADER, schedule } from './schedule';
export { matchProp, search } from './search';
export { planSymbols } from './plansymbols';
export { groupLists, groupMembers, relationViews } from './relations';
export { ties } from './ties';
export {
  containerOf,
  descendants,
  isSpatial,
  isStorey,
  spatialTree,
  storeyOf,
  UNASSIGNED_CLS,
  UNASSIGNED_NAME,
  wholeOf,
  type SpatialOptions,
  type SpatialTree,
} from './spatial';
export { classList, typeList, typeObjectOf } from './types';
export {
  defaultUnit,
  measureUnitType,
  modelUnits,
  readUnit,
  readUnits,
  toModelUnit,
  unitForMeasure,
  type ModelUnits,
  type UnitInfo,
} from './units';
export { decodeValue, valueLabel, type Decoded } from './values';
export { formatNumber, withUnit } from './util';
