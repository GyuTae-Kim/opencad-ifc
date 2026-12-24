/**
 * 앞에 저장한 「관통 자리」·「구멍 요청」 CSV와 지금 찾은 것을 견준다(순수, DOM 없음 — 49차). 화면은 passturns.ts, 줄의 짝을 맞추는 셈은 간섭과 함께 쓰는 pastpair.ts.
 *
 * 짝은 셋을 차례로 본다:
 *  1. GlobalId가 같은 것끼리: 관통 자리는 부재 + 설비(속에서 이어진 두 관이면 둘 다), 요청은 요청 + 걸친 부재. 한 관이 한 부재를 두 번 지나거나 GlobalId가 겹치면 같은 열쇠가 여럿이라,
 *     자리가 같은 것(3 mm 안)을 먼저, 나머지는 자리의 차례를 지키며 떨어진 만큼의 제곱을 더한 것이 가장 작게(settle)
 *  2. 남은 것 가운데 자리가 같은 것(3 mm 안)끼리: GlobalId를 새로 만들어 다시 내보낸 파일이나, 같은 자리에 바꿔 넣은 관이다. 뚫을 구멍은 그대로라 같은 자리로 보고, 줄마다 그렇다고 적는다
 *  3. 요청은 그보다 먼저, 남은 것 가운데 요청의 GlobalId가 같은 것끼리(자리까지 같으면 2로): 걸친 부재가 바뀐 것이다
 *
 * 구멍 하나로 묶은 것(50차)은 견줄 줄을 바꾸지 않는다: 묶어 저장한 CSV에도 묶이기 전의 자리가 저마다 한 줄로 있으므로, 묶은 구멍의 줄은 건너뛰고 늘 자리마다 견준다.
 * 묶은 구멍은 앞뒤를 같은 거리와 같은 여유로 묶었을 때만, 그 자리가 든 구멍의 크기(1 mm)와 자리(3 mm)로 견준다(joinTurns)
 *
 * 달라졌다고 볼 만큼(스스로 정한 것): 크기·두께·깊이는 간섭과 같은 1 mm. 자리는 3 mm — CSV가 자리를 1 mm로 반올림해 적어(세 축이면 0.9 mm까지 어긋난다) 좌표를 반올림해 다시 내보낸 파일이면 1 mm로는 늘 달라진 것이 된다.
 * 구멍 벽까지·겹친 깊이는 그 자리에서 나오는 것이라 자리와 같게, 각은 0.5°
 */
import { TIE } from '../contracts';
import { guidsOf, LEAST, picked, withTerms } from './clash';
import { BoxTree } from './clashgeom';
import { REASONS, STATES as TURNS } from './clashpast';
import { fmtCount } from './format';
import { askSheet, FITS, needed, passSheet, sideOf, tight, type AskRow, type PassResult, type PassRow } from './pass';
import { columns, keeper, numberOf, plain, plainHead, termsIn, type Head, type PastSide } from './pastcsv';
import type { Joined } from './passjoin';
import { pairUp, type Spot } from './pastpair';
import { mmOf, passTerms, type PassTerms } from './terms';

// ───────────────────────── CSV 읽기 ─────────────────────────

/** 다섯 화면 언어의 칸 이름(HEADS처럼 사전의 번역과 같아야 한다 — 시험이 지킨다) */
export const PASS_HEADS = {
  state: ['구멍 상태', 'Opening status', 'Öffnungsstatus', '開口部の状態', '洞口状态', '요청 상태', 'Request status', 'Status des Vorschlags', '要求の状態', '请求状态'],
  floor: ['층', 'Storey', 'Geschoss', '階', '楼层'],
  up: ['층 바닥에서 높이 (mm)', 'Height above storey floor (mm)', 'Höhe ab Geschossboden (mm)', '階の床からの高さ (mm)', '距楼层地面高度 (mm)'],
  partFile: ['부재 파일', 'Host file', 'Bauteil: Datei', '部材のファイル', '被穿构件文件'],
  partCls: ['부재 클래스', 'Host class', 'Bauteil: Klasse', '部材のクラス', '被穿构件类'],
  partName: ['부재 이름', 'Host name', 'Bauteil: Name', '部材の名前', '被穿构件名称'],
  partGuid: ['부재 GlobalId', 'Host GlobalId', 'Bauteil: GlobalId', '部材の GlobalId', '被穿构件 GlobalId'],
  runFile: ['설비 파일', 'Service file', 'Leitung: Datei', '設備のファイル', '机电构件文件'],
  runCls: ['설비 클래스', 'Service class', 'Leitung: Klasse', '設備のクラス', '机电构件类'],
  runName: ['설비 이름', 'Service name', 'Leitung: Name', '設備の名前', '机电构件名称'],
  runGuid: ['설비 GlobalId', 'Service GlobalId', 'Leitung: GlobalId', '設備の GlobalId', '机电构件 GlobalId'],
  askFile: ['요청 파일', 'Request file', 'Vorschlag: Datei', '要求のファイル', '请求文件'],
  askCls: ['요청 클래스', 'Request class', 'Vorschlag: Klasse', '要求のクラス', '请求类'],
  askName: ['요청 이름', 'Request name', 'Vorschlag: Name', '要求の名前', '请求名称'],
  askGuid: ['요청 GlobalId', 'Request GlobalId', 'Vorschlag: GlobalId', '要求の GlobalId', '请求 GlobalId'],
  dia: ['지름 (mm)', 'Diameter (mm)', 'Durchmesser (mm)', '直径 (mm)'],
  w: ['폭 (mm)', 'Width (mm)', 'Breite (mm)', '幅 (mm)', '宽度 (mm)'],
  h: ['높이 (mm)', 'Height (mm)', 'Höhe (mm)', '高さ (mm)', '高度 (mm)'],
  turn: ['돌아간 각 (°)', 'Rotation (°)', 'Drehung (°)', '回転角 (°)', '旋转角 (°)'],
  t: ['부재 두께 (mm)', 'Element thickness (mm)', 'Bauteildicke (mm)', '部材の厚さ (mm)', '构件厚度 (mm)'],
  angle: ['비스듬한 각 (°)', 'Skew angle (°)', 'Schrägwinkel (°)', '斜めの角度 (°)', '倾斜角 (°)'],
  depth: ['겹친 깊이 (mm)', 'Overlap depth (mm)', 'Überschneidungstiefe (mm)', '重なりの深さ (mm)', '重叠深度 (mm)'],
  gap: ['구멍 벽까지 (mm)', 'Gap to opening edge (mm)', 'Abstand zum Öffnungsrand (mm)', '開口部の縁まで (mm)', '到洞口边缘 (mm)'],
  deep: ['요청 깊이 (mm)', 'Request depth (mm)', 'Tiefe des Vorschlags (mm)', '要求の奥行き (mm)', '请求深度 (mm)'],
  runs: ['닿은 설비 수', 'Services touching (count)', 'Berührende Leitungen (Anzahl)', '届いている設備の数', '触及的机电构件数量'],
  fit: ['구멍 요청', 'Void requests', 'Durchbruchsvorschläge', '開口要求', '洞口请求'],
  x: ['X (m)'],
  y: ['Y (m)'],
  z: ['Z (m)'],
  group: ['상태', 'Status', 'ステータス', '状态'],
  kind: ['줄의 뜻', 'Row type', 'Zeilenart', '行の種類', '行类型'],
  joinW: ['묶은 구멍 폭 (mm)', 'Combined opening width (mm)', 'Sammelöffnung: Breite (mm)', 'まとめた開口の幅 (mm)', '合并洞口宽度 (mm)'],
  joinH: ['묶은 구멍 높이 (mm)', 'Combined opening height (mm)', 'Sammelöffnung: Höhe (mm)', 'まとめた開口の高さ (mm)', '合并洞口高度 (mm)'],
  joinX: ['묶은 구멍 X (m)', 'Combined opening X (m)', 'Sammelöffnung: X (m)', 'まとめた開口の X (m)', '合并洞口 X (m)'],
  joinY: ['묶은 구멍 Y (m)', 'Combined opening Y (m)', 'Sammelöffnung: Y (m)', 'まとめた開口の Y (m)', '合并洞口 Y (m)'],
  joinZ: ['묶은 구멍 Z (m)', 'Combined opening Z (m)', 'Sammelöffnung: Z (m)', 'まとめた開口の Z (m)', '合并洞口 Z (m)'],
} as const;
type Col = keyof typeof PASS_HEADS;
/** 견준 결과의 CSV에서 앞 줄의 값을 적은 칸의 앞말: 「앞의 값: 지름 (mm)」 */
export const WAS = ['앞의 값', 'Earlier', 'Früher', '前回', '以前'] as const;
const COLS = new Map(Object.entries(PASS_HEADS).flatMap(([key, list]) => list.map((name): [string, string] => [plainHead(name), key])));
const colOf = (head: string): string | undefined => {
  const key = COLS.get(head);
  if (key) return key;
  const word = WAS.find((w) => head.startsWith(`${plainHead(w)}:`));
  const own = word && COLS.get(head.slice(plainHead(word).length + 1));
  return own && `was ${own}`;
};

/** 상태 칸의 글과 요청 칸의 글, 묶은 표에서 줄의 뜻(50차): 한국어와 네 언어 */
export const STATE_WORDS = {
  pass: {
    none: ['구멍 없음', 'No opening', 'Keine Öffnung', '開口部なし', '无洞口'],
    short: ['구멍 모자람', 'Opening insufficient', 'Öffnung reicht nicht', '開口部が不足', '洞口不足'],
    hole: ['구멍 있음', 'Opening present', 'Öffnung vorhanden', '開口部あり', '有洞口'],
    tight: ['여유 모자람', 'Allowance not met', 'Zugabe unterschritten', '余裕不足', '余量不足'],
    unsure: ['확실하지 않음', 'Uncertain', 'Nicht eindeutig', '不確か', '不确定'],
  },
  ask: {
    none: ['개구부 없음', 'No opening yet', 'Noch keine Öffnung', '開口部がまだない', '尚无洞口'],
    short: ['개구부 모자람', 'Opening too small', 'Öffnung zu klein', '開口部が足りない', '洞口不够大'],
    hole: ['개구부 있음', 'Opening made', 'Öffnung ausgeführt', '開口部がある', '已有洞口'],
    part: ['두 면을 다 지나지 않음', 'Does not reach both faces', 'Reicht nicht durch beide Seiten', '両面に届いていない', '未贯通两个面'],
    edge: ['가장자리에 걸침', 'Runs over an edge', 'Ragt über den Rand', '縁にかかる', '跨过边缘'],
    away: ['걸친 부재 없음', 'No host element', 'Kein Bauteil getroffen', 'かかる部材なし', '未触及构件'],
    unsure: ['확실하지 않음', 'Uncertain', 'Nicht eindeutig', '不確か', '不确定'],
  },
  fit: {
    in: ['요청에 담김', 'Inside a request', 'In einem Vorschlag enthalten', '要求に収まる', '在请求范围内'],
    off: ['요청을 벗어남', 'Outside the request', 'Ragt über den Vorschlag hinaus', '要求からはみ出す', '超出请求范围'],
    bare: ['요청 없음', 'No request', 'Kein Vorschlag', '要求なし', '无请求'],
    unsure: ['요청 확인 필요', 'Check the request', 'Vorschlag prüfen', '要求の確認が必要', '需核对请求'],
  },
  kind: {
    one: ['구멍 하나', 'Single opening', 'Einzelöffnung', '単独の開口', '单个洞口'],
    all: ['묶은 구멍', 'Combined opening', 'Sammelöffnung', 'まとめた開口', '合并洞口'],
    in: ['묶은 구멍 속의 관', 'Service in a combined opening', 'Leitung in einer Sammelöffnung', 'まとめた開口の中の設備', '合并洞口中的机电构件'],
  },
} as const;
const wordKeys = (words: Record<string, readonly string[]>): Map<string, string> => new Map(Object.entries(words).flatMap(([key, list]) => list.map((w): [string, string] => [plainHead(w), key])));
const KEYS = { pass: wordKeys(STATE_WORDS.pass), ask: wordKeys(STATE_WORDS.ask), fit: wordKeys(STATE_WORDS.fit), kind: wordKeys(STATE_WORDS.kind) };

/** 새로 생김 · 달라짐 · 없어짐 · 요소가 지워짐 · 열지 않은 파일 · 알 수 없음 · 그대로 */
export const PASS_GROUPS = ['new', 'moved', 'gone', 'removed', 'closed', 'unsure', 'same'] as const;
export type PassGroup = (typeof PASS_GROUPS)[number];
/** 갈래마다 CSV의 「상태」 칸에 적는 글. 간섭과 같은 갈래는 같은 글이다 */
export const PASS_TURNS: Record<PassGroup, readonly string[]> = { ...TURNS, gone: ['없어짐', 'Gone', 'Entfallen', 'なくなった', '已消失'] };
const TURN_KEYS = new Map(PASS_GROUPS.flatMap((g) => PASS_TURNS[g].map((w): [string, PassGroup] => [plainHead(w), g])));

const NUMS = ['up', 'dia', 'w', 'h', 'turn', 't', 'angle', 'depth', 'gap', 'deep', 'runs', 'x', 'y', 'z', 'joinW', 'joinH', 'joinX', 'joinY', 'joinZ'] as const;
type Num = (typeof NUMS)[number];
/** 앞 CSV의 한 줄. 수는 CSV에 적힌 단위(mm·°, 자리는 m)이고 빈 칸은 null */
export interface PassPastRow extends Record<Num, number | null> {
  /** 부재와 설비(속에서 이어진 두 관이면 셋), 또는 요청과 걸친 부재(없으면 하나) */
  sides: PastSide[];
  /** CSV에 적힌 첫째·둘째 요소의 [파일, 클래스, 이름, GlobalId] */
  told: [string[], string[]];
  /** STATE_WORDS의 열쇠. 모르는 글이면 null */
  state: string | null;
  fit: string | null;
  floor: string;
  /** 묶어 저장한 표에서 그 자리만의 구멍인지, 묶은 구멍에 든 것인지. 모르면 null */
  kind: string | null;
}
export interface PassPast {
  name: string;
  find: 'pass' | 'ask';
  terms: PassTerms | null;
  rows: PassPastRow[];
  /** 견준 결과를 저장한 CSV에서 없어졌거나 요소가 지워진 것으로 적힌 줄의 수와 그 열쇠들 */
  out: number;
  gone: Set<string>;
}

const keyOf = (find: PassPast['find'], guids: readonly string[]): string | null => (guids.every(Boolean) ? `${guids[0]} ${find === 'ask' ? (guids[1] ?? '') : [...new Set(guids.slice(1))].sort().join('+')}` : null);
/** 이어진 두 관의 칸 「A + B」. 파일 이름 속의 +와 섞이지 않게 확장자 뒤의 것만 가른다 */
const filesOf = (cell: string): string[] => /^(.+?\.(?:ifc|ifczip|zip|ifcxml|xml)) \+ (.+)$/i.exec(cell)?.slice(1) ?? [cell, cell];

/** 관통 자리나 구멍 요청의 표인지. 관통 자리의 표에도 요청의 GlobalId가 있을 수 있어 설비부터 본다 */
const kindOf = (at: ReadonlyMap<string, number>): PassPast['find'] | null => (!at.has('partGuid') ? null : at.has('runGuid') ? 'pass' : at.has('askGuid') ? 'ask' : null);
/** 관통 자리나 구멍 요청의 표인데 자리의 칸이 없는지(읽지 못한 까닭을 가른다) */
export const halfPass = ({ cells }: Head): boolean => kindOf(columns(cells, colOf)) !== null;

/** 관통 자리나 구멍 요청의 표면 그 줄들을 읽는다. 아니면 null */
export function* passTable(name: string, { cells: head, body }: Head): Generator<void, PassPast | null> {
  const at = columns(head, colOf);
  const find = kindOf(at);
  if (!find || !['x', 'y', 'z'].every((k) => at.has(k))) return null;
  yield;
  const terms = termsIn(head);
  const past: PassPast = { name, find, terms: terms?.find === find ? { ...terms, spare: Number(terms.spare) || 0, join: typeof terms.join === 'number' && terms.join >= 0 ? terms.join : undefined } : null, rows: [], out: 0, gone: new Set() };
  const keep = keeper();
  const [one, two] = (find === 'ask' ? ['ask', 'part'] : ['part', 'run']).map((who) => ['File', 'Cls', 'Name', 'Guid'].map((k) => at.get(who + k) ?? -1)) as [number[], number[]];
  let count = 0;
  for (const row of body) {
    if (!(++count & 1023)) yield;
    const kind = KEYS.kind.get(plainHead(row[at.get('kind') ?? -1] ?? '')) ?? null;
    if (kind === 'all') continue;
    const whom = (cols: number[]): string[] => cols.map((c, i) => (i === 3 ? (row[c] ?? '').trim() : keep(plain(row[c]))));
    const told: PassPastRow['told'] = [whom(one), whom(two)];
    const side = ([file, cls, name, guid]: string[]): PastSide => ({ file: file!, cls: cls!, name: name!, guid: guid! });
    const sides = [side(told[0])];
    const both = told[1][3]!.split('+').map((g) => g.trim());
    if (find === 'pass' && both.length > 1) filesOf(told[1][0]!).forEach((file, i) => sides.push({ ...side(told[1]), file: keep(file), guid: both[i] ?? '' }));
    else if (find === 'pass' || told[1].some(Boolean)) sides.push(side(told[1]));
    const cell = (key: string): string => row[at.get(key) ?? -1] ?? '';
    const g = TURN_KEYS.get(plainHead(cell('group')));
    if (g === 'gone' || g === 'removed') {
      past.out++;
      const key = keyOf(find, sides.map((s) => s.guid));
      if (key) past.gone.add(key);
      continue;
    }
    // 그때 보지 못한 줄은 지금의 값이 비어 있고 마지막으로 안 값이 따로 있다
    const last = (g === 'closed' || g === 'unsure') && !cell('x').trim() ? 'was ' : '';
    const num = (key: Num): number | null => numberOf(cell(last + key).replace('>', ''));
    past.rows.push({
      sides,
      told,
      state: KEYS[find].get(plainHead(cell(`${last}state`))) ?? null,
      fit: (find === 'pass' && KEYS.fit.get(plainHead(cell(`${last}fit`)))) || null,
      floor: keep(plain(cell('floor'))),
      kind,
      ...(Object.fromEntries(NUMS.map((k) => [k, k === 'up' ? numberOf(cell(k)) : num(k)])) as Record<Num, number | null>),
    });
  }
  return past;
}

// ───────────────────────── 견주기 ─────────────────────────

/** 무엇이 달라졌는지와 그 이름(화면과 CSV) */
export const WHAT = { state: '구멍 상태', size: '크기', place: '자리', t: '부재 두께', turn: '돌아간 각', angle: '비스듬한 각', gap: '구멍 벽까지', depth: '겹친 깊이', deep: '요청 깊이', fit: '구멍 요청', host: '걸친 부재', runs: '닿은 설비', join: '묶은 구멍' } as const;
export type What = keyof typeof WHAT;
export const whatWord = (k: What, find: PassPast['find']): string => (k === 'state' && find === 'ask' ? '요청 상태' : WHAT[k]);
const [NO_KEY, FILE_THEN, SCOPE_THEN, HIDDEN_THEN, SCOPE_NOW, NO_SHAPE, DEAD, AGAIN, OTHER_ID, OTHER_STATE] = [1, 3, 4, 5, 7, 8, 9, 11, 12, 13] as const;

export interface PassDiff {
  past: PassPast;
  /** 갈래마다의 줄: 지금 줄의 번호이거나, 앞 CSV에만 있는 줄이면 ~번호 */
  groups: Record<PassGroup, number[]>;
  /** 지금 줄 → 맞는 앞 줄(없으면 -1)과, 무엇이 달라졌는지 */
  was: Int32Array;
  what: Map<number, What[]>;
  /** 앞 CSV에만 있는 줄 → 요소마다 지금 있는 곳(파일의 차례)과 결과에서의 번호. 없으면 -1 */
  at: Map<number, { file: number; e: number }[]>;
  /** 까닭(REASONS의 번호) */
  now: Uint8Array;
  then: Uint8Array;
  notes: string[];
  apart: boolean;
}

/** 자리가 이만큼(mm) 어긋날 때까지는 같은 자리다 */
const NEAR = LEAST * 1000;
/** 크기·두께·깊이(mm)와 각(°)이 이만큼 달라져야 달라진 것으로 본다 */
const SIZE = 1;
const TURN = 0.5;
/** CSV에 적는 값(0.1 mm)끼리 견준다: 끝자리의 셈 오차로 갈리지 않게 */
const mm = (m: number): number => Number((m * 1000).toFixed(1));
const off = (a: number | null, b: number | null, by: number): boolean => a !== null && b !== null && Math.abs(a - b) >= by - 1e-6;
type Row = PassRow | AskRow;
const isAsk = (x: Row): x is AskRow => 'deep' in x;

/** 앞 줄에서 옮겨 간 만큼(mm). 모형 좌표로 견준다. 앞에 자리가 없으면 0. host: 다른 부재의 줄인지 */
export function movedBy(x: Row, p: PassPastRow, shift: readonly number[], host = false): number {
  if (p.x === null || p.y === null || p.z === null) return 0;
  const d = [p.x, p.y, p.z].map((v, k) => (x.at[k]! + shift[k]! - v) * 1000);
  const dot = (v: readonly number[]): number => d[0]! * v[0]! + d[1]! * v[1]! + d[2]! * v[2]!;
  const along = Math.abs(dot(x.dir));
  const aside = Math.sqrt(Math.max(0, Math.hypot(...d) ** 2 - along ** 2));
  // 다른 부재의 것이면 두께의 가운데도 다르다. 뚫는 쪽까지 바뀌었으면 요청의 어디를 적은 것인지 몰라 깊이의 절반까지는 봐준다
  if (host) return isAsk(x) && off(mm(x.deep), p.deep, SIZE) ? Math.max(0, aside - (p.deep ?? 0) / 2) : aside;
  // 두께를 한쪽만 알면(두 면을 다 지나던 요청이 이제 다 지나지 않는다) 한쪽은 두께의 가운데, 한쪽은 요청의 가운데다
  if (!x.t !== !p.t) return aside;
  // 두께가 달라지면 그 가운데도 절반까지 옮겨 간다. 그것은 두께가 달라진 것이다
  const lean = Math.abs(x.dir[0] * x.n[0] + x.dir[1] * x.n[1] + x.dir[2] * x.n[2]) || 1;
  return Math.hypot(aside, Math.max(0, along - Math.abs(mm(x.t) - (p.t ?? 0)) / 2 / lean));
}

/** 단면이 다른지. 둥근 것끼리는 지름만 보고, 한쪽이라도 45°쯤 돌아간 네모면 어느 변이 폭인지 뒤바뀔 수 있다 */
function resized(x: Row, p: PassPastRow): boolean {
  if (x.dia || p.dia) return x.dia && p.dia ? off(mm(x.dia), p.dia, SIZE) : p.w !== null || p.dia !== null;
  const by = (w: number | null, h: number | null): boolean => off(mm(x.w), w, SIZE) || off(mm(x.h), h, SIZE);
  return by(p.w, p.h) && !((x.turn > 44 || (p.turn ?? 0) > 44) && !by(p.h, p.w));
}

/** 앞 줄과 무엇이 다른지. host: 걸친 부재가 바뀐 줄인지 */
function changes(r: PassResult, x: Row, p: PassPastRow, shift: readonly number[], host: boolean): What[] {
  const out: What[] = [];
  const put = (k: What, on: boolean): void => void (on && out.push(k));
  const then = p.state === 'tight' ? 'hole' : p.state;
  put('state', !!then && then !== x.state);
  const ask = isAsk(x);
  if (host) {
    // 뚫는 쪽이 바뀌면 폭·높이·깊이가 서로 자리를 바꾼다
    const box = (list: (number | null)[]): number[] => list.map((v) => v ?? 0).sort((a, b) => a - b);
    const [a, b] = [box([mm(x.w), mm(x.h), ask ? mm(x.deep) : 0]), box([p.w, p.h, p.deep])];
    const flat = !x.dia && !p.dia && (x.angle || 0) < TURN && (p.angle ?? 0) < TURN;
    const other = !!(x.dia && p.dia) || (flat && a.some((v, k) => off(v, b[k]!, SIZE)));
    put('size', other && resized(x, p));
    put('deep', other && ask && off(mm(x.deep), p.deep, SIZE));
  } else put('size', resized(x, p));
  put('place', movedBy(x, p, shift, host) >= NEAR);
  if (!host) {
    put('t', !!x.t && off(mm(x.t), p.t, SIZE));
    put('turn', !x.dia && !p.dia && off(x.turn, p.turn, TURN));
    put('angle', !!x.t && Number.isFinite(x.angle) && off(x.angle, p.angle, TURN));
    put('gap', x.gap !== null && off(Math.min(1000, mm(x.gap)), p.gap, NEAR));
    // 구멍이 없으면 깊이는 관의 크기와 부재의 두께가 정한다
    put('depth', x.state !== 'none' && then === x.state && !!x.depth && off(mm(x.depth), p.depth, NEAR));
    if (ask) put('deep', off(mm(x.deep), p.deep, SIZE));
  }
  if (!ask) put('fit', !!x.fit && !!p.fit && x.fit !== p.fit);
  put('host', host);
  if (ask) put('runs', !!r.mep && p.runs !== null && !!p.runs !== !!x.runs);
  return out;
}

/** 한 번에 맞춰 보는 표의 칸 수 */
const TABLE = 2 ** 20;

/** 열쇠가 같은 줄들을 자리로 맞춘다. at은 자리(m), equal이면 fits가 3 mm 안의 것만 받는다 */
function* settle(is: readonly number[], js: readonly number[], fits: (i: number, j: number) => boolean, equal: boolean, now: (i: number) => readonly number[], then: (j: number) => readonly number[]): Generator<void, [number, number][]> {
  if (is.length === 1 && js.length === 1) return fits(is[0]!, js[0]!) ? [[is[0]!, js[0]!]] : [];
  // 가장 넓게 흩어진 축을 따라 줄 세운다. 곧은 관이 지나는 자리들은 한 줄에 놓인다
  const all = [...is.map(now), ...js.map(then)];
  const wide = [0, 1, 2].map((k) => all.reduce((m, p) => Math.max(m, p[k]!), -Infinity) - all.reduce((m, p) => Math.min(m, p[k]!), Infinity));
  const axes = [0, 1, 2].sort((a, b) => wide[b]! - wide[a]!);
  const order = (list: readonly number[], at: (i: number) => readonly number[]): number[] =>
    [...list].sort((a, b) => {
      const [p, q] = [at(a), at(b)];
      return axes.reduce((s, k) => s || p[k]! - q[k]!, 0);
    });
  const [I, J] = [order(is, now), order(js, then)];
  const far = (i: number, j: number): number => {
    const [p, q] = [now(i), then(j)];
    return (p[0]! - q[0]!) ** 2 + (p[1]! - q[1]!) ** 2 + (p[2]! - q[2]!) ** 2;
  };
  const out: [number, number][] = [];
  if (equal) {
    const k = axes[0]!;
    const used = new Set<number>();
    let from = 0;
    for (const i of I) {
      while (from < J.length && then(J[from]!)[k]! < now(i)[k]! - LEAST) from++;
      let best = -1;
      for (let b = from; b < J.length && then(J[b]!)[k]! <= now(i)[k]! + LEAST; b++) if (!used.has(b) && fits(i, J[b]!) && (best < 0 || far(i, J[b]!) < far(i, J[best]!))) best = b;
      if (best < 0) continue;
      used.add(best);
      out.push([i, J[best]!]);
    }
    return out;
  }
  const [n, m] = [I.length, J.length];
  // 모든 요소가 GlobalId 하나를 함께 쓰는 파일처럼 열쇠가 같은 줄이 지나치게 많으면, 표가 제곱으로 커지지 않게 가운데 자리에서 갈라 따로 맞춘다
  if (n > 1 && m > 1 && n * m > TABLE) {
    const half = n >> 1;
    const at = J.findIndex((j) => then(j)[axes[0]!]! >= now(I[half]!)[axes[0]!]!);
    const cut = at > 0 ? at : m >> 1;
    const left = yield* settle(I.slice(0, half), J.slice(0, cut), fits, equal, now, then);
    return left.concat(yield* settle(I.slice(half), J.slice(cut), fits, equal, now, then));
  }
  // 차례를 지키며 가장 많이, 그 가운데 떨어진 만큼의 제곱을 더한 것이 가장 작게
  const way = new Uint8Array((n + 1) * (m + 1));
  let [num, sum] = [new Float64Array(m + 1), new Float64Array(m + 1)];
  for (let a = 1; a <= n; a++) {
    yield;
    const [num2, sum2] = [new Float64Array(m + 1), new Float64Array(m + 1)];
    for (let b = 1; b <= m; b++) {
      let [c, s, w] = num[b]! > num2[b - 1]! || (num[b]! === num2[b - 1]! && sum[b]! <= sum2[b - 1]!) ? [num[b]!, sum[b]!, 1] : [num2[b - 1]!, sum2[b - 1]!, 2];
      if (fits(I[a - 1]!, J[b - 1]!)) {
        const [c3, s3] = [num[b - 1]! + 1, sum[b - 1]! + far(I[a - 1]!, J[b - 1]!)];
        if (c3 > c || (c3 === c && s3 < s)) [c, s, w] = [c3, s3, 3];
      }
      num2[b] = c;
      sum2[b] = s;
      way[a * (m + 1) + b] = w;
    }
    [num, sum] = [num2, sum2];
  }
  for (let a = n, b = m; a && b; ) {
    const w = way[a * (m + 1) + b]!;
    if (w === 3) out.push([I[a - 1]!, J[b - 1]!]);
    if (w !== 2) a--;
    if (w !== 1) b--;
  }
  return out;
}

/** 견준다(조금씩 — inTurns가 돌린다). shift는 첫 모형의 원점, spare는 지금 화면에 넣은 구멍의 여유(m) */
export async function* comparePass(r: PassResult, past: PassPast, shift: readonly number[], spare: number): AsyncGenerator<void, PassDiff> {
  const { terms, rows, find } = past;
  const list: readonly Row[] = find === 'ask' ? r.asks : r.list;
  const elsOf = (x: Row): number[] => (isAsk(x) ? [x.ask, x.part] : [x.part, x.run, x.also]).filter((e) => e >= 0);
  const ids = new Set<number>();
  for (const x of list) for (const e of elsOf(x)) ids.add(e);
  const guids = await guidsOf(r, ids);
  const guid = (e: number): string => guids.get(e) ?? '';
  // 자리를 적지 않은 앞 줄은 어디와도 가깝지 않다
  const [now, then] = [list.map((x) => x.at.map((v, k) => v + shift[k]!)), rows.map((p) => (p.x === null || p.y === null || p.z === null ? [1e6, 1e6, 1e6] : [p.x, p.y, p.z]))];
  const apart = (i: number, j: number): number => Math.hypot(...now[i]!.map((v, k) => v - then[j]![k]!)) * 1000;
  const settled = (is: readonly number[], js: readonly number[], fits: (i: number, j: number) => boolean, equal: boolean): Generator<void, [number, number][]> => settle(is, js, fits, equal, (i) => now[i]!, (j) => then[j]!);
  const m = yield* pairUp({
    r,
    guids,
    then: rows,
    files: terms?.files,
    count: list.length,
    keyNow: (i) => keyOf(find, elsOf(list[i]!).map(guid)),
    keyThen: (j) => keyOf(find, rows[j]!.sides.map((s) => s.guid)),
    ends: (i, j, alike) => {
      const [first, ...els] = elsOf(list[i]!) as [number, ...number[]];
      const own = rows[j]!.sides.slice(1);
      if (own.length < 2) return [first, ...els.slice(0, own.length)];
      // 이어진 두 관은 어느 것을 먼저 적었는지가 다를 수 있다
      const score = (order: readonly number[]): number => own.reduce((s, x, k) => s + (guid(order[k]!) === x.guid ? 4 : 0) + alike(x.file, r.files[r.file[order[k]!]!]!.name), 0);
      const turned = [...els].reverse();
      return [first, ...(score(turned) > score(els) ? turned : els)];
    },
    apart,
    near: NEAR,
    settle: settled,
  });

  const d: PassDiff = { past, groups: { new: [], moved: [], gone: [], removed: [], closed: [], unsure: [], same: [] }, was: m.was, what: new Map(), at: new Map(), now: new Uint8Array(list.length), then: new Uint8Array(rows.length), notes: [], apart: false };
  const hosts = new Set<number>();
  const open = (): [number[], number[]] => [list.flatMap((_, i) => (d.was[i]! < 0 ? [i] : [])), rows.flatMap((_, j) => (m.used[j] ? [] : [j]))];
  yield;

  // GlobalId가 달라도 자리가 같으면. 요청은 제 GlobalId가 앞에도 있으면 그것부터 따른다: 비운 자리로 옮겨 온 요청을 거기 있던 것으로 보지 않는다
  const pairs: { i: number; j: number; off: number }[] = [];
  const place = (some: typeof pairs): void => {
    for (const { i, j } of some) {
      if (d.was[i]! >= 0 || m.used[j]) continue;
      const els = elsOf(list[i]!);
      m.take(i, j, rows[j]!.sides.map((_, k) => els[k] ?? els.at(-1)!));
      d.now[i] = OTHER_ID;
    }
  };
  {
    const [is, js] = open();
    const B = new Float64Array(js.length * 6);
    js.forEach((j, k) => B.set([...then[j]!, ...then[j]!], k * 6));
    const tree = yield* BoxTree.grow(js.length, B);
    for (const i of is) {
      yield;
      const els = elsOf(list[i]!);
      const [p, x] = [now[i]!, list[i]!];
      for (const k of tree.hits([...p.map((v) => v - LEAST), ...p.map((v) => v + LEAST)])) {
        const j = js[k]!;
        const { sides, w, h } = rows[j]!;
        if (apart(i, j) >= NEAR || els.length < 2 !== sides.length < 2) continue;
        // 요소마다 GlobalId가 같거나, 같은 파일이거나 이름이 바뀐 파일의 것이어야 한다. 이어진 관은 하나만 맞으면 된다
        const role = (own: readonly number[], was: readonly PastSide[]): boolean => own.some((e) => was.some((s) => (s.guid && s.guid === guid(e)) || m.maybe(s.file, m.nameOf(e))));
        if (role([els[0]!], [sides[0]!]) && (els.length < 2 || role(els.slice(1), sides.slice(1)))) pairs.push({ i, j, off: apart(i, j) + Math.abs(mm(x.w) - (w ?? 0)) + Math.abs(mm(x.h) - (h ?? 0)) });
      }
    }
    pairs.sort((a, b) => a.off - b.off);
  }
  if (find === 'pass') place(pairs);
  // 요청의 GlobalId가 같으면
  else {
    place(pairs.filter(({ i, j }) => guid(elsOf(list[i]!)[0]!) === rows[j]!.sides[0]!.guid));
    const [is, js] = open();
    const by = new Map<string, [number[], number[]]>();
    const put = (k: string, side: 0 | 1, i: number): void => void (k && (by.get(k) ?? by.set(k, [[], []]).get(k)!)[side].push(i));
    for (const i of is) put(guid(elsOf(list[i]!)[0]!), 0, i);
    for (const j of js) put(rows[j]!.sides[0]!.guid, 1, j);
    for (const [is, js] of by.values()) {
      if (!is.length || !js.length) continue;
      for (const [i, j] of yield* settled(is, js, (i, j) => m.maybe(rows[j]!.sides[0]!.file, m.nameOf(elsOf(list[i]!)[0]!)), false)) {
        m.take(i, j, [elsOf(list[i]!)[0]!]);
        hosts.add(i);
      }
    }
    place(pairs);
  }

  const put = (g: PassGroup, i: number): void => void d.groups[g].push(i);
  for (let i = 0; i < list.length; i++) {
    if (!(i & 0xfff)) yield;
    if (d.was[i]! < 0) continue;
    const what = changes(r, list[i]!, rows[d.was[i]!]!, shift, hosts.has(i));
    if (what.length) d.what.set(i, what);
    put(what.length ? 'moved' : 'same', i);
  }

  // 앞 CSV에만 있는 줄
  const classOf = (e: number): string => {
    const { tree } = r.files[r.file[e]!]!;
    const n = tree.nodeOf(r.id[e]!);
    return n < 0 ? '' : tree.className(n);
  };
  /** 그 클래스를 골랐을 때 관과 부재로 서로 엇갈려 견주는지 */
  const crosses = (classes: PassTerms['classes'], [part, ...runs]: readonly number[]): boolean => {
    const q = sideOf(classes, r.kind[part!]!, classOf(part!), TIE.CAST, TIE.MEP);
    return runs.every((e) => {
      const p = sideOf(classes, r.kind[e]!, classOf(e), TIE.MEP, TIE.CAST);
      return !!((p & 1 && q & 2) || (p & 2 && q & 1));
    });
  };
  /** 그 파일들을 골랐을 때 견주는지. 요청은 저마다 고른 파일이면 된다 */
  const within = (pick: PassTerms['pick'], files: readonly number[]): boolean => (find === 'ask' ? files.every((k) => typeof pick === 'string' || pick.includes(k)) : files.slice(1).every((k) => picked(pick, files[0]!, k)));
  for (const [n, j] of m.left().entries()) {
    if (!(n & 0xfff)) yield;
    const { sides } = rows[j]!;
    const unsure = (why: number): void => {
      d.then[j] = why;
      put('unsure', ~j);
    };
    const spots = sides.map((s) => m.spot(s));
    const els = spots.map((s) => m.element(s));
    d.at.set(j, spots.map((s, k) => ({ file: s?.[0] ?? -1, e: els[k]! })));
    const here = spots as Spot[];
    if (sides.some((s) => !s.guid)) unsure(NO_KEY);
    else if (spots.some((s, k) => !s && m.opened(sides[k]!.file)) && !m.dead) put('removed', ~j);
    else if (spots.some((s) => !s)) (m.dead ? unsure(DEAD) : put('closed', ~j));
    else if (!within(r.ask.files, here.map(([f]) => r.files[f]!.k))) unsure(SCOPE_NOW);
    else if (here.some(([f, id]) => !r.drawn(f, id)) || els.some((e) => r.failed.has(e))) unsure(NO_SHAPE);
    else if (find === 'pass' && (els.some((e) => e < 0) || !crosses(r.ask.classes, els))) unsure(SCOPE_NOW);
    else put('gone', ~j);
  }

  // 지금만 있는 줄
  const before = terms ? m.before(terms.files) : [];
  const same = !terms || JSON.stringify(terms.classes) === JSON.stringify(r.ask.classes);
  /** 거른 채 저장한 목록에 들 줄인지 */
  const listed = (x: Row): boolean => {
    const own = isAsk(x) ? [x.state, r.mep && !x.runs ? 'idle' : '', x.odd.length ? 'odd' : ''] : [tight(x, terms!.spare / 1000) ? 'tight' : x.state, x.fit ?? ''];
    return terms!.only!.split('/').every((w, k) => !w || w === own[k]);
  };
  for (let i = 0; i < list.length; i++) {
    if (!(i & 0xfff)) yield;
    if (d.was[i]! >= 0) continue;
    const els = elsOf(list[i]!);
    const key = keyOf(find, els.map(guid));
    if (!key) d.now[i] = NO_KEY;
    else if (terms) {
      const files = els.map((e) => before[r.file[e]!]!);
      if (files.some((k) => k < 0)) d.now[i] = FILE_THEN;
      else if (!within(terms.pick, files) || (find === 'pass' && (!crosses(terms.classes, els) || (!same && r.layers.has(els[0]!))))) d.now[i] = SCOPE_THEN;
      // 묶은 목록은 묶은 구멍의 상태로 걸렀으므로, 그 자리만 보아서는 들었을지 모른다
      else if (terms.only && (terms.join !== undefined || !listed(list[i]!))) d.now[i] = HIDDEN_THEN;
    }
    const fresh = !d.now[i];
    if (fresh) d.now[i] = past.gone.has(key!) ? AGAIN : terms?.only ? OTHER_STATE : 0;
    put(fresh ? 'new' : 'unsure', i);
  }

  // 조건이 다르면 무엇을 알 수 없는지
  if (past.out) d.notes.push(`앞 CSV에 없어졌거나 요소가 지워진 것으로 적힌 줄 ${fmtCount(past.out)}개는 앞에 있던 것으로 보지 않습니다.`);
  if (find === 'pass' && rows.length && !!r.asked !== rows.some((p) => p.fit)) d.notes.push('한쪽에만 구멍 요청이 있어, 요청에 담기는지는 견주지 않았습니다.');
  if (!terms) d.notes.push('찾은 조건이 적히지 않은 CSV입니다. 「새로 생김」에는 앞에서 찾지 않았거나 걸러 둔 짝이 섞였을 수 있습니다.');
  else {
    const mine = passTerms(r, find, null, spare);
    const scope = (t: PassTerms): string => JSON.stringify([typeof t.pick === 'string' ? t.pick : t.pick.map((k) => t.files[k]).sort(), find === 'pass' && [...t.classes].sort()]);
    d.apart = scope(terms) !== scope(mine);
    if (d.apart) d.notes.push('앞과 견준 파일이나 요소가 다릅니다. 한쪽에서 견주지 않은 짝은 「알 수 없음」에 둡니다.');
    if (terms.only) d.notes.push('앞의 목록을 거른 채 저장한 CSV입니다. 걸러 둔 짝일 수 있는 것은 「알 수 없음」에 둡니다.');
    const pose = (t: PassTerms, file: string): string => JSON.stringify(t.moved[t.files.indexOf(file)] ?? null);
    if (mine.files.some((f) => terms.files.includes(f) && pose(terms, f) !== pose(mine, f))) d.notes.push('앞과 겹친 파일의 자리가 다릅니다. 새로 생기거나 없어지거나 달라진 것은 옮긴 탓일 수 있습니다.');
  }
  return d;
}

/**
 * 묶은 구멍을 견줘 「달라짐」과 「그대로」를 다시 가른다(50차). 화면에서 묶는 거리나 여유를 바꿀 때마다 부른다. 견줄 수 없으면 그 까닭을 준다.
 * 관은 그대로여도 곁의 관이 옮겨 가 함께 뚫을 구멍이 달라졌으면 달라진 것이다
 */
export function joinTurns(d: PassDiff, r: PassResult, joined: Joined | null, shift: readonly number[]): string | null {
  const { find, rows, terms } = d.past;
  if (find === 'ask') return null;
  for (const [i, what] of d.what) {
    const rest = what.filter((k) => k !== 'join');
    if (rest.length) d.what.set(i, rest);
    else d.what.delete(i);
  }
  const both = [...d.groups.moved, ...d.groups.same].sort((a, b) => a - b);
  const [was, now] = [terms?.join, joined && [mmOf(joined.join), mmOf(joined.spare)]];
  const alike = was !== undefined && now?.[0] === was && now[1] === terms!.spare;
  if (alike)
    for (const i of both) {
      const [x, p] = [r.list[i]!, rows[d.was[i]!]!];
      const hole = joined!.by.get(x)?.hole;
      if (p.kind && (hole ? p.kind === 'one' || joinMoved(hole, p, joined!.spare, shift) : p.kind === 'in')) d.what.set(i, [...(d.what.get(i) ?? []), 'join']);
    }
  d.groups.moved = both.filter((i) => d.what.has(i));
  d.groups.same = both.filter((i) => !d.what.has(i));
  if (alike || (was === undefined && !joined)) return null;
  return was === undefined ? '앞 CSV에는 묶은 조건이 없어, 묶은 구멍은 견주지 않았습니다.' : `앞 CSV는 묶는 거리 ${was} mm, 구멍 여유 ${terms!.spare} mm로 묶은 것입니다. 지금과 달라 묶은 구멍은 견주지 않았습니다.`;
}
/** 묶은 구멍의 폭과 높이(여유를 더한 mm). 두께를 몰라 적지 않으면 null */
export const joinSize = (x: PassRow, spare: number): [number, number] => {
  const { dia, w, h } = needed(x, spare);
  return [mm(dia || w), mm(dia || h)];
};
/** 앞에 든 묶은 구멍의 자리(그 줄의 다른 값은 그대로) */
export const joinSpot = (p: PassPastRow): PassPastRow => ({ ...p, x: p.joinX, y: p.joinY, z: p.joinZ });
function joinMoved(x: PassRow, p: PassPastRow, spare: number, shift: readonly number[]): boolean {
  const [w, h] = joinSize(x, spare);
  return off(w, p.joinW, SIZE) || off(h, p.joinH, SIZE) || movedBy(x, joinSpot(p), shift) >= NEAR;
}

// ───────────────────────── 견준 결과의 CSV ─────────────────────────

/** 앞의 값을 적는 칸들 */
const EARLIER: readonly Col[] = ['state', 'fit', 'partName', 'dia', 'w', 'h', 'turn', 'deep', 't', 'angle', 'depth', 'gap', 'runs', 'x', 'y', 'z', 'joinW', 'joinH', 'joinX', 'joinY', 'joinZ'];
export const stateWord = (find: PassPast['find'], key: string): string => STATE_WORDS[find][key as 'none'][0];

/**
 * 견준 결과의 CSV: 갈래의 차례로 모든 줄을 적는다. 저장하는 CSV의 칸 앞에 상태·달라진 것·까닭을, 뒤에 앞의 값을 더한다. 지금 없는 줄은 지금의 값과 자리를 비운다.
 * 그 요소가 있는 파일의 이름이 바뀌었으면 지금 이름으로 적는다(다음에 옛 이름과 새 이름을 두 판으로 보지 않게)
 */
export async function passTurnsCsv(d: PassDiff, r: PassResult, spare: number, shift: readonly number[], text: (ko: string) => string, joined: Joined | null = null, layers?: Parameters<typeof passSheet>[6]): Promise<string> {
  const { rows, find } = d.past;
  const all = PASS_GROUPS.flatMap((g) => d.groups[g].map((i) => ({ g, i })));
  const here = all.flatMap(({ i }) => (i < 0 ? [] : [i]));
  const [head, ...cells] = find === 'ask' ? await askSheet(r, here.map((i) => r.asks[i]!), shift, text) : await passSheet(r, here.map((i) => r.list[i]!), spare, shift, text, joined, layers);
  const at = columns(head as string[], colOf);
  // 지금 견준 파일에 요청이 없어도 앞에 요청에 담겼는지는, 지금 묶지 않아도 앞에 묶은 구멍은 이어 적는다
  const earlier = EARLIER.filter((k) => (k.startsWith('join') ? rows.some((p) => p.kind) : at.has(k) && (k !== 'partName' || find === 'ask')) || (k === 'fit' && rows.some((p) => p.fit)));
  const label = (k: Col): string => `${text(WAS[0])}: ${text(k === 'state' && find === 'ask' ? '요청 상태' : PASS_HEADS[k][0])}`;
  const lost = (j: number): (string | number)[] => {
    const { told, floor, up } = rows[j]!;
    const out = Array<string | number>(head!.length).fill('');
    const set = (key: string, v: string | number): void => void (at.has(key) && (out[at.get(key)!] = v));
    const names = rows[j]!.sides.map((s, k) => r.files[d.at.get(j)?.[k]?.file ?? -1]?.name ?? s.file);
    (find === 'ask' ? ['ask', 'part'] : ['part', 'run']).forEach((who, i) => {
      const file = i ? [...new Set(names.slice(1))].join(' + ') : names[0]!;
      ['File', 'Cls', 'Name', 'Guid'].forEach((k, n) => set(who + k, n ? told[i]![n]! : file));
    });
    set('floor', floor);
    set('up', up ?? '');
    return out;
  };
  const before = (j: number): (string | number)[] =>
    earlier.map((k) => {
      if (j < 0) return '';
      const p = rows[j]!;
      if (k === 'state') return p.state ? text(stateWord(find, p.state)) : '';
      if (k === 'fit') return p.fit ? text(FITS[p.fit as 'in']) : '';
      return (k === 'partName' ? p.told[1][2] : p[k as Num]) ?? '';
    });
  let next = 0;
  const table = all.map(({ g, i }) => {
    const j = i < 0 ? ~i : d.was[i]!;
    const what = (i < 0 ? [] : (d.what.get(i) ?? [])).map((k) => text(whatWord(k, find))).join(' · ');
    return [text(PASS_TURNS[g][0]!), what, text(REASONS[i < 0 ? d.then[j]! : d.now[i]!]!), ...(i < 0 ? lost(j) : cells[next++]!), ...before(j)];
  });
  return withTerms([text('상태'), text('달라진 것'), text('까닭'), ...(head as string[]), ...earlier.map(label)], table, text, passTerms(r, find, null, spare, joined?.join ?? null));
}
