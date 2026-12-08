import type { SchemaId } from '../../contracts';

/**
 * 생성 스키마 표(generated/*.ts)의 압축 꼴. tools/schema/gen-schema.mjs가 쓰고 index.ts buildSchema가 펼친다.
 *
 * 이름은 스키마에 선언된 대소문자 그대로(IfcWall) 담고, 불러올 때 대문자 표를 만든다.
 *
 * 형 부호(type code):
 * - 기본형: `REAL` `INTEGER` `NUMBER` `BOOLEAN` `LOGICAL` `BINARY` `STRING`
 * - 이름: 정의형·열거형·SELECT·엔터티 이름(`IfcLabel`)
 * - 모음: `L[1,?]` `S[0,?]` `B[1,?]` `A[1,3]`(LIST·SET·BAG·ARRAY, 상한 `?` = 없음) 뒤에 원소 형 — 중첩 가능(`L[2,?]L[2,?]IfcCartesianPoint`)
 *
 * 엔터티 줄 `[이름, 상위형 번호(-1 = 없음), 1 = ABSTRACT, 자기 속성, 재선언?, 역속성?]`
 * - 자기 속성: `;`로 이은 `이름:형` — 선택(OPTIONAL)이면 `이름?:형`
 * - 재선언: `;`로 이은 `*상위.속성`(파생으로 바뀐 칸 — Part 21이 `*`를 쓴다) 또는 `=상위.속성[?]:형`(형을 좁힌 명시 재선언)
 * - 역속성: `;`로 이은 `이름:[모음 범위]원천엔터티.원천속성`(모음 없이 원천만 있으면 하나)
 */
export interface CompactSchema {
  id: SchemaId;
  /** 판 이름(IFC4 ADD2 TC1 등) */
  release: string;
  /** 원본 주소 */
  source?: string;
  /** 정의형 [이름, 밑형 부호] */
  defined: readonly (readonly [string, string])[];
  /** 열거형 [이름, 값들(대문자, 쉼표로 이음)] */
  enums: readonly (readonly [string, string])[];
  /** SELECT [이름, 고를 수 있는 형 이름들(쉼표로 이음)] */
  selects: readonly (readonly [string, string])[];
  entities: readonly CompactEntity[];
}

export type CompactEntity = readonly [name: string, parent: number, abstract: number, attrs: string, redeclared?: string, inverses?: string];
