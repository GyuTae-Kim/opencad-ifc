// @vitest-environment jsdom
/** 터파기와 되메우기의 창(133차 — digdlg.ts): 문서 메뉴에서 열면 비운 것을 말하고, 값을 넣으면 파내는 흙과 내갈 흙을 말하고, 틀린 값은 까닭을 듣고, 내역서에 적기를 기억하고, 모형에 얹어 본다. 셈은 digs.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp } from '../../src/app/app';
import { DIGS_HINT } from '../../src/app/hints';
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
  const text = thermIfc({ storeys: [{ name: '1층', z: 0 }], items: [{ cls: 'FOOTING' as never, storey: 0, ring: box(0, 0, 2000, 2000), z: -1500, h: 500, name: 'F1' }] }, { site: { ring: box(-1000, -5000, 12_000, 12_000), z: -200, h: 200 } });
  expect(await app.openFile(new File([text], '기초.ifc'), '기초.ifc')).toBe(true);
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
const row = (label: string): HTMLElement => [...dialog().querySelectorAll<HTMLElement>('label.field')].find((l) => l.querySelector('span')!.textContent === label)!;
const field = (label: string): HTMLInputElement => row(label).querySelector('input')!;
const enter = (label: string, v: string, el: HTMLInputElement | HTMLTextAreaElement = field(label)): void => ((el.value = v), void el.dispatchEvent(new Event('change')));
const wait = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });

it('값을 넣으면 토량과 경계를 넘는 거리를 말하고, 틀린 값과 줄의 까닭을 듣고, 구덩이를 모형에 얹는다', async () => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '터파기와 되메우기(PDF·DXF·CSV·XLSX)')!;
  expect(item.title).toBe(DIGS_HINT);
  item.click();
  await wait(() => expect(told()).toContain('넣지 않은 값이 있어 셈하지 않았습니다: 지금 땅의 높이 · 기초 옆의 작업 폭 · 버림 콘크리트의 두께 · 잡석의 두께 · 흙의 켜와 비탈'));
  for (const [k, v] of [['지금 땅의 높이(층의 높이와 같은 기준)', '0'], ['기초 옆의 작업 폭', '0.5'], ['버림 콘크리트의 두께', '0'], ['잡석의 두께', '0']] as const) enter(k, v);
  const soils = row('흙의 켜 (m)').querySelector('textarea')!;
  enter('', '점토 | 3', soils);
  expect([soils.getAttribute('aria-invalid'), note()]).toEqual(['true', '흙의 켜 (m) · 읽지 못한 줄 1: 칸의 수가 맞지 않습니다']);
  enter('', '점토 | - | 1:1', soils);
  // 밑 3 × 3, 깊이 1.5, 윗가 6 × 6: 1.5 ÷ 3 × (9 + 36 + 18)
  await wait(() => expect(told()).toContain('파내는 흙은 31.5 m³이고, 가장 깊은 바닥은 땅에서 1.5 m 밑입니다.'));
  expect(['구덩이의 윗가가 대지의 경계를 넘습니다: 넘는 거리 1', '되메울 부피 29.5 m³', '다짐을 넣지 않아 내갈 흙은 셈하지 않았습니다.', '지금 땅은 넣은 높이 하나로 보았습니다.'].filter((t) => !told().includes(t))).toEqual([]);
  enter('기초 옆의 작업 폭', '-1');
  expect([field('기초 옆의 작업 폭').getAttribute('aria-invalid'), note()]).toEqual(['true', '기초 옆의 작업 폭 · 0 이상이고 10 이하여야 합니다']);
  // 다른 칸을 고쳐도 쓰지 않은 칸은 계속 말한다
  enter('이보다 좁게 남는 흙은 함께 파기', '0.3');
  expect(note()).toBe('기초 옆의 작업 폭 · 0 이상이고 10 이하여야 합니다');
  enter('이보다 좁게 남는 흙은 함께 파기', '');
  enter('기초 옆의 작업 폭', '0.5');
  enter('다짐(다진 부피 ÷ 제자리의 부피)', '1');
  enter('부풀음(파서 늘어난 부피 ÷ 제자리의 부피)', '1.5');
  enter('덤프트럭 한 대의 양', '2');
  // 남는 흙은 기초의 2 m³, 부풀어 3 m³
  await wait(() => expect(told()).toContain('내갈 흙 3 m³ · 덤프트럭 2대'));
  const bill = [...dialog().querySelectorAll<HTMLElement>('label.inline')].find((l) => l.textContent === '물량 내역서에도 적기')!.querySelector('input')!;
  bill.click();
  expect([JSON.parse(localStorage.getItem('opencad-ifc.digs')!), dialog().querySelectorAll('.pour-plan path').length]).toEqual([{ ground: 0, work: 0.5, lean: 0, gravel: 0, soils: [{ name: '점토', slope: 1 }], pack: 1, swell: 1.5, truck: 2, bill: true }, 4]);
  [...dialog().querySelectorAll('button')].find((b) => b.textContent === '모형에서 보기')!.click();
  await wait(() => expect([document.querySelector('.sheet-dlg'), document.body.textContent!.includes('구덩이 지우기')]).toEqual([null, true]));
});

it('점을 붙여 넣고 계획 땅의 구역을 넣으면 깎는 흙과 돋우는 흙을 따로 말하고 평면에 나눠 칠한다. 틀린 줄과 비운 값의 까닭을 듣는다', async () => {
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '터파기와 되메우기(PDF·DXF·CSV·XLSX)')!.click();
  await wait(() => expect(told()).toContain('파내는 흙은 31.5 m³이고'));
  const area = (label: string): HTMLTextAreaElement => row(label).querySelector('textarea')!;
  enter('', '0, 0, 1\n0, 0, 2\n5, 5, 1', area('지금 땅의 점 (m)'));
  expect(note()).toBe('지금 땅의 점 (m) · 읽지 못한 줄 2: 앞의 줄과 겹칩니다');
  // 동쪽으로 10 m에 1 m 오르는 땅
  enter('', '-20, -20, -2\n20, -20, 2\n20, 20, 2\n-20, 20, -2', area('지금 땅의 점 (m)'));
  await wait(() => expect(told()).toContain('지금 땅은 넣은 점 4개를 세모로 이은 면으로 보았습니다.'));
  enter('', '마당 | 0.5 | 0 | 5 | 10 | 5 | 10 | 15 | 0 | 15', area('계획 땅의 구역 (m)'));
  await wait(() => expect(told()).toContain('땅고르기는 넣지 않은 값이 있어 셈하지 않았습니다: 깎은 비탈(세로 1에 가로) · 돋운 비탈(세로 1에 가로) · 걷어 낼 겉흙의 두께'));
  enter('깎은 비탈(세로 1에 가로)', '1:x');
  expect(note()).toBe('깎은 비탈(세로 1에 가로) · 수로 넣어 주세요');
  for (const [k, v] of [['깎은 비탈(세로 1에 가로)', '1:0'], ['돋운 비탈(세로 1에 가로)', '0'], ['걷어 낼 겉흙의 두께', '0'], ['높이 차를 적을 칸 간격', '2']] as const) enter(k, v);
  await wait(() => expect(told()).toContain('땅고르기: 깎는 흙 12.5 · 돋우는 흙 12.5 · 걷어 내는 겉흙 0 m³. 깎기와 돋우기를 서로 지우지 않은 것입니다.'));
  expect(['계획 땅과 지금 땅의 높이 차: -0.5 ~ +0.5 m', '땅고르기와 구덩이는 저마다 지금 땅에서 셌고, 서로 겹치지 않습니다.', '계획 땅은 구역마다 높이 하나입니다. 기운 계획 땅은 아직 셈하지 않습니다.'].filter((t) => !told().includes(t))).toEqual([]);
  expect([dialog().querySelectorAll('.pour-plan .dig-cut, .pour-plan .dig-fill').length, dialog().querySelector('.pour-plan text')!.textContent, (JSON.parse(localStorage.getItem('opencad-ifc.digs')!) as { zones: unknown[]; spots: unknown[] }).spots.length]).toEqual([2, '마당 +0.5', 4]);
  // 차례를 정하면 그대로 기억하고, 셈할 수 없는 꼴이면 까닭을 말한다(135차): 기초가 그 구역 밖이다
  const first = row('땅고르기와 구덩이의 차례').querySelector('select')!;
  first.value = 'grade';
  first.dispatchEvent(new Event('change'));
  await wait(() => expect(told()).toContain('정한 차례로는 셈하지 못했습니다: 구덩이의 윗가가 계획 땅의 한 구역 안에 들지 않음'));
  expect((JSON.parse(localStorage.getItem('opencad-ifc.digs')!) as { first?: string }).first).toBe('grade');
  first.value = '';
  first.dispatchEvent(new Event('change'));
  await wait(() => expect(told()).not.toContain('정한 차례로는'));
  // 지형으로 고르려고 점을 비우면 모형의 대지의 윗면이 땅이다
  enter('', '', area('지금 땅의 점 (m)'));
  enter('지형으로 볼 것(모형의 이름이나 클래스)', 'IfcSite');
  await wait(() => expect(told()).toContain('지금 땅은 모형의 지형 1개에서 위에서 보이는 면으로 보았습니다.'));
});
