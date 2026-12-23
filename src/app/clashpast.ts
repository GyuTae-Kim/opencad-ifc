/**
 * 앞에 저장한 간섭 CSV와 지금 찾은 것을 견준다(순수, DOM 없음 — 45차). 짝은 두 요소의 GlobalId로 맞춰, 파일 이름·겹친 차례·행 번호가 달라져도 알아본다.
 *
 * 찾은 조건은 CSV 머리 줄의 맨 끝 칸 이름에 적는다(그 아래는 빈 칸): 표 위나 아래에 줄을 더하면 엑셀의 거르기·차례 바꾸기가 그 줄까지 자료로 본다.
 * 한쪽에만 있는 짝은 까닭을 가른다. 앞이나 지금 그 조건에서 볼 수 없던 짝을 「새로 생김」이나 「풀림」이라 하면 틀린 말이 되므로 「알 수 없음」에 까닭과 함께 둔다
 */
import type { ExpressId } from '../contracts';
import { fits, picked, type ClashResult, type ClashRow, type FilePick } from './clash';
import { pairKey } from './clashseen';

/** 찾은 조건(CSV에 적는 꼴) */
export interface Terms {
  'opencad-ifc': 1;
  find: 'overlap' | 'gap';
  /** 최소 깊이나 떨어진 거리(mm) */
  mm: number;
  files: string[];
  /** 견준 파일: 두 파일이면 files의 차례 */
  pick: FilePick;
  classes: readonly [string, string];
  /** 저장할 때의 목록: 고른 꼴(없으면 모두), 당연한 짝도 담았는지, 살핀 짝을 뺐는지 */
  only: string | null;
  usual: boolean;
  unseen: boolean;
  /** 파일마다 옮긴 만큼(글 속의 수들) */
  moved: (number[] | null)[];
}

export function termsOf(r: ClashResult, { only, usual, unseen }: Pick<Terms, 'only' | 'usual' | 'unseen'>): Terms {
  const { files: pick } = r.ask;
  const at = (k: number): number => r.files.findIndex((f) => f.k === k);
  return {
    'opencad-ifc': 1,
    find: r.ask.gap ? 'gap' : 'overlap',
    mm: Number(((r.ask.gap ?? r.ask.least) * 1000).toFixed(3)),
    files: r.files.map((f) => f.name),
    pick: typeof pick === 'string' ? pick : [at(pick[0]), at(pick[1])],
    classes: r.ask.classes,
    only,
    usual,
    unseen,
    moved: r.files.map((f) => f.moved?.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? null),
  };
}

function readTerms(cell: string): Terms | null {
  try {
    const t = JSON.parse(cell.slice(cell.indexOf('{'), cell.lastIndexOf('}') + 1)) as Terms;
    const good =
      t['opencad-ifc'] === 1 &&
      (t.find === 'overlap' || t.find === 'gap') &&
      t.mm > 0 &&
      Array.isArray(t.files) &&
      t.files.every((f) => typeof f === 'string') &&
      (['across', 'within', 'all'].includes(t.pick as string) || (Array.isArray(t.pick) && t.pick.length === 2 && t.pick.every((k) => typeof t.files[k as number] === 'string'))) &&
      Array.isArray(t.classes) &&
      t.classes.length === 2 &&
      t.classes.every((c) => typeof c === 'string');
    return good ? { ...t, only: typeof t.only === 'string' ? t.only : null, usual: !!t.usual, unseen: !!t.unseen, moved: Array.isArray(t.moved) ? t.moved : [] } : null;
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
} as const;
export const plainHead = (s: string): string => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const HEAD_KEYS = new Map(
  Object.entries(HEADS).flatMap(([key, list]) => list.flatMap((name): [string, string][] => (['depth', 'gap', 'why'].includes(key) ? [[plainHead(name), key]] : [1, 2].map((i): [string, string] => [plainHead(`${name} ${i}`), `${key}${i}`])))),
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
        const past: Past = { name, near, terms: cell ? readTerms(cell) : null, rows: [] };
        // 같은 글을 줄마다 새로 쥐지 않는다(파일·클래스 이름은 몇 가지뿐이다)
        const kept = new Map<string, string>();
        const keep = (s: string): string => kept.get(s) ?? (kept.set(s, s), s);
        const [size, why] = [at.get(near ? 'gap' : 'depth')!, at.get('why') ?? -1];
        const ends = [1, 2].map((i) => ['file', 'cls', 'name', 'guid'].map((k) => at.get(`${k}${i}`) ?? -1));
        for (const row of all) {
          if (row.every((c) => !c.trim())) continue;
          const side = ([f, c, n, g]: number[]): PastSide => ({ file: keep(plain(row[f!])), cls: keep(plain(row[c!])), name: plain(row[n!]), guid: (row[g!] ?? '').trim() });
          past.rows.push({ mm: numberOf(row[size] ?? ''), why: keep(row[why] ?? ''), sides: [side(ends[0]!), side(ends[1]!)] });
          if (!(past.rows.length & 1023)) yield;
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

/** 알 수 없는 까닭 */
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
] as const;
const [NO_KEY, SIZE_THEN, FILE_THEN, SCOPE_THEN, HIDDEN_THEN, SIZE_NOW, SCOPE_NOW, NO_SHAPE, DEAD] = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export interface Diff {
  past: Past;
  /** 갈래마다의 짝: 지금 줄의 번호이거나, 앞 CSV에만 있는 줄이면 ~번호 */
  groups: Record<Group, number[]>;
  /** 지금 줄 → 맞는 앞 줄(없으면 -1) */
  was: Int32Array;
  /** 앞 줄마다 두 요소의 지금 번호(없으면 -1) */
  ends: Int32Array;
  /** 알 수 없는 까닭(REASONS의 번호) */
  now: Uint8Array;
  then: Uint8Array;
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
 */
export async function* comparePast(r: ClashResult, past: Past, guids: ReadonlyMap<number, string>, twice: ReadonlySet<string>, chip: (x: ClashRow) => string, hid: (x: ClashRow) => boolean): AsyncGenerator<void, Diff> {
  const { terms, rows } = past;
  const d: Diff = { past, groups: { new: [], moved: [], solved: [], lapped: [], removed: [], closed: [], unsure: [], same: [] }, was: new Int32Array(r.count).fill(-1), ends: new Int32Array(rows.length * 2).fill(-1), now: new Uint8Array(r.count), then: new Uint8Array(rows.length), notes: [], apart: false };
  const put = (g: Group, i: number): void => void d.groups[g].push(i);
  const name = (e: number): string => r.files[r.file[e]!]!.name;

  // 1. 열쇠가 같은 줄끼리. 같은 GlobalId가 여러 파일에 있으면(같은 모형의 두 판) 파일 이름까지 같은 줄을 먼저 모두 맞추고, 남은 것끼리 맞춘다
  const by = new Map<string, number[]>();
  for (let j = 0; j < rows.length; j++) {
    const key = pairKey(rows[j]!.sides[0].guid, rows[j]!.sides[1].guid);
    if (key) (by.get(key) ?? by.set(key, []).get(key)!).push(j);
    else d.then[j] = NO_KEY;
    if (!(j & 0xfff)) yield;
  }
  const used = new Uint8Array(rows.length);
  /** 앞 파일 이름 → 그 요소가 있는 지금 파일들 */
  const places = new Map<string, Set<number>>();
  const lies = (file: string, f: number): void => void (places.get(file) ?? places.set(file, new Set()).get(file)!).add(f);
  for (const alike of [true, false])
    for (let i = 0; i < r.count; i++) {
      if (!(i & 0xfff)) yield;
      if (d.was[i]! >= 0) continue;
      const x = r.row(i);
      const key = pairKey(guids.get(x.a), guids.get(x.b));
      const list = key ? by.get(key) : undefined;
      if (!list?.length) {
        if (!key) d.now[i] = NO_KEY;
        continue;
      }
      const turned = (j: number): boolean => rows[j]!.sides[0].guid !== guids.get(x.a);
      const at = alike
        ? list.findIndex((j) => {
            const [p, q] = rows[j]!.sides;
            return turned(j) ? p.file === name(x.b) && q.file === name(x.a) : p.file === name(x.a) && q.file === name(x.b);
          })
        : 0;
      if (at < 0) continue;
      const [j] = list.splice(at, 1) as [number];
      used[j] = 1;
      d.was[i] = j;
      const own = turned(j) ? [x.b, x.a] : [x.a, x.b];
      own.forEach((e, s) => lies(rows[j]!.sides[s]!.file, r.file[e]!));
    }
  for (let i = 0; i < r.count; i++) if (d.was[i]! >= 0) put(Math.abs(Math.abs(r.row(i).depth * 1000) - (rows[d.was[i]!]!.mm ?? 0)) >= MOVED ? 'moved' : 'same', i);

  // 2. 앞 CSV에만 있는 줄: 그 GlobalId가 지금 어느 파일에 있는지 묻는다
  const alone: number[] = [];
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
  for (const j of alone) for (const s of rows[j]!.sides) for (const [f] of found.get(s.guid) ?? []) lies(s.file, f);
  const want = new Set<number>();
  for (const list of found.values()) for (const [f, id] of list) want.add(f * FAR + id);
  const element = new Map<number, number>();
  if (want.size) for (let e = 0; e < r.id.length; e++) if (want.has(r.file[e]! * FAR + r.id[e]!)) element.set(r.file[e]! * FAR + r.id[e]!, e);
  const laps = new Set<number>();
  for (let i = 0; i < r.laps.length; i += 2) laps.add(r.laps[i]! * FAR + r.laps[i + 1]!);
  const lost = new Set(r.failed);
  const all = r.ask.classes.every((c) => !c);
  const limit = (r.ask.gap ?? r.ask.least) * 1000;
  const opened = (file: string): boolean => places.has(file) || r.files.some((f) => f.name === file);
  for (const [k, j] of alone.entries()) {
    if (!(k & 0xfff)) yield;
    const { sides, mm } = rows[j]!;
    const unsure = (why: number): void => {
      d.then[j] = why;
      put('unsure', ~j);
    };
    const spots = sides.map((s) => {
      const list = found.get(s.guid) ?? [];
      return list.find(([f]) => r.files[f]!.name === s.file) ?? list[0];
    });
    spots.forEach((s, i) => (d.ends[j * 2 + i] = s ? (element.get(s[0] * FAR + s[1]) ?? -1) : -1));
    if (d.then[j]) unsure(NO_KEY);
    else if (spots.some((s, i) => !s && opened(sides[i]!.file)) && !dead) put('removed', ~j);
    else if (spots.some((s) => !s)) (dead ? unsure(DEAD) : put('closed', ~j));
    else if (sides.some((s) => twice.has(s.guid))) unsure(NO_KEY);
    else {
      const [p, q] = spots as [[number, number], [number, number]];
      const [a, b] = [d.ends[j * 2]!, d.ends[j * 2 + 1]!];
      if (!picked(r.ask.files, r.files[p[0]]!.k, r.files[q[0]]!.k)) unsure(SCOPE_NOW);
      else if (a < 0 || b < 0) unsure(all ? NO_SHAPE : SCOPE_NOW);
      else if (!((r.side[a]! & 1 && r.side[b]! & 2) || (r.side[a]! & 2 && r.side[b]! & 1))) unsure(SCOPE_NOW);
      else if (lost.has(a) || lost.has(b)) unsure(NO_SHAPE);
      else if (laps.has(a * FAR + b) || laps.has(b * FAR + a)) put('lapped', ~j);
      else if (mm !== null && (r.ask.gap ? mm >= limit : mm < limit)) unsure(SIZE_NOW);
      else put('solved', ~j);
    }
  }

  // 3. 지금만 있는 줄. 당연한 짝은 앞에도 당연한 짝을 담았을 때만 견준다
  const usual = terms ? terms.usual : rows.some((x) => x.why);
  /** 지금 파일 → 앞에 견준 파일의 차례(열지 않았으면 -1) */
  const before = r.files.map((f, i) => (terms ? terms.files.findIndex((n) => n === f.name || places.get(n)?.has(i)) : 0));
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
      const [c0, c1] = terms.classes;
      if (p < 0 || q < 0) d.now[i] = FILE_THEN;
      else if (!picked(terms.pick, p, q) || !((side(x.a, c0) && side(x.b, c1)) || (side(x.a, c1) && side(x.b, c0)))) d.now[i] = SCOPE_THEN;
      else if (x.kind !== 'same' && (terms.find === 'gap' ? mm >= terms.mm : mm < terms.mm)) d.now[i] = SIZE_THEN;
      else if ((terms.only && terms.only !== chip(x)) || (terms.unseen && hid(x))) d.now[i] = HIDDEN_THEN;
    }
    put(d.now[i] ? 'unsure' : 'new', i);
  }

  // 4. 조건이 다르면 무엇을 알 수 없는지
  if (!terms) d.notes.push('찾은 조건이 적히지 않은 CSV입니다. 「새로 생김」에는 앞에서 찾지 않았거나 걸러 둔 짝이 섞였을 수 있습니다.');
  else {
    const mine = termsOf(r, terms);
    const scope = (t: Terms): string => JSON.stringify([typeof t.pick === 'string' ? t.pick : t.pick.map((k) => t.files[k]).sort(), t.classes]);
    const [size, wide] = [terms.mm !== mine.mm, scope(terms) !== scope(mine)];
    d.apart = size || wide;
    if (size) d.notes.push(past.near ? `앞에는 ${terms.mm} mm, 지금은 ${mine.mm} mm보다 가까운 짝을 찾았습니다. 한쪽에서 찾지 않은 거리의 짝은 「알 수 없음」에 둡니다.` : `최소 깊이가 앞에는 ${terms.mm} mm, 지금은 ${mine.mm} mm입니다. 한쪽에서 찾지 않은 깊이의 짝은 「알 수 없음」에 둡니다.`);
    if (wide) d.notes.push('앞과 견준 파일이나 요소가 다릅니다. 한쪽에서 견주지 않은 짝은 「알 수 없음」에 둡니다.');
    if (terms.only || terms.unseen) d.notes.push('앞의 목록을 거른 채 저장한 CSV입니다. 걸러 둔 짝일 수 있는 것은 「알 수 없음」에 둡니다.');
    const pose = (t: Terms, file: string): string => JSON.stringify(t.moved[t.files.indexOf(file)] ?? null);
    if (mine.files.some((f) => terms.files.includes(f) && pose(terms, f) !== pose(mine, f))) d.notes.push('앞과 겹친 파일의 자리가 다릅니다. 새로 생기거나 풀린 짝은 옮긴 탓일 수 있습니다.');
  }
  return d;
}
