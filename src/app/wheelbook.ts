/**
 * 바퀴로 갈 수 있는 길(116차)에 사용자가 넣는 값(순수 — DOM 없음): 지나는 것의 폭, 돌 때 드는 지름, 넘을 수 있는 턱, 가장 가파른 물매, 경사로의 폭, 문의 폭에서 뺄 값과, 무엇을 볼지. 찾는 것은 wheelgauge.ts, 모으는 것은 wheeljobs.ts, 표는 wheelsheet.ts, 넣는 칸은 wheeldlg.ts.
 *
 * - 앱은 규정의 값을 적지 않는다. 폭 · 지름 · 턱 · 물매 · 뺄 값이 하나라도 비었으면 셈하지 않고 묻는다. 뺄 값과 턱은 0일 수 있지만 사용자가 0이라고 적어야 한다: 개구부의 폭을 지나는 폭으로 보는 것을 앱이 정하지 않는다
 * - 몸의 길이와 문 옆의 자리(117차)는 비우면 보지 않는다. 문 옆의 자리는 폭과 깊이를 둘 다 넣어야 본다: 하나만 넣었으면 그렇다고 말한다
 * - 경사로의 폭을 비우면 지나는 폭과 같다. 물매는 높이 ÷ 길이로 든다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 들어가는 문과 타는 엘리베이터는 파일마다다(walkbook.ts ExitBook, 적는 데는 WHEEL_DOORS)
 * - 폭은 0.4 m부터다: 바닥의 좁은 틈을 사람도 지나지 못하는 것으로 보는 값(walksolve.ts SLIM)과 같다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.wheels';
export const WHEEL_DOORS = 'opencad-ifc.wheeldoors';
export interface WheelSet {
  wide?: number;
  turn?: number;
  step?: number;
  slope?: number;
  ramp?: number;
  less?: number;
  /** 몸의 길이(117차). 비우면 원으로만 본다 */
  long?: number;
  /** 여닫이를 당길 때 손잡이 옆에 비어야 하는 폭과, 벽에서의 깊이(117차). 둘 다 넣어야 본다 */
  side?: number;
  front?: number;
  /** 여닫이가 벽에 붙을 때까지 열린다(직각까지만이 아니라) */
  flat?: true;
  /** 두 짝 문은 두 짝을 다 연 폭으로 */
  pair?: true;
  /** 문짝이 도는 자리에서는 돌지 않게 */
  swing?: true;
  furniture?: true;
  /** 바닥판이 없는 방은 방의 밑면을 바닥으로 */
  base?: true;
}
export const WHEEL_NEEDS = ['wide', 'turn', 'step', 'slope', 'less'] as const;
type Key = (typeof WHEEL_NEEDS)[number] | 'ramp' | 'long' | 'side' | 'front';
/** 칸마다의 가장 작은 값과 큰 값(m, 물매는 비) */
export const WHEEL_SPAN: Readonly<Record<Key, readonly [number, number]>> = { wide: [0.4, 3], turn: [0.4, 6], step: [0, 0.1], slope: [0, 0.35], ramp: [0.4, 6], less: [0, 0.6], long: [0.4, 4], side: [0, 2], front: [0.1, 3] };
const TICKS = ['pair', 'swing', 'furniture', 'base', 'flat'] as const;
export type WheelTick = (typeof TICKS)[number];

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function wheelSetOf(x: unknown): WheelSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const nums = (Object.keys(WHEEL_SPAN) as Key[]).flatMap((k) => ((v) => (typeof v === 'number' && v >= WHEEL_SPAN[k][0] && v <= WHEEL_SPAN[k][1] ? [[k, v] as const] : []))(f[k]));
  return { ...Object.fromEntries(nums), ...Object.fromEntries(TICKS.flatMap((k) => (f[k] === true ? [[k, true as const]] : []))) };
}
export function readWheels(): WheelSet {
  try {
    return wheelSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepWheels(of: WheelSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
/** 물매의 글: 1/12 · 1:12는 비로, 나머지는 읽는 쪽에서 백분율로. 아니면 undefined */
export function ratioOf(text: string): number | undefined {
  const m = /^(\d{1,3}(?:\.\d{1,3})?)[/:](\d{1,3}(?:\.\d{1,3})?)$/.exec(text.normalize('NFKC').replace(/\s/g, ''));
  return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : undefined;
}
