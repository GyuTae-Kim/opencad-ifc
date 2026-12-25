/**
 * 곡선을 따라 미는 입체.
 * - IfcSweptDiskSolid(+Polygonal): 원(속이 빈 관 포함)을 준선 꺾은선을 따라 평행 이동 틀로 민다. 꺾인 꼭짓점은 두 변의 이등분 평면에서
 *   맞댄다(miter). Polygonal은 꼭짓점을 FilletRadius로 둥글린다.
 * - IfcFixedReferenceSweptAreaSolid·IfcSurfaceCurveSweptAreaSolid: 단면을 준선을 따라 민다(단면 x축 = 고정 기준 방향·기준 평면 법선을
 *   접선에 수직으로 투영한 것).
 * StartParam·EndParam은 준선이 꺾은선(IfcPolyline·호 없는 IfcIndexedPolyCurve)이면 토막 번호 매개변수로, 원·타원·직선(IfcLine)이면
 * 그 곡선의 매개변수로 자른다. IFC4X3은 IfcCurveMeasureSelect로 감싼 값(IFCPARAMETERVALUE·IFCLENGTHMEASURE)이라 IFCLENGTHMEASURE면
 * 길이로 자른다. 닫힌 준선은 뚜껑 없이 처음과 끝을 다른 꼭짓점처럼 맞댄다.
 */
import type { ExpressId } from '../../contracts';
import { add, cross, dot, identity, len, normalize, scale, sub, type M4, type V3 } from '../../kernel/math';
import { StepTyped, type StepValue } from '../../kernel/part21';
import { basisRange, curvePoints, sliceByParam } from './curves';
import { finishMesh, flipMesh, signedVolume, TriMesh, transformMesh, triangulateRegion } from './mesh';
import { placementMatrix } from './placement';
import { profileOf } from './profiles';
import { argsOf, dirOf, type Geo, listOf, numOf, type P2, refOf } from './util';

/** 쓸어 만든 원(관)의 준선 점들과 바깥 · 안쪽 반지름(파일 단위). 설비 물량표(94차)도 길이를 여기서 잰다 */
export function diskPath(g: Geo, id: ExpressId): { pts: V3[]; R: number; ri: number } | null {
  const s = g.store;
  const a = argsOf(s, id);
  // (Directrix, Radius, InnerRadius?, StartParam?, EndParam?[, FilletRadius])
  const R = numOf(a[1]);
  const ri = numOf(a[2], 0);
  if (!(R > 0)) {
    g.warn('bad-sweep', `#${id}`);
    return null;
  }
  let pts = directrix(g, refOf(a[0]), a[3], a[4]);
  if (!pts) return null;
  if (s.typeName(id) === 'IFCSWEPTDISKSOLIDPOLYGONAL') {
    const f = numOf(a[5], 0);
    if (f > 0) pts = filletPolyline(g, pts, f);
  }
  return { pts, R, ri: ri > 0 && ri < R ? ri : 0 };
}
export function sweptDiskSolid(g: Geo, id: ExpressId): TriMesh | null {
  const path = diskPath(g, id);
  if (!path) return null;
  const { pts, R, ri } = path;
  const n = Math.max(8, g.arcSegments(R, 2 * Math.PI));
  const circle = (r: number): P2[] => {
    const out: P2[] = [];
    for (let k = 0; k < n; k++) out.push([r * Math.cos((2 * Math.PI * k) / n), r * Math.sin((2 * Math.PI * k) / n)]);
    return out;
  };
  const outer = circle(R);
  const holes = ri ? [circle(ri).reverse()] : [];
  return sweepRegion(g, pts, { outer, holes }, null);
}

export function profileSweep(g: Geo, id: ExpressId): TriMesh | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  // IfcFixedReferenceSweptAreaSolid(SweptArea, Position, Directrix, StartParam, EndParam, FixedReference)
  // IfcSurfaceCurveSweptAreaSolid(SweptArea, Position, Directrix, StartParam, EndParam, ReferenceSurface)
  const prof = profileOf(g, refOf(a[0]));
  if (!prof || !prof.regions.length) return null;
  const m: M4 = refOf(a[1]) ? placementMatrix(s, refOf(a[1])) : identity();
  const pts = directrix(g, refOf(a[2]), a[3], a[4]);
  if (!pts) return null;
  let ref: V3 | null = null;
  if (t === 'IFCFIXEDREFERENCESWEPTAREASOLID') ref = dirOf(s, refOf(a[5]));
  else {
    const surf = refOf(a[5]);
    if (s.typeName(surf) === 'IFCPLANE') {
      const pm = placementMatrix(s, refOf(argsOf(s, surf)[0]));
      ref = [pm[8]!, pm[9]!, pm[10]!];
    } else g.warn('approx-sweep-reference', s.typeName(surf));
  }
  const out = new TriMesh();
  for (const r of prof.regions) {
    const part = sweepRegion(g, pts, r, ref);
    if (part) out.append(part);
  }
  return transformMesh(out, m);
}

/** 준선 점(시작·끝 매개변수로 자름) */
function directrix(g: Geo, id: ExpressId, p0: StepValue | undefined, p1: StepValue | undefined): V3[] | null {
  const t = g.store.typeName(id);
  const isLen = (v: StepValue | undefined) => v instanceof StepTyped && v.type.toUpperCase() === 'IFCLENGTHMEASURE';
  const u0 = numOf(p0);
  const u1 = numOf(p1);
  // 원·타원·직선은 StartParam·EndParam이 곡선 매개변수다(IFC4: 끝이 없는 곡선이면 두 값을 뺄 수 없다)
  const part = (Number.isFinite(u0) || Number.isFinite(u1)) && !isLen(p0) && !isLen(p1) ? basisRange(g, id, u0, u1) : null;
  if (part) return part;
  const raw = curvePoints(g, id);
  if (!raw || raw.length < 2) {
    g.warn('bad-directrix', `#${id}`);
    return null;
  }
  let pts = raw.slice();
  if (isLen(p0) || isLen(p1)) {
    // 길이 자르기
    const L: number[] = [0];
    for (let i = 1; i < pts.length; i++) L.push(L[i - 1]! + len(sub(pts[i]!, pts[i - 1]!)));
    const toParam = (d: number) => {
      if (!Number.isFinite(d)) return NaN;
      let i = 0;
      while (i + 2 < L.length && L[i + 1]! < d) i++;
      const seg = L[i + 1]! - L[i]!;
      return i + (seg > 0 ? Math.min(1, Math.max(0, (d - L[i]!) / seg)) : 0);
    };
    const a = Number.isFinite(u0) ? toParam(u0) : 0;
    const b = Number.isFinite(u1) ? toParam(u1) : pts.length - 1;
    if (b > a) pts = sliceByParam(pts, a, b);
  } else if ((t === 'IFCPOLYLINE' || (t === 'IFCINDEXEDPOLYCURVE' && !listOf(argsOf(g.store, id)[1]).length)) && (Number.isFinite(u0) || Number.isFinite(u1))) {
    const a = Math.max(0, Number.isFinite(u0) ? u0 : 0);
    const b = Math.min(pts.length - 1, Number.isFinite(u1) ? u1 : pts.length - 1);
    if (b > a) pts = sliceByParam(pts, a, b);
  }
  // 겹친 점 빼기
  const out: V3[] = [];
  for (const p of pts) if (!out.length || len(sub(p, out[out.length - 1]!)) > g.eps) out.push(p);
  return out.length >= 2 ? out : null;
}

/** 3D 꺾은선 꼭짓점을 반지름 f로 둥글린다 */
function filletPolyline(g: Geo, pts: V3[], f: number): V3[] {
  const out: V3[] = [pts[0]!];
  for (let i = 1; i + 1 < pts.length; i++) {
    const P = pts[i]!;
    const A = pts[i - 1]!;
    const B = pts[i + 1]!;
    const la = len(sub(A, P));
    const lb = len(sub(B, P));
    const u = normalize(sub(A, P));
    const v = normalize(sub(B, P));
    const th = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
    if (th < 1e-6 || th > Math.PI - 1e-6) {
      out.push(P);
      continue;
    }
    let r = f;
    let tt = r / Math.tan(th / 2);
    const tmax = Math.min(la, lb) / 2;
    if (tt > tmax) {
      tt = tmax;
      r = tt * Math.tan(th / 2);
    }
    const bis = normalize(add(u, v));
    const C = add(P, scale(bis, r / Math.sin(th / 2)));
    const T1 = add(P, scale(u, tt));
    const T2 = add(P, scale(v, tt));
    const e1 = normalize(sub(T1, C));
    const e2 = normalize(sub(T2, C));
    const sweep = Math.acos(Math.max(-1, Math.min(1, dot(e1, e2))));
    const w = normalize(cross(e1, e2));
    const e1p = cross(w, e1);
    const segs = Math.max(1, g.arcSegments(r, sweep));
    for (let k = 0; k <= segs; k++) {
      const ang = (sweep * k) / segs;
      out.push(add(C, add(scale(e1, r * Math.cos(ang)), scale(e1p, r * Math.sin(ang)))));
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

/** 수직 단위 벡터 하나 */
function anyPerp(d: V3): V3 {
  const a: V3 = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return normalize(sub(a, scale(d, dot(a, d))));
}

/** v를 d0 → d1 회전으로 옮긴다(로드리게스, 평행 이동 틀) */
function transport(v: V3, d0: V3, d1: V3): V3 {
  const ax = cross(d0, d1);
  const sn = len(ax);
  const cs = dot(d0, d1);
  if (sn < 1e-12) return cs > 0 ? v : scale(v, -1);
  const k = scale(ax, 1 / sn);
  return add(add(scale(v, cs), scale(cross(k, v), sn)), scale(k, dot(k, v) * (1 - cs)));
}

/**
 * 영역(바깥 + 구멍)을 꺾은선을 따라 민다. ref가 있으면 단면 x축 = ref를 각 변 방향에 수직으로 투영(고정 기준),
 * 없으면 평행 이동 틀. 꺾인 꼭짓점의 고리는 들어오는 변 방향으로 이등분 평면까지 밀어 맞댄다(IFC4 IfcSweptDiskSolid:
 * 「created by a miter at half angle between the two segments」). 닫힌 준선은 처음 점도 그런 꼭짓점이라 한 고리를 함께 쓴다 —
 * 한 바퀴 돈 틀이 처음 틀과 다르면(평면에 놓이지 않은 준선) 뚜껑으로 끊는다.
 */
function sweepRegion(g: Geo, pts: V3[], region: { outer: P2[]; holes: P2[][] }, ref: V3 | null): TriMesh | null {
  const ns = pts.length - 1;
  const dirs: V3[] = [];
  for (let i = 0; i < ns; i++) dirs.push(normalize(sub(pts[i + 1]!, pts[i]!)));
  // 변마다 틀 (x, y), z = 변 방향
  const fx: V3[] = [];
  for (let i = 0; i < ns; i++) {
    const d = dirs[i]!;
    let x: V3;
    if (ref) {
      x = sub(ref, scale(d, dot(ref, d)));
      x = len(x) > 1e-9 ? normalize(x) : i ? transport(fx[i - 1]!, dirs[i - 1]!, d) : anyPerp(d);
    } else x = i ? normalize(transport(fx[i - 1]!, dirs[i - 1]!, d)) : anyPerp(d);
    fx.push(x);
  }
  const closed =
    ns >= 3 &&
    len(sub(pts[0]!, pts[ns]!)) <= g.eps * 1000 &&
    dot(dirs[ns - 1]!, dirs[0]!) > -0.999 &&
    dot(ref ? fx[0]! : transport(fx[ns - 1]!, dirs[ns - 1]!, dirs[0]!), fx[0]!) > 1 - 1e-9;
  const loops = [region.outer, ...region.holes];
  const P: number[] = [];
  const I: number[] = [];
  const ringStart: number[][] = loops.map(() => []);
  for (let i = 0; i <= ns; i++) {
    if (closed && i === ns) {
      for (const r of ringStart) r.push(r[0]!);
      break;
    }
    const corner = closed || (i > 0 && i < ns);
    const seg = Math.min(i, ns - 1);
    const inSeg = i > 0 ? i - 1 : closed ? ns - 1 : 0;
    const d = dirs[inSeg]!;
    const x = fx[inSeg]!;
    const y = cross(d, x);
    const C = pts[i]!;
    // 꼭짓점의 이등분 평면 법선
    const tn = corner ? normalize(add(d, dirs[seg]!)) : dirs[seg]!;
    const dd = dot(d, tn);
    for (let l = 0; l < loops.length; l++) {
      ringStart[l]!.push(P.length / 3);
      for (const q of loops[l]!) {
        let p = add(C, add(scale(x, q[0]), scale(y, q[1])));
        if (corner && Math.abs(dd) > 1e-6) p = add(p, scale(d, dot(sub(C, p), tn) / dd));
        P.push(p[0], p[1], p[2]);
      }
    }
  }
  for (let l = 0; l < loops.length; l++) {
    const n = loops[l]!.length;
    for (let i = 0; i < ns; i++) {
      const r0 = ringStart[l]![i]!, r1 = ringStart[l]![i + 1]!;
      for (let k = 0; k < n; k++) {
        const k1 = (k + 1) % n;
        I.push(r0 + k, r0 + k1, r1 + k1, r0 + k, r1 + k1, r1 + k);
      }
    }
  }
  // 뚜껑: 처음 고리(바깥 법선 −d0), 마지막 고리(+d). 닫힌 준선은 뚜껑이 없다
  const tris = closed ? [] : triangulateRegion(region);
  const capIdx = (ring: number): number[] => {
    const ids: number[] = [];
    for (let l = 0; l < loops.length; l++) for (let k = 0; k < loops[l]!.length; k++) ids.push(ringStart[l]![ring]! + k);
    return ids;
  };
  const c0 = capIdx(0);
  const c1 = capIdx(ns);
  for (let k = 0; k < tris.length; k += 3) {
    I.push(c0[tris[k]!]!, c0[tris[k + 2]!]!, c0[tris[k + 1]!]!);
    I.push(c1[tris[k]!]!, c1[tris[k + 1]!]!, c1[tris[k + 2]!]!);
  }
  const mesh = finishMesh({ p: P, i: I });
  if (!mesh.triangleCount) return null;
  if (signedVolume(mesh) < 0) flipMesh(mesh);
  return mesh;
}

