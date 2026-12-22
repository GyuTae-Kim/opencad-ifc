import type { ExpressId } from './ids';

/** 두 판의 모델 견주기(39차): 모델 워커가 요소마다 내는 견줄 자료. 셈은 src/ifc/compare.ts, 견주기는 화면 쪽 src/app/compare.ts */

/** 견줄 값 하나: 세트 갈래, 세트 이름(기본 속성은 빈 글), 속성 이름, 보일 글, 수뿐인 값이면 적힌 수들과 단위, SI로 바꾼 수들 */
export type DigestValue = [kind: 'attributes' | 'pset' | 'qto' | 'material' | 'classification', set: string, name: string, text: string, nums?: number[], unit?: string, si?: number[]];

export interface ElementDigest {
  cls: string;
  name: string;
  /** 형식 이름(형식이 없으면 빈 글) */
  type: string;
  /** 담은 층의 GlobalId와 이름 */
  storey: [guid: string, name: string] | null;
  /** 값들(DigestValue[])의 JSON 글 — 두 판의 글이 같으면 풀지 않고 같다고 본다 */
  values: string;
  /** 배치(모형 좌표): x·y·z축 단위 벡터와 원점(m) 12수. 배치가 없으면 null */
  at: number[] | null;
  /** 형상 정의의 지문(같으면 같은 형상). 형상이 없으면 빈 글, 셈하지 못했으면(지나치게 깊은 정의) 물음표 */
  shape: string;
}

/** 만든 형상 하나: points의 [from, to), 원점, 상자([x0, y0, z0, x1, y1, z1] − origin), 넓이(m²), 부피(m³ — 닫힌 입체가 아니면 0), 겉면의 넓이 중심(− origin)과 삼각형 변의 길이 합(m — 41차) */
export interface ShapeSample {
  from: number;
  to: number;
  origin: [number, number, number];
  box: number[];
  area: number;
  volume: number;
  mid: [number, number, number];
  rim: number;
}

/** 존·시스템·그룹 하나가 바로 담은 것(안에 든 그룹은 그 그룹 하나로 — 41차) */
export interface GroupMembers {
  id: ExpressId;
  members: Uint32Array;
}

/** 만든 형상들: points는 요소마다의 꼭짓점을 이은 것(모형 좌표 m − origin). 형상을 끝까지 만들지 못한 요소는 null */
export interface ShapeSamples {
  points: Float32Array;
  shapes: (ShapeSample | null)[];
}
