/**
 * 관통 자리와 구멍 요청을 앞에 저장한 CSV와 견주는 셈(49차 — passpast.ts·pasts.ts): 47·48차 앱의 CSV와 다섯 언어, 달라졌다고 볼 만큼, 같은 자리의 다른 GlobalId, 알 수 없는 까닭, 견준 결과로 이어 견주기.
 * 여러 주를 무작위로 잇는 것은 passweeks.test.ts, 화면은 passturns.test.ts
 */
import { describe, expect, it, vi } from 'vitest';
import { clashCsv, inTurns, withTerms, type ClashFile } from '../../src/app/clash';
import { finish } from '../../src/app/clashgeom';
import { REASONS } from '../../src/app/clashpast';
import { toCsv } from '../../src/app/csv';
import { askSheet, FITS, KINDS, passSheet, PLOTS, runPasses, STATES, type PassAsk, type PassResult, type PassRow } from '../../src/app/pass';
import { comparePass, PASS_GROUPS, PASS_HEADS, PASS_TURNS, passTurnsCsv, STATE_WORDS, WAS, WHAT, whatWord, type PassDiff, type PassPast, type What } from '../../src/app/passpast';
import { plainHead } from '../../src/app/pastcsv';
import { PastError, readPast } from '../../src/app/pasts';
import { passTerms, termsOf } from '../../src/app/terms';
import de from '../../site/locales/de.json';
import en from '../../site/locales/en.json';
import ja from '../../site/locales/ja.json';
import zh from '../../site/locales/zh-CN.json';
import { find, sources } from './clashes';
import { file, utf8, type Part } from './house';

vi.mock('../../src/ifc/geom/jobs', async (load) => (await import('./roomy')).roomy(await load()));

const LANGS = { ko: {}, en, de, ja, zh } as Record<string, Record<string, string>>;
const ko = (s: string): string => s;
const to = (lang: string) => (s: string): string => LANGS[lang]![s] ?? s;

const wall = (o: Partial<Part> = {}): Part => ({ g: 20, name: '벽', at: [0, 0, 0], size: [9000, 200, 3000], ...o });
const cut = (g: number, x: number, w = 300, h = 300): NonNullable<Part['cuts']>[number] => ({ g, at: [x - w / 2, -400, 1000 - h / 2], size: [w, 1400, h] });
const pipe = (g: number, name: string, x: number, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCPIPESEGMENT', at: [x, -500, 1000], turn: 90, round: 55, size: [1200, 1, 1], ...o });
/** 제 가운데를 지나는 축으로 turn(°) 돌아간 400 × 200 덕트 */
const duct = (g: number, x: number, turn: number): Part => {
  const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return { g, name: `덕트${g}`, cls: 'IFCDUCTSEGMENT', at: [x + c * 200 - s * 100, -500, 1500 - s * 200 - c * 100], size: [1200, 400, 200], axes: [[0, 1, 0], [s, 0, c]] };
};
const ask = (g: number, name: string, x: number, o: Partial<Part> = {}): Part => ({ g, name, cls: 'IFCBUILDINGELEMENTPROXY', tail: '$,.PROVISIONFORVOID.', at: [x - 100, 0, 900], size: [200, 200, 200], ...o });

/** 첫 파일의 원점(찾은 결과에는 없다) */
const shifts = new WeakMap<object, readonly number[]>();
const passes = async (files: ClashFile[], o: Partial<PassAsk> = {}): Promise<PassResult> => (shifts.set(files[0]!.tree, files[0]!.place!().index.shift), await runPasses(files, { files: files.length > 1 ? 'across' : 'within', classes: ['', ''], ...o }, () => undefined, () => false))!;
const shiftOf = (r: PassResult): readonly number[] => shifts.get(r.files[0]!.tree)!;
/** 글들을 찾는다. 파일 이름을 바꿀 수 있다 */
async function run(texts: string[], o: Partial<PassAsk> = {}, names?: string[]): Promise<PassResult> {
  const files = await sources(...texts);
  return passes(names ? files.map((f, i) => ({ ...f, name: names[i]! })) : files, o);
}
type Find = 'pass' | 'ask';
const sheet = (r: PassResult, find: Find, text = ko, list?: PassRow[], spare = 0) => (find === 'ask' ? askSheet(r, r.asks, shiftOf(r), text) : passSheet(r, list ?? r.list, spare, shiftOf(r), text));
/** 49차 앱이 저장한 것. old면 47·48차 앱의 것(찾은 조건이 없다) */
async function saved(r: PassResult, { find = 'pass', lang = 'ko', only = null, spare = 0, old = false, list }: { find?: Find; lang?: string; only?: string | null; spare?: number; old?: boolean; list?: PassRow[] } = {}): Promise<string> {
  const [head, ...rows] = await sheet(r, find, to(lang), list, spare);
  return old ? toCsv([head!, ...rows]) : withTerms(head as string[], rows, to(lang), passTerms(r, find, only, spare));
}
const read = (csv: string | ArrayBuffer): PassPast => finish(readPast('앞.csv', typeof csv === 'string' ? utf8(csv) : csv)) as PassPast;
const compare = async (r: PassResult, csv: string, spare = 0): Promise<PassDiff> => (await inTurns(comparePass(r, read(csv), shiftOf(r), spare), () => undefined, () => false))!;
/** 갈래마다의 줄: 이름과 달라진 것과 까닭 */
function told(r: PassResult, d: PassDiff): string[] {
  const nameOf = (e: number): string => r.files[r.file[e]!]!.tree.t.names[r.files[r.file[e]!]!.tree.nodeOf(r.id[e]!)]!;
  return PASS_GROUPS.flatMap((g) =>
    d.groups[g].map((i) => {
      const list = d.past.find === 'ask' ? r.asks : r.list;
      const x = list[i];
      const p = d.past.rows[i < 0 ? ~i : 0]!;
      const who = i < 0 ? p.sides[d.past.find === 'ask' ? 0 : 1]!.name : nameOf('run' in x! ? x.run : x!.ask);
      const why = i < 0 ? d.then[~i]! : d.now[i]!;
      return `${PASS_TURNS[g][0]} ${who}${i >= 0 && d.what.has(i) ? ` [${d.what.get(i)!.map((k) => whatWord(k, d.past.find)).join(' · ')}]` : ''}${why ? ` (${why})` : ''}`;
    }),
  ).sort();
}

const ARCH = file([wall({ cuts: [cut(520, 3000)] })]);
const PIPES = [pipe(30, '가', 1000), pipe(31, '나', 3000), pipe(32, '다', 5000)];

describe('저장한 CSV 읽기', () => {
  it('다섯 언어의 칸 이름과 상태의 글이 사전의 번역과 같고, 서로 섞이지 않는다', () => {
    const all = [...new Set(Object.values(PASS_HEADS).flat().map(plainHead))];
    expect(all).toHaveLength(new Set(Object.values(PASS_HEADS).flatMap((list) => list.map(plainHead))).size);
    // 한 이름은 칸 하나의 것이다
    for (const name of all) expect(Object.values(PASS_HEADS).filter((list) => (list as readonly string[]).some((x) => plainHead(x) === name)), name).toHaveLength(1);
    const words: [string, readonly string[]][] = [
      ...Object.values(PASS_HEADS).flatMap((list): [string, readonly string[]][] => list.filter((x) => /[가-힣]/.test(x)).map((x) => [x, list])),
      ...([[STATES, STATE_WORDS.pass], [PLOTS, STATE_WORDS.ask], [FITS, STATE_WORDS.fit], [KINDS, STATE_WORDS.kind]] as const).flatMap(([from, own]) => Object.entries(from).map(([k, v]): [string, readonly string[]] => [v, (own as Record<string, readonly string[]>)[k]!])),
      ['여유 모자람', STATE_WORDS.pass.tight],
      ...Object.values(PASS_TURNS).map((list): [string, readonly string[]] => [list[0]!, list]),
      ['앞의 값', WAS],
    ];
    for (const [word, list] of words) for (const lang of Object.keys(LANGS)) expect(list.map(plainHead), `${lang} ${word}`).toContain(plainHead(to(lang)(word)));
    for (const own of [STATE_WORDS.pass, STATE_WORDS.ask, STATE_WORDS.fit, STATE_WORDS.kind, PASS_TURNS] as Record<string, readonly string[]>[]) {
      const of = Object.entries(own).flatMap(([k, list]) => [...new Set(list.map(plainHead))].map((w) => [w, k]));
      expect(new Set(of.map(([w]) => w)).size).toBe(of.length);
    }
    for (const lang of Object.keys(LANGS)) expect((Object.keys(WHAT) as What[]).filter((k) => lang !== 'ko' && !(whatWord(k, 'pass') in LANGS[lang]!)), lang).toEqual([]);
  });

  it('47·48차 앱이 어느 언어로 저장한 것이든 같은 줄로 읽고, 다시 견주면 모두 그대로다', async () => {
    const asks = file([ask(40, 'A', 1000), ask(41, 'B', 3080), ask(42, 'C', 7000, { at: [6900, 3000, 900] })]);
    const duct: Part = { g: 34, name: '덕트', cls: 'IFCDUCTSEGMENT', at: [7000, -500, 1000], size: [400, 1200, 250] };
    for (const [texts, find] of [[[ARCH, file([...PIPES, duct])], 'pass'], [[ARCH, file([...PIPES, duct]), asks], 'pass'], [[ARCH, file(PIPES), asks], 'ask']] as [string[], Find][]) {
      const r = await run(texts);
      const want = read(await saved(r, { find, old: true })).rows;
      const n = find === 'ask' ? 3 : 4;
      expect([want.length, want.every((p) => p.state), want.some((p) => p.fit)]).toEqual([n, true, find === 'pass' && texts.length > 2]);
      for (const lang of Object.keys(LANGS))
        for (const old of [true, false]) {
          const csv = await saved(r, { find, lang, old });
          expect([read(csv).find, read(csv).rows, read(csv).terms === null], lang).toEqual([find, want, old]);
          const d = await compare(r, csv);
          expect([PASS_GROUPS.filter((g) => d.groups[g].length), d.groups.same.length, d.notes.length], lang).toEqual([['same'], n, old ? 1 : 0]);
        }
    }
  });

  it('칸의 차례를 바꾸거나 표 프로그램이 다른 구분자·소수점으로 다시 저장해도 읽고, 필요 없는 칸은 없어도 된다', async () => {
    const r = await run([ARCH, file(PIPES)]);
    const rows = (await sheet(r, 'pass')).map((x) => x.map(String));
    const want = read(toCsv(rows)).rows;
    const write = (table: string[][], sep: string, dot = '.'): string => table.map((x) => x.map((c) => (/^-?\d+\.\d+$/.test(c) ? c.replace('.', dot) : c)).join(sep)).join('\r\n');
    expect(read(write(rows.map((x) => [...x].reverse()), '\t')).rows).toEqual(want);
    expect(read(write(rows, ';', ',')).rows).toEqual(want);
    const keep = ['부재 GlobalId', '설비 GlobalId', '지름 (mm)', '폭 (mm)', '높이 (mm)', 'X (m)', 'Y (m)', 'Z (m)'].map((c) => rows[0]!.indexOf(c));
    const d = await compare(r, write([['현장에서 고친 표'], ...rows.map((x) => keep.map((k) => x[k]!))], ','));
    expect(told(r, d)).toEqual(['그대로 가', '그대로 나', '그대로 다']);
  });

  it('겹친 곳의 CSV와 관통 자리의 CSV를 서로 섞지 않고, 다른 표는 까닭을 말한다', async () => {
    const files = await sources(ARCH, file(PIPES));
    const clashes = await find(files);
    expect('find' in (finish(readPast('간섭.csv', utf8(await clashCsv(clashes, [0, 1], [0, 0, 0], ko, termsOf(clashes, { only: null, usual: true, unseen: false }))))) as object)).toBe(false);
    const why = (csv: string): string => {
      try {
        read(csv);
      } catch (e) {
        if (e instanceof PastError) return e.message;
        throw e;
      }
      return '';
    };
    expect(why('층,이름,GlobalId\r\n1층,벽,a\r\n')).toBe('간섭 탭에서 저장한 CSV가 아닙니다. 두 요소의 GlobalId 칸을 찾지 못했습니다(겹친 곳과 가까운 곳은 「GlobalId 1」·「GlobalId 2」, 관통 자리는 「부재 GlobalId」·「설비 GlobalId」, 구멍 요청은 「요청 GlobalId」·「부재 GlobalId」).');
    expect(why('부재 GlobalId,설비 GlobalId,폭 (mm)\r\na,b,3\r\n')).toBe('「X (m)」·「Y (m)」·「Z (m)」 칸을 찾지 못해 견줄 수 없습니다.');
  });
});

describe('무엇이 달라졌는지', () => {
  const two = async (was: [Part[], Part[]], now: [Part[], Part[]], find: Find = 'pass'): Promise<string[]> => {
    const [a, b] = [await run(was.map((x) => file(x))), await run(now.map((x) => file(x)))];
    return told(b, await compare(b, await saved(a, { find, old: true })));
  };

  it('1 mm·3 mm·0.5°보다 작은 차이는 그대로다', async () => {
    const was = [pipe(30, '가', 1000), pipe(31, '나', 2000), pipe(32, '다', 3000), pipe(33, '라', 4000), duct(34, 5000, 10), duct(35, 6500, 10)];
    const now = [pipe(30, '가', 1002.5), pipe(31, '나', 2004), pipe(32, '다', 3000, { round: 55.4 }), pipe(33, '라', 4000, { round: 55.6 }), duct(34, 5000, 10.4), duct(35, 6500, 10.8)];
    expect(await two([[wall()], was], [[wall({ size: [9000, 200.8, 3000] })], now])).toEqual(['그대로 가', '그대로 다', '그대로 덕트34', '달라짐 나 [자리]', '달라짐 덕트35 [돌아간 각]', '달라짐 라 [크기]']);
  });

  it('벽이 두꺼워지면 가운데가 옮겨 가도 두께만 달라진 것이고, 밀리기까지 했으면 자리도 적는다', async () => {
    expect(await two([[wall()], PIPES], [[wall({ size: [9000, 300, 3000] })], PIPES])).toEqual(['가', '나', '다'].map((n) => `달라짐 ${n} [부재 두께]`));
    expect(await two([[wall()], PIPES], [[wall({ size: [9000, 300, 3000], at: [0, 60, 0] })], PIPES])).toEqual(['가', '나', '다'].map((n) => `달라짐 ${n} [자리 · 부재 두께]`));
    expect(await two([[wall()], PIPES], [[wall({ at: [0, 60, 0] })], PIPES])).toEqual(['가', '나', '다'].map((n) => `달라짐 ${n} [자리]`));
  });

  it('구멍이 생기거나 좁아지고, 45°로 돌아간 네모의 폭과 높이가 뒤바뀌는 것', async () => {
    expect(await two([[wall({ cuts: [cut(520, 3000)] })], PIPES], [[wall({ cuts: [cut(520, 3000, 200, 200), cut(521, 1000)] })], PIPES])).toEqual(['그대로 다', '달라짐 가 [구멍 상태]', '달라짐 나 [구멍 벽까지]']);
    const box = (turn: number): Part[] => [duct(34, 5000, turn)];
    expect(await two([[wall()], box(44.9)], [[wall()], box(45.1)])).toEqual(['그대로 덕트34']);
    expect(await two([[wall()], box(45)], [[wall()], box(60)])).toEqual(['달라짐 덕트34 [돌아간 각]']);
  });

  it('요청: 크기·깊이·걸친 부재·닿은 설비', async () => {
    const walls = [wall(), wall({ g: 21, name: '벽2', at: [0, 3000, 0], size: [9000, 300, 3000] })];
    const was = [ask(40, 'A', 1000), ask(41, 'B', 3000), ask(42, 'C', 5000), ask(43, 'D', 7000), ask(44, 'E', 6000)];
    const now = [ask(40, 'A', 1000, { size: [200, 260, 200], at: [900, -30, 900] }), ask(41, 'B', 3000, { size: [250, 200, 200], at: [2875, 0, 900] }), ask(42, 'C', 5000, { at: [4900, 3000, 900], size: [200, 300, 200] }), ask(43, 'D', 7000), ask(44, 'E', 6000, { at: [5850, 3000, 900], size: [300, 300, 200] })];
    const run2 = (asks: Part[], pipes: Part[]): Promise<PassResult> => run([file(walls), file(pipes), file(asks)]);
    const [a, b] = [await run2(was, PIPES), await run2(now, [...PIPES, pipe(33, '라', 7000)])];
    expect(told(b, await compare(b, await saved(a, { find: 'ask' })))).toEqual(['달라짐 A [요청 깊이]', '달라짐 B [크기]', '달라짐 C [요청 깊이 · 걸친 부재 · 닿은 설비]', '달라짐 D [닿은 설비]', '달라짐 E [크기 · 요청 깊이 · 걸친 부재]']);
  });
});

describe('짝짓기', () => {
  it('좌표의 원점이 달라져도 모형 좌표로 견준다', async () => {
    const far: Part = { g: 29, name: '먼 벽', at: [60000, 40000, 0], size: [200, 4000, 3000] };
    const o = { move: [2e7, 5e7, 0] as [number, number, number] };
    const [a, b] = [await run([file([wall()], o), file(PIPES, o)]), await run([file([far, wall()], o), file(PIPES, o)])];
    expect(shiftOf(a)).not.toEqual(shiftOf(b));
    expect(told(b, await compare(b, await saved(a)))).toEqual(['그대로 가', '그대로 나', '그대로 다']);
  });

  it('GlobalId를 새로 만들어 다시 내보낸 파일은 자리로 맞추고 그렇다고 적는다. 이름까지 바뀐 파일도 같다', async () => {
    const again = file([...PIPES.map((p, i) => ({ ...p, g: 70 + i })), pipe(75, '새 관', 7000)]);
    const a = await run([ARCH, file(PIPES)]);
    for (const names of [['f0.ifc', 'f1.ifc'], ['f0.ifc', '설비-2차.ifc']]) {
      const b = await run([ARCH, again], {}, names);
      // 자리가 맞은 줄들로 이름이 바뀐 파일인 줄 안다
      expect(told(b, await compare(b, await saved(a)))).toEqual(['그대로 가 (12)', '그대로 나 (12)', '그대로 다 (12)', '새로 생김 새 관']);
    }
  });

  it('요청 둘이 자리를 바꾸거나 비운 자리로 옮기면 제 GlobalId를 따른다', async () => {
    const walls = [wall(), wall({ g: 21, name: '벽2', at: [0, 3000, 0] })];
    const at = (g: number, name: string, y: number): Part => ask(g, name, 1000, { at: [900, y, 900] });
    const r = async (x: Part[]): Promise<PassResult> => run([file(walls), file(x)]);
    const a = await r([at(40, 'A', 0), at(41, 'B', 3000)]);
    const b = await r([at(40, 'A', 3000), at(41, 'B', 0)]);
    expect(told(b, await compare(b, await saved(a, { find: 'ask' })))).toEqual(['달라짐 A [걸친 부재]', '달라짐 B [걸친 부재]']);
    // 벽만 GlobalId를 새로 만들었으면 걸친 부재가 바뀐 것이 아니다
    const c = await run([file(walls.map((w) => ({ ...w, g: w.g + 60 }))), file([at(40, 'A', 0), at(41, 'B', 3000)])]);
    expect(told(c, await compare(c, await saved(a, { find: 'ask' })))).toEqual(['그대로 A (12)', '그대로 B (12)']);
  });

  it('떨어진 두 장을 지나는 관은 자리마다 맞추고, 한 장만 지나게 되면 그쪽만 없어진다. 속에서 이은 두 관이 하나가 되어도 같은 자리다', async () => {
    const twin = file(
      [{ g: 20, name: '벽', bare: true }, ...[0, 400].map((y, i): Part => ({ g: 21 + i, name: `켜${i}`, cls: 'IFCBUILDINGELEMENTPART', storey: 0, at: [0, y, 0], size: [9000, 150, 3000] }))],
      { rels: [['IFCRELAGGREGATES', '@20,(@21,@22)']] },
    );
    const a = await run([twin, file(PIPES)]);
    expect(a.list).toHaveLength(6);
    // 「나」는 뒤 장에 닿기 전에 끝나고, 「다」는 앞 장을 지난 자리에서 시작한다
    const b = await run([twin, file([PIPES[0]!, pipe(31, '나', 3000, { size: [750, 1, 1] }), pipe(32, '다', 5000, { at: [5000, 200, 1000], size: [500, 1, 1] })])]);
    const d = await compare(b, await saved(a));
    expect(told(b, d)).toEqual(['그대로 가', '그대로 가', '그대로 나', '그대로 다', '없어짐 나', '없어짐 다']);
    expect(d.groups.gone.map((i) => d.past.rows[~i]!).map((p) => [p.sides[1]!.name, p.y]).sort()).toEqual([['나', 0.475], ['다', 0.075]]);
    // 두 관이 벽 속에서 이어진 자리(구멍 상태는 확실하지 않음) → 관 하나
    const halves = [pipe(30, '가', 1000, { size: [600, 1, 1] }), pipe(35, '가 뒤', 1000, { at: [1000, 100, 1000], size: [600, 1, 1] })];
    const [c, e] = [await run([ARCH, file(halves)]), await run([ARCH, file([PIPES[0]!])])];
    expect([c.list.length, c.list[0]!.also >= 0]).toEqual([1, true]);
    expect(told(e, await compare(e, await saved(c)))).toEqual(['달라짐 가 [구멍 상태] (12)']);
    const back = await compare(c, await saved(e));
    expect([back.groups.moved, back.what.get(0), back.now[0]]).toEqual([[0], ['state'], 12]);
    const own = await compare(c, await saved(c));
    expect([own.groups.same, own.now[0]]).toEqual([[0], 0]);
  });

  it('GlobalId가 같은 요소가 아주 많아도 자리로 맞춘다(표를 갈라 셈한다)', async () => {
    const n = 1100;
    const r = await run([ARCH, file([PIPES[0]!])]);
    const x = r.list[0]!;
    const many = { ...r, list: Array.from({ length: n }, (_, i) => ({ ...x, at: [i * 0.5, 0.1, 1 + (i % 7) / 10] as [number, number, number] })) };
    // 저마다 12 mm 옆에 있었고, 300째 하나는 지금 없다
    const was = { ...many, list: many.list.map((y) => ({ ...y, at: [y.at[0] + 0.012, y.at[1], y.at[2]] as [number, number, number] })) };
    const now = { ...many, list: many.list.filter((_, i) => i !== 300) };
    const d = await compare(now, await saved(was));
    expect([d.groups.moved.length, d.groups.gone]).toEqual([n - 1, [~300]]);
    expect(now.list.every((y, i) => Math.abs(d.past.rows[d.was[i]!]!.x! - shiftOf(r)[0]! - y.at[0] - 0.012) < 0.002)).toBe(true);
  });
});

describe('알 수 없는 것과 이어 견주기', () => {
  it('거른 채 저장한 CSV와 견주면 걸러 둔 것일 수 있는 줄을 새로 생긴 것이라 하지 않는다', async () => {
    const r = await run([ARCH, file(PIPES), file([ask(40, 'A', 1000), ask(41, 'B', 7000)])]);
    const kept = (only: string, list: PassRow[], spare = 0): Promise<string> => saved(r, { only, list, spare });
    const none = r.list.filter((x) => x.state === 'none');
    expect([r.list.length, none.length]).toEqual([3, 2]);
    // 구멍 없음만 저장: 「나」는 구멍이 있어 빠졌을 줄이다
    const d = await compare(r, await kept('none/', none));
    expect(told(r, d)).toEqual(['그대로 가', '그대로 다', '알 수 없음 나 (5)']);
    expect(d.notes).toEqual(['앞의 목록을 거른 채 저장한 CSV입니다. 걸러 둔 짝일 수 있는 것은 「알 수 없음」에 둡니다.']);
    expect(told(r, await compare(r, await kept('/in', r.list.filter((x) => x.fit === 'in'))))).toEqual(['그대로 가', '알 수 없음 나 (5)', '알 수 없음 다 (5)']);
    // 여유를 100 mm로 넣고 「여유 모자람」만 저장: 지금의 여유가 아니라 그때의 여유로 가린다
    expect(told(r, await compare(r, await kept('tight/', r.list.filter((x) => x.state === 'hole'), 0.1)))).toEqual(['그대로 나', '알 수 없음 가 (5)', '알 수 없음 다 (5)']);
    // 거른 갈래에 드는 줄이 앞에 없었다: 새로 생긴 것이되, 상태만 달라진 것일 수 있다고 적는다
    expect(told(r, await compare(r, await kept('none/', none.slice(1))))).toEqual(['그대로 다', '새로 생김 가 (13)', '알 수 없음 나 (5)']);
    expect(REASONS[13]).toContain('거');
    // 요청의 「닿은 설비 없음」
    const [head, ...rows] = await askSheet(r, r.asks.filter((x) => !x.runs), shiftOf(r), ko);
    expect(told(r, await compare(r, withTerms(head as string[], rows, ko, passTerms(r, 'ask', '/idle', 0))))).toEqual(['그대로 B', '알 수 없음 A (5)']);
  });

  it('고른 요소나 연 파일이 다르거나 형상이 없어진 것은 까닭과 함께 가른다', async () => {
    const duct: Part = { g: 34, name: '덕트', cls: 'IFCDUCTSEGMENT', at: [7000, -500, 1000], size: [400, 1200, 250] };
    const mep = file([...PIPES, duct]);
    const [all, few] = [await run([ARCH, mep]), await run([ARCH, mep], { classes: ['', 'IfcPipeSegment'] })];
    const d = await compare(few, await saved(all));
    expect([told(few, d), d.apart]).toEqual([['그대로 가', '그대로 나', '그대로 다', '알 수 없음 덕트 (7)'], true]);
    expect(told(all, await compare(all, await saved(few)))).toEqual(['그대로 가', '그대로 나', '그대로 다', '알 수 없음 덕트 (4)']);
    // 「나」는 형상이 없어졌고 「다」는 지워졌다
    const less = await run([ARCH, file([PIPES[0]!, { ...PIPES[1]!, round: undefined, bare: true }, duct])]);
    expect(told(less, await compare(less, await saved(all)))).toEqual(['그대로 가', '그대로 덕트', '알 수 없음 나 (8)', '요소가 지워짐 다']);
    // 설비를 두 파일로 나눠 저장한 뒤 하나만 연다
    const [both, one] = [await run([ARCH, file(PIPES.slice(0, 2)), file([PIPES[2]!])]), await run([ARCH, file(PIPES.slice(0, 2))])];
    expect(told(one, await compare(one, await saved(both)))).toEqual(['그대로 가', '그대로 나', '열지 않은 파일 다']);
    expect(told(both, await compare(both, await saved(one)))).toEqual(['그대로 가', '그대로 나', '알 수 없음 다 (3)']);
    // 물어볼 곳이 멈췄으면 지워졌다고 하지 않는다
    const dead = { ...less, files: less.files.map((f) => ({ ...f, client: { byGuid: () => Promise.reject(new Error('멈춤')), guids: (ids: Uint32Array) => f.client.guids(ids) } })) } as unknown as PassResult;
    expect(told(dead, await compare(dead, await saved(all)))).toEqual(['그대로 가', '그대로 덕트', '알 수 없음 나 (9)', '알 수 없음 다 (9)']);
  });

  it('열지 않은 파일의 요소 하나만 다른 파일로 옮겨 갔으면 나머지는 열지 않은 파일이다. 파일을 합친 것이면 없는 것은 지워진 것이다', async () => {
    const [A, B] = [PIPES[0]!, [PIPES[1]!, PIPES[2]!, pipe(33, '라', 7000), pipe(34, '마', 8000)]];
    const names = ['건축.ifc', '배관.ifc', '덕트.ifc'];
    const was = await saved(await run([ARCH, file([A]), file(B)], {}, names));
    const now = async (parts: Part[], own = '배관.ifc'): Promise<string[]> => {
      const r = await run([ARCH, file(parts)], {}, ['건축.ifc', own]);
      return told(r, await compare(r, was));
    };
    // 「나」만 배관 파일로 옮기고 덕트 파일은 열지 않았다
    expect(await now([A, B[0]!])).toEqual(['그대로 가', '그대로 나', '열지 않은 파일 다', '열지 않은 파일 라', '열지 않은 파일 마']);
    // 덕트 파일을 배관 파일에 합치며 「마」를 지웠다
    expect(await now([A, ...B.slice(0, 3)])).toEqual(['그대로 가', '그대로 나', '그대로 다', '그대로 라', '요소가 지워짐 마']);
    // 이름을 바꾼 덕트 파일만 열었고 셋이 지워졌다: 배관 파일은 열지 않은 것이다
    expect(await now([B[0]!], '덕트-2차.ifc')).toEqual(['그대로 나', '열지 않은 파일 가', '요소가 지워짐 다', '요소가 지워짐 라', '요소가 지워짐 마']);
  });

  it('견준 결과를 저장한 CSV를 다시 고르면, 그때 있던 것만 앞의 것이고 보지 못한 것은 마지막 값으로 이어 간다', async () => {
    const [p1, p2] = [file(PIPES.slice(0, 2)), file([PIPES[2]!])];
    const first = await run([ARCH, p1, p2]);
    // 둘째 주: 「가」를 지우고 「나」를 굵게 했고, 「다」의 파일은 열지 않았다
    const second = await run([ARCH, file([pipe(31, '나', 3000, { round: 70 }), pipe(36, '라', 7000)])]);
    const d = await compare(second, await saved(first));
    expect(told(second, d)).toEqual(['달라짐 나 [크기 · 구멍 벽까지]', '새로 생김 라', '열지 않은 파일 다', '요소가 지워짐 가']);
    for (const lang of Object.keys(LANGS)) {
      const csv = await passTurnsCsv(d, second, 0, shiftOf(second), to(lang));
      const past = read(csv);
      expect([past.rows.map((x) => [x.sides[1]!.name, x.dia, x.state]), past.out, past.gone.size], lang).toEqual([[['라', 110, 'none'], ['나', 140, 'hole'], ['다', 110, 'none']], 1, 1]);
      // 셋째 주: 「가」를 되살리고 「다」의 파일을 다시 열었더니 그 사이 옮겨졌다
      const third = await run([ARCH, file([PIPES[0]!, pipe(31, '나', 3000, { round: 70 }), pipe(36, '라', 7000)]), file([pipe(32, '다', 5100)])]);
      const e = await compare(third, csv);
      expect(told(third, e), lang).toEqual(['그대로 나', '그대로 라', '달라짐 다 [자리]', '새로 생김 가 (11)']);
      expect(e.notes[0]).toContain('줄 1개');
    }
    const [head, ...lines] = (await passTurnsCsv(d, second, 0, shiftOf(second), ko)).trim().split('\r\n');
    expect(head!.replace('\ufeff', '').split(',').slice(0, 5)).toEqual(['상태', '달라진 것', '까닭', '구멍 상태', '확실하지 않은 까닭']);
    expect(lines.map((l) => l.split(',').slice(0, 4))).toEqual([['새로 생김', '', '', '구멍 없음'], ['달라짐', '크기 · 구멍 벽까지', '', '구멍 있음'], ['요소가 지워짐', '', '', ''], ['열지 않은 파일', '', '', '']]);
  });
});
