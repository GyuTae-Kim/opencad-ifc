/**
 * 바퀴로 갈 수 있는 길(116차 — wheelgauge.ts · wheeljobs.ts · wheelsheet.ts · wheelbook.ts): 표(mm)에서 지은 집을 진짜 모델 워커로 읽고, 방마다 갈 수 있는지와 막는 것과 모자란 값이 손으로 낸 답과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 wheeldesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { ratioOf, wheelSetOf, type WheelSet } from '../../src/app/wheelbook';
import { wheelIssues, wheelsMade } from '../../src/app/wheeldlg';
import { openOf } from '../../src/app/wheelgauge';
import { wheelSite, wheelsOf, type WheelsFound, type WheelSite } from '../../src/app/wheeljobs';
import type { WheelBoard } from '../../src/app/wheelsheet';
import { fireIfc, type FireThing } from './firehouse';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
interface Site {
  o: Opened;
  host: CutHost;
  counted: Counted;
  site: WheelSite;
}
type Hole = NonNullable<ThermItem['holes']>[number];
const T = (cls: ThermItem['cls'], ring: ThermItem['ring'], z: number, h: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls, storey: 0, ring, z, h, name: cls, ...more });
const door = (name: string, ring: ThermItem['ring'], more: Partial<Hole> = {}): Hole => ({ cls: 'DOOR', ring, z: 0, h: 2100, name, ...more });
const U = 5000;
/**
 * 폭 2000인 복도(y 0 ~ 2000)의 북쪽에 폭 5000 · 깊이 3000인 방이 나란하다. 들어가는 문 E(1000)는 서쪽 끝. 방의 문 D1 …은 저마다 다르게 막혔고, 복도의 동쪽은 경사로(1/10)로 300 높은 방 9로 이어진다
 */
const ROOMS: { d?: Partial<Hole> & { w?: number }; more?: (x: number) => ThermItem[] }[] = [
  {},
  { d: { w: 740 } },
  // 두 짝 1300의 한 짝, 문틀의 밑틀 30
  { d: { w: 1300, op: 'DOUBLE_DOOR_SINGLE_SWING' } },
  { d: { sill: 30 } },
  // 마감 50이 깔린 방, 붙박이가 깊이를 1000만 남긴 방
  { more: (x) => [T('COVERING', box(x, 2200, U - 200, 3000), 0, 50, { name: '마감', pt: 'FLOORING' })] },
  { more: (x) => [T('SANITARYTERMINAL', box(x, 3200, U - 200, 2000), 0, 800, { name: '붙박이' })] },
  // 문은 되는데 방을 가른 기둥의 곁이 600이다. 좁은 문이고 밑틀도 높은 방
  { more: (x) => [T('COLUMN', box(x + 2200, 2800, 300, 2400), 0, 2700, { name: '기둥' }), T('SANITARYTERMINAL', box(x, 3400, 2200, 1800), 0, 800, { name: '붙박이' })] },
  { d: { w: 700, sill: 30 } },
];
const long = ROOMS.length * U;
const house = (): ThermItem[] => [
  T('SLAB', box(-200, -200, long + 200, 5600), -200, 200, { name: '판' }), T('WALL', box(-200, -200, long + 4000, 200), 0, 3000, { name: '남' }), T('WALL', box(-200, 5200, long + 200, 200), 0, 2700, { name: '북' }),
  T('WALL', box(-200, 0, 200, 5200), 0, 2700, { name: '서', holes: [door('E', box(-200, 500, 200, 1000), { outer: true })] }),
  ...ROOMS.flatMap(({ d: { w = 900, ...d } = {}, more }, i): ThermItem[] => {
    const x = i * U;
    return [
      T('WALL', box(x, 2000, U, 200), 0, 2700, { name: `벽${i + 1}`, holes: [door(`D${i + 1}`, box(x + 600, 2000, w, 200), d)] }), T('WALL', box(x + U - 200, 2200, 200, 3000), 0, 2700, { name: `사이${i + 1}` }),
      T('SPACE', box(x, 2200, U - 200, 3000), 0, 2700, { name: String(i + 1) }), ...(more?.(x) ?? []),
    ];
  }),
  { cls: 'RAMP', storey: 0, ring: [], side: { ring: [[long, 0], [long + 3000, 300], [long + 3000, 100], [long, -200]], from: 0, to: 2000 }, name: '경사로' },
  T('SLAB', box(long + 3000, 0, 3000, 2000), 100, 200, { name: '위' }), T('SPACE', box(long + 3000, 0, 3000, 2000), 300, 2700, { name: '9' }),
];
const SET: WheelSet = { wide: 0.7, turn: 1.4, step: 0.02, slope: 1 / 12, less: 0.05 };
const WANT = ['1 갈 수 있음', '2 갈 수 없음 문의 폭 690', '3 갈 수 없음 문의 폭 600', '4 갈 수 없음 문의 밑틀 30', '5 갈 수 없음 바닥의 턱 50', '6 문까지만 돎 1000', '7 문까지만 돎 1200 좁은 자리 600', '8 갈 수 없음 문의 밑틀 30 + 문의 폭 650', '9 갈 수 없음 경사로의 물매 10%'];

const siteOf = async (items: ThermItem[], opts: ThermOpts = {}, storeys = [{ name: '1층', z: 0 }]): Promise<Site> => {
  const o = await opened(thermIfc({ storeys, items }, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  return { o, host, counted, site: (await wheelSite(host, no, counted))! };
};
const pick = ({ site }: Site, names: readonly string[]): Map<number, boolean> => new Map([...site.doors, ...site.lifts].flatMap((d) => (names.includes(d.name) ? [[d.id, true] as const] : [])));
const solve = async (own: Site, set = SET, names: readonly string[] = ['E']): Promise<WheelsFound> => (await wheelsOf(own.site, set, pick(own, names), no))!;
const boardOf = ({ o }: Site, found: WheelsFound): WheelBoard => ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(wheelsMade(found, o.index));
/** 번호 · 결과 · 돌 수 있는 지름 · 막는 것과 지금의 값 */
const told = (b: WheelBoard): string[] => b.rooms.map(({ room, seen }) => [room.number, b.tables()[0]!.rows.find((r) => r[0] === room.number)![2], seen.turn === undefined ? '' : `돎 ${Math.round(seen.turn * 1e3)}`, seen.bars.map((i) => ((l) => `${b.kind(l.bar)} ${l.bar.kind === 'slope' ? `${Number((l.bar.has * 100).toFixed(1))}%` : Math.round(l.bar.has * 1e3)}`)(b.bars[i]!)).sort().join(' + ')].filter(Boolean).join(' ')).sort();

describe('파일에서', () => {
  let own: Site;
  let found: WheelsFound;
  beforeAll(async () => {
    own = await siteOf(house());
    found = await solve(own);
  });
  it('방마다 갈 수 있는지와, 막는 것과 모자란 값을 말한다. 값이나 들어가는 문이 비면 셈하지 않는다', async () => {
    expect(told(boardOf(own, found))).toEqual(WANT);
    const { less: _, ...some } = SET;
    expect([wheelsMade(await solve(own, some), own.o.index), wheelsMade(await solve(own, SET, []), own.o.index)]).toEqual([{ why: '폭과 지름과 턱과 물매와 문의 폭에서 뺄 값을 넣으면 셈합니다. 앱은 규정의 값을 정하지 않습니다.' }, { why: '들어가는 문을 고르면 셈합니다.' }]);
  });
  it('넣은 값을 바꾸면 갈 수 있는 방이 바뀐다: 두 짝을 다 연 문, 낮은 물매, 폭과 뺄 값', async () => {
    const yes = async (set: WheelSet): Promise<string[]> => told(boardOf(own, await solve(own, set))).filter((l) => l.endsWith('있음')).map((l) => l[0]!);
    expect([await yes({ ...SET, pair: true }), await yes({ ...SET, slope: 0.1, step: 0.05 }), await yes({ ...SET, less: 0.04, turn: 1 })]).toEqual([['1', '3'], ['1', '4', '5', '9'], ['1', '2', '6', '7']]);
  });
  it('표와 평면과 CSV와 이슈가 같은 것을 말하고, 넣은 값은 틀에 남는다', () => {
    const board = boardOf(own, found);
    const [rooms, bars] = board.tables();
    expect([board.counts.only, bars!.rows.find((r) => r[2] === '문의 폭' && r[6] === 'D2')!.slice(2), rooms!.rows.find((r) => r[0] === '8')!.slice(2)]).toEqual([6, ['문의 폭', '690 mm', '700 mm', '10 mm', 'D2', '2'], ['갈 수 없음', '', expect.stringMatching(/^B\d \+ B\d$/), '모두 고쳐야 함']]);
    const [page] = toEnd(board.lay(LOSS_PEN, { w: board.width(LOSS_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    expect([board.bars.filter((b) => !texts.includes(b.no)), page!.fills!.some((f) => f.mat === '바퀴가 닿는 바닥'), page!.signs!.filter((s) => s.bold).flatMap((s) => s.lines).length]).toEqual([[], true, board.bars.length + 1]);
    const csv = board.csv();
    const slope = csv.find((r) => r[8] === '경사로의 물매')!;
    expect([csv.every((r) => r.length === csv[0]!.length), slope.slice(8, 16), csv.filter((r) => r[0] === '방').length]).toEqual([true, ['경사로의 물매', '경사로', null, 10, null, 8.333, null, 1.667], ROOMS.length + 1]);
    const issue = wheelIssues(board, new Map(own.site.doors.map((d) => [d.id, 'g'])), [0, 0, 0]).find((i) => i.title.includes('D2'))!;
    expect([issue.title, issue.description, issue.guid]).toEqual(['바퀴로 갈 수 있는 길 · 문의 폭 · D2 · 1층', '지금 690 mm · 넣은 값 700 mm · 모자라는 값 10 mm\n이것만 고치면 되는 방: 2\nGlobalId g', 'g']);
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['wheels'], ticks: [], wheel: { ...SET, step: 0, wide: 0.1, pair: 'x' } })).toMatchObject({ tables: ['wheels'], wheel: { turn: 1.4, step: 0, slope: 1 / 12, less: 0.05 } });
  });
  it('돌린 피트 파일을 먼 자리에 놓아도 같고, 앞 판과 견주면 방의 결과가 바뀐 것을 적는다', async () => {
    const far = await siteOf(house().map((i) => (i.name === '벽2' ? { ...i, holes: [door('D2', box(U + 600, 2000, 900, 200))] } : i)), { turn: 17, unit: 'ft', at: [350_000, 120_000, 30_000] });
    expect(told(boardOf(far, await solve(far)))).toEqual(WANT.map((l) => (l[0] === '2' ? '2 갈 수 있음' : l)));
    for (const s of [own, far]) [s.counted.wheelSet, s.counted.wheelPicks] = [SET, pick(s, ['E'])];
    const got = (await compareTable('wheels', own.host, own.counted, { counted: far.counted, host: far.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, own.o.index.lengthUnit, no))!;
    expect(got.changes[0]!.how).toBe('1층 · 2: 갈 수 있음 → 갈 수 없음, 문의 폭 690 mm');
  });
});

it('엘리베이터는 고른 것만 타고, 층마다의 문과 칸의 크기를 본다. 바닥이 그려지지 않은 방은 모르는 것이고, 밖의 땅이 낮으면 들어가는 문의 턱이다', async () => {
  const tower = (cab: number, yard?: number): ThermItem[] => [0, 3000].flatMap((z, i): ThermItem[] => [
    T('SLAB', box(-200, -200, 5400, 3400), z - 200, 200), T('SPACE', box(0, 0, 5000, 3000), z, 2700, { name: `${i + 1}01` }), T('WALL', box(-200, -200, 5400, 200), z, 2700, { holes: i ? [] : [door('E', box(1000, -200, 1000, 200))] }),
    T('WALL', box(5000, 0, 200, 3000), z, 2700, { holes: [door(`L${i + 1}`, box(5000, 1000, 200, i ? 700 : 900), { z })] }),
  ]).concat(T('TRANSPORTELEMENT', box(5250, 700, cab, 1500), 0, 2200, { name: '승강기', pt: 'ELEVATOR' }), T('SPACE', box(-5000, 0, 4000, 3000), 0, 2700, { name: '바닥 없음' }), ...(yard === undefined ? [] : [T('SLAB', box(-200, -4200, 5400, 4000), yard - 200, 200, { name: '마당' })]));
  const own = await siteOf(tower(1200, -100));
  const lines = async (s: Site, set: WheelSet, names: string[]): Promise<string[]> => told(boardOf(s, await solve(s, set, names)));
  const high = { ...SET, step: 0.1, less: 0 };
  expect([await lines(own, high, ['E', '승강기']), await lines(own, { ...high, less: 0.05 }, ['E', '승강기']), await lines(own, high, ['E']), await lines(own, SET, ['E'])]).toEqual([
    ['101 갈 수 있음', '201 갈 수 있음', '바닥 없음 모름'], ['101 갈 수 있음', '201 갈 수 없음 문의 폭 650', '바닥 없음 모름'], ['101 갈 수 있음', '201 갈 수 없음', '바닥 없음 모름'], ['101 갈 수 없음 바닥의 턱 100', '201 갈 수 없음', '바닥 없음 모름'],
  ]);
  const small = await siteOf(tower(600));
  const found = await solve(small, high, ['E', '승강기']);
  expect([told(boardOf(small, found))[1], found.solved!.small.length, found.solved!.level.length]).toEqual(['201 갈 수 없음', 1, 1]);
});

it('형상이 없는 벽이 있는 층은 갈 수 있다고 하지 않는다. 여는 쪽이 적히지 않은 문은 그 자리를 빼면 돌지 못할 때만 모른다고 한다', async () => {
  const things = (more: FireThing[]): FireThing[] => [
    { cls: 'SLAB', storey: 0, name: '판', ring: box(-200, -200, 4400, 3400), z: -200, h: 200 }, { cls: 'SPACE', storey: 0, name: '101', ring: box(0, 0, 4000, 1700), h: 2700 },
    ...([[-200, -200, 4400, 200], [-200, 1700, 4400, 200], [-200, 0, 200, 1700], [4000, 0, 200, 1700]] as const).map(([x, y, w, d], i): FireThing => ({ cls: 'WALL', storey: 0, name: `벽${i}`, ring: box(x, y, w, d), holes: i ? [] : [{ cls: 'DOOR', ring: box(1500, -200, 1000, 200), z: 0, h: 2100, name: 'E' }] })), ...more,
  ];
  const read = async (more: FireThing[], set: WheelSet): Promise<string[]> => {
    const o = await opened(fireIfc([{ name: '1층', z: 0 }], things(more)));
    all.push(o);
    const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    const own: Site = { o, host, counted: new Counted(host), site: (await wheelSite(host, no, new Counted(host)))! };
    const board = boardOf(own, await solve(own, set));
    return board.rooms.map(({ room, seen }) => [room.number, board.tables()[0]!.rows[0]![2], board.why(seen)].filter(Boolean).join(' '));
  };
  expect([await read([], SET), await read([{ cls: 'WALL', storey: 0, name: '빈 벽' }], SET), await read([], { ...SET, swing: true, turn: 1.6 }), await read([], { ...SET, swing: true, turn: 0.7 })]).toEqual([['101 갈 수 있음'], ['101 모름 이 층에 형상이 없는 벽이나 기둥이 있음'], ['101 모름 문이 어느 쪽으로 열리는지 적히지 않음'], ['101 갈 수 있음']]);
});

it('문을 연 폭은 넓은 한 짝에서 뺄 값을 뺀 것이고, 붙박이 짝은 열리지 않는다. 물매는 1/12로도 읽는다', () => {
  const [one, both] = [{ less: 0.05 }, { less: 0.05, pair: true as const }];
  const width = (d: Parameters<typeof openOf>[0], r: Parameters<typeof openOf>[1]): number => ((o) => Math.round((o[1] - o[0]) * 1e3))(openOf(d, r));
  expect([width({ half: 0.45 }, one), width({ half: 0.75, split: 0.6 }, one), width({ half: 0.75, split: 0.6 }, both), width({ half: 0.75, split: 0.4, only: 0 }, both)]).toEqual([850, 850, 1450, 550]);
  expect([ratioOf('1/12'), ratioOf(' 1 : 10 '), ratioOf('8.33'), ratioOf('1/0'), wheelSetOf({ wide: 0.8, step: 0, slope: 2, less: -1, swing: true, base: 1 })]).toEqual([1 / 12, 0.1, undefined, undefined, { wide: 0.8, step: 0, swing: true }]);
});
