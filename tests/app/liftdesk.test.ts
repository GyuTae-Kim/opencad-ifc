// @vitest-environment jsdom
/** 양중 검토의 창(127차 — liftdlg.ts): 문서 메뉴에서 열면 비운 것을 말하고, 값을 넣으면 들 수 있는 수와 못 드는 것을 말하고, 틀린 줄은 까닭을 듣고, 고른 것의 자리를 크레인의 줄로 더하고, 이슈로 보내고, 줄에서 모형으로 간다. 셈은 lifts.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { LIFTS_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, Seen3d } from './house';
import { box2, liftIfc } from './lifthouse';

let app: IfcApp;
const view = new Seen3d();
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  document.body.innerHTML = '<div id="app"></div>';
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const text = liftIfc([{ cls: 'BEAM', name: '긴 보', ring: box2(400, 600), h: 8000, stuff: '콘크리트 C24', axes: [[0, 1, 0], [1, 0, 0]], at: [10_000, 0, 2400] }, { cls: 'COLUMN', name: '기둥', ring: box2(400, 400), h: 3000, stuff: '콘크리트 C24', at: [3000, 0, 0] }]);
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
const note = (): string => dialog().querySelector('[role="status"].note')!.textContent!;
const field = (label: string): HTMLInputElement | HTMLTextAreaElement => [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === label)!.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!;
const enter = (label: string, v: string): void => ((el) => ((el.value = v), void el.dispatchEvent(new Event('change'))))(field(label));
const button = (label: string): HTMLButtonElement => [...dialog().querySelectorAll('button')].find((b) => b.textContent === label)!;
const open = (): void => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '양중 검토(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(LIFTS_HINT);
  item.click();
};

it('값을 넣으면 들 수 있는 수와 못 드는 것을 말하고, 이슈로 보내고, 줄을 누르면 모형에서 가는 길을 보인다', async () => {
  open();
  await until(() => dialog()?.textContent!.includes('비어 있어 셈하지 않았습니다: 들 것,') === true);
  enter('들 것의 이름이나 종류', '보, 기둥');
  enter('재료의 단위 무게 (kg/m³)', '콘크리트');
  expect([field('재료의 단위 무게 (kg/m³)').getAttribute('aria-invalid'), note()]).toEqual(['true', '재료의 단위 무게 (kg/m³) · 읽지 못한 줄 1: 칸의 수가 맞지 않습니다']);
  enter('재료의 단위 무게 (kg/m³)', '콘크리트 | 2400');
  enter('정격 표 (m, t)', '[붐 30 | 2]\n5 | 20\n20 | 4');
  enter('크레인 (m)', 'A | 0 | 0 | 0 | 붐 30');
  for (const label of ['후크의 무게 (t)', '매다는 도구의 무게 (t)']) enter(label, '0.25');
  enter('정격에서 쓸 몫 (%)', '120');
  expect(note()).toBe('몫은 0보다 크고 100까지의 수로 넣거나 비워 주세요.');
  enter('정격에서 쓸 몫 (%)', '80');
  await until(() => dialog().textContent!.includes('비어 있어 셈하지 않았습니다: 쌓아 두는 곳'));
  enter('쌓아 두는 곳 (m)', '야적장 | 3 | -2 | 4 | -1');
  // 보 4.608 + 0.5 = 5.108 t는 14 m에서 4 t. 기둥 1.152 t는 든다
  await until(() => told().includes('들 것 2개 가운데 들 수 있는 것은 1개입니다.'));
  expect([told().includes('못 드는 것이 1개 있습니다.'), rows()]).toEqual([true, [expect.stringMatching(/^1층 · P2 · 긴 보 \| × 정격을 넘음 \| 무게 4\.608 t · A 붐 30 · 반경 14 m · 정격 4 t · 정격을 넘은 무게 1\.108 t$/)]]);
  // 표가 없는 줄은 옮겨 볼 자리다
  enter('크레인 (m)', 'A | 0 | 0 | 0 | 붐 30\n동쪽 | 14 | -4 | 0');
  enter('쌓아 두는 곳 (m)', '야적장 | 10 | -2 | 11 | -1');
  await until(() => rows()[0]?.includes('옮기면 되는 자리: A → 동쪽') === true);
  expect(JSON.parse(localStorage.getItem('opencad-ifc.lifts')!)).toMatchObject({ what: '보, 기둥', hook: 250, gear: 250, use: 0.8, charts: [{ name: '붐 30', near: 2 }], yards: [{ x: 10, y1: -1 }] });
  // 모형에서 고른 것이 없으면 그렇다고 한다
  button('고른 것의 자리를 줄로 더하기').click();
  expect(note()).toBe('모형에서 먼저 하나를 고른 뒤 이 창을 여세요.');
  button('이슈로 보내기').click();
  await until(() => note().startsWith('1건을 새 이슈로 적었습니다.'));
  document.querySelector<HTMLButtonElement>('.sheet-dlg button.walk-row')!.click();
  await until(() => !document.querySelector('.sheet-dlg') && document.body.textContent!.includes('양중:'));
  // 보를 골라 둔 채 열면 그 한가운데를 크레인의 줄로 더한다
  (app as unknown as { select(ids: number[]): void }).select([Number(view.scene!.meshes.find((m) => m.group?.includes(':'))!.group!.split(':')[1])]);
  open();
  await until(() => rows().length === 1);
  button('고른 것의 자리를 줄로 더하기').click();
  expect(field('크레인 (m)').value.split('\n').at(-1)).toMatch(/^크레인 3 \| (14 \| 0\.2 \| 2\.4|3\.2 \| 0\.2 \| 0) \| 붐 30$/);
});
