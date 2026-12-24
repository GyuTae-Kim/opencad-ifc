import { describe, expect, it, vi } from 'vitest';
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

  // 74차: 처음 쓴 제품이 제 형상에 시간을 다 써 형식을 덜 만들면, 전에는 나머지 제품도 모두 덜 만든 모양으로 말없이 나왔다
  it('시간이 모자라 덜 만든 형식은 시간이 남은 다음 제품이 온전히 만든다', () => {
    const block = (id: number, at: number, size: string): string => `\n#${id}=IFCBLOCK(#${id + 1},${size});\n#${id + 1}=IFCAXIS2PLACEMENT3D(#${id + 2},$,$);\n#${id + 2}=IFCCARTESIANPOINT((${at}.,${at}.,-1.));`;
    /** 4×4×1 판에서 1×1 구멍을 판 것 */
    const holed = (id: number): string => `${block(id, 0, '4.,4.,1.')}${block(id + 3, 1, '1.,1.,3.')}\n#${id + 6}=IFCBOOLEANRESULT(.DIFFERENCE.,#${id},#${id + 3});`;
    const own = [600, 610, 620, 630, 640, 650];
    const mapped = (id: number): string => `\n#${id}=IFCMAPPEDITEM(#500,#510);`;
    const body =
      `\n#500=IFCREPRESENTATIONMAP(#4,#501);\n#501=IFCSHAPEREPRESENTATION(#6,'Body','CSG',(#526));\n#510=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#1,$,$);${holed(520)}` +
      product(own.map(holed).join('') + mapped(103), `${own.map((id) => `#${id + 6}`).join()},#103`, { repType: 'CSG' }) +
      [110, 120].map((id) => product(mapped(id + 3), `#${id + 3}`, { id, repType: 'MappedRepresentation' })).join('');
    // 시계는 물을 때마다 1 ms씩 간다: 제 판 여섯을 파면 다섯을 넘긴다
    let ms = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => ms++);
    try {
      const { batch } = run(body, 'IFC4', { budgetMs: 6 }, [100, 110, 120]);
      expect(batch.products.map((p) => p.status)).toEqual(['partial', 'ok', 'ok']);
      expect([110, 120].map((id) => Math.round(volumeOf(batch, id) * 1e6) / 1e6)).toEqual([15, 15]);
      expect([...new Set(batch.warnings.map((w) => `${w.id} ${w.code}`))]).toEqual(['100 time-budget']);
    } finally {
      clock.mockRestore();
    }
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

  describe('격자 배치·선형 배치·변환 연산자(32차)', () => {
    const num = (x: number) => (Number.isInteger(x) ? `${x}.` : `${x}`);
    const pt = (id: number, ...c: number[]) => `#${id}=IFCCARTESIANPOINT((${c.map(num).join(',')}));\n`;
    const dir = (id: number, ...c: number[]) => pt(id, ...c).replace('CARTESIANPOINT', 'DIRECTION');
    const line = (id: number, ...pts: number[][]) => `#${id}=IFCPOLYLINE((${pts.map((_, i) => `#${id + 1 + i}`).join(',')}));\n${pts.map((p, i) => pt(id + 1 + i, ...p)).join('')}`;
    /** 국소 (0,0,0)~(1,2,3) 상자를 배치 #30에 놓은 제품의 장면 상자 */
    const boxOf = (body: string, schema: 'IFC4' | 'IFC4X3' = 'IFC4', item = '#103=IFCBLOCK(#4,1.,2.,3.);\n', placement = '#30') => {
      const { batch } = run(body + product(item, '#103', { placement, repType: 'CSG' }), schema);
      return { box: Array.from(productOf(batch).bbox).map((x) => Math.round(x * 1e4) / 1e4 + 0), warn: batch.warnings.map((w) => w.code), status: productOf(batch).status };
    };
    const at = (body: string, schema?: 'IFC4' | 'IFC4X3') => {
      const r = boxOf(body, schema);
      expect(r.warn).toEqual([]);
      return r.box;
    };
    /** 90° 돌고 (100,0,0)으로 옮긴 배치 #20 */
    const TURNED = `#20=IFCLOCALPLACEMENT($,#21);\n#21=IFCAXIS2PLACEMENT3D(#22,#2,#8);\n${pt(22, 100, 0, 0)}`;

    /** 축 A(#41)와 1(#42)의 격자, 교점 배치 #30 */
    const grid = (a: string, b: string, o: { at?: string; sense?: string; axes?: string; off?: string; ref?: string; rel?: string } = {}) =>
      `#40=IFCGRID('gg',$,$,$,$,${o.at ?? '#7'},$,(#41),(#42),$,$);\n#41=IFCGRIDAXIS('A',#50,${o.sense ?? '.T.'});\n#42=IFCGRIDAXIS('1',#60,.T.);\n${a}${b}` +
      `#30=IFCGRIDPLACEMENT(${o.rel ?? ''}#31,${o.ref ?? '$'});\n#31=IFCVIRTUALGRIDINTERSECTION((${o.axes ?? '#41,#42'}),(${o.off ?? '0.,0.'}));\n`;
    const A = line(50, [0, 1], [10, 1]);
    const ONE = line(60, [3, -5], [3, 5]);

    it('격자: PlacementRefDirection이 없으면 x축은 첫 축의 접선(SameSense 거꾸로면 반대쪽)', () => {
      expect(at(grid(A, ONE))).toEqual([3, 1, 0, 4, 3, 3]);
      expect(at(grid(A, ONE, { axes: '#42,#41' }))).toEqual([1, 1, 0, 3, 2, 3]);
      expect(at(grid(A, ONE, { sense: '.F.' }))).toEqual([2, -1, 0, 3, 1, 3]);
      // 방향을 적으면 그 방향, 띄움은 진행 방향 왼쪽이 양수
      expect(at(grid(A, ONE, { axes: '#42,#41', ref: '#3' }))).toEqual([3, 1, 0, 4, 3, 3]);
      expect(at(grid(A, ONE, { off: '0.5,1.,2.' }))).toEqual([2, 1.5, 2, 3, 3.5, 5]);
    });

    it('격자: 축이 IfcLine·잘린 직선·IfcIndexedPolyCurve·원호여도 교점에 놓는다', () => {
      const ray = (id: number, o: number[], d: number[]) => `#${id}=IFCLINE(#${id + 1},#${id + 2});\n${pt(id + 1, ...o)}#${id + 2}=IFCVECTOR(#${id + 3},1.);\n${dir(id + 3, ...d)}`;
      const cut = `#60=IFCTRIMMEDCURVE(#65,(IFCPARAMETERVALUE(0.)),(IFCPARAMETERVALUE(9.)),.T.,.PARAMETER.);\n${ray(65, [3, -5], [0, 1])}`;
      expect(at(grid(ray(50, [0, 1], [1, 0]), cut))).toEqual([3, 1, 0, 4, 3, 3]);
      expect(at(grid('#50=IFCINDEXEDPOLYCURVE(#51,$,.F.);\n#51=IFCCARTESIANPOINTLIST2D(((0.,1.),(10.,1.)));\n', ONE))).toEqual([3, 1, 0, 4, 3, 3]);
      // 반지름 5의 호와 +X 축: 교점 (5,0), 접선 +Y. 왼쪽(안쪽)으로 1 띄우면 (4,0)
      const arc = `#50=IFCTRIMMEDCURVE(#51,(#52),(#53),.T.,.CARTESIAN.);\n#51=IFCCIRCLE(#9,5.);\n${pt(52, 0, -5)}${pt(53, 0, 5)}`;
      const axis = line(60, [0, 0], [10, 0]);
      expect(at(grid(arc, axis))).toEqual([3, 0, 0, 5, 1, 3]);
      expect(at(grid(arc, axis, { off: '1.,0.', ref: '#3' }))).toEqual([4, 0, 0, 5, 2, 3]);
    });

    it('격자의 배치 위에 놓는다(IFC4X3의 PlacementRelTo도 두 번 곱하지 않는다)', () => {
      expect(at(TURNED + grid(A, ONE, { at: '#20' }))).toEqual([97, 3, 0, 99, 4, 3]);
      expect(at(TURNED + grid(A, ONE, { at: '#20', rel: '#20,' }), 'IFC4X3')).toEqual([97, 3, 0, 99, 4, 3]);
    });

    /** IfcLinearPlacement #30: 곡선 #70을 따라 잰 자리 */
    const along = (s: string, basis: string, o: { off?: string; axes?: string; rel?: string; cart?: string } = {}) =>
      `#30=IFCLINEARPLACEMENT(${o.rel ?? '$'},#31,${o.cart ?? '$'});\n#31=IFCAXIS2PLACEMENTLINEAR(#32,${o.axes ?? '$,$'});\n#32=IFCPOINTBYDISTANCEEXPRESSION(${s},${o.off ?? '$,$,$'},#70);\n${basis}`;
    const BEND = line(70, [0, 0, 0], [10, 0, 0], [10, 20, 0]);
    const far = (d: number) => `IFCLENGTHMEASURE(${num(d)})`;

    it('선형 배치: 꺾은선을 따라 잰 거리·띄움·방향·부모 배치', () => {
      expect(at(along(far(4), BEND), 'IFC4X3')).toEqual([4, 0, 0, 5, 2, 3]);
      expect(at(along(far(15), BEND), 'IFC4X3')).toEqual([8, 5, 0, 10, 6, 3]);
      expect(at(along(far(10), BEND), 'IFC4X3')).toEqual([10, 0, 0, 11, 2, 3]); // 꺾인 자리는 앞 토막의 접선
      expect(at(along(far(4), BEND, { off: '1.,2.,0.5' }), 'IFC4X3')).toEqual([4.5, 1, 2, 5.5, 3, 5]); // 왼쪽 1, 위 2, 앞 0.5
      expect(at(along(far(4), BEND, { axes: '#2,#8' }), 'IFC4X3')).toEqual([2, 0, 0, 4, 1, 3]); // 곡선 틀에서 읽는 RefDirection
      expect(at(TURNED + along(far(4), BEND, { rel: '#20' }), 'IFC4X3')).toEqual([98, 4, 0, 100, 5, 3]);
      // 오르막 3:4 — z축은 접선을 담은 수직면 안
      expect(at(along(far(5), line(70, [0, 0, 0], [8, 0, 6])), 'IFC4X3')).toEqual([2.2, 0, 3, 4.8, 2, 6]);
      // 반지름 10의 4분의 1 원호 끝
      const arc = `#70=IFCINDEXEDPOLYCURVE(#71,(IFCARCINDEX((1,2,3))),.F.);\n#71=IFCCARTESIANPOINTLIST2D(((0.,0.),(${10 * Math.SQRT1_2},${10 - 10 * Math.SQRT1_2}),(10.,10.)));\n`;
      expect(at(along(far(5 * Math.PI), arc), 'IFC4X3')).toEqual([8, 10, 0, 10, 11, 3]);
    });

    it('선형 배치: CartesianPosition이 있으면 그 자리, 읽지 못하는 바탕 곡선이면 부모 자리에 두고 알린다', () => {
      const gradient = '#70=IFCGRADIENTCURVE((),.F.,$,$);\n';
      const cart = `#33=IFCAXIS2PLACEMENT3D(#34,$,$);\n${pt(34, 7, 0, 0)}`;
      expect(at(along(far(4), gradient, { cart: '#33' }) + cart, 'IFC4X3')).toEqual([7, 0, 0, 8, 2, 3]);
      const r = boxOf(TURNED + along(far(4), gradient, { rel: '#20' }), 'IFC4X3');
      expect(r).toEqual({ box: [98, 0, 0, 100, 1, 3], warn: ['linear-placement'], status: 'partial' });
      // 한 토막만 읽히는 복합 곡선은 길이가 어긋나니 쓰지 않는다 — 같은 곡선을 두 번째로 쓰는 배치도
      const part = `#70=IFCCOMPOSITECURVE((#71,#72),.F.);\n#71=IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,#73);\n#72=IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,#80);\n#73=IFCGRADIENTCURVE((),.F.,$,$);\n${line(80, [0, 0, 0], [10, 0, 0])}`;
      const store = new FakeStore(ifc('IFC4X3', BASE + along(far(4), part) + '#35=IFCLINEARPLACEMENT($,#31,$);\n'));
      const warns: string[] = [];
      for (const id of [30, 35]) expect(worldMatrix(store, id, { warn: (c) => warns.push(c) })[12]).toBe(0);
      expect(warns).toEqual(['linear-placement', 'linear-placement']);
    });

    it('3D 변환 연산자에 Axis2가 없으면 y축은 (0,1,0)의 투영(IfcSecondProjAxis)', () => {
      const mapped = (op: string) => boxOf('', 'IFC4', `#103=IFCMAPPEDITEM(#150,#104);\n#150=IFCREPRESENTATIONMAP(#4,#151);\n#151=IFCSHAPEREPRESENTATION(#6,'Body','CSG',(#152));\n#152=IFCBLOCK(#4,1.,2.,3.);\n#104=IFCCARTESIANTRANSFORMATIONOPERATOR3D(${op});\n${dir(160, -1, 0, 0)}${dir(161, 0, 0, -1)}${dir(162, 0.8, 0.6, 0)}${dir(163, 0, -1, 0)}`, '#7').box;
      expect(mapped('#160,$,#1,$,$')).toEqual([-1, 0, 0, 0, 2, 3]); // x 거울
      expect(mapped('$,$,#1,$,#161')).toEqual([0, 0, -3, 1, 2, 0]); // z 거울
      expect(mapped('#160,#163,#1,$,$')).toEqual([-1, -2, 0, 0, 0, 3]); // Axis2까지 적은 180° 회전
      expect(mapped('#162,$,#1,$,$')).toEqual([-1.2, 0, 0, 0.8, 2.2, 3]); // 36.87° 회전
      expect(mapped('#8,$,#1,$,$')).toEqual([-2, 0, 0, 0, 1, 3]); // x축이 +Y(투영이 남지 않음) → 오른손
    });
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

  // 74차: 재질이나 형식 하나에 요소 수천 개를 묶은 파일에서 요소마다 그 목록을 훑으면 요소 수의 제곱만큼 걸린다
  it('재질이나 형식 하나에 묶인 요소가 많아도 요소마다 그 목록을 훑지 않는다', () => {
    const ids = [100, 110, 120, 130];
    const walls = ids.map((id) => product(block(id + 3, id), `#${id + 3}`, { id, cls: 'IFCWALL', repType: 'CSG' })).join('');
    const list = ids.map((id) => `#${id}`).join(',');
    const { store } = run(
      `${walls}\n#270=IFCWALLTYPE('gt',$,'T',$,$,$,$,$,$,.STANDARD.);\n#271=IFCRELDEFINESBYTYPE('gd',$,$,$,(${list}),#270);\n#240=IFCRELASSOCIATESMATERIAL('a',$,$,$,(#100,#110),#230);` +
        `${style(220, '1.,0.,0.')}${material(230, 220)}${style(210, '0.,1.,0.')}${material(250, 210)}${assign(260, 270, 250)}`,
      'IFC4',
      {},
      ids,
    );
    const read = vi.spyOn(store, 'attr');
    const colors = ids.map((id) => resolveItemColors(store, id, [id + 3])[0]![1].slice(0, 3));
    // 둘은 제 재질, 둘은 형식의 재질
    expect(colors).toEqual([[1, 0, 0], [1, 0, 0], [0, 1, 0], [0, 1, 0]]);
    expect(read.mock.calls.filter(([, name]) => name === 'RelatedObjects')).toEqual([]);
    read.mockRestore();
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

    it('사상으로 놓은 면 모임', () => {
      const mapped = `#103=IFCMAPPEDITEM(#400,$);\n#400=IFCREPRESENTATIONMAP(#4,#401);\n#401=IFCSHAPEREPRESENTATION(#6,'Body','Tessellation',(#410));\n${tri(410)}`;
      expect(faces(mapped, map(byTri, '$', 410))).toMatchObject({ left: ['1 0 0 1'], right: ['0 0 1 1'] });
    });

    it('사상으로 함께 쓰는 불리언도 색 번호 없는 면은 제품마다 제 항목 색(32차)', () => {
      // 표가 붙은 면 모임 − 멀리 떨어진 상자. 왼쪽만 빨강이고 오른쪽은 번호가 없다
      const shared = `#400=IFCREPRESENTATIONMAP(#4,#401);\n#401=IFCSHAPEREPRESENTATION(#6,'Body','CSG',(#402));\n#402=IFCBOOLEANRESULT(.DIFFERENCE.,#410,#403);\n#403=IFCBLOCK(#404,1.,1.,1.);\n#404=IFCAXIS2PLACEMENT3D(#405,$,$);\n#405=IFCCARTESIANPOINT((9.,9.,9.));\n${tri(410)}`;
      const item = '#103=IFCMAPPEDITEM(#400,$);\n';
      const second = `\n#500=IFCDOOR('g5',$,'D',$,$,#7,#501,$);\n#501=IFCPRODUCTDEFINITIONSHAPE($,$,(#502));\n#502=IFCSHAPEREPRESENTATION(#6,'Body','MappedRepresentation',(#503));\n#503=IFCMAPPEDITEM(#400,$);`;
      const { batch } = run(product(item, '#103', { cls: 'IFCWALL', repType: 'MappedRepresentation' }) + shared + map(byTri.map((c) => (c === 2 ? 0 : 1)), '$', 410) + second, 'IFC4', { budgetMs: 1e6 }, [100, 500]);
      const rights = [100, 500].map((id) => {
        const m = meshOf(batch, batch.products.find((p) => p.id === id)!.pieces[0]!.mesh);
        const cols = new Set<string>();
        for (let t = 0; t < m.indices.length; t += 3) if ([0, 1, 2].reduce((s, k) => s + m.positions[m.indices[t + k]! * 3]!, 0) > 3) cols.add(Array.from(m.colors!.subarray(m.indices[t]! * 4, m.indices[t]! * 4 + 3)).map((x) => x.toFixed(3)).join(' '));
        return [...cols];
      });
      expect(rights.map((r) => r.length)).toEqual([1, 1]);
      expect(rights[0]).not.toEqual(rights[1]);
    });

    /** 색마다 겉넓이 */
    const areas = (batch: ReturnType<typeof faces>['batch']) => {
      const out: Record<string, number> = {};
      for (const piece of productOf(batch).pieces) {
        const m = meshOf(batch, piece.mesh);
        for (let t = 0; t < m.indices.length; t += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => Array.from(m.positions.subarray(m.indices[t + k]! * 3, m.indices[t + k]! * 3 + 3))) as [number[], number[], number[]];
          const [u, v] = [b, c].map((p) => p.map((x, i) => x - a[i]!)) as [number[], number[]];
          const col = (m.colors ? Array.from(m.colors.subarray(m.indices[t]! * 4, m.indices[t]! * 4 + 4)) : piece.color).map((x) => Number(x.toFixed(3))).join(' ');
          out[col] = (out[col] ?? 0) + Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
        }
      }
      return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Math.round(v * 1e4) / 1e4]));
    };
    const RED = '1 0 0 1';
    const BLUE = '0 0 1 1';
    const GREEN = '0 1 0 1';
    /** 윗면 두 장(3·4번째)만 파랑: 빨강 8, 파랑 2 */
    const LID = Q.map((_, i) => (i === 2 || i === 3 ? 2 : 1));
    /** (x0, y0)에서 0.5×0.5로 위아래를 꿰뚫는 개구부 */
    const hole = (id: number, x0: number, y0: number) => `\n#${id}=IFCRELVOIDSELEMENT('gv${id}',$,$,$,#100,#${id + 1});\n#${id + 1}=IFCOPENINGELEMENT('go${id}',$,'O',$,$,#7,#${id + 2},$,$);\n#${id + 2}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${id + 3}));\n#${id + 3}=IFCSHAPEREPRESENTATION(#6,'Body','CSG',(#${id + 4}));\n#${id + 4}=IFCBLOCK(#${id + 5},0.5,0.5,5.);\n#${id + 5}=IFCAXIS2PLACEMENT3D(#${id + 6},$,$);\n#${id + 6}=IFCCARTESIANPOINT((${x0},${y0},-1.));`;
    const sound = (batch: ReturnType<typeof faces>['batch'], volume: number) => {
      close(volumeOf(batch), volume, 1e-6);
      expect(batch.meshes.map((m) => m.closed)).toEqual([true]);
      expect(batch.warnings).toEqual([]);
    };

    it('개구부로 잘려도 면마다 제 색이 남고, 새로 생긴 면은 가장 넓게 쓴 색(32차)', () => {
      for (const [items, idx] of [[tri(), LID.flatMap((c) => [c, c])], [poly, LID]] as const) {
        const one = faces(items, map([...idx]) + hole(600, 0.75, 0.25)).batch;
        expect(areas(one)).toEqual({ [RED]: 8 - 0.25 + 2, [BLUE]: 2 - 0.25 });
        sound(one, 2 - 0.25);
        const two = faces(items, map([...idx]) + hole(600, 0.5, 0.25) + hole(620, 1, 0.25)).batch; // 색 경계에서 맞닿은 둘
        expect(areas(two)).toEqual({ [RED]: 8 - 0.5 + 3, [BLUE]: 2 - 0.5 });
        sound(two, 2 - 0.5);
      }
    });

    it('번호가 없는 면이 가장 넓으면 새 면은 항목 색 — 작은 한 면의 색으로 물들지 않는다', () => {
      const green = `\n#70=IFCSTYLEDITEM(#103,(#200),$);${style(200, '0.,1.,0.')}`;
      const { batch } = faces(tri(), map(Q.flatMap((_, i) => (i === 8 ? [1, 1] : [0, 0]))) + green + hole(600, 0.75, 0.25));
      expect(areas(batch)).toEqual({ [RED]: 1, [GREEN]: 9 - 0.5 + 2 });
      sound(batch, 2 - 0.25);
    });

    it('불리언의 첫째 피연산자: 반공간으로 자른 면 모임도 면마다 색, 빼는 쪽의 색은 옮지 않는다', () => {
      const lid = LID.flatMap((c) => [c, c]);
      const half = `\n#130=IFCHALFSPACESOLID(#131,.T.);\n#131=IFCPLANE(#132);\n#132=IFCAXIS2PLACEMENT3D(#133,$,$);\n#133=IFCCARTESIANPOINT((0.,0.,0.5));`;
      const { batch } = faces(`#103=IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,#410,#130);\n${tri(410)}${half}`, map(lid, '$', 410));
      expect(areas(batch)).toEqual({ [RED]: 3 + 2, [BLUE]: 2 }); // 위 절반: 옆 6 × 0.5 + 새 바닥 2, 윗면 2
      sound(batch, 1);
      const block = '\n#140=IFCBLOCK(#4,2.,1.,0.5);';
      const other = faces(`#103=IFCBOOLEANRESULT(.DIFFERENCE.,#140,#410);\n${tri(410)}${block.replace('0.5)', '3.)')}`, map(lid, '$', 410) + `\n#70=IFCSTYLEDITEM(#103,(#200),$);${style(200, '0.,1.,0.')}`);
      expect(areas(other.batch)).toEqual({ [GREEN]: 2 * 2 + 6 * 2 });
      sound(other.batch, 4);
    });
  });
});
