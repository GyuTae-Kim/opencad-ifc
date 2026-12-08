/**
 * 곡면(ISO 10303-42 매개변수화): 점·편도함수·법선·점에서 (u,v) 되짚기·주기·극점.
 * 해석 곡면은 닫힌 식으로 되짚고, 그 밖의 곡면은 격자 추정 + 가우스-뉴턴으로 되짚는다.
 */
import type { Curve } from './curves';
import { BSplineCurve, CompositeCurve, PolylineCurve } from './curves';
import { add, addScaled, cross, dist, dist2, dot, type Frame, framePoint, len, normalize, scale, sub, type V3 } from './math';
import type { NurbsSurface } from './nurbs';

const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI / 2;

/** 극선: fixed 차원이 value일 때 다른 매개변수가 무엇이든 한 점 */
export interface Pole {
  fixed: 0 | 1;
  value: number;
}

export abstract class Surface {
  abstract readonly kind: string;
  periodU = 0;
  periodV = 0;
  u0 = -Infinity;
  u1 = Infinity;
  v0 = -Infinity;
  v1 = Infinity;
  planar = false;
  /**
   * 곡면이 선·점·원으로 무너져 넓이가 없음(ISO 10303-42 4.5.57 surface IP1 「넓이가 0이 아님」 밖 — 420차). 면 쪽(brep.ts)이 삼각화하기 전에
   * 「곡면 X을(를) 읽지 못함」으로 센다
   */
  collapsed = false;
  /**
   * 424차: 곡면이 꺾이는(C0 — 매개변수화의 미분이 끊기는) u 값. 꺾은선을 민 돌출 곡면의 꼭짓점 선이 그렇다 — 곧은 경계 현이 그 선을
   * 가로지르면 매개변수 공간에서 꺾인 선인데 고리가 두 끝점만 두어, 다듬기가 그 현 위에 넣은 점이 면 밖에 놓였다. 고리를 매개변수
   * 공간으로 옮길 때(tessellate.ts mapLoop) 가로지르는 점을 넣는다
   */
  foldsU: number[] = [];
  /**
   * 428차: foldsU의 v 판 — 회전 곡면은 쓸린 곡선의 매개변수가 v라 곡선이 꺾이는 값(curveFolds)에서 곡면이 v = 그 값인 원을 따라 꺾인다.
   * 다듬기(tessellate.ts faceMetric·refineMesh)가 꺾임 선을 걸쳐 법선 회전율을 재거나 걸친 모서리를 가운데에서 나누지 않게 쓴다
   */
  foldsV: number[] = [];
  poles: Pole[] = [];
  /** 안쪽 나눔에서 한 모서리가 넘지 말아야 할 매개변수 간격 */
  maxStepU = Infinity;
  maxStepV = Infinity;
  /** 되짚기 결과를 받아들이는 거리(이보다 멀면 격자에서 다시 찾는다) */
  projTol = 1e-6;

  /** 3D 현 a→b가 꺾임 선 u = uk를 가로지르는 점(현 위 비율 t, 그 점의 v) — 현이 그 선에서 lim보다 멀거나 끝점 밖이면 null(foldsU가 있는 곡면만) */
  foldCross(_uk: number, _a: V3, _b: V3, _lim: number): { t: number; v: number; p: V3 } | null {
    return null;
  }

  abstract point(u: number, v: number): V3;

  /** [점, ∂u, ∂v] (기본: 중심 차분) */
  derivs(u: number, v: number): [V3, V3, V3] {
    const hu = this.fd(u, this.u0, this.u1);
    const hv = this.fd(v, this.v0, this.v1);
    const p = this.point(u, v);
    const du = scale(sub(this.point(u + hu, v), this.point(u - hu, v)), 1 / (2 * hu));
    const dv = scale(sub(this.point(u, v + hv), this.point(u, v - hv)), 1 / (2 * hv));
    return [p, du, dv];
  }
  private fd(t: number, a: number, b: number): number {
    const span = Number.isFinite(b - a) ? b - a : 1;
    return Math.max(1e-9, Math.abs(t) * 1e-9, span * 1e-6);
  }

  /** 2차 편도함수 [∂uu, ∂uv, ∂vv] (기본: 1차 편도함수의 중심 차분) */
  hess(u: number, v: number): [V3, V3, V3] {
    const hu = this.fd(u, this.u0, this.u1);
    const hv = this.fd(v, this.v0, this.v1);
    const [, au, av] = this.derivs(u + hu, v);
    const [, bu, bv] = this.derivs(u - hu, v);
    const [, , cv] = this.derivs(u, v + hv);
    const [, , dv] = this.derivs(u, v - hv);
    return [scale(sub(au, bu), 1 / (2 * hu)), scale(sub(av, bv), 1 / (2 * hu)), scale(sub(cv, dv), 1 / (2 * hv))];
  }

  /** [점, ∂u, ∂v, ∂uu, ∂uv, ∂vv] */
  derivs2(u: number, v: number): [V3, V3, V3, V3, V3, V3] {
    const [p, du, dv] = this.derivs(u, v);
    const [uu, uv, vv] = this.hess(u, v);
    return [p, du, dv, uu, uv, vv];
  }

  /**
   * 단위 법선(∂u×∂v 방향). 특이점이면 안쪽으로 조금 옮겨서. 두 미분이 나란하거나 한쪽이 다른 쪽의 1e-9배 아래면(극선 — 한 변이 한 점으로
   * 모인 B-스플라인의 그 변 등) 특이점이다: 모인 변의 조절점이 반올림만큼 어긋나 그 변을 따라가는 미분이 0이 아니라 잡음(1e-14)이면
   * 외적 방향도 잡음이라 법선이 곡면과 거의 수직으로 나왔다(67차 표본 — 극점 정점 법선)
   */
  normal(u: number, v: number): V3 {
    const regular = (du: V3, dv: V3, n: V3): boolean => {
      const l = len(n);
      const a = len(du);
      const b = len(dv);
      return l > 1e-14 * (a * b + 1e-300) && l > 1e-300 && Math.min(a, b) > 1e-9 * Math.max(a, b);
    };
    const [, du, dv] = this.derivs(u, v);
    const n = cross(du, dv);
    if (regular(du, dv, n)) return scale(n, 1 / len(n));
    const su = Number.isFinite(this.u1 - this.u0) ? this.u1 - this.u0 : 1;
    const sv = Number.isFinite(this.v1 - this.v0) ? this.v1 - this.v0 : 1;
    const cu = Number.isFinite(this.u0 + this.u1) ? (this.u0 + this.u1) / 2 : u;
    const cv = Number.isFinite(this.v0 + this.v1) ? (this.v0 + this.v1) / 2 : v;
    /** 특이점 판정은 넘지 못했지만 0은 아닌 첫 외적(모든 자리가 특이점이면 예전처럼 이것) */
    let loose: V3 | null = null;
    for (const k of [1e-6, 1e-4, 1e-2]) {
      const uu = u + Math.sign(cu - u || 1) * su * k;
      const vv = v + Math.sign(cv - v || 1) * sv * k;
      for (const [a, b] of [
        [u, vv],
        [uu, v],
        [uu, vv],
      ] as const) {
        const [, du2, dv2] = this.derivs(a, b);
        const m = cross(du2, dv2);
        const lm = len(m);
        if (regular(du2, dv2, m)) return scale(m, 1 / lm);
        if (!loose && lm > 1e-300) loose = scale(m, 1 / lm);
      }
    }
    return loose ?? [0, 0, 1];
  }

  /** 점에 가장 가까운 (u, v) */
  abstract project(p: V3, hint?: readonly [number, number] | null): [number, number];

  /** 되짚기 등에 쓰려고 만든 캐시를 버린다(다시 쓰면 같은 값으로 다시 만든다 — 해석 워커가 곡면 정의를 다음 해석까지 들고 있을 때 facesurf.ts) */
  dropCaches(): void {}

  /** 대략의 크기(꼭짓점이 없는 닫힌 면의 허용 오차용). 정의역이 무한하면 0 */
  size(): number {
    if (![this.u0, this.u1, this.v0, this.v1].every(Number.isFinite)) return 0;
    const lo: V3 = [Infinity, Infinity, Infinity];
    const hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i <= 4; i++)
      for (let j = 0; j <= 4; j++) {
        const p = this.point(this.u0 + ((this.u1 - this.u0) * i) / 4, this.v0 + ((this.v1 - this.v0) * j) / 4);
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k]!, p[k]!);
          hi[k] = Math.max(hi[k]!, p[k]!);
        }
      }
    return dist(lo, hi);
  }

  /** 극점 위치 */
  polePoint(k: number): V3 {
    const pl = this.poles[k]!;
    if (pl.fixed === 1) {
      const u = Number.isFinite(this.u0) ? (Number.isFinite(this.u1) ? (this.u0 + this.u1) / 2 : this.u0) : 0;
      return this.point(u, pl.value);
    }
    const v = Number.isFinite(this.v0) ? (Number.isFinite(this.v1) ? (this.v0 + this.v1) / 2 : this.v0) : 0;
    return this.point(pl.value, v);
  }

  /** p가 극점이면 그 번호, 아니면 -1 */
  poleAt(p: V3, eps: number): number {
    for (let k = 0; k < this.poles.length; k++) if (dist(p, this.polePoint(k)) <= eps) return k;
    return -1;
  }

  /** 가우스-뉴턴으로 (u,v)를 다듬는다 */
  protected refineUV(p: V3, u: number, v: number, iters = 40): [number, number, number] {
    let [S, Su, Sv] = this.derivs(u, v);
    let d2 = dist2(S, p);
    for (let it = 0; it < iters; it++) {
      const r = sub(p, S);
      const a = dot(Su, Su);
      const b = dot(Su, Sv);
      const c = dot(Sv, Sv);
      const ru = dot(Su, r);
      const rv = dot(Sv, r);
      const det = a * c - b * b;
      let du: number;
      let dv: number;
      if (det > 1e-14 * a * c && det > 1e-300) {
        du = (c * ru - b * rv) / det;
        dv = (a * rv - b * ru) / det;
      } else {
        du = a > 1e-300 ? ru / a : 0;
        dv = c > 1e-300 ? rv / c : 0;
      }
      // 한 걸음 제한(정의역의 절반)
      const lu = Number.isFinite(this.u1 - this.u0) ? (this.u1 - this.u0) / 2 : Infinity;
      const lv = Number.isFinite(this.v1 - this.v0) ? (this.v1 - this.v0) / 2 : Infinity;
      if (Math.abs(du) > lu) du = Math.sign(du) * lu;
      if (Math.abs(dv) > lv) dv = Math.sign(dv) * lv;
      let improved = false;
      let nu = u;
      let nv = v;
      let nd: [V3, V3, V3] | null = null;
      for (let k = 0; k < 8; k++) {
        nu = this.clampU(u + du);
        nv = this.clampV(v + dv);
        nd = this.derivs(nu, nv);
        const nd2 = dist2(nd[0], p);
        if (nd2 <= d2) {
          improved = true;
          d2 = nd2;
          break;
        }
        du *= 0.5;
        dv *= 0.5;
      }
      if (!improved || !nd) break;
      const moved = Math.abs(nu - u) + Math.abs(nv - v);
      u = nu;
      v = nv;
      [S, Su, Sv] = nd;
      if (moved < 1e-15 * (1 + Math.abs(u) + Math.abs(v))) break;
    }
    return [u, v, Math.sqrt(d2)];
  }

  protected clampU(u: number): number {
    return this.periodU > 0 ? u : Math.min(Math.max(u, this.u0), this.u1);
  }
  protected clampV(v: number): number {
    return this.periodV > 0 ? v : Math.min(Math.max(v, this.v0), this.v1);
  }

  /** 주기 차원을 정의역 안으로 */
  canon(u: number, v: number): [number, number] {
    if (this.periodU > 0) {
      const r = (u - this.u0) % this.periodU;
      u = this.u0 + (r < 0 ? r + this.periodU : r);
    }
    if (this.periodV > 0) {
      const r = (v - this.v0) % this.periodV;
      v = this.v0 + (r < 0 ? r + this.periodV : r);
    }
    return [u, v];
  }
}

export class PlaneSurface extends Surface {
  readonly kind = 'plane';
  override planar = true;
  constructor(readonly f: Frame) {
    super();
  }
  point(u: number, v: number): V3 {
    return framePoint(this.f, u, v, 0);
  }
  override derivs(u: number, v: number): [V3, V3, V3] {
    return [this.point(u, v), this.f.x, this.f.y];
  }
  override hess(): [V3, V3, V3] {
    return [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
  }
  override normal(): V3 {
    return this.f.z;
  }
  project(p: V3): [number, number] {
    const d = sub(p, this.f.o);
    return [dot(d, this.f.x), dot(d, this.f.y)];
  }
}

function angleOf(d: V3, f: Frame): number {
  const a = Math.atan2(dot(d, f.y), dot(d, f.x));
  return a < 0 ? a + TWO_PI : a;
}

export class CylinderSurface extends Surface {
  readonly kind = 'cylinder';
  constructor(
    readonly f: Frame,
    readonly r: number,
  ) {
    super();
    this.periodU = TWO_PI;
    this.u0 = 0;
    this.u1 = TWO_PI;
  }
  point(u: number, v: number): V3 {
    return framePoint(this.f, this.r * Math.cos(u), this.r * Math.sin(u), v);
  }
  override derivs(u: number, v: number): [V3, V3, V3] {
    const c = Math.cos(u);
    const s = Math.sin(u);
    return [framePoint(this.f, this.r * c, this.r * s, v), add(scale(this.f.x, -this.r * s), scale(this.f.y, this.r * c)), this.f.z];
  }
  override hess(u: number): [V3, V3, V3] {
    return [add(scale(this.f.x, -this.r * Math.cos(u)), scale(this.f.y, -this.r * Math.sin(u))), [0, 0, 0], [0, 0, 0]];
  }
  override normal(u: number): V3 {
    return add(scale(this.f.x, Math.cos(u)), scale(this.f.y, Math.sin(u)));
  }
  project(p: V3): [number, number] {
    const d = sub(p, this.f.o);
    return [angleOf(d, this.f), dot(d, this.f.z)];
  }
  override size(): number {
    return Math.abs(this.r) * 2;
  }
}

export class ConeSurface extends Surface {
  readonly kind = 'cone';
  readonly t: number;
  constructor(
    readonly f: Frame,
    readonly r: number,
    semiAngle: number,
  ) {
    super();
    this.periodU = TWO_PI;
    this.u0 = 0;
    this.u1 = TWO_PI;
    this.t = Math.tan(semiAngle);
    if (Math.abs(this.t) > 1e-12) {
      const apex = -r / this.t;
      if (this.t > 0) this.v0 = apex;
      else this.v1 = apex;
      this.poles = [{ fixed: 1, value: apex }];
    }
  }
  point(u: number, v: number): V3 {
    const rr = this.r + v * this.t;
    return framePoint(this.f, rr * Math.cos(u), rr * Math.sin(u), v);
  }
  override derivs(u: number, v: number): [V3, V3, V3] {
    const c = Math.cos(u);
    const s = Math.sin(u);
    const rr = this.r + v * this.t;
    return [
      framePoint(this.f, rr * c, rr * s, v),
      add(scale(this.f.x, -rr * s), scale(this.f.y, rr * c)),
      add(add(scale(this.f.x, this.t * c), scale(this.f.y, this.t * s)), this.f.z),
    ];
  }
  override hess(u: number, v: number): [V3, V3, V3] {
    const c = Math.cos(u);
    const s = Math.sin(u);
    const rr = this.r + v * this.t;
    return [add(scale(this.f.x, -rr * c), scale(this.f.y, -rr * s)), add(scale(this.f.x, -this.t * s), scale(this.f.y, this.t * c)), [0, 0, 0]];
  }
  override normal(u: number, v: number): V3 {
    // ∂u×∂v ∝ (r+vt)·(radial − t·z): 꼭짓점에서도 방향은 정해진다
    const sgn = this.r + v * this.t < 0 ? -1 : 1;
    const radial = add(scale(this.f.x, Math.cos(u)), scale(this.f.y, Math.sin(u)));
    return scale(normalize(sub(radial, scale(this.f.z, this.t))), sgn);
  }
  project(p: V3): [number, number] {
    const d = sub(p, this.f.o);
    const h = dot(d, this.f.z);
    const x = dot(d, this.f.x);
    const y = dot(d, this.f.y);
    const rho = Math.hypot(x, y);
    let u = Math.atan2(y, x);
    if (u < 0) u += TWO_PI;
    const v = (h + this.t * (rho - this.r)) / (1 + this.t * this.t);
    return [u, v];
  }
  override size(): number {
    return Math.abs(this.r) * 2;
  }
}

export class SphereSurface extends Surface {
  readonly kind = 'sphere';
  constructor(
    readonly f: Frame,
    readonly r: number,
  ) {
    super();
    this.periodU = TWO_PI;
    this.u0 = 0;
    this.u1 = TWO_PI;
    this.v0 = -HALF_PI;
    this.v1 = HALF_PI;
    this.poles = [
      { fixed: 1, value: -HALF_PI },
      { fixed: 1, value: HALF_PI },
    ];
  }
  point(u: number, v: number): V3 {
    const cv = Math.cos(v);
    return framePoint(this.f, this.r * cv * Math.cos(u), this.r * cv * Math.sin(u), this.r * Math.sin(v));
  }
  override derivs(u: number, v: number): [V3, V3, V3] {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    const R = this.r;
    return [
      framePoint(this.f, R * cv * cu, R * cv * su, R * sv),
      add(scale(this.f.x, -R * cv * su), scale(this.f.y, R * cv * cu)),
      add(add(scale(this.f.x, -R * sv * cu), scale(this.f.y, -R * sv * su)), scale(this.f.z, R * cv)),
    ];
  }
  override hess(u: number, v: number): [V3, V3, V3] {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    const R = this.r;
    return [
      add(scale(this.f.x, -R * cv * cu), scale(this.f.y, -R * cv * su)),
      add(scale(this.f.x, R * sv * su), scale(this.f.y, -R * sv * cu)),
      add(add(scale(this.f.x, -R * cv * cu), scale(this.f.y, -R * cv * su)), scale(this.f.z, -R * sv)),
    ];
  }
  override normal(u: number, v: number): V3 {
    const n = normalize(sub(this.point(u, v), this.f.o));
    return this.r < 0 ? scale(n, -1) : n;
  }
  project(p: V3): [number, number] {
    const d = sub(p, this.f.o);
    const x = dot(d, this.f.x);
    const y = dot(d, this.f.y);
    const z = dot(d, this.f.z);
    let u = Math.atan2(y, x);
    if (u < 0) u += TWO_PI;
    return [u, Math.atan2(z, Math.hypot(x, y))];
  }
}

export class TorusSurface extends Surface {
  readonly kind = 'torus';
  /** 높이 쪽 부호: 사과 쪽·보통 원환 1(ISO 매개화 그대로), 레몬 쪽 −1(v를 거꾸로 센다 — 361차) */
  readonly zs: 1 | -1 = 1;
  /**
   * @param selectOuter DEGENERATE_TOROIDAL_SURFACE의 select_outer(방추형일 때만 뜻이 있다 — 참이면 바깥 사과 쪽, 거짓이면 안쪽 레몬 쪽).
   *   TOROIDAL_SURFACE는 참(68차 그대로)
   */
  constructor(
    readonly f: Frame,
    readonly R: number,
    readonly r: number,
    readonly selectOuter = true,
  ) {
    super();
    this.periodU = TWO_PI;
    this.u0 = 0;
    this.u1 = TWO_PI;
    if (r > 0 && R >= 0 && R < r) {
      // 68차: 장반지름이 단반지름보다 작은 방추형은 자오선 원이 축을 지나 R + r·cos v = 0인 v(±vp)에서 곡면이 축 위 한 점(꼭짓점)으로 모인다.
      // 바깥 사과 쪽(R + r·cos v > 0 — |v| < vp)만 정의역으로 두고 v 끝 둘을 극점으로(구처럼 — v는 주기가 아니다): 꼭짓점을 지나는 면 고리를
      // 극점에서 펼친다. 예전에는 꼭짓점에서 u가 튀어 한 바퀴 도는 고리로 읽혀 정의역 끝까지 닫혀, 면이 안쪽 레몬 쪽까지 덮었다.
      // 361차: 레몬 쪽(DEGENERATE_TOROIDAL_SURFACE select_outer .F.)은 ISO 10303-42대로 vp ≤ v ≤ 2π − vp(R + r·cos v < 0 — 점이 축 너머,
      // 관 중심이 −R인 자오선 원)를 정의역으로. ISO 법선(둘러싼 부피 밖으로)이 ISO 매개화의 ∂u×∂v와 반대라, 안에서는 v를 거꾸로 센 σ(u, 2π − v)를 쓴다
      // (높이 −r·sin v — 정의역은 같다): 그래야 면 고리가 매개변수 공간에서 반시계로 읽혀 바깥 고리가 된다. 예전에는 select_outer를 읽지 않아
      // 레몬 쪽 면을 사과 쪽 매개변수로 되짚어 면 안쪽 점을 사과 쪽 곡면(축에서 R + r까지)에 놓았다
      const vp = Math.acos(-R / r);
      if (selectOuter) {
        this.v0 = -vp;
        this.v1 = vp;
      } else {
        this.zs = -1;
        this.v0 = vp;
        this.v1 = TWO_PI - vp;
      }
      this.poles = [
        { fixed: 1, value: this.v0 },
        { fixed: 1, value: this.v1 },
      ];
    } else {
      this.periodV = TWO_PI;
      this.v0 = 0;
      this.v1 = TWO_PI;
    }
  }
  point(u: number, v: number): V3 {
    const rr = this.R + this.r * Math.cos(v);
    return framePoint(this.f, rr * Math.cos(u), rr * Math.sin(u), this.zs * this.r * Math.sin(v));
  }
  override derivs(u: number, v: number): [V3, V3, V3] {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    const rr = this.R + this.r * cv;
    const zr = this.zs * this.r;
    return [
      framePoint(this.f, rr * cu, rr * su, zr * sv),
      add(scale(this.f.x, -rr * su), scale(this.f.y, rr * cu)),
      add(add(scale(this.f.x, -this.r * sv * cu), scale(this.f.y, -this.r * sv * su)), scale(this.f.z, zr * cv)),
    ];
  }
  override hess(u: number, v: number): [V3, V3, V3] {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    const rr = this.R + this.r * cv;
    return [
      add(scale(this.f.x, -rr * cu), scale(this.f.y, -rr * su)),
      add(scale(this.f.x, this.r * sv * su), scale(this.f.y, -this.r * sv * cu)),
      add(add(scale(this.f.x, -this.r * cv * cu), scale(this.f.y, -this.r * cv * su)), scale(this.f.z, -this.zs * this.r * sv)),
    ];
  }
  override normal(u: number, v: number): V3 {
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const radial = add(scale(this.f.x, cu), scale(this.f.y, su));
    const n = add(scale(radial, Math.cos(v)), scale(this.f.z, this.zs * Math.sin(v)));
    const rr = this.R + this.r * Math.cos(v);
    // 방추형(v가 주기가 아님 — 사과 쪽·레몬 쪽)은 뒤집지 않는다: 꼭짓점(rr = 0)에서 반올림으로 부호가 바뀌어도 그 쪽 극한 법선.
    // 레몬 쪽(361차)은 ISO 법선 그대로(관 중심에서 밖 — 둘러싼 부피 밖으로)이고 v를 거꾸로 센 매개화의 ∂u×∂v와 같은 쪽
    return rr * this.r < 0 && this.periodV > 0 ? scale(n, -1) : n;
  }
  project(p: V3): [number, number] {
    const d = sub(p, this.f.o);
    const x = dot(d, this.f.x);
    const y = dot(d, this.f.y);
    const z = dot(d, this.f.z);
    if (this.zs < 0) {
      // 레몬 쪽: 점은 u의 반대쪽(R + r·cos v < 0) — u는 축 너머 각, v는 관 중심(축 너머 −R)에서 본 각을 거꾸로(높이 −r·sin v).
      // atan2(−z, −ρ − R)는 (π/2, 3π/2) 안(−ρ − R ≤ 0)이라 정의역 vp ~ 2π − vp를 덮는다
      let u = Math.atan2(-y, -x);
      if (u < 0) u += TWO_PI;
      let v = Math.atan2(-z, -Math.hypot(x, y) - this.R);
      if (v < 0) v += TWO_PI;
      return [u, v];
    }
    let u = Math.atan2(y, x);
    if (u < 0) u += TWO_PI;
    let v = Math.atan2(z, Math.hypot(x, y) - this.R);
    // 방추형은 v가 −vp ~ vp(사과 쪽 — atan2가 바로 그 범위)
    if (v < 0 && this.periodV > 0) v += TWO_PI;
    return [u, v];
  }
}

/** 곡선을 축 둘레로 돌린 곡면: u = 회전각, v = 곡선 매개변수 */
export class RevolutionSurface extends Surface {
  readonly kind = 'revolution';
  /** 쓸린 곡선이 축 위(곡면이 축 선으로 무너져 넓이가 없음 — 419차) */
  readonly onAxis: boolean;
  /**
   * 423차: 쓸린 곡선이 축에 수직인 평면 위에만 있어(축에 수직인 직선·그 평면 위 꺾은선·원호 등) 곡면이 평면 조각(원판·고리)이다. 이
   * 매개변수화(회전각·곡선 매개변수)는 평면에서 굽어 면의 곧은 경계(축을 지나지 않는 현·사각 변)가 매개변수 공간에서 굽은 곡선인데, 다듬기가
   * 그 현 위에 넣은 점이 면 밖에 놓였다 — 면 쪽(brep.ts)이 422차 돌출 곡면처럼 경계 고리로 구한 평면으로 삼각화한다
   */
  readonly flat: boolean;
  private eRef: V3;
  constructor(
    readonly c: Curve,
    readonly a0: V3,
    readonly ax: V3,
    eps: number,
  ) {
    super();
    this.periodU = TWO_PI;
    this.u0 = 0;
    this.u1 = TWO_PI;
    this.v0 = c.t0;
    this.v1 = c.t1;
    this.periodV = c.period;
    if (c instanceof BSplineCurve) this.maxStepV = (c.t1 - c.t0) / Math.max(2, c.bp.length - 1);
    // 곡선이 놓인 반평면의 지름 방향
    let best: V3 = [0, 0, 0];
    let bestR = -1;
    const a = Number.isFinite(c.t0) ? c.t0 : -1;
    const b = Number.isFinite(c.t1) ? c.t1 : 1;
    for (let i = 0; i <= 16; i++) {
      const q = sub(c.point(a + ((b - a) * i) / 16), a0);
      const radial = sub(q, scale(ax, dot(q, ax)));
      const r = len(radial);
      if (r > bestR) {
        bestR = r;
        best = radial;
      }
    }
    this.eRef = bestR > 0 ? scale(best, 1 / bestR) : perpendicular(ax);
    // 419차: 곡선이 모두 축 위면(표본이 모두 극점 허용 안 — 곡면이 축 선으로 무너짐, surface_of_revolution 비형식 명제 밖) 넓이가 없다.
    // 표본 사이에서만 축을 벗어나는 곡선을 놓치지 않게 그때만 64점을 더 본다
    let maxR = bestR;
    for (let i = 0; i < 64 && maxR >= 0 && maxR <= eps; i++) {
      const q = sub(c.point(a + ((b - a) * (i + 0.5)) / 64), a0);
      maxR = Math.max(maxR, len(sub(q, scale(ax, dot(q, ax)))));
    }
    this.onAxis = maxR >= 0 && maxR <= eps;
    // 420차: 이 곡면을 띄운 OFFSET_SURFACE도 넓이가 없다
    this.collapsed = this.onAxis;
    this.flat = !this.onAxis && normalPlaneCurve(c, ax);
    // 428차: 쓸린 곡선이 꺾이는 값(꺾은선 꼭짓점·겹친 매듭·이음매)에서 곡면이 v = 그 값인 원을 따라 꺾인다(원기둥 띠 → 원뿔 띠 꼴)
    if (!this.onAxis) this.foldsV = curveFolds(c);
    // 축에 닿는 곡선 끝은 극점
    for (const t of [c.t0, c.t1]) {
      if (!Number.isFinite(t)) continue;
      const q = sub(c.point(t), a0);
      if (len(sub(q, scale(ax, dot(q, ax)))) <= eps) this.poles.push({ fixed: 1, value: t });
    }
  }
  private rot(q: V3, u: number): V3 {
    const par = scale(this.ax, dot(q, this.ax));
    const perp = sub(q, par);
    return add(add(par, scale(perp, Math.cos(u))), scale(cross(this.ax, perp), Math.sin(u)));
  }
  point(u: number, v: number): V3 {
    return add(this.a0, this.rot(sub(this.c.point(v), this.a0), u));
  }
  override derivs(u: number, v: number): [V3, V3, V3] {
    const q = sub(this.c.point(v), this.a0);
    const par = scale(this.ax, dot(q, this.ax));
    const perp = sub(q, par);
    const axp = cross(this.ax, perp);
    const cu = Math.cos(u);
    const su = Math.sin(u);
    const p = add(this.a0, add(add(par, scale(perp, cu)), scale(axp, su)));
    const du = add(scale(perp, -su), scale(axp, cu));
    const dv = this.rot(this.c.d1(v), u);
    return [p, du, dv];
  }
  project(p: V3, hint?: readonly [number, number] | null): [number, number] {
    const d = sub(p, this.a0);
    const h = dot(d, this.ax);
    const radial = sub(d, scale(this.ax, h));
    const rho = len(radial);
    const q = add(add(this.a0, scale(this.ax, h)), scale(this.eRef, rho));
    const v = this.c.project(q, hint ? hint[1] : undefined);
    const cq = sub(this.c.point(v), this.a0);
    const cr = sub(cq, scale(this.ax, dot(cq, this.ax)));
    let u = 0;
    if (len(cr) > 0 && rho > 0) {
      u = Math.atan2(dot(cross(cr, radial), this.ax), dot(cr, radial));
      if (u < 0) u += TWO_PI;
    }
    let best = this.refineUV(p, u, v, 12);
    if (hint && best[2] > this.projTol) {
      const r = this.refineUV(p, hint[0], hint[1], 12);
      if (r[2] < best[2]) best = r;
    }
    if (best[2] > this.projTol && Number.isFinite(this.v0) && Number.isFinite(this.v1)) {
      // 곡선이 축과 한 평면에 있지 않으면: v를 훑어 다시
      let bd = Infinity;
      let bv = best[1];
      let buu = best[0];
      for (let i = 0; i <= 64; i++) {
        const vv = this.v0 + ((this.v1 - this.v0) * i) / 64;
        const cq = sub(this.c.point(vv), this.a0);
        const cr = sub(cq, scale(this.ax, dot(cq, this.ax)));
        let uu = 0;
        if (len(cr) > 0 && rho > 0) uu = Math.atan2(dot(cross(cr, radial), this.ax), dot(cr, radial));
        const d = dist2(this.point(uu, vv), p);
        if (d < bd) {
          bd = d;
          bv = vv;
          buu = uu;
        }
      }
      const r = this.refineUV(p, buu, bv, 20);
      if (r[2] < best[2]) best = r;
    }
    return this.canon(best[0], best[1]);
  }
}

function perpendicular(a: V3): V3 {
  const t: V3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return normalize(sub(t, scale(a, dot(t, a))));
}

/**
 * 곡선이 첫 점을 지나는 방향 dn(단위 벡터) 선 위에만 있는지(420차 한 점 → 421차 방향 선): 정의역 표본 17점이 모두 그 선의 허용
 * (좌표 크기 × 1e-9) 안이면 그 사이 64점을 더 본다(419차 축 위 판단과 같은 꼴). dn이 0 벡터면 한 점인지와 같다.
 * 무한 정의역은 −1~1
 */
function lineCurve(c: Curve, dn: V3): boolean {
  const a = Number.isFinite(c.t0) ? c.t0 : -1;
  const b = Number.isFinite(c.t1) ? c.t1 : 1;
  const p0 = c.point(a);
  const size = 1 + Math.max(Math.abs(p0[0]), Math.abs(p0[1]), Math.abs(p0[2]));
  const near = (t: number): boolean => {
    const q = sub(c.point(t), p0);
    return len(sub(q, scale(dn, dot(q, dn)))) <= 1e-9 * (size + len(q));
  };
  for (let i = 1; i <= 16; i++) if (!near(a + ((b - a) * i) / 16)) return false;
  for (let i = 0; i < 64; i++) if (!near(a + ((b - a) * (i + 0.5)) / 64)) return false;
  return true;
}

/**
 * 422차: 곡선이 첫 점을 지나고 방향 dn(단위 벡터)을 품는 평면 위에만 있는지 — 정의역 표본 16점 가운데 dn 선에서 가장 먼 점으로 평면을
 * 정하고, 그 16점과 사이 64점이 모두 평면의 허용(lineCurve와 같은 좌표 크기 × 1e-9) 안이면 참. dn 선 위에만 있는 곡선(lineCurve)과
 * dn이 0 벡터면 평면을 정하지 못해 거짓. 무한 정의역은 −1~1
 */
function planeCurve(c: Curve, dn: V3): boolean {
  const a = Number.isFinite(c.t0) ? c.t0 : -1;
  const b = Number.isFinite(c.t1) ? c.t1 : 1;
  const p0 = c.point(a);
  const size = 1 + Math.max(Math.abs(p0[0]), Math.abs(p0[1]), Math.abs(p0[2]));
  let far: V3 = [0, 0, 0];
  for (let i = 1; i <= 16; i++) {
    const q = sub(c.point(a + ((b - a) * i) / 16), p0);
    const off = sub(q, scale(dn, dot(q, dn)));
    if (len(off) > len(far)) far = off;
  }
  const m = cross(dn, far);
  if (!(len(far) > 1e-9 * size) || !(len(m) > 0)) return false;
  const n = normalize(m);
  const near = (t: number): boolean => {
    const q = sub(c.point(t), p0);
    return Math.abs(dot(q, n)) <= 1e-9 * (size + len(q));
  };
  for (let i = 1; i <= 16; i++) if (!near(a + ((b - a) * i) / 16)) return false;
  for (let i = 0; i < 64; i++) if (!near(a + ((b - a) * (i + 0.5)) / 64)) return false;
  return true;
}

/**
 * 423차: 곡선이 첫 점을 지나고 단위 벡터 n에 수직인 평면 위에만 있는지 — 정의역 표본 16점과 그 사이 64점이 모두 그 평면의 허용(planeCurve와
 * 같은 좌표 크기 × 1e-9) 안이면 참. 회전 곡면의 축 방향을 n으로 주면 곡면이 축에 수직인 평면 조각인지가 된다. 무한 정의역은 −1~1
 */
function normalPlaneCurve(c: Curve, n: V3): boolean {
  const a = Number.isFinite(c.t0) ? c.t0 : -1;
  const b = Number.isFinite(c.t1) ? c.t1 : 1;
  const p0 = c.point(a);
  const size = 1 + Math.max(Math.abs(p0[0]), Math.abs(p0[1]), Math.abs(p0[2]));
  const near = (t: number): boolean => {
    const q = sub(c.point(t), p0);
    return Math.abs(dot(q, n)) <= 1e-9 * (size + len(q));
  };
  for (let i = 1; i <= 16; i++) if (!near(a + ((b - a) * i) / 16)) return false;
  for (let i = 0; i < 64; i++) if (!near(a + ((b - a) * (i + 0.5)) / 64)) return false;
  return true;
}

/**
 * 곡선 미분이 끊기는(C0) 안쪽 매개변수 값 — 424차 꺾은선(POLYLINE — 꼭짓점이 정수 매개변수) 꼭짓점, 427차 p차 B-스플라인의 겹수 ≥ p인 안쪽 매듭
 * (1차는 모든 안쪽 매듭)·이은 곡선(COMPOSITE_CURVE — 토막 k가 [k, k+1]) 이음매. 닫힌 곡선은 빈 목록(돌출 곡면 foldsU·428차 회전 곡면 foldsV)
 */
function curveFolds(c: Curve): number[] {
  const out: number[] = [];
  if (c.period) return out;
  if (c instanceof PolylineCurve) for (let k = 1; k < c.pts.length - 1; k++) out.push(k);
  else if (c instanceof BSplineCurve) {
    const { p, U } = c.nc.basis;
    return c.bp.slice(1, -1).filter((k) => U.filter((x) => x === k).length >= p);
  } else if (c instanceof CompositeCurve) for (let k = 1; k < c.segs.length; k++) out.push(k);
  return out;
}

/** 곡선을 한 방향으로 민 곡면: u = 곡선 매개변수, v = 민 길이(벡터 배수) */
export class ExtrusionSurface extends Surface {
  readonly kind = 'extrusion';
  private dn: V3;
  /**
   * 422차: 쓸린 곡선이 민 방향을 품는 평면 위에만 있어(곧은 선 빼고 — 그것은 planar) 곡면이 평면 조각이다. 이 매개변수화는 평면에서
   * 굽어(원·꺾은선을 민 것) 면의 곧은 경계 모서리가 매개변수 공간에서 굽은 곡선인데, 다듬기가 그 현 위에 넣은 점이 면 밖에 놓였다 —
   * 면 쪽(brep.ts)이 경계 고리로 구한 평면으로 삼각화한다
   */
  readonly flat: boolean;
  constructor(
    readonly c: Curve,
    readonly d: V3,
  ) {
    super();
    this.u0 = c.t0;
    this.u1 = c.t1;
    this.periodU = c.period;
    this.dn = normalize(d);
    if (c.linear) this.planar = true;
    if (c instanceof BSplineCurve) this.maxStepU = (c.t1 - c.t0) / Math.max(2, c.bp.length - 1);
    // 420차: 쓸린 곡선이 한 점이면(조절점이 모두 같은 B-스플라인·점이 모두 같은 꺾은선·한 매개변수로 자른 곡선 — ISO 10303-42 4.5.23 curve IP2
    // 「호 길이 > 0」 밖) 곡면이 민 방향 선으로 무너진다. 경계가 곡면 위에서 넓이 없는 틈이 되어 정의역 전체로 가다 「경계 없는 면(정의역이 무한)」으로
    // 실제와 다른 까닭을 댔다. 421차: 쓸린 곡선이 민 방향과 나란한 직선(또는 그 방향 선 위에만 있는 꺾은선·B-스플라인)이어도 같다
    // (4.5.57 surface IP1 「넓이가 0이 아님」 밖)
    this.collapsed = lineCurve(c, this.dn);
    this.flat = !c.linear && !this.collapsed && planeCurve(c, this.dn);
    // 424차: 꺾은선(POLYLINE — 꼭짓점이 정수 매개변수)·1차 B-스플라인(안쪽 매듭)은 꼭짓점에서 곡선 미분이 끊겨 곡면이 그 민 선에서 꺾인다(닫힌 곡선은 빼고).
    // 427차: p차 B-스플라인은 안쪽 매듭 겹수가 p 이상이면 그 매듭에서 C0(B-스플라인 기저는 겹수 k인 매듭에서 C^(p−k))이라 같은 꼴로 꺾이고
    // (1차는 모든 안쪽 매듭), 이은 곡선(COMPOSITE_CURVE — 토막 k가 [k, k+1])은 토막 이음매 k에서 매개변수화의 미분이 끊긴다(curveFolds)
    if (!this.collapsed) this.foldsU = curveFolds(c);
  }
  point(u: number, v: number): V3 {
    return addScaled(this.c.point(u), this.d, v);
  }
  override derivs(u: number, v: number): [V3, V3, V3] {
    return [this.point(u, v), this.c.d1(u), this.d];
  }
  /** 현 a + t(b − a)와 꺾임 선 c(uk) + v·d의 가장 가까운 두 점 — 현 안쪽(0 < t < 1)이고 두 점이 lim 안이면 */
  override foldCross(uk: number, a: V3, b: V3, lim: number): { t: number; v: number; p: V3 } | null {
    const e = sub(b, a);
    const w = sub(a, this.c.point(uk));
    const ee = dot(e, e);
    const ed = dot(e, this.d);
    const dd = dot(this.d, this.d);
    const den = ee * dd - ed * ed;
    if (!(den > 1e-12 * ee * dd)) return null;
    const t = (ed * dot(this.d, w) - dd * dot(e, w)) / den;
    const v = (ee * dot(this.d, w) - ed * dot(e, w)) / den;
    if (!(t > 1e-9 && t < 1 - 1e-9)) return null;
    const p = addScaled(a, e, t);
    return dist(p, this.point(uk, v)) <= lim ? { t, v, p } : null;
  }
  project(p: V3, hint?: readonly [number, number] | null): [number, number] {
    const l2 = dot(this.d, this.d) || 1;
    const vAt = (u: number) => dot(sub(p, this.c.point(u)), this.d) / l2;
    // 곡선이 민 방향에 수직인 평면에 있다고 보고 첫 추정
    const ref = this.c.point(Number.isFinite(this.c.t0) ? this.c.t0 : 0);
    const q = sub(p, scale(this.dn, dot(sub(p, ref), this.dn)));
    const u0 = this.c.project(q, hint ? hint[0] : undefined);
    let best = this.refineUV(p, u0, vAt(u0), 12);
    if (hint && best[2] > this.projTol) {
      const r = this.refineUV(p, hint[0], hint[1], 12);
      if (r[2] < best[2]) best = r;
    }
    if (best[2] > this.projTol && Number.isFinite(this.u0) && Number.isFinite(this.u1)) {
      // 곡선이 비스듬하면: u를 훑어 가장 가까운 곳에서 다시
      let bu = best[0];
      let bd = Infinity;
      for (let i = 0; i <= 64; i++) {
        const u = this.u0 + ((this.u1 - this.u0) * i) / 64;
        const d = dist2(this.point(u, vAt(u)), p);
        if (d < bd) {
          bd = d;
          bu = u;
        }
      }
      const r = this.refineUV(p, bu, vAt(bu), 20);
      if (r[2] < best[2]) best = r;
    }
    return this.canon(best[0], best[1]);
  }
}

/** NURBS 곡면 */
export class BSplineSurface extends Surface {
  readonly kind = 'bspline';
  /**
   * 426차: 조절점이 모두 한 평면 위라(planeNet) 곡면이 평면 조각이다. 이 매개변수화는 평면에서 굽을 수 있어(쌍일차 사다리꼴·매듭에서 속도가
   * 꺾이는 곡면·2차·유리) 면의 곧은 경계가 매개변수 공간에서 굽은 곡선인데, 다듬기가 그 현 위에 넣은 점이 면 밖에 놓였다 — 면 쪽(brep.ts)이
   * 422·423차 돌출·회전 곡면처럼 경계 고리로 구한 평면으로 삼각화한다
   */
  readonly flat: boolean;
  private grid: Float64Array | null = null;
  private gu = 0;
  private gv = 0;
  constructor(
    readonly ns: NurbsSurface,
    eps: number,
  ) {
    super();
    this.u0 = ns.u0;
    this.u1 = ns.u1;
    this.v0 = ns.v0;
    this.v1 = ns.v1;
    const spansU = distinctCount(ns.bu.U, ns.bu.p, ns.bu.n) - 1;
    const spansV = distinctCount(ns.bv.U, ns.bv.p, ns.bv.n) - 1;
    // 매듭 구간이 많아도 굽음은 현 높이·각 검사가 잡는다: 간격 제한은 거칠게(놓친 굴곡 막기용)
    this.maxStepU = (this.u1 - this.u0) / Math.max(2, Math.min(Math.ceil(spansU / 2), 12));
    this.maxStepV = (this.v1 - this.v0) / Math.max(2, Math.min(Math.ceil(spansV / 2), 12));
    // 닫힘(주기)과 극점 찾기
    const K = 9;
    let closedU = true;
    let closedV = true;
    for (let k = 0; k < K; k++) {
      const v = this.v0 + ((this.v1 - this.v0) * k) / (K - 1);
      if (dist(this.point(this.u0, v), this.point(this.u1, v)) > eps) closedU = false;
      const u = this.u0 + ((this.u1 - this.u0) * k) / (K - 1);
      if (dist(this.point(u, this.v0), this.point(u, this.v1)) > eps) closedV = false;
    }
    if (closedU) this.periodU = this.u1 - this.u0;
    if (closedV) this.periodV = this.v1 - this.v0;
    const collapsed = (fixed: 0 | 1, value: number) => {
      const a = fixed === 0 ? this.v0 : this.u0;
      const b = fixed === 0 ? this.v1 : this.u1;
      const p0 = fixed === 0 ? this.point(value, a) : this.point(a, value);
      for (let k = 1; k < K; k++) {
        const t = a + ((b - a) * k) / (K - 1);
        const q = fixed === 0 ? this.point(value, t) : this.point(t, value);
        if (dist(p0, q) > eps) return false;
      }
      return true;
    };
    if (!closedU) {
      if (collapsed(0, this.u0)) this.poles.push({ fixed: 0, value: this.u0 });
      if (collapsed(0, this.u1)) this.poles.push({ fixed: 0, value: this.u1 });
    }
    if (!closedV) {
      if (collapsed(1, this.v0)) this.poles.push({ fixed: 1, value: this.v0 });
      if (collapsed(1, this.v1)) this.poles.push({ fixed: 1, value: this.v1 });
    }
    this.flat = planeNet(ns);
  }
  point(u: number, v: number): V3 {
    if (this.periodU > 0 || this.periodV > 0) [u, v] = this.wrapPeriodic(u, v);
    return this.ns.eval(u, v, false)[0]!;
  }
  override derivs(u: number, v: number): [V3, V3, V3] {
    if (this.periodU > 0 || this.periodV > 0) [u, v] = this.wrapPeriodic(u, v);
    const r = this.ns.eval(u, v, true);
    return [r[0]!, r[1]!, r[2]!];
  }
  override hess(u: number, v: number): [V3, V3, V3] {
    const r = this.derivs2(u, v);
    return [r[3], r[4], r[5]];
  }
  override derivs2(u: number, v: number): [V3, V3, V3, V3, V3, V3] {
    if (this.periodU > 0 || this.periodV > 0) [u, v] = this.wrapPeriodic(u, v);
    const r = this.ns.eval2(u, v);
    return [r[0]!, r[1]!, r[2]!, r[3]!, r[4]!, r[5]!];
  }
  private wrapPeriodic(u: number, v: number): [number, number] {
    if (this.periodU > 0 && (u < this.u0 || u > this.u1)) {
      const r = (u - this.u0) % this.periodU;
      u = this.u0 + (r < 0 ? r + this.periodU : r);
    }
    if (this.periodV > 0 && (v < this.v0 || v > this.v1)) {
      const r = (v - this.v0) % this.periodV;
      v = this.v0 + (r < 0 ? r + this.periodV : r);
    }
    return [u, v];
  }
  /** 되짚기 첫 짐작 격자(최대 48 × 48 점 — 곡면 정의에서 가장 큰 몫)를 버린다. 다음 되짚기에 같은 격자를 다시 만든다 */
  override dropCaches(): void {
    this.grid = null;
  }
  private buildGrid(): void {
    const ns = this.ns;
    this.gu = Math.min(48, Math.max(9, ns.nu * 2 + 1));
    this.gv = Math.min(48, Math.max(9, ns.nv * 2 + 1));
    const g = new Float64Array(this.gu * this.gv * 3);
    for (let i = 0; i < this.gu; i++)
      for (let j = 0; j < this.gv; j++) {
        const u = this.u0 + ((this.u1 - this.u0) * i) / (this.gu - 1);
        const v = this.v0 + ((this.v1 - this.v0) * j) / (this.gv - 1);
        const p = ns.eval(u, v, false)[0]!;
        const q = (i * this.gv + j) * 3;
        g[q] = p[0];
        g[q + 1] = p[1];
        g[q + 2] = p[2];
      }
    this.grid = g;
  }
  private gridGuess(p: V3): [number, number] {
    if (!this.grid) this.buildGrid();
    const g = this.grid!;
    let best = 0;
    let bestD = Infinity;
    for (let q = 0; q < g.length; q += 3) {
      const x = g[q]! - p[0];
      const y = g[q + 1]! - p[1];
      const z = g[q + 2]! - p[2];
      const d = x * x + y * y + z * z;
      if (d < bestD) {
        bestD = d;
        best = q / 3;
      }
    }
    const i = Math.floor(best / this.gv);
    const j = best % this.gv;
    return [this.u0 + ((this.u1 - this.u0) * i) / (this.gu - 1), this.v0 + ((this.v1 - this.v0) * j) / (this.gv - 1)];
  }
  project(p: V3, hint?: readonly [number, number] | null): [number, number] {
    let res: [number, number, number] | null = null;
    if (hint) res = this.refineUV(p, hint[0], hint[1]);
    if (!res || res[2] > this.projTol) {
      const g = this.gridGuess(p);
      const r2 = this.refineUV(p, g[0], g[1]);
      if (!res || r2[2] < res[2]) res = r2;
    }
    return this.canon(res[0], res[1]);
  }
}

function distinctCount(U: Float64Array, p: number, n: number): number {
  let c = 0;
  let last = NaN;
  for (let i = p; i <= n + 1; i++) {
    if (U[i] !== last) c++;
    last = U[i]!;
  }
  return c;
}

/**
 * 426차: 조절점이 모두 한 평면 위인지 — 첫 조절점에서 가장 먼 조절점의 선과, 그 선에서 가장 먼 조절점으로 평면을 정하고 모든 조절점이 그
 * 평면의 허용(planeCurve와 같은 좌표 크기 × 1e-9) 안이면 참. 곡면 점은 무게 합으로 나눈 조절점의 아핀 결합(ISO 10303-42
 * b_spline_surface·rational_b_spline_surface 정의식)이라 무게가 달라도 곡면이 그 평면 위다. 조절점이 한 점·한 선 위(평면을 못 정함)거나
 * 무게가 양수가 아니면(rational_b_spline_surface WHERE 규칙 weights_positive 밖) 거짓
 */
function planeNet(ns: NurbsSurface): boolean {
  const count = ns.nu * ns.nv;
  if (count < 3) return false;
  for (let k = 0; k < count; k++) if (!(ns.cw[k * 4 + 3]! > 0)) return false;
  const P: V3[] = [];
  for (let i = 0; i < ns.nu; i++) for (let j = 0; j < ns.nv; j++) P.push(ns.ctrl(i, j));
  const p0 = P[0]!;
  const size = 1 + Math.max(Math.abs(p0[0]), Math.abs(p0[1]), Math.abs(p0[2]));
  let e: V3 = [0, 0, 0];
  for (const p of P) {
    const q = sub(p, p0);
    if (len(q) > len(e)) e = q;
  }
  if (!(len(e) > 1e-9 * size)) return false;
  const dn = normalize(e);
  let far: V3 = [0, 0, 0];
  for (const p of P) {
    const q = sub(p, p0);
    const off = sub(q, scale(dn, dot(q, dn)));
    if (len(off) > len(far)) far = off;
  }
  const m = cross(dn, far);
  if (!(len(far) > 1e-9 * size) || !(len(m) > 0)) return false;
  const n = normalize(m);
  for (const p of P) {
    const q = sub(p, p0);
    if (!(Math.abs(dot(q, n)) <= 1e-9 * (size + len(q)))) return false;
  }
  return true;
}

/** 바탕 곡면을 법선 방향으로 띄운 곡면 */
export class OffsetSurface extends Surface {
  readonly kind = 'offset';
  constructor(
    readonly base: Surface,
    readonly d: number,
  ) {
    super();
    this.periodU = base.periodU;
    this.periodV = base.periodV;
    this.u0 = base.u0;
    this.u1 = base.u1;
    this.v0 = base.v0;
    this.v1 = base.v1;
    this.poles = base.poles;
    this.planar = base.planar;
    this.maxStepU = base.maxStepU;
    this.maxStepV = base.maxStepV;
    // 420차: 띄움 거리가 바탕의 곡률 반지름을 모두 상쇄하면(원기둥·구 거리 = −반지름, 원환 거리 = −관 반지름) 곡면이 축 선·한 점·중심 원으로
    // 무너진다 — offset_surface에는 값 WHERE가 없어 거리 값은 맞지만 결과가 ISO 10303-42 4.5.57 surface IP1 「넓이가 0이 아님」 밖이다.
    // 경계 모서리는 그 위에 없어, 원기둥 꼴은 띄움을 무시한 바탕 자리에, 구·원환 꼴은 중심 점·원까지 모이는 뾰족한 삼각형으로 말없이 그려졌다
    this.collapsed = base.collapsed || (!base.planar && d !== 0 && this.arealess());
  }
  /** 정의역 안 5 × 5점에서 넓이 요소(|∂u × ∂v|)가 모두 바탕의 1e-6배 아래인지(바탕이 특이점인 표본은 뺌 — 남은 표본이 없으면 아님) */
  private arealess(): boolean {
    const span = (a: number, b: number): [number, number] =>
      Number.isFinite(a) ? (Number.isFinite(b) ? [a, b] : [a, a + 2]) : Number.isFinite(b) ? [b - 2, b] : [-1, 1];
    const [ua, ub] = span(this.u0, this.u1);
    const [va, vb] = span(this.v0, this.v1);
    let seen = 0;
    for (let i = 1; i <= 5; i++)
      for (let j = 1; j <= 5; j++) {
        const u = ua + ((ub - ua) * i) / 6;
        const v = va + ((vb - va) * j) / 6;
        const [, bu, bv] = this.base.derivs(u, v);
        const area = len(cross(bu, bv));
        if (!(area > 0 && Number.isFinite(area))) continue;
        const [, su, sv] = this.derivs(u, v);
        if (!(len(cross(su, sv)) <= area * 1e-6)) return false;
        seen++;
      }
    return seen > 0;
  }
  point(u: number, v: number): V3 {
    return addScaled(this.base.point(u, v), this.base.normal(u, v), this.d);
  }
  override normal(u: number, v: number): V3 {
    return this.base.normal(u, v);
  }
  project(p: V3, hint?: readonly [number, number] | null): [number, number] {
    this.base.projTol = this.projTol;
    return this.base.project(p, hint);
  }
  override dropCaches(): void {
    this.base.dropCaches();
  }
}
