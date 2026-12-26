// @vitest-environment jsdom
/** 열관류율 표의 창(104차 — thermdlg.ts): 진짜 모델 워커로 손으로 적은 집을 열고, 없는 열전도율을 넣고, 표면 열저항을 채우고, 한계와 견주고, 면을 모형에 칠하고 저장한다. 셈은 therm.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { CEILINGS_HINT, COURSES_HINT, LOSSES_HINT, THERM_HINT } from '../../src/app/hints';
import { readXlsx } from '../../src/app/xlsx';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, thermIfc, type ThermItem } from './thermhouse';

let app: IfcApp;
let view: Seen3d;
const saves: Blob[] = [];
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push(blob), close: async () => undefined }) }));
  document.body.innerHTML = '<div id="app"></div>';
  view = new Seen3d();
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const walls = [box(0, 0, 5000, 300), box(0, 3700, 5000, 300), box(0, 300, 300, 3400), box(4700, 300, 300, 3400)].map((ring): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 3000, layers: [['콘크리트', 200], ['단열재', 100]], type: '외벽' }));
  const text = thermIfc({ storeys: [{ name: '1층', z: 0 }], stuffs: [{ name: '콘크리트', lambda: 2.3 }], items: [...walls, { cls: 'SLAB', storey: 0, ring: box(0, 0, 5000, 4000), z: -200, h: 200, material: '콘크리트' }, { cls: 'WALL', storey: 0, ring: box(2400, 300, 200, 3400), h: 3000, layers: [['콘크리트', 200]], type: '칸막이' }, ...[300, 2600].map((x, i): ThermItem => ({ cls: 'SPACE', storey: 0, name: `10${i + 1}`, ring: box(x, 300, 2100, 3400), h: 2800 }))] });
  expect(await app.openFile(new File([text], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});
const told = (): string => document.querySelector('.sheet-dlg .told')?.textContent ?? '';
const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
const press = (label: string): void => [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === label)!.click();
const row = (group: string, label: string): HTMLInputElement => [...[...document.querySelectorAll('.sheet-dlg details')].find((d) => d.querySelector('summary')!.textContent!.startsWith(group))!.querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent!.startsWith(label))!.querySelector('input')!;
const enter = (el: HTMLInputElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
};

it('없는 열전도율을 넣으면 평균이 나오고, 한계를 넘은 부위를 말한다. 수가 아닌 것은 받지 않는다. 면을 칠하고, 다시 열어도 값이 남으며, CSV로 저장한다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '열관류율 표 저장(PDF·DXF·CSV)')!;
  expect(item.title).toBe(THERM_HINT);
  item.click();
  await until(() => told().includes('열전도율을 몰라 열관류율을 내지 못한 재료 1가지: 단열재') && !primary().disabled);
  expect([row('재료의', '콘크리트').placeholder, row('재료의', '단열재').value]).toEqual(['2.3', '']);
  enter(row('재료의', '단열재'), '영');
  expect([row('재료의', '단열재').getAttribute('aria-invalid'), localStorage.getItem('opencad-ifc.thermal')]).toEqual(['true', null]);
  enter(row('재료의', '단열재'), '0.034');
  await until(() => !told().includes('단열재'));
  press('EN ISO 6946의 값 쓰기');
  await until(() => row('표면과', '안쪽 — 벽').value === '0.13');
  enter(row('견줄', '벽'), '0.3');
  // 0.17 + 0.2/2.3 + 0.1/0.034 = 3.198: U 0.313
  await until(() => told().includes('넣은 한계를 넘은 부위가 1가지 있습니다: WT1') && !primary().disabled);
  expect(JSON.parse(localStorage.getItem('opencad-ifc.thermal')!)).toEqual({ lambda: { 단열재: 0.034 }, film: { wall: 0.13, roof: 0.1, floor: 0.17, air: 0.04 }, limit: { wall: 0.3 } });
  const form = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  form.value = 'csv';
  form.dispatchEvent(new Event('change'));
  await until(() => !primary().disabled);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const lines = new TextDecoder().decode(await readBytes(saves[0]!)).split('\r\n');
  // 바닥은 안쪽 0.17 + 0.2/2.3 = 0.257: U 3.891. 지붕을 그리지 않아 없다
  expect([lines.filter((l) => l.startsWith('면,1층,벽,')).length, lines.find((l) => l.startsWith('면,1층,벽,'))!.includes(',15,,0.31268'), lines.find((l) => l.startsWith('면,1층,바닥,'))!.includes(',20,,3.8917')]).toEqual([4, true, true]);

  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '열관류율 표 저장(PDF·DXF·CSV)')!.click();
  await until(() => !!document.querySelector('.sheet-dlg .mold-list') && !primary().disabled);
  expect(row('재료의', '단열재').value).toBe('0.034');
  press('밖에 닿는 면을 모형에 칠해 보기');
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('칠 지우기'));
});

it('방마다의 열손실(107차): 온도와 환기를 넣으면 W가 나오고, 방 하나에 다른 온도를 붙이고, 수가 아닌 것은 받지 않는다. 넣은 값은 남는다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '방마다의 열손실 저장(PDF·DXF·CSV)')!;
  expect(item.title).toBe(LOSSES_HINT);
  item.click();
  await until(() => told().includes('방의 온도와 바깥의 온도를 넣으면 W로 셈합니다.') && !primary().disabled);
  enter(row('온도와', '방의 온도'), '20');
  enter(row('온도와', '바깥의 온도'), '-10');
  enter(row('온도와', '환기 횟수'), '-1');
  expect(row('온도와', '환기 횟수').getAttribute('aria-invalid')).toBe('true');
  enter(row('온도와', '환기 횟수'), '0.5');
  enter(row('온도와', '땅의 온도'), '8');
  const watts = (): number => Number(/모두 ([\d,]+) W/.exec(told())?.[1]?.replace(/,/g, '') ?? NaN);
  await until(() => watts() > 0 && !told().includes('땅의 온도를') && !primary().disabled);
  // 벽 (2.1 × 2 + 3.4) × 2.8 × 2 ÷ 3.1983 × 30, 바닥 7.14 × 2 × 3.8917 × 12, 환기 7.14 × 2.8 × 2 × 0.5 × 0.335 × 30. 지붕은 그리지 않아 모른다
  const [walls, floor, air] = [((42.56 / (0.17 + 0.2 / 2.3 + 0.1 / 0.034)) * 30), (14.28 / (0.17 + 0.2 / 2.3)) * 12, 14.28 * 2.8 * 0.5 * 0.335 * 30];
  expect([watts(), told().includes('모르는 면이 있어 합이 확실하지 않은 방이 2개')]).toEqual([Math.round(walls + floor + air), true]);
  [...document.querySelectorAll<HTMLElement>('.sheet-dlg .leaf-list label.inline')].find((l) => l.textContent!.includes('101'))!.querySelector('input')!.click();
  const temp = document.querySelector<HTMLInputElement>('.sheet-dlg input[aria-label="붙일 온도(°C)"]')!;
  enter(temp, '덥게');
  expect([temp.getAttribute('aria-invalid'), localStorage.getItem('opencad-ifc.roomtemps')]).toEqual(['true', null]);
  enter(temp, '25');
  const was = watts();
  await until(() => watts() > was);
  expect([JSON.parse(localStorage.getItem('opencad-ifc.heatloss')!), JSON.parse(localStorage.getItem('opencad-ifc.roomtemps')!)[0][1][0].slice(1)]).toEqual([{ inside: 20, outside: -10, change: 0.5, earth: 8 }, ['["1층","101",""]', '25']]);
});

/** 연 창의 형식을 골라 저장한 파일 */
async function saved(form: string): Promise<Uint8Array> {
  const el = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  el.value = form;
  el.dispatchEvent(new Event('change'));
  await until(() => !primary().disabled);
  const n = saves.length;
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg') && saves.length > n);
  return new Uint8Array(await readBytes(saves.at(-1)!));
}

it('표를 엑셀로 저장하면 방과 면과 합계가 시트마다 있고 W가 수로 든다(108차). 앞 시험에서 넣은 값을 쓴다', async () => {
  const book = (await readXlsx(await saved('xlsx'), async () => undefined))!;
  const [rooms, faces, totals] = book;
  const col = (s: typeof rooms, name: string): number => s!.rows[0]!.findIndex((c) => c?.v === name);
  const all = rooms!.rows.slice(1).map((r) => (r[col(rooms, '합계 (W)')] as { v: number }).v);
  // 건물의 합계 한 줄은 층의 시트 끝에 있다
  expect([book.map((s) => s.name), all.length, faces!.rows.length > 8, Math.abs((totals!.rows.at(-1)![col(totals, '합계 (W)')] as { v: number }).v - all[0]! - all[1]!) < 0.2]).toEqual([['방', '면', '층의 합계'], 2, true, true]);
});

it('천장도(108차): 판의 크기를 파일의 단위로 넣으면 판의 수가 나오고, 너무 작은 크기와 수가 아닌 것은 받지 않는다. 다시 열어도 값이 남는다', async () => {
  const open = async (): Promise<void> => {
    closeMenu();
    document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
    const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '천장도 저장(PDF·DXF·CSV·XLSX)')!;
    expect(item.title).toBe(CEILINGS_HINT);
    item.click();
    await until(() => told().includes('방 2개의 천장을 쟀습니다.') && !primary().disabled);
  };
  await open();
  const field = (label: string): HTMLInputElement => row('천장판', label);
  enter(field('판의 긴 쪽'), '넓게');
  expect(field('판의 긴 쪽').getAttribute('aria-invalid')).toBe('true');
  enter(field('판의 긴 쪽'), '10');
  expect([field('판의 긴 쪽').getAttribute('aria-invalid'), document.querySelector('.sheet-dlg details + .note')!.textContent, localStorage.getItem('opencad-ifc.ceilingtiles')]).toEqual(['true', '판의 크기는 50 ~ 100000 mm 안이어야 합니다', null]);
  enter(field('판의 긴 쪽'), '1200');
  enter(field('판의 짧은 쪽'), '600');
  // 이 집에는 천장도 지붕도 없다
  await until(() => told().includes('판을 놓을 평평한 천장이 없습니다.') && !primary().disabled);
  expect(JSON.parse(localStorage.getItem('opencad-ifc.ceilingtiles')!)).toEqual({ w: 1.2, h: 0.6 });
  const csv = new TextDecoder().decode(await saved('csv')).split('\r\n');
  expect(csv.filter((l) => l.startsWith('방의 천장,')).map((l) => l.includes('천장 없음'))).toEqual([true, true]);
  await open();
  expect([field('판의 긴 쪽').value, field('판의 짧은 쪽').value]).toEqual(['1200', '600']);
  document.querySelector<HTMLButtonElement>('.sheet-dlg footer button, .sheet-dlg button:not(.primary)')!.click();
});

it('벽 나눔도(109차): 벽 종류마다 나누는 법을 고르고 크기를 넣으면 다시 모으지 않고 나눈다. 넣기 전에는 저장하지 못하고, 값은 다시 열어도 남는다', async () => {
  const open = async (): Promise<void> => {
    closeMenu();
    document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
    const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '벽 나눔도 저장(PDF·DXF·CSV·XLSX)')!;
    expect(item.title).toBe(COURSES_HINT);
    item.click();
    await until(() => !!document.querySelector('.sheet-dlg details') && !told().includes('나누는 중'));
  };
  await open();
  // 콘크리트 벽뿐이라 고른 것이 없다
  expect([told(), primary().disabled]).toEqual([expect.stringMatching(/^나눌 벽 종류가 없습니다/), true]);
  const kinds = [...document.querySelectorAll<HTMLSelectElement>('.sheet-dlg details')][0]!.querySelectorAll('select');
  expect([kinds.length, [...kinds].map((k) => k.value)]).toEqual([2, ['none', 'none']]);
  kinds[0]!.value = 'block';
  kinds[0]!.dispatchEvent(new Event('change'));
  await until(() => told().includes('블록의 길이와 높이를 넣으면 블록 벽 4개를 나눕니다.'));
  enter(row('블록', '블록의 길이'), '390');
  enter(row('블록', '블록의 높이'), '1');
  expect([row('블록', '블록의 높이').getAttribute('aria-invalid'), document.querySelector('.sheet-dlg details + .note')!.textContent]).toEqual(['true', '20 ~ 20000 mm 안에서 넣어 주세요']);
  enter(row('블록', '블록의 높이'), '190');
  enter(row('블록', '줄눈'), '10');
  await until(() => told().includes('벽 4개를 나눴습니다.') && !primary().disabled);
  const kept = JSON.parse(localStorage.getItem('opencad-ifc.wallcourses')!) as { bw: number; bh: number; joint: number; kinds: object };
  expect([kept.bw, kept.bh, kept.joint, Object.values(kept.kinds)]).toEqual([0.39, 0.19, 0.01, ['block']]);
  const book = (await readXlsx(await saved('xlsx'), async () => undefined))!;
  expect([book.map((s) => s.name), book[0]!.rows.length]).toEqual([['벽마다', '층마다', '자른 장'], 5]);
  await open();
  expect(row('블록', '블록의 길이').value).toBe('390');
  document.querySelector<HTMLButtonElement>('.sheet-dlg footer button, .sheet-dlg button:not(.primary)')!.click();
});
