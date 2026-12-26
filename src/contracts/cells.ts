import type { ExpressId } from './ids';

/** 속성 표(105차)의 열이 가리키는 것: 요소의 글자 속성, 보기만 하는 것(클래스 · 층 · 형식), 분류 체계의 코드, 세트의 속성이나 수량 */
export type CellPath = { attr: string } | { info: 'cls' | 'storey' | 'type' } | { system: string } | { set: string; prop: string };
/** 칸에 넣는 꼴. list는 글의 목록, nums는 수의 목록, read는 보기만 하는 열 */
export type CellKind = 'text' | 'int' | 'num' | 'bool' | 'logic' | 'enum' | 'list' | 'nums' | 'range' | 'read';
/** 고를 값의 목록(IfcPropertyEnumeration) 하나 */
export interface CellChoices {
  ref: ExpressId;
  of: { label: string; value: string | number }[];
}
export interface CellColumn {
  path: CellPath;
  kind: CellKind;
  /** 값의 형(IFCLABEL…)과, 수면 단위의 기호. 요소마다 다르면 가장 많은 것이고, 다른 요소의 수는 이 단위로 바꿔 준다 */
  type?: string;
  unit?: string;
  /** 고를 값의 목록들(요소마다 다른 목록을 따를 수 있다 — Cell.e가 몇째인지) */
  lists?: CellChoices[];
  /** 이 속성이 있는 요소의 수 */
  count: number;
  /** 없던 요소에 새로 더할 때, 이 열의 수를 파일의 기본 단위로: 곱하고 더할 수 */
  base?: [number, number];
}
/** 받은 표의 머리글에 적힌 것: 이름(세트.속성)과 형과 단위. 열의 형과 단위는 이것을 따른다: 그 사이 파일이나 고른 요소가 달라져 가장 많은 단위가 바뀌어도 표의 수는 적힌 단위의 것이다 */
export interface CellSaid {
  name: string;
  /** 어디까지가 세트의 이름인지. 없으면 파일에 있는 세트의 이름으로 가르고, 그것도 없으면 첫 점에서 나눈다 */
  set?: string;
  /** 분류의 열이면 그 체계의 이름 */
  system?: string;
  /** 보기만 하는 클래스 · 층 · 형식의 열(이름은 낸 화면의 언어다) */
  info?: true;
  kind?: CellKind;
  type?: string;
  unit?: string;
}
/** 요소 하나의 칸. 속성이 아예 없으면 칸이 null이다 */
export interface Cell {
  /** 글(목록과 열거는 「; 」로 이은 것, 범위는 「하한 ~ 상한」) · 수 · 참거짓(알 수 없음은 'U'). 값이 비었으면 null */
  v: string | number | boolean | null;
  /** 값이 적힌 세트(분류면 참조)와, 형식에서 물려받았으면 그 형식 */
  at?: ExpressId;
  from?: ExpressId;
  /** 그 세트를 함께 쓰는 개체의 수(둘부터) */
  n?: number;
  /** 열과 다른 꼴과 형, 이 열의 수를 제 단위로 바꿀 때 곱하고 더할 수, 몇째 고를 값 목록인지 */
  kind?: CellKind;
  type?: string;
  k?: [number, number];
  e?: number;
  /** 고칠 수 없는 칸 */
  lock?: true;
}
export interface CellRow {
  id: ExpressId;
  cells: (Cell | null)[];
}
/** 표에서 고친 것 하나(값마다). ids의 at은 요소마다 그 값이 적힌 세트나 분류 참조(없으면 0) */
export interface CellChange {
  path: Exclude<CellPath, { info: string }>;
  /** 속성이면 값의 형과 꼴. 비우면 value가 null */
  value: string | number | boolean | null | (string | number | null)[];
  type?: string;
  of?: 'enum' | 'list' | 'range';
  /** 새로 더하는 열거 속성이 따를 목록 */
  ref?: ExpressId;
  ids: ExpressId[];
  at: ExpressId[];
}
