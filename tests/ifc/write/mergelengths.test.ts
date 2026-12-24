/**
 * 길이의 단위가 다른 파일을 하나로(59차 — lengths.ts). 답은 만든 치수에서 온다: 같은 치수를 처음 연 파일의 단위로 적은 파일을 합친 것과 글로 견주고,
 * 바꿔 적은 수의 개수는 두 단위로 적은 글에서 서로 다른 수를 따로 센다
 */
import { describe, expect, it } from 'vitest';
import { drawnShapes } from '../../../src/ifc/compare';
import { curvePoints, Geo, newCaches, resetGeometrySession } from '../../../src/ifc/geom';
import { alignmentPath } from '../../../src/ifc/geom/alignment';
import { loadSchema, SCHEMA_IDS } from '../../../src/ifc/schema';
import { scaleOf, shift } from '../../../src/ifc/write/lengths';
import { file, HOUSE, PER, type Opts, type Part } from '../../app/house';
import { volumeOf } from '../geom/helpers';
import { append, real, roster, sameNumbers, split, written, type Unit } from './lengthroster';
import { round, type Tally } from './mergejumble';
import { merge, notes, opened, sound, stops, turned } from './mergekit';
import { plain, plainArgs, plainText } from './plainstep';

const UNITS = Object.keys(PER) as Unit[];
const other = (text: string): string => text.replace(/'0{8}(\d{14})'/g, "'1zzzzzzz$1'");
const A = HOUSE.slice(0, 2);
const B: Part[] = HOUSE.slice(3, 6).map((p, i) => ({ ...p, ...(i ? { mapped: true } : { hole: 500, sets: [['치수', [['길이', 'IFCLENGTHMEASURE(L1234.5)'], ['수', 'IFCREAL(1234.5)'], ['글', "IFCLABEL('300. #12')"]]]] }) }));
const both = (unit: Unit, schema: Opts['schema'] = 'IFC4', more = ''): string => append(other(file(B, { unit, schema })), `${roster(schema!, unit)}\n${written(more, unit)}`);
/** 두 단위로 적은 글에서 서로 다른 수(길이인 0 아닌 수)를 센다 */
const differing = (x: string, y: string): number => {
  const [a, b] = [split(x), split(y)];
  expect(a.length).toBe(b.length);
  return a.filter((t, i) => i % 2 && Number(t) !== Number(b[i])).length;
};

describe('수의 글', () => {
  it.each([
    ['300.', -3, '0.3'], ['1234.5', -3, '1.2345'], ['0.3', 3, '300.'], ['.5', 3, '500.'], ['5.', 1, '50.'], ['5', 2, '500.'], ['-0.00125', 3, '-1.25'], ['+12.5', -1, '+1.25'],
    ['1.E-5', 3, '1.E-2'], ['1.5E3', -3, '1.5'], ['-2.50e+2', 1, '-2.50E3'], ['3E4', -2, '3.E2'], ['0.', 3, '0.'], ['-0.000E7', 3, '-0.000E7'], ['3000.00', -3, '3.'],
    // 배정밀도로는 끝자리를 잃는 수도 적힌 숫자를 다 지킨다
    ['0.30000000000000004441', 3, '300.00000000000004441'], ['123456789012345678.9', -3, '123456789012345.6789'],
  ])('소수점만 옮긴다: %s에서 %i자리 → %s', (text, n, want) => {
    expect(shift(text, n)).toBe(want);
    expect(Math.abs(Number(want) - Number(text) * 10 ** n)).toBeLessThanOrEqual(1e-15 * Math.abs(Number(want)));
  });

  it('단위의 비가 10의 거듭제곱이면 소수점만 옮기고, 아니면 한 번만 곱하거나 나눈다', () => {
    const say = (from: number, to: number, t: string): string => scaleOf(from, to).text(t);
    expect(say(1, 0.001, '0.1234567890123456789')).toBe('123.4567890123456789');
    expect(say(0.01, 0.001, '7.5')).toBe('75.');
    expect(say(0.3048, 0.001, '1.')).toBe('304.8');
    expect(say(0.001, 0.3048, '304.8')).toBe('1.');
    expect(say(0.001, 0.0254, '-25.4E1')).toBe('-10.');
    expect(say(0.3048, 0.0254, '2.5')).toBe('30.');
    expect(say(0.3048, 0.001, '0.')).toBe('0.');
    for (let i = 1; i < 200; i++) expect(Number(say(0.001, 0.3048, real(i * 304.8)))).toBeCloseTo(i, 13);
  });

  it('길이인 정의형은 세 스키마 모두 셋뿐이다', async () => {
    for (const id of SCHEMA_IDS) {
      const s = await loadSchema(id);
      const base = (n: string): string => ((t) => (t?.k === 'defined' ? base(t.name) : n))(s.definedType(n));
      const names = [...s.table.defined.keys()].filter((n) => base(n) === 'IFCLENGTHMEASURE').sort();
      expect(names).toEqual(['IFCLENGTHMEASURE', ...(id === 'IFC2X3' ? [] : ['IFCNONNEGATIVELENGTHMEASURE']), 'IFCPOSITIVELENGTHMEASURE']);
    }
  });
});

describe('길이의 단위가 다른 파일', () => {
  it.each(['IFC2X3', 'IFC4', 'IFC4X3_ADD2'] as const)('어느 단위로 적었든 처음 연 파일의 단위로 적은 것과 같은 파일이 된다: %s', async (schema) => {
    const counts = new Set<number>();
    for (const first of ['mm', 'm', 'ft'] as const) {
      const a = file(A, { unit: first, schema });
      const b = both(first, schema);
      const same = await merge(a, [[b]]);
      const want = plainText(same.out);
      expect(notes(same.parts[0]!.notes)).toEqual({});
      for (const unit of UNITS.filter((u) => u !== first)) {
        const m = await merge(a, [[both(unit, schema)]]);
        const text = sound(m, a, both(unit, schema));
        const tens = !['in', 'ft'].includes(unit) && first !== 'ft';
        // 피트로 적은 치수는 15자리까지다
        const { numbers, wrong } = sameNumbers(plainText(m.out), want, tens ? 0 : 1e-14);
        expect(wrong, `${unit} → ${first}`).toEqual([]);
        // 피트 파일은 단위를 정의하는 수(차수 일곱과 0.3048)가 더 있다
        expect(numbers - (first === 'ft' ? 8 : 0)).toBe({ IFC2X3: 248, IFC4: 284, IFC4X3_ADD2: 303 }[schema]);
        // 선하중(N/m)은 두 파일 모두 단위를 적지 않았다
        const { length, ...rest } = notes(m.parts[0]!.notes);
        // 형이 길이가 아닌 수 둘과 글 하나
        expect(rest).toEqual({ plain: 3, silent: 1 });
        expect(m.parts[0]!.notes[0]).toEqual({ code: 'length', n: length, detail: `${unit} → ${first}` });
        counts.add(length!);
        expect(text.length).toBe(plain(want).length);
        expect(m.file.added).toBe(same.file.added);
      }
    }
    // 단위가 무엇이든 바꾼 수는 같고, 두 글에서 따로 센 것과 같다
    expect([...counts]).toEqual([differing(both('mm', schema), both('m', schema))]);
  });

  it('형이 길이가 아닌 수와 글로 적은 치수는 그대로 두고, 그런 속성의 수를 말한다', async () => {
    const value = (v: string, unit = '$'): string => `IFCPROPERTYSINGLEVALUE('x',$,${v},${unit})`;
    const left = ['IFCREAL(3.5)', 'IFCINTEGER(12)', 'IFCNUMERICMEASURE(1.)', "IFCLABEL('300x600')", "IFCTEXT('D 12.5 mm')", "IFCLABEL('5''')", "IFCLABEL('2m')"];
    const calm = ['IFCREAL(0.)', "IFCLABEL('A-12')", "IFCLABEL('12 m2')", "IFCTEXT('3 months')", 'IFCLENGTHMEASURE(2.)', 'IFCRATIOMEASURE(0.5)', 'IFCBOOLEAN(.T.)', '$'];
    const rows = [...left.map((v) => value(v)), ...calm.map((v) => value(v)), "IFCPROPERTYLISTVALUE('y',$,(IFCLABEL('a'),IFCREAL(2.)),$)"];
    const b = (unit: Unit): string => append(other(file(HOUSE.slice(3, 6), { unit })), rows.map((t, i) => `#${90001 + i}=${t};`).join('\n'));
    const m = await merge(file(A), [[b('m')]]);
    expect(m.parts[0]!.notes[1]).toEqual({ code: 'plain', n: left.length + 1, detail: 'm' });
    const text = plainText(m.out);
    for (const v of left) expect(text).toContain(value(v));
    expect(text).toContain(value('IFCLENGTHMEASURE(2000.)'));
    // 단위가 같으면 아무 말도 하지 않는다
    expect(notes((await merge(file(A), [[b('mm')]])).parts[0]!.notes)).toEqual({});
  });

  it('첫 파일의 바이트는 그대로이고, 적힌 자릿수와 지수 꼴을 지킨다', async () => {
    const a = file(A);
    const b = append(other(file(B, { unit: 'm' })), "#90001=IFCCARTESIANPOINT((1.23456789012345678E1,.5,-7.));\n#90002=IFCCARTESIANPOINT((+0.0,5.E-3/* 5. */,0.30000000000000004));");
    const m = await merge(a, [[b]]);
    const text = plainText(m.out);
    expect(text).toContain('IFCCARTESIANPOINT((1.23456789012345678E4,500.,-7000.))');
    expect(text).toContain('IFCCARTESIANPOINT((+0.0,5./* 5. */,300.00000000000004))');
    const from = text.indexOf('FILE_SCHEMA');
    const plainA = plainText(new TextEncoder().encode(a));
    expect(text.slice(from).startsWith(plainA.slice(plainA.indexOf('FILE_SCHEMA'), plainA.lastIndexOf('ENDSEC;')))).toBe(true);
  });

  it('옮기고 돌린 자리와 문맥의 좌표계는 처음 연 파일의 단위로 셈한다', async () => {
    /** 문맥의 WorldCoordinateSystem을 x로 1 m 옮긴다 */
    const wcs = (text: string, x: string): string => {
      const axis = /IFCGEOMETRICREPRESENTATIONCONTEXT\(\$,'Model',3,1.E-5,#(\d+)/.exec(text)![1]!;
      const point = new RegExp(`#${axis}=IFCAXIS2PLACEMENT3D\\(#(\\d+)`).exec(text)![1]!;
      return text.replace(new RegExp(`#${point}=IFCCARTESIANPOINT\\([^;]*;`), `#${point}=IFCCARTESIANPOINT((${x},0.,0.));`);
    };
    const big: [number, number, number] = [312345678.25, 4123456789.5, 45678.125];
    for (const seat of [turned(0, [12.5, -3.25, 1.2]), turned(33, [100, 7, -2])]) {
      const at = async (unit: Unit, x: string) => sound(await merge(file(A, { move: big }), [[wcs(other(file(B, { unit, move: big, spin: 20 })), x), seat]])).filter((p) => p.type === 'IFCLOCALPLACEMENT' || p.type === 'IFCCARTESIANPOINT' || p.type === 'IFCDIRECTION').map((p) => p.text).join('\n');
      const want = await at('mm', '1000.');
      for (const [unit, x] of [['m', '1.'], ['cm', '100.'], ['ft', real(1000 / 304.8)]] as const) {
        const { numbers, wrong } = sameNumbers(await at(unit, x), want, unit === 'ft' ? 1e-14 : 0);
        expect(wrong, unit).toEqual([]);
        expect(numbers).toBe(117);
      }
    }
  });

  it('처음 연 파일에 없는 문맥은 정밀도까지 바꿔 더하고, 세 파일을 이어 담아도 단위가 섞이지 않는다', async () => {
    const plan = (t: string, p: string): string => append(t, `#90050=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Plan',2,${p},#90051,$);\n#90051=IFCAXIS2PLACEMENT2D(#90052,$);\n#90052=IFCCARTESIANPOINT((0.,0.));`).replace(/(IFCPROJECT\([^;]*\(#\d+)\)/, '$1,#90050)');
    const [a, b, c] = [file(A), plan(other(file(B, { unit: 'm' })), '1.E-5'), plan(file(HOUSE.slice(6), { unit: 'ft', from: 9000 }).replace(/'0{8}(\d{14})'/g, "'2zzzzzzz$1'"), '1.E-5')];
    const m = await merge(a, [[b, turned(10, [1, 2, 3])], [c, turned(20, [4, 5, 6])]]);
    const list = sound(m, a, b, c);
    expect(m.parts.map((p) => [notes(p.notes).context, p.stops])).toEqual([[1, []], [undefined, []]]);
    const contexts = list.filter((p) => p.type === 'IFCGEOMETRICREPRESENTATIONCONTEXT');
    expect(contexts.map((p) => plainArgs(p)[3])).toEqual(['1.E-5', '1.E-2']);
    // 층의 높이는 어느 파일에서 왔든 3 m다. 건물 없이 붙은 층이라 파일을 올린 3 m와 6 m가 더해진다
    expect(list.filter((p) => p.type === 'IFCBUILDINGSTOREY').map((p) => Number(plainArgs(p)[9]))).toEqual([0, 3000, 3000, 6000, 6000, 9000]);
  });

  it('매개변수로 자른 곡선과 선형의 형상도 바꿔 적은 뒤에 그대로다', async () => {
    const o: Opts = { schema: 'IFC4X3_ADD2', from: 5000 };
    const proxy = (k: number, item: string, more: string): string => `#${k}=IFCBUILDINGELEMENTPROXY('4solid${String(k).padStart(16, '0')}',$,'P${k}',$,$,#2,#${k + 1},$,$);\n#${k + 1}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${k + 2}));\n#${k + 2}=IFCSHAPEREPRESENTATION(#1,'Body','SweptSolid',(#${k + 3}));\n#${k + 3}=${item};\n${more}`;
    // 미터로 적은 파일: 길이 2의 벡터로 지나는 직선을 0~1.5로 잘라 닫은 반원 기둥, 그 직선을 매개변수로 훑은 막대, 이은 선형(직선 · 나선 · 원호)과 그 위의 포물선 높이
    const text = `#1=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,#3,$);
#2=IFCLOCALPLACEMENT($,#3);
#3=IFCAXIS2PLACEMENT3D(#4,$,$);
#4=IFCCARTESIANPOINT((0.,0.,0.));
${proxy(10, 'IFCEXTRUDEDAREASOLID(#14,$,#5,0.3)', `#14=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#15);
#15=IFCCOMPOSITECURVE((#16,#17),.F.);
#16=IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,#18);
#17=IFCCOMPOSITECURVESEGMENT(.CONTINUOUS.,.T.,#19);
#18=IFCTRIMMEDCURVE(#20,(IFCPARAMETERVALUE(0.)),(IFCPARAMETERVALUE(1.5)),.T.,.PARAMETER.);
#19=IFCTRIMMEDCURVE(#21,(IFCPARAMETERVALUE(0.)),(IFCPARAMETERVALUE(3.141592653589793)),.T.,.PARAMETER.);
#20=IFCLINE(#22,#23);
#21=IFCCIRCLE(#24,1.5);
#22=IFCCARTESIANPOINT((-1.5,0.));
#23=IFCVECTOR(#6,2.);
#24=IFCAXIS2PLACEMENT2D(#7,$);`)}
#5=IFCDIRECTION((0.,0.,1.));
#6=IFCDIRECTION((1.,0.));
#7=IFCCARTESIANPOINT((0.,0.));
${proxy(30, 'IFCSWEPTDISKSOLID(#34,0.1,$,0.5,2.)', '#34=IFCLINE(#4,#35);\n#35=IFCVECTOR(#36,4.);\n#36=IFCDIRECTION((0.,1.,0.));')}
#50=IFCCOMPOSITECURVE((#60,#70),.F.);
#51=IFCGRADIENTCURVE((#80),.F.,#50,$);
#60=IFCCURVESEGMENT(.CONTINUOUS.,#24,IFCLENGTHMEASURE(0.),IFCLENGTHMEASURE(40.),#61);
#61=IFCLINE(#7,#62);
#62=IFCVECTOR(#6,1.);
#70=IFCCURVESEGMENT(.CONTINUOUS.,#71,IFCLENGTHMEASURE(0.),IFCLENGTHMEASURE(60.),#73);
#71=IFCAXIS2PLACEMENT2D(#72,$);
#72=IFCCARTESIANPOINT((40.,0.));
#73=IFCCLOTHOID(#24,75.);
#80=IFCCURVESEGMENT(.CONTINUOUS.,#81,IFCLENGTHMEASURE(0.),IFCLENGTHMEASURE(100.0075),#83);
#81=IFCAXIS2PLACEMENT2D(#82,#84);
#82=IFCCARTESIANPOINT((0.,11.));
#83=IFCPOLYNOMIALCURVE(#24,(0.,1.),(0.,0.02,-0.00015),$);
#84=IFCDIRECTION((1.,0.02));`;
    const b = append(other(file(B, { ...o, unit: 'm' })), text);
    const look = async (bytes: string | Uint8Array, by: number) => {
      const { store } = await opened(bytes);
      const named = new Map([...store.idsOf('IFCBUILDINGELEMENTPROXY', false)].map((id) => [String(store.attr(id, 'Name')), id]));
      const solids = ['P10', 'P30'].map((n) => {
        resetGeometrySession(store);
        const batch = drawnShapes(store, [named.get(n)!], { lengthToMetre: by, angleToRad: 1, shift: [0, 0, 0], budgetMs: 1e6 }, [0, 0, 0]);
        return volumeOf(batch, named.get(n)!);
      });
      const geo = new Geo(store, { lengthToMetre: by, angleToRad: 1, shift: [0, 0, 0] }, newCaches());
      const path = alignmentPath(geo, [...store.idsOf('IFCGRADIENTCURVE', false)][0]!, (c) => curvePoints(geo, c))!;
      return { solids, points: [10, 40, 70, 99].map((d) => path.at(d / by).p.map((v) => v * by)) };
    };
    const [was, now] = [await look(b, 1), await look((await merge(file(A, o), [[b]])).out, 0.001)];
    expect(Math.abs(was.solids[0]! / (((Math.PI * 1.5 ** 2) / 2) * 0.3) - 1)).toBeLessThan(0.01);
    expect(Math.abs(was.solids[1]! / (6 * Math.PI * 0.01) - 1)).toBeLessThan(0.05);
    was.points.forEach((p, i) => expect(p[2]).toBeCloseTo(((x) => 11 + 0.02 * x - 0.00015 * x * x)([10, 40, 70, 99][i]!), 9));
    now.solids.forEach((v, i) => expect(Math.abs(v / was.solids[i]! - 1)).toBeLessThan(1e-6));
    now.points.flat().forEach((v, i) => expect(Math.abs(v - was.points.flat()[i]!)).toBeLessThan(1e-9));
  });

  it('단가에 곱하는 길이 수량은 값을 두고 단위를 적고, 바꾼 뒤 내용이 같아진 값 목록은 처음 것을 쓴다', async () => {
    const list = (v: string): string => `~1=IFCPROPERTYENUMERATION('폭',(IFCLENGTHMEASURE(${v})),$);\n~2=IFCPROPERTYENUMERATEDVALUE('폭',$,(IFCLENGTHMEASURE(${v})),~1);`;
    const a = append(file(A), written(list('<300>'), 'mm'));
    const b = append(other(file(B, { unit: 'ft' })), written(`${list('<300>')}\n~3=IFCCOSTITEM(!3,$,'벽',$,$,$,$,(~4),(~5,~6));\n~4=IFCCOSTVALUE($,$,IFCMONETARYMEASURE(12.),$,$,$,$,$,$,$);\n~5=IFCQUANTITYLENGTH('길이',$,$,<3000>,$);\n~6=IFCPHYSICALCOMPLEXQUANTITY('묶음',$,(~7),'층',$,$);\n~7=IFCQUANTITYLENGTH('길이',$,$,<1500>,$);\n~8=IFCQUANTITYLENGTH('높이',$,$,<2700>,$);\n~9=IFCLABORRESOURCE(!9,$,'목수',$,$,$,$,$,$,~10,$);\n~10=IFCQUANTITYLENGTH('기준',$,$,<1200>,$);`, 'ft'));
    const m = await merge(a, [[b]]);
    const out = sound(m, a, b);
    const now = (n: string): string[] => plainArgs(out.filter((p) => p.type === 'IFCQUANTITYLENGTH').find((p) => p.text.includes(real(Number((Number(n) / 304.8).toPrecision(15)))))!);
    for (const n of ['3000', '1500', '1200']) expect(out.find((p) => `#${p.id}` === now(n)[2])!.text).toContain("'FOOT'");
    expect(out.filter((p) => p.type === 'IFCQUANTITYLENGTH').map((p) => plainArgs(p)).filter((x) => x[2] === '$').map((x) => Number(x[3]!).toFixed(9))).toEqual(['2700.000000000']);
    expect(notes(m.parts[0]!.notes).unit).toBe(3);
    expect(out.filter((p) => p.type === 'IFCPROPERTYENUMERATION').length).toBe(1);
  });

  it('더하는 파일만 적은 밀도의 단위는 값에 따로 적고, 어느 쪽도 적지 않았으면 그대로 두고 수를 말한다', async () => {
    const heavy = [{ ...B[0]!, props: [['밀도', 'IFCMASSDENSITYMEASURE(2400.)']] as [string, string][] }];
    const stated = (t: string): string => append(t.replace(/(IFCUNITASSIGNMENT\(\()/, '$1#90001,'), '#90001=IFCDERIVEDUNIT((#90002,#90003),.MASSDENSITYUNIT.,$);\n#90002=IFCDERIVEDUNITELEMENT(#90004,1);\n#90003=IFCDERIVEDUNITELEMENT(#90005,-3);\n#90004=IFCSIUNIT(*,.MASSUNIT.,.KILO.,.GRAM.);\n#90005=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);');
    const [a, b] = [file(A), other(file(heavy, { unit: 'm' }))];
    const m = await merge(a, [[stated(b)]]);
    const list = sound(m, a, stated(b));
    expect(notes(m.parts[0]!.notes)).toMatchObject({ unit: 1 });
    expect(list.find((p) => `#${p.id}` === plainArgs(list.find((q) => q.text.includes('MASSDENSITYMEASURE'))!)[3])!.type).toBe('IFCDERIVEDUNIT');
    expect(notes((await merge(a, [[b]])).parts[0]!.notes)).toMatchObject({ silent: 1 });
    // 처음 연 파일도 적었고 같으면 할 말이 없다
    expect(Object.keys(notes((await merge(stated(a), [[stated(b)]])).parts[0]!.notes))).toEqual(['length', 'plain']);
    // 길이의 단위가 같으면 58차처럼 SI로 본다
    expect(notes((await merge(a, [[stated(other(file(heavy)))]])).parts[0]!.notes)).toEqual({});
  });
});

describe('바꿔 적을 수 없는 파일', () => {
  const X43: Opts = { schema: 'IFC4X3_ADD2' };
  it.each<[string, string, string, Opts?]>([
    ['원통의 매개변수 평면에 적은 곡선', '~1=IFCPCURVE(~2,~3);\n~2=IFCCYLINDRICALSURFACE($,<10>);\n~3=IFCLINE($,$);', 'IfcPcurve.BasisSurface #90001'],
    ['매개변수의 뜻이 문서에 없는 곡선을 매개변수로 자른 것', '~1=IFCSWEPTDISKSOLID(~2,<5>,$,0.,<300>);\n~2=IFCINDEXEDPOLYCURVE(~3,$,.F.);\n~3=IFCCARTESIANPOINTLIST2D(((<1>,<2>),(<3>,<4>)));', 'IfcSweptDiskSolid.Directrix #90001'],
    ['매개변수로 적은 곡선 토막', '~1=IFCCURVESEGMENT(.CONTINUOUS.,$,IFCPARAMETERVALUE(0.),IFCLENGTHMEASURE(<5>),$);', 'IfcCurveSegment.SegmentStart #90001', X43],
    ['선형 배치의 곡선을 매개변수로', '~1=IFCPOINTBYDISTANCEEXPRESSION(IFCPARAMETERVALUE(3.),$,$,$,~2);\n~2=IFCGRADIENTCURVE((),.F.,$,$);', 'IfcPointByDistanceExpression.BasisCurve #90001', X43],
    ['뜻을 모르는 곡면을 자른 것', '~1=IFCRECTANGULARTRIMMEDSURFACE(~2,0.,0.,1.,1.,.T.,.T.);\n~2=IFCSECTIONEDSURFACE($,(),());', 'IfcRectangularTrimmedSurface.BasisSurface #90001', X43],
    ['좌표에서 셈하는 무늬', "~1=IFCTEXTURECOORDINATEGENERATOR((),'COORD',$);", 'IfcTextureCoordinateGenerator #90001'],
    ['거리에 따라 어두워지는 빛', "~1=IFCLIGHTSOURCEPOSITIONAL('l',$,$,$,$,<1000>,1.,0.5,0.);", 'IfcLightSourcePositional.DistanceAttenuation #90001'],
    ['형을 적지 않은 값', "~1=IFCPROPERTYSINGLEVALUE('x',$,300.,$);", 'IfcPropertySingleValue.NominalValue #90001'],
    ['모르는 형으로 적은 값', "~1=IFCPROPERTYSINGLEVALUE('x',$,IFCSIZE(300.),$);", 'IfcPropertySingleValue.NominalValue #90001'],
    ['길이가 아닌 형으로 감싼 길이', '~1=IFCCIRCLE($,IFCREAL(300.));', 'IfcCircle.Radius #90001'],
    ['길이가 들 수 없는 자리의 길이', '~1=IFCTRIMMEDCURVE($,(IFCLENGTHMEASURE(<3>)),(),.T.,.CARTESIAN.);', 'IfcTrimmedCurve.Trim1 #90001'],
    ['스키마에 없는 클래스의 수', '~1=IFCSIZEPLATE(<300>);', 'IFCSIZEPLATE #90001'],
    ['복합 인스턴스의 수', '~1=(IFCA(1.)IFCB(2.));', 'IFCA+IFCB #90001'],
    ['스키마보다 많은 인자', '~1=IFCCIRCLE($,<300>,<200>);', 'IfcCircle #90001'],
    ['빠진 필수 인자', "~1=IFCMATERIALLAYERSETUSAGE($,.AXIS2.);", 'IfcMaterialLayerSetUsage #90001'],
    ['꼴이 틀린 수', '~1=IFCCIRCLE($,1.2.3);', 'IfcCircle.Radius #90001'],
    ['없는 단위를 가리키는 값', "~1=IFCPROPERTYSINGLEVALUE('x',$,IFCLENGTHMEASURE(3.),~9);", 'IfcPropertySingleValue.Unit #90001'],
    ['무늬와 형상이 나눠 쓰는 점', "~1=IFCIMAGETEXTURE(.T.,.T.,$,~2,$,'a');\n~2=IFCCARTESIANTRANSFORMATIONOPERATOR2D($,$,~3,1.);\n~3=IFCCARTESIANPOINT((0.5,0.5));\n~4=IFCPOLYLINE((~3,~3));", 'IfcCartesianPoint #90003'],
    ['단위가 다른 두 표가 나눠 쓰는 줄', "~1=IFCTABLEROW((IFCLENGTHMEASURE(3.)),.F.);\n~2=IFCTABLE('a',(~1),(~4));\n~3=IFCTABLE('b',(~1),(~5));\n~4=IFCTABLECOLUMN($,$,$,$,$);\n~5=IFCTABLECOLUMN($,$,$,~6,$);\n~6=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);", 'IfcTableRow #90001'],
  ])('%s', async (_, more, detail, o = {}) => {
    const b = (unit: Unit): string => append(other(file(B, { ...o, unit })), written(more, unit));
    expect(await stops(file(A, o), b('m'))).toEqual([{ code: 'length', detail: 'mm · m' }, { code: 'unclear', n: 1, detail }]);
    // 단위가 같으면 바꿀 것이 없으니 합친다
    expect(await stops(file(A, o), b('mm'))).toEqual([]);
  });

  it('길이의 단위가 미터로 얼마인지 다 적혀 있지 않거나 정식 판이 아닌 스키마면 합치지 않는다', async () => {
    const [a, b] = [file(A), other(file(B, { unit: 'm' }))];
    const metre = /#(\d+)=IFCSIUNIT\(\*,\.LENGTHUNIT\.[^;]*;/.exec(b)!;
    const bad = [
      ['m', b.replace(`#${metre[1]},`, '')],
      ['m', append(b.replace(`((#${metre[1]},`, `((#${metre[1]},#90001,`), '#90001=IFCSIUNIT(*,.LENGTHUNIT.,.KILO.,.METRE.);')],
      ['ft', other(file(B, { unit: 'ft' })).replace('IFCLENGTHMEASURE(0.3048)', '$')],
      ['m', b.replace(metre[0], `#${metre[1]}=IFCCONTEXTDEPENDENTUNIT($,.LENGTHUNIT.,'ell');`)],
    ] as const;
    for (const [symbol, text] of bad) expect(await stops(a, text)).toEqual([{ code: 'length', detail: `mm · ${symbol}` }, { code: 'metre' }]);
    // 처음 연 파일이 적지 않았어도 같다
    expect(await stops(bad[0][1].replace(/1zzzzzzz/g, '00000000'), other(a))).toEqual([{ code: 'length', detail: 'm · mm' }, { code: 'metre' }]);
    const old = (t: string): string => t.replace("(('IFC4'))", "(('IFC4X1'))");
    expect(await stops(old(a), old(b))).toEqual([{ code: 'length', detail: 'mm · m' }, { code: 'draft' }]);
    expect(await stops(old(a), old(other(file(B))))).toEqual([]);
  });
});

describe('흐트러뜨린 파일들', () => {
  it('단위가 다른 파일을 차례·번호·주석·수의 꼴까지 흐트러뜨려 합쳐도 같은 치수를 말한다', async () => {
    const sum: Tally = { roots: 0, seats: 0, renamed: 0, lost: 0, loose: 0, lengths: 0 };
    for (let seed = 1; seed <= 16; seed++) await round(seed, sum, true);
    expect(sum).toEqual({ roots: 431, seats: 183, renamed: 145, lost: 34, loose: 129, lengths: 612 });
  });
});
