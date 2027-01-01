// @vitest-environment jsdom
/** 설비와 기구 앞에 비워 둘 자리의 창(121차 — spacedlg.ts · spacepicks.ts): 문서 메뉴에서 열어 규칙을 넣고, 틀린 줄은 까닭을 듣고, 앞을 모르는 기구의 앞을 고르고, 줄을 누르면 모형에서 그 기구와 상자를 본다. 셈은 spaces.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { SPACES_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { roomIfc } from './spaceroom';
import { takeRules } from './rulebench';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  // 떨어져 선 보일러의 위쪽 0.4 m에 상자가 있다
  const text = roomIfc([
    { cls: 'SLAB', name: '바닥판', at: [0, 0, 0], boxes: [[0, 0, -200, 6000, 5000, 0]] },
    { cls: 'BOILER', name: '보일러', at: [3000, 2000, 0], boxes: [[-300, -200, 0, 300, 200, 1500]] },
    { cls: 'FURNITURE', name: '상자', at: [3000, 2600, 0], boxes: [[-200, 0, 0, 200, 300, 500]] },
  ]);
  expect(await app.openFile(new File([text], '방.ifc'), '방.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
const dlg = (): HTMLElement => document.querySelector('.sheet-dlg')!;
const told = (): string => dlg()?.querySelector('.told')?.textContent ?? '';
const note = (): string => dlg().querySelector('[role="status"].note')!.textContent!;
const kept = (): unknown => JSON.parse(localStorage.getItem('opencad-ifc.spaces') ?? 'null');
const field = (text: string): HTMLSelectElement => [...dlg().querySelectorAll<HTMLElement>('label.field')].find((l) => l.textContent!.includes(text))!.querySelector('select')!;
const rows = (): string[] => [...dlg().querySelectorAll('button.walk-row')].map((b) => b.textContent!);

it('메뉴에서 열어 규칙을 넣고 앞을 고른다. 줄을 누르면 그 기구와 걸린 것만 남고 상자를 얹는다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '설비와 기구 앞에 비워 둘 자리(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(SPACES_HINT);
  item.click();
  await until(() => told().includes('규칙이 없어 아무것도 보지 않았습니다.'));
  const rules = dlg().querySelector('textarea')!;
  const enter = (v: string): void => ((rules.value = v), void rules.dispatchEvent(new Event('change')));
  enter('보일러 | 앞');
  expect([rules.getAttribute('aria-invalid'), note(), kept()]).toEqual(['true', '읽지 못한 줄 1: 무엇에 | 쪽 | 깊이 | 폭 | 높이 꼴로 넣어 주세요', null]);
  enter('소화전 | 앞 | 1000');
  await until(() => told().includes('규칙의 말에 맞는 설비나 기구가 없어'));
  enter('보일러 | 앞 | 1000');
  await until(() => told().includes('앞을 모르는 기구가 1개 있습니다.'));
  expect([kept(), rules.hasAttribute('aria-invalid'), rows().map((t) => t.includes('앞을 모름')), told().includes('0곳이 비어 있습니다.')]).toEqual([{ rules: [{ what: '보일러', side: 'front', deep: 1 }] }, false, [true], true]);
  // 앞을 도면의 위쪽으로 고르면 상자가 들어와 있고, 아래쪽이면 비어 있다. 줄은 자리를 지킨다
  const side = (word: string): void => ((s) => ((s.value = [...s.options].find((o) => o.textContent === word)!.value), void s.dispatchEvent(new Event('change'))))(field('보일러'));
  side('도면의 아래쪽');
  await until(() => told().includes('1곳이 비어 있습니다.'));
  expect([rows(), localStorage.getItem('opencad-ifc.fronts.3')!.includes('true')]).toEqual([[], true]);
  side('도면의 위쪽');
  await until(() => told().includes('무엇이 들어와 있는 자리가 1곳 있습니다.'));
  expect([localStorage.getItem('opencad-ifc.fronts.3')!.includes('true'), rows()[0]!.includes('남은 깊이 400 mm · 상자')]).toEqual([false, true]);
  // 규칙 파일의 것으로 바꾸면 이 창의 칸을 새로 만들고 다시 본다(129차)
  await takeRules('space', { rules: [{ what: '보일러', side: 'front', deep: 1.2 }] });
  expect([dlg().querySelector('textarea')!.value, kept()]).toEqual(['보일러 | 앞 | 1200', { rules: [{ what: '보일러', side: 'front', deep: 1.2 }] }]);
  await until(() => rows()[0]?.includes('1200') === true);
  dlg().querySelector<HTMLButtonElement>('button.walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('비워 둘 자리:'));
});
