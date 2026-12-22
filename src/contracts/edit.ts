import type { ExpressId, ModelId } from './ids';

/** Part 21 인자 원문 그대로: "'벽-01'" · "IFCLABEL('x')" · "#12" · "$" · "(#1,#2)" */
export type RawArg = string;
export type EditOp =
  | { k: 'arg'; id: ExpressId; arg: number; before: RawArg; after: RawArg }
  | { k: 'create' | 'delete'; id: ExpressId; type: string; args: RawArg[] }
  | { k: 'header'; field: 'FILE_NAME' | 'FILE_DESCRIPTION'; before: RawArg[]; after: RawArg[] };
export interface Transaction { label: string; ops: EditOp[]; elements: ExpressId[] }
export interface PropInput { type: string /* IFCLABEL·IFCREAL·IFCLENGTHMEASURE… */; value: string | number | boolean | null }
export type EditCommand =
  /** set: 속성 칸에서 고른 세트의 번호 — 이름이 같은 세트가 여럿이어도 그 세트를 고친다(그 세트가 없는 대상은 이름으로 찾는다) */
  | { c: 'setProp'; targets: ExpressId[]; pset: string; prop: string; value: PropInput; scope: 'occurrence' | 'type'; set?: ExpressId }
  | { c: 'deleteProp'; targets: ExpressId[]; pset: string; prop: string }
  | { c: 'setAttr'; targets: ExpressId[]; attr: 'Name' | 'Description' | 'ObjectType' | 'Tag' | 'LongName'; value: string | null }
  | { c: 'classify'; targets: ExpressId[]; system: { name: string; edition?: string; source?: string }; ref: { identification: string; name?: string; location?: string } }
  | { c: 'unclassify'; targets: ExpressId[]; ref: ExpressId };
export interface ChangeSummary {
  model: ModelId;
  label: string;
  elements: ExpressId[];
  dirty: boolean;
  undo?: string;
  redo?: string;
  /** 이 편집(되돌리기·다시 하기)으로 이름이 바뀐 개체와 새 이름(Name, 비었으면 LongName) — 바뀐 이름이 없으면 두지 않는다(25차) */
  names?: Map<ExpressId, string>;
}
export interface SaveReport { bytes: number; created: number; modified: number; deleted: number; problems: { code: string; id?: ExpressId; message: string }[]; ms: number }
