/**
 * 바퀴로 갈 수 있는 길(116차 — wheelgauge.ts · wheeljobs.ts · wheelsheet.ts · wheelbook.ts): 표(mm)에서 지은 집을 진짜 모델 워커로 읽고, 방마다 갈 수 있는지와 막는 것과 모자란 값이 손으로 낸 답과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 wheeldesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { Cover } from '../../src/app/planarea';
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
  // 118차: 칸이 작아 못 타는 것과 이어진 데가 없는 것은 까닭이 다르다. 원은 드는데 긴 몸이 들지 않는 칸도 같다
  const why = async (at: Site, set: WheelSet, names: string[]): Promise<string | undefined> => (await solve(at, set, names)).solved!.rooms[1]!.why;
  expect([await why(small, high, ['E', '승강기']), await why(small, high, ['E']), await why(own, { ...high, long: 1.8 }, ['E', '승강기'])]).toEqual(['cabin', 'apart', 'cabin']);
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

describe('긴 몸과 문의 옆과 연 문짝(117차)', () => {
  /** 폭 1000의 두 복도가 직각으로 꺾여 방 B로 가는 집. 지날 수 있는 가장 긴 폭 700의 몸은 모든 각에서 c·cos + d·sin − L·sin·cos ≥ W인 1428이다 */
  const bent = (): ThermItem[] => [
    T('SLAB', box(-5000, -5000, 20000, 18000), -200, 200), T('WALL', box(-200, -200, 3400, 200), 0, 2700), T('WALL', box(-200, 0, 200, 1200), 0, 2700, { holes: [door('E', box(-200, 50, 200, 900), { op: 'SLIDING_TO_LEFT' })] }),
    T('WALL', box(0, 1000, 2000, 200), 0, 2700), T('WALL', box(3000, 0, 200, 4000), 0, 2700), T('WALL', box(1800, 1200, 200, 2800), 0, 2700),
    T('WALL', box(0, 3800, 1800, 200), 0, 2700), T('WALL', box(3200, 3800, 1800, 200), 0, 2700), T('WALL', box(-200, 3800, 200, 3200), 0, 2700), T('WALL', box(5000, 3800, 200, 3200), 0, 2700), T('WALL', box(-200, 7000, 5400, 200), 0, 2700),
    T('SPACE', box(0, 4000, 5000, 3000), 0, 2700, { name: 'B' }),
  ];
  it('몸의 길이를 넣으면 원으로는 가는 모퉁이도 돌지 못하는 것으로 보고, 지나는 길이를 말한다. 짧으면 지난다', async () => {
    const own = await siteOf(bent());
    const set = { ...SET, turn: 1, less: 0 };
    const [none, short, long] = [await solve(own, set), await solve(own, { ...set, long: 1.1 }), await solve(own, { ...set, long: 1.8 })];
    expect([none, short, long].map((f) => f.solved!.rooms[0]!.state)).toEqual(['yes', 'yes', 'no']);
    const [bar] = long.solved!.bars;
    expect([bar!.kind, bar!.need, bar!.has > 1.375 && bar!.has <= 1.428]).toEqual(['corner', 1.8, true]);
    const board = boardOf(own, long);
    // 길이로 막힌 방의 바닥은 닿는 바닥으로 칠하지 않는다(원으로는 닿는다)
    const [x, y] = own.site.world.rooms[0]!.segs.reduce(([p, q], v, i) => (i % 2 ? [p, q + (v * 2) / own.site.world.rooms[0]!.segs.length] : [p + (v * 2) / own.site.world.rooms[0]!.segs.length, q]), [0, 0]);
    expect([short, long].map((f) => f.solved!.floors.some((l) => new Cover(l.reach).has(x!, y!)))).toEqual([true, false]);
    expect([board.told(bar!), board.why(board.rooms[0]!.seen), board.notes().some((l) => l.startsWith('몸의 길이 1800 mm'))]).toEqual([`여기를 지나는 몸의 길이는 적어도 ${Math.round(bar!.has * 1e3)} mm · 넣은 값 1800 mm`, '이것만 고치면 됨', true]);
  });
  it('돌린 피트 파일에서도 긴 몸이 폭이 꼭 맞는 경사로 둘과 그 사이의 짧은 참을 건넌다', async () => {
    const ramp = (x: number, z: number): ThermItem => ({ cls: 'RAMP', storey: 0, ring: [], side: { ring: [[x, z], [x + 3000, z + 300], [x + 3000, z + 100], [x, z - 200]], from: 0, to: 700 }, name: '경사로' });
    const own = await siteOf([
      T('SLAB', box(-200, -200, 4200, 4400), -200, 200), ramp(4000, 0), T('SLAB', box(7000, 0, 700, 700), 100, 200), ramp(7700, 300), T('SLAB', box(10700, -200, 4200, 4400), 400, 200),
      T('WALL', box(4000, -200, 6700, 200), 0, 3300), T('WALL', box(4000, 700, 6700, 200), 0, 3300), T('WALL', box(-200, -200, 4200, 200), 0, 2700, { holes: [door('E', box(1500, -200, 1000, 200), { op: 'SLIDING_TO_LEFT' })] }),
      T('SPACE', box(0, 0, 4000, 4000), 0, 2700, { name: 'A' }), T('SPACE', box(10700, 0, 4000, 4000), 600, 2700, { name: 'B' }),
    ], { turn: 17, unit: 'ft', at: [350_000, 120_000, 30_000] });
    const found = await solve(own, { ...SET, less: 0, slope: 0.11, long: 1.8 });
    expect(found.solved!.rooms.map((r) => r.state)).toEqual(['yes', 'yes']);
  });
  /** 집을 두른 마당 위에, 방으로 적히지 않은 복도(폭 1500)의 북쪽에 방 R. 문 D는 방 쪽으로 열린다. more는 방 안의 물건 */
  const hall = (e: number, op: string | undefined, more: ThermItem[] = [], opens: 'in' | 'out' = 'in'): ThermItem[] => [
    T('SLAB', box(-5000, -8000, 18000, 20000), -200, 200), T('WALL', box(-200, 0, 200, 1500), 0, 2700, { holes: [door('E', box(-200, 200, 200, e), { op: 'SLIDING_TO_LEFT' })] }), T('WALL', box(-200, -200, 8400, 200), 0, 2700, opens === 'out' ? { holes: [door('D', box(3000, -200, 900, 200), op ? { op } : {})] } : {}), T('WALL', box(8000, 0, 200, 1500), 0, 2700),
    T('WALL', box(-200, 1500, 8400, 200), 0, 2700, opens === 'in' ? { holes: [door('D', box(3000, 1500, 900, 200), op ? { op } : {}), door('F', box(6500, 1500, 900, 200), { op: 'SLIDING_TO_LEFT' })] } : { holes: [door('F', box(6500, 1500, 900, 200), { op: 'SLIDING_TO_LEFT' })] }),
    T('WALL', box(-200, 1700, 200, 3000), 0, 2700), T('WALL', box(8000, 1700, 200, 3000), 0, 2700), T('WALL', box(5500, 1700, 200, 3000), 0, 2700), T('WALL', box(-200, 4700, 8400, 200), 0, 2700), T('SPACE', box(0, 1700, 5500, 3000), 0, 2700, { name: 'R' }), T('SPACE', box(5700, 1700, 2300, 3000), 0, 2700, { name: 'S' }),
    ...(opens === 'out' ? [T('WALL', box(1000, -3400, 200, 3200), 0, 2700), T('WALL', box(6000, -3400, 200, 3200), 0, 2700), T('WALL', box(1000, -3600, 5200, 200), 0, 2700), T('SPACE', box(1200, -3400, 4800, 3200), 0, 2700, { name: 'Q' })] : []), ...more,
  ];
  it('당기는 쪽의 손잡이 옆이 넣은 폭만큼 비지 않으면 그 문은 막는 것이다. 여는 쪽을 모르면 모른다고 하고, 양쪽으로 열리면 보지 않는다', async () => {
    const pillar = [T('COLUMN', box(4300, 1800, 300, 300), 0, 2700)];
    const set = { ...SET, turn: 1, side: 0.6, front: 1.2 };
    const lines = async (op: string | undefined): Promise<string[]> => {
      const own = await siteOf(hall(1000, op, pillar));
      return told(boardOf(own, await solve(own, set)));
    };
    expect([await lines('SINGLE_SWING_LEFT'), await lines('SINGLE_SWING_RIGHT'), await lines('DOUBLE_SWING_LEFT'), await lines(undefined)]).toEqual([['R 갈 수 없음 문 옆의 자리 400', 'S 갈 수 있음'], ['R 갈 수 있음', 'S 갈 수 있음'], ['R 갈 수 있음', 'S 갈 수 있음'], ['R 모름', 'S 갈 수 있음']]);
  });
  it('복도로 열어 둔 문짝이 남기는 폭과 그동안 갈 수 없는 방을 말한다. 그 문으로만 가는 방은 세지 않는다', async () => {
    const own = await siteOf(hall(1000, 'SINGLE_SWING_LEFT', [], 'out'));
    const board = boardOf(own, await solve(own));
    expect([told(board), board.leaves.map((l) => [board.door(l.id), Math.round(l.gap! * 1e3), l.rooms.map((r) => r.number)])]).toEqual([['Q 갈 수 있음', 'R 갈 수 없음', 'S 갈 수 있음'], [['D2 D', 600, ['S']]]]);
    expect([board.tables().at(-1)!.rows, board.csv().at(-1)![0]]).toEqual([[['D2 D', '1층', '600 mm', 'S']], '열어 두면 길을 막는 문']);
  });
  it('마당이 집을 두르고 들어가는 문이 방이 아닌 데로 열려도, 좁은 문의 안쪽에서 시작하지 않는다', async () => {
    const own = await siteOf(hall(700, 'SLIDING_TO_LEFT'));
    expect(told(boardOf(own, await solve(own)))).toEqual(['R 갈 수 없음 문의 폭 650', 'S 갈 수 없음 문의 폭 650']);
  });
  it('높이가 1.5 m보다 낮은 문은 지나지 않고, 문의 높이를 막는 것으로 적는다(119차)', async () => {
    const low = async (h: number): Promise<string[]> => ((own) => solve(own).then((f) => told(boardOf(own, f))))(await siteOf(hall(1000, 'SLIDING_TO_LEFT').map((i) => (i.holes ? { ...i, holes: i.holes.map((o) => (o.name === 'E' ? o : { ...o, h })) } : i))));
    expect([await low(1400), await low(1600)]).toEqual([['R 갈 수 없음 문의 높이 1400', 'S 갈 수 없음 문의 높이 1400'], ['R 갈 수 있음', 'S 갈 수 있음']]);
  });
});

it('문을 연 폭은 넓은 한 짝에서 뺄 값을 뺀 것이고, 붙박이 짝은 열리지 않는다. 물매는 1/12로도 읽는다', () => {
  const [one, both] = [{ less: 0.05 }, { less: 0.05, pair: true as const }];
  const width = (d: Parameters<typeof openOf>[0], r: Parameters<typeof openOf>[1]): number => ((o) => Math.round((o[1] - o[0]) * 1e3))(openOf(d, r));
  expect([width({ half: 0.45 }, one), width({ half: 0.75, split: 0.6 }, one), width({ half: 0.75, split: 0.6 }, both), width({ half: 0.75, split: 0.4, only: 0 }, both)]).toEqual([850, 850, 1450, 550]);
  expect([ratioOf('1/12'), ratioOf(' 1 : 10 '), ratioOf('8.33'), ratioOf('1/0'), wheelSetOf({ wide: 0.8, step: 0, slope: 2, less: -1, swing: true, base: 1 })]).toEqual([1 / 12, 0.1, undefined, undefined, { wide: 0.8, step: 0, swing: true }]);
});

it('두 짝 문의 닫힌 짝과 그 곁의 다른 문의 모서리 사이를 좁은 데로 하나 더 세지 않는다(124차)', async () => {
  const T_ = (cls: ThermItem['cls'], ring: ThermItem['ring'], z: number, h: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls, storey: 0, ring, z, h, name: cls, ...more });
  const two = (name: string, ring: ThermItem['ring']): NonNullable<ThermItem['holes']>[number] => ({ cls: 'DOOR', ring, z: 0, h: 2100, name, op: 'DOUBLE_DOOR_SINGLE_SWING' });
  const own = await siteOf([
    T_('SLAB', box(0, 0, 5050, 1300), -200, 200), T_('SLAB', box(0, 1500, 5050, 3850), -260, 200), T_('WALL', box(0, -200, 5250, 200), -100, 3200), T_('WALL', box(0, 5350, 5050, 200), -160, 3200), T_('WALL', box(-200, 1500, 200, 3850), -160, 3200), T_('WALL', box(5050, 0, 200, 5550), -160, 3200),
    T_('WALL', box(0, 1300, 5050, 200), -160, 3200, { holes: [two('D', box(550, 1300, 1500, 200))] }), T_('WALL', box(-200, -200, 200, 1700), -100, 3200, { holes: [two('E', box(-200, 100, 200, 1100))] }), T_('SPACE', box(0, 1500, 5050, 3850), -60, 2700, { name: '100' }),
  ]);
  // 문 E의 한 짝은 510, 문 D의 한 짝은 710이고 바닥이 60 낮다. 앞에서는 「좁은 데 888」이 더 있었다
  expect(told(boardOf(own, await solve(own, { wide: 0.9, turn: 1.8, step: 0, slope: 0.1, less: 0.04 })))).toEqual([expect.stringMatching(/^100 (?!.*888)(?=.*510)(?=.*710)(?=.*60)/)]);
});

it('돌린 건물에서 내려가는 경사로 곁의 문의 턱을 둘로 나눠, 다른 데를 고쳐도 된다고 하지 않는다(136차)', async () => {
  // 경사로는 0.5 m 밑까지 3.5 m: 그 줄이 문(x 800 ~ 2600)의 가운데를 지나며 바닥의 가를 나눴다
  const own = await siteOf([
    T('SLAB', box(0, 0, 4950, 2200), -200, 200), T('SLAB', box(0, 2400, 4950, 3800), -260, 200), T('WALL', box(0, 2200, 4950, 200), -160, 3200, { holes: [door('D', box(800, 2200, 1800, 200), { op: 'DOUBLE_DOOR_SLIDING' })] }), T('WALL', box(-200, -200, 5150, 200), -100, 3200), T('WALL', box(0, 6200, 4950, 200), -160, 3200),
    T('WALL', box(-100, 2400, 100, 3800), -160, 3200), T('WALL', box(4950, 2400, 100, 3800), -160, 3200), T('WALL', box(-200, -200, 200, 2600), -100, 3200, { holes: [door('E', box(-200, 510, 200, 1180))] }), T('SPACE', box(0, 2400, 4950, 3800), -60, 2700, { name: '101' }),
    { cls: 'RAMP', storey: 0, ring: [], side: { ring: [[4950, 0], [8100, -450], [8100, -650], [4950, -200]], from: 0, to: 2200 }, name: '경사로' },
  ], { turn: 27 });
  const { solved } = await solve(own, { wide: 0.8, turn: 1.8, step: 0.02, slope: 0.125, less: 0.08 });
  expect([solved!.bars.map((b) => [b.kind, Math.round(Math.hypot(b.line[1][0] - b.line[0][0], b.line[1][1] - b.line[0][1]) * 1e3)]), solved!.rooms.map((r) => [r.state, r.other])]).toEqual([[['step', 1800]], [['no', 0]]]);
});
