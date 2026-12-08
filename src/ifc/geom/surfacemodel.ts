/**
 * 면 모형(열린 그물 — closed는 늘 false): IfcFaceBasedSurfaceModel(FbsmFaces: IfcConnectedFaceSet들),
 * IfcShellBasedSurfaceModel(SbsmBoundary: IfcOpenShell·IfcClosedShell들). 면 방향은 파일 그대로 둔다.
 */
import type { ExpressId } from '../../contracts';
import { shellMesh } from './brep';
import { TriMesh } from './mesh';
import { argsOf, type Geo, refsOf } from './util';

export function surfaceModel(g: Geo, id: ExpressId): TriMesh | null {
  const out = new TriMesh();
  // 두 형 모두 첫 인자가 껍질(면 모임) 목록이다
  for (const shell of refsOf(argsOf(g.store, id)[0])) {
    const m = shellMesh(g, shell, 0);
    if (m) out.append(m);
  }
  if (!out.triangleCount) {
    g.warn('bad-surface-model', `#${id}`);
    return null;
  }
  return out;
}
