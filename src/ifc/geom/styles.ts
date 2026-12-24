/**
 * 표현 항목 색 정하기. 차례: 면 모임의 면마다 색(IfcIndexedColourMap) → 항목의 IfcStyledItem(불리언 결과에 없으면 첫째 피연산자) →
 * (사상 항목 안이면 감싼 IfcMappedItem의 색 — jobs.ts) → 부분 재질(IfcMaterialConstituent.Name = 그 항목이 든 IfcShapeAspect.Name) →
 * 재질 스타일(IfcRelAssociatesMaterial → 재질·층·단면·구성 → IfcMaterialDefinitionRepresentation → IfcStyledRepresentation →
 * Item이 $인 IfcStyledItem — 요소에 재질이 있으면 형식의 재질은 보지 않는다) → IfcPresentationLayerWithStyle →
 * 클래스 기본색(창·커튼월 판은 반투명).
 *
 * 판본 차이: IFC2X3은 IfcStyledItem.Styles가 IfcPresentationStyleAssignment를 거치고, IFC4는 IfcPresentationStyle을 바로
 * (또는 assignment), IFC4X3은 IfcPresentationStyle만 쓴다 — 셋 다 되부름으로 받는다. IfcColourRgb는 첫 인자가 Name.
 * Transparency 0 = 불투명(IfcIndexedColourMap.Opacity는 거꾸로 1 = 불투명). 면 스타일이 여럿이면 바깥 면(Side가 NEGATIVE가 아닌 것)의
 * 색을 쓴다 — 닫힌 입체는 바깥 면만 보인다. IfcSurfaceStyleRendering.DiffuseColour는 색 또는 SurfaceColour에 곱하는 비율이다.
 */
import type { EntityStore, ExpressId, Rgba } from '../../contracts';
import { StepRef, StepTyped } from '../../kernel/part21';
import { argsOf, attrNamed, enumOf, listOf, numOf, numsOf, refOf, refsOf } from './util';

interface StyleIndex {
  styled: Map<ExpressId, ExpressId[]>;
  layers: Map<ExpressId, ExpressId>;
  matReps: Map<ExpressId, ExpressId[]>;
  colors: Map<ExpressId, Rgba | null>;
  materials: Map<ExpressId, Rgba | null>;
  /** 면 모임 → IfcIndexedColourMap */
  faceColours: Map<ExpressId, ExpressId>;
  /** 항목 → 그 항목이 든 IfcShapeAspect의 이름(구성 재질의 이름과 같은 것만) */
  aspects: Map<ExpressId, string[]>;
}

const indexes = new WeakMap<EntityStore, StyleIndex>();

/** 역참조가 없는 스타일 연결(항목 → 스타일 항목, 항목·표현 → 도면층, 재질 → 재질 표현)을 저장소마다 한 번 훑어 둔다 */
function index(store: EntityStore): StyleIndex {
  let ix = indexes.get(store);
  if (ix) return ix;
  ix = { styled: new Map(), layers: new Map(), matReps: new Map(), colors: new Map(), materials: new Map(), faceColours: new Map(), aspects: new Map() };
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
  // IfcIndexedColourMap(MappedTo, Opacity, Colours, ColourIndex) — 역속성 HasColours는 0..1
  for (const id of safeIds(store, 'IFCINDEXEDCOLOURMAP', false)) {
    const set = refOf(argsOf(store, id)[0]);
    if (set && !ix.faceColours.has(set)) ix.faceColours.set(set, id);
  }
  // 부분 재질: 구성 재질의 이름과 같은 이름의 형상 부분만 둔다(다른 부분까지 두면 공유 그물이 까닭 없이 나뉜다)
  const parts = new Set<string>();
  for (const id of safeIds(store, 'IFCMATERIALCONSTITUENT', false)) parts.add(textOf(argsOf(store, id)[0]));
  parts.delete('');
  if (parts.size)
    for (const id of safeIds(store, 'IFCSHAPEASPECT', false)) {
      // IfcShapeAspect(ShapeRepresentations, Name, Description, ProductDefinitional, PartOfProductDefinitionShape)
      const a = argsOf(store, id);
      const name = textOf(a[1]);
      if (!parts.has(name)) continue;
      for (const rep of refsOf(a[0]))
        for (const it of refsOf(argsOf(store, rep)[3])) {
          const l = ix.aspects.get(it);
          if (!l) ix.aspects.set(it, [name]);
          else if (!l.includes(name)) l.push(name);
        }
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

function textOf(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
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
  if (t === 'IFCPRESENTATIONSTYLEASSIGNMENT') c = pickStyle(store, refsOf(a[0]))?.color ?? null;
  else if (t === 'IFCSURFACESTYLE') {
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

interface PickedStyle {
  color: Rgba;
  style: ExpressId;
}

/** 스타일 목록에서 면 색 하나: 바깥 면(Side가 NEGATIVE가 아닌 것)이 먼저, 안쪽 면 스타일뿐이면 그것 */
function pickStyle(store: EntityStore, ids: readonly ExpressId[]): PickedStyle | null {
  let inner: PickedStyle | null = null;
  for (const id of ids) {
    // IFC2X3의 묶음(IfcPresentationStyleAssignment(Styles))은 풀어서 본다
    const list = store.typeName(id) === 'IFCPRESENTATIONSTYLEASSIGNMENT' ? refsOf(argsOf(store, id)[0]) : [id];
    for (const s of list) {
      const color = styleColor(store, s);
      if (!color) continue;
      // IfcSurfaceStyle(Name, Side, Styles)
      if (enumOf(argsOf(store, s)[1]) !== 'NEGATIVE') return { color, style: s };
      inner ??= { color, style: s };
    }
  }
  return inner;
}

/**
 * 항목에 붙은 IfcStyledItem의 면 색(스타일 id와 함께). 불리언 결과에 스타일이 없으면 첫째 피연산자의 것 — 빼고 남은 것은 첫째의
 * 겉면이다(결정 2026-12-22: 명세는 피연산자의 스타일을 말하지 않는다)
 */
export function itemStyle(store: EntityStore, item: ExpressId): PickedStyle | null {
  const ix = index(store);
  for (let it = item, guard = 0; it && guard < 64; guard++) {
    for (const sid of ix.styled.get(it) ?? []) {
      const c = pickStyle(store, refsOf(argsOf(store, sid)[1]));
      if (c) return c;
    }
    const t = store.typeName(it);
    // IfcBooleanResult(Operator, FirstOperand, SecondOperand) · IfcCsgSolid(TreeRootExpression)
    if (t === 'IFCBOOLEANRESULT' || t === 'IFCBOOLEANCLIPPINGRESULT') it = refOf(argsOf(store, it)[1]);
    else if (t === 'IFCCSGSOLID') it = refOf(argsOf(store, it)[0]);
    else return null;
  }
  return null;
}

/**
 * 면 모임의 면마다 색(IfcIndexedColourMap) — 면 차례의 색(번호가 없거나 목록 밖이면 null: 항목 색). 붙은 표가 없으면 null.
 * Opacity는 1 = 불투명이고 없으면 1. IFC4 첫 판은 그 자리가 Overrides(IfcSurfaceStyleShading)라 그 스타일의 투명도를 읽는다.
 */
export function faceColours(store: EntityStore, faceSet: ExpressId): ((face: number) => Rgba | null) | null {
  const id = index(store).faceColours.get(faceSet);
  if (!id) return null;
  const a = argsOf(store, id);
  // IfcColourRgbList(ColourList)
  const list = refOf(a[2]) ? listOf(argsOf(store, refOf(a[2]))[0]).map(numsOf) : [];
  if (!list.length) return null;
  // 0~255로 쓴 파일(목록 전체로 본다 — 어두운 색 하나만 보면 0~1과 갈리지 않는다)
  const scale = list.some((c) => c.some((x) => x > 1)) ? 1 / 255 : 1;
  const over = a[1] instanceof StepRef ? shadingColor(store, a[1].id)?.[3] : numOf(a[1], 1);
  const alpha = clamp01(over !== undefined && Number.isFinite(over) ? over : 1);
  const colours = list.map((c): Rgba | null => (c.length >= 3 && c.every(Number.isFinite) ? [clamp01(c[0]! * scale), clamp01(c[1]! * scale), clamp01(c[2]! * scale), alpha] : null));
  const idx = numsOf(a[3]);
  return (face) => colours[(idx[face] ?? 0) - 1] ?? null;
}

/** 항목이나 불리언·CSG의 피연산자 가운데 면마다 색을 가진 면 모임이 있는지 — 공유 그물을 항목 색마다 따로 둔다 */
export function hasFaceColours(store: EntityStore, item: ExpressId, depth = 0): boolean {
  if (!index(store).faceColours.size || !item || depth > 32) return false;
  const t = store.typeName(item);
  if (t === 'IFCBOOLEANRESULT' || t === 'IFCBOOLEANCLIPPINGRESULT') return refsOf(argsOf(store, item).slice(1, 3)).some((x) => hasFaceColours(store, x, depth + 1));
  if (t === 'IFCCSGSOLID') return hasFaceColours(store, refOf(argsOf(store, item)[0]), depth + 1);
  return !!faceColours(store, item);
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
        c = pickStyle(store, refsOf(argsOf(store, it)[1]))?.color ?? null;
        if (c) break outer;
      }
  ix.materials.set(mat, c);
  return c;
}

/**
 * 제품에 연결된 재질 고르기(IfcMaterialSelect)들. 요소에 재질이 하나라도 있으면 그것만 — 명세: 요소의 재질이 형식의 재질을 대신한다
 * (색이 없다고 형식 재질의 색을 빌리면 다른 재질의 색이 된다). 요소에 없으면 형식의 것.
 * relationsOf가 준 두 관계는 RelatedObjects와 Relating… 두 칸으로만 이어지므로, Relating…이 그 요소가 아니면 RelatedObjects에 든 것이다.
 * 목록을 훑어 확인하지 않는다: 재질 하나에 요소 수천 개를 묶은 파일에서 요소마다 그 목록을 다시 훑어 요소 수의 제곱만큼 걸렸다(74차)
 */
function materialSelects(store: EntityStore, productId: ExpressId): ExpressId[] {
  const fromObject = (obj: ExpressId): ExpressId[] => {
    let rels: readonly ExpressId[] = [];
    try {
      rels = store.relationsOf(obj, 'IFCRELASSOCIATESMATERIAL');
    } catch {
      rels = [];
    }
    return rels.map((r) => refOf(attrNamed(store, r, 'RelatingMaterial', 5))).filter((m) => m !== 0 && m !== obj);
  };
  const own = fromObject(productId);
  if (own.length) return own;
  let types: readonly ExpressId[] = [];
  try {
    types = store.relationsOf(productId, 'IFCRELDEFINESBYTYPE');
  } catch {
    types = [];
  }
  for (const r of types) {
    const type = refOf(attrNamed(store, r, 'RelatingType', 5));
    if (type === productId) continue;
    const c = fromObject(type);
    if (c.length) return c;
  }
  return [];
}

/** 제품에 연결된 재질의 스타일 색(층·단면·구성이 여럿이면 색이 있는 첫째) */
export function materialColor(store: EntityStore, productId: ExpressId): Rgba | null {
  for (const sel of materialSelects(store, productId))
    for (const m of materialsOf(store, sel)) {
      const c = materialStyleColor(store, m);
      if (c) return c;
    }
  return null;
}

/** 항목이 든 형상 부분(IfcShapeAspect)의 이름 — 구성 재질의 이름과 같은 것만. 없으면 undefined */
export function partNames(store: EntityStore, item: ExpressId): readonly string[] | undefined {
  return index(store).aspects.get(item);
}

/**
 * 항목의 부분 재질 색: 제품의 구성 재질(IfcMaterialConstituentSet) 가운데 이름이 그 항목의 형상 부분과 같은 것의 색(창틀·유리).
 * 그런 구성이 없으면 undefined, 있는데 색이 없으면 null — 다른 부분의 색을 빌리지 않는다
 */
export function partColor(store: EntityStore, productId: ExpressId, item: ExpressId): Rgba | null | undefined {
  const names = partNames(store, item);
  if (!names) return undefined;
  for (const sel of materialSelects(store, productId)) {
    if (store.typeName(sel) !== 'IFCMATERIALCONSTITUENTSET') continue;
    // IfcMaterialConstituentSet(Name, Description, MaterialConstituents) · IfcMaterialConstituent(Name, Description, Material, …)
    for (const c of refsOf(argsOf(store, sel)[2])) {
      const a = argsOf(store, c);
      if (names.includes(textOf(a[0]))) return materialStyleColor(store, refOf(a[2]));
    }
  }
  return undefined;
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
    const part = partColor(store, productId, item);
    const c = (part === undefined ? mat : part) ?? layerColor(store, repId ? [item, repId] : [item]) ?? classColor(store, productId);
    out.push([item, c]);
  }
  return out;
}
