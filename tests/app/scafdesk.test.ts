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
const wait = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });

it('값을 넣으면 면마다의 비계를 말하고, 면을 빼고 다시 넣고, 모형에 얹는다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '비계의 물량과 자리(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(SCAFFOLDS_HINT);
  item.click();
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
  [...dialog().querySelectorAll('button')].find((b) => b.textContent === '모형에서 보기')!.click();
  await wait(() => expect([document.querySelector('.sheet-dlg'), document.body.textContent!.includes('비계 지우기')]).toEqual([null, true]));
});
