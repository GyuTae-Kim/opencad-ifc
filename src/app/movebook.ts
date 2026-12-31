/**
 * 설비를 꺼내 갈 길(123차)에 사용자가 넣는 값(순수 — DOM 없음): 무엇을 어떤 크기로, 사방의 여유, 끄는 높이, 넘을 수 있는 턱과 물매, 문에서 뺄 값, 떼어도 되는 것. 모으고 셈하는 것은 movejobs.ts, 표와 그림은 movesheet.ts, 넣는 칸은 movedlg.ts.
 *
 * - 앱은 여유도 턱도 문에서 뺄 값도 정하지 않는다. 하나라도 비었으면 셈하지 않고 묻는다. 0도 사용자가 0이라고 적어야 한다: 개구부의 폭을 지나는 폭으로, 그려진 크기를 옮길 크기로 보는 것을 앱이 정하지 않는다
 * - 한 줄에 「무엇을 | 길이 | 폭 | 높이」다. 무엇을에는 이름 · 형식 · 종류 · 클래스에 든 말이고(쉼표로 여럿), [고른 것]이면 화면에서 고른 것이다. 크기는 떼어 낼 것을 떼어 낸 옮길 크기이고, 비운 칸은 그려진 것을 두른 가장 작은 네모의 것이다
 * - 떼어도 되는 것도 말로 적는다. 비었으면 무엇을 떼면 나가는지는 보지 않는다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 나갈 문과 타는 엘리베이터와 고른 설비는 파일마다다(walkbook.ts ExitBook)
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.moves';
/** 나갈 문과 엘리베이터, 화면에서 고른 설비를 적어 두는 데 */
export const MOVE_DOORS = 'opencad-ifc.movedoors';
export const MOVE_PICKS = 'opencad-ifc.movepicks';

export interface MoveRule {
  /** 이름에 든 말들. 비었으면 화면에서 고른 것이다 */
  what: string;
  /** 옮길 크기(m). 없으면 그려진 것 */
  long?: number;
  wide?: number;
  high?: number;
}
export interface MoveSet {
  rules?: MoveRule[];
  /** 사방과 위의 여유, 끄는 높이(바퀴판의 높이), 넘을 수 있는 턱(m), 가장 가파른 물매(높이 ÷ 길이), 문의 폭과 높이에서 뺄 값(m) */
  gap?: number;
  lift?: number;
  step?: number;
  slope?: number;
  less?: number;
  drop?: number;
  /** 떼어도 되는 것의 이름에 든 말, 나갈 방의 번호나 이름에 든 말 */
  off?: string;
  rooms?: string;
  /** 문짝과 문틀을 떼어도 됨, 눕히거나 세워도 됨, 두 짝을 다 엶, 가구도 막는 것으로 */
  leaf?: true;
  lay?: true;
  pair?: true;
  furniture?: true;
}
export const MOVE_NEEDS = ['gap', 'lift', 'step', 'slope', 'less', 'drop'] as const;
export type MoveKey = (typeof MOVE_NEEDS)[number];
/** 칸마다의 가장 작은 값과 큰 값(m, 물매는 비) */
export const MOVE_SPAN: Readonly<Record<MoveKey, readonly [number, number]>> = { gap: [0, 1], lift: [0, 1], step: [0, 0.3], slope: [0, 0.35], less: [0, 0.6], drop: [0, 0.6] };
const TICKS = ['leaf', 'lay', 'pair', 'furniture'] as const;
export type MoveTick = (typeof TICKS)[number];
export type MoveLack = 'cells' | 'what' | 'size' | 'twice';
/** 옮길 크기의 가장 작은 값과 큰 값(m) */
const [LEAST, MOST] = [0.05, 30];

/** 「1,000」은 천인지 1인지 알 수 없어 받지 않는다 */
const num = (s: string): number => (/^\d{1,3}(,\d{3})+$/.test(s) ? NaN : ((t) => (/^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN))(s.replace(',', '.')));
function ruleOf(cells: readonly string[], unit: number): MoveRule | MoveLack {
  const [what = '', long = '', wide = '', high = '', ...more] = cells.map((c) => c.normalize('NFKC').trim());
  if (more.some(Boolean)) return 'cells';
  if (!what) return 'what';
  const size = [long, wide, high].map((s) => (!s || s === '*' || s === '-' ? undefined : num(s) * unit));
  if (size.some((v) => v !== undefined && !(v >= LEAST && v <= MOST))) return 'size';
  const [l, w, h] = size;
  return { what: /^\[.*\]$/.test(what) ? '' : what, ...(l === undefined ? {} : { long: l }), ...(w === undefined ? {} : { wide: w }), ...(h === undefined ? {} : { high: h }) };
}
/** 넣은 표를 읽는다. 읽지 못한 줄이 있으면 그 줄(1부터)과 까닭 */
export function moveRules(rows: readonly (readonly string[])[], unit: number): MoveRule[] | { line: number; why: MoveLack } {
  const out: MoveRule[] = [];
  for (const [i, cells] of rows.entries()) {
    if (!cells.some((c) => c.trim())) continue;
    const r = ruleOf(cells, unit);
    if (typeof r === 'string') return { line: i + 1, why: r };
    if (out.some((o) => o.what === r.what)) return { line: i + 1, why: 'twice' };
    out.push(r);
  }
  return out;
}
export const rulesIn = (text: string, unit: number): ReturnType<typeof moveRules> => moveRules(text.split(/\r?\n/).map((l) => l.split(/[|\t]/)), unit);
/** 규칙 하나의 칸들. say는 화면의 말로 옮기는 것 */
export const cellsOf = (r: MoveRule, unit: number, say: (ko: string) => string): string[] => [r.what || `[${say('고른 것')}]`, ...[r.long, r.wide, r.high].map((v) => (v === undefined ? '' : String(Number((v / unit).toFixed(3)))))];
export const rulesText = (rules: readonly MoveRule[] | undefined, unit: number, say: (ko: string) => string): string => (rules ?? []).map((r) => cellsOf(r, unit, say).join(' | ').replace(/( \| )+$/, '')).join('\n');

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function moveSetOf(x: unknown): MoveSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const fits = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
  const rules = (Array.isArray(f.rules) ? f.rules : []).flatMap((r: unknown): MoveRule[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    if (typeof o.what !== 'string') return [];
    return [{ what: o.what.trim(), ...Object.fromEntries(['long', 'wide', 'high'].flatMap((k) => (fits(o[k], LEAST, MOST) ? [[k, o[k]]] : []))) }];
  });
  const words = ['off', 'rooms'].flatMap((k) => ((s) => (typeof s === 'string' && s.trim() ? [[k, s.trim()]] : []))(f[k]));
  return { ...(rules.length ? { rules } : {}), ...Object.fromEntries(MOVE_NEEDS.flatMap((k) => (fits(f[k], ...MOVE_SPAN[k]) ? [[k, f[k]]] : []))), ...Object.fromEntries(words), ...Object.fromEntries(TICKS.flatMap((k) => (f[k] === true ? [[k, true as const]] : []))) };
}
export function readMoves(): MoveSet {
  try {
    return moveSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepMoves(of: MoveSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
