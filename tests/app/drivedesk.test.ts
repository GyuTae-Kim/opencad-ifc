// @vitest-environment jsdom
/** 차가 들어가 도는 길의 창(135차 — drivedlg.ts): 비운 것을 말하고, 값을 넣으면 결과를 말하고, 틀린 값과 줄의 까닭을 듣고, 줄을 누르면 모형에 얹고 이슈로 보낸다. 셈은 drives.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { DRIVES_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, walkIfc } from './walkhouse';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const text = walkIfc([{ name: 'B1', z: 0, things: [{ cls: 'SLAB', pt: 'FLOOR', name: '바닥', ring: box(-6000, -4000, 24_000, 8000), z: -300, h: 300 }, { cls: 'COLUMN', name: 'C1', ring: box(4000, 1250, 500, 500), z: 0, h: 2800 }] }]);
  expect(await app.openFile(new File([text], '주차장.ifc'), '주차장.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
const dialog = (): HTMLElement => document.querySelector<HTMLElement>('.sheet-dlg')!;
const told = (): string => dialog()?.querySelector('.told')?.textContent ?? '';
const note = (): string => dialog().querySelector('[role="status"].note')!.textContent!;
const row = (label: string): HTMLElement => [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === label)!;
const field = (label: string): HTMLInputElement => row(label).querySelector('input')!;
const enter = (label: string, v: string, el: HTMLInputElement | HTMLTextAreaElement = field(label)): void => ((el.value = v), void el.dispatchEvent(new Event('change')));
const wait = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });
const open = (): void => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '차가 들어가 도는 길(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(DRIVES_HINT);
  item.click();
};

it('비운 것을 말하고, 값을 넣으면 남는 거리를 말하고, 줄을 누르면 쓸고 가는 자리를 모형에 얹는다. 값은 다시 열어도 남는다', async () => {
  open();
  await wait(() => expect(told()).toContain('넣지 않은 값이 있어 셈하지 않았습니다: 차의 길이 · 차의 폭(거울을 뺀 것)'));
  for (const [k, v] of [['차의 길이', '4800'], ['차의 폭(거울을 뺀 것)', '1900'], ['거울까지의 폭', '2100'], ['차의 높이', '1700'], ['축간 거리', '2800'], ['앞바퀴 축에서 앞 끝까지', '900'], ['앞바퀴가 꺾이는 각(두 바퀴의 가운데)', '35'], ['옆으로 둘 틈', '250'], ['위로 둘 틈', '100']] as const) enter(k, v);
  const ways = row('지나갈 점들 (m)').querySelector('textarea')!;
  enter('', '들어오는 길 | B1 | 0', ways);
  expect([ways.getAttribute('aria-invalid'), note()]).toEqual(['true', '지나갈 점들 (m) · 읽지 못한 줄 1: X와 Y가 짝이 맞지 않습니다']);
  enter('', '들어오는 길 | B1 | 0 | 0 | 10 | 0', ways);
  // 기둥의 면 1.25 − 거울까지의 폭의 반 1.05
  await wait(() => expect(told()).toContain('길 1개 가운데 0개가 넣은 틈을 두고 지나갑니다.'));
  expect(told()).toContain('닿지는 않지만 넣은 틈이 모자라는 길이 1개 있습니다.');
  const line = (): HTMLButtonElement => dialog().querySelector<HTMLButtonElement>('.walk-row')!;
  expect([line().querySelectorAll('span')[1]!.textContent, /C1 · .*(199|200) mm 남음/.test(line().textContent!), dialog().querySelectorAll('.pour-plan .drive-area').length, note()]).toEqual(['넣은 틈이 모자람', true, 1, '']);
  enter('옆으로 둘 틈', '-5');
  expect([field('옆으로 둘 틈').getAttribute('aria-invalid'), note()]).toEqual(['true', '옆으로 둘 틈 · 0 이상이고 3000 이하여야 합니다']);
  enter('옆으로 둘 틈', '150');
  await wait(() => expect(told()).toContain('길 1개 가운데 1개가 넣은 틈을 두고 지나갑니다.'));
  enter('앞바퀴 축에서 앞 끝까지', '2500');
  await wait(() => expect(told()).toContain('축간 거리와 앞으로 나온 길이를 더한 것이 차의 길이보다 깁니다.'));
  const list = (): boolean => !![...dialog().querySelectorAll('details')].find((d) => d.querySelector('summary')!.textContent === '길마다의 결과')!.hidden;
  expect(list()).toBe(true);
  enter('앞바퀴 축에서 앞 끝까지', '900');
  await wait(() => expect(list()).toBe(false));
  line().click();
  await wait(() => expect([document.querySelector('.sheet-dlg'), document.body.textContent!.includes('길 지우기')]).toEqual([null, true]));
  open();
  await wait(() => expect(dialog() && field('차의 길이').value).toBe('4800'));
  expect(row('지나갈 점들 (m)').querySelector('textarea')!.value).toBe('들어오는 길 | B1 | 0 | 0 | 10 | 0');
});
