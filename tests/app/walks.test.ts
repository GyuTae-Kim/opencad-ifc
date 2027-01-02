/**
 * 나가는 길(96차 — walkmath.ts · walkjobs.ts · walkbook.ts · walksheet.ts · walkmarks.ts): 방마다 가장 먼 자리에서 밖이나 계단까지의 거리와, 지나는 문과 길의 가장 좁은 폭. 답은 표(mm)에서 손으로 셈한 것이다.
 * 여러 꼴의 집을 멀리 떨어뜨려 놓은 한 파일을 나눠 쓴다. 창은 planmore.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExpressId } from '../../src/contracts';
import { Counted, sheetPicks, type CutHost } from '../../src/app/cutjobs';
import { planDxf } from '../../src/app/dxf';
import { loopsIn, segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { drive } from '../../src/app/sheetset';
import { Shelf, type Box } from '../../src/app/shelf';
import { Visibility } from '../../src/app/visibility';
import { overOf, peopleIn, peopleRows, peopleText, walkSetOf } from '../../src/app/walkbook';
import { walkIssues, walksMade } from '../../src/app/walkdlg';
import { walkOut, type WalkAsk, type WalkRoom, type WalksFound, type WalkSite, type Way } from '../../src/app/walkjobs';
import { farthest, Field, necksIn, shrunk, Sight, spread, Web, type Spot } from '../../src/app/walkmath';
import { exitName, gateText, WALK_PEN, wayArt, type WayRoom } from '../../src/app/walksheet';
import { opened, type Opened } from './modelcheck';
import { box, wall, walkIfc, type Hole, type Level, type P2, type Thing } from './walkhouse';

const H = Math.hypot;

it('벽에서 띄운 바닥은 튀어나온 귀에서 두 벽을 모두 띄우고, 가장 먼 자리는 귀가 아니라 두 목적지의 사이일 수 있다', () => {
  // ㄱ자: 6 × 4에서 오른쪽 위 3 × 2를 뺀 것
  const ring = [0, 0, 6, 0, 6, 2, 3, 2, 3, 4, 0, 4];
  const thin = new Sight(loopsIn(toEnd(shrunk(segsOf(ring), [ring], 0.5))!));
  expect(thin.edges.length / 4).toBe(6);
  expect([thin.has(2.5, 2), thin.has(2.6, 2), thin.has(2.6, 1.5), thin.sees([0.5, 3.5], [5.5, 1.5])]).toEqual([true, false, true, false]);
  const room = [[0, 0, 10, 0, 10, 4, 0, 4]];
  const sight = new Sight(room);
  const spots: Spot[] = [2, 6].map((x, goal) => ({ at: [x, 0], area: 0, to: [], goal }));
  const field = new Field(sight, 0, spots, toEnd(spread(new Web([sight], spots))));
  // 오른쪽 위 귀까지 √(4² + 4²)보다 먼 데가 없다. 목적지를 9에 두면 두 목적지의 가운데 5.5의 벽면이 가장 멀다
  expect(toEnd(farthest(field, room))!.long).toBeCloseTo(H(4, 4), 6);
  const wide: Spot[] = [2, 9].map((x, goal) => ({ at: [x, 0], area: 0, to: [], goal }));
  const far = toEnd(farthest(new Field(sight, 0, wide, toEnd(spread(new Web([sight], wide)))), room))!;
  expect(Math.abs(far.long - H(3.5, 4))).toBeLessThan(3e-4);
  expect([far.at[1], Math.abs(far.at[0] - 5.5) < 0.05]).toEqual([4, true]);
  // 기둥과 벽 사이: 기둥의 귀에서 벽까지가 아니라 마주 보는 면 사이는 두 귀가 다 가장 가깝다
  expect([...new Set(toEnd(necksIn(new Sight([[0, 0, 10, 0, 10, 4, 0, 4], [4, 1, 4, 2, 5, 2, 5, 1]]), 1.5)).map((n) => n.w))]).toEqual([1]);
  // 벽면(y 0)의 끝에서 0.5 m 튀어나온 벽(5 ~ 6)을 지나 벽면으로 돌아온 귀까지: 두 벽면이 0.6 mm 어긋나 줄이 벽면과 거의 나란해도 튀어나온 벽을 뚫고 보지 않는다(123차)
  const jut = new Sight([[0, 0, 5, 0, 5, 0.5, 6, 0.5, 6, -6e-4, 8, -6e-4, 8, 3, 0, 3]]);
  expect([jut.sees([0, 0], [6, -6e-4]), jut.sees([0, 0], [5, 0]), jut.sees([0, 0.6], [8, 0.6])]).toEqual([false, true, true]);
});

/** 10 × 6 m 집: 남쪽에 바깥 문(x = 9000), 가운데 벽(x = 5000)에 안의 문(y = 5000). 방 둘은 벽면까지 */
const D = (more: Partial<Hole> = {}): Hole => ({ at: [5000, 5000], turn: 90, w: 900, ...more });
const OUT = (more: Partial<Hole> = {}): Hole => ({ at: [9000, 0], w: 1000, outer: true, ...more });
interface Plot { holes?: Hole[]; mid?: Hole[]; more?: Thing[]; o?: number; bare?: true }
const plot = (i: number, { holes = [OUT()], mid = [D()], more = [], o = 0, bare }: Plot): Pick<Level, 'rooms' | 'things'> => {
  const dy = i * 20_000;
  const up = (p: readonly P2[]): P2[] => p.map(([x, y]) => [x, y + dy]);
  const lift = (l: readonly Hole[]): Hole[] => l.map((h) => ({ ...h, at: [h.at[0], h.at[1] + dy] }));
  const walls: Thing[] = [{ ring: wall([-100, 0], [10100, 0]), holes }, { ring: wall([-100, 6000], [10100, 6000]) }, { ring: wall([0, 0], [0, 6000]) }, { ring: wall([10000, 0], [10000, 6000]) }, { ring: wall([5000, 0], [5000, 6000]), holes: mid }];
  return {
    rooms: [{ ring: up(box(100 - o, 100 - o, 4800 + 2 * o, 5800 + 2 * o)), no: `${i}01` }, ...(bare ? [] : [{ ring: up(box(5100 - o, 100 - o, 4800 + 2 * o, 5800 + 2 * o)), no: `${i}02` }])],
    things: [...walls, ...more].map((t) => ({ ...t, ring: up(t.ring!), ...(t.holes ? { holes: lift(t.holes) } : {}) })),
  };
};
/** 왼쪽 방의 왼쪽 아래 귀에서 안의 문과 바깥 문까지, 오른쪽 방의 왼쪽 위 귀에서 바깥 문까지(m) */
const left = (d = 0): number => (H(4800 - 2 * d, 4900 - d) + 200 + 2 * d + H(3900 - d, 4900 - d) + 100 + d) / 1e3;
const right = (d = 0): number => (H(3900 - d, 5800 - 2 * d) + 100 + d) / 1e3;
const table: Thing = { cls: 'FURNISHINGELEMENT', ring: box(6000, 2000, 2500, 1000), h: 700 };
const PLOTS: Plot[] = [
  {},
  // 테두리가 벽의 가운데, 문턱, 문짝이 한쪽 면에 붙은 미닫이, 적히지 않은 바깥 문
  { o: 100, holes: [OUT({ outer: undefined })], mid: [D({ off: 120, op: 'SLIDING_TO_LEFT' })], more: [{ cls: 'BUILDINGELEMENTPROXY', ring: box(4900, 4550, 200, 900), h: 60 }] },
  // 문 없는 통로와, 사람이 지나지 못하는 틈
  { mid: [D({ bare: true }), D({ at: [5000, 1000], w: 300, bare: true })] },
  { mid: [] },
  // 비상구가 아니라고 적힘
  { holes: [OUT({ exit: false })] },
  { more: [table] },
  // 머리가 닿는 통로와, 바닥까지 내려온 창이 막은 통로
  { mid: [D({ h: 1700, bare: true }), D({ at: [5000, 2000], w: 1500, bare: true })], more: [{ cls: 'WINDOW', ring: box(4950, 1250, 100, 1500), h: 2100 }] },
  // 폭이 문과 거의 같은 복도의 끝에 있는 문: 양옆이 다 직각인 벽이다
  { holes: [], mid: [], bare: true, more: [{ ring: wall([5100, 5000], [10000, 5000]) }] },
];
const none: WalkAsk = { off: 0, furniture: false, picked: new Map() };

it('표의 그림에서 거리의 글은 곁이 다른 길로 막혀 있으면 막히지 않은 데까지 물러난다', () => {
  const said = new Shelf<Box>();
  // 동그라미의 위아래로 4 m까지 0.5 m마다 지나는 다른 길들(글의 높이 1 m)
  for (let y = -4; y <= 4; y += 0.5) said.add([-30, y, 30, y], [-30, y, 30, y]);
  const { x, y, width, height } = wayArt({ points: [[0, 0], [0, -20]] } as Way, (p) => p, '101 4.93 m', 1, WALK_PEN, { said, words: new Shelf<Box>(), leads: new Shelf<Box>(), hard: new Shelf<Box>(), area: [-30, -30, 30, 30] }, 1 as ExpressId).signs[0]!.texts[0]!;
  expect([Math.abs(y) - height / 2 > 4, Math.abs(x) + width! / 2 < 30]).toEqual([true, true]);
});

it('멀리 물러난 글은 가는 지시선으로 자리에 잇고, 옆의 글과 틈을 둔다(97차)', () => {
  const set = (): WayRoom => ({ said: new Shelf<Box>(), words: new Shelf<Box>(), leads: new Shelf<Box>(), hard: new Shelf<Box>(), area: [-30, -30, 30, 30] });
  const draw = (x: number, room: WayRoom) => wayArt({ points: [[x, 0], [x, -20]] } as Way, (p) => p, '101 4.93 m', 1, WALK_PEN, room, 1 as ExpressId);
  const boxOf_ = ({ signs }: ReturnType<typeof draw>): Box => ((t) => [t.x - t.width! / 2, t.y - 0.6, t.x + t.width! / 2, t.y + 0.6] as Box)(signs[0]!.texts[0]!);
  // 가까이 놓인 글에는 지시선이 없다
  const near = set();
  const one = draw(0, near);
  expect([one.signs.length, one.fits]).toEqual([1, true]);
  // 바로 옆의 자리: 글의 높이의 0.6배보다 가까이 붙지 않는다
  const [a, b] = [boxOf_(one), boxOf_(draw(3, near))];
  expect(a[1] >= b[3] || a[3] <= b[1] || Math.max(b[0] - a[2], a[0] - b[2]) >= 0.6 - 1e-9).toBe(true);
  // 위아래가 다른 길로 막히면 물러나고, 얇은 선이 동그라미의 가에서 글의 네모까지 간다
  const far = set();
  for (let y = -4; y <= 4; y += 0.5) far.said.add([-30, y, 30, y], [-30, y, 30, y]);
  const two = draw(0, far);
  const [x0, y0, x1, y1] = two.signs[1]!.lines[0]!.points as Box;
  const own = boxOf_(two);
  expect([two.signs.length, two.signs[1]!.bold, Math.abs(Math.hypot(x0, y0) - 0.35) < 1e-9, x1 >= own[0] - 1e-9 && x1 <= own[2] + 1e-9 && y1 >= own[1] - 1e-9 && y1 <= own[3] + 1e-9]).toEqual([2, undefined, true, true]);
});

it.each<[string, boolean]>([['방으로 그린 복도(101차 검토)', true], ['방을 그리지 않고 바닥판만 있는 복도(110차 검토)', false]])('문과 폭이 비슷한 복도의 끝에서, 복도의 옆벽이 가까운 방의 문에서 끊겨도 그 벽을 문틀로 보지 않는다: %s', async (_, drawn) => {
  // 폭 950인 복도의 서쪽 끝에 폭 900인 바깥 문. 남쪽 방의 문이 x = 420에서 옆벽을 끊는다
  const things: Thing[] = [
    { ring: wall([0, 0], [0, 4200]), holes: [{ at: [0, 3575], turn: 90, w: 900, outer: true }] }, { ring: wall([6000, 0], [6000, 4200]) }, { ring: wall([-100, 0], [6100, 0]) },
    { ring: wall([0, 3050], [6000, 3050], 100), holes: [{ at: [870, 3050], w: 900 }] }, { ring: wall([0, 4100], [6000, 4100], 100) },
    ...(drawn ? [] : [{ cls: 'SLAB', ring: box(-100, -100, 6200, 4300), z: -200, h: 200 }]),
  ];
  const o = await opened(walkIfc([{ name: '1층', z: 0, rooms: [...(drawn ? [{ ring: box(100, 3100, 5800, 950), no: '복도' }] : []), { ring: box(100, 100, 5800, 2900), no: '방' }], things }]));
  try {
    const found = toEnd(walkOut((await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).walks(() => false))!, none));
    const way = (no: string) => found.rooms.find((r) => r.room.fact.number === no)!.first!;
    const near = (v: number): number => Math.round(v * 1e4) / 1e4;
    // 방의 동남쪽 귀에서 안의 문을 곧게 지나 문까지. 전에는 방이 없는 복도에서 0.16 m 짧고 바깥 문을 한 번 더 지났다
    expect([near(way('방').long), way('방').doors.length]).toEqual([near(H(5.03, 2.9) + 0.1 + H(0.77, 0.475) + 0.1), 2]);
    if (!drawn) return;
    const hall = way('복도');
    // 동쪽 귀에서 문의 안쪽 가운데까지, 이어서 벽 두께의 반. 전에는 끊긴 데까지를 문틀로 보아 0.16 m 짧고 문을 한 번 더 지났다
    expect([Math.round(hall.long * 1e4) / 1e4, hall.doors.length]).toEqual([Math.round((H(5.8, 0.475) + 0.1) * 1e4) / 1e4, 1]);
  } finally {
    o.c.dispose();
  }
});

describe('파일에서', () => {
  let o: Opened;
  let host: CutHost;
  let counted: Counted;
  let site: WalkSite;
  let found: WalksFound;
  const STAIRS: Level['stairs'] = [{ at: [6000, 2200], dir: 0, n: 11, rise: 3000 / 11, going: 280, wide: 1200 }];
  beforeAll(async () => {
    const plots = PLOTS.map((p, i) => plot(i, p));
    // 여덟째: 오른쪽 위의 좁은 복도(폭 900)와 그 동쪽 끝의 문
    plots[7]!.rooms = [...plots[7]!.rooms!, { ring: box(5100, 145_100, 4800, 800), no: '702' }];
    plots[7]!.things = plots[7]!.things!.map((t, i) => (i === 3 ? { ...t, holes: [{ at: [10_000, 145_500], turn: 90, w: 780 }] } : t));
    const upper = plot(9, { mid: [D()], more: [{ cls: 'SLAB', ring: box(-100, -100, 10_200, 6200), voids: [box(6000, 181_000, 2800, 1200)], z: -200, h: 200 }] });
    const lower = plot(9, {});
    o = await opened(walkIfc([
      { name: '1층', z: 0, rooms: [...plots, lower].flatMap((p) => p.rooms!), things: [...plots, lower].flatMap((p) => p.things!), stairs: [{ ...STAIRS[0]!, at: [6000, 182_200] }] },
      { name: '2층', z: 3000, rooms: upper.rooms!.map((r) => ({ ...r, no: `2층 ${r.no}` })), things: upper.things! },
    ], { turn: 25, at: [40_000, -70_000, 0] }));
    host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    counted = new Counted(host);
    site = (await counted.walks(() => false))!;
    found = toEnd(walkOut(site, none));
  });
  afterAll(() => o.c.dispose());
  const of = (no: string, all = found): WalkRoom => all.rooms.find((r) => r.room.fact.number === no)!;
  const far = (no: string, all = found): number | string => ((r) => (r.first ? Math.round(r.first.long * 1e4) / 1e4 : r.why!))(of(no, all));
  const m = (v: number): number => Math.round(v * 1e4) / 1e4;

  it('거리가 손셈과 같고, 이어지지 않은 방은 까닭을 말한다', () => {
    const through = (H(4800, 4450) + 200 + H(3900, 4450) + 100) / 1e3;
    expect(Object.fromEntries(['001', '002', '101', '102', '201', '202', '301', '302', '401', '402', '501', '601', '602', '701', '702'].map((no) => [no, far(no)]))).toEqual({
      '001': m(left()), '002': m(right()), '101': m(left()), '102': m(right()), '201': m(through), '202': m(right()), '301': 'shut', '302': m(right()), '401': 'cut', '402': 'cut', '501': m(left()), '601': 'shut', '602': m(right()), '701': 'shut', '702': m((H(4800, 400) + 100) / 1e3),
    });
    // 지나는 문과 가장 좁은 데
    expect([of('001').first!.doors.map((d) => m(d.w)), of('201').first!.doors.map((d) => m(d.w)), m(of('201').first!.neck!.w), m(of('702').first!.neck!.w)]).toEqual([[0.9, 1], [1], 0.9, 0.8]);
  });

  it('띄운 거리만큼 귀에서 떨어지고, 그만큼 띄울 수 없는 방은 줄인 값을 말한다. 가구는 고를 때만 피한다', () => {
    const wide = toEnd(walkOut(site, { ...none, off: 0.3, furniture: true }));
    const close = (no: string, all: WalksFound, v: number): boolean => Math.abs(of(no, all).first!.long - v) < 5e-4;
    expect([close('001', wide, left(300)), close('002', wide, right(300)), of('001', wide).tight, far('502')]).toEqual([true, true, undefined, m(right())]);
    // 식탁의 오른쪽 위 귀를 돈다
    expect(far('502', toEnd(walkOut(site, { ...none, furniture: true })))).toBe(m((H(3400, 2900) + H(500, 2900) + 100) / 1e3));
    const most = toEnd(walkOut(site, { ...none, off: 0.6 }));
    expect([of('702', most).tight, of('002', most).tight, close('702', most, (H(4200, 100) + 300 + 100) / 1e3)]).toEqual([0.3, undefined, true]);
  });

  it('위층에서는 내려가는 계단까지이고 바깥 문은 쓰지 않는다. 켜고 끄면 그대로 따른다', () => {
    const kinds = (all: WalksFound): string[] => all.gates.filter((g) => g.no !== 'inner').map((g) => g.yes ?? g.no!).sort();
    expect(kinds(found)).toEqual(['denied', ...Array.from({ length: 6 }, () => 'outer'), 'shape', 'shape', 'stair', 'upper']);
    // 뚫린 데의 귀(8800, 2200)를 돌아 마지막 단의 앞 끝(8800, 1600)으로
    expect([of('2층 902').first!.gate.mark, far('2층 902')]).toEqual(['ST1', m((H(3700, 3700) + 600) / 1e3)]);
    const [balcony, stair] = [found.gates.find((g) => g.no === 'upper')!.id, found.gates.find((g) => g.yes === 'stair')!.id];
    const other = toEnd(walkOut(site, { ...none, picked: new Map([[balcony, true], [stair, false]]) }));
    expect([kinds(other).filter((k) => /picked|dropped/.test(k)), of('2층 902', other).first!.gate.yes]).toEqual([['dropped', 'picked'], 'picked']);
    // 번호는 낮은 층부터 자리의 차례다. 켠 것은 끝에 잇고, 꺼도 나머지의 번호는 그대로다
    const nths = (all: WalksFound): string[] => all.gates.flatMap((g) => (g.nth ? [`${g.nth} ${g.id}`] : [])).sort((a, b) => parseInt(a) - parseInt(b));
    const told = nths(found);
    expect([told.map((t) => parseInt(t)), told.at(-1), nths(other)]).toEqual([told.map((_, i) => i + 1), `${told.length} ${stair}`, [...told, `${told.length + 1} ${balcony}`]]);
    expect(new Set(found.gates.filter((g) => g.nth).map(gateText)).size).toBe(told.length);
  });

  it('앞 판에 없던 문이 끼어 번호가 밀려도, 그 문을 쓰는 방만 달라진 것이다', async () => {
    const first = found.gates.find((g) => g.nth === 1)!;
    const users = found.rooms.filter((r) => r.first?.gate === first).map((r) => r.room.id);
    const past = { ...site, prints: new Map(), doors: site.doors.filter((d) => d.id !== first.id) };
    const same = new Map([...site.rooms.map((r) => r.room.id), ...site.doors.map((d) => d.id), ...site.stairs.map((s) => s.id)].map((id) => [id, id]));
    const rev = { host, counted: { walks: async () => past }, pairs: same, changed: { any: { now: new Map() } } } as unknown as Revision;
    const { changes } = (await compareTable('walks', host, counted, rev, o.index.lengthUnit, () => false))!;
    const said = changes.flatMap((c) => c.how.split(' · '));
    expect([users.length > 0, said.length, said.every((t) => t.endsWith(gateText(first)))]).toEqual([true, users.length, true]);
  });

  it('한계를 넘은 방을 먼저 적고, 평면에도 같은 거리를 적는다', async () => {
    const set = walkSetOf({ long: 13, door: 0.95, neck: -1, off: 'x' });
    expect([set, overOf(of('001'), set), overOf(of('002'), set), overOf(of('301'), set)]).toEqual([{ long: 13, door: 0.95 }, ['long', 'door'], [], []]);
    const made = walksMade(found, o.index.lengthUnit, set);
    if ('why' in made) throw new Error(made.why);
    const csv = made.board.csv();
    expect([csv.length, csv[1]!.at(-1), csv.find((r) => r[2] === '301')!.slice(4, 6), csv.find((r) => r[2] === '002')!.slice(4, 7)]).toEqual([found.rooms.length + 1, '한계를 넘음: 거리, 문의 폭 · 나가는 데가 하나뿐', [null, ''], [7089.3, gateText(of('002').first!.gate), '바깥 문으로 적힘(IsExternal)']]);
    const pages = (await drive(made.board.lay(WALK_PEN, { w: made.board.width(WALK_PEN), h: Infinity }), () => false))!;
    expect([...new Set(pages[0]!.cells!.map((c) => c.key.replace(' (이어서)', '')))]).toEqual(['한계를 넘은 방', '1층', '2층']);
    counted.walkSet = set;
    const { picks } = sheetPicks(host, { planned: null, narrow: false, turn: 0, grids: () => [] }, null, false, counted);
    const d = (await picks[1]!.draw(false, () => false, false, false, false, false, false, false, true, true))!;
    const { plan, counts } = d.dress(false);
    expect([counts.ways, counts.stairs]).toEqual([{ said: 2, tight: 0, unseen: 0 }, { said: 0, tight: 0, unseen: 0 }]);
    const words = plan.signs!.filter((s) => s.bold).flatMap((s) => s.texts.map((t) => t.text));
    expect(words).toContain(made.board.far(of('2층 902').first!.long));
    // 평면의 나가는 데의 이름도 표와 같다
    expect(plan.signs!.flatMap((s) => s.texts.map((t) => t.text)).filter((t) => t.startsWith('나감'))).toEqual([exitName(of('2층 902').first!.gate)]);
    expect(planDxf(plan, 1e-3)).toContain('A-EGRS-IDEN');
    // 틀에는 값만 담는다
    expect(formOf({ name: '가', plans: 'all', sides: [], cuts: [], tables: ['walks'], ticks: ['ways', 'stairs'], walk: { ...set, junk: 1 } })).toMatchObject({ tables: ['walks'], ticks: ['stairs', 'ways'], walk: set });
  });
});

it('마당의 바닥판이 1층 바닥과 이어져 있어도, 외곽선의 밖으로 난 문은 나가는 문이다(119차)', async () => {
  // 방 둘과 그 사이의 문, 남쪽에 적히지 않은 바깥 문과 적힌 바깥 문. 바닥판은 집의 둘레로 5 m씩 더 나간 마당까지 하나다
  const { rooms = [], things = [] } = plot(0, { holes: [OUT({ outer: undefined }), OUT({ at: [4000, 0], name: '둘째' })], more: [{ cls: 'SLAB', ring: box(-5000, -5000, 20_000, 16_000), z: -200, h: 200 }] });
  const o = await opened(walkIfc([{ name: '1층', z: 0, rooms, things }]));
  try {
    const site = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).walks(() => false))!;
    const [found, mm] = [toEnd(walkOut(site, none)), (all: WalksFound) => all.rooms.map((r) => Math.round((r.first?.long ?? 0) * 1e3))];
    const near = Math.round(H(3900, 5800) + 100);
    // 오른쪽 방은 윗벽에서 두 문까지가 같아지는 자리(x = 6064)가 가장 멀다: √(964² + 900²) + 200 + √(900² + 4900²) = √(2936² + 5800²)
    expect([found.gates.map((g) => g.yes ?? g.no).sort(), mm(found)]).toEqual([['inner', 'outer', 'shape'], [near, Math.round(H(2936, 5800) + 100)]]);
    // 잠긴 문을 끄면 그 문으로 나가 마당을 돌아 다른 문의 바깥쪽에 닿지 않는다: 안의 문으로 간다
    const off = toEnd(walkOut(site, { ...none, picked: new Map([[found.gates.find((g) => g.yes === 'shape')!.id, false]]) }));
    expect(mm(off)).toEqual([near, Math.round(H(4800, 4900) + 200 + H(900, 4900) + 100)]);
  } finally {
    o.c.dispose();
  }
});

it('비상구로 적힌 창은 목록에 두되 나가는 데로 저절로 세지 않고, 켜면 거기까지의 거리를 낸다. 드나드는 층을 창으로 정하지 않는다(120차)', async () => {
  // 1층의 바깥 문은 없고 창 셋: 비상구로 적힌 것, 아니라고 적힌 것, 적히지 않은 것. 2층에는 비상구로 적힌 창 하나
  const WIN = (more: Partial<Hole>): Hole => OUT({ win: {}, outer: true, z: 900, h: 1200, ...more });
  const [low, high] = [plot(0, { holes: [WIN({ exit: true }), WIN({ at: [7000, 0], exit: false }), WIN({ at: [2000, 0] })] }), plot(0, { holes: [WIN({ exit: true, z: 600 })] })];
  const o = await opened(walkIfc([{ name: '1층', z: 0, ...low }, { name: '2층', z: 3000, rooms: high.rooms!.map((r) => ({ ...r, no: `2${r.no}` })), things: high.things! }], { unit: 'ft' }));
  try {
    const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    const site = (await new Counted(host).walks(() => false))!;
    const told = (f: WalksFound): string[] => f.rooms.map((r) => `${r.room.fact.number} ${r.first ? Math.round(r.first.long * 1e3) : r.why}`);
    const found = toEnd(walkOut(site, none));
    const panes = found.gates.filter((g) => g.no === 'pane');
    expect([site.doors.length, panes.map((g) => [g.floor, Math.round(g.sill! * 1e3), Math.round(g.wide! * 1e3)]), told(found), found.low]).toEqual([2, [['1층', 900, 1000], ['2층', 600, 1000]], ['001 cut', '002 cut', '2001 cut', '2002 cut'], []]);
    // 켠 층만 이어진다. 먼 거리는 같은 자리의 문과 같다: 오른쪽 방 √(3900² + 5800²) + 100
    const up = toEnd(walkOut(site, { ...none, picked: new Map([[panes[1]!.id, true]]) }));
    const right = Math.round(H(3900, 5800) + 100);
    expect([told(up).map((t, i) => (i === 3 ? t : t.split(' ')[1] === 'cut')), up.gates.find((g) => g.id === panes[1]!.id)]).toEqual([[true, true, false, `2002 ${right}`], expect.objectContaining({ yes: 'picked', nth: 1 })]);
    const made = walksMade(up, o.index.lengthUnit, {});
    if ('why' in made) throw new Error(made.why);
    expect([made.board.counts.panes, made.board.counts.unused, made.notes.some((n) => n.startsWith('비상구로 적힌 창 1개'))]).toEqual([1, 0, true]);
    // 창의 높이 1200을 낮은 문으로 말하지 않는다. 창턱을 넘는 것은 표에 적는다
    const pages = (await drive(made.board.lay(WALK_PEN, { w: made.board.width(WALK_PEN), h: Infinity }), () => false))!;
    expect([up.rooms[3]!.first!.doors.map((d) => [d.id === panes[1]!.id, d.low]), made.board.csv().some((r) => /1\.8 m보다 낮은 문/.test(r.join('|'))), pages.flatMap((p) => p.signs!.flatMap((g) => g.texts.map((t) => t.text))).filter((t) => /창턱/.test(t)).length]).toEqual([[[true, undefined]], false, 2]);
  } finally {
    o.c.dispose();
  }
});

describe('지나갈 수 없는 문과 형상이 없는 벽, 방의 사람 수(119차)', () => {
  let o: Opened;
  let host: CutHost;
  let site: WalkSite;
  let found: WalksFound;
  beforeAll(async () => {
    const plots = [
      // 셔터만 밖으로 난 집, 안의 문이 점검구(600 × 600)인 집, 바닥에서 450 뜬 문만 밖으로 난 집
      plot(0, { holes: [OUT({ op: 'ROLLINGUP' })] }), plot(1, { mid: [D({ w: 600, h: 600 })] }), plot(2, { holes: [OUT({ z: 450, h: 1000 })] }),
      // 안의 문이 1700 높이의 셔터인 집, 가운데 벽에 문도 형상도 없는 집
      plot(3, { mid: [D({ op: 'ROLLINGUP', h: 1700 })] }), plot(4, { mid: [] }),
      // 비상구로 적힌 낮은 문
      plot(5, { holes: [OUT({ h: 1000, exit: true })] }),
    ];
    plots[4]!.things = plots[4]!.things!.map((t, i) => (i === 4 ? { ...t, ghost: true as const } : t));
    o = await opened(walkIfc([{ name: '1층', z: 0, rooms: plots.flatMap((p) => p.rooms!), things: plots.flatMap((p) => p.things!) }], { turn: 25, at: [40_000, -70_000, 0] }));
    host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    site = (await new Counted(host).walks(() => false))!;
    found = toEnd(walkOut(site, none));
  });
  afterAll(() => o.c.dispose());
  const m = (v: number): number => Math.round(v * 1e3) / 1e3;
  const told = (all: WalksFound): string[] => all.rooms.map((r) => [r.room.fact.number, r.first ? m(r.first.long) : r.why, ...(r.first?.doors ?? []).flatMap((d) => [...(d.roll ? ['셔터'] : []), ...(d.low ? [m(d.low)] : [])]), ...(r.maybe ? ['모름'] : [])].join(' '));

  it('셔터와 점검구로 나가지 않고, 형상이 없는 벽이 막았을 수 있는 길은 그렇다고 한다. 사용자가 켜면 나가는 데다', () => {
    const near = m(right());
    expect(told(found)).toEqual(['001 cut', '002 cut', '101 shut', `102 ${near}`, '201 cut', '202 cut', `301 ${m(left())} 셔터 1.7`, `302 ${near}`, `401 ${m((H(8900, 5800) + 100) / 1e3)} 모름`, `402 ${near}`, `501 ${m(left())} 1`, `502 ${near} 1`]);
    expect([found.gates.filter((g) => g.no !== 'inner').map((g) => g.yes ?? g.no).sort(), found.low.map((l) => l.floor), found.ghosts]).toEqual([['exit', 'low', 'outer', 'outer', 'outer', 'roll'], ['1층'], [{ floor: '1층', count: 1 }]]);
    const picked = new Map(found.gates.filter((g) => g.no === 'low' || g.no === 'roll').map((g) => [g.id, true]));
    expect(told(toEnd(walkOut(site, { ...none, picked }))).filter((t) => /^[02]0/.test(t))).toEqual([`001 ${m(left())} 셔터`, `002 ${near} 셔터`, `201 ${m(left())} 1`, `202 ${near} 1`]);
  });

  it('사람 수를 나가는 데마다 모아 폭과 견주고, 함께 가는 거리에도 한계를 두고, 모자란 것을 이슈로 낸다', () => {
    // 방의 넓이는 4.8 × 5.8 = 27.84 m²
    const people = peopleRows('* | 10\n30\t\t0\n102 | | 250');
    if (!Array.isArray(people)) throw new Error(people.why);
    expect([people, peopleRows(peopleText(people)), [['101', 27.84], ['302', 27.84], ['102', 27.84], ['x', 30]].map(([no, a]) => peopleIn(people, { number: no as string, name: '' }, a as number)), peopleIn(undefined, { number: '1', name: '' }, 9)]).toEqual([[{ name: '*', per: 10 }, { name: '30', count: 0 }, { name: '102', count: 250 }], people, [3, 0, 250, 3], undefined]);
    expect(['가', '가 | 0', '가 | 1 | 2', '가 | | 1.5', '* | 2\n* | 3'].map((t) => peopleRows(t))).toEqual([{ line: 1, why: 'cells' }, { line: 1, why: 'number' }, { line: 1, why: 'both' }, { line: 1, why: 'number' }, { line: 2, why: 'twice' }]);
    const set = walkSetOf({ off: 0.5, each: 0.005, alone: 13, people: [...people, { name: '' }, { name: '가', per: -1 }] });
    const all = toEnd(walkOut(site, { ...none, off: 0.5 }));
    const made = walksMade(all, o.index.lengthUnit, set);
    if ('why' in made) throw new Error(made.why);
    // 넓이로 셈한 방은 3명씩, 102는 250명이고 문은 1000이다. 길이 없는 방 다섯에 15명
    const words = made.board.crowds().lines.map((l) => l.words.slice(2));
    expect([...words.slice(0, 4).sort((p, q) => Number(p[1]) - Number(q[1]) || Number(p[2]) - Number(q[2])), ...words.slice(4)]).toEqual([['1000', '1', '250', '1250', '250'], ['1000', '2', '0', '0', ''], ['1000', '2', '6', '30', ''], ['1000', '2', '6', '30', ''], ['-', '5', '15', '-', ''], ['4000', '12', '277', '1385', '']]);
    const by = (no: string): WalkRoom => all.rooms.find((r) => r.room.fact.number === no)!;
    expect([overOf(by('301'), set), overOf(by('302'), set), made.board.csv().find((r) => r[2] === '301')!.slice(-2)]).toEqual([['alone'], [], ['한계를 넘음: 함께 가는 거리 · 나가는 데가 하나뿐 · 띄운 거리의 두 배보다 좁은 문: D5 · 1.8 m보다 낮은 문: D5 (1700) · 말아 올리는 문(셔터)을 지남: D5', 0]]);
    const issues = walkIssues(made.board, all, set, new Map([[by('301').room.id, '0'.repeat(22)]]), [0, 0, 0]);
    // 길이 없는 방 다섯, 함께 가는 거리가 넘은 방 둘, 폭이 모자란 문 하나
    expect([issues.length, issues.filter((i) => i.guid).map((i) => i.title), issues.at(-1)!.title.startsWith('나가는 길 · 사람 수에 견줘 폭이 모자람 · 나감'), issues.at(-1)!.description, issues.every((i) => i.box.length === 6 && i.box.every(Number.isFinite) && i.box[5]! - i.box[2]! < 4)]).toEqual([8, ['나가는 길 · 한계를 넘음: 함께 가는 거리 · 301 · 1층'], true, '사람 수 250 · 폭 1000 · 있어야 하는 폭 1250 · 모자라는 폭 250', true]);
  });
});

it('문으로 가는 길과 형상이 없는 벽의 자리로 가는 길의 길이가 꼭 같은 데가 가장 멀어도, 벽이 막고 있으면 얼마나 먼지 말한다(133차)', async () => {
  // 가운데 벽에 형상이 없다: 나가는 문이 오른쪽 방에만 있는 집과, 두 방에 다 있는 집과 그것을 뒤집은 집
  const plots = [plot(0, { mid: [] }), plot(1, { mid: [], holes: [OUT({ at: [600, 0], w: 800 }), OUT({ at: [7000, 0] })] }), plot(2, { mid: [], holes: [OUT({ at: [3000, 0] }), OUT({ at: [9400, 0], w: 800 })] })];
  for (const p of plots) p.things = p.things!.map((t, i) => (i === 4 ? { ...t, ghost: true as const } : t));
  const o = await opened(walkIfc([{ name: '1층', z: 0, rooms: plots.flatMap((p) => p.rooms!), things: plots.flatMap((p) => p.things!) }], { turn: 25, unit: 'm' }));
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const site = (await new Counted(host).walks(() => false))!;
  o.c.dispose();
  const found = toEnd(walkOut(site, none));
  const by = (no: string, f = found): WalkRoom => f.rooms.find((r) => r.room.fact.number === no)!;
  // 꼭 같은 데: 두 문의 가운데의 위쪽 벽면. 막히면 가운데 벽 곁의 위쪽 귀에서 제 방의 문까지
  const [tie, shut] = [H(3200, 5800) + 100, H(4300, 5800) + 100].map((v) => v / 1e3) as [number, number];
  const off = ['101', '202'].filter((no) => Math.abs(by(no).first!.long - tie) > 1e-3 || Math.abs((by(no).maybe?.long ?? 0) - shut) > 1e-3);
  expect([off, by('101').ways, by('101').maybe!.ways]).toEqual([[], 2, 1]);
  // 막혀도 먼 거리가 같은 방은 나가는 데가 하나로 주는 것만 말한다. 제 문이 없는 방은 나갈 길이 없다. 저만 쓰는 문이 있는 방은 그대로다
  expect([by('102').maybe!.long === by('102').first!.long, by('102').maybe!.ways, by('001').maybe, by('002').maybe]).toEqual([true, 1, {}, undefined]);
  const note = (no: string, long?: number): unknown => ((made) => ('why' in made ? made.why : made.board.csv().find((r) => r[2] === no)!.filter((v) => String(v).includes('벽이')).join()))(walksMade(found, o.index.lengthUnit, long ? { long } : {}));
  const then = '형상이 없는 벽이 문이 아닌 데를 막고 있으면';
  expect([note('001'), note('101', 7)]).toEqual([`나가는 데가 하나뿐 · ${then} 나갈 길이 없음`, `${then} 거리 7.33 m (한계를 넘음), 함께 가는 거리 7.33 m, 나가는 데가 하나뿐`]);
  // 벽에서 띄워도 말한다
  expect(by('101', toEnd(walkOut(site, { ...none, off: 0.3 }))).maybe!.ways).toBe(1);
});
