// @vitest-environment jsdom
/**
 * IDS 검사(40차 — src/ifc/ids · idsfile.ts · idscheck.ts · idsview.ts). IFC와 IDS는 손으로 적었고 답은 buildingSMART IDS 1.0의 문서(restrictions·tolerance·units·entity·property …)에서 손으로 셈했다.
 * 공식 시험 묶음(TestCases)과 다른 검사기의 시험은 보지 않았다
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../site/i18n.mjs';
import { IfcApp, readBytes } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { facetText, idsCsv, runIds, type IdsResult } from '../../src/app/idscheck';
import { IdsFileError, readIds } from '../../src/app/idsfile';
import { xsdPattern } from '../../src/ifc/ids/pattern';
import { tester, Unsure, type IfcValue } from '../../src/ifc/ids/value';
import type { IdsValue } from '../../src/contracts';
import { until } from './fakes';
import { LocalWorker } from './localworker';

const G = (n: number): string => String(n).padStart(22, '0');
const UNITS = { mm: '.MILLI.', m: '$' } as const;

/** 벽 #100(번호 1)·#101(번호 2)이 든 작은 IFC. body에 나머지를 적는다. {g}는 새 GlobalId */
function ifc(body: string, { schema = 'IFC4', unit = 'mm' as keyof typeof UNITS, units = '' } = {}): string {
  let g = 1000;
  const wall = (id: number): string => `#${id}=IFCWALL('${G(id)}',$,'벽 ${id}',$,$,$,$,$${schema === 'IFC2X3' ? '' : ',$'});`;
  const base = [
    `#1=IFCPROJECT('${G(1)}',$,'P',$,$,$,$,$,#2);`,
    `#2=IFCUNITASSIGNMENT((#3,#4,#5${units}));`,
    `#3=IFCSIUNIT(*,.LENGTHUNIT.,${UNITS[unit]},.METRE.);`,
    '#4=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);',
    '#5=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);',
  ];
  const own = body.includes('#100=') ? '' : wall(100);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n${[...base, own, body.replace(/\{g\}/g, () => `'${G(g++)}',$`)].join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
/** 속성 세트 하나를 #100에 건다 */
const pset = (props: string[], name = 'Pset_A', to = '#100', at = 200): string =>
  [...props.map((p, i) => `#${at + 1 + i}=${p};`), `#${at}=IFCPROPERTYSET({g},'${name}',$,(${props.map((_, i) => `#${at + 1 + i}`)}));`, `#${at + 50}=IFCRELDEFINESBYPROPERTIES({g},$,$,(${to}),#${at});`].join('\n');
const single = (value: string, unit = '$', name = 'P'): string => `IFCPROPERTYSINGLEVALUE('${name}',$,${value},${unit})`;

const val = (tag: string, v: string): string => `<${tag}>${v.startsWith('<') ? v : `<simpleValue>${v}</simpleValue>`}</${tag}>`;
const limit = (base: string, ...facets: [string, string | number][]): string => `<xs:restriction base="xs:${base}">${facets.map(([k, v]) => `<xs:${k} value="${v}"/>`).join('')}</xs:restriction>`;
const entity = (name: string, predefined?: string): string => `<entity>${val('name', name)}${predefined ? val('predefinedType', predefined) : ''}</entity>`;
const property = (value?: string, type?: string, attrs = '', set = 'Pset_A', name = 'P'): string => `<property ${type ? `dataType="${type}"` : ''} ${attrs}>${val('propertySet', set)}${val('baseName', name)}${value === undefined ? '' : val('value', value)}</property>`;
const attribute = (name: string, value?: string, attrs = ''): string => `<attribute ${attrs}>${val('name', name)}${value === undefined ? '' : val('value', value)}</attribute>`;
const spec = (applies: string, needs: string, { versions = 'IFC2X3 IFC4 IFC4X3_ADD2', occurs = 'minOccurs="1" maxOccurs="unbounded"', name = '요구' } = {}): string =>
  `<specification name="${name}" ifcVersion="${versions}"><applicability ${occurs}>${applies}</applicability>${needs ? `<requirements>${needs}</requirements>` : ''}</specification>`;
const ids = (...specs: string[]): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<ids xmlns="http://standards.buildingsmart.org/IDS" xmlns:xs="http://www.w3.org/2001/XMLSchema"><info><title>시험</title></info><specifications>${specs.join('')}</specifications></ids>`;
const utf8 = (s: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(s);

async function run(model: string, ...specs: string[]): Promise<IdsResult[]> {
  const c = new ModelClient({ createModelWorker: () => new LocalWorker() });
  const { index } = await c.open(1, 'a.ifc', utf8(model).buffer, { geometry: false }).done;
  return (await runIds(readIds(utf8(ids(...specs))), index!.schema, (q) => c.query(q), () => undefined, () => false))!;
}
/** 결과를 [상태, 「#번호: 까닭 적힌 것」 …]으로 */
const said = (r: IdsResult): string[] => [r.state, ...r.rows.map((x) => `#${x.id}: ${x.misses.map((m) => `${m[1]} ${m[2]}`.trim()).join(' / ')}`), ...r.troubles.map((t) => `? ${t.join(' ')}`)];
/** 벽 #100에 요구들을 하나씩 대어 통과(true)·어긋난 까닭을 모은다 */
async function walls(body: string, needs: string[], opts?: Parameters<typeof ifc>[1]): Promise<(true | string)[]> {
  const r = await run(ifc(body, opts), ...needs.map((n) => spec(entity('IFCWALL'), n)));
  return r.map((x) => (x.state === 'pass' ? true : said(x).slice(1).join(' ')));
}

describe('XSD 패턴', () => {
  const ok = (p: string, ...texts: string[]): boolean[] => texts.map((t) => xsdPattern(p)!.test(t));
  it('글 전체에 맞아야 하고 ^·$는 보통 글자다', () => {
    expect(ok('F[0-9]{2,3}', 'F30', 'F120', 'F3', 'xF30', 'F30\n')).toEqual([true, true, false, false, false]);
    expect(ok('a|bc', 'a', 'bc', 'ac', 'abc')).toEqual([true, true, false, false]);
    expect(ok('^a$', 'a', '^a$')).toEqual([false, true]);
    expect(ok('', '', 'a')).toEqual([true, false]);
  });
  it('자바스크립트와 뜻이 다른 묶음을 XSD 뜻으로', () => {
    expect(ok('.', 'a', '\n', '\u2028')).toEqual([true, false, true]);
    expect(ok('\\d+', '12', '٣')).toEqual([true, true]);
    // \w는 문장 부호가 아닌 것(한글·기호는 들고 「_」·「-」는 문장 부호라 빠진다)
    expect(ok('\\w', '벽', '+', '_', '-', ' ')).toEqual([true, true, false, false, false]);
    expect(ok('\\s', ' ', '\t', '\u00a0')).toEqual([true, true, false]);
    expect(ok('\\i\\c*', 'xs:a-1', '1a')).toEqual([true, false]);
    expect(ok('[a-z-[aeiou]]+', 'bcd', 'bad')).toEqual([true, false]);
    expect(ok('[^\\d-[x]]', 'a', '1', 'x')).toEqual([true, false, false]);
    expect(ok('[\\w\\-]+', 'A-1', 'A_1')).toEqual([true, false]);
    expect(ok('[\\D]', 'a', '1')).toEqual([true, false]);
    expect(ok('\\p{Lu}\\P{Lu}', 'Ab', 'AB')).toEqual([true, false]);
    expect(ok('\\p{IsHangulSyllables}+', '벽체', '壁')).toEqual([true, false]);
    expect(ok('[+\\-]?a-b', '-a-b', 'a-b', 'ab')).toEqual([true, true, false]);
    expect(ok('[a-]', '-', 'b')).toEqual([true, false]);
    // 끝의 「-」 글자 뒤에 오는 빼기(XSD 1.0 부록 F의 charClassSub — 41차)
    expect(ok('[a--[b]]', 'a', '-', 'b', '[')).toEqual([true, true, false, false]);
    expect(ok('[a-c\\d--[b5]]', 'a', '-', '4', 'b', '5')).toEqual([true, true, true, false, false]);
    expect(ok('[^a--[b]]', 'c', 'a', '-', 'b')).toEqual([true, false, false, false]);
    expect(ok('[+--[+]]', '-', '+')).toEqual([true, false]);
  });
  it('XSD에 없는 꼴과 모르는 블록은 옮기지 않는다', () => {
    for (const p of ['a+?', '(?:a)', '(?=a)', '(a)\\1', '\\bA', 'a{2,1}', 'a{,2}', '[]', '[b-a]', '(a', 'a)', '*a', '\\p{IsNoSuch}', '\\p{Foo}', 'a[']) expect([p, xsdPattern(p)]).toEqual([p, null]);
  });
});

describe('값 견주기', () => {
  const real = (v: number, type = 'IFCREAL'): IfcValue => ({ k: 'real', type, v, si: v, shown: '' });
  const text = (v: string, type = 'IFCLABEL'): IfcValue => ({ k: 'text', type, v, si: NaN, shown: '' });
  const logic = (v: boolean | null): IfcValue => ({ k: 'logic', type: 'IFCLOGICAL', v, si: NaN, shown: '' });
  const test = (c: IdsValue, ...vs: IfcValue[]): boolean[] => vs.map((v) => tester(c).test(v));

  it('실수의 같음은 문서의 허용 오차로, 범위는 오차 없이', () => {
    // 42 ± (42e-6 + 1e-6) = 41.999957 ~ 42.000043(끝은 빼고)
    expect(test({ one: '42' }, real(42), real(42.000042), real(42.000044), real(41.999958), real(41.999956))).toEqual([true, true, false, true, false]);
    expect(test({ one: '0' }, real(0), real(9e-7), real(1e-6))).toEqual([true, true, false]);
    expect(test({ one: '-1.5E1' }, real(-15), real(15))).toEqual([true, false]);
    expect(test({ one: '벽' }, real(0))).toEqual([false]);
    expect(test({ base: 'double', max: ['42', true] }, real(42), real(42.0000001))).toEqual([true, false]);
    expect(test({ base: 'double', max: ['42', false], min: ['0', false] }, real(42), real(41.9999999), real(0))).toEqual([false, true, false]);
  });
  it('글은 대소문자까지, 논리 값은 true·1과 false·0', () => {
    expect(test({ one: 'F30' }, text('F30'), text('f30'), text('F30 '))).toEqual([true, false, false]);
    expect(['true', '1', 'TRUE', 'false', '0', 'UNKNOWN'].map((one) => test({ one }, logic(true), logic(false), logic(null)))).toEqual([
      [true, false, false], [true, false, false], [true, false, false], [false, true, false], [false, true, false], [false, false, true],
    ]);
  });
  it('제한: 목록 안은 하나라도, 갈래끼리는 모두', () => {
    expect(test({ base: 'string', enums: ['A', 'B'] }, text('B'), text('C'))).toEqual([true, false]);
    expect(test({ base: 'string', patterns: ['A.*', '.*Z'], minLength: 3 }, text('ABC'), text('XYZ'), text('AZ'), text('BCD'))).toEqual([true, true, false, false]);
    // 글자 수는 글자로 센다(이모지 하나 = 1)
    expect(test({ base: 'string', length: 2 }, text('벽체'), text('벽\u{1F3E0}'), text('벽'))).toEqual([true, true, false]);
    expect(test({ base: 'string', maxLength: 0 }, text(''), text('a'))).toEqual([true, false]);
  });
  it('날짜·때·기간의 범위', () => {
    const d = (type: string, c: IdsValue, ...v: string[]): boolean[] => test(c, ...v.map((x) => text(x, type)));
    expect(d('IFCDATE', { base: 'date', min: ['2026-02-28', false] }, '2026-03-01', '2026-02-28')).toEqual([true, false]);
    expect(d('IFCDATETIME', { base: 'dateTime', max: ['2026-01-01T00:00:00Z', true] }, '2026-01-01T08:59:59+09:00', '2026-01-01T09:00:01+09:00')).toEqual([true, false]);
    // 한 달은 28~31일이라 30일과는 크기를 정할 수 없고, 32일보다는 짧다
    expect(d('IFCDURATION', { base: 'duration', max: ['P1M', true] }, 'P27D', 'P30D', 'P32D', 'P1M', 'PT24H')).toEqual([true, false, false, true, true]);
    expect(d('IFCLABEL', { base: 'date', min: ['2026-02-28', true] }, '2026-03-01')).toEqual([false]);
  });
  it('셈할 수 없는 조건은 맞다고도 틀리다고도 하지 않는다', () => {
    const why = (run: () => unknown): string => {
      try {
        return String(run());
      } catch (e) {
        return e instanceof Unsure ? `${e.why} ${e.detail}` : 'x';
      }
    };
    expect(why(() => tester({ base: 'string', patterns: ['(?i)a'] }))).toBe('pattern (?i)a');
    expect(why(() => tester({ base: 'double', other: 'totalDigits' }))).toBe('restriction totalDigits');
    expect(why(() => tester({ base: 'double', min: ['1,5', true] }))).toBe('bound 1,5');
    expect(why(() => tester({ base: 'double', patterns: ['1.*'] }).test(real(1)))).toBe('realPattern 1.*');
    expect(why(() => tester({ base: 'string', length: 1 }).test(real(1)))).toBe('length 1');
  });
});

describe('대상 조건과 판정', () => {
  it('클래스 이름은 상속을 보지 않고, 있어야 할 대상이 없으면 실패다', async () => {
    const model = ifc(`#101=IFCWALLSTANDARDCASE('${G(101)}',$,'벽 101',$,$,$,$,$,$);`);
    const r = await run(
      model,
      spec(entity('IFCWALL'), ''),
      spec(entity('IFCDOOR'), ''),
      spec(entity('IFCDOOR'), '', { occurs: 'minOccurs="0" maxOccurs="unbounded"' }),
      spec(entity('IFCWALL'), '', { occurs: 'minOccurs="0" maxOccurs="0"' }),
      spec(entity('IFCDOOR'), '', { occurs: 'minOccurs="0" maxOccurs="0"' }),
      spec(entity(limit('string', ['pattern', 'IFCWALL.*'])), ''),
      spec(entity('IFCWALLX'), ''),
      spec(entity('IfcWall'), ''),
      spec(entity('IFCWALL'), '', { versions: 'IFC2X3 IFC4X3_ADD2' }),
      spec('', ''),
    );
    expect(r.map((x) => [x.state, x.applied])).toEqual([
      ['pass', [100]], ['fail', []], ['pass', []], ['fail', [100]], ['pass', []], ['pass', [100, 101]], ['fail', []], ['unsure', []], ['version', []], ['unsure', []],
    ]);
    expect([r[3]!.rows[0]!.name, r[3]!.rows[0]!.guid, r[6]!.strange, said(r[7]!), said(r[9]!)]).toEqual(['벽 100', G(100), ['IFCWALLX'], ['unsure', '? -1 case IfcWall'], ['unsure', '? -1 everything ']]);
  });

  it('클래스 없이 속성·세트·분류로만 대상을 정하고, 조건이 여럿이면 모두 맞아야 한다', async () => {
    const model = ifc(
      `#101=IFCSLAB('${G(101)}',$,'판',$,$,$,$,$,.FLOOR.);\n#110=IFCMATERIAL('콘크리트',$,'구조');\n${pset([single("IFCLABEL('x')")], 'Pset_A', '#100,#101')}\n#300=IFCCLASSIFICATION($,$,$,'KBIMS',$,$,$);\n#301=IFCCLASSIFICATIONREFERENCE($,'A10',$,#300,$,$);\n#302=IFCRELASSOCIATESCLASSIFICATION({g},$,$,(#101),#301);\n#303=IFCEXTERNALREFERENCERELATIONSHIP($,$,#301,(#110));`,
    );
    const r = await run(
      model,
      spec(attribute('Name', '벽 100'), ''),
      spec(attribute('Category'), ''),
      spec(property(), ''),
      spec(`<classification>${val('system', 'KBIMS')}</classification>`, ''),
      spec(`${entity('IFCSLAB')}${property()}${attribute('Name', '벽 100')}`, '', { occurs: 'minOccurs="0" maxOccurs="unbounded"' }),
    );
    expect(r.map((x) => [x.state, x.applied])).toEqual([['pass', [100]], ['pass', [110]], ['pass', [100, 101]], ['pass', [101, 110]], ['pass', []]]);
  });

  it('미리 정한 형식: 형식 것이 먼저, USERDEFINED면 적은 글도', async () => {
    const wall = (type: string, object = '$'): string => `#100=IFCWALL('${G(100)}',$,'벽 100',$,${object},$,$,$,${type});`;
    const typed = (type: string, element = '$'): string => `#120=IFCWALLTYPE({g},'T',$,$,$,$,$,${element},${type});\n#121=IFCRELDEFINESBYTYPE({g},$,$,(#100),#120);`;
    const is = async (body: string, want: string): Promise<boolean> => (await run(ifc(body), spec(entity('IFCWALL', want), '')))[0]!.state === 'pass';
    expect([await is(wall('.SHEAR.'), 'SHEAR'), await is(wall('.SHEAR.'), 'shear'), await is(wall('$'), 'NOTDEFINED')]).toEqual([true, false, false]);
    expect([await is(wall('.USERDEFINED.', "'FOO'"), 'FOO'), await is(wall('.USERDEFINED.', "'FOO'"), 'USERDEFINED'), await is(wall('.SHEAR.', "'FOO'"), 'FOO')]).toEqual([true, true, false]);
    const both = `${wall('.SHEAR.')}\n${typed('.PARTITIONING.')}`;
    expect([await is(both, 'PARTITIONING'), await is(both, 'SHEAR')]).toEqual([true, false]);
    const own = `${wall('.SHEAR.')}\n${typed('.USERDEFINED.', "'BAR'")}`;
    expect([await is(own, 'BAR'), await is(own, 'USERDEFINED'), await is(own, 'SHEAR')]).toEqual([true, true, false]);
    // 형식이 NOTDEFINED면 요소의 것
    const open = `${wall('.SHEAR.')}\n${typed('.NOTDEFINED.')}`;
    expect([await is(open, 'SHEAR'), await is(open, 'NOTDEFINED')]).toEqual([true, false]);
    // 요구로 적으면 까닭과 적힌 값
    expect(await walls(both, [entity('IFCWALL', 'SHEAR'), entity('IFCSLAB'), entity('IFCWALL')])).toEqual(['#100: predefined PARTITIONING', '#100: class IfcWall', true]);
  });

  it('IFC2X3: 형식으로 갈라지는 이름은 대응 표로 찾는다', async () => {
    const model = ifc(
      `#101=IFCFLOWTERMINAL('${G(101)}',$,'디퓨저',$,$,$,$,$);\n#102=IFCFLOWTERMINAL('${G(102)}',$,'등',$,$,$,$,$);\n#110=IFCAIRTERMINALTYPE({g},'T',$,$,$,$,$,$,.GRILLE.);\n#111=IFCRELDEFINESBYTYPE({g},$,$,(#101),#110);`,
      { schema: 'IFC2X3' },
    );
    const r = await run(model, spec(entity('IFCAIRTERMINAL', 'GRILLE'), ''), spec(entity('IFCFLOWTERMINAL'), entity('IFCAIRTERMINAL')), spec(entity('IFCFLOWTERMINAL'), entity('IFCFLOWTERMINAL')));
    expect(r.map(said)).toEqual([['pass'], ['fail', '#102: class IfcFlowTerminal'], ['pass']]);
    expect([r[0]!.applied, r[0]!.strange]).toEqual([[101], []]);
  });

  it('횟수·정도·칸이 IDS 1.0에 없는 꼴이면 셈하지 않는다', async () => {
    const r = await run(
      ifc(''),
      spec(entity('IFCWALL'), '', { occurs: 'minOccurs="1" maxOccurs="3"' }),
      spec(entity('IFCWALL'), '', { occurs: 'maxOccurs="unbounded"' }),
      spec(entity('IFCWALL'), attribute('Name', undefined, 'minOccurs="0"')),
      spec(entity('IFCWALL'), attribute('Name', undefined, 'cardinality="maybe"')),
      spec(entity('IFCWALL'), `<property>${val('propertySet', 'A')}${val('name', 'P')}</property>${attribute('Tag')}`),
      spec(entity('IFCWALL'), attribute('Name', limit('string', ['pattern', '(?i)a']))),
    );
    expect(r.map(said)).toEqual([
      ['unsure', '? -1 setting minOccurs="1" maxOccurs="3"'],
      ['pass'],
      ['unsure', '? 0 setting attribute minOccurs'],
      ['unsure', '? 0 setting attribute cardinality="maybe"'],
      // 다른 요구에서 어긋난 것이 있으면 실패다
      ['fail', '#100: none', '? 0 missing baseName'],
      ['unsure', '? 0 pattern (?i)a'],
    ]);
  });
});

describe('속성', () => {
  const wall = `#100=IFCWALL('${G(100)}',$,'벽 100','',$,$,$,'W-1',$);`;
  it('채워져 있는지와 값, 있으면 안 됨, 있으면 맞아야 함', async () => {
    expect(
      await walls(wall, [
        attribute('Name'), attribute('Name', '벽 100'), attribute('Name', '벽'), attribute('Description'), attribute('ObjectType'), attribute('NoSuch'), attribute('name'),
        attribute('Tag', undefined, 'cardinality="prohibited"'), attribute('ObjectType', undefined, 'cardinality="prohibited"'), attribute('Description', undefined, 'cardinality="prohibited"'),
        attribute('Tag', 'X', 'cardinality="prohibited"'), attribute('ObjectType', 'X', 'cardinality="optional"'), attribute('Tag', 'W-1', 'cardinality="optional"'), attribute('Tag', 'X', 'cardinality="optional"'),
      ]),
    ).toEqual([true, true, '#100: value 벽 100', '#100: empty', '#100: none', '#100: none', '#100: none', '#100: present W-1', true, '#100: present', true, true, true, '#100: value W-1']);
  });
  it('형식 있는 속성: 길이는 SI로, 열거·논리·참조·이름의 패턴', async () => {
    const body = `${wall}\n#130=IFCDOOR('${G(130)}',$,'문',$,$,$,$,$,2100.,900.,.DOOR.,$,$);\n#131=IFCMATERIALLAYERSET((#132),$,$);\n#132=IFCMATERIALLAYER(#133,200.,.T.,$,$,$,7);\n#133=IFCMATERIAL('벽돌',$,$);`;
    const r = await run(
      ifc(body),
      spec(entity('IFCDOOR'), attribute('OverallHeight', '2.1')),
      spec(entity('IFCDOOR'), attribute('OverallHeight', '2100')),
      spec(entity('IFCDOOR'), attribute('PredefinedType', 'DOOR')),
      spec(entity('IFCDOOR'), attribute(limit('string', ['pattern', 'Overall.*']), '0.9')),
      spec(entity('IFCMATERIALLAYER'), attribute('IsVentilated', 'true') + attribute('Material') + attribute('Material', '벽돌') + attribute('Priority', '7') + attribute('Priority', '8')),
    );
    expect(r.map(said)).toEqual([['pass'], ['fail', '#130: value 2100 mm = 2.1 m'], ['pass'], ['pass'], ['fail', '#132: value 벽돌 / value 7']]);
  });
});

describe('속성 세트와 수량', () => {
  it('단위가 없는 분자량은 명세의 g/mol로, IDS의 값은 kg/mol로 읽는다(41차)', async () => {
    const body = pset([single('IFCMOLECULARWEIGHTMEASURE(18.)')]);
    const of = (value: string): string => property(value, 'IFCMOLECULARWEIGHTMEASURE', '', 'Pset_A', 'P');
    expect(await walls(body, [of('0.018'), of('18')])).toEqual([true, '#100: value 18 g/mol = 0.018 kg/mol']);
  });
  it('세트·이름은 대소문자까지, 자료형은 적힌 형 그대로, 값은 비지 않아야 한다', async () => {
    const body = pset([single("IFCLABEL('F30')"), single('$', '$', 'Q'), single("IFCLABEL('')", '$', 'E'), single('IFCINTEGER(3)', '$', 'N'), single('IFCLOGICAL(.U.)', '$', 'U')]);
    const of = (name: string, value?: string, type?: string, attrs = ''): string => property(value, type, attrs, 'Pset_A', name);
    expect(
      await walls(body, [
        of('P'), of('P', 'F30', 'IFCLABEL'), of('P', 'F30', 'IFCTEXT'), of('P', 'F60', 'IFCLABEL'), of('p'), property(undefined, undefined, '', 'PSET_A'), of('Q'), of('E'),
        of('N', '3', 'IFCINTEGER'), of('N', '4', 'IFCINTEGER'), of('N', limit('integer', ['enumeration', 1], ['enumeration', 3]), 'IFCINTEGER'),
        of('P', undefined, undefined, 'cardinality="prohibited"'), of('E', undefined, undefined, 'cardinality="prohibited"'), of('Z', undefined, undefined, 'cardinality="prohibited"'), of('P', 'F60', 'IFCLABEL', 'cardinality="prohibited"'),
        of('Z', 'x', 'IFCLABEL', 'cardinality="optional"'), of('P', 'F30', 'IFCLABEL', 'cardinality="optional"'), of('P', 'F60', 'IFCLABEL', 'cardinality="optional"'), of('Q', 'x', 'IFCLABEL', 'cardinality="optional"'),
        property('F30', 'IFCLABEL', '', limit('string', ['pattern', 'Pset_.*'])),
      ]),
    ).toEqual([
      true, true, '#100: type IFCLABEL', '#100: value F30', '#100: none', '#100: noSet', '#100: empty', '#100: empty',
      true, '#100: value 3', true,
      '#100: present F30', '#100: present', true, true,
      true, true, '#100: value F30', '#100: empty',
      true,
    ]);
    // UNKNOWN은 적힌 값으로 보고, 그런 대상 수를 알린다
    const [u] = await run(ifc(body), spec(entity('IFCWALL'), of('U')));
    expect([u!.state, u!.unknown]).toEqual(['pass', 1]);
  });

  it('형식에서 물려받고, 같은 세트의 같은 속성은 요소 것이 덮는다', async () => {
    const type = `#120=IFCWALLTYPE({g},'T',$,$,(#200,#210),$,$,$,.STANDARD.);\n#121=IFCRELDEFINESBYTYPE({g},$,$,(#100),#120);`;
    const typed = `#201=${single("IFCLABEL('형식')")};\n#202=${single("IFCLABEL('형식 Q')", '$', 'Q')};\n#200=IFCPROPERTYSET({g},'Pset_A',$,(#201,#202));\n#211=${single("IFCLABEL('B')")};\n#210=IFCPROPERTYSET({g},'Pset_B',$,(#211));`;
    const needs = [property('형식'), property('형식 Q', undefined, '', 'Pset_A', 'Q'), property('B', undefined, '', 'Pset_B')];
    expect(await walls(`${type}\n${typed}`, needs)).toEqual([true, true, true]);
    expect(await walls(`${type}\n${typed}\n${pset([single("IFCLABEL('요소')")], 'Pset_A', '#100', 400)}`, needs)).toEqual(['#100: value 요소', true, true]);
    // 요소의 것이 비어 있어도 덮는다. 형식 개체는 자기 세트로 본다
    expect(await walls(`${type}\n${typed}\n${pset([single('$')], 'Pset_A', '#100', 400)}`, needs.slice(0, 1))).toEqual(['#100: empty']);
    expect((await run(ifc(`${type}\n${typed}`), spec(entity('IFCWALLTYPE'), property('형식')))).map(said)).toEqual([['pass']]);
  });

  it('수는 SI로 바꿔 견준다(모형 단위와 속성에 붙은 단위, 피트, 섭씨)', async () => {
    const units = `,#6,#9`;
    const defs = "#6=IFCSIUNIT(*,.THERMODYNAMICTEMPERATUREUNIT.,$,.DEGREE_CELSIUS.);\n#7=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);\n#8=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),#12);\n#12=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);\n#11=IFCCONVERSIONBASEDUNIT(#7,.LENGTHUNIT.,'FOOT',#8);\n#9=IFCSIUNIT(*,.MASSUNIT.,.KILO.,.GRAM.);";
    const body = `${defs}\n${pset([
      single('IFCLENGTHMEASURE(200.)'), single('IFCLENGTHMEASURE(10.)', '#11', 'ft'), single('IFCTHERMODYNAMICTEMPERATUREMEASURE(20.)', '$', 'T'), single('IFCMASSMEASURE(5.)', '$', 'kg'), single('IFCREAL(200.)', '$', 'r'),
    ])}\n#300=IFCQUANTITYLENGTH('L',$,$,2400.,$);\n#301=IFCQUANTITYCOUNT('N',$,$,3,$);\n#302=IFCELEMENTQUANTITY({g},'Qto_A',$,$,(#300,#301));\n#303=IFCRELDEFINESBYPROPERTIES({g},$,$,(#100),#302);`;
    const of = (name: string, value: string, type: string, set = 'Pset_A'): string => property(value, type, '', set, name);
    expect(
      await walls(
        body,
        [
          of('P', '0.2', 'IFCLENGTHMEASURE'), of('P', '200', 'IFCLENGTHMEASURE'), of('ft', '3.048', 'IFCLENGTHMEASURE'), of('T', '293.15', 'IFCTHERMODYNAMICTEMPERATUREMEASURE'), of('T', '20', 'IFCTHERMODYNAMICTEMPERATUREMEASURE'),
          of('kg', '5', 'IFCMASSMEASURE'), of('r', '200', 'IFCREAL'), of('L', '2.4', 'IFCLENGTHMEASURE', 'Qto_A'), of('N', '3', 'IFCCOUNTMEASURE', 'Qto_A'),
          of('L', limit('double', ['maxInclusive', '2.4']), 'IFCLENGTHMEASURE', 'Qto_A'), of('L', limit('double', ['minExclusive', '2.4']), 'IFCLENGTHMEASURE', 'Qto_A'),
        ],
        { units },
      ),
    ).toEqual([true, '#100: value 200 mm = 0.2 m', true, true, '#100: value 20 °C = 293.15 K', true, true, true, true, true, '#100: value 2400 mm = 2.4 m']);
  });

  it('범위 값: 문서의 표 그대로', async () => {
    const bounded = (lo: string, up: string): string => pset([`IFCPROPERTYBOUNDEDVALUE('P',$,${up && `IFCREAL(${up}.)`},${lo && `IFCREAL(${lo}.)`},$,$)`.replace(/,,/g, ',$,').replace(/,,/g, ',$,')]);
    const range = limit('double', ['minExclusive', 2], ['maxInclusive', 5]);
    const is = async (lo: string, up: string, value?: string): Promise<boolean> => (await walls(bounded(lo, up), [property(value)]))[0] === true;
    // >2 그리고 ≤5: 하한·상한
    expect([await is('3', '4', range), await is('2', '3', range), await is('3', '5', range), await is('', '4', range), await is('3', '', range), await is('3', '6', range), await is('', '', range)]).toEqual([true, false, true, false, false, false, false]);
    expect([await is('2', '4', '3'), await is('2', '4', '2'), await is('2', '', '2'), await is('', '2', '2'), await is('2', '4', '5'), await is('', '4', '5'), await is('', '', '3'), await is('2', ''), await is('', '')]).toEqual([true, true, true, true, false, false, false, true, false]);
    // 한쪽만 건 제한은 그쪽 끝만 있으면 된다
    expect([await is('3', '', limit('double', ['minInclusive', 3])), await is('', '9', limit('double', ['minInclusive', 3]))]).toEqual([true, false]);
  });

  it('열거·목록·표는 낱 값이면 하나라도, 범위면 모두. 겹친 속성·참조는 다루지 않는다', async () => {
    const many = pset([
      "IFCPROPERTYLISTVALUE('L',$,(IFCREAL(1.),IFCREAL(3.),IFCREAL(9.)),$)",
      "IFCPROPERTYENUMERATEDVALUE('E',$,(IFCLABEL('A'),IFCLABEL('B')),$)",
      "IFCPROPERTYTABLEVALUE('T',$,(IFCLABEL('x')),(IFCREAL(5.)),$,$,$,$)",
      "IFCCOMPLEXPROPERTY('C',$,'u',(#208))",
      "IFCPROPERTYREFERENCEVALUE('R',$,$,#209)",
      single('$', '$', 'z'), single('$', '$', 'z'), single("IFCLABEL('안')", '$', 'in'), "IFCMATERIAL('m',$,$)",
    ]).replace(/(#200=.*\()#201.*\)\);/, '$1#201,#202,#203,#204,#205));');
    const of = (name: string, value?: string, type?: string): string => property(value, type, '', 'Pset_A', name);
    expect(
      await walls(many, [
        of('L', '3', 'IFCREAL'), of('L', '4', 'IFCREAL'), of('L', limit('double', ['maxInclusive', 9])), of('L', limit('double', ['maxInclusive', 8])), of('E', 'B', 'IFCLABEL'), of('E', limit('string', ['enumeration', 'B'], ['enumeration', 'Z'])),
        of('T', '5', 'IFCREAL'), of('T', 'x', 'IFCLABEL'), of('T', 'x', 'IFCTEXT'), of('C'), of('R'),
      ]),
    ).toEqual([true, '#100: value 1, 3, 9', true, '#100: value 1, 3, 9', true, true, true, true, '#100: type IFCLABEL, IFCREAL', '#100: kind IfcComplexProperty', '#100: kind IfcPropertyReferenceValue']);
  });
});

describe('분류·재질·속한 곳', () => {
  it('분류: 체계는 맨 위 분류의 이름, 번호는 걸린 참조의 것. 형식의 분류도 본다', async () => {
    const body = `#300=IFCCLASSIFICATION($,$,$,'Uniclass',$,$,$);\n#301=IFCCLASSIFICATIONREFERENCE($,'EF_25',$,#300,$,$);\n#302=IFCCLASSIFICATIONREFERENCE($,'EF_25_10',$,#301,$,$);\n#303=IFCRELASSOCIATESCLASSIFICATION({g},$,$,(#120),#302);\n#120=IFCWALLTYPE({g},'T',$,$,$,$,$,$,.STANDARD.);\n#121=IFCRELDEFINESBYTYPE({g},$,$,(#100),#120);`;
    const of = (system: string, value?: string, attrs = ''): string => `<classification ${attrs}>${value === undefined ? '' : val('value', value)}${val('system', system)}</classification>`;
    const needs = [of('Uniclass'), of('Uniclass', 'EF_25_10'), of('Uniclass', 'EF_25'), of('Uniclass', limit('string', ['pattern', 'EF_25.*'])), of('OmniClass'), of('Uniclass', undefined, 'cardinality="prohibited"'), of('OmniClass', 'x', 'cardinality="optional"'), of('Uniclass', 'x', 'cardinality="optional"')];
    expect(await walls(body, needs)).toEqual([true, true, '#100: code EF_25_10', true, '#100: system Uniclass', '#100: present EF_25_10', true, '#100: code EF_25_10']);
    expect(await walls('', needs.slice(0, 1))).toEqual(['#100: noClassification']);
  });

  it('재질: 여러 재질이면 하나의 이름이나 갈래만 맞으면 되고, 요소 것이 형식 것을 덮는다', async () => {
    const layers = `#310=IFCMATERIAL('벽돌',$,'조적');\n#311=IFCMATERIAL('단열재',$,$);\n#312=IFCMATERIALLAYER(#310,90.,$,'바깥',$,$,$);\n#313=IFCMATERIALLAYER(#311,50.,$,$,$,'insulation',$);\n#314=IFCMATERIALLAYERSET((#312,#313),'외벽 세트',$);\n#315=IFCMATERIALLAYERSETUSAGE(#314,.AXIS2.,.POSITIVE.,0.,$);\n#316=IFCRELASSOCIATESMATERIAL({g},$,$,(#120),#315);\n#120=IFCWALLTYPE({g},'T',$,$,$,$,$,$,.STANDARD.);\n#121=IFCRELDEFINESBYTYPE({g},$,$,(#100),#120);`;
    const of = (value?: string, attrs = ''): string => `<material ${attrs}>${value === undefined ? '' : val('value', value)}</material>`;
    const needs = [of(), of('벽돌'), of('조적'), of('바깥'), of('insulation'), of('외벽 세트'), of('유리'), of(undefined, 'cardinality="prohibited"'), of('유리', 'cardinality="optional"')];
    const got = await walls(layers, needs);
    expect(got.slice(0, 5)).toEqual([true, true, true, true, true]);
    for (const x of got.slice(5, 7)) expect(x).toContain('#100: value 바깥, insulation, 벽돌, 조적, 단열재');
    expect([got[7], got[8]]).toEqual(['#100: present 바깥, insulation, 벽돌, 조적, 단열재', '#100: value 바깥, insulation, 벽돌, 조적, 단열재']);
    expect(await walls(`${layers}\n#320=IFCMATERIAL('유리',$,$);\n#321=IFCRELASSOCIATESMATERIAL({g},$,$,(#100),#320);`, [of('유리'), of('벽돌')])).toEqual([true, '#100: value 유리']);
    expect(await walls('', [of(), of('유리', 'cardinality="optional"')])).toEqual(['#100: noMaterial', true]);
  });

  it('속한 곳: 관계를 거슬러 끝까지 올라가고, 관계를 적었으면 그 관계만', async () => {
    const body = `#130=IFCDOOR('${G(130)}',$,'문',$,$,$,$,$,$,$,$,$,$);\n#131=IFCOPENINGELEMENT({g},$,$,$,$,$,$,.OPENING.);\n#132=IFCRELFILLSELEMENT({g},$,$,#131,#130);\n#133=IFCRELVOIDSELEMENT({g},$,$,#100,#131);\n#140=IFCBUILDINGSTOREY({g},'1층',$,$,$,$,$,.ELEMENT.,0.);\n#141=IFCBUILDING({g},'건물',$,$,$,$,$,.ELEMENT.,$,$,$);\n#142=IFCRELCONTAINEDINSPATIALSTRUCTURE({g},$,$,(#100),#140);\n#143=IFCRELAGGREGATES({g},$,$,#141,(#140));\n#144=IFCSYSTEM({g},'S',$,'급기');\n#145=IFCRELASSIGNSTOGROUP({g},$,$,(#130),$,#144);`;
    const of = (name: string, relation = '', attrs = '', predefined?: string): string => `<partOf ${relation && `relation="${relation}"`} ${attrs}>${entity(name, predefined)}</partOf>`;
    const doors = (await run(ifc(body), ...[
      of('IFCBUILDINGSTOREY'), of('IFCBUILDING'), of('IFCWALL', 'IFCRELVOIDSELEMENT IFCRELFILLSELEMENT'), of('IFCBUILDINGSTOREY', 'IFCRELVOIDSELEMENT IFCRELFILLSELEMENT'), of('IFCSYSTEM', 'IFCRELASSIGNSTOGROUP'), of('IFCBUILDING', 'IFCRELAGGREGATES'),
      of('IFCSPACE', '', 'cardinality="prohibited"'), of('IFCBUILDING', '', 'cardinality="prohibited"'), of('IFCBUILDING', 'IFCRELFOO'),
    ].map((n) => spec(entity('IFCDOOR'), n)))).map((r) => (r.state === 'pass' ? true : said(r).slice(1).join(' ')));
    expect(doors).toEqual([true, true, true, '#130: whole IfcOpeningElement, IfcWall', true, '#130: noWhole', true, '#130: present IfcBuilding', '? 0 setting IFCRELFOO']);
    // 서로를 담은 묶음이 있어도 끝난다
    const loop = `#144=IFCGROUP({g},'A',$,$);\n#145=IFCGROUP({g},'B',$,$);\n#146=IFCRELASSIGNSTOGROUP({g},$,$,(#144,#100),$,#145);\n#147=IFCRELASSIGNSTOGROUP({g},$,$,(#145),$,#144);`;
    expect(await walls(loop, [of('IFCZONE'), of('IFCGROUP')])).toEqual(['#100: whole IfcGroup', true]);
  });
});

describe('파일 읽기와 CSV', () => {
  it('IDS가 아닌 파일은 까닭을 알린다', () => {
    const why = (s: string): string => {
      try {
        readIds(utf8(s));
        return '';
      } catch (e) {
        return e instanceof IdsFileError ? e.message : 'x';
      }
    };
    expect(why('IFC')).toBe('IDS 파일을 읽지 못했습니다(XML 꼴이 아닙니다).');
    expect(why('<ids/>')).toBe('buildingSMART IDS 1.0 파일이 아닙니다.');
    expect(why(ids())).toBe('');
  });
  it('이름 앞붙이가 달라도 읽고, 설명·지시를 함께 준다', () => {
    const text = `\ufeff<i:ids xmlns:i="http://standards.buildingsmart.org/IDS" xmlns:q="http://www.w3.org/2001/XMLSchema"><i:info><i:title> 납품 </i:title><i:date>2026-12-23</i:date></i:info><i:specifications><i:specification name="벽" ifcVersion="IFC4" identifier="A1" instructions="채우기"><i:applicability minOccurs="0" maxOccurs="unbounded"><i:entity><i:name><i:simpleValue>IFCWALL</i:simpleValue></i:name></i:entity></i:applicability><i:requirements description="방화"><i:attribute instructions="적기" cardinality="optional"><i:name><i:simpleValue>Tag</i:simpleValue></i:name><i:value><q:restriction base="q:string"><q:annotation/><q:minLength value="2"/><q:maxLength value="4"/></q:restriction></i:value></i:attribute></i:requirements></i:specification></i:specifications></i:ids>`;
    const f = readIds(utf8(text));
    expect(f).toMatchObject({ title: '납품', date: '2026-12-23' });
    expect(f.specs).toEqual([
      { name: '벽', versions: ['IFC4'], occurs: 'optional', identifier: 'A1', instructions: '채우기', wants: '방화', troubles: [], applies: [{ k: 'entity', name: { one: 'IFCWALL' } }], needs: [{ k: 'attribute', name: { one: 'Tag' }, value: { base: 'string', minLength: 2, maxLength: 4 }, must: 'optional', note: '적기' }] },
    ]);
    expect(facetText(f.specs[0]!.needs[0]!)).toEqual([{ ui: '기본 속성' }, { file: 'Tag' }, { ui: '글자 수' }, { file: '≥ 2, ≤ 4' }]);
  });
  it('CSV에는 요구·개체·조건·까닭을 줄마다 적고 수식 글을 막는다', async () => {
    const r = await run(
      ifc(`#100=IFCWALL('${G(100)}',$,'=1+2',$,$,$,$,$,$);`),
      spec(entity('IFCWALL'), property('F30', 'IFCLABEL') + attribute('Tag'), { name: '방화' }),
      spec(entity('IFCWALL'), attribute('Name'), { name: '이름' }),
      spec(entity('IFCDOOR'), '', { name: '문' }),
      spec(entity('IFCWALL'), '', { name: '옛 판', versions: 'IFC2X3' }),
      spec(entity('IfcWall'), '', { name: '소문자' }),
    );
    expect(idsCsv(r, (s) => s).trimEnd().split('\r\n')).toEqual([
      '요구,결과,대상 수,클래스,이름,GlobalId,조건,까닭,적힌 값',
      `방화,실패,1,IfcWall,'=1+2,${G(100)},속성 세트 Pset_A.P IFCLABEL = F30 (꼭 있어야 함),속성 세트가 없음,`,
      `방화,실패,1,IfcWall,'=1+2,${G(100)},기본 속성 Tag (꼭 있어야 함),속성이 없음,`,
      '이름,통과,1,,,,,,',
      '문,실패,0,,,,,있어야 할 대상이 하나도 없음,',
      '옛 판,다른 IFC 판,,,,,,,',
      '소문자,셈하지 못함,,,,,,이름을 대문자로 적지 않았습니다,IfcWall',
    ]);
  });
});

describe('묻는 묶음', () => {
  const file = readIds(utf8(ids(spec(entity('IFCWALL'), attribute('Name')), spec(entity('IFCWALL'), attribute('Tag')))));
  const all = Uint32Array.from({ length: 1201 }, (_, i) => i + 1);
  it('후보를 500개씩 나눠 묻고, 그만두라고 하면 다음 묶음을 묻지 않는다', async () => {
    const asked: number[][] = [];
    const query = async (q: { q: string; ids?: ArrayLike<number> }): Promise<never> => {
      if (q.q === 'idsFind') return { ids: all, troubles: [], strange: [] } as never;
      const at = Array.from(q.ids!);
      asked.push([at[0]!, at.length]);
      return { applied: Uint32Array.from(at), rows: at.filter((x) => x % 600 === 0).map((id) => ({ id, guid: '', name: '', cls: '', misses: [] })), troubles: [[0, 'length', '3']], unknown: 1 } as never;
    };
    const steps: number[] = [];
    const [a, b] = (await runIds(file, 'IFC4', query as never, (f) => steps.push(f), () => false))!;
    expect(asked).toEqual([[1, 500], [501, 500], [1001, 201], [1, 500], [501, 500], [1001, 201]]);
    expect([a!.applied.length, a!.rows.map((r) => r.id), a!.troubles, a!.unknown, b!.state]).toEqual([1201, [600, 1200], [[0, 'length', '3']], 3, 'fail']);
    expect([steps[0], steps.at(-1), steps.every((x, i) => !i || x >= steps[i - 1]!)]).toEqual([0, 1, true]);
    asked.length = 0;
    expect(await runIds(file, 'IFC4', query as never, () => undefined, () => asked.length === 2)).toBeNull();
    expect(asked).toHaveLength(2);
  });
});

describe('IDS 탭', () => {
  let saved: { name: string; text: string } | null = null;
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    localStorage.clear();
  });
  const MODEL = ifc(
    `#101=IFCWALL('${G(101)}',$,'벽 101',$,$,$,$,$,$);\n#110=IFCMATERIAL('콘크리트',$,$);\n#120=IFCWALLTYPE('${G(120)}',$,'외벽',$,$,$,$,$,$,.STANDARD.);\n#121=IFCRELDEFINESBYTYPE({g},$,$,(#100,#101),#120);\n#140=IFCBUILDINGSTOREY({g},'1층',$,$,$,$,$,.ELEMENT.,0.);\n#142=IFCRELCONTAINEDINSPATIALSTRUCTURE({g},$,$,(#100,#101),#140);\n#143=IFCRELAGGREGATES({g},$,$,#1,(#140));\n${pset([single("IFCLABEL('F30')")], 'Pset_WallCommon')}`,
  );
  const fire = property('F30', 'IFCLABEL', 'instructions="방화 등급을 적습니다"', 'Pset_WallCommon');
  const FILE = ids(
    spec(entity('IFCWALL'), fire + attribute('Name'), { name: '방화 등급' }),
    spec(entity('IFCWALL'), attribute('Name'), { name: '이름' }),
    spec(entity('IFCWALL'), '', { name: '옛 판', versions: 'IFC2X3' }),
    spec(entity('IFCMATERIAL'), `<classification>${val('system', 'KBIMS')}</classification>`, { name: '재질 분류' }),
    spec(entity('IFCWALLTYPE'), attribute('Description'), { name: '형식 설명' }),
    spec(entity('IFCWALL'), attribute('Name', limit('string', ['pattern', '(?i)벽'])), { name: '패턴' }),
  );

  const start = async (model: string | null = MODEL) => {
    saved = null;
    vi.stubGlobal('showSaveFilePicker', async (o: { suggestedName: string }) => ({ name: o.suggestedName, createWritable: async () => ({ write: async (b: Blob) => void (saved = { name: o.suggestedName, text: new TextDecoder().decode(await readBytes(b)) }), close: async () => {} }) }));
    document.body.innerHTML = '<div id="app"></div>';
    const app = new IfcApp(document.getElementById('app')!, { client: new ModelClient({ createModelWorker: () => new LocalWorker() }), noViewer: true });
    app.mount();
    if (model) await expect(app.openFile(new Blob([model]), 'house.ifc')).resolves.toBe(true);
    const el = document.getElementById('panel-ids')!;
    const button = (text: string, at: ParentNode = el): HTMLButtonElement => [...at.querySelectorAll('button')].find((b) => b.textContent === text)!;
    /** 맨 위 목록(요구)의 줄 */
    const specs = (): HTMLButtonElement[] => [...el.querySelectorAll<HTMLButtonElement>('.ids > .compare-list > li > .compare-row')];
    const line = (b: Element): string => [...b.querySelectorAll('.compare-line > *')].map((x) => x.textContent).join('|');
    const toasts = (): string[] => [...document.querySelectorAll('.toast-text')].map((t) => t.textContent!);
    return { app, el, button, specs, line, toasts };
  };

  it('요구 파일을 놓으면 결과가 나오고, 어긋난 줄을 누르면 그 요소를 고르고 까닭을 펼친다', async () => {
    const { app, el, button, specs, line } = await start();
    await expect(app.openFile(new Blob([FILE]), '요구.ids')).resolves.toBe(true);
    expect(document.getElementById('tab-ids')!.getAttribute('aria-selected')).toBe('true');
    expect(specs().map(line)).toEqual(['실패|방화 등급|대상 2개|어긋난 것 1개', '통과|이름|대상 2개', '다른 IFC 판|옛 판|IFC2X3', '실패|재질 분류|대상 1개|어긋난 것 1개', '실패|형식 설명|대상 1개|어긋난 것 1개', '셈하지 못함|패턴|대상 2개']);
    specs()[0]!.click();
    const detail = specs()[0]!.nextElementSibling!;
    expect([...detail.querySelectorAll('tr')].map((tr) => tr.textContent)).toEqual(['대상클래스 IFCWALL', '꼭 있어야 함속성 세트 Pset_WallCommon.P IFCLABEL = F30방화 등급을 적습니다어긋난 것 1개', '꼭 있어야 함기본 속성 Name']);
    const row = detail.querySelector<HTMLButtonElement>('.compare-list .compare-row')!;
    expect(line(row)).toBe('벽 101|IfcWall|속성 세트가 없음');
    row.click();
    expect([row.getAttribute('aria-expanded'), app.snapshot().selected]).toEqual(['true', [101]]);
    expect([...row.nextElementSibling!.querySelectorAll('tr')].map((tr) => tr.textContent)).toEqual(['속성 세트 Pset_WallCommon.P IFCLABEL = F30속성 세트가 없음', `GlobalId${G(101)}`]);
    row.click();
    expect([row.getAttribute('aria-expanded'), row.nextElementSibling]).toEqual(['false', null]);
    // 형식 개체는 그 형식의 요소들을 고르고, 재질은 3D에 없어 고른 것을 그대로 둔다
    specs()[4]!.click();
    specs()[4]!.nextElementSibling!.querySelector<HTMLButtonElement>('.compare-list .compare-row')!.click();
    expect(app.snapshot().selected).toEqual([100, 101]);
    app.select([100]);
    specs()[3]!.click();
    const material = specs()[3]!.nextElementSibling!;
    expect(button('어긋난 것만 보기', material)).toBeUndefined();
    material.querySelector<HTMLButtonElement>('.compare-list .compare-row')!.click();
    expect(app.snapshot().selected).toEqual([100]);
    specs()[5]!.click();
    expect(specs()[5]!.nextElementSibling!.textContent).toContain('읽을 수 없는 패턴입니다 (?i)벽');
    expect(el.querySelector('.compare-file')!.textContent).toBe('시험 · 요구 6개');
  });

  it('결과로 거르고, 보이는 요구만 격리·색·CSV로 낸다', async () => {
    const { app, el, button, specs, line } = await start();
    await app.openFile(new Blob([FILE]), '요구.ids');
    const vis = (app as unknown as { vis: { isolated: Set<number> | null; isolateLabel: string } }).vis;
    const legend = (): (string | null)[] => [...document.querySelectorAll('.legend-item')].map((b) => b.textContent);
    // 방화 등급에서 101, 형식 설명에서 100·101이 어긋난다
    button('색으로 보기').click();
    expect(legend()).toEqual(['어긋난 것2']);
    const chip = button('통과 1개');
    chip.click();
    expect([chip.getAttribute('aria-pressed'), specs().map(line)]).toEqual(['true', ['통과|이름|대상 2개']]);
    button('색으로 보기').click();
    expect(legend()).toEqual(['맞는 것2']);
    button('CSV 저장').click();
    await until(() => saved);
    expect([saved!.name, saved!.text.replace(/^\ufeff/, '').trimEnd().split('\r\n').slice(1)]).toEqual(['house-IDS.csv', ['이름,통과,2,,,,,,']]);
    chip.click();
    expect([chip.getAttribute('aria-pressed'), specs().length]).toEqual(['false', 6]);
    specs()[0]!.click();
    button('어긋난 것만 보기', specs()[0]!.nextElementSibling!).click();
    expect([[...vis.isolated!], vis.isolateLabel]).toEqual([[101], '어긋난 것']);
    // 셈하지 못한 요구의 대상은 맞는다고 칠하지 않는다
    button('셈하지 못함 1개').click();
    button('색으로 보기').click();
    expect([...document.querySelectorAll('.toast-text')].at(-1)!.textContent).toBe('아래 요구들에는 3D 보기에서 칠할 요소가 없습니다.');
    expect(el.querySelectorAll('.compare-row')).toHaveLength(1);
  });

  it('검사한 뒤에 고치면 알리고, 다시 검사하면 고친 내용이 든다. 모형을 닫으면 비운다', async () => {
    const { app, el, button, specs, line } = await start();
    await app.openFile(new Blob([ids(spec(entity('IFCWALL'), attribute('Name', '벽 100'), { name: '이름' }))]), '요구.ids');
    expect(specs().map(line)).toEqual(['실패|이름|대상 2개|어긋난 것 1개']);
    await app.client.edit({ c: 'setAttr', targets: [101], attr: 'Name', value: '벽 100' }).then((s) => (app as unknown as { afterChange(s: unknown): void }).afterChange(s));
    expect(el.textContent).toContain('검사한 뒤에 고친 내용은 들어 있지 않습니다.');
    button('다시 검사').click();
    expect(!!button('취소')).toBe(true);
    await until(() => specs().length);
    expect([specs().map(line), el.textContent!.includes('검사한 뒤에')]).toEqual([['통과|이름|대상 2개'], false]);
    // 취소하면 앞 결과로 돌아간다
    const again = app.openFile(new Blob([FILE]), '요구.ids');
    await until(() => button('취소'));
    button('취소').click();
    await expect(again).resolves.toBe(false);
    expect(specs().map(line)).toEqual(['통과|이름|대상 2개']);
    vi.stubGlobal('confirm', () => true);
    app.closeToStart();
    expect([specs().length, !!button('IDS 파일 고르기')]).toEqual([0, true]);
  });

  it('모형과 함께 놓으면 모형을 연 뒤 댄다. 모형이 없거나 IDS가 아니면 까닭을 알린다', async () => {
    const { app, specs, toasts } = await start(null);
    await expect(app.openFile(new Blob([FILE]), 'a.ids')).resolves.toBe(false);
    expect(toasts().at(-1)).toBe('먼저 IFC 파일을 연 뒤에 IDS 파일을 여세요. IDS에는 요구만 있고 모형은 없습니다.');
    await expect(app.openFirst([new File([FILE], 'a.IDS'), new File([MODEL], 'a.ifc')])).resolves.toBe(true);
    expect(specs()).toHaveLength(6);
    await expect(app.openFile(new Blob(['<a/>']), 'b.ids')).resolves.toBe(false);
    expect([toasts().at(-1), specs().length]).toEqual(['buildingSMART IDS 1.0 파일이 아닙니다.', 6]);
  });

  it('어긋난 줄에서 새 이슈 창을 열면 제목·설명이 차 있고, 만들면 이슈 탭으로 간다', async () => {
    const { app, button, specs } = await start();
    await app.openFile(new Blob([FILE]), '요구.ids');
    specs()[0]!.click();
    const row = specs()[0]!.nextElementSibling!.querySelector<HTMLButtonElement>('.compare-list .compare-row')!;
    row.click();
    app.select([100]);
    button('이슈로 적기', row.nextElementSibling!).click();
    await until(() => document.querySelector('dialog'));
    const dlg = document.querySelector('dialog')!;
    const field = (label: string): HTMLInputElement => [...dlg.querySelectorAll('label')].find((l) => l.firstElementChild!.textContent === label)!.querySelector('input,textarea,select')!;
    expect([field('제목').value, field('설명').value, app.snapshot().selected]).toEqual([
      '방화 등급: 벽 101',
      `IDS 검사 — 시험\n방화 등급\nIfcWall · 벽 101\nGlobalId ${G(101)}\n속성 세트 Pset_WallCommon.P IFCLABEL = F30 (꼭 있어야 함): 속성 세트가 없음`,
      [101],
    ]);
    field('작성자').value = '나';
    button('이슈 만들기', dlg).click();
    await until(() => document.querySelector('.issue-title'));
    expect([document.getElementById('tab-issues')!.getAttribute('aria-selected'), document.querySelector('.issue-title')!.textContent]).toEqual(['true', '방화 등급: 벽 101']);
  });
});
