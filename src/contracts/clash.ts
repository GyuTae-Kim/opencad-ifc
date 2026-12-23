/** 간섭 찾기(43차): 모델 워커가 주는 요소의 갈래와 서로의 관계 */

/** 요소의 갈래(비트) */
export const TIE = {
  /** 견주지 않는 것: 공간·개구부·가상 요소·주석·격자·포트·구조 해석 항목·표면 표시 */
  SKIP: 1,
  /** 설비(IfcDistributionElement) */
  MEP: 2,
  /** 철근·긴장재(IfcReinforcingElement) */
  REBAR: 4,
  /** 볼트·용접 같은 파스너(IfcFastener·IfcMechanicalFastener) */
  BOLT: 8,
  /** 땅(지형·지반·성토) */
  GROUND: 16,
  /** 콘크리트일 수 있는 부재(벽·슬래브·보·기둥·기초·말뚝·계단·경사로·지붕과 그 부품) */
  CAST: 32,
  /** 설비 가운데 관·덕트·전선관(IfcFlowSegment)과, 그 사이에 끼우는 이음쇠·밸브·댐퍼(IfcFlowFitting·IfcFlowController) — 떨어진 거리를 볼 때(45차) */
  RUN: 64,
  JOINT: 128,
  /** 구멍 요청(48차): 부재에 아직 내지 않은 구멍 자리로 적은 상자. 가상 요소로 적은 것이면 SKIP도 함께 선다 */
  ASK: 256,
  /** 마감·보온재(IfcCovering) — 구멍 요청과 겹친 것을 가를 때 */
  COVER: 512,
} as const;

/** 관계가 적힌 짝의 까닭 */
export const TIED = { fill: 1, port: 2, join: 3, cover: 4, add: 5 } as const;

export interface TieData {
  /** 물은 요소마다의 갈래(TIE 비트의 합) */
  kind: Uint16Array;
  /** 조립품에 든 것과 그것을 담은 요소의 [부품, 전체]씩(공간 구조는 빼고) */
  up: Uint32Array;
  /** 관계가 적힌 짝 [a, b, 까닭(TIED)]씩 */
  pairs: Uint32Array;
  /** 개구부가 뚫린 요소들 — 관통 자리를 볼 때(47차). 개구부 자체의 형상은 만들지 않는다 */
  holed: Uint32Array;
  /** 구멍 요청의 속성에 적힌 크기(50차): [요청, 꼴(1 둥근 것 · 2 네모 · 0 모름), 지름, 폭, 높이, 깊이(m)]씩. 적히지 않은 값은 NaN이고, 아무것도 적히지 않은 요청은 없다 */
  sizes: Float64Array;
}
