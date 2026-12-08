import { describe, expect, it } from 'vitest';
import { Geo, newCaches, profileOf } from '../../../src/ifc/geom';
import { area2 } from '../../../src/ifc/geom/util';
import { FakeStore, ifc } from './fakeStore';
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
