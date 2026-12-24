// @vitest-environment jsdom
/**
 * 앞에 고른 짝을 간직했다가 다시 쓰기(64차 — mergememo.ts · mergepast.ts)와 파일로 다른 기기에 옮기기(69차). 창을 진짜 합치기 셈으로 몰고(mergebench.ts), 답은 파일을 지은 표에서 바로 적는다.
 * 견주는 자는 「고른 짝으로 저장한 파일 = 같은 파일들을 새로 열어 간직한 짝만으로 저장한 파일」의 바이트다
 */
import { afterEach, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { installLocalization } from '../../src/app/i18n';
import { readBytes } from '../../src/app/app';
import { bringPairs, type KeptLink, packPairs, pastFile, recall, stem, trace, unpackPairs } from '../../src/app/mergepast';
import type { MergeFace } from '../../src/contracts';
import { Bench, block, floor, guidFor, issue, type Laid } from './mergebench';

const KEY = 'opencad-ifc.merge-picks';
let undo: (() => void) | null = null;
afterEach(() => {
  undo?.();
  undo = null;
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  localStorage.clear();
});
type Row = [string, string | null, number];
const ARCH: Row[] = [['1', '1층', 0], ['2', '2층', 3000], ['3', '3층', 6000], ['4', '4층', 9000]];
const STEEL: Row[] = [['1', 'L1', 0], ['2', 'L2', 3150], ['3', 'L3', 6150], ['4', 'L4', 9150]];
const arch = (name = '건축.ifc', floors = ARCH, tag = 'arch'): Laid => ({ name, text: block(0, '본관', floors, { tag }) });
const steel = (name = '구조.ifc', floors: readonly Row[] = STEEL, tag = 'steel'): Laid => ({ name, text: block(1, 'A동', floors, { tag }) });
/** 구조의 층마다 건축의 같은 차례 층과 짝지어 둔다 */
async function seed(rows: readonly Row[] = STEEL, files: Laid[] = [arch(), steel()]): Promise<string> {
  const b = await (await Bench.of(files[0]!, ...files.slice(1))).open();
  await b.turn(0);
  for (const [k, name] of rows) await b.choose(1, name!, `${k}층`);
  const text = await b.save();
  b.close();
  return text;
}
const kept = (): KeptLink[] => JSON.parse(localStorage.getItem(KEY) ?? '[]') as KeptLink[];
const again = (n: number): string => `앞에 고른 짝 ${n}개를 다시 골라 두었습니다. 묶기도 그때처럼 켰습니다. 되돌리기`;

it('고른 짝으로 저장한 파일과, 같은 파일들을 새로 열어 간직한 짝만으로 저장한 파일이 바이트까지 같다', async () => {
  // 셋째는 m로 적고 돌려 겹쳤으며, 자리가 같은 대지는 묶지 않기로 고른다
  const pipe: Laid = { name: '설비.ifc', text: block(2, '본관', [['1', '1F', 0], ['2', '2층', 3000], ['r', 'RF', 9100]], { unit: 'm', house: { spot: [0, 0, 0] } }), seat: { c: Math.cos(0.3), s: Math.sin(0.3), at: [2, 1, 0.5] } };
  const files: [Laid, ...Laid[]] = [arch(), steel(), pipe];
  const a = await (await Bench.of(...files)).open();
  expect([a.join, a.top, a.shelf, kept()]).toEqual([[false, false], '', '간직한 짝 0개짝을 파일로 저장하면 다른 기기나 브라우저에서 불러와 쓸 수 있습니다.짝 불러오기', []]);
  await a.turn(0);
  await a.turn(1);
  await a.choose(1, 'IfcBuilding', '본관');
  await a.choose(1, 'IfcSite', '');
  await a.choose(1, 'L1', '1층');
  await a.choose(1, 'L3', '3층');
  await a.choose(2, '1F', 'L2');
  await a.choose(2, 'RF', '4층');
  const by = await a.save();
  a.close();
  const b = await (await Bench.of(...files)).open();
  expect([b.join, b.top]).toEqual([[true, true], again(6)]);
  // 간직한 것에서 넣은 줄에는 그렇다고 적는다
  expect(b.picks(1).map((p) => p.slice(0, 2))).toEqual(a.picks(1).map((p) => p.slice(0, 2)));
  expect(b.picks(1).filter((p) => p[2] === '앞에 고른 짝입니다.').map((p) => p[0])).toEqual(['IfcSite 대지', 'IfcBuilding A동', 'L1 · 0 mm', 'L3 · 6150 mm']);
  expect((await b.save()) === by).toBe(true);
  // 묶지 않으면 다른 파일이다
  await b.turn(0);
  await b.turn(1);
  expect((await b.save()) === by).toBe(false);
});

it('새 판에서는 이름과 높이가 그대로인 층의 짝만 쓰고, 나머지는 어느 층의 무엇이 달라졌는지 말한다. 사람이 쓰겠다고 한 것만 더 쓴다', async () => {
  await seed();
  // L1은 그대로, L2는 이름이, L3은 높이가 바뀌고, L4는 없어지고 L5가 생겼다. 짝이던 건축의 1층도 그대로다
  const next = steel('구조_v2.ifc', [['1', 'L1', 0], ['2', 'L2A', 3150], ['3', 'L3', 6300], ['5', 'L5', 9300]]);
  const b = await (await Bench.of(arch(), next)).open();
  expect([b.top, b.join]).toEqual([again(1), [true, false]]);
  expect(b.picks(1)).toEqual([['L1 · 0 mm', '1층 · 0 mm (0 mm)', '앞에 고른 짝입니다.'], ['L2A · 3150 mm', '묶지 않음'], ['L3 · 6300 mm', '묶지 않음'], ['L5 · 9300 mm', '묶지 않음']]);
  expect(b.odd(1)).toEqual([
    ['L2A · 3150 mm → 2층 · 3000 mm', '이름이 달라졌습니다. 앞의 이름: L2', '쓰기'],
    ['L3 · 6300 mm → 3층 · 6000 mm', 'L3 — 바닥 높이가 달라졌습니다(앞에는 6150 mm, 지금 6300 mm).', '쓰기'],
    ['L4 · 9150 mm → 4층 · 9000 mm', 'L4 · 9150 mm — 지금 파일에서 찾지 못했습니다.'],
  ]);
  await b.use(1, 1);
  expect([b.picks(1)[2], b.odd(1).length, b.top]).toEqual([['L3 · 6300 mm', '3층 · 6000 mm (-300 mm)'], 2, again(1)]);
  const by = await b.save();
  b.close();
  // 저장한 때의 이름과 높이로 고쳐 적어, 다음에는 묻지 않는다. 쓰지 않은 둘은 그대로 남는다
  const c = await (await Bench.of(arch(), { ...next, name: '구조_v3.ifc' })).open();
  expect([c.top, c.odd(1).map((o) => o[0]), (await c.save()) === by]).toEqual([again(2), ['L2A · 3150 mm → 2층 · 3000 mm', 'L4 · 9150 mm → 4층 · 9000 mm'], true]);
  // 지웠던 층이 다시 생기면 그 짝도 돌아온다
  c.close();
  expect((await (await Bench.of(arch(), steel('구조_v4.ifc', [['1', 'L1', 0], ['3', 'L3', 6300], ['4', 'L4', 9150]]))).open()).top).toBe(again(3));
});

it('자리를 옮긴 파일에도, 파일을 뺐다 다시 겹쳐도 같은 층끼리 짝짓고, 상대가 없는 동안에는 그렇다고 말한다', async () => {
  await seed();
  // 층은 그 파일의 높이로 찾으므로, 돌리고 0.5 m 올려 놓아도 같은 층이다
  const b = await (await Bench.of(arch(), { ...steel(), seat: { c: 0, s: 1, at: [2, 1, 0.5] } })).open();
  expect([b.top, b.odd(1)]).toEqual([again(4), []]);
  b.close();
  b.drop('구조.ifc');
  await b.lay({ name: '설비.ifc', text: block(2, 'C동', [['1', 'P1', 0]]) });
  await b.open();
  expect([b.top, b.odd(1), b.note(1)]).toEqual(['', [], []]);
  expect(b.shelf).toContain('상대 파일이 지금 없어 쓰지 않은 짝 4개: 구조.ifc');
  b.close();
  await b.lay(steel());
  await b.open();
  expect([b.picks(1), b.picks(2).map((p) => p[1]), kept().length]).toEqual([[['P1 · 0 mm', '묶지 않음']], ['1층 · 0 mm (0 mm)', '2층 · 3000 mm (-150 mm)', '3층 · 6000 mm (-150 mm)', '4층 · 9000 mm (-150 mm)'], 1]);
});

it('다시 쓴 짝이 없어 묶기가 꺼져 있어도, 달라진 짝을 쓰겠다고 하면 켜서 묶는다', async () => {
  const a = await (await Bench.of(arch(), steel('구조.ifc'))).open();
  await a.turn(0);
  await a.choose(1, 'L2', '2층');
  a.close();
  const b = await (await Bench.of(arch(), steel('구조-v2.ifc', STEEL.map((r): Row => (r[1] === 'L2' ? ['2', 'M2', 3150] : r))))).open();
  expect([b.top, b.join, b.odd(1).length]).toEqual(['', [false, false], 1]);
  await b.use(1, 0);
  expect([b.join, b.odd(1), b.picks(1).filter((p) => p[1] !== '묶지 않음')]).toEqual([[true, false], [], [['M2 · 3150 mm', '2층 · 3000 mm (-150 mm)']]]);
  const text = await b.save();
  expect(text).not.toContain("'M2'");
  b.close();
  // 이제 새 이름으로 간직했으니 묻지 않고 쓴다
  const c = await (await Bench.of(arch(), steel('구조-v2.ifc', STEEL.map((r): Row => (r[1] === 'L2' ? ['2', 'M2', 3150] : r))))).open();
  expect([c.top, (await c.save()) === text]).toEqual([again(1), true]);
  c.close();
  localStorage.clear();
  // 건물 없이 대지만 짝지은 것도 그 묶기를 켠다. 짝을 고른 뒤 묶기를 껐던 것이라 간직한 묶기에는 없다
  const land = (name: string): Laid => ({ name: '구조.ifc', text: block(1, 'A동', STEEL, { tag: 'steel', lands: [{ name }] }) });
  const d = await (await Bench.of(arch(), land('터'))).open();
  await d.turn(1);
  await d.choose(1, 'IfcSite', '대지');
  await d.turn(1);
  d.close();
  const e = await (await Bench.of(arch(), land('새 터'))).open();
  expect([e.join, e.odd(1).length]).toEqual([[false, false], 1]);
  await e.use(1, 0);
  expect([e.join, e.picks(1)[0]?.slice(0, 2)]).toEqual([[false, true], ['IfcSite 새 터', '대지 (0 mm)']]);
});

it('한 번에 되돌리고 다시 쓴다. 되돌린 채 저장해야 간직한 것에서 지운다', async () => {
  const by = await seed();
  const b = await (await Bench.of(arch(), steel())).open();
  await b.click('되돌리기');
  const off = '앞에 고른 짝 4개를 되돌려 쓰지 않습니다. 이대로 저장하면 간직한 것에서도 지웁니다. 다시 쓰기';
  expect([b.top, b.join, document.activeElement?.textContent]).toEqual([off, [false, false], '다시 쓰기']);
  // 창을 닫았다 열어도 되돌린 채다
  b.close();
  await b.open();
  expect([b.top, b.join]).toEqual([off, [false, false]]);
  await b.click('다시 쓰기');
  expect([b.top, b.join, (await b.save()) === by]).toEqual([again(4), [true, false], true]);
  await b.click('되돌리기');
  expect(kept().length).toBe(1);
  await b.save();
  expect([b.top, kept()]).toEqual(['', []]);
});

it('사람이 바꾼 고르기와 묶기는 창을 닫아도 남고, 간직한 짝이 덮지 않는다', async () => {
  await seed();
  const b = await (await Bench.of(arch(), steel())).open();
  await b.choose(1, 'L2', '');
  await b.choose(1, 'L3', '4층');
  await b.turn(1);
  expect(b.top).toBe('앞에 고른 짝 2개를 다시 골라 두었습니다. 되돌리기');
  b.close();
  await b.open();
  const now = [['L1 · 0 mm', '1층 · 0 mm (0 mm)', '앞에 고른 짝입니다.'], ['L2 · 3150 mm', '묶지 않음'], ['L3 · 6150 mm', '4층 · 9000 mm (+2850 mm)'], ['L4 · 9150 mm', '4층 · 9000 mm (-150 mm)', '앞에 고른 짝입니다.']];
  expect([b.join, b.picks(1).slice(-4)]).toEqual([[true, true], now]);
  // 저장하지 않아도 바꾼 때 바로 적힌다
  expect(kept().map((l) => [l.join, l.picks.map((p) => [p.own.name, p.to.name])])).toEqual([[['site', 'building', 'storey'], [['L1', '1층'], ['L3', '4층'], ['L4', '4층']]]]);
});

it('같은 파일의 새 판인지 확실하지 않으면 무엇이 다른지 말하고 묻는다', async () => {
  const by = await seed();
  const asked = '앞에 고른 짝 4개가 있지만, 같은 파일의 새 판인지 확실하지 않아 쓰지 않았습니다.';
  const cases: [Laid, Laid, string[]][] = [
    // 이름이 바뀐 구조, 이름은 같지만 GlobalId가 모두 새것인 구조, 둘 다 바뀐 구조, 이름이 바뀐 건축
    [arch(), steel('S-101.ifc'), ['S-101.ifc — GlobalId는 같지만 파일 이름이 다릅니다. 앞의 이름: 구조.ifc']],
    [arch(), steel('구조.ifc', STEEL, 'fresh'), ['구조.ifc — 파일 이름은 같지만 GlobalId가 절반 넘게 다릅니다.']],
    [arch(), steel('S-101.ifc', STEEL, 'fresh'), ['S-101.ifc — GlobalId가 절반 넘게 다르고 파일 이름도 다릅니다. 앞의 이름: 구조.ifc']],
    [arch('A-101.ifc'), steel('구조-rev B.ifc'), ['A-101.ifc — GlobalId는 같지만 파일 이름이 다릅니다. 앞의 이름: 건축.ifc']],
  ];
  const was = localStorage.getItem(KEY)!;
  for (const [a, s, why] of cases) {
    localStorage.setItem(KEY, was);
    const b = await (await Bench.of(a, s)).open();
    expect([b.top, b.join, b.note(1), localStorage.getItem(KEY) === was]).toEqual(['', [false, false], [asked, ...why], true]);
    await b.click('같은 파일의 새 판이니 쓰기');
    expect([b.top, b.join, b.note(1), b.odd(1)]).toEqual([again(4), [true, false], [], []]);
    const now = await b.save();
    if (!s.text.includes(guidFor('fresh1'))) expect(now === by).toBe(true);
    b.close();
    // 그렇다고 한 뒤로는 묻지 않는다
    expect((await (await Bench.of(a, s)).open()).top).toBe(again(4));
    document.body.innerHTML = '';
  }
});

it('다른 프로젝트의 파일에는 층 이름과 높이가 같아도 말없이 넣지 않는다', async () => {
  await seed();
  // 두 파일이 모두 다르면 묻지도 않는다. 한 템플릿에서 나와 프로젝트의 GlobalId는 같다
  const b = await (await Bench.of(arch('school.ifc', ARCH, 'sch'), steel('school-s.ifc', STEEL, 'schs'))).open();
  expect([b.top, b.note(1), b.shelf.startsWith('간직한 짝 4개')]).toEqual(['', [], true]);
  b.close();
  // 구조가 없고 이름도 GlobalId도 다른 설비만 있으면, 층이 절반 넘게 맞을 때만 묻는다
  const some = (rows: Row[]): Laid => steel('설비.ifc', rows, 'pipe');
  expect((await (await Bench.of(arch(), some([['1', 'L1', 0], ['2', 'L2', 3000]]))).open()).note(1)).toEqual([]);
  document.body.innerHTML = '';
  expect((await (await Bench.of(arch(), some([['1', 'L1', 0], ['2', 'L2', 3150]]))).open()).note(1)[0]).toBe('앞에 고른 짝 2개가 있지만, 같은 파일의 새 판인지 확실하지 않아 쓰지 않았습니다.');
});

it('거꾸로 겹치면 뒤집어 쓰되, 둘을 한 층에 묶은 것은 어느 것인지 몰라 쓰지 않는다', async () => {
  await seed([['1', 'L1', 0], ['2', 'L2', 3150]]);
  const more = await (await Bench.of(arch(), steel())).open();
  await more.choose(1, 'L3', '2층');
  more.close();
  const b = await (await Bench.of(steel(), arch())).open();
  expect(b.top).toBe(again(1));
  expect(b.picks(1)[0]).toEqual(['1층 · 0 mm', 'L1 · 0 mm (0 mm)', '앞에 고른 짝입니다.']);
  const many = '앞에 둘 이상과 짝지어, 하나로 정할 수 없습니다.';
  expect(b.odd(1)).toEqual([['2층 · 3000 mm → L2 · 3150 mm', many], ['2층 · 3000 mm → L3 · 6150 mm', many]]);
  // 거꾸로 저장해도 앞의 짝은 잃지 않는다
  await b.save();
  b.close();
  expect((await (await Bench.of(arch(), steel())).open()).top).toBe(again(3));
});

it('같은 파일로 보이는 것이 둘 이상이면 쓰지 않고 그렇다고 말한다', async () => {
  await seed();
  const b = await (await Bench.of(arch(), steel('구조_v2.ifc'), steel('구조_v3.ifc'))).open();
  const two = '앞에 짝지은 파일의 새 판으로 보이는 파일이 둘 이상이라 앞에 고른 짝을 쓰지 않았습니다.';
  expect([b.top, b.note(0), b.note(1), b.note(2)]).toEqual(['', [], [two], [two]]);
  b.close();
  const c = await (await Bench.of(arch(), steel(), steel())).open();
  const twin = '이름과 GlobalId가 같은 파일이 둘 이상이라, 이 파일의 짝은 간직하지도 다시 쓰지도 않습니다.';
  expect([c.top, c.note(1), c.note(2)]).toEqual(['', [twin], [twin]]);
  const was = localStorage.getItem(KEY);
  await c.turn(0);
  await c.choose(1, 'L1', '2층');
  await c.save();
  expect(localStorage.getItem(KEY)).toBe(was);
  // 하나를 빼고 다시 열면 남은 것에 쓴다. 그때 함께 있던 다른 파일은 새 판으로 보지 않는다
  c.close();
  c.drop('구조.ifc');
  await c.lay(steel());
  await c.open();
  expect(c.picks(1).map((p) => p[1])).toEqual(['1층 · 0 mm (0 mm)', '2층 · 3000 mm (-150 mm)', '3층 · 6000 mm (-150 mm)', '4층 · 9000 mm (-150 mm)']);
});

it('저절로 묶이는 규칙과 다르면: 그때도 달랐는데 고른 짝은 앞서고, 그 뒤에 생긴 다름이면 거두고 묻는다', async () => {
  const hall = (name: string, x: number, mark: number, id: string, more: object = {}): string => issue({ mark, lands: [{ name: '대지', spot: [0, 0, 0] }], houses: [{ name, z: 0, spot: [x, 0, 0], floors: [floor('1층', 0)] }, { name: '별관', z: 0, spot: [9000, 0, 0], floors: [], ...more }] }, [`${id}s`, `${id}h`, `${id}w`, `${id}1`]);
  const a = { name: '건축.ifc', text: hall('본관', 0, 0, 'a') };
  // 이름과 자리가 같은 별관을 일부러 본관에 묶는다
  const s = { name: '구조.ifc', text: hall('Main', 40, 1, 's') };
  const b = await (await Bench.of(a, s)).open();
  await b.turn(1);
  await b.choose(1, 'IfcBuilding Main', '본관');
  await b.choose(1, 'IfcBuilding 별관', '본관');
  const by = await b.save();
  b.close();
  const c = await (await Bench.of(a, s)).open();
  expect([c.top, c.odd(1), (await c.save()) === by]).toEqual([again(2), [], true]);
  c.close();
  // 건축의 새 판에 Main이 생겼다: 자리가 같은 그것과 저절로 묶이므로 앞의 짝은 묻는다. 별관의 짝은 그때도 달랐으니 그대로 쓴다
  const newer = { name: '건축 v2.ifc', text: issue({ mark: 0, lands: [{ name: '대지', spot: [0, 0, 0] }], houses: [{ name: '본관', z: 0, spot: [0, 0, 0], floors: [floor('1층', 0)] }, { name: '별관', z: 0, spot: [9000, 0, 0], floors: [] }, { name: 'Main', z: 0, spot: [40, 0, 0], floors: [] }] }, ['as', 'ah', 'aw', '', 'a1']) };
  const d = await (await Bench.of(newer, s)).open();
  expect(d.top).toBe(again(1));
  expect(d.odd(1)).toEqual([['IfcBuilding Main → IfcBuilding 본관', '이제 이름과 자리가 같은 다른 것이 있어 그것과 묶습니다: Main', '쓰기']]);
  const row = (): string[] => d.picks(1).find((p) => p[0] === 'IfcBuilding Main')!;
  expect(row()[1]).toBe('Main (0 mm)');
  await d.use(1, 0);
  expect([row(), d.odd(1)]).toEqual([['IfcBuilding Main', '본관 (40 mm)'], []]);
  d.close();
  // 쓰겠다고 한 뒤로는 그때도 달랐던 짝이다
  expect((await (await Bench.of(newer, s)).open()).top).toBe(again(2));
});

it('이제 구조 때문에 묶을 수 없는 층과, 상대 파일을 담지 않은 층은 까닭을 말한다', async () => {
  await seed([['1', 'L1', 0], ['2', 'L2', 3150]]);
  const s = { name: '구조.ifc', text: block(1, 'A동', [['1', 'L1', 0, { shape: true }], ['2', 'L2', 3150]], { tag: 'steel' }) };
  const b = await (await Bench.of(arch(), s)).open();
  expect([b.top, b.odd(1)]).toEqual([again(1), [['L1 · 0 mm → 1층 · 0 mm', '층에 형상이 있어 묶을 수 없습니다.']]]);
  b.close();
  // 상대 파일이 없으면 「간직한 짝」에서 말한다
  const c = await (await Bench.of(steel(), { name: '설비.ifc', text: block(2, 'B', [['1', 'x', 100]]) })).open();
  expect([c.top, c.note(1), c.shelf.includes('상대 파일이 지금 없어 쓰지 않은 짝 2개: 건축.ifc')]).toEqual(['', [], true]);
});

it('둘을 합쳐 저장하고 다시 열어 셋째를 겹치면, 셋째가 그 둘과 지은 짝을 묻고 모두 쓴다', async () => {
  const pipe: Laid = { name: '설비.ifc', text: block(2, '별관', [['1', '1F', 0], ['2', '2F', 3000], ['r', 'RF', 12000]]) };
  const top: Row[] = [...STEEL, ['5', 'L5', 12100]];
  const a = await (await Bench.of(arch(), steel('구조.ifc', top), pipe)).open();
  await a.turn(0);
  await a.choose(1, 'L2', '2층');
  await a.choose(2, '1F', '1층');
  await a.choose(2, '2F', '2층');
  await a.choose(2, 'RF', 'L5');
  const one = await a.save();
  a.close();
  const b = await (await Bench.of(arch(), steel('구조.ifc', top))).open();
  const half = await b.save();
  b.close();
  const c = await (await Bench.of({ name: '건축-merged.ifc', text: half }, pipe)).open();
  // 합본에는 두 파일의 것이 모두 있다: 구조의 층과 지은 하나와 건축의 층과 지은 둘을 따로 묻는다
  expect(c.note(1).filter((t) => /앞의 이름|개가 있지만/.test(t))).toEqual(['앞에 고른 짝 1개가 있지만, 같은 파일의 새 판인지 확실하지 않아 쓰지 않았습니다.', '건축-merged.ifc — GlobalId는 같지만 파일 이름이 다릅니다. 앞의 이름: 구조.ifc', '앞에 고른 짝 2개가 있지만, 같은 파일의 새 판인지 확실하지 않아 쓰지 않았습니다.', '건축-merged.ifc — GlobalId는 같지만 파일 이름이 다릅니다. 앞의 이름: 건축.ifc']);
  await c.click('같은 파일의 새 판이니 쓰기');
  await c.click('같은 파일의 새 판이니 쓰기');
  expect([c.top, c.note(1), c.odd(1)]).toEqual([again(3), [], []]);
  const two = await c.save();
  // 층마다 든 벽의 수가 한 번에 합친 것과 같다
  const walls = (text: string): string[] => [...text.matchAll(/IFCBUILDINGSTOREY\('([^']*)'/g)].map(([, g]) => `${g} ${[...text.matchAll(/=IFCRELCONTAINEDINSPATIALSTRUCTURE\([^;]*\(([^)]*)\),#(\d+)\)/g)].filter((m) => text.includes(`#${m[2]}=IFCBUILDINGSTOREY('${g}'`)).reduce((k, m) => k + m[1]!.split(',').length, 0)}`).sort();
  expect(walls(two)).toEqual(walls(one));
  expect(walls(two)).toContain(`${guidFor('arch2')} 3`);
  c.close();
  // 그 뒤로는 합본에도 묻지 않고, 처음 세 파일의 짝도 그대로다
  expect((await (await Bench.of({ name: '건축-merged.ifc', text: half }, pipe)).open()).top).toBe(again(3));
  document.body.innerHTML = '';
  const d = await (await Bench.of(arch(), steel('구조.ifc', top), pipe)).open();
  expect([d.top, (await d.save()) === one]).toEqual([again(4), true]);
});

it('고른 뒤에 다른 짝을 따라 저절로 맞는 것이 생겨도, 그대로 두고 저장한 짝은 다시 쓴다', async () => {
  // 셋째의 M은 저절로 맞는 것이 없어 1층에 묶는다. 그 뒤 앞 파일의 3층에 둘째의 M을 묶으면, 셋째의 M은 저절로 3층과 맞는다
  const files: [Laid, ...Laid[]] = [arch(), steel('구조.ifc', [['1', 'M', 6100]]), { name: '설비.ifc', text: block(2, 'C동', [['1', 'M', 6100]]) }];
  const a = await (await Bench.of(...files)).open();
  await a.turn(0);
  await a.take(1);
  await a.choose(2, 'M', '1층');
  await a.take(1);
  await a.choose(1, 'M', '3층');
  const by = await a.save();
  a.close();
  const b = await (await Bench.of(...files)).open();
  expect([b.picks(2), b.odd(2), (await b.save()) === by]).toEqual([[['M · 6100 mm', '1층 · 0 mm (-6100 mm)', '앞에 고른 짝입니다.']], [], true]);
  expect(kept().map((l) => l.picks.map((p) => [p.to.name, !!p.over])).sort()).toEqual([[['1층', true]], [['3층', false]]]);
});

it('함께 옮길 수 없는 관계가 생긴 짝은 거두고, 지우면 다시 말하지 않는다', async () => {
  const [a, s] = [{ name: '건축.ifc', text: block(0, '본관', [['1', '1층', 0, { sets: [['가', 1]] }]]) }, (more: object): Laid => ({ name: '구조.ifc', text: block(1, 'A동', [['1', 'L1', 0, more]], { bundled: 'whole' }) })];
  const first = await (await Bench.of(a, s({}))).open();
  await first.turn(0);
  await first.choose(1, 'L1', '1층');
  first.close();
  const b = await (await Bench.of(a, s({ sets: [['가', 1], ['나', 2]] }))).open();
  expect([b.top, b.odd(1), b.picks(1)]).toEqual(['', [['L1 · 0 mm → 1층 · 0 mm', '함께 옮길 수 없는 관계가 있어 고른 것과 묶지 않습니다(IfcRelDefinesByProperties).']], [['L1 · 0 mm', '묶지 않음']]]);
  await b.use(1, 0, '이 짝 지우기');
  expect([b.odd(1), kept()]).toEqual([[], []]);
});

it('저장이 막힌 브라우저에서는 그렇다고 말하고 탭을 닫을 때까지만 다시 쓴다. 깨진 것은 읽지 않는다', async () => {
  localStorage.setItem(KEY, '[{"own":1},null,{"own":{"name":"a","guids":[]},"to":{"name":"b","guids":[]},"beside":[],"join":[],"picks":[]}]');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('가득 참', 'QuotaExceededError');
  });
  const b = await (await Bench.of(arch(), steel())).open();
  expect(b.top).toBe('');
  await b.turn(0);
  await b.choose(1, 'L1', '1층');
  expect(b.top).toBe('고른 짝을 이 브라우저에 간직하지 못했습니다. 이 탭을 닫으면 사라집니다.');
  b.close();
  // 문서를 바꿔도 탭 안에서는 남는다
  const c = await Bench.of(arch(), steel());
  c.memo = { store: b.memo.store! };
  await c.open();
  expect(c.top).toBe(`${again(1)}고른 짝을 이 브라우저에 간직하지 못했습니다. 이 탭을 닫으면 사라집니다.`);
  // localStorage를 아예 못 쓰는 창도 그렇다
  vi.restoreAllMocks();
  localStorage.clear();
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('막힘', 'SecurityError');
  });
  document.body.innerHTML = '';
  const d = await (await Bench.of(arch(), steel())).open();
  await d.turn(0);
  await d.choose(1, 'L1', '1층');
  expect(d.top).toBe('고른 짝을 이 브라우저에 간직하지 못했습니다. 이 탭을 닫으면 사라집니다.');
});

it('다른 탭이 그사이 간직한 짝을 잃지 않는다', async () => {
  const [a, b] = [await Bench.of(arch(), steel()), await Bench.of(arch(), steel())];
  await a.open();
  await a.turn(0);
  a.close();
  await b.open();
  await b.turn(0);
  await b.choose(1, 'L2', '2층');
  b.close();
  // 앞 탭은 L2를 모르는 채로 L1을 고르고 저장한다
  await a.open();
  await b.open();
  document.querySelectorAll('.merge-dlg')[1]!.remove();
  await a.choose(1, 'L1', '1층');
  await a.save();
  expect(kept().map((l) => l.picks.map((p) => p.own.name))).toEqual([['L2', 'L1']]);
});

it('간직한 짝을 지우고 되돌린다. 지운 뒤에는 고르기를 바꾸기 전까지 다시 적지 않는다', async () => {
  const other: [Laid, Laid] = [arch('학교.ifc', ARCH, 'sch'), steel('학교 구조.ifc', STEEL, 'schs')];
  await seed(STEEL.slice(0, 1), other);
  await seed(STEEL.slice(0, 2));
  const b = await (await Bench.of(arch(), steel())).open();
  expect(b.shelf.startsWith('간직한 짝 3개')).toBe(true);
  await b.click('이 파일들의 짝 지우기');
  expect(kept().map((l) => l.own.name)).toEqual(['학교 구조.ifc']);
  expect(b.shelf).toContain('간직한 짝 2개를 지웠습니다. 지금 고른 것은 그대로이고, 고르기를 바꾸면 다시 간직합니다.');
  expect([b.top, b.picks(1).filter((p) => p[1] !== '묶지 않음').map((p) => p[0])]).toEqual(['', ['L1 · 0 mm', 'L2 · 3150 mm']]);
  await b.save();
  expect(kept().length).toBe(1);
  await b.click('지우기 되돌리기');
  expect(kept().map((l) => l.own.name).sort()).toEqual(['구조.ifc', '학교 구조.ifc']);
  await b.click('모두 지우기');
  expect([kept(), localStorage.getItem(KEY)]).toEqual([[], null]);
  await b.choose(1, 'L1', '2층');
  expect(kept().map((l) => l.picks.map((p) => [p.own.name, p.to.name]))).toEqual([[['L1', '2층'], ['L2', '2층']]]);
});

it('파일 이름에서 판 번호와 날짜만 털고, 건물과 부분의 번호는 남긴다', () => {
  const same = ['구조.ifc', '구조_v2.ifc', '구조 V03.ifczip', '구조-r12.ifc', '구조 rev B.ifc', '구조_ver1.2.ifc', '구조_20261224.ifc', '261224 구조.ifc', '구조 2026-12-24.ifc', '구조 (3).ifc', '구조'.normalize('NFD') + '.ifc'];
  expect(new Set(same.map(stem))).toEqual(new Set(['구조']));
  expect(['101동 구조.ifc', 'B1 구조.ifc', '구조-2.ifc', '구조_1224.ifc', '구조 991399.ifc', 'rev.ifc', 'v2.ifc', 'STR.Level_R.ifc'].map(stem)).toEqual(['101동 구조', 'b1 구조', '구조 2', '구조 1224', '구조 991399', 'rev', '', 'str level r']);
});

it('층은 GlobalId로, 없으면 이름과 높이로 찾고, 맞는 것이 둘이면 정하지 않는다', () => {
  const face = (id: number, guid: string, name: string, z: number, house = '본관'): MergeFace => ({ rank: 'storey', id, guid, name, at: [z], house });
  const was = { rank: 'storey', guid: 'g1', name: '2층', at: [3], house: '본관' } as const;
  const at = (...faces: MergeFace[]): unknown => {
    const { now, shift } = trace({ ...was, at: [...was.at] }, pastFile('', 'a.ifc', { project: '', faces }));
    return [now?.id, shift.join('+')];
  };
  expect([
    at(face(1, 'g1', ' 2층 ', 3.005), face(2, 'g2', '2층', 6)),
    at(face(1, 'g1', '2층', 3.006)),
    at(face(1, 'g1', '3층', 6), face(2, 'g2', '1층', 0)),
    // 번호 차례로 GlobalId를 짓는 프로그램: GlobalId가 옆 층으로 갔다
    at(face(1, 'g1', '3층', 6), face(2, 'g2', '2층', 3)),
    at(face(1, 'g1', '2층', 3), face(2, 'g1', '3층', 6)),
    at(face(1, 'g9', '2층', 3), face(2, 'g8', '2층', 6)),
    at(face(1, 'g9', '2층', 3.2), face(2, 'g8', '3층', 3)),
    at(face(1, 'g9', '2층', 3, '별관'), face(2, 'g8', '2층', 3)),
    at(face(1, 'g9', '2층', 3), face(2, 'g8', '2층', 3)),
    at(face(1, 'g9', '2층', 4), face(2, 'g8', '2층', 5)),
    at(face(1, 'g9', 'B', 3)),
  ]).toEqual([[1, ''], [1, 'at'], [1, 'name+at'], [undefined, 'twice'], [undefined, 'twice'], [1, ''], [1, 'at'], [2, ''], [undefined, 'twice'], [undefined, 'twice'], [undefined, 'gone']]);
});

it('파일 쌍 100개까지 새것부터 두고, 넘으면 오래된 것부터 버린다', async () => {
  await seed(STEEL.slice(0, 1));
  const [link] = kept();
  localStorage.setItem(KEY, JSON.stringify(Array.from({ length: 100 }, (_, i) => ({ ...link!, own: { name: `옛 ${i}동.ifc`, guids: [] }, to: { name: `옛 건축 ${i}동.ifc`, guids: [] } }))));
  await seed(STEEL.slice(0, 1));
  expect([kept().length, kept()[0]!.own.name, kept().at(-1)!.own.name]).toEqual([100, '구조.ifc', '옛 98동.ifc']);
  expect(recall([], []).links).toEqual([]);
});

/** 저장 단추를 눌러 저장한 파일의 이름과 글 */
async function saveAs(b: Bench, label: string): Promise<[string, string]> {
  const saved: [string, Blob][] = [];
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ createWritable: async () => ({ write: async (x: Blob) => void saved.push([o.suggestedName, x]), close: async () => {} }) }));
  b.button(label)!.click();
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  vi.unstubAllGlobals();
  return [saved[0]![0], new TextDecoder().decode(await readBytes(saved[0]![1]))];
}
/** 「짝 불러오기」로 그 글이 든 파일을 고른다 */
async function load(b: Bench, text: string): Promise<void> {
  const chosen = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    Object.defineProperty(this, 'files', { value: [new File([text], '짝.json')] });
    this.dispatchEvent(new Event('change'));
  });
  const said = (): string => [...b.body.querySelectorAll('.merge-shelf .note')].map((x) => x.textContent).join();
  const before = said();
  const own = [...b.body.querySelectorAll<HTMLButtonElement>('.merge-shelf p:has(+ p) button, .merge-shelf p:last-child button')].find((x) => /^짝 불러오기|^Load|laden$|読み込む|^加载/.test(x.textContent!))!;
  own.focus();
  own.click();
  chosen.mockRestore();
  await vi.waitFor(() => expect(said()).not.toBe(before));
  await b.ready();
}

it('짝을 파일로 저장해 다른 기기에서 불러오면, 거기서 저장한 파일이 바이트까지 같다(69차)', async () => {
  const other: [Laid, Laid] = [arch('학교.ifc', ARCH, 'sch'), steel('학교 구조.ifc', STEEL, 'schs')];
  await seed(STEEL.slice(0, 1), other);
  const by = await seed();
  const a = await (await Bench.of(arch(), steel())).open();
  const [name, text] = await saveAs(a, '이 파일들의 짝 저장');
  expect([name, unpackPairs(text)!.list.map((l) => l.own.name)]).toEqual(['건축-pairs.json', ['구조.ifc']]);
  expect(unpackPairs((await saveAs(a, '모두 저장'))[1])!.list).toEqual(kept());
  a.close();
  localStorage.clear();
  // 다른 기기: 앞서 고른 것이 없다
  const b = await (await Bench.of(arch(), steel())).open();
  expect(b.picks(1)).toEqual([]);
  await load(b, text);
  expect([b.top, b.join]).toEqual([again(4), [true, false]]);
  expect(b.shelf).toContain('짝 4개를 불러왔습니다. 불러오기 되돌리기');
  // 앞에 새 단추가 생겨도 초점은 누른 단추에 남는다
  expect(document.activeElement!.textContent).toBe('짝 불러오기');
  await b.click('불러오기 되돌리기');
  expect([b.top, b.picks(1).map((p) => p[1]), kept()]).toEqual(['', [], []]);
  await load(b, text);
  expect((await b.save()) === by).toBe(true);
  // 저장하면 불러온 말은 걷히고, 같은 것을 다시 불러오면 그렇다고 한다
  expect(b.shelf).not.toContain('불러왔습니다');
  await load(b, text);
  expect(b.shelf).toContain('새로 불러올 짝이 없습니다.');
  await load(b, '{"opencad-ifc":1,"seats":[]}');
  expect(b.shelf).toContain('짝을 적은 파일이 아닙니다. 「이 파일들의 짝 저장」이나 「모두 저장」으로 만든 파일을 고르세요.');
  expect(kept()[0]!.picks).toHaveLength(4);
});

it('여기서도 고른 층은 불러온 짝으로 바꾸고 나머지는 남기며, 되돌리면 여기서 고른 것이 돌아온다(69차)', async () => {
  await seed([['1', 'L1', 0], ['2', 'L2', 3150]]);
  const text = packPairs(kept());
  localStorage.clear();
  const own = await (await Bench.of(arch(), steel())).open();
  await own.turn(0);
  await own.choose(1, 'L1', '2층');
  await own.choose(1, 'L4', '4층');
  own.close();
  const mine = kept();
  const b = await (await Bench.of(arch(), steel())).open();
  await load(b, text);
  expect(b.shelf).toContain('짝 2개를 불러왔습니다. 그 가운데 1개는 여기서 고른 짝을 바꾼 것입니다.');
  const now = (): string[][] => b.picks(1).filter((p) => p[1] !== '묶지 않음').map((p) => p.slice(0, 2).map((t) => t.split(' ')[0]!));
  expect(now()).toEqual([['L1', '1층'], ['L2', '2층'], ['L4', '4층']]);
  await b.click('불러오기 되돌리기');
  expect([now(), kept()]).toEqual([[['L1', '2층'], ['L4', '4층']], mine]);
  // 이 창에서 고른 것은 불러온 것이 덮지 않는다
  await b.choose(1, 'L1', '3층');
  await load(b, text);
  expect(now()).toEqual([['L1', '3층'], ['L2', '2층'], ['L4', '4층']]);
});

it('거꾸로 겹친 두 파일의 짝은 한데 모으고, 이름만 같은 다른 프로젝트의 것은 따로 두며, 깨진 것과 100쌍을 넘은 것은 수를 센다(69차)', async () => {
  await seed();
  const [link] = kept();
  const back: KeptLink = { ...link!, own: link!.to, to: link!.own, picks: link!.picks.slice(2).map((p) => ({ own: p.to, to: p.own })) };
  expect(bringPairs([back], [{ ...link!, picks: link!.picks.slice(0, 3) }])).toEqual({ list: [link], fresh: 2, swapped: 0, cut: 0 });
  const else1: KeptLink = { ...link!, own: { ...link!.own, guids: ['a', 'b'] }, to: { ...link!.to, guids: ['c'] } };
  expect(bringPairs([else1], [link!])).toEqual({ list: [link, else1], fresh: 4, swapped: 0, cut: 0 });
  const many = Array.from({ length: 100 }, (_, i): KeptLink => ({ ...else1, own: { name: `옛 ${i}.ifc`, guids: [] } }));
  const got = bringPairs(many, [link!]);
  expect([got.list.length, got.cut, got.list[0], got.list.at(-1)!.own.name]).toEqual([100, 1, link, '옛 98.ifc']);
  const file = JSON.parse(packPairs([link!])) as { picks: unknown[] };
  expect(unpackPairs(`\ufeff${JSON.stringify({ ...file, picks: [...file.picks, null, { ...link!, picks: [] }] })}`)).toEqual({ list: [link], bad: 2 });
  expect(['', 'null', '[]', '{"picks":[]}', '{"opencad-ifc":1}'].map(unpackPairs)).toEqual([null, null, null, null, null]);
});

it.each(['en', 'de', 'ja', 'zh-CN'])('다시 쓴 짝과 쓰지 않은 까닭의 글이 모두 그 언어로 보인다: %s', async (lang) => {
  const rows = (list: readonly Row[], to: string): Row[] => list.map(([id, name, z]) => [id, `${to}${name!.replace(/[^\d]/g, '')}`, z]);
  const x = (name: string, mark: number, list: readonly Row[], tag: string, house = 'H', spot?: [number, number, number]): Laid => ({ name, text: block(mark, house, list, { tag, house: spot ? { spot } : {} }).replaceAll('대지', 'S') });
  const [a, s] = [x('a.ifc', 0, rows(ARCH, 'A'), 'a'), x('s.ifc', 1, rows(STEEL, 'B'), 's', 'Hall', [500, 0, 0])];
  const first = await (await Bench.of(a, s)).open();
  await first.turn(0);
  await first.turn(1);
  for (const k of [1, 2, 3, 4]) await first.choose(1, `B${k}`, `A${k}`);
  await first.choose(1, 'IfcBuilding', 'H');
  await first.choose(1, 'IfcSite', '');
  first.close();
  const was = localStorage.getItem(KEY)!;
  history.replaceState(null, '', `/${lang}/`);
  document.body.innerHTML = '<div id="app"></div>';
  undo = await installLocalization(document.querySelector<HTMLElement>('#app')!);
  const texts: string[] = [];
  const show = async (b: Bench, act?: () => Promise<void>): Promise<void> => {
    await b.open();
    await act?.();
    await vi.waitFor(() => expect(b.body.textContent).not.toMatch(/[가-힣]/));
    texts.push(b.body.textContent!);
    b.close();
    localStorage.setItem(KEY, was);
  };
  const button = (b: Bench, q: string, k = 0): Promise<void> => {
    b.body.querySelectorAll<HTMLButtonElement>(`${q} button`)[k]!.click();
    return b.ready();
  };
  // 다시 씀 · 되돌림 · 지움
  await show(await Bench.of(a, s));
  const off = await Bench.of(a, s);
  await show(off, () => button(off, '.dlg-body > .merge-memo'));
  const wiped = await Bench.of(a, s);
  await show(wiped, () => button(wiped, '.merge-shelf', 4));
  // 불러옴(바꾼 것·읽지 못한 것·버린 것까지), 짝이 아닌 파일
  const loaded = await Bench.of(a, s);
  const [link] = JSON.parse(was) as KeptLink[];
  const other = { ...link!, picks: link!.picks.filter((p) => p.own.rank === 'storey').map((p) => ({ ...p, to: { ...p.to, name: 'A9', guid: 'x' } })) };
  const many = Array.from({ length: 100 }, (_, i) => ({ ...link!, own: { name: `o${i}.ifc`, guids: [] } }));
  await show(loaded, () => load(loaded, JSON.stringify({ 'opencad-ifc': 1, picks: [other, ...many, 7] })));
  const wrong = await Bench.of(a, s);
  await show(wrong, () => load(wrong, '[]'));
  // 이름 · 높이 · 없어짐 · 형상, 자리, 저절로 맞는 다른 것
  const shape = { name: 's v2.ifc', text: block(1, 'Hall', [['1', 'B1', 0, { shape: true }], ['2', 'C2', 3150], ['3', 'B3', 6200]], { tag: 's', house: { spot: [900, 0, 0] } }).replaceAll('대지', 'S2') };
  await show(await Bench.of(a, shape));
  await show(await Bench.of(x('a v2.ifc', 0, [...rows(ARCH, 'A'), ['9', 'B1', 0]], 'a'), s));
  // 거꾸로(둘을 하나에), 쌍둥이, 새 판 둘, 상대 없음
  localStorage.setItem(KEY, was.replaceAll('"A2"', '"A1"').replaceAll(guidFor('a2'), guidFor('a1')).replaceAll('"at":[3]', '"at":[0]'));
  await show(await Bench.of(s, a));
  await show(await Bench.of(a, s, s));
  await show(await Bench.of(a, { ...s, name: 's v2.ifc' }, { ...s, name: 's v3.ifc' }));
  await show(await Bench.of(s, x('z.ifc', 3, rows([['1', '1', 50]], 'Z'), 'z', 'ZZ')));
  // 묻기 셋
  for (const y of [{ ...s, name: 'q.ifc' }, x('s.ifc', 1, rows(STEEL, 'B'), 'n', 'Hall', [500, 0, 0]), x('q.ifc', 1, rows(STEEL, 'B'), 'n', 'Hall', [500, 0, 0])]) await show(await Bench.of(a, y));
  // 저장하지 못함
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('x', 'QuotaExceededError');
  });
  const blocked = await Bench.of(a, s);
  await blocked.open();
  await blocked.choose(1, 'B1', 'A2');
  await vi.waitFor(() => expect(blocked.body.textContent).not.toMatch(/[가-힣]/));
  // 자리표가 남거나 수가 지수 꼴로 적힌 곳이 없다
  expect(texts.join('\n')).not.toMatch(/\{\d\}|\de-\d|undefined|NaN/);
});
