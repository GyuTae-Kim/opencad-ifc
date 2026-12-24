/**
 * 표현 항목(IfcRepresentationItem) → 그물 조각들(항목 좌표 = 제품 국소, 파일 단위).
 * IfcMappedItem은 여기서는 펼쳐서(구워서) 낸다 — 개구부로 자를 때와 불리언 피연산자일 때. 개구부가 없는 제품의 사상 항목은
 * jobs.ts가 그물 하나를 여러 행렬로 나눠 쓴다(instancing).
 */
import type { ExpressId } from '../../contracts';
import { mul, type M4 } from '../../kernel/math';
import { booleanResult } from './boolean/booleans';
import { facetedBrep, shellItem } from './brep';
import { csgPrimitive } from './csg';
import { extrudedAreaSolid, type PrismInfo } from './extrude';
import { polygonalFaceSet, triangulatedFaceSet } from './faceset';
import { type TriMesh, transformMesh } from './mesh';
import { placementMatrix, transformOperator } from './placement';
import { revolvedAreaSolid } from './revolve';
import { surfaceModel } from './surfacemodel';
import { profileSweep, sweptDiskSolid } from './sweep';
import { argsOf, type Geo, refOf, refsOf } from './util';

export interface ItemMesh {
  mesh: TriMesh;
  /** 돌출 입체면 그 모양(개구부 빠른 길) */
  prism?: PrismInfo | null;
  /** 면 모형·열린 껍질(닫힌 모양이어도 closed로 내지 않는다) */
  open?: boolean;
  /** 사상 안쪽 항목이면 안쪽부터 바깥쪽 항목들(색은 이 차례의 IfcStyledItem → 맨 바깥 항목 색) */
  colorChain?: ExpressId[];
}

/** 그물을 내지 않는 항목(선·점·글자 등) — 경고하지 않고 건너뛴다 */
const NON_SOLID = new Set([
  'IFCPOLYLINE',
  'IFCINDEXEDPOLYCURVE',
  'IFCCOMPOSITECURVE',
  'IFCTRIMMEDCURVE',
  'IFCCIRCLE',
  'IFCLINE',
  'IFCGEOMETRICCURVESET',
  'IFCGEOMETRICSET',
  'IFCCARTESIANPOINT',
  'IFCTEXTLITERAL',
  'IFCTEXTLITERALWITHEXTENT',
  'IFCANNOTATIONFILLAREA',
  'IFCBOUNDINGBOX',
  'IFCPOINTONCURVE',
  'IFCBSPLINECURVEWITHKNOTS',
  'IFCRATIONALBSPLINECURVEWITHKNOTS',
  'IFCCARTESIANPOINTLIST2D',
  'IFCCARTESIANPOINTLIST3D',
  'IFCINDEXEDCOLOURMAP',
  'IFCHALFSPACESOLID',
  'IFCPOLYGONALBOUNDEDHALFSPACE',
  'IFCBOXEDHALFSPACE',
]);

/** hole이면 개구부로 뺄 항목이다: 돌출은 그물을 미리 만들지 않는다(extrude.ts) */
export function evalItem(g: Geo, id: ExpressId, hole = false): ItemMesh[] {
  if (!id || !g.store.has(id)) return [];
  if (g.depth > 24) {
    g.warn('item-depth', `#${id}`);
    return [];
  }
  g.depth++;
  try {
    return evalInner(g, id, hole);
  } catch (e) {
    g.warn('item-error', `#${id} ${(e as Error).message}`);
    return [];
  } finally {
    g.depth--;
  }
}

function one(mesh: TriMesh | null | undefined, prism?: PrismInfo | null): ItemMesh[] {
  return mesh && mesh.triangleCount ? [{ mesh, prism: prism ?? null }] : [];
}

function open(parts: ItemMesh[]): ItemMesh[] {
  for (const p of parts) p.open = true;
  return parts;
}

function evalInner(g: Geo, id: ExpressId, hole: boolean): ItemMesh[] {
  const t = g.store.typeName(id);
  switch (t) {
    case 'IFCEXTRUDEDAREASOLID':
    case 'IFCEXTRUDEDAREASOLIDTAPERED': {
      const r = extrudedAreaSolid(g, id);
      return !r ? [] : hole && r.prism ? [r] : one(r.mesh, r.prism);
    }
    case 'IFCREVOLVEDAREASOLID':
    case 'IFCREVOLVEDAREASOLIDTAPERED':
      return one(revolvedAreaSolid(g, id));
    case 'IFCSWEPTDISKSOLID':
    case 'IFCSWEPTDISKSOLIDPOLYGONAL':
      return one(sweptDiskSolid(g, id));
    case 'IFCFIXEDREFERENCESWEPTAREASOLID':
    case 'IFCSURFACECURVESWEPTAREASOLID':
      return one(profileSweep(g, id));
    case 'IFCFACETEDBREP':
    case 'IFCFACETEDBREPWITHVOIDS':
    case 'IFCADVANCEDBREP':
    case 'IFCADVANCEDBREPWITHVOIDS':
      // 같은 꼴(Outer[, Voids]) — 곡면 면은 brep.ts가 advanced.ts로 넘긴다
      return one(facetedBrep(g, id));
    case 'IFCCLOSEDSHELL':
      return one(shellItem(g, id));
    case 'IFCOPENSHELL':
      return open(one(shellItem(g, id)));
    case 'IFCFACEBASEDSURFACEMODEL':
    case 'IFCSHELLBASEDSURFACEMODEL':
      return open(one(surfaceModel(g, id)));
    case 'IFCTRIANGULATEDFACESET':
    case 'IFCTRIANGULATEDIRREGULARNETWORK':
      return one(triangulatedFaceSet(g, id));
    case 'IFCPOLYGONALFACESET':
      return one(polygonalFaceSet(g, id));
    case 'IFCBOOLEANRESULT':
    case 'IFCBOOLEANCLIPPINGRESULT':
      return one(booleanResult(g, id, evalItem));
    case 'IFCCSGSOLID':
      // IfcCsgSolid(TreeRootExpression)
      return evalItem(g, refOf(argsOf(g.store, id)[0]));
    case 'IFCBLOCK':
    case 'IFCRECTANGULARPYRAMID':
    case 'IFCRIGHTCIRCULARCYLINDER':
    case 'IFCRIGHTCIRCULARCONE':
    case 'IFCSPHERE':
      return one(csgPrimitive(g, id));
    case 'IFCMAPPEDITEM':
      return bakeMapped(g, id);
  }
  if (!NON_SOLID.has(t)) g.warn('unsupported-item', t);
  return [];
}

export interface MappedInfo {
  map: ExpressId;
  /** 사상 표현 좌표 → 사상 항목을 쓴 표현 좌표: MappingTarget × MappingOrigin */
  m: M4;
  items: ExpressId[];
}

/**
 * IfcMappedItem(MappingSource → IfcRepresentationMap(MappingOrigin, MappedRepresentation), MappingTarget).
 * MappingOrigin을 먼저, MappingTarget을 나중에 적용한다(비균등 배율 연산자 포함).
 */
export function mappedInfo(g: Geo, id: ExpressId): MappedInfo | null {
  const s = g.store;
  const a = argsOf(s, id);
  const map = refOf(a[0]);
  if (!map || s.typeName(map) !== 'IFCREPRESENTATIONMAP') {
    g.warn('bad-mapped-item', `#${id}`);
    return null;
  }
  const ma = argsOf(s, map);
  const origin = placementMatrix(s, refOf(ma[0]));
  const target = refOf(a[1]) ? transformOperator(s, refOf(a[1])) : null;
  const rep = refOf(ma[1]);
  // IfcShapeRepresentation(ContextOfItems, RepresentationIdentifier, RepresentationType, Items)
  const items = refsOf(argsOf(s, rep)[3]);
  return { map, m: target ? mul(target, origin) : origin, items };
}

function bakeMapped(g: Geo, id: ExpressId): ItemMesh[] {
  const info = mappedInfo(g, id);
  if (!info) return [];
  const out: ItemMesh[] = [];
  for (const it of info.items)
    for (const p of evalItem(g, it)) out.push({ mesh: transformMesh(p.mesh, info.m), prism: p.prism ? { ...p.prism, m: mul(info.m, p.prism.m) } : null, colorChain: [...(p.colorChain ?? []), it], ...(p.open ? { open: true } : {}) });
  return out;
}
