/**
 * 천장의 곧은 덕트와 관의 크기와 밑면을 형상에서 잰다(79차, 순수 — DOM 없음). 앱은 「덕트·배관 크기와 높이 넣기」를 켰을 때만 부른다(dxf.ts drawCut). 글을 놓는 것은 ducttags.ts.
 *
 * - 값은 그물에서 잰 바깥 크기다. 파일에 적힌 호칭(이름 · 속성 · 프로파일의 치수)은 읽지 않는다. 보온재까지 한 요소면 그 바깥이다. 둥근 것은 그물의 점이 놓인 원의 지름이다(그물의 변은 그 원보다 안쪽이다)
 * - 곧은 것: 어떤 방향으로 보아 바깥 윤곽(점들을 감싼 볼록한 꼴)의 변마다 처음부터 끝까지 면이 있는 것이다. 그러면 바깥 단면이 온 길이에서 같다. 끝이 1 mm만 얇아져도, 플랜지가 붙어도, 위가 트인 트레이도 아니다.
 *   속이 빈 것과 끝이 막히지 않은 것도 된다. 단면은 네모나 원(점이 한 원 위에 30°보다 촘촘히)이어야 한다
 * - 어느 쪽이 길이인지: 속이 빈 것과 둥근 것은 하나로 정해진다. 속이 찬 상자는 세 쪽이 모두 될 수 있고, 폭 1000에 길이 300인 토막은 긴 쪽을 길이로 잘못 보기 쉽다. 결정(2026-12-25): 이어진 토막들까지 더한 길이가
 *   폭의 네 배, 높이의 여덟 배(그쪽의 끝면에 이음쇠처럼 다른 설비가 네 귀를 맞대고 있으면 긴 변의 두 배)를 넘을 때만 정한다: 덕트의 폭은 높이의 여덟 배를 넘지 않는다고 본다. 다른 쪽도 두 배를 넘거나, 다른 쪽의 끝면에
 *   다른 설비가 맞대고 있으면 정하지 않는다(숨긴 이음쇠까지 본다)
 * - 이어진 것: 단면이 같고(0.5 mm) 나란하고(0.001) 끝면의 가운데가 1 mm 안에서 만나는 토막들이다. 두 파일에 꼭 같은 자리로 적힌 것도 하나가 된다
 * - 폭은 수평으로, 높이는 위로 잰다. 축을 따라 기울여 돌린 네모와 45°보다 가파른 것은 말하지 않는다
 * - 일의 양: 요소마다 (삼각형의 수) × (윤곽의 변의 수, 네모는 넷), 잇기는 끝의 수, 맞댄 이음쇠 찾기는 설비의 점의 수
 */
import type { ExpressId } from '../contracts';
import type { CutElement, Paced } from './plancut';

type V3 = [number, number, number];
type P2 = [number, number];
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Readonly<V3>): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const add = (a: Readonly<V3>, b: Readonly<V3>, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** 크기를 재는 클래스와, 재지 못했을 때 세는 클래스(IFC2X3의 IfcFlowSegment · IfcFlowFitting까지) */
export const SEGMENT = /Segment$/;
export const PIECE = /(Segment|Fitting)$/;

/** 한 면으로 보는 거리(m), 그물의 반올림으로 보는 거리, 단면이 같다고 보는 차이, 끝이 만났다고 보는 거리 */
const FLAT = 2e-4;
const NOISE = 2e-5;
const ALIKE = 5e-4;
const MEET = 1e-3;
/** 끝면의 네 귀가 이만큼 어긋나도 맞댄 것일 수 있다(m — 다른 쪽이 길이일 수 있는지 볼 때만) */
const ASKEW = 0.02;
/** 나란하다고 보는 각의 sin */
const PARALLEL = 1e-3;
/** 원으로 보는 가장 큰 사이각(30°에 반올림 — 그물은 원을 적어도 열둘로 나눈다) */
const ARC = 0.53;
/** 길이로 보는 비: 끝에 맞닿은 것이 있으면 긴 변의 몇 배, 없으면 폭과 높이의 몇 배부터 */
const LONG = 2;
const ALONE = [4, 8] as const;

/** 한 방향으로 곧은 꼴: 축의 방향, 두 끝면의 가운데, 단면(네모면 두 변의 길이와 방향, 원이면 지름) */
interface Prism {
  t: V3;
  ends: [V3, V3];
  long: number;
  round: boolean;
  /** 옆으로 잰 것과 위로 잰 것(원이면 둘 다 지름) */
  w: number;
  h: number;
  /** 네 귀(네모만): 가운데에서 잰 벡터 */
  corners: V3[];
  /** 폭과 높이를 말할 수 있는지(기울여 돌리지 않았다) */
  level: boolean;
}

/** 이어진 곧은 덕트나 관 하나(장면 좌표 m) */
export interface Straight {
  /** 가장 긴 토막의 번호와 클래스, 이어진 토막들 */
  id: ExpressId;
  layer: string;
  ids: ReadonlySet<ExpressId>;
  round: boolean;
  w: number;
  h: number;
  /** 두 끝면의 가운데와, 거기서의 밑면의 높이 */
  ends: [V3, V3];
  low: [number, number];
}

/** 요소의 그물들을 장면 좌표의 점(xyz)과 삼각형으로 */
export function soup(e: CutElement): { P: Float64Array; T: number[] } {
  const total = e.meshes.reduce((n, m) => n + m.positions.length, 0);
  const P = new Float64Array(total);
  const T: number[] = [];
  let from = 0;
  for (const { positions: p, indices: I, matrix: M, origin: o } of e.meshes) {
    const [ox, oy, oz] = [o?.[0] ?? 0, o?.[1] ?? 0, o?.[2] ?? 0];
    for (let i = 0; i + 2 < p.length; i += 3) {
      const [x, y, z] = [p[i]! + ox, p[i + 1]! + oy, p[i + 2]! + oz];
      for (let k = 0; k < 3; k++) P[from + i + k] = M ? M[k]! * x + M[4 + k]! * y + M[8 + k]! * z + M[12 + k]! : [x, y, z][k]!;
    }
    const count = I ? I.length : p.length / 3;
    for (let i = 0; i + 2 < count; i += 3) for (let k = 0; k < 3; k++) T.push(from + (I ? I[i + k]! : i + k) * 3);
    from += p.length;
  }
  return { P, T };
}

/** 점들을 감싼 볼록한 고리(반시계). 이웃한 두 점을 잇는 선에서 near 안에 있는 점은 뺀다 */
export function hullOf(points: P2[], near: number): P2[] {
  const list = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (l: readonly P2[]): P2[] => {
    const out: P2[] = [];
    for (const p of l) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2]!, out[out.length - 1]!];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return (out.pop(), out);
  };
  const ring = [...half(list), ...half([...list].reverse())];
  // 한 직선에 가까운 점: 가장 덜 나온 것부터
  for (;;) {
    let [least, at] = [near, -1];
    if (ring.length > 3)
      ring.forEach((p, i) => {
        const [a, b] = [ring[(i + ring.length - 1) % ring.length]!, ring[(i + 1) % ring.length]!];
        const off = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
        if (off <= least) [least, at] = [off, i];
      });
    if (at < 0) return ring;
    ring.splice(at, 1);
  }
}

/** 고리의 점이 모두 한 원에 30°보다 촘촘히 놓였으면 그 가운데와 반지름 */
function circleOf(ring: readonly P2[]): { at: P2; r: number } | null {
  if (ring.length < 12) return null;
  // (x² + y²) = 2ax + 2by + c를 가장 잘 맞추는 a · b · c. 가운데 점을 빼고 셈한다
  const n = ring.length;
  const [mx, my] = [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  let [xx, xy, yy, xz, yz] = [0, 0, 0, 0, 0];
  for (const p of ring) {
    const [x, y] = [p[0] - mx, p[1] - my];
    const z = x * x + y * y;
    [xx, xy, yy, xz, yz] = [xx + x * x, xy + x * y, yy + y * y, xz + x * z, yz + y * z];
  }
  const det = 2 * (xx * yy - xy * xy);
  if (!(det > 0)) return null;
  const at: P2 = [mx + (xz * yy - yz * xy) / det, my + (yz * xx - xz * xy) / det];
  const far = ring.map((p) => Math.hypot(p[0] - at[0], p[1] - at[1]));
  const r = far.reduce((s, v) => s + v, 0) / n;
  if (far.some((v) => Math.abs(v - r) > FLAT / 2)) return null;
  const turns = ring.map((p) => Math.atan2(p[1] - at[1], p[0] - at[0])).sort((a, b) => a - b);
  return turns.every((a, i) => (i ? a - turns[i - 1]! : a + 2 * Math.PI - turns[n - 1]!) <= ARC) ? { at, r } : null;
}

/** 요소가 곧게 뻗었다고 볼 수 있는 쪽들(맨 위 주석 「곧은 것」) */
export function prismsOf(e: CutElement): Prism[] {
  const { P, T } = soup(e);
  const at = (i: number): V3 => [P[i]!, P[i + 1]!, P[i + 2]!];
  const faces: { n: V3; area: number; v: number[] }[] = [];
  for (let i = 0; i < T.length; i += 3) {
    const v = [T[i]!, T[i + 1]!, T[i + 2]!];
    const [a, b, c] = v.map(at) as [V3, V3, V3];
    const n = cross(add(b, a, -1), add(c, a, -1));
    const l = Math.hypot(...n);
    if (l > 1e-12) faces.push({ n: [n[0] / l, n[1] / l, n[2] / l], area: l / 2, v });
  }
  if (!faces.length) return [];
  // 가장 넓은 면과, 그것에 가장 곧게 선 면(넓은 것부터)에서 세 방향
  const first = faces.reduce((m, f) => (f.area > m.area ? f : m));
  const lean = (f: (typeof faces)[number]): number => Math.hypot(...cross(f.n, first.n));
  const second = faces.reduce((m, f) => (lean(f) > lean(m) + 1e-3 || (lean(f) > lean(m) - 1e-3 && f.area > m.area) ? f : m));
  if (lean(second) < 0.5) return [];
  return [unit(cross(first.n, second.n)), first.n, second.n].flatMap((t) => prismAlong(P, faces, t) ?? []);
}

/** t를 따라 곧은지. 단면이 네모나 원이 아니어도 null */
function prismAlong(P: Float64Array, faces: readonly { n: V3; area: number; v: number[] }[], t: V3): Prism | null {
  // 축을 옆면들에 맞춘다: 짧은 면에서 얻은 방향은 긴 관의 끝에서 어긋난다
  const sides = faces.filter((f) => Math.abs(dot(f.n, t)) < 0.02);
  const [e1, e2] = ((a: V3): [V3, V3] => [a, cross(t, a)])(unit(cross(t, Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])));
  let [aa, ab, bb, ac, bc] = [0, 0, 0, 0, 0];
  for (const { n, area } of sides) {
    const [a, b, c] = [dot(n, e1), dot(n, e2), dot(n, t)];
    [aa, ab, bb, ac, bc] = [aa + area * a * a, ab + area * a * b, bb + area * b * b, ac + area * a * c, bc + area * b * c];
  }
  const det = aa * bb - ab * ab;
  if (!(det > 1e-6 * (aa + bb) ** 2)) return null;
  t = unit(add(add(t, e1, -(ac * bb - bc * ab) / det), e2, -(bc * aa - ac * ab) / det));
  if (Math.hypot(t[0], t[1]) < 1e-6) t = [0, 0, Math.sign(t[2])];
  // 단면의 옆쪽(수평)과 위쪽. 곧게 선 것은 아무 쪽이나
  const x = unit(Math.hypot(t[0], t[1]) > 1e-6 ? [-t[1], t[0], 0] : e1);
  const y = cross(t, x);
  const flat: P2[] = [];
  let [from, to] = [Infinity, -Infinity];
  const o: V3 = [P[0]!, P[1]!, P[2]!];
  for (let i = 0; i < P.length; i += 3) {
    const p: V3 = [P[i]! - o[0], P[i + 1]! - o[1], P[i + 2]! - o[2]];
    const s = dot(p, t);
    [from, to] = [Math.min(from, s), Math.max(to, s)];
    flat.push([dot(p, x), dot(p, y)]);
  }
  const long = to - from;
  if (!(long > MEET)) return null;
  /** 고리의 변마다 온 길이에 면이 있는지 */
  const full = (ring: readonly P2[], near: number): boolean => {
    const got = ring.map(() => 0);
    const lines = ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return { a, u: (b[0] - a[0]) / l, v: (b[1] - a[1]) / l, l };
    });
    for (const f of sides) {
      const q = f.v.map((i) => flat[i / 3]!);
      const i = lines.findIndex(({ a, u, v, l }) => q.every((p) => Math.abs(u * (p[1] - a[1]) - v * (p[0] - a[0])) <= near && ((s) => s >= -near && s <= l + near)(u * (p[0] - a[0]) + v * (p[1] - a[1]))));
      if (i >= 0) got[i]! += f.area;
    }
    return lines.every(({ l }, i) => got[i]! >= l * long * 0.99);
  };
  const put = (mid: P2, more: Pick<Prism, 'round' | 'w' | 'h' | 'corners' | 'level'>): Prism => {
    const c = add(add(o, x, mid[0]), y, mid[1]);
    return { t, ends: [add(c, t, from), add(c, t, to)], long, ...more };
  };
  const ring = hullOf(flat, NOISE);
  const circle = circleOf(ring);
  if (circle) return full(ring, FLAT) ? put(circle.at, { round: true, w: circle.r * 2, h: circle.r * 2, corners: [], level: true }) : null;
  const four = hullOf(ring, FLAT);
  if (four.length !== 4) return null;
  const mid: P2 = [four.reduce((s, p) => s + p[0], 0) / 4, four.reduce((s, p) => s + p[1], 0) / 4];
  // 네 귀가 가운데에서 같은 거리고 마주 보면 네모다
  const arms = four.map((p): P2 => [p[0] - mid[0], p[1] - mid[1]]);
  if (arms.some((a, i) => Math.hypot(a[0] + arms[(i + 2) % 4]![0], a[1] + arms[(i + 2) % 4]![1]) > 2 * FLAT || Math.abs(Math.hypot(...a) - Math.hypot(...arms[0]!)) > 2 * FLAT) || !full(four, FLAT)) return null;
  const [a, b] = [0, 1].map((i): P2 => [arms[i + 1]![0] - arms[i]![0], arms[i + 1]![1] - arms[i]![1]]) as [P2, P2];
  const [wide, tall] = Math.abs(a[0]) > Math.abs(a[1]) ? [a, b] : [b, a];
  return put(mid, { round: false, w: Math.hypot(...wide), h: Math.hypot(...tall), corners: arms.map((p) => add(add([0, 0, 0], x, p[0]), y, p[1])), level: Math.abs(wide[1]) <= MEET && Math.abs(tall[0]) <= MEET });
}

/** 가까이(as 안) 놓인 점을 찾는 칸들 */
export class Spots {
  private readonly bins = new Map<string, number[]>();
  private readonly points: V3[] = [];
  constructor(private readonly as: number) {}
  private keys(p: Readonly<V3>): string[] {
    const [x, y, z] = p.map((v) => [...new Set([Math.floor((v - this.as) / 0.05), Math.floor((v + this.as) / 0.05)])]) as [number[], number[], number[]];
    return x.flatMap((a) => y.flatMap((b) => z.map((c) => `${a},${b},${c}`)));
  }
  add(p: V3): void {
    const key = p.map((v) => Math.floor(v / 0.05)).join();
    const n = this.points.push(p) - 1;
    this.bins.get(key)?.push(n) ?? this.bins.set(key, [n]);
  }
  /** 넣은 차례의 번호들 */
  at(p: Readonly<V3>): number[] {
    if (!this.points.length) return [];
    return this.keys(p).flatMap((k) => this.bins.get(k)?.filter((n) => Math.hypot(...add(this.points[n]!, p, -1)) <= this.as) ?? []);
  }
}

/**
 * 설비 요소들(elements — 도면을 돌렸으면 틀로 옮긴 것)에서 곧은 덕트와 관을 재고 잇는다. near는 끝을 맞댄 것을 찾을 때만 보는 것들(숨긴 이음쇠).
 * mute는 재지 못한 덕트와 관, 이음쇠의 번호들
 */
export function* gauge(elements: readonly CutElement[], near: readonly CutElement[] = []): Paced<{ runs: Straight[]; mute: ExpressId[] }> {
  interface Node { e: CutElement; p: Prism; of: number }
  const nodes: Node[] = [];
  const own = new Map<ExpressId, number[]>();
  for (const e of elements) {
    if (!SEGMENT.test(e.layer)) continue;
    yield;
    own.set(e.id, prismsOf(e).map((p) => nodes.push({ e, p, of: nodes.length }) - 1));
  }

  // 같은 쪽으로 이어진 토막들
  const root = (n: number): number => {
    while (nodes[n]!.of !== n) n = nodes[n]!.of = nodes[nodes[n]!.of]!.of;
    return n;
  };
  const alike = (a: Prism, b: Prism): boolean =>
    a.round === b.round && Math.hypot(...cross(a.t, b.t)) <= PARALLEL && Math.abs(a.w - b.w) <= ALIKE && Math.abs(a.h - b.h) <= ALIKE && a.corners.every((p) => b.corners.some((q) => Math.hypot(...add(p, q, -1)) <= 2 * MEET));
  const tips = new Spots(MEET);
  for (const { p } of nodes) for (const v of p.ends) tips.add(v);
  for (const [n, { p }] of nodes.entries()) {
    if (n % 256 === 255) yield;
    for (const v of p.ends) for (const m of tips.at(v)) if (m >> 1 < n && alike(p, nodes[m >> 1]!.p)) nodes[root(n)]!.of = root(m >> 1);
  }
  yield;
  const groups = new Map<number, number[]>();
  nodes.forEach((_, n) => ((r) => groups.get(r)?.push(n) ?? groups.set(r, [n]))(root(n)));
  /** 이어진 것들의 축을 따른 처음과 끝: 토막의 번호와 끝의 차례 */
  const reach = new Map([...groups].map(([r, list]) => {
    const { t, ends } = nodes[r]!.p;
    let [lo, hi] = [{ s: Infinity, n: 0, k: 0 }, { s: -Infinity, n: 0, k: 0 }];
    for (const n of list) nodes[n]!.p.ends.forEach((v, k) => {
      const s = dot(add(v, ends[0], -1), t);
      if (s < lo.s) lo = { s, n, k };
      if (s > hi.s) hi = { s, n, k };
    });
    return [r, { lo, hi, long: hi.s - lo.s }];
  }));

  // 속이 찬 상자의 끝면마다 네 귀를 맞댄 다른 설비. rough는 조금 어긋나게 맞댄 것(다른 쪽이 길이일 수 있는지만 본다)
  const faces: { n: number; ids: Map<ExpressId, [exact: number, rough: number]> }[] = [];
  const corners = new Spots(ASKEW);
  const spots: V3[] = [];
  const solid = [...own.values()].filter((l) => l.length > 1).flat();
  for (const n of solid) for (const v of nodes[n]!.p.ends) {
    if (faces.length % 256 === 255) yield;
    faces.push({ n, ids: new Map() });
    for (const c of nodes[n]!.p.corners) corners.add((spots.push(add(v, c, 1)), spots[spots.length - 1]!));
  }
  if (faces.length)
    for (const e of [...elements, ...near]) {
      yield;
      const seen = new Map<number, boolean>();
      const { P } = soup(e);
      for (let i = 0; i < P.length; i += 3) {
        const p: V3 = [P[i]!, P[i + 1]!, P[i + 2]!];
        for (const c of corners.at(p)) if (!seen.get(c)) seen.set(c, Math.hypot(...add(p, spots[c]!, -1)) <= MEET);
      }
      for (const [c, exact] of seen) {
        const { ids } = faces[c >> 2]!;
        const [a, b] = ids.get(e.id) ?? [0, 0];
        ids.set(e.id, [a + Number(exact), b + 1]);
      }
    }
  const [mated, near4] = [new Set<number>(), new Set<number>()];
  for (const { n, ids } of faces) {
    const mine = groups.get(root(n))!;
    for (const [id, [exact, rough]] of ids) {
      if (rough < 4 || id === nodes[n]!.e.id || mine.some((m) => nodes[m]!.e.id === id)) continue;
      near4.add(n);
      if (exact === 4) mated.add(n);
    }
  }

  // 토막마다 어느 쪽이 길이인지
  const sure = new Set<number>();
  const good = (n: number, [w, h]: readonly [number, number]): boolean => reach.get(root(n))!.long >= Math.max(w * nodes[n]!.p.w, h * nodes[n]!.p.h) - MEET;
  for (const list of own.values()) {
    const [n, more] = list.length > 1 ? list.filter((x) => good(x, [LONG, LONG])) : list;
    if (n === undefined || more !== undefined) continue;
    if (list.length === 1 || ((mated.has(n) || good(n, ALONE)) && !list.some((x) => x !== n && near4.has(x)))) sure.add(root(n));
  }
  const runs: Straight[] = [];
  const said = new Set<ExpressId>();
  for (const r of sure) {
    const list = groups.get(r)!;
    const ids = new Set(list.map((n) => nodes[n]!.e.id));
    // 다른 쪽으로도 정해진 토막이 들었으면 어느 쪽인지 모른다
    if ([...ids].some((id) => own.get(id)!.some((n) => root(n) !== r && sure.has(root(n))))) continue;
    const { p } = nodes[r]!;
    if (!list.every((n) => nodes[n]!.p.level) || Math.abs(p.t[2]) > Math.SQRT1_2) continue;
    const most = nodes[list.reduce((m, n) => (nodes[n]!.p.long > nodes[m]!.p.long + MEET ? n : m))]!;
    const { lo, hi } = reach.get(r)!;
    const rise = Math.sqrt(1 - p.t[2] ** 2) / 2;
    const ends = [lo, hi].map(({ n, k }) => nodes[n]!.p.ends[k]!) as [V3, V3];
    const low = [lo, hi].map(({ n, k }) => nodes[n]!.p.ends[k]![2] - nodes[n]!.p.h * rise) as [number, number];
    runs.push({ id: most.e.id, layer: most.e.layer, ids, round: p.round, w: most.p.w, h: most.p.h, ends, low });
    ids.forEach((id) => said.add(id));
  }
  return { runs, mute: elements.flatMap((e) => (PIECE.test(e.layer) && !said.has(e.id) ? [e.id] : [])) };
}
