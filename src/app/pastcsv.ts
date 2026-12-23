/**
 * 앞 결과로 고른 CSV의 글과 칸(순수, DOM 없음 — 45차부터 clashpast.ts에 있던 것을 49차에 나눴다). 어느 표인지와 줄의 뜻은 clashpast.ts·passpast.ts가 읽는다.
 */
import type { PassTerms, Scope, Terms } from './terms';

/** 읽지 못한 까닭(화면 글)을 든 오류 */
export class PastError extends Error {}

/** 앞 줄의 한쪽 요소 */
export interface PastSide {
  file: string;
  cls: string;
  name: string;
  guid: string;
}

/** 칸 이름을 견주는 꼴: 빈칸과 전각을 가리지 않는다 */
export const plainHead = (s: string): string => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

/** CSV의 줄들. 따옴표 안의 줄바꿈·구분자·겹따옴표를 안다 */
function* lines(text: string, sep: string): Generator<string[]> {
  const n = text.length;
  let row: string[] = [];
  let i = 0;
  while (i < n) {
    let cell = '';
    if (text[i] === '"') {
      i++;
      for (;;) {
        const q = text.indexOf('"', i);
        cell += text.slice(i, q < 0 ? n : q);
        i = q < 0 ? n : q + 1;
        if (text[i] !== '"') break;
        cell += '"';
        i++;
      }
    }
    const from = i;
    while (i < n && text[i] !== sep && text[i] !== '\n' && text[i] !== '\r') i++;
    row.push(cell + text.slice(from, i));
    if (text[i] === sep) {
      i++;
      continue;
    }
    i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
    yield row;
    row = [];
  }
  if (row.length) yield row;
}

/** 파일의 글로 볼 수 있는 것들. 표 프로그램이 그 컴퓨터의 문자 집합으로 다시 저장한 것까지 본다 */
function* texts(bytes: ArrayBuffer): Generator<string> {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (a === 0xff && b === 0xfe) return yield new TextDecoder('utf-16le').decode(bytes);
  if (a === 0xfe && b === 0xff) return yield new TextDecoder('utf-16be').decode(bytes);
  try {
    return yield new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    if (e instanceof PastError) throw e;
  }
  for (const set of ['euc-kr', 'shift_jis', 'gb18030', 'windows-1252']) yield new TextDecoder(set).decode(bytes);
}

export interface Head {
  cells: string[];
  /** 그 아래의 줄들. 빈 줄은 뺀다 */
  body: Generator<string[]>;
}
function* filled(all: Generator<string[]>): Generator<string[]> {
  for (const row of all) if (!row.every((c) => !c.trim())) yield row;
}
/** 칸 이름 줄일 수 있는 줄들. 글의 집합과 구분자(쉼표·쌍반점·탭)를 바꿔 가며, 위에 줄을 더해 저장했어도 찾게 처음 열 줄을 준다 */
export function* heads(bytes: ArrayBuffer): Generator<Head> {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (!bytes.byteLength) throw new PastError('빈 파일이라 견줄 것이 없습니다.');
  if (a === 0x50 && b === 0x4b) throw new PastError('엑셀 파일(.xlsx)은 읽지 못합니다. 엑셀에서 CSV로 저장해 골라 주세요.');
  for (const text of texts(bytes))
    for (const sep of [',', ';', '\t']) {
      const all = lines(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, sep);
      for (let tries = 0; tries < 10; tries++) {
        const head = all.next();
        if (head.done) break;
        yield { cells: head.value, body: filled(all) };
      }
    }
}

/** 칸 이름 줄에서 아는 이름마다 그 자리 */
export function columns(row: readonly string[], known: (head: string) => string | undefined): Map<string, number> {
  const at = new Map<string, number>();
  row.forEach((c, i) => {
    const key = c.length < 64 && known(plainHead(c));
    if (key && !at.has(key)) at.set(key, i);
  });
  return at;
}

/** 수 칸. 소수점을 쉼표로 적는 표 프로그램이 다시 저장한 것도 읽는다 */
export function numberOf(s: string): number | null {
  const t = s.replace(/[\s'’]/g, '');
  const dot = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  const v = t ? Number(dot < 0 ? t : `${t.slice(0, dot).replace(/[.,]/g, '')}.${t.slice(dot + 1)}`) : NaN;
  return Number.isFinite(v) ? v : null;
}
/** 저장할 때 수식이 되지 않게 붙인 '를 뗀 글(csv.ts) */
export const plain = (s: string | undefined): string => (s && /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : (s ?? ''));
/** 같은 글을 줄마다 새로 쥐지 않는다(파일·클래스 이름은 몇 가지뿐이다) */
export function keeper(): (s: string) => string {
  const kept = new Map<string, string>();
  return (s) => kept.get(s) ?? (kept.set(s, s), s);
}

/** 머리 줄에 적은 찾은 조건. 없거나 깨졌으면 null */
export function termsIn(head: readonly string[]): Terms | PassTerms | null {
  const cell = head.find((c) => c.includes('{"opencad-ifc"'));
  if (!cell) return null;
  try {
    const { more, ...t } = JSON.parse(cell.slice(cell.indexOf('{'), cell.lastIndexOf('}') + 1)) as Terms;
    const many = t['opencad-ifc'] === 2;
    const size = (mm: number): boolean => Number.isFinite(mm) && mm > 0;
    const two = (c: unknown): boolean => Array.isArray(c) && c.length === 2 && c.every((x) => typeof x === 'string');
    const scoped =
      Array.isArray(t.files) &&
      t.files.every((f) => typeof f === 'string') &&
      (['across', 'within', 'all'].includes(t.pick as string) || (Array.isArray(t.pick) && t.pick.length === 2 && t.pick.every((k) => typeof t.files[k as number] === 'string'))) &&
      two(t.classes);
    if (!scoped) return null;
    const same: Pick<Scope, 'only' | 'moved'> = { only: typeof t.only === 'string' ? t.only : null, moved: Array.isArray(t.moved) ? t.moved : [] };
    if (['pass', 'ask'].includes(t.find) && t['opencad-ifc'] === 1) return { ...(t as unknown as PassTerms), ...same };
    const good = (t['opencad-ifc'] === 1 || (many && t.find === 'gap' && Array.isArray(more) && more.every((x) => two(x?.classes) && size(x.mm)))) && (t.find === 'overlap' || t.find === 'gap') && size(t.mm);
    return good ? { ...t, ...(many ? { more } : {}), ...same, usual: !!t.usual, unseen: !!t.unseen } : null;
  } catch {
    return null;
  }
}
