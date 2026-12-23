/**
 * 단면 계산(순수): 섹션 박스 여섯 평면, 층 평면 보기 높이.
 * 뷰어 평면 규칙(opencad-viewer3d SectionPlane): normal·p > offset 쪽을 잘라 낸다.
 */
import type { ModelIndexData } from '../contracts';

export type Box6 = [number, number, number, number, number, number];

export interface PlaneSpec {
  normal: [number, number, number];
  offset: number;
  id: string;
}

/** 상자 [min, max]를 margin만큼 넓힌 여섯 평면(바깥을 잘라 낸다) */
export function boxPlanes(b: Box6, margin = 0): PlaneSpec[] {
  const [x0, y0, z0, x1, y1, z1] = b;
  return [
    { id: 'box+x', normal: [1, 0, 0], offset: x1 + margin },
    { id: 'box-x', normal: [-1, 0, 0], offset: -(x0 - margin) },
    { id: 'box+y', normal: [0, 1, 0], offset: y1 + margin },
    { id: 'box-y', normal: [0, -1, 0], offset: -(y0 - margin) },
    { id: 'box+z', normal: [0, 0, 1], offset: z1 + margin },
    { id: 'box-z', normal: [0, 0, -1], offset: -(z0 - margin) },
  ];
}

/** 섹션 박스 평면 id(boxPlanes 차례 +x −x +y −y +z −z — 코어 평면 번호와 같다) */
export const BOX_IDS: readonly string[] = boxPlanes([0, 0, 0, 0, 0, 0]).map((p) => p.id);

/** 코어 단면 목록이 섹션 박스(boxPlanes 차례의 여섯 평면)인지 */
export function isBoxSections(all: readonly { id?: string }[]): boolean {
  return all.length === BOX_IDS.length && all.every((s, i) => s.id === BOX_IDS[i]);
}

/** 층 평면 보기 평면 id(planPlane) */
export const PLAN_ID = 'plan';

/** 비스듬한 단면의 평면 id(55차 — sectiontool.ts): 돌린 X·Y, 고른 면에 나란한 것, 이슈 시점의 기운 평면 */
const TILTED = { cutx: 'x', cuty: 'y', face: 'face', view: 'view' } as const;

export type SectionKind = 'x' | 'y' | 'z' | 'box' | 'plan' | 'face' | 'view';

/**
 * 지금 켜진 단면의 종류(10차 — 단면 메뉴 체크): 축 단면 'x'·'y'·'z', 섹션 박스 'box', 층 평면 보기 'plan', 고른 면에 나란한 단면 'face'와 시점의 기운 평면 'view'(55차), 없으면 null.
 * 코어는 setSections로 둔 평면도 법선이 ±축이면 축 단면으로 알려(SectionState.axis — 상자의 첫 평면 +x는 'x', 층 평면은 'z')
 * 축만 보면 섹션 박스에 「단면 X」, 층 평면에 「단면 Z」가 체크되었다(9차까지). 앱이 단 평면 id(상자 box±·층 평면 plan)로 가르고,
 * id 없는 평면 하나(setSectionAxis — 메뉴의 축 단면)만 축 단면으로 본다. 돌린 X·Y(55차)는 앱이 단 id로 안다
 */
export function sectionKind(all: readonly { id?: string; axis?: 'x' | 'y' | 'z' | null }[]): SectionKind | null {
  if (isBoxSections(all)) return 'box';
  if (all.length !== 1) return null;
  const s = all[0]!;
  if (s.id === PLAN_ID) return 'plan';
  return s.id === undefined ? (s.axis ?? null) : (TILTED[s.id as keyof typeof TILTED] ?? null);
}

/** 상자 크기에 맞춘 여유(가장 긴 변의 2%, 최소 5 cm) */
export function boxMargin(b: Box6): number {
  return Math.max(0.05, 0.02 * Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]));
}

/** 층 평면 보기에서 자르는 높이(층 바닥 + 1.2 m, 일반 평면도 절단 높이) */
export const PLAN_CUT_HEIGHT = 1.2;

/**
 * 층 평면의 장면 z. 층 높이(elevation)는 층 바닥의 모형 z(m — contracts 주석의 장면 = 모형(m) − shift). 11차부터 모델(src/ifc/model/spatial.ts)이
 * 층·건물 배치와 Elevation 속성을 견주어 형상과 같은 좌표로 정한다(10차까지는 Elevation 속성 그대로라 건물을 올린 파일에서 어긋났다).
 * 높이를 모르면(NaN) NaN — 앱은 자르지 않고 알린다
 */
export function planCutZ(storey: ModelIndexData['storeys'][number], shift: ModelIndexData['shift']): number {
  return storey.elevation - shift[2] + PLAN_CUT_HEIGHT;
}

/** 층 평면 평면(위를 잘라 낸다) */
export function planPlane(z: number): PlaneSpec {
  return { id: PLAN_ID, normal: [0, 0, 1], offset: z };
}
