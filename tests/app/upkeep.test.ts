/**
 * 준공 인수인계 장부의 점검한 기록과 파일에 적힌 유지 보수의 일과 자산(112차 — assetlog.ts · assetjobs.ts · assetsheet.ts · ifc/model/upkeep.ts): 손으로 낸 날과 같은지. 무작위와의 견줌은 README에 적었다. 창은 handoverdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookOf } from '../../src/app/assetbook';
import { type AssetsFound, assetsOf, assetSite, type AssetSite, type Due } from '../../src/app/assetjobs';
import { dueAfter, emptyLog, erased, joinLogs, linkKeys, noted, packLog, repeatDays, unpackLog, type VisitLog } from '../../src/app/assetlog';
import { AssetBoard } from '../../src/app/assetsheet';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { dayOf, dayText, type Day } from '../../src/app/plandays';
import { Visibility } from '../../src/app/visibility';
import { type AssetHouse, assetIfc, type AssetOpts } from './assethouse';
import { opened, type Opened } from './modelcheck';

const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
const day = (y: number, m: number, d: number): Day => dayOf(y, m, d)!;
const siteOf = async (house: AssetHouse, opts?: AssetOpts): Promise<AssetSite> => {
  const o = await opened(assetIfc(house, opts));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  return (await assetSite(host, () => false, new Counted(host)))!;
};
const texts = (l: readonly Day[]): string => l.map(dayText).join(' ');
const MONTH = { months: 1, days: 0 };
const YEAR = { months: 12, days: 0 };

describe('한 뒤에 남은 날(손셈)', () => {
  it('정한 날에서 세면 늦게 한 것은 지난 날들만, 미리 한 것은 주기의 4분의 1 안쪽의 날까지만 한 것이다', () => {
    const start = day(2024, 3, 2);
    // 일곱 달 늦게 해도 다섯 달 뒤의 정한 날은 그대로다
    expect(texts(dueAfter(start, YEAR, day(2025, 10, 15), day(2028, 1, 1)))).toBe('2026-03-02 2027-03-02');
    // 91일 앞은 미리 한 것이고(365 ÷ 4 = 91.25), 92일 앞은 아니다
    expect([dueAfter(start, YEAR, day(2025, 12, 1), day(2027, 1, 1)), dueAfter(start, YEAR, day(2025, 11, 30), day(2027, 1, 1))].map(texts)).toEqual(['', '2026-03-02']);
    // 달의 끝은 시작한 날에서 센다
    expect(texts(dueAfter(day(2026, 1, 31), MONTH, day(2026, 2, 28), day(2026, 6, 1)))).toBe('2026-03-31 2026-04-30 2026-05-31');
    // 한 날에서 세면 그날에서 주기마다
    expect(texts(dueAfter(day(2025, 10, 15), YEAR, day(2025, 10, 15), day(2028, 1, 1)))).toBe('2026-10-15 2027-10-15');
  });
  it('파일의 되풀이: 몇째 요일, 달의 끝, 두 주마다의 요일들, 몇 번 하고 마침', () => {
    const [from, to] = [day(2026, 1, 1), day(2026, 7, 1)];
    expect(texts(repeatDays({ unit: 'month', every: 1, weekdays: [2], nth: 3 }, from, day(2026, 4, 1)))).toBe('2026-01-20 2026-02-17 2026-03-17');
    expect(texts(repeatDays({ unit: 'month', every: 1, weekdays: [5], nth: -1 }, from, day(2026, 4, 1)))).toBe('2026-01-30 2026-02-27 2026-03-27');
    expect(texts(repeatDays({ unit: 'month', every: 1, days: [31] }, from, day(2026, 4, 1)))).toBe('2026-01-31 2026-02-28 2026-03-31');
    expect(texts(repeatDays({ unit: 'week', every: 2, weekdays: [1, 4] }, from, day(2026, 2, 1)))).toBe('2026-01-01 2026-01-12 2026-01-15 2026-01-26 2026-01-29');
    expect(texts(repeatDays({ unit: 'year', every: 1, months: [3, 9], days: [1], times: 3 }, day(2026, 5, 1), day(2030, 1, 1)))).toBe('2026-09-01 2027-03-01 2027-09-01');
    expect(repeatDays({ unit: 'day', every: 1 }, from, to)).toHaveLength(181);
  });
});

describe('기록을 두고 합치고 잇기', () => {
  const what = { day: day(2026, 5, 1), work: '', who: '김', memo: '', keys: ['a'] };
  it('두 기기의 기록은 합쳐도 한 번이고, 한쪽에서 지운 것은 다른 쪽에서도 없어진다. 오늘보다 뒤의 날과 꼴이 아닌 것은 뺀다', () => {
    const one = noted(emptyLog(), what, { a: ['k', 't', '1층', '101'] });
    const two = noted(one, { ...what, day: day(2026, 6, 1) }, {});
    const sent = unpackLog(packLog('P', two, new Map([['g', { every: 1, unit: 'year', alt: 'x' }]])), day(2026, 6, 1))!;
    expect([sent.project, sent.log, sent.bad, [...sent.cycles]]).toEqual(['P', two, 0, [['g', { every: 1, unit: 'year', alt: 'x' }]]]);
    expect([joinLogs(one, two).more, joinLogs(two, one).more, joinLogs(two, erased(two, one.visits[0]!.id)).log.visits.map((v) => v.day), joinLogs(two, erased(two, one.visits[0]!.id)).less]).toEqual([1, 0, [day(2026, 6, 1)], 1]);
    // 이틀 앞의 날이 오늘이면 두 번째 것은 앞날의 기록이다
    expect([unpackLog(packLog('P', two, new Map()), day(2026, 5, 30))!.bad, unpackLog('{"format":"x"}', 0), unpackLog('{', 0)]).toEqual([1, null, null]);
  });
  it('GlobalId가 바뀐 기기는 보이는 것이 모두 같은 하나일 때만 잇고, 아니면 잃은 것으로 센다', () => {
    const look = (tag: string) => ['k', tag, '1층', '101'] as const;
    const log: VisitLog = { ...emptyLog(), visits: [{ ...what, id: '1', at: '2026-05-01T00:00:00.000Z', keys: ['a', 'b', 'c'] }], looks: { a: look('1'), b: look('2'), c: look('3') } };
    const got = linkKeys(log, [{ key: 'a', look: look('9') }, { key: 'new', look: look('2') }, { key: 'x', look: look('3') }, { key: 'y', look: look('3') }]);
    expect([[...got.of], got.guessed, got.lost]).toEqual([[['a', 0], ['b', 1]], 1, 1]);
  });
});

describe('장부에서', () => {
  const D = (s: string): string => `IFCDATE('${s}')`;
  const pump = (k: number, when?: string, type = 'T') => ({ cls: 'PUMP', storey: 0, box: [300 + 500 * k, 500, 200, 200, 0, 300] as const, name: `p${k}`, tag: `T-${k}`, type, ...(when ? { sets: { Pset_InstallationOccurrence: { InstallationDate: D(when) } } } : {}) });
  const house: AssetHouse = {
    storeys: [{ name: '1층', z: 0 }], rooms: [{ key: 'A', storey: 0, no: '101', name: '기계실', ring: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], h: 2600 }],
    types: { T: { cls: 'PUMPTYPE', name: '펌프', sets: { Pset_MaintenanceTriggerDuration: { DurationMaintenanceLevel: "IFCDURATION('P6M')" } } } },
    items: [pump(0, '2026-01-31'), pump(1, '2026-01-31'), pump(2)],
    jobs: [
      { name: '정비', type: 'MAINTENANCE', on: ['p0', 'p1'] },
      { name: '필터 갈기', type: 'NOTDEFINED', under: '정비', start: '2026-03-10', every: ['MONTHLY_BY_DAY_OF_MONTH', [10], null, null, null, 3] },
      { name: '베어링 갈기', type: 'MAINTENANCE', on: ['p0'], start: '2026-10-05', product: true },
      { name: '시운전', type: 'MAINTENANCE', on: ['p0'], start: '2026-02-01', done: '2026-02-02' },
      { name: '형식의 일', type: 'INSPECTION', on: ['T'], start: '2027-06-01' },
      { name: '일하는 날 세기', type: 'MAINTENANCE', on: ['p2'], start: '2026-01-01', every: ['BY_WEEKDAY_COUNT', null, [1]] },
      { name: '벽 쌓기', type: 'CONSTRUCTION', on: ['p0'], start: '2027-01-01' },
    ],
    deeds: [{ number: 'A-7', name: '급수 설비', items: ['p1', 'p2'], owner: '시설과', keeper: '이', since: '2025-07-15', costs: [1200, null, 1500, 800] }],
  };
  let site: AssetSite;
  beforeAll(async () => {
    site = await siteOf(house);
  });
  const book = bookOf(null, null);
  const first = day(2026, 12, 1);
  const key = (name: string): string => site.marks[site.things.findIndex((t) => t.fact.name === name)]!.key;
  const seen = (list: readonly (readonly [Day, string, readonly string[]])[], base: VisitLog['base'] = 'plan'): VisitLog => list.reduce((log, [d, work, names]) => noted(log, { day: d, work, who: '김', memo: '이상 없음', keys: names.map(key) }, {}), { ...emptyLog(), base });
  const said = (l: readonly Due[], what: Due['what']): string[] => l.filter((d) => d.what === what).map((d) => `${d.job?.name ?? ''} ${texts(d.days)} ${d.items.map((a) => a.thing.fact.name).join()}`.trim());
  const board = (found: AssetsFound, what: 'all' | 'calendar' = 'calendar'): AssetBoard => new AssetBoard(found, { name: 'mm', toMetre: 1e-3 }, { what });

  it('적은 뒤에는 거기서 남은 날을 세고, 첫날보다 앞에 남은 날은 밀린 것이다. 기록이 없는 기기는 밀렸다고 하지 않는다', () => {
    // 정한 날: 1월 31일과 7월 31일. p2는 자산의 편입한 날(7월 15일)에서
    const none = assetsOf(site, book, first);
    expect([said(none.dues, 'check'), said(none.late, 'check')]).toEqual([['2027-01-15 p2', '2027-01-31 p0,p1', '2027-07-15 p2', '2027-07-31 p0,p1'], []]);
    // p0은 6월에 미리 하지 않은 셈(56일 앞)이라 7월 31일이 밀렸고, p1은 7월 1일(30일 앞)에 미리 했다
    const log = seen([[day(2026, 6, 5), '', ['p0']], [day(2026, 7, 1), '', ['p1']]]);
    const plan = assetsOf(site, book, first, log);
    expect([said(plan.dues, 'check'), said(plan.late, 'check')]).toEqual([['2027-01-15 p2', '2027-01-31 p0,p1', '2027-07-15 p2', '2027-07-31 p0,p1'], ['2026-07-31 p0']]);
    const done = assetsOf(site, book, first, { ...log, base: 'done' });
    expect([said(done.dues, 'check'), said(done.late, 'check')]).toEqual([['2026-12-05 p0', '2027-01-01 p1', '2027-01-15 p2', '2027-06-05 p0', '2027-07-01 p1', '2027-07-15 p2'], []]);
    // 설치하기 앞의 기록은 갈기 전의 것이다
    const old = assetsOf(site, book, first, seen([[day(2025, 12, 30), '', ['p0']]]));
    expect([said(old.late, 'check'), old.log.stale, old.log.blind]).toEqual([[], 1, 2]);
  });
  it('파일의 일은 위 일의 종류와 기기를 물려받고 저마다의 날로 든다. 마친 일과 공사의 일은 없고, 읽지 못한 되풀이는 그렇다고 말한다', () => {
    const found = assetsOf(site, book, first);
    expect(site.jobs.map((j) => [j.name, j.type, j.of.map((i) => site.things[i]!.fact.name).join(), j.odd ?? false])).toEqual([['필터 갈기', 'MAINTENANCE', 'p0,p1', false], ['베어링 갈기', 'MAINTENANCE', 'p0', false], ['시운전', 'MAINTENANCE', 'p0', false], ['형식의 일', 'INSPECTION', 'p0,p1,p2', false], ['일하는 날 세기', 'MAINTENANCE', 'p2', true]]);
    expect([said(found.dues, 'job'), said(found.late, 'job')]).toEqual([['필터 갈기 2026-12-10 p0,p1', '필터 갈기 2027-03-10 p0,p1', '형식의 일 2027-06-01 p0,p1,p2', '필터 갈기 2027-06-10 p0,p1', '필터 갈기 2027-09-10 p0,p1'], ['베어링 갈기 2026-10-05 p0']]);
    // 그 일을 했다고 적으면 그 일만 빠진다. 정기 점검의 기록은 일을 끝내지 않는다
    const [filter, bearing] = ['필터 갈기', '베어링 갈기'].map((n) => site.jobs.find((j) => j.name === n)!.guid) as [string, string];
    const next = assetsOf(site, book, first, seen([[day(2026, 11, 20), bearing, ['p0']], [day(2026, 6, 10), filter, ['p1']], [day(2026, 11, 25), '', ['p0']]]));
    expect([said(next.late, 'job'), said(next.dues, 'job').slice(0, 2)]).toEqual([['필터 갈기 2026-09-10 p1'], ['필터 갈기 2026-12-10 p0,p1', '필터 갈기 2027-03-10 p0,p1']]);
    const rows = board(next, 'all').tables();
    expect(rows.find((t) => t.mark === '파일에 적힌 유지 보수의 일')!.rows.map((r) => r.slice(0, 5))).toEqual([['정비 · 필터 갈기', '3개월 · 날: 10', '2026-03-10', '', '2026-09-10'], ['베어링 갈기', '한 번', '2026-10-05', '', ''], ['시운전', '한 번', '2026-02-01', '2026-02-02', ''], ['형식의 일', '한 번', '2027-06-01', '', '2027-06-01'], ['일하는 날 세기', '읽지 못한 되풀이', '2026-01-01', '', '']]);
    expect(rows.find((t) => t.mark === '파일에 적힌 자산')!.rows).toEqual([['A-7 급수 설비', '2025-07-15', '시설과', '', '이', '₩1,200', '', '₩1,500', '₩800', '2']]);
    expect(board(next).tables()[0]).toMatchObject({ mark: '밀린 점검', rows: [['정비 · 필터 갈기', '2026-09-10', '1', '1층', '101 기계실', '펌프', '1', 'T-1']] });
    expect(board(next).tables().at(-1)!.rows.map((r) => r.slice(0, 3))).toEqual([['2026-11-25', '정기 점검', '김'], ['2026-11-20', '베어링 갈기', '김'], ['2026-06-10', '정비 · 필터 갈기', '김']]);
    expect(board(next).notes().some((t) => t === '날이나 되풀이를 읽지 못해 달력에 넣지 못한 일이 1개 있습니다.')).toBe(true);
    // CSV: 기기 셋, 밀린 것, 달력, 기록 셋, 자산
    const csv = board(next, 'all').csv();
    expect([csv.every((r) => r.length === csv[0]!.length), csv.filter((r) => r[0] === '밀린 점검').length, csv.filter((r) => r[0] === '점검한 기록').map((r) => r[csv[0]!.indexOf('비고')]), csv.at(-1)!.slice(-5)]).toEqual([true, 1, ['이상 없음', '이상 없음', '이상 없음'], [1200, null, 1500, 800, '소유: 시설과 · 책임: 이 · 화폐: KRW']]);
  });
  it('요소의 GlobalId를 모두 바꿔 다시 내보낸 파일에서도 형식과 번호와 층과 방으로 기록을 잇는다', async () => {
    const things = site.things.map((_, i) => site.marks[i]!);
    const log = noted(emptyLog(), { day: day(2026, 7, 31), work: '', who: '', memo: '', keys: things.map((m) => m.key) }, Object.fromEntries(things.map((m) => [m.key, m.look])));
    const next = await siteOf({ ...house, jobs: [], items: house.items.slice(0, 2), deeds: [{ number: 'A-7', name: '급수 설비', items: ['p1'], since: '2025-07-15', costs: [1200] }] }, { fresh: 500 });
    const found = assetsOf(next, book, first, log);
    expect([found.log.guessed, found.log.lost, said(found.dues, 'check').slice(0, 1), next.deeds.map((d) => [d.number, d.money, d.costs[0], d.of.length])]).toEqual([2, 1, ['2027-01-31 p0,p1'], [['A-7', 'KRW', 1200, 1]]]);
  });
});
