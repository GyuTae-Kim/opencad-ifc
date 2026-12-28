// @vitest-environment jsdom
/** 배수관의 물매와 고이는 자리의 창(120차 — draindlg.ts): 문서 메뉴에서 열어 계통과 물매를 넣고, 틀린 줄은 까닭을 듣고, 나가는 관을 고르고, 걸린 줄을 누르면 모형에서 그 관과 이어진 관만 본다. 셈은 drains.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { DRAINS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { plantIfc, type Item, type P3 } from './plant';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  // 1%로 내려가다 가운데에서 20 오르는 세 관. 계통의 이름으로는 배수인지 알 수 없다
  const pipe = (name: string, a: P3, b: P3): Item => ({ name, path: [a, b], sec: { d: 100, t: 3 }, systems: ['S-1'] });
  expect(await app.openFile(new File([plantIfc([pipe('위', [0, 0, 2000], [3000, 0, 1970]), pipe('가운데', [3000, 0, 1970], [5000, 0, 1990]), pipe('아래', [5000, 0, 1990], [9000, 0, 1950]), pipe('먼 관', [0, 5000, 2000], [3000, 5000, 1970])])], '관.ifc'), '관.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
const dlg = (): HTMLElement => document.querySelector('.sheet-dlg')!;
const told = (): string => dlg()?.querySelector('.told')?.textContent ?? '';
const kept = (): unknown => JSON.parse(localStorage.getItem('opencad-ifc.drainpipes') ?? 'null');
const boxOf = (text: string): HTMLInputElement => [...dlg().querySelectorAll<HTMLElement>('label.inline')].find((l) => l.textContent!.includes(text))!.querySelector('input')!;
const rows = (): string[] => [...dlg().querySelectorAll('button.walk-row')].map((b) => b.textContent!);

it('메뉴에서 열어 계통을 켜고 물매를 넣고 나가는 관을 고른다. 걸린 줄을 누르면 그 관과 이어진 관만 보인다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '배수관의 물매와 고이는 자리(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(DRAINS_HINT);
  item.click();
  await until(() => told().includes('볼 계통을 골라 주세요.'));
  boxOf('S-1').click();
  await until(() => told().includes('배수관 4개 가운데 1개가 걸렸습니다.'));
  expect([told().includes('거꾸로 기운 관이 1개 있습니다.'), told().includes('가장 깊은 데는 20 mm입니다.'), kept(), rows().map((t) => /거꾸로 기욺|물이 고임/.exec(t)?.[0])]).toEqual([true, true, { systems: { 'S-1': true } }, ['거꾸로 기욺', '물이 고임']]);
  const least = dlg().querySelector('textarea')!;
  const enter = (v: string): void => ((least.value = v), void least.dispatchEvent(new Event('change')));
  enter('100 | 2');
  expect([least.getAttribute('aria-invalid'), dlg().querySelector('[role="status"].note')!.textContent]).toEqual(['true', '읽지 못한 줄 1: 물매는 2%나 1/50 꼴로 넣어 주세요']);
  enter('100 | 1/50');
  await until(() => told().includes('넣은 물매보다 덜 기운 관이 3개 있습니다.'));
  expect(kept()).toEqual({ least: [{ d: 0.1, slope: 0.02 }], systems: { 'S-1': true } });
  // 위의 관으로 나간다고 고르면 뒤집힌다
  const out = boxOf('· 위');
  out.click();
  await until(() => told().includes('고른 나가는 끝까지 이어지지 않은 관들이 1묶음 있습니다.') && told().includes('거꾸로 기운 관이 2개 있습니다.'));
  expect([localStorage.getItem('opencad-ifc.outfalls')!.includes('true'), boxOf('· 위').checked]).toEqual([true, true]);
  [...dlg().querySelectorAll<HTMLButtonElement>('button.walk-row')].find((b) => b.textContent!.includes('거꾸로 기욺'))!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('배수관:'));
});
