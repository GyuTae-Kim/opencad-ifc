/**
 * 앞에 저장한 간섭 CSV와 지금 찾은 것을 견준다(순수, DOM 없음 — 45차). 짝은 두 요소의 GlobalId로 맞춰, 파일 이름·겹친 차례·행 번호가 달라져도 알아본다.
 *
 * 찾은 조건은 CSV 머리 줄의 맨 끝 칸 이름에 적는다(그 아래는 빈 칸): 표 위나 아래에 줄을 더하면 엑셀의 거르기·차례 바꾸기가 그 줄까지 자료로 본다.
 * 한쪽에만 있는 짝은 까닭을 가른다. 앞이나 지금 그 조건에서 볼 수 없던 짝을 「새로 생김」이나 「풀림」이라 하면 틀린 말이 되므로 「알 수 없음」에 까닭과 함께 둔다
 *
 * 견준 결과도 CSV로 저장하고, 그것을 다음에 다시 앞 결과로 고른다(46차 — turnsCsv). 그때 앞에 있던 짝으로 보는 것은 풀림·요소가 지워짐을 뺀 나머지다:
 * 열지 않은 파일·알 수 없음은 풀렸는지 보지 못한 것이라 마지막으로 안 값으로 이어 가고, 이제 겹침은 떨어진 거리 0으로 이어 간다.
 * 풀렸거나 지워졌던 짝이 다시 나오면 「새로 생김」에 두고 그렇다고 적는다
 */
import type { ExpressId } from '../contracts';
import { fits, mmCell, picked, sheetOf, strictest, withTerms, type ClashResult, type ClashRow, type FilePick, type Rule } from './clash';
import { pairKey } from './clashseen';
import { fmtCount } from './format';

/** 찾은 조건(CSV에 적는 꼴) */
export interface Terms {
  /** 2는 거리의 규칙이 여럿인 것(46차) — 1만 아는 앱이 첫 규칙만 보지 않게 */
  'opencad-ifc': 1 | 2;
  find: 'overlap' | 'gap';
  /** 최소 깊이나 떨어진 거리(mm) */
  mm: number;
  files: string[];
  /** 견준 파일: 두 파일이면 files의 차례 */
  pick: FilePick;
  classes: readonly [string, string];
  /** mm·classes와 함께 찾은 다른 거리의 규칙들 */
  more?: { classes: readonly [string, string]; mm: number }[];
  /** 저장할 때의 목록: 고른 꼴(없으면 모두), 당연한 짝도 담았는지, 살핀 짝을 뺐는지 */
  only: string | null;
  usual: boolean;
  unseen: boolean;
  /** 파일마다 옮긴 만큼(글 속의 수들) */
  moved: (number[] | null)[];
}

const mmOf = (m: number): number => Number((m * 1000).toFixed(3));
/** 조건의 거리 규칙들. 거리는 mm로 둔다 */
const lawsOf = (t: Terms): Rule[] => [{ classes: t.classes, gap: t.mm }, ...(t.more ?? []).map(({ classes, mm }) => ({ classes, gap: mm }))];

export function termsOf(r: ClashResult, { only, usual, unseen }: Pick<Terms, 'only' | 'usual' | 'unseen'>): Terms {
  const { files: pick } = r.ask;
  const more = r.rules.slice(1).map(({ classes, gap }) => ({ classes, mm: mmOf(gap) }));
  const at = (k: number): number => r.files.findIndex((f) => f.k === k);
  return {
    'opencad-ifc': more.length ? 2 : 1,
    find: r.ask.gap ? 'gap' : 'overlap',
    mm: mmOf(r.ask.gap ?? r.ask.least),
    files: r.files.map((f) => f.name),
    pick: typeof pick === 'string' ? pick : [at(pick[0]), at(pick[1])],
    classes: r.ask.classes,
    ...(more.length ? { more } : {}),
    only,
    usual,
    unseen,
    moved: r.files.map((f) => f.moved?.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? null),
  };
}

function readTerms(cell: string): Terms | null {
  try {
    const { more, ...t } = JSON.parse(cell.slice(cell.indexOf('{'), cell.lastIndexOf('}') + 1)) as Terms;
    const many = t['opencad-ifc'] === 2;
    const size = (mm: number): boolean => Number.isFinite(mm) && mm > 0;
    const two = (c: unknown): boolean => Array.isArray(c) && c.length === 2 && c.every((x) => typeof x === 'string');
    const good =
      (t['opencad-ifc'] === 1 || (many && t.find === 'gap' && Array.isArray(more) && more.every((x) => two(x?.classes) && size(x.mm)))) &&
      (t.find === 'overlap' || t.find === 'gap') &&
      size(t.mm) &&
      Array.isArray(t.files) &&
      t.files.every((f) => typeof f === 'string') &&
      (['across', 'within', 'all'].includes(t.pick as string) || (Array.isArray(t.pick) && t.pick.length === 2 && t.pick.every((k) => typeof t.files[k as number] === 'string'))) &&
      two(t.classes);
    return good ? { ...t, ...(many ? { more } : {}), only: typeof t.only === 'string' ? t.only : null, usual: !!t.usual, unseen: !!t.unseen, moved: Array.isArray(t.moved) ? t.moved : [] } : null;
  } catch {
    return null;
  }
}

// ───────────────────────── CSV 읽기 ─────────────────────────

export interface PastSide {
  file: string;
  cls: string;
  name: string;
  guid: string;
}
export interface PastRow {
  /** 깊이나 떨어진 거리(mm). 같은 자리의 면처럼 깊이를 적지 않은 줄은 null */
  mm: number | null;
  why: string;
  sides: [PastSide, PastSide];
}
export interface Past {
  name: string;
  /** 떨어진 거리를 적은 CSV */
  near: boolean;
  terms: Terms | null;
  rows: PastRow[];
  /** 견준 결과를 저장한 CSV에서 풀렸거나 요소가 지워진 것으로 적힌 줄의 수와 그 짝들 */
  out: number;
  gone: Set<string>;
  /** 살핀 것으로 적힌 짝 → 살핀 때의 깊이(mm — 떨어진 거리면 -를 붙인 수) */
  seen: Map<string, number>;
}

/** 읽지 못한 까닭(화면 글)을 든 오류 */
export class PastError extends Error {}

/**
 * 다섯 화면 언어의 칸 이름(사전 site/locales의 번역과 같아야 한다 — 시험이 지킨다). 이름을 견줄 때는 빈칸과 전각을 가리지 않는다
 */
export const HEADS = {
  depth: ['깊이 (mm)', 'Depth (mm)', 'Tiefe (mm)', '深さ (mm)', '深度 (mm)'],
  gap: ['떨어진 거리 (mm)', 'Clearance (mm)', 'Abstand (mm)', '離隔距離 (mm)', '间距 (mm)'],
  why: ['당연한 겹침', 'Expected overlap', 'Erwartete Überschneidung', '想定内の重なり', '正常重叠', '당연히 가까움', 'Expected proximity', 'Erwartete Nähe', '想定内の近接', '正常靠近'],
  file: ['파일', 'File', 'Datei', 'ファイル', '文件'],
  cls: ['클래스', 'Class', 'Klasse', 'クラス', '类'],
  name: ['이름', 'Name', '名前', '名称'],
  guid: ['GlobalId'],
  state: ['상태', 'Status', 'ステータス', '状态'],
  was: ['앞의 깊이 (mm)', 'Earlier depth (mm)', 'Frühere Tiefe (mm)', '前の深さ (mm)', '以前的深度 (mm)', '앞의 거리 (mm)', 'Earlier clearance (mm)', 'Früherer Abstand (mm)', '前の離隔距離 (mm)', '以前的间距 (mm)'],
  seen: ['살핀 깊이 (mm)', 'Reviewed at depth (mm)', 'Geprüft bei Tiefe (mm)', '確認時の深さ (mm)', '查看时的深度 (mm)', '살핀 거리 (mm)', 'Reviewed at clearance (mm)', 'Geprüft bei Abstand (mm)', '確認時の離隔距離 (mm)', '查看时的间距 (mm)'],
} as const;
export const plainHead = (s: string): string => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const HEAD_KEYS = new Map(
  Object.entries(HEADS).flatMap(([key, list]) => list.flatMap((name): [string, string][] => (!['file', 'cls', 'name', 'guid'].includes(key) ? [[plainHead(name), key]] : [1, 2].map((i): [string, string] => [plainHead(`${name} ${i}`), `${key}${i}`])))),
);
/** 칸 이름 줄이면 이름마다 그 자리 */
const columns = (row: readonly string[]): Map<string, number> => {
  const at = new Map<string, number>();
  row.forEach((c, i) => {
    const key = c.length < 64 && HEAD_KEYS.get(plainHead(c));
    if (key && !at.has(key)) at.set(key, i);
  });
  return at;
};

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

/** 수 칸. 소수점을 쉼표로 적는 표 프로그램이 다시 저장한 것도 읽는다 */
function numberOf(s: string): number | null {
  const t = s.replace(/[\s'’]/g, '');
  const dot = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  const v = t ? Number(dot < 0 ? t : `${t.slice(0, dot).replace(/[.,]/g, '')}.${t.slice(dot + 1)}`) : NaN;
  return Number.isFinite(v) ? v : null;
}
/** 저장할 때 수식이 되지 않게 붙인 '를 뗀 글(csv.ts) */
const plain = (s: string | undefined): string => (s && /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : (s ?? ''));

/** 저장한 CSV를 읽는다. 칸의 차례와 구분자(쉼표·쌍반점·탭)를 가리지 않는다. 읽지 못하면 PastError */
export function* readPast(name: string, bytes: ArrayBuffer): Generator<void, Past> {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (!bytes.byteLength) throw new PastError('빈 파일이라 견줄 것이 없습니다.');
  if (a === 0x50 && b === 0x4b) throw new PastError('엑셀 파일(.xlsx)은 읽지 못합니다. 엑셀에서 CSV로 저장해 골라 주세요.');
  let paired = false;
  for (const text of texts(bytes))
    for (const sep of [',', ';', '\t']) {
      const all = lines(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, sep);
      // 위에 줄을 더해 저장했어도 칸 이름 줄을 찾는다
      for (let tries = 0; tries < 10; tries++) {
        const head = all.next();
        if (head.done) break;
        const at = columns(head.value);
        if (!at.has('guid1') || !at.has('guid2')) continue;
        paired = true;
        const near = at.has('gap');
        if (!near && !at.has('depth')) break;
        yield;
        const cell = head.value.find((c) => c.includes('{"opencad-ifc"'));
        const past: Past = { name, near, terms: cell ? readTerms(cell) : null, rows: [], out: 0, gone: new Set(), seen: new Map() };
        // 같은 글을 줄마다 새로 쥐지 않는다(파일·클래스 이름은 몇 가지뿐이다)
        const kept = new Map<string, string>();
        const keep = (s: string): string => kept.get(s) ?? (kept.set(s, s), s);
        const [size, why, turn, was, seen] = [near ? 'gap' : 'depth', 'why', 'state', 'was', 'seen'].map((k) => at.get(k) ?? -1) as [number, number, number, number, number];
        const ends = [1, 2].map((i) => ['file', 'cls', 'name', 'guid'].map((k) => at.get(`${k}${i}`) ?? -1));
        let count = 0;
        for (const row of all) {
          if (row.every((c) => !c.trim())) continue;
          const side = ([f, c, n, g]: number[]): PastSide => ({ file: keep(plain(row[f!])), cls: keep(plain(row[c!])), name: plain(row[n!]), guid: (row[g!] ?? '').trim() });
          if (!(++count & 1023)) yield;
          const sides: PastRow['sides'] = [side(ends[0]!), side(ends[1]!)];
          const key = pairKey(sides[0].guid, sides[1].guid);
          const mark = numberOf(row[seen] ?? '');
          if (key && mark !== null) past.seen.set(key, near ? -Math.abs(mark) : Math.abs(mark));
          const g = STATE_KEYS.get(plainHead(row[turn] ?? ''));
          if (g === 'solved' || g === 'removed') {
            past.out++;
            if (key) past.gone.add(key);
            continue;
          }
          // 지금 있는 짝은 그때의 값, 그때 보지 못한 짝은 마지막으로 안 값
          const last = g === 'new' || g === 'moved' || g === 'same' ? null : numberOf(row[was] ?? '');
          past.rows.push({ mm: g === 'lapped' ? 0 : (numberOf(row[size] ?? '') ?? last), why: keep(row[why] ?? ''), sides });
        }
        if (past.terms && past.terms.find !== (near ? 'gap' : 'overlap')) past.terms = null;
        return past;
      }
    }
  throw new PastError(paired ? '「깊이 (mm)」나 「떨어진 거리 (mm)」 칸을 찾지 못해 견줄 수 없습니다.' : '간섭 탭에서 저장한 CSV가 아닙니다. 「GlobalId 1」과 「GlobalId 2」 칸을 찾지 못했습니다.');
}

// ───────────────────────── 견주기 ─────────────────────────

/** 새로 생김 · 깊이(거리)가 달라짐 · 풀림 · 이제 겹침(떨어진 거리에서만) · 요소가 지워짐 · 열지 않은 파일 · 알 수 없음 · 그대로 */
export const GROUPS = ['new', 'moved', 'solved', 'lapped', 'removed', 'closed', 'unsure', 'same'] as const;
export type Group = (typeof GROUPS)[number];
/** 갈래마다 CSV의 「상태」 칸에 적는 글: 한국어와 네 언어(HEADS처럼 사전과 같아야 한다) */
export const STATES: Record<Group, readonly string[]> = {
  new: ['새로 생김', 'New', 'Neu', '新規', '新增'],
  moved: ['달라짐', 'Changed', 'Geändert', '変化あり', '有变化'],
  solved: ['풀림', 'Resolved', 'Behoben', '解消', '已解决'],
  lapped: ['이제 겹침', 'Now overlapping', 'Jetzt überschneidend', '新たに重なった', '现已重叠'],
  removed: ['요소가 지워짐', 'Element deleted', 'Element gelöscht', '要素が削除された', '构件已删除'],
  closed: ['열지 않은 파일', 'File not open', 'Datei nicht geöffnet', '開いていないファイル', '文件未打开'],
  unsure: ['알 수 없음', 'Unknown', 'Unbekannt', '不明', '未知'],
  same: ['그대로', 'Unchanged', 'Unverändert', '変更なし', '未更改'],
};
const STATE_KEYS = new Map(GROUPS.flatMap((g) => STATES[g].map((name): [string, Group] => [plainHead(name), g])));

/** 알 수 없는 까닭과, 새로 생긴 짝에 적을 것(AGAIN) */
export const REASONS = [
  '',
  '두 요소를 가릴 GlobalId가 없거나 겹칩니다.',
  '앞에는 이만한 짝을 찾지 않는 값으로 찾았습니다.',
  '앞에는 열지 않은 파일의 요소입니다.',
  '앞에는 이 파일이나 요소를 견주지 않았습니다.',
  '앞의 목록에서 걸러 두고 저장한 짝일 수 있습니다.',
  '지금은 이만한 짝을 찾지 않는 값으로 찾았습니다.',
  '지금은 이 파일이나 요소를 견주지 않았습니다.',
  '지금 파일에서 형상을 만들지 못했거나 재지 못한 요소입니다.',
  '해석 기능이 멈춘 파일이 있어 요소가 있는지 알 수 없습니다.',
  '앞 CSV에 풀렸거나 요소가 지워진 것으로 적힌 짝입니다.',
] as const;
const [NO_KEY, SIZE_THEN, FILE_THEN, SCOPE_THEN, HIDDEN_THEN, SIZE_NOW, SCOPE_NOW, NO_SHAPE, DEAD, AGAIN] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export interface Diff {
  past: Past;
  /** 갈래마다의 짝: 지금 줄의 번호이거나, 앞 CSV에만 있는 줄이면 ~번호 */
  groups: Record<Group, number[]>;
  /** 지금 줄 → 맞는 앞 줄(없으면 -1) */
  was: Int32Array;
  /** 앞 줄마다 두 요소의 지금 번호(없으면 -1) */
  ends: Int32Array;
  /** 앞 CSV에만 있는 줄마다 두 요소가 지금 있는 파일의 차례(없으면 -1) */
  at: Int32Array;
  /** 알 수 없는 까닭(REASONS의 번호) */
  now: Uint8Array;
  then: Uint8Array;
  /** 당연한 짝도 견줬는지 */
  usual: boolean;
  /** 조건이 달라 알릴 것 */
  notes: string[];
  /** 앞 조건이 지금과 다르다(그 조건으로 다시 찾을 수 있다) */
  apart: boolean;
}

/** 깊이나 거리가 이만큼(mm) 달라져야 달라진 것으로 본다: 다시 내보내며 좌표를 mm로 반올림한 차이 */
const MOVED = 1;
const FAR = 2 ** 32;

/**
 * 견준다(조금씩 — inTurns가 돌린다). guids는 결과에 든 요소의 GlobalId(한 파일에서 겹친 것은 빈 글)이고 twice는 그 겹친 것들, chip은 짝의 꼴, hid는 그 짝을 지금 살핀 것으로 감출지
 *
 * 같은 GlobalId가 여러 파일에 있을 수 있다(같은 모형의 두 판을 함께 겹친 것 — 46차에 고침). 그래서 파일도 짝을 맞춘다:
 *  이름이 같으면 같은 파일이고, 이름이 바뀐 것은 상대 쪽에 그 이름이 없는 것끼리만이다. 옛 판만 열었을 때 새 판의 짝을 「풀림」이라 하지 않는다.
 *  이름이 바뀐 것이 여럿이면 값까지 같은 짝이 많은 것부터 맞추고, 한 모형의 두 판(같은 GlobalId를 함께 지닌 파일)이 한 파일로 몰리지 않게 한다. 두 판이 아니면 몰릴 수 있다(파일을 합친 것).
 *  꼭 맞는 줄을 모두 먼저 맞추고(파일 이름이 많이 같은 것, 그 안에서 값이 같은 것부터) 나머지를 맞춘다. 앞 줄이 뒤 줄의 짝을 가져가지 않는다
 */
export async function* comparePast(r: ClashResult, past: Past, guids: ReadonlyMap<number, string>, twice: ReadonlySet<string>, chip: (x: ClashRow) => string, hid: (x: ClashRow) => boolean): AsyncGenerator<void, Diff> {
  const { terms, rows } = past;
  const usual = terms ? terms.usual : rows.some((x) => x.why);
  const d: Diff = { past, groups: { new: [], moved: [], solved: [], lapped: [], removed: [], closed: [], unsure: [], same: [] }, was: new Int32Array(r.count).fill(-1), ends: new Int32Array(rows.length * 2).fill(-1), at: new Int32Array(rows.length * 2).fill(-1), now: new Uint8Array(r.count), then: new Uint8Array(rows.length), usual, notes: [], apart: false };
  const put = (g: Group, i: number): void => void d.groups[g].push(i);
  const name = (e: number): string => r.files[r.file[e]!]!.name;

  // 1. 파일: 두 쪽의 이름과, 같은 GlobalId를 함께 지닌 파일들(같은 모형의 두 판 — 한 뿌리로 묶는다)
  const [nowNames, pastNames] = [new Set(r.files.map((f) => f.name)), new Set(terms?.files)];
  const up = new Map<string, string>();
  const root = (f: string): string => {
    while (up.has(f)) f = up.get(f)!;
    return f;
  };
  const join = (f: string, f2: string): void => {
    const [p, q] = [root(f), root(f2)];
    if (p !== q) up.set(q, p);
  };
  const kin = (first: Map<string, string>, guid: string, file: string): void => {
    const other = guid ? first.get(guid) : file;
    if (other === undefined) first.set(guid, file);
    else join(other, file);
  };
  /** 이름이 바뀐 것으로 본 앞 파일 → 지금 파일들. 정하기 전(null)에는 상대 쪽에 그 이름이 없는 것끼리 모두 */
  let renamed: Map<string, Set<string>> | null = null;
  /** 앞 파일과 지금 파일: 2 같은 이름 · 1 이름이 바뀐 것 · 0 다른 파일 */
  const alike = (file: string, now: string): 0 | 1 | 2 => (file === now ? 2 : (renamed ? renamed.get(file)?.has(now) : !nowNames.has(file) && !pastNames.has(now)) ? 1 : 0);

  // 2. 열쇠가 같은 줄끼리
  const by = new Map<string, number[]>();
  const holders = [new Map<string, string>(), new Map<string, string>()] as const;
  for (let j = 0; j < rows.length; j++) {
    const { sides } = rows[j]!;
    const key = pairKey(sides[0].guid, sides[1].guid);
    if (key) (by.get(key) ?? by.set(key, []).get(key)!).push(j);
    else d.then[j] = NO_KEY;
    for (const s of sides) {
      pastNames.add(s.file);
      kin(holders[0], s.guid, s.file);
    }
    if (!(j & 0xfff)) yield;
  }
  for (const [e, guid] of guids) kin(holders[1], guid, name(e));
  /** 파일까지 같은 짝이 앞에 두 번 적힌 줄(그때 한 파일의 두 요소가 GlobalId를 함께 썼다): 남으면 어느 것이 남았는지 모른다 */
  const vague = new Set<number>();
  for (const list of by.values()) {
    if (list.length < 2) continue;
    const seen = new Map<string, number>();
    for (const j of list) {
      const files = JSON.stringify(rows[j]!.sides.map((s) => s.file));
      const other = seen.get(files);
      if (other === undefined) seen.set(files, j);
      else vague.add(other).add(j);
    }
  }
  const used = new Uint8Array(rows.length);
  /** 이름이 바뀐 앞 파일 → 그 요소가 있는 지금 파일들 */
  const places = new Map<string, Set<number>>();
  const lies = (file: string, f: number): void => void (places.get(file) ?? places.set(file, new Set()).get(file)!).add(f);
  type Ends = readonly [number, number];
  /** 앞 줄의 두 쪽에 드는 지금 요소. 두 요소의 GlobalId가 같으면(두 판의 같은 요소가 부딪혔다) 파일로 가린다 */
  const endsOf = (x: ClashRow, j: number): Ends => {
    const [p, q] = rows[j]!.sides;
    const [straight, turned]: [Ends, Ends] = [[x.a, x.b], [x.b, x.a]];
    if (p.guid !== q.guid) return p.guid === guids.get(x.a) ? straight : turned;
    const sum = ([a, b]: Ends): number => alike(p.file, name(a)) + alike(q.file, name(b));
    return sum(turned) > sum(straight) ? turned : straight;
  };
  const apart = (x: ClashRow, j: number): number => Math.abs(Math.abs(x.depth * 1000) - (rows[j]!.mm ?? 0));
  const keyOf = (x: ClashRow): string | null => pairKey(guids.get(x.a), guids.get(x.b));
  /** 아직 맞추지 못한 지금 줄 가운데 열쇠가 같은 앞 줄이 있는 것 */
  let open: number[] = [];
  for (let i = 0; i < r.count; i++) {
    if (!(i & 0xfff)) yield;
    const key = keyOf(r.row(i));
    if (!key) d.now[i] = NO_KEY;
    else if (by.has(key)) open.push(i);
  }
  // 이름이 바뀐 파일을 정한다
  const [left, came] = [[...pastNames].filter((f) => !nowNames.has(f)), [...nowNames].filter((f) => !pastNames.has(f))];
  const next = new Map<string, Set<string>>();
  if (left.length && came.length) {
    /** 앞 파일 → 지금 파일 → 열쇠가 같은 짝 가운데 값까지 같은 것과 모두의 수 */
    const votes = new Map(left.map((p) => [p, new Map(came.map((n) => [n, [0, 0] as [number, number]]))]));
    for (const [n, i] of open.entries()) {
      if (!(n & 0xfff)) yield;
      const x = r.row(i);
      for (const j of by.get(keyOf(x)!)!)
        endsOf(x, j).forEach((e, s) => {
          const vote = votes.get(rows[j]!.sides[s]!.file)?.get(name(e));
          if (!vote) return;
          vote[1]++;
          if (apart(x, j) < MOVED) vote[0]++;
        });
    }
    const order = new Map(terms?.files.map((f, k) => [f, k]));
    const all = left.flatMap((p) => came.map((n) => ({ p, n, vote: votes.get(p)!.get(n)! })));
    all.sort((x, y) => y.vote[0] - x.vote[0] || y.vote[1] - x.vote[1] || (order.get(y.p) ?? -1) - (order.get(x.p) ?? -1));
    const taken = new Set<string>();
    const picks: typeof all = [];
    for (const x of all) {
      const [mine, yours] = [JSON.stringify([0, root(x.p), x.n]), JSON.stringify([1, x.p, root(x.n)])];
      if (taken.has(mine) || taken.has(yours)) continue;
      taken.add(mine).add(yours);
      picks.push(x);
    }
    for (const { p, n } of picks) {
      (next.get(p) ?? next.set(p, new Set()).get(p)!).add(n);
      join(p, n);
    }
  }
  renamed = next;
  function* match(good: (x: ClashRow, j: number, ends: Ends) => boolean): Generator<void> {
    const rest: number[] = [];
    for (const [n, i] of open.entries()) {
      if (!(n & 0xfff)) yield;
      const x = r.row(i);
      const list = by.get(keyOf(x)!)!;
      const at = list.findIndex((j) => good(x, j, endsOf(x, j)));
      if (at < 0) {
        if (list.length) rest.push(i);
        continue;
      }
      const [j] = list.splice(at, 1) as [number];
      used[j] = 1;
      d.was[i] = j;
      endsOf(x, j).forEach((e, s) => lies(rows[j]!.sides[s]!.file, r.file[e]!));
    }
    open = rest;
  }
  for (const names of [4, 3, 2])
    for (const equal of [true, false])
      yield* match((x, j, ends) => {
        const [p, q] = rows[j]!.sides.map((s, i) => alike(s.file, name(ends[i]!))) as [number, number];
        return !!p && !!q && p + q === names && (!equal || apart(x, j) < MOVED);
      });

  // 3. 앞 CSV에만 있는 줄: 그 GlobalId가 지금 어느 파일에 있는지 묻는다
  let alone: number[] = [];
  for (let j = 0; j < rows.length; j++) if (!used[j]) alone.push(j);
  const ask = [...new Set(alone.flatMap((j) => rows[j]!.sides.map((s) => s.guid)))].filter(Boolean);
  const found = new Map<string, [file: number, id: ExpressId][]>();
  let dead = false;
  for (const [f, { client }] of r.files.entries()) {
    if (!ask.length) break;
    const ids = await client.byGuid(ask).catch(() => null);
    if (!ids) dead = true;
    ids?.forEach((id, i) => id && (found.get(ask[i]!) ?? found.set(ask[i]!, []).get(ask[i]!)!).push([f, id]));
    yield;
  }
  /** 앞의 요소가 지금 있는 곳: 그 파일, 이름이 바뀐 파일, 두 판이 아닌 다른 파일로 옮겨 간 것의 차례. 그 파일을 열지 않았으면 파일을 합친 것이 드러났을 때만 다른 파일에서 찾는다 */
  const spot = (s: PastSide, joined = nowNames.has(s.file) || places.has(s.file)): [number, number] | undefined => {
    const list = found.get(s.guid) ?? [];
    const at = (fits: (f: string) => boolean): [number, number] | undefined => list.find(([f]) => fits(r.files[f]!.name));
    return at((f) => alike(s.file, f) === 2) ?? at((f) => alike(s.file, f) === 1) ?? (joined ? at((f) => root(f) !== root(s.file)) : undefined);
  };
  // 다른 파일로 옮겨 간(파일을 합친) 요소의 짝. 제 파일에 그대로 있으면 다른 판의 요소다
  if (!dead)
    for (const equal of [true, false])
      yield* match((x, j, ends) => (!equal || apart(x, j) < MOVED) && ends.every((e, i) => alike(rows[j]!.sides[i]!.file, name(e)) || spot(rows[j]!.sides[i]!, true)?.[0] === r.file[e]));
  for (let i = 0; i < r.count; i++) if (d.was[i]! >= 0) put(apart(r.row(i), d.was[i]!) >= MOVED ? 'moved' : 'same', i);
  alone = alone.filter((j) => !used[j]);
  for (const j of alone)
    for (const s of rows[j]!.sides) {
      const at = spot(s);
      if (at) lies(s.file, at[0]);
    }
  const want = new Set<number>();
  for (const list of found.values()) for (const [f, id] of list) want.add(f * FAR + id);
  const element = new Map<number, number>();
  if (want.size) for (let e = 0; e < r.id.length; e++) if (want.has(r.file[e]! * FAR + r.id[e]!)) element.set(r.file[e]! * FAR + r.id[e]!, e);
  const laps = new Set<number>();
  for (let i = 0; i < r.laps.length; i += 2) laps.add(r.laps[i]! * FAR + r.laps[i + 1]!);
  const lost = new Set(r.failed);
  const all = r.rules.some((x) => x.classes.every((c) => !c));
  const opened = (file: string): boolean => places.has(file) || nowNames.has(file);
  for (const [k, j] of alone.entries()) {
    if (!(k & 0xfff)) yield;
    const { sides, mm } = rows[j]!;
    const unsure = (why: number): void => {
      d.then[j] = why;
      put('unsure', ~j);
    };
    const spots = sides.map((s) => spot(s));
    spots.forEach((s, i) => {
      if (!s) return;
      d.ends[j * 2 + i] = element.get(s[0] * FAR + s[1]) ?? -1;
      d.at[j * 2 + i] = s[0];
    });
    if (d.then[j]) unsure(NO_KEY);
    else if (spots.some((s, i) => !s && opened(sides[i]!.file)) && !dead) put('removed', ~j);
    else if (spots.some((s) => !s)) (dead ? unsure(DEAD) : put('closed', ~j));
    else if (vague.has(j) || sides.some((s) => twice.has(s.guid))) unsure(NO_KEY);
    else {
      const [p, q] = spots as [[number, number], [number, number]];
      const [a, b] = [d.ends[j * 2]!, d.ends[j * 2 + 1]!];
      const rule = a < 0 || b < 0 ? -1 : r.rule(a, b);
      if (!picked(r.ask.files, r.files[p[0]]!.k, r.files[q[0]]!.k)) unsure(SCOPE_NOW);
      else if (a < 0 || b < 0) unsure(all ? NO_SHAPE : SCOPE_NOW);
      else if (rule < 0) unsure(SCOPE_NOW);
      else if (lost.has(a) || lost.has(b)) unsure(NO_SHAPE);
      else if (laps.has(a * FAR + b) || laps.has(b * FAR + a)) put('lapped', ~j);
      else if (mm !== null && (r.ask.gap ? mm >= mmOf(r.rules[rule]!.gap) : mm < mmOf(r.ask.least))) unsure(SIZE_NOW);
      else put('solved', ~j);
    }
  }

  // 4. 지금만 있는 줄. 당연한 짝은 앞에도 당연한 짝을 담았을 때만 견준다
  /** 지금 파일 → 앞에 견준 파일의 차례(열지 않았으면 -1). 이름이 같은 것부터 하나씩, 이름이 바뀐 것은 남은 것에서 */
  const kept = new Set<number>();
  const before = r.files.map((f) => {
    const at = terms ? terms.files.findIndex((n, k) => n === f.name && !kept.has(k)) : 0;
    kept.add(at);
    return at;
  });
  if (terms) before.forEach((at, i) => at < 0 && (before[i] = terms.files.findIndex((n, k) => !kept.has(k) && places.get(n)?.has(i))));
  const laws = terms ? lawsOf(terms) : [];
  for (let i = 0; i < r.count; i++) {
    if (!(i & 0xfff)) yield;
    if (d.was[i]! >= 0) continue;
    const x = r.row(i);
    if (x.why && !usual) continue;
    if (!d.now[i] && terms) {
      const [p, q] = [before[r.file[x.a]!]!, before[r.file[x.b]!]!];
      const mm = Math.abs(x.depth * 1000);
      const side = (e: number, c: string): boolean => {
        const node = r.files[r.file[e]!]!.tree;
        const at = node.nodeOf(r.id[e]!);
        return fits(c, r.kind[e]!, at < 0 ? '' : node.className(at));
      };
      const law = strictest(laws, ({ classes: [c0, c1] }) => (side(x.a, c0) && side(x.b, c1)) || (side(x.a, c1) && side(x.b, c0)));
      if (p < 0 || q < 0) d.now[i] = FILE_THEN;
      else if (!picked(terms.pick, p, q) || law < 0) d.now[i] = SCOPE_THEN;
      else if (x.kind !== 'same' && (terms.find === 'gap' ? mm >= laws[law]!.gap : mm < terms.mm)) d.now[i] = SIZE_THEN;
      else if ((terms.only && terms.only !== chip(x)) || (terms.unseen && hid(x))) d.now[i] = HIDDEN_THEN;
    }
    const fresh = !d.now[i];
    if (fresh && past.gone.has(keyOf(x)!)) d.now[i] = AGAIN;
    put(fresh ? 'new' : 'unsure', i);
  }

  // 5. 조건이 다르면 무엇을 알 수 없는지
  if (past.out) d.notes.push(`앞 CSV에 풀렸거나 요소가 지워진 것으로 적힌 짝 ${fmtCount(past.out)}개는 앞에 있던 짝으로 보지 않습니다.`);
  if (!terms) d.notes.push('찾은 조건이 적히지 않은 CSV입니다. 「새로 생김」에는 앞에서 찾지 않았거나 걸러 둔 짝이 섞였을 수 있습니다.');
  else {
    const mine = termsOf(r, terms);
    const two = (c: readonly string[]): string[] => [...c].sort();
    const scope = (t: Terms, classes: boolean): string => JSON.stringify([typeof t.pick === 'string' ? t.pick : t.pick.map((k) => t.files[k]).sort(), classes && two(t.classes)]);
    const laid = (t: Terms): string => JSON.stringify(lawsOf(t).map((x) => JSON.stringify([x.gap, two(x.classes)])).sort());
    // 규칙이 여럿이면 거리와 요소를 함께 견준다
    const many = !!(terms.more ?? mine.more);
    const [size, wide, ruled] = [!many && terms.mm !== mine.mm, scope(terms, !many) !== scope(mine, !many), many && laid(terms) !== laid(mine)];
    d.apart = size || wide || ruled;
    if (size) d.notes.push(past.near ? `앞에는 ${terms.mm} mm, 지금은 ${mine.mm} mm보다 가까운 짝을 찾았습니다. 한쪽에서 찾지 않은 거리의 짝은 「알 수 없음」에 둡니다.` : `최소 깊이가 앞에는 ${terms.mm} mm, 지금은 ${mine.mm} mm입니다. 한쪽에서 찾지 않은 깊이의 짝은 「알 수 없음」에 둡니다.`);
    if (ruled) d.notes.push('앞과 찾은 거리의 규칙이 다릅니다. 한쪽에서 찾지 않은 짝은 「알 수 없음」에 둡니다.');
    if (wide) d.notes.push('앞과 견준 파일이나 요소가 다릅니다. 한쪽에서 견주지 않은 짝은 「알 수 없음」에 둡니다.');
    if (terms.only || terms.unseen) d.notes.push('앞의 목록을 거른 채 저장한 CSV입니다. 걸러 둔 짝일 수 있는 것은 「알 수 없음」에 둡니다.');
    const pose = (t: Terms, file: string): string => JSON.stringify(t.moved[t.files.indexOf(file)] ?? null);
    if (mine.files.some((f) => terms.files.includes(f) && pose(terms, f) !== pose(mine, f))) d.notes.push('앞과 겹친 파일의 자리가 다릅니다. 새로 생기거나 풀린 짝은 옮긴 탓일 수 있습니다.');
  }
  return d;
}

/**
 * 견준 결과의 CSV(46차): 갈래의 차례로 모든 짝을 적는다. 칸 이름이 저장하는 CSV와 같은 것은 그대로이고 앞에 상태, 값 뒤에 앞의 값과 까닭을 더한다.
 * 지금 없는 짝은 지금의 값·꼴·자리를 비운다. 그 요소가 있는 파일의 이름이 바뀌었으면 지금 이름으로 적는다(다음에 옛 이름과 새 이름을 두 판으로 보지 않게). seen은 살핀 때의 값을 짝 열쇠로 찾는 일
 */
export async function turnsCsv(d: Diff, r: ClashResult, shift: readonly number[], text: (ko: string) => string, seen: { at(key: string | null): number | undefined; keyOf(x: ClashRow): string | null }): Promise<string> {
  const { rows, near } = d.past;
  const all = GROUPS.flatMap((g) => d.groups[g].map((i) => ({ g, i })));
  const { head, cells } = await sheetOf(r, all.flatMap(({ i }) => (i < 0 ? [] : [r.row(i)])), shift, text, (x) => seen.at(seen.keyOf(x)));
  const gone = (j: number): (string | number)[] => {
    const { why, sides } = rows[j]!;
    const own = ['', '', why, ...sides.flatMap((s, i) => [r.files[d.at[j * 2 + i]!]?.name ?? s.file, s.cls, s.name, s.guid])];
    return [...own, ...Array<string>(head.length - own.length - 1).fill(''), mmCell(seen.at(pairKey(sides[0].guid, sides[1].guid)))];
  };
  const table = all.map(({ g, i }) => {
    const j = i < 0 ? ~i : d.was[i]!;
    const [size, ...rest] = i < 0 ? gone(j) : cells(r.row(i));
    return [text(STATES[g][0]!), size!, (j < 0 ? null : rows[j]!.mm) ?? '', text(REASONS[i < 0 ? d.then[j]! : d.now[i]!]!), ...rest];
  });
  const [size, ...rest] = head;
  return withTerms([text(HEADS.state[0]), size!, text(near ? '앞의 거리 (mm)' : '앞의 깊이 (mm)'), text('까닭'), ...rest], table, text, termsOf(r, { only: null, usual: d.usual, unseen: false }));
}
