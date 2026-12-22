import type { ChangeSummary, EditCommand, SaveReport } from './edit';
import type { GeometryBatch, ProductJob } from './geometry';
import type { ExpressId, ModelId, SchemaId } from './ids';
import type { Filter, ModelIndexData, PropPath, ScheduleSpec } from './model';

/** 화면 → 모델 워커 */
export type ToModel =
  | { t: 'open'; req: number; model: ModelId; name: string; bytes: ArrayBuffer; opts: { geometry: boolean } }
  | { t: 'attachPool'; ports: MessagePort[] }
  | { t: 'query'; req: number; q: Query }
  | { t: 'edit'; req: number; cmd: EditCommand }
  | { t: 'undo' | 'redo'; req: number }
  | { t: 'save'; req: number; opts: { zip: boolean; touchHeader: boolean } }
  | { t: 'cancel'; req: number }
  | { t: 'close' };
export type Query =
  | { q: 'element'; id: ExpressId }
  | { q: 'search'; filter: Filter }
  | { q: 'colorBy'; path: PropPath }
  | { q: 'schedule'; spec: ScheduleSpec }
  | { q: 'guids'; ids: Uint32Array }
  | { q: 'byGuid'; guids: string[] }
  | { q: 'raw'; id: ExpressId }
  /** 층 평면 DXF의 덧그림 자료(PlanSymbols) — 보이는 요소 ids 가운데서(20차) */
  | { q: 'planSymbols'; ids: Uint32Array };
/** 모델 워커 → 화면 */
export type FromModel =
  | { t: 'progress'; req: number; stage: 'unpack' | 'index' | 'model' | 'geometry' | 'save'; fraction: number }
  | { t: 'index'; req: number; data: ModelIndexData }
  | { t: 'geometryDone'; req: number; products: number; failed: number }
  | { t: 'result'; req: number; value: unknown }
  | { t: 'changed'; req: number; summary: ChangeSummary }
  | { t: 'saved'; req: number; file: Blob; report: SaveReport }
  | { t: 'error'; req: number; code: string; message: string };
/** 모델 워커 → 형상 워커(MessagePort) */
export type ToGeom =
  | { t: 'job'; model: ModelId; job: number; schema: SchemaId; lengthToScene: number; angleToRad: number; closure: ArrayBuffer; products: ProductJob[] }
  | { t: 'cancel'; model: ModelId };
/** 화면 → 형상 워커: 모델 워커와 잇는 포트(형상 워커 하나마다 MessageChannel 하나, 다른 쪽은 attachPool로 모델 워커에) */
export type ToGeomFromApp = { t: 'port'; port: MessagePort };
/** 형상 워커 → 화면(batch) / 모델 워커(jobDone, 포트) */
export type FromGeom = { t: 'batch'; batch: GeometryBatch } | { t: 'jobDone'; job: number; ms: number };
