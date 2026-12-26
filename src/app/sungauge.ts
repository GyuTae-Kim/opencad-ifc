/**
 * 창에 해가 드는 때와 땅의 그늘(112차, 순수 — DOM 없음). 해의 자리는 sunpath.ts, 모으는 것은 sunjobs.ts, 표와 그림은 sunsheet.ts.
 *
 * - 창: 유리에 고르게 놓은 점마다 해 쪽으로 곧게 나가 막는 삼각형이 있는지 본다. 해가 창의 뒤나 지평선 밑이면 들지 않는다. 점은 창의 가운데 깊이에 있어 벽의 두께가 지우는 그늘이 든다
 * - 드는 때: 넣은 걸음마다 보고, 바뀌는 사이는 반씩 나눠 1초 안쪽까지 찾는다. 걸음보다 짧은 그늘이나 빛은 놓칠 수 있다고 종이에 적는다. 찾은 때는 해가 드는 쪽의 끝이라 드는 시간을 길게 말하지 않는다
 * - 땅의 그늘: 땅보다 위의 삼각형을 해 반대쪽으로 땅에 비춘 것을 모두 합친 둘레다. 해가 낮으면 끝없이 길어 테두리(frame) 안만 준다
 * - 일의 양: 창의 점의 수 × 걸음의 수 × 삼각형 나무의 깊이. 그늘은 때마다 삼각형의 수
 */
import { outlineOf, segsOf, shadowIn, type Segs } from './planarea';
import type { Paced } from './plancut';
import type { Box } from './shelf';

export type V3 = readonly [number, number, number];
const NEAR = 1e-4;
const LEAF = 4;
/** 나무를 내려가는 자리. 깊이는 log₂(삼각형의 수)라 넉넉하다 */
const stack = new Int32Array(256);

/** 해를 막는 삼각형들(아홉 수씩). own은 삼각형마다 어느 요소의 것인지 */
export class Shade {
  private readonly box: Float64Array;
  /** 0 이상이면 왼쪽 자식의 마디(오른쪽은 그다음), 음수면 잎: ~값이 order의 시작 */
  private readonly kid: Int32Array;
  private readonly size: Int32Array;
  private readonly order: Uint32Array;
  private last = -1;
  private constructor(readonly P: Float64Array, readonly own: ArrayLike<number>) {
    const n = P.length / 9;
    this.order = Uint32Array.from({ length: n }, (_, i) => i);
    this.box = new Float64Array(Math.max(1, 2 * n) * 6);
    this.kid = new Int32Array(Math.max(1, 2 * n));
    this.size = new Int32Array(Math.max(1, 2 * n));
  }
  static *grow(P: Float64Array, own: ArrayLike<number>): Paced<Shade> {
    const t = new Shade(P, own);
    const { box, kid, size, order } = t;
    const n = order.length;
    const mid = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mid[i * 3 + k] = P[i * 9 + k]! + P[i * 9 + k + 3]! + P[i * 9 + k + 6]!;
    let nodes = 1;
    let work = 0;
    const todo: [node: number, a: number, b: number][] = [[0, 0, n]];
    while (todo.length) {
      const [node, a, b] = todo.pop()!;
      const o = node * 6;
      box.fill(Infinity, o, o + 3).fill(-Infinity, o + 3, o + 6);
      const [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
      for (let i = a; i < b; i++) {
        const q = order[i]!;
        for (let k = 0; k < 3; k++) {
          for (let v = 0; v < 3; v++) {
            const x = P[q * 9 + v * 3 + k]!;
            if (x < box[o + k]!) box[o + k] = x;
            if (x > box[o + 3 + k]!) box[o + 3 + k] = x;
          }
          const c = mid[q * 3 + k]!;
          if (c < lo[k]!) lo[k] = c;
          if (c > hi[k]!) hi[k] = c;
        }
      }
      if (b - a <= LEAF) {
        kid[node] = ~a;
        size[node] = b - a;
        continue;
      }
      const wide = [0, 1, 2].map((k) => hi[k]! - lo[k]!);
      const k = wide[0]! >= wide[1]! && wide[0]! >= wide[2]! ? 0 : wide[1]! >= wide[2]! ? 1 : 2;
      order.subarray(a, b).sort((x, y) => mid[x * 3 + k]! - mid[y * 3 + k]!);
      const half = (a + b) >> 1;
      kid[node] = nodes;
      todo.push([nodes, a, half], [nodes + 1, half, b]);
      nodes += 2;
      if ((work += b - a) > 5e4) (work = 0), yield;
    }
    return t;
  }
  /** 삼각형까지의 거리(d의 배). 만나지 않으면 Infinity */
  private reach(i: number, p: V3, d: V3): number {
    const { P } = this;
    const o = i * 9;
    const [ax, ay, az] = [P[o]!, P[o + 1]!, P[o + 2]!];
    const [ux, uy, uz, vx, vy, vz] = [P[o + 3]! - ax, P[o + 4]! - ay, P[o + 5]! - az, P[o + 6]! - ax, P[o + 7]! - ay, P[o + 8]! - az];
    const [qx, qy, qz] = [d[1] * vz - d[2] * vy, d[2] * vx - d[0] * vz, d[0] * vy - d[1] * vx];
    const det = ux * qx + uy * qy + uz * qz;
    if (Math.abs(det) < 1e-14) return Infinity;
    const [wx, wy, wz] = [p[0] - ax, p[1] - ay, p[2] - az];
    const s = (wx * qx + wy * qy + wz * qz) / det;
    if (s < 0 || s > 1) return Infinity;
    const [rx, ry, rz] = [wy * uz - wz * uy, wz * ux - wx * uz, wx * uy - wy * ux];
    const t = (d[0] * rx + d[1] * ry + d[2] * rz) / det;
    if (t < 0 || s + t > 1) return Infinity;
    const far = (vx * rx + vy * ry + vz * rz) / det;
    return far > NEAR ? far : Infinity;
  }
  /** 반직선이 지나는 잎의 삼각형들. visit이 볼 거리를 주고, 음수면 그만둔다 */
  private walk(p: V3, d: V3, visit: (i: number) => number): void {
    const { box, kid, size, order } = this;
    if (!order.length) return;
    const [x, y, z] = [1 / (d[0] || 1e-300), 1 / (d[1] || 1e-300), 1 / (d[2] || 1e-300)];
    let [top, most] = [1, Infinity];
    stack[0] = 0;
    while (top) {
      const node = stack[--top]!;
      const o = node * 6;
      const [a, b] = [(box[o]! - 1e-9 - p[0]) * x, (box[o + 3]! + 1e-9 - p[0]) * x];
      const [c, e] = [(box[o + 1]! - 1e-9 - p[1]) * y, (box[o + 4]! + 1e-9 - p[1]) * y];
      const [f, g] = [(box[o + 2]! - 1e-9 - p[2]) * z, (box[o + 5]! + 1e-9 - p[2]) * z];
      if (Math.max(0, Math.min(a, b), Math.min(c, e), Math.min(f, g)) > Math.min(most, Math.max(a, b), Math.max(c, e), Math.max(f, g))) continue;
      const k = kid[node]!;
      if (k >= 0) (stack[top++] = k), (stack[top++] = k + 1);
      else for (let i = 0; i < size[node]!; i++) if ((most = visit(order[~k + i]!)) < 0) return;
    }
  }
  /** p에서 d로 막는 것이 있는지. skip은 막는 것으로 보지 않을 요소다 */
  hit(p: V3, d: V3, skip = -1): boolean {
    // 앞의 점을 막은 삼각형이 대개 이 점도 막는다
    if (this.last >= 0 && this.own[this.last] !== skip && this.reach(this.last, p, d) < Infinity) return true;
    let met = false;
    this.walk(p, d, (i) => {
      if (this.own[i] === skip || this.reach(i, p, d) === Infinity) return Infinity;
      this.last = i;
      met = true;
      return -1;
    });
    return met;
  }
  /** 가장 먼저 만나는 것: 거리와 요소, 그 입체에서 나가는 면인지 */
  first(p: V3, d: V3, skip = -1): { far: number; own: number; out: boolean } | null {
    let [far, tri] = [Infinity, -1];
    this.walk(p, d, (i) => {
      const at = this.own[i] === skip ? Infinity : this.reach(i, p, d);
      if (at < far) (far = at), (tri = i);
      return far;
    });
    if (tri < 0) return null;
    const { P } = this;
    const o = tri * 9;
    const [ux, uy, uz, vx, vy, vz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
    return { far, own: this.own[tri]!, out: (uy * vz - uz * vy) * d[0] + (uz * vx - ux * vz) * d[1] + (ux * vy - uy * vx) * d[2] > 0 };
  }
}

/** 유리 한 장: 밖을 보는 쪽, 고르게 놓은 점들(가운데 점이 먼저), 저 자신의 번호 */
export interface Pane {
  out: V3;
  points: readonly V3[];
  self: number;
}
/** 점의 사이(m)와 한 줄의 점의 수. 홀수라 가운데에도 점이 있다 */
const GAP = 0.3;
export function pointsOn(mid: V3, u: V3, v: V3, w: number, h: number): V3[] {
  const count = (l: number): number => Math.min(9, Math.max(3, 2 * Math.ceil((l / GAP - 1) / 2) + 1));
  const [m, n] = [count(w), count(h)];
  const out: V3[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) ((a, b) => out.push([0, 1, 2].map((k) => mid[k]! + u[k]! * a + v[k]! * b) as unknown as V3))(((i + 0.5) / m - 0.5) * w, ((j + 0.5) / n - 0.5) * h);
  const half = (m * n - 1) / 2;
  return [out[half]!, ...out.filter((_, i) => i !== half)];
}
/** 창의 얼마에 들면 드는 것으로 셀지: 가운데 한 점 · 반 · 모두 */
export const PARTS = ['mid', 'half', 'all'] as const;
export type Part = (typeof PARTS)[number];
/** 그 방향의 해가 드는지 */
export function lit({ out, points, self }: Pane, d: V3, shades: readonly Shade[], part: Part): boolean {
  if (d[2] <= 0 || d[0] * out[0] + d[1] * out[1] + d[2] * out[2] <= 1e-6) return false;
  const clear = (p: V3): boolean => !shades.some((s) => s.hit(p, d, self));
  if (part === 'mid') return clear(points[0]!);
  // 답이 정해지면 나머지 점은 보지 않는다
  const need = part === 'all' ? points.length : points.length / 2;
  let [on, off] = [0, 0];
  for (const p of points) {
    clear(p) ? on++ : off++;
    if (on >= need) return true;
    if (points.length - off < need) return false;
  }
  return false;
}

export type Spans = [from: number, to: number][];
/** 드는 때들(시). ways는 걸음마다의 해의 방향이고 wayAt은 그 사이의 것이다 */
export function spansOf(test: (d: V3) => boolean, times: readonly number[], ways: readonly V3[], wayAt: (hour: number) => V3): Spans {
  const out: Spans = [];
  const seen = ways.map(test);
  const edge = (on: number, off: number): number => {
    let [a, b] = [on, off];
    while (Math.abs(a - b) > 1 / 3600) ((m) => (test(wayAt(m)) ? (a = m) : (b = m)))((a + b) / 2);
    return a;
  };
  for (let i = 0; i < times.length; i++) {
    if (!seen[i]) continue;
    const from = i ? edge(times[i]!, times[i - 1]!) : times[i]!;
    let k = i;
    while (k + 1 < times.length && seen[k + 1]) k++;
    out.push([from, k + 1 < times.length ? edge(times[k]!, times[k + 1]!) : times[k]!]);
    i = k;
  }
  return out;
}
/** 볼 때들: 처음부터 걸음마다, 그리고 끝 */
export function timesIn(from: number, to: number, step: number): number[] {
  const n = Math.max(1, Math.ceil(((to - from) * 60) / step - 1e-9));
  return Array.from({ length: n + 1 }, (_, i) => (i === n ? to : from + (i * step) / 60));
}
/** 여러 창의 때를 합친 것 */
export function unionOf(list: readonly Spans[]): Spans {
  const out: Spans = [];
  for (const [a, b] of list.flat().sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
    const last = out.at(-1);
    // 걸음의 사이를 찾은 1초 안쪽은 이어진 것이다
    if (last && a <= last[1] + 1 / 3600) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
/** 모두 더한 시간과 이어진 가장 긴 시간(시) */
export const hoursOf = (spans: Spans): { all: number; run: number } => ({ all: spans.reduce((s, [a, b]) => s + b - a, 0), run: spans.reduce((m, [a, b]) => Math.max(m, b - a), 0) });

/** 땅보다 위의 삼각형들을 해 반대쪽으로 땅에 비춘 것 */
export function castOn(P: ArrayLike<number>, d: V3, ground: number, out: number[] = []): number[] {
  const at = (x: number, y: number, z: number): V3 => ((k) => [x - d[0] * k, y - d[1] * k, 0] as const)((z - ground) / d[2]);
  for (let o = 0; o + 8 < P.length; o += 9) {
    const ring: V3[] = [];
    const v = [0, 3, 6].map((k): V3 => [P[o + k]!, P[o + k + 1]!, P[o + k + 2]!]);
    for (let i = 0; i < 3; i++) {
      const [a, b] = [v[i]!, v[(i + 1) % 3]!];
      if (a[2] >= ground) ring.push(at(...a));
      if (a[2] < ground !== b[2] < ground) {
        // 이웃한 삼각형도 같은 점을 내도록 낮은 쪽에서 셈한다
        const [p, q] = a[2] < b[2] ? [a, b] : [b, a];
        const t = (ground - p[2]) / (q[2] - p[2]);
        ring.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, 0]);
      }
    }
    for (let i = 1; i + 1 < ring.length; i++) out.push(...ring[0]!, ...ring[i]!, ...ring[i + 1]!);
  }
  return out;
}
/** 요소들의 그늘을 합친 둘레를 테두리 안에서. 이어지지 않으면 null */
export function* groundShade(bodies: readonly ArrayLike<number>[], d: V3, ground: number, [x0, y0, x1, y1]: Box): Paced<Segs | null> {
  if (d[2] <= 0) return [];
  const segs: Segs = [];
  for (const P of bodies) {
    const flat = castOn(P, d, ground);
    for (const v of shadowIn(flat, Array.from({ length: flat.length / 3 }, (_, i) => i * 3))) segs.push(v);
    yield;
  }
  if (!segs.length) return [];
  return yield* outlineOf([segs, segsOf([x0, y0, x1, y0, x1, y1, x0, y1])], (has) => has(0) && has(1));
}
