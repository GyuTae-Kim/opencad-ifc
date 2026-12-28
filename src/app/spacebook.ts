/**
 * 설비와 기구 앞에 비워 둘 자리(121차)에 사용자가 넣는 규칙(순수 — DOM 없음): 무엇에, 어느 쪽에, 깊이 · 폭 · 바닥에서의 높이. 셈은 spacegauge.ts, 모으는 것은 spacejobs.ts, 표와 그림은 spacesheet.ts, 넣는 칸은 spacedlg.ts.
 *
 * - 앱은 어느 규정의 치수도 적지 않는다. 규칙이 없으면 아무것도 보지 않고 그렇다고 한다
 * - 한 줄에 「무엇에 | 쪽 | 깊이 | 폭 | 높이」다. 무엇에는 클래스 · 종류 · 형식 · 이름에 든 말이고(쉼표로 여럿), [고른 것]이면 화면에서 고른 것이다. 폭을 비우거나 *로 적으면 기구의 폭, 높이는 바닥에서 「0-2000」 꼴이고 비우면 기구의 위까지다. 위와 아래의 줄에는 높이가 없다
 * - 쪽의 말은 다섯 언어의 것을 모두 받는다: 다른 언어로 저장한 CSV도 읽는다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 고른 것과 사람이 고른 앞은 파일마다다(walkbook.ts ExitBook)
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.spaces';
/** 고른 것과, 옆마다 앞으로 고른 것을 적어 두는 데 */
export const SPACE_PICKS = 'opencad-ifc.spacepicks';
export const FRONTS = [0, 1, 2, 3].map((k) => `opencad-ifc.fronts.${k}`);

export type SpaceSide = 'front' | 'sides' | 'back' | 'top' | 'bottom';
export const SIDES: readonly SpaceSide[] = ['front', 'sides', 'back', 'top', 'bottom'];
export const SIDE_WORDS: Readonly<Record<SpaceSide, string>> = { front: '앞', sides: '양옆', back: '뒤', top: '위', bottom: '아래' };
const SAYS: Readonly<Record<SpaceSide, readonly string[]>> = {
  front: ['앞', 'front', 'vorne', '前', '前面', '正面'],
  sides: ['양옆', 'sides', 'side', 'seiten', 'seitlich', '両側', '两侧', '側面', '侧面'],
  back: ['뒤', 'back', 'rear', 'hinten', '後ろ', '後', '后', '后面', '背面'],
  top: ['위', 'top', 'above', 'oben', '上', '上面'],
  bottom: ['아래', 'bottom', 'below', 'unten', '下', '下面'],
};
export interface SpaceRule {
  /** 무엇에: 이름에 든 말들. 비었으면 고른 것이다 */
  what: string;
  side: SpaceSide;
  /** m. wide가 없으면 기구의 폭이고, 높이가 없으면 바닥에서 기구의 위까지다 */
  deep: number;
  wide?: number;
  high?: [number, number];
}
export type SpaceAxis = '+x' | '-x' | '+y' | '-y';
export const AXES: readonly SpaceAxis[] = ['-y', '+y', '+x', '-x'];
export interface SpaceSet {
  rules?: SpaceRule[];
  /** 배치 축에서 앞이 되는 쪽. 없으면 같은 형식의 다른 것에서 배운다 */
  axis?: SpaceAxis;
  /** 막는 것으로 보지 않을 것의 이름에 든 말 */
  skip?: string;
  /** 닫힌 문짝은 막는 것으로 보지 않는다 */
  shut?: true;
  /** 두 기구의 빈 자리끼리 겹치는 것도 말한다 */
  pairs?: true;
}
export type RuleLack = 'cells' | 'what' | 'side' | 'deep' | 'wide' | 'high' | 'twice';
/** 가장 깊은 것과 가장 높은 것(m): 단위를 잘못 넣은 것을 알아챈다 */
const FAR = 20;
const plain = (s: string): string => s.normalize('NFKC').trim();
export const sideOf = (text: string): SpaceSide | undefined => ((t) => SIDES.find((s) => SAYS[s].includes(t)))(plain(text).toLowerCase().replace(/^옆$/, '양옆'));
/** 「1,000」은 천인지 1인지 알 수 없어 받지 않는다 */
const num = (s: string): number => (/^-?\d{1,3}(,\d{3})+$/.test(s) ? NaN : ((t) => (/^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN))(s.replace(',', '.')));

/** 칸들을 규칙으로. unit은 칸의 길이 단위(m) */
export function ruleOf(cells: readonly string[], unit: number): SpaceRule | RuleLack {
  const [what = '', way = '', far = '', broad = '', tall = '', ...more] = cells.map(plain);
  if (more.some(Boolean) || !far) return 'cells';
  if (!what) return 'what';
  const side = sideOf(way);
  if (!side) return 'side';
  const deep = num(far) * unit;
  if (!(deep > 0 && deep <= FAR)) return 'deep';
  const wide = !broad || broad === '*' ? undefined : num(broad) * unit;
  if (wide !== undefined && !(wide > 0 && wide <= FAR)) return 'wide';
  const flat = side === 'top' || side === 'bottom';
  const m = /^(-?[\d.,]+)\s*[-~\u2013]\s*([\d.,]+)$/.exec(tall);
  const high = !tall || tall === '*' ? undefined : m ? ([num(m[1]!) * unit, num(m[2]!) * unit] as [number, number]) : null;
  if (high === null || (high && (flat || !(high[0] >= 0 && high[1] > high[0] && high[1] <= FAR)))) return 'high';
  return { what: /^\[.*\]$/.test(what) ? '' : what, side, deep, ...(wide === undefined ? {} : { wide }), ...(high ? { high } : {}) };
}
const same = (a: SpaceRule, b: SpaceRule): boolean => JSON.stringify(a) === JSON.stringify(b);
/** 넣은 표를 읽는다 */
export function spaceRules(rows: readonly (readonly string[])[], unit: number): SpaceRule[] | { line: number; why: RuleLack } {
  const out: SpaceRule[] = [];
  for (const [i, cells] of rows.entries()) {
    if (!cells.some((c) => c.trim())) continue;
    const r = ruleOf(cells, unit);
    if (typeof r === 'string') return { line: i + 1, why: r };
    if (out.some((o) => same(o, r))) return { line: i + 1, why: 'twice' };
    out.push(r);
  }
  return out;
}
export const rulesIn = (text: string, unit: number): ReturnType<typeof spaceRules> => spaceRules(text.split(/\r?\n/).map((l) => l.split(/[|\t]/)), unit);
/** 규칙 하나의 칸들. say는 화면의 말로 옮기는 것 */
export function cellsOf(r: SpaceRule, unit: number, say: (ko: string) => string): string[] {
  const n = (v: number): string => String(Number((v / unit).toFixed(3)));
  return [r.what || `[${say('고른 것')}]`, say(SIDE_WORDS[r.side]), n(r.deep), r.wide === undefined ? '' : n(r.wide), r.high ? `${n(r.high[0])}-${n(r.high[1])}` : ''];
}
export const rulesText = (rules: readonly SpaceRule[] | undefined, unit: number, say: (ko: string) => string): string => (rules ?? []).map((r) => cellsOf(r, unit, say).join(' | ').replace(/( \| )+$/, '')).join('\n');

const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function spaceSetOf(x: unknown): SpaceSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const rules = (Array.isArray(f.rules) ? f.rules : []).flatMap((r: unknown): SpaceRule[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const { what, side, deep, wide, high } = o;
    if (typeof what !== 'string' || !SIDES.includes(side as SpaceSide) || !real(deep) || !(deep > 0 && deep <= FAR)) return [];
    const tall = Array.isArray(high) && high.length === 2 && high.every(real) && high[0] >= 0 && high[1] > high[0] ? (high as [number, number]) : undefined;
    return [{ what: what.trim(), side: side as SpaceSide, deep, ...(real(wide) && wide > 0 && wide <= FAR ? { wide } : {}), ...(tall ? { high: [tall[0], tall[1]] } : {}) }];
  });
  const skip = typeof f.skip === 'string' ? f.skip.trim() : '';
  return { ...(rules.length ? { rules } : {}), ...(AXES.includes(f.axis as SpaceAxis) ? { axis: f.axis as SpaceAxis } : {}), ...(skip ? { skip } : {}), ...(f.shut === true ? { shut: true as const } : {}), ...(f.pairs === true ? { pairs: true as const } : {}) };
}
export function readSpaces(): SpaceSet {
  try {
    return spaceSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepSpaces(of: SpaceSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
