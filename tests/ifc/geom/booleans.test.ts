import { describe, expect, it } from 'vitest';
import { closedOf, product, productOf, run, volumeOf } from './helpers';

const close = (a: number, b: number, rel: number) => expect(Math.abs(a - b) / Math.abs(b)).toBeLessThan(rel);

/** 가운데가 원점인 2×2 단면을 높이 2로 민 상자(#110) */
const BOX = `#110=IFCEXTRUDEDAREASOLID(#111,#4,#2,2.);
#111=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,2.,2.);`;

describe('불리언 자르기', () => {
  it('IfcBooleanClippingResult + IfcHalfSpaceSolid: AgreementFlag에 따라 남는 쪽', () => {
    const body = (flag: string) =>
      product(
        `${BOX}
#103=IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,#110,#120);
#120=IFCHALFSPACESOLID(#121,${flag});
#121=IFCPLANE(#122);
#122=IFCAXIS2PLACEMENT3D(#123,$,$);
#123=IFCCARTESIANPOINT((0.,0.,0.5));`,
        '#103',
        { repType: 'Clipping' },
      );
    // .F.: 재료가 법선(+z) 쪽 → 위를 뺀다
    const f = run(body('.F.')).batch;
    close(volumeOf(f), 2, 1e-6);
    expect(closedOf(f)).toEqual([true]);
    expect(productOf(f).status).toBe('ok');
    // .T.: 재료가 법선 반대쪽 → 아래를 뺀다
    const t = run(body('.T.')).batch;
    close(volumeOf(t), 6, 1e-6);
    expect(closedOf(t)).toEqual([true]);
  });

  it('기울어진 반공간', () => {
    // 평면 z = 1 + 0.5·x(법선 (−0.5, 0, 1)) 위를 뺀다: 남는 부피 = 2·∫(1 + 0.5x)dx (−1..1) = 4
    const { batch } = run(
      product(
        `${BOX}
#103=IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,#110,#120);
#120=IFCHALFSPACESOLID(#121,.F.);
#121=IFCPLANE(#122);
#122=IFCAXIS2PLACEMENT3D(#123,#124,$);
#123=IFCCARTESIANPOINT((0.,0.,1.));
#124=IFCDIRECTION((-0.5,0.,1.));`,
        '#103',
        { repType: 'Clipping' },
      ),
    );
    close(volumeOf(batch), 4, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });

  it('IfcPolygonalBoundedHalfSpace: 경계 기둥 안만 뺀다(오목한 경계 포함)', () => {
    const body = (pts: string) =>
      product(
        `${BOX}
#103=IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,#110,#120);
#120=IFCPOLYGONALBOUNDEDHALFSPACE(#121,.F.,#4,#125);
#121=IFCPLANE(#122);
#122=IFCAXIS2PLACEMENT3D(#123,$,$);
#123=IFCCARTESIANPOINT((0.,0.,1.));
#125=IFCPOLYLINE((${pts}));
#130=IFCCARTESIANPOINT((0.,-5.));
#131=IFCCARTESIANPOINT((5.,-5.));
#132=IFCCARTESIANPOINT((5.,5.));
#133=IFCCARTESIANPOINT((0.,5.));
#134=IFCCARTESIANPOINT((-5.,0.));
#135=IFCCARTESIANPOINT((-5.,-5.));
#136=IFCCARTESIANPOINT((0.,0.));`,
        '#103',
        { repType: 'Clipping' },
      );
    // x ≥ 0 반쪽의 z ≥ 1 → 1×2×1 = 2를 뺀다
    const convex = run(body('#130,#131,#132,#133,#130')).batch;
    close(volumeOf(convex), 6, 1e-6);
    expect(closedOf(convex)).toEqual([true]);
    // ㄱ자 경계: x ≥ 0 또는 y ≤ 0 → 상자 위층의 ¾(=3)을 뺀다
    const concave = run(body('#131,#132,#133,#136,#134,#135,#131')).batch;
    close(volumeOf(concave), 5, 1e-6);
    expect(productOf(concave).status).toBe('ok');
  });

  it('IfcPolygonalBoundedHalfSpace의 경계가 재료 안쪽 높이에 있어도 기둥은 양쪽으로 민다(29차 결정)', () => {
    // 재료 z ≤ 1.5, 경계 자리 z = 1 — 위로만 밀면 z 1~1.5만 빠져 벽 아래쪽이 남는다
    const { batch } = run(
      product(
        `${BOX}
#103=IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,#110,#120);
#120=IFCPOLYGONALBOUNDEDHALFSPACE(#121,.T.,#126,#125);
#121=IFCPLANE(#122);
#122=IFCAXIS2PLACEMENT3D(#123,$,$);
#123=IFCCARTESIANPOINT((0.,0.,1.5));
#126=IFCAXIS2PLACEMENT3D(#127,$,$);
#127=IFCCARTESIANPOINT((0.,0.,1.));
#125=IFCPOLYLINE((#130,#131,#132,#133,#130));
#130=IFCCARTESIANPOINT((0.,-5.));
#131=IFCCARTESIANPOINT((5.,-5.));
#132=IFCCARTESIANPOINT((5.,5.));
#133=IFCCARTESIANPOINT((0.,5.));`,
        '#103',
        { repType: 'Clipping' },
      ),
    );
    close(volumeOf(batch), 8 - 1 * 2 * 1.5, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });

  it('IfcBooleanResult DIFFERENCE(볼록 돌출)와 INTERSECTION·UNION', () => {
    const { batch } = run(
      product(
        `${BOX}
#103=IFCBOOLEANRESULT(.DIFFERENCE.,#110,#140);
#140=IFCEXTRUDEDAREASOLID(#141,#4,#2,5.);
#141=IFCCIRCLEPROFILEDEF(.AREA.,$,$,0.5);
#150=IFCBOOLEANRESULT(.INTERSECTION.,#151,#155);
#151=IFCEXTRUDEDAREASOLID(#152,#153,#2,1.);
#152=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,2.,2.);
#153=IFCAXIS2PLACEMENT3D(#154,$,$);
#154=IFCCARTESIANPOINT((10.,0.,0.));
#155=IFCBLOCK(#156,5.,5.,5.);
#156=IFCAXIS2PLACEMENT3D(#157,$,$);
#157=IFCCARTESIANPOINT((10.,0.,-1.));`,
        '#103,#150',
        { repType: 'CSG' },
      ),
    );
    const n = 50; // 반지름 0.5 원: 2·acos(1 − 0.002) 걸음
    const hole = 0.5 * n * 0.25 * Math.sin((2 * Math.PI) / n) * 2;
    // 차집합 8 − 구멍, 교집합: 2×2×1 상자의 x ≥ 10, y ≥ 0 사분면 = 1
    close(volumeOf(batch), 8 - hole + 1, 1e-3);
    expect(closedOf(batch)).toEqual([true]);
  });
});

/** 벽: 길이 4(x) · 두께 0.2(y) · 높이 3(z), 단면 원점이 모서리 */
const WALL = `#110=IFCEXTRUDEDAREASOLID(#111,#4,#2,3.);
#111=IFCRECTANGLEPROFILEDEF(.AREA.,$,#112,4.,0.2);
#112=IFCAXIS2PLACEMENT2D(#113,$);
#113=IFCCARTESIANPOINT((2.,0.1));`;

/** 벽 두께 방향(−y)으로 미는 개구부 #200. 단면 국소 y = 높이(+z) */
function opening(profile: string, z0: number, extra = '') {
  return `
#190=IFCRELVOIDSELEMENT('gv',$,$,$,#100,#200);
#200=IFCOPENINGELEMENT('go',$,'O',$,$,#201,#203,$,$);
#201=IFCLOCALPLACEMENT(#7,#202);
#202=IFCAXIS2PLACEMENT3D(#204,#205,#3);
#204=IFCCARTESIANPOINT((0.,0.3,${z0}));
#205=IFCDIRECTION((0.,-1.,0.));
#203=IFCPRODUCTDEFINITIONSHAPE($,$,(#206));
#206=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#207));
#207=IFCEXTRUDEDAREASOLID(#208,#4,#2,0.5);
${profile}
${extra}`;
}

describe('개구부', () => {
  it('벽 + 직사각형 개구부: 부피 = 벽 − 겹침, 닫힘', () => {
    // 개구부 x 1.5~2.5, z 0.5~2.5
    const { batch, jobs } = run(
      product(WALL, '#110', { cls: 'IFCWALL' }) +
        opening(
          `#208=IFCRECTANGLEPROFILEDEF(.AREA.,$,#209,1.,2.);
#209=IFCAXIS2PLACEMENT2D(#210,$);
#210=IFCCARTESIANPOINT((2.,1.));`,
          0.5,
        ),
    );
    expect(jobs[0]!.openings.length).toBe(1);
    close(volumeOf(batch), 2.4 - 0.4, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
    expect(productOf(batch).status).toBe('ok');
  });

  it('문 개구부(벽 아랫면과 같은 높이)와 벽 밖으로 넘친 개구부', () => {
    const { batch } = run(
      product(WALL, '#110', { cls: 'IFCWALL' }) +
        opening(
          `#208=IFCRECTANGLEPROFILEDEF(.AREA.,$,#209,1.,2.);
#209=IFCAXIS2PLACEMENT2D(#210,$);
#210=IFCCARTESIANPOINT((0.25,1.));`,
          0,
        ),
    );
    // x −0.25~0.75 중 벽 안 0~0.75, z 0~2 → 0.75 × 2 × 0.2 = 0.3
    close(volumeOf(batch), 2.4 - 0.3, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });

  it('오목한(ㄱ자) 돌출 개구부는 볼록 조각으로 나눠 뺀다', () => {
    const { batch } = run(
      product(WALL, '#110', { cls: 'IFCWALL' }) +
        opening(
          `#208=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#209);
#209=IFCPOLYLINE((#220,#221,#222,#223,#224,#225,#220));
#220=IFCCARTESIANPOINT((1.,1.));
#221=IFCCARTESIANPOINT((3.,1.));
#222=IFCCARTESIANPOINT((3.,1.5));
#223=IFCCARTESIANPOINT((1.5,1.5));
#224=IFCCARTESIANPOINT((1.5,2.5));
#225=IFCCARTESIANPOINT((1.,2.5));`,
          0,
        ),
    );
    // ㄱ자 넓이 2×0.5 + 0.5×1 = 1.5
    close(volumeOf(batch), 2.4 - 1.5 * 0.2, 1e-6);
    expect(productOf(batch).status).toBe('ok');
  });

  it('오목한 B-rep 개구부는 자르지 않고 partial + 경고', () => {
    // ㄱ자 기둥을 면으로 적은 개구부(돌출이 아니라 볼록 조각을 알 수 없다)
    const P = [
      [1, 1],
      [3, 1],
      [3, 1.5],
      [1.5, 1.5],
      [1.5, 2.5],
      [1, 2.5],
    ];
    let txt = '';
    P.forEach((p, i) => {
      txt += `#${300 + i}=IFCCARTESIANPOINT((${p[0]},${p[1]},0.));\n#${310 + i}=IFCCARTESIANPOINT((${p[0]},${p[1]},0.5));\n`;
    });
    const faces: string[] = [];
    let f = 400;
    const face = (ids: number[]) => {
      txt += `#${f}=IFCPOLYLOOP((${ids.map((x) => '#' + x).join(',')}));\n#${f + 1}=IFCFACEOUTERBOUND(#${f},.T.);\n#${f + 2}=IFCFACE((#${f + 1}));\n`;
      faces.push(`#${f + 2}`);
      f += 3;
    };
    face([305, 304, 303, 302, 301, 300]);
    face([310, 311, 312, 313, 314, 315]);
    for (let i = 0; i < 6; i++) face([300 + i, 300 + ((i + 1) % 6), 310 + ((i + 1) % 6), 310 + i]);
    txt += `#207=IFCFACETEDBREP(#499);\n#499=IFCCLOSEDSHELL((${faces.join(',')}));\n`;
    const body =
      product(WALL, '#110', { cls: 'IFCWALL' }) +
      `
#190=IFCRELVOIDSELEMENT('gv',$,$,$,#100,#200);
#200=IFCOPENINGELEMENT('go',$,'O',$,$,#201,#203,$,$);
#201=IFCLOCALPLACEMENT(#7,#202);
#202=IFCAXIS2PLACEMENT3D(#204,#205,#3);
#204=IFCCARTESIANPOINT((0.,0.3,0.));
#205=IFCDIRECTION((0.,-1.,0.));
#203=IFCPRODUCTDEFINITIONSHAPE($,$,(#206));
#206=IFCSHAPEREPRESENTATION(#6,'Body','Brep',(#207));
${txt}`;
    const { batch } = run(body);
    expect(productOf(batch).status).toBe('partial');
    expect(batch.warnings.some((w) => w.code === 'opening-fallback')).toBe(true);
    close(volumeOf(batch), 2.4, 1e-6);
  });

  it('바닥판 + 나란한 관통 개구부: 빠른 길(단면 구멍)', () => {
    const { batch } = run(
      product(
        `#110=IFCEXTRUDEDAREASOLID(#111,#4,#2,0.3);
#111=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,4.,4.);`,
        '#110',
        { cls: 'IFCSLAB' },
      ) +
        `
#190=IFCRELVOIDSELEMENT('gv',$,$,$,#100,#200);
#200=IFCOPENINGELEMENT('go',$,'O',$,$,#201,#203,$,$);
#201=IFCLOCALPLACEMENT(#7,#202);
#202=IFCAXIS2PLACEMENT3D(#204,$,$);
#204=IFCCARTESIANPOINT((0.5,0.5,-0.1));
#203=IFCPRODUCTDEFINITIONSHAPE($,$,(#206));
#206=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#207));
#207=IFCEXTRUDEDAREASOLID(#208,#4,#2,0.5);
#208=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1.,1.);`,
    );
    close(volumeOf(batch), 4.8 - 0.3, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
    expect(productOf(batch).status).toBe('ok');
  });

  it('시간 예산을 넘기면 자르지 않고 partial', () => {
    const { batch } = run(
      product(WALL, '#110', { cls: 'IFCWALL' }) +
        opening(
          `#208=IFCRECTANGLEPROFILEDEF(.AREA.,$,#209,1.,2.);
#209=IFCAXIS2PLACEMENT2D(#210,$);
#210=IFCCARTESIANPOINT((2.,1.));`,
          0.5,
        ),
      'IFC4',
      { budgetMs: -1 },
    );
    expect(productOf(batch).status).toBe('partial');
    expect(batch.warnings.some((w) => w.code === 'time-budget')).toBe(true);
    close(volumeOf(batch), 2.4, 1e-6);
  });
});
