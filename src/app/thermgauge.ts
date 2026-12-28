/**
 * 난방하는 곳을 두르는 면을 형상에서 재는 셈(104차 열관류율 표, 순수 — DOM 없음): 층마다의 외곽선(areagauge.ts)과 부재의 겉면(moldgauge.ts)에서 밖의 공기 · 땅 · 난방하지 않는 방에 닿는 면의 넓이와 방위, 그 뒤에 쌓인 부재들, 단열이 끊기는 이음의 길이. 부재를 모으는 것은 thermjobs.ts, 열관류율은 thermbook.ts, 표는 thermsheet.ts.
 *
 * - 넓이는 바깥 면에서 잰다(바깥 치수). 벽면은 부재의 겉면에서 다른 부재에 닿은 데를 뺀 것 가운데, 5 cm 밖이 외곽선의 밖이고 5 cm 안이 외곽선의 안인 데다. 그래서 창과 문의 자리는 빠지고, 귀와 바닥판의 옆면까지 벽면에 드러난 것은 모두 어느 부재의 것이다.
 *   홀로 선 담과 날개벽은 두 면이 다 밖이라 들지 않고, 지붕판보다 높은 난간벽은 지붕판의 윗면에서 자른다
 * - 지붕은 그 층의 외곽선에서 위층의 외곽선을 뺀 자리를 덮는 판의 윗면(기울기로 나눈 넓이), 바닥은 아래층의 외곽선을 뺀 자리에 놓인 판의 밑면이다. 처마와 발코니는 외곽선 밖이라 들지 않는다. 판이 없는 자리(벽의 머리 · 채광창)는 넓이만 따로 준다
 * - 뒤에 쌓인 것: 면에서 안으로 곧게 들어가며 만나는 부재들. 15 cm보다 좁은 틈은 공기층이고, 그보다 넓으면 방이다. 외벽과 단열재를 따로 그린 모형에서도 둘을 한 부위로 본다.
 *   부재의 두께만큼 지나지 않은 자리(직각으로 닿은 벽의 끝, 바닥판이 닿은 데)는 그 부재의 가장 가까운 자리와 같은 부위로 본다
 * - 땅: 넣은 높이보다 낮은 벽면, 그 높이에서 0.6 m 위까지에 밑면이 있고 아래층이 없는 바닥(결정 2026-12-26: 흙을 돋운 1층 바닥을 띄운 바닥으로 보지 않는다)
 * - 난방하지 않는 방: 이름으로 고른 방. 난방하는 쪽과 가르는 벽과 바닥은 그 방 쪽의 면에서 재고, 그 방의 바깥벽과 지붕과 바닥은 뺀다. 지붕과 바닥에서 그 방을 두른 벽의 머리와 밑(60 cm까지)은 그 방의 것이고, 난방하는 방과 가르는 벽은 난방하는 쪽의 것이다
 * - 이음의 길이: 벽면에 드러난 바닥판의 옆면과 보는 가로로, 기둥은 세로로 잰 길이(같은 데를 두 번 세지 않는다). 밖으로 이어진 바닥판은 외곽선 가운데 5 cm 밖도 그 층의 바닥판인 만큼이다
 * - 이음의 자리(114차): 벽면의 어디인지와 위와 아래에 건물이 이어지는지를 함께 준다. 방마다의 열손실(lossseams.ts)이 닿은 방에 나눈다. 바닥판 밑에 놓인 보의 위와, 바닥판 위로 솟은 보의 아래는 바닥판이 막은 것이다. 바닥판이 보의 옆에 닿았으면 두 층에 다 닿는다
 * - 일의 양: 부재의 겉면을 재는 일(moldgauge.ts), 남은 면의 조각마다 곁의 부재의 삼각형의 수, 층마다 그 층의 판의 수
 */
import { triangulateRegion as triangulate } from '../ifc/geom/mesh';
import { loopArea } from './beyond';
import { patchesOf } from './areagauge';
import type { Soup } from './clashgeom';
import { gaugeMolds } from './moldgauge';
import type { Paced } from './plancut';
import { areaOf, Cover, loopsIn, outlineOf, segsOf, shadowIn, type Loops, type Segs } from './planarea';
import type { Cold, Part, Seam } from './thermbook';

type V3 = [number, number, number];
export interface ThermBody {
  kind: 'wall' | 'slab' | 'roof' | 'column' | 'beam' | 'skin' | 'other' | 'none';
  solids: readonly Soup[];
  /** 겹친 면을 먼저 갖는 차례(작을수록) */
  rank: number;
  /** 적힌 두께나 잰 두께(m) */
  thick?: number;
  /** 눕힌 마감(지붕의 단열재 · 바닥의 마감): 옆에 드러난 것은 벽이 아니다 */
  flat?: true;
  /** 천장: 지붕으로 보지 않는다 */
  ceiling?: true;
}
export interface ThermLevel {
  z: number;
  /** 같은 건물의 바로 위층의 바닥. 없으면 Infinity */
  top: number;
  /** 바깥 면의 고리들. 재지 못했으면 null */
  outer: Loops | null;
  /** 바로 위층과 아래층의 차례. 없으면 -1 */
  up: number;
  down: number;
  /** 난방하지 않는 방들과, 그 밖의 방들의 그림자 */
  cool: Segs;
  warm: Segs;
}
/** 문이나 창 하나: 가운데 자리와 보는 쪽(어느 쪽이 밖인지는 모른다), 넓이와 둘레 */
export interface ThermHole {
  at: V3;
  dir: V3;
  w: number;
  h: number;
  /** 폭과 높이를 재는 두 방향(107차 — 열손실이 창의 자리를 방의 면에 비춘다) */
  sides?: readonly [V3, V3];
}
/** 유리벽 하나의 삼각형들(아홉 수씩) */
export type Glass = Float64Array;

/** 뒤에 쌓인 것: 부재의 차례와, 공기층의 두께(음수) */
export type Stack = readonly number[];
export interface ThermFace {
  part: Part;
  cold: Cold;
  level: number;
  /** 북쪽에서 시계 방향으로 여덟 쪽. 눕힌 면이면 -1 */
  way: number;
  area: number;
  /** 면을 이루는 부재(창 · 문 · 유리벽이면 그 차례) */
  body: number;
  stack: Stack | null;
  /** 화면에 칠할 삼각형들 */
  P: number[];
}
/** 이음의 한 조각이 놓인 벽면(114차): n은 밖을 보는 쪽(위에서 본), at은 그 쪽으로 잰 자리, u는 [-n의 y, n의 x]를 따라, z는 높이. up과 down은 그 위와 아래로 건물이 이어지는지 */
export interface SeamSpot {
  n: readonly [number, number];
  at: number;
  u: readonly [number, number];
  z: readonly [number, number];
  up: boolean;
  down: boolean;
}
export interface ThermFound {
  faces: ThermFace[];
  /** 창과 문의 둘레에는 자리가 없다 */
  seams: { seam: Seam; level: number; long: number; body: number; spots?: SeamSpot[] }[];
  /** 판이 덮지 않은 지붕 자리와 바닥 자리의 넓이: 층마다 */
  open: { roof: number; floor: number }[];
  /** 외곽선이나 도형을 셈하지 못해 재지 못한 층들의 차례와, 바로 위나 아래의 층을 재지 못해 지붕이나 바닥을 모르는 층들 */
  lost: number[];
  veiled: number[];
  /** 어느 쪽이 밖인지 알 수 없어 넣지 않은 창과 문의 차례 */
  inner: number[];
  /** 난방하지 않는 방의 바깥면이라 뺀 부재들과 창과 문들: 두르는 면이 아니지만 밖에는 닿는다 */
  idle: { bodies: number[]; holes: number[] };
}
export interface ThermSite {
  bodies: readonly ThermBody[];
  levels: readonly ThermLevel[];
  holes: readonly ThermHole[];
  glasses: readonly { P: Glass; level: number }[];
  /** 땅의 높이(장면 m) */
  ground: number;
  /** 북쪽(장면의 x, y) */
  north: readonly [number, number];
}

const OFF = 0.05;
const CAVITY = 0.15;
const DEEP = 1.5;
/** 두께가 같다고 보는 차이(m) */
const SAME = 5e-3;
const RAISED = 0.6;
const LEAST = 1e-6;
/** 판의 윗면으로 보는 기울기(법선의 z) */
const FLAT = 0.1;

const sub = (a: ArrayLike<number>, b: ArrayLike<number>): V3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const cross = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const past = (p: Readonly<V3>, d: Readonly<V3>, t: number): V3 => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
const segsAll = (loops: Loops): Segs => loops.reduce<Segs>((l, p) => segsOf(p, l), []);

/** 볼록한 조각에서 f가 0보다 크거나 같은 데만 */
function clip(ring: readonly V3[], f: (p: V3) => number): V3[] {
  const out: V3[] = [];
  const v = ring.map(f);
  ring.forEach((p, i) => {
    const j = (i + 1) % ring.length;
    if (v[i]! >= 0) out.push(p);
    if ((v[i]! > 0 && v[j]! < 0) || (v[i]! < 0 && v[j]! > 0)) out.push(past(p, sub(ring[j]!, p), v[i]! / (v[i]! - v[j]!)));
  });
  return out;
}
const ringArea = (ring: readonly V3[]): number => {
  const s: V3 = [0, 0, 0];
  for (let i = 1; i + 1 < ring.length; i++) ((c) => ((s[0] += c[0]), (s[1] += c[1]), (s[2] += c[2])))(cross(sub(ring[i]!, ring[0]!), sub(ring[i + 1]!, ring[0]!)));
  return Math.hypot(...s) / 2;
};
/** 한쪽으로 치우친 안쪽의 점: 반직선이 삼각형의 변을 스치지 않게 */
const midOf = (ring: readonly V3[]): V3 => {
  const w = ring.map((_, i) => 1 + 0.137 * ((i * 7) % 5));
  const s = w.reduce((a, b) => a + b, 0);
  return [0, 1, 2].map((k) => ring.reduce((m, p, i) => m + (p[k]! * w[i]!) / s, 0)) as V3;
};

/** 겹치는 구간들을 이은 길이 */
function joined(spans: [number, number][]): number {
  let [sum, end] = [0, -Infinity];
  for (const [a, z] of spans.sort((p, q) => p[0] - q[0])) {
    if (z <= end) continue;
    sum += z - Math.max(a, end);
    end = z;
  }
  return sum;
}

/** 부재들 속을 곧게 지나는 셈. 방마다의 열손실(lossgauge.ts)도 쓴다 */
export class Rays {
  private readonly solids: { s: Soup; body: number }[];
  constructor(readonly bodies: readonly ThermBody[]) {
    this.solids = bodies.flatMap((b, body) => (b.kind === 'none' ? [] : b.solids.map((s) => ({ s, body }))));
  }
  /** p에서 d로 reach까지 만나는 부재들: 들어간 데와 나온 데 */
  through(p: Readonly<V3>, d: Readonly<V3>, reach: number): { body: number; from: number; to: number }[] {
    const q = past(p, d, reach);
    const [lo, hi] = [[0, 1, 2].map((k) => Math.min(p[k]!, q[k]!) - 1e-6), [0, 1, 2].map((k) => Math.max(p[k]!, q[k]!) + 1e-6)];
    const by = new Map<number, [number, number][]>();
    for (const { s, body } of this.solids) {
      const B = s.box;
      if (B[0]! > hi[0]! || B[3]! < lo[0]! || B[1]! > hi[1]! || B[4]! < lo[1]! || B[2]! > hi[2]! || B[5]! < lo[2]!) continue;
      const hits: number[] = [];
      for (let o = 0; o < s.P.length; o += 9) {
        const a: V3 = [s.P[o]!, s.P[o + 1]!, s.P[o + 2]!];
        const [u, v] = [sub([s.P[o + 3]!, s.P[o + 4]!, s.P[o + 5]!], a), sub([s.P[o + 6]!, s.P[o + 7]!, s.P[o + 8]!], a)];
        const n = cross(u, v);
        const det = -dot(d, n);
        if (Math.abs(det) < 1e-14) continue;
        const w = sub(p, a);
        const t = dot(w, n) / det;
        if (t < -10 || t > 100) continue;
        const e = cross(w, d as V3);
        const [y, z] = [dot(v, e) / det, -dot(u, e) / det];
        if (y >= 0 && z >= 0 && y + z <= 1) hits.push(t);
      }
      hits.sort((x, y) => x - y);
      // 두 삼각형이 나눠 쓰는 변에서 두 번 만난 것은 하나로
      const once = hits.filter((t, i) => !i || t - hits[i - 1]! > 1e-7);
      for (let i = 0; i + 1 < once.length; i += 2) if (once[i + 1]! > 0 && once[i]! < reach) (by.get(body) ?? by.set(body, []).get(body)!).push([Math.max(0, once[i]!), once[i + 1]!]);
    }
    return [...by].flatMap(([body, l]) => l.map(([from, to]) => ({ body, from, to }))).sort((a, b) => a.from - b.from || a.to - b.to);
  }
  /** 양옆이 모두 막혀 폭이 공기층보다 좁은 자리인지 */
  tight(p: Readonly<V3>, side: Readonly<V3>): boolean {
    const [a, b] = [side, side.map((v) => 0 - v) as V3].map((d) => this.through(p, d, CAVITY)[0]?.from ?? Infinity) as [number, number];
    return a + b < CAVITY;
  }
  /** 상자에 걸친 입체들 */
  beside(lo: readonly number[], hi: readonly number[]): Soup[] {
    return this.solids.flatMap(({ s: { box: B }, s }) => (B[0]! > hi[0]! || B[3]! < lo[0]! || B[1]! > hi[1]! || B[4]! < lo[1]! || B[2]! > hi[2]! || B[5]! < lo[2]! ? [] : [s]));
  }
  /** 면의 뒤에 쌓인 것. 부재의 두께만큼 지나지 않았거나 끝이 없으면 sure가 거짓이다. deep은 다 지난 깊이 */
  behind(p: Readonly<V3>, inward: Readonly<V3>): { stack: number[]; sure: boolean; deep: number } {
    const list = this.through(past(p, inward, -0.01), inward, DEEP + 0.5);
    const stack: number[] = [];
    let end = 0.01;
    let sure = true;
    for (const { body, from, to } of list) {
      if (to <= end + 1e-4) continue;
      if (from - end >= CAVITY) break;
      if (from - end > 3e-3) stack.push(end - from);
      const { thick } = this.bodies[body]!;
      if (thick !== undefined && Math.abs(to - from - thick) > SAME) sure = false;
      stack.push(body);
      end = to;
      if (end > DEEP) return { stack, sure: false, deep: end - 0.01 };
    }
    return { stack, sure: sure && stack.length > 0, deep: end - 0.01 };
  }
}

/** 층의 외곽선과 난방하지 않는 방에 견주는 셈 */
class Zones {
  private readonly outs: (Cover | null)[];
  private readonly cools: Cover[];
  /** 층의 바닥판이 바닥의 밑으로 내려온 깊이 */
  private readonly slab: number[];
  constructor(readonly levels: readonly ThermLevel[], bodies: readonly ThermBody[]) {
    this.outs = levels.map((l) => l.outer && new Cover(segsAll(l.outer)));
    this.cools = levels.map((l) => new Cover(l.cool));
    const decks = bodies.filter((b) => b.kind === 'slab' || b.kind === 'roof').flatMap((b) => b.solids);
    this.slab = levels.map((l) => decks.reduce((m, s) => (s.box[5]! > l.z - 0.3 && s.box[5]! < l.z + 0.3 && s.box[2]! > l.z - 0.8 ? Math.max(m, l.z - s.box[2]!) : m), 0));
  }
  /** 그 자리가 든 층(외곽선의 안). 바닥판의 두께만큼 밑도 그 층이다. 없으면 -1 */
  at(x: number, y: number, z: number): number {
    const own = this.levels.findIndex((l, i) => z >= l.z - this.slab[i]! - 1e-6 && z < l.top - (l.up >= 0 ? this.slab[l.up]! : 0) - 1e-6 && !!this.outs[i]?.has(x, y));
    return own >= 0 ? own : this.levels.findIndex((l, i) => z >= l.z && z < l.top && !!this.outs[i]?.has(x, y));
  }
  cool(level: number, x: number, y: number): boolean {
    return this.cools[level]!.segs.length > 0 && this.cools[level]!.has(x, y);
  }
  /** 그 층의 외곽선 안인지(높이와 상관없이) */
  over(i: number, x: number, y: number): boolean {
    return !!this.outs[i]?.has(x, y);
  }
  outline(i: number): Segs {
    return this.outs[i]?.segs as Segs | undefined ?? [];
  }
}

/** 판의 윗면(up)이나 밑면을 평면마다 */
interface Slope {
  body: number;
  n: V3;
  /** 평면 위의 점 */
  p: V3;
  segs: Segs;
  mid: number;
}
function slopesOf(bodies: readonly ThermBody[], up: 1 | -1): Slope[] {
  const out: Slope[] = [];
  bodies.forEach((b, body) => {
    if ((b.kind !== 'slab' && b.kind !== 'roof' && b.kind !== 'skin') || b.ceiling) return;
    for (const s of b.solids) {
      const by = new Map<string, { n: V3; p: V3; T: number[] }>();
      for (let t = 0; t < s.n; t++) {
        const n: V3 = [s.N[t * 3]!, s.N[t * 3 + 1]!, s.N[t * 3 + 2]!];
        if (n[2] * up < FLAT) continue;
        const p: V3 = [s.P[t * 9]!, s.P[t * 9 + 1]!, s.P[t * 9 + 2]!];
        const key = [...n.map((v) => Math.round(v * 2e3)), Math.round(dot(n, p) * 500)].join();
        const own = by.get(key) ?? { n, p, T: [] };
        by.set(key, own);
        own.T.push(t * 9, t * 9 + 3, t * 9 + 6);
      }
      for (const { n, p, T } of by.values()) {
        const segs = shadowIn(s.P, T);
        if (segs.length) out.push({ body, n, p, segs, mid: T.reduce((m, i) => m + s.P[i + 2]!, 0) / T.length });
      }
    }
  });
  return out.sort((a, b) => (b.mid - a.mid) * up);
}
const heightOn = ({ n, p }: Slope, x: number, y: number): number => p[2] - (n[0] * (x - p[0]) + n[1] * (y - p[1])) / n[2];

/** 고리들의 속에 고르게 흩은 점들. 좁은 자리면 변에서 조금 들어간 점 */
function spotsIn(loops: Loops): [number, number][] {
  const c = new Cover(segsAll(loops));
  const all = loops[0]!;
  const [xs, ys] = [all.filter((_, i) => !(i % 2)), all.filter((_, i) => i % 2)];
  const [x0, x1, y0, y1] = [xs.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b)), ys.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.max(a, b))];
  const out: [number, number][] = [];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) ((x, y) => c.has(x, y) && out.push([x, y]))(x0 + ((x1 - x0) * (i + 0.41 + 0.013 * j)) / 6, y0 + ((y1 - y0) * (j + 0.43 + 0.017 * i)) / 6);
  if (out.length >= 3) return out;
  for (const by of [0.31, 0.11, 0.03, 0.01]) for (const l of loops) for (let i = 0, j = l.length - 2; i < l.length; j = i, i += 2) {
    const [dx, dy] = [l[i]! - l[j]!, l[i + 1]! - l[j + 1]!];
    const long = Math.hypot(dx, dy);
    if (long < 0.02 || out.length > 12) continue;
    const at: [number, number] = [l[j]! + dx * 0.47 - (dy / long) * by, l[j + 1]! + dy * 0.47 + (dx / long) * by];
    if (c.has(...at)) out.push(at);
  }
  return out;
}

export function* gaugeTherm({ bodies, levels, holes, glasses, ground, north }: ThermSite): Paced<ThermFound> {
  const zones = new Zones(levels, bodies);
  const rays = new Rays(bodies);
  const found: ThermFound = { faces: [], seams: [], open: levels.map(() => ({ roof: 0, floor: 0 })), lost: levels.flatMap((l, i) => (l.outer ? [] : [i])), veiled: [], inner: [], idle: { bodies: [], holes: [] } };
  const tops = slopesOf(bodies, 1);
  const unders = slopesOf(bodies, -1);
  const wayOf = (x: number, y: number): number => ((a) => ((Math.round((a * 4) / Math.PI) % 8) + 8) % 8)(Math.atan2(north[0], north[1]) * -1 + Math.atan2(x, y));

  // ───────── 벽면 ─────────
  const pieces: { body: number; n: V3; ring: V3[] }[] = [];
  yield* gaugeMolds(bodies.map((b) => ({ solids: b.solids, rank: b.rank, own: b.kind !== 'none' })), { ground: -1e9, floor: -1e9 }, (body, { face }, P) => {
    if (face === 'ground') return;
    for (let o = 0; o + 8 < P.length; o += 9) {
      const ring = [0, 3, 6].map((k): V3 => [P[o + k]!, P[o + k + 1]!, P[o + k + 2]!]);
      const n = cross(sub(ring[1]!, ring[0]!), sub(ring[2]!, ring[0]!));
      const l = Math.hypot(...n);
      if (l > 1e-10 && Math.abs(n[2]) < 0.7 * l) pieces.push({ body, n: n.map((v) => v / l) as V3, ring });
    }
  });
  /** 층이 바뀌는 높이와 땅의 높이 */
  const cuts = [...new Set([ground, ...levels.flatMap((l) => [l.z])])].sort((a, b) => a - b);
  const covers = new Map<Slope, Cover>();
  const coverOf = (s: Slope): Cover => covers.get(s) ?? (covers.set(s, new Cover(s.segs)), covers.get(s)!);
  /** 위에 층이 없는 자리에서 지붕판의 윗면. 안으로 조금씩 들어가며 찾는다 */
  const lid = (level: number, p: V3, inward: V3): Slope | null => {
    if (levels[level]!.up >= 0 && zones.outline(levels[level]!.up).length) {
      const q = past(p, inward, OFF);
      if (zones.over(levels[level]!.up, q[0], q[1])) return null;
    }
    // 곧은 안쪽부터, 귀에서는 그 곁까지 둘러본다
    const side: V3 = [0 - inward[1], inward[0], 0];
    for (const by of [0, 1, -1]) for (const d of [0.3, 0.6, 1]) {
      const q = past(past(p, inward, d), side, by * d);
      const own = tops.find((t) => t.mid > levels[level]!.z + 1 && (levels[level]!.up < 0 || t.mid < levels[level]!.top + 0.6) && coverOf(t).has(q[0], q[1]));
      if (own) return own;
    }
    return null;
  };
  /**
   * 조각을 뒤에 있는 것이 달라질 수 있는 자리에서 나눈다: 곁의 부재의 꼭짓점과 높이, 외곽선과 난방하지 않는 방의 귀. 그래서 나눈 조각 하나의 뒤는 어디서나 같다.
   * 나란한 벽 둘의 겉에 걸친 긴 외장벽도, 창이 난 안쪽 벽도 자리마다 제 뒤를 본다
   */
  const split = (ring: V3[], flat: V3): V3[][] => {
    const u: V3 = [0 - flat[1], flat[0], 0];
    const [us, zs, ds] = [ring.map((p) => dot(p, u)), ring.map((p) => p[2]), ring.map((p) => dot(p, flat))];
    const [u0, u1, z0, z1, d] = [Math.min(...us), Math.max(...us), Math.min(...zs), Math.max(...zs), Math.max(...ds)];
    const [cu, cz] = [new Set<number>(), new Set<number>(cuts)];
    const near = (x: number, y: number): void => {
      const [a, b] = [x * u[0] + y * u[1], d - (x * flat[0] + y * flat[1])];
      if (a > u0 && a < u1 && b > -2 * OFF && b < DEEP) cu.add(a);
    };
    const corners = [u0, u1].flatMap((a) => [d, d - DEEP].map((b) => [a * u[0] + b * flat[0], a * u[1] + b * flat[1]] as const));
    const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
    for (const s of rays.beside([Math.min(...xs), Math.min(...ys), z0], [Math.max(...xs), Math.max(...ys), z1])) {
      for (let o = 0; o < s.P.length; o += 3) near(s.P[o]!, s.P[o + 1]!), cz.add(s.P[o + 2]!);
    }
    for (const [i, l] of levels.entries()) {
      if (l.z > z1 + 1 || l.top < z0) continue;
      for (const segs of [zones.outline(i), l.cool]) for (let k = 0; k + 3 < segs.length; k += 4) {
        near(segs[k]!, segs[k + 1]!);
        // 면의 직선을 가로지르는 선
        const [b0, b1] = [d - (segs[k]! * flat[0] + segs[k + 1]! * flat[1]), d - (segs[k + 2]! * flat[0] + segs[k + 3]! * flat[1])];
        if (b0 * b1 < 0) ((t) => near(segs[k]! + (segs[k + 2]! - segs[k]!) * t, segs[k + 1]! + (segs[k + 3]! - segs[k + 1]!) * t))(b0 / (b0 - b1));
      }
    }
    let out = [ring];
    const parted = (list: Set<number>, lo: number, hi: number, of: (p: V3) => number): void => {
      let last = lo;
      for (const c of [...list].sort((a, b) => a - b)) {
        // 1 cm보다 좁은 조각은 만들지 않는다
        if (c - last < 0.01 || hi - c < 0.01) continue;
        last = c;
        out = out.flatMap((r) => [clip(r, (p) => c - of(p)), clip(r, (p) => of(p) - c)].filter((r) => r.length >= 3 && ringArea(r) > LEAST));
      }
    };
    parted(cu, u0, u1, (p) => dot(p, u));
    parted(cz, z0, z1, (p) => p[2]);
    return out;
  };
  const vague: Placed[] = [];
  const sures: Placed[] = [];
  const spans = new Map<string, { seam: Seam; level: number; body: number; list: { f: ThermFace; span: [number, number]; spot: Bare }[] }>();
  /** 보의 위(way 1)나 아래(-1)가 바닥판에 막혔는지: 바로 그쪽에 바닥판이 놓였고, 그 끝에서 옆에 닿은 바닥판은 없다 */
  const capped = (at: V3, inward: V3, way: 1 | -1): boolean => {
    const plate = (body: number): boolean => ((k) => k === 'slab' || k === 'roof')(bodies[body]!.kind);
    const [own, next] = rays.through(at, [0, 0, way], 5);
    if (!own || own.from > 1e-3 || !next || next.from > own.to + 0.02 || !plate(next.body)) return false;
    const [, beside] = rays.through([at[0], at[1], at[2] + way * (own.to - 0.03)], inward, 3).filter((x, i, l) => !i || x.from >= l[0]!.to - 0.02);
    return !beside || !plate(beside.body);
  };
  /** 그 높이 위로 건물이 이어지는지. 맨 위층은 위의 끝이 없으므로, 그 위에 덮은 것이 있어야 이어진 것이다(지붕판의 위는 밖이다) */
  const topped = (q: Readonly<V3>, inward: V3, high: number): boolean => {
    const level = zones.at(q[0], q[1], high + 0.5);
    if (level < 0) return false;
    if (levels[level]!.top < Infinity) return true;
    return rays.through([q[0] + inward[0] * 0.5, q[1] + inward[1] * 0.5, high + 0.5], [0, 0, 1], 30).some((x) => !['wall', 'column'].includes(bodies[x.body]!.kind));
  };
  /** 그 자리의 위와 아래로 건물이 이어지는지 */
  const ends = ({ n, at, u, z: [low, high] }: Bare, beam: boolean): Pick<SeamSpot, 'up' | 'down'> => {
    const mid = (u[0] + u[1]) / 2;
    const inward: V3 = [0 - n[0], 0 - n[1], 0];
    const q: V3 = [n[0] * (at - OFF) - n[1] * mid, n[1] * (at - OFF) + n[0] * mid, (low + high) / 2];
    return { up: topped(q, inward, high) && !(beam && capped(q, inward, 1)), down: zones.at(q[0], q[1], low - 0.5) >= 0 && !(beam && capped(q, inward, -1)) };
  };
  /** 45°보다 선 지붕의 윗면(1 m 안에 나란한 밑면이 있는 것 — 판의 끝을 직각으로 자른 면은 아니다): 지붕으로 센다. 옆에서 보면 벽면 같아, 전에는 외곽선에 걸친 5 cm를 드러난 옆면으로 한 번 더 셌다(118차) */
  const steep = tops.filter((t) => t.n[2] < 0.7 && unders.some((u) => u.body === t.body && dot(u.n, t.n) < -0.9999 && dot(t.n, sub(t.p, u.p)) < 1));
  const pitched = (body: number, n: V3, p: V3): boolean => steep.some((t) => t.body === body && dot(t.n, n) > 0.9999 && Math.abs(dot(t.n, sub(p, t.p))) < SAME);
  let work = 0;
  for (const { body, n, ring } of pieces) {
    if (!(++work & 0x1f)) yield;
    if (pitched(body, n, ring[0]!)) continue;
    const flat = ((l) => [n[0] / l, n[1] / l, 0] as V3)(Math.hypot(n[0], n[1]));
    const inward = flat.map((v) => 0 - v) as V3;
    // 밖에 닿은 데가 하나도 없는 안벽의 면은 나누지 않는다
    if (!ring.concat([midOf(ring)]).some((p) => ((o) => ((l) => l < 0 || zones.cool(l, o[0], o[1]))(zones.at(o[0], o[1], p[2])))(past(p, flat, OFF)))) continue;
    for (const part of split(ring, flat)) {
      const kind = bodies[body]!.kind;
      const c = midOf(part);
      const [o, q] = [past(c, flat, OFF), past(c, inward, OFF)];
      let level = zones.at(q[0], q[1], c[2]);
      // 외곽선은 벽에서 재므로, 벽의 밖에 따로 그린 마감과 단열재는 외곽선의 밖이다: 거기 붙어 안으로 이어지는 것이면 두르는 면이다
      let loose = false;
      if (level < 0 && kind !== 'slab' && kind !== 'roof') {
        const own = rays.behind(c, n.map((v) => 0 - v) as V3);
        const at = past(c, inward, own.deep - OFF);
        level = zones.at(at[0], at[1], c[2]);
        if (!own.sure) loose = true;
        // 귀를 돌아 나간 마감: 곧은 뒤에는 벽이 없다. 이어진 것인지는 settle이 본다
        if (level < 0 && !own.sure) for (const s of [0.3, -0.3]) if (level < 0) ((p) => (level = zones.at(p[0], p[1], c[2])))(past(past(c, inward, 0.3), [0 - flat[1], flat[0], 0], s)), (loose = true);
      }
      if (level < 0) continue;
      const far = zones.at(o[0], o[1], c[2]);
      const cool = far >= 0;
      if (cool && !zones.cool(far, o[0], o[1])) continue;
      // 바로 앞에 다른 겹이 있으면 두 겹 벽의 사이다: 바깥 겹의 면만 센다. 기운 처마의 밑은 겹이 아니다
      if (!cool && rays.through(past(c, flat, 1e-3), flat, CAVITY).some((x) => ((b) => b.kind === 'wall' || b.kind === 'other' || (b.kind === 'skin' && !b.flat))(bodies[x.body]!))) continue;
      let own = part;
      if (!cool) {
        const roof = lid(level, c, inward);
        if (roof) own = clip(part, (p) => ((x) => heightOn(roof, x[0], x[1]) - p[2])(past(p, inward, 0.3)));
        if (own.length < 3 || ringArea(own) < LEAST) continue;
      }
      const mid = midOf(own);
      const { stack, sure: whole, deep } = rays.behind(mid, n.map((v) => 0 - v) as V3);
      const back = past(mid, inward, deep + 0.1);
      // 귀에서 두 겹 벽 사이의 좁은 틈으로 빠진 것은 방에 닿은 것이 아니다
      const sure = whole && !rays.tight(back, [0 - flat[1], flat[0], 0]);
      const inside = sure ? zones.at(back[0], back[1], mid[2]) : -1;
      const face: ThermFace = {
        part: kind === 'wall' || (kind === 'skin' && !bodies[body]!.flat) || kind === 'other' ? 'wall' : 'edge', cold: cool ? 'cool' : mid[2] < ground ? 'ground' : 'air', level,
        way: cool ? -1 : wayOf(flat[0], flat[1]), area: ringArea(own), body, stack: sure ? stack : null, P: own.slice(2).flatMap((p, k) => [...own[0]!, ...own[k + 1]!, ...p]),
      };
      const placed: Placed = { face, box: boxOn(own), ...(loose ? { loose } : {}) };
      if (!sure || loose) (face.stack = null), vague.push(placed);
      else {
        if (cool ? inside < 0 || zones.cool(inside, back[0], back[1]) : inside >= 0 && zones.cool(inside, back[0], back[1])) face.stack = [];
        sures.push(placed);
      }
      found.faces.push(face);
      if (face.part !== 'edge' || face.cold !== 'air' || kind === 'skin') continue;
      const seam: Seam = kind === 'column' ? 'column' : kind === 'beam' ? 'beam' : 'slab';
      const u = seam === 'column' ? null : ([0 - flat[1], flat[0], 0] as V3);
      const ks = own.map((p) => (u ? dot(p, u) : p[2]));
      const [us, zs] = [own.map((p) => p[1] * flat[0] - p[0] * flat[1]), own.map((p) => p[2])];
      const z: [number, number] = [Math.min(...zs), Math.max(...zs)];
      const spot: Bare = { n: [flat[0], flat[1]], at: dot(c, flat), u: [Math.min(...us), Math.max(...us)], z };
      // 보의 옆에 바닥판이 닿으면 보의 면이 두 층에 걸친다: 층마다 따로 세지 않고 아래층의 것으로 한 번만(114차 — 전에는 그 길이를 두 번 셌다)
      const key = `${seam} ${body} ${seam === 'beam' ? '' : level} ${u ? `${Math.round(Math.atan2(flat[1], flat[0]) * 100)} ${Math.round(dot(c, flat) * 50)}` : ''}`;
      const run = spans.get(key) ?? spans.set(key, { seam, level, body, list: [] }).get(key)!;
      if (levels[level]!.z < levels[run.level]!.z) run.level = level;
      run.list.push({ f: face, span: [Math.min(...ks), Math.max(...ks)], spot });
    }
  }
  settle(sures, vague);
  // 난방하지 않는 방의 바깥면에 드러난 것은 이음으로 세지 않는다
  for (const { list, ...s } of spans.values()) ((own) => ((long) => long > 1e-3 && found.seams.push({ ...s, long, spots: evened(own.map((x) => x.spot), s.seam === 'column').map((x) => ({ ...x, ...(s.seam === 'column' ? { up: true, down: true } : ends(x, s.seam === 'beam')) })) }))(joined(own.map((x) => [...x.span]))))(list.filter(({ f }) => !f.stack || f.stack.length));

  /** 이 면의 바로 뒤(1 m)에 놓인 다른 판들의 그림자 */
  const shades = new Map<number, Segs>();
  const behind = (s: Slope, up: 1 | -1): [number, Segs][] => bodies.flatMap((b, k): [number, Segs][] => {
    if (k === s.body || (b.kind !== 'slab' && b.kind !== 'roof' && b.kind !== 'skin') || !b.solids.some(({ box }) => (up > 0 ? box[5]! < s.mid + 0.3 && box[5]! > s.mid - 1 : box[2]! > s.mid - 0.3 && box[2]! < s.mid + 1))) return [];
    if (!shades.has(k)) shades.set(k, b.solids.flatMap((x) => shadowIn(x.P, Array.from({ length: x.P.length / 3 }, (_, i) => i * 3))));
    return [[k, shades.get(k)!]];
  });
  // ───────── 지붕과 바닥 ─────────
  /** 층마다 난방하지 않는 방의 자리 */
  const idle: Segs[] = [];
  for (const l of levels) idle.push(yield* coolIn(l));
  for (const [i, l] of levels.entries()) {
    yield;
    if (!l.outer) continue;
    const own = zones.outline(i);
    const nextTo = (j: number): Segs | null => (j < 0 ? [] : levels[j]!.outer ? zones.outline(j) : null);
    for (const up of [1, -1] as const) {
      const j = up > 0 ? l.up : l.down;
      const other = nextTo(j);
      if (!other) {
        if (!found.veiled.includes(i)) found.veiled.push(i);
        continue;
      }
      const near = (s: Slope): boolean => (up > 0 ? s.mid > l.z + 1 && (l.up < 0 || s.mid < l.top + 0.6) : s.mid > l.z - 1.2 && s.mid < l.z + 0.05);
      const list = (up > 0 ? tops : unders).filter(near);
      const cool = j < 0 ? [] : levels[j]!.cool;
      // 밖에 닿는 자리와, 난방하지 않는 방에 닿는 자리
      for (const cold of cool.length ? (['out', 'cool'] as const) : (['out'] as const)) {
        const region = yield* outlineOf([own, other, idle[i]!, j < 0 ? [] : idle[j]!], (has) => has(0) && !has(2) && (cold === 'out' ? !has(1) : has(1) && has(3)));
        if (!region) {
          if (!found.lost.includes(i)) found.lost.push(i);
          continue;
        }
        let left = areaOf(region);
        if (left < 1e-4) continue;
        const done: Segs = [];
        for (const s of cold === 'out' ? list : (up > 0 ? tops : unders).filter((t) => (up > 0 ? Math.abs(t.mid - l.top) < 0.6 : near(t)))) {
          const got = yield* outlineOf([region, s.segs, done], (has) => has(0) && has(1) && !has(2));
          for (const v of s.segs) done.push(v);
          if (!got) {
            if (!found.lost.includes(i)) found.lost.push(i);
            continue;
          }
          // 뒤에 다른 판이 일부만 덮은 자리는 따로 본다
          let parts: Segs[] = [got];
          for (const [k, shade] of behind(s, up)) {
            if (k === s.body) continue;
            const next: Segs[] = [];
            for (const r of parts) {
              const [on, off] = [yield* outlineOf([r, shade], (has) => has(0) && has(1)), yield* outlineOf([r, shade], (has) => has(0) && !has(1))];
              if (on && off) next.push(...[on, off].filter((x) => areaOf(x) > 1e-4));
              else next.push(r);
            }
            parts = next;
          }
          for (const patch of parts.flatMap((r) => patchesOf(loopsIn(r)))) {
            if (patch.area < 1e-4) continue;
            left -= patch.area;
            const inward = s.n.map((v) => 0 - v) as V3;
            // 벽 위가 아니라 방 위에서 본 것을 고른다: 많은 점이 같은 답을 주는 것
            const says = new Map<string, { stack: number[]; n: number }>();
            for (const spot of spotsIn(patch.loops)) ((b) => b.sure && ((k) => says.set(k, { stack: b.stack, n: (says.get(k)?.n ?? 0) + 1 }))(b.stack.join()))(rays.behind([...spot, heightOn(s, ...spot)] as V3, inward));
            const { stack, sure } = [...says.values()].reduce<{ stack: number[]; n: number; sure: boolean }>((m, x) => (x.n > m.n ? { ...x, sure: true } : m), { stack: [], n: 0, sure: false });
            found.faces.push({
              part: up > 0 ? 'roof' : 'floor', cold: cold === 'cool' ? 'cool' : up < 0 && l.down < 0 && s.mid <= ground + RAISED ? 'ground' : up < 0 && s.mid <= ground + OFF ? 'ground' : 'air',
              level: i, way: -1, area: patch.area / Math.abs(s.n[2]), body: s.body, stack: sure ? stack : [s.body], P: roofed(patch.loops, s),
            });
          }
        }
        if (cold === 'out' && left > 0.05) found.open[i]![up > 0 ? 'roof' : 'floor'] += left;
      }
      // 밖으로 이어진 바닥판: 외곽선의 5 cm 밖도 이 층의 바닥판이다
      if (up > 0 || l.z <= ground + RAISED) continue;
      const slabs = tops.filter((s) => bodies[s.body]!.kind === 'slab' && s.mid > l.z - 0.9 && s.mid < l.z + 0.3);
      for (const s of slabs) {
        const cover = new Cover(s.segs);
        // 아래층의 지붕 위로 이어진 것은 밖으로 내민 것이 아니다
        const below = l.down < 0 ? [] : zones.outline(l.down);
        let long = 0;
        const spots: SeamSpot[] = [];
        for (let k = 0; k + 3 < own.length; k += 4) {
          const [x0, y0, x1, y1] = own.slice(k, k + 4) as [number, number, number, number];
          const size = Math.hypot(x1 - x0, y1 - y0);
          for (const [a, b] of runOut([x0, y0, x1, y1], [...s.segs, ...below], (x, y) => cover.has(x, y) && !zones.over(l.down, x, y))) {
            long += b - a;
            // 속이 왼쪽이라 밖은 오른쪽이고, u는 밖에서 보아 오른쪽 곧 토막의 방향이다
            const n = [(y1 - y0) / size, (x0 - x1) / size] as const;
            const from = y0 * n[0] - x0 * n[1];
            const mid = (a + b) / 2 / size;
            const z = [s.mid - bodies[s.body]!.solids.reduce((m, o) => Math.max(m, o.box[2]! < s.mid ? Math.min(0.5, s.mid - o.box[2]!) : 0), 0), s.mid] as const;
            const q: V3 = [x0 + (x1 - x0) * mid - n[0] * 0.3, y0 + (y1 - y0) * mid - n[1] * 0.3, 0];
            spots.push({ n, at: n[0] * x0 + n[1] * y0, u: [from + a, from + b], z, up: true, down: zones.over(l.down, q[0], q[1]) });
          }
        }
        if (long > 0.05) found.seams.push({ seam: 'balcony', level: i, long, body: s.body, spots });
      }
    }
  }

  // ───────── 창과 문과 유리벽 ─────────
  const outside = (at: V3, dir: V3): { level: number; way: number; cold: Cold; idle?: true } | null => {
    if (Math.abs(dir[2]) > 0.5) {
      const level = levels.findIndex((l, i) => at[2] > l.z + 1 && (l.up < 0 || at[2] < l.top + 0.6) && zones.outline(i).length > 0 && new Cover(zones.outline(i)).has(at[0], at[1]));
      return level < 0 ? null : { level, way: -1, cold: 'air' };
    }
    const flat = ((l) => [dir[0] / l, dir[1] / l, 0] as V3)(Math.hypot(dir[0], dir[1]));
    const sides = [1, -1].map((s) => {
      const d = flat.map((v) => v * s) as V3;
      const deep = [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1, 1.25, 1.5].find((t) => ((q) => zones.at(q[0], q[1], at[2]) < 0)(past(at, d, t)));
      const room = [0.3, 0.5, 0.8, 1.2].map((t) => past(at, d, t)).map((q) => ((z) => z >= 0 && zones.cool(z, q[0], q[1]))(zones.at(q[0], q[1], at[2]))).some(Boolean);
      return { d, deep, room };
    }) as [{ d: V3; deep: number | undefined; room: boolean }, { d: V3; deep: number | undefined; room: boolean }];
    const [a, b] = sides;
    const levelIn = (d: V3): number => [0.1, 0.3, 0.6, 1].reduce((m, t) => (m >= 0 ? m : ((q) => zones.at(q[0], q[1], at[2]))(past(at, d, t))), -1);
    if (a.deep === undefined && b.deep === undefined) {
      if (a.room === b.room) return null;
      return { level: levelIn((a.room ? b : a).d), way: -1, cold: 'cool' };
    }
    const out = (a.deep ?? Infinity) <= (b.deep ?? Infinity) ? a : b;
    const inner = out === a ? b : a;
    const level = levelIn(inner.d);
    return level < 0 ? null : { level, way: wayOf(out.d[0], out.d[1]), cold: at[2] < ground ? 'ground' : 'air', ...(inner.room ? { idle: true as const } : {}) };
  };
  for (const [i, { at, dir, w, h }] of holes.entries()) {
    const own = outside(at, dir);
    if (!own) {
      found.inner.push(i);
      continue;
    }
    if (own.idle) {
      found.idle.holes.push(i);
      continue;
    }
    found.faces.push({ part: 'window', ...own, area: w * h, body: i, stack: null, P: [] });
    if (own.cold === 'air') found.seams.push({ seam: 'frame', level: own.level, long: 2 * (w + h), body: i });
  }
  for (const [i, { P }] of glasses.entries()) {
    yield;
    const bins = new Map<number, { x: number; y: number }>();
    for (let o = 0; o + 8 < P.length; o += 9) {
      const n = cross(sub(P.subarray(o + 3, o + 6), P.subarray(o, o + 3)), sub(P.subarray(o + 6, o + 9), P.subarray(o, o + 3)));
      const s = n[0] < 0 || (n[0] === 0 && n[1] < 0) ? -1 : 1;
      const key = Math.round((Math.atan2(n[1] * s, n[0] * s) * 36) / Math.PI) % 36;
      ((b) => ((b.x += n[0] * s), (b.y += n[1] * s), bins.set(key, b)))(bins.get(key) ?? { x: 0, y: 0 });
    }
    const best = [...bins.values()].reduce((m, b) => (Math.hypot(b.x, b.y) > Math.hypot(m.x, m.y) ? b : m), { x: 0, y: 0 });
    const l = Math.hypot(best.x, best.y);
    if (!l) continue;
    const dir: V3 = [best.x / l, best.y / l, 0];
    // 그 쪽에서 본 그림자: 틀과 유리를 다 담은 넓이
    const Q = new Float64Array(P.length);
    const T: number[] = [];
    const mid: V3 = [0, 0, 0];
    for (let o = 0; o + 2 < P.length; o += 3) {
      Q[o] = P[o]! * -dir[1] + P[o + 1]! * dir[0];
      Q[o + 1] = P[o + 2]!;
      T.push(o);
      for (const k of [0, 1, 2]) mid[k]! += (P[o + k]! * 3) / P.length;
    }
    const seen = yield* outlineOf([shadowIn(Q, T)], (has) => has(0));
    const own = outside(mid, dir);
    if (own && !own.idle && seen) found.faces.push({ part: 'glass', ...own, area: areaOf(seen), body: i, stack: null, P: [...P] });
  }
  // 난방하지 않는 방의 바깥면은 뺀다
  found.idle.bodies = [...new Set(found.faces.flatMap((f) => (f.part !== 'window' && f.part !== 'glass' && f.stack && !f.stack.length && f.cold !== 'cool' ? [f.body] : [])))];
  found.faces = found.faces.filter((f) => f.part === 'window' || f.part === 'glass' || !f.stack || f.stack.length);
  return found;
}

/**
 * 난방하지 않는 방의 자리: 방의 그림자와, 그 방을 두른 벽(60 cm까지). 난방하는 방에 맞닿은 벽은 난방하는 쪽의 것이다.
 * 곧은 데는 변마다 바깥으로 넓힌 네모가, 귀는 두 끝까지 늘인 네모가 덮는다. 난방하는 방이 그려져 있지 않으면 어디까지가 벽인지 몰라 방의 그림자 그대로다
 */
function* coolIn({ cool, warm }: ThermLevel): Paced<Segs> {
  if (!cool.length || !warm.length) return cool;
  const got = yield* outlineOf([cool, grown(cool, 0), grown(warm, 0), grown(cool, 0.6), grown(warm, 0.6)], (has) => has(0) || (has(1) && !has(2)) || (has(3) && !has(4)));
  return got ?? cool;
}
/** 도형을 변마다 바깥으로 60 cm 넓힌 것(겹쳐 놓은 네모들 — 감은 수가 0보다 크면 속이다). ends는 변의 두 끝을 늘이는 길이 */
function grown(segs: Segs, ends: number): Segs {
  const out = [...segs];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [x0, y0, x1, y1] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
    const l = Math.hypot(x1 - x0, y1 - y0);
    if (l < 1e-6) continue;
    const [ux, uy] = [(x1 - x0) / l, (y1 - y0) / l];
    const [ax, ay, bx, by] = [x0 - ux * ends, y0 - uy * ends, x1 + ux * ends, y1 + uy * ends];
    // 속이 왼쪽이라 바깥은 오른쪽(uy, -ux)이다
    segsOf([ax + uy * 0.6, ay - ux * 0.6, bx + uy * 0.6, by - ux * 0.6, bx, by, ax, ay], out);
  }
  return out;
}

type Bare = Omit<SeamSpot, 'up' | 'down'>;
/** 한 이음의 조각들(삼각형마다 갈려 있다)을 면마다 고른 네모들로: 누운 것은 벽을 따라, 선 것(upright)은 높이를 따라 토막마다 그 자리에 걸친 조각들의 온 폭이다. 조각은 층의 외곽선이 꺾이는 데에서 이미 나뉘어 있어, 토막 하나의 위아래는 어디서나 같다 */
function evened(all: readonly Bare[], upright: boolean): Bare[] {
  const faces: Bare[][] = [];
  for (const s of all) ((own) => (own ? own.push(s) : faces.push([s])))(faces.find(([f]) => f!.n[0] * s.n[0] + f!.n[1] * s.n[1] > 0.9999 && Math.abs(f!.at - s.at) < 5e-3));
  return faces.flatMap((list) => {
    const [along, over] = upright ? (['z', 'u'] as const) : (['u', 'z'] as const);
    const cuts = [...new Set(list.flatMap((s) => s[along].map((v) => Math.round(v * 1e5) / 1e5)))].sort((a, b) => a - b);
    return cuts.slice(1).flatMap((b, i): Bare[] => {
      const a = cuts[i]!;
      const here = list.filter((s) => s[along][0] < (a + b) / 2 && s[along][1] > (a + b) / 2);
      const wide = here.reduce<[number, number]>((m, s) => [Math.min(m[0], s[over][0]), Math.max(m[1], s[over][1])], [Infinity, -Infinity]);
      return here.length ? [{ n: list[0]!.n, at: list[0]!.at, [along]: [a, b], [over]: wide } as unknown as Bare] : [];
    });
  });
}

/** 외곽선의 한 토막에서, 5 cm 밖이 has인 구간들(첫 끝에서 잰 길이). 토막들(segs)을 만나는 데에서 달라진다 */
function runOut([x0, y0, x1, y1]: readonly number[], segs: Segs, has: (x: number, y: number) => boolean): [number, number][] {
  const [dx, dy] = [x1! - x0!, y1! - y0!];
  const long = Math.hypot(dx, dy);
  if (long < 1e-6) return [];
  // 속이 왼쪽이라 밖은 오른쪽이다
  const [ax, ay] = [x0! + (dy / long) * OFF, y0! - (dx / long) * OFF];
  const ts = [0, 1];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [ex, ey] = [segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
    const det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-12) continue;
    const [wx, wy] = [segs[i]! - ax, segs[i + 1]! - ay];
    const [t, s] = [(wx * ey - wy * ex) / det, (wx * dy - wy * dx) / det];
    if (t > 0 && t < 1 && s >= 0 && s <= 1) ts.push(t);
  }
  ts.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 1; i < ts.length; i++) if (ts[i]! - ts[i - 1]! > 1e-9 && has(ax + (dx * (ts[i]! + ts[i - 1]!)) / 2, ay + (dy * (ts[i]! + ts[i - 1]!)) / 2)) out.push([ts[i - 1]! * long, ts[i]! * long]);
  return out;
}

interface Placed {
  face: ThermFace;
  box: number[];
  /** 외곽선의 밖에 있고 뒤도 알 수 없다: 같은 쪽을 보는 두르는 면에 이어질 때만 그 면이다(밖으로 뻗은 벽의 끝이 아니다) */
  loose?: boolean;
}
const boxOn = (ring: readonly V3[]): number[] => [0, 1, 2].map((k) => Math.min(...ring.map((p) => p[k]!))).concat([0, 1, 2].map((k) => Math.max(...ring.map((p) => p[k]!))));
const gapOf = (a: readonly number[], b: readonly number[]): number => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a[k]! - b[k + 3]!, b[k]! - a[k + 3]!)));
/**
 * 뒤를 알 수 없던 조각(귀 · 안벽이 닿은 데 · 바닥판의 옆면): 부위는 같은 부재의 가장 가까운 조각과 같다.
 * 난방하지 않는 방의 바깥면인지는 같은 쪽을 보는 가장 가까운 조각을 따른다. 두 방을 가르는 벽이 닿은 데(50 cm까지)는 난방하는 쪽이 갖는다
 */
function settle(sures: readonly Placed[], vague: readonly Placed[]): void {
  const [bodies, ways] = [new Map<string, Placed[]>(), new Map<string, Placed[]>()];
  const put = (to: Map<string, Placed[]>, key: string, p: Placed): void => void (to.get(key) ?? to.set(key, []).get(key)!).push(p);
  const wayKey = ({ level, way }: ThermFace): string => `${level} ${way}`;
  for (const p of sures) {
    if (p.face.stack!.length) put(bodies, `${p.face.body}`, p);
    put(ways, wayKey(p.face), p);
  }
  const nearest = (list: readonly Placed[] = [], to: Placed): { p: Placed; gap: number } | undefined => {
    let best: { p: Placed; gap: number } | undefined;
    for (const p of list) ((gap) => (!best || gap < best.gap) && (best = { p, gap }))(gapOf(p.box, to.box));
    return best && best.gap < DEEP ? best : undefined;
  };
  // 두르는 면에 이어진 것은 거기 이어진 다른 것까지 차례로 두르는 면이다
  let [rim, away] = [[...sures], vague.filter((v) => v.loose)];
  while (rim.length && away.length) {
    const next = away.filter((v) => rim.some((p) => wayKey(p.face) === wayKey(v.face) && gapOf(p.box, v.box) < 0.02));
    away = away.filter((v) => !next.includes(v));
    rim = next;
  }
  const lone = new Set(away);
  for (const v of vague) {
    const [warm, idle] = [true, false].map((want) => nearest(ways.get(wayKey(v.face))?.filter((p) => !!p.face.stack!.length === want), v));
    if (lone.has(v)) v.face.stack = [];
    else if (idle && !(warm && warm.gap < idle.gap + (Math.hypot(v.box[3]! - v.box[0]!, v.box[4]! - v.box[1]!) < 0.5 ? 0.5 : 1e-3))) v.face.stack = [];
    else v.face.stack = nearest(bodies.get(`${v.face.body}`), v)?.p.face.stack ?? null;
  }
}

/** 위에서 본 고리들을 평면에 올린 삼각형들(화면에 칠할 것) */
function roofed(loops: Loops, s: Slope): number[] {
  const out: number[] = [];
  // 바깥 고리 하나씩, 구멍은 그 고리에 든 것
  const ring = (l: readonly number[]): [number, number][] => Array.from({ length: l.length / 2 }, (_, i) => [l[i * 2]!, l[i * 2 + 1]!]);
  const [outer, ...voids] = [...loops].sort((a, b) => Math.abs(loopArea(b)) - Math.abs(loopArea(a)));
  if (!outer) return out;
  const pts = [...ring(outer), ...voids.flatMap(ring)];
  for (const i of triangulate({ outer: ring(outer), holes: voids.map(ring) })) ((p) => p && out.push(p[0], p[1], heightOn(s, p[0], p[1])))(pts[i]);
  return out;
}
