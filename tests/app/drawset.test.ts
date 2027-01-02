/**
 * 도면 묶음(84차 — drawset.ts · indexsheet.ts · pdf.ts의 링크, 87차부터 DXF의 배치 — dxfset.ts). 벽과 문과 창과 방의 표(mm)에서 지은 두 층 집을 한 PDF로 적어 되읽고(pdfread.ts), 그 표와 견준다. 창과 메뉴는 planmore.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Counted, sheetPicks, type CutHost } from '../../src/app/cutjobs';
import { DrawSet, numbersOf, TABLES, type SetAsk, type SetPlaced } from '../../src/app/drawset';
import { sectionJob } from '../../src/app/dxf';
import type { Inker } from '../../src/app/glyphink';
import { IndexSheet } from '../../src/app/indexsheet';
import { boardPdf, type Made } from '../../src/app/joinerydlg';
import { Page } from '../../src/app/pdf';
import { Type } from '../../src/app/pdftext';
import { papersOf } from '../../src/app/sheet';
import { drive, SheetSet, type Leaf, type SetLaid } from '../../src/app/sheetset';
import { Visibility } from '../../src/app/visibility';
import { file, type Part } from './house';
import { readLayouts, unlike } from './layoutread';
import { opened, type Opened } from './modelcheck';
import { isText, readBook, type Pdf } from './pdfread';

const boxes: Inker = { ink: (s) => ({ wide: 1.25 * s.length, lines: [[[0.1, 0], [1.1, 0], [1.1, 1], [0.1, 1], [0.1, 0]]] }) };
const watch = { stopped: () => false, tell: () => undefined };
/** 층마다: 8 × 6 m 집, 남쪽 벽에 문 하나와 창 하나, 방 하나 */
const floor = (storey: 1 | 2, g: number, door: string): Part[] => [
  { g, storey, size: [8000, 200, 3000], cuts: [{ g: g + 500, at: [1000, 0, 0], size: [900, 200, 2100] }, { g: g + 501, at: [3000, 0, 900], size: [1500, 200, 1200] }] },
  { g: g + 1, storey, at: [0, 5800, 0], size: [8000, 200, 3000] },
  { g: g + 2, storey, at: [0, 200, 0], size: [200, 5600, 3000] },
  { g: g + 3, storey, at: [7800, 200, 0], size: [200, 5600, 3000] },
  { g: g + 4, storey, cls: 'IFCDOOR', object: door, at: [1000, 60, 0], size: [900, 80, 2100], tail: '$,2100.,900.,$,$,$' },
  { g: g + 5, storey, cls: 'IFCWINDOW', object: '창', at: [3000, 60, 900], size: [1500, 80, 1200], tail: '$,1200.,1500.,$,$,$' },
  { g: g + 6, storey, name: `${storey}01`, cls: 'IFCSPACE', at: [200, 200, 0], size: [7600, 5600, 2800], tail: `'거실',.ELEMENT.,.INTERNAL.,$` },
];
const HOUSE = [
  ...floor(1, 1, '가 문'),
  ...floor(2, 21, '나 문'),
  { g: 41, storey: 1, cls: 'IFCCOLUMN', at: [5000, 3500, 0], size: [400, 600, 3000] },
  { g: 42, storey: 1, cls: 'IFCBEAM', at: [2000, 3650, 2500], size: [3000, 300, 500] },
  { g: 43, storey: 1, cls: 'IFCSLAB', at: [0, 0, -200], size: [8000, 6000, 200] },
] satisfies Part[];

let o: Opened;
let host: CutHost;
beforeAll(async () => {
  o = await opened(file(HOUSE, { rels: [1, 21].flatMap((g): [string, string][] => [['IFCRELFILLSELEMENT', `@${g + 500},@${g + 4}`], ['IFCRELFILLSELEMENT', `@${g + 501},@${g + 5}`]]) }));
  host = { index: o.index, tree: o.tree, builder: o.b, vis: new Visibility(o.tree), client: o.c };
});
afterAll(() => o.c.dispose());

const words = (p: Pdf): string[] => p.marks.filter(isText).map((t) => t.text);
/** 표제란의 칸 */
const cell = (p: Pdf, label: string): string => words(p)[words(p).indexOf(label) + 1]!;
/** 표제란 밖에 그린 것 */
const body = (p: Pdf): string => JSON.stringify(p.marks.filter((m) => !(isText(m) ? [m.at] : m.at.flat()).every(([x, y]) => x > p.w - 200.01 && y < 27.01)));

/** 고른 도면과 표를 묶는다. on은 쪽이 될 도면(두 층과 단면)의 차례들 */
async function bind(on: readonly number[], tables: SetAsk['tables'], over: Partial<SetAsk> = {}) {
  const counted = new Counted(host);
  const now = sectionJob([{ normal: [1, 0, 0], offset: 4 - o.index.shift[0], axis: 'x' }], null, o.index.shift, 1e-3)!;
  const { picks } = sheetPicks(host, { planned: null, narrow: false, turn: 0, grids: () => [] }, now, false, counted);
  const nos = numbersOf(picks);
  const set = new SheetSet(o.index.lengthUnit, boxes);
  const names = picks.map((p) => p.job.title.storey ?? '단면');
  const leaves = on.map((i): Leaf => ({ name: names[i]!, no: nos[i]!, ...(picks[i]!.house === undefined ? {} : { stack: picks[i]!.house! }), draw: (stopped) => picks[i]!.draw(false, stopped, false, true, true, true, true, over.interiors), info: () => ({ file: '집.ifc', title: names[i]!, no: nos[i]!, date: '2026-12-25', unit: o.index.lengthUnit }) }));
  const drawn = await drive(set.survey(leaves, watch), watch.stopped);
  const ask = { paper: 'A4', way: 'wide', scale: 0, sized: true } as const;
  const laid: SetLaid = drawn.length ? (await drive(set.place(drawn, ask, watch), watch.stopped))! : DrawSet.bare(papersOf(ask)[0]!);
  const binder = new DrawSet(host, counted, '집.ifc', o.index.lengthUnit);
  const pack = (await drive(binder.place({ laid, titles: drawn.map((l) => l.name), nos: drawn.map((l) => l.no!), tables, marks: true, walls: true, frames: true, decks: true, counts: laid.counts[0], missing: [], ...over }, set, watch), watch.stopped)) as SetPlaced;
  const dxf = async () => readLayouts(await (await drive(binder.dxf(pack, set, '2026-12-25', watch), watch.stopped)).text());
  return { pack, laid, set, dxf, ...readBook(await (await drive(binder.pdf(pack, set, '2026-12-25', watch), watch.stopped)).text()) };
}

describe('한 묶음', () => {
  let all: Awaited<ReturnType<typeof bind>>;
  beforeAll(async () => void (all = await bind([0, 1, 2], ['joinery', 'rooms', 'walls', 'frames', 'decks'])));

  it('목록의 줄마다 번호와 축척과 쪽이 그 쪽의 표제란과 같고, 줄의 링크와 책갈피가 그 쪽으로 간다', () => {
    const { pages, names, heads, pack } = all;
    const [list, ...rest] = pages as [Pdf, ...Pdf[]];
    expect([pages.length, cell(list, '도면 번호'), cell(list, '쪽')]).toEqual([pack.total, 'A-001', `1/${pages.length}`]);
    // 링크의 네모에 든 글: 번호 · 이름 · 축척 · 쪽
    const rows = list.links.map(({ box: [x0, y0, x1, y1], to }) => ({ to, text: list.marks.filter(isText).filter((t) => t.at[0] > x0 && t.at[0] < x1 && t.at[1] > y0 && t.at[1] < y1).map((t) => t.text) }));
    expect(rows.map((r) => r.text)).toEqual(rows.map(({ to }) => [cell(pages[to]!, '도면 번호'), cell(pages[to]!, '도면'), cell(pages[to]!, '축척'), String(to + 1)]));
    expect(rows.map((r) => r.text.slice(0, 2).join(' '))).toEqual(['A-101 1층', 'A-102 2층', 'A-301 단면', 'A-601 창호표', 'A-602 방 마감표', 'A-603 벽 종류표', 'A-604 기둥·보 일람표', 'A-605 바닥·지붕·천장 종류표']);
    expect([names, heads]).toEqual([['A-001 도면 목록', ...rows.map((r) => r.text.slice(0, 2).join(' '))], [0, ...rows.map((r) => r.to)]]);
    expect(rest.map((p) => p.links.length)).toEqual(rest.map(() => 0));
  });

  it('평면의 문과 창과 벽과 방의 번호가 모두 표에 있고, 표의 층마다의 개수가 평면에서 센 것과 같다', () => {
    const page = (no: string): string[] => words(all.pages.find((p) => cell(p, '도면 번호') === no)!);
    const marks = (no: string): string[] => page(no).filter((t) => /^([DWCBF]|WT)\d$|^\d01$/.test(t)).sort();
    // 두 층의 문은 종류가 다르고 창과 벽은 같다
    expect([marks('A-101'), marks('A-102')]).toEqual([['101', 'B1', 'C1', 'D1', 'F1', 'W1', 'WT1'], ['201', 'D2', 'W1', 'WT1']]);
    expect([marks('A-601'), marks('A-602'), marks('A-603'), marks('A-604'), marks('A-605')]).toEqual([['D1', 'D2', 'W1'], ['101', '201', 'D1', 'D2', 'W1', 'W1'], ['WT1'], ['B1', 'C1'], ['F1']]);
    expect([page('A-601').filter((t) => /^[12]층 1( · 2층 1)?$/.test(t)).sort(), page('A-001').filter((t) => /A-60\d\)/.test(t)).map((t) => /A-60\d/.exec(t)![0])]).toEqual([['1층 1', '1층 1 · 2층 1', '2층 1'], ['A-601', 'A-603', 'A-604', 'A-605', 'A-602', 'A-601']]);
  });

  it('DXF로 묶으면 쪽마다 배치 하나이고, 차례와 이름은 책갈피와, 보이는 것은 PDF의 그 쪽과 같다(87차)', async () => {
    const { pages, names, heads, set, dxf } = all;
    const { layouts, layers, all: model } = await dxf();
    expect([layouts.length, heads.map((i) => layouts[i]!.name)]).toEqual([pages.length, names]);
    expect(layouts.flatMap((l, i) => unlike(pages[i]!, l, (t) => set.type.wide(t)).bad)).toEqual([]);
    expect(layouts.reduce((n, l) => n + l.model.length, 0)).toBe(model.length);
    // 도면층은 따로 저장하는 DXF의 것과, 테두리와 뷰포트의 것
    expect([...layers.keys()].filter((n) => !n.startsWith('Ifc'))).toEqual(['0', 'A-ANNO-TTLB', 'A-ANNO-NPLT']);
    // 층은 모형의 좌표에서 오른쪽으로 10 m의 배수만큼: 남쪽 벽의 왼쪽 아래 귀는 두 층 모두 (0, 0)이다
    const lefts = [1, 2].map((i) => layouts[i]!).map((l) => ((p) => [l.view!.box[0] + 0, p])(l.model.filter((s) => s.layer === 'IfcWall').flatMap((s) => s.at.flat()).reduce((a, b) => (b[0] < a[0] || (b[0] === a[0] && b[1] < a[1]) ? b : a))));
    expect(lefts[0]).toEqual(lefts[1]);
  });

  it('표제란 밖은 저마다 따로 저장한 쪽과 같다', async () => {
    const { pages, pack, laid, set } = all;
    const plain = readBook(await (await drive(set.pdf(laid, '집.ifc', watch), watch.stopped)).text()).pages;
    const tables = await Promise.all(pack.tables.map(async ({ made, scaled }) => {
      const type = new Type(boxes);
      const at = (await drive((made as Made).place(type, { paper: 'A4', way: 'wide', scale: 0 }), watch.stopped))!;
      return readBook(await (await drive(boardPdf(at, type, { name: '집.ifc', unit: o.index.lengthUnit }, '2026-12-25', '표', !scaled), watch.stopped)).text()).pages;
    }));
    const own = [...plain, ...tables.flat()];
    expect(own.map((p, i) => body(p) === body(pages[i + 1]!))).toEqual(pages.slice(1).map(() => true));
  });
});

it('방의 전개도(89차)는 표처럼 제 축척으로 여러 장에 나눠 담는다. 평면의 글자와 창호표의 번호가 같고, DXF의 배치도 PDF와 같다', async () => {
  const { pages, names, dxf, set } = await bind([0, 1], ['interiors', 'joinery'], { interiors: true });
  const of = (no: string): string[] => pages.filter((p) => cell(p, '도면 번호') === no).flatMap(words);
  expect(names).toEqual(['A-001 도면 목록', 'A-101 1층', 'A-102 2층', 'A-401 전개도', 'A-601 창호표']);
  expect(['A-101', 'A-102', 'A-401'].map((no) => of(no).filter((t) => /^[A-Z]$/.test(t)).join(''))).toEqual(['ABCD', 'ABCD', 'ABCDABCD']);
  // 그림마다 개구부의 줄 위와 창호 속에 한 번씩
  expect(of('A-401').filter((t) => /^[DW]\d$/.test(t)).sort()).toEqual(['D1', 'D1', 'D2', 'D2', 'W1', 'W1', 'W1', 'W1']);
  expect(of('A-001')).toEqual(expect.arrayContaining(['전개도의 여섯모 번호도 창호표(A-601)의 것입니다.']));
  const { layouts } = await dxf();
  expect(layouts.flatMap((l, i) => unlike(pages[i]!, l, (t) => set.type.wide(t)).bad)).toEqual([]);
});

it('층을 빼도 같은 층은 같은 번호이고, 없는 층과 평면에 번호를 적지 않은 표를 목록에 적는다. 층 없이 표만 묶을 수도 있다', async () => {
  const some = await bind([1], ['walls', 'rooms'], { walls: false, missing: ['1층'] });
  expect([some.names, some.pack.warn]).toEqual([['A-001 도면 목록', 'A-102 2층', 'A-602 방 마감표', 'A-603 벽 종류표'], ['번호를 평면에 적지 않은 표: 벽 종류표(A-603)', '표는 파일의 모든 층을 셉니다. 이 묶음에 평면이 없는 층: 1층']]);
  expect(words(some.pages[0]!)).toEqual(expect.arrayContaining([...some.pack.warn, '평면의 여섯모 번호는 문과 창의 종류입니다. 창호표는 이 묶음에 없습니다.']));
  const areas = await bind([], ['areas']);
  // 넓이 표(91차): 칠한 넓이와 파선도 DXF의 배치에서 PDF와 같은 자리다
  expect([areas.names, (await areas.dxf()).layouts.flatMap((l, i) => unlike(areas.pages[i]!, l, (t) => areas.set.type.wide(t)).bad), words(areas.pages[1]!)]).toEqual([['A-001 도면 목록', 'A-606 넓이 표'], [], expect.arrayContaining(['바깥 면', '중심선', '안쪽 면'])]);
  // 방화구획도(106차): 표의 그림에도 칠을 가르는 이름이 있다. DXF에서는 구획마다의 도면층이다
  const fires = await bind([], ['fires']);
  const cut = await fires.dxf();
  expect([fires.names, cut.layouts.flatMap((l, i) => unlike(fires.pages[i]!, l, (t) => fires.set.type.wide(t)).bad), words(fires.pages[1]!).includes('방화구획 1')]).toEqual([['A-001 도면 목록', 'A-615 방화구획도'], [], true]);
  // 열손실 표(107차)의 그림과 칸도 두 형식에서 같다
  const losses = await bind([], ['losses']);
  const loss = await losses.dxf();
  expect([losses.names.at(-1), loss.layouts.flatMap((l, i) => unlike(losses.pages[i]!, l, (t) => losses.set.type.wide(t)).bad), words(losses.pages[1]!).includes('방마다의 열손실')]).toEqual(['A-616 열손실 표', [], true]);
  // 천장도(108차)의 그림도 두 형식에서 같다
  const ceilings = await bind([], ['ceilings']);
  const lids = await ceilings.dxf();
  expect([ceilings.names.at(-1), lids.layouts.flatMap((l, i) => unlike(ceilings.pages[i]!, l, (t) => ceilings.set.type.wide(t)).bad), words(ceilings.pages[1]!).includes('방마다의 천장')]).toEqual(['A-617 천장도', [], true]);
  // 물량 내역서(93차)는 어느 표의 번호인지 말하고, 줄로 적은 표라 축척이 없다
  const bill = await bind([], ['walls', 'bill']);
  expect([bill.names, (await bill.dxf()).layouts.flatMap((l, i) => unlike(bill.pages[i]!, l, (t) => bill.set.type.wide(t)).bad), words(bill.pages[0]!).includes('물량 내역서(A-607)의 번호는 이 표들의 번호입니다: 벽 종류표(A-603)'), cell(bill.pages[2]!, '축척')]).toEqual([['A-001 도면 목록', 'A-603 벽 종류표', 'A-607 물량 내역서'], [], true, '-']);
  // 콘크리트로 보이는 재료가 없으면 거푸집 넓이표만 빼고 그렇다고 말한다(101차 검토 — 전에는 묶음이 멈췄다)
  const dry = await bind([], ['joinery', 'molds']);
  expect([dry.names, dry.pack.gone]).toEqual([['A-001 도면 목록', 'A-601 창호표'], ['거푸집 넓이표에 적을 콘크리트 부재가 없습니다.']]);
  // 공정표(103차): 일정이 없으면 빼고 그렇다고 말한다
  expect((await bind([], ['joinery', 'plan'])).pack.gone).toEqual(['날짜가 있는 일이 없어 공정표를 넣지 못했습니다. 「공정표 저장」에서 먼저 일정을 넣으세요.']);
  const only = await bind([], ['joinery']);
  expect([only.names, only.pages[0]!.links.map((l) => l.to)]).toEqual([['A-001 도면 목록', 'A-601 창호표'], [1]]);
});

it('표제란에 더 적은 것(95차)은 모든 쪽에 있고 DXF의 배치에서도 같다. 왼쪽에 자리가 없는 세로 용지에서는 도면의 자리를 줄여 위에 한 줄을 더한다', async () => {
  const more = { work: '한강로 집', author: '아무개', logo: { w: 30, h: 10, rings: [[0, 0, 10, 0, 10, 10, 0, 10], [3, 3, 3, 7, 7, 7, 7, 3], [15, 2, 30, 2, 30, 8, 15, 8]] } };
  for (const way of ['wide', 'tall'] as const) {
    const [paper] = papersOf({ paper: 'A4', way, titled: true });
    const { pages, dxf, set, pack } = await bind([], ['joinery', 'rooms'], { more, laid: DrawSet.bare(paper!), seq: ['rooms', 'joinery'] });
    expect([paper!.foot, pack.tables.map((t) => t.placed.paper.foot), pages.map((p) => [cell(p, '공사 이름'), cell(p, '설계자')])]).toEqual([way === 'tall' ? 9 : undefined, pack.tables.map(() => (way === 'tall' ? 9 : undefined)), pages.map(() => ['한강로 집', '아무개'])]);
    // 로고의 구멍은 비어 있다: 채움 하나에 고리가 셋이다
    const top = 10 + 17 + (way === 'tall' ? 9 : 0);
    expect(pages.every((p) => p.marks.some((m) => !isText(m) && m.fill && m.at.length === 3 && m.at.flat().every(([x, y]) => x > 10 && y > 10 && y < top)))).toBe(true);
    // 표와 목록은 표제란에 걸리지 않는다
    expect(pages.flatMap((p) => p.marks.filter(isText).filter((t) => /^(D1|W1|101|201)$/.test(t.text) && t.at[1] < top))).toEqual([]);
    expect((await dxf()).layouts.flatMap((l, i) => unlike(pages[i]!, l, (t) => set.type.wide(t)).bad)).toEqual([]);
  }
});

it('줄이 많은 목록은 여러 쪽이고, 어느 쪽에도 넘치지 않는다. 긴 이름은 줄이지 않고 꺾고 여러 장인 도면은 첫 쪽과 끝 쪽을 적는다', () => {
  const paper = papersOf({ paper: 'A4', way: 'wide' })[0]!;
  const rows = Array.from({ length: 60 }, (_, i) => ({ no: `A-${101 + i}`, name: i === 7 ? '아주 긴 층 이름 '.repeat(20).trim() : `${i + 1}층`, scale: '1:100', pages: i === 59 ? 3 : 1 }));
  const type = new Type(boxes);
  const sheet = IndexSheet.of(type, paper, rows, ['번호를 읽는 법'])!;
  const made = sheet.pages.map((_, i) => ((page) => ({ links: sheet.draw(page, i, (row) => row + 5), text: page.body() }))(new Page(paper.w, paper.h)));
  const links = made.flatMap((m) => m.links);
  // 테두리(10)와 표제란(17)과 여백(3) 안
  expect([sheet.pages.length > 1, links.map((l) => l.to), links.every(({ box: [x0, y0, x1, y1] }) => x0 >= 13 && y0 >= 30 - 1e-6 && x1 <= paper.w - 13 + 1e-6 && y1 <= paper.h - 13 + 1e-6)]).toEqual([true, rows.map((_, i) => i + 5), true]);
  expect([links[7]!.box[3] - links[7]!.box[1] > 2 * (links[6]!.box[3] - links[6]!.box[1]), made.at(-1)!.text.includes('(65 ~ 67) Tj')]).toEqual([true, true]);
  expect(TABLES.map((t) => t.no)).toEqual(['A-401', 'A-402', 'A-501', 'A-601', 'A-602', 'A-603', 'A-604', 'A-605', 'A-606', 'A-607', 'A-608', 'A-609', 'A-610', 'A-611', 'A-612', 'A-613', 'A-614', 'A-615', 'A-616', 'A-617', 'A-618', 'A-619', 'A-620', 'A-621', 'A-622', 'A-623', 'A-624', 'A-625', 'A-626', 'A-627', 'A-628', 'A-629', 'A-630', 'A-631', 'A-632', 'A-633', 'A-634', 'A-635', 'A-636', 'A-637', 'A-638', 'A-639', 'A-640']);
});
