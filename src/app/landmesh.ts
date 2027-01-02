/**
 * 지금 땅의 세모들(134차, 순수 — DOM 없음): 점과 높이를 세모로 잇는 것과, 모형의 지형에서 위에서 보이는 면만 고르는 것. 땅의 셈은 landgauge.ts.
 *
 * - 점들은 들로네 세모로 잇는다: 세모의 바깥 원 속에 다른 점이 없게 이어 가늘고 긴 세모가 적다. 네 점이 한 원에 놓이면(반듯한 격자) 어느 대각선으로 이어도 들로네라, 사람이 볼 수 있게 이은 줄을 그린다.
 *   점들을 두른 볼록한 둘레의 밖은 모른다
 * - 지형은 눕거나 기운 면만 본다(곧게 선 옆면은 뺀다). 닫힌 덩이면 밑면도 뺀다: 세모의 감긴 쪽이 아니라, 반대쪽을 보는 면이 바로 위에 있는지로 안다
 * - 면이 위아래로 겹친 데는 위의 것을 땅으로 보고, 그 넓이와 두 면 사이의 부피와 가장 큰 높이 차를 함께 낸다: 아래의 것이 맞으면 그만큼 다르다
 * - 일의 양: 점의 수에 그 로그를 곱한 것 + 세모를 바로잡는 수. 겹침은 세모마다 그 상자에 걸친 세모
 */
import { type Box, meet } from './digshape';
import { clippedBy, halfOf, Land, placesOf, ringArea, type Spot, under } from './landgauge';

/** 같은 자리로 보는 거리(m) */
const SAME = 1e-3;

/** 점들을 세모로 이은 땅. 모두 한 줄에 놓였으면 null */
export function landOf(spots: readonly Spot[]): Land | null {
  const p = [...spots].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const n = p.length;
  /** 한 바퀴의 쪽(넓이의 두 배). 양수면 반시계 */
  const turn = (a: number, b: number, c: number): number => (p[b]![0] - p[a]![0]) * (p[c]![1] - p[a]![1]) - (p[c]![0] - p[a]![0]) * (p[b]![1] - p[a]![1]);
  const flat = (a: number, b: number, c: number): number => 1e-9 * (Math.hypot(p[b]![0] - p[a]![0], p[b]![1] - p[a]![1]) * Math.hypot(p[c]![0] - p[a]![0], p[c]![1] - p[a]![1]));
  let first = 2;
  while (first < n && Math.abs(turn(0, first - 1, first)) <= flat(0, first - 1, first)) first++;
  if (first >= n) return null;
  /** 세모의 귀 셋씩과, 변마다 맞은편 세모의 변(-1이면 가) */
  const tri: number[] = [];
  const twin: number[] = [];
  const tie = (a: number, b: number): void => {
    if (a >= 0) twin[a] = b;
    if (b >= 0) twin[b] = a;
  };
  const add = (a: number, b: number, c: number): number => (tri.push(a, b, c), twin.push(-1, -1, -1), tri.length - 3);
  /** 둘레(반시계): 점마다 다음 점과 앞 점, 점에서 나가는 변 */
  const [next, back, edge] = [new Int32Array(n), new Int32Array(n), new Int32Array(n).fill(-1)];
  const join = (a: number, b: number): void => void ((next[a] = b), (back[b] = a));
  // 처음의 한 줄과 첫 점으로 부채를 만든다
  const left = turn(0, first - 1, first) > 0;
  for (let i = 0; i + 1 < first; i++) {
    const t = left ? add(i, i + 1, first) : add(i + 1, i, first);
    // t는 i → i+1(또는 거꾸로), t+1은 끝점 → first, t+2는 first → 첫 점
    if (i) left ? tie(t + 2, t - 3 + 1) : tie(t + 1, t - 3 + 2);
    if (left) edge[i] = t;
    else edge[i + 1] = t;
  }
  for (let i = 0; i + 1 < first; i++) left ? join(i, i + 1) : join(i + 1, i);
  const last = tri.length - 3;
  if (left) (join(first - 1, first), join(first, 0), (edge[first - 1] = last + 1), (edge[first] = 2));
  else (join(0, first), join(first, first - 1), (edge[0] = 1), (edge[first] = last + 2));
  /** 변을 바로잡는다: 맞은편 점이 바깥 원의 속이면 대각선을 바꾼다 */
  const settle = (start: number): void => {
    const todo = [start];
    while (todo.length) {
      const a = todo.pop()!;
      const b = twin[a]!;
      if (b < 0) continue;
      const [a0, b0] = [a - (a % 3), b - (b % 3)];
      const [an, ap, bn, bp] = [a0 + ((a + 1) % 3), a0 + ((a + 2) % 3), b0 + ((b + 1) % 3), b0 + ((b + 2) % 3)];
      // 변 a는 i → j, 세모 a의 맞은편 점 k와 세모 b의 맞은편 점 m
      const [i, j, k, m] = [tri[a]!, tri[an]!, tri[ap]!, tri[bp]!];
      const rel = (q: number): [number, number, number] => ((x, y) => [x, y, x * x + y * y])(p[q]![0] - p[m]![0], p[q]![1] - p[m]![1]);
      const [[x1, y1, r1], [x2, y2, r2], [x3, y3, r3]] = [rel(i), rel(j), rel(k)];
      const inside = x1 * (y2 * r3 - y3 * r2) - y1 * (x2 * r3 - x3 * r2) + r1 * (x2 * y3 - x3 * y2);
      const size = Math.max(r1, r2, r3);
      if (!(inside > 1e-10 * size * size)) continue;
      // 바꾼 뒤의 두 세모가 다 반시계일 때만(반올림)
      if (turn(k, i, m) <= 0 || turn(m, j, k) <= 0) continue;
      const [ean, eap, ebn, ebp] = [twin[an]!, twin[ap]!, twin[bn]!, twin[bp]!];
      // 세모 a는 k → i → m, 세모 b는 m → j → k
      [tri[a0], tri[a0 + 1], tri[a0 + 2]] = [k, i, m];
      [tri[b0], tri[b0 + 1], tri[b0 + 2]] = [m, j, k];
      const put = (own: number, other: number, from: number): void => {
        tie(own, other);
        if (other < 0) ((twin[own] = -1), (edge[from] = own));
      };
      put(a0, eap, k);
      put(a0 + 1, ebn, i);
      put(b0, ebp, m);
      put(b0 + 1, ean, j);
      tie(a0 + 2, b0 + 2);
      todo.push(a0, a0 + 1, b0, b0 + 1);
    }
  };
  for (let t = 0; t < tri.length; t++) settle(t);
  let newest = first;
  for (let v = first + 1; v < n; v++) {
    // 바로 앞에 넣은 점은 늘 둘레에 있고, 새 점은 그 오른쪽이다
    const made: number[] = [];
    let [a, b] = [newest, newest];
    while (turn(back[a]!, a, v) < 0 - flat(back[a]!, a, v)) {
      const q = back[a]!;
      const t = add(a, q, v);
      // t는 a → q(둘레의 변 q → a의 맞은편), t+1은 q → v, t+2는 v → a
      tie(t, edge[q]!);
      if (made.length) tie(t + 2, made.at(-1)! + 1);
      made.push(t);
      a = q;
    }
    const [lastBack, countBack] = [made.at(-1), made.length];
    let lastFore = -1;
    while (turn(b, next[b]!, v) < 0 - flat(b, next[b]!, v)) {
      const q = next[b]!;
      const t = add(q, b, v);
      // t는 q → b, t+1은 b → v, t+2는 v → q
      tie(t, edge[b]!);
      if (lastFore >= 0) tie(t + 1, lastFore + 2);
      else if (countBack) tie(t + 1, made[0]! + 2);
      made.push(t);
      lastFore = t;
      b = q;
    }
    if (!made.length) continue;
    newest = v;
    join(a, v);
    join(v, b);
    // a → v는 마지막 뒤쪽 세모의 t+1, v → b는 마지막 앞쪽 세모의 t+2
    edge[a] = lastBack === undefined ? made[0]! + 1 : lastBack + 1;
    edge[v] = lastFore < 0 ? made[0]! + 2 : lastFore + 2;
    for (const t of made) settle(t);
  }
  const T: number[] = [];
  for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) T.push(...p[tri[t + k]!]!);
  return new Land(Float64Array.from(T));
}
/** 같은 자리에 적힌 점들: 높이가 같으면 하나만 남기고, 다르면 그 차례 둘 */
export function spotsIn(all: readonly Spot[]): { spots: Spot[] } | { twice: [number, number] } {
  const order = all.map((_, i) => i).sort((a, b) => all[a]![0] - all[b]![0] || all[a]![1] - all[b]![1]);
  const gone = new Set<number>();
  for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length && all[order[j]!]![0] - all[order[i]!]![0] < SAME; j++) {
    const [a, b] = [order[i]!, order[j]!];
    if (Math.abs(all[a]![1] - all[b]![1]) >= SAME) continue;
    if (Math.abs(all[a]![2] - all[b]![2]) >= SAME) return { twice: [Math.min(a, b), Math.max(a, b)] };
    gone.add(Math.max(a, b));
  }
  return { spots: all.filter((_, i) => !gone.has(i)) };
}

/** 지형에서 얻은 땅 */
export interface Terrain {
  land: Land;
  /** 면이 위아래로 겹친 데: 넓이, 두 면 사이의 부피, 가장 큰 높이 차 */
  twice: { area: number; volume: number; most: number };
}
/** 이보다 선 세모는 옆면이다(위에서 본 넓이 ÷ 제 넓이) */
const STEEP = 1e-3;
/** 지형의 세모들(것마다 점 xyz 셋씩)에서 위에서 보이는 면. 누운 면이 없으면 null */
export function terrainOf(soups: readonly ArrayLike<number>[]): Terrain | null {
  const T: number[] = [];
  for (const P of soups) {
    /** 위를 보는 것과 밑을 보는 것 */
    const sides: [number[], number[]] = [[], []];
    for (let o = 0; o + 8 < P.length; o += 9) {
      const [ux, uy, uz, vx, vy, vz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
      const twice = ux * vy - vx * uy;
      const whole = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, twice);
      if (Math.abs(twice) > 1e-8 && Math.abs(twice) >= STEEP * whole) sides[twice > 0 ? 0 : 1].push(o);
    }
    if (!sides[0].length || !sides[1].length) {
      for (const o of sides.flat()) put(T, P, o);
      continue;
    }
    // 반대쪽을 보는 면이 바로 위에 있으면 덩이의 밑면이다. 면 하나로 그린 지형에 뒤집힌 세모가 섞인 것과, 안팎이 뒤집힌 덩이도 이렇게 가린다
    const lands = sides.map((l) => ((own: number[]) => (l.forEach((o) => put(own, P, o)), new Land(Float64Array.from(own))))([]));
    sides.forEach((l, k) => {
      for (const o of l) {
        const mid = (d: number): number => (P[o + d]! + P[o + 3 + d]! + P[o + 6 + d]!) / 3;
        if (!(lands[1 - k]!.at(mid(0), mid(1)) > mid(2) + 1e-6)) put(T, P, o);
      }
    });
  }
  return T.length ? topOf(T) : null;
}
/** 세모 하나를 반시계로 */
function put(out: number[], P: ArrayLike<number>, o: number): void {
  const twice = (P[o + 3]! - P[o]!) * (P[o + 7]! - P[o + 1]!) - (P[o + 6]! - P[o]!) * (P[o + 4]! - P[o + 1]!);
  for (const e of twice > 0 ? [0, 3, 6] : [0, 6, 3]) out.push(P[o + e]!, P[o + e + 1]!, P[o + e + 2]!);
}
/** 겹친 데에서 위의 것만 남긴다 */
function topOf(T: number[]): Terrain {
  const land = new Land(Float64Array.from(T));
  const rings = Array.from({ length: land.count }, (_, t) => land.ring(t));
  const boxes = rings.map((r): Box => [Math.min(r[0]!, r[2]!, r[4]!), Math.min(r[1]!, r[3]!, r[5]!), Math.max(r[0]!, r[2]!, r[4]!), Math.max(r[1]!, r[3]!, r[5]!)]);
  const places = placesOf(boxes);
  const laps = new Map<number, number[]>();
  const twice = { area: 0, volume: 0, most: 0 };
  for (let i = 0; i < rings.length; i++) for (const j of places(boxes[i]!)) {
    if (j <= i || !meet(boxes[i]!, boxes[j]!)) continue;
    const both = clippedBy(rings[i]!, rings[j]!);
    // 맞닿은 세모가 반올림으로 스친 것은 겹친 것이 아니다
    if (both.length < 6 || ringArea(both) < Math.max(1e-6, 1e-6 * Math.min(ringArea(rings[i]!), ringArea(rings[j]!)))) continue;
    (laps.get(i) ?? laps.set(i, []).get(i)!).push(j);
    (laps.get(j) ?? laps.set(j, []).get(j)!).push(i);
  }
  if (!laps.size) return { land, twice };
  const out: number[] = [];
  const keep = (t: number, p: readonly number[]): void => {
    const [a, b, c] = land.plane(t);
    const z = (k: number): number => a * p[k]! + b * p[k + 1]! + c;
    for (let i = 2; i + 3 < p.length; i += 2) if (Math.abs(ringArea([p[0]!, p[1]!, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!])) > 1e-9) out.push(p[0]!, p[1]!, z(0), p[i]!, p[i + 1]!, z(i), p[i + 2]!, p[i + 3]!, z(i + 2));
  };
  for (let t = 0; t < rings.length; t++) {
    let parts: number[][] = [rings[t]!];
    const [a, b, c] = land.plane(t);
    for (const o of laps.get(t) ?? []) {
      const [d, e, f] = land.plane(o);
      const by = rings[o]!;
      const left: number[][] = [];
      for (const part of parts) {
        // 겹친 데의 바깥: 세모 o의 변마다 그 밖의 쪽
        let rest = part;
        for (let i = 0, j = by.length - 2; i < by.length && rest.length >= 6; j = i, i += 2) {
          const [nx, ny] = [by[j + 1]! - by[i + 1]!, by[i]! - by[j]!];
          const k = 0 - nx * by[j]! - ny * by[j + 1]!;
          const outside = halfOf(rest, 0 - nx, 0 - ny, 0 - k);
          if (outside.length >= 6 && ringArea(outside) > 1e-10) left.push(outside);
          rest = halfOf(rest, nx, ny, k);
        }
        if (rest.length < 6 || ringArea(rest) < 1e-10) continue;
        // 겹친 데에서는 이것이 더 높은 쪽만. 꼭 같으면 앞의 것
        let level = true;
        for (let i = 0; i < rest.length; i += 2) if (Math.abs((a - d) * rest[i]! + (b - e) * rest[i + 1]! + c - f) > 1e-6) level = false;
        const over = level ? (t < o ? rest : []) : halfOf(rest, a - d, b - e, c - f);
        if (over.length >= 6 && ringArea(over) > 1e-10) left.push(over);
      }
      parts = left;
    }
    for (const part of parts) keep(t, part);
    // 겹친 데의 크기는 짝마다 한 번: 여러 겹이면 짝의 합이라 모자라지 않는다
    for (const o of laps.get(t) ?? []) if (o > t) {
      const both = clippedBy(rings[t]!, rings[o]!);
      const [d, e, f] = land.plane(o);
      const most = both.reduce((m, v, k) => (k % 2 ? m : Math.max(m, Math.abs((a - d) * v + (b - e) * both[k + 1]! + c - f))), 0);
      if (most < SAME) continue;
      twice.area += ringArea(both);
      twice.most = Math.max(twice.most, most);
      twice.volume += under(halfOf(both, a - d, b - e, c - f), a - d, b - e, c - f) + under(halfOf(both, d - a, e - b, f - c), d - a, e - b, f - c);
    }
  }
  return { land: new Land(Float64Array.from(out)), twice };
}
