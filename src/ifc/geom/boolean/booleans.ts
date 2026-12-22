/**
 * IfcBooleanResult·IfcBooleanClippingResult(Operator, FirstOperand, SecondOperand).
 * - DIFFERENCE: 둘째 피연산자를 자르기 영역들로 바꿔(반공간·돌출·볼록 그물) 첫째에서 차례로 뺀다. 못 바꾸면 첫째를 그대로 두고 알린다.
 * - INTERSECTION: 둘째가 볼록하면 그 안만 남긴다. 아니면 첫째 그대로.
 * - UNION: 두 그물을 함께 낸다(겹친 부분은 그대로 — 닫힘 판정에서 걸러진다).
 */
import type { ExpressId } from '../../../contracts';
import { TriMesh } from '../mesh';
import { argsOf, enumOf, type Geo, refOf } from '../util';
import { type CutRegion, intersectConvex, subtractRegion } from './clip';
import { halfSpaceRegion, isHalfSpace, solidRegions } from './regions';
import type { ItemMesh } from '../items';

export function booleanResult(g: Geo, id: ExpressId, evalItem: (g: Geo, id: ExpressId) => ItemMesh[]): TriMesh | null {
  const s = g.store;
  const a = argsOf(s, id);
  const op = enumOf(a[0]);
  const first = evalItem(g, refOf(a[1]));
  if (!first.length) {
    g.warn('bad-boolean-operand', `#${id}`);
    return null;
  }
  const A = new TriMesh();
  for (const p of first) A.append(p.mesh);
  const second = refOf(a[2]);
  const st = s.typeName(second);
  if (op === 'UNION') {
    for (const p of evalItem(g, second)) A.append(p.mesh);
    return A;
  }
  let regions: CutRegion[] | null;
  if (isHalfSpace(st)) {
    const r = halfSpaceRegion(g, second);
    regions = r && [r];
  } else {
    const parts = evalItem(g, second);
    regions = parts.length ? solidRegions(parts, null, g.eps) : null;
  }
  if (!regions) {
    g.warn('boolean-unsupported', `${op} #${id}`);
    return A;
  }
  if (op === 'INTERSECTION') {
    if (regions.length !== 1 || regions[0]!.keep.length) {
      g.warn('boolean-unsupported', `INTERSECTION #${id}`);
      return A;
    }
    const r = intersectConvex(A, regions[0]!.planes, g.eps);
    if (!r.capsOk) g.warn('boolean-cap', `#${id}`);
    return r.mesh;
  }
  // DIFFERENCE(기본)
  let cur = A;
  for (const region of regions) {
    if (g.overBudget()) {
      g.warn('time-budget', `#${id}`);
      return A; // 단면이 여럿이면 반만 뺀 것을 두지 않는다
    }
    const r = subtractRegion(cur, region, g.eps);
    if (!r) continue;
    cur = r.mesh;
    if (!r.capsOk) g.warn('boolean-cap', `#${id}`);
  }
  return cur;
}
