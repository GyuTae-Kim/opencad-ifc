/**
 * 콘크리트를 치는 구획(130차)에 사용자가 넣는 값(순수 — DOM 없음): 함께 칠 묶음, 나누는 선, 치는 차례와 날짜, 한 번에 칠 수 있는 양, 차 한 대의 양, 버리는 몫. 모으고 셈하는 것은 pourjobs.ts, 표와 그림은 poursheet.ts, 넣는 칸은 pourdlg.ts.
 *
 * - 앱은 무엇을 함께 치는지도, 어디서 나누는지도, 한 번에 얼마를 치는지도 정하지 않는다. 묶음이 비었으면 셈하지 않고 말한다
 * - 묶음의 줄은 「이름 | 층 | 무엇」이다. 이름이 같은 줄은 한 묶음이고, 부재는 앞의 줄부터 맞춰 하나에만 든다. 무엇은 갈래의 말(바닥판 · 지붕 · 보 · 기둥 · 벽 · 기초 · 계단 · 말뚝 — 다섯 언어)이거나 이름 · 형식 · 번호 · 재료에 든 말이고, 비우거나 *면 모두다
 * - 선의 줄은 「묶음 | X | Y | X | Y …」(파일의 좌표)나 「묶음 | 축 | 축의 이름 | 옮길 거리」다. 묶음이 *면 모든 묶음을 나눈다. 축은 양쪽으로 끝없이 이어 본다
 * - 높이의 줄은 「묶음 | 높이, 높이 …」다(133차). 그 묶음의 가장 낮은 데부터 끊고 마지막 높이를 꼭대기까지 되풀이한다. 비우면 한 번에 다 치는 것으로 본다
 * - 길이는 m(피트 파일은 ft), 콘크리트의 양은 m³(피트 파일은 yd³)다. 간직하는 것은 m와 m³다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { plain } from './checkbook';
import { isFoot } from './footinch';
import { num } from './reachbook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.pours';
export interface PourGroupRow {
  name: string;
  floor: string;
  what: string;
}
/** 점들(파일의 좌표 m)이나 축 */
export type PourLineRow = { group: string } & ({ points: [number, number][] } | { axis: string; off?: number });
export interface PourSet {
  groups?: PourGroupRow[];
  lines?: PourLineRow[];
  /** 묶음마다 치는 차례(구획의 번호) */
  turns?: { group: string; order: number[] }[];
  /** 구획(묶음의 이름-번호)마다의 날짜(YYYY-MM-DD) */
  days?: { pour: string; day: string }[];
  /** 묶음마다 한 번에 칠 높이(m): 가장 낮은 데부터의 차례로, 마지막 것을 꼭대기까지 되풀이한다(133차) */
  lifts?: { group: string; highs: number[] }[];
  /** 돌려 쓰는 거푸집 한 벌과, 그것을 쓰는 구획들(쓰는 차례로 — 131차) */
  kits?: { name: string; pours: string[] }[];
  /** 한 번에 칠 수 있는 양(m³), 시간당 양(m³/h)과 한 번의 시간(h) */
  most?: number;
  rate?: number;
  hours?: number;
  /** 차 한 대의 양(m³), 버리는 몫(0.03) */
  truck?: number;
  waste?: number;
}
/** 길이와 콘크리트의 양의 단위 */
export interface PourUnit {
  long: string;
  m: number;
  cube: string;
  m3: number;
}
const METRIC: PourUnit = { long: 'm', m: 1, cube: 'm³', m3: 1 };
const FEET: PourUnit = { long: 'ft', m: 0.3048, cube: 'yd³', m3: 0.9144 ** 3 };
export const pourUnit = (toMetre: number): PourUnit => (isFoot(toMetre) || Math.abs(toMetre - 0.0254) < 1e-9 ? FEET : METRIC);
/** 가장 큰 값들: 단위를 잘못 넣은 것을 알아챈다 */
const COORD = 1e8;
const BULK = 1e5;
const AXIS = /^(축|축열|grid|axis|achse|raster|通り芯|通り|軸|轴|轴线|軸線)$/i;

export type PourBad = 'cells' | 'name' | 'number' | 'twice' | 'day';
export type Misread = { line: number; why: PourBad };
const cellsOf = (raw: string): string[] => raw.split(/[|\t]/).map((c) => c.normalize('NFKC').trim());
const linesOf = (text: string): { raw: string; line: number }[] => text.split(/\r?\n/).flatMap((raw, i) => (raw.trim() ? [{ raw, line: i + 1 }] : []));
const real = (s: string): number => ((t) => (/^[-\u2212]/.test(t) ? 0 - num(t.slice(1)) : num(t)))(s.replace(/^\+/, ''));
const open = (s: string): string => (s === '-' ? '*' : s || '*');

export function groupRows(text: string): PourGroupRow[] | Misread {
  const out: PourGroupRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', floor = '', what = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean)) return { line, why: 'cells' };
    if (!name || name === '*') return { line, why: 'name' };
    const row = { name, floor: open(floor), what: open(what) };
    if (out.some((r) => plain(r.name) === plain(name) && plain(r.floor) === plain(row.floor) && plain(r.what) === plain(row.what))) return { line, why: 'twice' };
    out.push(row);
  }
  return out;
}
export function lineRows(text: string, { m }: PourUnit): PourLineRow[] | Misread {
  const out: PourLineRow[] = [];
  for (const { raw, line } of linesOf(text)) {
    const [group = '', ...at] = cellsOf(raw);
    while (at.length && !at.at(-1)) at.pop();
    if (!group) return { line, why: 'name' };
    if (AXIS.test(at[0] ?? '')) {
      const [, axis = '', off = '', ...rest] = at;
      if (rest.length || !axis) return { line, why: 'cells' };
      const by = off && off !== '-' ? real(off) * m : 0;
      if (!(Math.abs(by) <= COORD)) return { line, why: 'number' };
      out.push({ group, axis, ...(by ? { off: by } : {}) });
      continue;
    }
    if (at.length < 4 || at.length % 2) return { line, why: 'cells' };
    const v = at.map((s) => real(s) * m);
    if (v.some((n) => !(Math.abs(n) <= COORD))) return { line, why: 'number' };
    out.push({ group, points: Array.from({ length: v.length / 2 }, (_, i): [number, number] => [v[2 * i]!, v[2 * i + 1]!]) });
  }
  return out;
}
/** 「묶음 | 2, 1, 3」의 줄들 */
export function turnRows(text: string): NonNullable<PourSet['turns']> | Misread {
  const out: NonNullable<PourSet['turns']> = [];
  for (const { raw, line } of linesOf(text)) {
    const [group = '', list = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !list) return { line, why: 'cells' };
    if (!group) return { line, why: 'name' };
    const order = list.split(/[,;\s\u3001]+/).filter(Boolean).map(Number);
    if (order.some((n) => !(Number.isInteger(n) && n > 0 && n < 1e5)) || new Set(order).size < order.length) return { line, why: 'number' };
    if (out.some((r) => plain(r.group) === plain(group))) return { line, why: 'twice' };
    out.push({ group, order });
  }
  return out;
}
/** 단의 가장 작은 높이(m) */
const LEAST = 0.1;
/** 「묶음 | 높이, 높이 …」의 줄들. 피트-인치가 아니라 이 단위의 수다 */
export function liftRows(text: string, { m }: PourUnit): NonNullable<PourSet['lifts']> | Misread {
  const out: NonNullable<PourSet['lifts']> = [];
  for (const { raw, line } of linesOf(text)) {
    const [group = '', list = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !list) return { line, why: 'cells' };
    if (!group) return { line, why: 'name' };
    const highs = list.split(/[,;\s\u3001]+/).filter(Boolean).map((s) => real(s) * m);
    if (highs.some((v) => !(v >= LEAST && v <= 1000))) return { line, why: 'number' };
    if (out.some((r) => plain(r.group) === plain(group))) return { line, why: 'twice' };
    out.push({ group, highs });
  }
  return out;
}
/** 밑에서 위까지를 나누는 높이들 */
export function cutsFor(highs: readonly number[], lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let z = lo, i = 0; ; i++) {
    z += highs[Math.min(i, highs.length - 1)]!;
    // 꼭대기에서 1 cm 안은 마저 친다
    if (!(z < hi - 0.01)) return out;
    out.push(z);
  }
}
const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && ((d) => !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s)(new Date(`${s}T00:00:00Z`));
/** 「구획 | 2027-01-08」의 줄들 */
export function dayRows(text: string): NonNullable<PourSet['days']> | Misread {
  const out: NonNullable<PourSet['days']> = [];
  for (const { raw, line } of linesOf(text)) {
    const [pour = '', day = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !day) return { line, why: 'cells' };
    if (!pour) return { line, why: 'name' };
    const at = ((p) => (p ? `${p[1]}-${p[2]!.padStart(2, '0')}-${p[3]!.padStart(2, '0')}` : ''))(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})\.?$/.exec(day));
    if (!isDay(at)) return { line, why: 'day' };
    if (out.some((r) => plain(r.pour) === plain(pour))) return { line, why: 'twice' };
    out.push({ pour, day: at });
  }
  return out;
}
/** 「벌의 이름 | 구획, 구획 …」의 줄들. 한 구획은 한 벌에만 든다 */
export function kitRows(text: string): NonNullable<PourSet['kits']> | Misread {
  const out: NonNullable<PourSet['kits']> = [];
  for (const { raw, line } of linesOf(text)) {
    const [name = '', list = '', ...rest] = cellsOf(raw);
    if (rest.some(Boolean) || !list) return { line, why: 'cells' };
    if (!name) return { line, why: 'name' };
    const pours = list.split(/[,;\u3001\u2192]/).map((s) => s.trim()).filter(Boolean);
    const all = [...out.flatMap((k) => k.pours), ...pours].map(plain);
    if (out.some((k) => plain(k.name) === plain(name)) || new Set(all).size < all.length) return { line, why: 'twice' };
    out.push({ name, pours });
  }
  return out;
}
const said = (v: number, unit: number): string => String(Number((v / unit).toFixed(4)));
export const groupText = (rows: PourSet['groups']): string => (rows ?? []).map((r) => [r.name, r.floor, ...(r.what === '*' ? [] : [r.what])].join(' | ')).join('\n');
export const lineText = (rows: PourSet['lines'], { m }: PourUnit, axis: string): string => (rows ?? []).map((r) => ('axis' in r ? [r.group, axis, r.axis, ...(r.off ? [said(r.off, m)] : [])] : [r.group, ...r.points.flatMap((p) => p.map((v) => said(v, m)))]).join(' | ')).join('\n');
export const turnText = (rows: PourSet['turns']): string => (rows ?? []).map((r) => `${r.group} | ${r.order.join(', ')}`).join('\n');
export const liftText = (rows: PourSet['lifts'], { m }: PourUnit): string => (rows ?? []).map((r) => `${r.group} | ${r.highs.map((v) => said(v, m)).join(', ')}`).join('\n');
export const dayText = (rows: PourSet['days']): string => (rows ?? []).map((r) => `${r.pour} | ${r.day}`).join('\n');
export const kitText = (rows: PourSet['kits']): string => (rows ?? []).map((r) => `${r.name} | ${r.pours.join(', ')}`).join('\n');

export const REALS = ['most', 'rate', 'hours', 'truck', 'waste'] as const;
/** 한 번에 칠 수 있는 양: 양으로 넣은 것과, 시간당 양 × 시간 가운데 작은 것. 아무것도 넣지 않았으면 없다 */
export const capOf = ({ most, rate, hours }: PourSet): number | undefined => ((l) => (l.length ? l.reduce((a, b) => Math.min(a, b)) : undefined))([...(most === undefined ? [] : [most]), ...(rate === undefined || hours === undefined ? [] : [rate * hours])]);
/** 부르는 양: 버리는 몫까지 */
export const orderOf = (volume: number, { waste = 0 }: PourSet): number => volume * (1 + waste);
/** 차의 수: 모자라지 않게 올린다. 꼭 떨어지는 것의 끝자리에서 한 대가 더 들지 않게 차 한 대의 백만분의 일까지는 봐준다 */
export const trucksOf = (volume: number, set: PourSet): number | undefined => (set.truck === undefined ? undefined : Math.ceil(orderOf(volume, set) / set.truck - 1e-6));

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function pourSetOf(x: unknown): PourSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : []).flatMap((r: unknown) => (r && typeof r === 'object' ? [r as Record<string, unknown>] : []));
  const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
  const finite = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) <= COORD;
  const groups = list(f.groups).flatMap((r): PourGroupRow[] => (text(r.name) ? [{ name: r.name.trim(), floor: text(r.floor) ? r.floor.trim() : '*', what: text(r.what) ? r.what.trim() : '*' }] : []));
  const lines = list(f.lines).flatMap((r): PourLineRow[] => {
    if (!text(r.group)) return [];
    const group = r.group.trim();
    if (text(r.axis)) return [{ group, axis: r.axis.trim(), ...(finite(r.off) && r.off ? { off: r.off } : {}) }];
    const points = (Array.isArray(r.points) ? r.points : []).filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every(finite));
    return points.length > 1 && points.length === (r.points as unknown[]).length ? [{ group, points }] : [];
  });
  const turns = list(f.turns).flatMap((r) => (text(r.group) && Array.isArray(r.order) && r.order.length && r.order.every((n) => Number.isInteger(n) && (n as number) > 0) ? [{ group: r.group.trim(), order: r.order as number[] }] : []));
  const lifts = list(f.lifts).flatMap((r) => (text(r.group) && Array.isArray(r.highs) && r.highs.length && r.highs.every((v) => typeof v === 'number' && v >= LEAST && v <= 1000) ? [{ group: r.group.trim(), highs: r.highs as number[] }] : []));
  const days = list(f.days).flatMap((r) => (text(r.pour) && typeof r.day === 'string' && isDay(r.day) ? [{ pour: r.pour.trim(), day: r.day }] : []));
  const kits = list(f.kits).flatMap((r) => (text(r.name) && Array.isArray(r.pours) && r.pours.length && r.pours.every(text) ? [{ name: r.name.trim(), pours: r.pours as string[] }] : []));
  return {
    ...(groups.length ? { groups } : {}), ...(lines.length ? { lines } : {}), ...(turns.length ? { turns } : {}), ...(days.length ? { days } : {}), ...(lifts.length ? { lifts } : {}), ...(kits.length ? { kits } : {}),
    ...Object.fromEntries(REALS.flatMap((k) => (typeof f[k] === 'number' && f[k] > 0 && f[k] <= (k === 'waste' ? 1 : BULK) ? [[k, f[k]]] : []))),
  };
}
export function readPours(): PourSet {
  try {
    return pourSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepPours(of: PourSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
