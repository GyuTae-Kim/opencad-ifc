/**
 * 기운 땅의 터파기와 땅고르기(134차 — landmesh.ts · landgauge.ts · landjobs.ts · diggauge.ts · digridge.ts · gradejobs.ts · gradesheet.ts): 점과 지형에서 얻은 땅, 기운 땅까지 판 구덩이의 흙, 깎는 흙과 돋우는 흙이 손셈과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 평평한 땅은 digs.test.ts, 창은 digdesk.test.ts
 */
import { afterAll, describe, expect, it } from 'vitest';
import { billMade } from '../../src/app/billdlg';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { type DigSet, digSetOf, gradeLacks, lacksIn, plotRows, plotText, spotRows, spotText, zoneRows, zoneText } from '../../src/app/digbook';
import { digIssues, digsMade, digTell } from '../../src/app/digdlg';
import { hangOn, Pit } from '../../src/app/diggauge';
import type { DigsFound } from '../../src/app/digjobs';
import type { DigBoard } from '../../src/app/digsheet';
import { Land, type Spot } from '../../src/app/landgauge';
import { landOf, spotsIn, terrainOf } from '../../src/app/landmesh';
import { LOSS_PEN } from '../../src/app/losssheet';
import { areaOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { Visibility } from '../../src/app/visibility';
import { withLand, type LandMesh } from './landhouse';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const r3 = (v: number | undefined): number | undefined => (v === undefined ? v : Number(v.toFixed(3)) || 0);
const T = (cls: string, x: number, y: number, w: number, d: number, z: number, h: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls: cls as ThermItem['cls'], storey: 0, ring: box(x, y, w, d), z, h, name: cls, ...more });
interface House { o: Opened; host: CutHost; counted: Counted }
const house = async (items: ThermItem[], opts: ThermOpts = {}, land?: LandMesh): Promise<House> => {
  const text = thermIfc({ storeys: [{ name: '1층', z: 0 }], items }, opts);
  const o = await opened(land ? withLand(text, land, opts.unit) : text);
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  return { o, host, counted: new Counted(host) };
};
const solve = async ({ counted }: House, set: DigSet): Promise<DigsFound> => ((counted.digSet = set), (await counted.digs(no))!);
const made = async (h: House, set: DigSet): Promise<ReturnType<typeof digsMade>> => digsMade(await solve(h, set), h.o.index);
const boardOf = async (h: House, set: DigSet): Promise<DigBoard> => ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(await made(h, set));
const whyOf = async (h: House, set: DigSet): Promise<string> => ((m) => ('why' in m ? m.why : 'ok'))(await made(h, set));
/** 네 귀의 점: 높이는 f */
const four = (x0: number, y0: number, x1: number, y1: number, f: (x: number, y: number) => number): [number, number, number][] => ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const).map(([x, y]) => [x, y, f(x, y)]);
const QUAD: [number, number, number][] = [[0, 1, 2], [0, 2, 3]];
/** 기초 옆 0.5 m를 곧게 */
const SET: DigSet = { work: 0.5, lean: 0, gravel: 0, soils: [{ name: '흙', slope: 0 }], swell: 1.25, pack: 0.9, truck: 8 };
const GRADE: DigSet = { shave: 0, bank: 0, strip: 0, swell: 1.25, pack: 0.9, truck: 8 };
const ring = (x: number, y: number, w: number, d: number): [number, number][] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
/** 밑이 a × b인 뿔대: 높이 h마다 두 변이 2 × 비탈만큼 넓어진다 */
const frustum = (a: number, b: number, h: number, slope: number): number => a * b * h + (a + b) * slope * h * h + (4 * slope ** 2 * h ** 3) / 3;

describe('점과 지형에서 얻는 땅', () => {
  it('점들을 세모로 이으면 볼록한 둘레를 꼭 채우고, 둘레 속의 부피와 높은 데가 식과 같다. 둘레가 세모의 변과 겹쳐도 같다', () => {
    const f = (x: number, y: number): number => 1 + 0.1 * x + 0.05 * y;
    const grid: Spot[] = Array.from({ length: 30 }, (_, i) => [(i % 6) * 4, Math.floor(i / 6) * 5] as const).map(([x, y]) => [x, y, f(x, y)]);
    const land = landOf(grid)!;
    const plot = [[4, 5, 16, 5, 16, 15, 4, 15]];
    const mean = f(10, 10);
    expect([land.count, r3(areaOf(land.rim())), r3(land.known(plot)), r3(land.volume(plot, 0)), r3(land.volume(plot, 0, 1)), land.at(3, 7).toFixed(6), Number.isNaN(land.at(-1, 3))]).toEqual([40, 400, 120, r3(120 * mean), 120, f(3, 7).toFixed(6), true]);
    const ends = land.ends(plot)!;
    // 0.1x + 0.05y > 1.25인 데: y마다 x = 12.5 − y ÷ 2에서 16까지
    expect([ends.low.map((v) => r3(v)), ends.high.map((v) => r3(v)), r3(land.areaOver(plot, f(10, 5)))]).toEqual([[4, 5, r3(f(4, 5))], [16, 15, r3(f(16, 15))], 85]);
    // 땅이 높은 데의 둘레와, 그 밖을 지나는 줄
    expect([Math.abs(areaOf(land.over(2)) - land.areaOver([[0, 0, 20, 0, 20, 20, 0, 20]], 2)) < 1e-6, land.profile([-5, 10], [25, 10]).map((l) => [r3(l[0]![0]), r3(l.at(-1)![0]), r3(l[0]![1])])]).toEqual([true, [[5, 25, r3(f(0, 10))]]]);
  });
  it('한 줄에 놓인 점은 땅이 되지 않고, 같은 자리의 두 높이는 어느 둘인지 말한다', () => {
    expect([landOf([[0, 0, 1], [1, 1, 2], [3, 3, 3]]), spotsIn([[0, 0, 1], [5, 0, 1], [0, 0.0004, 1.2]]), 'spots' in spotsIn([[0, 0, 1], [5, 0, 1], [0, 0, 1], [0, 5, 2]])]).toEqual([null, { twice: [0, 2] }, true]);
  });
  it('닫힌 덩이의 지형은 위를 보는 면만이고, 두 겹인 데는 위의 면과 그 사이의 부피를 낸다', () => {
    const flat = (z: number, [x0, y0, x1, y1]: readonly number[], up = true): number[] => (up ? [[x0, y0], [x1, y0], [x1, y1], [x0, y0], [x1, y1], [x0, y1]] : [[x0, y0], [x1, y1], [x1, y0], [x0, y0], [x0, y1], [x1, y1]]).flatMap(([x, y]) => [x!, y!, z]);
    const solid = terrainOf([[...flat(1, [0, 0, 10, 10]), ...flat(-5, [0, 0, 10, 10], false)]])!;
    // 안팎이 뒤집힌 덩이와, 세모 하나만 거꾸로 감긴 면도 같다
    const inverted = terrainOf([[...flat(1, [0, 0, 10, 10], false), ...flat(-5, [0, 0, 10, 10])]])!;
    const mixed = terrainOf([[...flat(1, [0, 0, 10, 10]), ...flat(2, [10, 0, 20, 10], false), ...flat(3, [20, 0, 30, 10])]])!;
    expect([inverted.land.low, inverted.land.high, inverted.twice.area, mixed.land.known([[0, 0, 30, 0, 30, 10, 0, 10]]), mixed.land.at(15, 5), mixed.twice.area]).toEqual([1, 1, 0, 300, 2, 0]);
    const lap = terrainOf([flat(1, [0, 0, 10, 10]), flat(1.5, [5, 5, 15, 15], false)])!;
    const whole = [[0, 0, 15, 0, 15, 15, 0, 15]];
    expect([solid.land.low, solid.land.known(whole), solid.twice.area, r3(lap.land.known(whole)), r3(lap.land.volume(whole, 0)), [lap.twice.area, lap.twice.volume, lap.twice.most].map((v) => r3(v)), terrainOf([[0, 0, 0, 1, 0, 0, 1, 0, 5]])]).toEqual([1, 100, 0, 175, 75 + 150, [25, 12.5, 0.5], null]);
  });
  it('점과 구역과 둘레의 줄을 읽고 다시 적는다. 측량한 목록도 그대로 읽고, 틀린 줄은 까닭을 말한다', () => {
    const spots = spotRows('P1, 10.5, 20, 3.25\nP2, 30, 20, 3.5\nP3, 30, 45.5, -4', 1);
    expect([spots, spotRows('1 2 3\n4 5 6\n7 8 10', 0.3048), spotText(spots as never, 1), plotText(plotRows('0;0\n9;0\n9;5\n0;0', 1) as never, 1)]).toEqual([[[10.5, 20, 3.25], [30, 20, 3.5], [30, 45.5, -4]], [[1, 2, 3], [4, 5, 6], [7, 8, 10]].map((p) => p.map((v) => v * 0.3048)), '10.5 | 20 | 3.25\n30 | 20 | 3.5\n30 | 45.5 | -4', '0 | 0\n9 | 0\n9 | 5']);
    const zones = zoneRows('마당 | 1.2\n주차 | -0.5 | 0 | 0 | 5 | 0 | 5 | 4', 1);
    expect([zones, zoneText(zones as never, 1)]).toEqual([[{ name: '마당', z: 1.2 }, { name: '주차', z: -0.5, ring: [[0, 0], [5, 0], [5, 4]] }], '마당 | 1.2\n주차 | -0.5 | 0 | 0 | 5 | 0 | 5 | 4']);
    const bad = (v: unknown): string => (Array.isArray(v) ? 'ok' : `${(v as { line: number }).line} ${(v as { why: string }).why}`);
    expect([spotRows('1|2|3\n1|2|4\n5|6|7', 1), spotRows('1|2|3\n4|5|6', 1), spotRows('1|2', 1), spotRows('1|2|x\n1|1|1\n2|2|2', 1), zoneRows('가 | 1 | 0 | 0 | 5 | 5 | 5 | 0 | 0 | 5', 1), zoneRows('가 | 1 | 0 | 0 | 5', 1), zoneRows('가 | 1\n나 | 2', 1), zoneRows('가 | 1 | 0 | 0 | 5 | 0', 1), zoneRows(' | 1', 1), plotRows('0|0\n5|5\n5|0\n0|5', 1), plotRows('0|0\n5|5', 1)].map(bad)).toEqual(['2 twice', '2 few', '1 cells', '1 number', '1 cross', '1 cells', '2 twice', '1 few', '1 name', '4 cross', '2 few']);
    const set: DigSet = { ...SET, ...GRADE, spots: spots as never, terrain: '지형', zones: zones as never, plot: ring(0, 0, 9, 5), grid: 5 };
    expect([digSetOf(JSON.parse(JSON.stringify(set))), digSetOf({ spots: [[1, 2, 3], [1, 2]], zones: [{ name: 'a', z: 1 }, { z: 2 }], plot: [[0, 0], [1, 1]], shave: 30 })]).toEqual([set, {}]);
    // 점이나 지형이 있으면 높이 하나는 비어도 되고, 땅고르기의 값은 따로 말한다
    expect([lacksIn({ ...SET, spots: spots as never }), lacksIn(SET), gradeLacks({ zones: zones as never }), gradeLacks({ ...GRADE, ground: 0 })]).toEqual([[], ['ground'], ['ground', 'shave', 'bank', 'strip'], ['zones']]);
  });
});

describe('기운 땅의 구덩이', () => {
  const f = (x: number): number => 0.1 * x;
  const foot = T('FOOTING', 0, 0, 2000, 2000, -2000, 500, { name: 'F1' });
  const spots = four(-20, -20, 30, 30, f);
  it('곧게 파면 바닥 위의 땅의 부피이고, 켜는 그 자리의 땅에서부터 잰다. 점으로 넣으나 지형으로 고르나 같고, 평평한 점은 높이 하나와 같다', async () => {
    const mesh: LandMesh = { points: spots.map((p) => p.map((v) => v * 1000) as [number, number, number]), tris: QUAD };
    const h = await house([foot, T('COLUMN', 800, 800, 400, 400, -1500, 4000)], {}, mesh);
    const soils = [{ name: '매립', thick: 1, slope: 0 }, { name: '암', slope: 0 }];
    const [a, b] = [await solve(h, { ...SET, soils, spots }), await solve(h, { ...SET, soils, terrain: '지형' })];
    // 구덩이 3 × 3의 가운데는 x = 1: 땅은 0.1, 깊이는 2.1
    const buried = 4 * 0.5 + 0.16 * 1.6;
    expect([r3(a.dig), a.soils.map((s) => [s.name, r3(s.volume), s.from, s.to]), r3(a.buried), r3(a.fill), a.floors.map((x) => x.deep!.map((v) => r3(v))), r3(a.deep)]).toEqual([18.9, [['매립', 9, 0, 1], ['암', 9.9, 1, Infinity]], r3(buried), r3(18.9 - buried), [[1.95, 2.25]], 2.25]);
    expect([r3(b.dig), r3(b.fill), b.earth!.by, a.earth!.spots]).toEqual([r3(a.dig), r3(a.fill), 'terrain', 4]);
    const lean: DigSet = { ...SET, lean: 0.06, gravel: 0.2, ext: 0.1, soils: [{ name: '가', thick: 1, slope: 1 }, { name: '나', slope: 0.5 }] };
    const [one, flat] = [await solve(h, { ...lean, ground: 0 }), await solve(h, { ...lean, spots: four(-20, -20, 30, 30, () => 0) })];
    expect([flat.dig, ...flat.soils.map((s) => s.volume), flat.buried, flat.lean, flat.gravel, flat.fill].map((v, i) => Math.abs(v - [one.dig, ...one.soils.map((s) => s.volume), one.buried, one.lean, one.gravel, one.fill][i]!) < 1e-4)).toEqual(Array<boolean>(7).fill(true));
  });
  it('비탈은 높은 쪽으로 더 멀리 오르고, 켜마다 비탈이 달라도 모자라게 파지 않는다', () => {
    const land = new Land(QUAD.flatMap((t) => t.flatMap((i) => spots[i]!)));
    const bed = { loops: [[0, 0, 2, 0, 2, 2, 0, 2]], floor: -2 };
    /** 칸의 가운데마다: 네모까지의 거리로 비탈을 오른 높이(켜는 나가며 그 자리의 땅에서부터) */
    const columns = (climb: (x: number, r: number) => number): number => {
      let s = 0;
      for (let x = -4.975; x < 9; x += 0.05) for (let y = -4.975; y < 7; y += 0.05) s += Math.max(0, f(x) - climb(x, Math.max(-x, x - 2, -y, y - 2, 0) - 0.5)) * 0.0025;
      return s;
    };
    const one = new Pit(toEnd(hangOn([bed], [{ from: 0, to: Infinity, slope: 0.5 }], 0.5, land)), [], 0.5, 0, land);
    const want = columns((_, r) => -2 + Math.max(0, r) / 0.5);
    const edge = toEnd(one.daylight())!.edge;
    const xs = edge.filter((_, i) => i % 2 === 0);
    // 왼쪽 가: −x − 0.5 = (0.1x + 2) ÷ 2, 오른쪽 가: x − 2.5 = (0.1x + 2) ÷ 2
    expect([Math.abs(toEnd(one.volume(-2, land.high))! - want) < 0.02, r3(xs.reduce((m, v) => Math.min(m, v), Infinity)), r3(xs.reduce((m, v) => Math.max(m, v), -Infinity))]).toEqual([true, r3(-1.5 / 1.05), r3(3.5 / 0.95)]);
    // 위 1 m는 1 : 1, 그 밑은 곧게: 오른쪽은 x = 2.5에서 땅 밑 1 m까지 곧게 오른 뒤 45°로 나간다
    const two = new Pit(toEnd(hangOn([bed], [{ from: 0, to: 1, slope: 1 }, { from: 1, to: Infinity, slope: 0 }], 0.5, land)), [], 0.5, 0, land);
    const got = toEnd(two.volume(-2, land.high))!;
    const least = columns((x, r) => (r <= 0 ? -2 : ((edgeX) => f(edgeX) - 1 + r)(x < -0.5 ? -0.5 : x > 2.5 ? 2.5 : x)));
    expect([got > least - 0.02, got < least * 1.06]).toEqual([true, true]);
  });
  it('밑이 땅보다 높이 뜬 데를 말하고, 땅을 모르는 데까지 파야 하면 셈하지 않고 까닭을 말한다. 구덩이 너머의 언덕은 파지 않는다', async () => {
    // 밑이 −0.5인 기초 셋: x = 0은 0.5 깊이, x = −4의 것은 반쯤, x = −12의 것은 온통 뜬다. 하나는 점들 밖에 있다
    const feet = [0, -6000, -14_000, 60_000].map((x) => T('FOOTING', x, 0, 2000, 2000, -500, 300));
    const h = await house(feet);
    const got = await solve(h, { ...SET, work: 0, spots });
    // 땅은 x = −5에서 −0.5: 가운데 기초는 x −5 ~ −4의 반만 묻힌다
    expect([r3(got.dig), r3(got.float.area), r3(got.float.most), got.outside]).toEqual([r3(4 * 0.6 + 2 * 0.05), 2 + 4, r3(1.4 - 0.5), 1]);
    const told = digTell(await boardOf(h, { ...SET, work: 0, spots }));
    expect(['밑이 지금 땅보다 높이 떠 있어 돋우어야 하는 데: 6 m² · 가장 많이 뜬 높이 0.9 m', '땅의 높이를 모르는 데에만 서 있어 세지 않은 것이 1개 있습니다.', '지금 땅은 넣은 점 4개를 세모로 이은 면으로 보았습니다. 그 높이의 범위: -2 ~ +3 m'].filter((t) => !told.includes(t))).toEqual([]);
    expect([await whyOf(h, { ...SET, spots: four(-0.2, -5, 30, 5, f) }), await whyOf(h, { ...SET, spots: four(0.5, -5, 30, 5, f) }), await whyOf(h, { ...SET, spots: [[0, 0, 1], [1, 1, 1], [2, 2, 1]] }), await whyOf(h, { ...SET, terrain: '지형' })]).toEqual([
      expect.stringMatching(/^구덩이가 땅의 높이를 아는 데의 끝에 닿아 셈하지 않았습니다\..* 닿은 길이: \d/), expect.stringMatching(/^기초의 밑에 땅의 높이를 모르는 데가 있어 .* 모르는 넓이: 1 m²$/), '넣은 점들이 모두 한 줄에 놓여 땅의 면을 만들 수 없습니다.', '「지형으로 볼 것」에 맞는 것이 모형에 없습니다.',
    ]);
    // 단면의 선이 점들 밖으로 나가도 줄은 아는 데에만 긋는다
    const near = await solve(h, { ...SET, spots: four(-2, -2, 4, 4, f), cuts: [[[-9, 1], [9, 1]]] });
    expect([near.cuts[0]!.line.length > 4, near.cuts[0]!.line.every((p) => p.every(Number.isFinite)), [near.cuts[0]!.line[0]![0], near.cuts[0]!.line.at(-1)![0]].map((v) => Math.round(v)), near.cuts[0]!.land!.map((l) => [r3(l[0]![0]), r3(l.at(-1)![0])])]).toEqual([true, true, [7, 13], [[7, 13]]]);
    // 1 m 나가면 땅이 바닥보다 낮고, 4 m 밖에서 3 m 솟은 언덕: 45°의 줄은 언덕 밑으로 들어가지만 이어지지 않으므로 파지 않는다
    const hill = [-20, 3.2, 3.3, 6, 6.1, 20].map((x, i): number => [0, 0, -3, -3, 6, 6][i]! + 0 * x);
    const xs = [-20, 3.2, 3.3, 6, 6.1, 20];
    const land = new Land(xs.slice(1).flatMap((_, i) => QUAD.flatMap((t) => t.flatMap((k) => ((c) => c[k]!)([[xs[i]!, -20, hill[i]!], [xs[i + 1]!, -20, hill[i + 1]!], [xs[i + 1]!, 20, hill[i + 1]!], [xs[i]!, 20, hill[i]!]])))));
    const pit = new Pit(toEnd(hangOn([{ loops: [[0, 0, 2, 0, 2, 2, 0, 2]], floor: -2 }], [{ from: 0, to: Infinity, slope: 1 }], 0.5, land)), [], 0.5, 0, land);
    const day = toEnd(pit.daylight())!;
    expect([day.cut, day.edge.filter((_, i) => i % 2 === 0).reduce((m, v) => Math.max(m, v), -Infinity) < 3.3]).toEqual([true, true]);
  });
  it('이웃한 구덩이의 사이에 좁게 남는 흙도 기운 땅까지만 함께 판다', async () => {
    const two = [T('FOOTING', 0, 0, 2000, 2000, -1500, 400), T('FOOTING', 3600, 0, 2000, 2000, -1500, 400)];
    const h = await house(two);
    const [plain, both] = [await solve(h, { ...SET, spots }), await solve(h, { ...SET, spots, neck: 0.8 })];
    // 저마다 3 × 3, 사이 0.6 × 3은 x 2.5 ~ 3.1: 거기 땅은 0.28
    expect([r3(both.dig - plain.dig), r3(areaOf(both.top))]).toEqual([r3(0.6 * 3 * 1.78), r3(6.6 * 3)]);
    // 돌려 놓아 변이 직각이 아니면 둘레를 이어 센다: 두 길의 답이 같다
    const beds = (turn: number, lean: number) => [0, 2.9].map((x) => ({ loops: [[[x, 0], [x + 2, 0], [x + 2, 2], [x + lean, 2]].flatMap(([p, q]) => [p! * Math.cos(turn) - q! * Math.sin(turn), p! * Math.sin(turn) + q! * Math.cos(turn)])], floor: -1.2 }));
    const dug = (turn: number, lean: number): number => toEnd(new Pit(beds(turn, lean), [{ top: 0, bottom: -5, slope: 0.25 }], 0.1, 0.6).volume(-1.2, 0))!;
    expect([Math.abs(dug(0, 0) - dug(0.4, 0)) < 1e-3, Math.abs(dug(0, 0) - dug(0, 1e-3)) < 0.02]).toEqual([true, true]);
  });
});

describe('땅고르기', () => {
  const foot = T('FOOTING', 90_000, 0, 1000, 1000, 50_000, 300);
  /** 10 × 10 m의 구역에서 땅은 x = 5에서 계획 땅(0.5)과 만난다 */
  const spots = four(-20, -20, 30, 30, (x) => 0.1 * x);
  const zones = [{ name: '마당', z: 0.5, ring: ring(0, 0, 10, 10) }];
  it('깎는 흙과 돋우는 흙을 지우지 않고 따로 내고, 겉흙을 걷은 몫은 깎기에서 빼고 돋우기에 더한다', async () => {
    const h = await house([foot]);
    const [bare, strip] = [(await solve(h, { ...GRADE, spots, zones })).grade!, (await solve(h, { ...GRADE, spots, zones, strip: 0.2 })).grade!];
    expect([bare.cut, bare.fill, bare.strip, bare.worked, bare.deepest!.by, bare.highest!.by, bare.turn.filter((_, i) => i % 2 === 0).every((x) => Math.abs(x + h.o.index.shift[0]! - 5) < 1e-4)].map((v) => (typeof v === 'number' ? r3(v) : v))).toEqual([12.5, 12.5, 0, 100, 0.5, 0.5, true]);
    // 걷은 뒤의 땅은 0.1x − 0.2: x = 7에서 만난다
    expect([strip.cut, strip.fill, strip.strip, strip.need, strip.spare, strip.haul, strip.trucks, strip.stripTrucks].map((v) => r3(v))).toEqual([4.5, 24.5, 20, 27.222, r3(4.5 - 24.5 / 0.9), r3((24.5 / 0.9 - 4.5) * 1.25), 4, 4]);
  });
  it('구역 밖의 비탈은 넣은 기울기로 지금 땅까지이고, 이웃한 구역의 속과 그 너머로는 나가지 않는다', async () => {
    const h = await house([foot]);
    const flat = { ground: 0 };
    const up = (await solve(h, { ...GRADE, ...flat, zones: [{ name: '가', z: 1, ring: ring(0, 0, 10, 8) }], bank: 2 })).grade!;
    const down = (await solve(h, { ...GRADE, ...flat, zones: [{ name: '가', z: -1, ring: ring(0, 0, 10, 8) }], shave: 1.5 })).grade!;
    expect([up.cut, up.fill, up.fillSide, up.worked, down.cut, down.fill, down.cutSide].map((v) => r3(v))).toEqual([0, r3(frustum(10, 8, 1, 2)), r3(frustum(10, 8, 1, 2) - 80), 14 * 12, r3(frustum(10, 8, 1, 1.5)), 0, r3(frustum(10, 8, 1, 1.5) - 80)]);
    // 높은 구역(1 m)의 옆에 폭 1 m의 낮은 구역(0): 비탈은 그 구역을 건너가지 않는다
    const near = (await solve(h, { ...GRADE, ...flat, zones: [{ name: '높은', z: 1, ring: ring(0, 0, 10, 8) }, { name: '낮은', z: 0, ring: ring(10, 0, 1, 8) }], bank: 2 })).grade!;
    // 세 변의 비탈과 네 귀. 낮은 구역 쪽의 두 귀는 낮은 구역의 앞으로 돌아 나간다
    const corner = (4 * 1) / 3;
    expect([r3(near.fillSide), near.zones.map((z) => [z.name, r3(z.fill)])]).toEqual([r3((10 + 10 + 8) * 1 + 4 * corner), [['높은', 80], ['낮은', 0]]]);
  });
  it('둘레를 적지 않은 구역은 대지의 나머지이고, 경계를 넘는 거리와 겹친 구역과 빈 값과 모르는 땅을 말한다', async () => {
    const h = await house([foot], { site: { ring: box(-5000, -5000, 30_000, 25_000), z: -300, h: 300 } });
    const set: DigSet = { ...GRADE, ground: 0, plot: ring(0, 0, 20, 10), zones: [{ name: '주차', z: 1, ring: ring(0, 0, 5, 10) }, { name: '마당', z: 0.2 }], bank: 1 };
    // 1 m 높은 구역의 귀에서는 두 비탈이 만나는 데까지 1.41 m 나간다
    const rest = (await solve(h, set)).grade!;
    expect([rest.zones.map((z) => [z.name, r3(z.area), r3(z.fill)]), rest.over!.over >= Math.SQRT2 && rest.over!.over < 1.425]).toEqual([[['주차', 50, 50], ['마당', 150, 30]], true]);
    const board = await boardOf(h, set);
    expect(digIssues(board, new Map()).map((i) => i.title)).toEqual(['땅고르기 · 대지의 경계를 넘음']);
    // 둘레를 넣지 않으면 모형의 대지 30 × 25
    const site = await boardOf(h, { ...set, plot: undefined as never, zones: [{ name: '온 대지', z: 0.1 }], bank: 0 });
    expect([r3(site.grade!.zones[0]!.area), site.notes().some((t) => t.startsWith('대지의 둘레를 넣지 않아'))]).toEqual([750, true]);
    const lap = [{ name: '가', z: 1, ring: ring(0, 0, 5, 5) }, { name: '나', z: 0, ring: ring(4, 0, 5, 5) }];
    expect([await whyOf(h, { ...set, zones: lap }), await whyOf(h, { ...set, bank: undefined as never }), await whyOf(h, { ...set, zones: [{ name: '가', z: 1, ring: ring(0, 0, 20, 10) }, { name: '나', z: 0 }] }), await whyOf(h, { ...GRADE, spots, zones: [{ name: '먼', z: 0, ring: ring(200, 0, 5, 5) }] })].map((s) => s.slice(s.indexOf(' 계획 땅의 구역이') > 0 ? s.indexOf(' 계획 땅의 구역이') + 1 : s.indexOf('땅고르기는') > 0 ? s.indexOf('땅고르기는') : s.indexOf('둘레를 적지')))).toEqual([
      '계획 땅의 구역이 서로 겹쳐 땅고르기를 셈하지 않았습니다: 가 · 나 5 m²', '땅고르기는 넣지 않은 값이 있어 셈하지 않았습니다: 돋운 비탈(세로 1에 가로)', '둘레를 적지 않은 구역에 남는 데가 없어 땅고르기를 셈하지 않았습니다: 나', '계획 땅의 구역이 땅의 높이를 아는 데에 들지 않아 땅고르기를 셈하지 않았습니다. 구역의 좌표를 확인해 주세요.',
    ]);
    // 구역이 점들 밖으로 2 m 나간다: 아는 데의 흙만 적고, 남는 흙과 차는 말하지 않는다
    const half = (await solve(h, { ...GRADE, spots: four(0, -5, 8, 15, () => 0), zones: [{ name: '가', z: 1, ring: ring(0, 0, 10, 10) }] })).grade!;
    expect([r3(half.fill), r3(half.blind.area), half.need, half.spare, half.trucks]).toEqual([80, 20, undefined, undefined, undefined]);
    const edge = (await solve(h, { ...GRADE, spots: four(-5, -5, 10.5, 15, () => 0), zones: [{ name: '가', z: 1, ring: ring(0, 0, 10, 10) }], bank: 2 })).grade!;
    expect([edge.blind.area, edge.blind.long > 10, edge.trucks]).toEqual([0, true, undefined]);
  });
  it('구덩이와 함께 내되 겹친 데를 말하고, 표와 그림과 CSV와 내역서에 적는다. 겹치면 내역서에는 넣지 않는다', async () => {
    const h = await house([T('FOOTING', 2000, 2000, 2000, 2000, -1500, 500)], { unit: 'ft' });
    const both: DigSet = { ...SET, ...GRADE, spots, zones, grid: 2.5, plot: ring(0, 0, 12, 12) };
    const board = await boardOf(h, both);
    const { found, grade } = board;
    expect([r3(grade!.pit), found.cuts.map((c) => [c.land!.length, c.plan!.length, r3(c.plan![0]![0]![1] + h.o.index.shift[2]!)])]).toEqual([9, [[1, 1, 0.5], [1, 1, 0.5]]]);
    // 넣은 대지의 둘레는 구덩이도 본다: 윗가의 왼쪽은 x = 1.5
    expect(found.clashes.map((c) => [c.kind, c.over, r3(c.room)])).toEqual([['plot', 0, 1.5]]);
    expect(digTell(board).some((t) => t.startsWith('땅고르기와 구덩이는 저마다 지금 땅에서 셌습니다. 겹친 데의 흙은 두 쪽에 다 들어 있으니'))).toBe(true);
    const tables = board.tables();
    expect([tables.map((t) => t.mark), tables.every((t) => t.rows.every((r) => r.length === t.heads.length))]).toEqual([['켜마다 파내는 흙', '되메우기와 내갈 흙', '파는 바닥의 높이마다', '경계와 이웃한 것', '땅고르기: 구역마다', '땅고르기: 겉흙과 남는 흙', '땅고르기: 높이 차와 경계', '넣은 값'], true]);
    const csv = board.csv();
    const grid = csv.filter((r) => r[0] === '높이 차');
    expect([csv.every((r) => r.length === csv[0]!.length), csv[0]!.slice(-5), grid.length, grid.every((r) => Math.abs((r.at(-2) as number) - (r.at(-3) as number) - (r.at(-1) as number)) < 2e-3)]).toEqual([true, ['X (ft)', 'Y (ft)', '지금 땅의 높이 (ft)', '계획 땅의 높이 (ft)', '높이 차 (ft)'], 16, true]);
    const pages = toEnd(board.lay(LOSS_PEN, { w: 400, h: 300 }))!;
    const texts = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect([['땅고르기의 평면', '마당 +1.64', '깎는 데', '돋우는 데', '계획 땅의 구역', '점을 이은 세모', '계획 땅 +1.64'].filter((t) => !texts.includes(t)), pages.some((p) => (p.fills ?? []).length >= 4), board.wires()!.positions.length > 100]).toEqual([[], true, true]);
    // 범례마다 견본이 있다: 글의 왼쪽, 같은 높이에 선이 놓였다
    const marked = (b: DigBoard, text: string): number => toEnd(b.lay(LOSS_PEN, { w: 400, h: 300 }))!.flatMap((p) => p.signs!.filter((s) => s.texts.some((t) => t.text === '손대는 데의 가')).flatMap((s) => s.texts.filter((t) => t.text === text && t.left).map((t) => p.signs!.flatMap((q) => q.lines.filter((l) => l.points.every((v, i) => (i % 2 ? Math.abs(v - t.y) < 0.65 * t.height : v < t.x - t.width / 2 && v > t.x - t.width / 2 - 3.5 * t.height)))).length))).reduce((m, v) => Math.min(m, v), Infinity);
    const over = await boardOf(h, { ...both, plot: ring(1, 1, 10, 10) });
    expect(['깎는 데', '돋우는 데', '계획 땅의 구역', '손대는 데의 가', '대지의 경계', '점을 이은 세모', '경계를 넘는 데'].filter((t) => !(marked(over, t) >= 1 && marked(over, t) < Infinity))).toEqual([]);
    // 단면의 오른쪽 글들은 글자 높이의 1.5배보다 가깝지 않다
    const beside = pages.flatMap((p) => p.signs!.map((s) => s.texts.filter((t) => /^지금 땅 |^계획 땅 \+| 1:/.test(t.text)).sort((a, b) => a.y - b.y))).filter((l) => l.length > 1);
    expect([beside.length, beside.every((l) => l.length === 3 && l.every((t, i) => !i || t.y - l[i - 1]!.y > 1.5 * t.height))]).toEqual([2, true]);
    const billed = async (set: DigSet): Promise<[string[], boolean[]]> => {
      h.counted.digSet = { ...set, bill: true };
      h.counted.moldSet = {};
      const bill = billMade(await h.counted.billed(no), h.o.index.lengthUnit);
      if ('why' in bill) throw new Error(bill.why);
      return [bill.board.rows.filter((r) => r.group === 'soil').map((r) => bill.board.nameOf(r)).sort(), ['땅고르기는 구덩이와 겹쳐', '땅고르기를 셈하지 못했거나', '「물량 내역서에도 적기」를 켰지만'].map((s) => bill.notes!.some((t) => t.startsWith(s)))];
    };
    expect(await billed(both)).toEqual([['남는 흙 내가기', '되메우기', '터파기: 흙'], [true, false, false]]);
    // 겹치지 않는 구역이면 두 쪽을 다 적고, 구덩이의 값을 하나도 넣지 않으면 땅고르기만
    const apart = [{ name: '마당', z: 1.5, ring: ring(10, 0, 10, 10) }];
    expect(await billed({ ...both, zones: apart, strip: 0.1 })).toEqual([['겉흙 걷기', '남는 흙 내가기', '되메우기', '땅 깎기', '땅 돋우기', '땅고르기에 모자라는 흙 들여오기', '터파기: 흙'], [false, false, false]]);
    expect(await billed({ ...GRADE, spots, zones })).toEqual([['땅 깎기', '땅 돋우기', '땅고르기에 모자라는 흙 들여오기'], [false, false, false]]);
    expect(await billed({ ...both, zones: [{ name: '밖', z: 0, ring: ring(25, 0, 10, 10) }] })).toEqual([['남는 흙 내가기', '되메우기', '터파기: 흙'], [false, true, false]]);
  });
  it('땅고르기와 구덩이의 차례를 정하면 겹친 데의 흙을 한 번만 세고, 내역서에 두 쪽을 다 적는다. 정할 수 없는 꼴이면 까닭을 말하고 앞의 답 그대로다(135차)', async () => {
    // 2 × 2 m 기초(밑 −1.5, 두께 0.5), 작업 폭 0.5, 비탈 1:1. 20 × 20 m 구역을 0.5 m 깎고 겉흙 0.2 m를 걷는다
    const h = await house([T('FOOTING', 2000, 2000, 2000, 2000, -1500, 500)]);
    const set: DigSet = { ...SET, ...GRADE, ground: 0, soils: [{ name: '흙', slope: 1 }], strip: 0.2, zones: [{ name: '마당', z: -0.5, ring: ring(-5, -5, 20, 20) }] };
    const of = async (more: Partial<DigSet>): Promise<[DigsFound, (number | undefined)[]]> => ((f) => [f, [f.dig, f.fill, f.grade!.cut, f.grade!.strip, f.grade!.pit].map(r3)] as [DigsFound, (number | undefined)[]])(await solve(h, { ...set, ...more }));
    const [deep, low, mid] = [frustum(3, 3, 1.5, 1), frustum(3, 3, 1, 1), frustum(3, 3, 1.3, 1)];
    expect((await of({}))[1]).toEqual([deep, deep - 2, 400 * 0.3, 400 * 0.2, 36].map(r3));
    const [flat, first] = await of({ first: 'grade' });
    expect([first, flat.order, r3(flat.cuts[0]!.land![0]![0]![1]), flat.set.ground]).toEqual([[low, low - 2, 120, 80, 0].map(r3), { by: 'grade', zone: '마당' }, 0, 0]);
    const [dug, last] = await of({ first: 'pit' });
    expect([last, r3(dug.order!.cut), r3(dug.order!.strip)]).toEqual([[deep, low - 2, 120 - (mid - low), 80 - (deep - mid), 0].map(r3), r3(mid - low), r3(deep - mid)]);
    // 어느 차례로든 나오는 흙과 되메우는 흙은 같다
    expect(r3(dug.dig + dug.grade!.cut + dug.grade!.strip)).toBe(r3(flat.dig + flat.grade!.cut + flat.grade!.strip));
    // 켜가 둘이면 깎인 만큼 첫 켜가 얇아지고, 돋우면 돋운 흙이 한 켜 더 있다
    const two: DigSet['soils'] = [{ name: '위', thick: 0.8, slope: 1 }, { name: '밑', slope: 0 }];
    const [cut] = await of({ first: 'grade', soils: two });
    expect(cut.soils.map((s) => [s.name, r3(s.top - s.bottom), r3(s.volume)])[0]).toEqual(['위', 0.3, r3(frustum(3, 3, 0.3, 1))]);
    const [raised] = await of({ first: 'grade', zones: [{ name: '마당', z: 0.4, ring: ring(-5, -5, 20, 20) }] });
    expect(raised.soils.map((s) => [s.name, r3(s.top - s.bottom)])[0]).toEqual(['돋운 흙', 0.6]);
    const told = async (more: Partial<DigSet>): Promise<string> => digTell(await boardOf(h, { ...set, ...more })).join(' ');
    expect([(await told({ first: 'grade' })).includes('구덩이가 든 구역: 마당'), (await told({ first: 'pit' })).includes('뺀 흙: 깎는 흙'), (await told({})).includes('차례를 정하면 한 번만 셉니다')]).toEqual([true, true, true]);
    const sloped = { ground: undefined as never, spots: four(-30, -30, 40, 40, (x) => 0.02 * x) };
    for (const [more, why] of [[{ first: 'grade', zones: [{ name: '마당', z: -0.5, ring: ring(1, 1, 20, 20) }] }, '구덩이의 윗가가 계획 땅의 한 구역 안에 들지 않음'], [{ first: 'pit', ...sloped }, '지금 땅이 기울었을 때는 먼저 고르는 차례만 셈함'], [{ first: 'grade', ...sloped, soils: two }, '지금 땅이 기울었는데 흙의 켜가 둘 이상임']] as [Partial<DigSet>, string][]) {
      const { first: _, ...rest } = more;
      expect([(await told(more)).includes(`정한 차례로는 셈하지 못했습니다: ${why}`), (await of(more))[1]]).toEqual([true, (await of(rest))[1]]);
    }
    const board = await boardOf(h, { ...set, first: 'pit' });
    expect(board.tables().flatMap((t) => t.rows).find((r) => r[0] === '구덩이까지 더해 남는 흙')?.[1]).toBe(board.cube(dug.spare! + dug.grade!.spare!));
    h.counted.digSet = { ...set, first: 'pit', bill: true };
    h.counted.moldSet = {};
    const bill = billMade(await h.counted.billed(no), h.o.index.lengthUnit);
    expect('why' in bill ? bill.why : bill.board.rows.filter((r) => r.group === 'soil').map((r) => bill.board.nameOf(r)).sort()).toEqual(['겉흙 걷기', '남는 흙 내가기', '되메우기', '땅 깎기', '땅고르기에서 남는 흙 내가기', '터파기: 흙']);
  });
  it('구덩이를 셈하지 않아도 땅고르기를 앞 판과 견준다: 지형만 달라진 두 판', async () => {
    const mesh = (lift: number): LandMesh => ({ points: four(-20, -20, 30, 30, (x) => 0.1 * x + lift).map((p) => p.map((v) => v * 1000) as [number, number, number]), tris: QUAD });
    const [now, past] = [await house([foot], {}, mesh(0)), await house([foot], {}, mesh(-0.5))];
    const set: DigSet = { ...GRADE, terrain: '지형', zones };
    now.counted.digSet = set;
    const diff = JSON.stringify(await compareTable('digs', now.host, now.counted, { counted: past.counted, host: past.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, now.o.index.lengthUnit, no));
    // 땅이 0.5 m 낮던 판에서는 모두 돋운다: 계획 0.5에서 0.1x − 0.5까지
    expect(['12.5 m³', '50 m³'].filter((t) => !diff.includes(t))).toEqual([]);
    now.counted.digSet = { ...set, shave: undefined as never };
    expect(await compareTable('digs', now.host, now.counted, { counted: past.counted, host: past.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, now.o.index.lengthUnit, no)).toBe(null);
  });
});
