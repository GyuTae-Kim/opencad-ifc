/**
 * 격자(IfcGrid)의 축선 → 장면 좌표의 꺾은선과 축 이름(37차).
 *
 * 근거: buildingSMART IFC4 ADD2 TC1 「IfcGrid」(축은 격자 자신의 좌표계 XY 평면에 있는 2차원 곡선, UAxes·VAxes는 있어야 하고 WAxes는 선택)와
 * 「IfcGridAxis」(AxisTag는 선택, 곧은 축은 IfcLine이 가장 흔하고 방사형 격자는 IfcCircle, 띄운 축은 IfcOffsetCurve2D — SameSense는 방향만 뒤집는다).
 * 자리는 형상과 같은 셈이다: 맥락의 WorldCoordinateSystem × ObjectPlacement × 길이 단위 − 장면 이동.
 */
import type { EntityStore, ExpressId, GridLines } from '../../contracts';
import { identity, mul, transformPoint } from '../../kernel/math';
import { contextWcs, modelContext } from './context';
import { curvePoints } from './curves';
import { worldMatrix } from './objectplacement';
import { toScene } from './placement';
import { argsOf, attrNamed, dirOf, Geo, type GeomOptions, newCaches, numOf, type P2, refOf, refsOf, textOf } from './util';

/** 끝없는 축(IfcLine)을 다른 축과 만나는 자리 밖으로 더 긋는 길이(m) */
const REACH = 1;
/** 원·호 한 바퀴의 토막 수: 반지름 50 m에서 현 높이 0.5 mm(화면 그물의 64토막이면 6 cm라 격자에 놓은 기둥이 축선에서 벗어나 보인다) */
const ARC = 720;

interface Axis {
  tag: string;
  /** 격자 좌표계(파일 단위)의 점 */
  pts: P2[];
  /** 끝없는 직선이면 단위 방향 */
  dir?: P2;
}

/** 직선 a(점 o, 방향 d)가 토막 p–q를(끝없는 축이면 그 연장을) 만나는 자리의 a 위 거리. 나란하거나 토막 밖이면 null */
function meet(o: P2, d: P2, p: P2, q: P2, endless: boolean): number | null {
  const e: P2 = [q[0] - p[0], q[1] - p[1]];
  const den = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(den) <= 1e-6 * Math.hypot(...e)) return null;
  const w: P2 = [p[0] - o[0], p[1] - o[1]];
  const u = (w[0] * d[1] - w[1] * d[0]) / den;
  if (!endless && (u < -1e-9 || u > 1 + 1e-9)) return null;
  return (w[0] * e[1] - w[1] * e[0]) / den;
}

/** 끝없는 축을 다른 축들과 만나는 범위 + REACH로 자른다. 만나는 축이 없으면 IfcVector에 적힌 길이만큼 */
function trim(axis: Axis, others: readonly Axis[], reach: number): P2[] {
  const [o, end] = axis.pts as [P2, P2];
  const d = axis.dir!;
  let lo = Infinity;
  let hi = -Infinity;
  for (const b of others)
    for (let i = 0; i + 1 < b.pts.length; i++) {
      const t = meet(o, d, b.pts[i]!, b.pts[i + 1]!, !!b.dir);
      if (t === null) continue;
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
  if (lo > hi) return [o, end];
  return [lo - reach, hi + reach].map((t): P2 => [o[0] + d[0] * t, o[1] + d[1] * t]);
}

function readAxis(g: Geo, id: ExpressId): Axis | null {
  const a = argsOf(g.store, id);
  const curve = refOf(a[1]);
  const tag = textOf(a[0]).trim();
  if (g.store.typeName(curve) === 'IFCLINE') {
    // IfcLine(Pnt, Dir), Dir = IfcVector(Orientation, Magnitude)
    const c = argsOf(g.store, curve);
    const v = argsOf(g.store, refOf(c[1]));
    const d = dirOf(g.store, refOf(v[0]));
    const [x = NaN, y = NaN] = (argsOf(g.store, refOf(c[0]))[0] as unknown[] | undefined)?.map((n) => numOf(n as never)) ?? [];
    const l = d ? Math.hypot(d[0], d[1]) : 0;
    if (!d || !(l > 0) || !Number.isFinite(x + y)) return null;
    const dir: P2 = [d[0] / l, d[1] / l];
    const long = Math.abs(numOf(v[1], 0)) || REACH / g.opts.lengthToMetre;
    return { tag, dir, pts: [[x, y], [x + dir[0] * long, y + dir[1] * long]] };
  }
  const pts = curvePoints(g, curve);
  return pts && { tag, pts: pts.map((p): P2 => [p[0], p[1]]) };
}

/** 모형의 격자들(축선이 하나도 없으면 빈 목록). opts는 형상과 같은 것 */
export function gridLines(store: EntityStore, opts: GeomOptions): GridLines[] {
  const ids = [...store.idsOf('IFCGRID', true)];
  if (!ids.length) return [];
  const g = new Geo(store, opts, newCaches());
  g.arcFull = ARC;
  const wcs = contextWcs(store, modelContext(store)) ?? identity();
  const out: GridLines[] = [];
  for (const id of ids) {
    // 같은 축을 두 목록에 적은 파일도 한 번만 그린다
    const lists = (['UAxes', 'VAxes', 'WAxes'] as const).map((name, i) => refsOf(attrNamed(store, id, name, 7 + i)));
    const axes = [...new Set(lists.flat())].flatMap((x) => readAxis(g, x) ?? []);
    if (!axes.length) continue;
    const m = toScene(mul(wcs, worldMatrix(store, refOf(attrNamed(store, id, 'ObjectPlacement', 5)))), opts.lengthToMetre, opts.shift);
    out.push({
      id,
      axes: axes.map((a) => ({
        tag: a.tag,
        points: (a.dir ? trim(a, axes, REACH / opts.lengthToMetre) : a.pts).flatMap((p) => transformPoint(m, [p[0], p[1], 0])),
      })),
    });
  }
  return out;
}
