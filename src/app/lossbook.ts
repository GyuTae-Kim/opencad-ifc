/**
 * 방마다의 열손실(107차)에 사용자가 넣은 값(순수 — DOM 없음): 온도 · 환기 횟수 · 공기의 열용량 · 여유율. 면을 재는 것은 lossgauge.ts, 셈은 lossjobs.ts, 넣는 칸은 lossdlg.ts. 켜와 열관류율과 ψ와 난방하지 않는 방의 이름은 열관류율 표(thermbook.ts)에 넣은 것을 그대로 쓴다.
 *
 * - 앱은 지역의 기온이나 규격의 온도와 횟수를 적지 않는다. 넣지 않으면 그 몫을 셈하지 않고 무엇이 없는지 말한다
 * - 공기의 열용량만 처음 값이 있다: 1.2 kg/m³ × 1.006 kJ/(kg·K) ÷ 3.6 = 0.335 Wh/(m³·K). 20 °C쯤의 마른 공기의 물성에서 스스로 셈한 것이다(결정 2026-12-27). 쓰는 규격의 값이 다르면 고친다
 * - 방마다 다른 온도와 횟수는 방에 붙인 글로 기억한다(areagroups.ts RoomGroups — GlobalId로, 없으면 층과 번호와 이름으로)
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 파일에는 적지 않는다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.heatloss';
export const AIR_HEAT = 0.335;
/** 방에 붙인 온도와 환기 횟수를 기억하는 열쇠 */
export const TEMPS_KEY = 'opencad-ifc.roomtemps';
export const CHANGES_KEY = 'opencad-ifc.roomairs';

export interface LossSet {
  /** 따로 정하지 않은 방의 온도, 바깥의 온도, 땅의 온도(°C) */
  inside?: number;
  outside?: number;
  earth?: number;
  /** 따로 정하지 않은 방의 환기 횟수(1/h) */
  change?: number;
  /** 공기의 열용량(Wh/(m³·K)). 없으면 AIR_HEAT */
  air?: number;
  /** 여유율(%) */
  spare?: number;
}
const LEAST: Readonly<Record<keyof LossSet, number>> = { inside: -273.15, outside: -273.15, earth: -273.15, change: 0, air: 0, spare: 0 };
/** 넣을 수 있는 가장 작은 값 */
export const leastOf = (key: keyof LossSet): number => LEAST[key];

/** 방에 붙인 글에서 수를. 읽을 수 없으면 undefined */
export function roomValue(text: string | undefined): number | undefined {
  const s = text?.replace(/[−–]/g, '-').replace(',', '.').trim();
  const v = s && /^-?\d{1,4}(\.\d{1,4})?$/.test(s) ? Number(s) : NaN;
  return Number.isFinite(v) ? v : undefined;
}
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function lossSetOf(x: unknown): LossSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return Object.fromEntries((Object.keys(LEAST) as (keyof LossSet)[]).flatMap((k) => ((v) => (typeof v === 'number' && Number.isFinite(v) && v >= LEAST[k] ? [[k, v]] : []))(f[k])));
}
export function readLoss(): LossSet {
  try {
    return lossSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepLoss(of: LossSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
