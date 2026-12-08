/**
 * IfcRevolvedAreaSolid(+Tapered — 끝 단면은 무시): 단면을 Position 좌표계 안의 축(IfcAxis1Placement) 둘레로 Angle만큼 돌린다.
 * Angle은 프로젝트 평면각 단위. 한 바퀴가 아니면 시작·끝 뚜껑을 붙인다.
 */
import type { ExpressId } from '../../contracts';
import { add, cross, dot, identity, normalize, scale, sub, type V3 } from '../../kernel/math';
import { finishMesh, flipMesh, signedVolume, type TriMesh, transformMesh, triangulateRegion } from './mesh';
import { placementMatrix } from './placement';
import { profileOf } from './profiles';
import { argsOf, dirOf, type Geo, numOf, type P2, pointOf, refOf } from './util';

export function revolvedAreaSolid(g: Geo, id: ExpressId): TriMesh | null {
  const s = g.store;
  const a = argsOf(s, id);
  // (SweptArea, Position, Axis, Angle[, EndSweptArea])
  const prof = profileOf(g, refOf(a[0]));
  if (!prof) return null;
  if (s.typeName(id) === 'IFCREVOLVEDAREASOLIDTAPERED') g.warn('taper-ignored', `#${id}`);
  const m = refOf(a[1]) ? placementMatrix(s, refOf(a[1])) : identity();
  const ax = argsOf(s, refOf(a[2]));
  const o = pointOf(s, refOf(ax[0])) ?? [0, 0, 0];
  const d = dirOf(s, refOf(ax[1]));
  let angle = numOf(a[3]) * g.angleToRad;
  if (!d || !(Math.abs(angle) > 1e-9)) {
    g.warn('bad-revolution', `#${id}`);
    return null;
  }
  let u = normalize(d);
  // 음의 각은 축을 뒤집은 양의 각과 같다
  if (angle < 0) {
    angle = -angle;
    u = scale(u, -1);
  }
  const full = angle >= 2 * Math.PI - 1e-9;
  if (full) angle = 2 * Math.PI;
  const rot = (p: P2, th: number): V3 => {
    const v = sub([p[0], p[1], 0], o);
    const par = scale(u, dot(v, u));
    const perp = sub(v, par);
    const w = cross(u, perp);
    return add(add(o, par), add(scale(perp, Math.cos(th)), scale(w, Math.sin(th))));
  };
  // 단면이 축의 어느 쪽에 있는지(뚜껑·옆면 감기를 맞춘다)
  let side = 0;
  let maxR = 0;
  for (const r of prof.regions)
    for (const p of r.outer) {
      const v = sub([p[0], p[1], 0], o);
      side += cross(v, u)[2];
      maxR = Math.max(maxR, Math.hypot(...sub(v, scale(u, dot(v, u)))));
    }
  const sgn = side >= 0 ? 1 : -1;
  const steps = Math.max(3, g.arcSegments(maxR, angle));
  const ringCount = full ? steps : steps + 1;
  const P: number[] = [];
  const I: number[] = [];
  const push = (v: V3) => {
    P.push(v[0], v[1], v[2]);
    return P.length / 3 - 1;
  };
  for (const r of prof.regions) {
    const loops = [r.outer, ...r.holes];
    for (const loop of loops) {
      const n = loop.length;
      const base = P.length / 3;
      for (const p of loop) for (let j = 0; j < ringCount; j++) push(rot(p, (angle * j) / steps));
      const at = (k: number, j: number) => base + (k % n) * ringCount + (full ? j % steps : j);
      for (let k = 0; k < n; k++)
        for (let j = 0; j < steps; j++) {
          const a0 = at(k, j), a1 = at(k, j + 1), b0 = at(k + 1, j), b1 = at(k + 1, j + 1);
          if (sgn > 0) I.push(a0, a1, b1, a0, b1, b0);
          else I.push(a0, b0, b1, a0, b1, a1);
        }
    }
    if (!full) {
      const tris = triangulateRegion(r);
      const pts = [...r.outer, ...r.holes.flat()];
      const s0 = P.length / 3;
      for (const p of pts) push(rot(p, 0));
      const s1 = P.length / 3;
      for (const p of pts) push(rot(p, (angle * steps) / steps));
      for (let k = 0; k < tris.length; k += 3) {
        const x = tris[k]!, y = tris[k + 1]!, z = tris[k + 2]!;
        if (sgn > 0) I.push(s0 + x, s0 + y, s0 + z, s1 + x, s1 + z, s1 + y);
        else I.push(s0 + x, s0 + z, s0 + y, s1 + x, s1 + y, s1 + z);
      }
    }
  }
  const mesh = finishMesh({ p: P, i: I });
  if (signedVolume(mesh) < 0) flipMesh(mesh);
  return transformMesh(mesh, m);
}
