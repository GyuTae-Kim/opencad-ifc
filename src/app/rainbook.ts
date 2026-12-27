/**
 * 물매와 고이는 자리(114차)에 사용자가 넣는 값(순수 — DOM 없음): 이보다 덜 기운 데를 알릴 물매, 메운 것으로 볼 틈, 비의 세기, 함께 볼 방의 이름. 재는 것은 raingauge.ts, 모으는 것은 rainjobs.ts, 표는 rainsheet.ts, 넣는 칸은 raindlg.ts.
 *
 * - 앱은 지역의 비의 세기나 기준의 물매를 적지 않는다. 넣지 않으면 그 칸을 두지 않는다
 * - 틈을 넣지 않으면 판과 판 사이의 어떤 틈으로도 물이 빠지는 것으로 본다: 메운 틈인지 파일이 말하지 않는다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 틈은 m로 들고, 파일에는 적지 않는다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.rain';
export interface RainSet {
  /** 이보다 덜 기운 데를 알린다(%) */
  least?: number;
  /** 이 폭까지의 틈은 메운 것으로 본다(m) */
  gap?: number;
  /** 비의 세기(mm/h) */
  fall?: number;
  /** 안에 있지만 함께 볼 방의 이름에 든 말들(쉼표로 나눈 것) */
  rooms?: string;
}
export const RAIN_MOST: Readonly<Record<'least' | 'gap' | 'fall', number>> = { least: 100, gap: 0.2, fall: 2000 };

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function rainSetOf(x: unknown): RainSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const nums = (Object.keys(RAIN_MOST) as (keyof typeof RAIN_MOST)[]).flatMap((k) => ((v) => (typeof v === 'number' && v > 0 && v <= RAIN_MOST[k] ? [[k, v] as const] : []))(f[k]));
  const rooms = typeof f.rooms === 'string' ? f.rooms.trim() : '';
  return { ...Object.fromEntries(nums), ...(rooms ? { rooms } : {}) };
}
export function readRain(): RainSet {
  try {
    return rainSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepRain(of: RainSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
