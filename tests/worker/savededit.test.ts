/**
 * 28차: 고친 뒤 저장한 글이 고른 것만 바뀌었는지 — 이름이 같은 세트가 둘인 요소, IFC4 세트 묶음(IfcPropertySetDefinitionSet), 타입에 관계로 건 세트,
 * 새 이력의 LastModifiedDate, 같은 값 다시 적용, 비울 수 없는 이름. 실제 워커 본체(ModelSession)로 고치고 저장한 글의 문장(줄)을 견준다.
 */
import { describe, expect, it } from 'vitest';
import { editCommand, parseInput } from '../../src/app/propsview';
import type { ChangeSummary, EditCommand, ElementInfo, FromModel } from '../../src/contracts';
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
    undo: (): Promise<unknown> => send({ t: 'undo' }),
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

/**
 * 35차: 형식의 값을 물려받는 요소와 따로 적은 요소를 함께 고친다. 형식 T1(#50: #10 따로 적음 · #11 · #12)과 T2(#54: #13 · #14), 형식 없는 벽 #15(대소문자만 다른 제 세트)·#16(세트 없음).
 * 속성 X는 요소마다 값의 IFC 형이 다르다
 */
const mixed = (schema: string): string => {
  const wall = (n: number): string => `#${n}=IFCWALL('${g(n)}',$,'W${n}',$,$,$,$,$${schema === 'IFC2X3' ? '' : ',$'});`;
  const rel = (n: number, on: string, set: number): string => `#${n}=IFCRELDEFINESBYPROPERTIES('${g(n)}',$,$,$,(${on}),#${set});`;
  const set = (n: number, name: string, props: string): string => `#${n}=IFCPROPERTYSET('${g(n)}',$,'${name}',$,(${props}));`;
  const kinds = ["IFCLABEL('a')", "IFCTEXT('a')", "IFCIDENTIFIER('a')", 'IFCREAL(0.5)', 'IFCINTEGER(2)', 'IFCBOOLEAN(.T.)', 'IFCLOGICAL(.U.)'];
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('${schema}'));
ENDSEC;
DATA;
#6=IFCPROJECT('${g(6)}',$,'P',$,$,$,$,$,$);
${[10, 11, 12, 13, 14, 15, 16].map(wall).join('\n')}
#50=IFCWALLTYPE('${g(50)}',$,'T1',$,$,(#52),$,$,$,.STANDARD.);
#51=IFCRELDEFINESBYTYPE('${g(51)}',$,$,$,(#10,#11,#12),#50);
${set(52, 'Pset_WallCommon', '#53,#59')}
#53=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('EI30'),$);
#54=IFCWALLTYPE('${g(54)}',$,'T2',$,$,$,$,$,$,.STANDARD.);
#55=IFCRELDEFINESBYTYPE('${g(55)}',$,$,$,(#13,#14),#54);
#56=IFCWALLTYPE('${g(56)}',$,'T3',$,$,$,$,$,$,.STANDARD.);
#59=IFCPROPERTYSINGLEVALUE('Status',$,IFCLABEL('new'),$);
${set(60, 'Pset_WallCommon', '#61')}
#61=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('EI60'),$);
${rel(62, '#10', 60)}
${set(63, 'PSET_WALLCOMMON', '#64')}
#64=IFCPROPERTYSINGLEVALUE('FIRERATING',$,IFCLABEL('EI15'),$);
${rel(65, '#15', 63)}
${kinds.map((v, i) => [`#${70 + i}=IFCPROPERTYSINGLEVALUE('X',$,${v},$);`, set(80 + i, 'Mine', `#${70 + i}`), rel(90 + i, `#${10 + i}`, 80 + i)].join('\n')).join('\n')}
ENDSEC;
END-ISO-10303-21;
`;
};

describe('여러 요소와 형식을 함께 고친다(35차)', () => {
  const WALLS = [10, 11, 12, 13, 14, 15, 16];
  type Doc = Awaited<ReturnType<typeof open>>;
  /** 벽마다 그 속성의 값(이름의 대소문자는 가리지 않는다) */
  const values = async (f: Doc, prop: string): Promise<string[]> => {
    const out: string[] = [];
    for (const id of WALLS) out.push([...(await f.value(id, prop)), ...(await f.value(id, prop.toUpperCase()))].join('|'));
    return out;
  };
  const ratings = (f: Doc): Promise<string[]> => values(f, 'FireRating');

  it('형식의 값을 보며 고쳐도, 따로 적은 요소·형식 없는 요소까지 고른 요소마다 새 값이 보인다', async () => {
    for (const schema of ['IFC2X3', 'IFC4', 'IFC4X3_ADD2']) {
      const f = await open(mixed(schema));
      expect(await ratings(f)).toEqual(['EI60', 'EI30', 'EI30', '', '', 'EI15', '']);
      // #11(형식에서 물려받음)을 보며 #10(따로 적음)·#15(형식 없음, 대소문자만 다른 세트)·#16(세트도 없음)을 함께
      await f.type(11, 'FireRating', 'EI90', [10, 15, 16, 11]);
      const after = ['EI90', 'EI90', 'EI90', '', '', 'EI90', 'EI90'];
      expect(await ratings(f)).toEqual(after);
      // 저장한 글을 다시 열어도 같고, 세트는 #16의 것 하나만 늘고, 되돌리기 한 번이면 원본 글이다
      const lines = await f.lines();
      expect(await ratings(await open(lines.join('\n')))).toEqual(after);
      expect(lines.filter((l) => /IFCPROPERTYSET\(.*WallCommon/i.test(l))).toHaveLength(4);
      await f.undo();
      expect((await f.lines()).join('\n')).toBe(mixed(schema));
      // 따로 적은 값을 보며 고치면 고른 요소에만 적는다
      await f.type(10, 'FireRating', 'EI90', [11, 10]);
      expect(await ratings(f)).toEqual(['EI90', 'EI90', 'EI30', '', '', 'EI15', '']);
    }
  });

  it('그 세트가 없는 형식이 여럿이면 형식마다 세트를 하나씩 단다(IFC2X3 DefinesType SET [0:1])', async () => {
    const text = mixed('IFC2X3').replace('(#13,#14),#54', '(#13),#54').replace('#56=', `#57=IFCRELDEFINESBYTYPE('${g(57)}',$,$,$,(#14),#56);\n#56=`);
    const f = await open(text);
    await f.type(11, 'Status', 'old', [13, 14, 11]);
    expect(await values(f, 'Status')).toEqual(['old', 'old', 'old', 'old', 'old', '', '']);
    const sets = (await f.lines()).filter((l) => /^#(54|56)=/.test(l)).map((l) => /\(#(\d+)\)/.exec(l)?.[1]);
    expect(sets.every(Boolean)).toBe(true);
    expect(new Set(sets).size).toBe(2);
  });

  it('고른 것 어디에도 형식이 없으면 형식에 적으라는 명령은 전처럼 거절한다', async () => {
    const f = await open(mixed('IFC4'));
    await expect(f.edit({ c: 'setProp', targets: [15, 16], pset: 'P', prop: 'Q', value: { type: 'IFCLABEL', value: 'v' }, scope: 'type' })).rejects.toThrow(/타입이 없습니다/);
  });

  it('함께 고른 속성은 갈래가 같으면 제 IFC 형을 지키고, 다르거나 그 형에 넣을 수 없으면 보인 속성의 형으로 적는다', async () => {
    const kinds = async (primary: number, others: number[], typed: string): Promise<string[]> => {
      const f = await open(mixed('IFC4'));
      await f.type(primary, 'X', typed, [...others, primary]);
      const lines = await f.lines();
      return [primary, ...others].map((id) => /'X',\$,(.*),\$\);$/.exec(lines.find((l) => l.startsWith(`#${id + 60}=`))!)![1]!);
    };
    expect(await kinds(10, [11, 12], 'b')).toEqual(["IFCLABEL('b')", "IFCTEXT('b')", "IFCIDENTIFIER('b')"]);
    expect(await kinds(13, [14], '3')).toEqual(['IFCREAL(3.)', 'IFCINTEGER(3)']);
    expect(await kinds(13, [14], '3.5')).toEqual(['IFCREAL(3.5)', 'IFCREAL(3.5)']);
    expect(await kinds(15, [16], 'false')).toEqual(['IFCBOOLEAN(.F.)', 'IFCLOGICAL(.F.)']);
    // IfcBoolean에는 알 수 없음이 없다
    expect(await kinds(16, [15], '')).toEqual(['IFCLOGICAL(.U.)', 'IFCLOGICAL(.U.)']);
    expect(await kinds(10, [13, 15], 'b')).toEqual(["IFCLABEL('b')", "IFCLABEL('b')", "IFCLABEL('b')"]);
    expect(await kinds(10, [13], '')).toEqual(['$', '$']);
  });

  it('코드가 같은 다른 참조로 이미 분류한 요소에는 다시 붙이지 않는다', async () => {
    const extra = [
      "#100=IFCCLASSIFICATION('s','1',$,'Uni',$,$,$);",
      "#101=IFCCLASSIFICATIONREFERENCE($,'Pr_20',$,#100,$,$);",
      "#102=IFCCLASSIFICATIONREFERENCE($,'Pr_20',$,#100,$,$);",
      `#103=IFCRELASSOCIATESCLASSIFICATION('${g(103)}',$,$,$,(#11),#101);`,
      `#104=IFCRELASSOCIATESCLASSIFICATION('${g(104)}',$,$,$,(#10),#102);`,
    ];
    const f = await open(mixed('IFC4').replace('#50=', `${extra.join('\n')}\n#50=`));
    await f.edit({ c: 'classify', targets: [10, 11, 12], system: { name: 'Uni' }, ref: { identification: 'Pr_20' } });
    const rels = (await f.lines()).filter((l) => l.includes('IFCRELASSOCIATESCLASSIFICATION'));
    expect(rels.map((l) => /\((#[\d,#]+)\),#\d+\);$/.exec(l)![1])).toEqual(['#11,#12', '#10']);
  });
});

/**
 * 36차: 벽 #10~#17의 같은 세트·같은 이름 속성 Finish가 값 하나(#10·#11), 열거(#12·#13 목록 A, #14 목록 B), 목록(#15), 범위(#16)로 섞이고 #17에는 세트가 없다.
 * #18은 층(Tag 없음)
 */
const shapes = (schema = 'IFC4'): string => {
  const x3 = schema === 'IFC2X3';
  const props = [
    "IFCPROPERTYSINGLEVALUE('Finish',$,IFCLABEL('Paint'),$)",
    "IFCPROPERTYSINGLEVALUE('Finish',$,IFCLABEL('Tile'),$)",
    "IFCPROPERTYENUMERATEDVALUE('Finish',$,(IFCLABEL('Paint')),#90)",
    "IFCPROPERTYENUMERATEDVALUE('Finish',$,(IFCLABEL('Paint'),IFCLABEL('Tile')),#90)",
    "IFCPROPERTYENUMERATEDVALUE('Finish',$,(IFCLABEL('Paint')),#91)",
    "IFCPROPERTYLISTVALUE('Finish',$,(IFCLABEL('Paint'),IFCLABEL('Tile')),$)",
    "IFCPROPERTYBOUNDEDVALUE('Finish',$,IFCREAL(2.),IFCREAL(1.),$" + (x3 ? ')' : ',$)'),
  ];
  return [
    `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;`,
    `#6=IFCPROJECT('${g(6)}',$,'P',$,$,$,$,$,$);`,
    ...[10, 11, 12, 13, 14, 15, 16, 17].map((n) => `#${n}=IFCWALL('${g(n)}',$,'W${n}',$,$,$,$,'t'${x3 ? '' : ',$'});`),
    `#18=IFCBUILDINGSTOREY('${g(18)}',$,'1F',$,$,$,$,$,.ELEMENT.,0.);`,
    ...props.map((t, i) => `#${70 + i}=${t};\n#${40 + i}=IFCPROPERTYSET('${g(40 + i)}',$,'Pset_Finish',$,(#${70 + i}));\n#${50 + i}=IFCRELDEFINESBYPROPERTIES('${g(50 + i)}',$,$,$,(#${10 + i}),#${40 + i});`),
    "#90=IFCPROPERTYENUMERATION('PEnum_A',(IFCLABEL('Paint'),IFCLABEL('Tile'),IFCLABEL('Wood')),$);",
    "#91=IFCPROPERTYENUMERATION('PEnum_B',(IFCLABEL('Paint'),IFCLABEL('Stone')),$);",
    'ENDSEC;\nEND-ISO-10303-21;\n',
  ].join('\n');
};

describe('고칠 수 없는 것이 섞인 고치기와 열거·목록 값(36차)', () => {
  type Doc = Awaited<ReturnType<typeof open>>;
  const ALL = [10, 11, 12, 13, 14, 15, 16, 17];
  /** 속성 칸에서 고치는 길 그대로: 보이는 칸(shown)의 속성에 값을 넣어 targets를 고친다 */
  const put = async (f: Doc, shown: number, value: string | string[], targets: number[]): Promise<ChangeSummary> => {
    const s = (await f.info(shown)).sets.find((x) => x.name === 'Pset_Finish')!;
    return ((await f.edit(editCommand(s, s.props[0]!, value, targets)!)) as { summary: ChangeSummary }).summary;
  };
  const finish = async (f: Doc): Promise<string[]> => (await f.lines()).filter((l) => l.includes("'Finish'")).map((l) => l.replace(/^(#\d+)=IFCPROPERTY(.)[A-Z]*\('Finish',\$,/, '$1$2 ').replace(/IFCLABEL/g, ''));

  it('값의 종류가 다른 속성은 건너뛰고 나머지를 고치며, 건너뛴 요소와 까닭을 알린다. 되돌리기 한 번이면 원본이다', async () => {
    for (const schema of ['IFC2X3', 'IFC4']) {
      const f = await open(shapes(schema));
      const s = await put(f, 10, 'Wood', ALL);
      expect(s.elements).toEqual(ALL);
      expect(s.skipped).toEqual([{ code: 'prop.kind', ids: [12, 13, 14, 15, 16] }]);
      expect((await finish(f)).filter((l) => l.includes('S '))).toEqual(["#70S ('Wood'),$);", "#71S ('Wood'),$);", expect.stringMatching(/^#\d+S \('Wood'\),\$\);$/)]);
      expect(await f.value(17, 'Finish')).toEqual(['Wood']);
      const lines = await f.lines();
      for (const n of [72, 73, 74, 75, 76]) expect(shapes(schema)).toContain(lines.find((l) => l.startsWith(`#${n}=`))!);
      const back = ((await f.undo()) as { summary: ChangeSummary }).summary;
      expect([back.skipped, back.undo]).toEqual([undefined, undefined]);
      expect((await f.lines()).join('\n')).toBe(shapes(schema));
    }
  });

  it('고칠 수 있는 것이 하나도 없으면 전처럼 거절하고 아무것도 바꾸지 않는다', async () => {
    const f = await open(shapes());
    const cmd: EditCommand = { c: 'setProp', targets: [12, 16], pset: 'Pset_Finish', prop: 'Finish', value: { type: 'IFCLABEL', value: 'Wood' }, scope: 'occurrence' };
    await expect(f.edit(cmd)).rejects.toThrow('#72 IFCPROPERTYENUMERATEDVALUE는 값 하나짜리 속성이 아니라 고칠 수 없습니다');
    expect((await f.lines()).join('\n')).toBe(shapes());
  });

  it('속성이 없는 클래스가 섞인 기본 속성도 나머지를 고치고 알린다. 비울 수 없는 것도 같다', async () => {
    const f = await open(shapes());
    const tag = ((await f.edit({ c: 'setAttr', targets: [10, 18, 11], attr: 'Tag', value: 'N' })) as { summary: ChangeSummary }).summary;
    expect(tag.skipped).toEqual([{ code: 'attr.missing', ids: [18] }]);
    expect((await f.lines()).filter((l) => /^#1[018]=/.test(l)).map((l) => l.includes("'N'"))).toEqual([true, true, false]);
    await expect(f.edit({ c: 'setAttr', targets: [18], attr: 'Tag', value: 'N' })).rejects.toThrow('#18 IFCBUILDINGSTOREY에는 Tag 속성이 없습니다');
  });

  it('열거 값은 파일의 고를 값 목록으로 보이고, 고른 값이 그대로 적힌다. 여럿을 골라도 된다', async () => {
    const f = await open(shapes());
    const p = (await f.info(12)).sets.find((x) => x.name === 'Pset_Finish')!.props[0]!;
    expect([p.editable, p.choices]).toEqual([true, [{ label: 'Paint', value: 'Paint', on: true }, { label: 'Tile', value: 'Tile', on: false }, { label: 'Wood', value: 'Wood', on: false }]]);
    expect((await put(f, 12, ['Tile', 'Wood'], [12])).skipped).toBeUndefined();
    expect((await finish(f))[2]).toBe("#72E (('Tile'),('Wood')),#90);");
    // 다시 열어도 같다
    const again = await open((await f.lines()).join('\n'));
    expect((await again.info(12)).sets.find((x) => x.name === 'Pset_Finish')!.props[0]!.value).toEqual({ k: 'enum', v: ['Tile', 'Wood'] });
    // 차례만 다르게 고르면 바꾸지 않는다
    const same = await open(shapes());
    await put(same, 13, ['Tile', 'Paint'], [13]);
    expect((await same.lines()).join('\n')).toBe(shapes());
  });

  it('함께 고른 요소의 고를 값 목록에 그 값이 없으면 그 요소는 건너뛰고, 속성이 없는 요소에는 같은 목록을 가리키는 속성을 새로 만든다', async () => {
    const f = await open(shapes());
    const s = await put(f, 12, ['Wood'], [13, 14, 10, 17, 12]);
    expect(s.skipped).toEqual([{ code: 'prop.choice', ids: [14] }, { code: 'prop.kind', ids: [10] }]);
    expect((await finish(f)).filter((l) => l.includes('E '))).toEqual(["#72E (('Wood')),#90);", "#73E (('Wood')),#90);", "#74E (('Paint')),#91);", expect.stringMatching(/^#\d+E \(\('Wood'\)\),#90\);$/)]);
    // 목록 B에도 있는 값이면 건너뛰지 않는다
    expect((await put(f, 12, ['Paint'], [14, 12])).skipped).toBeUndefined();
  });

  it('열거·목록의 값을 모두 비우면 IFC4는 「$」로 적고, 값이 하나 이상 있어야 하는 IFC2X3은 거절한다', async () => {
    const f = await open(shapes());
    await put(f, 12, [], [12]);
    await put(f, 15, [], [15]);
    expect([(await finish(f))[2], (await finish(f))[5]]).toEqual(['#72E $,#90);', '#75L $,$);']);
    const old = await open(shapes('IFC2X3'));
    await expect(put(old, 12, [], [12])).rejects.toThrow('이 속성은 값이 하나 이상 있어야 합니다');
    await expect(put(old, 15, [], [15])).rejects.toThrow('이 속성은 값이 하나 이상 있어야 합니다');
    expect((await old.lines()).join('\n')).toBe(shapes('IFC2X3'));
  });

  it('목록 값은 한 줄에 값 하나로 고친다. 수는 보이던 단위로 읽고 제 형으로 적는다', async () => {
    const f = await open(shapes());
    const p = (await f.info(15)).sets.find((x) => x.name === 'Pset_Finish')!.props[0]!;
    expect(parseInput(p, 'Wood\n\n  Oak veneer \r\nStone')).toEqual({ value: ['Wood', 'Oak veneer', 'Stone'] });
    await put(f, 15, ['Wood', 'Stone'], [15]);
    expect((await finish(f))[5]).toBe("#75L (('Wood'),('Stone')),$);");
    const nums = await open(shapes().replace("(IFCLABEL('Paint'),IFCLABEL('Tile')),$)", '(IFCLENGTHMEASURE(1.),IFCLENGTHMEASURE(2.5)),#92)').replace('#90=', '#92=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);\n#90='));
    const list = (await nums.info(15)).sets.find((x) => x.name === 'Pset_Finish')!;
    expect(parseInput(list.props[0]!, '1.5\n3 mm')).toEqual({ value: [1.5, 3], note: undefined });
    expect(parseInput(list.props[0]!, '1.5\nabc').value).toBeUndefined();
    await nums.edit(editCommand(list, list.props[0]!, [1.5, 3], [15])!);
    expect((await nums.lines()).find((l) => l.startsWith('#75='))).toBe("#75=IFCPROPERTYLISTVALUE('Finish',$,(IFCLENGTHMEASURE(1.5),IFCLENGTHMEASURE(3.)),#92);");
  });
});

/** 37차: 범위 값. 벽 #10의 세트에 온도 범위(설정값 있음)·길이 범위(ft 파일에 mm 단위)·한쪽만·날짜 범위·설정값만, 벽 #11에 온도 범위, 벽 #12에 값 하나짜리 Temp */
const ranges = (schema = 'IFC4'): string => {
  const x3 = schema === 'IFC2X3';
  const b = (name: string, up: string, lo: string, unit = '$', set = '$'): string => `IFCPROPERTYBOUNDEDVALUE('${name}',$,${up},${lo},${unit}${x3 ? '' : `,${set}`})`;
  const t = (v: string): string => `IFCTHERMODYNAMICTEMPERATUREMEASURE(${v})`;
  const lines = [b('Temp', t('26.'), t('18.'), '$', t('21.')), b('Gap', 'IFCLENGTHMEASURE(30.)', 'IFCLENGTHMEASURE(10.)', '#92'), b('MaxOnly', 'IFCREAL(5.)', '$'), b('Valid', "IFCDATE('2026-12-31')", "IFCDATE('2026-01-01')"), b('Temp', t('30.'), t('20.')), `IFCPROPERTYSINGLEVALUE('Temp',$,${t('20.')},$)`, b('SetOnly', '$', '$', '$', 'IFCREAL(7.)')];
  return [
    `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;`,
    `#6=IFCPROJECT('${g(6)}',$,'P',$,$,$,$,$,#7);`,
    '#7=IFCUNITASSIGNMENT((#8));\n#8=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);\n#92=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    ...[10, 11, 12].map((n) => `#${n}=IFCWALL('${g(n)}',$,'W${n}',$,$,$,$,'t'${x3 ? '' : ',$'});`),
    ...lines.map((l, i) => `#${70 + i}=${l};`),
    ...['(#70,#71,#72,#73,#76)', '(#74)', '(#75)'].map((list, i) => `#${40 + i}=IFCPROPERTYSET('${g(40 + i)}',$,'Pset_Range',$,${list});\n#${50 + i}=IFCRELDEFINESBYPROPERTIES('${g(50 + i)}',$,$,$,(#${10 + i}),#${40 + i});`),
    'ENDSEC;\nEND-ISO-10303-21;\n',
  ].join('\n');
};

describe('범위 값(IfcPropertyBoundedValue)의 하한·상한·설정값 고치기(37차)', () => {
  type Doc = Awaited<ReturnType<typeof open>>;
  const prop = async (f: Doc, id: number, name: string) => {
    const set = (await f.info(id)).sets.find((x) => x.name === 'Pset_Range')!;
    return { set, p: set.props.find((x) => x.name === name)! };
  };
  const put = async (f: Doc, name: string, value: (number | string | null)[], targets = [10]): Promise<ChangeSummary> => {
    const { set, p } = await prop(f, 10, name);
    return ((await f.edit(editCommand(set, p, value, targets)!)) as { summary: ChangeSummary }).summary;
  };
  const line = async (f: Doc, id: number): Promise<string> => (await f.lines()).find((l) => l.startsWith(`#${id}=`))!.replace(/^.*?\$,/, '').replace(/IFC[A-Z]+MEASURE|IFCREAL/g, '');

  it('하한·상한(IFC4부터 설정값도)을 제 형으로 적고, 단위와 인자 수를 지킨다. 되돌리면 원본이다', async () => {
    for (const schema of ['IFC2X3', 'IFC4']) {
      const x3 = schema === 'IFC2X3';
      const f = await open(ranges(schema));
      // 하한·상한·설정값 차례. IFC2X3 줄에는 설정값 자리가 없다
      const { p } = await prop(f, 10, 'Temp');
      expect([p.editable, p.bounds]).toEqual([true, x3 ? [18, 26] : [18, 26, 21]]);
      expect((await prop(f, 10, 'Gap')).p).toMatchObject({ bounds: x3 ? [10, 30] : [10, 30, null], value: { k: 'range', lower: 10, upper: 30, unit: 'mm' } });
      expect((await put(f, 'Temp', x3 ? [16.5, 24] : [16.5, 24, 20])).skipped).toBeUndefined();
      expect(await line(f, 70)).toBe(x3 ? '(24.),(16.5),$);' : '(24.),(16.5),$,(20.));');
      await put(f, 'Gap', x3 ? [null, 35] : [null, 35, 12.5]);
      expect(await line(f, 71)).toBe(x3 ? '(35.),$,#92);' : '(35.),$,#92,(12.5));');
      const again = await open((await f.lines()).join('\n'));
      expect((await prop(again, 10, 'Gap')).p.value).toEqual({ k: 'range', upper: 35, unit: 'mm' });
      await f.undo();
      await f.undo();
      expect((await f.lines()).join('\n')).toBe(ranges(schema));
    }
  });

  it('하한이 상한보다 크거나 모두 비우면 거절하고 아무것도 바꾸지 않는다. 같은 값과 빈 줄은 된다', async () => {
    const f = await open(ranges());
    await expect(put(f, 'Temp', [27, 26, 21])).rejects.toThrow('하한이 상한보다 큽니다');
    await expect(put(f, 'Temp', [null, null, null])).rejects.toThrow('이 속성은 값이 하나 이상 있어야 합니다');
    expect((await f.lines()).join('\n')).toBe(ranges());
    await put(f, 'Temp', [26, 26, null]);
    expect(await line(f, 70)).toBe('(26.),(26.),$,$);');
    await put(f, 'MaxOnly', [-3, 5, null]);
    expect(await line(f, 72)).toBe('(5.),(-3.),$,$);');
  });

  it('설정값만 있는 속성도 고치고, 날짜 범위도 적은 그대로 고친다(38차). 설정값 줄은 위의 범위 줄을 가리킨다', async () => {
    const f = await open(ranges());
    expect((await prop(f, 10, 'SetOnly')).p).toMatchObject({ editable: true, bounds: [null, null, 7], value: { k: 'none' } });
    await put(f, 'SetOnly', [1, null, 7]);
    expect(await line(f, 76)).toBe('$,(1.),$,(7.));');
    const dates = (await prop(f, 10, 'Valid')).p;
    expect([dates.editable, dates.bounds, dates.value]).toEqual([true, ['2026-01-01', '2026-12-31', null], { k: 'text', v: '2026-01-01 ~ 2026-12-31' }]);
    await put(f, 'Valid', ['2026-02-01', null, null]);
    expect(await line(f, 73)).toBe("$,IFCDATE('2026-02-01'),$,$);");
    // 하한만 남은 범위도 다시 고칠 수 있다
    expect((await prop(f, 10, 'Valid')).p).toMatchObject({ editable: true, bounds: ['2026-02-01', null, null] });
    expect((await prop(f, 10, 'Temp.SetPointValue')).p).toMatchObject({ editable: false, bounds: [] });
  });

  it('함께 고른 요소의 범위도 고치고, 값 하나짜리 같은 이름 속성은 건너뛰어 알린다', async () => {
    const f = await open(ranges());
    const s = await put(f, 'Temp', [15, 25, null], [11, 12, 10]);
    expect(s.skipped).toEqual([{ code: 'prop.kind', ids: [12] }]);
    expect([await line(f, 70), await line(f, 74)]).toEqual(['(25.),(15.),$,$);', '(25.),(15.),$,$);']);
  });
});

/** 38차: 표 값. 벽 #10에 온도 → 길이 표(둘째 열은 mm 단위)·글 → 수 표·줄 수가 다른 표, 벽 #11에 형이 다른 온도 → 길이 표(양수 길이·m) */
const tables = (schema = 'IFC4'): string => {
  const x3 = schema === 'IFC2X3';
  const list = (type: string, vs: (number | string)[]): string => `(${vs.map((v) => `${type}(${typeof v === 'string' ? `'${v}'` : `${v}.`})`).join(',')})`;
  const t = (name: string, a: string, b: string, ub = '$'): string => `IFCPROPERTYTABLEVALUE('${name}',$,${a},${b},'y = f(x)',$,${ub}${x3 ? '' : ',.LINEAR.'})`;
  const temp = 'IFCTHERMODYNAMICTEMPERATUREMEASURE';
  const lines = [
    t('Gap', list(temp, [0, 20]), list('IFCLENGTHMEASURE', [10, 12]), '#92'),
    t('Grade', list('IFCLABEL', ['A', 'B']), list('IFCREAL', [1, 2])),
    t('Odd', list('IFCREAL', [1, 2]), list('IFCREAL', [1])),
    t('Gap', list(temp, [0, 30]), list('IFCPOSITIVELENGTHMEASURE', [1, 2])),
  ];
  return [
    `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-12-23T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;`,
    `#6=IFCPROJECT('${g(6)}',$,'P',$,$,$,$,$,#7);`,
    '#7=IFCUNITASSIGNMENT((#8));\n#8=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);\n#92=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);',
    ...[10, 11].map((n) => `#${n}=IFCWALL('${g(n)}',$,'W${n}',$,$,$,$,'t'${x3 ? '' : ',$'});`),
    ...lines.map((l, i) => `#${70 + i}=${l};`),
    ...['(#70,#71,#72)', '(#73)'].map((ids, i) => `#${40 + i}=IFCPROPERTYSET('${g(40 + i)}',$,'Pset_Table',$,${ids});\n#${50 + i}=IFCRELDEFINESBYPROPERTIES('${g(50 + i)}',$,$,$,(#${10 + i}),#${40 + i});`),
    'ENDSEC;\nEND-ISO-10303-21;\n',
  ].join('\n');
};

describe('표 값(IfcPropertyTableValue) 고치기(38차)', () => {
  type Doc = Awaited<ReturnType<typeof open>>;
  const prop = async (f: Doc, id: number, name: string) => {
    const set = (await f.info(id)).sets.find((x) => x.name === 'Pset_Table')!;
    return { set, p: set.props.find((x) => x.name === name)! };
  };
  const put = async (f: Doc, name: string, value: (number | string)[], targets = [10]): Promise<ChangeSummary> => {
    const { set, p } = await prop(f, 10, name);
    return ((await f.edit(editCommand(set, p, value, targets)!)) as { summary: ChangeSummary }).summary;
  };
  const line = async (f: Doc, id: number): Promise<string> => (await f.lines()).find((l) => l.startsWith(`#${id}=`))!.replace(/^.*?\$,/, '').replace(/THERMODYNAMICTEMPERATURE|MEASURE/g, '');

  it('두 열을 제 형으로 적고 식·단위·보간과 인자 수(IFC2X3 일곱, IFC4 여덟)를 지킨다. 되돌리면 원본이다', async () => {
    for (const schema of ['IFC2X3', 'IFC4']) {
      const end = schema === 'IFC2X3' ? ');' : ',.LINEAR.);';
      const f = await open(tables(schema));
      expect((await prop(f, 10, 'Gap')).p).toMatchObject({ editable: true, table: { types: ['IFCTHERMODYNAMICTEMPERATUREMEASURE', 'IFCLENGTHMEASURE'], units: [expect.any(String), 'mm'], rows: [[0, 10], [20, 12]] } });
      await put(f, 'Gap', [-5, 9.5, 20, 12, 40, 14]);
      expect(await line(f, 70)).toBe(`(IFC(-5.),IFC(20.),IFC(40.)),(IFCLENGTH(9.5),IFCLENGTH(12.),IFCLENGTH(14.)),'y = f(x)',$,#92${end}`);
      await put(f, 'Grade', ['A', 1.5]);
      expect(await line(f, 71)).toBe(`(IFCLABEL('A')),(IFCREAL(1.5)),'y = f(x)',$,$${end}`);
      await f.undo();
      await f.undo();
      expect((await f.lines()).join('\n')).toBe(tables(schema));
      // 줄을 모두 지우면 IFC4는 두 목록을 비우고(선택 속성), IFC2X3은 거절한다
      if (schema === 'IFC2X3') await expect(put(f, 'Grade', [])).rejects.toThrow('이 속성은 값이 하나 이상 있어야 합니다');
      else {
        await put(f, 'Grade', []);
        expect(await line(f, 71)).toBe(`$,$,'y = f(x)',$,$${end}`);
      }
    }
  });

  it('줄 수가 다른 표는 고칠 수 없고, 겹치는 정의하는 값과 반만 찬 줄은 거절하며 아무것도 바꾸지 않는다', async () => {
    const f = await open(tables());
    const odd = (await prop(f, 10, 'Odd')).p;
    expect([odd.editable, odd.table]).toEqual([false, undefined]);
    await expect(put(f, 'Grade', ['A', 1, 'A', 2])).rejects.toThrow('정의하는 값이 겹칩니다');
    await expect(put(f, 'Grade', ['A', 1, 'B'])).rejects.toThrow('표 값은 줄마다 두 칸을 모두 채워야 합니다');
    // 같은 값을 「적용」만 하면 그대로
    await put(f, 'Grade', ['A', 1, 'B', 2]);
    expect((await f.lines()).join('\n')).toBe(tables());
  });

  it('함께 고른 요소의 표에는 보인 표의 단위까지 적고, 갈래가 같은 형은 지킨다', async () => {
    const f = await open(tables());
    await put(f, 'Gap', [0, 11, 20, 13], [10, 11]);
    expect(await line(f, 73)).toBe("(IFC(0.),IFC(20.)),(IFCPOSITIVELENGTH(11.),IFCPOSITIVELENGTH(13.)),'y = f(x)',$,#92,.LINEAR.);");
    expect((await prop(f, 11, 'Gap')).p.table!.units[1]).toBe('mm');
  });
});
