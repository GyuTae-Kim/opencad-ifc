/**
 * 계단과 경사로에서 밟는 윗면들을 찾고, 어느 면에서 어느 면으로 오르는지 잇는다(92차, 순수 — DOM 없음). 길을 재는 것은 stairgauge.ts, 계단마다 모으는 것은 stairjobs.ts.
 *
 * - 윗면: 닫힌 입체에서 위를 보는 면 가운데 2.5%보다 덜 기운 것(경사로에서는 35%까지)을 맞닿은 것끼리 모은 것이다. 닫히지 않은 형상은 위아래를 가를 수 없어 두 쪽을 다 보고, 바로 위에 덮인 것을 뺀다.
 *   높이가 5 mm 안에서 같고 6 cm 안에서 이웃한 것은 한 면이다(널 둘로 된 디딤판, 판으로 나눈 계단참)
 * - 드러난 데: 0.5 m 안의 바로 위에 다른 윗면이 있는 데를 뺀 것이다(다음 디딤판의 앞 끝이 덮은 데, 마감이 덮은 구조체). 폭이 6 cm가 안 되는 띠만 남으면 밟는 면이 아니다(옆판의 윗면, 마감 밑의 콘크리트)
 * - 이음: 위쪽 면의 둘레에서 바깥으로 6 cm 안이 아래쪽 면의 드러난 데인 변들이다. 챌면이 없어 디딤판 사이가 벌어진 것도 이어진다. 한 면에서 오르는 데는 높이의 차이가 가장 작은 이웃이다:
 *   두 줄이 나란히 붙은 되돌아 오르는 계단에서 옆 줄의 단으로 건너가지 않는다. 같은 높이의 이웃이 둘이면 갈라지는 계단이다
 * - 일의 양: 윗면마다 그 곁의 윗면의 변의 수
 */
import type { ExpressId } from '../contracts';
import { soup } from './ductgauge';
import { areaOf, Cover, lengthOf, loopsIn, outlineOf, segsOf, shadowIn, type Loops, type Segs } from './planarea';
import type { CutElement, Paced } from './plancut';
import { boxOf, type Box } from './shelf';

export type P2 = [number, number];
/** 윗면 하나(장면 m). at은 그 자리의 높이, rim은 온 둘레, bare는 드러난 데의 둘레, loops는 그 고리들 */
export interface Top {
  ids: ReadonlySet<ExpressId>;
  at: (p: Readonly<P2>) => number;
  /** 기운 면이면 오르는 쪽과 기울기(높이 / 수평) */
  grade: { up: P2; slope: number } | null;
  z: number;
  rim: Segs;
  edges: Segs;
  bare: Segs;
  loops: Loops;
  box: Box;
  cover: Cover;
}
/** 아래쪽 면에 닿은 위쪽 면의 변. n은 바깥(내려가는 쪽) */
export interface Side {
  a: P2;
  b: P2;
  n: P2;
  len: number;
}
/** 자리의 범위: 그 네모와 높이 안의 삼각형만 본다 */
export interface Window {
  box: Box;
  low: number;
  high: number;
}

/** 평평한 것으로 보는 기울기와 경사로로 보는 가장 큰 기울기 */
const FLAT = 0.025;
const RAMP = 0.35;
/** 같은 높이로 보는 차이, 이웃으로 보는 틈, 덮인 것으로 보는 높이(m) */
const SAME = 5e-3;
const GAP = 0.06;
const COVER = 0.5;
/** 밟는 면의 가장 좁은 띠의 폭(m)과 넓이(m²) */
const SLIM = 0.06;
const LEAST = 0.03;
/** 단의 가장 낮은 높이와 가장 높은 높이, 이어진 것으로 보는 가장 짧은 변(m) */
export const LOW = 0.02;
export const HIGH = 0.45;
export const TOUCH = 0.2;

export const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
export const sub = (a: Readonly<P2>, b: Readonly<P2>): P2 => [a[0] - b[0], a[1] - b[1]];
export const go = (a: Readonly<P2>, d: Readonly<P2>, t: number): P2 => [a[0] + d[0] * t, a[1] + d[1] * t];
const apart = (a: Box, b: Box): number => Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]);

/** 닫힌 입체의 부피(안팎이 뒤집혔으면 음수) */
export function bulkOf(P: ArrayLike<number>, T: readonly number[]): number {
  const o = T[0]!;
  let v = 0;
  for (let t = 0; t + 2 < T.length; t += 3) {
    const [a, b, c] = [T[t]!, T[t + 1]!, T[t + 2]!].map((i) => [P[i]! - P[o]!, P[i + 1]! - P[o + 1]!, P[i + 2]! - P[o + 2]!]) as [number[], number[], number[]];
    v += a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!);
  }
  return v / 6;
}
/** 입체의 부피의 부호(닫혔을 때만. 바깥이 어느 쪽인지) */
export const sideOf = (P: ArrayLike<number>, T: readonly number[], closed: boolean | undefined): -1 | 0 | 1 => ((v) => (v > 0 ? 1 : v < 0 ? -1 : 0))(closed && T.length ? bulkOf(P, T) : 0);
/** 삼각형의 법선(길이가 넓이의 두 배) */
export function normalOf(P: ArrayLike<number>, a: number, b: number, c: number): [number, number, number] {
  const [u, v] = [b, c].map((i) => [P[i]! - P[a]!, P[i + 1]! - P[a + 1]!, P[i + 2]! - P[a + 2]!]) as [number[], number[]];
  return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
}

interface Raw {
  id: ExpressId;
  /** 법선(넓이만큼)과 가운데(넓이로 단 것) */
  n: [number, number, number];
  c: [number, number, number];
  rim: Segs;
  box: Box;
}
/** 그물 하나의 윗면들: 변을 나눠 쓰는 삼각형끼리 */
function rawTops(el: CutElement, steep: number, window: Window | undefined, out: Raw[]): void {
  for (const m of el.meshes) {
    const { P, T } = soup({ ...el, meshes: [m] });
    const side = sideOf(P, T, m.closed);
    const own: { t: number; n: [number, number, number] }[] = [];
    const edges = new Map<string, number>();
    const root: number[] = [];
    const find = (i: number): number => {
      while (root[i] !== i) i = root[i] = root[root[i]!]!;
      return i;
    };
    const key = (i: number): string => `${Math.round(P[i]! * 1e4)},${Math.round(P[i + 1]! * 1e4)},${Math.round(P[i + 2]! * 1e4)}`;
    for (let t = 0; t + 2 < T.length; t += 3) {
      const [a, b, c] = [T[t]!, T[t + 1]!, T[t + 2]!];
      if (window) {
        const { box: w, low, high } = window;
        const past = (k: number, lo: number, hi: number): boolean => (P[a + k]! < lo && P[b + k]! < lo && P[c + k]! < lo) || (P[a + k]! > hi && P[b + k]! > hi && P[c + k]! > hi);
        if (past(2, low, high) || past(0, w[0], w[2]) || past(1, w[1], w[3])) continue;
      }
      let n = normalOf(P, a, b, c);
      if (!(Math.hypot(n[0], n[1]) <= steep * Math.abs(n[2])) || Math.abs(n[2]) < 1e-9 || (side && n[2] * side < 0)) continue;
      if (n[2] < 0) n = [0 - n[0], 0 - n[1], 0 - n[2]];
      const at = own.push({ t, n }) - 1;
      root.push(at);
      const l = Math.hypot(...n);
      const names = [a, b, c].map(key);
      for (const [p, q] of [[0, 1], [1, 2], [2, 0]] as const) {
        const e = names[p]! < names[q]! ? `${names[p]}|${names[q]}` : `${names[q]}|${names[p]}`;
        const met = edges.get(e);
        if (met === undefined) edges.set(e, at);
        else {
          const o = own[met]!.n;
          // 반 도(°)보다 덜 꺾인 것끼리
          if ((o[0] * n[0] + o[1] * n[1] + o[2] * n[2]) / (Math.hypot(...o) * l) > 0.99996) root[find(at)] = find(met);
        }
      }
    }
    const by = new Map<number, number[]>();
    own.forEach((_, i) => ((r) => by.get(r)?.push(i) ?? by.set(r, [i]))(find(i)));
    for (const list of by.values()) {
      const n: [number, number, number] = [0, 0, 0];
      const c: [number, number, number] = [0, 0, 0];
      let all = 0;
      const tris: number[] = [];
      for (const i of list) {
        const { t, n: own_ } = own[i]!;
        const size = Math.hypot(...own_);
        all += size;
        for (const k of [0, 1, 2] as const) {
          n[k] += own_[k];
          c[k] += (size * (P[T[t]! + k]! + P[T[t + 1]! + k]! + P[T[t + 2]! + k]!)) / 3;
        }
        tris.push(T[t]!, T[t + 1]!, T[t + 2]!);
      }
      const rim = shadowIn(P, tris);
      if (rim.length) out.push({ id: el.id, n, c: [c[0] / all, c[1] / all, c[2] / all], rim, box: boxOf(rim) });
    }
  }
}
const planeOf = ({ n, c }: Pick<Raw, 'n' | 'c'>) => ([x, y]: Readonly<P2>): number => c[2] - (n[0] * (x - c[0]) + n[1] * (y - c[1])) / n[2];
/** 두 도형의 둘레가 GAP 안에서 가까운지 */
function close(a: Segs, b: Segs): boolean {
  const far = (px: number, py: number, s: Segs, i: number): number => {
    const [ax, ay, dx, dy] = [s[i]!, s[i + 1]!, s[i + 2]! - s[i]!, s[i + 3]! - s[i + 1]!];
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  };
  for (const [s, o] of [[a, b], [b, a]] as const) for (let i = 0; i + 3 < s.length; i += 4) for (let j = 0; j + 3 < o.length; j += 4) if (far(s[i]!, s[i + 1]!, o, j) <= GAP) return true;
  return new Cover(a).has((b[0]! + b[2]!) / 2, (b[1]! + b[3]!) / 2) || new Cover(b).has((a[0]! + a[2]!) / 2, (a[1]! + a[3]!) / 2);
}

/** 두 윗면이 GAP 안에서 이웃한지 */
export const nearby = (a: Top, b: Top): boolean => apart(a.box, b.box) <= GAP && close(a.rim, b.rim);

/** 요소들의 밟는 윗면들을 낮은 것부터. ramp면 기운 면도. window가 있으면 거기 걸친 삼각형만 본다. same은 한 면으로 묶는 높이 차 */
export function* topsIn(parts: readonly CutElement[], ramp: boolean, window?: Window, same = SAME): Paced<Top[]> {
  const raw: Raw[] = [];
  for (const el of parts) {
    yield;
    rawTops(el, ramp ? RAMP : FLAT, window, raw);
  }
  raw.sort((a, b) => a.c[2] - b.c[2]);
  const root = raw.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)));
  for (let i = 0; i < raw.length; i++) {
    if (i % 32 === 31) yield;
    const a = raw[i]!;
    const steep = Math.hypot(a.n[0], a.n[1]) / a.n[2] > FLAT;
    /** 기운 면은 기운 쪽도 같아야 한다: 굽은 경사로의 이웃한 조각은 가운데의 높이가 서로 맞는다 */
    const skew = (b: Raw): number => Math.hypot(a.n[0] / a.n[2] - b.n[0] / b.n[2], a.n[1] / a.n[2] - b.n[1] / b.n[2]);
    for (let j = i + 1; j < raw.length && (steep || raw[j]!.c[2] - a.c[2] <= same); j++) {
      const b = raw[j]!;
      if (find(i) === find(j) || apart(a.box, b.box) > GAP || (steep && skew(b) > 5e-3)) continue;
      if (Math.abs(planeOf(a)([b.c[0], b.c[1]]) - b.c[2]) > same || Math.abs(planeOf(b)([a.c[0], a.c[1]]) - a.c[2]) > same || !close(a.rim, b.rim)) continue;
      root[find(j)] = find(i);
    }
  }
  const groups = new Map<number, Raw[]>();
  raw.forEach((r, i) => ((k) => groups.get(k)?.push(r) ?? groups.set(k, [r]))(find(i)));
  const all: (Pick<Top, 'ids' | 'at' | 'grade' | 'z' | 'rim' | 'box'>)[] = [];
  for (const list of groups.values()) {
    const joint = list.length > 1 ? (yield* outlineOf([list.flatMap((r) => r.rim)], (has) => has(0))) : null;
    const rim = joint ?? list.flatMap((r) => r.rim);
    if (!rim.length) continue;
    const n = [0, 1, 2].map((k) => list.reduce((s, r) => s + r.n[k]!, 0)) as [number, number, number];
    const size = list.map((r) => Math.hypot(...r.n));
    const whole = size.reduce((s, v) => s + v, 0);
    const c = [0, 1, 2].map((k) => list.reduce((s, r, i) => s + r.c[k]! * size[i]!, 0) / whole) as [number, number, number];
    const flat = Math.hypot(n[0], n[1]);
    all.push({ ids: new Set(list.map((r) => r.id)), at: planeOf({ n, c }), grade: flat / n[2] > FLAT ? { up: [0 - n[0] / flat, 0 - n[1] / flat], slope: flat / n[2] } : null, z: c[2], rim, box: boxOf(rim) });
  }
  all.sort((a, b) => a.z - b.z);
  const out: Top[] = [];
  for (const t of all) {
    yield;
    const over = all.filter((o) => {
      if (o === t || apart(o.box, t.box) > 0) return false;
      const mid: P2 = [0, 1].map((k) => (Math.max(o.box[k]!, t.box[k]!) + Math.min(o.box[k + 2]!, t.box[k + 2]!)) / 2) as P2;
      const up = o.at(mid) - t.at(mid);
      return up > 2e-3 && up <= COVER;
    });
    const bare = over.length ? yield* outlineOf([t.rim, ...over.map((o) => o.rim)], (has) => has(0) && !over.some((_, i) => has(i + 1))) : t.rim;
    if (bare && areaOf(bare) >= LEAST && (2 * areaOf(bare)) / lengthOf(bare) >= SLIM) out.push({ ...t, bare, loops: loopsIn(bare), edges: loopsIn(t.rim).flatMap((l) => segsOf(l)), cover: new Cover(bare) });
  }
  return out;
}

/** 위쪽 면의 변(edges — 속이 왼쪽) 가운데 바깥으로 GAP 안이 아래쪽 면의 드러난 데인 것. whole이면 변의 반 넘게 닿은 것은 그 변을 다 주고(위쪽 단이 조금 넓은 계단), 아니면 닿은 데만 준다 */
export function sidesOn(edges: Segs, { box, cover }: Pick<Top, 'box' | 'cover'>, whole = true): Side[] {
  const out: Side[] = [];
  for (let i = 0; i + 3 < edges.length; i += 4) {
    const [ax, ay, bx, by] = [edges[i]!, edges[i + 1]!, edges[i + 2]!, edges[i + 3]!];
    if (apart([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)], box) > GAP) continue;
    const l = Math.hypot(bx - ax, by - ay);
    const [u, n]: [P2, P2] = [[(bx - ax) / l, (by - ay) / l], [(by - ay) / l, (ax - bx) / l]];
    const met = (s: number): boolean => [3e-3, 0.02, 0.04, GAP].some((d) => cover.has(ax + u[0] * s + n[0] * d, ay + u[1] * s + n[1] * d));
    const k = Math.max(3, Math.ceil(l / 0.04));
    const hits = Array.from({ length: k }, (_, j) => met(((j + 0.5) * l) / k));
    const count = hits.filter(Boolean).length;
    if (!count) continue;
    const at = (s: number): P2 => [ax + u[0] * s, ay + u[1] * s];
    if (count === k || (whole && count >= k / 2)) {
      out.push({ a: at(0), b: at(l), n, len: (l * count) / k });
      continue;
    }
    /** 닿은 자리 s와 닿지 않은 자리 t의 사이 */
    const edge = (s: number, t: number): number => {
      for (let j = 0; j < 14; j++) ((m) => (met(m) ? (s = m) : (t = m)))((s + t) / 2);
      return s;
    };
    for (let j = 0; j < k; j++) {
      if (!hits[j]) continue;
      const from = j;
      while (j + 1 < k && hits[j + 1]) j++;
      const [s, t] = [((from + 0.5) * l) / k, ((j + 0.5) * l) / k];
      const [p, q] = [met(1e-4) && !from ? 0 : edge(s, from ? s - l / k : 0), met(l - 1e-4) && j === k - 1 ? l : edge(t, j < k - 1 ? t + l / k : l)];
      out.push({ a: at(p), b: at(q), n, len: q - p });
    }
  }
  return out;
}

/** 오르는 이음: 아래와 위의 차례, 높이의 차이 */
interface Link {
  to: number;
  rise: number;
}
/** 윗면들을 오르는 길들로: 길마다 윗면의 차례(낮은 것부터). 홀로 떨어진 면은 이어진 것이 하나도 없을 때만 길이다 */
export function* routesIn(tops: readonly Top[]): Paced<number[][]> {
  const links: Link[][] = tops.map(() => []);
  for (const [i, low] of tops.entries()) {
    yield;
    for (const [j, up] of tops.entries()) {
      if (i === j || apart(low.box, up.box) > GAP) continue;
      const slope = low.grade || up.grade;
      if (!slope && (up.z - low.z <= LOW || up.z - low.z > HIGH + 0.05)) continue;
      const sides = sidesOn(up.edges, low);
      const len = sides.reduce((s, x) => s + x.len, 0);
      if (len < TOUCH) continue;
      const best = sides.reduce((m, x) => (x.len > m.len ? x : m));
      const mid: P2 = [(best.a[0] + best.b[0]) / 2, (best.a[1] + best.b[1]) / 2];
      const rise = up.at(mid) - low.at(mid);
      if (slope) {
        // 경사로는 끝에서 높이가 같다: 위쪽 면의 낮은 끝이거나 아래쪽 면의 높은 끝
        const end = (t: Top): number => ((g) => ((v) => (dot(mid, g) - v[0]!) / (v[1]! - v[0]!))([0, 1].map((k) => t.edges.reduce((m, _, e) => (e % 2 ? m : ((d) => (k ? Math.max(m, d) : Math.min(m, d)))(dot([t.edges[e]!, t.edges[e + 1]!], g))), k ? -Infinity : Infinity))))(t.grade!.up);
        if (Math.abs(rise) <= 0.03 && (!up.grade || end(up) < 0.25) && (!low.grade || end(low) > 0.75)) links[i]!.push({ to: j, rise: 0 });
      } else if (rise > LOW && rise <= HIGH) links[i]!.push({ to: j, rise });
    }
  }
  const next = links.map((l) => {
    const least = l.reduce((m, x) => Math.min(m, x.rise), Infinity);
    return l.filter((x) => x.rise <= least + 0.012).map((x) => x.to);
  });
  const fed = new Set(next.flat());
  const out: number[][] = [];
  const walk = (path: number[]): void => {
    const on = next[path.at(-1)!]!.filter((j) => !path.includes(j));
    if (!on.length || out.length > 15) return void out.push(path);
    for (const j of on) walk([...path, j]);
  };
  tops.forEach((_, i) => !fed.has(i) && walk([i]));
  const long = out.filter((r) => r.length > 1);
  return long.length ? long : out;
}
