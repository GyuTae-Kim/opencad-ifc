import type { CellColumn, CellSaid } from './cells';
import type { ChangeSummary, EditCommand, SaveReport } from './edit';
import type { GeometryBatch } from './geometry';
import type { ExpressId, ModelId } from './ids';
import type { IdsFacet, IdsNeed } from './idscheck';
import type { MergeStep } from './merge';
import type { Filter, ModelIndexData, PropPath, ScheduleSpec } from './model';
import type { OverlapRows } from './quantity';

/** 화면 → 모델 워커 */
export type ToModel =
  /** helpers: 큰 파일이면 형상을 함께 만들 도우미 워커를 많아야 몇 개까지 띄울지(없으면 0 — 74차) */
  | { t: 'open'; req: number; model: ModelId; name: string; bytes: ArrayBuffer; opts: { geometry: boolean; helpers?: number } }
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
  /** 창호표와 평면의 번호(80차): 파일의 모든 문과 창(JoineryList) */
  | { q: 'joinery' }
  /** 방의 마감표(82차): 파일의 모든 방과 문 없는 개구부(RoomList) */
  | { q: 'rooms' }
  /** 계단 상세도(92차): 파일의 모든 계단과 경사로에 적힌 것(StairFact[]) */
  | { q: 'stairs' }
  /** 설비 물량표(94차): 파일의 모든 설비에 적힌 것과 관 · 덕트 · 보온의 형상을 잰 것(ServiceList). measure처럼 다 셈하기 전이면 Measuring을 준다 */
  | { q: 'services' }
  /** 물량 내역서(93차): 재질의 이름마다 적힌 밀도({ name, density }[] — kg/m³) */
  | { q: 'densities' }
  /** 견적(99차): 요소마다 적힌 무게와 파일의 화폐(Weights) */
  | { q: 'weights' }
  /** 공정표(102차): 파일에 든 일과 차례(TaskPlan) */
  | { q: 'tasks' }
  /** 속성 표(105차): 요소들에 있는 열(CellColumn[])과, 그 열의 칸(CellRow[]). said는 받은 표의 머리글(파일에 없는 속성까지) */
  | { q: 'cellColumns'; ids: Uint32Array; said?: CellSaid[] }
  | { q: 'cells'; ids: Uint32Array; columns: CellColumn[] }
  /** 열관류율 표(104차): 재질마다의 열전도율과 요소마다의 열관류율(ThermalFacts) */
  | { q: 'thermal' }
  /** 방화구획도(106차): 요소마다 적힌 등급과 채움과 빈 개구부(FireFacts) */
  | { q: 'fire' }
  /** 천장도(108차): 천장에 달 수 있는 등과 기구와 점검구(FixtureFact[]) */
  | { q: 'fixtures' }
  /** 물매와 고이는 자리(114차): 바닥과 지붕의 물을 받는 것(DrainFact[]) */
  | { q: 'drains' }
  /** 비워 둘 자리(121차): 요소마다의 형식과 종류의 이름(StandFact[]). ids를 주면 그것들의 틀의 축((StandAxes | null)[]), clear면 그것들에 적힌 비워 둘 입체(ClearShape[] — 122차) */
  | { q: 'stands'; ids?: Uint32Array; clear?: true }
  /** 준공 인수인계 장부(111차): 관리할 기기와 문과 창에 적힌 것과 방의 관계(AssetList) */
  | { q: 'assets' }
  /** 해와 그늘(112차): 대지마다 적힌 위도와 경도(SitePlace[]) */
  | { q: 'places' }
  /** 요소들의 형상에서 셈한 수량(ShapeQuantity[] — 53차). 다 셈하기 전이면 Measuring을 주고, 같은 질의를 다시 받으면 잇는다. schedule·colorBy도 형상 경로가 있으면 그렇다 */
  /** split: 재질마다 나눈 몫까지(56차) */
  | { q: 'measure'; ids: Uint32Array; split?: boolean }
  /** 요소끼리 겹친 곳의 부피(ShapeOverlap — 57차). measure처럼 다 셈하기 전이면 Measuring을 준다. ids가 비면 하던 셈을 버린다. lines는 ids마다의 일람표 줄(58차) */
  | { q: 'overlap'; ids: Uint32Array; lines?: OverlapRows }
  /** 간섭 탭에서 겹친 부피를 셈할 요소들의 형상과 켜의 자리(LapSolid[] — 62차). measure처럼 다 셈하기 전이면 Measuring을 준다 */
  | { q: 'solids'; ids: Uint32Array }
  /** 층 평면·단면 DXF에 나눠 그릴 켜의 자리((DrawnLayers | null)[] — 71차). measure처럼 다 셈하기 전이면 Measuring을 준다 */
  | { q: 'layers'; ids: Uint32Array }
  /** 파일의 모든 벽에 적힌 것과 그 형상(WallList — 83차 벽 종류표). measure처럼 다 셈하기 전이면 Measuring을 준다 */
  | { q: 'walls' }
  /** 파일의 모든 기둥과 보에 적힌 것과 그 형상을 잰 것(FrameList — 86차 기둥 · 보 일람표). measure처럼 다 셈하기 전이면 Measuring을 준다 */
  | { q: 'frames' }
  /** 파일의 모든 바닥 · 지붕 · 천장에 적힌 것과 그 형상을 잰 것(DeckList — 88차 바닥 · 지붕 · 천장 종류표). measure처럼 다 셈하기 전이면 Measuring을 준다 */
  | { q: 'decks' }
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
  /** 시간 한도에 걸려 덜 만든 요소 하나를 더 긴 시간으로 다시 만든다(GeometryBatch — 113차) */
  | { q: 'mend'; id: ExpressId }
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
  /** order: 묶음이 늘 같은 차례로 오지 않았을 때만 — 장면에 둘 제품의 차례(74차) */
  | { t: 'geometryDone'; req: number; products: number; failed: number; order?: Uint32Array }
  | { t: 'result'; req: number; value: unknown }
  | { t: 'changed'; req: number; summary: ChangeSummary }
  /** rev: 파일에 든 편집 상태의 번호, edited: 앞서 연(또는 디스크에 쓴) 파일과 다른지 */
  | { t: 'saved'; req: number; file: Blob; report: SaveReport; rev: number; edited: boolean }
  | { t: 'error'; req: number; code: string; message: string };
/** 모델 워커 → 화면: 형상 묶음 */
export type FromGeom = { t: 'batch'; batch: GeometryBatch };
