/**
 * 방마다 창의 넓이와 열리는 넓이(125차 — lightbook.ts · lightjobs.ts · lightsheet.ts · outlooks.ts · ifc/model/windowshare.ts sashWays): 표(mm)에서 지은 집들을 진짜 모델 워커로 읽고, 넓이와 몫과 모자란 넓이가 손으로 낸 답과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 lightdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { doorShare, givenFor, givenIn, joinedIn, type LightSet, lightSetOf, rowFor, shareSaid, wantsIn, wantsText } from '../../src/app/lightbook';
import { lightIssues, lightsMade, lightText } from '../../src/app/lightdlg';
import { areaAbove, opensIn } from '../../src/app/lightjobs';
import type { LightBoard, LightRowOf } from '../../src/app/lightsheet';
import { LOSS_PEN } from '../../src/app/losssheet';
import { segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { openShare, sashWays } from '../../src/ifc/model/windowshare';
import { opened, type Opened } from './modelcheck';
import { box, wall, walkIfc, type Hole, type Level, type Thing } from './walkhouse';

const no = (): boolean => false;
type Room = NonNullable<Level['rooms']>[number];
const SLIDE = ['SLIDINGHORIZONTAL', 'SLIDINGHORIZONTAL'];
/** 북쪽 벽(y + 3100)의 창 */
const win = (x: number, y: number, w: number, h: number, name: string, panels?: readonly string[], more: Partial<Hole> = {}): Hole => ({ at: [x + w / 2, y + 3100], w, h, z: 900, name, ...more, win: { ...(panels ? { panels } : {}), ...more.win } });
/** 안쪽이 w × 3000인 네 벽. 남쪽에는 유리 없는 바깥 문 */
const shell = (y: number, w: number, north: Hole[], more: Thing[] = []): Thing[] => [
  { ring: wall([-200, y - 100], [w + 200, y - 100]), holes: [{ at: [500, y - 100], w: 900, outer: true, glazed: 0.5, op: w === 8000 ? 'DOUBLE_DOOR_SLIDING' : 'SINGLE_SWING_LEFT' }] }, { ring: wall([-200, y + 3100], [w + 200, y + 3100]), holes: north }, { ring: wall([-100, y], [-100, y + 3000]) }, { ring: wall([w + 100, y], [w + 100, y + 3000]) },
  { cls: 'SLAB', ring: box(-200, y - 200, w + 400, 3400), z: -200, h: 200 }, ...more,
];
/** 저마다 20 m 떨어진 집들: 방 번호의 앞 글자가 집이다 */
const PLOTS: Record<string, (y: number) => { rooms: Room[]; things: Thing[] }> = {
  // 바닥 12 m²: 붙박이 1.2, 미닫이 1.2(절반만), 여는 법이 없는 0.6
  A: (y) => ({ rooms: [{ ring: box(0, y, 4000, 3000), no: 'A1', name: '거실' }], things: shell(y, 4000, [win(200, y, 1000, 1200, 'F1', ['FIXEDCASEMENT']), win(1500, y, 1000, 1200, 'S1', SLIDE), win(2800, y, 500, 1200, 'N1')]) }),
  // 두 방에 걸친 창: 왼쪽이 붙박이, 오른쪽이 여닫이. 칸막이는 두께 100
  B: (y) => ({
    rooms: [{ ring: box(0, y, 1950, 3000), no: 'B1', name: '침실' }, { ring: box(2050, y, 1950, 3000), no: 'B2', name: '서재' }],
    things: shell(y, 4000, [win(1000, y, 2000, 1000, 'H1', ['FIXEDCASEMENT', 'SIDEHUNGLEFTHAND'], { win: { seats: ['LEFT', 'RIGHT'], parts: 'DOUBLE_PANEL_VERTICAL', split: [0.5, null, null] } })], [{ ring: box(1950, y, 100, 3000) }]),
  }),
  // 창은 발코니로 났다. 그 너머의 창은 발코니의 것이다
  C: (y) => ({ rooms: [{ ring: box(0, y, 4000, 1700), no: 'C1', name: '침실' }, { ring: box(0, y + 1800, 4000, 1200), no: 'C2', name: '발코니' }], things: shell(y, 4000, [win(500, y, 3000, 1000, 'P2', ['SIDEHUNGLEFTHAND'])], [{ ring: box(0, y + 1700, 4000, 100), holes: [{ at: [2000, y + 1750], w: 1700, h: 1000, z: 900, name: 'P1', win: { panels: ['SIDEHUNGLEFTHAND'] } }] }]) }),
  // 트인 통로로 이어진 거실과 주방, 벽으로 막힌 옆의 주방. 창은 겹창(안팎에 둘)
  D: (y) => ({
    rooms: [{ ring: box(0, y, 3900, 3000), no: 'D1', name: '거실' }, { ring: box(4000, y, 2000, 3000), no: 'D2', name: '주방' }, { ring: box(6100, y, 1900, 3000), no: 'D3', name: '주방' }],
    things: shell(y, 8000, [win(1000, y, 1500, 1000, 'O1', ['SIDEHUNGLEFTHAND']), win(6500, y, 1000, 1000, 'O3', ['TOPHUNG'])], [{ cls: 'WINDOW', ring: box(1000, y + 3020, 1500, 50), z: 900, h: 1000, name: 'O2', win: { panels: SLIDE } }, { ring: box(3900, y, 100, 3000), holes: [{ at: [3950, y + 1500], turn: 90, w: 1200, h: 2100, deep: 400, bare: true }] }, { ring: box(6000, y, 100, 3000) }]),
  }),
  // 천창, 창틀이 있는 창(유리 840 × 1040), 바깥에 덧댄 벽에 막힌 창
  E: (y) => ({
    rooms: [{ ring: box(0, y, 4000, 3000), no: 'E1', name: '다락', h: 2800 }],
    things: [...shell(y, 4000, [win(200, y, 1000, 1200, 'R1', ['SIDEHUNGLEFTHAND'], { win: { rim: 80 } }), win(2500, y, 1000, 1200, 'B1', ['SIDEHUNGLEFTHAND'])], [{ ring: box(2300, y + 3250, 1400, 120) }]), { cls: 'ROOF', ring: box(-200, y - 200, 4400, 3400), voids: [box(1000, y + 800, 800, 1000)], z: 2800, h: 200 }, { cls: 'WINDOW', ring: box(1000, y + 800, 800, 1000), z: 2850, h: 100, name: 'K1', win: { panels: ['PIVOTHORIZONTAL'] } }],
  }),
};
const plots = Object.values(PLOTS).map((of, i) => of(i * 20_000));
const HOUSE: Level[] = [{ name: '1층', z: 0, entrance: true, rooms: plots.flatMap((p) => p.rooms), things: plots.flatMap((p) => p.things) }];
const near = (v: number): unknown => expect.closeTo(v, 4);

describe('집에서', () => {
  let o: Opened;
  let host: CutHost;
  let counted: Counted;
  const solve = async (set: LightSet): Promise<LightBoard> => {
    counted.lightSet = set;
    const made = lightsMade(await counted.lights(no), o.index);
    if ('why' in made) throw new Error(made.why);
    return made.board;
  };
  const row = (b: LightBoard, no_: string): LightRowOf => b.rows.find((r) => r.title.includes(no_))!;
  const spans = (r: LightRowOf): unknown[] => [[...r.light.v], [...r.open.v]];
  beforeAll(async () => {
    o = await opened(walkIfc(HOUSE));
    host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    counted = new Counted(host);
  });
  afterAll(() => o.c.dispose());

  it('붙박이는 열리지 않고, 미닫이는 겹칠 수 있는 만큼만 열리고, 여는 법이 없는 창은 모른다. 몫을 넣지 않은 여는 법도 모르고 무엇이 비었는지 말한다', async () => {
    const b = await solve({ rows: [{ rooms: 'A', light: 0.25, open: 0.1 }], shares: { slide: 1 } });
    const a = row(b, 'A1');
    // 빛 3.0 m²는 꼭 25 %다. 열림은 미닫이의 0.6에서 모르는 창까지 1.2
    expect([a.floor, ...spans(a), a.light.state, a.open.state, a.state]).toEqual([near(12), [near(3), near(3)], [near(0.6), near(1.2)], 'fine', 'unsure', 'unsure']);
    expect([b.span(a.open.v), b.ratio(a.light, a.floor), b.why(a)]).toEqual(['≥ 0.6', '25', expect.stringContaining('여는 법이 파일에 없음')]);
    const bare = await solve({ rows: [{ rooms: 'A', open: 0.11 }] });
    // 가장 크게 보아도 1.2 m²라 1.32에 모자란다
    expect([...spans(row(bare, 'A1')), bare.short(row(bare, 'A1').open), lightText(bare).some((t) => t.includes('미닫이와 오르내리창'))]).toEqual([[near(3), near(3)], [0, near(1.2)], '≥ 0.12', true]);
    // 따로 적은 창이 파일보다 먼저다
    const told = await solve({ rows: [{ rooms: 'A', open: 0.05 }], shares: { slide: 0.5 }, given: [{ what: 'N1', open: 0.4 }, { what: '없는 창', open: 1 }] });
    expect([row(told, 'A1').open.v[0], row(told, 'A1').open.state, told.lost()]).toEqual([near(0.6 + 0.24), 'fine', ['맞는 창이 없는 따로 적은 줄: 없는 창']]);
  });
  it('두 방에 걸친 창은 방마다 보이는 만큼이고, 여는 짝이 어느 방 쪽인지 모르면 구간이다. 설계 점검표도 같다', async () => {
    const b = await solve({ shares: { side: 1 } });
    // 온 창 2.0 m², 방마다 0.95, 여닫이 짝 1.0: 모두 저쪽이면 0, 모두 이쪽이면 0.95
    for (const n of ['B1', 'B2']) expect([...spans(row(b, n)), b.why(row(b, n))]).toEqual([[near(0.95), near(0.95)], [0, near(0.95)], expect.stringContaining('걸친 창에서 열리는 짝이 어느 방 쪽인지 모름')]);
    const checks = (await counted.checks(no))!;
    expect(checks.rooms.filter((r) => r.title.startsWith('B')).map((r) => r.values.air!.v!.map((v) => Number((v * 5.85).toFixed(3))))).toEqual([[0, 0.95 + 1.89], [0, 0.95]]);
  });
  it('발코니로 난 창은 다른 방의 창이고, 밖으로 볼 방으로 넣으면 세되 따로 말한다', async () => {
    const shut = await solve({ rows: [{ rooms: 'C1', light: 0.1 }], shares: { side: 1 } });
    expect([...spans(row(shut, 'C1')), row(shut, 'C1').state, shut.why(row(shut, 'C1'))]).toEqual([[0, 0], [0, 0], 'short', '밖으로 난 창이 없음 · 다른 방으로 난 창 1개는 세지 않음']);
    const past = row(await solve({ rows: [{ rooms: 'C1', light: 0.1 }], through: '발코니' }), 'C1');
    expect([past.light.v[0], past.light.past[0], past.state]).toEqual([near(1.7), near(1.7), 'fine']);
  });
  it('이어진 방만 묶어 바닥과 창을 더하고 큰 쪽의 몫을 쓴다. 이름이 같아도 벽으로 막힌 방은 묶지 않고, 겹창은 덜 열리는 쪽으로 한 번만 센다', async () => {
    const b = await solve({ rows: [{ rooms: 'D1', light: 0.05 }, { rooms: 'D', light: 0.1 }], joined: [['거실', '주방'], ['거실', '다락']], shares: { side: 1, slide: 1, hung: 1 } });
    const [pair, lone] = [row(b, 'D1'), row(b, 'D3')];
    expect([pair.title, pair.floor, ...spans(pair), pair.light.need, pair.state]).toEqual(['D1 거실 + D2 주방', near(17.7), [near(1.5), near(1.5)], [near(0.75), near(0.75)], near(1.77), 'short']);
    expect([lone.title, lone.floor, ...spans(lone)]).toEqual(['D3 주방', near(5.7), [near(1), near(1)], [near(1), near(1)]]);
    expect(b.lost()).toEqual(['문이나 트인 데로 이어진 데를 찾지 못해 묶지 않은 방: 거실 + 다락']);
    // 모자란 0.27 m²는 높이 1.0의 창을 270 넓히면 된다
    expect([pair.widen.map((w) => w.by), b.why(pair)]).toEqual([[near(0.27)], expect.stringContaining('빛을 채우려면 지금 높이로 폭을 더 270 mm')]);
    // 설계 점검표도 겹창을 한 번만 센다
    expect((await counted.checks(no))!.rooms.find((r) => r.title.startsWith('D1'))!.values.light!.v![0]).toBeCloseTo(1.5 / 11.7, 4);
  });
  it('유리만 재면 창틀에 가린 데를 빼고, 낮은 유리를 빼고, 천창에는 넣은 몫을 곱하고, 벽에 막힌 창은 됐다고 하지 않는다', async () => {
    const b = await solve({ rows: [{ rooms: 'E', light: 0.5 }], basis: 'glass', low: 1.2, roof: 3, given: [{ what: 'B1, K1', glass: 0.5 }], shares: { side: 1, pivot: 0.5 } });
    const e = row(b, 'E1');
    const lines = Object.fromEntries(e.lines.map((l) => [b.pane(l).seen.one!.said.type, l]));
    // 유리는 바닥에서 980 ~ 2020이고 1200 위만: 0.84 × 0.82. 천창은 0.8 × 0.5 × 3. 막힌 창은 0에서 1.0 × 0.9 × 0.5까지
    expect([lines.R1!.light, lines.K1!.light, lines.B1!.light]).toEqual([[near(0.84 * 0.82), near(0.84 * 0.82)], [near(1.2), near(1.2)], [0, near(0.45)]]);
    // 열림은 창틀의 바깥에서 세고, 낮은 데와 천창의 몫은 빛의 것이다
    expect([lines.R1!.open, lines.K1!.open, lines.B1!.open, b.about(lines.B1!)]).toEqual([[near(1.2), near(1.2)], [near(0.4), near(0.4)], [0, near(1.2)], '창 너머를 벽이 막음']);
  });
  it('문을 넣으면 바깥 문의 유리와 열리는 몫을 세고, 표와 CSV와 평면과 이슈와 앞 판과의 견줌이 같은 것을 말한다', async () => {
    const set: LightSet = { rows: [{ rooms: '*', light: 0.3, open: 0.1 }], doors: true, shares: { side: 1, hung: 1, slide: 1, pivot: 1, door: 0.9, glide: 0.45 } };
    const b = await solve(set);
    // 남쪽의 문 0.9 × 2.1: 유리 절반, 열림 90 %
    expect(spans(row(b, 'A1'))).toEqual([[near(3 + 0.945), near(3 + 0.945)], [near(0.6 + 1.701), near(1.2 + 1.701)]]);
    // 거실의 바깥 문은 미닫이라 절반이 안 되게 열린다(126차). 몫을 넣지 않으면 여닫이의 몫을 쓰지 않는다
    const slid = (x: LightBoard): number[] => [...(row(x, 'D1').lines.find((l) => x.pane(l).seen.door)?.open ?? [])];
    expect([slid(b), slid(await solve({ ...set, shares: { door: 0.9 } }))]).toEqual([[near(0.9 * 2.1 * 0.45), near(0.9 * 2.1 * 0.45)], [0, near(1.89)]]);
    expect(['DOUBLE_DOOR_SINGLE_SWING_OPPOSITE_LEFT', 'SWING_FIXED_RIGHT', 'SLIDING_TO_LEFT', 'DOUBLE_DOOR_FOLDING', 'ROLLINGUP', 'LIFTING_HORIZONTAL', 'NOTDEFINED', 'USERDEFINED', ''].map(doorShare)).toEqual(['door', 'door', 'glide', 'fold', 'fold', 'fold', undefined, undefined, undefined]);
    await solve(set);
    const [rooms, panes, terms] = b.tables();
    expect([rooms!.rows.length, rooms!.rows[0]![11], panes!.rows.every((r) => r.length === panes!.heads.length), terms!.rows.some((r) => r.join() === '열린 것으로 셀 몫: 밖으로 난 여닫이문,90 %')]).toEqual([b.rows.length, '넓이가 모자람', true, true]);
    const csv = b.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), csv.filter((r) => r[0] === '방').length, csv.filter((r) => r[0] === '창').length]).toEqual([true, b.rows.length, b.rows.reduce((n, r) => n + r.lines.length, 0)]);
    const pages = toEnd(b.lay(LOSS_PEN, { w: 150, h: 120 }))!;
    const texts = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect([texts.filter((t) => t === 'C1 침실').length > 0, texts.some((t) => /^G\d+$/.test(t)), pages.flatMap((p) => p.fills ?? []).some((f) => f.mat === '넓이가 모자람')]).toEqual([true, true, true]);
    // 방의 둘레만: 바닥을 나눈 삼각형의 대각선은 긋지 않는다
    expect(b.found.site.rooms.find((r) => r.title === 'A1 거실')!.segs).toHaveLength(16);
    const short = b.rows.filter((r) => r.state === 'short');
    expect([short.length > 0, lightIssues(b, new Map(), [0, 0, 0]).map((i) => i.title)]).toEqual([true, short.map((r) => `창의 넓이 · 넓이가 모자람 · 1층 · ${r.title}`)]);
    expect([b.sheets(short).length >= short.length, b.wires(short)!.positions.length > 0, b.near(row(b, 'A1')).length]).toEqual([true, true, 4]);
    // 앞 판에서는 바라는 몫이 같고 A의 창 하나가 없다
    const was = await opened(walkIfc([{ ...HOUSE[0]!, things: HOUSE[0]!.things!.map((t) => (t.holes?.some((h) => h.name === 'F1') ? { ...t, holes: t.holes.filter((h) => h.name !== 'F1') } : t)) }], { unit: 'ft', turn: 27, at: [410_000, -230_000, 12_000] }));
    const past: CutHost = { index: was.index, tree: was.tree, builder: was.b, vis: new Visibility(was.tree), client: was.c };
    const got = (await compareTable('lights', host, counted, { counted: new Counted(past), host: past, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, o.index.lengthUnit, no))!;
    was.c.dispose();
    expect(got.changes[0]!.how).toBe('1층 · A1 거실: 빛 드는 창 22.88 %, 열리는 창 ≥ 19.18 %, 넓이가 모자람 → 빛 드는 창 32.88 %, 열리는 창 ≥ 19.18 %, 바라는 몫이 됨');
  });
  it('바라는 몫에 아주 조금 모자라면 반올림해 같아 보이게 적지 않는다', async () => {
    const b = await solve({ rows: [{ rooms: 'A', light: 0.250011 }] });
    expect([row(b, 'A1').state, b.ratio({ v: [2.9999, 2.9999], past: [0, 0], want: 0.25, need: 3, state: 'short', lacks: [] }, 12), b.short(row(b, 'A1').light)]).toEqual(['short', '24.9992', '< 0.01']);
    const c = await solve({ rows: [{ rooms: 'A', light: 0.250001 }] });
    expect([row(c, 'A1').state, lightsMade(null, o.index), lightsMade({ ...c.found, groups: [] }, o.index)]).toEqual(['fine', { why: expect.stringContaining('해석 기능이 멈춰') }, { why: expect.stringContaining('걸리는 방이 없습니다') }]);
  });
});

it('창짝의 갈래마다의 몫: 모두 온전히 열리면 열리는 몫과 같다', () => {
  const P = (...l: [way: string, at?: string][]) => l.map(([way, at = 'NOTDEFINED']) => ({ way, at }));
  const bottom = P(['FIXEDCASEMENT', 'BOTTOM'], ['SLIDINGHORIZONTAL', 'LEFT'], ['SLIDINGHORIZONTAL', 'RIGHT']);
  const [part] = sashWays('TRIPLE_PANEL_BOTTOM', bottom, [1 / 3, undefined, 0.4])!.parts!;
  expect([part!.share.fixed, part!.share.slide, ...part!.slides]).toEqual([0.4, 0.6, 0.2, 0.2].map((v) => expect.closeTo(v, 9)));
  const all = { side: 1, hung: 1, pivot: 1, slide: 1, off: 1 };
  const wrong: string[] = [];
  for (const [shape, panes, splits] of [['TRIPLE_PANEL_BOTTOM', bottom, [1 / 3, undefined, 0.4]], ['DOUBLE_PANEL_VERTICAL', P(['SLIDINGHORIZONTAL'], ['FIXEDCASEMENT']), [0.3]], ['DOUBLE_PANEL_VERTICAL', P(['SLIDINGHORIZONTAL'], ['SLIDINGHORIZONTAL']), []], ['SINGLE_PANEL', P(['TOPHUNG']), []], ['TRIPLE_PANEL_VERTICAL', P(['SLIDINGHORIZONTAL'], ['SLIDINGHORIZONTAL'], ['SLIDINGHORIZONTAL']), [0.3, 0.7]]] as const) {
    const [a, b] = [openShare(shape, panes, splits)!, opensIn({ ...sashWays(shape, panes, splits), opens: openShare(shape, panes, splits) } as never, all).v];
    if (Math.abs(a[0] - b[0]) > 1e-9 || Math.abs(a[1] - b[1]) > 1e-9) wrong.push(`${shape} ${a} ${b}`);
  }
  expect(wrong).toEqual([]);
  // 짝의 수가 꼴과 다르면 모르는 짝이 있는 것이고, 나누는 선이 없으면 갈래만 안다
  expect([sashWays('DOUBLE_PANEL_VERTICAL', P(['FIXEDCASEMENT'])), sashWays('DOUBLE_PANEL_VERTICAL', P(['FIXEDCASEMENT'], ['TOPHUNG'])), sashWays('', [])]).toEqual([{ ways: ['fixed', 'none'] }, { ways: ['fixed', 'hung'] }, undefined]);
  expect([opensIn({ ways: ['fixed', 'hung'] }, { hung: 0.3 }), opensIn({ ways: ['fixed', 'side'], parts: [{ share: { fixed: 0.5, side: 0.5 }, slides: [0, 0] }] }, {}), opensIn({}, {}).v]).toEqual([{ v: [0, 0.3], lacks: [{ why: 'split' }], even: false }, { v: [0, 0.5], lacks: [{ why: 'share', way: 'side' }], even: false }, [0, 1]]);
});
it('넣는 글: 몫은 %나 분수, 줄은 앞의 것부터, W1은 W10이 아니다', () => {
  expect(['10', '1/10', '12,5 %', '1,000', '열', '1/0', '-5'].map(shareSaid)).toEqual([0.1, 0.1, 0.125, undefined, undefined, undefined, undefined]);
  const rows = wantsIn('거실, 침실 | 1/10 | 5\n서재 | | \n* | 7');
  expect([rows, wantsText(rows as never), wantsIn('거실'), wantsIn('거실 | 큼'), wantsIn('거실 | 1\n거실 | 2')]).toEqual([[{ rooms: '거실, 침실', light: 0.1, open: 0.05 }, { rooms: '서재' }, { rooms: '*', light: 0.07 }], '거실, 침실 | 10 | 5\n서재 |  | \n* | 7 | ', { line: 1, why: 'cells' }, { line: 1, why: 'value' }, { line: 2, why: 'twice' }]);
  expect(['101 거실', '서재', '복도'].map((t) => rowFor(rows as never, t))).toEqual([0, 1, 2]);
  expect([givenIn('W1 | 45 | 70\nW2 | | 60'), givenIn('W1 | 120'), joinedIn('거실 + 주방\n침실'), joinedIn('거실 | 주방')]).toEqual([[{ what: 'W1', open: 0.45, glass: 0.7 }, { what: 'W2', glass: 0.6 }], { line: 1, why: 'value' }, { line: 2, why: 'pair' }, [['거실', '주방']]]);
  const given = [{ what: 'W1', open: 0.1 }, { what: '미서기', open: 0.2 }];
  expect([{ mark: 'W1', tag: '', type: '' }, { mark: 'W10', tag: '', type: '미서기 1500' }, { mark: 'W10', tag: '', type: 'W10 붙박이' }, { mark: '', tag: '', type: '창-W1-남쪽' }].map((x) => givenFor(given, x)?.open)).toEqual([0.1, 0.2, undefined, 0.1]);
  const set = { rows: [{ rooms: '*', light: 0.1 }], basis: 'glass', shares: { side: 1 }, doors: true, roof: 3, low: 0.5, through: '발코니', joined: [['거실', '주방']], given: [{ what: 'W1', open: 0.4 }] } as const;
  expect([lightSetOf(JSON.parse(JSON.stringify({ ...set, shares: { side: 1, slide: 7, 없음: 1 }, rows: [...set.rows, { rooms: '' }, 3] }))), formOf({ name: 'x', plans: [], sides: false, cuts: false, tables: ['lights'], ticks: [], sheet: null, light: set })?.light]).toEqual([set, set]);
});
it('높이 위의 넓이: 눕힌 선으로 자른 만큼', () => {
  const ring = segsOf([0, 0, 4, 0, 4, 2, 0, 2]);
  expect([-1, 0.5, 3].map((y) => areaAbove(ring, y))).toEqual([8, 6, 0]);
  // 구멍은 반대로 돈다
  expect(areaAbove([...ring, ...segsOf([1, 0.5, 1, 1.5, 3, 1.5, 3, 0.5])], 1)).toBeCloseTo(4 - 1, 9);
});
