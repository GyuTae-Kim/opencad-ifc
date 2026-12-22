/** 33차: 형상의 점·단면에 측량 좌표를 바로 적은 모형도 원점 가까이의 같은 모형과 부피·넓이·상자가 같다 */
import { describe, expect, it } from 'vitest';
import { convexPartition } from '../../../src/ifc/geom/boolean/clip';
import { isWatertight } from '../../../src/ifc/geom/mesh';
import { areaOf, closedOf, product, productOf, run, volumeOf } from './helpers';

type V = number[];
/** 길이 단위 k(m)로 O만큼 먼 자리에 적는 도구 */
function kit(O: V, k: number) {
  const n = (x: number) => String(+(x / k).toPrecision(16)).replace(/^(-?\d+)$/, '$1.');
  const at = (p: V) => p.map((x, i) => n(x + O[i]!)).join();
  /** 단면의 점에 자리를 적은 돌출(고리 ring, 높이 z0~z1) */
  const prism = (id: number, ring: V[], z0: number, z1: number) =>
    `#${id}=IFCEXTRUDEDAREASOLID(#${id + 1},#${id + 2},#2,${n(z1 - z0)});\n#${id + 1}=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#${id + 4});\n#${id + 2}=IFCAXIS2PLACEMENT3D(#${id + 3},$,$);\n#${id + 3}=IFCCARTESIANPOINT((0.,0.,${n(z0 + O[2]!)}));\n${loop(id + 4, ring)}`;
  const loop = (id: number, ring: V[]) => `#${id}=IFCPOLYLINE((${[...ring, ring[0]!].map((_, i) => `#${id + 1 + (i % ring.length)}`)}));\n${ring.map((p, i) => `#${id + 1 + i}=IFCCARTESIANPOINT((${at(p)}));\n`).join('')}`;
  /** 면으로 적은 기둥 */
  const brep = (id: number, ring: V[], z0: number, z1: number) => {
    const m = ring.length, p = id + 2, f = p + 2 * m;
    const faces = [ring.map((_, i) => m - 1 - i), ring.map((_, i) => m + i), ...ring.map((_, i) => [i, (i + 1) % m, m + ((i + 1) % m), m + i])];
    return (
      `#${id}=IFCFACETEDBREP(#${id + 1});\n#${id + 1}=IFCCLOSEDSHELL((${faces.map((_, i) => `#${f + 3 * i}`)}));\n` +
      [z0, z1].flatMap((z, k) => ring.map((q, i) => `#${p + k * m + i}=IFCCARTESIANPOINT((${at([q[0]!, q[1]!, z])}));\n`)).join('') +
      faces.map((l, i) => `#${f + 3 * i}=IFCFACE((#${f + 3 * i + 1}));\n#${f + 3 * i + 1}=IFCFACEOUTERBOUND(#${f + 3 * i + 2},.T.);\n#${f + 3 * i + 2}=IFCPOLYLOOP((${l.map((v) => `#${p + v}`)}));\n`).join('')
    );
  };
  const cylinder = (id: number, r: number, h: number, c: V) => `#${id}=IFCEXTRUDEDAREASOLID(#${id + 1},#${id + 2},#2,${n(h)});\n#${id + 1}=IFCCIRCLEPROFILEDEF(.AREA.,$,$,${n(r)});\n#${id + 2}=IFCAXIS2PLACEMENT3D(#${id + 3},$,$);\n#${id + 3}=IFCCARTESIANPOINT((${at(c)}));\n`;
  /** 경계 고리가 ring이고 z 아래가 재료인 반공간 */
  const bounded = (id: number, ring: V[], z: number) => `#${id}=IFCPOLYGONALBOUNDEDHALFSPACE(#${id + 1},.T.,#4,#${id + 4});\n#${id + 1}=IFCPLANE(#${id + 2});\n#${id + 2}=IFCAXIS2PLACEMENT3D(#${id + 3},$,$);\n#${id + 3}=IFCCARTESIANPOINT((${at([0, 0, z])}));\n${loop(id + 4, ring)}`;
  return { prism, brep, cylinder, bounded };
}
type Kit = ReturnType<typeof kit>;

const hole = (i: number, items: string) => `#${2900 + i}=IFCRELVOIDSELEMENT('v${i}',$,$,$,#100,#${3000 + i * 10});\n#${3000 + i * 10}=IFCOPENINGELEMENT('o${i}',$,'O',$,$,#7,#${3001 + i * 10},$,$);\n#${3001 + i * 10}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${3002 + i * 10}));\n#${3002 + i * 10}=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#${500 + i * 100}));\n${items}`;

const rect = (x0: number, y0: number, x1: number, y1: number): V[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const ELL = [[1, 1], [3, 1], [3, 1.5], [1.5, 1.5], [1.5, 2.5], [1, 2.5]]; // 넓이 1.5
const TEE = [[0, 0], [4, 0], [4, 3], [2.5, 3], [2.5, 2], [3, 2], [3, 1], [1, 1], [1, 2], [1.5, 2], [1.5, 3], [0, 3]]; // 12 − 2 − 1 = 9

/** [이름, 모형, 손으로 센 부피] */
const CASES: [string, (k: Kit) => [items: string, ids: string, rest?: string], number][] = [
  ['오목한 경계의 반공간과 겹친 상자', (k) => [`#103=IFCBOOLEANRESULT(.INTERSECTION.,#120,#160);\n${k.prism(120, rect(-1, -1, 5, 4), 0, 2)}${k.bounded(160, TEE, 1)}`, '#103'], 9],
  ['오목한 개구부가 반만 판 판', (k) => [k.prism(103, rect(0, 0, 4, 3), 0, 1), '#103', hole(0, k.prism(500, ELL, 0.5, 2))], 12 - 0.75],
  // 소수 넷째 자리로 돌려 적은 고리라 한 직선이던 점들이 2e-5 rad씩 꺾인다
  ['거의 한 직선인 점이 이어진 홈을 반만 판 판', (k) => [k.prism(103, rect(-3, -1, 5, 6), 0, 1), '#103', hole(0, k.prism(500, TEE.map(([x, y]) => [+(x! * Math.cos(0.3) - y! * Math.sin(0.3)).toFixed(4), +(x! * Math.sin(0.3) + y! * Math.cos(0.3)).toFixed(4)]), 0.5, 2))], 56 - 4.5],
  ['면으로 적은 강판의 5 mm 네모 구멍', (k) => [k.brep(200, rect(0, 0, 0.2, 0.2), 0, 0.006), '#200', hole(0, k.brep(500, rect(0.1, 0.1, 0.105, 0.105), -1, 1))], 0.006 * (0.04 - 0.005 ** 2)],
];

describe('측량 좌표를 형상에 바로 적은 모형', () => {
  const places: [string, V, number][] = [['m', [354231.137, 5412876.482, 61.25], 1], ['mm', [354231.137, 5412876.482, 61.25], 0.001], ['ft', [354231.137, 5412876.482, 61.25], 0.3048], ['10 km', [12345.678, -9876.543, 12.3], 1]];
  const measure = (O: V, k: number, make: (typeof CASES)[number][1]) => {
    const [items, ids, rest = ''] = make(kit(O, k));
    const { batch } = run(product(items, ids) + rest, 'IFC4', { lengthToMetre: k, shift: O as [number, number, number], budgetMs: 1e6 });
    const p = productOf(batch);
    return { v: volumeOf(batch), a: areaOf(batch), box: [...p.bbox], closed: closedOf(batch), status: p.status };
  };
  for (const [name, make, volume] of CASES)
    it(name, () => {
      const near = measure([0, 0, 0], 1, make);
      expect(Math.abs(near.v / volume - 1)).toBeLessThan(1e-6);
      for (const [unit, O, k] of places) {
        const far = measure(O, k, make);
        expect.soft(Math.abs(far.v / volume - 1), `${unit} 부피`).toBeLessThan(1e-5);
        expect.soft(Math.abs(far.a / near.a - 1), `${unit} 넓이`).toBeLessThan(1e-5);
        far.box.forEach((x, i) => expect.soft(x, `${unit} 상자 ${i}`).toBeCloseTo(near.box[i]!, 5));
        expect.soft([far.closed, far.status], unit).toEqual([near.closed, near.status]);
      }
    });

  it('강판의 볼트 구멍 넷(지름 18 mm)이 모두 뚫리고 닫힌다', () => {
    const c = Math.cos(0.3), s = Math.sin(0.3);
    const turn = (x: number, y: number): V => [+(x * c - y * s).toFixed(6), +(x * s + y * c).toFixed(6)];
    const make = (k: Kit): [string, string, string] => [
      k.brep(200, rect(0, 0, 0.2, 0.2).map(([x, y]) => turn(x!, y!)), 0, 0.006),
      '#200',
      [0, 1, 2, 3].map((i) => hole(i, k.cylinder(500 + i * 100, 0.009, 0.1, [...turn(0.06 + 0.08 * (i % 2), 0.06 + 0.08 * (i >> 1)), -0.05]))).join(''),
    ];
    const near = measure([0, 0, 0], 1, make);
    expect(near.closed).toEqual([true]);
    for (const [unit, O, k] of places) {
      const far = measure(O, k, make);
      expect.soft(Math.abs(far.v / near.v - 1), unit).toBeLessThan(1e-4);
      expect.soft(far.closed, unit).toEqual([true]);
    }
  });

  it('먼 곳의 오목한 고리를 볼록하다고 보지 않는다', () => {
    const far = ELL.map(([x, y]): [number, number] => [x! + 354231137, y! + 5412876482]);
    expect(convexPartition(far).length).toBeGreaterThan(1);
    // 가운데에 점이 있는 볼록 고리는 전처럼 한 조각
    expect(convexPartition([[0, 0], [1, 0], [2, 0], [2, 2], [0, 2]]).length).toBe(1);
  });

  it('닫힘은 float32로 줄이기 전에 첫 점에서 잰 좌표로 본다', () => {
    // 뚜껑이 없는 0.1 m 상자: 5412 km 밖에서는 float32의 격자가 0.5 m라 여덟 꼭짓점이 한 점으로 모인다
    const p = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [354231.1 + 0.1 * (i & 1), 5412876.4 + 0.1 * ((i >> 1) & 1), 0.1 * (i >> 2)]);
    const quads = [[0, 2, 3, 1], [0, 1, 5, 4], [1, 3, 7, 5], [3, 2, 6, 7], [2, 0, 4, 6]];
    const open = quads.flatMap(([a, b, c, d]) => [a!, b!, c!, a!, c!, d!]);
    expect(isWatertight(p, open)).toBe(false);
    expect(isWatertight(p, [...open, 4, 5, 7, 4, 7, 6])).toBe(true);
  });
});
