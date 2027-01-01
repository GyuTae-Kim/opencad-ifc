// @vitest-environment jsdom
/** 덕트·배관 행거의 창(126차 — hangdlg.ts): 문서 메뉴에서 열면 비운 값을 말하고, 간격과 끝의 거리를 넣으면 수를 말하고, 틀린 값은 까닭을 듣고, 막힌 데를 짚어 이슈로 보내고, 줄에서 모형의 달대로 간다. 셈은 hangs.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { HANGS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { plantIfc } from './plant';
import { takeRules } from './rulebench';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const text = plantIfc([{ name: '급수관', path: [[0, 0, 2500], [7000, 0, 2500]], sec: { d: 100 } }, { cls: 'SLAB', name: '2층 바닥', box: [[-1000, -2000, 3000], [9000, 4000, 200]], voids: [[3000, -500, 3500, 1000]] }]);
  expect(await app.openFile(new File([text], '배관.ifc'), '배관.ifc')).toBe(true);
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
const tick = (label: string): void => [...dialog().querySelectorAll<HTMLElement>('label.inline')].find((l) => l.textContent === label)!.querySelector('input')!.click();
const button = (label: string): HTMLButtonElement => [...dialog().querySelectorAll('button')].find((b) => b.textContent === label)!;

it('간격과 끝의 거리를 넣으면 수와 막힌 데를 말하고, 이슈로 보내고, 줄을 누르면 모형에서 달대를 보인다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '덕트·배관 행거(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(HANGS_HINT);
  item.click();
  await until(() => dialog()?.textContent!.includes('가장 먼 간격을 넣지 않아 셈하지 않았습니다.') === true);
  enter('종류와 크기마다의 간격', '배관 | 큰 것 | 3000');
  expect([field('종류와 크기마다의 간격').getAttribute('aria-invalid'), note()]).toEqual(['true', expect.stringMatching(/^읽지 못한 줄 1: 크기는 -50이나 50-100이나/)]);
  enter('종류와 크기마다의 간격', '배관 | 50- | 3000');
  await until(() => dialog().textContent!.includes('끝과 기기에서 첫 행거까지의 거리를 넣지 않아'));
  enter('끝과 기기에서 첫 행거까지 (mm)', '-5');
  expect(note()).toBe('길이는 0보다 크고 200 m보다 작은 수로 넣거나 비워 주세요.');
  enter('끝과 기기에서 첫 행거까지 (mm)', '500');
  await until(() => told().includes('곧은 줄 1개에 더할 행거는 3개입니다.'));
  // 구멍이 3000 ~ 6500: 2980과 6520에 하나씩, 그 사이 3540이 넘친다
  expect([told().includes('달 데가 없어 간격을 넘긴 데가 1곳'), rows()]).toEqual([true, [expect.stringMatching(/^X1 · 1층 · L1 · 급수관 · Ø100 \| 간격을 넘긴 데 \| 두 행거의 사이 3540 mm · 넘지 말 거리 3000 mm · 위에 아무것도 없음/)]]);
  enter('달대의 가장 긴 길이 (mm)', '400');
  await until(() => rows().length === 2);
  expect(rows()[1]).toMatch(/\| 긴 달대 \| 달대의 길이 450 · 넣은 길이 400 mm · H1, H2, H3$/);
  tick('바닥판과 지붕의 밑에 달기');
  await until(() => rows()[0]?.includes('하나도 달 수 없음') === true);
  tick('바닥판과 지붕의 밑에 달기');
  await until(() => rows().length === 2);
  expect(JSON.parse(localStorage.getItem('opencad-ifc.hangers')!)).toEqual({ rows: [{ what: '배관', from: 0.05, gap: 3 }], tip: 0.5, most: 0.4 });
  button('이슈로 보내기').click();
  await until(() => note().startsWith('2건을 새 이슈로 적었습니다.'));
  // 무게를 넣으면 넣은 허용을 넘은 것을 말한다(130차)
  enter('관마다의 무게', '배관 | 100 | 무거움');
  expect(note()).toBe('읽지 못한 줄 1: 무게는 「12.5」나 「두께 x 재료의 단위 무게 + 속의 단위 무게」 꼴의 수로 넣어 주세요');
  enter('관마다의 무게', '배관 | 100 | 10');
  enter('따로 무거운 것 (kg)', '밸브 | 0');
  expect(note()).toBe('읽지 못한 줄 1: 무게는 0보다 큰 수로 넣어 주세요');
  enter('행거 하나가 받아도 되는 무게 (kg)', '30');
  await until(() => rows().some((r) => r.includes('| 무거운 행거 | 받는 무게 ')));
  enter('관마다의 무게', '');
  await until(() => rows().length === 2);
  // 규칙 파일의 것으로 바꾸면 이 창의 칸을 새로 만들고 다시 셈한다(129차)
  await takeRules('hang', { rows: [{ what: '배관', from: 0.05, gap: 3 }], tip: 0.5, most: 0.39 });
  expect(field('달대의 가장 긴 길이 (mm)').value).toBe('390');
  await until(() => rows()[1]?.includes('넣은 길이 390 mm') === true);
  document.querySelector<HTMLButtonElement>('.sheet-dlg button.walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('행거:'));
});
