/**
 * IfcGrid의 축선(37차 — 손셈과 견줌, 실제 모델 세션으로 열어 색인의 grids를 본다).
 * 층은 세계 (E, 2E, 1 m)에 놓고 90° 돌린다: 층의 (x, y)는 세계 (E − y, 2E + x)다. 격자는 층의 (2, 0) m에 놓는다.
 */
import { describe, expect, it } from 'vitest';
import type { FromModel, GeometryBatch, GridLines, ModelIndexData, ToModel } from '../../../src/contracts';
import { SceneBuilder } from '../../../src/app/scene';
import { ModelSession } from '../../../src/worker/session';

const g = (n: number): string => `'${String(n).padStart(22, '0')}'`;
type Unit = 'mm' | 'm' | 'ft';
const METRE: Record<Unit, number> = { mm: 0.001, m: 1, ft: 0.3048 };

/** 축 하나의 곡선 줄들(번호는 n부터, 맨 앞이 곡선). L은 m → 파일 단위 글 */
type Curve = (n: number, L: (m: number) => string) => string[];
const point = (n: number, p: number[], L: (m: number) => string): string => `#${n}=IFCCARTESIANPOINT((${p.map(L).join()}));`;
const line = (p: number[], d: number[], long = 1): Curve => (n, L) => [
  `#${n}=IFCLINE(#${n + 1},#${n + 2});`,
  point(n + 1, p, L),
  `#${n + 2}=IFCVECTOR(#${n + 3},${L(long)});`,
  `#${n + 3}=IFCDIRECTION((${d.map((v) => v.toFixed(3)).join()}));`,
];
const poly = (...ps: number[][]): Curve => (n, L) => [`#${n}=IFCPOLYLINE((${ps.map((_, i) => `#${n + 1 + i}`).join()}));`, ...ps.map((p, i) => point(n + 1 + i, p, L))];
const circle = (r: number): Curve => (n, L) => [`#${n}=IFCCIRCLE(#${n + 1},${L(r)});`, `#${n + 1}=IFCAXIS2PLACEMENT2D(#${n + 2},$);`, point(n + 2, [0, 0], L)];

/** 격자들(축은 [이름, 곡선]의 U·V·W 목록)과 층의 (8, 5) m에 선 기둥(0.4 × 0.4 × 3 m) */
function file(schema: string, unit: Unit, grids: [string, Curve][][][], E = 0): string {
  const tail = schema === 'IFC2X3' ? '' : ',$';
  const L = (m: number): string => {
    const v = Number((m / METRE[unit]).toFixed(9));
    return Number.isInteger(v) ? `${v}.` : String(v);
  };
  const length =
    unit === 'ft'
      ? "#8=IFCCONVERSIONBASEDUNIT(#80,.LENGTHUNIT.,'FOOT',#81);\n#80=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);\n#81=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),#82);\n#82=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);"
      : `#8=IFCSIUNIT(*,.LENGTHUNIT.,${unit === 'mm' ? '.MILLI.' : '$'},.METRE.);`;
  const lines = [
    `#1=IFCPROJECT(${g(1)},$,'P',$,$,$,$,(#5),#7);`,
    `#5=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,#3,$);`,
    '#7=IFCUNITASSIGNMENT((#8));',
    length,
    '#2=IFCCARTESIANPOINT((0.,0.,0.));',
    '#3=IFCAXIS2PLACEMENT3D(#2,$,$);',
    '#4=IFCDIRECTION((0.,0.,1.));',
    '#6=IFCDIRECTION((0.,1.,0.));',
    `#20=IFCBUILDINGSTOREY(${g(20)},$,'1F',$,$,#21,$,$,.ELEMENT.,${L(1)});`,
    '#21=IFCLOCALPLACEMENT($,#22);',
    '#22=IFCAXIS2PLACEMENT3D(#23,#4,#6);',
    point(23, [E, 2 * E, 1], L),
    `#24=IFCRELAGGREGATES(${g(24)},$,$,$,#1,(#20));`,
    `#25=IFCRELCONTAINEDINSPATIALSTRUCTURE(${g(25)},$,$,$,(${['#30', ...grids.map((_, i) => `#${1000 * (i + 1)}`)].join()}),#20);`,
    `#30=IFCCOLUMN(${g(30)},$,'C',$,$,#31,#34,$${tail});`,
    '#31=IFCLOCALPLACEMENT(#21,#32);',
    '#32=IFCAXIS2PLACEMENT3D(#33,$,$);',
    point(33, [8, 5, 0], L),
    '#34=IFCPRODUCTDEFINITIONSHAPE($,$,(#35));',
    "#35=IFCSHAPEREPRESENTATION(#5,'Body','SweptSolid',(#36));",
    `#36=IFCEXTRUDEDAREASOLID(#37,#3,#4,${L(3)});`,
    `#37=IFCRECTANGLEPROFILEDEF(.AREA.,$,#38,${L(0.4)},${L(0.4)});`,
    '#38=IFCAXIS2PLACEMENT2D(#39,$);',
    '#39=IFCCARTESIANPOINT((0.,0.));',
    point(40, [2, 0, 0], L),
    '#41=IFCAXIS2PLACEMENT3D(#40,$,$);',
    '#42=IFCLOCALPLACEMENT(#21,#41);',
  ];
  grids.forEach((lists, i) => {
    const id = 1000 * (i + 1);
    let n = id + 1;
    const refs = lists.map((axes) =>
      axes.map(([tag, curve]) => {
        const own = curve(n + 1, L);
        const axis = n;
        lines.push(`#${axis}=IFCGRIDAXIS(${tag ? `'${tag}'` : '$'},#${axis + 1},.F.);`, ...own);
        n += own.length + 1;
        return `#${axis}`;
      }),
    );
    const [u, v, w] = [0, 1, 2].map((k) => (refs[k]?.length ? `(${refs[k]!.join()})` : '$'));
    lines.push(`#${id}=IFCGRID(${g(id)},$,'G',$,$,#42,$,${u},${v},${w}${tail});`);
  });
  const head = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n`;
  return `${head}${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

async function open(text: string) {
  const posts: (FromModel | { t: 'batch'; batch: GeometryBatch })[] = [];
  const session = new ModelSession((m) => void posts.push(m as FromModel));
  await session.receive({ t: 'open', req: 1, model: 1, name: 'g.ifc', bytes: new TextEncoder().encode(text).buffer as ArrayBuffer, opts: { geometry: true } } as ToModel);
  const index = (posts.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
  const scene = new SceneBuilder(1);
  for (const m of posts) if (m.t === 'batch') scene.add(m.batch);
  /** 축의 점들(세계 좌표 m) */
  const at = (grid: GridLines, i: number): number[][] => {
    const p = grid.axes[i]!.points;
    return Array.from({ length: p.length / 3 }, (_, k) => [0, 1, 2].map((a) => p[3 * k + a]! + index.shift[a]!));
  };
  return { index, scene, at };
}
const near = (got: number[][], want: number[][], digits = 6): void => {
  expect(got).toHaveLength(want.length);
  got.forEach((p, i) => p.forEach((v, k) => expect(v, `${i}/${k}`).toBeCloseTo(want[i]![k]!, digits)));
};

describe('IfcGrid의 축선(37차)', () => {
  // E: 200 km 밖의 측량 좌표에서도 같다
  it.each([
    ['IFC4', 'mm', 0],
    ['IFC2X3', 'ft', 0],
    ['IFC4X3', 'm', 200_000],
  ] as const)('%s·%s: 배치·단위·먼 좌표를 지나 기둥이 두 축의 교점에 선다', async (schema, unit, E) => {
    const axes: [string, Curve][][] = [
      [['A', line([0, 0], [1, 0])], ['B', line([0, 5], [2, 0])]],
      [['1', line([0, 0], [0, 1])], ['2', line([6, 0], [0, -1])]],
      [['P', poly([0, 0], [3, 3], [6, 3])]],
    ];
    const { index, scene, at } = await open(file(schema, unit, [axes], E));
    const grid = index.grids![0]!;
    expect([grid.id, grid.axes.map((a) => a.tag)]).toEqual([1000, ['A', 'B', '1', '2', 'P']]);
    // 격자의 (x, y) = 층의 (x + 2, y)
    const world = (x: number, y: number): number[] => [E - y, 2 * E + x + 2, 1];
    near(at(grid, 0), [world(-1, 0), world(7, 0)]);
    near(at(grid, 1), [world(-1, 5), world(7, 5)]);
    // 방향이 거꾸로인 축은 끝의 차례만 바뀐다
    near(at(grid, 3), [world(6, 6), world(6, -1)]);
    near(at(grid, 4), [world(0, 0), world(3, 3), world(6, 3)]);
    // 기둥(층의 8, 5)의 가운데 = B와 2의 교점
    const b = scene.products.get(30)!.bbox!;
    near([[0, 1].map((k) => (b[k]! + b[k + 3]!) / 2 + index.shift[k]!)], [world(6, 5).slice(0, 2)], 2);
    expect([...index.tree.ids]).toContain(1000);
  });

  it('원은 닫힌 720토막으로, 방사 축은 원과 만나는 지름 ± 1 m로, 만나는 축이 없으면 적힌 길이로 긋는다', async () => {
    const round: [string, Curve][][] = [[['R', circle(50)]], [['T', line([0, 0], [3, 4])]]];
    const apart: [string, Curve][][] = [[['X', line([0, 0], [1, 0], 12)]], [['Y', line([0, 9], [1, 0], 7)]]];
    const { index, at } = await open(file('IFC4', 'm', [round, apart]));
    const world = (x: number, y: number): number[] => [-y, x + 2, 1];
    const ring = at(index.grids![0]!, 0);
    expect(ring).toHaveLength(721);
    near([ring[720]!], [ring[0]!]);
    for (const [x, y] of ring) expect(Math.hypot(x!, y! - 2)).toBeCloseTo(50, 6);
    near(at(index.grids![0]!, 1), [world(-30.6, -40.8), world(30.6, 40.8)], 2);
    near(at(index.grids![1]!, 0), [world(0, 0), world(12, 0)]);
    near(at(index.grids![1]!, 1), [world(0, 9), world(7, 9)]);
  });

  it('이름 없는 축은 선만 내고 읽을 수 없는 축은 뺀다. 그릴 축이 없는 격자와 격자가 없는 파일은 grids 칸이 없다', async () => {
    const broken: Curve = (n) => [`#${n}=IFCLINE(#99998,#99999);`];
    const some = await open(file('IFC4', 'mm', [[[['', line([0, 0], [1, 0])], ['Z', broken]], [['1', line([4, 0], [0, 1])]]]]));
    expect(some.index.grids!.map((x) => x.axes.map((a) => a.tag))).toEqual([['', '1']]);
    expect('grids' in (await open(file('IFC4', 'mm', [[[['Z', broken]], [['Y', broken]]]]))).index).toBe(false);
    expect('grids' in (await open(file('IFC4', 'mm', []))).index).toBe(false);
  });
});
