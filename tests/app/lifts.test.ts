/**
 * 양중 검토(127차 — liftbook.ts · liftgauge.ts · liftjobs.ts · liftsheet.ts): 표(mm)에서 지은 파일을 진짜 모델 워커로 읽고, 무게와 무게 중심과 반경과 정격과 답이 손으로 낸 것과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 liftdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { chartRows, chartText, craneRows, craneText, FEET, lacksOf, type LiftSet, liftSetOf, METRIC, stuffRows, weightRows, weightText, yardRows, yardText } from '../../src/app/liftbook';
import { liftIssues, liftsMade, liftTell } from '../../src/app/liftdlg';
import { bulkBelow, bulkOf, type LiftPost, ratedAt, tryPost } from '../../src/app/liftgauge';
import type { LiftsFound } from '../../src/app/liftjobs';
import type { LiftBoard } from '../../src/app/liftsheet';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { box2, liftIfc, type LiftItem } from './lifthouse';
import { opened, type Opened } from './modelcheck';
import { type El, type Mat, solidIfc } from '../worker/solidifc';

const no = (): boolean => false;
const C = '콘크리트 C24';
/** 크레인 A는 (0, 0), B는 (40, 0). 표는 5 m 20 t · 10 m 10 t · 20 m 4 t */
const SET: LiftSet = {
  what: '*', stuffs: [{ what: '콘크리트', kg: 2400 }, { what: '단열재', kg: 30 }, { what: '강재', kg: 7850 }], hook: 300, gear: 200, use: 0.8, sling: 3, clear: 1, noYard: true,
  charts: [{ name: '긴 붐', near: 3, rows: [{ r: 5, kg: 20_000, high: 28 }, { r: 10, kg: 10_000, high: 26 }, { r: 20, kg: 4000, high: 20 }] }],
  cranes: [{ name: 'A', x: 0, y: 0, z: 0, charts: ['긴 붐'] }, { name: 'B', x: 40, y: 0, z: -2, charts: ['긴 붐', '없는 표'] }, { name: '빈 자리', x: 20, y: 0, z: 0, charts: [] }],
};
const ITEMS: LiftItem[] = [
  // 0.4 × 0.6 × 8 = 1.92 m³ = 4608 kg. 무게 중심 (14, 0.2): A에서 14.001
  { cls: 'BEAM', name: '보', ring: box2(400, 600), h: 8000, stuff: C, axes: [[0, 1, 0], [1, 0, 0]], at: [10_000, 0, 2400] },
  // 켜마다 무겁다: 창을 뺀 10.56 m² × (0.15 × 2400 + 0.05 × 30) = 3817.44 kg. y는 (360 × 75 + 1.5 × 175) ÷ 361.5
  { cls: 'WALL', name: '벽', ring: box2(4000, 200), h: 3000, layers: [{ name: C, thick: 150 }, { name: '단열재', thick: 50 }], cuts: [[[1000, -10, 900], [1200, 300, 1200]]], at: [4000, 0, 0] },
  // ㄴ자: 18 m² × 0.2 × 2400 = 8640 kg. 무게 중심 (2.333, 1.833)에서 +30
  { cls: 'SLAB', name: '판', ring: [[0, 0], [6000, 0], [6000, 2000], [2000, 2000], [2000, 5000], [0, 5000]], h: 200, stuff: C, storey: 1, at: [30_000, 0, 0], type: 'PC판' },
  { cls: 'ELEMENTASSEMBLY', name: '모듈', at: [46_000, 0, 0] },
  { cls: 'UNITARYEQUIPMENT', name: '공조기', ring: box2(2000, 1000), h: 1500, net: 800, within: 3, at: [46_000, 0, 0] },
  { cls: 'MEMBER', name: '틀', ring: box2(3000, 100), h: 100, stuff: '강재 SS275', within: 3, at: [46_000, 1200, 0] },
  { cls: 'VALVE', name: '밸브', ring: box2(100, 100), h: 100, within: 3, at: [48_500, 0, 0] },
  // 모듈의 틀이 따로 또 적혔다
  { cls: 'MEMBER', name: '틀 사본', ring: box2(3000, 100), h: 100, stuff: '강재 SS275', at: [46_000, 1200, 0] },
  { cls: 'SLAB', name: '열린 판', ring: box2(1000, 1000), h: 100, open: true, stuff: C, at: [9000, 9000, 0] },
  // 형상은 288 kg인데 400 kg이라고 적혔다
  { cls: 'BEAM', name: '적힌 보', ring: box2(200, 300), h: 2000, stuff: C, net: 400, at: [5000, 5000, 0] },
  { cls: 'COLUMN', name: '모르는 기둥', ring: box2(400, 400), h: 3000, stuff: '모르는 재료', at: [0, 12_000, 0] },
  { cls: 'STAIR', name: '계단', at: [0, 0, 0] },
  { cls: 'STAIRFLIGHT', name: '계단참', ring: box2(1000, 1000), h: 200, stuff: C, within: 11, at: [-6000, 0, 0] },
  { cls: 'BEAM', name: '빈 보', stuff: C, at: [0, 0, 0] },
];
const TASKS = [['PC 세우기', [0, 2]], ['마감', [1]]] as const;
const r1 = (v: number | undefined): number | undefined => (v === undefined ? undefined : Number(v.toFixed(1)));
const byName = (f: LiftsFound): Record<string, unknown[]> => Object.fromEntries(f.results.map((r) => [r.piece.name, [r.state, r1(r.piece.kg), r.best?.crane, r1(r.best?.put), r.best?.rated]]));

describe('파일에서', () => {
  let o: Opened;
  let host: CutHost;
  let counted: Counted;
  const solve = async (set: LiftSet): Promise<LiftBoard> => {
    counted.liftSet = set;
    const made = liftsMade(await counted.lifts(no), o.index);
    if ('why' in made) throw new Error(made.why);
    return made.board;
  };
  beforeAll(async () => {
    o = await opened(liftIfc(ITEMS, { tasks: TASKS }));
    host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    counted = new Counted(host);
  });
  afterAll(() => o.c.dispose());

  it('무게와 무게 중심은 재료와 켜와 개구부에서 내고, 반경은 무게 중심까지이고, 두 줄의 사이는 더 먼 줄의 정격이다', async () => {
    const board = await solve(SET);
    const { found } = board;
    // 보는 4608 + 500 = 5108: A의 14 m는 20 m의 줄이라 4000. B에서는 26 m라 표 밖. 빈 자리 (20, 0)에서는 6.003 m라 10 m의 줄 10 t에 8 t까지
    expect(byName(found)).toEqual({
      보: ['no', 4608, 'A', 14, 4000], 벽: ['ok', 3817.4, 'A', 6.1, 10_000], 판: ['tight', 8640, 'B', 7.9, 10_000], 모듈: ['blind', undefined, 'B', 7, 10_000], '열린 판': ['blind', undefined, 'A', 14.1, 4000], '적힌 보': ['ok', 400, 'A', 7.2, 10_000], '모르는 기둥': ['blind', undefined, 'A', 12.2, 4000], 계단참: ['ok', 480, 'A', 5.5, 10_000],
    });
    const of = (name: string): LiftsFound['results'][number] => found.results.find((r) => r.piece.name === name)!;
    const at = (name: string): unknown[] => of(name).piece.cg.map((v) => Number(v.toFixed(3)));
    expect([at('보'), at('벽').slice(0, 2), at('판')]).toEqual([[14, 0.2, 2.7], [expect.closeTo((12 * 6 - 1.44 * 5.6) / 10.56, 3), expect.closeTo((360 * 0.075 + 1.5 * 0.175) / 361.5, 3)], [32.333, 1.833, 3.1]]);
    // 옮기면 되는 자리, 적힌 것과 형상에서 낸 것, 모르는 것, 모듈 속 철물이 따로 또 적힌 것
    expect([of('보').moves.map((m) => [m.crane, m.to, r1(m.try.put)]), [of('적힌 보').piece.drawn, of('적힌 보').piece.told].map(r1), of('모듈').piece.blank.map((b) => b.why), r1(of('모듈').piece.least), of('열린 판').piece.blank[0]!.why, found.twins, found.bare]).toEqual([[['A', '빈 자리', 6], ['B', '빈 자리', 6]], [288, 400], ['bare'], 1035.5, 'shape', 1, 1]);
    // 후크: 판의 윗면 3.2 + 비울 1 + 매다는 3에서 B가 놓인 −2를 뺀 9.2. 표는 10 m의 줄 26
    expect([r1(of('판').best!.need), of('판').best!.have]).toEqual([9.2, 26]);
    expect([board.counts, found.stuffs]).toEqual([{ ok: 3, tight: 1, hit: 0, low: 0, no: 1, out: 0, blind: 3 }, [{ stuff: '모르는 재료', count: 1 }]]);
    expect(liftTell(board)).toEqual(['못 드는 것이 1개 있습니다.', '정격 안이지만 쓸 몫을 넘은 것이 1개 있습니다.', '무게를 몰라 답하지 못한 것이 3개 있습니다.', '단위 무게를 모르는 재료: 모르는 재료 (1)', '정격 표에 없는 이름: 없는 표', '형상이 없어 표에 없는 부재가 1개 있습니다.']);
  });
  it('이름과 종류와 층과 공정표의 일로 고르고, 모듈을 풀고, 하나의 무게를 넣는다. 빈 것은 셈하지 않고 말한다', async () => {
    const names = async (more: LiftSet): Promise<string[]> => (await solve({ ...SET, ...more })).found.results.map((r) => r.piece.name).sort();
    expect(await names({ what: '보, 모듈' })).toEqual(['모듈', '보', '적힌 보']);
    expect([await names({ what: 'pc판' }), await names({ floors: '2층' }), await names({ what: '설비' }), await names({ what: '*', leave: '보, 기둥, 바닥판, 계단' })]).toEqual([['판'], ['판'], ['모듈'], ['모듈', '벽']]);
    const task = await solve({ ...SET, task: 'PC, 없는 일' });
    expect([task.found.results.map((r) => r.piece.name).sort(), task.found.lostTasks]).toEqual([['보', '판'], ['없는 일']]);
    // 풀면 틀과 공조기와 밸브를 저마다 든다. 사본은 틀과 같은 것이라 하나뿐이다
    expect(await names({ apart: true, what: '모듈, 틀, 공조기, 밸브' })).toEqual(['공조기', '밸브', '틀']);
    const each = byName((await solve({ ...SET, what: '모듈', each: [{ what: '밸브', kg: 100 }] })).found);
    const whole = byName((await solve({ ...SET, what: '모듈', each: [{ what: '모듈', kg: 9000 }] })).found);
    // 800 + 235.5 + 100. 통째로 9 t이면 B의 7 m에서 8 t을 넘는다
    expect([each['모듈']!.slice(0, 2), whole['모듈']!.slice(0, 2)]).toEqual([['ok', 1135.5], ['tight', 9000]]);
    counted.liftSet = { what: '보' };
    const lacks = liftsMade(await counted.lifts(no), o.index);
    const { noYard: _, stuffs: __, ...rest } = SET;
    counted.liftSet = { ...rest, charts: [], what: ' ' };
    const more = liftsMade(await counted.lifts(no), o.index);
    counted.liftSet = { ...SET, what: '없는 이름' };
    const miss = liftsMade(await counted.lifts(no), o.index);
    expect([lacks, more, miss, liftsMade(null, o.index)].map((m) => ('why' in m ? m.why : ''))).toEqual([
      '비어 있어 셈하지 않았습니다: 후크의 무게, 매다는 도구의 무게, 정격에서 쓸 몫, 정격 표, 크레인의 자리와 그 정격 표, 쌓아 두는 곳', '비어 있어 셈하지 않았습니다: 들 것, 정격 표, 크레인의 자리와 그 정격 표, 쌓아 두는 곳',
      expect.stringMatching(/^넣은 말에 맞는 것이 없어/), expect.stringMatching(/^해석 기능이 멈춰/),
    ]);
  });
  it('표와 CSV와 평면과 이슈와 모형의 선과 앞 판과의 견줌이 같은 것을 말한다', async () => {
    const { noYard: _, ...rest } = SET;
    const board = await solve({ ...rest, yards: [{ name: '야적장', x: 3, y: -4, x1: 6, y1: -2 }, { name: '뒤', x: 45, y: 3 }] });
    const tables = board.tables();
    expect([tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), tables.map((t) => t.mark)]).toEqual([true, ['크레인마다', '들지 못하거나 빠듯한 것', '드는 것마다', '적힌 무게와 견줌', '셈한 조건']]);
    // A의 야적장은 가장 먼 귀 (6, −4)까지 7.211
    const wall = tables[2]!.rows.find((r) => r[2] === '벽')!;
    expect(wall.slice(3, 15)).toEqual(['3.817', '4.317', '○ 들 수 있음', 'A', '긴 붐', '7.21', '6.06', '10', '3.683', '54', '7', '26']);
    expect(tables[1]!.rows.find((r) => r[2] === '보')!.slice(3)).toEqual(['× 정격을 넘음', '5.108', 'A · 긴 붐', expect.any(String), '정격을 넘은 무게 1.108 t']);
    const csv = board.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), csv.length, csv.find((r) => r[3] === '보')!.slice(7, 20)]).toEqual([true, 9, [4.608, null, null, 4.608, 5.108, '정격을 넘음', 'A', '긴 붐', '야적장', 7.211, 14.001, 4, 3.2]]);
    const texts = toEnd(board.lay(LOSS_PEN, { w: 150, h: 120 }))!.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect([texts.some((t) => /^P\d+$/.test(t)), texts.includes('정격을 넘음'), texts.some((t) => t === '10 m: 10 t'), texts.includes('야적장'), board.notes().length > 8]).toEqual([true, true, true, true, true]);
    const issues = liftIssues(board, new Map(), [0, 0, 0]);
    expect(issues.map((i) => [i.title, i.description])).toEqual([[expect.stringMatching(/^양중 · 정격을 넘음 · 1층 · P\d+ · 보$/), expect.stringContaining('정격을 넘은 무게 1.108 t')]]);
    expect(board.wires(board.found.results.filter((r) => r.piece.name === '보'))!.positions.length).toBe(3 * 6);
    // 앞 판에서는 보가 짧았다: 5 m에 2880 kg, 반경 12.5 m에서 3380 ÷ 3200
    const was = await opened(liftIfc(ITEMS.map((i) => (i.name === '보' ? { ...i, h: 5000 } : i)), { unit: 'ft' }));
    const past: CutHost = { index: was.index, tree: was.tree, builder: was.b, vis: new Visibility(was.tree), client: was.c };
    const got = (await compareTable('lifts', host, counted, { counted: new Counted(past), host: past, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, o.index.lengthUnit, no))!;
    was.c.dispose();
    expect(got.changes.map((c) => c.how)).toEqual(['1층 · 보: 2.88 t 쓸 몫을 넘음 (A) → 4.608 t 정격을 넘음 (A)']);
  });
});

it('꺾이거나 굽은 켜 벽은 켜마다의 몫으로 무게를 내고, 무게 중심이 켜의 쪽으로 치우친 만큼 반경에 더한다', async () => {
  const mat: Mat = { layers: [['콘크리트', 150], ['단열재', 50]], use: [2, 1, 0] };
  const arc = (r: number, a: number, b: number): { arc: [number, number, number, number, number] } => ({ arc: [0, 0, r, a, b] });
  const els: El[] = [
    { g: 1, items: [{ poly: [[0, 0], [3000, 0], [3000, 2000], [2800, 2000], [2800, 200], [0, 200]], h: 2400 }], line: [[0, 0], [3000, 0], [3000, 2000]], mat },
    { g: 2, items: [{ plan: [arc(5000, 0, 90), [[0, 5000], [0, 4800]], arc(4800, 90, 0), [[4800, 0], [5000, 0]]], h: 2400 }], axis: [arc(5000, 0, 90)], mat, at: [20_000, 0, 0] },
  ];
  const o = await opened(solidIfc(els));
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  counted.liftSet = SET;
  const found = (await counted.lifts(no))!;
  o.c.dispose();
  const ring = (a: number, b: number): readonly [number, number] => [(Math.PI / 4) * (a * a - b * b), (a ** 3 - b ** 3) / 3];
  const [inner, outer] = [ring(4.85, 4.8), ring(5, 4.85)];
  // ㄴ자: 콘크리트 0.45 + 0.2775, 단열재 0.1425 + 0.09(m²)과 저마다의 가운데. 굽은 벽: 부채꼴의 넓이와 1차 모멘트
  const want = [[[0.45, 1.5, 0.075, 2400], [0.2775, 2.925, 1.075, 2400], [0.1425, 1.425, 0.175, 30], [0.09, 2.825, 1.1, 30]], [[outer[0], 20 + outer[1] / outer[0], outer[1] / outer[0], 2400], [inner[0], 20 + inner[1] / inner[0], inner[1] / inner[0], 30]]].map((l) => ((kg) => [kg * 2.4, ...[1, 2].map((k) => l.reduce((m, x) => m + x[0]! * x[3]! * x[k]!, 0) / kg)])(l.reduce((m, x) => m + x[0]! * x[3]!, 0)));
  const off = found.results.flatMap(({ piece: p, tries }, i) => {
    const [kg, x, y] = want[i]!;
    const away = Math.hypot(p.cg[0] - x!, p.cg[1] - y!);
    return Math.abs(p.kg! / kg! - 1) < 1e-3 && away <= p.slack && p.slack <= 0.1 + 1e-9 && tries.find((t) => t.crane === 'A')!.put >= Math.hypot(x!, y!) ? [] : [[p.kg, kg, away, p.slack]];
  });
  expect([found.results.length, off]).toEqual([2, []]);
});

it('옮기고 돌린 피트 파일에서도 파일의 좌표로 놓은 크레인에서 재고, 무게는 파운드로 적는다', async () => {
  const [move, spin] = [[200_000_000, 450_000_000, 38_000] as [number, number, number], 30];
  const o = await opened(liftIfc([ITEMS[0]!], { unit: 'ft', move, spin }));
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  // 온 모형의 원점에 놓은 크레인: 14.001 m
  counted.liftSet = { ...SET, cranes: craneRows(`A | ${200_000 / 0.3048} | ${450_000 / 0.3048} | ${38 / 0.3048} | 긴 붐`, FEET) as never };
  const made = liftsMade(await counted.lifts(no), o.index);
  o.c.dispose();
  if ('why' in made) throw new Error(made.why);
  const { board } = made;
  const [r] = board.found.results;
  expect([r!.best!.put.toFixed(3), r!.best!.need!.toFixed(3), r!.state, board.heavy(r!.piece.kg), board.long(r!.best!.put)]).toEqual(['14.001', '7.000', 'no', '10159', '45.94']);
});

it('정격 표: 줄에 꼭 닿으면 그 줄, 사이는 더 먼 줄, 가까우면 작은 쪽이고, 표 밖은 들 수 없다. 후크는 모자란 데에서 말한다', () => {
  const chart = { name: '표', rows: [{ r: 5, kg: 9000, high: 30 }, { r: 10, kg: 4000, high: 25 }, { r: 15, kg: 5000 }] };
  // 15의 줄이 10의 줄보다 무겁다(잘못 적은 표): 사이에서는 작은 쪽
  expect([5, 5.001, 10, 10.001, 15, 15.001, 4.999].map((r) => ratedAt(chart, r))).toEqual([{ kg: 9000, high: 30 }, { kg: 4000, high: 25 }, { kg: 4000, high: 25 }, { kg: 4000 }, { kg: 5000 }, { why: 'far' }, { why: 'near' }]);
  // 반경이 어긋날 수 있으면 걸친 줄 가운데 가장 작은 것
  expect([ratedAt(chart, 4, 11), ratedAt({ ...chart, near: 3 }, 4), ratedAt({ ...chart, near: 3 }, 4, 9)]).toEqual([{ why: 'near' }, { kg: 9000, high: 30 }, { kg: 4000, high: 25 }]);
  const post: LiftPost = { name: 'A', at: [0, 0], z: 10, charts: [{ name: '짧은 붐', rows: [{ r: 4, kg: 9000, high: 12 }, { r: 6, kg: 8000, high: 10 }] }, { name: '긴 붐', near: 4, rows: [{ r: 10, kg: 4000, high: 30 }, { r: 20, kg: 2000, high: 25 }] }] };
  const load = { kg: 3500, more: 500, at: [3, 4] as const, slack: 0, low: 12, top: 14 };
  const yard = { name: '야적', box: [8, 0, 8, 6] as const };
  const told = (t: ReturnType<typeof tryPost>): unknown[] => [t!.state, t!.chart, t!.rated, t!.need, t!.have, t!.pick];
  // 꼭 4000이면 든다. 몫이 0.9면 빠듯하다
  expect([told(tryPost(load, post, null, { use: 1 })), told(tryPost(load, post, [yard], { use: 1 }))]).toEqual([['ok', '짧은 붐', 8000, undefined, undefined, undefined], ['ok', '긴 붐', 4000, undefined, undefined, 10]]);
  expect([told(tryPost(load, post, [yard], { use: 0.9 })), told(tryPost({ ...load, kg: 3501 }, post, [yard], { use: 1 }))].map((t) => t.slice(0, 3))).toEqual([['tight', '긴 붐', 4000], ['no', '긴 붐', 4000]]);
  // 짧은 붐: 14 + 비울 2 + 매다는 4.1 − 10 = 10.1로 모자라고, 긴 붐은 된다. 25를 넘겨 지나면 25 + 2 + 6.1 − 10 = 23.1, 야적장에서는 10 + 2 + 6.1 − 10
  expect([told(tryPost(load, { ...post, charts: post.charts.slice(0, 1) }, null, { use: 1, sling: 4.1, clear: 2 })), told(tryPost(load, post, [yard], { use: 1, sling: 4.1, clear: 2, over: 25 }))].map((t) => t.slice(0, 5).map((v) => (typeof v === 'number' ? Number(v.toFixed(3)) : v)))).toEqual([['low', '짧은 붐', 8000, 10.1, 10], ['ok', '긴 붐', 4000, 23.1, 30]]);
  // 무게 중심이 2 m 어긋날 수 있으면 7 m까지 본다
  expect([told(tryPost({ ...load, slack: 2 }, { ...post, charts: post.charts.slice(0, 1) }, null, { use: 1 }))[0], tryPost(load, { ...post, charts: [] }, null, { use: 1 })]).toEqual(['out', null]);
});
it('닫힌 그물의 부피와 무게 중심: 먼 좌표에서도, 평면으로 나눈 몫까지', () => {
  const [o, s] = [[200_000, 450_000, 38], [4, 0.2, 3]] as const;
  const v = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [0, 1, 2].map((k) => o[k]! + (i & (1 << k) ? s[k]! : 0)));
  const P = Float64Array.from([[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => v[i!]!)));
  const mid = ({ v: n, m }: ReturnType<typeof bulkOf>): number[] => [n, ...m.map((x, k) => x / n - o[k]!)].map((x) => Number(x.toFixed(6)));
  expect([mid(bulkOf(P)), mid(bulkBelow(P, [0, 2, 0], 2 * (o[1] + 0.15)))]).toEqual([[2.4, 2, 0.1, 1.5], [1.8, 2, 0.075, 1.5]]);
});
it('넣는 글을 읽고 다시 적는다. 틀린 줄은 몇째 줄의 무엇인지 말하고, 꼴이 아닌 값은 버린다', () => {
  const text = '[30 m | 3]\n12 | 10,5 | 26\n6 | 25\n[50 m]\n10 | 8';
  const charts = chartRows(text, METRIC);
  expect([charts, chartText(charts as never, METRIC)]).toEqual([[{ name: '30 m', near: 3, rows: [{ r: 6, kg: 25_000 }, { r: 12, kg: 10_500, high: 26 }] }, { name: '50 m', rows: [{ r: 10, kg: 8000 }] }], '[30 m | 3]\n6 | 25\n12 | 10.5 | 26\n[50 m]\n10 | 8']);
  const cranes = craneRows('A | -12.5 | 3 | 0 | 30 m, 50 m\n자리 | 1 | 2 | -1,5', METRIC);
  const yards = yardRows('가 | 1 | 2\n나 | 5 | 9 | 3 | 4', METRIC);
  expect([craneText(cranes as never, METRIC), yards, yardText(yards as never, METRIC)]).toEqual(['A | -12.5 | 3 | 0 | 30 m, 50 m\n자리 | 1 | 2 | -1.5', [{ name: '가', x: 1, y: 2 }, { name: '나', x: 3, y: 4, x1: 5, y1: 9 }], '가 | 1 | 2\n나 | 3 | 4 | 5 | 9']);
  expect(weightText(stuffRows('콘크리트 | 150', FEET) as never, FEET.kgm3)).toBe('콘크리트 | 150');
  const bad = [chartRows('6 | 25', METRIC), chartRows('[가]\n[나]\n6 | 1', METRIC), chartRows('[가]\n6', METRIC), chartRows('[가]\n6 | 2,500', METRIC), chartRows('[가]\n6 | 2\n6.0 | 3', METRIC), craneRows('A | 1 | 2', METRIC), craneRows(' | 1 | 2 | 3', METRIC), yardRows('가 | 1 | 2 | 3', METRIC), weightRows('가 | 1\n가 | 2', 1), weightRows('가', 1)];
  expect(bad.map((b) => (Array.isArray(b) ? 'ok' : `${b.line} ${b.why}`))).toEqual(['1 chart', '2 rows', '2 cells', '2 number', '3 twice', '1 number', '1 name', '1 cells', '2 twice', '1 cells']);
  const set: LiftSet = { ...SET, yards: [{ name: '가', x: 1, y: 2 }], each: [{ what: '밸브', kg: 5 }], over: -3, apart: true };
  expect([liftSetOf(JSON.parse(JSON.stringify({ ...set, use: 0.8, hooks: 3, cranes: [...set.cranes!, { name: 'x' }], charts: [...set.charts!, { name: '빈 표', rows: [] }] }))), formOf({ name: 'x', plans: [], sides: false, cuts: false, tables: ['lifts'], ticks: [], sheet: null, lift: set })?.lift, liftSetOf({ use: 1.2, hook: -1 })]).toEqual([set, set, {}]);
  expect([lacksOf({}), lacksOf(SET), lacksOf({ ...SET, cranes: [{ name: 'A', x: 0, y: 0, z: 0, charts: ['다른 표'] }] })]).toEqual([['what', 'hook', 'gear', 'use', 'charts', 'cranes', 'yards'], [], ['cranes']]);
});
