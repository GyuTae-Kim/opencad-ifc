/**
 * 돌린 단면의 셈(55차, 순수 — DOM·GL 없음): 돌려 앉힌 건물의 방향 찾기와, Z 둘레로 돌린 틀의 좌표.
 *
 * - 각: 위에서 보아 모형 X축에서 시계 반대 방향으로 잰 도(°). 돌리는 가운데는 장면 원점이라, 틀의 좌표는 장면 좌표를 거꾸로 돌린 값이다.
 *   90°의 배수는 cos·sin을 0과 ±1로 딱 맞춘다(돌리지 않은 것과 비트까지 같은 평면이 된다).
 * - 형상에서 찾는 방향(wayOf): 면마다 법선의 수평 성분이 가리키는 쪽을 90°로 접어(벽의 앞뒤와 마구리가 한 방향이 된다) 넓이만큼 센다. 기운 지붕면은 기운 쪽이 그 방향이다.
 *   한 방향(±0.1°)에 80%가 모일 때만 그 방향이라고 하고, 아니면 null이다. 둥근 기둥이나 동마다 방향이 다른 모형은 답하지 않는다.
 * - 격자에서 찾는 방향(gridWays): 곧은 축의 방향을 같은 꼴로 접어 서로 다른 것만, 축이 긴 것부터.
 * - 자동으로 찾은 각은 (−45°, 45°]로 적는다: 상자의 X가 모형 X에 가까운 쪽이 된다. 사람이 넣은 각은 그대로 둔다.
 */
import type { GridLines } from '../contracts';
import type { CutMesh } from './plancut';
import { boxPlanes, type Box6, type PlaneSpec } from './section';

export type P3 = [number, number, number];

/** 각의 cos·sin(90°의 배수는 0과 ±1 그대로) */
export function cosSin(deg: number): readonly [number, number] {
  const q = deg / 90;
  if (Number.isInteger(q)) return ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const)[((q % 4) + 4) % 4]!;
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r)];
}

/** 틀의 좌표 → 장면 좌표 */
export function fromTurn(p: readonly number[], deg: number): P3 {
  const [c, s] = cosSin(deg);
  return [c * p[0]! - s * p[1]!, s * p[0]! + c * p[1]!, p[2]!];
}

/** 장면 좌표 → 틀의 좌표 */
export const intoTurn = (p: readonly number[], deg: number): P3 => fromTurn(p, -deg);

/** (−180°, 180°]로 */
export function wrapDeg(deg: number): number {
  const d = deg % 360;
  return d > 180 ? d - 360 : d <= -180 ? d + 360 : d;
}

/** 90°로 접은 각을 (−45°, 45°]로 */
export function foldDeg(deg: number): number {
  const d = ((deg % 90) + 90) % 90;
  return d > 45 ? d - 90 : d;
}

/** 90°로 접었을 때 두 각의 차이(0~45) */
const apart = (a: number, b: number): number => Math.abs(foldDeg(a - b));

/** 각의 글(소수 둘째 자리까지, 그보다 작은 각은 한 자리만) */
export function degText(deg: number): string {
  return String(Number(deg.toFixed(2)) || Number(deg.toPrecision(1)) || 0);
}

/** 틀 좌표의 상자 b를 deg만큼 돌린 여섯 평면(boxPlanes와 같은 차례·id) */
export function turnedPlanes(b: Box6, deg: number): PlaneSpec[] {
  return boxPlanes(b).map((p, i) => (i < 4 ? { ...p, normal: fromTurn(p.normal, deg).map((v) => v + 0) as P3 } : p));
}

/** 이 방향으로 돌려 봐야 0.1 mm도 달라지지 않으면 0(돌리지 않은 것으로 센다). size: 둘레의 크기(m) */
export const settle = (deg: number, size: number): number => (Math.abs(Math.sin((deg * Math.PI) / 180)) * size < 1e-4 && Math.abs(deg) < 1 ? 0 : deg);

/** 그물의 점을 장면 좌표로 옮기는 셈(세계 = matrix · (origin + position)) */
function placed(m: CutMesh): (i: number, out: number[]) => void {
  const { positions: P, matrix: M, origin } = m;
  const [ox, oy, oz] = [origin?.[0] ?? 0, origin?.[1] ?? 0, origin?.[2] ?? 0];
  return (i, out) => {
    const x = P[i]! + ox, y = P[i + 1]! + oy, z = P[i + 2]! + oz;
    for (let k = 0; k < 3; k++) out[k] = M ? M[k]! * x + M[4 + k]! * y + M[8 + k]! * z + M[12 + k]! : k ? (k === 1 ? y : z) : x;
  };
}

/** 그물들을 감싸는, deg만큼 돌린 틀의 상자(형상이 없으면 null) */
export function boundsIn(meshes: Iterable<CutMesh>, deg: number): Box6 | null {
  const b: Box6 = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const [c, s] = cosSin(deg);
  const p = [0, 0, 0];
  for (const m of meshes) {
    const at = placed(m);
    for (let i = 0; i + 2 < m.positions.length; i += 3) {
      at(i, p);
      const x = c * p[0]! + s * p[1]!, y = c * p[1]! - s * p[0]!, z = p[2]!;
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (z < b[2]) b[2] = z;
      if (x > b[3]) b[3] = x;
      if (y > b[4]) b[4] = y;
      if (z > b[5]) b[5] = z;
    }
  }
  return b[0] <= b[3] ? b : null;
}

/** 방향을 세는 칸(0.01°)과 한 방향으로 보는 폭(±10칸 = 0.1°), 모여야 하는 몫 */
const BINS = 9000;
const REACH = 10;
const SHARE = 0.8;

/** 그물들의 면이 모인 방향(맨 위 주석). 하나로 모이지 않으면 null */
export function wayOf(meshes: Iterable<CutMesh>): number | null {
  const weight = new Float64Array(BINS), lean = new Float64Array(BINS);
  let all = 0;
  const [a, b, c] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]] as [number[], number[], number[]];
  for (const m of meshes) {
    const at = placed(m);
    const I = m.indices;
    const n = I ? I.length : m.positions.length / 3;
    for (let t = 0; t + 2 < n; t += 3) {
      at((I ? I[t]! : t) * 3, a);
      at((I ? I[t + 1]! : t + 1) * 3, b);
      at((I ? I[t + 2]! : t + 2) * 3, c);
      const px = b[0]! - a[0]!, py = b[1]! - a[1]!, pz = b[2]! - a[2]!;
      const qx = c[0]! - a[0]!, qy = c[1]! - a[1]!, qz = c[2]! - a[2]!;
      const x = py * qz - pz * qy, y = pz * qx - px * qz;
      const w = Math.hypot(x, y);
      if (!(w > 0) || w === Infinity) continue;
      const deg = (((Math.atan2(y, x) * 180) / Math.PI) % 90 + 90) % 90;
      const k = Math.min(BINS - 1, Math.floor(deg * 100));
      weight[k]! += w;
      lean[k]! += w * (deg * 100 - k);
      all += w;
    }
  }
  if (!all) return null;
  /** 칸 k 둘레의 몫과 그 가운데(칸) */
  const around = (k: number): [number, number] => {
    let w = 0, s = 0;
    for (let i = -REACH; i <= REACH; i++) {
      const j = (k + i + BINS) % BINS;
      w += weight[j]!;
      s += weight[j]! * i + lean[j]!;
    }
    return [w, k + s / w];
  };
  let most = 0, best = 0;
  let sum = 0;
  for (let i = -REACH; i <= REACH; i++) sum += weight[(i + BINS) % BINS]!;
  for (let k = 0; k < BINS; k++) {
    if (sum > most) [most, best] = [sum, k];
    sum += weight[(k + REACH + 1) % BINS]! - weight[(k - REACH + BINS) % BINS]!;
  }
  const middle = around(best)[1];
  const [share, at] = around(((Math.floor(middle) % BINS) + BINS) % BINS);
  return share >= all * SHARE ? foldDeg(at / 100) : null;
}

/** 격자의 곧은 축들이 놓인 서로 다른 방향(축의 길이 합이 긴 것부터) */
export function gridWays(grids: readonly GridLines[]): number[] {
  const ways: { deg: number; long: number }[] = [];
  for (const g of grids)
    for (const { points: p } of g.axes) {
      const n = p.length;
      const dx = p[n - 3]! - p[0]!, dy = p[n - 2]! - p[1]!;
      const long = Math.hypot(dx, dy);
      if (!(long > 1e-3)) continue;
      // 굽은 축은 방향이 없다
      let straight = true;
      for (let i = 3; i + 3 < n; i += 3) straight &&= Math.abs((p[i]! - p[0]!) * dy - (p[i + 1]! - p[1]!) * dx) < 1e-3 * long;
      if (!straight) continue;
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const same = ways.find((w) => apart(w.deg, deg) < 0.05);
      if (!same) ways.push({ deg: foldDeg(deg), long });
      else {
        same.long += long;
        same.deg = foldDeg(same.deg + (foldDeg(deg - same.deg) * long) / same.long);
      }
    }
  return ways.sort((x, y) => y.long - x.long).map((w) => w.deg);
}

/** 면의 법선이 가리키는 수평 방향. 수평인 면이면 null */
export function faceWay(normal: readonly number[]): number | null {
  return Math.hypot(normal[0]!, normal[1]!) > 1e-3 ? foldDeg((Math.atan2(normal[1]!, normal[0]!) * 180) / Math.PI) : null;
}

/** 단위 법선. 축에 거의 나란하면(50 m에서 0.1 mm) 그 축으로 */
export function squareNormal(n: readonly number[]): P3 {
  const l = Math.hypot(n[0]!, n[1]!, n[2]!);
  const u = n.map((v) => (Math.abs(v / l) < 2e-6 ? 0 : v / l));
  const k = Math.hypot(u[0]!, u[1]!, u[2]!);
  return [u[0]! / k, u[1]! / k, u[2]! / k];
}

/** 어긋남을 이만큼까지 한 방향으로 본다(100 m에서 1 mm — 다른 프로그램이 소수 여섯 자리로 적은 법선) */
const SLACK = 1e-5;

/**
 * 여섯 평면이 Z 둘레로 돌린 상자면 그 상자와 각(38차의 축에 맞춘 상자까지). 차례는 상관없다.
 * boxPlanes의 차례로 적혀 있으면 적힌 그대로의 각을, 아니면 (−45°, 45°]의 각을 돌려준다
 */
export function boxFrom(planes: readonly { normal: readonly number[]; offset: number }[]): { box: Box6; turn: number } | null {
  if (planes.length !== 6) return null;
  const close = (p: { normal: readonly number[] }, n: readonly number[]): boolean => n.every((v, i) => Math.abs(v - p.normal[i]!) < SLACK);
  const side = planes.find((p) => Math.abs(p.normal[2]!) < SLACK);
  if (!side) return null;
  const angle = (Math.atan2(side.normal[1]!, side.normal[0]!) * 180) / Math.PI;
  const own = turnedPlanes([0, 0, 0, 0, 0, 0], angle).every((w, i) => close(planes[i]!, w.normal));
  // 적힌 법선과 SLACK 안에서 맞을 만큼만 축에 맞춘다
  const size = Math.max(100, ...planes.map((p) => Math.abs(p.offset)));
  const quarter = Math.round(angle / 90) * 90;
  const turn = settle(own ? (settle(angle - quarter, size) ? angle : wrapDeg(quarter)) : foldDeg(angle), size);
  const at = turnedPlanes([0, 0, 0, 0, 0, 0], turn).map((w) => planes.filter((p) => close(p, w.normal)));
  if (at.some((list) => list.length !== 1)) return null;
  const [x1, x0, y1, y0, z1, z0] = at.map((list) => list[0]!.offset) as Box6;
  return -x0 < x1 && -y0 < y1 && -z0 < z1 ? { box: [0 - x0, 0 - y0, 0 - z0, x1, y1, z1], turn } : null;
}
