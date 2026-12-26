/**
 * 해와 그늘(112차)에 사용자가 넣은 값(순수 — DOM 없음): 자리와 북쪽과 시간대, 날과 시각, 세는 법, 넣은 시간, 옆 건물. 해의 자리는 sunpath.ts, 재는 것은 sungauge.ts, 모으는 것은 sunjobs.ts, 넣는 칸은 sundlg.ts.
 *
 * - 시간대는 경도에서 어림하지 않는다: 같은 경도에서도 나라마다 다르다(서울의 경도는 127°인데 한국 표준시는 135°의 것이다). 고르지 않으면 셈하지 않는다. 진태양시를 고를 수도 있다
 * - 북쪽은 도면의 위(+Y)에서 시계 방향으로 잰 각으로 넣는다. 넣지 않으면 파일의 것이다. 파일에도 없으면 셈하지 않는다: 위가 북쪽이라고 짐작하지 않는다
 * - 값들은 자리에 딸린 것이라 프로젝트(IfcProject의 GlobalId)마다 이 브라우저에 둔다. 파일에는 적지 않는다
 * - 옆 건물은 이 건물을 두르는 네모의 한 쪽에서 얼마나 떨어졌는지로 놓는다. 길이는 m로 담는다
 */
import type { Day } from './plandays';
import { type Part, PARTS } from './sungauge';
import { type Spot, turnDay, type Turn, TURNS } from './sunpath';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.sun';
/** 옆 건물이 놓이는 쪽: 도면의 위 · 오른쪽 · 아래 · 왼쪽 */
export const SIDES = ['up', 'right', 'down', 'left'] as const;
export type Side = (typeof SIDES)[number];
/** gap은 떨어진 거리, wide는 그 쪽을 따라 잰 너비, deep은 멀어지는 쪽의 깊이, high는 땅에서 잰 높이, slide는 가운데에서 그 쪽을 따라 비킨 거리(위 · 오른쪽이 +) */
export interface Neighbor {
  side: Side;
  gap: number;
  wide: number;
  deep: number;
  high: number;
  slide: number;
}
export interface SunSet {
  lat?: number;
  lon?: number;
  /** 세계시보다 앞선 시, 또는 진태양시 */
  zone?: number | 'solar';
  /** 도면의 위에서 시계 방향으로 잰 북쪽(도) */
  north?: number;
  day: Turn | Day;
  /** 네 날의 해. 없으면 올해 */
  year?: number;
  /** 보는 시각(시). 없으면 해가 뜨고 질 때 */
  from?: number;
  to?: number;
  step: number;
  /** 그늘을 그릴 시각 */
  at: number;
  part: Part;
  /** 모두 더한 시간과 이어진 시간이 이만큼이어야 한다(시) */
  need?: number;
  run?: number;
  /** 밖으로 난 문도, 두 방 사이의 창도 */
  doors?: true;
  inner?: true;
  /** 땅의 높이(파일의 좌표, m) */
  ground?: number;
  /** 이 건물의 창만 */
  house?: string;
  boxes: Neighbor[];
}
export const STEPS = [1, 2, 5, 10, 15, 30] as const;
export const blankSun = (): SunSet => ({ day: 'winter', step: 5, at: 12, part: 'mid', boxes: [] });

const real = (v: unknown, least: number, most: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= least && v <= most;
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function sunSetOf(x: unknown): SunSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const out = blankSun();
  const LIMITS: readonly (readonly [keyof SunSet, number, number])[] = [['lat', -90, 90], ['lon', -180, 180], ['north', -360, 360], ['year', 1900, 2199], ['from', 0, 24], ['to', 0, 24], ['at', 0, 24], ['need', 0, 24], ['run', 0, 24], ['ground', -1e5, 1e5]];
  for (const [k, a, b] of LIMITS) if (real(f[k], a, b)) Object.assign(out, { [k]: f[k] });
  if (f.zone === 'solar' || real(f.zone, -12, 14)) out.zone = f.zone;
  if ((typeof f.day === 'string' && Object.hasOwn(TURNS, f.day)) || (Number.isInteger(f.day) && real(f.day, -25_567, 84_005))) out.day = f.day as SunSet['day'];
  if (STEPS.includes(f.step as (typeof STEPS)[number])) out.step = f.step as number;
  if (PARTS.includes(f.part as Part)) out.part = f.part as Part;
  if (f.doors === true) out.doors = true;
  if (f.inner === true) out.inner = true;
  if (typeof f.house === 'string' && f.house) out.house = f.house;
  out.boxes = (Array.isArray(f.boxes) ? f.boxes : []).flatMap((b: unknown): Neighbor[] => {
    const { side, gap, wide, deep, high, slide } = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
    return SIDES.includes(side as Side) && real(gap, 0, 1e4) && real(wide, 0.01, 1e4) && real(deep, 0.01, 1e4) && real(high, 0.01, 1e4) && real(slide, -1e4, 1e4) ? [{ side: side as Side, gap, wide, deep, high, slide }] : [];
  });
  return out;
}
export function readSun(project: string): SunSet {
  try {
    return sunSetOf(JSON.parse(safeLocalStorage()?.getItem(`${KEY}.${project}`) ?? 'null'));
  } catch {
    return blankSun();
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepSun(project: string, of: SunSet): boolean {
  try {
    const to = project ? safeLocalStorage() : null;
    to?.setItem(`${KEY}.${project}`, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
/** 볼 날 */
export const dayOfSet = ({ day, year }: Pick<SunSet, 'day' | 'year'>, spot: Spot): Day => (typeof day === 'number' ? day : turnDay(day, year ?? new Date().getFullYear(), spot));

/** 「37.5665」 · 「37°33'59"」 · 「33 52 10 S」를 도로. 읽을 수 없거나 넘으면 undefined */
export function degreesIn(text: string, lat: boolean): number | undefined {
  const s = text.normalize('NFKC').trim().toUpperCase().replace(/[−–]/g, '-').replace(/,/g, '.');
  const side = /[NSEW]$/.exec(s)?.[0] ?? '';
  if (side && lat !== /[NS]/.test(side)) return undefined;
  const parts = (side ? s.slice(0, -1) : s).replace(/[°'"′″도분초]/g, ' ').trim().split(/\s+/);
  if (parts.length > 3 || !parts.every((p, i) => (i ? /^\d{1,2}(\.\d+)?$/ : /^[-+]?\d{1,3}(\.\d+)?$/).test(p)) || parts.slice(1).some((p) => Number(p) >= 60) || parts.slice(0, -1).some((p) => p.includes('.'))) return undefined;
  const v = parts.map((p) => Math.abs(Number(p))).reduce((sum, p, i) => sum + p / 60 ** i, 0);
  const minus = parts[0]!.startsWith('-');
  if (v > (lat ? 90 : 180) || (minus && side)) return undefined;
  return (minus || side === 'S' || side === 'W' ? 0 - v : v) || 0;
}
/** 「9:30」 · 「9」 · 「9.5」를 시로. 읽을 수 없으면 undefined */
export function hourOf(text: string): number | undefined {
  const m = /^(\d{1,2})(?::([0-5]\d)|[.,](\d{1,3}))?$/.exec(text.normalize('NFKC').trim());
  const v = m ? Number(m[1]) + (m[2] ? Number(m[2]) / 60 : m[3] ? Number(`0.${m[3]}`) : 0) : NaN;
  return v >= 0 && v <= 24 ? v : undefined;
}
/** 시각의 글. 드는 때의 처음은 늦은 분으로, 끝은 이른 분으로 적는다: 길게 말하지 않는다 */
export function clock(hour: number, to: 'near' | 'late' | 'early' = 'near'): string {
  const m = to === 'near' ? Math.round(hour * 60) : to === 'late' ? Math.ceil(hour * 60 - 1 / 60) : Math.floor(hour * 60 + 1 / 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
/** 시간의 길이의 글: 2:05(시:분). 내려 적는다 */
export const span = (hours: number): string => ((m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`)(Math.floor(hours * 60 + 1 / 60));
/** 넣은 시간보다 모자란지: 1초까지는 같은 것이다 */
export const short = (have: number, need: number | undefined): boolean => need !== undefined && have < need - 1 / 3600;
