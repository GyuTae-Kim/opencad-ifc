/**
 * 떨어진 거리의 셈(순수, DOM 없음 — 45차): 요소 둘의 면 사이 가장 짧은 거리와 그 두 점.
 *
 * 한쪽을 부풀려 겹친 깊이를 재지 않는다: 모서리끼리 마주 보거나 오목한 곳에 든 것에서 실제 거리와 다르다. 삼각형끼리의 거리를 그대로 잰다.
 *  볼록한 두 다각형에서 가장 가까운 두 점은 (변 위, 변 위)이거나 (꼭짓점, 면 안쪽)이다. 둘 다 면 안쪽이면 두 면이 나란해 앞의 둘 가운데 하나로 옮길 수 있다. 그래서 변 아홉 짝과
 *  꼭짓점을 상대 평면에 내린 여섯 점(면 안에 떨어질 때만)이면 모두 본 것이고, 변이 상대의 면을 지나면 0이다. 넓이가 없는 삼각형은 법선이 없어 변만 본다
 * 짝은 상자 나무 둘(입체·면의 나무 → 삼각형 나무)을 함께 내려가며 고른다. 지금까지의 답보다 먼 가지는 버리므로 삼각형을 모두 짝짓지 않는다
 */
import { boxGap2, corner, inside, soupTree, treeOf, type Box, type BoxTree, type Shape, type Soup } from './clashgeom';

type V3 = [number, number, number];

export interface Gap {
  /** 두 면 사이의 거리(m). 닿거나 지나가면 0 */
  dist: number;
  /** a와 b의 가장 가까운 점 */
  a: V3;
  b: V3;
}

/** 지금까지 가장 가까운 것: 거리 제곱과 두 점 */
interface Best {
  d2: number;
  a: V3;
  b: V3;
}

/** 센 삼각형 짝(시험이 짝의 수가 제곱으로 늘지 않는지 볼 때) */
export const pairs = { tris: 0 };

/** 꼭짓점 셋에서 상대 평면까지의 높이 */
const H = new Float64Array(3);

/** 평면 위의 점 x가 삼각형 안에 있는지. n은 그 법선 */
function onFace(P: Float64Array, o: number, n: readonly number[], x: number, y: number, z: number): boolean {
  for (let e = 0; e < 9; e += 3) {
    const [i, j] = [o + e, o + ((e + 3) % 9)];
    const [ux, uy, uz] = [P[j]! - P[i]!, P[j + 1]! - P[i + 1]!, P[j + 2]! - P[i + 2]!];
    const [vx, vy, vz] = [x - P[i]!, y - P[i + 1]!, z - P[i + 2]!];
    if ((uy * vz - uz * vy) * n[0]! + (uz * vx - ux * vz) * n[1]! + (ux * vy - uy * vx) * n[2]! < 0) return false;
  }
  return true;
}

/** 삼각형 P[a…]의 꼭짓점·변을 삼각형 Q[b…]의 면 안쪽에 댄다. 상대 평면의 한쪽으로 지금 답보다 멀리 있으면 false(더 볼 것이 없다). turn이면 답의 a·b를 바꿔 적는다 */
function toFace(P: Float64Array, a: number, Q: Float64Array, b: number, n: readonly number[], best: Best, turn: boolean): boolean {
  const [nx, ny, nz] = n as V3;
  if (!nx && !ny && !nz) return true;
  for (let i = 0; i < 3; i++) H[i] = (P[a + i * 3]! - Q[b]!) * nx + (P[a + i * 3 + 1]! - Q[b + 1]!) * ny + (P[a + i * 3 + 2]! - Q[b + 2]!) * nz;
  const low = Math.max(Math.min(H[0]!, H[1]!, H[2]!), -Math.max(H[0]!, H[1]!, H[2]!), 0);
  if (low * low >= best.d2) return false;
  const put = (d2: number, p: V3, q: V3): void => {
    best.d2 = d2;
    [best.a, best.b] = turn ? [q, p] : [p, q];
  };
  for (let i = 0; i < 3; i++) {
    const h = H[i]!;
    const o = a + i * 3;
    const [x, y, z] = [P[o]!, P[o + 1]!, P[o + 2]!];
    if (h * h < best.d2 && onFace(Q, b, n, x - nx * h, y - ny * h, z - nz * h)) put(h * h, [x, y, z], [x - nx * h, y - ny * h, z - nz * h]);
    const [k, r] = [H[(i + 1) % 3]!, a + ((i + 1) % 3) * 3];
    if (h * k >= 0) continue;
    const f = h / (h - k);
    const [u, v, w] = [x + (P[r]! - x) * f, y + (P[r + 1]! - y) * f, z + (P[r + 2]! - z) * f];
    if (onFace(Q, b, n, u, v, w)) put(0, [u, v, w], [u, v, w]);
  }
  return true;
}

const clamp = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * 선분 둘의 가장 가까운 두 점: |r + s·d − t·e|²을 s, t ∈ [0, 1]에서 가장 작게. 볼록한 이차식이라, 한 변수의 답을 넣고 자른 뒤 다른 변수를 다시 풀면 끝난다.
 * 나란하면(판별식이 0) s는 아무 데서나 시작해도 된다
 */
function edges(P: Float64Array, a: number, a2: number, Q: Float64Array, b: number, b2: number, best: Best): void {
  const [dx, dy, dz] = [P[a2]! - P[a]!, P[a2 + 1]! - P[a + 1]!, P[a2 + 2]! - P[a + 2]!];
  const [ex, ey, ez] = [Q[b2]! - Q[b]!, Q[b2 + 1]! - Q[b + 1]!, Q[b2 + 2]! - Q[b + 2]!];
  const [rx, ry, rz] = [P[a]! - Q[b]!, P[a + 1]! - Q[b + 1]!, P[a + 2]! - Q[b + 2]!];
  const [dd, ee, de] = [dx * dx + dy * dy + dz * dz, ex * ex + ey * ey + ez * ez, dx * ex + dy * ey + dz * ez];
  const [dr, er] = [dx * rx + dy * ry + dz * rz, ex * rx + ey * ry + ez * rz];
  const det = dd * ee - de * de;
  let s = det > 1e-12 * dd * ee ? clamp((de * er - ee * dr) / det) : 0;
  const t = ee ? clamp((de * s + er) / ee) : 0;
  // t가 끝에서 잘렸거나 길이가 없는 선분이면 s를 그 t에서 다시 푼다(잘리지 않았으면 같은 값이 나온다)
  if (dd) s = clamp((de * t - dr) / dd);
  const [x, y, z] = [rx + dx * s - ex * t, ry + dy * s - ey * t, rz + dz * s - ez * t];
  const d2 = x * x + y * y + z * z;
  if (d2 >= best.d2) return;
  best.d2 = d2;
  best.a = [P[a]! + dx * s, P[a + 1]! + dy * s, P[a + 2]! + dz * s];
  best.b = [Q[b]! + ex * t, Q[b + 1]! + ey * t, Q[b + 2]! + ez * t];
}

/** 삼각형 둘이 지금 답보다 가까우면 best를 고친다. 법선은 넓이가 없으면 0 */
export function triGap(P: Float64Array, a: number, n: readonly number[], Q: Float64Array, b: number, m: readonly number[], best: Best): void {
  pairs.tris++;
  if (!toFace(P, a, Q, b, m, best, false) || !toFace(Q, b, P, a, n, best, true)) return;
  for (let i = 0; i < 9; i += 3) for (let j = 0; j < 9; j += 3) edges(P, a + i, a + ((i + 3) % 9), Q, b + j, b + ((j + 3) % 9), best);
}

/** 요소의 입체와 면을 한 목록으로(나무까지) */
const lists = new WeakMap<Shape, { list: Soup[]; tree: BoxTree }>();
function* soupsOf(s: Shape): Generator<void, { list: Soup[]; tree: BoxTree }> {
  let l = lists.get(s);
  if (!l) {
    const list: Soup[] = s.sheet ? [...s.solids, s.sheet] : s.solids;
    lists.set(s, (l = { list, tree: yield* soupTree(list) }));
  }
  return l;
}

/** 겉이 만나지 않아도 a의 한 덩이가 b의 입체 속에 있으면 그 점(간섭 찾기의 최소 깊이보다 얇아 겹친 것으로 세지 않은 판). 겉이 만나지 않으니 덩이마다 꼭짓점 하나면 된다 */
function* within(a: Shape, b: Shape): Generator<void, V3 | null> {
  if (!b.solids.length) return null;
  const B = yield* soupsOf(b);
  for (const s of a.solids) {
    const p = corner(s.P, 0);
    for (const i of B.tree.hits([...p, ...p])) {
      const host = b.solids[i];
      if (!host) continue;
      yield* treeOf(host);
      if (inside(host, p)) return p;
    }
  }
  return null;
}

/** 두 요소의 면 사이 가장 짧은 거리. limit(m)보다 가깝지 않으면 null이고, 한쪽이 다른 쪽 속에 들었으면 0이다 */
export function* gapOf(a: Shape, b: Shape, limit: number): Generator<void, Gap | null> {
  const best: Best = { d2: limit * limit, a: [0, 0, 0], b: [0, 0, 0] };
  const from = best.a;
  const [A, B] = [yield* soupsOf(a), yield* soupsOf(b)];
  let work = 0;
  const reach = (): number => best.d2;
  for (const s of A.tree.near(B.tree, reach)) {
    if (!s) {
      yield;
      continue;
    }
    const [x, y] = [A.list[s[0]]!, B.list[s[1]]!];
    for (const t of (yield* treeOf(x)).near(yield* treeOf(y), reach)) {
      if (!t || !(++work & 127)) yield;
      if (t) triGap(x.P, t[0] * 9, corner(x.N, t[0] * 3), y.P, t[1] * 9, corner(y.N, t[1] * 3), best);
    }
  }
  if (best.d2) {
    const p = (yield* within(a, b)) ?? (yield* within(b, a));
    if (p) return { dist: 0, a: p, b: p };
  }
  return best.a === from ? null : { dist: Math.sqrt(best.d2), a: best.a, b: best.b };
}

/** 상자 밖에 있는 a의 꼭짓점 가운데 b에서 limit(m) 안에 있는 것이 있는지 */
export function* reaches(a: Shape, b: Shape, box: Box, limit: number): Generator<void, boolean> {
  const B = yield* soupsOf(b);
  for (const s of B.list) yield* treeOf(s);
  const [most, at] = [limit * limit, new Float64Array(6)];
  let work = 0;
  for (const { P } of (yield* soupsOf(a)).list)
    for (let o = 0; o < P.length; o += 3) {
      if (!(++work & 127)) yield;
      const p = corner(P, o);
      if ([0, 1, 2].every((k) => p[k]! >= box[k]! && p[k]! <= box[k + 3]!)) continue;
      at.set(p);
      at.set(p, 3);
      if (boxGap2(at, 0, b.box, 0) >= most) continue;
      const of = (s: Soup) => (t: number): number => pointGap2(s, t, p);
      if (B.list.some((s) => s.tree!.nearest(p, of(s), most) < most)) return true;
    }
  return false;
}

/** 점에서 삼각형까지의 거리 제곱: 길이가 없는 삼각형으로 본다 */
function pointGap2(s: Soup, t: number, p: V3): number {
  const best: Best = { d2: Infinity, a: p, b: p };
  triGap(Float64Array.of(...p, ...p, ...p), 0, [0, 0, 0], s.P, t * 9, corner(s.N, t * 3), best);
  return best.d2;
}
