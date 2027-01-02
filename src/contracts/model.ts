import type { EntityRef, ExpressId, ModelId, SchemaId, TypeCode } from './ids';
import type { OverlapRows, ShapeOverlap, ShapePath } from './quantity';

type MapRow = [number, number, number, number];
/** 화면에 처음 한 번 보내는 모형 색인(이전 가능한 typed array 위주) */
export interface ModelIndexData {
  model: ModelId;
  schema: SchemaId;
  name: string;
  application?: string;
  lengthUnit: { name: string; toMetre: number };
  /**
   * 넓이 단위(8차 — 선택 칸): IfcUnitAssignment의 AREAUNIT 기호(m²·ft²)와 m² 배율. 속성 칸 Qto 넓이와 같은 단위 읽기라 모형이 정하지 않았으면 SI 기본(m²).
   * 이 칸이 없는 색인(옛 워커·시험 대역)은 길이 단위의 제곱으로 본다
   */
  areaUnit?: { name: string; toSquareMetre: number };
  /** 장면 좌표 = 모형 좌표(m) − shift. 원점에서 먼 모형의 float32 정밀도 대응. BCF에서 되돌려 쓴다 */
  shift: [number, number, number];
  /**
   * 장면 좌표 → 지도 좌표(35차 — 지도 변환이 있는 파일만). rows는 동·북·높이마다 x·y·z의 계수와 더하는 값, unit·toMetre는 지도 단위의 기호와 m 배율, digits는 보일 소수 자리,
   * crs는 지도 좌표계의 이름(44차 — 적은 파일만. 좌표계가 다른 두 파일의 지도 좌표는 견줄 수 없다).
   * 측정하며 찍은 점의 지도 좌표 글과, 겹친 파일의 자리를 견주는 데(42차)만 쓴다 — 화면·측정 값·DXF는 모형 좌표 그대로다
   */
  map?: { unit: string; toMetre: number; digits: number; rows: [MapRow, MapRow, MapRow]; crs?: string };
  /** 진북이 모형의 +Y에서 시계 반대로 돌아간 각(도, 42차 — TrueNorth를 적은 파일만). 다른 파일을 겹칠 때 견주고, 종이의 방위를 그린다(75차) */
  north?: number;
  /** 공간 트리(IfcProject → Site → Building → Storey → Space → 요소). first/next는 자식 연결 목록, -1 = 없음 */
  tree: { ids: Uint32Array; parent: Int32Array; first: Int32Array; next: Int32Array; cls: Uint16Array; flags: Uint8Array; names: string[] };
  storeys: { node: number; id: ExpressId; name: string; elevation: number }[];
  types: { id: ExpressId; cls: TypeCode; name: string; instances: Uint32Array }[];
  classes: { cls: TypeCode; name: string; count: number }[];
  layers: { name: string; elements: Uint32Array }[];
  /** 격자(IfcGrid)의 축선(37차 — 축선이 있는 파일만) */
  grids?: GridLines[];
  /** 모델 진단(작성 프로그램·단위·프록시 비율·층 미배정·수량 누락·원점 거리 등) */
  diagnostics: { code: string; level: 'info' | 'warn' | 'error'; count?: number; detail?: string }[];
}
/** 격자(IfcGrid) 하나: 축마다 이름(AxisTag — 비었으면 빈 글)과 꺾은선의 점(장면 좌표 xyz 차례). of는 도면에서 이 격자에 이어 놓은 다른 파일의 격자(77차 — src/app/drawfiles.ts) */
export interface GridLines { id: ExpressId; axes: { tag: string; points: number[]; of?: ExpressId }[] }
/** tree.flags 비트 */
export const TREE_SPATIAL = 1, TREE_HAS_GEOMETRY = 2, TREE_OPENING = 4, TREE_SPACE = 8;

export type PropValue =
  | { k: 'text'; v: string }
  | { k: 'num'; v: number; unit?: string }
  | { k: 'bool'; v: boolean | null }
  | { k: 'enum'; v: string[] }
  | { k: 'list'; v: PropValue[] }
  | { k: 'range'; lower?: number; upper?: number; unit?: string }
  | { k: 'ref'; id: ExpressId; label: string }
  | { k: 'none' };
export interface PropertyView {
  id: ExpressId; name: string; description?: string; value: PropValue; entity: string; valueType?: string; editable: boolean;
  /** 값이 빈($) 속성에 어울리는 형: 같은 파일의 같은 세트·속성 이름의 값들이 모두 쓴 형(33차). 없거나 갈리면 없다 */
  likely?: string;
  /** likely가 단위 있는 형이면 그 단위(모형 단위 — 36차) */
  likelyUnit?: string;
  /** 고를 값이 정해진 속성(IfcPropertyEnumeratedValue)의 고를 값(EnumerationReference)과 지금 고른 것인지(36차) */
  choices?: { label: string; value: string | number; on: boolean }[];
  /** 고칠 수 있는 범위 값(IfcPropertyBoundedValue)의 하한·상한과 설정값(37차 — 없는 값은 null, 설정값을 적을 수 없는 IFC2X3이면 둘뿐). 설정값 줄이면 빈 목록 — 위의 범위 줄에서 함께 고친다. 38차부터 날짜·시간 같은 글도 */
  bounds?: (number | string | null)[];
  /** 고칠 수 있는 표 값(IfcPropertyTableValue)의 두 열(정의하는 값·정의된 값)의 형·단위와 줄마다의 값(38차) */
  table?: { types: [string, string]; units: [string, string]; rows: [number | string, number | string][] };
  /** 겹친 속성(IfcComplexProperty) 안의 값이라 고치지 않는다 */
  nested?: boolean;
  /** 글이 아닌 값(수·참거짓)이 든 열거의 값들(61차 — value에는 화면에 보일 글만 있다) */
  values?: PropValue[];
}
export interface PropertySetView {
  id: ExpressId;
  name: string;
  /** map: 지도 좌표(34차 — ifc/model/georef.ts). 파일에 적힌 세트가 아니라 배치 원점에서 셈한 값이라 고치지 않는다 */
  kind: 'attributes' | 'pset' | 'qto' | 'material' | 'classification' | 'map';
  source: 'occurrence' | 'type';
  /** 이 세트를 함께 쓰는 개체 수 */
  sharedBy: number;
  props: PropertyView[];
}
/**
 * 요소에 적힌 관계 한 갈래(37차). whole·parts는 모음(IfcRelAggregates), nestIn·nested는 끼움(IfcRelNests), host·openings·fillers는 구멍(IfcRelVoidsElement·IfcRelFillsElement),
 * spans·spanned는 여러 층 참조(IfcRelReferencedInSpatialStructure), zone·system·group은 IfcRelAssignsToGroup, document는 IfcRelAssociatesDocument
 */
export interface RelationView {
  kind: 'whole' | 'parts' | 'nestIn' | 'nested' | 'host' | 'openings' | 'fillers' | 'spans' | 'spanned' | 'zone' | 'system' | 'group' | 'document';
  items: RelationItem[];
}
export interface RelationItem {
  id: ExpressId;
  /** 이름(비었으면 빈 글 — 화면이 번호로 보인다) */
  name: string;
  cls: string;
  /** 옮겨 가 고를 수 있는 요소(제품) */
  go?: true;
  /** 존·시스템·그룹에 든 요소 수(안에 든 그룹의 것까지) */
  members?: number;
  /** 고른 요소가 바로 든 것이 아니라 그 그룹을 담은 그룹 */
  outer?: true;
  /** 형식에 건 문서 */
  typed?: true;
  /** 문서의 번호·자리 등 이름 밖의 글 */
  detail?: string;
}
export interface ElementInfo {
  ref: EntityRef;
  guid: string;
  cls: string;
  name: string;
  type?: { id: ExpressId; name: string; cls: string };
  container?: { id: ExpressId; name: string };
  sets: PropertySetView[];
  /** 요소에 적힌 관계(37차 — 없으면 두지 않는다) */
  relations?: RelationView[];
}
/**
 * GLB의 마디마다 더할 속성(61차 — ifc/model/extras.ts). text는 중괄호를 뺀 JSON 조각("psets":{…},"quantities":{…})이고 bytes는 그 UTF-8 길이,
 * type은 형식의 번호(없으면 0), materials·classifications는 pool의 자리다
 */
export interface ExtrasRow { text: string; bytes: number; type: ExpressId; materials: number[]; classifications: number[] }
/** 물은 요소마다의 기록과, 거기 나온 형식의 기록과, 재질·분류의 JSON 글 */
export interface ExtrasPart { rows: ExtrasRow[]; types: [ExpressId, ExtrasRow][]; pool: string[] }
export type Filter =
  /** 고른 요소들(37차 — 일람표의 「고른 요소」) */
  | { k: 'ids'; ids: ExpressId[] }
  | { k: 'class'; cls: TypeCode[]; subtypes: boolean }
  /** 공간 트리의 마디(26차): spatial이 참이면 공간 구조(프로젝트·대지·건물·층·실 — TREE_SPATIAL), 거짓이면 요소(그 밖의 모든 제품 — 상태 막대의 「요소」) */
  | { k: 'tree'; spatial: boolean }
  | { k: 'prop'; pset: string; prop: string; op: '=' | '!=' | '<' | '>' | '~' | 'exists'; value?: string | number | boolean }
  | { k: 'attr'; name: 'Name' | 'Tag' | 'ObjectType' | 'GlobalId' | 'Description'; op: '=' | '~'; value: string }
  | { k: 'storey'; ids: ExpressId[] }
  | { k: 'and' | 'or'; of: Filter[] }
  | { k: 'not'; of: Filter };
export type PropPath =
  | { attr: string }
  | { pset: string; prop: string }
  | { qto: string; q: string }
  /** part: 형상을 재질의 켜(부분)마다 나눈 낱낱의 재질 — 일람표에서 요소 하나가 재질마다 한 줄씩 나온다(56차) */
  | { material: 'name' | 'thickness' | 'part' }
  | { cls: true }
  | { storey: true }
  | { type: true }
  /** 형상에서 셈한 수량(53차) */
  | { shape: ShapePath };
export interface ScheduleSpec { filter: Filter; groupBy: PropPath[]; columns: PropPath[]; sum: PropPath[] }
export interface ScheduleResult {
  header: string[];
  rows: (string | number | null)[][];
  totals: (number | null)[];
  /** 값이 모두 논리 값(TRUE·FALSE·UNKNOWN 글)인 열 번호 — 미리 보기가 속성 칸과 같은 화면 글(예·아니요)로 보인다. CSV는 글 그대로(28차) */
  logical?: number[];
  /** 단위가 섞여 더하지 않은(totals가 비는) 합계 열 번호 — 미리 보기가 그 까닭을 합계 칸에 적는다(31차) */
  mixed?: number[];
  /** 칸이 화면 글(사전 열쇠)인 열 번호 — 형상 수량을 비운 까닭(53차). CSV에도 화면 언어로 적는다 */
  words?: number[];
  /** 형상 수량을 비운 요소의 까닭(사전 열쇠)과 수(53차) */
  blank?: [reason: string, count: number][];
  /** 전체와 부품이 함께 들어 부품의 형상 수량 합계 칸을 비운 요소 수(53차) */
  nested?: number;
  /** 요소 수(재질마다 나눠 줄이 요소보다 많은 표만 — 56차) */
  elements?: number;
  /** 「나눈 재질」 칸에서 화면 낱말인 글(공기층 등 — 56차)과 그 열 번호. 같은 열의 다른 칸은 파일 글이다 */
  terms?: { cols: number[]; words: string[] };
  /** 재질마다 나눌 수 없어 비운 합계 열 번호(56차) */
  undivided?: number[];
  /** 재질마다 나누지 못해 통째로 한 줄에 둔 요소의 까닭(사전 열쇠)과 수(56차) */
  whole?: [reason: string, count: number][];
  /** 「형상 부피」 열의 번호와 요소끼리 겹친 곳 — 화면이 따로 물어 붙인다(57차). 미리 보기와 CSV가 합계 줄 밑에 겹친 부피와 한 번만 센 부피를 적는다 */
  overlap?: { col: number; lap: ShapeOverlap };
  /** 형상 부피를 더한 묶은 표: 요소 ids와 저마다 든 줄 번호(58차 — 줄마다의 겹친 부피를 물을 때 쓴다). 재질마다 나뉜 요소는 재질마다 한 번씩 든다(62차) */
  members?: OverlapRows & { ids: Uint32Array };
}
/** 속성별 색칠 결과: 값 → 요소 id들 */
export interface ColorByResult {
  path: PropPath;
  groups: { label: string; ids: Uint32Array }[];
  /** 값이 모두 논리 값(TRUE·FALSE·UNKNOWN 글)이다 — 범례가 속성 칸과 같은 화면 글(예·아니요)로 보인다(28차) */
  logical?: boolean;
}

/** 여닫이·미닫이·접이 문 하나(20차 층 평면 DXF의 문 열림 — 미닫이·접이는 22차) */
export interface DoorSwing {
  id: ExpressId;
  /** 여는 방식(IfcDoorTypeOperationEnum — IFC2X3은 IfcDoorStyleOperationEnum) */
  operation: string;
  /** 문 너비 OverallWidth(m, 없으면 0) */
  width: number;
  /** 두 짝 문에서 왼쪽 짝의 너비 비(IfcDoorPanelProperties.PanelWidth, 없으면 0.5) */
  split: number;
  /** 배치(ObjectPlacement)의 X·Y 축 방향의 모형 x·y 성분. 여닫이 문짝은 Y 축의 + 쪽으로 열린다 */
  x: [number, number];
  y: [number, number];
}

/** 문이나 창 하나(80차 창호표와 평면의 번호 — src/ifc/model/joinery.ts) */
export interface Joinery {
  id: ExpressId;
  /** 문인지(아니면 창) */
  door: boolean;
  /** 타입의 이름(없으면 빈 글)과 타입 객체(없으면 0), 요소의 Tag */
  type: string;
  typeId: ExpressId;
  tag: string;
  /** 여는 방식(문)이나 나눈 꼴(창)의 열거 값과, 창짝마다의 여는 방식(IfcWindowPanelOperationEnum) */
  operation: string;
  panels: string[];
  /** 두 짝 문에서 왼쪽 짝의 너비 비 */
  split: number;
  /** 파일에 적힌 크기(OverallWidth · OverallHeight, m — 없으면 0) */
  width: number;
  height: number;
  /** 배치의 세 축(모형 좌표의 단위 벡터 셋). 배치를 풀지 못하면 없다 */
  axes?: number[];
  /** 이 문이나 창만 든 개구부의 점들(장면 좌표 m — x, y, z 차례) */
  opening?: number[];
  /** 그런 개구부가 없는 것의 형상에서 배치의 세 축과 위아래로 가장 멀리 나온 점들(81차 — 둥근 데를 잘게 나눠 잰 것. 같은 차례) */
  rim?: number[];
  /** 불이 났을 때 나가는 문이나 창인지(96차 — FireExit, 창은 120차), 바깥에 쓰는 문이나 창인지(IsExternal — 창은 97차). 적히지 않았으면 없다 */
  exit?: boolean;
  outer?: boolean;
  /** 온 넓이에 견준 유리의 몫(97차 — GlazingAreaFraction)과, 창에서 열리는 넓이의 몫(가장 작을 때와 클 때 — 106차). 알 수 없으면 없다 */
  glazed?: number;
  opens?: [number, number];
  /** 창짝마다의 자리와 다 열었을 때 비는 크기(119차). 알 수 없으면 없다 */
  sashes?: Sash[];
  /** 창짝의 여는 갈래들과(125차 — 방마다 창의 넓이), 갈래마다 온 창에서 차지하는 몫. 짝의 자리를 모르면 놓을 수 있는 꼴마다 하나씩이고, 나누는 선을 몰라 몫을 모르면 갈래만 있다 */
  ways?: SashWay[];
  parts?: SashParts[];
}
/** 창짝 하나(119차): 앞에서 본 네모(왼쪽 · 밑 · 오른쪽 · 위 — 온 창에 견준 몫. 나누는 세로 틀의 자리를 모르면 왼쪽과 오른쪽이 null), 여는 갈래(none은 모름), 다 열었을 때 비는 폭과 높이의 몫(모르면 null) */
export interface Sash {
  at: [x0: number | null, y0: number, x1: number | null, y1: number];
  kind: 'fixed' | 'turn' | 'slide' | 'none';
  clear: [w: number | null, h: number | null];
}
/** 창짝을 여는 갈래: 여닫이(젖혀 여는 것까지) · 위나 아래로 젖히는 들창 · 축으로 도는 창 · 미닫이와 오르내리창 · 떼어 내는 창 · 붙박이 · 모름 */
export type SashWay = 'side' | 'hung' | 'pivot' | 'slide' | 'off' | 'fixed' | 'none';
/** 갈래마다의 몫과, 미닫이가 곁의 짝에 겹쳐 빌 수 있는 몫(가장 작을 때와 클 때) */
export interface SashParts {
  share: Partial<Record<SashWay, number>>;
  slides: [lo: number, hi: number];
}
export interface JoineryList {
  items: Joinery[];
  /** 커튼월의 수 */
  curtains: number;
}

/** 방에 적힌 수량(82차 방의 마감표 — m · m²): 바닥 · 둘레 · 문과 트인 데를 뺀 둘레 · 천장 높이 · 벽(문과 창을 빼지 않은 것 · 뺀 것) · 천장 */
export type RoomSaid = Partial<Record<'floor' | 'around' | 'skirt' | 'height' | 'gross' | 'net' | 'ceiling', { name: string; value: number }[]>>;
/** 방에 적힌 마감의 이름 */
export type RoomCover = Partial<Record<'floor' | 'wall' | 'ceiling' | 'skirting', string>>;
/** 방(IfcSpace) 하나에 적힌 것(82차 — src/ifc/model/rooms.ts) */
export interface RoomFact {
  id: ExpressId;
  number: string;
  name: string;
  said: RoomSaid;
  covers: RoomCover;
  /** covers 가운데 방에 붙인, 제 형상이 있는 마감 요소(IfcCovering)에서 온 것(93차 — 그 요소를 따로 센다) */
  drawn?: (keyof RoomCover)[];
  /** 건물 밖의 공간이라고 적힌 것(97차 — 발코니 · 마당. PredefinedType이나 InteriorOrExteriorSpace가 EXTERNAL) */
  outside?: true;
  /** 정해진 형이 PARKING(136차). 칸 하나일 수도 차로까지 든 것일 수도 있다 */
  parking?: true;
}
export interface RoomList {
  rooms: RoomFact[];
  /** 부분으로 나눠 적어 뺀 방과, 연면적을 적은 것이라 뺀 것의 수 */
  parted: number;
  gross: number;
  /** 벽의 개구부 가운데 문이나 창이 하나만 끼워지지 않은 것: 그 벽과 끼워진 것의 수, 점들(장면 좌표 m — x, y, z 차례) */
  holes: { wall: ExpressId; fills: number; points: number[] }[];
  /** 층마다 파일에 적힌 넓이와 둘레(91차 — Qto_BuildingStoreyBaseQuantities. m² · m). 적힌 층만 */
  floors: { id: ExpressId; said: FloorSaid }[];
  /** 드나드는 층이라고 적힌 층들(96차 — Pset_BuildingStoreyCommon의 EntranceLevel) */
  entrances: ExpressId[];
  areaUnit: { symbol: string; toSI: number };
}
/** 층에 적힌 수량: 구조가 차지한 데까지 넣은 바닥(GrossFloorArea) · 뺀 바닥(NetFloorArea) · 둘레(GrossPerimeter) */
export type FloorSaid = Partial<Record<'gross' | 'net' | 'around', number>>;

/** 층 평면 DXF의 덧그림 자료(20차) */
export interface PlanSymbols {
  doors: DoorSwing[];
  /** 절단 높이 위를 파선으로 그릴 요소(보·지붕) */
  overhead: Uint32Array;
  /** 설비 요소(78차 — IfcDistributionElement와 그 아래. 층 평면에서 절단 높이 위의 것까지 그릴 때 쓴다) */
  services?: Uint32Array;
  /** 방(IfcSpace)의 번호(Name)·이름(LongName)과 파일에 적힌 바닥 면적(수량 이름과 속성 칸과 같은 글 — 없으면 화면이 자른 윤곽에서 셈한다). 방이 없으면 없다(36차) */
  rooms?: { id: ExpressId; number: string; name: string; area?: { name: string; text: string } }[];
  /** 모형의 넓이 단위(rooms와 함께) */
  areaUnit?: { symbol: string; toSI: number };
  /** ids에 든 층마다 파일에 적힌 높이(73차). 층을 묻지 않았으면 없다 */
  levels?: StoreyHeight[];
  /** ids에 든 벽에 뚫린 개구부 가운데 높이마다 폭이 다를 수 있는 것(82차 — 둥근 창 · 아치): 벽의 id와 점들(장면 좌표 m — x, y, z 차례). 없으면 없다 */
  holes?: { id: ExpressId; points: number[] }[];
}
/**
 * 층에 적힌 높이(73차 단면 DXF — 모형 좌표 z, m). z는 층 목록과 같은 바닥, said는 건물의 0.00에 Elevation을 더한 것(둘 다 적지 않았으면 NaN), base는 건물의 0.00(건물의 배치).
 * placed는 그 건물의 층들이 배치에 높이를 싣는지(아니면서 Elevation도 없는 층은 높이가 적히지 않은 것이다). house·hall은 든 건물의 id와 이름(건물이 없으면 0과 빈 글)
 */
export interface StoreyHeight { id: ExpressId; name: string; z: number; said: number; base: number; placed: boolean; house: ExpressId; hall: string }
