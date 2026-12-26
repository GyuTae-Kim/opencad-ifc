// @vitest-environment jsdom
/** 방화구획도의 창(106차 — firedlg.ts): 읽지 못한 등급에 분을 넣고, 방에 구획의 이름을 붙이고, 그 구획선의 벽에 등급을 적고, 뚫린 데를 현장 점검으로 보내고, 구획의 이름을 파일의 존으로 적고(107차), 뚫린 데의 자리를 본다. 셈은 fires.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { FIRES_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { box, fireIfc, type FireThing } from './firehouse';
import { asViewer, client, Seen3d } from './house';

let app: IfcApp;
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const wall = (name: string, x: number, y: number, w: number, d: number, more: Partial<FireThing> = {}): FireThing => ({ cls: 'WALL', storey: 0, name, ring: box(x, y, w, d), ...more });
  const rooms = [0, 1, 2].map((i): FireThing => ({ cls: 'SPACE', storey: 0, name: `10${i + 1}`, ring: box(i * 4200, 0, 4000, 3000), h: 2700 }));
  const text = fireIfc([{ name: '1층', z: 0 }], [wall('S', -200, -200, 12800, 200), wall('N', -200, 3000, 12800, 200), wall('W', -200, 0, 200, 3000), wall('E', 12400, 0, 200, 3000), ...rooms, wall('P1', 4000, 0, 200, 3000, { rate: '갑종', holes: [{ cls: 'DOOR', ring: box(4000, 1000, 200, 900), z: 0, h: 2100, name: 'D1', rate: '30분' }] }), wall('P2', 8200, 0, 200, 3000)]);
  expect(await app.openFile(new File([text], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
const told = (): string => document.querySelector('.sheet-dlg .told')?.textContent ?? '';
const button = (label: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === label)!;
const ready = (): boolean => !!document.querySelector('.sheet-dlg .walk-list') && !document.querySelector<HTMLButtonElement>('.sheet-dlg button.primary')!.disabled;
const rows = (): string[] => [...document.querySelectorAll('.sheet-dlg .walk-row')].map((r) => r.textContent!);
const open = async (): Promise<void> => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '방화구획도 저장(PDF·DXF·CSV)')!;
  expect(item.title).toBe(FIRES_HINT);
  item.click();
  await until(ready);
};
const enter = (el: HTMLInputElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
};

it('읽지 못한 등급에 분을 넣으면 문이 낮은 것을 찾고, 구획을 정한 뒤 등급 없는 벽에 적으면 그 줄이 사라진다', async () => {
  await open();
  expect([told().includes('읽지 못한 등급의 글이 1가지'), rows().length]).toEqual([true, 1]);
  const text = [...document.querySelectorAll<HTMLElement>('.sheet-dlg label.field')].find((l) => l.textContent!.includes('갑종'))!.querySelector('input')!;
  expect(text.placeholder).toBe('?');
  enter(text, '60');
  await until(() => rows().some((r) => r.includes('D1') && r.includes('필요한 등급 60분')));
  expect([rows().length, JSON.parse(localStorage.getItem('opencad-ifc.fire')!)]).toEqual([1, { texts: { 갑종: 60 } }]);

  // 103만 다른 구획으로: 그 사이의 P2에는 등급이 없다
  const give = (number: string, name: string): void => {
    const row = [...document.querySelectorAll<HTMLElement>('.sheet-dlg .leaf-list label.inline')].find((l) => l.textContent!.includes(number))!;
    row.querySelector('input')!.click();
    enter(document.querySelector<HTMLInputElement>('.sheet-dlg input[aria-label="구획의 이름"]')!, name);
  };
  give('102', '가');
  give('103', '나');
  await until(() => rows().some((r) => r.includes('P2') && r.includes('등급 없는 벽')));
  enter(document.querySelector<HTMLInputElement>('.sheet-dlg input[aria-label="적을 등급"]')!, 'EI 60');
  button('벽 1개에 적기').click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('벽 1개에 등급을 적었습니다.'));

  await open();
  expect(rows().map((r) => [r.includes('D1'), r.includes('P2')])).toEqual([[true, false]]);
  // 현장 점검으로 보낸다(107차). 다시 눌러도 늘지 않는다
  button('뚫린 데를 현장 점검으로 보내기').click();
  await until(() => document.querySelector('.sheet-dlg')!.textContent!.includes('뚫린 데 1곳을 현장 점검에 적었습니다.'));
  button('뚫린 데를 현장 점검으로 보내기').click();
  await until(() => document.querySelector('.sheet-dlg')!.textContent!.includes('모두 이미 현장 점검에 적혀 있습니다.'));
  // 구획의 이름을 파일의 존으로. 이 브라우저의 것을 지워도 파일에서 읽는다
  button('방 2개의 구획을 적기').click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('방 2개의 방화구획을 적었습니다.'));
  localStorage.removeItem('opencad-ifc.firerooms');
  await open();
  expect([[...document.querySelectorAll('.sheet-dlg .group-of')].map((m) => m.textContent), button('파일에 적힌 것과 같습니다').disabled]).toEqual([['', '가', '나'], true]);
  document.querySelector<HTMLButtonElement>('.sheet-dlg .walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('자리 지우기'));
});
