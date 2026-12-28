/**
 * 결로 보기(113차)에 사용자가 넣는 값(순수 — DOM 없음): 안과 밖의 온도와 상대습도, 재료마다의 습기 저항. 열전도율과 표면 열저항과 공기층의 열저항은 열관류율 표(thermbook.ts)에 넣은 것을 함께 쓴다. 셈은 dewgauge.ts, 부위를 모으는 것은 dewjobs.ts, 표와 그림은 dewsheet.ts, 넣는 칸은 dewdlg.ts.
 *
 * - 온도와 습도는 수 하나(한 때)이거나 1월부터의 열두 수(달마다)다. 앱은 지역의 기후나 재료의 값을 적지 않고, 재료의 이름으로 짐작하지도 않는다
 * - 습기 저항은 재료의 μ(공기의 몇 배인지 — 두께를 곱한다)이거나, 켜 하나의 sd(m — 방습지처럼 얇은 것)다. 둘 다 넣으면 sd가 앞선다. 파일에 적힌 것이 있으면 그것이고(ifc/model/thermal.ts), 습할 때와 마를 때의 값이 다르게 적혀 있으면 사용자가 고른다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 파일에는 적지 않는다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.dew';
/** 달마다 넣는 네 가지 */
export const AIRS = ['inT', 'inH', 'outT', 'outH'] as const;
export type Air = (typeof AIRS)[number];
export const AIR_WORDS: Readonly<Record<Air, string>> = { inT: '안의 온도', inH: '안의 상대습도', outT: '밖의 온도', outH: '밖의 상대습도' };
export const AIR_UNITS: Readonly<Record<Air, string>> = { inT: '°C', inH: '%', outT: '°C', outH: '%' };
export interface DewSet extends Partial<Record<Air, number[]>> {
  mu?: Record<string, number>;
  sd?: Record<string, number>;
  /** 창과 문과 유리벽의 번호마다 유리(문이면 문짝)와 틀의 열관류율(120차 — W/(m²·K)). 온 창의 값은 열관류율 표의 것이다 */
  pane?: Record<string, number>;
  rim?: Record<string, number>;
  /** 바람이 지나지 않는 공기층의 sd(m) */
  gap?: number;
}
/** 한 때나 한 달의 안과 밖. 습도는 비(0 ~ 1) */
export interface Climate {
  ti: number;
  hi: number;
  te: number;
  he: number;
  /** 이 때의 바깥쪽과 안쪽의 표면 열저항(117차): 바닥판은 열이 가는 쪽이 달마다 바뀐다. 없으면 부위의 것 */
  films?: readonly [number, number];
}

const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** 그 칸에 넣을 수 있는 수인지: 온도는 −60 ~ 60 °C(식이 맞는 데 안쪽), 습도는 0 ~ 100 % */
const fits = (key: Air, v: number): boolean => (key.endsWith('T') ? v >= -60 && v <= 60 : v >= 0 && v <= 100);
/** 넣은 글에서: 수 하나나 열두 수. 빈칸 · 쌍반점 · 줄 · 탭과, 뒤에 빈칸이 있는 쉼표로 나눈다(표 계산에서 한 줄을 붙여 넣은 것까지). 읽지 못하면 그 까닭 */
export function airsIn(key: Air, text: string): number[] | { why: 'count' | 'number' | 'range'; count: number } {
  const words = text.replace(/[−–]/g, '-').replace(/[°℃%]C?/g, ' ').split(/[\s;，、]+|,(?=\s)/).filter(Boolean).flatMap((w) => ((w.match(/,/g)?.length ?? 0) > 1 || (/,/.test(w) && /\./.test(w)) ? w.split(',').filter(Boolean) : [w.replace(',', '.')]));
  const all = words.map((w) => (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(w) ? Number(w) : NaN));
  if (all.some(Number.isNaN)) return { why: 'number', count: all.length };
  if (all.length !== 1 && all.length !== 12) return { why: 'count', count: all.length };
  return all.every((v) => fits(key, v)) ? all : { why: 'range', count: all.length };
}
export const airText = (l: readonly number[] | undefined): string => (l ?? []).map(String).join(' ');

/** 셈할 때들: 모두 수 하나면 한 때, 하나라도 열두 수면 열두 달. 비운 칸이 있으면 null */
export function climates(set: DewSet): { list: Climate[]; monthly: boolean } | null {
  const [ti, hi, te, he] = AIRS.map((k) => set[k]);
  if (!ti?.length || !hi?.length || !te?.length || !he?.length) return null;
  const monthly = [ti, hi, te, he].some((l) => l.length === 12);
  const at = (l: readonly number[], m: number): number => l[l.length === 12 ? m : 0]!;
  return { monthly, list: Array.from({ length: monthly ? 12 : 1 }, (_, m) => ({ ti: at(ti, m), hi: at(hi, m) / 100, te: at(te, m), he: at(he, m) / 100 })) };
}

const table = (x: unknown): Record<string, number> | undefined => ((l) => (l.length ? (Object.fromEntries(l) as Record<string, number>) : undefined))(Object.entries(x && typeof x === 'object' ? x : {}).filter(([, v]) => real(v) && v > 0));
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function dewSetOf(x: unknown): DewSet {
  const f = (x ?? {}) as Record<string, unknown>;
  const [mu, sd, pane, rim] = [table(f.mu), table(f.sd), table(f.pane), table(f.rim)];
  const airs = AIRS.flatMap((k) => ((l) => (Array.isArray(l) && (l.length === 1 || l.length === 12) && l.every((v) => real(v) && fits(k, v)) ? [[k, l as number[]] as const] : []))(f[k]));
  return { ...Object.fromEntries(airs), ...(mu ? { mu } : {}), ...(sd ? { sd } : {}), ...(pane ? { pane } : {}), ...(rim ? { rim } : {}), ...(real(f.gap) && f.gap > 0 ? { gap: f.gap } : {}) };
}
export function readDew(): DewSet {
  try {
    return dewSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepDew(of: DewSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
