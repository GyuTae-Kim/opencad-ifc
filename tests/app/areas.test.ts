/**
 * 층의 넓이(91차 — areajobs.ts · areagauge.ts · planarea.ts · areasheet.ts): 바깥벽의 바깥 면 · 중심선 · 안쪽 면으로 잰 넓이와 둘레, 뚫린 데 · 안마당 · 발코니 · 필로티. 답은 벽의 표에서 손으로 셈한 것이다.
 * 도형만 넣는 것은 형상을 만들지 않아 빠르다. 파일부터 가는 길은 층마다 다른 꼴을 넣은 한 파일로 본다. 창은 planmore.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fellShort, measureOf, outlineFloor, type Body } from '../../src/app/areagauge';
import { loopArea } from '../../src/app/beyond';
import { areasMade } from '../../src/app/areadlg';
import type { AreasFound } from '../../src/app/areajobs';
import type { BoardMade } from '../../src/app/boarddlg';
import { Counted } from '../../src/app/cutjobs';
import { boardPdf } from '../../src/app/joinerydlg';
import { Type } from '../../src/app/pdftext';
import { areaOf, Cover, loopsIn, outlineOf, segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { drive } from '../../src/app/sheetset';
import { floorDiff } from '../../src/app/tablediff';
import { Visibility } from '../../src/app/visibility';
import { box, siteIfc, type Block, type P2 } from './areahouse';
import { opened, type Opened } from './modelcheck';
import { isText, readBook } from './pdfread';

/** 네모의 고리(m) */
const flat = (x: number, y: number, w: number, d: number): number[] => box(x, y, w, d).flat();
const round = (v: number): number => Number(v.toFixed(4));

it('겹친 도형들의 둘레: 더하고 빼고 겹친 데의 넓이가 손셈과 같다. 어긋난 변과 거의 겹친 변도 이어진다', () => {
  const [a, b] = [segsOf(flat(0, 0, 4, 3)), segsOf(flat(3, 1, 4, 4))];
  const by = (inside: (has: (g: number) => boolean) => boolean): number => round(areaOf(toEnd(outlineOf([a, b], inside))!));
  expect([by((h) => h(0) || h(1)), by((h) => h(0) && h(1)), by((h) => h(0) && !h(1))]).toEqual([26, 2, 10]);
  // 0.01 mm 어긋나 맞닿은 두 네모는 하나의 고리다
  const near = [...segsOf(flat(0, 0, 2, 1)), ...segsOf(flat(2.00001, 0.00001, 2, 1))];
  expect(loopsIn(toEnd(outlineOf([near], (h) => h(0)))!).map((l) => l.length / 2)).toEqual([4]);
  // 속이 빈 고리: 바깥은 반시계, 구멍은 시계 방향
  const ring = [...segsOf(flat(0, 0, 5, 5)), ...segsOf([1, 1, 1, 4, 4, 4, 4, 1])];
  expect(loopsIn(toEnd(outlineOf([ring], (h) => h(0)))!).map((l) => round(areaOf(segsOf(l))))).toEqual([25, -9]);
});

const SKEW = [
  [[5.796, 2.16, 5.9, -3.8, 5.598, -3.692, 5.496, 2.159]], [[5.9, 11.1, 5.796, 2.16, 5.496, 2.159, 5.599, 11]], [[0.859, 11.108, 5.9, 11.1, 5.599, 11, 0.86, 11.008]], [[-6.347, 10.81, -6.7, 10.9, 0.859, 11.108, 0.86, 11.008]],
  [[-6.638, 9.101, -6.288, 9.113, -6.152, 5.148, -6.501, 5.126], [-6.669, 10.001, -6.7, 10.9, -6.347, 10.81, -6.319, 10.013]], [[-5.366, -3.309, -5.7, -3.5, -5.882, -1.545, -5.533, -1.513], [-5.769, 1.026, -5.649, -0.268, -5.997, -0.301, -6.117, 0.994], [-6.501, 5.126, -6.152, 5.148, -6.069, 4.262, -6.418, 4.23], [-5.935, 2.818, -5.898, 2.42, -6.247, 2.388, -6.284, 2.786]],
  [[0.698, -3.665, -5.7, -3.5, -5.366, -3.309, 0.703, -3.466]], [[5.598, -3.692, 5.9, -3.8, 2.397, -3.709, 2.4, -3.609], [0.698, -3.665, 0.7, -3.565, 1.6, -3.589, 1.598, -3.689]],
];
describe('재는 선(10 × 8 m)', () => {
  let id = 1;
  const W = (...p: number[][]): Body => ({ id: id++, layer: 'IfcWall', regions: p.map((r) => [r]) });
  const D = (r: number[], layer = 'IfcDoor'): Body => ({ id: id++, layer, regions: [[r]] });
  /** 북 · 서 · 동의 벽 */
  const rest = [W(flat(0, 7.8, 10, 0.2)), W(flat(0, 0.2, 0.2, 7.6)), W(flat(9.8, 0.2, 0.2, 7.6))];
  const plain = [80, 9.8 * 7.8, 9.6 * 7.6];
  it.each<[string, Body[], number[] | string]>([
    ['맞댄 벽', [W(flat(0, 0, 10, 0.2)), ...rest], plain],
    ['귀에서 서로 못 미친 벽', [W(flat(0.2, 0, 9.6, 0.2)), W(flat(0.2, 7.8, 9.6, 0.2)), ...rest.slice(1)], plain],
    ['문과 귀의 창', [W(flat(0, 0, 2, 0.2), flat(3, 0, 5, 0.2)), rest[0]!, rest[1]!, W(flat(9.8, 2.2, 0.2, 5.6)), D(flat(2, 0.06, 1, 0.08)), D(flat(8, 0.06, 1.94, 0.08), 'IfcWindow'), D(flat(9.86, 0.06, 0.08, 2.14), 'IfcWindow')], plain],
    ['기둥과 안벽과 날개벽', [W(flat(-1, 0, 12, 0.2)), ...rest, W(flat(4, 0.2, 0.1, 7.6)), D(flat(4.8, -0.1, 0.4, 0.4), 'IfcColumn')], plain],
    ['한 직선에 두께가 둘(바뀌는 데를 안벽이 가림)', [W(flat(0, 0, 4, 0.3)), W(flat(4, 0, 6, 0.2)), ...rest, W(flat(3.9, 0.3, 0.3, 7.5))], [80, 9.8 * 7.8 - 3.9 * 0.05, 9.6 * 7.6 - 3.8 * 0.1]],
    // 남쪽 벽의 가운데가 8 cm 나왔다: 속으로 갈수록 조금씩 좁은 세모가 더해진다
    ['1°쯤 꺾인 벽', [W([0, 0, 5, -0.08, 5, 0.12, 0, 0.2]), W([5, -0.08, 10, 0, 10, 0.2, 5, 0.12]), ...rest], [80 + 5 * 0.08, 9.8 * 7.8 + 4.998 * 0.08, 9.6 * 7.6 + 4.992 * 0.08]],
    ['2 mm 어긋난 두 벽', [W(flat(0, 0, 4, 0.2)), W(flat(4, -0.002, 6, 0.202)), ...rest], [80.012, 9.8 * 7.8 + 5.9 * 0.001, 9.6 * 7.6]],
    ['틈을 두고 켜를 나눈 벽', [W(flat(0, 0, 10, 0.1)), W(flat(0.2, 0.15, 9.6, 0.15)), rest[0]!, W(flat(0, 0.1, 0.2, 7.7)), W(flat(9.8, 0.1, 0.2, 7.7))], [80, 9.8 * 7.75, 9.6 * 7.5]],
    ['유리벽', [...rest.slice(0, 1), W(flat(0, 0, 0.2, 7.8)), W(flat(9.8, 0, 0.2, 7.8)), ...[0, 1, 2, 3, 4].map((i) => D(flat(0.25 + i * 1.92, 0.06, 1.87, 0.03), 'IfcPlate')), ...[0, 1, 2, 3, 4, 5].map((i) => D(flat(0.2 + i * 1.91, 0, 0.05, 0.15), 'IfcMember'))], [80, 9.8 * 7.825, 9.6 * 7.65]],
    ['문만 있는 변', [W(flat(0, 0, 3, 0.2)), W(flat(0, 1.2, 3, 0.2)), W(flat(0, 0.2, 0.2, 1)), D(flat(2.9, 0.2, 0.08, 1))], [4.2, 2.85 * 1.2, 2.7]],
    // 92차: 안쪽 면이 끝에서 1 mm 얇아져 개구부 양옆의 벽면이 꼭 한 직선은 아니다
    ['1.8 m 개구부 너머로 1 mm 얇아진 벽', [W(flat(0, 0, 4, 0.2), [5.8, 0, 10, 0, 10, 0.199, 5.8, 0.2]), ...rest], [80, 9.8 * 7.8 + (4.1 ** 2 * 5e-4) / 8.4, 9.6 * 7.6 + (4 ** 2 * 1e-3) / 8.4]],
    // 105차: 두 겹이 어디서도 닿지 않아 틈이 건물을 한 바퀴 돈다
    ['6 cm 떨어진 두 겹', [0, 0.16].flatMap((d, i) => ((t) => [W(flat(d, d, 10 - 2 * d, t)), W(flat(d, 8 - d - t, 10 - 2 * d, t)), W(flat(d, d + t, t, 8 - 2 * d - 2 * t)), W(flat(10 - d - t, d + t, t, 8 - 2 * d - 2 * t))])(i ? 0.15 : 0.1)), [80, 9.69 * 7.69, 9.38 * 7.38]],
    // 창과 귀 사이의 안쪽 겹이 제 두께보다 좁다
    ['바깥 겹에 뚫리기만 한 창과 귀 곁의 좁은 벽', [W(flat(0, 0, 7.7, 0.09), flat(9.3, 0, 0.7, 0.09)), W(flat(0.09, 0.09, 7.61, 0.33), flat(9.3, 0.09, 0.28, 0.33)), D(flat(7.7, 0.2, 1.6, 0.08), 'IfcWindow'), W(flat(0, 7.58, 10, 0.42)), W(flat(0, 0.09, 0.42, 7.49)), W(flat(9.58, 0.09, 0.42, 7.49))], [80, 9.58 * 7.58, 9.16 * 7.16]],
    // 108차: 비스듬한 귀에서 연귀로 깎은 벽의 끝이 몇 mm 드러난다(무작위에서 찾은 꼴을 mm로 줄인 것). 바깥 면은 꼭짓점들의 신발끈 셈
    ['연귀의 끝이 몇 mm 드러난 비스듬한 귀', SKEW.map((r) => W(...r)), [loopArea([5.9, -3.8, 5.796, 2.16, 5.9, 11.1, 0.859, 11.108, -6.7, 10.9, -6.501, 5.126, -5.7, -3.5, 0.698, -3.665])]],
    ['끊긴 벽', [W(flat(0, 0, 10, 0.2)), rest[0]!, rest[1]!, W(flat(9.8, 0.2, 0.2, 3))], 'open'],
    ['벽이 없는 층', [D(flat(0, 0, 0.4, 0.4), 'IfcColumn')], 'none'],
  ])('%s', (_, all, want) => {
    const o = toEnd(outlineFloor(all, function* () { return true; }));
    const got = typeof want === 'string' ? o.why : (o.why ?? o.lines.map((l) => measureOf(l).area));
    // 답이 하나뿐인 것은 바깥 면만: 점들을 mm로 줄여 적어 곧은 벽이 몇십 µm 꺾였다
    if (typeof want !== 'string' && want.length === 1 && typeof got !== 'string') return expect(got![0]).toBeCloseTo(want[0]!, 2);
    expect(typeof got === 'string' || !got ? got : got.map(round)).toEqual(typeof want === 'string' ? want : want.map(round));
  });
});

/** 층마다 다른 꼴을 넣은 한 파일(mm). 층 사이는 넉넉히 띄운다 */
const ring = (storey: number, x: number, y: number, w: number, d: number, t = 200): Block[] => [box(x, y, w, t), box(x, y + d - t, w, t), box(x, y + t, t, d - 2 * t), box(x + w - t, y + t, t, d - 2 * t)].map((r) => ({ storey, ring: r }));
const slab = (storey: number, r: P2[], more: Partial<Block> = {}): Block => ({ storey, cls: 'SLAB', ring: r, z: -200, h: 200, pt: 'FLOOR', ...more });
const room = (storey: number, r: P2[], name: string, long: string): Block => ({ storey, cls: 'SPACE', ring: r, h: 2600, name, long });
const SITE = siteIfc(
  {
    storeys: [{ name: '지하', z: -4000 }, { name: '1층', z: 0 }, { name: '2층', z: 4000, said: { GrossFloorArea: 80, NetFloorArea: 50, GrossPerimeter: 35200 } }, { name: '3층', z: 8000 }],
    blocks: [
      // 벽이 이어지지 않은 층
      ...ring(0, 0, 0, 10000, 8000).slice(1),
      // 필로티: 3 × 3 m의 계단실과 기둥
      ...ring(1, 0, 0, 3000, 3000), { storey: 1, cls: 'COLUMN', ring: box(9600, 7600, 400, 400) }, slab(1, box(0, 0, 10000, 8000)),
      // 계단이 뚫린 바닥과 작은 구멍과 발코니, 방 둘
      ...ring(2, 0, 0, 10000, 8000), slab(2, box(0, 0, 10000, 8000), { voids: [box(200, 5000, 2400, 2800), box(5000, 5000, 200, 200)] }), slab(2, box(2000, -1500, 4000, 1500)),
      room(2, box(200, 200, 6000, 4800), '201', '거실'), room(2, box(6200, 200, 3600, 4800), '202', '복도'),
      // 안마당: 지붕이 뚫렸다
      ...ring(3, 0, 0, 10000, 8000), ...ring(3, 4000, 3000, 2400, 2400), slab(3, box(0, 0, 10000, 8000)), { storey: 3, cls: 'SLAB', pt: 'ROOF', ring: box(-500, -500, 11000, 9000), voids: [box(4000, 3000, 2400, 2400)], z: 2800, h: 200 },
    ],
  },
  { turn: 20, at: [50000, 70000, 0] },
);

it('바닥판의 곧은 변이 조금 기운 벽에 못 미친 틈은 뚫린 데가 아니다. 진짜 샤프트는 겉모습이 비슷해도 뚫린 데다(94차)', () => {
  // 벽의 안쪽 면은 y = 0의 아래로 조금 꺾여 있고, 바닥판은 y = 0에서 끝난다. 답은 그림에서 바로 안다
  const at = (loop: number[][], deck: number[][][], walls: number[][][]): boolean => {
    const cover = (l: number[][][]): Cover => new Cover(l.flatMap((p) => segsOf(p.flat())));
    return fellShort({ loops: [loop.flat()], area: loopArea(loop.flat()) }, cover(deck), cover(walls));
  };
  const wall = (...p: number[][]): number[][] => [[-50, -50], [50, -50], [50, p.at(-1)![1]!], ...p.slice().reverse(), [-50, p[0]![1]!]];
  const kink = wall([0, 0], [4, -0.14], [10, 0]);
  const deck = [[-50, 0], [50, 0], [50, 50], [-50, 50]];
  const hole = (x: number, y: number, w: number, d: number): number[][] => box(x, y, w, d).reverse();
  expect([
    // 꺾인 벽 하나, 그 사이의 칸막이로 나뉜 토막, 발코니에서 끊긴 것, 한쪽으로만 벌어진 것
    at([[0, 0], [4, -0.14], [10, 0]], [deck], [kink]),
    at([[2, -0.07], [4, -0.14], [6, -0.0933], [6, 0], [2, 0]], [deck], [kink, box(1.9, -1, 0.1, 3), box(6, -1, 0.1, 3)]),
    at([[2, -0.07], [4, -0.14], [10, 0], [2, 0]], [deck, box(-50, -1, 52, 1)], [kink]),
    at([[0, 0], [10, -0.17], [10, 0]], [deck], [wall([0, 0], [10, -0.17]), box(10, -1, 0.1, 3)]),
  ]).toEqual([true, true, true, true]);
  expect([
    // 기운 벽에 붙여 파낸 것, 바닥판 속의 것, 방 구석의 것
    at([[1, -0.035], [2.5, -0.0875], [2.5, 0.2], [1, 0.2]], [deck, hole(1, 0, 1.5, 0.2)], [kink]),
    at([[1, 1], [2, 1], [2, 1.3], [1, 1.3]], [deck, hole(1, 1, 1, 0.3)], [kink]),
    at([[0, 0], [0.5, -0.0175], [0.5, 0.25], [0, 0.25]], [deck, hole(0, 0, 0.5, 0.25)], [kink, box(-0.1, -1, 0.1, 3)]),
    // 벽 끝에서 끝까지 곧게 남긴 얕은 홈, 30 cm보다 깊은 것
    at([[0, -0.15], [2, -0.15], [2, 0], [0, 0]], [deck], [wall([0, -0.15], [2, -0.15]), box(-0.1, -1, 0.1, 3), box(2, -1, 0.1, 3)]),
    at([[0, 0], [4, -0.35], [10, 0]], [deck], [wall([0, 0], [4, -0.35], [10, 0])]),
  ]).toEqual([false, false, false, false, false]);
});

it('기운 벽에 못 미친 틈은 빼지 않고 비고에 적는다(94차)', async () => {
  // 앞 벽만 4 m에서 14 cm 밖으로 꺾였다: 틈은 두께 0.1 m를 뺀 삼각형이고, 가장 깊은 데가 4 cm다. 뒤쪽 벽에는 0.3 m² 샤프트를 파냈다
  const front: P2[][] = [[[0, 0], [8000, -280], [8000, -180], [0, 100]], [[8000, -280], [20000, 0], [20000, 100], [8000, -180]]];
  const o = await opened(siteIfc({ storeys: [{ name: '1층', z: 0 }], blocks: [...[...front, box(0, 9900, 20000, 100), box(0, 100, 100, 9800), box(19900, 100, 100, 9800)].map((r) => ({ storey: 0, ring: r })), slab(0, box(0, 0, 20000, 10000), { voids: [box(9000, 9700, 1500, 250)] })] }));
  const found = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).areas(() => false))!;
  o.c.dispose();
  const [f] = found.floors;
  expect([f!.voids!.map((v) => Number(v.area.toFixed(2))), f!.slips.length]).toEqual([[0.3], 1]);
  const { board } = areasMade(found, o.index.lengthUnit) as BoardMade;
  expect(board.csv().flat().join()).toMatch(/뚫린 데 1곳 0\.3 m² · 바닥판이 기운 벽에 못 미친 틈 1곳 1\.\d+ m²는 빼지 않음/);
});

describe('파일에서', () => {
  let o: Opened;
  let found: AreasFound;
  beforeAll(async () => {
    o = await opened(SITE);
    found = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).areas(() => false))!;
  });
  afterAll(() => o.c.dispose());
  const made = (groups?: Map<number, string>): BoardMade => areasMade(found, o.index.lengthUnit, undefined, groups) as BoardMade;

  it('층마다의 넓이와 뚫린 데와 벽 밖의 바닥이 손셈과 같고, 이어지지 않은 층은 까닭만 준다', () => {
    const sum = (l: readonly { area: number }[] | null): number | null => l && Number(l.reduce((s, p) => s + p.area, 0).toFixed(3));
    expect(found.floors.map((f) => [f.floor.name, f.why ?? f.sizes!.map((s) => Number(s.area.toFixed(3))), sum(f.voids), sum(f.outside), sum(f.under), f.yards, f.small])).toEqual([
      ['지하', 'open', null, 0, 0, 0, 0],
      ['1층', [9, 7.84, 6.76], 0, 71, 71, 0, 0],
      ['2층', [80, 76.44, 72.96], 6.72, 6, 0, 0, 1],
      ['3층', [76, 71.6, 67.2], 0, 4, 0, 1, 0],
    ]);
    // 둘레는 안마당의 것까지
    expect(found.floors[3]!.sizes!.map((s) => Number(s.around.toFixed(3)))).toEqual([44, 44, 44]);
    // 위에서 본 것: 2층이 안마당을 덮는다. 지붕의 끝은 11 × 9 m이고 발코니는 그 밖으로 4 × 1 m 나온다
    expect([Number(found.top!.bare.toFixed(3)), Number(found.top!.eaves.toFixed(3)), found.top!.sunk]).toEqual([80, 99 + 4, ['지하']]);
  });

  it('CSV의 합은 적은 값을 더한 것이고, 파일의 수량이 어느 기준과 같은지 말하고, 묶음마다 방을 더한다', () => {
    const id = found.floors[2]!.rooms.find((r) => r.room.fact.name === '거실')!.room.id;
    const csv = made(new Map([[id, '전용']])).board.csv();
    const at = (name: string): number => csv[0]!.findIndex((h) => String(h).startsWith(name));
    const rows = (kind: string) => csv.filter((r) => r[0] === kind);
    expect(rows('층').map((r) => r[at('바깥 면 (')])).toEqual([null, 9, 80, 76]);
    expect(['바깥 면 (', '중심선 (', '안쪽 면 (', '뚫린 데 (', '안쪽 면에서 뚫린', '벽 밖의', '위층 밑의'].map((n) => rows('합계')[0]![at(n)])).toEqual([165, 155.88, 146.92, 6.72, 140.2, 81, 71]);
    expect(String(rows('층')[2]![at('비고')])).toMatch(/GrossFloorArea 80 m²와 같은 것: 바깥 면 · 파일의 NetFloorArea 50 m²와 같은 기준이 없음 · 파일의 GrossPerimeter 35200와 같은 것: 중심선의 둘레$/);
    expect(rows('묶음').map((r) => [r[at('묶음')], r[at('방의 수')], r[at('방 넓이')]])).toEqual([['전용', 1, 28.8], ['묶지 않은 방', 1, 17.28]]);
    expect(rows('방').map((r) => [r[at('번호')], r[at('묶음')]])).toEqual([['201', '전용'], ['202', '묶지 않은 방']]);
  });

  it('PDF의 쪽에 층마다의 줄과 재는 선의 그림이 있다. 앞 판과는 층끼리 견준다', async () => {
    const { board, place } = made();
    const type = new Type(null);
    const placed = (await drive(place(type, { paper: 'A3', way: 'wide', scale: 0 }), () => false))!;
    const { pages } = readBook(await (await drive(boardPdf(placed, type, { name: '집.ifc', unit: o.index.lengthUnit }, '2026-12-26', 'T'), () => false)).text());
    const words = pages.flatMap((p) => p.marks.filter(isText).map((t) => t.text));
    // 합은 층마다의 표에 한 번, 층의 값은 표와 그림 밑에 한 번씩
    expect([words.filter((t) => t === '165').length, words.filter((t) => t === '76.44').length]).toEqual([1, 2]);
    // 칠한 넓이는 잰 층 셋에 셋씩이다
    expect(placed.pages.reduce((n, p) => n + (p.fills?.length ?? 0), 0)).toBe(9);
    const now = { csv: board.csv(), ids: (board as unknown as { ids: { floor: string; key: string }[] }).ids };
    const was = { ...now, csv: now.csv.map((r) => (r[0] === '층' && r[2] === '2층' ? r.map((v) => (v === 80 ? 70 : v)) : r)) };
    expect(floorDiff(now, was, (f) => f).changes).toEqual([{ key: '2층', what: '2층', how: expect.stringContaining('바깥 면 (m²): 70 → 80') }]);
  });
});

it('위층을 재지 못하면 그 층이 빠진 수마다 그렇다고 적고, 아래층의 위층 밑은 비운다', async () => {
  const one = await opened(siteIfc({ storeys: [{ name: '아래', z: 0 }, { name: '위', z: 3000 }], blocks: [...ring(0, 0, 0, 6000, 4000), ...ring(1, 0, 0, 9000, 4000).slice(1)] }));
  try {
    const all = (await new Counted({ index: one.index, tree: one.tree, builder: one.b, vis: new Visibility(one.tree), client: one.c }).areas(() => false))!;
    expect(all.floors.map((f) => [f.why, f.veiled])).toEqual([[undefined, '위'], ['open', undefined]]);
    const { board, place } = areasMade(all, one.index.lengthUnit) as BoardMade;
    const words = (await drive(place(new Type(null), { paper: 'A3', way: 'wide', scale: 0 }), () => false))!.pages.flatMap((p) => p.signs!.flatMap((e) => e.texts.map((t) => t.text))).join('\n');
    for (const text of ['위에서 본 건물의 넓이: 바깥 면까지 24 m²', '(재지 못한 층이 빠진 값: 위)', '합계(재지', '「위층 밑의 벽 밖」을 적지 않음: 위']) expect(words.replace(/\n/g, ' ')).toContain(text);
    const csv = board.csv();
    const at = csv[0]!.findIndex((h) => String(h).startsWith('위층 밑의'));
    expect([csv[1]![at], csv.filter((r) => String(r[0]).startsWith('위에서 본')).map((r) => r.at(-1))]).toEqual([null, ['재지 못한 층이 빠진 값: 위', '재지 못한 층이 빠진 값: 위']]);
  } finally {
    one.c.dispose();
  }
});

it('거의 겹친 줄이 많아 여느 허용 폭에서 고리가 이어지지 않는 도형도 합친다(102차 검토)', () => {
  // 테두리가 벽면에서 1 mm 어긋난 방들 · 바닥판 · 벽과 기둥 · 문의 자리(m). 바닥판에서 나머지를 뺀 복도가 나오지 않아 길이 없다고 했다
  const shapes = [[0.1, 5.51, 0.1, 0.1, 4.45, 5.51, 0.1, 5.51, 4.45, 0.101, 4.45, 5.51, 0.1, 0.1, 4.45, 0.101, 4.65, 5.51, 4.65, 0.1, 9.23, 5.51, 4.65, 5.51, 9.23, 0.101, 9.23, 5.51, 4.65, 0.1, 9.23, 0.101, 0.1, 10.22, 0.1, 7.45, 5.43, 10.22, 0.1, 10.22, 5.43, 7.451, 5.43, 10.22, 0.1, 7.45, 5.43, 7.451, 5.63, 10.22, 5.63, 7.45, 9.23, 10.22, 5.63, 10.22, 9.23, 7.451, 9.23, 10.22, 5.63, 7.45, 9.23, 7.451], [-0.1, 10.42, -0.1, -0.1, -0.1, 10.42, -0.1, -0.1, 9.43, 10.42, -0.1, 10.42, 9.43, 10.42, -0.1, 10.42, 9.43, -0.1, 9.43, 10.42, 9.43, -0.1, 9.43, 10.42, -0.1, -0.1, 9.43, -0.1, -0.1, -0.1, 9.43, -0.1], [9.43, -0.1, 9.43, 0.1, 9.43, 0.1, -0.1, 0.1, -0.1, 0.1, -0.1, -0.1, -0.1, -0.1, 9.43, -0.1, 9.43, 10.22, 9.43, 10.42, 9.43, 10.42, -0.1, 10.42, -0.1, 10.42, -0.1, 10.22, -0.1, 10.22, 9.43, 10.22, 0.1, 0, 0.1, 6.03, 0.1, 6.03, -0.1, 6.03, -0.1, 6.03, -0.1, 0, -0.1, 0, 0.1, 0, -0.1, 10.32, -0.1, 6.93, -0.1, 6.93, 0.1, 6.93, 0.1, 6.93, 0.1, 10.32, 0.1, 10.32, -0.1, 10.32, 9.43, 0, 9.43, 6.03, 9.43, 6.03, 9.23, 6.03, 9.23, 6.03, 9.23, 0, 9.23, 0, 9.43, 0, 9.23, 10.32, 9.23, 6.93, 9.23, 6.93, 9.43, 6.93, 9.43, 6.93, 9.43, 10.32, 9.43, 10.32, 9.23, 10.32, 0, 5.51, 6.29, 5.51, 6.29, 5.51, 6.29, 5.71, 6.29, 5.71, 0, 5.71, 0, 5.71, 0, 5.51, 9.33, 5.71, 7.19, 5.71, 7.19, 5.71, 7.19, 5.51, 7.19, 5.51, 9.33, 5.51, 9.33, 5.51, 9.33, 5.71, 1.41, 7.45, 1.41, 7.25, 1.41, 7.25, 5.87, 7.25, 5.87, 7.25, 5.87, 7.45, 5.87, 7.45, 1.41, 7.45, 9.33, 7.45, 7.07, 7.45, 7.07, 7.45, 7.07, 7.25, 7.07, 7.25, 9.33, 7.25, 9.33, 7.25, 9.33, 7.45, 0, 7.25, 0.41, 7.25, 0.41, 7.25, 0.41, 7.45, 0.41, 7.45, 0, 7.45, 0, 7.45, 0, 7.25, 4.65, 5.61, 4.45, 5.61, 4.45, 5.61, 4.45, 0, 4.45, 0, 4.65, 0, 4.65, 0, 4.65, 5.61, 5.63, 10.32, 5.43, 10.32, 5.43, 10.32, 5.43, 7.35, 5.43, 7.35, 5.63, 7.35, 5.63, 7.35, 5.63, 10.32, 6.38, 2.55, 6.38, 3.05, 6.38, 3.05, 6.08, 3.05, 6.08, 3.05, 6.08, 2.55, 6.08, 2.55, 6.38, 2.55, 2.78, 0.39, 2.78, 0.79, 2.78, 0.79, 2.38, 0.79, 2.38, 0.79, 2.38, 0.39, 2.38, 0.39, 2.78, 0.39], [5.87, 7.45, 5.87, 7.25, 5.87, 7.25, 7.07, 7.25, 7.07, 7.25, 7.07, 7.45, 7.07, 7.45, 5.87, 7.45, 0.41, 7.45, 0.41, 7.25, 0.41, 7.25, 1.41, 7.25, 1.41, 7.25, 1.41, 7.45, 1.41, 7.45, 0.41, 7.45, 6.29, 5.71, 6.29, 5.51, 6.29, 5.51, 7.19, 5.51, 7.19, 5.51, 7.19, 5.71, 7.19, 5.71, 6.29, 5.71, -0.1, 6.03, 0.1, 6.03, 0.1, 6.03, 0.1, 6.93, 0.1, 6.93, -0.1, 6.93, -0.1, 6.93, -0.1, 6.03, 9.23, 6.03, 9.43, 6.03, 9.43, 6.03, 9.43, 6.93, 9.43, 6.93, 9.23, 6.93, 9.23, 6.93, 9.23, 6.03]];
  const hall = toEnd(outlineOf(shapes, (has) => !has(0) && has(1) && !has(2) && !has(3)))!;
  expect(Math.max(...loopsIn(hall).map((l) => Math.abs(areaOf(segsOf(l)))))).toBeCloseTo(9.13 * 1.54, 2);
});

it('원점에서 485 m 떨어진 층에서도, 벽의 귀가 방의 기운 변에서 1.35 mm 떨어졌다고 그리로 끌려가지 않는다(124차)', () => {
  const at = (...l: [number, number][]): number[] => segsOf(l.flatMap(([x, y]) => [Math.fround(x + 250), Math.fround(y + 480)]));
  const room = at([4.35, 0], [9.9, 0], [9.9, 4.1], [4.35, 4.15]);
  const walls = [...at([4.35, 4.15], [4.5, 4.15], [4.5, 4.55], [4.35, 4.55]), ...at([9.9, 4.1], [9.901351, 4.24999], [4.351351, 4.29999], [4.35, 4.15]), ...at([9.9, 0], [10.05, 0], [10.05, 4.1], [9.9, 4.1]), ...at([4.35, -0.15], [9.9, -0.15], [9.9, 0], [4.35, 0]), ...at([4.35, 4.15], [4.351351, 4.3], [4.5, 4.3], [4.5, 4.15])];
  const floor = toEnd(outlineOf([[...room, ...at([0, 0], [4.35, 0], [4.35, 4.55], [0, 4.55])], walls], (has) => has(0) && !has(1)))!;
  // 5.55 × (4.1 + 4.15) ÷ 2. 앞에서는 22.8974였다
  expect(Math.abs(areaOf(toEnd(outlineOf([room, floor], (has) => has(0) && has(1)))!) - 22.89375)).toBeLessThan(2e-4);
});
