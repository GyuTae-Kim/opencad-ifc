// @vitest-environment jsdom
/** 속성 표의 창(105차 — celldlg.ts): 진짜 모델 워커로 파일을 열고, 문서 메뉴에서 표를 저장하고, 고친 표를 넣어 달라진 칸을 보고 골라 넣은 뒤 한 번에 되돌린다. 셈은 cells.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { CELLS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { cellIfc, cellsIn, excelBook, propsIn, type Typed, unzip } from './cellbook';
import { until } from './fakes';
import { asViewer, client, Seen3d, utf8 } from './house';

let app: IfcApp;
const { text, walls } = cellIfc();
const saves: { name: string; blob: Blob }[] = [];
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => undefined }) }));
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  expect(await app.openFile(new File([text], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});
const all = <T extends HTMLElement>(q: string): T[] => [...document.querySelectorAll<T>(`.cell-dlg ${q}`)];
const button = (label: string): HTMLButtonElement => all<HTMLButtonElement>('button').find((b) => b.textContent === label)!;
const note = (): string => all('.note')[0]?.textContent ?? '';
const told = (): string => all('.told')[0]?.textContent ?? '';
const rows = (): string[] => all('.cell-row').map((r) => r.textContent!);
const open = async (): Promise<void> => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '속성 표 내고 넣기(XLSX·CSV)')!;
  expect(item.title).toBe(CELLS_HINT);
  item.click();
  await until(() => note().includes('저장합니다'));
};
const choose = (body: ArrayBuffer | string, name: string): void => {
  const input = all<HTMLInputElement>('input[type="file"]')[0]!;
  const bytes = typeof body === 'string' ? utf8(body) : body;
  // jsdom의 File에는 arrayBuffer가 없다
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes], name), { arrayBuffer: async () => bytes })], configurable: true });
  input.dispatchEvent(new Event('change'));
};

it('고른 요소와 속성만 표로 저장하고, 고친 표에서 달라진 칸을 보여 준 뒤 골라 넣는다. 되돌리기 한 번이 모두 되돌린다', async () => {
  await open();
  const [where, cls] = all<HTMLSelectElement>('select');
  cls!.value = [...cls!.options].find((o) => o.textContent === 'IfcWall')!.value;
  cls!.dispatchEvent(new Event('change'));
  await until(() => note().startsWith('요소 5개'));
  expect([...where!.options].map((o) => o.textContent)).toEqual(['모든 요소', '화면에 보이는 요소']);
  // 형식의 세트 하나를 껐다 켠다
  expect(all<HTMLDetailsElement>('.cell-sets details').map((d) => d.dataset.of)).toEqual(['기본 속성', 'Data', 'Pset_WallCommon']);
  const before = Number(/속성 (\d+)가지/.exec(note())![1]);
  const set = all<HTMLInputElement>('summary input')[2]!;
  set.click();
  expect(note()).toBe(`요소 5개, 속성 ${before - 2}가지를 저장합니다.`);
  set.click();
  expect(all<HTMLButtonElement>('.dlg-foot button').map((b) => [b.textContent, b.hidden])).toEqual([['표 저장', false], ['넣기', true]]);
  button('표 저장').click();
  await until(() => saves.length === 1);
  expect(saves[0]!.name).toBe('집-properties.xlsx');
  const book = unzip(Buffer.from(await readBytes(saves[0]!.blob)));
  const plain = (x: string): Typed => ((v) => (v === '' ? null : /\|(0|4)$/.test(x) ? Number(v) : v))(x.slice(0, -2));
  const [grid, base] = [1, 3].map((n) => cellsIn(book.get(`xl/worksheets/sheet${n}.xml`)!).map((r) => r.map(plain))) as [Typed[][], Typed[][]];

  const at = (name: string): number => grid[0]!.findIndex((h) => String(h).startsWith(name));
  for (const [row, name, value] of [[1, 'Data.Mark', '0099'], [2, 'Data.Mark', 12], [3, 'Data.Width', '약 200'], [5, 'Pset_WallCommon.FireRating', 'EI 90'], [2, 'Pset_WallCommon.FireRating', 'EI 60']] as const) grid[row]![at(name)] = value;
  button('고친 표 넣기').click();
  choose(excelBook([{ name: '속성', rows: grid }, { name: '_ifc', rows: base, hidden: true }]), '고침.xlsx');
  await until(() => told().includes('달라진 칸은 5개입니다'));
  expect([rows(), button('2칸 넣기').disabled, told().includes('함께 쓰던 세트의 값 1개는')]).toEqual([['W1 · Data.Mark0012 → 0099', 'W2 · Pset_WallCommon.FireRatingEI 30 → EI 60 형식의 값'], false, true]);
  button('넣지 않는 칸 3').click();
  expect(rows()).toEqual(['W2 · Data.Mark0012 → 12 엑셀이 바꾼 것으로 보임', 'W3 · Data.Width200 mm → 약 200 mm 수가 아님', 'W5 · Pset_WallCommon.FireRating빈 칸 → EI 90 속성이 없던 요소']);
  button('넣지 않는 칸을 CSV로 저장').click();
  await until(() => saves.length === 2);
  expect(new TextDecoder().decode(await readBytes(saves[1]!.blob)).split('\r\n')[2]).toBe('4,W3,Data.Width,200,약 200,수가 아님');
  all<HTMLInputElement>('input[data-k="fresh"]')[0]!.click();
  button('넣을 칸 3').click();
  expect(rows()[2]).toBe('W5 · Pset_WallCommon.FireRating빈 칸 → EI 90 새 속성');
  button('3칸 넣기').click();
  await until(() => !document.querySelector('.cell-dlg') && document.body.textContent!.includes('요소 3개의 속성 3칸을 넣었습니다'));
  const saved = async (): Promise<string> => {
    const n = saves.length;
    await app.save();
    expect(saves).toHaveLength(n + 1);
    return new TextDecoder().decode(await readBytes(saves.at(-1)!.blob));
  };
  const after = await saved();
  expect([0, 1, 4].map((i) => propsIn(after, walls[i]!).filter((x) => /Mark|Fire/.test(x)))).toEqual([
    ["Data.Mark IFCIDENTIFIER('0099')", "Pset_WallCommon.FireRating IFCLABEL('EI 30') T"],
    ["Data.Mark IFCIDENTIFIER('0012')", "Pset_WallCommon.FireRating IFCLABEL('EI 60')", "Pset_WallCommon.FireRating IFCLABEL('EI 30') T"],
    ["Data.Mark IFCIDENTIFIER('1-2')", "Pset_WallCommon.FireRating IFCLABEL('EI 90')"],
  ]);
  await app.undo();
  const back = await saved();
  expect(back.slice(back.indexOf('DATA;'))).toBe(text.slice(text.indexOf('DATA;')));
});

it('표가 아닌 파일과 다른 파일의 표는 까닭을 말하고 넣을 수 없다', async () => {
  await open();
  button('고친 표 넣기').click();
  choose('이름,값\r\n벽,1\r\n', 'a.csv');
  await until(() => told().includes('GlobalId 열이 없습니다'));
  choose('GlobalId,Data.Mark\r\n3nosuchelement00000000,1\r\n', 'b.csv');
  await until(() => told().includes('이 파일에 하나도 없습니다'));
  expect(all<HTMLButtonElement>('button.primary').at(-1)!.hidden).toBe(true);
  document.querySelector<HTMLButtonElement>('.cell-dlg .dlg-x')!.click();
  expect(document.querySelector('.cell-dlg')).toBeNull();
});
