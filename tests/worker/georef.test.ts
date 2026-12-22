/**
 * 34차: IfcMapConversion의 지도 좌표와 대지의 위도·경도. 답은 명세의 식(배율 → z축 회전 → 이동)으로 손으로 셈한 값이다.
 * 속성 칸에 보이기만 하고 화면 이동(shift)·층 높이·배치는 그대로여야 한다.
 */
import { describe, expect, it } from 'vitest';
import { mapPointText } from '../../src/app/measure';
import { KIND_TEXT } from '../../src/app/propsview';
import type { ElementInfo, FromModel, ModelIndexData } from '../../src/contracts';
import { MAP_SET_NAME } from '../../src/ifc/model/georef';
import { ModelSession } from '../../src/worker/session';

const g = (n: number): string => `'${'0' + String(n).padStart(21, '0')}'`;
const MM = '#80=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);';
const M = '#80=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);';

interface Opts {
  schema?: string;
  unit?: string;
  /** 벽 배치의 원점(파일 단위) */
  at?: string;
  site?: string;
  wcs?: string;
  /** 진북 방향의 비 */
  north?: string;
  extra?: string[];
}
async function open({ schema = 'IFC4', unit = MM, at = '4000.,3000.,2500.', site = '$,$', wcs = '0.,0.,0.', north, extra = [] }: Opts) {
  const text = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('${schema}'));
ENDSEC;
DATA;
#1=IFCPROJECT(${g(1)},$,'P',$,$,$,$,(#5),#7);
#2=IFCCARTESIANPOINT((0.,0.,0.));
#3=IFCAXIS2PLACEMENT3D(#2,$,$);
#4=IFCCARTESIANPOINT((${wcs}));
#5=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,#6,${north ? '#8' : '$'});
${north ? `#8=IFCDIRECTION((${north}));` : ''}
#6=IFCAXIS2PLACEMENT3D(#4,$,$);
#7=IFCUNITASSIGNMENT((#80));
${unit}
#20=IFCSITE(${g(20)},$,'S',$,$,#21,$,$,.ELEMENT.,${site},$,$,$);
#21=IFCLOCALPLACEMENT($,#3);
#22=IFCRELAGGREGATES(${g(22)},$,$,$,#1,(#20));
#30=IFCCARTESIANPOINT((${at}));
#31=IFCAXIS2PLACEMENT3D(#30,$,$);
#32=IFCLOCALPLACEMENT(#21,#31);
#40=IFCWALL(${g(40)},$,'W',$,$,#32,$,$${schema === 'IFC2X3' ? '' : ',$'});
#41=IFCWALLTYPE(${g(41)},$,'T',$,$,$,$,$,$,.STANDARD.);
${extra.join('\n')}
ENDSEC;
END-ISO-10303-21;
`;
  const out: FromModel[] = [];
  const session = new ModelSession((m) => out.push(m as FromModel));
  await session.receive({ t: 'open', req: 1, model: 1, name: 'a.ifc', bytes: new TextEncoder().encode(text).buffer, opts: { geometry: false } } as never);
  const index = (out.find((m) => m.t === 'index') as { data: ModelIndexData }).data;
  let req = 1;
  const info = async (id: number): Promise<ElementInfo> => {
    await session.receive({ t: 'query', req: ++req, q: { q: 'element', id } } as never);
    return (out.find((m) => m.t === 'result' && m.req === req) as { value: ElementInfo }).value;
  };
  const text1 = (i: ElementInfo, kind: string, name: string): string | undefined => {
    const v = i.sets.find((s) => s.kind === kind)?.props.find((p) => p.name === name)?.value;
    return v?.k === 'text' ? v.v : v?.k === 'list' ? v.v.map((x) => ('v' in x ? x.v : '')).join(', ') : undefined;
  };
  return {
    index,
    info,
    map: async (id: number) => {
      const i = await info(id);
      return ['Eastings', 'Northings', 'OrthogonalHeight'].map((n) => text1(i, 'map', n));
    },
    attr: async (id: number, name: string) => text1(await info(id), 'attributes', name),
    warn: index.diagnostics.find((d) => d.code === 'mapScale')?.detail,
  };
}
/** 지도 변환: 동 354000.5 · 북 5413000.25 · 높이 45.6, X축은 (3, 4) 방향(cos 0.6 · sin 0.8) */
const conversion = (scale: string, mapUnit: string, rest = ''): string[] => [
  '#90=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);',
  `#91=IFCPROJECTEDCRS('EPSG:5186',$,'KGD2002','Incheon','TM',$,${mapUnit});`,
  `#92=IFCMAPCONVERSION${rest ? 'SCALED' : ''}(#5,#91,354000.5,5413000.25,45.6,3.,4.,${scale}${rest});`,
];

describe('지도 좌표(IfcMapConversion)', () => {
  it('배치 원점에 배율·회전·이동을 차례로 — 벽 (4, 3, 2.5) m → 동 4×0.6 − 3×0.8, 북 4×0.8 + 3×0.6', async () => {
    const f = await open({ extra: conversion('0.001', '#90') });
    expect(await f.map(40)).toEqual(['354000.5 m', '5413005.25 m', '48.1 m']);
    expect(await f.map(20)).toEqual(['354000.5 m', '5413000.25 m', '45.6 m']);
    const set = (await f.info(40)).sets.at(-1)!;
    expect([set.kind, set.name, set.props.some((p) => p.editable)]).toEqual(['map', KIND_TEXT.map, false]);
    expect(MAP_SET_NAME).toBe(KIND_TEXT.map);
    expect(set.props.slice(3).map((p) => [p.name, p.value.k === 'text' && p.value.v])).toEqual([['TargetCRS', 'EPSG:5186'], ['GeodeticDatum', 'KGD2002'], ['VerticalDatum', 'Incheon'], ['MapProjection', 'TM']]);
    // 화면 좌표와 진단은 그대로, 배치가 없는 것(타입)에는 붙지 않는다
    expect([f.index.shift, f.warn]).toEqual([[0, 0, 0], undefined]);
    expect((await f.info(41)).sets.some((s) => s.kind === 'map')).toBe(false);
  });

  it('지도 단위가 없으면 모형 단위이고, 단위가 같으면 없는 배율은 1이다', async () => {
    const f = await open({ unit: M, at: '4.,3.,2.5', extra: conversion('$', '$') });
    expect([await f.map(40), f.warn]).toEqual([['354000.5 m', '5413005.25 m', '48.1 m'], undefined]);
  });

  it('지도 축척 계수가 든 배율은 적힌 대로 쓰고, 축마다 다른 배율(IfcMapConversionScaled)도 곱한다', async () => {
    const f = await open({ extra: conversion('0.0009996', '#90'), at: '10000000.,0.,0.' });
    expect([await f.map(40), f.warn]).toEqual([['359998.1 m', '5420997.05 m', '45.6 m'], undefined]);
    const s = await open({ schema: 'IFC4X3_ADD2', extra: conversion('0.001', '#90', ',2.,1.,10.') });
    expect(await s.map(40)).toEqual(['354002.9 m', '5413008.45 m', '70.6 m']);
  });

  it('두 단위가 다른데 배율이 없으면 단위의 비로 셈하고, 비와 어긋난 배율은 적힌 대로 두며, 둘 다 진단으로 알린다', async () => {
    const none = await open({ extra: conversion('$', '#90') });
    expect([await none.map(40), none.warn]).toEqual([['354000.5 m', '5413005.25 m', '48.1 m'], 'mm → m, Scale = $']);
    const one = await open({ extra: conversion('1.', '#90') });
    expect([await one.map(40), one.warn]).toEqual([['354000.5 m', '5418000.25 m', '2545.6 m'], 'mm → m, Scale = 1']);
  });

  it('맥락의 WorldCoordinateSystem을 먼저 더하고, 방향이 없으면 돌리지 않는다', async () => {
    const extra = ["#91=IFCPROJECTEDCRS('EPSG:25832',$,$,$,$,$,$);", '#92=IFCMAPCONVERSION(#5,#91,1000.,2000.,0.,$,$,$);'];
    const f = await open({ unit: M, at: '4.,3.,2.5', wcs: '100.,0.,7.', extra });
    expect(await f.map(40)).toEqual(['1104 m', '2003 m', '9.5 m']);
  });

  /** 색인에 실은 장면 좌표 → 지도 좌표 글(측정 점 — 35차)로, 모형 좌표(m) 한 점을 읽는다 */
  const picked = (index: ModelIndexData, p: readonly number[]): string | undefined => index.map && mapPointText(index.map, p.map((x, i) => x - index.shift[i]!));

  it('측정하며 찍은 점: 화면 이동과 WorldCoordinateSystem을 되돌린 좌표로 셈해, 배치 원점의 지도 좌표와 같은 자리면 같은 글이다(35차)', async () => {
    const f = await open({ extra: conversion('0.001', '#90') });
    expect(picked(f.index, [4, 3, 2.5])).toBe('찍은 점의 지도 좌표 E 354000.5 m · N 5413005.25 m · H 48.1 m');
    // 벽에서 X로 1 m, Y로 2 m: 동 5×0.6 − 5×0.8, 북 5×0.8 + 5×0.6
    expect(picked(f.index, [5, 5, 0])).toBe('찍은 점의 지도 좌표 E 353999.5 m · N 5413007.25 m · H 45.6 m');
    expect(mapPointText(f.index.map!, [5, 5, 0], true)).toBe('찍은 점의 지도 좌표 E 353999.5 m · N 5413007.25 m');
    // 원점에서 먼 모형(화면은 옮겨 그린다): 맥락의 WCS (100, 0, 7) m + 벽 (400000, 300000, 2.5) m
    const box = [
      '#60=IFCRECTANGLEPROFILEDEF(.AREA.,$,$,1.,1.);',
      '#61=IFCDIRECTION((0.,0.,1.));',
      '#62=IFCEXTRUDEDAREASOLID(#60,#3,#61,1.);',
      "#63=IFCSHAPEREPRESENTATION(#5,'Body','SweptSolid',(#62));",
      '#64=IFCPRODUCTDEFINITIONSHAPE($,$,(#63));',
      `#65=IFCWALL(${g(65)},$,'B',$,$,#32,#64,$,$);`,
    ];
    const far = await open({ unit: M, wcs: '100.,0.,7.', at: '400000.,300000.,2.5', extra: [...box, "#91=IFCPROJECTEDCRS('EPSG:25832',$,$,$,$,$,$);", '#92=IFCMAPCONVERSION(#5,#91,1000.,2000.,0.,$,$,$);'] });
    expect(Math.hypot(...far.index.shift)).toBeGreaterThan(100_000);
    expect(await far.map(40)).toEqual(['401100 m', '302000 m', '9.5 m']);
    expect(picked(far.index, [400100, 300000, 9.5])).toBe('찍은 점의 지도 좌표 E 401100 m · N 302000 m · H 9.5 m');
  });

  it('IfcRigidOperation은 길이이고 단위가 같을 때만 옮긴다 — 각이거나 단위가 다르면 보이지 않는다(35차)', async () => {
    const rigid = (first: string, second: string, unit = '$'): string[] => [
      '#90=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);',
      `#91=IFCPROJECTEDCRS('EPSG:5186',$,$,$,$,$,${unit});`,
      `#92=IFCRIGIDOPERATION(#5,#91,${first},${second},7.);`,
    ];
    const at = { schema: 'IFC4X3_ADD2', unit: M, at: '4.,3.,2.5' };
    const f = await open({ ...at, extra: rigid('IFCLENGTHMEASURE(200000.)', 'IFCLENGTHMEASURE(500000.)') });
    expect(await f.map(40)).toEqual(['200004 m', '500003 m', '9.5 m']);
    expect(picked(f.index, [4, 3, 2.5])).toBe('찍은 점의 지도 좌표 E 200004 m · N 500003 m · H 9.5 m');
    expect(f.warn).toBeUndefined();
    const angle = await open({ ...at, extra: rigid('IFCPLANEANGLEMEASURE(1.)', 'IFCPLANEANGLEMEASURE(2.)') });
    const other = await open({ ...at, unit: MM, extra: rigid('IFCLENGTHMEASURE(200000.)', 'IFCLENGTHMEASURE(500000.)', '#90') });
    for (const x of [angle, other]) expect([await x.map(40), x.index.map]).toEqual([[undefined, undefined, undefined], undefined]);
  });

  it('진북은 +Y에서 시계 반대로 잰 각이고, 없거나 +Y 그대로거나 방향이 아니면 싣지 않는다(42차)', async () => {
    const at = async (north?: string, schema = 'IFC4'): Promise<number | undefined> => (await open({ schema, north })).index.north;
    expect([await at(), await at('0.,1.'), await at('0.,2.'), await at('0.,0.')]).toEqual([undefined, undefined, undefined, undefined]);
    expect(await at('-0.5,0.8660254037844386')).toBeCloseTo(30, 9);
    expect([await at('1.,0.'), await at('0.,-1.', 'IFC2X3')].map((v) => Math.abs(v!))).toEqual([90, 180]);
    expect(await at('1.,0.')).toBe(-90);
  });

  it('지도 변환이 없는 파일(IFC2X3 포함)의 속성 칸은 전과 같다', async () => {
    for (const schema of ['IFC2X3', 'IFC4']) {
      const f = await open({ schema, extra: [] });
      expect([(await f.info(40)).sets.map((s) => s.kind), f.warn]).toEqual([['attributes'], undefined]);
    }
  });
});

describe('대지의 위도·경도(IfcCompoundPlaneAngleMeasure)', () => {
  it('도·분·초와 백만분의 일 초를 한 각으로, 부호는 앞에 하나만 적는다', async () => {
    const site = '(37,33,58,123456),(-126,-58,-40)';
    for (const schema of ['IFC2X3', 'IFC4', 'IFC4X3_ADD2']) {
      const f = await open({ schema, site });
      expect([await f.attr(20, 'RefLatitude'), await f.attr(20, 'RefLongitude')]).toEqual(['37° 33′ 58.123456″', '-126° 58′ 40″']);
    }
    // 명세의 예: -50.975864° = (-50, -58, -33, -110400)
    const f = await open({ site: '(-50,-58,-33,-110400),(0,-7,-39,0)' });
    expect([await f.attr(20, 'RefLatitude'), await f.attr(20, 'RefLongitude')]).toEqual(['-50° 58′ 33.1104″', '-0° 7′ 39″']);
  });

  it('부호가 섞였거나 넘친 값은 넘겨짚지 않고 적힌 수 그대로 보인다', async () => {
    const f = await open({ site: '(-50,58,33),(37,60,0)' });
    expect([await f.attr(20, 'RefLatitude'), await f.attr(20, 'RefLongitude')]).toEqual(['-50, 58, 33', '37, 60, 0']);
  });
});
