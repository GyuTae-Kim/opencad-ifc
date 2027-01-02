/**
 * 콘크리트를 치는 구획마다의 부피와, 이어 치는 면(시공 이음)의 넓이와 길이(130차, 순수 — DOM 없음). 구획은 pourplan.ts가 나눈 평면이고, 부재를 모으는 것은 pourjobs.ts.
 *
 * - 부피: 구획을 위아래로 세운 기둥으로 보고 요소끼리 겹친 부피의 셈(lapvolume.ts)에 함께 넣는다. 부재를 실제로 자르지 않으므로 기운 것 · 휜 것 · 구멍 난 것에서도 불리언처럼 실패하지 않는다.
 *   한 점에 여러 부재가 겹치면 차례가 앞선 부재의 것으로 한 번만 센다. 구획들을 더하면 나누기 전의 부피다
 * - 이음: 선을 세운 면의 양옆 0.15 mm에 이 묶음의 콘크리트가 모두 있는 데다. 보의 옆면을 따라가는 선에서 보의 춤은 이음이 아니고(한쪽이 비었다), 단이 진 데에서는 맞닿은 높이만 이음이다
 * - 높이로 나눈 단(133차): 구획의 기둥을 넣은 높이에서 끊어 함께 잰다. 단과 단 사이에 이어 치는 면은 그 높이의 바로 위와 밑에 이 묶음의 콘크리트가 모두 있는 데다: 개구부의 위나 밑에서 끊기면 그만큼은 이음이 아니다
 * - 구획의 둘레는 그림자의 둘레라 그물의 반올림만큼(0.03 mm) 부재보다 작을 수 있다: 그 남는 것은 그 부재가 든 구획들에 부피의 몫대로 나눈다
 * - 일의 양: 부재마다 곁의 부재와 구획의 수, 이음의 토막마다 거기 걸친 부재의 삼각형의 수
 */
import { triangulateRegion } from '../ifc/geom/mesh';
import { BoxTree, soup, type Soup, treeOf } from './clashgeom';
import { type Body, faces, lapVolumes, type Other, volumeOf, type Work } from './lapvolume';
import type { Paced } from './plancut';
import type { PourBit, PourCell } from './pourplan';

/** 부재 하나. 앞의 것이 겹친 자리를 갖는다. own이 아니면 자리만 차지한다(다른 묶음의 콘크리트 · 콘크리트가 아닌 것) */
export interface PourBody {
  solids: readonly Soup[];
  own: boolean;
}
export interface PourShares {
  /** 부재마다 겹친 것을 뺀 부피(m³) */
  whole: number[];
  /** 부재마다, 구획마다의 부피 */
  parts: Float64Array[];
}
export interface PourJoint {
  area: number;
  /** 콘크리트가 있는 길이와, 이음의 밑과 위 */
  long: number;
  low: number;
  high: number;
}
type V3 = [number, number, number];
/** 이음의 양옆을 보는 거리(m) */
const ASIDE = 1.5e-4;
/** 이보다 얇은 띠는 반올림이다(m) */
const SLIVER = 1e-5;

const boxOf = (l: readonly Soup[]): Float64Array => l.reduce((m, s) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, s.box[k]!)), new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]));

/** 이어 치는 면을 훑을 때 자리를 맞추는 눈금: 1 m에 2³⁰(1 nm). 90° 돌린 건물에서 선이 1e-15 m 기울면 거의 누운 변을 훑다 넓이를 1%쯤 빠뜨렸다(134차) */
const FINE = 2 ** 30;

/** 바깥 고리와 구멍들을 세운 기둥 */
export function prismOf(loops: readonly (readonly number[])[], lo: number, hi: number): Soup {
  const rings = loops.map((p) => Array.from({ length: p.length / 2 }, (_, i): [number, number] => [p[i * 2]!, p[i * 2 + 1]!]));
  const flat = rings.flat();
  const T = triangulateRegion({ outer: rings[0]!, holes: rings.slice(1) });
  const P: number[] = [];
  for (let i = 0; i < T.length; i += 3) {
    const [a, b, c] = [flat[T[i]!]!, flat[T[i + 1]!]!, flat[T[i + 2]!]!];
    P.push(...a, hi, ...b, hi, ...c, hi, ...a, lo, ...c, lo, ...b, lo);
  }
  for (const r of rings) r.forEach((p, i) => ((q) => P.push(...p, lo, ...q, lo, ...q, hi, ...p, lo, ...q, hi, ...p, hi))(r[(i + 1) % r.length]!));
  return soup(Float64Array.from(P));
}

/** 구획마다의 부피. cells가 비었으면 나누지 않은 것이다. cuts(낮은 것부터)를 주면 parts는 단마다 구획의 차례다: 단 × 구획의 수 + 구획 */
export function* gaugePours(bodies: readonly PourBody[], cells: readonly PourCell[], cuts: readonly number[] = []): Paced<PourShares> {
  const n = bodies.length;
  const boxes = bodies.map((b) => boxOf(b.solids));
  const [lo, hi] = [boxes.reduce((m, b) => Math.min(m, b[2]!), Infinity) - 1, boxes.reduce((m, b) => Math.max(m, b[5]!), -Infinity) + 1];
  const levels = [lo, ...cuts, hi];
  const posts = levels.slice(1).flatMap((to, k) => cells.map((c) => c.parts.map((p) => prismOf(p, levels[k]!, to))));
  const rooms = posts.length;
  const all: { solids: readonly Soup[]; box: Float64Array }[] = [...bodies.map((b, i) => ({ solids: b.solids, box: boxes[i]! })), ...posts.map((solids) => ({ solids, box: boxOf(solids) }))];
  const parts = bodies.map(() => new Float64Array(rooms));
  const lost = new Float64Array(n);
  const g = lapVolumes(all.length, Float64Array.from(all.flatMap((b) => [...b.box])), function* (i): Generator<void, Body> {
    return { shape: all[i]!, at: [0, 0, 0] };
  }, {
    kin: () => 0,
    // 앞선 부재에게 넘긴 것은 끝의 표로, 제 것이면 든 구획의 표로
    owner: (m, others) => {
      if (m >= n) return -1;
      let cell = -1;
      for (const o of others) {
        if (o < m) return rooms;
        // 나란한 두 구획을 민 사이의 막에서는 늘 뒤의 것: 온 차례에 따라 달라지면 막의 넓이만큼 어긋난다
        if (o >= n) cell = Math.max(cell, o - n);
      }
      return cell;
    },
    taken: ({ m, by, volume }) => void (by === rooms ? (lost[m]! += volume) : (parts[m]![by]! += volume)),
  });
  while (!g.next().done) yield;
  const whole = bodies.map((b, i) => Math.max(0, b.solids.reduce((s, x) => s + volumeOf(x.P), 0) - lost[i]!));
  parts.forEach((p, i) => {
    const sum = p.reduce((a, v) => a + Math.max(0, v), 0);
    // 앞선 부재에 다 묻힌 것에는 반올림만 남는다
    if (!(sum > 0) && whole[i]! < 1e-6) whole[i] = 0;
    p.forEach((v, k) => (p[k] = sum > 0 ? (Math.max(0, v) * whole[i]!) / sum : 0));
  });
  return { whole, parts };
}

interface Crowd {
  solids: { s: Soup; body: number }[];
  tree: BoxTree;
}
function* crowdOf(bodies: readonly PourBody[]): Paced<Crowd> {
  const solids = bodies.flatMap((b, body) => b.solids.map((s) => ({ s, body })));
  const reach = new Float64Array(solids.length * 6);
  solids.forEach(({ s }, i) => reach.set(s.box, i * 6));
  return { solids, tree: yield* BoxTree.grow(solids.length, reach) as Generator<undefined, BoxTree> };
}
/** 평면 위의 삼각형들(P)에서 양옆에 모두 이 묶음의 콘크리트가 있는 데를 알린다. near는 곁의 입체들 */
function* facing(P: Float64Array, normal: V3, bodies: readonly PourBody[], { solids }: Crowd, near: readonly number[], found: (area: number, v0: number, v1: number, left: readonly [number, number], right: readonly [number, number]) => void): Paced<void> {
  const others: Other[] = [];
  for (const j of near) for (const way of [1, -1]) others.push({ id: others.length, code: others.length, solid: solids[j]!.s, tree: yield* treeOf(solids[j]!.s) as Generator<undefined, BoxTree>, by: normal.map((v) => 0 - v * way * ASIDE) as V3 });
  const about = yield* BoxTree.grow(others.length, Float64Array.from(others.flatMap(({ solid, by }) => [...solid.box].map((v, k) => v + by[k % 3]! + (k < 3 ? -1e-6 : 1e-6))))) as Generator<undefined, BoxTree>;
  /** 한쪽 곁에서 그 자리를 갖는 부재가 이 묶음의 것인지 */
  const held = (cover: readonly number[], way: 0 | 1): boolean => {
    let first = Infinity;
    for (const c of cover) if (c % 2 === way) first = Math.min(first, solids[near[c >> 1]!]!.body);
    return first < Infinity && bodies[first]!.own;
  };
  const grow = 1 / normal.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const work: Work = {
    n: 0,
    trace: (cover, v0, v1, left, right) => {
      const area = ((right[0] - left[0] + right[1] - left[1]) / 2) * (v1 - v0);
      if (area > 0 && held(cover, 0) && held(cover, 1)) found(area * grow, v0, v1, left, right);
    },
  };
  yield* faces(P, others, about, new Map(), null, work, () => undefined) as Generator<undefined, void>;
}
/** 단과 단 사이에 이어 치는 면의 넓이: 높이마다, 구획마다 */
export function* gaugeDecks(bodies: readonly PourBody[], cells: readonly PourCell[], cuts: readonly number[]): Paced<number[][]> {
  const crowd = yield* crowdOf(bodies);
  const out: number[][] = [];
  for (const z of cuts) {
    const own = cells.map(() => 0);
    out.push(own);
    for (const [c, { parts }] of cells.entries()) for (const loops of parts) {
      yield;
      const box = boxOf([prismOf(loops, z, z)]);
      const near = crowd.tree.hits([box[0]!, box[1]!, z - 1e-3, box[3]!, box[4]!, z + 1e-3]);
      // 세운 기둥의 윗면의 삼각형만
      const P = prismOf(loops, z - 1, z).P;
      const flat: number[] = [];
      for (let i = 0; i + 8 < P.length; i += 9) if (P[i + 2] === z && P[i + 5] === z && P[i + 8] === z) for (let k = 0; k < 9; k++) flat.push(k % 3 < 2 ? Math.round(P[i + k]! * FINE) / FINE : z);
      if (near.length) yield* facing(Float64Array.from(flat), [0, 0, 1], bodies, crowd, near, (area) => void (own[c]! += area));
    }
  }
  return out;
}
/** 이음의 토막마다 맞닿은 넓이와 길이 */
export function* gaugeJoints(bodies: readonly PourBody[], bits: readonly PourBit[]): Paced<PourJoint[]> {
  const crowd = yield* crowdOf(bodies);
  const { solids, tree } = crowd;
  const out: PourJoint[] = [];
  for (const { a, b } of bits) {
    yield;
    const joint: PourJoint = { area: 0, long: 0, low: Infinity, high: -Infinity };
    out.push(joint);
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dy);
    const normal: V3 = [(0 - dy) / l, dx / l, 0];
    const near = tree.hits([Math.min(a[0], b[0]) - 1e-3, Math.min(a[1], b[1]) - 1e-3, -1e9, Math.max(a[0], b[0]) + 1e-3, Math.max(a[1], b[1]) + 1e-3, 1e9]);
    if (!near.length) continue;
    const [lo, hi] = [near.reduce((m, j) => Math.min(m, solids[j]!.s.box[2]!), Infinity) - 1, near.reduce((m, j) => Math.max(m, solids[j]!.s.box[5]!), -Infinity) + 1];
    const spans: [number, number][] = [];
    // 면의 축이 x면 (y, z)로, y면 (z, x)로 훑는다
    const flat = Math.abs(normal[0]) >= Math.abs(normal[1]);
    const along = (v: number): number => (flat ? (v - a[1]) / dy : (v - a[0]) / dx);
    yield* facing(Float64Array.from([...a, lo, ...b, lo, ...b, hi, ...a, lo, ...b, hi, ...a, hi]), normal, bodies, crowd, near, (area, v0, v1, left, right) => {
      joint.area += area;
      // 단면의 끝자리 차이로 생긴 얇은 띠는 길이와 높이로 보지 않는다
      if (v1 - v0 < SLIVER || area < SLIVER * (v1 - v0)) return;
      const us = [Math.min(left[0], left[1]), Math.max(right[0], right[1])] as const;
      const [s, z] = flat ? [us, [v0, v1] as const] : [[v0, v1] as const, us];
      const [p, q] = [along(s[0]), along(s[1])];
      spans.push(p < q ? [p, q] : [q, p]);
      [joint.low, joint.high] = [Math.min(joint.low, z[0]), Math.max(joint.high, z[1])];
    });
    spans.sort((p, q) => p[0] - q[0]);
    let to = -Infinity;
    for (const [p, q] of spans) (joint.long += Math.max(0, q - Math.max(p, to)) * l), (to = Math.max(to, q));
  }
  return out;
}
