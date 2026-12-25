/**
 * 굽거나 꺾인 벽의 어느 켜와 얼마나 겹쳤고 어느 켜들을 지나는지(66차) — 진짜 모델 워커로.
 * 답은 손셈이거나, 기준선을 옮긴 선으로 만든 켜의 평면 꼴과 각재의 단면이 겹친 넓이 × 높이다(bendcases.ts — 앱의 셈을 쓰지 않는다)
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ASKEW, CrossedLayers, type Crossing } from '../../src/app/laplayers';
import { hasVolume, lapText, partsLine, type LayerText, type PairLap, type PartLap } from '../../src/app/laptext';
import { CUT_WHY } from '../../src/app/layersplit';
import { bendCase, bendScene, facets, lapDiffers } from '../worker/bendcases';
import { random } from '../worker/layercases';
import { opened, solidIfc, type El, type Mat } from '../worker/solidifc';
import { measureAll, openAll, type Opened } from './layermeasure';

const text = (s: LayerText[] | string | null): string => partsLine(s, (t) => t);
const say = (l: PairLap): string => {
  if (!hasVolume(l)) return '비움';
  const { size, sides } = lapText(l);
  return [size, ...sides.map(text)].join(' | ');
};
let open: Opened | null = null;
afterEach(() => {
  open?.close();
  open = null;
});

const TWO: Mat = { layers: [['콘크리트', 150], ['단열재', 50]], use: [2, 1, 0] };
/** 바깥 면이 (0, 0) → (3000, 0) → (3000, 2000)인 ㄴ자 벽. 콘크리트가 바깥 150 */
const ELL: Omit<El, 'g'> = { items: [{ poly: [[0, 0], [3000, 0], [3000, 2000], [2800, 2000], [2800, 200], [0, 200]], h: 2400 }], line: [[0, 0], [3000, 0], [3000, 2000]], mat: TWO };
/** 가운데가 (0, 0)이고 바깥 반지름이 5000인 사분원 벽 */
const ROUND: Omit<El, 'g'> = { items: [{ plan: [{ arc: [0, 0, 5000, 0, 90] }, [[0, 5000], [0, 4800]], { arc: [0, 0, 4800, 90, 0] }, [[4800, 0], [5000, 0]]], h: 2400 }], axis: [{ arc: [0, 0, 5000, 0, 90] }], mat: TWO };
/** 같은 벽을 바깥 24, 안쪽 18의 평면으로 따로 나눠 적은 것(68차) */
const FACETS: Omit<El, 'g'> = { ...ROUND, items: [{ poly: [[5000, 24, 0], [4800, 18, 1]].flatMap(([r, n, back]) => Array.from({ length: n! + 1 }, (_, k): [number, number] => { const t = ((back ? n! - k : k) * Math.PI) / 2 / n!; return [r! * Math.cos(t), r! * Math.sin(t)]; })), h: 2400 }] };
const box = (at: [number, number, number], size: [number, number, number], mat?: Mat): Omit<El, 'g'> => ({ cls: 'IFCBUILDINGELEMENTPROXY', items: [{ box: size }], at, ...(mat ? { mat } : {}) });

describe('겹친 켜', () => {
  it('ㄴ자 벽과 굽은 벽에서 켜마다의 몫(손셈)', async () => {
    const rows: [string, Omit<El, 'g'>, Omit<El, 'g'>, string][] = [
      ['첫 다리를 다 지난 덕트', ELL, box([1000, -100, 1000], [400, 400, 300]), '24 L | 콘크리트 150 mm 18 L · 단열재 50 mm 6 L | '],
      ['둘째 다리의 단열재에서 끝난 관: 켜는 x로 쌓인다', ELL, box([2500, 1000, 1000], [325, 100, 100]), '0.25 L | 단열재 50 mm 0.25 L | '],
      ['둘째 다리의 콘크리트 속에서 끝난 관', ELL, box([2500, 1000, 1000], [400, 100, 100]), '1 L | 콘크리트 150 mm 0.5 L · 단열재 50 mm 0.5 L | '],
      // 귀에 선 400 × 400 기둥: 콘크리트 (0.4 + 0.25) × 0.15, 단열재 (0.25 + 0.2) × 0.05 = 0.0225, 나머지 0.2 × 0.2는 벽 밖
      ['귀에 선 기둥', ELL, box([2600, 0, 0], [400, 400, 2400]), '288 L | 콘크리트 150 mm 234 L · 단열재 50 mm 54 L | '],
      ['양쪽이 모두 꺾인 벽: 같은 벽 둘', ELL, ELL, '2304 L | 콘크리트 150 mm 1746 L · 단열재 50 mm 558 L | 콘크리트 150 mm 1746 L · 단열재 50 mm 558 L'],
      ['곧은 켜 벽과 만난 다리', ELL, { ...box([1000, -500, 0], [100, 1000, 2400]), items: [{ box: [100, 1000, 2400] }], cls: 'IFCWALL', turn: 0, mat: '석고보드' }, '48 L | 콘크리트 150 mm 36 L · 단열재 50 mm 12 L | '],
      // 바닥의 넓이는 두 부채꼴 다각형의 차 (300 sin 3.75° − 207.36 sin 5°) = 1.5483 m². 콘크리트는 (5² − 4.85²) ÷ (5² − 4.8²) = 75.38%
      ['안팎을 따로 나눈 굽은 벽 둘', FACETS, FACETS, '3716 L | 콘크리트 150 mm 2801 L · 단열재 50 mm 915 L | 콘크리트 150 mm 2801 L · 단열재 50 mm 915 L'],
      // y = 150에서 바깥 토막은 x = 5000 − 150 tan 1.875°, 안쪽은 4800 − 150 tan 2.5°: 두께 201.64에 100 × 100, 콘크리트 1.512와 단열재 0.504(끝자리의 어긋남은 큰 켜가 진다)
      ['안팎을 따로 나눈 굽은 벽을 다 지난 관', FACETS, box([4700, 100, 1000], [400, 100, 100]), '2.02 L | 콘크리트 150 mm 1.52 L · 단열재 50 mm 0.5 L | '],
    ];
    open = await openAll([{ els: rows.flatMap(([, a, b], i) => [a, b].map((e, k): El => ({ ...e, g: i * 2 + k + 1, at: [e.at?.[0] ?? 0, (e.at?.[1] ?? 0) + i * 9000, e.at?.[2] ?? 0] }))) }]);
    const got = await measureAll(open, rows.map((_, i) => ({ a: i * 2, b: i * 2 + 1 })));
    expect(got.map((l, i) => `${rows[i]![0]}: ${say(l)}`)).toEqual(rows.map(([name, , , want]) => `${name}: ${want}`));
  });

  it('무작위 벽 16개와 각재 64개: 켜마다의 부피가 따로 셈한 답과 같다', async () => {
    const r = random(662);
    const kinds = new Set<string>();
    const bad: string[] = [];
    let some = 0;
    for (let i = 0; i < 16; i++) {
      const s = bendScene(r);
      open = await openAll([{ els: s.els.map((e, k) => ({ ...e, g: k + 1 })), opts: { unit: i % 2 ? 'ft' : 'mm' } }]);
      // 벽이 짝의 뒤쪽일 때도 본다
      const got = await measureAll(open, s.want.map((_, k) => (i % 3 ? { a: 0, b: k + 1 } : { a: k + 1, b: 0 })));
      open.close();
      open = null;
      got.forEach((g, k) => {
        const side = g.sides[i % 3 ? 0 : 1];
        kinds.add(s.want[k]!.kind);
        if (hasVolume(g) && g.volume > 0) some++;
        const d = !hasVolume(g) || !Array.isArray(side) ? `비움 ${JSON.stringify(g)}` : lapDiffers(s.want[k]!, g.volume, side as PartLap[]);
        if (d) bad.push(`${i} ${s.c.kinds.join('/')} ${s.want[k]!.kind}: ${d}`);
      });
    }
    expect(bad).toEqual([]);
    expect([some > 55, kinds.size]).toEqual([true, 8]);
  });

  it('같은 벽 둘이 통째로 겹치면 켜마다 그 켜의 부피다: 끝 면과 온 바퀴의 이음매도 어긋나지 않는다', async () => {
    const r = random(663);
    const kinds: string[] = [];
    const bad: string[] = [];
    while (kinds.length < 5) {
      const c = bendCase(r);
      // 온 바퀴 둘과 그 밖의 셋. 재질의 이름은 켜마다 다르게 한다. 온 바퀴는 24각으로 적는다: 원으로 적으면 128토막이라 세모가 천 개인데, 이음매는 토막의 수와 상관없이 하나다(88차)
      const ring = c.wall.closed ? '온 바퀴' : '끝이 있음';
      if (c.first === null || kinds.filter((k) => k === ring).length === (c.wall.closed ? 2 : 3)) continue;
      kinds.push(ring);
      const wall: Omit<El, 'g'> = { ...c.el, ...(c.wall.closed ? { items: facets(c.wall, () => Array.from({ length: 23 }, (_, i) => (i + 1) / 24)) } : {}), mat: { ...(c.el.mat as { use: [2, 1, number] }), layers: c.layers.map(([, t], k): [string, number] => [`켜${k}`, t]) } };
      open = await openAll([{ els: [{ g: 1, ...wall }, { g: 2, ...wall }] }]);
      const [q] = await open.files[0]!.client.measure(open.id.slice(0, 1));
      const [l] = await measureAll(open, [{ a: 0, b: 1 }]);
      open.close();
      open = null;
      const want = q!.split!.shares!.filter((s) => s.volume);
      const whole = want.reduce((t, s) => t + s.volume, 0);
      for (const side of l!.sides) {
        const got = side as PartLap[];
        if (got.length !== want.length || got.some((p, k) => p.name !== want[k]!.name || Math.abs(p.volume - want[k]!.volume) > 1e-5 * whole)) bad.push(`${c.kinds.join('/')}: ${JSON.stringify(side)} ≠ ${JSON.stringify(want)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('「나눈 재질」 일람표에서 꺾인 벽의 켜가 든 줄에 겹친 부피를 적는다', async () => {
    // 귀에 선 콘크리트 기둥: 콘크리트 켜와 234 L(같은 줄), 단열재 켜와 54 L(줄 사이)
    const c = await opened(solidIfc([{ g: 1, ...ELL }, { g: 2, ...box([2600, 0, 0], [400, 400, 2400], '콘크리트') }]));
    const table = await c.schedule({ filter: { k: 'tree', spatial: false }, groupBy: [{ material: 'part' }], columns: [], sum: [{ shape: 'volume' }] });
    const { ids, ...members } = table.members!;
    const o = await c.overlap(ids, undefined, members);
    const mm = (v: number): number => Number(v.toFixed(6));
    expect(table.rows.map((r, k) => [r[0], mm(r[1] as number), mm(o.rows![k]!)])).toEqual([['단열재', 0.558, 0], ['콘크리트', 1.746 + 0.384, 0.234]]);
    expect([o.kinds.same, o.kinds.other, o.across].map((k) => [mm(k!.volume), k!.pairs])).toEqual([[0.234, 1], [0.054, 1], [0.054, 1]]);
    expect(o.loose).toBeUndefined();
    c.dispose();
  });
});

describe('관통 자리에서 지나는 켜', () => {
  it('다리마다, 굽은 자리마다 그곳의 켜를 적힌 차례로 적는다', async () => {
    // 첫 다리의 바깥에서 120을 판 홈(z 500~1500): 거기서는 콘크리트 30과 단열재 50만 지난다
    const niche: Omit<El, 'g'> = { ...ELL, cuts: [[[600, 120, 1000], [500, 0, 500]]] };
    open = await openAll([{ els: [{ g: 1, ...ELL }, { g: 2, ...niche, at: [0, 9000, 0] }, { g: 3, ...ROUND, at: [0, 20000, 0] }, { g: 4, ...ELL, line: [], at: [0, 30000, 0] }, { g: 5, ...FACETS, at: [0, 40000, 0] }] }]);
    const book = new CrossedLayers(open, open.intos);
    const [first] = await open.files[0]!.client.solids(open.id.slice(0, 1));
    const low = [0, 1, 2].map((k) => first!.at[k]! + first!.solids[0]!.reduce((m, v, i) => (i % 3 === k ? Math.min(m, v) : m), Infinity));
    const go = (part: number, x: number, y: number, n: [number, number], t: number, long?: number): Crossing => ({ part, at: [x + low[0]!, y + low[1]!, 1 + low[2]!], n: [...n, 0], t, ...(long ? { long } : {}) });
    const D = Math.SQRT1_2;
    const said = await book.of([
      go(0, 1, 0.1, [0, 1], 0.2),
      go(0, 2.9, 1, [1, 0], 0.2),
      // 둘째 다리를 y로 지난다고 적으면 켜와 나란하지 않다
      go(0, 2.9, 1, [0, 1], 0.2),
      go(1, 0.8, 9.16, [0, 1], 0.08),
      go(1, 0.8, 9.19, [0, 1], 0.02),
      // 굽은 벽은 두 면이 평평하지 않아 t가 0이고, 축이 지난 길이로 본다: 45° 자리를 반지름 방향으로, 켜 하나만, x축으로 비스듬히
      go(2, 4.9 * D, 20 + 4.9 * D, [D, D], 0, 0.2),
      go(2, 4.82 * D, 20 + 4.82 * D, [D, D], 0, 0.03),
      go(2, 4.9 * D, 20 + 4.9 * D, [1, 0], 0, 0.28),
      go(2, 4.9 * D, 20 + 4.9 * D, [D, D], 0),
      go(3, 1, 30.1, [0, 1], 0.2),
      go(4, 4.9 * D, 40 + 4.9 * D, [D, D], 0, 0.2),
    ]);
    const both = '콘크리트 150 mm · 단열재 50 mm';
    expect(said!.map(text)).toEqual([both, both, `켜마다 가르지 못함: ${ASKEW}`, both, '단열재 50 mm', both, '단열재 50 mm', both, `켜마다 가르지 못함: ${ASKEW}`, `켜마다 가르지 못함: ${CUT_WHY.side}`, both]);
  });
});
