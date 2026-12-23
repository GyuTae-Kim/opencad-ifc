// @vitest-environment jsdom
/** 두 쪽의 요소마다 다른 거리를 한 번에 찾기(46차 — clash.ts의 ask.more와 clashview.ts의 「거리 더하기」) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { named, type ClashFile, type ClashResult, type ClassPick, type Rule } from '../../src/app/clash';
import { finish } from '../../src/app/clashgeom';
import type { Past } from '../../src/app/clashpast';
import { readPast } from '../../src/app/pasts';
import { until } from './fakes';
import { button, find, groups, lines, names, notes, panel, pick, rows, save, sources, start } from './clashes';
import { file, utf8, type Part } from './house';

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
});

const read = (text: string): Past => finish(readPast('앞.csv', utf8(text))) as Past;
const pairs = (r: ClashResult): Map<string, string> => new Map(Array.from({ length: r.count }, (_, i) => r.row(i)).map((x) => [[x.a, x.b].map((e) => named(r, e).name).sort().join(' '), `${(x.depth * 1000).toFixed(3)} ${x.kind} ${x.why}`]));

describe('여러 거리를 한 번에', () => {
  it('찾은 것은 규칙마다 따로 찾은 것을 합친 것과 같고, 여러 규칙에 걸리면 거리가 가장 큰 규칙이다', async () => {
    let seed = 7;
    const roll = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const CLS = ['IFCWALL', 'IFCBEAM', 'IFCDUCTSEGMENT', 'IFCPIPESEGMENT', 'IFCCOLUMN'];
    const PICK: ClassPick[] = ['', '@mep', '@built', 'IfcWall', 'IfcBeam', 'IfcDuctSegment', 'IfcPipeSegment'];
    const part = (g: number): Part => ({ g, name: `요소${g}`, cls: CLS[roll(CLS.length)]!, at: [roll(900), roll(900), roll(500)], size: [60 + roll(300), 60 + roll(300), 60 + roll(200)] });
    let [found, single, several, laps] = [0, 0, 0, 0];
    let files: ClashFile[] = [];
    for (let n = 0; n < 48; n++) {
      // 모형 하나를 규칙을 바꿔 네 번 쓴다
      if (!(n % 4)) files = await sources(...[0, 1].map((k) => file(Array.from({ length: 7 }, (_, i) => part(20 + k * 10 + i)))));
      const rules: Rule[] = Array.from({ length: 2 + roll(3) }, () => ({ classes: [PICK[roll(PICK.length)]!, PICK[roll(PICK.length)]!], gap: [0.02, 0.05, 0.05, 0.12, 0.3][roll(5)]! }));
      const within = n % 4 ? 'all' : 'across';
      const all = await find(files, { files: within, classes: rules[0]!.classes, gap: rules[0]!.gap, more: rules.slice(1) });
      const want = new Map<string, [string, number]>();
      const over = new Set<string>();
      for (const [i, rule] of rules.entries()) {
        const one = await find(files, { files: within, ...rule });
        for (const [key, x] of pairs(one)) if (!want.has(key) || rule.gap > rules[want.get(key)![1]]!.gap) want.set(key, [x, i]);
        for (let j = 0; j < one.laps.length; j += 2) over.add([one.laps[j]!, one.laps[j + 1]!].map((e) => named(one, e).name).sort().join(' '));
        single += one.count;
      }
      const rule = new Map(Array.from({ length: all.count }, (_, i) => all.row(i)).map((x) => [[x.a, x.b].map((e) => named(all, e).name).sort().join(' '), all.rule(x.a, x.b)]));
      expect(pairs(all)).toEqual(new Map([...want].map(([key, [x]]) => [key, x])));
      expect(rule).toEqual(new Map([...want].map(([key, [, i]]) => [key, i])));
      expect(all.over).toBe(over.size);
      // 가까운 것부터
      for (let i = 1; i < all.count; i++) expect(all.row(i).depth).toBeLessThanOrEqual(all.row(i - 1).depth);
      found += all.count;
      laps += over.size;
      several += new Set(rule.values()).size > 1 ? 1 : 0;
    }
    expect(found).toBeGreaterThan(400);
    expect(single).toBeGreaterThan(found);
    expect(laps).toBeGreaterThan(100);
    expect(several).toBeGreaterThan(10);
  });
});

const ARCH = file([
  { g: 20, name: '벽', at: [0, 0, 0], size: [20000, 200, 3000] },
  { g: 21, name: '보', cls: 'IFCBEAM', at: [0, 3000, 0], size: [20000, 200, 200] },
]);
/** 벽·보의 바깥 면에서 far(mm) 떨어진 설비 */
const part = (g: number, cls: string, y: number, far: number): Part => ({ g, name: `${cls === 'IFCDUCTSEGMENT' ? '덕트' : '관'}${g}`, cls, at: [(g - 30) * 1000, y + 200 + far, 0], size: [500, 100, 100] });
const MEP = file([part(31, 'IFCDUCTSEGMENT', 0, 80), part(32, 'IFCPIPESEGMENT', 0, 80), part(33, 'IFCPIPESEGMENT', 0, 20), part(34, 'IFCDUCTSEGMENT', 3000, 20)]);

const picks = (): HTMLSelectElement[] => [...panel().querySelectorAll<HTMLSelectElement>('.clash-pair select')];
const sizes = (): HTMLInputElement[] => [...panel().querySelectorAll<HTMLInputElement>('.clash-least input')];
const form = (): string[][] => sizes().map((x, i) => [picks()[i * 2]!.value, picks()[i * 2 + 1]!.value, x.value]);
/** i째 줄을 채운다 */
function fill(i: number, a: string, b: string, mm: string): void {
  [picks()[i * 2]!.value, picks()[i * 2 + 1]!.value, sizes()[i]!.value] = [a, b, mm];
  sizes()[i]!.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('간섭 탭의 거리 줄', () => {
  it('줄을 더해 찾으면 결과 줄마다 걸린 규칙을 적고, CSV의 조건에서 줄까지 되살린다', async () => {
    const { search } = await start(ARCH, MEP);
    expect(button('거리 더하기').hidden).toBe(true);
    button('가까운 곳').click();
    fill(0, '@built', '@mep', '30');
    button('거리 더하기').click();
    expect([form().length, document.activeElement === picks()[2]]).toEqual([2, true]);
    fill(1, 'IfcWall', 'IfcDuctSegment', '100');
    await search();
    expect(lines().map((l) => l.slice(0, 3).join(' ')).sort()).toEqual(['벽 관33 20 mm', '벽 덕트31 80 mm', '보 덕트34 20 mm']);
    expect(new Map(lines().map((l) => [l[1], l.at(-1)]))).toEqual(new Map([['덕트31', 'IfcWall ↔ IfcDuctSegment 100 mm'], ['관33', '설비가 아닌 요소 ↔ 설비 30 mm'], ['덕트34', '설비가 아닌 요소 ↔ 설비 30 mm']]));
    expect(notes()).toEqual(expect.arrayContaining(['요소 6개에서 정한 거리보다 가까운 짝 3개', '설비가 아닌 요소 ↔ 설비 30 mm: 2개 · IfcWall ↔ IfcDuctSegment 100 mm: 1개']));
    const csv = await save();
    expect(csv).toContain('IfcWall ↔ IfcDuctSegment · 100 mm');
    expect(csv.split('\r\n')[0]).toMatch(/,걸린 규칙,살핀 거리 \(mm\),"찾은 조건 \{/);
    expect(read(csv).terms).toMatchObject({ 'opencad-ifc': 2, find: 'gap', mm: 30, classes: ['@built', '@mep'], more: [{ classes: ['IfcWall', 'IfcDuctSegment'], mm: 100 }] });
    // 다른 날 그 CSV를 고르면 줄까지 같은 조건으로 찾는다
    await start(ARCH, MEP);
    await pick(csv);
    expect([groups(), form()]).toEqual([['*그대로 3개'], [['@built', '@mep', '30'], ['IfcWall', 'IfcDuctSegment', '100']]]);
    // 견준 결과에도 규칙과 조건이 남는다
    const turned = await save();
    expect([turned.includes('IfcWall ↔ IfcDuctSegment · 100 mm'), read(turned).terms!.more]).toEqual([true, [{ classes: ['IfcWall', 'IfcDuctSegment'], mm: 100 }]]);
    // 겹친 곳을 보고 돌아와도 첫 줄이 남는다
    button('견주기 끝내기').click();
    button('겹친 곳').click();
    expect(form().length).toBe(2);
    button('가까운 곳').click();
    expect(form()[0]).toEqual(['@built', '@mep', '30']);
  });

  it('규칙이 다른 결과와 견주면 그 규칙에서 찾지 않은 짝을 새로 생겼거나 풀렸다고 하지 않는다', async () => {
    const { search } = await start(ARCH, MEP);
    button('가까운 곳').click();
    fill(0, '', '', '30');
    await search();
    const one = await save();
    button('거리 더하기').click();
    fill(1, 'IfcDuctSegment', 'IfcWall', '100');
    await search();
    const two = await save();
    await pick(one);
    expect([groups(), notes()]).toEqual([['*알 수 없음 1개', '그대로 2개'], expect.arrayContaining(['앞과 찾은 거리의 규칙이 다릅니다. 한쪽에서 찾지 않은 짝은 「알 수 없음」에 둡니다.'])]);
    expect(lines()).toEqual([['벽', '덕트31', '80 mm', 'IfcDuctSegment ↔ IfcWall 100 mm', '앞에는 이만한 짝을 찾지 않는 값으로 찾았습니다.']]);
    button('견주기 끝내기').click();
    button('빼기', panel()).click();
    expect([form().length, document.activeElement!.textContent]).toEqual([1, '거리 더하기']);
    await search();
    await pick(two);
    expect(lines()).toEqual([['벽', '덕트31', '80 mm', '지금은 이만한 짝을 찾지 않는 값으로 찾았습니다.']]);
    button('앞 조건으로 찾기').click();
    await until(() => !panel().querySelector('progress'));
    expect([groups(), form().length]).toEqual([['*그대로 3개'], 2]);
  });

  it('읽지 못한 줄은 그 줄에 까닭을 적고 찾지 않는다. 고치면 까닭이 사라진다', async () => {
    const { search } = await start(ARCH, MEP);
    button('가까운 곳').click();
    button('거리 더하기').click();
    fill(1, '', '@mep', '0');
    panel().querySelector<HTMLButtonElement>('.clash-go')!.click();
    const said = (): string => document.getElementById(sizes()[1]!.getAttribute('aria-describedby')!)!.textContent!;
    expect([said(), sizes()[1]!.getAttribute('aria-invalid'), document.activeElement === sizes()[1], rows().length]).toEqual(['0.1 이상으로 넣어 주세요', 'true', true, 0]);
    sizes()[1]!.value = '40';
    sizes()[0]!.value = '없음';
    panel().querySelector<HTMLButtonElement>('.clash-go')!.click();
    expect([said(), sizes()[1]!.hasAttribute('aria-invalid'), document.activeElement === sizes()[0]]).toEqual(['', false, true]);
    sizes()[0]!.value = '30';
    await search();
    expect(rows().map(names)).toEqual(expect.arrayContaining([['벽', '관33']]));
  });

  it('겹친 짝을 보러 가면 모든 요소에서 찾고, 돌아오면 첫 줄의 요소가 그대로다', async () => {
    const { search } = await start(ARCH, file([part(31, 'IFCDUCTSEGMENT', 0, -50), part(33, 'IFCPIPESEGMENT', 0, 20)]));
    button('가까운 곳').click();
    fill(0, 'IfcWall', 'IfcPipeSegment', '30');
    button('거리 더하기').click();
    fill(1, 'IfcWall', 'IfcDuctSegment', '60');
    await search();
    button('겹친 곳 찾기').click();
    await until(() => !panel().querySelector('progress'));
    expect([rows().map(names), form()[0]]).toEqual([[['벽', '덕트31']], ['', '', '3']]);
    button('가까운 곳').click();
    expect(form()).toEqual([['IfcWall', 'IfcPipeSegment', '30'], ['IfcWall', 'IfcDuctSegment', '60']]);
  });

  it('깨진 규칙이 든 조건은 없는 것으로 보고, 판 1의 조건에서는 규칙을 읽지 않는다', () => {
    const terms = (x: object): Past => read(`떨어진 거리 (mm),GlobalId 1,GlobalId 2,"찾은 조건 ${JSON.stringify({ 'opencad-ifc': 2, find: 'gap', mm: 50, files: ['a'], pick: 'within', classes: ['', ''], ...x }).replaceAll('"', '""')}"\r\n`);
    for (const x of [{}, { more: 5 }, { more: [null] }, { more: [{ classes: [''], mm: 5 }] }, { more: [{ classes: ['', ''], mm: '100' }] }, { find: 'overlap', more: [] }]) expect(terms(x).terms, JSON.stringify(x)).toBeNull();
    expect(terms({ more: [{ classes: ['', 'IfcWall'], mm: 5 }] }).terms!.more).toEqual([{ classes: ['', 'IfcWall'], mm: 5 }]);
    const old = terms({ 'opencad-ifc': 1, more: 5 }).terms!;
    expect([old.mm, 'more' in old]).toEqual([50, false]);
  });
});
