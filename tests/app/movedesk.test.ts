// @vitest-environment jsdom
/** 설비를 꺼내 갈 길의 창(123차 — movedlg.ts): 문서 메뉴에서 열면 무엇을 옮길지와 값을 묻고, 나갈 문을 고르면 설비마다의 결과를 보이고, 틀린 값은 까닭을 듣고, 이슈로 보내고, 줄에서 평면으로 간다. 셈은 moves.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { MOVES_HINT } from '../../src/app/hints';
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
  const wall = (ring: ThermItem['ring'], holes: ThermItem['holes'] = []): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 2800, name: '벽', holes });
  const items: ThermItem[] = [
    { cls: 'SLAB', storey: 0, ring: box(-200, -3000, 5400, 7200), z: -200, h: 200, name: '판' }, wall(box(-200, -200, 5400, 200), [{ cls: 'DOOR', ring: box(1500, -200, 900, 200), z: 0, h: 2100, name: '현관', outer: true, op: 'SLIDING_TO_LEFT' }]),
    wall(box(-200, 0, 200, 4000)), wall(box(5000, 0, 200, 4000)), wall(box(-200, 4000, 5400, 200)),
    { cls: 'SPACE', storey: 0, name: '101', ring: box(0, 0, 5000, 4000), h: 2800 }, { cls: 'BOILER', storey: 0, name: '보일러', ring: box(3000, 2000, 1000, 800), z: 0, h: 1200 },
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

it('설비와 값과 나갈 문을 차례로 묻고, 모자란 여유와 떼면 나가는 것을 보이고, 이슈로 보내고, 줄을 누르면 평면으로 간다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '설비를 꺼내 갈 길(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(MOVES_HINT);
  item.click();
  await until(() => told().includes('무엇을 옮길지 적지 않아'));
  const rules = dialog().querySelector('textarea')!;
  const write = (v: string): void => ((rules.value = v), void rules.dispatchEvent(new Event('change')));
  write('보일러 | 큰');
  expect([rules.getAttribute('aria-invalid'), note()]).toEqual(['true', '읽지 못한 줄 1: 크기는 50 mm에서 30 m까지의 수로 넣거나 비워 주세요']);
  write('보일러');
  await until(() => told().includes('여유와 끄는 높이와 턱과'));
  for (const [k, v] of [['사방의 여유', '50'], ['끄는 높이', '100'], ['넘을 수 있는 턱', '20'], ['가장 가파른 물매', '1/12'], ['문의 높이에서 뺄 값', '50']] as const) enter(k, v);
  expect([enter('문의 폭에서 뺄 값', '900').getAttribute('aria-invalid'), note()]).toEqual(['true', '0 ~ 600 mm 안이어야 합니다']);
  // 900 − 60 = 840: 800은 지나지만 여유 50씩은 두지 못한다
  enter('문의 폭에서 뺄 값', '60');
  await until(() => told().includes('나갈 문이나 나갈 방을 고르면'));
  const pick = [...dialog().querySelectorAll<HTMLElement>('label.inline')].find((l) => l.textContent!.includes('현관'))!;
  expect(pick.textContent).toContain('바깥 문 · 폭 900 mm');
  pick.querySelector('input')!.click();
  // 줄은 셈하는 대로 먼저 나오고 요약은 다 셈한 뒤에 나온다
  await until(() => rows().length === 1 && told().includes('여유 없이만 나가는 설비가 1개'));
  expect([rows()[0], told().includes('여유 없이만 나가는 설비가 1개')]).toEqual([expect.stringMatching(/^M1 · 1층 · 보일러 \| 여유가 모자람 \| 나가는 데 .*현관 · .*사방의 여유 20 mm · P1 문의 폭 840 mm · 드는 값 900 mm · 모자람 60 mm .*현관$/), true]);
  [...dialog().querySelectorAll<HTMLElement>('label.inline')].find((l) => l.textContent!.includes('문짝과 문틀을 떼어도 됨'))!.querySelector('input')!.click();
  await until(() => rows()[0]?.includes('하나만 떼면 됨:') === true);
  expect(JSON.parse(localStorage.getItem('opencad-ifc.moves')!)).toEqual({ rules: [{ what: '보일러' }], gap: 0.05, lift: 0.1, step: 0.02, slope: expect.closeTo(1 / 12, 9), less: 0.06, drop: 0.05, leaf: true });
  [...dialog().querySelectorAll('button')].find((b) => b.textContent === '못 나가는 것을 이슈로 보내기')!.click();
  await until(() => note().startsWith('1건을 새 이슈로 적었습니다.'));
  dialog().querySelector<HTMLButtonElement>('button.walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('설비를 꺼내 갈 길:'));
});
