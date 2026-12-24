/** 겹친 부피와 겹친 켜(62차) — 진짜 모델 워커로. 답은 손셈이거나, 만든 쪽의 표에서 켜마다 잘라 둔 기둥의 단면을 더한 것이다(layerscene.ts · lapcases.ts) */
import { afterEach, describe, expect, it } from 'vitest';
import { ASKEW, CrossedLayers, measurePairs, NO_ANSWER } from '../../src/app/laplayers';
import { hasVolume, lapSheet, lapText, partsLine, whyLine, type LayerText, type PairLap } from '../../src/app/laptext';
import type { El, Mat } from '../worker/solidifc';
import { truth } from './lapcases';
import { differs, measureAll, openAll, type Opened } from './layermeasure';
import { layerScene, placed, type Scene } from './layerscene';

const text = (s: LayerText[] | string | null): string => partsLine(s, (t) => t);
/** 「부피 | 1의 켜 | 2의 켜」 */
const say = (l: PairLap): string => {
  if (!hasVolume(l)) return `비움 ${whyLine(l, (t) => t)}`;
  const { size, sides } = lapText(l);
  return [size, ...sides.map(text)].join(' | ');
};
let open: Opened[] = [];
afterEach(() => {
  open.forEach((o) => o.close());
  open = [];
});
const opened = async (...files: Parameters<typeof openAll>[0]): Promise<Opened> => {
  const o = await openAll(files);
  open.push(o);
  return o;
};

const WALL: Mat = { layers: [['벽돌', 90], [null, 40, 'T'], ['단열재', 100], ['콘크리트', 200]], use: [2, 1, 0] };
const wall = (mat: Mat, thick = 430): Omit<El, 'g'> => ({ items: [{ box: [5000, thick, 3000] }], mat, line: [[0, 0], [5000, 0]] });
const box = (at: [number, number, number], size: [number, number, number], mat?: Mat): Omit<El, 'g'> => ({ cls: 'IFCBUILDINGELEMENTPROXY', items: [{ box: size }], at, ...(mat ? { mat } : {}) });

describe('어느 켜와 얼마나 겹쳤는지(손셈)', () => {
  // 벽은 y 0~430: 벽돌 0~90 · 공기층 90~130 · 단열재 130~230 · 콘크리트 230~430
  const cases: [string, Omit<El, 'g'>, Omit<El, 'g'>, string][] = [
    ['벽을 다 지난 400 × 300 덕트: 0.4 × 0.3 × 두께', wall(WALL), box([1000, -200, 2000], [400, 830, 300]), '51.6 L | 벽돌 90 mm 10.8 L · 공기층 40 mm 4.8 L · 단열재 100 mm 12 L · 콘크리트 200 mm 24 L | '],
    ['단열재 한가운데에서 끝난 100 × 100', wall(WALL), box([1000, -300, 1000], [100, 480, 100]), '1.8 L | 벽돌 90 mm 0.9 L · 공기층 40 mm 0.4 L · 단열재 100 mm 0.5 L | '],
    ['콘크리트 속에 나란히 묻힌 50 × 50 × 2000', wall(WALL), box([1000, 300, 1000], [2000, 50, 50]), '5 L | 콘크리트 200 mm 5 L | '],
    ['단열재와 콘크리트의 경계면에 딱 닿아 단열재 쪽에 든 것', wall(WALL), box([1000, 130, 1000], [1000, 100, 100]), '10 L | 단열재 100 mm 10 L | '],
    ['벽의 바깥 면에 맞닿은 것은 겹치지 않았다', wall(WALL), box([1000, 430, 1000], [1000, 100, 100]), '0 L |  | '],
    // 켜의 차례는 파일에 적힌 차례다: NEGATIVE면 첫 켜가 기준선에서 −y로 간다
    ['거꾸로 쌓은 벽: 벽돌이 340~430', wall({ ...(WALL as { layers: [] }), use: [2, -1, 430] }), box([1000, 330, 1000], [1000, 300, 100]), '10 L | 벽돌 90 mm 9 L · 공기층 40 mm 1 L | '],
    ['슬래브의 켜는 z로 쌓는다', { cls: 'IFCSLAB', items: [{ box: [4000, 4000, 230] }], mat: { layers: [['콘크리트', 180], ['모르타르', 50]], use: [3, 1, 0] } }, box([1000, 1000, 100], [100, 100, 1000]), '1.3 L | 콘크리트 180 mm 0.8 L · 모르타르 50 mm 0.5 L | '],
    // 두 벽이 90도로 만난 자리는 0.43 × 0.2 × 3 = 0.258. 저마다의 켜를 따로 적고, 어느 쪽을 더해도 258이다(석고보드는 0.43 × 0.025 × 3 = 32.25)
    ['양쪽이 모두 켜로 된 두 벽', wall(WALL), { ...wall({ layers: [['석고보드', 25], ['스터드', 150], ['석고보드', 25]], use: [2, 1, 0] }, 200), at: [2000, 0, 0], turn: 90 }, '258 L | 벽돌 90 mm 54 L · 공기층 40 mm 24 L · 단열재 100 mm 60 L · 콘크리트 200 mm 120 L | 석고보드 25 mm 32 L · 스터드 150 mm 194 L · 석고보드 25 mm 32 L'],
    ['켜가 하나인 벽은 그 켜가 전부다', wall({ layers: [['콘크리트', 430]], use: [2, 1, 0] }), box([1000, -10, 1000], [100, 500, 100]), '4.3 L | 콘크리트 430 mm 4.3 L | '],
    ['재질이 하나인 벽과 여러 재질을 자리 없이 적은 벽은 가를 켜가 없다', wall('콘크리트'), { ...box([1000, -10, 1000], [100, 500, 100]), mat: { list: ['강', '고무'] } }, '4.3 L |  | '],
    ['두께 0인 막은 부피가 없어 적지 않는다', wall({ layers: [['벽돌', 230], ['방습막', 0], ['콘크리트', 200]], use: [2, 1, 0] }), box([1000, -10, 1000], [100, 500, 100]), '4.3 L | 벽돌 230 mm 2.3 L · 콘크리트 200 mm 2 L | '],
    // 56차가 비우는 꼴
    ['켜의 합(430)이 형상(500)과 다르면 부피만', wall(WALL, 500), box([1000, -10, 1000], [100, 600, 100]), '5 L | 켜마다 가르지 못함: 켜의 두께를 더한 것이 형상의 두께와 다름 | '],
    ['어느 쪽부터 쌓은 켜인지 모르면 부피만', wall({ layers: [['벽돌', 230], ['콘크리트', 200]] }), box([1000, -10, 1000], [100, 600, 100]), '4.3 L | 켜마다 가르지 못함: 어느 쪽부터 쌓은 켜인지 정해지지 않음 | '],
    ['쌓은 쪽이 적히지 않아도 앞뒤가 같은 켜면 같은 답이다', wall({ layers: [['석고보드', 15], ['단열재', 400], ['석고보드', 15]] }), box([1000, -10, 1000], [100, 25, 100]), '0.15 L | 석고보드 15 mm 0.15 L | '],
    ['자리마다 두께가 다른 켜', wall({ ...(WALL as { layers: [] }), slant: true }), box([1000, -10, 1000], [100, 600, 100]), '4.3 L | 켜마다 가르지 못함: 자리마다 두께가 다른 켜 | '],
    ['부피를 비운 요소가 있으면 까닭', wall(WALL), { items: [{ shell: [1000, 1000, 1000], skip: 1 }] }, '비움 2: 닫히지 않은 면이 있음'],
    // 창틀과 유리: 이름 붙은 부분마다의 형상과 재질의 짝
    ['이름 붙은 부분은 두께 없이 부피만', { cls: 'IFCWINDOW', items: [{ box: [1000, 60, 100] }, { box: [1000, 20, 900], at: [0, 20, 100] }], mat: { parts: [['Framing', '알루미늄'], ['Glazing', '유리']] }, aspects: [['Framing', [0]], ['Glazing', [1]]] }, box([400, -100, 0], [100, 300, 1000]), '2.4 L | 알루미늄 0.6 L · 유리 1.8 L | '],
  ];
  it('손으로 셈한 답과 같고, 앞뒤를 바꾸면 두 쪽만 바뀐다', async () => {
    const o = await opened(...cases.map(([, a, b], i) => ({ els: [{ ...a, g: i * 2 + 1 }, { ...b, g: i * 2 + 2 }] })));
    const got = await measureAll({ ...o, intos: [] }, cases.map((_, i) => ({ a: i * 2, b: i * 2 + 1 })));
    expect(got.map(say)).toEqual(cases.map((c) => c[3]));
    const back = await measureAll({ ...o, intos: [] }, cases.map((_, i) => ({ a: i * 2 + 1, b: i * 2 })));
    const swap = (l: PairLap): PairLap => ({ ...l, sides: [l.sides[1], l.sides[0]], ...(l.why ? { why: [l.why[1], l.why[0]] } : {}) });
    expect(back.map((l) => say(swap(l)))).toEqual(cases.map((c) => c[3]));
  });

  it('속성 칸의 「겹친 곳」과 같은 부피다', async () => {
    const o = await opened({ els: cases.slice(0, 3).flatMap(([, a, b], i) => [a, b].map((e, k) => ({ ...e, g: i * 2 + k + 1, at: [(e.at?.[0] ?? 0) + i * 20000, e.at?.[1] ?? 0, e.at?.[2] ?? 0] }) as El)) });
    const mine = await measureAll(o, [0, 1, 2].map((i) => ({ a: i * 2, b: i * 2 + 1 })));
    for (const i of [0, 1, 2]) expect((await o.files[0]!.client.overlap(o.id.slice(i * 2, i * 2 + 2))).volume).toBeCloseTo(mine[i]!.volume!, 7);
  });
});

describe('무작위로 지은 켜 벽·바닥판과 그것을 지나는 것들', () => {
  it('한 파일이든 단위와 자리가 다른 두 파일이든, 짝마다의 부피와 켜마다의 부피가 따로 셈한 답과 같다', async () => {
    const seen = { 짝: 0, 겹침: 0, '두 켜': 0, 거꾸로: 0, 바닥판: 0, 기울임: 0 };
    const units = ['mm', 'm', 'ft'] as const;
    const pairsOf = (s: Scene): [number, number][] => s.els.flatMap((_, a) => s.els.flatMap((_, b): [number, number][] => (b > a && (s.slots[a] || s.slots[b]) ? [[a, b]] : [])));
    for (let i = 0; i < 18; i++) {
      const s = layerScene(i);
      const els = placed(s, 1, i % 3 === 1 ? [2.1e8, 5.4e8, 3e4] : [0, 0, 0]);
      const cut = i % 2 ? els.length : 1;
      const o = await opened(...[els.slice(0, cut), els.slice(cut)].filter((l) => l.length).map((l, k) => ({ els: l, opts: { unit: units[(i + k) % 3]!, schema: ['IFC4', 'IFC2X3', 'IFC4X3_ADD2'][(i + k * 2) % 3]! } })));
      const pairs = pairsOf(s);
      const { cells } = truth(s.parts);
      const got = await measureAll(o, pairs.map(([a, b]) => ({ a, b })));
      for (const [k, p] of pairs.entries()) {
        const bad = differs(got[k]!, cells.get(String(p)), s, p);
        if (bad) expect.fail(`${i} ${s.kinds[p[0]]} × ${s.kinds[p[1]]}: ${bad}`);
        seen.짝++;
        if (cells.has(String(p))) seen.겹침++;
        if (s.slots[p[0]] && s.slots[p[1]]) seen['두 켜']++;
      }
      seen.거꾸로 += +s.back[0]!;
      seen.바닥판 += +(s.kinds[0] === '바닥판');
      seen.기울임 += +!!s.pose.tilt;
    }
    expect(seen).toEqual({ 짝: 103, 겹침: 74, '두 켜': 9, 거꾸로: 6, 바닥판: 4, 기울임: 4 });
  });
});

describe('재는 일', () => {
  const pair: El[] = [{ g: 1, ...wall(WALL) }, { g: 2, ...box([1000, -200, 2000], [400, 830, 300]) }];

  it('파일을 읽던 기능이 멈췄으면 까닭을 적고, 그만두면 나머지를 재지 않는다', async () => {
    const o = await opened({ els: pair }, { els: [{ g: 3, ...box([1000, -200, 2000], [400, 830, 300]) }] });
    let n = 0;
    expect(await measurePairs(o, o.intos, [{ a: 0, b: 1 }, { a: 0, b: 2 }], () => void n++, () => undefined, () => n > 0)).toBe(false);
    expect(n).toBe(1);
    o.files[1]!.client.dispose();
    expect((await measureAll(o, [{ a: 0, b: 1 }, { a: 0, b: 2 }])).map(say)).toEqual(['51.6 L | 벽돌 90 mm 10.8 L · 공기층 40 mm 4.8 L · 단열재 100 mm 12 L · 콘크리트 200 mm 24 L | ', `비움 2: ${NO_ANSWER}`]);
  });

  it('메모리가 모자란 짝은 비우고 다음 짝을 잰다', async () => {
    const o = await opened({ els: pair });
    const { client } = o.files[0]!;
    const real = client.solids.bind(client);
    // 처음 한 번만 배열을 잡지 못한다
    let first = true;
    client.solids = async (ids, watch) =>
      (await real(ids, watch)).map((s) => ({
        ...s,
        get at() {
          if (!first || !s.cuts) return s.at;
          first = false;
          throw new RangeError('Array buffer allocation failed');
        },
      }));
    const got: (PairLap | null)[] = [];
    expect(await measurePairs(o, o.intos, [{ a: 0, b: 1 }, { a: 1, b: 0 }], (i, l) => void (got[i] = l), () => undefined, () => false)).toBe(true);
    expect([got[0], hasVolume(got[1]!)]).toEqual([null, true]);
  });
});

describe('관통 자리에서 지나는 켜', () => {
  const at = (y: number): [number, number, number] => [1.2, y, 1];
  it('두 면 사이에 든 켜의 이름과 두께를 적힌 차례로 적는다', async () => {
    // 벽돌 쪽에서 200을 판 홈: 거기서는 단열재 30과 콘크리트 200만 지난다
    const niche: El = { g: 2, ...wall(WALL), at: [0, 9000, 0], cuts: [[[1000, 200, 1000], [1000, 0, 500]]] };
    const o = await opened({ els: [{ g: 1, ...wall(WALL) }, niche, { g: 3, ...wall('콘크리트'), at: [0, 20000, 0] }, { g: 4, ...wall(WALL, 500), at: [0, 30000, 0] }, { g: 5, items: [{ shell: [1000, 200, 1000], skip: 1 }], mat: WALL, at: [0, 40000, 0] }] });
    const book = new CrossedLayers(o, o.intos);
    const n = [0, 1, 0];
    const [shift] = [(await o.files[0]!.client.solids(o.id.slice(0, 1)))[0]!];
    // 장면의 원점은 앱이 고른다: 벽의 첫 꼭짓점으로 자리를 맞춘다
    const low = [0, 1, 2].map((k) => shift!.at[k]! + shift!.solids[0]!.reduce((m, v, i) => (i % 3 === k ? Math.min(m, v) : m), Infinity));
    const go = (part: number, p: [number, number, number], t: number, way = n): { part: number; at: number[]; n: number[]; t: number } => ({ part, at: p.map((v, k) => v + low[k]!), n: way, t });
    const said = await book.of([go(0, at(0.215), 0.43), go(1, at(9.315), 0.23), go(2, at(20.215), 0.43), go(3, at(30.25), 0.5), go(4, at(40.1), 0.2), go(0, at(0.215), 0.43, [1, 0, 0]), go(0, at(0.215), 0)]);
    expect(said!.map(text)).toEqual([
      '벽돌 90 mm · 공기층 40 mm · 단열재 100 mm · 콘크리트 200 mm',
      '단열재 100 mm · 콘크리트 200 mm',
      '',
      '켜마다 가르지 못함: 켜의 두께를 더한 것이 형상의 두께와 다름',
      '켜마다 가르지 못함: 닫히지 않은 면이 있음',
      `켜마다 가르지 못함: ${ASKEW}`,
      `켜마다 가르지 못함: ${ASKEW}`,
    ]);
  });
});

describe('겹친 부피의 글', () => {
  const lap = (...volumes: number[]): PairLap & { volume: number } => ({ volume: volumes.reduce((s, v) => s + v, 0), sides: [volumes.map((volume, i) => ({ name: `켜${i + 1}`, thick: 0.1, volume })), null] });
  const sizes = (l: PairLap & { volume: number }): string[] => {
    const { size, sides } = lapText(l);
    return [size, ...(sides[0] as LayerText[]).map((p) => p.size!)];
  };
  it('가장 작은 켜도 두 자리는 보이게 모두 같은 자리까지 적고, 보이는 켜를 더하면 보이는 전체다', () => {
    expect(sizes(lap(0.0028, 0.0004))).toEqual(['3.2 L', '2.8 L', '0.4 L']);
    // 3.3333…이 셋: 반올림하면 3.33 × 3 = 9.99라 하나가 끝자리를 진다
    expect(sizes(lap(0.01 / 3, 0.01 / 3, 0.01 / 3))).toEqual(['10 L', '3.4 L', '3.3 L', '3.3 L']);
    expect(sizes(lap(1.44, 0.0000123))).toEqual(['1440.012 L', '1440 L', '0.012 L']);
    expect(sizes(lap(0.297))).toEqual(['297 L', '297 L']);
    // 0.0001 L(100 mm³)보다 작으면 0이라 하지 않는다
    expect(sizes(lap(0.00002, 0.00000000002))).toEqual(['0.02 L', '0.02 L', '< 0.0001 L']);
    for (const l of [lap(0.1234567, 0.0234567, 0.0001234), lap(0.5, 0.25, 0.0333333, 0.0000777)]) {
      const [all, ...own] = sizes(l).map((s) => Math.round(Number.parseFloat(s) * 1e4));
      expect(own.reduce((s, v) => s + v, 0)).toBe(all);
    }
  });

  it('CSV의 칸: 부피는 수로, 재지 않았거나 비운 짝은 까닭 칸에 적는다. 까닭이 하나도 없으면 그 칸도 없다', () => {
    const row = (a: number) => ({ a, b: 9 }) as Parameters<typeof lapSheet>[0][0];
    const by = new Map<number, PairLap | null>([[1, lap(0.0028, 0.0004)], [2, { why: [null, '입체끼리 겹침'], sides: [null, null] }], [3, null]]);
    const sheet = lapSheet([1, 2, 3, 4].map(row), (x) => by.get(x.a), (t) => `[${t}]`);
    expect(sheet.head).toEqual(['겹친 부피 (L)', '겹친 켜 1', '겹친 켜 2', '부피를 비운 까닭']);
    expect([1, 2, 3, 4].map((a) => sheet.cells(row(a)))).toEqual([[3.2, '켜1 100 mm 2.8 L · 켜2 100 mm 0.4 L', '', ''], ['', '', '', '2: [입체끼리 겹침]'], ['', '', '', '[재지 못함]'], ['', '', '', '[재지 않음]']]);
    const all = lapSheet([row(1)], (x) => by.get(x.a), (t) => t);
    expect([all.head.length, all.cells(row(1)).length]).toEqual([3, 3]);
  });
});
