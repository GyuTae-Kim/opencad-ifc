/**
 * 재료의 장부(billprices.ts)를 표 프로그램과 주고받고, 이름이 조금 다른 재료를 찾는다(99차, 순수 — DOM 없음). 고르는 칸은 pricepanel.ts.
 *
 * - CSV의 줄은 재료 하나다: 재료 · 단가 · 단가의 단위 · 할증 · 밀도 · 공종 · 화폐 · 열쇠. 무엇에 매기는지는 단위가 말한다(m³면 부피). 열쇠는 이름만으로 정해지지 않는 것(문과 창, 설비의 품목)에만 있다
 * - 받을 때는 칸의 이름으로 자리를 찾는다. 다른 언어의 화면에서 저장한 것이면 이름을 모르므로, 칸의 수가 같으면 내보낸 차례로 본다. 나누는 글자는 쉼표 · 세미콜론 · 탭 가운데 머리줄에 가장 많은 것이다
 * - 읽지 못한 줄은 넘겨짚지 않고 몇째 줄이 왜인지 말한다. 이미 있는 줄과 값이 다르면 부르는 쪽이 묻는다
 * - 결정(2026-12-26) 비슷한 이름: 빈칸 · 기호 · 대소문자 · 전각 · 낱말의 차례만 다르거나, 글자가 넷에 하나까지 다른 것. 이름 속의 수는 모두 같아야 한다(C24와 C27, 200×100과 200×200은 다른 재료다). 비슷해도 스스로 잇지 않고 묻는다
 */
import { TON, type BillRow, type Ledger, type Measure, type Per, type Price, type Units, entryKey } from './bill';
import { readNumber } from './format';
import { uiText } from './screen';

const HEADS = { name: '재료', price: '단가', unit: '단가의 단위', waste: '할증', density: '밀도', trade: '공종', cur: '화폐', key: '열쇠' } as const;
type Head = keyof typeof HEADS;
const ORDER = Object.keys(HEADS) as Head[];
const TAILS: Partial<Record<Head, string>> = { waste: ' (%)', density: ' (kg/m³)' };

const FOOT = 0.3048;
/** 단위의 글(전각과 위첨자를 편 소문자)마다 무엇의 단위인지. ton은 나라마다 달라(미국의 2,000 lb) 읽지 않는다 */
const UNITS: Readonly<Record<string, readonly [Measure, Per]>> = {
  m3: ['volume', { symbol: 'm³', toSI: 1 }],
  ft3: ['volume', { symbol: 'ft³', toSI: FOOT ** 3 }],
  yd3: ['volume', { symbol: 'yd³', toSI: (3 * FOOT) ** 3 }],
  m2: ['area', { symbol: 'm²', toSI: 1 }],
  ft2: ['area', { symbol: 'ft²', toSI: FOOT ** 2 }],
  yd2: ['area', { symbol: 'yd²', toSI: (3 * FOOT) ** 2 }],
  m: ['length', { symbol: 'm', toSI: 1 }],
  ft: ['length', { symbol: 'ft', toSI: FOOT }],
  kg: ['weight', { symbol: 'kg', toSI: 1 }],
  t: ['weight', TON],
  lb: ['weight', { symbol: 'lb', toSI: 0.45359237 }],
};
/** 고를 수 있는 단위들 */
export const UNIT_LIST: readonly (readonly [Measure, Per])[] = [...Object.values(UNITS), ['count', { symbol: '', toSI: 1 }]];
const COUNTS = new Set(['개', '個', '个', 'ea', 'pc', 'pcs', 'stk', 'stück', 'nr']);
export function unitIn(text: string): readonly [Measure, Per] | undefined {
  const s = text.normalize('NFKC').toLowerCase().replace(/[\s.^]/g, '');
  if (COUNTS.has(s) || (s && s === uiText('개').toLowerCase())) return ['count', { symbol: '', toSI: 1 }];
  return Object.hasOwn(UNITS, s) ? UNITS[s] : undefined;
}
/** 열쇠에서 재료의 이름. 이름만으로 정해지지 않는 것(문과 창 · 설비)이면 whole이 거짓이다 */
export function nameIn(key: string): { name: string; whole: boolean } {
  try {
    const [group, stuff, ...rest] = JSON.parse(key.replace(/\][^\]]*$/, ']')) as unknown[];
    return { name: [stuff, ...rest].filter((x) => typeof x === 'string').join(' '), whole: (group === 'stuff' || group === 'finish') && !rest.length };
  } catch {
    return { name: key, whole: false };
  }
}
export const stuffKey = (name: string): string => JSON.stringify(['stuff', name.normalize('NFC').replace(/\s+/g, ' ').trim()]);

/** 장부의 표. units는 단위를 적지 않은 옛 줄의 단위(연 파일의 것) */
export function packList(prices: ReadonlyMap<string, Price>, units: Units): (string | number | null)[][] {
  return [
    ORDER.map((h) => `${uiText(HEADS[h])}${TAILS[h] ?? ''}`),
    ...[...prices].map(([key, { by, price, waste, per, cur, density, trade }]) => {
      const { name, whole } = nameIn(key);
      return [name, price ?? null, price === undefined ? '' : (per ?? units[by]).symbol || uiText('개'), waste || null, density ?? null, trade ?? '', cur ?? '', whole ? '' : key];
    }),
  ];
}

/** 칸을 나누는 글자: 그 줄에 가장 많은 것 */
export function commaIn(line: string): string {
  const first = line.replace(/"[^"]*"/g, '');
  return [',', ';', '\t'].reduce((m, c) => (first.split(c).length > first.split(m).length ? c : m));
}
/** CSV의 글을 칸들로. 따옴표 속의 줄바꿈과 겹따옴표까지 */
export function cellsOf(text: string, comma = commaIn(/^[^\r\n]*/.exec(text)![0])): string[][] {
  const out: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const put = (): void => (out.at(-1)!.push(cell), void (cell = ''));
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === comma) put();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      put();
      out.push([]);
    } else cell += c;
  }
  if (cell || out.at(-1)!.length) put();
  return out.filter((r) => r.some((x) => x.trim()));
}
/** 표 프로그램이 저장한 바이트를 글로. UTF-8이 아니면 화면 언어에서 흔한 옛 부호로 읽는다 */
export function textOf(bytes: ArrayBuffer, language: string): string {
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (head[0] === 0xff && head[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(language.startsWith('ko') ? 'euc-kr' : language.startsWith('ja') ? 'shift_jis' : language.startsWith('zh') ? 'gb18030' : 'windows-1252').decode(bytes);
  }
}
export interface ListRead {
  lines: [key: string, price: Price][];
  /** 읽지 못한 줄: 몇째 줄(머리줄이 1)과 까닭(사전 열쇠) */
  bad: { line: number; why: string }[];
}
/** 받은 표에서 장부의 줄들을. 장부의 표가 아니면 null */
export function parseList(text: string): ListRead | null {
  const [head = [], ...rows] = cellsOf(text.replace(/^\u{feff}/u, ''));
  const plain = (s: string): string => s.normalize('NFKC').replace(/\s*\([^()]*\)\s*$/, '').trim().toLowerCase();
  const at = new Map<Head, number>();
  head.forEach((c, i) => ((h) => h && !at.has(h) && at.set(h, i))(ORDER.find((x) => [HEADS[x], uiText(HEADS[x]), x].some((w) => plain(w) === plain(c)))));
  if (!at.has('name')) {
    if (at.size || head.length !== ORDER.length) return null;
    ORDER.forEach((h, i) => at.set(h, i));
  }
  if (!['price', 'density', 'trade', 'waste'].some((h) => at.has(h as Head))) return null;
  const out: ListRead = { lines: [], bad: [] };
  rows.forEach((row, i) => {
    // 수식이 되지 않게 붙인 따옴표를 뗀다(csv.ts csvCell)
    const cell = (h: Head): string => ((k) => (k === undefined ? '' : (row[k] ?? '').trim().replace(/^'(?=[=+\-@])/, '')))(at.get(h));
    const fail = (why: string): void => void out.bad.push({ line: i + 2, why });
    const num = (h: Head, unit = ''): number | undefined | null => (cell(h) ? (readNumber(cell(h), unit).v ?? null) : undefined);
    const name = cell('name');
    let key = cell('key');
    if (key) {
      if (nameIn(key).name === key) return fail('열쇠를 읽지 못함');
    } else if (!name) return fail('재료의 이름이 없음');
    else key = stuffKey(name);
    const [price, waste, density] = [num('price'), num('waste', '%'), num('density')];
    if (price === null || waste === null || density === null) return fail('수를 읽지 못함');
    if ((waste ?? 0) < -100 || (density !== undefined && density <= 0)) return fail('쓸 수 없는 수');
    const unit = cell('unit') ? unitIn(cell('unit')) : undefined;
    if (price !== undefined && !unit) return fail('단가의 단위를 읽지 못함');
    const [cur, trade] = [cell('cur'), cell('trade')];
    out.lines.push([key, { by: unit?.[0] ?? 'volume', ...(price === undefined ? {} : { price }), waste: waste ?? 0, ...(unit ? { per: unit[1] } : {}), ...(cur ? { cur } : {}), ...(density ? { density } : {}), ...(trade ? { trade } : {}) }]);
  });
  return out;
}
/** 두 줄이 같은 값인지. 단위를 적지 않은 옛 줄은 연 파일의 단위로 본다 */
export const sameLine = (a: Price, b: Price, units: Units): boolean => {
  const of = ({ by, price, waste, per, cur, density, trade }: Price): string => JSON.stringify([price === undefined ? '' : [by, (per ?? units[by]).symbol, price, cur ?? ''], waste, density ?? 0, trade ?? '']);
  return of(a) === of(b);
};

/** 고쳐 써야 하는 글자의 수. most를 넘으면 그만 센다 */
function apart(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return Infinity;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    if (next.every((v) => v > most)) return Infinity;
    row = next;
  }
  return row[b.length]!;
}
interface Shape {
  numbers: string;
  letters: string;
  words: string;
}
function shapeOf(name: string): Shape {
  const s = name.normalize('NFKC').toLowerCase();
  const words = s.match(/\p{L}+|\d+(?:\.\d+)?/gu) ?? [];
  return { numbers: words.filter((w) => /\d/.test(w)).sort().join(' '), letters: words.filter((w) => !/\d/.test(w)).join(''), words: [...words].sort().join(' ') };
}
/** 비슷한 만큼(0이면 적는 법만 다름). 비슷하지 않으면 Infinity */
function near(a: Shape, b: Shape): number {
  if (a.numbers !== b.numbers) return Infinity;
  if (a.words === b.words || a.letters === b.letters) return 0;
  const most = Math.floor(Math.min(a.letters.length, b.letters.length) / 4);
  return most ? ((d) => (d <= most ? d : Infinity))(apart(a.letters, b.letters, most)) : Infinity;
}
export const alike = (a: string, b: string): boolean => near(shapeOf(a), shapeOf(b)) < Infinity;
/** 장부에 없는 재료마다, 장부에서 이름이 가장 비슷한 줄. 이미 답한 것은 뺀다. 일의 양: 그런 재료의 수 × 장부의 줄의 수 */
export function guesses(rows: readonly BillRow[], ledger: Ledger): { row: BillRow; key: string; name: string }[] {
  const book = [...(ledger.prices?.keys() ?? [])].flatMap((key) => ((n) => (n.whole ? [{ key, name: n.name, shape: shapeOf(n.name) }] : []))(nameIn(key)));
  return rows.flatMap((row) => {
    if (row.word || (row.group !== 'stuff' && row.group !== 'finish') || entryKey(ledger, row.key) !== undefined || ledger.alias?.has(row.key)) return [];
    const own = shapeOf(row.stuff);
    let best: { key: string; name: string; far: number } | undefined;
    for (const { key, name, shape } of book) ((far) => far < (best?.far ?? Infinity) && (best = { key, name, far }))(near(own, shape));
    return best ? [{ row, key: best.key, name: best.name }] : [];
  });
}
