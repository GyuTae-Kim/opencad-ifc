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
/** 더하면서 바뀌거나 빠지는 것과 그 수 */
export interface MergeNote {
  code:
    /** 새로 지은 GlobalId(of: 그 가운데 대지·건물·층·실) */
    | 'guid'
    /** 요소의 GlobalId가 모두 앞 파일에 있다(같은 파일일 수 있다) */
    | 'same'
    /** 자리를 옮겨 적은 맨 위 배치 */
    | 'moved'
    /** 배치가 없어 옮긴 높이를 싣지 못하는 층 */
    | 'storey'
    /** 처음 연 파일의 단위로 바꿔 적은 길이 수(detail: 단위 기호 「m → mm」) */
    | 'length'
    /** 단위를 적지 않은 넓이·밀도 같은 값. 길이 단위가 달라도 SI로 보고 그대로 둔다 */
    | 'silent'
    /** 단위를 따로 적은 속성·수량 */
    | 'unit'
    /** 처음 연 파일의 프로젝트에 더한 형상 문맥 */
    | 'context'
    /** 빠진 지도 좌표 변환 */
    | 'map'
    /** 프로젝트에만 붙어 함께 빠진 속성·분류 */
    | 'project'
    /** 없는 개체를 가리키던 참조(그대로 둔다) */
    | 'missing';
  n: number;
  of?: number;
  detail?: string;
}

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
  /** 번호를 옮긴 문장들(write일 때만) */
  blob?: Blob;
}
export type MergeStep =
  | { do: 'base' }
  | { do: 'part'; base: MergeBase; seat: MergeSeat; write: boolean }
  /** 처음 연 파일의 바이트 사이에 조각들을 끼운 파일(MergedFile) */
  | { do: 'file'; base: MergeBase; blobs: Blob[]; zip: boolean };
/** 다 합친 파일과 다시 읽어 확인한 결과 */
export interface MergedFile {
  blob: Blob;
  /** 더한 개체 수 */
  added: number;
  problems: SaveReport['problems'];
}
