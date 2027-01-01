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
/** 재질 하나의 몫(56차 — 모형 단위) */
export interface MaterialShare {
  /** 재질 이름(파일 글) */
  name: string;
  /** name이 화면 낱말이다(공기층 · 재질이 적히지 않은 켜) */
  word?: true;
  volume: number;
  /** 켜의 넓은 쪽 면의 넓이 */
  area?: number;
  /** 켜의 두께(같은 재질의 켜는 더한다) */
  thickness?: number;
}
/**
 * 형상을 재질마다 나눈 것(56차). 몫을 더하면 요소의 부피다. 나누지 못했으면 shares가 없고 reason이 까닭(사전 열쇠).
 * 둘 다 있으면 재질이 하나뿐이라 부피는 그 재질의 것이지만 켜가 여럿인데 자르지 못해 켜마다 더한 넓이(area)를 비웠거나, 두께가 0인 막이 어느 쪽에 붙었는지 몰라 그 넓이를 비운 것이다(108차)
 */
export interface MaterialSplit {
  shares?: MaterialShare[];
  reason?: string;
  /** 켜의 두께를 더한 것과 형상의 두께가 다르면 그 둘 */
  layers?: number;
  shape?: number;
  /** 부피 · 넓이 · 길이 단위 */
  units: [volume: string, area: string, length: string];
}
/** 넓은 면이 없는 까닭(사전 열쇠) */
export const NO_PLATE = '납작한 판이 아님';
/** 재질마다 나누지 못한 까닭 가운데 화면이 갈라 보는 것(사전 열쇠) */
export const NO_CUT = '재질이 적혀 있지 않음';
/** 재질 이름이 없는 켜의 이름(사전 열쇠) */
export const AIR_LAYER = '공기층';
export const UNNAMED_LAYER = '재질이 적히지 않은 켜';

/** 요소 하나의 답(질의 measure) */
export interface ShapeQuantity {
  id: ExpressId;
  values: ShapeValue[];
  matches: ShapeMatch[];
  /** 함께 물은 요소 가운데 이것을 부품으로 품은 것도 값을 낸 것들(합에서 두 번 세지 않게) */
  within?: ShapeKey[];
  /** 재질마다의 몫. 부피를 비운 요소에는 없다 */
  split?: MaterialSplit;
}
/** 요소끼리 겹친 곳(질의 overlap — 57차). 수는 모형 단위이고, 부피의 합에서 이만큼 빼면 겹친 곳을 한 번만 센 부피다(셋이 겹친 곳은 두 번 더 센 것) */
export interface ShapeOverlap {
  volume: number;
  /** 겹친 요소 짝의 수 */
  pairs: number;
  unit: string;
  /** 재질 사이마다: 같음 · 정할 수 없음(재질이 없거나, 켜의 자리를 몰라 일부만 같음) · 다름. 부피를 더하면 volume이다. 켜마다 사이가 다른 짝은 저마다 센다(62차) */
  kinds: { same: OverlapPart; unsure: OverlapPart; other: OverlapPart };
  /** 부피를 비워 보지 못한 요소 수 */
  left: number;
  /** 줄 번호를 함께 물었을 때(58차): 일람표의 줄마다 그 줄의 요소끼리 겹친 부피. across는 서로 다른 줄의 요소끼리 겹친 것으로, 어느 줄에도 들지 않는다. 모두 더하면 volume이다 */
  rows?: number[];
  across?: OverlapPart;
  /** 켜가 놓인 자리를 정하지 못해 어느 줄의 것인지 모르는 것(62차 — 재질마다 나눈 표에서만) */
  loose?: OverlapPart;
}
/** 일람표의 줄(58차): 요소 ids마다 든 줄 번호. 재질마다 나뉜 요소는 ids에 여러 번 들고, of가 그 재질(names의 번호)이다(62차) */
export interface OverlapRows {
  rows: Uint32Array;
  of?: Uint32Array;
  names?: string[];
}
/** 평면으로 나뉜 켜의 경계: n과의 곱이 at[k]를 넘는 곳이 k + 1째 자리부터다(커지는 차례) */
export interface LayerPlanes {
  n: readonly [number, number, number];
  at: readonly number[];
}
/**
 * 굽거나 꺾인 켜의 경계(66차): 평면으로 본 두 축(서로 수직인 단위 — 좌표는 축과의 곱)과, 벽을 따라 놓인 마디들. 마디마다 켜의 경계 점들을 x, y로 이어 적는다(켜보다 하나 많다).
 * 이웃한 두 마디 사이에서 k째와 k + 1째 점을 이은 네모가 k째 켜이고, 두 축에 수직으로 곧게 서 있다
 */
export interface LayerFold {
  x: readonly [number, number, number];
  y: readonly [number, number, number];
  rows: readonly (readonly number[])[];
}
/** 요소 하나의 겹친 곳을 화면 쪽에서 셈할 형상(질의 solids — 62차): 다른 파일의 요소와도 견준다. 좌표는 그 파일의 장면 좌표(m) */
export interface LapSolid {
  /** 부피를 비운 까닭(사전 열쇠). 있으면 형상이 없다 */
  why?: string;
  /** 입체마다의 삼각형(아홉 수씩)과, 거기 더하면 장면 좌표가 되는 자리 */
  solids: Float64Array[];
  at: [number, number, number];
  /** 켜나 이름 붙은 부분마다의 재질(적힌 차례)과 켜의 두께(m) */
  parts?: { name: string; word?: true; thick?: number }[];
  /** 켜의 경계(형상의 좌표): 자리의 차례가 parts의 차례다. 없으면 of가 입체마다의 parts 번호다 */
  cuts?: LayerPlanes | LayerFold;
  of?: number[];
  /** 켜나 이름 붙은 부분으로 되었는데 그 자리를 정하지 못한 까닭(사전 열쇠). 부피를 비웠으면 그 까닭이다 */
  loose?: string;
}
/**
 * 층 평면·단면 DXF에 켜를 나눠 그릴 요소 하나의 재질과 켜의 자리(질의 layers — 71차). 좌표는 장면 좌표(m).
 * 재질이 하나뿐이면 cuts가 없다. 재질이 적혀 있지 않거나 켜가 아닌 여러 재질이면 답이 null이다
 */
export interface DrawnLayers {
  /** 두께가 있는 켜마다의 재질(적힌 차례). 자리를 정하지 못했으면 비었다 */
  parts: { name: string; word?: true }[];
  cuts?: LayerPlanes | LayerFold;
  /** 켜의 자리를 정하지 못한 까닭(사전 열쇠) */
  why?: string;
  /** 굽거나 꺾인 벽: 켜의 경계를 셈한 형상. 화면의 그물은 원호를 성기게 나눠 켜의 경계와 맞지 않는다. 입체마다의 삼각형(아홉 수씩)과, 거기 더하면 장면 좌표가 되는 자리 */
  solids?: Float64Array[];
  at?: [number, number, number];
}
export interface OverlapPart {
  volume: number;
  pairs: number;
}
/** 벽에 적힌 수량(83차 벽 종류표 — m · m² · m³): 길이 · 두께 · 개구부를 빼지 않은 넓이 · 뺀 넓이 · 뺀 부피 */
export type WallSaid = Partial<Record<'long' | 'thick' | 'gross' | 'net' | 'volume', number>>;
/** 벽 하나에 적힌 것(83차 — src/ifc/model/walls.ts) */
export interface WallFact {
  id: ExpressId;
  /** 타입의 이름(없으면 빈 글)과, 프로젝트가 그 종류에 붙인 이름(Pset_WallCommon의 Reference) */
  type: string;
  reference: string;
  /** 켜(적힌 차례)의 재질과 두께(m — 읽지 못했으면 NaN). 켜로 적히지 않았으면 비었고, materials가 재질의 이름들이다 */
  layers: { name: string; word?: true; thick: number }[];
  materials: string[];
  said: WallSaid;
}
/** 벽의 형상. 좌표는 그 파일의 장면 좌표(m) */
export interface WallShape {
  /** 부피를 셈하지 못한 까닭(사전 열쇠). 있으면 형상이 없다 */
  why?: string;
  /** 입체마다의 삼각형(아홉 수씩)과, 개구부를 뚫기 전의 것(뚫지 않은 벽이면 없다). at을 더하면 장면 좌표다 */
  solids: Float64Array[];
  whole?: Float64Array[];
  at: [number, number, number];
  /** 곧은 벽의 두께 방향(단위 벡터). 굽거나 꺾인 벽이면 대신 두께와, 두께의 가운데를 따라 잰 길이 */
  n?: [number, number, number];
  bent?: { thick: number; long?: number };
  /** 첫 켜에서 끝 켜로 가는 방향과, 그것을 본 자리(벽의 두께 속). 켜의 자리를 정하지 못했으면 없다. either면 두께가 있는 켜는 어느 쪽에서 쌓아도 같고 두께가 없는 막이 어느 쪽인지는 모른다(121차) */
  way?: { p: [number, number, number]; d: [number, number, number]; either?: true };
}
export interface WallList {
  walls: (WallFact & { shape: WallShape })[];
  /** 커튼월의 수 */
  curtains: number;
  areaUnit: { symbol: string; toSI: number };
  volumeUnit: { symbol: string; toSI: number };
}
/** 기둥이나 보에 적힌 수량(86차 기둥 · 보 일람표 — m · m² · m³): 길이 · 단면의 넓이 · 가공과 개구부를 빼지 않은 부피 · 뺀 부피 */
export type FrameSaid = Partial<Record<'long' | 'area' | 'gross' | 'volume', number>>;
/** 기둥이나 보 하나에 적힌 것(src/ifc/model/frames.ts) */
export interface FrameFact {
  id: ExpressId;
  /** 보인지(아니면 기둥) */
  beam: boolean;
  /** 타입의 이름(없으면 빈 글)과, 프로젝트가 그 종류에 붙인 이름(Pset_ColumnCommon · Pset_BeamCommon의 Reference) */
  type: string;
  reference: string;
  materials: string[];
  said: FrameSaid;
}
/** 파일의 화폐(IfcMonetaryUnit — 없으면 빈 글)와, 요소마다 적힌 무게(kg). net이면 가공한 데를 뺀 것(NetWeight), 아니면 GrossWeight(99차 — src/ifc/model/density.ts). made는 공장이나 현장 밖에서 만든다고 적힌 요소(102차 — 「Pset_ConcreteElementGeneral」의 AssemblyPlace가 FACTORY나 OFFSITE) */
export interface Weights {
  currency: string;
  list: { id: ExpressId; kg: number; net: boolean }[];
  made: ExpressId[];
}
/** 부재를 축에 똑바로 자른 단면(m). 점들은 단면을 두른 네모의 왼쪽 아래에서 잰다: 보는 위가 모형의 위이고, 기둥은 긴 쪽이 위다 */
export interface FrameSection {
  /** 바깥 고리(반시계)와 구멍(시계). x, y의 차례 */
  loops: number[][];
  w: number;
  h: number;
  area: number;
  /** 도심을 지나는 가로 축과 세로 축에서 본 단면의 2차 모멘트(m⁴): 폭과 높이와 넓이가 같은 다른 꼴을 가린다 */
  ix: number;
  iy: number;
}
/** 기둥이나 보의 형상을 잰 것. 좌표는 그 파일의 장면 좌표(m) */
export interface FrameShape {
  /** 부피를 셈하지 못한 까닭(사전 열쇠). 있으면 형상이 없다 */
  why?: string;
  /** 입체마다의 삼각형(아홉 수씩 — 원을 성기게 나눈 것이라 겹친 데를 셈할 때만 쓴다). at을 더하면 장면 좌표다 */
  solids: Float64Array[];
  at: [number, number, number];
  /** 개구부를 뺀 부피와 빼지 않은 부피 */
  volume: number;
  gross: number;
  /** 축을 따라 잰 끝에서 끝까지의 길이. 축을 정할 수 없으면 길이도 단면도 없다 */
  long?: number;
  section?: FrameSection;
  /** 굽거나 꺾인 부재: 길이는 단면의 도심을 따라 잰 것(부피 ÷ 단면) */
  bent?: true;
  /** 단면이 길이를 따라 달라진다: section은 가장 큰 데고, 이것은 가장 작은 데의 폭과 높이(m)다 */
  varies?: [w: number, h: number];
  /** 끝을 비스듬히 잘랐거나, 파냈거나, 덧붙인 데가 있다: 길이 × 단면이 부피와 다르다 */
  cut?: true;
  /** 파일에 적힌 단면의 이름(ProfileName) */
  profile?: string;
}
export interface FrameList {
  frames: (FrameFact & { shape: FrameShape })[];
  /** 넣지 않은 다른 부재(IfcMember)의 수 */
  members: number;
  areaUnit: { symbol: string; toSI: number };
  volumeUnit: { symbol: string; toSI: number };
}
/** 바닥 · 지붕 · 천장에 적힌 수량(88차 종류표 — m · m² · m³): 두께 · 개구부를 빼지 않은 넓이 · 뺀 넓이 · 땅에 내려 본 넓이(지붕) · 뺀 부피 */
export type DeckSaid = Partial<Record<'thick' | 'gross' | 'net' | 'plan' | 'volume', number>>;
/** 바닥이나 지붕이나 천장 하나에 적힌 것(src/ifc/model/decks.ts) */
export interface DeckFact extends Pick<WallFact, 'id' | 'type' | 'reference' | 'layers' | 'materials'> {
  role: 'floor' | 'roof' | 'ceiling';
  cls: 'IfcSlab' | 'IfcRoof' | 'IfcCovering';
  said: DeckSaid;
  /** 적힌 물매(라디안 — Pset_SlabCommon의 PitchAngle, 115차). 지붕이 아닌 판의 0은 물매가 없다는 말이라 넣지 않는다 */
  pitch?: number;
}
/** 바닥이나 지붕이나 천장의 형상을 잰 것(src/app/deckgauge.ts). 좌표는 그 파일의 장면 좌표(m) */
export interface DeckShape {
  /** 형상이 없는 까닭(사전 열쇠) */
  why?: string;
  /** 입체마다의 삼각형(아홉 수씩). at을 더하면 장면 좌표다 */
  solids: Float64Array[];
  at: [number, number, number];
  /** 개구부를 뺀 부피. 닫혀 있지 않거나 입체끼리 겹치면 없다 */
  volume?: number;
  /** 고른 두께나, 고르지 않으면 가장 얇은 데와 두꺼운 데 */
  thick?: number;
  range?: [thin: number, thick: number];
  /** 면을 따라 잰 넓이: 개구부를 빼지 않은 것과 뺀 것 */
  gross?: number;
  net?: number;
  /** 그 면을 위에서 내려다본 넓이(개구부를 빼지 않은 것) */
  plan?: number;
  /** 기운 각(도)의 가장 작은 것과 큰 것. 평평하면 없다 */
  slope?: [number, number];
  /** 여러 면으로 꺾이거나 굽었다 */
  bent?: true;
  /** 두께는 고르지만 속이 비거나 파낸 데가 있어 넓이 × 두께가 부피와 다르다 */
  hollow?: true;
  /** 어느 켜가 위인지. 켜를 쌓는 쪽이 적혀 있지 않으면 없다 */
  top?: 'first' | 'last';
}
export interface DeckList {
  decks: (DeckFact & { shape: DeckShape })[];
  /** 지붕판으로 이룬 지붕(IfcRoof)에 적힌 수량과 그 지붕판들: 지붕판만 센다 */
  roofs: { said: DeckSaid; parts: ExpressId[] }[];
  /** 넣지 않은 것의 수: 계단이나 경사로를 이루는 바닥판, 바닥 · 지붕 · 천장이 아닌 마감(IfcCovering) */
  stairs: number;
  others: number;
  areaUnit: { symbol: string; toSI: number };
  volumeUnit: { symbol: string; toSI: number };
}
/** 계단이나 경사로에 적힌 것(92차 계단 상세도 — m): 단의 수 · 디딤판의 수 · 단 높이 · 단 너비 · 머리 위 높이 */
export type StairSaid = Partial<Record<'risers' | 'treads' | 'rise' | 'going' | 'head', number>>;
/** 계단이나 경사로, 또는 그것을 이루는 오르는 부분 하나(src/ifc/model/stairs.ts). up은 그것을 품은 가장 큰 계단이나 경사로(없으면 0) */
export interface StairFact {
  id: ExpressId;
  cls: 'IfcStair' | 'IfcRamp' | 'IfcStairFlight' | 'IfcRampFlight';
  name: string;
  up: ExpressId;
  said: StairSaid;
  /** 불이 났을 때 나가는 계단인지(96차 — FireExit). 적히지 않았으면 없다 */
  exit?: boolean;
}
/** 설비의 갈래(94차 설비 물량표): 배관 · 덕트 · 전선관과 케이블 트레이 · 케이블 · 갈래를 모르는 관 · 이음쇠 · 밸브와 기구와 장비 · 관을 덮은 보온과 피복 */
export type ServiceKind = 'pipe' | 'duct' | 'carrier' | 'cable' | 'flow' | 'fitting' | 'device' | 'cover';
/** 설비 하나에 적힌 것(src/ifc/model/services.ts — m · m²) */
export interface ServiceFact {
  id: ExpressId;
  kind: ServiceKind;
  /** IFC 클래스. IFC2X3의 IfcFlowSegment처럼 갈래가 없으면 타입에서 읽은 것이다 */
  cls: string;
  /** 종류(PredefinedType. USERDEFINED면 사용자가 적은 글, 없으면 빈 글)와 타입의 이름 */
  pre: string;
  type: string;
  materials: string[];
  /** 든 계통의 이름들(이름이 없는 계통은 빈 글). 아무 데도 적히지 않았으면 빈 줄이다 */
  systems: string[];
  /** 그 계통들이나 포트에 적힌 갈래(120차 — IfcDistributionSystemEnum의 이름. 적히지 않았으면 없다) */
  uses?: string[];
  /** 길이 · 바깥 겉넓이 · 바깥 지름 · 호칭 크기(지름, 또는 폭과 높이) */
  said: { long?: number; area?: number; outer?: number; nominal?: number[]; /** 물매(121차 — Gradient, 비) */ slope?: number; /** 적힌 관저의 높이(122차 — InvertElevation, m) */ invert?: number };
  /** 관(124차부터 송풍기와 공조기도)의 포트에 적힌 흐르는 쪽(121차): in은 그 포트로 관에 들어온다(SINK), out은 나간다(SOURCE). 둘 다거나 적히지 않은 포트는 없다. at은 포트가 놓인 자리(장면 m — 배치가 없거나 다른 포트와 한 자리면 없다), to는 그 포트와 이어진 요소들 */
  flows?: { way: 'in' | 'out'; port: ExpressId; at?: [number, number, number]; to: ExpressId[] }[];
  /** 끝 기기의 풍량과 쪽(124차): flow는 m³/s, by는 끝에 적힌 것(set)인지 포트에 적힌 것인지, bare는 단위가 적히지 않아 쓰지 않는 값, way는 내보내는지(supply) 빨아들이는지(back) */
  air?: { flow?: number; by?: 'set' | 'port'; bare?: number; way?: 'supply' | 'back' };
  /** 포트의 수와, 그 가운데 다른 포트와 이어진 수. 포트가 적혀 있지 않으면 없다 */
  ports?: [all: number, joined: number];
  /** 포트로 이어진 요소들과, 이것이 덮은 것 */
  mates?: ExpressId[];
  hosts?: ExpressId[];
}
/** 관의 단면: 원 · 네모 · 타원 덕트 · 속이 트였거나 여러 토막인 것(트레이) · 그 밖 */
export type RunForm = 'round' | 'rect' | 'oval' | 'open' | '';
/** 관이나 덕트나 보온 하나를 형상에서 잰 것(src/app/rungauge.ts — m) */
export interface ServiceShape {
  /** 재지 못한 까닭(사전 열쇠) */
  why?: string;
  form?: RunForm;
  /** 바깥의 폭과 높이(원이면 둘 다 지름. 곧게 선 것은 긴 쪽이 폭이다) */
  w?: number;
  h?: number;
  /** 바깥 둘레. 트인 단면에는 없다 */
  rim?: number;
  /** 속이 빈 것의 고른 두께 */
  wall?: number;
  /** 단면의 가운데를 따라 잰 길이와 두 끝(장면 좌표) */
  long?: number;
  ends?: [[number, number, number], [number, number, number]];
  /** 굽은 것: 길이는 굽은 선을 따라 잰 것이다 */
  bent?: true;
  /** 단면이 달라지는 것: 가장 작은 데의 폭과 높이 */
  varies?: [w: number, h: number];
  /** 속이 찬 상자라 어느 쪽이 길이인지 근거가 없다: 훨씬 긴 쪽으로 보았거나(long), 그런 쪽도 없다(none) */
  guess?: 'long' | 'none';
  /** 단면보다 짧은 속이 찬 상자라 파일이 단면을 민 쪽을 길이로 본 것 */
  short?: true;
}
export interface ServiceList {
  services: (ServiceFact & { shape?: ServiceShape })[];
  areaUnit: { symbol: string; toSI: number };
}
/** 아직 다 셈하지 못했다 — 같은 질의를 다시 보내면 이어서 셈한다(사이사이 다른 질의가 끼어든다) */
export interface Measuring {
  measured: number;
  of: number;
}

/** 파일에 적힌 방화의 값(106차 — src/ifc/model/fire.ts) */
export interface FireFacts {
  /** rating은 적힌 등급의 글, sound는 소리를 막는 값의 글(AcousticRating — 118차), line은 방화구획으로 쓰는 것인지(Compartmentation), damper는 방화 댐퍼, stop은 이름이 관통부의 채움인 것 */
  said: { id: ExpressId; rating?: string; sound?: string; line?: boolean; damper?: true; stop?: true }[];
  /** 벽에 뚫고 아무것도 끼우지 않은 개구부(host는 그 벽)와, 등급이나 보호한 것이라고 적힌 그 밖의 개구부(host가 0). points는 장면 좌표 m */
  holes: { id: ExpressId; host: ExpressId; rating?: string; guard?: boolean; points: number[] }[];
  /** 방화구획이라고 적힌 존(IfcZone — 107차)과 공간 구역(IfcSpatialZone — 108차)의 이름과 거기 든 방들. 방 하나는 한 번만 나온다 */
  zones: { name: string; rooms: ExpressId[] }[];
  /** 방을 가리키지 않아 어느 방의 것인지 모르는 방화구획의 공간 구역의 수 */
  blind?: number;
}
/** 천장에 달 수 있는 것들의 갈래(108차 천장도): 등 · 디퓨저와 그릴 · 스프링클러 · 감지기 · 점검구 · 그 밖의 기구 */
export type FixtureKind = 'light' | 'air' | 'sprinkler' | 'detector' | 'hatch' | 'etc';
/** 천장 밑이나 속을 지나가는 것들의 갈래(109차): 덕트 · 배관 · 케이블과 그 받침 · 갈래가 적히지 않은 것 */
export type RunKind = 'duct' | 'pipe' | 'cable' | 'run';
/** 천장에 달 수 있는 요소들(src/ifc/model/ceiling.ts)과 지나가는 것들. 정말 천장에 있는지는 형상으로 안다. name은 형식의 이름, 없으면 종류나 요소의 이름. of는 이것이 덮은 요소(보온) */
export interface FixtureFact {
  id: ExpressId;
  kind: FixtureKind | RunKind;
  name: string;
  /** 적힌 종류(PredefinedType — 114차: 기호를 고른다). 정하지 않은 것이면 없다 */
  pre?: string;
  of?: ExpressId;
}
/** 바닥과 지붕의 물을 받는 것(114차 — src/ifc/model/drains.ts). name은 형식의 이름, 없으면 요소의 이름. guess면 클래스가 아니라 이름으로 알아본 것이다 */
export interface DrainFact {
  id: ExpressId;
  name: string;
  guess?: true;
}
/** 준공 인수인계 장부(111차 — src/ifc/model/assets.ts)가 관리할 것의 갈래. etc는 무슨 설비인지 적히지 않은 것 */
export type AssetGroup = 'door' | 'window' | 'sanitary' | 'mech' | 'elec' | 'fire' | 'lift' | 'etc' | 'furniture';
/** 장부의 칸. 날은 적힌 글(IFC2X3의 달력의 날은 yyyy-mm-dd), 기간은 ISO 8601의 글(초로 적힌 것은 해나 달이나 날로 바꾼 것) */
export type AssetField = 'maker' | 'model' | 'article' | 'serial' | 'code' | 'installed' | 'running' | 'start' | 'end' | 'period' | 'contact' | 'life' | 'cycle';
/** 적힌 글: 하나하나에 적힌 것과 형식에 적힌 것 */
export interface AssetSaid {
  own?: string;
  type?: string;
}
export interface AssetDoc {
  name: string;
  url: string;
  type?: true;
}
export interface AssetFact {
  id: ExpressId;
  guid: string;
  /** IFC2X3처럼 요소가 갈래를 말하지 않으면 형식의 클래스에서 */
  cls: string;
  pre: string;
  group: AssetGroup;
  name: string;
  tag: string;
  type?: { guid: string; name: string };
  /** 파일의 관계에 적힌 방: 담긴 것(held)이나, 문과 창이면 방의 경계로 적힌 것(bound) */
  held?: ExpressId[];
  bound?: ExpressId[];
  systems: string[];
  said: Partial<Record<AssetField, AssetSaid>>;
  docs?: AssetDoc[];
}
/** 되풀이(112차 — IfcRecurrencePattern): 몇 단위마다, 달의 며칠들 · 요일들(1이 월요일) · 달들, 몇째 요일인지(음수는 끝에서), 몇 번 하고 마치는지 */
export interface AssetRepeat {
  unit: 'day' | 'week' | 'month' | 'year';
  every: number;
  days?: number[];
  weekdays?: number[];
  months?: number[];
  nth?: number;
  times?: number;
}
/** 파일에 적힌 유지 보수의 일(112차 — src/ifc/model/upkeep.ts). items는 장부에 드는 기기들, more는 장부에 없는 요소의 수. odd면 되풀이를 읽지 못했다 */
export interface AssetJob {
  guid: string;
  name: string;
  /** 위 일의 이름들(맨 위부터) */
  path?: string[];
  type: string;
  items: ExpressId[];
  more: number;
  start?: string;
  done?: string;
  every?: AssetRepeat;
  odd?: true;
}
/** 자산 대장의 줄(112차 — IfcAsset): 번호, 소유 · 사용 · 책임, 편입한 날, 값 넷(취득 · 지금 · 바꾸는 값 · 장부의 값) */
export interface AssetDeed {
  guid: string;
  name: string;
  number: string;
  owner?: string;
  user?: string;
  keeper?: string;
  since?: string;
  costs: [bought: number | null, now: number | null, anew: number | null, book: number | null];
  items: ExpressId[];
  more: number;
}
export interface AssetList {
  assets: AssetFact[];
  /** 방을 묶은 존(IfcZone)의 이름과 방들 */
  zones: { name: string; rooms: ExpressId[] }[];
  jobs: AssetJob[];
  deeds: AssetDeed[];
  /** 파일의 화폐(IfcMonetaryUnit). 자산이 없으면 빈 글 */
  currency: string;
}
/** 대지에 적힌 자리(112차 — src/ifc/model/place.ts): 북과 동이 +인 도. mixed면 도 · 분 · 초의 부호가 섞여 있어 첫 수의 부호를 따랐다 */
export interface SitePlace {
  name: string;
  lat?: number;
  lon?: number;
  mixed?: true;
}
/** 파일에 적힌 열의 값(104차 — src/ifc/model/thermal.ts): 재질마다의 열전도율(W/(m·K))과, 요소마다의 열관류율(W/(m²·K)) · 밖에 쓰는 것인지(IsExternal) */
export interface ThermalFacts {
  conductivity: { name: string; value: number }[];
  said: { id: ExpressId; u?: number; outer?: boolean }[];
  /** 재질마다의 습기 저항(공기의 몇 배인지 — 113차 결로 보기): 마를 때(0/50 %)와 습할 때(95/50 %)의 것 */
  vapour: { name: string; dry?: number; wet?: number }[];
}

/** 파일에 든 일 하나(102차 공정표 — src/ifc/model/tasks.ts). 날과 기간은 적힌 글 그대로다 */
export interface TaskFact {
  id: ExpressId;
  guid: string;
  name: string;
  /** 일의 번호(IFC4는 Identification, IFC2X3은 TaskId) */
  number: string;
  /** 위의 일들의 이름(맨 위부터) */
  path: string[];
  start?: string;
  end?: string;
  /** 실제로 시작하고 끝난 날 */
  realStart?: string;
  realEnd?: string;
  long?: string;
  milestone?: true;
  /** IfcTaskTypeEnum */
  type: string;
  /** 아래에 일을 거느린다 */
  whole?: true;
  /** 이어진 제품들(그룹이면 거기 든 것) */
  items: ExpressId[];
}
/** 앞선 일(from)과 뒤의 일(to). lag는 날(읽지 못했으면 null) */
export interface TaskLink {
  from: ExpressId;
  to: ExpressId;
  /** IfcSequenceEnum */
  type: string;
  lag?: number | null;
}
export interface TaskPlan {
  /** 공정표(IfcWorkSchedule)의 이름들 */
  schedules: string[];
  tasks: TaskFact[];
  links: TaskLink[];
  /** 달력(IfcWorkCalendar)들(103차) */
  calendars?: TaskCalendar[];
}
/** 파일에 든 달력 하나(103차). week는 쉬는 요일(0이 월요일), days는 쉬는 날들(적힌 글 그대로의 시작과 끝). odd면 이 앱이 읽지 못하는 되풀이가 섞여 있다 */
export interface TaskCalendar {
  name: string;
  week: number[];
  days: [from: string, to: string][];
  /** 되풀이 없이 날로 적은 일하는 때(104차 — 대체 근무) */
  work?: [from: string, to: string][];
  /** 이 달력을 따르는 일들: 바로 건 일과, 그 아래에서 제 달력이 없는 일(104차) */
  tasks?: ExpressId[];
  odd?: true;
}
/** 비워 둘 자리(121차)에 쓸 요소 하나: 형식 · 종류의 이름들과, 덮개면 덮은 것들 */
export interface StandFact {
  id: ExpressId;
  words: string[];
  hosts?: ExpressId[];
  /** 설비(IfcDistributionElement)면 참. 비워 둘 입체를 적었으면 own, 형식에만 적었으면 type(122차) */
  mep?: true;
  clear?: 'own' | 'type';
  /** 포트로 바로 이어진 요소들과, 엘리베이터에 적힌 칸의 안 치수(폭 · 깊이 · 높이 m — 123차) */
  joins?: ExpressId[];
  cabin?: { wide?: number; deep?: number; high?: number };
}
/** 요소에 적힌 비워 둘 입체(122차 — 표현 이름이 Clearance): 삼각형마다 아홉 수. origin을 더하면 장면의 m. 만들지 못했으면 parts가 비었다 */
export interface ClearShape {
  id: ExpressId;
  parts: { origin: [number, number, number]; positions: Float32Array; closed: boolean }[];
}
/** 요소의 틀의 세 축(장면의 방향 — 거울이면 왼손)과 형식의 열쇠(되풀이한 형상이나 타입 객체의 번호) */
export interface StandAxes {
  axes: [x: [number, number, number], y: [number, number, number], z: [number, number, number]];
  kind?: ExpressId;
}
