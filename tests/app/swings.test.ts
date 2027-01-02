/**
 * 붐의 길과 놓을 자리(128차 — liftswing.ts · liftpath.ts · liftstage.ts · liftplace.ts · liftview.ts): 손으로 낸 거리와 답이 같은지. 무작위 견줌은 저장소에 넣지 않았다. 무게와 정격은 lifts.test.ts, 창은 liftdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { bodyRows, bodyText, boomRows, boomText, FEET, type LiftSet, liftSetOf, METRIC, orderRows, orderText, storeRows, storeText, zoneRows, zoneText } from '../../src/app/liftbook';
import { liftIssues, liftsMade, liftTell } from '../../src/app/liftdlg';
import { type LiftPost, tryPost } from '../../src/app/liftgauge';
import { rimOf } from '../../src/app/liftjobs';
import { leanOf, spotOf, swingOf, tipOf } from '../../src/app/liftpath';
import { Ground, type Place, placeIn, type PlaceLoad } from '../../src/app/liftplace';
import type { LiftBoard } from '../../src/app/liftsheet';
import { Bar, crowdOf, Fan, highestIn, nearestTo, type Stood } from '../../src/app/liftswing';
import { sideArt, type SideAsk } from '../../src/app/liftview';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { Visibility } from '../../src/app/visibility';
import { box2, liftIfc, type LiftItem } from './lifthouse';
import { opened, type Opened } from './modelcheck';

const no = (): boolean => false;
const DEG = Math.PI / 180;
const none = new Set<number>();
/** 네모난 상자 하나 */
const block = (id: number, [x0, y0, z0]: number[], [x1, y1, z1]: number[]): Stood => {
  const v = (i: number): number[] => [i & 1 ? x1! : x0!, i & 2 ? y1! : y0!, i & 4 ? z1! : z0!];
  const P = Float64Array.from([[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => v(i!))));
  return { id, tris: () => P, box: [x0!, y0!, z0!, x1!, y1!, z1!] };
};

describe('붐에서 선 것까지의 거리', () => {
  it('도는 각 안의 것은 걸음 없이, 밖의 것은 끝의 붐에서 잰다. 가는 기둥도 건너뛰지 않는다', () => {
    const jib = { of: new Bar(0, 20, 10, 10) };
    // 10 m에 선 한 변 2 cm의 기둥이 높이 8 m까지: 수평 붐(높이 10)이 그 위를 지나면 2 m
    const [c, s] = [Math.cos(37.3 * DEG), Math.sin(37.3 * DEG)];
    const mast = crowdOf([block(7, [10 * c, 10 * s, 0], [10 * c + 0.02, 10 * s + 0.02, 8])], [0, 0]);
    const over = nearestTo(mast, [{ from: 0, to: Math.PI / 2, ...jib }], none);
    // 30°에서 멈추면 기둥의 가까운 귀까지 옆으로 10 sin 7.3°
    const aside = nearestTo(mast, [{ from: -1, to: 30 * DEG, ...jib }], none);
    expect([over.d, over.id, aside.d].map((v) => Number(v!.toFixed(3)))).toEqual([2, 7, Number(Math.hypot(10 * Math.sin(7.3 * DEG) - 0.02 * Math.sin(30 * DEG), 2).toFixed(3))]);
    // 들 것 스스로는 빼고, 온 바퀴는 자르지 않는다
    expect([nearestTo(mast, [{ from: 0, to: 9, ...jib }], new Set([7])).d, Number(nearestTo(mast, [{ from: -4, to: 4, ...jib }], none).d.toFixed(3))]).toEqual([Infinity, 2]);
  });
  it('눕히고 세우는 동안은 부채꼴이고, 밑 점이 뒤에 있으면 건너편의 것까지 잰다', () => {
    const on = (a: number, r: number): Stood => block(1, [r * Math.cos(a), -5, r * Math.sin(a)], [r * Math.cos(a) + 50, 5, r * Math.sin(a) + 50]);
    const fan = new Fan(0, 0, 10, 30 * DEG, 60 * DEG);
    // 45°에서 12 m의 귀: 2 m. 20°의 귀까지는 누운 쪽의 붐에서
    expect([on(45 * DEG, 12), on(20 * DEG, 8)].map((b) => Number(nearestTo(crowdOf([b], [0, 0]), [{ from: 0, to: 0, of: fan }], none).d.toFixed(3)))).toEqual([2, 0]);
    const low = block(2, [6, -1, 0], [7, 1, 1]);
    expect(Number(nearestTo(crowdOf([low], [0, 0]), [{ from: 0, to: 0, of: fan }], none).d.toFixed(3))).toBe(Number((6 * Math.sin(30 * DEG) - 1 * Math.cos(30 * DEG)).toFixed(3)));
    // 도는 가운데보다 3 m 뒤의 밑 점(높이 1): 건너편 4 m의 벽까지 1 m. 그 벽은 도는 각(0)의 밖이다
    const behind = block(3, [-5, -1, 0], [-4, 1, 3]);
    const back = { from: 0, to: 0, of: new Fan(-3, 1, 20, 60 * DEG, 60 * DEG), back: true };
    expect(Number(nearestTo(crowdOf([behind], [0, 0]), [back], none).d.toFixed(3))).toBe(1);
  });
  it('지나는 띠에서 가장 높은 데: 띠에 걸친 만큼만 본다', () => {
    // 10 m를 도는 폭 1 m의 띠: 11 m에 꼭 닿는 벽은 들고 11.1 m의 것은 아니다. 기운 것은 띠에 든 데까지의 높이
    const wall = (x: number, z: number): Stood => block(x, [x, -2, 0], [x + 1, 2, z]);
    const top = (l: readonly Stood[], to = 0.3): number => highestIn(crowdOf(l, [0, 0]), { from: -0.3, to, r0: 10, r1: 10 }, 1, none).z;
    expect([top([wall(11, 5), wall(11.1, 9)]), top([wall(11.1, 9)]), top([wall(4, 7), wall(8.5, 6)])]).toEqual([5, -Infinity, 6]);
    const ramp: Stood = { id: 9, box: [0, -1, 0, 40, 1, 40], tris: () => Float64Array.from([0, -1, 0, 40, -1, 40, 40, 1, 40, 0, -1, 0, 40, 1, 40, 0, 1, 0]) };
    expect(Math.abs(top([ramp]) - 11)).toBeLessThan(0.02);
  });
});

describe('도는 길', () => {
  const boom = { long: 30, foot: 2, ahead: 0, thick: 1 };
  const load = { wide: 2, slim: 0.2, inward: 2, tall: 0.6, low: 3 };
  const ask = (list: readonly Stood[], more = {}) => ({ boom, z: 0, pick: spotOf([0, 0], [0, 20, 0, 20]), put: spotOf([0, 0], [20, 0, 20, 0]), load, rule: { room: 0.5, clear: 1, sling: 3 }, crowd: crowdOf(list, [0, 0]), skip: none, stops: [] as number[], highAt: () => Infinity, ...more });
  const tower = block(5, [10, 10, 0], [12, 12, 30]);
  it('한쪽이 막히면 반대쪽으로 돌고, 더 세운 반경이 되면 그 반경으로 돈다', () => {
    expect([leanOf(boom, 15)! / DEG, leanOf(boom, 31), tipOf(boom, 18)].map((v) => (v === null ? v : Number(v.toFixed(6))))).toEqual([60, null, 26]);
    const one = swingOf(ask([tower]));
    // 반대쪽에서는 들 때와 놓을 때의 붐에서 탑까지 10 m: 두께의 귀만큼 뺀다
    expect([one.ok, one.path.way, one.path.why, Number(one.path.clear.toFixed(2)), one.other!.why, one.other!.who]).toEqual([true, 1, undefined, 9.29, 'boom', 5]);
    // 10 m로 세우면 탑(축에서 14.14 m)의 안쪽으로 지난다
    const steep = swingOf(ask([tower], { stops: [10] }));
    expect([steep.ok, steep.other!.why, [steep.path, steep.other!].map((p) => [p.way, p.at]).sort()]).toEqual([true, undefined, [[-1, 10], [1, 20]]]);
    // 그 반경에서 들 수 없으면 쓰지 않는다
    expect(swingOf(ask([tower], { stops: [10], highAt: (r: number) => (r < 15 ? null : Infinity) })).other!.why).toBe('boom');
  });
  it('넘어갈 높이, 제 붐에 닿는 것, 되지 않는 반경을 가린다', () => {
    const wall = block(6, [18, -1, 0], [30, 1, 12]);
    // 벽 12 m + 1 + 0.6 + 3 = 16.6. 붐의 끝은 2 + √500 = 24.36이고, 표의 후크가 16이면 모자란다
    const fine = swingOf(ask([wall], { pick: null }));
    const short = swingOf(ask([wall], { pick: null, highAt: () => 16 }));
    expect([fine.path.need, fine.path.have, fine.path.over, short.path.why].map((v) => (typeof v === 'number' ? Number(v.toFixed(2)) : v))).toEqual([16.6, 24.36, 6, 'high']);
    // 붐이 세워지지 않은 벽 위로 지나는지: 벽까지의 여유가 둘 여유보다 작으면 boom
    expect(swingOf(ask([block(6, [15, -1, 0], [16, 1, 18])], { pick: null })).path.why).toBe('boom');
    // 윗면이 21.6 m이고 안쪽으로 2 m 나온 것: (24.36 − 21.6)·cos − 2·sin < 0
    const high = { ...load, low: 20 };
    expect([swingOf(ask([], { pick: null, load: high })).path.why, swingOf(ask([], { pick: null, load: { ...high, inward: 0.2, low: 18 } })).path.why]).toEqual(['self', undefined]);
    // 받치는 것이 아직 없어도 놓일 높이까지 올려야 한다: 20.5 + 1 + 0.1 + 3 = 24.6 > 24.36
    const thin = swingOf(ask([], { load: { ...load, tall: 0.1, low: 20.5, slim: 0, inward: 0 } }));
    expect([thin.path.why, Number(thin.path.need!.toFixed(2))]).toEqual(['high', 24.6]);
    expect([swingOf(ask([], { put: spotOf([0, 0], [31, 0, 31, 0]) })).path.why, swingOf(ask([], { highAt: () => null })).path.why]).toEqual(['reach', 'rate']);
    // 매다는 길이가 없으면 붐만 본다
    expect(swingOf(ask([wall], { pick: null, rule: { room: 0.5 } })).path.need).toBeUndefined();
    // 수평 붐(높이 11, 뒤 팔 12 m): 12 m 벽에 뒤 팔이 닿는다
    const jib = { long: 30, foot: 15, ahead: -12, thick: 1, flat: true as const };
    const rear = block(8, [-11, -1, 0], [-10, 1, 14.5]);
    expect([swingOf(ask([rear], { boom: jib, pick: null })).path.why, swingOf(ask([rear], { boom: { ...jib, ahead: 0 }, pick: null })).path.why, tipOf(jib, 20)]).toEqual(['boom', undefined, 15]);
  });
});

const C = 'PC';
const ITEMS: LiftItem[] = [
  { cls: 'WALL', name: '탑', ring: box2(2000, 2000), h: 30_000, stuff: C, at: [10_000, 10_000, 0] },
  { cls: 'BEAM', name: '새 보', ring: box2(400, 600), h: 4000, stuff: C, axes: [[0, 1, 0], [1, 0, 0]], at: [18_000, -200, 3000] },
  { cls: 'SLAB', name: '위 판', ring: box2(6000, 4000), h: 200, stuff: C, at: [17_000, -2000, 6000], storey: 1 },
  { cls: 'WALL', name: '쌓인 벽', ring: box2(1000, 1000), h: 2000, stuff: C, at: [-500, 19_500, 0] },
  { cls: 'SLAB', name: '포장', ring: [[-12_000, -12_000], [6000, -12_000], [6000, 6000], [-4000, 6000], [-4000, 0], [-12_000, 0]], h: 200, stuff: C, at: [0, 0, -200] },
];
const SET: LiftSet = {
  what: '새 보', stuffs: [{ what: '*', kg: 2400 }], hook: 300, gear: 200, use: 0.8, sling: 3, clear: 1, room: 0.5, charts: [{ name: '붐 30', near: 15, rows: [{ r: 20, kg: 8000 }, { r: 28, kg: 6000 }] }], cranes: [{ name: 'A', x: 0, y: 0, z: 0, charts: ['붐 30'] }], yards: [{ name: '북', x: 0, y: 20 }],
  booms: [{ name: '붐 30', long: 30, foot: 2, ahead: 0, thick: 1 }], order: [{ floor: '*', what: '탑, 포장' }, { floor: '1층', what: '보' }, { floor: '*', what: '*' }],
};
const DATES = [['탑 공사', [0], '2027-01-04', '2027-01-15'], ['보 공사', [1], '2027-02-01', '2027-02-05'], ['판 공사', [2, 3], '2027-02-08', '2027-02-12']] as const;

describe('파일에서', () => {
  let o: Opened;
  let host: CutHost;
  let counted: Counted;
  const solve = async (more: LiftSet = {}): Promise<LiftBoard> => {
    counted.liftSet = { ...SET, ...more };
    const made = liftsMade(await counted.lifts(no), o.index);
    if ('why' in made) throw new Error(made.why);
    return made.board;
  };
  beforeAll(async () => {
    o = await opened(liftIfc(ITEMS, { tasks: DATES, storeys: [['1층', 0], ['2층', 0]] }));
    host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    counted = new Counted(host);
  });
  afterAll(() => o.c.dispose());
  const name = (id: number | undefined): string | undefined => (id === undefined ? undefined : o.tree.label(o.tree.nodeOf(id)));
  /** 답 · 막힌 까닭 · 도는 쪽 · 반대쪽의 까닭 · 넘어갈 때의 후크 */
  const told = async (more: LiftSet): Promise<unknown[]> => {
    const [r] = (await solve(more)).found.results;
    const l = r!.best!.look;
    return [r!.state, l?.block ? `${l.block.why} ${name(l.block.who)}` : l?.path.why, l?.path.way, l?.other?.why, l?.path.need === undefined ? undefined : Number(l.path.need.toFixed(2))];
  };

  it('먼저 선 것에만 닿는다: 차례를 바꾸면 막히는 쪽이 바뀌고, 모르면 선 것으로 본다', async () => {
    // 위 판과 쌓인 벽은 나중이다. 보 2.304 + 0.5 t
    expect(await told({})).toEqual(['ok', undefined, 1, 'boom', 7.6]);
    const way = (rows: string): LiftSet => ({ order: orderRows(rows) as never });
    expect([
      // 탑이 나중이면 두 쪽 다 된다
      (await told(way('1층 | 보\n*')))[3],
      await told(way('* | 위 판\n* | 탑\n* | 보\n*')),
      // 모두 한 차례: 바로 위의 판은 나중에 설 수밖에 없지만 지날 때는 넘어간다(6.2 + 1 + 0.6 + 3). 쌓인 벽은 들 데를 막는다
      (await told(way('* | 탑, 보, 위 판\n* | 벽'))).slice(0, 5),
      (await told(way('*'))).slice(0, 2),
      // 어느 줄에도 없는 탑과 쌓인 벽은 처음부터 선 것이다
      (await told(way('* | 보\n2층'))).slice(0, 2),
    ]).toEqual([undefined, ['hit', 'above 위 판', 1, 'boom', 10.8], ['ok', undefined, 1, 'boom', 10.8], ['hit', 'yard 쌓인 벽'], ['hit', 'yard 쌓인 벽']]);
    // 공정표의 날짜로
    const { order: _, ...rest } = SET;
    counted.liftSet = { ...rest, byPlan: true };
    const plan = (await counted.lifts(no))!;
    expect([plan.results[0]!.state, plan.results[0]!.best!.look!.other!.why, plan.desk!.stages.loose]).toEqual(['ok', 'boom', 1]);
    // 들어 올리는 데를 보지 않으면 놓는 데의 붐만
    expect((await told({ noYard: true }))[2]).toBe(0);
    // 붐과 여유와 차례 가운데 하나라도 비면 붐을 보지 않고 그렇다고 한다
    counted.liftSet = { ...rest, booms: [{ ...SET.booms![0]!, name: '다른 표' }] };
    const made = liftsMade(await counted.lifts(no), o.index);
    expect('why' in made ? [] : [made.board.found.results[0]!.best!.look, liftTell(made.board), made.board.notes().some((n) => n.startsWith('붐이 이미 선 것에 닿는지는 보지 않았습니다.'))]).toEqual([undefined, ['붐이 이미 선 것에 닿는지는 보지 않았습니다. 비어 있는 것: 붐의 치수, 서는 차례'], true]);
  });
  const pair = async (foot: number, [x, y] = [40, 0], more: LiftSet = {}): Promise<LiftBoard> => solve({
    ...more, stand: 'together', hands: [{ crane: 'A', what: '*' }], cranes: [...SET.cranes!, { name: '타워', x: x!, y: y!, z: 0, charts: ['지브'] }], charts: [...SET.charts!, { name: '지브', near: 3, rows: [{ r: 30, kg: 1000 }] }],
    booms: [...SET.booms!, { name: '지브', long: 30, foot, ahead: -8, thick: 1, flat: true }],
  });
  const row = (b: LiftBoard): string[] => b.tables().find((t) => t.mark === '함께 서 있는 크레인끼리')!.rows[0]!.slice(4);
  it('함께 선 크레인끼리는 붐의 치수가 있으면 높이까지 보고, 표와 말과 머리의 글이 같은 답이다(132차)', async () => {
    // 40 m 떨어진 타워의 수평 붐(30 m)이 A의 붐의 끝(2 + √(30² − 20²) = 24.4)보다 높은 40 m와, 그 높이 안인 18 m
    const [high, low] = [await pair(40), await pair(18)];
    expect([row(high), row(low)]).toEqual([['높이가 달라 닿지 않음', '기둥과 차체의 굵기(가운데만 봄): A, 타워 · 붐 위의 머리와 줄: A, 타워', '', ''], ['서로 닿을 수 있음', '', 'A: P1', '']]);
    const says = (b: LiftBoard): boolean[] => [liftTell(b).some((t) => t.includes('붐이 서로 닿을 수 있는 두 대가 1쌍')), b.notes().some((t) => t.startsWith('닿지 않는다고 한 것은'))];
    expect([says(high), says(low)]).toEqual([[false, true], [true, false]]);
  });
  it('차지하는 크기가 비어도 크레인의 가운데에는 기둥이 있어, 붐이 거기 이르면 높이가 다르다고 하지 않는다(132차)', async () => {
    // 크기를 넣지 않아도 타워의 기둥은 거기 있다: A의 붐이 (0, 20)에서 들어 (18, 0)으로 도는 데나 그 밑에 선 타워는 높이로 갈리지 않는다
    const spots = [[-12, -12], [12, -12], [-3, 20], [0, 12]] as const;
    const sized: LiftSet = { bodies: [{ name: '타워', long: 2, wide: 2 }] };
    const at = async (more: LiftSet): Promise<string[]> => { const out: string[] = []; for (const s of spots) out.push(row(await pair(40, [...s], more))[0]!); return out; };
    expect([await at({}), await at(sized)]).toEqual([0, 1].map(() => spots.map(() => '서로 닿을 수 있음 · 쉬고 있을 때도')));
    // 어느 쪽의 무엇이 비었는지: 뒤로 뻗은 팔을 넣은 수평 붐은 뒤로 도는 반지름을 묻지 않는다
    expect([row(await pair(40, [40, 0], sized))[1], row(await pair(40, [40, 0], { bodies: [...sized.bodies!, { name: 'A', long: 6, wide: 5 }] }))[1], row(await pair(40, [120, 0], sized)).slice(0, 2)]).toEqual([
      '기둥과 차체의 굵기(가운데만 봄): A · 붐 위의 머리와 줄: A, 타워', '뒤로 도는 데: A · 붐 위의 머리와 줄: A, 타워', ['멀어서 닿지 않음', '기둥과 차체의 굵기(가운데만 봄): A'],
    ]);
    // 꼭대기 높이를 넣으면(133차) 높은 타워의 붐이 낮은 크레인의 위를 지나는 것을 가른다. 넣지 않은 쪽만 보지 않은 것으로 적는다
    const tall = async (a?: number, t?: number): Promise<LiftBoard> => pair(40, [32, 0], { bodies: [{ name: 'A', long: 6, wide: 5, tail: 3, ...(a ? { top: a } : {}) }, { name: '타워', long: 2, wide: 2, ...(t ? { top: t } : {}) }] });
    const [blank, one, both] = [await tall(), await tall(5), await tall(5, 52)];
    expect([blank, one, both].map((b) => row(b).slice(0, 2))).toEqual([['서로 닿을 수 있음 · 쉬고 있을 때도', ''], ['높이가 달라 닿지 않음', '붐 위의 머리와 줄: 타워'], ['높이가 달라 닿지 않음', '']]);
    expect([blank, both].map((b) => ['꼭대기 높이를 넣지 않은', '꼭대기 높이를 넣은'].map((t) => b.notes().filter((n) => n.startsWith(t)).length))).toEqual([[1, 0], [0, 1]]);
    // 크기를 넣은 A의 아우트리거 안에 크기가 빈 크레인이 서 있으면 겹친 것이다(129차의 답도)
    const over = await pair(40, [2, 0], { bodies: [{ name: 'A', long: 6, wide: 5, tail: 3 }] });
    expect(over.found.seats.map((s) => s?.crane)).toEqual(['타워', undefined]);
  });
  it('쌓는 것을 나눠 넣은 부재는 그곳에서만, 두 곳이거나 이름이 틀리면 모든 곳에서 들 수 있어야 한다', async () => {
    const yards = [{ name: '북', x: 0, y: 20 }, { name: '남', x: 0, y: -40 }];
    const state = async (stores?: string): Promise<unknown[]> => ((b) => [b.found.results[0]!.state, b.found.results[0]!.best!.yard, b.found.lostYards, b.found.idleStores])(await solve({ yards, ...(stores ? { stores: storeRows(stores) as never } : {}) }));
    expect([await state(), await state('북 | 보'), await state('남 | 새 보'), await state('북 | 보\n남 | 보'), await state('서 | 보'), await state('남 | 기둥')]).toEqual([['ok', '북', [], []], ['ok', '북', [], []], ['out', '남', [], []], ['out', '남', [], []], ['out', '남', ['서'], []], ['ok', '북', [], ['남 | 기둥']]]);
  });
  const zones = [{ name: '서쪽', z: 0, ring: box2(18, 18, -12, -12) }, { name: '좁은 데', z: 0, ring: box2(5, 40, -40, 0) }];
  const bodies = [{ name: 'A', long: 7, wide: 6, tail: 4 }];
  it('이슈와 모형의 선이 막힌 까닭을 말한다', async () => {
    const board = await solve({ order: orderRows('* | 위 판\n* | 보\n*') as never, zones, bodies, seek: true });
    // 어디서도 내려놓을 수 없다
    expect([board.counts.hit, board.found.places![0]!.best!.lifted, board.found.places![0]!.missed.length, liftTell(board).slice(0, 2)]).toEqual([1, 0, 1, ['못 드는 것이 1개 있습니다.', '그 가운데 1개는 무게는 되지만 도는 길이 막혔습니다.']]);
    const [issue] = liftIssues(board, new Map(), [0, 0, 0]);
    expect([issue!.title, issue!.description.includes('놓을 자리의 위에 이미 선 것: 위 판')]).toEqual([expect.stringMatching(/^양중 · 길이 막힘 · 1층 · P1 · 새 보$/), true]);
    // 막힌 것은 닿는 것과 함께 보인다
    expect(board.near(board.found.results).map(name)).toEqual(['새 보', '위 판']);
  });
  it('표와 그림과 모형의 선이 찾은 자리를 말한다', async () => {
    const good = await solve({ zones, bodies, seek: true });
    const place = good.found.places![0]!.best!;
    const far = Math.hypot(place.at[0] - 20, place.at[1]);
    expect([place.all, place.zone.name, far >= 15 && far <= 28, place.at.every((v) => v >= -9 + 1e-3 && v <= 3 - 1e-3), good.seat(good.found.seats[0])]).toEqual([true, '서쪽', true, true, '걸리지 않음']);
    // 찾은 자리를 크레인으로 더하면 그곳은 걸리지 않고, 그 크레인의 자리를 또 찾지 않는다
    const added = await solve({ zones, bodies: [...bodies, { ...bodies[0]!, name: 'B' }], seek: true, cranes: [...SET.cranes!, { name: 'B', x: place.at[0], y: place.at[1], z: 0, charts: ['붐 30'] }] });
    expect([added.seat(added.found.seats[1]), added.found.places!.map((p) => p.crane), added.found.results[0]!.tries.map((t) => t.state)]).toEqual(['걸리지 않음', ['A'], ['ok', 'ok']]);
    const tables = good.tables();
    expect([tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), tables.map((t) => t.mark), tables.find((t) => t.mark === '붐과 이미 선 것')!.rows[0]!.slice(5, 13)]).toEqual([true, ['크레인마다', '놓을 자리', '드는 것마다', '붐과 이미 선 것', '셈한 조건'], ['시계 반대 방향', '20', '9.29', '탑', '7.6', '24.36', '', '▽ 붐이 닿는 것: 탑']]);
    const csv = good.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), csv[1]!.slice(-7)]).toEqual([true, ['시계 반대 방향', 20, 9.292, '탑', 7.6, 24.361, '붐이 닿는 것: 탑']]);
    const texts = toEnd(good.lay(LOSS_PEN, { w: 150, h: 120 }))!.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect(['서쪽', 'A 찾은 자리', 'P1 옆에서 본 붐', '탑', '9.29 m (자른 면의 옆)'].filter((t) => !texts.includes(t))).toEqual([]);
    // 붐 셋(들 때 · 놓을 때 · 가장 가까울 때)과 줄과 호와 가위표
    expect(good.wires(good.found.results)!.positions.length / 6).toBeGreaterThan(60);
  });
  it('고른 것의 둘레와 윗면을 놓을 수 있는 데로 준다', async () => {
    const site = (await counted.liftable(no))!;
    const id = [...site.boxes.keys()].find((x) => site.nameOf(x) === '포장')!;
    const rim = rimOf(site, [id])!;
    expect([Number(rim.z.toFixed(3)), rim.ring.length, rim.ring.map((p) => p.map((v) => Math.round(v)).join()).sort(), rimOf(site, [])]).toEqual([0, 6, ['-12,-12', '-12,0', '-4,0', '-4,6', '6,-12', '6,6'], null]);
  });
});

it('기둥의 가운데까지 그린 보는 위층까지 선 그 기둥에 막힌 것이 아니라, 겹쳐 그린 것과 견주지 않았다고 말한다', async () => {
  const o = await opened(liftIfc([
    { cls: 'BEAM', name: '새 보', ring: box2(400, 600), h: 4000, stuff: C, axes: [[0, 1, 0], [1, 0, 0]], at: [18_000, -200, 3000] },
    // 보의 끝 200 mm가 기둥의 속이다. 기둥은 9 m까지 서 있다
    { cls: 'COLUMN', name: '긴 기둥', ring: box2(400, 400), h: 9000, stuff: C, at: [21_800, -200, 0] },
    { cls: 'SLAB', name: '처마', ring: box2(1000, 1000), h: 200, stuff: C, at: [17_500, -500, 8000] },
  ]));
  const counted = new Counted({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
  const solve = async (order: string): Promise<LiftBoard> => ((counted.liftSet = { ...SET, order: orderRows(order) as never }), (liftsMade(await counted.lifts(no), o.index) as { board: LiftBoard }).board);
  const [board, eaves] = [await solve('* | 기둥\n* | 보'), (await solve('* | 처마\n* | 보\n*')).found.results[0]!];
  o.c.dispose();
  const [r] = board.found.results;
  // 처마는 차례에 없어 처음부터 선 것이라 위를 막는다
  expect([r!.best!.look!.block?.why, board.found.desk!.hold(r!.piece).joined.length, eaves.best!.look!.block?.why, eaves.state]).toEqual(['above', 1, 'above', 'hit']);
  expect(liftTell(board).at(-1)).toBe('놓을 자리에서 겹쳐 그렸거나 맞물린 것이 있어 그것과는 견주지 않은 부재가 1개 있습니다.');
  expect(board.csv()[1]!.some((v) => String(v).includes('겹쳐 그렸거나 맞물린 것과는 견주지 않음'))).toBe(true);
});

describe('놓을 자리', () => {
  const body = { name: 'A', long: 8, wide: 6, tail: 3.5 };
  const house = { id: 4, top: 9, box: [0, 0, 10, 10] as const, segs: () => [0, 0, 10, 0, 10, 0, 10, 10, 10, 10, 0, 10, 0, 10, 0, 0] };
  it('차지하는 네모와 뒤로 도는 원이 놓을 데의 안이고 건물과 야적장에 걸리지 않아야 한다', () => {
    const wide = { name: '땅', z: 0, ring: box2(30, 20, -20, -20) };
    // ㄴ자의 오목한 귀: 네 귀는 안이어도 변이 밖으로 나간다
    const bent = { name: 'ㄴ', z: 0, ring: [[-20, -20], [10, -20], [10, -13], [-13, -13], [-13, 10], [-20, 10]] as [number, number][] };
    let ground = new Ground([house, { ...house, id: 5, top: 0.04 }], 0, [{ name: '야적', box: [-20, -20, -16, -16] }]);
    const at = (x: number, y: number, zones = [wide], angles = [0], b: typeof body | null = body): unknown => ((s) => s.why ?? s.angle ?? 'ok')(ground.seat([x, y], b ?? undefined, zones, angles));
    expect([at(-5, -4), at(5, -2.9), at(5, -3.6), at(-12, -12), at(8, -5), at(-21, 0), at(-15, -15), at(5, 5, [wide], [0], null), at(-5, -10, [wide], [0], null)]).toEqual([0, 'house', 0, 0, 'out', 'out', 'yard', 'out', 'ok']);
    // 폭 7 m의 띠에는 나란히 놓을 때만
    ground = new Ground([house], 0, []);
    expect([at(0, -16.5, [bent]), at(0, -16.5, [bent], [Math.PI / 2]), at(-14, -14, [bent], [0.8]), at(-16.5, 0, [bent], [0, Math.PI / 2])]).toEqual([0, 'out', 'out', Math.PI / 2]);
    // 붙은 두 데에 걸쳐 놓지 않는다
    const halves = [box2(10, 5, -20, -10), box2(10, 5, -20, -5)].map((ring, i) => ({ name: `${i}`, z: 0, ring }));
    expect(at(-15, -5.5, halves)).toBe('out');
  });
  const loads: PlaceLoad[] = [[0, 12], [10, 12]].map(([x, y]) => ({ load: { kg: 1000, more: 0, at: [x!, y!], slack: 0, low: 0, top: 1 }, yards: null, every: false }));
  const found = (ring: [number, number][], charts = [{ name: '', near: 3, rows: [{ r: 18, kg: 2000 }, { r: 30, kg: 500 }] }], lifts = (i: number, [x, y]: readonly [number, number]): boolean => Math.hypot(x - 10 * i, y - 12) <= charts[0]!.rows[0]!.r): Place | null => toEnd(placeIn({ zones: [{ name: '땅', z: 0, ring }], blocks: [house], yards: [], body, charts, loads, rule: { use: 1 }, snap: ([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100], lifts })).best;
  it('둘 다 드는 자리를 찾고, 다시 잰 것이 막히면 다른 자리를 본다. 들어가지 않으면 없다고 한다', () => {
    // 뒤로 도는 원의 지름이 7 m다
    const strip = box2(30, 7.2, -10, -7.4);
    const best = found(strip)!;
    // 적힌 수(1 cm)로 놓아도 같은 답이다
    expect(new Ground([house], 0, []).seat(best.at.map((v) => Number(v.toFixed(2))) as [number, number], body, [{ name: '땅', z: 0, ring: strip }], [0]).why).toBeUndefined();
    expect([best.all, best.lifted, [0, 10].every((x) => Math.hypot(best.at[0] - x, best.at[1] - 12) <= 18)]).toEqual([true, 2, true]);
    // 가장 좋은 자리의 둘레에서 길이 막힌다: 옆으로 비킨 자리
    const aside = found(strip, undefined, (_, [x]) => x < 3)!;
    expect([aside.all, aside.at[0] < 3]).toEqual([true, true]);
    expect([found(strip, [{ name: '', near: 3, rows: [{ r: 15.9, kg: 2000 }] }])!.lifted, found(box2(30, 6.8, -10, -7)), found(strip, undefined, () => false)!.missed]).toEqual([1, null, [0, 1]]);
  });
});

it('옆에서 본 붐의 그림은 가장 가까운 것이 붐에서 멀어도 그것까지 담는다(133차)', () => {
  // 수평 붐(높이 30, 길이 40)에서 가장 가까운 것이 12 m 밑의 지하에 있다: 전에는 가위표와 붐까지의 선이 칸 밖으로 나갔다
  const desk = { booms: new Map([['가', { name: '가', long: 40, foot: 30, ahead: 0, thick: 1, flat: true }]]), ends: () => [[0, 0, 30], [40, 0, 30]], hold: () => ({ girth: { wide: 1 } }), standing: () => [] };
  const art = (spot: [number, number, number]) => sideArt({ id: 1, layer: 'L', desk, piece: { low: 0, top: 1 }, post: { at: [0, 0], z: 0 }, chart: '가', path: { boom: { th: 0, r: 20 }, spot, high: { z: 5 }, clear: 1 }, words: { who: '벽', gap: '42', aside: '', radius: '반경 20', piece: '들 것' } } as unknown as SideAsk, LOSS_PEN)!;
  const out = [[10, 0, -12], [52, 0, 10], [20, 0, 29]].map((spot) => {
    const a = art(spot as [number, number, number]);
    const signs: { lines: { points: readonly number[] }[] }[] = [];
    a.draw({ signs } as never, 100, 50, a.wide);
    return signs.flatMap((g) => g.lines.flatMap((l) => l.points)).filter((v, i) => v < (i % 2 ? 50 : 100) - 1e-6 || v > (i % 2 ? 50 + a.high : 100 + a.wide) + 1e-6).length;
  });
  expect(out).toEqual([0, 0, 0]);
});

it('길까지 본 표가 앞이고, 막힌 것은 들 수 없는 것이다', () => {
  const load = { kg: 1000, more: 0, at: [10, 0] as const, slack: 0, low: 0, top: 1 };
  const post: LiftPost = { name: 'A', at: [0, 0], z: 0, charts: [{ name: '가', rows: [{ r: 10, kg: 9000 }] }, { name: '나', rows: [{ r: 10, kg: 5000 }] }] };
  const look = (ok: boolean) => ({ ok, path: { way: 0 as const, at: 10, clear: 1 } });
  const got = (bad: string): unknown[] => ((t) => [t.chart, t.state])(tryPost(load, post, null, { use: 1 }, (was, chart) => (chart.name === '가' && bad === '모름' ? was : { ...was, look: look(!bad.includes(chart.name)), state: bad.includes(chart.name) ? 'hit' : was.state }))!);
  expect([got(''), got('가'), got('모름'), got('가나')]).toEqual([['가', 'ok'], ['나', 'ok'], ['나', 'ok'], ['가', 'hit']]);
});
it('새 칸들을 읽고 다시 적는다. 틀린 줄은 까닭을 말하고, 꼴이 아닌 값은 버린다', () => {
  const booms = boomRows('붐 30 | 30 | 2,2 | -1.5 | 0.9\n탑 | 50 | 40 | -12 | 1.2 | 수평', METRIC) as never;
  const zones = zoneRows('앞 | -0.5 | 5 | 1 | -3 | 4\n뒤 | 0 | 0 | 0 | 4 | 0 | 4 | 3', METRIC) as never;
  expect([booms, boomText(booms, METRIC, 'horizontal'), zoneText(zones, METRIC), orderText(orderRows('1층 | 기둥, 벽\n2층\n | 보') as never), storeText(storeRows('북 | 보\n북 | 벽') as never), bodyText(bodyRows('A | 26 | 24 | 14 | 90\nB | 20 | 18\nC | 20 | 18 | | 60', FEET) as never, FEET)]).toEqual([
    [{ name: '붐 30', long: 30, foot: 2.2, ahead: -1.5, thick: 0.9 }, { name: '탑', long: 50, foot: 40, ahead: -12, thick: 1.2, flat: true }], '붐 30 | 30 | 2.2 | -1.5 | 0.9\n탑 | 50 | 40 | -12 | 1.2 | horizontal', '앞 | -0.5 | 5 | 1 | -3 | 1 | -3 | 4 | 5 | 4\n뒤 | 0 | 0 | 0 | 4 | 0 | 4 | 3', '1층 | 기둥, 벽\n2층\n* | 보', '북 | 보\n북 | 벽', 'A | 26 | 24 | 14 | 90\nB | 20 | 18\nC | 20 | 18 |  | 60',
  ]);
  expect(['Horizontal', 'waagrecht', '水平'].map((w) => (boomRows(`a | 9 | 1 | 0 | 0 | ${w}`, METRIC) as { flat?: true }[])[0]?.flat)).toEqual([true, true, true]);
  const bad = [boomRows('가 | 30 | 2 | 0', METRIC), boomRows('가 | 30 | 2 | 31 | 1', METRIC), boomRows('가 | 30 | 2 | 0 | 1 | 세움', METRIC), zoneRows('가 | 0 | 1 | 2', METRIC), zoneRows('가 | 0 | 0 | 0 | 4 | 4 | 4 | 0 | 0 | 4', METRIC), zoneRows('가 | 0 | 0 | 0 | 0 | 5', METRIC), bodyRows('A | 7', METRIC), bodyRows('A | 7 | 6\nA | 7 | 6', METRIC), bodyRows('A | 7 | 6 | | 0', METRIC), storeRows('북', ), orderRows('1층 | 보 | 기둥')];
  expect(bad.map((b) => (Array.isArray(b) ? 'ok' : `${b.line} ${b.why}`))).toEqual(['1 cells', '1 number', '1 cells', '1 cells', '1 ring', '1 ring', '1 cells', '2 twice', '1 number', '1 cells', '1 cells']);
  const set: LiftSet = { ...SET, byPlan: true, seek: true, stores: [{ yard: '북', what: '보' }], bodies: [{ name: 'A', long: 7, wide: 6, top: 90 }], zones };
  expect([liftSetOf(JSON.parse(JSON.stringify({ ...set, booms: [...set.booms!, { name: '긴 것', long: 5, foot: 1, ahead: 9, thick: 1 }], zones: [...set.zones!, { name: '점', z: 0, ring: [[0, 0], [1, 1]] }], order: [...set.order!, { floor: 3 }] }))), liftSetOf({ room: -1, seek: 1 })]).toEqual([set, {}]);
});
