/**
 * 앞에 저장한 간섭 CSV와 지금 찾은 것을 견준다(순수, DOM 없음 — 45차). 짝은 두 요소의 GlobalId로 맞춰, 파일 이름·겹친 차례·행 번호가 달라져도 알아본다.
 * 49차에 셋을 나눴다: CSV의 글과 칸은 pastcsv.ts, 찾은 조건은 terms.ts, 줄의 짝을 맞추는 셈은 pastpair.ts(관통 자리 passpast.ts와 함께 쓴다). 견줄 CSV를 골랐을 때 받는다(pasts.ts)
 *
 * 찾은 조건은 CSV 머리 줄의 맨 끝 칸 이름에 적는다(그 아래는 빈 칸): 표 위나 아래에 줄을 더하면 엑셀의 거르기·차례 바꾸기가 그 줄까지 자료로 본다.
 * 한쪽에만 있는 짝은 까닭을 가른다. 앞이나 지금 그 조건에서 볼 수 없던 짝을 「새로 생김」이나 「풀림」이라 하면 틀린 말이 되므로 「알 수 없음」에 까닭과 함께 둔다
 *
 * 견준 결과도 CSV로 저장하고, 그것을 다음에 다시 앞 결과로 고른다(46차 — turnsCsv). 그때 앞에 있던 짝으로 보는 것은 풀림·요소가 지워짐을 뺀 나머지다:
 * 열지 않은 파일·알 수 없음은 풀렸는지 보지 못한 것이라 마지막으로 안 값으로 이어 가고, 이제 겹침은 떨어진 거리 0으로 이어 간다.
 * 풀렸거나 지워졌던 짝이 다시 나오면 「새로 생김」에 두고 그렇다고 적는다
 *
 * 51차까지의 앱은 속 빈 설비의 깊이를 살의 두께로 적기도 했다(52차). 그 CSV의 값은 지금 짝을 그때의 셈으로 잰 것(clash.ts raw)과 견줘, 셈이 바뀐 것을 「달라짐」이라 하지 않는다.
 * 최소 깊이가 달랐거나 적히지 않아 그때의 셈을 알 수 없으면, 두 셈 가운데 하나와 같을 때만 「그대로」이고 아니면 「알 수 없음」이다
 */
import { fits, LEAST, mmCell, picked, sheetOf, strictest, withTerms, type ClashResult, type ClashRow, type MoreCells, type Rule } from './clash';
import { pairKey } from './clashseen';
import { fmtCount } from './format';
import { columns, keeper, numberOf, plain, plainHead, termsIn, type Head, type PastSide } from './pastcsv';
import { pairUp, type Spot } from './pastpair';
import { mmOf, termsOf, type Terms } from './terms';

/** 조건의 거리 규칙들. 거리는 mm로 둔다 */
const lawsOf = (t: Terms): Rule[] => [{ classes: t.classes, gap: t.mm }, ...(t.more ?? []).map(({ classes, mm }) => ({ classes, gap: mm }))];

// ───────────────────────── CSV 읽기 ─────────────────────────

export interface PastRow {
  /** 깊이나 떨어진 거리(mm). 같은 자리의 면처럼 깊이를 적지 않은 줄은 null */
  mm: number | null;
  /** 그때 찾은 값이 아니라, 그보다 앞의 CSV에서 이어 온 값이다 */
  last?: true;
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
const HEAD_KEYS = new Map(
  Object.entries(HEADS).flatMap(([key, list]) => list.flatMap((name): [string, string][] => (!['file', 'cls', 'name', 'guid'].includes(key) ? [[plainHead(name), key]] : [1, 2].map((i): [string, string] => [plainHead(`${name} ${i}`), `${key}${i}`])))),
);
/** 간섭의 표면 그 줄들을 읽는다. 아니면 null */
export function* clashTable(name: string, { cells: head, body }: Head): Generator<void, Past | null> {
  const at = columns(head, (c) => HEAD_KEYS.get(c));
  const near = at.has('gap');
  if (!at.has('guid1') || !at.has('guid2') || (!near && !at.has('depth'))) return null;
  yield;
  const terms = termsIn(head);
  const past: Past = { name, near, terms: terms && terms.find === (near ? 'gap' : 'overlap') ? (terms as Terms) : null, rows: [], out: 0, gone: new Set(), seen: new Map() };
  const keep = keeper();
  const [size, why, turn, was, seen] = [near ? 'gap' : 'depth', 'why', 'state', 'was', 'seen'].map((k) => at.get(k) ?? -1) as [number, number, number, number, number];
  const ends = [1, 2].map((i) => ['file', 'cls', 'name', 'guid'].map((k) => at.get(`${k}${i}`) ?? -1));
  let count = 0;
  for (const row of body) {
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
    const found = g === 'lapped' ? 0 : numberOf(row[size] ?? '');
    past.rows.push({ mm: found ?? last, ...(found === null && last !== null ? { last: true } : {}), why: keep(row[why] ?? ''), sides });
  }
  return past;
}
/** 두 요소의 GlobalId는 있는데 깊이도 거리도 없는 표인지(읽지 못한 까닭을 가른다) */
export const halfClash = ({ cells }: Head): boolean => {
  const at = columns(cells, (c) => HEAD_KEYS.get(c));
  return at.has('guid1') && at.has('guid2');
};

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

/** 알 수 없는 까닭과, 새로 생긴 짝에 적을 것(AGAIN), 앞에도 지금도 있는 짝에 적을 것(SKIN). 11~13은 관통 자리와 구멍 요청(passpast.ts)만 쓴다 */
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
  '앞 CSV에 없어졌거나 요소가 지워진 것으로 적힌 짝입니다.',
  'GlobalId가 다르지만 자리가 같아 앞의 줄과 맞췄습니다.',
  '거른 채 저장한 CSV라, 앞에는 상태가 달라 빠졌을 수 있습니다.',
  '앞의 앱은 판이 얇은 설비가 이렇게 겹친 것을 찾지 못했습니다. 그때도 겹쳤을 수 있습니다.',
  '앞의 앱은 속이 빈 설비의 깊이를 살의 두께로 적기도 해서, 그때처럼 재어 견줬습니다.',
  '앞의 앱은 속이 빈 설비의 깊이를 살의 두께로 적기도 해서, 달라졌는지 알 수 없습니다.',
] as const;
const [NO_KEY, SIZE_THEN, FILE_THEN, SCOPE_THEN, HIDDEN_THEN, SIZE_NOW, SCOPE_NOW, NO_SHAPE, DEAD, AGAIN, SHELL_THEN, SKIN, SKIN_THEN] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 14, 15, 16] as const;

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
  /** 알 수 없는 까닭이나 견준 셈(REASONS의 번호) */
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
 * 견준다(조금씩 — inTurns가 돌린다). guids는 결과에 든 요소의 GlobalId(한 파일에서 겹친 것은 빈 글)이고 twice는 그 겹친 것들, chip은 짝의 꼴, hid는 그 짝을 지금 살핀 것으로 감출지.
 * 줄의 짝을 맞추는 법은 pastpair.ts에 적었다
 */
export async function* comparePast(r: ClashResult, past: Past, guids: ReadonlyMap<number, string>, twice: ReadonlySet<string>, chip: (x: ClashRow) => string, hid: (x: ClashRow) => boolean): AsyncGenerator<void, Diff> {
  const { terms, rows } = past;
  const usual = terms ? terms.usual : rows.some((x) => x.why);
  const keyOf = (x: ClashRow): string | null => pairKey(guids.get(x.a), guids.get(x.b));
  /** 속 빈 설비의 깊이를 살의 두께로 적기도 한 앱의 CSV인지와, 최소 깊이가 지금과 같아 그때의 셈을 그대로 아는지 */
  const aged = Number(terms?.shell ?? 0) < 3;
  const known = aged && !!terms && terms.mm === mmOf(r.ask.least);
  const off = (m: number, j: number): number => Math.abs(Math.abs(m * 1000) - (rows[j]!.mm ?? 0));
  const apart = (i: number, j: number): number => {
    const { depth, raw } = r.row(i);
    return raw === undefined || !(aged || rows[j]!.last) ? off(depth, j) : known ? off(raw, j) : Math.min(off(depth, j), off(raw, j));
  };
  const fileOf = (e: number): string => r.files[r.file[e]!]!.name;
  const m = yield* pairUp({
    r,
    guids,
    then: rows,
    files: terms?.files,
    count: r.count,
    keyNow: (i) => keyOf(r.row(i)),
    keyThen: (j) => pairKey(rows[j]!.sides[0].guid, rows[j]!.sides[1].guid),
    // 두 요소의 GlobalId가 같으면(두 판의 같은 요소가 부딪혔다) 파일로 가린다
    ends: (i, j, alike) => {
      const x = r.row(i);
      const [p, q] = rows[j]!.sides;
      const [straight, turned] = [[x.a, x.b], [x.b, x.a]] as const;
      if (p.guid !== q.guid) return p.guid === guids.get(x.a) ? straight : turned;
      const sum = ([a, b]: readonly [number, number]): number => alike(p.file, fileOf(a)) + alike(q.file, fileOf(b));
      return sum(turned) > sum(straight) ? turned : straight;
    },
    apart,
    near: MOVED,
  });
  const { dead, spot, vague } = m;
  const d: Diff = { past, groups: { new: [], moved: [], solved: [], lapped: [], removed: [], closed: [], unsure: [], same: [] }, was: m.was, ends: new Int32Array(rows.length * 2).fill(-1), at: new Int32Array(rows.length * 2).fill(-1), now: new Uint8Array(r.count), then: new Uint8Array(rows.length), usual, notes: [], apart: false };
  const put = (g: Group, i: number): void => void d.groups[g].push(i);
  for (const i of m.bare.now) d.now[i] = NO_KEY;
  for (const j of m.bare.then) d.then[j] = NO_KEY;
  /** 그때의 셈으로 견준 짝의 수 */
  let skins = 0;
  for (let i = 0; i < r.count; i++) {
    const j = d.was[i]!;
    if (j < 0) continue;
    const { depth, raw } = r.row(i);
    const moved = apart(i, j) >= MOVED;
    // 두 셈이 같거나 앞의 값이 지금 셈과 맞아 그대로이면 셈이 바뀐 것을 말할 것이 없다. 지금 셈과 맞아도 그때의 셈으로 달라졌으면(속이 찬 관이 빈 관이 된 것) 까닭을 적는다
    const skin = raw !== undefined && (aged || !!rows[j]!.last) && (moved || off(depth, j) >= MOVED) && (!known || Math.abs(depth - raw) * 1000 >= MOVED);
    if (skin) skins++;
    if (skin) d.now[i] = moved && !known ? SKIN_THEN : SKIN;
    put(d.now[i] === SKIN_THEN ? 'unsure' : moved ? 'moved' : 'same', i);
  }
  const alone = m.left();
  /** 지금 겹친 짝 → 판이 얇아 앞의 앱은 「맞닿음」으로 적은 것인지 */
  const laps = new Map<number, boolean>();
  for (let i = 0; i < r.laps.length; i += 2) laps.set(r.laps[i]! * FAR + r.laps[i + 1]!, !!r.slim[i / 2]);
  const lost = new Set(r.failed);
  const all = r.rules.some((x) => x.classes.every((c) => !c));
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
      d.ends[j * 2 + i] = m.element(s);
      d.at[j * 2 + i] = s[0];
    });
    if (d.then[j]) unsure(NO_KEY);
    else if (spots.some((s, i) => !s && m.opened(sides[i]!.file)) && !dead) put('removed', ~j);
    else if (spots.some((s) => !s)) (dead ? unsure(DEAD) : put('closed', ~j));
    else if (vague.has(j) || sides.some((s) => twice.has(s.guid))) unsure(NO_KEY);
    else {
      const [p, q] = spots as [Spot, Spot];
      const [a, b] = [d.ends[j * 2]!, d.ends[j * 2 + 1]!];
      const rule = a < 0 || b < 0 ? -1 : r.rule(a, b);
      const lap = laps.get(a * FAR + b) ?? laps.get(b * FAR + a);
      if (!picked(r.ask.files, r.files[p[0]]!.k, r.files[q[0]]!.k)) unsure(SCOPE_NOW);
      else if (a < 0 || b < 0) unsure(all ? NO_SHAPE : SCOPE_NOW);
      else if (rule < 0) unsure(SCOPE_NOW);
      else if (lost.has(a) || lost.has(b)) unsure(NO_SHAPE);
      else if (lap !== undefined) (lap && aged && mm !== null && mm <= LEAST * 1000 ? unsure(SHELL_THEN) : put('lapped', ~j));
      else if (mm !== null && (r.ask.gap ? mm >= mmOf(r.rules[rule]!.gap) : mm < mmOf(r.ask.least))) unsure(SIZE_NOW);
      else put('solved', ~j);
    }
  }

  // 4. 지금만 있는 줄. 당연한 짝은 앞에도 당연한 짝을 담았을 때만 견준다
  const before = terms ? m.before(terms.files) : [];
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
      else if (x.kind !== 'same' && (terms.find === 'gap' ? mm >= laws[law]!.gap : (Number(terms.shell ?? 0) < 2 ? (x.raw ?? x.depth) * 1000 : mm) < terms.mm)) d.now[i] = SIZE_THEN;
      else if ((terms.only && terms.only !== chip(x)) || (terms.unseen && hid(x))) d.now[i] = HIDDEN_THEN;
    }
    // 이렇게 겹친 것을 찾기 전의 앱이 저장한 것(조건이 없는 옛 CSV까지)이면
    if (!d.now[i] && x.shell && x.shell > Number(terms?.shell ?? 0)) d.now[i] = SHELL_THEN;
    const fresh = !d.now[i];
    if (fresh && past.gone.has(keyOf(x)!)) d.now[i] = AGAIN;
    put(fresh ? 'new' : 'unsure', i);
  }

  // 5. 조건이 다르면 무엇을 알 수 없는지
  if (skins) d.notes.push(`앞의 앱은 속이 빈 설비의 깊이를 살의 두께로 적기도 했습니다. 그런 짝 ${fmtCount(skins)}개는 그때처럼 재어 견줬습니다.`);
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
export async function turnsCsv(d: Diff, r: ClashResult, shift: readonly number[], text: (ko: string) => string, seen: { at(key: string | null, depth?: number, raw?: number): number | undefined; keyOf(x: ClashRow): string | null }, more?: MoreCells): Promise<string> {
  const { rows, near } = d.past;
  const all = GROUPS.flatMap((g) => d.groups[g].map((i) => ({ g, i })));
  const { head, cells } = await sheetOf(r, all.flatMap(({ i }) => (i < 0 ? [] : [r.row(i)])), shift, text, (x) => seen.at(seen.keyOf(x), x.depth, x.raw), more);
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
