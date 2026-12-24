/**
 * IFC 곡선 → 꺾은선 점(곡선 자신의 좌표, 2D 곡선은 z = 0).
 * IfcPolyline, IfcIndexedPolyCurve(IfcLineIndex·IfcArcIndex — 세 점 호, Segments가 없으면 곧은 선),
 * IfcCompositeCurve(토막 SameSense, IFC4X3 IfcCurveSegment)·IfcGradientCurve(alignment.ts), IfcTrimmedCurve(IfcLine·IfcCircle·IfcEllipse·꺾은선 바탕),
 * IfcCircle·IfcEllipse(한 바퀴), IfcBSplineCurveWithKnots(+유리 — WeightsData를 가진 하위형), IfcOffsetCurve2D(꺾은선 띄움).
 */
import type { ExpressId } from '../../contracts';
import { BSplineCurve } from '../../kernel/curves';
import { add, cross, dot, invert, len, normalize, scale, sub, transformPoint, type V3 } from '../../kernel/math';
import { expandKnots, NurbsCurve } from '../../kernel/nurbs';
import { StepRef, StepTyped, type StepValue } from '../../kernel/part21';
import { alignmentPath } from './alignment';
import { placementMatrix } from './placement';
import { argsOf, boolOf, cleanRing, enumOf, farEps, type Geo, listOf, numOf, numsOf, type P2, pointOf, refOf, refsOf } from './util';

const TWO_PI = Math.PI * 2;

/** 곡선 점(같은 곡선은 캐시 — 돌려준 배열을 고치지 않는다). 읽을 수 없으면 null */
export function curvePoints(g: Geo, id: ExpressId): readonly V3[] | null {
  if (!id) return null;
  const hit = g.caches.curves.get(id) as V3[] | null | undefined;
  if (hit !== undefined) {
    g.reuse(id);
    return hit;
  }
  let pts: V3[] | null = null;
  if (g.depth > 32) {
    g.warn('curve-depth', `#${id}`);
    return null;
  }
  g.depth++;
  const before = g.fresh();
  try {
    pts = evalCurve(g, id);
  } catch (e) {
    g.warn('curve-error', `#${id} ${(e as Error).message}`);
    pts = null;
  } finally {
    g.depth--;
  }
  if (pts && (pts.length < 2 || !pts.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])))) pts = null;
  g.caches.curves.set(id, pts);
  g.keep(id, before);
  return pts;
}

/**
 * 끝이 없거나 닫힌 바탕 곡선(IfcLine·IfcCircle·IfcEllipse)의 매개변수 u0~u1 토막 — 쓸기 입체의 StartParam·EndParam.
 * 원·타원은 프로젝트 평면각 단위이고 없는 쪽은 한 바퀴의 처음·끝, 직선은 IfcVector 크기 단위이고 둘 다 있어야 한다. 다른 곡선이면 null.
 */
export function basisRange(g: Geo, id: ExpressId, u0: number, u1: number): V3[] | null {
  const t = g.store.typeName(id);
  if (t === 'IFCLINE') {
    const at = lineAt(g, id);
    return at && Number.isFinite(u0) && Number.isFinite(u1) && u1 > u0 ? [at(u0), at(u1)] : null;
  }
  if (t !== 'IFCCIRCLE' && t !== 'IFCELLIPSE') return null;
  const c = conic(g, id);
  if (!c) return null;
  const a = Number.isFinite(u0) ? u0 * g.angleToRad : 0;
  let b = Number.isFinite(u1) ? u1 * g.angleToRad : TWO_PI;
  while (b <= a + 1e-12) b += TWO_PI;
  // 한 바퀴를 넘으면 닫힌 곡선 그대로
  return b - a >= TWO_PI - 1e-9 ? null : conicArc(g, c, a, b);
}

/** 닫힌 2D 고리(닫는 점·겹친 점 뺌). 3점 미만이면 null */
export function curveLoop2D(g: Geo, id: ExpressId): P2[] | null {
  const pts = curvePoints(g, id);
  if (!pts) return null;
  const r = cleanRing(
    pts.map((p) => [p[0], p[1]] as P2),
    g.eps,
  );
  return r.length >= 3 ? r : null;
}

function evalCurve(g: Geo, id: ExpressId): V3[] | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  switch (t) {
    case 'IFCPOLYLINE': {
      const out: V3[] = [];
      for (const r of refsOf(a[0])) {
        const p = pointOf(s, r);
        if (p) out.push(p);
      }
      return dedupe(out, g.eps);
    }
    case 'IFCINDEXEDPOLYCURVE':
      return indexedPolyCurve(g, a);
    case 'IFCCOMPOSITECURVE':
    case 'IFCGRADIENTCURVE': {
      // 정렬 곡선은 한 토막이라도 읽지 못하면 통째로 읽지 않는다(이어지지 않는 곡선이 된다)
      const segs = refsOf(a[0]);
      if (t === 'IFCCOMPOSITECURVE' && !segs.some((x) => s.typeName(x) === 'IFCCURVESEGMENT')) return compositeCurve(g, a);
      const path = alignmentPath(g, id, (c) => curvePoints(g, c));
      if (path) return path.stops(g.chord).map((d) => path.at(d).p);
      g.warn('unsupported-curve', t);
      return null;
    }
    case 'IFCCOMPOSITECURVEONSURFACE':
      return compositeCurve(g, a);
    case 'IFCTRIMMEDCURVE':
      return trimmedCurve(g, id, a);
    case 'IFCCIRCLE':
    case 'IFCELLIPSE': {
      const c = conic(g, id);
      if (!c) return null;
      const n = Math.max(8, g.arcSegments(Math.max(c.a, c.b), TWO_PI));
      const out: V3[] = [];
      for (let k = 0; k < n; k++) out.push(c.at((TWO_PI * k) / n));
      out.push(out[0]!);
      return out;
    }
    case 'IFCBSPLINECURVEWITHKNOTS':
    case 'IFCRATIONALBSPLINECURVEWITHKNOTS':
      return bspline(g, t, a);
    case 'IFCOFFSETCURVE2D':
      return offsetCurve(g, a);
    case 'IFCLINE':
      g.warn('unbounded-curve', `IfcLine #${id}`);
      return null;
    default:
      g.warn('unsupported-curve', t);
      return null;
  }
}

function dedupe(pts: V3[], eps: number): V3[] {
  const out: V3[] = [];
  if (pts.length) eps = farEps(eps, pts[0]!);
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.abs(q[0] - p[0]) <= eps && Math.abs(q[1] - p[1]) <= eps && Math.abs(q[2] - p[2]) <= eps) continue;
    out.push(p);
  }
  return out;
}

/** 이어 붙이기: 앞 토막 끝과 같은 첫 점은 뺀다 */
function join(out: V3[], pts: readonly V3[], eps: number): void {
  if (pts.length) eps = farEps(eps, pts[0]!);
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k]!;
    const q = out[out.length - 1];
    if (q && Math.abs(q[0] - p[0]) <= eps && Math.abs(q[1] - p[1]) <= eps && Math.abs(q[2] - p[2]) <= eps) continue;
    out.push(p);
  }
}

/** IfcCartesianPointList2D/3D(CoordList[, TagList]) — IFC4X3에서 TagList가 붙었어도 CoordList는 첫 인자 */
export function pointList(g: Geo, id: ExpressId): V3[] {
  const out: V3[] = [];
  for (const row of listOf(argsOf(g.store, id)[0])) {
    const c = numsOf(row);
    out.push([c[0] ?? 0, c[1] ?? 0, c[2] ?? 0]);
  }
  return out;
}

function indexedPolyCurve(g: Geo, a: readonly StepValue[]): V3[] | null {
  // IfcIndexedPolyCurve(Points, Segments?, SelfIntersect?)
  const P = pointList(g, refOf(a[0]));
  if (P.length < 2) return null;
  const segs = listOf(a[1]);
  if (!segs.length) return dedupe(P, g.eps);
  const at = (i: number): V3 | null => P[Math.round(i) - 1] ?? null; // 1부터 센다
  const out: V3[] = [];
  for (const sg of segs) {
    const kind = sg instanceof StepTyped ? sg.type.toUpperCase() : '';
    const idx = numsOf(sg);
    if (kind === 'IFCARCINDEX' && idx.length >= 3) {
      const A = at(idx[0]!), B = at(idx[1]!), C = at(idx[2]!);
      if (!A || !B || !C) continue;
      join(out, arc3(g, A, B, C), g.eps);
    } else {
      const pts: V3[] = [];
      for (const i of idx) {
        const p = at(i);
        if (p) pts.push(p);
      }
      join(out, pts, g.eps);
    }
  }
  return out.length >= 2 ? out : null;
}

/** 세 점 A → B → C를 지나는 호(한 직선이면 곧은 선) */
export function arc3(g: Geo, A: V3, B: V3, C: V3): V3[] {
  const ab = sub(B, A);
  const ac = sub(C, A);
  const n = cross(ab, ac);
  const nl = len(n);
  const size = Math.max(len(ab), len(ac));
  if (!(nl > 1e-12 * size * size)) return [A, C];
  // 외심: C + ((|a|² b − |b|² a) × (a × b)) / (2 |a × b|²), a = A − C, b = B − C
  const va = sub(A, C);
  const vb = sub(B, C);
  const axb = cross(va, vb);
  const l2 = dot(axb, axb);
  const num = cross(sub(scale(vb, dot(va, va)), scale(va, dot(vb, vb))), axb);
  const ctr = add(C, scale(num, 1 / (2 * l2)));
  const r = len(sub(A, ctr));
  const w = normalize(n);
  const u = normalize(sub(A, ctr));
  const v = cross(w, u);
  const dc = sub(C, ctr);
  let sweep = Math.atan2(dot(dc, v), dot(dc, u));
  if (sweep <= 0) sweep += TWO_PI;
  const segs = g.arcSegments(r, sweep);
  const out: V3[] = [A];
  for (let k = 1; k < segs; k++) {
    const t = (sweep * k) / segs;
    out.push(add(ctr, add(scale(u, r * Math.cos(t)), scale(v, r * Math.sin(t)))));
  }
  out.push(C);
  return out;
}

function compositeCurve(g: Geo, a: readonly StepValue[]): V3[] | null {
  // IfcCompositeCurve(Segments, SelfIntersect). 토막 IfcCompositeCurveSegment(Transition, SameSense, ParentCurve) —
  // IFC4X3의 IfcSegment 상위형이 Transition을 갖고 순서는 같다. IFC4X3 IfcCurveSegment(정렬 곡선)는 alignment.ts가 읽는다
  const out: V3[] = [];
  for (const sid of refsOf(a[0])) {
    const st = g.store.typeName(sid);
    const sa = argsOf(g.store, sid);
    if (st !== 'IFCCOMPOSITECURVESEGMENT' && st !== 'IFCREPARAMETRISEDCOMPOSITECURVESEGMENT') {
      g.warn('unsupported-curve-segment', st);
      continue;
    }
    const pts = curvePoints(g, refOf(sa[2]));
    if (!pts) {
      g.warn('bad-curve-segment', `#${sid}`);
      continue;
    }
    join(out, boolOf(sa[1], true) ? pts : pts.slice().reverse(), g.eps);
  }
  return out.length >= 2 ? out : null;
}

interface Conic {
  a: number;
  b: number;
  at(t: number): V3;
  /** 곡선 국소 좌표의 점 → 매개변수 각 */
  param(p: V3): number;
}

function conic(g: Geo, id: ExpressId): Conic | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  // IfcCircle(Position, Radius) · IfcEllipse(Position, SemiAxis1, SemiAxis2)
  const M = placementMatrix(s, refOf(a[0]));
  const ra = numOf(a[1]);
  const rb = t === 'IFCELLIPSE' ? numOf(a[2]) : ra;
  if (!(ra > 0) || !(rb > 0)) {
    g.warn('bad-conic', `#${id}`);
    return null;
  }
  const inv = invert(M);
  return {
    a: ra,
    b: rb,
    at: (u: number) => transformPoint(M, [ra * Math.cos(u), rb * Math.sin(u), 0]),
    param: (p: V3) => {
      const q = inv ? transformPoint(inv, p) : p;
      const u = Math.atan2(q[1] / rb, q[0] / ra);
      return u < 0 ? u + TWO_PI : u;
    },
  };
}

function conicArc(g: Geo, c: Conic, u1: number, u2: number): V3[] {
  const n = g.arcSegments(Math.max(c.a, c.b), u2 - u1);
  const out: V3[] = [];
  for (let k = 0; k <= n; k++) out.push(c.at(u1 + ((u2 - u1) * k) / n));
  return out;
}

/** IfcLine(Pnt, Dir: IfcVector(Orientation, Magnitude)) — 매개변수 u의 점 = Pnt + u·Orientation·Magnitude */
function lineAt(g: Geo, id: ExpressId): ((u: number) => V3) | null {
  const s = g.store;
  const la = argsOf(s, id);
  const o = pointOf(s, refOf(la[0])) ?? [0, 0, 0];
  const va = argsOf(s, refOf(la[1]));
  const d0 = pointOrDir(g, refOf(va[0]));
  if (!d0) return null;
  const d = scale(normalize(d0), numOf(va[1], 1));
  return (u) => add(o, scale(d, u));
}

/**
 * IfcTrimmedCurve(BasisCurve, Trim1, Trim2, SenseAgreement, MasterRepresentation).
 * 매개변수는 원·타원이면 프로젝트 평면각 단위(angleToRad), MasterRepresentation이 CARTESIAN이면 점 자르기를 먼저 쓴다.
 * SenseAgreement가 거짓이면 매개변수가 줄어드는 쪽(원은 시계 방향)으로 Trim1 → Trim2.
 */
function trimmedCurve(g: Geo, id: ExpressId, a: readonly StepValue[]): V3[] | null {
  const s = g.store;
  const basis = refOf(a[0]);
  const bt = s.typeName(basis);
  const sense = boolOf(a[3], true);
  const master = enumOf(a[4]);
  const trim = (v: StepValue | undefined): { p: V3 | null; t: number } => {
    let p: V3 | null = null;
    let t = NaN;
    for (const x of listOf(v)) {
      if (x instanceof StepRef) p ??= pointOf(s, x.id);
      else if (Number.isNaN(t)) t = numOf(x);
    }
    return { p, t };
  };
  const t1 = trim(a[1]);
  const t2 = trim(a[2]);
  const usePoint = (x: { p: V3 | null; t: number }) => !!x.p && (master === 'CARTESIAN' || Number.isNaN(x.t));
  if (bt === 'IFCCIRCLE' || bt === 'IFCELLIPSE') {
    const c = conic(g, basis);
    if (!c) return null;
    const ang = (x: { p: V3 | null; t: number }) => (usePoint(x) ? c.param(x.p!) : x.t * g.angleToRad);
    let u1 = ang(t1);
    let u2 = ang(t2);
    if (!Number.isFinite(u1) || !Number.isFinite(u2)) {
      g.warn('bad-trim', `#${id}`);
      return null;
    }
    if (sense) {
      while (u2 <= u1) u2 += TWO_PI;
      while (u2 - u1 > TWO_PI + 1e-12) u2 -= TWO_PI;
    } else {
      while (u2 >= u1) u2 -= TWO_PI;
      while (u1 - u2 > TWO_PI + 1e-12) u2 += TWO_PI;
    }
    const out = conicArc(g, c, u1, u2);
    // 점 자르기면 끝점을 그 점 그대로(이웃 토막과 틈 없이)
    if (usePoint(t1)) out[0] = t1.p!;
    if (usePoint(t2)) out[out.length - 1] = t2.p!;
    return out;
  }
  if (bt === 'IFCLINE') {
    const line = lineAt(g, basis);
    if (!line) return null;
    const at = (x: { p: V3 | null; t: number }): V3 | null => (usePoint(x) ? x.p : Number.isFinite(x.t) ? line(x.t) : null);
    const p1 = at(t1);
    const p2 = at(t2);
    return p1 && p2 ? [p1, p2] : null;
  }
  // 꺾은선·복합 곡선 바탕: 점 자르기는 가장 가까운 곳, 매개변수 자르기는 꺾은선 토막 번호(0부터)
  const pts = curvePoints(g, basis);
  if (!pts) return null;
  const pos = (x: { p: V3 | null; t: number }): number => (usePoint(x) ? nearestParam(pts, x.p!) : bt === 'IFCPOLYLINE' && Number.isFinite(x.t) ? x.t : NaN);
  let s1 = pos(t1);
  let s2 = pos(t2);
  if (Number.isNaN(s1) || Number.isNaN(s2)) {
    g.warn('unsupported-trim', bt);
    return null;
  }
  s1 = Math.min(Math.max(s1, 0), pts.length - 1);
  s2 = Math.min(Math.max(s2, 0), pts.length - 1);
  return sliceByParam(pts, s1, s2);
}

function pointOrDir(g: Geo, id: ExpressId): V3 | null {
  const c = numsOf(argsOf(g.store, id)[0]);
  return c.length >= 2 ? [c[0]!, c[1]!, c[2] ?? 0] : null;
}

function nearestParam(pts: readonly V3[], p: V3): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const d = sub(pts[i + 1]!, a);
    const l2 = dot(d, d);
    const t = l2 > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), d) / l2)) : 0;
    const q = add(a, scale(d, t));
    const dd = len(sub(q, p));
    if (dd < bd) {
      bd = dd;
      best = i + t;
    }
  }
  return best;
}

function pointAt(pts: readonly V3[], s: number): V3 {
  const i = Math.min(pts.length - 2, Math.max(0, Math.floor(s)));
  const f = s - i;
  const a = pts[i]!;
  const b = pts[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export function sliceByParam(pts: readonly V3[], s1: number, s2: number): V3[] {
  const out: V3[] = [pointAt(pts, s1)];
  if (s2 >= s1) for (let k = Math.floor(s1) + 1; k < s2; k++) out.push(pts[k]!);
  else for (let k = Math.ceil(s1) - 1; k > s2; k--) out.push(pts[k]!);
  out.push(pointAt(pts, s2));
  return out;
}

function bspline(g: Geo, t: string, a: readonly StepValue[]): V3[] | null {
  // IfcBSplineCurveWithKnots(Degree, ControlPointsList, CurveForm, ClosedCurve, SelfIntersect, KnotMultiplicities, Knots, KnotSpec)
  // IfcRationalBSplineCurveWithKnots: + WeightsData(8) — IFC에서는 복합 인스턴스가 아니라 하위형이다
  const deg = Math.round(numOf(a[0]));
  const ctrl: V3[] = [];
  for (const r of refsOf(a[1])) {
    const p = pointOf(g.store, r);
    if (p) ctrl.push(p);
  }
  if (!(deg >= 1) || deg > 32 || ctrl.length < deg + 1) {
    g.warn('bad-bspline');
    return null;
  }
  const knots = expandKnots(numsOf(a[5]), numsOf(a[6]), deg, ctrl.length);
  if (!knots.length) {
    g.warn('bad-bspline');
    return null;
  }
  const w = t === 'IFCRATIONALBSPLINECURVEWITHKNOTS' ? numsOf(a[8]) : null;
  const c = new BSplineCurve(new NurbsCurve(deg, knots, ctrl, w && w.length === ctrl.length ? w : null));
  const ts: number[] = [];
  c.sample(c.t0, c.t1, { chord: g.chord, angle: Math.PI / 12 }, ts);
  return [c.point(c.t0), ...ts.map((u) => c.point(u)), c.point(c.t1)];
}

function offsetCurve(g: Geo, a: readonly StepValue[]): V3[] | null {
  // IfcOffsetCurve2D(BasisCurve, Distance, SelfIntersect)
  const pts = curvePoints(g, refOf(a[0]));
  const d = numOf(a[1]);
  return pts && Number.isFinite(d) ? offsetPoints(pts, d, g.eps) : null;
}

/** 꺾은선을 진행 방향 왼쪽(접선의 직교 보완 — xy 평면)으로 d만큼 띄운다. 모퉁이는 맞대기, 닫힌 선은 닫힌 채 */
export function offsetPoints(pts: readonly V3[], d: number, eps: number): V3[] {
  const closed = pts.length > 2 && len(sub(pts[0]!, pts[pts.length - 1]!)) <= eps;
  const P = closed ? pts.slice(0, -1) : pts.slice();
  const n = P.length;
  const out: V3[] = [];
  const nrm = (i: number): [number, number] => {
    const p = P[i]!;
    const q = P[(i + 1) % n]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
  };
  for (let i = 0; i < n; i++) {
    const hasPrev = closed || i > 0;
    const hasNext = closed || i < n - 1;
    const n0 = hasPrev ? nrm((i - 1 + n) % n) : null;
    const n1 = hasNext ? nrm(i) : null;
    let m: [number, number];
    if (n0 && n1) {
      const sx = n0[0] + n1[0];
      const sy = n0[1] + n1[1];
      const c = (sx * n1[0] + sy * n1[1]) || 1;
      m = [sx / c, sy / c]; // 맞대기(miter): n1과 내적이 1
    } else m = (n0 ?? n1)!;
    const p = P[i]!;
    out.push([p[0] + m[0] * d, p[1] + m[1] * d, p[2]]);
  }
  if (closed) out.push(out[0]!);
  return out;
}
