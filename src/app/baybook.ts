/**
 * 주차 칸마다 댈 수 있는지(136차)에 사용자가 넣는 값(순수 — DOM 없음): 어느 방이 칸인지, 손으로 놓은 칸의 줄, 문을 열 폭, 핸들을 돌리는 동안 가는 거리, 몇 번까지. 차의 크기와 둘 틈은 차의 길(135차 — drivebook.ts)의 것을 그대로 쓴다
 *
 * - 앱은 칸을 지어 내지 않고, 칸의 크기도 문을 열 폭도 정하지 않는다. 비었으면 셈하지 않고 무엇이 비었는지 말한다
 * - 핸들을 끝까지 돌리는 동안 가는 거리: 0이면 서서 돌리는 것으로 본다. 서서 돌린다고 볼지는 사람이 정한다
 * - 손으로 놓는 줄은 한 줄에 「이름 | 층 | X | Y | 줄의 각 | 폭 | 길이 | 수 | 사이 | 칸의 각」이다. X와 Y는 첫 칸이 시작하는 데이고, 줄이 가는 쪽을 보고 왼쪽에 칸이, 오른쪽에 차로가 있다. 사이를 비우면 칸을 붙여 놓고, 칸의 각을 비우면 직각이다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { cellsOf, linesOf, real } from './digbook';
import { DRIVE_MUST, type DriveLack, type DriveSet, drivesLack } from './drivebook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.bays';
/** 손으로 놓은 칸의 줄. 길이는 m, 각은 도 */
export interface BayRow {
  name: string;
  /** 층의 이름이나 높이를 적은 그대로. 높이면 z(파일의 좌표, m) */
  floor: string;
  z?: number;
  x: number;
  y: number;
  /** 줄이 가는 쪽(x축에서 반시계) */
  way: number;
  wide: number;
  long: number;
  count: number;
  /** 칸마다 시작하는 데의 사이. 없으면 붙인다 */
  step?: number;
  /** 줄과 칸의 긴 쪽 사이의 각. 없으면 90 */
  lean?: number;
}
export interface BaySet {
  /** 칸으로 볼 방의 이름에 든 말(정해진 형이 PARKING인 방은 늘 본다) */
  words?: string;
  rows?: BayRow[];
  door?: number;
  wind?: number;
  moves?: 1 | 2 | 3;
  nose?: true;
  /** 다른 칸이 비었다고 본다 */
  empty?: true;
}
export const BAY_MUST = ['door', 'wind'] as const;
export type BayNumber = (typeof BAY_MUST)[number];
export const BAY_RANGE: Readonly<Record<BayNumber, readonly [least: number, most: number]>> = { door: [0, 1.5], wind: [0, 20] };
export const MOVES = 2;
export type BayLack = Exclude<DriveLack, 'routes'> | BayNumber;
/** 셈하는 데 비어 있는 것들 */
export const baysLack = (s: BaySet, car: DriveSet): BayLack[] => [...drivesLack(car).filter((k): k is Exclude<DriveLack, 'routes'> => k !== 'routes'), ...BAY_MUST.filter((k) => s[k] === undefined)];
export const hasCar = (s: DriveSet): boolean => DRIVE_MUST.some((k) => s[k] !== undefined);

export type BayBad = 'cells' | 'name' | 'number' | 'twice' | 'size' | 'count' | 'lean';
export interface BayMiss {
  line: number;
  why: BayBad;
}
const FAR = 1e8;
/** 한 줄에 놓을 수 있는 칸의 수: 적다가 0을 더 붙인 것을 알아보려는 것이다 */
const MANY = 9999;
const fits = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
function sound(r: BayRow): BayBad | null {
  if (!fits(r.x, 0 - FAR, FAR) || !fits(r.y, 0 - FAR, FAR) || !fits(r.way, -720, 720)) return 'number';
  if (!fits(r.wide, 0.5, 30) || !fits(r.long, 0.5, 60) || (r.step !== undefined && !fits(r.step, 0.1, 1000))) return 'size';
  if (!Number.isInteger(r.count) || !fits(r.count, 1, MANY)) return 'count';
  return r.lean !== undefined && !fits(r.lean, 30, 150) ? 'lean' : null;
}
/** 「이름 | 층 | X | Y | 줄의 각 | 폭 | 길이 | 수 | 사이 | 칸의 각」의 줄들 */
export function bayRows(text: string, m: number): BayRow[] | BayMiss {
  const out: BayRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', floor = '', ...rest] = cellsOf(raw);
    while (rest.length && !rest.at(-1)) rest.pop();
    if (!name || !floor) return { line, why: 'name' };
    if (rest.length < 6 || rest.length > 8) return { line, why: 'cells' };
    const [x, y, way, wide, long, count, step, lean] = rest.map((s) => (s ? real(s) : undefined));
    const z = real(floor) * m;
    const row: BayRow = { name, floor, ...(Math.abs(z) <= 1e4 ? { z } : {}), x: (x ?? NaN) * m, y: (y ?? NaN) * m, way: way ?? NaN, wide: (wide ?? NaN) * m, long: (long ?? NaN) * m, count: count ?? NaN, ...(step === undefined ? {} : { step: step * m }), ...(lean === undefined || lean === 90 ? {} : { lean }) };
    const why = sound(row);
    if (why) return { line, why };
    if (out.some((r) => r.name === name)) return { line, why: 'twice' };
    out.push(row);
  }
  return out;
}
const said = (v: number, unit: number): string => String(Number((v / unit).toFixed(4)));
export const bayText = (rows: BaySet['rows'], m: number): string =>
  (rows ?? []).map((r) => [r.name, r.z === undefined ? r.floor : said(r.z, m), said(r.x, m), said(r.y, m), said(r.way, 1), said(r.wide, m), said(r.long, m), String(r.count), ...(r.step === undefined && r.lean === undefined ? [] : [r.step === undefined ? '' : said(r.step, m)]), ...(r.lean === undefined ? [] : [said(r.lean, 1)])].join(' | ')).join('\n');

/** 줄의 칸마다의 네모: 가운데, 긴 쪽(차로에서 멀어지는 쪽)의 단위 벡터 */
export function bayBoxes({ x, y, way, wide, long, count, step, lean = 90 }: BayRow): { mid: [number, number]; into: [number, number] }[] {
  const [a, b] = [(way * Math.PI) / 180, (lean * Math.PI) / 180];
  const [u, v] = [[Math.cos(a), Math.sin(a)], [0 - Math.sin(a), Math.cos(a)]] as const;
  // 줄의 좌표(가는 쪽, 왼쪽)에서: 긴 쪽은 (cos, sin), 폭은 그 오른쪽 (sin, −cos). 앞의 두 귀 가운데 낮은 쪽이 줄에 닿는다
  const [c, s] = [Math.cos(b), Math.sin(b)];
  const lift = Math.max(0, wide * c);
  const pace = step ?? wide / s;
  return Array.from({ length: count }, (_, i) => {
    const [p, q] = [i * pace + (wide * s) / 2 + (long * c) / 2, lift - (wide * c) / 2 + (long * s) / 2];
    return { mid: [x + u[0] * p + v[0] * q, y + u[1] * p + v[1] * q], into: [u[0] * c + v[0] * s, u[1] * c + v[1] * s] };
  });
}

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function baySetOf(x: unknown): BaySet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const rows = (Array.isArray(f.rows) ? f.rows : []).flatMap((r: unknown): BayRow[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    if (typeof o.name !== 'string' || !o.name.trim() || typeof o.floor !== 'string' || !o.floor.trim()) return [];
    const row = { name: o.name.trim(), floor: o.floor.trim(), ...(fits(o.z, -1e4, 1e4) ? { z: o.z } : {}), x: o.x, y: o.y, way: o.way, wide: o.wide, long: o.long, count: o.count, ...(o.step === undefined ? {} : { step: o.step }), ...(o.lean === undefined ? {} : { lean: o.lean }) } as BayRow;
    return sound(row) ? [] : [row];
  });
  return {
    ...(typeof f.words === 'string' && f.words.trim() ? { words: f.words.trim() } : {}), ...(rows.length ? { rows: rows.filter((r, i) => rows.findIndex((o) => o.name === r.name) === i) } : {}),
    ...Object.fromEntries(BAY_MUST.flatMap((k) => (fits(f[k], ...BAY_RANGE[k]) ? [[k, f[k]]] : []))), ...(f.moves === 1 || f.moves === 2 || f.moves === 3 ? { moves: f.moves } : {}), ...(f.nose === true ? { nose: true as const } : {}), ...(f.empty === true ? { empty: true as const } : {}),
  };
}
export function readBays(): BaySet {
  try {
    return baySetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepBays(of: BaySet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
