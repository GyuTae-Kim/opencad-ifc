/**
 * 28차: 고친 뒤 저장한 글이 고른 것만 바뀌었는지 — 이름이 같은 세트가 둘인 요소, IFC4 세트 묶음(IfcPropertySetDefinitionSet), 타입에 관계로 건 세트,
 * 새 이력의 LastModifiedDate, 같은 값 다시 적용, 비울 수 없는 이름. 실제 워커 본체(ModelSession)로 고치고 저장한 글의 문장(줄)을 견준다.
 */
import { describe, expect, it } from 'vitest';
import { editCommand, parseInput } from '../../src/app/propsview';
import type { EditCommand, ElementInfo, FromModel } from '../../src/contracts';
import { ModelSession } from '../../src/worker/session';

const g = (n: number): string => '0' + String(n).padStart(21, '0');

/** 형상 없는 작은 IFC4: 벽 둘(세트 묶음 #22·#23을 한 관계 #30으로 함께 씀), 벽 셋째(이름이 같은 세트 #40·#42), 타입 #50(관계로 건 세트 #52), 프록시 #60 */
const FILE = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('a.ifc','2026-12-22T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPERSON($,'Kim',$,$,$,$,$,$);
#2=IFCORGANIZATION($,'Org',$,$,$);
#3=IFCPERSONANDORGANIZATION(#1,#2,$);
#4=IFCAPPLICATION(#2,'1','App','A');
#5=IFCOWNERHISTORY(#3,#4,$,.NOCHANGE.,$,$,$,1700000000);
#6=IFCPROJECT('${g(6)}',#5,'P',$,$,$,$,$,$);
#10=IFCWALL('${g(10)}',#5,'W1',$,$,$,$,$,$);
#11=IFCWALL('${g(11)}',#5,'W2',$,$,$,$,$,$);
#12=IFCWALL('${g(12)}',#5,'W3',$,$,$,$,$,$);
#20=IFCPROPERTYSINGLEVALUE('Cost',$,IFCREAL(1.50),$);
#21=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCLOGICAL(.U.),$);
#22=IFCPROPERTYSET('${g(22)}',#5,'My_Set',$,(#20));
#23=IFCPROPERTYSET('${g(23)}',#5,'Pset_WallCommon',$,(#21));
#30=IFCRELDEFINESBYPROPERTIES('${g(30)}',#5,$,$,(#10,#11),IFCPROPERTYSETDEFINITIONSET((#22,#23)));
#40=IFCPROPERTYSET('${g(40)}',#5,'Pset_Same',$,(#41));
#41=IFCPROPERTYSINGLEVALUE('Reference',$,IFCIDENTIFIER('R-1'),$);
#42=IFCPROPERTYSET('${g(42)}',#5,'Pset_Same',$,(#43));
#43=IFCPROPERTYSINGLEVALUE('Slope',$,IFCREAL(2.),$);
#44=IFCRELDEFINESBYPROPERTIES('${g(44)}',#5,$,$,(#12),#40);
#45=IFCRELDEFINESBYPROPERTIES('${g(45)}',#5,$,$,(#12),#42);
#50=IFCWALLTYPE('${g(50)}',#5,'T',$,$,$,$,$,$,.STANDARD.);
#51=IFCRELDEFINESBYTYPE('${g(51)}',#5,$,$,(#12),#50);
#52=IFCPROPERTYSET('${g(52)}',#5,'Pset_Type',$,(#53));
#53=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('F30'),$);
#54=IFCRELDEFINESBYPROPERTIES('${g(54)}',#5,$,$,(#50),#52);
#60=IFCBUILDINGELEMENTPROXY('${g(60)}',#5,'Proxy',$,'Pump',$,$,$,.USERDEFINED.);
ENDSEC;
END-ISO-10303-21;
`;

async function open(text = FILE) {
  const out: FromModel[] = [];
  const session = new ModelSession((m) => out.push(m as FromModel));
  let req = 1;
  const send = async (m: object): Promise<never> => {
    await session.receive({ ...m, req: ++req } as never);
    const got = out.find((x) => 'req' in x && x.req === req && x.t !== 'progress')!;
    if (got.t === 'error') throw new Error(got.message);
    return got as never;
  };
  await send({ t: 'open', model: 1, name: 'a.ifc', bytes: new TextEncoder().encode(text).buffer, opts: { geometry: false } });
  const info = async (id: number): Promise<ElementInfo> => (await send({ t: 'query', q: { q: 'element', id } }) as { value: ElementInfo }).value;
  const edit = (cmd: EditCommand): Promise<unknown> => send({ t: 'edit', cmd });
  return {
    info,
    edit,
    /** 속성 칸에서 고치는 길 그대로(보이는 칸 → parseInput → editCommand). nth: 같은 속성이 여럿일 때의 차례 */
    async type(id: number, prop: string, typed: string, targets = [id]): Promise<void> {
      const set = (await info(id)).sets.find((s) => s.props.some((p) => p.name === prop))!;
      const p = set.props.find((x) => x.name === prop)!;
      await edit(editCommand(set, p, parseInput(p, typed).value!, targets)!);
    },
    async value(id: number, prop: string): Promise<unknown[]> {
      return (await info(id)).sets.flatMap((s) => s.props.filter((p) => p.name === prop).map((p) => ('v' in p.value ? p.value.v : undefined)));
    },
    async lines(): Promise<string[]> {
      const f = (await send({ t: 'save', opts: { zip: false } }) as { file: Blob; report: { problems: unknown[] } });
      expect(f.report.problems).toEqual([]);
      return new TextDecoder().decode(await f.file.arrayBuffer()).split('\n');
    },
  };
}

/** 저장한 줄을 원본과 견주어 [없어진 줄, 새로 생긴 줄] */
function changes(lines: readonly string[]): [string[], string[]] {
  const was = FILE.split('\n');
  return [was.filter((l) => !lines.includes(l)), lines.filter((l) => !was.includes(l))];
}

describe('고친 뒤 저장한 글 — 고른 것만 바뀐다(28차)', () => {
  it('이름이 같은 세트가 둘이면 속성 칸에서 고른 그 세트의 값을 고친다', async () => {
    const f = await open();
    await f.type(12, 'Slope', '3.5');
    expect(await f.value(12, 'Slope')).toEqual([3.5]);
    expect(changes(await f.lines())).toEqual([[`#43=IFCPROPERTYSINGLEVALUE('Slope',$,IFCREAL(2.),$);`], [`#43=IFCPROPERTYSINGLEVALUE('Slope',$,IFCREAL(3.5),$);`]]);
  });

  it('IFC4 세트 묶음에 든 세트는, 그 관계의 요소를 모두 골랐으면 제자리에서 고친다', async () => {
    const f = await open();
    await f.type(10, 'Cost', '7', [10, 11]);
    expect([await f.value(10, 'Cost'), await f.value(11, 'Cost')]).toEqual([[7], [7]]);
    expect(changes(await f.lines())[1]).toEqual([`#20=IFCPROPERTYSINGLEVALUE('Cost',$,IFCREAL(7.),$);`]);
  });

  it('세트 묶음을 함께 쓰는 벽 하나만 고치면 다른 벽은 그대로이고, 고친 벽도 묶음의 다른 세트를 잃지 않는다', async () => {
    const f = await open();
    await f.type(10, 'Cost', '7');
    expect([await f.value(10, 'Cost'), await f.value(11, 'Cost')]).toEqual([[7], [1.5]]);
    expect((await f.info(10)).sets.map((s) => s.name).filter((n) => /_/.test(n)).sort()).toEqual(['My_Set', 'Pset_WallCommon']);
    const lines = await f.lines();
    // 원본 세트·속성·묶음은 그대로이고 관계 #30에서 고친 벽만 빠진다
    expect(changes(lines)[0]).toEqual([FILE.split('\n').find((l) => l.startsWith('#30='))]);
    expect(lines.find((l) => l.startsWith('#30='))).toMatch(/,\(#11\),IFCPROPERTYSETDEFINITIONSET\(\(#22,#23\)\)\);$/);
    // 새로 만든 이력: IFC4 IfcOwnerHistory CorrectChangeAction — ADDED면 LastModifiedDate가 있어야 한다
    const added = lines.filter((l) => /IFCOWNERHISTORY\(.*\.ADDED\./.test(l));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatch(/\.ADDED\.,\d+,/);
  });

  it('묶음에 든 세트의 마지막 속성을 빼면 그 세트만 없어지고 다른 세트는 남는다', async () => {
    const f = await open();
    await f.edit({ c: 'deleteProp', targets: [10, 11], pset: 'My_Set', prop: 'Cost' });
    const lines = await f.lines();
    expect(lines.find((l) => l.startsWith('#30='))).toMatch(/IFCPROPERTYSETDEFINITIONSET\(\(#23\)\)\);$/);
    // 빠진 속성 개체 #20은 다른 데서 쓸 수도 있는 원본이라 남긴다(5차부터 같은 규칙)
    expect(lines.some((l) => l.startsWith('#22='))).toBe(false);
    expect(await f.value(11, 'LoadBearing')).toEqual([null]);
  });

  it('타입에 관계(IfcRelDefinesByProperties)로 건 세트의 값도 제자리에서 고친다', async () => {
    const f = await open();
    await f.type(12, 'FireRating', 'F90');
    expect(await f.value(12, 'FireRating')).toEqual(['F90']);
    expect(changes(await f.lines())[1]).toEqual([`#53=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('F90'),$);`]);
  });

  it('보이는 값을 그대로 적용하면 아무것도 바뀌지 않는다 — 알 수 없음(.U.)도 값이다', async () => {
    const f = await open();
    await f.type(10, 'LoadBearing', '');
    await f.type(10, 'Cost', '1.5');
    await f.type(10, 'Name', 'W1');
    expect(changes(await f.lines())).toEqual([[], []]);
    expect(await f.value(10, 'LoadBearing')).toEqual([null]);
  });

  it('WHERE 규칙이 꼭 있어야 한다고 적은 이름은 비우지 않는다(프로젝트 · 타입 · 프록시, 사용자 정의 종류의 ObjectType)', async () => {
    const f = await open();
    const clear = (id: number, attr: 'Name' | 'ObjectType'): Promise<unknown> => f.edit({ c: 'setAttr', targets: [id], attr, value: null });
    await expect(clear(6, 'Name')).rejects.toThrow('#6 Name는 비울 수 없습니다');
    await expect(clear(50, 'Name')).rejects.toThrow('#50 Name는 비울 수 없습니다');
    await expect(clear(60, 'Name')).rejects.toThrow('#60 Name는 비울 수 없습니다');
    await expect(clear(60, 'ObjectType')).rejects.toThrow('#60 ObjectType는 비울 수 없습니다');
    // 벽의 이름은 선택이라 비울 수 있다
    await clear(11, 'Name');
    expect((await f.lines()).find((l) => l.startsWith('#11='))).toMatch(/#\d+,\$,\$,\$/);
  });
});

describe('여러 요소를 함께 고칠 때의 단위(34차)', () => {
  /** 벽 둘의 폭: #10은 모형 단위(mm) 200, #11은 m로 적은 0.24. #12의 세트에는 그 속성이 없고 #13에는 세트가 없다 */
  const UNITS = FILE.replace(/#20=[\s\S]*#60=.*\n/, '')
    .replace(`#6=IFCPROJECT('${g(6)}',#5,'P',$,$,$,$,$,$);`, `#6=IFCPROJECT('${g(6)}',#5,'P',$,$,$,$,$,#8);\n#7=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);\n#8=IFCUNITASSIGNMENT((#7));\n#9=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);`)
    .replace(
      'ENDSEC;\nEND-ISO',
      [
        `#13=IFCWALL('${g(13)}',#5,'W4',$,$,$,$,$,$);`,
        ...[
          [10, "'Width',$,IFCLENGTHMEASURE(200.),$"],
          [11, "'Width',$,IFCLENGTHMEASURE(0.24),#9"],
          [12, "'Other',$,IFCREAL(1.),$"],
        ].flatMap(([w, p], i) => [
          `#${20 + i}=IFCPROPERTYSINGLEVALUE(${p});`,
          `#${30 + i}=IFCPROPERTYSET('${g(30 + i)}',#5,'Dim',$,(#${20 + i}));`,
          `#${40 + i}=IFCRELDEFINESBYPROPERTIES('${g(40 + i)}',#5,$,$,(#${w}),#${30 + i});`,
        ]),
        'ENDSEC;\nEND-ISO',
      ].join('\n'),
    );
  /** 네 벽의 폭: 수와 보이는 단위 */
  const widths = async (f: Awaited<ReturnType<typeof open>>): Promise<string[]> => {
    const out: string[] = [];
    for (const id of [10, 11, 12, 13]) for (const s of (await f.info(id)).sets) for (const p of s.props) if (p.name === 'Width' && p.value.k === 'num') out.push(`${p.value.v} ${p.value.unit}`);
    return out;
  };

  it('넣은 수는 속성 칸에 보이던 단위의 값으로 고른 요소 모두에 적힌다 — 300 mm가 뒤의 벽에서 300 m가 되지 않는다', async () => {
    const f = await open(UNITS);
    await f.type(10, 'Width', '300', [11, 12, 13, 10]);
    expect(await widths(f)).toEqual(['300 mm', '300 mm', '300 mm', '300 mm']);
    expect((await f.lines()).filter((l) => l.includes("'Width'")).map((l) => l.replace(/^#\d+=/, ''))).toEqual(Array(4).fill("IFCPROPERTYSINGLEVALUE('Width',$,IFCLENGTHMEASURE(300.),$);"));
  });

  it('보이던 단위가 속성에 따로 붙은 것(m)이면 그 단위도 함께 적는다. 하나만 고르면 전과 같고, 같은 값은 바꾸지 않는다', async () => {
    const f = await open(UNITS);
    await f.type(11, 'Width', '0.5', [10, 12, 13, 11]);
    expect(await widths(f)).toEqual(['0.5 m', '0.5 m', '0.5 m', '0.5 m']);
    const one = await open(UNITS);
    await one.type(11, 'Width', '0.24');
    expect((await one.lines()).join('\n')).toBe(UNITS);
    await one.type(11, 'Width', '0.3');
    expect(await widths(one)).toEqual(['200 mm', '0.3 m']);
  });
});
