/**
 * 평평한 면들의 이음매(102차). 삼각화(kernel earcut)는 고리에서 곧은 변의 가운데에 놓인 점을 빼기도 한다. 이웃 면이 그 점을 쓰면 겉이 벌어져,
 * 닫힌 입체로 적은 바닥판이 열린 그물이 된다 — 구멍의 가와 바깥 고리의 꼭짓점이 한 직선에 놓인 면이 그렇다. 열린 바탕에서는 개구부의 단면을 막지 못한다.
 *
 * 점을 다 쓰지 못한 면을 적어 두었다가(planarInto) 다 이은 그물이 열려 있을 때만 그 면들을 점을 모두 쓰는 셈으로 다시 나눈다(resewn).
 * 다른 면이 쓰지 않는 곧은 변 가운데의 점은 뺀다(남기면 거꾸로 이쪽이 벌어진다). 다시 나눈 것이 닫힐 때만 쓰니, 닫혀 있던 그물은 바뀌지 않는다.
 */
import type { V3 } from '../../kernel/math';
import { type MeshOut, newell, tessellatePlanarLoops } from '../../kernel/tessellate';
import { spikeless } from './util';

/** 점을 다 쓰지 못한 면: 삼각형의 자리와 수, 고리들 */
interface Slim {
  at: number;
  count: number;
  loops: V3[][];
  hint: V3;
}
export interface FaceSoup extends MeshOut {
  slim: Slim[];
}
export const faceSoup = (): FaceSoup => ({ positions: [], normals: [], indices: [], slim: [] });

/** 평평한 면 하나를 out에 삼각화한다. 삼각형 수 */
export function planarInto(loops: V3[][], outer: number, out: FaceSoup): number {
  const hint = newell(loops[outer]!);
  const at = out.indices.length / 3;
  const count = append(loops, hint, out);
  // 고리의 점을 모두 쓴 삼각화의 삼각형 수: 점의 수 + 2 × 구멍의 수 − 2
  const used = loops.filter((l) => l.length >= 3);
  if (count && count < used.reduce((n, l) => n + l.length + 2, -4)) out.slim.push({ at, count, loops, hint });
  return count;
}

function append(loops: V3[][], hint: V3, out: MeshOut, every = false): number {
  const tmp: MeshOut = { positions: [], normals: [], indices: [] };
  // 폭 없는 가시는 겹친 삼각형을 낸다(109차): 떼고 나누되, 이웃 면이 그 변을 쓰므로 뗀 자리에 넓이가 없는 삼각형을 둔다
  const ears: V3[] = [];
  const n = tessellatePlanarLoops(loops.map((l) => spikeless(l, undefined, (...ear) => void ears.push(...ear))), hint, tmp, every);
  for (const p of ears) (tmp.indices.push(tmp.positions.length / 3), tmp.positions.push(...p));
  const base = out.positions.length / 3;
  for (const v of tmp.positions) out.positions.push(v);
  for (const i of tmp.indices) out.indices.push(i + base);
  return n + ears.length / 3;
}

const keyOf = (p: V3): string => `${p[0]},${p[1]},${p[2]}`;

/** 점을 다 쓰지 못한 면들을 다시 나눈 그물. each는 삼각형마다의 것(색)을, bound는 면마다의 첫 삼각형 번호를 새 그물에 맞춘다 */
export function resewn(s: FaceSoup): { soup: MeshOut; each: <T>(l: readonly T[]) => T[]; bound: (l: readonly number[]) => number[] } {
  // 그물에 쓰인 점(점을 뺀 면은 뺀 채로)과 그 면들의 고리에서, 점마다 쓰는 면의 수
  const users = new Map<string, number>();
  const use = (k: string): void => void users.set(k, (users.get(k) ?? 0) + 1);
  const mine = new Uint8Array(s.indices.length / 3);
  for (const { at, count } of s.slim) mine.fill(1, at, at + count);
  s.indices.forEach((v, k) => void (mine[Math.floor(k / 3)] || use(keyOf([s.positions[v * 3]!, s.positions[v * 3 + 1]!, s.positions[v * 3 + 2]!]))));
  for (const { loops } of s.slim) for (const k of new Set(loops.flat().map(keyOf))) use(k);
  const soup: MeshOut = { positions: s.positions.slice(), normals: [], indices: [] };
  const made: number[] = [];
  let from = 0;
  const copy = (to: number): void => {
    for (let k = from * 3; k < to * 3; k++) soup.indices.push(s.indices[k]!);
  };
  for (const { at, count, loops, hint } of s.slim) {
    copy(at);
    from = at + count;
    made.push(append(loops.map((l) => l.filter((p, k) => users.get(keyOf(p))! > 1 || !straight(l.at(k - 1)!, p, l[(k + 1) % l.length]!))), hint, soup, true));
  }
  copy(s.indices.length / 3);
  return {
    soup,
    each: (l) => {
      let at = 0;
      return [...s.slim.flatMap((x, i) => [...l.slice(at, x.at), ...Array.from({ length: ((at = x.at + x.count), made[i]!) }, () => l[x.at]!)]), ...l.slice(at)];
    },
    bound: (l) => {
      let [i, more] = [0, 0];
      return l.map((t) => {
        for (; i < s.slim.length && s.slim[i]!.at < t; i++) more += made[i]! - s.slim[i]!.count;
        return t + more;
      });
    },
  };
}

/** b가 a와 c를 잇는 곧은 변의 가운데에 놓였는지 */
function straight(a: V3, b: V3, c: V3): boolean {
  const [u, v] = [0, 1].map((i) => [0, 1, 2].map((k) => (i ? c[k]! - b[k]! : b[k]! - a[k]!))) as [V3, V3];
  const n = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
  return n <= 1e-9 * Math.hypot(...u) * Math.hypot(...v) && u[0] * v[0] + u[1] * v[1] + u[2] * v[2] > 0;
}
