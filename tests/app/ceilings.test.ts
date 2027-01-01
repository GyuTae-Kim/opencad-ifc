/**
 * 천장도(108차 — ceilingjobs.ts · tilegauge.ts · ceilingsheet.ts · ceilingdlg.ts · ifc/model/ceiling.ts)와 표의 엑셀(boardbook.ts): 표(mm)에서 지은 작은 집을 진짜 모델 워커로 읽고, 방마다의 높이와 재료와 넓이, 달린 것의 자리, 판의 수가 표에서 손으로 낸 답과 같은지. 무작위 집과의 견줌은 README에 적었다
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookSheets, boardXlsx } from '../../src/app/boardbook';
import { ceilingSetOf, tileInMetres, tileOf, tileText, type CeilingSet } from '../../src/app/ceilingbook';
import { ceilingsMade } from '../../src/app/ceilingdlg';
import { ceilingOf, heightsOf, tileRooms, type CeilingFound, type CeilingRoom, type CeilingSite, type Patch } from '../../src/app/ceilingjobs';
import { CEILING_PEN, type CeilingBoard } from '../../src/app/ceilingsheet';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { frameOf, lookOf, symbolOf } from '../../src/app/fixturemarks';
import { segsOf, type Segs } from '../../src/app/planarea';
import { clipSegments, toEnd, type PlanCut } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import { gridOn, strayOf, tilesOn, turned, type TileAsk } from '../../src/app/tilegauge';
import { Visibility } from '../../src/app/visibility';
import { readXlsx } from '../../src/app/xlsx';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));

describe('판의 나눔(손셈)', () => {
  const room = (w: number, d: number): Segs => segsOf([0, 0, w, 0, w, d, 0, d]);
  /** 시계 방향으로 돌아 구멍이 된다 */
  const hole = (x: number, y: number, w: number, d: number): Segs => segsOf([x, y, x, y + d, x + w, y + d, x + w, y]);
  const count = (ground: Segs, ask: TileAsk): (number | undefined)[] => ((t) => [t.whole, t.cut, t.least && Number(t.least.toFixed(4))])(toEnd(tilesOn(ground, gridOn(ground, ask)))!);
  const S: TileAsk = { w: 0.6, h: 0.6, start: 'mid' };
  it.each<[string, Segs, TileAsk, (number | undefined)[]]>([
    // 4 m에서 줄이 가운데면 가장자리가 0.2, 판이 가운데면 0.5다
    ['가운데: 가장자리가 넓은 쪽', room(6, 4), S, [50, 20, 0.5]],
    ['모서리', room(6, 4), { ...S, start: 'corner' }, [60, 10, 0.4]],
    ['긴 판은 방의 긴 쪽을 따른다', room(6, 4), { ...S, h: 1.2 }, [25, 10, 0.5]],
    // 1.2짜리가 4 m를 지난다: 판이 가운데면 1.4 = 1.2 + 0.2, 줄이 가운데면 2 = 1.2 + 0.8. 0.6 × 0.8인 조각의 폭은 0.6
    ['긴 쪽을 가로질러', room(6, 4), { ...S, h: 1.2, across: true }, [20, 20, 0.6]],
    ['꼭 맞는 방', room(6, 3.6), S, [60, 0, undefined]],
    ['판보다 좁은 방은 가르지 않는다', room(3, 0.5), S, [0, 5, 0.5]],
    ['속의 작은 구멍은 온 판, 가에 닿은 구멍은 자른 판', [...room(6, 3.6), ...hole(0.2, 0.2, 0.1, 0.1), ...hole(1.2, 0.8, 0.1, 0.1)], S, [59, 1, 0.6]],
    ['판만 한 구멍은 판이 아니고, 두 판에 걸친 것은 둘을 자른다', [...room(6, 3.6), ...hole(0.6, 0.6, 0.6, 0.6), ...hole(2.1, 0.6, 0.6, 0.6)], S, [57, 2, 0.3]],
    // ㄱ자: 네모 6 × 3.6에서 오른쪽 위 3 × 1.8을 뺀 것
    ['ㄱ자 방', segsOf([0, 0, 6, 0, 6, 1.8, 3, 1.8, 3, 3.6, 0, 3.6]), S, [45, 0, undefined]],
  ])('%s', (_, ground, ask, want) => {
    const at = (30 * Math.PI) / 180;
    // 30° 돌려도 같다
    const spun = turned(ground, [Math.cos(at), -Math.sin(at)]) as Segs;
    expect([count(ground, ask), count(spun, ask)]).toEqual([want, want]);
  });
  it('기구가 비킨 거리는 판만 한 것까지는 판의 가운데에서, 두 판에 걸치는 것은 나눔선에서 잰다', () => {
    const grid = gridOn(room(6, 3.6), S);
    const by = (x: number, y: number, w: number, d: number): number[] => strayOf(grid, hole(x - w / 2, y - d / 2, w, d)).map((v) => Number(v.toFixed(4)));
    expect([by(0.9, 0.3, 0.1, 0.1), by(1, 0.35, 0.1, 0.1), by(1.2, 0.3, 1.2, 0.6), by(1.3, 0.3, 1.2, 0.6)]).toEqual([[0, 0], [0.1, 0.05], [0, 0], [0.1, 0]]);
  });
});

it('한 천장의 조각들은 끝자리의 반올림이 달라도 한 줄이고 한 판이다(114차 검토)', async () => {
  const patch = (segs: Segs, plane: Patch['plane'], more: Partial<Patch> = {}): Patch => ({ over: 'ceiling', id: 7, stuff: '텍스', mark: '', plane, segs, plan: 9, area: 9, low: plane[2], high: plane[2], ...more });
  const [left, right] = [segsOf([0, 0, 3, 0, 3, 3, 0, 3]), segsOf([3, 0, 6, 0, 6, 3, 3, 3])];
  // 기운 천장의 두 세모: 기울기가 0.0655의 양쪽. 평평한 두 장: 높이가 2349.5(92.5인치)의 양쪽. 1 cm 낮은 것은 다른 천장이다
  const slope = [patch(left, [0.0654999, 0, 2.3], { ends: [[0, 0], [3, 0]], high: 2.4965 }), patch(right, [0.0655001, 0, 2.3], { ends: [[3, 0], [6, 0]], low: 2.4965, high: 2.693 })];
  const level = [patch(left, [0, 0, 2.34949]), patch(right, [0, 0, 2.34951])];
  const lower = patch(right, [0, 0, 2.3395]);
  const room = (patches: Patch[]): CeilingRoom => ({ room: { id: 1 }, title: '101', segs: [], base: 0, datum: 'slab', patches, open: 0 }) as unknown as CeilingRoom;
  expect([slope, level, [level[0]!, lower]].map((l) => heightsOf(room(l)).map((h) => [+h.low.toFixed(3), +h.high.toFixed(3), h.area]))).toEqual([[[2.3, 2.693, 18]], [[2.349, 2.35, 18]], [[2.349, 2.349, 9], [2.34, 2.34, 9]]]);
  // 6 × 3 m 하나로 놓으면 0.6 m 판이 온 것으로 쉰 장이다
  const { tiles } = (await ceilingOf({ rooms: [room(level)], fixtures: [] } as unknown as CeilingSite, { w: 0.6, h: 0.6, start: 'corner' }, no))!;
  expect(tiles.map((t) => [t.area, t.tiled.whole, t.tiled.cut].map(Math.round))).toEqual([[18, 50, 0]]);
});

/**
 * 1층: 6000 × 5000인 101(바닥 마감 20, 천장 2700과 북쪽 2 m의 2400, 기둥 하나)과 4000 × 5000인 102(천장 없음, 보), 2층: 101 위의 201(2300에서 2800으로 기운 천장).
 * 101은 벽의 가운데까지, 102는 남쪽을 50 들여 그렸다. 벽은 200, 칸막이는 천장까지만
 */
const wall = (storey: number, ring: ThermItem['ring'], h = 3000): ThermItem => ({ cls: 'WALL', storey, ring, h, layers: [['벽돌', 200]] });
const slab = (storey: number, w: number, z: number): ThermItem => ({ cls: 'SLAB', storey, ring: box(-200, -200, w + 400, 5400), z, h: 200, layers: [['콘크리트', 200]] });
const ceil = (ring: ThermItem['ring'], z: number, material: string, more: Partial<ThermItem> = {}): ThermItem => ({ cls: 'COVERING', storey: 0, ring, z, h: 15, pt: 'CEILING', material, ...more });
const lamp = (cls: ThermItem['cls'], type: string, x: number, y: number, w: number, z: number, h: number, storey = 0): ThermItem => ({ cls, storey, ring: box(x - w / 2, y - w / 2, w, w), z, h, type });
const HOUSE: ThermItem[] = [
  wall(0, box(-200, -200, 10600, 200)), wall(0, box(-200, 5000, 10600, 200)), wall(0, box(-200, 0, 200, 5000)), wall(0, box(10200, 0, 200, 5000)), wall(0, box(6000, 0, 200, 5000), 2700), slab(0, 10200, -200), slab(0, 10200, 3000),
  { cls: 'SPACE', storey: 0, name: '101', ring: box(-100, -100, 6200, 5200), h: 2700 }, { cls: 'SPACE', storey: 0, name: '102', ring: box(6200, 50, 4000, 4950), h: 3000 },
  { cls: 'COVERING', storey: 0, ring: box(0, 0, 6000, 5000), z: 0, h: 20, pt: 'FLOORING', material: '마루' }, { cls: 'COLUMN', storey: 0, ring: box(2000, 1000, 400, 400), h: 3000 },
  ceil(box(0, 0, 6000, 5000), 2700, '석고보드', { voids: [box(3600, 1200, 600, 600)] }), ceil(box(0, 3000, 6000, 2000), 2400, '텍스', { voids: [box(1200, 3600, 600, 600)] }),
  { cls: 'BEAM', storey: 0, ring: box(8000, 0, 300, 5000), z: 2600, h: 400, material: '콘크리트' },
  // 뚫고 묻은 등(하나는 낮은 천장에), 붙은 감지기, 매단 등, 숨은 등, 벽의 등, 탁상 등
  lamp('LIGHTFIXTURE', 'LED', 3900, 1500, 600, 2700, 80), lamp('LIGHTFIXTURE', 'LED', 1500, 3900, 600, 2400, 80), lamp('SENSOR', '연기', 1000, 1000, 100, 2660, 40), lamp('LIGHTFIXTURE', '펜던트', 9000, 2500, 400, 2200, 200),
  lamp('LIGHTFIXTURE', 'LED', 5000, 1000, 300, 2800, 80), lamp('LIGHTFIXTURE', '벽등', 60, 2000, 120, 2000, 200), lamp('LIGHTFIXTURE', '탁상', 7000, 1000, 200, 700, 300), { cls: 'BUILDINGELEMENTPROXY', storey: 0, ring: box(4800, 4000, 450, 450), z: 2395, h: 20, name: '점검구 450' },
  wall(1, box(-200, -200, 6400, 200)), wall(1, box(-200, 5000, 6400, 200)), wall(1, box(-200, 0, 200, 5000)), wall(1, box(6000, 0, 200, 5000)), slab(1, 6000, 3000), { cls: 'SPACE', storey: 1, name: '201', ring: box(0, 0, 6000, 5000), h: 2800 },
  { cls: 'COVERING', storey: 1, ring: [], side: { ring: [[0, 2300], [6000, 2800], [6000, 2815], [0, 2315]], from: 0, to: 5000 }, pt: 'CEILING' }, lamp('AIRTERMINAL', '디퓨저', 1000, 1000, 300, 2300, 90, 1),
];
interface Site {
  o: Opened;
  host: CutHost;
  counted: Counted;
  found: CeilingFound;
}
async function siteOf(items: ThermItem[], set: CeilingSet, opts: ThermOpts = {}): Promise<Site> {
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3200 }], items }, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  counted.ceilingSet = set;
  return { o, host, counted, found: (await counted.ceilings(no))! };
}
const boardOf = ({ found, o }: Pick<Site, 'found' | 'o'>): CeilingBoard => ((m) => { if ('why' in m) throw new Error(m.why); return m.board; })(ceilingsMade(found, o.index));
/** 방의 천장마다 한 줄 */
const told = (f: CeilingFound): string[] => f.site.rooms.flatMap((r) => heightsOf(r).map((h) => `${r.title} ${r.datum} ${h.over} ${h.stuff} ${[h.low, h.high].map((v) => Math.round(v * 1e3)).join('~')} ${h.area.toFixed(3)}`)).sort();

describe('파일에서', () => {
  let own: Site;
  beforeAll(async () => {
    own = await siteOf(HOUSE, { w: 0.6, h: 0.6, start: 'corner' }, { turn: 20, at: [90_000, 40_000, 7000] });
  });

  it('방마다의 천장 높이를 바닥 마감 위에서 재고, 낮은 천장 위와 등이 뚫은 자리는 넣지 않으며, 천장이 없으면 바닥판의 밑과 보를 적는다', () => {
    expect(told(own.found)).toEqual([
      // 6 × 3 − 기둥 0.16 − 뚫은 0.36, 6 × 2 − 뚫은 0.36, 4 × 5 − 보 1.5, 30 × √(1 + (0.5 ÷ 6)²)
      '101 finish ceiling 석고보드 2680~2680 17.480', '101 finish ceiling 텍스 2380~2380 11.640', '102 slab beam  2600~2600 1.500', '102 slab slab 콘크리트 3000~3000 18.500', `201 slab ceiling  2300~2800 ${(30 * Math.hypot(1, 0.5 / 6)).toFixed(3)}`,
    ]);
    const { hidden, walled, loose, fixtures, rooms } = own.found.site;
    // 탁상 등은 낮아서 넣지 않는다
    expect([hidden, walled, loose, fixtures.map((f) => `${rooms[f.room]!.title} ${f.kind} ${f.name} ${f.fixed} ${Math.round(f.h * 1e3)}`).sort()]).toEqual([1, 1, 0, ['101 detector 연기 on 2640', '101 hatch 점검구 450 on 2375', '101 light LED in 2380', '101 light LED in 2680', '102 light 펜던트 hung 2200', '201 air 디퓨저 on 2300']]);
  });

  it('판의 수는 묻힌 등의 자리를 뺀 것이고, 표에 비킨 거리를 적는다. 크기를 바꾸면 다시 재지 않는다', async () => {
    const at = (f: CeilingFound): string[] => f.tiles.map((t) => `${f.site.rooms[t.room]!.title} ${Math.round(t.h * 1e3)} ${t.tiled.whole} ${t.tiled.cut} ${Math.round(t.tiled.least! * 1e3)} ${t.stray.length}`).sort();
    // 6 × 3: 10 × 5에서 등 하나와, 두 판에 걸친 기둥(2000~2400 × 1000~1400). 6 × 2: 3줄과 200 한 줄에서 등 하나
    expect(at(own.found)).toEqual(['101 2380 29 10 200 1', '101 2680 47 2 600 1']);
    const { site } = own.found;
    const none = (await ceilingOf(site, {}, no))!;
    const two = (await ceilingOf(site, { w: 1.2, h: 0.6 }, no))!;
    expect([none.tiles.length, two.site === site, two.tiles.length, tileOf({ w: 0.6 }), ceilingSetOf({ w: 0.001, h: 0.6, start: 'x', across: true })]).toEqual([0, true, 2, null, { h: 0.6, across: true }]);
  });

  it('방에 붙인 크기는 그 방에만 쓰고, 「-」면 나누지 않는다. 붙인 글은 파일의 단위이고 틀에는 m로 담긴다(109차)', async () => {
    const { o, host, found } = own;
    const unit = o.index.lengthUnit;
    expect(['300×600', '0.3 x 0.6 m', '-', '600', '300 × 0', '10 × 600'].map((s) => tileText(s, unit))).toEqual([{ w: 0.3, h: 0.6 }, { w: 0.3, h: 0.6 }, null, undefined, undefined, undefined]);
    expect([tileInMetres('300 × 600', unit), tileText(tileInMetres('300 × 600', unit), { name: 'ft', toMetre: 0.3048 }), tileInMetres('-', unit)]).toEqual(['0.3 × 0.6 m', { w: 0.3, h: 0.6 }, '-']);
    const room = (t: string): number => found.site.rooms.find((r) => r.title === t)!.room.id;
    const of = async (set: CeilingSet, m: [string, { w: number; h: number } | null][]): Promise<string[]> => (await ceilingOf(found.site, set, no, new Map(m.map(([t, x]) => [room(t), x]))))!.tiles.map((t) => `${found.site.rooms[t.room]!.title} ${t.ask.w}×${t.ask.h} ${t.tiled.whole}`).sort();
    // 6 × 2에 0.3 × 0.6: 10 × 6줄(2 = 6 × 0.3 + 0.2)에서 등 자리 둘을 뺀 것
    expect(await of({ w: 0.6, h: 0.6, start: 'corner' }, [['101', null]])).toEqual([]);
    expect((await of({ start: 'corner' }, [['101', { w: 0.3, h: 0.6 }]])).at(0)).toBe('101 0.3×0.6 58');
    const kept = await tileRooms(host, found.site, [['["1층","101",""]', '0.3 × 0.6 m'], ['["1층","999",""]', '-']]);
    expect([[...kept.of], kept.lost]).toEqual([[[room('101'), '0.3 × 0.6 m']], ['1층 · 999']]);
    const board = boardOf({ o, found: (await ceilingOf(found.site, { w: 0.6, h: 0.6 }, no, new Map([[room('101'), { w: 0.3, h: 0.6 }]])))! });
    expect(board.notes().filter((s) => /판/.test(s) && !/바닥판/.test(s))).toEqual(['판 600 × 600 · 가운데 맞춤. 자른 판은 조각마다 하나로 셌고, 묻힌 기구의 자리는 뺐습니다. 속에 난 구멍만 있는 판은 온 판으로 셌습니다.', '판의 크기를 따로 정한 방: 101 300 × 600']);
  });

  it('그림은 바닥 평면과 같은 방향이다: 구멍의 자리와 번호가 파일의 좌표에서 그만큼 떨어져 있고, 높이와 재료가 제 천장에 적힌다', () => {
    const board = boardOf(own);
    const [page] = toEnd(board.lay(CEILING_PEN, { w: board.width(CEILING_PEN), h: Infinity }))! as [PlanCut];
    const texts = page.signs!.flatMap((s) => s.texts);
    const spot = (t: string): [number, number] => ((x) => [x.x, x.y])(texts.find((o) => o.text === t)!);
    const turn = (20 * Math.PI) / 180;
    // 점검구 다음의 두 등. 벽의 둘레에서 두 등의 자리까지: 돌린 집이라 (1500, 3900) − (3900, 1500) = (−2400, 2400)을 20° 돌린 것
    const lights = page.signs!.filter((s) => s.bold && s.lines.length === 2 && s.lines[0]!.points.length === 8).map((s) => ((p) => [0, 1].map((k) => p.filter((_, i) => i % 2 === k).reduce((a, v) => a + v, 0) / (p.length / 2)))(s.lines[0]!.points)).slice(1, 3);
    const d = [lights[1]![0]! - lights[0]![0]!, lights[1]![1]! - lights[0]![1]!];
    expect(d.map((v) => Math.round(v))).toEqual([-2400 * Math.cos(turn) - 2400 * Math.sin(turn), -2400 * Math.sin(turn) + 2400 * Math.cos(turn)].map(Math.round));
    expect(['101', '천장 2680', '석고보드', '천장 2380', '텍스', '102', '3000', '보의 밑 2600', '천장 2300 ~ 2800', 'L1', 'S1', 'AP1', 'D1', '자른 높이: 층의 바닥에서 2650'].filter((t) => !texts.some((o) => o.text === t))).toEqual([]);
    // 쓴 기호의 뜻과 수가 평면마다의 밑에 있다(114차)
    expect(texts.map((o) => o.text).filter((o) => /^(등|감지기|그 밖의 감지기|점검구|디퓨저) \d$/.test(o))).toEqual(['등 3', '그 밖의 감지기 1', '점검구 1', '디퓨저 1']);
    expect(board.notes().find((n) => n.startsWith('기구의 기호'))).toContain('종류가 적히지 않은 공기 구멍 1개는 디퓨저로 그렸습니다.');
    // 낮은 천장(북쪽)의 글은 높은 천장의 글보다 북쪽이다
    const north = ([x, y]: [number, number]): number => y * Math.cos(turn) - x * Math.sin(turn);
    expect(north(spot('천장 2380')) > north(spot('천장 2680'))).toBe(true);
    // 번호와 글은 벽선에 닿지 않고, 표가 없는 칸에 길이 0인 선이 점으로 찍히지 않는다
    const walls = page.elements.flatMap((e) => e.lines).flatMap(({ points: p }) => p.flatMap((_, k) => (k % 2 ? [] : [[p[k]!, p[k + 1]!, p[(k + 2) % p.length]!, p[(k + 3) % p.length]!]])));
    expect(texts.filter((t) => clipSegments(walls.flat(), [t.x - t.width / 2, t.y - t.height / 2, t.x + t.width / 2, t.y + t.height / 2]).length).map((t) => t.text)).toEqual([]);
    expect(page.signs!.flatMap((x) => x.lines).filter(({ points: p }) => p.every((v, k) => v === p[k % 2]))).toEqual([]);
  });

  it('둘레로 그리기를 고르면 기호와 범례가 없고, 디퓨저에 대각선 둘만 긋는다(114차)', async () => {
    const board = boardOf({ o: own.o, found: (await ceilingOf(own.found.site, { rims: true }, no))! });
    const [page] = toEnd(board.lay(CEILING_PEN, { w: board.width(CEILING_PEN), h: Infinity }))! as [PlanCut];
    expect([page.signs!.filter((s) => s.bold).map((s) => s.lines.length).sort(), page.fills ?? [], page.signs!.some((s) => s.texts.some((t) => t.text === '등 3')), board.notes().some((n) => n.startsWith('기구의 기호')), ceilingSetOf({ rims: true })]).toEqual([[1, 1, 1, 1, 2, 3], [], false, false, { rims: true }]);
  });

  it('돌린 건물에서 낮은 천장 곁에 묻은 긴 등도 묻힘이다: 둘러싼 천장은 등의 바로 밖에서 본다(126차)', async () => {
    const long: ThermItem = { cls: 'LIGHTFIXTURE', storey: 0, ring: box(2650, 800, 300, 1200), z: 2400, h: 60, type: '긴 등' };
    const { found, o } = await siteOf([slab(0, 6000, 3000), { cls: 'SPACE', storey: 0, name: '101', ring: box(0, 0, 6000, 3000), h: 2400 }, ceil(box(2500, 0, 550, 3000), 2400, '텍스', { voids: [box(2650, 800, 300, 1200)] }), ceil(box(0, 0, 2500, 3000), 2100, '텍스'), ceil(box(3050, 0, 2950, 3000), 2100, '텍스'), long], {}, { turn: 30 });
    expect([found.site.fixtures.map((f) => `${f.name} ${f.fixed}`), told(found).filter((t) => t.includes('slab')), o.index.storeys.length]).toEqual([['긴 등 in'], [], 2]);
  });
  it('행거를 함께 그리면 그 층의 자리와 번호를 적고, 간격을 넣지 않았으면 그렇다고 한다(126차)', async () => {
    const marks = (hangs: CeilingFound['hangs']): [string[], string[], number] => {
      const board = boardOf({ o: own.o, found: { ...own.found, ...(hangs ? { hangs } : {}) } });
      const pages = toEnd(board.lay(CEILING_PEN, { w: board.width(CEILING_PEN), h: Infinity }))!;
      const signs = pages.flatMap((p) => p.signs!);
      return [signs.flatMap((s) => s.texts.map((t) => t.text)).filter((t) => /^H\d$/.test(t)), board.notes().filter((n) => n.includes('행거')), signs.filter((s) => s.layer === 'IfcDiscreteAccessory').flatMap((s) => s.lines).length];
    };
    const [x, y] = own.found.site.fixtures.find((f) => f.name === '펜던트')!.at;
    const floor = own.found.site.floors[0]!.floor!.key;
    const hang = { at: [x, y - 1], way: [1, 0], half: 0.05, drawn: false } as const;
    expect([marks(undefined), marks([{ ...hang, no: 'H1', floor }, { ...hang, no: 'H2', floor: '다른 층' }])]).toEqual([[[], [], 0], [['H1'], ['행거 2개의 번호는 「덕트·배관 행거」의 것입니다.'], 1]]);
    own.counted.ceilingSet = ceilingSetOf({ hangs: true, rims: 1 });
    own.counted.hangSet = {};
    expect(marks((await own.counted.ceilings(no))!.hangs)).toEqual([[], ['「덕트·배관 행거」에 간격을 넣지 않아 행거를 그리지 못했습니다.'], 0]);
  });

  it('CSV의 자리는 파일의 좌표이고, 엑셀에는 갈래마다 시트 하나에 수를 수로 적는다', async () => {
    const board = boardOf(own);
    const csv = board.csv();
    const col = (name: string): number => csv[0]!.indexOf(name);
    const light = csv.find((r) => r[0] === '천장에 달린 것' && r[col('이름')] === '펜던트')!;
    const turn = (20 * Math.PI) / 180;
    expect([light[col('X (mm)')], light[col('Y (mm)')]].map((v) => Math.round(v as number))).toEqual([90_000 + 9000 * Math.cos(turn) - 2500 * Math.sin(turn), 40_000 + 9000 * Math.sin(turn) + 2500 * Math.cos(turn)].map(Math.round));
    const book = (await readXlsx(new Uint8Array(await (await boardXlsx(csv, '천장도'))!.arrayBuffer()), async () => undefined))!;
    expect(book.map((s) => `${s.name} ${s.rows.length}`)).toEqual(['방의 천장 6', '재료의 합계 5', '천장에 달린 것 7', '판의 나눔 3']);
    const [rooms] = book;
    const area = rooms!.rows[0]!.findIndex((c) => c?.v === '넓이 (m²)');
    // 갈래에서 모두 빈 열과 「구분」은 뺀다
    expect([rooms!.rows[1]![area], rooms!.rows[0]!.some((c) => c?.v === '구분' || c?.v === '온 판')]).toEqual([{ t: 'n', v: 17.48 }, false]);
    // 갈래가 없는 표는 한 시트이고, 쓰지 못하는 글자와 긴 이름을 줄인다
    expect([bookSheets([['a', 'b'], [1, null], ['1-2', 3]], '표/가:나'), bookSheets([['a'], [1]], '가'.repeat(40))[0]!.name.length]).toEqual([[{ name: '표 가 나', rows: [['a', 'b'], [1, null], ['1-2', 3]] }], 31]);
  });

  it('앞 판과는 방끼리 높이와 재료와 달린 것의 수를 견주고, 판의 크기는 도면 묶음의 틀에 담긴다', async () => {
    const items = HOUSE.filter((x) => x.type !== '펜던트').map((x) => (x.material === '텍스' ? { ...x, z: 2300 } : x)).map((x) => (x.name === '점검구 450' ? { ...x, z: 2295 } : x.storey === 0 && x.type === 'LED' && x.z === 2400 ? { ...x, z: 2300 } : x));
    const was = await siteOf(items, {}, { turn: 20, at: [90_000, 40_000, 7000] });
    const got = (await compareTable('ceilings', own.host, own.counted, { counted: was.counted, host: was.host, pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision, own.o.index.lengthUnit, no))!;
    expect(got.changes.map((c) => [c.what, c.how])).toEqual([['방마다의 천장', '1층 · 101: 텍스 2280 → 텍스 2380 · 1층 · 102: - → 등 펜던트 1']]);
    expect(formOf({ name: '가', plans: 'all', tables: ['ceilings'], ticks: [], ceiling: { w: 0.6, h: 1.2, start: 'corner' } })!.ceiling).toEqual({ w: 0.6, h: 1.2, start: 'corner' });
  });
});

it('천장이 없는 데와 천장 밑을 지나는 덕트와 배관을 방마다 밑의 높이와 함께 적는다. 천장 위의 것과 바닥까지 내려온 관은 넣지 않는다(109차)', async () => {
  const run = (cls: ThermItem['cls'], type: string, ring: ThermItem['ring'], z: number, h: number, more: Partial<ThermItem> = {}): ThermItem => ({ cls, storey: 0, ring, z, h, type, name: type, ...more });
  const site = await siteOf([
    wall(0, box(-200, -200, 10400, 200)), wall(0, box(-200, 4000, 10400, 200)), wall(0, box(-200, 0, 200, 4000)), wall(0, box(10000, 0, 200, 4000)), wall(0, box(5000, 0, 200, 4000)), slab(0, 10000, -200), slab(0, 10000, 3000),
    { cls: 'SPACE', storey: 0, name: '101', ring: box(0, 0, 5000, 4000), h: 2700 }, { cls: 'SPACE', storey: 0, name: '102', ring: box(5200, 0, 4800, 4000), h: 3000 }, ceil(box(0, 0, 5000, 4000), 2700, '석고보드'),
    // 두 방을 지나는 덕트는 101에서 천장 위다. 가지 덕트에는 25 mm의 보온이 있다
    run('DUCTSEGMENT', '주덕트', box(1000, 1000, 8000, 400), 2750, 200), run('DUCTSEGMENT', '가지 덕트', box(6000, 2000, 3000, 400), 2500, 300), run('COVERING', '보온', box(6000, 1975, 3000, 450), 2475, 350, { pt: 'INSULATION', of: '가지 덕트' }),
    // x 0에서 2650, 10000에서 2550으로 기운 배관: 101에서는 x = 5000의 2600이 가장 낮다
    run('PIPESEGMENT', '배수', [], 0, 0, { side: { ring: [[0, 2650], [10000, 2550], [10000, 2600], [0, 2700]], from: 3500, to: 3550 } }), run('PIPESEGMENT', '수직관', box(9000, 3000, 100, 100), 0, 3000),
  ], {}, { turn: 25, at: [90_000, 40_000, 7000] });
  const board = boardOf(site);
  const table = board.tables().find((t) => t.mark === '드러난 덕트와 배관')!;
  expect([table.count, ...table.rows.map((r) => r.join(' '))]).toEqual(['모두 3개', '101 배관 배수 1 2600', '102 덕트 가지 덕트 1 2475', '102 덕트 주덕트 1 2750', '102 배관 배수 1 2550']);
  const [page] = toEnd(board.lay(CEILING_PEN, { w: board.width(CEILING_PEN), h: Infinity }))! as [PlanCut];
  const texts = page.signs!.flatMap((s) => s.texts).map((t) => t.text);
  expect(['덕트 밑 2475', '덕트 밑 2750', '배관 밑 2600', '배관 밑 2550'].filter((t) => !texts.includes(t))).toEqual([]);
  expect(board.csv().filter((r) => r[0] === '드러난 덕트와 배관').length).toBe(4);
});

describe('기구의 기호(114차)', () => {
  /** 가운데가 (x, y)이고 a × b인 네모를 a쪽이 deg가 되게 돌린 둘레 */
  const rect = (x: number, y: number, a: number, b: number, deg: number): number[] => ((c, s) => segsOf([[-a, -b], [a, -b], [a, b], [-a, b]].flatMap(([p, q]) => [x + (p! * c - q! * s) / 2, y + (p! * s + q! * c) / 2])))(Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180));
  const wide = (p: readonly number[]): number => Math.max(...p.filter((_, i) => !(i % 2))) - Math.min(...p.filter((_, i) => !(i % 2)));
  it('종류에서 고르고, 적히지 않았으면 지어내지 않는다', () => {
    expect([symbolOf('light'), symbolOf('light', 'SECURITYLIGHTING'), symbolOf('air', 'REGISTER'), symbolOf('air'), symbolOf('detector', 'SMOKESENSOR'), symbolOf('detector', 'COSENSOR'), symbolOf('detector', 'LIGHTSENSOR'), symbolOf('detector'), symbolOf('etc', 'SMOKESENSOR')]).toEqual(['light', 'exit', 'grille', 'air', 'smoke', 'gas', 'sensor', 'sensor', 'etc']);
  });
  it('등은 실제 크기와 방향이고 가늘면 폭만, 작으면 종이에서 보이게 키운다. 정사각형의 선은 가로에 가까운 쪽이다', () => {
    const tube = lookOf('light', rect(3, 2, 1.2, 0.05, 90), 0.2);
    expect([tube.box.map((v) => Number(v.toFixed(3))), tube.lines[1]!.points.map((v) => Number(v.toFixed(2)))]).toEqual([[2.94, 1.4, 3.06, 2.6], [3, 1.49, 3, 2.51].map((v) => Number(v.toFixed(2)))]);
    const [flat, turned] = [0, 100].map((d) => frameOf(rect(1, 1, 0.6, 0.6, d)).u);
    expect([Math.abs(flat![0]), Math.abs(turned![1])].map((v) => Number(v.toFixed(3)))).toEqual([1, 0.174]);
    const spot = lookOf('light', rect(0, 0, 0.1, 0.1, 30), 0.2);
    // 반지름 0.9 × 0.2. 곁의 등이 0.3 떨어져 있으면 0.135로 줄고, 아무리 가까워도 절반까지만
    expect([spot.round, ...[Infinity, 0.3, 0.01].map((n) => wide(lookOf('light', rect(0, 0, 0.1, 0.1, 30), 0.2, n).lines[0]!.points).toFixed(3))]).toEqual([true, '0.360', '0.270', '0.180']);
  });
  it('감지기의 글자와 비상등의 칠, 점검구의 실제 크기', () => {
    const [smoke, exit, hatch, etc] = [lookOf('smoke', rect(0, 0, 0.1, 0.1, 0), 0.2), lookOf('exit', rect(0, 0, 0.4, 0.2, 0), 0.2), lookOf('hatch', rect(0, 0, 0.45, 0.45, 0), 0.2), lookOf('etc', rect(0, 0, 0.05, 0.05, 0), 0.2)];
    expect([smoke.text?.text, smoke.lines.length, exit.fills.length, exit.lines.length, hatch.lines.length, wide(hatch.lines[0]!.points).toFixed(2), etc.lines.length, wide(etc.lines[0]!.points).toFixed(2)]).toEqual(['S', 1, 1, 1, 2, '0.45', 1, '0.05']);
  });
});
