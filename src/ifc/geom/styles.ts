/**
 * 표현 항목 색 정하기. 차례: 항목의 IfcStyledItem → (사상 항목 안이면 감싼 IfcMappedItem의 색 — jobs.ts) → 재질 스타일
 * (IfcRelAssociatesMaterial → 재질·층·단면·구성 → IfcMaterialDefinitionRepresentation → IfcStyledRepresentation →
 * Item이 $인 IfcStyledItem) → IfcPresentationLayerWithStyle → 클래스 기본색(창·커튼월 판은 반투명).
 *
 * 판본 차이: IFC2X3은 IfcStyledItem.Styles가 IfcPresentationStyleAssignment를 거치고, IFC4는 IfcPresentationStyle을 바로
 * (또는 assignment), IFC4X3은 IfcPresentationStyle만 쓴다 — 셋 다 되부름으로 받는다. IfcColourRgb는 첫 인자가 Name.
 * Transparency 0 = 불투명. IfcSurfaceStyleRendering.DiffuseColour는 색 또는 SurfaceColour에 곱하는 비율이다.
 */
import type { EntityStore, ExpressId, Rgba } from '../../contracts';
import { StepRef, StepTyped } from '../../kernel/part21';
import { argsOf, attrNamed, numOf, refOf, refsOf } from './util';

interface StyleIndex {
  styled: Map<ExpressId, ExpressId[]>;
  layers: Map<ExpressId, ExpressId>;
  matReps: Map<ExpressId, ExpressId[]>;
  colors: Map<ExpressId, Rgba | null>;
  materials: Map<ExpressId, Rgba | null>;
}

const indexes = new WeakMap<EntityStore, StyleIndex>();

/** 역참조가 없는 스타일 연결(항목 → 스타일 항목, 항목·표현 → 도면층, 재질 → 재질 표현)을 저장소마다 한 번 훑어 둔다 */
function index(store: EntityStore): StyleIndex {
  let ix = indexes.get(store);
  if (ix) return ix;
  ix = { styled: new Map(), layers: new Map(), matReps: new Map(), colors: new Map(), materials: new Map() };
  for (const id of safeIds(store, 'IFCSTYLEDITEM', true)) {
    // IfcStyledItem(Item, Styles, Name)
    const item = refOf(argsOf(store, id)[0]);
    if (!item) continue;
    const l = ix.styled.get(item);
    if (l) l.push(id);
    else ix.styled.set(item, [id]);
  }
  for (const id of safeIds(store, 'IFCPRESENTATIONLAYERWITHSTYLE', false)) {
    // (Name, Description, AssignedItems, Identifier, LayerOn, LayerFrozen, LayerBlocked, LayerStyles)
    for (const it of refsOf(argsOf(store, id)[2])) if (!ix.layers.has(it)) ix.layers.set(it, id);
  }
  for (const id of safeIds(store, 'IFCMATERIALDEFINITIONREPRESENTATION', false)) {
    // (Name, Description, Representations, RepresentedMaterial)
    const mat = refOf(argsOf(store, id)[3]);
    if (!mat) continue;
    const l = ix.matReps.get(mat);
    if (l) l.push(id);
    else ix.matReps.set(mat, [id]);
  }
  indexes.set(store, ix);
  return ix;
}

function safeIds(store: EntityStore, name: string, subtypes: boolean): Iterable<number> {
  try {
    return store.idsOf(name, subtypes);
  } catch {
    return [];
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** IfcColourRgb(Name, Red, Green, Blue) */
function rgb(store: EntityStore, id: ExpressId): [number, number, number] | null {
  if (!id || store.typeName(id) !== 'IFCCOLOURRGB') return null;
  const a = argsOf(store, id);
  let c = [numOf(a[1]), numOf(a[2]), numOf(a[3])];
  if (!c.every(Number.isFinite)) return null;
  // 0~255로 쓴 파일
  if (c.some((x) => x > 1)) c = c.map((x) => x / 255);
  return [clamp01(c[0]!), clamp01(c[1]!), clamp01(c[2]!)];
}

/** 표현 스타일(IfcSurfaceStyle·IfcPresentationStyleAssignment 등) → 면 색. 면 스타일이 아니면 null */
export function styleColor(store: EntityStore, id: ExpressId): Rgba | null {
  const ix = index(store);
  const hit = ix.colors.get(id);
  if (hit !== undefined) return hit;
  ix.colors.set(id, null); // 순환 막기
  let c: Rgba | null = null;
  const t = store.typeName(id);
  const a = argsOf(store, id);
  if (t === 'IFCPRESENTATIONSTYLEASSIGNMENT') {
    for (const s of refsOf(a[0])) if ((c = styleColor(store, s))) break;
  } else if (t === 'IFCSURFACESTYLE') {
    // IfcSurfaceStyle(Name, Side, Styles)
    for (const s of refsOf(a[2])) {
      const st = store.typeName(s);
      if (st === 'IFCSURFACESTYLERENDERING' || st === 'IFCSURFACESTYLESHADING') {
        c = shadingColor(store, s);
        if (c) break;
      }
    }
  }
  ix.colors.set(id, c);
  return c;
}

/**
 * IfcSurfaceStyleShading(SurfaceColour[, IFC4: Transparency]) · IfcSurfaceStyleRendering(SurfaceColour, Transparency, DiffuseColour, …)
 * — 두 판본 모두 0 = SurfaceColour, 1 = Transparency, 2 = DiffuseColour
 */
function shadingColor(store: EntityStore, id: ExpressId): Rgba | null {
  const a = argsOf(store, id);
  let c = rgb(store, refOf(a[0]));
  if (!c) return null;
  if (store.typeName(id) === 'IFCSURFACESTYLERENDERING') {
    const d = a[2];
    if (d instanceof StepRef) c = rgb(store, d.id) ?? c;
    else if (d instanceof StepTyped || typeof d === 'number') {
      const f = numOf(d);
      if (f > 0 && f <= 1) c = [c[0] * f, c[1] * f, c[2] * f];
    }
  }
  const tr = numOf(a[1], 0);
  return [c[0], c[1], c[2], 1 - clamp01(Number.isFinite(tr) ? tr : 0)];
}

/** 항목에 바로 붙은 IfcStyledItem의 면 색(스타일 id와 함께) */
export function itemStyle(store: EntityStore, item: ExpressId): { color: Rgba; style: ExpressId } | null {
  const sids = index(store).styled.get(item);
  if (!sids) return null;
  for (const sid of sids)
    for (const s of refsOf(argsOf(store, sid)[1])) {
      const c = styleColor(store, s);
      if (c) return { color: c, style: s };
    }
  return null;
}

/** 재질 고르기 결과 → IfcMaterial 목록 */
function materialsOf(store: EntityStore, sel: ExpressId, depth = 0): ExpressId[] {
  if (!sel || depth > 6) return [];
  const t = store.typeName(sel);
  const a = argsOf(store, sel);
  switch (t) {
    case 'IFCMATERIAL':
      return [sel];
    case 'IFCMATERIALLAYERSETUSAGE':
    case 'IFCMATERIALPROFILESETUSAGE':
    case 'IFCMATERIALPROFILESETUSAGETAPERING':
      // (ForLayerSet|ForProfileSet, …)
      return materialsOf(store, refOf(a[0]), depth + 1);
    case 'IFCMATERIALLAYERSET':
      // (MaterialLayers, LayerSetName[, Description])
      return refsOf(a[0]).flatMap((l) => materialsOf(store, l, depth + 1));
    case 'IFCMATERIALLAYER':
    case 'IFCMATERIALLAYERWITHOFFSETS':
      // (Material, LayerThickness, …)
      return materialsOf(store, refOf(a[0]), depth + 1);
    case 'IFCMATERIALLIST':
      return refsOf(a[0]).flatMap((m) => materialsOf(store, m, depth + 1));
    case 'IFCMATERIALPROFILESET':
    case 'IFCMATERIALCONSTITUENTSET':
      // (Name, Description, MaterialProfiles|MaterialConstituents, …)
      return refsOf(a[2]).flatMap((m) => materialsOf(store, m, depth + 1));
    case 'IFCMATERIALPROFILE':
    case 'IFCMATERIALPROFILEWITHOFFSETS':
    case 'IFCMATERIALCONSTITUENT':
      // (Name, Description, Material, …)
      return materialsOf(store, refOf(a[2]), depth + 1);
  }
  return [];
}

/** 재질 하나의 표현 스타일 색 */
export function materialStyleColor(store: EntityStore, mat: ExpressId): Rgba | null {
  const ix = index(store);
  const hit = ix.materials.get(mat);
  if (hit !== undefined) return hit;
  let c: Rgba | null = null;
  outer: for (const rep of ix.matReps.get(mat) ?? [])
    for (const sr of refsOf(argsOf(store, rep)[2]))
      // IfcStyledRepresentation(ContextOfItems, RepresentationIdentifier, RepresentationType, Items)
      for (const it of refsOf(argsOf(store, sr)[3])) {
        if (store.typeName(it) !== 'IFCSTYLEDITEM') continue;
        for (const s of refsOf(argsOf(store, it)[1])) if ((c = styleColor(store, s))) break outer;
      }
  ix.materials.set(mat, c);
  return c;
}

function relatedTo(store: EntityStore, rel: ExpressId, id: ExpressId): boolean {
  return refsOf(attrNamed(store, rel, 'RelatedObjects', 4)).includes(id);
}

/** 제품(없으면 그 형식)에 연결된 재질의 스타일 색 */
export function materialColor(store: EntityStore, productId: ExpressId): Rgba | null {
  const fromObject = (obj: ExpressId): Rgba | null => {
    let rels: readonly ExpressId[] = [];
    try {
      rels = store.relationsOf(obj, 'IFCRELASSOCIATESMATERIAL');
    } catch {
      rels = [];
    }
    for (const r of rels) {
      if (!relatedTo(store, r, obj)) continue;
      for (const m of materialsOf(store, refOf(attrNamed(store, r, 'RelatingMaterial', 5)))) {
        const c = materialStyleColor(store, m);
        if (c) return c;
      }
    }
    return null;
  };
  const own = fromObject(productId);
  if (own) return own;
  let types: readonly ExpressId[] = [];
  try {
    types = store.relationsOf(productId, 'IFCRELDEFINESBYTYPE');
  } catch {
    types = [];
  }
  for (const r of types) {
    if (!relatedTo(store, r, productId)) continue;
    const c = fromObject(refOf(attrNamed(store, r, 'RelatingType', 5)));
    if (c) return c;
  }
  return null;
}

/** 항목·표현이 든 IfcPresentationLayerWithStyle의 면 색 */
export function layerColor(store: EntityStore, ids: readonly ExpressId[]): Rgba | null {
  const ix = index(store);
  for (const id of ids) {
    const layer = ix.layers.get(id);
    if (!layer) continue;
    for (const s of refsOf(argsOf(store, layer)[7])) {
      const c = styleColor(store, s);
      if (c) return c;
    }
  }
  return null;
}

/** 클래스 기본색(스타일이 하나도 없을 때). IfcSpace·IfcOpeningElement는 화면이 기본으로 숨긴다 */
const CLASS_COLORS: [string, Rgba][] = [
  ['IFCWINDOW', [0.55, 0.74, 0.88, 0.4]],
  ['IFCPLATE', [0.58, 0.74, 0.86, 0.45]],
  ['IFCCURTAINWALL', [0.58, 0.74, 0.86, 0.45]],
  ['IFCDOOR', [0.6, 0.46, 0.32, 1]],
  ['IFCWALL', [0.86, 0.84, 0.79, 1]],
  ['IFCSLAB', [0.74, 0.74, 0.74, 1]],
  ['IFCROOF', [0.62, 0.38, 0.32, 1]],
  ['IFCCOLUMN', [0.7, 0.72, 0.75, 1]],
  ['IFCBEAM', [0.66, 0.68, 0.72, 1]],
  ['IFCMEMBER', [0.63, 0.63, 0.67, 1]],
  ['IFCSTAIRFLIGHT', [0.78, 0.76, 0.72, 1]],
  ['IFCSTAIR', [0.78, 0.76, 0.72, 1]],
  ['IFCRAMPFLIGHT', [0.78, 0.76, 0.72, 1]],
  ['IFCRAMP', [0.78, 0.76, 0.72, 1]],
  ['IFCRAILING', [0.42, 0.42, 0.44, 1]],
  ['IFCCOVERING', [0.88, 0.86, 0.82, 1]],
  ['IFCFOOTING', [0.6, 0.6, 0.6, 1]],
  ['IFCPILE', [0.56, 0.56, 0.56, 1]],
  ['IFCSPACE', [0.55, 0.75, 0.95, 0.25]],
  ['IFCOPENINGELEMENT', [0.95, 0.6, 0.3, 0.3]],
  ['IFCFURNISHINGELEMENT', [0.72, 0.6, 0.46, 1]],
  ['IFCFURNITURE', [0.72, 0.6, 0.46, 1]],
  ['IFCDISTRIBUTIONELEMENT', [0.55, 0.65, 0.76, 1]],
  ['IFCSITE', [0.56, 0.63, 0.46, 1]],
];
const CLASS_MAP = new Map(CLASS_COLORS);
export const DEFAULT_COLOR: Rgba = [0.75, 0.75, 0.75, 1];

export function classColor(store: EntityStore, productId: ExpressId): Rgba {
  const t = store.typeName(productId);
  const hit = CLASS_MAP.get(t);
  if (hit) return hit;
  for (const [k, c] of CLASS_COLORS) {
    try {
      if (store.isA(productId, k)) return c;
    } catch {
      /* 그 판본에 없는 클래스 */
    }
  }
  return DEFAULT_COLOR;
}

/**
 * 제품의 표현 항목마다 색. repId(항목을 담은 IfcShapeRepresentation)를 주면 표현에 붙은 도면층도 본다.
 * 사상 항목 안쪽 색은 build 단계에서 itemStyle → 이 색 차례로 정한다.
 */
export function resolveItemColors(store: EntityStore, productId: ExpressId, items: readonly ExpressId[], repId?: ExpressId): [ExpressId, Rgba][] {
  let mat: Rgba | null | undefined;
  const out: [ExpressId, Rgba][] = [];
  for (const item of items) {
    const own = itemStyle(store, item);
    if (own) {
      out.push([item, own.color]);
      continue;
    }
    if (mat === undefined) mat = materialColor(store, productId);
    const c = mat ?? layerColor(store, repId ? [item, repId] : [item]) ?? classColor(store, productId);
    out.push([item, c]);
  }
  return out;
}
