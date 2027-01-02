/**
 * 크레인 여러 대로 나누기(129차 — liftcrew.ts · crewsheet.ts): 손으로 답을 아는 땅에서 몇 대가 어디에 서는지, 적어도 몇 대인지, 못 드는 까닭, 겹침, 길이 막힌 자리, 파일에서 연 현장의 표와 CSV와 줄. 무작위 견줌은 저장소에 넣지 않았다. 창은 liftdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crewTell } from '../../src/app/crewsheet';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { handRows, type LiftSet, liftSetOf } from '../../src/app/liftbook';
import { crewOf, type CrewAsk, type CrewKind, pairsOf, type Sweeper, type SweepPair } from '../../src/app/liftcrew';
import { arenaFrom, meetsOf, tiePart } from '../../src/app/liftmeet';
import { type BoomSize, halfOf, spotAround, spotOf, swingOf } from '../../src/app/liftpath';
import { crowdOf } from '../../src/app/liftswing';
import { liftIssues, liftsMade } from '../../src/app/liftdlg';
import type { LiftBoard } from '../../src/app/liftsheet';
import { clash, type PlaceLoad, seatIn, type Zone } from '../../src/app/liftplace';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { Visibility } from '../../src/app/visibility';
import { box2, liftIfc } from './lifthouse';
import { opened, type Opened } from './modelcheck';

/** 12 m까지 5 t, 20 m까지 2 t */
const KIND: CrewKind = { name: 'A', charts: [{ name: '붐', near: 2, rows: [{ r: 12, kg: 5000 }, { r: 20, kg: 2000 }] }], body: { name: 'A', long: 6, wide: 5, tail: 3 } };
const load = (x: number, y: number, kg: number): PlaceLoad => ({ load: { kg, more: 0, at: [x, y], slack: 0, low: 0, top: 1 }, yards: null, every: false });
const strip = (x0: number, x1: number, y0 = -10, y1 = 0): Zone => ({ name: `${x0}`, z: 0, ring: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
const ask = (loads: PlaceLoad[], more: Partial<CrewAsk> = {}): ReturnType<typeof toEnd<import('../../src/app/liftcrew').Crew>> =>
  toEnd(crewOf({ kinds: [KIND], zones: [strip(0, 100)], blocks: [], yards: [], loads, rule: { use: 1 }, snap: ([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100], lifts: () => true, ...more }));

it('띠 모양의 땅: 2 t 셋이 41 m마다 있으면 세 대, 넷이 30 m마다면 두 대이고, 적어도 드는 수의 까닭은 어느 둘도 함께 들 수 없는 것이다', () => {
  // 두 부재의 사이가 40 m를 넘으면 반경 20 m 둘로는 한 자리에서 함께 들 수 없다
  const far = ask([5, 46, 87].map((x) => load(x, 4, 2000)));
  expect([far.mates.length, far.least, far.apart, far.missed]).toEqual([3, 3, [0, 1, 2], []]);
  const near = ask([5, 35, 65, 95].map((x) => load(x, 4, 2000)));
  expect([near.mates.length, near.least, near.missed]).toEqual([2, 2, []]);
  const one = ask([40, 50, 60].map((x) => load(x, 4, 2000)));
  expect([one.mates.length, one.least]).toEqual([1, 1]);
  // 자리에서 부재까지의 반경을 손으로 잰다
  for (const [crew, xs] of [[far, [5, 46, 87]], [near, [5, 35, 65, 95]], [one, [40, 50, 60]]] as const) expect(xs.every((x) => crew.mates.some((m) => Math.hypot(m.at[0] - x, m.at[1] - 4) <= 20 && m.at[1] <= -3 && m.at[1] >= -7))).toBe(true);
});
it('들지 못하는 까닭: 무게, 후크의 높이, 반경, 놓을 자리, 붐의 길. 나머지는 나눈다', () => {
  const tall: CrewKind = { ...KIND, charts: [{ name: '붐', near: 2, rows: [{ r: 12, kg: 5000, high: 20 }, { r: 20, kg: 2000, high: 12 }] }] };
  const high = { ...load(50, 4, 1000), load: { ...load(50, 4, 1000).load, low: 30, top: 31 } };
  const got = ask([load(50, 4, 2000), load(50, 5, 6000), high, load(50, 60, 1000), load(20, 4, 1000)], { kinds: [tall], rule: { use: 1, sling: 2, clear: 1 }, lifts: (_, i) => i !== 4 });
  // 31 + 2 + 1 = 34 > 20. 땅의 끝 y = −3에서 63 m이고 표는 20 m
  expect(got.missed.map((m) => [m.i, m.why, m.need && Math.round(m.need), m.have])).toEqual([[1, 'kg', 6000, 5000], [2, 'high', 34, 20], [3, 'reach', expect.closeTo(40, -1), undefined], [4, 'path', undefined, undefined]]);
  expect([got.mates.length, got.least, got.apart]).toEqual([1, 1, [0]]);
  // 땅이 크레인보다 좁다
  const thin = ask([load(50, 4, 2000)], { zones: [strip(0, 100, -4, 0)] });
  expect([thin.mates, thin.missed, thin.least]).toEqual([[], [{ i: 0, why: 'seat', seat: 'out' }], 0]);
});
it('가까운 데에서는 길이 막히면 막히지 않는 자리를 찾고, 정말 드는 것만 그렇다고 한다', () => {
  // x가 40보다 작은 데에서는 첫째를 들 수 없다
  const got = ask([load(38, 4, 2000), load(30, 4, 2000)], { lifts: (_, i, at) => i !== 0 || at[0] > 45 });
  expect([got.missed, got.mates.every((m) => m.at[0] >= 0)]).toEqual([[], true]);
  expect([got.mates.some((m) => m.at[0] > 45 && Math.hypot(m.at[0] - 38, m.at[1] - 4) <= 20), got.least]).toEqual([true, 1]);
});
it('크기를 넣지 않은 크레인도 가운데에는 서 있다: 크기를 넣은 크레인의 아우트리거 안에 함께 세우지 않는다(132차)', () => {
  // 6.2 m 땅에 6 × 5 m인 A는 가운데에만 서고, 크기가 빈 B는 그 가운데에서 2 m 안에서만 제 것을 든다
  const kinds: CrewKind[] = [KIND, { name: 'B', charts: KIND.charts }];
  const both = (turns: boolean): unknown[] => ((c) => [c.mates.length, c.missed.map((m) => [m.why, m.seat])])(ask([load(3, 8, 2000), load(3, 9, 2000)], { kinds, turns, zones: [strip(0, 6.2, -6.2, 0)], lifts: (k, i, [x, y]) => k === i && (k === 0 || Math.hypot(x - 3.1, y + 3.1) < 2) }));
  expect([both(false), both(true)]).toEqual([[1, [['seat', 'crane']]], [2, []]]);
});
it('놓을 데의 기운 가에 꼭 놓인 자리(크기를 넣지 않음)는 측량 좌표의 반올림으로 밖이 되지 않고, 1 mm 밖은 밖이다(135차)', () => {
  const zone = { name: '땅', z: 0, ring: [[22, -15], [37, -10], [34, 10], [21, 5]] } as Zone;
  const at = (x: number, y: number): string | undefined => seatIn([], [], [zone], [200001 + x - 200001, 450012 + y - 450012], 0, undefined).why;
  // 왼쪽 변: y가 20 m 내려가는 동안 x가 1 m 커진다
  expect([4.6, 4.5, 4, 3.9, 0].map((y) => at(21 + (5 - y) / 20, y))).toEqual(Array(5).fill(undefined));
  expect(at(21.019, 4.6)).toBe('out');
});

it('함께 서 있으면 차지하는 크기와 뒤로 도는 데가 겹치지 않고, 차례로 쓰면 겹쳐도 된다', () => {
  const at = (x: number, y: number, angle = 0, tail = 0): Parameters<typeof clash>[0] => ({ at: [x, y], angle, body: { name: '', long: 6, wide: 4, ...(tail ? { tail } : {}) } });
  // 맞닿은 것은 겹친 것이 아니다. 45° 돌리면 귀가 (6 + 4) ÷ 2√2 = 3.54까지 나온다
  expect([clash(at(0, 0), at(6, 0)), clash(at(0, 0), at(5.9, 0)), clash(at(0, 0), at(0, 4.1)), clash(at(0, 0), at(6.6, 0, Math.PI / 4)), clash(at(0, 0), at(6.5, 0, Math.PI / 4))]).toEqual([false, true, false, false, true]);
  // 뒤로 도는 원끼리, 원과 네모
  expect([clash(at(0, 0, 0, 4), at(7.9, 0, 0, 4)), clash(at(0, 0, 0, 4), at(8.1, 0, 0, 4)), clash(at(0, 0, 0, 4), at(6.9, 0)), clash(at(0, 0, 0, 4), at(7.1, 0))]).toEqual([true, false, true, false]);
  // 둘이 8 m 땅에: 저마다 길만 막혀 한 대로는 안 되고, 함께는 설 데가 없다
  const small: Partial<CrewAsk> = { zones: [strip(0, 9, -7, 0)], lifts: (_, i, p) => (i ? p[0] > 4.5 : p[0] <= 4.5) };
  const loads = [load(0, 6, 1000), load(9, 6, 1000)];
  const [both, turns] = [ask(loads, small), ask(loads, { ...small, turns: true })];
  expect([both.mates.length, both.missed.map((m) => [m.why, m.seat]), turns.mates.length, turns.missed]).toEqual([1, [['seat', 'crane']], 2, []]);
});
it('가장 많이 드는 자리끼리 겹치면, 덜 드는 자리로 비켜 세운다: 함께 서도 되는 것을 겹쳐 남았다고 하지 않는다(133차)', () => {
  // 땅의 줄(y = −3)에서 2 t까지의 반경은 옆으로 √(20² − 7²) = 18.73. 첫째는 x ≤ 4.2에서, 둘째는 x ≤ 8에서, 셋째와 넷째는 x ≥ 5에서만 든다. 셋을 드는 5 ~ 8에 먼저 세우면 첫째가 남는다
  const s = Math.sqrt(20 ** 2 - 7 ** 2);
  const got = ask([load(4.2 - s, 4, 2000), load(8 - s, 4, 2000), load(5 + s, 4, 2000), load(5 + s, 4.01, 2000)], { zones: [strip(0, 60, -8, 0)] });
  const [one, two] = got.mates.map((m) => m.at[0]).sort((a, b) => a - b) as [number, number];
  expect([got.missed, got.mates.length, one <= 4.21, two - one > 5]).toEqual([[], 2, true, true]);
});
it('두 대의 붐: 맡은 것의 반경의 합과 여유보다 멀면 닿지 않고, 가까우면 그때 드는 것을 말한다', () => {
  const pairs = pairsOf([{ name: 'A', at: [0, 0], idle: 4, works: [{ no: 'P1', r: 10 }, { no: 'P2', r: 20 }] }, { name: 'B', at: [30, 0], idle: 4, works: [{ no: 'P3', r: 9 }] }, { name: 'C', at: [0, 100], idle: 4, works: [{ no: 'P4', r: 9 }] }], 0.5);
  // 20 + 9 + 0.5 < 30, 20 + 9 + 0.5 < 100
  expect(pairs.map((p) => [p.one, p.two, p.over < 0, p.ones, p.twos])).toEqual([['A', 'B', true, [], []], ['A', 'C', true, [], []], ['B', 'C', true, [], []]]);
  const [near] = pairsOf([{ name: 'A', at: [0, 0], idle: 4, works: [{ no: 'P1', r: 10 }, { no: 'P2', r: 20 }] }, { name: 'B', at: [28, 0], idle: 4, works: [{ no: 'P3', r: 9 }] }], 0.5);
  expect(near).toEqual({ one: 'A', two: 'B', far: 28, over: 1.5, ones: ['P2'], twos: ['P3'] });
});

it('반경으로 못 가른 두 대를 높이와 도는 쪽으로 다시 본다: 높은 수평 붐 밑, 서로 등진 길, 한쪽만 돌리면 되는 것, 셋째 크레인까지(132차)', () => {
  type V = [number, number];
  const room = 1;
  /** 들어 올리는 데와 놓는 데마다. 쪽은 swingOf가 고르고, 선 것이 없으면 두 쪽이 다 된다 */
  const crane = (name: string, x: number, boom: BoomSize, works: { pick: V; put: V; low?: number }[], z = 0): Sweeper => {
    const at: V = [x, 0];
    const all = works.map(({ pick, put, low = 0 }) => ((swing) => ({ boom, z, ends: swing.ends!, path: swing.path, other: swing.other! }))(swingOf({
      boom, z, pick: spotOf(at, [...pick, ...pick]), put: spotAround(at, put, 0), load: { wide: 1, slim: 0.2, inward: 0.2, tall: 1, low }, rule: { room, clear: 1, sling: 2 }, crowd: crowdOf([], at), skip: new Set(), stops: [], highAt: () => Infinity,
    })));
    return {
      name, at, idle: boom.flat ? boom.long + halfOf(boom) : 0, works: works.map(({ pick, put }, i) => ({ no: `${name}${i + 1}`, r: Math.max(...[pick, put].map((p) => Math.hypot(p[0] - x, p[1]))) + 1 })),
      arena: arenaFrom(z, 0, boom.flat ? [boom] : [], all),
    };
  };
  const meet = (...all: Sweeper[]): SweepPair[] => toEnd(meetsOf(all, pairsOf(all, room), room))!;
  const told = (l: SweepPair[]): unknown[] => l.map((p) => [p.one + p.two, p.state, p.ones, p.twos, ...(p.rest ? ['쉴 때도'] : []), ...(p.flips ? [p.flips.map((f) => f.no)] : [])]);
  const tower = (foot: number): BoomSize => ({ long: 30, foot, ahead: -10, thick: 1, flat: true });
  const crawler: BoomSize = { long: 30, foot: 2, ahead: 0, thick: 1 };
  // 40 m 떨어진 타워 둘: 붐의 높이가 15 m 다르고 높은 쪽의 줄은 낮은 쪽의 붐이 오는 데(10 m)까지 나가지 않는다
  const low = crane('B', 40, tower(30), [{ pick: [40, 12], put: [55, 0] }]);
  expect([meet(crane('A', 0, tower(45), [{ pick: [0, -6], put: [5, 0] }]), low), meet(crane('A', 0, tower(45), [{ pick: [0, -6], put: [15, 0] }]), low), meet(crane('A', 0, tower(30), []), low)].map(told)).toEqual([
    [['AB', 'high', [], []]], [['AB', 'touch', ['A1'], ['B1']]], [['AB', 'touch', [], ['B1'], '쉴 때도']],
  ]);
  // 땅의 크레인 둘(사이 36 m): A는 북쪽에서 서쪽으로 가고 B는 늘 동쪽에 있다
  const east = crane('B', 36, crawler, [{ pick: [36, 20], put: [56, 0] }]);
  expect(told(meet(crane('A', 0, crawler, [{ pick: [0, 20], put: [-20, 0] }]), east))).toEqual([['AB', 'path', [], []]]);
  // 선 것이 없으면 시계 반대 방향이다: 남쪽에서 북쪽으로 가는 A는 동쪽을, 북쪽에서 남쪽으로 가는 B와 C는 서쪽을 지난다. 사이 24 m에 저마다 20 m다
  const south = { pick: [0, -20] as V, put: [0.1, 20] as V };
  const [b, c] = [24, 48].map((x, i) => crane('BC'[i]!, x, crawler, [{ pick: [x, 20], put: [x + 0.1, -20] }])) as [Sweeper, Sweeper];
  expect(told(meet(crane('A', 0, crawler, [south]), b, c))).toEqual([['AB', 'turn', ['A1'], ['B1'], ['A1']], ['AC', 'far', [], []], ['BC', 'path', [], []]]);
  // A에 늘 동쪽에만 있는 것이 더 있으면 B를 돌려야 하고, 그러면 C도 돌려야 한다
  expect(told(meet(crane('A', 0, crawler, [south, { pick: [20, 1], put: [18, 8] }]), b, c)).map((p) => [(p as unknown[])[1], (p as unknown[]).at(-1)])).toEqual([['turn', ['B1']], ['far', []], ['turn', ['B1', 'C1']]]);
  // 높은 타워의 짧은 붐(10 m)은 A의 가운데까지 오지 않지만, 그 기둥은 땅에서부터 서 있다: 서쪽으로 도는 A는 서쪽 기둥이 있으면 동쪽으로 돌려야 하고, 동쪽 기둥에는 닿지 않는다
  const west = crane('A', 0, crawler, [{ pick: [0, 20], put: [0.1, -20] }]);
  const post = (x: number): Sweeper => crane('T', x, { long: 10, foot: 45, ahead: -4, thick: 1, flat: true }, []);
  expect([-18, 18, 24].map((x) => told(meet(west, post(x)))[0])).toEqual([['AT', 'turn', ['A1'], [], ['A1']], ['AT', 'path', [], []], ['AT', 'high', [], []]]);
  // 꼭대기 높이를 넣으면 기둥은 거기까지다(133차): 높이 45의 붐 30 m가 25 m 떨어진 낮은 타워(붐 15 m, 높이 30)의 가운데 위를 지난다
  const mast = (x: number, boom: BoomSize, top?: number): Sweeper => ({ name: `T${x}`, at: [x, 0], idle: boom.long + halfOf(boom), works: [], arena: arenaFrom(0, 1, [boom], [], top) });
  const over = (x: number, top?: number, more: Partial<BoomSize> = {}): unknown => meet(mast(0, tower(45), 60), mast(x, { ...tower(30), long: 15, ...more }, top))[0]!.state;
  expect([over(25), over(25, 40), over(25, 44), over(25, 20)]).toEqual(['touch', 'high', 'touch', 'high']);
  // 34 m 떨어지면 높은 붐은 낮은 타워의 가운데에 4 m 못 미친다. 거기서 줄의 높이는 30 + (꼭대기 − 30) × 11 ÷ 15: 꼭대기가 50이면 44.7이라 붐에 닿고, 44면 40.3이다. 뒤로 뻗은 팔의 줄도 같다
  expect([over(34, 50), over(34, 44), over(34, 50, { long: 3, ahead: -3 }), over(34, 50, { long: 3, ahead: -15 })]).toEqual(['touch', 'high', 'high', 'touch']);
  // 눕는 붐: 밑 점 2 m에서 30 m의 붐이 반경 20 m이면 끝이 24.4 m다. 꼭대기 12 m에서 거기까지의 줄은 10 m에서 18.2 m라, 그 위 16 m를 지나는 짧은 팔에 닿는다
  const lean = (top: number): number[] => tiePart(crawler, 0, top, 0, 1, [20, 20]).flatMap((p) => [p.r0, p.r1, p.low(10, 10), p.high(10, 10)]).map((v) => Number(v.toFixed(2)));
  expect([lean(12), lean(1)]).toEqual([[0, 20, Number((2 + (10 * Math.sqrt(500)) / 20).toFixed(2)), Number(((12 + 2 + Math.sqrt(500)) / 2).toFixed(2))], []]);
  // 길을 보지 않은 것이 들었으면 반경의 답 그대로다
  expect(told(meet({ ...crane('A', 0, tower(45), [{ pick: [0, -6], put: [5, 0] }]), arena: undefined }, low))).toEqual([['AB', 'touch', [], ['B1']]]);
});
describe('파일에서', () => {
  let o: Opened;
  let counted: Counted;
  /** 2.304 t 판 다섯(10 m마다)과 먼 것 하나, 무게를 모르는 것 하나. 표는 12 m까지 5 t, 20 m까지 3 t */
  const SET: LiftSet = {
    what: '판', stuffs: [{ what: '콘크리트', kg: 2400 }], hook: 200, gear: 100, use: 1, noYard: true, share: true,
    charts: [{ name: '붐', near: 2, rows: [{ r: 12, kg: 5000 }, { r: 20, kg: 3000 }] }], cranes: [{ name: 'A', x: 0, y: -90, z: 0, charts: ['붐'] }],
    bodies: [{ name: 'A', long: 6, wide: 5, tail: 3 }], zones: [{ name: '앞', z: 0, ring: [[0, -12], [90, -12], [90, -2], [0, -2]] }],
  };
  const solve = async (more: LiftSet = {}): Promise<LiftBoard> => {
    counted.liftSet = { ...SET, ...more };
    const made = liftsMade(await counted.lifts(() => false), o.index);
    if ('why' in made) throw new Error(made.why);
    return made.board;
  };
  beforeAll(async () => {
    const slab = (name: string, x: number, y = 0, stuff = '콘크리트') => ({ cls: 'SLAB', name, ring: box2(2000, 2400), h: 200, stuff, at: [x * 1000, y * 1000, 0] as [number, number, number] });
    o = await opened(liftIfc([...[5, 15, 25, 65, 75].map((x) => slab(`판 ${x}`, x)), slab('먼 판', 40, 60), slab('판 모름', 30, 0, '없는 재료')]));
    const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    counted = new Counted(host);
  });
  afterAll(() => o.c.dispose());

  it('두 대로 나누고, 표와 CSV와 그림과 이슈와 견줌이 같은 것을 말한다. 줄로 더하면 그 이름으로 남는다', async () => {
    const board = await solve();
    const crew = board.found.crew!;
    // 5 ~ 25와 65 ~ 75는 20 m로 함께 들 수 없다. 먼 판은 윗변 y = 60이라 땅의 끝에서 20 m를 넘는다
    expect([crew.mates.map((m) => m.own.map((x) => x.piece.name)), crew.missed.map((m) => [m.piece.name, m.why]), crew.least, crew.total, crew.blind, crew.looked]).toEqual([[['판 5', '판 15', '판 25'], ['판 65', '판 75']], [['먼 판', 'reach']], 2, 6, 1, false]);
    expect(crewTell(crew)).toEqual(['크레인 2대로 나누면 들 것 6개 가운데 5개를 듭니다. 나머지를 들 자리는 찾지 못했습니다.', '이 크레인들로는 2대보다 적게 되지 않습니다.', expect.stringMatching(/^어느 둘도 한 자리에서 함께 들 수 없는 것: P\d, P\d$/)]);
    const tables = board.tables();
    expect([tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), tables.map((t) => t.mark).slice(0, 5)]).toEqual([true, ['크레인마다', '크레인 나누기', '나눈 크레인끼리', '들 크레인이 없는 것', '부재마다 들 크레인']]);
    expect([tables[1]!.count, tables[1]!.rows.map((r) => [r[0], r[1], r[2], r[5], r[7], r[9]]), tables[2]!.rows[0]!.slice(0, 2), tables[2]!.rows[0]![4]]).toEqual(['크레인 2대 · 적어도 2대', [['1. A-1', 'A', '앞', '0', '3', '2.604'], ['2. A-2', 'A', '앞', '0', '2', '2.604']], ['A-1', 'A-2'], expect.stringMatching(/^(서로 닿을 수 있음|멀어서 닿지 않음)$/)]);
    const csv = board.csv();
    const k = csv[0]!.indexOf('나누기: 크레인');
    expect([csv.every((r) => r.length === csv[0]!.length), csv.find((r) => r[3] === '판 65')![k], csv.find((r) => r[3] === '먼 판')!.at(-1), csv.find((r) => r[3] === '판 모름')!.at(-1)]).toEqual([true, 'A-2', expect.stringMatching(/^놓을 수 있는 데에 반경이 맞는 자리가 없음 · 모자란 반경 [\d.]+ m$/), '무게를 모름']);
    const texts = toEnd(board.lay(LOSS_PEN, { w: 200, h: 160 }))!.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect([texts.filter((t) => t === '1').length, texts.filter((t) => t === '2').length, texts.includes('×'), texts.includes('1. A-1'), texts.includes('1  A-1 · 맡은 것 3')]).toEqual([expect.any(Number), expect.any(Number), true, true, true]);
    expect(texts.filter((t) => t === '1').length >= 3 && texts.filter((t) => t === '2').length >= 2).toBe(true);
    // 넣은 A에서는 모두 표 밖이다: 나누면 드는 것과 나누어도 안 되는 것을 이슈에 함께 적는다
    const issues = liftIssues(board, new Map(), [0, 0, 0]);
    expect([issues.find((i) => i.title.endsWith('판 5'))!.description, issues.find((i) => i.title.endsWith('먼 판'))!.description]).toEqual([expect.stringContaining('나누면 드는 크레인: A-1'), expect.stringContaining('나누어도 들 크레인이 없음: ')]);
    expect(board.totals().at(-1)).toEqual({ key: 'crew', name: '크레인 나누기', text: '크레인 2대 · 적어도 2대 · 5 / 6 · A-1 3 · A-2 2' });
    // 차지하는 크기의 네 변과 맡은 것 둘
    expect(board.teamWires(crew.mates[1]!)!.positions.length).toBe((8 + 2 * 2) * 3);
    // 줄로 더한 뒤: 종류가 늘지 않고, 그 자리의 이름이 그대로다. 저마다 나눈 것을 든다
    const rows = crew.mates.map((m) => ({ name: m.name, x: m.post.at[0] + board.shift[0], y: m.post.at[1] + board.shift[1], z: 0, charts: ['붐'] }));
    const more = await solve({ cranes: [...SET.cranes!, ...rows], bodies: [...SET.bodies!, ...crew.mates.map((m) => ({ ...m.body!, name: m.name }))], stand: 'together' });
    expect([more.found.crew!.mates.map((m) => m.name), more.counts.ok, more.found.seats.map((s) => s?.why), more.found.pairs!.length]).toEqual([['A-1', 'A-2'], 5, ['out', undefined, undefined], 3]);
    expect(more.tables()[0]!.rows.map((r) => r.at(-2))).toEqual(['', '3', '2'].map((v) => v || '0'));
  });
  it('맡길 것을 넣으면 그 크레인으로만 답하고, 함께 서 있다고 하면 겹친 것을, 정하지 않으면 보지 않았다고 말한다', async () => {
    const near = [{ name: 'A', x: 10, y: -7, z: 0, charts: ['붐'] }, { name: 'B', x: 15, y: -7, z: 0, charts: ['붐'] }, { name: 'C', x: 70, y: -7, z: 0, charts: ['붐'] }];
    const bodies = ['A', 'B', 'C'].map((name) => ({ name, long: 6, wide: 5, tail: 3 }));
    const plain = { share: undefined as never, cranes: near, bodies };
    const free = await solve(plain);
    const who = (b: LiftBoard, name: string): unknown[] => ((r) => [r.best?.crane, r.state])(b.found.results.find((r) => r.piece.name === name)!);
    // 판 5의 가운데는 (6, 1.2)
    expect([who(free, '판 5'), who(free, '판 15'), free.found.seats.map((s) => s?.why), free.found.pairs, free.notes().filter((t) => t.includes('넣은 크레인끼리')).length]).toEqual([['A', 'ok'], ['B', 'ok'], [undefined, undefined, undefined], undefined, 1]);
    const held = await solve({ ...plain, hands: [{ crane: 'C', what: '판 15' }, { crane: 'B', what: '판' }, { crane: '없는 크레인', what: '*' }, { crane: 'A', what: '없는 것' }], stand: 'together' });
    expect([who(held, '판 5'), who(held, '판 15'), who(held, '판 65'), held.found.lostHands, held.found.idleHands]).toEqual([['B', 'ok'], ['C', 'out'], ['B', 'out'], ['없는 크레인'], ['없는 크레인 | *', 'A | 없는 것']]);
    expect([held.found.seats.map((s) => [s?.why, s?.crane]), held.found.pairs!.map((p) => [p.one, p.two, p.over > 0])]).toEqual([[[undefined, undefined], ['crane', 'A'], [undefined, undefined]], [['A', 'B', true], ['A', 'C', expect.any(Boolean)], ['B', 'C', expect.any(Boolean)]]]);
    expect(held.tables()[0]!.rows[1]!.at(-1)).toBe('다른 크레인과 겹침: A');
    const turns = await solve({ ...plain, stand: 'turns' });
    expect([turns.found.seats.map((s) => s?.why), turns.found.pairs, turns.notes().some((t) => t.startsWith('크레인을 차례로 쓰는 것으로 보아'))]).toEqual([[undefined, undefined, undefined], undefined, true]);
  });
});
it('맡길 것의 줄을 읽고, 꼴이 아닌 값은 버린다', () => {
  expect([handRows('A | 기둥, 보\n\nB | *'), handRows('A'), handRows('A | 보\nA | 보')]).toEqual([[{ crane: 'A', what: '기둥, 보' }, { crane: 'B', what: '*' }], { line: 1, why: 'cells' }, { line: 2, why: 'twice' }]);
  expect(liftSetOf({ share: true, stand: 'turns', hands: [{ crane: 'A', what: '보' }, { crane: '', what: '보' }, 3] })).toEqual({ share: true, stand: 'turns', hands: [{ crane: 'A', what: '보' }] });
  expect(liftSetOf({ share: 1, stand: '둘', hands: '보' })).toEqual({});
});
