import type { SaveReport } from './edit';
import type { ExpressId } from './ids';

/**
 * 겹친 파일들을 처음 연 파일에 더해 IFC 하나로 저장하기(58차 — src/ifc/write/merge.ts). 파일마다 워커가 따로라 처음 연 파일의 사실(MergeBase)을
 * 화면이 받아 더할 파일의 워커에 넘기고, 거기서 번호를 옮긴 조각(MergePart.blob)을 받아 처음 연 파일의 워커가 끼워 쓴다
 */

/** 더할 수 없는 까닭. detail은 파일의 글(스키마 이름·단위 기호·클래스) */
export interface MergeStop {
  code:
    /** 잘렸거나 읽지 못한 문장이 있다 */
    | 'broken'
    /** 한 번호를 두 번 적었다 */
    | 'twice'
    /** IfcProject가 하나가 아니다 */
    | 'project'
    /** 프로젝트를 가리키는 자리를 옮길 줄 모른다 */
    | 'projectUse'
    | 'schema'
    /** 길이의 단위가 다르고, 다음 셋 가운데 하나라 바꿔 적을 수 없다(59차) */
    | 'length'
    /** 길이의 단위가 미터로 얼마인지 파일에 다 적혀 있지 않다 */
    | 'metre'
    /** 정식 판이 아닌 스키마라 어느 자리가 길이인지 알 수 없다 */
    | 'draft'
    /** 길이로 바꿔 적어야 하는지 가릴 수 없는 수가 있다(detail: 클래스와 속성) */
    | 'unclear'
    /** 길이가 아닌 단위가 다르고, 따로 적을 자리도 없다 */
    | 'unit'
    /** 형상 문맥마다 좌표계(WorldCoordinateSystem)가 달라 한 번에 옮길 수 없다 */
    | 'wcs'
    /** 옮겨 넣을 수 없는 배치(선형 배치, 격자 없는 격자 배치, 순환) */
    | 'placement'
    /** 돌리면 뜻이 달라지는 구조 해석 */
    | 'load'
    /** 번호가 32비트를 넘는다 */
    | 'ids';
  n?: number;
  detail?: string;
}
/** 묶을 수 있는 공간 구조. 바깥 것부터다(63차) */
export type MergeRank = 'site' | 'building' | 'storey';
/** 더하면서 바뀌거나 빠지는 것과 그 수. group·apart로 시작하는 것은 층의 말이고, on이 있으면 건물·대지의 말이다(63차) */
export interface MergeNote {
  on?: 'hall';
  code:
    /** 새로 지은 GlobalId(of: 그 가운데 대지·건물·층·실) */
    | 'guid'
    /** 요소의 GlobalId가 모두 앞 파일에 있다(같은 파일일 수 있다) */
    | 'same'
    /** 자리를 옮겨 적은 맨 위 배치 */
    | 'moved'
    /** 위아래로 옮긴 파일에서, 배치가 없어 옮긴 자리를 배치로 적는 건물(65차) */
    | 'liftHall'
    /** 위아래로 옮긴 파일에서, 건물 없이 붙어 있어 옮긴 만큼 Elevation을 다시 적는 층(65차). detail은 이름과 두 값 */
    | 'liftRise'
    /** 건물 없이 붙어 있고 층 높이를 요소가 싣고 있어, 다시 열면 층 목록의 높이가 달리 읽히는 층(앞에 담은 층도). detail은 이름과 두 높이(65차) */
    | 'storey'
    /** 처음 연 파일의 단위로 바꿔 적은 길이 수(detail: 단위 기호 「m → mm」) */
    | 'length'
    /** 단위를 적지 않은 넓이·밀도 같은 값. 길이 단위가 달라도 SI로 보고 그대로 둔다 */
    | 'silent'
    /** 단위를 따로 적은 속성·수량 */
    | 'unit'
    /** 길이의 단위가 다른데 형이 길이가 아니라 그대로 두는 속성의 수와 글 치수(60차. detail: 그 파일의 길이 단위) */
    | 'plain'
    /** 처음 연 파일의 프로젝트에 더한 형상 문맥 */
    | 'context'
    /** 빠진 지도 좌표 변환 */
    | 'map'
    /** 프로젝트에만 붙어 함께 빠진 속성·분류 */
    | 'project'
    /** 없는 개체를 가리키던 참조(그대로 둔다) */
    | 'missing'
    /** 파일 머리에 적혔지만 남지 않는 작성자·조직·프로그램(60차. detail: 적힌 글) */
    | 'head'
    /** 같은 층 묶기(60차 — write/storeys.ts): 앞 파일의 층에 묶은 층(of: 따로 두는 층). 둘 다 0이면 층이 없는 파일이다 */
    | 'group'
    /** 층을 따로 두는 까닭(MergeApart)마다의 수. detail은 층의 이름들 */
    | MergeApart
    /** 건물의 이름이 다른데 묶은 층(대지의 이름이 다른데 묶은 건물). detail은 두 이름 */
    | 'groupHouse'
    /** 이름과 높이로 묶은 것이 아니라 사람이 짝지은 층(61차. 'group'의 수에도 든다) */
    | 'groupPick'
    /** 바닥 높이가 5 mm 넘게 다르거나 모르는 층에 묶는 층(61차). detail은 이름과 두 높이. 건물·대지는 놓인 자리이고 detail은 떨어진 거리다 */
    | 'groupLevel'
    /** 건물에 든 층을 어느 건물에도 들지 않은 층에 묶은 것(61차). detail은 층의 이름들 */
    | 'groupBare'
    /** 묶어서 층 목록의 높이가 달라지는 남은 층(61차). detail은 이름과 두 높이 */
    | 'groupShift'
    /** 건물이 묶여, Elevation을 남는 건물의 높이에서 잰 값으로 다시 적는 남은 층(63차). detail은 이름과 두 값 */
    | 'groupRise'
    /** 묶은 층에 같은 이름의 것이 이미 있고 내용이 달라 빼는 속성·수량 세트와 재질. detail은 세트의 이름들 */
    | 'groupSet'
    /** 설명·긴 이름·Elevation·종류처럼 층에 적힌 것이 묶은 층과 달라 빠지는 층. detail은 층의 이름들 */
    | 'groupText'
    /** 요소의 자리를 지키려고 묶은 층의 배치에서 다시 적은 배치 */
    | 'groupSeat'
    /** 층이 모두 묶여 비는 건물(건물이 모두 묶여 비는 대지). detail은 그 이름들 */
    | 'groupEmpty'
    /** 이름과 내용이 모두 같아 앞 파일의 것을 쓰는 재질·분류·도면층(65차 — write/same.ts. per: MergeKin의 차례대로) */
    | 'one'
    /** 이름은 같은데 내용이 달라 따로 두는 것(kin마다 한 줄. unlike: 이름과 다른 칸들, 앞의 몇 개) */
    | 'oneApart'
    /** 이름이 없어 견주지 않는 재질·분류·도면층 */
    | 'oneBlank'
    /** 내용은 같지만 옮길 줄 모르는 것이 가리켜 따로 두는 것. detail은 그 이름들 */
    | 'oneHeld';
  n: number;
  of?: number;
  detail?: string;
  per?: number[];
  kin?: MergeKin;
  unlike?: [name: string, fields: MergeField[]][];
}
/** 하나로 할 수 있는 것의 갈래(65차): 재질, 재질의 켜·단면·구성·목록, 분류(체계·항목·표기), 도면층 */
export type MergeKin = 'material' | 'build' | 'class' | 'sheet';
/** 이름이 같은 둘의 내용이 다른 칸 */
export type MergeField =
  /** 이름의 빈칸·대소문자·적은 꼴 */
  | 'name'
  /** 클래스(보임이 든 도면층과 아닌 도면층) */
  | 'type'
  | 'text'
  | 'category'
  | 'props'
  | 'look'
  /** 재질에 단 분류와 바깥 참조 */
  | 'class'
  /** 다른 재질과의 관계, 승인, 제약 */
  | 'links'
  /** 켜·구성의 수, 차례, 재질, 두께, 통기, 단면, 비율, 이름과 설명 */
  | 'count'
  | 'order'
  | 'stuff'
  | 'thick'
  | 'vent'
  | 'profile'
  | 'share'
  | 'said'
  /** 분류의 출처, 판과 날짜, 체계나 상위 항목, 부호, 항목의 이름 */
  | 'source'
  | 'edition'
  | 'parent'
  | 'code'
  | 'title'
  /** 도면층의 식별자, 켜짐·얼림·잠금, 스타일 */
  | 'ident'
  | 'shown'
  | 'style'
  | 'else';
/** 앞에 담은 재질·분류·도면층 하나의 이름과 내용(65차). 내용이 같은 것은 처음 것만 있다 */
export interface MergeSame {
  /** 견줄 클래스(보임이 든 도면층은 도면층과 한 갈래다) */
  kind: string;
  /** 다른 것의 내용에서 이것을 가리키는 글. 파일이 달라도 겹치지 않는다 */
  key: string;
  id: ExpressId;
  name: string;
  /** 칸마다의 글. 켜·구성이 있으면 그것마다 한 줄씩 */
  facets: [MergeField, string][];
  parts?: [MergeField, string][][];
}
/** 끝에 다시 적을 도면층(65차): 처음 연 파일의 것은 더할 항목만, 더한 파일의 것은 문장까지 */
export interface MergeSheet {
  id: ExpressId;
  lots: ExpressId[][];
  /** AssignedItems의 앞과 뒤 */
  head?: Uint8Array;
  tail?: Uint8Array;
}
/** 층(건물·대지)을 묶지 않고 따로 두는 까닭 */
export type MergeApart =
  /** 앞 파일에 이름이 같은 층이 없다 */
  | 'apartNew'
  /** 이름은 같은데 높이가 다르다(건물·대지는 놓인 자리) */
  | 'apartLevel'
  /** 놓인 높이는 같은데 적힌 높이(Elevation)가 다르다(건물·대지는 적힌 기준 높이와 위도·경도) */
  | 'apartSaid'
  /** 이름과 높이가 같은 층이 한쪽에 둘 이상이다 */
  | 'apartTwice'
  /** 이름이 없다 */
  | 'apartBlank'
  /** 어느 한쪽의 높이를 알 수 없다(배치도 Elevation도 없거나, 배치를 셈할 수 없다) */
  | 'apartHigh'
  /** 층 안의 층이거나, 프로젝트에 이어지지 않았거나, CompositionType(부분·복합)이 다르다 */
  | 'apartPart'
  /** 이름이 다른 건물의 층이거나, 앞 파일의 층만 건물에 들어 있지 않다 */
  | 'apartHouse'
  /** 층에 제 형상이 있다 */
  | 'apartShape'
  /** 옮겨도 되는지 모르는 관계가 가리킨다(detail: 층의 이름과 클래스) */
  | 'apartLink'
  /** 저절로 맞는 짝이 있지만 사람이 묶지 않기로 골랐다(63차) */
  | 'apartPick';

/** 모형에 적힌 단위 하나(kind는 LENGTHUNIT 등) */
export interface MergeUnit {
  kind: string;
  type: string;
  symbol: string;
  toSI: number;
  offset: number;
  /** 파일에 적혀 있는지(길이는 미터로 얼마인지까지). 아니면 SI로 본 것이다 */
  stated: boolean;
}
/** 프로젝트의 형상 문맥 하나. wcs는 WorldCoordinateSystem의 행렬(파일 단위, 열 우선) */
export interface MergeContext {
  id: ExpressId;
  key: string;
  flat: boolean;
  wcs: number[];
  /** 하위 문맥 [같은 것인지 가리는 글, 번호] */
  subs: [string, ExpressId][];
}
/** 같은 층(건물·대지)인지 견줄 것 */
export interface MergeLevel {
  /** 견줄 이름(앞뒤 빈칸과 대소문자를 턴 것) */
  name: string;
  /** CompositionType('-' 층 안의 층, '?' 프로젝트에 이어지지 않은 층) */
  kind: string;
  /** 층 바닥의 높이와 적힌 높이(건물 + Elevation, 없으면 NaN). m. 건물·대지는 배치의 높이와 적힌 기준 높이다 */
  z: number;
  said: number;
  /** 든 건물의 견줄 이름('' 이름이 없음, null 건물이 없음). 건물이면 든 대지의 것이다 */
  house: string | null;
  /** 든 건물(대지)의 열쇠(MergePlace.from의 맨 앞). 그것이 묶였으면 남는 것의 열쇠이고, 없으면 빈 글 */
  hall: string;
  /** 건물·대지(63차): 놓인 평면의 자리(m, 모르면 NaN)와, 적힌 위도·경도(초, 적지 않았으면 NaN) */
  spot?: [x: number, y: number];
  geo?: [latitude: number, longitude: number];
}
/** 앞에 담은 층·건물·대지나 묶을 것 하나(60차 — write/storeys.ts) */
export interface MergePlace extends MergeLevel {
  rank: MergeRank;
  id: ExpressId;
  /** 이것이 된 층들의 열쇠 `<파일>#<그 파일의 번호>`(61차). 맨 앞이 제 것이다. 파일의 차례나 합친 번호가 달라져도 같다 */
  from: string[];
  /** 적힌 이름과 든 건물(대지)의 적힌 이름 */
  label: string;
  houseName: string;
  /** 사람이 이것에 묶은 것들(61차). 뒤에 오는 파일의 층이 그것과 이름·높이가 같으면 이 층에 묶는다 */
  also?: MergeLevel[];
  /** 합친 파일에서 층 목록의 높이를 다시 셈할 것(61차): 배치의 높이(없으면 NaN), Elevation(m), 든 건물의 높이, 그 건물에 든 IfcFacilityPart의 높이들, 바깥 층들 */
  own: number;
  rise: number;
  ground: number;
  parts: number[];
  inside: ExpressId[];
  /** 배치(없으면 0)와 그 행렬(처음 연 파일의 단위) */
  seat: ExpressId;
  at: number[];
  /** 붙어 있는 속성·수량 세트와 재질의 이름과 내용 */
  sets: [string, string][];
  /** 설명·형식 글·긴 이름과, 건물·대지의 주소·기준 높이·위경도(write/storeys.ts TEXTS의 차례) */
  texts: string[];
}
/** 앞에 담은 것: 처음 연 파일에서 시작해 파일을 더할 때마다 자란다 */
export interface MergeBase {
  stops: MergeStop[];
  schema: string;
  project: ExpressId;
  /** 다음에 쓸 번호 */
  next: number;
  newline: string;
  /** GlobalId들(파일마다 줄바꿈으로 이은 글 하나) */
  guids: string[];
  units: MergeUnit[];
  contexts: MergeContext[];
  /** 파일에 하나만 있어야 하는 것(IfcApplication·IfcPropertyEnumeration — UNIQUE 규칙) [내용, 번호] */
  twins: [string, ExpressId][];
  /** 개체 수와 없는 개체를 가리키는 참조 수(다 쓴 뒤 맞춰 본다) */
  entities: number;
  missing: number;
  /** 처음 연 파일의 프로젝트에 더할 형상 문맥 */
  added: ExpressId[];
  /** 묶을 것들과, 앞에 담은 층·건물·대지들. 묶을 때만 있다(60·63차) */
  join?: readonly MergeRank[];
  places?: MergePlace[];
  /** 묶지 않을 때, 앞에 담은 층 가운데 건물 없이 붙은 것들. 합친 파일에서는 한데 읽힌다(65차) */
  free?: MergePlace[];
  /** 같은 재질·분류·도면층을 하나로 할 때만 있다(65차) */
  same?: MergeSame[];
  sheets?: MergeSheet[];
}
/** 이름과 높이로 묶이지 않아 사람이 앞의 층과 짝지을 수 있는 층(61차). 건물과 대지는 저절로 묶인 것도 든다(63차) */
export interface MergeLoose {
  rank: MergeRank;
  id: ExpressId;
  name: string;
  /** 바닥 높이(m, 모르면 NaN). 건물·대지는 spot과 함께 놓인 자리다 */
  z: number;
  spot?: [x: number, y: number];
  /** 이름과 자리가 같아 권하는 것이 있다(63차). 사람이 고르지 않으면 그것에 묶는다 */
  auto?: boolean;
  /** 구조 때문에 짝지을 수 없는 까닭: 층 안의 층, 프로젝트에 이어지지 않은 층, 제 형상이 있는 층, 옮길 줄 모르는 관계(detail: 클래스들) */
  stuck?: 'inner' | 'loose' | 'shape' | 'link';
  detail?: string;
  /** 묶은 층의 열쇠(MergePlace.from의 맨 앞) */
  to?: string;
  /** 고른 층과는 묶을 수 없다: 두 층을 서로 잇거나 나눌 수 없는 관계의 클래스들 */
  failed?: string;
  /** 사람이 고르지 않았으면 저절로 묶였을 것의 열쇠(64차). 고른 것과 같으면 없다 */
  rival?: string;
}
/** 판이 바뀐 파일에서도 같은 것을 알아보는 데 쓰는 층·건물·대지 하나의 사실(64차 — app/mergepast.ts) */
export interface MergeFace {
  rank: MergeRank;
  id: ExpressId;
  /** 없거나 읽을 수 없으면 빈 글 */
  guid: string;
  name: string;
  /** 그 파일의 모형 좌표(m, 모르면 NaN): 층은 [바닥 높이], 건물·대지는 놓인 점 [x, y, z] */
  at: number[];
  /** 든 건물(건물이면 대지)의 이름 */
  house: string;
}
export interface MergeFaces {
  /** IfcProject의 GlobalId */
  project: string;
  faces: MergeFace[];
}
/** 모형 좌표(m)에서 더할 파일을 놓을 자리: X = R(x) + at */
export interface MergeSeat {
  c: number;
  s: number;
  at: [number, number, number];
}
/** 파일 하나를 더한 결과. stops가 있으면 더하지 않았고 base는 받은 그대로다 */
export interface MergePart {
  stops: MergeStop[];
  notes: MergeNote[];
  base: MergeBase;
  /** 묶을 때만(61차) */
  loose?: MergeLoose[];
  /** 번호를 옮긴 문장들(write일 때만) */
  blob?: Blob;
}
export type MergeStep =
  /** join의 것을 묶는다: 이름과 높이가 같은 층(60차), 이름과 자리가 같은 건물·대지(63차). same이면 이름과 내용이 모두 같은 재질·분류·도면층을 하나로 한다(65차) */
  | { do: 'base'; join?: readonly MergeRank[]; same?: boolean }
  /** file은 층의 열쇠에 적을 파일의 이름표(없으면 조각마다 다른 것), picks는 사람이 고른 짝 [이 파일의 층, 앞에 담은 층의 열쇠](61차). 열쇠가 빈 글이면 묶지 않기로 고른 것이다(63차). 묶지 않으면 보지 않는다 */
  | { do: 'part'; base: MergeBase; seat: MergeSeat; write: boolean; file?: string; picks?: (readonly [ExpressId, string])[] }
  /** 그 파일의 층·건물·대지(MergeFaces) */
  | { do: 'faces' }
  /** 처음 연 파일의 바이트 사이에 조각들을 끼운 파일(MergedFile) */
  | { do: 'file'; base: MergeBase; blobs: Blob[]; zip: boolean };
/** 다 합친 파일과 다시 읽어 확인한 결과 */
export interface MergedFile {
  blob: Blob;
  /** 더한 개체 수 */
  added: number;
  problems: SaveReport['problems'];
}
