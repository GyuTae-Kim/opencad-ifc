/** 식별자 형식. 화면·워커·IFC 계층이 함께 쓴다. 바꾸려면 리드 리뷰를 거친다(contracts v1). */
export type ExpressId = number;
export type ModelId = number;
/** 스키마 표 안의 엔터티 번호(SchemaTable.names의 첨자) */
export type TypeCode = number;
/** 상속을 펼친 속성 목록에서의 번호(0부터) */
export type AttrIndex = number;
export type SchemaId = 'IFC2X3' | 'IFC4' | 'IFC4X3';
/** 화면의 Mesh3d.id는 `${model}:${id}` */
export interface EntityRef { model: ModelId; id: ExpressId }
/** 0~1 범위 RGBA */
export type Rgba = [number, number, number, number];
