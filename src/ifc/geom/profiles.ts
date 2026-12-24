/**
 * 단면(IfcProfileDef) → 2D 영역(바깥 반시계, 구멍 시계). 매개변수 단면은 경계 상자 가운데가 원점(IFC 규정)이고
 * Position(IfcAxis2Placement2D — IFC4부터 생략 가능)을 곱한다. 모깎기(필렛)는 호를 나눠 점으로 넣는다.
 *
 * 판본 차이: IFC4는 형강 단면의 CentreOfGravityIn*를 뺐고(뒤쪽 속성이라 앞 번호는 같다), IfcIShapeProfileDef에
 * FlangeEdgeRadius·FlangeSlope가 붙었다. 기울기(Slope)는 모양을 바꾸지 않고 무시한다 — 명세 글에 기운 날개의 두께를
 * 날개 어디에서 재는지가 없다(IFC4 IfcIShapeProfileDef·IfcUShapeProfileDef의 FlangeThickness·FlangeSlope).
 */
import type { ExpressId } from '../../contracts';
import { transformPoint, type M4 } from '../../kernel/math';
import type { StepValue } from '../../kernel/part21';
import { curveLoop2D, curvePoints } from './curves';
import { nestRings, type Region } from './mesh';
import { placementMatrix, transformOperator } from './placement';
import { area2, argsOf, enumOf, Geo, newCaches, numOf, type P2, refOf, refsOf } from './util';

export interface Profile {
  regions: Region[];
  /** 열린 단면(IfcArbitraryOpenProfileDef) 꺾은선 — 돌출하면 띠 면 */
  curves: P2[][];
  /** ProfileType = CURVE: 경계만(면 없음) */
  curveOnly: boolean;
}

export function profileOf(g: Geo, id: ExpressId): Profile | null {
  if (!id) return null;
  const hit = g.caches.profiles.get(id) as Profile | null | undefined;
  if (hit !== undefined) {
    g.reuse(id);
    return hit;
  }
  let p: Profile | null = null;
  if (g.depth > 32) return null;
  g.depth++;
  const before = g.fresh();
  try {
    p = evalProfile(g, id);
  } catch (e) {
    g.warn('profile-error', `#${id} ${(e as Error).message}`);
    p = null;
  } finally {
    g.depth--;
  }
  if (p && !p.regions.length && !p.curves.length) {
    g.warn('empty-profile', `#${id}`);
    p = null;
  }
  g.caches.profiles.set(id, p);
  g.keep(id, before);
  return p;
}

function evalProfile(g: Geo, id: ExpressId): Profile | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  const curveOnly = enumOf(a[0]) === 'CURVE';
  const done = (regions: Region[], curves: P2[][] = []): Profile => ({ regions, curves, curveOnly });
  switch (t) {
    case 'IFCARBITRARYCLOSEDPROFILEDEF':
    case 'IFCARBITRARYPROFILEDEFWITHVOIDS': {
      // (ProfileType, ProfileName, OuterCurve[, InnerCurves])
      const outer = curveLoop2D(g, refOf(a[2]));
      if (!outer) {
        g.warn('bad-profile-curve', `#${id}`);
        return null;
      }
      const rings = [outer];
      if (t === 'IFCARBITRARYPROFILEDEFWITHVOIDS')
        for (const c of refsOf(a[3])) {
          const r = curveLoop2D(g, c);
          if (r) rings.push(r);
          else g.warn('bad-profile-curve', `#${c}`);
        }
      // 바깥 하나 + 구멍들이지만 방향이 제멋대로인 파일이 있어 포함 관계로 다시 묶는다
      return done(nestRings(rings, g.eps * g.eps));
    }
    case 'IFCARBITRARYOPENPROFILEDEF': {
      const pts = curvePoints(g, refOf(a[2]));
      return pts ? done([], [pts.map((p) => [p[0], p[1]] as P2)]) : null;
    }
    case 'IFCCENTERLINEPROFILEDEF': {
      // (ProfileType, ProfileName, Curve, Thickness): 중심선 양쪽으로 두께 절반씩 띄운 닫힌 영역
      const pts = curvePoints(g, refOf(a[2]));
      const th = numOf(a[3]);
      if (!pts || !(th > 0)) return null;
      const ring = thickenPolyline(
        pts.map((p) => [p[0], p[1]] as P2),
        th / 2,
      );
      return ring ? done(nestRings([ring])) : null;
    }
    case 'IFCDERIVEDPROFILEDEF':
    case 'IFCMIRROREDPROFILEDEF': {
      // (ProfileType, ProfileName, ParentProfile, Operator, Label). IfcMirroredProfileDef의 Operator는 파생(*) —
      // y축에 대한 거울(Axis1 = (−1, 0))
      const parent = profileOf(g, refOf(a[2]));
      if (!parent) return null;
      const op = refOf(a[3]);
      const m: M4 = op
        ? transformOperator(s, op)
        : t === 'IFCMIRROREDPROFILEDEF'
          ? new Float64Array([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
          : new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      return { ...transformProfile(parent, m), curveOnly: parent.curveOnly || curveOnly };
    }
    case 'IFCCOMPOSITEPROFILEDEF': {
      // (ProfileType, ProfileName, Profiles, Label) — 겹치지 않는 단면들의 모음
      const regions: Region[] = [];
      const curves: P2[][] = [];
      for (const c of refsOf(a[2])) {
        const p = profileOf(g, c);
        if (!p) continue;
        regions.push(...p.regions);
        curves.push(...p.curves);
      }
      return done(regions, curves);
    }
  }
  const shape = parameterized(g, t, a, id);
  if (!shape) return null;
  const pos = refOf(a[2]);
  const prof = done(shape);
  return pos ? transformProfile(prof, placementMatrix(s, pos)) : prof;
}

/** 두 단면이 고리 수·점 수가 같은지(가늘어지는 입체를 점끼리 이을 수 있는지) */
export function sameShape(a: Region[], b: Region[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!;
    if (x.outer.length !== y.outer.length || x.holes.length !== y.holes.length) return false;
    for (let k = 0; k < x.holes.length; k++) if (x.holes[k]!.length !== y.holes[k]!.length) return false;
  }
  return true;
}

/**
 * 가늘어지는 입체(IfcExtrudedAreaSolidTapered·IfcRevolvedAreaSolidTapered)의 처음·끝 단면을 점끼리 짝지어 낸다.
 * IFC4: 「Corresponding vertices of the start and end cross section are connected」. 끝 단면은 같은 매개변수 단면에 다른 값이거나
 * 처음 단면의 변환이라 꼭짓점이 서로 맞지만, 원과 모깎기를 나눈 점 수는 반지름마다 다르다. 점 수가 다르면 두 단면을 같은 나눔으로
 * 다시 만들고(모깎기 없는 모서리는 같은 자리 점 여럿으로), 두 쪽 모두 겹친 점만 뺀다. 그래도 짝이 맞지 않으면 null.
 */
export function taperedPair(g: Geo, start: ExpressId, end: ExpressId): [Region[], Region[]] | null {
  const a = profileOf(g, start);
  const b = profileOf(g, end);
  if (!a || !b) return null;
  if (sameShape(a.regions, b.regions)) return [a.regions, b.regions];
  const make = (full: number) => {
    const h = new Geo(g.store, g.opts, newCaches());
    h.arcFull = full;
    return { h, a: profileOf(h, start), b: profileOf(h, end) };
  };
  // 두 단면이 고른 나눔 가운데 촘촘한 쪽(직각 모서리가 나누어떨어지게 4의 배수)
  const full = Math.ceil(make(0).h.arcMost / 4) * 4;
  if (!full) return null;
  const m = make(full);
  if (!m.a || !m.b || !sameShape(m.a.regions, m.b.regions)) return null;
  const A: Region[] = [];
  const B: Region[] = [];
  const same = (p: P2, q: P2) => Math.abs(p[0] - q[0]) <= g.eps && Math.abs(p[1] - q[1]) <= g.eps;
  // 겹친 점은 비트까지 같게 맞춘다(옆면·뚜껑이 넓이 0 삼각형을 가려낸다)
  const snap = (r: P2[]) => {
    for (let k = 1; k < r.length; k++) if (same(r[k]!, r[k - 1]!)) r[k] = r[k - 1]!;
    for (let k = r.length - 1; k > 0 && same(r[k]!, r[0]!); k--) r[k] = r[0]!;
  };
  const pair = (x: P2[], y: P2[]): [P2[], P2[]] => {
    const n = x.length;
    snap(x);
    snap(y);
    const keep = x.map((_, k) => !(same(x[k]!, x[(k + n - 1) % n]!) && same(y[k]!, y[(k + n - 1) % n]!)));
    return [x.filter((_, k) => keep[k]), y.filter((_, k) => keep[k])];
  };
  m.a.regions.forEach((r, i) => {
    const e = m.b!.regions[i]!;
    const [oa, ob] = pair(r.outer, e.outer);
    const holes = r.holes.map((h, k) => pair(h, e.holes[k]!));
    A.push({ outer: oa, holes: holes.map((h) => h[0]) });
    B.push({ outer: ob, holes: holes.map((h) => h[1]) });
  });
  return [A, B];
}

/** 2D 행렬로 단면을 옮긴다(거울이면 고리를 뒤집어 방향을 지킨다) */
export function transformProfile(p: Profile, m: M4): Profile {
  const det = m[0]! * m[5]! - m[1]! * m[4]!;
  const tr = (r: P2[]): P2[] => {
    const q = r.map((v) => {
      const w = transformPoint(m, [v[0], v[1], 0]);
      return [w[0], w[1]] as P2;
    });
    return det < 0 ? q.reverse() : q;
  };
  return {
    regions: p.regions.map((r) => ({ outer: tr(r.outer), holes: r.holes.map(tr) })),
    curves: p.curves.map((c) => {
      const q = c.map((v) => {
        const w = transformPoint(m, [v[0], v[1], 0]);
        return [w[0], w[1]] as P2;
      });
      return q;
    }),
    curveOnly: p.curveOnly,
  };
}

const pos = (v: number) => v > 0 && Number.isFinite(v);
const opt = (v: number) => (v > 0 && Number.isFinite(v) ? v : 0);

function parameterized(g: Geo, t: string, a: readonly StepValue[], id: ExpressId): Region[] | null {
  const n = (i: number) => numOf(a[i]);
  const bad = () => {
    g.warn('bad-profile', `${t} #${id}`);
    return null;
  };
  switch (t) {
    case 'IFCRECTANGLEPROFILEDEF': {
      const x = n(3), y = n(4);
      if (!pos(x) || !pos(y)) return bad();
      return [{ outer: rect(x, y), holes: [] }];
    }
    case 'IFCROUNDEDRECTANGLEPROFILEDEF': {
      const x = n(3), y = n(4), r = opt(n(5));
      if (!pos(x) || !pos(y)) return bad();
      return [{ outer: roundCorners(g, rect(x, y), [r, r, r, r]), holes: [] }];
    }
    case 'IFCRECTANGLEHOLLOWPROFILEDEF': {
      // (…, Position, XDim, YDim, WallThickness, InnerFilletRadius, OuterFilletRadius)
      const x = n(3), y = n(4), w = n(5), ri = opt(n(6)), ro = opt(n(7));
      if (!pos(x) || !pos(y) || !pos(w) || 2 * w >= Math.min(x, y)) return bad();
      const outer = roundCorners(g, rect(x, y), [ro, ro, ro, ro]);
      const inner = roundCorners(g, rect(x - 2 * w, y - 2 * w), [ri, ri, ri, ri]).reverse();
      return [{ outer, holes: [inner] }];
    }
    case 'IFCCIRCLEPROFILEDEF': {
      const r = n(3);
      if (!pos(r)) return bad();
      return [{ outer: ellipse(g, r, r), holes: [] }];
    }
    case 'IFCCIRCLEHOLLOWPROFILEDEF': {
      const r = n(3), w = n(4);
      if (!pos(r) || !pos(w) || w >= r) return bad();
      return [{ outer: ellipse(g, r, r), holes: [ellipse(g, r - w, r - w).reverse()] }];
    }
    case 'IFCELLIPSEPROFILEDEF': {
      const r1 = n(3), r2 = n(4);
      if (!pos(r1) || !pos(r2)) return bad();
      return [{ outer: ellipse(g, r1, r2), holes: [] }];
    }
    case 'IFCISHAPEPROFILEDEF': {
      // (…, Position, OverallWidth, OverallDepth, WebThickness, FlangeThickness, FilletRadius, [IFC4] FlangeEdgeRadius, FlangeSlope)
      const b = n(3), h = n(4), tw = n(5), tf = n(6), r = opt(n(7)), re = opt(n(8));
      if (!pos(b) || !pos(h) || !pos(tw) || !pos(tf) || tw >= b || 2 * tf >= h) return bad();
      return [{ outer: iShape(g, b, b, h, tw, tf, tf, r, r, re, re), holes: [] }];
    }
    case 'IFCASYMMETRICISHAPEPROFILEDEF': {
      // IFC2X3(IfcIShapeProfileDef 하위형): OverallWidth, OverallDepth, WebThickness, FlangeThickness, FlangeFilletRadius,
      //   TopFlangeWidth, TopFlangeThickness, TopFlangeFilletRadius, CentreOfGravityInY
      // IFC4: BottomFlangeWidth, OverallDepth, WebThickness, BottomFlangeThickness, BottomFlangeFilletRadius,
      //   TopFlangeWidth, TopFlangeThickness, TopFlangeFilletRadius — 여기까지 여덟 자리의 뜻이 같고, IFC4는 이어서
      //   BottomFlangeEdgeRadius, BottomFlangeSlope, TopFlangeEdgeRadius, TopFlangeSlope
      const bb = n(3), h = n(4), tw = n(5), tfb = n(6), rb = opt(n(7));
      const bt = pos(n(8)) ? n(8) : bb;
      const tft = pos(n(9)) ? n(9) : tfb;
      const rt = opt(n(10));
      if (!pos(bb) || !pos(h) || !pos(tw) || !pos(tfb) || tw >= Math.min(bb, bt) || tfb + tft >= h) return bad();
      const edges = g.schema !== 'IFC2X3';
      return [{ outer: iShape(g, bb, bt, h, tw, tfb, tft, rb, rt, edges ? opt(n(11)) : 0, edges ? opt(n(13)) : 0), holes: [] }];
    }
    case 'IFCLSHAPEPROFILEDEF': {
      // (…, Position, Depth, Width?, Thickness, FilletRadius, EdgeRadius, LegSlope[, IFC2X3: CentreOfGravityInX/Y])
      const h = n(3), b = pos(n(4)) ? n(4) : n(3), th = n(5), r = opt(n(6)), re = opt(n(7));
      if (!pos(h) || !pos(b) || !pos(th) || th >= Math.min(b, h)) return bad();
      const x0 = -b / 2, y0 = -h / 2;
      const pts: P2[] = [
        [x0, y0],
        [x0 + b, y0],
        [x0 + b, y0 + th],
        [x0 + th, y0 + th],
        [x0 + th, y0 + h],
        [x0, y0 + h],
      ];
      return [{ outer: roundCorners(g, pts, [0, 0, re, r, re, 0]), holes: [] }];
    }
    case 'IFCTSHAPEPROFILEDEF': {
      // (…, Position, Depth, FlangeWidth, WebThickness, FlangeThickness, FilletRadius, FlangeEdgeRadius, WebEdgeRadius, WebSlope, FlangeSlope[, CentreOfGravityInY])
      const h = n(3), b = n(4), tw = n(5), tf = n(6), r = opt(n(7)), rf = opt(n(8)), rw = opt(n(9));
      if (!pos(h) || !pos(b) || !pos(tw) || !pos(tf) || tw >= b || tf >= h) return bad();
      const pts: P2[] = [
        [-tw / 2, -h / 2],
        [tw / 2, -h / 2],
        [tw / 2, h / 2 - tf],
        [b / 2, h / 2 - tf],
        [b / 2, h / 2],
        [-b / 2, h / 2],
        [-b / 2, h / 2 - tf],
        [-tw / 2, h / 2 - tf],
      ];
      return [{ outer: roundCorners(g, pts, [rw, rw, r, rf, 0, 0, rf, r]), holes: [] }];
    }
    case 'IFCUSHAPEPROFILEDEF': {
      // (…, Position, Depth, FlangeWidth, WebThickness, FlangeThickness, FilletRadius, EdgeRadius, FlangeSlope[, CentreOfGravityInX])
      const h = n(3), b = n(4), tw = n(5), tf = n(6), r = opt(n(7)), re = opt(n(8));
      if (!pos(h) || !pos(b) || !pos(tw) || !pos(tf) || tw >= b || 2 * tf >= h) return bad();
      const x0 = -b / 2, y0 = -h / 2;
      const pts: P2[] = [
        [x0, y0],
        [x0 + b, y0],
        [x0 + b, y0 + tf],
        [x0 + tw, y0 + tf],
        [x0 + tw, y0 + h - tf],
        [x0 + b, y0 + h - tf],
        [x0 + b, y0 + h],
        [x0, y0 + h],
      ];
      return [{ outer: roundCorners(g, pts, [0, 0, re, r, r, re, 0, 0]), holes: [] }];
    }
    case 'IFCCSHAPEPROFILEDEF': {
      // (…, Position, Depth, Width, WallThickness, Girth, InternalFilletRadius[, CentreOfGravityInX]) — 립 달린 냉간 성형 C
      const h = n(3), b = n(4), w = n(5), gi = opt(n(6)), ri = opt(n(7));
      if (!pos(h) || !pos(b) || !pos(w) || 2 * w >= Math.min(b, h)) return bad();
      const x0 = -b / 2, y0 = -h / 2;
      const ro = ri > 0 ? ri + w : 0;
      const lip = Math.min(gi, h / 2);
      let pts: P2[];
      let radii: number[];
      if (lip > w) {
        pts = [
          [x0, y0],
          [x0 + b, y0],
          [x0 + b, y0 + lip],
          [x0 + b - w, y0 + lip],
          [x0 + b - w, y0 + w],
          [x0 + w, y0 + w],
          [x0 + w, y0 + h - w],
          [x0 + b - w, y0 + h - w],
          [x0 + b - w, y0 + h - lip],
          [x0 + b, y0 + h - lip],
          [x0 + b, y0 + h],
          [x0, y0 + h],
        ];
        radii = [ro, ro, 0, 0, ri, ri, ri, ri, 0, 0, ro, ro];
      } else {
        // 립이 없으면 얇은 ㄷ자
        pts = [
          [x0, y0],
          [x0 + b, y0],
          [x0 + b, y0 + w],
          [x0 + w, y0 + w],
          [x0 + w, y0 + h - w],
          [x0 + b, y0 + h - w],
          [x0 + b, y0 + h],
          [x0, y0 + h],
        ];
        radii = [ro, 0, 0, ri, ri, 0, 0, ro];
      }
      return [{ outer: roundCorners(g, pts, radii), holes: [] }];
    }
    case 'IFCZSHAPEPROFILEDEF': {
      // (…, Position, Depth, FlangeWidth, WebThickness, FlangeThickness, FilletRadius, EdgeRadius): 아래 날개는 −x, 위 날개는 +x
      const h = n(3), b = n(4), tw = n(5), tf = n(6), r = opt(n(7)), re = opt(n(8));
      if (!pos(h) || !pos(b) || !pos(tw) || !pos(tf) || tw >= b || 2 * tf >= h) return bad();
      const pts: P2[] = [
        [tw / 2 - b, -h / 2],
        [tw / 2, -h / 2],
        [tw / 2, h / 2 - tf],
        [b - tw / 2, h / 2 - tf],
        [b - tw / 2, h / 2],
        [-tw / 2, h / 2],
        [-tw / 2, -h / 2 + tf],
        [tw / 2 - b, -h / 2 + tf],
      ];
      return [{ outer: roundCorners(g, pts, [0, 0, r, re, 0, 0, r, re]), holes: [] }];
    }
    case 'IFCTRAPEZIUMPROFILEDEF': {
      // (…, Position, BottomXDim, TopXDim, YDim, TopXOffset): 윗변은 아랫변 왼쪽 끝에서 TopXOffset만큼 옮긴 곳에서 시작.
      // 원점은 아랫변 가운데가 아니라 범위 상자 가운데(IFC4 「in the center of the bounding box」) — 윗변이 아랫변 밖으로 나가면 다르다
      const bx = n(3), tx = n(4), y = n(5), off = numOf(a[6], 0);
      if (!pos(bx) || !pos(tx) || !pos(y)) return bad();
      const x0 = -(Math.min(0, off) + Math.max(bx, off + tx)) / 2;
      const pts: P2[] = [
        [x0, -y / 2],
        [x0 + bx, -y / 2],
        [x0 + off + tx, y / 2],
        [x0 + off, y / 2],
      ];
      return [{ outer: area2(pts) < 0 ? pts.reverse() : pts, holes: [] }];
    }
  }
  g.warn('unsupported-profile', t);
  return null;
}

function rect(x: number, y: number): P2[] {
  return [
    [-x / 2, -y / 2],
    [x / 2, -y / 2],
    [x / 2, y / 2],
    [-x / 2, y / 2],
  ];
}

function ellipse(g: Geo, a: number, b: number): P2[] {
  const n = Math.max(8, g.arcSegments(Math.max(a, b), 2 * Math.PI));
  const out: P2[] = [];
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n;
    out.push([a * Math.cos(t), b * Math.sin(t)]);
  }
  return out;
}

/** I형(아래·위 날개 따로): 아래 왼쪽부터 반시계 */
function iShape(g: Geo, bb: number, bt: number, h: number, tw: number, tfb: number, tft: number, rb: number, rt: number, reb: number, ret: number): P2[] {
  const y0 = -h / 2, y1 = h / 2;
  const pts: P2[] = [
    [-bb / 2, y0],
    [bb / 2, y0],
    [bb / 2, y0 + tfb],
    [tw / 2, y0 + tfb],
    [tw / 2, y1 - tft],
    [bt / 2, y1 - tft],
    [bt / 2, y1],
    [-bt / 2, y1],
    [-bt / 2, y1 - tft],
    [-tw / 2, y1 - tft],
    [-tw / 2, y0 + tfb],
    [-bb / 2, y0 + tfb],
  ];
  return roundCorners(g, pts, [0, 0, reb, rb, rt, ret, 0, 0, ret, rt, rb, reb]);
}

/**
 * 다각형 모서리를 반지름만큼 둥글린다(볼록·오목 모두). 접점 거리가 이웃 변보다 길면 반지름을 줄인다.
 */
export function roundCorners(g: Geo, pts: P2[], radii: number[]): P2[] {
  const n = pts.length;
  // 두 단면을 같은 나눔으로 만드는 중(taperedPair)이면 모깎기 없는 모서리도 같은 자리 점 여럿으로 낸다
  const matched = g.arcFull > 0;
  if (!matched && !radii.some((r) => r > 0)) return pts;
  const out: P2[] = [];
  // 반지름이 변의 절반이면(둥근 사각형의 반원 끝) 이웃한 두 호의 접점이 같은 점이다 — 하나만 남긴다
  const same = (p: P2, q: P2, size: number) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= 1e-9 * size;
  for (let i = 0; i < n; i++) {
    const P = pts[i]!;
    let r = radii[i] ?? 0;
    if (!(r > 0) && !matched) {
      out.push(P);
      continue;
    }
    const A = pts[(i - 1 + n) % n]!;
    const B = pts[(i + 1) % n]!;
    const la = Math.hypot(A[0] - P[0], A[1] - P[1]);
    const lb = Math.hypot(B[0] - P[0], B[1] - P[1]);
    if (!(la > 0) || !(lb > 0)) {
      out.push(P);
      continue;
    }
    const u: P2 = [(A[0] - P[0]) / la, (A[1] - P[1]) / la];
    const v: P2 = [(B[0] - P[0]) / lb, (B[1] - P[1]) / lb];
    const th = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
    if (th < 1e-6 || th > Math.PI - 1e-6) {
      out.push(P);
      continue;
    }
    if (!(r > 0)) {
      for (let k = g.arcSegments(0, Math.PI - th); k >= 0; k--) out.push(P);
      continue;
    }
    let t = r / Math.tan(th / 2);
    const tmax = Math.min(la, lb);
    if (t > tmax) {
      t = tmax;
      r = t * Math.tan(th / 2);
    }
    const bis: P2 = [u[0] + v[0], u[1] + v[1]];
    const bl = Math.hypot(bis[0], bis[1]);
    const dc = r / Math.sin(th / 2);
    const C: P2 = [P[0] + (bis[0] / bl) * dc, P[1] + (bis[1] / bl) * dc];
    const T1: P2 = [P[0] + u[0] * t, P[1] + u[1] * t];
    const T2: P2 = [P[0] + v[0] * t, P[1] + v[1] * t];
    const a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]);
    let d = Math.atan2(T2[1] - C[1], T2[0] - C[0]) - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d <= -Math.PI) d += 2 * Math.PI;
    const segs = Math.max(1, g.arcSegments(r, Math.abs(d)));
    if (matched || !out.length || !same(out[out.length - 1]!, T1, la)) out.push(T1);
    for (let k = 1; k < segs; k++) {
      const ang = a1 + (d * k) / segs;
      out.push([C[0] + r * Math.cos(ang), C[1] + r * Math.sin(ang)]);
    }
    out.push(T2);
  }
  if (!matched && out.length > 3 && same(out[0]!, out[out.length - 1]!, Math.hypot(pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1]))) out.pop();
  return out;
}

/** 열린 꺾은선을 양쪽으로 h씩 띄운 닫힌 고리(맞대기 이음) */
function thickenPolyline(pts: P2[], h: number): P2[] | null {
  const P = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]) > 0);
  if (P.length < 2) return null;
  const off = (d: number): P2[] => {
    const out: P2[] = [];
    for (let i = 0; i < P.length; i++) {
      const nrm = (k: number): P2 => {
        const a = P[k]!, b = P[k + 1]!;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      };
      const n0 = i > 0 ? nrm(i - 1) : null;
      const n1 = i < P.length - 1 ? nrm(i) : null;
      let m: P2;
      if (n0 && n1) {
        const sx = n0[0] + n1[0], sy = n0[1] + n1[1];
        const c = sx * n1[0] + sy * n1[1] || 1;
        m = [sx / c, sy / c];
      } else m = (n0 ?? n1)!;
      out.push([P[i]![0] + m[0] * d, P[i]![1] + m[1] * d]);
    }
    return out;
  };
  const ring = [...off(-h), ...off(h).reverse()];
  return area2(ring) < 0 ? ring.reverse() : ring;
}
