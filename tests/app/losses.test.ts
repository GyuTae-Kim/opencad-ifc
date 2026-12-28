/**
 * 방마다의 열손실(107차 — lossbook.ts · lossgauge.ts · lossjobs.ts · losssheet.ts): 표(mm)에서 지은 작은 집을 진짜 모델 워커로 읽고, 방의 면마다의 넓이와 닿은 데와 W가 표에서 손으로 낸 답과 같은지. 무작위 견줌은 저장소에 넣지 않았다. 창은 thermdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { AIR_HEAT, lossSetOf, roomValue, type LossSet } from '../../src/app/lossbook';
import { lossMade } from '../../src/app/lossdlg';
import { bare, lossOf, type LossFound } from '../../src/app/lossjobs';
import type { Face } from '../../src/app/roomgauge';
import { LOSS_PEN, LossBoard } from '../../src/app/losssheet';
import { segsOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { compareTable } from '../../src/app/revise';
import type { Revision } from '../../src/app/revision';
import { formOf } from '../../src/app/setform';
import type { ThermSet } from '../../src/app/thermbook';
import { Visibility } from '../../src/app/visibility';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermHouse, type ThermItem, type ThermOpts } from './thermhouse';

const no = (): boolean => false;
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
interface Site {
  o: Opened;
  host: CutHost;
  counted: Counted;
  found: LossFound;
}
async function siteOf(house: ThermHouse, set: LossSet, therm: ThermSet, opts: ThermOpts = {}): Promise<Site> {
  const o = await opened(thermIfc(house, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  const counted = new Counted(host);
  [counted.thermSet, counted.lossSet] = [therm, set];
  return { o, host, counted, found: (await counted.losses(no))! };
}
/** 방의 번호마다 붙인 온도와 횟수로 다시 */
const again = ({ found }: Site, temps: Record<string, string>, changes: Record<string, string> = {}, set = found.set, therm = found.therm): LossFound => {
  const by = (l: Record<string, string>) => new Map(found.parts.rooms.flatMap(({ room }) => (l[room.fact.number] ? [[room.id, l[room.fact.number]!] as const] : [])));
  return lossOf(found.parts, set, therm, { temps: by(temps), changes: by(changes) });
};
const name = (f: LossFound, i: number): string => f.parts.rooms[i]!.room.fact.number;
/** 면마다 한 줄: 부위 > 닿은 데 넓이 W */
const told = (f: LossFound, room: string): string[] => f.rows.filter((r) => name(f, r.at) === room).flatMap((r) => r.lines.map((l) => `${l.part}>${l.to}${l.other === undefined ? '' : name(f, l.other)} ${l.area.toFixed(2)}${l.watts === undefined ? '' : ` ${l.watts.toFixed(1)}W`}`)).sort();
const row = (f: LossFound, room: string) => f.rows.find((r) => name(f, r.at) === room)!;

const wall = (storey: number, ring: ThermItem['ring'], more: Partial<ThermItem> = {}): ThermItem => ({ cls: 'WALL', storey, ring, h: 2800, layers: [['벽돌', 200]], ...more });
const slab = (storey: number, ring: ThermItem['ring'], z: number): ThermItem => ({ cls: 'SLAB', storey, ring, z, h: 200, layers: [['콘크리트', 200]] });
/**
 * 1층: 안쪽 4000 × 3000인 101과 102, 그 옆 2000 × 3000인 창고(난방하지 않음). 벽은 200, 창(2200 × 1200)은 101과 102에 1000씩 걸친다. 2층: 101 위에만 4000 × 3000인 201.
 * 101은 벽의 가운데 선까지, 102는 동쪽만 40 들여, 201은 15씩 들여 그렸다. U: 벽돌 200은 4, 블록 200은 2.5, 콘크리트 200은 10(표면 열저항 없음)
 */
const HOUSE: ThermHouse = {
  storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }],
  stuffs: [{ name: '벽돌', lambda: 0.8 }, { name: '블록', lambda: 0.5 }, { name: '콘크리트', lambda: 2 }],
  items: [
    wall(0, box(-200, -200, 10800, 200), { holes: [{ cls: 'WINDOW', ring: box(3000, -200, 2200, 200), z: 900, h: 1200, u: 1.5 }] }), wall(0, box(-200, 3000, 10800, 200)), wall(0, box(-200, 0, 200, 3000)), wall(0, box(10400, 0, 200, 3000)),
    wall(0, box(4000, 0, 200, 3000), { layers: [['블록', 200]], holes: [{ cls: 'DOOR', ring: box(4000, 1000, 200, 900), z: 0, h: 2100, u: 2 }] }), wall(0, box(8200, 0, 200, 3000), { layers: [['블록', 200]] }),
    wall(1, box(-200, -200, 4400, 200)), wall(1, box(-200, 3000, 4400, 200)), wall(1, box(-200, 0, 200, 3000)), wall(1, box(4000, 0, 200, 3000)),
    slab(0, box(-200, -200, 10800, 3400), -200), slab(0, box(-200, -200, 10800, 3400), 2800), slab(1, box(-200, -200, 4400, 3400), 2800),
    { cls: 'SPACE', storey: 0, name: '101', ring: box(-100, -100, 4200, 3200), h: 2800 }, { cls: 'SPACE', storey: 0, name: '102', ring: box(4200, 0, 3960, 3000), h: 2800 }, { cls: 'SPACE', storey: 0, name: '창고', ring: box(8400, 0, 2000, 3000), h: 2800 },
    { cls: 'SPACE', storey: 1, name: '201', ring: box(15, 15, 3970, 2970), h: 2800 },
  ],
};
const SET: LossSet = { inside: 20, outside: -10, earth: 5, change: 0.5 };

describe('파일에서 방마다의 열손실을', () => {
  let own: Site;
  let warm: LossFound;
  beforeAll(async () => {
    own = await siteOf(HOUSE, SET, { cool: '창고', psi: { frame: 0.1, slab: 0.5 } });
    warm = again(own, { 101: '24', 창고: '8' });
  });
  it('벽면까지 옮긴 안쪽 치수로 재고, 창과 벽을 두 방에 나누고, 위층이 덮은 천장은 지붕이 아니다', () => {
    const shapes = own.found.parts.rooms.map(({ room, shape }) => `${room.fact.number} ${shape.floor.toFixed(2)} ${shape.volume.toFixed(2)}`).sort();
    expect(shapes).toEqual(['101 12.00 33.60', '102 12.00 33.60', '201 12.00 33.60', '창고 6.00 16.80']);
    // 101: 밖의 벽 (4 + 4 + 3) × 2.8 − 창 1.2 = 29.6, 102와의 벽 8.4 − 문 1.89 = 6.51. 24 °C다
    expect(told(warm, '101')).toEqual(['door>room102 1.89 15.1W', 'floor>ground 12.00 2280.0W', 'roof>room201 12.00 480.0W', 'wall>air 29.60 4025.6W', 'wall>room102 6.51 65.1W', 'window>air 1.20 61.2W']);
    // 102: 창 1000 가운데 벽이 가린 200을 뺀 몫, 창고(8 °C)와의 벽 8.4
    expect(told(warm, '102')).toEqual(['door>room101 1.89 -15.1W', 'floor>ground 12.00 1800.0W', 'roof>air 12.00 3600.0W', 'wall>air 21.20 2544.0W', 'wall>cool창고 8.40 252.0W', 'wall>room101 6.51 -65.1W', 'window>air 1.20 54.0W']);
    expect(told(warm, '201')).toEqual(['floor>room101 12.00 -480.0W', 'roof>air 12.00 3600.0W', 'wall>air 39.20 4704.0W']);
  });
  it('환기와 이음을 더하고, 바닥판의 옆면은 그 위와 아래의 방에 반씩 나눈다(114차). 난방하지 않는 방의 몫은 없다. 두 방 사이에 오간 열은 더하면 없다', () => {
    const r = row(warm, '101');
    const conduct = 15.12 + 2280 + 480 + 4025.6 + 65.1 + 61.2;
    // 창 2200 × 1200의 둘레 6.8 가운데 1000/2200, ψ 0.1, 34 K. 2층 바닥판의 옆면은 칸막이의 가운데(4100)까지 4.3 × 2 + 3.4의 반, ψ 0.5
    const seams = (6.8 * 1000 * 0.1 * 34) / 2200 + 6 * 0.5 * 34;
    expect([r.conduct, r.air!, r.seams, r.total!].map((v) => v.toFixed(1))).toEqual([conduct, 33.6 * 0.5 * AIR_HEAT * 34, seams, conduct + 33.6 * 0.5 * AIR_HEAT * 34 + seams].map((v) => v.toFixed(1)));
    // 102: 위에 2층이 있는 0.1 × 2의 반과 4.1 × 2. 201: 4.4 × 2 + 3.4의 반과 지붕판의 둘레 15.6. 창고(8.0)의 것은 넣지 않는다
    expect(['101', '102', '201'].map((k) => row(warm, k).joints.map((j) => `${j.seam} ${j.long.toFixed(2)}`).join())).toEqual(['slab 6.00,frame 3.09', 'slab 8.30,frame 3.09', 'slab 21.70']);
    // 온도가 같은 두 방에서도 같은 면의 열관류율은 하나다
    const film = again(own, {}, {}, SET, { film: { roof: 0.1, floor: 0.17, cool: 0.13 } });
    expect(['101', '201'].map((r) => row(film, r).lines.find((l) => l.to === 'room' && l.name === 'F1')!.u!.toFixed(4))).toEqual(['3.0303', '3.0303']);
    const swapped = warm.rows.flatMap((x) => x.lines.filter((l) => l.to === 'room').map((l) => l.watts!)).reduce((a, b) => a + b, 0);
    const board = new LossBoard(warm, own.o.index.lengthUnit);
    expect([Math.abs(swapped) < 1e-6, warm.cools.map((c) => c.temp), warm.loose.length, board.all.total.toFixed(3)]).toEqual([true, [8], 0, (warm.rows.reduce((s, x) => s + x.total!, 0) + warm.loose.reduce((s, l) => s + l.watts, 0)).toFixed(3)]);
  });
  it('모르는 것이 있으면 적어도 그만큼이라고 하고, 더 더운 옆방 쪽을 모르면 많은지 적은지도 모른다', () => {
    const lost = again(own, {}, {}, { inside: 20, outside: -10, change: 0.5 });
    expect([row(lost, '102').least, row(lost, '102').vague, told(lost, '102').filter((l) => !l.endsWith('W'))]).toEqual([true, false, ['floor>ground 12.00', 'wall>cool창고 8.40']]);
    const blind = again(own, { 101: '24', 창고: '8' }, { 102: '없음' }, SET, { cool: '창고', lambda: {}, given: {} });
    expect([row(blind, '101').least, row(blind, '102').change]).toEqual([false, 0.5]);
    // 온도를 넣지 않으면 넓이만 있다
    const bare = again(own, {}, {}, {});
    expect([bare.rows.every((r) => r.total === undefined && r.least), (lossMade(bare, own.o.index.lengthUnit) as { count: string }).count]).toEqual([true, '방 3개의 면을 쟀습니다.']);
  });
  it('표와 그림과 CSV가 같은 것을 말하고, 넣은 값은 틀에 남는다', () => {
    const board = new LossBoard(again(own, { 101: '24', 창고: '8' }, { 201: '1,5' }, { ...SET, spare: 10 }), own.o.index.lengthUnit);
    const [page] = toEnd(board.lay(LOSS_PEN, { w: board.width(LOSS_PEN), h: Infinity }))!;
    const texts = page!.signs!.flatMap((s) => s.texts.map((t) => t.text));
    const total = Math.round(row(board.found, '101').total!);
    expect([page!.fills!.length, texts.filter((t) => t === `${total} W`).length, ['방마다의 열손실', '방의 면마다의 열손실', '천장', '옆방: 102', '더한 합'].filter((s) => !texts.some((t) => t.includes(s)))]).toEqual([3, 1, []]);
    const rows = board.csv();
    const kinds = rows.slice(1).map((r) => r[0]);
    expect([rows.every((r) => r.length === rows[0]!.length), ['방', '면', '이음', '층의 합계', '모든 층'].map((k) => kinds.filter((x) => x === k).length), row(board.found, '201').change]).toEqual([true, [3, 16, 5, 2, 1], 1.5]);
    const joint = rows.find((r) => r[0] === '이음' && r[3] === '102')!;
    expect(['부위', '길이 (m)', 'ψ (W/(m·K))', '이음 (W)'].map((k) => joint[rows[0]!.indexOf(k)])).toEqual(['벽면에 드러난 바닥판의 옆면', 8.3, 0.5, 124.5]);
    expect([texts.includes('방마다의 이음'), board.notes().some((n) => n.startsWith('방으로 적히지 않은 데에 닿은 이음'))]).toEqual([true, false]);
    expect([['20', '-5', '−5', '1,5', 'x', ''].map(roomValue), lossSetOf({ inside: 20, outside: 'x', change: -1, spare: 10 })]).toEqual([[20, -5, -5, 1.5, undefined, undefined], { inside: 20, spare: 10 }]);
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['losses'], ticks: [], loss: { outside: -5 }, temps: [['["1층","101",""]', '24']] })).toMatchObject({ tables: ['losses'], loss: { outside: -5 }, temps: [['["1층","101",""]', '24']] });
  });
  it('방의 곁을 지나는 긴 벽은 그 칸의 그림에서 자른다(114차 — 옥탑 곁의 파라펫이 종이 밖까지 그어졌다)', () => {
    const { parts } = own.found;
    const board = new LossBoard({ ...own.found, parts: { ...parts, prints: () => [segsOf([-50, -0.2, 50, -0.2, 50, 0, -50, 0])] } }, own.o.index.lengthUnit);
    const [page] = toEnd(board.lay(LOSS_PEN, { w: board.width(LOSS_PEN), h: Infinity }))!;
    const wide = (layer: string): number => ((xs) => Math.max(...xs) - Math.min(...xs))(page!.signs!.filter((x) => x.layer === layer).flatMap((x) => x.lines.flatMap((l) => l.points.filter((_, i) => !(i % 2)))));
    expect([wide('IfcWall') > 5000, wide('IfcWall') < wide('IfcSpace')]).toEqual([true, true]);
  });
  it('벽의 위로 트인 자리는 방의 면에 든 만큼만 센다: 천장까지만 세운 벽은 트인 벽이 아니다(108차)', () => {
    // 폭 4, 높이 3인 면에서 2.4부터 위가 트였다. 적힌 자리는 9까지 올라간다
    const face = (from: number): Face => ({ area: 12, z: [0, 3], holes: [{ open: true, pass: false, ring: [[0, from], [4, from], [4, 9], [0, 9]] }] }) as unknown as Face;
    expect([bare(face(2.4)), bare(face(1.4))]).toEqual([false, true]);
  });
  it('앞 판과 견주면 달라진 방의 합만 적는다', async () => {
    const was = await siteOf({ ...HOUSE, items: HOUSE.items.map((x) => (x.name === '201' ? { ...x, name: '202' } : x.holes?.[0]?.cls === 'WINDOW' ? { ...x, holes: [] } : x)) }, {}, {});
    const rev = { host: was.host, counted: new Counted(was.host), pairs: new Map(), changed: { any: { now: new Set() } } } as unknown as Revision;
    const got = (await compareTable('losses', own.host, own.counted, rev, own.o.index.lengthUnit, no))!;
    const how = got.changes[0]!.how.split(' · ');
    expect([got.changes.length, got.changes[0]!.what, how.filter((s) => /^(10[12]):|^(더해진|빠진) 것/.test(s)).map((s) => s.replace(/ [\d,]+ W.*/, ''))]).toEqual([1, '방마다의 열손실', ['101:', '102:', '더해진 것: 2층', '빠진 것: 2층'].map((s) => s)]);
  });
});

it('벽 없이 트인 방과 방으로 적지 않은 데를 가른다(거기 이어진 벽의 끝까지). 돌린 피트 파일이어도 같다', async () => {
  // A(4000)와 B(4000)는 벽 없이 이어지고, 북쪽은 C(3000)와 방 없는 칸이다. C는 높이가 2600이라 A에서 보면 방 없는 칸(1000)이 C의 위(200)의 가는 띠로 이어진다: 띠까지 고르면 폭이 0.54 m다(120차 — 전에는 온 덩어리를 벽 끝의 띠로 보고 모르는 것이 없다고 했다)
  const items: ThermItem[] = [
    wall(0, box(-200, -200, 8400, 200)), wall(0, box(-200, 6200, 8400, 200)), wall(0, box(-200, 0, 200, 6200)), wall(0, box(8000, 0, 200, 6200)), wall(0, box(0, 3000, 8000, 200), { layers: [['블록', 200]] }), wall(0, box(3000, 3200, 200, 3000), { layers: [['블록', 200]] }),
    slab(0, box(-200, -200, 8400, 6600), -200), slab(0, box(-200, -200, 8400, 6600), 2800),
    ...([['A', 0, 0, 4000], ['B', 4000, 0, 4000], ['C', 0, 3200, 3000]] as const).map(([no, x, y, w]): ThermItem => ({ cls: 'SPACE', storey: 0, name: no, ring: box(x, y, w, 3000), h: no === 'C' ? 2600 : 2800 })),
  ];
  const site = await siteOf({ ...HOUSE, storeys: [{ name: '1층', z: 0 }], items }, SET, {}, { turn: 30, at: [250_000, 480_000, 0], unit: 'ft' });
  const f = again(site, { B: '15' });
  expect([told(f, 'A'), row(f, 'A').skipped.toFixed(2), row(f, 'A').least, row(f, 'B').vague, told(f, 'C').filter((l) => l.startsWith('wall'))]).toEqual([
    ['floor>ground 12.00 1800.0W', 'none>openB 8.40', 'roof>air 12.00 3600.0W', 'wall>air 19.60 2352.0W', 'wall>blank 3.40', 'wall>roomC 7.80 0.0W'], '0.00', true, true,
    ['wall>air 15.60 1872.0W', 'wall>blank 7.80', 'wall>roomA 7.80 0.0W'],
  ]);
});

it('바닥판 밑의 보는 아래 방의 것, 옆에 바닥판이 닿은 보는 위아래 반씩이고 두 번 세지 않는다. 칸막이에 선 기둥은 두 방에 반씩이고, 방이 없는 자리의 몫은 층에 남는다(114차)', async () => {
  // 안쪽 4000 + 200 + 4000인 두 층. 1층 남쪽의 보는 바닥판 밑(2400 ~ 2800), 북쪽의 보는 바닥판이 옆에 닿는다(2400 ~ 3000). 1층 남쪽 칸막이 자리에 폭 400인 기둥. 202는 방으로 적지 않았다
  const [E, C] = [{ h: 2400 }, { material: '콘크리트' }];
  const items: ThermItem[] = [
    wall(0, box(-200, -200, 4100, 200), E), wall(0, box(4300, -200, 4100, 200), E), { cls: 'COLUMN', storey: 0, ring: box(3900, -200, 400, 200), h: 2400, ...C }, wall(0, box(-200, 3000, 8600, 200), E), wall(1, box(-200, -200, 8600, 200)), wall(1, box(-200, 3000, 8600, 200)),
    ...[0, 1].flatMap((s) => [wall(s, box(-200, 0, 200, 3000)), wall(s, box(8200, 0, 200, 3000)), wall(s, box(4000, 0, 200, 3000), { layers: [['블록', 200]] })]),
    { cls: 'BEAM', storey: 0, ring: box(-200, -200, 8600, 200), z: 2400, h: 400, ...C }, { cls: 'BEAM', storey: 0, ring: box(-200, 3000, 8600, 200), z: 2400, h: 600, ...C },
    slab(0, box(-200, -200, 8600, 3400), -200), slab(0, box(-200, -200, 8600, 3200), 2800), slab(1, box(-200, -200, 8600, 3400), 2800),
    ...([['101', 0, 0], ['102', 0, 4200], ['201', 1, 0]] as const).map(([no, storey, x]): ThermItem => ({ cls: 'SPACE', storey, name: no, ring: box(x, 0, 4000, 3000), h: storey ? 2800 : 2400 })),
  ];
  const { found } = await siteOf({ ...HOUSE, items }, SET, { psi: { slab: 1, beam: 1, column: 1 } }, { turn: 20, at: [120_000, 80_000, 0] });
  // 101의 보: 남쪽 4.3 + 옆 0.2, 북쪽 4.3 + 옆 0.2의 반. 바닥판의 옆면: 남쪽 4.3 + 옆 3.2의 반. 201의 지붕판: 칸막이의 앞(4000)까지 4.2 × 2 + 3.4
  expect(found.rows.map((r) => `${name(found, r.at)} ${r.joints.map((j) => `${j.seam} ${j.long.toFixed(2)}`).join()}`).sort()).toEqual(['101 slab 3.75,column 1.20,beam 6.75', '102 slab 3.75,column 1.20,beam 6.75', '201 slab 15.50,beam 2.20']);
  // 202의 자리: 지붕판 4.4 × 2 + 3.4, 바닥판의 옆면 7.6의 반, 보 4.6의 반
  expect([found.loose.map((l) => `${l.level} ${(l.watts / 30).toFixed(2)}`).sort(), found.unset]).toEqual([['0 2.30', '1 16.00'], []]);
});
