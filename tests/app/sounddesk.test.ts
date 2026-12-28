// @vitest-environment jsdom
/** 방과 방 사이의 소리의 창(118차 — sounddlg.ts): 문서 메뉴에서 열면 바라는 값과 부위마다의 값을 묻고, 틀린 줄은 까닭을 듣고, 넣으면 다시 합치고, 이슈로 보내고, 줄을 누르면 그 층의 평면으로 간다. 셈은 sounds.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { SOUNDS_HINT } from '../../src/app/hints';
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
  const wall = (ring: ThermItem['ring'], type: string, h = 2700): ThermItem => ({ cls: 'WALL', storey: 0, ring, h, name: '벽', type });
  const items = [wall(box(0, 0, 6600, 200), '외벽'), wall(box(0, 3200, 6600, 200), '외벽'), wall(box(0, 200, 200, 3000), '외벽'), wall(box(6400, 200, 200, 3000), '외벽'), wall(box(3200, 200, 200, 3000), '칸막이', 2400), { cls: 'SLAB', storey: 0, ring: box(0, 0, 6600, 3400), z: 2700, h: 200, name: '판' } as ThermItem, ...[[200, '침실'], [3400, '거실']].map(([x, name]): ThermItem => ({ cls: 'SPACE', storey: 0, ring: box(x as number, 200, 3000, 3000), h: 2400, name: name as string }))];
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
const row = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('.sheet-dlg .walk-row')!;
const change = (el: HTMLInputElement | HTMLTextAreaElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change'));
};

it('바라는 값과 벽의 값을 넣으면 합치고, 천장 속으로 이어진 짝을 말하고, 이슈로 보내고 자리로 간다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '방과 방 사이의 소리(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(SOUNDS_HINT);
  item.click();
  await until(() => told().includes('방의 갈래끼리 바라는 값을 넣으면 모자란 짝을 찾습니다.'));
  const table = dialog().querySelector('textarea')!;
  change(table, '침실 | 거실');
  expect([table.getAttribute('aria-invalid'), notes()]).toEqual(['true', '읽지 못한 줄 1: 방과 맞은쪽 방과 바라는 값의 세 칸이 있어야 합니다']);
  change(table, '침실 | 거실 | 45');
  await until(() => row().textContent!.includes('바라는 값 45 dB'));
  expect(row().textContent).toMatch(/값이 빠짐.*벽이 위에 닿지 않음 0\.9 m² · 값을 넣지 않은 부위: WT/);
  const db = [...dialog().querySelectorAll<HTMLInputElement>('.mold-list input')][0]!;
  change(db, '500');
  expect([db.getAttribute('aria-invalid'), notes()]).toEqual(['true', '1에서 100까지의 수로 넣어 주세요']);
  change(db, '50');
  await until(() => row().textContent!.includes('뚫린 틈이 있음'));
  expect([row().textContent, JSON.parse(localStorage.getItem('opencad-ifc.sound')!).wants]).toEqual([expect.stringMatching(/^S1 · 1층 · 침실 ↔ 거실뚫린 틈이 있음 · < 50 dB · 바라는 값 45 dB/), [{ a: '침실', b: '거실', db: 45 }]]);
  [...dialog().querySelectorAll('button')].find((b) => b.textContent === '고칠 짝을 이슈로 보내기')!.click();
  await until(() => notes().includes('두 방의 짝 1개를 새 이슈로 적었습니다.'));
  row().click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('S1 · 1층 · 침실 ↔ 거실 · 뚫린 틈이 있음'));
});
