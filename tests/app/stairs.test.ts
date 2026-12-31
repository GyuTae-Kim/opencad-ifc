/**
 * 계단 상세도(92차 — stairtops.ts · stairgauge.ts · stairjobs.ts · stairsheet.ts · stairlimits.ts): 단의 수 · 높이 · 너비, 참, 난간, 머리 위 높이, 평면의 조각, 적힌 값과 견주기. 답은 계단의 표에서 손으로 셈한 것이다.
 * 계단과 경사로 일곱을 멀리 떨어뜨려 놓은 한 파일을 나눠 쓴다. 창은 planmore.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BoardMade } from '../../src/app/boarddlg';
import { Counted, sheetPicks, type CutHost } from '../../src/app/cutjobs';
import { planDxf } from '../../src/app/dxf';
import { boardPdf } from '../../src/app/joinerydlg';
import { Type } from '../../src/app/pdftext';
import { drive } from '../../src/app/sheetset';
import { STAIR_PEN } from '../../src/app/stairsheet';
import { stairsMade } from '../../src/app/stairdlg';
import type { StairRun } from '../../src/app/stairgauge';
import type { StairIn, StairsFound } from '../../src/app/stairjobs';
import { pastOf } from '../../src/app/stairlimits';
import { kindDiff } from '../../src/app/tablediff';
import { Visibility } from '../../src/app/visibility';
import type { P2 } from './areaifc';
import { opened, type Opened } from './modelcheck';
import { isText, readBook } from './pdfread';
import { box, saw, stairIfc, type Piece } from './stairhouse';

const same = <T,>(n: number, v: T): T[] => Array.from({ length: n }, () => v);
const slab = (ring: P2[], top: number, voids: P2[][] = []): Piece & { storey?: number } => ({ cls: 'SLAB', solids: [{ ring, voids, z: top - 200, h: 200 }] });
/** 가운데 c에서 각 a와 b 사이의 부채꼴 */
const pie = ([x, y]: P2, r: number, a: number, b: number): P2[] => [[x, y], ...[a, b].map((v): P2 => [x + r * Math.cos((v * Math.PI) / 180), y + r * Math.sin((v * Math.PI) / 180)])];
/** 한 줄로 놓은 일곱: 사이는 12 m. 바닥은 저마다 따로다 */
const X = (i: number): number => i * 12_000;
const ground = (i: number): Piece => slab(box(X(i) - 2000, -2000, 9500, 6500), 0);
const upper = (i: number, hole: P2[]): Piece & { storey: number } => ({ ...slab(box(X(i) - 2000, -2000, 9500, 6500), 3000, [hole]), storey: 1 });
const SITE = {
  storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }],
  stairs: [
    // 되돌아 오르는 계단을 부품으로: 앞의 오름에만 왼쪽 난간, 뒤의 오름에 적힌 단 높이가 다르다
    { cls: 'STAIR', name: '가', parts: [
      { cls: 'STAIRFLIGHT', name: '아래', solids: [{ side: saw(8, 3000 / 18, 280), at: [X(0), 1100] as P2, dir: 0, wide: 1100 }], said: [9, 8, 3000 / 18, 280] },
      { cls: 'SLAB', pt: 'LANDING', solids: [{ ring: box(X(0) + 2240, 0, 1300, 2300), z: 1350, h: 150 }] },
      { cls: 'STAIRFLIGHT', name: '위', solids: [{ side: saw(8, 3000 / 18, 280, { z: 1500 }), at: [X(0) + 2240, 1200] as P2, dir: 180, wide: 1100 }], said: [9, 8, 170, 280] },
      { cls: 'RAILING', solids: [{ side: [[0, 1000 + 3000 / 18], [2240, 1000 + 1500 + 3000 / 18 - 3000 / 18], [2240, 1050 + 1500], [0, 1050 + 3000 / 18]] as P2[], at: [X(0), 1160] as P2, dir: 0, wide: 50 }] },
    ] },
    // 곧은 계단: 디딤판만 있고(20 mm씩 겹침), 뚫린 데가 1 m 짧고, 마감이 첫 단을 40 mm 낮춘다
    { cls: 'STAIR', name: '나', parts: Array.from({ length: 15 }, (_, i): Piece => ({ cls: 'PLATE', solids: [{ ring: box(X(1) + i * 250, 0, 270, 900), z: (i + 1) * 187.5 - 40, h: 40 }] })) },
    // 돌음단 셋: 폭 1 m
    { cls: 'STAIR', name: '다', solids: [...Array.from({ length: 6 }, (_, i) => ({ ring: box(X(2) + i * 280, 0, 280, 1000), z: i * 200, h: 200 })), ...[0, 1, 2].map((i) => ({ ring: pie([X(2) + 1680, 1000], 1000, -90 + 30 * i, -60 + 30 * i), z: 1200 + i * 200, h: 200 })), ...Array.from({ length: 5 }, (_, i) => ({ ring: box(X(2) + 1680, 1000 + i * 280, 1000, 280), z: 1800 + i * 200, h: 200 }))] },
    // 뚫지 않은 바닥 밑의 계단
    { cls: 'STAIR', name: '라', solids: [{ side: saw(17, 3000 / 18, 280), at: [X(3), 1000] as P2, dir: 0, wide: 1000 }] },
    // 면이 없는 것
    { cls: 'STAIR', name: '마', solids: [{ side: [[0, 0], [1000, 900], [1000, 700]] as P2[], at: [X(4), 1000] as P2, dir: 0, wide: 1000 }] },
    // 참이 있는 경사로 1:12
    { cls: 'RAMP', name: '바', parts: [
      { cls: 'RAMPFLIGHT', solids: [{ side: [[0, 0], [3000, 250], [3000, 50], [0, -200]] as P2[], at: [X(5), 1500] as P2, dir: 0, wide: 1500 }] },
      { cls: 'SLAB', solids: [{ ring: box(X(5) + 3000, 0, 1500, 1500), z: 50, h: 200 }] },
      { cls: 'RAMPFLIGHT', solids: [{ side: [[0, 250], [2400, 450], [2400, 250], [0, 50]] as P2[], at: [X(5) + 4500, 1500] as P2, dir: 0, wide: 1500 }] },
    ] },
    // 10°씩 꺾이며 오르는 굽은 경사로
    { cls: 'RAMP', name: '사', solids: Array.from({ length: 6 }, (_, i) => ({ side: [[0, i * 70], [875, (i + 1) * 70], [875, (i + 1) * 70 - 200], [0, i * 70 - 200]] as P2[], at: [X(7) + 3500 * Math.cos(((i * 10 - 90) * Math.PI) / 180), 3500 * Math.sin(((i * 10 - 90) * Math.PI) / 180)] as P2, dir: i * 10 + 5, wide: 3000 })) },
  ],
  blocks: [
    ground(0), upper(0, box(X(0), 0, 3540, 2300)),
    ground(1), { cls: 'COVERING', pt: 'FLOORING', solids: [{ ring: box(X(1) - 2000, -2000, 9500, 6500), z: 0, h: 40 }] }, upper(1, box(X(1) + 1000, 0, 2750, 900)),
    ground(2), upper(2, box(X(2), 0, 2680, 2400)),
    ground(3), slab(box(X(3) - 2000, -2000, 9500, 6500), 3000), ground(4),
    slab(box(X(5) - 2000, 0, 2000, 1500), 0), slab(box(X(5) + 6900, 0, 1500, 1500), 450),
  ],
};

it('넣은 한계를 벗어난 것만 가장 벗어난 값과 자리와 함께 준다. 돌음단은 좁은 쪽에서, 참의 폭은 깊이까지 본다', () => {
  const tread = (going: number, more: object = {}) => ({ going, wide: 1, landing: false, ...more });
  const run = { kind: 'winding', rises: [0.17, 0.2, null, 0.18], treads: [tread(0.28), tread(0.26, { inner: 0.15, head: { clear: 1.9 } }), tread(0.9, { landing: true, wide: 1.2 })], flights: [{ first: 0, total: 0.55 }] } as unknown as StairRun;
  expect(pastOf(run, {})).toEqual([]);
  expect(pastOf(run, { rise: 0.18, going: 0.26, wide: 1, head: 2, drop: 2 })).toEqual([
    { key: 'rise', worst: 0.2, count: 1, at: 2 },
    { key: 'going', worst: 0.15, count: 1, at: 2 },
    { key: 'wide', worst: 0.9, count: 1, at: 3 },
    { key: 'head', worst: 1.9, count: 1, at: 2 },
  ]);
});

it('한 단의 앞 끝에 걸쳐 일부만 단보다 낮은 보는, 낮은 쪽을 묻힌 것으로 빼지 않고 막힌 것으로 본다(123차)', async () => {
  // 넷째 단(높이 800, 900 ~ 1200)에서 앞 끝을 이은 선은 800에서 1000까지 오른다. 밑이 970인 폭 20의 보는 앞쪽(1000)에서 선보다 103 높고 뒤쪽(1190)에서 23 낮다.
  // 디딤판을 대각선으로 나눈 한쪽 조각은 선에서 20 mm 안이나 그 밑에만 든다. 어느 대각선인지 모르므로 보를 두 자리에 하나씩 놓아 본다
  const clear: number[] = [];
  for (const y of [230, 750]) {
    const o = await opened(stairIfc({ storeys: [{ name: '1', z: 0 }, { name: '2', z: 1600 }], stairs: [{ cls: 'STAIR', solids: Array.from({ length: 8 }, (_, i) => ({ ring: box(i * 300, 0, 300, 1000), z: 0, h: (i + 1) * 200 })) }], blocks: [slab(box(-2000, -2000, 7000, 5000), 0), { cls: 'BEAM', solids: [{ ring: box(1000, y, 190, 20), z: 970, h: 200 }] }] }));
    const { stairs } = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).stairs(() => false))!;
    o.c.dispose();
    clear.push(stairs[0]!.gauge.runs[0]!.head!.clear);
  }
  expect(clear).toEqual([0, 0]);
});

it('나선의 좁은 끝에서도 옆 끝 3 cm 안은 머리 위로 보지 않는다(97차)', async () => {
  // 안쪽 반지름 200, 폭 1000, 30°씩 여덟 단(높이 195). 보는 y ≥ -Y에만 걸려, 끝 단의 안쪽 끝 가까이가 가장 낮다
  const at = (r: number, deg: number): P2 => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
  const Y = 189.23;
  const solids = Array.from({ length: 8 }, (_, i) => ({ ring: [at(200, i * 30), at(1200, i * 30), at(1200, i * 30 + 30), at(200, i * 30 + 30)], z: i * 195, h: 195 }));
  const o = await opened(stairIfc({ storeys: [{ name: '1', z: 0 }, { name: '2', z: 9 * 195 }], stairs: [{ cls: 'STAIR', solids }], blocks: [{ cls: 'SLAB', solids: [{ ring: box(-4000, -4000, 9000, 9000), z: -200, h: 200 }] }, { cls: 'BEAM', solids: [{ ring: box(-1500, -Y, 3000, 200), z: 3240, h: 250 }] }] }));
  const { stairs } = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).stairs(() => false))!;
  o.c.dispose();
  // 끝 단(210° ~ 240°)의 안쪽 변에서 30 mm인 선은 |x| + |y| = (200 cos 15° + 30)√2다. 보의 가장자리에서 두 앞 끝까지의 거리로 이은 선의 높이를 셈한다
  const x = (200 * Math.cos(Math.PI / 12) + 30) * Math.SQRT2 - Y;
  const [d0, d1] = [Math.abs(x * 0.5 - Y * Math.cos(Math.PI / 6)), Math.abs(x * Math.cos(Math.PI / 6) - Y * 0.5)];
  expect(stairs[0]!.gauge.runs[0]!.head!.clear * 1000).toBeCloseTo(3240 - 8 * 195 - (195 * d0) / (d0 + d1), 0);
});

it('옆 줄의 난간은 오를수록 내려가므로, 짧은 줄의 앞 끝 반 넘게에 들어도 제 난간으로 재지 않는다(109차)', async () => {
  // 단 높이 150, 앞의 오름 8단의 왼쪽 난간 1100. 뒤의 오름은 4단이라 다섯 앞 끝에서 그 난간이 950 · 650 · 350 위에 있다(전에는 350 ~ 950인 난간이라고 했다)
  const own = (low: number): Piece => ({ cls: 'RAILING', solids: [{ side: [[0, low + 1050], [1120, low + 1050 + 300], [1120, low + 1100 + 300], [0, low + 1100]] as P2[], at: [2240, 2290] as P2, dir: 180, wide: 50 }] });
  const railsOf = async (more: Piece[]): Promise<unknown> => {
    const o = await opened(stairIfc({ storeys: [{ name: '1', z: 0 }, { name: '2', z: 2100 }], stairs: [{ cls: 'STAIR', parts: [
      { cls: 'STAIRFLIGHT', solids: [{ side: saw(8, 150, 280), at: [0, 1100] as P2, dir: 0, wide: 1100 }] }, { cls: 'SLAB', pt: 'LANDING', solids: [{ ring: box(2240, 0, 1300, 2300), z: 1200, h: 150 }] },
      { cls: 'STAIRFLIGHT', solids: [{ side: saw(4, 150, 280, { z: 1350 }), at: [2240, 1200] as P2, dir: 180, wide: 1100 }] },
      { cls: 'RAILING', solids: [{ side: [[0, 1200], [2240, 2400], [2240, 2450], [0, 1250]] as P2[], at: [0, 1160] as P2, dir: 0, wide: 50 }] }, ...more,
    ] }], blocks: [{ cls: 'SLAB', solids: [{ ring: box(-2000, -2000, 8000, 8000), z: -200, h: 200 }] }, { cls: 'SLAB', solids: [{ ring: box(-2000, 1200, 3120, 1100), z: 1900, h: 200 }] }] }));
    const { stairs } = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).stairs(() => false))!;
    o.c.dispose();
    return stairs[0]!.gauge.runs[0]!.flights.map((f) => [f.last - f.first + 1, ...f.rails.map((r) => r && r.map((v) => Math.round(v * 1e3)))]);
  };
  expect(await railsOf([])).toEqual([[9, [1100, 1100], null], [5, null, null]]);
  // 단보다 눕게 오르는 제 난간(단마다 75)은 전처럼 처음과 끝을 적는다: 1050에서 단마다 75씩 낮아지고, 넷째 단 다음의 앞 끝에서 꼭 끝나 거기서는 재지 않는다
  expect(await railsOf([own(1450)])).toEqual([[9, [1100, 1100], null], [5, null, [825, 1050]]]);
});

it('되돌아 오르는 계단의 참은 변이 옆 줄까지 이어져도, 오르는 길은 앞의 오름의 가운데로 들어간다. 디딤판의 틈을 메운 자리가 옆판에 걸치지 않는다(115차)', async () => {
  // 앞의 오름(폭 1250, y −1250 ~ 0)이 참의 변(2350)의 반을 넘는다. 디딤판은 15씩 벌어졌고, 위층의 같은 계단의 옆판이 앞의 오름의 바로 옆(y 0 ~ 60)에 있다
  const tread = (x: number, y: number, w: number, z: number): Piece => ({ cls: 'PLATE', solids: [{ ring: box(x, y, 215, w), z: z - 40, h: 40 }] });
  const parts = (z: number): Piece[] => [...Array.from({ length: 6 }, (_, i) => tread(i * 230, -1250, 1250, z + (i + 1) * 160)), { cls: 'SLAB', pt: 'LANDING', solids: [{ ring: box(1380, -1250, 1300, 2350), z: z + 1120 - 140, h: 140 }] }, ...Array.from({ length: 9 }, (_, i) => tread(1380 - (i + 1) * 230 + 15, 200, 900, z + 1120 + (i + 1) * 160)),
    { cls: 'MEMBER', name: '옆판', solids: [{ side: [[0, z], [230, z], [1380, z + 800], [1380, z + 1056], [0, z + 96]] as P2[], at: [0, 60] as P2, dir: 0, wide: 60 }] }];
  const H = 17 * 160;
  const o = await opened(stairIfc({ storeys: [{ name: '1', z: 0 }, { name: '2', z: H }], stairs: [{ cls: 'STAIR', parts: parts(0) }, { cls: 'STAIR', storey: 1, parts: parts(H) }], blocks: [slab(box(-2000, -3000, 7000, 6000), 0)] }));
  const { stairs } = (await new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c }).stairs(() => false))!;
  o.c.dispose();
  const run = stairs[0]!.gauge.runs[0]!;
  // 전에는 참의 앞 끝의 가운데가 −75(변 전체의 가운데)였고, 머리 위 높이는 옆판의 밑이었다. 가장 낮은 데는 마지막 디딤판의 끝이다: 위층 디딤판의 밑(2720 − 40)에서 단 하나(160)를 다 뺀 것
  expect([run.noses[6]!.m.map((v) => Math.round(v * 1e3)), Math.round(run.head!.clear * 1e3)]).toEqual([[1380, -625], H - 40 - 160]);
});

describe('파일에서', () => {
  let o: Opened;
  let found: StairsFound;
  let host: CutHost;
  beforeAll(async () => {
    o = await opened(stairIfc(SITE, { turn: 20, at: [50_000, 70_000, 0] }));
    host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    found = (await new Counted(host).stairs(() => false))!;
  });
  afterAll(() => o.c.dispose());
  const of = (name: string): StairIn => found.stairs.find((s) => s.name === name)!;
  const run = (name: string): StairRun => of(name).gauge.runs[0]!;
  const mm = (v: number | null | undefined): number | null => (v === null || v === undefined ? null : Math.round(v * 1e4) / 10);
  const made = (limits = {}): BoardMade => stairsMade(found, o.index.lengthUnit, { tree: o.tree }, limits) as BoardMade;

  it('단의 수와 높이와 너비와 참이 표와 같다', () => {
    expect(found.stairs.map((s) => [s.mark, s.name, s.gauge.why ?? s.gauge.runs.map((r) => r.kind).join()])).toEqual([['ST1', '가', 'back'], ['ST2', '나', 'straight'], ['ST3', '다', 'winding'], ['ST4', '라', 'straight'], ['ST5', '마', 'flat'], ['RP1', '바', 'ramp'], ['RP2', '사', 'curved']]);
    expect(run('가').rises.map(mm)).toEqual(same(18, 166.7));
    expect(run('가').treads.map((t) => mm(t.going))).toEqual([...same(8, 280), 1300, ...same(8, 280)]);
    expect(run('가').treads.filter((t) => t.landing).map((t) => [mm(t.going), mm(t.wide)])).toEqual([[1300, 2300]]);
    // 마감이 첫 단을 낮추고, 겹친 20 mm는 너비에 들지 않는다
    expect([run('나').rises.map(mm), run('나').treads.map((t) => mm(t.going))]).toEqual([[147.5, ...same(15, 187.5)], same(15, 250)]);
    // 돌음단: 가운데에서 2 × 500 × sin 15°, 좁은 끝에서 0.3 m인 데서 2 × 300 × sin 15°
    expect(run('다').treads.slice(5, 10).map((t) => [mm(t.going), mm(t.inner)])).toEqual([[280, null], ...same(3, [258.8, 155.3]), [280, null]]);
    expect([run('바').flights.map((f) => [mm(f.run), mm(f.total), Number((1 / f.slope!).toFixed(3))]), run('바').treads.map((t) => t.landing)]).toEqual([[[3000, 250, 12], [2400, 200, 12]], [false, true, false]]);
  });

  it('머리 위 높이는 앞 끝을 이은 선에서 재고, 바닥판을 지나는 계단은 막혔다고 한다. 난간은 제 줄의 것만 잰다', () => {
    // 뚫린 데가 1000에서 시작한다: 2800 - 187.5 × (1 + 1000 / 250). 디딤면에서는 넷째 디딤판(750)에 선다
    expect([mm(run('나').head!.clear), mm(run('나').head!.tread), run('나').head!.tread_]).toEqual([2800 - 187.5 * 5, 2800 - 187.5 * 4, 3]);
    expect([run('가').head, run('라').head!.clear]).toEqual([null, 0]);
    expect(run('가').flights.map((f) => f.rails.map((r) => r && r.map(mm)))).toEqual([[[1050, 1050], null], [null, null]]);
  });

  it('층 평면에 같은 번호를 제 계단의 곁에 붙이고, 오르는 화살표에 걸치지 않는다', async () => {
    const [first] = sheetPicks(host, { planned: null, narrow: false, turn: 0, grids: () => [] }, null, false).picks;
    const { plan, counts } = (await first!.draw(false, () => false, false, false, false, false, false, false, true))!.dress(false);
    expect(counts.stairs).toEqual({ said: 7, tight: 0, unseen: 0 });
    const signs = plan.signs!;
    expect(signs.map((s) => s.texts[0]!.text).sort()).toEqual(['RP1', 'RP2', 'ST1', 'ST2', 'ST3', 'ST4', 'ST5']);
    const span = (p: readonly number[], k: number): [number, number] => p.reduce<[number, number]>((b, v, i) => (i % 2 === k ? [Math.min(b[0], v), Math.max(b[1], v)] : b), [Infinity, -Infinity]);
    // 화살표를 잘게 짚어 번호의 네모에 드는 점이 없다
    const wrong = signs.filter((s) => {
      const [x, y] = [span(s.lines[1]!.points, 0), span(s.lines[1]!.points, 1)];
      return plan.climbs!.some((c) => c.lines.some(({ points: p }) => Array.from({ length: p.length / 2 - 1 }, (_, i) => i * 2).some((i) => Array.from({ length: 101 }, (_, t) => t / 100).some((t) => ((a, b) => a > x[0] && a < x[1] && b > y[0] && b < y[1])(p[i]! + (p[i + 2]! - p[i]!) * t, p[i + 1]! + (p[i + 3]! - p[i + 1]!) * t)))));
    });
    expect([plan.climbs!.length > 1, wrong.map((s) => s.texts[0]!.text), signs.every((s) => found.of.get(s.id)!.mark === s.texts[0]!.text)]).toEqual([true, [], true]);
  });

  it('부품에 적힌 값이 형상과 다르면 어느 부품의 무엇인지 말한다', () => {
    expect([of('가').met, of('가').odd.map((x) => [x.part, x.key, mm(x.said), mm(x.is)])]).toEqual([7, [['위', 'rise', 170, 166.7]]]);
  });

  it('PDF에는 단의 번호와 곱해서 맞는 치수가 있고, CSV에는 오름과 참마다 한 줄이다. 앞 판과는 번호로 견준다', async () => {
    const { board, place, notes } = made({ rise: 0.17, head: 2 });
    expect(notes.join('\n')).toMatch(/2개는 형상에서.*\n3개는 넣은 한계를.*\n1개는 위에 있는 바닥판이나 보에.*\n1개는 단 높이가 고르지.*\n1개는 파일에 적힌 값이/);
    const type = new Type(null);
    const placed = (await drive(place(type, { paper: 'A3', way: 'wide', scale: 0 }), () => false))!;
    const words = readBook(await (await drive(boardPdf(placed, type, { name: '집.ifc', unit: o.index.lengthUnit }, '2026-12-26', 'T'), () => false)).text()).pages.flatMap((p) => p.marks.filter(isText).map((t) => t.text));
    for (const text of ['17', '17 × 280 = 4760', '8 × 280 = 2240', '1862.5', '1:12 (8.3%)']) expect(words).toContain(text);
    // DXF는 한 장이다: 자른 선, 디딤판의 선과 난간, 앞 끝을 이은 파선, 글과 치수
    const pages = (await drive(board.lay(STAIR_PEN, { w: board.width(STAIR_PEN), h: Infinity }), () => false))!;
    expect([pages.length, [...new Set([...planDxf(pages[0]!, 1e-3).matchAll(/\r\n +8\r\n(Ifc[^\r]+)/g)].map((m) => m[1]!))].filter((l) => /^Ifc(Stair|Railing)/.test(l)).sort()]).toEqual([1, expect.arrayContaining(['IfcRailing-MBND', 'IfcStair', 'IfcStair-MBND', 'IfcStair-OVHD', 'IfcStairFlight'])]);
    const csv = board.csv();
    const at = (name: string): number => csv[0]!.findIndex((h) => String(h).startsWith(name));
    const rows = (mark: string) => csv.filter((r) => r[1] === mark).map((r) => [r[0], r[5], r[at('단의 수')], r[at('오른 높이')], r[at('한계를')]]);
    expect(rows('ST1')).toEqual([['계단', '', 18, 3000, ''], ['오름', '오름 1', 9, 1500, ''], ['참', '참 1', null, null, ''], ['오름', '오름 2', 9, 1500, '']]);
    expect(rows('ST2')[0]).toEqual(['계단', '', 16, 2960, '한계를 벗어남(단 높이 최대 170): 187.5, 15곳 · 한계를 벗어남(머리 위 높이 최소 2000): 1862.5, 1곳']);
    const own = csv.filter((r, i) => !i || r[0] === '계단');
    const now = { of: new Map(found.stairs.map((s) => [s.id, s.mark])), csv: own, col: 1 };
    const was = { ...now, csv: own.map((r) => (r[1] === 'ST2' ? r.map((v) => (v === 16 ? 17 : v)) : r)) };
    expect(kindDiff(now, was, new Map(found.stairs.map((s) => [s.id, 0])), new Map(found.stairs.map((s) => [s.id, s.id]))).changes).toEqual([{ key: 'ST2', what: 'ST2 나', how: '단의 수: 17 → 16' }]);
  });
});
