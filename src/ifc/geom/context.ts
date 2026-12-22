/**
 * 표현 고르기와 단위.
 * - IfcProductDefinitionShape에서 Model 맥락의 'Body'(없으면 'Facetation', 그다음 식별자 없는 입체 표현)를 고른다.
 *   Box·BoundingBox·Axis·FootPrint·Plan·Reference·Clearance·Annotation·Profile 등은 건너뛴다.
 * - 표현 맥락 뿌리의 WorldCoordinateSystem(대개 단위 행렬).
 * - IfcProject.UnitsInContext의 길이·평면각 단위(모델 워커가 따로 정하면 그 값을 쓴다 — 여기는 시험·대역용 도우미).
 */
import type { EntityStore, ExpressId } from '../../contracts';
import { isIdentity, type M4 } from '../../kernel/math';
import { placementMatrix } from './placement';
import { argsOf, attrNamed, enumOf, numOf, refOf, refsOf, textOf } from './util';

export interface BodyChoice {
  /** 고른 IfcShapeRepresentation */
  rep: ExpressId;
  items: ExpressId[];
  identifier: string;
  context: ExpressId;
}

const SKIP = new Set(['box', 'boundingbox', 'axis', 'footprint', 'plan', 'reference', 'clearance', 'annotation', 'profile', 'survey', 'lighting', 'cog', 'curve', 'curve2d', 'boundary']);
const SOLID_TYPES = new Set(['sweptsolid', 'advancedsweptsolid', 'brep', 'advancedbrep', 'solidmodel', 'csg', 'clipping', 'surfacemodel', 'tessellation', 'mappedrepresentation', 'surface', 'advancedsurface']);

/** 맥락 형(ContextType) — 하위 맥락에 없으면 부모로 */
function contextType(store: EntityStore, ctx: ExpressId): { type: string; dim: number } {
  for (let guard = 0; ctx && guard < 8; guard++) {
    const t = store.typeName(ctx);
    const a = argsOf(store, ctx);
    const type = textOf(a[1]);
    const dim = numOf(a[2]);
    if (type || t !== 'IFCGEOMETRICREPRESENTATIONSUBCONTEXT') return { type, dim };
    ctx = refOf(a[6]);
  }
  return { type: '', dim: NaN };
}

/**
 * 표현 하나를 고른다. 순위: Body(0) → Facetation(1) → 식별자 없는 입체 표현(2) → 그 밖의 식별자의 입체 표현(3).
 * Plan·Sketch 맥락과 2차원 맥락은 뺀다.
 */
export function chooseBody(store: EntityStore, shapeId: ExpressId): BodyChoice | null {
  if (!shapeId) return null;
  // IfcProductDefinitionShape(Name, Description, Representations)
  let best: BodyChoice | null = null;
  let bestRank = 9;
  for (const rep of refsOf(argsOf(store, shapeId)[2])) {
    if (store.typeName(rep) !== 'IFCSHAPEREPRESENTATION') continue;
    // IfcShapeRepresentation(ContextOfItems, RepresentationIdentifier, RepresentationType, Items)
    const a = argsOf(store, rep);
    const ctx = refOf(a[0]);
    const ct = contextType(store, ctx);
    const ctl = ct.type.toLowerCase();
    if (ctl === 'plan' || ctl === 'sketch' || ct.dim === 2) continue;
    const ident = textOf(a[1]);
    const il = ident.toLowerCase();
    const type = textOf(a[2]).toLowerCase();
    let rank: number;
    if (il === 'body') rank = 0;
    else if (il === 'facetation') rank = 1;
    else if (SKIP.has(il)) continue;
    else if (!il) rank = SOLID_TYPES.has(type) ? 2 : 9;
    else rank = SOLID_TYPES.has(type) ? 3 : 9;
    if (rank < bestRank) {
      bestRank = rank;
      best = { rep, items: refsOf(a[3]), identifier: ident, context: ctx };
    }
  }
  return best;
}

/** 제품의 Representation(이름 → 세 판본 공통 번호 6)에서 Body를 고른다 */
export function productBody(store: EntityStore, productId: ExpressId): BodyChoice | null {
  return chooseBody(store, refOf(attrNamed(store, productId, 'Representation', 6)));
}

/** IfcProject.RepresentationContexts의 첫 3차원 모형 맥락(없으면 0) */
export function modelContext(store: EntityStore): ExpressId {
  for (const p of store.idsOf('IFCPROJECT'))
    for (const c of refsOf(attrNamed(store, p, 'RepresentationContexts', 7))) {
      const { type, dim } = contextType(store, c);
      if (store.typeName(c) === 'IFCGEOMETRICREPRESENTATIONCONTEXT' && dim !== 2 && !/^(plan|sketch)$/i.test(type)) return c;
    }
  return 0;
}

/** 표현 맥락 뿌리의 WorldCoordinateSystem(단위 행렬이거나 없으면 null) */
export function contextWcs(store: EntityStore, ctx: ExpressId): M4 | null {
  for (let guard = 0; ctx && guard < 8; guard++) {
    const t = store.typeName(ctx);
    const a = argsOf(store, ctx);
    if (t === 'IFCGEOMETRICREPRESENTATIONSUBCONTEXT') {
      ctx = refOf(a[6]);
      continue;
    }
    if (t !== 'IFCGEOMETRICREPRESENTATIONCONTEXT') return null;
    const w = refOf(a[4]);
    if (!w) return null;
    const m = placementMatrix(store, w);
    return isIdentity(m) ? null : m;
  }
  return null;
}

const PREFIX: Record<string, number> = {
  EXA: 1e18,
  PETA: 1e15,
  TERA: 1e12,
  GIGA: 1e9,
  MEGA: 1e6,
  KILO: 1e3,
  HECTO: 1e2,
  DECA: 1e1,
  DECI: 1e-1,
  CENTI: 1e-2,
  MILLI: 1e-3,
  MICRO: 1e-6,
  NANO: 1e-9,
  PICO: 1e-12,
  FEMTO: 1e-15,
  ATTO: 1e-18,
};

/** IfcProject 단위 배정에서 길이(→ m)·평면각(→ rad) 배율. 없으면 1 */
export function readUnits(store: EntityStore): { lengthToMetre: number; angleToRad: number } {
  let lengthToMetre = 1;
  let angleToRad = 1;
  let projects: ArrayLike<number> = [];
  try {
    projects = store.idsOf('IFCPROJECT');
  } catch {
    projects = [];
  }
  const project = projects[0];
  if (!project) return { lengthToMetre, angleToRad };
  const ua = refOf(attrNamed(store, project, 'UnitsInContext', 8));
  for (const u of refsOf(argsOf(store, ua)[0])) {
    const f = unitFactor(store, u, 0);
    if (!f) continue;
    if (f.kind === 'LENGTHUNIT') lengthToMetre = f.factor;
    else if (f.kind === 'PLANEANGLEUNIT') angleToRad = f.factor;
  }
  return { lengthToMetre, angleToRad };
}

function unitFactor(store: EntityStore, u: ExpressId, depth: number): { kind: string; factor: number } | null {
  if (!u || depth > 4) return null;
  const t = store.typeName(u);
  const a = argsOf(store, u);
  if (t === 'IFCSIUNIT') {
    // IfcSIUnit(Dimensions(*), UnitType, Prefix, Name)
    const kind = enumOf(a[1]);
    const p = PREFIX[enumOf(a[2])] ?? 1;
    return { kind, factor: p };
  }
  if (t === 'IFCCONVERSIONBASEDUNIT' || t === 'IFCCONVERSIONBASEDUNITWITHOFFSET') {
    // (Dimensions, UnitType, Name, ConversionFactor: IfcMeasureWithUnit(ValueComponent, UnitComponent))
    const kind = enumOf(a[1]);
    const mw = argsOf(store, refOf(a[3]));
    const v = numOf(mw[0]);
    const base = unitFactor(store, refOf(mw[1]), depth + 1);
    if (!Number.isFinite(v) || !base) return null;
    return { kind, factor: v * base.factor };
  }
  return null;
}
