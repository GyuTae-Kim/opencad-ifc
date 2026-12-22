/**
 * 빼는 쪽 입체를 볼록 영역(평면 묶음)들의 합집합으로 바꾼다.
 * - IfcHalfSpaceSolid·IfcBoxedHalfSpace: 평면 하나. AgreementFlag가 참이면 재료는 평면 법선 반대쪽(IFC 규정).
 * - IfcPolygonalBoundedHalfSpace: 반공간 ∩ 경계 다각형을 Position z축으로 무한히 민 기둥. 오목한 경계는 볼록 조각으로 나눈다.
 *   결정(2026-12-22 — 원칙: 자르는 자리를 잃지 않는 쪽): 기둥은 z축 양쪽으로 민다. IFC4 글은 「into the direction of the positive
 *   Z axis」지만, 경계를 재료 안쪽 높이에 놓고 양쪽으로 밀리는 것을 바라는 파일이 있고(buildingSMART 포럼 4227 — 답이 나지 않은
 *   물음) 한쪽으로만 밀면 그런 벽이 잘리지 않은 채 남는다. 경계를 재료 밖에 놓고 재료 쪽으로 미는 파일은 두 읽기의 결과가 같다.
 * - 돌출 입체: 단면을 볼록 조각으로 나눈 기둥들(구멍 있는 단면은 못 나눈다 → null).
 * - 그 밖의 입체: 그물이 볼록이면 그 평면들, 아니면 null(부르는 쪽이 「부분」으로 물러난다).
 */
import type { ExpressId } from '../../../contracts';
import { cross, mul, normalize, type M4, type V3 } from '../../../kernel/math';
import { curveLoop2D } from '../curves';
import type { PrismInfo } from '../extrude';
import type { TriMesh } from '../mesh';
import { placementMatrix } from '../placement';
import { area2, argsOf, boolOf, type Geo, type P2, refOf } from '../util';
import { convexPartition, convexPlanes, type Plane, transformPlane } from './clip';

/** IfcPlane → (단위 법선, 평면 위 점의 c = n·o) */
function planeOf(g: Geo, id: ExpressId): Plane | null {
  if (g.store.typeName(id) !== 'IFCPLANE') {
    g.warn('unsupported-halfspace-surface', g.store.typeName(id));
    return null;
  }
  const m = placementMatrix(g.store, refOf(argsOf(g.store, id)[0]));
  const n: V3 = normalize([m[8]!, m[9]!, m[10]!]);
  return { n, c: n[0] * m[12]! + n[1] * m[13]! + n[2] * m[14]! };
}

export function isHalfSpace(t: string): boolean {
  return t === 'IFCHALFSPACESOLID' || t === 'IFCBOXEDHALFSPACE' || t === 'IFCPOLYGONALBOUNDEDHALFSPACE';
}

/** 반공간 입체의 재료 영역(볼록 영역 목록 — 합집합) */
export function halfSpaceRegions(g: Geo, id: ExpressId): Plane[][] | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  const base = planeOf(g, refOf(a[0]));
  if (!base) return null;
  // 재료 쪽이 「안」(n·x ≤ c)이 되게
  const hp: Plane = boolOf(a[1], true) ? base : { n: [-base.n[0], -base.n[1], -base.n[2]], c: -base.c };
  if (t !== 'IFCPOLYGONALBOUNDEDHALFSPACE') return [[hp]];
  // (BaseSurface, AgreementFlag, Position, PolygonalBoundary)
  const pm = placementMatrix(s, refOf(a[2]));
  let ring = curveLoop2D(g, refOf(a[3]));
  if (!ring) {
    g.warn('bad-halfspace-boundary', `#${id}`);
    return null;
  }
  if (area2(ring) < 0) ring = ring.slice().reverse();
  return convexPartition(ring).map((part) => [hp, ...sidePlanes(part).map((p) => transformPlane(p, pm))]);
}

/** 반시계 볼록 다각형의 옆 평면(z축 기둥, 바깥 법선) */
function sidePlanes(poly: P2[]): Plane[] {
  const out: Plane[] = [];
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k]!, b = poly[(k + 1) % poly.length]!;
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const l = Math.hypot(ex, ey);
    if (!(l > 0)) continue;
    const n: V3 = [ey / l, -ex / l, 0];
    out.push({ n, c: n[0] * a[0] + n[1] * a[1] });
  }
  return out;
}

/** 돌출 입체의 볼록 기둥 영역들(Position·바깥 행렬 m 적용). 구멍 있는 단면이면 null */
export function prismRegions(p: PrismInfo, outer: M4 | null): Plane[][] | null {
  const M = outer ? mul(outer, p.m) : p.m;
  const d = p.dir;
  const up = d[2] >= 0 ? 1 : -1;
  const regions: Plane[][] = [];
  for (const r of p.regions) {
    if (r.holes.length) return null;
    for (const part of convexPartition(r.outer)) {
      const planes: Plane[] = [];
      for (let k = 0; k < part.length; k++) {
        const a = part[k]!, b = part[(k + 1) % part.length]!;
        let n = normalize(cross([b[0] - a[0], b[1] - a[1], 0], d));
        if (up < 0) n = [-n[0], -n[1], -n[2]];
        if (!(n[0] || n[1] || n[2])) continue;
        planes.push({ n, c: n[0] * a[0] + n[1] * a[1] });
      }
      planes.push({ n: [0, 0, -up], c: 0 });
      planes.push({ n: [0, 0, up], c: up * d[2] });
      regions.push(planes.map((pl) => transformPlane(pl, M)));
    }
  }
  return regions;
}

/** 입체 조각들 → 볼록 영역들. 하나라도 못 바꾸면 null */
export function solidRegions(parts: { mesh: TriMesh; prism?: PrismInfo | null }[], outer: M4 | null, eps: number): Plane[][] | null {
  const out: Plane[][] = [];
  for (const part of parts) {
    if (part.prism) {
      const r = prismRegions(part.prism, outer);
      if (r) {
        out.push(...r);
        continue;
      }
    }
    const planes = convexPlanes(part.mesh, eps);
    if (!planes) return null;
    out.push(outer ? planes.map((p) => transformPlane(p, outer)) : planes);
  }
  return out;
}
