// @vitest-environment jsdom
/** 주차 칸마다 댈 수 있는지의 창(136차 — baydlg.ts): 비운 것을 말하고, 차를 넣으면 칸마다 결과를 말하고, 칸을 누르면 대는 길을 그리고, 평면에 줄을 놓고, 모형에 얹고, 멈춘다. 셈은 bays.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { BAYS_HINT } from '../../src/app/hints';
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
  const text = walkIfc([{ name: 'B1', z: 0, things: [{ cls: 'SLAB', pt: 'FLOOR', name: '바닥', ring: box(-15_000, -8000, 40_000, 20_000), z: -300, h: 300 }, { cls: 'WALL', name: '맞은벽', ring: box(-15_000, 7000, 40_000, 200), z: 0, h: 2800 }, { cls: 'WALL', name: '뒷벽', ring: box(-15_000, -5400, 40_000, 200), z: 0, h: 2800 }], rooms: [{ no: 'P1', parking: true, ring: box(0, -5000, 2500, 5000) }, { no: 'P2', parking: true, ring: box(2500, -5000, 1800, 5000) }] }]);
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
const row = (label: string): HTMLElement => [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === label)!;
const enter = (label: string, v: string): void => ((el) => ((el.value = v), void el.dispatchEvent(new Event('change'))))(row(label).querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!);
const button = (text: string): HTMLButtonElement => [...dialog().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text)!;
const lines = (): string[] => [...dialog().querySelectorAll('.walk-row')].map((b) => [...b.querySelectorAll(':scope > span')].slice(0, 2).map((s) => s.textContent).join(' '));
const wait = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });
const open = (): void => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '주차 칸마다 댈 수 있는지(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(BAYS_HINT);
  item.click();
};

it('비운 것을 말하고, 값을 넣으면 칸마다 몇 번에 대는지 말하고, 칸을 누르면 길을 그리고, 평면에 줄을 놓고, 모형에 얹는다', async () => {
  open();
  await wait(() => expect(told()).toContain('넣지 않은 값이 있어 셈하지 않았습니다: 차의 길이'));
  const svg = dialog().querySelector<SVGSVGElement>('.plan-view')!;
  await wait(() => expect(svg.querySelectorAll('.bay-idle').length).toBe(2));
  for (const [k, v] of [['차의 길이', '4800'], ['차의 폭(거울을 뺀 것)', '1900'], ['거울까지의 폭', '2100'], ['차의 높이', '1700'], ['축간 거리', '2800'], ['앞바퀴 축에서 앞 끝까지', '900'], ['앞바퀴가 꺾이는 각(두 바퀴의 가운데)', '35'], ['옆으로 둘 틈', '200'], ['위로 둘 틈', '100'], ['문을 열 폭', '500']] as const) enter(k, v);
  await wait(() => expect(told()).toContain('넣지 않은 값이 있어 셈하지 않았습니다: 핸들을 끝까지 돌리는 동안 가는 거리'));
  enter('핸들을 끝까지 돌리는 동안 가는 거리', '0');
  await wait(() => expect(told()).toContain('칸 2개 가운데 1개에 넣은 틈을 두고 댈 수 있습니다.'));
  expect([told().includes('이 차보다 작은 칸이 1개 있습니다.'), lines(), svg.querySelectorAll('.bay-ok').length, svg.querySelectorAll('.bay-small').length]).toEqual([true, ['P2 칸이 차보다 작음', 'P1 1번에 댐'], 1, 1]);
  // 칸을 누르면: 들어오는 줄과 움직임의 번호와 선 자리
  const say = (): string => [...dialog().querySelectorAll('.hint[role="status"]')].at(-1)!.textContent!;
  const key = (k: string): boolean => svg.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('PageDown');
  expect([say().startsWith('P1 1번에 댐'), svg.querySelectorAll('.bay-end').length, [...svg.querySelectorAll('.step')].map((t) => t.textContent), svg.querySelectorAll('.bay.on').length]).toEqual([true, 1, ['1'], 1]);
  key('Escape');
  expect([say(), svg.querySelectorAll('.bay-end').length]).toEqual(['칸을 누르면 대는 길을 차례로 그립니다.', 0]);
  // 줄 놓기: 크기를 먼저 묻고, 두 점 사이를 폭으로 나눈다
  button('평면에 칸의 줄 놓기').click();
  expect(say()).toBe('놓을 칸의 폭과 길이를 먼저 넣어 주세요.');
  for (const [k, v] of [['놓을 칸의 폭', '2.5'], ['놓을 칸의 길이', '5']] as const) ((el) => ((el.value = v), el.dispatchEvent(new Event('input'))))(row(k).querySelector('input')!);
  button('평면에 칸의 줄 놓기').click();
  button('모두 보기').click();
  const [, , w, high] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: w * 10, height: high * 10 } as DOMRect);
  // 바닥은 x −15 ~ 25, y −8 ~ 12. 사방 4%(1.6)를 더한 그림
  const tap = (x: number, y: number): void => void ['pointerdown', 'pointerup'].forEach((t) => svg.dispatchEvent(new MouseEvent(t, { clientX: (x + 16.6) * 10, clientY: (13.6 - y) * 10, bubbles: true })));
  tap(-2, 0);
  tap(-10, 0.3);
  // 오른쪽에서 왼쪽으로 갔으니 칸은 왼쪽(아래)에 놓인다. 8 m에 셋
  await wait(() => expect(row('칸의 줄 (m)').querySelector('textarea')!.value).toBe('A | B1 | -2 | 0 | 180 | 2.5 | 5 | 3'));
  await wait(() => expect(told()).toContain('칸 5개 가운데 4개에 넣은 틈을 두고 댈 수 있습니다.'));
  // 모형에 얹으면 창이 닫힌다
  dialog().querySelectorAll<HTMLButtonElement>('.walk-row')[2]!.click();
  expect(button('모형에서 보기').disabled).toBe(false);
  button('모형에서 보기').click();
  await wait(() => expect([document.querySelector('.sheet-dlg'), document.body.textContent!.includes('길 지우기')]).toEqual([null, true]));
});
it('다시 열면 값이 남아 있고, 찾는 동안 멈출 수 있고, 다시 찾으면 같은 답이다', async () => {
  open();
  // 찾기 시작한 바로 뒤에 멈춘다
  await wait(() => expect(dialog() && button('멈추기')).toBeTruthy());
  button('멈추기').click();
  expect([told(), button('저장').disabled]).toEqual(['찾기를 멈췄습니다. 「다시 찾기」를 누르거나 값을 바꾸면 처음부터 다시 찾습니다.', true].map((v) => (typeof v === 'string' ? expect.any(String) : v)));
  await wait(() => expect(told()).toContain('찾기를 멈췄습니다.'));
  expect(lines()).toEqual([]);
  button('다시 찾기').click();
  await wait(() => expect(told()).toContain('칸 5개 가운데 4개에 넣은 틈을 두고 댈 수 있습니다.'));
  expect(JSON.parse(localStorage.getItem('opencad-ifc.bays')!)).toMatchObject({ door: 0.5, wind: 0, rows: [{ name: 'A', count: 3 }] });
});
