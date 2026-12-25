/** 쓸어 만든 원(IfcSweptDiskSolid) 하나로 된 관의 길이와 지름을 준선에서 읽는다(94차 설비 물량표 — src/worker/quantity.ts services). 여러 번 꺾인 전선관은 형상을 잘라서는 길이를 알 수 없다 */
import type { EntityStore, ExpressId } from '../../contracts';
import { len, mul, sub, transformDir, type M4, type V3 } from '../../kernel/math';
import { productBody } from './context';
import { placementMatrix, transformOperator } from './placement';
import { diskPath } from './sweep';
import { argsOf, Geo, type GeomOptions, newCaches, refOf, refsOf } from './util';

/** 준선의 길이(m)와 지름들, 굽었는지. 온 형상이 그것 하나일 때만. 배치에 크기가 들었으면 그만큼 */
export function diskOf(store: EntityStore, productId: ExpressId, opts: GeomOptions): { long: number; outer: number; inner: number; bent: boolean } | null {
  const items = productBody(store, productId)?.items ?? [];
  let id: ExpressId = items.length === 1 ? items[0]! : 0;
  let m: M4 | null = null;
  for (let depth = 0; id && store.typeName(id) === 'IFCMAPPEDITEM' && depth < 24; depth++) {
    const a = argsOf(store, id);
    const map = argsOf(store, refOf(a[0]));
    const own = mul(transformOperator(store, refOf(a[1])), placementMatrix(store, refOf(map[0])));
    const inside = refsOf(argsOf(store, refOf(map[1]))[3]);
    id = inside.length === 1 ? inside[0]! : 0;
    m = m ? mul(m, own) : own;
  }
  if (!id || !/^IFCSWEPTDISKSOLID/.test(store.typeName(id))) return null;
  const path = diskPath(new Geo(store, opts, newCaches()), id);
  if (!path || path.pts.length < 2) return null;
  const by = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).map((d) => (m ? len(transformDir(m, d)) : 1));
  // 쪽마다 크기가 다르게 늘린 원은 원이 아니다
  if (by.some((v) => Math.abs(v - by[0]!) > 1e-6 * by[0]!)) return null;
  const k = by[0]! * (opts.lengthToMetre > 0 ? opts.lengthToMetre : 1);
  const long = path.pts.slice(1).reduce((s, p, i) => s + len(sub(p, path.pts[i]!)), 0);
  return { long: long * k, outer: 2 * path.R * k, inner: 2 * path.ri * k, bent: len(sub(path.pts[path.pts.length - 1]!, path.pts[0]!)) < long * (1 - 1e-6) };
}
