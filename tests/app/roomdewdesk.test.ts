// @vitest-environment jsdom
/** 방마다의 결로의 창(117차 — roomdewdlg.ts): 문서 메뉴에서 열면 방의 조건을 묻고, 표를 넣으면 맺히는 면을 보이고, 틀린 줄은 까닭을 듣고, 줄을 누르면 켜의 그림이 열리고, 거기서 평면으로 간다. 셈은 roomdew.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { ROOMDEWS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, thermIfc, type ThermItem } from './thermhouse';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  localStorage.setItem('opencad-ifc.thermal', JSON.stringify({ lambda: { 콘크리트: 2.3 }, film: { wall: 0.13, roof: 0.1, floor: 0.17, air: 0.04 } }));
  localStorage.setItem('opencad-ifc.dew', JSON.stringify({ outT: [-5], outH: [80], mu: { 콘크리트: 100 } }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const wall = (ring: ThermItem['ring']): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 2700, name: '벽', layers: [['콘크리트', 200]], way: ['x', 1] });
  const items = [wall(box(0, 0, 6600, 200)), wall(box(0, 3200, 6600, 200)), wall(box(0, 200, 200, 3000)), wall(box(6400, 200, 200, 3000)), wall(box(3200, 200, 200, 3000)), ...[[200, '욕실'], [3400, '창고']].map(([x, name]): ThermItem => ({ cls: 'SPACE', storey: 0, ring: box(x as number, 200, 3000, 3000), h: 2700, name: name as string }))];
  expect(await app.openFile(new File([thermIfc({ storeys: [{ name: '1층', z: 0 }], items })], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
const dialog = (): HTMLElement => document.querySelector<HTMLElement>('.sheet-dlg')!;
const told = (): string => dialog()?.querySelector('.told')?.textContent ?? '';
const notes = (): string => [...dialog().querySelectorAll('[role="status"].note')].map((n) => n.textContent).join('');
const rows = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg .walk-row')];

it('방의 조건을 묻고, 표를 넣으면 맺히는 면을 보이고, 줄에서 켜의 그림과 평면의 자리로 간다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '방마다의 결로 보기(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(ROOMDEWS_HINT);
  item.click();
  await until(() => told().includes('방의 온도와 상대습도를 넣으면 셈합니다.'));
  const table = dialog().querySelector('textarea')!;
  const enter = (v: string): void => {
    table.value = v;
    table.dispatchEvent(new Event('change'));
  };
  enter('욕실 | 24 | 80\n창고 | 추움 | 60');
  expect([table.getAttribute('aria-invalid'), notes()]).toEqual(['true', '읽지 못한 줄 2: 수로 넣어 주세요']);
  enter('욕실 | 24 | 80\n창고 | 5 | 60');
  await until(() => told().includes('방 2개 가운데 겉에 맺히는 방'));
  const own = rows().find((r) => r.textContent!.includes('욕실 · 벽 · 창고'))!;
  // 24 − 19 × 0.13 ÷ (0.26 + 0.2 ÷ 2.3) = 16.9 °C, 이슬점은 20.3 °C
  expect([own.textContent, JSON.parse(localStorage.getItem('opencad-ifc.roomdew')!)]).toEqual([expect.stringMatching(/겉에 맺힘.*겉의 온도 16\.9 °C · 이슬점 20\.3 °C/), { rooms: [{ word: '욕실', t: [24], h: [80] }, { word: '창고', t: [5], h: [60] }] }]);
  own.click();
  const place = dialog().querySelector<HTMLElement>('.dew-place')!;
  expect([own.getAttribute('aria-expanded'), place.hidden, place.querySelectorAll('svg path').length, place.querySelector('svg')!.getAttribute('aria-label')]).toEqual(['true', false, 2, expect.stringMatching(/^욕실 · 벽 · 창고 — 겉: 맺힘/)]);
  own.click();
  expect([own.getAttribute('aria-expanded'), place.childElementCount]).toEqual(['false', 0]);
  own.click();
  [...place.querySelectorAll('button')].find((b) => b.textContent === '평면에서 자리 보기')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('1층 · 욕실 · 벽 · 창고 · 겉: 맺힘'));
});
