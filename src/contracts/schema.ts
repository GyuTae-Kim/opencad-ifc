import type { AttrIndex, SchemaId, TypeCode } from './ids';

/** 생성된 스키마 표(src/ifc/schema)의 런타임 모양. 엔터티 이름은 대문자(IFCWALL) */
export interface SchemaTable {
  id: SchemaId;
  /** TypeCode → 대문자 엔터티 이름 */
  names: readonly string[];
  /** TypeCode → 화면에 보일 원래 표기(IfcWall). EXPRESS의 대소문자 그대로 */
  display: readonly string[];
  /** TypeCode → 상위형 TypeCode(-1 = 없음) */
  parent: Int16Array;
  /** TypeCode → 1이면 ABSTRACT */
  abstract: Uint8Array;
  /** TypeCode → 상속을 펼친 명시 속성(상위형 것부터, Part 21 인자 순서와 같다) */
  attrs: readonly (readonly AttrDef[])[];
  /** 정의형(TYPE x = REAL 등) → 기본형 */
  defined: ReadonlyMap<string, BaseType>;
  /** 열거형 이름 → 값(대문자) */
  enums: ReadonlyMap<string, readonly string[]>;
  /** SELECT 형 이름 → 고를 수 있는 형 이름 */
  selects: ReadonlyMap<string, readonly string[]>;
}
export interface AttrDef { name: string; type: AttrType; optional: boolean }
export type BaseType = 'STRING' | 'REAL' | 'INTEGER' | 'NUMBER' | 'BOOLEAN' | 'LOGICAL' | 'BINARY';
export type AttrType =
  | { k: 'base'; base: BaseType }
  | { k: 'defined' | 'entity' | 'select' | 'enum'; name: string }
  | { k: 'list' | 'set' | 'array'; of: AttrType; min: number; max: number };
/** 스키마 조회 도우미(src/ifc/schema가 구현) */
export interface SchemaApi {
  table: SchemaTable;
  code(name: string): TypeCode;               // 없으면 -1, 대소문자 무시
  isSubtype(t: TypeCode, of: TypeCode): boolean;
  attrIndex(t: TypeCode, name: string): AttrIndex; // 없으면 -1
  subtypes(t: TypeCode): readonly TypeCode[];  // 자신 포함
}
