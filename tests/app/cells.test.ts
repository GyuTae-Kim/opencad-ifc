/**
 * 속성 표를 내고 엑셀에서 고쳐 되돌려 넣기(105차 — celltable.ts · celljobs.ts · xlsx.ts · ifc/model/cells.ts · ifc/write/cellwrite.ts). 진짜 모델 워커로 연 작은 파일(cellbook.ts)에서, 저장한 IFC를 앱과 따로 읽어 손으로 낸 답과 견준다.
 * 창은 celldesk.test.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type CellHost, columnsOf, commandOf, review, type Review, sheetIn, sorted, tableOut } from '../../src/app/celljobs';
import { type Choice, csvOf, csvRaw, fragile, mangled, numbersIn } from '../../src/app/celltable';
import type { ModelClient } from '../../src/app/client';
import type { EditCommand } from '../../src/contracts';
import { setScreenLanguage } from '../../src/app/screen';
import { TreeModel } from '../../src/app/tree';
import { dateText } from '../../src/app/xlsx';
import { cellIfc, cellsIn, excelBook, propsIn, type Typed, unzip } from './cellbook';
import { client, utf8 } from './house';

const all: ModelClient[] = [];
afterAll(() => all.forEach((c) => c.dispose()));
interface Site {
  host: CellHost;
  c: ModelClient;
  text: string;
  walls: number[];
  /** 낸 표의 칸들(머리줄부터)과 숨은 시트의 것 */
  grid: Typed[][];
  base: Typed[][];
  looks: string[][];
}
async function site(schema?: 'IFC2X3', more: (walls: number[]) => string = () => ''): Promise<Site> {
  const plain0 = cellIfc(schema);
  const { walls } = plain0;
  const text = plain0.text.replace('\nENDSEC;\nEND-ISO', () => `${more(walls)}\nENDSEC;\nEND-ISO`);
  const c = client();
  all.push(c);
  const { index } = await c.open(1, 'a.ifc', utf8(text), { geometry: false }).done;
  const host = { client: c, tree: new TreeModel(index!.tree, index!.classes) };
  const made = await tableOut(host, walls, await columnsOf(host, walls), 'xlsx');
  if (!made || 'why' in made) throw new Error('표를 만들지 못함');
  const book = unzip(Buffer.from(await made.blob.arrayBuffer()));
  const [looks, base] = [1, 3].map((n) => cellsIn(book.get(`xl/worksheets/sheet${n}.xml`)!)) as [string[][], string[][]];
  const plain = (s: string): string => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const cells = (rows: string[][]): Typed[][] => rows.map((r) => r.map((x) => ((v) => (v === '' ? null : /\|(0|4)$/.test(x) && Number.isFinite(Number(v)) ? Number(v) : plain(v)))(x.slice(0, -2))));
  return { host, c, text, walls, grid: cells(looks), base: cells(base), looks };
}
const OFF: Choice = { clear: false, fresh: false, excel: false, stale: false, type: false };
const saved = async (c: ModelClient): Promise<string> => (await c.save({ zip: false, touchHeader: false })).file.text();
const look = async ({ host }: Site, rows: Typed[][], base?: Typed[][]): Promise<Review> => {
  const sheet = await sheetIn(excelBook([{ name: '속성', rows }, ...(base ? [{ name: '_ifc', rows: base, hidden: true }] : [])]));
  if ('why' in sheet) throw new Error(sheet.why);
  return (await review(host, sheet))!;
};
const put = async (s: Site, r: Review, how: Partial<Choice> = {}) => {
  const { on } = sorted(r, { ...OFF, ...how });
  const cmd = commandOf(r, on, { ...OFF, ...how });
  await s.c.edit({ c: 'cells', targets: cmd.ids, changes: cmd.changes });
  return cmd;
};
const col = (g: Typed[][], name: string): number => g[0]!.findIndex((h) => String(h).startsWith(name));
/** 표의 사본에서 칸들을 고친다 */
const edited = (s: Site, cells: readonly (readonly [row: number, name: string, value: Typed])[]): Typed[][] => {
  const g = s.grid.map((r) => [...r]);
  for (const [row, name, value] of cells) g[row]![col(g, name)] = value;
  return g;
};

let s: Site;
beforeAll(async () => void (s = await site()));
beforeEach(() => setScreenLanguage('ko'));

describe('표로 내기', () => {
  it('글은 텍스트 서식의 글로, 수는 수로, 머리글에는 꼴과 형과 단위를 적는다. 다른 단위로 적은 수는 열의 단위로 바꾼다', () => {
    expect(s.grid[0]!.slice(0, 3)).toEqual(['GlobalId', 'STEP', 'Name']);
    expect(['Data.Mark', 'Data.Width', 'Data.Status', 'Data.Tags', 'Pset_WallCommon.FireRating', 'Pset_WallCommon.LoadBearing'].map((n) => s.grid[0]![col(s.grid, n)])).toEqual(['Data.Mark [글 IFCIDENTIFIER]', 'Data.Width [수 IFCLENGTHMEASURE mm]', 'Data.Status [고르기 IFCLABEL]', 'Data.Tags [목록 IFCLABEL]', 'Pset_WallCommon.FireRating [글 IFCLABEL]', 'Pset_WallCommon.LoadBearing [참거짓 IFCBOOLEAN]']);
    const [mark, wide] = [col(s.grid, 'Data.Mark'), col(s.grid, 'Data.Width')];
    // 넷째 벽의 0.3 m는 300 mm다. 이름이 같은 둘째 세트의 999는 보이지 않는다
    expect([1, 4].map((r) => [s.looks[r]![mark], s.looks[r]![wide]])).toEqual([['0012|1', '200|0'], ['1-2|1', '300|0']]);
  });
  it('CSV에서는 엑셀이 바꿔 읽을 글을 ="…"로 적고, 소수점이 쉼표인 언어에서는 세미콜론으로 나눈다', () => {
    expect(csvOf([['0012', '12', 1.5, '=A1', 'a,b', null, '1-2', '8801234567890123', 'EI 30']], ';')).toBe('"=""0012""";12;"1,5";"=""=A1""";"a,b";;"=""1-2""";"=""8801234567890123""";EI 30\r\n');
    expect(['="0012"', "'=A1", '0012', ''].map((x) => csvRaw(x)?.v ?? null)).toEqual(['0012', '=A1', '0012', null]);
    expect(['1E5', 'MAR1', '3월 4일', 'TRUE', '50%', '12', 'W12', '내화 2'].map(fragile)).toEqual([true, true, true, true, true, false, false, false]);
  });
});

describe('엑셀이 바꾼 것', () => {
  it('같은 수이거나 숫자가 그대로 든 날짜면 바뀐 것이고, 다른 값이면 고친 것이다', () => {
    expect(([['0012', '12'], ['1E5', '100000'], ['1.50', '1.5'], ['8801234567890123', '8.80123E+15'], ['1-2', '2026-01-02'], ['3/4', '4-Mar'], ['MAR1', '2026-03-01'], ['=A1', '#NAME?']] as const).filter(([a, b]) => !mangled(a, b))).toEqual([]);
    expect(([['0012', '13'], ['0002', '2026-01-02'], ['EI 30', 'EI 60'], ['1-2', '1-3'], ['', '12'], ['=A1', '=B1']] as const).filter(([a, b]) => mangled(a, b))).toEqual([]);
  });
  it('수의 글은 뜻이 하나일 때만 읽는다. 천 단위인지 소수점인지 모르면 둘을 다 준다', () => {
    expect(([['1200', false], ['1,5', false], ['1,234', false], ['1,234', true], ['1.234', true], ['1,234.5', false], ['1.234,5', true], ['1,234,567', false], ['200 mm', false], ['약 200', false], ['1,23,4', false], ['0.125', true]] as const).map(([t, comma]) => numbersIn(t, 'mm', comma))).toEqual([[1200], [1.5], [1234, 1.234], [1.234], [1.234, 1234], [1234.5], [1234.5], [1234567], [200], [], [], [0.125]]);
  });
  it('날짜 서식의 수는 1900년과 1904년 셈으로 읽는다', () => {
    expect([dateText(46380, false), dateText(44918, true), dateText(1, false), dateText(46380.5, false), dateText(0.25, false)]).toEqual(['2026-12-24', '2026-12-24', '1900-01-01', '2026-12-24T12:00:00', '06:00:00']);
  });
});

describe('되돌려 넣기', () => {
  it('고치지 않은 표는 달라진 칸이 없다. 줄을 섞고 지우고 열을 옮기고 제목 줄을 더해도 그렇다', async () => {
    const [head, ...rows] = s.grid.map((r) => [...r.slice(2).reverse(), '메모', ...r.slice(0, 2)]);
    const r = await look(s, [['속성 표'], [], head!, ...rows.reverse().slice(1)], s.base);
    expect([r.edits, r.bad, r.rows, r.newer, r.place.ignored]).toEqual([[], [], 4, 0, ['메모']]);
    expect(r.seen).toBeGreaterThan(30);
  });

  it('함께 쓰던 세트는 고친 요소의 것만 갈라지고, 고치지 않은 줄은 원본과 바이트까지 같다. 한 번에 되돌린다', async () => {
    const r = await look(s, edited(s, [[1, 'Data.Mark', '0099'], [1, 'Data.Width', 250], [2, 'Data.Status', 'existing'], [2, 'Data.Tags', 'A; 새것'], [3, 'Name', '벽 셋'], [1, 'Pset_WallCommon.FireRating', 'EI 60']]), s.base);
    const { changes, ids } = await put(s, r);
    expect([changes.length, ids.length]).toEqual([6, 3]);
    const after = await saved(s.c);
    const own = ["Data.Mark IFCIDENTIFIER('0012')", 'Data.Width IFCLENGTHMEASURE(200.)', "Data.Status (IFCLABEL('NEW')),#", "Data.Tags (IFCLABEL('A'),IFCLABEL('B'))"];
    const type = ["Pset_WallCommon.FireRating IFCLABEL('EI 30') T", 'Pset_WallCommon.LoadBearing IFCBOOLEAN(.T.) T'];
    const read = (i: number): string[] => propsIn(after, s.walls[i]!).map((x) => x.replace(/,#\d+$/, ',#'));
    expect(read(0)).toEqual(["Data.Mark IFCIDENTIFIER('0099')", 'Data.Width IFCLENGTHMEASURE(250.)', own[2], own[3], "Pset_WallCommon.FireRating IFCLABEL('EI 60')", ...type]);
    expect(read(1)).toEqual([own[0], own[1], "Data.Status (IFCLABEL('EXISTING')),#", "Data.Tags (IFCLABEL('A'),IFCLABEL('\\X2\\C0C8AC83\\X0\\'))", ...type]);
    expect(read(2)).toEqual([...own, ...type]);
    // 바뀐 원본의 줄은 이름을 고친 벽과, 함께 쓰던 세트의 관계뿐이다
    const [a, b] = [s.text, after].map((t) => t.split('\n')) as [string[], string[]];
    expect(a.filter((x) => !b.includes(x)).map((x) => /=(\w+)/.exec(x)![1])).toEqual(['IFCWALL', 'IFCRELDEFINESBYPROPERTIES']);
    await s.c.undo();
    expect(await saved(s.c)).toBe(s.text);
  });

  it('속성 칸에서 하나를 고치거나 지워도 이름이 같은 둘째 세트의 값이 앞으로 오지 않는다(106차)', async () => {
    const { text, walls } = cellIfc();
    const [, , , fourth, fifth] = walls;
    const after = async (cmd: EditCommand): Promise<string[][]> => {
      const c = client();
      await c.open(1, 'a.ifc', utf8(text), { geometry: false }).done;
      await c.edit(cmd);
      const saved = await (await c.save({ zip: false, touchHeader: false })).file.text();
      c.dispose();
      return [propsIn(saved, fourth!), propsIn(saved, fifth!)];
    };
    const was = propsIn(text, fourth!);
    const set = await after({ c: 'setProp', targets: [fourth!], pset: 'Data', prop: 'Mark', value: { type: 'IFCIDENTIFIER', value: '새' }, scope: 'occurrence' });
    const gone = await after({ c: 'deleteProp', targets: [fourth!], pset: 'Data', prop: 'Mark' });
    expect([was.length, set[0]!.slice(1), gone[0], set[1], gone[1]]).toEqual([4, was.slice(1), was.slice(1), propsIn(text, fifth!), propsIn(text, fifth!)]);
    expect(set[0]![0]).not.toBe(was[0]);
  });
  it('이름이 같은 세트가 둘이면 둘 다 고치고, 고치지 않은 속성은 앞의 세트의 값으로 남는다', async () => {
    await put(s, await look(s, edited(s, [[4, 'Data.Mark', '7-7']]), s.base));
    const after = await saved(s.c);
    expect([propsIn(after, s.walls[3]!), propsIn(after, s.walls[4]!)].map((l) => l.map((x) => x.replace(/,#\d+$/, '')))).toEqual([["Data.Mark IFCIDENTIFIER('7-7')", 'Data.Width IFCLENGTHMEASURE(0.3)', "Data.Mark IFCIDENTIFIER('7-7')", 'Data.Width IFCLENGTHMEASURE(999.)'], ["Data.Mark IFCIDENTIFIER('1-2')", 'Data.Width IFCLENGTHMEASURE(0.3)']]);
    await s.c.undo();
  });

  it('엑셀이 바꾼 것 · 읽지 못한 것 · 없던 속성 · 빈 칸은 고르지 않으면 넣지 않고 까닭을 말한다', async () => {
    const g = edited(s, [[1, 'Data.Mark', 12], [4, 'Data.Mark', { date: 46024 }], [2, 'Data.Width', '약 200'], [2, 'Data.Status', 'OLD'], [3, 'Data.Width', { error: '#REF!' }], [3, 'Pset_WallCommon.LoadBearing', '글쎄'], [5, 'Pset_WallCommon.FireRating', { formula: 'EI 90' }], [3, 'Data.Mark', null], [4, 'Data.Tags', 'x']]);
    g.push([...g[2]!].map((v, i) => (i === 2 ? '다른 이름' : v)), ['3nosuchelement00000000', ...g[1]!.slice(1)]);
    const r = await look(s, g, s.base);
    // 둘째 벽은 줄이 둘이라 통째로 뺀다
    expect(r.bad.map((b) => [b.line, b.why])).toEqual([[3, 'twice'], [7, 'twice'], [8, 'gone']]);
    const why = (how: Partial<Choice>): string[] => sorted(r, { ...OFF, ...how }).off.map((x) => `${s.walls.indexOf(x.e.id) + 1} ${x.why}`).sort();
    expect(why({})).toEqual(['1 excel', '3 blank', '3 bool', '3 error', '4 excel', '4 fresh', '5 fresh']);
    expect(why({ clear: true, fresh: true, excel: true })).toEqual(['3 bool', '3 error']);
    await put(s, r, { clear: true, fresh: true });
    const after = await saved(s.c);
    expect([propsIn(after, s.walls[2]!)[0], propsIn(after, s.walls[4]!).at(-1), propsIn(after, s.walls[3]!).filter((x) => x.includes('Tags'))]).toEqual(['Data.Mark $', "Pset_WallCommon.FireRating IFCLABEL('EI 90')", ["Data.Tags (IFCLABEL('x'))"]]);
    await s.c.undo();
  });

  it('형식의 값은 고르면 형식에 적는다. 같은 형식의 줄이 서로 다르면 요소마다 적는다', async () => {
    const same = await look(s, edited(s, [1, 2, 3].map((r) => [r, 'Pset_WallCommon.FireRating', 'EI 120'] as const)).slice(0, 4), s.base);
    expect(await put(s, same, { type: true })).toMatchObject({ types: 1, others: 0 });
    expect(propsIn(await saved(s.c), s.walls[2]!).slice(4)).toEqual(["Pset_WallCommon.FireRating IFCLABEL('EI 120') T", 'Pset_WallCommon.LoadBearing IFCBOOLEAN(.T.) T']);
    await s.c.undo();
    const mixed = await look(s, edited(s, [[1, 'Pset_WallCommon.FireRating', 'EI 120']]), s.base);
    expect((await put(s, mixed, { type: true })).types).toBe(0);
    const after = await saved(s.c);
    expect([0, 1].map((i) => propsIn(after, s.walls[i]!).filter((x) => x.includes('FireRating')))).toEqual([["Pset_WallCommon.FireRating IFCLABEL('EI 120')", "Pset_WallCommon.FireRating IFCLABEL('EI 30') T"], ["Pset_WallCommon.FireRating IFCLABEL('EI 30') T"]]);
    await s.c.undo();
    // 셋째 벽의 줄이 둘이고 서로 달라 넣지 않는다. 형식을 고치면 그 벽까지 바뀌므로 앞의 둘에만 적는다
    const g = edited(s, [1, 2, 3].map((r) => [r, 'Pset_WallCommon.FireRating', 'EI 120'] as const));
    const twice = [...g[3]!];
    twice[col(g, 'Pset_WallCommon.FireRating')] = 'EI 60';
    const torn = await look(s, [...g, twice], s.base);
    expect([torn.bad.map((b) => b.why), (await put(s, torn, { type: true })).types]).toEqual([['twice', 'twice'], 0]);
    expect(propsIn(await saved(s.c), s.walls[2]!)).toEqual(propsIn(s.text, s.walls[2]!));
    await s.c.undo();
  });

  it('분류의 코드: 고친 요소의 것만 옮긴다. 그 체계를 쓰는 줄을 모두 지운 표에서도 넣고, 파일에 없는 체계의 열은 읽지 않았다고 말한다', async () => {
    const coded = await site(undefined, (w) => `\n#901=IFCCLASSIFICATION($,$,$,'Uniclass',$,$,$);\n#902=IFCCLASSIFICATIONREFERENCE($,'Ss_25',$,#901,$,$);\n#903=IFCRELASSOCIATESCLASSIFICATION('c000000000000000000001',$,$,$,(#${w[0]},#${w[1]}),#902);`);
    /** 저장한 파일에서 벽마다의 코드 */
    const codes = async (): Promise<string[]> => {
      const text = await saved(coded.c);
      const rels = [...text.matchAll(/IFCRELASSOCIATESCLASSIFICATION\('[^']*',[^(]*\(([^)]*)\),#(\d+)\)/g)];
      return coded.walls.map((w) => rels.filter((r) => r[1]!.split(',').includes(`#${w}`)).map((r) => new RegExp(`^#${r[2]}=IFCCLASSIFICATIONREFERENCE\\([^,]*,'([^']*)'`, 'm').exec(text)![1]).join());
    };
    expect(await codes()).toEqual(['Ss_25', 'Ss_25', '', '', '']);
    await put(coded, await look(coded, edited(coded, [[1, 'IfcClassification.Uniclass', 'Ss_20']]), coded.base));
    expect(await codes()).toEqual(['Ss_20', 'Ss_25', '', '', '']);
    await coded.c.undo();
    const g = edited(coded, [[3, 'IfcClassification.Uniclass', 'Ss_20']]).filter((_, i) => i !== 1 && i !== 2);
    g[0]!.push('IfcClassification.Other', 'IfcClassification.Empty');
    g[1]!.push('X_1');
    const r = await look(coded, g, coded.base);
    expect([r.edits.map((e) => [e.id, e.after]), r.place.ignored]).toEqual([[[coded.walls[2], 'Ss_20']], ['IfcClassification.Other']]);
    await put(coded, r);
    expect(await codes()).toEqual(['Ss_25', 'Ss_25', 'Ss_20', '', '']);
  });

  it('뜻이 갈리는 수와, 어느 요소인지 알 수 없는 줄은 넣지 않는다', async () => {
    const csv = (rows: Typed[][]): ArrayBuffer => utf8(rows.map((r) => r.map((x) => `"${String(x ?? '')}"`).join(',')).join('\r\n'));
    const read = async (rows: Typed[][]): Promise<Review> => {
      const sheet = await sheetIn(csv(rows));
      if ('why' in sheet) throw new Error(sheet.why);
      return (await review(s.host, sheet))!;
    };
    const vague = sorted(await read(edited(s, [[1, 'Data.Width', '1,234'], [2, 'Data.Width', '1234.5']])), OFF);
    expect([vague.on.filter((e) => e.after.includes('234')).map((e) => e.id), vague.off.filter((o) => o.why === 'vague').map((o) => o.e.id)]).toEqual([[s.walls[1]], [s.walls[0]]]);
    expect((await look(s, edited(s, [[1, 'GlobalId', null]]), s.base)).bad.map((b) => b.why)).toEqual(['none']);
  });

  it('내보낸 뒤 파일에서 바뀐 값: 손대지 않은 칸은 파일의 것을 두고, 표에서도 고쳤으면 묻는다. 견줄 값이 없는 표면 다른 칸이 모두 고친 것이다', async () => {
    await s.c.edit({ c: 'setProp', targets: [s.walls[0]!, s.walls[1]!], pset: 'Data', prop: 'Mark', value: { type: 'IFCIDENTIFIER', value: '앱' }, scope: 'occurrence' });
    const g = edited(s, [[1, 'Data.Mark', '표']]);
    const [traced, bare] = [await look(s, g, s.base), await look(s, g)];
    expect([traced.newer, traced.edits.map((e) => [e.before, e.after, e.doubts]), traced.traced]).toEqual([1, [['앱', '표', ['stale']]], true]);
    expect([bare.newer, bare.edits.map((e) => [e.before, e.after, e.doubts]), bare.traced]).toEqual([0, [['앱', '표', undefined], ['앱', '0012', undefined]], false]);
    // 엑셀이 0012를 12로 바꾼 칸과 지운 칸: 바뀐 값을 덮기로 했어도, 망가진 값은 따로 고르고 빈 칸은 지우기로 해야 넣는다
    const torn = await look(s, edited(s, [[1, 'Data.Mark', 12], [2, 'Data.Mark', null]]), s.base);
    expect(torn.edits.map((e) => [e.after, e.doubts])).toEqual([['12', ['excel', 'stale']], ['', ['stale']]]);
    const left = (how: Partial<Choice>): string[] => sorted(torn, { ...OFF, ...how }).off.map((o) => o.why);
    expect([left({ stale: true }), left({ excel: true, clear: true }), left({ stale: true, excel: true, clear: true })]).toEqual([['excel', 'blank'], ['stale', 'stale'], []]);
    await s.c.undo();
  });

  it('요소를 줄여 가장 많은 단위가 바뀌어도 수는 머리글에 적힌 단위의 것이다. 대괄호를 지웠으면 내보낼 때의 머리글을 따른다', async () => {
    // 넷째 벽만 남기면 가장 많은 단위는 m이다
    const g = edited(s, [[4, 'Data.Width', 450]]).filter((_, i) => !i || i === 4);
    g[0]![col(g, 'Data.Width')] = 'Data.Width';
    const r = await look(s, g, s.base);
    expect(r.edits.map((e) => [e.before, e.after])).toEqual([['300', '450']]);
    expect(commandOf(r, r.edits, OFF).changes.map((c) => c.value)).toEqual([0.45]);
  });

  it('IFC2X3에서도 갈라 적고, 하나는 있어야 하는 값은 비우지 않는다. 표가 아닌 파일은 까닭을 말한다', async () => {
    const old = await site('IFC2X3');
    const r = await look(old, edited(old, [[1, 'Data.Mark', '9'], [2, 'Data.Status', null]]), old.base);
    const { on } = sorted(r, { ...OFF, clear: true });
    const cmd = commandOf(r, on, { ...OFF, clear: true });
    const sum = await old.c.edit({ c: 'cells', targets: cmd.ids, changes: cmd.changes });
    expect(sum.skipped).toEqual([{ code: 'value.empty', ids: [old.walls[1]] }]);
    const after = await saved(old.c);
    expect(old.walls.slice(0, 3).map((w) => propsIn(after, w)[0])).toEqual(["Data.Mark IFCIDENTIFIER('9')", "Data.Mark IFCIDENTIFIER('0012')", "Data.Mark IFCIDENTIFIER('0012')"]);
    const why = async (b: ArrayBuffer): Promise<unknown> => sheetIn(b).then((x) => ('why' in x ? x.why : x.head));
    expect([await why(excelBook([{ name: 'a', rows: [['이름'], ['x']] }])), await why(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]).buffer), await why(utf8('제목\r\nGlobalId;Data.Mark\r\n1;="0012"\r\n'))]).toEqual(['GlobalId 열이 없습니다. 이 앱에서 저장한 속성 표를 고쳐 넣어 주세요.', '옛 엑셀 파일(.xls)이거나 암호를 건 파일입니다. 엑셀에서 암호 없이 .xlsx로 다시 저장해 주세요.', ['GlobalId', 'Data.Mark']]);
  });
});
