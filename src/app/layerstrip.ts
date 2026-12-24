/**
 * 두 면을 저마다 나눈 굽은 벽을 재질마다 나누기(순수, DOM 없음 — 68차). 기준선과 짝이 맞는 두 면은 layerbend.ts가 나누고, 거기서 비운 것만 여기로 온다.
 *
 * - 원호 벽을 평면 여럿으로 바꿔 내보내는 프로그램은 바깥과 안쪽을 따로 나누기도 한다(바깥 24, 안 18). 그러면 어느 평면도 맞은편에 짝이 없다. 벽의 두 면은 기준선이 아니라 위에서 본 윤곽(wallband.ts)에서 얻는다
 * - 켜의 경계는 마주 보는 두 점 사이를 켜의 두께대로 나눈 자리다. 두 점은 두 면을 끝에서 끝까지 함께 걸으며, 한 면의 꼭짓점에서 맞은편으로 내린 가장 가까운 자리로 짝짓는다
 * - 토막이 어긋난 만큼(원호의 배부름) 두 면 사이는 자리마다 두껍고 얇다. 켜도 같은 몫으로 두껍고 얇아지므로 재질마다의 비는 참된 원에서 나눈 것과 같다. 그래서 배부름은 두께로 치지 않는다:
 *   꼭짓점이 놓인 두 원 사이를 두께로 보고, 그것이 켜의 합과 같아야 나눈다
 * - 기준선은 어느 쪽이 첫 켜인지 알려 줄 때만 쓴다. 없거나 벽과 나란하지 않으면 양쪽에서 쌓아 보아 재질마다의 값이 같을 때만 낸다
 */
import { BoxTree } from './clashgeom';
import { type Arc, type Bend, type Bent, COARSE, FINE, FIT, look, type P2, type Piece, piecesOf, PLACE, SAME, tidy, weigh } from './layerbend';
import type { Share } from './layersplit';
import { type Chain, stripsOf } from './wallband';

/** 기준선이 없는 것까지: path와 use는 읽은 것만 */
export type Strip = Omit<Bend, 'path'> & Partial<Pick<Bend, 'path'>>;

const { hypot, abs, min, max, cos, sin, atan2, PI } = Math;
const sub = (a: Readonly<P2>, b: Readonly<P2>): P2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];
const mix = (a: Readonly<P2>, b: Readonly<P2>, f: number): P2 => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
const far = (a: Readonly<P2>, b: Readonly<P2>): number => hypot(a[0] - b[0], a[1] - b[1]);
const unit = (a: Readonly<P2>): P2 => {
  const l = hypot(...a) || 1;
  return [a[0] / l, a[1] / l];
};
/** 어떤 벽보다도 먼 거리(m) */
const FAR = 1e6;
const wrap = (a: number): number => a - 2 * PI * Math.round(a / (2 * PI));
const onCircle = (a: { c: P2; r: number }, t: number): P2 => [a.c[0] + a.r * cos(t), a.c[1] + a.r * sin(t)];

// ───────────────────────── 한 면 ─────────────────────────

/** 벽의 한 면: 점들과, 변마다(i째 점에서 다음 점까지) 그것이 놓인 원과 홈의 입구를 메운 것인지 */
interface Face {
  p: P2[];
  arc: (Circle | null)[];
  mouth: boolean[];
}
/** half는 그 원호를 나눈 가장 굵은 토막의 반각 */
type Circle = Pick<Arc, 'c' | 'r' | 'way'> & { half: number };

/** 변 a–b가 그 원의 토막인지. 끊긴 데와 비스듬한 끝에서는 토막이 도중에 끝나 끝점이 원 안쪽에 놓인다 */
function chord({ c, r, way, half }: Circle, a: P2, b: P2, mouth: boolean, tol: number): boolean {
  const [u, v] = [sub(a, c), sub(b, c)];
  const low = r * cos(min(COARSE, 1.5 * half)) - tol;
  if ([u, v].some((w) => hypot(...w) > r + tol || hypot(...w) < low)) return false;
  const t = way * atan2(cross(u, v), dot(u, v));
  return t > 0 && (mouth ? t < 1 : t <= 2 * COARSE && abs(cross(u, v)) >= low * far(a, b));
}
/** 변마다의 원을 찾는다. tol은 꼭짓점이 원에서 벗어나도 되는 거리. 0이면 원호로 보지 않는다 */
function circles(p: readonly P2[], mouth: readonly boolean[], tol: number): (Circle | null)[] {
  const out: (Circle | null)[] = mouth.map(() => null);
  if (!tol) return out;
  const { pieces, from } = piecesOf(p, tol, false);
  pieces.forEach((q, k) => {
    if (q.k !== 'arc') return;
    const [i, j] = [from[k]!, from[k + 1] ?? p.length - 1];
    let half = 0;
    for (let n = i; n < j; n++) half = max(half, abs(atan2(cross(sub(p[n]!, q.c), sub(p[n + 1]!, q.c)), dot(sub(p[n]!, q.c), sub(p[n + 1]!, q.c)))) / 2);
    out.fill({ c: q.c, r: q.r, way: q.way, half }, i, j);
  });
  // 원호의 앞뒤에 이은 도중에 끝난 토막과 홈의 입구
  const grow = (i: number, near: Circle | null | undefined): void => {
    if (!out[i] && near && chord(near, p[i]!, p[i + 1]!, mouth[i]!, tol)) out[i] = near;
  };
  for (let i = 1; i < out.length; i++) grow(i, out[i - 1]);
  for (let i = out.length - 2; i >= 0; i--) grow(i, out[i + 1]);
  return out;
}

// ───────────────────────── 마주 보는 점 ─────────────────────────

/** 두 면을 함께 걸은 걸음: 두 면의 점과, 거기까지 온 변(오른쪽 · 왼쪽) */
interface Step {
  a: P2;
  b: P2;
  i: number;
  j: number;
}
/** a에서 b까지의 선분에서 q에 가장 가까운 자리(0부터 1까지) */
const foot = (a: P2, b: P2, q: P2): number => {
  const d = sub(b, a);
  const l = dot(d, d);
  return l ? max(0, min(1, dot(sub(q, a), d) / l)) : 1;
};
/**
 * 두 면을 끝에서 끝까지 함께 걷는다: 다음 꼭짓점 둘 가운데 맞은편이 가까운 쪽으로 나아가고, 맞은편은 거기에 가장 가까운 자리까지만 따라온다(뒤로 가지 않는다).
 * 귀에서는 안쪽 귀에 선 채 바깥 귀까지 가고, 거기서 두 점이 귀끼리 만난다. 일의 양은 두 면의 점의 합이다
 */
function walk(A: readonly P2[], B: readonly P2[]): Step[] {
  const out: Step[] = [{ a: A[0]!, b: B[0]!, i: 0, j: 0 }];
  let [i, j] = [0, 0];
  while (i + 1 < A.length || j + 1 < B.length) {
    const { a, b } = out.at(-1)!;
    const [p, q] = [A[i + 1], B[j + 1]];
    const [f, g] = [p && q ? foot(b, q, p) : 0, p && q ? foot(a, p, q) : 0];
    const [over, back] = [q ? mix(b, q, f) : b, p ? mix(a, p, g) : a];
    const [l, k] = [p ? far(p, over) : Infinity, q ? far(q, back) : Infinity];
    const step: Step = l <= k ? { a: p!, b: over, i, j: min(j, B.length - 2) } : { a: back, b: q!, i: min(i, A.length - 2), j };
    if (l <= k) i++;
    else j++;
    // 맞은편도 제 꼭짓점에 닿았으면 함께 넘어간다
    if (l <= k ? q && f === 1 : p && g === 1) l <= k ? j++ : i++;
    out.push(step);
  }
  return out;
}

/** 토막 난 두 면의 이음매에서 짝이 엇갈린 채 가도 되는 길이(두께의 몫): 가장 굵은 토막이 기운 만큼 */
const LAG = Math.tan(COARSE);
/**
 * 두 면 사이의 두께: 걸음마다 두 면이 놓인 원이나 선 사이를 재어 길이로 고르게 한 것과, 거기서 가장 벗어난 만큼. 한 면만 원호이거나, 짝이 될 두 변이 나란하지 않으면 null.
 * 원호와 직선이 1°쯤 꺾여 만나는 데서는 두 면의 이음매가 몇 mm 엇갈려 짝지어진다: 그 짧은 걸음은 재지 않는다
 */
function thickness(steps: readonly Step[], A: Face, B: Face, total: number): { mean: number; off: number } | null {
  let [sum, all, lag] = [0, 0, 0];
  const list: number[] = [];
  for (let s = 1; s < steps.length; s++) {
    const [r, q] = [steps[s - 1]!, steps[s]!];
    const [u, v] = [sub(q.a, r.a), sub(q.b, r.b)];
    const [l, k] = [hypot(...u), hypot(...v)];
    // 귀나 비스듬한 끝에서 한쪽만 나아간 걸음은 두께를 말해 주지 않는다
    if (min(l, k) < 0.1 * max(l, k) || max(l, k) < 1e-6) continue;
    const [c, d] = [A.arc[q.i], B.arc[q.j]];
    const [f, g] = [sub(A.p[q.i + 1]!, A.p[q.i]!), sub(B.p[q.j + 1]!, B.p[q.j]!)];
    if (!c !== !d || (c && d ? c.way !== d.way : abs(cross(unit(f), unit(g))) > 0.02)) {
      if ((lag += max(l, k)) > LAG * total) return null;
      continue;
    }
    lag = 0;
    let t: number;
    if (c && d) {
      // 오른쪽 면의 원 위의 점에서 왼쪽 면의 원까지
      const m = sub(mix(r.a, q.a, 0.5), c.c);
      t = c.way * (hypot(...sub(onCircle(c, atan2(m[1], m[0])), d.c)) - d.r);
    } else {
      t = cross(unit(g), sub(mix(r.b, q.b, 0.5), mix(r.a, q.a, 0.5)));
    }
    list.push(t);
    sum += t * min(l, k);
    all += min(l, k);
  }
  if (!all) return null;
  const mean = sum / all;
  return { mean, off: list.reduce((m, t) => max(m, abs(t - mean)), 0) };
}

// ───────────────────────── 기준선 ─────────────────────────

/** 토막으로 나눈 기준선. 열린 끝의 토막은 더 이어진 것으로 본다 */
interface Line {
  pieces: readonly Piece[];
  tree: BoxTree;
  closed: boolean;
  /** 토막의 이음매마다 tan(꺾인 각 ÷ 2): 귀의 바깥쪽 면은 떨어진 길이의 이 배만큼 기준선보다 길다 */
  turn: number[];
}
/** 토막이 시작하는 쪽과 끝나는 쪽 */
const headings = (q: Piece): [P2, P2] => (q.k === 'line' ? [q.d, q.d] : ([q.from, q.from + q.way * q.long].map((t) => [-q.way * sin(t), q.way * cos(t)]) as [P2, P2]));
function* lineOf(path: readonly P2[], tol: number): Generator<void, Line> {
  const p = tidy(path);
  const closed = p.length > 3 && far(p[0]!, p.at(-1)!) < 1e-5;
  const { pieces } = piecesOf(p, tol, false);
  const box = new Float64Array(pieces.length * 6);
  pieces.forEach((q, i) => {
    const open = !closed && (!i || i === pieces.length - 1);
    const ends = q.k === 'line' ? [q.a, [q.a[0] + q.d[0] * q.long, q.a[1] + q.d[1] * q.long] as P2] : [[q.c[0] - q.r, q.c[1] - q.r] as P2, [q.c[0] + q.r, q.c[1] + q.r] as P2];
    for (const k of [0, 1]) {
      box[i * 6 + k] = open ? -FAR : min(ends[0]![k]!, ends[1]![k]!);
      box[i * 6 + 3 + k] = open ? FAR : max(ends[0]![k]!, ends[1]![k]!);
    }
  });
  const turn = pieces.map((q, i) => {
    if (!i && !closed) return 0;
    const [u, v] = [headings(pieces.at(i - 1)!)[1], headings(q)[0]];
    return min(4, abs(Math.tan(atan2(cross(u, v), dot(u, v)) / 2)));
  });
  return { pieces, tree: yield* BoxTree.grow(pieces.length, box), closed, turn };
}
/** 점 q에서 벽의 길이 가는 쪽 d와 나란한 토막마다 [기준선에서 왼쪽으로 떨어진 길이, 같은 쪽으로 가면 1] */
function beside({ pieces, tree, closed, turn }: Line, q: P2, d: P2, reach: number): [s: number, way: 1 | -1][] {
  const out: [number, 1 | -1][] = [];
  const wide = 5 * reach;
  for (const i of tree.hits([q[0] - wide, q[1] - wide, 0, q[0] + wide, q[1] + wide, 0])) {
    const p = pieces[i]!;
    const [before, after] = [turn[i]!, turn[(i + 1) % turn.length]!].map((t) => 1e-6 + (reach < FAR ? t * reach : 0)) as [number, number];
    const [head, tail] = [!closed && !i, !closed && i === pieces.length - 1];
    let [s, go]: [number, P2] = [0, [0, 0]];
    if (p.k === 'line') {
      const w = sub(q, p.a);
      const u = dot(p.d, w);
      if ((u < -before && !head) || (u > p.long + after && !tail)) continue;
      [s, go] = [dot(p.n, w), p.d];
    } else {
      const w = sub(q, p.c);
      const mid = p.long / 2;
      const t = mid + wrap(p.way * (atan2(w[1], w[0]) - p.from) - mid);
      if ((t < -before / p.r && !head) || (t > p.long + after / p.r && !tail)) continue;
      const l = hypot(...w) || 1;
      [s, go] = [p.way * (p.r - l), [(-p.way * w[1]) / l, (p.way * w[0]) / l]];
    }
    // 원호를 나눈 기준선이나 벽의 토막은 서로 조금 기운다
    const c = dot(go, d);
    if (abs(c) > 0.98) out.push([s, c > 0 ? 1 : -1]);
  }
  return out;
}
/** 벽의 오른쪽 면에서 고른 자리들: 변마다 둘씩, 원호면 원 위의 점과 접선 */
function* spots(faces: readonly Face[]): Generator<[q: P2, d: P2, long: number]> {
  for (const { p, arc } of faces)
    for (let i = 0; i + 1 < p.length; i++) {
      const [a, b, o] = [p[i]!, p[i + 1]!, arc[i]];
      const long = far(a, b);
      for (const f of [0.25, 0.75]) {
        const m = mix(a, b, f);
        if (!o) {
          yield [m, unit(sub(b, a)), long];
          continue;
        }
        const w = unit(sub(m, o.c));
        yield [onCircle(o, atan2(w[1], w[0])), [-o.way * w[1], o.way * w[0]], long];
      }
    }
}
/** 기준선이 알려 주는 첫 켜의 면: 오른쪽이면 0, 왼쪽이면 1. 벽과 나란하지 않으면 'askew', 나란하지만 적힌 자리에 어느 면도 없으면 null */
function* firstOf(faces: readonly Face[], total: number, path: readonly P2[], use: NonNullable<Bend['use']>): Generator<void, 0 | 1 | null | 'askew'> {
  const all = [...spots(faces)];
  const big = all.reduce((a, b) => (b[2] > a[2] ? b : a));
  let askew = true;
  for (const tol of [2e-5, 1e-3]) {
    const line = yield* lineOf(path, tol);
    const [head] = headings(line.pieces[0]!);
    const lean = dot([-head[1], head[0]], use.up);
    /** 벽의 오른쪽 면이 기준선에서 왼쪽으로 s만큼 떨어져 way 쪽으로 가는지: 고른 자리가 모두 그래야 한다 */
    const along = function* (s: number, way: 1 | -1): Generator<void, boolean> {
      for (const [n, [q, d]] of all.entries()) {
        if (!(n & 0xff)) yield;
        if (!beside(line, q, d, abs(s) + 2 * PLACE).some(([t, w]) => w === way && abs(t - s) <= PLACE)) return false;
      }
      return true;
    };
    const hits = new Set<0 | 1>();
    // 시작에서 x축을 따르지 않는 기준선은 두 쪽을 다 본다
    for (const g of abs(lean) > 0.7 ? [Math.sign(lean)] : [1, -1]) {
      const [at, to] = [g * use.offset, (g * use.sense) as 1 | -1];
      if (yield* along(at, to)) hits.add(0);
      if (yield* along(at + to * total, -to as 1 | -1)) hits.add(1);
    }
    if (hits.size === 1) return [...hits][0]!;
    if (hits.size) return null;
    // 나란한지는 가장 긴 변에서 가까운 여덟 토막에서만 본다: 일의 양은 고른 자리의 여덟 배까지다
    for (const [s, way] of beside(line, big[0], big[1], FAR).sort((a, b) => abs(a[0]) - abs(b[0])).slice(0, 8)) if (askew && (yield* along(s, way))) askew = false;
  }
  return askew ? 'askew' : null;
}

// ───────────────────────── 나누기 ─────────────────────────

/** 위에서 본 윤곽이 두께가 고른 띠인 벽을 재질마다 나눈다. vol은 형상의 부피 */
export function* splitStrip(soups: readonly Float64Array[], vol: number, l: Strip): Generator<void, Bent> {
  const { thick, x, y, path, use } = l;
  const found = yield* stripsOf(soups, x, y);
  if (!found) return { why: 'path' };
  const total = thick.reduce((s, t) => s + t, 0);
  const holes = (c: Chain): boolean[] => c.area.map((a) => !a);
  let shape: number | null = null;
  // 꼭 맞는 원호, 좌표를 1 mm까지 반올림해 적은 원호, 곧은 다리들의 차례로 본다
  for (const tol of [2e-5, 1e-3, 0]) {
    const strips = found.sides.map(([right, left]) => facing(right.p, holes(right), [...left.p].reverse(), holes(left).reverse(), found.shut, tol, total));
    const gauges = strips.map((s) => thickness(s.steps, ...s.faces, total));
    if (gauges.some((g) => !g)) continue;
    const long = strips.map((s) => s.steps.length);
    const mean = gauges.reduce((s, g, k) => s + g!.mean * long[k]!, 0) / long.reduce((a, b) => a + b, 0);
    if (gauges.some((g, k) => abs(g!.mean - total) > FIT + strips[k]!.loose || g!.off > PLACE)) {
      shape ??= mean;
      continue;
    }
    return yield* stacked(soups, vol, l, strips, total, path && use && Number.isFinite(use.offset) ? yield* firstOf(strips.map((s) => s.faces[0]), total, path, use) : null);
  }
  return shape === null ? { why: 'path' } : { why: 'thick', layers: total, shape };
}
interface Facing {
  faces: [right: Face, left: Face];
  steps: Step[];
  /** 두께의 평균이 좌표의 반올림 때문에 흔들릴 만큼 */
  loose: number;
}
/** 두 면의 원호를 찾고 함께 걷는다 */
function facing(right: P2[], m0: boolean[], left: P2[], m1: boolean[], shut: boolean, tol: number, total: number): Facing {
  if (shut) {
    // 닫힌 둘레가 원호의 가운데에서 시작하면 한 원호가 둘로 갈린다: 마지막 토막에서 시작하게 돌린다
    [right, m0] = turned(right, m0, tol);
    // 왼쪽 면은 오른쪽 면의 시작에 가장 가까운 자리에서 시작한다
    let [k, f, best] = [0, 0, Infinity];
    for (let i = 0; i + 1 < left.length; i++) {
      const t = foot(left[i]!, left[i + 1]!, right[0]!);
      const d = far(mix(left[i]!, left[i + 1]!, t), right[0]!);
      if (d < best) [k, f, best] = [i, t, d];
    }
    const at = mix(left[k]!, left[k + 1]!, f);
    const ring = left.slice(0, -1);
    const rest = (list: readonly unknown[]): unknown[] => [...list.slice(k + 1), ...list.slice(0, k + 1)];
    const p = [at, ...(rest(ring) as P2[]), at];
    const m = [m1[k]!, ...(rest(m1) as boolean[])];
    // 꼭짓점에서 시작하면 길이가 없는 변이 생긴다
    const keep = m.map((_, i) => far(p[i]!, p[i + 1]!) > 1e-9);
    [left, m1] = [[...p.slice(0, -1).filter((_, i) => keep[i]), at], m.filter((_, i) => keep[i])];
  }
  const [A, B]: [Face, Face] = [{ p: right, arc: circles(right, m0, tol), mouth: m0 }, { p: left, arc: circles(left, m1, tol), mouth: m1 }];
  // 토막이 둘뿐이라 원인지 알 수 없는 면은 맞은편 원과 가운데가 같은지로 본다
  if (tol)
    for (const s of walk(A.p, B.p)) {
      const [c, d] = [A.arc[s.i], B.arc[s.j]];
      if (!c === !d) continue;
      const [from, to, k, g] = c ? ([c, B, s.j, -1] as const) : ([d!, A, s.i, 1] as const);
      const o: Circle = { ...from, r: from.r + g * from.way * total, half: COARSE };
      const [p, q] = [to.p[k]!, to.p[k + 1]!];
      if (o.r > 0 && min(...[p, q].map((v) => abs(far(v, o.c) - o.r))) <= tol && chord(o, p, q, to.mouth[k]!, tol)) to.arc[k] = o;
    }
  let [sum, n] = [0, 0];
  for (const { p, arc } of [A, B])
    for (let i = 1; i < arc.length; i++)
      if (arc[i] && arc[i] === arc[i - 1]) {
        sum += (far(p[i]!, arc[i]!.c) - arc[i]!.r) ** 2;
        n++;
      }
  const faces = [A, B].map(rounded) as [Face, Face];
  return { faces, steps: walk(faces[0].p, faces[1].p), loose: n ? (2 * Math.sqrt(sum / n)) / Math.sqrt(n / 2) : 0 };
}
/** 닫힌 둘레를 마지막 토막의 시작에서 시작하게 돌린다 */
function turned(p: P2[], mouth: boolean[], tol: number): [P2[], boolean[]] {
  const from = tol ? piecesOf(p, tol, false).from.at(-1)! : 0;
  return from ? [[...p.slice(from, -1), ...p.slice(0, from + 1)], [...mouth.slice(from), ...mouth.slice(0, from)]] : [p, mouth];
}
/** 원호에 난 홈의 입구를 곧은 선이 아니라 원을 따라 메운다 */
function rounded({ p, arc, mouth }: Face): Face {
  const out: Face = { p: [p[0]!], arc: [], mouth: [] };
  arc.forEach((o, i) => {
    const [a, b] = [p[i]!, p[i + 1]!];
    const put = (q: P2): void => {
      out.p.push(q);
      out.arc.push(o);
      out.mouth.push(mouth[i]!);
    };
    if (o && mouth[i]) {
      const [u, v] = [sub(a, o.c), sub(b, o.c)];
      const t = atan2(cross(u, v), dot(u, v));
      const n = Math.ceil(abs(t) / (2 * FINE));
      for (let k = 1; k < n; k++) put(onCircle(o, atan2(u[1], u[0]) + (t * k) / n));
    }
    put(b);
  });
  return out;
}

/** 두 면 사이를 켜로 나눠 무게를 단다. first가 정해지지 않았으면 양쪽에서 쌓아 본다 */
function* stacked(soups: readonly Float64Array[], vol: number, { thick, of, x, y }: Strip, strips: readonly Facing[], total: number, first: 0 | 1 | null | 'askew'): Generator<void, Bent> {
  const seen = yield* look(soups, x, y);
  let sum = 0;
  const shares = [0, ...thick.map((t) => (sum += t) / total)];
  const shut = far(strips[0]!.steps[0]!.a, strips[0]!.steps.at(-1)!.a) < 1e-9;
  /** 벽의 마디: 두 끝에서는 형상의 반올림보다 조금 더 나간다 */
  const pairs: [P2, P2][] = [];
  for (const { steps } of strips)
    for (const { a, b } of steps) {
      const old = pairs.at(-1);
      if (!old || far(old[0], a) > 1e-7 || far(old[1], b) > 1e-7) pairs.push([a, b]);
    }
  if (shut) pairs[pairs.length - 1] = pairs[0]!;
  else {
    const past = ([a, b]: [P2, P2], face: readonly P2[], other: readonly P2[], end: boolean): [P2, P2] =>
      [[a, face] as const, [b, other] as const].map(([q, p]) => {
        const d = end ? unit(sub(p.at(-1)!, p.at(-2)!)) : unit(sub(p[0]!, p[1]!));
        return [q[0] + d[0] * FIT, q[1] + d[1] * FIT] as P2;
      }) as [P2, P2];
    const [one, last] = [strips[0]!.faces, strips.at(-1)!.faces];
    pairs.unshift(past(pairs[0]!, one[0].p, one[1].p, false));
    pairs.push(past(pairs.at(-1)!, last[0].p, last[1].p, true));
  }
  const kinds = max(...of) + 1;
  let last = 0;
  thick.forEach((t, i) => t > 0 && (last = i));
  const good: { shares: Share[]; rows: P2[][] }[] = [];
  for (const side of first === 0 || first === 1 ? [first] : [0, 1]) {
    const rows = pairs.map(([a, b]) => shares.map((f) => (side ? mix(b, a, f) : mix(a, b, f))));
    if (shut) rows[rows.length - 1] = rows[0]!;
    const w = yield* weigh(seen, { rows, of: rows.map(() => 0) }, thick, total, 1);
    if (!w || abs(w.volume.reduce((a, b) => a + b, 0) - vol) > 2e-6 * vol) return { why: 'path' };
    const out = Array.from({ length: kinds }, (): Share => ({ volume: 0, area: 0 }));
    let rest = vol;
    thick.forEach((_, i) => {
      // 두께가 있는 마지막 켜는 남은 부피를 다 갖는다: 더하면 늘 요소의 부피다
      const own = i === last ? 0 : w.volume[i]!;
      out[of[i]!]!.volume += own;
      out[of[i]!]!.area += w.area[i]!;
      rest -= own;
    });
    out[of[last]!]!.volume += rest;
    good.push({ shares: out, rows });
  }
  const [one, two] = good as [(typeof good)[0], (typeof good)[0]?];
  if (two?.shares.some((s, k) => abs(s.volume - one.shares[k]!.volume) > SAME * vol || abs(s.area - one.shares[k]!.area) > SAME * max(s.area, one.shares[k]!.area))) return { why: first === 'askew' ? 'path' : 'side' };
  // 앞뒤가 같은 켜면 어느 쪽에서 쌓아도 같은 재질이 같은 곳에 놓인다
  const even = !two || (thick.every((t, i) => abs(t - thick.at(-1 - i)!) <= FIT) && of.every((m, i) => m === of.at(-1 - i)));
  return { shares: one.shares, fold: even ? { x: [...x], y: [...y], rows: one.rows.map((r) => r.flat()) } : null };
}
