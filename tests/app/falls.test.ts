/**
 * 떨어질 수 있는 가장자리(115차 — fallgauge.ts · falljobs.ts · fallsheet.ts · fallbook.ts): 표(mm)에서 지은 판들을 진짜 모델 워커로 읽고, 막히지 않은 데의 길이와 떨어지는 높이와 막은 높이가 손으로 낸 답과 같은지. 무작위 집과의 견줌은 README에 적었다. 창은 falldesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { fallSetOf, type FallSet } from '../../src/app/fallbook';
import { fallFaces, fallIssues, fallsMade } from '../../src/app/falldlg';
import { sendFalls } from '../../src/app/fallsend';
import { widest } from '../../src/app/fallgauge';
import { fallSite, fallsOf, type FallsFound, type FallSite } from '../../src/app/falljobs';
import type { FallBoard } from '../../src/app/fallsheet';
import { inspectSite } from '../../src/app/inspectjobs';
import { Inspection } from '../../src/app/inspectwork';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { saw, stairIfc, box as ring, type Piece } from './stairhouse';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
interface Site {
  o: Opened;
  host: CutHost;
  counted: Counted;
  site: FallSite;
}
async function siteOf(text: string): Promise<Site> {
  const o = await opened(text);
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  return { o, host, counted, site: (await fallSite(host, no, counted))! };
}
const mm = (v: number): string => String(Math.round(v * 1000));
const span = ([a, b]: [number, number]): string => (b - a < 2e-3 ? mm(b) : `${mm(a)}~${mm(b)}`);
/** 바닥의 이름 · 갈래 · 길이 · 떨어지는 높이 · 막은 높이 · 구멍 · 막은 것 */
const told = ({ site, solved }: FallsFound): string[] => solved!.runs.map((r) => [site.whom(r.base).name, r.kind, mm(r.long), r.drop ? span(r.drop) : '?', ...(r.guard[1] ? [span(r.guard)] : []), ...(r.hole ? [`공${mm(r.hole)}`] : []), r.by === undefined ? '' : site.whom(r.by).name].filter(Boolean).join(' ')).sort();

/** 넓은 땅 바닥(윗면 0) 위에 12 m씩 떨어뜨린 6 × 4 m의 판들(윗면 3000). 판마다 방이 있고, 네 변의 난간(가장자리에서 50 들어온 50 두께, 높이 1100)에서 skip을 뺀다 */
const Z = 3000;
const X = (i: number): number => i * 12_000;
const unit = (i: number, name: string, skip: string, more: (x: number) => ThermItem[] = () => [], voids: ThermItem['voids'] = []): ThermItem[] => {
  const x = X(i);
  const rail = (r: ThermItem['ring']): ThermItem => ({ cls: 'RAILING', storey: 0, ring: r, z: Z, h: 1100, name: '난간' });
  return [
    { cls: 'SLAB', storey: 0, ring: box(x, 0, 6000, 4000), voids, z: Z - 200, h: 200, name }, { cls: 'SPACE', storey: 0, ring: box(x, 0, 6000, 4000), z: Z, h: 2500, name: String(i) },
    ...([['s', box(x, 50, 6000, 50)], ['n', box(x, 3900, 6000, 50)], ['w', box(x + 50, 0, 50, 4000)], ['e', box(x + 5900, 0, 50, 4000)]] as const).flatMap(([k, r]) => (skip.includes(k) ? [] : [rail(r)])), ...more(x),
  ];
};
const thing = (cls: ThermItem['cls'], r: ThermItem['ring'], z: number, h: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls, storey: 0, ring: r, z, h, name: cls, ...more });
const HOUSE: ThermItem[] = [
  thing('SLAB', box(-9000, -9000, 160_000, 24_000), -200, 200, { name: '땅' }),
  ...unit(0, '막힘', ''),
  // 난간이 가운데의 1500을 비웠다
  ...unit(1, '일부', 's', (x) => [thing('RAILING', box(x, 50, 2000, 50), Z, 1100), thing('RAILING', box(x + 3500, 50, 2500, 50), Z, 1100)]),
  ...unit(2, '낮음', 's', (x) => [thing('RAILING', box(x, 50, 6000, 50), Z, 900, { name: '낮은 난간' })]),
  // 살 20, 사이 130, 밑의 틈 80
  ...unit(3, '살', 's', (x) => [thing('RAILING', box(x, 50, 6000, 40), Z + 80, 40, { name: '가로대' }), thing('RAILING', box(x, 50, 6000, 40), Z + 1060, 40, { name: '가로대' }), ...Array.from({ length: 40 }, (_, i) => thing('RAILING', box(x + i * 150, 60, 20, 20), Z + 80, 1020, { name: '살' }))]),
  // 문과 낮은 창과 문 없는 통로가 난 벽
  ...unit(4, '벽', 's', (x) => [thing('WALL', box(x, 0, 6000, 200), Z, 2700, { name: '벽', holes: [{ cls: 'DOOR', ring: box(x + 500, 0, 900, 200), z: Z, h: 2100, name: '문' }, { cls: 'WINDOW', ring: box(x + 2000, 0, 1200, 200), z: Z + 800, h: 1200, name: '창' }, { cls: 'NONE', ring: box(x + 4000, 0, 1000, 200), z: Z, h: 2100 }] })]),
  // 막는 것으로 보면 안 되는 것들: 머리 위의 보, 화분, 끝만 닿은 벽, 좁은 턱
  ...unit(5, '헛것', 's', (x) => [thing('BEAM', box(x, 0, 6000, 200), 5300, 300), thing('FURNITURE', box(x, 0, 6000, 300), Z, 1500), thing('WALL', box(x + 2900, 0, 200, 4000), Z, 2500), thing('BEAM', box(x, -150, 6000, 150), Z - 600, 500)]),
  // 옆 판과의 틈이 250(이어짐)과 400
  ...unit(6, '틈', 'e', (x) => [thing('SLAB', box(x + 6250, 0, 1500, 4000), Z - 200, 200, { name: '틈 곁' }), ...[box(x + 6250, 50, 1500, 50), box(x + 6250, 3900, 1500, 50)].map((r) => thing('RAILING', r, Z, 1100)), thing('SLAB', box(x + 8150, 0, 1500, 4000), Z - 200, 200, { name: '먼 곁' })]),
  // 뚫린 데: 한 변만 난간이 없는 것, 덮은 것, 폭 280
  ...unit(7, '구멍', '', (x) => [...[box(x + 900, 900, 1700, 50), box(x + 900, 2050, 1700, 50), box(x + 900, 900, 50, 1200)].map((r) => thing('RAILING', r, Z, 1100)), thing('PLATE', box(x + 3100, 900, 1200, 1200), Z, 20)], [box(X(7) + 1000, 1000, 1500, 1000), box(X(7) + 3200, 1000, 1000, 1000), box(X(7) + 5000, 1000, 280, 1000)]),
  // 벽 밖의 캐노피(들어가는 데가 없다)와, 가장자리에서 600 들어온 낮은 난간
  ...unit(8, '턱', 'sn', (x) => [thing('WALL', box(x, 0, 6000, 200), Z, 2700), thing('SLAB', box(x, -1200, 6000, 1200), Z - 200, 200, { name: '캐노피' }), thing('RAILING', box(x, 3350, 6000, 50), Z, 900, { name: '들인 난간' })]),
  // 마감 100을 깔아 1100인 난간이 1000이 된 것
  ...unit(9, '마감', '', (x) => [thing('COVERING', box(x, 0, 6000, 4000), Z, 100, { pt: 'FLOORING', name: '깐 것' })]),
];
const SET: FallSet = { drop: 0.5, high: 1.1 };
const STOREYS = [{ name: '1층', z: 0 }];
const WANT = [
  '일부 open 1500 3000', '낮음 low 5800 3000 900 낮은 난간', '벽 door 900 3000 문', '벽 window 1200 3000 800 창', '벽 open 1000 3000', '헛것 open 2800 3000', '헛것 open 2800 3000',
  // 250인 틈은 넘어서고, 400인 틈의 이쪽만이다(먼 곁은 들어가는 데가 없다)
  '틈 곁 open 3800 3000', '구멍 open 1000 3000', '턱 low 5800 3000 900 들인 난간', '깐 것 low 20000 3100 1000 난간',
];

describe('파일에서', () => {
  let own: Site;
  let found: FallsFound;
  const solve = async (set: FallSet, { site }: Site = own): Promise<FallsFound> => (await fallsOf(site, set, no))!;
  beforeAll(async () => {
    own = await siteOf(thermIfc({ storeys: STOREYS, items: HOUSE }));
    found = await solve(SET);
  });
  it('막히지 않은 데만, 비었는지 낮은지 문인지 창인지와 떨어지는 높이를 가려 적는다', () => {
    expect(told(found)).toEqual([...WANT].sort());
    // 캐노피와, 들어가는 데가 없는 먼 곁과, 들인 난간 밖의 턱의 양 끝(옆 난간이 막은 100씩)
    expect(mm(found.solved!.outside)).toBe(String(8400 + 11_000 + 200));
  });
  it('공의 지름을 넣으면 살 사이도 보고, 들어가는 데를 찾지 못한 것까지 볼 수 있다. 값이 없으면 셈하지 않는다', async () => {
    const more = (a: FallsFound): string[] => told(a).filter((l) => !WANT.includes(l));
    expect(more(await solve({ ...SET, ball: 0.11 }))).toEqual(['살 gap 5680 3000 1100 공130 가로대']);
    expect(more(await solve({ ...SET, all: true }))).toEqual(['먼 곁 open 11000 3000', '캐노피 open 8400 3000']);
    // 넣은 높이만큼만 떨어지면 아니다
    expect(told(await solve({ drop: 3.2, high: 1.1 }))).toEqual([]);
    expect([(await solve({ drop: 0.5 })).solved, fallsMade(await solve({ high: 1 }), own.o.index)]).toEqual([null, { why: '떨어지는 높이와 막는 높이를 넣으면 셈합니다. 앱은 규정의 값을 정하지 않습니다.' }]);
  });
  it('표와 평면과 CSV와 3D의 칠과 이슈가 같은 것을 말하고, 값은 틀에 담긴다', () => {
    const board = ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(fallsMade(found, own.o.index)) as FallBoard;
    const [rows, sums] = board.tables();
    expect([rows!.rows[0], rows!.rows.length, sums!.rows]).toEqual([
      ['F1', '1층', '막은 것이 낮음', '20000', '3100', '1000', '100', '', '난간', '9', '깐 것'], WANT.length,
      [['1층', '막은 것이 없음', '6', '12900', '3000'], ['1층', '문 밖에 바닥이 없음', '1', '900', '3000'], ['1층', '막은 것이 낮음', '3', '31600', '3100'], ['1층', '창의 밑벽이 낮음', '1', '1200', '3000']],
    ]);
    const [page] = toEnd(board.lay(LOSS_PEN, { w: board.width(LOSS_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    expect(board.lines.filter(({ no, run }) => !texts.includes(`${no} ${board.drop(run)}`))).toEqual([]);
    const csv = board.csv();
    const door = csv.find((r) => r[5] === '문 밖에 바닥이 없음')!;
    expect([csv.every((r) => r.length === csv[0]!.length), door.slice(6, 17)]).toEqual([true, [900, 3000, 3000, '문', 0, 1100, 1100, null, X(4) + 950, 0, Z]]);
    expect([fallFaces(board).length, fallFaces(board).every((f) => f.P.length % 9 === 0 && f.P.length > 0)]).toEqual([WANT.length, true]);
    const issue = fallIssues(board, new Map(), [0, 0, 0]).find((i) => i.title.includes('문 밖'))!;
    expect([issue.title, issue.description, issue.box!.map((v) => Number(v.toFixed(2)))]).toEqual(['떨어질 수 있는 가장자리 · 문 밖에 바닥이 없음 · 문 · 1층', '길이 900 mm · 떨어지는 높이 3000 mm\n벽 · 4', [48.0, -0.5, 2.5, 49.9, 0.5, 3.5]]);
    expect([fallSetOf({ drop: -1, high: 1.1, ball: 2, ground: -3, all: 1 }), formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['falls'], ticks: [], fall: SET })]).toMatchObject([{ high: 1.1, ground: -3 }, { tables: ['falls'], fall: SET }]);
  });
  it('돌린 피트 파일을 먼 자리에 놓아도 같다. 앞 판과 견주면 늘고 준 것을 적는다', async () => {
    const opts: ThermOpts = { turn: 17, unit: 'ft', at: [350_000, 120_000, 30_000] };
    const far = await siteOf(thermIfc({ storeys: STOREYS, items: HOUSE.filter((i) => i.name !== '낮은 난간') }, opts));
    expect(told(await solve(SET, far))).toEqual(WANT.map((l) => (l.startsWith('낮음') ? '낮음 open 5800 3000' : l)).sort());
    own.counted.fallSet = SET;
    const got = (await compareTable('falls', own.host, own.counted, { counted: far.counted, host: far.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, own.o.index.lengthUnit, no))!;
    expect(got.changes[0]!.how).toBe('1층 · 막은 것이 없음: 7곳, 18700 mm, 떨어지는 높이 3000 mm → 6곳, 12900 mm, 떨어지는 높이 3000 mm · 1층 · 막은 것이 낮음: 2곳, 25800 mm, 떨어지는 높이 3100 mm → 3곳, 31600 mm, 떨어지는 높이 3100 mm');
  });
});

it('계단의 옆: 앞 끝을 이은 선에서 난간의 높이를 재고, 단마다 나뉜 것을 한 줄로 적는다. 아래에 아무것도 없으면 모른다고 하고, 땅의 높이를 넣으면 거기까지다', async () => {
  // 단 10(180 × 280), 폭 1200. 0.5 m보다 높은 것은 셋째 단부터 여덟 단
  const rail = (h: number, y: number, to: number): Piece => ({ cls: 'RAILING', name: '난간', solids: [{ side: [[0, 180], [to * 280, (to + 1) * 180], [to * 280, (to + 1) * 180 + h], [0, 180 + h]], at: [0, y], dir: 0, wide: 50 }] });
  const text = stairIfc({
    storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 1980 }],
    stairs: [{ cls: 'STAIR', name: '계단', parts: [{ cls: 'STAIRFLIGHT', name: '오름', solids: [{ side: saw(10, 180, 280), at: [0, 0], dir: 0, wide: 1200 }] }, rail(800, 0, 10), rail(900, -1250, 6)] }],
    // 위 바닥은 계단에서 4 m 뻗었고 아래 바닥은 그 밑의 1 m까지만 있다
    blocks: [{ cls: 'SLAB', name: '아래', solids: [{ ring: ring(-2000, -3000, 5800, 5000), z: -200, h: 200 }] }, { cls: 'SLAB', name: '위', storey: 1, solids: [{ ring: ring(2800, -1200, 4000, 1200), z: 1780, h: 200 }] } as Piece],
  });
  const own = await siteOf(text);
  const set: FallSet = { drop: 0.5, high: 1.1, stair: 0.9 };
  const stairs = ['계단 low 2240 540~1800 800 난간', '계단 open 1120 1260~1800'];
  // 위 바닥의 세 변: 아래 바닥 위의 1 m씩은 1980, 나머지 3 + 1.2 + 3
  expect(told((await fallsOf(own.site, set, no))!)).toEqual([...stairs, '위 open 1000 1980', '위 open 1000 1980', '위 open 7200 ?'].sort());
  expect(told((await fallsOf(own.site, { ...set, ground: -1 }, no))!)).toEqual([...stairs, '위 open 1000 1980', '위 open 1000 1980', '위 open 7200 2980'].sort());
});

it('여는 창과 고정창을 가려 적고, 고정창을 막은 것으로 볼 수 있다. 가장자리마다 현장 점검의 구획이 되고, 하나를 막은 뒤에 다시 보내도 나머지가 그대로다', async () => {
  const hole = (x: number, name: string, pane?: string): NonNullable<ThermItem['holes']>[number] => ({ cls: 'WINDOW', ring: box(x, 0, 900, 200), z: 800, h: 1200, name, ...(pane ? { pane } : {}) });
  const house = (rails: ThermItem[]): string => thermIfc({ storeys: [{ name: '2층', z: 3000 }], items: [
    { cls: 'SLAB', storey: 0, ring: box(-9000, -9000, 24_000, 22_000), z: -3200, h: 200, name: '땅' }, { cls: 'SLAB', storey: 0, ring: box(0, 0, 6000, 4000), z: -200, h: 200, name: '판' }, { cls: 'SPACE', storey: 0, ring: box(0, 200, 6000, 3800), h: 2500, name: '201' },
    { cls: 'WALL', storey: 0, ring: box(0, 0, 6000, 200), h: 2700, name: '벽', holes: [hole(500, '고정', 'FIXEDCASEMENT'), hole(2500, '여닫이', 'SIDEHUNGLEFTHAND'), hole(4500, '모름')] }, ...rails,
  ] });
  const rail = (r: ThermItem['ring']): ThermItem => ({ cls: 'RAILING', storey: 0, ring: r, z: 0, h: 1100, name: '난간' });
  const own = await siteOf(house([rail(box(50, 200, 50, 3800))]));
  const boardOf = async ({ site, o }: Site, set: FallSet): Promise<FallBoard> => ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(fallsMade((await fallsOf(site, set, no))!, o.index)) as FallBoard;
  const board = await boardOf(own, SET);
  const kinds = (b: FallBoard): string[] => b.lines.map(({ run }) => `${b.kind(run)} ${b.by(run)}`.trim()).sort();
  expect([kinds(board), kinds(await boardOf(own, { ...SET, fixed: true })).filter((k) => k.startsWith('창'))]).toEqual([['막은 것이 없음', '창의 밑벽이 낮음 (고정창) 고정', '창의 밑벽이 낮음 (여는 창) 여닫이', '창의 밑벽이 낮음 (여는지 모름) 모름'], ['창의 밑벽이 낮음 (여는 창) 여닫이', '창의 밑벽이 낮음 (여는지 모름) 모름']]);
  const desk = await Inspection.open(own.host, (await inspectSite(own.host, no, own.counted))!, 'falls', '집.ifc');
  const first = await sendFalls(board, desk);
  const parts = desk.site.elements.flatMap((e) => desk.stand.of(e).pieces.map((p) => `${e.name}: ${p.mark.part!.name} | ${p.mark.memo!.split('\n')[0]}`)).sort();
  expect([first, await sendFalls(board, desk), parts]).toEqual([{ put: 4, same: 0, lost: 0, past: 0, saved: true }, { put: 0, same: 4, lost: 0, past: 0, saved: true }, ['고정: 창의 밑벽이 낮음 (고정창) | 길이 900 mm · 떨어지는 높이 3000 mm · 막은 높이 800 mm', '모름: 창의 밑벽이 낮음 (여는지 모름) | 길이 900 mm · 떨어지는 높이 3000 mm · 막은 높이 800 mm', '여닫이: 창의 밑벽이 낮음 (여는 창) | 길이 900 mm · 떨어지는 높이 3000 mm · 막은 높이 800 mm · 열리는 폭 × 높이 900×1200 mm · 열리는 데의 밑 800 mm', '판: 막은 것이 없음 | 길이 9700 mm · 떨어지는 높이 3000 mm']]);
  // 고정창을 막은 것으로 보면 앞에 보낸 그 자리는 이제 아니다. 나머지는 그대로 알아본다
  expect(await sendFalls(await boardOf(own, { ...SET, fixed: true }), desk)).toEqual({ put: 0, same: 3, lost: 0, past: 1, saved: true });
});

it('창짝의 자리(119차): 낮은 데에 여는 창짝이 있는지와 다 열었을 때 비는 크기를 적고, 붙박이 창짝의 위까지 막은 것으로 볼 수 있다', async () => {
  type Hole = NonNullable<ThermItem['holes']>[number];
  const [TURN, SLIDE, FIX] = ['SIDEHUNGLEFTHAND', 'SLIDINGHORIZONTAL', 'FIXEDCASEMENT'];
  // 바닥에서 600 ~ 1800, 폭 1200인 창들
  const list: [name: string, op: string | undefined, panes: Hole['panes'], splits?: Hole['splits']][] = [
    ['외짝', 'SINGLE_PANEL', [[TURN, 'NOTDEFINED']]],
    ['아래 붙박이 600', 'DOUBLE_PANEL_HORIZONTAL', [[FIX, 'BOTTOM'], ['TOPHUNG', 'TOP']], { FirstTransomOffset: 0.5 }],
    ['아래 붙박이 300', 'DOUBLE_PANEL_HORIZONTAL', [['TILTANDTURNLEFTHAND', 'TOP'], [FIX, 'BOTTOM']], { FirstTransomOffset: 0.25 }],
    ['미닫이 둘', 'DOUBLE_PANEL_VERTICAL', [[SLIDE, 'LEFT'], [SLIDE, 'RIGHT']], { FirstMullionOffset: 0.4 }],
    ['왼쪽 붙박이', 'DOUBLE_PANEL_VERTICAL', [[FIX, 'LEFT'], [TURN, 'RIGHT']], { FirstMullionOffset: 0.25 }],
    ['틀의 자리 모름', 'DOUBLE_PANEL_VERTICAL', [[SLIDE, 'LEFT'], [SLIDE, 'RIGHT']]],
    ['미닫이 셋', 'TRIPLE_PANEL_VERTICAL', [[SLIDE, 'LEFT'], [SLIDE, 'MIDDLE'], [SLIDE, 'RIGHT']], { FirstMullionOffset: 0.25, SecondMullionOffset: 0.5 }],
    ['좁은 짝', 'DOUBLE_PANEL_VERTICAL', [[FIX, 'LEFT'], [TURN, 'RIGHT']], { FirstMullionOffset: 0.9 }],
    ['짝의 자리 모름', 'DOUBLE_PANEL_HORIZONTAL', [[FIX, 'NOTDEFINED'], [TURN, 'NOTDEFINED']], { FirstTransomOffset: 0.5 }],
  ];
  const holes = list.map(([name, op, panes, splits], i): Hole => ({ cls: 'WINDOW', ring: box(500 + i * 2000, 0, 1200, 200), z: 600, h: 1200, name, ...(op ? { op } : {}), panes: panes!, ...(splits ? { splits } : {}) }));
  const rail = (r: ThermItem['ring']): ThermItem => ({ cls: 'RAILING', storey: 0, ring: r, z: 0, h: 1100, name: '난간' });
  const own = await siteOf(thermIfc({ storeys: [{ name: '2층', z: 3000 }], items: [
    { cls: 'SLAB', storey: 0, ring: box(-9000, -9000, 40_000, 22_000), z: -3200, h: 200, name: '땅' }, { cls: 'SLAB', storey: 0, ring: box(0, 0, 19_000, 4000), z: -200, h: 200, name: '판' }, { cls: 'SPACE', storey: 0, ring: box(0, 200, 19_000, 3800), h: 2500, name: '201' },
    { cls: 'WALL', storey: 0, ring: box(0, 0, 19_000, 200), h: 2700, name: '벽', holes }, rail(box(0, 3900, 19_000, 50)), rail(box(50, 0, 50, 4000)), rail(box(18_900, 0, 50, 4000)),
  ] }, { turn: 25, at: [40_000, -9000, 0] }));
  const rows = async (set: FallSet): Promise<string[]> => ((m) => { if ('why' in m) throw new Error(m.why); return (m.board as FallBoard).tables()[0]!.rows.map((r) => [r[10], r[2]!.slice(11, -1), r[3], r[5], r[8], r[9]].join(' ')).sort(); })(fallsMade((await fallsOf(own.site, set, no))!, own.o.index));
  expect(await rows(SET)).toEqual(['외짝 여는 창 1200 600 1200×1200 600', '아래 붙박이 600 고정창 1200 600  ', '아래 붙박이 300 여는 창 1200 600 1200×900 900', '미닫이 둘 여는 창 1200 600 480×1200 600', '왼쪽 붙박이 여는 창 1200 600 900×1200 600', '틀의 자리 모름 여는 창 1200 600 ?×1200 600', '미닫이 셋 여는 창 1200 600 600×1200 600', '좁은 짝 여는 창 1200 600 120×1200 600', '짝의 자리 모름 여는 창 1200 600  '].sort());
  // 붙박이 창짝의 위까지 막힌 것이다. 공보다 좁게 열리는 짝도 막은 것이다
  expect(await rows({ ...SET, fixed: true, ball: 0.13 })).toEqual(['외짝 여는 창 1200 600 1200×1200 600', '아래 붙박이 300 여는 창 1200 900 1200×900 900', '미닫이 둘 여는 창 1200 600 480×1200 600', '왼쪽 붙박이 여는 창 900 600 900×1200 600', '틀의 자리 모름 여는 창 1200 600 ?×1200 600', '미닫이 셋 여는 창 1200 600 600×1200 600', '짝의 자리 모름 여는 창 1200 600  '].sort());
  expect((await rows({ ...SET, fixed: true, ball: 0.11 })).filter((r) => r.startsWith('좁은'))).toEqual(['좁은 짝 여는 창 120 600 120×1200 600']);
});

it('도형에 드는 가장 큰 원: 네모는 짧은 변, 세모는 내접원, 가로대 밑의 넓은 데', () => {
  const [a, b] = [widest([[0, 0, 5, 0, 5, 0.13, 0, 0.13]]), widest([[0, 0, 0.28, 0, 0.28, 0.18]])];
  // 폭 0.1인 살 사이의 밑에 높이 0.15의 틈이 이어진 빗 꼴
  const comb = widest([[0, 0, 1, 0, 1, 0.15, 0.6, 0.15, 0.6, 1, 0.5, 1, 0.5, 0.15, 0, 0.15]]);
  expect([a, b, comb > 0.15 && comb < 0.17].map((v) => (typeof v === 'number' ? v.toFixed(3) : v))).toEqual(['0.130', (0.28 + 0.18 - Math.hypot(0.28, 0.18)).toFixed(3), true]);
});
