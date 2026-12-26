/**
 * 면 모임 입체: IfcFacetedBrep(+WithVoids), IfcClosedShell·IfcOpenShell, IfcFace(IfcFaceOuterBound·IfcFaceBound — Orientation),
 * IfcPolyLoop. 면은 바깥 고리의 뉴얼 법선 평면에 투영해 구멍과 함께 삼각화한다(kernel tessellatePlanarLoops).
 * 닫힌 껍질은 kernel orientFaces로 이웃 면 방향을 맞추고, 바깥 껍질은 부피가 양수, 빈 곳(Voids)은 음수가 되게 뒤집는다.
 */
import type { ExpressId } from '../../contracts';
import { orientFaces } from '../../kernel/analysis';
import type { V3 } from '../../kernel/math';
import type { MeshOut } from '../../kernel/tessellate';
import { surfaceFaceInto } from './advanced';
import { finishMesh, flipMesh, isWatertight, signedVolume, type TriMesh } from './mesh';
import { type FaceSoup, faceSoup, planarInto, resewn } from './seams';
import { argsOf, boolOf, type Geo, pointOf, refOf, refsOf } from './util';

/** 면의 고리들(방향 적용)과 바깥 고리 번호. 읽을 수 없으면 null */
export function faceLoops(g: Geo, face: ExpressId): { loops: V3[][]; outer: number } | null {
  const s = g.store;
  const loops: V3[][] = [];
  let outer = -1;
  // IfcFace(Bounds) · IfcFaceSurface(Bounds, FaceSurface, SameSense) — 경계는 첫 인자
  for (const b of refsOf(argsOf(s, face)[0])) {
    const bt = s.typeName(b);
    const ba = argsOf(s, b);
    // IfcFaceBound(Bound, Orientation)
    const loop = refOf(ba[0]);
    if (s.typeName(loop) !== 'IFCPOLYLOOP') {
      g.warn('unsupported-loop', s.typeName(loop));
      continue;
    }
    const pts: V3[] = [];
    for (const r of refsOf(argsOf(s, loop)[0])) {
      const p = pointOf(s, r);
      if (!p) continue;
      const q = pts[pts.length - 1];
      if (q && q[0] === p[0] && q[1] === p[1] && q[2] === p[2]) continue;
      pts.push(p);
    }
    while (pts.length > 1) {
      const p = pts[0]!, q = pts[pts.length - 1]!;
      if (p[0] === q[0] && p[1] === q[1] && p[2] === q[2]) pts.pop();
      else break;
    }
    if (pts.length < 3) continue;
    if (!boolOf(ba[1], true)) pts.reverse();
    if (bt === 'IFCFACEOUTERBOUND' && outer < 0) outer = loops.length;
    loops.push(pts);
  }
  if (!loops.length) return null;
  return { loops, outer: outer < 0 ? 0 : outer };
}

/** 평면 면 하나를 out에 삼각화(위치·삼각형만 — 법선은 나중에 꺾임 각으로). 삼각형 수 */
export function triangulateFace(loops: V3[][], outer: number, out: FaceSoup): number {
  if (loops.length === 1 && loops[0]!.length === 3) {
    const base = out.positions.length / 3;
    for (const p of loops[0]!) out.positions.push(p[0], p[1], p[2]);
    out.indices.push(base, base + 1, base + 2);
    return 1;
  }
  return planarInto(loops, outer, out);
}

/** 면 목록 → 위치·삼각형(면별 삼각형 범위 faceTri) */
export function facesToSoup(g: Geo, faces: ExpressId[]): { soup: FaceSoup; faceTri: number[] } {
  const soup = faceSoup();
  const faceTri: number[] = [0];
  for (const f of faces) {
    const t = g.store.typeName(f);
    if (t === 'IFCADVANCEDFACE' || t === 'IFCFACESURFACE' || hasEdgeLoop(g, f)) {
      if (!surfaceFaceInto(g, f, soup)) g.warn('bad-face', `#${f}`);
    } else {
      const fl = faceLoops(g, f);
      if (fl) triangulateFace(fl.loops, fl.outer, soup);
      else g.warn('bad-face', `#${f}`);
    }
    faceTri.push(soup.indices.length / 3);
  }
  return { soup, faceTri };
}

function hasEdgeLoop(g: Geo, face: ExpressId): boolean {
  for (const b of refsOf(argsOf(g.store, face)[0])) if (g.store.typeName(refOf(argsOf(g.store, b)[0])) === 'IFCEDGELOOP') return true;
  return false;
}

/** 껍질(IfcClosedShell·IfcOpenShell(CfsFaces) — IfcConnectedFaceSet 꼴) 하나 → 그물. outward: 바깥 껍질이면 1, 빈 곳이면 −1, 열린 껍질이면 0 */
export function shellMesh(g: Geo, shell: ExpressId, outward: 1 | -1 | 0): TriMesh | null {
  const faces = refsOf(argsOf(g.store, shell)[0]);
  const { soup, faceTri } = facesToSoup(g, faces);
  if (!soup.indices.length) return null;
  let mesh = shellOf(soup, faceTri, outward !== 0);
  // 닫힌 껍질인데 점을 빼고 나눈 면 때문에 벌어졌으면 그 면들만 다시 나눈다(102차)
  if (outward !== 0 && soup.slim.length && !isWatertight(mesh.p, mesh.i)) {
    const again = resewn(soup);
    const m = shellOf(again.soup, again.bound(faceTri), true);
    if (isWatertight(m.p, m.i)) mesh = m;
  }
  if (outward !== 0) {
    const v = signedVolume(mesh);
    if ((outward > 0 && v < 0) || (outward < 0 && v > 0)) flipMesh(mesh);
  }
  return mesh;
}

/** 면들의 방향을 맞춰(turn) 이은 그물 */
function shellOf({ positions, indices }: MeshOut, faceTri: number[], turn: boolean): TriMesh {
  if (turn) {
    try {
      const flips = orientFaces(Float32Array.from(positions), indices, faceTri);
      if (flips)
        for (let f = 0; f + 1 < faceTri.length; f++)
          if (flips[f])
            for (let t = faceTri[f]!; t < faceTri[f + 1]!; t++) {
              const k = t * 3;
              const x = indices[k + 1]!;
              indices[k + 1] = indices[k + 2]!;
              indices[k + 2] = x;
            }
    } catch {
      /* 맞출 수 없으면 그대로 */
    }
  }
  return finishMesh({ p: positions, i: indices });
}

export function facetedBrep(g: Geo, id: ExpressId): TriMesh | null {
  const s = g.store;
  const a = argsOf(s, id);
  // IfcFacetedBrep(Outer) · IfcFacetedBrepWithVoids(Outer, Voids)
  const outer = shellMesh(g, refOf(a[0]), 1);
  if (!outer) {
    g.warn('bad-brep', `#${id}`);
    return null;
  }
  if (s.typeName(id) === 'IFCFACETEDBREPWITHVOIDS' || s.typeName(id) === 'IFCADVANCEDBREPWITHVOIDS')
    for (const v of refsOf(a[1])) {
      const vm = shellMesh(g, v, -1);
      if (vm) outer.append(vm);
    }
  return outer;
}

/** 표현 항목으로 바로 쓴 껍질(IfcClosedShell·IfcOpenShell — IFC4 IfcShell은 표현 항목이기도 하다) */
export function shellItem(g: Geo, id: ExpressId): TriMesh | null {
  return shellMesh(g, id, g.store.typeName(id) === 'IFCCLOSEDSHELL' ? 1 : 0);
}

