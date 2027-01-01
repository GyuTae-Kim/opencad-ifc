/**
 * 양중 검토(127차)에 사용자가 넣는 값(순수 — DOM 없음): 무엇을 드는지, 재료마다의 단위 무게, 하나의 무게, 매다는 도구와 후크의 무게, 크레인의 자리, 정격 표, 쌓아 두는 곳, 정격에서 쓸 몫, 후크가 지나야 할 높이. 셈은 liftgauge.ts, 모으는 것은 liftjobs.ts, 표와 그림은 liftsheet.ts, 넣는 칸은 liftdlg.ts.
 *
 * - 앱은 정격도 여유도 단위 무게도 정하지 않는다. 셈에 드는 것이 비었으면 셈하지 않고 무엇이 비었는지 말한다(lacksOf). 매다는 도구와 후크는 없으면 0으로 넣는다
 * - 단위 무게는 「재료에 든 말 | 무게」이고 앞의 줄부터 맞춰 본다. 넣은 줄이 파일에 적힌 밀도에 앞선다. 하나의 무게는 「이름이나 종류에 든 말 | 무게」이고 형상이나 파일에 적힌 것에 앞선다
 * - 정격 표는 「[표의 이름 | 가장 짧은 반경]」 줄 밑에 「반경 | 드는 무게 | 후크가 오르는 높이」를 적는다. 가장 짧은 반경을 비우면 첫 줄의 반경이다. 후크의 높이는 비워도 되고, 크레인이 놓인 바닥에서 잰다
 * - 길이는 미터(피트 파일은 피트), 무게는 톤(파운드), 단위 무게는 kg/m³(lb/ft³)다. 간직하는 것은 m와 kg다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { plain, wordsOf } from './checkbook';
import { num } from './reachbook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.lifts';
/** 정격 표의 줄: 반경(m) · 드는 무게(kg) · 후크가 오르는 높이(m) */
export interface RateRow {
  r: number;
  kg: number;
  high?: number;
}
export interface RateChart {
  name: string;
  /** 가장 짧은 반경. 없으면 첫 줄의 반경 */
  near?: number;
  /** 반경의 차례로 */
  rows: RateRow[];
}
/** 크레인 하나: 도는 가운데의 자리와 놓인 높이(파일의 좌표 m), 쓸 표의 이름들. 표가 없으면 옮겨 놓아 볼 자리다 */
export interface CraneRow {
  name: string;
  x: number;
  y: number;
  z: number;
  charts: string[];
}
/** 쌓아 두는 곳: 한 점이거나 네모(x1 · y1). 높이가 없으면 크레인이 놓인 높이다 */
export interface YardRow {
  name: string;
  x: number;
  y: number;
  x1?: number;
  y1?: number;
}
export interface WeightRow {
  what: string;
  kg: number;
}
export interface LiftSet {
  /** 들 것의 이름 · 형식 · 종류에 든 말, 층의 이름, 공정표의 일, 빼는 말 */
  what?: string;
  floors?: string;
  task?: string;
  leave?: string;
  /** 모듈(IfcElementAssembly)을 통째로 들지 않고 부재마다 든다 */
  apart?: true;
  /** 재료의 단위 무게(kg/m³)와 하나의 무게(kg) */
  stuffs?: WeightRow[];
  each?: WeightRow[];
  /** 후크와 매다는 도구의 무게(kg). 0이어도 넣어야 한다 */
  hook?: number;
  gear?: number;
  /** 정격에서 쓸 몫(0보다 크고 1까지) */
  use?: number;
  cranes?: CraneRow[];
  charts?: RateChart[];
  yards?: YardRow[];
  /** 들어 올리는 자리는 보지 않는다 */
  noYard?: true;
  /** 후크에서 부재의 윗면까지, 부재의 밑이 비울 높이(m), 넘어가야 할 높이(파일의 높이 m) */
  sling?: number;
  clear?: number;
  over?: number;
}
/** 길이와 무게와 단위 무게의 단위 */
export interface LiftUnit {
  long: string;
  m: number;
  heavy: string;
  kg: number;
  dense: string;
  kgm3: number;
}
const LB = 0.45359237;
export const METRIC: LiftUnit = { long: 'm', m: 1, heavy: 't', kg: 1000, dense: 'kg/m³', kgm3: 1 };
export const FEET: LiftUnit = { long: 'ft', m: 0.3048, heavy: 'lb', kg: LB, dense: 'lb/ft³', kgm3: LB / 0.3048 ** 3 };
/** 가장 큰 값: 단위를 잘못 넣은 것을 알아챈다 */
const FAR = 1000;
const HEAVY = 2e7;
const DENSE = 3e4;
const COORD = 1e8;

export type LiftBad = 'cells' | 'name' | 'number' | 'chart' | 'twice' | 'rows';
export type Misread = { line: number; why: LiftBad };
/** 부호가 있는 수: 자릿점인지 소수점인지 모를 쉼표는 받지 않는다 */
const real = (s: string): number => ((t) => (/^[-\u2212]/.test(t) ? 0 - num(t.slice(1)) : num(t)))(s.replace(/^\+/, ''));
const cellsOf = (raw: string): string[] => raw.split(/[|\t]/).map((c) => c.normalize('NFKC').trim());
const linesOf = (text: string): { raw: string; line: number }[] => text.split(/\r?\n/).flatMap((raw, i) => (raw.trim() ? [{ raw, line: i + 1 }] : []));
const empty = (s: string | undefined): boolean => !s || s === '-' || s === '*';

/** 「무엇 | 무게」의 줄들 */
export function weightRows(text: string, unit: number, most = HEAVY): WeightRow[] | Misread {
  const out: WeightRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [what = '', heavy = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !heavy) return { line, why: 'cells' };
    if (!what) return { line, why: 'name' };
    const kg = num(heavy) * unit;
    if (!(kg > 0 && kg <= most)) return { line, why: 'number' };
    if (out.some((r) => plain(r.what) === plain(what))) return { line, why: 'twice' };
    out.push({ what, kg });
  }
  return out;
}
export const stuffRows = (text: string, u: LiftUnit): WeightRow[] | Misread => weightRows(text, u.kgm3, DENSE);

/** 「이름 | X | Y | 놓인 높이 | 표의 이름들」의 줄들 */
export function craneRows(text: string, u: LiftUnit): CraneRow[] | Misread {
  const out: CraneRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', x = '', y = '', z = '', charts = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean)) return { line, why: 'cells' };
    if (!name) return { line, why: 'name' };
    const at = [x, y, z].map((v) => real(v) * u.m);
    if (at.some((v) => !(Math.abs(v) <= COORD))) return { line, why: 'number' };
    if (out.some((r) => plain(r.name) === plain(name))) return { line, why: 'twice' };
    out.push({ name, x: at[0]!, y: at[1]!, z: at[2]!, charts: empty(charts) ? [] : charts.split(/[,;]/).map((s) => s.trim()).filter(Boolean) });
  }
  return out;
}
/** 「이름 | X | Y」나 「이름 | X1 | Y1 | X2 | Y2」의 줄들 */
export function yardRows(text: string, u: LiftUnit): YardRow[] | Misread {
  const out: YardRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', ...at] = cellsOf(raw);
    while (at.length && !at.at(-1)) at.pop();
    if (!name) return { line, why: 'name' };
    if (at.length !== 2 && at.length !== 4) return { line, why: 'cells' };
    const [x, y, p, q] = at.map((v) => real(v) * u.m) as [number, number, number?, number?];
    if ([x, y, p ?? 0, q ?? 0].some((v) => !(Math.abs(v) <= COORD))) return { line, why: 'number' };
    if (out.some((r) => plain(r.name) === plain(name))) return { line, why: 'twice' };
    out.push({ name, ...(p === undefined || q === undefined ? { x, y } : { x: Math.min(x, p), y: Math.min(y, q), x1: Math.max(x, p), y1: Math.max(y, q) }) });
  }
  return out;
}
/** 정격 표들 */
export function chartRows(text: string, u: LiftUnit): RateChart[] | Misread {
  const out: RateChart[] = [];
  let last = 0;
  for (const { raw, line } of linesOf(text)) {
    last = line;
    const head = /^\s*\[(.*)\]\s*$/.exec(raw);
    if (head) {
      const [name = '', near = '', ...rest] = cellsOf(head[1]!);
      if (rest.some(Boolean)) return { line, why: 'cells' };
      if (!name) return { line, why: 'name' };
      if (out.length && !out.at(-1)!.rows.length) return { line, why: 'rows' };
      const r = empty(near) ? undefined : num(near) * u.m;
      if (r !== undefined && !(r >= 0 && r <= FAR)) return { line, why: 'number' };
      if (out.some((c) => plain(c.name) === plain(name))) return { line, why: 'twice' };
      out.push({ name, ...(r === undefined ? {} : { near: r }), rows: [] });
      continue;
    }
    const own = out.at(-1);
    if (!own) return { line, why: 'chart' };
    const [far = '', heavy = '', tall = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !heavy) return { line, why: 'cells' };
    const [r, kg, high] = [num(far) * u.m, num(heavy) * u.kg, empty(tall) ? undefined : num(tall) * u.m];
    if (!(r >= 0 && r <= FAR) || !(kg > 0 && kg <= HEAVY) || (high !== undefined && !(high >= 0 && high <= FAR))) return { line, why: 'number' };
    if (own.rows.some((x) => Math.abs(x.r - r) < 1e-9)) return { line, why: 'twice' };
    own.rows.push({ r, kg, ...(high === undefined ? {} : { high }) });
  }
  if (out.length && !out.at(-1)!.rows.length) return { line: last, why: 'rows' };
  for (const c of out) c.rows.sort((a, b) => a.r - b.r);
  return out;
}
const said = (v: number, unit: number): string => String(Number((v / unit).toFixed(4)));
export const weightText = (rows: readonly WeightRow[] | undefined, unit: number): string => (rows ?? []).map((r) => `${r.what} | ${said(r.kg, unit)}`).join('\n');
export const craneText = (rows: readonly CraneRow[] | undefined, { m }: LiftUnit): string => (rows ?? []).map((r) => [r.name, said(r.x, m), said(r.y, m), said(r.z, m), ...(r.charts.length ? [r.charts.join(', ')] : [])].join(' | ')).join('\n');
export const yardText = (rows: readonly YardRow[] | undefined, { m }: LiftUnit): string => (rows ?? []).map((r) => [r.name, said(r.x, m), said(r.y, m), ...(r.x1 === undefined || r.y1 === undefined ? [] : [said(r.x1, m), said(r.y1, m)])].join(' | ')).join('\n');
export const chartText = (list: readonly RateChart[] | undefined, { m, kg }: LiftUnit): string => (list ?? []).flatMap((c) => [`[${[c.name, ...(c.near === undefined ? [] : [said(c.near, m)])].join(' | ')}]`, ...c.rows.map((r) => [said(r.r, m), said(r.kg, kg), ...(r.high === undefined ? [] : [said(r.high, m)])].join(' | '))]).join('\n');

/** 크레인이 쓸 표들. 이름이 없는 것은 lost에 */
export function chartsFor({ charts = [] }: Pick<LiftSet, 'charts'>, crane: CraneRow): { list: RateChart[]; lost: string[] } {
  const got = crane.charts.map((name) => ({ name, chart: charts.find((c) => plain(c.name) === plain(name)) }));
  return { list: got.flatMap((x) => (x.chart ? [x.chart] : [])), lost: got.flatMap((x) => (x.chart ? [] : [x.name])) };
}
export const LACKS = ['what', 'weight', 'hook', 'gear', 'use', 'charts', 'cranes', 'yards'] as const;
/** 셈에 꼭 드는데 빈 것 */
export type LiftLack = (typeof LACKS)[number];
/** 무엇이 비었는지. 단위 무게는 파일에 적힌 것이 있을 수 있어 여기서 보지 않는다 */
export const lacksOf = (s: LiftSet): LiftLack[] => [
  ...(wordsOf(s.what ?? '').length || s.what?.trim() === '*' ? [] : ['what' as const]),
  ...(s.hook === undefined ? ['hook' as const] : []), ...(s.gear === undefined ? ['gear' as const] : []), ...(s.use === undefined ? ['use' as const] : []),
  ...(s.charts?.length ? [] : ['charts' as const]), ...(s.cranes?.some((c) => chartsFor(s, c).list.length) ? [] : ['cranes' as const]), ...(s.noYard || s.yards?.length ? [] : ['yards' as const]),
];

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function liftSetOf(x: unknown): LiftSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') : []);
  const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
  const within = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
  const rows = (v: unknown, most: number): WeightRow[] => list(v).flatMap((r) => (text(r.what) && within(r.kg, 1e-9, most) ? [{ what: r.what.trim(), kg: r.kg }] : []));
  const spot = (r: Record<string, unknown>): boolean => text(r.name) && within(r.x, -COORD, COORD) && within(r.y, -COORD, COORD);
  const cranes = list(f.cranes).flatMap((r): CraneRow[] => (spot(r) && within(r.z, -COORD, COORD) ? [{ name: (r.name as string).trim(), x: r.x as number, y: r.y as number, z: r.z, charts: Array.isArray(r.charts) ? r.charts.filter(text) : [] }] : []));
  const yards = list(f.yards).flatMap((r): YardRow[] => (spot(r) ? [{ name: (r.name as string).trim(), x: r.x as number, y: r.y as number, ...(within(r.x1, r.x as number, COORD) && within(r.y1, r.y as number, COORD) ? { x1: r.x1, y1: r.y1 } : {}) }] : []));
  const charts = list(f.charts).flatMap((c): RateChart[] => ((own) => (text(c.name) && own.length ? [{ name: c.name.trim(), ...(within(c.near, 0, FAR) ? { near: c.near } : {}), rows: own.sort((a, b) => a.r - b.r) }] : []))(list(c.rows).flatMap((r): RateRow[] => (within(r.r, 0, FAR) && within(r.kg, 1e-9, HEAVY) ? [{ r: r.r, kg: r.kg, ...(within(r.high, 0, FAR) ? { high: r.high } : {}) }] : []))));
  const [stuffs, each] = [rows(f.stuffs, DENSE), rows(f.each, HEAVY)];
  return {
    ...Object.fromEntries((['what', 'floors', 'task', 'leave'] as const).flatMap((k) => (text(f[k]) ? [[k, (f[k] as string).trim()]] : []))),
    ...Object.fromEntries((['apart', 'noYard'] as const).flatMap((k) => (f[k] === true ? [[k, true]] : []))),
    ...(stuffs.length ? { stuffs } : {}), ...(each.length ? { each } : {}), ...(cranes.length ? { cranes } : {}), ...(charts.length ? { charts } : {}), ...(yards.length ? { yards } : {}),
    ...(within(f.hook, 0, HEAVY) ? { hook: f.hook } : {}), ...(within(f.gear, 0, HEAVY) ? { gear: f.gear } : {}), ...(within(f.use, 1e-3, 1) ? { use: f.use } : {}),
    ...(within(f.sling, 0, FAR) ? { sling: f.sling } : {}), ...(within(f.clear, 0, FAR) ? { clear: f.clear } : {}), ...(within(f.over, -COORD, COORD) ? { over: f.over } : {}),
  };
}
export function readLifts(): LiftSet {
  try {
    return liftSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepLifts(of: LiftSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
