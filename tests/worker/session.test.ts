import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ElementInfo, FromGeom, FromModel, GeometryBatch, ModelIndexData, PlanSymbols, ScheduleResult, ScheduleSpec } from '../../src/contracts';
import { openIfc } from '../../src/ifc/parse';
import { ModelSession } from '../../src/worker/session';
import { planCutZ } from '../../src/app/section';
import { zip } from '../ifc/parse/zip';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

// 해석기는 그대로 쓰고, 메모리 부족 시험만 한 번 할당 실패를 던지게 한다
vi.mock('../../src/ifc/parse', async (orig) => {
  const m = await orig<typeof import('../../src/ifc/parse')>();
  return { ...m, openIfc: vi.fn(m.openIfc) };
});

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
    const changed = h.out.find((m) => m.t === 'changed') as { summary: { dirty: boolean; undo?: string; names?: Map<number, string> } };
    expect(changed.summary.dirty).toBe(true);
    // 바뀐 이름은 답에 함께 온다(25차)
    expect(changed.summary.names).toEqual(new Map([[100, '外墙-01']]));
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

describe('형상과 측정·Qto가 같은 길이 단위(4차)', () => {
  // 형상 배율을 형상 쪽 도우미(IfcProject만 보고 배율이 깨진 환산 단위는 1)로 따로 읽어, 모형 단위(속성·Qto·측정 글)와 어긋났다.
  // 측정 글은 장면 길이(m)를 모형 단위로 나누므로 높이 3000 ft 벽을 재면 3000 m → 「9842.520 ft」로 보였다
  const FOOT_ZERO = SAMPLE.replace(
    '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    `#11=IFCCONVERSIONBASEDUNIT(#13,.LENGTHUNIT.,'FOOT',#14);
#13=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);
#14=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.),#15);
#15=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);`,
  );
  // IFC4는 IfcProject.UnitsInContext를 비워 둘 수 있다 — 모형 쪽은 파일의 단위 지정(mm)을 쓰고 형상 쪽은 1(m)로 두었다
  const NO_PROJECT_UNITS = SAMPLE.replace("'Sample project',$,$,$,$,(#20),#10);", "'Sample project',$,$,$,$,(#20),$);");

  it.each([
    ['환산 배율이 0인 피트 단위', FOOT_ZERO, 'ft', 0.3048],
    ['IfcProject에 단위 지정이 없는 mm 파일', NO_PROJECT_UNITS, 'mm', 0.001],
  ])('%s: 벽 높이(3000)가 모형 단위로 그려진다', async (_, text, name, toMetre) => {
    expect(text).not.toBe(SAMPLE);
    const { out } = await openSample(text);
    const index = (out.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
    expect(index.lengthUnit.name).toBe(name);
    expect(index.lengthUnit.toMetre).toBeCloseTo(toMetre, 12);
    // 8차: 모형이 넓이 단위(AREAUNIT)를 정하지 않았으면 면적 측정 글도 속성 칸 Qto 넓이와 같은 SI 기본(m²) — 길이 단위의 제곱이 아니다
    expect(index.areaUnit).toEqual({ name: 'm²', toSquareMetre: 1 });
    const wall = out.filter((m): m is { t: 'batch'; batch: GeometryBatch } => m.t === 'batch').flatMap((m) => m.batch.products).find((p) => p.id === 100)!;
    // 고치기 전: 3000(장면 m) — 측정하면 모형 단위로 3000 / toMetre
    expect(wall.bbox[5]! - wall.bbox[2]!).toBeCloseTo(3000 * toMetre, 3);
  });
});

describe('개체를 만들거나 지운 편집의 저장 검사(5차)', () => {
  // 저장 검사(validateOutput)가 기대 개체 수를 「저장소 개체 수 − 지운 수 + 만든 수」로 셌는데, 실제 저장소(parse)의 개체 수는 편집 덧층을 이미 따른다 —
  // 만든·지운 개체를 두 번 세어, 속성을 더하거나 빼고 분류를 달거나 IFC2X3 이름을 바꾸기만 해도 저장 보고에
  // 「확인할 것: 개체 수가 맞지 않습니다(예상 53, 실제 52)」가 떴고, 문제가 있다고 보아 저장한 지점을 기록하지 않았다
  const saveOf = async (h: ReturnType<typeof harness>, req: number) => {
    await h.session.receive({ t: 'save', req, opts: { zip: false, touchHeader: false } });
    return h.out.filter((m): m is Extract<Msg, { t: 'saved' }> => m.t === 'saved').at(-1)!;
  };

  it('속성 빼기·더하기·분류 달기 뒤 저장에 거짓 경고가 없다', async () => {
    const h = await openSample();
    // 세트의 마지막 속성을 빼면 세트와 관계를 지운다
    await h.session.receive({ t: 'edit', req: 2, cmd: { c: 'deleteProp', targets: [100], pset: 'Pset_WallCommon', prop: 'IsExternal' } });
    let saved = await saveOf(h, 3);
    expect(saved.report.deleted).toBeGreaterThan(0);
    expect(saved.report.problems).toEqual([]); // 고치기 전: 지운 수를 두 번 빼 예상이 실제보다 적었다

    await h.session.receive({
      t: 'edit',
      req: 4,
      cmd: { c: 'setProp', targets: [100], pset: 'Pset_WallCommon', prop: 'Note', value: { type: 'IFCLABEL', value: '외벽 建筑 😀' }, scope: 'occurrence' },
    });
    saved = await saveOf(h, 5);
    expect(saved.report.created).toBeGreaterThan(0);
    expect(saved.report.problems).toEqual([]);

    await h.session.receive({ t: 'edit', req: 6, cmd: { c: 'classify', targets: [200], system: { name: 'Uniclass 2015' }, ref: { identification: 'Pr_20_93' } } });
    saved = await saveOf(h, 7);
    expect(saved.report.problems).toEqual([]);
    const reopened = await openSample(new TextDecoder().decode(await saved.file.arrayBuffer()));
    reopened.out.length = 0;
    await reopened.session.receive({ t: 'query', req: 8, q: { q: 'element', id: 100 } });
    const pset = (reopened.out[0] as { value: ElementInfo }).value.sets.find((s) => s.name === 'Pset_WallCommon')!;
    expect(pset.props.map((p) => [p.name, p.value])).toEqual([['Note', { k: 'text', v: '외벽 建筑 😀' }]]);
  });

  it('속성 하나를 더하기만 해도 — 「개체 수가 맞지 않습니다(예상 53, 실제 52)」가 뜨던 것', async () => {
    const h = await openSample();
    await h.session.receive({
      t: 'edit',
      req: 2,
      cmd: { c: 'setProp', targets: [100], pset: 'Pset_WallCommon', prop: 'Note', value: { type: 'IFCLABEL', value: 'x' }, scope: 'occurrence' },
    });
    const saved = await saveOf(h, 3);
    expect(saved.report).toMatchObject({ created: 1, deleted: 0, problems: [] });
  });

  it('저장한 지점을 기록해, 저장 뒤 되돌리면 「고친 내용 있음」이다', async () => {
    const h = await openSample();
    await h.session.receive({
      t: 'edit',
      req: 2,
      cmd: { c: 'setProp', targets: [100], pset: 'Pset_WallCommon', prop: 'Note', value: { type: 'IFCLABEL', value: 'x' }, scope: 'occurrence' },
    });
    await h.session.receive({ t: 'markSaved', req: 30, rev: (await saveOf(h, 3)).rev });
    expect(h.out.at(-1)).toEqual({ t: 'result', req: 30, value: false });
    await h.session.receive({ t: 'undo', req: 4 });
    const changed = h.out.filter((m): m is Extract<Msg, { t: 'changed' }> => m.t === 'changed').at(-1)!;
    // 고치기 전: false — 저장한 파일에는 속성이 있는데 되돌린 상태를 원본과 같다고 보아 닫을 때 묻지 않았다
    expect(changed.summary.dirty).toBe(true);
    // 속성만 바뀌었으면 이름을 싣지 않는다
    expect(changed.summary).not.toHaveProperty('names');
  });

  it('IFC2X3 이름 바꾸기(고친 이력 개체를 새로 만듦)도 거짓 경고가 없다', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(new URL('../ifc/write/fixtures/wall-ifc2x3.ifc', import.meta.url), 'utf8');
    const h = await openSample(text);
    await h.session.receive({ t: 'edit', req: 2, cmd: { c: 'setAttr', targets: [20], attr: 'Name', value: '외벽-01' } });
    const saved = await saveOf(h, 3);
    expect(saved.report.created).toBe(3);
    expect(saved.report.problems).toEqual([]);
  });
});

describe('out of memory', () => {
  it('reports a failed allocation as code memory (the app shows the memory reason), other errors stay internal', async () => {
    // 6차: 전에는 code internal이라 앱이 「파일을 열지 못했습니다: Array buffer allocation failed」처럼 엔진 글만 보였다
    const fail = async (e: Error) => {
      vi.mocked(openIfc).mockImplementationOnce(async () => {
        throw e;
      });
      const { out, session } = harness();
      await session.receive({ t: 'open', req: 1, model: 1, name: 'big.ifc', bytes: bytesOf(SAMPLE), opts: { geometry: true } });
      return out.at(-1);
    };
    for (const message of ['Array buffer allocation failed', 'Map maximum size exceeded', 'Invalid string length', 'Invalid typed array length: 4294967296', 'Out of memory'])
      expect(await fail(new RangeError(message)), message).toEqual({ t: 'error', req: 1, code: 'memory', message });
    const internal = Object.assign(new Error('allocation size overflow'), { name: 'InternalError' });
    expect(await fail(internal)).toEqual({ t: 'error', req: 1, code: 'memory', message: 'allocation size overflow' });
    // 호출 깊이 넘침·엔진 버그 글은 메모리 까닭이 아니다
    expect(await fail(new RangeError('Maximum call stack size exceeded'))).toMatchObject({ code: 'internal' });
    expect(await fail(new RangeError('toFixed() digits argument must be between 0 and 100'))).toMatchObject({ code: 'internal' });
    // 음수 길이는 망가진 자료의 쓰레기 길이라 메모리 까닭이 아니다(SKP oom.ts와 같은 판단)
    expect(await fail(new RangeError('Invalid typed array length: -1'))).toMatchObject({ code: 'internal' });
    expect(await fail(new RangeError('Invalid array length: -12'))).toMatchObject({ code: 'internal' });
    expect(await fail(new TypeError("Cannot read properties of undefined (reading 'x')"))).toMatchObject({ code: 'internal' });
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

/**
 * 두 층(1F·2F)에 바닥 슬래브가 하나씩 있는 IFC4(mm). building: 건물 배치 높이, place: 층 배치의 자기 높이(건물 기준),
 * elev: 층 Elevation 속성 글($ = 없음), slab: 슬래브 윗면의 층 좌표 높이(슬래브는 그 아래로 두께 200 — 윗면이 층 바닥)
 */
function storeyFile(o: { building: number; place: [number, number]; elev: [string, string]; slab: [number, number] }): string {
  const lines = [
    `#1=IFCPROJECT('${g(1)}',$,'Storeys',$,$,$,$,(#20),#10);`,
    '#10=IFCUNITASSIGNMENT((#11,#12));',
    '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    '#12=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);',
    "#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);",
    '#21=IFCAXIS2PLACEMENT3D(#22,$,$);',
    '#22=IFCCARTESIANPOINT((0.,0.,0.));',
    "#23=IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#20,$,.MODEL_VIEW.,$);",
    '#24=IFCDIRECTION((0.,0.,1.));',
    `#30=IFCSITE('${g(30)}',$,'Site',$,$,#31,$,$,.ELEMENT.,$,$,$,$,$);`,
    '#31=IFCLOCALPLACEMENT($,#21);',
    `#40=IFCBUILDING('${g(40)}',$,'Building',$,$,#41,$,$,.ELEMENT.,$,$,$);`,
    '#41=IFCLOCALPLACEMENT(#31,#42);',
    '#42=IFCAXIS2PLACEMENT3D(#43,$,$);',
    `#43=IFCCARTESIANPOINT((0.,0.,${o.building}.));`,
    `#80=IFCRELAGGREGATES('${g(80)}',$,$,$,#1,(#30));`,
    `#81=IFCRELAGGREGATES('${g(81)}',$,$,$,#30,(#40));`,
    `#82=IFCRELAGGREGATES('${g(82)}',$,$,$,#40,(#50,#60));`,
    '#90=IFCRECTANGLEPROFILEDEF(.AREA.,$,#91,5000.,5000.);',
    '#91=IFCAXIS2PLACEMENT2D(#92,$);',
    '#92=IFCCARTESIANPOINT((2500.,2500.));',
  ];
  for (const i of [0, 1]) {
    const s = 50 + 10 * i;
    const p = 100 + 10 * i;
    lines.push(
      `#${s}=IFCBUILDINGSTOREY('${g(s)}',$,'${i + 1}F',$,$,#${s + 1},$,$,.ELEMENT.,${o.elev[i]});`,
      `#${s + 1}=IFCLOCALPLACEMENT(#41,#${s + 2});`,
      `#${s + 2}=IFCAXIS2PLACEMENT3D(#${s + 3},$,$);`,
      `#${s + 3}=IFCCARTESIANPOINT((0.,0.,${o.place[i]}.));`,
      `#${p}=IFCSLAB('${g(p)}',$,'Slab-${i + 1}',$,$,#${p + 1},#${p + 5},$,.FLOOR.);`,
      `#${p + 1}=IFCLOCALPLACEMENT(#${s + 1},#${p + 2});`,
      `#${p + 2}=IFCAXIS2PLACEMENT3D(#${p + 3},$,$);`,
      `#${p + 3}=IFCCARTESIANPOINT((0.,0.,${o.slab[i] - 200}.));`,
      `#${p + 5}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${p + 6}));`,
      `#${p + 6}=IFCSHAPEREPRESENTATION(#23,'Body','SweptSolid',(#${p + 7}));`,
      `#${p + 7}=IFCEXTRUDEDAREASOLID(#90,#21,#24,200.);`,
      `#${130 + i}=IFCRELCONTAINEDINSPATIALSTRUCTURE('${g(130 + i)}',$,$,$,(#${p}),#${s});`,
    );
  }
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('storeys.ifc','2026-12-21T00:00:00',(''),(''),'OpenCAD','OpenCAD','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${lines.join('\n')}
ENDSEC;
END-ISO-10303-21;
`;
}

describe('먼 곳에 적은 모형의 화면 이동(33차)', () => {
  /** SAMPLE의 벽(5 m × 0.2 m × 3 m)과 슬래브를 (x, y) mm만큼 먼 곳에. where: 측량 좌표를 적는 자리 */
  const [X, Y] = [354231137, 5412876482];
  const far: Record<string, (s: string) => string> = {
    '벽·슬래브의 배치(대지·건물·층은 원점)': (s) => s.replace('#101=IFCLOCALPLACEMENT(#51,#21)', `#101=IFCLOCALPLACEMENT(#51,#300)`).replace('((0.,0.,-200.))', `((${X}.,${Y}.,-200.))`).replace('ENDSEC;\nEND', `#300=IFCAXIS2PLACEMENT3D(#301,$,$);\n#301=IFCCARTESIANPOINT((${X}.,${Y}.,0.));\nENDSEC;\nEND`),
    '단면의 점': (s) => s.replace('((2500.,100.))', `((${X + 2500}.,${Y + 100}.))`).replace('((500.,110.))', `((${X + 500}.,${Y + 110}.))`).replace('((2500.,2500.))', `((${X + 2500}.,${Y + 2500}.))`),
    '맥락의 WorldCoordinateSystem': (s) => s.replace('3,1.E-05,#21,$)', '3,1.E-05,#300,$)').replace('ENDSEC;\nEND', `#300=IFCAXIS2PLACEMENT3D(#301,$,$);\n#301=IFCCARTESIANPOINT((${X}.,${Y}.,0.));\nENDSEC;\nEND`),
  };
  const open = async (text: string) => {
    const { out } = await openSample(text);
    const index = (out.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
    const products = out.filter((m): m is { t: 'batch'; batch: GeometryBatch } => m.t === 'batch').flatMap((m) => m.batch.products);
    return { index, wall: [...products.find((p) => p.id === 100)!.bbox] };
  };
  for (const [where, edit] of Object.entries(far))
    it(`${where}에 측량 좌표를 적어도 화면 좌표가 원점 가까이에 와 크기가 그대로다`, async () => {
      const { index, wall } = await open(edit(SAMPLE));
      // 화면 좌표는 원점에서 10 m 안(float32로 1 µm), 이동을 되돌리면 파일의 자리
      expect(Math.max(...wall.map(Math.abs))).toBeLessThan(10);
      [0, 0, 0, 5, 0.2, 3].forEach((v, i) => expect.soft(wall[i]! + index.shift[i % 3]! - [X / 1000, Y / 1000, 0][i % 3]!, `벽 ${i}`).toBeCloseTo(v, 5));
      expect(index.diagnostics.map((d) => d.code)).toContain('farFromOrigin');
    });

  it('배치의 먼 좌표를 형상이 되돌리는 파일과 원점에서 1 km 안의 모형은 옮기지 않는다', async () => {
    const undone = far['벽·슬래브의 배치(대지·건물·층은 원점)']!(SAMPLE).replace('((2500.,100.))', `((${2500 - X}.,${100 - Y}.))`).replace('((500.,110.))', `((${500 - X}.,${110 - Y}.))`).replace('((2500.,2500.))', `((${2500 - X}.,${2500 - Y}.))`);
    const { index, wall } = await open(undone);
    expect(index.shift).toEqual([0, 0, 0]);
    [0, 0, 0, 5, 0.2, 3].forEach((v, i) => expect.soft(wall[i]!).toBeCloseTo(v, 5));
    expect((await open(SAMPLE.replace('((2500.,100.))', '((902500.,100.))'))).index.shift).toEqual([0, 0, 0]);
  });

  it('WorldCoordinateSystem의 높이는 층 높이와 층 평면을 자르는 높이에도 든다', async () => {
    const { index, wall } = await open(SAMPLE.replace('3,1.E-05,#21,$)', '3,1.E-05,#300,$)').replace('ENDSEC;\nEND', '#300=IFCAXIS2PLACEMENT3D(#301,$,$);\n#301=IFCCARTESIANPOINT((0.,0.,100000.));\nENDSEC;\nEND'));
    expect(wall[2]).toBeCloseTo(100, 6);
    expect(index.storeys.map((s) => s.elevation)).toEqual([100]);
    expect(planCutZ(index.storeys[0]!, index.shift)).toBeCloseTo(101.2, 6);
  });

  it('WorldCoordinateSystem을 돌려 적으면 문 열림 방향도 문의 형상과 함께 돈다', async () => {
    const house = readFileSync(join(import.meta.dirname, '../../public/samples/opencad-sample-house.ifc'), 'utf8');
    const door = Number(/#(\d+)=IFCDOOR\(/.exec(house)![1]);
    const { out, session } = await openSample(house.replace("'Model',3,1.E-05,#3,$);", "'Model',3,1.E-05,#900000,$);\n#900000=IFCAXIS2PLACEMENT3D(#1,$,#900001);\n#900001=IFCDIRECTION((0.,1.,0.));"));
    const box = out.flatMap((m) => (m.t === 'batch' ? m.batch.products : [])).find((p) => p.id === door)!.bbox;
    await session.receive({ t: 'query', req: 9, q: { q: 'planSymbols', ids: Uint32Array.of(door) } });
    const { doors } = (out.find((m) => m.t === 'result' && m.req === 9) as unknown as { value: PlanSymbols }).value;
    // 문짝(너비 1 m, 두께 0.06 m)은 Y를 따라 놓이고 −X로 열린다
    expect([box[3]! - box[0]!, box[4]! - box[1]!].map((v) => Math.round(v * 100) / 100)).toEqual([0.06, 1]);
    expect([doors[0]!.x, doors[0]!.y].flat().map((v) => Math.round(v) + 0)).toEqual([0, 1, -1, 0]);
  });
});

describe('층 바닥 높이 — 층 목록·층 평면 절단·섹션 박스 「범위 입력」이 그려진 형상과 같은 모형 좌표(11차)', () => {
  // 층마다 바닥 슬래브의 윗면(모형 z = 장면 + shift)이 그 층의 바닥이다: 층 목록 높이는 그 값, 층 평면은 그보다 1.2 m 위를 자른다
  const cases: [string, Parameters<typeof storeyFile>[0], [number, number]][] = [
    ['건물을 100 m 올려 둔 파일(층 배치는 건물 기준 0 · 3000, Elevation 0 · 3000)', { building: 100000, place: [0, 3000], elev: ['0.', '3000.'], slab: [0, 0] }, [100, 103]],
    ['건물을 100 m 올리고 층 배치는 건물 원점 그대로, 층 높이는 Elevation과 요소 배치가 싣는 파일', { building: 100000, place: [0, 0], elev: ['0.', '3000.'], slab: [0, 3000] }, [100, 103]],
    ['Elevation이 배치와 다른 기준(해발 50 m 더함)인 파일', { building: 0, place: [0, 3000], elev: ['50000.', '53000.'], slab: [0, 0] }, [0, 3]],
    ['층 배치는 원점 그대로, Elevation이 층 높이를 싣는 파일', { building: 0, place: [0, 0], elev: ['0.', '3000.'], slab: [0, 3000] }, [0, 3]],
    ['Elevation이 없는 파일', { building: 0, place: [0, 3000], elev: ['$', '$'], slab: [0, 0] }, [0, 3]],
    ['Elevation이 없고 건물을 100 m 올려 둔 파일', { building: 100000, place: [0, 3000], elev: ['$', '$'], slab: [0, 0] }, [100, 103]],
  ];
  for (const [title, file, floors] of cases)
    it(title, async () => {
      const { out } = await openSample(storeyFile(file));
      const index = (out.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
      const products = out.filter((m): m is { t: 'batch'; batch: GeometryBatch } => m.t === 'batch').flatMap((m) => m.batch.products);
      const top = (id: number): number => products.find((p) => p.id === id)!.bbox[5]!;
      expect(index.storeys.map((s) => s.name)).toEqual(['1F', '2F']);
      index.storeys.forEach((s, i) => {
        // 층 목록 높이 = 슬래브 윗면의 모형 z(섹션 박스 「범위 입력」 칸과 같은 기준 — 장면 + shift)
        expect.soft(s.elevation, `${s.name} 층 높이`).toBeCloseTo(floors[i]!, 6);
        expect.soft(s.elevation, `${s.name} 층 높이 = 슬래브 윗면`).toBeCloseTo(top(100 + 10 * i) + index.shift[2], 3);
        expect.soft(planCutZ(s, index.shift), `${s.name} 평면 절단`).toBeCloseTo(top(100 + 10 * i) + 1.2, 3);
      });
    });
});

/**
 * 층 여럿에 슬래브가 하나씩 든 IFC4(mm — 13차 일람표 층 차례). building: 건물 배치 높이, place: 층 배치의 건물 기준 높이(null = 층 배치 없음 $),
 * elev: 층 Elevation 글($ = 없음). 슬래브 하나(Slab-Site)는 층이 아니라 건물에 바로 든다(층 칸이 빈 줄)
 */
function storeyRowsFile(storeys: { name: string; place: number | null; elev: string }[], building = 0): string {
  const lines = [
    `#1=IFCPROJECT('${g(1)}',$,'Storeys',$,$,$,$,(#20),#10);`,
    '#10=IFCUNITASSIGNMENT((#11,#12));',
    '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    '#12=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);',
    "#20=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#21,$);",
    '#21=IFCAXIS2PLACEMENT3D(#22,$,$);',
    '#22=IFCCARTESIANPOINT((0.,0.,0.));',
    `#30=IFCSITE('${g(30)}',$,'Site',$,$,#31,$,$,.ELEMENT.,$,$,$,$,$);`,
    '#31=IFCLOCALPLACEMENT($,#21);',
    `#40=IFCBUILDING('${g(40)}',$,'Building',$,$,#41,$,$,.ELEMENT.,$,$,$);`,
    '#41=IFCLOCALPLACEMENT(#31,#42);',
    '#42=IFCAXIS2PLACEMENT3D(#43,$,$);',
    `#43=IFCCARTESIANPOINT((0.,0.,${building}.));`,
    `#80=IFCRELAGGREGATES('${g(80)}',$,$,$,#1,(#30));`,
    `#81=IFCRELAGGREGATES('${g(81)}',$,$,$,#30,(#40));`,
    `#82=IFCRELAGGREGATES('${g(82)}',$,$,$,#40,(${storeys.map((_, i) => `#${1000 + 20 * i}`).join(',')}));`,
    `#900=IFCSLAB('${g(900)}',$,'Slab-Site',$,$,$,$,$,.FLOOR.);`,
    `#901=IFCRELCONTAINEDINSPATIALSTRUCTURE('${g(901)}',$,$,$,(#900),#40);`,
  ];
  storeys.forEach((st, i) => {
    const s = 1000 + 20 * i;
    lines.push(`#${s}=IFCBUILDINGSTOREY('${g(s)}',$,'${st.name}',$,$,${st.place === null ? '$' : `#${s + 1}`},$,$,.ELEMENT.,${st.elev});`);
    if (st.place !== null) lines.push(`#${s + 1}=IFCLOCALPLACEMENT(#41,#${s + 2});`, `#${s + 2}=IFCAXIS2PLACEMENT3D(#${s + 3},$,$);`, `#${s + 3}=IFCCARTESIANPOINT((0.,0.,${st.place}.));`);
    lines.push(`#${s + 10}=IFCSLAB('${g(s + 10)}',$,'Slab-${st.name}',$,$,$,$,$,.FLOOR.);`, `#${s + 11}=IFCRELCONTAINEDINSPATIALSTRUCTURE('${g(s + 11)}',$,$,$,(#${s + 10}),#${s});`);
  });
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('storey-rows.ifc','2026-12-21T00:00:00',(''),(''),'OpenCAD','OpenCAD','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
${lines.join('\n')}
ENDSEC;
END-ISO-10303-21;
`;
}

describe('일람표의 층 줄 차례 — 층 목록·공간 트리와 같은 높이 차례(13차)', () => {
  /** 슬래브 일람표(질의 번호 req) */
  const scheduleOf = async (h: ReturnType<typeof harness>, index: ModelIndexData, req: number, spec: Omit<ScheduleSpec, 'filter'>): Promise<ScheduleResult> => {
    const slab = index.classes.find((c) => c.name.toUpperCase() === 'IFCSLAB')!.cls;
    await h.session.receive({ t: 'query', req, q: { q: 'schedule', spec: { filter: { k: 'class', cls: [slab], subtypes: true }, ...spec } } });
    return (h.out.find((m) => m.t === 'result' && m.req === req) as { value: ScheduleResult }).value;
  };
  const indexOf = (out: Msg[]): ModelIndexData => (out.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
  const byStorey = { groupBy: [{ storey: true as const }], columns: [{ attr: 'Name' }], sum: [] };

  it('층으로 묶으면 낮은 층부터, 높이를 모르는 층은 그 뒤, 층이 없는 줄은 맨 뒤(묶지 않아도 층 열은 같은 차례)', async () => {
    // 파일 차례도 이름 글자순(1F · 2F · Annex · B1 · Roof)도 높이 차례가 아니다
    const h = await openSample(
      storeyRowsFile([
        { name: 'Roof', place: 6000, elev: '6000.' },
        { name: '1F', place: 0, elev: '0.' },
        { name: 'Annex', place: null, elev: '$' },
        { name: 'B1', place: -3000, elev: '-3000.' },
        { name: '2F', place: 3000, elev: '3000.' },
      ]),
    );
    const index = indexOf(h.out);
    expect(index.storeys.map((s) => s.name)).toEqual(['B1', '1F', '2F', 'Roof', 'Annex']);
    // 전에는 층 이름 글자순 [1F, 2F, Annex, B1, Roof, 빈칸]
    const grouped = await scheduleOf(h, index, 2, byStorey);
    expect(grouped.rows.map((r) => r[0])).toEqual(['B1', '1F', '2F', 'Roof', 'Annex', null]);
    expect(grouped.rows.map((r) => r[1])).toEqual(['Slab-B1', 'Slab-1F', 'Slab-2F', 'Slab-Roof', 'Slab-Annex', 'Slab-Site']);
    const flat = await scheduleOf(h, index, 3, { groupBy: [], columns: [{ storey: true }, { attr: 'Name' }], sum: [] });
    expect(flat.rows.map((r) => r[0])).toEqual(['B1', '1F', '2F', 'Roof', 'Annex', null]);
    // 편집(이름 바꾸기) 뒤에도 같은 차례 — 바꾼 층 이름도 그 층 자리에
    await h.session.receive({ t: 'edit', req: 4, cmd: { c: 'setAttr', targets: [1060], attr: 'Name', value: 'B1-Parking' } });
    const edited = await scheduleOf(h, index, 5, byStorey);
    expect(edited.rows.map((r) => r[0])).toEqual(['B1-Parking', '1F', '2F', 'Roof', 'Annex', null]);
  });

  it('건물을 올리고 Elevation을 거꾸로 적은 파일도 층 목록과 같은 차례, 편집 뒤에도 그대로', async () => {
    // 층 배치(형상)는 Ground 100 m · First 103 m, Elevation은 Ground 9 m · First 0 m(다른 기준) — 층 목록은 층 배치 높이(11차)
    const h = await openSample(
      storeyRowsFile(
        [
          { name: 'First', place: 3000, elev: '0.' },
          { name: 'Ground', place: 0, elev: '9000.' },
        ],
        100000,
      ),
    );
    const index = indexOf(h.out);
    expect(index.storeys.map((s) => [s.name, s.elevation])).toEqual([
      ['Ground', 100],
      ['First', 103],
    ]);
    expect((await scheduleOf(h, index, 2, byStorey)).rows.map((r) => r[0])).toEqual(['Ground', 'First', null]);
    // 편집 뒤 캐시를 버려도(invalidateModel) 층 높이를 층 배치로 다시 센다 — 전에는 Elevation 기준으로 돌아가 [First, Ground]가 될 수 있었다
    await h.session.receive({ t: 'edit', req: 3, cmd: { c: 'setAttr', targets: [1010], attr: 'Name', value: 'Slab-First-a' } });
    expect((await scheduleOf(h, index, 4, byStorey)).rows.map((r) => r[0])).toEqual(['Ground', 'First', null]);
    await h.session.receive({ t: 'undo', req: 5 });
    expect((await scheduleOf(h, index, 6, byStorey)).rows.map((r) => r[0])).toEqual(['Ground', 'First', null]);
  });

  it('클래스로 묶은 줄의 여러 층을 이은 층 칸도 층 목록 차례(높이를 모르는 층은 그 뒤, 넷 넘으면 낮은 셋과 「…」)(14차)', async () => {
    const byClass = { groupBy: [{ cls: true as const }], columns: [{ storey: true as const }], sum: [] };
    const slabRow = async (storeys: Parameters<typeof storeyRowsFile>[0]) => {
      const h = await openSample(storeyRowsFile(storeys));
      return (await scheduleOf(h, indexOf(h.out), 2, byClass)).rows;
    };
    // 전에는 요소(파일) 차례 「Annex, 2F, B1」
    expect(
      await slabRow([
        { name: 'Annex', place: null, elev: '$' },
        { name: '2F', place: 3000, elev: '3000.' },
        { name: 'B1', place: -3000, elev: '-3000.' },
      ]),
    ).toEqual([['IfcSlab', 'B1, 2F, Annex', 4]]);
    // 전에는 「Roof, 1F, Annex, …」
    expect(
      await slabRow([
        { name: 'Roof', place: 6000, elev: '6000.' },
        { name: '1F', place: 0, elev: '0.' },
        { name: 'Annex', place: null, elev: '$' },
        { name: 'B1', place: -3000, elev: '-3000.' },
        { name: '2F', place: 3000, elev: '3000.' },
      ]),
    ).toEqual([['IfcSlab', 'B1, 1F, 2F, …', 6]]);
  });
});
