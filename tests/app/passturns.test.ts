// @vitest-environment jsdom
/** 간섭 탭에서 관통 자리와 구멍 요청을 앞에 저장한 CSV와 견주는 화면(49차 — passturns.ts, clashview.ts) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { until } from './fakes';
import { button, groups, names, notes, panel, pick, rows, save, start } from './clashes';
import { file, G, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
});

const wall = (o: Partial<Part> = {}): Part => ({ g: 20, name: '벽', at: [0, 0, 0], size: [9000, 200, 3000], ...o });
const pipe = (g: number, name: string, x: number, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCPIPESEGMENT', at: [x, -500, 1000], turn: 90, round: 55, size: [1200, 1, 1], ...o });
const ask = (g: number, name: string, x: number, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at: [x - 100, 0, 900], size: [200, 200, 200], ...o });
const ARCH = file([wall()]);
const NOW = file([wall({ cuts: [{ g: 520, at: [2850, -50, 850], size: [300, 300, 300] }] })]);
const WAS = file([pipe(30, '가', 1000), pipe(31, '나', 3000), pipe(32, '다', 5000), pipe(33, '라', 7000)]);
// 「가」는 굵어지고 옮겨졌고, 「나」의 자리에 개구부가 났고, 「다」는 벽을 벗어났고, 「라」는 지워졌고, 「마」가 생겼다
const MEP = file([pipe(30, '가', 1100, { round: 80 }), pipe(31, '나', 3000), pipe(32, '다', 5000, { at: [5000, 2000, 1000] }), pipe(34, '마', 8000)]);

/** 줄마다 배지·이름·아래의 글(층의 자리는 뺀다) */
const lines = (): string[][] => rows().map((r) => [...[...r.querySelectorAll('.badge')].map((x) => x.textContent!), ...names(r), ...[...r.querySelectorAll('.pass-turn')].map((x) => x.textContent!)]);
const row = (name: string): HTMLElement => rows().find((r) => names(r).includes(name))!;
const chips = (label: string): string[] => [...panel().querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${label}"] button`)].filter((b) => !b.disabled).map((b) => `${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.textContent}`);
async function through(...texts: [string, ...string[]]) {
  const got = await start(...texts);
  button('관통 자리').click();
  await got.search();
  return got;
}
/** 앞 모형의 CSV를 저장해 둔다 */
async function past(texts: [string, ...string[]], view = '', files: string[] = []): Promise<string> {
  await through(...texts);
  if (view) button(view).click();
  return save(files);
}

describe('관통 자리를 앞 결과와 견주기', () => {
  it('갈래마다 줄과 무엇이 어떻게 달라졌는지를 적고, 없어진 줄은 남은 요소를 색으로 가려 그때의 자리로 간다', async () => {
    const csv = await past([ARCH, WAS]);
    const { view, inner, search } = await through(NOW, MEP);
    button('앞 결과와 견주기').focus();
    expect(button('앞 결과와 견주기').title).toContain('관통 자리나 구멍 요청의 CSV');
    await pick(csv, '1주.csv');
    expect(groups()).toEqual(['*새로 생김 1개', '달라짐 2개', '없어짐 1개', '요소가 지워짐 1개']);
    expect(notes()).toEqual(['설비 4개와 부재 1개에서 관통 자리 3곳', '1주.csv 앞에 저장한 줄 4개와 견줬습니다.', '앞 CSV에 없던 줄입니다.']);
    expect(lines()).toEqual([['Ø 110 mm', '구멍 없음', '벽', '마']]);
    button('달라짐 2개').click();
    expect(lines()).toEqual([
      ['Ø 160 mm', '구멍 없음', '벽', '가', '크기: Ø 110 mm → Ø 160 mm', '자리: 100 mm 옮겨짐'],
      ['Ø 110 mm', '구멍 있음', '벽', '나', '구멍 상태: 구멍 없음 → 구멍 있음'],
    ]);
    expect(notes().at(-1)).toMatch(/3 mm, 각은 0\.5°부터 달라진 것으로 봅니다\..*자리 1/);
    row('나').click();
    expect(row('나').classList.contains('on')).toBe(true);
    button('없어짐 1개').click();
    expect([lines(), document.querySelector('.clash-legend')]).toEqual([[['Ø 110 mm', '구멍 없음', '벽', '다']], null]);
    row('다').click();
    expect([view.camera.target, document.querySelector('.clash-legend')!.textContent]).toEqual([[5, 0.1, 1].map((v, k) => expect.closeTo(v - inner.index.shift[k]!, 6)), expect.stringMatching(/^앞에 찾은 자리Ø 110 mm.*벽.*다/)]);
    expect(row('다').closest('li')!.textContent).toContain(G(32));
    button('요소가 지워짐 1개').click();
    row('라').click();
    // 지워진 관은 칠할 것이 없다
    expect([...row('라').querySelectorAll<HTMLElement>('.swatch')].map((s) => s.hidden)).toEqual([false, true]);
    // 다시 찾아도 그 CSV와 견준다
    await search();
    expect(groups()).toEqual(['*새로 생김 1개', '달라짐 2개', '없어짐 1개', '요소가 지워짐 1개']);
    // 여유를 바꾸면 줄을 다시 그려도 견준 것은 남는다
    const spare = panel().querySelector<HTMLInputElement>('[aria-describedby="pass-said"]')!;
    spare.value = '200';
    spare.dispatchEvent(new Event('change', { bubbles: true }));
    button('달라짐 2개').click();
    expect(lines()[1]!.slice(0, 2)).toEqual(['Ø 110 mm', '여유 모자람']);
    button('견주기 끝내기').click();
    expect([groups()[0], rows().length, button('앞 결과와 견주기').hidden]).toEqual(['구멍 없음 2개', 3, false]);
  });

  it('견준 결과를 다른 이름의 CSV로 저장하고, 그것을 골라 이어 견준다', async () => {
    const csv = await past([ARCH, WAS]);
    await through(NOW, MEP);
    await pick(csv);
    const files: string[] = [];
    const next = await save(files);
    expect(files).toEqual(['건축-관통 자리-견준 결과.csv']);
    button('견주기 끝내기').click();
    await pick(next, '2주.csv');
    expect(groups()).toEqual(['*그대로 3개']);
    expect(notes()).toContain('앞 CSV에 없어졌거나 요소가 지워진 것으로 적힌 줄 2개는 앞에 있던 것으로 보지 않습니다.');
    // 새로 연 화면에서 결과 없이 골라도 관통 자리를 찾아 견준다
    await start(NOW, MEP);
    await pick(next, '2주.csv');
    await until(() => groups().length > 0);
    expect([groups(), button('관통 자리').getAttribute('aria-pressed')]).toEqual([['*그대로 3개'], 'true']);
  });

  it('거른 목록을 저장했으면 거른 것을 CSV에 적어 두고, 견줄 때 걸러 둔 것을 새로 생긴 것이라 하지 않는다', async () => {
    await through(NOW, WAS);
    button('구멍 없음 3개').click();
    const csv = await save();
    expect(csv.split('\r\n')[0]).toContain('""only"":""none/""');
    const { search } = await through(NOW, WAS);
    await pick(csv);
    expect([groups(), notes()]).toEqual([['*알 수 없음 1개', '그대로 3개'], expect.arrayContaining(['앞의 목록을 거른 채 저장한 CSV입니다. 걸러 둔 짝일 수 있는 것은 「알 수 없음」에 둡니다.'])]);
    expect(lines()).toEqual([['Ø 110 mm', '구멍 있음', '벽', '나', expect.stringContaining('걸러')]]);
    await search();
    expect(groups()).toEqual(['*알 수 없음 1개', '그대로 3개']);
  });

  it('요소를 달리 골라 찾았으면 보지 못한 것을 가르고, 앞 조건으로 다시 찾는다', async () => {
    const both = file([pipe(30, '가', 1000), { g: 35, name: '덕트', cls: 'IFCDUCTSEGMENT', at: [3000, -500, 1000], size: [400, 1200, 250] }]);
    const csv = await past([ARCH, both]);
    const { search } = await through(ARCH, both);
    const runs = panel().querySelector<HTMLSelectElement>('[aria-label="둘째 쪽 요소"]')!;
    runs.value = 'IfcPipeSegment';
    runs.dispatchEvent(new Event('change', { bubbles: true }));
    await search();
    await pick(csv);
    expect([groups(), lines()]).toEqual([['*알 수 없음 1개', '그대로 1개'], [['400 × 250 mm', '구멍 없음', '벽', '덕트', expect.stringContaining('지금')]]]);
    button('앞 조건으로 찾기').click();
    await until(() => !panel().querySelector('progress') && groups().some((x) => x.includes('그대로 2개')));
    expect(groups()).toEqual(['*그대로 2개']);
  });

  it('겹친 곳의 CSV는 관통 자리와 견주지 않고 무엇이 다른지 말하며, 단추로 옮겨 간다', async () => {
    const first = await start(ARCH, WAS);
    await first.search();
    const laps = await save();
    await through(ARCH, WAS);
    const passed = await save();
    await pick(laps, '간섭.csv');
    expect(notes().find((x) => x.startsWith('간섭.csv'))).toMatch(/^간섭\.csv 겹친 깊이를 적은 CSV라 관통 자리나 구멍 요청과는 견줄 수 없습니다\. 겹친 곳 찾기/);
    expect(rows()).toHaveLength(4);
    button('겹친 곳 찾기').click();
    await until(() => !panel().querySelector('progress') && groups().some((x) => x.includes('그대로')));
    expect(groups()).toEqual(['*그대로 4개']);
    // 거꾸로
    button('견주기 끝내기').click();
    await pick(passed, '관통.csv');
    expect(notes().find((x) => x.startsWith('관통.csv'))).toMatch(/^관통\.csv 관통 자리를 적은 CSV라 겹친 곳이나 가까운 곳과는 견줄 수 없습니다\. 관통 자리 찾기/);
    button('관통 자리 찾기').click();
    await until(() => !panel().querySelector('progress') && groups().some((x) => x.includes('그대로')));
    expect([groups(), button('관통 자리').getAttribute('aria-pressed')]).toEqual([['*그대로 4개'], 'true']);
  });
});

describe('구멍 요청을 앞 결과와 견주기', () => {
  it('요청의 CSV를 고르면 요청의 목록에서 견주고, 관통 자리의 목록은 그대로 본다', async () => {
    const walls = [wall(), wall({ g: 21, name: '벽2', at: [0, 3000, 0] })];
    const files: string[] = [];
    const csv = await past([file(walls), WAS, file([ask(40, 'A', 1000), ask(41, 'B', 3000), ask(42, 'C', 5000)])], '구멍 요청 3개', files);
    expect(files).toEqual(['건축-구멍 요청.csv']);
    await through(file(walls), WAS, file([ask(40, 'A', 1000), ask(41, 'B', 3000, { at: [2900, 3000, 900] }), ask(43, 'D', 7000)]));
    expect(chips('볼 목록')).toEqual(['*관통 자리 4곳', '구멍 요청 3개']);
    await pick(csv);
    expect([chips('볼 목록'), groups()]).toEqual([['관통 자리 4곳', '*구멍 요청 3개'], ['*새로 생김 1개', '달라짐 1개', '요소가 지워짐 1개', '그대로 1개']]);
    button('달라짐 1개').click();
    expect(lines()).toEqual([['200 × 200 mm', '개구부 없음', '닿은 설비 없음', 'B', '벽2', '걸친 부재: 벽 → 벽2', '닿은 설비: 1 → 0']]);
    button('요소가 지워짐 1개').click();
    expect(lines()).toEqual([['200 × 200 mm', '개구부 없음', 'C', '벽']]);
    button('관통 자리 4곳').click();
    expect([rows().length, chips('결과로 거르기')]).toEqual([4, ['구멍 없음 4개']]);
    button('구멍 요청 3개').click();
    expect(groups()[1]).toBe('달라짐 1개');
  });

  it('지금 연 파일에 요청이 없으면 그렇다고 말한다', async () => {
    const csv = await past([ARCH, WAS, file([ask(40, 'A', 1000)])], '구멍 요청 1개');
    await through(ARCH, WAS);
    await pick(csv);
    expect([groups(), panel().textContent]).toEqual([['*열지 않은 파일 1개'], expect.stringContaining('견준 파일에 구멍 요청이 없습니다.')]);
  });
});
