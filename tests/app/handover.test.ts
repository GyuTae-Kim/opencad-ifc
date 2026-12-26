/**
 * 준공 인수인계 장부(111차 — assetbook.ts · assetjobs.ts · assetsheet.ts · ifc/model/assets.ts): 표(mm)에서 지은 작은 집을 진짜 모델 워커로 읽어, 기기마다의 방과 형식의 값과 빠진 칸과 점검 날이 손으로 낸 답과 같은지. 무작위 건물과의 견줌은 README에 적었다. 창은 handoverdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AssetGroup } from '../../src/contracts';
import { addSpan, type AssetBook, bookOf, type Cycle, cycleOf, datesIn, dateOf, filled, GROUPS, propsFor, spanOf } from '../../src/app/assetbook';
import { type Asset, assetsOf, assetSite, type AssetSite } from '../../src/app/assetjobs';
import { AssetBoard } from '../../src/app/assetsheet';
import { bookSheets } from '../../src/app/boardbook';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { DrawFiles, type Draft } from '../../src/app/drawfiles';
import { BOARD_PEN } from '../../src/app/joinerysheet';
import { toEnd } from '../../src/app/plancut';
import { dayOf, dayText, type Day } from '../../src/app/plandays';
import { Visibility } from '../../src/app/visibility';
import type { P2 } from './areaifc';
import { type AssetHouse, assetIfc, type AssetItem, type AssetOpts } from './assethouse';
import { opened, type Opened } from './modelcheck';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const no = (): boolean => false;
const day = (y: number, m: number, d: number): Day => dayOf(y, m, d)!;
const hostOf = (o: Opened): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
const open = async (house: AssetHouse, opts?: AssetOpts): Promise<Opened> => ((o) => (all.push(o), o))(await opened(assetIfc(house, opts)));
const siteOf = async (house: AssetHouse, opts?: AssetOpts): Promise<AssetSite> => ((h) => assetSite(h, no, new Counted(h)))(hostOf(await open(house, opts))) as Promise<AssetSite>;
const EVERY: AssetBook = bookOf({ groups: GROUPS }, null);
const box = (x: number, y: number, w: number, d: number): P2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];

/** 1층의 101(4000 × 3000)과 102, 그 위의 두 방만 한 201. 방 요소는 2600까지이고 바닥판은 2800 ~ 3000. 복도(y −1700 ~ −200)는 방으로 그리지 않았다 */
const ROOMS: AssetHouse['rooms'] = [{ key: 'A', storey: 0, no: '101', name: '방', ring: box(0, 0, 4000, 3000), h: 2600 }, { key: 'B', storey: 0, no: '102', name: '욕실', ring: box(4200, 0, 4000, 3000), h: 2600, covers: { FloorCovering: '타일' } }, { key: 'C', storey: 1, no: '201', name: '방', ring: box(0, 0, 8200, 3000), h: 2600 }];
const STOREYS = [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }, { name: '옥상', z: 6000 }];
const WALLS: NonNullable<AssetHouse['walls']> = [{ storey: 0, box: [4000, 0, 200, 3000, 0, 2800], fits: ['문'] }, { storey: 0, box: [-200, -200, 200, 3400, 0, 2800], fits: ['창'] }, { storey: 0, box: [0, -200, 8400, 200, 0, 2800] }, ...[0, 1].map((storey) => ({ storey, cls: 'SLAB', box: [-200, -200, 8600, 3400, 2800, 200] as const }))];

describe('날과 글(손셈)', () => {
  it('달과 해는 시작한 날에서 바로 세어 달의 끝과 윤년에도 밀리지 않고, 시작한 날과 열세째 달의 첫날은 들지 않는다', () => {
    const list = (from: Day, text: string, a: Day, b: Day): string[] => datesIn(from, spanOf(text)!, a, b).map((d) => dayText(d));
    expect(list(day(2026, 1, 31), 'P1M', day(2026, 1, 31), day(2026, 6, 1))).toEqual(['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
    expect(list(day(2024, 2, 29), 'P1Y', day(2025, 1, 1), day(2029, 1, 1))).toEqual(['2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
    expect(list(day(2020, 1, 1), 'P2W', day(2026, 12, 1), day(2027, 1, 1))).toEqual(['2026-12-09', '2026-12-23']);
    expect(list(day(2025, 12, 1), 'P6M', day(2026, 12, 1), day(2027, 12, 1))).toEqual(['2026-12-01', '2027-06-01']);
    expect(dayText(addSpan(day(2027, 8, 31), spanOf('P1Y6M')!))).toBe('2029-02-28');
  });
  it('적지 않았다는 글은 빈 글이고, 두 가지로 읽히는 날과 날로 떨어지지 않는 기간은 읽지 않는다', () => {
    expect(['-', ' N/A ', '미정', 'TBD', '없음', '', 'k. A.', '未定', 'ABC', '0', 'NA-100', 'N'].map(filled)).toEqual(['', '', '', '', '', '', '', '', 'ABC', '0', 'NA-100', 'N']);
    expect(['2026-03-05', '2026.3.5', '2026-03-05T09:00:00', '13/4/2026', '3/4/2026', '봄', ''].map((s) => ((d) => (typeof d === 'number' ? dayText(d) : d))(dateOf(s)))).toEqual(['2026-03-05', '2026-03-05', '2026-03-05', '2026-04-13', null, null, undefined]);
    expect(['P1Y', 'P18M', 'P2W', 'P1Y2M10D', 'P0.5Y', 'P1.5M', 'PT12H', 'P0D', '1년'].map(spanOf)).toEqual([{ months: 12, days: 0 }, { months: 18, days: 0 }, { months: 0, days: 14 }, { months: 14, days: 10 }, { months: 6, days: 0 }, null, null, null, null]);
  });
  it('넣은 주기는 형식의 GlobalId로 잇고, 그것이 바뀐 판에서는 갈래와 이름이 같은 형식이 하나뿐일 때만 잇는다. 꼴이 아닌 것은 뺀다', () => {
    const cycle: Cycle = { every: 6, unit: 'month', alt: '["IfcPump","","P"]' };
    const { cycles } = bookOf(null, [['g1', cycle], ['g2', { ...cycle, every: 0 }], ['g3', { ...cycle, unit: 'x' }], 7]);
    const find = (key: string, here: string[], twins = 1, alt = cycle.alt): number | undefined => cycleOf(cycles, { key, alt }, new Set(here), twins)?.every;
    expect([cycles.size, find('g1', ['g1']), find('new', ['new']), find('new', ['new'], 2), find('new', ['new', 'g1']), find('new', ['new'], 1, 'x')]).toEqual([1, 6, 6, undefined, undefined, undefined]);
    expect([propsFor('installed', false), propsFor('installed', true), propsFor('docs', false)]).toEqual([[['Pset_InstallationOccurrence.InstallationDate', 'IFCDATE']], [['Pset_InstallationOccurrence.InstallationDate', 'IFCLABEL']], []]);
  });
});

const place = (site: AssetSite, a: Asset | undefined): string => (a ? `${a.thing.rooms.map((i) => site.rooms[i]!.number).join('+') || '-'} ${a.thing.by}${a.thing.apart ? ` ≠${a.thing.apart.map((i) => site.rooms[i]!.number).join('+')}` : ''} ${a.thing.floor?.name ?? '-'}` : '');
describe('어느 방의 것인지', () => {
  /** 이름, 클래스, 층, 상자, 답, 갈래 */
  const TABLE: [name: string, cls: string, storey: number, box: AssetItem['box'], want: string, group: AssetGroup, more?: Partial<AssetItem>][] = [
    ['문', 'DOOR', 0, [4000, 1000, 200, 900, 0, 2100], '101+102 said 1층', 'door', { bound: ['A'] }],
    ['창', 'WINDOW', 0, [-200, 1000, 200, 1200, 900, 1200], '101 sides 1층', 'window'],
    ['벽에 붙은 세면기', 'SANITARYTERMINAL', 0, [4200, 200, 500, 400, 600, 300], '102 in 1층', 'sanitary'],
    ['천장 속의 팬', 'FAN', 0, [1000, 1000, 400, 400, 2650, 100], '101 above 1층', 'mech'],
    ['옥상의 실외기', 'UNITARYEQUIPMENT', 2, [1000, 1000, 1500, 900, 0, 900], '- none 옥상', 'mech'],
    ['102 쪽 면에 묻은 스위치', 'SWITCHINGDEVICE', 0, [4160, 2500, 40, 80, 1100, 80], '102 near 1층', 'elec'],
    ['벽을 지나는 그릴', 'AIRTERMINAL', 0, [4000, 200, 200, 300, 2200, 200], '101+102 between 1층', 'mech'],
    // 벽 너머의 방은 0.35 m 안이어도 제 방이 아니다
    ['복도 쪽 면의 스위치', 'SWITCHINGDEVICE', 0, [1000, -200, 80, 40, 1100, 80], '- none 1층', 'elec'],
    ['복도의 소화기함', 'FIRESUPPRESSIONTERMINAL', 0, [2000, -320, 400, 120, 600, 800], '- none 1층', 'fire'],
    ['바닥 배수구', 'WASTETERMINAL', 1, [6000, 1000, 100, 100, -120, 120], '201 in 2층', 'sanitary'],
    ['적힌 방이 다른 펌프', 'PUMP', 0, [500, 500, 300, 300, 0, 300], '102 said ≠101 1층', 'mech', { held: 'B' }],
    ['형상이 없는 보일러', 'BOILER', 0, undefined, '101 said 1층', 'mech', { held: 'A' }],
    ['공조기', 'UNITARYEQUIPMENT', 1, [2000, 1000, 1000, 800, 0, 1500], '201 in 2층', 'mech'],
    ['공조기 속의 팬', 'FAN', 1, [2100, 1100, 300, 300, 100, 300], '', 'mech', { within: '공조기' }],
    ['연기 감지기', 'SENSOR', 1, [3000, 1500, 100, 100, 2540, 50], '201 in 2층', 'fire', { pre: 'SMOKESENSOR' }],
    ['두 번 적은 감지기', 'SENSOR', 1, [3000, 1500, 100, 100, 2540, 50], '', 'fire', { pre: 'SMOKESENSOR' }],
    ['온도 감지기', 'SENSOR', 1, [3500, 1500, 100, 100, 1500, 100], '201 in 2층', 'elec', { pre: 'TEMPERATURESENSOR' }],
    ['관', 'PIPESEGMENT', 1, [5000, 200, 50, 500, 0, 50], '', 'mech'],
  ];
  const house: AssetHouse = { storeys: STOREYS, rooms: ROOMS, walls: WALLS, zones: [{ name: '세대 A', rooms: ['A', 'B'] }], items: TABLE.map(([name, cls, storey, b, , , more]) => ({ name, cls, storey, ...(b ? { box: b } : {}), ...more })) };
  it('적힌 방이 먼저이고, 없으면 놓인 자리다: 천장 속은 그 아래 방, 옥상과 벽 너머는 아니고, 두 방 사이는 둘 다다(돌린 먼 좌표의 피트 파일)', async () => {
    const site = await siteOf(house, { unit: 'ft', turn: 30, at: [250_000, 480_000, 12_000] });
    const { assets } = assetsOf(site, EVERY, day(2026, 12, 1));
    const by = new Map(assets.map((a) => [a.thing.fact.name, a]));
    expect(TABLE.map(([name]) => [name, place(site, by.get(name)), by.get(name)?.thing.kind.group])).toEqual(TABLE.map(([name, , , , want, group]) => [name, want, want ? group : undefined]));
    expect([site.twins, by.get('문')!.thing.zones, by.get('연기 감지기')!.thing.zones]).toEqual([1, ['세대 A'], []]);
  });
  it('방마다의 수에서 두 방 사이의 것은 두 방에 세고 합계에는 한 번이다. 방 하나의 종이에는 그 방의 것과 마감이 있다', async () => {
    const o = await open(house);
    const site = (await assetSite(hostOf(o), no, new Counted(hostOf(o))))!;
    const found = assetsOf(site, EVERY, day(2026, 12, 1));
    const board = new AssetBoard(found, o.index.lengthUnit);
    const rooms = board.tables()[0]!;
    const at = (h: string): number => rooms.heads.indexOf(h);
    expect(rooms.rows.map((r) => [r[0], r[1], r[at('문')], r[at('모두')], r.at(-1)])).toEqual([['101 방', '1층', '1', '5', '세대 A'], ['102 욕실', '1층', '1', '5', '세대 A'], ['201 방', '2층', '', '4', ''], ['방 없음', '1층', '', '2', ''], ['방 없음', '옥상', '', '1', ''], ['합계', '', '1', '15', '']]);
    expect(board.notes().filter((t) => /\d개/.test(t))).toEqual(['두 방 사이의 것 2개는 두 방에 모두 셌고 합계에는 한 번만 셌습니다. 방마다의 수를 더하면 합계보다 큽니다.', '천장 속이라 그 아래 방의 것으로 본 것이 1개 있습니다.', '벽 속이라 가장 가까운 방의 것으로 본 것이 2개 있습니다.', '파일에 적힌 방과 놓인 자리의 방이 다른 것이 1개 있습니다. 파일을 따랐고 비고에 적었습니다.', '방을 찾지 못한 것이 3개 있습니다. 「방 없음」에 층마다 셌습니다.', '다른 것과 같은 자리에 두 번 적힌 요소 1개는 한 번만 셌습니다.']);
    const one = new AssetBoard(found, o.index.lengthUnit, { what: 'room', room: 1 });
    const [things, leaves, covers] = one.tables();
    expect([things!.mark, things!.count, things!.rows.map((r) => [r[1], r.at(-1)])]).toEqual(['102 욕실 · 기기', '1층 · 세대 A · 모두 4개', [['벽에 붙은 세면기', ''], ['벽을 지나는 그릴', '두 방 사이의 벽 속'], ['적힌 방이 다른 펌프', '놓인 자리로는 101 방'], ['102 쪽 면에 묻은 스위치', '가까운 방']]]);
    expect([leaves!.rows.map((r) => r.at(-1)), covers!.rows[0]]).toEqual([['101 방'], ['바닥', '12 m²', '타일']]);
    const pages = toEnd(one.lay({ ...BOARD_PEN, size: 1 }, { w: 40, h: Infinity }))!;
    expect([pages.length, pages[0]!.signs!.some((s) => s.texts.some((t) => t.text === '102 욕실 · 기기'))]).toEqual([1, true]);
    const csv = one.csv();
    expect([csv.length, csv.every((r) => r.length === csv[0]!.length), csv.slice(1).every((r) => String(r[2]).includes('102 욕실'))]).toEqual([6, true, true]);
  });
  it('방이 든 건축 파일에 설비 파일을 겹치면 설비 파일의 기기도 그 방의 것이다', async () => {
    const first = await open({ storeys: STOREYS, rooms: ROOMS, walls: WALLS.map((w) => ({ ...w, fits: [] })), items: [] });
    const second = await open({ storeys: STOREYS, rooms: [], items: [{ cls: 'PUMP', storey: 0, box: [500, 500, 300, 300, 0, 300], name: '펌프' }, { cls: 'FAN', storey: 0, box: [5000, 1000, 400, 400, 2650, 100], name: '팬' }] });
    const parts = new Map([...second.b.products].flatMap(([id, p]) => (p.bbox ? [[id, { meshes: p.meshes, box: Array.from(p.bbox) }] as const] : [])));
    const t = [0, 1, 2].map((k) => (second.index.shift[k] ?? 0) - (first.index.shift[k] ?? 0));
    const draft = { name: '설비.ifc', tree: second.tree, client: second.c, index: second.index, raw: { meshes: second.b.meshes, boxes: parts }, at: { c: 1, s: 0, t, at: t }, rise: 0, meshes: second.b.meshes, parts, rooms: false, grids: false, gone: () => false } as unknown as Draft;
    const host: CutHost = { ...hostOf(first), over: new DrawFiles(first.index, { files: [draft], far: [], storey: null, xray: false }) };
    const site = (await assetSite(host, no, new Counted(host)))!;
    expect(assetsOf(site, EVERY, 0).assets.map((a) => [a.thing.fact.name, a.thing.file, place(site, a)])).toEqual([['팬', 1, '102 above 1층'], ['펌프', 1, '101 in 1층']]);
  });
});

describe('적힌 것과 빠진 것과 달력', () => {
  const M = 'Pset_ManufacturerTypeInformation';
  const label = (s: string): string => `IFCLABEL('${s}')`;
  const date = (s: string): string => `IFCDATE('${s}')`;
  const long = (s: string): string => `IFCDURATION('${s}')`;
  const pump = (k: number, sets: AssetItem['sets'], type = 'T'): AssetItem => ({ cls: 'PUMP', storey: 0, box: [300 + 500 * k, 500, 200, 200, 0, 300], name: `p${k}`, type, sets: sets ?? {} });
  const house: AssetHouse = {
    storeys: STOREYS.slice(0, 1), rooms: ROOMS.slice(0, 1),
    types: {
      T: { cls: 'PUMPTYPE', name: '펌프', sets: { [M]: { Manufacturer: label('ABC'), ModelReference: label('M-1'), OperationalDocument: { doc: 'https://a.test/op.pdf' } }, Pset_ManufacturerOccurrence: { SerialNumber: "IFCIDENTIFIER('0000')" }, Pset_Warranty: { WarrantyPeriod: long('P1Y') }, Pset_ServiceLife: { ServiceLifeDuration: { set: long('P10Y'), low: long('P5Y'), up: long('P20Y') } }, Pset_MaintenanceTriggerDuration: { DurationMaintenanceLevel: long('P6M') } }, docs: [['설명서', 'https://a.test/m.pdf']] },
      U: { cls: 'PUMPTYPE', name: '펌프', sets: { 'Identity Data': { Manufacturer: label('XYZ') } } },
    },
    items: [
      pump(0, { Pset_ManufacturerOccurrence: { SerialNumber: "IFCIDENTIFIER('S-0')" }, Pset_InstallationOccurrence: { InstallationDate: date('2026-01-31') }, Pset_Warranty: { WarrantyStartDate: date('2024-02-29') } }),
      pump(1, { [M]: { Manufacturer: label('DEF') }, Pset_ManufacturerOccurrence: { SerialNumber: "IFCIDENTIFIER('N/A')" }, Pset_Warranty: { WarrantyStartDate: date('2026-03-01'), WarrantyEndDate: date('2027-05-31') } }),
      pump(2, { [M]: { Manufacturer: label('-') }, Pset_InstallationOccurrence: { InstallationDate: date('3/4/2026') } }),
      pump(3, {}, 'U'),
    ],
  };
  let site: AssetSite;
  let unit: { name: string; toMetre: number };
  beforeAll(async () => {
    const o = await open(house);
    unit = o.index.lengthUnit;
    site = (await assetSite(hostOf(o), no, new Counted(hostOf(o))))!;
  });
  it('하나하나에 적힌 것이 형식을 이기되 빈 글은 이기지 않고, 형식의 일련번호는 물려받지 않고, 이름이 같은 두 형식은 따로다', () => {
    const found = assetsOf(site, EVERY, day(2026, 12, 1));
    expect(found.assets.map((a) => [a.thing.fact.name, a.maker, a.model, a.serial, a.over, a.missing.join()])).toEqual([['p0', 'ABC', 'M-1', 'S-0', false, ''], ['p1', 'DEF', 'M-1', '', true, 'serial,installed'], ['p2', 'ABC', 'M-1', '', false, 'serial,installed,end'], ['p3', 'XYZ', '', '', false, 'model,serial,installed,end,cycle']]);
    expect([found.kinds.map((k) => k.items.length), found.assets[0]!.docs.map((d) => [d.name, d.url]), found.assets[2]!.unread]).toEqual([[3, 1], [['설명서', 'https://a.test/m.pdf'], ['OperationalDocument', 'https://a.test/op.pdf']], ['3/4/2026']]);
    // 표: 형식마다의 빠진 칸(제조사 · 모델 · 일련번호 · 설치한 날 · 보증이 끝나는 날 · 점검 주기)
    expect(new AssetBoard(found, unit).tables()[1]!.rows.map((r) => r.slice(2, 9))).toEqual([['3', '0', '0', '2', '2', '1', '0'], ['1', '0', '1', '1', '1', '1', '1'], ['4', '0', '1', '3', '3', '2', '1']]);
  });
  it('보증과 수명은 달력으로 더하고, 파일의 주기로 열두 달의 점검 날을 낸다. 넣은 주기와 시작한 날이 앞선다', () => {
    const said = (f: ReturnType<typeof assetsOf>): string[] => f.dues.map((d) => `${d.month} ${d.what} ${d.days.map(dayText).join()} ${d.items.map((x) => x.thing.fact.name).join()}`);
    const file = assetsOf(site, EVERY, day(2026, 12, 1));
    expect([file.assets[0]!.end, file.assets[0]!.life].map((d) => dayText(d!))).toEqual(['2025-02-28', '2036-01-31']);
    expect([said(file), file.ended, file.adrift]).toEqual([['2027-01 check 2027-01-31 p0', '2027-05 warranty 2027-05-31 p1', '2027-07 check 2027-07-31 p0'], 1, 2]);
    const kind = site.kinds.find((k) => site.things.filter((t) => t.kind === k).length === 3)!;
    const mine = assetsOf(site, bookOf(null, [[kind.key, { every: 3, unit: 'month', from: day(2026, 11, 30), alt: kind.alt }]]), day(2026, 12, 15));
    expect([said(mine).filter((s) => s.includes('check')), mine.adrift, mine.assets[1]!.how]).toEqual([['2027-02 check 2027-02-28 p0,p1,p2', '2027-05 check 2027-05-30 p0,p1,p2', '2027-08 check 2027-08-30 p0,p1,p2', '2027-11 check 2027-11-30 p0,p1,p2'], 0, 'own']);
    const calendar = new AssetBoard(mine, unit, { what: 'calendar' });
    expect([calendar.tables()[0]!.mark, calendar.tables()[0]!.rows, calendar.notes()[2]]).toEqual(['2027-02', [['정기 점검', '28', '1층', '101 방', '펌프', '3', 'p0, p1, p2']], '2026-12-15부터 2027-12-14까지입니다. 날은 시작한 날에서 달력의 날과 달로 셌고, 그 달에 없는 날은 그 달의 마지막 날입니다. 쉬는 날은 가리지 않았습니다.']);
    expect(bookSheets(calendar.csv(), '장부').map((s) => [s.name, s.rows.length])).toEqual([['장부', 5], ['점검 달력', 14]]);
  });
  it('IFC2X3에서는 갈래를 형식의 클래스로 알고, 달력의 날과 초로 적힌 기간을 읽는다', async () => {
    const old = await siteOf({ storeys: STOREYS.slice(0, 1), rooms: ROOMS.slice(0, 1), items: [{ cls: 'FLOWTERMINAL', storey: 0, box: [500, 500, 400, 400, 0, 400], name: 'w', type: 'W', sets: { Pset_Warranty: { WarrantyStartDate: { cal: [2026, 3, 1] }, WarrantyPeriod: 'IFCTIMEMEASURE(63072000.)' } } }, { cls: 'FLOWCONTROLLER', storey: 0, box: [1500, 500, 100, 100, 0, 100], name: 'c' }], types: { W: { cls: 'SANITARYTERMINALTYPE', name: 'WC', pre: 'TOILETPAN' } } }, { old: true });
    expect(assetsOf(old, EVERY, 0).assets.map((a) => [a.thing.fact.name, a.thing.kind.cls, a.thing.kind.pre, a.thing.kind.group, a.end && dayText(a.end)])).toEqual([['w', 'IfcSanitaryTerminal', 'TOILETPAN', 'sanitary', '2028-03-01'], ['c', 'IfcFlowController', '', 'etc', undefined]]);
  });
});
