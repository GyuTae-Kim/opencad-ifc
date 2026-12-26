import { describe, expect, it } from 'vitest';
import { Geo, newCaches, profileOf } from '../../../src/ifc/geom';
import { area2 } from '../../../src/ifc/geom/util';
import { FakeStore, ifc } from './fakeStore';
import type { GeomOptions } from '../../../src/ifc/geom/util';
import { areaOf, BASE, closedOf, M, meshOf, product, productOf, run, volumeOf } from './helpers';

const close = (a: number, b: number, rel: number) => expect(Math.abs(a - b) / Math.abs(b)).toBeLessThan(rel);

describe('돌출 입체', () => {
  it('직사각형 돌출 = 넓이 × 깊이, 닫힘, 경계 상자', () => {
    const { batch } = run(
      product(
        `#103=IFCEXTRUDEDAREASOLID(#104,#4,#2,3.);
#104=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,2.,1.);`,
        '#103',
      ),
    );
    const p = productOf(batch);
    expect(p.status).toBe('ok');
    close(volumeOf(batch), 6, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
    expect(Array.from(p.bbox)).toEqual([-1, -0.5, 0, 1, 0.5, 3]);
    // 법선은 viewer3d packNormals 꼴(정점 4값, 넷째 0, 길이 127 안팎)
    const m = meshOf(batch, p.pieces[0]!.mesh);
    expect(m.normals.length).toBe((m.positions.length / 3) * 4);
    for (let i = 0; i < m.normals.length; i += 4) {
      expect(m.normals[i + 3]).toBe(0);
      expect(Math.abs(Math.hypot(m.normals[i]!, m.normals[i + 1]!, m.normals[i + 2]!) - 127)).toBeLessThan(2);
    }
    // 상자의 특징 모서리 12개(뚜껑 대각선은 빠진다)
    expect(m.edges!.length).toBe(12 * 6);
  });

  it('원 단면은 허용 오차 안, 옆면은 매끈한 법선', () => {
    const { batch } = run(
      product(
        `#103=IFCEXTRUDEDAREASOLID(#104,$,#2,2.);
#104=IFCCIRCLEPROFILEDEF(.AREA.,$,$,0.5);`,
        '#103',
      ),
    );
    close(volumeOf(batch), Math.PI * 0.25 * 2, 0.01);
    expect(closedOf(batch)).toEqual([true]);
  });

  it('구멍 있는 단면(IfcArbitraryProfileDefWithVoids — 방향이 틀린 구멍도)과 속 빈 직사각형', () => {
    const { batch } = run(
      product(
        `#103=IFCEXTRUDEDAREASOLID(#104,#4,#2,1.);
#104=IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,#105,(#106));
#105=IFCPOLYLINE((#110,#111,#112,#113,#110));
#106=IFCPOLYLINE((#120,#121,#122,#123,#120));
#110=IFCCARTESIANPOINT((0.,0.));
#111=IFCCARTESIANPOINT((4.,0.));
#112=IFCCARTESIANPOINT((4.,4.));
#113=IFCCARTESIANPOINT((0.,4.));
#120=IFCCARTESIANPOINT((1.,1.));
#121=IFCCARTESIANPOINT((3.,1.));
#122=IFCCARTESIANPOINT((3.,3.));
#123=IFCCARTESIANPOINT((1.,3.));
#130=IFCEXTRUDEDAREASOLID(#131,#4,#2,1.);
#131=IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,$,$,1.,1.,0.1,$,$);`,
        '#103,#130',
      ),
    );
    close(volumeOf(batch), 12 + 0.36, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });

  it('I형 단면 넓이(모깎기 포함)', () => {
    const b = 0.2, h = 0.3, tw = 0.01, tf = 0.015, r = 0.012;
    const { batch } = run(
      product(
        `#103=IFCEXTRUDEDAREASOLID(#104,#4,#2,1.);
#104=IFCISHAPEPROFILEDEF(.AREA.,$,#9,${b},${h},${tw},${tf},${r},$,$);`,
        '#103',
      ),
    );
    close(volumeOf(batch), 2 * b * tf + (h - 2 * tf) * tw + (4 - Math.PI) * r * r, 0.005);
  });

  it('형강 단면들(L·T·U·C·Z·사다리꼴·둥근 직사각형·타원)', () => {
    const store = new FakeStore(
      ifc(
        'IFC2X3',
        BASE +
          `
#200=IFCLSHAPEPROFILEDEF(.AREA.,$,#9,0.1,0.08,0.01,$,$,$,$,$);
#201=IFCTSHAPEPROFILEDEF(.AREA.,$,#9,0.2,0.1,0.01,0.02,$,$,$,$,$,$);
#202=IFCUSHAPEPROFILEDEF(.AREA.,$,#9,0.2,0.1,0.01,0.02,$,$,$,$);
#203=IFCCSHAPEPROFILEDEF(.AREA.,$,#9,0.2,0.1,0.005,0.02,$,$);
#204=IFCZSHAPEPROFILEDEF(.AREA.,$,#9,0.2,0.1,0.01,0.02,$,$);
#205=IFCTRAPEZIUMPROFILEDEF(.AREA.,$,#9,2.,1.,1.,0.25);
#206=IFCROUNDEDRECTANGLEPROFILEDEF(.AREA.,$,#9,2.,1.,0.1);
#207=IFCELLIPSEPROFILEDEF(.AREA.,$,#9,2.,1.);
#208=IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,#9,1.,0.25);`,
      ),
    );
    const g = new Geo(store, M, newCaches());
    const area = (id: number) => {
      const p = profileOf(g, id)!;
      return p.regions.reduce((s, r) => s + area2(r.outer) + r.holes.reduce((t, h) => t + area2(h), 0), 0);
    };
    close(area(200), 0.08 * 0.01 + (0.1 - 0.01) * 0.01, 1e-9);
    close(area(201), 0.1 * 0.02 + (0.2 - 0.02) * 0.01, 1e-9);
    close(area(202), 2 * 0.1 * 0.02 + (0.2 - 0.04) * 0.01, 1e-9);
    close(area(203), 0.005 * (0.2 + 2 * 0.1 + 2 * 0.02) - 4 * 0.005 * 0.005, 1e-9);
    close(area(204), 2 * 0.1 * 0.02 + (0.2 - 0.04) * 0.01, 1e-9);
    close(area(205), 1.5, 1e-9);
    close(area(206), 2 - (4 - Math.PI) * 0.01, 0.002);
    close(area(207), Math.PI * 2, 0.01);
    close(area(208), Math.PI * (1 - 0.5625), 0.01);
    expect(g.warnings).toEqual([]);
  });

  it('비스듬한 돌출 = 넓이 × 깊이 × cosθ', () => {
    const { batch } = run(
      product(
        `#103=IFCEXTRUDEDAREASOLID(#104,#4,#105,2.);
#104=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1.,1.);
#105=IFCDIRECTION((0.,0.6,0.8));`,
        '#103',
      ),
    );
    close(volumeOf(batch), 1.6, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });

  it('아래로 민 돌출도 바깥 법선(부피 양수)', () => {
    const { batch } = run(
      product(
        `#103=IFCEXTRUDEDAREASOLID(#104,#4,#105,2.);
#104=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1.,1.);
#105=IFCDIRECTION((0.,0.,-1.));`,
        '#103',
      ),
    );
    close(volumeOf(batch), 2, 1e-6);
    expect(Array.from(productOf(batch).bbox).slice(2, 6)).toEqual([-2, 0.5, 0.5, 0]);
  });

  it('곡선 단면: 복합 곡선(꺾은선 + 잘린 원 — 도 단위 매개변수)과 IfcIndexedPolyCurve(IfcArcIndex)', () => {
    // 2×1 직사각형 위에 반지름 1 반원: 넓이 2 + π/2
    const { batch } = run(
      product(
        `#103=IFCEXTRUDEDAREASOLID(#104,#4,#2,1.);
#104=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#105);
#105=IFCCOMPOSITECURVE((#106,#107),.F.);
#106=IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,#108);
#107=IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,#109);
#108=IFCPOLYLINE((#110,#111,#112,#113));
#110=IFCCARTESIANPOINT((-1.,1.));
#111=IFCCARTESIANPOINT((-1.,0.));
#112=IFCCARTESIANPOINT((1.,0.));
#113=IFCCARTESIANPOINT((1.,1.));
#109=IFCTRIMMEDCURVE(#114,(IFCPARAMETERVALUE(0.)),(IFCPARAMETERVALUE(180.)),.T.,.PARAMETER.);
#114=IFCCIRCLE(#115,1.);
#115=IFCAXIS2PLACEMENT2D(#116,$);
#116=IFCCARTESIANPOINT((0.,1.));
#200=IFCEXTRUDEDAREASOLID(#201,#4,#2,1.);
#201=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#202);
#202=IFCINDEXEDPOLYCURVE(#203,(IFCLINEINDEX((1,2,3,4)),IFCARCINDEX((4,5,1))),$);
#203=IFCCARTESIANPOINTLIST2D(((-1.,1.),(-1.,0.),(1.,0.),(1.,1.),(0.,2.)));`,
        '#103,#200',
      ),
    );
    close(volumeOf(batch), 2 * (2 + Math.PI / 2), 0.005);
    expect(productOf(batch).status).toBe('ok');
  });

  it('거울·파생·복합 단면', () => {
    const store = new FakeStore(
      ifc(
        'IFC4',
        BASE +
          `
#200=IFCLSHAPEPROFILEDEF(.AREA.,$,#201,0.1,0.08,0.01,$,$,$);
#201=IFCAXIS2PLACEMENT2D(#202,$);
#202=IFCCARTESIANPOINT((1.,0.));
#203=IFCMIRROREDPROFILEDEF(.AREA.,$,#200,*,$);
#204=IFCDERIVEDPROFILEDEF(.AREA.,$,#200,#205,$);
#205=IFCCARTESIANTRANSFORMATIONOPERATOR2D($,$,#10,2.);
#206=IFCCOMPOSITEPROFILEDEF(.AREA.,$,(#207,#208),$);
#207=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1.,1.);
#208=IFCRECTANGLEPROFILEDEF(.AREA.,$,#209,1.,1.);
#209=IFCAXIS2PLACEMENT2D(#210,$);
#210=IFCCARTESIANPOINT((5.,0.));`,
      ),
    );
    const g = new Geo(store, M, newCaches());
    const a = (id: number) => profileOf(g, id)!.regions.reduce((s, r) => s + area2(r.outer), 0);
    const base = a(200);
    close(a(203), base, 1e-12);
    close(a(204), base * 4, 1e-12);
    close(a(206), 2, 1e-12);
    // 거울은 x가 음수 쪽으로
    const xs = profileOf(g, 203)!.regions[0]!.outer.map((p) => p[0]);
    expect(Math.max(...xs)).toBeLessThan(0);
  });
});

describe('회전·쓸기·CSG', () => {
  it('회전 입체(도 단위 각): 한 바퀴와 4분의 1', () => {
    const items = (deg: number) => `#103=IFCREVOLVEDAREASOLID(#104,#4,#106,${deg}.);
#104=IFCRECTANGLEPROFILEDEF(.AREA.,$,#105,0.2,1.);
#105=IFCAXIS2PLACEMENT2D(#107,$);
#107=IFCCARTESIANPOINT((1.,0.));
#106=IFCAXIS1PLACEMENT(#1,#8);`;
    const full = run(product(items(360), '#103')).batch;
    close(volumeOf(full), 0.2 * 2 * Math.PI, 0.005);
    expect(closedOf(full)).toEqual([true]);
    const quarter = run(product(items(90), '#103')).batch;
    close(volumeOf(quarter), (0.2 * 2 * Math.PI) / 4, 0.005);
    expect(closedOf(quarter)).toEqual([true]);
  });

  it('IfcSweptDiskSolid: 곧은 관과 꺾인 관(맞댄 이음은 중심선 길이 × 단면)', () => {
    const { batch } = run(
      product(
        `#103=IFCSWEPTDISKSOLID(#104,0.1,$,$,$);
#104=IFCPOLYLINE((#1,#105));
#105=IFCCARTESIANPOINT((0.,0.,2.));
#106=IFCSWEPTDISKSOLID(#107,0.1,0.05,$,$);
#107=IFCPOLYLINE((#108,#109,#110));
#108=IFCCARTESIANPOINT((5.,0.,0.));
#109=IFCCARTESIANPOINT((6.,0.,0.));
#110=IFCCARTESIANPOINT((6.,1.,0.));`,
        '#103,#106',
      ),
    );
    // 원은 바깥 반지름으로 정한 토막 수(속 빈 관의 안쪽 원도 같은 수)
    const n = Math.max(12, Math.ceil((2 * Math.PI) / Math.min((2 * Math.PI) / 12, Math.max((2 * Math.PI) / 64, 2 * Math.acos(1 - 0.001 / 0.1))) - 1e-9));
    const disc = (r: number) => 0.5 * n * r * r * Math.sin((2 * Math.PI) / n);
    close(volumeOf(batch), disc(0.1) * 2 + (disc(0.1) - disc(0.05)) * 2, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });

  it('CSG 기본 입체와 IfcCsgSolid', () => {
    const { batch } = run(
      product(
        `#103=IFCCSGSOLID(#104);
#104=IFCBLOCK(#4,1.,2.,3.);
#105=IFCRIGHTCIRCULARCYLINDER(#4,1.,0.5);
#106=IFCSPHERE(#4,1.);`,
        '#103,#105,#106',
      ),
    );
    close(volumeOf(batch), 6 + Math.PI * 0.25 + (4 / 3) * Math.PI, 0.03);
    expect(closedOf(batch)).toEqual([true]);
  });
});

describe('곡면 B-rep·가늘어지는 돌출·고정 기준 쓸기', () => {
  it('IfcAdvancedBrep 원기둥(평면 뚜껑 둘 + 원기둥 면, 모서리 공유)', () => {
    const { batch } = run(
      product(
        `#103=IFCADVANCEDBREP(#120);
#120=IFCCLOSEDSHELL((#121,#122,#123));
#130=IFCCARTESIANPOINT((1.,0.,0.));
#131=IFCCARTESIANPOINT((1.,0.,2.));
#132=IFCVERTEXPOINT(#130);
#133=IFCVERTEXPOINT(#131);
#134=IFCCARTESIANPOINT((0.,0.,2.));
#135=IFCAXIS2PLACEMENT3D(#134,$,$);
#136=IFCCIRCLE(#4,1.);
#137=IFCCIRCLE(#135,1.);
#138=IFCEDGECURVE(#132,#132,#136,.T.);
#139=IFCEDGECURVE(#133,#133,#137,.T.);
#140=IFCORIENTEDEDGE(*,*,#138,.F.);
#141=IFCORIENTEDEDGE(*,*,#139,.T.);
#142=IFCORIENTEDEDGE(*,*,#138,.T.);
#143=IFCORIENTEDEDGE(*,*,#139,.F.);
#144=IFCEDGELOOP((#140));
#145=IFCEDGELOOP((#141));
#146=IFCEDGELOOP((#142));
#147=IFCEDGELOOP((#143));
#121=IFCADVANCEDFACE((#150),#151,.F.);
#150=IFCFACEOUTERBOUND(#144,.T.);
#151=IFCPLANE(#4);
#122=IFCADVANCEDFACE((#152),#153,.T.);
#152=IFCFACEOUTERBOUND(#145,.T.);
#153=IFCPLANE(#135);
#123=IFCADVANCEDFACE((#154,#155),#156,.T.);
#154=IFCFACEOUTERBOUND(#146,.T.);
#155=IFCFACEBOUND(#147,.T.);
#156=IFCCYLINDRICALSURFACE(#4,1.);`,
        '#103',
        { repType: 'AdvancedBrep' },
      ),
    );
    close(volumeOf(batch), Math.PI * 2, 0.02);
    expect(closedOf(batch)).toEqual([true]);
    expect(productOf(batch).status).toBe('ok');
  });

  it('IfcExtrudedAreaSolidTapered(절두체)와 IfcFixedReferenceSweptAreaSolid', () => {
    const { batch } = run(
      product(
        `#103=IFCEXTRUDEDAREASOLIDTAPERED(#104,#4,#2,3.,#105);
#104=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,2.,2.);
#105=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1.,1.);
#110=IFCFIXEDREFERENCESWEPTAREASOLID(#111,$,#112,$,$,#2);
#111=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,0.2,0.2);
#112=IFCPOLYLINE((#113,#114));
#113=IFCCARTESIANPOINT((10.,0.,0.));
#114=IFCCARTESIANPOINT((13.,0.,0.));`,
        '#103,#110',
      ),
    );
    close(volumeOf(batch), 7 + 0.12, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });
});

describe('면 모임', () => {
  const cubeFaces = (o: number, s: number, base: number) => {
    // 바깥 법선 정육면체(파일 그대로 — 빈 곳 껍질도 바깥 법선으로 적는 파일이 흔하다)
    const p = (i: number) => `#${base + i}`;
    const pts = [
      [o, o, o],
      [o + s, o, o],
      [o + s, o + s, o],
      [o, o + s, o],
      [o, o, o + s],
      [o + s, o, o + s],
      [o + s, o + s, o + s],
      [o, o + s, o + s],
    ];
    const faces = [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ];
    let txt = pts.map((q, i) => `${p(i)}=IFCCARTESIANPOINT((${q.map((x) => x.toFixed(1)).join(',')}));`).join('\n') + '\n';
    faces.forEach((f, k) => {
      txt += `${p(10 + k * 3)}=IFCPOLYLOOP((${f.map(p).join(',')}));\n${p(11 + k * 3)}=IFCFACEOUTERBOUND(${p(10 + k * 3)},.T.);\n${p(12 + k * 3)}=IFCFACE((${p(11 + k * 3)}));\n`;
    });
    txt += `${p(40)}=IFCCLOSEDSHELL((${faces.map((_, k) => p(12 + k * 3)).join(',')}));\n`;
    return { txt, shell: p(40), faces: faces.map((_, k) => p(12 + k * 3)) };
  };

  it('IfcFacetedBrepWithVoids: 정육면체 − 빈 곳', () => {
    const outer = cubeFaces(0, 2, 300);
    const inner = cubeFaces(0.5, 1, 400);
    const { batch } = run(product(`${outer.txt}${inner.txt}#103=IFCFACETEDBREPWITHVOIDS(${outer.shell},(${inner.shell}));`, '#103', { repType: 'Brep' }));
    close(volumeOf(batch), 7, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });

  it('면 하나가 빠진 B-rep은 closed가 아니다, 면 모형도 아니다', () => {
    const c = cubeFaces(0, 1, 300);
    const open = c.txt.replace(/#340=IFCCLOSEDSHELL\(\((.*)\)\);/, (_, l: string) => `#340=IFCCLOSEDSHELL((${l.split(',').slice(1).join(',')}));`);
    const b1 = run(product(`${open}#103=IFCFACETEDBREP(#340);`, '#103', { repType: 'Brep' })).batch;
    expect(closedOf(b1)).toEqual([false]);
    const c2 = cubeFaces(0, 1, 300);
    const b2 = run(product(`${c2.txt}#103=IFCSHELLBASEDSURFACEMODEL((#340));`, '#103', { repType: 'SurfaceModel' })).batch;
    expect(closedOf(b2)).toEqual([false]);
    close(areaOf(b2), 6, 1e-6);
  });

  it('IfcTriangulatedFaceSet(PnIndex) · IfcPolygonalFaceSet — 파일의 Closed 값은 믿지 않는다', () => {
    // 점 목록 순서를 섞고 PnIndex로 정육면체 꼭짓점 1~8에 잇는다
    const pts = '((9.,9.,9.),(1.,1.,1.),(0.,0.,0.),(1.,0.,0.),(1.,1.,0.),(0.,1.,0.),(0.,0.,1.),(1.,0.,1.),(0.,1.,1.))';
    const tris = '((1,3,2),(1,4,3),(5,6,7),(5,7,8),(1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,4,8),(3,8,7),(4,1,5),(4,5,8))';
    const { batch } = run(
      product(
        `#103=IFCTRIANGULATEDFACESET(#104,$,.F.,${tris},(3,4,5,6,7,8,2,9));
#104=IFCCARTESIANPOINTLIST3D(${pts});
#105=IFCPOLYGONALFACESET(#106,$,(#107,#108,#109,#110,#111,#112),$);
#106=IFCCARTESIANPOINTLIST3D(((5.,0.,0.),(6.,0.,0.),(6.,1.,0.),(5.,1.,0.),(5.,0.,1.),(6.,0.,1.),(6.,1.,1.),(5.,1.,1.)));
#107=IFCINDEXEDPOLYGONALFACE((1,4,3,2));
#108=IFCINDEXEDPOLYGONALFACE((5,6,7,8));
#109=IFCINDEXEDPOLYGONALFACE((1,2,6,5));
#110=IFCINDEXEDPOLYGONALFACE((2,3,7,6));
#111=IFCINDEXEDPOLYGONALFACE((3,4,8,7));
#112=IFCINDEXEDPOLYGONALFACE((4,1,5,8));`,
        '#103,#105',
        { repType: 'Tessellation' },
      ),
    );
    close(volumeOf(batch), 2, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });

  it('측량 좌표를 바로 적은 작은 닫힌 면 모임·면 입체는 바깥을 본다(32차 — 원점에서 센 부피는 반올림 잡음에 부호가 뒤집혔다)', () => {
    const num = (x: number) => (Number.isInteger(x) ? `${x}.` : String(x));
    const outwardFaces = [[4, 3, 2, 1], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]];
    for (const shift of [[3500000.12, 5400000.5, 250], [-512345.67, 4123456.78, 900]] as [number, number, number][])
      for (const size of [0.05, 0.1]) {
        const at = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((q) => `(${q.map((x, k) => num(shift[k]! + x * size)).join(',')})`);
        const faceSet = `#103=IFCTRIANGULATEDFACESET(#104,$,.T.,(${outwardFaces.map((f) => `(${f[0]},${f[1]},${f[2]}),(${f[0]},${f[2]},${f[3]})`).join(',')}),$);\n#104=IFCCARTESIANPOINTLIST3D((${at.join(',')}));`;
        const brep = `#103=IFCFACETEDBREP(#104);\n#104=IFCCLOSEDSHELL((${outwardFaces.map((_, i) => `#${110 + i}`).join(',')}));\n${outwardFaces.map((f, i) => `#${110 + i}=IFCFACE((#${120 + i}));\n#${120 + i}=IFCFACEOUTERBOUND(#${130 + i},.T.);\n#${130 + i}=IFCPOLYLOOP((${f.map((v) => `#${140 + v}`).join(',')}));\n`).join('')}${at.map((c, i) => `#${141 + i}=IFCCARTESIANPOINT(${c});\n`).join('')}`;
        for (const items of [faceSet, brep]) close(volumeOf(run(product(items, '#103', { repType: 'Tessellation' }), 'IFC4', { shift }).batch), size ** 3, 1e-3);
      }
  });

  it('면을 모두 안쪽으로 적은 닫힌 면 모임은 뒤집어 읽고, 열린 면 모임은 적은 대로 둔다(32차)', () => {
    const points = '#104=IFCCARTESIANPOINTLIST3D(((0.,0.,0.),(1.,0.,0.),(1.,1.,0.),(0.,1.,0.),(0.,0.,1.),(1.,0.,1.),(1.,1.,1.),(0.,1.,1.)));';
    const inward = [[1, 2, 3, 4], [8, 7, 6, 5], [5, 6, 2, 1], [6, 7, 3, 2], [7, 8, 4, 3], [8, 5, 1, 4]];
    const tri = (q: number[][]) => `#103=IFCTRIANGULATEDFACESET(#104,$,.T.,(${q.map((f) => `(${f[0]},${f[1]},${f[2]}),(${f[0]},${f[2]},${f[3]})`).join(',')}),$);\n${points}`;
    const poly = `#103=IFCPOLYGONALFACESET(#104,.T.,(${inward.map((_, i) => `#${107 + i}`).join(',')}),$);\n${inward.map((f, i) => `#${107 + i}=IFCINDEXEDPOLYGONALFACE((${f.join(',')}));\n`).join('')}${points}`;
    for (const items of [tri(inward), poly]) {
      const { batch } = run(product(items, '#103', { repType: 'Tessellation' }));
      close(volumeOf(batch), 1, 1e-6);
      expect(closedOf(batch)).toEqual([true]);
    }
    const open = run(product(tri(inward.slice(0, 1)), '#103', { repType: 'Tessellation' })).batch;
    expect(Array.from(meshOf(open, productOf(open).pieces[0]!.mesh).normals.subarray(0, 3)).map(Math.sign)).toEqual([0, 0, 1]);
    expect(closedOf(open)).toEqual([false]);
  });

  it('IfcIndexedPolygonalFaceWithVoids 넓이', () => {
    const { batch } = run(
      product(
        `#105=IFCPOLYGONALFACESET(#106,$,(#107),$);
#106=IFCCARTESIANPOINTLIST3D(((0.,0.,0.),(1.,0.,0.),(1.,1.,0.),(0.,1.,0.),(0.25,0.25,0.),(0.75,0.25,0.),(0.75,0.75,0.),(0.25,0.75,0.)));
#107=IFCINDEXEDPOLYGONALFACEWITHVOIDS((1,2,3,4),((8,7,6,5)));`,
        '#105',
        { repType: 'Tessellation' },
      ),
    );
    close(areaOf(batch), 0.75, 1e-6);
    expect(closedOf(batch)).toEqual([false]);
  });
});

/**
 * 29차: 형상을 손으로 셈한 답과 견준다 — 부호 있는 부피, 범위 상자, 닫힘, 정점 법선이 면 감기와 같은 쪽인지, 경고 없음.
 * 원·모깎기는 나눈 점이 원 위에 있어 부피가 조금 작다(허용 tol).
 */
describe('손으로 셈한 답과 견주기(29차)', () => {
  interface Want {
    v: number;
    tol?: number;
    box?: number[];
    boxTol?: number;
    /** [방향 x·y·z, 그 방향으로 가장 먼 거리] */
    reach?: [number, number, number, number];
    schema?: 'IFC2X3' | 'IFC4';
    opts?: Partial<GeomOptions>;
  }
  const check = (items: string, w: Want) => {
    const { batch } = run(product(items, '#103'), w.schema ?? 'IFC4', w.opts ?? {});
    const p = productOf(batch);
    expect(batch.warnings).toEqual([]);
    expect(p.status).toBe('ok');
    close(volumeOf(batch), w.v, w.tol ?? 1e-6);
    expect(closedOf(batch)).toEqual([true]);
    if (w.box) Array.from(p.bbox).forEach((x, k) => expect(Math.abs(x - w.box![k]!), `상자 ${k}`).toBeLessThan(w.boxTol ?? 1e-6));
    const m = meshOf(batch, p.pieces[0]!.mesh);
    const P = (k: number) => [m.positions[k * 3]!, m.positions[k * 3 + 1]!, m.positions[k * 3 + 2]!];
    if (w.reach) {
      let far = -Infinity;
      for (let k = 0; k < m.positions.length / 3; k++) far = Math.max(far, P(k).reduce((s, x, a) => s + x * w.reach![a]!, 0));
      expect(Math.abs(far - w.reach[3])).toBeLessThan(w.boxTol ?? 1e-6);
    }
    let worst = 1;
    for (let t = 0; t < m.indices.length; t += 3) {
      const [A, B, C] = [P(m.indices[t]!), P(m.indices[t + 1]!), P(m.indices[t + 2]!)];
      const u = A.map((x, k) => B[k]! - x);
      const v = A.map((x, k) => C[k]! - x);
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const l = Math.hypot(...n);
      expect(l, '넓이 0 삼각형').toBeGreaterThan(0);
      for (let c = 0; c < 3; c++) {
        const q = m.indices[t + c]! * 4;
        worst = Math.min(worst, (n[0]! * m.normals[q]! + n[1]! * m.normals[q + 1]! + n[2]! * m.normals[q + 2]!) / l / 127);
      }
    }
    expect(worst).toBeGreaterThan(0.8);
  };
  const ext = (prof: string) => `#103=IFCEXTRUDEDAREASOLID(#104,#4,#2,1.);\n#104=${prof}`;
  const taper = (h: number, a: string, b: string) => `#103=IFCEXTRUDEDAREASOLIDTAPERED(#104,#4,#2,${h}.,#105);\n#104=${a}\n#105=${b}`;
  /** 모서리 k개를 반지름 r로 모깎을 때 바뀌는 넓이 */
  const fillet = (r: number, k: number) => (1 - Math.PI / 4) * r * r * k;
  const frustum = (r1: number, r2: number, h: number) => (Math.PI * h * (r1 * r1 + r1 * r2 + r2 * r2)) / 3;
  const pt = (i: number, ...x: number[]) => `#${i}=IFCCARTESIANPOINT((${x.join(',')}));`;
  const FINE = { chordMetre: 1e-6 };

  it('IfcTrapeziumProfileDef의 원점은 범위 상자 가운데(윗변이 아랫변 밖으로 나가도)', () => {
    check(ext('IFCTRAPEZIUMPROFILEDEF(.AREA.,$,$,2.,1.,1.,0.25);'), { v: 1.5, box: [-1, -0.5, 0, 1, 0.5, 1] });
    check(ext('IFCTRAPEZIUMPROFILEDEF(.AREA.,$,$,1.,1.,1.,0.5);'), { v: 1, box: [-0.75, -0.5, 0, 0.75, 0.5, 1] });
    check(ext('IFCTRAPEZIUMPROFILEDEF(.AREA.,$,$,1.,3.,1.,-0.5);'), { v: 2, box: [-1.5, -0.5, 0, 1.5, 0.5, 1] });
  });

  it('IfcAsymmetricIShapeProfileDef: IFC4의 날개 끝 반지름, IFC2X3의 같은 자리는 CentreOfGravityInY', () => {
    const sharp = 0.3 * 0.03 + 0.2 * 0.04 + 0.33 * 0.02;
    const box = [-0.15, -0.2, 0, 0.15, 0.2, 1];
    check(ext('IFCASYMMETRICISHAPEPROFILEDEF(.AREA.,$,$,0.3,0.4,0.02,0.03,0.02,0.2,0.04,0.01,0.01,$,0.015,$);'), { v: sharp + fillet(0.02, 2) + fillet(0.01, 2) - fillet(0.01, 2) - fillet(0.015, 2), tol: 5e-4, box, opts: FINE });
    check(ext('IFCASYMMETRICISHAPEPROFILEDEF(.AREA.,$,#9,0.3,0.4,0.02,0.03,$,0.2,0.04,$,0.01);'), { v: sharp, box, schema: 'IFC2X3' });
  });

  it('반지름이 변의 절반인 둥근 사각형에 넓이 0 삼각형이 없다', () => {
    check(ext('IFCROUNDEDRECTANGLEPROFILEDEF(.AREA.,$,$,2.,1.,0.5);'), { v: 2 - (4 - Math.PI) * 0.25, tol: 0.003, box: [-1, -0.5, 0, 1, 0.5, 1] });
  });

  it('2D 변환 연산자에 Axis2만 있으면 거울이 아니라 회전(IfcBaseAxis)', () => {
    const l = `#200=IFCLSHAPEPROFILEDEF(.AREA.,$,#201,0.2,0.1,0.02,$,$,$);\n#201=IFCAXIS2PLACEMENT2D(#202,$);\n${pt(202, 1, 0)}`;
    check(ext(`IFCDERIVEDPROFILEDEF(.AREA.,$,#200,#205,$);\n${l}\n#205=IFCCARTESIANTRANSFORMATIONOPERATOR2D($,#206,#10,$);\n#206=IFCDIRECTION((0.,-1.));`), { v: 0.0056, tol: 1e-5, box: [-1.05, -0.1, 0, -0.95, 0.1, 1] });
  });

  it('가늘어지는 돌출: 원·속 빈 원·모깎기 반지름이 달라도 맞는 점끼리 잇는다', () => {
    const circle = (r: number) => `IFCCIRCLEPROFILEDEF(.AREA.,$,$,${r});`;
    const box = [-0.5, -0.5, 0, 0.5, 0.5, 3];
    check(taper(3, circle(0.5), circle(0.1)), { v: frustum(0.5, 0.1, 3), tol: 0.005, box, boxTol: 2e-3 });
    check(taper(3, circle(0.1), circle(0.5)), { v: frustum(0.5, 0.1, 3), tol: 0.005, box, boxTol: 2e-3 });
    const pipe = (r: number, t: number) => `IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,$,${r},${t});`;
    check(taper(3, pipe(0.5, 0.05), pipe(0.2, 0.02)), { v: frustum(0.5, 0.2, 3) - frustum(0.45, 0.18, 3), tol: 0.005, box, boxTol: 2e-3 });
    const beam = (h: number, r: string) => `IFCISHAPEPROFILEDEF(.AREA.,$,$,0.4,${h},0.02,0.03,${r},$,$);`;
    const mean = 2 * 0.4 * 0.03 + (0.6 - 0.06) * 0.02; // 높이 0.8 → 0.4의 평균
    check(taper(3, beam(0.8, '0.04'), beam(0.4, '0.01')), { v: 3 * (mean + (fillet(1, 4) * (0.04 ** 2 + 0.01 ** 2 + 0.04 * 0.01)) / 3), tol: 0.005, box: [-0.2, -0.4, 0, 0.2, 0.4, 3] });
    // 한쪽만 모깎기가 있으면 다른 쪽은 뾰족한 모서리로 모인다
    check(taper(3, beam(0.8, '$'), beam(0.8, '0.06')), { v: 3 * (2 * 0.4 * 0.03 + 0.74 * 0.02 + fillet(0.06, 4) / 3), tol: 0.003, box: [-0.2, -0.4, 0, 0.2, 0.4, 3] });
  });

  it('가늘어지는 돌출: 비율이 바뀌는 오목한 단면의 끝 뚜껑, 돌린 끝 단면의 휜 옆면', () => {
    const tee = (b: number, tf: number) => `IFCTSHAPEPROFILEDEF(.AREA.,$,$,1.,${b},0.1,${tf},$,$,$,$,$);`;
    // 넓이 b·tf + (1 − tf)·0.1, b = 1 − 0.8t, tf = 0.1 + 0.7t를 t = 0~1에서 적분
    check(taper(3, tee(1, 0.1), tee(0.2, 0.8)), { v: 3 * (0.1 + 0.62 / 2 - 0.56 / 3 + 0.1 - 0.045), box: [-0.5, -0.5, 0, 0.5, 0.5, 3] });
    // 꼭짓점을 곧게 이은 단면의 넓이 (1 − t)² + t² + 2t(1 − t)cos45°
    const d = Math.SQRT1_2;
    check(taper(3, 'IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1.,1.);', 'IFCDERIVEDPROFILEDEF(.AREA.,$,#104,#106,$);\n#106=IFCCARTESIANTRANSFORMATIONOPERATOR2D(#107,$,#10,1.);\n#107=IFCDIRECTION((1.,1.));'), { v: 3 * (2 / 3 + d / 3), box: [-d, -d, 0, d, d, 3] });
  });

  it('점을 짝지을 수 없는 끝 단면(원 → 사각형)은 처음 단면으로 밀고 알린다', () => {
    const { batch } = run(product(taper(1, 'IFCCIRCLEPROFILEDEF(.AREA.,$,$,0.5);', 'IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1.,1.);'), '#103'));
    expect(batch.warnings.map((w) => w.code)).toEqual(['taper-ignored']);
    close(volumeOf(batch), Math.PI / 4, 0.005);
  });

  it('회전체: 축에 닿은 단면, 가늘어지는 회전(90°·온 바퀴)', () => {
    const at = (x: number) => `#105=IFCAXIS2PLACEMENT2D(#107,$);\n${pt(107, x, 0)}\n#106=IFCAXIS1PLACEMENT(#1,#8);`;
    check(`#103=IFCREVOLVEDAREASOLID(#104,#4,#106,360.);\n#104=IFCRECTANGLEPROFILEDEF(.AREA.,$,#105,1.,1.);\n${at(0.5)}`, { v: Math.PI, tol: 0.003, box: [-1, -0.5, -1, 1, 0.5, 1], boxTol: 3e-3 });
    // 넓이 1 → 1/4(변이 곧게 줄어 평균 7/12), 무게 중심이 축에서 2.5
    const rect = (s: number) => `IFCRECTANGLEPROFILEDEF(.AREA.,$,#105,${s},${s});`;
    check(`#103=IFCREVOLVEDAREASOLIDTAPERED(#104,#4,#106,90.,#110);\n#104=${rect(1)}\n#110=${rect(0.5)}\n${at(2.5)}`, { v: (Math.PI / 2) * 2.5 * (7 / 12), tol: 0.004, box: [0, -0.5, -2.75, 3, 0.5, 0], boxTol: 3e-3 });
    const round = (r: number) => `IFCCIRCLEPROFILEDEF(.AREA.,$,#105,${r});`;
    check(`#103=IFCREVOLVEDAREASOLIDTAPERED(#104,#4,#106,360.,#110);\n#104=${round(0.5)}\n#110=${round(0.25)}\n${at(2.5)}`, { v: 2 * Math.PI * 2.5 * Math.PI * ((0.25 + 0.0625 + 0.125) / 3), tol: 0.006 });
  });

  it('닫힌 준선의 관은 처음 꼭짓점도 맞댄다(뚜껑 없음)', () => {
    const square = `#105=IFCPOLYLINE((#110,#111,#112,#113,#110));\n${pt(110, 0, 0, 0)}${pt(111, 2, 0, 0)}${pt(112, 2, 2, 0)}${pt(113, 0, 2, 0)}`;
    // 네 모서리가 같다: 처음 모서리의 바깥 끝(−x −y 쪽)도 반대 모서리처럼 0.1 + 0.1까지 나온다
    const rod = `#103=IFCSWEPTDISKSOLID(#105,0.1,$,$,$);\n${square}`;
    check(rod, { v: 8 * Math.PI * 0.01, tol: 0.002, reach: [1, 1, 0, 4.2], boxTol: 1e-3, opts: FINE });
    check(rod, { v: 8 * Math.PI * 0.01, tol: 0.002, reach: [-1, -1, 0, 0.2], boxTol: 1e-3, opts: FINE });
    check(`#103=IFCFIXEDREFERENCESWEPTAREASOLID(#104,$,#105,$,$,#2);\n#104=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,0.4,0.2);\n${square}`, { v: 8 * 0.08, box: [-0.1, -0.1, -0.2, 2.1, 2.1, 0.2], reach: [-1, -1, 0, 0.2] });
  });

  it('원·직선 준선의 StartParam·EndParam은 그 곡선의 매개변수', () => {
    const disc = Math.PI * 0.01;
    check('#103=IFCSWEPTDISKSOLID(#104,0.1,$,0.,90.);\n#104=IFCCIRCLE(#4,1.);', { v: (Math.PI / 2) * disc, tol: 0.003, box: [0, 0, -0.1, 1.1, 1.1, 0.1], boxTol: 6e-3, opts: FINE });
    check('#103=IFCSWEPTDISKSOLID(#104,0.1,$,0.,3.);\n#104=IFCLINE(#1,#110);\n#110=IFCVECTOR(#3,2.);', { v: 6 * disc, tol: 0.002, box: [0, -0.1, -0.1, 6, 0.1, 0.1], boxTol: 1e-3, opts: FINE });
    // 0 → 360°는 고리(뚜껑 없음)
    check('#103=IFCSWEPTDISKSOLID(#104,0.1,$,0.,360.);\n#104=IFCCIRCLE(#4,1.);', { v: 2 * Math.PI * disc, tol: 0.004, opts: FINE });
  });
});

// 109차: 고리가 왔던 선을 되짚으면(폭 없는 가시) 삼각화가 겹친 삼각형을 내서, 9.0 m²인 방의 바닥이 11.1 m²가 되고 입체가 열렸다
describe('폭 없는 가시가 있는 고리', () => {
  const H = 2.5;
  const real = (v: number): string => (Number.isInteger(v) ? `${v}.` : `${v}`);
  // [고리, 넓이, 가시를 뺀 둘레, 가시의 길이]
  const rings: Record<string, [[number, number][], number, number, number]> = {
    '벽의 옆면을 따라 나간 것': [[[0, -3], [3, -3], [3, 0.7], [3, 0], [0, 0]], 9, 12, 0.7],
    '첫 점이 끝인 것': [[[4, 3], [4, 2], [0, 2], [0, 0], [4, 0]], 8, 12, 1],
    '두 번 접힌 것': [[[0, 0], [4, 0], [4, 3], [4, 2.5], [4, 2.8], [4, 2], [0, 2]], 8, 12, 1.3],
    '0.5 mm 비껴 엇갈린 것': [[[0, -3], [3, -3], [2.9995, 0.7], [3, 0], [0, 0]], 9, 12, 0.7],
    '가는 쐐기는 그대로': [[[0, 0], [4, 0], [4, 2], [2.01, 2], [2, 3], [1.99, 2], [0, 2]], 8.01, 12 - 0.02 + 2.0001, 0],
  };
  it.each(Object.entries(rings))('%s: 단면을 밀어 낸 것과 면으로 적은 것의 넓이 · 부피 · 닫힘', (_, [ring, area, around, spike]) => {
    const n = ring.length;
    const profile = `#103=IFCEXTRUDEDAREASOLID(#104,#4,#2,${H});\n#104=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#105);\n#105=IFCPOLYLINE((${ring.map((_p, i) => `#${200 + i}`)},#200));\n${ring.map(([x, y], i) => `#${200 + i}=IFCCARTESIANPOINT((${real(x)},${real(y)}));`).join('\n')}`;
    const sides = ring.map((_p, i) => [i + 1, ((i + 1) % n) + 1, ((i + 1) % n) + 1 + n, i + 1 + n]);
    const faces = [ring.map((_p, i) => n - i), ring.map((_p, i) => n + i + 1), ...sides];
    const faceted = `#103=IFCPOLYGONALFACESET(#104,.T.,(${faces.map((_f, i) => `#${200 + i}`)}),$);\n#104=IFCCARTESIANPOINTLIST3D((${[0, H].flatMap((z) => ring.map(([x, y]) => `(${real(x)},${real(y)},${real(z)})`))}));\n${faces.map((f, i) => `#${200 + i}=IFCINDEXEDPOLYGONALFACE((${f}));`).join('\n')}`;
    for (const [items, fin] of [[profile, 0], [faceted, 2 * spike]] as const) {
      const { batch } = run(product(items, '#103'));
      expect(closedOf(batch)).toEqual([true]);
      close(volumeOf(batch), area * H, 3e-4);
      close(areaOf(batch), 2 * area + (around + fin) * H, 3e-4);
    }
  });
});
