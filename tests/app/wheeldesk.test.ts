// @vitest-environment jsdom
/** 바퀴로 갈 수 있는 길의 창(116차 — wheeldlg.ts): 문서 메뉴에서 열면 값을 묻고, 넣고 문을 고르면 방마다의 결과와 막는 것을 보이고, 틀린 값은 까닭을 듣고, 줄에서 평면으로 가고, 이슈로 보낸다. 셈은 wheels.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { WHEELS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, thermIfc, type ThermItem } from './thermhouse';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const wall = (ring: ThermItem['ring'], holes: ThermItem['holes'] = []): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 2700, name: '벽', holes });
  const items: ThermItem[] = [
    { cls: 'SLAB', storey: 0, ring: box(-200, -200, 8600, 3200), z: -200, h: 200, name: '판' }, wall(box(-200, -200, 8600, 200), [{ cls: 'DOOR', ring: box(1500, -200, 1000, 200), z: 0, h: 2100, name: '현관', outer: true }]),
    wall(box(4000, 0, 200, 3000), [{ cls: 'DOOR', ring: box(4000, 1000, 200, 740), z: 0, h: 2100, name: '방문' }]),
    { cls: 'SPACE', storey: 0, name: '101', ring: box(0, 0, 4000, 3000), h: 2700 }, { cls: 'SPACE', storey: 0, name: '102', ring: box(4200, 0, 4000, 3000), h: 2700 },
  ];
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
const rows = (): string[] => [...document.querySelectorAll('.sheet-dlg .walk-row')].map((r) => [...r.childNodes].map((n) => n.textContent).join(' | '));
const note = (): string => dialog().querySelector('[role="status"].note')!.textContent!;
const enter = (label: string, v: string): HTMLInputElement => {
  const el = [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!;
  el.value = v;
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  return el;
};
const open = (): void => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '바퀴로 갈 수 있는 길(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(WHEELS_HINT);
  item.click();
};

it('값과 들어가는 문을 묻고, 고르면 막는 것과 방을 보이고, 줄에서 평면으로 가고, 이슈로 보낸다. 고른 문은 다시 열어도 남는다', async () => {
  open();
  await until(() => told().includes('폭과 지름과 턱과 물매와'));
  expect([dialog().querySelector<HTMLButtonElement>('button.primary')!.disabled, rows()]).toEqual([true, []]);
  for (const [k, v] of [['지나는 것의 폭', '700'], ['돌 때 드는 지름', '1400'], ['넘을 수 있는 턱', '20'], ['가장 가파른 물매', '1/12']] as const) enter(k, v);
  expect([enter('문의 폭에서 뺄 값', '900').getAttribute('aria-invalid'), note()]).toEqual(['true', '0 ~ 600 mm 안이어야 합니다']);
  enter('문의 폭에서 뺄 값', '50');
  await until(() => told().includes('들어가는 문을 고르면 셈합니다.'));
  // 바깥 문이라고 적힌 것이 앞에 있다
  const doors = [...dialog().querySelectorAll<HTMLElement>('label.inline')].filter((l) => l.textContent!.includes('폭 '));
  expect(doors.map((d) => d.textContent)).toEqual([expect.stringMatching(/현관 바깥 문 · 폭 1000 mm$/), expect.stringMatching(/방문 폭 740 mm$/)]);
  doors[0]!.querySelector('input')!.click();
  await until(() => told().includes('방 2개 가운데 1개에 갈 수 있습니다.'));
  expect([rows(), JSON.parse(localStorage.getItem('opencad-ifc.wheels')!)]).toEqual([
    ['B1 · 1층 · 방문 | 문의 폭 | 지금 690 mm · 넣은 값 700 mm · 모자라는 값 10 mm · 이것만 고치면 되는 방 102', '1층 · 102 | 갈 수 없음 | B1 문의 폭 (690 mm → 700 mm) · 이것만 고치면 됨', '1층 · 101 | 갈 수 있음 | '],
    { wide: 0.7, turn: 1.4, step: 0.02, slope: 0.0833333333333, less: 0.05 },
  ]);
  [...dialog().querySelectorAll('button')].find((b) => b.textContent === '막는 것을 이슈로 보내기')!.click();
  await until(() => note().includes('막는 것 1곳을 새 이슈로 적었습니다.'));
  dialog().querySelector<HTMLButtonElement>('.walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('바퀴로 갈 수 있는 길:'));
  open();
  await until(() => rows().length === 3);
  document.querySelectorAll<HTMLButtonElement>('.sheet-dlg .walk-row')[1]!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('1층 · 102 · 갈 수 없음'));
});
