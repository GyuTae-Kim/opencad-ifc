import type { ExpressId, ModelId, Rgba } from './ids';

/** 워커가 만든 메시 하나(장면 단위, shift를 뺀 좌표). 화면이 opencad-viewer3d Mesh3d로 바꾼다 */
export interface MeshBuffer {
  key: string;
  positions: Float32Array;
  /** 정점마다 xyz + 0, Int8로 -127..127(viewer3d packNormals 꼴) */
  normals: Int8Array;
  indices: Uint32Array;
  /** 선택 사항: 정점 색 rgba…(면마다 색이 다른 그물 — IfcIndexedColourMap). 있으면 GeometryPiece.color 대신 그린다 */
  colors?: Float32Array;
  /** 선택 사항: 특징 모서리(선분 쌍) */
  edges?: Float32Array;
  /** positions가 이 점을 기준으로 한 상대 좌표면 그 점 */
  origin?: [number, number, number];
  /** 닫힌 입체(단면 채우기 가능) */
  closed: boolean;
}
export interface GeometryPiece {
  /** MeshBuffer.key. 사상 항목(IfcMappedItem)은 여러 조각이 같은 키를 쓴다 */
  mesh: string;
  /** 열 우선 4×4(장면 좌표). 없으면 단위 행렬 */
  matrix?: Float64Array;
  color: Rgba;
  style?: ExpressId;
  /** 이 그물이 온 항목들(바깥 사상 항목부터 안쪽 항목까지). 항목마다 따로 만든 때만(GeomOptions.apart) — 형상 부분의 이름과 재질을 잇는다(56차) */
  from?: ExpressId[];
}
export interface ProductGeometry { id: ExpressId; pieces: GeometryPiece[]; bbox: Float32Array; status: 'ok' | 'partial' | 'failed' }
export interface GeometryBatch {
  model: ModelId;
  seq: number;
  meshes: MeshBuffer[];
  products: ProductGeometry[];
  warnings: { id: ExpressId; code: string; detail?: string }[];
}
/** 제품 작업 하나(ifc/geom planProductJob → buildProducts) */
export interface ProductJob {
  id: ExpressId;
  /** 제품 배치(IfcLocalPlacement 연쇄)를 장면 좌표로 바꾼 열 우선 4×4 */
  world: Float64Array;
  /** 고른 표현(Body 등)의 항목 id */
  items: ExpressId[];
  /** 뺄 개구부: 개구부 표현 항목과 제품 기준 상대 행렬 */
  openings: { items: ExpressId[]; rel: Float64Array }[];
  /** 개구부의 rel에 남은 반올림의 크기(파일 단위). 벽의 자리가 원점에서 멀수록 크다 */
  blur?: number;
  /** 항목별 색(스타일 → 재질 → 클래스 기본색 순서로 정한 것) */
  colors: [item: ExpressId, rgba: Rgba][];
  /** 배치를 읽다 난 경고(순환·읽지 못한 격자나 선형 배치) — 형상 경고와 함께 알린다 */
  warnings?: { code: string; detail?: string }[];
}
