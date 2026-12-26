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
  it('환기와 창 둘레의 이음을 더하고, 방으로 나누지 않은 이음은 층의 합에만 있다. 두 방 사이에 오간 열은 더하면 없다', () => {
    const r = row(warm, '101');
    const conduct = 15.12 + 2280 + 480 + 4025.6 + 65.1 + 61.2;
    // 창 2200 × 1200의 둘레 6.8 가운데 1000/2200, ψ 0.1, 34 K
    expect([r.conduct, r.air!, r.seams, r.total!].map((v) => v.toFixed(1))).toEqual([conduct, 33.6 * 0.5 * AIR_HEAT * 34, (6.8 * 1000 * 0.1 * 34) / 2200, conduct + 33.6 * 0.5 * AIR_HEAT * 34 + (6.8 * 1000 * 0.1 * 34) / 2200].map((v) => v.toFixed(1)));
    // 온도가 같은 두 방에서도 같은 면의 열관류율은 하나다
    const film = again(own, {}, {}, SET, { film: { roof: 0.1, floor: 0.17, cool: 0.13 } });
    expect(['101', '201'].map((r) => row(film, r).lines.find((l) => l.to === 'room' && l.name === 'F1')!.u!.toFixed(4))).toEqual(['3.0303', '3.0303']);
    const swapped = warm.rows.flatMap((x) => x.lines.filter((l) => l.to === 'room').map((l) => l.watts!)).reduce((a, b) => a + b, 0);
    const board = new LossBoard(warm, own.o.index.lengthUnit);
    expect([Math.abs(swapped) < 1e-6, warm.cools.map((c) => c.temp), warm.loose.length > 0, board.all.total.toFixed(3)]).toEqual([true, [8], true, (warm.rows.reduce((s, x) => s + x.total!, 0) + warm.loose.reduce((s, l) => s + l.watts, 0)).toFixed(3)]);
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
    expect([rows.every((r) => r.length === rows[0]!.length), ['방', '면', '층의 합계', '모든 층'].map((k) => kinds.filter((x) => x === k).length), row(board.found, '201').change]).toEqual([true, [3, 16, 2, 1], 1.5]);
    expect([['20', '-5', '−5', '1,5', 'x', ''].map(roomValue), lossSetOf({ inside: 20, outside: 'x', change: -1, spare: 10 })]).toEqual([[20, -5, -5, 1.5, undefined, undefined], { inside: 20, spare: 10 }]);
    expect(formOf({ name: '틀', plans: [], sides: [], cuts: [], tables: ['losses'], ticks: [], loss: { outside: -5 }, temps: [['["1층","101",""]', '24']] })).toMatchObject({ tables: ['losses'], loss: { outside: -5 }, temps: [['["1층","101",""]', '24']] });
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
  // A(4000)와 B(4000)는 벽 없이 이어지고, 북쪽은 C(3000)와 방 없는 칸이다
  const items: ThermItem[] = [
    wall(0, box(-200, -200, 8400, 200)), wall(0, box(-200, 6200, 8400, 200)), wall(0, box(-200, 0, 200, 6200)), wall(0, box(8000, 0, 200, 6200)), wall(0, box(0, 3000, 8000, 200), { layers: [['블록', 200]] }), wall(0, box(3000, 3200, 200, 3000), { layers: [['블록', 200]] }),
    slab(0, box(-200, -200, 8400, 6600), -200), slab(0, box(-200, -200, 8400, 6600), 2800),
    ...([['A', 0, 0, 4000], ['B', 4000, 0, 4000], ['C', 0, 3200, 3000]] as const).map(([no, x, y, w]): ThermItem => ({ cls: 'SPACE', storey: 0, name: no, ring: box(x, y, w, 3000), h: 2800 })),
  ];
  const site = await siteOf({ ...HOUSE, storeys: [{ name: '1층', z: 0 }], items }, SET, {}, { turn: 30, at: [250_000, 480_000, 0], unit: 'ft' });
  const f = again(site, { B: '15' });
  expect([told(f, 'A'), row(f, 'A').skipped.toFixed(2), row(f, 'A').least, row(f, 'B').vague, told(f, 'C').filter((l) => l.startsWith('wall'))]).toEqual([
    ['floor>ground 12.00 1800.0W', 'none>openB 8.40', 'roof>air 12.00 3600.0W', 'wall>air 19.60 2352.0W', 'wall>blank 2.80', 'wall>roomC 8.40 0.0W'], '0.00', true, true,
    ['wall>air 16.80 2016.0W', 'wall>blank 8.40', 'wall>roomA 8.40 0.0W'],
  ]);
});
