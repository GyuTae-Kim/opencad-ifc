/**
 * 떨어질 수 있는 가장자리(115차)에 사용자가 넣는 값(순수 — DOM 없음): 이보다 많이 떨어지면 볼 높이, 막는 것의 높이, 계단 옆의 높이, 지나가면 안 되는 공의 지름, 바깥으로 보는 거리, 땅의 높이. 찾는 것은 fallgauge.ts, 모으는 것은 falljobs.ts, 표는 fallsheet.ts, 넣는 칸은 falldlg.ts.
 *
 * - 앱은 규정의 높이를 적지 않는다. 떨어지는 높이와 막는 높이가 비었으면 셈하지 않고 묻는다
 * - 바깥으로 보는 거리의 처음 값 0.3 m는 앱이 정한 것이다(결정 2026-12-27): 이보다 좁은 틈은 넘어서는 것으로 본다
 * - 계단 옆의 높이를 비우면 막는 높이와 같다. 땅의 높이는 층의 높이와 같은 기준이고, 비우면 아래에 아무것도 그려지지 않은 데의 떨어지는 높이는 모르는 것이다
 * - 창은 처음에 모두 막은 것으로 보지 않는다. 고정창의 유리를 막은 것으로 볼지는 사용자가 고른다(116차): 여는 방식이 적히지 않은 창은 어느 쪽인지 몰라 그대로 적는다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 모두 m로 들고, 파일에는 적지 않는다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.falls';
export interface FallSet {
  drop?: number;
  high?: number;
  stair?: number;
  ball?: number;
  reach?: number;
  ground?: number;
  /** 들어가는 문이나 계단이나 방을 찾지 못한 바닥과 지붕까지 */
  all?: true;
  /** 열리지 않는 창(고정창)은 막은 것으로 본다(116차) */
  fixed?: true;
}
export const REACH = 0.3;
export const FALL_MOST: Readonly<Record<'drop' | 'high' | 'stair' | 'ball' | 'reach', number>> = { drop: 20, high: 3, stair: 3, ball: 0.6, reach: 1 };

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function fallSetOf(x: unknown): FallSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const nums = (Object.keys(FALL_MOST) as (keyof typeof FALL_MOST)[]).flatMap((k) => ((v) => (typeof v === 'number' && v > 0 && v <= FALL_MOST[k] ? [[k, v] as const] : []))(f[k]));
  return { ...Object.fromEntries(nums), ...(typeof f.ground === 'number' && Math.abs(f.ground) < 1e4 ? { ground: f.ground } : {}), ...(f.all === true ? { all: true as const } : {}), ...(f.fixed === true ? { fixed: true as const } : {}) };
}
export function readFalls(): FallSet {
  try {
    return fallSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepFalls(of: FallSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
