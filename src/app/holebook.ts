/**
 * 구멍 도면(100차)에 사용자가 넣은 값을 기억한다(순수 — DOM 없음). 넣는 칸은 holedlg.ts, 셈은 holegauge.ts.
 *
 * - 결정(2026-12-26): 여유도, 묶는 거리도, 보에 남길 춤도 앱이 정하지 않는다. 처음에는 여유 0에 묶지 않고 한계는 비어 있다. 이 브라우저에 하나이고 파일에는 적지 않는다
 * - 높이는 층 바닥에서 구멍의 밑 · 가운데 · 위 가운데 고른 것을 치수로 적고, 표에는 셋을 모두 적는다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.holes';
export const LEVELS = ['low', 'mid', 'high'] as const;
export type Level = (typeof LEVELS)[number];
/** 모두 m: 구멍의 사방에 더할 여유, 구멍 하나로 묶을 거리(없으면 묶지 않는다), 치수로 적을 높이, 보의 위아래에 남길 춤과 보의 끝에서의 거리(없으면 견주지 않는다) */
export interface HoleSet {
  spare: number;
  join?: number;
  level: Level;
  rest?: number;
  end?: number;
}
/** 읽은 것에서. 0보다 작은 수와 모르는 것은 버린다 */
export function holeSetOf(x: unknown): HoleSet {
  const f = (x ?? {}) as Record<string, unknown>;
  const real = (k: string, least = 0): number | undefined => (typeof f[k] === 'number' && Number.isFinite(f[k]) && f[k] >= least ? f[k] : undefined);
  const [join, rest, end] = [real('join'), real('rest', 1e-6), real('end', 1e-6)];
  return { spare: real('spare') ?? 0, level: LEVELS.find((l) => l === f.level) ?? 'mid', ...(join === undefined ? {} : { join }), ...(rest === undefined ? {} : { rest }), ...(end === undefined ? {} : { end }) };
}
export function readHoles(): HoleSet {
  try {
    return holeSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return holeSetOf(null);
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepHoles(of: HoleSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
