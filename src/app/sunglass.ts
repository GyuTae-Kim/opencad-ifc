/**
 * 해와 그늘(112차)에서 유리벽(`IfcCurtainWall`)의 유리를 창으로 센다(113차, 순수 — DOM 없음): 유리 판마다 점을 고르게 두고, 뒤와 앞의 방이 같은 점끼리 모아 방마다 창 하나로 본다.
 *
 * - 유리 판은 유리벽을 이루는 `IfcPlate`나, 부품 없이 그린 유리벽의 형상이다. 한 유리벽에 비치는 색(투명도가 있는 색)의 판이 있으면 비치지 않는 판은 막힌 판(스팬드럴)이다.
 *   비치는 판이 하나도 없으면 가를 수 없어 모두 유리로 보고, 그렇게 본 유리벽의 수를 말한다
 * - 판의 점은 판의 가장 넓은 면들의 삼각형 안에 둔 것이라, 네모가 아닌 판과 가운데가 빈 판, 꺾인 유리벽도 된다. 깊이는 두 면의 가운데다
 * - 천장 속과 바닥판의 옆처럼 뒤에 방이 없는 점은 같은 쪽의 다른 점에 방이 있으면 버린다
 * - 일의 양: 판마다 점의 수 × 그 판의 삼각형 수. 방 하나에 두는 점은 창 하나처럼 많아야 81개로 고르게 던다
 */
import type { V3 } from './sungauge';

/** 유리 위의 점 하나와 그 면의 세 방향(가로 · 밖이나 안 · 위) */
interface Spot3 {
  at: V3;
  axes: readonly [V3, V3, V3];
  key: string;
  own: number;
}
/** 방 하나에 난 유리: 뒤(−axes[1])와 앞의 방(없으면 −1), 점들(첫째가 가운데), 가로와 세로 */
export interface Glazed {
  back: number;
  front: number;
  points: V3[];
  axes: readonly [V3, V3, V3];
  w: number;
  h: number;
  /** 점이 놓인 판들 */
  plates: number[];
}
/** 점의 사이(m)와, 방 하나에 두는 점의 수 */
const STEP = 0.5;
const MOST = 81;
/** 이보다 두꺼우면 판의 두 면으로 보지 않는다(m) */
const THICK = 0.4;

const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: V3): V3 => ((l) => [v[0] / l, v[1] / l, v[2] / l] as V3)(Math.hypot(...v) || 1);
const cross = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 판 하나(own) 위의 점들 */
export function spotsOn({ P, T }: { P: ArrayLike<number>; T: ArrayLike<number> }, own: number): Spot3[] {
  const at = (i: number): V3 => [P[i]!, P[i + 1]!, P[i + 2]!];
  const sides = new Map<string, { n: V3; area: number; tris: [V3, V3, V3][] }>();
  for (let i = 0; i + 2 < T.length; i += 3) {
    const [a, b, c] = [at(T[i]!), at(T[i + 1]!), at(T[i + 2]!)];
    const x = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    const area = Math.hypot(...x) / 2;
    if (!(area > 1e-9)) continue;
    const u = unit(x);
    // 두 면을 한 쪽으로: 서로 반대를 보는 앞면과 뒷면이 같은 열쇠를 쓴다
    const s = Math.abs(u[2]) > 1e-3 ? u[2] : Math.abs(u[0]) > 1e-3 ? u[0] : u[1];
    const n: V3 = s < 0 ? [-u[0], -u[1], -u[2]] : u;
    const key = n.map((v) => Math.round(v * 20) + 0).join();
    const side = sides.get(key) ?? sides.set(key, { n, area: 0, tris: [] }).get(key)!;
    side.area += area;
    side.tris.push([a, b, c]);
  }
  const most = [...sides.values()].reduce((m, s) => Math.max(m, s.area), 0);
  const out: Spot3[] = [];
  for (const [key, { n, area, tris }] of sides) {
    if (area < 0.3 * most) continue;
    const X = unit(Math.abs(n[2]) > 0.999 ? [1, 0, 0] : cross([0, 0, 1], n));
    const Z = unit(((z) => (z[2] < 0 ? ([-z[0], -z[1], -z[2]] as V3) : z))(cross(X, n)));
    const flat = tris.map((t) => t.map((p) => [dot(p, X), dot(p, Z), dot(p, n)] as V3) as [V3, V3, V3]);
    const range = (k: 0 | 1): [number, number] => flat.flat().reduce<[number, number]>(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]);
    const [[x0, x1], [z0, z1]] = [range(0), range(1)];
    const count = (l: number): number => Math.max(1, Math.ceil(l / STEP));
    const [m, k] = [count(x1 - x0), count(z1 - z0)];
    const grid: number[][] = Array.from({ length: m * k }, () => []);
    for (const [a, b, c] of flat) {
      const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (!turn) continue;
      const cells = (v: readonly number[], lo: number, hi: number, of: number): [number, number] => [Math.max(0, Math.floor(((Math.min(...(v as [number, number, number])) - lo) / (hi - lo)) * of - 0.5)), Math.min(of - 1, Math.ceil(((Math.max(...(v as [number, number, number])) - lo) / (hi - lo)) * of - 0.5))];
      const [i0, i1] = cells([a[0], b[0], c[0]], x0, x1, m);
      const [j0, j1] = cells([a[1], b[1], c[1]], z0, z1, k);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const [x, z] = [x0 + ((i + 0.5) / m) * (x1 - x0), z0 + ((j + 0.5) / k) * (z1 - z0)];
          const s = ((x - a[0]) * (c[1] - a[1]) - (z - a[1]) * (c[0] - a[0])) / turn;
          const t = ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) / turn;
          if (s < -1e-9 || t < -1e-9 || s + t > 1 + 1e-9) continue;
          grid[j * m + i]!.push(a[2] + s * (b[2] - a[2]) + t * (c[2] - a[2]));
        }
    }
    grid.forEach((deep, c) => {
      if (!deep.length) return;
      // 꺾여 겹쳐 보이는 면이면 가장 앞의 판
      const far = deep.reduce((v, d) => Math.max(v, d), -Infinity);
      const near = deep.reduce((v, d) => (far - d <= THICK ? Math.min(v, d) : v), far);
      const [x, y, z] = [x0 + (((c % m) + 0.5) / m) * (x1 - x0), (far + near) / 2, z0 + ((Math.floor(c / m) + 0.5) / k) * (z1 - z0)];
      out.push({ at: [0, 1, 2].map((q) => X[q]! * x + n[q]! * y + Z[q]! * z) as unknown as V3, axes: [X, n, Z], key, own });
    });
  }
  return out;
}

/** 유리벽 하나의 점들을 방마다 모은다. sides는 점의 뒤(−n)와 앞의 방 */
export function glazed(spots: readonly Spot3[], sides: (at: V3, n: V3) => readonly [back: number, front: number]): Glazed[] {
  const groups = new Map<string, Map<string, { back: number; front: number; spots: Spot3[] }>>();
  for (const s of spots) {
    const [back, front] = sides(s.at, s.axes[1]);
    const own = groups.get(s.key) ?? groups.set(s.key, new Map()).get(s.key)!;
    const pair = `${back} ${front}`;
    (own.get(pair) ?? own.set(pair, { back, front, spots: [] }).get(pair)!).spots.push(s);
  }
  return [...groups.values()].flatMap((own) => {
    const list = [...own.values()];
    const some = list.some((g) => g.back >= 0 || g.front >= 0);
    return list.flatMap((g): Glazed[] => {
      if (some && g.back < 0 && g.front < 0) return [];
      const { axes } = g.spots[0]!;
      const along = (k: 0 | 2): [number, number] => g.spots.reduce<[number, number]>(([a, b], s) => ((v) => [Math.min(a, v), Math.max(b, v)])(dot(s.at, axes[k])), [Infinity, -Infinity]);
      const [[x0, x1], [z0, z1]] = [along(0), along(2)];
      const off = (s: Spot3): number => Math.hypot(dot(s.at, axes[0]) - (x0 + x1) / 2, dot(s.at, axes[2]) - (z0 + z1) / 2);
      const mid = g.spots.reduce((a, b) => (off(b) < off(a) - 1e-9 ? b : a));
      const rest = g.spots.filter((s) => s !== mid);
      const keep = Math.min(rest.length, MOST - 1);
      return [{ back: g.back, front: g.front, axes, w: x1 - x0 + STEP, h: z1 - z0 + STEP, plates: [...new Set(g.spots.map((s) => s.own))], points: [mid.at, ...Array.from({ length: keep }, (_, i) => rest[Math.floor(((i + 0.5) * rest.length) / keep)]!.at)] }];
    });
  });
}
