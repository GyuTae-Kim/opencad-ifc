/**
 * 터파기와 되메우기(133차)에 사용자가 넣는 값(순수 — DOM 없음): 지금 땅의 높이, 기초 옆의 작업 폭, 흙의 켜와 비탈, 버림과 잡석의 두께, 부풀음과 다짐, 차 한 대의 양, 함께 팔 좁은 흙의 폭, 없는 것으로 볼 것과 건드리지 않을 것, 단면을 자를 선. 모으고 셈하는 것은 digjobs.ts, 도형은 diggauge.ts, 표와 그림은 digsheet.ts, 넣는 칸은 digdlg.ts.
 *
 * - 앱은 이 값들을 정하지 않는다: 땅의 높이 · 작업 폭 · 켜 · 버림과 잡석의 두께가 비었으면 구덩이를 셈하지 않고 무엇이 비었는지 말한다. 곧게 파거나 버림이 없으면 0을 넣는다
 * - 부풀음이나 다짐이나 차 한 대의 양이 비었으면 그것이 드는 값만 내지 않고 말한다. 부풀음은 파서 늘어난 부피 ÷ 제자리의 부피(1.25), 다짐은 다진 부피 ÷ 제자리의 부피(0.9)다
 * - 켜의 줄은 「흙의 이름 | 두께 | 비탈」이고 땅에서부터다. 비탈은 세로 1에 가로(1:0.5면 0.5)다. 맨 밑의 켜만 두께를 비울 수 있다: 바닥까지 그 켜다
 * - 길이는 m(피트 파일은 ft), 차 한 대의 양은 m³(피트 파일은 yd³)로 넣고 m와 m³로 간직한다. 땅의 높이는 층의 높이와 같은 기준이다. 선과 점은 파일의 좌표다
 * - 기운 땅(134차): 지금 땅은 점의 줄 「X | Y | 높이」나, 모형의 지형을 고르는 말이나, 높이 하나다. 점이 있으면 점, 없고 말이 있으면 지형이다
 * - 땅고르기(134차): 계획 땅은 구역의 줄 「이름 | 높이 | X | Y | X | Y | X | Y …」이고 구역마다 높이 하나다. 점을 적지 않은 구역은 대지의 둘레에서 다른 구역을 뺀 나머지다.
 *   깎은 비탈과 돋운 비탈과 겉흙의 두께가 비었으면 땅고르기를 셈하지 않는다: 곧게 세우거나 걷지 않으면 0을 넣는다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { num } from './reachbook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.digs';
export const DIG_MUST = ['ground', 'work', 'lean', 'gravel'] as const;
/** 땅고르기에 있어야 하는 수 */
export const GRADE_MUST = ['shave', 'bank', 'strip'] as const;
const DIG_MAY = ['ext', 'neck', 'swell', 'pack', 'truck', ...GRADE_MUST, 'grid'] as const;
export type DigNumber = (typeof DIG_MUST)[number] | (typeof DIG_MAY)[number];
interface SoilRow {
  name: string;
  /** 두께. 맨 밑의 켜는 없어도 된다 */
  thick?: number;
  slope: number;
}
/** 계획 땅의 구역: 둘레가 없으면 대지의 나머지다 */
export interface ZoneRow {
  name: string;
  z: number;
  ring?: [number, number][];
}
export type DigSet = Partial<Record<DigNumber, number>> & {
  soils?: SoilRow[];
  /** 지금 땅의 점과 높이, 지형으로 볼 것의 말 */
  spots?: [number, number, number][];
  terrain?: string;
  /** 계획 땅과 대지의 둘레 */
  zones?: ZoneRow[];
  plot?: [number, number][];
  /** 땅고르기와 구덩이 가운데 먼저 하는 것(135차). 없으면 저마다 지금 땅에서 센다 */
  first?: 'grade' | 'pit';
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
export const DIG_RANGE: Readonly<Record<DigNumber, readonly [least: number, most: number]>> = { ground: [-1e4, 1e4], work: [0, 10], lean: [0, 2], gravel: [0, 5], ext: [0, 10], neck: [0, 20], swell: [1, 3], pack: [0.3, 1.5], truck: [0.1, 500], shave: [0, 20], bank: [0, 20], strip: [0, 5], grid: [0.1, 1000] };
/** 비탈의 가장 큰 값(세로 1에 가로) */
const GENTLE = 20;
const COORD = 1e8;

export type DigBad = 'cells' | 'name' | 'number' | 'deep' | 'twice' | 'few' | 'cross';
export type Misread = { line: number; why: DigBad };
export const cellsOf = (raw: string): string[] => raw.split(/[|\t]/).map((c) => c.normalize('NFKC').trim());
export const linesOf = (text: string): { raw: string; line: number }[] => text.split(/\r?\n/).flatMap((raw, i) => (raw.trim() ? [{ raw, line: i + 1 }] : []));
export const real = (s: string): number => ((t) => (/^[-\u2212]/.test(t) ? 0 - num(t.slice(1)) : num(t)))(s.replace(/^\+/, ''));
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
/** 둘레가 저를 가로지르거나 넓이가 없는지 */
function tangled(p: readonly [number, number][]): boolean {
  const n = p.length;
  const side = (a: readonly number[], b: readonly number[], c: readonly number[]): number => (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const [a, b, c, d] = [p[i]!, p[(i + 1) % n]!, p[j]!, p[(j + 1) % n]!];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return Math.abs(p.reduce((s, a, i) => ((b) => s + (a[0] - p[0]![0]) * (b[1] - p[0]![1]) - (b[0] - p[0]![0]) * (a[1] - p[0]![1]))(p[(i + 1) % n]!), 0)) < 0.02;
}
/** 점의 줄의 칸들: |나 탭이 없으면 쌍반점이나 빈칸이나 쉼표로 나눈다(측량한 점의 목록을 그대로 붙인다). 소수점을 쉼표로 적은 줄은 빈칸이나 쌍반점으로 나뉘었을 때만 안다 */
const pointCells = (raw: string): string[] => {
  const cells = cellsOf(raw);
  if (cells.length > 1) return cells;
  const text = raw.normalize('NFKC').trim();
  const words = text.split(/\s+/);
  return (text.includes(';') ? text.split(';') : words.length > 1 && !words.some((w) => w.endsWith(',')) ? words : text.split(',')).map((c) => c.trim());
};
const inFile = (v: readonly number[]): boolean => v.every((n) => Math.abs(n) <= COORD);
/** 「X | Y | 높이」의 줄들. 맨 앞에 점의 이름을 더 적어도 된다 */
export function spotRows(text: string, m: number): [number, number, number][] | Misread {
  const out: [number, number, number][] = [];
  const lines: number[] = [];
  const at = new Map<string, number>();
  for (const { raw, line } of linesOf(text)) {
    const cells = pointCells(raw);
    while (cells.length && !cells.at(-1)) cells.pop();
    if (cells.length < 3 || cells.length > 4) return { line, why: 'cells' };
    const v = cells.slice(-3).map((s) => real(s) * m) as [number, number, number];
    if (!inFile(v) || Math.abs(v[2]) > 1e4) return { line, why: 'number' };
    // 1 mm 안의 같은 자리에 높이가 둘이면 어느 것인지 모른다
    const key = `${Math.round(v[0] * 1e3)},${Math.round(v[1] * 1e3)}`;
    const was = at.get(key);
    if (was !== undefined && Math.abs(out[was]![2] - v[2]) > 1e-3) return { line, why: 'twice' };
    if (was !== undefined) continue;
    at.set(key, out.length);
    out.push(v);
    lines.push(line);
  }
  return out.length && out.length < 3 ? { line: lines.at(-1)!, why: 'few' } : out;
}
/** 「X | Y」의 줄들: 대지의 둘레를 도는 차례 */
export function plotRows(text: string, m: number): [number, number][] | Misread {
  const out: [number, number][] = [];
  let last = 1;
  for (const { raw, line } of linesOf(text)) {
    const cells = pointCells(raw);
    while (cells.length && !cells.at(-1)) cells.pop();
    if (cells.length < 2 || cells.length > 3) return { line, why: 'cells' };
    const v = cells.slice(-2).map((s) => real(s) * m) as [number, number];
    if (!inFile(v)) return { line, why: 'number' };
    last = line;
    out.push(v);
  }
  const [a, b] = [out[0], out.at(-1)];
  // 처음 점으로 되돌아와 닫은 것
  if (out.length > 3 && a![0] === b![0] && a![1] === b![1]) out.pop();
  if (!out.length) return out;
  return out.length < 3 ? { line: last, why: 'few' } : tangled(out) ? { line: last, why: 'cross' } : out;
}
/** 「구역의 이름 | 높이 | X | Y | X | Y | X | Y …」의 줄들. 점이 없는 것은 하나까지 */
export function zoneRows(text: string, m: number): ZoneRow[] | Misread {
  const out: ZoneRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', high = '', ...rest] = cellsOf(raw);
    while (rest.length && !rest.at(-1)) rest.pop();
    if (!high || rest.length % 2) return { line, why: 'cells' };
    if (!name) return { line, why: 'name' };
    const z = real(high) * m;
    const v = rest.map((s) => real(s) * m);
    if (!(Math.abs(z) <= 1e4) || !inFile(v)) return { line, why: 'number' };
    const ring = Array.from({ length: v.length / 2 }, (_, i): [number, number] => [v[i * 2]!, v[i * 2 + 1]!]);
    if (ring.length > 3 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]) ring.pop();
    if (ring.length && ring.length < 3) return { line, why: 'few' };
    if (ring.length && tangled(ring)) return { line, why: 'cross' };
    if (out.some((r) => r.name === name || (!ring.length && !r.ring))) return { line, why: 'twice' };
    out.push({ name, z, ...(ring.length ? { ring } : {}) });
  }
  return out;
}
const said = (v: number, unit: number): string => String(Number((v / unit).toFixed(4)));
export const spotText = (rows: DigSet['spots'], m: number): string => (rows ?? []).map((p) => p.map((v) => said(v, m)).join(' | ')).join('\n');
export const plotText = (rows: DigSet['plot'], m: number): string => (rows ?? []).map((p) => p.map((v) => said(v, m)).join(' | ')).join('\n');
export const zoneText = (rows: DigSet['zones'], m: number): string => (rows ?? []).map((r) => [r.name, said(r.z, m), ...(r.ring ?? []).flatMap((p) => p.map((v) => said(v, m)))].join(' | ')).join('\n');
export const soilText = (rows: DigSet['soils'], m: number): string => (rows ?? []).map((r) => [r.name, r.thick === undefined ? '-' : said(r.thick, m), said(r.slope, 1)].join(' | ')).join('\n');
export const cutText = (rows: DigSet['cuts'], m: number): string => (rows ?? []).map((l) => l.flatMap((p) => p.map((v) => said(v, m))).join(' | ')).join('\n');

/** 지금 땅을 무엇으로 아는지. 모르면 null */
export const landBy = (s: DigSet): 'spots' | 'terrain' | 'one' | null => (s.spots?.length ? 'spots' : s.terrain ? 'terrain' : s.ground === undefined ? null : 'one');
/** 구덩이를 셈하는 데 비어 있는 것들. 버림이나 잡석이 있으면 기초 밖으로 나온 만큼도 있어야 한다 */
export type DigLack = (typeof DIG_MUST)[number] | 'soils' | 'ext' | (typeof GRADE_MUST)[number] | 'zones' | 'plot';
/** 땅고르기를 묻는지: 계획 땅이나 그것에만 드는 값을 넣었다 */
export const grading = (s: DigSet): boolean => !!s.zones?.length || GRADE_MUST.some((k) => s[k] !== undefined);
/** 땅고르기를 셈하는 데 비어 있는 것들 */
export const gradeLacks = (s: DigSet): DigLack[] => [...(landBy(s) ? [] : ['ground' as const]), ...(s.zones?.length ? [] : ['zones' as const]), ...GRADE_MUST.filter((k) => s[k] === undefined)];
export function lacksIn(s: DigSet): DigLack[] {
  return [...DIG_MUST.filter((k) => s[k] === undefined && !(k === 'ground' && landBy(s))), ...(s.soils?.length ? [] : ['soils' as const]), ...(((s.lean ?? 0) > 0 || (s.gravel ?? 0) > 0) && s.ext === undefined ? ['ext' as const] : [])];
}
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function digSetOf(x: unknown): DigSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const within = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : []).flatMap((r: unknown) => (r && typeof r === 'object' ? [r as Record<string, unknown>] : []));
  const rows = list(f.soils).map((r): SoilRow | null => (typeof r.name === 'string' && r.name.trim() && within(r.slope, 0, GENTLE) && (r.thick === undefined || within(r.thick, 1e-3, 1000)) ? { name: r.name.trim(), ...(r.thick === undefined ? {} : { thick: r.thick as number }), slope: r.slope } : null));
  // 켜 하나가 깨졌으면 나머지의 깊이도 달라진다: 통째로 버린다
  const soils = rows.every((r, i) => r && (r.thick !== undefined || i === rows.length - 1)) ? (rows as SoilRow[]) : [];
  const pair = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((v) => within(v, -COORD, COORD));
  const ring = (v: unknown): [number, number][] | undefined => (Array.isArray(v) && v.length > 2 && v.every(pair) && !tangled(v) ? v : undefined);
  const spots = (Array.isArray(f.spots) ? f.spots : []).filter((p): p is [number, number, number] => Array.isArray(p) && p.length === 3 && p.every((v, i) => (i < 2 ? within(v, -COORD, COORD) : within(v, -1e4, 1e4))));
  // 구역 하나가 깨졌으면 나머지의 자리도 달라진다(점이 없는 구역은 남은 데다): 통째로 버린다
  const zones = list(f.zones).map((r): ZoneRow | null => (typeof r.name === 'string' && r.name.trim() && within(r.z, -1e4, 1e4) && (r.ring === undefined || ring(r.ring)) ? { name: r.name.trim(), z: r.z, ...(r.ring === undefined ? {} : { ring: ring(r.ring)! }) } : null));
  const cuts = (Array.isArray(f.cuts) ? f.cuts : []).filter((l): l is [number, number][] => Array.isArray(l) && l.length === 2 && l.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => within(v, -COORD, COORD))));
  return {
    ...Object.fromEntries([...DIG_MUST, ...DIG_MAY].flatMap((k) => (within(f[k], ...DIG_RANGE[k]) ? [[k, f[k]]] : []))), ...(soils.length ? { soils } : {}), ...(spots.length > 2 ? { spots } : {}), ...(zones.length && zones.every((z) => z) ? { zones: zones as ZoneRow[] } : {}), ...((r) => (r ? { plot: r } : {}))(ring(f.plot)),
    ...Object.fromEntries((['terrain', 'skip', 'keep', 'clear'] as const).flatMap((k) => (typeof f[k] === 'string' && f[k].trim() ? [[k, f[k].trim()]] : []))), ...(cuts.length ? { cuts } : {}), ...(f.first === 'grade' || f.first === 'pit' ? { first: f.first } : {}), ...(f.bill === true ? { bill: true as const } : {}),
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
