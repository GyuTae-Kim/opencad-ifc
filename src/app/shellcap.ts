/**
 * 판이 얇은 속 빈 이음쇠(엘보·티·축소관)의 속을 메운다(순수, DOM 없음 — 51차). 곧은 덕트는 단면을 뽑으면 되지만(passgeom.ts fullOf) 굽은 것은 그럴 수 없다.
 *
 * 닫힌 껍질의 겉은 바깥 면, 안쪽 면, 트인 끝마다 그 둘을 잇는 고리 모양의 면으로 이루어진다. 고리를 떼면 바깥 면과 안쪽 면이 서로 떨어지므로,
 * 바깥 면만 남기고 고리가 있던 끝을 그 가운데로 모이는 삼각형으로 막는다. 끝의 고리는 평평하고 둘레가 둘 이상이며, 어느 둘레에서나 이웃한 면이 뒤쪽으로 간다:
 * 테두리의 뒷면이나 크기가 바뀌는 턱은 한쪽 둘레의 이웃이 앞으로 나온다. 그래서 끝에 넓은 테두리가 달린 것과 옆에 구멍이 난 상자도 메운다.
 * 이렇게 갈리지 않는 것(말린 테두리, 끝이 평평하지 않은 것, 어긋난 그물)은 메우지 않는다
 */
import { weld, type Solid } from './clashgeom';

/** 이웃한 두 삼각형을 한 면으로 보는 각(25°쯤). 얇은 고리의 삼각형은 좌표의 반올림으로 몇 도씩 기운다 */
const SMOOTH = 0.9;
/** 평평한 면: 방향을 더한 것의 길이 ÷ 넓이. 옆으로 휘어 돌아간 면은 서로 지워져 작다 */
const FLAT = 0.98;

/** 속을 메운 그물(삼각형마다 아홉 수)과, 그 앞에서부터 끝을 막은 것이 아니라 정말 겉에 있는 삼각형의 수(52차). 메울 수 없으면 null */
export function* capped(s: Solid): Generator<void, { P: Float64Array; skin: number } | null> {
  const { n, P, N } = s;
  const V = yield* weld(P, 1e-5);
  /** 방향이 있는 변 → 삼각형. 닫힌 껍질이면 거꾸로 쓴 짝이 꼭 하나 있다 */
  const edges = new Map<number, number>();
  const size = V.length;
  const at = (t: number, e: number): [number, number] => [V[t * 3 + e]!, V[t * 3 + ((e + 1) % 3)]!];
  const live = (t: number): boolean => V[t * 3] !== V[t * 3 + 1] && V[t * 3 + 1] !== V[t * 3 + 2] && V[t * 3 + 2] !== V[t * 3];
  for (let t = 0; t < n; t++) {
    if (!(t & 0xfff)) yield;
    if (!live(t)) continue;
    for (let e = 0; e < 3; e++) {
      const [a, b] = at(t, e);
      if (edges.has(a * size + b)) return null;
      edges.set(a * size + b, t);
    }
  }
  const twin = (a: number, b: number): number => edges.get(b * size + a) ?? -1;
  const up = Int32Array.from({ length: n }, (_, i) => i);
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]!]!;
    return i;
  };
  function* join(when: (t: number, u: number) => boolean): Generator<void, boolean> {
    for (let t = 0; t < n; t++) {
      if (!(t & 0xfff)) yield;
      if (!live(t)) continue;
      for (let e = 0; e < 3; e++) {
        const u = twin(...at(t, e));
        if (u < 0) return false;
        if (when(t, u)) up[root(t)] = root(u);
      }
    }
    return true;
  }
  if (!(yield* join((t, u) => N[t * 3]! * N[u * 3]! + N[t * 3 + 1]! * N[u * 3 + 1]! + N[t * 3 + 2]! * N[u * 3 + 2]! > SMOOTH))) return null;

  // 면마다 넓이와 방향을 재고 둘레를 모아 고리를 찾는다
  const area = new Float64Array(n);
  const way = new Float64Array(n * 3);
  /** 면의 둘레를 이루는 변: 시작 점 → 끝 점 */
  const rims = new Map<number, Map<number, number>>();
  const p = (v: number, k: number): number => P[v * 3 + k]!;
  const twice = (a: number, b: number, c: number | readonly number[]): number[] => {
    const [u, v] = [[0, 1, 2].map((k) => p(b, k) - p(a, k)), [0, 1, 2].map((k) => (typeof c === 'number' ? p(c, k) : c[k]!) - p(a, k))] as [number[], number[]];
    return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  };
  for (let t = 0; t < n; t++) {
    if (!(t & 0xfff)) yield;
    if (!live(t)) continue;
    const r = root(t);
    const c = twice(V[t * 3]!, V[t * 3 + 1]!, V[t * 3 + 2]!);
    area[r]! += Math.hypot(...(c as [number, number, number]));
    for (let k = 0; k < 3; k++) way[r * 3 + k]! += c[k]!;
    for (let e = 0; e < 3; e++) {
      const [x, y] = at(t, e);
      if (root(twin(x, y)) === r) continue;
      const own = rims.get(r) ?? rims.set(r, new Map()).get(r)!;
      if (own.has(x)) return null;
      own.set(x, y);
    }
  }
  /** 고리마다 둘레들(점의 차례) */
  const rings = new Map<number, number[][]>();
  for (const [r, own] of rims) {
    const N = [way[r * 3]!, way[r * 3 + 1]!, way[r * 3 + 2]!];
    if (Math.hypot(...(N as [number, number, number])) < area[r]! * FLAT) continue;
    // 둘레 너머의 이웃 삼각형의 남은 점이 이 면보다 앞에 있으면 트인 끝이 아니다
    let back = true;
    for (const [x, y] of own) {
      const u = twin(x, y);
      const far = [V[u * 3]!, V[u * 3 + 1]!, V[u * 3 + 2]!].find((v) => v !== x && v !== y)!;
      if (N.reduce((sum, v, k) => sum + v * (p(far, k) - p(x, k)), 0) > 0) back = false;
    }
    if (!back) continue;
    const loops: number[][] = [];
    const left = new Set(own.keys());
    for (const from of own.keys()) {
      if (!left.has(from)) continue;
      const loop: number[] = [];
      for (let v = from; left.delete(v); v = own.get(v)!) loop.push(v);
      loops.push(loop);
    }
    if (loops.length > 1) rings.set(r, loops);
  }

  // 고리를 떼고 남은 것을 잇는다: 상자가 가장 큰 것이 바깥 면이고 나머지는 모두 그 속에 있어야 한다
  const ring = Uint8Array.from({ length: n }, (_, t) => (rings.has(root(t)) ? 1 : 0));
  yield* join((t, u) => !ring[t] && !ring[u]);
  const boxes = new Map<number, number[]>();
  for (let t = 0; t < n; t++) {
    if (ring[t] || !live(t)) continue;
    const b = boxes.get(root(t)) ?? boxes.set(root(t), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]).get(root(t))!;
    for (let q = 0; q < 9; q++) {
      const [k, x] = [q % 3, P[t * 9 + q]!];
      b[k] = Math.min(b[k]!, x);
      b[k + 3] = Math.max(b[k + 3]!, x);
    }
  }
  const wide = (b: readonly number[]): number => Math.hypot(b[3]! - b[0]!, b[4]! - b[1]!, b[5]! - b[2]!);
  const [first, ...rest] = [...boxes].sort((a, b) => wide(b[1]) - wide(a[1]));
  if (!first || !rest.length || rest.some(([, b]) => b.some((v, k) => (k < 3 ? v < first[1][k]! - 1e-5 : v > first[1][k]! + 1e-5)))) return null;
  const out: number[] = [];
  for (let t = 0; t < n; t++) if (!ring[t] && live(t) && root(t) === first[0]) for (let q = 0; q < 9; q++) out.push(P[t * 9 + q]!);
  const skin = out.length / 9;
  // 바깥 면에서 고리를 건너 닿는 것이 겉이다: 이웃한 두 옆에 구멍이 난 상자는 고리끼리 모서리를 나눈다(52차)
  const beside = new Map<number, number[]>();
  const over = (l: readonly number[]): number[] => l.map((v, i) => root(twin(v, l[(i + 1) % l.length]!)));
  for (const [r, loops] of rings) for (const x of new Set(loops.flatMap(over))) (beside.get(x) ?? beside.set(x, []).get(x)!).push(r);
  const open = [first[0]];
  const outer = new Set(open);
  for (let x = open.pop(); x !== undefined; x = open.pop()) for (const r of beside.get(x) ?? []) if (!outer.has(r)) open.push(r), outer.add(r);
  for (const [r, loops] of rings) {
    // 고리의 둘레 가운데 겉에 닿은 것. 하나도 없으면 속의 칸막이다
    const mine = loops.filter((l) => over(l).some((x) => outer.has(x)));
    if (!mine.length) continue;
    if (mine.length > 1) return null;
    const [loop] = mine as [number[]];
    const mid = [0, 1, 2].map((k) => loop.reduce((sum, v) => sum + p(v, k), 0) / loop.length);
    for (let i = 0; i < loop.length; i++) {
      const [v, w] = [loop[i]!, loop[(i + 1) % loop.length]!];
      // 가운데에서 둘레가 다 보이지 않는 모양이면 막은 면이 밖으로 나간다
      if (twice(v, w, mid).reduce((sum, x, k) => sum + x * way[r * 3 + k]!, 0) < 0) return null;
      out.push(p(v, 0), p(v, 1), p(v, 2), p(w, 0), p(w, 1), p(w, 2), mid[0]!, mid[1]!, mid[2]!);
    }
  }
  return { P: Float64Array.from(out), skin };
}
