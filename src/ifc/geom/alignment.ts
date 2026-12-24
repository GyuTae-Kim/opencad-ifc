/**
 * IFC4X3 정렬 곡선(33차): IfcCurveSegment로 적은 IfcCompositeCurve(평면 선형)와 그 위의 IfcGradientCurve(세로 선형)를 거리로 재는 길.
 *
 * 근거(buildingSMART IFC4.3 IfcCurveSegment·IfcClothoid·IfcPolynomialCurve·IfcGradientCurve 쪽과 부속서 E의 정렬 예제 값):
 * - 토막은 ParentCurve를 SegmentStart부터 SegmentLength만큼 자른 것이고, 시작점과 진행 방향이 Placement의 Location·RefDirection에 놓인다.
 *   SegmentLength가 음수면 부모 곡선을 거꾸로 지난다(반지름 500의 −400은 오른쪽으로 굽는다).
 * - IfcClothoid의 곡률은 변곡점부터 잰 길이 s에서 A·s/|A³|이다(A = ClothoidConstant, 음수면 오른쪽).
 * - IfcGradientCurve의 토막은 (바탕 곡선을 따른 거리, 높이) 좌표이고, 곡선의 거리는 바탕 곡선의 거리(수평 거리)다.
 * - 길이 0인 마지막 토막은 끝점 표시다.
 * 식이 그림으로만 실린 다른 나선(3차·7차·사인·코사인 나선)과 캔트(IfcSegmentedReferenceCurve)는 읽지 않는다. 틀린 자리보다 모른다고 하는 쪽이다.
 */
import type { ExpressId } from '../../contracts';
import { add, len, normalize, scale, sub, transformDir, transformPoint, type V3 } from '../../kernel/math';
import { StepTyped, type StepValue } from '../../kernel/part21';
import { placementMatrix } from './placement';
import { argsOf, farEps, type Geo, numOf, numsOf, refOf, refsOf } from './util';

/** 곡선 위의 한 자리: 점과 단위 접선 */
export interface Station {
  p: V3;
  t: V3;
}

/** 거리로 재는 길. 끝을 벗어난 거리는 끝의 접선으로 잇고, 토막이 꺾인 자리는 앞 토막의 것이다 */
export interface Path {
  length: number;
  at(d: number): Station;
  /** 현 높이가 chord를 넘지 않게 나눈 거리들(0과 length 포함) */
  stops(chord: number): number[];
}

/** 여덟 점 가우스–르장드르(반쪽) */
const NODES = [
  [0.1834346424956498, 0.362683783378362],
  [0.525532409916329, 0.3137066458778873],
  [0.7966664774136267, 0.2223810344533745],
  [0.9602898564975363, 0.1012285362903763],
] as const;

/** f(벡터 값)를 0~u에서 panels칸으로 나누어 적분한다 */
function integrate(f: (s: number) => readonly [number, number], u: number, panels: number): [number, number] {
  const h = u / panels / 2;
  let x = 0, y = 0;
  for (let k = 0; k < panels; k++)
    for (const [n, w] of NODES)
      for (const e of [-n, n]) {
        const v = f(h * (2 * k + 1 + e));
        x += v[0] * w;
        y += v[1] * w;
      }
  return [x * h, y * h];
}

/** 시작점이 원점이고 시작 방향이 +x인 평면 토막 */
interface Piece {
  /** 시작부터 u만큼 간 점과 방향 각 */
  at(u: number): [x: number, y: number, heading: number];
  /** 토막 안에서 가장 큰 곡률 */
  bend: number;
}

/** 곡률이 길이에 비례해 바뀌는 토막(직선·원호·클로소이드): k0 + k1·u */
function bending(k0: number, k1: number, length: number): Piece {
  const heading = (u: number) => u * (k0 + (k1 * u) / 2);
  return {
    at: (u) => {
      const turn = Math.abs(u) * (Math.abs(k0) + Math.abs(k1 * u) / 2);
      const [x, y] = integrate((s) => [Math.cos(heading(s)), Math.sin(heading(s))], u, Math.ceil(turn / 0.5) || 1);
      return [x, y, heading(u)];
    },
    bend: Math.max(Math.abs(k0), Math.abs(k0 + k1 * length)),
  };
}

/** IfcPolynomialCurve: x·y가 매개변수의 다항식(계수는 상수항부터). 길이는 매개변수 0부터 곡선을 따라 잰다 */
function polynomial(cx: number[], cy: number[], start: number, sign: number, length: number): Piece | null {
  const poly = (c: number[], u: number) => c.reduceRight((v, k) => v * u + k, 0);
  const diff = (c: number[]) => c.slice(1).map((k, i) => k * (i + 1));
  const [dx, dy] = [diff(cx), diff(cy)];
  const [ddx, ddy] = [diff(dx), diff(dy)];
  const speed = (u: number) => Math.hypot(poly(dx, u), poly(dy, u));
  /** 매개변수 0부터 길이 s만큼 간 매개변수 */
  const param = (s: number): number => {
    let u = 0;
    for (let i = 0; i < 60; i++) {
      const step = (s - integrate((v) => [speed(v), 0], u, 16)[0]) / speed(u);
      u += step;
      if (!(Math.abs(step) > 1e-13 * (1 + Math.abs(u)))) break;
    }
    return u;
  };
  const u0 = param(start);
  if (!Number.isFinite(u0)) return null;
  const head = (u: number) => Math.atan2(sign * poly(dy, u), sign * poly(dx, u));
  const h0 = head(u0);
  const [c, s] = [Math.cos(h0), Math.sin(h0)];
  let bend = 0;
  for (let k = 0; k <= 16; k++) {
    const u = param(start + (sign * length * k) / 16);
    bend = Math.max(bend, Math.abs(poly(dx, u) * poly(ddy, u) - poly(dy, u) * poly(ddx, u)) / speed(u) ** 3);
  }
  if (!Number.isFinite(bend)) return null;
  return {
    at: (d) => {
      const u = param(start + sign * d);
      const x = poly(cx, u) - poly(cx, u0), y = poly(cy, u) - poly(cy, u0);
      return [x * c + y * s, y * c - x * s, head(u) - h0];
    },
    bend,
  };
}

/** IfcCurveSegment(Transition, Placement, SegmentStart, SegmentLength, ParentCurve) → 길. 읽지 못하면 까닭을 알리고 null */
function curveSegment(g: Geo, id: ExpressId): Path | null {
  const s = g.store;
  const a = argsOf(s, id);
  const parent = refOf(a[4]);
  const t = s.typeName(parent);
  const pa = argsOf(s, parent);
  // 길이로 잰 값만 읽는다(IfcParameterValue로 적은 시작·길이는 명세가 받지 않는다)
  const measured = (v: StepValue | undefined) => (v instanceof StepTyped && v.type.toUpperCase() === 'IFCPARAMETERVALUE' ? NaN : numOf(v));
  const signed = measured(a[3]);
  const sign = signed < 0 ? -1 : 1;
  const length = Math.abs(signed);
  const start = measured(a[2]);
  const M = placementMatrix(s, refOf(a[1]));
  // 부모 곡선이 제 평면에서 뒤집혀 놓였으면(3차원 Position) 굽는 쪽을 알 수 없다
  const flat = t === 'IFCLINE' || placementMatrix(s, refOf(pa[0]))[10]! > 1 - 1e-9;
  let piece: Piece | null = null;
  // 직선과 원은 어디서 시작해도 같은 꼴이라 SegmentStart를 보지 않는다
  if (length === 0 || t === 'IFCLINE') piece = bending(0, 0, length);
  else if (t === 'IFCCIRCLE' && numOf(pa[1]) > 0) piece = bending(sign / numOf(pa[1]), 0, length);
  else if (t === 'IFCCLOTHOID' && numOf(pa[1])) {
    // κ(s) = A·s/|A³|. 거꾸로 지나면 굽는 쪽이 바뀐다: sign·κ(start + sign·u)
    const k = Math.sign(numOf(pa[1])) / numOf(pa[1]) ** 2;
    piece = bending(sign * k * start, k, length);
  } else if (t === 'IFCPOLYNOMIALCURVE' && !numsOf(pa[3]).length) piece = polynomial(numsOf(pa[1]), numsOf(pa[2]), start, sign, length);
  if (!piece || !flat || !Number.isFinite(length + piece.bend + piece.at(length)[0])) {
    g.warn('unsupported-curve-segment', t || `#${id}`);
    return null;
  }
  const { at, bend } = piece;
  return {
    length,
    at: (d) => {
      const u = Math.min(length, Math.max(0, d));
      const [x, y, h] = at(u);
      const dir = transformDir(M, [Math.cos(h), Math.sin(h), 0]);
      return { p: add(transformPoint(M, [x, y, 0]), scale(dir, d - u)), t: dir };
    },
    // 현 높이 = 토막 길이²·곡률/8. 급한 굽이는 30°마다 하나
    stops: (chord) => {
      const n = Math.ceil(Math.max(length * Math.sqrt(bend / (8 * chord)), (length * bend) / (Math.PI / 6), 1));
      return Array.from({ length: n + 1 }, (_, k) => (length * k) / n);
    },
  };
}

/**
 * 토막들을 차례로 잇는다. 이은 자리(앞 토막의 끝과 다음 토막의 시작)가 어긋나면 잘못 읽은 것이라 null —
 * 어림으로 적은 파일을 거르지 않게 토막 길이의 1%와 1 cm까지는 본다
 */
function segmentsOf(g: Geo, id: ExpressId): Path[] | null {
  const out: Path[] = [];
  for (const sid of refsOf(argsOf(g.store, id)[0])) {
    if (g.store.typeName(sid) !== 'IFCCURVESEGMENT') return null;
    const seg = curveSegment(g, sid);
    if (!seg) return null;
    const last = out[out.length - 1];
    if (last && len(sub(last.at(last.length).p, seg.at(0).p)) > last.length * 0.01 + g.eps * 1e7) {
      g.warn('unsupported-curve-segment', `#${sid}`);
      return null;
    }
    out.push(seg);
  }
  return out.some((x) => x.length > 0) ? out : null;
}

/** 정렬 곡선(IfcCurveSegment로 적은 IfcCompositeCurve·IfcGradientCurve) → 길. 다른 곡선이거나 읽지 못하면 null */
export function alignmentPath(g: Geo, id: ExpressId, plain: (id: ExpressId) => readonly V3[] | null): Path | null {
  const hit = g.caches.paths.get(id);
  if (hit !== undefined) {
    g.reuse(id);
    return hit;
  }
  const before = g.fresh();
  const t = g.store.typeName(id);
  const path = t === 'IFCCOMPOSITECURVE' ? horizontal(g, id) : t === 'IFCGRADIENTCURVE' ? gradient(g, id, plain) : null;
  g.caches.paths.set(id, path);
  g.keep(id, before);
  return path;
}

function horizontal(g: Geo, id: ExpressId): Path | null {
  const segs = segmentsOf(g, id)?.filter((s) => s.length > 0);
  return segs ? chain(segs) : null;
}

/** 길이가 있는 토막들을 이은 길 */
function chain(segs: Path[]): Path {
  const from: number[] = [];
  let length = 0;
  for (const s of segs) {
    from.push(length);
    length += s.length;
  }
  return {
    length,
    at: (d) => {
      let i = 0;
      while (i + 1 < segs.length && d > from[i + 1]! * (1 + 1e-12)) i++;
      return segs[i]!.at(d - from[i]!);
    },
    stops: (chord) => segs.flatMap((s, i) => s.stops(chord).map((d) => from[i]! + d)),
  };
}

/** 꺾은선 */
function polygon(pts: readonly V3[]): Path {
  return chain(
    pts.slice(1).map((q, i): Path => {
      const p = pts[i]!;
      const d = sub(q, p);
      return { length: len(d), at: (u) => ({ p: add(p, scale(normalize(d), u)), t: normalize(d) }), stops: () => [0, len(d)] };
    }),
  );
}

/** IfcGradientCurve(Segments, SelfIntersect, BaseCurve, EndPoint): 바탕 곡선의 거리마다 높이를 얹는다 */
function gradient(g: Geo, id: ExpressId, plain: (id: ExpressId) => readonly V3[] | null): Path | null {
  const base = refOf(argsOf(g.store, id)[2]);
  if (!base) return null;
  const pts = g.store.typeName(base) === 'IFCGRADIENTCURVE' ? null : (alignmentPath(g, base, plain) ?? plain(base));
  const plan = pts && ('at' in pts && !Array.isArray(pts) ? (pts as Path) : polygon(pts as readonly V3[]));
  const segs = segmentsOf(g, id)?.filter((s) => s.length > 0);
  if (!plan || !segs) return null;
  const from = segs.map((s) => s.at(0).p[0]);
  // 거리가 늘지 않는 세로 토막(수직으로 서거나 거꾸로 간다)은 높이가 하나로 정해지지 않는다
  if (segs.some((s) => Array.from({ length: 17 }, (_, k) => s.at((s.length * k) / 16).t[0]).some((x) => !(x > 1e-6)))) {
    g.warn('unsupported-curve-segment', `#${id}`);
    return null;
  }
  /** 바탕 곡선의 거리 d에서 높이와 기울기 */
  const height = (d: number): [number, number] => {
    let i = 0;
    while (i + 1 < segs.length && d > from[i + 1]! + farEps(g.eps, [d])) i++;
    const s = segs[i]!;
    // 토막의 가로 자리가 d가 되는 길이를 찾는다
    let u = d - from[i]!;
    let q = s.at(u);
    for (let k = 0; k < 30; k++) {
      const step = (d - q.p[0]) / q.t[0];
      u += step;
      q = s.at(u);
      if (!(Math.abs(step) > 1e-12 * (1 + Math.abs(u)))) break;
    }
    return [q.p[1], q.t[1] / q.t[0]];
  };
  return {
    length: plan.length,
    at: (d) => {
      const { p, t } = plan.at(d);
      const [z, slope] = height(d);
      const run = Math.hypot(t[0], t[1]);
      return { p: [p[0], p[1], z], t: normalize([t[0], t[1], slope * run]) };
    },
    stops: (chord) => {
      const all = [...plan.stops(chord), ...segs.flatMap((s) => s.stops(chord).map((u) => s.at(u).p[0]))].filter((d) => d >= 0 && d <= plan.length);
      return all.sort((a, b) => a - b).filter((d, i) => !i || d - all[i - 1]! > farEps(g.eps, [d]));
    },
  };
}
