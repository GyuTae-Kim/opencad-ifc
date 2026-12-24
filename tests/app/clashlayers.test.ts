// @vitest-environment jsdom
/** 간섭 목록과 관통 자리에서 겹친 부피와 켜(62차): 건축을 열고 구조와 설비를 겹친 작은 모형의 답을 손으로 적어, 목록·펼친 줄·CSV·이슈에서 같은 수로 나오는지 본다. 셈은 laplayers.test.ts */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { guid, solidIfc, type El, type Mat } from '../worker/solidifc';
import { button, notes, panel, pick, rows, save, start } from './clashes';
import { until } from './fakes';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

afterEach(() => vi.unstubAllGlobals());

/** 외벽 430: 벽돌 90 · 공기층 40 · 단열재 100 · 콘크리트 200 (y 0부터) */
const OUTER: Mat = { layers: [['벽돌', 90], [null, 40, 'T'], ['단열재', 100], ['콘크리트', 200]], use: [2, 1, 0] };
const layered = (g: number, at: El['at'], mat: Mat, thick: number): El => ({ g, at: at!, items: [{ box: [5000, thick, 3000] }], mat, line: [[0, 0], [5000, 0]] });
/** 3번은 어느 쪽부터 쌓았는지 적히지 않은 벽, 4번은 한 면이 없는 벽 */
const ARCH = solidIfc([layered(1, [0, 0, 0], OUTER, 430), layered(3, [0, 5000, 0], { layers: [['벽돌', 100], ['콘크리트', 100]] }, 200), { g: 4, at: [0, 9000, 0], items: [{ shell: [5000, 200, 3000], skip: 1 }], mat: OUTER }]);
/** 외벽의 오른쪽 끝에 걸친 콘크리트 기둥: x 4700~5100, y 100~500 */
const FRAME = solidIfc([{ g: 11, cls: 'IFCCOLUMN', at: [4700, 100, 0], items: [{ box: [400, 400, 3000] }], mat: '콘크리트' }]);
const run = (g: number, cls: string, at: El['at'], size: [number, number, number]): El => ({ g, cls, at: at!, items: [{ box: size }], mat: '강' });
const MEP = solidIfc([
  // 다 지난 덕트 · 단열재 한가운데(y 180)에서 끝난 관 · 콘크리트 속에 묻힌 전선관 · 3번과 4번을 지난 덕트
  run(21, 'IFCDUCTSEGMENT', [1000, -200, 2000], [400, 830, 300]),
  run(22, 'IFCPIPESEGMENT', [2000, -300, 1000], [100, 480, 100]),
  run(23, 'IFCCABLECARRIERSEGMENT', [2500, 300, 500], [2000, 50, 50]),
  run(24, 'IFCDUCTSEGMENT', [1000, 4800, 1000], [200, 600, 100]),
  run(25, 'IFCDUCTSEGMENT', [1000, 8800, 1000], [200, 600, 100]),
]);
/** 손으로 셈한 답: 짝 → 전체 · 벽의 켜 */
const WANT: Record<string, [size: string, layers: string]> = {
  // 0.3 × 0.33 × 3. 공기층은 y 100~130만
  '1 ↔ 11': ['297 L', '공기층 40 mm 27 L · 단열재 100 mm 90 L · 콘크리트 200 mm 180 L'],
  // 0.4 × 0.3 × 두께
  '1 ↔ 21': ['51.6 L', '벽돌 90 mm 10.8 L · 공기층 40 mm 4.8 L · 단열재 100 mm 12 L · 콘크리트 200 mm 24 L'],
  '1 ↔ 22': ['1.8 L', '벽돌 90 mm 0.9 L · 공기층 40 mm 0.4 L · 단열재 100 mm 0.5 L'],
  '1 ↔ 23': ['5 L', '콘크리트 200 mm 5 L'],
  // 0.2 × 0.1 × 0.2
  '3 ↔ 24': ['4 L', '켜마다 가르지 못함: 어느 쪽부터 쌓은 켜인지 정해지지 않음'],
  '4 ↔ 25': ['', ''],
};
const who = (row: HTMLElement): string => [...row.querySelectorAll('.name')].map((n) => n.textContent).join(' ↔ ');
/** 줄에 보이는 [부피, 첫 요소의 켜, 둘째 요소의 켜] */
const seen = (row: HTMLElement): string[] => [row.querySelector<HTMLElement>('.clash-depth + .badge')!, ...row.querySelectorAll<HTMLElement>('.clash-layers')].map((e) => (e.hidden ? '' : e.textContent!));
const at = (name: string): HTMLElement => rows().find((r) => who(r) === name)!;
const table = (row: HTMLElement): string[] => [...row.parentElement!.querySelectorAll('.compare-detail tr')].map((r) => [...r.children].map((c) => [...(c.children.length > 1 && [...c.children].every((x) => x.tagName === 'DIV') ? c.children : [c])].map((x) => x.textContent).join(' / ')).join(': '));
const line = (): string => panel().querySelector('.note.lap [role="status"]')!.textContent!;
const cells = (csv: string): string[][] => csv.replace(/^\ufeff/, '').trimEnd().split('\r\n').map((l) => l.split(','));

describe('건축을 열고 구조와 설비를 겹친 간섭 찾기', () => {
  let made: Awaited<ReturnType<typeof start>>;
  let before = '';
  beforeAll(async () => {
    made = await start(ARCH, FRAME, MEP);
    await made.search();
    before = await save();
    vi.unstubAllGlobals();
  });

  it('줄을 펼치면 그 짝만 재어 부피와 켜를 적고, 목록의 그 줄에도 남는다. 저장하는 CSV는 그대로다', async () => {
    expect(rows().map(who).sort()).toEqual(Object.keys(WANT).sort());
    expect(rows().every((r) => seen(r).join('') === '')).toBe(true);
    at('1 ↔ 21').click();
    expect(table(at('1 ↔ 21'))).toContain('겹친 부피: 재는 중…');
    await until(() => !!seen(at('1 ↔ 21'))[0]);
    expect(seen(at('1 ↔ 21'))).toEqual([...WANT['1 ↔ 21']!, '']);
    expect(table(at('1 ↔ 21')).filter((t) => t.startsWith('겹친'))).toEqual(['겹친 부피: 51.6 L', '겹친 켜: 1 / 벽돌 90 mm 10.8 L / 공기층 40 mm 4.8 L / 단열재 100 mm 12 L / 콘크리트 200 mm 24 L']);
    expect(rows().filter((r) => seen(r)[0]).map(who)).toEqual(['1 ↔ 21']);
    expect(await save()).toBe(before);
    // 부피를 비운 요소는 까닭
    at('4 ↔ 25').click();
    await until(() => table(at('4 ↔ 25')).some((t) => t.startsWith('겹친 부피: 재지 못함')));
    expect(table(at('4 ↔ 25')).find((t) => t.startsWith('겹친 부피'))).toBe('겹친 부피: 재지 못함4: 닫히지 않은 면이 있음');
  });

  it('이슈로 적으면 겹친 부피와 켜를 함께 적는다', async () => {
    at('1 ↔ 22').click();
    [...at('1 ↔ 22').parentElement!.querySelectorAll('button')].find((b) => b.textContent === '이슈로 적기')!.click();
    await until(() => !!document.querySelector('dialog.issue-dlg'));
    const about = document.querySelector<HTMLTextAreaElement>('dialog textarea')!.value.split('\n');
    expect(about).toEqual([expect.stringMatching(/^파고듦 · /), '겹친 부피: 1.8 L', `겹친 켜 1: ${WANT['1 ↔ 22']![1]}`, `1. IfcWall · 1 · 건축.ifc · GlobalId ${guid(1)}`, `2. IfcPipeSegment · 22 · 설비2.ifc · GlobalId ${guid(22)}`]);
    document.querySelector('dialog.issue-dlg')!.remove();
  });

  it('「겹친 부피 재기」를 누르면 보이는 짝을 모두 재고, 목록·CSV가 손셈과 같은 수를 적는다. 앞 칸은 그대로고 살핀 깊이는 맨 끝이다', async () => {
    button('겹친 부피 재기', panel()).click();
    expect(button('그만두기', panel())).toBeTruthy();
    // 다시 그려도 재던 일이 이어진다
    button('요소마다 묶기', panel()).click();
    expect(line()).toContain('겹친 부피를 재는 중…');
    button('요소마다 묶기', panel()).click();
    await until(() => line().startsWith('짝 '));
    expect(line()).toBe('짝 5개의 겹친 부피를 쟀습니다. 재지 못한 짝 1개는 줄을 펼치면 까닭이 나옵니다.');
    expect(Object.fromEntries(rows().map((r) => [who(r), seen(r).slice(0, 2)]))).toEqual(WANT);

    const [old, now] = [cells(before), cells(await save())];
    const k = old[0]!.indexOf('살핀 깊이 (mm)');
    expect(now[0]!.slice(k, k + 5)).toEqual(['겹친 부피 (L)', '겹친 켜 1', '겹친 켜 2', '부피를 비운 까닭', '살핀 깊이 (mm)']);
    expect(now.map((r) => [...r.slice(0, k), ...r.slice(k + 4)])).toEqual(old);
    expect(Object.fromEntries(now.slice(1).map((r) => [`${r[5]} ↔ ${r[9]}`, r.slice(k, k + 4)]))).toEqual(Object.fromEntries(Object.entries(WANT).map(([name, [size, layers]]) => [name, name === '4 ↔ 25' ? ['', '', '', '1: 닫히지 않은 면이 있음'] : [String(Number.parseFloat(size)), layers, '', '']])));
  });

  it('잰 값이 든 CSV도 앞 결과로 고를 수 있고, 견준 결과의 CSV에도 그 칸이 든다', async () => {
    const past = await save();
    vi.unstubAllGlobals();
    await pick(past);
    expect(notes()).toContain('앞.csv 앞에 저장한 짝 6개와 견줬습니다.');
    expect(rows().map(who).sort()).toEqual(Object.keys(WANT).sort());
    expect(seen(at('1 ↔ 11')).slice(0, 2)).toEqual(WANT['1 ↔ 11']);
    const [head, ...rest] = cells(await save());
    const k = head!.indexOf('겹친 부피 (L)');
    expect(head!.slice(k, k + 5)).toEqual(['겹친 부피 (L)', '겹친 켜 1', '겹친 켜 2', '부피를 비운 까닭', '살핀 깊이 (mm)']);
    expect(rest.find((r) => r.includes('297'))!.slice(k, k + 2)).toEqual(['297', WANT['1 ↔ 11']![1]]);
    button('견주기 끝내기', panel()).click();
  });

  it('가까운 곳에는 부피를 재는 단추가 없다', async () => {
    button('가까운 곳', panel()).click();
    await made.search();
    expect([!!panel().querySelector('.note.lap'), !!panel().querySelector('.clash-layers')]).toEqual([false, false]);
  });

  it('관통 자리는 지나는 켜를 이름과 두께로 적는다: 펼친 줄·이슈·CSV', async () => {
    button('관통 자리', panel()).click();
    await made.search();
    expect(rows().map(who)).toEqual(['1 ↔ 21', '3 ↔ 24', '4 ↔ 25']);
    const layers = '벽돌 90 mm · 공기층 40 mm · 단열재 100 mm · 콘크리트 200 mm';
    at('1 ↔ 21').click();
    await until(() => table(at('1 ↔ 21')).some((t) => t.startsWith('지나는 켜')));
    expect(table(at('1 ↔ 21')).at(-1)).toBe(`지나는 켜: ${layers.replaceAll(' · ', ' / ')}`);
    [...at('1 ↔ 21').parentElement!.querySelectorAll('button')].find((b) => b.textContent === '이슈로 적기')!.click();
    await until(() => !!document.querySelector('dialog.issue-dlg'));
    expect(document.querySelector<HTMLTextAreaElement>('dialog textarea')!.value.split('\n')).toContain(`지나는 켜: ${layers}`);
    document.querySelector('dialog.issue-dlg')!.remove();
    const [head, ...rest] = cells(await save());
    const k = head!.indexOf('지나는 켜');
    expect(rest.map((r) => r[k])).toEqual([layers, '켜마다 가르지 못함: 어느 쪽부터 쌓은 켜인지 정해지지 않음', '켜마다 가르지 못함: 닫히지 않은 면이 있음']);
  });
});
