/**
 * 34차: IfcMapConversion의 지도 좌표와 대지의 위도·경도. 답은 명세의 식(배율 → z축 회전 → 이동)으로 손으로 셈한 값이다.
 * 속성 칸에 보이기만 하고 화면 이동(shift)·층 높이·배치는 그대로여야 한다.
 */
import { describe, expect, it } from 'vitest';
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
  extra?: string[];
}
async function open({ schema = 'IFC4', unit = MM, at = '4000.,3000.,2500.', site = '$,$', wcs = '0.,0.,0.', extra = [] }: Opts) {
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
#5=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,#6,$);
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
