/**
 * 평면의 도형들을 더하고 빼고 겹친 데의 둘레(91차, 순수 — DOM 없음): 층의 넓이의 표(areagauge.ts)가 벽의 단면 · 바닥판의 그림자 · 재는 선을 견줄 때 쓴다.
 *
 * - 도형은 방향이 있는 토막들이다(x0, y0, x1, y1 차례 — 속이 왼쪽). 고리로 잇지 않아도 되고 서로 겹쳐도 된다: 점이 속인지는 감은 수로 안다
 * - 토막들을 서로 만나는 자리에서 모두 나누고, 나눈 토막마다 양옆의 점이 속인지 물어 한쪽만 속인 것을 남긴다. 그래서 답은 넣은 좌표 그대로이고, 칸이나 표본으로 어림하지 않는다
 * - 0.03 mm 안의 점은 하나로 본다(그물이 float32다. 원점에서 먼 층은 그 반올림만큼). 그만큼 작은 도형이 생기면 토막의 양옆을 잘못 물어 둘레가 끊길 수 있다: 가까운 끝끼리 잇고, 1 cm 안에 짝이 없으면
 *   하나로 보는 거리를 바꿔 다시 한다(많아야 네 번). 그래도 끊기면 답하지 않는다(null)
 * - 일의 양: 토막마다 그 곁의 토막의 수, 나눈 토막마다 도형의 토막의 수의 로그(98차 — 앞에서는 같은 높이에 걸친 토막의 수라, 방이 많은 긴 층에서 방의 수의 제곱이었다)
 */
import { mergeNodes, type Paced } from './plancut';
import type { Box } from './shelf';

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

/** 이보다 적은 토막은 나눠 담지 않고 모두 본다, 나무의 잎 하나에 드는 토막의 수 */
const FEW = 24;
const LEAF = 4;
/** 이어진 차례로 놓은 토막들을 둘씩 묶어 올린 나무(98차). 마디마다 여덟: 상자 넷과, 마디의 왼쪽에서 본 감은 수 — [y ≥ 첫째] + [y ≥ 둘째] - [y ≥ 셋째] - [y ≥ 넷째] */
interface Tree {
  order: Int32Array;
  /** 잎의 첫 자리(2의 거듭제곱) */
  size: number;
  nodes: Float64Array;
  /** 그 넷으로 적지 못하는 마디(닫히지 않은 토막이 섞였다) */
  mixed: Uint8Array;
}
/** 비트를 하나씩 띄운다(0 ~ 65535): 두 수를 엇갈려 놓으면 가까운 자리끼리 이웃한 차례가 된다 */
export const spaced = (v: number): number => {
  let x = v & 0xffff;
  x = (x | (x << 8)) & 0x00ff00ff;
  x = (x | (x << 4)) & 0x0f0f0f0f;
  x = (x | (x << 2)) & 0x33333333;
  return (x | (x << 1)) & 0x55555555;
};
/** 토막들을 끝과 처음이 같은 것끼리 이어 놓은 차례. 가까운 고리끼리 곁에 둔다 */
function chained(segs: readonly number[]): Int32Array {
  const n = segs.length >> 2;
  /** 처음이 같은 자리인 토막들(열쇠가 겹쳐도 좌표를 견준다) */
  const from = new Map<number, number[]>();
  const key = (x: number, y: number): number => x + y * 1.618033988749895;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const [x, y] = [segs[i * 4]!, segs[i * 4 + 1]!];
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    const list = from.get(key(x, y));
    if (list) list.push(i);
    else from.set(key(x, y), [i]);
  }
  const used = new Uint8Array(n);
  const runs: { at: number; code: number; list: number[] }[] = [];
  const [w, h] = [65535 / (x1 - x0 || 1), 65535 / (y1 - y0 || 1)];
  for (let s = 0; s < n; s++) {
    if (used[s]) continue;
    const list: number[] = [];
    for (let i = s; i >= 0; ) {
      used[i] = 1;
      list.push(i);
      const [x, y] = [segs[i * 4 + 2]!, segs[i * 4 + 3]!];
      i = (from.get(key(x, y)) ?? []).find((j) => !used[j] && segs[j * 4] === x && segs[j * 4 + 1] === y) ?? -1;
    }
    runs.push({ at: s, code: spaced((segs[s * 4]! - x0) * w) + spaced((segs[s * 4 + 1]! - y0) * h) * 2, list });
  }
  runs.sort((a, b) => a.code - b.code || a.at - b.at);
  const order = new Int32Array(n);
  let k = 0;
  for (const { list } of runs) for (const i of list) order[k++] = i * 4;
  return order;
}
function treeOf(segs: readonly number[]): Tree {
  const order = chained(segs);
  const leaves = Math.ceil(order.length / LEAF);
  let size = 1;
  while (size < leaves) size *= 2;
  const nodes = new Float64Array(size * 16).fill(NaN);
  const mixed = new Uint8Array(size * 2);
  /** 처음의 높이들에서 끝의 높이들을 지우고 남은 것을 적는다 */
  const net = (k: number, ups: number[], downs: number[]): void => {
    for (let i = ups.length - 1; i >= 0; i--) {
      const j = downs.indexOf(ups[i]!);
      if (j >= 0) (ups.splice(i, 1), downs.splice(j, 1));
    }
    if (ups.length > 2) mixed[k] = 1;
    else ups.forEach((v, i) => ((nodes[k * 8 + 4 + i] = v), (nodes[k * 8 + 6 + i] = downs[i]!)));
  };
  const box = (k: number, x0: number, y0: number, x1: number, y1: number): void => void ((nodes[k * 8] = x0), (nodes[k * 8 + 1] = y0), (nodes[k * 8 + 2] = x1), (nodes[k * 8 + 3] = y1));
  for (let l = 0; l < leaves; l++) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const [ups, downs]: number[][] = [[], []];
    for (let j = l * LEAF; j < Math.min(order.length, (l + 1) * LEAF); j++) {
      const i = order[j]!;
      const [ax, ay, bx, by] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
      [x0, y0, x1, y1] = [Math.min(x0, ax, bx), Math.min(y0, ay, by), Math.max(x1, ax, bx), Math.max(y1, ay, by)];
      ups!.push(ay);
      downs!.push(by);
    }
    box(size + l, x0, y0, x1, y1);
    net(size + l, ups!, downs!);
  }
  const at = (k: number, i: number): number => nodes[k * 8 + i]!;
  for (let k = size - 1; k > 0; k--) {
    const [a, b] = [k * 2, k * 2 + 1];
    // 빈 마디는 모두 NaN이다
    if (Number.isNaN(at(b, 0))) {
      nodes.copyWithin(k * 8, a * 8, a * 8 + 8);
      mixed[k] = mixed[a]!;
      continue;
    }
    box(k, Math.min(at(a, 0), at(b, 0)), Math.min(at(a, 1), at(b, 1)), Math.max(at(a, 2), at(b, 2)), Math.max(at(a, 3), at(b, 3)));
    if (mixed[a] || mixed[b]) mixed[k] = 1;
    else net(k, [at(a, 4), at(a, 5), at(b, 4), at(b, 5)].filter((v) => !Number.isNaN(v)), [at(a, 6), at(a, 7), at(b, 6), at(b, 7)].filter((v) => !Number.isNaN(v)));
  }
  return { order, size, nodes, mixed };
}
const stack = new Int32Array(256);

/**
 * 점이 도형의 속인지(감은 수가 0보다 크다): 점에서 오른쪽으로 그은 선이 만나는 토막을 센다.
 *
 * 토막이 많으면 이어진 차례로 묶은 나무로 본다(98차). 처음부터 끝까지 점의 오른쪽에 있는 이어진 토막들이 더하는 수는 두 끝의 높이만으로 안다: 방이 천 개인 긴 층도 같은 높이의 벽을 모두 세지 않는다. 답은 하나씩 센 것과 같다
 */
export class Cover {
  private tree: Tree | null = null;
  constructor(readonly segs: readonly number[]) {}
  /** 감은 수 */
  wind(x: number, y: number): number {
    const s = this.segs;
    let n = 0;
    const count = (i: number): void => {
      const [y0, y1] = [s[i + 1]!, s[i + 3]!];
      if (y0 <= y === y1 <= y) return;
      if (s[i]! + ((s[i + 2]! - s[i]!) * (y - y0)) / (y1 - y0) > x) n += y1 > y0 ? 1 : -1;
    };
    if (s.length <= FEW * 4) {
      for (let i = 0; i + 3 < s.length; i += 4) count(i);
      return n;
    }
    const { order, size, nodes, mixed } = (this.tree ??= treeOf(s));
    // 만나는 자리의 반올림보다 넉넉한 틈
    const slack = 1e-9 * (1 + Math.abs(x));
    let top = 0;
    stack[top++] = 1;
    while (top) {
      const k = stack[--top]!;
      const o = k * 8;
      if (!(y >= nodes[o + 1]! && y < nodes[o + 3]!) || nodes[o + 2]! < x - slack) continue;
      if (nodes[o]! > x + slack && !mixed[k]) n += +(nodes[o + 4]! <= y) + +(nodes[o + 5]! <= y) - +(nodes[o + 6]! <= y) - +(nodes[o + 7]! <= y);
      else if (k < size) ((stack[top++] = k * 2 + 1), (stack[top++] = k * 2));
      else for (let j = (k - size) * LEAF; j < Math.min(order.length, (k - size + 1) * LEAF); j++) count(order[j]!);
    }
    return n;
  }
  has(x: number, y: number): boolean {
    return this.wind(x, y) > 0;
  }
}

/** 토막들을 지나는 칸마다 나눠 담은 것(98차). 칸은 토막의 평균 길이라, 드는 일은 토막의 수에 비례한다 */
class Lattice {
  private readonly bins = new Map<number, number[]>();
  private readonly size: number;
  private readonly stamp: Uint32Array;
  private turn = 0;
  constructor(private readonly segs: readonly number[], private readonly pad: number) {
    this.size = Math.max(0.25, (lengthOf(segs) * 4) / (segs.length || 1));
    this.stamp = new Uint32Array(segs.length >> 2);
    for (let i = 0; i + 3 < segs.length; i += 4)
      this.along(segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!, (key) => {
        const list = this.bins.get(key);
        if (list) list.push(i);
        else this.bins.set(key, [i]);
      });
  }
  private key(x: number, y: number): number {
    return (x + 2 ** 25) * 2 ** 26 + y + 2 ** 25;
  }
  /** 토막이 지나는 칸들. 칸의 줄마다 그 줄에서 지나는 높이만 */
  private along(ax: number, ay: number, bx: number, by: number, visit: (key: number) => void): void {
    const { size, pad } = this;
    const cell = (v: number): number => Math.floor(v / size);
    const [lo, hi] = [Math.min(ax, bx), Math.max(ax, bx)];
    const [x0, x1] = [cell(lo - pad), cell(hi + pad)];
    for (let x = x0; x <= x1; x++) {
      let [p, q] = [ay, by];
      if (x1 > x0 && hi - lo > 1e-9) {
        const at = (v: number): number => ay + ((by - ay) * (Math.min(hi, Math.max(lo, v)) - ax)) / (bx - ax);
        [p, q] = [at(x * size - pad), at((x + 1) * size + pad)];
      }
      for (let y = cell(Math.min(p, q) - pad); y <= cell(Math.max(p, q) + pad); y++) visit(this.key(x, y));
    }
  }
  private gather(walk: (visit: (key: number) => void) => void): number[] {
    const out: number[] = [];
    const turn = ++this.turn;
    walk((key) => {
      const list = this.bins.get(key);
      if (list) for (const i of list) if (this.stamp[i >> 2] !== turn) ((this.stamp[i >> 2] = turn), out.push(i));
    });
    return out.sort((a, b) => a - b);
  }
  /** 토막의 곁을 지나는 토막들(넣은 차례) */
  beside(ax: number, ay: number, bx: number, by: number): number[] {
    return this.gather((visit) => this.along(ax, ay, bx, by, visit));
  }
  /** 상자에 걸친 토막들(넣은 차례) */
  touching([x0, y0, x1, y1]: Box): number[] {
    const { size, segs } = this;
    const cell = (v: number): number => Math.floor(v / size);
    return this.gather((visit) => {
      for (let x = cell(x0); x <= cell(x1); x++) for (let y = cell(y0); y <= cell(y1); y++) visit(this.key(x, y));
    }).filter((i) => Math.min(segs[i]!, segs[i + 2]!) <= x1 && Math.max(segs[i]!, segs[i + 2]!) >= x0 && Math.min(segs[i + 1]!, segs[i + 3]!) <= y1 && Math.max(segs[i + 1]!, segs[i + 3]!) >= y0);
  }
}
/** 여러 번 견줄 큰 도형(98차): 한 번만 나눠 담아 두고, 부를 때마다 상자의 곁만 꺼낸다. 층의 모든 벽을 방마다 견주면 방의 수의 제곱이 된다 */
export class Mass extends Cover {
  readonly far: number;
  private lattice: Lattice | null = null;
  constructor(segs: readonly number[]) {
    super(segs);
    this.far = farOf(segs);
  }
  /** 상자에 걸친 토막들 */
  in(box: Box): Segs {
    if (this.segs.length <= FEW * 4) return [...this.segs];
    const out: Segs = [];
    for (const i of (this.lattice ??= new Lattice(this.segs, 1e-6)).touching(box)) out.push(this.segs[i]!, this.segs[i + 1]!, this.segs[i + 2]!, this.segs[i + 3]!);
    return out;
  }
}
const farOf = (segs: readonly number[]): number => {
  let far = 0;
  for (const v of segs) far = Math.max(far, Math.abs(v));
  return far;
};

type Inside = (has: (g: number) => boolean) => boolean;
/**
 * 도형들(groups)에 견줘 inside가 참인 데의 둘레. inside는 어느 도형들에 들었는지를 받는다. 고리가 이어지지 않으면 null.
 *
 * 나눠 담아 둔 도형(Mass)은 다른 도형들의 상자에 걸친 토막만 본다: inside가 참인 데가 늘 그 다른 도형들의 속일 때만 넣는다
 */
export function* outlineOf(all: readonly (Segs | Mass)[], inside: Inside): Paced<Segs | null> {
  const far = all.reduce((m, g) => Math.max(m, g instanceof Mass ? g.far : farOf(g)), 0);
  const covers = all.map((g) => (g instanceof Mass ? g : new Cover(g)));
  let groups = all as readonly Segs[];
  if (all.some((g) => g instanceof Mass)) {
    const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const g of all) if (!(g instanceof Mass)) for (let i = 0; i < g.length; i++) ((box[i % 2] = Math.min(box[i % 2]!, g[i]!)), (box[2 + (i % 2)] = Math.max(box[2 + (i % 2)]!, g[i]!)));
    groups = all.map((g) => (g instanceof Mass ? g.in([box[0] - MEND, box[1] - MEND, box[2] + MEND, box[3] + MEND]) : g));
  }
  // 1 mm 어긋난 테두리처럼 거의 겹친 줄이 많으면 어느 폭에서는 고리가 이어지지 않는다. 앞의 넷이 모두 안 되는 도형이 있어 더 좁은 것과 넓은 것까지 본다(102차 검토)
  for (const by of [1, 2.7, 0.6, 5, 0.3, 17, 40]) {
    const got = yield* outlined(groups, covers, inside, Math.max(TOL, far * 2 ** -20) * by);
    if (got) return got;
  }
  return null;
}
/** 두 마디의 짝(차례를 가리지 않는다) */
const pairOf = (p: number, q: number): number => (p < q ? p * 2 ** 26 + q : q * 2 ** 26 + p);
function* outlined(groups: readonly Segs[], covers: readonly Cover[], inside: Inside, tol: number): Paced<Segs | null> {
  const { xs, ys, node } = mergeNodes(tol);
  const ends: [number, number][] = [];
  const seen = new Set<number>();
  for (const g of groups)
    for (let i = 0; i + 3 < g.length; i += 4) {
      const [p, q] = [node(g[i]!, g[i + 1]!), node(g[i + 2]!, g[i + 3]!)];
      const key = pairOf(p, q);
      if (p !== q && !seen.has(key)) (seen.add(key), ends.push([p, q]));
    }
  const near = new Lattice(ends.flatMap(([p, q]) => [xs[p]!, ys[p]!, xs[q]!, ys[q]!]), 4 * tol);
  yield;
  /** 만나는 자리에서 나눈 토막들 */
  const bits = new Map<number, [number, number]>();
  for (const [i, [p, q]] of ends.entries()) {
    if (i % 64 === 63) yield;
    const [ax, ay, bx, by] = [xs[p]!, ys[p]!, xs[q]!, ys[q]!];
    const l = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / l, (by - ay) / l];
    const at: [number, number][] = [[0, p], [l, q]];
    for (const j of near.beside(ax, ay, bx, by)) {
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
      if (a !== b) bits.set(pairOf(a, b), [a, b]);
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
function* settle(bits: Map<number, [number, number]>, xs: readonly number[], ys: readonly number[], tol: number): Paced<void> {
  const grid = new Map<number, number[]>();
  const size = 0.5;
  const cell = (v: number): number => Math.floor(v / size);
  const keyOf = (x: number, y: number): number => (x + 2 ** 25) * 2 ** 26 + y + 2 ** 25;
  xs.forEach((x, i) => ((k) => grid.get(k)?.push(i) ?? grid.set(k, [i]))(keyOf(cell(x), cell(ys[i]!))));
  let n = 0;
  for (const [key, [a, b]] of [...bits]) {
    if (++n % 512 === 0) yield;
    const [ax, ay, dx, dy] = [xs[a]!, ys[a]!, xs[b]! - xs[a]!, ys[b]! - ys[a]!];
    const l = Math.hypot(dx, dy);
    const on: [number, number][] = [];
    const reach = 2 * tol;
    const look = (i: number): void => {
      if (i === a || i === b) return;
      const [px, py] = [xs[i]! - ax, ys[i]! - ay];
      const s = (px * dx + py * dy) / l;
      if (s > 0 && s < l && Math.abs(dx * py - dy * px) / l <= reach) on.push([s, i]);
    };
    // 토막이 지나는 칸의 줄마다. 칸이 귀보다 많은 긴 토막이면(작은 방의 곁을 지나는 긴 벽 — 98차) 귀를 모두 본다
    if (l > size * xs.length) xs.forEach((_, i) => look(i));
    else for (let cx = cell(Math.min(ax, ax + dx) - reach); cx <= cell(Math.max(ax, ax + dx) + reach); cx++) {
      const [lo, hi] = Math.abs(dx) < 1e-9 ? [0, 1] : [cx * size - reach, (cx + 1) * size + reach].map((x) => Math.min(1, Math.max(0, (x - ax) / dx))).sort((p, q) => p - q);
      for (let cy = cell(Math.min(ay + dy * lo!, ay + dy * hi!) - reach); cy <= cell(Math.max(ay + dy * lo!, ay + dy * hi!) + reach); cy++)
        for (const i of grid.get(keyOf(cx, cy)) ?? []) look(i);
    }
    if (!on.length) continue;
    bits.delete(key);
    const path = [a, ...on.sort((p, q) => p[0] - q[0]).map((p) => p[1]), b];
    path.forEach((q, i) => {
      const p = path[i - 1];
      if (i && p !== q) bits.set(pairOf(p!, q), [p!, q]);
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
