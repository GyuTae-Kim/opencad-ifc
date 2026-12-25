/**
 * 겹친 파일의 자리 맞추기(44차)의 셈(순수, DOM 없음). 보기에서만 옮기고 수직축으로 돌린다 — 화면은 alignview.ts, 얹는 일은 overlay.ts.
 *
 * - 좌표는 둘이다: 겹친 파일의 장면 좌표 x(그 파일의 원점 shift를 뺀 m)와 첫 모형의 장면 좌표 X. 옮기지 않으면 X = x + d(두 원점의 차이)이고,
 *   자세를 주면 X = R(x + d − c) + c + t다(R은 수직축으로 turn만큼, c는 도는 중심, t는 옮김). 앞뒤가 뒤집히거나 크기가 바뀌는 일은 없다
 * - 셈은 모두 float64다. 측량 좌표(수천 km)의 원점 둘레로 돌려도 곱하는 수가 1e7 m 안이라 끝자리가 1e-9 m이고, 그물의 점(float32)은 건드리지 않고 행렬에만 넣는다
 * - 90°의 배수는 cos·sin을 0과 ±1로 적는다. Math.cos(π/2)는 6e-17이라 상자가 그만큼 비뚤어진다
 * - 돌린 요소의 상자는 꼭짓점을 옮겨 다시 잰다. 상자를 돌려 감싸면 45°에서 넓이가 두 배가 되어 간섭 찾기의 「같은 자리」와 섹션 박스가 어긋난다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ModelIndexData } from '../contracts';

export type P3 = [number, number, number];
export type Box = [number, number, number, number, number, number];

/** 자세: 옮김(m), 돌림(도, 위에서 보아 시계 반대), 도는 중심이 파일의 원점(0, 0, 0)인지(아니면 그 파일의 가운데) */
export interface Pose {
  move: P3;
  turn: number;
  origin: boolean;
}

/** 그 파일의 자리에서 정해지는 값(첫 모형의 장면 좌표): 두 원점의 차이, 파일에 적힌 자리에서의 가운데, 모형 좌표의 원점 */
export interface Seat {
  d: P3;
  mid: P3;
  zero: P3;
}

/** X = R x + at */
export interface Frame {
  c: number;
  s: number;
  at: P3;
}

const spin = (turn: number): [number, number] => {
  const q = turn / 90;
  if (!Number.isInteger(q)) return [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return [[1, 0], [0, 1], [-1, 0], [0, -1]][((q % 4) + 4) % 4] as [number, number];
};
const turned = (c: number, s: number, p: readonly number[]): P3 => [c * p[0]! - s * p[1]!, s * p[0]! + c * p[1]!, p[2]!];

export function frameOf(pose: Pose | null, seat: Seat): Frame {
  const { d, mid, zero } = seat;
  if (!pose) return { c: 1, s: 0, at: d };
  const [c, s] = spin(pose.turn);
  const t = pose.move;
  // 돌리지 않으면 중심을 뺐다 더하지 않는다(그대로인 자리가 끝자리까지 그대로다)
  if (c === 1 && !s) return { c, s, at: [d[0] + t[0], d[1] + t[1], d[2] + t[2]] };
  const o = pose.origin ? zero : mid;
  const r = turned(c, s, [d[0] - o[0], d[1] - o[1], d[2] - o[2]]);
  return { c, s, at: [r[0] + o[0] + t[0], r[1] + o[1] + t[1], r[2] + o[2] + t[2]] };
}

export const into = (f: Frame, p: readonly number[]): P3 => {
  const r = turned(f.c, f.s, p);
  return [r[0] + f.at[0], r[1] + f.at[1], r[2] + f.at[2]];
};
/** into의 거꾸로 */
export const back = (f: Frame, p: readonly number[]): P3 => turned(f.c, -f.s, [p[0]! - f.at[0], p[1]! - f.at[1], p[2]! - f.at[2]]);

/** 그물을 그 자리에 놓는 원점이나 행렬. 돌리지 않으면 원점(행렬이 있으면 행렬의 이동)에만 더한다 */
export function seated(m: Pick<Mesh3d, 'origin' | 'matrix'>, f: Frame): Partial<Mesh3d> {
  if (f.c === 1 && !f.s) {
    if (!f.at.some(Boolean)) return {};
    if (!m.matrix) return { origin: (m.origin ?? [0, 0, 0]).map((v, k) => v + f.at[k]!) as P3 };
    const t = Float64Array.from(m.matrix);
    for (let k = 0; k < 3; k++) t[12 + k]! += f.at[k]!;
    return { matrix: t };
  }
  const { c, s, at } = f;
  if (!m.matrix) return { matrix: Float64Array.of(c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, at[0], at[1], at[2], 1) };
  const t = Float64Array.from(m.matrix);
  for (let k = 0; k < 16; k += 4) {
    const [x, y] = [t[k]!, t[k + 1]!];
    t[k] = c * x - s * y;
    t[k + 1] = s * x + c * y;
  }
  for (let k = 0; k < 3; k++) t[12 + k]! += at[k]!;
  return { matrix: t };
}

/** 상자를 그 자리로. 90°의 배수로 돌린 상자는 축에 나란하므로 그대로 옮기고, 비스듬하면 그 요소의 (옮긴) 그물에서 다시 잰다 */
export function seatedBox(b: ArrayLike<number>, f: Frame, meshes: () => readonly Mesh3d[]): Box {
  if (f.c && f.s) return tight(meshes());
  const [p, q] = [into(f, [b[0]!, b[1]!, b[2]!]), into(f, [b[3]!, b[4]!, b[5]!])];
  return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), p[2], Math.max(p[0], q[0]), Math.max(p[1], q[1]), q[2]];
}

/** 행렬이 있는 그물들의 점을 감싸는 상자 */
function tight(meshes: readonly Mesh3d[]): Box {
  const b: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const { positions: p, matrix, origin } of meshes) {
    const [m, o] = [matrix!, origin ?? [0, 0, 0]];
    for (let i = 0; i + 2 < p.length; i += 3) {
      const [x, y, z] = [p[i]! + o[0]!, p[i + 1]! + o[1]!, p[i + 2]! + o[2]!];
      for (let k = 0; k < 3; k++) {
        const v = m[k]! * x + m[k + 4]! * y + m[k + 8]! * z + m[k + 12]!;
        if (v < b[k]!) b[k] = v;
        if (v > b[k + 3]!) b[k + 3] = v;
      }
    }
  }
  return b;
}

// ───────────────────────── 층 짝짓기 ─────────────────────────

/** 층의 바닥 높이가 이만큼(m) 안이면 같은 층으로 본다: 건축의 마감면과 구조의 슬래브 윗면은 마감·이중 바닥만큼 다르다(44차에 정한 값) */
const LEVEL_SLACK = 0.5;
/** 높이(모형 z, m) at의 층이 첫 모형의 층(높이 z)과 같은 층인지. floors는 첫 모형의 층 높이들 — 더 가까운 층이 따로 있으면 아니다 */
export const sameLevel = (floors: readonly number[], z: number, at: number): boolean => Math.abs(at - z) <= LEVEL_SLACK && !floors.some((f) => Math.abs(at - f) < Math.abs(at - z) - 1e-3);

// ───────────────────────── 점으로 맞추기 ─────────────────────────

/**
 * 두 점의 사이가 두 파일에서 이만큼(m)보다 다르면 같은 점이 아닌 것으로 보고 맞추지 않는다. 저장할 때 좌표를 mm로 반올림한 두 파일이면 점마다 √3/2 mm,
 * 두 점의 차이는 두 파일을 더해 3.5 mm까지 벌어질 수 있어, 그보다 조금 큰 값으로 정했다(44차)
 */
export const POINT_SLACK = 0.005;
/** 두 점이 평면에서 이보다(m) 가까우면 돌릴 각을 정하지 않는다 */
export const POINT_LEAST = 0.05;
/** 두 점이 가리키는 방향이 지금 각이나 90°의 배수에서 옆으로 이만큼(m)과 이 각(도) 안이면 반올림으로 보고 그 각으로 맞춘다 */
const SNAP_SIDE = 0.003;
const SNAP_TURN = 0.1;

export interface Fit {
  pose: Pose;
  /** 맞춘 뒤에도 남은 어긋남(m). 견줄 것이 없으면 0 */
  left: number;
}
/** 맞추지 못한 까닭: 두 점이 평면에서 너무 가깝다(어느 쪽인지), 두 점의 사이가 다르다. [수평, 높이 차](m) */
export type Misfit = { why: 'short' | 'apart'; own: [number, number]; to: [number, number] };

const gap = (p: P3, q: P3): [number, number] => [Math.hypot(q[0] - p[0], q[1] - p[1]), q[2] - p[2]];

/**
 * 옮길 파일에서 찍은 점(own — 지금 자세로 보이는 자리)이 맞출 자리(to)에 오는 자세. 하나면 옮기기만 하고(각은 지금 그대로),
 * 둘이면 첫 점을 그대로 맞추고 두 점의 방향이 같아지게 돌린다. 남은 어긋남은 둘째 점에서 잰다
 */
export function fitPoints(own: readonly P3[], to: readonly P3[], now: Pose | null, seat: Seat): Fit | Misfit {
  const [p, q] = own;
  const [a, b] = to;
  if (!q || !b) {
    const t = now?.move ?? [0, 0, 0];
    return { pose: { origin: false, turn: 0, ...now, move: [t[0] + a![0] - p![0], t[1] + a![1] - p![1], t[2] + a![2] - p![2]] }, left: 0 };
  }
  const [u, v] = [gap(p!, q), gap(a!, b)];
  if (Math.hypot(u[0] - v[0], u[1] - v[1]) > POINT_SLACK) return { why: 'apart', own: u, to: v };
  if (Math.min(u[0], v[0]) < POINT_LEAST) return { why: 'short', own: u, to: v };
  const dir = (from: P3, at: P3): number => (Math.atan2(at[1] - from[1], at[0] - from[0]) * 180) / Math.PI;
  const wrap = (x: number): number => x - 360 * Math.round(x / 360);
  const old = now?.turn ?? 0;
  const exact = old + dir(a!, b) - dir(p!, q);
  const near = (x: number): boolean => {
    const off = Math.abs(wrap(exact - x));
    return off <= SNAP_TURN && Math.sin((off * Math.PI) / 180) * u[0] <= SNAP_SIDE;
  };
  const turn = wrap(near(old) ? old : near(90 * Math.round(exact / 90)) ? 90 * Math.round(exact / 90) : exact);
  // 찍은 점을 파일에 적힌 자리로 되돌려 놓고 새 각으로 다시 놓는다
  const was = frameOf(now, seat);
  const f = frameOf({ move: [0, 0, 0], turn, origin: false }, seat);
  const [x, y] = [into(f, back(was, p!)), into(f, back(was, q))];
  const move = x.map((n, k) => a![k]! - n) as P3;
  return { pose: { move, turn, origin: false }, left: Math.hypot(...y.map((n, k) => n + move[k]! - b[k]!)) };
}

// ───────────────────────── 지도 좌표로 맞추기 ─────────────────────────

type MapOf = NonNullable<ModelIndexData['map']>;

/** 지도 좌표(m) */
const onMap = (m: MapOf, p: readonly number[]): P3 => m.rows.map((r) => (r[0] * p[0]! + r[1] * p[1]! + r[2] * p[2]! + r[3]) * m.toMetre) as P3;

const corners = (b: Box): P3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [b[i & 1 ? 3 : 0]!, b[i & 2 ? 4 : 1]!, b[i & 4 ? 5 : 2]!]);

/** 두 지도 변환이 상자(첫 모형의 장면 좌표)의 꼭짓점을 놓는 자리가 가장 크게 벌어진 거리(m). f는 겹친 파일의 지금 자리 */
export function mapGap(a: MapOf, b: MapOf, f: Frame, box: Box): number {
  return corners(box).reduce((most, p) => {
    const [x, y] = [onMap(a, p), onMap(b, back(f, p))];
    return Math.max(most, Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]));
  }, 0);
}

/** 두 지도 좌표계의 이름이 다른지. 이름을 적지 않은 파일이 있으면 알 수 없으므로 다르다 하지 않는다 */
export function otherCrs(a: MapOf, b: MapOf): boolean {
  const key = (s = ''): string => s.toUpperCase().replace(/[\s_:.-]+/g, '');
  return !!key(a.crs) && !!key(b.crs) && key(a.crs) !== key(b.crs);
}

/**
 * 두 파일의 지도 좌표가 같아지는 자세. 겹친 파일의 점 x가 지도에서 놓이는 곳을 첫 모형의 변환으로 거꾸로 풀면 X = A⁻¹B x이고, 거기서 수직축 돌림과
 * 옮김만 꺼낸다. 두 파일의 배율이 다르면 크기를 바꾸지 않고 가운데를 맞춘 뒤 상자의 끝에서 벌어진 만큼을 남은 어긋남으로 준다.
 * box는 겹친 파일의 장면 좌표다. 지도 좌표계가 다르거나 변환을 거꾸로 풀 수 없으면 null
 */
export function fitMaps(a: MapOf, b: MapOf, seat: Seat, box: Box): Fit | null {
  if (otherCrs(a, b)) return null;
  const [[p, q], [r, s]] = [a.rows[0], a.rows[1]] as unknown as [[number, number], [number, number]];
  const [det, up] = [(p * s - q * r) * a.toMetre, a.rows[2][2] * a.toMetre];
  if (!(det > 0) || !(up > 0)) return null;
  const e = onMap(a, [0, 0, 0]);
  const pull = (x: readonly number[]): P3 => {
    const m = onMap(b, x);
    const [u, v] = [m[0] - e[0], m[1] - e[1]];
    return [(s * u - q * v) / det, (p * v - r * u) / det, (m[2] - e[2]) / up];
  };
  const mid = seat.mid.map((v, k) => v - seat.d[k]!) as P3;
  const at = pull(mid);
  const ahead = pull([mid[0] + 1000, mid[1], mid[2]]);
  // 끝자리 잡음이 각과 이동에 남지 않게(1e-7° · 1 µm)
  const turn = Number(((Math.atan2(ahead[1] - at[1], ahead[0] - at[0]) * 180) / Math.PI).toFixed(7)) || 0;
  const pose: Pose = { move: at.map((v, k) => Number((v - seat.mid[k]!).toFixed(6)) || 0) as P3, turn, origin: false };
  const f = frameOf(pose, seat);
  return { pose, left: corners(box).reduce((most, x) => Math.max(most, Math.hypot(...into(f, x).map((v, k) => v - pull(x)[k]!))), 0) };
}
