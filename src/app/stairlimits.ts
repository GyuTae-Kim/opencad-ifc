/**
 * 계단에 댈 한계(92차, 순수 — DOM 없음): 단 높이 · 단 너비 · 폭 · 머리 위 높이 · 참 사이의 높이. 사용자가 넣은 값만 대 보고, 이 브라우저의 localStorage에 기억한다(파일마다가 아니라 하나).
 * 결정(2026-12-26): 법의 한계를 앱이 정해 주지 않는다. 나라와 쓰임과 사람의 수마다 다르다. 빈칸은 보지 않는다
 */
import type { StairRun } from './stairgauge';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.stairlimits';
export const LIMITS = ['rise', 'going', 'wide', 'head', 'drop'] as const;
export type Limit = (typeof LIMITS)[number];
/** 한계마다의 값(m) */
export type Limits = Partial<Record<Limit, number>>;
/** 이 값보다 크면 벗어난 것(나머지는 작으면) */
const MOST: ReadonlySet<Limit> = new Set(['rise', 'drop']);
/** 형상의 반올림(m) */
const SLACK = 5e-4;

export function readLimits(): Limits {
  try {
    const x = JSON.parse(safeLocalStorage()?.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(LIMITS.flatMap((k) => (typeof x?.[k] === 'number' && x[k] > 0 ? [[k, x[k]]] : [])));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepLimits(of: Limits): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}

/** 벗어난 것 하나: 무엇이, 가장 벗어난 값, 그런 데의 수와 가장 벗어난 데(단이나 면의 차례, 1부터 — 폭과 참의 것은 참이면 land) */
export interface Past {
  key: Limit;
  worst: number;
  count: number;
  at: number;
}
/** 길 하나의 값들과 그 자리(단이나 면의 차례, 1부터). 경사로에는 단이 없다. 돌음단의 너비는 좁은 쪽에서 잰 것까지 본다 */
export function valuesOf(run: StairRun): Record<Limit, { v: number; at: number }[]> {
  return {
    rise: run.kind === 'ramp' ? [] : run.rises.flatMap((v, i) => (v === null ? [] : [{ v, at: i + 1 }])),
    going: run.treads.flatMap((t, i) => (t.landing || t.slope !== undefined ? [] : [{ v: Math.min(t.going, t.inner ?? Infinity), at: i + 1 }])),
    wide: run.treads.map((t, i) => ({ v: t.landing ? Math.min(t.wide, t.going) : t.wide, at: i + 1 })),
    head: run.treads.flatMap((t, i) => (t.head ? [{ v: t.head.clear, at: i + 1 }] : [])),
    drop: run.flights.map((f) => ({ v: f.total, at: f.first + 1 })),
  };
}
/** 길 하나에서 한계를 벗어난 것들 */
export function pastOf(run: StairRun, limits: Limits): Past[] {
  const values = valuesOf(run);
  return LIMITS.flatMap((key): Past[] => {
    const limit = limits[key];
    if (limit === undefined) return [];
    const [sign, list] = [MOST.has(key) ? 1 : -1, values[key]];
    const over = list.filter((x) => (x.v - limit) * sign > SLACK);
    if (!over.length) return [];
    const worst = over.reduce((m, x) => ((x.v - m.v) * sign > 1e-6 ? x : m));
    return [{ key, worst: worst.v, count: over.length, at: worst.at }];
  });
}
