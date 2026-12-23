import type { ExpressId } from './ids';

/** 형상에서 셈한 수량(53차). 셈은 src/worker/quantity.ts, 재는 규칙은 src/app/solidgauge.ts */

/** 셈하는 값: 부피 · 겉넓이 · 위에서 본 넓이 · 납작한 판의 넓은 면(한쪽) 넓이 · 길이 · 높이 */
export type ShapeKey = 'volume' | 'surface' | 'plan' | 'face' | 'length' | 'height';
/** 값과 함께 고르는 것: 파일 수량이 형상과 같은지(논리 값) · 다른 수량(글) · 부피를 비운 까닭(화면 글) */
export type ShapePath = ShapeKey | 'match' | 'differs' | 'reason';

/** 형상 경로의 이름(사전 열쇠). 파일의 수량과 섞이지 않게 모두 「형상」을 붙인다 */
export const SHAPE_NAMES: Readonly<Record<ShapePath, string>> = {
  volume: '형상 부피',
  surface: '형상 겉넓이',
  plan: '형상 위에서 본 넓이',
  face: '형상 넓은 면 넓이',
  length: '형상 길이',
  height: '형상 높이',
  match: '파일 수량이 형상과 같음',
  differs: '형상과 다른 파일 수량',
  reason: '형상 부피를 비운 까닭',
};

/** 값을 비운 까닭 가운데 화면이 갈라 보는 것(사전 열쇠) */
export const NO_SHAPE = '형상이 없음';
export const NO_MATERIAL = '재료가 없는 요소';

/** 형상 값 하나. value가 없으면 reason(사전 열쇠)이 까닭 */
export interface ShapeValue {
  key: ShapeKey;
  /** 모형 단위의 수와 그 단위 */
  value?: number;
  unit?: string;
  /** 같은 값의 SI 단위(m · m² · m³) 수 — 단위가 다른 두 모형을 견줄 때 */
  si?: number;
  reason?: string;
}
/** 파일에 적힌 같은 뜻의 수량 하나와 형상에서 셈한 값(모형 단위) */
export interface ShapeMatch {
  set: string;
  name: string;
  file: number;
  shape: number;
  unit: string;
  same: boolean;
}
/** 요소 하나의 답(질의 measure) */
export interface ShapeQuantity {
  id: ExpressId;
  values: ShapeValue[];
  matches: ShapeMatch[];
  /** 함께 물은 요소 가운데 이것을 부품으로 품은 것도 값을 낸 것들(합에서 두 번 세지 않게) */
  within?: ShapeKey[];
}
/** 아직 다 셈하지 못했다 — 같은 질의를 다시 보내면 이어서 셈한다(사이사이 다른 질의가 끼어든다) */
export interface Measuring {
  measured: number;
  of: number;
}
