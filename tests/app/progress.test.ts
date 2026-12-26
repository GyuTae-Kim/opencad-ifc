/**
 * 진도와 기성(110차 — progbook.ts · progjobs.ts · progsheet.ts · progwork.ts · progdlg.ts): 표(mm)에서 지은 작은 집을 진짜 모델 워커로 읽어, 지난번까지 · 이번 · 누계의 양과 금액이 손으로 낸 답과 같은지. 무작위 집과의 견줌은 README에 적었다. 창과 막대는 thermdesk.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Price } from '../../src/app/bill';
import { bookSheets } from '../../src/app/boardbook';
import { COURSE_PEN } from '../../src/app/coursesheet';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { dayOf, dayText, type Day } from '../../src/app/plandays';
import { planNow } from '../../src/app/plandlg';
import type { PlanFound } from '../../src/app/planjobs';
import { planDxf } from '../../src/app/dxf';
import { areaOf } from '../../src/app/planarea';
import { toEnd } from '../../src/app/plancut';
import { emptyProgress, joined, mark, packProgress, type Progress, progressIn, Records, undone, unpackProgress } from '../../src/app/progbook';
import { actualsOf, progressMade } from '../../src/app/progdlg';
import { type ProgElement, type ProgFound, progressOf, progressSite, type ProgSite, sameSize, sumsOf } from '../../src/app/progjobs';
import { closingOf } from '../../src/app/progpaper';
import { ProgBoard, STATE_WORDS, strokesIn } from '../../src/app/progsheet';
import { ProgWork } from '../../src/app/progwork';
import { Visibility } from '../../src/app/visibility';
import type { TaskPlan } from '../../src/contracts';
import { opened, type Opened } from './modelcheck';
import { box, thermIfc, type ThermItem } from './thermhouse';

const no = (): boolean => false;
const day = (m: number, d: number): Day => dayOf(2026, m, d)!;
const stuff = (name: string): string => JSON.stringify(['stuff', name]);

describe('적은 것', () => {
  const put = (book: Progress, d: number, pct: number, work = '', keys = ['가'], clear = false): Progress => mark(book, { day: day(11, d), pct, work, keys, clear }, {});
  const at = (book: Progress, d: number, work = 'ㄱ', key = '가'): number => new Records(book.acts).done(key, work, day(11, d));
  it('그날까지의 누계는 적은 것 가운데 가장 큰 것이다: 거듭 적거나 「모두」를 적게 적어도 줄지 않고, 지난 날짜로 적은 것은 그날부터다', () => {
    let b = put(put(emptyProgress(), 10, 50), 20, 100, 'ㄱ');
    expect([at(b, 9), at(b, 10), at(b, 20), at(b, 20, 'ㄴ')]).toEqual([0, 50, 100, 50]);
    b = put(put(b, 25, 70), 5, 30);
    expect([at(b, 5), at(b, 10), at(b, 30), at(b, 30, 'ㄴ'), at(b, 30, 'ㄱ', '나')]).toEqual([30, 50, 100, 70, 0]);
    expect(new Records(b.acts).steps('가', 'ㄴ').map((s) => [dayText(s.day), s.pct])).toEqual([['2026-11-05', 30], ['2026-11-10', 50], ['2026-11-25', 70]]);
  });
  it('지우면 그 앞에 적은 것이 없던 것이 되고, 공종 하나만 지우면 나머지는 남는다. 되돌리면 지우기 전이다', () => {
    const b = put(put(emptyProgress(), 10, 100), 1, 0, 'ㄱ', ['가'], true);
    expect([at(b, 30), at(b, 30, 'ㄴ'), at(undone(b), 30), at(put(b, 12, 40, 'ㄱ'), 30)]).toEqual([0, 100, 100, 40]);
    expect([new Records(b.acts).keys, new Records(put(b, 1, 0, '', ['가'], true).acts).keys]).toEqual([['가'], []]);
  });
  it('두 기기의 것을 합쳐도 한 번이고, 한쪽에서 되돌린 것은 되살아나지 않는다. 꼴이 아닌 것은 빼고 센다', () => {
    const one = put(emptyProgress(), 10, 50);
    const [mine, theirs] = [undone(put(one, 11, 100)), put(one, 12, 80, '', ['나'])];
    const wrong = joined(put(one, 11, 100), theirs);
    expect([joined(mine, theirs).acts, joined(mine, theirs).book.acts.length, wrong.book.acts.length, joined(wrong.book, theirs).acts]).toEqual([1, 2, 3, 0]);
    // 되돌린 것(gone)을 아는 쪽과 합치면 그것이 든 쪽에서도 사라진다
    const both = put(one, 11, 100);
    expect(joined(both, { ...one, gone: [both.acts[1]!.id] }).book.acts).toEqual(one.acts);
    const back = unpackProgress(packProgress('p', mine))!;
    expect([back.project, back.book, back.bad, unpackProgress('{"format":"x"}'), unpackProgress('[')]).toEqual(['p', mine, 0, null, null]);
    expect(progressIn({ acts: [{ ...one.acts[0]!, pct: 101 }, { ...one.acts[0]!, day: 1e9 }, null, one.acts[0]], faces: { 가: ['1'] } })).toEqual({ book: { ...one, faces: {} }, bad: 3 });
  });
});

/** 1층: 콘크리트 벽 2.4 m³, 벽돌(6 m²)과 미장의 벽. 2층: 콘크리트 기둥 0.48 m³ */
const W = (name: string, y: number, w: number, layers: ThermItem['layers']): ThermItem => ({ cls: 'WALL', storey: 0, name, type: name, ring: box(0, y, w, layers!.reduce((s, l) => s + l[1], 0)), h: 3000, layers: layers! });
const HOUSE: ThermItem[] = [W('벽1', 0, 4000, [['콘크리트', 200]]), W('벽2', 3000, 2000, [['벽돌', 100], ['미장', 20]]), { cls: 'COLUMN', storey: 1, name: '기둥', type: '기둥', ring: box(1000, 1000, 400, 400), h: 3000, material: '콘크리트' }];
const PRICES = new Map<string, Price>([[stuff('콘크리트'), { by: 'volume', price: 100_000, waste: 5, trade: '골조' }], [stuff('벽돌'), { by: 'area', price: 50_000, waste: 0 }]]);
const BOOK = { prices: PRICES, floors: false, cash: { sign: '₩', digits: 0 } };
const all: Opened[] = [];
afterAll(() => all.forEach((o) => o.c.dispose()));
interface Site { o: Opened; host: CutHost; site: ProgSite; by(name: string): ProgElement }
async function siteOf(items: ThermItem[], edit?: (o: Opened, ids: Map<string, number>) => Promise<void>): Promise<Site> {
  const o = await opened(thermIfc({ storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }], items }));
  all.push(o);
  const host: CutHost = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
  await edit?.(o, new Map(Array.from(o.tree.t.ids, (id) => [o.tree.label(o.tree.nodeOf(id)), id])));
  const site = (await progressSite(host, no, new Counted(host), BOOK))!;
  return { o, host, site, by: (name) => site.elements.find((e) => e.name === name)! };
}

describe('양과 금액(손셈)', () => {
  let own: Site;
  let book = emptyProgress();
  const say = (e: string, m: number, d: number, pct = 100, work = '', clear = false): void => void (book = mark(book, { day: day(m, d), pct, work, keys: [own.by(e).key], clear }, {}));
  const lines = (f: ProgFound): string[] => f.lines.filter((l) => l.main).map((l) => `${l.floor} ${(JSON.parse(l.key) as string[])[1]} ${l.total} ${l.prev} ${l.cum}${l.cost ? ` ${l.cost.prev} ${l.cost.cum}` : ''}`);
  beforeAll(async () => {
    own = await siteOf(HOUSE);
    // 벽1의 반(11월 10일)과, 벽2의 벽돌만(11월 20일)
    say('벽1', 11, 10, 50);
    say('벽2', 11, 20, 100, stuff('벽돌'));
  });
  it('회차마다 이번은 누계에서 지난번까지를 뺀 것이고, 마감한 뒤에 지난 날짜로 적거나 지운 것도 다음 회차에 한 번 든다', () => {
    const first = progressOf(own.site, book, { day: day(11, 30) }, null);
    // 1.2 × 1.05 × 100,000과 6 × 50,000. 미장은 단가가 없다
    expect(lines(first)).toEqual(['1층 미장 0.12 0 0', '1층 벽돌 6 0 6 0 300000', '1층 콘크리트 2.4 0 1.2 0 126000', '2층 콘크리트 0.48 0 0 0 0']);
    expect(sumsOf(first.lines)).toEqual({ total: 602_400, prev: 0, cum: 426_000, least: { total: true, prev: false, now: false, cum: false } });
    const kept = book;
    book = { ...book, closings: [{ id: 'c1', at: new Date(Date.parse(book.acts.at(-1)!.at) + 1).toISOString(), day: day(11, 30), name: '1회', ...closingOf(first, () => '이름') }] };
    say('벽1', 11, 25);
    say('기둥', 12, 10);
    say('벽2', 12, 5, 0, stuff('벽돌'), true);
    const next = progressOf(own.site, book, { day: day(12, 31), from: book.closings[0]! }, null);
    expect(lines(next)).toEqual(['1층 미장 0.12 0 0', '1층 벽돌 6 6 0 300000 0', '1층 콘크리트 2.4 1.2 2.4 126000 252000', '2층 콘크리트 0.48 0 0.48 0 50400']);
    expect([sumsOf(next.lines).prev, sumsOf(next.lines).cum]).toEqual([426_000, 302_400]);
    expect(['벽1', '벽2', '기둥'].map((n) => next.states.get(own.by(n)))).toEqual(['now', 'left', 'now']);
    // 날짜로만 나누면 11월 25일의 것은 이미 낸 것으로 보인다: 이번에는 들지 않는다
    expect(lines(progressOf(own.site, book, { day: day(12, 31), from: day(11, 30) }, null))[2]).toBe('1층 콘크리트 2.4 2.4 2.4 252000 252000');
    book = { ...kept, closings: book.closings };
  });
  it('모두 적으면 물량 내역서와 꼭 같고, 단가가 없는 것이 든 합에는 「≥」와 까닭이 있다. 표와 엑셀의 줄이 맞는다', () => {
    const whole = progressOf(own.site, mark(emptyProgress(), { day: day(11, 1), pct: 100, work: '', keys: own.site.elements.map((e) => e.key) }, {}), { day: day(11, 1) }, null);
    expect(whole.lines.map((l) => [l.cum, l.cost?.cum])).toEqual(whole.lines.map((l) => [l.total, l.cost?.total]));
    const board = new ProgBoard(progressOf(own.site, book, { day: day(11, 30) }, null), own.o.index.lengthUnit);
    const [amounts, people, stuffs] = board.tables();
    expect(amounts!.rows).toEqual([['골조', '₩302,400', '₩0', '₩126,000', '₩126,000', '₩176,400', '41.6 %'], ['공종 없음', '≥ ₩300,000', '₩0', '₩300,000', '₩300,000', '≥ ₩0', '-'], ['1층', '≥ ₩552,000', '₩0', '₩426,000', '₩426,000', '≥ ₩126,000', '-'], ['2층', '₩50,400', '₩0', '₩0', '₩0', '₩50,400', '0 %'], ['합계', '≥ ₩602,400', '₩0', '₩426,000', '₩426,000', '≥ ₩176,400', '-']]);
    expect(people!.rows).toEqual([['1층', '2', '0', '0', '2', '0'], ['2층', '1', '0', '0', '0', '1'], ['합계', '3', '0', '0', '2', '1']]);
    expect(stuffs!.rows.find((r) => r[0] === '벽돌')).toEqual(['벽돌', '1층', '공종 없음', 'm²', '6', '0', '6', '6', '0', '100 %', '₩50,000/m²', '₩300,000', '₩300,000', '']);
    expect(board.notes()).toContain('≥ 금액을 넣지 못한 재료: 미장');
    const books = bookSheets(board.csv(), '기성 내역서');
    expect([books.map((b) => b.name), board.csv().every((r, _, l) => r.length === l[0]!.length)]).toEqual([['층과 재료마다', '부재마다', '날마다의 누계'], true]);
    const [page] = toEnd(board.lay({ ...COURSE_PEN, size: 1 }, { w: 40, h: Infinity }))!;
    // 1층의 두 벽은 일부만 한 것(셋째는 그 뜻을 적은 네모)이고, 2층의 기둥은 아직이라 무늬가 없다
    expect(page!.fills!.map((f) => f.mat)).toEqual(['일부만 한 것', '일부만 한 것', '일부만 한 것']);
  });
  it('다시 내보낸 파일에서도 GlobalId로 이어지고, 양이 바뀐 부재와 사라진 부재를 말하며, 낸 금액은 그대로 두고 차이를 이번에 뺀다', async () => {
    const work = new ProgWork(own.site, null, '', {}, day(11, 30), () => '');
    work.book = book;
    work.mark([own.by('기둥'), own.by('벽1')], { day: day(11, 28), work: '', pct: 100 });
    work.close('1회');
    // 벽1을 3 m로 줄이고 기둥을 없앤 판(기둥이 맨 뒤라 나머지의 GlobalId는 그대로다)
    const next = await siteOf([W('벽1', 0, 3000, [['콘크리트', 200]]), HOUSE[1]!]);
    const found = progressOf(next.site, work.book, { day: day(12, 31), from: work.last! }, null);
    expect(lines(found)).toEqual(['1층 미장 0.12 0 0', '1층 벽돌 6 6 6 300000 300000', '1층 콘크리트 1.8 2.4 1.8 252000 189000', '2층 콘크리트 0 0.48 0 50400 0']);
    expect([found.changed.map((c) => c.e.name), found.missing.map((m) => m.face?.[1]), minusOf(found)]).toEqual([['벽1'], ['기둥'], 189_000 + 300_000 - 602_400]);
    const unit = next.o.index.lengthUnit;
    expect(new ProgBoard(found, unit).tables().slice(-2).map((t) => t.rows)).toEqual([[[next.by('벽1').mark, '1층', '벽1']], [[own.by('기둥').mark, '2층', '1']]]);
    expect(progressMade(Object.assign(work, { site: next.site }), unit).notes.filter((n) => /바뀐|없는 부재/.test(n))).toHaveLength(2);
  });
  const minusOf = (f: ProgFound): number => ((s) => s.cum - s.prev)(sumsOf(f.lines));
});

describe('마감한 회차를 다시 뽑기와 설비(111차)', () => {
  it('다시 내보내 넷째 자리의 반올림만 갈린 부재는 바뀐 것이 아니고, 그보다 다르거나 재료가 다르면 바뀐 것이다', () => {
    const size = (v: string, key = '["stuff","A:1;B"]'): string => `${key}:${v},2.4,,;["stuff","C"]:,,3,1`;
    expect([['0.3311', '0.3312'], ['0.9999', '1'], ['0.3311', '0.3313'], ['0.3311', ''], ['12.5', '12.5']].map(([a, b]) => sameSize(size(a!), size(b!)))).toEqual([true, true, false, false, true]);
    expect(sameSize(size('1'), size('1', '["stuff","D"]'))).toBe(false);
  });
  const PIPES: ThermItem[] = [
    W('벽', 0, 3000, [['콘크리트', 200]]),
    { cls: 'DUCTSEGMENT', storey: 0, name: '덕트', ring: box(0, 1000, 300, 200), side: { ring: box(0, 2600, 300, 200), from: 1000, to: 5000 }, material: '강판' },
    { cls: 'COVERING', storey: 0, name: '보온', pt: 'INSULATION', of: '덕트', ring: box(0, 1000, 300, 200), side: { ring: box(-25, 2575, 350, 250), from: 1000, to: 5000 }, material: '유리솜' },
    ...[0, 1].map((i): ThermItem => ({ cls: 'AIRTERMINAL', storey: 1, name: `디퓨저${i}`, ring: box(5000, i * 1000, 400, 400), z: 2500, h: 100, type: 'D' })),
  ];
  it('덕트와 보온과 기구를 적으면 설비 물량표의 양과 단가로 든다. 보온은 물량 내역서의 재료로 또 세지 않는다', async () => {
    const own = await siteOf(PIPES);
    const key = (group: string): string => own.site.rows.find((r) => r.group === group)!.key;
    expect(own.site.rows.map((r) => `${r.group} ${r.lines.map((l) => `${l.measure} ${l.total}`).join(' ')}`)).toEqual(['stuff volume 1.8 area 9', 'duct length 4 area 4', 'cover length 4 area 4.8', 'device count 2']);
    expect([own.site.both, own.site.elements.map((e) => `${e.name} ${e.kind}`)]).toEqual([1, ['덕트 duct', '디퓨저0 device', '디퓨저1 device', '벽 wall', '보온 cover']]);
    // 보온에 물량 내역서의 단가만 있으면 그쪽에서 센다
    const site = (await progressSite(own.host, no, new Counted(own.host), { ...BOOK, prices: new Map<string, Price>([[key('duct'), { by: 'area', price: 20_000, waste: 10 }], [key('device'), { by: 'count', price: 50_000, waste: 0 }], [stuff('유리솜'), { by: 'volume', price: 100_000, waste: 0 }]]) }))!;
    expect(site.rows.map((r) => r.group)).toEqual(['stuff', 'stuff', 'duct', 'device']);
    const say = (book: Progress, name: string, pct: number): Progress => mark(book, { day: day(11, 5), pct, work: '', keys: [site.elements.find((e) => e.name === name)!.key] }, {});
    const found = progressOf(site, say(say(emptyProgress(), '덕트', 50), '디퓨저0', 100), { day: day(11, 30) }, null);
    // 덕트의 겉넓이 4 m²의 반에 할증 10 %와 20,000원, 디퓨저 둘 가운데 하나
    expect(found.lines.filter((l) => l.main && l.cum).map((l) => [l.floor, l.measure, l.total, l.cum, l.cost?.cum])).toEqual([['1층', 'area', 4, 2, 44_000], ['2층', 'count', 2, 1, 50_000]]);
    expect(new ProgBoard(found, own.o.index.lengthUnit).notes().filter((t) => /설비/.test(t))).toHaveLength(3);
  });
  it('마감한 뒤에 표시와 모형과 단가와 화폐를 바꿔도, 파일로 주고받아도 그 회차의 표가 꼭 같다. 누계만 떠 둔 옛 마감은 전체를 0으로 적지 않는다', async () => {
    const own = await siteOf(HOUSE);
    const unit = own.o.index.lengthUnit;
    const work = new ProgWork(own.site, null, '', {}, day(11, 30), (l) => new ProgBoard(work.found, unit).nameOf(l));
    work.mark([own.by('벽1')], { day: day(11, 10), work: '', pct: 50 });
    work.close('1회');
    work.when.day = day(12, 31);
    work.mark([own.by('벽1'), own.by('벽2')], { day: day(12, 20), work: '', pct: 100 });
    const live = progressMade(work, unit);
    const [tables, csv] = [live.board.tables(), live.board.csv().filter((r) => r[0] !== '부재마다')];
    work.close('2회');
    const id = work.last!.id;
    // 그 뒤: 지난 날짜로 지우고, 첫 회차의 마감을 지우고, 벽이 줄고 기둥이 없는 판에서 두 배의 단가와 다른 화폐로 연다
    work.mark([own.by('벽1')], { day: day(11, 1), work: '', pct: 0, clear: true });
    work.reopen(work.book.closings[0]!.id);
    const next = await siteOf([W('벽1', 0, 1000, [['콘크리트', 200]])]);
    const later = (await progressSite(next.host, no, new Counted(next.host), { prices: new Map([...PRICES].map(([k, p]) => [k, { ...p, price: p.price! * 2 }])), floors: false, cash: { sign: '$', digits: 2 } }))!;
    const again = new ProgWork(later, null, '', { view: id }, day(12, 31), () => '');
    again.join(unpackProgress(packProgress('', work.book))!.book);
    const made = progressMade(again, unit);
    expect([made.board.tables(), made.board.csv()]).toEqual([tables, csv]);
    expect([made.fixed, made.tail, made.count, made.notes[0]]).toEqual([true, 'progress-2026-12-31', '2회(2026-12-31까지)의 기성 내역서를 마감할 때의 값 그대로 적습니다.', '이번 금액: ≥ ₩426,000']);
    // 표는 그려지고, 지금의 모형에서 온 평면은 없다
    const [page] = toEnd(made.board.lay({ ...COURSE_PEN, size: 1 }, { w: 40, h: Infinity }))!;
    expect([page!.fills ?? [], page!.signs!.some((s) => s.texts.some((t) => t.text.includes('2회를 마감할 때')))]).toEqual([[], true]);
    // 마감한 때는 UTC로 적혀 있어도 이 기기의 날로 적는다
    const early = new ProgBoard({ closing: { ...work.last!, at: new Date(2026, 11, 31, 0, 30).toISOString() }, site: later }, unit);
    expect(early.notes()[0]).toContain('2회를 마감할 때(2026-12-31)의');
    // 110차의 꼴: 줄에 전체와 지난번까지가 없다
    const old = progressIn({ closings: [{ ...work.last!, paper: undefined, lines: work.last!.lines.map(({ total: _, prev: __, cost: ___, why: ____, ...l }) => l) }] }).book.closings[0]!;
    const bare = new ProgBoard({ closing: old, site: later }, unit);
    expect([bare.tables().map((t) => [t.heads.length, t.rows.at(-1)!]), bare.csv()[1]!.slice(5, 9), bare.notes()[1]]).toEqual([[[2, ['합계', '≥ 552,000']], [7, ['콘크리트', '1층', '골조', 'm³', '2.4', '252,000', '']]], [null, null, null, 0.12], '이 회차는 마감할 때 누계만 떠 두어 전체와 지난번까지의 양은 적지 못했습니다.']);
  });
});

it('일정에 견줘 늦은 일과 표시가 없는 부재를 찾고, 파일의 일에 실제로 한 날과 마친 몫을 적으면 다시 읽힌다', async () => {
  const own = await siteOf(HOUSE, async (o, ids) => {
    const task = (key: string, name: string, a: Day, b: Day, items: string[]) => ({ key, name, start: a, end: b, job: 'build' as const, before: [], items: items.map((n) => ids.get(n)!) });
    await o.c.edit({ c: 'schedule', targets: [], name: '골조', made: day(11, 1), tasks: [task('a', '1층 벽', day(11, 2), day(11, 20), ['벽1', '벽2']), task('b', '2층 기둥', day(11, 23), day(11, 27), ['기둥'])] });
  });
  const plan = (await planNow(own.host, new Counted(own.host), no)) as PlanFound;
  let book = mark(emptyProgress(), { day: day(11, 12), pct: 100, work: '', keys: [own.by('벽1').key] }, {});
  const late = progressOf(own.site, book, { day: day(11, 30) }, plan);
  const row = (f: ProgFound): (string | number | undefined)[][] => f.tasks!.map((t) => [t.task.name.split(' > ').at(-1), t.count, t.done, t.none.length, t.pace, t.days, t.last && dayText(t.last)]);
  expect(row(late)).toEqual([['1층 벽', 2, 1, 1, 'late', 10, '2026-11-12'], ['2층 기둥', 1, 0, 1, 'late', 3, undefined]]);
  // 일정의 누계는 끝나는 날에, 금액의 몫으로: 벽 552,000과 기둥 50,400
  expect([late.curve.by, late.curve.plan.map((p) => [dayText(p.day), Number(p.v.toFixed(4))]), late.curve.real.map((p) => Number(p.v.toFixed(4)))]).toEqual(['cost', [['2026-11-20', 0.9163], ['2026-11-27', 1]], [0.4183]]);
  book = mark(book, { day: day(11, 24), pct: 100, work: '', keys: [own.by('벽2').key] }, {});
  book = mark(book, { day: day(11, 26), pct: 40, work: '', keys: [own.by('기둥').key] }, {});
  expect(row(progressOf(own.site, book, { day: day(11, 26) }, plan))).toEqual([['1층 벽', 2, 2, 0, 'over', 4, '2026-11-24'], ['2층 기둥', 1, 0, 0, 'doing', 0, undefined]]);
  const tasks = actualsOf({ site: own.site, plan, book, period: { day: day(11, 30) } });
  await own.o.c.edit({ c: 'schedule', targets: [], name: '', made: day(11, 30), tasks });
  const { tasks: said } = await own.o.c.query<TaskPlan>({ q: 'tasks' });
  expect(said.filter((t) => !t.whole).map((t) => [t.name, t.start, t.realStart, t.realEnd])).toEqual([['1층 벽', '2026-11-02T00:00:00', '2026-11-12T00:00:00', '2026-11-24T23:59:59'], ['2층 기둥', '2026-11-23T00:00:00', '2026-11-26T00:00:00', undefined]]);
});

it('층의 평면 밑에 나온 상태마다 네모와 뜻이 있고, 많이 한 것일수록 짙고 빗금이 달라 흑백에서도 갈린다. DXF에는 지난번까지 마친 것만 채운다(110차 검토)', async () => {
  const own = await siteOf([0, 1, 2, 3].map((i) => W(`벽${i}`, i * 1000, 3000, [['콘크리트', 200]])));
  const say = (book: Progress, i: number, d: number, pct: number): Progress => mark(book, { day: day(11, d), pct, work: '', keys: [own.by(`벽${i}`).key] }, {});
  const draw = (book: Progress) => toEnd(new ProgBoard(progressOf(own.site, book, { day: day(11, 30), from: day(11, 15) }, null), own.o.index.lengthUnit).lay({ ...COURSE_PEN, size: 1 }, { w: 40, h: Infinity }))![0]!;
  const page = draw(say(say(say(emptyProgress(), 0, 10, 100), 1, 20, 100), 2, 20, 50));
  // 이름의 차례(가나다)가 아니라 한 만큼의 차례다. 부재와 그 뜻의 네모가 같은 무늬다
  const looks = page.fills!.map(({ mat, look }) => ({ mat, tone: look!.tone, color: look!.color, lines: !!look!.strokes.length }));
  expect(looks.slice(0, 3)).toEqual([{ mat: '지난번까지 마친 것', tone: 0.42, color: 150, lines: false }, { mat: '이번에 마친 것', tone: 0.76, color: 112, lines: true }, { mat: '일부만 한 것', tone: 0.94, color: 40, lines: true }]);
  expect(looks.slice(3)).toEqual(looks.slice(0, 3));
  // 두 빗금은 기운 쪽이 다르다
  expect([1, 2].map((i) => page.fills![i]!.look!.strokes.every(([x0, y0, x1, y1]) => Math.abs((y1! - y0!) / (x1! - x0!) - (i === 1 ? 1 : -1)) < 1e-6))).toEqual([true, true]);
  // 뜻의 글은 상태의 차례로, 저마다 제 네모의 오른쪽에. 남은 부재의 네모는 비어 있다
  const words = page.signs!.flatMap((e) => e.texts).filter((t) => Object.values(STATE_WORDS).includes(t.text) && t.left).slice(-4);
  const chips = page.signs!.flatMap((e) => e.lines).filter((l) => l.closed && l.points.length === 8);
  expect(words.map((t) => t.text)).toEqual(['지난번까지 마친 것', '이번에 마친 것', '일부만 한 것', '남은 부재']);
  const boxes = words.map((t) => chips.find(({ points: [x0, y0, x1, , , y2] }) => y0! < t.y && y2! > t.y && x1! < t.x - t.width! / 2 && x1! - x0! < 3 * t.height && t.x - t.width! / 2 - x1! < t.height)!);
  expect([boxes.every(Boolean), boxes.map((b) => page.fills!.find((f) => f.regions[0]![0]!.join() === b.points.join())?.mat)]).toEqual([true, ['지난번까지 마친 것', '이번에 마친 것', '일부만 한 것', undefined]]);
  // 나오지 않은 상태는 적지 않는다
  expect(draw(say(emptyProgress(), 1, 20, 100)).fills!.map((f) => f.mat)).toEqual(['이번에 마친 것', '이번에 마친 것']);
  const dxf = planDxf(page, own.o.index.lengthUnit.toMetre).split('\r\n');
  expect([dxf.filter((v, i) => v === 'HATCH' && dxf[i - 1]!.trim() === '0').length, page.fills!.filter((f) => !f.look!.strokes.length).length]).toEqual([2, 2]);
  // 벽 속의 창은 남은 부재다: 벽의 무늬가 창틀의 자리(1500 × 60)를 지나지 않는다
  const wide = await siteOf([{ ...W('창 난 벽', 0, 4000, [['콘크리트', 200]]), holes: [{ cls: 'WINDOW', ring: box(1000, 0, 1500, 200), z: 900, h: 1200 }] }]);
  const seen = [...wide.site.prints.values()][0]!.find((p) => p.e.kind === 'wall')!;
  expect(Math.round(Math.abs(areaOf(seen.segs)) * 1e4) / 1e4).toBe(0.71);
  // 구멍 난 도형의 빗금은 구멍을 비운다: 네모(0 ~ 10)의 가운데 구멍(4 ~ 6)을 지나는 y = x
  expect(strokesIn([[0, 0, 10, 0, 10, 10, 0, 10], [4, 4, 4, 6, 6, 6, 6, 4]], 1, 100)).toEqual([[0, 0, 4, 4], [6, 6, 10, 10]]);
});
