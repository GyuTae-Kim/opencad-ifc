/**
 * 단면 DXF의 층 높이(73차 — levelmarks.ts). 건물은 층과 네모난 요소의 표(m)로 적고, 답은 그 표에서 손으로 낸 것이다.
 * 표시는 세모의 꼭짓점에서 시작한 선과 그 선의 끝 위에 있는 글을 자리로만 짝지어 되읽는다
 */
import { describe, expect, it } from 'vitest';
import type { StoreyHeight } from '../../src/contracts';
import { levelsText } from '../../src/app/dxf';
import { levelMarks, spread, type LevelCounts, type LevelMarks } from '../../src/app/levelmarks';
import type { CutElement, CutOptions, PlanCut, PlanLine } from '../../src/app/plancut';

type Box = [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number];
type P2 = [number, number];
/** 층: 이름, 놓인 높이, 적힌 높이(건물에서 — null이면 적지 않음), 든 요소들 */
interface Storey {
  name: string;
  z: number;
  said?: number | null;
  has?: [cls: string, ...box: Box][];
}
/** 건물: 층 배치가 높이를 싣지 않으면 loose(층의 높이는 적힌 것) */
interface House {
  name?: string;
  base?: number;
  loose?: boolean;
  storeys: Storey[];
}
/** 바닥판(윗면이 z − off)과 양쪽 벽. y는 0~6 */
const floor = (z: number, h = 3, { x = 0, w = 8, off = 0, y = 0 } = {}): [string, ...Box][] => [
  ['IfcSlab', x, y, z - off - 0.2, x + w, y + 6, z - off],
  ...(h ? ([['IfcWall', x, y, z, x + 0.2, y + 6, z + h - 0.2], ['IfcWall', x + w - 0.2, y, z, x + w, y + 6, z + h - 0.2]] as [string, ...Box][]) : []),
];
const three = (o = {}): Storey[] => [{ name: '1F', z: 0, has: floor(0, 3, o) }, { name: '2F', z: 3, has: floor(3, 3, o) }, { name: 'RF', z: 6, has: floor(6, 0, o) }];

interface Setup {
  /** 자르는 y와 섹션 박스 [x0, z0, x1, z1]와 그 깊이, 도면 단위의 m */
  at?: number;
  clip?: [number, number, number, number];
  depth?: number;
  k?: number;
  /** 대지에 바로 든 것 */
  site?: [cls: string, ...box: Box][];
  grids?: PlanCut['grids'];
  hide?: string[];
}
/** 표에서 자른 도면을 짓고(+y를 바라본다) 층 높이를 놓는다 */
function draw(houses: House[], { at = 3, clip, depth, k = 1e-3, site = [], grids, hide = [] }: Setup = {}): LevelMarks {
  const heights: StoreyHeight[] = [];
  const home = new Map<number, number>();
  const parts: { id: number; cls: string; box: Box }[] = [];
  let next = 100;
  houses.forEach((h, i) =>
    h.storeys.forEach((s, j) => {
      const [id, base] = [(i + 1) * 10 + j, h.base ?? 0];
      const said = s.said === null ? NaN : base + (s.said ?? s.z);
      heights.push({ id, name: s.name, z: base + (h.loose ? (s.said === null ? 0 : (s.said ?? s.z)) : s.z), said, base, placed: !h.loose, house: i + 1, hall: h.name ?? '' });
      for (const [cls, ...b] of s.has ?? []) (home.set(next, id), parts.push({ id: next++, cls, box: [b[0], b[1], base + b[2], b[3], b[4], base + b[5]] }));
    }),
  );
  for (const [cls, ...box] of site) parts.push({ id: next++, cls, box });
  const cls = new Map(parts.map((p) => [p.id, p.cls]));
  const seen = parts.filter((p) => !hide.includes(heights.find((h) => h.id === home.get(p.id))?.name ?? ''));
  const rect = ([x0, , z0, x1, , z1]: Box): PlanLine[] => {
    const [a, b, c, d] = clip ? [Math.max(x0, clip[0]), Math.max(z0, clip[1]), Math.min(x1, clip[2]), Math.min(z1, clip[3])] : [x0, z0, x1, z1];
    return a < c && b < d ? [{ points: [a, b, c, b, c, d, a, d].map((v) => v / k), closed: true }] : [];
  };
  const cut = seen.filter((p) => p.box[1] < at && p.box[4] > at).flatMap((p) => (rect(p.box).length ? [{ id: p.id, layer: p.cls, lines: rect(p.box) }] : []));
  const beyond = seen.filter((p) => p.box[1] >= at).flatMap((p) => (rect(p.box).length ? [{ id: p.id, layer: p.cls, lines: rect(p.box) }] : []));
  const elements: CutElement[] = seen.map((p) => ({ id: p.id, layer: p.cls, meshes: [], bbox: p.box }));
  const opts: CutOptions = { z: at, axis: 1, side: -1, shift: [0, 0, 0], toMetre: k, ...(clip ? { clip, depth: depth ?? 100 } : {}) };
  return levelMarks({ elements: cut, beyond, ...(grids ? { grids } : {}) }, cut.map((e) => ({ id: e.id, layer: e.layer, regions: e.lines.map((l) => [l.points]) })), elements, parts.map((p) => [p.id, { bbox: p.box }] as const), (id) => cls.get(id)!, heights, { ids: heights.map((h) => h.id), of: (id) => (home.has(id) ? [home.get(id)!] : []), housed: (id) => home.has(id) }, opts, Math.ceil(Math.log10(k / 1e-5) - 1e-9));
}
const points = (l: PlanLine): P2[] => Array.from({ length: l.points.length / 2 }, (_, i) => [l.points[i * 2]!, l.points[i * 2 + 1]!]);
/** 표시들(아래에서 위로): 세모의 꼭짓점의 높이와, 거기서 바깥으로 나간 선의 끝 위에 있는 글. 짝이 맞지 않으면 글로 남긴다 */
function marks(m: LevelMarks, k = 1e-3): { x: number; y: number; text: string; side: '왼쪽' | '오른쪽' }[] {
  const e = 0.3 / k;
  const lines = m.tags.lines.map(points);
  return m.tags.lines
    .flatMap((l) => (l.closed ? [points(l).reduce((a, b) => (b[1] < a[1] ? b : a))] : []))
    .map(([x, y]) => {
      const bar = lines.filter((p, i) => !m.tags.lines[i]!.closed && p[0]![1] === y && Math.abs(p[0]![0] - x) < e);
      const [a, b] = bar.length === 1 ? bar[0]!.slice(-2) as [P2, P2] : [[0, 0], [0, 0]] as [P2, P2];
      const text = m.tags.texts.filter((t) => t.y > b[1] && t.y - b[1] < 0.2 / k && (t.x - a[0]) * (t.x - b[0]) < 0);
      return { x, y, text: text.length === 1 ? text[0]!.text : `글 ${text.length}개`, side: b[0] < a[0] ? ('왼쪽' as const) : ('오른쪽' as const) };
    })
    .sort((p, q) => p.y - q.y);
}
/** 한쪽의 표시를 「이름 값 @도면의 높이」로 */
const read = (m: LevelMarks, side = '왼쪽', k = 1e-3): string[] => marks(m, k).filter((x) => x.side === side).map((x) => `${x.text} @${Math.round(x.y * 1e4) / 1e4}`);
/** 치수선마다의 값들(아래에서 위로) */
const dims = (m: LevelMarks): string[] => {
  const xs = new Map<number, { y: number; text: string }[]>();
  for (const t of m.dims.texts) xs.set(Math.round(t.x), [...(xs.get(Math.round(t.x)) ?? []), t]);
  return [...xs.values()].map((l) => l.sort((a, b) => a.y - b.y).map((t) => t.text).join(' '));
};
const said = (c: LevelCounts): string => `어긋남 ${c.moved} · 바닥판 ${c.off} · 모름 ${c.unknown} · 너머 ${c.behind} · 자리 ${c.crammed}`;

describe('층마다의 높이와 층 사이의 치수(손셈)', () => {
  it('writes each storey once outside the section, at its true height, with the gaps adding up to the whole', () => {
    const m = draw([{ storeys: [{ name: 'B1', z: -3.5, has: floor(-3.5, 3.5) }, ...three()] }]);
    expect(read(m)).toEqual(['B1 -3500 @-3500', '1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000']);
    expect(dims(m)).toEqual(['3500 3000 3000', '9500']);
    // 모두 건물(x = 0)의 왼쪽 바깥이다
    expect([...m.tags.lines, ...m.dims.lines].flatMap((l) => points(l).filter(([x]) => x >= 0))).toEqual([]);
    expect([m.tags.layer, m.dims.layer, said(m.counts)]).toEqual(['IfcBuildingStorey', 'IfcBuildingStorey', '어긋남 0 · 바닥판 0 · 모름 0 · 너머 0 · 자리 0']);
    const foot = draw([{ storeys: [{ name: 'L1', z: 0, has: floor(0, 3.3528) }, { name: 'L2', z: 3.3528, has: floor(3.3528, 0) }] }], { k: 0.3048 });
    expect([read(foot, '왼쪽', 0.3048), dims(foot)]).toEqual([[`L1 ±0'-0" @0`, `L2 +11'-0" @11`], [`11'-0"`]]);
    // 인치 파일(86차): 층 사이의 치수는 곁에 적은 높이의 차이다. 3600 mm = 141.7323″
    const inch = draw([{ storeys: [0, 3.6, 7.2].map((z, i) => ({ name: `${i + 1}F`, z, has: floor(z, i < 2 ? 3.6 : 0) })) }], { k: 0.0254 });
    expect([read(inch, '왼쪽', 0.0254).map((t) => t.split(' @')[0]), dims(inch)]).toEqual([['1F ±0', '2F +141.732', '3F +283.465'], ['141.732 141.733', '283.465']]);
    // 미터법도(88차): 저마다 반올림하면 2999.9 + 3000.1 = 6000으로 합은 맞지만, 받는 사람은 곁의 높이를 빼 본다
    const fine = draw([{ storeys: three().map((s, i) => ({ ...s, z: [0.00006, 2.99997, 6.00004][i]! })) }]);
    expect([read(fine).map((t) => t.split(' @')[0]), dims(fine)]).toEqual([['1F +0.1', '2F +3000', 'RF +6000'], ['2999.9 3000', '5999.9']]);
  });

  // 표: 건물 → 왼쪽의 표시들, 알리는 수
  const cases: [string, House, string[], string][] = [
    ['들어 올린 건물은 건물의 0.00에서 잰 높이', { base: 50, storeys: three() }, ['1F ±0 @50000', '2F +3000 @53000', 'RF +6000 @56000'], '어긋남 0 · 바닥판 0 · 모름 0'],
    ['해발로 적었으면 적힌 값 그대로', { storeys: three().map((s) => ({ ...s, said: s.z + 53 })) }, ['1F +53000 @0', '2F +56000 @3000', 'RF +59000 @6000'], '어긋남 0 · 바닥판 0 · 모름 0'],
    ['단위를 잘못 적었지만 제자리에 놓인 층은 놓인 높이', { storeys: three().map((s) => ({ ...s, said: s.z / 1000 })) }, ['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000'], '어긋남 2 · 바닥판 0 · 모름 0'],
    // 두 층의 높이가 0.5 mm 다르면 잘못 적은 값도 같은 기준을 가리킨다(3000.5 − 3.0005와 3000 − 3이 1 mm 안)
    ['높이가 비슷한 두 층이 함께 잘못 적혔어도', { storeys: [...three().slice(0, 2), { name: '2F-B', z: 3.0005, has: floor(3.0005) }].map((s) => ({ ...s, said: s.z / 1000 })) }, ['1F ±0 @0', '2F +3000 @3000', '2F-B +3000.5 @3000.5'], '어긋남 2 · 바닥판 0 · 모름 0'],
    ['모두 0으로 두었어도 같다', { storeys: three().map((s) => ({ ...s, said: 0 })) }, ['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000'], '어긋남 2 · 바닥판 0 · 모름 0'],
    ['하나만 잘못 적었으면 그 층만', { storeys: three().map((s, i) => ({ ...s, said: 53 + (i === 1 ? 4.7 : s.z) })) }, ['1F +53000 @0', '2F +56000 @3000', 'RF +59000 @6000'], '어긋남 1 · 바닥판 0 · 모름 0'],
    ['적지 않은 층은 놓인 높이', { storeys: three().map((s, i) => ({ ...s, said: i === 1 ? null : s.z })) }, ['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000'], '어긋남 0 · 바닥판 0 · 모름 0'],
    // 배치에도 높이가 없으면 적힌 높이가 층의 자리다: 거기 그 층의 바닥도 벽도 없으면 놓지 않는다
    ['단위를 잘못 적었고 배치에도 없으면 놓지 않는다', { loose: true, storeys: three().map((s) => ({ ...s, said: s.z / 1000 })) }, ['1F ±0 @0'], '어긋남 0 · 바닥판 0 · 모름 2'],
    ['1 m 넘게 잘못 적은 층은 놓지 않는다', { loose: true, storeys: three().map((s, i) => ({ ...s, said: i === 1 ? 4 : s.z })) }, ['1F ±0 @0', 'RF +6000 @6000'], '어긋남 0 · 바닥판 0 · 모름 1'],
    ['아무 데도 적지 않은 층은 0에 바닥이 있는 층만', { loose: true, storeys: [{ name: 'SL', z: -0.12, said: null, has: floor(-0.12, 0) }, ...three().map((s) => ({ ...s, said: null }))] }, ['1F ±0 @0'], '어긋남 0 · 바닥판 0 · 모름 3'],
    // 바닥판만 든 지붕층은 윗층의 바닥판만 든 1층과 꼴이 같다. 같은 높이에 바닥이 있는 층이 따로 있으면 1층이 아니다
    ['바닥판만 든 지붕층의 높이를 0으로 두었으면 놓지 않는다', { loose: true, storeys: [three()[0]!, { name: 'M', z: 2.4, has: [['IfcFurniture', 1, 1, 2.4, 2, 5, 3]] }, { name: 'RF', z: 3, said: 0, has: floor(3, 0) }] }, ['1F ±0 @0', 'M +2400 @2400'], '어긋남 0 · 바닥판 0 · 모름 1'],
    ['200 mm 어긋난 것은 적힌 대로 놓고 바닥판과 다르다고 말한다', { loose: true, storeys: three().map((s, i) => ({ ...s, said: i === 1 ? 3.2 : s.z })) }, ['1F ±0 @0', '2F +3200 @3200', 'RF +6000 @6000'], '어긋남 0 · 바닥판 1 · 모름 0'],
    // 요소가 없는 층
    ['지붕층이 비었어도 그 높이에 바닥판이 있으면 놓는다', { storeys: [three()[0]!, { name: '2F', z: 3, has: [...floor(3), ...floor(6, 0)] }, { name: 'RF', z: 6 }] }, ['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000'], '어긋남 0 · 바닥판 0 · 모름 0'],
    ['아무것도 없는 높이의 빈 층은 세기만', { storeys: [...three(), { name: 'PH', z: 9 }, { name: 'M', z: 4.5 }] }, ['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000'], '어긋남 0 · 바닥판 0 · 모름 2'],
    ['다른 층의 높이를 그대로 둔 빈 층도', { storeys: [...three(), { name: 'RF2', z: 0 }] }, ['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000'], '어긋남 0 · 바닥판 0 · 모름 1'],
    ['윗층의 바닥판만 든 층과 설비만 든 층', { storeys: [{ name: '1F', z: 0, has: floor(3, 0) }, { name: '2F', z: 3, has: [['IfcDuctSegment', 0, 2, 5.4, 8, 4, 5.8]] }, { name: '3F', z: 6, has: floor(6) }] }, ['1F ±0 @0', '2F +3000 @3000', '3F +6000 @6000'], '어긋남 0 · 바닥판 0 · 모름 0'],
  ];
  it.each(cases)('%s', (_, house, want, count) => {
    const m = draw([house]);
    expect([read(m), said(m.counts).startsWith(count) ? count : said(m.counts)]).toEqual([want, count]);
  });

  it('tells how far the cut slabs are from the stated heights, unless a finish fills the gap', () => {
    const bare = draw([{ storeys: three({ off: 0.05 }).map((s, i) => (i === 2 ? { ...s, has: floor(6, 0, { off: 0.12 }) } : s)) }]);
    expect([bare.counts.off, bare.counts.most]).toEqual([3, 0.12]);
    const finished = draw([{ storeys: three({ off: 0.05 }).map((s): Storey => ({ ...s, has: [...s.has!, ['IfcCovering', 0.2, 0.2, s.z - 0.05, 7.8, 5.8, s.z]] })) }]);
    expect([finished.counts.off, finished.counts.most]).toEqual([0, 0]);
  });

  it('spreads close storeys apart but keeps every triangle at its height', () => {
    const m = draw([{ storeys: [...three(), { name: '2SL', z: 2.95, has: [['IfcSlab', 0, 0, 2.8, 8, 6, 2.95]] }, { name: '2F 단차', z: 2.9, has: [['IfcSlab', 0, 0, 2.7, 3, 6, 2.9]] }] }]);
    expect(read(m)).toEqual(['1F ±0 @0', '2F 단차 +2900 @2900', '2SL +2950 @2950', '2F +3000 @3000', 'RF +6000 @6000']);
    const ys = m.tags.texts.map((t) => t.y).sort((a, b) => a - b);
    expect(ys.slice(1).filter((y, i) => y - ys[i]! < 200)).toEqual([]);
    expect(spread([0, 1, 1.1, 1.2, 5], 0.5).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0.6, 1.1, 1.6, 5]);
    expect(spread([3, 7], 0.5)).toEqual([3, 7]);
  });
});

describe('여러 동과 섹션 박스', () => {
  const tower = (name: string, x: number, hs: number[], w = 8): House => ({ name, storeys: hs.map((z, i) => ({ name: i === hs.length - 1 ? 'RF' : `${i + 1}F`, z, has: floor(z, (hs[i + 1] ?? z) - z, { x, w }) })) });

  it('never mixes towers of different storey heights in one row', () => {
    const m = draw([tower('A동', 0, [0, 3, 6]), tower('B동', 14, [0, 4, 7.5])]);
    expect([read(m), read(m, '오른쪽')]).toEqual([['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000'], ['1F ±0 @0', '2F +4000 @4000', 'RF +7500 @7500']]);
    expect(dims(m).sort()).toEqual(['3000 3000', '4000 3500', '6000', '7500']);
    // 어느 건물의 줄인지 위에 적는다
    const titles = m.tags.texts.filter((t) => /동$/.test(t.text));
    expect(titles.map((t) => [t.text, t.x < 0])).toEqual([['A동', true], ['B동', false]]);
    // 한 건물에 담겨 있어도 가로로 떨어져 있으면 두 줄이고, 1층을 함께 쓰면 두 줄에 모두 있다. 처마가 겹친 것(0.7 m)은 겹친 것이 아니다
    const [a, b] = [tower('', 0, [3, 6, 9], 8.4), tower('', 8, [3, 7, 11], 10)].map((h, i) => h.storeys.map((s) => ({ ...s, name: `${'AB'[i]}-${s.name}` })));
    const one = draw([{ storeys: [{ name: '1F', z: 0, has: floor(0, 3, { w: 18 }) }, ...a!, ...b!] }]);
    expect([read(one), read(one, '오른쪽')]).toEqual([
      ['1F ±0 @0', 'A-1F +3000 @3000', 'A-2F +6000 @6000', 'A-RF +9000 @9000'],
      ['1F ±0 @0', 'B-1F +3000 @3000', 'B-2F +7000 @7000', 'B-RF +11000 @11000'],
    ]);
    expect(one.tags.texts).toHaveLength(8);
  });

  it('shares one row between towers of the same heights, and names both', () => {
    const m = draw([tower('A동', 0, [0, 3, 6]), { ...tower('B동', 14, [0, 3]), storeys: [{ name: '로비', z: 0, has: floor(0, 3, { x: 14 }) }, { name: 'RF', z: 3, has: floor(3, 0, { x: 14 }) }] }]);
    expect([read(m), read(m, '오른쪽')]).toEqual([['1F · 로비 ±0 @0', '2F · RF +3000 @3000', 'RF +6000 @6000'], []]);
    expect(m.tags.texts).toHaveLength(3);
  });

  it('puts a middle tower between its neighbours only where there is room', () => {
    const row = (gap: number): LevelMarks => draw([0, 1, 2].map((i) => tower(`${i + 1}동`, i * (8 + gap), [0, 3 + i / 2])));
    const [wide, tight] = [row(6), row(1)];
    expect(marks(wide).filter((x) => x.x > 8000 && x.x < 14000).map((x) => x.text)).toEqual(['1F ±0', 'RF +3500']);
    expect([wide.counts.crammed, tight.counts.crammed, marks(tight).length]).toEqual([0, 1, 4]);
  });

  it('leaves out a tower that is only seen beyond the cut, and counts it', () => {
    const back: Storey[] = [0, 4, 7.5].map((z, i) => ({ name: `뒤 ${i + 1}F`, z, has: floor(z, i < 2 ? 3 : 0, { y: 12 }) }));
    const m = draw([{ storeys: [...three(), ...back] }]);
    // 뒤 1F는 1F와 같은 높이라 세지 않는다
    expect([read(m), m.counts.behind]).toEqual([['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000'], 2]);
    // 트인 홀: 2층의 요소는 자른 자리의 앞뒤에만 있다
    const split: [string, ...Box][] = [['IfcSlab', 0, 0, 2.8, 8, 1.5, 3], ['IfcSlab', 0, 4.5, 2.8, 8, 6, 3]];
    const hall = draw([{ storeys: three().map((s, i) => (i === 1 ? { ...s, has: split } : s)) }]);
    expect([read(hall), hall.counts.behind]).toEqual([['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000'], 0]);
    // 아무 층도 자르지 않은 면(입면도)이면 앞에 가린 층까지
    const face: [string, ...Box] = ['IfcCurtainWall', -1, -0.3, 0, 9, -0.2, 7];
    const front = draw([{ storeys: three().map((s, i) => (i ? s : { ...s, has: [...s.has!, face] })) }], { at: -1, clip: [-2, -1, 10, 9] });
    expect(read(front)).toEqual(['1F ±0 @0', '2F +3000 @3000', 'RF +6000 @6000']);
  });

  it('keeps to the section box and to the shown storeys', () => {
    expect(read(draw([{ storeys: three() }], { clip: [-1, 2.5, 9, 6] }))).toEqual(['2F +3000 @3000', 'RF +6000 @6000']);
    expect(read(draw([{ storeys: three() }], { clip: [-1, 1, 9, 2.5] }))).toEqual([]);
    expect(read(draw([{ storeys: three() }], { hide: ['2F'] }))).toEqual(['1F ±0 @0', 'RF +6000 @6000']);
  });

  it('stands next to the building, not at the edge of the terrain, and clear of the grid', () => {
    const plain = draw([{ storeys: three() }]);
    const wide = draw([{ storeys: three() }], { site: [['IfcGeographicElement', -60, -40, -1, 90, 40, -0.2]] });
    expect(wide.tags).toEqual(plain.tags);
    const line = { points: [-900, -1000, -900, 7000], closed: false };
    const tag = { text: '1', x: -900, y: 7225, height: 300, width: 255 };
    const grid = draw([{ storeys: three() }], { grids: [{ id: 1, layer: 'IfcGrid', lines: [line], tags: [tag] }] });
    expect(grid.dims.lines.concat(grid.tags.lines).flatMap(points).filter(([x]) => x >= -900)).toEqual([]);
    expect(read(grid)).toEqual(read(plain));
  });
});

describe('지붕층이 적히지 않은 파일의 맨 위층(76차)', () => {
  /** 두 층과, 2층에 담은 지붕들. slab은 윗면이 z인 두께 0.2의 바닥판 */
  const slab = (z: number, x0 = 0, x1 = 8, cls = 'IfcSlab'): [string, ...Box] => [cls, x0, 0, z - 0.2, x1, 6, z];
  const two = (...roof: [string, ...Box][]): Storey[] => [{ name: '1F', z: 0, has: floor(0) }, { name: '2F', z: 3, has: [...floor(3), ...roof] }];
  const told = (houses: House[], o?: Setup): string => { const m = draw(houses, o); return [...read(m).map((t) => t.replace('지붕 바닥판 윗면', '지붕')), ...read(m, '오른쪽').map((t) => `오른쪽 ${t}`), ...dims(m), `못 함 ${m.counts.odd ?? 0}`].join(' / '); };
  const [plain, none] = ['1F ±0 @0 / 2F +3000 @3000', '3000 / 못 함'];
  const roofed = (z: number, odd = 0): string => `${plain} / 지붕 +${z} @${z} / 3000 ${z - 3000} / ${z} / 못 함 ${odd}`;
  const cases: [string, House[], string, Setup?][] = [
    ['평평한 지붕 바닥판', [{ storeys: two(slab(6)) }], roofed(6000)],
    ['IfcRoof로 적은 지붕', [{ storeys: two(slab(5.9, -0.5, 8.5, 'IfcRoof')) }], roofed(5900)],
    ['둘로 나눈 바닥판도 함께 덮으면 하나다', [{ storeys: two(slab(6, 0, 3), slab(6, 3, 8)) }], roofed(6000)],
    ['마감이 위에 있어도 바닥판의 윗면이다', [{ storeys: two(slab(6), slab(6.1, 0, 8, 'IfcCovering')) }], roofed(6000)],
    ['작은 옥탑의 지붕은 보지 않는다', [{ storeys: two(slab(6), slab(8.5, 1, 3)) }], roofed(6000)],
    ['지붕층이 있으면 전과 같다', [{ storeys: [...three().slice(0, 2), { name: 'RF', z: 6, has: [...floor(6, 0), slab(6.1)] }] }], '1F ±0 @0 / 2F +3000 @3000 / RF +6000 @6000 / 3000 3000 / 6000 / 못 함 0'],
    ['그 위에 빈 층이 적혀 있어도', [{ storeys: [...two(slab(6)), { name: '빈 층', z: 12 }] }], roofed(6000)],
    ['지붕이 없으면 말하지 않는다', [{ storeys: two() }], `${plain} / ${none} 0`],
    ['계단참과 다락의 낮은 바닥판은 지붕이 아니다', [{ storeys: two(slab(4.5)) }], `${plain} / ${none} 0`],
    ['높이가 둘인 지붕', [{ storeys: two(slab(6, 0, 4), slab(6.5, 4, 8)) }], `${plain} / ${none} 1`],
    ['위아래로 겹친 바닥판', [{ storeys: two(slab(6), slab(9)) }], `${plain} / ${none} 1`],
    ['좁은 차양뿐인 층', [{ storeys: two(slab(6, 0, 3)) }], `${plain} / ${none} 1`],
    ['층이 하나인 창고', [{ storeys: [{ name: '1F', z: 0, has: [...floor(0, 4), slab(4.2)] }] }], '1F ±0 @0 / 지붕 +4200 @4200 / 4200 / 못 함 0'],
    // 1층에 담은 바닥판(윗면 3 m)은 숨긴 2층의 바닥이다
    ['위층을 숨긴 단면', [{ storeys: [{ name: '1F', z: 0, has: [...floor(0), slab(3)] }, { name: '2F', z: 3, has: floor(3) }] }], '1F ±0 @0 / 못 함 0', { hide: ['2F'] }],
    ['섹션 박스가 지붕 밑에서 끊긴 단면', [{ storeys: two(slab(6)) }], `${plain} / ${none} 0`, { clip: [-1, -1, 9, 5] }],
    ['해발로 적은 파일은 같은 기준으로', [{ storeys: two(slab(6)).map((s) => ({ ...s, said: s.z + 53 })) }], '1F +53000 @0 / 2F +56000 @3000 / 지붕 +59000 @6000 / 3000 3000 / 6000 / 못 함 0'],
    ['층의 높이가 같은 두 동은 지붕도 같아야 한 줄이다', [{ name: 'A', storeys: two(slab(6)) }, { name: 'B', storeys: [{ name: '1F', z: 0, has: floor(0, 3, { x: 20 }) }, { name: '2F', z: 3, has: [...floor(3, 3, { x: 20 }), slab(6.4, 20, 28)] }] }], `${plain} / ${none} 1`],
  ];
  it('자른 지붕 바닥판의 윗면까지 줄을 잇고, 높이를 하나로 말할 수 없으면 놓지 않고 센다', () => {
    expect(cases.flatMap(([name, houses, want, o]) => { const got = told(houses, o); return got === want ? [] : [`${name}: ${got} ≠ ${want}`]; })).toEqual([]);
  });
});

describe('저장한 뒤의 알림', () => {
  const none: LevelCounts = { marks: 0, values: 0, moved: 0, off: 0, most: 0, unknown: 0, behind: 0, crammed: 0 };
  const say = (c: Partial<LevelCounts> | null): string[] => levelsText(c && { ...none, ...c }, { name: 'MILLIMETRE', toMetre: 1e-3 }).map(([kind, t]) => `${kind}: ${t.split('.')[0]}`);
  it('says what was put in, what was left out and why', () => {
    expect(say({ marks: 4, values: 4 })).toEqual(['info: 단면의 바깥에 층 높이 4개와 층 사이의 치수 4개를 넣었습니다']);
    expect(say({ marks: 1 })).toEqual(['info: 단면의 바깥에 층 높이 1개를 넣었습니다']);
    expect(say({})).toEqual(['warn: 이 단면에는 높이를 적을 층이 없습니다']);
    expect(say(null)).toEqual(['info: 층 높이는 세로로 자른 단면에만 넣습니다']);
    expect(say({ marks: 2, values: 3, roofs: 1, odd: 2 }).slice(1)).toEqual(['info: 지붕층의 높이가 없어, 자른 지붕 바닥판의 윗면 높이를 함께 적었습니다', 'info: 맨 위층 2곳은 층고를 넣지 않았습니다']);
    expect(say({ unknown: 2 })).toEqual(['warn: 층 2개는 높이를 확인할 수 없어 넣지 않았습니다']);
    expect(say({ marks: 3, values: 3, moved: 1, off: 2, most: 0.05, behind: 1, crammed: 1 }).slice(1)).toEqual([
      'warn: 층 1개는 파일에 적힌 높이(Elevation)가 층이 놓인 자리와 다릅니다',
      'info: 층 2개는 자른 바닥판의 윗면이 층 높이와 다릅니다(가장 큰 차이 50 mm)',
      'info: 층 1개는 자른 자리에 없고 그 너머로만 보여 높이를 넣지 않았습니다',
      'warn: 건물 1채는 옆에 자리가 없어 층 높이를 넣지 않았습니다',
    ]);
  });
});
