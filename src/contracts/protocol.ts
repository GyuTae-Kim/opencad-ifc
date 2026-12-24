import type { ChangeSummary, EditCommand, SaveReport } from './edit';
import type { GeometryBatch, ProductJob } from './geometry';
import type { ExpressId, ModelId, SchemaId } from './ids';
import type { IdsFacet, IdsNeed } from './idscheck';
import type { MergeStep } from './merge';
import type { Filter, ModelIndexData, PropPath, ScheduleSpec } from './model';
import type { OverlapRows } from './quantity';

/** 화면 → 모델 워커 */
export type ToModel =
  | { t: 'open'; req: number; model: ModelId; name: string; bytes: ArrayBuffer; opts: { geometry: boolean } }
  | { t: 'attachPool'; ports: MessagePort[] }
  | { t: 'query'; req: number; q: Query }
  | { t: 'edit'; req: number; cmd: EditCommand }
  | { t: 'undo' | 'redo'; req: number }
  /** 파일을 만들기만 한다. touchHeader: 고친 문서면 머리의 시각·프로그램 이름을 지금 것으로(고치지 않은 문서는 연 파일과 같은 바이트) */
  | { t: 'save'; req: number; opts: { zip: boolean; touchHeader: boolean } }
  /** saved가 준 번호(rev)의 파일을 디스크에 썼다 — 답(result)은 그 뒤에도 고친 내용이 남았는지(24차) */
  | { t: 'markSaved'; req: number; rev: number }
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
  /** 층 평면 DXF의 덧그림 자료(PlanSymbols) — 보이는 요소 ids 가운데서(20차). 단면은 방과, 73차부터 층(적힌 높이)을 묻는다 */
  | { q: 'planSymbols'; ids: Uint32Array }
  /** 요소들의 형상에서 셈한 수량(ShapeQuantity[] — 53차). 다 셈하기 전이면 Measuring을 주고, 같은 질의를 다시 받으면 잇는다. schedule·colorBy도 형상 경로가 있으면 그렇다 */
  /** split: 재질마다 나눈 몫까지(56차) */
  | { q: 'measure'; ids: Uint32Array; split?: boolean }
  /** 요소끼리 겹친 곳의 부피(ShapeOverlap — 57차). measure처럼 다 셈하기 전이면 Measuring을 준다. ids가 비면 하던 셈을 버린다. lines는 ids마다의 일람표 줄(58차) */
  | { q: 'overlap'; ids: Uint32Array; lines?: OverlapRows }
  /** 간섭 탭에서 겹친 부피를 셈할 요소들의 형상과 켜의 자리(LapSolid[] — 62차). measure처럼 다 셈하기 전이면 Measuring을 준다 */
  | { q: 'solids'; ids: Uint32Array }
  /** 층 평면·단면 DXF에 나눠 그릴 켜의 자리((DrawnLayers | null)[] — 71차). measure처럼 다 셈하기 전이면 Measuring을 준다 */
  | { q: 'layers'; ids: Uint32Array }
  /** 존·시스템·그룹(id)에 든 요소들(안에 든 그룹의 것까지 — 37차) */
  | { q: 'members'; id: ExpressId }
  /** 두 판 견주기(39차): 요소마다의 견줄 자료(ElementDigest[]). ids가 비면 지문의 기억을 버린다 */
  | { q: 'digest'; ids: Uint32Array }
  /** 두 판 견주기: 요소마다 만든 형상(ShapeSamples) */
  | { q: 'shapes'; ids: Uint32Array }
  /** 두 판 견주기: 존·시스템·그룹마다 바로 담은 것(GroupMembers[] — 41차) */
  | { q: 'groups' }
  /** 두 판 견주기: 앞 판에만 있는 요소의 그릴 형상(GeometryBatch — 41차). shift는 형상의 원점(모형 좌표 m). 형상 없이 연 모형에만 쓴다 */
  | { q: 'meshes'; ids: Uint32Array; shift: [number, number, number] }
  /** 간섭 찾기(43차): 요소 ids의 갈래와 모형에 적힌 관계(TieData) */
  | { q: 'ties'; ids: Uint32Array }
  /** 겹친 파일과 합쳐 저장하기(58차): 처음 연 파일의 사실(MergeBase) · 더할 파일의 조각(MergePart) · 합친 파일(MergedFile) */
  | { q: 'merge'; step: MergeStep }
  /** 3D 모델로 저장(61차): 요소마다 GLB의 extras에 더할 속성(ExtrasPart) */
  | { q: 'extras'; ids: Uint32Array }
  /** IDS 검사(40차): 대상 조건에 맞을 수 있는 것을 형으로 추린다(IdsCandidates) */
  | { q: 'idsFind'; applies: IdsFacet[] }
  /** IDS 검사: 추린 것 가운데 ids를 대상 조건과 요구에 댄다(IdsChecked). needs가 없으면 대상이 있으면 안 되는 요구 */
  | { q: 'idsCheck'; ids: Uint32Array; applies: IdsFacet[]; needs: IdsNeed[] | null };
/** 모델 워커 → 화면 */
export type FromModel =
  | { t: 'progress'; req: number; stage: 'unpack' | 'index' | 'model' | 'geometry' | 'save'; fraction: number }
  | { t: 'index'; req: number; data: ModelIndexData }
  | { t: 'geometryDone'; req: number; products: number; failed: number }
  | { t: 'result'; req: number; value: unknown }
  | { t: 'changed'; req: number; summary: ChangeSummary }
  /** rev: 파일에 든 편집 상태의 번호, edited: 앞서 연(또는 디스크에 쓴) 파일과 다른지 */
  | { t: 'saved'; req: number; file: Blob; report: SaveReport; rev: number; edited: boolean }
  | { t: 'error'; req: number; code: string; message: string };
/** 모델 워커 → 형상 워커(MessagePort) */
export type ToGeom =
  | { t: 'job'; model: ModelId; job: number; schema: SchemaId; lengthToScene: number; angleToRad: number; closure: ArrayBuffer; products: ProductJob[] }
  | { t: 'cancel'; model: ModelId };
/** 화면 → 형상 워커: 모델 워커와 잇는 포트(형상 워커 하나마다 MessageChannel 하나, 다른 쪽은 attachPool로 모델 워커에) */
export type ToGeomFromApp = { t: 'port'; port: MessagePort };
/** 형상 워커 → 화면(batch) / 모델 워커(jobDone, 포트) */
export type FromGeom = { t: 'batch'; batch: GeometryBatch } | { t: 'jobDone'; job: number; ms: number };
