/** 현장 점검(103차 — inspectbook.ts · inspectjobs.ts · inspectwork.ts · inspectfile.ts · inspectsheet.ts): 표시와 되돌리기, 두 기기의 표시 합치기, 고친 판에서 이어지는 것, 점검표. 집은 표(mm)에서 짓고 형상은 진짜 모델 워커가 만든다. 무작위로 견준 것은 README에 있다 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Counted, type CutHost } from '../../src/app/cutjobs';
import { asksIn, isBare, logOf, Marks, merge, packForms, readForms, settle, stampNow, unpackForms, verdictOf, type Face, type Mark } from '../../src/app/inspectbook';
import { findIn } from '../../src/app/inspectbar';
import { inspectBound, inspectMade, issuesOf } from '../../src/app/inspectdlg';
import { jpegOf, packMarks, unpackMarks } from '../../src/app/inspectfile';
import { changesIn, faceOf, inspectSite, overdue, wholeMove, type InspectElement, type InspectSite } from '../../src/app/inspectjobs';
import { BriefShelf } from '../../src/app/inspectstore';
import { Inspection } from '../../src/app/inspectwork';
import { boardPdf } from '../../src/app/joinerydlg';
import { Type } from '../../src/app/pdftext';
import type { Plan } from '../../src/app/planbook';
import { dayOf } from '../../src/app/plandays';
import { linked } from '../../src/app/plandlg';
import { planSite } from '../../src/app/planjobs';
import { drive } from '../../src/app/sheetset';
import { Visibility } from '../../src/app/visibility';
import { billIfc, SAMPLE } from './billhouse';
import { file, G, type Part } from './house';
import { opened, type Opened } from './modelcheck';

const hostOf = (o: Opened): CutHost => ({ index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c });
const siteOf = async (o: Opened): Promise<InspectSite> => (await inspectSite(hostOf(o), () => false, new Counted(hostOf(o))))!;
const face: Face = { mark: 'C1', name: '', kind: 'column', floor: '1층' };
const how = (at: string) => ({ face, at });
/** 점 하나 없는 JPEG의 머리: 크기 80×60, 세 색 */
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 60, 0, 80, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
const shot = (): Blob => new Blob([jpeg], { type: 'image/jpeg' });

it('항목 하나가 고칠 것이면 부재도 고칠 것이고, 되돌리기는 사진까지 걸음마다 되살리며 비운 표시를 남긴다', () => {
  const m = new Marks();
  m.write('a', { verdict: 'ok' }, how('2026-03-02T10:00'));
  expect(m.write('a', { verdict: 'ok' }, how('2026-03-02T10:01'))).toBe(null);
  m.write('a', { answers: [{ ask: '피복', verdict: 'fix', got: '18 mm' }, { ask: '빈 것' }], photos: ['p1'] }, how('2026-03-02T10:02'));
  m.write('a', { photos: [], memo: '  ' }, how('2026-03-02T10:03'));
  const of = (): unknown[] => ((x) => [verdictOf(x), x.answers.length, x.photos, isBare(x)])(m.of.get('a')!);
  expect(of()).toEqual(['fix', 1, [], false]);
  expect([m.undo('x').length, of(), m.undo('x').length, of(), m.undo('x').length, of(), m.undo('x').length]).toEqual([1, ['fix', 1, ['p1'], false], 1, ['ok', 0, [], false], 1, [undefined, 0, [], true], 0]);
});

it('이어 쓴 표시는 묻지 않고, 따로 쓴 것만 묻는다. 두 번 합쳐도 늘지 않고, 비운 것이 되살아나지 않는다', () => {
  const [a, b] = [new Marks(), new Marks()];
  const list = (m: Marks): Mark[] => [...m.of.values()];
  for (const k of ['이음', '다름', '같음', '비움']) a.write(k, { verdict: 'ok' }, how('2026-03-02T10:00'));
  b.take(merge(b.of, list(a)).take);
  expect([b.of.size, merge(b.of, list(a)).take.length]).toEqual([4, 0]);
  b.write('이음', { verdict: 'fix' }, how('2026-03-01T09:00'));
  for (const [m, memo] of [[a, '균열'], [b, '수직']] as const) m.write('다름', { verdict: m === a ? 'ok' : 'fix', memo, photos: [memo] }, how('2026-03-03T09:00')), m.write('같음', { memo: '함께' }, how('2026-03-03T09:00'));
  b.write('비움', { verdict: undefined }, how('2026-03-03T09:00'));
  const got = merge(a.of, list(b));
  // 시계가 늦은 기기에서 이어 쓴 것도 이어 쓴 것이다
  expect([got.clashes.map((c) => c.key), got.take.map((m) => m.key).sort()]).toEqual([['다름'], ['같음', '비움', '이음']]);
  const both = settle(got.clashes[0]!, 'both');
  expect([both.verdict, both.memo, both.photos, settle(got.clashes[0]!, 'mine').verdict, settle(got.clashes[0]!, 'theirs').memo]).toEqual(['fix', '균열\n수직', ['균열', '수직'], 'ok', '수직']);
  a.take([...got.take, both]);
  expect(isBare(a.of.get('비움')!)).toBe(true);
  // 고른 것을 돌려주면 그 기기는 묻지 않는다
  expect(merge(b.of, list(a)).clashes).toEqual([]);
  expect([a.undo('x').length, a.of.get('이음')!.verdict, a.of.get('다름')!.memo]).toEqual([3, 'ok', '균열']);
});

it('결과가 바뀐 때를 남긴다(104차): 고칠 것이던 까닭도 함께. 되돌린 것과 같은 분 안에 고쳐 누른 것은 남기지 않고, 두 기기의 것은 때의 차례로 합친다', () => {
  const said = (m: Marks, key = 'a'): string[] => logOf(m.of.get(key)).map((t) => [t.at.slice(8), t.verdict ?? '-', t.by ?? '', t.note ?? ''].join(' ').trim());
  const at = (d: number, by?: string) => ({ ...how(`2026-03-0${d}T09:00`), ...(by ? { by } : {}) });
  const a = new Marks();
  a.write('a', { verdict: 'fix' }, at(2, '가'));
  a.write('a', { memo: '균열\n0.2 mm' }, at(3, '가'));
  a.write('a', { answers: [{ ask: '피복', verdict: 'fix', got: '18 mm' }] }, at(3, '가'));
  expect(said(a)).toEqual(['02T09:00 fix 가 피복 18 mm · 균열 / 0.2 mm']);
  const b = new Marks([...a.of.values()]);
  a.write('a', { verdict: 'ok', answers: [] }, at(4, '가'));
  a.write('a', { verdict: 'fix' }, at(5, '가'));
  a.write('a', { verdict: 'ok' }, at(5, '가'));
  expect(said(a).slice(1)).toEqual(['04T09:00 ok 가']);
  a.write('a', { verdict: 'fix' }, at(6, '가'));
  a.undo('2026-03-06T10:00');
  expect(said(a).length).toBe(2);
  a.confirm('a', at(7, '가'));
  expect(said(a).slice(1)).toEqual(['04T09:00 ok 가', '07T09:00 ok 가']);
  // 다른 기기에서는 5일에 지웠다가 6일에 다시 고칠 것이라고 했다
  b.write('a', { verdict: undefined, answers: [] }, at(5, '나'));
  b.write('a', { verdict: 'fix' }, at(6, '나'));
  const clash = merge(a.of, [...b.of.values()]).clashes[0]!;
  const both = settle(clash, 'mine', '2026-03-08T09:00');
  const joined = new Marks([both]);
  expect(said(joined).map((x) => x.slice(0, 14).trim())).toEqual(['02T09:00 fix 가', '04T09:00 ok 가', '05T09:00 - 나', '06T09:00 fix 나', '07T09:00 ok 가'].map((x) => x.slice(0, 14).trim()));
  // 받은 것을 고르면 그때를 더한다. 이력이 없던 103차의 표시는 하나로 본다
  expect([logOf(settle(clash, 'theirs', '2026-03-08T09:00')).at(-1), logOf({ ...both, log: undefined } as unknown as Mark).length]).toEqual([expect.objectContaining({ at: '2026-03-08T09:00', verdict: 'fix' }), 1]);
});

it('구획(104차): 이름이 같으면 두 기기에서 같은 구획이고, 이름을 고쳐도 이어지며, 뺀 것은 되돌리면 되살아난다', () => {
  const [a, b] = [new Marks(), new Marks()];
  const add = (m: Marks, name: string): string => ((key) => (m.write(key, { part: { on: 'a', name } }, how('2026-03-02T10:00')), key))(m.partKey('a', name)!);
  const names = (m: Marks): string[] => m.parts('a').map((p) => p.part!.name);
  for (const n of ['10구획', '2구획']) add(a, n);
  const key = add(b, ' 2구획 ');
  b.write(key, { verdict: 'ok' }, how('2026-03-02T11:00'));
  const got = merge(a.of, [...b.of.values()]);
  expect([names(a), a.partKey('a', '２구획'), got.clashes.length, got.take.map((m) => [m.key === key, m.verdict])]).toEqual([['2구획', '10구획'], null, 0, [[true, 'ok']]]);
  // 빈 구획도 받으면 생긴다
  const c = new Marks();
  c.take(merge(c.of, [...a.of.values()]).take);
  expect(names(c)).toEqual(['2구획', '10구획']);
  a.write(key, { part: { on: 'a', name: '동쪽' } }, how('2026-03-02T12:00'));
  expect([names(a), a.partKey('a', '2구획') === key]).toEqual([['10구획', '동쪽'], false]);
  a.write(key, { part: undefined, photos: [] }, how('2026-03-02T13:00'));
  expect([names(a), isBare(a.of.get(key)!)]).toEqual([['10구획'], true]);
  a.undo('x');
  expect(names(a)).toEqual(['10구획', '동쪽']);
});

it('바뀐 것은 크기 · 자리 · 구멍 · 재료를 가려 말하고, 모형 전체를 옮긴 것은 바뀐 것이 아니다', () => {
  const was = { box: [0, 0, 0, 1, 0.2, 3], area: 7.6, volume: 0.6, type: 'W', stuff: 'C24' };
  const by = (x: number) => ({ ...was, box: was.box.map((v, k) => (k % 3 ? v : v + x)) });
  const what = (now: typeof was, whole?: [number, number, number]): unknown[] => changesIn(was, now, whole).map((c) => (c.what === 'moved' ? `옮김 ${c.by.toFixed(3)}` : c.what));
  expect([what(by(0.004)), what(by(0.02)), what(by(0.02), [0.02, 0, 0]), what({ ...was, box: [0, 0, 0, 1.01, 0.2, 3] }), what({ ...was, volume: 0.59, area: 7.7 }), what({ ...was, stuff: 'C30' }), what({ ...was, stuff: '' })]).toEqual([[], ['옮김 0.020'], [], ['size'], ['shape'], ['stuff'], []]);
  expect([wholeMove([[was, by(5)], [was, by(5)]]), wholeMove([[was, by(5)], [was, by(5)], [was, by(5)], [was, was]])?.[0], wholeMove([[was, by(5)], [was, by(5)], [was, by(5)], [was, was], [was, was], [was, was]])]).toEqual([null, 5, null]);
});

it('사진은 JPEG의 머리로 가리고, 점검의 틀은 파일로 오간다. 저녁에 적어도 그날이다', () => {
  expect([jpegOf(jpeg), jpegOf(Uint8Array.from([0x89, 0x50])), jpegOf(jpeg.map((v, i) => (i === 11 ? 4 : v)))]).toEqual([{ jpeg, w: 80, h: 60, tones: 3 }, null, null]);
  expect([asksIn(' 철근  간격\n\n피복\r\n피복'), unpackForms(packForms([{ name: '골조', asks: { wall: ['피복'] } }])), unpackForms('{}'), readForms()]).toEqual([['철근 간격', '피복'], [{ name: '골조', asks: { wall: ['피복'] } }], null, { list: [] }]);
  expect(stampNow(new Date(2026, 2, 2, 23, 5))).toBe('2026-03-02T23:05');
});

const WALLS: Part[] = [
  { g: 10, name: 'W', at: [0, 0, 0], size: [2000, 200, 3000], material: 'C24' },
  { g: 11, name: 'W', at: [3000, 0, 0], size: [2000, 200, 3000], material: 'C24' },
  { g: 12, name: 'W 끝', at: [6000, 0, 0], size: [2000, 200, 3000], material: 'C24', storey: 2 },
  { g: 13, cls: 'IFCCOLUMN', at: [9000, 0, 0], size: [400, 400, 3000], material: 'C24' },
];
const shelf = new BriefShelf();
let one: Opened;
let own: Inspection;
const at = (k: Inspection, g: number): InspectElement => k.site.byKey.get(G(g))!;
afterAll(() => void vi.useRealTimers());
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  one = await opened(file(WALLS));
  own = await Inspection.open(one, await siteOf(one), G(900), '집.ifc', shelf);
  for (const g of [10, 11, 12]) await own.say(at(own, g), { verdict: 'ok' });
  await own.say(at(own, 13), { verdict: 'fix', memo: '수직 확인' }, undefined);
  await own.say(at(own, 13), { photos: ['p1'] }, new Map([['p1', shot()]]));
});

it('도면의 번호로 부재를 세고, 계단과 부품은 하나로, 같은 자리에 두 번 적은 것도 하나로 센다', async () => {
  const o = await opened(billIfc(SAMPLE));
  const site = await siteOf(o);
  const kinds = new Map<string, number>();
  for (const e of site.elements) kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
  // 표: 판 2 · 기둥 5(두 번 적은 것 1) · 보 2 · 벽 3 · 마루 1 · 기초 4(형상 없는 것은 빼고) · 난간 1 · 계단 1 · 창과 문
  expect(Object.fromEntries(kinds)).toEqual({ stair: 1, wall: 3, skin: 1, slab: 2, column: 4, beam: 2, opening: 2, footing: 4, other: 1 });
  expect([findIn(site.elements, 'c1').length, findIn(site.elements, 'C').every((e) => e.name.toLowerCase().includes('c')), findIn(site.elements, ' ')]).toEqual([4, true, []]);
  o.c.dispose();
});

it('고친 판을 열면 번호가 바뀌어도 표시가 이어지고, 합격한 뒤에 옮기거나 구멍을 낸 벽만 다시 보라고 한다. 없앤 부재의 표시와 사진은 표에 남는다', async () => {
  const [a, b, c] = WALLS as [Part, Part, Part, Part];
  const o = await opened(file([{ ...c, storey: 2 }, { ...b, cuts: [{ g: 300, at: [500, -10, 900], size: [600, 220, 900] }] }, { ...a, at: [30, 0, 0] }], { from: 700, by: 3, unit: 'm' }));
  const next = await Inspection.open(o, await siteOf(o), G(900), '집.ifc', shelf);
  expect([10, 11, 12].map((g) => ((s) => [s.state, ...s.changes.map((x) => x.what)])(next.stand.of(at(next, g))))).toEqual([['again', 'moved'], ['again', 'shape'], ['ok']]);
  const { board, notes, count } = inspectMade(next, { show: 'said' });
  expect([count, notes]).toEqual(['부재 3개를 적습니다. 남은 것은 2개입니다.', ['합격이라고 적은 뒤에 바뀐 부재가 2개 있습니다.', '적은 표시 가운데 1개는 이 판에 없는 부재의 것입니다.', '이 브라우저는 표시를 저장하지 못합니다. 문서를 닫기 전에 표시를 파일로 저장하세요.']]);
  expect(board.csv().slice(1).map((l) => [l[0], l[5], l[6], l[8], l[9], l.at(-1)])).toEqual([['1층', '다시 볼 것', '모양이 바뀜', '', 0, G(11)], ['1층', '다시 볼 것', '옮겨짐 0.03 METRE', '', 0, G(10)], ['2층', '합격', '', '', 0, G(12)], ['1층', '이 판에 없음 (고칠 것)', '', '수직 확인', 1, G(13)]].map((l) => (l[2] === '옮겨짐 0.03 METRE' ? [...l.slice(0, 2), `옮겨짐 0.03 ${o.index.lengthUnit.name}`, ...l.slice(3)] : l)));
  // 다시 보고 합격이라고 하면 지금의 꼴로 새로 적는다
  await next.confirm(at(next, 10));
  expect([next.stand.of(at(next, 10)).state, next.stand.count()]).toEqual(['ok', { none: 0, again: 1, fix: 0, ok: 2 }]);
  const made = inspectMade(next, { show: 'said' });
  const placed = (await drive(made.place(new Type(null), { paper: 'A4', way: '', scale: 0 }), () => false))!;
  const pdf = new TextDecoder('latin1').decode(await (await drive(boardPdf(placed, new Type(null), { name: '집.ifc', unit: o.index.lengthUnit }, '2026-03-02', '현장 점검표', true), () => false))!.arrayBuffer());
  expect([/\/XObject << \/P1 \d+ 0 R >>/.test(pdf), pdf.includes('/Width 80 /Height 60 /ColorSpace /DeviceRGB'), pdf.includes('/P1 Do')]).toEqual([true, true, true]);
  o.c.dispose();
});

it('나눈 부재는 구획이 모두 합격이어야 합격이고, 표에는 구획마다 한 줄과 결과가 바뀐 이력이 있다. 도면 묶음에는 적은 것이 있을 때만 들어간다', async () => {
  const host = { ...hostOf(one), tree: Object.create(one.tree) as Opened['tree'] };
  expect(await inspectBound(host, new Counted(host), '집.ifc', () => false)).toEqual({ why: '적은 점검이 없어 현장 점검표를 넣지 못했습니다. 「현장 점검」에서 먼저 적으세요.' });
  const k = await Inspection.open(host, own.site, G(900), '집.ifc');
  const e = at(k, 10);
  const states = (): unknown[] => ((s) => [s.state, s.own.state, s.pieces.map((p) => p.state)])(k.stand.of(e));
  await k.say(e, { verdict: 'fix', memo: '이음' });
  const [p, q] = [k.split(e, '1구획')!, k.split(e, '2구획')!];
  await k.say(e, { verdict: 'ok' }, undefined, p);
  await k.say(e, { verdict: 'ok' }, undefined, q);
  // 온 부재에 고칠 것이라고 적은 것은 구획이 모두 합격이어도 남는다
  expect([states(), k.split(e, '1구획')]).toEqual([['fix', 'fix', ['ok', 'ok']], null]);
  vi.setSystemTime(new Date(Date.now() + 86_400_000));
  await k.say(e, { verdict: 'ok' });
  expect(states()).toEqual(['ok', 'ok', ['ok', 'ok']]);
  await k.say(e, { verdict: 'fix' }, undefined, q);
  expect([states(), k.stand.count(), (await issuesOf(k)).map((x) => x.title)]).toEqual([['fix', 'ok', ['ok', 'fix']], { none: 3, again: 0, fix: 1, ok: 0 }, ['WT1 W · 2구획 · 1층']]);
  const made = await inspectBound(host, new Counted(host), '집.ifc', () => false);
  if ('why' in made) throw new Error(made.why);
  const [head, ...rows] = made.board.csv();
  expect([made.count, head!.slice(3, 7), rows.map((r) => [r[4], r[6], r.at(-1)]), rows.map((r) => String(r.at(-2)).replace(/\d{4}-\d\d-\d\d \d\d:\d\d/g, '때'))]).toEqual(['부재 1개를 적습니다. 남은 것은 3개입니다.', ['이름', '구획', '자리', '결과'], [['', '합격', G(10)], ['1구획', '합격', G(10)], ['2구획', '고칠 것', G(10)]], ['때 고칠 것 (이음) → 때 합격', '', '때 합격 → 때 고칠 것']]);
  const placed = (await drive(made.place(new Type(null), { paper: 'A3', way: '', scale: 0 }), () => false))!;
  const texts = placed.pages.flatMap((x) => x.signs!.flatMap((s) => s.texts.map((t) => t.text)));
  expect(texts).toEqual(expect.arrayContaining(['결과가 바뀐 이력', '이음', 'WT1 W · 2구획']));
  await k.say(e, { verdict: undefined, answers: [] }, undefined, q);
  expect(states()).toEqual(['none', 'ok', ['ok', 'none']]);
});

it('표시와 사진이 파일 하나로 오가고, 저장하지 못한 것은 다음에 적을 때 함께 저장한다. 고칠 것은 이슈가 된다', async () => {
  const { blob, lost } = await packMarks(own.project, own.name, [...own.marks.of.values()], (p) => own.photo(p));
  const got = (await unpackMarks(new Uint8Array(await blob.arrayBuffer())))!;
  expect([lost, got.project, got.marks.length, [...got.photos.keys()], got.bad, await unpackMarks(jpeg)]).toEqual([0, G(900), 4, ['p1'], 0, null]);
  let full = true;
  class Tight extends BriefShelf {
    override put(...a: Parameters<BriefShelf['put']>): Promise<Mark[]> {
      return full ? Promise.reject(new DOMException('full', 'QuotaExceededError')) : super.put(...a);
    }
  }
  const tight = new Tight();
  const b = await Inspection.open({ tree: Object.create(one.tree) as Opened['tree'], index: one.index }, own.site, G(900), '집.ifc', tight);
  expect([await b.join(b.compare(got.marks).take, got.photos), b.unsaved, (await tight.load()).length]).toEqual([false, 4, 0]);
  full = false;
  expect([await b.say(at(b, 10), { memo: '확인' }), b.unsaved, (await tight.load()).length, !!(await tight.photo('p1'))]).toEqual([true, 0, 4, true]);
  const issues = await issuesOf(b, (x) => Promise.resolve(x));
  expect(issues.map((x) => [x.title, x.description.split('\n')[0], x.guid, x.box, x.image?.length])).toEqual([['C1 · 1층', '수직 확인', G(13), [9, 0, 0, 9.4, 0.4, 3], jpeg.length]]);
  expect(faceOf(at(b, 13))).toEqual({ mark: 'C1', name: '', kind: 'column', floor: '1층' });
});

it('세우는 일이 모두 끝나는 날까지 보지 않은 부재만 찾는다: 뒤의 일이 남았거나 이미 본 것은 아니다', async () => {
  const host = hostOf(one);
  const day = (d: number): number => dayOf(2026, 3, d)!;
  const task = (id: string, end: number, picks: number[]): Plan['tasks'][number] => ({ id, name: id, start: day(1), end: day(end), job: 'build', before: [], rules: [], picks: picks.map(G) });
  const plan = await linked(host, { site: (await planSite(host, () => false, new Counted(host)))!, plan: { from: 'own', tasks: [task('철근', 5, [10, 11, 12]), task('타설', 9, [11, 12])] } });
  const fresh = await Inspection.open({ tree: Object.create(one.tree) as Opened['tree'], index: one.index }, own.site, G(900), '집.ifc', new BriefShelf());
  await fresh.say(at(fresh, 12), { verdict: 'ok' });
  const late = (d: number): unknown[] => overdue(plan, fresh.stand, day(d)).map((x) => [x.e.key, x.end, x.tasks]);
  expect([late(4), late(5), late(9)]).toEqual([[], [[G(10), day(5), ['철근']]], [[G(10), day(5), ['철근']], [G(11), day(9), ['철근', '타설']]]]);
});
