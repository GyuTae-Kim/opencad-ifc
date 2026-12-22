/**
 * 축과 변환: IfcAxis2Placement2D/3D, IfcCartesianTransformationOperator2D/3D(+NonUniform). 모든 행렬은 파일 길이 단위, 열 우선 4×4.
 * 제품 배치(IfcObjectPlacement)는 objectplacement.ts.
 */
import type { EntityStore, ExpressId } from '../../contracts';
import { cross, dot, frameMatrix, identity, makeFrame, normalize, sub, transformPoint, type M4, type V3 } from '../../kernel/math';
import { argsOf, dirOf, numOf, pointOf, refOf } from './util';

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
 * 거기서 돌려 얻는다(거울이 아니라 회전). 3D에서 Axis2가 없으면 y축은 (0,1,0)의 투영이다(IfcSecondProjAxis의 기본값) —
 * Axis1이 −X 쪽이거나 Axis3이 아래를 보면 거울이 된다(32차 — 전에는 늘 오른손으로 채워 y가 반대쪽이었다).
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
  // y = (Axis2, 없으면 (0,1,0))에서 z·x 성분을 뺀 것. 남는 것이 없으면(x와 나란함 — 90°를 반올림한 잡음까지) 오른손으로
  let v: V3 = a2 ? normalize(a2) : [0, 1, 0];
  v = sub(v, scaled(z, dot(v, z)));
  v = sub(v, scaled(x, dot(v, x)));
  const y = Math.hypot(v[0], v[1], v[2]) > 1e-6 ? normalize(v) : cross(z, x);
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
