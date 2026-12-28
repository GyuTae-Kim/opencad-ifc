/**
 * 감지기와 스프링클러가 닿는 범위(122차 — reachgauge.ts · reachjobs.ts · reachbook.ts · reachsheet.ts): 표(mm)에서 지은 집을 진짜 모델 워커로 읽고, 방마다 덮이지 않은 넓이와 가장 먼 점과 벗어난 간격이 손셈과 같은지. 「다 덮임」이라고 틀리게 말할 일마다 하나씩이다.
 * 무작위 층과의 견줌은 README에 적었다. 창은 reachdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { cellsOf, foldCells, reachSetOf, ruleOf, rulesIn, rulesText, WAY_WORDS, BLOCK_WORDS, type ReachRule, type ReachSet } from '../../src/app/reachbook';
import { reachesMade, reachIssues, rulesCsv, rulesFrom } from '../../src/app/reachdlg';
import { farthestIn, neighbours, type P2, Rim, rimOf, starOf } from '../../src/app/reachgauge';
import type { ReachesFound } from '../../src/app/reachjobs';
import type { ReachBoard } from '../../src/app/reachsheet';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import de from '../../site/locales/de.json';
import en from '../../site/locales/en.json';
import ja from '../../site/locales/ja.json';
import zh from '../../site/locales/zh-CN.json';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const ko = (s: string): string => s;
const size = (r: readonly P2[]): number => r.reduce((s, a, i) => ((b) => s + a[0] * b[1] - b[0] * a[1])(r[(i + 1) % r.length]!), 0) / 2;

describe('셈', () => {
  it('규칙의 줄은 여덟 칸이고 빈 칸은 보지 않는다. 뜻을 알 수 없는 수와 말은 받지 않는다. CSV로 주고받아도 같고 어느 언어의 말이든 읽는다', () => {
    const rules = rulesIn('감지기, IfcSensor | 거실 | 반지름 | 4200 | 1800-7000 | -3500 | 45 | 보 400\n소화기\t*\twalk\t20000\n\nAP | | 네모 | | 1000- | | | 없음', 1e-3) as ReachRule[];
    expect(rules).toEqual([
      { what: '감지기, IfcSensor', rooms: '거실', way: 'round', reach: 4.2, apart: { near: 1.8, far: 7 }, wall: { far: 3.5 }, area: 45, block: 'beam', drop: 0.4 },
      { what: '소화기', rooms: '', way: 'walk', reach: 20, block: 'wall' }, { what: 'AP', rooms: '', way: 'square', apart: { near: 1 }, block: 'none' },
    ]);
    const csv = rulesCsv(rules, 1e-3, 'mm').map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n');
    expect([rulesIn(rulesText(rules, 1e-3, ko), 1e-3), rulesFrom(csv, 1e-3), cellsOf(rules[0]!, 0.0254, ko)[9]]).toEqual([rules, rules, '보 15.748']);
    expect([['a', '', '반지름'], ['', '', '반지름', '1'], ['a', '', '공', '1'], ['a', '', '반지름', '1,000'], ['a', '', '반지름', '1', '7000'], ['a', '', '반지름', '1', '', '9-3'], ['a', '', '반지름', '1', '', '', '0'], ['a', '', '반지름', '1', '', '', '', '보'], ['a', '', '반지름', '1', '', '', '', '벽 3'], ['a', '', '반지름', '']].map((c) => ruleOf(c, 1e-3))).toEqual(['cells', 'what', 'way', 'reach', 'apart', 'wall', 'area', 'block', 'block', 'blank']);
    // 어느 언어의 화면에서 저장한 규칙이든 읽는다
    const wrong = [en, de, ja, zh].flatMap((d) => (['round', 'square', 'walk'] as const).flatMap((w) => (['wall', 'beam', 'none'] as const).filter((b) => ((r) => typeof r === 'string' || r.way !== w || r.block !== b)(ruleOf(['a', '*', (d as Record<string, string>)[WAY_WORDS[w]]!, '1', '', '', '', `${(d as Record<string, string>)[BLOCK_WORDS[b]]!}${b === 'beam' ? ' 0.3' : ''}`], 1))).map((b) => [w, b])));
    expect([wrong, foldCells(['a', '*', '반지름', '1', '', '7', '', '']).slice(4, 6)]).toEqual([[], ['-7', '']]);
    expect(reachSetOf({ rules: [{ what: 'a', way: 'round', reach: 3, block: 'wall', apart: { near: -1 } }, { what: 'b', way: 'round', block: 'wall' }, { what: 'c', way: 'round', reach: 1, block: 'beam' }, 3], low: 2 })).toEqual({ rules: [{ what: 'a', rooms: '', way: 'round', reach: 3, block: 'wall' }], low: 2 });
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['reaches'], ticks: [], reach: { rules: [{ what: 'a', way: 'walk', reach: 9, block: 'wall' }] } })).toMatchObject({ tables: ['reaches'], reach: { rules: [{ what: 'a', way: 'walk', reach: 9 }] } });
  });
  it('원은 안쪽으로 어림하고, 기둥의 뒤와 층진 줄의 너머는 보이지 않는다', () => {
    const room = segsOf([0, 0, 6, 0, 6, 6, 0, 6]);
    const open = starOf(new Rim(room), [3, 3], rimOf('round', [3, 3], 2));
    // 원의 안에 들고 0.1%까지 작다
    expect([size(open) < 4 * Math.PI, size(open) > 4 * Math.PI * 0.999]).toEqual([true, true]);
    // 1 m 앞의 폭 1 m 기둥: 앞면까지의 세모와, 옆으로 뻗는 두 줄 밖만 보인다
    const post = [...room, ...segsOf([3.5, 4, 2.5, 4, 2.5, 5, 3.5, 5].reverse().flatMap((_, i, l) => (i % 2 ? [] : [l[i + 1]!, l[i]!])))];
    const seen = starOf(new Rim(post), [3, 3], rimOf('square', [3, 3], 6));
    // 36 − 기둥 뒤의 사다리꼴(1 m에서 폭 1, 3 m에서 폭 3)
    expect(size(seen)).toBeCloseTo(36 - 4, 6);
    // 눈이 없는 막는 줄: x = 4의 오른쪽을 다 가린다
    expect(size(starOf(new Rim(room, [4, 0, 4, 6]), [3, 3], rimOf('square', [3, 3], 6)))).toBeCloseTo(24, 6);
  });
  it('가장 먼 점은 귀이거나 세 기구에서 같은 거리인 데다. 이웃한 짝에 대각선은 없다', () => {
    const at = (l: number[][], eyes: P2[]): number[] => ((f) => [...f.at, f.d].map((v) => Number(v.toFixed(4))))(farthestIn(l, eyes)!);
    const square = [0, 0, 4, 0, 4, 4, 0, 4];
    expect([at([square], [[1, 1]]), at([square], [[0, 0], [4, 0], [0, 4], [4, 4]])]).toEqual([[4, 4, 4.2426], [2, 2, 2.8284]]);
    // 가운데에 구멍이 있으면 구멍의 귀다
    expect(at([square, [1, 1, 1, 3, 3, 3, 3, 1]], [[0, 0], [4, 0], [0, 4], [4, 4]])[2]).toBeCloseTo(Math.sqrt(5), 3);
    expect(neighbours([[0, 0], [3, 0], [0, 4], [3, 4], [9, 0]], () => true).map(({ i, j, d }) => [i, j, d])).toEqual([[0, 1, 3], [0, 2, 4], [1, 3, 4], [1, 4, 6], [2, 3, 3]]);
  });
});

const eye = (name: string, x: number, y: number, z = 2700, more: Partial<ThermItem> = {}): ThermItem => ({ cls: 'SENSOR', storey: 0, name, ring: box(x - 50, y - 50, 100, 100), z, h: 50, ...more });
const space = (name: string, ring: readonly P2[], h = 2800): ThermItem => ({ cls: 'SPACE', storey: 0, name, ring, h });
const ELL: P2[] = [[0, 0], [8000, 0], [8000, 3000], [4000, 3000], [4000, 6000], [0, 6000]];
/** 벽 하나에 방들을 판 층: ㄱ자 101 · 문 하나로 이어진 102 · 6 × 6인 103 · 벽 없이 맞닿은 104와 105(그 사이에 400 내려온 보) · 매단 천장의 106 */
const HOUSE: ThermItem[] = [
  { cls: 'WALL', storey: 0, ring: box(-200, -200, 27_000, 6400), h: 2800, voids: [ELL, box(4200, 3200, 3800, 2800), box(8200, 0, 6000, 6000), box(14_400, 0, 8000, 4000), box(22_600, 0, 4000, 4000)], holes: [{ cls: 'DOOR', ring: box(5000, 3000, 900, 200), z: 0, h: 2100 }] },
  { cls: 'SLAB', storey: 0, ring: box(-200, -200, 27_000, 6400), z: -200, h: 200 }, { cls: 'SLAB', storey: 0, ring: box(-200, -200, 27_000, 6400), z: 2800, h: 200 },
  space('101', ELL), space('102', box(4200, 3200, 3800, 2800)), space('103', box(8200, 0, 6000, 6000)), space('104', box(14_400, 0, 4000, 4000)), space('105', box(18_400, 0, 4000, 4000)), space('106', box(22_600, 0, 4000, 4000), 2400),
  { cls: 'COLUMN', storey: 0, ring: box(3000, 1000, 400, 400), h: 2800 }, { cls: 'BEAM', storey: 0, ring: box(18_300, 0, 200, 4000), z: 2400, h: 400 }, { cls: 'COVERING', storey: 0, ring: box(22_600, 0, 4000, 4000), z: 2400, h: 15, pt: 'CEILING' },
  // 1.5 m 칸막이는 막지 않는다
  { cls: 'WALL', storey: 0, ring: box(10_000, 1000, 2400, 100), h: 1500 },
  eye('감지기 ㄱ', 2000, 2000), eye('감지기 ㄴ', 6000, 4600), eye('감지기 ㄷ', 11_200, 3000), eye('감지기 ㄷ', 11_200, 3000), eye('감지기 ㄹ', 15_400, 1000), eye('감지기 ㅁ', 17_400, 3000), eye('감지기 속', 24_000, 2000, 2600), eye('감지기 밖', 40_000, 0),
  eye('소화기', 100, 3000, 300, { cls: 'BUILDINGELEMENTPROXY' }),
  // 가운데가 벽 속이고 101로만 나온 것과, 벽을 꿰뚫어 두 방에 나온 것
  eye('유도등 묻힘', 7000, 3010, 2200, { cls: 'LIGHTFIXTURE' }), { cls: 'LIGHTFIXTURE', storey: 0, name: '유도등 꿰뚫음', ring: box(6500, 2950, 100, 300), z: 2200, h: 50 },
  { cls: 'PIPESEGMENT', storey: 0, name: '감지기 전선관', ring: box(1000, 1000, 50, 50), z: 2000, h: 500 },
];
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
async function load(items: ThermItem[], opts: ThermOpts = {}): Promise<{ host: CutHost; counted: Counted; index: Opened['index'] }> {
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items }, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  return { host, counted: new Counted(host), index: o.index };
}

describe('파일에서', () => {
  let own: Awaited<ReturnType<typeof load>>;
  beforeAll(async () => {
    own = await load(HOUSE, { turn: 20, at: [90_000, 40_000, 7000] });
  });
  const look = async (text: string, at = own, more: Partial<ReachSet> = {}): Promise<ReachesFound> => {
    at.counted.reachSet = { rules: rulesIn(text, 1e-3) as ReachRule[], ...more };
    return (await at.counted.reaches(no))!;
  };
  /** 방마다 「방 결과 덮이지 않은 넓이 가장 먼 거리」 */
  const told = (f: ReachesFound): string[] => f.rows.map((r) => [f.site.lifted.rooms[r.room]!.title, r.state, r.open === undefined ? '-' : r.open.toFixed(2), r.gaps.length ? Math.round(Math.max(...r.gaps.map((g) => g.d)) * 1000) : '-'].join(' ')).sort();
  const offs = (f: ReachesFound): string[] => f.rows.flatMap((r) => r.offs.map((o) => `${f.site.lifted.rooms[r.room]!.title} ${o.kind} ${o.d === undefined ? '-' : Math.round(o.d * 1000)} ${o.eyes.map((i) => f.eyes[i]!.name.split(' ')[1]).join('+')}`)).sort();

  it('벽 너머 옆방의 것과 기둥의 뒤는 덮지 않고 귀까지 본다. 닿는 값보다 1 mm까지 모자란 데만 덮인 것으로 본다', async () => {
    const f = await look('감지기 | 103 | 반지름 | 3100\n감지기 | 103 | 반지름 | 4242\n감지기 | 103 | 반지름 | 4240\n감지기 | 103 | 정사각형 | 5000\n감지기 | 101, 102 | 반지름 | 4500');
    expect(told({ ...f, rows: f.rows.filter((r) => r.rule < 4) })).toEqual(['103 fine 0.00 -', '103 gap 0.00 4243', `103 gap ${(36 - 25).toFixed(2)} 4243`, `103 gap ${(36 - 3.1 ** 2 * Math.PI + 4 * (3.1 ** 2 * Math.acos(3 / 3.1) - 3 * Math.sqrt(3.1 ** 2 - 9))).toFixed(2)} 4243`]);
    // 비는 귀 넷은 저마다 한 조각이고 한 변이 0.5 m인 테는 한 조각이다. 6.2 mm 폭의 조각 넷도 센다
    expect(f.rows.map((r) => r.gaps.length)).toEqual([4, 0, 4, 1, 1, 0]);
    // 101의 가장 먼 귀 (8000, 0)은 옆방의 감지기 ㄴ(5016)이 아니라 ㄱ(6325)에서 잰다. 넓이는 36 − 기둥 0.16
    const ell = f.rows[4]!;
    expect([Math.round(Math.max(...ell.gaps.map((g) => g.d)) * 1000), ell.area.toFixed(3), f.eyes[ell.gaps[0]!.eye]!.name, f.rows[5]!.state]).toEqual([6325, '35.840', '감지기 ㄱ', 'fine']);
    // 바닥에 놓은 덩어리로 적은 기구의 제 몸은 막지 않는다: 비는 데는 기둥의 뒤뿐이다. 기둥의 두 귀를 스치는 줄이 남벽과 만나는 데까지
    const shade: P2[] = [[3, 1], [0.1 + (3 * 2.9) / 2, 0], [0.1 + (3 * 3.3) / 1.6, 0], [3.4, 1.4], [3.4, 1]];
    expect((await look('소화기 | 101 | 반지름 | 20000')).rows[0]!.gaps.map((g) => [g.area.toFixed(3), g.hidden])).toEqual([[size(shade).toFixed(3), true]]);
    // 막는 것이 없으면 옆방의 것도 덮는다
    expect(told(await look('감지기 | 101 | 반지름 | 5000 | | | | 없음'))).toEqual(['101 fine 0.00 -']);
  });
  it('벽 없이 맞닿은 옆방의 것은 덮고, 넣은 높이보다 내려온 보의 너머는 덮지 않는다. 천장 속과 집 밖의 것은 어느 방도 덮지 않는다', async () => {
    const f = await look('감지기 | 104, 105, 106 | 반지름 | 5900');
    expect(told(f)).toEqual(['104 fine 0.00 -', '105 fine 0.00 -', '106 none 16.00 Infinity']);
    expect([f.rows.map((r) => !!r.shared), f.eyes.map((e) => `${e.name.split(' ')[1]} ${e.room < 0 ? e.why : f.site.lifted.rooms[e.room]!.title}`), f.twins, f.runs]).toEqual([[false, true, false], ['ㄱ 101', 'ㄴ 102', 'ㄷ 103', 'ㄹ 104', 'ㅁ 104', '속 hidden', '밖 out'], 1, 1]);
    // 가장 먼 귀는 ㅁ에서 √(5² + 3²)
    expect(told(await look('감지기 | 105 | 반지름 | 5800'))).toEqual(['105 none 0.00 5831']);
    // 105의 넓이는 보의 반을 뺀 것
    expect(told(await look('감지기 | 105 | 반지름 | 5900 | | | | 보 300\n감지기 | 105 | 반지름 | 5900 | | | | 보 450'))).toEqual(['105 fine 0.00 -', `105 none ${(16 - 0.1 * 4).toFixed(2)} 5831`]);
  });
  it('걷는 거리는 문을 지나 잰다. 벽에 묻힌 것은 나온 쪽의 방의 것이고, 두 쪽으로 나온 것은 모른다', async () => {
    const f = await look('소화기 | 101, 102 | 걷는 거리 | 8000\n소화기 | * | 걷는 거리 | 9400\n유도등 | * | | \n유도등 | 101 | 반지름 | 20000'.replace('\n유도등 | * | | ', ''));
    // 101: (100, 3000)에서 (8000, 0)까지 곧게. 102: 문의 가운데 5350 + 벽 200 + 귀까지 √(2550² + 2800²)
    expect(told({ ...f, rows: f.rows.filter((r) => r.rule === 0) })).toEqual([expect.stringMatching(/^101 gap .* 8450$/), expect.stringMatching(/^102 gap .* 9337$/)]);
    // 문이 없는 방에는 걸어서 닿지 못한다
    expect(told({ ...f, rows: f.rows.filter((r) => r.rule === 1) })).toEqual(['101 fine 0.00 -', '102 fine 0.00 -', '103 gap 36.00 Infinity', '104 gap 16.00 Infinity', '105 gap 16.00 Infinity', '106 gap 16.00 Infinity'].map((s) => (s.startsWith('103') ? expect.stringMatching(/^103 gap 35\.76 Infinity$/) : s)));
    expect([f.eyes.filter((e) => e.name.startsWith('유도등')).map((e) => (e.room < 0 ? e.why : f.site.lifted.rooms[e.room]!.title)), f.rows.at(-1)!.own.length]).toEqual([['101', 'wall'], 1]);
  });
  it('서로의 간격과 벽까지의 거리와 맡는 넓이가 넣은 값을 벗어난 것을 낸다. 같은 값은 벗어난 것이 아니다', async () => {
    // ㄹ과 ㅁ의 사이는 √8 m, 103의 감지기에서 네 벽까지 3 m
    expect(offs(await look('감지기 | 104 | 반지름 | | 3000- | | | \n감지기 | 104 | 반지름 | | -2800\n감지기 | 103 | 반지름 | | | 3000-3000.1\n감지기 | 103 | 반지름 | | | -2900\n감지기 | 103 | 반지름 | | | 3100-'))).toEqual(['103 far 3000 ㄷ', '103 far 3000 ㄷ', '103 far 3000 ㄷ', '103 far 3000 ㄷ', '103 near 3000 ㄷ', '104 apart 2828 ㄹ+ㅁ', '104 close 2828 ㄹ+ㅁ']);
    const f = await look('감지기 | 104 | 반지름 | | | | 7\n감지기 | 104 | 반지름 | | | | 8');
    expect(f.rows.map((r) => [r.state, !!r.broad, r.open])).toEqual([['off', true, undefined], ['fine', false, undefined]]);
  });
  it('벽을 그리지 않은 층과 형상이 없는 벽이 있는 층에서는 옆방의 것으로 덮였다고 하지 않는다. 넣은 높이보다 층진 천장의 너머는 덮지 않는다', async () => {
    const two = [space('1', box(0, 0, 3000, 4000)), space('2', box(3000, 0, 3000, 4000)), eye('감지기', 1500, 2000)];
    const wall: ThermItem = { cls: 'WALL', storey: 0, ring: box(-200, -200, 6400, 4400), voids: [box(0, 0, 6000, 4000)], h: 2800 };
    const states = async (items: ThermItem[], text = '감지기 | * | 반지름 | 6000'): Promise<string[]> => told(await look(text, await load(items, { unit: 'ft' })));
    expect([await states(two), await states([...two, wall]), await states([...two, wall, { cls: 'WALL', storey: 0, ring: [[0, 0], [0, 0], [0, 0]], name: '형상 없음' }])]).toEqual([['1 fine 0.00 -', '2 none 12.00 Infinity'], ['1 fine 0.00 -', '2 fine 0.00 -'], ['1 blind 0.00 -', '2 none 12.00 Infinity']]);
    // 오른쪽 반의 천장이 400 낮다
    const step = [space('3', box(0, 0, 6000, 4000)), eye('감지기', 1500, 2000, 2650), wall, { cls: 'COVERING', storey: 0, ring: box(0, 0, 3000, 4000), z: 2700, h: 15, pt: 'CEILING' }, { cls: 'COVERING', storey: 0, ring: box(3000, 0, 3000, 4000), z: 2300, h: 15, pt: 'CEILING' }] as ThermItem[];
    expect(await states(step, '감지기 | * | 반지름 | 6000\n감지기 | * | 반지름 | 6000 | | | | 보 300\n감지기 | * | 반지름 | 6000 | | | | 보 500')).toEqual(['3 fine 0.00 -', '3 fine 0.00 -', '3 gap 12.00 4924']);
  });
  it('표와 평면과 CSV와 이슈와 모형의 면이 같은 것을 든다. 보지 않은 것과 걸리지 않은 규칙을 말하고, 앞 판과 견준다', async () => {
    const f = await look('감지기 | * | 반지름 | 4500 | -2500 | | | 벽\n스프링클러 | * | 반지름 | 2300\n소화기 | 창고 | 걷는 거리 | 9000');
    const made = reachesMade(f, own.index);
    if ('why' in made) throw new Error(made.why);
    const b: ReachBoard = made.board;
    expect([b.counts.kinds, b.counts.eyes, b.counts.loose, b.counts.idle]).toEqual([{ none: 2, gap: 1, off: 1, fine: 2 }, 8, 2, 2]);
    const [page] = toEnd(b.lay(LOSS_PEN, { w: b.width(LOSS_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    expect(['1층 · 감지기', 'D1', 'G1', '방마다의 닿는 범위', '비는 데', '벗어난 간격', '방을 모르는 기구', '넣은 규칙', '101'].filter((t) => !texts.includes(t))).toEqual([]);
    expect(page!.fills!.length).toBe(b.lines.reduce((s, l) => s + l.gaps.length, 0) + 1);
    const said = [...made.notes, ...b.notes()].join('\n');
    expect(['기구가 없는 방이 2개', '덮이지 않은 데가 있는 방이 1개', '걸린 기구가 없는 규칙이 1줄 있습니다: 스프링클러', '걸린 방이 없는 규칙이 1줄 있습니다: 창고', '방으로 적히지 않은 복도', '1800 mm보다 낮은', '천장 속 1개', '방 밖 1개', '넣지 않은 것 1개'].filter((s) => !said.includes(s))).toEqual([]);
    const csv = b.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), ['방', '비는 데', '벗어난 간격', '방을 모르는 기구'].map((k) => csv.filter((r) => r[0] === k).length)]).toEqual([true, [6, b.counts.gaps, 1, 2]]);
    const issues = reachIssues(b, new Map([[b.owner(b.lines.find((l) => l.title === '101')!), 'x'.repeat(22)]]), own.index.shift);
    expect([issues.length, issues.filter((i) => i.guid).length, issues.every((i) => i.box.length === 6 && i.box.every(Number.isFinite))]).toEqual([4, 1, true]);
    expect([b.sheets(b.lines).filter((m) => m.color[0]! > 0.8 && m.color[1]! < 0.3).length, b.wires(b.lines)!.positions.length > 300, b.near(b.lines[0]!).length >= 2]).toEqual([b.lines.filter((l) => l.state === 'gap').reduce((s, l) => s + l.gaps.length, 0) + 2, true, true]);
    expect([reachesMade({ ...f, set: {} }, own.index), reachesMade({ ...f, eyes: [] }, own.index), reachesMade({ ...f, rows: [] }, own.index), reachesMade(null, own.index)].map((m) => ('why' in m ? m.why.split(' ').slice(0, 2).join(' ') : ''))).toEqual(['규칙이 없어', '규칙의 말에', '볼 방이', '해석 기능이']);
    // 앞 판에서는 102의 감지기가 없었다
    const past = await load(HOUSE.filter((i) => i.name !== '감지기 ㄴ'));
    const diff = (await compareTable('reaches', own.host, own.counted, { counted: past.counted, host: past.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, own.index.lengthUnit, no))!;
    expect(diff.changes.map((c) => c.how).join('\n')).toContain('기구가 없음');
  });
});
