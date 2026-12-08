/**
 * CSG 기본 입체(IfcCsgPrimitive3D): IfcBlock, IfcRectangularPyramid, IfcRightCircularCylinder, IfcRightCircularCone, IfcSphere.
 * 모두 Position(IfcAxis2Placement3D) 좌표계 기준이다.
 */
import type { ExpressId } from '../../contracts';
import { identity } from '../../kernel/math';
import { finishMesh, flipMesh, signedVolume, type TriMesh, transformMesh } from './mesh';
import { placementMatrix } from './placement';
import { argsOf, type Geo, numOf, refOf } from './util';

export function csgPrimitive(g: Geo, id: ExpressId): TriMesh | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  const m = refOf(a[0]) ? placementMatrix(s, refOf(a[0])) : identity();
  const P: number[] = [];
  const I: number[] = [];
  const v = (x: number, y: number, z: number) => {
    P.push(x, y, z);
    return P.length / 3 - 1;
  };
  const quad = (a0: number, b0: number, c0: number, d0: number) => I.push(a0, b0, c0, a0, c0, d0);
  const bad = () => {
    g.warn('bad-primitive', `${t} #${id}`);
    return null;
  };
  switch (t) {
    case 'IFCBLOCK': {
      // (Position, XLength, YLength, ZLength): 원점 모서리에서 +x·+y·+z로
      const x = numOf(a[1]), y = numOf(a[2]), z = numOf(a[3]);
      if (!(x > 0 && y > 0 && z > 0)) return bad();
      const c = [v(0, 0, 0), v(x, 0, 0), v(x, y, 0), v(0, y, 0), v(0, 0, z), v(x, 0, z), v(x, y, z), v(0, y, z)];
      quad(c[0]!, c[3]!, c[2]!, c[1]!);
      quad(c[4]!, c[5]!, c[6]!, c[7]!);
      quad(c[0]!, c[1]!, c[5]!, c[4]!);
      quad(c[1]!, c[2]!, c[6]!, c[5]!);
      quad(c[2]!, c[3]!, c[7]!, c[6]!);
      quad(c[3]!, c[0]!, c[4]!, c[7]!);
      break;
    }
    case 'IFCRECTANGULARPYRAMID': {
      // (Position, XLength, YLength, Height): 밑면 (0,0)~(X,Y), 꼭짓점 (X/2, Y/2, H)
      const x = numOf(a[1]), y = numOf(a[2]), h = numOf(a[3]);
      if (!(x > 0 && y > 0 && h > 0)) return bad();
      const c = [v(0, 0, 0), v(x, 0, 0), v(x, y, 0), v(0, y, 0)];
      const top = v(x / 2, y / 2, h);
      quad(c[0]!, c[3]!, c[2]!, c[1]!);
      for (let k = 0; k < 4; k++) I.push(c[k]!, c[(k + 1) % 4]!, top);
      break;
    }
    case 'IFCRIGHTCIRCULARCYLINDER':
    case 'IFCRIGHTCIRCULARCONE': {
      // 원기둥(Position, Height, Radius) · 원뿔(Position, Height, BottomRadius): 밑면 중심이 원점, +z로
      const h = numOf(a[1]), r = numOf(a[2]);
      if (!(h > 0 && r > 0)) return bad();
      const n = Math.max(12, g.arcSegments(r, 2 * Math.PI));
      const bot: number[] = [];
      const top: number[] = [];
      for (let k = 0; k < n; k++) {
        const th = (2 * Math.PI * k) / n;
        bot.push(v(r * Math.cos(th), r * Math.sin(th), 0));
      }
      const cb = v(0, 0, 0);
      const ct = v(0, 0, h);
      if (t === 'IFCRIGHTCIRCULARCYLINDER') for (let k = 0; k < n; k++) top.push(v(P[bot[k]! * 3]!, P[bot[k]! * 3 + 1]!, h));
      for (let k = 0; k < n; k++) {
        const k1 = (k + 1) % n;
        I.push(cb, bot[k1]!, bot[k]!);
        if (top.length) {
          I.push(ct, top[k]!, top[k1]!);
          quad(bot[k]!, bot[k1]!, top[k1]!, top[k]!);
        } else I.push(bot[k]!, bot[k1]!, ct);
      }
      break;
    }
    case 'IFCSPHERE': {
      const r = numOf(a[1]);
      if (!(r > 0)) return bad();
      const n = Math.max(12, g.arcSegments(r, 2 * Math.PI));
      const rows = Math.max(6, Math.ceil(n / 2));
      const south = v(0, 0, -r);
      const north = v(0, 0, r);
      const ring: number[][] = [];
      for (let i = 1; i < rows; i++) {
        const ph = -Math.PI / 2 + (Math.PI * i) / rows;
        const row: number[] = [];
        for (let k = 0; k < n; k++) {
          const th = (2 * Math.PI * k) / n;
          row.push(v(r * Math.cos(ph) * Math.cos(th), r * Math.cos(ph) * Math.sin(th), r * Math.sin(ph)));
        }
        ring.push(row);
      }
      for (let k = 0; k < n; k++) {
        const k1 = (k + 1) % n;
        I.push(south, ring[0]![k1]!, ring[0]![k]!);
        I.push(north, ring[ring.length - 1]![k]!, ring[ring.length - 1]![k1]!);
        for (let i = 0; i + 1 < ring.length; i++) quad(ring[i]![k]!, ring[i]![k1]!, ring[i + 1]![k1]!, ring[i + 1]![k]!);
      }
      break;
    }
    default:
      g.warn('unsupported-item', t);
      return null;
  }
  const mesh = finishMesh({ p: P, i: I });
  if (signedVolume(mesh) < 0) flipMesh(mesh);
  return transformMesh(mesh, m);
}
