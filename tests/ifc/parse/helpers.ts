/** parse 시험 도우미: 손으로 쓴 작은 EXPRESS(tests/ifc/schema/fixtures)로 만든 스키마와 IFC 글 만들기 */
import { readFileSync } from 'node:fs';
import type { SchemaId } from '../../../src/contracts';
import { buildSchema, type IfcSchemaApi } from '../../../src/ifc/schema';
import { parseExpress, toCompact } from '../../../tools/schema/gen-schema.mjs';

export const fixture = (name: string): string => readFileSync(new URL(`../schema/fixtures/${name}`, import.meta.url), 'utf8');

const IFC4_TEXT = fixture('ifc4-mini.exp');
/** IFC4X3 차이 하나: IfcCartesianPointList3D에 TagList가 붙는다 */
const IFC4X3_TEXT = IFC4_TEXT.replace(
  'CoordList : LIST [1:?] OF LIST [3:3] OF IfcLengthMeasure;',
  'CoordList : LIST [1:?] OF LIST [3:3] OF IfcLengthMeasure;\n  TagList : OPTIONAL LIST [1:?] OF IfcLabel;',
);
const TEXTS: Record<SchemaId, () => string> = { IFC2X3: () => fixture('ifc2x3-mini.exp'), IFC4: () => IFC4_TEXT, IFC4X3: () => IFC4X3_TEXT };

const cache = new Map<SchemaId, IfcSchemaApi>();
export function miniSchema(id: SchemaId): IfcSchemaApi {
  let s = cache.get(id);
  if (!s) cache.set(id, (s = buildSchema(toCompact(parseExpress(TEXTS[id](), `${id}-mini.exp`), { id, release: `${id} mini` }))));
  return s;
}
export const loadMini = async (id: SchemaId): Promise<IfcSchemaApi> => miniSchema(id);

export const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Part 21 글 하나(FILE_SCHEMA와 DATA 문장들) */
export function ifcText(schema: string, data: string, name = 'test.ifc'): string {
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('${name}','2026-12-08T10:00:00',('tester'),('lab'),'hand','hand-written','');
FILE_SCHEMA(('${schema}'));
ENDSEC;
DATA;
${data.trim()}
ENDSEC;
END-ISO-10303-21;
`;
}

/** 여러 Uint8Array 잇기 */
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
