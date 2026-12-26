/**
 * 구멍 도면(100차)에 사용자가 넣은 값을 기억한다(순수 — DOM 없음). 넣는 칸은 holedlg.ts, 셈은 holegauge.ts.
 *
 * - 결정(2026-12-26): 여유도, 묶는 거리도, 보에 남길 춤도 앱이 정하지 않는다. 처음에는 여유 0에 묶지 않고 한계는 비어 있다. 이 브라우저에 하나이고 파일에는 적지 않는다
 * - 여유는 관의 갈래와 크기마다 다르게 넣을 수 있다(101차): 갈래를 고른 줄이 고르지 않은 줄보다 먼저이고, 크기가 맞는 줄 가운데 가장 작은 것까지인 줄을 쓴다. 맞는 줄이 없으면 처음의 여유다
 * - 높이는 층 바닥에서 구멍의 밑 · 가운데 · 위 가운데 고른 것을 치수로 적고, 표에는 셋을 모두 적는다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.holes';
export const LEVELS = ['low', 'mid', 'high'] as const;
export type Level = (typeof LEVELS)[number];
/** 여유를 다르게 넣는 관의 갈래. cable은 전선관 · 케이블 트레이 · 케이블이다 */
export const HOLE_KINDS = ['pipe', 'duct', 'cable'] as const;
export type HoleKind = (typeof HOLE_KINDS)[number];
/** 여유 하나(m): 어느 갈래의(없으면 모두), 지름이나 긴 변이 얼마까지인(없으면 모두) 관에 */
export interface SpareRule {
  kind?: HoleKind;
  to?: number;
  spare: number;
}
/** 모두 m: 구멍의 사방에 더할 여유, 구멍 하나로 묶을 거리(없으면 묶지 않는다), 치수로 적을 높이, 보의 위아래에 남길 춤과 보의 끝에서의 거리(없으면 견주지 않는다) */
export interface HoleSet {
  spare: number;
  by?: SpareRule[];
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
  const by = (Array.isArray(f.by) ? f.by : []).flatMap((r: unknown): SpareRule[] => {
    const o = (r ?? {}) as Record<string, unknown>;
    const [kind, to] = [HOLE_KINDS.find((k) => k === o.kind), typeof o.to === 'number' && Number.isFinite(o.to) && o.to > 0 ? o.to : undefined];
    // 모르는 갈래나 크기의 줄을 모두에 쓰지 않는다
    if (typeof o.spare !== 'number' || !Number.isFinite(o.spare) || o.spare < 0 || (o.kind !== undefined && !kind) || (o.to !== undefined && to === undefined)) return [];
    return [{ ...(kind ? { kind } : {}), ...(to === undefined ? {} : { to }), spare: o.spare }];
  });
  return { spare: real('spare') ?? 0, ...(by.length ? { by } : {}), level: LEVELS.find((l) => l === f.level) ?? 'mid', ...(join === undefined ? {} : { join }), ...(rest === undefined ? {} : { rest }), ...(end === undefined ? {} : { end }) };
}
/** 그 갈래와 크기(m)의 관에 더할 여유 */
export function spareOf({ spare, by = [] }: Pick<HoleSet, 'spare' | 'by'>, kind: HoleKind | undefined, size: number): number {
  const fit = (own: boolean): SpareRule | undefined => by.filter((r) => (own ? kind && r.kind === kind : !r.kind) && size <= (r.to ?? Infinity) + 5e-5).sort((a, b) => (a.to ?? Infinity) - (b.to ?? Infinity))[0];
  return (fit(true) ?? fit(false))?.spare ?? spare;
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
