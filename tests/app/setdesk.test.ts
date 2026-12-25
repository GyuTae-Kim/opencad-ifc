// @vitest-environment jsdom
/**
 * 도면 묶음의 틀 · 차례 · 뺀 쪽 · 번호 · 표제란 · 미리 보기(95차 — setdesk.ts). 진짜 모델 워커로 연 집 하나를 나눠 쓴다. 짝짓기의 셈은 setfit.test.ts, 묶는 것은 drawset.test.ts, 창의 나머지는 planmore.test.ts
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { IfcApp, readBytes } from '../../src/app/app';
import { closeMenu } from '../../src/app/menu';
import { packForms, readForms } from '../../src/app/setform';
import { until } from './fakes';
import { asViewer, client, file, Seen3d, type Part } from './house';
import { isText, readBook, type Pdf } from './pdfread';

const wall = (g: number, storey: 1 | 2, at: [number, number, number], size: [number, number, number]): Part => ({ g, storey, at, size });
const HOUSE: Part[] = ([1, 2] as const).flatMap((s) => [
  wall(s * 10, s, [0, 0, 0], [8000, 200, 3000]),
  wall(s * 10 + 1, s, [0, 5800, 0], [8000, 200, 3000]),
  wall(s * 10 + 2, s, [0, 200, 0], [200, 5600, 3000]),
  wall(s * 10 + 3, s, [7800, 200, 0], [200, 5600, 3000]),
  { g: s * 10 + 4, storey: s, name: `${s}01`, cls: 'IFCSPACE', at: [200, 200, 0], size: [7600, 5600, 2800], tail: `'거실',.ELEMENT.,.INTERNAL.,$` },
]);
let saves: { name: string; blob: Blob }[] = [];
let app: IfcApp;
beforeAll(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (blob: Blob) => void saves.push({ name: o.suggestedName, blob }), close: async () => undefined }) }));
  document.body.innerHTML = '<div id="app"></div>';
  const view = new Seen3d();
  app = new IfcApp(document.querySelector<HTMLElement>('#app')!, { client: client(), otherClient: client, viewer: () => asViewer(view) });
  app.mount();
  expect(await app.openFile(new File([file(HOUSE)], '집.ifc'), '집.ifc')).toBe(true);
  await until(() => view.ready);
});
beforeEach(() => {
  document.querySelector<HTMLButtonElement>('.sheet-dlg .dlg-x')?.click();
  localStorage.clear();
  saves = [];
});
afterAll(() => {
  app.closeToStart();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

const all = <T extends HTMLElement>(css: string): T[] => [...document.querySelectorAll<T>(`.sheet-dlg ${css}`)];
const told = (): string => all('.told')[0]!.textContent!;
const primary = (): HTMLButtonElement => all<HTMLButtonElement>('button.primary')[0]!;
const button = (label: string): HTMLButtonElement => all<HTMLButtonElement>('button').find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)!;
const choose = (label: string, value: string): void => ((el) => ((el.value = value), void el.dispatchEvent(new Event('change'))))(all<HTMLSelectElement>(`select[aria-label="${label}"]`)[0]!);
const type = (el: HTMLInputElement, value: string, event = 'input'): void => ((el.value = value), void el.dispatchEvent(new Event(event)));
const field = (label: string): HTMLInputElement => all('label.field').find((l) => l.querySelector('span')!.textContent === label)!.querySelector('input')!;
const ticked = (): string[] => all('.leaf-list label').flatMap((l) => (l.querySelector('input')!.checked ? [l.querySelector('span')!.textContent!] : []));
/** 미리 보기의 카드마다: 번호와 이름 */
const cards = (): string[] => all('.pages li').map((li) => `${li.querySelector<HTMLInputElement>('input')?.value ?? li.querySelector('.no')!.textContent} ${li.querySelector('.cap > .ftext:not(.no)')!.textContent}`);
const show = async (): Promise<void> => {
  closeMenu();
  document.querySelector<HTMLButtonElement>('button[aria-label="문서 메뉴"]')!.click();
  [...document.querySelectorAll<HTMLButtonElement>('.menu .menu-item')].find((b) => b.querySelector('.menu-label')!.textContent === '도면 묶음 저장(PDF·DXF)')!.click();
  await until(() => !!document.querySelector('.sheet-dlg') && !primary().disabled);
};
const settled = (): Promise<unknown> => vi.waitFor(() => expect(primary().disabled).toBe(false));
const save = async (): Promise<string> => {
  primary().click();
  await until(() => !document.querySelector('.sheet-dlg'));
  return new TextDecoder().decode(await readBytes(saves.at(-1)!.blob));
};
/** 글꼴이 없어 유니코드 번호로 적힌 글을 되돌린다 */
const words = (p: Pdf): string[] => p.marks.filter(isText).map((t) => t.text.replace(/<([0-9A-F]{4})>/g, (_, x: string) => String.fromCharCode(parseInt(x, 16))));
const cell = (p: Pdf, label: string): string => words(p)[words(p).indexOf(label) + 1]!;

it('앱이 정해 둔 틀을 고르면 무엇이 들었는지 보이고 그대로 켜진다. 쪽마다의 카드가 저장한 파일의 쪽과 같다', async () => {
  await show();
  expect(all('select[aria-label="틀"] option').map((o) => o.textContent)).toEqual(['고르지 않음', '허가용', '시공용', '견적용']);
  choose('틀', 'p2');
  await settled();
  expect(all('.form-says p').map((p) => p.textContent)).toEqual(['도면 모든 층의 평면', '표 창호표 · 방 마감표 · 벽 종류표 · 기둥·보 일람표 · 바닥·지붕·천장 종류표 · 물량 내역서 · 설비 물량표', '넣을 것 치수 · 창호 번호 · 벽의 번호 · 기둥·보 번호 · 바닥·지붕·천장 번호', '용지 지금 고른 용지와 축척']);
  expect([ticked().slice(0, 4), all('.form-lack')[0]!.textContent]).toEqual([['1층', '2층', '창호표', '방 마감표'], '틀에 든 것을 이 파일에 모두 그대로 썼습니다.']);
  const seen = cards();
  expect(seen).toEqual(['A-001 도면 목록', 'A-101 1층', 'A-102 2층', 'A-602 방 마감표', 'A-603 벽 종류표', 'A-607 물량 내역서']);
  // 걸릴 시간은 그려 본 쪽에서 어림한다: 시계가 멈춰 있을 때와 볼 때마다 0.4초씩 갈 때
  let [now, step] = [0, 0];
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += step));
  const guess = async (want: RegExp): Promise<void> => {
    for (const [way, first] of [['뒤로', 'A-102 2층'], ['앞으로', 'A-101 1층']] as const) {
      button(`${way} 옮기기: 1층`).click();
      await vi.waitFor(() => expect(cards()[1]).toBe(first));
    }
    await vi.waitFor(() => expect(all('.preview .note')[0]!.textContent).toMatch(want));
  };
  await guess(/^모두 6쪽이고, 저장하는 데 1초가 걸리지 않습니다\(그려 본 6쪽으로 어림한 것\)\.$/);
  step = 400;
  await guess(/^모두 6쪽이고, 저장하는 데 [2-9]\d*초쯤 걸립니다\(그려 본 6쪽으로 어림한 것\)\.$/);
  clock.mockRestore();
  await settled();
  expect(cards()).toEqual(seen);
  expect(readBook(await save()).names).toEqual(seen);
});

it('빼고 옮기고 번호를 고친 대로 저장되고, 겹치는 번호를 말한다. 이름 붙여 둔 틀은 다시 열어도 바이트까지 같은 묶음이다', async () => {
  await show();
  for (const l of ['앞쪽 입면도', '뒤쪽 입면도', '왼쪽 입면도']) button(`묶음에서 빼기: ${l}`).click();
  await settled();
  // 표를 도면의 앞으로
  for (let i = 0; i < 4; i++) button('앞으로 옮기기: 벽 종류표').click();
  button('뒤로 옮기기: 1층').click();
  await settled();
  expect([cards(), ticked().slice(0, 3), button('앞으로 옮기기: 벽 종류표').disabled]).toEqual([['A-001 도면 목록', 'A-603 벽 종류표', 'A-102 2층', 'A-101 1층', 'A-202 오른쪽 입면도', 'A-602 방 마감표'], ['1층', '2층', '오른쪽 입면도'], true]);
  const no = (title: string): HTMLInputElement => all<HTMLInputElement>('.pages input').find((i) => i.getAttribute('aria-label') === `도면 번호: ${title}`)!;
  type(no('1층'), 'A-102', 'change');
  await settled();
  expect(told()).toContain('도면 번호가 겹칩니다: A-102 (층 평면 · 2층, 층 평면 · 1층)');
  type(no('1층'), '가-7', 'change');
  await settled();
  expect(told()).not.toContain('겹칩니다');
  type(all<HTMLInputElement>('input[aria-label="틀의 이름"]')[0]!, '우리 것');
  button('지금 고른 것을 저장').click();
  await until(() => all<HTMLSelectElement>('select[aria-label="틀"]')[0]!.value === 'u우리 것');
  const first = await save();
  const book = readBook(first);
  expect([book.names, book.pages[0]!.links.map((l) => l.to), book.pages.slice(1).map((p) => cell(p, '도면 번호'))]).toEqual([['A-001 도면 목록', 'A-603 벽 종류표', 'A-102 2층', '가-7 1층', 'A-202 오른쪽 입면도', 'A-602 방 마감표'], [1, 2, 3, 4, 5], ['A-603', 'A-102', '가-7', 'A-202', 'A-602']]);
  // 다시 열면 처음의 차례이고, 틀을 고르면 그 묶음이다. 고친 번호는 틀이 아니라 이 파일의 것이다
  await show();
  expect(cards().slice(0, 3)).toEqual(['A-001 도면 목록', '가-7 1층', 'A-102 2층']);
  choose('틀', 'u우리 것');
  await settled();
  expect(all('.form-says p').at(-1)!.textContent).toBe('함께 담은 것 옮긴 차례');
  expect(await save()).toBe(first);
});

it('틀을 파일로 내보내고 가져온다. 다른 JSON과 모르는 표는 말하고, 이름이 겹치면 수를 붙인다', async () => {
  const give = async (source: string, name = '틀.json'): Promise<void> => {
    const input = all<HTMLInputElement>('input[type="file"][accept*=".json"]')[0]!;
    Object.defineProperty(input, 'files', { value: [new File([source], name)], configurable: true });
    input.dispatchEvent(new Event('change'));
  };
  const status = (): string => all('fieldset > .note').map((p) => p.textContent).join('|');
  await show();
  choose('틀', 'p0');
  button('파일로 내보내기').click();
  await until(() => saves.length === 1);
  const source = new TextDecoder().decode(await readBytes(saves[0]!.blob));
  expect([saves[0]!.name, (JSON.parse(source) as { sets: { name: string }[] }).sets.map((s) => s.name)]).toEqual(['허가용-drawing-set.json', ['허가용']]);
  await give(source);
  await until(() => status().includes('가져왔습니다'));
  await give(packForms([{ ...readForms()[0]!, tables: ['joinery', 'moon' as never] }]).replace('"version": 1', '"version": 2'));
  await until(() => readForms().length === 2);
  expect([readForms().map((f) => f.name), status()]).toEqual([['허가용', '허가용 (2)'], '틀 1개를 가져왔습니다. 위에서 고르면 이 파일에 씁니다: 허가용 (2) 이 앱이 모르는 것은 뺐습니다: moon 더 새 판의 앱에서 저장한 틀입니다. 빠진 것이 있을 수 있습니다.']);
  await give('{"a":1}', '남.json');
  await until(() => status().includes('남.json'));
  expect([status(), readForms().length]).toEqual(['도면 묶음의 틀이 든 파일이 아닙니다: 남.json', 2]);
  choose('틀', 'u허가용');
  button('틀 지우기').click();
  expect(readForms().map((f) => f.name)).toEqual(['허가용 (2)']);
});

it('공사 이름과 설계자를 모든 쪽의 표제란에 적고, 번호 앞의 글과 매기는 법을 바꾼다. 비우면 처음과 바이트까지 같다', async () => {
  await show();
  const plain = await save();
  await show();
  type(field('공사 이름'), '한강로 집');
  type(field('설계자'), 'OO건축');
  type(field('번호 앞의 글'), 'AR');
  choose('번호를 매기는 법', '2');
  await settled();
  expect(cards().slice(0, 3)).toEqual(['AR01 도면 목록', 'AR02 1층', 'AR03 2층']);
  const { pages, names } = readBook(await save());
  expect([names.slice(0, 2), pages.map((p) => [cell(p, '공사 이름'), cell(p, '설계자'), cell(p, '도면 번호')]).filter(([a, b], i) => a !== '한강로 집' || b !== 'OO건축' || cell(pages[i]!, '도면 번호') !== `AR${String(i + 1).padStart(2, '0')}`)]).toEqual([['AR01 도면 목록', 'AR02 1층'], []]);
  // 다음에 열어도 남아 있고, 비우면 처음 그대로다
  await show();
  expect([field('공사 이름').value, field('설계자').value, field('번호 앞의 글').value]).toEqual(['한강로 집', 'OO건축', 'AR']);
  type(field('공사 이름'), '');
  type(field('설계자'), '');
  type(field('번호 앞의 글'), 'A-');
  choose('번호를 매기는 법', 'kind');
  await settled();
  expect(await save()).toBe(plain);
});
