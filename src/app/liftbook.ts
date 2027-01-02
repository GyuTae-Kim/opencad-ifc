/**
 * 양중 검토(127차)에 사용자가 넣는 값(순수 — DOM 없음): 무엇을 드는지, 재료마다의 단위 무게, 하나의 무게, 매다는 도구와 후크의 무게, 크레인의 자리, 정격 표, 쌓아 두는 곳, 정격에서 쓸 몫, 후크가 지나야 할 높이. 셈은 liftgauge.ts, 모으는 것은 liftjobs.ts, 표와 그림은 liftsheet.ts, 넣는 칸은 liftdlg.ts.
 *
 * - 앱은 정격도 여유도 단위 무게도 정하지 않는다. 셈에 드는 것이 비었으면 셈하지 않고 무엇이 비었는지 말한다(lacksOf). 매다는 도구와 후크는 없으면 0으로 넣는다
 * - 단위 무게는 「재료에 든 말 | 무게」이고 앞의 줄부터 맞춰 본다. 넣은 줄이 파일에 적힌 밀도에 앞선다. 하나의 무게는 「이름이나 종류에 든 말 | 무게」이고 형상이나 파일에 적힌 것에 앞선다
 * - 정격 표는 「[표의 이름 | 가장 짧은 반경]」 줄 밑에 「반경 | 드는 무게 | 후크가 오르는 높이」를 적는다. 가장 짧은 반경을 비우면 첫 줄의 반경이다. 후크의 높이는 비워도 되고, 크레인이 놓인 바닥에서 잰다
 * - 길이는 미터(피트 파일은 피트), 무게는 톤(파운드), 단위 무게는 kg/m³(lb/ft³)다. 간직하는 것은 m와 kg다
 * - 128차: 야적장마다 쌓는 것, 정격 표마다의 붐의 치수, 붐과 매단 부재에서 둘 여유, 이미 선 것을 아는 차례(넣은 것이나 공정표), 크레인이 차지하는 크기, 크레인을 놓을 수 있는 데. 비었으면 그것을 보지 않고 그렇다고 말한다(swingLacks)
 * - 129차: 여러 대로 나누기, 여러 대를 함께 세우는지 차례로 쓰는지, 크레인마다 맡길 것
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { plain, wordsOf } from './checkbook';
import { isFoot } from './footinch';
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
/** 야적장 하나에 쌓는 것의 말(128차) */
export interface StoreRow {
  yard: string;
  what: string;
}
/** 정격 표 하나의 붐(m — liftpath.ts BoomSize) */
export interface BoomRow {
  name: string;
  long: number;
  foot: number;
  ahead: number;
  thick: number;
  flat?: true;
}
/** 먼저 서는 것부터: 층의 말과 이름이나 종류의 말. 비우거나 *면 모두 */
export interface OrderRow {
  floor: string;
  what: string;
}
/** 이 말에 맞는 것은 이 크레인이 든다(129차) */
export interface HandRow {
  crane: string;
  what: string;
}
export type StandWay = 'together' | 'turns';
/** 크레인이 차지하는 크기(m): 아우트리거를 편 길이와 폭, 뒤로 도는 반지름, 놓인 데에서 꼭대기까지의 높이(133차 — 기둥과 붐 위로 솟은 머리) */
export interface BodyRow {
  name: string;
  long: number;
  wide: number;
  tail?: number;
  top?: number;
}
/** 크레인을 놓을 수 있는 데: 놓인 높이와 둘레(파일의 좌표 m) */
export interface ZoneRow {
  name: string;
  z: number;
  ring: [number, number][];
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
  /** 야적장마다 쌓는 것(128차). 넣지 않은 부재는 어느 야적장에서 들어도 된다 */
  stores?: StoreRow[];
  /** 붐이 이미 선 것에 닿는지 볼 때 드는 것(128차) */
  booms?: BoomRow[];
  /** 붐과 매단 부재에서 이미 선 것까지 둘 여유(m). 0이어도 넣어야 한다 */
  room?: number;
  order?: OrderRow[];
  /** 차례를 넣지 않고 공정표의 날짜로 안다 */
  byPlan?: true;
  /** 놓을 자리 찾기(128차) */
  bodies?: BodyRow[];
  zones?: ZoneRow[];
  seek?: true;
  /** 여러 대로 나누기(129차): 놓을 수 있는 데 안에서 나눈다 · 여러 대가 함께 서 있는지 차례로 쓰는지 · 크레인마다 맡길 것 */
  share?: true;
  stand?: StandWay;
  hands?: HandRow[];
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
/** 파일의 길이 단위에서: 피트와 인치 파일은 ft와 lb다 */
export const unitFor = (toMetre: number): LiftUnit => (isFoot(toMetre) || Math.abs(toMetre - 0.0254) < 1e-9 ? FEET : METRIC);
/** 가장 큰 값: 단위를 잘못 넣은 것을 알아챈다 */
const FAR = 1000;
const HEAVY = 2e7;
const DENSE = 3e4;
const COORD = 1e8;

export type LiftBad = 'cells' | 'name' | 'number' | 'chart' | 'twice' | 'rows' | 'ring';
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
/** 「야적장 | 쌓는 것의 말」의 줄들. 같은 야적장을 여러 줄에 적을 수 있다 */
export function storeRows(text: string): StoreRow[] | Misread {
  const out: StoreRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [yard = '', what = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !what) return { line, why: 'cells' };
    if (!yard) return { line, why: 'name' };
    if (out.some((r) => plain(r.yard) === plain(yard) && plain(r.what) === plain(what))) return { line, why: 'twice' };
    out.push({ yard, what });
  }
  return out;
}
/** 「크레인 | 들 것의 말」의 줄들. 앞의 줄부터 맞춰 본다 */
export function handRows(text: string): HandRow[] | Misread {
  const got = storeRows(text);
  return Array.isArray(got) ? got.map(({ yard, what }) => ({ crane: yard, what })) : got;
}
/** 수평 붐이라는 말(다섯 언어) */
const FLAT = /^(수평|flat|horizontal|waage?recht|水平)$/i;
/** 「표의 이름 | 붐의 길이 | 밑 점의 높이 | 밑 점이 앞으로 나간 거리 | 붐의 두께 | 수평」의 줄들 */
export function boomRows(text: string, u: LiftUnit): BoomRow[] | Misread {
  const out: BoomRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', long = '', foot = '', ahead = '', thick = '', flat = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !thick || (flat && !FLAT.test(flat))) return { line, why: 'cells' };
    if (!name) return { line, why: 'name' };
    const [l, h, e, t] = [num(long) * u.m, real(foot) * u.m, real(ahead) * u.m, num(thick) * u.m] as [number, number, number, number];
    // 밑 점이 붐보다 길게 나가 있으면 칸이 바뀐 것이다
    if (!(l > 0 && l <= FAR) || !(Math.abs(h) <= FAR) || !(Math.abs(e) < l) || !(t >= 0 && t < l)) return { line, why: 'number' };
    if (out.some((r) => plain(r.name) === plain(name))) return { line, why: 'twice' };
    out.push({ name, long: l, foot: h, ahead: e, thick: t, ...(flat ? { flat: true as const } : {}) });
  }
  return out;
}
/** 「층의 말 | 이름이나 종류의 말」의 줄들 */
export function orderRows(text: string): OrderRow[] | Misread {
  const out: OrderRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [floor = '', what = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean)) return { line, why: 'cells' };
    out.push({ floor: floor || '*', what: what || '*' });
  }
  return out;
}
/** 가장 높은 꼭대기(m) */
const TALL = 1000;
/** 「크레인의 이름 | 길이 | 폭 | 뒤로 도는 반지름 | 꼭대기 높이」의 줄들 */
export function bodyRows(text: string, u: LiftUnit): BodyRow[] | Misread {
  const out: BodyRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', long = '', wide = '', tail = '', top = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !wide) return { line, why: 'cells' };
    if (!name) return { line, why: 'name' };
    const [l, w, t, h] = [num(long) * u.m, num(wide) * u.m, ...[tail, top].map((v) => (empty(v) ? undefined : num(v) * u.m))];
    if ([l, w, t ?? 1].some((v) => !(v! > 0 && v! <= 200)) || (h !== undefined && !(h > 0 && h <= TALL))) return { line, why: 'number' };
    if (out.some((r) => plain(r.name) === plain(name))) return { line, why: 'twice' };
    out.push({ name, long: l!, wide: w!, ...(t === undefined ? {} : { tail: t }), ...(h === undefined ? {} : { top: h }) });
  }
  return out;
}
/** 둘레가 저와 만나지 않고 넓이가 있는지 */
function simple(r: readonly (readonly [number, number])[]): boolean {
  const side = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (!(Math.abs(r.reduce((s, p, i) => s + side(r[0]!, p, r[(i + 1) % r.length]!), 0)) > 0.02)) return false;
  return !r.some((a, i) => r.some((c, j) => {
    if (j <= i + 1 || (!i && j === r.length - 1)) return false;
    const [b, d] = [r[(i + 1) % r.length]!, r[(j + 1) % r.length]!];
    return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  }));
}
/** 「이름 | 놓인 높이 | X | Y | X | Y …」의 줄들. 두 점이면 네모의 두 귀다 */
export function zoneRows(text: string, u: LiftUnit): ZoneRow[] | Misread {
  const out: ZoneRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', tall = '', ...at] = cellsOf(raw);
    while (at.length && !at.at(-1)) at.pop();
    if (!name) return { line, why: 'name' };
    if (at.length < 4 || at.length % 2) return { line, why: 'cells' };
    const [z, ...v] = [tall, ...at].map((s) => real(s) * u.m) as [number, ...number[]];
    if ([z, ...v].some((n) => !(Math.abs(n) <= COORD))) return { line, why: 'number' };
    const ring = v.length === 4 ? ([[v[0]!, v[1]!], [v[2]!, v[1]!], [v[2]!, v[3]!], [v[0]!, v[3]!]] as [number, number][]) : Array.from({ length: v.length / 2 }, (_, i): [number, number] => [v[2 * i]!, v[2 * i + 1]!]);
    if (!simple(ring)) return { line, why: 'ring' };
    if (out.some((r) => plain(r.name) === plain(name))) return { line, why: 'twice' };
    out.push({ name, z, ring });
  }
  return out;
}
const said = (v: number, unit: number): string => String(Number((v / unit).toFixed(4)));
export const weightText = (rows: readonly WeightRow[] | undefined, unit: number): string => (rows ?? []).map((r) => `${r.what} | ${said(r.kg, unit)}`).join('\n');
export const craneText = (rows: readonly CraneRow[] | undefined, { m }: LiftUnit): string => (rows ?? []).map((r) => [r.name, said(r.x, m), said(r.y, m), said(r.z, m), ...(r.charts.length ? [r.charts.join(', ')] : [])].join(' | ')).join('\n');
export const yardText = (rows: readonly YardRow[] | undefined, { m }: LiftUnit): string => (rows ?? []).map((r) => [r.name, said(r.x, m), said(r.y, m), ...(r.x1 === undefined || r.y1 === undefined ? [] : [said(r.x1, m), said(r.y1, m)])].join(' | ')).join('\n');
export const chartText = (list: readonly RateChart[] | undefined, { m, kg }: LiftUnit): string => (list ?? []).flatMap((c) => [`[${[c.name, ...(c.near === undefined ? [] : [said(c.near, m)])].join(' | ')}]`, ...c.rows.map((r) => [said(r.r, m), said(r.kg, kg), ...(r.high === undefined ? [] : [said(r.high, m)])].join(' | '))]).join('\n');
export const storeText = (rows: readonly StoreRow[] | undefined): string => (rows ?? []).map((r) => `${r.yard} | ${r.what}`).join('\n');
export const handText = (rows: readonly HandRow[] | undefined): string => (rows ?? []).map((r) => `${r.crane} | ${r.what}`).join('\n');
/** flat은 수평 붐이라는 말(화면의 언어) */
export const boomText = (rows: readonly BoomRow[] | undefined, { m }: LiftUnit, flat: string): string => (rows ?? []).map((r) => [r.name, ...[r.long, r.foot, r.ahead, r.thick].map((v) => said(v, m)), ...(r.flat ? [flat] : [])].join(' | ')).join('\n');
export const orderText = (rows: readonly OrderRow[] | undefined): string => (rows ?? []).map((r) => (r.what === '*' ? r.floor : `${r.floor} | ${r.what}`)).join('\n');
export const bodyText = (rows: readonly BodyRow[] | undefined, { m }: LiftUnit): string => (rows ?? []).map((r) => [r.name, said(r.long, m), said(r.wide, m), ...(r.tail === undefined ? (r.top === undefined ? [] : ['']) : [said(r.tail, m)]), ...(r.top === undefined ? [] : [said(r.top, m)])].join(' | ')).join('\n');
export const zoneText = (rows: readonly ZoneRow[] | undefined, { m }: LiftUnit): string => (rows ?? []).map((r) => [r.name, said(r.z, m), ...r.ring.flatMap((p) => p.map((v) => said(v, m)))].join(' | ')).join('\n');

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
/** 붐이 이미 선 것에 닿는지 보는 데 드는 것 가운데 빈 것(128차) */
export type SwingLack = 'booms' | 'room' | 'order';
export const swingLacks = (s: LiftSet): SwingLack[] => [
  ...(s.charts?.some((c) => s.booms?.some((b) => plain(b.name) === plain(c.name))) ? [] : ['booms' as const]), ...(s.room === undefined ? ['room' as const] : []), ...(s.order?.length || s.byPlan ? [] : ['order' as const]),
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
  const stores = list(f.stores).flatMap((r): StoreRow[] => (text(r.yard) && text(r.what) ? [{ yard: r.yard.trim(), what: r.what.trim() }] : []));
  const booms = list(f.booms).flatMap((r): BoomRow[] => (text(r.name) && within(r.long, 1e-3, FAR) && within(r.foot, -FAR, FAR) && within(r.ahead, -FAR, FAR) && Math.abs(r.ahead) < r.long && within(r.thick, 0, r.long) ? [{ name: r.name.trim(), long: r.long, foot: r.foot, ahead: r.ahead, thick: r.thick, ...(r.flat === true ? { flat: true as const } : {}) }] : []));
  const hands = list(f.hands).flatMap((r): HandRow[] => (text(r.crane) && text(r.what) ? [{ crane: r.crane.trim(), what: r.what.trim() }] : []));
  const order = list(f.order).flatMap((r): OrderRow[] => (text(r.floor) && text(r.what) ? [{ floor: r.floor.trim(), what: r.what.trim() }] : []));
  const bodies = list(f.bodies).flatMap((r): BodyRow[] => (text(r.name) && within(r.long, 1e-3, 200) && within(r.wide, 1e-3, 200) ? [{ name: r.name.trim(), long: r.long, wide: r.wide, ...(within(r.tail, 1e-3, 200) ? { tail: r.tail } : {}), ...(within(r.top, 1e-3, TALL) ? { top: r.top } : {}) }] : []));
  const zones = list(f.zones).flatMap((r): ZoneRow[] => ((ring) => (text(r.name) && within(r.z, -COORD, COORD) && ring.length > 2 && simple(ring) ? [{ name: r.name.trim(), z: r.z, ring }] : []))(Array.isArray(r.ring) && r.ring.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => within(v, -COORD, COORD))) ? (r.ring as [number, number][]) : []));
  return {
    ...Object.fromEntries((['what', 'floors', 'task', 'leave'] as const).flatMap((k) => (text(f[k]) ? [[k, (f[k] as string).trim()]] : []))),
    ...Object.fromEntries((['apart', 'noYard', 'byPlan', 'seek', 'share'] as const).flatMap((k) => (f[k] === true ? [[k, true]] : []))),
    ...(stuffs.length ? { stuffs } : {}), ...(each.length ? { each } : {}), ...(cranes.length ? { cranes } : {}), ...(charts.length ? { charts } : {}), ...(yards.length ? { yards } : {}),
    ...(within(f.hook, 0, HEAVY) ? { hook: f.hook } : {}), ...(within(f.gear, 0, HEAVY) ? { gear: f.gear } : {}), ...(within(f.use, 1e-3, 1) ? { use: f.use } : {}),
    ...(within(f.sling, 0, FAR) ? { sling: f.sling } : {}), ...(within(f.clear, 0, FAR) ? { clear: f.clear } : {}), ...(within(f.over, -COORD, COORD) ? { over: f.over } : {}), ...(within(f.room, 0, FAR) ? { room: f.room } : {}),
    ...(stores.length ? { stores } : {}), ...(booms.length ? { booms } : {}), ...(order.length ? { order } : {}), ...(bodies.length ? { bodies } : {}), ...(zones.length ? { zones } : {}), ...(hands.length ? { hands } : {}), ...(f.stand === 'together' || f.stand === 'turns' ? { stand: f.stand } : {}),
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
