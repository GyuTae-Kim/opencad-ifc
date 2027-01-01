/**
 * 비계의 물량과 자리(131차 — scafbook.ts · scafgauge.ts · scafront.ts · scafjobs.ts · scafsheet.ts · scafdlg.ts): 손으로 답을 아는 둘레와 건물에서 두 줄의 길이와 칸과 높이와 수가 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 scafdesk.test.ts
 */
import { describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { LOSS_PEN } from '../../src/app/losssheet';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { type ScafSet, scafSetOf } from '../../src/app/scafbook';
import { scafIssues, scafsMade, scafTell } from '../../src/app/scafdlg';
import { evened, grown, hidden, loopsOf, type P2, runsIn, sidesOf, stretches } from '../../src/app/scafgauge';
import type { ScafsFound } from '../../src/app/scafjobs';
import type { ScafBoard } from '../../src/app/scafsheet';
import { formOf } from '../../src/app/setform';
import { Visibility } from '../../src/app/visibility';
import { opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const r3 = (v: number): number => Number(v.toFixed(3)) || 0;

describe('두 줄(손셈)', () => {
  /** 바깥 줄의 길이, 줄기마다의 칸, 기둥, 세우지 못하는 면의 길이 */
  const ask = (rings: P2[][], jog = 0.1): unknown[] => {
    const walls = sidesOf(rings.map((r) => evened(r, jog)), 1.8);
    const outline = toEnd(grown(walls, 1.2))!;
    const sides = sidesOf(loopsOf(outline), 1.8);
    const runs = runsIn(sides, toEnd(stretches(sides, 0.9)).ok, 1.8);
    return [r3(sides.reduce((s, x) => s + x.l, 0)), runs.map((r) => r.bays).sort((a, b) => a - b), runs.reduce((s, r) => s + 2 * (r.bays + (r.round ? 0 : 1)), 0), hidden(walls, 1.2, outline).map((h) => r3(h.to - h.from)).filter((v) => v > 1.2)];
  };
  const rect = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
  it('나온 귀에서는 벽보다 길고 들어간 귀에서는 짧고, 안마당은 안쪽 면에도 선다', () => {
    // 10 × 8의 둘레 36에 귀마다 1.2의 두 배. 들어간 귀 하나는 나온 귀 하나를 지운다
    expect(ask([rect(0, 0, 10, 8)])).toEqual([45.6, [5, 5, 6, 6], 52, []]);
    expect(ask([[[0, 0], [10, 0], [10, 4], [5, 4], [5, 9], [0, 9]]])).toEqual([47.6, [3, 3, 3, 4, 6, 6], 62, []]);
    // 안마당 6 × 6의 바깥 줄은 3.6 × 3.6
    expect(ask([rect(0, 0, 14, 14), [[4, 4], [4, 10], [10, 10], [10, 4]]])).toEqual([80, [2, 2, 2, 2, 9, 9, 9, 9], 104, []]);
  });
  it('두 줄을 놓지 못하는 홈과 두 동의 사이는 곧게 지나가고, 그 속의 면을 말한다', () => {
    expect(ask([[[0, 0], [10, 0], [10, 8], [6, 8], [6, 3], [4, 3], [4, 8], [0, 8]]])).toEqual([45.6, [5, 5, 6, 6], 52, [5, 2, 5]]);
    expect(ask([rect(0, 0, 5, 5), rect(7, 0, 5, 5)])).toEqual([43.6, [4, 4, 7, 7], 52, [5, 5]]);
    // 좁은 안마당은 네 면 모두
    expect((ask([rect(0, 0, 13, 11), [[3, 3], [3, 7.6], [5, 7.6], [5, 3]]]) as [number, number[], number, number[]])[3].sort()).toEqual([2, 2, 4.6, 4.6]);
  });
  it('꼭 나누어떨어지는 길이는 좌표의 반올림으로 한 칸 늘지 않고, 서지 못하는 데에 잘리고 남은 몇 cm에는 세우지 않는다', () => {
    // 귀의 0.6씩을 빼면 9.0 = 6 × 1.5
    const bays = (w: number): number[] => ((sides) => runsIn(sides, toEnd(stretches(sides, 0.6)).ok, 1.5).map((r) => r.bays))(sidesOf([rect(0, 0, w, 10.2)], 1.5));
    expect([bays(10.2), bays(10.2002), bays(10.21)]).toEqual([[6, 6, 6, 6], [6, 6, 6, 6], [7, 6, 7, 6]]);
    const sides = sidesOf([rect(0, 0, 9, 9)], 1.5);
    const left = (cuts: [number, number][]): number[] => toEnd(stretches(sides, 0.6, function* (s) { return s === sides[0] ? cuts : []; })).ok.filter((x) => x.side === 0).map((x) => r3(x.to - x.from));
    expect([left([[0, 4], [4.06, 9]]), left([[0, 4], [4.2, 9]])]).toEqual([[], [0.2]]);
  });
  it('얕은 들쭉날쭉은 가장 나온 줄로 펴고, 톱니가 줄줄이 밀려 나가지 않고, 둥근 벽은 면 하나다', () => {
    const post = (d: number): P2[] => [[0, 0], [2, 0], [2, 0 - d], [2.5, 0 - d], [2.5, 0], [10, 0], [10, 8], [0, 8]];
    expect([ask([post(0.1)])[0], ask([post(0.2)])[0], ask([post(0.2)], 0.25)]).toEqual([45.8, 46, [46, [5, 5, 6, 6], 52, []]]);
    const saw = evened([...Array.from({ length: 10 }, (_, i): P2[] => [[i * 2, -0.08 * i], [i * 2 + 2, -0.08 * i]]).flat(), [20, 8], [0, 8]], 0.1);
    expect(saw.reduce((m, p) => Math.min(m, p[1]), 0)).toBeCloseTo(-0.72, 6);
    const round = Array.from({ length: 72 }, (_, i): P2 => [5 * Math.cos((i * Math.PI) / 36), 5 * Math.sin((i * Math.PI) / 36)]);
    // 72각형의 둘레 2 × 72 × tan(2.5°) × (5 cos 2.5° + 1.2) = 38.951
    expect(ask([round])).toEqual([38.951, [22], 44, []]);
  });
});

const SET: ScafSet = { gap: 0.3, deep: 0.9, bay: 1.8, lift: 1.9, above: 1, tieX: 3.6, tieY: 3.8, plank: 2, ground: 0 };
const STOREYS = [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }, { name: '지붕', z: 6000 }, { name: '옥상', z: 9000 }];
const slab = (storey: number, x0: number, y0: number, x1: number, y1: number): ThermItem => ({ cls: 'SLAB', storey, ring: box(x0, y0, x1 - x0, y1 - y0), z: -200, h: 200 });
const walls = (storey: number, x0: number, y0: number, x1: number, y1: number, h = 2800): ThermItem[] => [box(x0, y0, x1 - x0, 200), box(x0, y1 - 200, x1 - x0, 200), box(x0, y0 + 200, 200, y1 - y0 - 400), box(x1 - 200, y0 + 200, 200, y1 - y0 - 400)].map((ring): ThermItem => ({ cls: 'WALL', storey, ring, h }));
const house = (w = 10_000): ThermItem[] => [slab(0, 0, 0, w, 8000), ...walls(0, 0, 0, w, 8000), slab(1, 0, 0, w, 8000), ...walls(1, 0, 0, w, 8000), slab(2, 0, 0, w, 8000)];
type Solve = (set?: ScafSet) => Promise<{ f: ScafsFound; board: ScafBoard }>;
async function house3d(items: ThermItem[], opts: ThermOpts = {}): Promise<{ solve: Solve; host: CutHost; counted: Counted; done: () => void }> {
  const o = await opened(thermIfc({ storeys: STOREYS, items }, opts));
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  const solve: Solve = async (set = SET) => {
    counted.scafSet = set;
    const f = (await counted.scaffolds(no))!;
    const made = scafsMade(f, o.index);
    return { f, board: 'why' in made ? (null as never) : made.board };
  };
  return { solve, host, counted, done: () => o.c.dispose() };
}
const topsOf = (f: ScafsFound): number[] => [...new Set(f.runs.flatMap((r) => r.bays.map((b) => r3(b.top - b.low))))].sort((a, b) => a - b);

describe('파일에서', () => {
  it('네모 건물의 길이 · 넓이 · 기둥 · 띠장 · 발판 · 묶음, 세우지 않을 면, 넣지 않은 값', async () => {
    const items = house();
    items[1] = { ...items[1]!, holes: [{ cls: 'DOOR', ring: box(1000, 0, 1200, 200), z: 0, h: 2100 }, { cls: 'WINDOW', ring: box(2600, 0, 7000, 200), z: 2300, h: 400 }] };
    const { solve, host, counted, done } = await house3d(items);
    const { f, board } = await solve();
    // 높이 6 + 1은 1.9 m 네 단. 띠장 (45.6 + 38.4) × 4, 발판은 맨 위부터 두 단마다 두 층
    expect(Object.fromEntries(Object.entries(f.sum).map(([k, v]) => [k, r3(v)]))).toEqual({ outer: 45.6, inner: 38.4, area: 319.2, posts: 52, postLong: 395.2, ledgers: 208, ledgerLong: 336, transoms: 104, planks: 44, plankArea: 75.6, ties: 32 });
    expect([f.gaps.map((g) => [g.kind, r3(g.wide), g.frames]), f.lost, f.aways, f.runs.flatMap((r) => r.ties.map((t) => t.kind)).filter((k) => k !== 'wall').length]).toEqual([[['door', 1.2, 1]], [], [], 0]);
    expect(scafTell(board)).toEqual(['문이나 트인 데의 앞에 기둥이 서는 곳이 1곳 있습니다.']);
    // 2.375 m마다 묶으면 첫 단이 창의 높이(2.3 ~ 2.7 m)에 걸린다
    const low = await solve({ ...SET, lift: 2.375, tieY: 2.4 });
    expect([low.f.runs.flatMap((r) => r.ties.filter((t) => t.kind === 'pane')).length > 0, scafIssues(low.board, new Map()).map((i) => i.title)]).toEqual([true, ['비계 · 문의 앞에 기둥이 섬 · 면 1', '비계 · 묶지 못하는 자리 · 면 1']]);
    const tables = board.tables();
    expect([tables.every((t) => t.rows.every((r) => r.length === t.heads.length)), board.csv().every((r, _, l) => r.length === l[0]!.length), tables.map((t) => t.mark)]).toEqual([true, true, ['면마다의 비계', '모두 더한 것', '드나드는 데에서 비울 폭', '넣은 값']]);
    const page = toEnd(board.lay(LOSS_PEN, { w: 200, h: 160 }))!;
    const texts = page.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect(['면 1', '비계의 평면 · 땅 위', '면 1 펼친 입면', '+7.6', '10.6 m (6 × 1.77)'].filter((w) => !texts.includes(w))).toEqual([]);
    // 기둥 52, 장선 104와 띠장 176(귀의 것은 긋지 않는다)
    expect(board.wires(board.faces)!.positions.length / 6).toBe(52 + 104 + 176);
    const off = await solve({ ...SET, off: [[5, 0, 0]] });
    expect([off.f.faces.map((x) => x.off), r3(off.f.sum.outer), off.f.sum.posts]).toEqual([[true, false, false, false], r3(12.4 + 2 * 9.5), 38]);
    expect((await solve({ gap: 0.3, deep: 0.9, lift: 1.9 })).f.missing).toEqual(['bay', 'above', 'ground']);
    // 앞 판: 폭이 1 m 좁다
    await solve();
    const past = await house3d(house(9000));
    const got = (await compareTable('scaffolds', host, counted, { counted: past.counted, host: past.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, host.index.lengthUnit, no))!;
    past.done();
    done();
    expect(JSON.stringify(got)).toContain('43.6 m');
  });
  it('물러난 층: 턱이 넓으면 지붕에 서고, 좁으면 밑의 비계가 대신 오르고, 1.3 m 파라펫이 서 있어도 지붕인 줄 안다', async () => {
    const up = (by: number, more: ThermItem[] = []): ThermItem[] => [...house(), ...walls(2, by, by, 10_000 - by, 8000 - by), slab(3, by, by, 10_000 - by, 8000 - by), ...more];
    const wide = await house3d(up(2000, walls(2, 0, 0, 10_000, 8000, 1300)));
    const a = (await wide.solve()).f;
    wide.done();
    expect([a.levels.map((l) => l.ground), r3(a.sum.outer), topsOf(a), a.lost]).toEqual([[true, false], r3(45.6 + 29.6), [3, 7.3], []]);
    const slim = await house3d(up(1000));
    const b = (await slim.solve()).f;
    slim.done();
    expect([b.faces.length, r3(b.sum.outer), topsOf(b), b.aways.map((x) => [x.floor.name, r3(x.far!)])]).toEqual([4, 45.6, [9], Array.from({ length: 4 }, () => ['지붕', 1.3])]);
  });
  it('두 동의 좁은 사이에서 잘린 줄이 건물의 모서리를 지나도 그 허공을 드나드는 데라고 하지 않고, 정말로 밑이 트인 데는 말한다', async () => {
    const at = async (items: ThermItem[]): Promise<ScafsFound> => {
      const { solve, done } = await house3d(items);
      const { f } = await solve();
      done();
      return f;
    };
    const open = (f: ScafsFound): number[] => f.gaps.filter((g) => g.kind === 'open').map((g) => r3(g.wide));
    const two = await at([...house(), ...walls(0, 12_000, 0, 16_000, 8000), slab(1, 12_000, 0, 16_000, 8000)]);
    expect([two.lost.map((l) => l.why), open(two)]).toEqual([['narrow', 'narrow'], []]);
    // 1층의 벽이 3.5 m 물러나고 위층은 그대로 나와 있다: 앞 10 m와 양옆 3.5 m
    const over = await at([slab(0, 0, 0, 10_000, 8000), ...walls(0, 0, 3500, 10_000, 8000), slab(1, 0, 0, 10_000, 8000), ...walls(1, 0, 0, 10_000, 8000), slab(2, 0, 0, 10_000, 8000)]);
    expect(open(over).sort((a, b) => b - a)).toEqual([10, 3.5, 3.5]);
  });
  it('발코니는 비켜 가고 그 위의 벽까지 오르며, 너무 깊으면 세우지 못하는 면이다', async () => {
    const at = async (deep: number): Promise<ScafsFound> => {
      const { solve, done } = await house3d([...house(), slab(1, 3000, 0 - deep, 7000, 0)]);
      const { f } = await solve();
      done();
      return f;
    };
    const [near, far] = [await at(1500), await at(2600)];
    expect([r3(near.sum.outer), near.lost, topsOf(near), [...new Set(near.runs.flatMap((r) => r.bays.map((b) => r3(b.far ?? 0))))].sort()]).toEqual([48.6, [], [6], [0, 1.5]]);
    expect([far.lost.map((l) => [l.why, r3(l.long), r3(l.top)]), topsOf(far)]).toEqual([[['footing', 4, 6]], [3, 6]]);
  });
  it('기운 땅에서는 가장 낮은 땅에서 재고, 두께 있는 대지의 밑면은 땅이 아니고, 땅속의 지하층은 보지 않고, 돌린 피트 파일에서도 같다', async () => {
    const land: ThermItem = { cls: 'GEOGRAPHICELEMENT', storey: 0, ring: [], side: { ring: [[-20_000, -9000], [30_000, -9000], [30_000, 0], [-20_000, -5000]], from: -20_000, to: 30_000 } };
    const cellar = walls(0, -1000, -1000, 11_000, 9000, 1500).map((w) => ({ ...w, z: -6000 }));
    for (const opts of [{}, { unit: 'ft', turn: 31, at: [2e8, 5e8, 30_000] }] as ThermOpts[]) {
      const { solve, done } = await house3d([...house(), land, ...cellar], opts);
      const { ground: _, ...set } = SET;
      const { f } = await solve(set);
      done();
      // 땅 z = −3 + x ÷ 10. 바깥 줄의 왼쪽 끝(x −1.2)에서 −3.12, 오른쪽 면의 안쪽 줄(10.3)에서 −1.97
      const lows = f.faces.map((x) => r3(x.low + f.site.zero * -1)).sort((a, b) => a - b);
      const base = opts.at ? 30 : 0;
      expect([f.faces.length, r3(f.sum.outer), lows[0]! - base, lows.at(-1)! - base].map(r3)).toEqual([4, 45.6, -3.12, -1.97]);
    }
  });
});
it('기억하는 값: 꼴이 아닌 것은 버리고, 떨어지는 거리와 더 올라가는 높이는 0이어도 되고, 묶음의 틀에 담긴다', () => {
  const off: [number, number, number][] = [[1, 2, 3]];
  const set: ScafSet = { ...SET, gap: 0, above: 0, jog: 0.2, skip: '담장', off };
  expect([scafSetOf(JSON.parse(JSON.stringify(set))), formOf({ name: 'x', plans: [], sides: false, cuts: false, tables: ['scaffolds'], ticks: [], sheet: null, scaffold: set })?.scaffold]).toEqual([set, set]);
  expect(scafSetOf({ gap: -1, deep: 0, bay: 99, lift: '2', above: 1, plank: 1.5, skip: '  ', off: [[1, 2], off[0]], ground: -3 })).toEqual({ above: 1, off, ground: -3 });
});
