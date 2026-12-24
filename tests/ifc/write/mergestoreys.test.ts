/**
 * 겹친 파일을 합치며 같은 층 묶기(60차 — storeys.ts). 답은 앱의 셈이 아니라 파일을 만든 표에서 나오고, 합친 파일은 앱의 파서와 행렬을 쓰지 않는 읽개로 본다
 */
import { describe, expect, it } from 'vitest';
import type { AttrType, MergeBase, MergeSeat } from '../../../src/contracts';
import { loadSchema, SCHEMA_IDS } from '../../../src/ifc/schema';
import { mergeStep } from '../../../src/ifc/write/merge';
import { fateOf } from '../../../src/ifc/write/storeys';
import { append } from './lengthroster';
import { bytesOf, HERE, merge, notes, opened, sound, turned } from './mergekit';
import { plain, plainArgs, plainLoose, plainMean, plainText } from './plainstep';
import { make, read, type Floor, type House, type Spec } from './storeymake';
import { check, deals } from './storeyround';

const one = (mark: number, floors: Floor[], more: Partial<Spec> & { house?: Partial<House> } = {}): Spec => ({ mark, houses: [{ name: '본관', z: 0, floors, ...more.house }], ...more });
const F = (name: string | null, z = 0, more: Partial<Floor> = {}): Floor => ({ name, z, walls: 2, ...more });
/** 표로 만든 파일들을 묶어 합치고 저장 창에 갈 말들을 준다 */
const joined = async (specs: Spec[], seats: MergeSeat[] = []) => check(specs.map(make), specs.slice(1).map((_, i) => seats[i] ?? HERE), {});
const said = async (specs: Spec[], seats?: MergeSeat[]) => (await joined(specs, seats)).parts.map((p) => notes(p.notes));

describe('같은 층 묶기', () => {
  it('이름과 높이가 같은 층은 앞 파일의 것 하나만 남고, 요소와 실은 제자리에서 그 층에 든다', async () => {
    const [a, b] = [one(0, [F('1층', 0, { sets: [['치수', 300]] }), F('2층', 3000)]), one(1, [F('1층', 0, { rooms: 1, sets: [['두께', 20]] }), F('2층', 3000), F('옥탑', 6000)])];
    const m = await joined([a, b]);
    expect(m.now.floors.map((f) => f.name)).toEqual(['1층', '2층', '옥탑']);
    expect(m.now.floors[0]!.sets).toEqual(new Map([['치수', [300]], ['두께', [20]]]));
    expect(m.now.walls.filter((w) => w.floor === m.now.floors[0]!.guid).length).toBe(5);
    expect(m.parts[0]!.notes).toEqual([{ code: 'group', n: 2, of: 1 }, { code: 'apartNew', n: 1, detail: '옥탑' }]);
    // 첫 파일의 문장은 그대로다
    const first = plain(plainText(bytesOf(make(a).text)));
    expect(m.list.slice(0, first.length)).toEqual(first);
  });

  it('켜지 않으면 층의 기록을 만들지 않고, 저장한 파일은 묶기가 없던 때와 바이트까지 같다', async () => {
    const [a, b] = [make(one(0, [F('1층'), F('2층', 3000)])).text, make(one(1, [F('1층'), F('2층', 3000)])).text];
    const { store, w } = await opened(a);
    expect('storeys' in (mergeStep(store, w, { do: 'base' }) as MergeBase)).toBe(false);
    const m = await merge(a, [[b, turned(20, [1, 2, 3])]]);
    expect(m.parts[0]!.notes.map((n) => n.code)).toEqual(['moved']);
    const list = sound(m, a, b);
    expect(list.filter((p) => p.type === 'IFCBUILDINGSTOREY').length).toBe(4);
    // 옮기지 않은 파일은 번호를 뺀 글이 둘째 파일의 글 그대로다(프로젝트·단위·문맥만 빠진다)
    const bare = (t: string): string => plainMean(t, () => '#');
    const still = plain(plainText((await merge(a, [[b]])).out)).slice(plain(a).length).map((p) => bare(p.text));
    expect(still).toEqual(plain(plainText(bytesOf(b))).filter((p) => !/^IFC(PROJECT|SIUNIT|UNITASSIGNMENT|GEOMETRICREPRESENTATIONCONTEXT)$/.test(p.type)).slice(2).map((p) => bare(p.text)));
  });

  it('이름은 앞뒤 빈칸·대소문자·유니코드 꼴만 다르면 같고, 높이는 5 mm까지 같다. 단위와 맞춘 자리를 넣어 견준다', async () => {
    const base = one(0, [F('1층'), F('2F', 3000)]);
    expect(await said([base, one(1, [F(' 1층 '.normalize('NFD'), 4.9), F('2f', 3000 - 4.9)], { unit: 'ft' })])).toEqual([{ length: expect.any(Number), group: 2, groupEmpty: 1, groupSeat: 4 }]);
    expect(await said([base, one(1, [F('1층', 5.1), F('2F', 3000 - 5.1)])])).toEqual([{ group: 0, 'group.of': 2, apartLevel: 2 }]);
    // 1.25 m 올려 맞춘 파일은 그만큼 낮게 적힌 층이 같은 층이다
    expect(await said([base, one(1, [F('1층'), F('2F', 3000)], { house: { z: -1250 } })], [turned(30, [5, 6, 1.25])])).toEqual([{ group: 2, groupEmpty: 1, groupSeat: 4, moved: 2 }]);
    expect(await said([base, one(1, [F('1층'), F('2F', 3000)])], [turned(30, [5, 6, 1.25])])).toEqual([{ moved: 2, group: 0, 'group.of': 2, apartLevel: 2 }]);
  });

  it('층 배치가 높이를 싣지 않는 파일은 Elevation으로 견주고, 두 층의 적힌 높이가 다르면 묶지 않는다', async () => {
    const flat = (mark: number): Spec => one(mark, [F('1층', 0, { seat: 'flat' }), F('2층', 3000, { seat: 'flat' })]);
    expect(await said([one(0, [F('1층'), F('2층', 3000)]), flat(1)])).toEqual([{ group: 2, groupEmpty: 1, groupSeat: 2 }]);
    expect(await said([flat(0), one(1, [F('1층'), F('2층', 3000)])])).toEqual([{ group: 2, groupEmpty: 1, groupSeat: 2 }]);
    expect(await said([one(0, [F('1층'), F('2층', 3000)]), one(1, [F('1층', 0, { said: 45000 }), F('2층', 3000, { said: null })])])).toEqual([{ group: 1, 'group.of': 1, groupShift: 1, apartSaid: 1 }]);
    // 배치도 Elevation도 없으면 높이를 모른다
    expect(await said([one(0, [F('1층')]), one(1, [F('1층', 0, { seat: 'none', said: null })])])).toEqual([{ group: 0, 'group.of': 1, apartHigh: 1 }]);
    expect(await said([one(0, [F('1층', 0, { seat: 'none', said: null })]), one(1, [F('1층')])])).toEqual([{ group: 0, 'group.of': 1, apartHigh: 1 }]);
  });

  it('맞는 층이 여럿이면 건물 이름까지 같은 것으로 좁히고, 그래도 여럿이면 두 층 모두 따로 둔다', async () => {
    const two = (mark: number, ...names: (string | null)[]): Spec => ({ mark, houses: names.map((name) => ({ name, z: 0, floors: [F('1층')] })) });
    expect(await said([two(0, '본관', '별관'), two(1, '별관', '본관')])).toEqual([{ group: 2, groupEmpty: 2 }]);
    expect(await said([two(0, '본관'), two(1, '별관', '본관')])).toEqual([{ group: 1, 'group.of': 1, groupEmpty: 1, apartHouse: 1 }]);
    expect(await said([two(0, '본관', '별관'), two(1, '')])).toEqual([{ group: 0, 'group.of': 1, apartTwice: 1 }]);
    expect(await said([one(0, [F('1층')]), one(1, [F('1층'), F('1층')])])).toEqual([{ group: 0, 'group.of': 2, apartTwice: 2 }]);
    // 하나씩이면 건물 이름이 달라도 묶고, 두 이름을 말한다
    const m = await joined([two(0, '본관'), two(1, 'Building A')]);
    expect(m.parts[0]!.notes.find((n) => n.code === 'groupHouse')).toEqual({ code: 'groupHouse', n: 1, detail: '본관 · Building A' });
    // 앞 파일의 층만 건물 밑에 없으면 묶지 않고, 거꾸로는 묶는다
    expect(await said([two(0, null), two(1, '본관')])).toEqual([{ group: 0, 'group.of': 1, apartHouse: 1 }]);
    expect(await said([two(0, '본관'), two(1, null)])).toEqual([{ group: 1 }]);
  });

  it('셋째 파일의 층은 둘째 파일에서 온 층에도 묶이고, 옮겨 붙은 속성 세트까지 견준다', async () => {
    const far = turned(15, [3, 4, 0.5]);
    const m = await joined([one(0, [F('1층')]), one(1, [F('1층', 0, { sets: [['치수', 300]] }), F('2층', 3000)], { house: { z: -500 }, unit: 'm' }), one(2, [F('1층', 0, { sets: [['치수', 450]] }), F('2층', 3000)], { unit: 'in' })], [far]);
    expect(m.now.floors.map((f) => f.name)).toEqual(['1층', '2층']);
    expect(m.parts.map((p) => notes(p.notes).group)).toEqual([1, 2]);
    expect(m.parts[1]!.notes.find((n) => n.code === 'groupSet')).toEqual({ code: 'groupSet', n: 1, detail: '치수' });
  });

  it('묶은 층에 이름이 같은 세트가 있으면 내용이 같은 것은 말없이, 다른 것은 말하고 뺀다', async () => {
    const other = (sets: [string, number][], unit: Spec['unit'], bundled = false): Spec => one(1, [F('1층', 0, { sets })], { unit, bundled });
    const base = one(0, [F('1층', 0, { sets: [['치수', 304.8], ['빛', 10]] })]);
    expect(await said([base, other([['치수', 304.8]], 'ft')])).toEqual([{ length: expect.any(Number), group: 1, groupEmpty: 1 }]);
    expect(await said([base, other([['치수', 304.9], ['빛', 10], ['소리', 5]], 'mm', true)])).toEqual([{ group: 1, groupSet: 1, groupEmpty: 1 }]);
    // 값의 단위를 따로 적었으면 그 단위로 읽는다
    const text = make(one(1, [F('1층', 0, { sets: [['치수', 304.8]] })])).text.replace(/(IFCPROPERTYSINGLEVALUE\('폭',\$,IFCLENGTHMEASURE\()304\.8\),\$/, '$11.),#90001');
    const foot = append(text, "#90001=IFCCONVERSIONBASEDUNIT(#90002,.LENGTHUNIT.,'FOOT',#90003);\n#90002=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);\n#90003=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),#90004);\n#90004=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);");
    expect(notes((await merge(make(base).text, [[foot]], { group: true })).parts[0]!.notes)).toEqual({ group: 1, groupEmpty: 1 });
    // 세트 묶음의 일부만 겹치면 나눌 수 없으므로 층을 따로 둔다
    const both = make(one(1, [F('1층', 0, { sets: [['치수', 1], ['소리', 5]] })])).text;
    const rels = [...both.matchAll(/^#\d+=IFCRELDEFINESBYPROPERTIES\(.*,(#\d+)\);$/gm)];
    const odd = both.replace(rels[0]![0], rels[0]![0].replace(`${rels[0]![1]});`, `IFCPROPERTYSETDEFINITIONSET((${rels[0]![1]},${rels[1]![1]})));`)).replace(`${rels[1]![0]}\n`, '');
    const m = await merge(make(base).text, [[odd]], { group: true });
    sound(m, make(base).text, odd);
    expect(m.parts[0]!.notes.at(-1)).toEqual({ code: 'apartLink', n: 1, detail: '1층 IfcRelDefinesByProperties' });
  });

  it('층의 설명과 형상·모르는 관계·부분 층은 조용히 넘기지 않는다', async () => {
    const base = one(0, [F('1층', 0, { note: '가' }), F('2층', 3000, { said: null })]);
    expect(await said([base, one(1, [F('1층', 0, { note: '나' }), F('2층', 3000)])])).toEqual([{ group: 2, groupText: 2, groupEmpty: 1 }]);
    expect(await said([base, one(1, [F('1층', 0, { shape: true }), F('2층', 3000, { odd: true })])])).toEqual([{ group: 0, 'group.of': 2, apartShape: 1, apartLink: 1 }]);
    expect(await said([base, one(1, [F('1층', 0, { kind: 'PARTIAL' }), F(null, 3000), F(' ', 3000)])])).toEqual([{ group: 0, 'group.of': 3, apartPart: 1, apartBlank: 2 }]);
    // 적지 않은 종류는 ELEMENT다. 층 안의 층은 바깥 층이 묶이면 그 밑으로 간다
    const m = await joined([base, one(1, [F('1층', 0, { kind: null, inner: '1층' })])]);
    expect(notes(m.parts[0]!.notes)).toEqual({ group: 1, 'group.of': 1, groupEmpty: 1, apartPart: 1 });
    expect(m.now.floors.map((f) => f.name)).toEqual(['1층', '2층', '1층']);
    expect(m.now.floors[2]!.up).toEqual([m.now.floors[0]!.id]);
    // 다른 스키마의 클래스나 복합 인스턴스가 가리켜도 모르는 것이다
    const text = make(one(1, [F('1층')])).text;
    const floor = /#(\d+)=IFCBUILDINGSTOREY/.exec(text)![1]!;
    for (const [more, name] of [[`#90001=IFCRELNEWFANGLED('1${'9'.repeat(21)}',$,$,$,#${floor});`, 'IFCRELNEWFANGLED'], [`#90001=(IFCROOT('1${'9'.repeat(21)}',$,$,$) IFCRELNEW(#${floor}));`, /IFCROOT/]] as const) {
      const part = (await merge(make(base).text, [[append(text, more)]], { group: true })).parts[0]!;
      expect(part.notes[0]).toEqual({ code: 'group', n: 0, of: 1 });
      expect(part.notes[1]).toEqual({ code: 'apartLink', n: 1, detail: typeof name === 'string' ? `1층 ${name}` : expect.stringMatching(name) });
    }
  });

  it('층의 배치를 셈할 수 없으면 묶지 않고, 격자 배치에 놓인 층은 차이만큼 옮겨 묶는다', async () => {
    const base = make(one(0, [F('1층')])).text;
    const text = make(one(1, [F('1층')], { site: false })).text;
    const [, seat, house] = /=IFCBUILDINGSTOREY\('[^']*',\$,'1층',\$,\$,#(\d+)/.exec(text)!.concat(/=IFCBUILDING\('[^']*',\$,'본관',\$,\$,#(\d+)/.exec(text)![1]!);
    // 층과 건물의 배치가 서로를 부모로 삼았다
    const round = text.replace(new RegExp(`(#${house}=IFCLOCALPLACEMENT\\()\\$`), `$1#${seat}`);
    const m = await merge(base, [[round]], { group: true });
    expect(m.parts[0]!.notes.slice(0, 2)).toEqual([{ code: 'group', n: 0, of: 1 }, { code: 'apartHigh', n: 1, detail: '1층' }]);
    sound(m, base, round);
    // 격자의 교점 (4, 3) m에 놓인 층: 벽은 그 자리에 있어야 한다
    const ax = (n: number, a: string, b: string): string => `#${n}=IFCGRIDAXIS('${n}',#${n + 1},.T.);\n#${n + 1}=IFCPOLYLINE((#${n + 2},#${n + 3}));\n#${n + 2}=IFCCARTESIANPOINT((${a}));\n#${n + 3}=IFCCARTESIANPOINT((${b}));`;
    const grid = append(text.replace(new RegExp(`#${seat}=IFCLOCALPLACEMENT\\([^;]*;`), `#${seat}=IFCGRIDPLACEMENT(${text.includes("'IFC4X3") ? '$,' : ''}#90001,$);`), `#90001=IFCVIRTUALGRIDINTERSECTION((#90020,#90010),(0.,0.,0.));\n${ax(90010, '4000.,0.', '4000.,9000.')}\n${ax(90020, '0.,3000.', '9000.,3000.')}\n#90030=IFCGRID('1${'8'.repeat(21)}',$,'격자',$,$,#90031,$,(#90010),(#90020),$,.RECTANGULAR.);\n#90031=IFCLOCALPLACEMENT($,#90032);\n#90032=IFCAXIS2PLACEMENT3D(#90033,$,$);\n#90033=IFCCARTESIANPOINT((0.,0.,0.));`);
    const g = await merge(base, [[grid]], { group: true });
    const list = sound(g, base, grid);
    expect(notes(g.parts[0]!.notes)).toMatchObject({ group: 1, groupSeat: 2 });
    const [was, now] = [read(plain(text), 'mm'), read(list, 'mm')];
    for (const w of was.walls) now.walls.find((x) => x.name === w.name)!.at.forEach((v, i) => expect(v).toBeCloseTo(w.at[i]! + (i === 3 ? 4000 : i === 7 ? 3000 : 0), 4));
    // 층의 옛 배치에 쓰던 축은 이 시험이 떼어 놓은 것이다
    expect(plainLoose(list)).toEqual(plainLoose(plain(grid)));
  });

  it('층의 배치가 격자 배치의 부모이면 그 배치를 남겨 제자리를 지킨다', async () => {
    const [base, text] = [make(one(0, [F('1층')], { schema: 'IFC4X3_ADD2' })).text, make(one(1, [F('1층')], { schema: 'IFC4X3_ADD2' })).text];
    const seat = /=IFCBUILDINGSTOREY\('[^']*',\$,'1층',\$,\$,#(\d+)/.exec(text)![1]!;
    const linear = append(text, `#90001=IFCLINEARPLACEMENT(#${seat},$,#90002);\n#90002=IFCAXIS2PLACEMENT3D(#90003,$,$);\n#90003=IFCCARTESIANPOINT((1.,2.,3.));\n#90004=IFCBUILDINGELEMENTPROXY('1${'8'.repeat(21)}',$,'기계',$,$,#90001,$,$,$);`);
    const m = await merge(base, [[linear, turned(0, [0, 0, 0])]], { group: true });
    const list = sound(m, base, linear);
    expect(notes(m.parts[0]!.notes).group).toBe(1);
    const at = plainArgs(list.find((p) => p.type === 'IFCLINEARPLACEMENT')!)[0]!;
    expect(list.find((p) => `#${p.id}` === at)?.type).toBe('IFCLOCALPLACEMENT');
    expect(plainLoose(list)).toEqual([]);
  });

  it('세 스키마에서 층을 가리킬 수 있는 자리마다 옮길지 정해 두었고, 옮기는 자리는 한 층에 여럿일 수 있다', async () => {
    const unknown = new Set<string>();
    for (const id of SCHEMA_IDS) {
      const schema = await loadSchema(id);
      const { names, parent, attrs, selects, display, abstract } = schema.table;
      const code = schema.code('IFCBUILDINGSTOREY');
      const chain = new Set<string>();
      for (let t: number = code; t >= 0; t = parent[t]!) chain.add(names[t]!);
      const reaches = (t: AttrType): boolean => ('of' in t ? reaches(t.of) : t.k === 'entity' ? chain.has(t.name) : t.k === 'select' && selects.get(t.name)!.some((n) => chain.has(n.toUpperCase()) || (selects.has(n.toUpperCase()) && reaches({ k: 'select', name: n.toUpperCase() }))));
      /** 역속성의 개수 상한. 상위 클래스에 적힌 것까지 */
      const limit = (cls: number, attr: string): number | undefined => schema.inverses(code).find((v) => v.attr.toUpperCase() === attr.toUpperCase() && schema.isSubtype(cls, v.source))?.max;
      const fates: Record<string, number> = { move: 0, leave: 0, sets: 0 };
      for (let c = 0; c < names.length; c++) {
        if (abstract[c]) continue;
        for (const a of attrs[c]!) {
          if (!reaches(a.type)) continue;
          const fate = fateOf(names[c]!, a.name);
          if (!fate) {
            unknown.add(`${display[c]}.${a.name}`);
            continue;
          }
          fates[fate]!++;
          // -1은 한없이. 층을 참조된 요소로 적는 자리는 IFC4X3에만 역속성이 있다
          expect(limit(c, a.name), `${id} ${display[c]}.${a.name}`).toBe(fate === 'leave' ? 1 : a.name === 'RelatedElements' && id !== 'IFC4X3' ? undefined : -1);
        }
      }
      expect([fates.leave, fates.sets]).toEqual([1, 1]);
      expect(fates.move).toBeGreaterThan(14);
    }
    expect([...unknown].sort()).toMatchInlineSnapshot(`
      [
        "IfcMove.MoveFrom",
        "IfcMove.MoveTo",
        "IfcRelAssociates.RelatedObjects",
        "IfcRelAssociatesMaterial.RelatedObjects",
        "IfcRelAssociatesProfileDef.RelatedObjects",
        "IfcRelAssociatesProfileProperties.RelatedObjects",
        "IfcRelContainedInSpatialStructure.RelatedElements",
        "IfcRelDeclares.RelatedDefinitions",
        "IfcRelDefinesByObject.RelatedObjects",
        "IfcRelDefinesByObject.RelatingObject",
        "IfcRelDefinesByType.RelatedObjects",
        "IfcRelInteractionRequirements.LocationOfInteraction",
        "IfcRelInterferesElements.RelatedElement",
        "IfcRelInterferesElements.RelatingElement",
        "IfcRelNests.RelatedObjects",
        "IfcRelOverridesProperties.RelatedObjects",
        "IfcRelPositions.RelatedProducts",
        "IfcSpaceProgram.RequestedLocation",
      ]
    `);
  });

  it('이름·높이·단위·자리·관계를 무작위로 지은 파일 둘셋을 묶어도 요소마다의 층과 자리, 층마다의 세트와 관계, 창이 말하는 수가 표와 같다', async () => {
    const sum: Record<string, number> = {};
    for (let seed = 1; seed <= 150; seed++) await deals(seed, sum);
    expect([sum['벌'], sum['요소'], sum['묶은 층'], sum['따로 둔 층']]).toMatchInlineSnapshot(`
      [
        150,
        1351,
        75,
        566,
      ]
    `);
    // 갈래와 까닭마다 한 번은 나왔다
    for (const key of ['groupHouse', 'groupSet', 'groupText', 'groupEmpty', 'groupSeat', 'apartNew', 'apartLevel', 'apartSaid', 'apartTwice', 'apartBlank', 'apartHigh', 'apartPart', 'apartHouse', 'apartShape', 'apartLink', '부모 배치를 바꾼 요소', '둘째 파일의 층에 묶은 셋째 파일', '고친 첫 파일', 'IFC2X3', 'IFC4', 'IFC4X3_ADD2', '단위가 다른 파일', '대지 없음', '측량 좌표', '돌린', '문맥의 좌표계', '건물 여럿', '층 없는 파일', '프로젝트에 바로 붙은 층', '배치 없는 건물', '층을 여럿 가리키는 관계', '세트 묶음', '실이 든 층', '층 안의 층', '배치 없는 층', '벽과 배치를 함께 쓰는 층', '높이를 요소가 싣는 층', 'Elevation 없음', 'Elevation 다름', '이름 빔']) expect([key, sum[key] ?? 0]).not.toEqual([key, 0]);
  });
});

/** 사람이 고른 짝: 「파일의 층 이름 → 앞 파일의 층 이름」 */
const byHand = async (specs: Spec[], picks: [file: number, floor: string, to: number, floor: string][], seats: MergeSeat[] = []) => {
  const files = specs.map(make);
  const guid = (i: number, name: string): string => files[i]!.floors.find((f) => f.name === name)!.guid;
  const m = await check(files, specs.slice(1).map((_, i) => seats[i] ?? HERE), {}, undefined, new Map(picks.map(([i, a, j, b]) => [guid(i, a), guid(j, b)])));
  /** 요소가 든 층의 이름 → 요소의 수 */
  const counts = m.now.floors.map((f): [string, number] => [f.name, m.now.walls.filter((w) => w.floor === f.guid).length]);
  return { ...m, counts, says: m.parts.map((p) => notes(p.notes)) };
};

describe('사람이 짝지은 층 묶기(61차)', () => {
  const base = one(0, [F('1층', 0, { sets: [['치수', 300]] }), F('2층', 3000)]);

  it('이름과 높이가 달라도 고른 층에 묶고, 엇갈리게 고르거나 여러 층을 한 층에 묶어도 요소는 제자리에 있다', async () => {
    const other = one(1, [F('1F', 150, { sets: [['치수', 310]] }), F('2F', 3000), F('다락', 4500, { rooms: 1 })], { unit: 'ft', shared: true });
    const apart = await byHand([base, other], [[1, '1F', 0, '1층'], [1, '2F', 0, '2층']], [turned(25, [3, 4, 0])]);
    expect(apart.counts).toEqual([['1층', 4], ['2층', 4], ['다락', 3]]);
    expect(apart.says[0]).toMatchObject({ group: 2, 'group.of': 1, groupPick: 2, groupLevel: 1, groupSet: 1, apartNew: 1 });
    expect(apart.parts[0]!.notes.find((n) => n.code === 'groupLevel')!.detail).toBe('1F 150 → 0 mm');
    const crossed = await byHand([base, other], [[1, '1F', 0, '2층'], [1, '2F', 0, '1층']]);
    expect([crossed.counts, crossed.says[0]!.groupLevel]).toEqual([[['1층', 4], ['2층', 4], ['다락', 3]], 2]);
    // 층 셋을 한꺼번에 가리키는 분류·모음·세트에는 남는 층이 한 번만 적힌다
    const all = await byHand([base, other], [[1, '1F', 0, '2층'], [1, '2F', 0, '2층'], [1, '다락', 0, '2층']]);
    expect([all.counts, all.says[0]!.groupEmpty]).toEqual([[['1층', 2], ['2층', 9]], 1]);
    const lists = all.list.filter((p) => ['IFCRELASSOCIATESCLASSIFICATION', 'IFCRELASSIGNSTOGROUP'].includes(p.type)).map((p) => plainArgs(p)[4]);
    expect(lists).toEqual([`(#${all.now.floors[1]!.id})`, `(#${all.now.floors[1]!.id})`]);
  });

  it('고른 것이 이름과 높이보다 앞서고, 고른 층이 있어도 다른 층은 전처럼 저절로 묶인다', async () => {
    const m = await byHand([base, one(1, [F('1층'), F('2층', 3000)])], [[1, '1층', 0, '2층']]);
    expect(m.counts).toEqual([['1층', 2], ['2층', 6]]);
    expect(m.says[0]).toMatchObject({ group: 2, groupPick: 1 });
  });

  it('셋째 파일의 층을 둘째 파일의 층과 묶을 수 있고, 그 층이 첫 파일의 층에 묶이면 따라간다. 사람이 묶은 층과 이름·높이가 같은 층은 저절로 따라간다', async () => {
    const [b, c] = [one(1, [F('1F', 150), F('RF', 6000)]), one(2, [F('1F', 150), F('Level 1', 200), F('Roof', 6300)], { unit: 'm' })];
    const m = await byHand([base, b, c], [[1, '1F', 0, '1층'], [2, 'Level 1', 1, '1F'], [2, 'Roof', 1, 'RF']]);
    expect(m.counts).toEqual([['1층', 8], ['2층', 2], ['RF', 4]]);
    expect(m.says[1]).toMatchObject({ group: 3, groupPick: 2 });
    // 앞 파일의 층만 가리키는 짝이면 파일의 차례를 바꿔도 요소마다의 층과 자리가 같다
    const picks: Parameters<typeof byHand>[1] = [[1, 'RF', 0, '2층'], [2, 'Roof', 0, '2층'], [1, '1F', 0, '1층'], [2, '1F', 0, '1층'], [2, 'Level 1', 0, '1층']];
    const [x, y] = [await byHand([base, b, c], picks), await byHand([base, c, b], picks.map(([i, ...rest]) => [3 - i, ...rest]))];
    const placed = ({ now }: typeof x): unknown[] => now.walls.map((w) => [w.name, w.floor, w.at.map((v) => Math.round(v * 1e6) / 1e6 + 0)]).sort();
    expect(placed(x)).toEqual(placed(y));
  });

  it('둘째 파일의 여러 층을 한 층에 묶었어도, 셋째 파일의 같은 층들은 저마다 저절로 그 층에 묶인다', async () => {
    const other = (mark: number, ...more: Floor[]): Spec => one(mark, [F('1층'), F('중층', 1500), ...more, F('2층', 3000)]);
    const m = await byHand([base, other(1), other(2)], [[1, '중층', 0, '1층']]);
    expect(m.counts).toEqual([['1층', 10], ['2층', 6]]);
    expect(m.says.map((n) => [n.group, n.groupPick])).toEqual([[3, 1], [3, undefined]]);
    // 같은 층이 둘이면 그것만 따로 둔다
    const twice = await byHand([base, other(1), other(2, F('중층', 1502))], [[1, '중층', 0, '1층']]);
    expect(twice.says[1]).toMatchObject({ group: 2, 'group.of': 2, apartTwice: 2 });
  });

  it('구조 때문에 묶지 않는 층과 담지 않은 파일의 층은 골라도 묶지 않고, 서로 이어진 두 층은 한 층에 묶지 않는다', async () => {
    const files = [one(0, [F('1층', 0, { inner: '중층' }), F('떠도는 층', 0, { off: true })]), one(1, [F('A', 0, { shape: true }), F('B', 0, { odd: true }), F('C', 0, { off: true }), F('D', 0, { inner: 'E' }), F('G', 0)])];
    const m = await byHand(files, [[1, 'A', 0, '1층'], [1, 'B', 0, '1층'], [1, 'C', 0, '1층'], [1, 'E', 0, '1층'], [1, 'D', 0, '중층'], [1, 'G', 0, '떠도는 층']]);
    expect(m.parts[0]!.loose!.map((l) => l.stuck)).toEqual(['shape', 'link', 'loose', undefined, 'inner', undefined]);
    expect(m.says[0]).toMatchObject({ group: 0, 'group.of': 6 });
    const tied = await byHand([base, one(1, [F('A'), F('B', 100)], { tied: true })], [[1, 'A', 0, '1층'], [1, 'B', 0, '1층']]);
    expect(tied.parts[0]!.loose!.map((l) => [l.name, !!l.to, l.failed])).toEqual([['A', true, undefined], ['B', false, 'IfcRelAssignsToProduct']]);
    // 저마다 다른 층에 묶으면 된다
    expect((await byHand([base, one(1, [F('A'), F('B', 100)], { tied: true })], [[1, 'A', 0, '1층'], [1, 'B', 0, '2층']])).says[0]!.group).toBe(2);
  });

  it('묶어서 남은 층의 높이가 달리 읽히거나 요소가 건물 밖으로 나가면 말한다', async () => {
    // 2층만 제 높이에 놓인 파일에서 2층이 묶이면, 1층은 적힌 높이로 읽힌다
    const m = await byHand([base, one(1, [F('A', 0, { said: 45000 }), F('B', 3000)])], [[1, 'B', 0, '2층']]);
    expect(m.parts[0]!.notes.find((n) => n.code === 'groupShift')).toEqual({ code: 'groupShift', n: 1, detail: 'A 0 → 45000 mm' });
    // 건물 없는 층: 저절로는 묶지 않지만 고르면 묶고 말한다
    const bare: Spec = { mark: 0, houses: [{ name: null, z: 0, floors: [F('1층')] }] };
    expect((await byHand([bare, one(1, [F('1층')])], [[1, '1층', 0, '1층']])).says[0]).toMatchObject({ group: 1, groupPick: 1, groupBare: 1, groupEmpty: 1 });
  });

  it('층의 배치가 앞 층의 배치에 이어진 파일도 떠도는 축을 남기지 않는다', async () => {
    const m = await joined([one(0, [F('1층'), F('2층', 3000), F('3층', 6000)]), one(1, [F('1층', 0, { turn: 30 }), F('2층', 3000, { seat: 'over' }), F('3층', 6000, { seat: 'over' })])]);
    // 요소 여섯의 배치만 다시 적는다
    expect(notes(m.parts[0]!.notes)).toEqual({ group: 3, groupEmpty: 1, groupSeat: 6 });
    expect(m.now.walls.filter((w) => m.now.parentSeat(w.name) === m.now.seatOf(w.floor)).length).toBe(12);
  });

  it('고른 짝을 넣은 무작위 파일들도 요소마다의 층과 자리, 층마다의 세트와 관계, 층 목록의 높이, 창이 말하는 수가 표와 같다', async () => {
    const sum: Record<string, number> = {};
    for (let seed = 1; seed <= 120; seed++) await deals(seed, sum, true);
    expect(['벌', '요소', '묶은 층', '따로 둔 층', 'groupPick', '층 높이', '견주지 않은 층 높이'].map((k) => sum[k])).toMatchInlineSnapshot(`
      [
        120,
        1057,
        173,
        342,
        132,
        649,
        3,
      ]
    `);
    for (const key of ['groupPick', 'groupLevel', 'groupBare', 'groupShift', 'groupSet', 'groupText', 'groupEmpty', '고른 층: picked', '고른 층: failed', '고른 층: free', '고른 층: inner', '고른 층: loose', '고른 층: shape', '고른 층: link', '여럿을 한 층에', '엇갈린 짝', '둘째 파일의 층을 고름', '담지 않은 파일의 층을 고름', '앞 층의 배치에 놓인 층', '둘째 파일의 층에 묶은 셋째 파일']) expect([key, sum[key] ?? 0]).not.toEqual([key, 0]);
  });
});
