/**
 * 공식 EXPRESS 파일(.runtime/schema/, 저장소 밖)이 있을 때만 도는 사실 확인. 없으면 건너뛴다.
 * 생성 모듈이 아니라 원본을 바로 해석해 본다(생성기와 불러오기 둘 다 거친다).
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SchemaId } from '../../../src/contracts';
import { buildSchema, loadSchema, type IfcSchemaApi } from '../../../src/ifc/schema';
import { parseExpress, SOURCES, toCompact } from '../../../tools/schema/gen-schema.mjs';

const dir = fileURLToPath(new URL('../../../.runtime/schema/', import.meta.url));
const path = (id: SchemaId) => dir + SOURCES.find((s) => s.id === id)!.file;
const has = (id: SchemaId) => existsSync(path(id));
const cache = new Map<SchemaId, IfcSchemaApi>();
function real(id: SchemaId): IfcSchemaApi {
  let s = cache.get(id);
  if (!s) cache.set(id, (s = buildSchema(toCompact(parseExpress(readFileSync(path(id), 'latin1'), path(id)), { id }))));
  return s;
}
const abstractCount = (s: IfcSchemaApi) => s.table.abstract.reduce((n, a) => n + a, 0);
const attrNames = (s: IfcSchemaApi, n: string) => s.table.attrs[s.code(n)]!.map((a) => a.name);

describe.skipIf(!has('IFC4'))('공식 IFC4', () => {
  it('엔터티 776개(ABSTRACT 123개), 상속·판별 속성', () => {
    const s = real('IFC4');
    expect(s.table.names.length).toBe(776);
    expect(abstractCount(s)).toBe(123);
    expect(s.isSubtype(s.code('IFCWALLSTANDARDCASE'), s.code('IFCWALL'))).toBe(true);
    expect(attrNames(s, 'IFCCLASSIFICATIONREFERENCE')).toContain('Identification');
    expect(attrNames(s, 'IFCCARTESIANPOINTLIST3D')).toHaveLength(1);
    expect(s.derivedSlots(s.code('IFCGEOMETRICREPRESENTATIONSUBCONTEXT'))).toEqual([2, 3, 4, 5]);
    expect(s.derivedSlots(s.code('IFCSIUNIT'))).toEqual([0]);
    expect(s.derivedSlots(s.code('IFCORIENTEDEDGE'))).toEqual([0, 1]);
    expect(s.derivedSlots(s.code('IFCMIRROREDPROFILEDEF'))).toEqual([3]);
    expect(s.inverses(s.code('IFCWALL')).map((v) => v.name)).toContain('ContainedInStructure');
    expect(s.table.display[s.code('IFCWALLSTANDARDCASE')]).toBe('IfcWallStandardCase');
  });
});

describe.skipIf(!SOURCES.every((src) => has(src.id)))('생성 모듈(src/ifc/schema/generated)이 원본과 같다', () => {
  it.each(SOURCES.map((src) => src.id))('%s', async (id) => {
    const g = await loadSchema(id);
    const r = real(id);
    expect(g.table.names).toEqual(r.table.names);
    expect(g.table.display).toEqual(r.table.display);
    expect(Array.from(g.table.parent)).toEqual(Array.from(r.table.parent));
    expect(g.table.attrs).toEqual(r.table.attrs);
    for (let t = 0; t < g.table.names.length; t++) expect(g.derivedSlots(t)).toEqual(r.derivedSlots(t));
  });
});

describe.skipIf(!has('IFC2X3'))('공식 IFC2X3', () => {
  it('엔터티 653개, ItemReference', () => {
    const s = real('IFC2X3');
    expect(s.table.names.length).toBe(653);
    expect(s.isSubtype(s.code('IFCWALLSTANDARDCASE'), s.code('IFCWALL'))).toBe(true);
    expect(attrNames(s, 'IFCCLASSIFICATIONREFERENCE')).toContain('ItemReference');
    expect(attrNames(s, 'IFCCLASSIFICATIONREFERENCE')).not.toContain('Identification');
  });
});

describe.skipIf(!has('IFC4X3'))('공식 IFC4X3 ADD2', () => {
  it('엔터티 876개, IfcCartesianPointList3D 속성 2개', () => {
    const s = real('IFC4X3');
    expect(s.table.names.length).toBe(876);
    expect(s.isSubtype(s.code('IFCWALLSTANDARDCASE'), s.code('IFCWALL'))).toBe(true);
    expect(attrNames(s, 'IFCCARTESIANPOINTLIST3D')).toHaveLength(2);
  });
});
