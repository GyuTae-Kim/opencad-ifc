// @vitest-environment jsdom
/** 공정표의 창과 날짜 막대(102차 — plandlg.ts · planbar.ts): 진짜 모델 워커로 손으로 적은 집을 열고, 틀을 만들어 날을 넣고, CSV를 읽고, 날마다 모형에 보이는 것을 본다. 셈은 plans.test.ts, 날과 표 읽기는 plandays.test.ts */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { PLAN_HINT } from '../../src/app/hints';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, file, Seen3d, utf8, type Part } from './house';

const HOUSE: Part[] = [
  { g: 1, cls: 'IFCCOLUMN', at: [0, 0, 0], size: [400, 400, 2800], material: 'C24' },
  { g: 2, cls: 'IFCSLAB', at: [0, 0, 2800], size: [2000, 2000, 200], material: 'C24' },
  { g: 3, cls: 'IFCFURNISHINGELEMENT', at: [900, 900, 0], size: [500, 500, 500], tail: '$' },
];
let app: IfcApp;
let view: Seen3d;
let saves: Blob[] = [];
beforeEach(async () => {
  localStorage.clear();
  saves = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push(blob), close: async () => undefined }) }));
  document.body.innerHTML = '<div id="app"></div>';
  view = new Seen3d();
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  expect(await app.openFile(new File([file(HOUSE)], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterEach(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const told = (): string => document.querySelector('.sheet-dlg .told')?.textContent ?? '';
const primary = (): HTMLButtonElement => document.querySelector('.sheet-dlg button.primary')!;
const press = (label: string, box = '.sheet-dlg'): void => [...document.querySelectorAll<HTMLButtonElement>(`${box} button`)].find((b) => b.textContent === label)!.click();
const change = (el: HTMLInputElement | HTMLSelectElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const open = async (): Promise<void> => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '공정표 저장(PDF·DXF·CSV)')!;
  expect(item.title).toBe(PLAN_HINT);
  item.click();
  await until(() => !!document.querySelector('.sheet-dlg .plan-list'));
};
/** 화면에 보이는 요소의 갈래 */
const seen = (): string[] => view.scene!.meshes.flatMap(({ id }) => (view.shown.get(id) !== false && view.looks.get(id)?.opacity === undefined ? [id.split(':')[1]!] : [])).sort((a, b) => Number(a) - Number(b));

it('틀을 만들어 날을 넣으면 저장할 수 있고, 다시 열어도 남는다. 날짜 막대가 그날 선 것만 보이고, 닫으면 처음으로 돌아간다', async () => {
  const before = seen();
  await open();
  expect([told(), primary().disabled]).toEqual(['아직 일이 없습니다. 아래에서 일정을 넣어 주세요.', true]);
  press('층과 갈래로 틀 만들기');
  await until(() => told().startsWith('날짜가 있는 일이 없습니다.'));
  const tasks = (): HTMLDetailsElement[] => [...document.querySelectorAll<HTMLDetailsElement>('.plan-task')];
  expect(tasks().map((t) => t.querySelector('summary')!.textContent)).toEqual(['1층 기둥 부재 1개', '1층 바닥판 부재 1개']);
  // 바닥판을 기둥보다 먼저: 2일에 끝나고, 기둥은 4일부터다
  for (const [i, from, to] of [[0, '2026-03-04', '2026-03-05'], [1, '2026-03-02', '2026-03-02']] as const) {
    tasks()[i]!.open = true;
    await until(() => tasks()[i]!.querySelectorAll('input[type=date]').length === 2);
    const [a, b] = tasks()[i]!.querySelectorAll<HTMLInputElement>('input[type=date]');
    change(a!, from);
    change(b!, to);
  }
  await until(() => told().includes('일 2개를 1주에 적습니다. 끝나는 부재는 2개입니다.') && !primary().disabled);
  expect(told()).toContain('받치는 것보다 먼저 서는 부재가 1개 있습니다.');
  change(document.querySelector<HTMLSelectElement>('.sheet-dlg select[aria-label="파일 형식"]')!, 'csv');
  await until(() => !primary().disabled);
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  const csv = new TextDecoder().decode(await readBytes(saves[0]!));
  expect(csv).toMatch(/주,2026-03-02 ~ 03-08,,2026-03-02,2026-03-08,,2,1\.248,/);

  await open();
  await until(() => told().includes('일 2개를 1주에'));
  // 쉬는 날(103차): 수요일을 쉬게 하고 하루를 더한다. 읽지 못한 줄을 말하고, 다음에 열어도 남는다
  const [area, wednesday] = [document.querySelector<HTMLTextAreaElement>('textarea[aria-label="쉬는 날들"]')!, document.querySelectorAll<HTMLInputElement>('.plan-week input')[2]!];
  wednesday.checked = true;
  area.value = '2026-03-02 창립일\n3/5';
  area.dispatchEvent(new Event('change'));
  await until(() => told().includes('쉬는 날에 시작하거나 끝나는 일이 2개 있습니다.'));
  expect([area.closest('.groups')!.querySelector('.note')!.textContent, JSON.parse(localStorage.getItem('opencad-ifc.plans')!)[0][1].rest.week]).toEqual(['읽지 못한 줄 1개: 2번째 줄 「3/5」 2026-05-05처럼 해부터 적어 주세요.', [2]]);
  // 일마다 고르는 달력(104차): 일정의 쉬는 날에서 시작하고, 이름에 든 말로 한꺼번에 고른다. 다른 탭에서 고친 일정은 바로 가져온다
  press('다른 달력 더하기');
  const own = (): HTMLElement => document.querySelector<HTMLElement>('.plan-calendar')!;
  expect([own().querySelector('summary')!.textContent, own().querySelectorAll('textarea')[0]!.value]).toEqual(['새 달력 일 0개', '2026-03-02']);
  const [off, on] = own().querySelectorAll('textarea') as unknown as [HTMLTextAreaElement, HTMLTextAreaElement];
  off.value = '';
  on.value = '2026-03-04 대체 근무';
  on.dispatchEvent(new Event('change'));
  own().querySelector<HTMLInputElement>('.plan-row input')!.value = '기둥';
  press('이 달력을 쓰기');
  await until(() => told().includes('쉬는 날에 시작하거나 끝나는 일이 1개 있습니다.'));
  const saved = (): { calendars?: unknown[]; tasks: { cal?: string; end?: number }[] } => JSON.parse(localStorage.getItem('opencad-ifc.plans')!)[0][1];
  expect([own().querySelector('summary')!.textContent, saved().tasks.map((t) => t.cal), saved().calendars]).toEqual(['새 달력 일 1개', ['새 달력', undefined], [{ name: '새 달력', week: [2], days: [], work: [[20516, 20516]] }]]);
  tasks()[0]!.open = true;
  await until(() => !!tasks()[0]!.querySelector('.plan-days'));
  expect([...tasks()[0]!.querySelectorAll('.plan-days select')].map((x) => (x as HTMLSelectElement).selectedOptions[0]!.textContent)).toEqual(['세움', '새 달력']);
  const there = JSON.parse(localStorage.getItem('opencad-ifc.plans')!) as [string, ReturnType<typeof saved>][];
  there[0]![1].tasks[0]!.cal = undefined as never;
  localStorage.setItem('opencad-ifc.plans', JSON.stringify(there));
  dispatchEvent(new StorageEvent('storage', { key: 'opencad-ifc.plans' }));
  await until(() => told().includes('쉬는 날에 시작하거나 끝나는 일이 2개 있습니다.'));
  expect([document.querySelector('.sheet-dlg .groups .note')!.textContent, own().querySelector('summary')!.textContent]).toEqual(['다른 탭에서 고친 일정을 가져왔습니다.', '새 달력 일 0개']);
  press('이 달력 지우기');
  expect([!!own(), 'calendars' in saved()]).toEqual([false, false]);
  press('일정을 파일에 적기');
  await until(() => document.querySelector('.sheet-dlg .groups .note')!.textContent!.startsWith('일 2개와 부재 2개의 이음을 파일의 일(IfcTask)로 적었습니다.'));
  press('모형에서 날짜별로 보기');
  await until(() => !!document.querySelector('.plan-bar'));
  const bar = document.querySelector<HTMLElement>('.plan-bar')!;
  const slide = bar.querySelector<HTMLInputElement>('input[type=range]')!;
  const [column, slab, chair] = before as [string, string, string];
  const color = (id: string): boolean => !!view.looks.get(view.scene!.meshes.find((m) => m.id.split(':')[1] === id)!.id)?.color;
  expect([!!document.querySelector('.sheet-dlg'), slide.getAttribute('aria-valuetext'), seen(), color(slab), bar.textContent!.includes('떠 있는 것 1개')]).toEqual([false, '2026-03-02 (월)', [slab], true, true]);
  press('하루 뒤', '.plan-bar');
  await until(() => slide.getAttribute('aria-valuetext') === '2026-03-03 (화)');
  expect([seen(), bar.querySelector('.plan-jobs')!.textContent]).toEqual([[slab], '하는 일이 없습니다.']);
  press('하루 뒤', '.plan-bar');
  await until(() => bar.querySelector('.plan-jobs')!.textContent!.endsWith('쉬는 날입니다.'));
  press('하루 앞', '.plan-bar');
  await until(() => bar.querySelector('.plan-jobs')!.textContent === '하는 일이 없습니다.');
  change(bar.querySelector<HTMLInputElement>('input[type=date]')!, '2026-03-06');
  slide.value = String(Number(slide.max));
  slide.dispatchEvent(new Event('input'));
  await until(() => seen().length === 2);
  // 떠 있던 바닥판도 기둥이 서면 제 색이다
  expect([seen(), color(slab), bar.textContent!.includes('선 부재 2개 / 모두 2개')]).toEqual([[column, slab], false, true]);
  // 일에 없는 가구는 켜야 보인다
  const more = bar.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1]!;
  more.checked = true;
  more.dispatchEvent(new Event('change'));
  await until(() => seen().length === 3);
  expect(seen()).toContain(chair);
  press('막대 닫기', '.plan-bar');
  expect([!!document.querySelector('.plan-bar'), seen(), document.querySelector('.plan-bar')?.id]).toEqual([false, before, undefined]);
});

it('CSV의 열과 날의 차례를 고르고, 규칙을 더해 잇는다. 재생은 끝에서 멈추고 문서를 닫으면 막대도 없어진다', async () => {
  await open();
  const input = document.querySelector<HTMLInputElement>('.sheet-dlg input[type=file][accept*=".csv"]')!;
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([], '표.csv'), { arrayBuffer: async () => utf8('공사 이름: 집\n작업,언제부터,완료,선행 작업\n기둥,3/4/2026,5/4/2026,\n바닥판,6/4/2026,7/4/2026,기둥;지붕\n') })], configurable: true });
  input.dispatchEvent(new Event('change'));
  await until(() => document.querySelectorAll('.plan-task').length === 2);
  const row = (label: string): HTMLElement => [...document.querySelectorAll<HTMLElement>('.sheet-dlg label.field')].find((l) => l.querySelector('span')!.textContent === label)!;
  const pick = (label: string): HTMLSelectElement => row(label).querySelector('select')!;
  const note = (): string => document.querySelector('.sheet-dlg .groups .note[role=status]')!.textContent!;
  expect([pick('시작').value, pick('끝').value, note().includes('찾지 못한 앞선 일 1개: 바닥판 ← 지붕'), [...pick('날짜의 차례').options].map((x) => x.textContent)]).toEqual(['', '2', true, ['고르세요', '일 · 월 · 년', '월 · 일 · 년']]);
  change(pick('시작'), '1');
  change(pick('날짜의 차례'), 'dmy');
  await until(() => told().includes('부재가 없는 일이 2개 있습니다.'));
  const first = document.querySelector<HTMLDetailsElement>('.plan-task')!;
  first.open = true;
  await until(() => !!first.querySelector('.plan-rule'));
  expect([...first.querySelectorAll<HTMLInputElement>('input[type=date]')].map((x) => x.value)).toEqual(['2026-04-03', '2026-04-05']);
  change([...first.querySelectorAll<HTMLSelectElement>('.plan-rule select')][1]!, 'column');
  await until(() => told().includes('끝나는 부재는 1개입니다.') && !primary().disabled);
  expect([first.querySelector('summary')!.textContent, Object.values(JSON.parse(localStorage.getItem('opencad-ifc.plans')!)[0][1].tasks[0].rules[0])]).toEqual(['기둥 부재 1개', ['column']]);

  press('모형에서 날짜별로 보기');
  await until(() => !!document.querySelector('.plan-bar'));
  const slide = document.querySelector<HTMLInputElement>('.plan-bar input[type=range]')!;
  slide.value = slide.max;
  slide.dispatchEvent(new Event('input'));
  press('재생', '.plan-bar');
  // 끝에서 누르면 처음부터 다시 간다
  await until(() => Number(slide.value) < Number(slide.max));
  press('멈춤', '.plan-bar');
  expect([...document.querySelectorAll('.plan-bar button')].map((b) => b.textContent)).toContain('재생');
  app.closeToStart();
  expect(document.querySelector('.plan-bar')).toBe(null);
});
