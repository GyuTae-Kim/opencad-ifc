/**
 * 속성을 표로 내고, 엑셀에서 고친 표를 다시 받아 달라진 칸을 찾는다(105차, 순수 — DOM 없음). 창은 celldlg.ts, 파일의 꼴은 xlsx.ts, 파일에서 읽는 것은 src/ifc/model/cells.ts, 적는 것은 src/ifc/write/cellwrite.ts
 *
 * - 한 줄이 요소 하나이고 `GlobalId`가 열쇠다. 줄을 지우거나 정렬하거나 열을 옮기고 지워도 된다: 표에 없는 요소와 열은 건드리지 않는다. 머리글은 「세트.속성 [꼴 형 단위]」이고, 받을 때는 대괄호 앞의 이름만으로 찾는다
 * - 엑셀이 바꾼 것을 사람이 고친 것으로 읽지 않는다: 앞의 0이 없어진 번호, 날짜가 된 글, 지수로 줄어든 긴 번호, 수가 된 「1E5」는 고친 것에서 빼고 말한다. .xlsx에는 내보낼 때의 값도 숨겨 둔 시트에 담아, 손대지 않은 칸과
 *   내보낸 뒤에 파일에서 바뀐 값을 가른다. CSV에는 그런 자리가 없어 지금 파일과 다른 것이 모두 고친 것이다
 * - 수: 엑셀은 15자리까지 지키므로 15자리까지 같으면 같은 값이다. CSV의 「1,234」처럼 천 단위인지 소수점인지 알 수 없는 글은 넘겨짚지 않는다. 다만 지금 값과 같게 읽을 길이 있으면 고치지 않은 것이다
 * - 결정(2026-12-26) 형식에서 물려받은 값을 고치면 처음에는 그 요소에만 따로 적는다. 형식의 값을 고치면 표에 없는 요소까지 바뀌기 때문이다. 형식을 고치기로 했으면, 표에서 그 형식의 줄이 모두 같은 값일 때만 형식에 적고 아니면 요소마다 적는다
 * - 일의 양: 줄의 수 × 열의 수
 */
import type { Cell, CellChange, CellChoices, CellColumn, CellKind, CellPath, CellRow, CellSaid, ExpressId } from '../contracts';
import { uiText } from './screen';
import { CELL_MOST, LOOK, type Look, type Raw } from './xlsx';

export const GUID_HEAD = 'GlobalId';
/** STEP의 번호: GlobalId가 겹친 파일에서만 쓴다 */
export const STEP_HEAD = 'STEP';
const CLASS_HEAD = 'IfcClassification.';
const INFO = { cls: '클래스', storey: '층', type: '형식' } as const;
export const KIND_WORDS: Readonly<Record<CellKind, string>> = { text: '글', int: '정수', num: '수', bool: '참거짓', logic: '참거짓', enum: '고르기', list: '목록', nums: '수목록', range: '범위', read: '보기만' };
const NUMERIC: ReadonlySet<CellKind> = new Set(['int', 'num']);
const JOIN = '; ';

const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** 열의 이름(대괄호 앞) */
export function nameOfPath(path: CellPath): string {
  if ('attr' in path) return path.attr;
  if ('info' in path) return uiText(INFO[path.info]);
  return tidy('system' in path ? CLASS_HEAD + path.system : `${path.set}.${path.prop}`);
}
/** 머리글. 대괄호 속은 빈칸으로 나눈다: 쉼표를 쓰면 다시 저장한 CSV에서 칸을 나누는 글자로 잘못 읽힌다 */
export const headOf = (c: CellColumn): string => (c.kind === 'read' && !c.unit ? nameOfPath(c.path) : 'set' in c.path ? `${nameOfPath(c.path)} [${[uiText(KIND_WORDS[c.kind]), c.type, c.unit].filter(Boolean).join(' ')}]` : nameOfPath(c.path));

/** 칸 하나를 표에 적을 값과 모양. 엑셀의 한 칸에 들어가지 않는 글은 적지 않는다(long) */
export function cellOut(c: CellColumn, cell: Cell | null): { v: string | number | null; look: Look; long?: true } {
  const read = c.kind === 'read' || !!cell?.lock;
  if (cell?.v === undefined || cell.v === null) return { v: null, look: read ? LOOK.readText : NUMERIC.has(c.kind) ? LOOK.any : LOOK.text };
  if (typeof cell.v === 'number') return { v: cell.v, look: read ? LOOK.readAny : LOOK.any };
  const v = typeof cell.v === 'boolean' ? (cell.v ? 'TRUE' : 'FALSE') : cell.v === 'U' && (cell.kind ?? c.kind) === 'logic' ? 'UNKNOWN' : cell.v;
  return v.length > CELL_MOST ? { v: null, look: LOOK.readText, long: true } : { v, look: read ? LOOK.readText : LOOK.text };
}

// ── CSV ──

const PLAIN_INT = /^(?:0|-?[1-9]\d{0,14})$/;
/** 날짜로 바꿔 읽는 짧은 글: 1-2 · 3/4 · 2026.1.2, 달의 이름과 숫자(MAR1 · Jan 5 · 3월 4일) */
const dayish = (s: string): boolean => /^\d{1,4}[-/. ]\d{1,2}(?:[-/. ]\d{1,4})?$/.test(s) || /^(?:\d{1,4}[-/. ]?)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mrz|mai|okt|dez)[a-z]*[-/. ]?\d{0,4}$/i.test(s) || /^\d{1,2}월(?: ?\d{1,2}일)?$/.test(s);
/** 표 프로그램이 수나 날짜나 수식으로 바꿔 읽는 글: 숫자와 부호뿐인 글(앞의 0 · 긴 번호 · 1E5), 날짜가 되는 글, 수식의 첫 글자 */
export const fragile = (s: string): boolean => !PLAIN_INT.test(s) && (/^[=+\-@\t\r]/.test(s) || (/^[\d.,:/\-+ ]+(?:[eE][-+]?\d+)?\s*%?$/.test(s) && /\d/.test(s)) || dayish(s) || /^(?:true|false|wahr|falsch)$/i.test(s));
/** 표 → CSV의 글. 바뀌기 쉬운 글은 엑셀이 글로 읽는 꼴(="0012")로 적는다. 독일어처럼 소수점이 쉼표인 언어에서는 세미콜론으로 나눈다 */
export function csvOf(rows: readonly (readonly (string | number | null)[])[], comma: ',' | ';'): string {
  const cell = (v: string | number | null): string => {
    if (v === null) return '';
    const s = typeof v === 'number' ? (comma === ';' ? String(v).replace('.', ',') : String(v)) : fragile(v) && !/[\r\n]/.test(v) ? `="${v.replace(/"/g, '""')}"` : v;
    return /[",;\t\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `${rows.map((r) => r.map(cell).join(comma)).join('\r\n')}\r\n`;
}
/** CSV에서 읽은 칸: 엑셀이 셈하지 않고 남긴 ="…"와, 수식을 막으려 붙인 따옴표를 뗀다 */
export const csvRaw = (s: string): Raw => ((m) => ((v) => (v === '' ? null : { t: 's' as const, v }))(m ? m[1]!.replace(/""/g, '"') : s.replace(/^'(?=[=+\-@\t])/, '')))(/^="([\s\S]*)"$/.exec(s));

// ── 받은 표 ──

export interface Sheet {
  /** 머리줄과 그 아래의 줄들, 머리줄이 몇째 줄인지(1부터) */
  head: string[];
  rows: Raw[][];
  line: number;
  /** 내보낼 때의 값들(.xlsx에 숨겨 둔 시트): 같은 꼴의 표 */
  base?: { head: string[]; rows: Raw[][] };
  /** CSV: 모든 칸이 글이고, 소수점이 쉼표인지 */
  csv?: { comma: boolean };
}
const wordOf = (r: Raw): string => (r ? tidy(String(r.v)) : '');
/** 머리줄(GlobalId가 든 줄)을 찾아 나눈다. 위에 제목 줄을 더한 표까지 본다. 없으면 null */
export function sheetOf(rows: readonly Raw[][]): Pick<Sheet, 'head' | 'rows' | 'line'> | null {
  const at = rows.slice(0, 30).findIndex((r) => r.some((c) => wordOf(c).toLowerCase() === GUID_HEAD.toLowerCase()));
  return at < 0 ? null : { head: rows[at]!.map(wordOf), rows: rows.slice(at + 1), line: at + 2 };
}
/** 내보낼 때의 값을 담는 시트의 머리글: 화면 언어와 상관없이 열을 그대로 되찾게 JSON으로 적는다 */
export const baseHeadOf = (c: CellColumn): string => JSON.stringify({ name: nameOfPath(c.path), ...('info' in c.path ? { info: true } : {}), ...('set' in c.path ? { set: c.path.set, kind: c.kind, type: c.type, unit: c.unit } : {}) });
export function baseHead(text: string): CellSaid {
  try {
    const x = JSON.parse(text) as CellSaid;
    if (typeof x.name === 'string') return x;
  } catch {
    // 앱이 적은 것이 아니면 보통 머리글로 읽는다
  }
  return readHead(text);
}
/** 머리글 하나: 대괄호 앞의 이름과, 대괄호 속의 꼴과 형과 단위 */
export function readHead(text: string): CellSaid {
  const m = /^(.*?)\s*\[([^[\]]*)\]$/.exec(text);
  const words = m?.[2]!.split(' ') ?? [];
  const at = words.findIndex((w) => /^IFC[A-Z0-9_]+$/i.test(w));
  const kind = (Object.keys(KIND_WORDS) as CellKind[]).filter((k) => words[0] === uiText(KIND_WORDS[k]) || words[0] === KIND_WORDS[k]);
  return { ...(kind.length === 1 && at >= 0 ? { kind: kind[0]! } : {}), name: m && at >= 0 ? m[1]! : m && Object.values(KIND_WORDS).some((w) => words[0] === uiText(w) || words[0] === w) ? m[1]! : text, ...(at >= 0 ? { type: words[at]!.toUpperCase(), ...(words[at + 1] ? { unit: words[at + 1] } : {}) } : {}) };
}
/** 파일의 열을 묻기 전에, 머리글에서 세트와 속성으로 보이는 것들. 내보낼 때의 머리글(base)이 있으면 형과 단위는 그것이다: 고치다 대괄호를 지웠어도 수의 단위를 안다 */
export function saidIn({ head, base }: Pick<Sheet, 'head' | 'base'>): CellSaid[] {
  const before = new Map((base?.head ?? []).map((text) => baseHead(text)).map((x) => [x.name.toLowerCase(), x]));
  return head.map(readHead).flatMap((x) => (x.name.startsWith(CLASS_HEAD) ? [{ name: x.name, system: x.name.slice(CLASS_HEAD.length) }] : /^[^.]+\../.test(x.name) ? [before.get(x.name.toLowerCase()) ?? x] : []));
}

export interface Placed {
  /** 표의 열마다 파일의 열(읽지 않는 열이면 null) */
  at: (number | null)[];
  columns: CellColumn[];
  guid: number;
  step: number;
  /** 읽지 않은 열의 머리글 */
  ignored: string[];
}
/** 표의 열을 파일의 열에 잇는다. columns는 파일에 있는 것과 saidIn으로 물은 것 */
export function placeColumns(head: readonly string[], columns: readonly CellColumn[], base: readonly string[] = [], filled: (k: number) => boolean = () => true): Placed {
  const by = new Map<string, number>();
  // 요소가 가진 열이 먼저다: 이름에 점이 든 세트를 첫 점에서 잘못 나눈 것보다
  columns.map((c, i) => ({ c, i })).sort((a, b) => Number(!a.c.count) - Number(!b.c.count) || a.i - b.i).forEach(({ c, i }) => ((k) => by.has(k) || by.set(k, i))(nameOfPath(c.path).toLowerCase()));
  const used = new Set<number>();
  const [guid, step] = [GUID_HEAD, STEP_HEAD].map((w) => head.findIndex((h) => h.toLowerCase() === w.toLowerCase())) as [number, number];
  const out: Placed = { at: [], columns: [...columns], guid, step, ignored: [] };
  // 보기만 하는 클래스 · 층 · 형식의 열. 다른 언어의 화면에서 낸 표면 내보낼 때의 머리글에 그 이름이 있다
  const known = new Set([...Object.values(INFO).flatMap((w) => [w, uiText(w)]), ...base.map(baseHead).flatMap((x) => (x.set === undefined && x.info ? [x.name] : []))]);
  head.forEach((text, k) => {
    out.at.push(null);
    if (!text || k === guid || k === step) return;
    const { name } = readHead(text);
    const i = by.get(name.toLowerCase()) ?? by.get(text.toLowerCase());
    if (i === undefined || used.has(i)) return void (known.has(name) || !filled(k) || out.ignored.push(text));
    used.add(i);
    out.at[k] = i;
  });
  // 쓰는 열만 남긴다: 파일에 속성이 수백 가지여도 표에 있는 것만 묻는다
  const kept = [...used].sort((a, b) => a - b);
  out.at = out.at.map((i) => (i === null ? null : kept.indexOf(i)));
  out.columns = kept.map((i) => out.columns[i]!);
  return out;
}
/** 칸을 넣지 않는 까닭 */
export type Why = 'number' | 'integer' | 'vague' | 'bool' | 'choice' | 'range' | 'excel' | 'error' | 'lock' | 'blank' | 'type' | 'stale' | 'fresh' | 'typed';
export const WHY_WORDS: Readonly<Record<Why, string>> = {
  number: '수가 아님',
  integer: '정수가 아님',
  vague: '쉼표나 마침표가 천 단위인지 소수점인지 알 수 없음',
  bool: 'TRUE나 FALSE가 아님',
  choice: '고를 값에 없음',
  range: '「하한 ~ 상한」이 아님',
  excel: '엑셀이 바꾼 것으로 보임',
  error: '엑셀의 오류 값',
  lock: '고칠 수 없는 칸',
  blank: '빈 칸',
  type: '형을 알 수 없음',
  stale: '내보낸 뒤 파일에서도 바뀐 값',
  fresh: '속성이 없던 요소',
  typed: '형식에서 물려받은 값은 요소에서 지울 수 없음',
};
/** 달라진 칸 하나 */
export interface Edited {
  id: ExpressId;
  /** 표의 줄(1부터) */
  line: number;
  col: number;
  cell: Cell | null;
  before: string;
  after: string;
  /** 넣을 값(열의 단위). 비우면 null. bad가 있으면 읽지 못한 것이다 */
  value: CellChange['value'];
  bad?: Why;
  /** 새로 더하는 열거 속성이 따를 목록(CellColumn.lists의 자리) */
  list?: number;
  /** 골라야 넣는 것: 엑셀이 바꾼 것으로 보임 · 내보낸 뒤 파일에서도 바뀜 */
  doubts?: readonly ('excel' | 'stale')[];
}
/** 넣지 못한 줄 */
export interface BadRow {
  line: number;
  guid: string;
  why: 'gone' | 'twice' | 'same' | 'none';
  /** 그 줄이 말하는 요소들(파일에 있을 때만) */
  ids?: readonly ExpressId[];
}
export const ROW_WORDS: Readonly<Record<BadRow['why'], string>> = { gone: '이 파일에 없는 요소', twice: '같은 요소가 두 번 나온 줄', same: 'GlobalId가 겹쳐 어느 요소인지 알 수 없음', none: 'GlobalId가 없는 줄' };

/** 줄마다의 요소. byGuid는 이 파일의 GlobalId마다의 요소들 */
export function matchRows({ rows, line }: Pick<Sheet, 'rows' | 'line'>, { guid, step }: Pick<Placed, 'guid' | 'step'>, byGuid: ReadonlyMap<string, readonly ExpressId[]>): { found: { id: ExpressId; row: number }[]; bad: BadRow[] } {
  const found: { id: ExpressId; row: number }[] = [];
  const bad: BadRow[] = [];
  const seen = new Map<ExpressId, number>();
  const texts = new Map<ExpressId, string>();
  const repeated = new Set<ExpressId>();
  rows.forEach((r, row) => {
    const key = wordOf(r[guid] ?? null);
    const fail = (why: BadRow['why'], ids?: readonly ExpressId[]): void => void bad.push({ line: line + row, guid: key, why, ...(ids ? { ids } : {}) });
    if (!r.some(Boolean)) return;
    if (!key) return fail('none');
    const all = byGuid.get(key) ?? [];
    const own = Number(wordOf(step < 0 ? null : (r[step] ?? null)).replace(/^#/, ''));
    const id = all.length > 1 ? all.find((x) => x === own) : all[0];
    if (id === undefined) return all.length ? fail('same', all) : fail('gone');
    // 똑같은 줄이 두 번 나온 것은 한 번 나온 것과 같다
    const text = JSON.stringify(r);
    if (seen.has(id)) return texts.get(id) === text ? undefined : (repeated.add(id), fail('twice', [id]));
    seen.set(id, row);
    texts.set(id, text);
    found.push({ id, row });
  });
  // 어느 줄이 맞는지 알 수 없으므로 처음 나온 줄도 넣지 않는다
  for (const id of repeated) bad.push({ line: line + seen.get(id)!, guid: wordOf(rows[seen.get(id)!]![guid]!), why: 'twice' });
  return { found: found.filter((f) => !repeated.has(f.id)), bad: bad.sort((a, b) => a.line - b.line) };
}

/** 표에서 알아듣는 참거짓의 말(화면에 쓰는 글이 아니다) */
const TRUE = /^(?:true|t|1|yes|y|wahr|ja|vrai|verdadero|예|참|はい|真|是)$/;
const FALSE = /^(?:false|f|0|no|n|falsch|nein|faux|falso|아니요|아니오|거짓|いいえ|偽|否|假)$/;
const UNKNOWN = /^(?:unknown|u|unbekannt|알 수 없음|不明|未知)$/;
const near15 = (a: number, b: number): boolean => a === b || Number(a.toPrecision(15)) === Number(b.toPrecision(15));
const PLAIN = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;

/** 수의 글을 읽는 길들: 뜻이 하나면 하나, 천 단위인지 소수점인지 모르면 둘, 수가 아니면 없다 */
export function numbersIn(text: string, unit: string | undefined, comma: boolean): number[] {
  let s = text.normalize('NFKC').replace(/\u2212/g, '-').replace(/\s/g, '');
  const u = unit?.normalize('NFKC').replace(/\s/g, '');
  if (u && s.endsWith(u)) s = s.slice(0, -u.length);
  if (!/^[-+.,\deE]+$/.test(s)) return [];
  const [dots, commas] = [s.split('.').length - 1, s.split(',').length - 1];
  const thousands = (t: string, by: string): boolean => /^[-+]?[1-9]\d{0,2}[.,]/.test(t) && t.split(by).slice(1).every((x) => /^\d{3}(?:\D|$)/.test(x));
  const read = (t: string): number[] => (PLAIN.test(t) && Number.isFinite(Number(t)) ? [Number(t)] : []);
  if (!commas) {
    if (dots > 1) return thousands(s, '.') ? read(s.split('.').join('')) : [];
    // 소수점이 쉼표인 표의 「1.234」는 천 단위일 수도 있다
    return dots && comma && thousands(s, '.') ? [...read(s), ...read(s.replace('.', ''))] : read(s);
  }
  if (!dots) {
    if (commas > 1) return thousands(s, ',') ? read(s.split(',').join('')) : [];
    const small = read(s.replace(',', '.'));
    return thousands(s, ',') && !comma ? [...read(s.replace(',', '')), ...small] : small;
  }
  // 둘 다 있으면 뒤의 것이 소수점이다
  const [group, point] = s.lastIndexOf('.') > s.lastIndexOf(',') ? [',', '.'] : ['.', ','];
  const [whole, ...part] = s.split(point);
  return part.length === 1 && thousands(whole!, group) ? read(`${whole!.split(group).join('')}.${part[0]}`) : [];
}

/** 달의 이름이나 숫자로 된 날짜의 꼴인지 */
const dateLike = (s: string): boolean => /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}/.test(s) || /^\d{1,2}[-/. ]\d{1,2}[-/. ]\d{2,4}\.?$/.test(s) || /^\d{1,2}[-. ]{0,2}\p{L}{3,9}\.?(?:[-. ]{0,2}\d{2,4})?$/u.test(s) || /^\p{L}{3,9}[-. ]{1,2}\d{2,4}$/u.test(s) || /^(?:\d{2,4}년 ?)?\d{1,2}월(?: ?\d{1,2}일)?$/.test(s);
/** 글이던 것을 표 프로그램이 다른 것으로 바꿔 적었는지: 같은 수인데 글이 다름, 짧은 날짜가 날짜가 됨, 긴 번호가 지수가 됨, 수식의 오류 */
export function mangled(was: string, now: string): boolean {
  if (was === now || !was) return false;
  if (PLAIN.test(was) && PLAIN.test(now.replace(',', '.'))) {
    const [a, b] = [Number(was), Number(now.replace(',', '.'))];
    if (a === b || near15(a, b)) return true;
    if (/^\d(?:[.,]\d+)?E[+]?\d+$/i.test(now) && Math.abs(a - b) <= 1e-2 * Math.abs(a)) return true;
  }
  if (dayish(was) && dateLike(now)) {
    // 날짜가 된 것이면 숫자가 그대로 들어 있다. 달을 낱말로 적었으면 하나는 없다
    const nums = (s: string): number[] => (s.match(/\d+/g) ?? []).map(Number);
    const has = nums(now);
    const lost = nums(was).filter((n) => !has.some((x) => x === n || x % 100 === n)).length;
    if (lost <= (/\p{L}{3}/u.test(now) ? 1 : 0)) return true;
  }
  return /^[=+\-@]/.test(was) && /^#/.test(now);
}
const flat = (s: string): string => s.replace(/\r\n?/g, '\n').trim();

/** 엑셀이 CSV에 글로 남기는 오류 값들 */
const ERRORS = /^#(?:NAME\?|VALUE!|REF!|DIV\/0!|N\/A|NUM!|NULL!|SPILL!|CALC!)$/;
type Read = { same: true } | { value: CellChange['value']; text: string; doubt?: 'excel'; list?: number } | { bad: Why };
const SAME: Read = { same: true };
/** 받은 칸 하나를 지금 값과 견준다. 빈 칸은 부르는 쪽이 먼저 가른다 */
export function readCell(c: CellColumn, cell: Cell | null, raw: NonNullable<Raw>, csv?: Sheet['csv']): Read {
  const was = cellOut(c, cell).v;
  const text = flat(String(raw.v));
  const kind = cell?.kind ?? c.kind;
  const old = was === null ? '' : flat(String(was));
  if (c.kind === 'read' || cell?.lock) return text === old || (typeof was === 'number' && numbersIn(text, c.unit, !!csv?.comma).some((n) => near15(n, was))) || mangled(old, text) ? SAME : { bad: 'lock' };
  if (raw.t === 'e' || (csv && ERRORS.test(text) && text !== old)) return { bad: 'error' };
  /** 읽는 길 가운데 지금 값과 같은 것이 있으면 고치지 않은 것이다 */
  const number = (s: string, unit: string | undefined, now: number | null): { v: number } | { same: true } | { bad: Why } => {
    const ways = raw.t === 'n' ? [raw.v] : numbersIn(s, unit, !!csv?.comma);
    if (now !== null && ways.some((n) => near15(n, now))) return { same: true };
    return ways.length === 1 ? { v: ways[0]! } : { bad: ways.length ? 'vague' : 'number' };
  };
  switch (kind) {
    case 'text': {
      // 날짜 속성에 엑셀의 날짜를 넣은 것
      if (raw.t === 'd') {
        const type = cell?.type ?? c.type;
        const iso = type === 'IFCDATETIME' && !text.includes('T') ? `${text}T00:00:00` : type === 'IFCDATE' ? text.slice(0, 10) : text;
        return iso === old ? SAME : { value: iso, text: iso, ...(type !== 'IFCDATE' && type !== 'IFCDATETIME' && mangled(old, iso) ? { doubt: 'excel' as const } : {}) };
      }
      const own = raw.t === 'b' ? (raw.v ? 'TRUE' : 'FALSE') : text;
      if (own === old || (raw.t === 'b' && own === old.toUpperCase())) return SAME;
      return { value: own, text: own, ...(mangled(old, own) ? { doubt: 'excel' as const } : {}) };
    }
    case 'int':
    case 'num': {
      if (raw.t === 'b' || raw.t === 'd') return { bad: 'number' };
      const n = number(text, c.unit, typeof cell?.v === 'number' ? cell.v : null);
      if (!('v' in n)) return n;
      return kind === 'int' && !Number.isSafeInteger(n.v) ? { bad: 'integer' } : { value: n.v, text: String(n.v) };
    }
    case 'bool':
    case 'logic': {
      const w = raw.t === 'b' ? String(raw.v) : text.toLowerCase();
      const v = TRUE.test(w) ? true : FALSE.test(w) ? false : UNKNOWN.test(w) && kind === 'logic' ? 'U' : null;
      if (v === null) return { bad: 'bool' };
      return v === cell?.v ? SAME : { value: v, text: v === 'U' ? 'UNKNOWN' : v ? 'TRUE' : 'FALSE' };
    }
    case 'enum': {
      const words = text.split(';').map((w) => w.trim()).filter(Boolean);
      const pick = (list: CellChoices['of']): (CellChoices['of'][number] | undefined)[] => words.map((w) => list.find((x) => x.label === w) ?? ((all) => (all.length === 1 ? all[0] : undefined))(list.filter((x) => x.label.toLowerCase() === w.toLowerCase())) ?? list.find((x) => typeof x.value === 'number' && PLAIN.test(w) && Number(w) === x.value));
      // 새로 더하는 요소에는 그 값이 든 목록을 고른다
      const at = cell ? (cell.e ?? 0) : (c.lists ?? []).findIndex((l) => pick(l.of).every(Boolean));
      const got = pick(c.lists?.[at]?.of ?? []);
      if (got.some((x) => !x)) return { bad: 'choice' };
      const labels = got.map((x) => x!.label);
      return labels.length === new Set(old.split(JOIN)).size && labels.every((l) => old.split(JOIN).includes(l)) ? SAME : { value: got.map((x) => x!.value), text: labels.join(JOIN), ...(at > 0 ? { list: at } : {}) };
    }
    case 'list':
    case 'nums': {
      const words = text.split(';').map((w) => w.trim()).filter(Boolean);
      const before = old ? old.split(';').map((w) => w.trim()) : [];
      if (kind === 'list') return words.join(JOIN) === before.join(JOIN) ? SAME : { value: words, text: words.join(JOIN), ...(words.length === 1 && before.length === 1 && mangled(before[0]!, words[0]!) ? { doubt: 'excel' as const } : {}) };
      const all = words.map((w, i) => number(w, c.unit, before[i] === undefined || before.length !== words.length ? null : Number(before[i])));
      const bad = all.find((x): x is { bad: Why } => 'bad' in x);
      if (bad) return bad;
      if (all.length === before.length && all.every((x) => 'same' in x)) return SAME;
      const v = all.map((x, i) => ('v' in x ? x.v : Number(before[i])));
      return { value: v, text: v.join(JOIN) };
    }
    case 'range': {
      const parts = text.split(/[~～]/);
      if (parts.length !== 2) return { bad: 'range' };
      const was2 = old ? old.split('~').map((x) => (x.trim() ? Number(x) : null)) : [null, null];
      const all = parts.map((p, i) => (p.trim() ? number(p.trim(), c.unit, was2[i] ?? null) : null));
      const bad = all.find((x): x is { bad: Why } => !!x && 'bad' in x);
      if (bad) return bad;
      const v = all.map((x, i) => (!x ? null : 'v' in x ? x.v : was2[i]!));
      if (v.every((x, i) => x === was2[i])) return SAME;
      if (v.every((x) => x === null) || (v[0] !== null && v[1] !== null && v[0]! > v[1]!)) return { bad: 'range' };
      return { value: v, text: `${v[0] === null ? '' : `${v[0]} `}~${v[1] === null ? '' : ` ${v[1]}`}` };
    }
    default:
      return { bad: 'lock' };
  }
}

/** 두 칸이 같은지(내보낼 때의 값과 견줘 손댔는지). 엑셀이 수로 바꿔 적었으면 손댄 것이다 */
const untouched = (a: Raw, b: Raw): boolean => (!a || !b ? !a && !b : a.t === 'n' && b.t === 'n' ? near15(a.v, b.v) : a.t === b.t ? flat(String(a.v)) === flat(String(b.v)) : false);

export interface Compared {
  edits: Edited[];
  /** 표에서 손대지 않았는데 내보낸 뒤 파일에서 바뀐 칸의 수(파일의 것을 둔다) */
  newer: number;
  /** 견준 칸의 수 */
  seen: number;
}
/** 요소 한 줄을 견준다. base는 내보낼 때의 같은 요소의 줄(열은 표의 차례로 맞춘 것) */
export function compareRow(sheet: Pick<Sheet, 'rows' | 'line' | 'csv'>, place: Placed, { id, row }: { id: ExpressId; row: number }, cells: CellRow['cells'], base: Raw[] | null, out: Compared): void {
  const r = sheet.rows[row]!;
  place.at.forEach((col, k) => {
    if (col === null) return;
    const c = place.columns[col]!;
    const cell = cells[col] ?? null;
    const raw = r[k] ?? null;
    const was = cellOut(c, cell);
    if (was.long) return;
    out.seen++;
    const before = was.v === null ? '' : String(was.v);
    const blank = !raw || (typeof raw.v === 'string' && !raw.v.trim());
    const put = (more: Pick<Edited, 'after' | 'value'> & Partial<Pick<Edited, 'bad' | 'doubts' | 'list'>>): void => void out.edits.push({ id, line: sheet.line + row, col, cell, before, ...more });
    const kept = base ? (base[k] ?? null) : undefined;
    const still = kept !== undefined && untouched(kept, raw);
    // 내보낼 때와 지금의 값이 다르다
    const stale = (): boolean => kept !== undefined && !('same' in (kept ? readCell(c, cell, kept) : before ? { bad: 'lock' as const } : SAME));
    if (blank) {
      if (!before || c.kind === 'read' || cell?.lock) return;
      if (still) return void out.newer++;
      return put({ after: '', value: null, ...(stale() ? { doubts: ['stale'] } : {}) });
    }
    const got = readCell(c, cell, raw, sheet.csv);
    if ('same' in got) return;
    if (still) return void (c.kind === 'read' || out.newer++);
    if ('bad' in got) return put({ after: String(raw.v), value: null, bad: got.bad });
    // 엑셀은 내보낼 때의 글을 바꾼다. 그 사이 파일이 바뀌었으면 지금의 값과 견줘서는 알 수 없다
    const [kind, type] = [cell?.kind ?? c.kind, cell?.type ?? c.type ?? ''];
    const bent = got.doubt === 'excel' || (kept?.t === 's' && (kind === 'text' || kind === 'list') && !/^IFCDATE(?:TIME)?$/.test(type) && mangled(kept.v, got.text));
    const doubts = [...(bent ? ['excel' as const] : []), ...(stale() ? ['stale' as const] : [])];
    put({ after: got.text, value: got.value, ...(got.list ? { list: got.list } : {}), ...(doubts.length ? { doubts } : {}) });
  });
}

/** 창에서 고르는 것 */
export interface Choice {
  /** 빈 칸은 값을 지움 */
  clear: boolean;
  /** 속성이 없던 요소에 새로 더함 */
  fresh: boolean;
  /** 엑셀이 바꾼 것으로 보이는 칸도, 내보낸 뒤 파일에서도 바뀐 칸도 표의 값으로 */
  excel: boolean;
  stale: boolean;
  /** 형식에서 물려받은 값은 형식을 고침 */
  type: boolean;
}
export const isFresh = (e: Pick<Edited, 'cell' | 'value' | 'bad'>): boolean => !e.cell && !e.bad;
/** 고른 것에 따라 이 칸을 넣지 않는 까닭. 넣으면 null */
export function whyNot(e: Edited, c: CellColumn, how: Choice): Why | null {
  if (e.bad) return e.bad;
  if (e.value === null && !how.clear) return 'blank';
  // 의심이 둘이면 둘 다 골라야 넣는다
  const doubt = e.doubts?.find((k) => !how[k]);
  if (doubt) return doubt;
  if (e.value === null) return e.cell?.from && !how.type ? 'typed' : null;
  if (isFresh(e) && 'set' in c.path && !how.fresh) return 'fresh';
  return null;
}
const round = (v: number): number => Number(v.toPrecision(12));
/** 넣기로 한 칸들을 편집 명령의 것으로: 값의 형과 단위를 그 속성의 것으로 바꾸고, 같은 값끼리 모은다. all은 표의 모든 요소의 형식마다의 칸(형식을 고칠 때 — 고치지 않은 줄까지 견준다) */
export function changesOf(edits: readonly Edited[], columns: readonly CellColumn[], how: Choice, inherit?: ReadonlyMap<string, number>): { changes: CellChange[]; ids: ExpressId[]; types: number; others: number } {
  const by = new Map<string, CellChange>();
  const ids = new Set<ExpressId>();
  const put = (e: Edited, id: ExpressId, at: ExpressId, own: boolean): void => {
    const c = columns[e.col]!;
    const { cell } = e;
    const fresh = !cell || (cell.from !== undefined && own);
    const kind = cell?.kind ?? c.kind;
    const k = fresh ? c.base : cell.k;
    const unit = (v: number): number => (k ? round(v * k[0] + k[1]) : v);
    const numeric = kind === 'num' || kind === 'int' || kind === 'nums' || kind === 'range';
    const value = e.value === null || !numeric ? e.value : Array.isArray(e.value) ? e.value.map((v) => (typeof v === 'number' ? unit(v) : v)) : unit(e.value as number);
    const of = kind === 'enum' ? 'enum' : kind === 'list' || kind === 'nums' ? 'list' : kind === 'range' ? 'range' : undefined;
    const type = cell?.type ?? c.type ?? (typeof value === 'number' ? 'IFCREAL' : typeof value === 'boolean' ? 'IFCBOOLEAN' : 'IFCLABEL');
    const ref = fresh && kind === 'enum' ? c.lists?.[cell?.e ?? e.list ?? 0]?.ref : undefined;
    const path = c.path as CellChange['path'];
    const key = JSON.stringify([e.col, value, type, ref ?? 0]);
    let change = by.get(key);
    if (!change) by.set(key, (change = { path, value, ...('set' in path ? { type, ...(of ? { of } : {}), ...(ref ? { ref } : {}) } : {}), ids: [], at: [] }));
    change.ids.push(id);
    change.at.push(at);
    ids.add(e.id);
  };
  let [types, others] = [0, 0];
  const typed = new Map<string, Edited[]>();
  for (const e of edits) {
    if (e.cell?.from && how.type) ((l) => (l ? l.push(e) : typed.set(`${e.col} ${e.cell!.from}`, [e])))(typed.get(`${e.col} ${e.cell.from}`));
    else put(e, e.id, e.cell?.from ? 0 : (e.cell?.at ?? 0), true);
  }
  for (const [key, list] of typed) {
    const { cell } = list[0]!;
    const one = list.every((e) => JSON.stringify(e.value) === JSON.stringify(list[0]!.value));
    // 표에서 그 형식의 줄이 모두 같은 값을 바랄 때만
    if (one && list.length === (inherit?.get(key) ?? list.length)) {
      put(list[0]!, cell!.from!, cell!.at ?? 0, false);
      for (const e of list) ids.add(e.id);
      types++;
      others += Math.max(0, (cell!.n ?? 1) - list.length);
    } else for (const e of list) if (e.value !== null) put(e, e.id, 0, true);
  }
  return { changes: [...by.values()], ids: [...ids], types, others };
}
