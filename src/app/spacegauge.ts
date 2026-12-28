/**
 * 설비와 기구 앞에 비워 둘 자리(121차)를 재는 셈(순수 — DOM 없음): 기구의 네 옆과 앞, 비워 둘 상자에 들어온 것. 모으는 것은 spacejobs.ts, 넣은 규칙은 spacebook.ts, 표와 그림은 spacesheet.ts. 좌표는 장면의 m.
 *
 * - 옆: 배치의 가로 두 축이 이루는 상자다. 형상이 그 축에서 돌아가 있으면(가장 작은 네모보다 5% 넘게 큰 상자) 가장 작은 네모의 축을 쓴다. 옆의 면은 손잡이까지 든 가장 바깥이다
 * - 벽에 붙은 옆: 그 면의 점들(가로 다섯 · 세로 셋) 가운데 반 넘게에서, 면의 앞 50 mm 안에 벽이 있거나 면이 벽 속이다
 * - 앞을 아는 법: ① 배치 축 — 사용자가 축을 골랐으면 그 축, 고르지 않았으면 같은 형식의 다른 것들이 벽에 붙은 꼴에서 배운 쪽(모두 같을 때만) ② 벽의 반대쪽 — 한쪽만 붙었으면 그 맞은쪽, 세 쪽이 붙었으면 남은 쪽 ③ 사용자가 고른 것이 가장 앞선다.
 *   ①과 ②가 다르면 말한다: ①이 벽에 붙은 쪽이면 ②를, 아니면 ①을 쓴다. 둘 다 모르면(떨어져 섰거나 귀에 놓임) 앞을 모른다고 하고 보지 않는다
 * - 들어온 것: 삼각형을 비워 둘 상자로 잘라, 남은 조각에서 기구에 가장 가까운 데까지가 남은 깊이다. 면이 상자를 지나지 않아도 상자의 가운데가 닫힌 입체의 속이면 다 막힌 것이다
 * - 결정(2026-12-28): 50 mm · 5% · 상자의 겉 0.2 mm를 보지 않는 것은 스스로 정했다
 * - 일의 양: 기구마다 그 둘레의 삼각형의 수
 */
import { insideAt } from './surround';

export type P2 = [number, number];
export type P3 = [number, number, number];
/** 벽에 붙었다고 보는 거리(m) */
export const TOUCH = 0.05;
/** 상자의 겉에서 이만큼은 보지 않는다: 맞닿은 것은 들어온 것이 아니다 */
export const SKIN = 2e-4;
/** 벽의 면과 이만큼까지 맞춘 기구의 면은 벽에 묻힌 것이 아니다 */
const FLUSH = 1e-3;

/** 기구의 옆 하나: 밖을 보는 방향과 가장 바깥의 자리(그 방향으로), 가로의 방향과 범위 */
export interface SpaceFace {
  d: P2;
  at: number;
  u: P2;
  from: number;
  to: number;
}
/** 기구의 네 옆: 첫째는 틀의 +x에 가장 가까운 쪽이고, 그다음은 틀의 +y로 돈다 */
export interface SpaceBody {
  faces: SpaceFace[];
  lo: number;
  hi: number;
  /** 형상이 틀의 축에서 돌아가 있다 */
  askew: boolean;
}
const dot2 = (a: Readonly<P2>, x: number, y: number): number => a[0] * x + a[1] * y;

function spanOf(points: readonly Float64Array[], d: Readonly<P2>): [number, number] {
  let [lo, hi] = [Infinity, -Infinity];
  for (const P of points) for (let i = 0; i + 2 < P.length; i += 3) ((v) => ((lo = Math.min(lo, v)), (hi = Math.max(hi, v))))(dot2(d, P[i]!, P[i + 1]!));
  return [lo, hi];
}
/** 볼록한 둘레의 변마다 돌려 본 가장 작은 네모의 한 축 */
function tightest(points: readonly Float64Array[]): { d: P2; area: number } | null {
  const list: P2[] = points.flatMap((P) => Array.from({ length: P.length / 3 }, (_, i): P2 => [P[i * 3]!, P[i * 3 + 1]!])).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (l: readonly P2[]): P2[] => {
    const out: P2[] = [];
    for (const p of l) {
      while (out.length > 1 && ((a, b) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 1e-9)(out[out.length - 2]!, out[out.length - 1]!)) out.pop();
      out.push(p);
    }
    return (out.pop(), out);
  };
  const ring = list.length ? [...half(list), ...half([...list].reverse())] : [];
  let best: { d: P2; area: number } | null = null;
  const flat = [Float64Array.from(ring.flatMap((p) => [p[0], p[1], 0]))];
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const d: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const [p, q] = [spanOf(flat, d), spanOf(flat, [0 - d[1], d[0]])];
    const area = (p[1] - p[0]) * (q[1] - q[0]);
    if (!best || area < best.area) best = { d, area };
  }
  return best;
}
/** 기구의 네 옆. x와 y는 틀의 가로 두 축(평면의 단위 벡터 — 거울이면 y가 시계 방향이다). 없으면 형상의 가장 작은 네모로 정한다 */
export function bodyOf(points: readonly Float64Array[], frame: { x: P2; y: P2 } | null): SpaceBody | null {
  const tight = tightest(points);
  if (!tight) return null;
  let [lo, hi] = [Infinity, -Infinity];
  for (const P of points) for (let i = 2; i < P.length; i += 3) (lo = Math.min(lo, P[i]!)), (hi = Math.max(hi, P[i]!));
  const box = (d: P2): number => ((p, q) => (p[1] - p[0]) * (q[1] - q[0]))(spanOf(points, d), spanOf(points, [0 - d[1], d[0]]));
  const hand = frame ? Math.sign(frame.x[0] * frame.y[1] - frame.x[1] * frame.y[0]) || 1 : 1;
  const askew = !!frame && box(frame.x) > 1.05 * tight.area + 1e-9;
  // 틀의 +x에 가장 가까운 쪽부터
  const want = frame?.x ?? [1, 0];
  const base = frame && !askew ? frame.x : [0, 1, 2, 3].map((k): P2 => ((c, s) => [tight.d[0] * c - tight.d[1] * s, tight.d[0] * s + tight.d[1] * c])([1, 0, -1, 0][k]!, [0, 1, 0, -1][k]!)).reduce((m, d) => (dot2(d, ...want) > dot2(m, ...want) + 1e-9 ? d : m));
  const faces = [0, 1, 2, 3].map((k): SpaceFace => {
    const [c, s] = [[1, 0, -1, 0][k]!, [0, 1, 0, -1][k]! * hand];
    const d: P2 = [base[0] * c - base[1] * s, base[0] * s + base[1] * c];
    const u: P2 = [0 - d[1], d[0]];
    const [from, to] = spanOf(points, u);
    return { d, at: spanOf(points, d)[1], u, from, to };
  });
  return { faces, lo, hi, askew };
}

/** 점에서 방향으로 그은 줄이 삼각형들과 만나는 자리들(가까운 것부터 — 뒤쪽은 음수) */
function hitsAlong(P: Float64Array, o: Readonly<P3>, d: Readonly<P3>): number[] {
  const out: number[] = [];
  for (let i = 0; i + 8 < P.length; i += 9) {
    const [ux, uy, uz, vx, vy, vz] = [P[i + 3]! - P[i]!, P[i + 4]! - P[i + 1]!, P[i + 5]! - P[i + 2]!, P[i + 6]! - P[i]!, P[i + 7]! - P[i + 1]!, P[i + 8]! - P[i + 2]!];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const det = 0 - (d[0] * nx + d[1] * ny + d[2] * nz);
    if (Math.abs(det) < 1e-12) continue;
    const [wx, wy, wz] = [o[0] - P[i]!, o[1] - P[i + 1]!, o[2] - P[i + 2]!];
    const [ex, ey, ez] = [wy * d[2] - wz * d[1], wz * d[0] - wx * d[2], wx * d[1] - wy * d[0]];
    const [y, z] = [(vx * ex + vy * ey + vz * ez) / det, 0 - (ux * ex + uy * ey + uz * ez) / det];
    if (y >= 0 && z >= 0 && y + z <= 1) out.push((wx * nx + wy * ny + wz * nz) / det);
  }
  out.sort((a, b) => a - b);
  return out.filter((t, i) => !i || t - out[i - 1]! > 1e-6);
}
/** 벽에 붙은 옆들. walls는 둘레의 벽마다의 삼각형들 */
export const touchedOf = (body: SpaceBody, walls: readonly Float64Array[]): boolean[] => body.faces.map((f) => 2 * spotsOn(body, f).filter((p) => walls.some((P) => meetsAt(P, p, f.d))).length > SPOTS);
/** 그 벽에 한 점이라도 닿았거나 묻혔는지: 기구가 붙은 벽이다 */
export const leansOn = (body: SpaceBody, P: Float64Array): boolean => body.faces.some((f) => spotsOn(body, f).some((p) => meetsAt(P, p, f.d)));
const SPOTS = 15;
/** 옆의 면에서 볼 점들. 삼각형의 변에 꼭 놓이지 않게 조금 비킨다 */
const spotsOn = ({ lo, hi }: SpaceBody, { d, at, u, from, to }: SpaceFace): P3[] => [0.2, 0.5, 0.8].flatMap((h) => [0.1, 0.3, 0.5, 0.7, 0.9].map((w): P3 => ((s) => [d[0] * at + u[0] * s, d[1] * at + u[1] * s, lo + (hi - lo) * (h + 2.7e-4)])(from + (to - from) * (w + 3.1e-4))));
function meetsAt(P: Float64Array, p: Readonly<P3>, d: Readonly<P2>): boolean {
  const l = hitsAlong(P, p, [d[0], d[1], 0]);
  // 벽의 몸이 면의 바로 앞에 있어야 한다: 벽과 앞면을 맞춘 묻힌 기구의 앞은 붙은 것이 아니다. 닫히지 않은 벽은 면만 본다
  if (l.length % 2) return l.some((t) => t >= 0 - FLUSH && t <= TOUCH);
  for (let i = 0; i < l.length; i += 2) if (l[i + 1]! > FLUSH && l[i]! <= TOUCH) return true;
  return false;
}

/** 앞을 안 법: 사용자가 고름 · 배치 축과 벽이 같음 · 배치 축 · 벽의 반대쪽 */
export type FrontBy = 'picked' | 'both' | 'axis' | 'wall';
export interface FrontKnown {
  /** faces의 차례. 모르면 -1 */
  side: number;
  by?: FrontBy;
  /** 배치 축과 벽이 다른 쪽을 말했다 */
  odd?: true;
}
/** 벽에 붙은 꼴만으로 안 앞. 모르면 -1 */
export function byWall(touched: readonly boolean[]): number {
  const n = touched.filter(Boolean).length;
  if (n === 1) return (touched.indexOf(true) + 2) % 4;
  return n === 3 ? touched.indexOf(false) : -1;
}
export function frontOf(touched: readonly boolean[], axis: number, picked: number): FrontKnown {
  if (picked >= 0) return { side: picked, by: 'picked' };
  const wall = byWall(touched);
  if (axis < 0) return wall < 0 ? { side: -1 } : { side: wall, by: 'wall' };
  if (wall < 0) return { side: axis, by: 'axis' };
  if (wall === axis) return { side: axis, by: 'both' };
  return touched[axis] ? { side: wall, by: 'wall', odd: true } : { side: axis, by: 'axis', odd: true };
}
/** 방향에 가장 가까운 옆. 5°보다 비스듬하면 -1 */
export const faceNear = (faces: readonly SpaceFace[], d: Readonly<P2>): number => faces.findIndex((f) => dot2(f.d, d[0], d[1]) > 0.9962);

/** 비워 둘 상자: o에서 d로 deep만큼, 그에 곧은 두 방향으로 ±hu와 ±hv */
export interface SpaceZone {
  o: P3;
  d: P3;
  u: P3;
  v: P3;
  deep: number;
  hu: number;
  hv: number;
}
/** 옆의 앞에 비워 둘 상자. wide가 없으면 기구의 폭이고, z는 높이의 범위다 */
export const zoneAt = ({ d, at, u, from, to }: SpaceFace, deep: number, wide: number | undefined, [z0, z1]: readonly [number, number]): SpaceZone => {
  const mid = (from + to) / 2;
  return { o: [d[0] * at + u[0] * mid, d[1] * at + u[1] * mid, (z0 + z1) / 2], d: [d[0], d[1], 0], u: [u[0], u[1], 0], v: [0, 0, 1], deep, hu: (wide ?? to - from) / 2, hv: (z1 - z0) / 2 };
};
/** 위나 아래에 비워 둘 상자. 앞을 몰라도 된다 */
export const zoneOver = ({ faces, lo, hi }: SpaceBody, up: boolean, deep: number, wide: number | undefined): SpaceZone => {
  const [a, b] = [faces[0]!, faces[1]!];
  const [x, y] = [(a.from + a.to) / 2, (b.from + b.to) / 2];
  return { o: [a.u[0] * x + b.u[0] * y, a.u[1] * x + b.u[1] * y, up ? hi : lo], d: [0, 0, up ? 1 : -1], u: [a.u[0], a.u[1], 0], v: [b.u[0], b.u[1], 0], deep, hu: (wide ?? a.to - a.from) / 2, hv: (wide ?? b.to - b.from) / 2 };
};
/** 상자의 여덟 귀(앞 네 귀가 기구의 면에 있다) */
export const cornersOf = ({ o, d, u, v, deep, hu, hv }: SpaceZone): P3[] => [0, deep].flatMap((a) => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([p, q]): P3 => [0, 1, 2].map((k) => o[k]! + d[k]! * a + u[k]! * p * hu + v[k]! * q * hv) as P3));
/** 상자를 둘러싼 축에 나란한 상자 */
export const boundsOf = (z: SpaceZone): [number, number, number, number, number, number] => ((c) => [Math.min, Math.max].flatMap((f) => [0, 1, 2].map((k) => c.reduce((m, p) => f(m, p[k]!), c[0]![k]!))) as [number, number, number, number, number, number])(cornersOf(z));

/** 상자에 든 조각에서 기구의 면에 가장 가까운 데까지와 그 자리. 들지 않았으면 null. 상자의 가로 가운데 토막만 볼 수 있다(side — 가로의 두 끝, m) */
export function nearest(P: Float64Array, z: SpaceZone, side: readonly [number, number] = [0 - z.hu, z.hu], from = 0): { deep: number; at: P3 } | null {
  const lim: readonly (readonly [number, number])[] = [[from + SKIN, z.deep - SKIN], [side[0] + SKIN, side[1] - SKIN], [SKIN - z.hv, z.hv - SKIN]];
  if (lim.some(([a, b]) => !(a < b))) return null;
  let best: number[] | null = null;
  for (let i = 0; i + 8 < P.length; i += 9) {
    let poly = [0, 3, 6].map((o) => ((x, y, w) => [z.d, z.u, z.v].map((a) => a[0] * x + a[1] * y + a[2] * w))(P[i + o]! - z.o[0], P[i + o + 1]! - z.o[1], P[i + o + 2]! - z.o[2]));
    if (lim.some(([a, b], k) => poly.every((p) => p[k]! < a) || poly.every((p) => p[k]! > b))) continue;
    for (const [k, [a, b]] of lim.entries()) for (const [edge, sign] of [[a, 1], [b, -1]] as const) {
      const out: number[][] = [];
      poly.forEach((p, n) => {
        const q = poly[(n + 1) % poly.length]!;
        const [s, t] = [(p[k]! - edge) * sign, (q[k]! - edge) * sign];
        if (s >= 0) out.push(p);
        if (s >= 0 !== t >= 0) out.push(p.map((v, j) => v + ((q[j]! - v) * s) / (s - t)));
      });
      poly = out;
      if (!poly.length) break;
    }
    for (const p of poly) if (!best || p[0]! < best[0]!) best = p;
  }
  const spot = (a: number, b: number, c: number): P3 => [0, 1, 2].map((k) => z.o[k]! + z.d[k]! * a + z.u[k]! * b + z.v[k]! * c) as P3;
  // 기구에 닿은 것은 겉을 뺀 자리에서 시작한다: 0으로
  if (best && best[0]! <= from + 1.5 * SKIN) return { deep: from, at: spot(from, best[1]!, best[2]!) };
  // 기구 쪽의 면을 지나는 삼각형이 없으면 그 면은 온통 입체의 속이거나 온통 밖이다
  const face = spot(from + 1.5 * SKIN, (side[0] + side[1]) / 2 + 1.7e-4, 1.1e-4);
  if (insideAt(P, ...face)) return { deep: from, at: face };
  return best && { deep: best[0]!, at: spot(best[0]!, best[1]!, best[2]!) };
}

/** 평면의 볼록한 두 고리가 겹친 고리(반시계). 겹치지 않으면 빈 줄 */
export function meetOf(a: readonly P2[], b: readonly P2[]): P2[] {
  const round = (l: readonly P2[]): P2[] => (l.reduce((s, p, i) => ((q) => s + p[0] * q[1] - q[0] * p[1])(l[(i + 1) % l.length]!), 0) < 0 ? [...l].reverse() : [...l]);
  let poly = round(a);
  const by = round(b);
  for (const [i, p] of by.entries()) {
    const q = by[(i + 1) % by.length]!;
    const side = (x: P2): number => (q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0]);
    const out: P2[] = [];
    poly.forEach((x, n) => {
      const y = poly[(n + 1) % poly.length]!;
      const [s, t] = [side(x), side(y)];
      if (s >= 0) out.push(x);
      if (s >= 0 !== t >= 0) out.push([x[0] + ((y[0] - x[0]) * s) / (s - t), x[1] + ((y[1] - x[1]) * s) / (s - t)]);
    });
    poly = out;
    if (!poly.length) return [];
  }
  return poly;
}
/** 겹친 고리의 넓이 */
export const sizeOf = (l: readonly P2[]): number => Math.abs(l.reduce((s, p, i) => ((q) => s + p[0] * q[1] - q[0] * p[1])(l[(i + 1) % l.length]!), 0)) / 2;
