/**
 * 간섭 셈(순수, DOM 없음 — 43차): 요소 둘의 그물이 실제로 겹쳤는지, 얼마나 깊이 겹쳤는지.
 *
 * 깊이: 겹친 부분 안에 들어가는 가장 큰 공의 지름 = 2·max min(sA(p), sB(p)) (s는 입체 안에서 잰 겉까지의 거리, 밖이면 음수).
 *  축에 나란한 상자 둘이면 가장 얇은 겹침 폭과 같고, 통째로 든 것은 작은 쪽의 두께다. 맞닿은 면은 반올림으로 어긋나도 얇은 판이라 그 어긋남만큼만 나온다.
 *  면만 있는 형상은 안이 없어, 그 면이 상대 입체 안으로 들어간 거리(max sB)를 잰다. 면끼리는 서로 뚫은 자리에서 두 면의 가장자리까지 남은 거리 중 작은 쪽
 *  × 두 면 사이 각의 사인이다.
 * 셈: 볼록한 입체 둘은 선형 계획 하나(「모든 면에서 ρ만큼 안쪽인 점」의 가장 큰 ρ)로 끝난다. 그 밖에는 겹친 상자를 칸으로 나누며, 칸 둘레의 면이 볼록하거나 오목한
 *  곳에서 같은 선형 계획으로 위쪽 한도를 셈해 지금 답을 넘지 못하는 칸을 버린다. 넓게 맞닿은 면도 칸 몇 개로 끝난다.
 * 모두 generator라 부르는 쪽이 아무 데서나 쉬었다 이을 수 있다.
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { closestPtTri, closestSegSeg } from 'opencad-viewer3d/closest';

type V3 = [number, number, number];
/** [x0, y0, z0, x1, y1, z1] */
export type Box = ArrayLike<number>;

/** 끝까지 돌린다(나눌 까닭이 없는 작은 셈·시험) */
export function finish<T>(g: Generator<void, T>): T {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

/** 두 상자(배열의 그 자리부터 여섯 수) 사이의 거리 제곱. 겹치거나 닿으면 0 */
export function boxGap2(a: Box, i: number, b: Box, j: number): number {
  let d = 0;
  for (let k = 0; k < 3; k++) {
    const v = Math.max(a[i + k]! - b[j + k + 3]!, b[j + k]! - a[i + k + 3]!, 0);
    d += v * v;
  }
  return d;
}
const boxSize2 = (a: Box, i: number): number => (a[i + 3]! - a[i]!) ** 2 + (a[i + 4]! - a[i + 1]!) ** 2 + (a[i + 5]! - a[i + 2]!) ** 2;

/** 상자 나무: 상자 n개(B에 여섯 수씩)를 가운데 차례의 절반으로 거듭 나눈다. 깊이 log₂n, 만들기 n·log n */
export class BoxTree {
  readonly box: Float64Array;
  /** 0 이상이면 왼쪽 자식(오른쪽은 +1), 음수면 잎(~값 = order의 시작) */
  private readonly kid: Int32Array;
  private readonly num: Int32Array;
  readonly order: Uint32Array;

  private constructor(
    readonly n: number,
    readonly B: Float64Array,
  ) {
    const cap = Math.max(1, n);
    this.box = new Float64Array(cap * 6);
    this.kid = new Int32Array(cap);
    this.num = new Int32Array(cap);
    this.order = Uint32Array.from({ length: n }, (_, i) => i);
  }

  static *grow(n: number, B: Float64Array): Generator<void, BoxTree> {
    const t = new BoxTree(n, B);
    const { box, kid, num, order } = t;
    if (!n) {
      box.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
      kid[0] = ~0;
      return t;
    }
    let nodes = 1;
    let work = 0;
    const todo: number[] = [0, 0, n];
    while (todo.length) {
      const [node, a, b] = todo.splice(-3) as V3;
      const o = node * 6;
      box.fill(Infinity, o, o + 3).fill(-Infinity, o + 3, o + 6);
      const c = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let i = a; i < b; i++) {
        const q = order[i]! * 6;
        for (let k = 0; k < 3; k++) {
          const lo = B[q + k]!;
          const hi = B[q + k + 3]!;
          if (lo < box[o + k]!) box[o + k] = lo;
          if (hi > box[o + k + 3]!) box[o + k + 3] = hi;
          if (lo + hi < c[k]!) c[k] = lo + hi;
          if (lo + hi > c[k + 3]!) c[k + 3] = lo + hi;
        }
      }
      if (b - a <= 4) {
        kid[node] = ~a;
        num[node] = b - a;
      } else {
        const w = [0, 1, 2].map((k) => c[k + 3]! - c[k]!);
        const k = w[0]! >= w[1]! && w[0]! >= w[2]! ? 0 : w[1]! >= w[2]! ? 1 : 2;
        const mid = (a + b) >> 1;
        const key = (i: number): number => B[order[i]! * 6 + k]! + B[order[i]! * 6 + k + 3]!;
        // mid번째까지 작은 것(빠른 고르기)
        for (let l = a, r = b - 1; l < r; ) {
          const p = key((l + r) >> 1);
          let i = l;
          let j = r;
          while (i <= j) {
            while (key(i) < p) i++;
            while (key(j) > p) j--;
            if (i > j) break;
            const s = order[i]!;
            order[i++] = order[j]!;
            order[j--] = s;
          }
          if (mid <= j) r = j;
          else if (mid >= i) l = i;
          else break;
        }
        kid[node] = nodes;
        todo.push(nodes, a, mid, nodes + 1, mid, b);
        nodes += 2;
      }
      if ((work += b - a) > 2e4) {
        work = 0;
        yield;
      }
    }
    return t;
  }

  /** 상자와 겹치는(닿는 것까지) 것들을 out에. cap을 넘으면 그만둔다 */
  hits(b: Box, out: number[] = [], cap = Infinity): number[] {
    const { box, kid, num, order, B } = this;
    const off = (s: Float64Array, o: number): boolean => s[o]! > b[3]! || s[o + 3]! < b[0]! || s[o + 1]! > b[4]! || s[o + 4]! < b[1]! || s[o + 2]! > b[5]! || s[o + 5]! < b[2]!;
    const todo = [0];
    while (todo.length) {
      const n = todo.pop()!;
      if (off(box, n * 6)) continue;
      const k = kid[n]!;
      if (k >= 0) todo.push(k, k + 1);
      else
        for (let i = ~k; i < ~k + num[n]!; i++) {
          if (off(B, order[i]! * 6)) continue;
          out.push(order[i]!);
          if (out.length > cap) return out;
        }
    }
    return out;
  }

  /** 점에서 가장 가까운 것까지의 거리 제곱(of = 하나까지의 거리 제곱) */
  nearest(p: Readonly<V3>, of: (i: number) => number, best = Infinity): number {
    const { box, kid, num, order } = this;
    const far = (n: number): number => {
      let d = 0;
      for (let k = 0; k < 3; k++) {
        const v = Math.max(box[n * 6 + k]! - p[k]!, p[k]! - box[n * 6 + k + 3]!, 0);
        d += v * v;
      }
      return d;
    };
    const todo = [0];
    while (todo.length) {
      const n = todo.pop()!;
      if (far(n) >= best) continue;
      const k = kid[n]!;
      if (k >= 0) {
        const near = far(k) <= far(k + 1) ? k : k + 1;
        todo.push(near === k ? k + 1 : k, near);
      } else for (let i = ~k; i < ~k + num[n]!; i++) best = Math.min(best, of(order[i]!));
    }
    return best;
  }

  /**
   * 다른 나무의 것과 짝지어, 상자 사이의 거리 제곱이 reach()보다 작은 [내 것, 그쪽 것]들(45차). reach는 부르는 쪽이 도중에 줄여도 되고, 가까운 가지부터 내려가 빨리 줄게 한다.
   * 내는 배열은 하나를 되풀이해 쓴다. 낼 것 없이 오래 걸으면 null을 내어 쉬게 한다
   */
  *near(o: BoxTree, reach: () => number): Generator<readonly [number, number] | null> {
    if (!this.n || !o.n) return;
    const pair: [number, number] = [0, 0];
    const todo = [0, 0];
    let work = 0;
    while (todo.length) {
      const m = todo.pop()!;
      const n = todo.pop()!;
      if (!(++work & 1023)) yield null;
      if (boxGap2(this.box, n * 6, o.box, m * 6) >= reach()) continue;
      const [k, l] = [this.kid[n]!, o.kid[m]!];
      if (k < 0 && l < 0) {
        for (let i = ~k; i < ~k + this.num[n]!; i++)
          for (let j = ~l; j < ~l + o.num[m]!; j++) {
            pair[0] = this.order[i]!;
            pair[1] = o.order[j]!;
            if (boxGap2(this.B, pair[0] * 6, o.B, pair[1] * 6) < reach()) yield pair;
          }
        continue;
      }
      // 큰 쪽을 나눈다. 가까운 자식이 먼저 꺼내지게 뒤에 넣는다
      const mine = l < 0 || (k >= 0 && boxSize2(this.box, n * 6) >= boxSize2(o.box, m * 6));
      const [p, q, r, s] = mine ? [k, m, k + 1, m] : [n, l, n, l + 1];
      if (boxGap2(this.box, p * 6, o.box, q * 6) < boxGap2(this.box, r * 6, o.box, s * 6)) todo.push(r, s, p, q);
      else todo.push(p, q, r, s);
    }
  }

  /** 반직선이 지나는 상자의 것들 */
  ray(p: Readonly<V3>, d: Readonly<V3>, visit: (i: number) => void): void {
    const { box, kid, num, order } = this;
    const todo = [0];
    while (todo.length) {
      const n = todo.pop()!;
      let a = 0;
      let b = Infinity;
      for (let k = 0; k < 3; k++) {
        const t0 = (box[n * 6 + k]! - p[k]!) / d[k]!;
        const t1 = (box[n * 6 + k + 3]! - p[k]!) / d[k]!;
        a = Math.max(a, Math.min(t0, t1) - 1e-9);
        b = Math.min(b, Math.max(t0, t1) + 1e-9);
      }
      if (a > b) continue;
      const k = kid[n]!;
      if (k >= 0) todo.push(k, k + 1);
      else for (let i = ~k; i < ~k + num[n]!; i++) visit(order[i]!);
    }
  }
}

/** 삼각형 묶음 */
export interface Soup {
  n: number;
  /** 삼각형마다 아홉 수(세계 m) */
  P: Float64Array;
  /** 삼각형마다 바깥 법선(넓이가 없으면 0) */
  N: Float64Array;
  box: Float64Array;
  tree: BoxTree | null;
}
export interface Solid extends Soup {
  vol: number;
  /** 볼록하면 면의 평면들(n·x ≤ d, 네 수씩) */
  planes: Float64Array | null;
}
export interface Sheet extends Soup {
  /** 한 삼각형만 쓰는 변(여섯 수씩) */
  rim: Float64Array;
  rimTree: BoxTree | null;
}
/** 요소 하나의 형상: 닫힌 입체들과 닫히지 않은 면 */
export interface Shape {
  solids: Solid[];
  sheet: Sheet | null;
  box: Float64Array;
  /** 삼각형 수(기억 자리를 셀 때) */
  tris: number;
  vol: number;
  area: number;
  /** 입체 상자들의 나무(입체가 많을 때) */
  tree: BoxTree | null;
}

/** 볼록한 입체로 볼 때 받는 어긋남(m): 0.02 mm */
const FLAT = 2e-5;
/** 부피 ÷ 겉넓이가 이보다 얇으면 입체가 아니라 두 겹으로 적은 면이다(m) */
const THIN = 1e-5;

const emptyBox = (): Float64Array => new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);

/** 삼각형들(아홉 수씩)의 법선과 상자를 잰다 */
export function soup(P: Float64Array): Soup {
  const n = P.length / 9;
  const N = new Float64Array(n * 3);
  const box = emptyBox();
  for (let i = 0; i < P.length; i++) {
    const k = i % 3;
    if (P[i]! < box[k]!) box[k] = P[i]!;
    if (P[i]! > box[k + 3]!) box[k + 3] = P[i]!;
  }
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const [ux, uy, uz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!];
    const [vx, vy, vz] = [P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(x, y, z);
    const side = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz));
    // 높이가 1 µm도 안 되는 바늘 삼각형의 법선은 반올림이라 쓰지 않는다
    if (l > side * 1e-6) N.set([x / l, y / l, z / l], t * 3);
  }
  return { n, P, N, box, tree: null };
}

export function* treeOf(s: Pick<Soup, 'n' | 'P' | 'tree'>): Generator<void, BoxTree> {
  if (s.tree) return s.tree;
  const B = new Float64Array(s.n * 6);
  for (let t = 0; t < s.n; t++)
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [s.P[t * 9 + k]!, s.P[t * 9 + k + 3]!, s.P[t * 9 + k + 6]!];
      B[t * 6 + k] = Math.min(a, b, c);
      B[t * 6 + k + 3] = Math.max(a, b, c);
    }
  return (s.tree = yield* BoxTree.grow(s.n, B));
}

/** 입체의 면이 모두 볼록하게 놓였으면 그 평면들 */
function convexPlanes(s: Soup): Float64Array | null {
  const { n, P, N } = s;
  if (n > 600) return null;
  const out: number[] = [];
  const at = (x: number, y: number, z: number, v: number): number => x * P[v]! + y * P[v + 1]! + z * P[v + 2]!;
  for (let t = 0; t < n; t++) {
    const [x, y, z] = [N[t * 3]!, N[t * 3 + 1]!, N[t * 3 + 2]!];
    if (!x && !y && !z) continue;
    let known = false;
    for (let q = 0; q < out.length && !known; q += 4) {
      const [a, b, c, d] = [out[q]!, out[q + 1]!, out[q + 2]!, out[q + 3]!];
      if (a * x + b * y + c * z < 0.999) continue;
      known = [0, 3, 6].every((v) => Math.abs(at(a, b, c, t * 9 + v) - d) <= FLAT / 4);
    }
    if (known) continue;
    if (out.length >= 140 * 4) return null;
    out.push(x, y, z, at(x, y, z, t * 9));
  }
  if (out.length < 16) return null;
  for (let q = 0; q < out.length; q += 4) {
    const [a, b, c, d] = [out[q]!, out[q + 1]!, out[q + 2]!, out[q + 3]!];
    let top = d;
    for (let v = 0; v < P.length; v += 3) top = Math.max(top, at(a, b, c, v));
    if (top > d + FLAT) return null;
    out[q + 3] = top;
  }
  return Float64Array.from(out);
}

const pow2 = (n: number): number => {
  let c = 16;
  while (c < n) c *= 2;
  return c;
};
const mix = (a: number, b: number, c = 0): number => {
  let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b + 0x7f4a7c15, 0x85ebca6b) ^ Math.imul(c + 0x165667b1, 0xc2b2ae35);
  h ^= h >>> 15;
  return Math.imul(h, 0x2c1b3c6d) ^ (h >>> 13);
};

/** 점들을 용접한 번호. tol이 0이면 똑같은 자리끼리, 아니면 그 거리 안의 앞선 점에 붙인다 */
export function* weld(P: Float64Array, tol: number): Generator<void, Int32Array> {
  const n = P.length / 3;
  const id = new Int32Array(n);
  const mask = pow2(n * 2) - 1;
  const slot = new Int32Array(mask + 1).fill(-1);
  const near = (i: number, j: number): boolean => {
    const [a, b] = [i * 3, j * 3];
    return tol ? Math.hypot(P[a]! - P[b]!, P[a + 1]! - P[b + 1]!, P[a + 2]! - P[b + 2]!) <= tol : P[a] === P[b] && P[a + 1] === P[b + 1] && P[a + 2] === P[b + 2];
  };
  const bits = new Float64Array(3);
  const words = new Int32Array(bits.buffer);
  /** 격자 칸(tol이면 한 칸 = 4·tol, 아니면 비트 그대로) */
  const hash = (x: number, y: number, z: number): number => {
    bits[0] = x + 0;
    bits[1] = y + 0;
    bits[2] = z + 0;
    return mix(words[0]! ^ mix(words[1]!, 1), words[2]! ^ mix(words[3]!, 2), words[4]! ^ mix(words[5]!, 3)) & mask;
  };
  const cell = tol * 4;
  for (let i = 0; i < n; i++) {
    if (!(i & 0x3fff) && i) yield;
    let to = -1;
    const p = [P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!];
    const own = tol ? hash(Math.floor(p[0]! / cell), Math.floor(p[1]! / cell), Math.floor(p[2]! / cell)) : hash(p[0]!, p[1]!, p[2]!);
    for (let c = 0; c < (tol ? 8 : 1) && to < 0; c++) {
      let h = own;
      if (tol) {
        const q = p.map((v, k) => [Math.floor((v - tol) / cell), Math.floor((v + tol) / cell)][(c >> k) & 1]!);
        h = hash(q[0]!, q[1]!, q[2]!);
      }
      for (; slot[h]! >= 0; h = (h + 1) & mask)
        if (near(i, slot[h]!)) {
          to = slot[h]!;
          break;
        }
    }
    if (to >= 0) id[i] = id[to]!;
    else {
      id[i] = i;
      let h = own;
      while (slot[h]! >= 0) h = (h + 1) & mask;
      slot[h] = i;
    }
  }
  return id;
}

interface Knit {
  /** 삼각형마다 덩어리 번호 */
  comp: Int32Array;
  /** 뒤집어야 이웃과 방향이 맞는 삼각형 */
  flip: Uint8Array;
  /** 덩어리마다 모든 변이 짝지어졌는지 */
  shut: boolean[];
}

/** 삼각형들을 짝지은 변(정확히 두 번 쓰인 변)으로 이은 덩어리로 나눈다. 넘겨주는 rim에는 한 번만 쓰인 변의 [점, 점]을 담는다 */
function* knit(V: Int32Array, rim?: number[]): Generator<void, Knit> {
  const n = V.length / 3;
  const mask = pow2(n * 6) - 1;
  const [ka, kb, one, two] = [new Int32Array(mask + 1).fill(-1), new Int32Array(mask + 1), new Int32Array(mask + 1), new Int32Array(mask + 1).fill(-1)];
  const uses = new Uint8Array(mask + 1);
  const find = (a: number, b: number): number => {
    let h = mix(a, b) & mask;
    while (ka[h]! >= 0 && (ka[h] !== a || kb[h] !== b)) h = (h + 1) & mask;
    return h;
  };
  const edge = (t: number, e: number): [number, number] => [V[t * 3 + e]!, V[t * 3 + ((e + 1) % 3)]!];
  for (let t = 0; t < n; t++) {
    if (!(t & 0x1fff) && t) yield;
    for (let e = 0; e < 3; e++) {
      const [a, b] = edge(t, e);
      const h = find(Math.min(a, b), Math.max(a, b));
      ka[h] = Math.min(a, b);
      kb[h] = Math.max(a, b);
      const v = t * 2 + (a < b ? 0 : 1);
      if (!uses[h]) one[h] = v;
      else if (uses[h] === 1) two[h] = v;
      if (uses[h]! < 3) uses[h]!++;
    }
  }
  const up = Int32Array.from({ length: n }, (_, i) => i);
  /** 부모와 방향이 거꾸로인지 */
  const odd = new Uint8Array(n);
  const root = (t: number): [number, number] => {
    let r = t;
    let o = 0;
    while (up[r] !== r) {
      o ^= odd[r]!;
      r = up[r]!;
    }
    for (let c = t, q = o; up[c] !== c; ) {
      const next = up[c]!;
      const was = odd[c]!;
      up[c] = r;
      odd[c] = q;
      q ^= was;
      c = next;
    }
    return [r, o];
  };
  const size = new Int32Array(n).fill(1);
  const torn: number[] = [];
  for (let h = 0; h <= mask; h++) {
    if (!(h & 0xffff) && h) yield;
    if (ka[h]! < 0) continue;
    if (uses[h] === 1 && rim) rim.push(ka[h]!, kb[h]!);
    if (uses[h] !== 2) continue;
    const [a, oa] = root(one[h]! >> 1);
    const [b, ob] = root(two[h]! >> 1);
    // 같은 쪽으로 쓴 변이면 한쪽이 뒤집힌 것이다
    const want = (one[h]! & 1) === (two[h]! & 1) ? 1 : 0;
    if (a === b) {
      if ((oa ^ ob) !== want) torn.push(a);
      continue;
    }
    const [big, small] = size[a]! >= size[b]! ? [a, b] : [b, a];
    up[small] = big;
    odd[small] = oa ^ ob ^ want;
    size[big]! += size[small]!;
  }
  const comp = new Int32Array(n);
  const flip = new Uint8Array(n);
  const shut: boolean[] = [];
  const name = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    if (!(t & 0x3fff) && t) yield;
    const [r, o] = root(t);
    if (name[r]! < 0) name[r] = shut.push(true) - 1;
    comp[t] = name[r]!;
    flip[t] = o;
    for (let e = 0; e < 3; e++) {
      const [a, b] = edge(t, e);
      if (uses[find(Math.min(a, b), Math.max(a, b))] !== 2) shut[comp[t]!] = false;
    }
  }
  // 뫼비우스 띠처럼 방향을 맞출 수 없는 덩어리는 안팎이 없다
  for (const t of torn) shut[name[root(t)[0]]!] = false;
  return { comp, flip, shut };
}

/** 넓이 없는 삼각형과 겹쳐 적은 삼각형을 뺀 차례. cancel이면 방향이 반대인 두 장을 함께 없앤다(맞붙은 두 입체의 속 면) */
function tidy(V: Int32Array, cancel: boolean): number[] {
  const n = V.length / 3;
  const mask = pow2(n * 2) - 1;
  const slot = new Int32Array(mask + 1).fill(-1);
  const gone = new Uint8Array(n);
  /** 작은 번호부터 적은 셋과 그 도는 방향 */
  const norm = (t: number): [number, number, number, boolean] => {
    const [a, b, c] = [V[t * 3]!, V[t * 3 + 1]!, V[t * 3 + 2]!];
    const [x, y, z] = a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b];
    return y < z ? [x, y, z, true] : [x, z, y, false];
  };
  for (let t = 0; t < n; t++) {
    const [a, b, c, way] = norm(t);
    if (a === b || b === c) {
      gone[t] = 1;
      continue;
    }
    for (let h = mix(a, b, c) & mask; ; h = (h + 1) & mask) {
      const o = slot[h]!;
      if (o < 0) {
        slot[h] = t;
        break;
      }
      const [x, y, z, w] = norm(o);
      if (x !== a || y !== b || z !== c) continue;
      if (!gone[o]) {
        gone[t] = 1;
        if (cancel && w !== way) gone[o] = 1;
      } else slot[h] = t;
      break;
    }
  }
  const out: number[] = [];
  for (let t = 0; t < n; t++) if (!gone[t]) out.push(t);
  return out;
}

/** 삼각형 묶음의 부호 있는 부피와 겉넓이 */
export function measure(P: Float64Array): { vol: number; area: number } {
  let vol = 0;
  let area = 0;
  const [ox, oy, oz] = [P[0]!, P[1]!, P[2]!];
  for (let o = 0; o < P.length; o += 9) {
    const [ax, ay, az] = [P[o]! - ox, P[o + 1]! - oy, P[o + 2]! - oz];
    const [ux, uy, uz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!];
    const [vx, vy, vz] = [P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    vol += (ax * x + ay * y + az * z) / 6;
    area += Math.hypot(x, y, z) / 2;
  }
  return { vol, area };
}

const join = (list: readonly Float64Array[]): Float64Array => {
  const out = new Float64Array(list.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of list) {
    out.set(a, o);
    o += a.length;
  }
  return out;
};

/** 그물의 삼각형들을 세계 좌표로(삼각형마다 아홉 수) */
export function* trianglesOf(m: Mesh3d): Generator<void, Float64Array> {
  const idx = m.indices;
  const nt = Math.floor((idx ? idx.length : m.positions.length / 3) / 3);
  const P = new Float64Array(nt * 9);
  const o = m.origin ?? [0, 0, 0];
  const M = m.matrix;
  for (let i = 0; i < nt * 3; i++) {
    if (!(i & 0x7fff) && i) yield;
    const v = (idx ? idx[i]! : i) * 3;
    const [x, y, z] = [m.positions[v]! + o[0]!, m.positions[v + 1]! + o[1]!, m.positions[v + 2]! + o[2]!];
    if (M) for (let k = 0; k < 3; k++) P[i * 3 + k] = M[k]! * x + M[k + 4]! * y + M[k + 8]! * z + M[k + 12]!;
    else {
      P[i * 3] = x;
      P[i * 3 + 1] = y;
      P[i * 3 + 2] = z;
    }
  }
  return P;
}

/** 요소의 그물들로 형상을 만든다: 덩어리마다 닫혔는지 보고 입체와 면으로 가른다 */
export function* shapeOf(meshes: readonly Mesh3d[]): Generator<void, Shape> {
  const shells: Float64Array[] = [];
  /** 닫히지 않은 삼각형(요소 전체에서 다시 이어 본다 — 색이 다른 면마다 그물이 나뉜 입체) */
  const loose: Float64Array[] = [];
  function* sort(P: Float64Array, tol: number, trust: boolean, rest: Float64Array[]): Generator<void, void> {
    const W = yield* weld(P, tol);
    let keep = tidy(W, trust);
    const flat = trust && !keep.length;
    if (flat) keep = tidy(W, false);
    if (!keep.length) return;
    const V = new Int32Array(keep.length * 3);
    keep.forEach((t, i) => V.set(W.subarray(t * 3, t * 3 + 3), i * 3));
    const k = yield* knit(V);
    const size = new Int32Array(k.shut.length);
    for (let i = 0; i < keep.length; i++) size[k.comp[i]!]!++;
    const parts = Array.from(size, (s) => new Float64Array(s * 9));
    size.fill(0);
    for (let i = 0; i < keep.length; i++) {
      const c = k.comp[i]!;
      const [to, o] = [parts[c]!, size[c]!++ * 9];
      const turn = k.flip[i] && k.shut[c];
      for (let e = 0; e < 3; e++) {
        const v = keep[i]! * 3 + (turn && e ? 3 - e : e);
        to.set(P.subarray(v * 3, v * 3 + 3), o + e * 3);
      }
    }
    const open = parts.filter((p, c) => {
      if (!k.shut[c]) return true;
      shells.push(p);
      return false;
    });
    // 형상 워커가 닫혔다고 한 그물은 T자 이음이 남아 있어도 통째로 닫힌 것이다
    if (open.length) (trust && !flat ? shells : rest).push(join(open));
  }
  for (const m of meshes) {
    const P = yield* trianglesOf(m);
    if (P.length) yield* sort(P, 0, !!m.closed, loose);
  }
  const faces: Float64Array[] = [];
  if (loose.length) yield* sort(join(loose), 1e-5, false, faces);

  const shape: Shape = { solids: [], sheet: null, box: emptyBox(), tris: 0, vol: 0, area: 0, tree: null };
  const holes: { P: Float64Array; vol: number; box: Float64Array }[] = [];
  for (const P of shells) {
    const { vol, area } = measure(P);
    if (Math.abs(vol) <= area * THIN) faces.push(P);
    else if (vol < 0) holes.push({ P, vol, box: soup(P).box });
    else shape.solids.push({ ...soup(P), vol, planes: null });
    yield;
  }
  const turned = (P: Float64Array): Float64Array => {
    const out = P.slice();
    for (let o = 0; o < P.length; o += 9) {
      out.set(P.subarray(o + 3, o + 6), o + 6);
      out.set(P.subarray(o + 6, o + 9), o + 3);
    }
    return out;
  };
  if (holes.length) {
    const outer = [...shape.solids];
    const tree = yield* soupTree(outer);
    const extra = new Map<Solid, Float64Array[]>();
    for (const h of holes) {
      // 속이 빈 입체의 빈 곳이면 그것을 품은 가장 작은 입체에 넣고, 아니면 안팎이 뒤집힌 입체다
      let host: Solid | null = null;
      for (const i of tree.hits(h.box)) {
        const s = outer[i]!;
        if (host && s.vol >= host.vol) continue;
        if ([0, 1, 2].some((k) => h.box[k]! < s.box[k]! - FLAT || h.box[k + 3]! > s.box[k + 3]! + FLAT)) continue;
        yield* treeOf(s);
        if (inside(s, [h.P[0]!, h.P[1]!, h.P[2]!])) host = s;
      }
      if (host) extra.set(host, [...(extra.get(host) ?? []), h.P]);
      else shape.solids.push({ ...soup(turned(h.P)), vol: -h.vol, planes: null });
      yield;
    }
    for (const [s, list] of extra) {
      const merged = join([s.P, ...list]);
      shape.solids[shape.solids.indexOf(s)] = { ...soup(merged), vol: measure(merged).vol, planes: null };
    }
  }
  for (const s of shape.solids) {
    s.planes = convexPlanes(s);
    shape.vol += s.vol;
    shape.area += measure(s.P).area;
    shape.tris += s.n;
    grow(shape.box, s.box);
    yield;
  }
  if (faces.length) {
    const P = join(faces);
    const W = yield* weld(P, 1e-5);
    const rim: number[] = [];
    yield* knit(W, rim);
    const edges = new Float64Array(rim.length * 3);
    rim.forEach((v, i) => edges.set(P.subarray(v * 3, v * 3 + 3), i * 3));
    shape.sheet = { ...soup(P), rim: edges, rimTree: null };
    shape.area += measure(P).area;
    shape.tris += shape.sheet.n;
    grow(shape.box, shape.sheet.box);
  }
  return shape;
}

function grow(a: Float64Array, b: Box): void {
  for (let k = 0; k < 3; k++) {
    a[k] = Math.min(a[k]!, b[k]!);
    a[k + 3] = Math.max(a[k + 3]!, b[k + 3]!);
  }
}

export function soupTree(list: readonly Soup[]): Generator<void, BoxTree> {
  const B = new Float64Array(list.length * 6);
  list.forEach((s, i) => B.set(s.box, i * 6));
  return BoxTree.grow(list.length, B);
}

/** 축이나 흔한 각에 걸리지 않는 방향들 */
const RAYS: V3[] = [
  [0.5377165, 0.2718391, 0.7981213],
  [-0.3141877, 0.8660912, 0.3889173],
  [0.7071931, -0.6180223, 0.3432177],
  [-0.4142423, -0.3819911, -0.8261337],
];

/** 점이 입체 안에 있는지: 반직선이 겉을 지난 수의 홀짝(변을 스치면 다른 방향으로) */
export function inside(s: Solid, p: Readonly<V3>): boolean {
  if (s.planes) return depthAt(s, p) > 0;
  for (let k = 0; k < 3; k++) if (p[k]! < s.box[k]! || p[k]! > s.box[k + 3]!) return false;
  const { P } = s;
  let odd = false;
  for (const d of RAYS) {
    let graze = false;
    odd = false;
    s.tree!.ray(p, d, (t) => {
      const o = t * 9;
      const [ax, ay, az] = [P[o]!, P[o + 1]!, P[o + 2]!];
      const [ux, uy, uz] = [P[o + 3]! - ax, P[o + 4]! - ay, P[o + 5]! - az];
      const [vx, vy, vz] = [P[o + 6]! - ax, P[o + 7]! - ay, P[o + 8]! - az];
      const [qx, qy, qz] = [d[1] * vz - d[2] * vy, d[2] * vx - d[0] * vz, d[0] * vy - d[1] * vx];
      const det = ux * qx + uy * qy + uz * qz;
      if (det === 0) return;
      const [wx, wy, wz] = [p[0] - ax, p[1] - ay, p[2] - az];
      const u = (wx * qx + wy * qy + wz * qz) / det;
      const [rx, ry, rz] = [wy * uz - wz * uy, wz * ux - wx * uz, wx * uy - wy * ux];
      const v = (d[0] * rx + d[1] * ry + d[2] * rz) / det;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) return;
      if ((vx * rx + vy * ry + vz * rz) / det <= 0) return;
      if (u < 1e-9 || v < 1e-9 || u + v > 1 - 1e-9) graze = true;
      odd = !odd;
    });
    if (!graze) return odd;
  }
  return odd;
}

export const corner = (P: Float64Array, o: number): V3 => [P[o]!, P[o + 1]!, P[o + 2]!];
export const gap2 = (a: Readonly<V3>, b: Readonly<V3>): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** 입체 안에서 잰 겉까지의 거리(밖이면 음수). 볼록하지 않으면 삼각형 나무가 있어야 한다 */
function depthAt(s: Solid, p: Readonly<V3>): number {
  if (s.planes) {
    const q = s.planes;
    let d = Infinity;
    for (let i = 0; i < q.length; i += 4) d = Math.min(d, q[i + 3]! - q[i]! * p[0] - q[i + 1]! * p[1] - q[i + 2]! * p[2]);
    return d;
  }
  const d = Math.sqrt(s.tree!.nearest(p, (t) => gap2(p, closestPtTri(p as V3, corner(s.P, t * 9), corner(s.P, t * 9 + 3), corner(s.P, t * 9 + 6)))));
  return inside(s, p) ? d : -d;
}

// ── 선형 계획: 변수 넷(x, y, z, ρ)에서 ρ를 가장 크게 ──

/** 제약 a·(x, y, z, ρ) ≤ d */
const ROW = new Float64Array(4 * 1024);
const RHS = new Float64Array(1024);
let rows = 0;
const row = (x: number, y: number, z: number, r: number, d: number): void => {
  ROW.set([x, y, z, r], rows * 4);
  RHS[rows++] = d;
};
const M4 = new Float64Array(20);
/** M4(4×5 확대 행렬)를 푼다. 풀 수 없으면 null */
function solve4(): [number, number, number, number] | null {
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(M4[r * 5 + c]!) > Math.abs(M4[p * 5 + c]!)) p = r;
    const v = M4[p * 5 + c]!;
    if (Math.abs(v) < 1e-12) return null;
    if (p !== c)
      for (let k = c; k < 5; k++) {
        const s = M4[p * 5 + k]!;
        M4[p * 5 + k] = M4[c * 5 + k]!;
        M4[c * 5 + k] = s;
      }
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const f = M4[r * 5 + c]! / v;
      if (f) for (let k = c; k < 5; k++) M4[r * 5 + k]! -= f * M4[c * 5 + k]!;
    }
  }
  return [M4[4]! / M4[0]!, M4[9]! / M4[6]!, M4[14]! / M4[12]!, M4[19]! / M4[18]!];
}

/**
 * 쌍대 단체법. 첫 네 줄은 「ρ ≤ 한도, x·y·z ≤ 칸의 끝」이라야 한다(늘 쌍대로 맞는 첫 바탕). 값은 단계마다 줄기만 하니 언제 멈춰도 위쪽 한도로 옳다.
 * need 아래로 내려가면 그만둔다. 맞는 점이 없으면 [_, _, _, -Infinity]
 */
function top(need: number): [number, number, number, number] {
  const base = [0, 1, 2, 3];
  const y = [1, 0, 0, 0];
  let x: [number, number, number, number] = [RHS[1]!, RHS[2]!, RHS[3]!, RHS[0]!];
  for (let step = 0; step < 120; step++) {
    if (x[3] < need) return x;
    let worst = 1e-9;
    let enter = -1;
    for (let i = 0; i < rows; i++) {
      const v = ROW[i * 4]! * x[0] + ROW[i * 4 + 1]! * x[1] + ROW[i * 4 + 2]! * x[2] + ROW[i * 4 + 3]! * x[3] - RHS[i]!;
      if (v > worst) {
        worst = v;
        enter = i;
      }
    }
    if (enter < 0) return x;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) M4[r * 5 + c] = ROW[base[c]! * 4 + r]!;
      M4[r * 5 + 4] = ROW[enter * 4 + r]!;
    }
    const a = solve4();
    if (!a) return x;
    // 나갈 줄은 한도 안에서 가장 큰 것으로 고른다. 비율만 보면 거의 평행한 두 면(좌표가 Float32라 1e-7쯤 어긋남)에서 1e-8짜리로 나누어 풀이가 무너진다
    let limit = Infinity;
    for (let i = 0; i < 4; i++) if (a[i]! > 1e-9) limit = Math.min(limit, (y[i]! + 1e-7) / a[i]!);
    let leave = -1;
    for (let i = 0; i < 4; i++) if (a[i]! > 1e-9 && y[i]! / a[i]! <= limit && (leave < 0 || a[i]! > a[leave]!)) leave = i;
    if (leave < 0) return [x[0], x[1], x[2], -Infinity];
    const t = y[leave]! / a[leave]!;
    for (let i = 0; i < 4; i++) y[i] = Math.max(0, y[i]! - t * a[i]!);
    y[leave] = t;
    base[leave] = enter;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) M4[r * 5 + c] = ROW[base[r]! * 4 + c]!;
      M4[r * 5 + 4] = RHS[base[r]!]!;
    }
    const next = solve4();
    if (!next) return x;
    x = next;
  }
  return x;
}

// ── 칸 둘레의 면 ──

/** 칸 둘레에서 입체의 생김: 모두 지켜야 하는 평면(all)과 하나만 지키면 되는 평면(any — 오목한 모서리·구멍 벽) */
interface Near {
  all: number[];
  any: number[];
  /** any를 쓸 때 ρ에 곱하는 값: 법선들이 그 가운데 방향에서 벌어진 가장 큰 각의 코사인 */
  cos: number;
}
const POLY = new Float64Array(64);
const POLY2 = new Float64Array(64);
/** 삼각형을 상자로 자른 다각형의 점 수(POLY에 담는다) */
function clip(P: Float64Array, o: number, lo: Readonly<V3>, hi: Readonly<V3>): number {
  let n = 3;
  for (let i = 0; i < 9; i++) POLY[i] = P[o + i]!;
  for (let k = 0; k < 3; k++)
    for (let side = 0; side < 2; side++) {
      const at = side ? hi[k]! : lo[k]!;
      const sign = side ? -1 : 1;
      let m = 0;
      for (let i = 0; i < n; i++) {
        const [a, b] = [i * 3, ((i + 1) % n) * 3];
        const [da, db] = [(POLY[a + k]! - at) * sign, (POLY[b + k]! - at) * sign];
        if (da >= 0) {
          POLY2.set(POLY.subarray(a, a + 3), m * 3);
          m++;
        }
        if (da >= 0 !== db >= 0) {
          const f = da / (da - db);
          for (let q = 0; q < 3; q++) POLY2[m * 3 + q] = POLY[a + q]! + (POLY[b + q]! - POLY[a + q]!) * f;
          m++;
        }
      }
      if (!m) return 0;
      POLY.set(POLY2.subarray(0, m * 3));
      n = m;
    }
  return n;
}

/**
 * 상자 [lo, hi] 안의 겉을 평면으로 읽는다. slack = 받는 어긋남. mid = 상자 안의 점과 그 점이 안인지(안팎을 맞춰 볼 때).
 * 볼록·오목이 섞였거나 면이 너무 많으면 'mixed', 겉이 없으면 'in'·'out'
 */
function nearOf(s: Solid, lo: Readonly<V3>, hi: Readonly<V3>, slack: number, mid: Readonly<V3>, midIn: boolean): Near | 'mixed' | 'in' | 'out' {
  if (s.planes) return { all: s.planes as unknown as number[], any: [], cos: 1 };
  const list = s.tree!.hits([lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]], [], 256);
  if (list.length > 256) return 'mixed';
  const planes: number[] = [];
  const pts: number[] = [];
  const own: number[] = [];
  for (const t of list) {
    const [x, y, z] = [s.N[t * 3]!, s.N[t * 3 + 1]!, s.N[t * 3 + 2]!];
    if (!x && !y && !z) continue;
    const n = clip(s.P, t * 9, lo, hi);
    if (!n) continue;
    let plane = -1;
    for (let q = 0; q < planes.length && plane < 0; q += 4) {
      const [a, b, c, d] = [planes[q]!, planes[q + 1]!, planes[q + 2]!, planes[q + 3]!];
      if (a * x + b * y + c * z < 0.9) continue;
      plane = q;
      for (let i = 0; i < n && plane >= 0; i++) if (Math.abs(a * POLY[i * 3]! + b * POLY[i * 3 + 1]! + c * POLY[i * 3 + 2]! - d) > slack / 4) plane = -1;
    }
    if (plane < 0) {
      if (planes.length >= 160) return 'mixed';
      plane = planes.push(x, y, z, x * s.P[t * 9]! + y * s.P[t * 9 + 1]! + z * s.P[t * 9 + 2]!) - 4;
    }
    for (let i = 0; i < n; i++) {
      pts.push(POLY[i * 3]!, POLY[i * 3 + 1]!, POLY[i * 3 + 2]!);
      own.push(plane);
    }
  }
  if (!planes.length) return midIn ? 'in' : 'out';
  // 먼저 거의 어긋남 없이, 안 되면 어긋남을 받아서 읽는다(칸 끝에 1 mm만 든 옆면이 어긋남으로 묻히면 오목한 모서리의 짝을 잃는다)
  return sortPlanes(planes, pts, own, slack / 16, mid, midIn) ?? sortPlanes(planes, pts, own, slack, mid, midIn) ?? 'mixed';
}

/** 평면들을 「모두 지킬 것」과 「하나만 지킬 것」으로 가른다. 그렇게 읽히지 않으면 null. pts = 상자로 자른 겉의 점, own = 그 점이 놓인 평면 */
function sortPlanes(planes: number[], pts: number[], own: number[], slack: number, mid: Readonly<V3>, midIn: boolean): Near | null {
  const all: number[] = [];
  const any: number[] = [];
  const bent = new Set<number>();
  /** 점이 평면 q보다 바깥으로 나간 만큼 */
  const over = (q: number, x: number, y: number, z: number): number => planes[q]! * x + planes[q + 1]! * y + planes[q + 2]! * z - planes[q + 3]!;
  for (let q = 0; q < planes.length; q += 4) {
    let most = 0;
    for (let i = 0; i < pts.length; i += 3) most = Math.max(most, over(q, pts[i]!, pts[i + 1]!, pts[i + 2]!));
    if (most <= slack) all.push(planes[q]!, planes[q + 1]!, planes[q + 2]!, planes[q + 3]! + most);
    else bent.add(q);
  }
  if (bent.size === 1) return null;
  let cos = 1;
  if (bent.size) {
    const axis = [0, 0, 0];
    let dent = 0;
    for (const q of bent) {
      for (let i = 0; i < own.length; i++) {
        if (!bent.has(own[i]!)) continue;
        const v = over(q, pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!);
        if (v < -slack) return null;
        dent = Math.max(dent, -v);
      }
      for (let k = 0; k < 3; k++) axis[k]! += planes[q + k]!;
    }
    const l = Math.hypot(axis[0]!, axis[1]!, axis[2]!) || 1;
    for (const q of bent) {
      any.push(planes[q]!, planes[q + 1]!, planes[q + 2]!, planes[q + 3]! + dent);
      cos = Math.min(cos, (planes[q]! * axis[0]! + planes[q + 1]! * axis[1]! + planes[q + 2]! * axis[2]!) / l);
    }
    cos = Math.max(0, cos);
  }
  // 읽은 평면들이 말하는 안팎이 정말인지 한 점으로 맞춰 본다(겹쳐 적은 면)
  const under = (l: number[], q: number): number => l[q + 3]! - l[q]! * mid[0] - l[q + 1]! * mid[1] - l[q + 2]! * mid[2];
  let say = Infinity;
  for (let q = 0; q < all.length; q += 4) say = Math.min(say, under(all, q));
  let one = -Infinity;
  for (let q = 0; q < any.length; q += 4) one = Math.max(one, under(any, q));
  if (any.length) say = Math.min(say, one);
  return Math.abs(say) > 2 * slack && say > 0 !== midIn ? null : { all, any, cos };
}

/**
 * 오목한 모서리(평면 둘)까지의 거리는 p의 볼록 함수다. 가운데의 접평면을 칸의 여덟 꼭짓점 위로 올리면 칸 안에서 늘 그 위에 있다 → ρ의 제약 한 줄.
 * 모서리를 따라서는 거리가 같으니 긴 칸에서도 칸 너비의 제곱으로 좁혀진다
 */
function edgeRow(q: number[], lo: Readonly<V3>, hi: Readonly<V3>): void {
  const c = q[0]! * q[4]! + q[1]! * q[5]! + q[2]! * q[6]!;
  if (c > 0.9999 || c < -0.9999) return;
  const under = (p: Readonly<V3>): [number, number] => [q[3]! - q[0]! * p[0] - q[1]! * p[1] - q[2]! * p[2], q[7]! - q[4]! * p[0] - q[5]! * p[1] - q[6]! * p[2]];
  /** 거리와 두 평면 쪽 기울기의 몫 */
  const f = (a: number, b: number): [number, number, number] => {
    if (a <= 0 && b <= 0) return [0, 0, 0];
    if (a > 0 && a * c >= b) return [a, 1, 0];
    if (b > 0 && b * c >= a) return [b, 0, 1];
    const d = Math.sqrt((a * a + b * b - 2 * c * a * b) / (1 - c * c));
    return [d, (a - c * b) / ((1 - c * c) * d), (b - c * a) / ((1 - c * c) * d)];
  };
  const mid = [0, 1, 2].map((k) => (lo[k]! + hi[k]!) / 2) as V3;
  const [d, u, v] = f(...under(mid));
  if (!(d > 0)) return;
  const g = [0, 1, 2].map((k) => -(u * q[k]! + v * q[k + 4]!)) as V3;
  const base = d - g[0] * mid[0] - g[1] * mid[1] - g[2] * mid[2];
  let lift = 0;
  for (let i = 0; i < 8; i++) {
    const p: V3 = [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]];
    lift = Math.max(lift, f(...under(p))[0] - base - g[0] * p[0] - g[1] * p[1] - g[2] * p[2]);
  }
  row(-g[0], -g[1], -g[2], 1, base + lift);
}

export interface Hit {
  /** 깊이(m) */
  depth: number;
  at: V3;
  /** 칸이 너무 많아 깊이를 덜 촘촘히 잰 것 */
  rough: boolean;
}

/** 셈 횟수(칸)를 센 것 — 시험이 넓은 면·긴 모서리에서 칸이 크기에 따라 늘지 않는지 볼 때 */
export const tally = { cells: 0 };

interface Cell {
  lo: V3;
  hi: V3;
  up: number;
  tri: number;
}

/** 이만큼 칸을 보고도 끝나지 않으면 간격을 넓힌다(답이 있을 때·아직 없을 때) */
const CELLS = [3000, 20000] as const;

/**
 * 입체 B와 A(입체 하나, 또는 면)가 겹친 깊이. floor(m) 이상만 찾는다.
 * 칸을 위쪽 한도가 큰 것부터 꺼내 보고, 한도가 지금 답을 못 넘으면 끝낸다
 */
function* dig(A: Solid | Sheet, B: Solid, least: number): Generator<void, Hit | null> {
  const flat = 'rim' in A ? A : null;
  const solid = flat ? null : (A as Solid);
  /** 공의 지름(입체끼리)인지 들어간 거리(면)인지 */
  const per = flat ? 1 : 2;
  const floor = least / per;
  const lo = [0, 1, 2].map((k) => Math.max(B.box[k]! + floor, A.box[k]! + (flat ? 0 : floor))) as V3;
  const hi = [0, 1, 2].map((k) => Math.min(B.box[k + 3]! - floor, A.box[k + 3]! - (flat ? 0 : floor))) as V3;
  if (lo.some((v, k) => v > hi[k]!)) return null;
  if (!B.planes) yield* treeOf(B);
  if (solid && !solid.planes) yield* treeOf(solid);

  let best = 0;
  let at: V3 = [0, 0, 0];
  let wide = 1;
  const need = (): number => (best >= floor ? best + Math.max(floor / 16, best * 0.002) * wide : floor * (1 + (wide - 1) / 8));
  const triAt = (t: number): [V3, V3, V3] => [corner(A.P, t * 9), corner(A.P, t * 9 + 3), corner(A.P, t * 9 + 6)];
  const value = (p: V3): number => (solid ? Math.min(depthAt(solid, p), depthAt(B, p)) : depthAt(B, p));
  /** 면이면 p를 그 삼각형 위로 옮긴다 */
  const seat = (p: V3, tri: number): V3 => (flat ? closestPtTri(p, ...triAt(tri)) : p);

  const heap: Cell[] = [];
  const push = (c: Cell): void => {
    let i = heap.push(c) - 1;
    for (; i && heap[(i - 1) >> 1]!.up < c.up; i = (i - 1) >> 1) heap[i] = heap[(i - 1) >> 1]!;
    heap[i] = c;
  };
  const pop = (): Cell => {
    const first = heap[0]!;
    const last = heap.pop()!;
    if (!heap.length) return first;
    let i = 0;
    for (;;) {
      let k = i * 2 + 1;
      if (k >= heap.length) break;
      if (k + 1 < heap.length && heap[k + 1]!.up > heap[k]!.up) k++;
      if (heap[k]!.up <= last.up) break;
      heap[i] = heap[k]!;
      i = k;
    }
    heap[i] = last;
    return first;
  };
  /** 면이면 칸을 삼각형의 잘린 자리로 줄인다(닿지 않으면 버린다) */
  const seed = (a: V3, b: V3, up: number, tri: number): void => {
    if (!flat) return push({ lo: a, hi: b, up, tri });
    const n = clip(A.P, tri * 9, a, b);
    if (!n) return;
    const [p, q] = [[...b] as V3, [...a] as V3];
    for (let i = 0; i < n * 3; i++) {
      p[i % 3] = Math.min(p[i % 3]!, POLY[i]!);
      q[i % 3] = Math.max(q[i % 3]!, POLY[i]!);
    }
    push({ lo: p, hi: q, up, tri });
  };
  if (flat) for (const t of (yield* treeOf(flat)).hits([...lo, ...hi])) seed(lo, hi, Infinity, t);
  else push({ lo, hi, up: Infinity, tri: -1 });

  let seen = 0;
  while (heap.length) {
    const c = pop();
    if (c.up < need()) break;
    if (!(++seen & 7)) yield;
    tally.cells++;
    if (seen > CELLS[best >= floor ? 0 : 1] && !(seen % 500)) wide *= 2;
    const mid = seat([0, 1, 2].map((k) => (c.lo[k]! + c.hi[k]!) / 2) as V3, c.tri);
    const reach = Math.hypot(...[0, 1, 2].map((k) => Math.max(c.hi[k]! - mid[k]!, mid[k]! - c.lo[k]!)));
    const [sa, sb] = [solid ? depthAt(solid, mid) : Infinity, depthAt(B, mid)];
    if (Math.min(sa, sb) > best) {
      best = Math.min(sa, sb);
      at = mid;
    }
    c.up = Math.min(c.up, sa + reach, sb + reach);
    let gone = reach < 1e-7;
    /** 축마다 나눌 만한 정도: 오목한 모서리는 그 면들의 법선이 향하는 쪽으로만 나눈다(모서리를 따라 나누면 칸만 는다) */
    let bend = [1, 1, 1];
    while (!gone) {
      const m = need();
      if (c.up < m) {
        gone = true;
        break;
      }
      const [a, b] = [c.lo.map((v) => v - m) as V3, c.hi.map((v) => v + m) as V3];
      const nb = nearOf(B, a, b, m / 8, mid, sb > 0);
      const na = solid ? nearOf(solid, a, b, m / 8, mid, sa > 0) : 'in';
      if (na === 'out' || nb === 'out') {
        gone = true;
        break;
      }
      if (na === 'mixed' || nb === 'mixed') break;
      rows = 0;
      row(0, 0, 0, 1, c.up);
      for (let k = 0; k < 3; k++) row(+(k === 0), +(k === 1), +(k === 2), 0, c.hi[k]!);
      for (let k = 0; k < 3; k++) row(-(k === 0), -(k === 1), -(k === 2), 0, -c.lo[k]!);
      if (flat) {
        const [p, q, r] = triAt(c.tri);
        const [x, y, z] = [flat.N[c.tri * 3]!, flat.N[c.tri * 3 + 1]!, flat.N[c.tri * 3 + 2]!];
        const d = x * p[0] + y * p[1] + z * p[2];
        row(x, y, z, 0, d + 1e-9);
        row(-x, -y, -z, 0, 1e-9 - d);
        for (const [u, v] of [[p, q], [q, r], [r, p]] as const) {
          const [ex, ey, ez] = [v[0] - u[0], v[1] - u[1], v[2] - u[2]];
          const [nx, ny, nz] = [ey * z - ez * y, ez * x - ex * z, ex * y - ey * x];
          const l = Math.hypot(nx, ny, nz);
          if (l) row(nx / l, ny / l, nz / l, 0, (nx * u[0] + ny * u[1] + nz * u[2]) / l + 1e-9);
        }
      }
      for (const n of [na, nb]) if (n !== 'in') for (let q = 0; q < n.all.length; q += 4) row(n.all[q]!, n.all[q + 1]!, n.all[q + 2]!, 1, n.all[q + 3]!);
      const [oa, ob] = [na === 'in' ? [] : na.any, nb === 'in' ? [] : nb.any];
      for (const o of [oa, ob]) if (o.length === 8) edgeRow(o, c.lo, c.hi);
      const [ca, cb] = [oa.length / 4 || 1, ob.length / 4 || 1];
      if (ca * cb > 64) break;
      const fixed = rows;
      let high: [number, number, number, number] | null = null;
      for (let i = 0; i < ca; i++)
        for (let j = 0; j < cb; j++) {
          rows = fixed;
          if (oa.length) row(oa[i * 4]!, oa[i * 4 + 1]!, oa[i * 4 + 2]!, (na as Near).cos, oa[i * 4 + 3]!);
          if (ob.length) row(ob[j * 4]!, ob[j * 4 + 1]!, ob[j * 4 + 2]!, (nb as Near).cos, ob[j * 4 + 3]!);
          const x = top(m);
          if (!high || x[3] > high[3]) high = x;
        }
      if (high![3] < m) {
        gone = true;
        break;
      }
      const p = seat([high![0], high![1], high![2]], c.tri);
      const v = value(p);
      if (v > best) {
        best = v;
        at = p;
      }
      // 볼록한 입체 둘은 이 한 번이 정확한 답이다. 풀이가 끝까지 가지 못해 한도와 그 점의 깊이가 다르면 나누어 찾는다
      if (solid?.planes && B.planes && v > high![3] - m / 100) return best >= floor ? { depth: best * per, at, rough: false } : null;
      if (need() <= m) {
        const w = [0, 1, 2].map((k) => [...oa, ...ob].reduce((x, n, i) => (i % 4 === k ? Math.max(x, Math.abs(n)) : x), 0));
        if (w.some((v) => v > 0.1)) bend = w;
        break;
      }
    }
    if (gone) continue;
    const k = [0, 1, 2].reduce((x, y) => ((c.hi[y]! - c.lo[y]!) * bend[y]! > (c.hi[x]! - c.lo[x]!) * bend[x]! ? y : x));
    const cut = (c.lo[k]! + c.hi[k]!) / 2;
    const [h, l] = [[...c.hi] as V3, [...c.lo] as V3];
    h[k] = cut;
    l[k] = cut;
    seed(c.lo, h, c.up, c.tri);
    seed(l, c.hi, c.up, c.tri);
  }
  return best >= floor ? { depth: best * per, at, rough: wide > 1 } : null;
}

/** 두 삼각형이 서로 지나는 선분(맞닿기만 하거나 한 평면이면 null) */
function cross(P: Float64Array, a: number, n: Readonly<V3>, Q: Float64Array, b: number, m: Readonly<V3>): [V3, V3] | null {
  const dir: V3 = [n[1] * m[2] - n[2] * m[1], n[2] * m[0] - n[0] * m[2], n[0] * m[1] - n[1] * m[0]];
  if (Math.hypot(...dir) < 1e-6) return null;
  /** 삼각형이 평면을 지나는 두 점 */
  const slice = (T: Float64Array, o: number, q: Readonly<V3>, d: number): V3[] => {
    const v = [0, 3, 6].map((k) => corner(T, o + k));
    const h = v.map((p) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2] - d);
    const out: V3[] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if (h[i]! > 0 === h[j]! > 0) continue;
      const f = h[i]! / (h[i]! - h[j]!);
      out.push([0, 1, 2].map((k) => v[i]![k]! + (v[j]![k]! - v[i]![k]!) * f) as V3);
    }
    return out;
  };
  const dot = (p: Readonly<V3>, q: Readonly<V3>): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const s = slice(P, a, m, dot(corner(Q, b), m));
  const t = slice(Q, b, n, dot(corner(P, a), n));
  if (s.length < 2 || t.length < 2) return null;
  const ord = (l: V3[]): V3[] => (dot(l[0]!, dir) <= dot(l[1]!, dir) ? l : [l[1]!, l[0]!]);
  const [s0, s1] = ord(s) as [V3, V3];
  const [t0, t1] = ord(t) as [V3, V3];
  const from = dot(s0, dir) >= dot(t0, dir) ? s0 : t0;
  const to = dot(s1, dir) <= dot(t1, dir) ? s1 : t1;
  return dot(from, dir) <= dot(to, dir) ? [from, to] : null;
}

/** 면만 있는 형상 둘이 서로 뚫은 깊이 */
function* pierce(A: Sheet, B: Sheet, least: number): Generator<void, Hit | null> {
  if (A.n > B.n) return yield* pierce(B, A, least);
  const tree = yield* treeOf(B);
  for (const s of [A, B]) {
    if (s.rimTree) continue;
    const R = new Float64Array(s.rim.length);
    for (let i = 0; i < R.length; i += 6)
      for (let k = 0; k < 3; k++) {
        R[i + k] = Math.min(s.rim[i + k]!, s.rim[i + k + 3]!);
        R[i + k + 3] = Math.max(s.rim[i + k]!, s.rim[i + k + 3]!);
      }
    s.rimTree = yield* BoxTree.grow(R.length / 6, R);
  }
  /** 가장자리까지의 거리(가장자리가 없으면 상자의 크기) */
  const rim = (s: Sheet, p: V3): number => {
    const size = Math.hypot(s.box[3]! - s.box[0]!, s.box[4]! - s.box[1]!, s.box[5]! - s.box[2]!);
    return s.rim.length ? Math.sqrt(s.rimTree!.nearest(p, (i) => closestSegSeg(p, p, corner(s.rim, i * 6), corner(s.rim, i * 6 + 3)).d2, size * size)) : size;
  };
  let best = 0;
  let at: V3 = [0, 0, 0];
  const near: number[] = [];
  for (const t of (yield* treeOf(A)).hits(B.box)) {
    yield;
    near.length = 0;
    const n = corner(A.N, t * 3);
    for (const u of tree.hits([...A.tree!.B.subarray(t * 6, t * 6 + 6)], near)) {
      const m = corner(B.N, u * 3);
      const s = cross(A.P, t * 9, n, B.P, u * 9, m);
      if (!s) continue;
      const sin = Math.min(1, Math.hypot(n[1] * m[2] - n[2] * m[1], n[2] * m[0] - n[0] * m[2], n[0] * m[1] - n[1] * m[0]));
      for (const f of [0.5, 0, 1, 0.25, 0.75]) {
        const p = [0, 1, 2].map((k) => s[0][k]! + (s[1][k]! - s[0][k]!) * f) as V3;
        const d = Math.min(rim(A, p), rim(B, p)) * sin;
        if (d > best) {
          best = d;
          at = p;
        }
      }
    }
  }
  return best >= least ? { depth: best, at, rough: false } : null;
}

export type Kind = 'cross' | 'in' | 'holds' | 'same' | 'sheet';
export interface Clash extends Hit {
  /** 뚫음 · a가 b 안에 듦 · a가 b를 품음 · 같은 자리에 똑같이 놓임 · 면만 있는 형상이 낀 뚫음 */
  kind: Kind;
}

/** a의 모든 점이 b의 어느 한 입체 안에(또는 겉에) 있는지 */
function* within(a: Shape, b: Shape, tol: number): Generator<void, boolean> {
  if (!b.solids.length || [0, 1, 2].some((k) => a.box[k]! < b.box[k]! - tol || a.box[k + 3]! > b.box[k + 3]! + tol)) return false;
  for (const s of b.solids) if (!s.planes) yield* treeOf(s);
  const tree = (b.tree ??= yield* soupTree(b.solids));
  let work = 0;
  for (const s of [...a.solids, ...(a.sheet ? [a.sheet] : [])])
    for (let o = 0; o < s.P.length; o += 3) {
      const p = corner(s.P, o);
      if (!tree.hits([p[0] - tol, p[1] - tol, p[2] - tol, p[0] + tol, p[1] + tol, p[2] + tol]).some((i) => depthAt(b.solids[i]!, p) >= -tol)) return false;
      if (!(++work & 63)) yield;
    }
  return true;
}

/** 두 형상의 상자·부피·겉넓이가 같은지(같은 것을 같은 자리에 두 번 놓은 것) */
function same(a: Shape, b: Shape, tol: number): boolean {
  for (let k = 0; k < 6; k++) if (Math.abs(a.box[k]! - b.box[k]!) > tol) return false;
  const like = (x: number, y: number): boolean => Math.abs(x - y) <= 0.01 * Math.max(x, y);
  return like(a.vol, b.vol) && like(a.area, b.area);
}

/** 두 요소의 간섭. least(m)보다 얕으면 null(같은 자리에 똑같이 놓인 것은 빼고). 입체와 면이 여럿이면 짝마다 재어 가장 깊은 것 */
export function* clashOf(a: Shape, b: Shape, least: number): Generator<void, Clash | null> {
  let hit: Hit | null = null;
  let sheet = false;
  const take = (h: Hit | null, open: boolean): void => {
    if (!h) return;
    const rough = h.rough || !!hit?.rough;
    if (!hit || h.depth > hit.depth) {
      hit = h;
      sheet = open;
    }
    hit = { ...hit, rough };
  };
  const twin = same(a, b, Math.min(least, 1e-3));
  /** 두 번 넣은 판은 최소 깊이보다 얇아도 그 두께를 잰다 */
  const from = twin ? Math.min(least, 1e-4) : least;
  const [s, l] = a.solids.length <= b.solids.length ? [a, b] : [b, a];
  if (s.solids.length && l.solids.length) {
    const tree = l.solids.length > 1 ? (l.tree ??= yield* soupTree(l.solids)) : null;
    for (const x of s.solids) for (const i of tree ? tree.hits(x.box) : [0]) take(yield* dig(x, l.solids[i]!, from), false);
  }
  for (const [x, y] of [[a, b], [b, a]] as const) {
    if (!x.sheet || !y.solids.length) continue;
    const tree = (y.tree ??= yield* soupTree(y.solids));
    for (const i of tree.hits(x.sheet.box)) take(yield* dig(x.sheet, y.solids[i]!, least), true);
  }
  if (a.sheet && b.sheet) take(yield* pierce(a.sheet, b.sheet, least), true);
  if (twin) return { ...(hit ?? { depth: 0, at: [0, 1, 2].map((k) => (a.box[k]! + a.box[k + 3]!) / 2) as V3, rough: false }), kind: 'same' };
  if (!hit) return null;
  const found: Hit = hit;
  const slack = Math.min(least, 1e-3);
  if (yield* within(a, b, slack)) return { ...found, kind: 'in' };
  if (yield* within(b, a, slack)) return { ...found, kind: 'holds' };
  return { ...found, kind: sheet ? 'sheet' : 'cross' };
}
