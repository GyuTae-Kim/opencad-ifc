/**
 * 실제 저장소(src/ifc/parse openIfc — 생성된 IFC2X3·IFC4·IFC4X3 스키마 표)로 형상 계층을 돌려 본다.
 * 대역(fakeStore)이 가정한 이름 찾기·하위형·역참조가 실제 구현과 맞는지 확인한다.
 */
import { describe, expect, it } from 'vitest';
import type { SchemaId } from '../../../src/contracts';
import { buildProducts, planProductJob, readUnits, resetGeometrySession } from '../../../src/ifc/geom';
import { openIfc } from '../../../src/ifc/parse';
import { ifc } from './fakeStore';
import { BASE, closedOf, product, productOf, volumeOf } from './helpers';

const close = (a: number, b: number, rel: number) => expect(Math.abs(a - b) / Math.abs(b)).toBeLessThan(rel);

async function realRun(schema: SchemaId, body: string, ids: number[] = [100]) {
  const { store } = await openIfc(new TextEncoder().encode(ifc(schema, BASE + body)));
  resetGeometrySession(store);
  const units = readUnits(store);
  const ctx = { ...units, shift: [0, 0, 0] as [number, number, number], model: 1 };
  const jobs = ids.map((id) => planProductJob(store, id, ctx)).filter((j) => !!j);
  return { store, jobs, batch: buildProducts(store, jobs, ctx) };
}

const WALL = `#110=IFCEXTRUDEDAREASOLID(#111,#4,#2,3.);
#111=IFCRECTANGLEPROFILEDEF(.AREA.,$,#112,4.,0.2);
#112=IFCAXIS2PLACEMENT2D(#113,$);
#113=IFCCARTESIANPOINT((2.,0.1));
#190=IFCRELVOIDSELEMENT('gv',$,$,$,#100,#200);
#200=IFCOPENINGELEMENT('go',$,'O',$,$,#201,#203,$,$);
#201=IFCLOCALPLACEMENT(#7,#202);
#202=IFCAXIS2PLACEMENT3D(#204,#205,#3);
#204=IFCCARTESIANPOINT((0.,0.3,0.5));
#205=IFCDIRECTION((0.,-1.,0.));
#203=IFCPRODUCTDEFINITIONSHAPE($,$,(#206));
#206=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#207));
#207=IFCEXTRUDEDAREASOLID(#208,#4,#2,0.5);
#208=IFCRECTANGLEPROFILEDEF(.AREA.,$,#209,1.,2.);
#209=IFCAXIS2PLACEMENT2D(#210,$);
#210=IFCCARTESIANPOINT((2.,1.));`;

describe('실제 저장소(openIfc)', () => {
  it('IFC4 벽 + 개구부(이름으로 찾는 ObjectPlacement·Representation·RelatingBuildingElement)', async () => {
    const { batch, jobs } = await realRun('IFC4', product(WALL, '#110', { cls: 'IFCWALL' }));
    expect(jobs[0]!.openings.length).toBe(1);
    close(volumeOf(batch), 2.0, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
    expect(productOf(batch).status).toBe('ok');
    expect(batch.model).toBe(1);
  });

  it('IFC2X3 mm 단위 + 스타일 지정 + 형식에서 물려받은 재질 색 + 사상 항목', async () => {
    const body = `
#40=IFCPROJECT('gp',$,'P',$,$,$,$,(#5),#41);
#41=IFCUNITASSIGNMENT((#42));
#42=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#150=IFCREPRESENTATIONMAP(#4,#151);
#151=IFCSHAPEREPRESENTATION(#6,'Body','SweptSolid',(#152));
#152=IFCEXTRUDEDAREASOLID(#153,#4,#2,1000.);
#153=IFCRECTANGLEPROFILEDEF(.AREA.,$,#154,1000.,1000.);
#154=IFCAXIS2PLACEMENT2D(#155,$);
#155=IFCCARTESIANPOINT((500.,500.));
#70=IFCSTYLEDITEM(#103,(#71),$);
#71=IFCPRESENTATIONSTYLEASSIGNMENT((#72));
#72=IFCSURFACESTYLE($,.BOTH.,(#73));
#73=IFCSURFACESTYLERENDERING(#74,0.5,$,$,$,$,$,$,.NOTDEFINED.);
#74=IFCCOLOURRGB($,1.,0.,0.);
#80=IFCRELASSOCIATESMATERIAL('gm',$,$,$,(#90),#84);
#84=IFCMATERIAL('steel');
#85=IFCMATERIALDEFINITIONREPRESENTATION($,$,(#86),#84);
#86=IFCSTYLEDREPRESENTATION(#6,'Style','Material',(#87));
#87=IFCSTYLEDITEM($,(#88),$);
#88=IFCPRESENTATIONSTYLEASSIGNMENT((#89));
#89=IFCSURFACESTYLE($,.BOTH.,(#91));
#91=IFCSURFACESTYLESHADING(#92);
#92=IFCCOLOURRGB($,0.,0.,1.);
#90=IFCCOLUMNTYPE('gt',$,'T',$,$,$,$,$,$,.COLUMN.);
#93=IFCRELDEFINESBYTYPE('gd',$,$,$,(#110),#90);
${product(`#103=IFCMAPPEDITEM(#150,#104);
#104=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#1,2.,$);`, '#103', { repType: 'MappedRepresentation' })}
${product(`#113=IFCMAPPEDITEM(#150,#114);
#114=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#115,$,$);
#115=IFCCARTESIANPOINT((5000.,0.,0.));`, '#113', { id: 110, cls: 'IFCCOLUMN', repType: 'MappedRepresentation' })}`;
    const { batch, jobs } = await realRun('IFC2X3', body, [100, 110]);
    expect(jobs[0]!.colors).toEqual([[103, [1, 0, 0, 0.5]]]);
    expect(jobs[1]!.colors).toEqual([[113, [0, 0, 1, 1]]]);
    expect(batch.meshes.filter((m) => m.key.startsWith('rm')).length).toBe(1);
    close(volumeOf(batch, 100), 8, 1e-6);
    close(volumeOf(batch, 110), 1, 1e-6);
    expect(Array.from(productOf(batch, 110).bbox)).toEqual([5, 0, 0, 6, 1, 1]);
  });

  it('IFC4X3 삼각 면 모임(TagList가 붙은 점 목록)', async () => {
    const body = product(
      `#103=IFCTRIANGULATEDFACESET(#104,$,.T.,((1,3,2),(1,4,3),(1,2,4),(2,3,4)),$);
#104=IFCCARTESIANPOINTLIST3D(((0.,0.,0.),(1.,0.,0.),(0.,1.,0.),(0.,0.,1.)),$);`,
      '#103',
      { repType: 'Tessellation' },
    );
    const { batch } = await realRun('IFC4X3', body);
    close(volumeOf(batch), 1 / 6, 1e-6);
    expect(closedOf(batch)).toEqual([true]);
  });
});
