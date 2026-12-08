import { describe, expect, it } from 'vitest';
import { derivedSlots, inverses, loadSchema, SchemaError, schemaIdFromHeader } from '../../../src/ifc/schema';
import ifc4Generated from '../../../src/ifc/schema/generated/ifc4';
import { miniSchema } from '../parse/helpers';

describe('스키마 조회기(손으로 쓴 작은 IFC4·IFC2X3 표)', () => {
  const s4 = miniSchema('IFC4');
  const s2 = miniSchema('IFC2X3');

  it('상속: IfcWallStandardCase ⊂ IfcWall, IfcProject는 IFC4에서 IfcContext·IFC2X3에서 IfcObject 아래', () => {
    expect(s4.isSubtype(s4.code('IFCWALLSTANDARDCASE'), s4.code('IFCWALL'))).toBe(true);
    expect(s4.isSubtype(s4.code('IFCWALL'), s4.code('IFCWALLSTANDARDCASE'))).toBe(false);
    expect(s4.isSubtype(s4.code('IfcProject'), s4.code('IfcContext'))).toBe(true);
    expect(s4.isSubtype(s4.code('IfcProject'), s4.code('IfcObject'))).toBe(false);
    expect(s2.isSubtype(s2.code('IfcProject'), s2.code('IfcObject'))).toBe(true);
    expect(s2.code('IfcContext')).toBe(-1);
  });

  it('판마다 다른 속성: 분류 참조 ItemReference(IFC2X3)·Identification(IFC4), RelatedObjects는 같은 칸', () => {
    expect(s2.attrIndex(s2.code('IFCCLASSIFICATIONREFERENCE'), 'ItemReference')).toBe(1);
    expect(s2.attrIndex(s2.code('IFCCLASSIFICATIONREFERENCE'), 'Identification')).toBe(-1);
    expect(s4.attrIndex(s4.code('IFCCLASSIFICATIONREFERENCE'), 'Identification')).toBe(1);
    expect(s4.attrIndex(s4.code('IFCRELDEFINESBYPROPERTIES'), 'RelatedObjects')).toBe(4);
    expect(s2.attrIndex(s2.code('IFCRELDEFINESBYPROPERTIES'), 'RelatedObjects')).toBe(4);
    expect(s2.table.attrs[s2.code('IFCRELDEFINESBYPROPERTIES')]!.map((a) => a.name)).toEqual([
      'GlobalId',
      'OwnerHistory',
      'Name',
      'Description',
      'RelatedObjects',
      'RelatingPropertyDefinition',
    ]);
    expect(s4.table.attrs[s4.code('IFCOWNERHISTORY')]![3]!.optional).toBe(true);
    expect(s2.table.attrs[s2.code('IFCOWNERHISTORY')]![3]!.optional).toBe(false);
  });

  it('파생으로 재선언된 칸: 하위 문맥·SI 단위·방향 모서리·대칭 단면', () => {
    const sub = s4.code('IFCGEOMETRICREPRESENTATIONSUBCONTEXT');
    expect(s4.table.attrs[sub]!.length).toBe(10);
    expect(s4.derivedSlots(sub)).toEqual([2, 3, 4, 5]);
    expect(s4.derivedSlots(s4.code('IFCGEOMETRICREPRESENTATIONCONTEXT'))).toEqual([]);
    expect(s4.derivedSlots(s4.code('IFCSIUNIT'))).toEqual([0]);
    expect(s4.derivedSlots(s4.code('IFCORIENTEDEDGE'))).toEqual([0, 1]);
    expect(s4.derivedSlots(s4.code('IFCMIRROREDPROFILEDEF'))).toEqual([3]);
    // 따로 내보낸 도우미도 같은 답
    expect(derivedSlots(s4, s4.code('IFCSIUNIT'))).toEqual([0]);
    expect(derivedSlots({ ...s4, derivedSlots: undefined } as never, 0)).toEqual([]);
  });

  it('역속성은 상위형에서 물려받는다', () => {
    const wall = s4.code('IFCWALL');
    const names = inverses(s4, wall).map((v) => v.name);
    expect(names).toEqual(expect.arrayContaining(['IsDecomposedBy', 'Decomposes', 'HasAssociations', 'IsTypedBy', 'IsDefinedBy', 'ContainedInStructure']));
    const c = inverses(s4, wall).find((v) => v.name === 'ContainedInStructure')!;
    expect(c).toMatchObject({ owner: s4.code('IFCELEMENT'), source: s4.code('IFCRELCONTAINEDINSPATIALSTRUCTURE'), attr: 'RelatedElements', attrIndex: 4, aggregate: 'set', min: 0, max: 1 });
    expect(inverses(s2, s2.code('IFCOBJECT')).find((v) => v.name === 'IsDefinedBy')).toMatchObject({ attrIndex: 4, max: -1 });
  });

  it('정의형 표: 모음 정의형은 원소 기본형, 엔터티 모음 정의형은 빠지고 definedType으로', () => {
    expect(s4.table.defined.get('IFCPOSITIVERATIOMEASURE')).toBe('REAL');
    expect(s4.table.defined.get('IFCCOMPOUNDPLANEANGLEMEASURE')).toBe('INTEGER');
    expect(s4.table.defined.has('IFCPROPERTYSETDEFINITIONSET')).toBe(false);
    expect(s4.definedType('IfcPropertySetDefinitionSet')).toEqual({ k: 'set', min: 1, max: -1, of: { k: 'entity', name: 'IFCPROPERTYSETDEFINITION' } });
    expect(s4.table.id).toBe('IFC4');
    expect(s4.release).toBe('IFC4 mini');
  });
});

describe('FILE_SCHEMA → 판', () => {
  it('받는 이름과 경고', () => {
    expect(schemaIdFromHeader(['IFC2X3'])).toEqual({ id: 'IFC2X3' });
    expect(schemaIdFromHeader(['ifc2x3_tc1'])).toEqual({ id: 'IFC2X3' });
    expect(schemaIdFromHeader(['IFC4'])).toEqual({ id: 'IFC4' });
    expect(schemaIdFromHeader([' IFC4 { 1 0 }'])).toEqual({ id: 'IFC4' });
    expect(schemaIdFromHeader(['IFC4_ADD2'])).toEqual({ id: 'IFC4' });
    for (const n of ['IFC4X3', 'IFC4X3_ADD1', 'IFC4X3_ADD2', 'IFC4X3_TC1', 'IFC4X3_RC1', 'IFC4X3_RC4', 'Ifc4x3_add2']) expect(schemaIdFromHeader([n])).toEqual({ id: 'IFC4X3' });
    for (const n of ['IFC4X1', 'IFC4X2', 'IFC4X2_BIM']) {
      const r = schemaIdFromHeader([n]);
      expect(r.id).toBe('IFC4X3');
      expect(r.warning).toContain(n.split('_')[0]);
    }
    // 여럿이면 처음 알아본 것
    expect(schemaIdFromHeader(['AP242', 'IFC2X3']).id).toBe('IFC2X3');
    const none = schemaIdFromHeader([]);
    expect(none.id).toBe('IFC4');
    expect(none.warning).toContain('FILE_SCHEMA');
  });

  it('모르는 이름은 SchemaError(unsupported)', () => {
    expect(() => schemaIdFromHeader(['IFC2X2_FINAL'])).toThrow(SchemaError);
    try {
      schemaIdFromHeader(['AUTOMOTIVE_DESIGN']);
    } catch (e) {
      expect((e as SchemaError).code).toBe('unsupported');
      expect((e as Error).message).toContain('AUTOMOTIVE_DESIGN');
    }
  });
});

describe('loadSchema', () => {
  it('생성 표가 자리 표시면 알기 쉬운 오류(unavailable), 만들어졌으면 IFC4 표', async () => {
    if (ifc4Generated === null) {
      await expect(loadSchema('IFC4')).rejects.toMatchObject({ code: 'unavailable', message: expect.stringContaining('npm run gen:schema') });
      // 실패는 캐시하지 않는다
      await expect(loadSchema('IFC4')).rejects.toBeInstanceOf(SchemaError);
    } else {
      const s = await loadSchema('IFC4');
      expect(s.table.id).toBe('IFC4');
      expect(await loadSchema('IFC4')).toBe(s);
      expect(s.isSubtype(s.code('IFCWALLSTANDARDCASE'), s.code('IFCWALL'))).toBe(true);
    }
  });
});
