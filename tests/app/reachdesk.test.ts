// @vitest-environment jsdom
/** 감지기와 스프링클러가 닿는 범위의 창(122차 — reachdlg.ts): 문서 메뉴에서 열어 규칙을 넣고, 틀린 줄은 까닭을 듣고, 막지 않는 칸막이의 높이를 바꾸고, 줄을 누르면 모형에서 그 방과 비는 데를 본다. 셈은 reaches.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { REACHES_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, thermIfc } from './thermhouse';
import { takeRules } from './rulebench';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  // 6 × 4 m의 방 가운데를 거의 가르는 2 m 칸막이와, 왼쪽에만 감지기
  const text = thermIfc({ storeys: [{ name: '1층', z: 0 }], items: [
    { cls: 'WALL', storey: 0, ring: box(-200, -200, 6400, 4400), voids: [box(0, 0, 6000, 4000)], h: 2800 }, { cls: 'WALL', storey: 0, ring: box(3000, 0, 100, 4000), h: 2000 },
    { cls: 'SPACE', storey: 0, name: '거실', ring: box(0, 0, 6000, 4000), h: 2800 }, { cls: 'SENSOR', storey: 0, name: '연기 감지기', ring: box(1450, 1950, 100, 100), z: 2700, h: 50 },
  ] });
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
const kept = (): unknown => JSON.parse(localStorage.getItem('opencad-ifc.reaches') ?? 'null');
const rows = (): string[] => [...dlg().querySelectorAll('button.walk-row')].map((b) => b.textContent!);

it('메뉴에서 열어 규칙을 넣고 칸막이의 높이를 바꾼다. 줄을 누르면 그 방의 것만 남고 비는 데를 바닥에 깐다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '감지기와 스프링클러가 닿는 범위(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(REACHES_HINT);
  item.click();
  await until(() => told().includes('규칙이 없어 아무것도 보지 않았습니다.'));
  const rules = dlg().querySelector('textarea')!;
  const enter = (el: HTMLInputElement | HTMLTextAreaElement, v: string): void => ((el.value = v), void el.dispatchEvent(new Event('change')));
  enter(rules, '감지기 | * | 공 | 5000');
  expect([rules.getAttribute('aria-invalid'), note(), kept()]).toEqual(['true', '읽지 못한 줄 1: 닿는 법은 반지름 · 정사각형 · 걷는 거리 가운데 하나로 넣어 주세요', null]);
  enter(rules, '스프링클러 | * | 반지름 | 2300');
  await until(() => told().includes('규칙의 말에 맞는 기구가 없어'));
  enter(rules, '감지기 | * | 반지름 | 5000');
  await until(() => told().includes('덮이지 않은 데가 있는 방이 1개 있습니다.'));
  expect([kept(), rules.hasAttribute('aria-invalid'), rows().length, rows()[0]!.includes('막혀서 비는 데가 있음')]).toEqual([{ rules: [{ what: '감지기', rooms: '', way: 'round', reach: 5, block: 'wall' }] }, false, 1, true]);
  // 2 m 칸막이가 막지 않게 하면 다 덮인다. 0은 받지 않는다
  const low = [...dlg().querySelectorAll<HTMLElement>('label.field')].find((l) => l.textContent!.includes('막지 않는 칸막이의 높이'))!.querySelector('input')!;
  enter(low, '0');
  expect([low.getAttribute('aria-invalid'), note()]).toEqual(['true', '높이는 0보다 크고 10 m보다 작은 수로 넣어 주세요.']);
  enter(low, '2100');
  await until(() => told().includes('1줄이 넣은 값에서 벗어나지 않았습니다.'));
  expect([rows(), kept()]).toEqual([[], expect.objectContaining({ low: 2.1 })]);
  enter(low, '1800');
  await until(() => rows().length === 1);
  // 규칙 파일의 것으로 바꾸면 이 창의 칸을 새로 만든다(129차)
  await takeRules('reach', { rules: [{ what: '감지기', rooms: '', way: 'round', reach: 4.9, block: 'wall' }] });
  expect([dlg().querySelector('textarea')!.value, kept()]).toEqual(['감지기 | * | 반지름 | 4900 |  |  |  | 벽', expect.objectContaining({ rules: [{ what: '감지기', rooms: '', way: 'round', reach: 4.9, block: 'wall' }] })]);
  await until(() => rows().length === 1);
  dlg().querySelector<HTMLButtonElement>('button.walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('닿는 범위:'));
});
