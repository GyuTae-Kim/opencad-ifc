/**
 * 입면도 네 방향(85차 — elevation.ts · facade.ts · levelmarks.ts의 지붕). 앞에 한 층, 6 m 뒤에 두 층짜리가 선 집을 부재의 표(mm)에서 짓고 진짜 모델 워커로 읽는다. 답은 그 표에서 손으로 냈다.
 * 화면에서 저장하는 길은 planmore.test.ts, 도면 묶음은 drawset.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { facadeText, planDxf, type Drawing } from '../../src/app/dxf';
import { elevationsOf, sidesOf } from '../../src/app/elevation';
import { above, sideBySide, skyline } from '../../src/app/facade';
import { facadeFaces } from '../../src/app/facadehatch';
import { loopArea } from '../../src/app/beyond';
import { planElements, toEnd, type PlanCut, type PlanLine } from '../../src/app/plancut';
import { Sheet } from '../../src/app/sheet';
import { elevationRows } from '../../src/app/joinerybook';
import { PLAIN } from '../../src/app/roomtext';
import { Visibility } from '../../src/app/visibility';
import { file, type Opts, type Part } from './house';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem } from './thermhouse';

const [DOOR, WIN] = ['$,2100.,900.,$,$,$', '$,1200.,1500.,$,$,$'];
/** 앞집의 남쪽 벽에 문(x 1000 ~ 1900)과 창(3000 ~ 4500), 뒷집의 남쪽 벽에 층마다 창(5000 ~ 6500). 창틀은 개구부에 꼭 맞는 상자 하나다 */
const HOUSE: Part[] = [
  { g: 1, size: [8000, 200, 3000], cuts: [{ g: 501, at: [1000, 0, 0], size: [900, 200, 2100] }, { g: 502, at: [3000, 0, 900], size: [1500, 200, 1200] }] },
  { g: 2, at: [0, 3800, 0], size: [8000, 200, 3000] },
  { g: 3, at: [0, 200, 0], size: [200, 3600, 3000] },
  { g: 4, at: [7800, 200, 0], size: [200, 3600, 3000] },
  { g: 5, cls: 'IFCDOOR', object: '문', at: [1000, 60, 0], size: [900, 80, 2100], tail: DOOR },
  { g: 6, cls: 'IFCWINDOW', object: '창', at: [3000, 60, 900], size: [1500, 80, 1200], tail: WIN },
  ...([1, 2] as const).flatMap((storey): Part[] => [
    { g: storey * 10 + 1, storey, at: [0, 10000, 0], size: [8000, 200, 3000], cuts: [{ g: storey * 10 + 503, at: [5000, 0, 900], size: [1500, 200, 1200] }] },
    { g: storey * 10 + 2, storey, at: [0, 13800, 0], size: [8000, 200, 3000] },
    { g: storey * 10 + 3, storey, at: [0, 10200, 0], size: [200, 3600, 3000] },
    { g: storey * 10 + 4, storey, at: [7800, 10200, 0], size: [200, 3600, 3000] },
    { g: storey * 10 + 5, storey, cls: 'IFCWINDOW', object: '창', at: [5000, 10060, 900], size: [1500, 80, 1200], tail: WIN },
  ]),
  // 뒷집의 박공지붕: 3 · 4 · 5로 기운 바닥판 둘(두께 150). 윗면은 6000 + 120에서 7500 + 120까지
  { g: 31, storey: 2, cls: 'IFCSLAB', at: [0, 10000, 3000], size: [8000, 2500, 150], axes: [[1, 0, 0], [0, -0.6, 0.8]] },
  { g: 32, storey: 2, cls: 'IFCSLAB', at: [0, 12000, 4500], size: [8000, 2500, 150], axes: [[1, 0, 0], [0, 0.6, 0.8]] },
];
/** 대지에 바로 든 나무와, 앞이 300 높은 지형 */
const TREE: Part = { g: 41, storey: 0, cls: 'IFCBUILDINGELEMENTPROXY', at: [2000, -3000, 0], size: [300, 300, 5000] };
const SOIL: Part = { g: 42, storey: 0, cls: 'IFCGEOGRAPHICELEMENT', at: [-1500, -9000, -2000], size: [20000, 40000, 2300] };

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const load = async (parts: readonly Part[], opts?: Opts): Promise<Opened> => {
  const o = await opened(file(parts, opts));
  all.push(o);
  return o;
};
const hostOf = (o: Opened): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
const sides = (host: CutHost, turn = 0, narrow = false) => elevationsOf(host, { turn, narrow, index: host.index }, new Counted(host));
const live = (): boolean => false;
/** i째 방향(앞 · 오른쪽 · 뒤 · 왼쪽)의 도면 */
const view = async (host: CutHost, i: number, turn = 0): Promise<Drawing> => (await sides(host, turn).picks[i]!.draw(false, live, false, true))!;
/** 보이는 선의 토막들(mm) */
const segs = (plan: Pick<PlanCut, 'beyond'>): number[][] => plan.beyond!.flatMap((e) => e.lines).flatMap(({ points: p, closed }) => Array.from({ length: p.length / 2 - (closed ? 0 : 1) }, (_, i) => [p[i * 2]!, p[i * 2 + 1]!, p[(i * 2 + 2) % p.length]!, p[(i * 2 + 3) % p.length]!]));
/** 점을 지나는 선이 있는지 */
const on = (list: readonly number[][], x: number, y: number): boolean => list.some(([a, b, c, d]) => ((l) => Math.abs((c! - a!) * (y - b!) - (d! - b!) * (x - a!)) < 0.5 * l && (x - a!) * (c! - a!) + (y - b!) * (d! - b!) > -0.5 * l && (x - c!) * (a! - c!) + (y - d!) * (b! - d!) > -0.5 * l)(Math.hypot(c! - a!, d! - b!)));
/** 네모의 네 변의 가운데마다 선이 있는지 */
const rim = (list: readonly number[][], [x0, y0, x1, y1]: readonly [number, number, number, number]): boolean[] => [[(x0 + x1) / 2, y0], [x1, (y0 + y1) / 2], [(x0 + x1) / 2, y1], [x0, (y0 + y1) / 2]].map(([x, y]) => on(list, x!, y!));
const marks = (d: PlanCut): string[] => (d.signs ?? []).map((e) => ((t) => `${t.text} ${Math.round(t.x)},${Math.round(t.y)}`)(e.texts[0]!));
const levels = (d: PlanCut): string[] => d.levels!.texts.map((t) => t.text);

let o: Opened;
beforeAll(async () => void (o = await load([...HOUSE, TREE])));

describe('네 방향', () => {
  it('앞에서 보면 앞집의 문과 창, 지붕 너머로 뒷집 2층의 창이 보인다. 앞집에 가린 창은 선도 번호도 없다', async () => {
    const { plan, counts } = (await view(hostOf(o), 0)).dress(true);
    const list = segs(plan);
    expect([[1000, 0, 1900, 2100], [3000, 900, 4500, 2100], [5000, 3900, 6500, 5100]].map((r) => rim(list, r as [number, number, number, number]))).toEqual([[true, true, true, true], [true, true, true, true], [true, true, true, true]]);
    expect(rim(list, [5000, 900, 6500, 2100])).toEqual([false, false, false, false]);
    // 문은 가운데에, 창도 가운데에(꼭 맞는 틀이라 창의 선은 벽의 선에 겹쳐 남지 않는다)
    expect(marks(plan)).toEqual(['D1 1450,1050', 'W1 3750,1500', 'W1 5750,4500']);
    expect(levels(plan)).toEqual(['1층 ±0', '2층 +3000', '처마 +6120', '용마루 +7620']);
    expect(plan.dims!.texts.map((t) => t.text)).toEqual(['3000', '3120', '1500', '7620']);
    expect(counts.facade).toMatchObject({ marks: { said: 3, tight: 0, unseen: 0 }, ground: false, out: 1 });
    expect(facadeText(counts.facade!, o.index.lengthUnit).map(([, t]) => t)).toEqual(['입면도의 바깥에 층 높이와 층 사이의 치수를 넣었습니다.', '지붕의 높이는 지붕의 윗면에서 잰 값입니다.', '입면도의 문과 창 3곳에 창호표와 같은 번호를 붙였습니다.', '건물에 들지 않은 요소 1개(대지의 나무와 담 등)는 그리지 않았습니다.']);
  });

  it('표로는 층의 높이와, 입면도마다 번호를 붙인 문과 창의 수를 적는다. 가려진 창은 세지 않는다(109차)', async () => {
    const host = hostOf(o);
    const { plan } = (await view(host, 0)).dress(true);
    const { survey } = (await new Counted(host).joinery(live))!;
    const [head, ...rows] = elevationRows([{ title: '앞쪽 입면도', plan }], survey, o.index.storeys, o.index.lengthUnit);
    expect(rows).toEqual([
      ['층의 높이', '', '1층', 0, 3000, '', '', '', null, null, null, null], ['층의 높이', '', '2층', 3000, null, '', '', '', null, null, null, null],
      // 0.9 × 2.1, 1.5 × 1.2 × 2: 뒷집 1층의 창은 앞집에 가렸다
      ['입면도의 문과 창', '앞쪽 입면도', '', null, null, 'D1', '문', '문', 900, 2100, 1.89, 1], ['입면도의 문과 창', '앞쪽 입면도', '', null, null, 'W1', '창', '창', 1500, 1200, 3.6, 2],
    ]);
    expect([head!.length, head![10]]).toEqual([12, '개구부의 넓이 (m²)']);
  });

  it('뒤에 아무것도 없는 데를 지나는 선이 윤곽이다. 종이와 DXF에서 땅 선 · 윤곽 · 보이는 선의 굵기가 다르다(105차)', async () => {
    const long = (l: readonly PlanLine[]): number => Math.round(segs({ beyond: [{ id: 0, layer: '', lines: [...l] }] }).reduce((n, [a, b, c, d]) => n + Math.hypot(c! - a!, d! - b!), 0));
    const front = (await view(hostOf(o), 0)).dress(false).plan;
    const split = (p: PlanCut): PlanLine[][] => [true, false].map((x) => p.beyond!.flatMap((e) => e.lines).filter((l) => !!l.rim === x));
    const [rims, seen] = split(front) as [PlanLine[], PlanLine[]];
    // 앞에서 보면 8000 × 7620의 네모 하나가 윤곽이다. 앞집의 위 끝(3000)과 창은 뒷집이 뒤에 있다
    expect([long(rims), on(segs({ beyond: [{ id: 0, layer: '', lines: rims }] }), 4000, 3000), on(segs({ beyond: [{ id: 0, layer: '', lines: seen }] }), 4000, 3000)]).toEqual([2 * (8000 + 7620), false, true]);
    // 옆에서 보면 앞집은 뒷집과 떨어져 네 변이 다 윤곽이다
    const right = split((await view(hostOf(o), 1)).dress(false).plan)[0]!;
    expect(rim(segs({ beyond: [{ id: 0, layer: '', lines: right }] }), [0, 0, 4000, 3000])).toEqual([true, true, true, true]);
    const text = planDxf(front, 1e-3);
    const weights = [...text.slice(text.indexOf('ENTITIES')).matchAll(/\r\n *370\r\n *(-?\d+)/g)].map((m) => m[1]!);
    expect([weights.filter((w) => w === '35').length, weights.filter((w) => w === '18').length, weights.length]).toEqual([rims.length, seen.length, rims.length + seen.length]);
  });

  it('오른쪽 · 뒤 · 왼쪽은 그쪽에 선 사람이 보는 대로 좌우가 놓인다. 옆에서는 박공이, 뒤에서는 뒷집만 보인다', async () => {
    const [right, back, left] = await Promise.all([1, 2, 3].map(async (i) => segs((await view(hostOf(o), i)).dress(false).plan)));
    const wide = (l: readonly number[][]): number[] => [Math.min(...l.flatMap((s) => [s[0]!, s[2]!])), Math.max(...l.flatMap((s) => [s[0]!, s[2]!]))].map((v) => Math.round(v) + 0);
    // 지붕의 윗면은 처마에서 90 나온다
    expect([right, back, left].map((l) => wide(l!))).toEqual([[0, 14090], [-8000, 0], [-14090, 0]]);
    // 용마루는 y 12000
    expect([on(right!, 12000, 7500), on(left!, -12000, 7500), on(back!, -4000, 7620), on(back!, -4000, 3000)]).toEqual([true, true, true, true]);
    // 뒷집의 뒷벽에는 창이 없고, 앞집은 뒷집에 가렸다
    expect([[-6500, 900, -5000, 2100], [-6500, 3900, -5000, 5100], [-4500, 900, -3000, 2100]].flatMap((r) => rim(back!, r as [number, number, number, number]))).not.toContain(true);
  });

  it('이름은 북쪽이 적혀 있으면 그 면이 향하는 방위다. 지도 변환이 진북보다 먼저고, 돌린 건물은 여덟 방위로 적는다', () => {
    const names = (turn: number, north?: [number, number]): string[] => sidesOf(turn, north).map((s) => s.name.replace(' 입면도', ''));
    expect([names(0), names(30), names(0, [0, 1]), names(0, [1, 0]), names(0, [1, 1]), names(40, [0, 1])]).toEqual([
      ['앞쪽', '오른쪽', '뒤쪽', '왼쪽'], ['앞쪽', '오른쪽', '뒤쪽', '왼쪽'], ['남측', '동측', '북측', '서측'], ['동측', '북측', '서측', '남측'], ['남동측', '북동측', '북서측', '남서측'], ['남동측', '북동측', '북서측', '남서측'],
    ]);
    const { picks, notes } = sides({ ...hostOf(o), index: { ...o.index, north: 90, map: { unit: 'm', toMetre: 1, digits: 3, rows: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]] } } } as CutHost);
    expect([picks.map((p) => [p.job.title.what, p.job.tail]), notes]).toEqual([[['남측 입면도', 'elevation-S'], ['동측 입면도', 'elevation-E'], ['북측 입면도', 'elevation-N'], ['서측 입면도', 'elevation-W']], ['방위는 파일에 적힌 지도 좌표의 북쪽에서 셌습니다.']]);
  });

  it('층 하나만 보는 중이어도 모든 층을 그리고, 숨긴 것과 고른 것 밖의 것은 뺀다', async () => {
    const host = hostOf(o);
    const { vis, index, tree } = host;
    const count = async (narrow = false): Promise<number> => (await sides(host, 0, narrow).picks[0]!.draw(false, live, false, false))!.dress(false).plan.beyond!.length;
    const full = await count();
    vis.isolate(tree.subtreeIds(index.storeys[0]!.node), '1층');
    expect(await count()).toBe(full);
    // 1층만 고른 것으로 보면 뒷집의 2층과 지붕이 없다
    expect(await count(true)).toBeLessThan(full);
    vis.showAll();
    vis.hide(tree.subtreeIds(index.storeys[1]!.node));
    const { plan } = (await view(host, 0)).dress(true);
    expect([sides(host).picks[0]!.hidden, marks(plan), Math.max(...segs(plan).flatMap((s) => [s[1]!, s[3]!]))]).toEqual([7, ['D1 1450,1050', 'W1 3750,1500'], 3000]);
  });
});

it('돌려 앉힌 건물은 벽이 놓인 방향에 맞춰 보고, 땅은 맨 앞에서 자른 선이다. 그 아래로 묻힌 선과 번호는 없다', async () => {
  const s = await load([...HOUSE, SOIL], { spin: 30, move: [40_000, 9000, 0] });
  const host = hostOf(s);
  expect(sides(host).notes.at(-1)).toBe('벽이 놓인 방향에 맞춰 30° 돌려 봅니다.');
  expect(sides(host, 12).notes.at(-1)).toBe('「돌리기」에서 고른 12°에 맞춰 봅니다.');
  const { plan, counts } = (await view(host, 0)).dress(true);
  // 돌린 축을 따라 잰 자리에서 집의 왼쪽 귀까지
  const by = 40_000 * Math.cos(Math.PI / 6) + 9000 * Math.sin(Math.PI / 6);
  const list = segs(plan).map(([a, b, c, d]) => [a! - by, b!, c! - by, d!]);
  const [line] = plan.elements[0]!.lines as [PlanLine];
  expect([plan.elements.map((e) => e.layer), line.points.map((v, i) => Math.round(i % 2 ? v : v - by)), line.closed]).toEqual([['IfcGeographicElement'], [-1000, 300, 9000, 300], false]);
  expect([Math.min(...list.flatMap((l) => [l[1]!, l[3]!])), on(list, 1000, 1200), on(list, 1000, 200), on(list, 1450, 2100)].map((v) => (typeof v === 'number' ? Math.round(v) : v))).toEqual([300, true, false, true]);
  expect(plan.signs!.map((e) => ((t) => [t.text, t.x > by && t.y > 300 + t.height / 2])(e.texts[0]!))).toEqual([['D1', true], ['W1', true], ['W1', true]]);
  // 층 높이의 글은 땅 선의 밖이다
  expect(plan.levels!.texts.every((t) => t.x - by + t.width / 2 < -1000)).toBe(true);
  expect([counts.facade!.ground, levels(plan)]).toEqual([true, ['1층 ±0', '2층 +3000', '처마 +6120', '용마루 +7620']]);
});

it('맨 위층의 지붕이 평평하면 그 윗면이고, 곁에 보이는 낮은 동의 용마루를 그 층의 것으로 적지 않는다', async () => {
  const roofs: Part[] = [
    { g: 33, storey: 2, cls: 'IFCSLAB', at: [0, 10000, 2800], size: [8000, 4000, 200] },
    { g: 34, cls: 'IFCSLAB', at: [0, 0, 3000], size: [8000, 2500, 150], axes: [[1, 0, 0], [0, -0.6, 0.8]] },
    { g: 35, cls: 'IFCSLAB', at: [0, 2000, 4500], size: [8000, 2500, 150], axes: [[1, 0, 0], [0, 0.6, 0.8]] },
  ];
  const s = await load([...HOUSE.filter((p) => p.g < 31), ...roofs]);
  expect(levels((await view(hostOf(s), 1)).dress(true).plan)).toEqual(['1층 ±0', '2층 +3000', '지붕 바닥판 윗면 +6000']);
});

it('한 줄로 합친 두 동에서 평평한 지붕이 다른 동의 처마와 용마루 사이면 높이의 차례대로 놓고, 사이의 치수는 음수가 되지 않는다(108차)', async () => {
  // 앞집에 평평한 지붕(윗면 3800), 뒷집에 박공지붕(3120 ~ 4620). 두 집은 건물이 다르고 층의 높이가 같다
  const back = HOUSE.filter((p) => p.storey === 1 && p.g < 15).map((p): Part => ({ ...p, cuts: [] }));
  const lids = HOUSE.filter((p) => p.g > 30).map((p): Part => ({ ...p, storey: 1 }));
  const front = [...HOUSE.slice(0, 4).map((p): Part => ({ ...p, cuts: [] })), { g: 61, cls: 'IFCSLAB', at: [0, 0, 3000], size: [8000, 4000, 800] } satisfies Part];
  const s = await load([...front, ...back, ...lids], { blocks: [{ g: 901, name: '가', has: [...back, ...lids].map((p) => p.g) }, { g: 902, name: '나', has: front.map((p) => p.g) }] });
  const { plan } = (await view(hostOf(s), 1)).dress(true);
  expect([levels(plan), plan.dims!.texts.map((t) => t.text)]).toEqual([['가 1층 · 나 1층 ±0', '처마 +3120', '지붕 바닥판 윗면 +3800', '용마루 +4620'], ['3120', '680', '820', '4620']]);
});

describe('재료의 해치(110차)', () => {
  /** 벽돌 벽(4000 × 3000, 창 1000 × 1200)의 앞에 콘크리트 담(1500 × 1000), 위에 징크 판. 옆으로 선 세 켜의 벽과 재료가 없는 기둥 */
  const items: ThermItem[] = [
    { cls: 'WALL', storey: 0, ring: box(0, 0, 4000, 200), h: 3000, layers: [['벽돌', 90], ['단열재', 20], ['벽돌', 90]], holes: [{ cls: 'WINDOW', ring: box(1000, 0, 1000, 200), z: 900, h: 1200 }] },
    { cls: 'WALL', storey: 0, ring: box(0, -2000, 1500, 150), h: 1000, material: '콘크리트' }, { cls: 'SLAB', storey: 0, ring: box(-300, -300, 4600, 4000), z: 3000, h: 200, material: '징크' },
    { cls: 'WALL', storey: 0, ring: box(4500, 0, 200, 3000), h: 3000, layers: [['벽돌', 90], ['단열재', 20], ['벽돌', 90]] }, { cls: 'COLUMN', storey: 0, ring: box(5000, 0, 300, 300), h: 3000 },
  ];
  it('보이는 면마다 제 재료의 해치이고, 앞의 것이 가린 데와 창과 켜가 드러난 옆면과 재료가 없는 것은 빈다', async () => {
    const own = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }], items }, { unit: 'm', at: [50_000, -3000, 0] }));
    all.push(own);
    const host = hostOf(own);
    const { picks } = sides(host);
    const [plain, hatched] = [await picks[0]!.draw(false, live), await picks[0]!.draw(true, live)].map((d) => d!.dress(false)) as [ReturnType<Drawing['dress']>, ReturnType<Drawing['dress']>];
    const area = (list: PlanCut['fills'] = []): Record<string, number> => list.reduce<Record<string, number>>((m, f) => ({ ...m, [f.mat!]: Number(((m[f.mat!] ?? 0) + f.regions.flat().reduce((s, l) => s + loopArea(l), 0)).toFixed(4)) }), {});
    // 벽돌 12 - 창 1.2 - 담 1.5 + 담이 가린 창의 구석 0.05. 옆으로 선 벽의 마구리(200 × 3000)와 기둥은 빈다
    expect([plain.plan.fills, area(hatched.plan.fills), hatched.counts.hatched]).toEqual([[], { 벽돌: 9.35, 콘크리트: 1.5, 징크: 0.92 }, { mats: ['벽돌', '콘크리트', '징크'], bare: 2, lost: 0 }]);
    // 해치를 넣어도 선은 그대로이고, 종이의 범례와 DXF의 도면층에 재료의 이름이 있다. 나란히 놓으면 함께 옮긴다
    expect([hatched.plan.beyond, hatched.plan.bounds]).toEqual([plain.plan.beyond, plain.plan.bounds]);
    const drawn = (await picks[0]!.draw(true, live))!;
    expect(new Sheet(drawn, { file: '', title: '', date: '', unit: host.index.lengthUnit }, null).mats).toEqual(['벽돌', '징크', '콘크리트']);
    const both = sideBySide([{ title: '가', plan: hatched.plan }, { title: '나', plan: hatched.plan }], 1, PLAIN.wide);
    expect([area(both.fills), both.fills![0]!.regions[0]![0]![0]! < both.fills!.at(-1)!.regions[0]![0]![0]!]).toEqual([{ 벽돌: 18.7, 콘크리트: 3, 징크: 1.84 }, true]);
    expect(new Set(planDxf(both, 1).match(/IfcWall-PATT-\S+/g))).toHaveProperty('size', 2);
    // 땅 선의 밑은 뺀다: 땅이 0.5까지면 벽돌에서 (4 - 1.5) × 0.5
    const elements = planElements(own.b.products, own.b.meshes, () => true, () => 'IfcWall');
    const cut = (y: number): number => ((g) => toEnd(facadeFaces(elements, drawn.cut, g)).faces.reduce((s, f) => s + f.segs.reduce((n, _, i) => (i % 4 ? n : n + (f.segs[i]! * f.segs[i + 3]! - f.segs[i + 2]! * f.segs[i + 1]!) / 2), 0), 0))([{ points: [plain.plan.bounds![0] - 1, y, plain.plan.bounds![2] + 1, y], closed: false }]);
    // 담 0.75, 벽돌 1.25, 옆으로 선 벽 0.1, 기둥 0.15
    expect(cut(0) - cut(0.5)).toBeCloseTo(0.75 + 1.25 + 0.1 + 0.15, 4);
  });
});

describe('땅 선과 나란히 놓기', () => {
  it('겹친 토막들의 맨 윗선은 엇갈리는 데서 갈아타고, 뛰는 데는 곧게 서고, 없는 데서는 끊긴다', () => {
    const list = [0, 0, 10, 10, 0, 6, 10, 6, 10, 2, 14, 2, 18, 5, 16, 5];
    expect(skyline(list, 0, 20)).toEqual([[0, 6, 6, 6, 10, 10, 10, 2, 14, 2], [16, 5, 18, 5]]);
    expect(skyline([3, 1, 3, 9], 0, 20)).toEqual([]);
  });

  it('선은 땅 위에 있는 데만 남는다. 땅이 없는 자리의 것은 그대로다', () => {
    const ground = [[0, 0, 10, 10]];
    const cut = (points: number[], closed = false): number[][] => above(ground, [{ points, closed }], 1e-6).map((l) => l.points.map((v) => Math.round(v * 1e6) / 1e6));
    expect([cut([0, 5, 10, 5]), cut([4, 0, 4, 9]), cut([2, 0, 6, 1]), cut([-5, -5, -1, -5]), cut([0, 5, 10, 5, 10, 20, 0, 20], true)]).toEqual([[[0, 5, 5, 5]], [[4, 4, 4, 9]], [], [[-5, -5, -1, -5]], [[0, 5, 5, 5], [10, 10, 10, 20, 0, 20, 0, 5]]]);
  });

  it('첫 입면도는 제자리에, 다음 것은 오른쪽에 겹치지 않게 놓고 이름을 적는다. 높이는 그대로다', async () => {
    const host = hostOf(o);
    const list = await Promise.all([0, 1].map(async (i) => ({ title: `${i + 1}째`, plan: toEnd((await view(host, i)).dressing(true)).plan })));
    const one = sideBySide(list, 1e-3, PLAIN.wide);
    const [a, b] = list.map((l) => l.plan) as [PlanCut, PlanCut];
    const moved = one.beyond![a.beyond!.length]!.lines[0]!.points;
    const by = moved[0]! - b.beyond![0]!.lines[0]!.points[0]!;
    expect([one.beyond![0]!.lines, moved.map((v, i) => Math.round(i % 2 ? v : v - by)), b.bounds![0] + by > a.bounds![2]]).toEqual([a.beyond![0]!.lines, b.beyond![0]!.lines[0]!.points.map(Math.round), true]);
    expect([one.beyond!.length, one.signs!.length, one.levels!.texts.length]).toEqual([a.beyond!.length + b.beyond!.length, a.signs!.length + (b.signs?.length ?? 0) + 2, 8]);
    expect(planDxf(one, 1e-3)).toMatch(/\r\nIfcBuilding-IDEN\r\n[\s\S]*\r\n1\\U\+C9F8\r\n/);
  });
});
