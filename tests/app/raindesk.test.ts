// @vitest-environment jsdom
/** 물매와 고이는 자리의 창(114차 — raindlg.ts): 문서 메뉴에서 열어 값을 넣고, 틀린 값은 까닭을 듣고, 지붕이 없어도 방의 이름을 넣어 보고, 물이 가는 데를 모형에 칠한다. 셈은 rain.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { RAINS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box, thermIfc, type ThermItem } from './thermhouse';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  // 벽으로 둘러싼 방의 바닥(드레인 쪽으로 기운 켜). 위를 덮은 판은 천장(IfcCovering)이 아니라 층의 밖에 있는 지붕이다
  const walls = [box(0, 0, 5000, 200), box(0, 3800, 5000, 200), box(0, 200, 200, 3600), box(4800, 200, 200, 3600)].map((ring): ThermItem => ({ cls: 'WALL', storey: 0, ring, h: 2800 }));
  const items: ThermItem[] = [...walls, { cls: 'SLAB', storey: 0, ring: box(0, 0, 5000, 4000), z: -200, h: 200 }, { cls: 'COVERING', storey: 0, ring: [], side: { ring: [[200, 0], [4800, 0], [4800, 73], [200, 50]], from: 200, to: 3800 }, pt: 'FLOORING' }, { cls: 'SPACE', storey: 0, name: '주차장', ring: box(200, 200, 4600, 3600), h: 2800 }];
  expect(await app.openFile(new File([thermIfc({ storeys: [{ name: '1층', z: 0 }], items: [...items, { cls: 'SLAB', storey: 0, ring: box(0, 0, 5000, 4000), z: 2800, h: 200 }] })], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
const told = (): string => document.querySelector('.sheet-dlg .told')?.textContent ?? '';
const save = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
const field = (label: string): HTMLInputElement => [...document.querySelectorAll<HTMLElement>('.sheet-dlg label.field')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!;
const enter = (label: string, v: string): void => {
  field(label).value = v;
  field(label).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
};
const kept = (): unknown => JSON.parse(localStorage.getItem('opencad-ifc.rain') ?? 'null');

it('메뉴에서 열어 지붕을 재고, 방의 이름을 넣으면 안쪽 바닥도 본다. 값은 남고 틀린 값은 까닭을 말한다. 칠하면 창이 닫힌다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '물매와 고이는 자리(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(RAINS_HINT);
  item.click();
  await until(() => told().includes('지붕과 바깥 바닥 1곳, 드레인 0개를 쟀습니다.') && !save().disabled);
  expect(told()).toContain('물이 고이는 자리는 없습니다.');
  enter('함께 볼 안쪽 방의 이름', '주차장');
  await until(() => told().includes('지붕과 바깥 바닥 2곳') && !save().disabled);
  // 0.5 %인 켜와 평평한 지붕
  enter('덜 기울었다고 알릴 물매', '1');
  await until(() => told().includes('넣은 물매보다 덜 기운 면이 36.6 m²입니다.'));
  enter('메운 것으로 볼 틈의 폭', '900');
  expect([field('메운 것으로 볼 틈의 폭').getAttribute('aria-invalid'), document.querySelector('.sheet-dlg [role="status"].note')!.textContent, kept()]).toEqual(['true', '0보다 크고 200 mm 안이어야 합니다', { rooms: '주차장', least: 1 }]);
  enter('메운 것으로 볼 틈의 폭', '20');
  await until(() => !save().disabled);
  expect(kept()).toEqual({ rooms: '주차장', least: 1, gap: 0.02 });
  [...document.querySelectorAll<HTMLButtonElement>('.sheet-dlg button')].find((b) => b.textContent === '물이 가는 데를 모형에 칠해 보기')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('물이 가는 데의 색:'));
});
