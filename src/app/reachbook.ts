/**
 * 감지기와 스프링클러가 닿는 범위(122차)에 사용자가 넣는 규칙(순수 — DOM 없음): 무엇이, 어느 방에, 얼마나 닿고, 서로와 벽에서 얼마나 떨어지고, 하나가 얼마를 맡는지. 셈은 reachgauge.ts, 모으는 것은 reachjobs.ts, 표와 그림은 reachsheet.ts, 넣는 칸은 reachdlg.ts.
 *
 * - 앱은 어느 규정의 값도 적지 않는다. 비운 칸은 보지 않고 그렇다고 한다
 * - 한 줄에 「무엇이 | 어느 방에 | 닿는 법 | 값 | 서로의 사이 | 벽까지 | 넓이 | 막는 것」이다. 어느 방에를 비우거나 *로 적으면 모든 방이다. 사이와 벽까지는 「가장 가까운-가장 먼」 꼴이고 한쪽을 비울 수 있다(-7000, 1800-)
 * - 닿는 법: 반지름, 정사각형(값은 한 변), 걷는 거리. 막는 것: 벽(비우면 이것), 보 400(천장에서 그만큼보다 내려온 보와 층진 천장까지), 없음
 * - 말은 다섯 언어의 것을 모두 받는다: 다른 언어로 저장한 CSV도 읽는다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.reaches';
export type ReachWay = 'round' | 'square' | 'walk';
export const WAYS: readonly ReachWay[] = ['round', 'square', 'walk'];
export const WAY_WORDS: Readonly<Record<ReachWay, string>> = { round: '반지름', square: '정사각형', walk: '걷는 거리' };
export type ReachBlock = 'wall' | 'beam' | 'none';
export const BLOCKS: readonly ReachBlock[] = ['wall', 'beam', 'none'];
export const BLOCK_WORDS: Readonly<Record<ReachBlock, string>> = { wall: '벽', beam: '보', none: '없음' };
const WAY_SAYS: Readonly<Record<ReachWay, readonly string[]>> = {
  round: ['반지름', '반경', 'radius', 'r', '半径'],
  square: ['정사각형', '네모', 'square', 'quadrat', '正方形', '方形'],
  walk: ['걷는 거리', '보행거리', 'walking distance', 'walk', 'laufweg', 'gehweg', '歩行距離', '步行距离'],
};
const BLOCK_SAYS: Readonly<Record<ReachBlock, readonly string[]>> = {
  wall: ['벽', 'walls', 'wall', 'wände', 'wand', '壁', '墙'],
  beam: ['보', 'beams', 'beam', 'träger', 'unterzüge', 'unterzug', 'balken', '梁'],
  none: ['없음', 'none', 'nothing', 'nichts', 'keine', 'なし', '无'],
};
/** 가장 가까운 것과 가장 먼 것(m). 비운 쪽은 없다 */
export interface Span {
  near?: number;
  far?: number;
}
export interface ReachRule {
  /** 무엇이: 이름 · 형식 · 종류 · 클래스에 든 말들 */
  what: string;
  /** 어느 방에: 번호와 이름에 든 말들. 빈 글이면 모든 방 */
  rooms: string;
  way: ReachWay;
  /** 반지름 · 정사각형의 한 변 · 걷는 거리(m). 없으면 닿는 것은 보지 않는다 */
  reach?: number;
  apart?: Span;
  wall?: Span;
  /** 하나가 맡는 가장 큰 넓이(m²) */
  area?: number;
  block: ReachBlock;
  /** 보: 천장에서 이보다 내려온 것이 막는다(m) */
  drop?: number;
}
export interface ReachSet {
  rules?: ReachRule[];
  /** 바닥에서 이보다 낮은 벽과 칸막이는 막지 않는다(m). 없으면 LOW */
  low?: number;
}
/** 막지 않는 칸막이의 처음 값(m): 스스로 정했다 */
export const LOW = 1.8;
export type ReachLack = 'cells' | 'what' | 'way' | 'reach' | 'apart' | 'wall' | 'area' | 'block' | 'blank' | 'twice';
/** 가장 긴 값(m)과 가장 큰 넓이(m²): 단위를 잘못 넣은 것을 알아챈다 */
const [FAR, WIDE] = [200, 10_000];
const plain = (s: string): string => s.normalize('NFKC').trim();
const known = <K extends string>(says: Readonly<Record<K, readonly string[]>>, text: string): K | undefined => ((t) => (Object.keys(says) as K[]).find((k) => says[k].includes(t)))(plain(text).toLowerCase().replace(/\s+/g, ' '));
/** 「1,000」은 천인지 1인지 알 수 없어 받지 않는다 */
export const num = (s: string): number => (/^\d{1,3}(,\d{3})+$/.test(s) ? NaN : ((t) => (/^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN))(s.replace(',', '.')));
const blank = (s: string): boolean => !s || s === '*' || s === '-';

/** 「1800-4600」을 두 값으로. 비었으면 없고, 꼴이 아니면 null */
export function spanOf(text: string, unit: number): Span | undefined | null {
  if (blank(text)) return undefined;
  const m = /^([\d.,]*)\s*[-~\u2013]\s*([\d.,]*)$/.exec(text);
  if (!m) return null;
  const [near, far] = [m[1], m[2]].map((s) => (s ? num(s) * unit : undefined));
  if ([near, far].some((v) => v !== undefined && !(v >= 0 && v <= FAR)) || (near !== undefined && far !== undefined && near >= far) || far === 0) return null;
  return near || far ? { ...(near ? { near } : {}), ...(far ? { far } : {}) } : undefined;
}
/** 칸들을 규칙으로. unit은 칸의 길이 단위(m)이고, 넓이는 늘 m²다 */
export function ruleOf(cells: readonly string[], unit: number): ReachRule | ReachLack {
  const [what = '', where = '', how = '', long = '', between = '', side = '', size = '', stop = '', ...more] = cells.map(plain);
  if (more.some(Boolean) || cells.length < 4) return 'cells';
  if (blank(what)) return 'what';
  const way = known(WAY_SAYS, how);
  if (!way) return 'way';
  const reach = blank(long) ? undefined : num(long) * unit;
  if (reach !== undefined && !(reach > 0 && reach <= FAR)) return 'reach';
  const [apart, wall] = [spanOf(between, unit), spanOf(side, unit)];
  if (apart === null) return 'apart';
  if (wall === null) return 'wall';
  const area = blank(size) ? undefined : num(size);
  if (area !== undefined && !(area > 0 && area <= WIDE)) return 'area';
  // 「보 400」: 말과 처음 나오는 수
  const cut = stop.search(/\d/);
  const block = blank(stop) ? 'wall' : known(BLOCK_SAYS, cut < 0 ? stop : stop.slice(0, cut));
  const drop = cut < 0 ? undefined : num(stop.slice(cut)) * unit;
  if (!block || (block === 'beam') !== (drop !== undefined) || (drop !== undefined && !(drop >= 0 && drop <= FAR))) return 'block';
  if (reach === undefined && !apart && !wall && area === undefined) return 'blank';
  return { what, rooms: blank(where) ? '' : where, way, ...(reach === undefined ? {} : { reach }), ...(apart ? { apart } : {}), ...(wall ? { wall } : {}), ...(area === undefined ? {} : { area }), block, ...(drop === undefined ? {} : { drop }) };
}
const same = (a: ReachRule, b: ReachRule): boolean => JSON.stringify(a) === JSON.stringify(b);
/** 넣은 표를 읽는다 */
export function reachRules(rows: readonly (readonly string[])[], unit: number): ReachRule[] | { line: number; why: ReachLack } {
  const out: ReachRule[] = [];
  for (const [i, cells] of rows.entries()) {
    if (!cells.some((c) => c.trim())) continue;
    const r = ruleOf(cells, unit);
    if (typeof r === 'string') return { line: i + 1, why: r };
    if (out.some((o) => same(o, r))) return { line: i + 1, why: 'twice' };
    out.push(r);
  }
  return out;
}
export const rulesIn = (text: string, unit: number): ReturnType<typeof reachRules> => reachRules(text.split(/\r?\n/).map((l) => l.split(/[|\t]/)), unit);
/** 규칙 하나의 칸들: 사이와 벽까지는 두 칸씩(CSV — 1800-4600은 표 프로그램이 날짜로 바꾼다). say는 화면의 말로 옮기는 것 */
export function cellsOf(r: ReachRule, unit: number, say: (ko: string) => string): string[] {
  const n = (v: number | undefined): string => (v === undefined ? '' : String(Number((v / unit).toFixed(3))));
  return [r.what, r.rooms || '*', say(WAY_WORDS[r.way]), n(r.reach), n(r.apart?.near), n(r.apart?.far), n(r.wall?.near), n(r.wall?.far), r.area === undefined ? '' : String(Number(r.area.toFixed(3))), `${say(BLOCK_WORDS[r.block])}${r.drop === undefined ? '' : ` ${n(r.drop)}`}`];
}
/** 두 칸을 한 칸으로 */
const joined = (a = '', b = ''): string => (a.trim() || b.trim() ? `${a.trim()}-${b.trim()}` : '');
export const foldCells = ([what = '', rooms = '', way = '', reach = '', a = '', b = '', c = '', d = '', area = '', block = '', ...more]: readonly string[]): string[] => [what, rooms, way, reach, joined(a, b), joined(c, d), area, block, ...more];
export const rulesText = (rules: readonly ReachRule[] | undefined, unit: number, say: (ko: string) => string): string => (rules ?? []).map((r) => foldCells(cellsOf(r, unit, say)).join(' | ')).join('\n');

const real = (v: unknown, most = FAR): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= most;
const spanIn = (x: unknown): Span | undefined => ((o) => (real(o.near) || real(o.far) ? { ...(real(o.near) ? { near: o.near } : {}), ...(real(o.far) ? { far: o.far } : {}) } : undefined))((x && typeof x === 'object' ? x : {}) as Record<string, unknown>);
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function reachSetOf(x: unknown): ReachSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const rules = (Array.isArray(f.rules) ? f.rules : []).flatMap((r: unknown): ReachRule[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const { what, rooms, way, reach, area, block, drop } = o;
    const [apart, wall] = [spanIn(o.apart), spanIn(o.wall)];
    const beam = block === 'beam';
    if (typeof what !== 'string' || !what.trim() || !WAYS.includes(way as ReachWay) || !BLOCKS.includes(block as ReachBlock) || (beam && !(drop === 0 || real(drop)))) return [];
    if (!real(reach) && !apart && !wall && !real(area, WIDE)) return [];
    return [{ what: what.trim(), rooms: typeof rooms === 'string' ? rooms.trim() : '', way: way as ReachWay, ...(real(reach) ? { reach } : {}), ...(apart ? { apart } : {}), ...(wall ? { wall } : {}), ...(real(area, WIDE) ? { area } : {}), block: block as ReachBlock, ...(beam ? { drop: drop as number } : {}) }];
  });
  return { ...(rules.length ? { rules } : {}), ...(real(f.low, 10) ? { low: f.low } : {}) };
}
export function readReaches(): ReachSet {
  try {
    return reachSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepReaches(of: ReachSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
