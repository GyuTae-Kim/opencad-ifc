/** contracts v1 — 모듈 사이 경계 형식. src/ifc/* · src/worker · src/app이 함께 쓴다. 바꾸려면 리드 리뷰 */
export type * from './ids';
export type * from './schema';
export type * from './store';
export type * from './model';
export type * from './geometry';
export type * from './edit';
export type * from './protocol';
export type * from './compare';
export type * from './quantity';
export type * from './idscheck';
export type * from './merge';
export type * from './cells';
export type { TieData } from './clash';
export { TIE, TIED } from './clash';
export { AIR_LAYER, NO_CUT, NO_MATERIAL, NO_PLATE, NO_SHAPE, SHAPE_NAMES, UNNAMED_LAYER } from './quantity';
export { TREE_HAS_GEOMETRY, TREE_OPENING, TREE_SPACE, TREE_SPATIAL } from './model';
