// @vitest-environment jsdom
/** 앞에 저장한 간섭 CSV와 견주기(45차 — clashpast.ts와 clashview.ts). CSV는 화면에서 저장한 것이거나, 표 프로그램이 고쳐 저장한 꼴로 손으로 적은 것이다 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { readBytes } from '../../src/app/app';
import { finish } from '../../src/app/clashgeom';
import { HEADS, PastError, plainHead, readPast, type Past } from '../../src/app/clashpast';
import de from '../../site/locales/de.json';
import en from '../../site/locales/en.json';
import ja from '../../site/locales/ja.json';
import zh from '../../site/locales/zh-CN.json';
import { until } from './fakes';
import { button, names, notes, panel, rows, start } from './clashes';
import { file, G, utf8, type Opts, type Part } from './house';

let saved: Blob[] = [];
/** 화면의 「CSV 저장」을 눌러 저장된 글 */
async function save(): Promise<string> {
  vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (b: Blob) => void saved.push(b), close: async () => {} }) }));
  const n = saved.length;
  button('CSV 저장', panel()).click();
  await until(() => saved.length > n);
  return new TextDecoder().decode(await readBytes(saved.at(-1)!));
}
afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
  saved = [];
});

const read = (text: string | ArrayBuffer, name = '앞.csv'): Past => finish(readPast(name, typeof text === 'string' ? utf8(text) : text));
/** 앞 CSV를 고르고 견주기가 끝나기를 기다린다 */
async function pick(text: string, name = '앞.csv'): Promise<void> {
  const input = panel().querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: [new File([text], name)], configurable: true });
  input.dispatchEvent(new Event('change'));
  await until(() => !panel().querySelector('progress'));
}
/** 갈래마다의 수(없는 것은 빼고)와 지금 고른 갈래 */
const groups = (): string[] => [...panel().querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="결과로 거르기"] button')].filter((b) => !b.disabled).map((b) => `${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.textContent}`);
const lines = (): string[][] => rows().map((r) => [...names(r), r.querySelector('.clash-depth')!.textContent!, ...[...r.querySelectorAll('.sub')].map((s) => s.textContent!)]);

const WALL: Part = { g: 20, name: '벽', at: [0, 0, 0], size: [20000, 200, 3000] };
const ARCH = file([WALL, { g: 21, name: '이은 벽', at: [19000, 0, 0], size: [200, 3000, 3000] }], { rels: [['IFCRELCONNECTSELEMENTS', '$,@20,@21']] });
/** 벽의 바깥 면에서 deep(mm)만큼 든 덕트(음수면 떨어져 있다). 저마다 1 m씩 옆에 */
const duct = (g: number, deep: number): Part => ({ g, name: `덕트${g}`, cls: 'IFCDUCTSEGMENT', at: [(g - 30) * 1000, 200 - deep, 500], size: [500, 400, 300] });
const mep = (list: [number, number][], o: Opts = {}): string => file(list.map(([g, d]) => duct(g, d)), o);

describe('저장한 CSV와 견주기', () => {
  it('다시 내보낸 파일과 GlobalId로 맞춰 새로 생김·달라짐·풀림·지워짐·그대로를 가른다', async () => {
    const first = await start(ARCH, mep([[31, 50], [32, 40], [33, 30], [34, 20], [35, 10]]));
    await first.search();
    const csv = await save();
    // 행 번호·차례가 달라진 파일: 32는 25 mm 깊어졌고 33은 벽에서 떨어졌고 34는 없어졌고 36이 생겼다. 35는 반올림만큼 달라졌다
    const next = await start(ARCH, mep([[36, 15], [33, -100], [35, 10.4], [32, 65], [31, 50]], { from: 5000 }));
    await next.search();
    await pick(csv);
    expect(groups()).toEqual(['*새로 생김 1개', '달라짐 1개', '풀림 1개', '요소가 지워짐 1개', '그대로 2개']);
    expect(notes()).toEqual(expect.arrayContaining(['앞.csv 앞에 저장한 짝 5개와 견줬습니다.', '앞 CSV에 없던 짝입니다.']));
    const seen: Record<string, string[][]> = {};
    for (const g of ['새로 생김 1개', '달라짐 1개', '풀림 1개', '요소가 지워짐 1개', '그대로 2개']) {
      button(g).click();
      seen[g] = lines();
    }
    expect(seen).toEqual({
      '새로 생김 1개': [['벽', '덕트36', '15 mm']],
      '달라짐 1개': [['벽', '덕트32', '65 mm', '앞에는 40 mm']],
      '풀림 1개': [['벽', '덕트33', '30 mm']],
      '요소가 지워짐 1개': [['벽', '덕트34', '20 mm']],
      '그대로 2개': [['벽', '덕트31', '50 mm'], ['벽', '덕트35', '10.4 mm']],
    });
    // 풀린 짝은 두 요소를, 지워진 짝은 남은 요소만 3D에서 짚는다
    const lit = (): number => [...next.view.looks.values()].filter((l) => l?.color).length;
    button('풀림 1개').click();
    rows()[0]!.click();
    expect([lit(), names(document.querySelector('.clash-legend')!)]).toEqual([2, ['벽', '덕트33']]);
    expect(rows()[0]!.parentElement!.textContent).toContain(G(33));
    button('요소가 지워짐 1개').click();
    rows()[0]!.click();
    expect([lit(), names(document.querySelector('.clash-legend')!)]).toEqual([1, ['벽']]);
    // 끝내면 앞의 목록으로 돌아온다
    button('견주기 끝내기').click();
    expect([rows().length, document.activeElement!.textContent, button('CSV 저장').disabled]).toEqual([4, '앞 결과와 견주기', false]);
  });

  it('찾은 조건은 머리 줄 맨 끝 칸에만 적고, 결과가 없으면 그 조건으로 찾는다. 0줄이어도 조건은 남는다', async () => {
    const first = await start(ARCH, mep([[31, 50], [32, 8]]));
    const [one, two] = panel().querySelectorAll<HTMLSelectElement>('.clash-pair select');
    one!.value = 'IfcWall';
    two!.value = '@mep';
    panel().querySelector<HTMLInputElement>('.clash-least input')!.value = '20';
    await first.search();
    const csv = await save();
    const table = csv.trim().split('\r\n');
    expect(table.length).toBe(2);
    expect(table[0]).toMatch(/,Z \(m\),"찾은 조건 \{/);
    expect(table[1]!.endsWith(',')).toBe(true);
    expect(read(csv).terms).toEqual({ 'opencad-ifc': 1, find: 'overlap', mm: 20, files: ['건축.ifc', '설비1.ifc'], pick: 'across', classes: ['IfcWall', '@mep'], only: null, usual: false, unseen: false, moved: [null, null] });
    expect(read(table[0]!)).toMatchObject({ rows: [], terms: { mm: 20 } });
    const next = await start(ARCH, mep([[31, 50], [32, 8]]));
    await pick(csv);
    expect([groups(), [...panel().querySelectorAll<HTMLSelectElement>('.clash-pair select')].map((s) => s.value), panel().querySelector<HTMLInputElement>('.clash-least input')!.value]).toEqual([['*그대로 1개'], ['IfcWall', '@mep'], '20']);
    expect(next.app).toBeTruthy();
  });

  it('조건이 다르면 한쪽에서 볼 수 없던 짝을 새로 생겼거나 풀렸다고 하지 않는다', async () => {
    const first = await start(ARCH, mep([[31, 50], [32, 8]]));
    panel().querySelector<HTMLInputElement>('.clash-least input')!.value = '20';
    await first.search();
    const deep = await save();
    panel().querySelector<HTMLInputElement>('.clash-least input')!.value = '3';
    await first.search();
    const both = await save();
    await pick(deep);
    expect([groups(), notes()]).toEqual([['*알 수 없음 1개', '그대로 1개'], expect.arrayContaining(['최소 깊이가 앞에는 20 mm, 지금은 3 mm입니다. 한쪽에서 찾지 않은 깊이의 짝은 「알 수 없음」에 둡니다.'])]);
    expect(lines()).toEqual([['벽', '덕트32', '8 mm', '앞에는 이만한 짝을 찾지 않는 값으로 찾았습니다.']]);
    // 그 조건으로 다시 찾으면 견줄 수 있다
    button('앞 조건으로 찾기').click();
    await until(() => !panel().querySelector('progress'));
    expect([groups(), button('앞 조건으로 찾기')]).toEqual([['*그대로 1개'], undefined]);
    button('견주기 끝내기').click();
    await pick(both);
    expect(lines()).toEqual([['벽', '덕트32', '8 mm', '지금은 이만한 짝을 찾지 않는 값으로 찾았습니다.']]);
    // 요소를 좁혀 찾은 것과 견주면
    button('견주기 끝내기').click();
    panel().querySelectorAll<HTMLSelectElement>('.clash-pair select')[0]!.value = 'IfcDuctSegment';
    panel().querySelectorAll<HTMLSelectElement>('.clash-pair select')[1]!.value = 'IfcDuctSegment';
    await first.search();
    await pick(both);
    expect([groups(), lines()[0]!.at(-1), notes()]).toEqual([['*알 수 없음 2개'], '지금은 이 파일이나 요소를 견주지 않았습니다.', expect.arrayContaining(['앞과 견준 파일이나 요소가 다릅니다. 한쪽에서 견주지 않은 짝은 「알 수 없음」에 둡니다.'])]);
  });

  it('거른 채 저장한 CSV: 걸러 둔 짝은 새로 생긴 것이라 하지 않는다. 당연한 겹침은 앞에도 담았을 때만 견준다', async () => {
    const { search } = await start(ARCH, mep([[31, 50], [32, 40]]));
    const pick0 = panel().querySelector('select')!;
    pick0.value = '"all"';
    await search();
    rows()[0]!.click();
    button('살핌', panel()).click();
    button('살핀 것 숨기기').click();
    const less = await save();
    await pick(less);
    expect([groups(), lines()]).toEqual([['*알 수 없음 1개', '그대로 1개'], [['벽', '덕트31', '50 mm', '앞의 목록에서 걸러 두고 저장한 짝일 수 있습니다.']]]);
    button('견주기 끝내기').click();
    button('살핀 것 숨기기').click();
    button('당연한 겹침도 보기').click();
    const more = await save();
    await pick(more);
    expect(groups()).toEqual(['*그대로 3개']);
  });

  it('열지 않은 파일의 짝과 지워진 요소의 짝을 가르고, 그 파일을 겹치면 이름이 바뀌었어도 알아본다', async () => {
    const [one, two] = [mep([[31, 50]]), mep([[41, 40], [42, 30]])];
    const first = await start(ARCH, one, two);
    await first.search();
    const csv = await save();
    const next = await start(ARCH, one);
    await pick(csv);
    expect(groups()).toEqual(['*열지 않은 파일 2개', '그대로 1개']);
    // 결과를 버려도(파일이 바뀌었다) 앞 CSV는 남아 다음에 찾은 것과 견준다
    await next.app.layOver([new File([mep([[41, 40]])], '설비_수정.ifc')]);
    await next.search();
    expect(groups()).toEqual(['*요소가 지워짐 1개', '그대로 2개']);
    expect(lines()).toEqual([['벽', '덕트42', '30 mm']]);
    document.querySelector<HTMLButtonElement>('.over-off')!.click();
    expect(notes().some((n) => n.startsWith('앞.csv 찾기가 끝나면 이 CSV와 견줍니다.'))).toBe(true);
  });

  it('같은 모형의 두 판을 함께 견준 CSV: 이름이 같은 파일의 짝끼리 먼저 맞추고, 새 판은 남은 옛 판과 맞춘다', async () => {
    const first = await start(ARCH, mep([[31, 10]]), mep([[31, 20]]));
    await first.search();
    const csv = await save();
    // 설비2는 그대로이고 설비1 대신 더 깊은 새 판을 겹쳤다. 새 판의 줄이 앞에 온다
    const next = await start(ARCH);
    await next.app.layOver([new File([mep([[31, 50]])], '설비3.ifc'), new File([mep([[31, 20]])], '설비2.ifc')]);
    await next.search();
    await pick(csv);
    expect(groups()).toEqual(['*달라짐 1개', '그대로 2개']);
    expect(lines()).toEqual([['벽', '덕트31', '50 mm', '앞에는 10 mm']]);
  });

  it('조건이 없는 옛 CSV도 받고 무엇을 모르는지 말한다. 해석 기능이 멈췄으면 지워졌다고 하지 않는다', async () => {
    const { app, search } = await start(ARCH, mep([[31, 50], [32, 40]]));
    await search();
    const old = (await save()).replace(/,"찾은 조건[^\r]*/, '').replace(/,\r\n/g, '\r\n').replace(/[^\r\n]*덕트32[^\r\n]*\r\n/, '');
    expect(read(old)).toMatchObject({ terms: null, rows: [{ mm: 50 }] });
    await pick(old.replace(G(31), G(77)));
    expect(groups()).toEqual(['*새로 생김 2개', '요소가 지워짐 1개']);
    expect(notes()).toContain('찾은 조건이 적히지 않은 CSV입니다. 「새로 생김」에는 앞에서 찾지 않았거나 걸러 둔 짝이 섞였을 수 있습니다.');
    button('견주기 끝내기').click();
    (app as unknown as { clashPanel: { result: { files: { client: { dispose(): void } }[] } } }).clashPanel.result.files[1]!.client.dispose();
    await pick(old.replace(G(31), G(77)));
    expect(groups()).toEqual(['*새로 생김 2개', '알 수 없음 1개']);
  });

  it('떨어진 거리의 CSV: 그 거리로 찾아 견주고, 그사이 겹친 짝은 풀린 것이 아니다. 겹친 곳의 결과와는 견주지 않는다', async () => {
    const first = await start(ARCH, mep([[31, -10], [32, -20], [33, -30]]));
    button('가까운 곳').click();
    await first.search();
    const csv = await save();
    const next = await start(ARCH, mep([[31, -10], [32, 20], [33, -200]]));
    await next.search();
    expect(rows().length).toBe(1);
    await pick(csv);
    expect([groups(), panel().querySelector<HTMLInputElement>('.clash-least input')!.value]).toEqual([['*풀림 1개', '이제 겹침 1개', '그대로 1개'], '50']);
    button('이제 겹침 1개').click();
    expect(lines()).toEqual([['벽', '덕트32', '20 mm']]);
    button('겹친 곳 찾기').click();
    await until(() => !panel().querySelector('progress'));
    expect(notes().some((n) => n.startsWith('앞.csv 떨어진 거리를 적은 CSV라 겹친 곳과는 견줄 수 없습니다.'))).toBe(true);
    button('가까운 곳 찾기').click();
    await until(() => !panel().querySelector('progress'));
    expect(groups().length).toBe(3);
  });

  it('겹친 파일의 자리가 다르면 알리고, 읽지 못한 파일은 까닭을 말한 뒤 앞의 결과를 그대로 둔다', async () => {
    const { search } = await start(ARCH, mep([[31, 50]]));
    await search();
    const csv = await save();
    button('자리 맞추기').click();
    const y = document.querySelectorAll<HTMLInputElement>('.align-grid input')[1]!;
    y.value = '20';
    y.dispatchEvent(new Event('input'));
    button('적용').click();
    await search();
    await pick(csv);
    expect([groups(), notes()]).toEqual([['*달라짐 1개'], expect.arrayContaining(['앞과 겹친 파일의 자리가 다릅니다. 새로 생기거나 풀린 짝은 옮긴 탓일 수 있습니다.'])]);
    button('견주기 끝내기').click();
    await pick('이름,수량\r\n벽,3\r\n');
    expect(document.body.textContent).toContain('간섭 탭에서 저장한 CSV가 아닙니다. 「GlobalId 1」과 「GlobalId 2」 칸을 찾지 못했습니다.');
    expect([rows().length, groups().length]).toEqual([1, 1]);
  });
});

describe('CSV 읽기', () => {
  const HEAD = ['깊이 (mm)', '겹친 꼴', '당연한 겹침', '파일 1', '클래스 1', '이름 1', 'GlobalId 1', '파일 2', '클래스 2', '이름 2', 'GlobalId 2', 'X (m)', 'Y (m)', 'Z (m)'];
  const ROW = ['98.1', '파고듦', '', '건축.ifc', 'IfcWall', "'-벽, 1\"가\"", G(20), '설비.ifc', 'IfcPipeSegment', '관\n둘', G(30), '1', '2', '3'];
  const want = { mm: 98.1, why: '', sides: [{ file: '건축.ifc', cls: 'IfcWall', name: '-벽, 1"가"', guid: G(20) }, { file: '설비.ifc', cls: 'IfcPipeSegment', name: '관\n둘', guid: G(30) }] };
  const table = (sep: string, ...list: string[][]): string => list.map((r) => r.map((c) => (/["\n]/.test(c) || c.includes(sep) ? `"${c.replace(/"/g, '""')}"` : c)).join(sep)).join('\r\n');

  it('차례를 바꾼 칸, 쌍반점·탭, 앞의 표시 글자, 위에 더한 줄, 끝의 빈 줄을 읽는다', () => {
    const turned = [...HEAD.keys()].reverse();
    for (const sep of [',', ';', '\t'])
      for (const order of [[...HEAD.keys()], turned]) expect(read(table(sep, order.map((i) => HEAD[i]!), order.map((i) => ROW[i]!), HEAD.map(() => ''))).rows, sep).toEqual([want]);
    expect(read(`\ufeff${table(',', HEAD, ROW)}\n`).rows).toEqual([want]);
    expect(read(table(',', ['3층 검토'], [], HEAD, ROW)).rows).toEqual([want]);
    // 소수점을 쉼표로 적는 표 프로그램
    expect([['1234,5', 1234.5], ['1.234,5', 1234.5], ['', null], ['?', null], ['0', 0]].map(([t]) => read(table(';', HEAD, [t as string, ...ROW.slice(1)])).rows[0]!.mm)).toEqual([1234.5, 1234.5, null, null, 0]);
  });
  it('그 컴퓨터의 문자 집합이나 UTF-16으로 다시 저장한 것도 읽는다', () => {
    const wide = new Uint8Array(new Uint16Array([0xfeff, ...[...table('\t', HEAD, ROW)].map((c) => c.charCodeAt(0))]).buffer);
    expect(read(wide.buffer).rows).toEqual([want]);
    // 「깊이 (mm)」·「파일 1」·「건축」을 CP949로
    const [deep, doc, name] = [[0xb1, 0xed, 0xc0, 0xcc], [0xc6, 0xc4, 0xc0, 0xcf], [0xb0, 0xc7, 0xc3, 0xe0]];
    const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
    const bytes = Uint8Array.from([...deep, ...ascii(' (mm),GlobalId 1,GlobalId 2,'), ...doc, ...ascii(` 1\r\n12,${G(20)},${G(30)},`), ...name, ...ascii('.ifc\r\n')]);
    expect(read(bytes.buffer).rows).toEqual([{ mm: 12, why: '', sides: [{ file: '건축.ifc', cls: '', name: '', guid: G(20) }, { file: '', cls: '', name: '', guid: G(30) }] }]);
  });
  it('다섯 화면 언어의 칸 이름을 안다(사전의 번역과 같다)', () => {
    const near = HEAD.map((c, i) => ['떨어진 거리 (mm)', '가까운 꼴', '당연히 가까움'][i] ?? c);
    for (const [lang, d] of Object.entries({ ko: {}, en, de, ja, zh }) as [string, Record<string, string>][])
      for (const head of [HEAD, near]) {
        const past = read(table(',', head.map((c) => d[c] ?? c), ROW));
        expect([past.near, past.rows], lang).toEqual([head === near, [want]]);
      }
    expect(new Set(Object.values(HEADS).flat().map(plainHead)).size).toBe(Object.values(HEADS).flat().length);
  });
  it('읽지 못하면 까닭을 말한다', () => {
    const why = (b: string | ArrayBuffer): string => {
      try {
        read(b);
      } catch (e) {
        if (e instanceof PastError) return e.message;
        throw e;
      }
      return '';
    };
    expect(why('')).toBe('빈 파일이라 견줄 것이 없습니다.');
    expect(why('PK\x03\x04…')).toContain('.xlsx');
    expect(why(table(',', HEAD.slice(1), ROW.slice(1)))).toBe('「깊이 (mm)」나 「떨어진 거리 (mm)」 칸을 찾지 못해 견줄 수 없습니다.');
    expect(why(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255, 34, 200]).buffer)).toContain('간섭 탭에서 저장한 CSV가 아닙니다.');
    // 깨진 조건은 없는 것으로 본다
    for (const bad of ['{"opencad-ifc":1}', '{"opencad-ifc":1,"find":"overlap","mm":3,"files":["a"],"pick":[0,4],"classes":["",""]}', '{"opencad-ifc"'])
      expect(read(table(',', [...HEAD, `찾은 조건 ${bad}`], [...ROW, ''])).terms).toBeNull();
  });
});

