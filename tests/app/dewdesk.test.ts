// @vitest-environment jsdom
/** 결로 보기의 창(113차 — dewdlg.ts): 문서 메뉴에서 열어 무엇을 넣어야 하는지 듣고, 온도와 습도와 재료의 값을 넣고, 맺히는 데를 모형에 칠하고, CSV로 뽑는다. 셈은 dew.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { DEWS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, thermIfc, type ThermItem } from './thermhouse';

let app: IfcApp;
const view = new Seen3d();
const saves: Blob[] = [];
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push(blob), close: async () => undefined }) }));
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const layers = [['콘크리트', 200], ['단열재', 100]] as const;
  const walls = ([[box(0, 0, 5000, 300), ['y', 1]], [box(0, 3700, 5000, 300), ['y', -1]], [box(0, 300, 300, 3400), ['x', 1]], [box(4700, 300, 300, 3400), ['x', -1]]] as const).map(([ring, way]): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 3000, layers, way }));
  const text = thermIfc({ storeys: [{ name: '1층', z: 0 }], stuffs: [{ name: '콘크리트', lambda: 2, dry: 100 }], items: walls });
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
const save = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
const field = (label: string, root: ParentNode = document.querySelector('.sheet-dlg')!): HTMLInputElement => [...root.querySelectorAll<HTMLElement>('label.field')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!;
const stuff = (name: string): HTMLElement => [...document.querySelectorAll<HTMLElement>('.sheet-dlg fieldset')].find((f) => f.querySelector('legend')!.textContent === name)!;
const enter = (el: HTMLInputElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
};
const press = (label: string): void => [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === label)!.click();
const open = (): void => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '결로 보기(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(DEWS_HINT);
  item.click();
};

it('무엇이 비었는지 말하고, 다 넣으면 어디에 맺히는지 나온다. 열두 수를 넣으면 달마다 셈한다. 값은 남고, 열전도율은 열관류율 표와 하나다', async () => {
  open();
  await until(() => told().includes('안과 밖의 온도와 상대습도를 넣어 주세요.') && !save().disabled);
  expect(told()).toContain('표면 열저항을 넣어 주세요.');
  enter(field('밖의 온도'), '추움');
  expect([field('밖의 온도').getAttribute('aria-invalid'), localStorage.getItem('opencad-ifc.dew')]).toEqual(['true', null]);
  for (const [k, v] of [['안의 온도', '20'], ['안의 상대습도', '50 %'], ['밖의 온도', '−10'], ['밖의 상대습도', '80']] as const) enter(field(k), v);
  press('EN ISO 6946의 값 쓰기');
  // 파일에 적힌 값은 흐리게 보인다
  expect([field('열전도율', stuff('콘크리트')).placeholder, field('습기 저항', stuff('콘크리트')).placeholder, field('습기 저항', stuff('단열재')).placeholder]).toEqual(['2', '100', '']);
  enter(field('열전도율', stuff('단열재')), '0.04');
  await until(() => told().includes('습기 저항을 넣어야 하는 재료: 단열재'));
  enter(field('습기 저항', stuff('단열재')), '1');
  await until(() => told().includes('부위 1가지 가운데 1가지에 맺힙니다.') && !save().disabled);
  expect([JSON.parse(localStorage.getItem('opencad-ifc.dew')!), JSON.parse(localStorage.getItem('opencad-ifc.thermal')!).lambda]).toEqual([{ inT: [20], inH: [50], outT: [-10], outH: [80], mu: { 단열재: 1 } }, { 단열재: 0.04 }]);
  enter(field('밖의 온도'), '-3 -1 5 12 18 22 25 25 20 14 7 0');
  await until(() => told().includes('켜 사이에 맺힌 물은 한 해 안에 모두 마릅니다.'));
  const form = document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!;
  form.value = 'csv';
  form.dispatchEvent(new Event('change'));
  await until(() => !save().disabled);
  save().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const lines = new TextDecoder().decode(await readBytes(saves[0]!)).split('\r\n');
  expect([lines.filter((l) => l.startsWith('달,WT1,벽,')).length, lines.find((l) => l.startsWith('부위,WT1,벽,'))!.includes('켜 사이에 맺힘'), lines.some((l) => l.startsWith('경계,WT1,벽,,') && l.includes('콘크리트 | 단열재'))]).toEqual([12, true, true]);

  open();
  await until(() => !!document.querySelector('.sheet-dlg fieldset') && !save().disabled);
  expect(field('밖의 온도').value).toBe('-3 -1 5 12 18 22 25 25 20 14 7 0');
  press('맺히는 데를 모형에 칠해 보기');
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('맺히는 데의 색:'));
});
