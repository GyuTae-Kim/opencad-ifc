import { describe, expect, it } from 'vitest';
import { createStore } from '../../../src/ifc/parse/store';
import type { OverlayEntity } from '../../../src/contracts';
import { DERIVED, StepEnum, StepFile, StepRef } from '../../../src/kernel/part21';
import { enc, ifcText, miniSchema } from './helpers';

const DATA = `
#1=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',$,'Project',$,$,$,$,(#20),#30);
#2=IFCSITE('2Sx0vT5ZbCPfL9dLRjzWJq',$,'Site',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);
#3=IFCBUILDING('1kTvXnbbzCWw8lcMd1dR4o',$,'Building',$,$,$,$,$,.ELEMENT.,$,$,$);
#4=IFCBUILDINGSTOREY('2ZaYfV1fn7BOe4AfB1wQmZ',$,'1F',$,$,$,$,$,.ELEMENT.,0.);
#10=IFCWALL('3vB2YO$MX4xv5uCqZZG05x',$,'Wall A',$,$,$,$,'W-1',.STANDARD.);
#11=IFCWALLSTANDARDCASE('0w1dqRMIr6u8rZ6qoFsQaE',$,'Wall B',$,$,$,$,$,$);
#12=IFCPROXYTHING('custom',1);
#13=ifcwall('3vB2YO$MX4xv5uCqZZG05x',$,'Same GlobalId',$,$,$,$,$,$);
#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,#40,$);
#21=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#20,$,.MODEL_VIEW.,$);
#30=IFCUNITASSIGNMENT((#31));
#31=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#40=IFCAXIS2PLACEMENT3D(#41,$,$);
#41=IFCCARTESIANPOINT((0.,0.,0.));
#50=IFCRELAGGREGATES('1aaaaaaaaaaaaaaaaaaaaa',$,$,$,#1,(#2));
#51=IFCRELAGGREGATES('1aaaaaaaaaaaaaaaaaaaab',$,$,$,#2,(#3));
#52=IFCRELAGGREGATES('1aaaaaaaaaaaaaaaaaaaac',$,$,$,#3,(#4));
#53=IFCRELCONTAINEDINSPATIALSTRUCTURE('1aaaaaaaaaaaaaaaaaaaad',$,'#10 in name',$,(#10,#11,#10),#4);
#60=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);
#61=IFCPROPERTYSET('1aaaaaaaaaaaaaaaaaaaae',$,'Pset_WallCommon',$,(#60));
#62=IFCRELDEFINESBYPROPERTIES('1aaaaaaaaaaaaaaaaaaaaf',$,$,$,(#10,#11),#61);
#70=IFCWALLTYPE('1aaaaaaaaaaaaaaaaaaaag',$,'WT',$,$,$,$,$,$,.STANDARD.);
#71=IFCRELDEFINESBYTYPE('1aaaaaaaaaaaaaaaaaaaah',$,$,$,(#10),#70);
#80=IFCSTYLEDITEM(#41,(#81),$);
#81=IFCPRESENTATIONSTYLEX('s');
#82=IFCPRESENTATIONLAYERASSIGNMENT('Layer A',$,(#41,#40),$);
#90=IFCMATERIAL('Concrete',$,$);
#91=IFCMATERIALDEFINITIONREPRESENTATION($,$,(#92),#90);
#92=IFCSTYLEDREPRESENTATION(#20,$,$,(#80));
#93=IFCRELASSOCIATESMATERIAL('1aaaaaaaaaaaaaaaaaaaai',$,$,$,(#10),#90);
#94=(IFCDUMMYA(#10) IFCDUMMYB());
`;

const schema = miniSchema('IFC4');
const C = (n: string) => schema.code(n);
const open = (data = DATA, s = schema) => createStore(new StepFile(enc(ifcText(s.table.id, data))), s);

describe('EntityStore — 형과 값', () => {
  const st = open();

  it('머리·개수·최대 번호', () => {
    expect(st.schemaId).toBe('IFC4');
    expect(st.schema).toBe(schema);
    expect(st.header.name).toBe('test.ifc');
    expect(st.header.schemas).toEqual(['IFC4']);
    expect(st.count).toBe(31);
    expect(st.maxId).toBe(94);
    expect(st.truncated).toBe(false);
  });

  it('type·typeName: 스키마 번호, 모르는 이름은 -1이지만 열람 가능, 복합은 부분 이름', () => {
    expect(st.type(10)).toBe(C('IFCWALL'));
    expect(st.type(13)).toBe(C('IFCWALL')); // 소문자로 쓴 이름
    expect(st.type(12)).toBe(-1);
    expect(st.typeName(12)).toBe('IFCPROXYTHING');
    expect(st.has(12)).toBe(true);
    expect(st.get(12)!.args).toEqual(['custom', 1]);
    expect(st.type(999)).toBe(-1);
    expect(st.typeName(999)).toBe('');
    expect(st.has(999)).toBe(false);
    expect(st.type(94)).toBe(-1);
    expect(st.typeName(94)).toBe('IFCDUMMYA+IFCDUMMYB');
  });

  it('isA: 하위형까지, 이름·번호 모두, 모르는 이름은 같은 이름만', () => {
    expect(st.isA(11, 'IfcWall')).toBe(true);
    expect(st.isA(11, C('IFCWALL'))).toBe(true);
    expect(st.isA(10, 'IFCWALLSTANDARDCASE')).toBe(false);
    expect(st.isA(10, 'IfcRoot')).toBe(true);
    expect(st.isA(53, 'IFCRELATIONSHIP')).toBe(true);
    expect(st.isA(41, 'IfcRoot')).toBe(false);
    expect(st.isA(12, 'IfcProxyThing')).toBe(true);
    expect(st.isA(12, 'IfcRoot')).toBe(false);
    expect(st.isA(999, 'IfcRoot')).toBe(false);
    expect(st.isA(94, 'IFCDUMMYA')).toBe(true);
  });

  it('idsOf: 그 형만(기본)·하위형까지, 오름차순, 캐시, 모르는 이름', () => {
    expect(Array.from(st.idsOf('IFCWALL'))).toEqual([10, 13]);
    expect(Array.from(st.idsOf('IfcWall', true))).toEqual([10, 11, 13]);
    expect(Array.from(st.idsOf(C('IFCRELAGGREGATES')))).toEqual([50, 51, 52]);
    expect(Array.from(st.idsOf('IFCRELATIONSHIP'))).toEqual([]);
    expect(Array.from(st.idsOf('IFCRELATIONSHIP', true))).toEqual([50, 51, 52, 53, 62, 71, 93]);
    expect(st.idsOf('IfcWall', true)).toBe(st.idsOf('IFCWALL', true));
    expect(Array.from(st.idsOf('IfcProxyThing'))).toEqual([12]);
    expect(Array.from(st.idsOf('NOPE'))).toEqual([]);
    expect(Array.from(st.idsOf(-1))).toEqual([]);
    const roots = Array.from(st.idsOf('IfcRoot', true));
    expect(roots).toEqual([...roots].sort((a, b) => a - b));
    expect(roots).toContain(70);
  });

  it('attr: 이름(대소문자 무시)·번호, 열거, 파생 칸, 없는 속성', () => {
    expect(st.attr(10, 'Name')).toBe('Wall A');
    expect(st.attr(10, 'name')).toBe('Wall A');
    expect(st.attr(10, 2)).toBe('Wall A');
    expect(st.attr(10, 'Tag')).toBe('W-1');
    expect(st.attr(10, 'PredefinedType')).toEqual(new StepEnum('STANDARD'));
    expect(st.attr(10, 'Nope')).toBeUndefined();
    expect(st.attr(12, 0)).toBe('custom');
    expect(st.attr(12, 'Name')).toBeUndefined();
    expect(st.attr(21, 'WorldCoordinateSystem')).toBe(DERIVED);
    expect(st.attr(21, 'ParentContext')).toEqual(new StepRef(20));
    expect(st.attr(31, 'Name')).toEqual(new StepEnum('METRE'));
    expect(st.attr(999, 'Name')).toBeUndefined();
  });

  it('forEachRef·rawSpan·argSpans(원본 바이트)', () => {
    const refs: [number, number][] = [];
    st.forEachRef(53, (r, a) => refs.push([r, a]));
    expect(refs).toEqual([
      [10, 4],
      [11, 4],
      [10, 4],
      [4, 5],
    ]);
    const b = st.file.bytes;
    expect(new TextDecoder().decode(b.subarray(...st.rawSpan(41)!))).toBe('#41=IFCCARTESIANPOINT((0.,0.,0.));');
    expect(st.rawSpan(999)).toBeNull();
    const sp = st.argSpans(10)!;
    expect(sp.length).toBe(18);
    expect(new TextDecoder().decode(b.subarray(sp[14]!, sp[15]!))).toBe("'W-1'");
  });

  it('guid·byGuid: IfcRoot 0번 인자, 같은 GlobalId는 먼저 나온 것', () => {
    expect(st.guid(10)).toBe('3vB2YO$MX4xv5uCqZZG05x');
    expect(st.guid(13)).toBe('3vB2YO$MX4xv5uCqZZG05x');
    expect(st.guid(41)).toBeNull();
    expect(st.guid(12)).toBeNull();
    expect(st.guid(999)).toBeNull();
    expect(st.byGuid('3vB2YO$MX4xv5uCqZZG05x')).toBe(10);
    expect(st.byGuid('0w1dqRMIr6u8rZ6qoFsQaE')).toBe(11);
    expect(st.byGuid('1aaaaaaaaaaaaaaaaaaaai')).toBe(93);
    expect(st.byGuid('nope')).toBe(0);
  });
});

describe('EntityStore — relationsOf(관계 역참조)', () => {
  const st = open();
  it('Related*·Relating* 속성(목록 안 중복은 한 번), 관계 아닌 개체의 참조는 빼고 파일 순서', () => {
    expect(st.relationsOf(10)).toEqual([53, 62, 71, 93]);
    expect(st.relationsOf(11)).toEqual([53, 62]);
    expect(st.relationsOf(4)).toEqual([52, 53]);
    expect(st.relationsOf(2)).toEqual([50, 51]);
    expect(st.relationsOf(1)).toEqual([50]);
    expect(st.relationsOf(61)).toEqual([62]);
    expect(st.relationsOf(70)).toEqual([71]);
    expect(st.relationsOf(20)).toEqual([]);
    expect(st.relationsOf(999)).toEqual([]);
  });
  it('IfcStyledItem.Item·IfcPresentationLayerAssignment.AssignedItems·IfcMaterialDefinitionRepresentation.RepresentedMaterial', () => {
    expect(st.relationsOf(41)).toEqual([80, 82]);
    expect(st.relationsOf(40)).toEqual([82]);
    expect(st.relationsOf(90)).toEqual([91, 93]);
    expect(st.relationsOf(81)).toEqual([]); // Styles는 Item이 아니다
  });
  it('relType으로 거른다(하위형 포함)', () => {
    expect(st.relationsOf(10, 'IFCRELDEFINESBYTYPE')).toEqual([71]);
    expect(st.relationsOf(10, 'IfcRelDefines')).toEqual([62, 71]);
    expect(st.relationsOf(10, C('IFCRELASSOCIATES'))).toEqual([93]);
    expect(st.relationsOf(41, 'IFCSTYLEDITEM')).toEqual([80]);
  });
});

describe('EntityStore — 편집 덧층', () => {
  const st = open();
  // 인자는 Part 21 원문(한 글자 = 원본 한 바이트). 이름의 \xEB\xB2\xBD는 원본에서 옮긴 날 UTF-8 바이트(벽)
  const wall2: OverlayEntity = { type: 'IFCWALL', args: ["'3vB2YO$MX4xv5uCqZZG05x'", '$', "'Wall A2 \xEB\xB2\xBD \\X2\\5EFA7B51\\X0\\'", '$', '$', '$', '$', "'W-1'", '.STANDARD.'], created: false };
  const rel: OverlayEntity = { type: 'IFCRELASSOCIATESCLASSIFICATION', args: ["'2newGuidAAAAAAAAAAAAAA'", '$', '$', '$', '(#10)', '#201'], created: true };
  const ref: OverlayEntity = { type: 'IFCCLASSIFICATIONREFERENCE', args: ['$', "'B2010'", "'Walls'", '$', '$', '$'], created: true };
  const cont: OverlayEntity = { type: 'IFCRELCONTAINEDINSPATIALSTRUCTURE', args: ["'1aaaaaaaaaaaaaaaaaaaad'", '$', '$', '$', '(#11)', '#4'], created: false };
  const patched = new Map<number, OverlayEntity>([
    [10, wall2],
    [200, rel],
    [201, ref],
    [53, cont],
  ]);
  const deleted = new Set([62, 13]);

  it('덧층을 먼저 본다: get·has·type·attr·count·maxId', () => {
    st.idsOf('IfcWall', true); // 덧층 전 캐시가 남지 않는지
    st.relationsOf(10);
    st.byGuid('x');
    st.setOverlay(patched, deleted);
    expect(st.get(10)).toMatchObject({ id: 10, type: 'IFCWALL' });
    expect(st.attr(10, 'Name')).toBe('Wall A2 벽 建筑');
    expect(st.attr(10, 'PredefinedType')).toEqual(new StepEnum('STANDARD'));
    expect(st.attr(200, 'RelatedObjects')).toEqual([new StepRef(10)]);
    expect(st.get(13)).toBeUndefined();
    expect(st.has(13)).toBe(false);
    expect(st.type(13)).toBe(-1);
    expect(st.typeName(13)).toBe('');
    expect(st.has(200)).toBe(true);
    expect(st.type(200)).toBe(C('IFCRELASSOCIATESCLASSIFICATION'));
    expect(st.typeName(201)).toBe('IFCCLASSIFICATIONREFERENCE');
    expect(st.attr(201, 'Identification')).toBe('B2010');
    expect(st.isA(200, 'IfcRelationship')).toBe(true);
    expect(st.count).toBe(31);
    expect(st.maxId).toBe(201);
  });

  it('idsOf·forEachRef·rawSpan', () => {
    expect(Array.from(st.idsOf('IFCWALL'))).toEqual([10]);
    expect(Array.from(st.idsOf('IfcWall', true))).toEqual([10, 11]);
    expect(Array.from(st.idsOf('IfcClassificationReference'))).toEqual([201]);
    expect(Array.from(st.idsOf('IFCRELATIONSHIP', true))).toEqual([50, 51, 52, 53, 71, 93, 200]);
    const refs: [number, number][] = [];
    st.forEachRef(200, (r, a) => refs.push([r, a]));
    expect(refs).toEqual([
      [10, 4],
      [201, 5],
    ]);
    st.forEachRef(62, () => {
      throw new Error('지운 개체');
    });
    expect(st.rawSpan(10)).toEqual(st.file.span(10)); // 원본 기준
    expect(st.rawSpan(200)).toBeNull();
    expect(st.argSpans(200)).toBeNull();
  });

  it('relationsOf: 지운·고친 관계는 원본 색인에서 빼고 덧층의 관계를 더한다', () => {
    expect(st.relationsOf(10)).toEqual([71, 93, 200]);
    expect(st.relationsOf(11)).toEqual([53]);
    expect(st.relationsOf(201)).toEqual([200]);
    expect(st.relationsOf(4)).toEqual([52, 53]);
    expect(st.relationsOf(61)).toEqual([]);
    expect(st.relationsOf(10, 'IfcRelAssociates')).toEqual([93, 200]);
  });

  it('guid·byGuid', () => {
    expect(st.guid(200)).toBe('2newGuidAAAAAAAAAAAAAA');
    expect(st.guid(201)).toBeNull(); // IfcRoot가 아니다
    expect(st.byGuid('2newGuidAAAAAAAAAAAAAA')).toBe(200);
    expect(st.byGuid('3vB2YO$MX4xv5uCqZZG05x')).toBe(10);
    expect(st.byGuid('1aaaaaaaaaaaaaaaaaaaaf')).toBe(0); // 지운 #62
  });

  it('바뀐 GlobalId·덧층 비우기', () => {
    st.setOverlay(new Map([[11, { type: 'IFCWALLSTANDARDCASE', args: ["'changedGuidBBBBBBBBBBB'", '$', "'B'", '$', '$', '$', '$', '$', '$'], created: false }]]), new Set());
    expect(st.guid(11)).toBe('changedGuidBBBBBBBBBBB');
    expect(st.byGuid('0w1dqRMIr6u8rZ6qoFsQaE')).toBe(0);
    expect(st.byGuid('changedGuidBBBBBBBBBBB')).toBe(11);
    st.setOverlay(new Map(), new Set());
    expect(Array.from(st.idsOf('IFCWALL'))).toEqual([10, 13]);
    expect(st.get(10)!.args[2]).toBe('Wall A');
    expect(st.relationsOf(10)).toEqual([53, 62, 71, 93]);
    expect(st.byGuid('0w1dqRMIr6u8rZ6qoFsQaE')).toBe(11);
    expect(st.count).toBe(31);
    expect(st.maxId).toBe(94);
  });
});

describe('EntityStore — IFC2X3·IFC4X3 차이', () => {
  it('IFC2X3: 물려받은 RelatedObjects도 역참조, IfcProject ⊂ IfcObject, ItemReference', () => {
    const s2 = miniSchema('IFC2X3');
    const st = open(
      `
#1=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',#5,'P',$,$,$,$,(#9),#8);
#2=IFCWALLSTANDARDCASE('3vB2YO$MX4xv5uCqZZG05x',#5,'W',$,$,$,$,$);
#3=IFCPROPERTYSET('1aaaaaaaaaaaaaaaaaaaae',#5,'Pset_WallCommon',$,(#4));
#4=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.F.),$);
#5=IFCOWNERHISTORY(#6,#7,$,.ADDED.,$,$,$,0);
#6=IFCPERSONANDORGANIZATION();
#7=IFCAPPLICATION();
#8=IFCUNITASSIGNMENT();
#9=IFCREPRESENTATIONCONTEXT();
#10=IFCRELDEFINESBYPROPERTIES('1aaaaaaaaaaaaaaaaaaaaf',#5,$,$,(#2),#3);
#11=IFCCLASSIFICATIONREFERENCE($,'21-02 10',$,$);
#12=IFCRELASSOCIATESCLASSIFICATION('1aaaaaaaaaaaaaaaaaaaag',#5,$,$,(#2),#11);
`,
      s2,
    );
    expect(st.schemaId).toBe('IFC2X3');
    expect(st.relationsOf(2)).toEqual([10, 12]);
    expect(st.relationsOf(3)).toEqual([10]);
    expect(st.relationsOf(11)).toEqual([12]);
    expect(st.isA(1, 'IfcObject')).toBe(true);
    expect(st.attr(11, 'ItemReference')).toBe('21-02 10');
    expect(st.attr(11, 'Identification')).toBeUndefined();
    expect(st.attr(5, 'ChangeAction')).toEqual(new StepEnum('ADDED'));
    expect(st.relationsOf(5)).toEqual([]); // OwnerHistory는 Related*가 아니다
  });

  it('IFC4X3: IfcCartesianPointList3D 둘째 속성 TagList', () => {
    const s3 = miniSchema('IFC4X3');
    const st = open("#1=IFCCARTESIANPOINTLIST3D(((0.,0.,0.),(1.,0.,0.)),('a','b'));", s3);
    expect(st.schemaId).toBe('IFC4X3');
    expect(st.attr(1, 'CoordList')).toEqual([
      [0, 0, 0],
      [1, 0, 0],
    ]);
    expect(st.attr(1, 'TagList')).toEqual(['a', 'b']);
  });
});
