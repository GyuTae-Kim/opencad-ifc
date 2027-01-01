/**
 * 덕트의 바람 빠르기와 압력(124차 — flowjobs.ts · flowgauge.ts · flowsheet.ts · flowbook.ts): 표(mm)에서 지은 설비 파일을 진짜 모델 워커로 읽고, 풍량과 빠르기와 압력과 빠진 것이 손으로 낸 답과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 flowdesk.test.ts
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { fits, flowRows, flowSaid, type FlowSet, flowSetOf, flowText, girthsSaid, girthText, kindSaid } from '../../src/app/flowbook';
import { flowFaces, flowIssues, flowsMade } from '../../src/app/flowdlg';
import { airOf, equalOf, type FlowNet, frictionOf, gaugeFlows, wetOf } from '../../src/app/flowgauge';
import { largerIn, limitAt } from '../../src/app/flowgrow';
import { flowsOf, flowSite, type FlowSite } from '../../src/app/flowjobs';
import type { FlowBoard } from '../../src/app/flowsheet';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { plantIfc, type Item, type P3, type PlantOpts } from './plant';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
interface Site { o: Opened; host: CutHost; site: FlowSite }
const siteOf = async (items: Item[], opts: PlantOpts = {}): Promise<Site> => {
  const o = await opened(plantIfc(items, { flowUnit: 'm3/h', ...opts }));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  return { o, host, site: (await flowSite(host, no))! };
};
const solve = ({ o, site }: Site, set: FlowSet, picks: Readonly<Record<string, boolean>> = {}): FlowBoard => ((m) => {
  if ('why' in m) throw new Error(m.why);
  return m.board;
})(flowsMade(flowsOf(site, set, new Map(site.parts.flatMap((p) => (p.name in picks ? [[p.id, picks[p.name]!] as const] : [])))), o.index));
const z = 3000;
const D = (name: string, p: P3, q: P3, sec: Item['sec'], more: Partial<Item> = {}): Item => ({ cls: 'DUCTSEGMENT', name, path: [p, q], sec, ...more });
const end = (name: string, x: number, y: number, flow?: number, more: Partial<Item> = {}): Item => ({ cls: 'AIRTERMINAL', pre: 'DIFFUSER', name, box: [[x, y, z - 75], [150, 150, 150]], ...(flow === undefined ? {} : { flow }), ...more });
const fan: Item = { cls: 'FAN', name: '팬', box: [[-600, -300, z - 300], [600, 600, 600]] };
const BIG = { w: 400, h: 200 };
/** 팬 → D1 → 열십자 X(북 D3 Ø160, 남 D4 Ø200) → D2. D1의 옆구리에 이음쇠 없이 붙은 D5 Ø100 */
const plant = (more: Item[] = [], south: number | null = 200): Item[] => [
  fan, D('D1', [0, 0, z], [3000, 0, z], BIG), { cls: 'DUCTFITTING', pre: 'JUNCTION', name: 'X', pieces: [[[3000, 0, z], [3400, 0, z], BIG], [[3200, 0, z], [3200, 300, z], { d: 160 }], [[3200, 0, z], [3200, -300, z], { d: 200 }]] },
  D('D2', [7400, 0, z], [3400, 0, z], BIG), end('A', 7400, -75, 300), D('D3', [3200, 300, z], [3200, 2300, z], { d: 160 }), end('B', 3125, 2300, 250), D('D4', [3200, -300, z], [3200, -2300, z], { d: 200 }), end('C', 3125, -2450, south ?? undefined),
  D('D5', [1500, 100, z], [1500, 1500, z], { d: 100 }), end('E', 1425, 1500, 150), ...more,
];
const SET: FlowSet = { temp: 20, rough: [{ what: '*', v: 1.5e-4 }], coef: [{ what: '티', v: 0.1, side: 0.7 }], drop: [{ what: '디퓨저', v: 20 }], main: 2, leg: 5, tail: 3 };
/** 손으로 적은 답: 빠르기와 마찰(Pa/m). 마찰 계수는 Colebrook-White를 이분법으로 */
const { rho, mu } = airOf(20, 101325);
const rate = (q: number, area: number, rim: number): [v: number, r: number, pv: number] => {
  const [v, d] = [q / 3600 / area, (4 * area) / rim];
  let [lo, hi] = [1e-3, 1];
  for (let i = 0; i < 80; i++) ((m) => (1 / Math.sqrt(m) + 2 * Math.log10(1.5e-4 / d / 3.7 + 2.51 / (((rho * v * d) / mu) * Math.sqrt(m))) > 0 ? (lo = m) : (hi = m)))((lo + hi) / 2);
  return [v, (lo / d) * ((rho * v * v) / 2), (rho * v * v) / 2];
};
const round = (d: number): [number, number] => [(Math.PI * d * d) / 4, Math.PI * d];

describe('열십자와 옆구리의 가지', () => {
  let own: Site;
  let board: FlowBoard;
  beforeAll(async () => {
    own = await siteOf(plant());
    board = solve(own, SET);
  });
  it('끝의 풍량을 송풍기 쪽으로 더하고, 옆구리에 붙은 가지의 앞뒤를 가르고, 가장 불리한 끝은 가장 먼 끝이 아니다', () => {
    const [d1, d1b, d2, d3, d4, d5] = [rate(900, 0.08, 1.2), rate(750, 0.08, 1.2), rate(300, 0.08, 1.2), rate(250, ...round(0.16)), rate(200, ...round(0.2)), rate(150, ...round(0.1))];
    const of = (name: string): [number, number, number][] => board.lines.filter((l) => l.part.name === name).map((l) => [l.flow! * 3600, l.speed!, l.rate!]);
    const near = (q: number, [v, r]: readonly number[]): unknown[] => [q, v!, r!].map((x) => expect.closeTo(x, 4));
    expect([of('D1'), of('D2'), of('D3'), of('D4'), of('D5')]).toEqual([[near(900, d1), near(750, d1b)], [near(300, d2)], [near(250, d3)], [near(200, d4)], [near(150, d5)]]);
    const head = 1.5 * d1[1]!;
    const trunk = head + 0.1 * d1b[2] + 1.5 * d1b[1];
    const pa = Object.fromEntries(board.tails.map((t) => [t.part.name, t.end.pa]));
    expect(pa).toEqual({ A: expect.closeTo(trunk + 0.1 * d2[2] + 4 * d2[1] + 20, 4), B: expect.closeTo(trunk + 0.7 * d3[2] + 2 * d3[1] + 20, 4), C: expect.closeTo(trunk + 0.7 * d4[2] + 2 * d4[1] + 20, 4), E: expect.closeTo(head + 0.7 * d5[2] + 1.4 * d5[1] + 20, 4) });
    expect([board.tail(board.heads[0]!)!.part.name, board.heads[0]!.tree.sure, board.gaps]).toEqual(['E', true, []]);
  });
  it('넣은 한계를 넘은 구간과 거기에 드는 크기를 말하고, 표와 CSV와 이슈와 칠이 같은 것을 말한다', () => {
    const over = board.lines.filter((l) => l.over).map((l) => [l.part.name, l.place, board.why(l)]);
    // 900 m³/h가 2 m/s로 지나려면 높이 200에서 폭 625, 750은 521, 250이 3으로 지나려면 Ø172, 150은 Ø133
    expect(over.sort()).toEqual([['D1', 'main', '한계를 넘음 (한계에 드는 크기 521×200)'], ['D1', 'main', '한계를 넘음 (한계에 드는 크기 625×200)'], ['D3', 'tail', '한계를 넘음 (한계에 드는 크기 Ø172)'], ['D5', 'tail', '한계를 넘음 (한계에 드는 크기 Ø133)']]);
    const [fans, runs, tails] = board.tables();
    expect([fans!.rows[0]!.slice(0, 2), fans!.rows[0]![4], runs!.rows.length, tails!.rows.map((r) => r[3])]).toEqual([['N1', '팬'], '900', 6, expect.arrayContaining(['A', 'B', 'C', 'E'])]);
    const csv = board.csv();
    expect([csv.every((r) => r.length === csv[0]!.length), csv.filter((r) => r[0] === '덕트 구간').length, csv.find((r) => r[6] === 'D2')!.slice(11, 14)]).toEqual([true, 6, [300, 300, expect.closeTo(1.0417, 4)]]);
    expect(flowIssues(board, new Map(), [0, 0, 0]).map((i) => i.title.split(' · ')[1])).toEqual(Array.from({ length: 4 }, () => '빠르기가 넘침'));
    expect([flowFaces(board).length, new Set(flowFaces(board).map((f) => f.color.join())).size > 1]).toEqual([5, true]);
    const pages = toEnd(board.lay(LOSS_PEN, { w: 60, h: 60 }))!;
    const texts = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect([texts.some((t) => /^D1 3\.1\d$/.test(t)), texts.includes('가장 불리한 끝까지의 길'), pages.flatMap((p) => p.fills ?? []).length > 5]).toEqual([true, true, true]);
    // 선 덕트 곁의 글도 놓이고, 빠른 데일수록 짙고, 표와 평면은 한 줄에 놓지 않는다
    expect(['D2', 'D3', 'D4', 'D5', 'D6'].filter((n) => !texts.some((t) => t.startsWith(`${n} `)))).toEqual([]);
    const tones = [...new Map(pages.flatMap((p) => p.fills ?? []).map((f) => [parseFloat(f.mat!), f.look!.tone])).entries()].sort((x, y) => x[0] - y[0]).map(([, v]) => v);
    expect([tones.length > 1, tones.every((v, i) => !i || v < tones[i - 1]!)]).toEqual([true, true]);
    const cells = pages.flatMap((p) => p.cells!);
    expect(cells.every((c) => !(cells.indexOf(c) && cells[cells.indexOf(c) - 1]!.box[3] === c.box[3]))).toBe(true);
  });
  it('계수와 기기의 압력과 거칠기가 빠진 길은 적어도의 값이고, 온도가 없으면 압력을 내지 않는다', () => {
    const bare = solve(own, { temp: 20, coef: [{ what: '티', v: 0.1 }] });
    expect([bare.heads[0]!.tree.sure, bare.pressure(bare.heads[0]!).startsWith('≥'), [...new Set(bare.gaps.map((g) => g.kind))]]).toEqual([false, true, ['side', 'drop', 'rough']]);
    const cold = solve(own, {});
    expect([cold.tails.every((t) => t.end.pa === null), cold.lines[0]!.speed, cold.pressure(cold.heads[0]!)]).toEqual([true, expect.closeTo(900 / 3600 / 0.08, 4), '알 수 없음']);
  });
  it('넘은 덕트마다 표에서 한계에 드는 가장 작은 크기를 고르고, 모두 바꾼 뒤의 압력과 불리한 끝을 처음부터 다시 더한다(125차)', () => {
    const grow = solve(own, { ...SET, round: [0.14, 0.16, 0.18, 0.2], rect: [0.2, 0.6, 0.65, 0.7] });
    // 900 m³/h는 폭 600이면 2.08, 650이면 1.92 m/s다. 옆구리의 가지 뒤(750)는 600이면 되지만 같은 덕트라 650이다
    expect(grow.grows.map((g) => [g.line.part.name, grow.size(g.grow.now), g.along])).toEqual([['D1', '650×200', false], ['D1', '650×200', false], ['D3', 'Ø180', false], ['D5', 'Ø140', false]]);
    const [d1, d1b, d2, d3, d4, d5] = [rate(900, 0.13, 1.7), rate(750, 0.13, 1.7), rate(300, 0.08, 1.2), rate(250, ...round(0.18)), rate(200, ...round(0.2)), rate(150, ...round(0.14))];
    const head = 1.5 * d1[1]!;
    const trunk = head + 0.1 * d1b[2] + 1.5 * d1b[1];
    const pa = Object.fromEntries(grow.found.grown!.solved.ends.map((e) => [own.site.parts[own.site.spots[e.node]!.part]!.name, e.pa]));
    expect(pa).toEqual({ A: expect.closeTo(trunk + 0.1 * d2[2] + 4 * d2[1] + 20, 4), B: expect.closeTo(trunk + 0.7 * d3[2] + 2 * d3[1] + 20, 4), C: expect.closeTo(trunk + 0.7 * d4[2] + 2 * d4[1] + 20, 4), E: expect.closeTo(head + 0.7 * d5[2] + 1.4 * d5[1] + 20, 4) });
    // 가장 불리한 끝이 E에서 B로 바뀐다
    expect([grow.saved()[0], grow.tables().map((t) => t.rows.length)]).toEqual([expect.stringMatching(/^N1 38\.9 → 25 Pa \(가장 불리한 끝 E4 → E3\)$/), [1, 6, 4, 1, 4]]);
    expect([grow.csv().every((r, _, l) => r.length === l[0]!.length), grow.csv().filter((r) => r[0] === '바꿔 볼 덕트').map((r) => [r[7], r[8]])]).toEqual([true, [[650, 200], [650, 200], [180, null], [140, null]]]);
    // 표에 드는 것이 없거나 그 꼴의 표가 없으면 그대로 두고 말한다. 마찰만 넘어도 바꾼다
    const none = solve(own, { ...SET, main: 9, rate: 0.45, round: [0.1, 0.17] });
    expect([none.grows.map((g) => [g.line.part.name, g.grow.why]), none.lines.filter((l) => l.over).map((l) => [l.part.name, none.why(l).split(' (')[0]])]).toEqual([[['D1', 'rect'], ['D1', 'rect'], ['D3', 'table'], ['D5', undefined]], expect.arrayContaining([['D3', '빠르기와 1 m의 마찰이 한계를 넘음']])]);
  });
  it('돌린 피트 파일을 먼 자리에 놓아도 같고, 앞 판과 견주면 달라진 끝과 송풍기를 적는다', async () => {
    const far = await siteOf(plant([], 260), { unit: 'ft', turn: 27, at: [410_000, -230_000, 12_000] });
    const speeds = (b: FlowBoard, name: string): number[] => b.lines.filter((l) => l.part.name === name).map((l) => Number(l.speed!.toFixed(3)));
    expect(['D2', 'D3', 'D5', 'D4'].map((n) => speeds(solve(far, SET), n))).toEqual([...['D2', 'D3', 'D5'].map((n) => speeds(board, n)), [2.299]]);
    const [now, was] = [new Counted(own.host), new Counted(far.host)];
    now.flowSet = SET;
    const got = (await compareTable('flows', own.host, now, { counted: was, host: far.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, own.o.index.lengthUnit, no))!;
    expect(got.changes[0]!.how).toMatch(/^팬 · 계통 없음: 풍량 960 m³\/h, 압력 [\d.]+ Pa → 풍량 900 m³\/h, 압력 [\d.]+ Pa · 1층 · C: 풍량 260 m³\/h, 압력 [\d.]+ Pa → 풍량 200 m³\/h, 압력 [\d.]+ Pa/);
  });
});

describe('모르는 것은 모른다고 한다', () => {
  it('풍량을 모르는 끝, 끊긴 이음 너머의 끝, 단위가 없는 풍량, 고리', async () => {
    const gap = solve(await siteOf(plant([D('D6', [3200, 380 + 2300, z], [3200, 4000, z], { d: 160 }), end('F', 3125, 4000, 100)], null)), SET);
    expect([gap.heads[0]!.tree.flow, gap.flowAt(gap.heads[0]!), gap.lines.find((l) => l.part.name === 'D2')!.speed, gap.heads[0]!.tree.sure]).toEqual([null, '≥ 700', expect.closeTo(1.0417, 4), false]);
    expect(gap.gaps.map((g) => g.kind)).toEqual(expect.arrayContaining(['adrift', 'end']));
    // 끊긴 이음 너머에 끝이 남아 있으면 아는 것의 합도 적어도의 값이다
    const cut = solve(await siteOf(plant([end('F', 3125, 4000, 100)])), SET);
    expect([cut.heads[0]!.tree.flow! * 3600, cut.flowAt(cut.heads[0]!), cut.pressure(cut.heads[0]!).startsWith('≥')]).toEqual([expect.closeTo(900, 6), '≥ 900', true]);
    // 모르는 끝의 이름에 든 말로 넣으면 안다
    const given = solve({ ...(await siteOf(plant([], null))) }, { ...SET, ends: [{ what: 'C', v: 200 / 3600 }] });
    expect([given.heads[0]!.tree.flow! * 3600, given.heads[0]!.tree.sure, given.found.from.get(given.tails.find((t) => t.part.name === 'C')!.end.node)]).toEqual([expect.closeTo(900, 6), true, 'given']);
  });
  it('단위가 적히지 않은 풍량은 쓰지 않고, 고리의 토막은 모르지만 앞뒤는 안다', async () => {
    const o = await opened(plantIfc(plant()));
    all.push(o);
    const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
    const bare = solve({ o, host, site: (await flowSite(host, no))! }, SET);
    expect([bare.heads[0]!.tree.flow, bare.gaps.map((g) => [g.kind, g.count])]).toEqual([null, [['bare', 4]]]);
    const tee = (name: string, x: number): Item => ({ cls: 'DUCTFITTING', pre: 'JUNCTION', name, pieces: [[[x, 0, z], [x + 400, 0, z], BIG], [[x + 200, 0, z], [x + 200, 300, z], { d: 200 }]] });
    const bend = (name: string, p: P3, a: P3, b: P3): Item => ({ cls: 'DUCTFITTING', pre: 'BEND', name, pieces: [[p, a, { d: 200 }], [a, b, { d: 200 }]] });
    const ring = solve(await siteOf([fan, D('앞', [0, 0, z], [2000, 0, z], BIG), tee('T1', 2000), D('곧은', [2400, 0, z], [5000, 0, z], BIG), tee('T2', 5000), D('뒤', [5400, 0, z], [7000, 0, z], BIG), end('A', 7000, -75, 300), D('G1', [2200, 300, z], [2200, 1500, z], { d: 200 }), bend('B1', [2200, 1500, z], [2200, 1700, z], [2400, 1700, z]), D('G2', [2400, 1700, z], [5000, 1700, z], { d: 200 }), bend('B2', [5000, 1700, z], [5200, 1700, z], [5200, 1500, z]), D('G3', [5200, 1500, z], [5200, 300, z], { d: 200 })]), SET);
    expect([ring.lines.filter((l) => l.speed !== undefined).map((l) => l.part.name).sort(), ring.gaps.filter((g) => g.kind === 'loop').length, ring.tails[0]!.end.why]).toEqual([['뒤', '앞'], 4, 'loop']);
  });
  it('계통이 적히지 않아도 나란히 붙은 두 줄과 맞댄 디퓨저는 잇지 않고, 송풍기에 바로 붙은 열십자의 네 갈래는 모두 잇는다', async () => {
    const row = (name: string, y: number, q: number): Item[] => [
      { cls: 'FAN', name: `팬${name}`, box: [[-600, y - 100, z - 300], [600, 200, 600]] }, D(`${name}1`, [0, y, z], [2000, y, z], { w: 200, h: 200 }), { cls: 'DAMPER', name: `V${name}`, pieces: [[[2000, y, z], [2200, y, z], { w: 200, h: 200 }]] }, D(`${name}2`, [2200, y, z], [4000, y, z], { w: 200, h: 200 }),
      { cls: 'DUCTFITTING', pre: 'JUNCTION', name: `T${name}`, pieces: [[[4000, y, z], [4400, y, z], { w: 200, h: 200 }], [[4200, y, z], [4200, y, z - 300], { d: 100 }]] }, D(`${name}3`, [4400, y, z], [6000, y, z], { w: 200, h: 200 }), D(`${name}4`, [4200, y, z - 300], [4200, y, z - 1500], { d: 100 }),
      { cls: 'AIRTERMINAL', name: `E${name}`, box: [[6000, y - 100, z - 75], [150, 200, 150]], flow: q }, { cls: 'AIRTERMINAL', name: `F${name}`, box: [[4125, y - 75, z - 1650], [150, 150, 150]], flow: 40 },
    ];
    const cross: Item[] = [{ ...fan, box: [[-600, 4700, z - 300], [600, 600, 600]], name: '팬c' }, { cls: 'DUCTFITTING', pre: 'JUNCTION', name: 'X', pieces: [[[0, 5000, z], [400, 5000, z], BIG], [[200, 5000, z], [200, 5300, z], { d: 160 }], [[200, 5000, z], [200, 4700, z], { d: 160 }]] }, D('c1', [400, 5000, z], [1500, 5000, z], BIG), end('Ec', 1500, 4925, 30), D('c2', [200, 5300, z], [200, 6500, z], { d: 160 }), end('Fc', 125, 6500, 20), D('c3', [200, 4700, z], [200, 3500, z], { d: 160 }), end('Gc', 125, 3350, 10)];
    // 이음쇠만 이어진 열십자: 셋이 이어진 뒤 넷째 입구에 맞댄 리듀서
    const plug: Item[] = [{ ...fan, box: [[-600, 8700, z - 300], [600, 600, 600]], name: '팬d' }, D('d1', [0, 9000, z], [900, 9000, z], BIG), { cls: 'DUCTFITTING', pre: 'JUNCTION', name: 'Y', pieces: [[[900, 9000, z], [1300, 9000, z], BIG], [[1100, 9000, z], [1100, 9000, z + 300], { d: 125 }], [[1100, 9000, z], [1100, 9000, z - 300], { d: 125 }]] }, { cls: 'DUCTFITTING', pre: 'TRANSITION', name: 'R', path: [[1300, 9000, z], [1550, 9000, z]], sec: BIG, to: { w: 250, h: 150 }, by: 'faces' }, D('d2', [1550, 9000, z], [2600, 9000, z], { w: 250, h: 150 }), end('Ed', 2600, 8925, 50), D('d3', [1100, 9000, z + 300], [1100, 9000, z + 900], { d: 125 }), D('d4', [1100, 9000, z - 300], [1100, 9000, z - 900], { d: 125 })];
    const b = solve(await siteOf([...row('a', 0, 100), ...row('b', 200, 200), ...cross, ...plug]), { ...SET, ends: [{ what: '열린 끝', v: 0 }] });
    expect([b.heads.map((h) => [h.part.name, Math.round((h.tree.flow ?? -1) * 3600)]).sort(), b.gaps.filter((g) => g.kind === 'loop' || g.kind === 'root' || g.kind === 'adrift')]).toEqual([[['팬a', 140], ['팬b', 240], ['팬c', 60], ['팬d', 50]], []]);
  });
  it('공조기의 포트에 적힌 쪽으로 급기와 환기를 가르고, 한 송풍기의 두 쪽을 더한다', async () => {
    const ahu: Item = { cls: 'UNITARYEQUIPMENT', name: '공조기', box: [[-600, -1000, z - 300], [600, 2000, 600]], ports: ['s', 'r'], flows: ['SOURCE', 'SINK'] };
    const b = solve(await siteOf([ahu, D('S', [0, 500, z], [3000, 500, z], BIG, { ports: ['s', 's2'] }), end('A', 3000, 425, undefined, { ports: ['s2'], portFlow: 400 }), D('R', [5000, -500, z], [0, -500, z], BIG, { ports: ['r2', 'r'] }), end('B', 5000, -575, 350, { ports: ['r2'] })]), { ...SET, drop: [{ what: '디퓨저', v: 20 }, { what: '공조기', v: 150 }] });
    const [s, r] = [b.heads.find((h) => h.way === 'out')!, b.heads.find((h) => h.way === 'in')!];
    expect([s.tree.flow! * 3600, r.tree.flow! * 3600, b.sums()[0]!.pa]).toEqual([expect.closeTo(400, 6), expect.closeTo(350, 6), expect.closeTo(s.tree.pa + r.tree.pa - 150, 9)]);
  });
});

it('크기의 표를 읽고, 네모는 높이를 그대로 두거나 넓이가 가장 작은 것부터 고른다(125차)', () => {
  expect([girthsSaid('200, 100,100\n12"  0.3m 15cm'), girthsSaid('1,000'), girthsSaid('100, 큰 것'), girthsSaid(''), girthText([0.1, 0.3048])]).toEqual([[0.1, 0.15, 0.2, 0.3, expect.closeTo(0.3048, 9)], { bad: '1' }, { bad: '큰' }, [], '100, 304.8']);
  const sizes = (both: boolean): string[] => largerIn({ form: 'rect', w: 0.4, h: 0.2 }, { rect: [0.2, 0.25, 0.4, 0.5], ...(both ? { both: true } : {}) }).map((s) => `${Math.round(s.w * 1000)}×${Math.round(s.h * 1000)}`);
  expect([sizes(false), sizes(true), largerIn({ form: 'oval', w: 0.4, h: 0.2 }, { rect: [1], round: [1] })]).toEqual([['500×200'], ['500×200', '400×250', '500×250', '400×400', '500×400', '400×500', '500×500'], []]);
  const set = { rate: 1, round: [0.1, 0.2], rect: [0.3], both: true as const };
  expect(flowSetOf(JSON.parse(JSON.stringify({ ...set, round: [0.2, 0.1, 0.2, -1, 'x'] })))).toEqual(set);
});
it('이음쇠끼리 맞댄 입구는 곁의 같은 크기의 덕트를 모두 키울 때만 함께 커진다(125차)', async () => {
  const tee = (name: string, x: number): Item => ({ cls: 'DUCTFITTING', pre: 'JUNCTION', name, pieces: [[[x, 0, z], [x + 400, 0, z], BIG], [[x + 200, 0, z], [x + 200, 300, z], { d: 200 }]] });
  const site = await siteOf([fan, D('D1', [0, 0, z], [3000, 0, z], BIG), tee('T1', 3000), tee('T2', 3400), D('D2', [3800, 0, z], [7000, 0, z], BIG), end('A', 7000, -75, 600), D('G1', [3200, 300, z], [3200, 2300, z], { d: 200 }), end('B', 3125, 2300, 100), D('G2', [3600, 300, z], [3600, 2300, z], { d: 200 }), end('C', 3525, 2300, 100)]);
  const loss = (set: FlowSet): number => ((f) => f.grown!.solved.losses.find((l) => l.kind === 'straight' && f.site.parts[f.site.spots[l.node]!.part]!.name === 'T1')!.pa)(solve(site, { ...SET, ...set, rect: [0.6, 0.8] }).found);
  // 둘 다 800 × 200이 되면 입구도 그렇고, 뒤의 덕트가 그대로면 입구도 400 × 200이다
  expect([loss({ main: 1.5, tail: 1.5 }), loss({ main: 1.5, tail: 9 })]).toEqual([expect.closeTo(0.1 * rate(700, 0.12, 1.6)[2], 4), expect.closeTo(0.1 * rate(700, 0.08, 1.2)[2], 4)]);
});
it('줄을 읽는다: 단위가 붙은 풍량, 티의 두 계수, 거칠기의 mm. 갈래의 말은 다섯 언어의 본보기에서도 통한다', () => {
  expect([flowSaid('360'), flowSaid('100 L/s'), flowSaid('0.1m³/s'), flowSaid('1,000'), flowSaid('12 kg'), flowSaid('-3')].map((v) => (v === undefined ? v : Number(v.toFixed(6))))).toEqual([0.1, 0.1, 0.1, undefined, undefined, -0.000833]);
  const rows = flowRows('coef', '티 | 0.1 | 0.8\n\nVD-1 | 0,5');
  expect([rows, flowText('coef', rows as never), flowRows('coef', '엘보'), flowRows('ends', '열린 끝 | 0\n열린 끝 | 3'), flowRows('rough', '0.15'), flowRows('drop', '필터 | 1 | 2')]).toEqual([[{ what: '티', v: 0.1, side: 0.8 }, { what: 'VD-1', v: 0.5 }], '티 | 0.1 | 0.8\nVD-1 | 0.5', { line: 1, why: 'value' }, { line: 2, why: 'twice' }, [{ what: '*', v: 1.5e-4 }], { line: 1, why: 'cells' }]);
  const words = { 엘보: 'bend', 티: 'tee', 리듀서: 'trans', 댐퍼: 'damper', 디퓨저: 'end', 필터: 'filter', 플렉시블: 'flex', '열린 끝': 'open' };
  for (const code of ['en', 'de', 'ja', 'zh-CN']) {
    const book = JSON.parse(readFileSync(`site/locales/${code}.json`, 'utf8')) as Record<string, string>;
    expect([code, ...Object.keys(words).map((w) => kindSaid(book[w]!))]).toEqual([code, ...Object.values(words)]);
  }
  expect([fits('vd-1, 엘보', ['bend'], ''), fits('VD-1', [], 'AHU vd-12'), fits('엘보', ['tee'], '티'), fits('*', [], '')]).toEqual([true, true, false, true]);
  const set = { ends: [{ what: 'A', v: 0.1 }], coef: [{ what: '티', v: 0.1, side: 0.8 }], temp: 20, side: 'fan', tail: 4, skip: '폐기' } as const;
  expect([flowSetOf(JSON.parse(JSON.stringify({ ...set, press: 101325, main: -1, drop: [{ what: '', v: 3 }, 7] }))), formOf({ name: 'x', plans: [], sides: false, cuts: false, tables: ['flows'], ticks: [], sheet: null, flow: set })?.flow]).toEqual([set, set]);
});
it('마찰 계수와 지름: 층류는 64/Re, 사이는 큰 쪽, 네모의 등가 지름과 수력 지름은 다르다', () => {
  expect([frictionOf(1000, 0.001), frictionOf(3000, 0.001).zone, frictionOf(3000, 0).f >= 64 / 3000]).toEqual([{ f: 0.064, zone: 'smooth' }, 'between', true]);
  // Colebrook-White에 도로 넣으면 맞는다
  const { f } = frictionOf(1e5, 1e-3);
  expect(1 / Math.sqrt(f) + 2 * Math.log10(1e-3 / 3.7 + 2.51 / (1e5 * Math.sqrt(f)))).toBeCloseTo(0, 9);
  expect([wetOf({ form: 'rect', w: 0.4, h: 0.2 }), equalOf({ form: 'rect', w: 0.4, h: 0.2 })].map((v) => Number(v!.toFixed(4)))).toEqual([0.2667, 0.3047]);
  expect([airOf(20, 101325).rho, airOf(20, 101325).mu * 1e5].map((v) => Number(v.toFixed(3)))).toEqual([1.204, 1.821]);
});
it('주덕트인지 가지인지: 꼭 절반은 더한 차례에 흔들리지 않는 가지이고, 모르는 풍량에 따라 갈리면 작은 한계로 견준다(129차)', () => {
  /** 송풍기 0 — 1에서 2와 3으로 갈리고, 2에 끝 셋(4 · 5 · 6), 3에 끝 둘(7 · 8)이 붙은 나무 */
  const places = (...flows: (number | null)[]): string[] => {
    const ends = new Map(flows.map((q, i) => [i + 4, q]));
    const edges = [[0, 1], [1, 2], [1, 3], [2, 4], [2, 5], [2, 6], [3, 7], [3, 8]].map(([a, b], run) => ({ a: a!, b: b!, long: 1, run, size: { form: 'round' as const, w: 0.3, h: 0.3 } }));
    const net: FlowNet = { roots: [0], edges, nodes: Array.from({ length: 9 }, (_, i) => ({ part: i ? ('duct' as const) : ('root' as const), at: [i, 0, 0], of: i, ...(ends.has(i) ? { flow: ends.get(i)! } : {}) })) };
    return gaugeFlows(net, null, undefined).pieces.filter((p) => p.edge < 3).sort((a, b) => a.edge - b.edge).map((p) => p.place);
  };
  // 0.1 + 0.2와 0.3은 마지막 자리가 다르다: 어느 차례로 더해도 꼭 절반이다
  expect([places(0.1, 0.2, 0, 0.15, 0.15), places(0.3, 0, 0, 0.1, 0.2), places(0.2, 0.1, 0.001, 0.1, 0.2)]).toEqual([['main', 'leg', 'leg'], ['main', 'tail', 'leg'], ['main', 'main', 'leg']]);
  // 모르는 끝이 2의 너머에 있다: 2가 아는 것만으로 절반이면 주덕트, 모자라면 모른다. 3은 절반까지면 가지, 넘으면 모른다
  expect([places(0.1, 0.2, null, 0.1, 0.2), places(0.1, 0.1, null, 0.1, 0.2), places(null, 0.1, 0.1, 0.1, 0.1)]).toEqual([['main', 'main', 'leg'], ['main', 'either', 'either'], ['main', 'main', 'leg']]);
  expect(places(0.2, 0.2, null, 0.1, null)).toEqual(['main', 'either', 'either']);
  expect([limitAt({ main: 8, leg: 5, tail: 3 }, 'either'), limitAt({ main: 8 }, 'either'), limitAt({ leg: 5 }, 'either'), limitAt({}, 'either'), limitAt({ main: 8, leg: 5 }, 'main')]).toEqual([5, 8, 5, undefined, 8]);
});
