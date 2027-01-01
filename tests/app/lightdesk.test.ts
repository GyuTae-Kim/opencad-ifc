// @vitest-environment jsdom
/** 방마다 창의 넓이와 열리는 넓이의 창(125차 — lightdlg.ts): 문서 메뉴에서 열면 넓이와 몫을 보이고 빈 몫을 말하고, 바라는 몫과 여는 법의 몫을 넣으면 다시 셈하고, 틀린 값은 까닭을 듣고, 이슈로 보내고, 줄에서 그 층의 평면으로 간다. 셈은 lights.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { LIGHTS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, wall, walkIfc } from './walkhouse';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  // 바닥 12 m²에 미닫이 1.2 m²
  const text = walkIfc([{ name: '1층', z: 0, entrance: true, rooms: [{ ring: box(0, 0, 4000, 3000), no: '101', name: '거실' }], things: [
    { ring: wall([-200, -100], [4200, -100]), holes: [{ at: [500, -100], w: 900, outer: true, glazed: 0 }] }, { ring: wall([-200, 3100], [4200, 3100]), holes: [{ at: [2000, 3100], w: 1000, h: 1200, z: 900, name: '미서기', win: { panels: ['SLIDINGHORIZONTAL', 'SLIDINGHORIZONTAL'] } }] },
    { ring: wall([-100, 0], [-100, 3000]) }, { ring: wall([4100, 0], [4100, 3000]) }, { cls: 'SLAB', ring: box(-200, -200, 4400, 3400), z: -200, h: 200 },
  ] }]);
  expect(await app.openFile(new File([text], '집.ifc'), '집.ifc')).toBe(true);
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
const field = (label: string): HTMLInputElement | HTMLTextAreaElement => [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === label)!.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!;
const enter = (label: string, v: string): void => ((el) => ((el.value = v), void el.dispatchEvent(new Event('change'))))(field(label));
const button = (label: string): HTMLButtonElement => [...dialog().querySelectorAll('button')].find((b) => b.textContent === label)!;

it('바라는 몫과 여는 법의 몫을 넣으면 모자란 방과 넓이를 말하고, 이슈로 보내고, 줄을 누르면 평면으로 간다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '방마다 창의 넓이(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(LIGHTS_HINT);
  item.click();
  await until(() => told().includes('방 1줄과 창 1개를 셈했습니다.'));
  expect([told().includes('몫을 넣지 않아 열리거나 유리인 넓이를 모르는 것: 미닫이와 오르내리창'), rows()]).toEqual([true, []]);
  enter('바라는 몫', '거실 | 열');
  expect([field('바라는 몫').getAttribute('aria-invalid'), note()]).toEqual(['true', expect.stringMatching(/^읽지 못한 줄 1: 몫은 10이나 1\/10 꼴로/)]);
  enter('바라는 몫', '거실 | 1/10 | 1/20');
  await until(() => rows().length === 1);
  expect(rows()).toEqual([expect.stringMatching(/^1층 · 101 거실 \| 알 수 없음 \| 빛 드는 창 10 % \(바라는 몫 10 %\) · 열리는 창 알 수 없음 \(바라는 몫 5 %\)/)]);
  enter('미닫이와 오르내리창 (%)', '120');
  expect(note()).toBe('몫은 0에서 100까지의 수로 넣거나 비워 주세요.');
  enter('미닫이와 오르내리창 (%)', '45');
  // 1.2 × 0.45 = 0.54 m², 0.6에서 0.06이 모자란다
  await until(() => rows()[0]?.includes('넓이가 모자람') === true);
  expect(rows()[0]).toMatch(/열리는 창 4\.5 % \(바라는 몫 5 %\) · 모자란 넓이 0\.06 m² · G1: 열림을 채우려면 지금 높이로 폭을 더 112 mm$/);
  expect(JSON.parse(localStorage.getItem('opencad-ifc.daylight')!)).toEqual({ rows: [{ rooms: '거실', light: 0.1, open: 0.05 }], shares: { slide: 0.45 } });
  button('이슈로 보내기').click();
  await until(() => note().startsWith('1건을 새 이슈로 적었습니다.'));
  document.querySelector<HTMLButtonElement>('.sheet-dlg button.walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('창의 넓이:'));
});
