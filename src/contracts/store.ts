import type { StepEntity, StepHeader, StepValue } from '../kernel/part21';
import type { AttrIndex, ExpressId, SchemaId, TypeCode } from './ids';
import type { SchemaApi } from './schema';

/** IFC 엔터티 저장소(src/ifc/parse가 구현). kernel StepFile 위에 스키마 형과 편집 덧층을 얹는다. 워커 안에서만 쓴다 */
export interface EntityStore {
  readonly schemaId: SchemaId;
  readonly schema: SchemaApi;
  readonly header: StepHeader;
  readonly count: number;
  readonly maxId: number;
  /** 파일이 끝까지 오지 않았다(잘린 파일) */
  readonly truncated: boolean;
  has(id: ExpressId): boolean;
  /** 알 수 없는 형이면 -1 */
  type(id: ExpressId): TypeCode;
  typeName(id: ExpressId): string;
  /** 하위형까지 본다 */
  isA(id: ExpressId, t: TypeCode | string): boolean;
  idsOf(t: TypeCode | string, subtypes?: boolean): Uint32Array;
  /** 편집 덧층을 먼저 본다 */
  get(id: ExpressId): StepEntity | undefined;
  attr(id: ExpressId, a: AttrIndex | string): StepValue | undefined;
  /** StepValue를 만들지 않고 인자 안의 #n만 훑는다 */
  forEachRef(id: ExpressId, cb: (ref: ExpressId, arg: number) => void): void;
  /** 원본 바이트 범위(편집으로 새로 만든 것은 null) */
  rawSpan(id: ExpressId): readonly [number, number] | null;
  /** 맨 바깥 인자들의 [시작, 끝] 쌍 */
  argSpans(id: ExpressId): Uint32Array | null;
  /** IfcRoot의 GlobalId(0번 인자) */
  guid(id: ExpressId): string | null;
  /** 없으면 0 */
  byGuid(g: string): ExpressId;
  /** 관계 역참조: 관계 엔터티의 RelatedObjects/RelatingX에서 대상 → 관계 id */
  relationsOf(id: ExpressId, relType?: TypeCode | string): readonly ExpressId[];
}
