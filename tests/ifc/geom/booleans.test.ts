import { describe, expect, it, vi } from 'vitest';
import { areaOf, closedOf, meshOf, product, productOf, run, volumeOf } from './helpers';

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

/** 점 목록 → #140 폴리라인(닫음)과 점 #first… */
const polyline = (id: number, first: number, pts: number[][]) =>
  `#${id}=IFCPOLYLINE((${[...pts.keys(), 0].map((k) => `#${first + k}`).join(',')}));\n${pts.map((p, i) => `#${first + i}=IFCCARTESIANPOINT((${p.map((x) => x.toFixed(6)).join(',')}));`).join('\n')}`;
const outline = (pts: number[][]) => `#121=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#140);\n${polyline(140, 200, pts)}`;
const withVoids = (outer: number[][], ...holes: number[][][]) =>
  `#121=IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,#140,(${holes.map((_, i) => `#${141 + i}`).join(',')}));\n${polyline(140, 200, outer)}\n${holes.map((h, i) => polyline(141 + i, 220 + i * 10, h)).join('\n')}`;
const square = (h: number, x = 0, y = 0) => [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]];
const RHS = '#121=IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,$,$,1.,1.,0.1,$,$);'; // 바깥 1×1, 속 0.8×0.8

describe('오목하거나 속이 빈 단면으로 빼기(30차)', () => {
  /** 2×2×2 상자(z 0~2)에서 단면 #121을 (x, 0, z)부터 위로 depth만큼 민 것을 뺀다 */
  const cut = (profile: string, z: number, depth: number, x = 0, first = BOX, axis = '$,$') => {
    const { batch } = run(
      product(
        `${first}
#103=IFCBOOLEANRESULT(.DIFFERENCE.,#110,#120);
#120=IFCEXTRUDEDAREASOLID(#121,#130,#2,${depth.toFixed(3)});
#130=IFCAXIS2PLACEMENT3D(#131,${axis});
#131=IFCCARTESIANPOINT((${x.toFixed(6)},0.,${z.toFixed(6)}));
${profile}`,
        '#103',
        { repType: 'CSG' },
      ),
      'IFC4',
      { budgetMs: 1e6 },
    );
    return batch;
  };
  /** 부피가 v이고, 닫혔고, 온전하고, 정점 법선이 면과 같은 쪽 */
  const sound = (batch: ReturnType<typeof cut>, v: number, box = [-1, -1, 0, 1, 1, 2]) => {
    close(volumeOf(batch), v, 1e-5);
    expect(closedOf(batch)).toEqual([true]);
    expect(batch.warnings).toEqual([]);
    expect(productOf(batch).status).toBe('ok');
    Array.from(productOf(batch).bbox).forEach((x, i) => expect(x).toBeCloseTo(box[i]!, 5));
    let worst = 1;
    for (const piece of productOf(batch).pieces) {
      const { positions: p, normals: n, indices } = meshOf(batch, piece.mesh);
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
        const e = (i: number, j: number, k: number) => p[i * 3 + k]! - p[j * 3 + k]!;
        const f = [0, 1, 2].map((k) => e(b, a, (k + 1) % 3) * e(c, a, (k + 2) % 3) - e(b, a, (k + 2) % 3) * e(c, a, (k + 1) % 3));
        const l = Math.hypot(...f);
        for (const v of [a, b, c]) worst = Math.min(worst, (f[0]! * n[v * 4]! + f[1]! * n[v * 4 + 1]! + f[2]! * n[v * 4 + 2]!) / l / Math.hypot(n[v * 4]!, n[v * 4 + 1]!, n[v * 4 + 2]!));
      }
    }
    expect(worst).toBeGreaterThan(0.8);
  };

  it('각관: 꿰뚫으면 심이 섬으로 남고, 막히면 심이 바닥에 붙고, 재료 속이면 빈 칸', () => {
    sound(cut(RHS, -1, 5), 8 - 0.36 * 2);
    sound(cut(RHS, 0, 2), 8 - 0.36 * 2); // 두 끝이 상자 면과 같은 높이
    sound(cut(RHS, 1.5, 5), 8 - 0.36 * 0.5);
    sound(cut(RHS, 0.75, 0.5), 8 - 0.36 * 0.5);
    // 바깥 3×3, 속 1×1: 상자 둘레가 모두 빠지고 심만 남는다
    sound(cut('#121=IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,$,$,3.,3.,1.,$,$);', -1, 5), 2, [-0.5, -0.5, 0, 0.5, 0.5, 2]);
    // 상자가 관 속에 통째로 들면 그대로
    sound(cut('#121=IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,$,$,6.,6.,1.,$,$);', -1, 5), 8);
  });

  it('각관이 옆으로 걸치거나 옆면이 상자 면과 같은 평면', () => {
    sound(cut(RHS, -1, 5, 1), 8 - (0.5 - 0.32) * 2); // 심의 반이 상자 옆면에 닿은 섬
    sound(cut(RHS, -1, 5, 0.6), 8 - (0.9 - 0.64) * 2); // 심의 옆면 = 상자 옆면
    sound(cut(RHS, -1, 5, 0.5), 8 - 0.36 * 2); // 관의 바깥 면 = 상자 옆면
  });

  it('원관과 모서리가 둥근 각관은 조각마다 빼지 않고 한 번에', () => {
    const disc = (r: number) => (50 / 2) * r * r * Math.sin((2 * Math.PI) / 50); // 반지름 0.5 원은 50각형
    const full = cut('#121=IFCCIRCLEPROFILEDEF(.AREA.,$,$,0.5);', -1, 5);
    close(volumeOf(full), 8 - disc(0.5) * 2, 1e-6);
    const pipe = cut('#121=IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,$,0.5,0.4);', 1.5, 5);
    sound(pipe, volumeOf(full) + disc(0.5) * 1.5 + volumeOf(run(product('#103=IFCEXTRUDEDAREASOLID(#104,#4,#2,0.5);\n#104=IFCCIRCLEPROFILEDEF(.AREA.,$,$,0.1);', '#103')).batch));
    const round = cut('#121=IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,$,$,1.,1.,0.1,0.05,0.15);', -1, 5);
    expect(closedOf(round)).toEqual([true]);
    expect(productOf(round).status).toBe('ok');
    close(volumeOf(round), 8 - (0.36 - (0.15 ** 2 - 0.05 ** 2) * (4 - Math.PI)) * 2, 1e-3);
  });

  it('구멍 둘, 오목한 바깥에 구멍, 기운 축, 폭 0 다리로 이은 고리 하나', () => {
    const outer = [[-0.8, -0.4], [0.8, -0.4], [0.8, 0.4], [-0.8, 0.4]];
    const two = withVoids(outer, square(0.2, -0.4), square(0.2, 0.4));
    sound(cut(two, -1, 5), 8 - 0.96 * 2);
    sound(cut(two, 1.2, 5), 8 - 0.96 * 0.8);
    const ell = withVoids([[-0.8, -0.8], [0.8, -0.8], [0.8, 0], [0, 0], [0, 0.8], [-0.8, 0.8]], square(0.2, -0.4, -0.4));
    sound(cut(ell, -1, 5), 8 - 1.76 * 2);
    // xz 평면에서 45° 기운 관(폭 0.4 × 1, 두께 0.05)이 상자 가운데를 지난다: 2×2 정사각형에 든 45° 띠의 넓이 = 4 − (2 − w/√2)²
    const band = (w: number) => 4 - (2 - w * Math.SQRT1_2) ** 2;
    const tilt = '#121=IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,$,$,0.4,1.,0.05,$,$);\n#132=IFCDIRECTION((1.,0.,1.));\n#133=IFCDIRECTION((1.,0.,-1.));';
    sound(cut(tilt, 1 - 5 * Math.SQRT1_2, 10, -5 * Math.SQRT1_2, BOX, '#132,#133'), 8 - (band(0.4) - band(0.3) * 0.9));
    const key = outline([...square(0.5), [-0.5, -0.5], [-0.3, -0.3], [-0.3, 0.3], [0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]);
    sound(cut(key, 1.5, 5), 8 - 0.64 * 0.5);
  });

  it('관의 끝이 계단 높이와 같으면 드러난 바닥과 심의 밑면이 서로 반대쪽을 본다', () => {
    // x −1~0은 높이 1, 0~1은 높이 2
    const step = `#110=IFCEXTRUDEDAREASOLID(#111,#112,#2,2.);
#112=IFCAXIS2PLACEMENT3D(#113,#114,#3);
#113=IFCCARTESIANPOINT((0.,1.,0.));
#114=IFCDIRECTION((0.,-1.,0.));
#111=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#115);
${polyline(115, 160, [[-1, 0], [1, 0], [1, 2], [0, 2], [0, 1], [-1, 1]])}`;
    sound(cut(RHS, 1, 5, 0, step), 6 - 0.18);
    sound(cut(RHS, 0, 1, 0, step), 6 - 0.36);
    sound(cut(RHS, -1, 5, 0, step), 6 - 0.36 - 0.18);
  });

  it('구멍 없는 오목한 단면과 변 가운데에 점이 있는 단면', () => {
    const star = Array.from({ length: 10 }, (_, k) => [(k % 2 ? 0.3 : 0.8) * Math.cos((k * Math.PI) / 5), (k % 2 ? 0.3 : 0.8) * Math.sin((k * Math.PI) / 5)]);
    const cross = [[-0.1, -0.5], [0.1, -0.5], [0.1, -0.1], [0.5, -0.1], [0.5, 0.1], [0.1, 0.1], [0.1, 0.5], [-0.1, 0.5], [-0.1, 0.1], [-0.5, 0.1], [-0.5, -0.1], [-0.1, -0.1]];
    const cases: [string, number][] = [
      ['#121=IFCISHAPEPROFILEDEF(.AREA.,$,$,1.,1.2,0.1,0.15,$,$,$);', 0.39],
      ['#121=IFCTSHAPEPROFILEDEF(.AREA.,$,$,1.,1.,0.1,0.2,$,$,$,$,$);', 0.28],
      ['#121=IFCCSHAPEPROFILEDEF(.AREA.,$,$,1.2,0.6,0.05,0.2,$);', 0.05 * (1.2 + 1.1 + 0.3)],
      [outline(cross), 0.36],
      [outline(star), 5 * 0.8 * 0.3 * Math.sin(Math.PI / 5)],
      [outline([[-0.5, -0.5], [0, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]), 1],
      [outline([[-0.5, -0.5], [0.5, -0.5], [0.5, -0.3], [-0.3, -0.3], [-0.3, 0], [-0.3, 0.3], [0.5, 0.3], [0.5, 0.5], [-0.5, 0.5]]), 0.52],
    ];
    for (const [profile, area] of cases) {
      sound(cut(profile, -1, 5), 8 - area * 2);
      sound(cut(profile, 1.5, 5), 8 - area * 0.5);
    }
    // 볼록한 것도 재료 속에 통째로 들면 빈 칸이 생긴다
    sound(cut('#121=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1.,1.);', 0.75, 0.5), 7.5);
  });
});

const num = (x: number) => (Number.isInteger(x) ? `${x}.` : x.toFixed(9));
/** 상자 lo~hi를 돌출로 #id~#id+3 */
const boxAt = (id: number, lo: number[], hi: number[]) => `#${id}=IFCEXTRUDEDAREASOLID(#${id + 1},#${id + 2},#2,${num(hi[2]! - lo[2]!)});
#${id + 1}=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,${num(hi[0]! - lo[0]!)},${num(hi[1]! - lo[1]!)});
#${id + 2}=IFCAXIS2PLACEMENT3D(#${id + 3},$,$);
#${id + 3}=IFCCARTESIANPOINT((${num((lo[0]! + hi[0]!) / 2)},${num((lo[1]! + hi[1]!) / 2)},${num(lo[2]!)}));
`;
/** 고리(x, y)를 z0~z1로 세운 기둥을 면으로 적은 것(IfcFacetedBrep #id, 번호는 #first부터). inward면 면을 안쪽으로, skip이면 마지막 옆면을 뺀다 */
function facets(id: number, first: number, ring: number[][], z0: number, z1: number, o: { inward?: boolean; skip?: boolean } = {}): string {
  let n = first;
  let txt = '';
  const put = (line: string) => ((txt += `#${n}=${line};\n`), n++);
  const [lo, hi] = [z0, z1].map((z) => ring.map((p) => put(`IFCCARTESIANPOINT((${num(p[0]!)},${num(p[1]!)},${num(z)}))`))) as [number[], number[]];
  const sides = ring.map((_, i) => [lo[i]!, lo[(i + 1) % ring.length]!, hi[(i + 1) % ring.length]!, hi[i]!]);
  if (o.skip) sides.pop();
  const faces = [lo.slice().reverse(), hi, ...sides].map((ids) => {
    const loop = put(`IFCPOLYLOOP((${(o.inward ? ids.slice().reverse() : ids).map((x) => `#${x}`).join(',')}))`);
    return put(`IFCFACE((#${put(`IFCFACEOUTERBOUND(#${loop},.T.)`)}))`);
  });
  return `#${id}=IFCFACETEDBREP(#${put(`IFCCLOSEDSHELL((${faces.map((x) => `#${x}`).join(',')}))`)});\n${txt}`;
}
/** (반지름, 높이) 고리를 z축 둘레로 한 바퀴(deg면 그만큼) 돌린 회전 입체 #id~#id+6, 점은 #first부터 */
const lathe = (id: number, first: number, ring: number[][], deg = 360) => `#${id}=IFCREVOLVEDAREASOLID(#${id + 1},#${id + 2},#${id + 4},${num(deg)});
#${id + 1}=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#${id + 6});
#${id + 2}=IFCAXIS2PLACEMENT3D(#1,#${id + 3},#3);
#${id + 3}=IFCDIRECTION((0.,-1.,0.));
#${id + 4}=IFCAXIS1PLACEMENT(#1,#${id + 5});
#${id + 5}=IFCDIRECTION((0.,1.,0.));
${polyline(id + 6, first, ring)}
`;

describe('돌출이 아닌 오목한 입체의 빼기·교집합·합집합(31차)', () => {
  const ROOMY = { budgetMs: 1e6 };
  /** 항목 하나의 제품 */
  const solid = (items: string, id = '#120') => volumeOf(run(product(items, id, { repType: 'CSG' }), 'IFC4', ROOMY).batch);
  /** #110 op #120 */
  const op = (kind: string, a: string, b: string, opts: { budgetMs?: number } = ROOMY) =>
    run(product(`${a}\n#103=IFCBOOLEANRESULT(.${kind}.,#110,#120);\n${b}`, '#103', { repType: 'CSG' }), 'IFC4', opts).batch;
  const sound = (batch: ReturnType<typeof op>, v: number, box?: number[], area?: number) => {
    close(volumeOf(batch), v, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
    expect(batch.warnings).toEqual([]);
    expect(productOf(batch).status).toBe('ok');
    if (box) Array.from(productOf(batch).bbox).forEach((x, i) => expect(x).toBeCloseTo(box[i]!, 4));
    if (area) close(areaOf(batch), area, 1e-5);
  };
  const HOST = boxAt(110, [-2, -2, 0], [2, 2, 2]); // 4×4×2 = 32
  const HOST_BOX = [-2, -2, 0, 2, 2, 2];
  const rect = (r0: number, r1: number, z0: number, z1: number) => [[r0, z0], [r1, z0], [r1, z1], [r0, z1]];
  /** ㄱ자: 2×0.5 + 0.5×1 = 1.5 */
  const ELL = [[-1, -1], [1, -1], [1, -0.5], [-0.5, -0.5], [-0.5, 0.5], [-1, 0.5]];

  it('회전 입체로 빼기: 관(관통·막힘·속에 갇힘), 볼트 머리 구멍, 부채꼴, 고리', () => {
    const minus = (ring: number[][], removed: number, deg = 360) => sound(op('DIFFERENCE', HOST, lathe(120, 200, ring, deg)), 32 - removed, HOST_BOX);
    // 재료 안에 든 만큼의 부피: 같은 회전 입체를 상자 높이로 줄여 만든 것
    const part = (ring: number[][], deg = 360) => solid(lathe(120, 200, ring, deg));
    minus(rect(0.4, 0.5, -1, 3), part(rect(0.4, 0.5, 0, 2)));
    minus(rect(0.4, 0.5, 1, 3), part(rect(0.4, 0.5, 1, 2)));
    minus(rect(0.4, 0.5, 0.5, 1.5), part(rect(0.4, 0.5, 0.5, 1.5)));
    minus([[0, 0.5], [0.3, 0.5], [0.3, 1.5], [0.6, 1.5], [0.6, 3], [0, 3]], part([[0, 0.5], [0.3, 0.5], [0.3, 1.5], [0.6, 1.5], [0.6, 2], [0, 2]]));
    minus(rect(0, 0.8, -1, 3), part(rect(0, 0.8, 0, 2), 270), 270);
    const ring = Array.from({ length: 8 }, (_, k) => [0.8 + 0.2 * Math.cos((k * Math.PI) / 4), 1 + 0.2 * Math.sin((k * Math.PI) / 4)]);
    minus(ring, part(ring));
  });

  it('면으로 적은 ㄱ자로 빼기: 관통·막힘·갇힘, 끝이 상자 면과 같은 높이, 면을 안쪽으로 적어도', () => {
    for (const inward of [false, true])
      for (const [z0, z1, h] of [[-1, 3, 2], [1, 3, 1], [0.5, 1.5, 1], [0, 2, 2], [0, 1, 1]] as const) sound(op('DIFFERENCE', HOST, facets(120, 200, ELL, z0, z1, { inward })), 32 - 1.5 * h, HOST_BOX);
  });

  it('둘째가 볼록하지 않은 교집합: 돌출·면으로 적은 ㄱ자, 회전 관', () => {
    sound(op('INTERSECTION', HOST, `#120=IFCEXTRUDEDAREASOLID(#121,#4,#2,5.);\n${outline(ELL)}`), 3, [-1, -1, 0, 1, 0.5, 2]);
    sound(op('INTERSECTION', HOST, facets(120, 200, ELL, 1, 3)), 1.5, [-1, -1, 1, 1, 0.5, 2]);
    sound(op('INTERSECTION', HOST, lathe(120, 200, rect(0.4, 0.5, -1, 1))), solid(lathe(120, 200, rect(0.4, 0.5, 0, 1))));
  });

  it('오목한 경계의 반공간과의 교집합은 경계 안쪽만 남긴다(32차)', () => {
    const bounded = (ring: number[][], agree: string) => `#120=IFCPOLYGONALBOUNDEDHALFSPACE(#121,${agree},#4,#126);\n#121=IFCPLANE(#122);\n#122=IFCAXIS2PLACEMENT3D(#123,$,$);\n#123=IFCCARTESIANPOINT((0.,0.,1.5));\n${polyline(126, 200, ring)}\n`;
    const both = (ring: number[][], agree: string, v: number, box: number[], area?: number, a = HOST) => sound(op('INTERSECTION', a, bounded(ring, agree)), v, box, area);
    both(ELL, '.T.', 1.5 * 1.5, [-1, -1, 0, 1, 0.5, 1.5], 3 + 7 * 1.5);
    both(ELL.slice().reverse(), '.F.', 1.5 * 0.5, [-1, -1, 1.5, 1, 0.5, 2], 3 + 7 * 0.5);
    // ㄷ자가 좁은 상자를 두 덩이로 나눈다(경계는 상자 밖까지)
    const U = [[-2, -3], [2, -3], [2, 3], [1, 3], [1, -1], [-1, -1], [-1, 3], [-2, 3]];
    both(U, '.T.', 2 * 1.5, [-2, 0, 0, 2, 1, 1.5], 2 * (2 + 4 * 1.5), boxAt(110, [-2, 0, 0], [2, 1, 2]));
    // 볼록한 경계는 전처럼
    both([[-1, -1], [1, -1], [1, 1], [-1, 1]], '.T.', 6, [-1, -1, 0, 1, 1, 1.5], 8 + 12);
  });

  it('합집합은 겹친 곳을 한 번만 센다: 겹침·맞닿음·속에 듦·꿰뚫음의 부피와 겉넓이', () => {
    const union = (b: string, v: number, box: number[], area?: number, a = HOST) => sound(op('UNION', a, b), v, box, area);
    union(boxAt(120, [1, 1, 1], [3, 3, 3]), 32 + 8 - 1, [-2, -2, 0, 3, 3, 3], 64 + 24 - 6);
    union(boxAt(120, [2, -2, 0], [4, 2, 2]), 48, [-2, -2, 0, 4, 2, 2], 48 + 40);
    union(boxAt(120, [-1, -1, 0.5], [1, 1, 1]), 32, HOST_BOX, 64);
    union(HOST.replace(/#11(\d)/g, '#12$1'), 32, HOST_BOX, 64, boxAt(110, [-1, -1, 0.5], [1, 1, 1]));
    union(boxAt(120, [5, 5, 0], [6, 6, 1]), 33, [-2, -2, 0, 6, 6, 2], 64 + 6); // 떨어진 둘은 전처럼 둘 다
    union(lathe(120, 200, rect(0, 0.5, -1, 3)), 32 + solid(lathe(120, 200, rect(0, 0.5, 0, 2))), [-2, -2, -1, 2, 2, 3]);
  });

  it('겹겹: A − (B − C), A − (B ∪ C), A ∩ (B ∪ C)', () => {
    const inner = (kind: string) => `#120=IFCBOOLEANRESULT(.${kind}.,#130,#140);\n`;
    const [b, c] = [boxAt(130, [-1, -1, -1], [0, 0, 3]), boxAt(140, [-0.5, -0.5, -2], [0.5, 0.5, 4])];
    sound(op('DIFFERENCE', HOST, inner('DIFFERENCE') + b + c), 32 - 0.75 * 2, HOST_BOX);
    sound(op('DIFFERENCE', HOST, inner('UNION') + b + c), 32 - 1.75 * 2, HOST_BOX);
    sound(op('INTERSECTION', HOST, inner('UNION') + b + c), 1.75 * 2, [-1, -1, 0, 0.5, 0.5, 2]);
  });

  it('원기둥 구멍 둘이 한 모서리에서 스쳐 맞닿아도 닫히고, 구멍이 늘어도 구멍 둘레 점만큼만 는다', () => {
    const cyl = (id: number, x: number) => `#${id}=IFCEXTRUDEDAREASOLID(#${id + 1},#${id + 2},#2,5.);\n#${id + 1}=IFCCIRCLEPROFILEDEF(.AREA.,$,$,0.5);\n#${id + 2}=IFCAXIS2PLACEMENT3D(#${id + 3},$,$);\n#${id + 3}=IFCCARTESIANPOINT((${num(x)},0.,-1.));\n`;
    const hole = 32 - volumeOf(op('DIFFERENCE', HOST, cyl(120, 0)));
    const two = op('DIFFERENCE', `${HOST}#150=IFCBOOLEANRESULT(.DIFFERENCE.,#110,#130);\n${cyl(130, -0.5)}`, cyl(120, 0.5));
    sound(run(product(`${HOST}#103=IFCBOOLEANRESULT(.DIFFERENCE.,#150,#120);\n#150=IFCBOOLEANRESULT(.DIFFERENCE.,#110,#130);\n${cyl(130, -0.5)}${cyl(120, 0.5)}`, '#103', { repType: 'CSG' }), 'IFC4', ROOMY).batch, 32 - 2 * hole, HOST_BOX);
    const tris = (batch: ReturnType<typeof op>) => batch.meshes.reduce((n, m) => n + m.indices.length / 3, 0);
    // 둘레 50점: 옆면 100 + 위아래 뚜껑 2×(4 + 50 + 2 − 2) + 상자 옆면 8
    expect(tris(two)).toBeLessThanOrEqual(100 + 108 + 8);
  });

  it('열린 입체는 자르지 않고 알린다', () => {
    const batch = op('DIFFERENCE', HOST, facets(120, 200, ELL, 1, 3, { skip: true }));
    expect(batch.warnings.map((w) => w.code)).toEqual(['boolean-unsupported']);
    expect(productOf(batch).status).toBe('partial');
    close(volumeOf(batch), 32, 1e-6);
  });

  it('나누는 도중 시간 예산을 넘기면 원래 모양을 둔다', () => {
    let t = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => t++);
    const cut = op('DIFFERENCE', HOST, lathe(120, 200, rect(0.4, 0.5, -1, 3)), { budgetMs: 3 });
    t = 0;
    const both = op('UNION', HOST, facets(120, 200, ELL, 1, 3), { budgetMs: 3 });
    clock.mockRestore();
    expect([cut, both].map((x) => x.warnings.map((w) => w.code))).toEqual([['time-budget'], ['time-budget']]);
    close(volumeOf(cut), 32, 1e-6);
    close(volumeOf(both), 32 + 3, 1e-6); // 합치지 못하면 둘 다 그대로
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

  it('면으로 적은 ㄱ자와 회전 관 개구부를 자르고, 열린 껍질이면 자르지 않고 알린다(31차)', () => {
    const ring = [[1, 1], [3, 1], [3, 1.5], [1.5, 1.5], [1.5, 2.5], [1, 2.5]];
    const wall = (item: string) => product(WALL, '#110', { cls: 'IFCWALL' }) + opening('', 0).replace(/#207=.*\n/, '') + item;
    const { batch } = run(wall(facets(207, 300, ring, 0, 0.5)), 'IFC4', { budgetMs: 1e6 });
    close(volumeOf(batch), 2.4 - 1.5 * 0.2, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
    expect(productOf(batch).status).toBe('ok');
    // 반지름 0.5 원을 회전 입체로 적은 구멍: 벽의 원점 둘레라 4분의 1만 벽에 든다
    const round = run(wall(lathe(207, 300, [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]])), 'IFC4', { budgetMs: 1e6 }).batch;
    const disc = (50 / 2) * 0.25 * Math.sin((2 * Math.PI) / 50);
    expect(Math.abs(volumeOf(round) - (2.4 - (disc / 4) * 0.2))).toBeLessThan(1e-3);
    expect(closedOf(round)).toEqual([true]);
    expect(productOf(round).status).toBe('ok');
    const open = run(wall(facets(207, 300, ring, 0, 0.5, { skip: true })), 'IFC4', { budgetMs: 1e6 }).batch;
    expect(productOf(open).status).toBe('partial');
    expect(open.warnings.map((w) => w.code)).toEqual(['opening-fallback']);
    close(volumeOf(open), 2.4, 1e-6);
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

  it('속이 빈 단면의 개구부: 벽을 뚫거나 중간까지, 거울 사상으로 놓아도(30차)', () => {
    const wall = (profile: string, z: number) => product(WALL, '#110', { cls: 'IFCWALL' }) + opening(profile, z);
    const hollow = `#208=IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,$,#209,1.,1.,0.1,$,$);
#209=IFCAXIS2PLACEMENT2D(#210,$);
#210=IFCCARTESIANPOINT((2.,1.));`;
    const check = (body: string, v: number) => {
      const { batch } = run(body, 'IFC4', { budgetMs: 1e6 });
      close(volumeOf(batch), v, 1e-6);
      expect(closedOf(batch)).toEqual([true]);
      expect(productOf(batch).status).toBe('ok');
    };
    check(wall(hollow, 0.5), 2.4 - 0.36 * 0.2);
    check(wall(hollow, 0.5).replace('#208,#4,#2,0.5)', '#208,#4,#2,0.2)'), 2.4 - 0.36 * 0.1); // 벽 두께의 반까지
    check(wall(hollow, -1), 2.4 - (0.5 - 0.32) * 0.2); // 벽 아랫면에 걸침
    // 비대칭 단면(ㄱ자에 구멍)을 거울 사상으로
    const ell = `#208=IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,#209,(#210));
${polyline(209, 220, [[-3, 0.5], [-1, 0.5], [-1, 1], [-2, 1], [-2, 2], [-3, 2]])}
${polyline(210, 230, [[-2.8, 0.7], [-2.4, 0.7], [-2.4, 1.2], [-2.8, 1.2]])}
#180=IFCMAPPEDITEM(#181,#183);
#181=IFCREPRESENTATIONMAP(#4,#182);
#182=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#207));
#183=IFCCARTESIANTRANSFORMATIONOPERATOR3D(#184,#8,#1,1.,#2);
#184=IFCDIRECTION((-1.,0.,0.));`;
    check(wall(ell, 0.5).replace("'SweptSolid',(#207));\n#207", "'MappedRepresentation',(#180));\n#207"), 2.4 - (2 * 0.5 + 1 - 0.2) * 0.2);
  });

  it('단면이 여럿인 개구부를 자르다 시간 예산을 넘기면 반만 잘린 벽을 두지 않는다(30차)', () => {
    const two = `#208=IFCCOMPOSITEPROFILEDEF(.AREA.,$,(#209,#219),$);
#209=IFCRECTANGLEPROFILEDEF(.AREA.,$,#210,0.5,1.);
#210=IFCAXIS2PLACEMENT2D(#211,$);
#211=IFCCARTESIANPOINT((1.,1.));
#219=IFCRECTANGLEPROFILEDEF(.AREA.,$,#220,0.5,1.);
#220=IFCAXIS2PLACEMENT2D(#221,$);
#221=IFCCARTESIANPOINT((3.,1.));`;
    const body = product(WALL, '#110', { cls: 'IFCWALL' }) + opening(two, 0.5);
    close(volumeOf(run(body, 'IFC4', { budgetMs: 1e6 }).batch), 2.4 - 0.2, 1e-6);
    // 시계를 볼 때마다 1 ms가 간다: 자르기 앞(둘째 봄)은 예산 안, 둘째 단면 앞(셋째 봄)은 예산 밖
    let t = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => t++);
    const { batch } = run(body, 'IFC4', { budgetMs: 1 });
    clock.mockRestore();
    expect(batch.warnings.map((w) => w.code)).toEqual(['time-budget']);
    expect(productOf(batch).status).toBe('partial');
    close(volumeOf(batch), 2.4, 1e-6);
  });

  it('오래 걸리는 오목한 입체가 시간을 다 써도 전에 뚫리던 문은 그대로 뚫린다(31차)', () => {
    // 바닥까지 닿는 문(단면 구멍이 되지 않음)과, 위쪽의 면으로 적은 ㄱ자(벽 x 2.2~3.8을 온 두께로 지남)
    const voids = (id: number, item: number, body: string) => `
#${id}=IFCRELVOIDSELEMENT('gv${id}',$,$,$,#100,#${id + 1});
#${id + 1}=IFCOPENINGELEMENT('go${id}',$,'O',$,$,#7,#${id + 2},$,$);
#${id + 2}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${id + 3}));
#${id + 3}=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#${item}));
${body}`;
    const ring = [[2.2, -1], [3.8, -1], [3.8, 1], [3, 1], [3, 0.5], [2.2, 0.5]];
    const door = voids(700, 710, boxAt(710, [0.5, -0.1, 0], [1.5, 0.3, 2]));
    const wall = product(WALL, '#110', { cls: 'IFCWALL' });
    const slow = voids(400, 410, facets(410, 420, ring, 2.5, 4));
    const cutBody = product(`${WALL}\n#103=IFCBOOLEANRESULT(.DIFFERENCE.,#110,#120);\n${facets(120, 420, ring, 2.5, 4)}`, '#103', { cls: 'IFCWALL', repType: 'CSG' });
    for (const [body, budgetMs] of [[wall + slow + door, 6], [cutBody + door, 20]] as const) {
      const all = run(body, 'IFC4', { budgetMs: 1e6 }).batch;
      close(volumeOf(all), 2.4 - 0.4 - 1.6 * 0.2 * 0.5, 1e-6);
      expect(productOf(all).status).toBe('ok');
      // 시계를 볼 때마다 1 ms가 간다: ㄱ자를 나누는 도중에 예산이 끝난다
      let t = 0;
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => t++);
      const { batch } = run(body, 'IFC4', { budgetMs });
      clock.mockRestore();
      expect(batch.warnings.map((w) => w.code)).toEqual(['time-budget']);
      expect(productOf(batch).status).toBe('partial');
      close(volumeOf(batch), 2.4 - 0.4, 1e-6);
    }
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
