/**
 * 터파기와 되메우기(133차)에 사용자가 넣는 값(순수 — DOM 없음): 지금 땅의 높이, 기초 옆의 작업 폭, 흙의 켜와 비탈, 버림과 잡석의 두께, 부풀음과 다짐, 차 한 대의 양, 함께 팔 좁은 흙의 폭, 없는 것으로 볼 것과 건드리지 않을 것, 단면을 자를 선. 모으고 셈하는 것은 digjobs.ts, 도형은 diggauge.ts, 표와 그림은 digsheet.ts, 넣는 칸은 digdlg.ts.
 *
 * - 앱은 이 값들을 정하지 않는다: 땅의 높이 · 작업 폭 · 켜 · 버림과 잡석의 두께가 비었으면 구덩이를 셈하지 않고 무엇이 비었는지 말한다. 곧게 파거나 버림이 없으면 0을 넣는다
 * - 부풀음이나 다짐이나 차 한 대의 양이 비었으면 그것이 드는 값만 내지 않고 말한다. 부풀음은 파서 늘어난 부피 ÷ 제자리의 부피(1.25), 다짐은 다진 부피 ÷ 제자리의 부피(0.9)다
 * - 켜의 줄은 「흙의 이름 | 두께 | 비탈」이고 땅에서부터다. 비탈은 세로 1에 가로(1:0.5면 0.5)다. 맨 밑의 켜만 두께를 비울 수 있다: 바닥까지 그 켜다
 * - 길이는 m(피트 파일은 ft), 차 한 대의 양은 m³(피트 파일은 yd³)로 넣고 m와 m³로 간직한다. 땅의 높이는 층의 높이와 같은 기준이다. 선은 파일의 좌표다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { num } from './reachbook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.digs';
export const DIG_MUST = ['ground', 'work', 'lean', 'gravel'] as const;
const DIG_MAY = ['ext', 'neck', 'swell', 'pack', 'truck'] as const;
export type DigNumber = (typeof DIG_MUST)[number] | (typeof DIG_MAY)[number];
interface SoilRow {
  name: string;
  /** 두께. 맨 밑의 켜는 없어도 된다 */
  thick?: number;
  slope: number;
}
export type DigSet = Partial<Record<DigNumber, number>> & {
  soils?: SoilRow[];
  /** 없는 것으로 볼 것과, 건드리지 않을 것(이웃한 건물)의 말: 클래스 · 이름 · 형식 · 층 */
  skip?: string;
  keep?: string;
  /** 위를 메우지 않을 바닥(경사로 · 선큰)의 말 */
  clear?: string;
  cuts?: [number, number][][];
  /** 물량 내역서에도 적는다 */
  bill?: true;
};
/** 넣을 수 있는 가장 작은 것과 가장 큰 것: 단위를 잘못 넣은 것을 알아챈다 */
export const DIG_RANGE: Readonly<Record<DigNumber, readonly [least: number, most: number]>> = { ground: [-1e4, 1e4], work: [0, 10], lean: [0, 2], gravel: [0, 5], ext: [0, 10], neck: [0, 20], swell: [1, 3], pack: [0.3, 1.5], truck: [0.1, 500] };
/** 비탈의 가장 큰 값(세로 1에 가로) */
const GENTLE = 20;
const COORD = 1e8;

export type DigBad = 'cells' | 'name' | 'number' | 'deep';
export type Misread = { line: number; why: DigBad };
const cellsOf = (raw: string): string[] => raw.split(/[|\t]/).map((c) => c.normalize('NFKC').trim());
const linesOf = (text: string): { raw: string; line: number }[] => text.split(/\r?\n/).flatMap((raw, i) => (raw.trim() ? [{ raw, line: i + 1 }] : []));
const real = (s: string): number => ((t) => (/^[-\u2212]/.test(t) ? 0 - num(t.slice(1)) : num(t)))(s.replace(/^\+/, ''));
/** 비탈 하나: 「0.5」나 「1:0.5」. 세로가 1이 아니어도 나눈다 */
export function slopeIn(s: string): number {
  const [up, out, ...rest] = s.split(/[:\uff1a]/).map((v) => num(v.trim()));
  if (rest.length) return NaN;
  return out === undefined ? up! : up! > 0 ? out / up! : NaN;
}
/** 「흙의 이름 | 두께 | 비탈」의 줄들 */
export function soilRows(text: string, m: number): SoilRow[] | Misread {
  const out: SoilRow[] = [];
  const rows = linesOf(text);
  for (const [i, { raw, line }] of rows.entries()) {
    const [name = '', thick = '', slope = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !slope) return { line, why: 'cells' };
    if (!name) return { line, why: 'name' };
    const bare = !thick || thick === '-';
    if (bare && i < rows.length - 1) return { line, why: 'deep' };
    const [t, s] = [bare ? undefined : num(thick) * m, slopeIn(slope)];
    if ((t !== undefined && !(t > 0 && t <= 1000)) || !(s >= 0 && s <= GENTLE)) return { line, why: 'number' };
    out.push({ name, ...(t === undefined ? {} : { thick: t }), slope: s });
  }
  return out;
}
/** 「X | Y | X | Y …」의 줄들 */
export function cutRows(text: string, m: number): [number, number][][] | Misread {
  const out: [number, number][][] = [];
  for (const { raw, line } of linesOf(text)) {
    const at = cellsOf(raw);
    while (at.length && !at.at(-1)) at.pop();
    if (at.length !== 4) return { line, why: 'cells' };
    const v = at.map((s) => real(s) * m) as [number, number, number, number];
    if (v.some((n) => !(Math.abs(n) <= COORD)) || !(Math.hypot(v[2] - v[0], v[3] - v[1]) > 0.01)) return { line, why: 'number' };
    out.push([[v[0], v[1]], [v[2], v[3]]]);
  }
  return out;
}
const said = (v: number, unit: number): string => String(Number((v / unit).toFixed(4)));
export const soilText = (rows: DigSet['soils'], m: number): string => (rows ?? []).map((r) => [r.name, r.thick === undefined ? '-' : said(r.thick, m), said(r.slope, 1)].join(' | ')).join('\n');
export const cutText = (rows: DigSet['cuts'], m: number): string => (rows ?? []).map((l) => l.flatMap((p) => p.map((v) => said(v, m))).join(' | ')).join('\n');

/** 구덩이를 셈하는 데 비어 있는 것들. 버림이나 잡석이 있으면 기초 밖으로 나온 만큼도 있어야 한다 */
export type DigLack = (typeof DIG_MUST)[number] | 'soils' | 'ext';
export function lacksIn(s: DigSet): DigLack[] {
  return [...DIG_MUST.filter((k) => s[k] === undefined), ...(s.soils?.length ? [] : ['soils' as const]), ...(((s.lean ?? 0) > 0 || (s.gravel ?? 0) > 0) && s.ext === undefined ? ['ext' as const] : [])];
}
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function digSetOf(x: unknown): DigSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const within = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : []).flatMap((r: unknown) => (r && typeof r === 'object' ? [r as Record<string, unknown>] : []));
  const rows = list(f.soils).map((r): SoilRow | null => (typeof r.name === 'string' && r.name.trim() && within(r.slope, 0, GENTLE) && (r.thick === undefined || within(r.thick, 1e-3, 1000)) ? { name: r.name.trim(), ...(r.thick === undefined ? {} : { thick: r.thick as number }), slope: r.slope } : null));
  // 켜 하나가 깨졌으면 나머지의 깊이도 달라진다: 통째로 버린다
  const soils = rows.every((r, i) => r && (r.thick !== undefined || i === rows.length - 1)) ? (rows as SoilRow[]) : [];
  const cuts = (Array.isArray(f.cuts) ? f.cuts : []).filter((l): l is [number, number][] => Array.isArray(l) && l.length === 2 && l.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => within(v, -COORD, COORD))));
  return {
    ...Object.fromEntries([...DIG_MUST, ...DIG_MAY].flatMap((k) => (within(f[k], ...DIG_RANGE[k]) ? [[k, f[k]]] : []))), ...(soils.length ? { soils } : {}),
    ...Object.fromEntries((['skip', 'keep', 'clear'] as const).flatMap((k) => (typeof f[k] === 'string' && f[k].trim() ? [[k, f[k].trim()]] : []))), ...(cuts.length ? { cuts } : {}), ...(f.bill === true ? { bill: true as const } : {}),
  };
}
export function readDigs(): DigSet {
  try {
    return digSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepDigs(of: DigSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
