/**
 * 문서를 열 때 받는 3D 뷰어 조각(core.ts loadViewerCore의 import() 하나로만 받는다 — 첫 화면 JS 밖).
 * 코어 입구(Viewer3d — 그리기·고르기·측정·단면. 표준 뷰 「위」만 덧씌운 sectiontool.ts의 PlanViewer)와 뷰 큐브 면 글 표, 각도·면적 측정 도구(measure.ts — 7차), 단면과 섹션 박스(sectiontool.ts·sectionbox.ts — 9·10·55차), 격자 축선(gridlayer.ts)과 속성 칸의 관계(relationsview.ts — 37차), 알림의 자리(toastroom.ts — 41차)를 묶는다.
 * 여기에 더한 모듈은 앱 입구에서 값으로 가져오지 않는다(형만).
 */
export { CUBE_FACES } from 'opencad-viewer3d/viewcube';
export { GridLayer } from './gridlayer';
export { MeasureTool } from './measure';
export { relationsView } from './relationsview';
export { shapeView } from './shapeview';
export { PlanViewer, SectionTool } from './sectiontool';
export { toastRoom } from './toastroom';
/** 116차에 app.ts에서 옮김 — 첫 화면에 두지 않는다 */
export const CONTEXT_LOST = '그래픽 문맥을 잃었습니다. 브라우저가 되찾으면 다시 그립니다.';
