/**
 * 방마다 창의 넓이와 열리는 넓이(125차)에 사용자가 넣는 값(순수 — DOM 없음): 방마다 바라는 몫, 여는 법마다 열린 것으로 셀 몫, 잴 넓이, 문과 천창과 낮은 유리, 밖으로 볼 방, 이어진 방, 따로 적는 창. 셈은 lightjobs.ts, 표와 그림은 lightsheet.ts, 넣는 칸은 lightdlg.ts.
 *
 * - 앱은 바라는 몫도 여는 법마다의 몫도 정하지 않는다. 붙박이만 0이다. 넣지 않은 것은 셈하지 않고 무엇이 비었는지 말한다
 * - 바깥 문의 몫은 여닫이 · 미닫이 · 그 밖(접이 · 셔터 · 회전)마다 따로다(126차): 발코니의 미닫이문은 반만 열린다. 125차의 틀에 담긴 문의 몫은 여닫이의 것으로 읽는다
 * - 바라는 몫의 줄은 「어느 방 | 빛 드는 창 ÷ 바닥 | 열리는 창 ÷ 바닥」이고 앞의 줄부터 맞춰 본다. 몫은 %(10)나 분수(1/10)다. 어느 방은 방의 이름이나 번호에 든 말이고 쉼표로 여럿, *는 모든 방이다. 둘 다 비운 줄의 방은 견주지 않는다
 * - 따로 적는 창은 「창 | 열리는 몫 | 유리의 몫」이다. 창은 창호표의 번호나 태그나 타입의 이름에 든 말이고, 몫은 그 창 전체에 견준 %다. 파일에 적힌 것보다 먼저다
 * - 이어진 것으로 볼 방은 한 줄에 「거실 + 주방」이다. 두 방이 문이나 트인 데로 정말 이어졌을 때만 묶는다(lightjobs.ts)
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import type { SashWay } from '../contracts';
import { namedIn, plain, wordsOf } from './checkbook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.daylight';
/** 바라는 몫 한 줄(비 — 0.1이 10 %). 비운 것은 없다 */
export interface LightRow {
  rooms: string;
  light?: number;
  open?: number;
}
export interface LightGiven {
  what: string;
  open?: number;
  glass?: number;
}
/** 몫을 넣는 것: 여는 법들과 바깥 문(126차부터 여닫이 · 미닫이 · 그 밖)과 유리벽의 유리 */
export const SHARES = ['side', 'hung', 'pivot', 'slide', 'off', 'door', 'glide', 'fold', 'wall'] as const;
export const DOORS = ['door', 'glide', 'fold'] as const satisfies readonly (typeof SHARES)[number][];
export type ShareOf = (typeof SHARES)[number];
export interface LightSet {
  rows?: LightRow[];
  /** 잴 넓이: 없으면 개구부 */
  basis?: 'frame' | 'glass';
  shares?: Partial<Record<ShareOf, number>>;
  /** 바깥 문의 유리와 열리는 문도 센다 */
  doors?: true;
  /** 천창의 빛 드는 넓이에 곱할 몫 */
  roof?: number;
  /** 방의 바닥에서 이 높이까지의 유리는 빛 드는 넓이에서 뺀다(m) */
  low?: number;
  /** 창이 그리로 났으면 그 너머를 밖으로 볼 방의 이름에 든 말(발코니) */
  through?: string;
  /** 이어진 것으로 볼 두 방의 줄들 */
  joined?: [string, string][];
  given?: LightGiven[];
}
export const WAY_NAMES: Readonly<Record<SashWay, string>> = { side: '여닫이', hung: '들창', pivot: '축으로 도는 창', slide: '미닫이', off: '떼어 내는 창', fixed: '붙박이', none: '알 수 없음' };
export const SHARE_NAMES: Readonly<Record<ShareOf, string>> = { side: '여닫이', hung: '들창(위나 아래로 젖힘)', pivot: '축으로 도는 창', slide: '미닫이와 오르내리창', off: '떼어 내는 창', door: '밖으로 난 여닫이문', glide: '밖으로 난 미닫이문', fold: '밖으로 난 접이문 · 셔터 · 회전문', wall: '유리벽의 유리' };
/** 문을 여는 법(126차 — IfcDoorTypeOperationEnum의 이름). 적히지 않았거나 명세에 없는 이름이면 undefined: 짐작하지 않는다 */
export const doorShare = (operation: string): (typeof DOORS)[number] | undefined => (/^(DOUBLE_DOOR_)?SLIDING/.test(operation) ? 'glide' : /^(SWING_FIXED|(DOUBLE_DOOR_)?(SINGLE|DOUBLE)_SWING)/.test(operation) ? 'door' : /^((DOUBLE_DOOR_)?FOLDING|REVOLVING|ROLLINGUP|LIFTING)/.test(operation) ? 'fold' : undefined);
/** 바라는 몫과 곱할 몫과 뺄 높이의 가장 큰 것 */
const MOST = { want: 10, roof: 10, low: 10 } as const;

/** 「10」 · 「10 %」 · 「1/10」을 비로. 「1,000」은 천인지 1인지 알 수 없어 받지 않는다 */
export function shareSaid(text: string): number | undefined {
  const s = text.normalize('NFKC').replace(/\s/g, '').replace('\u2044', '/');
  const parts = /^(\d{1,6}(?:[.,]\d{1,6})?)(?:\/(\d{1,6}(?:[.,]\d{1,6})?)|%)?$/.exec(s);
  if (!parts || /^\d{1,3},\d{3}$/.test(parts[1]!)) return undefined;
  const [a, b] = [parts[1]!, parts[2]].map((v) => (v === undefined ? undefined : Number(v.replace(',', '.'))));
  const v = b === undefined ? a! / 100 : a! / b;
  return Number.isFinite(v) ? v : undefined;
}
export const shareText = (v: number | undefined): string => (v === undefined ? '' : String(Number((v * 100).toPrecision(8))));
export type LightLack = 'cells' | 'value' | 'twice' | 'pair';
type Bad = { line: number; why: LightLack };
/** 줄마다의 칸들. 빈 줄은 뺀다 */
const cellsIn = (text: string, by: RegExp): { line: number; cells: string[] }[] => text.split(/\r?\n/).flatMap((raw, i) => (raw.trim() ? [{ line: i + 1, cells: raw.split(by).map((c) => c.normalize('NFKC').trim()) }] : []));
/** 몫이 둘인 줄들: 이름 | 몫 | 몫 */
function pairsIn<T>(text: string, most: number, make: (name: string, a: number | undefined, b: number | undefined) => T, blank: boolean): T[] | Bad {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const { line, cells } of cellsIn(text, /[|\t]/)) {
    if (cells.length < 2 || cells.length > 3 || !cells[0]) return { line, why: 'cells' };
    const shares = [cells[1]!, cells[2] ?? ''].map((c) => (c && c !== '-' ? (shareSaid(c) ?? NaN) : undefined));
    if (shares.some((v) => v !== undefined && !(v >= 0 && v <= most)) || (!blank && shares.every((v) => v === undefined))) return { line, why: 'value' };
    const key = plain(cells[0]);
    if (seen.has(key)) return { line, why: 'twice' };
    seen.add(key);
    out.push(make(cells[0], shares[0], shares[1]));
  }
  return out;
}
const some = <K extends string>(key: K, v: number | undefined): Partial<Record<K, number>> => (v === undefined ? {} : ({ [key]: v } as Partial<Record<K, number>>));
export const wantsIn = (text: string): LightRow[] | Bad => pairsIn(text, MOST.want, (rooms, light, open): LightRow => ({ rooms, ...some('light', light || undefined), ...some('open', open || undefined) }), true);
export const givenIn = (text: string): LightGiven[] | Bad => pairsIn(text, 1, (what, open, glass): LightGiven => ({ what, ...some('open', open), ...some('glass', glass) }), false);
export function joinedIn(text: string): [string, string][] | Bad {
  const out: [string, string][] = [];
  for (const { line, cells } of cellsIn(text, /[+|\t]/)) {
    if (cells.length !== 2 || cells.some((c) => !wordsOf(c).length)) return { line, why: 'pair' };
    out.push(cells as [string, string]);
  }
  return out;
}
export const wantsText = (rows: readonly LightRow[] | undefined): string => (rows ?? []).map((r) => [r.rooms, shareText(r.light), shareText(r.open)].join(' | ')).join('\n');
export const givenText = (rows: readonly LightGiven[] | undefined): string => (rows ?? []).map((r) => [r.what, shareText(r.open), shareText(r.glass)].join(' | ')).join('\n');
export const joinedText = (rows: LightSet['joined']): string => (rows ?? []).map((r) => r.join(' + ')).join('\n');

/** 이 이름의 방에 걸린 줄의 차례. 없으면 -1 */
export const rowFor = (rows: readonly LightRow[] | undefined, title: string): number => (rows ?? []).findIndex((r) => r.rooms.trim() === '*' || namedIn(r.rooms, title));
/** 글에 그 말이 들었는지. 수로 끝나는 말 뒤에 수가 이어지면 다른 말이다: 「W1」은 「W10」이 아니다 */
function holds(text: string, word: string): boolean {
  const digit = (c: string | undefined): boolean => !!c && c >= '0' && c <= '9';
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) if (!(digit(word.at(-1)) && digit(text[i + word.length])) && !(digit(word[0]) && digit(text[i - 1]))) return true;
  return false;
}
/** 따로 적은 창의 줄: 번호와 태그는 꼭 같고, 타입의 이름에는 그 말이 들었으면 맞는다 */
export function givenFor(rows: readonly LightGiven[] | undefined, { mark, tag, type }: { mark: string; tag: string; type: string }): LightGiven | undefined {
  const [m, t, own] = [plain(mark), plain(tag), plain(type)];
  return rows?.find((r) => r.what.trim() === '*' || wordsOf(r.what).some((w) => w === m || w === t || holds(own, w)));
}

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function lightSetOf(x: unknown): LightSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const real = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : []).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object');
  const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  const rows = list(f.rows).flatMap((r): LightRow[] => (text(r.rooms) ? [{ rooms: text(r.rooms), ...(real(r.light, 1e-9, MOST.want) ? { light: r.light } : {}), ...(real(r.open, 1e-9, MOST.want) ? { open: r.open } : {}) }] : []));
  const given = list(f.given).flatMap((r): LightGiven[] => (text(r.what) && (real(r.open, 0, 1) || real(r.glass, 0, 1)) ? [{ what: text(r.what), ...(real(r.open, 0, 1) ? { open: r.open } : {}), ...(real(r.glass, 0, 1) ? { glass: r.glass } : {}) }] : []));
  const joined = (Array.isArray(f.joined) ? f.joined : []).flatMap((r: unknown): [string, string][] => (Array.isArray(r) && r.length === 2 && r.every((c) => text(c)) ? [[text(r[0]), text(r[1])]] : []));
  const shares = Object.fromEntries(SHARES.flatMap((k) => ((v) => (real(v, 0, 1) ? [[k, v]] : []))(((f.shares ?? {}) as Record<string, unknown>)[k])));
  return {
    ...(rows.length ? { rows } : {}), ...(f.basis === 'frame' || f.basis === 'glass' ? { basis: f.basis } : {}), ...(Object.keys(shares).length ? { shares } : {}), ...(f.doors === true ? { doors: true as const } : {}),
    ...(real(f.roof, 0, MOST.roof) && f.roof !== 1 ? { roof: f.roof } : {}), ...(real(f.low, 1e-6, MOST.low) ? { low: f.low } : {}), ...(text(f.through) ? { through: text(f.through) } : {}), ...(joined.length ? { joined } : {}), ...(given.length ? { given } : {}),
  };
}
export function readLights(): LightSet {
  try {
    return lightSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepLights(of: LightSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
