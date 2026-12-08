/** gen-schema.mjs의 형식 선언(시험이 TypeScript에서 가져다 쓴다) */
import type { CompactSchema } from '../../src/ifc/schema/compact';

export type ExpressAttrType =
  | { k: 'base'; base: string }
  | { k: 'named'; name: string }
  | { k: 'agg'; agg: 'L' | 'S' | 'B' | 'A'; min: number; max: number; of: ExpressAttrType };

export interface ExpressEntity {
  kind: 'entity';
  name: string;
  line: number;
  abstract: boolean;
  supers: string[];
  attrs: { name: string; optional: boolean; type: ExpressAttrType }[];
  redecl: { entity: string; attr: string; derived: boolean; optional?: boolean; type?: ExpressAttrType }[];
  inverses: { name: string; redeclares?: string; agg: 'L' | 'S' | 'B' | null; min: number; max: number; source: string; attr: string }[];
}

export type ExpressType =
  | { kind: 'defined'; name: string; line: number; type: ExpressAttrType }
  | { kind: 'enum'; name: string; line: number; values: string[] }
  | { kind: 'select'; name: string; line: number; items: string[] };

export interface ExpressModel {
  name: string;
  entities: Map<string, ExpressEntity>;
  types: Map<string, ExpressType>;
}

export interface SchemaSource {
  id: 'IFC2X3' | 'IFC4' | 'IFC4X3';
  file: string;
  out: string;
  release: string;
  url: string;
}

export const SOURCES: readonly SchemaSource[];
export function parseExpress(text: string, file?: string): ExpressModel;
export function toCompact(model: ExpressModel, meta: { id: CompactSchema['id']; release?: string; source?: string }): CompactSchema;
export function emitModule(compact: CompactSchema, meta?: { file?: string; url?: string; sha256?: string }): string;
export function generate(opts?: {
  inputDir?: string;
  outDir?: string;
  log?: (s: string) => void;
}): { id: string; out: string; entities: number; abstract: number }[];
