/**
 * 평면의 도형들을 더하고 빼고 겹친 데의 둘레(91차, 순수 — DOM 없음): 층의 넓이의 표(areagauge.ts)가 벽의 단면 · 바닥판의 그림자 · 재는 선을 견줄 때 쓴다.
 *
 * - 도형은 방향이 있는 토막들이다(x0, y0, x1, y1 차례 — 속이 왼쪽). 고리로 잇지 않아도 되고 서로 겹쳐도 된다: 점이 속인지는 감은 수로 안다
 * - 토막들을 서로 만나는 자리에서 모두 나누고, 나눈 토막마다 양옆의 점이 속인지 물어 한쪽만 속인 것을 남긴다. 그래서 답은 넣은 좌표 그대로이고, 칸이나 표본으로 어림하지 않는다
 * - 0.03 mm 안의 점은 하나로 본다(그물이 float32다. 원점에서 먼 층은 그 반올림만큼). 그만큼 작은 도형이 생기면 토막의 양옆을 잘못 물어 둘레가 끊길 수 있다: 가까운 끝끼리 잇고, 1 cm 안에 짝이 없으면
 *   하나로 보는 거리를 바꿔 다시 한다(많아야 네 번). 그래도 끊기면 답하지 않는다(null)
 * - 일의 양: 토막마다 그 곁의 토막의 수, 나눈 토막마다 같은 높이에 걸친 토막의 수
 */
import { mergeNodes, type Paced } from './plancut';
import { Near } from './shelf';

type P2 = [number, number];
/** 방향이 있는 토막들(속이 왼쪽) */
export type Segs = number[];
/** 다듬은 고리들(점 x, y 차례 — 바깥은 반시계, 구멍은 시계 방향) */
export type Loops = number[][];

const TOL = 3e-5;
/** 한 직선에 놓인 것으로 보는 거리(m) */
const FLAT = 2e-4;
/** 끊긴 고리를 잇는 가장 먼 거리(m) */
const MEND = 0.01;

/** 고리(속이 왼쪽)를 토막들로 */
export const segsOf = (p: readonly number[], out: Segs = []): Segs => {
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) out.push(p[j]!, p[j + 1]!, p[i]!, p[i + 1]!);
  return out;
};
/** 부호 있는 넓이 */
export function areaOf(segs: readonly number[]): number {
  const [ox, oy] = [segs[0] ?? 0, segs[1] ?? 0];
  let s = 0;
  for (let i = 0; i + 3 < segs.length; i += 4) s += (segs[i]! - ox) * (segs[i + 3]! - oy) - (segs[i + 2]! - ox) * (segs[i + 1]! - oy);
  return s / 2;
}
export function lengthOf(segs: readonly number[]): number {
  let s = 0;
  for (let i = 0; i + 3 < segs.length; i += 4) s += Math.hypot(segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!);
  return s;
}

/** 점이 도형의 속인지(감은 수가 0보다 크다). 토막을 높이마다 나눠 담는다 */
export class Cover {
  private readonly rows: number[][] = [];
  private readonly low: number;
  private readonly step: number;
  constructor(private readonly segs: readonly number[]) {
    let [a, b] = [Infinity, -Infinity];
    for (let i = 1; i < segs.length; i += 2) (a = Math.min(a, segs[i]!)), (b = Math.max(b, segs[i]!));
    const n = Math.max(1, Math.min(1024, segs.length >> 3));
    this.low = a;
    this.step = (b - a) / n || 1;
    for (let i = 0; i + 3 < segs.length; i += 4) {
      const [p, q] = [this.row(Math.min(segs[i + 1]!, segs[i + 3]!)), this.row(Math.max(segs[i + 1]!, segs[i + 3]!))];
      for (let r = p; r <= q; r++) (this.rows[r] ??= []).push(i);
    }
  }
  private row(y: number): number {
    return Math.floor((y - this.low) / this.step);
  }
  has(x: number, y: number): boolean {
    let n = 0;
    const s = this.segs;
    for (const i of this.rows[this.row(y)] ?? []) {
      const [y0, y1] = [s[i + 1]!, s[i + 3]!];
      if (y0 <= y === y1 <= y) continue;
      if (s[i]! + ((s[i + 2]! - s[i]!) * (y - y0)) / (y1 - y0) > x) n += y1 > y0 ? 1 : -1;
    }
    return n > 0;
  }
}

type Inside = (has: (g: number) => boolean) => boolean;
/** 도형들(groups)에 견줘 inside가 참인 데의 둘레. inside는 어느 도형들에 들었는지를 받는다. 고리가 이어지지 않으면 null */
export function* outlineOf(groups: readonly Segs[], inside: Inside): Paced<Segs | null> {
  let far = 0;
  for (const g of groups) for (const v of g) far = Math.max(far, Math.abs(v));
  const covers = groups.map((g) => new Cover(g));
  for (const by of [1, 2.7, 0.6, 5]) {
    const got = yield* outlined(groups, covers, inside, Math.max(TOL, far * 2 ** -20) * by);
    if (got) return got;
  }
  return null;
}
function* outlined(groups: readonly Segs[], covers: readonly Cover[], inside: Inside, tol: number): Paced<Segs | null> {
  const { xs, ys, node } = mergeNodes(tol);
  const ends: [number, number][] = [];
  const seen = new Set<string>();
  for (const g of groups)
    for (let i = 0; i + 3 < g.length; i += 4) {
      const [p, q] = [node(g[i]!, g[i + 1]!), node(g[i + 2]!, g[i + 3]!)];
      const key = p < q ? `${p},${q}` : `${q},${p}`;
      if (p !== q && !seen.has(key)) (seen.add(key), ends.push([p, q]));
    }
  const flat = ends.flatMap(([p, q]) => [xs[p]!, ys[p]!, xs[q]!, ys[q]!]);
  const near = new Near(flat);
  yield;
  /** 만나는 자리에서 나눈 토막들 */
  const bits = new Map<string, [number, number]>();
  for (const [i, [p, q]] of ends.entries()) {
    if (i % 64 === 63) yield;
    const [ax, ay, bx, by] = [xs[p]!, ys[p]!, xs[q]!, ys[q]!];
    const l = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / l, (by - ay) / l];
    const at: [number, number][] = [[0, p], [l, q]];
    for (const j of near.at([Math.min(ax, bx) - tol, Math.min(ay, by) - tol, Math.max(ax, bx) + tol, Math.max(ay, by) + tol])) {
      if (j === i * 4) continue;
      const pair = ends[j / 4]!;
      const [s0, t0, s1, t1] = pair.flatMap((n) => ((x, y) => [x * ux + y * uy, y * ux - x * uy])(xs[n]! - ax, ys[n]! - ay)) as [number, number, number, number];
      const on = [[s0, t0], [s1, t1]].map(([s, t], n) => Math.abs(t!) <= tol && s! > -tol && s! < l + tol && (at.push([s!, pair[n]!]), true));
      if (on.some(Boolean) || t0 > 0 === t1 > 0) continue;
      // 거의 겹친 두 토막이 만나는 자리는 반올림에 따라 멀리 달라진다: 이 토막의 폭에서 줄곧 붙어 있으면 만나는 것이 아니다
      const beside = (at_: number): number => Math.abs(t0 + ((t1 - t0) * (Math.min(Math.max(at_, Math.min(s0, s1)), Math.max(s0, s1)) - s0)) / (s1 - s0));
      if (Math.abs(s1 - s0) > tol && beside(0) <= tol && beside(l) <= tol) continue;
      const s = s0 + ((s1 - s0) * t0) / (t0 - t1);
      if (s > 0 && s < l) at.push([s, node(ax + ux * s, ay + uy * s)]);
    }
    at.sort((a, b) => a[0] - b[0]);
    for (let n = 1; n < at.length; n++) {
      const [a, b] = [at[n - 1]![1], at[n]![1]];
      if (a !== b) bits.set(a < b ? `${a},${b}` : `${b},${a}`, [a, b]);
    }
  }
  yield* settle(bits, xs, ys, tol);
  const out: [number, number][] = [];
  /** 귀마다 나가는 수에서 드는 수를 뺀 것 */
  const odd = new Map<number, number>();
  const put = (a: number, b: number): void => {
    out.push([a, b]);
    odd.set(a, (odd.get(a) ?? 0) + 1);
    odd.set(b, (odd.get(b) ?? 0) - 1);
  };
  let n = 0;
  for (const [a, b] of bits.values()) {
    if (++n % 512 === 0) yield;
    const [dx, dy] = [xs[b]! - xs[a]!, ys[b]! - ys[a]!];
    const l = Math.hypot(dx, dy);
    const [mx, my, nx, ny] = [(xs[a]! + xs[b]!) / 2, (ys[a]! + ys[b]!) / 2, (-dy / l) * 2 * tol, (dx / l) * 2 * tol];
    const [left, right] = [1, -1].map((side) => inside((g) => covers[g]!.has(mx + nx * side, my + ny * side)));
    if (left && !right) put(a, b);
    else if (right && !left) put(b, a);
  }
  // 반올림으로 끊긴 데를 잇는다
  const [from, to] = [-1, 1].map((sign) => [...odd].flatMap(([k, v]) => Array.from({ length: Math.max(0, v * sign) }, () => k))) as [number[], number[]];
  for (const a of from) {
    // 거의 겹친 두 길이 다 남았으면 하나를 뺀다
    const twin = to.findIndex((b) => out.some(([p, q]) => p === b && q === a));
    if (twin >= 0) {
      const [b] = to.splice(twin, 1);
      out.splice(out.findIndex(([p, q]) => p === b && q === a), 1);
      continue;
    }
    const far_ = (b: number): number => Math.hypot(xs[a]! - xs[b]!, ys[a]! - ys[b]!);
    const best = to.reduce((m, b, i) => (far_(b) < m.d ? { d: far_(b), i } : m), { d: MEND, i: -1 });
    if (best.i < 0) return null;
    put(a, to.splice(best.i, 1)[0]!);
  }
  return out.flatMap(([a, b]) => [xs[a]!, ys[a]!, xs[b]!, ys[b]!]);
}

/** 토막에 바짝 붙은 귀에서 그 토막도 나눈다: 거의 겹친 두 길이 같은 귀들을 지나 하나가 되게 */
function* settle(bits: Map<string, [number, number]>, xs: readonly number[], ys: readonly number[], tol: number): Paced<void> {
  const grid = new Map<string, number[]>();
  const size = 0.5;
  const cell = (v: number): number => Math.floor(v / size);
  xs.forEach((x, i) => ((k) => grid.get(k)?.push(i) ?? grid.set(k, [i]))(`${cell(x)},${cell(ys[i]!)}`));
  let n = 0;
  for (const [key, [a, b]] of [...bits]) {
    if (++n % 512 === 0) yield;
    const [ax, ay, dx, dy] = [xs[a]!, ys[a]!, xs[b]! - xs[a]!, ys[b]! - ys[a]!];
    const l = Math.hypot(dx, dy);
    const on: [number, number][] = [];
    const reach = 2 * tol;
    // 토막이 지나는 칸의 줄마다
    for (let cx = cell(Math.min(ax, ax + dx) - reach); cx <= cell(Math.max(ax, ax + dx) + reach); cx++) {
      const [lo, hi] = Math.abs(dx) < 1e-9 ? [0, 1] : [cx * size - reach, (cx + 1) * size + reach].map((x) => Math.min(1, Math.max(0, (x - ax) / dx))).sort((p, q) => p - q);
      for (let cy = cell(Math.min(ay + dy * lo!, ay + dy * hi!) - reach); cy <= cell(Math.max(ay + dy * lo!, ay + dy * hi!) + reach); cy++)
        for (const i of grid.get(`${cx},${cy}`) ?? []) {
          if (i === a || i === b) continue;
          const [px, py] = [xs[i]! - ax, ys[i]! - ay];
          const s = (px * dx + py * dy) / l;
          if (s > 0 && s < l && Math.abs(dx * py - dy * px) / l <= reach) on.push([s, i]);
        }
    }
    if (!on.length) continue;
    bits.delete(key);
    const path = [a, ...on.sort((p, q) => p[0] - q[0]).map((p) => p[1]), b];
    path.forEach((q, i) => {
      const p = path[i - 1];
      if (i && p !== q) bits.set(p! < q ? `${p},${q}` : `${q},${p}`, [p!, q]);
    });
  }
}

/** 위에서 본 그림자의 둘레: 서지 않은 삼각형들(점 xyz와 그 자리)의 변에서 맞닿은 것을 지운 것 */
export function shadowIn(P: ArrayLike<number>, T: readonly number[]): Segs {
  const at = new Map<string, number>();
  const spots: number[] = [];
  const node = (i: number): number => {
    const key = `${Math.round(P[i]! * 1e4)},${Math.round(P[i + 1]! * 1e4)}`;
    let n = at.get(key);
    if (n === undefined) (at.set(key, (n = spots.length / 2)), spots.push(P[i]!, P[i + 1]!));
    return n;
  };
  const edges = new Map<string, { a: number; b: number; n: number }>();
  for (let t = 0; t + 2 < T.length; t += 3) {
    const [a, b, c] = [node(T[t]!), node(T[t + 1]!), node(T[t + 2]!)];
    const twice = (spots[b * 2]! - spots[a * 2]!) * (spots[c * 2 + 1]! - spots[a * 2 + 1]!) - (spots[b * 2 + 1]! - spots[a * 2 + 1]!) * (spots[c * 2]! - spots[a * 2]!);
    if (Math.abs(twice) < 1e-9 || a === b || b === c || c === a) continue;
    for (const [p, q] of twice > 0 ? [[a, b], [b, c], [c, a]] : [[b, a], [c, b], [a, c]]) {
      const [lo, hi] = p! < q! ? [p!, q!] : [q!, p!];
      const e = edges.get(`${lo},${hi}`) ?? { a: lo, b: hi, n: 0 };
      e.n += p === lo ? 1 : -1;
      edges.set(`${lo},${hi}`, e);
    }
  }
  const out: Segs = [];
  for (const { a, b, n } of edges.values()) for (let i = Math.abs(n); i > 0; i--) ((p, q) => out.push(spots[p * 2]!, spots[p * 2 + 1]!, spots[q * 2]!, spots[q * 2 + 1]!))(n > 0 ? a : b, n > 0 ? b : a);
  return out;
}

/** 둘레의 토막들(outlineOf의 답)을 고리로. 한 직선 위의 가운데 점은 뺀다 */
export function loopsIn(segs: readonly number[]): Loops {
  const from = new Map<string, number[]>();
  const key = (x: number, y: number): string => `${x},${y}`;
  for (let i = 0; i + 3 < segs.length; i += 4) ((k) => from.get(k)?.push(i) ?? from.set(k, [i]))(key(segs[i]!, segs[i + 1]!));
  const used = new Uint8Array(segs.length);
  const out: Loops = [];
  for (let s = 0; s + 3 < segs.length; s += 4) {
    if (used[s]) continue;
    const loop: P2[] = [];
    for (let i = s; ; ) {
      used[i] = 1;
      loop.push([segs[i]!, segs[i + 1]!]);
      const [dx, dy] = [segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
      const next = (from.get(key(segs[i + 2]!, segs[i + 3]!)) ?? []).filter((j) => !used[j]);
      if (!next.length) break;
      // 여럿이면 가장 왼쪽으로 꺾는 것: 귀만 닿은 도형은 따로 두른다
      const turn = (j: number): number => ((ex, ey) => Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey))(segs[j + 2]! - segs[j]!, segs[j + 3]! - segs[j + 1]!);
      i = next.reduce((m, j) => (turn(j) > turn(m) ? j : m));
    }
    const p = straight(loop);
    if (p.length >= 3) out.push(p.flat());
  }
  return out;
}
/** 앞뒤의 점과 한 직선(0.2 mm)에 놓인 점을 뺀다 */
function straight(p: P2[]): P2[] {
  const list = [...p];
  for (let i = 0; i < list.length && list.length > 2; ) {
    const [a, b, c] = [list.at(i - 1)!, list[i]!, list[(i + 1) % list.length]!];
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const off = l ? Math.abs((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / l : Infinity;
    if (off < FLAT && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) > 0) list.splice(i, 1);
    else i++;
  }
  return list;
}
