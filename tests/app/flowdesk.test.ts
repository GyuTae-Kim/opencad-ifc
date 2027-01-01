// @vitest-environment jsdom
/** 덕트의 바람 빠르기와 압력의 창(124차 — flowdlg.ts): 문서 메뉴에서 열면 송풍기마다의 풍량을 말하고, 풍량을 모르는 끝을 짚고, 넣은 값으로 다시 셈하고, 틀린 줄은 까닭을 듣고, 이슈로 보내고, 모형을 칠하거나 줄에서 그 구간으로 간다. 셈은 flows.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { FLOWS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { plantIfc } from './plant';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const text = plantIfc([
    { cls: 'FAN', name: '팬', box: [[-600, -300, 2700], [600, 600, 600]] }, { cls: 'DUCTSEGMENT', name: 'D1', path: [[0, 0, 3000], [2000, 0, 3000]], sec: { w: 400, h: 200 } },
    { cls: 'DUCTFITTING', pre: 'JUNCTION', name: 'T', pieces: [[[2000, 0, 3000], [2400, 0, 3000], { w: 400, h: 200 }], [[2200, 0, 3000], [2200, 300, 3000], { d: 160 }]] },
    { cls: 'DUCTSEGMENT', name: 'D2', path: [[2400, 0, 3000], [5000, 0, 3000]], sec: { w: 400, h: 200 } }, { cls: 'AIRTERMINAL', pre: 'DIFFUSER', type: 'VD 300', name: '디퓨저 1', box: [[5000, -75, 2925], [150, 150, 150]], flow: 300 },
    { cls: 'DUCTSEGMENT', name: 'D3', path: [[2200, 300, 3000], [2200, 2000, 3000]], sec: { d: 160 } }, { cls: 'AIRTERMINAL', pre: 'GRILLE', type: 'RG 200', name: '그릴 1', box: [[2125, 2000, 2925], [150, 150, 150]] },
  ], { flowUnit: 'm3/h' });
  expect(await app.openFile(new File([text], '덕트.ifc'), '덕트.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
const dialog = (): HTMLElement => document.querySelector<HTMLElement>('.sheet-dlg')!;
const told = (): string => dialog()?.querySelector('.told')?.textContent ?? '';
const rows = (): string[] => [...document.querySelectorAll('.sheet-dlg .walk-row')].filter((r) => !r.textContent!.includes('바꾼 것 지우기')).map((r) => [...r.childNodes].map((n) => n.textContent).join(' | '));
const note = (): string => dialog().querySelector('[role="status"].note')!.textContent!;
const field = <T extends HTMLInputElement | HTMLTextAreaElement>(label: string): T => [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === label)!.querySelector<T>('input, textarea')!;
const enter = (label: string, v: string): void => ((el) => ((el.value = v), void el.dispatchEvent(new Event('change'))))(field(label));
const button = (label: string): HTMLButtonElement => [...dialog().querySelectorAll('button')].find((b) => b.textContent === label)!;
const open = (): void => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '덕트의 바람 빠르기와 압력(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(FLOWS_HINT);
  item.click();
};

it('모르는 끝을 짚고, 넣은 풍량과 한계와 계수로 다시 셈하고, 송풍기를 끄면 고르라고 하고, 이슈와 칠과 줄에서 모형으로 간다', async () => {
  open();
  await until(() => told().includes('N1 팬 · 풍량 ≥ 300 m³/h'));
  expect([told().includes('풍량을 모르는 끝이 1개'), dialog().textContent!.includes('아직 풍량을 모르는 끝: RG 200 × 1'), rows()]).toEqual([true, true, [expect.stringMatching(/^X1 · 1층 \| 끝의 풍량을 모름 \| RG 200$/)]]);
  enter('끝마다의 풍량', '그릴 | 많이');
  expect([field('끝마다의 풍량').getAttribute('aria-invalid'), note()]).toEqual(['true', '읽지 못한 줄 1: 값을 읽지 못했거나 넣을 수 있는 크기를 벗어났습니다']);
  enter('끝마다의 풍량', 'RG | 250');
  await until(() => told().includes('N1 팬 · 풍량 550 m³/h') && told().includes('공기의 온도를 넣으면'));
  enter('공기의 온도(°C)', '500');
  expect([field('공기의 온도(°C)').getAttribute('aria-invalid'), note()]).toEqual(['true', '이 칸에 넣을 수 있는 크기를 벗어났습니다']);
  enter('공기의 온도(°C)', '20');
  enter('끝 덕트', '3');
  enter('이음의 손실 계수', '티 | 0.1 | 0.8');
  enter('기기의 압력', '디퓨저 | 20');
  enter('안벽의 거칠기', '0.15');
  await until(() => /내야 할 압력 2\d(\.\d)? Pa/.test(told()) && rows().length === 1);
  expect(rows()).toEqual([expect.stringMatching(/^D3 · 1층 · 계통 없음 \| 빠르기가 넘침 \| 끝 덕트 · Ø160 · 풍량 250 m³\/h · 빠르기 3\.45 m\/s · 한계 3 m\/s · 한계에 드는 크기 Ø172$/)]);
  expect(JSON.parse(localStorage.getItem('opencad-ifc.airflow')!)).toEqual({ ends: [{ what: 'RG', v: 250 / 3600 }], temp: 20, tail: 3, coef: [{ what: '티', v: 0.1, side: 0.8 }], drop: [{ what: '디퓨저', v: 20 }], rough: [{ what: '*', v: 1.5e-4 }] });
  enter('둥근 덕트의 안지름', '200, 큰 것');
  expect([field('둥근 덕트의 안지름').getAttribute('aria-invalid'), note()]).toEqual(['true', '읽지 못한 크기: 큰']);
  enter('둥근 덕트의 안지름', '160, 180, 200');
  await until(() => /넘은 덕트를 모두 표의 크기로 바꾸면 N1 2\d\.\d → 2\d\.\d Pa/.test(told()));
  // 직접 바꾸기: 넣은 것을 표에서 고른 것과 나눠 말하고, 지우면 처음으로 돌아간다(126차)
  const before = told();
  const which = [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === '바꿀 덕트')!.querySelector('select')!;
  which.value = [...which.options].find((x) => x.textContent!.startsWith('D2 '))!.value;
  enter('바꿀 크기(mm)', '크게');
  expect([field('바꿀 크기(mm)').getAttribute('aria-invalid'), note()]).toEqual(['true', '크기는 둥근 덕트면 250, 네모 덕트면 400x200 꼴로 넣어 주세요.']);
  enter('바꿀 크기(mm)', '200x150');
  await until(() => told().includes('직접 바꾼 덕트만 바꾸면 N1') && told().includes('표에서 고른 것까지 모두 바꾸면 N1'));
  const undo = [...dialog().querySelectorAll<HTMLButtonElement>('.walk-row')].find((b) => b.textContent!.includes('바꾼 것 지우기'))!;
  expect([undo.textContent, field('바꿀 크기(mm)').value, localStorage.getItem('opencad-ifc.airsizes')]).toEqual(['D2 · 400×200 → 200×150바꾼 것 지우기', '', expect.stringContaining('200x150')]);
  undo.click();
  await until(() => told() === before);
  expect(localStorage.getItem('opencad-ifc.airsizes')).toBe('[]');
  button('이슈로 보내기').click();
  await until(() => note().startsWith('1건을 새 이슈로 적었습니다.'));
  const fan = [...dialog().querySelectorAll<HTMLElement>('label.inline')].find((l) => l.textContent!.startsWith('팬'))!.querySelector('input')!;
  fan.click();
  await until(() => dialog().textContent!.includes('바람을 미는 송풍기나 공조기를 찾지 못했습니다.'));
  fan.click();
  await until(() => rows().length === 1);
  button('모형을 빠르기로 칠하기').click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('바람의 빠르기:'));
  open();
  await until(() => rows().length === 1);
  document.querySelector<HTMLButtonElement>('.sheet-dlg button.walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('덕트:'));
});
