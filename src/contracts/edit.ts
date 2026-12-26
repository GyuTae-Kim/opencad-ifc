import type { CellChange } from './cells';
import type { ExpressId, ModelId } from './ids';

/** Part 21 인자 원문 그대로: "'벽-01'" · "IFCLABEL('x')" · "#12" · "$" · "(#1,#2)" */
export type RawArg = string;
export type EditOp =
  | { k: 'arg'; id: ExpressId; arg: number; before: RawArg; after: RawArg }
  | { k: 'create' | 'delete'; id: ExpressId; type: string; args: RawArg[] }
  | { k: 'header'; field: 'FILE_NAME' | 'FILE_DESCRIPTION'; before: RawArg[]; after: RawArg[] };
/** 함께 골랐지만 고치지 않은 대상과 까닭(36차). 이름은 EditError의 code와 같다: prop.kind · prop.choice · attr.missing · attr.required */
export interface Skipped { code: string; ids: ExpressId[] }
export interface Transaction { label: string; ops: EditOp[]; elements: ExpressId[]; skipped?: Skipped[] }
/**
 * of(36차): 값이 여럿인 속성 — enum은 고를 값이 정해진 IfcPropertyEnumeratedValue, list는 IfcPropertyListValue. 그때 value는 값들의 목록이고 type은 값 하나의 형.
 * range(37차)는 IfcPropertyBoundedValue — value는 [하한, 상한, 설정값](없는 값은 null, 설정값을 적을 수 없는 IFC2X3이면 둘)
 * table(38차)은 IfcPropertyTableValue — value는 줄마다 정의하는 값, 정의된 값을 이은 목록(짝수 개)이고 type은 앞 열, defined는 뒤 열의 형
 */
export interface PropInput { type: string /* IFCLABEL·IFCREAL·IFCLENGTHMEASURE… */; value: string | number | boolean | null | (string | number | null)[]; of?: 'enum' | 'list' | 'range' | 'table'; defined?: string }
export type EditCommand =
  /** set: 속성 칸에서 고른 세트의 번호 — 이름이 같은 세트가 여럿이어도 그 세트를 고친다(그 세트가 없는 대상은 이름으로 찾는다) */
  | { c: 'setProp'; targets: ExpressId[]; pset: string; prop: string; value: PropInput; scope: 'occurrence' | 'type'; set?: ExpressId }
  | { c: 'deleteProp'; targets: ExpressId[]; pset: string; prop: string }
  | { c: 'setAttr'; targets: ExpressId[]; attr: 'Name' | 'Description' | 'ObjectType' | 'Tag' | 'LongName'; value: string | null }
  | { c: 'classify'; targets: ExpressId[]; system: { name: string; edition?: string; source?: string }; ref: { identification: string; name?: string; location?: string } }
  | { c: 'unclassify'; targets: ExpressId[]; ref: ExpressId }
  /** 표에서 고친 속성들을 한 번에(105차 — src/ifc/write/cellwrite.ts) */
  | { c: 'cells'; targets: ExpressId[]; changes: CellChange[] }
  /** 방마다의 방화구획을 파일의 존으로(107차 — src/ifc/write/zonewrite.ts). name이 없으면 방화구획에서 뺀다 */
  | { c: 'zones'; targets: ExpressId[]; rooms: { id: ExpressId; name?: string }[] }
  /** 공정표의 일들을 파일의 일로(103차 — src/ifc/write/taskwrite.ts). 이 앱이 앞에 적은 것이 있으면 그것을 고친다. 날은 1970-01-01부터 센 수, made는 적는 날, rest.week의 0은 월요일 */
  | { c: 'schedule'; targets: ExpressId[]; name: string; made: number; tasks: TaskWrite[]; rest?: CalendarWrite; calendars?: CalendarWrite[] };
/** 파일에 적을 달력 하나(103차). work는 쉬는 요일이어도 일하는 날들(104차) */
export interface CalendarWrite {
  name: string;
  week: readonly number[];
  days: readonly (readonly [from: number, to: number])[];
  work?: readonly (readonly [from: number, to: number])[];
}
/** 파일에 적을 일 하나 */
export interface TaskWrite {
  /** 이 공정에서의 이름표. 일의 식별자로 적는다 */
  key: string;
  /** 파일에 이미 있는 일: 부재만 더 잇는다 */
  at?: ExpressId;
  name: string;
  start?: number;
  end?: number;
  /** 며칠 걸리는지. worked면 일하는 날로 센 것 */
  long?: number;
  worked?: true;
  point?: true;
  job: 'build' | 'remove' | 'none';
  before: { key: string; tie: 'FS' | 'SS' | 'FF' | 'SF'; lag?: number }[];
  items: ExpressId[];
  /** 이 일에 걸 달력의 이름(104차) */
  cal?: string;
  /** 실제로 시작한 날과 끝낸 날, 마친 몫(0 ~ 1), 그것을 본 날(110차 — 진도). 파일에 있는 일(at)에만 적는다 */
  real?: { from?: number; to?: number; share: number; seen: number };
}
export interface ChangeSummary {
  model: ModelId;
  label: string;
  elements: ExpressId[];
  dirty: boolean;
  undo?: string;
  redo?: string;
  /** 이 편집(되돌리기·다시 하기)으로 이름이 바뀐 개체와 새 이름(Name, 비었으면 LongName) — 바뀐 이름이 없으면 두지 않는다(25차) */
  names?: Map<ExpressId, string>;
  /** 이 고치기가 건너뛴 대상(되돌리기·다시 하기에는 없다) — 화면이 수와 까닭을 알린다 */
  skipped?: Skipped[];
}
export interface SaveReport { bytes: number; created: number; modified: number; deleted: number; problems: { code: string; id?: ExpressId; message: string }[]; ms: number }
