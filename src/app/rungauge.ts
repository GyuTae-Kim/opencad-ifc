/**
 * 관 · 덕트 · 전선관 · 트레이 · 보온 하나의 단면과 길이를 형상에서 잰다(94차 설비 물량표, 순수 — DOM 없음). 모델 워커(src/worker/quantity.ts services)가 부른다. 자르는 셈은 기둥 · 보 일람표의 것(framegauge.ts)이다.
 *
 * - 단면은 바깥이다: 속이 비었든 찼든, 관과 보온이 한 요소에 함께 들었든 가장 바깥의 고리에서 폭과 높이와 둘레를 잰다. 여덟 각보다 많이 고르게 나눈 고리는 원이고 지름은 꼭짓점이 놓인 원의 것이다
 *   (그물의 원은 원에 안에서 닿는다). 두께는 속이 빈 것의 네 쪽이 고를 때만 준다
 * - 둘레는 바깥 고리가 볼록할 때만이다. 케이블 트레이처럼 위가 트였거나 여러 토막인 것의 둘레는 안쪽 면까지 재거나 레일마다의 것이라 겉넓이가 아니다
 * - 길이는 단면의 가운데에서 잰 것이다(명세의 Length — services.ts): 두 끝을 비스듬히 잘랐으면 끝마다 둘레의 점들이 놓인 평면에서 단면 가운데의 자리를 읽는다. 끝이 평평하지 않으면 가장 먼 데까지다
 * - 어느 쪽이 길이인지: 속이 빈 것과 둥근 것과 타원 덕트는 하나로 정해진다. 속이 찬 상자는 세 쪽이 다 될 수 있어 차례로 본다: 포트 둘을 이은 쪽, 파일에 적힌 길이와 꼭 하나만 맞는 쪽, 파일이 단면을 민 쪽
 *   (단면이 8배보다 납작하고 민 길이가 그 짧은 변보다도 짧으면 위에서 본 꼴을 두께만큼 민 것일 수 있어 믿지 않는다), 폭의 네 배와 높이의 여덟 배를 넘게 긴 쪽(79차와 같다).
 *   마지막 것과 그것도 아닌 것은 짐작(guess)이라, 부르는 쪽(servicejobs.ts)이 끝을 맞댄 이웃까지 보는 평면의 셈(ductgauge.ts)에 다시 묻는다
 * - 굽은 것: 길이는 부피 ÷ 단면이다(tubeOf). 원호를 나눈 만큼 0.04%까지 짧다. 쓸어 만든 원은 준선에서 잰다(src/ifc/geom/disk.ts)
 * - 일의 양: 삼각형의 수 × 자른 데의 수(쪽마다 11, 많아야 여덟 쪽). 둥근 것과 속이 빈 것은 거의 한 쪽만 본다
 */
import type { FrameSection, ServiceShape } from '../contracts';
import { inLoop, loopArea } from './beyond';
import { hullOf } from './ductgauge';
import { crooked, crossAt, gaugeFrame, measured, probe, seated, viewOf, type Probe } from './framegauge';
import { axes, barOf, spread } from './solidgauge';

type V3 = [number, number, number];
type P2 = [number, number];
/** 같은 것으로 보는 차이(m), 볼록하다고 · 그 꼴이라고 보는 넓이의 몫 */
const SAME = 5e-4;
const NEAR = 0.01;
/** 원으로 보는 가장 적은 꼭짓점과 반지름의 고르기 */
const ROUND = 8;
const EVEN = 2e-3;
/** 민 쪽을 믿지 않는 납작함, 짧다고 말하는 길이(긴 변의 배), 혼자서 길이로 보는 비(폭 · 높이) */
const FLAT = 8;
const SHORT = 1;
const ALONE = [4, 8] as const;
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Readonly<V3>): V3 => ((l) => [a[0] / l, a[1] / l, a[2] / l] as V3)(Math.hypot(...a) || 1);
const boxOf = (l: readonly number[]): [number, number, number, number] => l.reduce((b, v, i) => ((b[i % 2] = Math.min(b[i % 2]!, v)), (b[2 + (i % 2)] = Math.max(b[2 + (i % 2)]!, v)), b), [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number]);
const pairs = (l: readonly number[]): P2[] => l.flatMap((x, i): P2[] => (i % 2 ? [] : [[x, l[i + 1]!]]));

/** 고르게 나눈 원이면 꼭짓점이 놓인 원의 지름. slack은 점의 자리의 반올림(m) */
function roundOf(l: readonly number[], slack = 0): number | null {
  const p = pairs(l);
  if (p.length < ROUND) return null;
  // 고르지 않게 나뉘었어도(두 개구부 사이) 원이면 되게 서로 먼 세 점에서
  const [[ax, ay], [bx, by], [cx, cy]] = [0, 1, 2].map((k) => p[Math.floor((k * p.length) / 3)]!) as [P2, P2, P2];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-14) return null;
  const [a, b, c] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy];
  const [x, y] = [(a * (by - cy) + b * (cy - ay) + c * (ay - by)) / d, (a * (cx - bx) + b * (ax - cx) + c * (bx - ax)) / d];
  const r = p.reduce((s, q) => s + Math.hypot(q[0] - x, q[1] - y), 0) / p.length;
  if (p.some((q) => Math.abs(Math.hypot(q[0] - x, q[1] - y) - r) > Math.max(1e-5, EVEN * r, slack))) return null;
  const turn = p.map((q) => Math.atan2(q[1] - y, q[0] - x)).sort((m, n) => m - n);
  return turn.every((t, i) => (i ? t - turn[i - 1]! : t + 2 * Math.PI - turn[turn.length - 1]!) < (2 * Math.PI) / (ROUND - 1)) ? 2 * r : null;
}
/** 가장 바깥의 고리와 그 바로 속의 구멍. 바깥 고리가 여럿이면(레일이 둘인 트레이) alone이 거짓이다 */
function rings(loops: readonly number[][]): { outer: number[]; hole?: number[]; alone: boolean } {
  const sorted = [...loops].sort((a, b) => Math.abs(loopArea(b)) - Math.abs(loopArea(a)));
  const [outer, ...rest] = sorted as [number[], ...number[][]];
  const inside = (l: readonly number[]): boolean => ((o, i) => o[0] < i[0] && o[1] < i[1] && o[2] > i[2] && o[3] > i[3] && inLoop(outer, l[0]!, l[1]!))(boxOf(outer), boxOf(l));
  const hole = rest.find(inside);
  return { outer, ...(hole ? { hole } : {}), alone: rest.every(inside) };
}
/** 단면의 꼴과 바깥 치수. slack은 화면에 그린 그물에서 잴 때(95차 — mouthgauge.ts)의 반올림 */
export function faceOf({ loops, w: wide, h: high }: Pick<FrameSection, 'loops' | 'w' | 'h'>, slack = 0): Pick<Required<ServiceShape>, 'form' | 'w' | 'h'> & Pick<ServiceShape, 'rim' | 'wall'> {
  const { outer, hole, alone } = rings(loops);
  if (!alone) return { form: 'open', w: wide, h: high };
  const [a, b] = [boxOf(outer), hole && boxOf(hole)];
  const [w, h] = [a[2] - a[0], a[3] - a[1]];
  const size = Math.abs(loopArea(outer));
  const round = roundOf(outer, slack);
  const inner = hole && roundOf(hole, slack);
  const gaps = round !== null ? (inner ? [(round - inner) / 2] : []) : b ? [b[0] - a[0], b[1] - a[1], a[2] - b[2], a[3] - b[3]] : [];
  const wall = gaps.length && gaps.every((v) => Math.abs(v - gaps[0]!) <= SAME) ? { wall: gaps.reduce((s, v) => s + v, 0) / gaps.length } : {};
  if (round !== null) return { form: 'round', w: round, h: round, rim: Math.PI * round, ...wall };
  const points = pairs(outer);
  if (Math.abs(size - w * h) <= NEAR * w * h * 0.1) return { form: 'rect', w, h, rim: 2 * (w + h), ...wall };
  const skin = Math.abs(loopArea(hullOf(points, 0).flat()));
  if (size < skin * (1 - NEAR)) return { form: 'open', w, h };
  const [long, slim] = [Math.max(w, h), Math.min(w, h)];
  const oval = points.length >= 12 && [(long - slim) * slim + (Math.PI * slim * slim) / 4, (Math.PI * w * h) / 4].some((s) => Math.abs(size - s) <= NEAR * s);
  return { form: oval ? 'oval' : '', w, h, rim: aroundOf([outer]), ...wall };
}

/** 넓은 면들에서 얻은 세 쪽(배치의 축과 상관없이 적은 면의 모임) */
function facings(soups: readonly Float64Array[]): V3[] {
  let first: { n: V3; a: number } | null = null;
  const each = (see: (n: V3, a: number) => void): void => {
    for (const P of soups)
      for (let o = 0; o < P.length; o += 9) {
        const n = cross([P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!], [P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!]);
        const l = Math.hypot(...n);
        if (l > 1e-12) see([n[0] / l, n[1] / l, n[2] / l], l);
      }
  };
  each((n, a) => void ((!first || a > first.a) && (first = { n, a })));
  if (!first) return [];
  const { n: one } = first as { n: V3 };
  let second: { n: V3; a: number; lean: number } | null = null;
  each((n, a) => {
    const lean = Math.hypot(...cross(n, one));
    if (!second || lean > second.lean + 1e-3 || (lean > second.lean - 1e-3 && a > second.a)) second = { n, a, lean };
  });
  const { n: two, lean } = second! as { n: V3; lean: number };
  if (lean < 0.5) return [];
  // 짧은 면에서 얻은 쪽은 긴 관의 끝에서 어긋난다: 나란한 옆면들에 맞춘다
  return [unit(cross(one, two)), one, two].map((d) => ((M) => (M.some(Boolean) ? axes(M)[0]! : d))(spread(soups, (n) => Math.abs(dot(d, n)) < 0.02)));
}

/** 단면 가운데의 두 끝: 둘레의 점들이 놓인 평면에서(맨 위 주석 「길이」) */
function endsOf(soups: readonly Float64Array[], { view: { n, u, v }, best, lo, hi }: Probe): { long: number; ends: [V3, V3] } {
  const { outer } = rings(best!.loops);
  const points = pairs(outer);
  const cell = (x: number): number => Math.floor(x / 1e-3);
  const near = new Map<string, number[]>();
  points.forEach(([x, y], i) => {
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) ((k) => near.get(k)?.push(i) ?? near.set(k, [i]))(`${cell(x) + a},${cell(y) + b}`);
  });
  const reach = points.map((): P2 => [Infinity, -Infinity]);
  for (const P of soups)
    for (let i = 0; i < P.length; i += 3) {
      const p: V3 = [P[i]!, P[i + 1]!, P[i + 2]!];
      const [x, y] = [dot(u, p), dot(v, p)];
      for (const k of near.get(`${cell(x)},${cell(y)}`) ?? []) {
        if (Math.hypot(points[k]![0] - x, points[k]![1] - y) > 3e-4) continue;
        const s = dot(n, p);
        reach[k] = [Math.min(reach[k]![0], s), Math.max(reach[k]![1], s)];
      }
    }
  const box = boxOf(outer);
  const mid: P2 = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const at = [0, 1].map((side): number => {
    const far = side ? hi : lo;
    const l = points.flatMap(([x, y], k) => (Number.isFinite(reach[k]![side]!) ? [[x - mid[0], y - mid[1], reach[k]![side]!]] : []));
    if (l.length < 3) return far;
    const m = l.reduce((s, p) => s.map((q, i) => q + p[i]! / l.length), [0, 0, 0]);
    let [xx, xy, yy, xs, ys] = [0, 0, 0, 0, 0];
    for (const p of l) ((x, y, s) => ([xx, xy, yy, xs, ys] = [xx + x * x, xy + x * y, yy + y * y, xs + x * s, ys + y * s]))(p[0]! - m[0]!, p[1]! - m[1]!, p[2]! - m[2]!);
    const det = xx * yy - xy * xy;
    if (!(det > 1e-9 * (xx + yy) ** 2)) return far;
    const [a, b] = [(xs * yy - ys * xy) / det, (ys * xx - xs * xy) / det];
    // 한 평면에 놓이지 않으면 끝이 평평하지 않다
    if (l.some((p) => Math.abs(m[2]! + a * (p[0]! - m[0]!) + b * (p[1]! - m[1]!) - p[2]!) > 1e-3)) return far;
    return m[2]! - a * m[0]! - b * m[1]!;
  }) as P2;
  const [from, to] = at[1] > at[0] ? at : [lo, hi];
  const end = (s: number): V3 => [0, 1, 2].map((k) => n[k]! * s + u[k]! * mid[0] + v[k]! * mid[1]) as V3;
  return { long: to - from, ends: [end(from), end(to)] };
}

/** 끝을 크게 비스듬히 자른 관: 자른 데의 절반이 끝에 걸려 고른 단면으로 치지 않는다. 가운데의 세 데가 같고, 그 단면 × 길이가 부피와(뚜껑 없이 면만 있으면 둘레 × 길이가 면의 넓이와) 같으면 된다.
 * 단면의 자리가 온 길이에서 1 mm 넘게 밀릴 만큼 움직이면 관의 쪽이 아니다(100차 — 전에는 가운데의 4%만 보아, 배치의 축에서 1°쯤 비켜 놓인 가는 전선을 그 축으로 재어 비스듬한 끝만큼 길게 적었다) */
function cutAway(soups: readonly Float64Array[], p: Probe, vol: number | undefined): Probe {
  if (p.best) return p;
  const [best, ...near] = [0.5, 0.48, 0.52].map((f) => crossAt(soups, p.view, p.lo + (p.hi - p.lo) * f));
  if (!best || !near.every((c) => c && Math.abs(c.area - best.area) <= 2e-3 * best.area && c.box.every((v, n) => Math.abs(v - best.box[n]!) <= SAME))) return p;
  const [a, b] = near as [NonNullable<(typeof near)[number]>, NonNullable<(typeof near)[number]>];
  if (a.box.some((v, n) => Math.abs(v - b.box[n]!) > 2 * SAME * 0.04)) return p;
  const got = { ...p, best, firm: true };
  const { long } = endsOf(soups, got);
  const [is, want] = vol === undefined ? [skinOf(soups), aroundOf(best.loops) * long] : [vol, best.area * long];
  return Math.abs(is - want) <= NEAR * is ? got : p;
}
/** 삼각형들의 넓이 */
function skinOf(soups: readonly Float64Array[]): number {
  let s = 0;
  for (const P of soups) for (let o = 0; o < P.length; o += 9) s += Math.hypot(...cross([P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!], [P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!])) / 2;
  return s;
}
const aroundOf = (loops: readonly number[][]): number => loops.reduce((s, l) => s + pairs(l).reduce((n, p, i, all) => ((q) => n + Math.hypot(q[0] - p[0], q[1] - p[1]))(all[(i + 1) % all.length]!), 0), 0);

/**
 * 고른 단면을 굽은 길을 따라 민 것: 넓이가 같은 두 평평한 끝이 있고, 옆면의 넓이가 끝의 둘레 × (부피 ÷ 끝의 넓이)와 같다(도심을 따라 민 것은 그 둘이 함께 맞는다 — 파푸스의 정리). 되돌아오는 관도 된다.
 * 굽은 네모 덕트의 위와 밑도 그런 두 면이므로 끝이 네모 · 원 · 타원인 것만이다. 일의 양: 삼각형의 수와, 넓이가 같은 면의 갈래마다 삼각형의 수(많아야 48번)
 */
function tubeOf(soups: readonly Float64Array[], vol: number): RunMade | null {
  interface Plane {
    n: V3;
    d: number;
    area: number;
    points: V3[];
  }
  const planes = new Map<string, Plane[]>();
  let whole = 0;
  for (const P of soups)
    for (let o = 0; o < P.length; o += 9) {
      const [a, b, c] = [0, 3, 6].map((k): V3 => [P[o + k]!, P[o + k + 1]!, P[o + k + 2]!]) as [V3, V3, V3];
      const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
      const l = Math.hypot(...n);
      whole += l / 2;
      if (l < 1e-9) continue;
      const m: V3 = [n[0] / l, n[1] / l, n[2] / l];
      const d = dot(m, a);
      // 가는 삼각형의 법선은 조금 흔들린다: 성긴 칸에서 찾아 평면과의 거리로 가린다
      const key = m.map((v) => Math.round(v * 4)).join();
      const list = planes.get(key) ?? [];
      planes.set(key, list);
      const own = list.find((q) => dot(q.n, m) > 0.9999 && [a, b, c].every((v) => Math.abs(dot(q.n, v) - q.d) < 2e-5));
      if (own) (own.area += l / 2), own.points.push(a, b, c);
      else list.push({ n: m, d, area: l / 2, points: [a, b, c] });
    }
  const sorted = [...planes.values()].flat().sort((a, b) => b.area - a.area);
  let [tried, same] = [0, 0];
  for (let i = 0; i < sorted.length && tried < 48; i++) {
    const { n, d, area, points } = sorted[i]!;
    // 넓이가 같은 갈래마다 셋까지만: 둥근 관의 옆면은 갈래 하나에 수십 개다
    const alike = (q: Plane | undefined): boolean => !!q && Math.abs(q.area - area) <= 2e-3 * area;
    same = i && alike(sorted[i - 1]) ? same + 1 : 0;
    if (same > 2 || (!same && !alike(sorted[i + 1]))) continue;
    tried++;
    const view = viewOf(n);
    const box = boxOf(points.flatMap((p) => [dot(view.u, p), dot(view.v, p)]));
    const cut = crossAt(soups, view, d - 1e-4);
    const loops = cut?.loops.filter((l) => ((b) => b[0] > box[0] - 1e-3 && b[1] > box[1] - 1e-3 && b[2] < box[2] + 1e-3 && b[3] < box[3] + 1e-3)(boxOf(l))) ?? [];
    const own = loops.length ? measured(loops) : null;
    if (!own || Math.abs(own.area - area) > NEAR * area) continue;
    const long = vol / own.area;
    if (Math.abs(whole - 2 * own.area - aroundOf(loops) * long) > NEAR * whole) continue;
    const face = faceOf(seated(own, view, true));
    if (face.form !== 'open' && face.form !== '') return { ...face, long, bent: true };
  }
  return null;
}
/** 단면이 고르게 가늘어지는 것: 온 길이에서 네모나 원이고, 넓이가 한쪽으로만 달라지고, 가운데를 이은 선이 곧다 */
function* taper(soups: readonly Float64Array[], ways: readonly Readonly<V3>[]): Generator<void, RunMade | null> {
  for (const d of ways) {
    const p = probe(soups, [...d], 0);
    yield;
    const edge = 1e-5;
    const cuts = [crossAt(soups, p.view, p.lo + edge), ...p.cuts, crossAt(soups, p.view, p.hi - edge)].flatMap((c) => c ?? []);
    if (cuts.length < p.cuts.length + 2) continue;
    const steps = cuts.slice(1).map((c, i) => c.area - cuts[i]!.area);
    if (!steps.every((v) => v > 0) && !steps.every((v) => v < 0)) continue;
    const faces = cuts.map((c) => faceOf(seated(c, p.view, true)));
    if (faces.some((f) => f.form !== 'rect' && f.form !== 'round') || crooked(p.cuts as NonNullable<(typeof p.cuts)[number]>[]) > 0.5 * (p.hi - p.lo)) continue;
    const [big, small] = steps[0]! < 0 ? [faces[0]!, faces[faces.length - 1]!] : [faces[faces.length - 1]!, faces[0]!];
    return { form: big.form, w: big.w, h: big.h, varies: [small.w, small.h], long: p.hi - p.lo };
  }
  return null;
}

/** 어느 쪽이 길이인지 볼 근거들(형상의 좌표): 포트 둘을 이은 벡터, 파일이 단면을 민 쪽, 배치의 축들, 파일에 적힌 길이 */
export interface RunHint {
  port?: V3;
  way?: V3;
  spots: readonly Readonly<V3>[];
  long?: number;
}
export type RunMade = Omit<ServiceShape, 'why'>;
/** soups는 입체마다의 삼각형(면만 있으면 그 면들), vol은 부피(닫혀 있지 않으면 없다). 단면이 고르지 않아 재지 못하면 null */
export function* gaugeRun(soups: readonly Float64Array[], vol: number | undefined, hint: RunHint): Generator<void, RunMade | null> {
  const seen: Probe[] = [];
  const look = (d: Readonly<V3>): Probe => {
    const known = seen.find(({ view: { n } }) => Math.abs(dot(n, d)) > 1 - 1e-9);
    if (known) return known;
    const p = cutAway(soups, probe(soups, [...d], 0), vol);
    seen.push(p);
    return p;
  };
  const good = (p: Probe): boolean => !!p.best && !!p.firm;
  const done = (p: Probe, more: Partial<RunMade> = {}): RunMade => {
    const face = faceOf(seated(p.best!, p.view, true));
    // 곧게 선 것에는 폭과 높이가 없다: 긴 쪽을 앞에
    const [w, h] = Math.abs(p.view.n[2]) > 0.995 ? [Math.max(face.w, face.h), Math.min(face.w, face.h)] : [face.w, face.h];
    return { ...face, w, h, ...endsOf(soups, p), ...more };
  };
  /** 하나로 정해지는 단면: 속이 비었거나 둥글거나 타원 덕트다(납작한 타원은 옆에서 잘라도 가운데가 네모로 고르다) */
  const plain = (p: Probe): boolean => good(p) && (!!rings(p.best!.loops).hole || /^(round|oval)$/.test(faceOf(seated(p.best!, p.view, true)).form));
  const port = hint.port && Math.hypot(...hint.port) > 1e-3 ? unit(hint.port) : undefined;
  const first = [port, hint.way].flatMap((d) => (d ? [d] : []));
  for (const d of first) {
    const p = look(d);
    yield;
    if (plain(p)) return done(p);
  }
  const bar = vol === undefined ? null : yield* barOf(soups, vol);
  const all: Probe[] = [];
  for (const d of [...first, ...(bar ? [bar.d] : []), ...hint.spots, ...facings(soups)]) {
    // 곧은 쪽을 이미 찾았으면 그 곁의 조금 어긋난 쪽은 보지 않는다
    if (all.some(({ view: { n } }) => Math.abs(dot(n, d)) > 1 - 1e-5)) continue;
    const p = look(d);
    yield;
    if (plain(p)) return done(p);
    if (good(p)) all.push(p);
  }
  // 온 길이에서 고른 쪽: 단면 × 길이가 부피와 같다. 트레이를 옆에서 자르면 바닥판만 고르게 나온다
  const whole = all.filter((p) => (vol === undefined ? p.cuts.every((c) => c && Math.abs(c.area - p.best!.area) <= NEAR * p.best!.area) : Math.abs(p.best!.area * endsOf(soups, p).long - vol) <= NEAR * vol));
  if (whole.length) all.splice(0, all.length, ...whole);
  // 끝을 비스듬히 자른 상자는 옆에서 자르면 사다리꼴로 고르다: 네모난 쪽이 있으면 그 가운데에서만
  const square = all.filter((p) => faceOf(seated(p.best!, p.view, true)).form === 'rect');
  if (square.length) all.splice(0, all.length, ...square);
  // 옆에서만 고른 것: 굽은 네모 덕트는 위에서 보면 두께가 고른 판이고, 가늘어지는 것은 옆에서 보면 사다리꼴을 민 것이다. 단면이 관의 꼴이 아니고 파일이 민 쪽도 아니면 굽었는지와 가늘어지는지부터 본다
  const slanted = (p: Probe): boolean => p.cuts.some((c) => !c || Math.abs(c.area - p.best!.area) > NEAR * p.best!.area) && ((s) => endsOf(soups, p).long < Math.max(s.w, s.h))(seated(p.best!, p.view, true));
  if (vol !== undefined && (!all.length || !square.length || (square.length === 1 && slanted(square[0]!))) && !(hint.way && all.some((p) => Math.abs(dot(p.view.n, hint.way!)) > 0.9998))) {
    const arc = square.length ? null : tubeOf(soups, vol);
    yield;
    if (arc) return arc;
    const thin = yield* taper(soups, [...first, ...(bar ? [bar.d] : []), ...hint.spots, ...facings(soups)]);
    if (thin) return thin;
  }
  if (all.length === 1) return done(all[0]!);
  if (all.length) {
    const size = (p: Probe): number => p.hi - p.lo;
    const wide = (p: Probe): P2 => (({ w, h }) => [Math.max(w, h), Math.min(w, h)] as P2)(seated(p.best!, p.view, true));
    const along = (d: V3 | undefined): Probe | undefined => d && all.find((p) => Math.abs(dot(p.view.n, d)) > 0.9998);
    const between = hint.port ? Math.hypot(...hint.port) : 0;
    const joined = along(port);
    if (joined && Math.abs(size(joined) - between) <= Math.max(5e-3, 0.02 * between)) return done(joined);
    const told = hint.long ? all.filter((p) => Math.abs(size(p) - hint.long!) <= Math.max(1e-3, 2e-3 * hint.long!)) : [];
    if (told.length === 1) return done(told[0]!);
    const swept = along(hint.way);
    if (swept) {
      const [w, h] = wide(swept);
      if (w <= FLAT * h + SAME || size(swept) >= h - SAME) return done(swept, size(swept) < SHORT * w ? { short: true } : {});
    }
    const most = all.reduce((a, b) => (size(b) > size(a) ? b : a));
    const [w, h] = wide(most);
    return done(most, size(most) > Math.max(ALONE[0] * w, ALONE[1] * h) + SAME ? { guess: 'long' } : { guess: 'none' });
  }
  if (vol === undefined) return null;
  // 굽었거나 단면이 달라지는 것
  const g = yield* gaugeFrame(soups, vol, true, hint.way, hint.spots);
  if (!g.section || g.long === undefined) return null;
  const { rim, ...face } = faceOf(g.section);
  if (g.varies) return { ...face, varies: g.varies, long: g.long };
  return { ...face, ...(rim === undefined ? {} : { rim }), long: g.long, ...(g.bent ? { bent: true as const } : {}) };
}
