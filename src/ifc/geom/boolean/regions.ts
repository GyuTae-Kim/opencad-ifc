/**
 * 빼는 쪽 입체를 자르기 영역(clip.ts CutRegion — 볼록 껍질에서 남길 볼록 덩이를 뺀 것)들의 합집합으로 바꾼다.
 * - IfcHalfSpaceSolid·IfcBoxedHalfSpace: 평면 하나. AgreementFlag가 참이면 재료는 평면 법선 반대쪽(IFC 규정).
 * - IfcPolygonalBoundedHalfSpace: 반공간 ∩ 경계 다각형을 Position z축으로 무한히 민 기둥. 오목한 경계는 돌출의 단면과 같다.
 *   결정(2026-12-22 — 원칙: 자르는 자리를 잃지 않는 쪽): 기둥은 z축 양쪽으로 민다. IFC4 글은 「into the direction of the positive
 *   Z axis」지만, 경계를 재료 안쪽 높이에 놓고 양쪽으로 밀리는 것을 바라는 파일이 있고(buildingSMART 포럼 4227 — 답이 나지 않은
 *   물음) 한쪽으로만 밀면 그런 벽이 잘리지 않은 채 남는다. 경계를 재료 밖에 놓고 재료 쪽으로 미는 파일은 두 읽기의 결과가 같다.
 * - 돌출 입체: 단면마다 영역 하나. 단면의 볼록 껍질이 껍질이고, 오목한 데와 구멍(각관·원관의 속)이 남길 덩이다.
 * - 그 밖의 입체: 그물이 볼록이면 그 평면들, 아니면 null(부르는 쪽이 「부분」으로 물러난다).
 */
import type { ExpressId } from '../../../contracts';
import { cross, mul, normalize, type M4, type V3 } from '../../../kernel/math';
import { curveLoop2D } from '../curves';
import type { PrismInfo } from '../extrude';
import type { TriMesh } from '../mesh';
import { placementMatrix } from '../placement';
import { area2, argsOf, boolOf, farEps, type Geo, type P2, refOf } from '../util';
import { convexPartition, convexPlanes, convexRegion, type CutRegion, type Plane, transformPlane } from './clip';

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

/** 반공간 입체의 재료 영역(빼는 쪽). outside면 뒤집어 재료 바깥 — 그것을 빼면 재료 안쪽만 남는다(교집합) */
export function halfSpaceRegion(g: Geo, id: ExpressId, outside = false): CutRegion | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  const base = planeOf(g, refOf(a[0]));
  if (!base) return null;
  // 재료 쪽이 「안」(n·x ≤ c)이 되게
  const hp: Plane = boolOf(a[1], true) ? base : { n: [-base.n[0], -base.n[1], -base.n[2]], c: -base.c };
  if (t !== 'IFCPOLYGONALBOUNDEDHALFSPACE') return outside ? { planes: [hp], shell: [], keep: [[0]] } : convexRegion([hp]);
  // (BaseSurface, AgreementFlag, Position, PolygonalBoundary)
  const pm = placementMatrix(s, refOf(a[2]));
  let ring = curveLoop2D(g, refOf(a[3]));
  if (!ring) {
    g.warn('bad-halfspace-boundary', `#${id}`);
    return null;
  }
  if (area2(ring) < 0) ring = ring.slice().reverse();
  return prismRegion(ring, [], g.eps, (a, b) => transformPlane(sidePlane(a, b, [0, 0, 1]), pm), [hp], outside);
}

/** 반시계 고리의 변 a→b를 d(위쪽)로 민 옆 평면(바깥 법선) */
function sidePlane(a: P2, b: P2, d: V3): Plane {
  const n = normalize(cross([b[0] - a[0], b[1] - a[1], 0], d));
  return { n, c: n[0] * a[0] + n[1] * a[1] };
}

/**
 * 단면(바깥 반시계 고리와 구멍들)의 기둥 영역. 껍질은 바깥 고리의 볼록 껍질, 덩이는 껍질과 고리 사이의 오목한 데와 구멍을 볼록 조각으로 나눈 것.
 * 한 직선에 놓인 변(두 조각이 나누는 변, 껍질의 변에 붙은 오목한 데의 변, 가운데에 점이 있는 변)은 평면 하나를 함께 쓴다 —
 * clip.ts가 같은 평면 번호로 맞닿은 자리를 잇고, 한 덩이에 같은 평면이 둘이면 뚜껑도 둘이 된다.
 * plane은 변의 옆 평면, ends는 기둥의 끝(모두 바깥 행렬까지 적용한 것).
 * outside면 기둥의 바깥 전체: 껍질 없이 기둥을 볼록 조각으로 나눈 것이 남길 덩이다(32차 — 구멍은 받지 않는다).
 */
function prismRegion(outer: P2[], holes: P2[][], eps0: number, plane: (a: P2, b: P2) => Plane, ends: Plane[], outside = false): CutRegion {
  const eps = farEps(eps0, outer.flat());
  const planes = ends.slice();
  const caps = ends.map((_, i) => i);
  const lines: [P2, P2][] = [];
  const add = (a: P2, b: P2): number => {
    for (let i = 0; i < lines.length; i++) {
      const [p, q] = lines[i]!;
      if (offLine(p, q, a) <= eps && offLine(p, q, b) <= eps) return (q[0] - p[0]) * (b[0] - a[0]) + (q[1] - p[1]) * (b[1] - a[1]) > 0 ? ends.length + i : ~(ends.length + i);
    }
    lines.push([a, b]);
    return planes.push(plane(a, b)) - 1;
  };
  /** 볼록 고리의 변들 + 기둥 끝 */
  const refs = (ring: P2[]) => [...new Set(ring.map((a, k) => add(a, ring[(k + 1) % ring.length]!))), ...caps];
  const parts = (poly: P2[]) => convexPartition(poly).map((part) => refs(part.map((v) => poly[v]!)));
  if (outside) return { planes, shell: [], keep: parts(outer) };
  const hull = hullOf(outer, eps);
  const shell = refs(hull.map((i) => outer[i]!));
  /** 남길 다각형들(반시계) */
  const spare: P2[][] = holes.filter((h) => h.length >= 3).map((h) => (area2(h) < 0 ? h.slice().reverse() : h));
  hull.forEach((i, k) => {
    const j = hull[(k + 1) % hull.length]!;
    const line = [outer[i]!];
    for (let x = i; x !== j; ) line.push(outer[(x = (x + 1) % outer.length)]!);
    // 껍질의 변 위에 놓인 점에서 끊어 오목한 데마다 하나씩
    for (let s = 0, e = 1; e < line.length; e++) {
      if (offLine(outer[i]!, outer[j]!, line[e]!) > eps) continue;
      if (e - s > 1) spare.push([line[s]!, line[e]!, ...line.slice(s + 1, e).reverse()]);
      s = e;
    }
  });
  return { planes, shell, keep: spare.flatMap(parts) };
}

/** 점 p가 직선 a→b에서 떨어진 거리 */
function offLine(a: P2, b: P2, p: P2): number {
  return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
}

/** 반시계 고리의 볼록 껍질 꼭짓점 번호(고리 차례). 껍질의 변에서 eps 안에 놓인 점은 뺀다 */
function hullOf(ring: P2[], eps: number): number[] {
  const order = ring.map((_, i) => i).sort((i, j) => ring[i]![0] - ring[j]![0] || ring[i]![1] - ring[j]![1]);
  const chain = (ids: number[]) => {
    const out: number[] = [];
    for (const i of ids) {
      while (out.length > 1) {
        const a = ring[out[out.length - 2]!]!, b = ring[out[out.length - 1]!]!, c = ring[i]!;
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > eps * Math.hypot(c[0] - a[0], c[1] - a[1])) break;
        out.pop();
      }
      out.push(i);
    }
    return out.slice(0, -1);
  };
  return [...chain(order), ...chain(order.reverse())].sort((i, j) => i - j);
}

/** 돌출 입체의 기둥 영역들(Position·바깥 행렬 m 적용) */
function prismRegions(p: PrismInfo, outer: M4 | null, eps: number): CutRegion[] {
  const M = outer ? mul(outer, p.m) : p.m;
  const up = p.dir[2] >= 0 ? 1 : -1;
  const d: V3 = [p.dir[0] * up, p.dir[1] * up, p.dir[2] * up];
  const ends: Plane[] = [
    { n: [0, 0, -up], c: 0 },
    { n: [0, 0, up], c: up * p.dir[2] },
  ];
  return p.regions.map((r) => prismRegion(r.outer, r.holes, eps, (a, b) => transformPlane(sidePlane(a, b, d), M), ends.map((e) => transformPlane(e, M))));
}

/** 입체 조각들 → 자르기 영역들. 하나라도 못 바꾸면 null */
export function solidRegions(parts: { mesh: TriMesh; prism?: PrismInfo | null }[], outer: M4 | null, eps: number): CutRegion[] | null {
  const out: CutRegion[] = [];
  for (const part of parts) {
    if (part.prism) {
      out.push(...prismRegions(part.prism, outer, eps));
      continue;
    }
    const planes = convexPlanes(part.mesh, eps);
    if (!planes) return null;
    out.push(convexRegion(outer ? planes.map((p) => transformPlane(p, outer)) : planes));
  }
  return out;
}
