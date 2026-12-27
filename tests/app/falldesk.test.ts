// @vitest-environment jsdom
/** 떨어질 수 있는 가장자리의 창(115차 — falldlg.ts): 문서 메뉴에서 열면 높이를 묻고, 넣으면 가장자리의 줄을 보이고, 틀린 값은 까닭을 듣고, 줄을 누르면 평면에서 자리를 보고, 이슈로 보내고, 모형에 칠한다. 셈은 falls.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { FALLS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, thermIfc, type ThermItem } from './thermhouse';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  // 3 m 위의 판 5 × 4 m: 남쪽에만 높이 900의 난간, 나머지 세 변은 비었다
  const items: ThermItem[] = [{ cls: 'SLAB', storey: 0, ring: box(-3000, -3000, 12_000, 12_000), z: -200, h: 200, name: '마당' }, { cls: 'SLAB', storey: 1, ring: box(0, 0, 5000, 4000), z: -200, h: 200, name: '옥상 마당' }, { cls: 'SPACE', storey: 1, name: '201', ring: box(0, 0, 5000, 4000), h: 2500 }, { cls: 'RAILING', storey: 1, ring: box(0, 50, 5000, 50), z: 0, h: 900, name: '난간' }];
  expect(await app.openFile(new File([thermIfc({ storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }], items })], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
const told = (): string => document.querySelector('.sheet-dlg .told')?.textContent ?? '';
const save = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
const button = (text: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === text)!;
const rows = (): string[] => [...document.querySelectorAll('.sheet-dlg .walk-row')].map((r) => [...r.childNodes].map((n) => n.textContent).join(' | '));
const enter = (label: string, v: string): HTMLInputElement => {
  const el = [...document.querySelectorAll<HTMLElement>('.sheet-dlg label.field')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!;
  el.value = v;
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  return el;
};
const note = (): string => document.querySelector('.sheet-dlg [role="status"].note')!.textContent!;
const open = (): void => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '떨어질 수 있는 가장자리(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(FALLS_HINT);
  item.click();
};

it('높이를 묻고, 넣으면 가장자리를 보이고, 줄에서 평면으로 가고, 이슈로 보내고, 모형에 칠한다', async () => {
  open();
  await until(() => told().includes('떨어지는 높이와 막는 높이를 넣으면 셈합니다.'));
  expect([save().disabled, rows()]).toEqual([true, []]);
  enter('이보다 많이 떨어지는 데', '500');
  await until(() => told().includes('떨어지는 높이와 막는 높이를 넣으면 셈합니다.'));
  expect([enter('막는 것의 높이', '4000').getAttribute('aria-invalid'), note()]).toEqual(['true', '0보다 크고 3000 mm 안이어야 합니다']);
  enter('막는 것의 높이', '1100');
  await until(() => told().includes('막히지 않은 가장자리 2곳을 찾았습니다.') && !save().disabled);
  expect([rows(), JSON.parse(localStorage.getItem('opencad-ifc.falls')!)]).toEqual([['F1 · 2층 · 옥상 마당 | 막은 것이 없음 | 길이 12800 mm · 떨어지는 높이 3000 mm', 'F2 · 2층 · 난간 | 막은 것이 낮음 | 길이 5200 mm · 떨어지는 높이 3000 mm · 막은 높이 900 mm'], { drop: 0.5, high: 1.1 }]);
  button('이슈로 보내기').click();
  await until(() => note().includes('가장자리 2곳을 새 이슈로 적었습니다.'));
  // 바닥이 이어진 것으로 볼 거리를 비우고 낮은 값을 넣으면 난간은 된다
  enter('막는 것의 높이', '900');
  await until(() => told().includes('막히지 않은 가장자리 1곳을 찾았습니다.') && !save().disabled);
  document.querySelector<HTMLButtonElement>('.sheet-dlg .walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('떨어질 수 있는 가장자리:'));
  open();
  await until(() => rows().length === 1);
  button('모형에 칠해 보기').click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('가장자리의 색:'));
});
