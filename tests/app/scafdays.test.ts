/**
 * 층이 올라가는 차례에 따른 비계와 안쪽 비계(132차 — scafdays.ts · scafrooms.ts · scafdaysheet.ts · scafbar.ts): 두 층에 물러난 옥탑이 있는 집에서 날마다의 넓이와 가장 많은 때와 넓이 × 날수가 손셈과 같은지. 무작위 건물과의 견줌은 README에 적었다
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { mend } from '../../src/app/mend';
import { toEnd } from '../../src/app/plancut';
import { dayOf, dayText, type Day } from '../../src/app/plandays';
import type { PlanFound } from '../../src/app/planjobs';
import { scafOn } from '../../src/app/scafbar';
import { scafDayRows, scafDayText, scafRoomRows, scafRoomText, type ScafSet, scafSetOf } from '../../src/app/scafbook';
import { planBits, scafDays, type ScafDays } from '../../src/app/scafdays';
import { scafsMade, scafTell } from '../../src/app/scafdlg';
import type { ScafsFound } from '../../src/app/scafjobs';
import type { ScafBoard } from '../../src/app/scafsheet';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem } from './thermhouse';

const no = (): boolean => false;
const r2 = (v: number): number => Number(v.toFixed(2)) || 0;
const day = (m: number, d: number): Day => dayOf(2027, m, d)!;
const SET: ScafSet = { gap: 0.3, deep: 0.9, bay: 1.8, lift: 1.9, above: 1, ground: 0 };
const walls = (storey: number, x0: number, y0: number, x1: number, y1: number, h = 2800): ThermItem[] => [box(x0, y0, x1 - x0, 200), box(x0, y1 - 200, x1 - x0, 200), box(x0, y0 + 200, 200, y1 - y0 - 400), box(x1 - 200, y0 + 200, 200, y1 - y0 - 400)].map((ring) => ({ cls: 'WALL', storey, ring, h }));
const slab = (storey: number, x0: number, y0: number, x1: number, y1: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls: 'SLAB', storey, ring: box(x0, y0, x1 - x0, y1 - y0), z: -200, h: 200, ...more });
/** 10 × 8 두 층과 그 지붕에 사방이 2 m 물러난 옥탑. 2층 바닥에 2 × 3 m의 구멍 */
const HOUSE: ThermItem[] = [
  slab(0, 0, 0, 10_000, 8000), ...walls(0, 0, 0, 10_000, 8000), slab(1, 0, 0, 10_000, 8000, { voids: [box(1000, 1000, 2000, 3000)] }), ...walls(1, 0, 0, 10_000, 8000), slab(2, 0, 0, 10_000, 8000), ...walls(2, 2000, 2000, 8000, 6000), slab(3, 2000, 2000, 8000, 6000),
  { cls: 'SPACE', storey: 0, ring: box(200, 200, 9600, 7600), h: 2800, name: '홀' }, { cls: 'SPACE', storey: 1, ring: box(200, 200, 2000, 7600), h: 2800, name: '복도' },
];
const STOREYS = [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }, { name: '옥탑', z: 6000 }, { name: '지붕', z: 9000 }];
let o: Opened;
let counted: Counted;
const solve = async (more: Partial<ScafSet>): Promise<{ f: ScafsFound; board: ScafBoard; days: ScafDays }> => {
  counted.scafSet = { ...SET, ...more };
  const f = (await counted.scaffolds(no))!;
  return { f, board: (scafsMade(f, o.index) as { board: ScafBoard }).board, days: f.days! };
};
beforeAll(async () => {
  o = await opened(thermIfc({ storeys: STOREYS, items: HOUSE }));
  await mend(o.c, o.b, { stopped: no });
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  counted = new Counted(host);
});
afterAll(() => o.c.dispose());

/** 바깥 줄 45.6 m: 1층은 3 + 1까지 4 m, 2층은 6 + 1까지 3 m 더. 옥탑의 줄 2 × (6 + 4) + 9.6 = 29.6 m는 지붕에서 3 + 1 m */
const [ONE, TWO, TOP] = [45.6 * 4, 45.6 * 3, 29.6 * 4];
describe('층이 올라가는 차례', () => {
  it('먼저 선 것을 다시 세지 않고, 허는 날도 빌리는 날로 세고, 겹친 때를 가장 많은 때로 말한다', async () => {
    const { f, board, days } = await solve({ days: scafDayRows('1층 | 2027-03-01 | 2027-03-31\n2층 | 2027-03-11 | 2027-03-25\n옥탑 | 2027-03-21 | 2027-04-04') as never });
    expect([days.lumps, days.phases.map((p) => [p.tier.floors[0]!.name, r2(p.sum.area), p.tier.cut])]).toEqual([['A'], [['1층', r2(ONE), 4], ['2층', r2(TWO), 7], ['옥탑', r2(TOP), 10]]]);
    expect(r2(f.sum.area)).toBe(r2(ONE + TWO + TOP));
    expect(days.spells.map((s) => [dayText(s.from).slice(5), s.to && dayText(s.to).slice(5), r2(s.load.area), r2(s.up.area), r2(s.down.area)])).toEqual([
      ['03-01', '03-10', r2(ONE), r2(ONE), 0], ['03-11', '03-20', r2(ONE + TWO), r2(TWO), 0], ['03-21', '03-25', r2(ONE + TWO + TOP), r2(TOP), 0], ['03-26', '03-31', r2(ONE + TOP), 0, r2(TWO)], ['04-01', '04-04', r2(TOP), 0, r2(ONE)], ['04-05', undefined, 0, 0, r2(TOP)],
    ]);
    // 31일, 15일, 15일
    expect([r2(days.most.area!.v), days.most.area!.spells.length, r2(days.rent.area), days.least]).toEqual([r2(ONE + TWO + TOP), 1, r2(ONE * 31 + TWO * 15 + TOP * 15), false]);
    // 단: 4 m는 세 단, 7 m는 네 단. 기둥 52개
    expect([days.spells[0]!.load.postLong, days.spells[1]!.load.postLong].map(r2)).toEqual([r2(52 * 3 * 1.9), r2(52 * 4 * 1.9)]);
    expect(scafTell(board)).toEqual(expect.arrayContaining(['비계가 가장 많이 서는 때: 2027-03-21 – 2027-03-25 · 437.6 m²', '빌리는 넓이 × 날수: 9482.4 m²·일']));
    const [tables, csv] = [board.tables(), board.csv()];
    expect([tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), csv.every((r) => r.length === csv[0]!.length), csv.filter((r) => r[0] === '날마다 서 있는 비계').length, csv.find((r) => r[0] === '빌리는 양의 합계')!.at(-3)]).toEqual([true, true, 6, 9482.4]);
    const texts = toEnd(board.lay(LOSS_PEN, { w: 200, h: 160 }))!.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect(['바깥 비계의 넓이', '가장 많이 드는 때와 빌리는 양', '층마다 세우고 헐 날', '가장 많음 2027-03-21 – 2027-03-25', '2027-04-01'].filter((w) => !texts.includes(w))).toEqual([]);
    // 그날의 모형: 3월 21일에는 옥탑의 것이 새로 서고, 25일은 2층의 마지막 날이다
    const on = (d: Day): unknown[] => ((x) => [x.faces.map((m) => m.id), Object.values(x.area).map(r2)])(scafOn(board, days, d));
    expect([on(day(3, 21)), on(day(3, 25)), on(day(4, 5))]).toEqual([[['scaf stand', 'scaf new'], [r2(ONE + TWO), r2(TOP), 0]], [['scaf stand', 'scaf last'], [r2(ONE + TOP), 0, r2(TWO)]], [[], [0, 0, 0]]]);
  });
  it('밑층을 먼저 헌다고 적어도 위가 서 있는 동안은 밑도 서 있고, 빈 날은 짐작하지 않고 「적어도」라고 한다', async () => {
    const { board, days } = await solve({ days: scafDayRows('1층 | 2027-03-01 | 2027-03-05\n2층 | 2027-03-03 | 2027-03-12\n2층 | 2027-03-10 | 2027-03-20\n옥탑 | 2027-03-08 | -\n9층 | 2027-01-01 | 2027-01-02') as never });
    // 1층은 2층이 헐리는 20일까지. 두 줄의 겹친 날은 한 번이고, 옥탑은 아는 마지막 날(20일)까지 13일
    expect([days.phases.map((p) => [r2(p.rent), !!p.more, !!p.open]), days.least, days.idle]).toEqual([[[r2(ONE * 20), true, false], [r2(TWO * 18), false, false], [r2(TOP * 13), false, true]], true, ['9층']]);
    const tell = scafTell(board).join('\n');
    expect(['적어도 437.6 m²', '허는 날을 모르는 층: 옥탑', '맞는 층이나 동이나 일이 없는 것: 9층'].filter((w) => !tell.includes(w))).toEqual([]);
    // 세우는 날이 없는 층은 위가 서 있는 동안만이다
    const bare = (await solve({ days: [{ floor: '2층', from: '2027-03-03', to: '2027-03-12' }] })).days;
    expect([bare.phases.map((p) => [!!p.blank, r2(p.rent)]), bare.spells.map((s) => r2(s.load.area))]).toEqual([[[true, r2(ONE * 10)], [false, r2(TWO * 10)], [true, 0]], [r2(ONE + TWO), 0]]);
    // 세우지 않을 면의 몫은 들지 않는다
    const off = await solve({ days: [{ floor: '*', from: '2027-03-01', to: '2027-03-01' }], off: [[5, 0, 0]] });
    expect([r2(off.days.most.area!.v), r2(off.days.rent.area)]).toEqual([r2(off.f.sum.area), r2(off.f.sum.area)]);
  });
  it('공정표의 일에서 그 층의 첫 시작과 마지막 끝을 가져오고, 줄로 넣은 날이 먼저다. 두 동은 저마다의 날이다', async () => {
    const { f } = await solve({});
    const ids = (name: string): number[] => f.site.around.things.filter((t) => f.site.around.floorOf(t.of)?.name === name).map((t) => t.of);
    const task = (id: string, name: string, start?: Day, end?: Day) => ({ id, name, ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) });
    const plan = { plan: { tasks: [task('a', '1층 골조', day(3, 1), day(3, 9)), task('b', '2층 골조', day(3, 10), day(3, 19)), task('c', '외장 1', day(4, 1), day(4, 9)), task('d', '외장 2', day(4, 5), day(4, 20)), task('e', '옥탑 골조')] }, of: new Map([['a', ids('1층')], ['b', ids('2층')], ['c', ids('1층')], ['d', [...ids('1층'), ...ids('2층')]], ['e', ids('옥탑')]]) } as unknown as PlanFound;
    const bits = planBits(plan, f.site, { upTask: '골조', downTask: '외장, 없는 말' });
    const own = (d: ScafDays): string[] => d.phases.map((p) => `${p.by} ${p.own.map(([a, b]) => `${dayText(a)}~${dayText(b)}`).join()}${p.blank ? ' 빔' : ''}`);
    expect([own(scafDays(f, [], bits)!), scafDays(f, [], bits)!.vague]).toEqual([['plan 2027-03-01~2027-04-20', 'plan 2027-03-10~2027-04-20', 'plan  빔'], ['옥탑 골조']]);
    // 날이 빈 줄은 채우다 만 것이라 공정표의 날을 쓴다
    f.set.days = [{ floor: '2층', from: '2027-05-01', to: '2027-05-02' }, { floor: '1층' }];
    expect(own(scafDays(f, [], bits)!).slice(0, 2)).toEqual(['plan 2027-03-01~2027-04-20', 'row 2027-05-01~2027-05-02']);
  });
});
it('안쪽 비계: 트인 데는 위층의 천장까지 재고, 벽을 따라 선 것은 벽에서 먼 줄이고, 좁은 방에는 세우지 않는다', async () => {
  const { f, board, days } = await solve({ work: 1.8, rooms: scafRoomRows('홀 | 가득 | 2027-03-01 | 2027-03-10\n홀 | 벽\n2층 | 벽\n지하 | 가득') as never });
  // 홀 72.96 m²: 2층 바닥의 밑까지 2.8 m, 구멍 6 m²는 지붕판의 밑까지 5.8 m. 부피 66.96 × 1 + 6 × 4
  const [full, wall, hall] = f.rooms!.rooms;
  expect([[full!.size, full!.low, full!.high, full!.bulk!].map(r2), full!.lifts, [wall!.long, wall!.face].map((v) => r2(v!)), hall!.why, f.rooms!.idle]).toEqual([[72.96, 2.8, 5.8, 90.96], 3, [24.8, expect.any(Number)], 'narrow', ['지하']]);
  // 벽에서 1.2 m의 줄(7.2 × 5.2)이 구멍을 지나는 칸에서만 4 m, 나머지는 1 m
  expect(wall!.face! > 24.8 && wall!.face! < 24.8 * 4).toBe(true);
  expect([days.phases.length, r2(days.most.bulk!.v), r2(days.rent.bulk), days.least, days.loose]).toEqual([0, 90.96, 909.6, false, true]);
  // 밖의 것이 바뀌어 나뉜 날들도 안쪽의 것에는 이어진 하나다
  const both = await solve({ work: 1.8, rooms: [{ rooms: '홀', way: 'full', from: '2027-03-01', to: '2027-03-20' }], days: [{ floor: '1층', from: '2027-03-05', to: '2027-03-09' }] });
  expect(both.board.tables().find((t) => t.mark === '가장 많이 드는 때와 빌리는 양')!.rows.map((r) => [r[0], r[2]]).slice(-1)).toEqual([['안쪽을 가득 채운 비계의 부피', '2027-03-01 – 2027-03-20']]);
  expect(scafTell(board)).toEqual(expect.arrayContaining(['맞는 방이 없는 말: 지하', '안쪽 비계를 세울 수 없는 방이 1개 있습니다.']));
  expect(board.wires(board.faces, [], undefined, f.rooms!.rooms)!.positions.length).toBeGreaterThan(board.wires(board.faces)!.positions.length);
  // 비울 높이가 비면 셈하지 않고 말하고, 넣은 높이보다 낮은 방은 뺀다
  expect([(await solve({ rooms: [{ rooms: '*', way: 'full' }] })).f.rooms, (await solve({ work: 1, tall: 3, rooms: [{ rooms: '*', way: 'full' }] })).f.rooms!.shy]).toEqual([{ rooms: [], idle: [], shy: 0, lack: true }, 1]);
});
it('줄의 글: 날의 꼴과 차례를 가리고, 다시 적으면 같고, 꼴이 아닌 값은 버린다', () => {
  const rows = scafDayRows('1층, 2층 | 2027.3.2 | 2027년 3월 9일 | a\n* | - | 2027-04-01\n3층');
  expect(rows).toEqual([{ floor: '1층, 2층', from: '2027-03-02', to: '2027-03-09', lump: 'a' }, { floor: '*', to: '2027-04-01' }, { floor: '3층' }]);
  expect([scafDayRows(scafDayText(rows as never)), scafDayRows('1층 | 2027-02-30'), scafDayRows('\n1층 | 2027-03-02 | 2027-03-01'), scafDayRows(' | 2027-03-02'), scafDayRows('1층 | | | | x')]).toEqual([rows, { line: 1, why: 'day' }, { line: 2, why: 'order' }, { line: 1, why: 'name' }, { line: 1, why: 'cells' }]);
  const rooms = scafRoomRows('홀 | Full | 2027-03-01\n복도 | 벽');
  expect([rooms, scafRoomRows(scafRoomText(rooms as never, { full: '가득', wall: '벽' })), scafRoomRows('홀 | 반')]).toEqual([[{ rooms: '홀', way: 'full', from: '2027-03-01' }, { rooms: '복도', way: 'wall' }], rooms, { line: 1, why: 'way' }]);
  const set: ScafSet = { ...SET, days: rows as never, rooms: rooms as never, upTask: '골조', downTask: '외장', work: 1.8, tall: 4 };
  expect([scafSetOf(JSON.parse(JSON.stringify(set))), scafSetOf({ days: [{ floor: '', from: '2027-03-01' }, { floor: '1층', from: '2027-03-02', to: '2027-03-01' }, { floor: '2층', from: '3월' }], rooms: [{ rooms: '홀', way: 'x' }], work: -1, upTask: ' ' })]).toEqual([set, { days: [{ floor: '2층' }] }]);
});
