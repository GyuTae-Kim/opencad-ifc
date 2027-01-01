/**
 * 곧게 이어진 관 하나에 행거를 놓는 셈(126차, 순수 — DOM 없음). 자리는 관을 따라 처음 끝에서 잰 거리(m)다. 어디에 달 수 있는지(free)와 끝마다 첫 행거가 들어야 하는 거리(lead)는 부르는 쪽(hangjobs.ts)이 준다.
 *
 * - 가장 적은 수: 처음 끝에서 들 수 있는 가장 먼 자리, 거기서 간격 안의 가장 먼 자리를 차례로 고른다. 멀리 갈수록 다음에 닿는 데도 멀어지므로 이것이 가장 적다
 * - 고르게: 그 수로 사이마다 저마다의 한계에 같은 몫이 되게 나눈 자리에서 가장 가까운, 달 수 있는 자리다. 자리마다 앞뒤로 남은 수로 닿을 수 있는 범위 안에서만 고르므로 간격을 넘지 않는다
 * - 달 수 없는 데가 간격보다 길면 그 두 가에 하나씩 달고 그 사이를 넘긴 것(void)으로 준다: 넘겼는데 됐다고 하지 않는다
 * - 크기가 달라지는 관(리듀서)은 두 행거 사이에 걸친 것 가운데 가장 좁은 간격을 따른다
 * - 이미 그려진 행거(fixed)는 그 자리에 두고 모자란 데만 더한다
 * - 일의 양: 행거의 수 × 달 수 있는 데의 수
 */
export type Stretch = readonly [from: number, to: number];
/** 간격이 같은 한 도막 */
export interface HangPart {
  from: number;
  to: number;
  gap: number;
}
export interface HangLineIn {
  long: number;
  /** 처음 끝에서부터. 사이가 떨어진 데는 이음쇠다 */
  parts: readonly HangPart[];
  /** 두 끝에서 첫 행거까지 가장 먼 거리 */
  lead: readonly [number, number];
  /** 달 수 있는 데(차례로, 겹치지 않음) */
  free: readonly Stretch[];
  fixed?: readonly number[];
}
/** 달 데가 없어 넘긴 사이: 두 행거 사이, 또는 끝(end)에서 첫 행거까지. 하나도 달 수 없으면 온 길이이고 end가 both다 */
export interface HangVoid {
  from: number;
  to: number;
  /** 넘지 말 거리 */
  most: number;
  end?: 0 | 1 | 'both';
}
export interface HangPlan {
  at: { t: number; fixed?: true }[];
  voids: HangVoid[];
}
/** 형상의 끝자리(m): 그려진 행거와 관의 끝이 이만큼 어긋나도 같은 자리다 */
const E = 5e-5;
/** t에서 간격을 넘지 않고 갈 수 있는 가장 먼 자리 */
export function reachFrom(parts: readonly HangPart[], t: number): number {
  let far = Infinity;
  for (const p of parts) {
    if (p.to <= t + E) continue;
    if (p.from >= far - E) break;
    far = Math.min(far, Math.max(p.from, t + p.gap));
  }
  return far;
}
const turned = (long: number, l: readonly Stretch[]): Stretch[] => [...l].reverse().map(([a, b]) => [long - b, long - a]);
/** hi까지의 가장 먼 달 수 있는 자리(lo보다 뒤). 없으면 undefined */
function lastIn(free: readonly Stretch[], lo: number, hi: number): number | undefined {
  for (let i = free.length - 1; i >= 0; i--) {
    const [a, b] = free[i]!;
    if (a <= hi + E) return ((t) => (t > lo + E ? t : undefined))(Math.max(a, Math.min(b, hi)));
  }
  return undefined;
}
/** lo와 hi 사이에서 q에 가장 가까운 달 수 있는 자리 */
function nearIn(free: readonly Stretch[], q: number, lo: number, hi: number): number | undefined {
  let best: number | undefined;
  for (const [a, b] of free) {
    const [x, y] = [Math.max(a, lo), Math.min(b, hi)];
    if (x > y + E) continue;
    const t = Math.max(x, Math.min(Math.max(x, y), q));
    if (best === undefined || Math.abs(t - q) < Math.abs(best - q) - E) best = t;
  }
  return best;
}
/** 한 쪽의 처음: 행거가 있는 자리거나, 끝에서 첫 행거까지의 거리 */
type Start = { at: number } | { lead: number };

/** a에서 b까지를 채우는 가장 적은 자리들(멀리 가며). 닿지 못하면 거기서 그치고 stuck이다 */
function greedy(parts: readonly HangPart[], free: readonly Stretch[], a: Start, done: (t: number | null) => boolean, most: number): { list: number[]; stuck: boolean } {
  const list: number[] = [];
  let t = 'at' in a ? a.at : null;
  while (!done(t)) {
    const next: number | undefined = lastIn(free, t ?? -Infinity, Math.min(most, t === null ? (a as { lead: number }).lead : reachFrom(parts, t)));
    if (next === undefined) return { list, stuck: true };
    list.push((t = next));
  }
  return { list, stuck: false };
}

export function placeHangs({ long, parts, lead, free, fixed = [] }: HangLineIn): HangPlan {
  const back = [...parts].reverse().map((p): HangPart => ({ from: long - p.to, to: long - p.from, gap: p.gap }));
  const rear = turned(long, free);
  const at: HangPlan['at'] = [];
  const voids: HangVoid[] = [];
  const own = [...fixed].sort((x, y) => x - y).filter((t, i, l) => !i || t - l[i - 1]! > 1e-3);
  /** 두 자리(없으면 끝) 사이를 고르게 */
  const fill = (a: Start, b: Start): void => {
    const end = 'at' in b ? b.at : long;
    const done = (t: number | null): boolean => ('at' in b ? (t === null ? b.at <= (a as { lead: number }).lead + E : reachFrom(parts, t) >= b.at - E) : t !== null && t >= long - b.lead - E);
    const { list } = greedy(parts, free, a, done, end);
    const n = list.length;
    if (!n) return;
    // 뒤에서 온 자리들: 남은 수로 끝에 닿으려면 적어도 여기까지는 와야 한다
    const less = greedy(back, rear, 'at' in b ? { at: long - b.at } : b, (t) => t !== null && ('at' in a ? reachFrom(back, t) >= long - a.at - E : t >= long - a.lead - E), 'at' in a ? long - a.at : long).list.map((t) => long - t).reverse();
    // 막힌 것이 없을 때 갈 수 있는 끝까지를 한계로 보고 고르게 줄인다
    const o = 'at' in a ? a.at : 0;
    const span: number[] = [];
    const step = (t: number): number => ((r) => (r < Infinity ? r : t + (parts.at(-1)?.gap ?? 1)))(reachFrom(parts, t));
    let t = 'at' in a ? step(a.at) : a.lead;
    for (let i = 0; i < n; i++) (span.push(t), (t = step(t)));
    const top = 'at' in b ? t : span[n - 1]! + b.lead;
    const k = (end - o) / (top - o);
    let was: number | null = 'at' in a ? a.at : null;
    for (let i = 0; i < n; i++) {
      const hi = Math.min(list[i]!, was === null ? Infinity : reachFrom(parts, was));
      const p: number = nearIn(free, o + (span[i]! - o) * k, Math.max(less[i] ?? 0, was === null ? 0 : was + E), hi) ?? list[i]!;
      at.push({ t: (was = p) });
    }
  };
  /** 막힌 사이의 두 가에 하나씩 두며 a에서 b까지 */
  const cross = (a: Start, b: Start): void => {
    const stop = 'at' in b ? b.at : long;
    for (let from = a; ; ) {
      const done = (t: number | null): boolean => ('at' in b ? (t === null ? b.at <= (from as { lead: number }).lead + E : reachFrom(parts, t) >= b.at - E) : t !== null && t >= long - b.lead - E);
      const { list, stuck } = greedy(parts, free, from, done, stop);
      if (!stuck) return fill(from, b);
      const last = list.at(-1) ?? ('at' in from ? from.at : null);
      const next = free.map(([x, y]) => (last === null ? x : Math.max(x, y > last + E ? last + E : x))).find((x) => x > (last ?? -Infinity) + E / 2 && x < stop - E);
      const most = last === null ? (from as { lead: number }).lead : reachFrom(parts, last) - last;
      if (list.length) (fill(from, { at: last! }), at.push({ t: last! }));
      const to = next ?? stop;
      if (last === null && next === undefined && !('at' in b)) return void voids.push({ from: 0, to: long, most, end: 'both' });
      voids.push({ from: last ?? 0, to, most: next === undefined && !('at' in b) ? b.lead : most, ...(last === null ? { end: 0 as const } : next === undefined && !('at' in b) ? { end: 1 as const } : {}) });
      if (next === undefined) return;
      at.push({ t: next });
      from = { at: next };
      if ('at' in b ? reachFrom(parts, next) >= b.at - E : next >= long - b.lead - E) return;
    }
  };
  own.forEach((t, i) => {
    cross(i ? { at: own[i - 1]! } : { lead: lead[0] }, { at: t });
    at.push({ t, fixed: true });
  });
  cross(own.length ? { at: own.at(-1)! } : { lead: lead[0] }, { lead: lead[1] });
  at.sort((x, y) => x.t - y.t);
  return { at, voids };
}
