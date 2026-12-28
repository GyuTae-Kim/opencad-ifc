/**
 * 배수관의 물매와 고이는 자리(120차)에 사용자가 넣는 값(순수 — DOM 없음): 관 지름마다의 가장 작은 물매, 가장 큰 물매, 볼 계통, 빼는 말. 셈은 draingauge.ts, 모으는 것은 drainjobs.ts, 표와 그림은 drainsheet.ts, 넣는 칸은 draindlg.ts.
 *
 * - 앱은 규정의 물매를 적지 않는다. 넣지 않으면 재기만 하고 맞는지 말하지 않는다
 * - 물매는 1/50 · 1:100 · 2% 꼴이다. 단위 없는 수는 받지 않는다: 0.02가 2%인지 0.02%인지 알 수 없다
 * - 지름의 줄은 「그 지름까지」다: 관의 지름보다 작지 않은 줄 가운데 가장 작은 것을 쓰고, 없으면 「*」의 줄이다. 관의 지름은 호칭이 적혀 있으면 호칭, 없으면 잰 겉지름이다(어느 것인지 표에 적는다)
 * - 볼 계통: 파일에 적힌 갈래(IfcDistributionSystemEnum)가 배수의 것이면 켜고, 갈래가 없으면 이름의 낱말로 짐작해 그렇다고 말한다. 통기관은 켜지 않는다. 사용자가 켜고 끈 것이 앞선다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 나가는 관으로 고른 것은 파일마다다(walkbook.ts ExitBook)
 */
import { ratioOf } from './wheelbook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.drainpipes';
/** 가는 관의 지름 · 바닥에서 관 밑까지 · 벽에 붙었다고 볼 거리(m) */
export interface LowSet {
  d: number;
  h: number;
  wall: number;
}
export const LOW: Readonly<LowSet> = { d: 0.06, h: 0.3, wall: 0.1 };
/** 나가는 관으로 고른 것을 적어 두는 데 */
export const OUTFALLS = 'opencad-ifc.outfalls';
/** 지름 하나까지의 가장 작은 물매. d가 없으면 나머지 모두 */
export interface DrainLeast {
  /** m */
  d?: number;
  slope: number;
}
export interface DrainSet {
  least?: DrainLeast[];
  most?: number;
  /** 켜고 끈 계통의 이름들. 빈 이름은 계통이 적히지 않은 관이다 */
  systems?: Record<string, boolean>;
  /** 이름이나 형식이나 계통에 이 말이 든 관은 뺀다(쉼표로 나눈 것) */
  skip?: string;
  /** 바닥 위로 드러난 가는 관을 찾을 때의 값(121차). 없으면 처음 값이다 */
  low?: LowSet;
}
/** 물매로 받는 가장 큰 값: 1(45°)부터는 입상관이다 */
const STEEPEST = 1;
/** 1/50 · 1:100 · 2% · 2 % */
export function slopeOf(text: string): number | undefined {
  const plain = text.normalize('NFKC').replace(/\s/g, '').replace(',', '.');
  const m = /^(\d{1,3}(?:\.\d{1,4})?|\.\d{1,4})([%‰])$/.exec(plain);
  const v = m ? Number(m[1]) / (m[2] === '%' ? 100 : 1000) : ratioOf(plain);
  return v !== undefined && v > 0 && v < STEEPEST ? v : undefined;
}
/** 소수 둘째 자리까지의 % */
export const percent = (v: number): string => String(Number((v * 100).toFixed(2)));

export type LeastLack = 'cells' | 'size' | 'slope' | 'twice';
/** 넣은 표를 읽는다. unit은 칸의 길이 단위(m). 한 줄에 물매만 있으면 모든 관이다 */
export function leastRows(text: string, unit: number): DrainLeast[] | { line: number; why: LeastLack } {
  const out: DrainLeast[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const at = { line: i + 1 };
    const cells = (/[|\t]/.test(raw) ? raw.split(/[|\t]/) : ((m) => (m ? [m[1]!, m[2]!] : [raw]))(/^\s*(\S+)\s+(\S.*)$/.exec(raw))).map((c) => c.trim()).filter(Boolean);
    // 「2 %」처럼 물매만 띄어 적은 줄
    const alone = cells.length === 1 || (cells.length === 2 && slopeOf(raw) !== undefined);
    if (cells.length > 2) return { ...at, why: 'cells' };
    const slope = slopeOf(alone ? raw : cells[1]!);
    if (slope === undefined) return { ...at, why: 'slope' };
    const head = alone ? '*' : cells[0]!;
    const size = /^(?:Ø|DN)?(\d{1,5}(?:[.,]\d{1,3})?)(?:A|mm|in|")?$/i.exec(head.normalize('NFKC'));
    if (head !== '*' && !(size && Number(size[1]!.replace(',', '.')) > 0)) return { ...at, why: 'size' };
    const d = head === '*' ? undefined : Number(size![1]!.replace(',', '.')) * unit;
    if (out.some((r) => (r.d === undefined ? d === undefined : d !== undefined && Math.abs(r.d - d) < 1e-6))) return { ...at, why: 'twice' };
    out.push({ ...(d === undefined ? {} : { d }), slope });
  }
  return out.sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity));
}
export const leastText = (rows: readonly DrainLeast[] | undefined, unit: number): string => (rows ?? []).map((r) => `${r.d === undefined ? '*' : Number((r.d / unit).toFixed(3))} | ${percent(r.slope)}%`).join('\n');
/** 그 지름의 관에 쓰는 줄 */
export const leastFor = (rows: readonly DrainLeast[] | undefined, d: number): DrainLeast | undefined => rows?.find((r) => r.d === undefined || d <= r.d + 5e-5);

/** 배수의 갈래(IfcDistributionSystemEnum) */
const DRAINS = ['SEWAGE', 'WASTEWATER', 'STORMWATER', 'RAINWATER', 'DRAINAGE'];
const WORDS = /배수|오수|우수|하수|드레인|응축수|drain|sewer|sewage|sanitary|soil|waste ?water|storm|rain ?water|condensate|abwasser|schmutzwasser|regenwasser|kondensat|entwässerung|排水|汚水|污水|雨水|废水|廃水|凝结水|冷凝水|ドレン/i;
const VENTS = /통기|vent|lüftung|通気|通气/i;
/** 그 계통을 보는 까닭: 파일에 적힌 갈래, 이름의 낱말. 보지 않으면 없다 */
export type DrainWhy = 'told' | 'name';
export function whyDrain(name: string, uses: readonly string[]): DrainWhy | undefined {
  if (uses.some((u) => DRAINS.includes(u))) return 'told';
  return !uses.length && WORDS.test(name) && !VENTS.test(name) ? 'name' : undefined;
}

const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function drainSetOf(x: unknown): DrainSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const least = (Array.isArray(f.least) ? f.least : []).flatMap((r: unknown): DrainLeast[] => ((o) => (real(o.slope) && o.slope > 0 && o.slope < STEEPEST && (o.d === undefined || (real(o.d) && o.d > 0)) ? [{ ...(o.d === undefined ? {} : { d: o.d as number }), slope: o.slope }] : []))((r ?? {}) as Record<string, unknown>)).sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity));
  const systems = Object.entries(f.systems && typeof f.systems === 'object' ? f.systems : {}).filter((e): e is [string, boolean] => typeof e[1] === 'boolean');
  const skip = typeof f.skip === 'string' ? f.skip.trim() : '';
  const low = ((o) => (['d', 'h', 'wall'] as const).every((k) => real(o[k]) && (o[k] as number) >= 0 && (o[k] as number) < 5) && (['d', 'h', 'wall'] as const).some((k) => o[k] !== LOW[k]) ? { d: o.d as number, h: o.h as number, wall: o.wall as number } : undefined)((f.low ?? {}) as Record<string, unknown>);
  return { ...(least.length ? { least } : {}), ...(real(f.most) && f.most > 0 && f.most < STEEPEST ? { most: f.most } : {}), ...(systems.length ? { systems: Object.fromEntries(systems) } : {}), ...(skip ? { skip } : {}), ...(low ? { low } : {}) };
}
export function readDrains(): DrainSet {
  try {
    return drainSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepDrains(of: DrainSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
