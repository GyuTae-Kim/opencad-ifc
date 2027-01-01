/**
 * 콘크리트를 치는 구획(130차 — pourbook.ts · pourplan.ts · pourgauge.ts · pourjobs.ts · poursheet.ts): 손으로 답을 아는 작은 층에서 구획마다의 부피와 이음의 길이 · 넓이와 막음판과 차의 수가 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 pourdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { capOf, dayRows, dayText, groupRows, groupText, lineRows, lineText, type PourSet, pourSetOf, pourUnit, trucksOf, turnRows, turnText } from '../../src/app/pourbook';
import { floorRows, pourIssues, poursMade, pourTell } from '../../src/app/pourdlg';
import { gaugeJoints, gaugePours, type PourBody, prismOf } from '../../src/app/pourgauge';
import { lineOf } from '../../src/app/pourjobs';
import { planPours } from '../../src/app/pourplan';
import type { PourBoard } from '../../src/app/poursheet';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { billIfc, type BillHouse, type BillItem } from './billhouse';
import { opened, type Opened } from './modelcheck';

const no = (): boolean => false;
/** 소수 넷째 자리까지 */
const r4 = (v: number | undefined): number | undefined => (v === undefined ? v : Number(v.toFixed(4)));
const ring = (x0: number, y0: number, x1: number, y1: number): number[] => [x0, y0, x1, y0, x1, y1, x0, y1];
const hole = (x0: number, y0: number, x1: number, y1: number): number[] => [x0, y0, x0, y1, x1, y1, x1, y0];

describe('평면을 나눈다', () => {
  const floor = [...segsOf(ring(0, 0, 10, 8)), ...segsOf(hole(4, 3, 6, 5))];
  const split = (...lines: [number, number][][]): unknown => ((p) => [p.cells.map((c) => Number(c.area.toFixed(4))).sort((a, b) => a - b), Number(p.bits.reduce((s, b) => s + Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]), 0).toFixed(4)), p.loose.length > 0, p.out])(toEnd(planPours(floor, lines)));
  it('개구부를 지나는 선, 엇갈린 두 선, 섬, 개구부까지만 그은 선, 모자란 선, 변을 따라가는 선, 밖의 선', () => {
    expect(split([[5, -1], [5, 9]])).toEqual([[38, 38], 6, false, []]);
    expect(split([[5, -1], [5, 9]], [[-1, 4], [11, 4]])).toEqual([[19, 19, 19, 19], 14, false, []]);
    expect(split([[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]])).toEqual([[4, 72], 8, false, []]);
    // 개구부에서 끝나면 그 둘레로 이어져 있다. 두 쪽에서 오면 나뉜다
    expect(split([[5, -1], [5, 3.5]])).toEqual([[76], 0, true, []]);
    expect(split([[5, -1], [5, 3.5]], [[5, 4.5], [5, 9]])).toEqual([[38, 38], 6, false, []]);
    // 30 mm 모자란 것은 이어 보고, 0.5 m 모자란 것은 가르지 못한 것이다
    expect(split([[2, 0.03], [2, 7.97]])).toEqual([[16, 60], 8, false, []]);
    expect(split([[2, 0], [2, 7.5]])).toEqual([[76], 0, true, []]);
    expect(split([[0, -1], [0, 9]], [[20, 0], [20, 5]])).toEqual([[76], 0, false, [0, 1]]);
    // 꺾인 선
    expect(split([[2, -1], [2, 4], [3, 4], [3, 9]])).toEqual([[20, 56], 9, false, []]);
  });
  it('ㄷ자 건물의 안마당에서 끝난 선은 그 동만 나눈다', () => {
    const yard = segsOf([0, 0, 10, 0, 10, 8, 7, 8, 7, 3, 3, 3, 3, 8, 0, 8]);
    const p = toEnd(planPours(yard, [[[-1, 5], [5, 5]]]));
    expect([p.cells.map((c) => Number(c.area.toFixed(4))).sort((a, b) => a - b), p.loose]).toEqual([[9, 51], []]);
  });
  it('떨어져 선 것은 선의 어느 쪽인지로 나뉜다: 기둥 넷, 한 선이 지난 두 날개, 모두 한쪽에 있으면 나누지 않은 선', () => {
    const posts = [[0, 0], [9, 0], [0, 7], [9, 7]].flatMap(([x, y]) => segsOf(ring(x!, y!, x! + 1, y! + 1)));
    const cells = (outline: number[], ...lines: [number, number][][]): unknown => ((p) => [p.cells.map((c) => [c.parts.length, r4(c.area)]).sort(([a], [b]) => a! - b!), p.bits.length > 0, p.out])(toEnd(planPours(outline, lines)));
    expect([cells(posts), cells(posts, [[5, 2], [5, 6]]), cells(posts, [[-3, 2], [-3, 6]])]).toEqual([[[[4, 4]], false, []], [[[2, 2], [2, 2]], false, []], [[[4, 4]], false, [0]]]);
    const yard = segsOf([0, 0, 10, 0, 10, 8, 7, 8, 7, 3, 3, 3, 3, 8, 0, 8]);
    expect(cells(yard, [[-1, 5], [11, 5]])).toEqual([[[1, 42], [2, 18]], true, []]);
  });
});

describe('부피와 이음(손셈)', () => {
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, holes: number[][] = []): PourBody => ({ solids: [prismOf([ring(x0, y0, x1, y1), ...holes], z0, z1)], own: true });
  const ask = (bodies: PourBody[], outline: number[], line: [number, number][]): (number | number[])[] => {
    const plan = toEnd(planPours(outline, [line]));
    const shares = toEnd(gaugePours(bodies, plan.cells));
    const joints = toEnd(gaugeJoints(bodies, plan.bits));
    return [plan.cells.map((_, k) => Number(shares.parts.reduce((s, p, i) => (bodies[i]!.own ? s + p[k]! : s), 0).toFixed(4))).sort((a, b) => a - b), ...(['area', 'long'] as const).map((k) => Number(joints.reduce((s, j) => s + j[k], 0).toFixed(3)))];
  };
  it('보와 겹친 데를 한 번만 세고, 개구부의 폭을 빼고, 보를 지나는 데는 보의 춤까지, 보의 옆면을 따라가면 바닥판의 두께만', () => {
    const floor = [...segsOf(ring(0, 0, 10, 8)), ...segsOf(hole(4, 3, 6, 5))];
    const bodies = [box(0, 0, -0.2, 10, 8, 0, [hole(4, 3, 6, 5)]), box(0, 0, -0.6, 10, 0.4, 0)];
    expect(ask(bodies, floor, [[5, -1], [5, 9]])).toEqual([[8.4, 8.4], 1.36, 6]);
    expect(ask(bodies, floor, [[-1, 0.4], [11, 0.4]])).toEqual([[2.4, 14.4], 2, 10]);
    // 강재가 지나는 자리에는 콘크리트가 없다
    expect(ask([{ ...box(4, 1, -0.2, 6, 1.5, 0), own: false }, ...bodies], floor, [[5, -1], [5, 9]])).toEqual([[8.3, 8.3], 1.26, 5.5]);
  });
  it('단이 진 데에서는 맞닿은 높이만 이음이다', () => {
    expect(ask([box(0, 0, 0, 5, 8, 0.2), box(5, 0, -0.1, 10, 8, 0.1)], segsOf(ring(0, 0, 10, 8)), [[5, -1], [5, 9]])).toEqual([[8, 8], 0.8, 8]);
  });
});

const HOUSE: BillHouse = {
  storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }],
  items: [
    { cls: 'SLAB', pt: 'FLOOR', storey: 1, boxes: [[0, 0, -200, 12_000, 8000, 200]], holes: [{ box: [5000, 3000, -200, 2000, 2000, 200] }], material: '콘크리트' },
    { cls: 'BEAM', storey: 1, boxes: [[0, 0, -600, 12_000, 400, 600]], material: '콘크리트' },
    ...[[0, 0], [11_600, 0], [0, 7600], [11_600, 7600]].map(([x, y]): BillItem => ({ cls: 'COLUMN', storey: 0, boxes: [[x!, y!, 0, 400, 400, 3000]], material: '콘크리트' })),
    { cls: 'FOOTING', storey: 0, boxes: [[-500, -500, -400, 13_000, 9000, 400]], material: '콘크리트' },
    { cls: 'WALL', storey: 0, boxes: [[2000, 4000, 0, 5000, 200, 2800]], axis: 1, material: '벽돌' },
  ],
};
const SET: PourSet = { groups: [{ name: '2층 바닥', floor: '2층', what: '바닥판, 보' }, { name: '1층 기둥', floor: '1층', what: '기둥' }], lines: [{ group: '2층 바닥', points: [[6, -1], [6, 9]] }], most: 10, truck: 6, waste: 0.05 };

describe('파일에서', () => {
  let o: Opened;
  let host: CutHost;
  let counted: Counted;
  const solve = async (set: PourSet): Promise<PourBoard> => {
    counted.pourSet = set;
    const made = poursMade(await counted.pours(no), o.index);
    if ('why' in made) throw new Error(made.why);
    return made.board;
  };
  beforeAll(async () => {
    o = await opened(billIfc(HOUSE));
    host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    counted = new Counted(host);
    counted.moldSet = {};
  });
  afterAll(() => o.c.dispose());

  it('구획마다의 부피 · 부르는 양 · 차의 수 · 넘은 양과 이음과 막음판, 묶음에 들지 않은 것', async () => {
    const board = await solve(SET);
    const { pours, seams, free, site } = board.found;
    // 바닥판 (96 − 4) × 0.2와 보의 밑 12 × 0.4 × 0.4의 절반씩. 기둥은 보와 바닥판의 밑까지: 0.16 × (2.4 × 2 + 2.8 × 2)
    expect(pours.map((p) => [p.name, p.turn, r4(p.volume), p.trucks, r4(p.over), r4(p.stops)])).toEqual([['2층 바닥-1', 1, 10.16, 2, 0.668, 1.36], ['2층 바닥-2', 2, 10.16, 2, 0.668, 0], ['1층 기둥', 1, 1.664, 1, undefined, 0]]);
    expect(seams.map((s) => [s.no, s.between, r4(s.area), r4(s.long), r4(s.deep), r4(s.post!.far), s.crossed.length, s.beam])).toEqual([['J1', [0, 1], 1.36, 6, 0.6, 5.6, 1, undefined]]);
    // 기초는 어느 묶음에도 없고 벽돌 벽은 콘크리트가 아니다. 모두 더하면 물량 내역서의 콘크리트다
    expect([free.map((p) => [p.kind, r4(p.volume)]), Math.round((pours.reduce((s, p) => s + p.volume, 0) + 46.8) * 1e4)]).toEqual([[['footing', 46.8]], Math.round(site.whole * 1e4)]);
    expect(pourTell(board)).toEqual(['한 번에 칠 수 있는 양을 넘는 구획이 2개 있습니다.', '어느 묶음에도 들지 않은 콘크리트가 1개, 46.8 m³ 있습니다.', '이음은 1곳이고 막음판은 1.36 m²입니다.']);
  });
  it('차례를 바꾸면 막음판이 먼저 치는 쪽으로 가고, 날짜마다 더하고, 가르지 못한 선과 없는 축과 맞지 않는 줄을 말한다', async () => {
    const board = await solve({ ...SET, lines: [...SET.lines!, { group: '2층 바닥', points: [[3, -1], [3, 4]] }, { group: '2층 바닥', axis: 'Q' }], turns: [{ group: '2층 바닥', order: [2, 1] }], days: [{ pour: '2층 바닥-1', day: '2027-01-09' }, { pour: '2층 바닥-2', day: '2027-01-08' }, { pour: '1층 기둥', day: '2027-01-08' }, { pour: '3층 바닥', day: '2027-01-10' }] });
    expect(board.pours.map((p) => [p.name, p.stops > 0])).toEqual([['2층 바닥-2', true], ['2층 바닥-1', false], ['1층 기둥', false]]);
    expect(board.days().map((d) => [d.day, d.pours.map((p) => p.name), d.trucks])).toEqual([['2027-01-08', ['2층 바닥-2', '1층 기둥'], 3], ['2027-01-09', ['2층 바닥-1'], 2]]);
    expect([board.found.slips.map((s) => [s.why, r4(s.long)]), board.found.lostAxes, board.found.idle]).toEqual([[['loose', 4]], ['Q'], ['3층 바닥']]);
    const issues = pourIssues(board, new Map([[board.owner(board.pours[0]!), 'GUID']]));
    expect(issues.map((i) => [i.title, i.guid])).toEqual([['콘크리트 구획 · 한 번에 칠 양을 넘음 · 2층 바닥-2', 'GUID'], ['콘크리트 구획 · 한 번에 칠 양을 넘음 · 2층 바닥-1', 'GUID'], ['콘크리트 구획 · 다 가르지 못한 선 · 2층 바닥', '']]);
  });
  it('표와 평면과 CSV와 모형의 선을 만들고, 거푸집은 나누기 전의 것이라고 말한다', async () => {
    const board = await solve({ ...SET, days: [{ pour: '2층 바닥-1', day: '2027-01-08' }] });
    const tables = board.tables();
    expect([tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), board.csv().every((r, _, l) => r.length === l[0]!.length), tables.map((t) => t.mark)]).toEqual([true, true, ['구획마다', '이음마다', '날짜마다', '여러 구획에 걸친 부재', '어느 묶음에도 들지 않은 콘크리트', '나눈 조건']]);
    expect([tables[0]!.rows[0]!.slice(0, 10), tables[3]!.rows[0]!.slice(3)]).toEqual([['2층 바닥-1', '1', '2027-01-08', '2', '46', '10.16', '10.67', '2', '0.67', '1.36'], ['18.4', '2층 바닥-1 9.2 · 2층 바닥-2 9.2']]);
    expect(board.notes()).toEqual(expect.arrayContaining(['거푸집의 넓이는 나누지 않았습니다. 거푸집 넓이표의 것은 구획을 나누기 전의 것이고, 막음판은 거기 들어 있지 않습니다.']));
    const page = toEnd(board.lay(LOSS_PEN, { w: 200, h: 160 }))!;
    const texts = page.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect([texts.includes('2층 바닥-1'), texts.includes('J1'), new Set(page.flatMap((p) => (p.fills ?? []).map((f) => JSON.stringify([f.look!.tone, f.look!.strokes.length > 0]))).slice(0, 2)).size]).toEqual([true, true, 2]);
    const [first] = board.pours;
    expect([board.faces(first!, [1, 0, 0, 1], [0, 0, 0, 1]).length, board.wires([first!])!.positions.length % 6, board.ids(first!).length]).toEqual([2, 0, 2]);
  });
  it('앞 판과 구획마다 견준다', async () => {
    const past = await opened(billIfc({ ...HOUSE, items: HOUSE.items.map((i) => (i.cls === 'BEAM' ? { ...i, boxes: [[0, 0, -500, 12_000, 400, 500]] } : i)) }));
    const old: CutHost = { index: past.index, tree: past.tree, builder: past.b, vis: new Visibility(past.tree), client: past.c };
    await solve(SET);
    const got = (await compareTable('pours', host, counted, { counted: new Counted(old), host: old, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, o.index.lengthUnit, no))!;
    past.c.dispose();
    expect(JSON.stringify(got)).toContain('9.92 m³');
  });
  it('층마다 채우는 줄과, 콘크리트로 볼 재료를 바꾼 것', async () => {
    await solve(SET);
    expect(floorRows((await counted.pourable(no))!).map((r) => [r.name, r.floor, r.what])).toEqual([['기초', '*', '기초'], ['1층 벽과 기둥', '1층', '벽, 기둥, 계단'], ['2층 바닥', '2층', '바닥판, 지붕판, 보']]);
    counted.moldSet = { uses: { 벽돌: 'form' } };
    const board = await solve({ groups: [{ name: '벽', floor: '*', what: '벽' }] });
    expect(board.pours.map((p) => r4(p.volume))).toEqual([2.8]);
    counted.moldSet = {};
  });
});

it('넣는 글: 묶음 · 선 · 차례 · 날짜, 피트 파일은 ft와 yd³, 축은 옮긴 쪽으로', () => {
  const [m, ft] = [pourUnit(0.001), pourUnit(0.3048)];
  const text = '* | 축 | C | 1.5\n2층 바닥 | 18 | -1 | 18 | 24';
  const rows = lineRows(text, m) as NonNullable<PourSet['lines']>;
  expect([rows, lineText(rows, m, '축')]).toEqual([[{ group: '*', axis: 'C', off: 1.5 }, { group: '2층 바닥', points: [[18, -1], [18, 24]] }], text]);
  expect([(lineRows('A | axis | 3 | 10', ft) as unknown as [{ off: number }])[0].off, ft.cube, Number(ft.m3.toFixed(6))]).toEqual([expect.closeTo(3.048, 9), 'yd³', 0.764555]);
  const groups = groupRows('2층 바닥 | 2층 | 바닥판\n2층 바닥 | 1층 | 보\n벽') as NonNullable<PourSet['groups']>;
  expect([groups[2], groupText(groups)]).toEqual([{ name: '벽', floor: '*', what: '*' }, '2층 바닥 | 2층 | 바닥판\n2층 바닥 | 1층 | 보\n벽 | *']);
  expect([turnText(turnRows('바닥 | 2, 1 3') as never), dayText(dayRows('바닥-1 | 2027.1.8') as never)]).toEqual(['바닥 | 2, 1, 3', '바닥-1 | 2027-01-08']);
  const bad = (r: unknown): unknown => (Array.isArray(r) ? 'ok' : [(r as { line: number }).line, (r as { why: string }).why]);
  expect([groupRows('* | 2층'), groupRows('A | 1 | 2 | 3'), groupRows('A | 1\nA | 1'), lineRows('A | 1 | 2 | 3', m), lineRows('A | 1 | x | 3 | 4', m), lineRows('A | 축', m), turnRows('A | 1, 1'), turnRows('A'), dayRows('A | 2027-02-30'), dayRows('| 2027-01-01')].map(bad)).toEqual([[1, 'name'], [1, 'cells'], [2, 'twice'], [1, 'cells'], [1, 'number'], [1, 'cells'], [1, 'number'], [1, 'cells'], [1, 'day'], [1, 'name']]);
  // 세로 축을 아래로 그렸어도 더한 거리는 오른쪽이고, 가로 축은 위쪽이다
  const at = (points: number[], off: number): unknown => lineOf({ group: '*', axis: 'c', off }, [{ tag: 'C', points }], [0, 0, 0], [0, 0, 10, 8])!.map((p) => p.map((v) => Number(v.toFixed(3))));
  expect([at([5, 8, 0, 5, 0, 0], 1), at([0, 4, 0, 10, 4, 0], 1)].map((l) => (l as number[][]).map((p) => p[0] === 6 || p[1] === 5))).toEqual([[true, true], [true, true]]);
});
it('차의 수는 올리되 꼭 떨어지는 것에 한 대를 더하지 않고, 칠 수 있는 양은 작은 쪽이다', () => {
  expect([trucksOf(48, { truck: 6 }), trucksOf(48.01, { truck: 6 }), trucksOf(47, { truck: 6, waste: 0.05 }), trucksOf(5, {}), trucksOf(0.1 + 0.2, { truck: 0.1 })]).toEqual([8, 9, 9, undefined, 3]);
  expect([capOf({ most: 60, rate: 20, hours: 2.5 }), capOf({ rate: 20 }), capOf({ most: 30 })]).toEqual([50, undefined, 30]);
  const set: PourSet = { ...SET, turns: [{ group: '*', order: [2, 1] }], days: [{ pour: 'A-1', day: '2027-01-08' }] };
  expect([pourSetOf(JSON.parse(JSON.stringify({ ...set, truck: 6, rate: -1, groups: [...set.groups!, { floor: '2층' }, 3], lines: [...set.lines!, { group: 'A', points: [[1, 2]] }, { group: 'A', points: [[1, 2], [3, 'x']] }], days: [...set.days!, { pour: 'B', day: '어제' }] }))), formOf({ name: 'x', plans: [], sides: false, cuts: false, tables: ['pours'], ticks: [], sheet: null, pour: set })?.pour]).toEqual([set, set]);
});
