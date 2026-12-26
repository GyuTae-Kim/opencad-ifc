/**
 * 층 평면·단면 DXF에 켜를 나눠 그리기(71차 — layerdraw.ts, 모델 워커의 질의 layers). 답은 켜의 두께와 벽의 길이에서 손으로 셈한 넓이와 선의 자리다.
 * 요소들을 한 파일에 10 m씩 떼어 놓고 도면을 다시 읽어, 자리로 요소를 가려 견준다
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { cutDxf, layersText, planJob, sectionJob, type DrawingCounts, type DxfJob } from '../../src/app/dxf';
import { SceneBuilder } from '../../src/app/scene';
import { boxPlanes, planCutZ } from '../../src/app/section';
import { TreeModel } from '../../src/app/tree';
import type { DrawnLayers, FromGeom, FromModel, ModelIndexData, ShapeQuantity } from '../../src/contracts';
import { ModelSession } from '../../src/worker/session';
import { solidIfc, type El, type Mat } from '../worker/solidifc';

interface Opened {
  save(job: DxfJob, layered?: 'none' | 'null'): Promise<{ text: string; counts: DrawingCounts }>;
  plan(turn?: number): DxfJob;
  index: ModelIndexData;
  ids: number[];
  ask(q: object): Promise<unknown>;
}
/** 앱의 길(모델 세션 → 장면 → cutDxf). 형상의 시간 한도에 닿지 않게 시계를 멈춘다 */
async function open(els: readonly El[], opts?: Parameters<typeof solidIfc>[1]): Promise<Opened> {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  const posts: (FromModel | FromGeom)[] = [];
  const session = new ModelSession((m) => void posts.push(m));
  await session.receive({ t: 'open', req: 1, model: 1, name: 'a.ifc', bytes: new TextEncoder().encode(solidIfc(els, opts)).buffer as ArrayBuffer, opts: { geometry: true } });
  const builder = new SceneBuilder(1);
  let index: ModelIndexData | undefined;
  for (const m of posts) {
    if (m.t === 'batch') builder.add(m.batch);
    else if (m.t === 'index') index = m.data;
  }
  const ask = async (q: object): Promise<unknown> => {
    // 바쁜 기기에서는 워커가 잠깐씩 나눠 셈하고 진행을 답한다(client.ts gauged)
    for (;;) {
      await session.receive({ t: 'query', req: 2, q } as never);
      const m = posts.at(-1)!;
      if (m.t !== 'result') throw new Error(JSON.stringify(m));
      if (!('measured' in (m.value as object))) return m.value;
    }
  };
  const tree = new TreeModel(index!.tree, index!.classes);
  const { shift, lengthUnit, storeys } = index!;
  const ids = [...builder.products.keys()].sort((a, b) => a - b);
  clock.mockRestore();
  return {
    index: index!,
    ids,
    ask,
    plan: (turn = 0) => planJob(planCutZ(storeys[0]!, shift), '1층', shift, lengthUnit.toMetre, undefined, undefined, turn),
    save: async (job, layered) => {
      const layers = async (list: Uint32Array): Promise<(DrawnLayers | null)[]> => (layered === 'null' ? Array.from(list, () => null) : ((await ask({ q: 'layers', ids: list })) as (DrawnLayers | null)[]));
      const out = await cutDxf(builder, () => true, (id) => tree.className(tree.nodeOf(id)), job.cut, undefined, undefined, undefined, undefined, undefined, layered === 'none' ? undefined : layers);
      return out!;
    },
  };
}

type P2 = [number, number];
interface Read {
  hatches: { layer: string; loops: P2[][] }[];
  lines: { layer: string; p: P2[] }[];
  /** 도면층 이름과 색 */
  layers: [string, number][];
}
function read(text: string): Read {
  const l = text.split('\r\n');
  const out: Read = { hatches: [], lines: [], layers: [] };
  const plain = (s: string): string => s.replace(/\\U\+([0-9A-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  let e: [number, string][] = [];
  const flush = (): void => {
    const type = e[0]?.[1];
    const one = (c: number): string => e.find(([k]) => k === c)?.[1] ?? '';
    const pts = (a: number): P2[] => e.flatMap(([k, v], i): P2[] => (k === a ? [[Number(v), Number(e[i + 1]![1])]] : []));
    if (type === 'LAYER') out.layers.push([plain(one(2)), Number(one(62))]);
    else if (type === 'HATCH') {
      const loops: P2[][] = [];
      e.slice(e.findIndex(([k]) => k === 91)).forEach(([k, v], i, a) => {
        if (k === 93) loops.push([]);
        else if (k === 10) loops.at(-1)!.push([Number(v), Number(a[i + 1]![1])]);
      });
      out.hatches.push({ layer: plain(one(8)), loops });
    } else if (type === 'LINE') out.lines.push({ layer: plain(one(8)), p: [...pts(10), ...pts(11)] });
    else if (type === 'LWPOLYLINE') out.lines.push({ layer: plain(one(8)), p: Number(one(70)) & 1 ? [...pts(10), pts(10)[0]!] : pts(10) });
  };
  for (let i = 0; i + 1 < l.length; i += 2) {
    if (Number(l[i]) === 0) (flush(), (e = []));
    e.push([Number(l[i]), l[i + 1]!]);
  }
  return out;
}
const ringArea = (p: readonly P2[]): number => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]!; return s + (q[0] - p[0]![0]) * (r[1] - p[0]![1]) - (r[0] - p[0]![0]) * (q[1] - p[0]![1]); }, 0)) / 2;
/** 자리마다(10 m 칸 — 도면의 세로) 「도면층 꼬리: 넓이(m²)」와 켜 사이의 선의 길이(m)를 한 줄로. 넓이와 길이는 mm 도면의 것을 소수 셋째 자리까지 */
function rows(d: Read, n: number, dec = 3): string[] {
  const at = (p: readonly P2[]): number => Math.floor((p[0]![1] + 1000) / 10000);
  const r = (v: number): string => String(Number(v.toFixed(dec)));
  return Array.from({ length: n }, (_, k) => {
    const sums = new Map<string, number>();
    for (const h of d.hatches) if (at(h.loops[0]!) === k) sums.set(h.layer.replace(/^Ifc\w+?-PATT-?/, '') || '그대로', (sums.get(h.layer.replace(/^Ifc\w+?-PATT-?/, '') || '그대로') ?? 0) + h.loops.reduce((s, p, i) => s + (i ? -1 : 1) * ringArea(p), 0) / 1e6);
    const seams = d.lines.filter((l) => l.layer.endsWith('-LAYR') && at(l.p) === k);
    const long = seams.reduce((s, l) => s + l.p.slice(1).reduce((t, q, i) => t + Math.hypot(q[0] - l.p[i]![0], q[1] - l.p[i]![1]), 0), 0) / 1000;
    return `${[...sums].map(([a, b]) => `${a} ${r(b)}`).join(' · ')} | 선 ${seams.length}개 ${r(long)}`;
  });
}

const FOUR: [string | null, number, ('T' | 'U')?][] = [['벽돌', 90], [null, 40, 'T'], ['단열재', 100], ['콘크리트', 200]];
const WALL: Mat = { layers: FOUR, use: [2, 1, 0] };
const wall = (mat: Mat, more: Partial<El> = {}, thick = 430): Omit<El, 'g'> => ({ items: [{ box: [5000, thick, 3000] }], mat, line: [[0, 0], [5000, 0]], ...more });

describe('켜로 된 벽의 층 평면(손셈)', () => {
  // 벽은 길이 5 m, 두께 430: 벽돌 0~90 · 공기층 90~130 · 단열재 130~230 · 콘크리트 230~430. 넓이는 길이 × 두께(m²), 공기층은 채우지 않는다
  const cases: [string, Omit<El, 'g'>, string][] = [
    ['네 켜', wall(WALL), '벽돌 0.45 · 단열재 0.5 · 콘크리트 1 | 선 3개 15'],
    ['거꾸로 쌓은 벽은 넓이가 같고 자리만 다르다', wall({ layers: FOUR, use: [2, -1, 430] }), '벽돌 0.45 · 단열재 0.5 · 콘크리트 1 | 선 3개 15'],
    // 창 1.5 m가 벽을 두 토막으로
    ['창이 난 벽', wall(WALL, { cuts: [[[1500, 630, 1200], [1000, -100, 900]]] }), '벽돌 0.315 · 단열재 0.35 · 콘크리트 0.7 | 선 6개 10.5'],
    // 벽돌만 꼭 걷어 낸 1 m 홈: 바닥에는 단면선만 있고 켜 사이의 선이 없다
    ['켜 하나를 꼭 파낸 홈', wall(WALL, { cuts: [[[1000, 190, 1000], [1000, -100, 800]]] }), '벽돌 0.36 · 단열재 0.5 · 콘크리트 1 | 선 4개 14'],
    // 단열재의 반(50)까지 판 1 m 홈
    ['켜의 속까지 판 홈', wall(WALL, { cuts: [[[1000, 280, 1000], [1000, -100, 800]]] }), '벽돌 0.36 · 단열재 0.45 · 콘크리트 1 | 선 5개 13'],
    // 벽을 지나지 않는 높이의 홈은 이 도면에 없다
    ['절단 높이에 없는 창', wall(WALL, { cuts: [[[1500, 630, 600], [1000, -100, 2000]]] }), '벽돌 0.45 · 단열재 0.5 · 콘크리트 1 | 선 3개 15'],
    ['두께가 0인 막은 선도 해치도 없고, 같은 재질의 두 켜 사이에는 선이 있다', wall({ layers: [['석고보드', 12.5], ['석고보드', 12.5], ['방습막', 0], ['콘크리트', 200]], use: [2, 1, 0] }, {}, 225), '석고보드 0.125 · 콘크리트 1 | 선 2개 10'],
    ['재질이 적히지 않은 켜는 클래스의 해치 도면층에 남는다', wall({ layers: [['콘크리트', 200], [null, 50]], use: [2, 1, 0] }, {}, 250), '콘크리트 1 · 그대로 0.25 | 선 1개 5'],
    ['켜마다 입체를 따로 적은 벽은 입체의 단면선이 곧 켜의 경계다', wall({ layers: [['벽돌', 90], ['콘크리트', 200]], use: [2, 1, 0] }, { items: [{ box: [5000, 90, 3000] }, { box: [5000, 200, 3000], at: [0, 90, 0] }] }), '벽돌 0.45 · 콘크리트 1 | 선 0개 0'],
    // ㄴ자: 안쪽으로 s만큼 옮긴 선은 6000 − 2s. 0~100은 0.59, 100~300은 1.12. 경계는 2.9 + 2.9
    ['ㄴ자로 꺾인 벽은 귀에서 꺾인다', { items: [{ poly: [[0, 0], [3000, 0], [3000, 3000], [2700, 3000], [2700, 300], [0, 300]], h: 3000 }], line: [[0, 0], [3000, 0], [3000, 3000]], mat: { layers: [['벽돌', 100], ['콘크리트', 200]], use: [2, 1, 0] } }, '벽돌 0.59 · 콘크리트 1.12 | 선 1개 5.8'],
    ['거울로 놓은 벽', wall(WALL, { items: [{ box: [5000, 430, 3000], at: [0, -430, 0] }], map: { mirror: true } }), '벽돌 0.45 · 단열재 0.5 · 콘크리트 1 | 선 3개 15'],
    ['재질이 하나인 벽도 그 재질의 도면층에', wall('콘크리트'), '콘크리트 2.15 | 선 0개 0'],
    ['켜가 하나인 벽', wall({ layers: [['콘크리트', 430]], use: [2, 1, 0] }), '콘크리트 2.15 | 선 0개 0'],
    // 두께가 없는 막이 한쪽 끝에 붙어도 자리를 흐리지 않는다(108차)
    ['쌓은 쪽이 적히지 않아도 앞뒤가 같은 켜면 나눈다', wall({ layers: [['석고보드', 15], ['단열재', 400], ['석고보드', 15], ['방습지', 0]] }), '석고보드 0.15 · 단열재 2 | 선 2개 10'],
  ];
  // 나눌 수 없는 것: 전처럼 한 덩어리
  const whole: [string, Omit<El, 'g'>][] = [
    ['어느 쪽부터 쌓은 켜인지 모름', wall({ layers: [['벽돌', 230], ['콘크리트', 200]] })],
    ['켜의 합이 형상과 다름', wall(WALL, {}, 500)],
    ['자리마다 두께가 다른 켜', wall({ layers: FOUR, use: [2, 1, 0], slant: true })],
  ];
  const els = [...cases, ...whole].map((c, i): El => ({ ...(c[1] as Omit<El, 'g'>), g: i + 1, at: [0, i * 10000, 0] }));
  let o: Opened;
  let now: Awaited<ReturnType<Opened['save']>>;
  let old: typeof now;
  beforeAll(async () => {
    o = await open(els);
    [now, old] = [await o.save(o.plan()), await o.save(o.plan(), 'none')];
  });

  it('켜마다의 해치 넓이와 켜 사이의 선이 손셈과 같고, 나눌 수 없는 벽은 한 덩어리다', () => {
    const got = rows(read(now.text), els.length);
    expect(got.slice(0, cases.length)).toEqual(cases.map((c) => c[2]));
    expect(got.slice(cases.length)).toEqual(['그대로 2.15 | 선 0개 0', '그대로 2.5 | 선 0개 0', '그대로 2.15 | 선 0개 0']);
    // 재질이 하나인 벽과 켜가 하나인 벽은 나눌 것이 없어 세지 않는다
    expect([now.counts.split, now.counts.whole]).toEqual([cases.length - 2, whole.length]);
  });

  it('켜는 벽돌 쪽부터 놓인다: 네 켜의 선이 90 · 130 · 230이고, 거꾸로 쌓은 벽은 200 · 300 · 340이다', () => {
    const seams = read(now.text).lines.filter((l) => l.layer === 'IfcWall-LAYR');
    const ys = (k: number): number[] => seams.flatMap((l) => (Math.floor((l.p[0]![1] + 1000) / 10000) === k ? [Math.round(l.p[0]![1] - k * 10000)] : [])).sort((a, b) => a - b);
    expect([ys(0), ys(1)]).toEqual([[90, 130, 230], [200, 300, 340]]);
    // 꺾인 벽의 경계는 귀의 한 점에서 꺾인 폴리선 하나다
    const bent = seams.find((l) => l.p.length === 3)!;
    expect(bent.p.map(([x, y]) => [Math.round(x), Math.round(y - 90000)]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)).toEqual([[0, 100], [2900, 100], [2900, 3000]]);
  });

  it('켜를 고르지 않으면 켜의 것이 하나도 없고, 켤 때 달라지는 것은 해치와 켜 사이의 선뿐이다', async () => {
    expect([old.counts.split, old.counts.whole]).toEqual([undefined, undefined]);
    const [a, b] = [read(old.text), read(now.text)];
    expect(a.layers.map(([n]) => n)).toEqual(['0', 'IfcWall', 'IfcWall-MBND', 'IfcWall-PATT']);
    expect(b.layers.map(([n]) => n).sort()).toEqual(['0', 'IfcWall', 'IfcWall-LAYR', 'IfcWall-MBND', 'IfcWall-PATT', 'IfcWall-PATT-단열재', 'IfcWall-PATT-벽돌', 'IfcWall-PATT-석고보드', 'IfcWall-PATT-콘크리트']);
    // 단면선과 너머 모서리는 그대로다(꺾인 벽은 켜의 경계를 셈한 형상에서 다시 잘라 점을 적는 차례만 다를 수 있다)
    const set = (d: Read): string[] => d.lines.filter((l) => l.layer !== 'IfcWall-LAYR').map((l) => `${l.layer} ${[...new Set(l.p.map((p) => p.join()))].sort().join(' ')}`).sort();
    expect(set(b)).toEqual(set(a));
    // 재질을 하나도 모르면 켜고 저장해도 바이트까지 같다
    expect((await o.save(o.plan(), 'null')).text).toBe(old.text);
  });

  it('해치의 넓이는 재질마다 나눈 부피를 벽의 높이로 나눈 것과 같다', async () => {
    const list = (await o.ask({ q: 'measure', ids: Uint32Array.from(o.ids), split: true })) as ShapeQuantity[];
    const got = rows(read(now.text), els.length, 4);
    // 높이가 내내 같은 벽만: 창이나 홈이 있는 것은 높이마다 다르다
    const off = cases.flatMap(([name, el], i) => {
      if (el.cuts) return [];
      const want = list[i]!.split!.shares!.filter((s) => !s.word || s.name !== '공기층').filter((s) => s.volume > 0).map((s) => `${s.word ? '그대로' : s.name} ${Number((s.volume / 3).toFixed(4))}`).join(' · ');
      return got[i]!.startsWith(`${want} |`) ? [] : [[name, want, got[i]]];
    });
    expect(off).toEqual([]);
  });
});

describe('다른 자리와 다른 단면', () => {
  it('원호로 굽은 벽은 켜의 넓이가 참된 부채꼴과 0.05% 안이고, 단면선도 켜의 경계와 같은 형상에서 자른다', async () => {
    // 가운데 반지름 5 m, 90°: 바깥에서 안으로 콘크리트 200 · 마감 12.5
    const arc = (r: number, back = false): { arc: [number, number, number, number, number] } => ({ arc: [0, 0, r, back ? 90 : 0, back ? 0 : 90] });
    const [r0, r1] = [4787.5, 5000];
    const el: El = { g: 1, items: [{ plan: [arc(r1), [[0, r1], [0, r0]], arc(r0, true), [[r0, 0], [r1, 0]]], h: 3000 }], axis: [arc(5000)], mat: { layers: [['콘크리트', 200], ['마감', 12.5]], use: [2, 1, 0] } };
    const o = await open([el]);
    const d = read((await o.save(o.plan())).text);
    const area = (name: string): number => d.hatches.filter((h) => h.layer === `IfcWall-PATT-${name}`).reduce((s, h) => s + ringArea(h.loops[0]!), 0);
    const want = (a: number, b: number): number => (Math.PI / 4) * (a * a - b * b);
    expect(Math.abs(area('콘크리트') / want(5000, 4800) - 1)).toBeLessThan(5e-4);
    expect(Math.abs(area('마감') / want(4800, 4787.5) - 1)).toBeLessThan(5e-4);
    // 마감의 두께가 어디서나 12.5 mm다: 단면선의 안쪽 점과 켜 사이 선의 점이 같은 각에 하나씩
    const seam = d.lines.filter((l) => l.layer === 'IfcWall-LAYR');
    expect(seam).toHaveLength(1);
    const outline = d.lines.filter((l) => l.layer === 'IfcWall').flatMap((l) => l.p);
    const off = seam[0]!.p.filter(([x, y]) => {
      const [r, a] = [Math.hypot(x, y), Math.atan2(y, x)];
      const inner = outline.find((q) => Math.abs(Math.atan2(q[1], q[0]) - a) < 1e-4 && Math.hypot(...q) < r);
      return !inner || Math.abs(r - Math.hypot(...inner) - 12.5) > 0.1;
    });
    expect(seam[0]!.p.length).toBeGreaterThan(30);
    expect(off).toEqual([]);
  });

  it('바닥판은 세로 단면에서 위아래로 나뉘고, 켜와 나란한 수평 단면에서는 그 높이의 켜 하나다', async () => {
    const slab: El = { g: 1, cls: 'IFCSLAB', items: [{ box: [4000, 3000, 230] }], mat: { layers: [['콘크리트', 180], ['모르타르', 50]], use: [3, 1, 0] } };
    const o = await open([slab, { g: 2, ...wall(WALL), at: [0, 1000, 230] }]);
    const cut = async (normal: number[], offset: number): Promise<Read> => {
      const axis = 'xyz'[normal.findIndex((v) => v !== 0)] as 'x';
      const { shift } = o.index;
      return read((await o.save(sectionJob([{ normal, offset: offset - normal.reduce((s, v, i) => s + v * shift[i]!, 0), axis }], null, shift, 0.001)!)).text);
    };
    const side = await cut([1, 0, 0], 2);
    const sums = (d: Read): string[] => d.hatches.map((h) => `${h.layer} ${Math.round(ringArea(h.loops[0]!)) / 1e6}`).sort();
    // 바닥판은 폭 3 m, 그 위의 벽은 높이 3 m
    expect(sums(side)).toEqual(['IfcSlab-PATT-모르타르 0.15', 'IfcSlab-PATT-콘크리트 0.54', 'IfcWall-PATT-단열재 0.3', 'IfcWall-PATT-벽돌 0.27', 'IfcWall-PATT-콘크리트 0.6']);
    expect(side.lines.filter((l) => l.layer === 'IfcSlab-LAYR').map((l) => l.p.map((p) => p[1]))).toEqual([[180, 180]]);
    // 꼭 켜의 경계(180)를 자르면 단면이 그 위를 보는 것처럼 위의 켜다
    const flat = await Promise.all([0.1, 0.18, 0.2].map((z) => cut([0, 0, 1], z)));
    expect(flat.map(sums)).toEqual([['IfcSlab-PATT-콘크리트 12'], ['IfcSlab-PATT-모르타르 12'], ['IfcSlab-PATT-모르타르 12']]);
    expect(flat.flatMap((d) => d.lines.filter((l) => l.layer.endsWith('-LAYR')))).toEqual([]);
  });

  it('섹션 박스의 변이 구멍을 가로질러도 켜마다의 넓이가 맞는다', async () => {
    // 4 × 3 m 바닥판(콘크리트 180 · 모르타르 50) 한가운데의 1 × 1 m 구멍(x 1~2, y 1~2)을 상자의 네 변이 하나씩 반으로 자른다
    const slab: El = { g: 1, cls: 'IFCSLAB', items: [{ box: [4000, 3000, 230] }], cuts: [[[1000, 1000, 430], [1000, 1000, -100]]], mat: { layers: [['콘크리트', 180], ['모르타르', 50]], use: [3, 1, 0] } };
    const o = await open([slab]);
    const { shift } = o.index;
    const boxes: [number[], number][] = [[[-1, -1, 1.5, 4], 4], [[1.5, -1, 5, 4], 7], [[-1, -1, 5, 1.5], 5.5], [[-1, 1.5, 5, 4], 5.5]];
    const got = await Promise.all(
      boxes.map(async ([[x0, y0, x1, y1]]) => {
        const box = [x0! - shift[0]!, y0! - shift[1]!, -1 - shift[2]!, x1! - shift[0]!, y1! - shift[1]!, 0.2 - shift[2]!];
        const d = read((await o.save(sectionJob(boxPlanes(box as never), 4, shift, 0.001)!)).text);
        return [d.hatches.map((h) => h.layer), d.hatches.reduce((s, h) => s + h.loops.reduce((t, p, i) => t + (i ? -1 : 1) * ringArea(p), 0), 0) / 1e6];
      }),
    );
    expect(got).toEqual(boxes.map(([, area]) => [['IfcSlab-PATT-모르타르'], area]));
  });

  it('돌린 층 평면은 돌리지 않은 벽의 도면과 같은 자리에 켜를 나누고, 피트 파일과 멀리 놓인 파일도 같다', async () => {
    const at: [number, number, number] = [203_000_000, 455_000_000, 0];
    const flat = await open([{ g: 1, ...wall(WALL, { cuts: [[[1500, 630, 1200], [1000, -100, 900]]] }) }]);
    const spun = await open([{ g: 1, ...wall(WALL, { cuts: [[[1500, 630, 1200], [1000, -100, 900]]] }), at, turn: 27.4 }], { unit: 'ft' });
    const parts = (d: Read, per: number): string[] => d.hatches.map((h) => `${h.layer} ${(ringArea(h.loops[0]!) * per * per).toFixed(3)}`).sort();
    const [a, b] = [read((await flat.save(flat.plan())).text), read((await spun.save(spun.plan(27.4))).text)];
    expect(parts(b, 0.3048)).toEqual(parts(a, 0.001));
    const seams = b.lines.filter((l) => l.layer === 'IfcWall-LAYR');
    expect(seams).toHaveLength(6);
    // 돌린 도면에서 켜 사이의 선은 모두 가로선이다
    expect(seams.filter((l) => Math.abs(l.p[0]![1] - l.p[1]![1]) > 2e-4)).toEqual([]);
  });
});

describe('재질의 이름이 도면층의 이름이 될 때', () => {
  it('쓰지 못하는 글자를 바꾸고, 바꾼 뒤 같아지거나 크고 작은 글자만 다른 재질을 서로 다른 도면층에 둔다', async () => {
    const names = ['Brick, common', 'Brick; common', 'BRICK, COMMON', 'X-MBND', 'C30/37 <in-situ> *'];
    const o = await open(names.map((n, i): El => ({ g: i + 1, ...wall(n), at: [0, i * 10000, 0] })));
    const { text } = await o.save(o.plan());
    const d = read(text);
    const at = (h: Read['hatches'][0]): number => Math.floor((h.loops[0]![0]![1] + 1000) / 10000);
    const own = names.map((_, i) => d.hatches.find((h) => at(h) === i)!.layer);
    expect(own).toEqual(['IfcWall-PATT-Brick_ common-2', 'IfcWall-PATT-Brick_ common-3', 'IfcWall-PATT-BRICK_ COMMON', 'IfcWall-PATT-X-MBND', 'IfcWall-PATT-C30_37 _in-situ_ _']);
    expect(new Set(d.layers.map(([n]) => n.toUpperCase())).size).toBe(d.layers.length);
    // 재질의 이름이 다른 도면층의 꼬리로 끝나도 해치의 색이고, 재질마다 색이 다르다
    const colors = own.map((n) => d.layers.find(([x]) => x === n)![1]);
    expect(new Set(colors).size).toBe(5);
    expect(colors).not.toContain(8);
    expect(text).toMatch(/^[\x20-\x7e\r\n]*$/);
    // 다른 도면에서도 같은 재질은 같은 색이다
    const alone = await open([{ g: 1, ...wall(names[4]!) }]);
    expect(read((await alone.save(alone.plan())).text).layers.find(([n]) => n === own[4])![1]).toBe(colors[4]);
  });

  it('알림은 나눈 수와 한 덩어리로 둔 수를 말하고, 켜가 하나도 없으면 없다고 말한다', () => {
    const say = (split: number, whole: number): string => layersText({ split, whole } as DrawingCounts);
    expect(say(12, 0)).toBe('요소 12개의 켜를 나눠 그렸습니다.');
    expect(say(12, 3)).toContain('3개는 켜의 자리를 알 수 없어 한 덩어리로 그렸습니다');
    expect(say(0, 0)).toBe('자른 요소에 나눠 그릴 켜가 적혀 있지 않습니다.');
  });
});
