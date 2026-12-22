/**
 * 배치와 변환: IfcLocalPlacement 연쇄, IfcAxis2Placement2D/3D, IfcCartesianTransformationOperator2D/3D(+NonUniform),
 * IfcGridPlacement·IfcLinearPlacement(IFC4X3, CartesianPosition만). 모든 행렬은 파일 길이 단위, 열 우선 4×4.
 */
import type { EntityStore, ExpressId } from '../../contracts';
import { cross, dot, frameMatrix, identity, makeFrame, mul, normalize, sub, transformPoint, type M4, type V3 } from '../../kernel/math';
import { argsOf, boolOf, dirOf, numOf, numsOf, pointOf, refOf, refsOf } from './util';

/** IfcAxis2Placement3D(Location, Axis?, RefDirection?): 없는 Axis = Z, 없는 RefDirection = X, 그람–슈미트로 직교화 */
export function axis2Placement3D(store: EntityStore, id: ExpressId): M4 {
  const a = argsOf(store, id);
  const o = pointOf(store, refOf(a[0])) ?? [0, 0, 0];
  const z = dirOf(store, refOf(a[1]));
  const x = dirOf(store, refOf(a[2]));
  return frameMatrix(makeFrame(o, z, x));
}

/** IfcAxis2Placement2D(Location, RefDirection?)를 z = 0 평면의 3D 행렬로 */
export function axis2Placement2D(store: EntityStore, id: ExpressId): M4 {
  const a = argsOf(store, id);
  const o = pointOf(store, refOf(a[0])) ?? [0, 0, 0];
  const r = dirOf(store, refOf(a[1]));
  let x: V3 = r ? normalize([r[0], r[1], 0]) : [1, 0, 0];
  if (!(x[0] || x[1])) x = [1, 0, 0];
  return frameMatrix({ o: [o[0], o[1], 0], x, y: [-x[1], x[0], 0], z: [0, 0, 1] });
}

/** IfcAxis2Placement(2D·3D 고름) → 행렬. 0이거나 모르는 형이면 단위 행렬 */
export function placementMatrix(store: EntityStore, id: ExpressId): M4 {
  if (!id) return identity();
  const t = store.typeName(id);
  if (t === 'IFCAXIS2PLACEMENT3D') return axis2Placement3D(store, id);
  if (t === 'IFCAXIS2PLACEMENT2D') return axis2Placement2D(store, id);
  if (t === 'IFCAXIS1PLACEMENT') {
    // IfcAxis1Placement(Location, Axis): z축만 있는 꼴
    const a = argsOf(store, id);
    return frameMatrix(makeFrame(pointOf(store, refOf(a[0])) ?? [0, 0, 0], dirOf(store, refOf(a[1])), null));
  }
  if (t.startsWith('IFCCARTESIANTRANSFORMATIONOPERATOR')) return transformOperator(store, id);
  return identity();
}

/**
 * IfcCartesianTransformationOperator2D/3D(+NonUniform). ISO 10303-42 base_axis(IFC의 IfcBaseAxis) 그대로: 축은 서로
 * 직교화하되 Axis2가 거꾸로면 거울(왼손) 변환으로 둔다. 2D에서 Axis1 없이 Axis2만 있으면 Axis2를 y축으로 놓고 x축을
 * 거기서 돌려 얻는다(거울이 아니라 회전).
 * 3D 인자: Axis1, Axis2, LocalOrigin, Scale, Axis3 [, Scale2, Scale3]
 * 2D 인자: Axis1, Axis2, LocalOrigin, Scale [, Scale2]
 */
export function transformOperator(store: EntityStore, id: ExpressId): M4 {
  const t = store.typeName(id);
  const a = argsOf(store, id);
  const a1 = dirOf(store, refOf(a[0]));
  const a2 = dirOf(store, refOf(a[1]));
  const o = pointOf(store, refOf(a[2])) ?? [0, 0, 0];
  const s = positive(numOf(a[3], 1), 1);
  const m = identity();
  if (t.startsWith('IFCCARTESIANTRANSFORMATIONOPERATOR2D')) {
    const s2 = t === 'IFCCARTESIANTRANSFORMATIONOPERATOR2DNONUNIFORM' ? positive(numOf(a[4], s), s) : s;
    let d1: V3 = a1 ? normalize([a1[0], a1[1], 0]) : a2 ? normalize([a2[1], -a2[0], 0]) : [1, 0, 0];
    if (!(d1[0] || d1[1])) d1 = [1, 0, 0];
    let d2: V3 = [-d1[1], d1[0], 0];
    if (a2 && a2[0] * d2[0] + a2[1] * d2[1] < 0) d2 = [-d2[0], -d2[1], 0];
    m[0] = d1[0] * s;
    m[1] = d1[1] * s;
    m[4] = d2[0] * s2;
    m[5] = d2[1] * s2;
    m[12] = o[0];
    m[13] = o[1];
    return m;
  }
  const nonUniform = t === 'IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM';
  const s2 = nonUniform ? positive(numOf(a[5], s), s) : s;
  const s3 = nonUniform ? positive(numOf(a[6], s), s) : s;
  const a3 = dirOf(store, refOf(a[4]));
  // base_axis(3): z = Axis3, x = first_proj_axis(z, Axis1), y = second_proj_axis(z, x, Axis2)
  const z = a3 ? normalize(a3) : ([0, 0, 1] as V3);
  const f = makeFrame([0, 0, 0], z, a1);
  const x = f.x;
  let y: V3;
  if (a2) {
    let v = sub(a2, scaled(z, dot(a2, z)));
    v = sub(v, scaled(x, dot(v, x)));
    y = normalize(v);
    if (!(y[0] || y[1] || y[2])) y = cross(z, x);
  } else y = cross(z, x);
  m[0] = x[0] * s;
  m[1] = x[1] * s;
  m[2] = x[2] * s;
  m[4] = y[0] * s2;
  m[5] = y[1] * s2;
  m[6] = y[2] * s2;
  m[8] = z[0] * s3;
  m[9] = z[1] * s3;
  m[10] = z[2] * s3;
  m[12] = o[0];
  m[13] = o[1];
  m[14] = o[2];
  return m;
}

const scaled = (v: V3, k: number): V3 => [v[0] * k, v[1] * k, v[2] * k];
const positive = (v: number, d: number) => (v > 0 && Number.isFinite(v) ? v : d);

const placementCache = new WeakMap<EntityStore, Map<ExpressId, M4>>();

/** 배치 경고(순환 등)를 받을 곳 */
export interface PlacementSink {
  warn?(code: string, detail?: string): void;
}

/**
 * IfcObjectPlacement → 파일 단위 세계 행렬(장면 이동·단위 바꾸기 전). PlacementRelTo 연쇄를 따라가며 순환이면 끊고 알린다.
 * 같은 저장소 안에서 결과를 기억한다(층·건물 배치를 수천 제품이 함께 쓴다).
 */
export function worldMatrix(store: EntityStore, placementId: ExpressId, ctx?: PlacementSink): M4 {
  let cache = placementCache.get(store);
  if (!cache) placementCache.set(store, (cache = new Map()));
  return resolve(store, placementId, cache, new Set(), ctx);
}

function resolve(store: EntityStore, id: ExpressId, cache: Map<ExpressId, M4>, visiting: Set<ExpressId>, ctx?: PlacementSink): M4 {
  if (!id || !store.has(id)) return identity();
  const hit = cache.get(id);
  if (hit) return hit;
  if (visiting.has(id)) {
    ctx?.warn?.('placement-cycle', `#${id}`);
    return identity();
  }
  visiting.add(id);
  const t = store.typeName(id);
  const a = argsOf(store, id);
  let m: M4;
  if (t === 'IFCLOCALPLACEMENT') {
    // IfcLocalPlacement(PlacementRelTo, RelativePlacement) — IFC4X3에서 PlacementRelTo가 상위형으로 올라갔어도 순서는 같다
    const parent = resolve(store, refOf(a[0]), cache, visiting, ctx);
    m = mul(parent, placementMatrix(store, refOf(a[1])));
  } else if (t === 'IFCGRIDPLACEMENT') {
    m = gridPlacement(store, id, cache, visiting, ctx);
  } else if (t === 'IFCLINEARPLACEMENT') {
    // IFC4X3 IfcLinearPlacement(PlacementRelTo, RelativePlacement(선형 — 정렬 곡선 계산 필요), CartesianPosition?)
    const parent = resolve(store, refOf(a[0]), cache, visiting, ctx);
    const cart = refOf(a[2]);
    if (cart) m = mul(parent, placementMatrix(store, cart));
    else {
      ctx?.warn?.('linear-placement', `#${id}`);
      m = parent;
    }
  } else {
    ctx?.warn?.('unknown-placement', t);
    m = identity();
  }
  visiting.delete(id);
  cache.set(id, m);
  return m;
}

/**
 * IfcGridPlacement: 격자 축 두 개의 교점(IfcVirtualGridIntersection — 축마다 띄움 거리, 셋째는 높이)에 놓는다.
 * IFC2X3·IFC4 인자: PlacementLocation, PlacementRefDirection — IFC4X3는 앞에 PlacementRelTo가 붙어 3개.
 * 격자 자신의 배치(IfcGrid.ObjectPlacement)를 앞에 곱한다.
 */
function gridPlacement(store: EntityStore, id: ExpressId, cache: Map<ExpressId, M4>, visiting: Set<ExpressId>, ctx?: PlacementSink): M4 {
  const a = argsOf(store, id);
  const off = store.schemaId === 'IFC4X3' ? 1 : 0;
  const loc = refOf(a[off]);
  const refDir = refOf(a[off + 1]);
  const p = gridIntersection(store, loc);
  if (!p) {
    ctx?.warn?.('grid-placement', `#${id}`);
    return identity();
  }
  let x: V3 = [1, 0, 0];
  if (refDir) {
    if (store.typeName(refDir) === 'IFCVIRTUALGRIDINTERSECTION') {
      const q = gridIntersection(store, refDir);
      if (q) x = sub(q.point, p.point);
    } else x = dirOf(store, refDir) ?? x;
  }
  let local = frameMatrix(makeFrame(p.point, [0, 0, 1], [x[0], x[1], 0]));
  if (p.grid) {
    const gp = refOf(argsOf(store, p.grid)[5]);
    local = mul(resolve(store, gp, cache, visiting, ctx), local);
  }
  return local;
}

function gridIntersection(store: EntityStore, id: ExpressId): { point: V3; grid: ExpressId } | null {
  // IfcVirtualGridIntersection(IntersectingAxes(2), OffsetDistances(2~3))
  const a = argsOf(store, id);
  const axes = refsOf(a[0]);
  const offs = numsOf(a[1]);
  if (axes.length < 2) return null;
  const lines: [V3, V3][] = [];
  for (let k = 0; k < 2; k++) {
    // IfcGridAxis(AxisTag, AxisCurve, SameSense): 곡선의 처음·끝 점으로 곧은 축을 만든다
    const ax = argsOf(store, axes[k]!);
    const pts = polylinePoints(store, refOf(ax[1]));
    if (!pts || pts.length < 2) return null;
    let p0 = pts[0]!;
    let p1 = pts[pts.length - 1]!;
    if (!boolOf(ax[2], true)) [p0, p1] = [p1, p0];
    const d = normalize(sub(p1, p0));
    // 띄움: 축 진행 방향의 왼쪽(+z 둘레 90°)으로
    const o = offs[k] ?? 0;
    const n: V3 = [-d[1], d[0], 0];
    lines.push([[p0[0] + n[0] * o, p0[1] + n[1] * o, 0], d]);
  }
  const [o1, d1] = lines[0]!;
  const [o2, d2] = lines[1]!;
  const den = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((o2[0] - o1[0]) * d2[1] - (o2[1] - o1[1]) * d2[0]) / den;
  const point: V3 = [o1[0] + d1[0] * t, o1[1] + d1[1] * t, offs[2] ?? 0];
  // 축이 속한 격자: IfcGrid(…, UAxes, VAxes, WAxes) — 역참조가 없어 격자를 훑는다
  let grid = 0;
  for (const g of store.idsOf('IFCGRID')) {
    const ga = argsOf(store, g);
    if ([7, 8, 9].some((i) => refsOf(ga[i]).includes(axes[0]!))) {
      grid = g;
      break;
    }
  }
  return { point, grid };
}

function polylinePoints(store: EntityStore, id: ExpressId): V3[] | null {
  if (!id) return null;
  if (store.typeName(id) === 'IFCPOLYLINE') return refsOf(argsOf(store, id)[0]).map((p) => pointOf(store, p) ?? [0, 0, 0]);
  return null;
}

/** 행렬 행렬식(3×3 부분) */
export function det3(m: M4): number {
  return m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) + m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!);
}

/** 장면 행렬: T(−shift) · S(k) · m */
export function toScene(m: M4, k: number, shift: readonly [number, number, number]): M4 {
  const r = new Float64Array(16);
  for (let i = 0; i < 16; i++) r[i] = m[i]! * (i % 4 === 3 ? 1 : k);
  r[12] = m[12]! * k - shift[0];
  r[13] = m[13]! * k - shift[1];
  r[14] = m[14]! * k - shift[2];
  r[3] = m[3]!;
  r[7] = m[7]!;
  r[11] = m[11]!;
  r[15] = m[15]!;
  return r;
}

export { transformPoint };
