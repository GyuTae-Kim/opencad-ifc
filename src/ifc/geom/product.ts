/**
 * 제품 작업 계획(ProductJob): 세계 행렬(장면 좌표), 고른 Body 항목, 개구부(Body 항목과 제품 기준 상대 행렬), 항목별 색.
 * 모델 워커가 부르고 결과를 형상 워커로 보낸다(contracts ToGeom).
 */
import type { EntityStore, ExpressId, ProductJob } from '../../contracts';
import { invert, mul, type M4 } from '../../kernel/math';
import { contextWcs, productBody } from './context';
import { type PlacementSink, worldMatrix } from './objectplacement';
import { toScene } from './placement';
import { resolveItemColors } from './styles';
import { attrNamed, type GeomOptions, refOf, type Warning } from './util';

/** 제품 배치의 파일 단위 세계 행렬(WCS 포함 여부는 opts.applyWcs) */
function fileWorld(store: EntityStore, productId: ExpressId, context: ExpressId, opts: GeomOptions, sink?: PlacementSink): M4 {
  const placement = refOf(attrNamed(store, productId, 'ObjectPlacement', 5));
  const w = worldMatrix(store, placement, sink);
  const wcs = opts.applyWcs === false ? null : contextWcs(store, context);
  return wcs ? mul(wcs, w) : w;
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
  return { id: productId, world, items: body.items, openings, colors: resolveItemColors(store, productId, body.items, body.rep), ...(warnings.length ? { warnings } : {}) };
}
