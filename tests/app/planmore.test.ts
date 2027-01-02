// @vitest-environment jsdom
/**
 * 화면에서 켜는 천장 설비와 방 안 치수(78차), 덕트의 크기와 높이(79차), 창호표와 번호(80차): 문서 메뉴의 「DXF에 방 안 치수 넣기」·「DXF에 천장 설비 그리기」·「DXF에 덕트·배관 크기와 높이 넣기」와 PDF 창의 칸들, 「창호표 DXF로 저장」·「창호표 PDF로 저장」. 진짜 모델 워커로 손으로 적은 집을 열고 저장한 파일을 다시 읽는다.
 * 재는 셈은 roomdims.test.ts와 ducttags.test.ts, 겉선은 ceiling.test.ts, 종류를 묶는 것은 joinery.test.ts
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { AREAS_HINT, BILL_HINT, CEILING_HINT, CHECKS_HINT, DECK_MARKS_HINT, DECKS_HINT, FRAME_MARKS_HINT, FRAMES_HINT, HOLES_HINT, INSIDE_HINT, INTERIOR_MARKS_HINT, INTERIORS_HINT, JOINERY_HINT, MARKS_HINT, MOLDS_HINT, ROOMS_HINT, SERVICES_HINT, SET_HINT, SIDES_HINT, STAIRS_HINT, TAGS_HINT, WALKS_HINT, WALL_MARKS_HINT, WALLS_HINT } from '../../src/app/hints';
import { CEILING_TIP, CHANGE_LAYERS, PLAN_DXF_EMPTY } from '../../src/app/dxf';
import { ModelClient } from '../../src/app/client';
import { closeMenu } from '../../src/app/menu';
import { keepForms, type SetForm } from '../../src/app/setform';
import { until } from './fakes';
import { asViewer, client, file, Seen3d, type Opts, type Part } from './house';
import { readLayouts } from './layoutread';
import { isText, readBook, readPdf, type PdfPath } from './pdfread';

const DUCT: Part = { g: 6, cls: 'IFCDUCTSEGMENT', at: [1000, 2000, 2500], size: [5000, 400, 300] };
const HOUSE: Part[] = [
  { g: 1, size: [8000, 200, 3000] },
  { g: 2, at: [0, 5800, 0], size: [8000, 200, 3000] },
  { g: 3, at: [0, 200, 0], size: [200, 5600, 3000] },
  { g: 4, at: [7800, 200, 0], size: [200, 5600, 3000] },
  { g: 5, name: '101', cls: 'IFCSPACE', at: [200, 200, 0], size: [7600, 5600, 2800], tail: `'거실',.ELEMENT.,.INTERNAL.,$` },
  DUCT,
  { g: 7, cls: 'IFCLIGHTFIXTURE', at: [2000, 2100, 2300], size: [600, 200, 80] },
];
let saves: { name: string; blob: Blob }[] = [];
let app: IfcApp;
beforeEach(() => {
  saves = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => undefined }) }));
});
afterEach(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const item = (label: string): HTMLButtonElement => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  return [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!;
};
const toasts = (): string[] => [...document.querySelectorAll('.toast-text')].map((t) => t.textContent!);
const text = async (): Promise<string> => new TextDecoder().decode(await readBytes(saves.at(-1)!.blob));
/** 도형이 놓인 도면층들 */
const layers = (dxf: string): string[] => [...new Set([...dxf.slice(dxf.indexOf('ENTITIES')).matchAll(/\r\n +8\r\n([^\r]+)/g)].map((m) => m[1]!))].filter((l) => /DIMS|CLNG/.test(l)).sort();
const save = async (): Promise<string> => {
  const n = saves.length;
  await app.savePlanDxf();
  expect(saves).toHaveLength(n + 1);
  return text();
};

/** 앱을 띄우고 파일을 연 뒤 1층의 「평면」을 켠다 */
const start = (): ((parts: Part[], name: string, opts?: Opts) => Promise<void>) => {
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  return async (parts, name, opts) => {
    expect(await app.openFile(new File([file(parts, opts)], name), name)).toBe(true);
    await until(() => view.ready);
    const row = [...document.querySelectorAll('.plist.storeys .plist-row')].find((x) => x.textContent!.includes('1층'))!;
    [...row.querySelectorAll<HTMLButtonElement>('.chip')].find((b) => b.textContent === '평면')!.click();
  };
};

it('두 항목은 꺼져 있고, 켜면 그것만 더해지고, 끄면 처음과 바이트까지 같다. PDF 창에서도 고르고, 설비만 든 파일에서는 켜 보라고 말한다', async () => {
  const open = start();
  await open(HOUSE, '집.ifc');
  const plain = await save();
  expect([layers(plain), toasts().join().includes('설비'), toasts().join().includes('안쪽')]).toEqual([[], false, false]);

  const [inside, ceiling] = ['DXF에 방 안 치수 넣기', 'DXF에 천장 설비 그리기'];
  expect([inside, ceiling].map((l) => { const b = item(l); return [b.getAttribute('role'), b.getAttribute('aria-checked'), b.title]; })).toEqual([['menuitemcheckbox', 'false', INSIDE_HINT], ['menuitemcheckbox', 'false', CEILING_HINT]]);
  item(inside).click();
  const roomy = await save();
  expect([layers(roomy), toasts().at(-1)]).toEqual([['IfcSpace-DIMS'], '방 1개에 안쪽 치수 2개를 넣었습니다. 도면에 그린 벽면 사이를 잰 값입니다.']);
  expect([...roomy.matchAll(/\r\n +1\r\n(\d{4})\r\n/g)].map((m) => m[1]).sort()).toEqual(['5600', '7600']);
  item(inside).click();
  item(ceiling).click();
  expect([layers(await save()), toasts().at(-1)]).toEqual([['IfcDuctSegment-CLNG', 'IfcLightFixture-CLNG-HIDN'], '절단 높이 위의 설비 2개를 위에서 본 모양으로 그렸습니다. 다른 설비에 가려진 데는 파선입니다.']);
  item(ceiling).click();
  expect(await save()).toBe(plain);
  // 크기와 높이를 켜면 천장 설비도 켜지고, 천장 설비를 끄면 함께 꺼진다
  const tags = 'DXF에 덕트·배관 크기와 높이 넣기';
  const on = (): (string | null)[] => [ceiling, tags].map((l) => item(l).getAttribute('aria-checked'));
  expect([item(tags).title, on()]).toEqual([TAGS_HINT, ['false', 'false']]);
  item(tags).click();
  // 열어 둔 메뉴에서도 두 표시가 함께 바뀐다
  const now = [...document.querySelectorAll('.menu [aria-checked=true]')].map((b) => b.textContent);
  expect([now, on()]).toEqual([[`✓${ceiling}`, `✓${tags}`], ['true', 'true']]);
  const sized = await save();
  expect(layers(sized)).toEqual(['IfcDistributionElement-DIMS', 'IfcDuctSegment-CLNG', 'IfcDuctSegment-DIMS', 'IfcLightFixture-CLNG-HIDN']);
  expect(sized).toContain('\r\n400\\U+00D7300 +2500\r\n');
  expect(toasts().at(-1)).toBe('곧은 덕트와 배관 1곳에 크기와 높이를 적었습니다. 형상의 바깥을 잰 값이고, 높이는 이 층의 바닥에서 밑면까지입니다.');
  item(ceiling).click();
  expect([on(), await save()]).toEqual([['false', 'false'], plain]);

  // PDF 창의 두 칸도 처음에는 꺼져 있다
  item('층 평면 PDF로 저장').click();
  const box = (label: string): HTMLInputElement => [...document.querySelectorAll<HTMLElement>('.sheet-dlg .checks label')].find((l) => l.textContent === label)!.querySelector('input')!;
  const primary = (): HTMLButtonElement | null => document.querySelector('.sheet-dlg button.primary');
  await until(() => primary() && !primary()!.disabled);
  expect([...document.querySelectorAll<HTMLInputElement>('.sheet-dlg .checks input')].map((x) => x.checked)).toEqual([true, false, false, false, false, false, false, false, false, false, false, false]);
  box('방 안 치수 넣기').click();
  box('덕트·배관 크기와 높이 넣기').click();
  expect(box('천장 설비 그리기').checked).toBe(true);
  await until(() => !primary()!.disabled);
  expect(document.querySelector('.sheet-dlg .told')!.textContent).toMatch(/절단 높이 위의 설비 2개를.*방 1개에 안쪽 치수 2개를.*곧은 덕트와 배관 1곳에/);
  primary()!.click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const { marks } = readPdf(await text());
  expect(marks.filter(isText).map((t) => t.text)).toEqual(expect.arrayContaining(['7600', '5600', '8000', '400×300 +2500']));
  // 덕트의 네모는 0.18의 검은 실선, 그 밑의 전등은 0.13의 검은 파선
  const strokes = (width: number, dash: number): number => marks.filter((m): m is PdfPath => !isText(m) && !m.fill && !m.clip && Math.abs(m.width - width) < 1e-6 && m.dash.length === dash && m.gray === 0).length;
  expect([strokes(0.18, 0), strokes(0.13, 2)]).toEqual([1, 1]);

  // 설비만 든 파일
  await open([DUCT], '설비.ifc');
  await app.savePlanDxf();
  await until(() => toasts().includes(CEILING_TIP));
  expect(toasts().slice(-2)).toEqual([PLAN_DXF_EMPTY, CEILING_TIP]);
  item(ceiling).click();
  expect(layers(await save())).toEqual(['IfcDuctSegment-CLNG']);
});

it('창호표를 DXF와 PDF로 저장하고, 같은 번호를 평면에 붙인다. 보고 있는 층 밖의 문도 세고, 문과 창이 없으면 그렇게 말한다', async () => {
  const open = start();
  const tail = (w: number, h: number): string => `$,${h}.,${w}.,$,$,$`;
  const parts: Part[] = [
    { g: 1, size: [8000, 200, 3000], cuts: [{ g: 501, at: [1000, 0, 0], size: [900, 200, 2100] }, { g: 502, at: [3000, 0, 900], size: [1500, 200, 1200] }] },
    { g: 11, cls: 'IFCDOOR', object: '현관', at: [1000, 60, 0], size: [900, 80, 2100], tail: tail(900, 2100) },
    { g: 12, cls: 'IFCWINDOW', object: 'W1500', at: [3000, 60, 900], size: [1500, 80, 1200], tail: tail(1400, 1200) },
    { g: 13, cls: 'IFCDOOR', object: '현관', storey: 2, at: [1000, 60, 0], size: [900, 80, 2100], tail: tail(900, 2100) },
  ];
  await open(parts, '문집.ifc', { rels: [['IFCRELFILLSELEMENT', '@501,@11'], ['IFCRELFILLSELEMENT', '@502,@12']] });
  const words = (dxf: string): string[] => [...dxf.matchAll(/\r\n +1\r\n([^\r]*)\r\n/g)].map((m) => m[1]!.replace(/\\U\+([0-9A-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))));
  expect([item('창호표 DXF로 저장').title, item('창호표 저장(PDF·CSV·XLSX)').disabled]).toEqual([JOINERY_HINT, false]);
  await app.saveBoard('joineryDxf');
  expect([saves.at(-1)!.name, toasts().slice(-3)]).toEqual(['문집-door-window-schedule.dxf', ['창호표 DXF를 저장했습니다.', '문 2종류 2개와 창 1종류 1개를 적었습니다.', '1종류는 파일에 적힌 크기가 형상과 다릅니다. 형상에서 잰 크기를 적고, 적힌 크기를 그 밑에 덧붙였습니다.']]);
  expect(words(await text())).toEqual(expect.arrayContaining(['D1', 'D2', 'W1', '개구부 900×2100', '문틀 바깥 900×2100', '개구부 1500×1200', '파일에 적힌 크기는 1400×1200', '창턱 900', '2층 1']));

  // 평면의 번호는 처음에 꺼져 있다
  const plain = await save();
  const marks = item('DXF에 창호 번호 넣기');
  expect([marks.title, marks.getAttribute('aria-checked'), plain.includes('IDEN')]).toEqual([MARKS_HINT, 'false', false]);
  marks.click();
  expect(words(await save()).filter((w) => /^[DW]\d$/.test(w))).toEqual(['D1', 'W1']);
  expect(toasts().at(-1)).toBe('문과 창 2개에 창호표와 같은 번호를 붙였습니다.');

  // PDF: 한 장에 드는 가장 큰 축척을 고르고, 고른 축척으로 들어가지 않으면 저장하지 못한다
  item('창호표 저장(PDF·CSV·XLSX)').click();
  const primary = (): HTMLButtonElement | null => document.querySelector('.sheet-dlg button.primary');
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  await until(() => primary() && !primary()!.disabled);
  expect(told()).toMatch(/^A3 가로 · 1:20 모두 1장입니다\.문 2종류 2개와 창 1종류 1개를/);
  const [form, paper, way, scale] = [...document.querySelectorAll<HTMLSelectElement>('.sheet-dlg select')];
  const choose = async (el: HTMLSelectElement, v: string): Promise<void> => {
    el.value = v;
    el.dispatchEvent(new Event('change'));
    await until(() => !told().includes('재는 중'));
  };
  // 표에는 용지가 없다(109차)
  await choose(form!, 'csv');
  expect([paper!.closest('label')!.hidden, told()]).toEqual([true, expect.stringMatching(/^종류마다 한 줄과/)]);
  await choose(form!, 'pdf');
  await choose(paper!, 'A4');
  await choose(way!, 'wide');
  await choose(scale!, '10');
  expect([primary()!.disabled, told()]).toEqual([true, expect.stringMatching(/^고른 축척으로는 이 용지에 들어가지 않는 문이나 창이 있습니다\.이 용지에 들어가는 축척: 1:\d0/)]);
  await choose(scale!, '40');
  expect(told()).toMatch(/^A4 가로 · 1:40 모두 1장입니다\./);
  primary()!.click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const pdf = readPdf(await text());
  expect([saves.at(-1)!.name, pdf.marks.filter(isText).map((t) => t.text)]).toEqual(['문집-door-window-schedule.pdf', expect.arrayContaining(['D1', 'D2', 'W1', '1500', '2100', '1:40'])]);

  item('창호표 저장(PDF·CSV·XLSX)').click();
  await until(() => primary() && !primary()!.disabled);
  await choose(document.querySelector<HTMLSelectElement>('.sheet-dlg select')!, 'xlsx');
  primary()!.click();
  await until(() => !document.querySelector('.sheet-dlg'));
  expect([saves.at(-1)!.name, toasts().at(-1)]).toEqual(['문집-door-window-schedule.xlsx', '표를 엑셀 파일로 저장했습니다.']);

  // 문도 창도 없는 파일
  await open([DUCT], '설비.ifc');
  await app.saveBoard('joineryDxf');
  expect(toasts().at(-1)).toBe('문과 창이 없어 창호표를 만들지 않았습니다.');
});

it('방 마감표를 한 창에서 PDF · DXF · CSV로 저장한다. 고른 형식을 기억하고, 방이 없으면 까닭을 말한다(82차)', async () => {
  const open = start();
  await open(HOUSE.map((p) => (p.g === 5 ? { ...p, sets: [['Pset_SpaceCoveringRequirements', [['FloorCovering', "IFCLABEL('강마루')"]]]] as Part['sets'] } : p)), '집.ifc');
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const selects = (): HTMLSelectElement[] => [...document.querySelectorAll<HTMLSelectElement>('.sheet-dlg select')];
  const show = async (): Promise<void> => {
    const it = item('방 마감표 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([ROOMS_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  const write = async (form: string): Promise<string> => {
    selects()[0]!.value = form;
    selects()[0]!.dispatchEvent(new Event('change'));
    await until(() => !primary().disabled);
    primary().click();
    await until(() => !document.querySelector('.sheet-dlg'));
    return text();
  };
  await show();
  expect(told()).toMatch(/^A3 가로 모두 1장입니다\. 방 1개를 적습니다\./);
  const pdf = readPdf(await write('pdf')).marks.filter(isText).map((t) => t.text);
  expect(pdf).toEqual(expect.arrayContaining(['101', '42.56', '26400', '73.92', '-', 'A3']));
  await show();
  const dxf = await write('dxf');
  expect([dxf.includes('IfcSpace-IDEN'), dxf.includes('42.56')]).toEqual([true, true]);
  await show();
  // 용지는 PDF에만 있고, 지난번의 형식이 남아 있다
  expect([selects()[0]!.value, selects().slice(1).map((s) => s.closest('label')!.hidden)]).toEqual(['dxf', [true, true]]);
  const csv = await write('csv');
  expect(csv.split('\r\n')[1]).toMatch(/^방,,1층,101,거실,42\.56,26400,26400,2800,2800,73\.92,73\.92,42\.56,0,,0,,0,0,강마루,/);
  expect([saves.map((s) => s.name), toasts().at(-1)]).toEqual([['pdf', 'dxf', 'csv'].map((x) => `집-room-finish-schedule.${x}`), '방 마감표 CSV를 저장했습니다.']);

  await open([DUCT], '설비.ifc');
  await show();
  expect([told().startsWith('방 요소(IfcSpace)가 없어'), primary().disabled]).toEqual([true, true]);
});

it('벽 종류표를 같은 창에서 PDF · DXF · CSV로 저장하고, 같은 번호를 평면에 붙인다. 벽이 없으면 까닭을 말한다(83차)', async () => {
  const open = start();
  await open(HOUSE, '집.ifc');
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const selects = (): HTMLSelectElement[] => [...document.querySelectorAll<HTMLSelectElement>('.sheet-dlg select')];
  const show = async (): Promise<void> => {
    const it = item('벽 종류표 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([WALLS_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  const write = async (form: string): Promise<string> => {
    selects()[0]!.value = form;
    selects()[0]!.dispatchEvent(new Event('change'));
    await until(() => !primary().disabled);
    primary().click();
    await until(() => !document.querySelector('.sheet-dlg'));
    return text();
  };
  await show();
  expect(told()).toMatch(/^A3 가로 · 1:5 모두 1장입니다\. 벽 1종류 4개를 적습니다\./);
  const pdf = readPdf(await write('pdf')).marks.filter(isText).map((t) => t.text);
  expect(pdf).toEqual(expect.arrayContaining(['WT1', '27200', '81.6', '16.32', '200', '1:5']));
  await show();
  const csv = await write('csv');
  expect(csv.split('\r\n').filter((r) => r.startsWith('층,'))).toEqual(['층,WT1,,200,,,,1층,4,27200,81.6,81.6,16.32,']);
  await show();
  expect([selects()[0]!.value, selects().slice(1).map((s) => s.closest('label')!.hidden)]).toEqual(['csv', [true, true, true]]);
  expect((await write('dxf')).includes('IfcWall-IDEN')).toBe(true);
  expect([saves.map((s) => s.name), toasts().at(-1)]).toEqual([['pdf', 'csv', 'dxf'].map((x) => `집-wall-type-schedule.${x}`), '벽 종류표 DXF를 저장했습니다.']);

  // 평면의 번호는 처음에 꺼져 있고, 이어진 네 벽에 하나다
  const plain = await save();
  const marks = item('DXF에 벽 번호 넣기');
  expect([marks.title, marks.getAttribute('aria-checked'), plain.includes('IfcWall-IDEN')]).toEqual([WALL_MARKS_HINT, 'false', false]);
  marks.click();
  expect([...(await save()).matchAll(/\r\n +1\r\n(WT\d)\r\n/g)]).toHaveLength(1);
  expect(toasts().at(-1)).toBe('벽 번호 1개를 붙였습니다. 벽 종류표와 같은 번호이고, 이어진 같은 종류의 벽에는 하나만 붙습니다.');
  item('DXF에 벽 번호 넣기').click();
  expect(await save()).toBe(plain);

  await open([DUCT], '설비.ifc');
  await show();
  expect([told(), primary().disabled]).toEqual(['벽(IfcWall)이 없어 벽 종류표를 만들 수 없습니다.', true]);
});

it('기둥·보 일람표를 같은 창에서 저장하고, 같은 번호를 평면에 붙인다. 기둥도 보도 없으면 까닭을 말한다(86차)', async () => {
  const open = start();
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const show = async (): Promise<void> => {
    const it = item('기둥·보 일람표 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([FRAMES_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  await open([...HOUSE, { g: 90, storey: 1, cls: 'IFCCOLUMN', at: [3000, 2000, 0], size: [400, 600, 3000] }, { g: 91, storey: 1, cls: 'IFCBEAM', at: [3000, 200, 2500], size: [300, 4000, 500] }], '집.ifc');
  await show();
  expect(told()).toMatch(/^A3 가로 · 1:\d+ 모두 1장입니다\. 기둥 1종류 1개와 보 1종류 1개를 적습니다\./);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  expect(readPdf(await text()).marks.filter(isText).map((t) => t.text)).toEqual(expect.arrayContaining(['C1', '400', '600', 'B1', '300', '500', '4000', '0.72', '0.6']));
  expect([saves.at(-1)!.name, toasts().at(-1)]).toEqual(['집-column-beam-schedule.pdf', '기둥·보 일람표 PDF를 저장했습니다.']);

  const plain = await save();
  const marks = item('DXF에 기둥·보 번호 넣기');
  expect([marks.title, marks.getAttribute('aria-checked'), plain.includes('IfcColumn-IDEN')]).toEqual([FRAME_MARKS_HINT, 'false', false]);
  marks.click();
  expect([...(await save()).matchAll(/\r\n +1\r\n([CB]\d)\r\n/g)].map((m) => m[1])).toEqual(['C1', 'B1']);
  expect(toasts().at(-1)).toBe('기둥과 보 2개에 기둥·보 일람표와 같은 번호를 붙였습니다.');
  item('DXF에 기둥·보 번호 넣기').click();
  expect(await save()).toBe(plain);

  await open([DUCT], '설비.ifc');
  await show();
  expect([told(), primary().disabled]).toEqual(['기둥(IfcColumn)과 보(IfcBeam)가 없어 기둥·보 일람표를 만들 수 없습니다.', true]);
});

it('바닥·지붕·천장 종류표를 같은 창에서 저장하고, 같은 번호를 평면에 적는다. 아무것도 없으면 까닭을 말한다(88차)', async () => {
  const open = start();
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const show = async (): Promise<void> => {
    const it = item('바닥·지붕·천장 종류표 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([DECKS_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  await open([...HOUSE, { g: 90, cls: 'IFCSLAB', at: [0, 0, -200], size: [8000, 6000, 200] }], '집.ifc');
  await show();
  expect(told()).toMatch(/^A3 가로 · 1:5 모두 1장입니다\. 바닥 1종류 1개, 지붕 0종류 0개, 천장 0종류 0개를 적습니다\./);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  expect(readPdf(await text()).marks.filter(isText).map((t) => t.text)).toEqual(expect.arrayContaining(['F1', '200', '48', '9.6']));
  expect([saves.at(-1)!.name, toasts().at(-1)]).toEqual(['집-floor-roof-ceiling-schedule.pdf', '바닥·지붕·천장 종류표 PDF를 저장했습니다.']);

  const plain = await save();
  const marks = item('DXF에 바닥·지붕·천장 번호 넣기');
  expect([marks.title, marks.getAttribute('aria-checked'), plain.includes('IfcSlab-IDEN')]).toEqual([DECK_MARKS_HINT, 'false', false]);
  marks.click();
  expect([...(await save()).matchAll(/\r\n +1\r\n(F\d)\r\n/g)].map((m) => m[1])).toEqual(['F1']);
  expect(toasts().at(-1)).toBe('바닥·지붕·천장 1개에 바닥·지붕·천장 종류표와 같은 번호를 적었습니다. 번호가 놓인 자리가 그 종류입니다.');
  item('DXF에 바닥·지붕·천장 번호 넣기').click();
  expect(await save()).toBe(plain);

  await open([DUCT], '설비.ifc');
  await show();
  expect([told(), primary().disabled]).toEqual(['바닥판(IfcSlab)과 지붕(IfcRoof)과 천장(IfcCovering)이 없어 바닥·지붕·천장 종류표를 만들 수 없습니다.', true]);
});

it('전개도를 같은 창에서 저장하고 방 하나만 고를 수도 있고, 평면에 그 글자를 적는다. 방이 없으면 까닭을 말한다(89차)', async () => {
  const open = start();
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const show = async (): Promise<void> => {
    const it = item('전개도 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([INTERIORS_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  await open([...HOUSE, { g: 95, storey: 2, name: '201', cls: 'IFCSPACE', at: [200, 200, 0], size: [3000, 2000, 2400], tail: `'창고',.ELEMENT.,.INTERNAL.,$` }], '집.ifc');
  await show();
  expect(told()).toMatch(/^A3 (가로|세로) · 1:50 모두 2장입니다\. 방 2개의 벽을 그림 8개로 그립니다\./);
  const rooms = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="그릴 방"]')!;
  expect([...rooms.options].map((x) => x.textContent)).toEqual(['모든 방 2개', '1층 · 모든 방 1개', '2층 · 모든 방 1개', '1층 · 101 거실', '2층 · 201 창고']);
  rooms.selectedIndex = 4;
  rooms.dispatchEvent(new Event('change'));
  await until(() => told().includes('방 1개의 벽을 그림 4개로'));
  await until(() => !primary().disabled);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const words = readPdf(await text()).marks.filter(isText).map((t) => t.text);
  expect([words.filter((t) => /^\d{4}$/.test(t)).sort(), words.filter((t) => /^[A-Z]$/.test(t)), words.filter((t) => t.startsWith('201 ')).length]).toEqual([['2000', '2000', '2400', '2400', '2400', '2400', '3000', '3000'], ['A', 'B', 'C', 'D'], 4]);
  expect([saves.at(-1)!.name, toasts().at(-1)]).toEqual(['집-interior-elevations.pdf', '전개도 PDF를 저장했습니다.']);

  const plain = await save();
  const marks = item('DXF에 전개도 표시 넣기');
  expect([marks.title, marks.getAttribute('aria-checked')]).toEqual([INTERIOR_MARKS_HINT, 'false']);
  marks.click();
  expect([...(await save()).matchAll(/\r\n +1\r\n([A-Z])\r\n/g)].map((m) => m[1])).toEqual(['A', 'B', 'C', 'D']);
  expect(toasts().at(-1)).toBe('방의 벽 4곳에 전개도의 글자를 적었습니다. 표시의 뾰족한 쪽이 그 그림이 보는 벽입니다.');
  item('DXF에 전개도 표시 넣기').click();
  expect(await save()).toBe(plain);

  await open([DUCT], '설비.ifc');
  await show();
  expect([told(), primary().disabled]).toEqual(['방 요소(IfcSpace)가 없거나 방에 형상이 없어 전개도를 만들 수 없습니다.', true]);
});

it('넓이의 표를 같은 창에서 저장하고, 방에 붙인 묶음을 다시 열어도 기억한다. 잴 층이 없으면 까닭을 말한다(91차)', async () => {
  localStorage.clear();
  const open = start();
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const button = (label: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === label)!;
  const show = async (): Promise<void> => {
    const it = item('넓이 표 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([AREAS_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  await open([...HOUSE, { g: 95, name: '102', cls: 'IFCSPACE', at: [9000, 0, 0], size: [3000, 2000, 2400], tail: `'창고',.ELEMENT.,.INTERNAL.,$` }], '집.ifc');
  await show();
  expect(told()).toMatch(/^A3 (가로|세로) · 1:100 모두 1장입니다\. 층 1개의 넓이를 세 기준으로 적습니다\.1개 층은 바닥판이 없어 뚫린 데를 찾지 못했습니다\.1개 층에는 재는 선 밖에 있는 방이 있습니다\./);
  const rows = (): string[] => [...document.querySelectorAll('.sheet-dlg .groups .leaf-list label')].map((l) => l.textContent!.trim());
  expect(rows()).toEqual(['101 · 거실 42.56 m²', '102 · 창고 6 m²']);
  // 방을 찾아 모두 고르고, 이름을 쓰고 Enter
  const type = (label: string, value: string): HTMLInputElement => ((el) => ((el.value = value), el.dispatchEvent(new Event('input')), el))(document.querySelector<HTMLInputElement>(`.sheet-dlg input[aria-label="${label}"]`)!);
  type('방 찾기', '거실');
  [...document.querySelectorAll<HTMLElement>('.sheet-dlg .groups > .acts label')][0]!.querySelector('input')!.click();
  type('묶음의 이름', '전용').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
  await until(() => !button('저장').disabled);
  expect([rows(), button('고른 방에 붙이기').disabled]).toEqual([['101 · 거실 42.56 m² 전용', '102 · 창고 6 m²'], true]);
  const form = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  form.value = 'csv';
  form.dispatchEvent(new Event('change'));
  await until(() => !button('저장').disabled);
  button('저장').click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const lines = (await text()).split(/\r?\n/);
  expect([lines.find((l) => l.startsWith('층,'))!.split(',').slice(2, 6), lines.filter((l) => l.startsWith('묶음,')).map((l) => l.split(',').slice(16, 19))]).toEqual([['1층', '48', '45.24', '42.56'], [['1', '42.56', '전용'], ['1', '6', '묶지 않은 방']]]);
  expect([saves.at(-1)!.name, toasts().at(-1)]).toEqual(['집-floor-areas.csv', '넓이 표 CSV를 저장했습니다.']);

  await open([...HOUSE], '집.ifc');
  await show();
  expect(rows()).toEqual(['101 · 거실 42.56 m² 전용']);
  button('닫기').click();
  await open([DUCT], '설비.ifc');
  await show();
  expect([told(), button('저장').disabled]).toEqual(['벽이나 바닥판이나 방이 든 층이 없어 넓이 표를 만들 수 없습니다.', true]);
});

it('계단 상세도를 같은 창에서 저장하고, 넣은 한계를 벗어난 것을 말하고 다시 열어도 기억한다. 계단이 없으면 까닭을 말한다(92차)', async () => {
  localStorage.clear();
  const open = start();
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const button = (label: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === label)!;
  const limits = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.sheet-dlg .groups input')];
  const show = async (): Promise<void> => {
    const it = item('계단 상세도 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([STAIRS_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  // 단 넷: 첫 단이 계단의 제 형상이고 나머지는 부품이다. 바닥판이 없어 첫 단은 층의 높이에서 센다
  const steps = [0, 1, 2, 3].map((i): Part => ({ g: 200 + i, name: i ? `단 ${i}` : '현관 계단', cls: i ? 'IFCSTAIRFLIGHT' : 'IFCSTAIR', at: [1000 + i * 280, 1000, 0], size: [280, 1000, 175 * (i + 1)], tail: i ? '$,$,$,$,$,$' : '$,$' }));
  await open([...HOUSE, ...steps], '집.ifc', { rels: [['IFCRELAGGREGATES', '@200,(@201,@202,@203)']] });
  await show();
  expect(told()).toMatch(/^A3 (가로|세로) · 1:20 모두 1장입니다\. 계단 1개를 그립니다\.1개는 아래나 위의 바닥을 찾지 못해 첫 단이나 마지막 단의 높이를 적지 않았습니다\./);
  const put = (i: number, value: string): void => void ((el) => ((el.value = value), el.dispatchEvent(new Event('change'))))(limits()[i]!);
  put(1, '스물');
  expect([limits()[1]!.getAttribute('aria-invalid'), limits().length]).toEqual(['true', 5]);
  put(1, '');
  // 쓰는 동안에도 댄다: 칸을 떠날 때 다시 재지 않아 「저장」이 꺼지지 않는다
  limits()[0]!.value = '170';
  limits()[0]!.dispatchEvent(new Event('input'));
  await until(() => told().includes('1개는 넣은 한계를 벗어났습니다.') && !button('저장').disabled);
  limits()[0]!.dispatchEvent(new Event('change'));
  expect(button('저장').disabled).toBe(false);
  const form = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  form.value = 'csv';
  form.dispatchEvent(new Event('change'));
  await until(() => !button('저장').disabled);
  button('저장').click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const [, row] = (await text()).split(/\r?\n/);
  expect([row!.split(',').slice(0, 11), row!.includes('한계를 벗어남(단 높이 최대 170): 175, 4곳')]).toEqual([['계단', 'ST1', '현관 계단', '1층', '곧은 계단', '', '4', '175', '175', '280', '280'], true]);
  expect([saves.at(-1)!.name, toasts().at(-1)]).toEqual(['집-stair-details.csv', '계단 상세도 CSV를 저장했습니다.']);

  await open([DUCT], '설비.ifc');
  await show();
  expect([told(), button('저장').disabled]).toEqual(['계단(IfcStair · IfcStairFlight)이나 경사로(IfcRamp · IfcRampFlight)가 없어 계단 상세도를 만들 수 없습니다.', true]);
  expect(JSON.parse(localStorage.getItem('opencad-ifc.stairlimits')!)).toEqual({ rise: 0.17 });
});

it('물량 내역서를 같은 창에서 저장하고, 단가를 넣으면 금액을 셈해 다시 열어도 기억한다. 재료를 누르면 그 요소만 보인다(93차)', async () => {
  localStorage.clear();
  const open = start();
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const button = (label: string, box: ParentNode = document.querySelector('.sheet-dlg')!): HTMLButtonElement => [...box.querySelectorAll('button')].find((b) => b.textContent === label)!;
  const priced = (name: string): HTMLElement => [...document.querySelectorAll<HTMLElement>('.sheet-dlg .priced:not(.heads)')].find((x) => x.querySelector('.ftext')!.textContent === name)!;
  const show = async (): Promise<void> => {
    const it = item('물량 내역서 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([BILL_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  await open(HOUSE.map((p) => (p.cls || p.g > 2 ? p : { ...p, material: 'Brick' })), '집.ifc');
  await show();
  expect(told()).toMatch(/^A3 (가로|세로) 모두 1장입니다\. 재료 2가지를 적습니다\.재료로 세지 않은 설비와 가구: IfcDuctSegment ×1 · IfcLightFixture ×1/);
  const brick = priced('Brick');
  const [price, waste] = [...brick.querySelectorAll('input')] as [HTMLInputElement, HTMLInputElement];
  const by = brick.querySelector('select')!;
  expect([[...by.options].map((x) => x.textContent), priced('재료 모름').querySelectorAll('option').length]).toEqual([['부피 (m³): 9.6', '넓이 (m²): 48', '무게 (kg): -', '무게 (t): -'], 2]);
  const type = (el: HTMLInputElement, v: string): void => void ((el.value = v), el.dispatchEvent(new Event('input')), el.dispatchEvent(new Event('change')));
  type(waste, '-200');
  expect([waste.getAttribute('aria-invalid'), document.querySelector('.sheet-dlg .price-list + .note')!.textContent, localStorage.getItem('opencad-ifc.prices')]).toEqual(['true', '-100 이상으로 넣어 주세요', null]);
  by.value = 'area';
  type(price, '1000');
  type(waste, '5');
  await until(() => told().includes('금액 합계는 50,400입니다.') && !button('저장').disabled);
  expect([price.hasAttribute('aria-invalid'), told().includes('단가를 넣지 않은 재료 1가지는 합계에 넣지 않았습니다.')]).toEqual([false, true]);
  const form = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  form.value = 'csv';
  form.dispatchEvent(new Event('change'));
  await until(() => !button('저장').disabled);
  button('저장').click();
  await until(() => !document.querySelector('.sheet-dlg'));
  expect([(await text()).split(/\r?\n/).filter((l) => /^(재료,Brick,넓이|금액)/.test(l)), saves.at(-1)!.name, toasts().at(-1)]).toEqual([['재료,Brick,넓이,m²,48,,,WT1 48,5,50.4,1000,50400,,m²,,,', '금액 합계,,,,,,,,,,,50400,값 없음 1가지는 넣지 않음'], '집-quantity-takeoff.csv', '물량 내역서 CSV를 저장했습니다.']);
  // 다시 열면 넣은 단가가 있고, 재료를 누르면 창을 닫고 그 벽 둘만 보인다
  await show();
  expect([...priced('Brick').querySelectorAll('input')].map((x) => x.value)).toEqual(['1000', '5', '', '']);
  // 밀도를 넣으면 무게에 매길 수 있다(99차): 9.6 m³ × 1900 = 18.24 t
  const cells = (): HTMLInputElement[] => [...priced('Brick').querySelectorAll('input')];
  const note = (): string => document.querySelector('.sheet-dlg .price-list + .note')!.textContent!;
  type(cells()[2]!, '1.9');
  expect(note()).toBe('kg/m³로 읽었습니다. g/cm³로 적은 것이면 1900을 넣어 주세요.');
  type(cells()[2]!, '1900');
  type(cells()[3]!, '조적');
  const unit = priced('Brick').querySelector('select')!;
  expect([...unit.options].map((x) => x.textContent)).toEqual(['부피 (m³): 9.6', '넓이 (m²): 48', '무게 (kg): 18240', '무게 (t): 18.24']);
  unit.value = 'weight t';
  unit.dispatchEvent(new Event('change'));
  const pick = (label: string, v: string): void => ((el) => void ((el.value = v), el.dispatchEvent(new Event('change'))))(document.querySelector<HTMLSelectElement>(`.sheet-dlg select[aria-label="${label}"]`)!);
  pick('화폐', '₩');
  pick('소수 자릿수', '0');
  const vat = [...document.querySelectorAll('.sheet-dlg label.field')].find((l) => l.textContent!.startsWith('부가세율'))!.querySelector('input')!;
  type(vat, '10');
  // 18.24 × 1.05 = 19.152 t
  await until(() => told().includes('금액 합계는 ₩19,152이고, 경비와 부가세를 더하면 ₩21,067입니다.') && !button('저장').disabled);
  expect(JSON.parse(localStorage.getItem('opencad-ifc.prices')!)).toEqual({ prices: [['["stuff","Brick"]', 'weight', 1000, 5, { per: ['t', 1000], density: 1900, trade: '조적' }]], floors: false, cash: { sign: '₩', digits: 0, vat: 10 } });
  // 장부의 CSV를 가져온다: 값이 다르면 묻는다
  const swap = (): string => document.querySelector('.sheet-dlg .groups > .acts + .note')!.textContent!;
  const give = async (csv: string): Promise<void> => {
    const input = document.querySelector<HTMLInputElement>('.sheet-dlg input[type="file"][accept^=".csv"]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [{ name: '단가.csv', arrayBuffer: async () => new TextEncoder().encode(csv).buffer }] });
    input.dispatchEvent(new Event('change'));
  };
  await give('재료,단가,단가의 단위\nBrick,7,m3\nSand,3,m3\n?,x,m3');
  await until(() => !!button('없던 것만 넣기'));
  button('없던 것만 넣기').click();
  expect([swap(), cells()[0]!.value]).toEqual(['장부에 1가지를 넣었습니다. 값이 다른 1가지는 그대로 두었습니다. 읽지 못한 줄 1개는 넣지 않았습니다. 4째 줄: 수를 읽지 못함', '1000']);
  await give('이름\n1');
  await until(() => swap().startsWith('재료의 장부로 읽을 수 없는 파일입니다.'));
  button('모형에서 보기', priced('Brick')).click();
  expect([document.querySelector('.sheet-dlg'), document.body.textContent!.includes('격리: 물량 내역서')]).toEqual([null, true]);

  // 이름이 비슷한 재료는 묻고, 같다고 하면 그 줄을 함께 쓴다
  localStorage.setItem('opencad-ifc.prices', JSON.stringify({ prices: [['["stuff","bricks"]', 'area', 10, 0]], floors: false }));
  await show();
  expect([document.querySelector('.sheet-dlg .ask')!.textContent, cells()[0]!.value]).toEqual(['Brick장부에는bricks같은 재료다른 재료', '']);
  button('같은 재료').click();
  await until(() => told().includes('금액 합계는 480입니다.'));
  expect([document.querySelector('.sheet-dlg .ask'), cells()[0]!.value, priced('Brick').querySelector('.linked')!.textContent]).toEqual([null, '10', '장부의 이 재료와 같은 줄을 씁니다: bricks 따로 넣기']);
  button('따로 넣기').click();
  expect([cells()[0]!.value, document.querySelector('.sheet-dlg .ask')]).toEqual(['', null]);

  // 이 파일에 없는 재료의 줄도 펼쳐서 찾고 고치고 지운다(100차)
  button('닫기').click();
  const key = (name: string): string => JSON.stringify(['stuff', name]);
  localStorage.setItem('opencad-ifc.prices', JSON.stringify({ prices: [[key('Brick'), 'area', 10, 0], [key('모래 10'), 'volume', 3, 0, { density: 1600 }], [key('모래 2'), 'area', 5, 0], ['["joinery","여닫이",true,900,2100]', 'count', 7, 0]], floors: false, alias: [[key('자갈'), key('모래 2')]] }));
  await show();
  const away = document.querySelector<HTMLDetailsElement>('.sheet-dlg .away')!;
  const names = (): string[] => [...away.querySelectorAll('li .ftext')].map((x) => x.textContent!);
  const kept = (): Record<string, unknown> => Object.fromEntries((JSON.parse(localStorage.getItem('opencad-ifc.prices')!) as { prices: [string, ...unknown[]][] }).prices.map(([k, ...v]) => [k, v]));
  expect([away.querySelector('summary')!.textContent, names()]).toEqual(['이 파일에 없는 재료 3가지 보기', []]);
  away.open = true;
  away.dispatchEvent(new Event('toggle'));
  const sand = priced('모래 10');
  const [cost, , heavy] = [...sand.querySelectorAll('input')] as HTMLInputElement[];
  // 이 파일의 재료가 아니라 단위를 모두 고를 수 있고, 문과 창에는 밀도가 없다
  expect([names(), cost!.value, heavy!.value, sand.querySelector('select')!.value, sand.querySelectorAll('option').length, priced('여닫이').querySelectorAll('input')[2]!.disabled]).toEqual([['모래 2', '모래 10', '여닫이'], '3', '1600', 'volume', 12, true]);
  sand.querySelector('select')!.value = 'weight t';
  type(cost!, '45');
  expect([kept()[key('모래 10')], names().length]).toEqual([['weight', 45, 0, { per: ['t', 1000], density: 1600 }], 3]);
  button('지우기', priced('모래 2')).click();
  expect([names(), key('모래 2') in kept(), localStorage.getItem('opencad-ifc.prices')!.includes('자갈'), document.activeElement!.closest('li')!.querySelector('.ftext')!.textContent]).toEqual([['모래 10', '여닫이'], false, false, '모래 10']);
  button('되돌리기').click();
  const search = away.querySelector<HTMLInputElement>('input[type="search"]')!;
  expect([names(), kept()[key('모래 2')], localStorage.getItem('opencad-ifc.prices')!.includes('자갈'), document.activeElement === search]).toEqual([['모래 2', '모래 10', '여닫이'], ['area', 5, 0], true, true]);
  search.value = '１０';
  search.dispatchEvent(new Event('input'));
  expect([names(), away.querySelector('summary')!.textContent]).toEqual([['모래 10'], '이 파일에 없는 재료 3가지 보기']);
});

it('설비 물량표를 같은 창에서 저장하고, 품목을 누르면 그 요소만 보인다. 설비가 없으면 까닭을 말한다(94차)', async () => {
  localStorage.clear();
  const open = start();
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const button = (label: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === label)!;
  const show = async (): Promise<void> => {
    const it = item('설비 물량표 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([SERVICES_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  await open(HOUSE, '집.ifc');
  await show();
  expect(told()).toMatch(/^A3 (가로|세로) 모두 1장입니다\. 설비 2개를 품목 2가지로 적습니다\.계통이 적히지 않은 것은 2개입니다\. 「계통 없음」으로 적었습니다\.포트가 적혀 있지 않아/);
  const form = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  form.value = 'csv';
  form.dispatchEvent(new Event('change'));
  await until(() => !button('저장').disabled);
  button('저장').click();
  await until(() => !document.querySelector('.sheet-dlg'));
  // 5 m × 2(0.4 + 0.3)
  expect([(await text()).split(/\r?\n/).filter((l) => /^(덕트|밸브)/.test(l)).map((l) => l.split(',').slice(1, 5).join()), saves.at(-1)!.name, toasts().at(-1)]).toEqual([['재료 모름 · 400×300,길이,m,5', '재료 모름 · 400×300,겉넓이,m²,7'], '집-services.csv', '설비 물량표 CSV를 저장했습니다.']);
  await show();
  button('모형에서 보기').click();
  expect([document.querySelector('.sheet-dlg'), document.body.textContent!.includes('격리: 설비 물량표')]).toEqual([null, true]);
  await open([HOUSE[0]!], '벽.ifc');
  await show();
  expect([told(), button('저장').disabled]).toEqual(['배관, 덕트, 전선관, 기구가 없어 설비 물량표를 만들 수 없습니다.', true]);
});

it('층과 표를 골라 한 PDF로 묶는다. 번호는 처음부터 켜져 있고, 몇 장인지 먼저 말하고, 고른 것은 층 평면의 창과 따로 기억한다(84차)', async () => {
  const open = start();
  await open(HOUSE, '집.ifc');
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const lists = (): string[][] => [...document.querySelectorAll('.sheet-dlg .leaf-list')].map((l) => [...l.querySelectorAll('label')].map((x) => `${x.querySelector('input')!.checked ? '*' : ''}${x.querySelector('span')!.textContent}`));
  const tick = (label: string): HTMLInputElement => [...document.querySelectorAll('.sheet-dlg label.inline')].find((l) => l.querySelector('span')?.textContent === label)!.querySelector('input')!;
  const show = async (label: string): Promise<void> => {
    item(label).click();
    await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  };
  expect(item('도면 묶음 저장(PDF·DXF)').title).toBe(SET_HINT);
  await show('도면 묶음 저장(PDF·DXF)');
  expect([lists(), tick('창호 번호 넣기').checked, tick('벽 번호 넣기').checked]).toEqual([[['*1층', '*2층', '*앞쪽 입면도', '*오른쪽 입면도', '*뒤쪽 입면도', '*왼쪽 입면도'], ['전개도', '구멍 도면', '계단 상세도', '*창호표', '*방 마감표', '*벽 종류표', '*기둥·보 일람표', '*바닥·지붕·천장 종류표', '넓이 표', '물량 내역서', '설비 물량표', '나가는 길', '설계 점검표', '거푸집 넓이표', '공정표', '현장 점검표', '열관류율 표', '방화구획도', '열손실 표', '천장도', '벽 나눔도', '기성 내역서', '준공 인수인계 장부', '해와 그늘', '결로 보기', '물매와 고이는 자리', '떨어질 수 있는 가장자리', '바퀴로 갈 수 있는 길', '방마다의 결로', '방과 방 사이의 소리', '배수관의 물매', '비워 둘 자리', '닿는 범위', '설비를 꺼내 갈 길', '덕트의 바람 빠르기와 압력', '방마다 창의 넓이', '덕트·배관 행거', '양중 검토', '콘크리트를 치는 구획', '비계의 물량과 자리', '터파기와 되메우기', '차가 들어가 도는 길', '주차 칸마다 댈 수 있는지'], ['달라진 곳에 구름과 번호 두르기', '달라진 도면과 표만 넣기']], true, true]);
  // 2층에는 그릴 것이 없고, 문과 창이 없다
  expect(told()).toMatch(/^A3 가로 · 1:30 모두 8장입니다: 도면 목록 1장, 도면 5장, 표 2장\.문과 창이 없어 창호표를 만들지 않았습니다\.기둥\(IfcColumn\)과 보\(IfcBeam\)가 없어 기둥·보 일람표를 만들 수 없습니다\.바닥판\(IfcSlab\)과 지붕\(IfcRoof\)과 천장\(IfcCovering\)이 없어 바닥·지붕·천장 종류표를 만들 수 없습니다\.표는 파일의 모든 층을 셉니다\. 이 묶음에 평면이 없는 층: 2층그릴 것이 없어 뺀 도면: 2층/);
  expect(told()).toContain('파일에 북쪽이 적혀 있지 않아 앞 · 오른쪽 · 뒤 · 왼쪽으로 이름을 지었습니다.');
  for (const l of ['방 마감표', '앞쪽 입면도', '뒤쪽 입면도', '왼쪽 입면도']) tick(l).click();
  await until(() => told().includes('모두 4장입니다'));
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const { names, pages } = readBook(await text());
  expect([saves.at(-1)!.name, names, pages[0]!.links.map((l) => l.to), toasts().at(-1)]).toEqual(['집-drawing-set.pdf', ['A-001 도면 목록', 'A-101 1층', 'A-202 오른쪽 입면도', 'A-603 벽 종류표'], [1, 2, 3], '4장짜리 PDF를 저장했습니다(A3 가로, 1:30).']);

  // DXF를 고르면 쪽마다 배치 하나인 파일이다(87차). 고른 용지는 그대로고, 고른 형식을 기억한다
  const form = (): HTMLSelectElement => document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  const about = (): boolean => [...document.querySelectorAll<HTMLElement>('.sheet-dlg .hint')].some((e) => !e.hidden && e.textContent!.includes('모형 공간에는 모든 도면이 실제 크기로'));
  await show('도면 묶음 저장(PDF·DXF)');
  expect([form().value, about()]).toEqual(['pdf', false]);
  for (const l of ['방 마감표', '앞쪽 입면도', '뒤쪽 입면도', '왼쪽 입면도']) tick(l).click();
  form().value = 'dxf';
  form().dispatchEvent(new Event('change'));
  await until(() => told().includes('모두 4장입니다') && !primary().disabled);
  expect(about()).toBe(true);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  expect([saves.at(-1)!.name, readLayouts(await text()).layouts.map((l) => l.name), toasts().at(-1)]).toEqual(['집-drawing-set.dxf', names, '배치 4개가 든 DXF를 저장했습니다(A3 가로, 1:30).']);

  // 층 평면의 창은 전처럼 번호가 꺼져 있다. 아무것도 고르지 않으면 저장하지 못한다
  await show('층 평면 PDF로 저장');
  expect([lists().length, tick('벽 번호 넣기').checked]).toEqual([2, false]);
  document.querySelector<HTMLButtonElement>('.sheet-dlg button:not(.primary):not(.mini)')!.click();
  await show('도면 묶음 저장(PDF·DXF)');
  expect(form().value).toBe('dxf');
  for (const l of ['창호표', '방 마감표', '벽 종류표', '기둥·보 일람표', '바닥·지붕·천장 종류표']) tick(l).click();
  [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg .mini')].find((b) => b.textContent === '모두 빼기')!.click();
  expect([told(), primary().disabled]).toEqual(['저장할 도면을 하나 이상 고르세요.', true]);
});

it('도면 묶음에서 앞 판을 고르면 구름의 수를 말하고, 달라진 것만 넣거나 목록을 CSV로 저장한다. 다른 모형이면 까닭을 말한다(90차)', async () => {
  const open = start();
  await open(HOUSE.map((p) => (p === DUCT ? { ...p, at: [1000, 2600, 2500] } : p.g === 5 ? { ...p, tail: `'가족실',.ELEMENT.,.INTERNAL.,$` } : p)), '집.ifc');
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const tick = (label: string): HTMLInputElement => [...document.querySelectorAll('.sheet-dlg label.inline')].find((l) => l.querySelector('span')?.textContent === label)!.querySelector('input')!;
  const form = (): HTMLSelectElement => document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  const csv = (): HTMLOptionElement => form().querySelector('option[value="csv"]')!;
  const choose = async (parts: Part[], name: string): Promise<void> => {
    const input = document.querySelector<HTMLInputElement>('.sheet-dlg input[type="file"][accept*=".ifc"]')!;
    Object.defineProperty(input, 'files', { value: [new File([file(parts)], name)], configurable: true });
    input.dispatchEvent(new Event('change'));
  };
  item('도면 묶음 저장(PDF·DXF)').click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  expect([tick('달라진 곳에 구름과 번호 두르기').checked, tick('달라진 도면과 표만 넣기').disabled, csv().disabled, told().includes('앞 판')]).toEqual([false, true, true, false]);
  // 앞 판을 고르지 않고 켜면 고르는 창이 열리고, 고르기 전에는 켜지지 않는다
  const asked = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    if (this.type !== 'file') Reflect.apply(HTMLElement.prototype.click, this, []);
  });
  tick('달라진 곳에 구름과 번호 두르기').checked = true;
  tick('달라진 곳에 구름과 번호 두르기').dispatchEvent(new Event('change'));
  expect([tick('달라진 곳에 구름과 번호 두르기').checked, asked.mock.contexts.some((c) => (c as HTMLInputElement).type === 'file')]).toEqual([false, true]);
  await choose([{ g: 77, cls: 'IFCBEAM', size: [500, 100, 100] }], '남의 집.ifc');
  await until(() => told().includes('같은 요소를 거의 찾지 못했습니다'));
  expect(primary().disabled).toBe(true);
  await choose(HOUSE, '앞.ifc');
  await until(() => !primary().disabled);
  // 방 이름이 달라진 평면과 마감표
  expect([told().match(/앞 판과 달라진 (\d+)곳에 구름을 둘렀습니다\. 바뀐 곳의 목록 1장을 함께 넣습니다\./)?.[1], tick('달라진 곳에 구름과 번호 두르기').checked, csv().disabled]).toEqual(['2', true, false]);
  tick('달라진 도면과 표만 넣기').click();
  await until(() => told().includes('앞 판과 같은 도면 4장은 넣지 않았습니다.') && !primary().disabled);
  expect(told()).toContain('모두 4장입니다: 도면 목록 1장, 도면 1장, 표 1장.');
  const dropped = vi.spyOn(ModelClient.prototype, 'dispose');
  form().value = 'csv';
  form().dispatchEvent(new Event('change'));
  await until(() => !primary().disabled);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  // 창을 닫으면 앞 판의 워커를 버린다
  expect(dropped).toHaveBeenCalledTimes(1);
  const rows = (await text()).replace('\ufeff', '').trim().split('\r\n');
  expect([saves.at(-1)!.name, toasts().at(-1), rows[0], rows.length > 3, rows.at(-1)!.startsWith(',(도면에 보이지 않음),IfcDuctSegment')]).toEqual(['집-changes.csv', '바뀐 곳의 목록을 CSV로 저장했습니다.', '번호,도면,달라진 것,어떻게 달라졌는지', true, true]);
  // 다음에 창을 열면 PDF이고, 구름은 꺼져 있다
  item('도면 묶음 저장(PDF·DXF)').click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  expect([form().value, tick('달라진 곳에 구름과 번호 두르기').checked]).toEqual(['pdf', false]);
});

it('입면도의 창에서 방향을 골라 한 DXF나 여러 장의 PDF로 저장한다. DXF에는 용지와 축척이 없고, 고른 형식을 기억한다', async () => {
  const open = start();
  await open(HOUSE, '집.ifc');
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const labels = (): string[] => [...document.querySelectorAll<HTMLElement>('.sheet-dlg label')].filter((l) => !l.hidden).map((l) => `${l.querySelector('input')?.checked ? '*' : ''}${l.querySelector('span')!.textContent}`);
  const form = (): HTMLSelectElement => document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  const show = async (): Promise<void> => {
    const it = item('입면도 저장(PDF·DXF·XLSX)');
    expect([it.title, it.disabled]).toEqual([SIDES_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  };
  const write = async (): Promise<string> => {
    primary().click();
    await until(() => !document.querySelector('.sheet-dlg'));
    return text();
  };
  await show();
  expect(labels()).toEqual(['*앞쪽 입면도', '*오른쪽 입면도', '*뒤쪽 입면도', '*왼쪽 입면도', '달라진 곳에 구름과 번호 두르기', '달라진 도면만 넣기', '파일 형식', '용지', '방향', '축척', '*치수 넣기', '*창호 번호 넣기', '재료의 해치 넣기']);
  expect(told()).toMatch(/^A3 가로 · 1:30 모두 4장입니다\. 축척은 모든 장이 같습니다\.파일에 북쪽이 적혀 있지 않아/);
  form().value = 'dxf';
  form().dispatchEvent(new Event('change'));
  await until(() => told().startsWith('입면도 4장을 한 DXF에'));
  expect([labels().slice(6), document.querySelector('.sheet-dlg legend')!.textContent, document.querySelector<HTMLElement>('.sheet-dlg p.hint')!.hidden]).toEqual([['파일 형식', '*치수 넣기', '*창호 번호 넣기', '재료의 해치 넣기'], '저장할 방향', true]);
  const dxf = await write();
  expect([saves.at(-1)!.name, dxf.match(/\\U\+C785\\U\+BA74\\U\+B3C4\r\n/g)?.length, toasts().at(-1)]).toEqual(['집-elevations.dxf', 4, '입면도 4장을 DXF로 저장했습니다.']);

  await show();
  expect(form().value).toBe('dxf');
  for (const l of [...document.querySelectorAll<HTMLElement>('.sheet-dlg .leaf-list label')].slice(1)) l.querySelector('input')!.click();
  await until(() => told().startsWith('입면도를 모형의 좌표 그대로'));
  form().value = 'pdf';
  form().dispatchEvent(new Event('change'));
  await until(() => told().startsWith('A3') && !primary().disabled);
  const page = readPdf(await write());
  expect([saves.at(-1)!.name, page.title, page.marks.filter(isText).some((t) => t.text.endsWith('±0'))]).toEqual(['집-elevation-front.pdf', '집.ifc - 앞쪽 입면도', true]);

  // 층의 높이와 문과 창의 표(109차): 용지가 없고, 번호를 켜지 않아도 센다
  await show();
  form().value = 'xlsx';
  form().dispatchEvent(new Event('change'));
  await until(() => told().startsWith('층의 높이와, 입면도마다') && !primary().disabled);
  await write();
  expect([saves.at(-1)!.name, toasts().at(-1)]).toEqual(['집-elevations.xlsx', '표를 엑셀 파일로 저장했습니다.']);
});

it('나가는 길을 창에서 셈하고, 한계와 나가는 문을 고르면 다시 셈하고, 방을 누르면 화면에 길을 그린다(96차)', async () => {
  localStorage.clear();
  const open = start();
  // 남쪽에 바깥 문 하나(창호표 번호가 붙는다)와 방 하나
  const door: Part = { g: 20, name: '현관', cls: 'IFCDOOR', object: '현관문', at: [1000, 60, 0], size: [900, 80, 2100], tail: '$,2100.,900.,$,.SINGLE_SWING_LEFT.,$' };
  await open([{ ...HOUSE[0]!, cuts: [{ g: 60, at: [1000, 0, 0], size: [900, 200, 2100] }] }, ...HOUSE.slice(1, 5), door], '집.ifc', { rels: [['IFCRELFILLSELEMENT', '@60,@20']] });
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const rows = (): string[] => [...document.querySelectorAll('.walk-row')].map((r) => r.textContent!);
  const field = (label: string): HTMLInputElement => [...document.querySelectorAll('.sheet-dlg .groups label.field')].find((l) => l.querySelector('span')!.textContent === label)!.querySelector('input')!;
  const put = async (label: string, v: string): Promise<void> => {
    field(label).value = v;
    field(label).dispatchEvent(new Event('input'));
  };
  const it_ = item('나가는 길 점검(PDF·DXF·CSV)');
  expect([it_.title, it_.disabled]).toEqual([WALKS_HINT, false]);
  it_.click();
  await until(() => !!document.querySelector('.walk-row') && !primary().disabled);
  // 오른쪽 위 귀(7800, 5800)에서 문의 가운데(1450)로: √(6350² + 5600²) + 벽의 반
  const long = (Math.ceil((Math.hypot(6350, 5600) + 100) / 10 - 1e-6) / 100).toFixed(2);
  expect([told().includes('방 1개 가운데 1개의 나가는 길을 그립니다.'), rows()]).toEqual([true, [`1층 · 101 거실${long} m · 나감 1 (D1 1층) · 나가는 데가 하나뿐 · 문의 폭 900`]]);
  // 한 길로 보는 폭은 비워 두면 3 m다(98차)
  expect([field('한 길로 보는 폭').value, field('한 길로 보는 폭').placeholder, told().includes('방 1개는 나가는 데가 하나뿐입니다.')]).toEqual(['', '3000', true]);
  await put('거리 최대', '8');
  await until(() => told().includes('방 1개가 넣은 한계를 넘었습니다.') && rows()[0]!.endsWith('한계를 넘음') && !primary().disabled);
  // 방의 사람 수와 한 사람에 드는 폭(119차): 42.56 m²에 1 m²씩이면 43명이고 25 mm씩이면 1075가 있어야 한다. 넘은 방과 모자란 문을 이슈로 보낸다
  const people = document.querySelector<HTMLTextAreaElement>('.sheet-dlg textarea')!;
  const count = (v: string): void => void ((people.value = v), people.dispatchEvent(new Event('change')));
  const status = (): string => document.querySelector('.sheet-dlg [role="status"].note')!.textContent!;
  count('거실 | 0');
  expect([status(), people.getAttribute('aria-invalid')]).toEqual(['읽지 못한 줄 1: 수로 넣어 주세요', 'true']);
  count('거실 | 1');
  await put('한 사람에 드는 문의 폭', '25');
  await until(() => told().includes('나가는 데 1곳은 거기로 나가는 사람 수에 견줘 폭이 모자랍니다.') && !primary().disabled);
  [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === '이슈로 보내기')!.click();
  await until(() => status().startsWith('2건을 새 이슈로 적었습니다.'));
  expect(document.querySelector('.sheet-dlg [role="status"].note')!.closest('details')).toBeNull();
  count('');
  await put('한 사람에 드는 문의 폭', '');
  await until(() => !told().includes('폭이 모자랍니다') && !primary().disabled);
  // 문을 끄면 나갈 데가 없다
  const gate = (): HTMLInputElement => [...document.querySelectorAll('.sheet-dlg .leaf-list label.inline')].find((l) => l.textContent!.startsWith('나감 1 (D1 1층)'))!.querySelector('input')!;
  expect(gate().checked).toBe(true);
  gate().click();
  await until(() => rows()[0]!.includes('목적지까지 이어지지 않음') && told().includes('나가는 데까지 이어지지 않습니다') && !primary().disabled);
  expect(document.querySelector<HTMLButtonElement>('.walk-row')!.disabled).toBe(true);
  gate().click();
  await until(() => rows()[0]!.includes(`${long} m`) && !primary().disabled);
  document.querySelector<HTMLButtonElement>('.walk-row')!.click();
  await until(() => toasts().some((t) => t === `나가는 길: 1층 · 101 거실 · 나감 1 (D1 1층) · ${long} m`));
  const drawn = (): boolean => !!(app as unknown as { wayLine: unknown }).wayLine;
  expect([!!document.querySelector('.sheet-dlg'), drawn()]).toEqual([false, true]);
  [...document.querySelectorAll<HTMLButtonElement>('.toast button')].find((b) => b.textContent === '길 지우기')!.click();
  expect(drawn()).toBe(false);
  // 다시 열어도 한계를 기억하고, 층 평면에도 같은 길을 넣는다
  item('DXF에 나가는 길 넣기').click();
  const dxf = await save();
  expect([dxf.includes('A-EGRS-IDEN'), toasts().includes('방 1개의 가장 먼 자리에서 나가는 길과 거리를 그렸습니다.')]).toEqual([true, true]);
  item('나가는 길 점검(PDF·DXF·CSV)').click();
  await until(() => !!document.querySelector('.walk-row') && !primary().disabled);
  expect([field('거리 최대').value, field('벽에서 띄우는 거리').value]).toEqual(['8', '']);
  document.querySelector<HTMLButtonElement>('.sheet-dlg .dlg-x')!.click();

  // 묶음의 틀에 든 값은 그 묶음의 평면에만 쓴다. 틀만 바꾸어도 평면의 길을 다시 그린다
  const form = (name: string, walk: SetForm['walk']): SetForm => ({ name, plans: 'all', sides: [], cuts: [], tables: ['walks'], ticks: ['ways'], ...(walk ? { walk } : {}) });
  keepForms([form('띄움', { off: 0.3 }), form('한계', { long: 5 })]);
  item('도면 묶음 저장(PDF·DXF)').click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  const use = async (name: string): Promise<void> => {
    const el = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="틀"]')!;
    el.value = `u${name}`;
    el.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect([told().includes('모두 3장입니다'), primary().disabled]).toEqual([true, false]));
  };
  await use('띄움');
  await use('한계');
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const book = readBook(await text());
  const said = book.pages.map((p) => p.marks.filter(isText).map((t) => t.text).filter((t) => t.includes(long)));
  expect([book.names, said[1], said[2]!.length > 0, JSON.parse(localStorage.getItem('opencad-ifc.walkways')!)]).toEqual([['A-001 도면 목록', 'A-101 1층', 'A-609 나가는 길'], [`${long} m !`], true, { long: 8 }]);
});

it('설계 점검에 한계를 넣으면 넘은 것을 먼저 보이고, 누르면 그 자리를 그리고, 틀의 한계로 묶음에 넣는다(97차)', async () => {
  localStorage.clear();
  const open = start();
  // 방 7.6 × 5.6 m, 높이 2800. 남쪽에 창 1500 × 1200
  const window: Part = { g: 20, name: '창', cls: 'IFCWINDOW', object: '고정창', at: [3000, 60, 900], size: [1500, 80, 1200], tail: '$,1200.,1500.,.WINDOW.,.NOTDEFINED.,$' };
  await open([{ ...HOUSE[0]!, cuts: [{ g: 60, at: [3000, 0, 900], size: [1500, 200, 1200] }] }, ...HOUSE.slice(1, 5), window], '집.ifc', { rels: [['IFCRELFILLSELEMENT', '@60,@20']] });
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const rows = (): string[] => [...document.querySelectorAll('.walk-row')].map((r) => r.textContent!);
  const button = (label: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!;
  const rule = (i: number): [HTMLSelectElement, HTMLInputElement, HTMLInputElement] => ((r) => [r.querySelector('select')!, ...r.querySelectorAll('input')] as never)(document.querySelectorAll('.check-rule')[i]!);
  const put = (el: HTMLInputElement, v: string): void => void ((el.value = v), el.dispatchEvent(new Event('input')));
  const it_ = item('설계 점검표 저장(PDF·DXF·CSV)');
  expect([it_.title, it_.disabled]).toEqual([CHECKS_HINT, false]);
  it_.click();
  await until(() => !!document.querySelector('.check-rules') && !primary().disabled);
  expect([told().includes('방 1개와 계단 0개를 점검합니다.'), rows(), document.querySelectorAll('.check-rule').length]).toEqual([true, [], 0]);
  // 창 1.8 m² ÷ 42.56 m² = 4.22%
  button('한계 더하기').click();
  put(rule(0)[2], '10');
  await until(() => told().includes('넣은 한계를 넘은 것이 1개 있습니다.') && !primary().disabled);
  expect(rows()).toEqual(['1층 · 101 거실창 넓이의 비4.2% · 10% 이상 · 여유 -5.8%한계를 넘음']);
  // 갈래의 값의 꼴이 달라지면 값을 비운다. 이름이 맞지 않는 방에는 대지 않는다
  button('한계 더하기').click();
  rule(1)[0].value = 'low';
  rule(1)[0].dispatchEvent(new Event('change'));
  put(rule(1)[2], '2700');
  put(rule(1)[1], '침실');
  await until(() => rows().length === 1 && !primary().disabled);
  put(rule(1)[1], '거실');
  const all = [...document.querySelectorAll('.sheet-dlg label.inline')].find((l) => l.textContent === '한계에 맞는 것도 보이기')!.querySelector('input')!;
  all.click();
  await until(() => rows().length === 2);
  expect(rows()[1]).toBe('1층 · 101 거실반자 높이(가장 낮은 데)2800 · 2700 이상 · 여유 +100');
  document.querySelector<HTMLButtonElement>('.walk-row')!.click();
  await until(() => toasts().includes('점검한 자리: 1층 · 101 거실 · 창 넓이의 비 · 4.2%'));
  const drawn = (): boolean => !!(app as unknown as { wayLine: unknown }).wayLine;
  expect([!!document.querySelector('.sheet-dlg'), drawn()]).toEqual([false, true]);
  button('자리 지우기').click();
  expect(drawn()).toBe(false);
  // 기억한 한계를 다시 보이고 뺄 수 있다
  item('설계 점검표 저장(PDF·DXF·CSV)').click();
  await until(() => document.querySelectorAll('.check-rule').length === 2 && !primary().disabled);
  expect([rule(0)[2].value, rule(1)[1].value, rule(1)[2].value]).toEqual(['10', '거실', '2700']);
  button('빼기').click();
  await until(() => told().includes('넣은 한계를 넘은 것이 없습니다.') && !primary().disabled);
  document.querySelector<HTMLButtonElement>('.sheet-dlg .dlg-x')!.click();
  keepForms([{ name: '점검', plans: [], sides: [], cuts: [], tables: ['checks'], ticks: [], checks: { rules: [{ kind: 'light', names: '', limit: 0.2 }] } }]);
  item('도면 묶음 저장(PDF·DXF)').click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  const el = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="틀"]')!;
  el.value = 'u점검';
  el.dispatchEvent(new Event('change'));
  await until(() => told().includes('모두 2장입니다') && !primary().disabled);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const book = readBook(await text());
  expect([book.names, book.pages[1]!.marks.filter(isText).some((t) => t.text === '4.2% (-15.8%) !')]).toEqual([['A-001 도면 목록', 'A-610 설계 점검표'], true]);
});

it('구멍 도면의 창에서 여유와 높이를 넣으면 다시 찾지 않고 고쳐 저장하고, 다시 열어도 기억한다. 묶음에는 틀의 값으로 넣는다(100차)', async () => {
  localStorage.clear();
  const open = start();
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const show = async (): Promise<void> => {
    const it = item('구멍 도면 저장(PDF·DXF·CSV)');
    expect([it.title, it.disabled]).toEqual([HOLES_HINT, false]);
    it.click();
    await until(() => !!document.querySelector('.sheet-dlg .told > :not(.note:only-child)'));
  };
  await open(HOUSE, '집.ifc');
  await show();
  expect(told()).toBe('배관이나 덕트가 벽, 바닥, 보의 두 면을 다 지나는 자리가 없어 구멍 도면을 만들 수 없습니다.');
  document.querySelector<HTMLButtonElement>('.sheet-dlg .dlg-x')!.click();
  // 덕트가 동쪽 벽(y 200 ~ 5800)을 지난다: 가운데는 y 2200, 높이 2500 ~ 2800
  await open(HOUSE.map((p) => (p.g === 6 ? { ...p, at: [5000, 2000, 2500] } : p)), '집.ifc');
  await show();
  await until(() => !primary().disabled);
  expect(told()).toMatch(/^A3 (가로|세로) · 1:\d+ 모두 1장입니다\. 구멍 1개를 평면 1개와 벽·보의 그림 1개로 그립니다\.구멍의 여유를 넣지 않았습니다\./);
  const field = (label: string): HTMLInputElement => [...document.querySelectorAll('.sheet-dlg label.field')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!;
  const type = (el: HTMLInputElement, v: string): void => void ((el.value = v), el.dispatchEvent(new Event('change')));
  type(field('구멍의 여유'), '-3');
  expect([field('구멍의 여유').getAttribute('aria-invalid'), localStorage.getItem('opencad-ifc.holes')]).toEqual(['true', null]);
  type(field('구멍의 여유'), '30');
  await until(() => !told().includes('구멍의 여유를 넣지 않았습니다.') && !primary().disabled);
  const pick = (label: string, v: string): void => ((el) => void ((el.value = v), el.dispatchEvent(new Event('change'))))(document.querySelector<HTMLSelectElement>(`.sheet-dlg select[aria-label="${label}"]`)!);
  pick('높이를 잴 데', 'low');
  pick('파일 형식', 'csv');
  await until(() => !primary().disabled);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const [, row] = (await text()).split(/\r?\n/);
  expect([row!.slice(0, 17), row!.includes(',460,360,30,,200,400 × 300,'), row!.includes(',벽의 귀,위쪽,2000,'), row!.includes(',2470,2650,2830,'), saves.at(-1)!.name, toasts().at(-1), JSON.parse(localStorage.getItem('opencad-ifc.holes')!)]).toEqual(['OP1,1층,벽 1,IfcWal', true, true, true, '집-opening-drawing.csv', '구멍의 표 CSV를 저장했습니다.', { spare: 0.03, level: 'low' }]);
  await show();
  expect([field('구멍의 여유').value, document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="높이를 잴 데"]')!.value]).toEqual(['30', 'low']);
  document.querySelector<HTMLButtonElement>('.sheet-dlg .dlg-x')!.click();
  // 틀의 여유가 이 브라우저의 것보다 먼저다
  keepForms([{ name: '골조', plans: [], sides: [], cuts: [], tables: ['holes'], ticks: [], holes: { spare: 0.05, level: 'mid' } }]);
  item('도면 묶음 저장(PDF·DXF)').click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  pick('틀', 'u골조');
  await until(() => told().includes('모두 2장입니다') && !primary().disabled);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const book = readBook(await text());
  expect([book.names, ['OP1 500 × 400', '2650', '2000'].filter((t) => !book.pages[1]!.marks.filter(isText).some((m) => m.text === t))]).toEqual([['A-001 도면 목록', 'A-402 구멍 도면'], []]);
});

it('거푸집의 창에서 재료와 규칙을 고르면 다시 재어 저장하고, 세는 면을 모형에 칠한다. 묶음에는 틀의 규칙으로 넣는다(101차)', async () => {
  localStorage.clear();
  const open = start();
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const row = (label: string): HTMLElement => [...document.querySelectorAll<HTMLElement>('.sheet-dlg label.field')].find((l) => l.textContent!.startsWith(label))!;
  const put = async (el: HTMLInputElement | HTMLSelectElement, v: string, till: () => boolean): Promise<void> => {
    el.value = v;
    el.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect([till(), primary().disabled]).toEqual([true, false]));
  };
  // 벽 둘(재료를 적지 않은 것과 콘크리트): 8 × 0.2 × 3
  await open([{ g: 1, size: [8000, 200, 3000] }, { g: 2, at: [0, 5800, 0], size: [8000, 200, 3000], material: 'Concrete C25/30' }], '집.ifc');
  expect(item('거푸집 넓이표 저장(PDF·DXF·CSV)').title).toBe(MOLDS_HINT);
  item('거푸집 넓이표 저장(PDF·DXF·CSV)').click();
  await until(() => !!document.querySelector('.sheet-dlg .mold-list') && !primary().disabled);
  expect([told().includes('콘크리트 부재 1개에서 거푸집 49.2 m²를 갈래 1가지로 적습니다.'), told().includes('재료가 적히지 않은 부재 1개는 세지 않았습니다.'), told().includes('땅에 닿은 밑면 1.6 m²는 넣지 않았습니다.')]).toEqual([true, true, true]);
  await put(row('재료 모름').querySelector('select')!, 'form', () => told().includes('거푸집 98.4 m²'));
  await put(row('땅에 닿은 밑면').querySelector('select')!, 'in', () => told().includes('거푸집 101.6 m²를 갈래 2가지로'));
  const steep = row('윗면에도 댈 기울기').querySelector('input')!;
  steep.value = '90';
  steep.dispatchEvent(new Event('change'));
  expect([steep.getAttribute('aria-invalid'), JSON.parse(localStorage.getItem('opencad-ifc.molds')!)]).toEqual(['true', { uses: { '': 'form' }, soil: 'in' }]);
  [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === '세는 면을 모형에 칠해 보기')!.click();
  await until(() => toasts().includes('거푸집을 대는 면: 부재 2개'));
  const faces = (): { id: string }[] => (app as unknown as { wayFaces: { id: string }[] }).wayFaces;
  // 벽마다 옆면과 땅에 닿은 밑면. 누르면 그 벽이 골라지는 이름이다
  expect([!!document.querySelector('.sheet-dlg'), faces().length, faces().every((m) => /^\d+:\d+\/9\d+$/.test(m.id))]).toEqual([false, 4, true]);
  [...document.querySelectorAll<HTMLButtonElement>('.toast button')].find((b) => b.textContent === '칠 지우기')!.click();
  expect(faces()).toEqual([]);

  // 틀의 규칙이 이 브라우저의 것보다 먼저다
  keepForms([{ name: '골조', plans: [], sides: [], cuts: [], tables: ['molds'], ticks: [], molds: { soil: 'out' } }]);
  item('도면 묶음 저장(PDF·DXF)').click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  await put(document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="틀"]')!, 'u골조', () => told().includes('모두 2장입니다'));
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const book = readBook(await text());
  const words = book.pages[1]!.marks.filter(isText).map((t) => t.text);
  // 용지의 글자에는 한글이 없어 수로 본다: 콘크리트인 벽의 옆면만 있고 땅에 닿은 밑면 1.6은 줄이 아니다
  expect([book.names, words.includes('49.2'), words.filter((t) => t === '1.6' || t === '98.4')]).toEqual([['A-001 도면 목록', 'A-611 거푸집 넓이표'], true, []]);
});

it('층 평면이나 표 하나만 저장하는 창에서도 앞 판을 고르면 구름을 두르고 바뀐 곳의 목록을 붙인다(96차)', async () => {
  const open = start();
  await open(HOUSE.map((p) => (p.g === 2 ? { ...p, size: [8000, 200, 2600] } : p.g === 5 ? { ...p, tail: `'가족실',.ELEMENT.,.INTERNAL.,$` } : p)), '집.ifc');
  const told = (): string => document.querySelector('.sheet-dlg .told')!.textContent!;
  const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
  const form = (): HTMLSelectElement => document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  const choose = (): void => {
    const input = document.querySelector<HTMLInputElement>('.sheet-dlg input[type="file"][accept*=".ifc"]')!;
    Object.defineProperty(input, 'files', { value: [new File([file(HOUSE)], '앞.ifc')], configurable: true });
    input.dispatchEvent(new Event('change'));
  };
  const words = async (): Promise<string[][]> => readBook(await text()).pages.map((p) => p.marks.filter(isText).map((t) => t.text.replace(/<([0-9A-F]{4})>/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))));
  const store = async (label: string): Promise<void> => {
    item(label).click();
    await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
    choose();
    await until(() => told().includes('바뀐 곳의 목록을 끝에 넣습니다.') && !primary().disabled);
    primary().click();
    await until(() => !document.querySelector('.sheet-dlg'));
  };
  await store('층 평면 PDF로 저장');
  const plan = await words();
  // 앞쪽은 도면과 구름의 번호, 끝 쪽은 목록이다
  expect([plan.length, plan[0]!.includes('가족실'), plan[0]!.includes('1'), plan[1]!.includes('바뀐 곳의 목록'), plan[1]!.some((t) => t.includes('거실'))]).toEqual([2, true, true, true, true]);
  await store('방 마감표 저장(PDF·DXF·CSV)');
  const rooms = await words();
  expect([rooms.length, rooms[1]!.includes('바뀐 곳의 목록'), rooms[1]!.some((t) => t.includes('가족실'))]).toEqual([2, true, true]);
  // 입면도의 DXF에도 구름을 두른다. 목록은 넣지 않고 CSV로 저장하라고 말한다
  item('입면도 저장(PDF·DXF·XLSX)').click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  form().value = 'dxf';
  form().dispatchEvent(new Event('change'));
  choose();
  await until(() => told().includes('구름을 둘렀습니다.') && !primary().disabled);
  expect(told()).toContain('바뀐 곳의 목록은 파일 형식을 CSV로 바꿔 저장합니다.');
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  expect([saves.at(-1)!.name, (await text()).includes(`\r\n  8\r\n${CHANGE_LAYERS.cloud[0]}\r\n`)]).toEqual(['집-elevations.dxf', true]);
  // 목록만 CSV로도. 다음에 창을 열면 PDF다
  item('벽 종류표 저장(PDF·DXF·CSV)').click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  expect(form().querySelector<HTMLOptionElement>('option[value="changes"]')!.disabled).toBe(true);
  choose();
  await until(() => told().includes('구름을 둘렀습니다.') && !primary().disabled);
  form().value = 'changes';
  form().dispatchEvent(new Event('change'));
  await until(() => !primary().disabled);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  expect([saves.at(-1)!.name, toasts().at(-1), (await text()).replace('\ufeff', '').split('\r\n')[0]]).toEqual(['집-wall-type-schedule-changes.csv', '바뀐 곳의 목록을 CSV로 저장했습니다.', '번호,도면,달라진 것,어떻게 달라졌는지']);
  item('벽 종류표 저장(PDF·DXF·CSV)').click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
  expect(form().value).toBe('pdf');
});
