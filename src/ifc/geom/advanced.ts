/**
 * 곡면 면(IfcAdvancedFace·IfcFaceSurface)과 모서리 고리(IfcEdgeLoop): IfcAdvancedBrep(+WithVoids)와 면 모형 안의 곡면 면.
 * 모서리(IfcEdgeCurve)는 꼭짓점 사이를 곡선 매개변수로 나누고 결과를 모서리마다 기억해, 이웃 면이 같은 경계 점을 쓴다(틈 없음).
 * 곡면은 kernel 곡면(평면·원기둥·구·원환·B-스플라인(+유리 — WeightsData를 가진 하위형)·돌출·회전)으로 바꿔 kernel tessellateFace로 삼각화한다.
 * IFC 기하 자원은 ISO 10303-42에서 왔으므로 매개변수화가 kernel(STEP)과 같다.
 */
import type { ExpressId } from '../../contracts';
import { BSplineCurve, CircleCurve, type Curve, EllipseCurve, LineCurve, PolylineCurve } from '../../kernel/curves';
import { dist, type Frame, normalize, scale, transformPoint, type V3 } from '../../kernel/math';
import { expandKnots, NurbsCurve, NurbsSurface } from '../../kernel/nurbs';
import { BSplineSurface, CylinderSurface, ExtrusionSurface, PlaneSurface, RevolutionSurface, SphereSurface, type Surface, TorusSurface } from '../../kernel/surfaces';
import { newell, tessellateFace, tessellatePlanarLoops, type MeshOut } from '../../kernel/tessellate';
import { curvePoints } from './curves';
import { placementMatrix } from './placement';
import { profileOf } from './profiles';
import { argsOf, boolOf, dirOf, type Geo, listOf, numOf, numsOf, pointOf, refOf, refsOf } from './util';

const edgeCache = new WeakMap<object, Map<ExpressId, V3[] | null>>();

function frameOf(g: Geo, placement: ExpressId): Frame {
  const m = placementMatrix(g.store, placement);
  return { o: [m[12]!, m[13]!, m[14]!], x: normalize([m[0]!, m[1]!, m[2]!]), y: normalize([m[4]!, m[5]!, m[6]!]), z: normalize([m[8]!, m[9]!, m[10]!]) };
}

/** IFC 곡선 → kernel 곡선(모서리 나누기용). 모르는 곡선은 꺾은선으로 */
function kernelCurve(g: Geo, id: ExpressId, depth = 0): Curve | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  switch (t) {
    case 'IFCLINE': {
      const o = pointOf(s, refOf(a[0]));
      const va = argsOf(s, refOf(a[1]));
      const d = dirOf(s, refOf(va[0]));
      if (!o || !d) return null;
      return new LineCurve(o, scale(normalize(d), numOf(va[1], 1)));
    }
    case 'IFCCIRCLE':
      return numOf(a[1]) > 0 ? new CircleCurve(frameOf(g, refOf(a[0])), numOf(a[1])) : null;
    case 'IFCELLIPSE':
      return numOf(a[1]) > 0 && numOf(a[2]) > 0 ? new EllipseCurve(frameOf(g, refOf(a[0])), numOf(a[1]), numOf(a[2])) : null;
    case 'IFCTRIMMEDCURVE':
      // 모서리 끝은 꼭짓점이 정한다 — 바탕 곡선만 쓴다
      return depth < 4 ? kernelCurve(g, refOf(a[0]), depth + 1) : null;
    case 'IFCBSPLINECURVEWITHKNOTS':
    case 'IFCRATIONALBSPLINECURVEWITHKNOTS': {
      const deg = Math.round(numOf(a[0]));
      const ctrl = refsOf(a[1]).map((r) => pointOf(s, r) ?? ([0, 0, 0] as V3));
      if (!(deg >= 1) || ctrl.length < deg + 1) return null;
      const knots = expandKnots(numsOf(a[5]), numsOf(a[6]), deg, ctrl.length);
      if (!knots.length) return null;
      const w = t === 'IFCRATIONALBSPLINECURVEWITHKNOTS' ? numsOf(a[8]) : null;
      return new BSplineCurve(new NurbsCurve(deg, knots, ctrl, w && w.length === ctrl.length ? w : null));
    }
  }
  const pts = curvePoints(g, id);
  return pts ? new PolylineCurve(pts.slice()) : null;
}

/** IfcEdgeCurve(EdgeStart, EdgeEnd, EdgeGeometry, SameSense) → 처음 꼭짓점에서 끝 꼭짓점까지의 점(기억) */
function edgePoints(g: Geo, edge: ExpressId): V3[] | null {
  let cache = edgeCache.get(g.caches);
  if (!cache) edgeCache.set(g.caches, (cache = new Map()));
  const hit = cache.get(edge);
  if (hit !== undefined) {
    g.reuse(edge);
    return hit;
  }
  const before = g.fresh();
  const s = g.store;
  const a = argsOf(s, edge);
  // IfcVertexPoint(VertexGeometry)
  const p0 = pointOf(s, refOf(argsOf(s, refOf(a[0]))[0]));
  const p1 = pointOf(s, refOf(argsOf(s, refOf(a[1]))[0]));
  let out: V3[] | null = null;
  if (p0 && p1) {
    const t = s.typeName(edge);
    if (t !== 'IFCEDGECURVE') out = [p0, p1];
    else {
      const c = kernelCurve(g, refOf(a[2]));
      if (!c || c.linear) out = [p0, p1];
      else {
        const same = boolOf(a[3], true);
        const ta = c.project(p0);
        let tb = c.project(p1);
        if (c.period > 0) {
          if (same) {
            while (tb <= ta + 1e-12) tb += c.period;
            while (tb - ta > c.period + 1e-12) tb -= c.period;
          } else {
            while (tb >= ta - 1e-12) tb -= c.period;
            while (ta - tb > c.period + 1e-12) tb += c.period;
          }
        }
        const ts: number[] = [];
        c.sample(ta, tb, { chord: g.chord * 2, angle: Math.PI / 12 }, ts);
        out = [p0, ...ts.map((u) => c.point(u)), p1];
      }
    }
  }
  cache.set(edge, out);
  g.keep(edge, before);
  return out;
}

/** IfcEdgeLoop(EdgeList: IfcOrientedEdge(EdgeStart*, EdgeEnd*, EdgeElement, Orientation)) → 닫힌 고리 점(처음 점 반복 없음) */
export function edgeLoopPoints(g: Geo, loop: ExpressId): V3[] | null {
  const s = g.store;
  const out: V3[] = [];
  for (const oe of refsOf(argsOf(s, loop)[0])) {
    let pts: V3[] | null;
    let fwd = true;
    if (s.typeName(oe) === 'IFCORIENTEDEDGE') {
      const oa = argsOf(s, oe);
      pts = edgePoints(g, refOf(oa[2]));
      fwd = boolOf(oa[3], true);
    } else pts = edgePoints(g, oe);
    if (!pts) return null;
    const seq = fwd ? pts : pts.slice().reverse();
    for (let k = 0; k < seq.length - 1; k++) {
      const p = seq[k]!;
      const q = out[out.length - 1];
      if (q && q[0] === p[0] && q[1] === p[1] && q[2] === p[2]) continue;
      out.push(p);
    }
  }
  while (out.length > 1 && dist(out[0]!, out[out.length - 1]!) === 0) out.pop();
  return out.length >= 3 ? out : null;
}

/** IFC 곡면 → kernel 곡면(모르면 null) */
export function kernelSurface(g: Geo, id: ExpressId): Surface | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  const eps = g.eps * 100;
  switch (t) {
    case 'IFCPLANE':
      return new PlaneSurface(frameOf(g, refOf(a[0])));
    case 'IFCCYLINDRICALSURFACE':
      return numOf(a[1]) > 0 ? new CylinderSurface(frameOf(g, refOf(a[0])), numOf(a[1])) : null;
    case 'IFCSPHERICALSURFACE':
      return numOf(a[1]) > 0 ? new SphereSurface(frameOf(g, refOf(a[0])), numOf(a[1])) : null;
    case 'IFCTOROIDALSURFACE':
      return numOf(a[1]) > 0 && numOf(a[2]) > 0 ? new TorusSurface(frameOf(g, refOf(a[0])), numOf(a[1]), numOf(a[2])) : null;
    case 'IFCBSPLINESURFACEWITHKNOTS':
    case 'IFCRATIONALBSPLINESURFACEWITHKNOTS': {
      // (UDegree, VDegree, ControlPointsList, SurfaceForm, UClosed, VClosed, SelfIntersect, UMultiplicities, VMultiplicities,
      //  UKnots, VKnots, KnotSpec[, WeightsData])
      const du = Math.round(numOf(a[0]));
      const dv = Math.round(numOf(a[1]));
      const ctrl = listOf(a[2]).map((row) => refsOf(row).map((r) => pointOf(s, r) ?? ([0, 0, 0] as V3)));
      const nu = ctrl.length;
      const nv = ctrl[0]?.length ?? 0;
      if (!(du >= 1 && dv >= 1) || nu < du + 1 || nv < dv + 1 || ctrl.some((r) => r.length !== nv)) return null;
      const ku = expandKnots(numsOf(a[7]), numsOf(a[9]), du, nu);
      const kv = expandKnots(numsOf(a[8]), numsOf(a[10]), dv, nv);
      if (!ku.length || !kv.length) return null;
      const w = t === 'IFCRATIONALBSPLINESURFACEWITHKNOTS' ? listOf(a[12]).map((row) => numsOf(row)) : null;
      return new BSplineSurface(new NurbsSurface(du, dv, ku, kv, ctrl, w && w.length === nu ? w : null), eps);
    }
    case 'IFCSURFACEOFLINEAREXTRUSION': {
      // (SweptCurve: IfcProfileDef, Position, ExtrudedDirection, Depth)
      const c = profileCurve(g, refOf(a[0]), refOf(a[1]));
      const m = placementMatrix(s, refOf(a[1]));
      const d = dirOf(s, refOf(a[2]));
      if (!c || !d) return null;
      const dw: V3 = [m[0]! * d[0] + m[4]! * d[1] + m[8]! * d[2], m[1]! * d[0] + m[5]! * d[1] + m[9]! * d[2], m[2]! * d[0] + m[6]! * d[1] + m[10]! * d[2]];
      return new ExtrusionSurface(c, scale(normalize(dw), numOf(a[3], 1)));
    }
    case 'IFCSURFACEOFREVOLUTION': {
      // (SweptCurve, Position, AxisPosition: IfcAxis1Placement(Location, Axis))
      const c = profileCurve(g, refOf(a[0]), refOf(a[1]));
      const m = placementMatrix(s, refOf(a[1]));
      const ax = argsOf(s, refOf(a[2]));
      const o = pointOf(s, refOf(ax[0])) ?? [0, 0, 0];
      const d = dirOf(s, refOf(ax[1])) ?? [0, 0, 1];
      if (!c) return null;
      const ow = transformPoint(m, o);
      const dw: V3 = normalize([m[0]! * d[0] + m[4]! * d[1] + m[8]! * d[2], m[1]! * d[0] + m[5]! * d[1] + m[9]! * d[2], m[2]! * d[0] + m[6]! * d[1] + m[10]! * d[2]]);
      return new RevolutionSurface(c, ow, dw, eps);
    }
  }
  return null;
}

/** 곡면을 쓴 단면(IfcArbitraryOpenProfileDef 등)의 곡선을 Position으로 옮긴 꺾은선 */
function profileCurve(g: Geo, profile: ExpressId, placement: ExpressId): Curve | null {
  const m = placementMatrix(g.store, placement);
  const p = profileOf(g, profile);
  if (!p) return null;
  const pts = p.curves[0] ?? p.regions[0]?.outer;
  if (!pts || pts.length < 2) return null;
  const closed = !p.curves.length;
  const P = pts.map((q) => transformPoint(m, [q[0], q[1], 0]));
  if (closed) P.push(P[0]!);
  return new PolylineCurve(P);
}

/**
 * 곡면 면 하나를 out에 삼각화. IfcAdvancedFace·IfcFaceSurface(Bounds, FaceSurface, SameSense).
 * 평면이거나 평면으로 무너진 곡면, 곡면을 모르면 경계 고리 평면으로 삼각화한다.
 */
export function surfaceFaceInto(g: Geo, face: ExpressId, out: MeshOut): boolean {
  const s = g.store;
  const a = argsOf(s, face);
  const loops: V3[][] = [];
  let outer = 0;
  for (const b of refsOf(a[0])) {
    const ba = argsOf(s, b);
    const lid = refOf(ba[0]);
    const lt = s.typeName(lid);
    let pts: V3[] | null = null;
    if (lt === 'IFCEDGELOOP') pts = edgeLoopPoints(g, lid);
    else if (lt === 'IFCPOLYLOOP') pts = refsOf(argsOf(s, lid)[0]).map((r) => pointOf(s, r) ?? ([0, 0, 0] as V3));
    if (!pts || pts.length < 3) continue;
    if (!boolOf(ba[1], true)) pts = pts.slice().reverse();
    if (s.typeName(b) === 'IFCFACEOUTERBOUND') outer = loops.length;
    loops.push(pts);
  }
  if (!loops.length) return false;
  const surf = kernelSurface(g, refOf(a[1]));
  const same = boolOf(a[2], true);
  const flat = !surf || surf.planar || (surf as { flat?: boolean }).flat === true;
  if (!flat && surf) {
    const tmp: MeshOut = { positions: [], normals: [], indices: [] };
    try {
      const r = tessellateFace(surf, loops, same, { chord: g.chord * 2, angle: Math.PI / 12 }, g.eps * 1000, tmp, 200_000);
      if (!r.error && tmp.indices.length) {
        const base = out.positions.length / 3;
        for (const v of tmp.positions) out.positions.push(v);
        for (const i of tmp.indices) out.indices.push(base + i);
        return true;
      }
      g.warn('face-tessellation', `#${face} ${r.error ?? ''}`.trim());
    } catch (e) {
      g.warn('face-tessellation', `#${face} ${(e as Error).message}`);
    }
  } else if (!surf) g.warn('unsupported-surface', s.typeName(refOf(a[1])));
  // 평면(또는 물러남): 바깥 고리 법선(곡면 방향 반영) 평면에 투영
  const hint = newell(loops[outer]!);
  const tmp: MeshOut = { positions: [], normals: [], indices: [] };
  tessellatePlanarLoops(loops, hint, tmp);
  const base = out.positions.length / 3;
  for (const v of tmp.positions) out.positions.push(v);
  for (const i of tmp.indices) out.indices.push(base + i);
  return tmp.indices.length > 0;
}
