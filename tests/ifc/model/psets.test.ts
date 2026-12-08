import { describe, expect, it } from 'vitest';
import { ATTRIBUTES_SET_NAME, elementInfo, materialOf, propEntry } from '../../../src/ifc/model';
import { ifc2x3, ifc4, prop, set } from './helpers';

describe('속성 패널(IFC4)', () => {
  const s = ifc4();

  it('기본 속성: GlobalId·Name(중국어 해독)·Tag·PredefinedType, 편집 가능 표시', () => {
    const info = elementInfo(s, 300, undefined, 7);
    expect(info.ref).toEqual({ model: 7, id: 300 });
    expect(info.guid).toBe('0000000000000000000300');
    expect(info.cls).toBe('IfcWall');
    expect(info.name).toBe('墙-01');
    const attrs = info.sets[0]!;
    expect(attrs.kind).toBe('attributes');
    expect(attrs.name).toBe(ATTRIBUTES_SET_NAME);
    expect(prop(attrs, 'GlobalId')!.value).toEqual({ k: 'text', v: '0000000000000000000300' });
    expect(prop(attrs, 'GlobalId')!.editable).toBe(false);
    expect(prop(attrs, 'Name')!.value).toEqual({ k: 'text', v: '墙-01' });
    expect(prop(attrs, 'Name')!.editable).toBe(true);
    expect(prop(attrs, 'Tag')!.value).toEqual({ k: 'text', v: 'W1' });
    expect(prop(attrs, 'PredefinedType')!.value).toEqual({ k: 'enum', v: ['STANDARD'] });
    // 비어 있어도 편집할 수 있는 속성은 보인다, 연결 속성(OwnerHistory·Representation)은 숨긴다
    expect(prop(attrs, 'Description')!.value).toEqual({ k: 'none' });
    expect(prop(attrs, 'OwnerHistory')).toBeUndefined();
    expect(prop(attrs, 'Representation')).toBeUndefined();
  });

  it('타입·담은 공간', () => {
    const info = elementInfo(s, 300);
    expect(info.type).toEqual({ id: 500, name: 'Basic Wall 200', cls: 'IfcWallType' });
    expect(info.container).toEqual({ id: 130, name: 'Level 1' });
  });

  it('타입 Pset 물려받기와 요소 쪽 덮어쓰기', () => {
    const info = elementInfo(s, 300);
    const occ = set(info, 'Pset_WallCommon', 'occurrence')!;
    expect(occ.kind).toBe('pset');
    expect(occ.sharedBy).toBe(1);
    expect(prop(occ, 'IsExternal')!.value).toEqual({ k: 'bool', v: true });
    expect(prop(occ, 'IsExternal')!.editable).toBe(true);
    expect(prop(occ, 'IsExternal')!.valueType).toBe('IFCBOOLEAN');
    const typ = set(info, 'Pset_WallCommon', 'type')!;
    expect(typ.sharedBy).toBe(3);
    expect(prop(typ, 'IsExternal')).toBeUndefined(); // 요소가 덮었다
    expect(prop(typ, 'FireRating')!.value).toEqual({ k: 'text', v: '1h' });
    expect(prop(typ, 'ThermalTransmittance')!.value).toEqual({ k: 'num', v: 0.35, unit: 'W/(m²·K)' });
    // 덮지 않은 벽은 타입 값 그대로
    const other = elementInfo(s, 301);
    expect(set(other, 'Pset_WallCommon', 'occurrence')).toBeUndefined();
    expect(prop(set(other, 'Pset_WallCommon', 'type'), 'IsExternal')!.value).toEqual({ k: 'bool', v: false });
    // 실효 값 조회
    expect(propEntry(s, 300, 'pset_wallcommon', 'isexternal')!.bool).toBe(true);
    expect(propEntry(s, 301, 'Pset_WallCommon', 'IsExternal')!.bool).toBe(false);
    expect(propEntry(s, 301, '*', 'FireRating')!.label).toBe('1h');
  });

  it('Qto 단위: 모형 단위와 따로 붙은 단위', () => {
    const q = set(elementInfo(s, 300), 'Qto_WallBaseQuantities')!;
    expect(q.kind).toBe('qto');
    expect(prop(q, 'Length')!.value).toEqual({ k: 'num', v: 5000, unit: 'mm' });
    expect(prop(q, 'NetSideArea')!.value).toEqual({ k: 'num', v: 15, unit: 'm²' });
    expect(prop(q, 'NetVolume')!.value).toEqual({ k: 'num', v: 3, unit: 'm³' });
    expect(prop(q, 'NetVolume')!.valueType).toBe('IFCVOLUMEMEASURE');
    expect(prop(q, 'NetVolume')!.editable).toBe(false);
    const q3 = set(elementInfo(s, 302), 'Qto_WallBaseQuantities')!;
    expect(prop(q3, 'NetVolume')!.value).toEqual({ k: 'num', v: 1.2e9, unit: 'mm³' });
    expect(propEntry(s, 302, 'Qto_WallBaseQuantities', 'NetVolume')!.norm).toBeCloseTo(1.2, 9);
    const door = set(elementInfo(s, 310), 'Qto_DoorBaseQuantities')!;
    expect(prop(door, 'Count')!.value).toEqual({ k: 'num', v: 1 });
    expect(prop(door, 'GrossWeight')!.value).toEqual({ k: 'num', v: 35, unit: 'kg' });
    expect(prop(door, 'InstallTime')!.value).toEqual({ k: 'num', v: 3600, unit: 's' });
  });

  it('여러 속성 꼴: 열거·범위·목록·표·참조·복합·단위 붙은 값', () => {
    const info = elementInfo(s, 310);
    const c = set(info, 'Custom_Props')!;
    expect(prop(c, 'Finish')!.value).toEqual({ k: 'enum', v: ['Painted', 'Oak'] });
    expect(prop(c, 'OperatingTemp')!.value).toEqual({ k: 'range', lower: 253.15, upper: 313.15, unit: 'K' });
    expect(prop(c, 'Sizes')!.value).toEqual({
      k: 'list',
      v: [
        { k: 'num', v: 800, unit: 'mm' },
        { k: 'num', v: 900, unit: 'mm' },
      ],
    });
    expect(prop(c, 'Curve')!.value).toEqual({
      k: 'list',
      v: [
        { k: 'list', v: [{ k: 'num', v: 0 }, { k: 'num', v: 10 }] },
        { k: 'list', v: [{ k: 'num', v: 1 }, { k: 'num', v: 20 }] },
      ],
    });
    expect(prop(c, 'Material')!.value).toEqual({ k: 'ref', id: 700, label: 'Concrete' });
    expect(prop(c, 'Hardware.Handle')!.value).toEqual({ k: 'text', v: 'Lever' });
    expect(prop(c, 'Hardware.Weight')!.value).toEqual({ k: 'num', v: 1.5, unit: 'kg' });
    expect(prop(c, 'Width')!.value).toEqual({ k: 'num', v: 0.9, unit: 'm' });
    expect(propEntry(s, 310, 'Custom_Props', 'Width')!.norm).toBeCloseTo(900, 9);
    // 기본 속성의 측정 값에도 단위
    expect(prop(info.sets[0], 'OverallHeight')!.value).toEqual({ k: 'num', v: 2100, unit: 'mm' });
  });

  it('재질: 층 세트(두께), 타입에서 물려받기, 단일·구성·단면 세트', () => {
    const wall = set(elementInfo(s, 300), 'Basic Wall 200')!;
    expect(wall.kind).toBe('material');
    expect(wall.source).toBe('occurrence');
    expect(wall.sharedBy).toBe(2);
    expect(wall.props.map((p) => [p.name, p.value])).toEqual([
      ['Concrete', { k: 'num', v: 150, unit: 'mm' }],
      ['Insulation', { k: 'num', v: 50, unit: 'mm' }],
    ]);
    expect(wall.props[0]!.description).toBe('Core');
    expect(materialOf(s, 300)!.thickness).toBe(200);
    const inherited = materialOf(s, 302)!;
    expect(inherited.source).toBe('type');
    expect(inherited.name).toBe('Basic Wall 200');
    expect(set(elementInfo(s, 302), 'Basic Wall 200', 'type')).toBeDefined();
    const slab = set(elementInfo(s, 320), 'Concrete')!;
    expect(prop(slab, 'Category')!.value).toEqual({ k: 'text', v: 'Concrete' });
    const door = set(elementInfo(s, 310), 'Door Set')!;
    expect(door.props.map((p) => [p.name, p.value, p.description])).toEqual([
      ['Frame', { k: 'num', v: 0.3 }, 'Oak'],
      ['Panel', { k: 'num', v: 0.7 }, 'Concrete'],
    ]);
    const beam = set(elementInfo(s, 360), 'Beam Set')!;
    expect(beam.props.map((p) => [p.name, p.value])).toEqual([['Steel', { k: 'text', v: 'R200x400' }]]);
  });

  it('분류: 요소와 타입, 체계 이름은 IfcClassification에서', () => {
    const info = elementInfo(s, 300);
    const cls = info.sets.filter((x) => x.kind === 'classification');
    expect(cls.map((c) => [c.name, c.source, prop(c, 'Identification')!.value])).toEqual([
      ['Uniclass 2015', 'occurrence', { k: 'text', v: 'EF_25_10' }],
      ['Uniclass 2015', 'type', { k: 'text', v: 'Ss_25_10_30' }],
    ]);
    expect(cls[0]!.id).toBe(801);
    expect(cls[0]!.sharedBy).toBe(2);
  });

  it('타입 객체를 고르면 HasPropertySets와 타입 재질·분류가 자기 것', () => {
    const info = elementInfo(s, 500);
    expect(info.cls).toBe('IfcWallType');
    expect(info.type).toBeUndefined();
    const p = set(info, 'Pset_WallCommon', 'occurrence')!;
    expect(p.props.map((x) => x.name)).toEqual(['IsExternal', 'FireRating', 'ThermalTransmittance', 'LoadBearing']);
    expect(set(info, 'Basic Wall 200', 'occurrence')!.kind).toBe('material');
    expect(prop(info.sets.find((x) => x.kind === 'classification'), 'Identification')!.value).toEqual({ k: 'text', v: 'Ss_25_10_30' });
  });

  it('세트 순서: 기본 속성 → Pset → Qto → 재질 → 분류', () => {
    const kinds = elementInfo(s, 300).sets.map((x) => x.kind);
    expect(kinds).toEqual(['attributes', 'pset', 'pset', 'qto', 'material', 'classification', 'classification']);
  });
});

describe('속성 패널(IFC2X3)', () => {
  const s = ifc2x3();

  it('타입 HasPropertySets(Pset·Qto) 물려받기, 같은 이름 Qto는 속성 단위로 합침', () => {
    const info = elementInfo(s, 300);
    expect(info.cls).toBe('IfcWallStandardCase');
    expect(info.type).toEqual({ id: 500, name: 'Generic 8"', cls: 'IfcWallType' });
    const pset = set(info, 'Pset_WallCommon', 'type')!;
    expect(prop(pset, 'IsExternal')!.value).toEqual({ k: 'bool', v: true });
    expect(prop(pset, 'Reference')!.value).toEqual({ k: 'text', v: 'Generic 8"' });
    const occ = set(info, 'Qto_WallBaseQuantities', 'occurrence')!;
    expect(prop(occ, 'Length')!.value).toEqual({ k: 'num', v: 20, unit: 'ft' });
    expect(prop(occ, 'NetSideArea')!.value).toEqual({ k: 'num', v: 200, unit: 'ft²' });
    const typ = set(info, 'Qto_WallBaseQuantities', 'type')!;
    expect(typ.props.map((p) => p.name)).toEqual(['Width']);
    expect(prop(typ, 'Width')!.value).toEqual({ k: 'num', v: 0.6667, unit: 'ft' });
  });

  it('재질 목록·분류 ItemReference', () => {
    const info = elementInfo(s, 300);
    const mat = info.sets.find((x) => x.kind === 'material')!;
    expect(mat.props.map((p) => p.value)).toEqual([
      { k: 'text', v: 'Brick' },
      { k: 'text', v: 'Mortar' },
    ]);
    expect(materialOf(s, 300)!.name).toBe('Brick, Mortar');
    const cls = info.sets.find((x) => x.kind === 'classification')!;
    expect(cls.name).toBe('MasterFormat');
    expect(prop(cls, 'ItemReference')!.value).toEqual({ k: 'text', v: '04 21 00' });
    expect(prop(cls, 'Name')!.value).toEqual({ k: 'text', v: 'Clay Unit Masonry' });
  });

  it('IFC2X3 속성 이름으로 담은 공간', () => {
    expect(elementInfo(s, 301).container).toEqual({ id: 131, name: 'First' });
    expect(elementInfo(s, 341).container).toBeUndefined();
  });
});
