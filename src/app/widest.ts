/**
 * 높이마다 폭이 다른 개구부의 가장 넓은 자리(82차, 순수 — DOM 없음): 둥근 창 · 아치 창 · 세모 창은 절단 높이에서 잘린 폭이 개구부의 폭보다 좁다. 층 평면의 치수(walldims.ts · roomsides.ts)가 창호표와 같은 폭을 적을 때 쓴다.
 *
 * - 결정(2026-12-25): 치수는 가장 넓은 폭이다. 지름 1000인 창이 창호표에 1000, 평면에 914.8로 적히면 도면을 받은 사람은 어느 것이 맞는지 알 수 없고, 옆의 벽 길이도 뚫을 자리가 아니었다.
 *   창호표와 같은 점(720토막으로 나눈 개구부 — src/ifc/model/joinery.ts)을 벽을 따라 재므로 값이 같다
 * - 결정(2026-12-25): 단면선은 절단 높이의 것 그대로 두고, 치수가 가리키는 자리를 벽의 두께를 건너는 점선으로 긋는다. 절단 높이에 없는 모서리를 파선으로 보이는 제도의 관례다.
 *   도면층의 파선 무늬(그음 0.254 m)는 벽의 두께보다 길어 실선으로 보이므로, 토막을 따로 긋는다
 * - 앞에서 본 꼴이 네모이면 아무것도 바꾸지 않는다. 벽에 개구부 요소 없이 바로 뚫린 구멍은 그 폭을 잰 것이 없어 단면선의 폭 그대로다
 * - 일의 양: 틈의 수 × 그 벽의 네모가 아닌 개구부의 수 × 그 점의 수
 */
import type { ExpressId } from '../contracts';
import { ringOf } from './joinery';

type P2 = [number, number];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];

/** 벽에 뚫린 개구부 하나: 벽의 번호와 점들(m — x, y, z 차례) */
export interface WallHole {
  id: ExpressId;
  points: readonly number[];
}
/** 틈 하나를 넓힌 것: 벽면 위의 문설주 자리와 옮긴 자리, 벽의 두께를 건너는 점선의 토막들(1 mm 넘게 옮긴 쪽만) */
export interface Wide {
  moves: { from: P2; to: P2 }[];
  marks: [P2, P2][];
}

/** 옮긴 것으로 보는 가장 짧은 거리와, 점선을 긋는 거리, 개구부의 끝에서 들어온 거리(m) */
const LEAST = 2e-5;
const SHOWN = 1e-3;
const EDGE = 1e-5;

/** 틈(두 벽면의 옆선 — 문설주 p에서 문설주 q로)과 그 벽의 개구부들에서. z는 절단 높이, blur는 그물의 자리가 거친 만큼(m). 바꿀 것이 없으면 null */
export function widen([[p0, q0], [p1, q1]]: readonly [readonly [P2, P2], readonly [P2, P2]], holes: readonly WallHole[], z: number, blur: number): Wide | null {
  const [p, q]: [P2, P2] = [[(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], [(q0[0] + q1[0]) / 2, (q0[1] + q1[1]) / 2]];
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (!l) return null;
  const u: P2 = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  const v: P2 = [0 - u[1], u[0]];
  const [a, b] = [Math.min(dot(p0, u), dot(p1, u)), Math.max(dot(q0, u), dot(q1, u))];
  const [near, far] = [dot(p0, v), dot(p1, v)].sort((x, y) => x - y) as [number, number];
  let [lo, hi] = [a, b];
  for (const { points: P } of holes) {
    const at: P2[] = [];
    const box = [Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity] as [number, number, number, number, number, number];
    for (let i = 0; i + 2 < P.length; i += 3) {
      const g: P2 = [P[i]!, P[i + 1]!];
      const [s, d, h] = [dot(g, u), dot(g, v), P[i + 2]!];
      at.push([s, h]);
      (box[0] = Math.min(box[0], s)), (box[1] = Math.min(box[1], h)), (box[2] = Math.max(box[2], s)), (box[3] = Math.max(box[3], h)), (box[4] = Math.min(box[4], d)), (box[5] = Math.max(box[5], d));
    }
    // 이 높이와 이 벽의 두께를 지나고, 틈에 걸친 것만. 밑이나 꼭대기가 꼭 절단 높이이면 그 바로 안쪽을 본다
    const cut = Math.max(box[1] + EDGE, Math.min(box[3] - EDGE, z));
    if (!(Math.abs(cut - z) <= 2 * EDGE && box[4] < far && box[5] > near && box[0] < b && box[2] > a)) continue;
    const ring = ringOf(at, box);
    if (!ring) continue;
    // 절단 높이에서 개구부의 두 끝. 벽에 뚫린 것은 토막이 더 성겨 그 안쪽이다
    let [c, d] = [Infinity, -Infinity];
    ring.forEach(([x, y], i) => {
      const [X, Y] = ring[(i + 1) % ring.length]!;
      if (y > cut === Y > cut) return;
      const s = x + ((X - x) * (cut - y)) / (Y - y);
      (c = Math.min(c, s)), (d = Math.max(d, s));
    });
    if (c <= a + SHOWN && d > a + SHOWN) lo = Math.min(lo, box[0]);
    if (d >= b - SHOWN && c < b - SHOWN) hi = Math.max(hi, box[2]);
  }
  const out: Wide = { moves: [], marks: [] };
  for (const [ends, from, to] of [[[p0, p1], a, lo], [[q0, q1], b, hi]] as const) {
    if (Math.abs(to - from) <= Math.max(LEAST, blur)) continue;
    const moved = ends.map((g): P2 => ((d) => [g[0] + u[0] * d, g[1] + u[1] * d])(to - dot(g, u)));
    ends.forEach((g, i) => out.moves.push({ from: g, to: moved[i]! }));
    if (Math.abs(to - from) <= SHOWN) continue;
    const [[x, y], [X, Y]] = moved as [P2, P2];
    for (let i = 0; i < 7; i += 2) out.marks.push([i / 7, (i + 1) / 7].map((f): P2 => [x + (X - x) * f, y + (Y - y) * f]) as [P2, P2]);
  }
  return out.moves.length ? out : null;
}
