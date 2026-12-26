/**
 * 구멍 도면(100차 — holejobs.ts · holegauge.ts · holesheet.ts · holedlg.ts · holebook.ts). 집은 표(mm)에서 짓고 형상은 진짜 모델 워커가 읽는다. 답은 그 표에서 손으로 셈한 것이다:
 * 여유 25, 축 A는 x = 0 · B는 6000 · C는 12000, 1은 y = 0 · 2는 5000. 창에서 저장하는 길은 planmore.test.ts
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { DrawFiles, type Draft } from '../../src/app/drawfiles';
import { planDxf } from '../../src/app/dxf';
import { holeSetOf, spareOf, type HoleSet } from '../../src/app/holebook';
import { holesMade } from '../../src/app/holedlg';
import { HOLE_PEN, type HoleBoard } from '../../src/app/holesheet';
import { fileOf, toEnd, type PlanCut } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import { openRevision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Taken } from '../../src/app/sidetags';
import { Visibility } from '../../src/app/visibility';
import { client, file, utf8, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';

type V3 = [number, number, number];
/** from에서 to까지의 둥근 관(반지름 r) */
function pipe(g: number, r: number, from: V3, to: V3, more: Partial<Part> = {}): Part {
  const d = to.map((v, k) => v - from[k]!);
  const long = Math.hypot(...d);
  const x = d.map((v) => v / long) as V3;
  const up: V3 = Math.abs(x[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const k = up.reduce((s, v, i) => s + v * x[i]!, 0);
  const z = up.map((v, i) => v - k * x[i]!);
  return { g, name: `관 ${g}`, cls: 'IFCPIPESEGMENT', at: from, axes: [x, z.map((v) => v / Math.hypot(...z)) as V3], size: [long, 0, 0], round: r, ...more };
}
const wall = (g: number, x: number, y: number, w: number, d: number, more: Partial<Part> = {}): Part => ({ g, name: `벽 ${g}`, at: [x, y, 0], size: [w, d, 2800], ...more });
const AXES: NonNullable<Opts['axes']> = [['A', 0, -2000, 0, 7000], ['B', 6000, -2000, 6000, 7000], ['C', 12000, -2000, 12000, 7000], ['1', -2000, 0, 14000, 0], ['2', -2000, 5000, 14000, 5000]];
/** 칸막이: 500 × 400인 개구부와 문 자리 */
const PARTY = wall(5, 5900, 100, 200, 4800, { cuts: [{ g: 505, at: [-10, 2900, 1950], size: [220, 500, 400] }, { g: 506, at: [-10, 3800, 0], size: [220, 900, 2100] }] });
const FRAME: Part[] = [
  wall(1, -100, -100, 12200, 200), wall(2, -100, 4900, 12200, 200), wall(3, -100, 100, 200, 4800), wall(4, 11900, 100, 200, 4800), PARTY,
  // 바닥판의 윗면은 층 높이보다 50 낮고, 2층의 바닥판은 1층에 적혀 있다
  { g: 6, name: '바닥 1', cls: 'IFCSLAB', at: [-100, -900, -250], size: [12200, 6000, 200] },
  { g: 7, name: '바닥 2', cls: 'IFCSLAB', at: [-100, -100, 2800], size: [12200, 5200, 200] },
  { g: 8, name: '보 1', cls: 'IFCBEAM', at: [100, 2350, 2300], size: [5800, 300, 500] },
];
const RISERS: Part[] = [pipe(20, 55, [1500, 1200, 2300], [1500, 1200, 3500]), pipe(21, 80, [1900, 1200, 2300], [1900, 1200, 3500])];
const MEP: Part[] = [
  ...RISERS, { g: 22, name: '덕트 22', cls: 'IFCDUCTSEGMENT', at: [8800, 2850, 2300], size: [400, 300, 1200] },
  pipe(23, 30, [2500, -500, 2200], [2500, 600, 2200]),
  // 보온이 벽을 지나는 관과, 벽 앞에서 끝나는 관
  pipe(24, 30, [5500, 1500, 2300], [6500, 1500, 2300]), pipe(34, 60, [5500, 1500, 2300], [6500, 1500, 2300], { cls: 'IFCCOVERING', name: '보온', tail: '$,.INSULATION.' }),
  pipe(28, 40, [9000, -500, 1000], [9000, 600, 1000]), pipe(38, 70, [9000, 150, 1000], [9000, 600, 1000], { cls: 'IFCCOVERING', name: '보온', tail: '$,.INSULATION.' }),
  pipe(25, 40, [5600, 2000, 1000], [6400, 2160, 1200]), pipe(26, 50, [2000, 2000, 2550], [2000, 3000, 2550]),
  { g: 27, name: '덕트 27', cls: 'IFCDUCTSEGMENT', at: [5400, 3100, 2000], size: [1200, 450, 300] },
];
const RELS: [string, string][] = [['IFCRELCOVERSBLDGELEMENTS', '@24,(@34)'], ['IFCRELCOVERSBLDGELEMENTS', '@28,(@38)']];
const SYSTEMS = [{ g: 90, name: '급수', has: [20, 21, 23], cls: 'IFCSYSTEM' }];

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const load = async (parts: readonly Part[], opts: Opts = {}): Promise<Opened> => {
  const o = await opened(file(parts, { axes: AXES, ...opts }));
  all.push(o);
  return o;
};
const hostOf = (o: Opened, over?: DrawFiles): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c, ...(over ? { over } : {}) });
const no = (): boolean => false;
const SET: HoleSet = { spare: 0.025, level: 'mid' };
async function boardOf(host: CutHost, set: HoleSet = SET, counted = new Counted(host)): Promise<HoleBoard> {
  const made = await holesMade(await counted.holes(no), host.index.lengthUnit, set, host.over, no);
  if (!made || 'why' in made) throw new Error(made?.why ?? '없음');
  return made.board;
}
/** 구멍마다 한 줄로: 번호 층 부재 크기 | 자리 | 밑 가운데 위 | 상태 */
const said = (b: HoleBoard): string[] => b.made.items.map((x) => [`${x.no} ${x.floor!.name} ${b.whereOf(x)} ${b.sizeOf(x)}`, b.placeOf(x).join(', '), ...(x.slab ? [] : [[x.low, x.mid, x.high].map((v) => b.level(v)).join(' ')]), b.stateOf(x)].join(' | '));
/** 그림의 칸마다 글들 */
const cellsOf = (page: PlanCut): Map<string, string[]> => new Map(page.cells!.map(({ key, box: [x0, y0, x1, y1] }) => [key, [...page.signs!, ...page.tags!].flatMap((e) => e.texts).filter((t) => t.x > x0 && t.x < x1 && t.y > y0 && t.y < y1).map((t) => t.text)]));
const WANT = [
  // Ø60 + 50
  'OP1 1층 벽 1 Ø110 | A에서 오른쪽으로 2500 | +2145 +2200 +2255 | 구멍 없음',
  // B와 C의 꼭 가운데면 파일의 차례
  'OP2 1층 벽 1 Ø130 | B에서 오른쪽으로 3000 | +935 +1000 +1065 | 구멍 없음',
  // 세로로 선 벽은 동쪽에서 본다: 왼쪽이 평면의 아래. 보온까지 Ø120
  'OP3 1층 벽 2 Ø170 | 1에서 위쪽으로 1500 | +2215 +2300 +2385 | 구멍 없음',
  // 80 × √(1 + 0.2² + 0.25²) + 200 × √(0.2² + 0.25²) + 50 = 84 + 64 + 50
  'OP4 1층 벽 2 Ø198 | 1에서 위쪽으로 2080 | +1001 +1100 +1199 | 구멍 없음',
  // 덕트는 y 3100 ~ 3550, 개구부는 3000 ~ 3500
  'OP5 1층 벽 2 500 × 350 | 2에서 아래쪽으로 1675 | +1975 +2150 +2325 | 구멍 모자람 500 × 400: 오른쪽 75',
  'OP6 1층 보 3 Ø150 | A에서 오른쪽으로 2000 | +2475 +2550 +2625 | 구멍 없음',
  'OP7 2층 바닥판 Ø160 | A에서 오른쪽으로 1500, 1에서 위쪽으로 1200 | 구멍 없음',
  'OP8 2층 바닥판 Ø210 | A에서 오른쪽으로 1900, 1에서 위쪽으로 1200 | 구멍 없음',
  'OP9 2층 바닥판 450 × 350 | B에서 오른쪽으로 3000, 2에서 아래쪽으로 2000 | 구멍 없음',
];

describe('한 파일의 집', () => {
  let o: Opened, host: CutHost, counted: Counted, board: HoleBoard;
  beforeAll(async () => {
    o = await load([...FRAME, ...MEP], { rels: RELS, zones: SYSTEMS });
    host = hostOf(o);
    counted = new Counted(host);
    board = await boardOf(host, SET, counted);
  });

  it('구멍마다 크기와 축에서의 거리와 층 바닥에서의 높이가 손셈과 같고, 바닥판의 구멍은 그 윗면의 층에 있다', () => {
    expect(said(board)).toEqual(WANT);
    const [head, ...rows] = board.csv();
    const of = (n: number, ...names: string[]): unknown[] => names.map((name) => rows[n - 1]![head!.indexOf(name)]);
    expect([of(3, '보온 두께 (mm)', '관'), of(7, '계통', '설비 이름', 'X (m)', 'Y (m)', 'Z (m)'), of(6, '위로 남는 춤 (mm)', '아래로 남는 춤 (mm)', '왼쪽 끝에서 (mm)', '오른쪽 끝에서 (mm)'), of(5, '모자람: 왼쪽 (mm)', '모자람: 오른쪽 (mm)')]).toEqual([[30, 'Ø60 + 보온 30'], ['급수', '관 20', 1.5, 1.2, 2.9], [175, 175, 1900, 3900], [null, 75]]);
    expect(rows.map((r) => r.at(-1))).toEqual(['', '보온은 이 부재를 지나지 않음', '', '비스듬히 지남(17.8°): 보는 쪽 면에서는 가운데에서 오른쪽 20 · 위쪽 25, 뒤쪽 면에서는 왼쪽 20 · 아래쪽 25', '', '위로 남는 춤 175, 아래로 남는 춤 175, 보의 왼쪽 끝에서 1900, 오른쪽 끝에서 3900', '', '', '']);
    // 부재와 관의 GlobalId
    expect([of(1, '부재 GlobalId')[0], of(1, '설비 GlobalId')[0]].map((g) => Number(g))).toEqual([1, 23]);
  });

  it('평면과 정면에 번호와 치수가 있고, 구멍은 축에서 그만큼 떨어져 그려진다. 좁은 용지에서는 그 그림만 줄이고 축척을 적는다', () => {
    const [page] = toEnd(board.lay(HOLE_PEN, { w: board.width(HOLE_PEN), h: Infinity }))! as [PlanCut];
    const cells = cellsOf(page);
    const [first, second] = [...cells.keys()].filter((k) => k.startsWith('plan')).map((k) => cells.get(k)!) as [string[], string[]];
    expect([['OP1', 'OP2', 'OP3', 'OP4', 'OP5', 'OP6', '2500', '3000', '1500', '580', '1675', '2000'].filter((t) => !first.includes(t)), ['OP7 Ø160', 'OP8 Ø210', 'OP9 450 × 350', '1500', '400', '1900', '1200', '3000', '2000'].filter((t) => !second.includes(t))]).toEqual([[], []]);
    // 정면 2: 보이는 벽의 귀(100)에서, 두 축에서, 바닥에서. 정면 1의 바닥판은 50 낮다
    expect([['1400', '580', '1245', '1575', '4800', '1500', '1675', '5000', '2300', '1100', '2150', '1층 ±0', '1', '2', 'OP4 Ø198'].filter((t) => !cells.get('2')!.includes(t)), cells.get('1')!.includes('바닥판의 윗면 -50'), ['175', '150', '500'].filter((t) => !cells.get('3')!.includes(t))]).toEqual([[], true, []]);
    // 정면 1의 구멍과 축 A: 도면의 단위(mm)로 2500
    const own = page.cells!.find((c) => c.key === '1')!.box;
    const middle = (p: readonly number[]): number => ((xs) => (Math.min(...xs) + Math.max(...xs)) / 2)(p.filter((_, i) => !(i % 2)));
    const holes = page.signs!.filter((e) => e.bold).flatMap((e) => e.lines).filter((l) => l.points[1]! > own[1] && l.points[1]! < own[3] && l.points[0]! < own[2]).map((l) => middle(l.points));
    const axis = page.overhead!.filter((e) => e.layer === 'IfcGrid').flatMap((e) => e.lines).filter((l) => l.points[0] === l.points[2] && l.points[0]! < own[2] && l.points[1]! > own[1] && l.points[1]! < own[3]).map((l) => l.points[0]!);
    expect([holes.map((x) => Math.round(x - axis[0]!)), axis.map((x) => Math.round(x - axis[0]!))]).toEqual([[2500, 9000], [0, 6000, 12000]]);
    expect(planDxf(page, 1e-3)).toContain('OP9 450 ');
    const small = toEnd(board.lay(HOLE_PEN, { w: 13, h: 9 }))!;
    const titles = small.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text))).filter((t) => t.includes('축척'));
    expect([small.length > 1, titles.length > 0, titles.every((t) => /축척 1:(100|200|250|500)$/.test(t))]).toEqual([true, true, true]);
  });

  it('여유와 묶는 거리와 높이와 한계를 바꾸면 다시 찾지 않고 새로 셈한다', async () => {
    const near = await boardOf(host, { spare: 0.025, join: 0.3, level: 'low', rest: 0.18, end: 2 }, counted);
    // 두 관의 구멍 사이의 살은 400 - 80 - 105 = 215: x 1420 ~ 2005, y 1095 ~ 1305
    expect([said(near).slice(6), near.counts.past]).toEqual([['OP7 2층 바닥판 585 × 210 | A에서 오른쪽으로 1712.5, 1에서 위쪽으로 1200 | 구멍 없음', WANT[8]!.replace('OP9', 'OP8')], 1]);
    expect(near.notesOf(near.made.items[5]!).slice(1)).toEqual(['남는 춤이 넣은 한계 180보다 작음', '보의 끝에서의 거리가 넣은 한계 2000보다 작음']);
    const [page] = toEnd(near.lay(HOLE_PEN, { w: near.width(HOLE_PEN), h: Infinity }))!;
    expect(cellsOf(page!).get('1')!.filter((t) => t === '2145' || t === '2200')).toEqual(['2145']);
    // 여유가 없으면 관과 보온의 바깥 그대로다
    expect(said(await boardOf(host, { spare: 0, level: 'mid' }, counted)).slice(2, 5).map((t) => t.split(' | ')[0])).toEqual(['OP3 1층 벽 2 Ø120', 'OP4 1층 벽 2 Ø148', 'OP5 1층 벽 2 450 × 300']);
    expect([holeSetOf({ spare: -1, join: 0, level: '옆', rest: 'x', end: 0.5 }), holeSetOf(null)]).toEqual([{ spare: 0, join: 0, level: 'mid', end: 0.5 }, { spare: 0, level: 'mid' }]);
    const form = { name: '가', plans: 'all', sides: [], cuts: [], tables: ['holes'], ticks: [] };
    expect([formOf({ ...form, holes: { spare: 0.03, level: 'low' } })!.holes, formOf(form)!.holes]).toEqual([{ spare: 0.03, level: 'low' }, undefined]);
  });

  it('앞 판과는 같은 부재를 같은 관이 지나는 구멍끼리 견준다. 번호가 밀린 것은 달라진 것이 아니다', async () => {
    // 앞 판: 첫 관이 300 왼쪽이고 80 낮다. 비스듬한 관이 없고, 지금은 없는 관이 있다
    const old = [...FRAME, ...MEP.filter((p) => p.g !== 25).map((p) => (p.g === 23 ? { ...p, at: [2200, -500, 2120] as V3 } : p)), pipe(29, 20, [500, 1000, 2300], [500, 1000, 3500])];
    const rev = (await openRevision({ ...host, client: o.c }, { name: '앞.ifc', bytes: async () => utf8(file(old, { axes: AXES, rels: RELS, zones: SYSTEMS, from: 5000 })), client }, false, () => undefined, no))!;
    counted.holeSet = SET;
    const { changes } = (await compareTable('holes', host, counted, rev, o.index.lengthUnit, no))!;
    rev.dispose();
    expect(changes).toEqual([
      { key: '1', what: '벽 1 · 1층 · 벽 1 · 두께 200', how: 'OP1 자리 A에서 오른쪽으로 2200 → A에서 오른쪽으로 2500, 층 바닥에서 가운데 +2120 → +2200' },
      { key: '2', what: '벽 2 · 1층 · 벽 5 · 두께 200', how: 'OP4 더해진 것: Ø198' },
      { what: '빠진 구멍 2층 · 바닥판', how: 'Ø90 · A에서 오른쪽으로 500 · 1에서 위쪽으로 1000' },
    ]);
  });
});

it('설비 파일을 겹쳐도 같고, 두 파일에 다 있는 벽의 구멍은 한 번만 센다. 축이 없으면 벽의 귀와 벽면과 바닥판의 끝에서 잰다', async () => {
  const [first, second] = [await load(FRAME), await load([...MEP, PARTY], { rels: RELS, zones: SYSTEMS, axes: undefined, from: 3 } as Opts)];
  const t = [0, 1, 2].map((k) => second.index.shift[k]! - first.index.shift[k]!);
  const meshes = second.b.meshes.map((m) => ({ ...m, id: `o1/${m.id}`, origin: [0, 1, 2].map((k) => (m.origin?.[k] ?? 0) + t[k]!) }));
  const parts = new Map([...second.b.products].map(([id, p]) => [id, { meshes: p.meshes.map((m) => `o1/${m}`), box: Array.from(p.bbox, (v, k) => v + t[k % 3]!) }]));
  const draft = { name: '설비.ifc', tree: second.tree, client: second.c, index: second.index, raw: { meshes, boxes: parts }, at: { c: 1, s: 0, at: t }, rise: 0, meshes, parts, rooms: false, grids: false, gone: no } as unknown as Draft;
  const over = new DrawFiles(first.index, { files: [draft], far: [], storey: null, xray: false });
  const both = await boardOf(hostOf(first, over));
  expect([said(both), both.found.twins, both.made.items.map((x) => fileOf(x.member)).every((f) => f === 0), both.csv()[7]![head(both, '계통')]]).toEqual([WANT, 3, true, '급수']);
  // 축이 없는 파일. 2층에는 벽이 없다
  const bare = said(await boardOf(hostOf(await load([...FRAME, ...MEP], { rels: RELS, axes: undefined } as unknown as Opts)))).map((s) => s.split(' | ')[1]);
  expect(bare).toEqual(['벽의 귀에서 오른쪽으로 2600', '벽의 귀에서 왼쪽으로 3100', '벽의 귀에서 위쪽으로 1400', '벽의 귀에서 위쪽으로 1980', '벽의 귀에서 아래쪽으로 1575', '벽의 귀에서 오른쪽으로 1900', '바닥판의 끝에서 오른쪽으로 1600, 바닥판의 끝에서 위쪽으로 1300', '바닥판의 끝에서 오른쪽으로 2000, 바닥판의 끝에서 위쪽으로 1300', '바닥판의 끝에서 왼쪽으로 3100, 바닥판의 끝에서 아래쪽으로 2100']);
});
const head = (b: HoleBoard, name: string): number => b.csv()[0]!.indexOf(name);

it('갈래와 크기마다 다른 여유를 더하고, 구멍 요청과는 여유까지 더한 크기로 견준다. 지나는 관이 없는 요청을 말한다(101차)', async () => {
  const ask = (g: number, at: V3, size: V3): Part => ({ g, name: `요청 ${g}`, cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at, size });
  // 관 23(Ø60)은 x 2500 · 높이 2200: 요청은 x 2440 ~ 2550, 높이 2150 ~ 2250. 덕트 27은 y 3100 ~ 3550 · 높이 2000 ~ 2300: 요청은 위로 50 모자란다
  const host = hostOf(await load([...FRAME, ...MEP, ask(40, [2440, -120, 2150], [110, 240, 100]), ask(41, [5880, 3000, 1950], [240, 700, 300]), ask(42, [9000, 2000, 1000], [200, 200, 200])], { rels: RELS }));
  const set: HoleSet = { spare: 0.01, by: [{ kind: 'pipe', to: 0.06, spare: 0.03 }, { kind: 'duct', spare: 0.05 }, { to: 0.11, spare: 0.02 }], level: 'mid', join: 0.3 };
  const counted = new Counted(host);
  const board = await boardOf(host, set, counted);
  // 보온 30을 뺀 관 24의 Ø60은 배관의 줄, Ø110은 모든 관의 줄, 그 밖은 10. 여유 20과 10인 입상관을 묶으면 20이다
  expect(board.made.items.map((x) => `${x.no} ${Math.round(x.spare * 1e3)} ${board.sizeOf(x)} ${board.askText(x)}`)).toEqual([
    'OP1 30 Ø120 요청에 담김 110 × 100, 여유까지는 모자람: 오른쪽 10 · 아래쪽 10 · 위쪽 10',
    'OP2 20 Ø120 요청 없음',
    'OP3 30 Ø180 요청 없음',
    'OP4 20 Ø188 요청 없음',
    'OP5 50 550 × 400 요청을 벗어남 700 × 300: 위쪽 100',
    'OP6 20 Ø140 요청 없음',
    'OP7 20 575 × 200 요청 없음',
    'OP8 50 500 × 400 요청 없음',
  ]);
  expect([board.counts.idle, board.counts.tight, board.counts.plain]).toEqual([1, 2, 0]);
  const [head, first] = board.csv();
  expect(['여유 (mm)', '요청 이름', '요청의 폭 (mm)', '요청 밖으로: 왼쪽 (mm)', '요청 밖으로: 오른쪽 (mm)'].map((n) => first![head!.indexOf(n)])).toEqual([30, '요청 40', 110, null, 10]);
  const words = toEnd(board.lay(HOLE_PEN, { w: board.width(HOLE_PEN), h: Infinity }))![0]!.signs!.flatMap((e) => e.texts.map((t) => t.text)).join(' ');
  expect(['여유: 배관 크기 60까지 30 · 덕트 50 · 모든 관 크기 110까지 20 · 그 밖 10', '지나는 관이 없어 넣지 않은 구멍 요청 1개: 요청 42 (1층)', '그 가운데 큰 여유를'].filter((t) => !words.includes(t))).toEqual([]);
  expect([spareOf(set, 'cable', 0.3), spareOf(set, undefined, 0.1), holeSetOf({ by: [{ kind: '?', spare: 0.1 }, { to: -1, spare: 0.1 }, { spare: 0.02 }, { kind: 'duct' }] })]).toEqual([0.01, 0.02, { spare: 0, by: [{ spare: 0.02 }], level: 'mid' }]);
});

it('모인 구멍의 이름표는 다른 이름표와 벽의 끝선을 덮지 않고, 지시선은 글과 다른 구멍을 지나지 않는다(101차)', async () => {
  const spots: [number, number][] = [[10350, 300], [10770, 1000], [11190, 1700], [10600, 420], [11610, 1700], [11700, 1500], [11640, 1320], [10900, 860]];
  const host = hostOf(await load([wall(1, -100, -100, 12200, 200), ...spots.map(([x, z], i) => pipe(20 + i, 30, [x, -500, z], [x, 600, z]))]));
  const board = await boardOf(host);
  // 1:100이면 이름표가 구멍 사이보다 넓다
  const page = toEnd(board.lay({ ...HOLE_PEN, size: HOLE_PEN.size * 2 }, { w: 40, h: 27 }))!.find((p) => p.cells!.some((c) => c.key === '1'))!;
  const own = page.cells!.find((c) => c.key === '1')!.box;
  const inside = (x: number, y: number): boolean => x > own[0]! && x < own[2]! && y > own[1]! && y < own[3]!;
  const names = page.signs!.flatMap((e) => e.texts).filter((t) => /^OP\d+ Ø/.test(t.text) && inside(t.x, t.y));
  const boxes = names.map((t) => [t.x - t.width / 2, t.y - t.height / 2, t.x + t.width / 2, t.y + t.height / 2]);
  /** 선분이 네모를 지나는지: 백 토막의 점으로 */
  const hits = (p: readonly number[], b: readonly number[]): boolean => Array.from({ length: 101 }, (_, k) => [p[0]! + ((p[2]! - p[0]!) * k) / 100, p[1]! + ((p[3]! - p[1]!) * k) / 100]).some(([x, y]) => x! > b[0]! && x! < b[2]! && y! > b[1]! && y! < b[3]!);
  const leads = page.signs!.filter((e) => !e.bold).flatMap((e) => e.lines).filter((l) => l.points.length === 4 && inside(l.points[0]!, l.points[1]!)).map((l) => l.points);
  const [edge] = page.elements.flatMap((e) => e.lines).filter((l) => l.closed && inside(l.points[0]!, l.points[1]!));
  const right = Math.max(...edge!.points.filter((_, i) => !(i % 2)));
  const rings = page.signs!.filter((e) => e.bold).flatMap((e) => e.lines).filter((l) => l.closed && inside(l.points[0]!, l.points[1]!)).map(({ points: p }) => [0, 1].map((k) => Math.min(...p.filter((_, i) => i % 2 === k))).concat([0, 1].map((k) => Math.max(...p.filter((_, i) => i % 2 === k)))));
  // 구멍의 가운데에 긋는 십자는 지시선이 아니다
  const cross = (l: readonly number[]): boolean => rings.some((c) => Math.hypot(l[0]! + l[2]! - c[0]! - c[2]!, l[1]! + l[3]! - c[1]! - c[3]!) < 1);
  const through = leads.filter((l) => !cross(l) && rings.some((c) => hits(l, c)));
  const bad = boxes.flatMap((b, i) => [...boxes.flatMap((c, j) => (j > i && b[0]! < c[2]! && b[2]! > c[0]! && b[1]! < c[3]! && b[3]! > c[1]! ? [`${names[i]!.text} ~ ${names[j]!.text}`] : [])), ...(leads.some((l) => hits(l, b)) ? [`${names[i]!.text} 지시선`] : []), ...(b[0]! < right && b[2]! > right ? [`${names[i]!.text} 끝선`] : [])]);
  expect([names.length, rings.length, through, bad]).toEqual([8, 8, [], []]);
});

it('벽을 따라 구멍 열다섯이 겹쳐 보이는 평면에서도 이름표는 치수선과 글을 덮지 않고, 지시선이 없으면 제 구멍에 가장 가깝다(108차)', async () => {
  const across = [636, 736, 976, 1096, 1146, 1406, 1476, 1526, 1566, 1606, 1726, 1756, 2196, 2406, 2636];
  const host = hostOf(await load([wall(1, -100, -100, 12200, 200), ...across.map((x, i) => pipe(20 + i, 30, [x, -500, 400 + (i % 6) * 350], [x, 600, 400 + (i % 6) * 350]))]));
  const page = toEnd((await boardOf(host)).lay({ ...HOLE_PEN, size: HOLE_PEN.size * 2 }, { w: 40, h: 27 }))!.find((p) => p.cells!.some((c) => c.key.startsWith('plan')))!;
  const own = page.cells!.find((c) => c.key.startsWith('plan'))!.box;
  const inside = (x: number, y: number): boolean => x > own[0]! && x < own[2]! && y > own[1]! && y < own[3]!;
  const names = page.signs!.flatMap((e) => e.texts).filter((t) => /^OP\d+$/.test(t.text) && inside(t.x, t.y));
  const four = (l: { points: readonly number[] }): number[][] => Array.from({ length: l.points.length / 2 - 1 }, (_, i) => l.points.slice(i * 2, i * 2 + 4) as number[]);
  const [dims, leads] = [page.tags!.flatMap((e) => e.lines).flatMap(four).filter((l) => inside(l[0]!, l[1]!)), page.signs!.filter((e) => !e.bold).flatMap((e) => e.lines).filter((l) => l.points.length === 4 && inside(l.points[0]!, l.points[1]!)).map((l) => [...l.points])];
  const rings = page.signs!.filter((e) => e.bold).flatMap((e) => e.lines).filter((l) => l.closed && inside(l.points[0]!, l.points[1]!)).map(({ points: p }) => [0, 1].map((k) => Math.min(...p.filter((_, i) => i % 2 === k))).concat([0, 1].map((k) => Math.max(...p.filter((_, i) => i % 2 === k)))));
  const hits = (p: readonly number[], b: readonly number[]): boolean => Array.from({ length: 101 }, (_, k) => [p[0]! + ((p[2]! - p[0]!) * k) / 100, p[1]! + ((p[3]! - p[1]!) * k) / 100]).some(([x, y]) => x! > b[0]! && x! < b[2]! && y! > b[1]! && y! < b[3]!);
  const taken = new Map<number, string>();
  const bad = names.flatMap((t) => {
    const b = [t.x - t.width / 2, t.y - t.height / 2, t.x + t.width / 2, t.y + t.height / 2].map((v, i) => v + (i < 2 ? 1 : -1) * 0.02 * t.height);
    const lead = leads.find((l) => l[2]! > b[0]! - 0.5 * t.height && l[2]! < b[2]! + 0.5 * t.height && l[3]! > b[1]! - 0.6 * t.height && l[3]! < b[3]! + 0.6 * t.height && rings.some((c) => l[0]! >= c[0]! - 1 && l[0]! <= c[2]! + 1 && l[1]! >= c[1]! - 1 && l[1]! <= c[3]! + 1));
    // 지시선이 없는 이름표마다 가장 가까운 구멍은 하나씩이다
    const far = rings.map((c, k) => [Math.hypot(Math.max(0, c[0]! - b[2]!, b[0]! - c[2]!), Math.max(0, c[1]! - b[3]!, b[1]! - c[3]!)), Math.abs((c[0]! + c[2]!) / 2 - t.x), k] as const);
    const low = Math.min(...far.map((f) => f[0]));
    const k = far.filter((f) => f[0] < low + 0.1 * t.height).sort((p, q) => p[1] - q[1])[0]![2];
    const twice = !lead && taken.has(k);
    if (!lead) taken.set(k, t.text);
    return [...(dims.some((l) => hits(l, b)) ? [`${t.text} 치수선`] : []), ...(leads.some((l) => hits(l, b)) ? [`${t.text} 지시선`] : []), ...(twice ? [`${t.text} 헷갈림`] : [])];
  });
  expect([names.length, rings.length, bad]).toEqual([15, 15, []]);
});

it('용지에 들지 않는 것이 치수만으로도 분명한 그림에는 이름표를 놓아 보지 않는다. 용지가 넓어지면 다시 놓는다(109차)', async () => {
  const deck: Part = { g: 6, name: '바닥', cls: 'IFCSLAB', at: [-100, -100, -200], size: [24200, 5200, 200] };
  const board = await boardOf(hostOf(await load([deck, ...Array.from({ length: 12 }, (_, i) => pipe(20 + i, 40, [900 + i * 1900, 2000, -500], [900 + i * 1900, 2000, 400]))])));
  const said = vi.spyOn(Taken.prototype, 'said');
  const asked = (w: number, h: number): [asks: number, scale: string] => {
    said.mockClear();
    const page = toEnd(board.lay(HOLE_PEN, { w, h }))!.find((p) => p.cells!.some((c) => c.key.startsWith('plan')))!;
    return [said.mock.calls.length, /1:\d+/.exec(page.signs!.flatMap((e) => e.texts).find((t) => t.text.includes('구멍 평면'))!.text)?.[0] ?? '1:1'];
  };
  try {
    // 폭 24 m의 평면을 14 m에: 온 크기와 반은 이름표 없이 거른다. 넓은 데서는 온 크기로 새로 놓는다
    const [[small, f], [wide, one], [again]] = [asked(14, 30), asked(60, 60), asked(60, 60)] as const;
    expect([f, one, small < wide * 2, again]).toEqual(['1:100', '1:1', true, 0]);
  } finally {
    said.mockRestore();
  }
});

it('구멍 요청이 보의 위로 벗어나도 요청의 크기와 모자란 만큼을 적는다(109차)', async () => {
  // 보는 2300 ~ 2800이고 요청은 2470 ~ 2870이다. 관 Ø100에 여유 25면 2475 ~ 2625, 왼쪽으로 15 모자란다(1940 ~ 2240)
  const ask: Part = { g: 60, name: '요청', cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at: [1940, 2300, 2470], size: [300, 400, 400] };
  const board = await boardOf(hostOf(await load([FRAME.at(-1)!, pipe(26, 50, [2000, 2000, 2550], [2000, 3000, 2550]), ask])));
  const [head, row] = board.csv();
  const of = (name: string): unknown => row![head!.indexOf(name)];
  expect([of('구멍 요청'), of('요청의 폭 (mm)'), of('요청의 높이 (mm)'), of('요청 밖으로: 왼쪽 (mm)'), of('요청 밖으로: 위쪽 (mm)')]).toEqual(['요청에 담김', 300, 400, 15, null]);
});
