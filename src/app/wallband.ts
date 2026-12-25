/**
 * 굽거나 꺾인 벽의 길이와 넓은 면(순수, DOM 없음 — 67차). 부르는 쪽은 solidgauge.ts이고, 곧은 벽의 답은 거기서 정한 그대로다.
 *
 * - 벽을 위에서 본 윤곽이 두께가 고른 띠 하나일 때만 답한다. 띠의 긴 두 변이 벽의 두 면이고, 짧은 두 변이 끝이다. 닫힌 벽(ㅁ자·온 바퀴)은 바깥 둘레와 안 둘레가 두 면이다
 * - 넓은 면 넓이: 두 면에 놓인 삼각형의 넓이를 저마다 더해 넓은 쪽. 구멍과 파인 데는 그 면에 없으므로 저절로 빠진다
 * - 길이: 두께의 가운데를 따라 두 끝 사이. 두께가 고른 띠에서는 두 변의 길이의 평균이 꼭 그것이다 — 원호는 두 반지름의 평균이고, 귀에서는 바깥이 길어진 만큼 안이 짧다.
 *   끝이 비스듬하면 곧은 벽처럼 먼 쪽까지 잰다. 끝에서 끝까지 뚫린 데가 있어 조각으로 나뉘면 정하지 않는다
 * - 두께가 고른지는 두 변 사이의 가장 가까운 거리와, 띠의 넓이를 길이로 나눈 것이 같은지로 가린다. 어디든 더 두꺼우면 뒤의 것이 커지고, 변이 들쭉날쭉하면 작아진다
 * - 기준선(Axis 표현)과 재질은 보지 않는다: 적히지 않은 파일이 많고, 같은 형상이면 답도 같아야 한다
 */
import { BoxTree, weld } from './clashgeom';
import { bends, type P2 } from './layerbend';

type V3 = readonly [number, number, number];
type P3 = [number, number, number];

export interface Band {
  /** 넓은 쪽 면의 넓이(m²) */
  face: number;
  /** 두께의 가운데를 따라 잰 길이(m). 떨어진 조각으로 나뉘었으면 null */
  long: number | null;
  thick: number;
  /** 두 끝이 똑바로 잘렸고 구멍이나 파인 데가 없는지(파일의 길이와 견줄 수 있는지) */
  square: boolean;
}

/** 같은 점으로 보는 거리, 윤곽의 바깥을 볼 때 비키는 거리(m) */
const SAME = 2e-5;
const OUT = 1e-4;
/** 두께가 고르다고 보는 어긋남의 몫 */
const EVEN = 5e-3;
/** 원호를 나눈 토막으로 보는 꺾임(라디안) */
const ROUND = 0.35;

const { hypot, abs, min, max } = Math;
const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: P2, b: P2): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: P2, b: P2): number => a[0] * b[1] - a[1] * b[0];
const unit = (a: P2): P2 => {
  const l = hypot(...a) || 1;
  return [a[0] / l, a[1] / l];
};
/** a에서 b로 꺾인 각(왼쪽이 양) */
const turn = (a: P2, b: P2): number => Math.atan2(cross(a, b), dot(a, b));

/** 윤곽을 도는 점들(살이 왼쪽)과, 점마다 다음 점까지의 변에 선 면의 넓이. 홈의 입구를 메운 변은 넓이가 0이다 */
export interface Chain {
  p: P2[];
  area: number[];
}

// ───────────────────────── 위에서 본 윤곽 ─────────────────────────

/**
 * 위에서 본 윤곽: 선 면들 가운데 바로 바깥에 위아래 어디에도 살이 없는 것. 문틀의 옆이나 맞닿은 두 입체의 사이는 바깥에 살이 있어(문 위의 벽) 빠진다.
 * 선 면으로 다 둘리지 않거나 한 점에서 갈라지면 null. 일의 양은 삼각형 × 그 면의 변에 놓인 꼭짓점이다
 */
function* outline(soups: readonly Float64Array[], x: V3, y: V3): Generator<void, Chain[] | null> {
  const z: V3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  /** 선 삼각형: 평면으로 본 세 점(가운데 점은 자리만), 넓이, 바깥 법선 */
  const walls: { a: P2; b: P2; mid: number; area: number; n: P2 }[] = [];
  const flats: number[] = [];
  let work = 0;
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      if (!(++work & 0x3fff)) yield;
      const p = [0, 3, 6].map((e) => [x, y, z].map((a) => a[0] * P[o + e]! + a[1] * P[o + e + 1]! + a[2] * P[o + e + 2]!) as P3);
      const [u, v] = [1, 2].map((k) => p[k]!.map((q, i) => q - p[0]![i]!)) as [number[], number[]];
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!] as const;
      const l = hypot(...n);
      if (!l) continue;
      if (abs(n[2]) > 1e-3 * l) {
        flats.push(p[0]![0], p[0]![1], p[1]![0], p[1]![1], p[2]![0], p[2]![1]);
        continue;
      }
      // 실처럼 가는 삼각형은 어느 쪽을 보는지 말해 주지 못한다
      if (l / max(hypot(...u), hypot(...v), hypot(...u.map((q, k) => q - v[k]!))) < 1e-4) continue;
      const m = unit([n[0], n[1]]);
      const along = (q: readonly number[]): number => -m[1] * q[0]! + m[0] * q[1]!;
      const [a, c, b] = [...p].sort((q, r) => along(q) - along(r)) as [P3, P3, P3];
      walls.push({ a: [a[0], a[1]], b: [b[0], b[1]], mid: (along(c) - along(a)) / (along(b) - along(a) || 1), area: l / 2, n: m });
    }
  if (!walls.length || !flats.length) return null;
  const ends = Float64Array.from(walls.flatMap(({ a, b }) => [...a, 0, ...b, 0]));
  const id = yield* weld(ends, SAME);
  const at = (i: number): P2 => [ends[i * 3]!, ends[i * 3 + 1]!];
  const own = [...new Set(id)];
  const spots = yield* BoxTree.grow(own.length, Float64Array.from(own.flatMap((i) => [...at(i), 0, ...at(i), 0])));

  /** 두 점을 이은 선분 위의 점들(두 끝까지, [몫, 번호])  */
  const cuts = new Map<number, [number, number][]>();
  const cutAt = (i: number, j: number): [number, number][] => {
    const key = i * id.length + j;
    const old = cuts.get(key);
    if (old) return old;
    const [a, b] = [at(i), at(j)];
    const d = sub(b, a);
    const l = hypot(...d);
    const out: [number, number][] = [[0, i], [1, j]];
    for (const k of spots.hits([min(a[0], b[0]) - SAME, min(a[1], b[1]) - SAME, 0, max(a[0], b[0]) + SAME, max(a[1], b[1]) + SAME, 0])) {
      const [no, w] = [own[k]!, sub(at(own[k]!), a)];
      const t = dot(w, d) / (l * l);
      if (no !== i && no !== j && t > 0 && t < 1 && abs(cross(d, w)) < 1.5 * SAME * l) out.push([t, no]);
    }
    out.sort((p, q) => p[0] - q[0]);
    cuts.set(key, out);
    return out;
  };
  /** 살을 왼쪽에 두고 도는 변마다의 넓이 */
  const edges = new Map<number, number>();
  for (const [w, { mid, area, n }] of walls.entries()) {
    if (!(w & 0x3ff)) yield;
    const [i, j] = [id[w * 2]!, id[w * 2 + 1]!];
    if (i === j) continue;
    const list = cutAt(i, j);
    // 삼각형의 높이는 mid에서 가장 높은 산 모양이다: 몫 t까지의 넓이
    const upTo = (t: number): number => (t < mid ? (t * t) / mid : 1 - (1 - t) ** 2 / (1 - mid || 1));
    const d = sub(at(j), at(i));
    // 바깥이 오른쪽이면 적힌 차례대로다
    const ahead = d[1] * n[0] - d[0] * n[1] > 0;
    for (let k = 0; k + 1 < list.length; k++) {
      const [[s, p], [t, q]] = [list[k]!, list[k + 1]!];
      const key = ahead ? p * id.length + q : q * id.length + p;
      edges.set(key, (edges.get(key) ?? 0) + area * (upTo(t) - upTo(s)));
    }
  }

  const F = Float64Array.from(flats);
  const boxes = new Float64Array(F.length);
  for (let i = 0; i < F.length; i += 6)
    for (const k of [0, 1]) {
      boxes[i + k] = min(F[i + k]!, F[i + 2 + k]!, F[i + 4 + k]!);
      boxes[i + 3 + k] = max(F[i + k]!, F[i + 2 + k]!, F[i + 4 + k]!);
    }
  const shade = yield* BoxTree.grow(F.length / 6, boxes);
  const shaded = (p: P2): boolean =>
    shade.hits([p[0], p[1], 0, p[0], p[1], 0]).some((t) => {
      const [a, b, c] = [0, 2, 4].map((e): P2 => [F[t * 6 + e]! - p[0], F[t * 6 + e + 1]! - p[1]]) as [P2, P2, P2];
      const s = [cross(a, b), cross(b, c), cross(c, a)];
      return s.every((v) => v >= -1e-14) || s.every((v) => v <= 1e-14);
    });

  const next = new Map<number, { to: number; area: number }>();
  for (const [key, area] of edges) {
    if (!(++work & 0xff)) yield;
    const [i, j] = [Math.floor(key / id.length), key % id.length];
    const [a, b] = [at(i), at(j)];
    const d = unit(sub(b, a));
    if (shaded([(a[0] + b[0]) / 2 + d[1] * OUT, (a[1] + b[1]) / 2 - d[0] * OUT])) continue;
    if (next.has(i)) return null;
    next.set(i, { to: j, area });
  }
  const out: Chain[] = [];
  while (next.size) {
    const [start] = next.keys();
    const ring: Chain = { p: [], area: [] };
    for (let i = start!; ; ) {
      const e = next.get(i);
      if (!e) return null;
      next.delete(i);
      ring.p.push(at(i));
      ring.area.push(e.area);
      i = e.to;
      if (i === start) break;
    }
    if (ring.p.length < 3) return null;
    out.push(plain(ring));
  }
  return out;
}

/** 곧은 변 위에 놓인 점을 뺀다. 가장 크게 꺾인 점에서 시작한다 */
function plain({ p, area }: Chain): Chain {
  const n = p.length;
  const bent = p.map((q, i) => abs(turn(sub(q, p[(i + n - 1) % n]!), sub(p[(i + 1) % n]!, q))));
  const from = bent.reduce((a, v, i) => (v > bent[a]! ? i : a), 0);
  const out: Chain = { p: [], area: [] };
  for (let k = 0; k <= n; k++) {
    const q = p[(from + k) % n]!;
    while (out.p.length > 1) {
      const [a, b] = [out.p.at(-2)!, out.p.at(-1)!];
      const [d, e, f] = [sub(b, a), sub(q, b), sub(q, a)];
      if (abs(turn(d, e)) > 1e-3 || abs(cross(f, d)) > 1e-5 * hypot(...f)) break;
      out.p.pop();
      const own = out.area.pop()!;
      out.area[out.area.length - 1]! += own;
    }
    if (k === n) break;
    out.p.push(q);
    out.area.push(area[(from + k) % n]!);
  }
  return out;
}

// ───────────────────────── 띠의 두 변 ─────────────────────────

/** 띠 하나: 끝에서 끝으로 갈 때의 오른쪽 변과, 돌아올 때의 왼쪽 변(둘 다 살이 왼쪽). 닫힌 벽이면 두 둘레 */
interface Strip {
  sides: [Chain, Chain];
  shut: boolean;
  /** 끝에서 잰 두께(닫힌 벽이면 넓이와 둘레에서 어림한 것) */
  thick: number;
}

const steps = ({ p }: Chain): P2[] => p.slice(1).map((q, i) => sub(q, p[i]!));
const length = (c: Chain): number => steps(c).reduce((s, d) => s + hypot(...d), 0);
const inside = (p: readonly P2[]): number => p.reduce((s, q, i) => s + cross(sub(q, p[0]!), sub(p[(i + 1) % p.length]!, p[0]!)), 0) / 2;
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);

/** 열린 띠의 두 변: 끝은 앞뒤의 두 변이 나란히 되돌아가는 짧은 변이고, 꼭 둘이어야 한다 */
function stripOf({ p, area }: Chain): Strip | null {
  const n = p.length;
  const d = p.map((q, i) => unit(sub(p[(i + 1) % n]!, q)));
  const caps: { i: number; thick: number }[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b] = [d[(i + n - 1) % n]!, d[(i + 1) % n]!];
    if (dot(a, b) > -0.98 || cross(a, d[i]!) < 0.25 || cross(d[i]!, b) < 0.25) continue;
    caps.push({ i, thick: abs(cross(unit(sub(a, b)), sub(p[(i + 1) % n]!, p[i]!))) });
  }
  caps.sort((a, b) => a.thick - b.thick);
  const [one, two, more] = caps;
  // 두께가 같은 끝이 셋이면 T자나 정사각 기둥이다
  if (!one || !two || two.thick > one.thick * (1 + EVEN) + OUT || (more && more.thick < one.thick * 1.02 + OUT)) return null;
  const [i, j] = [min(one.i, two.i), max(one.i, two.i)];
  // 두 끝이 맞붙으면(직각에 가까운 부채꼴) 그 사이에 벽의 면이 없다
  if (j - i < 2 || i + n - j < 2) return null;
  const side = (from: number, to: number): Chain => {
    const at = Array.from({ length: to - from + 1 }, (_, k) => (from + k) % n);
    return { p: at.map((k) => p[k]!), area: at.slice(0, -1).map((k) => area[k]!) };
  };
  return { sides: [side(i + 1, j), side(j + 1, i + n)], shut: false, thick: (one.thick + two.thick) / 2 };
}

/** 점들에서 변까지의 가장 가까운 거리(far보다 멀면 Infinity) */
function* gaps(points: readonly P2[], to: Chain, far: number): Generator<void, number[]> {
  const n = to.p.length - 1;
  const box = new Float64Array(n * 6);
  for (let i = 0; i < n; i++)
    for (const k of [0, 1]) {
      box[i * 6 + k] = min(to.p[i]![k]!, to.p[i + 1]![k]!);
      box[i * 6 + 3 + k] = max(to.p[i]![k]!, to.p[i + 1]![k]!);
    }
  const tree = yield* BoxTree.grow(n, box);
  const out: number[] = [];
  for (const q of points) {
    if (!(out.length & 0xff)) yield;
    let best = Infinity;
    for (const i of tree.hits([q[0] - far, q[1] - far, 0, q[0] + far, q[1] + far, 0])) {
      const [d, w] = [sub(to.p[i + 1]!, to.p[i]!), sub(q, to.p[i]!)];
      const t = max(0, min(1, dot(w, d) / dot(d, d)));
      best = min(best, hypot(w[0] - t * d[0], w[1] - t * d[1]));
    }
    out.push(best <= far ? best : Infinity);
  }
  return out;
}

/** 이웃한 두 꺾임이 한 원호를 나눈 것인지 */
const alike = (a: number | undefined, b: number | undefined): boolean => a !== undefined && b !== undefined && abs(a) < ROUND && abs(b) < ROUND && a * b > 1e-6 && a / b < 3 && b / a < 3;
/** 원호를 나눈 토막이 참된 원에서 벗어난 만큼. 두 면의 토막이 서로 어긋나 있으면(꺾여 만나는 원호, 두 면을 따로 나눈 파일) 두 변 사이가 그만큼 흔들린다 */
function sag(c: Chain): number {
  const d = steps(c);
  const t = d.slice(1).map((q, i) => turn(d[i]!, q));
  let most = 0;
  t.forEach((a, i) => {
    if (alike(a, t[i - 1]) || alike(a, t[i + 1])) most = max(most, (max(hypot(...d[i]!), hypot(...d[i + 1]!)) * abs(a)) / 8);
  });
  return most;
}

/** 변에서 위아래로 다 파인 홈을 메운다: 맞은편과 두께보다 가까운 점들이 이어지고, 그 앞뒤의 입구가 살 쪽으로 꺾인 것. 메운 자리의 넓이는 0이다. 돌려주는 sag는 메운 선이 원에서 벗어난 만큼 */
function filled(given: Chain, gap: readonly number[], least: number, shut: boolean): { chain: Chain; sag: number } {
  let [c, near] = [given, gap];
  if (shut) {
    // 닫힌 둘레는 홈에서 떨어진 점에서 시작하게 돌려 놓는다: 어디서 시작하든 답이 같다
    const n = c.p.length - 1;
    const from = near.findIndex((_, i) => i < n && [n - 1, 0, 1].every((k) => near[(i + k) % n]! >= least));
    if (from > 0) {
      const at = Array.from({ length: n + 1 }, (_, k) => (from + k) % n);
      [c, near] = [{ p: at.map((k) => c.p[k]!), area: at.slice(0, -1).map((k) => c.area[k]!) }, at.map((k) => near[k]!)];
    }
  }
  const d = steps(c);
  const out: Chain = { p: [c.p[0]!], area: [] };
  let off = 0;
  for (let i = 1; i < c.p.length; ) {
    let j = i;
    while (j < c.p.length && near[j]! < least) j++;
    // i−1과 j가 홈의 두 입구다
    const mouth = j > i && i > 1 && j + 1 < c.p.length && turn(d[i - 2]!, d[i - 1]!) > 0.5 && turn(d[j - 1]!, d[j]!) > 0.5;
    if (mouth) {
      out.p.push(c.p[j]!);
      out.area.push(0);
      off = max(off, (hypot(...sub(c.p[j]!, c.p[i - 1]!)) * abs(turn(d[i - 2]!, d[j]!))) / 8);
      i = j + 1;
      continue;
    }
    for (j = max(j, i + 1); i < j; i++) {
      out.p.push(c.p[i]!);
      out.area.push(c.area[i - 1]!);
    }
  }
  return { chain: out, sag: off };
}

/** 변이 꺾인 각을 모두 더한 것(라디안). 두께에 견주어 없는 것이나 같은 짧은 토막은 건너뛴다 */
function bending(c: Chain, shut: boolean, least: number): number {
  const d = steps(c).filter((v) => hypot(...v) > least);
  return d.reduce((s, v, i) => s + (i || shut ? abs(turn(d.at(i - 1)!, v)) : 0), 0);
}

/** 두 변 사이가 어디서나 같은지. 같으면 홈을 메운 띠 */
function* evened(s: Strip): Generator<void, Strip | null> {
  const [a, b] = s.sides;
  // 닫힌 벽의 두께는 어림이라 조금 더 봐준다
  const least = s.thick * (1 - (s.shut ? 0.03 : EVEN)) - min(max(sag(a), sag(b)) * 1.1, s.thick / 4);
  const far = 1.1 * s.thick + OUT;
  const [p, q] = [filled(a, yield* gaps(a.p, b, far), least, s.shut), filled(b, yield* gaps(b.p, a, far), least, s.shut)];
  const sides: [Chain, Chain] = [p.chain, q.chain];
  const plan = s.shut ? inside(sides[0].p.slice(1)) + inside(sides[1].p.slice(1)) : inside(sides.flatMap((c) => c.p));
  const thick = (2 * plan) / (length(sides[0]) + length(sides[1]));
  const slack = EVEN * thick + min((sag(sides[0]) + sag(sides[1]) + p.sag + q.sag) * 1.1, thick / 4);
  if (!(thick > 0) || (!s.shut && abs(thick - s.thick) > slack)) return null;
  // 폭이 벽 두께와 비슷한 덧기둥은 넓이와 길이를 함께 늘려 두께로는 드러나지 않는다: 한쪽 변만 더 꺾인다
  if (abs(bending(sides[0], s.shut, EVEN * thick) - bending(sides[1], s.shut, EVEN * thick)) > ROUND) return null;
  let least2 = Infinity;
  for (const v of [...(yield* gaps(sides[0].p, sides[1], 1.5 * thick)), ...(yield* gaps(sides[1].p, sides[0], 1.5 * thick))]) least2 = min(least2, v);
  return abs(least2 - thick) <= slack ? { sides, shut: s.shut, thick } : null;
}

// ───────────────────────── 벽 ─────────────────────────

/** 끝에서 잰 것: 가운데 점, 벽 밖으로 나가는 쪽, 먼 쪽이 가까운 쪽보다 더 나간 길이 */
interface End {
  at: P2;
  out: P2;
  over: number;
}
/** a를 왼쪽으로 t만큼 돌린 것 */
const spun = (a: P2, t: number): P2 => [a[0] * Math.cos(t) - a[1] * Math.sin(t), a[0] * Math.sin(t) + a[1] * Math.cos(t)];
const endsOf = ({ sides: [a, b] }: Strip): [head: End, tail: End] => {
  const [d, e] = [steps(a), steps(b)];
  /** 끝(p에서 q까지)에 닿은 두 변: 오는 쪽은 u가 마지막 변이고 u1이 그 앞, 가는 쪽은 v와 v1 */
  const end = (p: P2, q: P2, u: P2, v: P2, u1: P2 | undefined, u2: P2 | undefined, v1: P2 | undefined): End => {
    const over = (r: P2, w: P2): number => abs(dot(sub(q, p), unit(sub(unit(r), unit(w)))));
    // 원호의 끝은 토막이 아니라 원의 접선에 똑바로 선다: 접선은 마지막 토막에서 꺾임의 절반을 더 돈 쪽이다
    const [s, t] = [u1 ? turn(u1, u) : 0, v1 ? turn(v, v1) : 0];
    // 원호의 끝일 수 있는 것은 두 변 모두 마지막 두 토막의 길이가 같은 데뿐이다: 원호에 이은 곧은 다리나 조금 꺾인 다리의 끝은 적힌 그대로 잰다
    const even = !!u1 && !!v1 && abs(hypot(...u) / hypot(...u1) - 1) < 0.01 && abs(hypot(...v) / hypot(...v1) - 1) < 0.01;
    const [plain, round] = [over(u, v), even && abs(s) < ROUND && abs(t) < ROUND ? over(spun(u, s / 2), spun(v, -t / 2)) : Infinity];
    const best = min(plain, round);
    const arc = round < Infinity && !!u2 && alike(s, turn(u2, u1!));
    return { at: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], out: unit(sub(unit(u), unit(v))), over: best < OUT ? best : arc ? round : plain };
  };
  return [end(b.p.at(-1)!, a.p[0]!, e.at(-1)!, d[0]!, e.at(-2), e.at(-3), d[1]), end(a.p.at(-1)!, b.p[0]!, d.at(-1)!, e[0]!, d.at(-2), d.at(-3), e[1])];
};

/** 떨어진 조각들을 가까운 끝끼리 이어, 저마다 뒤집어야 하는지를 정한다(두 면이 조각마다 뒤바뀌지 않게). 일의 양은 조각 수의 제곱이다 */
function* linked(ends: readonly [End, End][]): Generator<void, { i: number; back: boolean }[]> {
  const path = [{ i: 0, back: false }];
  const left = new Set(ends.keys());
  left.delete(0);
  while (left.size) {
    yield;
    const tail = path.at(-1)!;
    const tips = [ends[path[0]!.i]![path[0]!.back ? 1 : 0], ends[tail.i]![tail.back ? 0 : 1]];
    let [best, one] = [Infinity, { i: 0, back: false, front: false }];
    for (const i of left)
      for (const front of [true, false])
        for (const k of [0, 1] as const) {
          const l = hypot(...sub(ends[i]![k].at, tips[front ? 0 : 1]!.at));
          // 앞에 이으면 그 조각의 꼬리가, 뒤에 이으면 머리가 닿는다
          if (l < best) [best, one] = [l, { i, back: front ? k === 0 : k === 1, front }];
        }
    left.delete(one.i);
    if (one.front) path.unshift(one);
    else path.push(one);
  }
  return path;
}

/**
 * 두 조각이 한 벽을 끊은 것인지: 앞 조각의 끝에서 앞으로 나아가면 다음 조각의 끝이 있고, 그 사이를 곧게나 한쪽으로 돌아 이을 수 있다(한 줄이면 두께까지 비켜도 된다).
 * 나란히 선 두 장(공간쌓기)이나 마주 선 두 벽은 아니다: 한 벽으로 보면 면을 두 번 센다
 */
function follows(a: End, b: End, thick: number): boolean {
  const v = sub(b.at, a.at);
  // 옆(80° 넘게 비킴)은 앞이 아니다
  const ahead = 0.17 * hypot(...v);
  if (dot(v, a.out) < ahead || dot(v, b.out) > -ahead) return false;
  const [s, t] = [cross(a.out, v), cross(b.out, v)];
  return s * t >= 0 || max(abs(s), abs(t)) <= thick;
}

/** 위에서 볼 때의 두 축: 서로 수직인 단위이고 x × y가 위쪽이다 */
export function planAxes(up: V3): [V3, V3] {
  const flat = hypot(up[0], up[1]);
  if (flat < 1e-9) return [[1, 0, 0], [0, Math.sign(up[2]), 0]];
  const x: V3 = [-up[1] / flat, up[0] / flat, 0];
  return [x, [up[1] * x[2] - up[2] * x[1], up[2] * x[0] - up[0] * x[2], up[0] * x[1] - up[1] * x[0]]];
}

/** 벽의 길을 따라 놓인 띠들: 저마다 갈 때의 오른쪽 변과 돌아올 때의 왼쪽 변(살이 늘 왼쪽). over는 비스듬한 끝에서 먼 쪽이 더 나간 길이들 */
export interface Strips {
  sides: [right: Chain, left: Chain][];
  shut: boolean;
  thick: number;
  over: number[];
}
/** 평면 x · y로 본 형상이 두께가 고른 띠(끊긴 벽이면 앞으로 이어지는 띠들)면 그것. 두 면을 정할 수 없으면 null */
export function* stripsOf(soups: readonly Float64Array[], x: V3, y: V3): Generator<void, Strips | null> {
  const rings = yield* outline(soups, x, y);
  if (!rings?.length) return null;
  const strips: Strip[] = [];
  const holes = rings.filter((r) => inside(r.p) < 0);
  if (holes.length) {
    if (rings.length !== 2) return null;
    const [out, hole] = [rings.find((r) => r !== holes[0]), holes[0]!];
    if (!out) return null;
    const round = ({ p, area }: Chain): Chain => ({ p: [...p, p[0]!], area });
    const sides: [Chain, Chain] = [round(out), round(hole)];
    strips.push({ sides, shut: true, thick: (2 * (inside(out.p) + inside(hole.p))) / (length(sides[0]) + length(sides[1])) });
  } else
    for (const r of rings) {
      const s = stripOf(r);
      if (!s) return null;
      strips.push(s);
    }
  const even: Strip[] = [];
  for (const s of strips) {
    const e = yield* evened(s);
    if (!e || abs(e.thick - (even[0]?.thick ?? e.thick)) > 2 * EVEN * e.thick) return null;
    even.push(e);
  }
  const ends = even.map(endsOf);
  const path = yield* linked(ends);
  for (let k = 1; k < path.length; k++) {
    const [a, b] = [path[k - 1]!, path[k]!];
    if (!follows(ends[a.i]![a.back ? 0 : 1], ends[b.i]![b.back ? 1 : 0], even[0]!.thick)) return null;
  }
  const { shut, thick } = even[0]!;
  return { sides: path.map(({ i, back }) => (back ? [even[i]!.sides[1], even[i]!.sides[0]] : even[i]!.sides) as [Chain, Chain]), shut, thick, over: shut ? [] : ends.flatMap((e) => e.map((v) => v.over)) };
}

/** 굽거나 꺾인 벽을 잰다. up은 벽이 선 쪽, vol과 skin은 형상의 부피와 겉넓이. 곧은 띠면 'straight', 두 면을 정할 수 없으면 null */
export function* bandOf(soups: readonly Float64Array[], up: V3, vol: number, skin: number): Generator<void, Band | 'straight' | null> {
  const s = yield* stripsOf(soups, ...planAxes(up));
  if (!s) return null;
  const { sides, thick } = s;
  if (!s.shut && !bends(sides.flatMap((x) => x[0].p)) && !sides.some((x) => bends(x[1].p))) return 'straight';
  const both = (of: (c: Chain) => number): [number, number] => [sum(sides.map((x) => of(x[0]))), sum(sides.map((x) => of(x[1])))];
  const [area, long] = [both((c) => sum(c.area)), both(length)];
  const wide = area[0] >= area[1] ? 0 : 1;
  const [face, mid] = [area[wide], (long[0] + long[1]) / 2];
  // 곧은 벽과 같은 문턱: 넓은 면이 겉의 1/3이 넘고, 부피가 넓은 면 × 두께의 0.9 이상(굽은 벽에서는 두께의 가운데에서 본 넓이로)
  const full = (face * mid * thick) / long[wide];
  if (face < skin / 3 || vol < 0.9 * full) return null;
  const over = sum(s.over);
  return { face, thick, long: sides.length > 1 ? null : mid + over / 2, square: sides.length === 1 && over < OUT && vol >= 0.999 * full };
}
