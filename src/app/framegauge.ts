/**
 * 기둥과 보 하나의 축 · 길이 · 단면을 형상에서 잰다(86차 기둥 · 보 일람표, 순수 — DOM 없음). 모델 워커(src/worker/quantity.ts frames)가 부른다. 단면의 이름은 framesection.ts, 묶는 것은 frametypes.ts.
 *
 * - 축: 파일이 단면을 밀어 만든 부재면 민 쪽, 아니면 옆면들과 나란한 쪽(solidgauge.ts barOf), 그것도 아니면 배치의 축이다. 그쪽에 똑바로 여러 군데를 잘라 절반 넘게 같은 자리에서 같은 단면이 나와야 축이다.
 *   짧은 토막은 어느 쪽이 길이인지 형상만으로 알 수 없어 기둥은 서 있는 쪽, 보는 누운 쪽을 먼저 본다. 옆에서 본 꼴을 두께만큼 민 보는 민 쪽이 축이 아니므로 단면보다 훨씬 짧으면 버린다
 * - 길이: 축을 따라 잰 형상의 끝에서 끝까지. 명세의 Length(파내거나 가공한 데를 셈에 넣지 않은 전체 길이)와 같은 뜻이고, 끝을 비스듬히 자른 부재는 긴 쪽의 끝까지다. 개구부는 뚫기 전의 형상으로 본다
 * - 단면: 자른 데들 가운데 가장 많이 나온 것. 웨브에 구멍을 줄지어 낸 보처럼 폭과 높이가 같으면서 더 넓은 것이 두 번 넘게 나오면 그것이다
 * - 굽거나 꺾인 부재: 도심을 이은 선이 곧지 않고, 그 선에 똑바로 자른 일곱 군데 가운데 넷 이상의 단면이 같으면 길이는 부피 ÷ 단면이다(도심을 따라 민 입체의 부피가 단면 × 도심이 간 길이다 — 파푸스의 정리)
 * - 단면이 길이를 따라 달라지는 곧은 부재(가늘어지는 기둥, 헌치만으로 된 보)는 가장 큰 단면과 끝에서 끝까지의 길이를 주고 그렇다고 말한다(varies). 어느 것도 아니면 부피만이다
 * - 둥근 단면(87차): 원과 원관은 원에 안에서 닿는 다각형으로 그려져 있어 넓이가 조금 작다(128각이면 0.04%). 단면을 원이나 원관으로 알아보았으면 넓이는 식으로(πr²) 셈하고, 부피는 그 비만큼 키운다(round).
 *   결정(2026-12-25): 파일이 처음부터 다각형으로 적은 원기둥도 같다. 표에 Ø500이라고 적으므로 부피도 그 지름으로 셈한 것이어야 읽는 사람의 셈과 맞는다
 * - 일의 양: 삼각형의 수 × 자른 데의 수(축으로 볼 쪽마다 11, 굽은 것은 80쯤)
 */
import type { FrameSection } from '../contracts';
import { traceLoops } from './beyond';
import { nameSection } from './framesection';
import { simplify } from './plancut';
import { across, axes, barOf, reach } from './solidgauge';

type V3 = [number, number, number];
type P2 = [number, number];
/** 자르는 데(끝에서 끝까지의 비): 파낸 데나 구멍이 고르게 놓인 자리와 겹치지 않게 어긋난 수다 */
const STATIONS = [0.031, 0.097, 0.187, 0.283, 0.391, 0.487, 0.603, 0.709, 0.811, 0.907, 0.967];
/** 같은 단면으로 보는 차이(m)와 넓이의 몫 */
const SAME = 5e-4;
const AREA = 2e-3;
/** 자르거나 파낸 데가 있다고 보는, 단면 × 길이와 부피의 차이의 몫 */
const TRIM = 1e-4;
/** 고리를 잇는 거리와, 한 직선으로 보는 거리(m) */
const WELD = 1e-6;
const FLAT = 1e-5;
/** 끝의 단면을 볼 때 끝면에서 떨어지는 거리(m) */
const EDGE = 1e-5;

export interface View {
  n: V3;
  u: V3;
  v: V3;
}
export interface Cross {
  loops: number[][];
  area: number;
  at: P2;
  box: [number, number, number, number];
  ix: number;
  iy: number;
}
const dot = (a: Readonly<V3>, x: number, y: number, z: number): number => a[0] * x + a[1] * y + a[2] * z;
export const viewOf = (n: V3): View => ((l) => ({ n, u: l[0], v: l[1] }))(across(n));

/** 고리들이 두른 넓이와 도심, 도심에서 본 2차 모멘트, 상자 */
export function measured(loops: number[][]): Cross | null {
  let [a, sx, sy, xx, yy] = [0, 0, 0, 0, 0];
  const box: Cross['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  const [ox, oy] = [loops[0]?.[0] ?? 0, loops[0]?.[1] ?? 0];
  for (const l of loops)
    for (let i = 0; i < l.length; i += 2) {
      const [x, y, p, q] = [l[i]! - ox, l[i + 1]! - oy, l[(i + 2) % l.length]! - ox, l[(i + 3) % l.length]! - oy];
      const c = x * q - p * y;
      a += c / 2;
      sx += ((x + p) * c) / 6;
      sy += ((y + q) * c) / 6;
      xx += ((x * x + x * p + p * p) * c) / 12;
      yy += ((y * y + y * q + q * q) * c) / 12;
      box[0] = Math.min(box[0], x + ox);
      box[1] = Math.min(box[1], y + oy);
      box[2] = Math.max(box[2], x + ox);
      box[3] = Math.max(box[3], y + oy);
    }
  if (Math.abs(a) < 1e-10) return null;
  const [cx, cy] = [sx / a, sy / a];
  return { loops, area: Math.abs(a), at: [cx + ox, cy + oy], box, ix: Math.abs(yy - a * cy * cy), iy: Math.abs(xx - a * cx * cx) };
}

/** 평면 n·p = at에서 자른 단면. 잘리는 것이 없으면 null */
export function crossAt(soups: readonly Float64Array[], { n, u, v }: View, at: number): Cross | null {
  const loops: number[][] = [];
  // 넓이는 점을 솎기 전의 고리에서 잰다: 작은 필릿은 솎은 만큼도 부피와의 차이로 보인다
  const fine: number[][] = [];
  for (const P of soups) {
    const seg: number[] = [];
    for (let o = 0; o < P.length; o += 9) {
      const d = [0, 3, 6].map((k) => dot(n, P[o + k]!, P[o + k + 1]!, P[o + k + 2]!) - at) as V3;
      const up = d.map((x) => x >= 0);
      if (up[0] === up[1] && up[1] === up[2]) continue;
      // 바깥에서 보아 반시계인 삼각형: 내려가는 변에서 올라가는 변으로 가면 속이 왼쪽이다
      const ends: [P2, P2] = [[0, 0], [0, 0]];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        if (up[i] === up[j]) continue;
        const t = d[i]! / (d[i]! - d[j]!);
        const p = [0, 1, 2].map((k) => P[o + i * 3 + k]! + (P[o + j * 3 + k]! - P[o + i * 3 + k]!) * t) as V3;
        ends[up[i] ? 0 : 1] = [dot(u, ...p), dot(v, ...p)];
      }
      seg.push(...ends[0], ...ends[1]);
    }
    if (!seg.length) continue;
    for (const l of traceLoops(seg, WELD)) {
      const s = simplify(l.flatMap((x, i): P2[] => (i % 2 ? [] : [[x, l[i + 1]!]])), true, FLAT);
      if (s && s.points.length >= 6) loops.push(s.points), fine.push(l);
    }
  }
  const all = loops.length ? measured(fine) : null;
  return all && { ...all, loops };
}

const level = (a: Cross, b: Cross): boolean => Math.abs(a.area - b.area) <= AREA * Math.max(a.area, b.area);
const wideOf = (c: Cross): number => Math.max(c.box[2] - c.box[0], c.box[3] - c.box[1]);

export interface Probe {
  view: View;
  lo: number;
  hi: number;
  cuts: (Cross | null)[];
  /** 자른 데의 절반 넘게 같은 자리에서 나온 단면. firm이면 나머지도 그 안에 들거나(파낸 데) 그것을 품는다(덧붙인 데): 꺾인 부재의 한쪽만 곧은 것이 아니다 */
  best?: Cross;
  firm?: boolean;
}
/** short는 단면보다 얼마나 짧아도 되는지(폭의 몫). 기둥과 보는 0.25, 이음쇠 사이의 짧은 덕트를 보는 설비(94차)는 0이다 */
export function probe(soups: readonly Float64Array[], d: V3, short = 0.25): Probe {
  const view = viewOf(d);
  const [lo, hi] = reach(soups, d);
  const cuts = STATIONS.map((f) => crossAt(soups, view, lo + (hi - lo) * f));
  const groups: Cross[][] = [];
  for (const c of cuts) {
    if (!c) continue;
    const g = groups.find(([o]) => level(o!, c) && o!.box.every((v, k) => Math.abs(v - c.box[k]!) <= SAME));
    if (g) g.push(c);
    else groups.push([c]);
  }
  const most = groups.reduce<Cross[]>((a, b) => (b.length > a.length ? b : a), []);
  // 구멍을 줄지어 낸 보: 상자가 같은 것들을 함께 센다
  const kin = most.length ? groups.filter((g) => g[0]!.box.every((v, k) => Math.abs(v - most[0]!.box[k]!) <= SAME)) : [];
  if (kin.reduce((n, g) => n + g.length, 0) * 2 <= cuts.length || hi - lo < short * wideOf(most[0]!)) return { view, lo, hi, cuts };
  const full = kin.filter((g) => g.length > 1 || g === most).reduce((a, b) => (b[0]!.area > a[0]!.area ? b : a));
  const best = full[full.length >> 1]!;
  const holds = (a: Cross['box'], b: Cross['box']): boolean => [0, 1, 2, 3].every((k) => (k < 2 ? b[k]! - a[k]! : a[k]! - b[k]!) >= -SAME);
  return { view, lo, hi, cuts, best, firm: cuts.every((c) => !c || holds(best.box, c.box) || holds(c.box, best.box)) };
}

/** 단면을 제 방향으로 돌려 왼쪽 아래를 원점으로: 가장 긴 변에 맞추고, 보는 위에 가까운 쪽을, 기둥은 긴 쪽(같으면 센 쪽)을 위로 */
export function seated(c: Cross, { u, v }: View, beam: boolean): FrameSection {
  let [long, dx, dy] = [0, 1, 0];
  for (const l of c.loops)
    for (let i = 0; i < l.length; i += 2) {
      const [x, y] = [l[(i + 2) % l.length]! - l[i]!, l[(i + 3) % l.length]! - l[i + 1]!];
      const d = Math.hypot(x, y);
      if (d > long + FLAT) [long, dx, dy] = [d, x / d, y / d];
    }
  const rise: P2 = [u[2], v[2]];
  const lying = beam && Math.hypot(...rise) > 0.1;
  // 둥근 단면에는 긴 변이 없다. 원을 나눈 다각형은 꼭짓점이 네모에 닿게 놓아야 어떻게 돌려 세웠든 폭이 지름이다
  if (long < 0.15 * wideOf(c)) {
    const spokes = c.loops[0]!.flatMap((x, i, l) => (i % 2 ? [] : [[x - c.at[0], l[i + 1]! - c.at[1]] as P2]));
    const r = spokes.map((p) => Math.hypot(...p));
    const even = r.every((v) => Math.abs(v - r[0]!) <= 1e-3 * r[0]!);
    [dx, dy] = even ? [spokes[0]![0] / r[0]!, spokes[0]![1] / r[0]!] : lying ? [rise[1] / Math.hypot(...rise), -rise[0] / Math.hypot(...rise)] : [1, 0];
  }
  const turned = (up: P2): Cross => measured(c.loops.map((l) => l.map((_, i) => (i % 2 ? l[i - 1]! * up[0] + l[i]! * up[1] : l[i]! * up[1] - l[i + 1]! * up[0]))))!;
  const ways: P2[] = [[-dy, dx], [dx, dy]];
  let got: Cross;
  if (lying) {
    const s = ways.map((w) => w[0] * rise[0] + w[1] * rise[1]) as P2;
    const k = Math.abs(s[0]) >= Math.abs(s[1]) - 1e-9 ? 0 : 1;
    got = turned(ways[k]!.map((x) => (s[k]! < 0 ? 0 - x : x)) as P2);
  } else {
    const [a, b] = ways.map(turned) as [Cross, Cross];
    const [p, q] = [a, b].map((x) => x.box[3] - x.box[1]) as P2;
    got = Math.abs(p - q) > SAME ? (p > q ? a : b) : a.ix >= b.ix * (1 - AREA) ? a : b;
  }
  const [x0, y0, x1, y1] = got.box;
  return { loops: got.loops.map((l) => l.map((t, i) => t - (i % 2 ? y0 : x0))), w: x1 - x0, h: y1 - y0, area: c.area, ix: got.ix, iy: got.iy };
}

/** 원이나 원관인 단면의 넓이와 2차 모멘트를 식으로 셈한 것과, 다각형으로 잰 넓이와의 비. 다른 꼴이면 없다 */
function rounded(s: FrameSection): { of: Pick<FrameSection, 'area' | 'ix' | 'iy'>; round: number } | null {
  const { form, sizes: [d, t] } = nameSection(s);
  if (form !== 'round' && form !== 'pipe') return null;
  const by = (n: number): number => d! ** n - (form === 'pipe' ? (d! - 2 * t!) ** n : 0);
  const [area, i] = [(Math.PI * by(2)) / 4, (Math.PI * by(4)) / 64];
  return { of: { area, ix: i, iy: i }, round: area / s.area };
}
/** 단면과, 둥근 것이면 부피에 곱할 비. least는 가늘어지는 부재의 가장 작은 데 */
function sectionOf(s: FrameSection, least = s): Pick<FrameMade, 'section' | 'round'> {
  const r = rounded(least) && rounded(s);
  return r ? { section: { ...s, ...r.of }, round: r.round } : { section: s };
}

/** 잰 것(FrameShape의 것). 축을 정할 수 없으면 빈 것 */
export interface FrameMade {
  long?: number;
  section?: FrameSection;
  bent?: true;
  varies?: [w: number, h: number];
  cut?: true;
  /** 둥근 단면(맨 위 주석): 형상의 부피에 곱할 비 */
  round?: number;
}
/**
 * soups는 개구부를 뚫기 전의 입체마다의 삼각형, vol은 그 부피. way는 파일이 단면을 민 쪽, spots는 배치의 세 축(모두 형상의 좌표의 단위 벡터)
 */
export function* gaugeFrame(soups: readonly Float64Array[], vol: number, beam: boolean, way: Readonly<V3> | undefined, spots: readonly Readonly<V3>[]): Generator<void, FrameMade> {
  const seen: Probe[] = [];
  const look = (d: Readonly<V3>): Probe => {
    const known = seen.find(({ view: { n } }) => Math.abs(dot(n, ...d)) > 1 - 1e-9);
    if (known) return known;
    const p = probe(soups, [...d]);
    seen.push(p);
    return p;
  };
  const done = (p: Probe): FrameMade => {
    const [long, { area }] = [p.hi - p.lo, p.best!];
    return { long, ...sectionOf(seated(p.best!, p.view, beam)), ...(Math.abs(vol - area * long) > TRIM * area * long ? { cut: true as const } : {}) };
  };
  const fits = (d: Readonly<V3>): boolean => (beam ? Math.abs(d[2]) < 0.9 : Math.abs(d[2]) >= 0.5);
  if (way && fits(way)) {
    const p = look(way);
    yield;
    // 긴 부재거나, 서 있는 기둥이면 민 쪽이 축이다
    if (p.best && p.firm && (!beam || p.hi - p.lo >= 1.2 * Math.hypot(p.best.box[2] - p.best.box[0], p.best.box[3] - p.best.box[1]))) return done(p);
  }
  const bar = (yield* barOf(soups, vol))?.d;
  const size = (d: Readonly<V3>): number => ((r) => r[1] - r[0])(reach(soups, d));
  const rank = (d: Readonly<V3>): number => (beam ? size(d) : Math.abs(d[2]));
  const own = [...spots].sort((a, b) => rank(b) - rank(a));
  const all = [...(bar ? [bar] : []), ...(way ? [way] : []), ...own];
  const order = [...all.filter(fits), ...all];
  for (const d of order) {
    const p = look(d);
    yield;
    if (p.best && p.firm) return done(p);
  }
  // 굽거나 가늘어지는 부재: 넓이로 본 겉이 가장 길게 뻗은 쪽
  const M = [0, 0, 0, 0, 0, 0];
  let [sum, mid]: [number, V3] = [0, [0, 0, 0]];
  const each = (see: (p: V3, a: number) => void): void => {
    for (const P of soups)
      for (let o = 0; o < P.length; o += 9) {
        const [a, b, c] = [0, 3, 6].map((k): V3 => [P[o + k]!, P[o + k + 1]!, P[o + k + 2]!]) as [V3, V3, V3];
        const [e, f] = [b, c].map((q) => q.map((x, k) => x - a[k]!)) as [V3, V3];
        see([0, 1, 2].map((k) => (a[k]! + b[k]! + c[k]!) / 3) as V3, Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2);
      }
  };
  each((p, a) => ((sum += a), p.forEach((x, k) => (mid[k]! += x * a))));
  mid = mid.map((x) => x / (sum || 1)) as V3;
  each((p, a) => [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]].forEach(([i, j], k) => (M[k]! += a * (p[i!]! - mid[i!]!) * (p[j!]! - mid[j!]!))));
  const chord = axes(M)[2]!;
  yield;
  const bent = curved(soups, chord, vol);
  if (bent) return { long: vol / bent.cut.area, ...sectionOf(seated(bent.cut, bent.view, beam)), bent: true };
  yield;
  for (const d of order) if (look(d).best) return done(look(d));
  for (const d of [...(bar ? [bar] : []), ...own.filter(fits), chord]) {
    const p = look(d);
    const cuts = p.cuts.flatMap((c) => c ?? []);
    if (cuts.length < STATIONS.length) continue;
    // 두 끝의 바로 안쪽까지: 가늘어지는 부재의 가장 큰 데와 작은 데는 끝이다
    const ends = [p.lo + EDGE, p.hi - EDGE].flatMap((at) => crossAt(soups, p.view, at) ?? []);
    const [big, small] = [1, -1].map((s) => [...cuts, ...ends].reduce((a, b) => ((b.area - a.area) * s > 0 ? b : a))) as [Cross, Cross];
    if (small.area < 0.1 * big.area || p.hi - p.lo < 1.2 * wideOf(big) || crooked(cuts) > 0.02 * (p.hi - p.lo)) continue;
    const least = seated(small, p.view, beam);
    return { long: p.hi - p.lo, ...sectionOf(seated(big, p.view, beam), least), varies: [least.w, least.h] };
  }
  return {};
}

/** 도심들이 처음과 끝을 이은 곧은 선에서 가장 멀리 벗어난 거리 */
export function crooked(cuts: readonly Cross[]): number {
  const [a, b] = [cuts[0]!.at, cuts[cuts.length - 1]!.at];
  return cuts.reduce((m, c, i) => ((f) => Math.max(m, Math.hypot(c.at[0] - a[0] - (b[0] - a[0]) * f, c.at[1] - a[1] - (b[1] - a[1]) * f)))((STATIONS[i]! - STATIONS[0]!) / (STATIONS[STATIONS.length - 1]! - STATIONS[0]!)), 0);
}

/** 굽거나 꺾인 부재의 단면: 도심을 이은 선에 똑바로 자른 일곱 군데 가운데 넷 이상이(꺾인 자리에 걸린 것은 다르다) 같을 때만 */
function curved(soups: readonly Float64Array[], d: V3, vol: number): { cut: Cross; view: View } | null {
  const view = viewOf(d);
  const [lo, hi] = reach(soups, d);
  const point = (f: number): V3 | null => {
    const s = lo + (hi - lo) * f;
    const c = crossAt(soups, view, s);
    return c && ([0, 1, 2].map((k) => view.n[k]! * s + view.u[k]! * c.at[0] + view.v[k]! * c.at[1]) as V3);
  };
  const square = (f: number): { cut: Cross; view: View } | null => {
    const [a, p, b] = [f - 0.02, f, f + 0.02].map(point);
    if (!a || !p || !b) return null;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const v = viewOf(b.map((x, k) => (x - a[k]!) / l) as V3);
    const cut = crossAt(soups, v, dot(v.n, ...p));
    return cut && { cut, view: v };
  };
  const like = (a: number, b: number): boolean => Math.abs(a - b) <= 0.01 * Math.max(a, b);
  const spots = [0.11, 0.23, 0.35, 0.47, 0.62, 0.77, 0.89];
  const found = spots.flatMap((f) => ((s) => (s ? [{ ...s, f }] : []))(square(f)));
  const groups = found.map((o) => found.filter(({ cut }) => like(cut.area, o.cut.area) && like(cut.ix + cut.iy, o.cut.ix + o.cut.iy)));
  const most = groups.reduce<typeof found>((a, b) => (b.length > a.length ? b : a), []);
  if (most.length < 4) return null;
  // 원을 128로 나눈 그물은 마디에서만 제 폭이고 그 사이에서는 0.03%까지 좁다: 가운데 것의 둘레에서 가장 넓은 데를 고른다
  const mid = most[most.length >> 1]!;
  let best: { cut: Cross; view: View } = mid;
  for (let k = -6; k <= 6; k++) ((s) => s && s.cut.area > best.cut.area && s.cut.area < 1.0004 * mid.cut.area && (best = s))(square(mid.f + k * 0.0061));
  const long = vol / best.cut.area;
  return long > 0.95 * (hi - lo) && long < 6 * (hi - lo) && long > 1.2 * wideOf(best.cut) ? best : null;
}
