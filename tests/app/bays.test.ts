/** 주차 칸마다 댈 수 있는지(136차 — baypath.ts · bayfind.ts · bayjobs.ts · baysheet.ts): 답은 표에서 손으로 셈하거나, 앱이 준 길을 5 mm씩 따로 따라가 낸다. 창은 baydesk.test.ts */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bayBoxes, type BaySet, baySetOf, baysLack, bayRows, bayText } from '../../src/app/baybook';
import { bayIssues, baysMade } from '../../src/app/baydlg';
import { type BayFound, type BayPlace, type BayRule, findBays } from '../../src/app/bayfind';
import { stateOf } from '../../src/app/bayjobs';
import { backward, type Move, Trip } from '../../src/app/baypath';
import type { BayBoard } from '../../src/app/baysheet';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import type { DriveSet } from '../../src/app/drivebook';
import { bentFloor, Deck, type DriveThing } from '../../src/app/drivegauge';
import { toEnd } from '../../src/app/plancut';
import { prismOf } from '../../src/app/pourgauge';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, type Thing, walkIfc } from './walkhouse';

const RAD = Math.PI / 180;
/** 길이 4.8, 폭 1.9(거울까지 2.1), 높이 1.7, 축간 2.8, 앞 0.9. 35°면 뒷바퀴 축의 가운데가 4.0 m로 돈다 */
const CAR = { long: 4.8, wide: 1.9, mirror: 2.1, high: 1.7, base: 2.8, front: 0.9, most: 35 * RAD };
const RULE: BayRule = { side: 0.2, over: 0.1, door: 0.5, wind: 0, moves: 2 };

/** 앱의 식을 쓰지 않고 따라간 자리들: 꺾은 각의 표만 읽어 미분식을 5 mm씩 푼다 */
function follow(moves: readonly Move[], base: number): { x: number; y: number; t: number; leg: number }[] {
  const out: { x: number; y: number; t: number; leg: number }[] = [];
  moves.forEach(({ way, from, bits }, leg) => {
    let [x, y, t] = [from.x, from.y, from.turn];
    out.push({ x, y, t, leg });
    for (const b of bits) {
      const n = Math.max(1, Math.ceil(b.long / 5e-3));
      for (let i = 0; i < n; i++) {
        const w = (way * (b.long / n) * Math.tan(b.a + ((b.b - b.a) * (i + 0.5)) / n)) / base;
        [x, y, t] = [x + (way * b.long * Math.cos(t + w / 2)) / n, y + (way * b.long * Math.sin(t + w / 2)) / n, t + w];
        out.push({ x, y, t, leg });
      }
    }
  });
  return out;
}
/** 차의 네모에서 세운 네모까지(겹치면 0): 한쪽의 둘레에 뿌린 점에서 다른 쪽까지 */
function apart(p: { x: number; y: number; t: number }, [x0, y0, x1, y1]: readonly number[]): number {
  const [c, s] = [Math.cos(p.t), Math.sin(p.t)];
  const edge = (a: number, b: number, d: number, e: number): [number, number][] => Array.from({ length: 21 }, (_, i) => [[a + ((d - a) * i) / 20, b], [a + ((d - a) * i) / 20, e], [a, b + ((e - b) * i) / 20], [d, b + ((e - b) * i) / 20]] as [number, number][]).flat();
  const to = (px: number, py: number, a: number, b: number, d: number, e: number): number => Math.hypot(Math.max(a - px, px - d, 0), Math.max(b - py, py - e, 0));
  const car = edge(-1.1, -1.05, 3.7, 1.05).map(([u, v]) => to(p.x + u * c - v * s, p.y + u * s + v * c, x0!, y0!, x1!, y1!));
  const post = edge(x0!, y0!, x1!, y1!).map(([u, v]) => to((u - p.x) * c + (v - p.y) * s, (v - p.y) * c - (u - p.x) * s, -1.1, -1.05, 3.7, 1.05));
  return Math.min(...car, ...post);
}

describe('움직임', () => {
  it('원호는 뒷바퀴 축의 가운데가 축간 ÷ tan(각)으로 돌고, 가며 꺾는 사이도 잘게 풀어 낸 자리에 있다. 거꾸로 가면 처음으로 돌아온다', () => {
    const r = 2.8 / Math.tan(35 * RAD);
    const quarter = new Trip({ way: -1, from: { x: 0, y: 0, turn: 0, steer: 0 }, bits: [{ long: (r * Math.PI) / 2, a: 35 * RAD, b: 35 * RAD }] }, 2.8).pose(99);
    // 왼쪽으로 꺾고 뒤로 가면 차는 오른쪽으로 돌고, 뒤는 왼쪽 뒤로 간다
    expect([quarter.rear[0], quarter.rear[1], quarter.turn].map((v) => Number(v.toFixed(6)))).toEqual([-r, r, -Math.PI / 2].map((v) => Number(v.toFixed(6))));
    const m: Move = { way: 1, from: { x: 3, y: -2, turn: 1, steer: 0 }, bits: [{ long: 1, a: 0, b: 0 }, { long: 2, a: 0, b: 0.6 }, { long: 1.5, a: 0.6, b: 0.6 }, { long: 3, a: 0.6, b: -0.5 }] };
    const trip = new Trip(m, 2.8);
    const end = follow([m], 2.8).at(-1)!;
    const at = trip.pose(trip.long);
    expect([at.rear[0] - end.x, at.rear[1] - end.y, at.turn - end.t].every((v) => Math.abs(v) < 1e-4)).toBe(true);
    const back = new Trip(backward(m, 2.8), 2.8);
    const home = back.pose(back.long);
    expect([home.rear[0], home.rear[1], home.turn].map((v) => Number(v.toFixed(7)))).toEqual([3, -2, 1]);
    // 둘레를 재는 사이마다, 두 끝과 가운데를 이은 줄에서 말한 것보다 멀리 벗어나지 않는다
    const off = [[1, 1.25], [2, 2.25], [5, 5.25], [6.5, 6.75]].map(([a, b]) => {
      const [p, q, w] = [a!, b!, (a! + b!) / 2].map((s) => trip.pose(s));
      const tip = (o: typeof at): [number, number] => [o.rear[0] + 3.7 * Math.cos(o.turn) - 1.05 * Math.sin(o.turn), o.rear[1] + 3.7 * Math.sin(o.turn) + 1.05 * Math.cos(o.turn)];
      const [u, v, mid] = [tip(p!), tip(q!), tip(w!)];
      return [Math.hypot(mid[0] - (u[0] + v[0]) / 2, mid[1] - (u[1] + v[1]) / 2), trip.bulge(a!, b!, Math.hypot(3.7, 1.05))] as const;
    });
    expect(off.filter(([has, said]) => has > said + 1e-9)).toEqual([]);
  });
});

const solid = (id: number, [x0, y0, x1, y1]: readonly [number, number, number, number], lo = 0, hi = 3, ground = false): DriveThing => ({ id, P: Float64Array.from(prismOf([[x0, y0, x1, y0, x1, y1, x0, y1]], lo, hi).P), ground, box: [x0, y0, lo, x1, y1, hi] });
/** 차로(y = 0 ~ aisle)의 밑에 칸 셋, 위는 벽. 칸은 폭 2.5에 길이 5 */
function garage(aisle: number, more: { rule?: Partial<BayRule>; car?: object; things?: DriveThing[]; wide?: number } = {}): BayFound[] {
  const w = more.wide ?? 2.5;
  const floor = solid(1, [-30, -12, 40, aisle + 12], -0.3, 0, true);
  const bays = [0, 1, 2].map((i): BayPlace => ({ mid: [(i + 0.5) * w, -2.5], out: [0, 1], wide: w, long: 5, z: 0, mouths: [1] }));
  const tops: number[] = [];
  for (let k = 0; k < floor.P.length; k += 9) if ([2, 5, 8].every((i) => floor.P[k + i] === 0)) tops.push(...floor.P.slice(k, k + 9));
  const out: BayFound[] = [];
  toEnd(findBays({ car: { ...CAR, ...more.car }, rule: { ...RULE, ...more.rule }, things: [floor, solid(2, [-30, aisle, 40, aisle + 0.2]), solid(3, [-30, -5.4, 40, -5.2]), ...(more.things ?? [])], tops: Float64Array.from(tops), bays, ask: [false, true, false] }, (i, f) => (out[i] = f)));
  return out;
}
/** 가운데 칸의 길을 따로 따라가 본 것: 곁의 차 둘과 더한 것까지의 가장 가까운 거리 */
const gapOf = (f: BayFound, posts: readonly (readonly number[])[], w = 2.5): number => follow(f.moves!, 2.8).reduce((m, p, i, l) => (i % 6 && i < l.length - 1 ? m : Math.min(m, ...[[w / 2 - 1.05, -4.8, w / 2 + 1.05, 0], [2.5 * w - 1.05, -4.8, 2.5 * w + 1.05, 0], ...posts].map((b) => apart(p, b)))), Infinity);

describe('길을 찾기', () => {
  it('넓은 차로에서는 한 번에 대고, 그 길을 따로 따라가도 곁의 차에 닿지 않는다. 선 자리의 문은 곁의 차의 거울까지다', () => {
    const f = garage(7)[1]!;
    expect([f.state, f.count, f.moves!.length, f.moves!.map((m) => m.way), f.doors!.map((v) => Number(v.toFixed(3)))]).toEqual(['ok', 1, 2, [1, -1], [0.5, 0.5]]);
    const path = follow(f.moves!, 2.8);
    const [first, last] = [path[0]!, path.at(-1)!];
    // 차로에 나란히 시작해 칸에 곧게, 몸이 칸 안에
    expect([Math.abs(Math.sin(first.t)) < 1e-9, Math.abs(Math.cos(last.t)) < 1e-6, Math.abs(last.x - 3.75) < 0.301, last.y + 3.7 < 1e-3, last.y - 1.1 > -5.001]).toEqual([true, true, true, true, true]);
    const gap = gapOf(f, [[-30, 7, 40, 7.2]]);
    expect([gap > 0.198, Math.abs(f.near!.gap - gap) < 3e-3]).toEqual([true, true]);
  });
  it('차로가 좁아지면 틈이 모자라고, 세 번까지면 틈을 두고 대고, 더 좁으면 찾지 못한다. 못 찾은 것에는 길이 없다', () => {
    const [tight, three, none] = [garage(5)[1]!, garage(5, { rule: { moves: 3 } })[1]!, garage(2.5)[1]!];
    expect([tight.state, three.state, three.count, three.moves!.map((m) => m.way), none]).toEqual(['tight', 'ok', 3, [1, -1, 1, -1], { state: 'none', why: [], mouth: 1 }]);
    const wall = [-30, 5, 40, 5.2];
    const [a, b] = [gapOf(tight, [wall]), gapOf(three, [wall])];
    expect([a > 0 && a < 0.2, Math.abs(tight.near!.gap - a) < 3e-3, b > 0.198]).toEqual([true, true, true]);
  });
  it('가며 핸들을 돌리면 꺾은 각이 그 거리에 고르게 바뀌고, 방향을 바꾸는 데에서도 서서 돌리지 않는다', () => {
    const f = garage(6.5, { rule: { wind: 2, moves: 2 } })[1]!;
    const bits = f.moves!.flatMap((m) => m.bits);
    expect(bits.filter((b) => Math.abs(b.a - b.b) > 1e-9 && Math.abs(b.a - b.b) * 2 > b.long * 35 * RAD + 1e-9)).toEqual([]);
    expect(bits.slice(1).filter((b, i) => Math.abs(b.a - bits[i]!.b) > 1e-9)).toEqual([]);
    expect([f.state, gapOf(f, []) > 0.198]).toEqual(['ok', true]);
  });
  it('칸 앞 모서리의 기둥: 문을 열 수 있게 반대쪽으로 비켜 서고, 양쪽이 다 막히면 문을 열 수 없다고 한다', () => {
    // 줄에서 0.05 물러난 기둥: 가운데 서면 왼쪽 0.35, 오른쪽(곁의 차의 거울까지) 0.5. 0.54가 들려면 0.04 비켜 선다
    const one = garage(7, { things: [solid(9, [2, -2.9, 2.45, -2.3])], rule: { door: 0.54 } })[1]!;
    expect([one.state, one.doors!.map((v) => Number(v.toFixed(2))).sort(), one.moves!.length]).toEqual(['ok', [0.31, 0.54], 2]);
    const both = [solid(9, [2.3, -2.9, 2.69, -2.3]), solid(10, [4.81, -2.9, 5.2, -2.3])];
    const two = garage(7, { things: both, rule: { side: 0 } })[1]!;
    expect([two.state, two.doors!.every((v) => v < 0.13), garage(7, { things: both, rule: { side: 0, door: 0 } })[1]!.state]).toEqual(['door', true, 'ok']);
  });
  it('칸이 차보다 작으면 그렇다고 하고, 바퀴막이는 바닥의 높이를 넣어야 차의 밑으로 지나가되 바퀴는 넘지 않는다. 낮은 관은 지붕에 걸린다', () => {
    expect([garage(7, { wide: 1.85 })[1]!.state, garage(7, { car: { long: 5.1, base: 3.1 } })[1]!.state]).toEqual(['small', 'small']);
    // 칸의 뒤에서 0.9 ~ 1.02, 뒷바퀴 축은 앞줄에서 3.7
    const stop = solid(9, [2.9, -4.1, 4.6, -3.98], 0, 0.1);
    const [bare, over] = [garage(7, { things: [stop] })[1]!, garage(7, { things: [stop], car: { belly: 0.15 } })[1]!];
    expect([bare.state, over.state, over.straddles]).toEqual(['none', 'ok', true]);
    expect(follow(over.moves!, 2.8).every((p) => p.y > -3.98)).toBe(true);
    const pipe = [solid(9, [2.5, -4.9, 5, -4.5], 1.75, 2)];
    const roof = garage(7, { things: pipe })[1]!;
    expect([roof.state, roof.low!.gap.toFixed(3), garage(7, { things: pipe, car: { high: 1.8 } })[1]!.state]).toEqual(['tight', '0.050', 'none']);
  });
  it('막다른 차로의 끝 칸은 트인 쪽에서 들어온다. 앞으로 대면 차가 반대로 서고, 바닥이 없는 칸은 모른다고 한다', () => {
    // 벽이 x = 10에 있다: 칸을 바라보면 왼쪽이 막혔으므로 오른쪽에서 벽을 보고 들어온다. 곧게 가서 한 번에 꺾으려면 뒷바퀴 축이 7.75(칸의 가운데 3.75 + 4.0)까지 가야 하는데 앞 끝이 11.45라 벽에 닿는다: 한 번 비켜 선다
    const wall = [10, -5, 10.2, 7] as const;
    const dead = garage(7, { things: [solid(9, [...wall])] })[1]!;
    expect([dead.state, dead.from, dead.count, Math.cos(follow(dead.moves!, 2.8)[0]!.t) > 0.999]).toEqual(['ok', 'right', 2, true]);
    expect(follow(dead.moves!, 2.8).every((p) => apart(p, wall) > 0)).toBe(true);
    // 벽이 x = 6이면 벽 쪽에서 나오며 대는 길뿐이다. 차가 거기 있을 수 없으므로 댄다고 하지 않는다
    const stuck = garage(7, { rule: { moves: 1 }, things: [solid(9, [6, -5, 6.2, 7])] })[1]!;
    expect([stuck.state, stuck.why, stuck.moves]).toEqual(['unknown', ['trap'], undefined]);
    const nose = garage(7.5, { rule: { nose: true } })[1]!;
    expect([nose.state, Math.sin(follow(nose.moves!, 2.8).at(-1)!.t) < -0.999, nose.moves!.at(-1)!.way]).toEqual(['ok', true, 1]);
  });
});

it('고르게 기운 바닥에서 도는 것은 기울기가 바뀌는 것이 아니고, 차의 밑에서 1%p 넘게 꺾이면 바뀌는 것이다. 뺄 값을 비운 문을 지나야 하는 칸은 모른다고 한다', () => {
  /** x가 at보다 크면 기울기가 더 커지는 바닥 */
  const deck = (lean: number, more: number, at = 0): Deck => {
    const z = (x: number): number => lean * x + (x > at ? more * (x - at) : 0);
    return new Deck(Float64Array.from([[-40, at], [at, 40]].flatMap(([a, b]) => [[a, -40], [b, -40], [b, 40], [a, -40], [b, 40], [a, 40]].flatMap(([x, y]) => [x!, y!, z(x!)]))));
  };
  const bent = (d: Deck, turn: boolean): boolean => {
    const trip = new Trip({ way: 1, from: { x: -6, y: 0, turn: 0, steer: 0 }, bits: [turn ? { long: 6, a: 0.6, b: 0.6 } : { long: 12, a: 0, b: 0 }] }, 2.8);
    return bentFloor(trip, d, { seat: (s) => ((p) => ({ front: d.on(...p.front, 0, 9, 9), rear: d.on(...p.rear, 0, 9, 9) }))(trip.pose(s)) }, { base: 2.8, front: 0.9, long: 4.8 });
  };
  expect([bent(deck(0.03, 0), true), bent(deck(0.03, 0), false), bent(deck(0.03, 0.008), false), bent(deck(0, 0.02), false), bent(deck(0.05, -0.02), false)]).toEqual([false, false, false, true, true]);
  const gate = { ...solid(9, [2.6, 0, 4.9, 0.2], 0, 2.2), gate: true as const };
  expect([garage(7, { things: [gate] })[1]!].map((f) => [f.state, f.why])).toEqual([['unknown', ['gate']]]);
});

const slab = (x: number, y: number, w: number, d: number): Thing => ({ cls: 'SLAB', pt: 'FLOOR', name: '바닥', ring: box(x, y, w, d), z: -300, h: 300 });
const post = (name: string, x: number, y: number, w: number, d: number, cls = 'COLUMN'): Thing => ({ cls, name, ring: box(x, y, w, d), z: 0, h: 2800 });
const SET: DriveSet = { long: 4.8, wide: 1.9, mirror: 2.1, high: 1.7, base: 2.8, front: 0.9, steer: 35, side: 0.2, over: 0.1 };
/** 60°로 기운 칸 셋: 앞의 낮은 귀가 줄에 닿는다 */
const leaned = [0, 1, 2].map((i) => {
  const [c, s] = [Math.cos(60 * RAD), Math.sin(60 * RAD)];
  const x = 20_000 + (i * 2500) / s;
  return { no: `기운${i + 1}`, parking: true, ring: [[x, 6500 + 2500 * c], [x + 2500 * s, 6500], [x + 2500 * s + 5000 * c, 6500 + 5000 * s], [x + 5000 * c, 6500 + 2500 * c + 5000 * s]] as [number, number][] };
});
let o: Opened;
let counted: Counted;
const hostOf = (x: Opened): CutHost => ({ index: x.index, tree: x.tree, builder: x.b, vis: new Visibility(x.tree), client: x.c });
beforeAll(async () => {
  o = await opened(walkIfc([
    {
      name: 'B1', z: 0, things: [slab(-20_000, -12_000, 70_000, 30_000), post('기둥 A', 2300, -900, 400, 400), post('뒷벽', -20_000, -5400, 70_000, 200, 'WALL'), post('맞은벽', -20_000, 6500, 34_000, 200, 'WALL')],
      rooms: [{ no: 'P-1', parking: true, ring: box(0, -5000, 2500, 5000) }, { no: 'P-2', parking: true, ring: box(2500, -5000, 2500, 5000) }, { no: 'P-3', name: '주차', ring: box(5000, -5000, 1800, 5000) }, { no: '차로', parking: true, ring: box(-5000, 0, 25_000, 6500) }, { no: '창고', ring: box(9000, -5000, 2500, 5000) }, { no: '세모', parking: true, ring: [[12_000, -5000], [15_000, -5000], [12_000, 0]] }, ...leaned],
    },
    { name: 'B2', z: -4000, things: [slab(-20_000, -12_000, 70_000, 30_000), { cls: 'WALL', ghost: true, name: '형상 없는 벽' }], rooms: [{ no: 'Q-1', parking: true, ring: box(0, -5000, 2500, 5000) }] },
  ], { turn: 90, at: [200_000_000, 450_000_000, 0] }));
  counted = new Counted(hostOf(o));
});
afterAll(() => o.c.dispose());
const no = (): boolean => false;
const boardOf = async (set: BaySet, car: DriveSet = SET): Promise<BayBoard> => {
  [counted.baySet, counted.driveSet] = [set, car];
  const made = baysMade(await counted.bays(no), o.index);
  if ('why' in made) throw new Error(made.why);
  return made.board;
};

describe('파일에서', () => {
  it('PARKING인 방과 이름으로 고른 방이 칸이고, 차로만 한 방은 빼고 그 수를 말한다. 네모가 아닌 칸과 형상이 없는 벽이 있는 층의 칸은 모른다고 한다', async () => {
    const b = await boardOf({ door: 0.4, wind: 0, words: '주차' });
    expect([b.bays.map((x) => [x.name, stateOf(x), x.why]), b.found.large]).toEqual([[
      ['P-1', 'ok', []], ['P-2', 'ok', []], ['P-3 주차', 'small', []], ['세모', 'unknown', ['shape']], ['기운1', 'ok', []], ['기운2', 'ok', []], ['기운3', 'ok', []], ['Q-1', 'unknown', ['blind']],
    ], 1]);
    // 기둥의 면은 줄에서 0.2 안쪽(2.3 ~ 2.7): P-1에 서면 왼쪽 문은 1.5보다 넉넉하고, 가장 가까운 것은 기둥이다
    const one = b.bays[0]!;
    expect([b.near(one).startsWith('기둥 A '), one.found!.near!.gap >= 0.199, b.steps(one).length, b.state(one)]).toEqual([true, true, one.found!.count, `${one.found!.count}번에 댐`]);
    // 기운 칸의 차로는 줄의 방향이다: 90° 돌린 건물에서 처음 선 차는 y를 따라 선다
    const lean = b.bays[5]!.found!.moves![0]!;
    expect([Math.abs(Math.cos(lean.from.turn)) < 1e-6, b.bays[5]!.place!.lane!.map((v) => Math.abs(Number(v.toFixed(6))))]).toEqual([true, [0, 1]]);
    // 표와 CSV와 이슈와 견줌
    const [sum, each] = b.tables();
    expect([sum!.rows.at(-1)!.slice(0, 2), each!.rows.length, b.csv().every((r, _, l) => r.length === l[0]!.length), bayIssues(b, new Map([[b.bays[2]!.id!, 'G']])).map((x) => [x.title, x.guid])]).toEqual([['모두', '8'], 8, true, [['주차 칸 · P-3 주차 · 칸이 차보다 작음', 'G'], ['주차 칸 · 세모 · 모름', ''], ['주차 칸 · Q-1 · 모름', '']]]);
    const csv = b.csv().find((r) => r[1] === 'P-1')!;
    // 칸의 가운데 (1.25, −2.5)를 90° 돌려 측량 좌표로
    expect([csv[3], csv[10], csv[11], csv[12], csv[13]]).toEqual(['댈 수 있음', 2.5, 5, 200_002.5, 450_001.25]);
    expect(b.wires(one)!.positions.length).toBeGreaterThan(100);
    const past = { counted, host: hostOf(o), pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision;
    expect(await compareTable('bays', hostOf(o), counted, past, o.index.lengthUnit, no)).toBeTruthy();
  });
  it('값을 비우면 셈하지 않고 무엇이 비었는지 말한다. 손으로 놓은 줄은 그 자리에 칸을 놓고, 없는 층은 모른다고 한다', async () => {
    const { steer: _, ...bare } = SET;
    [counted.baySet, counted.driveSet] = [{ wind: 0 }, bare];
    expect(baysMade(await counted.bays(no), o.index)).toEqual({ why: '넣지 않은 값이 있어 셈하지 않았습니다: 앞바퀴가 꺾이는 각이나 가장 작은 회전 반지름 · 문을 열 폭' });
    // 표의 x = −15 ~ −12.5에 한 칸: 차로(y > 0)가 줄의 오른쪽이 되게 −x로 간다. 90° 돌린 건물에서는 −y 쪽이다
    const b = await boardOf({ door: 0, wind: 0, rows: [{ name: '줄', floor: 'B1', x: 200_000, y: 449_987.5, way: 270, wide: 2.5, long: 5, count: 1 }, { name: '옥상', floor: 'RF', x: 0, y: 0, way: 0, wide: 2.5, long: 5, count: 1 }] }, { ...SET, skip: 'P-, 기운, 세모, Q-' });
    expect(b.bays.map((x) => [x.name, stateOf(x), x.why])).toEqual([['줄', 'ok', []], ['옥상', 'unknown', ['storey']]]);
    expect(b.found.stood.length).toBe(1);
  });
});

it('줄을 읽고 적고, 비스듬한 칸의 네모를 놓고, 어긋난 값을 말하고, 꼴이 아닌 것은 버린다', () => {
  const text = 'A | B1 | 1 | 2 | 0 | 2.5 | 5 | 3\nB | -3.3 | 0 | 0 | 90 | 2.5 | 5 | 2 | 3 | 60\nC | B1 | 0 | 0 | 0 | 2.5 | 5 | 1 |  | 120';
  const rows = bayRows(text, 1) as NonNullable<BaySet['rows']>;
  expect(rows).toEqual([{ name: 'A', floor: 'B1', x: 1, y: 2, way: 0, wide: 2.5, long: 5, count: 3 }, { name: 'B', floor: '-3.3', z: -3.3, x: 0, y: 0, way: 90, wide: 2.5, long: 5, count: 2, step: 3, lean: 60 }, { name: 'C', floor: 'B1', x: 0, y: 0, way: 0, wide: 2.5, long: 5, count: 1, lean: 120 }]);
  expect(bayRows(bayText(rows, 0.3048), 0.3048)).toEqual(rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === 'floor' && r.z ? '-10.8268' : typeof v === 'number' ? expect.closeTo(v, 3) : v]))));
  const round = (l: readonly number[]): number[] => l.map((v) => Number(v.toFixed(4)) + 0);
  expect(bayBoxes(rows[0]!).map((b) => [round(b.mid), round(b.into)])).toEqual([[[2.25, 4.5], [0, 1]], [[4.75, 4.5], [0, 1]], [[7.25, 4.5], [0, 1]]]);
  // 어느 쪽으로 기울어도 앞의 낮은 귀가 줄에 닿는다
  const low = ([60, 120] as const).map((lean) => bayBoxes({ ...rows[2]!, lean }).flatMap(({ mid, into }) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => mid[1] + (into[1] * a! * 5) / 2 + (into[0] * b! * 2.5) / 2)).reduce((m, v) => Math.min(m, v), Infinity));
  expect(round(low)).toEqual([0, 0]);
  expect(['A | B1 | 0 | 0 | 0 | 2.5 | 5', 'A | | 0 | 0 | 0 | 2.5 | 5 | 3', 'A | B1 | x | 0 | 0 | 2.5 | 5 | 3', 'A | B1 | 0 | 0 | 0 | 0 | 5 | 3', 'A | B1 | 0 | 0 | 0 | 2.5 | 5 | 2.5', 'A | B1 | 0 | 0 | 0 | 2.5 | 5 | 3 | | 10', 'A | B1 | 0 | 0 | 0 | 2.5 | 5 | 3\nA | B1 | 0 | 0 | 0 | 2.5 | 5 | 3'].map((s) => bayRows(s, 1))).toEqual([['cells', 1], ['name', 1], ['number', 1], ['size', 1], ['count', 1], ['lean', 1], ['twice', 2]].map(([why, line]) => ({ line, why })));
  expect([baysLack({}, SET), baysLack({ door: 0, wind: 0 }, {})[0]]).toEqual([['door', 'wind'], 'long']);
  const set: BaySet = { door: 0.5, wind: 1, moves: 3, nose: true, empty: true, words: 'P', rows };
  expect([baySetOf(JSON.parse(JSON.stringify({ ...set, door: 9, moves: 4, rows: [...rows, { name: '나' }, 3] }))), formOf({ name: 'x', plans: [], sides: false, cuts: false, tables: ['bays'], ticks: [], sheet: null, bay: set })?.bay]).toEqual([(({ door: _d, moves: _m, ...x }) => x)(set), set]);
});
