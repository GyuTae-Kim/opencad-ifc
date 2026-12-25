/**
 * IFC 형상(src/ifc/geom) 공개 API. 워커 안에서 쓴다(DOM 없음, float64 계산, 장면은 미터 − shift).
 * - planProductJob: 제품 하나의 세계 행렬·Body 항목·개구부·색
 * - buildProducts: 작업들 → GeometryBatch(큰 버퍼의 부분 배열, 사상 항목 공유 그물)
 */
export { extrusionOf, planProductJob, productAnchor, productMatrix } from './product';
export { buildProducts, resendShared, resetGeometrySession, sharedMap } from './jobs';
export { worldMatrix } from './objectplacement';
export { gridLines } from './grids';
export { axis2Placement3D, axis2Placement2D, placementMatrix, transformOperator, toScene } from './placement';
export { chooseBody, productBody, contextWcs, modelContext, readUnits, type BodyChoice } from './context';
export { partNames, resolveItemColors, itemStyle, styleColor, materialColor, layerColor, classColor, DEFAULT_COLOR } from './styles';
export { curvePoints, curveLoop2D } from './curves';
export { profileOf, type Profile } from './profiles';
export { evalItem, type ItemMesh, mappedInfo } from './items';
export { Geo, newCaches, type GeomOptions } from './util';
export { TriMesh, isWatertight } from './mesh';
export { featureEdges, packNormalsInt8 } from './pack';
