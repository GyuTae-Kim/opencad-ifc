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

  // ── 31차 ──
  /** 면 스타일 #id~#id+2 */
  const style = (id: number, rgb: string, transparency = '0.', side = 'BOTH') => `
#${id}=IFCSURFACESTYLE($,.${side}.,(#${id + 1}));
#${id + 1}=IFCSURFACESTYLESHADING(#${id + 2},${transparency});
#${id + 2}=IFCCOLOURRGB($,${rgb});`;
  /** 재질 #id(스타일이 있으면 표현 #id+1~#id+3) */
  const material = (id: number, styleId = 0) =>
    `\n#${id}=IFCMATERIAL('m${id}',$,$);` +
    (styleId ? `\n#${id + 1}=IFCMATERIALDEFINITIONREPRESENTATION($,$,(#${id + 2}),#${id});\n#${id + 2}=IFCSTYLEDREPRESENTATION(#6,'Style','Material',(#${id + 3}));\n#${id + 3}=IFCSTYLEDITEM($,(#${styleId}),$);` : '');
  const assign = (id: number, obj: number, mat: number) => `\n#${id}=IFCRELASSOCIATESMATERIAL('a${id}',$,$,$,(#${obj}),#${mat});`;
  /** x에 놓은 1×1×1 상자 #id~#id+2 */
  const block = (id: number, x: number) => `\n#${id}=IFCBLOCK(#${id + 1},1.,1.,1.);\n#${id + 1}=IFCAXIS2PLACEMENT3D(#${id + 2},$,$);\n#${id + 2}=IFCCARTESIANPOINT((${x}.,0.,0.));`;
  /** 조각마다 [가장 작은 x, 색] */
  const pieces = (body: string, schema: 'IFC4' | 'IFC2X3' = 'IFC4') => {
    const { batch } = run(body, schema);
    expect(batch.warnings).toEqual([]);
    return productOf(batch)
      .pieces.map((p) => {
        const xs = Array.from(meshOf(batch, p.mesh).positions).filter((_, k) => k % 3 === 0);
        return [Math.round(Math.min(...xs) + (p.matrix ? p.matrix[12]! : 0)), p.color.map((v) => Number(v.toFixed(3)))] as [number, number[]];
      })
      .sort((a, b) => a[0] - b[0]);
  };
  const WINDOW = [0.55, 0.74, 0.88, 0.4];

  it('면 스타일이 여럿이면 바깥 면(Side가 NEGATIVE가 아닌 것)의 색(31차)', () => {
    const inner = style(200, '1.,0.,0.', '0.', 'NEGATIVE');
    const outer = style(210, '0.,0.,1.', '0.', 'POSITIVE');
    const item = product(block(103, 0), '#103', { repType: 'CSG' });
    expect(pieces(`${item}\n#70=IFCSTYLEDITEM(#103,(#200,#210),$);${inner}${outer}`)).toEqual([[0, [0, 0, 1, 1]]]);
    expect(pieces(`${item}\n#70=IFCSTYLEDITEM(#103,(#71),$);\n#71=IFCPRESENTATIONSTYLEASSIGNMENT((#200,#210));${(inner + outer).replaceAll(',0.);', ');')}`, 'IFC2X3')).toEqual([[0, [0, 0, 1, 1]]]);
    // 안쪽 면 스타일뿐이면 전처럼 그것
    expect(pieces(`${item}\n#70=IFCSTYLEDITEM(#103,(#200),$);${inner}`)).toEqual([[0, [1, 0, 0, 1]]]);
  });

  it('요소에 재질이 있으면 형식의 재질 색을 빌리지 않는다. 없으면 형식의 것(31차)', () => {
    const type = `\n#270=IFCWALLTYPE('gt',$,'T',$,$,$,$,$,$,.STANDARD.);\n#271=IFCRELDEFINESBYTYPE('gd',$,$,$,(#100),#270);${style(210, '0.,1.,0.')}${material(250, 210)}${assign(260, 270, 250)}`;
    const wall = product(block(103, 0), '#103', { cls: 'IFCWALL', repType: 'CSG' }) + type;
    expect(pieces(wall)).toEqual([[0, [0, 1, 0, 1]]]);
    expect(pieces(wall + material(230) + assign(240, 100, 230))).toEqual([[0, [0.86, 0.84, 0.79, 1]]]);
    expect(pieces(wall + style(220, '1.,0.,0.') + material(230, 220) + assign(240, 100, 230))).toEqual([[0, [1, 0, 0, 1]]]);
  });

  describe('구성 재질과 형상 부분의 이름이 같으면 그 재질의 색(31차)', () => {
    const FRAME = [0.5, 0.25, 0.125, 1];
    const GLASS = [0.5, 0.75, 1, 0.25];
    const set = (lining: number, glazing = 210) =>
      `\n#300=IFCMATERIALCONSTITUENTSET('w',$,(#301,#302));\n#301=IFCMATERIALCONSTITUENT('Lining',$,#310,$,$);\n#302=IFCMATERIALCONSTITUENT('Glazing',$,#320,$,$);` +
      material(310, lining) + material(320, glazing) + style(200, '0.5,0.25,0.125') + style(210, '0.5,0.75,1.', '0.75');
    const aspect = (id: number, name: string, item: number, of: number) => `\n#${id}=IFCSHAPEASPECT((#${id + 1}),'${name}',$,.U.,#${of});\n#${id + 1}=IFCSHAPEREPRESENTATION(#6,'Body','CSG',(#${item}));`;

    it('제품의 표현에 바로 놓은 창틀과 유리', () => {
      const body = product(block(110, 0) + block(120, 2), '#110,#120', { cls: 'IFCWINDOW', repType: 'CSG' }) + assign(330, 100, 300) + aspect(340, 'Lining', 110, 101) + aspect(350, 'Glazing', 120, 101);
      expect(pieces(body + set(200))).toEqual([[0, FRAME], [2, GLASS]]);
      // 창틀의 재질에 색이 없으면 유리 색을 빌리지 않고 클래스 색
      expect(pieces(body + set(0))).toEqual([[0, WINDOW], [2, GLASS]]);
      // 형상 부분이 없으면(이름이 다르면) 전처럼 색이 있는 첫 구성
      expect(pieces(body.replace("'Lining',$,.U.", "'Frame',$,.U.").replace("'Glazing',$,.U.", "'Pane',$,.U.") + set(200))).toEqual([[0, FRAME]]);
    });

    it('형식의 사상과 형식의 재질: 두 창이 부분마다 그물을 나눠 쓰고, 거울로 놓아 구워도 같다', () => {
      const map = `\n#400=IFCREPRESENTATIONMAP(#4,#401);\n#401=IFCSHAPEREPRESENTATION(#6,'Body','CSG',(#410,#420));${block(410, 0)}${block(420, 2)}`;
      const type = `\n#270=IFCWINDOWTYPE('gt',$,'T',$,$,$,(#400),$,$,.WINDOW.,.SINGLE_PANEL.,$,$);\n#271=IFCRELDEFINESBYTYPE('gd',$,$,$,(#100,#500),#270);`;
      const rest = map + type + set(200) + assign(330, 270, 300) + aspect(340, 'Lining', 410, 400) + aspect(350, 'Glazing', 420, 400);
      const win = (id: number, target: string) => product(`#${id + 3}=IFCMAPPEDITEM(#400,${target});`, `#${id + 3}`, { id, cls: 'IFCWINDOW', repType: 'MappedRepresentation' });
      const body = win(100, '$') + win(500, '$') + rest;
      expect(pieces(body)).toEqual([[0, FRAME], [2, GLASS]]);
      const { batch } = run(body, 'IFC4', {}, [100, 500]);
      expect(batch.meshes.length).toBe(2);
      expect(productOf(batch, 500).pieces.map((p) => p.mesh)).toEqual(productOf(batch, 100).pieces.map((p) => p.mesh));
      // 사상 항목에 바로 단 스타일은 재질보다 먼저
      const magenta = pieces(`${body}\n#70=IFCSTYLEDITEM(#103,(#220),$);${style(220, '1.,0.,1.')}`);
      expect(magenta.map(([, c]) => c)).toEqual([[1, 0, 1, 1], [1, 0, 1, 1]]);
      // 거울(z를 뒤집음)은 굽는 길
      const mirror = win(100, '#430') + `\n#430=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#1,1.,#431);\n#431=IFCDIRECTION((0.,0.,-1.));\n` + rest;
      expect(pieces(mirror)).toEqual([[0, FRAME], [2, GLASS]]);
    });
  });

  it('불리언 결과에 스타일이 없으면 첫째 피연산자의 스타일, 있으면 결과의 것(31차)', () => {
    const cut = product(`${block(110, 0)}${block(120, 5)}\n#103=IFCBOOLEANRESULT(.DIFFERENCE.,#110,#120);`, '#103', { cls: 'IFCWALL', repType: 'CSG' });
    const red = `\n#70=IFCSTYLEDITEM(#110,(#200),$);${style(200, '1.,0.,0.')}`;
    expect(pieces(cut + red)).toEqual([[0, [1, 0, 0, 1]]]);
    expect(pieces(`${cut}${red}\n#71=IFCSTYLEDITEM(#103,(#210),$);${style(210, '0.,0.,1.')}`)).toEqual([[0, [0, 0, 1, 1]]]);
    // 둘째(빼는 것)의 스타일은 쓰지 않는다
    expect(pieces(`${cut}${red.replace('#110', '#120')}`)).toEqual([[0, [0.86, 0.84, 0.79, 1]]]);
  });

  describe('면마다 색(IfcIndexedColourMap)(31차)', () => {
    // 2×1×1 상자: 면마다 x = 1에서 나뉜 두 장(1·2 = 바닥, …)과 두 끝
    const P = [0, 1].flatMap((z) => [0, 1].flatMap((y) => [0, 1, 2].map((x) => `(${x}.,${y}.,${z}.)`)));
    const Q = [[1, 4, 5, 2], [2, 5, 6, 3], [7, 8, 11, 10], [8, 9, 12, 11], [1, 2, 8, 7], [2, 3, 9, 8], [4, 10, 11, 5], [5, 11, 12, 6], [1, 7, 10, 4], [3, 6, 12, 9]];
    const POINTS = `\n#111=IFCCARTESIANPOINTLIST3D((${P.join(',')}));`;
    const tri = (id = 103) => `#${id}=IFCTRIANGULATEDFACESET(#111,$,.T.,(${Q.flatMap((q) => [`(${q[0]},${q[1]},${q[2]})`, `(${q[0]},${q[2]},${q[3]})`]).join(',')}),$);${POINTS}`;
    const poly = `#103=IFCPOLYGONALFACESET(#111,.T.,(${Q.map((_, i) => `#${120 + i}`).join(',')}),$);\n${Q.map((q, i) => `#${120 + i}=IFCINDEXEDPOLYGONALFACE((${q.join(',')}));`).join('\n')}${POINTS}`;
    /** 왼쪽 반은 1번(빨강), 오른쪽 반은 2번(파랑) */
    const byQuad = Q.map((_, i) => 1 + (i % 2));
    const byTri = byQuad.flatMap((c) => [c, c]);
    const map = (idx: number[], opacity = '$', set = 103, colours = '(1.,0.,0.),(0.,0.,1.)') => `\n#150=IFCINDEXEDCOLOURMAP(#${set},${opacity},#151,(${idx.join(',')}));\n#151=IFCCOLOURRGBLIST((${colours}));`;
    const faces = (items: string, extra = '', cls = 'IFCWALL') => {
      const { batch } = run(product(items, '#103', { cls, repType: 'Tessellation' }) + extra, 'IFC4', { budgetMs: 1e6 });
      const left = new Set<string>();
      const right = new Set<string>();
      for (const piece of productOf(batch).pieces) {
        const m = meshOf(batch, piece.mesh);
        expect(m.colors === undefined || m.colors.length === (m.positions.length / 3) * 4).toBe(true);
        for (let t = 0; t < m.indices.length; t += 3) {
          const v = [0, 1, 2].map((k) => m.indices[t + k]!);
          const cols = v.map((k) => (m.colors ? Array.from(m.colors.subarray(k * 4, k * 4 + 4)) : piece.color).map((x) => Number(x.toFixed(3))).join(' '));
          expect(new Set(cols).size).toBe(1); // 한 면은 한 색
          (v.reduce((s, k) => s + m.positions[k * 3]!, 0) < 3 ? left : right).add(cols[0]!);
        }
      }
      return { left: [...left], right: [...right], batch };
    };

    it('삼각형·다각형 면 모임의 면마다 색을 칠하고, 그물은 하나로 닫혀 있다', () => {
      for (const [items, idx] of [[tri(), byTri], [poly, byQuad]] as const) {
        const { left, right, batch } = faces(items, map([...idx]));
        expect([left, right]).toEqual([['1 0 0 1'], ['0 0 1 1']]);
        expect(batch.meshes.map((m) => m.closed)).toEqual([true]);
        close(volumeOf(batch), 2, 1e-6);
        expect(productOf(batch).status).toBe('ok');
      }
      // 0~255로 적은 색 목록
      expect(faces(tri(), map(byTri, '$', 103, '(255.,0.,0.),(0.,0.,51.)')).right).toEqual(['0 0 0.2 1']);
    });

    it('Opacity는 1이 불투명이고, IFC4 첫 판의 Overrides 자리는 그 스타일의 투명도', () => {
      const glass = faces(tri(), map(byTri, '0.25'));
      expect(glass.left).toEqual(['1 0 0 0.25']);
      expect(productOf(glass.batch).pieces[0]!.color[3]).toBe(0.25);
      expect(faces(tri(), map(byTri, '#201') + style(200, '0.,1.,0.', '0.25')).left).toEqual(['1 0 0 0.75']);
    });

    it('항목 스타일보다 먼저이고, 색 번호가 없거나 목록 밖인 면은 항목 색', () => {
      const green = `\n#70=IFCSTYLEDITEM(#103,(#200),$);${style(200, '0.,1.,0.')}`;
      expect(faces(tri(), map(byTri) + green)).toMatchObject({ left: ['1 0 0 1'], right: ['0 0 1 1'] });
      expect(faces(tri(), map(byTri.map((c) => (c === 2 ? 9 : c))) + green)).toMatchObject({ left: ['1 0 0 1'], right: ['0 1 0 1'] });
      expect(faces(tri(), map(byTri.slice(0, 2)) + green)).toMatchObject({ left: ['1 0 0 1', '0 1 0 1'], right: ['0 1 0 1'] });
      // 표가 없는 면 모임은 전처럼 항목 색 하나, 정점 색 없음
      const plain = faces(tri(), green);
      expect([plain.left, plain.batch.meshes[0]!.colors]).toEqual([['0 1 0 1'], undefined]);
    });

    it('사상으로 놓은 면 모임, 개구부에 잘려 면의 짝을 잃은 면 모임', () => {
      const mapped = `#103=IFCMAPPEDITEM(#400,$);\n#400=IFCREPRESENTATIONMAP(#4,#401);\n#401=IFCSHAPEREPRESENTATION(#6,'Body','Tessellation',(#410));\n${tri(410)}`;
      expect(faces(mapped, map(byTri, '$', 410))).toMatchObject({ left: ['1 0 0 1'], right: ['0 0 1 1'] });
      // 자른 뒤에는 가장 넓게 쓴 색 하나(여기서는 빨강 7면·파랑 3면)
      const hole = `\n#190=IFCRELVOIDSELEMENT('gv',$,$,$,#100,#600);\n#600=IFCOPENINGELEMENT('go',$,'O',$,$,#7,#601,$,$);\n#601=IFCPRODUCTDEFINITIONSHAPE($,$,(#602));\n#602=IFCSHAPEREPRESENTATION(#6,'Body','CSG',(#603));\n#603=IFCBLOCK(#604,0.5,0.5,5.);\n#604=IFCAXIS2PLACEMENT3D(#605,$,$);\n#605=IFCCARTESIANPOINT((0.25,0.25,-1.));`;
      const cut = faces(tri(), map(byQuad.flatMap((_, i) => (i < 7 ? [1, 1] : [2, 2]))) + hole);
      expect([cut.left, cut.right]).toEqual([['1 0 0 1'], ['1 0 0 1']]);
      close(volumeOf(cut.batch), 2 - 0.25, 1e-6);
      expect(cut.batch.meshes.map((m) => m.closed)).toEqual([true]);
    });
  });
});
