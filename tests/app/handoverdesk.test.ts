// @vitest-environment jsdom
/** 준공 인수인계 장부의 창(111차 — assetdlg.ts): 문서 메뉴에서 열어 주기를 넣고, 점검 달력과 방 하나의 종이로 바꾸고, 빈 칸을 속성 표로 채워 다시 넣고, 고른 방의 것을 층 평면에서 본다. 진도의 창에서 마감한 회차를 다시 뽑는다. 셈은 handover.test.ts · progress.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { ASSETS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { assetIfc } from './assethouse';
import { until } from './fakes';
import { asViewer, client, Seen3d, utf8 } from './house';

let app: IfcApp;
const saves: { name: string; blob: Blob }[] = [];
beforeAll(async () => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 27, 9) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => undefined }) }));
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const text = assetIfc({
    storeys: [{ name: '1층', z: 0 }],
    rooms: [{ key: 'A', storey: 0, no: '101', name: '기계실', ring: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], h: 2600 }],
    walls: [{ storey: 0, box: [4000, 0, 200, 3000, 0, 2800] }],
    types: { P: { cls: 'PUMPTYPE', name: '펌프', sets: { Pset_ManufacturerTypeInformation: { Manufacturer: "IFCLABEL('ABC')", ModelReference: "IFCLABEL('M-1')" } } } },
    items: [0, 1].map((i) => ({ cls: 'PUMP', storey: 0, box: [500 + i * 1000, 500, 300, 300, 0, 300] as const, name: `p${i}`, type: 'P', ...(i ? {} : { sets: { Pset_ManufacturerOccurrence: { SerialNumber: "IFCIDENTIFIER('S-0')" } } }) })),
  });
  expect(await app.openFile(new File([text], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});
const all = <T extends HTMLElement>(q: string): T[] => [...document.querySelectorAll<T>(`.sheet-dlg ${q}`)];
const told = (): string => all('.told')[0]?.textContent ?? '';
const press = (label: string): void => all<HTMLButtonElement>('button').find((b) => b.textContent === label)!.click();
const field = <T extends HTMLElement>(label: string): T => all('label.field').find((l) => l.textContent!.startsWith(label))!.querySelector<T>('select, input')!;
const choose = (el: HTMLSelectElement | HTMLInputElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const save = (): HTMLButtonElement => all<HTMLButtonElement>('button.primary')[0]!;
const open = async (label: string, ready: RegExp): Promise<HTMLButtonElement> => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === label)!;
  item.click();
  await until(() => ready.test(told()) && !save().disabled);
  return item;
};
const LABEL = '준공 인수인계 장부(PDF·DXF·CSV·XLSX)';

it('주기를 넣으면 달력에 점검 날이 생기고 다시 열어도 남는다. 방 하나의 종이로 바꾸고, 그 방의 것을 층 평면에서 본다', async () => {
  const item = await open(LABEL, /관리할 것 2개/);
  expect([item.title, told().includes('형식 1가지입니다'), told().includes('빠진 칸이 7개 있습니다(2개의 기기)'), told().includes('2026-12-01부터 열두 달에 점검이 0번')]).toEqual([ASSETS_HINT, true, true, true]);
  choose(field<HTMLSelectElement>('뽑을 것'), 'calendar');
  await until(() => told().includes('열두 달 안에 점검하거나 보증이 끝나는 것이 없습니다'));
  expect(save().disabled).toBe(true);
  // 0은 받지 않는다
  const every = field<HTMLInputElement>('주기');
  every.value = '0';
  press('주기 넣기');
  expect([every.getAttribute('aria-invalid'), all('.note').some((p) => p.textContent === '1부터 9999까지의 정수로 넣어 주세요')]).toEqual(['true', true]);
  every.value = '6';
  document.querySelector<HTMLSelectElement>('select[aria-label="주기의 단위"]')!.value = 'month';
  field<HTMLInputElement>('시작한 날').value = '2026-08-31';
  press('주기 넣기');
  // 두 대가 2월 28일과 8월 31일에
  await until(() => told().includes('점검이 4번') && !save().disabled);
  expect(Object.keys(localStorage).filter((k) => k.startsWith('opencad-ifc.handover.'))).toHaveLength(1);
  choose(field<HTMLSelectElement>('뽑을 것'), 'room');
  await until(() => told().includes('이 방에 드는 기기와 문과 창 2개를 적습니다.') && !save().disabled);
  choose(all<HTMLSelectElement>('select').find((s) => [...s.options].some((o) => o.value === 'csv'))!, 'csv');
  await until(() => !save().disabled);
  save().click();
  await until(() => saves.length === 1);
  const csv = new TextDecoder().decode(await readBytes(saves[0]!.blob)).split('\r\n').filter(Boolean);
  expect([saves[0]!.name, csv.length, csv.slice(1).filter((l) => l.includes('점검 달력')).map((l) => /\d{4}-\d\d-\d\d(?=,1,)/.exec(l)![0])]).toEqual(['집-room-sheet.csv', 7, ['2027-02-28', '2027-02-28', '2027-08-31', '2027-08-31']]);
  await open(LABEL, /점검이 4번/);
  choose(field<HTMLSelectElement>('볼 것'), 'r0');
  press('층 평면에서 보기');
  expect([document.querySelector('.sheet-dlg'), (app as unknown as { selected: ReadonlySet<number> }).selected.size, (app as unknown as { planned: number | null }).planned !== null]).toEqual([null, 2, true]);
});

it('빈 칸 채우기는 빈 칸이 있는 기기와 그 속성만 든 표를 열고, 채운 표를 넣으면 빠진 칸이 준다', async () => {
  await open(LABEL, /빠진 칸이 5개/);
  press('속성 표로 채우기');
  await until(() => !!document.querySelector('.cell-dlg') && all('.note').some((p) => p.textContent!.includes('저장합니다')));
  const where = all<HTMLSelectElement>('select')[0]!;
  expect([where.selectedOptions[0]!.textContent, all('.note')[0]!.textContent]).toEqual(['장부에 빈 칸이 있는 요소', '요소 2개, 속성 8가지를 저장합니다.']);
  choose(all<HTMLSelectElement>('select').find((s) => [...s.options].some((o) => o.value === 'csv'))!, 'csv');
  const n = saves.length;
  press('표 저장');
  await until(() => saves.length === n + 1);
  const rows = new TextDecoder().decode(await readBytes(saves.at(-1)!.blob)).replace(/^\ufeff/, '').split('\r\n').filter(Boolean).map((l) => l.split(','));
  const at = (name: string): number => rows[0]!.findIndex((c) => c.startsWith(name));
  for (const r of rows.slice(1)) for (const [name, v] of [['Pset_InstallationOccurrence.InstallationDate', '2026-03-02'], ['Pset_Warranty.WarrantyStartDate', '2026-03-02'], ['Pset_Warranty.WarrantyPeriod', 'P1Y'], ...(r[at('Pset_ManufacturerOccurrence.SerialNumber')] ? [] : [['Pset_ManufacturerOccurrence.SerialNumber', 'S-1'] as const])] as const) r[at(name)] = v;
  all<HTMLButtonElement>('button').find((b) => b.textContent === '고친 표 넣기')!.click();
  const input = all<HTMLInputElement>('input[type="file"]')[0]!;
  const bytes = utf8(rows.map((r) => r.join(',')).join('\r\n'));
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes], 'a.csv'), { arrayBuffer: async () => bytes })], configurable: true });
  input.dispatchEvent(new Event('change'));
  await until(() => told().includes('달라진 칸은 7개입니다'));
  const fresh = all<HTMLInputElement>('input[data-k="fresh"]')[0]!;
  fresh.checked || fresh.click();
  press('7칸 넣기');
  await until(() => !document.querySelector('.cell-dlg'));
  await open(LABEL, /관리할 것 2개/);
  // 모두 채웠다: 시작한 날은 넣은 것이고, 보증은 2027-03-02에 끝난다
  expect([told().includes('빠진 칸'), told().includes('보증이 끝나는 것이 2개입니다')]).toEqual([false, true]);
  document.querySelector<HTMLButtonElement>('.sheet-dlg .dlg-x')!.click();
});

it('진도의 창에서 설비에 적고 마감한 뒤, 그 회차를 고르면 마감할 때의 값으로 뽑고, 더 적으면 지금의 기성으로 돌아온다', async () => {
  await open('진도와 기성(PDF·DXF·CSV·XLSX)', /부재 \d+개 가운데/);
  // 앞의 시험에서 고른 것이 아니라 갈래로
  choose(field<HTMLSelectElement>('무엇을'), 'by');
  choose(field<HTMLSelectElement>('부재의 갈래'), 'device');
  press('부재 2개에 적기');
  await until(() => told().includes('가운데 2개를 마쳤고'));
  press('이번 기성 마감');
  const view = field<HTMLSelectElement>('뽑을 회차');
  choose(view, view.options[1]!.value);
  await until(() => told().includes('1회(2026-12-27까지)의 기성 내역서를 마감할 때의 값 그대로 적습니다.') && !save().disabled);
  expect(field<HTMLInputElement>('이번까지').closest<HTMLElement>('div')!.hidden).toBe(true);
  const n = saves.length;
  choose(all<HTMLSelectElement>('select').find((s) => [...s.options].some((o) => o.value === 'csv'))!, 'csv');
  await until(() => !save().disabled);
  choose(field<HTMLSelectElement>('부재의 갈래'), 'wall');
  press('부재 1개에 적기');
  await until(() => told().includes('가운데 3개를 마쳤고') && !save().disabled);
  expect([view.value, view.options.length]).toEqual(['', 2]);
  choose(view, view.options[1]!.value);
  await until(() => told().includes('마감할 때의 값 그대로') && !save().disabled);
  save().click();
  await until(() => saves.length === n + 1);
  const lines = new TextDecoder().decode(await readBytes(saves.at(-1)!.blob)).split('\r\n').filter((l) => l.startsWith('층과 재료마다'));
  // 전체 · 지난번까지 · 이번 · 누계: 펌프 둘은 마쳤고, 그 뒤에 적은 벽은 아직이다
  expect([saves.at(-1)!.name, lines.map((l) => l.split(',').slice(5, 9).join()).sort()]).toEqual(['집-progress-2026-12-27.csv', ['1.68,0,0,0', '2,0,2,2', '8.4,0,0,0']]);
});
