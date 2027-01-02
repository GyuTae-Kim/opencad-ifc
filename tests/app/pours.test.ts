/**
 * 콘크리트를 치는 구획(130차 — pourbook.ts · pourplan.ts · pourgauge.ts · pourjobs.ts · poursheet.ts): 손으로 답을 아는 작은 층에서 구획마다의 부피와 이음의 길이 · 넓이와 막음판과 차의 수가 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 pourdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { soup } from '../../src/app/clashgeom';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { Cover, segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { capOf, dayRows, dayText, groupRows, groupText, kitRows, kitText, liftRows, liftText, lineRows, lineText, type PourSet, pourSetOf, pourUnit, trucksOf, turnRows, turnText } from '../../src/app/pourbook';
import { floorRows, pourIssues, poursMade, pourTell } from '../../src/app/pourdlg';
import { gaugeMolds } from '../../src/app/moldgauge';
import { besides, formSum, splitForms } from '../../src/app/pourforms';
import { gaugeDecks, gaugeJoints, gaugePours, type PourBody, prismOf } from '../../src/app/pourgauge';
import { lineOf, type Pour } from '../../src/app/pourjobs';
import { planPours, type PourCell } from '../../src/app/pourplan';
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
  it('거푸집: 둥근 기둥과 기운 바닥판도 선에서 반으로 나뉘고, 더하면 나누기 전의 것이다', () => {
    const circle = Array.from({ length: 48 }, (_, i) => [0.5 * Math.cos((i * Math.PI) / 24), 0.5 * Math.sin((i * Math.PI) / 24)]).flat();
    // 2 m에 1 m 오르는 바닥판: 밑면의 기운 넓이 2√5 × 2, 옆면 넷 × 수직 두께 0.2
    const tilt = prismOf([ring(-1, -1, 1, 1)], 0, 0.2);
    const P = tilt.P.map((v, i) => (i % 3 === 2 ? v + 3 + tilt.P[i - 2]! / 2 : v));
    const halves = (solid: PourBody['solids'][number], outline: number[], line: [number, number][]): number[][] => {
      const plan = toEnd(planPours(outline, [line]));
      const bodies = [{ solids: [solid], rank: 1, own: true }];
      const rule = { ground: 0, floor: 0 };
      const site = { bodies, rule, gauges: toEnd(gaugeMolds(bodies, rule)), soil: false, seat: new Map([[7, 0]]), whole: 0 };
      return toEnd(splitForms(site, new Set([7]), plan.bits, plan.cells.map((c) => new Cover(c.parts.flat().flatMap((l) => segsOf(l)))))).get(7)!.map((f) => [f.side, f.soffit].map((v) => Number(v.toFixed(4))));
    };
    expect(halves(prismOf([circle], 0, 3), segsOf(circle), [[0.01, -1], [0.01, 1]]).map(([side]) => side).reduce((a, b) => a! + b!)).toBeCloseTo(3 * Math.PI, 3);
    expect(halves(prismOf([circle], 0, 3), segsOf(circle), [[-1, 0], [1, 0]])).toEqual([[4.7124, 0], [4.7124, 0]]);
    expect(halves(soup(P), segsOf(ring(-1, -1, 1, 1)), [[-2, 0], [2, 0]])).toEqual([[0.8, 2.2361], [0.8, 2.2361]]);
  });
  it('따로 치는 것과 옆으로 맞닿은 넓이는 한 번만 세고, 파고들거나 두 번 겹쳐 그린 것에서 부풀지 않는다', () => {
    const beside = (...solids: PourBody[]): number => {
      const bodies = solids.map((s, i) => ({ ...s, rank: i < solids.length - 1 ? 1 : 2 }));
      const rule = { ground: 0, floor: 0 };
      return Number(besides({ bodies, rule, gauges: toEnd(gaugeMolds(bodies, rule)), soil: false, seat: new Map(), whole: 0 }, (i) => Number(i === solids.length - 1)).toFixed(6));
    };
    const wall = box(1, 0, 0, 1.2, 4, 3);
    // 벽의 옆에 댄 0.5 × 2 m, 벽을 지나가는 보 0.3 × 0.6(벽 속에 든 두 옆면 0.2 × 0.6씩), 같은 자리에 0.1 m 밑으로 거듭 그린 보
    expect([beside(box(0, 0, 0, 1, 0.5, 2), wall), beside(box(0, 1, 2, 3, 1.3, 2.6), wall), beside(box(0, 1, 2, 3, 1.3, 2.6), box(0, 1, 1.9, 3, 1.3, 2.5), wall)]).toEqual([1, 0.24, 0.28]);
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
    expect(pourTell(board)).toEqual(['한 번에 칠 수 있는 양을 넘는 구획이 2개 있습니다.', '어느 묶음에도 들지 않은 콘크리트가 1개, 46.8 m³ 있습니다.', '구획마다의 거푸집을 모두 더하면 127.52 m²입니다.', '이음은 1곳이고 막음판은 1.36 m²입니다.']);
  });
  it('구획마다의 거푸집: 이미 친 구획에 닿는 면을 빼고, 더하면 거푸집 넓이표와 같고, 돌려 쓰는 벌은 가장 많이 드는 것이다', async () => {
    const kits = [{ name: '바닥', pours: ['2층 바닥-1', '2층 바닥-2'] }, { name: '거꾸로', pours: ['1층 기둥', '없는 구획'] }];
    const board = await solve({ ...SET, lines: [{ group: '2층 바닥', points: [[7, -1], [7, 9]] }], kits });
    const { pours, spare, site, beside, kits: got, idle } = board.found;
    // 바닥-1(7 m): 바닥판의 끝 (8 + 7 + 7) × 0.2, 보의 양옆 7 × 0.4씩과 끝 0.16. 밑면은 개구부 2 × 2와 기둥 둘을 뺀 것. 개구부의 세 면 6 × 0.2
    expect(pours.map((p) => [p.form.side, p.form.soffit, p.form.rest].map((v) => r4(v)))).toEqual([[10.16, 51.68, 1.2], [7.76, 39.68, 0.4], [16.64, 0, 0]]);
    // 기초의 옆면 2 × (13 + 9) × 0.4. 기둥의 머리는 바닥판과 보가 덮어 옆으로 맞닿은 데가 없다
    expect([r4(formSum(spare)), r4(pours.reduce((s, p) => s + formSum(p.form), 0) + 17.6), beside]).toEqual([17.6, r4(site.molds.sums.faces), 0]);
    expect([got.map((k) => [k.pours, r4(formSum(k.need)), r4(formSum(k.laid)), k.early]), idle]).toEqual([[[[0, 1], 63.04, 110.88, []], [[2], 16.64, 16.64, []]], ['없는 구획']]);
    const turned = await solve({ ...SET, kits, turns: [{ group: '2층 바닥', order: [2, 1] }] });
    expect([turned.found.kits[0]!.early, pourTell(turned).filter((s) => s.includes('옮겨 쓸 수 없는'))]).toEqual([[1], ['앞의 구획보다 늦게 치지 않아 거푸집을 옮겨 쓸 수 없는 구획: 2층 바닥-2']]);
    const dated = await solve({ ...SET, kits, days: [{ pour: '2층 바닥-1', day: '2027-01-08' }, { pour: '2층 바닥-2', day: '2027-01-08' }] });
    expect([dated.found.kits[0]!.early, dated.tables().find((t) => t.mark === '돌려 쓰는 거푸집')!.rows[0]!.slice(0, 3)]).toEqual([[1], ['바닥', '2층 바닥-1 → 2층 바닥-2', '2']]);
  });
  it('차례를 바꾸면 막음판이 먼저 치는 쪽으로 가고, 날짜마다 더하고, 가르지 못한 선과 없는 축과 맞지 않는 줄을 말한다', async () => {
    const board = await solve({ ...SET, lines: [...SET.lines!, { group: '2층 바닥', points: [[3, -1], [3, 4]] }, { group: '2층 바닥', axis: 'Q' }], turns: [{ group: '2층 바닥', order: [2, 1] }], days: [{ pour: '2층 바닥-1', day: '2027-01-09' }, { pour: '2층 바닥-2', day: '2027-01-08' }, { pour: '1층 기둥', day: '2027-01-08' }, { pour: '3층 바닥', day: '2027-01-10' }] });
    expect(board.pours.map((p) => [p.name, p.stops > 0])).toEqual([['2층 바닥-2', true], ['2층 바닥-1', false], ['1층 기둥', false]]);
    expect(board.days().map((d) => [d.day, d.pours.map((p) => p.name), d.trucks])).toEqual([['2027-01-08', ['2층 바닥-2', '1층 기둥'], 3], ['2027-01-09', ['2층 바닥-1'], 2]]);
    expect([board.found.slips.map((s) => [s.why, r4(s.long)]), board.found.lostAxes, board.found.idle]).toEqual([[['loose', 4]], ['Q'], ['3층 바닥']]);
    const issues = pourIssues(board, new Map([[board.owner(board.pours[0]!), 'GUID']]));
    expect(issues.map((i) => [i.title, i.guid])).toEqual([['콘크리트 구획 · 한 번에 칠 양을 넘음 · 2층 바닥-2', 'GUID'], ['콘크리트 구획 · 한 번에 칠 양을 넘음 · 2층 바닥-1', 'GUID'], ['콘크리트 구획 · 다 가르지 못한 선 · 2층 바닥', '']]);
  });
  it('표와 평면과 CSV와 모형의 선을 만들고, 거푸집에 막음판이 들어 있지 않다고 말한다', async () => {
    const board = await solve({ ...SET, days: [{ pour: '2층 바닥-1', day: '2027-01-08' }] });
    const tables = board.tables();
    expect([tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), board.csv().every((r, _, l) => r.length === l[0]!.length), tables.map((t) => t.mark)]).toEqual([true, true, ['구획마다', '구획마다의 거푸집', '이음마다', '날짜마다', '여러 구획에 걸친 부재', '어느 묶음에도 들지 않은 콘크리트', '나눈 조건']]);
    expect([tables[0]!.rows[0]!.slice(0, 10), tables[4]!.rows[0]!.slice(3), tables[1]!.rows[0]]).toEqual([['2층 바닥-1', '1', '2027-01-08', '2', '46', '10.16', '10.67', '2', '0.67', '1.36'], ['18.4', '2층 바닥-1 9.2 · 2층 바닥-2 9.2'], ['2층 바닥-1', '8.96', '45.68', '0.8', '55.44', '1.36', '56.8', '']]);
    expect(board.notes().filter((s) => s.includes('막음판은 거기 들어 있지 않아 따로 적습니다.') || s.startsWith('어느 묶음에도 들지 않은 콘크리트의 거푸집:'))).toHaveLength(2);
    const page = toEnd(board.lay(LOSS_PEN, { w: 200, h: 160 }))!;
    const texts = page.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect([texts.includes('2층 바닥-1'), texts.includes('J1'), new Set(page.flatMap((p) => (p.fills ?? []).map((f) => JSON.stringify([f.look!.tone, f.look!.strokes.length > 0]))).slice(0, 2)).size]).toEqual([true, true, 2]);
    const [first] = board.pours;
    expect([board.faces(first!, [1, 0, 0, 1], [0, 0, 0, 1]).length, board.wires([first!])!.positions.length % 6, board.ids(first!).length]).toEqual([2, 0, 2]);
  });
  it('한 번에 칠 높이를 넣으면 그 묶음만 밑에서부터 끊어 단마다의 콘크리트와 차와 이어 치는 넓이와 거푸집을 내고, 더하면 그 구획이다(133차)', async () => {
    const board = await solve({ ...SET, most: 0.7, lifts: [{ group: '1층 기둥', highs: [1, 1.5] }, { group: '없는 묶음', highs: [1] }] });
    const [floor, , post] = board.found.pours as [Pour, Pour, Pour];
    // 기둥 넷(0.4 × 0.4): 보의 밑 2.4 m까지 둘, 바닥판의 밑 2.8 m까지 둘. 1 m, 2.5 m에서 끊는다
    expect(post.lifts!.map((l) => [l.no, l.low + board.shift[2], l.high + board.shift[2], l.volume, l.joint, l.form.side, l.over ?? 0].map((v) => r4(v)))).toEqual([[1, 0, 1, 0.64, 0, 6.4, 0], [2, 1, 2.5, 0.928, 0.64, 9.28, 0.2744], [3, 2.5, 3, 0.096, 0.32, 0.96, 0]]);
    // 차는 단마다 한 대씩이고, 넘은 양은 가장 많이 넘은 단의 것이다. 넣지 않은 묶음은 나누지 않는다
    expect([post.trucks, r4(post.over), floor.lifts, board.found.idle, board.told(post).includes('3단으로 나눠 침')]).toEqual([3, 0.2744, undefined, ['없는 묶음'], true]);
    const table = board.tables().find((t) => t.mark === '높이로 나눈 단')!;
    expect([table.rows.every((r) => r.length === table.heads.length), table.rows[1], board.csv().filter((r) => r[0] === '높이로 나눈 단').length, board.notes().some((t) => t.startsWith('굳기 전의 콘크리트가'))]).toEqual([true, ['1층 기둥', '2', '1', '2.5', '0.93', '0.98', '1', '0.28', '0.64', '9.28', '0', '0', '9.28'], 3, true]);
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
  expect([kitText(kitRows('바닥 | 2층 바닥-1, 2층 바닥-2 → 3층 바닥-1') as never), pourSetOf({ kits: [{ name: 'A', pours: ['x'] }, { name: 'B', pours: [] }, 3] })]).toEqual(['바닥 | 2층 바닥-1, 2층 바닥-2, 3층 바닥-1', { kits: [{ name: 'A', pours: ['x'] }] }]);
  // 높이(133차): 피트 파일이면 피트다
  expect([liftRows('벽 | 3, 2.4', m), liftText(liftRows('벽 | 10 8', ft) as never, ft), pourSetOf({ lifts: [{ group: '벽', highs: [3] }, { group: '벽', highs: [0] }, { highs: [1] }] })]).toEqual([[{ group: '벽', highs: [3, 2.4] }], '벽 | 10, 8', { lifts: [{ group: '벽', highs: [3] }] }]);
  const bad = (r: unknown): unknown => (Array.isArray(r) ? 'ok' : [(r as { line: number }).line, (r as { why: string }).why]);
  expect([groupRows('* | 2층'), groupRows('A | 1 | 2 | 3'), groupRows('A | 1\nA | 1'), lineRows('A | 1 | 2 | 3', m), lineRows('A | 1 | x | 3 | 4', m), lineRows('A | 축', m), turnRows('A | 1, 1'), turnRows('A'), dayRows('A | 2027-02-30'), dayRows('| 2027-01-01'), kitRows('A'), kitRows('A | x\nB | y, x'), liftRows('벽 | 0', m), liftRows('벽', m), liftRows('벽 | 1\n벽 | 2', m)].map(bad)).toEqual([[1, 'name'], [1, 'cells'], [2, 'twice'], [1, 'cells'], [1, 'number'], [1, 'cells'], [1, 'number'], [1, 'cells'], [1, 'day'], [1, 'name'], [1, 'cells'], [2, 'twice'], [1, 'number'], [1, 'cells'], [2, 'twice']]);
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

it('단 사이에 이어 치는 넓이는 구획의 가가 반올림만큼(1e-15 m) 기울어도 빠지지 않는다(134차 — 90° 돌린 건물에서 1.3%를 빠뜨렸다)', () => {
  // 표의 자리(x, y)를 90° 돌린 바닥판 둘과 보 셋과 벽 둘. 높이 2.75는 바닥판의 밑면과 같고, 나누는 선은 x = 4.775다
  const body = (x: number, y: number, w: number, d: number, lo: number, hi: number): PourBody => ({ solids: [prismOf([[0 - y - d, x, 0 - y, x, 0 - y, x + w, 0 - y - d, x + w].map(Math.fround)], Math.fround(lo), hi)], own: true });
  const bodies = [body(5.25, 0, 5.25, 6, 2.75, 3), body(0, 0, 5.25, 6, 2.75, 3), body(0.2, 2.6, 10.3, 0.3, 2.3, 3), body(0.2, 0.35, 10.1, 0.3, 2.55, 3), body(0, 4.95, 10.1, 0.3, 2.3, 3), body(9.1, 0.5, 0.2, 3.45, 0, 3), body(0.95, 4.85, 6, 0.15, 0, 3)];
  const cell = (a: number, b: number): PourCell => ({ parts: [[[0, a, 0, 5.25, 0, 10.5, -2.5999999940395355, 10.5, -2.899999998509884, 10.5, -6, 10.5, -6, 5.25, -6, b]]], area: 34.35, spot: [-3, 8] });
  // 보 셋 5.725 × 0.3 + 5.525 × 0.3 + 5.325 × 0.3, 벽에서 보와 겹치지 않은 몫 0.2 × 3 + 2.175 × 0.1
  const hair = 4.775 + 8.881784197001252e-16;
  expect([cell(4.775, 4.775), cell(4.775, hair), cell(hair, 4.775)].map((c) => Number(toEnd(gaugeDecks(bodies, [c], [2.75]))![0]![0]!.toFixed(4)))).toEqual([5.79, 5.79, 5.79]);
});
