// @vitest-environment jsdom
/** 「관통 자리」에서 가까운 관을 묶는 화면(50차 — passview.ts, passturns.ts)과, 구멍 요청에 적힌 크기가 형상과 다른 것(askview.ts) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { until } from './fakes';
import { button, names, notes, panel, pick, rows, save, start } from './clashes';
import { file, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
});

const ARCH = file([{ g: 20, name: '벽', at: [0, 0, 0], size: [9000, 200, 3000] }], { axes: [['A', 0, 100, 6000, 100], ['1', 0, 0, 0, 6000]] });
const pipe = (g: number, name: string, x: number): Part => ({ g, name, cls: 'IFCPIPESEGMENT', at: [x, -500, 1000], turn: 90, round: 55, size: [1200, 1, 1] });
const PIPES = [pipe(30, '가', 1000), pipe(31, '나', 1200), pipe(32, '다', 1400), pipe(33, '라', 1600), pipe(34, '마', 5000)];
const MEP = file(PIPES);

const lines = (at: ParentNode = panel()): string[] => [...at.querySelectorAll('.compare-row')].map((r) => [...[...r.querySelectorAll('.badge')].map((x) => x.textContent), ...names(r)].join(' '));
const chips = (label: string): string[] => [...panel().querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${label}"] button`)].filter((b) => !b.disabled).map((b) => `${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.textContent}`);
const field = (id: string): HTMLInputElement => panel().querySelector<HTMLInputElement>(`[aria-describedby="${id}"]`)!;
const put = (id: string, v: string): void => {
  field(id).value = v;
  field(id).dispatchEvent(new Event('change', { bubbles: true }));
};
const join = (v: string): void => put('pass-join-said', v);
const cells = (at: ParentNode): Record<string, string> => Object.fromEntries([...at.querySelector('table')!.querySelectorAll('tr')].map((r) => [r.querySelector('th')!.textContent!, r.querySelector('td')!.textContent!]));
async function through(...over: string[]) {
  const got = await start(ARCH, ...over);
  button('관통 자리').click();
  await got.search();
  return got;
}
const ALONE = ['Ø 110 mm 구멍 없음 벽 가', 'Ø 110 mm 구멍 없음 벽 나', 'Ø 110 mm 구멍 없음 벽 다', 'Ø 110 mm 구멍 없음 벽 라', 'Ø 110 mm 구멍 없음 벽 마'];

describe('묶는 거리', () => {
  it('처음에는 묶지 않고, 거리를 넣으면 묶은 구멍이 한 줄로 나와 든 자리를 펼쳐 보이고 3D에서 함께 짚는다', async () => {
    const { view, inner, search } = await through(MEP);
    expect([field('pass-join-said').value, field('pass-join-said').placeholder, lines()]).toEqual(['', '묶지 않음', ALONE]);
    join('90');
    await until(() => rows().length === 2);
    expect(lines()).toEqual(['710 × 110 mm 구멍 없음 자리 4곳 묶음 벽 가 나 다', 'Ø 110 mm 구멍 없음 벽 마']);
    expect([notes().at(-1), chips('결과로 거르기'), rows()[0]!.textContent]).toEqual(['관통 자리 4곳을 구멍 1개로 묶었습니다.', ['구멍 없음 2개'], expect.stringMatching(/그 밖의 설비 1개.*바닥에서 1000 mm.*A \(0 mm\), 1 \(1300 mm\)/)]);
    rows()[0]!.click();
    const li = rows()[0]!.closest('li')!;
    expect(cells(li)).toMatchObject({ '필요한 구멍': '710 × 110 mm', '부재 두께': '200 mm' });
    expect(lines(li).slice(1)).toEqual(ALONE.slice(0, 4));
    // 벽과 관 넷을 모두 색으로 가린다
    const lit = [...view.looks].filter(([, l]) => l?.color).map(([id]) => id);
    const legend = document.querySelector('.clash-legend')!;
    expect([names(legend), legend.textContent, lit.length, view.notes.map((n) => n.label)]).toEqual([['벽', '가', '나', '다', '라'], expect.stringMatching(/^묶은 구멍710 × 110 mm/), 5, ['710 × 110 mm']]);
    expect(view.camera.target).toEqual([1.3, 0.1, 1].map((v, k) => expect.closeTo(v - inner.index.shift[k]!, 6)));
    // 든 자리를 누르면 그 관만
    li.querySelectorAll<HTMLElement>('.compare-row')[1]!.click();
    expect(names(document.querySelector('.clash-legend')!)).toEqual(['벽', '가']);
    // 다시 찾아도, 여유를 바꿔도 남는다
    await search();
    await until(() => rows().length === 2);
    expect(field('pass-join-said').value).toBe('90');
    put('pass-said', '10');
    // 줄의 글은 여유를 바꾸기 전과 같아 다 되었는지 말하지 않는다. 먼저 펴면 새 목록이 그려지며 닫힌다
    expect(panel().textContent).toContain('묶는 중…');
    await until(() => !panel().textContent!.includes('묶는 중…'));
    rows()[0]!.click();
    expect(cells(rows()[0]!.closest('li')!)['필요한 구멍']).toBe('730 × 130 mm');
    join('');
    expect([lines(), notes().at(-1)]).toEqual([ALONE, expect.stringContaining('관통 자리 5곳')]);
  });

  it('잘못 넣은 값은 그 칸에 알리고 목록은 그대로이며, 앞의 셈보다 나중에 넣은 값을 따른다', async () => {
    await through(MEP);
    join('-1');
    expect([field('pass-join-said').getAttribute('aria-invalid'), document.getElementById('pass-join-said')!.textContent, document.getElementById('pass-said')!.textContent, lines()]).toEqual(['true', '0 이상으로 넣어 주세요', '', ALONE]);
    join('10');
    await until(() => notes().at(-1) === '이 거리 안에 묶을 자리가 없습니다.');
    expect([field('pass-join-said').hasAttribute('aria-invalid'), lines()]).toEqual([false, ALONE]);
    join('90');
    join('5000');
    await until(() => rows().length === 1);
    expect(lines()).toEqual(['4110 × 110 mm 구멍 없음 자리 5곳 묶음 벽 가 나 다']);
    join('90');
    join('');
    expect(lines()).toEqual(ALONE);
  });

  it('묶은 줄로 이슈를 적으면 모든 관과 묶은 조건이 든다', async () => {
    await through(MEP);
    put('pass-said', '10');
    join('70');
    await until(() => rows().length === 2);
    rows()[0]!.click();
    button('이슈로 적기').click();
    await until(() => !!document.querySelector('dialog.issue-dlg'));
    const [title, text] = [document.querySelector<HTMLInputElement>('dialog input[type="text"]')!.value, document.querySelector<HTMLTextAreaElement>('dialog textarea')!.value];
    expect(title).toBe('관통 자리: 가 (+3) → 벽');
    for (const s of ['필요한 구멍: 730 × 130 mm', '자리 4곳 묶음 · 묶는 거리: 70 mm · 구멍 여유: 10 mm', '1. IfcWall · 벽', '5. IfcPipeSegment · 라']) expect(text).toContain(s);
  });

  it('저장한 CSV를 골라 새로 열면 그 여유와 거리로 묶어 견주고, 거리를 바꾸면 견준 것만 새로 셈한다', async () => {
    await through(MEP);
    put('pass-said', '10');
    join('70');
    await until(() => rows().length === 2);
    const csv = await save();
    expect(csv.split('\r\n')[0]).toContain('""spare"":10,""join"":70,');
    await start(ARCH, file([...PIPES.slice(0, 3), pipe(33, '라', 1595), PIPES[4]!]));
    await pick(csv);
    await until(() => chips('결과로 거르기').length === 2 && chips('결과로 거르기')[0] === '*달라짐 4개');
    expect([field('pass-said').value, field('pass-join-said').value, chips('결과로 거르기')]).toEqual(['10', '70', ['*달라짐 4개', '그대로 1개']]);
    expect([...rows()[0]!.querySelectorAll('.pass-turn')].map((x) => x.textContent)).toEqual(['묶은 구멍: 730 × 130 mm → 725 × 130 mm']);
    expect(rows()[0]!.textContent).toContain('묶은 구멍: 725 × 130 mm');
    join('');
    expect([chips('결과로 거르기'), notes().filter((t) => t.includes('묶는 거리'))]).toEqual([['*달라짐 1개', '그대로 4개'], ['앞 CSV는 묶는 거리 70 mm, 구멍 여유 10 mm로 묶은 것입니다. 지금과 달라 묶은 구멍은 견주지 않았습니다.']]);
  });
});

describe('구멍 요청에 적힌 크기', () => {
  const ask = (g: number, name: string, x: number, w: number): Part => ({ g, name, cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at: [x - 100, -50, 900], size: [200, 300, 200], sets: [['Pset_BuildingElementProxyProvisionForVoid', [['Width', `IFCPOSITIVELENGTHMEASURE(L${w})`]]]] });
  it('형상과 다르면 요청의 줄에 적힌 값과 함께 알리고 그것만 거르며, 관통 자리의 줄에도 알린다', async () => {
    await through(MEP, file([ask(40, '맞음', 1000, 200), ask(41, '다름', 5000, 250)]));
    expect(rows().filter((r) => r.textContent!.includes('요청에 적힌 크기가 형상과 다름')).map(names)).toEqual([['벽', '마', '다름']]);
    button('구멍 요청 2개').click();
    expect([lines(), chips('적힌 크기로 거르기')]).toEqual([['200 × 200 mm 개구부 없음 맞음 벽', '200 × 200 mm 개구부 없음 적힌 크기와 다름 다름 벽'], ['적힌 크기와 다름 1개']]);
    button('적힌 크기와 다름 1개').click();
    expect([rows().length, [...rows()[0]!.querySelectorAll('.sub')].map((x) => x.textContent)]).toEqual([1, expect.arrayContaining(['폭: 적힌 값 250 mm · 형상 200 mm'])]);
    const csv = await save();
    expect([csv.trim().split('\r\n').length, csv.split('\r\n')[0]]).toEqual([2, expect.stringContaining('""only"":""//odd""')]);
  });
});
