/**
 * IfcBooleanResult·IfcBooleanClippingResult(Operator, FirstOperand, SecondOperand).
 * - DIFFERENCE: 둘째 피연산자를 자르기 영역들로 바꿔(반공간·돌출·볼록 그물) 첫째에서 차례로 뺀다. 그 밖의 닫힌 그물(회전·쓸기·면으로 적은
 *   오목한 입체)은 볼록 칸으로 나누어 뺀다(cells.ts — 31차). 못 바꾸면 첫째를 그대로 두고 알린다.
 * - INTERSECTION: 둘째가 볼록하거나 반공간(오목한 경계도 — 32차)이면 그 안만 남기고, 아니면 볼록 칸으로 나눈다. 못 하면 첫째 그대로 두고 알린다.
 * - UNION: 볼록 칸으로 나누어 한 몸으로 만든다(31차 — 전에는 두 그물을 함께 내어 겹친 부피가 두 번 세어지고 속에 면이 남았다). 못 하면 두 그물을
 *   함께 내고 알린다(겉에서 보이는 모양은 같다).
 */
import type { ExpressId } from '../../../contracts';
import { isWatertight, TriMesh } from '../mesh';
import { argsOf, enumOf, type Geo, refOf } from '../util';
import { type BooleanOp, meshBoolean } from './cells';
import { type CutRegion, intersectConvex, OUT_OF_TIME, subtractRegion } from './clip';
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
    let sum = A;
    for (const p of evalItem(g, second)) {
      const r = generalBoolean(g, 'UNION', sum, p.mesh, id);
      if (r) sum = r;
      else sum.append(p.mesh);
    }
    return sum;
  }
  const half = isHalfSpace(st) ? halfSpaceRegion(g, second) : null;
  const parts = isHalfSpace(st) ? [] : evalItem(g, second);
  if (!half && !parts.length) {
    g.warn('boolean-unsupported', `${op} #${id}`);
    return A;
  }
  if (op === 'INTERSECTION') {
    const regions = half ? [half] : solidRegions(parts, null, g.eps);
    if (regions?.length === 1 && !regions[0]!.keep.length) {
      const r = intersectConvex(A, regions[0]!.planes, g.eps);
      if (!r.capsOk) g.warn('boolean-cap', `#${id}`);
      return r.mesh;
    }
    if (half) {
      const r = subtractRegion(A, halfSpaceRegion(g, second, true)!, g.eps);
      if (!r) return A;
      if (r.capsOk && (!r.mesh.triangleCount || isWatertight(r.mesh.p, r.mesh.i))) return r.mesh;
      g.warn('boolean-unsupported', `INTERSECTION #${id}`);
      return A;
    }
    let b: TriMesh | null = parts[0]!.mesh;
    for (const p of parts.slice(1)) b = b && generalBoolean(g, 'UNION', b, p.mesh, id);
    return (b && generalBoolean(g, 'INTERSECTION', A, b, id)) ?? A;
  }
  // DIFFERENCE(기본). 둘째가 여럿이면 반만 뺀 것을 두지 않는다
  let cur = A;
  for (const part of half ? [null] : parts) {
    const regions: CutRegion[] | null = part ? solidRegions([part], null, g.eps) : [half!];
    if (!regions) {
      const r = generalBoolean(g, 'DIFFERENCE', cur, part!.mesh, id);
      if (!r) return A;
      cur = r;
      continue;
    }
    for (const region of regions) {
      if (g.overBudget()) {
        g.warn('time-budget', `#${id}`);
        return A;
      }
      const r = subtractRegion(cur, region, g.eps);
      if (!r) continue;
      cur = r.mesh;
      if (!r.capsOk) g.warn('boolean-cap', `#${id}`);
    }
  }
  return cur;
}

/** 볼록 칸으로 나누는 불리언(cells.ts). 못 하거나 남은 시간의 절반을 넘기면 알리고 null(나머지는 뒤의 자르기와 개구부 몫) */
function generalBoolean(g: Geo, op: BooleanOp, a: TriMesh, b: TriMesh, id: ExpressId): TriMesh | null {
  try {
    const r = meshBoolean(op, a, b, g.eps, g.halfBudget());
    if (!r) g.warn('boolean-unsupported', `${op} #${id}`);
    return r;
  } catch (e) {
    if (e !== OUT_OF_TIME) throw e;
    g.warn('time-budget', `#${id}`);
    return null;
  }
}
