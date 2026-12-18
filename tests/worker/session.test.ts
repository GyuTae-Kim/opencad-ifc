import { describe, expect, it } from 'vitest';
import type { ElementInfo, FromGeom, FromModel, GeometryBatch, ModelIndexData } from '../../src/contracts';
import { ModelSession } from '../../src/worker/session';
import { zip } from '../ifc/parse/zip';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/** 22자 GlobalId(첫 글자 0) */
const g = (n: number) => '0' + String(n).padStart(21, '0');

/** 1층에 벽(문 개구부 하나)과 바닥 슬래브가 있는 작은 IFC4 파일(mm 단위) */
export const SAMPLE = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('sample.ifc','2026-12-09T00:00:00',(''),(''),'OpenCAD','OpenCAD','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('${g(1)}',$,'Sample project',$,$,$,$,(#20),#10);
#10=IFCUNITASSIGNMENT((#11,#12));
#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#12=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);
#21=IFCAXIS2PLACEMENT3D(#22,$,$);
#22=IFCCARTESIANPOINT((0.,0.,0.));
#23=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#20,$,.MODEL_VIEW.,$);
#24=IFCDIRECTION((0.,0.,1.));
#30=IFCSITE('${g(30)}',$,'Site',$,$,#31,$,$,.ELEMENT.,$,$,$,$,$);
#31=IFCLOCALPLACEMENT($,#21);
#40=IFCBUILDING('${g(40)}',$,'Building',$,$,#41,$,$,.ELEMENT.,$,$,$);
#41=IFCLOCALPLACEMENT(#31,#21);
#50=IFCBUILDINGSTOREY('${g(50)}',$,'1F',$,$,#51,$,$,.ELEMENT.,0.);
#51=IFCLOCALPLACEMENT(#41,#21);
#60=IFCRELAGGREGATES('${g(60)}',$,$,$,#1,(#30));
#61=IFCRELAGGREGATES('${g(61)}',$,$,$,#30,(#40));
#62=IFCRELAGGREGATES('${g(62)}',$,$,$,#40,(#50));
#100=IFCWALL('${g(100)}',$,'Wall-01',$,$,#101,#110,$,.STANDARD.);
#101=IFCLOCALPLACEMENT(#51,#21);
#110=IFCPRODUCTDEFINITIONSHAPE($,$,(#111));
#111=IFCSHAPEREPRESENTATION(#23,'Body','SweptSolid',(#112));
#112=IFCEXTRUDEDAREASOLID(#113,#21,#24,3000.);
#113=IFCRECTANGLEPROFILEDEF(.AREA.,$,#114,5000.,200.);
#114=IFCAXIS2PLACEMENT2D(#115,$);
#115=IFCCARTESIANPOINT((2500.,100.));
#120=IFCRELCONTAINEDINSPATIALSTRUCTURE('${g(120)}',$,$,$,(#100,#200),#50);
#130=IFCPROPERTYSET('${g(130)}',$,'Pset_WallCommon',$,(#131));
#131=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.T.),$);
#132=IFCRELDEFINESBYPROPERTIES('${g(132)}',$,$,$,(#100),#130);
#150=IFCOPENINGELEMENT('${g(150)}',$,'Door opening',$,$,#151,#160,$,.OPENING.);
#151=IFCLOCALPLACEMENT(#101,#152);
#152=IFCAXIS2PLACEMENT3D(#153,$,$);
#153=IFCCARTESIANPOINT((1000.,-10.,0.));
#160=IFCPRODUCTDEFINITIONSHAPE($,$,(#161));
#161=IFCSHAPEREPRESENTATION(#23,'Body','SweptSolid',(#162));
#162=IFCEXTRUDEDAREASOLID(#163,#21,#24,2100.);
#163=IFCRECTANGLEPROFILEDEF(.AREA.,$,#164,1000.,220.);
#164=IFCAXIS2PLACEMENT2D(#165,$);
#165=IFCCARTESIANPOINT((500.,110.));
#170=IFCRELVOIDSELEMENT('${g(170)}',$,$,$,#100,#150);
#200=IFCSLAB('${g(200)}',$,'Slab-01',$,$,#201,#210,$,.FLOOR.);
#201=IFCLOCALPLACEMENT(#51,#202);
#202=IFCAXIS2PLACEMENT3D(#203,$,$);
#203=IFCCARTESIANPOINT((0.,0.,-200.));
#210=IFCPRODUCTDEFINITIONSHAPE($,$,(#211));
#211=IFCSHAPEREPRESENTATION(#23,'Body','SweptSolid',(#212));
#212=IFCEXTRUDEDAREASOLID(#213,#21,#24,200.);
#213=IFCRECTANGLEPROFILEDEF(.AREA.,$,#214,5000.,5000.);
#214=IFCAXIS2PLACEMENT2D(#215,$);
#215=IFCCARTESIANPOINT((2500.,2500.));
ENDSEC;
END-ISO-10303-21;
`;

type Msg = FromModel | FromGeom;

function harness() {
  const out: Msg[] = [];
  const session = new ModelSession((m) => out.push(m));
  return { out, session };
}

const bytesOf = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

async function openSample(text = SAMPLE) {
  const h = harness();
  await h.session.receive({ t: 'open', req: 1, model: 7, name: 'sample.ifc', bytes: bytesOf(text), opts: { geometry: true } });
  return h;
}

describe('model worker session (real parse · model · geom · write)', () => {
  it('opens: index first, then geometry batches, then geometryDone', async () => {
    const { out } = await openSample();
    const kinds = out.map((m) => m.t).filter((t) => t !== 'progress');
    expect(kinds[0]).toBe('index');
    expect(kinds.at(-1)).toBe('geometryDone');
    const index = (out.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
    expect(index.schema).toBe('IFC4');
    expect(index.model).toBe(7);
    expect(index.lengthUnit.toMetre).toBeCloseTo(0.001);
    expect(index.storeys.map((s) => [s.name, s.elevation])).toEqual([['1F', 0]]);
    expect(index.shift).toEqual([0, 0, 0]);
    const batches = out.filter((m): m is { t: 'batch'; batch: GeometryBatch } => m.t === 'batch').map((m) => m.batch);
    const products = batches.flatMap((b) => b.products);
    expect(products.map((p) => p.id).sort((a, b) => a - b)).toEqual([100, 200]); // 개구부는 따로 그리지 않는다
    for (const p of products) {
      expect(p.status).not.toBe('failed');
      expect(p.pieces.length).toBeGreaterThan(0);
    }
    const meshes = batches.flatMap((b) => b.meshes);
    expect(meshes.every((m) => m.indices.length > 0 && m.positions.length > 0)).toBe(true);
    const done = out.at(-1) as { t: 'geometryDone'; products: number; failed: number };
    expect(done).toMatchObject({ products: 2, failed: 0 });
  });

  it('answers element, search and raw queries', async () => {
    const h = await openSample();
    h.out.length = 0;
    await h.session.receive({ t: 'query', req: 2, q: { q: 'element', id: 100 } });
    const info = (h.out[0] as { value: ElementInfo }).value;
    expect(info.name).toBe('Wall-01');
    const pset = info.sets.find((s) => s.name === 'Pset_WallCommon');
    expect(pset?.props.find((p) => p.name === 'IsExternal')?.value).toEqual({ k: 'bool', v: true });
    await h.session.receive({ t: 'query', req: 3, q: { q: 'search', filter: { k: 'prop', pset: 'Pset_WallCommon', prop: 'IsExternal', op: '=', value: true } } });
    expect(Array.from((h.out[1] as { value: Uint32Array }).value)).toEqual([100]);
    await h.session.receive({ t: 'query', req: 4, q: { q: 'raw', id: 131 } });
    expect(h.out[2]).toMatchObject({ t: 'result', value: expect.stringContaining("IFCPROPERTYSINGLEVALUE('IsExternal'") });
  });

  it('saves byte-identical without edits, and keeps an edit through save and reopen', async () => {
    const h = await openSample();
    h.out.length = 0;
    await h.session.receive({ t: 'save', req: 5, opts: { zip: false, touchHeader: false } });
    const saved = h.out.find((m) => m.t === 'saved') as { file: Blob; report: { problems: unknown[] } };
    expect(new TextDecoder().decode(await saved.file.arrayBuffer())).toBe(SAMPLE);

    await h.session.receive({ t: 'edit', req: 6, cmd: { c: 'setAttr', targets: [100], attr: 'Name', value: '外墙-01' } });
    const changed = h.out.find((m) => m.t === 'changed') as { summary: { dirty: boolean; undo?: string } };
    expect(changed.summary.dirty).toBe(true);
    await h.session.receive({ t: 'query', req: 7, q: { q: 'element', id: 100 } });
    expect((h.out.at(-1) as { value: ElementInfo }).value.name).toBe('外墙-01');

    await h.session.receive({ t: 'save', req: 8, opts: { zip: false, touchHeader: true } });
    const edited = h.out.filter((m) => m.t === 'saved').at(-1) as { file: Blob; report: { problems: unknown[] } };
    expect(edited.report.problems).toEqual([]);
    const text = new TextDecoder().decode(await edited.file.arrayBuffer());
    expect(text).toContain('\\X2\\59165899\\X0\\-01'); // 外墙 → \X2\5916 5899\X0\

    const again = await openSample(text);
    again.out.length = 0;
    await again.session.receive({ t: 'query', req: 9, q: { q: 'element', id: 100 } });
    expect((again.out[0] as { value: ElementInfo }).value.name).toBe('外墙-01');
  });

  it('turns open warnings into coded diagnostics with file text only (two IFC files in a ZIP, an unofficial schema name)', async () => {
    const h = harness();
    const model = SAMPLE.replace("FILE_SCHEMA(('IFC4'));", "FILE_SCHEMA(('IFC4X1'));");
    const bytes = zip([
      { name: 'old/small.ifc', data: enc(SAMPLE.slice(0, 600)) },
      { name: 'model.ifc', data: enc(model) },
    ]);
    await h.session.receive({ t: 'open', req: 3, model: 2, name: 'pack.ifczip', bytes: bytes.slice().buffer as ArrayBuffer, opts: { geometry: false } });
    const index = (h.out.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
    expect(index.diagnostics.find((d) => d.code === 'zip-multiple')).toEqual({ code: 'zip-multiple', level: 'warn', count: 2, detail: 'model.ifc' });
    expect(index.diagnostics.find((d) => d.code === 'schema-alias')).toEqual({ code: 'schema-alias', level: 'warn', detail: 'IFC4X1' });
    // 워커의 한국어 문장은 진단에 싣지 않는다(화면 표가 코드로 글을 고르고 언어마다 옮긴다)
    expect(index.diagnostics.filter((d) => /[가-힣]/.test(d.detail ?? ''))).toEqual([]);
  });

  it('reports a clear error for a non-IFC file and stops on cancel', async () => {
    const h = harness();
    await h.session.receive({ t: 'open', req: 10, model: 1, name: 'x.txt', bytes: bytesOf('hello'), opts: { geometry: true } });
    expect(h.out.at(-1)).toMatchObject({ t: 'error', req: 10 });
    expect((h.out.at(-1) as { code: string }).code).not.toBe('internal');

    const c = harness();
    const run = c.session.receive({ t: 'open', req: 11, model: 1, name: 's.ifc', bytes: bytesOf(SAMPLE), opts: { geometry: true } });
    void c.session.receive({ t: 'cancel', req: 11 });
    await run;
    expect(c.out.some((m) => m.t === 'geometryDone')).toBe(false);
    expect(c.out.at(-1)).toMatchObject({ t: 'error', req: 11, code: 'cancelled' });
  });
});

describe('sample house (public/samples)', () => {
  it('opens every element with geometry and the expected structure', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(new URL('../../public/samples/opencad-sample-house.ifc', import.meta.url), 'utf8');
    const { out } = await openSample(text);
    const index = (out.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
    expect(index.storeys.map((s) => [s.name, s.elevation])).toEqual([['1F', 0], ['2F', 3]]);
    const counts = Object.fromEntries(index.classes.map((c) => [c.name.toUpperCase(), c.count]));
    expect(counts).toMatchObject({ IFCWALL: 8, IFCSLAB: 3, IFCWINDOW: 12, IFCDOOR: 1, IFCSPACE: 2 });
    const products = out.filter((m): m is { t: 'batch'; batch: GeometryBatch } => m.t === 'batch').flatMap((m) => m.batch.products);
    expect(products).toHaveLength(8 + 3 + 12 + 1 + 2);
    expect(products.filter((p) => p.status !== 'ok').map((p) => p.id)).toEqual([]);
    expect(out.at(-1)).toMatchObject({ t: 'geometryDone', failed: 0 });
  });
});
