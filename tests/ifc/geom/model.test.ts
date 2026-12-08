import { describe, expect, it } from 'vitest';
import { buildProducts, chooseBody, planProductJob, readUnits, resetGeometrySession, resolveItemColors, worldMatrix } from '../../../src/ifc/geom';
import { transformPoint } from '../../../src/kernel/math';
import { FakeStore, ifc } from './fakeStore';
import { BASE, M, meshOf, product, productOf, run, volumeOf } from './helpers';

const close = (a: number, b: number, rel: number) => expect(Math.abs(a - b) / Math.abs(b)).toBeLessThan(rel);

/** 1×1×1 상자 사상(#150, 원점 모서리) */
const MAP = `
#150=IFCREPRESENTATIONMAP(#4,#151);
#151=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#152));
#152=IFCEXTRUDEDAREASOLID(#153,#4,#2,1.);
#153=IFCRECTANGLEPROFILEDEF(.AREA.,$,#154,1.,1.);
#154=IFCAXIS2PLACEMENT2D(#155,$);
#155=IFCCARTESIANPOINT((0.5,0.5));`;

describe('사상 항목(IfcMappedItem)', () => {
  it('그물 하나를 여러 제품이 행렬로 나눠 쓴다(비균등 배율 포함), 다음 배치에는 다시 싣지 않는다', () => {
    const body =
      MAP +
      product(
        `#103=IFCMAPPEDITEM(#150,#104);
#104=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#105,$,$);
#105=IFCCARTESIANPOINT((10.,0.,0.));`,
        '#103',
        { repType: 'MappedRepresentation' },
      ) +
      product(
        `#113=IFCMAPPEDITEM(#150,#114);
#114=IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM($,$,#115,2.,$,1.,3.);
#115=IFCCARTESIANPOINT((0.,10.,0.));`,
        '#113',
        { id: 110, repType: 'MappedRepresentation' },
      );
    const { batch, store, ctx, jobs } = run(body, 'IFC4', {}, [100, 110]);
    const shared = batch.meshes.filter((m) => m.key.startsWith('rm'));
    expect(shared.length).toBe(1);
    const a = productOf(batch, 100);
    const b = productOf(batch, 110);
    expect(a.pieces[0]!.mesh).toBe(shared[0]!.key);
    expect(b.pieces[0]!.mesh).toBe(shared[0]!.key);
    close(volumeOf(batch, 100), 1, 1e-6);
    close(volumeOf(batch, 110), 6, 1e-6);
    expect(Array.from(a.bbox)).toEqual([10, 0, 0, 11, 1, 1]);
    expect(Array.from(b.bbox)).toEqual([0, 10, 0, 2, 11, 3]);
    // 행렬로 옮긴 꼭짓점
    const m = b.pieces[0]!.matrix!;
    expect(transformPoint(m, [1, 1, 1]).map((x) => Math.round(x * 1e9) / 1e9)).toEqual([2, 11, 3]);
    // 같은 저장소의 다음 배치: 공유 그물은 이미 실었다
    const again = buildProducts(store, jobs, ctx);
    expect(again.meshes.filter((x) => x.key.startsWith('rm')).length).toBe(0);
    expect(again.products[0]!.pieces[0]!.mesh).toBe(shared[0]!.key);
    expect(volumeOf(again, 110, shared)).toBeCloseTo(6, 5);
  });

  it('MappingOrigin 다음 MappingTarget, 겹친 사상', () => {
    const body = `
#160=IFCREPRESENTATIONMAP(#161,#162);
#161=IFCAXIS2PLACEMENT3D(#163,$,$);
#163=IFCCARTESIANPOINT((0.,0.,5.));
#162=IFCSHAPEREPRESENTATION(#6,'Body','MappedRepresentation',(#164));
#164=IFCMAPPEDITEM(#150,$);
${MAP}
${product(
  `#103=IFCMAPPEDITEM(#160,#104);
#104=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#105,2.,$);
#105=IFCCARTESIANPOINT((1.,0.,0.));`,
  '#103',
  { repType: 'MappedRepresentation' },
)}`;
    const { batch } = run(body);
    const p = productOf(batch);
    // (점 + (0,0,5)) × 2 + (1,0,0): 상자 0~1 → x 1~3, z 10~12
    expect(Array.from(p.bbox)).toEqual([1, 0, 10, 3, 2, 12]);
    close(volumeOf(batch), 8, 1e-6);
    expect(p.pieces[0]!.matrix).toBeDefined();
  });
});

describe('배치·단위', () => {
  it('배치 연쇄(회전 포함)와 순환 막기', () => {
    const body = `
#20=IFCLOCALPLACEMENT($,#21);
#21=IFCAXIS2PLACEMENT3D(#22,#2,#8);
#22=IFCCARTESIANPOINT((10.,0.,0.));
#23=IFCLOCALPLACEMENT(#20,#24);
#24=IFCAXIS2PLACEMENT3D(#25,$,$);
#25=IFCCARTESIANPOINT((1.,0.,0.));
#30=IFCLOCALPLACEMENT(#31,#4);
#31=IFCLOCALPLACEMENT(#30,#4);
${product(
  `#103=IFCEXTRUDEDAREASOLID(#104,#4,#2,1.);
#104=IFCRECTANGLEPROFILEDEF(.AREA.,$,#105,2.,1.);
#105=IFCAXIS2PLACEMENT2D(#106,$);
#106=IFCCARTESIANPOINT((1.,0.5));`,
  '#103',
  { placement: '#23' },
)}`;
    const store = new FakeStore(ifc('IFC4', BASE + body));
    // 부모: x축이 세계 +y로(90° 회전), (10,0,0)으로. 자식 (1,0,0) → 세계 (10,1,0)
    const w = worldMatrix(store, 23);
    expect(transformPoint(w, [0, 0, 0]).map((x) => Math.round(x * 1e12) / 1e12)).toEqual([10, 1, 0]);
    const { batch } = run(body);
    // 단면 x 0~2, y 0~1 → 세계 x 9~10, y 1~3
    expect(Array.from(productOf(batch).bbox).map((x) => Math.round(x * 1e6) / 1e6)).toEqual([9, 1, 0, 10, 3, 1]);
    const warns: string[] = [];
    worldMatrix(store, 30, { warn: (c) => warns.push(c) });
    expect(warns).toContain('placement-cycle');
  });

  it('IfcGridPlacement: 격자 축 교점(띄움·높이)', () => {
    const body = `
#20=IFCGRID('gg',$,$,$,$,#7,$,(#21),(#22),$,$);
#21=IFCGRIDAXIS('A',#23,.T.);
#22=IFCGRIDAXIS('1',#24,.T.);
#23=IFCPOLYLINE((#25,#26));
#24=IFCPOLYLINE((#27,#28));
#25=IFCCARTESIANPOINT((0.,0.));
#26=IFCCARTESIANPOINT((10.,0.));
#27=IFCCARTESIANPOINT((3.,-5.));
#28=IFCCARTESIANPOINT((3.,5.));
#29=IFCVIRTUALGRIDINTERSECTION((#21,#22),(0.,0.,1.));
#30=IFCGRIDPLACEMENT(#29,$);
${product(`#103=IFCBLOCK(#4,1.,1.,1.);`, '#103', { placement: '#30', repType: 'CSG' })}`;
    const { batch } = run(body);
    expect(Array.from(productOf(batch).bbox).map((x) => Math.round(x * 1e9) / 1e9)).toEqual([3, 0, 1, 4, 1, 2]);
  });

  it('mm 단위 파일 → 미터 장면, shift 빼기', () => {
    const body = `
#40=IFCPROJECT('gp',$,'P',$,$,$,$,(#5),#41);
#41=IFCUNITASSIGNMENT((#42,#43,#44));
#42=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#43=IFCCONVERSIONBASEDUNIT(#45,.PLANEANGLEUNIT.,'DEGREE',#46);
#44=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);
#45=IFCDIMENSIONALEXPONENTS(0,0,0,0,0,0,0);
#46=IFCMEASUREWITHUNIT(IFCPLANEANGLEMEASURE(0.017453292519943295),#47);
#47=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#20=IFCLOCALPLACEMENT($,#21);
#21=IFCAXIS2PLACEMENT3D(#22,$,$);
#22=IFCCARTESIANPOINT((100000.,0.,0.));
${product(
  `#103=IFCEXTRUDEDAREASOLID(#104,#4,#2,3000.);
#104=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1000.,2000.);`,
  '#103',
  { placement: '#20' },
)}`;
    const store = new FakeStore(ifc('IFC2X3', BASE + body));
    const u = readUnits(store);
    expect(u.lengthToMetre).toBe(0.001);
    close(u.angleToRad, Math.PI / 180, 1e-12);
    const { batch } = run(body, 'IFC2X3', { lengthToMetre: u.lengthToMetre, angleToRad: u.angleToRad, shift: [100, 0, 0] });
    close(volumeOf(batch), 6, 1e-6);
    expect(Array.from(productOf(batch).bbox)).toEqual([-0.5, -1, 0, 0.5, 1, 3]);
  });

  it('표현 고르기: Axis·Box를 건너뛰고 Body, 없으면 식별자 없는 입체', () => {
    const body = `
#50=IFCPRODUCTDEFINITIONSHAPE($,$,(#51,#52,#53));
#51=IFCSHAPEREPRESENTATION(#56,'Axis','Curve2D',(#57));
#52=IFCSHAPEREPRESENTATION(#6,'Box','BoundingBox',(#58));
#53=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#59));
#56=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Axis','Model',*,*,*,*,#5,$,.GRAPH_VIEW.,$);
#57=IFCPOLYLINE((#1,#60));
#60=IFCCARTESIANPOINT((1.,0.));
#58=IFCBOUNDINGBOX(#1,1.,1.,1.);
#59=IFCBLOCK(#4,1.,1.,1.);
#61=IFCPRODUCTDEFINITIONSHAPE($,$,(#62,#63));
#62=IFCSHAPEREPRESENTATION(#64,'Body','SweptSolid',(#59));
#64=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Plan',2,1.E-05,#9,$);
#63=IFCSHAPEREPRESENTATION(#6,$,'Brep',(#59));`;
    const store = new FakeStore(ifc('IFC4', BASE + body));
    expect(chooseBody(store, 50)!.rep).toBe(53);
    expect(chooseBody(store, 61)!.rep).toBe(63);
  });
});

describe('색', () => {
  const ITEM = `#103=IFCBLOCK(#4,1.,1.,1.);`;

  it('IFC2X3: IfcStyledItem → IfcPresentationStyleAssignment → IfcSurfaceStyleRendering(Transparency)', () => {
    const body =
      product(ITEM, '#103', { repType: 'CSG' }) +
      `
#70=IFCSTYLEDITEM(#103,(#71),$);
#71=IFCPRESENTATIONSTYLEASSIGNMENT((#72));
#72=IFCSURFACESTYLE($,.BOTH.,(#73));
#73=IFCSURFACESTYLERENDERING(#74,0.5,$,$,$,$,$,$,.NOTDEFINED.);
#74=IFCCOLOURRGB($,1.,0.,0.);`;
    const { batch, jobs } = run(body, 'IFC2X3');
    expect(jobs[0]!.colors).toEqual([[103, [1, 0, 0, 0.5]]]);
    expect(productOf(batch).pieces[0]!.color).toEqual([1, 0, 0, 0.5]);
  });

  it('IFC4: IfcStyledItem → IfcSurfaceStyle 바로, DiffuseColour 비율', () => {
    const body =
      product(ITEM, '#103', { repType: 'CSG' }) +
      `
#70=IFCSTYLEDITEM(#103,(#72),$);
#72=IFCSURFACESTYLE($,.POSITIVE.,(#73));
#73=IFCSURFACESTYLERENDERING(#74,0.25,IFCNORMALISEDRATIOMEASURE(0.5),$,$,$,$,$,.FLAT.);
#74=IFCCOLOURRGB('green',0.,1.,0.);`;
    const { jobs } = run(body, 'IFC4');
    expect(jobs[0]!.colors).toEqual([[103, [0, 0.5, 0, 0.75]]]);
  });

  it('재질 스타일(층 집합 사용 — 형식에서 물려받음), 도면층 스타일, 클래스 기본색', () => {
    const material = `
#80=IFCRELASSOCIATESMATERIAL('gm',$,$,$,(#90),#81);
#81=IFCMATERIALLAYERSETUSAGE(#82,.AXIS2.,.POSITIVE.,0.,$);
#82=IFCMATERIALLAYERSET((#83),'set',$);
#83=IFCMATERIALLAYER(#84,0.2,$,$,$,$,$);
#84=IFCMATERIAL('concrete',$,$);
#85=IFCMATERIALDEFINITIONREPRESENTATION($,$,(#86),#84);
#86=IFCSTYLEDREPRESENTATION(#6,'Style','Material',(#87));
#87=IFCSTYLEDITEM($,(#88),$);
#88=IFCSURFACESTYLE($,.BOTH.,(#89));
#89=IFCSURFACESTYLESHADING(#91,$);
#91=IFCCOLOURRGB($,0.,0.,1.);
#90=IFCWALLTYPE('gt',$,'T',$,$,$,$,$,$,.STANDARD.);
#92=IFCRELDEFINESBYTYPE('gd',$,$,$,(#100),#90);`;
    const a = run(product(ITEM, '#103', { cls: 'IFCWALL', repType: 'CSG' }) + material, 'IFC4');
    expect(a.jobs[0]!.colors).toEqual([[103, [0, 0, 1, 1]]]);
    const layer = `
#95=IFCPRESENTATIONLAYERWITHSTYLE('L',$,(#103),$,.T.,.F.,.F.,(#96));
#96=IFCSURFACESTYLE($,.BOTH.,(#97));
#97=IFCSURFACESTYLESHADING(#98,0.);
#98=IFCCOLOURRGB($,0.2,0.4,0.6);`;
    const b = run(product(ITEM, '#103', { repType: 'CSG' }) + layer, 'IFC4');
    expect(b.jobs[0]!.colors).toEqual([[103, [0.2, 0.4, 0.6, 1]]]);
    const c = run(product(ITEM, '#103', { cls: 'IFCWINDOW', repType: 'CSG' }), 'IFC4');
    expect(c.jobs[0]!.colors[0]![1][3]).toBeLessThan(1);
    const d = run(product(ITEM, '#103', { cls: 'IFCWALLSTANDARDCASE', repType: 'CSG' }), 'IFC2X3');
    expect(d.jobs[0]!.colors[0]![1]).toEqual([0.86, 0.84, 0.79, 1]);
  });

  it('사상 항목 안쪽 항목의 스타일이 감싼 사상 항목 색보다 먼저', () => {
    const body =
      MAP +
      `
#156=IFCBLOCK(#4,1.,1.,1.);
#151=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#152,#156));
#70=IFCSTYLEDITEM(#156,(#72),$);
#72=IFCSURFACESTYLE($,.BOTH.,(#73));
#73=IFCSURFACESTYLESHADING(#74,$);
#74=IFCCOLOURRGB($,1.,1.,0.);
#75=IFCSTYLEDITEM(#103,(#76),$);
#76=IFCSURFACESTYLE($,.BOTH.,(#77));
#77=IFCSURFACESTYLESHADING(#78,$);
#78=IFCCOLOURRGB($,0.,1.,1.);` +
      product(`#103=IFCMAPPEDITEM(#150,$);`, '#103', { repType: 'MappedRepresentation' });
    const text = ifc('IFC4', BASE + body).replace(/#151=IFCSHAPEREPRESENTATION\(#6,'Body','SweptSolid',\(#152\)\);\n/, '');
    const store = new FakeStore(text);
    resetGeometrySession(store);
    expect(resolveItemColors(store, 100, [103])).toEqual([[103, [0, 1, 1, 1]]]);
    const job = planProductJob(store, 100, M)!;
    const batch = buildProducts(store, [job], M);
    const colors = productOf(batch).pieces.map((p) => p.color);
    expect(colors).toContainEqual([1, 1, 0, 1]);
    expect(colors).toContainEqual([0, 1, 1, 1]);
    expect(productOf(batch).pieces.every((p) => meshOf(batch, p.mesh).key.startsWith('rm'))).toBe(true);
  });
});
