import { describe, expect, it } from 'vitest';
import { ATTRIBUTES_SET_NAME, elementInfo, materialOf, pathValue, propEntry, schedule, search } from '../../../src/ifc/model';
import { openIfc } from '../../../src/ifc/parse';
import { fmtValue } from '../../../src/app/format';
import de from '../../../site/locales/de.json';
import en from '../../../site/locales/en.json';
import ja from '../../../site/locales/ja.json';
import zh from '../../../site/locales/zh-CN.json';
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
      // 층을 쌓는 축·방향과 기준선에서 떨어진 길이(IfcMaterialLayerSetUsage) — 31차
      ['LayerSetDirection', { k: 'text', v: 'AXIS2' }],
      ['DirectionSense', { k: 'text', v: 'POSITIVE' }],
      ['OffsetFromReferenceLine', { k: 'num', v: 0, unit: 'mm' }],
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
      ['Frame', { k: 'list', v: [{ k: 'text', v: 'Oak' }, { k: 'num', v: 0.3 }] }, 'Oak'],
      ['Panel', { k: 'list', v: [{ k: 'text', v: 'Concrete' }, { k: 'num', v: 0.7 }] }, 'Concrete'],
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

// 33차: 파일은 빈 값($)에 형을 적지 않아, 넣은 수와 예·아니요가 모두 IFCLABEL로 적혔다
describe('값이 빈 속성에 어울리는 형', async () => {
  const pset = (id: number, name: string, props: [string, string][]) =>
    `#${id}=IFCPROPERTYSET('${String(id).padStart(22, '0')}',$,'${name}',$,(${props.map((_, i) => `#${id + 1 + i}`)}));\n${props.map(([n, v], i) => `#${id + 1 + i}=IFCPROPERTYSINGLEVALUE('${n}',$,${v},$);\n`).join('')}#${id + 9}=IFCRELDEFINESBYPROPERTIES('${String(id + 9).padStart(22, '0')}',$,$,$,(#${id / 10}),#${id});\n`;
  const wall = (id: number) => `#${id}=IFCWALL('${String(id).padStart(22, '0')}',$,'W',$,$,$,$,$,$);\n`;
  const text =
    "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n" +
    [10, 20, 30].map(wall).join('') +
    pset(100, 'Pset_WallCommon', [['IsExternal', '$'], ['ThermalTransmittance', '$'], ['FireRating', '$'], ['Mixed', '$'], ['Status', "IFCLABEL('New')"]]) +
    pset(200, 'Pset_WallCommon', [['IsExternal', 'IFCBOOLEAN(.T.)'], ['ThermalTransmittance', 'IFCTHERMALTRANSMITTANCEMEASURE(0.3)'], ['Mixed', 'IFCREAL(1.)']]) +
    pset(300, 'Pset_WallCommon', [['IsExternal', 'IFCBOOLEAN(.F.)'], ['Mixed', "IFCLABEL('1')"]]) +
    'ENDSEC;\nEND-ISO-10303-21;\n';
  const { store } = await openIfc(new TextEncoder().encode(text));

  it('같은 파일의 같은 세트·속성에서 찾고, 없거나 갈리면 표준 세트의 형을, 거기에도 없으면 모른다고 둔다', () => {
    const props = set(elementInfo(store, 10), 'Pset_WallCommon')!.props;
    expect(Object.fromEntries(props.map((p) => [p.name, p.likely]))).toEqual({ IsExternal: 'IFCBOOLEAN', ThermalTransmittance: 'IFCTHERMALTRANSMITTANCEMEASURE', FireRating: 'IFCLABEL', Mixed: undefined, Status: undefined });
    expect(props.every((p) => p.value.k !== 'none' || p.valueType === undefined)).toBe(true);
  });

  // 36차: 파일 안에 본이 없으면 표준 세트의 형(buildingSMART 명세의 세트 쪽)을 쓴다
  it('표준 세트의 속성 형과 넣을 수의 단위: 읽어 확인한 세트의 이름만, 파일에서 본 형이 먼저', async () => {
    const units = "#5=IFCPROJECT('0000000000000000000005',$,'P',$,$,$,$,$,#6);\n#6=IFCUNITASSIGNMENT((#7,#8));\n#7=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);\n#8=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);\n";
    const file = text.slice(0, text.indexOf('#10=')) + units + [10, 20, 30, 40, 50, 60].map(wall).join('') +
      pset(100, 'Pset_WallCommon', [['ThermalTransmittance', '$'], ['LoadBearing', '$'], ['Reference', '$'], ['Status', '$'], ['Colour', '$']]) +
      pset(500, 'Pset_StairCommon', [['NumberOfRiser', '$'], ['RiserHeight', '$'], ['NosingLength', '$'], ['HasNonSkidSurface', '$'], ['Finish', '$']]) +
      pset(600, 'Pset_CoveringCommon', [['Finish', '$'], ['FlammabilityRating', '$']]) +
      pset(200, 'Pset_SpaceCommon', [['NetPlannedArea', '$'], ['Reference', '$']]) +
      pset(300, 'Acme_WallCommon', [['LoadBearing', '$'], ['Span', '$']]) +
      pset(400, 'PSET_BEAMCOMMON', [['Span', '$'], ['LoadBearing', "IFCLABEL('yes')"]]) +
      'ENDSEC;\nEND-ISO-10303-21;\n';
    const { store } = await openIfc(new TextEncoder().encode(file));
    const likely = (id: number, name: string) => set(elementInfo(store, id), name)!.props.map((p) => [p.name, p.likely, p.likelyUnit]);
    expect(likely(10, 'Pset_WallCommon')).toEqual([['ThermalTransmittance', 'IFCTHERMALTRANSMITTANCEMEASURE', 'W/(m²·K)'], ['LoadBearing', 'IFCBOOLEAN', undefined], ['Reference', 'IFCIDENTIFIER', undefined], ['Status', undefined, undefined], ['Colour', undefined, undefined]]);
    expect(likely(20, 'Pset_SpaceCommon')).toEqual([['NetPlannedArea', 'IFCAREAMEASURE', 'm²'], ['Reference', 'IFCIDENTIFIER', undefined]]);
    // 37차: 계단·마감
    expect(likely(50, 'Pset_StairCommon')).toEqual([['NumberOfRiser', 'IFCCOUNTMEASURE', undefined], ['RiserHeight', 'IFCPOSITIVELENGTHMEASURE', 'mm'], ['NosingLength', 'IFCLENGTHMEASURE', 'mm'], ['HasNonSkidSurface', 'IFCBOOLEAN', undefined], ['Finish', 'IFCTEXT', undefined]]);
    expect(likely(60, 'Pset_CoveringCommon')).toEqual([['Finish', 'IFCTEXT', undefined], ['FlammabilityRating', 'IFCLABEL', undefined]]);
    expect(likely(30, 'Acme_WallCommon').map((x) => x[1])).toEqual([undefined, undefined]);
    expect(likely(40, 'PSET_BEAMCOMMON')).toEqual([['Span', 'IFCPOSITIVELENGTHMEASURE', 'mm'], ['LoadBearing', undefined, undefined]]);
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

/**
 * 인치 모형(IfcConversionBasedUnit INCH)에 단위가 따로 붙은 속성 값 꼴(실제 저장소 openIfc — 대역 표에 없는 IfcPropertyEnumeration을 쓴다).
 * - #134 열거 값: 단위는 열거 정의 #141.Unit(mm) — 모형 단위(in)가 아니다
 * - #135 표 값: 정의하는 값 DefiningUnit(°C), 정의된 값은 단위 없음(IfcPowerMeasure → 모형 기본 W)
 * - #133 범위 값: 상한·하한·설정값(IFC4 SetPointValue)과 단위(°C), #136은 설정값만
 * - #132 겹친 속성(IfcComplexProperty) 안의 값
 */
const INCH_PROPS = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('props.ifc','2026-12-21T00:00:00',(''),(''),'OpenCAD','OpenCAD','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('0000000000000000000001',$,'P',$,$,$,$,$,#10);
#10=IFCUNITASSIGNMENT((#11,#12));
#13=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#14=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.0254),#13);
#15=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);
#11=IFCCONVERSIONBASEDUNIT(#15,.LENGTHUNIT.,'INCH',#14);
#12=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#100=IFCWALL('0000000000000000000100',$,'Wall-01',$,$,$,$,$,.STANDARD.);
#130=IFCPROPERTYSET('0000000000000000000130',$,'Custom',$,(#131,#132,#133,#134,#135,#136));
#131=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.T.),$);
#132=IFCCOMPLEXPROPERTY('Hardware',$,'HW',(#137,#138));
#137=IFCPROPERTYSINGLEVALUE('Handle',$,IFCLABEL('Lever'),$);
#138=IFCPROPERTYSINGLEVALUE('Weight',$,IFCMASSMEASURE(1.5),$);
#133=IFCPROPERTYBOUNDEDVALUE('Temp',$,IFCTHERMODYNAMICTEMPERATUREMEASURE(30.),IFCTHERMODYNAMICTEMPERATUREMEASURE(-10.),#140,IFCTHERMODYNAMICTEMPERATUREMEASURE(21.));
#140=IFCSIUNIT(*,.THERMODYNAMICTEMPERATUREUNIT.,$,.DEGREE_CELSIUS.);
#134=IFCPROPERTYENUMERATEDVALUE('Thick',$,(IFCPOSITIVELENGTHMEASURE(20.)),#141);
#141=IFCPROPERTYENUMERATION('Thicknesses',(IFCPOSITIVELENGTHMEASURE(20.),IFCPOSITIVELENGTHMEASURE(25.)),#142);
#142=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#135=IFCPROPERTYTABLEVALUE('Curve',$,(IFCTHERMODYNAMICTEMPERATUREMEASURE(0.),IFCTHERMODYNAMICTEMPERATUREMEASURE(10.)),(IFCPOWERMEASURE(100.),IFCPOWERMEASURE(200.)),$,#140,$,$);
#136=IFCPROPERTYBOUNDEDVALUE('SetOnly',$,$,$,$,IFCREAL(5.));
#139=IFCRELDEFINESBYPROPERTIES('0000000000000000000139',$,$,$,(#100),#130);
ENDSEC;
END-ISO-10303-21;
`;

describe('단위가 따로 붙은 속성 값 꼴(인치 모형, 실제 저장소)', async () => {
  const { store } = await openIfc(new TextEncoder().encode(INCH_PROPS));
  const custom = () => set(elementInfo(store, 100), 'Custom')!;

  it('열거 값은 열거 정의(IfcPropertyEnumeration)의 단위로 보인다 — 모형 단위(in)로 25.4배 틀리게 보이지 않는다', () => {
    // 고치기 전: 「20 in」
    expect(prop(custom(), 'Thick')!.value).toEqual({ k: 'enum', v: ['20 mm'] });
    expect(search(store, { k: 'prop', pset: 'Custom', prop: 'Thick', op: '=', value: '20 mm' })).toEqual(Uint32Array.of(100));
  });

  it('표 값은 정의하는 값의 단위(DefiningUnit)를 쓰고, 줄마다 괄호로 묶어 짝을 보인다', () => {
    // 고치기 전: 정의하는 값이 켈빈(K)으로, 표시 글은 「0 K, 100 W, 10 K, 200 W」로 펼쳐졌다
    expect(prop(custom(), 'Curve')!.value).toEqual({
      k: 'list',
      v: [
        { k: 'list', v: [{ k: 'num', v: 0, unit: '°C' }, { k: 'num', v: 100, unit: 'W' }] },
        { k: 'list', v: [{ k: 'num', v: 10, unit: '°C' }, { k: 'num', v: 200, unit: 'W' }] },
      ],
    });
    expect(propEntry(store, 100, 'Custom', 'Curve')!.label).toBe('(0 °C, 100 W), (10 °C, 200 W)');
  });

  it('범위 값의 설정값(SetPointValue)을 「이름.SetPointValue」 줄로 보이고 검색·일람표에 쓴다, 상한·하한이 없으면 빈 범위가 아니라 값 없음', () => {
    const c = custom();
    expect(c.props.map((p) => p.name)).toEqual(['IsExternal', 'Hardware.Handle', 'Hardware.Weight', 'Temp', 'Temp.SetPointValue', 'Thick', 'Curve', 'SetOnly', 'SetOnly.SetPointValue']);
    expect(prop(c, 'Temp')!.value).toEqual({ k: 'range', lower: -10, upper: 30, unit: '°C' });
    // 고치기 전: 설정값 21 °C가 어디에도 없었다
    expect(prop(c, 'Temp.SetPointValue')!.value).toEqual({ k: 'num', v: 21, unit: '°C' });
    expect(prop(c, 'Temp.SetPointValue')!.editable).toBe(false);
    expect(search(store, { k: 'prop', pset: 'Custom', prop: 'Temp.SetPointValue', op: '>', value: 20 })).toEqual(Uint32Array.of(100));
    const sch = schedule(store, { filter: { k: 'prop', pset: 'Custom', prop: 'IsExternal', op: '=', value: true }, groupBy: [], columns: [{ pset: 'Custom', prop: 'Temp.SetPointValue' }], sum: [] });
    // 모형(인치)에 온도 단위 지정이 없으니 일람표도 속성 칸처럼 붙은 단위(°C) 그대로 — 4차 전에는 SI 켈빈 「(K)」 294.15로 바꿨다
    expect(sch.header).toEqual(['Custom.Temp.SetPointValue (°C)']);
    expect(sch.rows[0]![0]).toBe(21);
    // 고치기 전: 상한·하한 없는 범위 { k: 'range' } — 패널에 「~」만 보였다
    expect(prop(c, 'SetOnly')!.value).toEqual({ k: 'none' });
    expect(prop(c, 'SetOnly.SetPointValue')!.value).toEqual({ k: 'num', v: 5 });
  });

  it('겹친 속성(IfcComplexProperty) 안의 값은 고치기 단추를 내지 않는다 — 고치면 그 이름의 새 속성이 세트에 더해졌다', () => {
    const c = custom();
    expect(prop(c, 'Hardware.Handle')!.value).toEqual({ k: 'text', v: 'Lever' });
    expect(prop(c, 'Hardware.Handle')!.editable).toBe(false);
    expect(prop(c, 'Hardware.Weight')!.editable).toBe(false);
    expect(prop(c, 'IsExternal')!.editable).toBe(true);
  });
});

/**
 * 모형(mm)이 정하지 않은 종류의 단위가 속성에 따로 붙은 값(4차, 실제 저장소 openIfc).
 * - #100: 온도 21 °C·전력 5 kW(따로 붙은 단위), 범위 10 ~ 30 °C, 상한만 30 °C, 하한만 10 °C, 날짜(IfcDate) 범위
 * - #200: 같은 「Temp」가 단위 없이 300(모형에 온도 단위가 없어 SI 켈빈)
 * IFC 규정: 속성에 붙은 단위(IfcPropertySingleValue.Unit)가 전역 단위 지정을 덮고, 없을 때만 IfcProject.UnitsInContext의 단위를 쓴다 —
 * 모형이 정하지 않은 종류의 「모형 단위」는 없으니 붙은 단위를 SI로 바꿀 까닭이 없다
 */
const OWN_UNIT_PROPS = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('units.ifc','2026-12-21T00:00:00',(''),(''),'OpenCAD','OpenCAD','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('0000000000000000000001',$,'P',$,$,$,$,$,#10);
#10=IFCUNITASSIGNMENT((#11));
#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#20=IFCSIUNIT(*,.THERMODYNAMICTEMPERATUREUNIT.,$,.DEGREE_CELSIUS.);
#21=IFCSIUNIT(*,.POWERUNIT.,.KILO.,.WATT.);
#100=IFCWALL('0000000000000000000100',$,'Wall-01',$,$,$,$,$,.STANDARD.);
#200=IFCWALL('0000000000000000000200',$,'Wall-02',$,$,$,$,$,.STANDARD.);
#130=IFCPROPERTYSET('0000000000000000000130',$,'Custom',$,(#131,#132,#133,#134,#135,#136));
#131=IFCPROPERTYSINGLEVALUE('Temp',$,IFCTHERMODYNAMICTEMPERATUREMEASURE(21.),#20);
#132=IFCPROPERTYSINGLEVALUE('Power',$,IFCPOWERMEASURE(5.),#21);
#133=IFCPROPERTYBOUNDEDVALUE('Range',$,IFCTHERMODYNAMICTEMPERATUREMEASURE(30.),IFCTHERMODYNAMICTEMPERATUREMEASURE(10.),#20,$);
#134=IFCPROPERTYBOUNDEDVALUE('MaxOnly',$,IFCTHERMODYNAMICTEMPERATUREMEASURE(30.),$,#20,$);
#135=IFCPROPERTYBOUNDEDVALUE('MinOnly',$,$,IFCTHERMODYNAMICTEMPERATUREMEASURE(10.),#20,$);
#136=IFCPROPERTYBOUNDEDVALUE('Valid',$,IFCDATE('2026-12-31'),IFCDATE('2026-01-01'),$,$);
#139=IFCRELDEFINESBYPROPERTIES('0000000000000000000139',$,$,$,(#100),#130);
#230=IFCPROPERTYSET('0000000000000000000230',$,'Custom',$,(#231));
#231=IFCPROPERTYSINGLEVALUE('Temp',$,IFCTHERMODYNAMICTEMPERATUREMEASURE(300.),$);
#239=IFCRELDEFINESBYPROPERTIES('0000000000000000000239',$,$,$,(#200),#230);
ENDSEC;
END-ISO-10303-21;
`;

describe('모형이 정하지 않은 종류의 단위가 붙은 값(4차, 실제 저장소)', async () => {
  const { store } = await openIfc(new TextEncoder().encode(OWN_UNIT_PROPS));
  const custom = () => set(elementInfo(store, 100), 'Custom')!;
  const find = (prop: string, op: '=' | '<' | '>' | '~', value: string | number) => Array.from(search(store, { k: 'prop', pset: 'Custom', prop, op, value }));
  const temp = { pset: 'Custom', prop: 'Temp' };

  it('속성 칸·색칠 범례·검색·일람표가 붙은 단위 그대로의 같은 값 — 21 °C가 294.15 K로, 5 kW가 5000 W로 바뀌지 않는다', () => {
    expect(prop(custom(), 'Temp')!.value).toEqual({ k: 'num', v: 21, unit: '°C' });
    expect(prop(custom(), 'Power')!.value).toEqual({ k: 'num', v: 5, unit: 'kW' });
    // 색칠 범례 글(pathValue) — 고치기 전: 「294.15 K」·「5000 W」
    expect(pathValue(store, 100, temp)).toMatchObject({ label: '21 °C', num: 21, unit: '°C' });
    expect(pathValue(store, 100, { pset: 'Custom', prop: 'Power' })).toMatchObject({ label: '5 kW', num: 5, unit: 'kW' });
    // 검색 — 고치기 전: 「= 21」·「< 25」·「= 5」가 아무것도 찾지 못했다
    expect(find('Temp', '=', '21')).toEqual([100]);
    expect(find('Temp', '<', 25)).toEqual([100]);
    expect(find('Power', '=', 5)).toEqual([100]);
    expect(find('Power', '>', 10)).toEqual([]);
    const sch = schedule(store, { filter: { k: 'prop', pset: 'Custom', prop: 'Power', op: 'exists' }, groupBy: [], columns: [temp], sum: [{ pset: 'Custom', prop: 'Power' }] });
    // 고치기 전: ['Custom.Temp (K)', 'Custom.Power (W)'], [294.15, 5000]
    expect(sch.header).toEqual(['Custom.Temp (°C)', 'Custom.Power (kW)']);
    expect(sch.rows).toEqual([[21, 5]]);
    expect(sch.totals).toEqual([null, 5]);
  });

  it('같은 열에 단위가 다른 값이 섞이면 머리 단위로 바꿔 적는다(단위 없는 300은 SI 켈빈)', () => {
    expect(pathValue(store, 200, temp)).toMatchObject({ label: '300 K', num: 300, unit: 'K' });
    const sch = schedule(store, { filter: { k: 'prop', pset: 'Custom', prop: 'Temp', op: 'exists' }, groupBy: [], columns: [temp], sum: [] });
    expect(sch.header).toEqual(['Custom.Temp (°C)']);
    expect(sch.rows.map((r) => r[0])).toEqual([21, expect.closeTo(26.85, 9)]);
  });

  it('범위 값의 「<」·「>」는 주어진 상한·하한 중 하나라도 맞으면 — 하한만 읽어 「> 20」이 빠지고 상한만 있는 범위는 아무것에도 맞지 않던 것', () => {
    expect(find('Range', '>', 20)).toEqual([100]); // 고치기 전: []
    expect(find('Range', '<', 20)).toEqual([100]);
    expect(find('Range', '>', 30)).toEqual([]);
    expect(find('Range', '<', 10)).toEqual([]);
    expect(find('MaxOnly', '>', 20)).toEqual([100]); // 고치기 전: [](표시 글 「– 30 °C」에서 숫자를 못 읽음)
    expect(find('MaxOnly', '<', 35)).toEqual([100]); // 고치기 전: []
    expect(find('MaxOnly', '<', 0)).toEqual([]);
    expect(find('MinOnly', '>', 5)).toEqual([100]);
    expect(find('MinOnly', '>', 20)).toEqual([]);
  });

  it('글(IfcDate 등)로 된 상한·하한도 보인다 — 숫자가 아니라고 버려 빈칸이던 것', () => {
    // 고치기 전: { k: 'none' }
    expect(prop(custom(), 'Valid')!.value).toEqual({ k: 'text', v: '2026-01-01 ~ 2026-12-31' });
    expect(prop(custom(), 'Valid')!.valueType).toBe('IFCDATE');
    expect(find('Valid', '~', '2026-12-31')).toEqual([100]);
    expect(pathValue(store, 100, { pset: 'Custom', prop: 'Valid' })).toEqual({ label: '2026-01-01 ~ 2026-12-31' });
  });
});

/**
 * 목록·열거 값의 숫자 검색과 한쪽만 있는 범위 글(5차, 실제 저장소 openIfc — mm 모형).
 * - #141 목록 값(IfcPropertyListValue) 10·30 mm, #142 열거 값(IfcPropertyEnumeratedValue) 600·900 mm
 * - #143 범위 10 ~ 30 °C, #144 하한만 10 °C, #145 상한만 30 °C
 */
const LIST_PROPS = OWN_UNIT_PROPS.replace('(#131,#132,#133,#134,#135,#136)', '(#141,#142,#143,#144,#145)').replace(
  '#139=',
  `#141=IFCPROPERTYLISTVALUE('Sizes',$,(IFCLENGTHMEASURE(10.),IFCLENGTHMEASURE(30.)),$);
#142=IFCPROPERTYENUMERATEDVALUE('Widths',$,(IFCLENGTHMEASURE(600.),IFCLENGTHMEASURE(900.)),$);
#143=IFCPROPERTYBOUNDEDVALUE('Range',$,IFCTHERMODYNAMICTEMPERATUREMEASURE(30.),IFCTHERMODYNAMICTEMPERATUREMEASURE(10.),#20,$);
#144=IFCPROPERTYBOUNDEDVALUE('MinOnly',$,$,IFCTHERMODYNAMICTEMPERATUREMEASURE(10.),#20,$);
#145=IFCPROPERTYBOUNDEDVALUE('MaxOnly',$,IFCTHERMODYNAMICTEMPERATUREMEASURE(30.),$,#20,$);
#139=`,
);

describe('목록·열거 값의 숫자 검색과 한쪽만 있는 범위 글(5차, 실제 저장소)', async () => {
  const { store } = await openIfc(new TextEncoder().encode(LIST_PROPS));
  const find = (prop: string, op: '=' | '!=' | '<' | '>', value: string | number) => Array.from(search(store, { k: 'prop', pset: 'Custom', prop, op, value }));

  it('목록 값의 「=」·「<」·「>」는 값 하나라도 맞으면 — 「= 30」이 단위 없이는 아무것도 찾지 못하고 「<」·「>」는 첫 값만 비교하던 것', () => {
    expect(prop(set(elementInfo(store, 100), 'Custom'), 'Sizes')!.value).toEqual({ k: 'list', v: [{ k: 'num', v: 10, unit: 'mm' }, { k: 'num', v: 30, unit: 'mm' }] });
    expect(find('Sizes', '=', 30)).toEqual([100]); // 고치기 전: [](「30 mm」 글로만 맞았다)
    expect(find('Sizes', '=', '10')).toEqual([100]); // 고치기 전: []
    expect(find('Sizes', '=', '30 mm')).toEqual([100]);
    expect(find('Sizes', '=', 20)).toEqual([]);
    expect(find('Sizes', '!=', 30)).toEqual([]);
    expect(find('Sizes', '>', 20)).toEqual([100]); // 고치기 전: [](첫 값 10만 비교)
    expect(find('Sizes', '<', 20)).toEqual([100]);
    expect(find('Sizes', '>', 30)).toEqual([]);
    expect(find('Sizes', '<', 10)).toEqual([]);
  });

  it('열거 값도 같은 규칙(모형 단위 값으로 비교)', () => {
    expect(find('Widths', '=', 900)).toEqual([100]); // 고치기 전: []
    expect(find('Widths', '>', 800)).toEqual([100]); // 고치기 전: []
    expect(find('Widths', '<', 600)).toEqual([]);
  });

  it('범위 글은 속성 칸과 같은 「~」 꼴 — 한쪽만 있으면 단위를 그 수에 붙인다(「10 –  °C」처럼 빈칸 둘 뒤에 단위가 홀로 남던 것)', () => {
    expect(pathValue(store, 100, { pset: 'Custom', prop: 'Range' })).toMatchObject({ label: '10 ~ 30 °C' });
    expect(pathValue(store, 100, { pset: 'Custom', prop: 'MinOnly' })).toMatchObject({ label: '10 °C ~' });
    expect(pathValue(store, 100, { pset: 'Custom', prop: 'MaxOnly' })).toMatchObject({ label: '~ 30 °C' });
    // 속성 칸에 보이는 글로 찾기 — 고치기 전: 범례·일람표 글이 「10 – 30 °C」라 속성 칸 글 「10 ~ 30 °C」로는 찾지 못했다
    expect(find('Range', '=', '10 ~ 30 °C')).toEqual([100]);
    expect(find('MinOnly', '=', '10 °C ~')).toEqual([100]);
  });
});

/**
 * 검색에 넣은 글(27차, 실제 저장소 — mm 모형). 요소마다 값이 달라 손으로 답을 센다.
 * - Len: #101 1000 mm · #102 1 m(따로 붙은 단위) · #103 12 in · #104 3000 mm · #105 값 없음 · #106 12.3456789 mm
 * - Code(글): 007 · 7 · 빈 글 · 1.10 · 1.1 · 90 min, Flag: 참 · 거짓 · 알 수 없음, Li: 10·30 mm · 30 m, En: 빈 열거, Day: 날짜
 */
const TYPED_PROPS = (() => {
  const L = (v: string) => `IFCLENGTHMEASURE(${v})`;
  const T = (v: string) => `IFCLABEL('${v}')`;
  const one = (n: string, v: string, unit = '$') => `IFCPROPERTYSINGLEVALUE('${n}',$,${v},${unit})`;
  const rows: string[][] = [
    [one('Len', L('1000.')), one('Code', T('007')), one('Flag', 'IFCBOOLEAN(.T.)'), `IFCPROPERTYLISTVALUE('Li',$,(${L('10.')},${L('30.')}),$)`, one('Day', "IFCDATE('2026-03-01')")],
    [one('Len', L('1.'), '#12'), one('Code', T('7')), one('Flag', 'IFCBOOLEAN(.F.)'), `IFCPROPERTYLISTVALUE('Li',$,(${L('30.')}),#12)`, one('Day', "IFCDATE('2026-11-30')")],
    [one('Len', L('12.'), '#13'), one('Code', T('')), one('Flag', 'IFCLOGICAL(.U.)'), "IFCPROPERTYENUMERATEDVALUE('En',$,$,$)"],
    [one('Len', L('3000.')), one('Code', T('1.10')), `IFCPROPERTYBOUNDEDVALUE('Rng',$,${L('2.')},${L('1.')},#12,$)`],
    [one('Len', '$'), one('Code', T('1.1')), one('Ratio', 'IFCREAL(5.)')],
    [one('Len', L('12.3456789')), one('Code', T('90 min'))],
  ];
  const lines = ['#10=IFCUNITASSIGNMENT((#11));', '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);', '#12=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);'];
  lines.push("#13=IFCCONVERSIONBASEDUNIT(#14,.LENGTHUNIT.,'INCH',#15);", '#14=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);', '#15=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.0254),#12);');
  let n = 1000;
  rows.forEach((props, i) => {
    const wall = 101 + i;
    const ids = props.map((p) => (lines.push(`#${++n}=${p};`), `#${n}`));
    const guid = (k: number) => `'${String(k).padStart(22, '0')}'`;
    lines.push(`#${wall}=IFCWALL(${guid(wall)},$,'W${i + 1}',$,$,$,$,$,$);`);
    lines.push(`#${200 + i}=IFCPROPERTYSET(${guid(200 + i)},$,'PS',$,(${ids.join(',')}));`, `#${300 + i}=IFCRELDEFINESBYPROPERTIES(${guid(300 + i)},$,$,$,(#${wall}),#${200 + i});`);
  });
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('typed.ifc','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
})();

describe('검색에 넣은 글과 속성 칸에 보이는 값(27차, 실제 저장소)', async () => {
  const { store } = await openIfc(new TextEncoder().encode(TYPED_PROPS));
  /** 맞는 벽의 번호(1~6)를 이은 글 */
  const find = (prop: string, op: '=' | '!=' | '<' | '>' | '~' | 'exists', value?: string | number) =>
    Array.from(search(store, { k: 'prop', pset: 'PS', prop, op, value }), (id) => id - 100).join('');

  it('단위를 붙인 수는 그 단위로 견준다 — 단위 글을 버려 「> 1 m」이 1 mm보다 큰 것을 모두 찾던 것', () => {
    expect.soft(find('Len', '>', '1 m')).toBe('4'); // 고치기 전: 12346
    expect.soft(find('Len', '<', '1 m')).toBe('36'); // 고치기 전: 없음
    expect.soft(find('Len', '=', '1 m')).toBe('12'); // 고치기 전: 없음
    expect.soft(find('Len', '!=', '1 m')).toBe('346');
    expect.soft(find('Len', '=', '12 in')).toBe('3'); // 고치기 전: 없음(12 mm로 읽음)
    expect.soft(find('Len', '=', '12"')).toBe('3');
    expect.soft(find('Len', '=', '304.8')).toBe('3');
    expect.soft(find('Len', '=', '1000 mm')).toBe('12');
    expect.soft(find('Li', '=', '30 m')).toBe('2'); // 고치기 전: 12
    expect.soft(find('Li', '=', '30')).toBe('1');
    expect.soft(find('Rng', '>', '150 cm')).toBe('4');
    expect.soft(find('Rng', '<', '90 cm')).toBe('');
    // 모르는 단위나 단위 없는 수(IfcReal)에 붙인 단위는 넘겨짚지 않는다
    expect.soft(find('Len', '>', '1 foo')).toBe('');
    expect.soft(find('Ratio', '>', '1 m')).toBe('');
    expect.soft(find('Ratio', '>', '1')).toBe('5');
  });

  it('속성 칸에 보이는 수를 그대로 넣어도 찾고, 같음·보다 작음·보다 큼이 겹치지 않는다', () => {
    expect.soft(find('Len', '=', '12.3457')).toBe('6'); // 고치기 전: 없음(파일 값 12.3456789)
    expect.soft(find('Len', '=', '12.3457 mm')).toBe('6');
    expect.soft(find('Len', '!=', '12.3457')).toBe('1234');
    expect.soft(find('Len', '<', '12.3457')).toBe('');
    expect.soft(find('Len', '>', '12.3457')).toBe('1234');
    expect.soft(find('Len', '=', '12.3456')).toBe('');
    expect.soft(find('Len', '=', '3.28084 ft')).toBe('12');
  });

  it('다른 단위가 붙은 수·목록·범위는 속성 칸의 글과 범례·일람표의 글 어느 쪽으로도 찾고, 견줄 수 없는 단위는 「다름」도 찾지 않는다(35차)', () => {
    const label = (id: number, name: string) => pathValue(store, id, { pset: 'PS', prop: name })?.label;
    // mm 모형의 1 m: 속성 칸은 「1 m」, 범례는 「1000 mm」
    expect.soft(label(102, 'Len')).toBe('1000 mm');
    expect.soft(find('Len', '~', '1000')).toBe('12'); // 고치기 전: 1
    expect.soft(find('Len', '~', '1 m')).toBe('2');
    // 목록·범위도 범례·일람표에서 모형 단위로 — 고치기 전: 30 m · 1 ~ 2 m
    expect.soft([label(101, 'Li'), label(102, 'Li'), label(104, 'Rng')]).toEqual(['10 mm, 30 mm', '30000 mm', '1000 ~ 2000 mm']);
    expect.soft(find('Rng', '=', '1000 ~ 2000 mm')).toBe('4');
    expect.soft(find('Rng', '=', '1 ~ 2 m')).toBe('4');
    expect.soft(find('Li', '~', '30000')).toBe('2');
    // 고치기 전: 12346 · 12 · 4 · 5
    for (const [name, unit] of [['Len', 'foo'], ['Li', 'kg'], ['Rng', 'kg'], ['Ratio', 'm']] as const) expect.soft(find(name, '!=', `1 ${unit}`), name).toBe('');
    expect.soft(find('Rng', '!=', '1 m')).toBe('4');
    expect.soft(find('Code', '!=', '90 sec')).toBe('12456');
  });

  it('글로 적힌 번호는 글로 견준다 — 「007」이 「7」을, 「1.10」이 「1.1」을 찾지 않게', () => {
    expect.soft(find('Code', '=', '007')).toBe('1');
    expect.soft(find('Code', '=', '7')).toBe('2');
    expect.soft(find('Code', '=', '1.10')).toBe('4');
    expect.soft(find('Code', '=', '1.1')).toBe('5');
    expect.soft(find('Code', '>', '60')).toBe('6');
    expect.soft(find('Code', '>', '60 min')).toBe('6');
    expect.soft(find('Code', '>', '1 h')).toBe('');
  });

  it('날짜는 이른 차례로 견준다(IfcDate — 전에는 연도만 견줘 같은 해의 「보다 큼」이 비었다)', () => {
    expect.soft(find('Day', '>', '2026-06-01')).toBe('2');
    expect.soft(find('Day', '<', '2026-06-01')).toBe('1');
    expect.soft(find('Day', '>', '2025-06-01')).toBe('12');
    expect.soft(find('Day', '=', '2026-03-01')).toBe('1');
  });

  it('빈 글·빈 열거는 값이 없는 것 — 범례 「(값 없음)」과 같다', () => {
    expect.soft(find('Code', 'exists')).toBe('12456'); // 고치기 전: 123456
    expect.soft(find('Code', '!=', '7')).toBe('1456'); // 고치기 전: 13456
    expect.soft(find('En', 'exists')).toBe(''); // 고치기 전: 3
    expect.soft(find('En', '!=', 'A')).toBe('');
  });

  it('논리 값은 속성 칸이 다섯 언어로 보이는 낱말로도 찾는다', () => {
    const words = (ko: string): string[] => [ko, ...[de, en, ja, zh].map((d) => (d as Record<string, string>)[ko]!)];
    for (const [ko, who] of [['예', '1'], ['아니요', '2'], ['알 수 없음', '3']] as const)
      for (const w of words(ko)) {
        expect.soft(find('Flag', '=', w), `= ${w}`).toBe(who);
        expect.soft(find('Flag', '~', w), `포함 ${w}`).toBe(who);
        expect.soft(find('Flag', '!=', w), `다름 ${w}`).toBe('123'.replace(who, ''));
      }
    expect.soft(find('Flag', '~', '1')).toBe('');
  });
});

// 30차: 손으로 답을 셈한 작은 파일 — 피트 · 제곱야드 · 리터 · 유로 모형에 단위가 따로 붙은 수량·속성
describe('단위가 여럿 섞인 수량·속성(30차)', () => {
  const NEAR = { FOOT: ['LENGTHUNIT', 'IFCLENGTHMEASURE(0.3048)', '#40'], 'SQUARE YARD': ['AREAUNIT', 'IFCAREAMEASURE(0.83612736)', '#41'], LITRE: ['VOLUMEUNIT', 'IFCVOLUMEMEASURE(0.001)', '#42'], HOUR: ['TIMEUNIT', 'IFCTIMEMEASURE(3600.)', '#44'] };
  const mixed = (schema = 'IFC4', money = "'EUR'", refs = '', more: string[] = []): Uint8Array => {
    const conv = Object.entries(NEAR).map(([name, [kind, v, si]], i) => `#${12 + 2 * i}=IFCCONVERSIONBASEDUNIT(#50,.${kind}.,'${name}',#${13 + 2 * i});\n#${13 + 2 * i}=IFCMEASUREWITHUNIT(${v},${si});\n`);
    const own = schema === 'IFC2X3' ? '#5' : '$';
    const set = (id: number, cls: string, name: string, items: string[], wall: number): string =>
      items.map((x, i) => `#${id * 100 + i}=${x};\n`).join('') +
      `#${id}=${cls}('0000000000000000000${id}',${own},'${name}',$,${cls === 'IFCPROPERTYSET' ? '' : '$,'}(${items.map((_, i) => `#${id * 100 + i}`).join(',')}));\n#${id + 50}=IFCRELDEFINESBYPROPERTIES('0000000000000000000${id + 50}',${own},$,$,(#${wall}),#${id});\n`;
    return new TextEncoder().encode(
      `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('u.ifc','2026-12-22T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n` +
        `#1=IFCPERSON($,'Kim','Ga',$,$,$,$,$);\n#2=IFCORGANIZATION($,'Org',$,$,$);\n#3=IFCPERSONANDORGANIZATION(#1,#2,$);\n#4=IFCAPPLICATION(#2,'1','A','A');\n#5=IFCOWNERHISTORY(#3,#4,$,.NOCHANGE.,$,$,$,1700000000);\n` +
        `#10=IFCPROJECT('0000000000000000000010',${own},'P',$,$,$,$,$,#11);\n#11=IFCUNITASSIGNMENT((#12,#14,#16,#18,#22,#26));\n#22=IFCMONETARYUNIT(${money});\n` +
        conv.join('') +
        `#26=IFCDERIVEDUNIT((#27,#28),.MODULUSOFELASTICITYUNIT.,$);\n#27=IFCDERIVEDUNITELEMENT(#45,1);\n#28=IFCDERIVEDUNITELEMENT(#46,-2);\n` +
        `#40=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);\n#41=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);\n#42=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);\n#44=IFCSIUNIT(*,.TIMEUNIT.,$,.SECOND.);\n#45=IFCSIUNIT(*,.FORCEUNIT.,$,.NEWTON.);\n#46=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);\n#50=IFCDIMENSIONALEXPONENTS(0,0,0,0,0,0,0);\n` +
        `#60=IFCCONTEXTDEPENDENTUNIT(#50,.USERDEFINED.,'roll');\n#61=IFCMONETARYUNIT(${money.replace('EUR', 'USD')});\n#64=IFCCONTEXTDEPENDENTUNIT(#50,.LENGTHUNIT.,'course');\n` +
        [100, 110].map((id) => `#${id}=IFCWALL('0000000000000000000${id}',${own},'${id}',$,$,$,$,$${schema === 'IFC2X3' ? '' : ',.STANDARD.'});\n`).join('') +
        set(200, 'IFCELEMENTQUANTITY', 'Q', [`IFCQUANTITYLENGTH('Length',$,$,10.${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYAREA('Area',$,$,9.${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYVOLUME('Volume',$,$,500.${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYTIME('Time',$,$,2.${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYCOUNT('Rolls',$,#60,4.${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYLENGTH('Courses',$,#64,12.${schema === 'IFC2X3' ? '' : ',$'})`], 100) +
        set(210, 'IFCELEMENTQUANTITY', 'Q', [`IFCQUANTITYLENGTH('Length',$,#46,3048.${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYAREA('Area',$,#41,8.3612736${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYVOLUME('Volume',$,#42,0.25${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYTIME('Time',$,#44,5400.${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYCOUNT('Rolls',$,#60,2.${schema === 'IFC2X3' ? '' : ',$'})`, `IFCQUANTITYLENGTH('Courses',$,$,3.${schema === 'IFC2X3' ? '' : ',$'})`], 110) +
        set(220, 'IFCPROPERTYSET', 'P', [`IFCPROPERTYSINGLEVALUE('Cost',$,IFCMONETARYMEASURE(1200.),$)`, `IFCPROPERTYSINGLEVALUE('E',$,IFCMODULUSOFELASTICITYMEASURE(210000.),$)`, `IFCPROPERTYSINGLEVALUE('Load',$,IFCPLANARFORCEMEASURE(5.),$)`, `IFCPROPERTYSINGLEVALUE('Heat',$,IFCHEATINGVALUEMEASURE(5.),$)`, ...more], 100) +
        set(230, 'IFCPROPERTYSET', 'P', [`IFCPROPERTYSINGLEVALUE('Cost',$,IFCMONETARYMEASURE(900.),#61)`], 110) +
        refs +
        'ENDSEC;\nEND-ISO-10303-21;\n',
    );
  };
  const labels = async (bytes: Uint8Array, id: number, name: string) => {
    const { store } = await openIfc(bytes);
    return Object.fromEntries(set(elementInfo(store, id), name)!.props.map((p) => [p.name, fmtValue(p.value)]));
  };
  const walls = (store: Awaited<ReturnType<typeof openIfc>>['store']) => ({ k: 'class' as const, cls: [store.schema.code('IfcWall')], subtypes: true });
  const q = (name: string) => ({ qto: 'Q', q: name });

  it('통화 · 상황 단위(IfcContextDependentUnit) · 명세의 나머지 측정 형도 단위를 붙인다 — 12 course를 모형 길이 단위의 「12 ft」로 읽지 않는다', async () => {
    for (const [schema, money] of [['IFC4', "'EUR'"], ['IFC2X3', '.EUR.']] as const) {
      const bytes = mixed(schema, money);
      expect(await labels(bytes, 100, 'Q')).toEqual({ Length: '10 ft', Area: '9 yd²', Volume: '500 L', Time: '2 h', Rolls: '4 roll', Courses: '12 course' });
      expect(await labels(bytes, 110, 'Q')).toEqual({ Length: '3048 mm', Area: '8.36127 m²', Volume: '0.25 m³', Time: '5400 s', Rolls: '2 roll', Courses: '3 ft' });
      // 모형이 정한 단위(EUR · N/mm²), 정하지 않은 하중은 명세의 N/m², 명세가 배수 단위로만 적은 발열량은 넘겨짚지 않는다
      expect(await labels(bytes, 100, 'P')).toEqual({ Cost: '1200 EUR', E: '210000 N/mm²', Load: '5 N/m²', Heat: '5' });
      expect(await labels(bytes, 110, 'P')).toEqual({ Cost: '900 USD' });
    }
  });

  it('일람표 합계는 모형 단위로 바꿔 더하고, 바꿀 수 없는 단위(다른 통화 · course와 ft)는 섞어 더하지 않는다', async () => {
    const { store } = await openIfc(mixed());
    const sum = [q('Length'), q('Area'), q('Volume'), q('Time'), q('Rolls'), { pset: 'P', prop: 'Cost' }, q('Courses')];
    const flat = schedule(store, { filter: walls(store), groupBy: [], columns: [{ attr: 'Name' }], sum });
    expect(flat.header).toEqual(['Name', 'Q.Length (ft)', 'Q.Area (yd²)', 'Q.Volume (L)', 'Q.Time (h)', 'Q.Rolls (roll)', 'P.Cost (EUR)', 'Q.Courses (course)']);
    const round = (r: (string | number | null)[]) => r.map((v) => (typeof v === 'number' ? Number(v.toFixed(9)) : v));
    expect(flat.rows.map(round)).toEqual([
      ['100', 10, 9, 500, 2, 4, 1200, 12],
      ['110', 10, 10, 250, 1.5, 2, '900 USD', '3 ft'],
    ]);
    expect(round(flat.totals)).toEqual([null, 20, 19, 750, 3.5, 6, null, null]);
    expect(flat.mixed).toEqual([6, 7]); // 비운 까닭(31차)
    const grouped = schedule(store, { filter: walls(store), groupBy: [{ cls: true }], columns: [{ pset: 'P', prop: 'Cost' }], sum });
    expect(grouped.rows.map(round)).toEqual([['IfcWall', '1200, 900 USD', 20, 19, 750, 3.5, 6, '1200 EUR, 900 USD', '12 course, 3 ft', 2]]);
    expect(round(grouped.totals)).toEqual([null, null, 20, 19, 750, 3.5, 6, null, null, 2]);
    expect(grouped.mixed).toEqual([7, 8]);
    // 섞이지 않은 표와, 값이 하나도 없어 비는 열에는 까닭을 두지 않는다
    const plain = schedule(store, { filter: walls(store), groupBy: [], columns: [{ attr: 'Name' }], sum: [q('Length'), q('없음')] });
    expect(round(plain.totals)).toEqual([null, 20, null]);
    expect(plain.mixed).toBeUndefined();
  });

  it('참조 값(IfcPropertyReferenceValue)은 사람 · 조직 · 주소 · 재질 층 · 날짜의 글로 보인다 — 「IfcPerson #1」 같은 번호가 아니라', async () => {
    const at = (name: string, id: number) => `IFCPROPERTYREFERENCEVALUE('${name}',$,$,#${id})`;
    const common = `#73=IFCPOSTALADDRESS($,$,$,$,('1 Main St'),$,'Seoul',$,$,'KR');\n#76=IFCTELECOMADDRESS($,$,$,('02-1'),$,$,('a@b.kr'),$${'%s'});\n`;
    const ifc4Refs = common.replace('%s', ',$') + `#74=IFCMATERIAL('Steel',$,$);\n#75=IFCMATERIALLAYERSET((#77),'LS',$);\n#77=IFCMATERIALLAYER(#74,0.5,$,$,$,$,$);\n#78=IFCPERSON('p-7',$,$,$,$,$,$,$);\n`;
    const who = [at('Who', 1), at('Both', 3), at('Post', 73), at('Tel', 76)];
    const people = { Who: 'Ga Kim', Both: 'Ga Kim, Org', Post: '1 Main St, Seoul, KR', Tel: '02-1, a@b.kr' };
    expect(await labels(mixed('IFC4', "'EUR'", ifc4Refs, [...who, at('Layers', 75), at('Layer', 77), at('Id', 78)]), 100, 'P')).toMatchObject({ ...people, Layers: 'LS', Layer: 'Steel', Id: 'p-7' });
    const old = common.replace('%s', '') + `#80=IFCDATEANDTIME(#81,#82);\n#81=IFCCALENDARDATE(5,3,2026);\n#82=IFCLOCALTIME(9,30,$,$,$);\n`;
    expect(await labels(mixed('IFC2X3', '.EUR.', old, [...who, at('When', 80), at('Day', 81)]), 100, 'P')).toMatchObject({ ...people, When: '2026-03-05 09:30', Day: '2026-03-05' });
  });
});

/**
 * 재질 칸에 보이지 않던 값(36차, 손셈과 견줌 — 실제 저장소 openIfc). 벽 #100 구성 재질(비율 있음 · 없음), #101 끝으로 가며 단면이 바뀌는 부재,
 * #102 재질 하나(밀도 2400 kg/m³ · 재질에 건 분류), #103 층층이 걸린 분류, #104 단면 2차 모멘트 8356 cm⁴(cm²의 제곱으로 적은 단위)
 */
const MATERIALS = (() => {
  const g = (n: number) => String(n).padStart(22, '0');
  const on = (n: number, id: number, wall: number) => `#${n}=IFCRELASSOCIATESMATERIAL('${g(n)}',$,$,$,(#${wall}),#${id});`;
  return [
    `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;`,
    `#1=IFCPROJECT('${g(1)}',$,'P',$,$,$,$,$,#2);`,
    '#2=IFCUNITASSIGNMENT((#3,#4));',
    '#3=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    '#4=IFCDERIVEDUNIT((#5,#6),.MASSDENSITYUNIT.,$);',
    '#5=IFCDERIVEDUNITELEMENT(#7,1);',
    '#6=IFCDERIVEDUNITELEMENT(#8,-1);',
    '#7=IFCSIUNIT(*,.MASSUNIT.,.KILO.,.GRAM.);',
    '#8=IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.);',
    ...[100, 101, 102, 103, 104].map((n) => `#${n}=IFCWALL('${g(n)}',$,'W${n}',$,$,$,$,$,$);`),
    "#20=IFCMATERIAL('Concrete',$,'concrete');",
    "#21=IFCMATERIAL('Steel',$,'steel');",
    "#30=IFCMATERIALCONSTITUENT('Framing',$,#21,0.25,'frame');",
    "#31=IFCMATERIALCONSTITUENT('Core',$,#20,$,$);",
    "#32=IFCMATERIALCONSTITUENTSET('Window',$,(#30,#31));",
    on(33, 32, 100),
    "#40=IFCISHAPEPROFILEDEF(.AREA.,'IPE300',$,150.,300.,7.1,10.7,15.,$,$);",
    "#41=IFCISHAPEPROFILEDEF(.AREA.,'IPE200',$,100.,200.,5.6,8.5,12.,$,$);",
    "#42=IFCMATERIALPROFILE('Start',$,#21,#40,$,$);",
    "#43=IFCMATERIALPROFILE('End',$,#21,#41,$,$);",
    "#44=IFCMATERIALPROFILESET('A',$,(#42),$);",
    "#45=IFCMATERIALPROFILESET('B',$,(#43),$);",
    '#46=IFCMATERIALPROFILESETUSAGETAPERING(#44,5,1200.,#45,8);',
    on(47, 46, 101),
    on(48, 20, 102),
    "#50=IFCMATERIALPROPERTIES('Pset_MaterialCommon',$,(#51),#20);",
    "#51=IFCPROPERTYSINGLEVALUE('MassDensity',$,IFCMASSDENSITYMEASURE(2400.),$);",
    "#60=IFCCLASSIFICATION('NBS','2015',$,'Uniclass',$,$,$);",
    "#61=IFCCLASSIFICATIONREFERENCE($,'Pr_20','Concrete',#60,$,$);",
    '#62=IFCEXTERNALREFERENCERELATIONSHIP($,$,#61,(#20));',
    "#63=IFCCLASSIFICATIONREFERENCE($,'Ss_25','Wall systems',#60,$,$);",
    "#64=IFCCLASSIFICATIONREFERENCE($,'Ss_25_10','Framed wall systems',#63,$,$);",
    "#65=IFCCLASSIFICATIONREFERENCE($,'Ss_25_10_30','Framed partition systems',#64,$,$);",
    `#66=IFCRELASSOCIATESCLASSIFICATION('${g(66)}',$,$,$,(#103),#65);`,
    '#70=IFCSIUNIT(*,.AREAUNIT.,.CENTI.,.SQUARE_METRE.);',
    '#71=IFCDERIVEDUNITELEMENT(#70,2);',
    '#72=IFCDERIVEDUNIT((#71),.MOMENTOFINERTIAUNIT.,$);',
    "#73=IFCPROPERTYSINGLEVALUE('Iy',$,IFCMOMENTOFINERTIAMEASURE(8356.),#72);",
    `#74=IFCPROPERTYSET('${g(74)}',$,'S',$,(#73));`,
    `#75=IFCRELDEFINESBYPROPERTIES('${g(75)}',$,$,$,(#104),#74);`,
    'ENDSEC;\nEND-ISO-10303-21;\n',
  ].join('\n');
})();

describe('재질·분류·단위 칸의 값(36차, 실제 저장소)', async () => {
  const { store } = await openIfc(new TextEncoder().encode(MATERIALS));
  const rows = (id: number, kind: string) => elementInfo(store, id).sets.filter((x) => x.kind === kind).flatMap((x) => x.props.map((p) => `${p.name}: ${fmtValue(p.value)}`));

  it('구성 재질은 비율이 있어도 재질 이름이 값에 보인다', () => {
    // 고치기 전: 「Framing: 0.25」만 보이고 재질은 풍선 도움말에만 있었다
    expect(rows(100, 'material').slice(0, 2)).toEqual(['Framing: Steel, 0.25', 'Core: Concrete']);
    expect(rows(100, 'material')).toContain('Concrete.Classification: Uniclass: Pr_20 Concrete');
  });

  it('끝으로 가며 단면이 바뀌는 부재는 끝 단면과 두 기준점, 기준 길이(ReferenceExtent)도 보인다', () => {
    const got = rows(101, 'material');
    expect(got.filter((r) => /IPE/.test(r))).toEqual([expect.stringContaining('IPE300'), expect.stringMatching(/^ForProfileEndSet\..*IPE200/)]);
    expect(got.filter((r) => /Cardinal|Extent/.test(r))).toEqual(['CardinalPoint: 5', 'ReferenceExtent: 1200 mm', 'CardinalEndPoint: 8']);
  });

  it('재질에 적은 속성(밀도)과 재질에 건 분류가 재질 칸에 보이고, 고치기 단추는 내지 않는다', () => {
    const m = elementInfo(store, 102).sets.find((x) => x.kind === 'material')!;
    expect(m.props.map((p) => `${p.name}: ${fmtValue(p.value)}`)).toEqual(['Name: Concrete', 'Category: concrete', 'Classification: Uniclass: Pr_20 Concrete', 'Pset_MaterialCommon.MassDensity: 2400 kg/m³']);
    expect(m.props.some((p) => p.editable)).toBe(false);
  });

  it('층층이 걸린 분류는 상위 단계를 가까운 것부터 보인다', () => {
    expect(rows(103, 'classification').filter((r) => r.startsWith('Ref'))).toEqual(['ReferencedSource: Ss_25_10 Framed wall systems', 'ReferencedSource: Ss_25 Wall systems']);
  });

  it('제곱센티미터의 제곱으로 적은 단위는 cm⁴이다 — 「cm²²」로 보이던 것', () => {
    expect(rows(104, 'pset')).toEqual(['Iy: 8356 cm⁴']);
  });
});
