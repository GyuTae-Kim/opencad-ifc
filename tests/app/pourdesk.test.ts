// @vitest-environment jsdom
/** 콘크리트를 치는 구획의 창(130차 — pourdlg.ts · pourpad.ts · pourbar.ts): 문서 메뉴에서 열면 비운 것을 말하고, 단추로 묶음을 채우고, 평면을 눌러 선을 긋고, 틀린 줄은 까닭을 듣고, 구획의 줄에서 모형의 차례 보기로 간다. 셈은 pours.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { POURS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { segsOf } from '../../src/app/planarea';
import { pourUnit } from '../../src/app/pourbook';
import { PourPad } from '../../src/app/pourpad';
import { billIfc } from './billhouse';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const text = billIfc({ storeys: [{ name: '1층', z: 0 }, { name: '2층', z: 3000 }], items: [{ cls: 'SLAB', pt: 'FLOOR', storey: 1, boxes: [[0, 0, -200, 12_000, 8000, 200]], material: '콘크리트' }, { cls: 'COLUMN', storey: 0, boxes: [[0, 0, 0, 400, 400, 2800]], material: '콘크리트' }] });
  expect(await app.openFile(new File([text], '골조.ifc'), '골조.ifc')).toBe(true);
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
const field = (label: string): HTMLInputElement | HTMLTextAreaElement => [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === label)!.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!;
const enter = (label: string, v: string): void => ((el) => ((el.value = v), void el.dispatchEvent(new Event('change'))))(field(label));
const button = (label: string, box: ParentNode = document): HTMLButtonElement => [...box.querySelectorAll('button')].find((b) => b.textContent === label)!;
const wait = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });

it('묶음을 채우고 평면에 선을 그으면 구획과 차의 수를 말하고, 줄을 누르면 모형에서 차례대로 켜 본다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '콘크리트를 치는 구획(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(POURS_HINT);
  item.click();
  await wait(() => expect(dialog()?.textContent).toContain('함께 칠 것을 넣지 않아 나누지 않았습니다.'));
  button('층마다 바닥과 벽 · 기둥으로 채우기').click();
  // 바닥 96 × 0.2와 기둥 0.16 × 2.8
  await wait(() => expect(told()).toContain('구획 2개에 칠 콘크리트는 19.65 m³입니다.'));
  expect(field('함께 칠 것').value).toBe('1층 벽과 기둥 | 1층 | 벽, 기둥, 계단\n2층 바닥 | 2층 | 바닥판, 지붕판, 보');
  enter('나누는 선 (m)', '2층 바닥 | 6 | 1');
  expect([field('나누는 선 (m)').getAttribute('aria-invalid'), dialog().querySelector('[role="status"].note')!.textContent]).toEqual(['true', '나누는 선 (m) · 읽지 못한 줄 1: 칸의 수가 맞지 않습니다']);
  enter('나누는 선 (m)', '');
  // 평면: 묶음을 고르고, 글쇠로 십자를 옮겨 점을 찍고, 한 점은 누른다
  const pad = dialog().querySelector<SVGSVGElement>('.pour-plan')!;
  const pick = dialog().querySelector<HTMLSelectElement>('.pour-pad select')!;
  pick.value = [...pick.options].find((x) => x.textContent === '2층 바닥')!.value;
  pick.dispatchEvent(new Event('change'));
  const key = (k: string, n = 1): void => void Array.from({ length: n }, () => pad.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })));
  key('ArrowDown', 30);
  key('Enter');
  expect(button('이 선으로 나누기').disabled).toBe(true);
  vi.spyOn(pad, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 268.8, height: 188.8 } as DOMRect);
  // 그림의 너비 13.44 m, 높이 9.44 m: 화소마다 0.05 m. 가운데의 위 끝
  pad.dispatchEvent(new MouseEvent('click', { clientX: 135, clientY: 1, bubbles: true }));
  button('이 선으로 나누기').click();
  await wait(() => expect(told()).toContain('구획 3개'));
  expect(field('나누는 선 (m)').value).toBe('2층 바닥 | 6 | -0.72 | 6 | 8.67');
  enter('차 한 대의 양 (m³)', '6');
  enter('한 번에 칠 수 있는 양 (m³)', '9');
  await wait(() => expect([told().includes('차는 모두 5대입니다.'), rows().filter((r) => r.includes('한 번에 칠 양을 넘음')).length]).toEqual([true, 2]));
  expect(rows()[1]).toBe('2층 바닥-1 | 한 번에 칠 양을 넘음 | 9.6 m³ · 차 2대 · 한 번에 칠 양을 넘음 0.6 m³ · 거푸집 51.84 m² · 막음판 1.6 m²');
  // 돌려 쓰는 거푸집 한 벌
  enter('돌려 쓰는 거푸집', '바닥 | 2층 바닥-1, 2층 바닥-2');
  await wait(() => expect(told()).toContain('돌려 쓰는 한 벌(바닥)은 52 m²이고 2번 씁니다.'));
  expect(JSON.parse(localStorage.getItem('opencad-ifc.pours')!)).toMatchObject({ most: 9, truck: 6, lines: [{ group: '2층 바닥' }], kits: [{ name: '바닥', pours: ['2층 바닥-1', '2층 바닥-2'] }] });
  // 모형에서 차례대로
  dialog().querySelectorAll<HTMLButtonElement>('button.walk-row')[1]!.click();
  const bar = await vi.waitFor(() => document.querySelector<HTMLElement>('.plan-bar') ?? Promise.reject(new Error('막대 없음')), { timeout: 10_000 });
  expect([document.querySelector('.sheet-dlg'), bar.querySelector('.plan-when')!.textContent, button('다음 구획', bar).disabled]).toEqual([null, '2 / 3 · 2층 바닥-1', false]);
  button('다음 구획', bar).click();
  expect([bar.querySelector('.plan-when')!.textContent, button('다음 구획', bar).disabled, bar.textContent!.includes('이미 친 구획 1개')]).toEqual(['3 / 3 · 2층 바닥-2', true, true]);
  button('차례 보기 닫기', bar).click();
  expect(document.querySelector('.plan-bar')).toBeNull();
});
it('돌려 앉은 건물의 평면은 곧게 놓이고, 위에서 아래로 찍은 선은 건물의 짧은 쪽과 나란하다', () => {
  const [c, s] = [Math.cos(0.3), Math.sin(0.3)];
  const got: [number, number][][] = [];
  const pad = new PourPad(pourUnit(1), [100, 200], (_, l) => got.push(l));
  pad.show([{ name: '바닥', outline: segsOf([[0, 0], [20, 0], [20, 10], [0, 10]].flatMap(([x, y]) => [x! * c - y! * s, x! * s + y! * c])), posts: [], cells: [], seams: [] }]);
  const view = pad.el.querySelector<SVGSVGElement>('.pour-plan')!;
  // 20 × 10에 사방 1.2
  expect(view.getAttribute('viewBox')).toBe('0 0 22.400 12.400');
  vi.spyOn(view, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 224, height: 124 } as DOMRect);
  for (const [x, y] of [[62, 4], [60, 120]]) view.dispatchEvent(new MouseEvent('click', { clientX: x!, clientY: y!, bubbles: true }));
  button('이 선으로 나누기', pad.el).click();
  // 건물의 좌표로 x 5, y 10.8과 -0.8
  expect(got).toEqual([[[5, 10.8], [5, -0.8]].map(([x, y]) => [expect.closeTo(100 + x! * c - y! * s, 3), expect.closeTo(200 + x! * s + y! * c, 3)])]);
});
