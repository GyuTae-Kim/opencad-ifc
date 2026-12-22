/**
 * 제품 배치(IfcObjectPlacement) → 파일 단위 세계 행렬: IfcLocalPlacement 연쇄, IfcGridPlacement(격자 축의 교점),
 * IfcLinearPlacement(IFC4X3 — 곡선을 따라 잰 자리). 읽지 못한 배치는 부모 자리에 두고 까닭을 알린다.
 */
import type { EntityStore, ExpressId } from '../../contracts';
import { add, cross, dot, frameMatrix, identity, len, makeFrame, mul, normalize, scale, sub, type M4, type V3 } from '../../kernel/math';
import { StepTyped, type StepValue } from '../../kernel/part21';
import { alignmentPath, type Station } from './alignment';
import { readUnits } from './context';
import { curvePoints, offsetPoints } from './curves';
import { placementMatrix } from './placement';
import { argsOf, boolOf, dirOf, Geo, newCaches, numOf, numsOf, refOf, refsOf, type Warning } from './util';

/** 배치 경고(순환 등)를 받을 곳 */
export interface PlacementSink {
  warn?(code: string, detail?: string): void;
}

interface Resolved {
  m: M4;
  /** 이 배치나 부모에서 난 경고 — 배치를 함께 쓰는 제품마다 알린다 */
  warnings: Warning[];
}

interface PlacementSession {
  placed: Map<ExpressId, Resolved>;
  /** 배치의 바탕 곡선(격자 축·선형 배치)을 읽는 맥락. 처음 쓸 때 만든다 */
  geo?: Geo;
}

const sessions = new WeakMap<EntityStore, PlacementSession>();

/**
 * IfcObjectPlacement → 파일 단위 세계 행렬(장면 이동·단위 바꾸기 전). PlacementRelTo 연쇄를 따라가며 순환이면 끊고 알린다.
 * 같은 저장소 안에서 결과를 기억한다(층·건물 배치를 수천 제품이 함께 쓴다).
 */
export function worldMatrix(store: EntityStore, placementId: ExpressId, ctx?: PlacementSink): M4 {
  let session = sessions.get(store);
  if (!session) sessions.set(store, (session = { placed: new Map() }));
  const r = resolve(store, placementId, session, new Set());
  if (ctx?.warn) for (const w of r.warnings) ctx.warn(w.code, w.detail);
  return r.m;
}

function resolve(store: EntityStore, id: ExpressId, session: PlacementSession, visiting: Set<ExpressId>): Resolved {
  if (!id || !store.has(id)) return { m: identity(), warnings: [] };
  const hit = session.placed.get(id);
  if (hit) return hit;
  if (visiting.has(id)) return { m: identity(), warnings: [{ code: 'placement-cycle', detail: `#${id}` }] };
  visiting.add(id);
  const t = store.typeName(id);
  const a = argsOf(store, id);
  // PlacementRelTo는 IfcLocalPlacement의 첫 인자이고, IFC4X3에서 상위형으로 올라가 세 배치 모두 첫 인자다. IFC2X3·IFC4의 격자 배치에는 없다
  const parent = resolve(store, t === 'IFCGRIDPLACEMENT' && store.schemaId !== 'IFC4X3' ? 0 : refOf(a[0]), session, visiting);
  const warnings = parent.warnings.slice();
  let m = parent.m;
  if (t === 'IFCLOCALPLACEMENT') {
    // IfcLocalPlacement(PlacementRelTo, RelativePlacement)
    m = mul(m, placementMatrix(store, refOf(a[1])));
  } else if (t === 'IFCGRIDPLACEMENT') {
    const p = gridPlacement(store, id, session);
    if (!p) warnings.push({ code: 'grid-placement', detail: `#${id}` });
    else {
      // 격자의 배치(IfcGrid.ObjectPlacement)에서 센다. IFC4X3은 그 배치를 PlacementRelTo로 적으라고 하므로 있으면 그것
      if (!(store.schemaId === 'IFC4X3' && refOf(a[0])) && p.grid) {
        const g = resolve(store, refOf(argsOf(store, p.grid)[5]), session, visiting);
        warnings.push(...g.warnings);
        m = g.m;
      }
      m = mul(m, p.m);
    }
  } else if (t === 'IFCLINEARPLACEMENT') {
    // IFC4X3 IfcLinearPlacement(PlacementRelTo, RelativePlacement, CartesianPosition). CartesianPosition은 같은 자리를 적어 둔 것이라
    // 있으면 그것을 쓴다(읽지 못하는 정렬 곡선도 제자리에 놓인다)
    const p = refOf(a[2]) ? placementMatrix(store, refOf(a[2])) : linearPlacement(store, refOf(a[1]), session);
    if (p) m = mul(m, p);
    else warnings.push({ code: 'linear-placement', detail: `#${id}` });
  } else warnings.push({ code: 'unknown-placement', detail: t });
  visiting.delete(id);
  const r = { m, warnings };
  session.placed.set(id, r);
  return r;
}

/** 배치의 바탕 곡선을 읽는 맥락 */
function basisGeo(store: EntityStore, session: PlacementSession): Geo {
  let g = session.geo;
  if (!g) {
    g = session.geo = new Geo(store, { ...readUnits(store), shift: [0, 0, 0], chordMetre: 1e-5 }, newCaches());
    // 호는 한 바퀴 16384토막(반지름 100 m에서 현 높이 2 µm). 화면용 나눔은 많아야 64토막이라 자리가 12 cm까지 어긋난다
    g.arcFull = 16384;
  }
  g.warnings = [];
  return g;
}

/** 배치의 바탕 곡선 점. 한 토막이라도 읽지 못하면 길이가 어긋나므로 null */
function basisPoints(store: EntityStore, id: ExpressId, session: PlacementSession): readonly V3[] | null {
  const g = basisGeo(store, session);
  const pts = curvePoints(g, id);
  // 다음 제품이 같은 곡선을 물어도 못 읽은 것으로 기억한다(경고는 처음에만 난다)
  if (g.warnings.length) g.caches.curves.set(id, null);
  return g.warnings.length ? null : pts;
}

const direction = (a: V3, b: V3): V3 => normalize(sub(b, a));

/** 꺾은선 토막 i의 비율 t 자리의 접선. 호를 나눈 자리(꺾임 0.03° 아래)는 이웃 토막과 이어 부드럽게, 호의 끝은 같은 만큼 더 꺾어 */
function tangentAt(pts: readonly V3[], i: number, t: number): V3 {
  const d = direction(pts[i]!, pts[i + 1]!);
  const blend = (e: V3): V3 | null => (dot(d, e) > 1 - 1.4e-7 ? normalize(add(d, e)) : null);
  const p = i > 0 ? blend(direction(pts[i - 1]!, pts[i]!)) : null;
  const q = i + 2 < pts.length ? blend(direction(pts[i + 1]!, pts[i + 2]!)) : null;
  const on = (other: V3 | null): V3 => (other ? sub(scale(d, 2), other) : d);
  return normalize(add(scale(p ?? on(q), 1 - t), scale(q ?? on(p), t)));
}

/**
 * IfcAxis2PlacementLinear(Location, Axis, RefDirection), Location = IfcPointByDistanceExpression(DistanceAlong, OffsetLateral,
 * OffsetVertical, OffsetLongitudinal, BasisCurve). 곡선을 따라 잰 자리의 틀은 x = 접선, y = 진행 방향의 왼쪽(수평), z = 그 위이고
 * Axis·RefDirection은 그 틀에서 읽는다. 꺾인 자리는 앞 토막의 접선이다. 정렬 곡선은 나눈 점이 아니라 곡선의 식으로 바로 센다(33차).
 */
function linearPlacement(store: EntityStore, id: ExpressId, session: PlacementSession): M4 | null {
  if (store.typeName(id) !== 'IFCAXIS2PLACEMENTLINEAR') return null;
  const a = argsOf(store, id);
  const at = refOf(a[0]);
  if (store.typeName(at) !== 'IFCPOINTBYDISTANCEEXPRESSION') return null;
  const pa = argsOf(store, at);
  const basis = refOf(pa[4]);
  const byParameter = pa[0] instanceof StepTyped && pa[0].type.toUpperCase() === 'IFCPARAMETERVALUE';
  let s = numOf(pa[0]);
  if (!Number.isFinite(s)) return null;
  const path = byParameter ? null : alignmentPath(basisGeo(store, session), basis, (c) => basisPoints(store, c, session));
  if (path) return stationFrame(store, a, pa, path.at(s));
  const pts = basisPoints(store, basis, session);
  if (!pts) return null;
  let i = 0;
  if (byParameter) {
    // 꺾은선의 매개변수는 점 번호(0부터)다. 다른 곡선의 매개변수로 적은 거리는 읽지 않는다
    if (store.typeName(basis) !== 'IFCPOLYLINE') return null;
    i = Math.min(pts.length - 2, Math.max(0, Math.ceil(s) - 1));
    s -= i;
  } else {
    let l = len(sub(pts[1]!, pts[0]!));
    // 끝을 넘으면 마지막 토막을 늘인다
    while (i + 2 < pts.length && s > l * (1 + 1e-12)) {
      s -= l;
      i++;
      l = len(sub(pts[i + 1]!, pts[i]!));
    }
    s /= l;
  }
  return stationFrame(store, a, pa, { p: add(pts[i]!, scale(sub(pts[i + 1]!, pts[i]!), s)), t: tangentAt(pts, i, Math.min(1, Math.max(0, s))) });
}

/** 곡선 위의 자리에서 띄움(IfcPointByDistanceExpression의 인자 pa)과 축(IfcAxis2PlacementLinear의 인자 a)을 읽은 틀 */
function stationFrame(store: EntityStore, a: readonly StepValue[], pa: readonly StepValue[], { p, t: x }: Station): M4 {
  const y: V3 = x[0] || x[1] ? normalize([-x[1], x[0], 0]) : [0, 1, 0];
  const z = cross(x, y);
  const [lateral, vertical, along] = [numOf(pa[1], 0), numOf(pa[2], 0), numOf(pa[3], 0)];
  const o = add(add(add(p, scale(y, lateral)), scale(z, vertical)), scale(x, along));
  return mul(frameMatrix({ o, x, y, z }), frameMatrix(makeFrame([0, 0, 0], dirOf(store, refOf(a[1])), dirOf(store, refOf(a[2])))));
}

/**
 * IfcGridPlacement(IFC4X3는 앞에 PlacementRelTo, PlacementLocation, PlacementRefDirection)의 격자 좌표 행렬.
 * PlacementRefDirection이 없으면 x축은 첫 축의 그 자리 접선이다(32차 — 전에는 늘 격자의 +X라 세로 축을 먼저 적은 제품이 돌지 않았다).
 */
function gridPlacement(store: EntityStore, id: ExpressId, session: PlacementSession): { m: M4; grid: ExpressId } | null {
  const a = argsOf(store, id);
  const off = store.schemaId === 'IFC4X3' ? 1 : 0;
  const p = gridIntersection(store, refOf(a[off]), session);
  if (!p) return null;
  let x: V3 = p.tangent;
  const ref = refOf(a[off + 1]);
  if (ref && store.typeName(ref) === 'IFCVIRTUALGRIDINTERSECTION') {
    const q = gridIntersection(store, ref, session);
    if (q) x = sub(q.point, p.point);
  } else if (ref) x = dirOf(store, ref) ?? x;
  return { m: frameMatrix(makeFrame(p.point, [0, 0, 1], [x[0], x[1], 0])), grid: p.grid };
}

/** IfcVirtualGridIntersection(IntersectingAxes(2), OffsetDistances(2~3)): 축마다 진행 방향 왼쪽으로 띄운 두 곡선의 교점, 셋째는 높이 */
function gridIntersection(store: EntityStore, id: ExpressId, session: PlacementSession): { point: V3; tangent: V3; grid: ExpressId } | null {
  const a = argsOf(store, id);
  const axes = refsOf(a[0]);
  const offs = numsOf(a[1]);
  const lines: V3[][] = [];
  for (let k = 0; k < 2; k++) {
    // IfcGridAxis(AxisTag, AxisCurve, SameSense)
    const ax = argsOf(store, axes[k] ?? 0);
    const curve = refOf(ax[1]);
    const pts = (store.typeName(curve) === 'IFCLINE' ? unitLine(store, curve) : basisPoints(store, curve, session))?.map((p): V3 => [p[0], p[1], 0]);
    if (!pts) return null;
    if (!boolOf(ax[2], true)) pts.reverse();
    lines.push(offs[k] ? offsetPoints(pts, offs[k]!, 0) : pts);
  }
  const hit = intersect(lines[0]!, lines[1]!);
  if (!hit) return null;
  // 축이 속한 격자: IfcGrid(…, UAxes, VAxes, WAxes) — 역참조가 없어 격자를 훑는다
  let grid = 0;
  for (const g of store.idsOf('IFCGRID')) {
    const ga = argsOf(store, g);
    if ([7, 8, 9].some((i) => refsOf(ga[i]).includes(axes[0]!))) {
      grid = g;
      break;
    }
  }
  return { point: [hit.point[0], hit.point[1], offs[2] ?? 0], tangent: hit.tangent, grid };
}

/** IfcLine(Pnt, Dir)의 처음 두 점(끝이 없는 축 — 교점은 늘여서 찾는다) */
function unitLine(store: EntityStore, id: ExpressId): V3[] | null {
  const a = argsOf(store, id);
  const o = numsOf(argsOf(store, refOf(a[0]))[0]);
  const d = dirOf(store, refOf(argsOf(store, refOf(a[1]))[0]));
  return d && o.length >= 2 ? [[o[0]!, o[1]!, 0], [o[0]! + d[0], o[1]! + d[1], 0]] : null;
}

/** 두 꺾은선(xy)의 교점과 첫 선의 접선. 닿지 않으면 끝 토막을 늘여 가장 덜 늘인 자리 */
function intersect(P: V3[], Q: V3[]): { point: V3; tangent: V3 } | null {
  let best: { i: number; t: number } | null = null;
  let least = Infinity;
  /** 토막 i의 비율 t가 그 토막을 벗어난 길이. 끝 토막이 아니면 벗어날 수 없다 */
  const over = (L: V3[], i: number, t: number, l: number): number => {
    const e = t < 0 ? -t : t > 1 ? t - 1 : 0;
    return e <= 1e-9 ? 0 : (t < 0 ? i === 0 : i === L.length - 2) ? e * l : Infinity;
  };
  // 늘이지 않고 만나는 자리를 찾으면 멈춘다(잘게 나눈 호끼리는 토막 짝이 많다)
  for (let i = 0; i + 1 < P.length && least; i++) {
    const p = P[i]!, d = sub(P[i + 1]!, p), dl = len(d);
    for (let j = 0; j + 1 < Q.length && least; j++) {
      const q = Q[j]!, e = sub(Q[j + 1]!, q), el = len(e);
      const den = d[0] * e[1] - d[1] * e[0];
      if (Math.abs(den) <= 1e-12 * dl * el) continue;
      const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den;
      const u = ((q[0] - p[0]) * d[1] - (q[1] - p[1]) * d[0]) / den;
      const o = over(P, i, t, dl) + over(Q, j, u, el);
      if (o < least) {
        least = o;
        best = { i, t };
      }
    }
  }
  if (!best) return null;
  const { i, t } = best;
  return { point: add(P[i]!, scale(sub(P[i + 1]!, P[i]!), t)), tangent: tangentAt(P, i, Math.min(1, Math.max(0, t))) };
}
