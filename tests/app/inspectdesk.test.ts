// @vitest-environment jsdom
/** 현장 점검의 창과 막대(103차 — inspectdlg.ts · inspectbar.ts): 진짜 모델 워커로 손으로 적은 집을 열고, 틀을 만들고, 모형에서 눌러 적고, 되돌리고, 표시를 합치고, 이슈로 보낸다. 셈은 inspect.test.ts */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { INSPECT_HINT } from '../../src/app/hints';
import type { Mark } from '../../src/app/inspectbook';
import { packMarks } from '../../src/app/inspectfile';
import { closeMenu } from '../../src/app/menu';
import { until } from './fakes';
import { asViewer, client, file, G, Seen3d } from './house';

let app: IfcApp;
let view: Seen3d;
const saves: { name: string; blob: Blob }[] = [];
beforeAll(async () => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  // 저장하지 않은 이슈를 버리고 닫는다
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => undefined }) }));
  document.body.innerHTML = '<div id="app"></div>';
  view = new Seen3d();
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  const column = { cls: 'IFCCOLUMN', size: [400, 400, 2800] as [number, number, number], material: 'C24' };
  expect(await app.openFile(new File([file([{ g: 1, at: [0, 0, 0], ...column }, { g: 2, at: [3000, 0, 0], ...column }, { g: 3, name: '벽', at: [0, 3000, 0], storey: 2 }])], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});
const bar = (): HTMLElement => document.querySelector<HTMLElement>('.inspect-bar')!;
const press = (label: string, box = '.sheet-dlg'): void => [...document.querySelectorAll<HTMLButtonElement>(`${box} button`)].find((b) => b.textContent === label)!.click();
const change = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, v: string): void => {
  el.value = v;
  el.dispatchEvent(new Event('change'));
};
const told = (): string => document.querySelector('.sheet-dlg .told')?.textContent ?? '';
const open = async (): Promise<void> => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  const item = [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '현장 점검(PDF·DXF·CSV)')!;
  expect(item.title).toBe(INSPECT_HINT);
  item.click();
  await until(() => !!document.querySelector('.sheet-dlg .plan-looks') && !!told());
};
const ids = (): number[] => [...new Set(view.scene!.meshes.map((m) => Number(m.id.split(':')[1])))].sort((a, b) => a - b);
const colored = (): boolean[] => ids().map((id) => !!view.looks.get(view.scene!.meshes.find((m) => Number(m.id.split(':')[1]) === id)!.id)?.color);
const count = (): string => bar().querySelector('.plan-day')!.textContent!;

it('틀을 만들고 모형에서 부재를 눌러 적는다. 고칠 항목이 있으면 합격을 누를 수 없고, 되돌리고 닫으면 색이 사라지며 다시 열어도 표시가 남는다', async () => {
  await open();
  expect([told(), [...document.querySelectorAll('.sheet-dlg .plan-looks button')].map((b) => b.textContent)]).toEqual(['아직 적은 것이 없습니다. 「모형에서 점검하기」로 시작하거나, 「모든 부재」를 골라 빈 점검표를 저장하세요.이 브라우저는 표시를 저장하지 못합니다. 문서를 닫기 전에 표시를 파일로 저장하세요.', ['1층 기둥 남은 것 2개 / 모두 2개', '2층 벽 남은 것 1개 / 모두 1개']]);
  press('새 틀');
  const asks = [...document.querySelectorAll<HTMLElement>('.sheet-dlg label.field')].find((l) => l.querySelector('span')!.textContent === '기둥')!.querySelector('textarea')!;
  change(asks, '수직\n피복');
  press('모형에서 점검하기');
  await until(() => !!bar());
  const [a] = ids() as [number, number, number];
  app.select([a]);
  expect([bar().querySelector('.plan-when')!.textContent, [...bar().querySelectorAll('.inspect-ask > [translate=no]')].map((x) => x.textContent), count()]).toEqual(['C1 기둥 · 1층', ['수직', '피복'], '남은 것 3개 / 모두 3개 합격 0개']);
  press('합격', '.inspect-bigs');
  expect([count(), colored(), bar().querySelector('.inspect-bigs [aria-pressed=true]')!.textContent]).toEqual(['남은 것 2개 / 모두 3개 합격 1개', [true, false, false], '합격']);
  const row = (): HTMLElement => bar().querySelectorAll<HTMLElement>('.inspect-ask')[1]!;
  change(row().querySelector('input')!, '18 mm');
  // 글을 적고 칸을 떠날 때 누르던 단추가 새것으로 갈리지 않아야 그 누름이 산다
  const fix = row().querySelector<HTMLButtonElement>('.inspect-fix')!;
  change(bar().querySelector('textarea')!, '북쪽 면');
  // 같은 칸을 거듭 고치면 제가 적은 앞의 글에 잇지 않는다(104차)
  change(bar().querySelector('textarea')!, '북쪽 면 아래');
  change(bar().querySelector('textarea')!, '북쪽 면');
  expect([fix.isConnected, bar().querySelector('details .sub')!.textContent, bar().querySelector('textarea')!.value]).toEqual([true, '2', '북쪽 면']);
  fix.click();
  expect([count(), bar().querySelector<HTMLButtonElement>('.inspect-big.inspect-ok')!.disabled]).toEqual(['남은 것 2개 / 모두 3개 합격 0개 고칠 것 1개', true]);
  press('되돌리기', '.inspect-bar');
  expect([count(), row().querySelector('input')!.value]).toEqual(['남은 것 2개 / 모두 3개 합격 1개', '18 mm']);
  // 같은 번호가 둘이면 몇째인지 말하고, 다시 찾으면 다음 것으로 간다
  const find = bar().querySelector<HTMLInputElement>('input[type=search]')!;
  find.value = 'c1';
  press('찾기', '.inspect-bar');
  expect([bar().querySelector('.sub')!.textContent, bar().querySelector('.note')!.textContent!.split('.')[0]]).toEqual(['기둥 · 1층', '2개 가운데 2번째입니다']);
  press('고칠 것', '.inspect-bigs');
  press('다음', '.inspect-bar');
  expect(bar().querySelector('.plan-when')!.textContent).toBe('WT1 벽 벽 · 2층');
  press('점검 닫기', '.inspect-bar');
  expect([!!bar(), colored()]).toEqual([false, [false, false, false]]);
  await open();
  await until(() => told().includes('부재 2개를 적습니다. 남은 것은 1개입니다.'));
});

it('부재를 구획으로 나눠 적는다(104차): 남은 구획부터 차례로 가고, 모두 합격이어야 부재의 색이 바뀐다. 다른 탭이 고친 점검의 틀도 바로 보인다', async () => {
  if (!document.querySelector('.sheet-dlg')) await open();
  // 다른 탭이 틀을 고치면 브라우저가 알린다
  const forms = JSON.parse(localStorage.getItem('opencad-ifc.inspections')!) as { list: { name: string; asks: object }[]; use: string };
  localStorage.setItem('opencad-ifc.inspections', JSON.stringify({ ...forms, list: [{ ...forms.list[0]!, asks: { wall: ['줄눈'] } }] }));
  dispatchEvent(new StorageEvent('storage', { key: 'opencad-ifc.inspections' }));
  expect([...document.querySelectorAll('.sheet-dlg textarea')].map((x) => (x as HTMLTextAreaElement).value)).toContain('줄눈');
  press('모형에서 점검하기');
  await until(() => !!bar());
  const wall = ids()[2]!;
  app.select([wall]);
  const divide = (): HTMLDetailsElement => [...bar().querySelectorAll<HTMLDetailsElement>('details')].find((d) => d.querySelector('summary')!.textContent === '구획으로 나누기')!;
  const pieces = (): string[] => [...bar().querySelectorAll('.inspect-pieces button')].map((b) => `${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.textContent}`);
  expect([[...bar().querySelectorAll('.inspect-ask > [translate=no]')].map((x) => x.textContent), divide().querySelector('input')!.value]).toEqual([['줄눈'], '1구획']);
  press('구획 더하기', '.inspect-bar');
  press('구획 더하기', '.inspect-bar');
  divide().querySelector('input')!.value = '2구획';
  press('구획 더하기', '.inspect-bar');
  expect([pieces(), bar().querySelector('.note')!.textContent!.startsWith('이름이 비었거나 그 이름의 구획이 이미 있습니다.')]).toEqual([['부재 전체 아직', '1구획 아직', '*2구획 아직'], true]);
  press('합격', '.inspect-bigs');
  expect([pieces(), colored()[2], bar().querySelector('.plan-when .sub')!.textContent]).toEqual([['부재 전체 아직', '1구획 아직', '*2구획 합격'], false, '벽 · 2층 · 구획 2개 가운데 합격 1개']);
  press('다음', '.inspect-bar');
  expect(pieces()[1]).toBe('*1구획 아직');
  press('합격', '.inspect-bigs');
  expect(colored()[2]).toBe(true);
  // 이름을 고치고, 뺐다가 되돌린다
  const rename = divide().querySelectorAll('input')[1]!;
  rename.value = '동쪽';
  press('이름 고치기', '.inspect-bar');
  press('이 구획 빼기', '.inspect-bar');
  expect(pieces()).toEqual(['*부재 전체 아직', '2구획 합격']);
  press('되돌리기', '.inspect-bar');
  expect(pieces().slice(1)).toEqual(['2구획 합격', '동쪽 합격']);
  // 처음으로: 구획을 모두 뺀다
  for (const name of ['2구획', '동쪽']) {
    [...bar().querySelectorAll<HTMLButtonElement>('.inspect-pieces button')].find((b) => b.textContent!.startsWith(name))!.click();
    press('이 구획 빼기', '.inspect-bar');
  }
  expect([pieces(), colored()[2]]).toEqual([[], false]);
  press('점검 닫기', '.inspect-bar');
});

it('받은 표시가 내 것과 다르면 부재마다 고른 뒤에 합치고, 고칠 것을 이슈로 보낸다. 다른 파일은 받지 않는다', async () => {
  if (!document.querySelector('.sheet-dlg')) await open();
  const theirs = (key: number, more: Partial<Mark>): Mark => ({ key: G(key), id: `x${key}`, was: [], answers: [], photos: [], at: '2026-03-02T10:00', by: '아무개', face: { mark: 'C1', name: '', kind: 'column', floor: '1층' }, ...more });
  const { blob } = await packMarks(G(900), '집.ifc', [theirs(1, { verdict: 'fix', memo: '균열' }), theirs(3, { verdict: 'ok' })], () => Promise.resolve(null));
  const input = document.querySelector<HTMLInputElement>('.sheet-dlg input[accept=".zip"]')!;
  const give = async (bytes: ArrayBuffer): Promise<void> => {
    Object.defineProperty(input, 'files', { value: [Object.assign(new File([], '표시.zip'), { arrayBuffer: async () => bytes })], configurable: true });
    input.dispatchEvent(new Event('change'));
  };
  const note = (): string => [...document.querySelectorAll('.sheet-dlg p.note[role=status]')].map((x) => x.textContent).join('|');
  await give(new ArrayBuffer(4));
  await until(() => note().includes('이 앱에서 저장한 표시 파일이 아닙니다.'));
  await give(await readBytes(blob));
  await until(() => note().includes('1개 부재에 서로 다르게 적었습니다.'));
  expect([...document.querySelectorAll('.sheet-dlg .plan-rule p')].map((p) => p.textContent)).toEqual([expect.stringMatching(/^내 것 합격 피복: 18 mm · 북쪽 면 · /), '받은 것 고칠 것 균열 · 2026-03-02 10:00 · 아무개']);
  press('모두 둘 다 남기기');
  press('합치기');
  await until(() => note().includes('새로 넣은 표시 1개, 고친 표시 1개'));
  await until(() => told().includes('부재 3개를 적습니다. 남은 것은 0개입니다.'));
  press('고칠 것을 이슈(BCF)로');
  await until(() => note().includes('고칠 것 2개를 새 이슈로 적었습니다.'));
  expect([...document.querySelectorAll('.issue-row .name')].map((x) => x.textContent)).toEqual(['C1 · 1층', 'C1 · 1층']);
  press('고칠 것을 이슈(BCF)로');
  await until(() => note().includes('모두 이미 이슈로 적혀 있습니다.'));
});
