/**
 * 제품 작업 계획(ProductJob): 세계 행렬(장면 좌표), 고른 Body 항목, 개구부(Body 항목과 제품 기준 상대 행렬), 항목별 색.
 * 형상을 만드는 워커(모델 워커와 도우미 — worker/crew.ts)가 제 몫의 제품마다 부른다.
 */
import type { EntityStore, ExpressId, ProductJob } from '../../contracts';
import { invert, mul, transformPoint, type M4, type V3 } from '../../kernel/math';
import type { StepValue } from '../../kernel/part21';
import { contextWcs, productBody } from './context';
import { type PlacementSink, worldMatrix } from './objectplacement';
import { placementMatrix, toScene, transformOperator } from './placement';
import { resolveItemColors } from './styles';
import { argsOf, attrNamed, farEps, type GeomOptions, listOf, numsOf, pointOf, refOf, type Warning } from './util';

/** 제품 배치의 파일 단위 세계 행렬(WCS 포함 여부는 opts.applyWcs) */
function fileWorld(store: EntityStore, productId: ExpressId, context: ExpressId, opts: GeomOptions, sink?: PlacementSink): M4 {
  const placement = refOf(attrNamed(store, productId, 'ObjectPlacement', 5));
  const w = worldMatrix(store, placement, sink);
  const wcs = opts.applyWcs === false ? null : contextWcs(store, context);
  return wcs ? mul(wcs, w) : w;
}

/** 제품의 파일 단위 세계 행렬 — 형상과 같은 자리(WorldCoordinateSystem 포함). 배치만 보면 WCS를 돌려 적은 파일에서 문 열림 방향이 어긋난다(33차) */
export function productMatrix(store: EntityStore, productId: ExpressId): M4 {
  return fileWorld(store, productId, productBody(store, productId)?.context ?? 0, { lengthToMetre: 1, angleToRad: 1, shift: [0, 0, 0] });
}

/**
 * 제품 형상이 놓인 자리: Body 첫 항목에서 처음 만나는 점의 파일 단위 세계 좌표. 형상을 만들지 않고 참조만 따라간다.
 * 측량 좌표를 배치가 아니라 형상의 점·단면·Position에 적은 파일도 있어 배치만으로는 형상이 어디 있는지 모른다. Body가 없으면 null
 */
export function productAnchor(store: EntityStore, productId: ExpressId): V3 | null {
  const p = anchorOf(store, productBody(store, productId)?.items[0] ?? 0, 0);
  return p && transformPoint(productMatrix(store, productId), p);
}

function anchorOf(store: EntityStore, id: ExpressId, depth: number): V3 | null {
  if (!id || depth > 24) return null;
  const t = store.typeName(id);
  const a = argsOf(store, id);
  const next = (v: StepValue | undefined): V3 | null => anchorOf(store, firstRef(v), depth + 1);
  const placed = (m: M4, p: V3 | null): V3 | null => p && transformPoint(m, p);
  if (t === 'IFCCARTESIANPOINT') return pointOf(store, id);
  if (t.startsWith('IFCCARTESIANPOINTLIST')) {
    const [x = NaN, y = NaN, z = 0] = numsOf(listOf(a[0])[0]);
    return Number.isFinite(x + y + z) ? [x, y, z] : null;
  }
  // (SweptArea, Position, …). 준선을 따라 미는 입체는 단면이 아니라 준선(셋째)이 자리다
  if (/^IFC(EXTRUDED|REVOLVED)AREASOLID/.test(t)) return placed(placementMatrix(store, refOf(a[1])), next(a[0]));
  if (/^IFC(SURFACECURVE|FIXEDREFERENCE|DIRECTRIXDERIVEDREFERENCE)SWEPTAREASOLID$/.test(t)) return placed(placementMatrix(store, refOf(a[1])), next(a[2]));
  // 단면의 셋째 인자: 바깥 곡선, 정해진 꼴의 Position(생략하면 원점), 파생 단면의 바탕 단면
  if (t === 'IFCDERIVEDPROFILEDEF') return placed(transformOperator(store, refOf(a[3])), next(a[2]));
  if (t.includes('PROFILEDEF')) return firstRef(a[2]) ? next(a[2]) : [0, 0, 0];
  if (t === 'IFCMAPPEDITEM') {
    const map = argsOf(store, refOf(a[0]));
    const m = placementMatrix(store, refOf(map[0]));
    return placed(refOf(a[1]) ? mul(transformOperator(store, refOf(a[1])), m) : m, next(argsOf(store, refOf(map[1]))[3]));
  }
  for (const v of a) if (firstRef(v)) return next(v);
  return null;
}

/** 값(목록이면 그 안)의 첫 참조. 없으면 0 */
function firstRef(v: StepValue | undefined): ExpressId {
  for (const x of listOf(v)) {
    const r = firstRef(x);
    if (r) return r;
  }
  return refOf(v);
}

/** 표현이 없거나 Body를 고를 수 없으면 null */
export function planProductJob(store: EntityStore, productId: ExpressId, ctx: GeomOptions): ProductJob | null {
  const body = productBody(store, productId);
  if (!body || !body.items.length) return null;
  const warnings: Warning[] = [];
  const W = fileWorld(store, productId, body.context, ctx, { warn: (code, detail) => warnings.push(detail ? { code, detail } : { code }) });
  const k = ctx.lengthToMetre > 0 ? ctx.lengthToMetre : 1;
  const world = toScene(W, k, ctx.shift ?? [0, 0, 0]);
  const openings: ProductJob['openings'] = [];
  let rels: readonly ExpressId[] = [];
  try {
    rels = store.relationsOf(productId, 'IFCRELVOIDSELEMENT');
  } catch {
    rels = [];
  }
  const inv = invert(W);
  for (const r of rels) {
    // IfcRelVoidsElement(…, RelatingBuildingElement, RelatedOpeningElement)
    if (refOf(attrNamed(store, r, 'RelatingBuildingElement', 4)) !== productId) continue;
    const op = refOf(attrNamed(store, r, 'RelatedOpeningElement', 5));
    const ob = productBody(store, op);
    // 개구부는 Body 표현만 뺀다(Box·Reference 등은 chooseBody가 이미 거른다)
    if (!ob || !ob.items.length || !inv) continue;
    const Wo = fileWorld(store, op, ob.context, ctx);
    openings.push({ items: ob.items, rel: mul(inv, Wo) });
  }
  // 자리를 건물 좌표로 적은 개구부는 벽의 좌표로 되돌리며 먼 자리의 반올림이 남는다(되돌린 뒤의 작은 좌표로는 그 크기를 알 수 없다)
  const blur = openings.length ? farEps(0, [W[12]!, W[13]!, W[14]!]) : 0;
  return { id: productId, world, items: body.items, openings, ...(blur ? { blur } : {}), colors: resolveItemColors(store, productId, body.items, body.rep), ...(warnings.length ? { warnings } : {}) };
}
