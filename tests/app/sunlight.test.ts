/**
 * 해와 그늘(112차 — sunpath.ts · sungauge.ts · sunjobs.ts · sunsheet.ts · ifc/model/place.ts): 해의 자리가 손으로 센 것과, 창과 방에 드는 때와 땅의 그늘이 표(mm)에서 낸 답과 같은지. 무작위 집과의 견줌은 README에 적었다. 창은 sundesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookSheets } from '../../src/app/boardbook';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { DrawFiles, type Draft } from '../../src/app/drawfiles';
import { BOARD_PEN } from '../../src/app/joinerysheet';
import { Cover } from '../../src/app/planarea';
import { dayOf, dayText } from '../../src/app/plandays';
import { toEnd } from '../../src/app/plancut';
import { blankSun, clock, degreesIn, hourOf, span, type SunSet, sunSetOf } from '../../src/app/sunbook';
import { spansOf, timesIn, unionOf } from '../../src/app/sungauge';
import { type SunFound, sunOf, sunSite, type SunSite } from '../../src/app/sunjobs';
import { anglesOf, daylight, solarHour, sunWay, turnDay, type Turn, utcOf } from '../../src/app/sunpath';
import { SunBoard } from '../../src/app/sunsheet';
import { Visibility } from '../../src/app/visibility';
import { degreesOf } from '../../src/ifc/model/place';
import { type AssetHouse, assetIfc, type AssetItem, type AssetOpts, type Block } from './assethouse';
import { painted } from './glasshouse';
import { opened, type Opened } from './modelcheck';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const SEOUL = { lat: 37.5, lon: 127 };

describe('해의 자리(손셈)', () => {
  it('진태양시 정오의 높이는 90° − 위도 ± 23.44°이고, 남반구의 해는 북쪽에, 적도의 춘분은 머리 위에, 북극권의 하지 자정은 지평선에 있다', () => {
    const noon = (turn: Turn, spot: { lat: number; lon: number }, hour = 12): { high: number; way: number } => anglesOf(sunWay(spot, turnDay(turn, 2026, spot), hour));
    expect([noon('winter', SEOUL).high, noon('spring', SEOUL).high, noon('summer', SEOUL).high].map((v) => Math.round(v * 10) / 10)).toEqual([29.1, 52.3, 75.9]);
    expect(noon('winter', SEOUL).way).toBeCloseTo(180, 1);
    expect(Math.cos((noon('winter', { lat: -33.9, lon: 151 }).way * Math.PI) / 180)).toBeCloseTo(1, 5);
    expect(noon('winter', { lat: -33.9, lon: 151 }).high).toBeCloseTo(79.5, 0);
    expect(noon('spring', { lat: 0, lon: 0 }).high).toBeGreaterThan(89.7);
    expect(noon('summer', { lat: 66.56, lon: 25 }, 0).high).toBeCloseTo(0, 1);
    expect([daylight({ lat: 70, lon: 25 }, turnDay('summer', 2026, SEOUL)), daylight({ lat: 70, lon: 25 }, turnDay('winter', 2026, SEOUL))]).toEqual([[0, 24], null]);
  });
  it('표준시와 진태양시를 가른다: 서울의 한국 표준시 정오에는 해가 아직 정남의 동쪽이다. 네 날은 그곳의 날이다', () => {
    const kst = { ...SEOUL, zone: 9 };
    const day = turnDay('winter', 2026, kst);
    // 127 ÷ 15 − 9 = −32분, 그날의 균시차 +2분쯤
    expect(clock(solarHour(kst, utcOf(kst, day, 12)))).toBe('11:30');
    expect(anglesOf(sunWay(kst, day, 12)).way).toBeCloseTo(172, 0);
    expect((['spring', 'summer', 'autumn', 'winter'] as const).map((t) => dayText(turnDay(t, 2026, kst)))).toEqual(['2026-03-20', '2026-06-21', '2026-09-23', '2026-12-22']);
    expect(dayText(turnDay('winter', 2026, { lat: 40.7, lon: -74, zone: -5 }))).toBe('2026-12-21');
  });
});

describe('넣고 읽는 글', () => {
  it('파일의 도 · 분 · 초는 첫 수의 부호를 따르고, 사람이 넣는 위도와 시각은 여러 꼴로 읽는다', () => {
    const deg = (l: number[], most = 180): (number | boolean)[] | undefined => ((d) => d && [Number(d.deg.toFixed(6)), d.mixed])(degreesOf(l, most));
    expect([deg([37, 33, 59, 400000]), deg([-50, -58, -33, -110400]), deg([-33, 52, 10]), deg([0, -7, -39]), deg([91, 0, 0], 90), deg([37, 33])]).toEqual([[37.566500, false], [-50.975864, false], [-33.869444, true], [-0.1275, false], undefined, undefined]);
    expect(["37°33'59\"N", '37 33 59', '37.5665', '−33.87', '33 52 10 S', '37,5', '3733', '37.5 10', '37 61', '-33 S', '126 E'].map((t) => ((v) => v && Number(v.toFixed(4)))(degreesIn(t, true)))).toEqual([37.5664, 37.5664, 37.5665, -33.87, -33.8694, 37.5, undefined, undefined, undefined, undefined, undefined]);
    expect(['9', '9:30', '9.5', '24', '24:30', '9:75', 'x'].map(hourOf)).toEqual([9, 9.5, 9.5, 24, undefined, undefined, undefined]);
    expect([clock(9.999, 'late'), clock(9.999, 'early'), span(2), span(1.9999), span(1.999)]).toEqual(['10:00', '09:59', '2:00', '2:00', '1:59']);
    expect(sunSetOf({ lat: 99, lon: 127, zone: 'solar', step: 7, part: 'x', at: 9, boxes: [{ side: 'up', gap: 1, wide: 1, deep: 1, high: 0, slide: 0 }, { side: 'up', gap: 1, wide: 1, deep: 1, high: 2, slide: 0 }] })).toEqual({ ...blankSun(), lon: 127, zone: 'solar', at: 9, boxes: [{ side: 'up', gap: 1, wide: 1, deep: 1, high: 2, slide: 0 }] });
  });
  it('바뀌는 때를 걸음의 사이에서 찾고, 맞닿은 때를 잇는다', () => {
    const on = (h: number): boolean => (h > 9.123 && h < 10.4) || h > 11.95;
    const times = timesIn(9, 12, 7);
    const got = spansOf((d) => on(d[0]), times, times.map((h) => [h, 0, 0] as const), (h) => [h, 0, 0]);
    expect([times.length, times.at(-1), got.map((s) => s.map((v) => Number(v.toFixed(2))))]).toEqual([27, 12, [[9.12, 10.4], [11.95, 12]]]);
    expect(unionOf([[[9, 10], [11, 12]], [[9.5, 10.5]], [[12, 13]]])).toEqual([[9, 10.5], [11, 13]]);
  });
});

/** 8 × 6 m의 두 층: 남쪽(−Y)에 1층 거실과 2층 침실의 창, 북쪽에 1층 부엌의 창, 천창 없음. 2층 바닥판은 남쪽으로 2 m 나온 발코니다. 남쪽 10 m 앞에 옆 건물 */
const box = (...b: number[]): Block => b as unknown as Block;
const win = (name: string, storey: number, b: Block): AssetItem => ({ cls: 'WINDOW', storey, box: b, name });
const SOUTH = box(3000, -200, 2000, 200, 900, 1200);
const BESIDE = { storey: 0, cls: 'BUILDINGELEMENTPROXY', box: box(-20_000, -22_200, 48_000, 10_000, 0, 9000) };
const house = (more: NonNullable<AssetHouse['walls']> = []): AssetHouse => ({
  storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }],
  rooms: [{ key: 'A', storey: 0, no: '101', name: '거실', ring: [[0, 0], [8000, 0], [8000, 3000], [0, 3000]], h: 2600 }, { key: 'B', storey: 0, no: '102', name: '부엌', ring: [[0, 3200], [8000, 3200], [8000, 6000], [0, 6000]], h: 2600 }, { key: 'C', storey: 1, no: '201', name: '침실', ring: [[0, 0], [8000, 0], [8000, 6000], [0, 6000]], h: 2600 }],
  items: [win('남1', 0, SOUTH), win('남2', 1, SOUTH), win('북1', 0, box(3000, 6000, 2000, 200, 900, 1200)), win('안', 0, box(1000, 3000, 1000, 200, 900, 1200)), win('묻힘', 1, box(7000, 6050, 400, 100, 900, 400))],
  walls: [...[0, 1].flatMap((storey) => [{ storey, box: box(-200, -200, 8400, 200, 0, 2800), fits: [storey ? '남2' : '남1'] }, { storey, box: box(-200, 6000, 8400, 200, 0, 2800), ...(storey ? {} : { fits: ['북1'] }) }, { storey, box: box(-200, 0, 200, 6000, 0, 2800) }, { storey, box: box(8000, 0, 200, 6000, 0, 2800) }]), { storey: 0, box: box(0, 3000, 8000, 200, 0, 2800), fits: ['안'] }, { storey: 0, cls: 'SLAB', box: box(-200, -2200, 8400, 8400, 2800, 200) }, { storey: 1, cls: 'SLAB', box: box(-200, -200, 8400, 6400, 2800, 200) }, ...more],
});
const siteOf = async (h: AssetHouse, opts?: AssetOpts): Promise<SunSite> => {
  const o = await opened(assetIfc(h, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  return (await sunSite(host, () => false, new Counted(host)))!;
};
const answer = async (site: SunSite, set: Partial<SunSet>): Promise<Required<SunFound>> => (await sunOf(site, { ...blankSun(), year: 2026, zone: 'solar', ...set }, () => false)) as Required<SunFound>;
const hours = (f: Required<SunFound>): Record<string, number> => Object.fromEntries(f.sun.rows.map((r) => [r.of.name, Number(r.all.toFixed(2))]));
const SPOT = { lat: [37, 30, 0], lon: [127, 0, 0] };

describe('창과 방에 드는 해', () => {
  let site: SunSite;
  beforeAll(async () => {
    site = await siteOf(house(), { spot: SPOT, north: [0, 1] });
  });
  it('남쪽 창에는 동지의 낮 내내, 북쪽 창에는 들지 않는다. 두 방 사이의 창은 고를 때만 세고, 뚫지 않은 벽에 묻힌 창은 0시간이라 하지 않는다', async () => {
    const f = await answer(site, { need: 2 });
    // 남2는 처마가 없고 앞이 트였다: 벽의 가운데 깊이라 창의 옆 선이 아침저녁을 조금 가린다
    const { all: free } = f.sun.rows.find((r) => r.of.name === '남2')!;
    expect([f.lack, dayText(f.sun.day), free > 8.8 && free < 9.42, hours(f)['북1'], Object.hasOwn(hours(f), '안')]).toEqual([[], '2026-12-22', true, 0, false]);
    expect(f.sun.rows.map((r) => [r.of.name, r.of.buried, r.lacks]).sort()).toEqual([['남1', false, false], ['남2', false, false], ['묻힘', true, false], ['북1', false, true]]);
    expect(f.sun.rooms.map((r) => [site.rooms[r.room]!.number, r.rows.length, r.least, r.lacks]).sort()).toEqual([['101', 1, false, false], ['102', 1, false, true], ['201', 2, true, false]]);
    expect((await answer(site, { inner: true })).sun.rows).toHaveLength(5);
  });
  it('하지 정오에는 발코니가 1층 남쪽 창을 가리고, 동지에는 가리지 않는다', async () => {
    // 유리는 발코니의 끝에서 2.1 m 안쪽, 가운데 점은 발코니의 밑에서 1.3 m 아래: tan 75.9° × 2.1 = 8.4 > 1.3, tan 29.1° × 2.1 = 1.17 < 1.3
    const noon = { from: 11.9, to: 12.1 };
    expect([hours(await answer(site, { ...noon, day: 'summer' })), hours(await answer(site, noon))].map((o) => [o['남1'], o['남2']])).toEqual([[0, 0.2], [0.2, 0.2]]);
  });
  it('진북을 돌리면 해도 돈다: 북쪽이 도면의 오른쪽이면 남쪽은 왼쪽이라 위와 아래의 창이 아침과 저녁을 나눠 갖는다', async () => {
    // 북이 +X면 동은 −Y다: 아래쪽(−Y) 창은 아침, 위쪽(+Y) 창은 저녁
    const f = await answer(site, { north: 90, day: 'spring' });
    const at = (name: string): number[] => f.sun.rows.find((r) => r.of.name === name)!.spans.flat().map((v) => Math.round(v));
    // 정오 앞뒤로는 해가 벽을 스쳐 벽의 두께가 가린다
    expect([at('남2'), at('북1')]).toEqual([[6, 11], [13, 18]]);
    const turned = await siteOf(house(), { spot: SPOT, north: [1, 0], turn: 90, unit: 'ft', at: [250_000, 480_000, 0] });
    // 집을 시계 반대로 90° 돌리면 아래쪽 창은 오른쪽(북)을 본다
    expect(hours(await answer(turned, { day: 'winter' }))['남2']).toBe(0);
  });
  it('남쪽 앞의 옆 건물은 파일에 있든 네모로 넣든 같게 가린다. 높이는 땅에서 잰다', async () => {
    const near = await siteOf(house([BESIDE]), { spot: SPOT, north: [0, 1] });
    const [a, b] = [await answer(near, {}), await answer(site, { boxes: [{ side: 'down', gap: 10, wide: 48, deep: 10, high: 9, slide: 0 }] })];
    // 정오: 9 m의 그늘은 9 ÷ tan 29.1° = 16.2 m라 12.1 m 앞의 창에서는 2.3 m까지 찬다. 1층 창(1.5 m)은 막히고 2층 창(4.5 m)은 든다
    expect(hours(a)).toEqual(hours(b));
    // 겹친 파일의 옆 건물도
    const [first, second] = [await opened(assetIfc(house(), { spot: SPOT, north: [0, 1] })), await opened(assetIfc({ storeys: [{ name: '1층', z: 0 }], rooms: [], items: [], walls: [BESIDE] }))];
    all.push(first, second);
    const parts = new Map([...second.b.products].flatMap(([id, p]) => (p.bbox ? [[id, { meshes: p.meshes, box: Array.from(p.bbox) }] as const] : [])));
    const t = [0, 1, 2].map((k) => (second.index.shift[k] ?? 0) - (first.index.shift[k] ?? 0));
    const draft = { name: '옆.ifc', tree: second.tree, client: second.c, index: second.index, raw: { meshes: second.b.meshes, boxes: parts }, at: { c: 1, s: 0, t, at: t }, rise: 0, meshes: second.b.meshes, parts, rooms: false, grids: false, gone: () => false } as unknown as Draft;
    const host: CutHost = { index: first.index, tree: first.tree, builder: first.b, vis: new Visibility(first.tree), client: first.c, over: new DrawFiles(first.index, { files: [draft], far: [], storey: null, xray: false }) };
    const both = (await sunSite(host, () => false, new Counted(host)))!;
    expect([hours(await answer(both, {})), both.box.map((v) => Math.round(v * 10) / 10), both.whole[1]]).toEqual([hours(a), site.box.map((v) => Math.round(v * 10) / 10), near.whole[1]]);
    expect([a.sun.rows.find((r) => r.of.name === '남1')!.spans.some(([s, t]) => s < 12 && t > 12), a.sun.rows.find((r) => r.of.name === '남2')!.spans.some(([s, t]) => s < 12 && t > 12)]).toEqual([false, true]);
  });
  it('유리벽은 방마다 창 하나로 센다: 색을 준 막힌 판은 해를 막고, 두 방 사이의 유리 칸막이는 창이 아니다(113차)', async () => {
    const plate = (name: string, x: number, z: number, h: number, within = 'CW'): AssetItem => ({ cls: 'PLATE', storey: 0, box: box(x + 20, -120, 960, 30, z, h), name, within });
    const glass: AssetHouse = {
      storeys: [{ name: '1층', z: 0 }],
      rooms: [0, 1].map((i) => ({ key: String(i), storey: 0, no: `10${i + 1}`, name: '', ring: [[i * 4100, 0], [i * 4100 + 3900, 0], [i * 4100 + 3900, 5000], [i * 4100, 5000]], h: 2600 })),
      walls: [{ storey: 0, box: box(-200, 5000, 8400, 200, 0, 2800) }, { storey: 0, cls: 'SLAB', box: box(-200, -60, 8400, 5260, 2800, 200) }],
      items: [{ cls: 'CURTAINWALL', storey: 0, name: 'CW' }, { cls: 'CURTAINWALL', storey: 0, name: 'IN' }, ...Array.from({ length: 8 }, (_, i) => [plate(`g${i}`, i * 1000, 800, 1900), plate(`p${i}`, i * 1000, 0, 800)]).flat(), { cls: 'PLATE', storey: 0, box: box(3990, 200, 20, 4500, 0, 2600), name: 'in', within: 'IN' }],
    };
    const text = assetIfc(glass, { spot: SPOT, north: [0, 1] });
    const [told, plain] = await Promise.all([painted(text, /^p/), text].map(async (t) => {
      const o = await opened(t);
      all.push(o);
      const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
      return (await sunSite(host, () => false, new Counted(host)))!;
    }));
    const f = await answer(told!, {});
    const rows = f.sun.rows.map((r) => [told!.rooms[r.of.room]!.number, r.of.name, r.of.glass, Math.min(...r.of.pane.points.map((p) => p[2])) > 0.8, r.all > 8.5]);
    expect(rows).toEqual([['101', 'CW', true, true, true], ['102', 'CW', true, true, true]]);
    expect([told!.glazed, told!.curtains, told!.guessed, f.sun.rooms.length]).toEqual([2, 0, 0, 2]);
    // 막힌 판 뒤로는 해가 들지 않고, 색이 없으면 모두 유리라 바닥까지 점이 있다
    const low = (s: SunSite): boolean => (s.shade.first([1.5, -0.5, 0.4], [0, 1, 0], -1)?.far ?? 9) < 0.5;
    expect([low(told!), low(plain!), Math.min(...plain!.windows[0]!.pane.points.map((p) => p[2])) < 0.4]).toEqual([true, false, true]);
    expect(new SunBoard(f, { name: 'mm', toMetre: 0.001 } as never).csv().flat().join()).toContain('유리벽 · CW');
  });
  it('정오의 그늘은 북쪽으로 높이 ÷ tan(해의 높이)만큼 지고, 해발로 그린 파일에서도 땅은 맨 아래 층의 바닥이다', async () => {
    const f = await answer(site, {});
    // 지붕의 윗면 6 m, 북쪽 끝 6.2 m: 6 ÷ tan 29.06° = 10.8 m
    const cover = new Cover(f.sun.now.segs!);
    const [sx, sy] = [4, 0].map((v) => v) as [number, number];
    expect([cover.has(sx, sy + 6.2 + 10.7), cover.has(sx, sy + 6.2 + 10.9), cover.has(sx, -3)]).toEqual([true, false, false]);
    const up = await siteOf({ ...house(), storeys: [{ name: '1층', z: 45_000 }, { name: '2층', z: 48_000 }] }, { spot: SPOT, north: [0, 1] });
    const g = await answer(up, {});
    expect([hours(g), g.sun.ground + up.shift]).toEqual([hours(f), 45]);
  });
  it('자리와 시간대와 북쪽 가운데 모르는 것을 말하고, 넣으면 파일의 것을 이긴다', async () => {
    const bare = await siteOf(house());
    expect((await sunOf(bare, blankSun(), () => false))!.lack).toEqual(['place', 'zone', 'north']);
    const f = await answer(bare, { lat: 37.5, lon: 127, north: 0, zone: 9 });
    expect([f.lack, f.sun.by, f.sun.look!.map((v) => clock(v))]).toEqual([[], 'own', ['07:48', '17:13']]);
    // 해가 뜨지 않는 곳과 지지 않는 곳
    expect([(await answer(bare, { lat: 70, lon: 25, north: 0 })).sun.look, (await answer(bare, { lat: 70, lon: 25, north: 0, day: dayOf(2026, 6, 21)! })).sun.look]).toEqual([null, [0, 24]]);
  });
  it('종이에는 두 그늘과 막대와 표와 조건이 놓이고, 엑셀은 방과 창과 해의 자리와 조건으로 나뉜다', async () => {
    const f = await answer(site, { need: 2, run: 1, boxes: [{ side: 'left', gap: 5, wide: 10, deep: 8, high: 12, slide: 1 }] });
    const board = new SunBoard(f, { name: 'mm', toMetre: 1e-3 } as never);
    const pages = toEnd(board.lay({ ...BOARD_PEN, size: 5 }, { w: 300, h: 210 }))!;
    const texts = pages.flatMap((p) => p.signs!.flatMap((s) => s.texts.map((t) => t.text)));
    expect(['땅의 그늘 12:00', '하루의 그늘', '방마다 드는 때', '창마다 드는 때', '방마다 해가 드는 시간', '창마다 해가 드는 시간', '해의 자리', '셈한 조건', 'N', '옆 건물 1'].filter((t) => !texts.includes(t))).toEqual([]);
    const north = board.tables()[1]!.rows.find((r) => r[0]!.includes('북1'))!;
    expect(north.slice(3)).toEqual(['북 0°', '0:00', '0:00', '모두 더해 2:00 · 이어진 1:00', '들지 않음']);
    const sheets = bookSheets(board.csv(), '해와 그늘');
    expect(sheets.map((s) => [s.name, s.rows.length])).toEqual([['방', 4], ['창', 5], ['해의 자리', 10], ['셈한 조건', 12]]);
    expect(board.notes().some((t) => t.includes('어느 나라의 일조 기준에 맞는지는 말하지 않습니다'))).toBe(true);
  });
});
