// @vitest-environment jsdom
/** 비계의 물량과 자리의 창(131차 — scafdlg.ts): 문서 메뉴에서 열면 비운 것을 말하고, 값을 넣으면 길이와 넓이를 말하고, 틀린 값은 까닭을 듣고, 평면이나 목록에서 면을 빼고, 모형에 얹어 본다. 셈은 scaffolds.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { SCAFFOLDS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, thermIfc } from './thermhouse';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const text = thermIfc({ storeys: [{ name: '1층', z: 0 }, { name: '지붕', z: 3000 }], items: [{ cls: 'WALL', storey: 0, ring: box(0, 0, 10_000, 8000), h: 2800 }, { cls: 'SLAB', storey: 1, ring: box(0, 0, 10_000, 8000), z: -200, h: 200 }] });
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
const note = (): string => dialog().querySelector('[role="status"].note')!.textContent!;
const field = (label: string): HTMLInputElement => [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === label)!.querySelector('input')!;
const enter = (label: string, v: string): void => ((el) => ((el.value = v), void el.dispatchEvent(new Event('change'))))(field(label));
const rows = (): string[] => [...dialog().querySelectorAll('.walk-row')].map((r) => [...r.childNodes].map((n) => n.textContent).join(' | '));
const button = (text: string, at: ParentNode = dialog()): HTMLButtonElement => [...at.querySelectorAll('button')].find((b) => b.textContent === text)!;
const press = (text: string, at?: ParentNode): void => button(text, at).click();
const area = (label: string): HTMLTextAreaElement => [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === label)!.querySelector('textarea')!;
const write = (el: HTMLTextAreaElement, v: string): void => ((el.value = v), void el.dispatchEvent(new Event('change')));
const open = (): HTMLButtonElement => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '비계의 물량과 자리(PDF·DXF·CSV·XLSX)')!;
  item.click();
  return item;
};
const wait = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });

it('값을 넣으면 면마다의 비계를 말하고, 면을 빼고 다시 넣고, 모형에 얹는다', async () => {
  expect(open().title).toBe(SCAFFOLDS_HINT);
  await wait(() => expect(told()).toContain('넣지 않은 값이 있어 셈하지 않았습니다: 벽에서 떨어지는 거리 · 비계의 폭 · 기둥의 간격 · 단의 높이 · 맨 위가 더 올라가는 높이 · 땅의 높이'));
  // 파일의 단위(mm)로 넣는다
  for (const [k, v] of [['벽에서 떨어지는 거리', '300'], ['비계의 폭', '900'], ['기둥의 간격', '1800'], ['단의 높이', '1900'], ['맨 위가 더 올라가는 높이', '1000']] as const) enter(k, v);
  enter('땅의 높이(층의 높이와 같은 기준)', '-500');
  await wait(() => expect(told()).toContain('비계를 세울 면은 4개이고, 바깥 줄의 길이는 45.6 m, 넓이는 205.2 m²입니다.'));
  expect(rows()).toHaveLength(4);
  // 3.5 + 1은 1.9 m 세 단
  expect(rows()[0]).toBe('면 1 | 땅 위 | 12.4 m · 55.8 m² · 단 3 · 기둥 14개');
  enter('비계의 폭', '0');
  expect([field('비계의 폭').getAttribute('aria-invalid'), note()]).toEqual(['true', '0보다 크고 5000 mm 안이어야 합니다']);
  enter('비계의 폭', '900');
  // 평면의 면을 눌러 빼고, 목록의 단추로 되돌린다
  const plan = dialog().querySelector<SVGSVGElement>('.pour-plan')!;
  plan.querySelector('[data-face="1"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await wait(() => expect(told()).toContain('비계를 세울 면은 3개'));
  expect(JSON.parse(localStorage.getItem('opencad-ifc.scaffolds')!)).toMatchObject({ gap: 0.3, ground: -0.5, off: [[5, 0, -0.5]] });
  const flip = dialog().querySelector<HTMLButtonElement>('button[aria-label="면 1 세우지 않기"]')!;
  expect([flip.getAttribute('aria-pressed'), rows()[0]]).toEqual(['true', '면 1 | 세우지 않음 | ']);
  flip.click();
  await wait(() => expect(told()).toContain('비계를 세울 면은 4개'));
  enter('묶음의 가로 간격', '3600');
  enter('묶음의 세로 간격', '3800');
  await wait(() => expect(rows()[0]).toContain('묶음 4곳'));
  press('모형에서 보기');
  await wait(() => expect([document.querySelector('.sheet-dlg'), document.body.textContent!.includes('비계 지우기')]).toEqual([null, true]));
});
it('층마다 세우고 헐 날을 넣으면 가장 많은 때를 말하고, 틀린 줄의 까닭을 듣고, 막대로 그날의 비계를 모형에 얹는다(132차)', async () => {
  open();
  await wait(() => expect(told()).toContain('비계를 세울 면은 4개'));
  expect(button('모형에서 날짜별로 보기').hidden).toBe(true);
  const days = area('층마다 세우고 헐 날');
  press('층마다 한 줄씩 채우기');
  expect(days.value).toBe('1층 | - | -\n지붕 | - | -');
  await wait(() => expect(told()).toContain('세우는 날이 빈 층: 1층'));
  write(days, '1층 | 2027-03-09 | 2027-03-02');
  expect([days.getAttribute('aria-invalid'), note()]).toEqual(['true', '층마다 세우고 헐 날 · 읽지 못한 줄 1: 허는 날이 세우는 날보다 이름']);
  write(days, '* | 2027-03-02 | 2027-03-11');
  // 205.2 m² × 10일
  await wait(() => expect(told()).toContain('빌리는 넓이 × 날수: 2052 m²·일'));
  write(area('안쪽 비계를 세울 방'), '홀 | 가득');
  await wait(() => expect(told()).toContain('천장에서 발판까지 비울 높이가 비어'));
  expect(JSON.parse(localStorage.getItem('opencad-ifc.scaffolds')!)).toMatchObject({ days: [{ floor: '*', from: '2027-03-02', to: '2027-03-11' }], rooms: [{ rooms: '홀', way: 'full' }] });
  press('모형에서 날짜별로 보기');
  await wait(() => expect(document.querySelector('.plan-bar .plan-day')?.textContent).toBe('서 있는 비계 205.2 m² · 이날 세우는 것 205.2 m² · 가장 많음'));
  const bar = document.querySelector<HTMLElement>('.plan-bar')!;
  const meshes = (): number => view.scene!.meshes.filter((m) => m.id.startsWith('scaf ')).length;
  expect([bar.querySelector('.plan-when')!.textContent, meshes()]).toEqual(['2027-03-02 (화)', 1]);
  press('다음 바뀌는 날', bar);
  await wait(() => expect(bar.querySelector('.plan-day')!.textContent).toBe('서 있는 비계 0 m²'));
  expect([bar.querySelector<HTMLInputElement>('input[type="date"]')!.value, meshes()]).toEqual(['2027-03-12', 0]);
  press('막대 닫기', bar);
  expect(document.querySelector('.plan-bar')).toBeNull();
});
