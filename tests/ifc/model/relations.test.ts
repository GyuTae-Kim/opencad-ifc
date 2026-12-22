/**
 * 요소에 적힌 관계(37차 — 손으로 답을 아는 파일, 실제 저장소 openIfc).
 * 벽 #30에 구멍 #31, 그 구멍을 문 #32가 채운다. 벽의 부분 #33·#34, 끼운 것 #35. 벽은 1층(#20)에 들고 2층(#21)에도 걸친다.
 * 실 #40·#41은 존 #50, #40은 이름 없는 존 #51에도 든다. 존 #50과 벽은 그룹 #52에, #52는 다시 존 #50에 든다(서로를 담음). 벽은 없는 그룹 #999에도 든다.
 * 문서: 벽에 참조 #60(이름 없음 — 정보 #61의 이름), 벽 형식 #70에 정보 #62. 기둥 #36은 아무 관계가 없다(층에만 듦)
 */
import { describe, expect, it } from 'vitest';
import type { RelationView } from '../../../src/contracts';
import { elementInfo, groupMembers, relationViews } from '../../../src/ifc/model';
import { openIfc } from '../../../src/ifc/parse';

const g = (n: number): string => `'${String(n).padStart(22, '0')}'`;

async function store(schema: string) {
  const x3 = schema === 'IFC2X3';
  const rel = (n: number, cls: string, args: string): string => `#${n}=IFCREL${cls}(${g(n)},$,$,$,${args});`;
  const lines = [
    `#1=IFCPROJECT(${g(1)},$,'P',$,$,$,$,$,$);`,
    `#10=IFCBUILDING(${g(10)},$,'건물',$,$,$,$,$,.ELEMENT.,$,$,$);`,
    `#20=IFCBUILDINGSTOREY(${g(20)},$,'1F',$,$,$,$,$,.ELEMENT.,0.);`,
    `#21=IFCBUILDINGSTOREY(${g(21)},$,'2F',$,$,$,$,$,.ELEMENT.,3.);`,
    `#30=IFCWALL(${g(30)},$,'W',$,$,$,$,$${x3 ? '' : ',$'});`,
    `#31=IFCOPENINGELEMENT(${g(31)},$,'O',$,$,$,$,$${x3 ? '' : ',$'});`,
    `#32=IFCDOOR(${g(32)},$,'D',$,$,$,$,$,$,$${x3 ? '' : ',$,$,$'});`,
    ...[33, 34, 35].map((n) => `#${n}=IFCBUILDINGELEMENTPART(${g(n)},$,'P${n}',$,$,$,$,$${x3 ? '' : ',$'});`),
    `#36=IFCCOLUMN(${g(36)},$,'C',$,$,$,$,$${x3 ? '' : ',$'});`,
    ...[40, 41].map((n) => `#${n}=IFCSPACE(${g(n)},$,'${n}',$,$,$,$,'방',.ELEMENT.,.INTERNAL.,$);`),
    `#50=IFCZONE(${g(50)},$,'임대 A',$,$${x3 ? '' : ',$'});`,
    `#51=IFCZONE(${g(51)},$,$,$,$${x3 ? '' : ',$'});`,
    `#52=IFCGROUP(${g(52)},$,'묶음',$,$);`,
    `#53=IFCSYSTEM(${g(53)},$,'구조',$,$);`,
    x3 ? "#60=IFCDOCUMENTREFERENCE('https://a.b/c.pdf','A-101',$);" : "#60=IFCDOCUMENTREFERENCE('https://a.b/c.pdf','A-101',$,$,#61);",
    x3 ? "#61=IFCDOCUMENTINFORMATION('D-1','벽 상세',$,(#60),$,$,$,$,$,$,$,$,$,$,$,$,$);" : "#61=IFCDOCUMENTINFORMATION('D-1','벽 상세',$,$,$,$,$,$,$,$,$,$,$,$,$,$,$);",
    "#62=IFCDOCUMENTINFORMATION('T-9','형식 시방',$,$,$,$,$,$,$,$,$,$,$,$,$,$,$);",
    `#70=IFCWALLTYPE(${g(70)},$,'벽 형식',$,$,$,$,$,$,.STANDARD.);`,
    rel(80, 'AGGREGATES', '#1,(#10)'), rel(81, 'AGGREGATES', '#10,(#20,#21)'), rel(82, 'AGGREGATES', '#20,(#40,#41)'),
    rel(83, 'CONTAINEDINSPATIALSTRUCTURE', '(#30,#32,#36),#20'),
    rel(84, 'VOIDSELEMENT', '#30,#31'), rel(85, 'FILLSELEMENT', '#31,#32'),
    rel(86, 'AGGREGATES', '#30,(#33,#34)'), rel(87, 'NESTS', '#30,(#35)'),
    rel(88, 'REFERENCEDINSPATIALSTRUCTURE', '(#30),#21'),
    rel(90, 'ASSIGNSTOGROUP', '(#40,#41),$,#50'), rel(91, 'ASSIGNSTOGROUP', '(#40),$,#51'), rel(92, 'ASSIGNSTOGROUP', '(#50,#30),$,#52'), rel(93, 'ASSIGNSTOGROUP', '(#52),$,#50'),
    rel(94, 'ASSIGNSTOGROUP', '(#30),$,#999'), rel(95, 'ASSIGNSTOGROUP', '(#30),$,#53'),
    rel(96, 'ASSOCIATESDOCUMENT', '(#30),#60'), rel(97, 'ASSOCIATESDOCUMENT', '(#70),#62'), rel(98, 'DEFINESBYTYPE', '(#30),#70'),
  ];
  const text = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
  return (await openIfc(new TextEncoder().encode(text))).store;
}

const short = (list: RelationView[]): [string, string[]][] => list.map((r) => [r.kind, r.items.map((x) => `#${x.id} ${x.name || '-'}${x.go ? ' →' : ''}${x.members === undefined ? '' : ` ${x.members}개`}${x.outer ? ' 상위' : ''}${x.typed ? ' 형식' : ''}${x.detail ? ` (${x.detail})` : ''}`)]);

describe.each(['IFC2X3', 'IFC4', 'IFC4X3'])('요소에 적힌 관계(%s)', (schema) => {
  it('벽: 부분, 끼운 것, 구멍과 채운 문, 걸친 층, 시스템, 서로를 담은 그룹과 없는 그룹, 문서(형식의 것까지)', async () => {
    const s = await store(schema);
    expect(short(relationViews(s, 30))).toEqual([
      ['parts', ['#33 P33 →', '#34 P34 →']],
      ['nested', ['#35 P35 →']],
      ['openings', ['#31 O →']],
      ['fillers', ['#32 D →']],
      ['spans', ['#21 2F →']],
      ['zone', ['#50 임대 A 3개 상위']],
      ['system', ['#53 구조 1개']],
      ['group', ['#52 묶음 3개', '#999 - 0개']],
      ['document', ['#60 벽 상세 (A-101 · D-1 · https://a.b/c.pdf)', '#62 형식 시방 형식 (T-9)']],
    ]);
    expect(relationViews(s, 30).find((r) => r.kind === 'group')!.items[1]!.cls).toBe('');
  });

  it('문은 구멍을 지나 벽까지, 구멍은 벽과 문을, 부분은 전체를, 층은 걸쳐 있는 요소를 가리킨다', async () => {
    const s = await store(schema);
    expect(short(relationViews(s, 32))).toEqual([['host', ['#30 W →']], ['openings', ['#31 O →']]]);
    expect(short(relationViews(s, 31))).toEqual([['host', ['#30 W →']], ['fillers', ['#32 D →']]]);
    expect(short(relationViews(s, 33))).toEqual([['whole', ['#30 W →']]]);
    expect(short(relationViews(s, 35))).toEqual([['nestIn', ['#30 W →']]]);
    expect(short(relationViews(s, 21))).toEqual([['spanned', ['#30 W →']]]);
  });

  it('실은 제 존들을, 관계가 없는 기둥과 트리에 이미 보이는 층의 모음은 아무것도 내지 않는다', async () => {
    const s = await store(schema);
    expect(short(relationViews(s, 40))).toEqual([['zone', ['#50 임대 A 3개', '#51 - 1개']], ['group', ['#52 묶음 3개 상위']]]);
    expect([relationViews(s, 36), relationViews(s, 20), relationViews(s, 10)]).toEqual([[], [], []]);
    expect('relations' in elementInfo(s, 36)).toBe(false);
    expect(elementInfo(s, 40).relations).toHaveLength(2);
  });

  it('존의 요소는 안에 든 그룹의 것까지 한 번씩만', async () => {
    const s = await store(schema);
    expect(groupMembers(s, 50).sort()).toEqual([30, 40, 41]);
    expect([groupMembers(s, 51), groupMembers(s, 999)]).toEqual([[40], []]);
  });
});
