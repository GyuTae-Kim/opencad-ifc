/**
 * 굽거나 꺾인 벽을 재질마다 나누기(순수, DOM 없음 — 66차). 곧은 벽과 슬래브는 layersplit.ts가 평면으로 나누고, 거기서 비운 것만 여기로 온다. 기준선을 읽는 쪽은 src/worker/materialcut.ts.
 *
 * - 켜 사이의 면은 기준선을 떨어진 길이만큼 옮긴 선 위에 똑바로 선 면이다. 그래서 켜는 평면으로 본 띠 하나이고, 켜의 부피는 그 띠 위에 있는 형상의 높이를 더한 것이다:
 *   누운 면마다 띠와 겹친 곳에서 (높이 × 넓이)를 윗면은 더하고 아랫면은 뺀다. 선 면은 몫이 없으므로 켜 사이에 뚜껑을 만들 일도, 고리를 잇지 못해 실패할 일도 없다
 * - 경계는 기준선에서 바로 긋지 않고 형상의 두 면 사이를 켜의 두께대로 나눈다. 형상의 원호는 토막으로 나뉘어 있어, 참된 원에서 그으면 반지름 5 m인 벽의 10 mm 켜가 몇 %까지 틀린다.
 *   두 면의 토막을 그대로 따라가면 켜마다의 어긋남도 원 전체와 같은 0.04% 안이다
 * - 기준선은 어디에 어느 두 면이 있어야 하는지를 알려 줄 뿐이고, 맞는지는 형상으로 가린다. 토막마다 두 면이 기준선과 나란하고, 그 사이가 켜의 합과 같고, 형상이 모두 띠 안에 들어야 나눈다.
 *   하나라도 어긋나면 비운다
 * - 꺾인 귀에서 켜의 경계는 이웃한 두 경계가 만나는 데(연귀)다. 기준선의 끝보다 형상이 길면(옆 벽까지 내민 끝) 띠를 그대로 잇는다
 */
import type { LayerFold } from '../contracts';
import { BoxTree } from './clashgeom';
import type { CutWhy, Share } from './layersplit';

type V3 = readonly [number, number, number];
export type P2 = [number, number];

export interface Bend {
  /** 켜의 두께(m, 적힌 차례)와 켜마다의 재질 번호 */
  thick: readonly number[];
  of: readonly number[];
  /** 평면으로 보는 두 축(단위). 서로 수직이고 위쪽은 x × y다 */
  x: V3;
  y: V3;
  /** 평면으로 본 기준선의 점들. 닫혔으면 끝점이 첫 점과 같다 */
  path: readonly P2[];
  /** 적힌 쓰임: 첫 켜가 시작하는 자리까지의 길이와 쌓는 쪽. up은 양의 쪽(평면) */
  use?: { offset: number; sense: 1 | -1; up: P2 };
}
/** fold가 null이면 재질마다의 값은 정해졌지만 켜가 놓인 자리는 정해지지 않은 것이다 */
export type Bent = { shares: Share[]; fold: LayerFold | null } | { why: CutWhy; layers?: number; shape?: number };

/** 켜의 합과 형상의 두께를 같다고 보는 어긋남, 적힌 자리를 믿는 어긋남(m — layersplit.ts와 같다) */
export const FIT = 1e-4;
export const PLACE = 1.5e-3;
export const SAME = 5e-5;
/** 띠의 두 바깥 경계를 형상의 반올림(float32)보다 넉넉히 내미는 거리(m) */
const PAD = 5e-5;
/** 켜의 넓이를 재려고 켜의 면에서 안으로 비키는 거리(m) */
const SKIP = 5e-5;
/** 기준선의 열린 끝을 넘어 형상의 면을 찾는 거리(m): 어떤 벽보다도 길다 */
const FAR = 1e6;
/** 원호를 나눈 토막의 반각: 앱이 나눈 것(한 바퀴 128토막)과, 파일에 다각형으로 적힌 것까지 */
export const FINE = (Math.PI / 128) * 1.05;
export const COARSE = 0.31;

const { hypot, abs, min, max, cos, sin, atan2, PI } = Math;
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const sub = (a: Readonly<P2>, b: Readonly<P2>): P2 => [a[0] - b[0], a[1] - b[1]];
const along = (a: Readonly<P2>, d: Readonly<P2>, s: number): P2 => [a[0] + d[0] * s, a[1] + d[1] * s];
const mix = (a: Readonly<P2>, b: Readonly<P2>, f: number): P2 => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
/** 각을 −π부터 π까지로 */
const wrap = (a: number): number => a - 2 * PI * Math.round(a / (2 * PI));

// ───────────────────────── 기준선을 토막으로 ─────────────────────────

/** 곧은 토막: 시작점, 가는 쪽, 그 왼쪽, 길이 */
interface Straight {
  k: 'line';
  a: P2;
  d: P2;
  n: P2;
  long: number;
}
/** 원호 토막: 가운데, 반지름, 시작 각, 도는 쪽(왼쪽이면 1), 돈 각 */
export interface Arc {
  k: 'arc';
  c: P2;
  r: number;
  from: number;
  way: 1 | -1;
  long: number;
}
export type Piece = Straight | Arc;

/** 점들에 맞춘 원(가장 작은 제곱) */
function circle(p: readonly P2[], i: number, j: number): { c: P2; r: number; off: number } | null {
  const o = p[i]!;
  let [xx, xy, yy, xz, yz, sx, sy, sz] = [0, 0, 0, 0, 0, 0, 0, 0];
  const n = j - i + 1;
  for (let k = i; k <= j; k++) {
    const [x, y] = sub(p[k]!, o);
    const z = x * x + y * y;
    xx += x * x; xy += x * y; yy += y * y; xz += x * z; yz += y * z; sx += x; sy += y; sz += z;
  }
  const [a, b, d] = [xx - (sx * sx) / n, xy - (sx * sy) / n, yy - (sy * sy) / n];
  const [e, f] = [xz - (sx * sz) / n, yz - (sy * sz) / n];
  const det = a * d - b * b;
  if (!(det > 1e-18 * (a + d) ** 2)) return null;
  const [cx, cy] = [(e * d - f * b) / (2 * det), (a * f - b * e) / (2 * det)];
  const c: P2 = [o[0] + cx, o[1] + cy];
  let r = 0;
  for (let k = i; k <= j; k++) r += hypot(p[k]![0] - c[0], p[k]![1] - c[1]) / n;
  let off = 0;
  for (let k = i; k <= j; k++) off = max(off, abs(hypot(p[k]![0] - c[0], p[k]![1] - c[1]) - r));
  return { c, r, off };
}

/** i째부터 j째 점까지가 한 원호의 짧은 선들이면 그 원호. 네모꼴의 세 변처럼 크게 꺾인 것은 원에 놓여도 원호가 아니다 */
function arcOf(p: readonly P2[], i: number, j: number, tol: number): Arc | null {
  if (j - i < 3) return null;
  const f = circle(p, i, j);
  if (!f || f.off > tol) return null;
  let [long, big] = [0, 0];
  const angle = (k: number): number => atan2(p[k]![1] - f.c[1], p[k]![0] - f.c[0]);
  const way = Math.sign(wrap(angle(i + 1) - angle(i))) as 1 | -1;
  for (let k = i; k < j; k++) {
    const t = wrap(angle(k + 1) - angle(k)) * way;
    if (!(t > 0 && t <= 2 * COARSE)) return null;
    long += t;
    big = max(big, t);
  }
  // 원호에 이은 곧은 선은 아주 큰 원의 토막으로도 맞는다: 홀로 긴 토막이 있으면 원호가 아니다
  return long > 2 * PI + 1e-3 || big > (3 * (long - big)) / (j - i - 1) ? null : { k: 'arc', c: f.c, r: f.r, from: angle(i), way, long };
}

/** 기준선을 곧은 토막과 원호로. fine이면 앱이 원호를 나누는 것보다 잘게 나뉜 것만 원호로 친다: 그보다 굵은 것은 참된 다각형 벽일 수 있다 */
export function piecesOf(p: readonly P2[], tol: number, fine: boolean): { pieces: Piece[]; from: number[] } {
  const out: Piece[] = [];
  /** 토막마다 시작하는 점 */
  const from: number[] = [];
  for (let i = 0; i + 1 < p.length; ) {
    from.push(i);
    let arc: Arc | null = null;
    let end = i + 1;
    // 맞는 동안 두 배씩 늘리고, 어긋나면 그 사이를 반씩 좁힌다
    let [good, step, bad] = [i, 3, p.length];
    while (good + step < p.length || good === i) {
      const to = min(good === i ? i + 3 : good + step, p.length - 1);
      const got = arcOf(p, i, to, tol);
      if (!got) {
        bad = to;
        break;
      }
      [arc, good] = [got, to];
      step *= 2;
    }
    if (arc) {
      for (let hi = min(bad, p.length); hi - good > 1; ) {
        const mid = (good + hi) >> 1;
        const got = arcOf(p, i, mid, tol);
        if (got) [arc, good] = [got, mid];
        else hi = mid;
      }
      if (fine && arc.long / (good - i) > 2 * FINE) arc = null;
      else end = good;
    }
    if (arc) out.push(arc);
    else {
      const [a, b] = [p[i]!, p[end]!];
      const long = hypot(b[0] - a[0], b[1] - a[1]);
      const d: P2 = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      out.push({ k: 'line', a, d, n: [-d[1], d[0]], long });
    }
    i = end;
  }
  return { pieces: out, from };
}

/** 겹친 점과, 곧은 선 위에 놓인 가운데 점을 뺀다 */
export function tidy(path: readonly P2[]): P2[] {
  const out: P2[] = [];
  for (const p of path) {
    if (out.length && hypot(...sub(p, out.at(-1)!)) < 1e-6) continue;
    while (out.length > 1) {
      const [a, b] = [out.at(-2)!, out.at(-1)!];
      const [d, e] = [sub(p, a), sub(b, a)];
      const l = hypot(...d);
      if (l < 1e-6 || abs(cross(d, e)) / l > 1e-7 || dot(d, e) < 0 || dot(e, d) > l * l) break;
      out.pop();
    }
    out.push([p[0], p[1]]);
  }
  return out;
}
/** 기준선이 곧지 않은지: 두 끝을 이은 선에서 0.1 mm 넘게 벗어난 점이 있다. 곧은 벽은 layersplit.ts의 답 그대로다 */
export function bends(path: readonly P2[]): boolean {
  const [a, b] = [path[0]!, path.at(-1)!];
  const d = sub(b, a);
  const l = hypot(...d);
  return path.some((p) => (l > 1e-4 ? abs(cross(d, sub(p, a))) / l : hypot(...sub(p, a))) > 1e-4);
}

const tangent = (p: Piece, end: boolean): P2 => {
  if (p.k === 'line') return p.d;
  const t = p.from + p.way * (end ? p.long : 0);
  return [-sin(t) * p.way, cos(t) * p.way];
};
const spot = (p: Piece, end: boolean): P2 => (p.k === 'line' ? along(p.a, p.d, end ? p.long : 0) : along(p.c, [cos(p.from + p.way * (end ? p.long : 0)), sin(p.from + p.way * (end ? p.long : 0))], p.r));
/** 왼쪽으로 s만큼 옮긴 원호의 반지름 */
const radius = (p: Arc, s: number): number => p.r - p.way * s;

// ───────────────────────── 형상을 평면으로 ─────────────────────────

/** 평면으로 본 형상 */
interface Seen {
  /** 선 면마다 여섯 수: 두 끝, 바깥 법선(단위). area는 넓이, firm은 가장 낮은 높이 — 법선은 꼭짓점의 반올림을 이것으로 나눈 만큼 흔들린다 */
  walls: Float64Array;
  area: Float64Array;
  firm: Float64Array;
  /** 선 면들의 자리 */
  near: BoxTree;
  /** 누운 면마다 아홉 수: 세 점의 (x, y, 높이). sign은 윗면이면 1, 아랫면이면 −1 */
  flats: Float64Array;
  sign: Int8Array;
  tree: BoxTree;
}
export function* look(soups: readonly Float64Array[], x: V3, y: V3): Generator<void, Seen> {
  const z: V3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const [walls, area, firm, flats, sign]: number[][] = [[], [], [], [], []];
  let work = 0;
  // 높이는 첫 점에서 잰다: 윗면과 아랫면의 큰 수끼리 빼지 않게
  const zero = z[0] * soups[0]![0]! + z[1] * soups[0]![1]! + z[2] * soups[0]![2]!;
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      if (!(++work & 0x3fff)) yield;
      const p = [0, 3, 6].map((e) => [x, y, z].map((a, k) => a[0] * P[o + e]! + a[1] * P[o + e + 1]! + a[2] * P[o + e + 2]! - (k === 2 ? zero : 0)));
      const [a, b, c] = p as [number[], number[], number[]];
      const [u, v] = [b.map((q, k) => q - a[k]!), c.map((q, k) => q - a[k]!)];
      const [nx, ny, nz] = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const l = hypot(nx, ny, nz);
      if (!l) continue;
      if (nz) {
        flats!.push(...a, ...b, ...c);
        sign!.push(nz > 0 ? 1 : -1);
      }
      const flat = hypot(nx, ny);
      const low = l / max(hypot(...u), hypot(...v), hypot(...u.map((q, k) => q - v[k]!)));
      // 실처럼 가는 삼각형은 면의 자리를 말해 주지 못한다
      if (abs(nz) > 1e-3 * l || low < 1e-3) continue;
      // 평면으로 보면 선분이다: 법선과 수직인 쪽으로 가장 먼 두 점
      const w: P2 = [-ny / flat, nx / flat];
      const at = p.map((q) => w[0] * q[0]! + w[1] * q[1]!);
      const [lo, hi] = [at.indexOf(min(...at)), at.indexOf(max(...at))];
      walls!.push(p[lo]![0]!, p[lo]![1]!, p[hi]![0]!, p[hi]![1]!, nx / flat, ny / flat);
      area!.push(l / 2);
      firm!.push(low);
    }
  const W = Float64Array.from(walls!);
  const lines = new Float64Array(area!.length * 6);
  for (let i = 0; i < area!.length; i++)
    for (const k of [0, 1]) {
      lines[i * 6 + k] = min(W[i * 6 + k]!, W[i * 6 + 2 + k]!);
      lines[i * 6 + 3 + k] = max(W[i * 6 + k]!, W[i * 6 + 2 + k]!);
    }
  const F = Float64Array.from(flats!);
  const boxes = new Float64Array(sign!.length * 6);
  for (let i = 0; i < sign!.length; i++)
    for (const k of [0, 1]) {
      boxes[i * 6 + k] = min(F[i * 9 + k]!, F[i * 9 + 3 + k]!, F[i * 9 + 6 + k]!);
      boxes[i * 6 + 3 + k] = max(F[i * 9 + k]!, F[i * 9 + 3 + k]!, F[i * 9 + 6 + k]!);
    }
  return { walls: W, area: Float64Array.from(area!), firm: Float64Array.from(firm!), near: yield* BoxTree.grow(area!.length, lines), flats: F, sign: Int8Array.from(sign!), tree: yield* BoxTree.grow(sign!.length, boxes) };
}

/** 점들을 두른 상자에서 pad 안에 있는 선 면들(적힌 차례). 토막이 많은 기준선에서 토막마다 모든 면을 보지 않게 한다 */
function around({ near }: Seen, points: readonly P2[], pad: number): number[] {
  const [xs, ys] = [0, 1].map((k) => points.map((p) => p[k]!)) as [number[], number[]];
  return [...near.hits([min(...xs) - pad, min(...ys) - pad, 0, max(...xs) + pad, max(...ys) + pad, 0])].sort((a, b) => a - b);
}

// ───────────────────────── 토막마다의 두 면 ─────────────────────────

/** 곧은 토막의 면: n·p = d(n은 토막의 왼쪽)와 형상에서 그 면의 넓이. 형상에 없으면 넓이가 0이고 있어야 할 자리다 */
interface Side {
  n: P2;
  d: number;
  area: number;
}
/** 토막 p의 왼쪽으로 s만큼 떨어진 면. out은 바깥 법선이 왼쪽이면 1. open은 토막의 두 끝이 기준선의 끝인지(형상이 더 길 수 있다) */
function sideOf(seen: Seen, p: Straight, s: number, out: 1 | -1, open: readonly [boolean, boolean]): Side {
  const { walls, area } = seen;
  let [nx, ny, sum, d] = [0, 0, 0, 0];
  const at = dot(p.n, p.a) + s;
  const list: number[] = [];
  // 열린 끝에서는 끝을 넘은 면도 본다
  const span = [open[0] ? -FAR : 0, open[1] ? p.long + FAR : p.long].map((u) => along(along(p.a, p.d, u), p.n, s));
  for (const i of around(seen, span, 2 * PLACE)) {
    const o = i * 6;
    const m: P2 = [walls[o + 4]! * out, walls[o + 5]! * out];
    if (dot(m, p.n) < 0.9998) continue;
    const [a, b]: [P2, P2] = [[walls[o]!, walls[o + 1]!], [walls[o + 2]!, walls[o + 3]!]];
    if (abs(dot(p.n, a) - at) > PLACE || abs(dot(p.n, b) - at) > PLACE) continue;
    const u = dot(p.d, sub(mix(a, b, 0.5), p.a));
    if ((u < 0 && !open[0]) || (u > p.long && !open[1])) continue;
    list.push(i);
    nx += m[0] * area[i]!;
    ny += m[1] * area[i]!;
    sum += area[i]!;
  }
  if (!sum) return { n: p.n, d: at, area: 0 };
  const l = hypot(nx, ny);
  const n: P2 = [nx / l, ny / l];
  for (const i of list) d += (dot(n, [walls[i * 6]!, walls[i * 6 + 1]!]) + dot(n, [walls[i * 6 + 2]!, walls[i * 6 + 3]!])) * (area[i]! / (2 * sum));
  return { n, d, area: sum };
}

/** 원호를 나눈 토막 하나: 가운데에서 본 각 t(원호의 시작에서 도는 쪽으로)와 거리 d, 그 토막이 걸치는 각 */
interface Chord {
  t: number;
  d: number;
  lo: number;
  hi: number;
}
interface Ring {
  /** 참된 반지름(토막의 꼭짓점이 놓인 원)과 형상에서 그 면의 넓이. 형상에 없으면 넓이가 0이다 */
  r: number;
  area: number;
  chords: Chord[];
}
/** 평면 하나: n과의 곱이 d */
interface Plane {
  n: P2;
  d: number;
}
/** 한 평면의 선 면들: 그 각과 거리, 넓이의 합, 평면을 정한 삼각형의 가장 낮은 높이, 꼭짓점의 가장 먼 거리 */
type Found = { t: number; d: number; area: number; firm: number; r: number };
/** 반지름이 r쯤인 면일 수 있는 선 면들을 평면마다 묶는다. outer는 가운데에서 먼 쪽을 보는 면인지, lo~hi는 볼 각. next는 꺾여 이어진 곧은 토막들의 면이라 뺀다 */
function ringFaces(seen: Seen, p: Arc, r: number, outer: boolean, lo: number, hi: number, next: readonly Plane[]): Found[] {
  const { walls, area, firm } = seen;
  const mid = (lo + hi) / 2;
  const all: Found[] = [];
  for (const i of around(seen, [p.c], r + 2 * PLACE)) {
    const o = i * 6;
    const [a, b]: [P2, P2] = [sub([walls[o]!, walls[o + 1]!], p.c), sub([walls[o + 2]!, walls[o + 3]!], p.c)];
    const far = max(hypot(...a), hypot(...b));
    if (far > r + PLACE || far < r * cos(COARSE) - PLACE) continue;
    const m: P2 = [walls[o + 4]!, walls[o + 5]!];
    const c = mix(a, b, 0.5);
    const s = Math.sign(dot(m, c));
    if (s > 0 !== outer || abs(dot(m, c)) < 0.94 * hypot(...c)) continue;
    const d = s * dot(m, a);
    if (d > r + PLACE || d < r * cos(COARSE) - PLACE) continue;
    const t = mid + wrap(p.way * (atan2(c[1], c[0]) - p.from) - mid);
    if (t < lo || t > hi) continue;
    if (next.some((q) => abs(dot(m, q.n)) > 1 - 1e-7 && abs(dot(q.n, p.c) + dot(q.n, a) - q.d) < PLACE)) continue;
    all.push({ t: t + wrap(p.way * (atan2(s * m[1], s * m[0]) - p.from) - t), d, area: area[i]!, firm: firm[i]!, r: far });
  }
  all.sort((x, y) => x.t - y.t);
  const out: Found[] = [];
  for (const x of all) {
    let hit: Found | undefined;
    for (let k = out.length - 1; k >= 0 && x.t - out[k]!.t < 1e-3; k--) if (abs(out[k]!.d - x.d) <= 5e-5) hit ??= out[k]!;
    if (!hit) {
      out.push({ ...x });
      continue;
    }
    hit.area += x.area;
    hit.r = max(hit.r, x.r);
    // 묶음의 평면은 가장 덜 흔들리는 삼각형의 것이다
    if (x.firm > hit.firm) [hit.t, hit.d, hit.firm] = [x.t, x.d, x.firm];
  }
  return out;
}
/** 원호 토막의 두 면. 앱이 나눈 것보다 굵은 토막은 맞은편 면에 같은 각의 짝이 있을 때만 면으로 친다(네모로 판 홈의 바닥은 짝이 없다) */
function ringsOf(seen: Seen, p: Arc, at: readonly [number, number], lo: number, hi: number, round: boolean, next: readonly Plane[]): [Ring, Ring] {
  const r = at.map((s) => radius(p, s)) as P2;
  const found = r.map((v, k) => ringFaces(seen, p, v, v > r[1 - k]!, lo, hi, next)) as [Found[], Found[]];
  const real = found.map((list, k) => (list.length ? max(...list.map((f) => f.r)) : r[k]!)) as P2;
  const half = (f: Found, k: number): number => Math.acos(min(1, f.d / real[k]!));
  return found.map((list, k): Ring => {
    const [R, Q] = [real[k]!, real[1 - k]!];
    const mates = found[1 - k]!;
    let j = 0;
    const good = list.filter((f) => {
      if (half(f, k) <= FINE) return true;
      while (j < mates.length && mates[j]!.t < f.t - 1e-3) j++;
      for (let q = j; q < mates.length && mates[q]!.t < f.t + 1e-3; q++) if (abs(mates[q]!.d * R - f.d * Q) <= 5e-5 * max(R, Q)) return true;
      return false;
    });
    // 거의 같은 각의 두 평면은 같은 토막이다: 덜 흔들리는 쪽만 남긴다
    const firm: Found[] = [];
    for (const f of good) {
      if (!firm.length || f.t - firm.at(-1)!.t >= 1e-3) firm.push(f);
      else if (f.firm > firm.at(-1)!.firm) firm[firm.length - 1] = f;
    }
    const chords: Chord[] = [];
    for (const f of firm) {
      const h = half(f, k);
      const now: Chord = { t: f.t, d: f.d, lo: f.t - h, hi: f.t + h };
      const old = chords.at(-1);
      const gap = old ? now.t - old.t : 0;
      // 이웃한 두 토막은 두 평면이 만나는 데서 갈린다
      if (old && now.lo - old.hi < 0.01 * gap + 1e-5) now.lo = old.hi = old.t + atan2(now.d - old.d * cos(gap), old.d * sin(gap));
      chords.push(now);
    }
    if (round && chords.length) {
      // 온 바퀴는 이음매 너머의 것도 본다
      const turn = (c: Chord, w: number): Chord => ({ t: c.t + w, d: c.d, lo: c.lo + w, hi: c.hi + w });
      const [a, b] = [chords[0]!, chords.at(-1)!];
      const next = turn(a, 2 * PI);
      const gap = next.t - b.t;
      if (gap > 1e-3 && next.lo - b.hi < 0.01 * gap + 1e-5) next.lo = b.hi = b.t + atan2(next.d - b.d * cos(gap), b.d * sin(gap));
      a.lo = next.lo - 2 * PI;
      chords.unshift(turn(b, -2 * PI));
      chords.push(next);
    }
    return { r: R, area: good.reduce((s, f) => s + f.area, 0), chords };
  }) as [Ring, Ring];
}
/**
 * 원호 토막을 형상에 맞춘 것. 기준선을 1 mm로 반올림한 짧은 선으로 적은 파일에서는 거기서 셈한 가운데와 반지름이 함께 몇 mm까지 어긋난다(호는 그대로다). 고르게 나눈 토막들의 평면은 모두 가운데에서
 * 같은 거리에 있으므로 두 면의 평면들과 가장 잘 맞는 점을 가운데로 삼는다. 맞지 않거나 이미 같으면 그대로다
 */
function tuned(seen: Seen, p: Arc, at: readonly [number, number]): Arc {
  const r = at.map((s) => radius(p, s)) as P2;
  // 모르는 것 넷: 가운데의 어긋남(x, y)과 두 면의 거리. 거리는 평균을 빼서 없앤다
  const sets = r.map((v, k) => {
    const on = ringFaces(seen, p, v, v > r[1 - k]!, 0, p.long, []).filter((f) => f.d > v * cos(FINE) - PLACE).map((f) => [cos(p.from + p.way * f.t), sin(p.from + p.way * f.t), f.d]);
    const mean = [0, 1, 2].map((q) => on.reduce((s, x) => s + x[q]!, 0) / (on.length || 1));
    return on.map((x) => x.map((y, q) => y - mean[q]!));
  });
  if (sets.every((l) => l.length < 3)) return p;
  let [xx, xy, yy, xe, ye] = [0, 0, 0, 0, 0];
  for (const [x, y, e] of sets.flat() as [number, number, number][]) {
    xx += x * x; xy += x * y; yy += y * y; xe += x * e; ye += y * e;
  }
  const det = xx * yy - xy * xy;
  if (!(det > 1e-14)) return p;
  const move: P2 = [(xe * yy - ye * xy) / det, (ye * xx - xe * xy) / det];
  const off = hypot(...move);
  if (off < 1e-6 || off > p.r / 10 || sets.flat().some(([x, y, e]) => abs(x! * move[0] + y! * move[1] - e!) > 2e-5)) return p;
  const c = along(p.c, move, 1);
  const [a, m, b] = [0, 0.5, 1].map((f) => sub(along(p.c, [cos(p.from + p.way * p.long * f), sin(p.from + p.way * p.long * f)], p.r), c)) as [P2, P2, P2];
  const from = atan2(a[1], a[0]);
  return { k: 'arc', c, r: hypot(...m), from, way: p.way, long: p.long > 2 * PI - 1e-3 ? p.long : p.long + wrap(p.way * (atan2(b[1], b[0]) - from) - p.long) };
}
/** 각 t에서 면까지의 거리. 그 자리에 면이 없으면 null */
function reach(g: Ring, t: number): number | null {
  const { chords } = g;
  let [lo, hi] = [0, chords.length - 1];
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (chords[m]!.hi < t) lo = m + 1;
    else hi = m;
  }
  const c = chords[lo];
  return c && t >= c.lo - 1e-9 && t <= c.hi + 1e-9 ? c.d / cos(t - c.t) : null;
}

// ───────────────────────── 띠 ─────────────────────────

/** 띠: 마디마다 켜의 경계 점들(rows)과, 마디 사이마다 그것이 든 토막(of) */
interface Band {
  rows: P2[][];
  of: number[];
}
/** 토막마다의 켜의 경계 */
interface Edges {
  /** 곧은 토막: 경계 k는 n·p = d */
  lines?: { n: P2; d: number }[];
  /** 원호: 각 t에서 경계 k의 점 */
  at?: (t: number, k: number) => P2;
  /** 원호의 마디(각) */
  stops?: number[];
  /** 두 면의 넓이 */
  area: P2;
}

const meet = (a: { n: P2; d: number }, b: { n: P2; d: number }): P2 => {
  const det = cross(a.n, b.n);
  return [(a.d * b.n[1] - b.d * a.n[1]) / det, (b.d * a.n[0] - a.d * b.n[0]) / det];
};

/** 형상의 두께가 켜의 합과 다르면 그 두께를 던져 알린다 */
class Off extends Error {
  constructor(readonly thick: number | null) {
    super();
  }
}

/** 기준선에서 왼쪽으로 at[0]부터 at[1]까지 떨어진 두 면을 형상에서 찾아 켜의 띠를 만든다. shares는 첫 면에서 잰 경계의 몫(0~1) */
function* bandOf(seen: Seen, verts: Float64Array, pieces: readonly Piece[], closed: boolean, at: readonly [number, number], shares: readonly number[]): Generator<void, { band: Band; edges: Edges[] }> {
  const thick = abs(at[1] - at[0]);
  const last = pieces.length - 1;
  const [top, low] = [max(...at), min(...at)];
  /** 토막 i의 끝(end)에서 다음 토막으로 꺾이는 각. 기준선의 끝이면 null */
  const turnAt = (i: number, end: boolean): number | null => {
    const j = end ? i + 1 : i - 1;
    if (!closed && (j < 0 || j > last)) return null;
    const q = pieces[(j + pieces.length) % pieces.length]!;
    const [a, b] = end ? [tangent(pieces[i]!, true), tangent(q, false)] : [tangent(q, true), tangent(pieces[i]!, false)];
    return atan2(cross(a, b), dot(a, b));
  };
  const SMOOTH = 0.02;
  const lone = closed && pieces.length === 1;
  const edges: Edges[] = [];
  for (const [i, p] of pieces.entries()) {
    yield;
    const ends = [turnAt(i, false), turnAt(i, true)] as const;
    if (p.k === 'line') {
      const [a, b] = at.map((s) => sideOf(seen, p, s, s === top ? 1 : -1, [ends[0] === null, ends[1] === null])) as [Side, Side];
      if (a.area && b.area)
        for (const q of [p.a, along(p.a, p.d, p.long)]) {
          const s = [a, b].map((x) => (x.d - dot(x.n, q)) / dot(x.n, p.n)) as P2;
          if (abs(abs(s[1] - s[0]) - thick) > FIT) throw new Off(abs(s[1] - s[0]));
        }
      edges.push({ lines: shares.map((f) => ({ n: mix(a.n, b.n, f), d: a.d + (b.d - a.d) * f })), area: [a.area, b.area] });
      continue;
    }
    if (radius(p, p.way > 0 ? top : low) < 0.02) throw new Off(null);
    const rest = max(0, 2 * PI - p.long);
    // 매끈하게 이어진 끝에서는 이웃 토막의 면을 보지 않고, 꺾인 끝과 기준선의 끝에서는 조금 너머까지 본다
    const slack = ends.map((t) => (lone ? 0 : t === null ? rest / 2 : abs(t) < SMOOTH ? 1e-4 : min(rest / 2, 1, (6 * thick) / p.r))) as P2;
    const [lo, hi] = [-slack[0], p.long + slack[1]];
    const next = [-1, 1].flatMap((q, k) => {
      const near = pieces[(i + q + pieces.length) % pieces.length]!;
      return ends[k] !== null && abs(ends[k]!) >= SMOOTH && near.k === 'line' ? at.map((s) => ({ n: near.n, d: dot(near.n, near.a) + s })) : [];
    });
    const rings = ringsOf(seen, p, at, lo, hi, lone, next);
    const [a, b] = rings;
    if (a.area && b.area) {
      if (abs(abs(b.r - a.r) - thick) > FIT) throw new Off(abs(b.r - a.r));
      if (abs(a.r - radius(p, at[0])) > PLACE) throw new Off(null);
    }
    /** 면이 없는 데(다 판 홈, 귀에서 맞은편보다 먼저 끝난 쪽)는 맞은편 면의 토막을 따라간다. 끝을 넘은 데서는 끊기지 않게 잇는다: 그래야 귀를 꼭 찾는다 */
    const edge = (g: Ring, o: Ring, t: number): number => {
      const like = (x: number): number => ((reach(o, x) ?? o.r) * g.r) / o.r;
      const [first, end] = [g.chords[0], g.chords.at(-1)];
      const v = reach(g, t);
      if (v !== null || !first || !end) return v ?? like(t);
      const [c, x] = t < first.lo ? [first, first.lo] : [end, end.hi];
      return like(t) + (t < first.lo || t > end.hi ? c.d / cos(x - c.t) - like(x) : 0);
    };
    const stops = [0, p.long, lo, hi, ...rings.flatMap((g) => g.chords.flatMap((c) => [c.lo, c.hi]))].filter((t) => t >= lo && t <= hi).sort((x, y) => x - y);
    // 두 면이 다 없는 데(통째로 뚫린 곳)도 원을 따라가게
    for (let k = stops.length - 1; k > 0; k--) {
      const n = Math.ceil((stops[k]! - stops[k - 1]!) / (2 * FINE + 1e-6));
      if (n > 1 && (stops[k]! + stops[k - 1]!) / 2 > lo) {
        const m = (stops[k]! + stops[k - 1]!) / 2;
        if (rings.every((g) => reach(g, m) === null)) stops.splice(k, 0, ...Array.from({ length: n - 1 }, (_, q) => stops[k - 1]! + ((stops[k]! - stops[k - 1]!) * (q + 1)) / n));
      }
    }
    edges.push({
      stops: stops.filter((t, k) => !k || t - stops[k - 1]! > 1e-7),
      at: (t, k) => {
        const [q, w] = [edge(a, b, t), edge(b, a, t)];
        const g = p.from + p.way * t;
        return along(p.c, [cos(g), sin(g)], q + (w - q) * shares[k]!);
      },
      area: [a.area, b.area],
    });
  }

  /** 토막 i와 다음 토막 사이의 마디. ts는 원호의 경계마다 그 마디의 각 */
  const joint = (i: number): { row: P2[]; ts: [number[] | null, number[] | null] } => {
    const j = (i + 1) % pieces.length;
    const [p, q, e, f] = [pieces[i]!, pieces[j]!, edges[i]!, edges[j]!];
    const turn = turnAt(i, true)!;
    if (abs(turn) > 2.97) throw new Off(null);
    const flat = (t: number): number[] => shares.map(() => t);
    if (p.k === 'line' && q.k === 'line') {
      const here = spot(p, true);
      const row = shares.map((_, k): P2 => {
        const [a, b] = [e.lines![k]!, f.lines![k]!];
        if (abs(turn) >= SMOOTH) return meet(a, b);
        // 거의 곧게 이어진 두 토막은 만나는 데가 흔들린다: 마디에 선 수직선에서 두 경계의 가운데
        const n: P2 = [p.n[0] + q.n[0], p.n[1] + q.n[1]];
        const s = [a, b].map((x) => (x.d - dot(x.n, here)) / dot(x.n, n));
        return along(here, n, (s[0]! + s[1]!) / 2);
      });
      return { row, ts: [null, null] };
    }
    if (abs(turn) < SMOOTH) {
      const row = p.k === 'arc' ? shares.map((_, k) => e.at!(p.long, k)) : shares.map((_, k) => f.at!(0, k));
      return { row, ts: [p.k === 'arc' ? flat(p.long) : null, q.k === 'arc' ? flat(0) : null] };
    }
    if (p.k === q.k) throw new Off(null);
    // 꺾인 자리에서 곧은 토막의 경계와 원호의 경계가 만나는 데
    const [arc, g, line, zero] = p.k === 'arc' ? [p, e, f.lines!, p.long] : [q as Arc, f, e.lines!, 0];
    const ts: number[] = [];
    const row = shares.map((_, k): P2 => {
      let best: number | null = null;
      let point: P2 = [0, 0];
      const h = (t: number): number => dot(line[k]!.n, g.at!(t, k)) - line[k]!.d;
      const { stops } = g;
      for (let m = 0; m + 1 < stops!.length; m++) {
        // 마디에서는 면이 끊길 수 있어 그 안쪽에서 본다. 토막 안에서는 곧은 선이라 두 끝의 몫으로 바로 나오고, 마디에 꼭 놓인 귀는 어느 쪽에서든 찾는다
        const in1 = (stops![m + 1]! - stops![m]!) * 1e-7;
        const [t0, t1] = [stops![m]! + in1, stops![m + 1]! - in1];
        const [u, v] = [h(t0), h(t1)];
        const f = u / (u - v);
        if (!(f > -1e-3 && f < 1.001)) continue;
        const x = mix(g.at!(t0, k), g.at!(t1, k), f);
        const t = t0 + wrap(arc.way * (atan2(x[1] - arc.c[1], x[0] - arc.c[0]) - arc.from) - t0);
        if (best === null || abs(t - zero) < abs(best - zero)) [best, point] = [t, x];
      }
      if (best === null) throw new Off(null);
      ts.push(best);
      return point;
    });
    return { row, ts: p.k === 'arc' ? [ts, null] : [null, ts] };
  };
  const joints = pieces.map((_, i) => (lone || (i === last && !closed) ? null : joint(i)));

  const band: Band = { rows: [], of: [] };
  const push = (row: P2[], i: number): void => {
    if (band.rows.length) band.of.push(i);
    band.rows.push(row);
  };
  /** 곧은 끝에서 바깥으로 u만큼 나간 마디 */
  const cap = (i: number, end: boolean, u: number): P2[] => {
    const p = pieces[i] as Straight;
    const o = along(p.a, p.d, end ? p.long + u : -u);
    return edges[i]!.lines!.map((l) => along(o, p.n, (l.d - dot(l.n, o)) / dot(l.n, p.n)));
  };
  for (const [i, p] of pieces.entries()) {
    const [a, b] = [lone ? null : joints[i ? i - 1 : last]!, joints[i]!];
    if (p.k === 'line') {
      if (!i || !band.rows.length) push(a ? a.row : cap(i, false, 0), i);
      push(b ? b.row : cap(i, true, 0), i);
      continue;
    }
    const e = edges[i]!;
    let [t0, t1] = [e.stops![0]!, e.stops!.at(-1)!];
    if (!a || !b) {
      // 기준선의 끝보다 긴 형상: 가장 먼 꼭짓점까지
      const [inner, outer] = [min(...at.map((s) => radius(p, s))) - PLACE, max(...at.map((s) => radius(p, s))) + PLACE];
      const mid = (t0 + t1) / 2;
      let [lo, hi] = [0, p.long];
      for (let v = 0; v < verts.length; v += 2) {
        const w = sub([verts[v]!, verts[v + 1]!], p.c);
        const l = hypot(...w);
        if (l < inner || l > outer) continue;
        const t = mid + wrap(p.way * (atan2(w[1], w[0]) - p.from) - mid);
        [lo, hi] = [min(lo, t), max(hi, t)];
      }
      if (!lone) [t0, t1] = [max(t0, lo - 1e-3 / p.r), min(t1, hi + 1e-3 / p.r)];
    }
    const lows = a ? a.ts[1]! : shares.map(() => t0);
    const tops = b ? b.ts[0]! : shares.map(() => t1);
    const [from, to] = [min(...lows), max(...tops)];
    const ts = [...new Set([...e.stops!.filter((t) => t > from && t < to), ...lows, ...tops])].sort((x, y) => x - y);
    ts.forEach((t, m) => {
      if (m && t - ts[m - 1]! < 1e-9) return;
      const row = shares.map((_, k) => (a && t <= lows[k]! ? a.row[k]! : b && t >= tops[k]! ? b.row[k]! : e.at!(t, k)));
      // 앞 토막의 끝 마디와 같은 마디면 되풀이하지 않는다
      if (!m && i && band.rows.length) return;
      push(row, i);
    });
  }
  // 온 바퀴의 이음매는 앞뒤 토막에서 따로 셈하면 0.1 µm쯤 다르다: 같은 점으로 닫는다
  if (lone) band.rows[band.rows.length - 1] = band.rows[0]!;
  if (!closed) {
    // 곧은 끝: 형상이 있는 데까지 띠를 잇되, 띠의 다른 데나 다른 끝에 이은 데에 닿으면 거기서 멈춘다
    const body = band.rows.slice(1).map((q, j) => ({ i: band.of[j]!, quad: [band.rows[j]![0]!, q[0]!, q.at(-1)!, band.rows[j]!.at(-1)!] }));
    const ends = [false, true].flatMap((end) => {
      const i = end ? last : 0;
      const p = pieces[i]!;
      if (p.k !== 'line') return [];
      const [o, d]: [P2, P2] = end ? [along(p.a, p.d, p.long), p.d] : [p.a, [-p.d[0], -p.d[1]]];
      // sure: 두 면의 선 위에 있는 꼭짓점까지. 이 끝의 모서리다. 사이에 있는 꼭짓점은 다른 토막의 것일 수도 있다
      let [u, sure] = [0, 0];
      for (let v = 0; v < verts.length; v += 2) {
        const w = sub([verts[v]!, verts[v + 1]!], o);
        const s = dot(w, p.n);
        if (s < low - PLACE || s > top + PLACE) continue;
        const t = dot(w, d);
        u = max(u, t);
        if (s < low + PLACE || s > top - PLACE) sure = max(sure, t);
      }
      return [{ end, i, p, o, d, u, sure }];
    });
    for (const { end, i, p, o, d, ...e } of ends) {
      if (!(e.u > 0)) continue;
      let u = e.u + 1e-3;
      const other = ends.filter((x) => x.end !== end && x.sure > 0).map((x) => ({ i: x.i, quad: [low, top].flatMap((s) => (s === low ? [0, x.sure] : [x.sure, 0]).map((t) => along(along(x.o, x.p.n, s), x.d, t))) }));
      for (const b of [...body, ...other]) {
        if (b.i === i) continue;
        let poly: number[][] = b.quad.map((x) => [dot(sub(x, o), d), dot(sub(x, o), p.n)]);
        poly = clip(clip(clip(poly, 0, 1, -(low + 1e-5)), 0, -1, top - 1e-5), 1, 0, -1e-6);
        for (const x of poly) u = min(u, x[0]!);
      }
      if (u < 1e-6) continue;
      if (end) push(cap(i, true, u), i);
      else {
        band.rows.unshift(cap(i, false, u));
        band.of.unshift(i);
      }
    }
  }
  return { band, edges };
}

/** 볼록 다각형에서 a·x + b·y + c가 0 이상인 쪽. 점의 셋째 수(높이)도 함께 나눈다 */
function clip(poly: number[][], a: number, b: number, c: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < poly.length; i++) {
    const [p, q] = [poly[i]!, poly[(i + 1) % poly.length]!];
    const [u, v] = [a * p[0]! + b * p[1]! + c, a * q[0]! + b * q[1]! + c];
    if (u >= 0) out.push(p);
    if (u >= 0 !== v >= 0) out.push(p.map((x, k) => x + ((q[k]! - x) * u) / (u - v)));
  }
  return out;
}

/** 띠의 칸(마디 사이 × 켜)마다의 부피와, 켜마다의 넓이(두 면 가운데 넓은 쪽). 칸이 뒤집혔으면 null */
export function* weigh({ flats, sign, tree }: Seen, { rows, of }: Band, thick: readonly number[], total: number, pieces: number): Generator<void, { volume: number[]; area: number[]; piece: number[]; plan: number[]; edge: P2[] } | null> {
  const L = thick.length;
  const volume = thick.map(() => 0);
  const [piece, plan] = [new Array<number>(pieces).fill(0), new Array<number>(pieces).fill(0)];
  const edge = Array.from({ length: pieces }, (): P2 => [0, 0]);
  const faces = thick.map((): P2 => [0, 0]);
  /** 마디에서 띠를 가로지르는 쪽(길이는 두께 1에 1) */
  const across = rows.map((r): P2 => sub(r[L]!, r[0]!).map((v) => v / total) as P2);
  let way = 0;
  let work = 0;
  for (let j = 0; j + 1 < rows.length; j++) {
    const [r, q] = [rows[j]!, rows[j + 1]!];
    const side = [cross(sub(q[0]!, r[0]!), sub(r[L]!, r[0]!)), cross(sub(q[L]!, r[L]!), sub(q[L]!, q[0]!))];
    const size = side[0]! + side[1]!;
    if (abs(size) < 1e-9 * total) continue;
    way ||= Math.sign(size);
    if (side.some((s) => s * way < -1e-9 * total)) return null;
    const i = of[j]!;
    plan[i]! += abs(size) / 2;
    edge[i]![0] += hypot(...sub(q[0]!, r[0]!));
    edge[i]![1] += hypot(...sub(q[L]!, r[L]!));
    const [xs, ys] = [0, 1].map((k) => [r[0]!, r[L]!, q[0]!, q[L]!].map((p) => p[k]!)) as [number[], number[]];
    const hits = tree.hits([min(...xs) - PAD, min(...ys) - PAD, 0, max(...xs) + PAD, max(...ys) + PAD, 0]);
    /** 넓이를 잴 선분: 켜의 두 면에서 조금 안쪽. 두께가 없는 켜는 양쪽으로. 귀에서는 안쪽이 면보다 짧거나 길므로 셋째 수(면의 길이 ÷ 선분의 길이)를 곱한다 */
    const lines = thick.map((t, k) =>
      (t > 0 ? [min(SKIP, t / 2), -min(SKIP, t / 2)] : [SKIP, -SKIP]).map((s, e): [P2, P2, number] => {
        const [u, v] = [r[t > 0 ? k + e : k]!, q[t > 0 ? k + e : k]!];
        const [a, b] = [along(u, across[j]!, s), along(v, across[j + 1]!, s)];
        const f = hypot(...sub(v, u)) / hypot(...sub(b, a));
        return [a, b, f > 0.5 && f < 2 ? f : 1];
      }),
    );
    for (const h of hits) {
      if ((work += L) > 4000) yield void (work = 0);
      const o = h * 9;
      const T = [0, 3, 6].map((e) => [flats[o + e]!, flats[o + e + 1]!, flats[o + e + 2]!]);
      for (let k = 0; k < L; k++) {
        if (!(thick[k]! > 0)) continue;
        let poly = T;
        const quad = [r[k]!, q[k]!, q[k + 1]!, r[k + 1]!];
        for (let e = 0; e < 4 && poly.length; e++) {
          const [p, s] = [quad[e]!, quad[(e + 1) % 4]!];
          const d = sub(s, p);
          const l = hypot(...d);
          if (l < 1e-9) continue;
          poly = clip(poly, (-d[1] * way) / l, (d[0] * way) / l, (way * (d[1] * p[0] - d[0] * p[1])) / l + ((!e && !k) || (e === 2 && k === L - 1) ? PAD : 0));
        }
        let sum = 0;
        for (let e = 1; e + 1 < poly.length; e++) {
          const [p, s, u] = [poly[0]!, poly[e]!, poly[e + 1]!];
          sum += abs((s[0]! - p[0]!) * (u[1]! - p[1]!) - (s[1]! - p[1]!) * (u[0]! - p[0]!)) * (p[2]! + s[2]! + u[2]!);
        }
        volume[k]! += (sign[h]! * sum) / 6;
        piece[i]! += (sign[h]! * sum) / 6;
      }
      for (let k = 0; k < L; k++) for (const e of [0, 1] as const) faces[k]![e] += sign[h]! * over(T, ...lines[k]![e]!);
    }
  }
  return { volume, area: faces.map((f) => max(...f)), piece, plan, edge };
}
/** 선분 위에 놓인 삼각형의 높이를 길이로 더한 것의 f배 */
function over(T: readonly number[][], a: P2, b: P2, f: number): number {
  let [lo, hi] = [0, 1];
  const [p, q, r] = T as [number[], number[], number[]];
  const area = (q[0]! - p[0]!) * (r[1]! - p[1]!) - (q[1]! - p[1]!) * (r[0]! - p[0]!);
  let [z0, z1] = [0, 0];
  for (let e = 0; e < 3; e++) {
    const [s, t, z] = [T[e]!, T[(e + 1) % 3]!, T[(e + 2) % 3]![2]!];
    const at = (x: P2): number => ((t[0]! - s[0]!) * (x[1] - s[1]!) - (t[1]! - s[1]!) * (x[0] - s[0]!)) / area;
    const [u, v] = [at(a), at(b)];
    if (u < 0 && v < 0) return 0;
    if (u < 0) lo = max(lo, u / (u - v));
    else if (v < 0) hi = min(hi, u / (u - v));
    z0 += u * z;
    z1 += v * z;
  }
  return hi > lo ? f * (hi - lo) * hypot(b[0] - a[0], b[1] - a[1]) * (z0 + (z1 - z0) * ((lo + hi) / 2)) : 0;
}

// ───────────────────────── 맞추기 ─────────────────────────

/** 토막 p와 나란한 형상의 두 면 사이(왼쪽으로 잰 [가까운 면, 먼 면]). at에서 far 안의 면만 보고, 그쪽을 보는 면의 절반이 한 자리에 놓이지 않았으면 두 면이 없는 것이다 */
function slabOf(seen: Seen, p: Piece, at: number, far: number): P2 | null {
  const { walls, area } = seen;
  const pad = far + PLACE;
  const all: { s: number; out: number; area: number }[] = [];
  const sum = new Map<number, number>();
  for (const i of p.k === 'line' ? around(seen, [0, p.long].map((u) => along(along(p.a, p.d, u), p.n, at)), pad) : around(seen, [p.c], p.r + abs(at) + pad)) {
    const o = i * 6;
    const [a, b, m]: [P2, P2, P2] = [[walls[o]!, walls[o + 1]!], [walls[o + 2]!, walls[o + 3]!], [walls[o + 4]!, walls[o + 5]!]];
    const mid = mix(a, b, 0.5);
    let [s, out, t] = [0, 0, 0];
    if (p.k === 'line') {
      const c = dot(m, p.n);
      if (abs(c) < 0.9998) continue;
      [s, out, t] = [dot(p.n, sub(mid, p.a)), Math.sign(c), dot(p.d, sub(mid, p.a))];
    } else {
      const c = sub(mid, p.c);
      const w = dot(m, c) / hypot(...c);
      if (abs(w) < 0.95) continue;
      [s, out, t] = [p.way * (p.r - max(hypot(...sub(a, p.c)), hypot(...sub(b, p.c)))), -p.way * Math.sign(w), p.long / 2 + wrap(p.way * (atan2(c[1], c[0]) - p.from) - p.long / 2)];
    }
    if (t < 0 || t > p.long || abs(s - at) > far) continue;
    sum.set(out, (sum.get(out) ?? 0) + area[i]!);
    all.push({ s, out, area: area[i]! });
  }
  all.sort((x, y) => x.s - y.s);
  const faces: typeof all = [];
  for (const x of all) {
    const old = faces.findLast((f) => f.out === x.out && x.s - f.s < FIT);
    if (old) old.area += x.area;
    else faces.push({ ...x });
  }
  // 바깥 법선이 오른쪽인 면에서 왼쪽인 면까지가 살이다
  const [near, back] = [-1, 1].map((out) => faces.find((f) => f.out === out && f.area > sum.get(out)! / 2));
  return near && back && back.s > near.s ? [near.s, back.s] : null;
}

type Tried = { shares: Share[]; fold: LayerFold } | { off: number | null };

/** 굽거나 꺾인 벽을 재질마다 나눈다. vol은 형상의 부피. 기준선이 곧으면 부르지 않는다(bends) */
export function* splitBend(soups: readonly Float64Array[], vol: number, l: Bend): Generator<void, Bent> {
  const { thick, of, x, y, use } = l;
  const total = thick.reduce((s, t) => s + t, 0);
  const kinds = max(...of) + 1;
  const seen = yield* look(soups, x, y);
  const verts = new Float64Array(soups.reduce((n, P) => n + (P.length / 3) * 2, 0));
  let v = 0;
  for (const P of soups)
    for (let i = 0; i < P.length; i += 3) {
      verts[v++] = x[0] * P[i]! + x[1] * P[i + 1]! + x[2] * P[i + 2]!;
      verts[v++] = y[0] * P[i]! + y[1] * P[i + 1]! + y[2] * P[i + 2]!;
    }
  const path = tidy(l.path);
  const closed = path.length > 3 && hypot(...sub(path[0]!, path.at(-1)!)) < 1e-5;
  if (closed) path[path.length - 1] = path[0]!;

  /** 왼쪽으로 s만큼 떨어진 데서 첫 켜가 시작해 way 쪽으로 쌓인다고 보고 나눈다 */
  function* attempt(pieces: readonly Piece[], s: number, way: 1 | -1): Generator<void, Tried> {
    let sum = 0;
    const shares = [0, ...thick.map((t) => (sum += t) / total)];
    try {
      const at = [s, s + way * total] as const;
      const { band, edges } = yield* bandOf(seen, verts, pieces.map((p) => (p.k === 'arc' ? tuned(seen, p, at) : p)), closed, at, shares);
      const w = yield* weigh(seen, band, thick, total, pieces.length);
      if (!w || abs(w.volume.reduce((a, b) => a + b, 0) - vol) > 2e-6 * vol) return { off: null };
      // 토막마다 두 면이 모두 기준선과 나란해야 한다: 있어야 할 넓이의 절반이 안 되면 두께가 고르지 않거나 다른 꼴이다
      for (const [i, e] of edges.entries()) {
        if (w.piece[i]! <= 1e-6 * vol) continue;
        const tall = w.piece[i]! / w.plan[i]!;
        if (e.area.some((a, k) => a < 0.5 * tall * w.edge[i]![k]!)) return { off: null };
      }
      const out = Array.from({ length: kinds }, (): Share => ({ volume: 0, area: 0 }));
      let last = 0;
      thick.forEach((t, i) => t > 0 && (last = i));
      let rest = vol;
      thick.forEach((_, i) => {
        // 두께가 있는 마지막 켜는 남은 부피를 다 갖는다: 더하면 늘 요소의 부피다
        const own = i === last ? 0 : w.volume[i]!;
        out[of[i]!]!.volume += own;
        out[of[i]!]!.area += w.area[i]!;
        rest -= own;
      });
      out[of[last]!]!.volume += rest;
      return { shares: out, fold: { x: [...x], y: [...y], rows: band.rows.map((r) => r.flat()) } };
    } catch (e) {
      if (e instanceof Off) return { off: e.thick };
      throw e;
    }
  }

  let thickness: number | null = null;
  let old = 0;
  // 원호로 적은 기준선, 짧은 선으로 적으며 반올림한 원호, 꺾은선 그대로의 차례로 본다. 형상과 꼭 맞는 것만 값을 낸다
  for (const [tol, fine] of [[2e-5, false], [1e-3, false], [2e-5, true]] as const) {
    const found = piecesOf(path, tol, fine);
    if (found.pieces.length === old) continue;
    old = found.pieces.length;
    const head = tangent(found.pieces[0]!, false);
    // 닫힌 기준선이 변이나 원호의 가운데에서 시작하면 두 토막으로 갈린다: 마지막 토막에서 시작해 다시 나누면 이음매를 넘어 하나로 이어진다
    const over = closed && old > 1 ? piecesOf(tidy([...path.slice(found.from.at(-1), -1), ...path.slice(0, found.from.at(-1)! + 1)]), tol, fine).pieces : found.pieces;
    const pieces = over.length < old ? over : found.pieces;
    /** 적힌 자리: 양의 쪽이 왼쪽인지 오른쪽인지. 시작에서 x축을 따르지 않는 기준선은 두 쪽을 다 본다 */
    const lean = use ? dot([-head[1], head[0]], use.up) : 0;
    const spots: [number, 1 | -1][] = use && Number.isFinite(use.offset) ? (abs(lean) > 0.7 ? [Math.sign(lean)] : [1, -1]).map((g) => [g * use.offset, (g * use.sense) as 1 | -1]) : [];
    /** 벽이 놓였을 자리의 가운데 */
    const aim = spots.length ? spots[0]![0] + (spots[0]![1] * total) / 2 : 0;
    const good: Extract<Tried, { shares: unknown }>[] = [];
    for (const [s, way] of spots) {
      const r = yield* attempt(pieces, s, way);
      if ('shares' in r) good.push(r);
      else thickness ??= r.off;
    }
    if (!good.length) {
      // 적힌 자리에 형상이 없거나 쌓는 쪽이 적히지 않았다: 형상의 두 면을 찾아 양쪽에서 쌓아 본다
      const long = pieces.reduce((a, b) => (b.long * (b.k === 'arc' ? b.r : 1) > a.long * (a.k === 'arc' ? a.r : 1) ? b : a));
      const rough = slabOf(seen, long, aim, 3 * total);
      const slab = rough && long.k === 'arc' ? slabOf(seen, tuned(seen, long, rough), aim, 3 * total) : rough;
      if (slab && abs(slab[1] - slab[0] - total) <= FIT + 1e-5)
        for (const [s, way] of [[slab[0], 1], [slab[1], -1]] as [number, 1 | -1][]) {
          const r = yield* attempt(pieces, s, way);
          if ('shares' in r) good.push(r);
        }
      // 한쪽에서 쌓은 것만 맞으면 다른 쪽의 값을 모르는 것이다
      if (good.length === 1) return { why: 'side' };
    }
    if (!good.length) {
      if (thickness === null) {
        // 두께가 달라 못 나눈 것인지 가린다
        for (const p of pieces) {
          const slab = slabOf(seen, p.k === 'arc' ? tuned(seen, p, [aim - total / 2, aim + total / 2]) : p, aim, 3 * total);
          if (slab && abs(slab[1] - slab[0] - total) > FIT + 1e-5) thickness ??= slab[1] - slab[0];
        }
      }
      continue;
    }
    const [one, two] = good as [(typeof good)[0], (typeof good)[0]?];
    if (!two) return one;
    if (one.shares.some((s, k) => abs(s.volume - two.shares[k]!.volume) > SAME * vol || abs(s.area - two.shares[k]!.area) > SAME * max(s.area, two.shares[k]!.area))) return { why: 'side' };
    // 앞뒤가 같은 켜면 어느 쪽에서 쌓아도 같은 재질이 같은 곳에 놓인다
    const even = thick.every((t, i) => abs(t - thick.at(-1 - i)!) <= FIT) && of.every((m, i) => m === of.at(-1 - i));
    return { shares: one.shares, fold: even ? one.fold : null };
  }
  return thickness === null ? { why: 'path' } : { why: 'thick', layers: total, shape: thickness };
}
