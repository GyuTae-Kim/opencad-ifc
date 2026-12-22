/** 33차: IFC4X3 정렬 곡선(IfcCurveSegment·IfcGradientCurve)을 프레넬 적분의 표 값, 손셈, 명세 부속서 E 정렬 예제의 값과 견준다 */
import { describe, expect, it } from 'vitest';
import { curvePoints, Geo, newCaches, worldMatrix } from '../../../src/ifc/geom';
import { alignmentPath, type Path } from '../../../src/ifc/geom/alignment';
import { FakeStore, ifc } from './fakeStore';

const num = (x: number) => (Number.isInteger(x) ? `${x}.` : String(x).replace('e', 'E'));
const HEAD = '#1=IFCCARTESIANPOINT((0.,0.));\n#2=IFCVECTOR(#4,1.);\n#3=IFCAXIS2PLACEMENT2D(#1,$);\n#4=IFCDIRECTION((1.,0.));\n';
const LINE = 'IFCLINE(#1,#2)';
const circle = (r: number) => `IFCCIRCLE(#3,${num(r)})`;
const clothoid = (a: number) => `IFCCLOTHOID(#3,${num(a)})`;
const polynomial = (...y: number[]) => `IFCPOLYNOMIALCURVE(#3,(0.,1.),(${y.map(num)}),$)`;

/** [부모 곡선, 놓을 점, 진행 방향, SegmentStart, SegmentLength] */
type Segment = [parent: string, at: number[], dir: number[], start: number | string, length: number];
const segments = (from: number, list: Segment[]): [refs: string, text: string] => [
  list.map((_, i) => `#${from + 5 * i}`).join(),
  list.map(([parent, at, dir, start, length], i) => { const k = from + 5 * i; return `#${k}=IFCCURVESEGMENT(.CONTINUOUS.,#${k + 1},${typeof start === 'string' ? start : `IFCLENGTHMEASURE(${num(start)})`},IFCLENGTHMEASURE(${num(length)}),#${k + 2});\n#${k + 1}=IFCAXIS2PLACEMENT2D(#${k + 3},#${k + 4});\n#${k + 2}=${parent};\n#${k + 3}=IFCCARTESIANPOINT((${at.map(num)}));\n#${k + 4}=IFCDIRECTION((${dir.map(num)}));\n`; }).join(''),
];
const plan = (...list: Segment[]) => { const [refs, text] = segments(100, list); return `#50=IFCCOMPOSITECURVE((${refs}),.F.);\n${text}`; };
const profile = (...list: Segment[]) => { const [refs, text] = segments(300, list); return `#51=IFCGRADIENTCURVE((${refs}),.F.,#50,$);\n${text}`; };
const geo = (text: string) => new Geo(new FakeStore(ifc('IFC4X3', HEAD + text)), { lengthToMetre: 1, angleToRad: 1, shift: [0, 0, 0] }, newCaches());
const pathOf = (text: string, id = 50): Path => { const g = geo(text); return alignmentPath(g, id, (c) => curvePoints(g, c))!; };
const near = (got: number[], want: number[], tol = 1e-9) => want.forEach((w, i) => expect(Math.abs(got[i]! - w), `${got} ≠ ${want}`).toBeLessThan(tol));
const X = [1, 0];

// 부속서 E 정렬 예제의 값
const PLAN = plan(
  [LINE, [0, 0], X, 0, 400],
  [clothoid(-273.861278752584), [400, 0], X, 0, 150],
  [circle(500), [549.662851380011, -7.48795505445], [0.988771077936042, -0.149438132473604], 0, -400],
  [LINE, [881.65153753789, -211.03194929054], [0.58168308946, -0.81341550478], 0, 0],
);
const DOWN = [0.999999500000375, -9.99999499995919e-4];
const UP = [0.999999901234583, 4.44444400554072e-4];
const PROFILE = profile(
  [LINE, [0, 150], DOWN, 0, 450.000218741065],
  [circle(69230.7996321627), [449.999993741124, 149.550000006261], DOWN, 4.71138898071803, 100.00001881],
  [LINE, [550, 149.522222225005], UP, 0, 400.000039506171],
  [LINE, [950, 149.7], UP, 0, 0],
);

describe('정렬 곡선', () => {
  // 매개변수 A = 1/√π면 방향 각이 πs²/2라 점이 곧 프레넬 적분 (C(s), S(s))
  const [C1, S1, C5, S5] = [0.7798934003768228, 0.4382591473903548, 0.4923442258714464, 0.0647324328599993];
  const A = 1 / Math.sqrt(Math.PI);

  it('클로소이드는 프레넬 적분의 표 값과 같고, 음수 상수는 오른쪽으로 굽는다', () => {
    const left = pathOf(plan([clothoid(A), [0, 0], X, 0, 2]));
    near(left.at(0.5).p, [C5, S5, 0]);
    near([...left.at(1).p, ...left.at(1).t], [C1, S1, 0, 0, 1, 0]);
    near([...left.at(2).p, ...left.at(2).t], [0.4882534060753408, 0.3434156783636982, 0, 1, 0, 0]);
    const right = pathOf(plan([clothoid(-A), [0, 0], X, 0, 1]));
    near([...right.at(1).p, ...right.at(1).t], [C1, -S1, 0, 0, -1, 0]);
  });

  it('가운데에서 시작하거나 거꾸로 지나는 토막도 시작점과 진행 방향을 Placement에 맞춘다', () => {
    // s = 1에서 변곡점까지 거꾸로: 부모의 진행 방향 (0,−1)이 +x에 놓인다
    const back = pathOf(plan([clothoid(A), [0, 0], X, 1, -1])).at(1);
    near([...back.p, ...back.t], [S1, -C1, 0, 0, -1, 0]);
    // s = 0.5(방향 각 π/8)부터 1까지를 +y로
    const [c, s, dx, dy] = [Math.cos(Math.PI / 8), Math.sin(Math.PI / 8), C1 - C5, S1 - S5];
    near(pathOf(plan([clothoid(A), [5, 6], [0, 1], 0.5, 0.5])).at(0.5).p, [5 - (dy * c - dx * s), 6 + dx * c + dy * s, 0]);
  });

  it('부속서 예제: 직선·클로소이드·음수 길이 원호의 이은 자리와 끝, 세로 직선·원호의 높이', () => {
    const path = pathOf(PLAN);
    expect(path.length).toBeCloseTo(950, 9);
    near([...path.at(549.999999999).p, ...path.at(550).t], [549.662851380011, -7.48795505445, 0, 0.988771077936042, -0.149438132473604], 1e-8);
    near([...path.at(950).p, ...path.at(950).t], [881.65153753789, -211.03194929054, 0, 0.58168308946, -0.81341550478], 1e-8);
    const g = pathOf(PLAN + PROFILE, 51);
    near([300, 450, 550, 950].map((d) => g.at(d).p[2]), [149.7, 149.55, 149.522222225, 149.7], 1e-7);
    // 세로 원호: 중심이 시작점에서 (R·0.001, R)인 원
    const R = 69230.7996321627, xc = 449.999993741124 - R * DOWN[1]!, zc = 149.550000006261 + R * DOWN[0]!;
    near([g.at(500).p[2]], [zc - Math.sqrt(R * R - (500 - xc) ** 2)]);
    // 위에서 보면 평면 선형 그대로(거리는 수평 거리)
    near(g.at(777).p.slice(0, 2), path.at(777).p.slice(0, 2));
  });

  it('세로 포물선(IfcPolynomialCurve): 기울기 +2%에서 −1%로, 길이 100', () => {
    const base = '#50=IFCPOLYLINE((#60,#61));\n#60=IFCCARTESIANPOINT((0.,0.));\n#61=IFCCARTESIANPOINT((0.,200.));\n';
    const g = pathOf(base + profile([LINE, [0, 10], [1, 0.02], 0, 50 * Math.hypot(1, 0.02)], [polynomial(0, 0.02, -0.00015), [50, 11], [1, 0.02], 0, 100.0075], [LINE, [150, 11.5], [1, -0.01], 0, 50 * Math.hypot(1, 0.01)]), 51);
    const parabola = (x: number) => 11 + 0.02 * x - 0.00015 * x * x;
    for (const [d, z] of [[25, 10.5], [80, parabola(30)], [100, parabola(50)], [149, parabola(99)], [175, 11.25]] as const) near(g.at(d).p, [0, d, z]);
    near([g.at(100).t[2] / g.at(100).t[1]], [0.02 - 0.0003 * 50]);
  });

  it('정렬 곡선을 따라 놓은 요소: 바탕 곡선의 거리, 왼쪽 띄움, 접선에 수직인 위 띄움', () => {
    const place = (d: number, off: string) => `#80=IFCLINEARPLACEMENT($,#81,$);\n#81=IFCAXIS2PLACEMENTLINEAR(#82,$,$);\n#82=IFCPOINTBYDISTANCEEXPRESSION(IFCLENGTHMEASURE(${num(d)}),${off},#51);\n`;
    // 직선 구간 d = 100: 기울기 −0.001의 내리막, 진행 방향 +x
    const m = worldMatrix(geo(PLAN + PROFILE + place(100, '2.,3.,$')).store, 80);
    near([m[12]!, m[13]!, m[14]!], [100 + 3 * 0.001, 2, 149.9 + 3], 3e-6);
    near([m[0]!, m[1]!, m[2]!], [DOWN[0]!, 0, DOWN[1]!]);
    // 원호 구간 끝: 진행 방향의 왼쪽
    const e = worldMatrix(geo(PLAN + PROFILE + place(950, '1.,$,$')).store, 80);
    near([e[12]!, e[13]!], [881.65153753789 + 0.81341550478, -211.03194929054 + 0.58168308946], 1e-7);
  });

  it('나눈 점은 곡선에서 1 mm 안', () => {
    const g = geo(PLAN + PROFILE);
    const path = alignmentPath(g, 51, (c) => curvePoints(g, c))!;
    const stops = path.stops(g.chord);
    expect(curvePoints(g, 51)).toHaveLength(stops.length);
    for (let i = 0; i + 1 < stops.length; i++) {
      const [a, b, m] = [stops[i]!, stops[i + 1]!, (stops[i]! + stops[i + 1]!) / 2].map((d) => path.at(d).p);
      expect(Math.hypot(...[0, 1, 2].map((k) => m![k]! - (a![k]! + b![k]!) / 2))).toBeLessThan(0.00101);
    }
  });

  it('식을 모르는 나선, 매개변수로 적은 길이, 이어지지 않는 토막은 그리지 않고 알린다', () => {
    const codes = (text: string, id = 50) => { const g = geo(text); return [curvePoints(g, id), [...new Set(g.warnings.map((w) => w.code))].sort()]; };
    const no = [null, ['unsupported-curve', 'unsupported-curve-segment']];
    expect(codes(plan([LINE, [0, 0], X, 0, 10], ['IFCCOSINESPIRAL(#3,1.,$)', [10, 0], X, 0, 10]))).toEqual(no);
    expect(codes(plan([clothoid(10), [0, 0], X, 'IFCPARAMETERVALUE(1.)', 10]))).toEqual(no);
    expect(codes(plan([LINE, [0, 0], X, 0, 10], [LINE, [10, 3], X, 0, 10]))).toEqual(no);
    // 높이가 하나로 정해지지 않는 수직 토막
    expect(codes(PLAN + profile([LINE, [0, 0], [0, 1], 0, 10]), 51)).toEqual(no);
  });
});
