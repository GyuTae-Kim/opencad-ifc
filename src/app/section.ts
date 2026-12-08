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

/** 상자 크기에 맞춘 여유(가장 긴 변의 2%, 최소 5 cm) */
export function boxMargin(b: Box6): number {
  return Math.max(0.05, 0.02 * Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]));
}

/** 층 평면 보기에서 자르는 높이(층 바닥 + 1.2 m, 일반 평면도 절단 높이) */
export const PLAN_CUT_HEIGHT = 1.2;

/**
 * 층 평면의 장면 z. 층 높이(elevation)는 모형 좌표 미터라고 본다(contracts 주석의 장면 = 모형(m) − shift) —
 * 다르게 오면 여기만 고친다
 */
export function planCutZ(storey: ModelIndexData['storeys'][number], shift: ModelIndexData['shift']): number {
  return storey.elevation - shift[2] + PLAN_CUT_HEIGHT;
}

/** 층 평면 평면(위를 잘라 낸다) */
export function planPlane(z: number): PlaneSpec {
  return { id: 'plan', normal: [0, 0, 1], offset: z };
}
