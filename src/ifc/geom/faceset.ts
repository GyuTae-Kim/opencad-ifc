/**
 * 테셀레이션 면 모임(IFC4·IFC4X3): IfcTriangulatedFaceSet, IfcPolygonalFaceSet(IfcIndexedPolygonalFace(+WithVoids)).
 * 좌표는 IfcCartesianPointList3D, 번호는 1부터. PnIndex가 있으면 번호 → PnIndex → 점 목록 순서로 따라간다.
 * 파일의 Normals·Closed 값은 믿지 않는다(법선은 꺾임 각으로 다시 구하고, 닫힘은 그물로 판정).
 * IfcIndexedColourMap이 붙었으면 면 차례대로 삼각형마다 색을 단다(TriMesh.tint).
 *
 * 인자: IfcTriangulatedFaceSet(Coordinates, Normals, Closed, CoordIndex, PnIndex) — IFC4 첫 판은 다섯째가 NormalIndex(목록의 목록)라
 * 숫자 목록일 때만 PnIndex로 본다. IFC4X3은 Closed가 Normals 앞으로 갔지만 CoordIndex·PnIndex의 자리는 같다. IfcPolygonalFaceSet(Coordinates, Closed, Faces, PnIndex).
 */
import type { ExpressId, Rgba } from '../../contracts';
import type { V3 } from '../../kernel/math';
import { triangulateFace } from './brep';
import { pointList } from './curves';
import { finishMesh, flipMesh, isWatertight, signedVolume, type TriMesh } from './mesh';
import { faceSoup, resewn } from './seams';
import { faceColours } from './styles';
import { argsOf, type Geo, listOf, numOf, numsOf, refOf, refsOf } from './util';

function pnIndex(v: Parameters<typeof listOf>[0]): number[] | null {
  const l = listOf(v);
  if (!l.length || Array.isArray(l[0])) return null;
  return l.map((x) => numOf(x));
}

function resolver(coords: V3[], pn: number[] | null, warn: () => void): (i: number) => number {
  return (i: number) => {
    let k = Math.round(i);
    if (pn) k = Math.round(pn[k - 1] ?? NaN);
    if (!(k >= 1 && k <= coords.length)) {
      warn();
      return -1;
    }
    return k - 1;
  };
}

export function triangulatedFaceSet(g: Geo, id: ExpressId): TriMesh | null {
  const a = argsOf(g.store, id);
  const coords = pointList(g, refOf(a[0]));
  const pn = pnIndex(a[4]);
  let bad = false;
  const at = resolver(coords, pn, () => (bad = true));
  const P: number[] = [];
  for (const c of coords) P.push(c[0], c[1], c[2]);
  const I: number[] = [];
  const colour = faceColours(g.store, id);
  const tint: (Rgba | null)[] = [];
  for (const [face, row] of listOf(a[3]).entries()) {
    const t = numsOf(row);
    if (t.length < 3) continue;
    const x = at(t[0]!), y = at(t[1]!), z = at(t[2]!);
    if (x < 0 || y < 0 || z < 0) continue;
    I.push(x, y, z);
    if (colour) tint.push(colour(face));
  }
  if (bad) g.warn('bad-index', `#${id}`);
  if (!I.length) return null;
  return outward(finishMesh({ p: P, i: I }, undefined, colour ? tint : undefined));
}

export function polygonalFaceSet(g: Geo, id: ExpressId): TriMesh | null {
  const s = g.store;
  const a = argsOf(s, id);
  const coords = pointList(g, refOf(a[0]));
  const pn = pnIndex(a[3]);
  let bad = false;
  const at = resolver(coords, pn, () => (bad = true));
  const ring = (v: Parameters<typeof listOf>[0]): V3[] => {
    const out: V3[] = [];
    for (const i of numsOf(v)) {
      const k = at(i);
      if (k >= 0) out.push(coords[k]!);
    }
    return out;
  };
  const soup = faceSoup();
  const colour = faceColours(s, id);
  const tint: (Rgba | null)[] = [];
  for (const [face, f] of refsOf(a[2]).entries()) {
    // IfcIndexedPolygonalFace(CoordIndex) · IfcIndexedPolygonalFaceWithVoids(CoordIndex, InnerCoordIndices)
    const fa = argsOf(s, f);
    const loops = [ring(fa[0])];
    if (s.typeName(f) === 'IFCINDEXEDPOLYGONALFACEWITHVOIDS') for (const h of listOf(fa[1])) loops.push(ring(h));
    const ok = loops.filter((l) => l.length >= 3);
    if (!ok.length || loops[0]!.length < 3) continue;
    triangulateFace(ok, 0, soup);
    if (colour) for (const c = colour(face); tint.length < soup.indices.length / 3; ) tint.push(c);
  }
  if (bad) g.warn('bad-index', `#${id}`);
  if (!soup.indices.length) return null;
  const mesh = finishMesh({ p: soup.positions, i: soup.indices }, undefined, colour ? tint : undefined);
  if (soup.slim.length && !isWatertight(mesh.p, mesh.i)) {
    const again = resewn(soup);
    const m = finishMesh({ p: again.soup.positions, i: again.soup.indices }, undefined, colour ? again.each(tint) : undefined);
    if (isWatertight(m.p, m.i)) return outward(m);
  }
  return outward(mesh);
}

/** 닫힌 면 모임은 면이 바깥을 본다(IfcTriangulatedFaceSet.Closed). 모두 안쪽으로 적은 파일은 뒤집는다 — 닫힌 그물은 바깥 면만 그린다 */
function outward(m: TriMesh): TriMesh {
  if (signedVolume(m) < 0 && isWatertight(m.p, m.i)) flipMesh(m);
  return m;
}
