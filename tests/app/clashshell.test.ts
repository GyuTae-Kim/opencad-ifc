/**
 * 판이 얇은 속 빈 덕트가 겹친 것을 「겹친 곳」에서 찾기(49차, 51차에 넓힘 — clash.ts, passgeom.ts sunk). 답은 크기와 자리가 같고 속이 찬 관으로 아는 것이다: 벽을 뚫거나 벽 속에서 끝나면
 * 깊이가 같아야 하고, 구멍을 지나거나 벽 앞에서 멈추면 나오지 않아야 한다. 하나씩의 셈과 이음쇠는 shellcap.test.ts
 * 판이 두꺼운 것도 같은 깊이로 나오고, 살의 두께로 적던 앱의 CSV와 견줘도 달라진 것이 아니며, 가까운 곳에서도 겹친 것으로 센다(52차)
 */
import { describe, expect, it, vi } from 'vitest';
import { clashCsv, inTurns, type ClashResult } from '../../src/app/clash';
import { runPasses } from '../../src/app/pass';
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
  it('벽을 뚫거나 끝이 벽 속에 있으면 속이 찬 것으로 보고 잰 깊이로 나오고, 구멍을 지나거나 벽 앞에서 멈추면 나오지 않는다', async () => {
    const r = await within([
      wall({ cuts: [{ g: 520, at: [2700, -50, 800], size: [600, 300, 400] }] }),
      duct(RUN),
      duct({ ...RUN, g: 31, x: 3000 }),
      duct({ ...RUN, g: 32, x: 4500, to: 20 }),
      duct({ ...RUN, g: 33, x: 6000, round: true, w: 160 }),
      duct({ ...RUN, g: 34, x: 7500, to: -120 }),
    ]);
    expect(pairs(r)).toEqual(new Map([['덕트30 ↔ 벽', 200], ['덕트33 ↔ 벽', 158], ['덕트32 ↔ 벽', 120]]));
    // 1은 49차부터 찾은 것, 2는 51차부터 찾은 것
    expect(Array.from({ length: r.count }, (_, i) => r.row(i)).map((x) => [x.kind, x.shell, x.why])).toEqual([['cross', 1, 0], ['cross', 1, 0], ['cross', 2, 0]]);
  });

  it('판의 두께와 상관없이 속이 찬 것의 깊이를 적고, 판끼리만 잰 깊이도 함께 준다. 최소 깊이는 속이 찬 것의 깊이로 가른다', async () => {
    const parts = [wall(), duct({ ...RUN, wall: 4 }), duct({ ...RUN, g: 31, x: 3000, wall: 2 }), duct({ ...RUN, g: 32, x: 5000, wall: 12, to: 20 })];
    const [one, two, three] = ['덕트30 ↔ 벽', '덕트31 ↔ 벽', '덕트32 ↔ 벽'];
    const raw = (r: ClashResult): Map<string, number> => pairs({ ...r, row: (i) => ({ ...r.row(i), depth: r.row(i).raw! }) });
    // 네모 덕트의 모서리에는 판의 두께보다 1.17배 큰 공이 든다. 판끼리만 재면 최소 깊이에 따라 판의 두께이거나 속이 찬 것의 깊이였다
    for (const [least, was] of [[0.003, [4.7, 200, 14.1]], [0.001, [4.7, 2.3, 14.1]], [0.01, [200, 200, 14.1]], [0.05, [200, 200, 120]]] as const) {
      const r = await within(parts, least);
      expect(pairs(r)).toEqual(new Map([[one, 200], [two, 200], [three, 120]]));
      expect(raw(r)).toEqual(new Map([[one, was[0]], [two, was[1]], [three, was[2]]]));
    }
    // 속이 찬 것으로 보아도 최소 깊이보다 얕으면 나오지 않는다
    expect([...pairs(await within(parts, 0.13)).keys()].sort()).toEqual([one, two]);
    expect(pairs(await within(parts, 0.22)).size).toBe(0);
    // 속이 찬 관과 설비가 아닌 속 빈 관은 있는 그대로이고, 따로 적을 깊이가 없다
    const plain = await within([wall(), duct(RUN, true), { ...duct({ ...RUN, g: 31, x: 3000, wall: 4 }), cls: 'IFCBUILDINGELEMENTPROXY' }]);
    expect([pairs(plain), Array.from({ length: plain.count }, (_, i) => plain.row(i).raw)]).toEqual([new Map([[one, 200], [two, 4.7]]), [undefined, undefined]]);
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
    // 52차: 두꺼운 판을 섞었다. 51차: 모형 열 개에서 넷으로 줄이며, 전에 나온 갈래 85가지(갈래 × 모양·벽의 두께·기운 쪽·축 둘레의 각, 판의 두께, 모형이 돈 각)를 모두 덮는 씨를 골랐다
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
        const r: Run = { ...RUN, g: 100 + i, x: 1500 + (i % 12) * 2000, z: 1000 + Math.floor(i / 12) * 1600, t, w, h, round, lean: roll(61) - 30, roll: roll(360), wall: [0.5, 0.8, 2, 4, 9][roll(5)]! };
        // 둥근 관은 다각형으로 나눈 안팎의 어긋남보다 두꺼운 판만: 더 얇으면 속이 찬 것으로 그려져 전부터 찾았다
        if (round) r.wall = [1.6, 4, 9][roll(3)]!;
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
        const want = solid.get(key);
        expect([kind, solid.has(key)]).toEqual([kind, kind !== 'holed' && kind !== 'away']);
        expect(thin.get(key), `${m} ${JSON.stringify(r)} ${kind}`).toEqual(want === undefined ? undefined : expect.closeTo(want, 0));
        compared++;
      }
    }
    expect([compared, tally]).toEqual([96, { through: 27, holed: 19, short: 15, end: 19, away: 16 }]);
  });

  it('설비끼리 겹친 것도 속이 찬 것과 같은 깊이로 나오고, 맞닿거나 속을 지나거나 이음 고리를 끼운 것은 나오지 않는다', async () => {
    /** 덕트 하나에 겹친 것들. 가로 덕트(x축)의 높이마다 하나씩이고, 뒤 파일의 것이 먼저 오는 짝도 함께 본다 */
    const main = (z: number, g: number): Run => ({ ...RUN, g, x: 5000, z, t: 0, w: 400, h: 250, lean: 90, roll: 0, from: -4000, to: 4000 });
    const cross = (g: number, z: number, o: Partial<Run>): Run => ({ ...RUN, g, x: 5000, z, t: 0, w: 200, h: 150, from: -1000, to: 1000, ...o });
    const model = (solid: boolean): [Part[], Part[]] => {
      const make = (r: Run): Part => duct(r, solid);
      return [
        [0, 1, 2, 3, 4, 5].map((i) => make(main(1000 + i * 1000, 50 + i))),
        [
          make(cross(60, 1000, {})),
          make(cross(61, 2100, { round: true, w: 160 })),
          // 옆판(y 200)을 20 mm 넘어 든 가지와 맞닿은 가지
          make(cross(62, 3000, { from: 180 })),
          make(cross(63, 4000, { from: 200 })),
          // 같은 크기를 이어 그리며 50 mm 포갬(축은 거꾸로), 끝에서 맞닿음
          make({ ...main(5000, 64), x: 1050, lean: 270, from: 0, to: 1000 }),
          make({ ...main(5000, 65), x: 9000, from: 0, to: 1000 }),
          ...(solid ? [] : [make({ ...main(6000, 66), w: 200, h: 100 }), make({ ...main(6000, 67), w: 401.6, h: 251.6, from: -50, to: 50 })]),
        ],
      ];
    };
    const [thin, solid] = [await find(await sources(...model(false).map((p) => file(p)))), await find(await sources(...model(true).map((p) => file(p))))];
    expect(pairs(thin)).toEqual(pairs(solid));
    // 둥근 것은 높이로 105 mm 겹쳤고, 다각형으로 그린 만큼 조금 작다
    expect([...pairs(thin)]).toEqual([['덕트50 ↔ 덕트60', 150], ['덕트51 ↔ 덕트61', 104.3], ['덕트54 ↔ 덕트64', 50], ['덕트52 ↔ 덕트62', 20]]);
    expect(new Set(Array.from({ length: thin.count }, (_, i) => thin.row(i).shell))).toEqual(new Set([2]));
    // 파일의 차례를 바꾸어도 같다
    const [a, b] = model(false);
    expect(pairs(await find(await sources(file(b), file(a))))).toEqual(pairs(thin));
  });

  it('얇은 덕트도 「겹친 곳」의 짝마다 「관통 자리」에 줄이 하나 있거나 까닭별 수에 든다', async () => {
    const files = await sources(file([
      wall(),
      duct(RUN),
      duct({ ...RUN, g: 31, x: 2000, to: 20 }),
      duct({ ...RUN, g: 32, x: 3000, to: -100 }),
      duct({ ...RUN, g: 33, x: 5000, z: 2000, lean: 90, from: -900, to: 900, w: 100, h: 100 }),
      duct({ ...RUN, g: 34, x: 7000, z: 3100 }),
      duct({ ...RUN, g: 35, x: 8000, lean: 180, to: 20 }),
      duct({ ...RUN, g: 36, x: 5000, z: 1000, t: -400, lean: 90, from: -900, to: 900 }),
    ]));
    const r = (await runPasses(files, { files: 'within', classes: ['', ''] }, () => undefined, () => false))!;
    // 끝이 앞에서 든 것과 뒤에서 든 것, 나란히 묻힌 것, 윗변에 걸친 것. 앞면에 맞닿은 둘은 어디에도 없다
    expect([r.list.length, r.missed]).toEqual([1, { end: 2, along: 1, edge: 1 }]);
    expect(pairs(await find(files))).toEqual(new Map([['덕트30 ↔ 벽', 200], ['덕트31 ↔ 벽', 120], ['덕트35 ↔ 벽', 120], ['덕트33 ↔ 벽', 100], ['덕트34 ↔ 벽', 25]]));
  });

  /** 결과의 요소 이름에 적힌 번호를 GlobalId로 하여 앞 CSV와 견준다 */
  const compare = async (r: ClashResult, csv: string): Promise<Diff> => {
    const guids = new Map<number, string>();
    for (let e = 0; e < r.id.length; e++) {
      const { tree } = r.files[r.file[e]!]!;
      const name = tree.t.names[tree.nodeOf(r.id[e]!)]!;
      guids.set(e, name === '벽' ? G(20) : G(Number(/\d+/.exec(name)![0])));
    }
    return (await inTurns(comparePast(r, finish(readPast('앞.csv', utf8(csv))) as Past, guids, new Set(), () => 'cross', () => false), () => undefined, () => false))!;
  };
  const save = (r: ClashResult, t: object | undefined): Promise<string> => clashCsv(r, Array.from({ length: r.count }, (_, i) => i), [0, 0, 0], (s) => s, t);
  const termsNow = (r: ClashResult): object => termsOf(r, { only: null, usual: false, unseen: false });
  /** 51차까지의 앱이 저장했을 CSV: 살의 두께로 적은 깊이와 그때의 조건. t로 조건을 바꾼다 */
  const aged = (r: ClashResult, t: object = { shell: 2 }): Promise<string> => save({ ...r, row: (i) => ({ ...r.row(i), depth: r.row(i).raw ?? r.row(i).depth }) }, { ...termsNow(r), ...t });
  const two = async (parts: Part[], ask: object = {}): Promise<ClashResult> => find(await sources(file([wall()]), file(parts)), ask);

  it('이렇게 겹친 것을 찾기 전 앱의 CSV와 견주면 새로 생긴 것이라 하지 않고 까닭을 적으며, 지금의 CSV부터는 풀림과 새로 생김을 가린다', async () => {
    const [was, now] = [await two([duct({ ...RUN, wall: 4 })]), await two([duct({ ...RUN, wall: 4 }), duct({ ...RUN, g: 31, x: 3000 }), duct({ ...RUN, g: 32, x: 5000, to: 20 })])];
    expect(termsNow(was)).toMatchObject({ shell: 3 });
    const why = '앞의 앱은 판이 얇은 설비가 이렇게 겹친 것을 찾지 못했습니다. 그때도 겹쳤을 수 있습니다.';
    // 48차 앱의 조건에는 이 표시가 없고, 45차 앞의 CSV에는 조건이 없다. 49·50차의 앱은 벽을 다 지난 것만 찾았다
    for (const [t, fresh, unsure] of [[{ shell: undefined }, 0, 2], [null, 0, 2], [{ shell: true }, 1, 1], [{ shell: 2 }, 2, 0]] as const) {
      const d = await compare(now, t ? await aged(was, t) : await save({ ...was, row: (i) => ({ ...was.row(i), depth: was.row(i).raw! }) }, undefined));
      expect([d.groups.new.length, d.groups.same.length, d.groups.unsure.map((k) => REASONS[d.now[k]!])]).toEqual([fresh, 1, Array(unsure).fill(why)]);
    }
    const d = await compare(now, await save(was, termsNow(was)));
    expect([d.groups.new.length, d.groups.same.length, d.groups.unsure]).toEqual([2, 1, []]);
    const back = await compare(was, await save(now, termsNow(now)));
    expect([back.groups.removed.length, back.groups.same.length]).toEqual([2, 1]);
  });

  it('깊이를 살의 두께로 적던 앱의 CSV는 그때의 셈으로 견주고, 그때의 셈을 알 수 없으면 달라졌다고 하지 않는다', async () => {
    const [skin, unknown] = ['앞의 앱은 속이 빈 설비의 깊이를 살의 두께로 적기도 해서, 그때처럼 재어 견줬습니다.', '앞의 앱은 속이 빈 설비의 깊이를 살의 두께로 적기도 해서, 달라졌는지 알 수 없습니다.'];
    const parts = (o: Partial<Run>): Part[] => [duct({ ...RUN, wall: 4, ...o }), duct({ ...RUN, g: 31, x: 3000, wall: 9 }), duct({ ...RUN, g: 32, x: 5000 }), duct({ ...RUN, g: 33, x: 7000 }, true)];
    const was = await two(parts({}));
    const look = (d: Diff): object => Object.fromEntries((['moved', 'same', 'unsure'] as const).map((g) => [g, d.groups[g].map((i) => REASONS[d.now[i]!]!).sort()]));
    // 달라진 것이 없으면 모두 그대로다. 얇은 덕트와 속이 찬 관은 두 셈이 같아 까닭이 없다
    const same = await compare(was, await aged(was));
    expect([look(same), same.notes]).toEqual([{ moved: [], same: ['', '', skin, skin], unsure: [] }, ['앞의 앱은 속이 빈 설비의 깊이를 살의 두께로 적기도 했습니다. 그런 짝 2개는 그때처럼 재어 견줬습니다.']]);
    // 살이 4 mm에서 9 mm가 되었다: 그때처럼 재도 다르다
    expect(look(await compare(await two(parts({ wall: 9 })), await aged(was)))).toEqual({ moved: [skin], same: ['', '', skin], unsure: [] });
    // 앞의 최소 깊이가 달라(10 mm) 그때는 속이 찬 것으로 적은 것과, 끝이 물러나 두 셈의 어느 쪽과도 다른 것
    const ten = await two(parts({ to: 20 }), { least: 0.01 });
    expect(look(await compare(ten, await aged(ten)))).toEqual({ moved: [], same: ['', '', '', skin], unsure: [] });
    expect(look(await compare(was, await aged(ten)))).toEqual({ moved: [], same: ['', '', skin], unsure: [unknown] });
    // 속이 찬 관이 살 9 mm인 관이 되면 지금의 깊이는 같아도 그때처럼 잰 것은 다르다: 까닭 없이 달라졌다고 하지 않는다
    expect(look(await compare(await two([duct({ ...RUN, wall: 9 })]), await aged(await two([duct({ ...RUN }, true)]))))).toEqual({ moved: [skin], same: [], unsure: [] });
    // 지금의 CSV부터는 달라진 만큼을 그대로 안다
    const now = await save(was, termsNow(was));
    const less = await compare(await two(parts({ to: 20 })), now);
    expect([look(less), less.notes]).toEqual([{ moved: [''], same: ['', '', ''], unsure: [] }, []]);
  });

  it('가까운 곳에서도 얇은 덕트가 겹친 것은 맞닿은 것이 아니라 겹친 짝으로 세고, 앞의 앱이 맞닿았다고 적은 것을 이제 겹쳤다고 하지 않는다', async () => {
    const parts = [duct(RUN), duct({ ...RUN, g: 31, x: 3000, to: -100 }), duct({ ...RUN, g: 32, x: 5000, to: -140 }), duct({ ...RUN, g: 33, x: 7000, wall: 4 })];
    const r = await two(parts, { gap: 0.1 });
    expect([r.over, [...r.slim], [...pairs(r)]]).toEqual([2, [1, 0], [['덕트31 ↔ 벽', -0], ['덕트32 ↔ 벽', -40]]]);
    // 앞에는 셋 모두 떨어져 있었다: 31은 그때도 맞닿았고, 30은 옛 앱이 겹친 것을 0으로 적은 것일 수 있다
    const before = await two([duct({ ...RUN, to: -100 }), parts[1]!, parts[2]!, duct({ ...RUN, g: 33, x: 7000, wall: 4, to: -100 })], { gap: 0.1 });
    const why = (d: Diff): string[] => d.groups.unsure.map((k) => REASONS[d.then[~k]!]!);
    const old = await compare(r, await save(before, { ...termsNow(before), shell: undefined }));
    expect([old.groups.lapped.length, old.groups.same.length, why(old)]).toEqual([1, 2, ['앞의 앱은 판이 얇은 설비가 이렇게 겹친 것을 찾지 못했습니다. 그때도 겹쳤을 수 있습니다.']]);
    const now = await compare(r, await save(before, termsNow(before)));
    expect([now.groups.lapped.length, now.groups.same.length, why(now)]).toEqual([2, 2, []]);
  });
});
