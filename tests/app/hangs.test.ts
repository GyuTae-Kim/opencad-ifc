/**
 * 덕트·배관 행거(126차 — hangbook.ts · hanggauge.ts · hangtop.ts · hangjobs.ts · hangsheet.ts): 표(mm)에서 지은 설비 파일을 진짜 모델 워커로 읽고, 행거의 수와 자리와 달대의 길이와 막힌 까닭이 손으로 낸 답과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 hangdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { hangRows, type HangSet, hangSetOf, hangText, heftUnit, loadRows, loadText, perMetre, rowFor } from '../../src/app/hangbook';
import { hangIssues, hangRowsOf, hangsMade, hangTell } from '../../src/app/hangdlg';
import { placeHangs, reachFrom } from '../../src/app/hanggauge';
import type { HangsFound } from '../../src/app/hangjobs';
import type { HangBoard } from '../../src/app/hangsheet';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { plantIfc, type Item, type P3 } from './plant';

const no = (): boolean => false;
const Z = 2500;
/** 저마다 20 m 떨어진 데: y만 옮긴다 */
const at = (n: number, items: Item[]): Item[] => ((d) => items.map((i) => ((m: (p: P3) => P3) => ({ ...i, ...(i.path ? { path: i.path.map(m) } : {}), ...(i.pieces ? { pieces: i.pieces.map(([p, q, s]) => [m(p), m(q), s] as const) } : {}), ...(i.box ? { box: [m(i.box[0]), i.box[1]] as const } : {}), ...(i.voids ? { voids: i.voids.map(([x, y, w, h]) => [x, y + d, w, h] as const) } : {}) }))((p) => [p[0], p[1] + d, p[2]])))(n * 20_000);
const P = (name: string, p: P3, q: P3, d = 100, more: Partial<Item> = {}): Item => ({ name, path: [p, q], sec: { d }, ...more });
const slab = (name: string, z = 3000, more: Partial<Item> = {}): Item => ({ cls: 'SLAB', name, box: [[-2000, -3000, z], [16000, 6000, 200]], ...more });
const bend = (name: string, c: P3, a: P3, b: P3): Item => ({ cls: 'PIPEFITTING', pre: 'BEND', name, pieces: [[a, c, { d: 100 }], [c, b, { d: 100 }]] });
const ITEMS: Item[] = [
  // 위를 지나는 덕트에 막혀 옮긴다. 급기는 달지 않는다
  ...at(0, [P('가', [0, 0, Z], [10000, 0, Z]), { cls: 'DUCTSEGMENT', name: '위 덕트', path: [[3500, -2000, 2850], [3500, 2000, 2850]], sec: { w: 600, h: 300 }, systems: ['급기'] }, slab('판가')]),
  // 네모 덕트는 달대 둘. 보 밑은 짧다
  ...at(1, [{ cls: 'DUCTSEGMENT', name: '나', path: [[0, 0, Z], [4000, 0, Z]], sec: { w: 600, h: 300 } }, { cls: 'BEAM', name: '보나', box: [[600, -2000, 2700], [400, 4000, 300]] }, slab('판나')]),
  // 바닥판의 구멍 밑에서 위층 천장까지 올라가지 않는다
  ...at(2, [P('다', [0, 0, Z], [7000, 0, Z]), slab('판다', 3000, { voids: [[1000, -500, 4000, 1000]] }), slab('위판', 6000)]),
  // 엘보를 지나 이어 세고, 세운 관은 따로, 옆구리의 가지
  ...at(3, [P('라', [0, 0, Z], [4850, 0, Z]), bend('엘보', [5000, 0, Z], [4850, 0, Z], [5000, 150, Z]), P('마', [5000, 150, Z], [5000, 2850, Z]), P('세움', [-500, 0, 100], [-500, 0, 2900]), slab('판라')]),
  // 그려진 행거 둘
  ...at(4, [P('바', [0, 0, Z], [7000, 0, Z]), { cls: 'DISCRETEACCESSORY', name: '행거 1', box: [[490, -60, 2440], [20, 120, 560]] }, { cls: 'DISCRETEACCESSORY', name: '행거 2', box: [[3390, -60, 2440], [20, 120, 560]] }, { cls: 'DISCRETEACCESSORY', name: '행거 3', box: [[6490, 300, 2440], [20, 120, 560]] }, slab('판바')]),
  // 짧은 토막을 사이에 둔 비킴과, 보온, 굽은 관
  ...at(5, [P('사', [0, 0, Z], [3000, 0, Z]), bend('엘보1', [3150, 0, Z], [3000, 0, Z], [3150, 150, Z]), P('짧', [3150, 150, Z], [3150, 350, Z]), bend('엘보2', [3150, 500, Z], [3150, 350, Z], [3300, 500, Z]), P('아', [3300, 500, Z], [6300, 500, Z]), { cls: 'COVERING', pre: 'INSULATION', name: '보온', path: [[3300, 500, Z], [6300, 500, Z]], sec: { d: 200, t: 50 } }, { name: '굽', path: [[9000, 0, Z], [10000, 0, Z]], sec: { d: 100 }, bend: [500, 90] }, slab('판사')]),
];
const SET: HangSet = { rows: [{ what: '배관, 덕트', gap: 3, rise: 3.5 }], tip: 0.9, leave: '급기' };
const mm = (v: number): number => Math.round(v * 1e4) / 10;
/** 줄마다: 자리(달대의 길이 · 무엇에) */
const told = ({ results, site: { runs, lines, around } }: HangsFound): Record<string, string> => Object.fromEntries(results.map((r) => [lines[r.line]!.pieces.map((p) => runs[p.run]!.name).join('+'), r.brief ? '짧음' : [...r.at.map((a) => `${mm(a.t)}${a.drawn ? '[그려짐]' : ''}${a.rods ? `(${a.rods.map((x) => `${mm(x.high - x.low)} ${x.by}`).join(', ')})` : ''}`), ...r.gaps.map((g) => `${mm(g.from)}~${mm(g.to)} ${g.by.map((b) => `${b.why} ${around.whom(b.id).name}`).join()}`)].join(' · ')]));

describe('파일에서', () => {
  let o: Opened;
  let host: CutHost;
  let counted: Counted;
  const solve = async (set: HangSet): Promise<HangBoard> => {
    counted.hangSet = set;
    const made = hangsMade(await counted.hangs(no), o.index);
    if ('why' in made) throw new Error(made.why);
    return made.board;
  };
  beforeAll(async () => {
    o = await opened(plantIfc(ITEMS));
    host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    counted = new Counted(host);
  });
  afterAll(() => o.c.dispose());

  it('간격 안의 가장 적은 수를 고르게 나누고, 막히면 간격 안에서 옮기고, 처음 닿는 것까지를 달대의 길이로 한다', async () => {
    const board = await solve(SET);
    // 가: 0.9 + 3 × 3 + 0.9에 10 m라 몫이 10 ÷ 10.8. 둘째는 덕트의 가(3800)에서 20 비킨 데
    // 나: 밑면 2350에서 보 밑 2700과 바닥판 3000까지. 몫은 4 ÷ 4.8
    // 라와 마: 꺾인 점에서 1500 안이라 1350. 몫은 4.85 ÷ 5.25와 2.7 ÷ 5.25
    // 다: 구멍의 두 가에서 20 비킨 데에 하나씩 두고 그 사이를 넘긴 것으로 적는다
    expect(told(board.found)).toEqual({
      가: '833.3(450 floor) · 3820(450 floor) · 6388.9(450 floor) · 9166.7(450 floor)',
      나: '750(350 beam, 350 beam) · 3250(650 floor, 650 floor)',
      다: '226.2(450 floor) · 980(450 floor) · 5020(450 floor) · 6543.1(450 floor) · 980~5020 hole 위판,edge 판다',
      라: '831.4(450 floor) · 3602.9(450 floor)', 마: '694.3(450 floor) · 2237.1(450 floor)', 세움: '475.5 · 2324.5',
      바: '500[그려짐] · 3400[그려짐] · 6169.2(450 floor)', 사: '514.3(450 floor) · 2228.6(450 floor)', 짧: '100(450 floor)', 아: '771.4(400 floor) · 2485.7(400 floor)',
    });
    expect([board.counts, board.found.stray, board.found.left]).toEqual([{ lines: 10, fresh: 22, drawn: 2, far: 0, moved: 1, more: 1, brief: 0, over: 0, open: 0 }, 1, 1]);
    expect(hangTell(board)).toEqual(['달 데가 없어 간격을 넘긴 데가 1곳 있습니다.', '막혀서 자리를 옮긴 행거가 1개 있습니다.', '이미 그려진 행거 2개를 세고 모자란 데만 더했습니다.', '형상이 없거나 굽었거나 단면을 재지 못해 셈하지 않은 것이 1개 있습니다.']);
  });
  it('짧은 토막을 건너뛰면 양쪽이 그만큼 가까워지고, 바닥판에 달지 않으면 보와 그 옆에만 달고, 비운 간격은 셈하지 않고 말한다', async () => {
    // 두 꺾인 점의 사이가 500: 저마다 (3000 − 500) ÷ 2 − 150 = 1100 안
    const short = told((await solve({ ...SET, short: 0.3 })).found);
    expect([short['사'], short['짧'], short['아']]).toEqual(['540(450 floor) · 2340(450 floor)', '짧음', '660(400 floor) · 2460(400 floor)']);
    const beam = await solve({ ...SET, noSlab: true, side: 0.15, most: 0.3 });
    expect([told(beam.found)['나'], told(beam.found)['가'], beam.counts.far]).toEqual(['450(350 side, 350 side) · 1150(350 side, 350 side) · 1150~4000 barred 판나', '0~10000 barred 판가,body 위 덕트', 2]);
    const blank = await solve({ rows: [{ what: '배관', to: 0.06, gap: 1 }, { what: '덕트', gap: 3 }], tip: 0.5, leave: '급기' });
    expect([blank.found.results.length, blank.blanks().map((b) => [b.run.name, b.count]), blank.found.idle.map((r) => r.what), hangTell(blank).at(-2)]).toEqual([1, [['가', 8], ['세움', 1]], ['배관'], '간격이 비어 셈하지 않은 줄이 9개 있습니다.']);
    counted.hangSet = { rows: SET.rows! };
    const lacks = [await counted.hangs(no), { ...blank.found, set: { tip: 1 } }, { ...blank.found, results: [] }, null].map((f) => ((m) => ('why' in m ? m.why : ''))(hangsMade(f as HangsFound, o.index)));
    expect(lacks.map((w) => w.slice(0, 12))).toEqual(['끝과 기기에서 첫 행거', '가장 먼 간격을 넣지 않아', '간격의 줄에 맞는 관이 ', '해석 기능이 멈춰 덕트와'].map((w) => w.slice(0, 12)));
  });
  it('표와 CSV와 평면과 이슈와 모형의 선과 앞 판과의 견줌이 같은 것을 말한다', async () => {
    const board = await solve({ ...SET, near: 0.05, bend: 1.2, room: 0.03, skip: '없는 것', pierce: true, most: 0.5 });
    const tables = board.tables();
    expect(tables.every((t) => t.rows.every((r) => r.length === t.heads.length))).toBe(true);
    // 덕트 하나는 한 줄, 배관 Ø100은 눕힌 것과 세운 것이 따로다. 그려진 것 둘을 빼고 18개
    expect(tables[0]!.rows.map((r) => [r[2], r[3], r[5], r[6], r[7], r[8]])).toEqual([['덕트', '600×300', '2', '', '4', '350 ~ 650'], ['배관', 'Ø100', '18', '2', '18', '400 ~ 450'], ['배관 · 세운 것', 'Ø100', '2', '', '', '']]);
    expect([tables[1]!.rows[0]!.slice(0, 2), tables[1]!.rows[0]!.at(-1)]).toEqual([['X1', expect.stringMatching(/^L\d+$/)], expect.stringContaining('바닥판의 구멍이나 샤프트 밑')]);
    const csv = board.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), csv.filter((r) => r[0] === '더할 행거').length, csv.filter((r) => r[0] === '그려진 행거').length, csv.filter((r) => r[0] === '간격을 넘긴 데').length]).toEqual([true, board.counts.fresh, 2, 1]);
    const pages = toEnd(board.lay(LOSS_PEN, { w: 150, h: 120 }))!;
    const texts = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect([texts.some((t) => /^H\d+$/.test(t)), texts.includes('X1'), texts.includes('줄의 처음 끝'), board.notes().length > 8]).toEqual([true, true, true, true]);
    const rows = hangRowsOf(board);
    expect([rows.length, hangIssues(board, new Map(), [0, 0, 0]).map((i) => i.title)]).toEqual([2, [expect.stringMatching(/^행거 · 간격을 넘긴 데 · X1 · 1층/), expect.stringMatching(/^행거 · 긴 달대 · 1층/)]]);
    const wires = board.wires(rows[1]!.results)!;
    // 나의 두 행거: 달대 둘과 가로대 하나씩
    expect([wires.positions.length, board.near(rows[1]!.results).length]).toEqual([2 * 3 * 6, 2]);
    // 앞 판에는 나의 보가 없다
    const was = await opened(plantIfc(ITEMS.filter((i) => i.name !== '보나'), { unit: 'ft', turn: 27, at: [410_000, -230_000, 12_000] }));
    const past: CutHost = { index: was.index, tree: was.tree, builder: was.b, vis: new Visibility(was.tree), client: was.c };
    const old = (await new Counted(past).hangs(no))!;
    const got = (await compareTable('hangs', host, counted, { counted: Object.assign(new Counted(past), {}), host: past, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, o.index.lengthUnit, no))!;
    was.c.dispose();
    expect([old.site.runs.length, got.changes.map((c) => c.how)]).toEqual([board.found.site.runs.length, ['1층 · 계통 없음 · 덕트 · 600×300: 행거 2개, 달대의 길이 650 → 행거 2개, 달대의 길이 350 ~ 650']]);
  });
});

it('고른 관을 한 달대에 묶는다: 모두 함께 지나는 데에만, 가장 좁은 간격으로, 달대는 두 바깥에 하나씩. 묶지 못한 것은 까닭을 말한다(127차)', async () => {
  const o = await opened(plantIfc([
    ...at(0, [P('급수', [0, 0, Z], [10000, 0, Z]), P('환수', [10000, 300, Z], [0, 300, Z]), P('급탕', [2000, 500, Z - 25], [10000, 500, Z - 25], 50), slab('판1')]),
    ...at(1, [P('먼가', [0, 0, Z], [6000, 0, Z]), P('먼나', [0, 1000, Z], [6000, 1000, Z]), slab('판2')]),
    ...at(2, [P('짧가', [0, 0, Z], [3000, 0, Z]), P('짧나', [2700, 200, Z], [6000, 200, Z]), slab('판3')]),
    ...at(3, [0, 1, 2].map((k) => P(`층${k}`, [0, k * 200, Z + 8 * k], [3000, k * 200, Z + 8 * k])).concat(slab('판4'))),
    // 둘의 사이를 지나는 다른 관이 가로대의 자리에 걸린다
    ...at(4, [P('걸가', [0, 0, Z], [3000, 0, Z]), P('걸나', [0, 400, Z], [3000, 400, Z]), P('밑의 관', [560, -1000, 2390], [560, 1000, 2390]), slab('판5')]),
  ]));
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  const ties = ['급수, 환수, 급탕', '환수, 급탕', '먼가, 먼나', '짧가, 짧나', '층', '없는 것', '걸가, 걸나'];
  counted.hangSet = hangSetOf({ rows: [{ what: '배관', to: 0.06, gap: 2 }, { what: '배관', gap: 3 }], tip: 0.9, ties, beside: 0.31, level: 0.01 });
  const made = hangsMade(await counted.hangs(no), o.index);
  counted.hangSet = { ...counted.hangSet, level: undefined as never };
  const blank = (await counted.hangs(no))!;
  o.c.dispose();
  if ('why' in made) throw new Error(made.why);
  const { board } = made;
  const { found } = board;
  // 급탕이 시작하는 2000부터 8 m: 끝에서 900, 사이는 급탕의 2 m. 몫은 8 ÷ 9.8. 달대는 −50 − 20과 525 + 20이라 사이 615, 밑면 2450에서 550
  const near = (v: number): unknown => expect.closeTo(v, 1);
  expect(found.ties.map((t) => [t.arms.length, Math.round((t.to - t.from) * 1e3), mm(t.bar), t.gap, t.at.map((a) => a.rods!.map((r) => mm(r.high - r.low)))])).toEqual([[3, 8000, 615, 2, Array(5).fill([550, 550])], [2, 3000, 540, 3, Array(2).fill([550, 550])]]);
  const of = (name: string): unknown[] => ((r) => r.at.map((a) => [mm(a.t), a.tie ?? '']))(found.results.find((r) => found.site.runs[found.site.lines[r.line]!.pieces[0]!.run]!.name === name)!);
  const shared = [734.7, 2367.3, 4000, 5632.7, 7265.3];
  // 급수는 앞의 2 m에 하나를 더 단다: 900 × 2734.7 ÷ 3900. 환수는 거꾸로 적혔다
  expect([of('급수'), of('급탕'), of('환수').at(-1)]).toEqual([[[near(631.1), ''], ...shared.map((t) => [near(t + 2000), 0])], shared.map((t) => [near(t), 0]), [near(9368.9), '']]);
  // 밑의 관(Ø100, 가운데 2390)이 가로대의 밑 40(2410부터)에 든다: 반폭 √(50² − 20²) = 45.8에서 20 비켜, 900 × 3 ÷ 4.8 = 562.5에서 625.8로
  expect(found.ties[1]!.at.map((a) => [mm(a.t), mm(a.moved?.by ?? 0)])).toEqual([[expect.closeTo(625.8, 0), expect.closeTo(63.3, 0)], [near(2437.5), 0]]);
  expect(found.untied.map((m) => [m.row, m.why, m.lines.length])).toEqual([['환수, 급탕', 'taken', 2], ['먼가, 먼나', 'apart', 2], ['짧가, 짧나', 'short', 2], ['층', 'high', 3], ['없는 것', 'few', 0]]);
  // 묶은 행거는 한 번만 센다
  expect([board.posts.filter((p) => p.tie).length, board.counts.fresh, blank.ties.length]).toEqual([7, 7 + found.results.reduce((n, r) => n + r.at.filter((a) => a.tie === undefined).length, 0), 0]);
  const tables = board.tables();
  expect([tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), tables[1]!.rows[0]!.slice(3), board.csv().every((r, _, l) => r.length === l[0]!.length), hangTell(board).filter((x) => x.includes('묶'))]).toEqual([true, ['8000', '2000', '5', '615', '0', '급수 · 환수 · 급탕'], true, expect.arrayContaining(['한 달대에 묶은 것은 2곳이고 행거 7개입니다.', expect.stringMatching(/^묶지 못한 것: 짧가, 짧나 \(함께 지나는 데가 짧음 · L\d+, L\d+\)$/)])]);
  const texts = toEnd(board.lay(LOSS_PEN, { w: 150, h: 120 }))!.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
  const wires = board.wires([found.results.find((r) => r.line === found.ties[0]!.arms[2]!.line)!])!;
  expect([texts.includes('한 달대에 묶은 것'), wires.positions.length]).toEqual([true, 5 * 3 * 6]);
});

it('돌린 피트 파일에서도 엘보 둘 사이의 짧고 넓은 덕트는 두 이음에 다 든다: 꺾인 점에서 간격의 절반 안', async () => {
  const R = { w: 600, h: 300 };
  const D = (name: string, p: P3, q: P3): Item => ({ cls: 'DUCTSEGMENT', name, path: [p, q], sec: R });
  const E = (name: string, a: P3, c: P3, b: P3): Item => ({ cls: 'DUCTFITTING', pre: 'BEND', name, pieces: [[a, c, R], [c, b, R]] });
  const o = await opened(plantIfc([D('자', [0, 0, Z], [980, 0, Z]), E('엘보3', [980, 0, Z], [1380, 0, Z], [1380, 400, Z]), D('차', [1380, 400, Z], [1380, 550, Z]), E('엘보4', [1380, 550, Z], [1380, 950, Z], [1780, 950, Z]), D('카', [5780, 950, Z], [1780, 950, Z]), slab('판자')], { unit: 'ft', turn: 27, at: [410_000, -230_000, 12_000] }));
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  counted.hangSet = SET;
  const found = (await counted.hangs(no))!;
  o.c.dispose();
  // 저마다 1500 − 400 = 1100과 끝의 900: 0.98 ÷ 2.0과 4 ÷ 5
  expect([found.site.joints.length, told(found)]).toEqual([2, { 자: '441(650 floor, 650 floor)', 차: '75(650 floor, 650 floor)', 카: '720(650 floor, 650 floor) · 3120(650 floor, 650 floor)' }]);
});
it('구멍의 귀가 달대의 둘레에 조금만 들어도, 곁의 더 낮은 보의 옆면에 닿아도 달 수 없고, 나란한 덕트를 받친 행거는 제 것이 아니다', async () => {
  const D = (name: string, y: number): Item => ({ cls: 'DUCTSEGMENT', name, path: [[0, y, Z], [800, y, Z]], sec: { w: 600, h: 300 } });
  const beam = (name: string, x: number, y: number, z: number): Item => ({ cls: 'BEAM', name, box: [[x, y, z], [3000, 200, 3000 - z]] });
  const o = await opened(plantIfc([
    // 1.7 m에 하나: 800 ~ 900 안. 구멍의 귀 (865, 15)에서 x로 20 비킨 845
    ...at(0, [P('귀', [0, 0, Z], [1700, 0, Z]), slab('판귀', 3000, { voids: [[865, 15, 400, 400]] })]),
    // 밑이 2700인 보에 달고, 10 옆에서 시작하는 밑이 2650인 보의 끝(840)에서 20 비킨 820
    ...at(1, [P('낮', [0, 0, Z], [1700, 0, Z]), beam('보위', -1000, -100, 2700), beam('보밑', 840, 10, 2650), slab('판낮')]),
    // 20 떨어져 나란한 두 덕트: 사이로는 달대가 지나지 못하고, 받친 행거는 앞의 것뿐이다
    ...at(2, [D('앞', 0), { cls: 'DISCRETEACCESSORY', name: '행거 1', box: [[390, -310, 2330], [20, 620, 20]] }, D('뒤', 620), slab('판뒤')]),
  ]));
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  counted.hangSet = { ...SET, room: 0.02 };
  const found = (await counted.hangs(no))!;
  o.c.dispose();
  expect(told(found)).toEqual({ 귀: '845(450 floor)', 낮: '820(150 beam)', 앞: '400[그려짐]', 뒤: '0~800 body 앞' });
});
it('위로 민 낮은 상자는 누운 덕트일 수 있어 세지 않고, 엘보에 선 짧은 토막은 세운 관이라 그 앞의 첫 행거가 간격의 절반 안이다', async () => {
  const R = { w: 600, h: 300 };
  const o = await opened(plantIfc([
    { cls: 'DUCTSEGMENT', name: '낮은 상자', box: [[0, -2300, 2350], [4000, 600, 300]] },
    { cls: 'DUCTSEGMENT', name: '누움', path: [[0, 0, Z], [2000, 0, Z]], sec: R },
    { cls: 'DUCTFITTING', pre: 'BEND', name: '엘보', pieces: [[[2000, 0, Z], [2400, 0, Z], R], [[2400, 0, Z], [2400, 0, 2900], R]] },
    { cls: 'DUCTSEGMENT', name: '짧게 섬', path: [[2400, 0, 2900], [2400, 0, 3350]], sec: R },
    slab('판', 3500),
  ]));
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  counted.hangSet = { rows: [{ what: '*', gap: 1.6, rise: 2 }], tip: 0.9 };
  const found = (await counted.hangs(no))!;
  o.c.dispose();
  // 꺾인 점에서 800이라 끝에서 400 안. 2 ÷ (0.9 + 1.6 + 0.4)에서 둘: 620.7과 1724.1
  // 선 토막도 그 이음에서는 좁은 쪽 간격을 따른다: 450 × 400 ÷ (400 + 900)
  expect([found.site.mute.length, told(found)]).toEqual([1, { 누움: '620.7(1150 floor, 1150 floor) · 1724.1(1150 floor, 1150 floor)', '짧게 섬': '138.5' }]);
});
it('행거가 받는 무게(130차): 이웃한 행거까지의 절반씩이고, 밸브는 가까운 쪽이 더, 꺾인 데는 편 길이로, 가지의 첫 사이의 절반은 본관이 받는다', async () => {
  const o = await opened(plantIfc([
    // 밸브 12 kg이 1.5 m에. 행거는 3/7, 3, 39/7 m
    ...at(0, [P('곧1', [0, 0, Z], [1400, 0, Z]), { cls: 'VALVE', pre: 'ISOLATING', name: '게이트', pieces: [[[1400, 0, Z], [1600, 0, Z], { d: 120 }]] }, P('곧2', [1600, 0, Z], [6000, 0, Z]), slab('판곧')]),
    // 본관의 2 m에 바로 붙은 가지 2 m: 본관의 행거도 3/7, 3, 39/7
    ...at(1, [P('본', [0, 0, Z], [6000, 0, Z]), P('가지', [2000, 50, Z], [2000, 2050, Z]), slab('판본')]),
    // 짧아서 달지 않은 토막뿐이면 받칠 행거가 없다
    ...at(2, [P('외톨', [0, 0, Z], [600, 0, Z]), slab('판외')]),
    ...at(3, [P('모름', [0, 0, Z], [900, 0, Z], 60), slab('판모')]),
  ]));
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  const set: HangSet = { rows: [{ what: '배관', gap: 3 }], tip: 0.5, short: 0.7, loads: [{ what: '배관', from: 0.1, to: 0.1, kgm: 10, most: 29 }], hefts: [{ what: '게이트, 체크', kg: 12 }], bear: 5 };
  const solve = async (more: Partial<HangSet> = {}): Promise<HangBoard> => ((counted.hangSet = { ...set, ...more }), (hangsMade(await counted.hangs(no), o.index) as { board: HangBoard }).board);
  const board = await solve();
  const { runs, lines } = board.found.site;
  const got = (b: HangBoard): unknown => Object.fromEntries(b.found.results.map((r) => [runs[lines[r.line]!.pieces[0]!.run]!.name, r.at.map((a) => a.load?.kg)]));
  const near = (...l: number[]): unknown[] => l.map((v) => expect.closeTo(v, 2));
  // 곧: 관 58 kg과 밸브 12 kg. 밸브의 몫은 1.5 ÷ (18/7) = 7/12와 5/12
  // 가지: 본관의 축까지 50 mm는 본관의 속이라 무게가 없고 거리만 더한다. 첫 행거까지의 무게에서 그 행거가 받지 않은 것이 본관의 2 m에 얹혀 7/18과 11/18로 나뉜다
  const own = board.found.results.find((r) => runs[lines[r.line]!.pieces[0]!.run]!.name === '가지')!.at.map((a) => a.t);
  const first = own[0]! * 10;
  const held = (first * (own[0]! / 2 + 0.05)) / (own[0]! + 0.05);
  const span = (own[1]! - own[0]!) * 5;
  expect(got(board)).toEqual({ 곧1: near(22.976, 29.881, 17.143), 본: near(17.143 + ((first - held) * 7) / 18, 25.714 + ((first - held) * 11) / 18, 17.143), 가지: near(held + span, span + (2 - own[1]!) * 10), 외톨: [], 모름: [undefined] });
  expect([board.counts.over, board.found.loads!.lost, board.found.loads!.bare, hangRowsOf(board).map((r) => [r.what, r.sub])]).toEqual([1, expect.closeTo(6, 6), 1, [['무거운 행거', expect.stringMatching(/^받는 무게 29\.9 kg · 받아도 되는 무게 29 kg · H\d+$/)]]]);
  expect(hangTell(board)).toEqual(expect.arrayContaining(['받아도 되는 무게를 넘은 행거가 1개 있습니다.', '무게를 모르는 관이 1개 있어 거기 걸친 행거는 무게를 셈하지 않았습니다.']));
  const tables = board.tables();
  expect([tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), board.csv().every((r, _, l) => r.length === l[0]!.length), board.notes().filter((x) => x.includes('무게')).length]).toEqual([true, true, 4]);
  // 밸브의 무게를 넣지 않으면 그 길이만큼 관이다. 가지를 빼 두면 본관의 행거에 빠졌다고 적는다
  const bare = await solve({ hefts: [], leave: '가지' });
  expect([(got(bare) as Record<string, unknown>)['곧1'], bare.found.loads!.plain, bare.posts.filter((p) => p.one.load?.open).length, bare.counts.open]).toEqual([near(17.143, 25.714, 17.143), 1, 2, 2]);
  o.c.dispose();
});
it('무게의 줄: 1 m의 무게나 두께에서, 피트 파일은 lb로', () => {
  const [kg, lb] = [heftUnit(false), heftUnit(true)];
  const rows = loadRows('배관 | 165.2 | 5 x 7850 + 1000 | 200\n덕트 | * | 0.6×7850\n트레이 | -300 | 12.5', 1e-3, kg) as never[];
  expect([rows, loadText(rows, 1e-3, kg)]).toEqual([[{ what: '배관', from: expect.closeTo(0.1652, 9), to: expect.closeTo(0.1652, 9), wall: 0.005, stuff: 7850, fill: 1000, most: 200 }, { what: '덕트', wall: expect.closeTo(0.0006, 12), stuff: 7850 }, { what: '트레이', to: 0.3, kgm: 12.5 }], '배관 | 165.2 | 5 x 7850 + 1000 | 200\n덕트 | * | 0.6 x 7850\n트레이 | -300 | 12.5']);
  // π/4 × (165.2² − 155.2²) × 7850과 속의 물, 네모 덕트는 둘레 × 두께, 트레이는 두께로 내지 않는다
  const ring = (Math.PI / 4) * (0.1652 ** 2 - 0.1552 ** 2) * 7850 + (Math.PI / 4) * 0.1552 ** 2 * 1000;
  expect([perMetre(rows[0]!, { kind: 'pipe', round: true, w: 0.1652, h: 0.1652 }), perMetre(rows[1]!, { kind: 'duct', round: false, w: 0.6, h: 0.3 }), perMetre(rows[1]!, { kind: 'tray', round: false, w: 0.6, h: 0.3 })]).toEqual([expect.closeTo(ring, 6), expect.closeTo((0.6 * 0.3 - 0.5988 * 0.2988) * 7850, 6), undefined]);
  expect((loadRows('pipe | 4 | 16.3 | 500', 0.0254, lb) as { kgm: number; most: number }[]).map((r) => [r.kgm, r.most])).toEqual([[expect.closeTo((16.3 * 0.45359237) / 0.3048, 6), expect.closeTo(226.796185, 6)]]);
  expect(['배관 | *', '배관 | * | 무거움', '배관 | * | 5 x', '배관 | * | 5 x 7850 + ', '배관 | * | 1 | 0', '배관 | 큰 | 1', '배관 | * | 1\n배관 | | 2'].map((t) => ((r) => (Array.isArray(r) ? r.length : [r.line, r.why]))(loadRows(t, 1e-3, kg)))).toEqual([[1, 'cells'], [1, 'load'], [1, 'load'], [1, 'load'], [1, 'most'], [1, 'size'], [2, 'twice']]);
  const set: HangSet = { loads: rows, hefts: [{ what: '밸브', kg: 18 }], bear: 100, bearTie: 300 };
  expect(hangSetOf(JSON.parse(JSON.stringify({ ...set, loads: [...rows, { what: '배관' }, { what: '', kgm: 3 }, { what: '관', wall: 0.005 }], hefts: [...set.hefts!, { what: '티', kg: -1 }] })))).toEqual(set);
});
it('놓는 셈: 간격이 다른 데를 걸치면 좁은 쪽, 막힌 데가 길면 두 가, 달 데가 없으면 온 길이', () => {
  const parts = [{ from: 0, to: 4, gap: 3 }, { from: 4.1, to: 7, gap: 1.5 }];
  expect([0.5, 2, 3.5, 6].map((t) => reachFrom(parts, t))).toEqual([3.5, 4.1, 5, 7.5]);
  const near = (v: number): unknown => expect.closeTo(v, 6);
  expect(placeHangs({ long: 10, parts: [{ from: 0, to: 10, gap: 3 }], lead: [0.5, 0.5], free: [[0, 10]] }).at.map((a) => a.t)).toEqual([0.5, 3.5, 6.5, 9.5].map(near));
  expect(placeHangs({ long: 10, parts: [{ from: 0, to: 10, gap: 3 }], lead: [0.5, 0.5], free: [[0, 2], [6, 9]] })).toEqual({ at: [2 / 7, 2, 6, 9].map((t) => ({ t: near(t) })), voids: [{ from: 2, to: 6, most: 3 }, { from: 9, to: 10, most: 0.5, end: 1 }] });
  expect(placeHangs({ long: 4, parts: [{ from: 0, to: 4, gap: 3 }], lead: [0.5, 0.5], free: [] })).toEqual({ at: [], voids: [{ from: 0, to: 4, most: 0.5, end: 'both' }] });
  expect(placeHangs({ long: 4, parts: [{ from: 0, to: 4, gap: 3 }], lead: [0.5, 0.5], free: [[1, 3.8]] })).toEqual({ at: [{ t: 1 }, { t: near(3.571428571) }], voids: [{ from: 0, to: 1, most: 0.5, end: 0 }] });
});
it('넣는 글: 앞의 줄부터, 갈래의 말은 갈래만, 크기의 두 끝을 품는다', () => {
  const rows = hangRows('배관 | -50 | 2000 | 3000\nPipes | 50- | 3000\n덕트, 급기 | * | 2400\n트레이 | 300 | - | 1500', 1e-3);
  expect([rows, hangText(rows as never, 1e-3)]).toEqual([[{ what: '배관', to: 0.05, gap: 2, rise: 3 }, { what: 'Pipes', from: 0.05, gap: 3 }, { what: '덕트, 급기', gap: 2.4 }, { what: '트레이', from: 0.3, to: 0.3, rise: 1.5 }], '배관 | -50 | 2000 | 3000\nPipes | 50- | 3000\n덕트, 급기 | * | 2400\n트레이 | 300 |  | 1500']);
  expect(['배관', '| 50 | 1000', '배관 | 큰 것 | 1000', '배관 | 50 | 1,000', '배관 | 50 | 0', '배관 | 50 |', '배관 | | 1\n배관 | * | 2', 'a | b | 1 | 2 | 3'].map((t) => ((r) => (Array.isArray(r) ? r.length : [r.line, r.why]))(hangRows(t, 1e-3)))).toEqual([[1, 'blank'], [1, 'cells'], [1, 'size'], [1, 'gap'], [1, 'gap'], [1, 'blank'], [2, 'twice'], [1, 'cells']]);
  const pick = (kind: 'pipe' | 'duct' | 'conduit' | 'tray' | undefined, size: number, words = ''): number => (rows as never[]).indexOf(rowFor(rows as never, { kind, size, words }) as never);
  expect([pick('pipe', 0.05), pick('pipe', 0.0603), pick('conduit', 0.05, '전선관'), pick(undefined, 0.2, '급기 1'), pick('tray', 0.3004), pick('tray', 0.31)]).toEqual([0, 1, -1, 2, 3, -1]);
  const set: HangSet = { rows: [{ what: '*', gap: 3 }], tip: 0.5, near: 0.1, side: 0.15, noBeam: true, pierce: true, skip: '조명', drawn: '걸이' };
  expect([hangSetOf(JSON.parse(JSON.stringify({ ...set, most: -1, room: '넓게', noSlab: 1, rows: [...set.rows!, { what: '' }, { what: '배관' }, 3] }))), formOf({ name: 'x', plans: [], sides: false, cuts: false, tables: ['hangs'], ticks: [], sheet: null, hang: set })?.hang]).toEqual([set, set]);
});

it('막힌 데의 꼭 끝으로 옮긴 행거에도 달대의 길이를 적는다(136차)', async () => {
  const main = { w: 600, h: 300 };
  const arm = { w: 400, h: 200 };
  const duct = (name: string, p: P3, q: P3, sec: Item['sec'] = main): Item => ({ cls: 'DUCTSEGMENT', name, path: [p, q], sec });
  const tee = (name: string, x: number): Item => ({ cls: 'DUCTFITTING', pre: 'JUNCTION', name, pieces: [[[x - 150, 0, Z], [x + 150, 0, Z], main], [[x, 0, Z], [x, 380, Z], arm]] });
  const o = await opened(plantIfc([
    duct('앞', [0, 0, Z], [4950, 0, Z]), tee('티1', 5100), duct('가운데', [5250, 0, Z], [7340, 0, Z]), tee('티2', 7490), duct('뒤', [7640, 0, Z], [11780, 0, Z]), duct('가지', [7490, 380, Z], [7490, 2470, Z], arm),
    { cls: 'BEAM', name: '보', box: [[7570, -8800, 2800], [300, 17600, 400]] }, slab('판', 6400),
  ], { turn: 27, at: [410_000, -230_000, 12_000] }));
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  counted.hangSet = hangSetOf({ rows: [{ what: '덕트', gap: 1.8 }], tip: 0.8, room: 0.05, most: 0.3 });
  const found = (await counted.hangs(no))!;
  o.c.dispose();
  const long = found.results.find((r) => r.at.length > 4)!;
  // 가지의 옆 7690에서 50 비킨 7740. 돌린 건물과 측량 좌표에서는 반올림만큼 막힌 쪽으로 들어 달대가 비고 긴 달대라는 말도 빠졌다. 보의 밑 2800에서 덕트의 밑 2350까지라 가장 긴 달대 300을 넘는다
  const own = long.at.filter((a) => a.moved);
  expect(own.map((a) => [mm(a.t), a.rods!.map((r) => mm(r.high - r.low)), a.far])).toEqual([[7740, [450, 450], true]]);
});
