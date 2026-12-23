/**
 * 판이 얇은 속 빈 덕트가 벽을 뚫은 것을 「겹친 곳」에서 찾기(49차 — clash.ts, passgeom.ts shellThrough). 답은 크기와 자리가 같고 속이 찬 관으로 아는 것이다: 벽을 다 지나면 깊이가 같아야 하고,
 * 끝이 벽 속에 있거나 구멍을 지나면 나오지 않아야 한다
 */
import { describe, expect, it, vi } from 'vitest';
import { clashCsv, inTurns, type ClashResult } from '../../src/app/clash';
import { finish } from '../../src/app/clashgeom';
import { comparePast, REASONS, type Diff, type Past } from '../../src/app/clashpast';
import { readPast } from '../../src/app/pasts';
import { termsOf } from '../../src/app/terms';
import { find, sources } from './clashes';
import { file, G, utf8, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

type V3 = [number, number, number];
/** 벽(y 0 ~ t)을 지나는 관: 가운데가 x·높이 z에서 벽의 가운데를 지나고, 평면에서 lean(°)만큼 비스듬하고, 축 둘레로 roll(°) 돌았다. from·to는 벽의 가운데에서 축을 따라 잰 두 끝 */
interface Run { g: number; x: number; z: number; t: number; w: number; h: number; round: boolean; lean: number; roll: number; from: number; to: number; wall: number }
function duct(r: Run, solid = false): Part {
  const [a, b] = [(r.lean * Math.PI) / 180, (r.roll * Math.PI) / 180];
  const d: V3 = [Math.sin(a), Math.cos(a), 0];
  const u: V3 = [Math.cos(a) * Math.cos(b), -Math.sin(a) * Math.cos(b), Math.sin(b)];
  const v: V3 = [d[1] * u[2], -d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  const at = (s: number, p = 0, q = 0): V3 => [0, 1, 2].map((k) => [r.x, r.t / 2, r.z][k]! + d[k]! * s + u[k]! * p + v[k]! * q) as V3;
  const own = { g: r.g, name: `덕트${r.g}`, cls: 'IFCDUCTSEGMENT', ...(solid ? {} : { wall: r.wall }) };
  return r.round ? { ...own, at: at(r.from), round: r.w / 2, size: [r.to - r.from, 1, 1], axes: [d, u] } : { ...own, at: at(r.from, -r.w / 2, -r.h / 2), size: [r.w, r.h, r.to - r.from], axes: [u, d] };
}
const RUN: Run = { g: 30, x: 1000, z: 1000, t: 200, w: 400, h: 250, round: false, lean: 0, roll: 0, from: -800, to: 800, wall: 0.8 };
const wall = (o: Partial<Part> = {}): Part => ({ g: 20, name: '벽', at: [0, 0, 0], size: [9000, 200, 3000], ...o });
/** 짝마다 이름과 깊이(0.1 mm) */
const pairs = (r: ClashResult): Map<string, number> =>
  new Map(Array.from({ length: r.count }, (_, i) => r.row(i)).map((x) => [[x.a, x.b].map((e) => r.files[r.file[e]!]!.tree.t.names[r.files[r.file[e]!]!.tree.nodeOf(r.id[e]!)]!).sort().join(' ↔ '), Math.round(x.depth * 1e4) / 10]));
const within = async (parts: Part[], least = 0.003): Promise<ClashResult> => find(await sources(file(parts)), { least });

describe('얇은 속 빈 덕트', () => {
  it('벽을 뚫으면 속이 찬 것으로 보고 잰 깊이로 나오고, 구멍을 지나거나 끝이 벽 속에 있으면 나오지 않는다', async () => {
    const r = await within([
      wall({ cuts: [{ g: 520, at: [2700, -50, 800], size: [600, 300, 400] }] }),
      duct(RUN),
      duct({ ...RUN, g: 31, x: 3000 }),
      duct({ ...RUN, g: 32, x: 4500, to: 20 }),
      duct({ ...RUN, g: 33, x: 6000, round: true, w: 160 }),
      duct({ ...RUN, g: 34, x: 7500, to: -120 }),
    ]);
    expect(pairs(r)).toEqual(new Map([['덕트30 ↔ 벽', 200], ['덕트33 ↔ 벽', 158]]));
    expect(Array.from({ length: r.count }, (_, i) => r.row(i)).map((x) => [x.kind, x.shell, x.why])).toEqual([['cross', true, 0], ['cross', true, 0]]);
  });

  it('판이 최소 깊이보다 두꺼우면 전처럼 판의 두께를 적고, 최소 깊이를 바꾸면 그것으로 가른다', async () => {
    const parts = [wall(), duct({ ...RUN, wall: 4 }), duct({ ...RUN, g: 31, x: 3000, wall: 2 })];
    // 네모 덕트의 모서리에는 판의 두께보다 1.17배 큰 공이 든다
    expect(pairs(await within(parts))).toEqual(new Map([['덕트31 ↔ 벽', 200], ['덕트30 ↔ 벽', 4.7]]));
    expect(pairs(await within(parts, 0.001))).toEqual(new Map([['덕트30 ↔ 벽', 4.7], ['덕트31 ↔ 벽', 2.3]]));
    expect(pairs(await within(parts, 0.01))).toEqual(new Map([['덕트30 ↔ 벽', 200], ['덕트31 ↔ 벽', 200]]));
    // 속이 찬 것으로 보아도 최소 깊이보다 얕으면 나오지 않는다
    expect(pairs(await within(parts, 0.22)).size).toBe(0);
  });

  it('설비가 아닌 얇은 관, 두꺼운 관의 속에 남은 살, 얇은 널, 구멍 요청은 넣지 않는다', async () => {
    const plate: Part = { g: 40, name: '널', cls: 'IFCDUCTSEGMENT', at: [3000, -500, 900], size: [400, 1200, 1] };
    const r = await within([
      wall({ cuts: [{ g: 520, at: [5700, -50, 700], size: [600, 300, 600] }] }),
      { ...duct(RUN), cls: 'IFCBUILDINGELEMENTPROXY' },
      plate,
      // 구멍 가운데 남은 심을 두꺼운 덕트가 둘러싼다
      { g: 22, name: '심', at: [5900, 0, 900], size: [200, 200, 200] },
      duct({ ...RUN, g: 41, x: 6000, wall: 20 }),
      duct({ ...RUN, g: 42, x: 8000, z: 2000 }),
      { g: 43, name: '요청', cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at: [7600, 0, 1700], size: [800, 200, 600] },
    ]);
    expect([...pairs(r).keys()].filter((x) => !x.includes('요청 ↔') && !x.includes('↔ 요청'))).toEqual(['덕트42 ↔ 벽']);
    expect([...pairs(r).keys()].filter((x) => x.includes('덕트42') && x.includes('요청'))).toEqual([]);
  });

  it('두께·각·크기를 무작위로 정한 덕트가 속이 찬 같은 관과 같은 자리에서 같은 깊이로 나온다', async () => {
    // 51차: 모형 열 개에서 넷으로 줄이며, 전에 나온 갈래 85가지(갈래 × 모양·벽의 두께·기운 쪽·축 둘레의 각, 판의 두께, 모형이 돈 각)를 모두 덮는 씨를 골랐다
    let seed = 6628;
    const roll = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const tally = { through: 0, holed: 0, short: 0, end: 0, away: 0 };
    let compared = 0;
    for (let m = 0; m < 4; m++) {
      const t = [80, 120, 200, 300][roll(4)]!;
      const runs: Run[] = [];
      const cuts: NonNullable<Part['cuts']> = [];
      const how = new Map<number, keyof typeof tally>();
      for (let i = 0; i < 24; i++) {
        const round = roll(3) === 0;
        const w = 100 + roll(350);
        const h = round ? w : 100 + roll(250);
        const r: Run = { ...RUN, g: 100 + i, x: 1500 + (i % 12) * 2000, z: 1000 + Math.floor(i / 12) * 1600, t, w, h, round, lean: roll(61) - 30, roll: roll(360), wall: [0.5, 0.8, 1.2, 1.6, 2][roll(5)]! };
        // 둥근 관은 다각형으로 나눈 안팎의 어긋남보다 두꺼운 판만: 더 얇으면 속이 찬 것으로 그려져 전부터 찾았다
        if (round) r.wall = 1.6 + roll(3) / 10;
        const kind = (['through', 'through', 'holed', 'short', 'end', 'away'] as const)[roll(6)]!;
        const lean = Math.abs((r.lean * Math.PI) / 180);
        // 관의 겉을 담는 원으로 잡은, 면에서의 반지름
        const reach = Math.hypot(w, round ? 0 : h) / 2 / Math.cos(lean) + (t / 2) * Math.tan(lean);
        if (kind === 'holed' || kind === 'short') {
          const half = kind === 'holed' ? reach + 20 : Math.min(w, h) / 2 - 30;
          cuts.push({ g: 5000 + i, at: [r.x - half, -50, r.z - half], size: [half * 2, t + 100, half * 2] });
        }
        // 비스듬한 관의 끝면은 모서리까지 벽 속에 멈춘다
        const back = reach * Math.sin(lean) + t / 2 / Math.cos(lean);
        if (kind === 'end') r.to = (t / 2 - 5 - (Math.hypot(w, round ? 0 : h) / 2) * Math.sin(lean)) / Math.cos(lean);
        if (kind === 'away') r.to = -back - reach - 10;
        how.set(r.g, kind);
        tally[kind]++;
        runs.push(r);
      }
      const o = { spin: roll(360), move: [roll(9) * 1000, roll(9) * 1000, 0] as V3 };
      const body = wall({ size: [26000, t, 4000], cuts });
      const [thin, solid] = [pairs(await find(await sources(file([body, ...runs.map((r) => duct(r))], o)))), pairs(await find(await sources(file([body, ...runs.map((r) => duct(r, true))], o))))];
      for (const r of runs) {
        const key = `덕트${r.g} ↔ 벽`;
        const kind = how.get(r.g)!;
        const want = kind === 'end' ? undefined : solid.get(key);
        expect([kind, solid.has(key)]).toEqual([kind, kind !== 'holed' && kind !== 'away']);
        expect(thin.get(key), `${m} ${JSON.stringify(r)} ${kind}`).toEqual(want === undefined ? undefined : expect.closeTo(want, 0));
        compared++;
      }
    }
    expect([compared, tally]).toEqual([96, { through: 27, holed: 19, short: 15, end: 19, away: 16 }]);
  });

  it('48차까지의 CSV와 견주면 새로 생긴 것이라 하지 않고 까닭을 적으며, 49차의 CSV부터는 풀림과 새로 생김을 가린다', async () => {
    const compare = async (r: ClashResult, csv: string): Promise<Diff> => {
      const guids = new Map<number, string>();
      for (let e = 0; e < r.id.length; e++) guids.set(e, r.files[r.file[e]!]!.tree.t.names[r.files[r.file[e]!]!.tree.nodeOf(r.id[e]!)] === '벽' ? G(20) : G(Number(/\d+/.exec(r.files[r.file[e]!]!.tree.t.names[r.files[r.file[e]!]!.tree.nodeOf(r.id[e]!)]!)![0])));
      return (await inTurns(comparePast(r, finish(readPast('앞.csv', utf8(csv))) as Past, guids, new Set(), () => 'cross', () => false), () => undefined, () => false))!;
    };
    const two = async (parts: Part[]): Promise<ClashResult> => find(await sources(file([wall()]), file(parts)));
    const [was, now] = [await two([duct({ ...RUN, wall: 4 })]), await two([duct({ ...RUN, wall: 4 }), duct({ ...RUN, g: 31, x: 3000 })])];
    const terms = termsOf(was, { only: null, usual: false, unseen: false });
    const save = (r: ClashResult, t: object | undefined): Promise<string> => clashCsv(r, Array.from({ length: r.count }, (_, i) => i), [0, 0, 0], (s) => s, t);
    const { shell, ...old } = terms;
    expect(shell).toBe(true);
    // 48차 앱의 조건에는 이 표시가 없고, 45차 앞의 CSV에는 조건이 없다
    for (const t of [old, undefined]) {
      const d = await compare(now, await save(was, t));
      expect([d.groups.new, d.groups.same.length, d.groups.unsure.map((i) => REASONS[d.now[i]!])]).toEqual([[], 1, ['앞의 앱은 얇은 속 빈 덕트가 뚫은 것을 찾지 못했습니다. 그때도 겹쳤을 수 있습니다.']]);
    }
    const d = await compare(now, await save(was, terms));
    expect([d.groups.new.length, d.groups.same.length, d.groups.unsure]).toEqual([1, 1, []]);
    const back = await compare(was, await save(now, terms));
    expect([back.groups.removed.length, back.groups.same.length]).toEqual([1, 1]);
  });
});
