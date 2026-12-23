/**
 * 떨어진 짝을 볼 방향(순수, DOM 없음 — 45차): 틈의 가운데가 두 요소에 가리지 않고, 두 점을 잇는 선이 점으로 보이지 않는 쪽 가운데 보던 방향에서 덜 도는 것.
 * 벽 안쪽에 붙은 덕트를 바깥에서 보면 벽만 보인다. 나머지 요소는 옅게 그리므로 가리는 것으로 치지 않는다
 */
type V3 = [number, number, number];
export interface Aim {
  yaw: number;
  pitch: number;
}

/** 이보다 삼각형이 많은 짝은 가리는지 보지 않는다 */
export const MOST = 100_000;
/** 누르고 바로 움직이도록 반직선마다 본 삼각형을 모두 더해 여기까지만 본다(수십 ms). 넘으면 그때까지 찾은 쪽으로 간다 */
const WORK = 3_000_000;
/** 선과 이보다 나란한 쪽에서는 선이 점처럼 보인다(cos) */
const ALONG = 0.8;

const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const unit = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 각 → 대상에서 눈으로 가는 방향(코어 camera.ts와 같은 뜻) */
export const eyeOf = ({ yaw, pitch }: Aim): V3 => [Math.sin(yaw) * Math.cos(pitch), -Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)];

/** p에서 e로 나간 반직선이 삼각형에 걸리지 않는지. 1 mm 안쪽(p가 놓인 면)은 보지 않는다 */
function clear(tris: readonly Float64Array[], p: V3, e: V3): boolean {
  for (const P of tris)
    for (let o = 0; o < P.length; o += 9) {
      const [ux, uy, uz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!];
      const [vx, vy, vz] = [P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
      const [qx, qy, qz] = [e[1] * vz - e[2] * vy, e[2] * vx - e[0] * vz, e[0] * vy - e[1] * vx];
      const det = ux * qx + uy * qy + uz * qz;
      if (!det) continue;
      const [wx, wy, wz] = [p[0] - P[o]!, p[1] - P[o + 1]!, p[2] - P[o + 2]!];
      const s = (wx * qx + wy * qy + wz * qz) / det;
      if (s < 0 || s > 1) continue;
      const [rx, ry, rz] = [wy * uz - wz * uy, wz * ux - wx * uz, wx * uy - wy * ux];
      const t = (e[0] * rx + e[1] * ry + e[2] * rz) / det;
      if (t >= 0 && s + t <= 1 && (vx * rx + vy * ry + vz * rz) / det > 1e-3) return false;
    }
  return true;
}

/** a와 b는 틈의 두 끝(같으면 맞닿은 점), tris는 두 요소의 삼각형, now는 지금 보는 방향 */
export function aim(tris: readonly Float64Array[], a: V3, b: V3, now: Aim): Aim {
  const line: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const along = Math.hypot(line[0], line[1], line[2]) > 0 ? unit(line) : null;
  const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const from = eyeOf(now);
  const eyes: { e: V3; cost: number }[] = [];
  const add = (e: V3): void => {
    if (along && Math.abs(dot(e, along)) > ALONG) return;
    // 아래에서 올려다보거나 바로 위에서 내려다보는 쪽은 조금 더 돌더라도 뒤로
    const cost = Math.acos(Math.max(-1, Math.min(1, dot(e, from)))) + (e[2] < -0.1 ? 0.7 : e[2] > 0.95 ? 0.3 : 0);
    eyes.push({ e, cost });
  };
  add(from);
  for (const pitch of [-0.4, 0.1, 0.5, 0.9, 1.3]) for (let k = 0; k < 16; k++) add(eyeOf({ yaw: (k * Math.PI) / 8, pitch }));
  if (along) {
    // 나란한 두 면 사이의 틈은 선에 곧은 쪽에서만 들여다보인다
    const p = unit(cross(along, Math.abs(along[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
    const q = cross(along, p);
    for (let k = 0; k < 16; k++) {
      const [c, s] = [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)];
      add([p[0] * c + q[0] * s, p[1] * c + q[1] * s, p[2] * c + q[2] * s]);
    }
  }
  eyes.sort((x, y) => x.cost - y.cost);
  const all = tris.reduce((n, P) => n + P.length / 9, 0);
  let left = WORK;
  const seen = (e: V3): boolean => (left -= all) >= 0 && clear(tris, mid, e);
  /** 둘레까지 트인 쪽을 먼저, 없으면 가운데만 트인 쪽, 그것도 없으면 선이 보이는 쪽 */
  let narrow: V3 | null = null;
  for (const { e } of eyes) {
    if (left < 0) break;
    if (!seen(e)) continue;
    const p = unit(cross(e, Math.abs(e[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
    const q = cross(e, p);
    if ([p, q].every((s) => [-0.08, 0.08].every((k) => seen(unit([e[0] + s[0] * k, e[1] + s[1] * k, e[2] + s[2] * k]))))) return anglesOf(e, now);
    narrow ??= e;
  }
  return anglesOf(narrow ?? eyes[0]?.e ?? from, now);
}

function anglesOf(e: V3, now: Aim): Aim {
  return { yaw: Math.hypot(e[0], e[1]) < 1e-6 ? now.yaw : Math.atan2(e[0], -e[1]), pitch: Math.asin(Math.max(-1, Math.min(1, e[2]))) };
}
