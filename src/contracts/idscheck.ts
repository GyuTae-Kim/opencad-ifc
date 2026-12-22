/** IDS 검사(40차): 읽은 .ids 파일의 꼴과 모델 워커가 내는 판정. 파일 읽기는 src/app/idsfile.ts, 셈은 src/ifc/ids, 화면은 src/app/idsview.ts */
import type { ExpressId } from './ids';

/** 값 조건(idsValue): 낱 값(one) 하나이거나, 제한(base와 나머지 칸)들. 제한은 갈래끼리는 모두, 한 갈래(목록·패턴) 안에서는 하나라도 맞아야 한다 */
export interface IdsValue {
  one?: string;
  /** 제한의 바탕 형(string·double·integer·boolean·date …) */
  base?: string;
  enums?: string[];
  patterns?: string[];
  /** 범위의 끝: 적힌 글과, 그 값을 포함하는지 */
  min?: [text: string, inclusive: boolean];
  max?: [text: string, inclusive: boolean];
  length?: number;
  minLength?: number;
  maxLength?: number;
  /** 이 앱이 모르는 제한의 이름 */
  other?: string;
}

export interface IdsEntity {
  name: IdsValue;
  predefined?: IdsValue;
}

/** 조건 하나(여섯 갈래). broken은 읽었지만 셈할 수 없는 것 */
export type IdsFacet =
  | ({ k: 'entity' } & IdsEntity)
  | { k: 'attribute'; name: IdsValue; value?: IdsValue }
  | { k: 'property'; set: IdsValue; name: IdsValue; type?: string; value?: IdsValue }
  | { k: 'classification'; system: IdsValue; value?: IdsValue }
  | { k: 'material'; value?: IdsValue }
  | { k: 'partOf'; relation?: string; entity: IdsEntity }
  | { k: 'broken'; why: IdsTroubleKind; detail: string };

export type IdsMust = 'required' | 'optional' | 'prohibited';
/** 요구 하나: 조건과 지켜야 하는 정도, 파일에 적힌 지시 글 */
export type IdsNeed = IdsFacet & { must: IdsMust; note?: string };

/**
 * 셈하지 못한 까닭: 꼭 있어야 할 칸이 없음 · 정하지 않은 값 · 대문자가 아닌 클래스 이름 · 옮길 수 없는 패턴 · 모르는 제한 · 수가 아닌 범위 끝 ·
 * 실수에 건 패턴 · 글이 아닌 값에 건 글자 수 · 대상 조건이 하나도 없음
 */
export type IdsTroubleKind = 'missing' | 'setting' | 'case' | 'pattern' | 'restriction' | 'bound' | 'realPattern' | 'length' | 'everything';
/** 셈하지 못한 것: 요구의 차례(대상 조건이면 -1), 까닭, 적힌 글 */
export type IdsTrouble = [need: number, why: IdsTroubleKind, detail: string];

export interface IdsSpec {
  name: string;
  /** 이 요구를 대는 IFC 판(파일에 적힌 글 — IFC4X3_ADD2) */
  versions: string[];
  identifier?: string;
  description?: string;
  instructions?: string;
  /** 요구 묶음에 적힌 설명 */
  wants?: string;
  /** 대상이 있어야 하는 정도: required = 하나는 있어야 함, prohibited = 있으면 안 됨 */
  occurs: IdsMust;
  applies: IdsFacet[];
  needs: IdsNeed[];
  /** 읽으면서 찾은, 셈할 수 없게 하는 것 */
  troubles: IdsTrouble[];
}

export interface IdsFile {
  title: string;
  version?: string;
  description?: string;
  author?: string;
  date?: string;
  purpose?: string;
  milestone?: string;
  specs: IdsSpec[];
}

/** 대상 후보(형으로만 추린 것) */
export interface IdsCandidates {
  ids: Uint32Array;
  troubles: IdsTrouble[];
  /** 이 스키마에 없는 클래스 이름들 */
  strange: string[];
}

/**
 * 어긋난 까닭: 클래스 · 미리 정한 형식 · (속성이나 세트의 속성이) 없음 · 비어 있음 · 값이 다름 · 속성 세트 없음 · 자료형이 다름 · IDS가 다루지 않는 속성 꼴 ·
 * 분류 없음 · 분류 체계가 다름 · 분류 번호가 다름 · 재질 없음 · 속한 것 없음 · 속한 것이 다름 · 있으면 안 되는 것이 있음
 */
export type IdsWhy = 'class' | 'predefined' | 'none' | 'empty' | 'value' | 'noSet' | 'type' | 'kind' | 'noClassification' | 'system' | 'code' | 'noMaterial' | 'noWhole' | 'whole' | 'present';
/** 어긋난 요구: 요구의 차례, 까닭, 파일에 적힌 것 */
export type IdsMiss = [need: number, why: IdsWhy, detail: string];

export interface IdsRow {
  id: ExpressId;
  guid: string;
  name: string;
  cls: string;
  misses: IdsMiss[];
}

export interface IdsChecked {
  /** 대상 조건에 맞은 것 */
  applied: Uint32Array;
  /** 하나라도 어긋난 것(대상이 있으면 안 되는 요구에서는 대상 모두) */
  rows: IdsRow[];
  /** 셈하다 만난, 셈할 수 없는 것 */
  troubles: IdsTrouble[];
  /** 값이 UNKNOWN인데 적힌 값으로 본 대상 수 */
  unknown: number;
}
