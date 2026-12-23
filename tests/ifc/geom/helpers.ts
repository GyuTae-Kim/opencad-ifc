/** 형상 시험 도우미: 공통 머리(맥락·배치), 제품 하나 만들기, 배치 결과의 부피·넓이 */
import type { ExpressId, GeometryBatch, MeshBuffer, SchemaId } from '../../../src/contracts';
import { buildProducts, planProductJob, resetGeometrySession } from '../../../src/ifc/geom';
import type { GeomOptions } from '../../../src/ifc/geom/util';
import { meshArea, meshVolume } from '../../../src/kernel/analysis';
import { FakeStore, ifc } from './fakeStore';

/** #1~#9: 원점·축·맥락·원점 배치 */
export const BASE = `
#1=IFCCARTESIANPOINT((0.,0.,0.));
#2=IFCDIRECTION((0.,0.,1.));
#3=IFCDIRECTION((1.,0.,0.));
#4=IFCAXIS2PLACEMENT3D(#1,$,$);
#5=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#4,$);
#6=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#5,$,.MODEL_VIEW.,$);
#7=IFCLOCALPLACEMENT($,#4);
#8=IFCDIRECTION((0.,1.,0.));
#9=IFCAXIS2PLACEMENT2D(#10,$);
#10=IFCCARTESIANPOINT((0.,0.));
`;

/** 제품 #100(표현 #101·#102)이 itemIds 항목을 Body로 갖는 본문 */
export function product(items: string, itemIds: string, opts: { cls?: string; placement?: string; id?: number; repType?: string } = {}): string {
  const id = opts.id ?? 100;
  const cls = opts.cls ?? 'IFCBUILDINGELEMENTPROXY';
  return `
#${id}=${cls}('g${id}',$,'P${id}',$,$,${opts.placement ?? '#7'},#${id + 1},$,$);
#${id + 1}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${id + 2}));
#${id + 2}=IFCSHAPEREPRESENTATION(#6,'Body','${opts.repType ?? 'SweptSolid'}',(${itemIds}));
${items}`;
}

/** 앱의 제품당 시간 한도(50 ms)는 시험에서 쓰지 않는다: 느린 CI에서 형상이 맞아도 시간 알림으로 실패한다(57차). 한도를 보는 시험만 budgetMs를 준다 */
export const M: GeomOptions = { lengthToMetre: 1, angleToRad: Math.PI / 180, shift: [0, 0, 0], budgetMs: 1e6 };

export function run(body: string, schema: SchemaId = 'IFC4', opts: Partial<GeomOptions> = {}, ids: ExpressId[] = [100]) {
  const store = new FakeStore(ifc(schema, BASE + body));
  resetGeometrySession(store);
  const ctx: GeomOptions = { ...M, ...opts };
  const jobs = ids.map((id) => planProductJob(store, id, ctx)).filter((j) => !!j);
  const batch = buildProducts(store, jobs, ctx);
  return { store, ctx, jobs, batch };
}

function det3(m: Float64Array): number {
  return m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) + m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!);
}

export function meshOf(batch: GeometryBatch, key: string, extra: MeshBuffer[] = []): MeshBuffer {
  const m = batch.meshes.find((x) => x.key === key) ?? extra.find((x) => x.key === key);
  if (!m) throw new Error(`mesh ${key} missing`);
  return m;
}

/** 제품 조각들의 부피 합(공유 그물은 행렬식을 곱한다) */
export function volumeOf(batch: GeometryBatch, id: ExpressId = 100, extra: MeshBuffer[] = []): number {
  const p = batch.products.find((x) => x.id === id);
  if (!p) throw new Error(`product ${id} missing`);
  let v = 0;
  for (const piece of p.pieces) {
    const m = meshOf(batch, piece.mesh, extra);
    v += meshVolume(m.positions, m.indices) * (piece.matrix ? det3(piece.matrix) : 1);
  }
  return v;
}

export function areaOf(batch: GeometryBatch, id: ExpressId = 100): number {
  const p = batch.products.find((x) => x.id === id)!;
  let a = 0;
  for (const piece of p.pieces) {
    const m = meshOf(batch, piece.mesh);
    a += meshArea(m.positions, m.indices);
  }
  return a;
}

export function productOf(batch: GeometryBatch, id: ExpressId = 100) {
  const p = batch.products.find((x) => x.id === id);
  if (!p) throw new Error(`product ${id} missing`);
  return p;
}

export function closedOf(batch: GeometryBatch, id: ExpressId = 100): boolean[] {
  return productOf(batch, id).pieces.map((pc) => meshOf(batch, pc.mesh).closed);
}
