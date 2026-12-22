import { describe, expect, it } from 'vitest';
import type { EditCommand } from '../../../src/contracts/edit';
import { EditError, isValidGuid } from '../../../src/ifc/write';
import { zipEntries, zipEntryData } from '../../../src/kernel/archive';
import { StepEnum, StepFile, StepRef, StepTyped } from '../../../src/kernel/part21';
import { latin1, load, NOW, NOW_S, open, psetsOf, refs, reopen, saveBytes, sha256 } from './helpers';

const FIXTURES = ['wall-ifc2x3.ifc', 'wall-ifc4.ifc', 'road-ifc4x3.ifc'];

/** 끝 `ENDSEC;`(DATA 끝) 자리 */
const dataEnd = (s: string) => s.lastIndexOf('ENDSEC;');

describe('편집 없이 저장', () => {
  it.each(FIXTURES)('%s: 원본과 바이트가 같다', async (name) => {
    const { bytes, w } = open(name);
    const out = await saveBytes(w);
    expect(sha256(out)).toBe(sha256(bytes));
    expect(out.length).toBe(bytes.length);
  });

  it('저장소 rawSpan이 kernel 색인 꼴이어도 같다', async () => {
    const { bytes, w } = open('wall-ifc2x3.ifc', {}, { spanStyle: 'kernel' });
    w.apply({ c: 'setAttr', targets: [20], attr: 'Name', value: 'X' });
    w.apply({ c: 'unclassify', targets: [20], ref: 61 });
    expect(new StepFile(await saveBytes(w)).has(62)).toBe(false);
    while (w.canUndo()) w.undo();
    expect(sha256(await saveBytes(w))).toBe(sha256(bytes));
  });
});

describe('이름 바꾸기', () => {
  it('IFC4: 그 인자만 바뀌고 나머지 바이트는 그대로', async () => {
    const { bytes, store, w } = open('wall-ifc4.ifc');
    const s = w.apply({ c: 'setAttr', targets: [10], attr: 'Name', value: '새 벽 建筑' });
    expect(s.dirty).toBe(true);
    expect(s.undo).toBe('Name 바꾸기');
    // 저장소 덧층이 편집을 본다(setOverlay)
    expect(store.get(10)!.args[2]).toBe('새 벽 建筑');
    expect(store.overlayCalls).toBe(1);
    const out = await saveBytes(w);
    expect(latin1(out)).toBe(latin1(bytes).replace("'Wall-A'", "'\\X2\\C0C8\\X0\\ \\X2\\BCBD\\X0\\ \\X2\\5EFA7B51\\X0\\'"));
    expect(new StepFile(out).get(10)!.args[2]).toBe('새 벽 建筑');
    w.undo();
    expect(store.get(10)!.args[2]).toBe('Wall-A');
    expect(sha256(await saveBytes(w))).toBe(sha256(bytes));
  });

  it('IFC2X3: 고친 요소는 원본 이력을 베낀 MODIFIED 이력을 가리키고, 함께 쓰던 원본 이력은 그대로', async () => {
    const { bytes, store, w } = open('wall-ifc2x3.ifc');
    w.apply({ c: 'setAttr', targets: [20], attr: 'Name', value: 'Renamed' });
    const out = await saveBytes(w);
    const f = new StepFile(out);
    const e = f.get(20)!;
    expect(e.args[2]).toBe('Renamed');
    expect(e.args[3]).toBe('외벽 建筑');
    const oh = (e.args[1] as StepRef).id;
    expect(oh).toBeGreaterThan(store.maxId);
    const h = f.get(oh)!;
    expect(h.type).toBe('IFCOWNERHISTORY');
    expect(h.args[0]).toEqual(new StepRef(3)); // 만든 사람 그대로
    expect(h.args[3]).toEqual(new StepEnum('MODIFIED'));
    expect(h.args[4]).toBe(NOW_S);
    expect(h.args[5]).toEqual(new StepRef(3)); // 파일의 첫 사용자
    expect(h.args[7]).toBe(1700000000); // 만든 날 그대로
    const app = f.get((h.args[6] as StepRef).id)!;
    expect(app.type).toBe('IFCAPPLICATION');
    expect(app.args[2]).toBe('OpenCAD IFC');
    expect(f.get(5)).toEqual(store.file.get(5));
    expect(f.get(21)!.args[1]).toEqual(new StepRef(5));
    // 바이트: OwnerHistory·Name 두 인자와 끝에 덧붙인 새 개체 말고는 같다
    const o = latin1(bytes);
    const sp = store.argSpans(20)!;
    const at = dataEnd(o);
    const head = o.slice(0, sp[2]) + `#${oh}` + o.slice(sp[3], sp[4]) + "'Renamed'" + o.slice(sp[5], at);
    const tail = o.slice(at);
    const t = latin1(out);
    expect(t.startsWith(head)).toBe(true);
    expect(t.endsWith(tail)).toBe(true);
    expect(t.slice(head.length, t.length - tail.length)).toMatch(/^(#\d+=IFC[A-Z]+\([^\n]*\);\n){3}$/);
    // 원본 문장 안 빈칸은 그대로
    expect(t).toContain(`#20= IFCWALLSTANDARDCASE( '0W6zv316LFieDTnheMHISJ', #${oh}, 'Renamed', '`);
    const { report } = await w.save();
    expect(report.problems).toEqual([]);
    expect(report.modified).toBe(1);
    expect(report.created).toBe(3);
  });

  it('글자 왕복: 중국어·이모지·따옴표·역슬래시·줄바꿈', async () => {
    const { w } = open('wall-ifc2x3.ifc');
    const s = '建筑 "벽" \\ 😀 it\'s\nline2';
    w.apply({ c: 'setAttr', targets: [21], attr: 'Description', value: s });
    const out = await saveBytes(w);
    expect(new StepFile(out).get(21)!.args[3]).toBe(s);
    const line = latin1(out)
      .split('\n')
      .find((l) => l.startsWith('#21='))!;
    expect(/^[\x20-\x7e]*$/.test(line)).toBe(true);
  });

  it('클래스에 없는 속성·비울 수 없는 속성은 거절', () => {
    const a = open('wall-ifc4.ifc').w;
    const code = (cmd: EditCommand) => {
      try {
        a.apply(cmd);
      } catch (e) {
        return (e as EditError).code;
      }
      return 'ok';
    };
    expect(code({ c: 'setAttr', targets: [10], attr: 'LongName', value: 'x' })).toBe('attr.missing');
    expect(code({ c: 'setAttr', targets: [30], attr: 'Tag', value: 'x' })).toBe('attr.missing');
    expect(code({ c: 'setAttr', targets: [30], attr: 'LongName', value: '1층' })).toBe('ok');
    expect(code({ c: 'setAttr', targets: [1], attr: 'LongName', value: 'House project' })).toBe('ok');
    expect(code({ c: 'setAttr', targets: [10], attr: 'Name', value: null })).toBe('ok');
    expect(code({ c: 'setAttr', targets: [20], attr: 'Name', value: null })).toBe('attr.required');
    expect(code({ c: 'setAttr', targets: [999], attr: 'Name', value: 'x' })).toBe('target.missing');
  });

  it('틀린 명령은 아무것도 바꾸지 않는다', () => {
    const { store, w } = open('wall-ifc4.ifc');
    expect(() => w.apply({ c: 'setAttr', targets: [10, 999], attr: 'Name', value: 'x' })).toThrow(EditError);
    expect(w.overlay.empty).toBe(true);
    expect(w.dirty).toBe(false);
    expect(store.overlayCalls).toBe(0);
    // 같은 값은 기록에 남지 않는다
    const s = w.apply({ c: 'setAttr', targets: [10], attr: 'Name', value: 'Wall-A' });
    expect(s.dirty).toBe(false);
    expect(w.canUndo()).toBe(false);
  });
});

describe('속성 설정', () => {
  const fire = (targets: number[], value: string): EditCommand => ({ c: 'setProp', targets, pset: 'Pset_WallCommon', prop: 'FireRating', value: { type: 'IFCLABEL', value }, scope: 'occurrence' });

  it('함께 쓰는 세트는 고른 요소만 새 세트로 옮긴다(쓸 때 베끼기)', async () => {
    const { store, w } = open('wall-ifc2x3.ifc');
    w.apply(fire([20], 'EI90'));
    const v = w.view();
    expect(refs(v.attr(33, 'RelatedObjects'))).toEqual([21]);
    const out = await saveBytes(w);
    const r = reopen(out);
    const p20 = psetsOf(r, 20).get('Pset_WallCommon')!;
    const p21 = psetsOf(r, 21).get('Pset_WallCommon')!;
    expect(p20.id).not.toBe(32);
    expect(p21.id).toBe(32);
    expect([...p20.props]).toEqual([
      ['FireRating', 'EI90'],
      ['IsExternal', 'T'],
    ]);
    expect([...p21.props]).toEqual([
      ['FireRating', 'EI60'],
      ['IsExternal', 'T'],
    ]);
    // 속성 개체도 베꼈다(원본 #30·#31은 #32만 쓴다)
    expect(refs(r.attr(p20.id, 'HasProperties')).some((x) => x === 30 || x === 31)).toBe(false);
    expect(r.file.get(30)).toEqual(store.file.get(30));
    // 다른 세트는 그대로 따라온다
    expect(psetsOf(r, 20).has('Pset_WallCommon')).toBe(true);
    // 새 세트·관계는 IFC2X3 필수 이력(ADDED)을 단다
    const ps = r.get(p20.id)!;
    const h = r.get((ps.args[1] as StepRef).id)!;
    expect(h.type).toBe('IFCOWNERHISTORY');
    expect(h.args[3]).toEqual(new StepEnum('ADDED'));
    expect(h.args[7]).toBe(NOW_S);
    expect(isValidGuid(ps.args[0] as string)).toBe(true);

    // 이제 #32는 #21만 쓴다: 제자리에서(#30 값만) 고친다
    w.apply(fire([21], 'EI120'));
    const out2 = await saveBytes(w);
    const r2 = reopen(out2);
    expect(psetsOf(r2, 21).get('Pset_WallCommon')!.id).toBe(32);
    expect(r2.get(30)!.args[2]).toEqual(new StepTyped('IFCLABEL', 'EI120'));
    expect(psetsOf(r2, 20).get('Pset_WallCommon')!.props.get('FireRating')).toBe('EI90');
    const { report } = await w.save();
    expect(report.problems).toEqual([]);
  });

  it('쓰는 요소를 모두 고르면 제자리에서 값만 바꾼다', async () => {
    const { bytes, w } = open('wall-ifc4.ifc');
    w.apply(fire([10, 11], 'EI60'));
    const out = await saveBytes(w);
    expect(latin1(out)).toBe(latin1(bytes).replace("IFCLABEL('EI30')", "IFCLABEL('EI60')"));
  });

  it('두 관계가 함께 쓰는 세트: 빈 관계는 지운다', async () => {
    const { w } = open('wall-ifc4.ifc');
    w.apply({ c: 'setProp', targets: [12], pset: 'Pset_DoorCommon', prop: 'HandicapAccessible', value: { type: 'IFCBOOLEAN', value: true }, scope: 'occurrence' });
    const out = await saveBytes(w);
    const f = new StepFile(out);
    expect(f.has(27)).toBe(false);
    expect(f.has(28)).toBe(true);
    expect(latin1(out)).not.toContain('#27=');
    const r = reopen(out);
    expect(psetsOf(r, 12).get('Pset_DoorCommon')!.props.get('HandicapAccessible')).toBe('T');
    expect(psetsOf(r, 13).get('Pset_DoorCommon')!.props.get('HandicapAccessible')).toBe('F');
    expect(psetsOf(r, 13).get('Pset_DoorCommon')!.id).toBe(26);
    // IFC4에서 이력을 쓰지 않는 파일: 새 개체도 $
    const np = psetsOf(r, 12).get('Pset_DoorCommon')!.id;
    expect(r.get(np)!.args[1]).toBeNull();
    expect(r.idsOf('IFCOWNERHISTORY').length).toBe(0);
    expect((await w.save()).report.problems).toEqual([]);
  });

  it('세트가 없는 요소에는 새 세트와 관계를 만든다', async () => {
    const { w } = open('wall-ifc2x3.ifc');
    w.apply({ c: 'setProp', targets: [21, 22], pset: 'Pset_Acoustic', prop: 'Rating', value: { type: 'IFCREAL', value: 45 }, scope: 'occurrence' });
    const out = await saveBytes(w);
    const r = reopen(out);
    const a = psetsOf(r, 21).get('Pset_Acoustic')!;
    expect(a.props.get('Rating')).toBe(45);
    expect(psetsOf(r, 22).get('Pset_Acoustic')!.id).toBe(a.id);
    const rel = r.relationsOf(a.id, 'IFCRELDEFINESBYPROPERTIES')[0]!;
    expect(refs(r.attr(rel, 'RelatedObjects'))).toEqual([21, 22]);
    // 새 IfcRoot 둘이 같은 세션 ADDED 이력을 쓴다
    expect(r.get(rel)!.args[1]).toEqual(r.get(a.id)!.args[1]);
    expect(r.get(a.id)!.args[0]).not.toBe(r.get(rel)!.args[0]);
    expect(latin1(out)).toContain("IFCPROPERTYSINGLEVALUE('Rating',$,IFCREAL(45.),$);");
    expect((await w.save()).report.problems).toEqual([]);
  });

  it('스키마가 RelatedObjects를 SET [1:1]로 적으면 대상마다 관계를 만든다', async () => {
    const { store, w } = open('wall-ifc4.ifc');
    const s = store.schema;
    const c = s.code('IFCRELDEFINESBYPROPERTIES');
    const i = s.attrIndex(c, 'RelatedObjects');
    const attrs = s.table.attrs.map((a, k) => (k === c ? a.map((d, j) => (j === i ? { ...d, type: { k: 'set' as const, of: { k: 'entity' as const, name: 'IFCOBJECTDEFINITION' }, min: 1, max: 1 } } : d)) : a));
    Object.defineProperty(store, 'schema', { value: { ...s, table: { ...s.table, attrs } } });
    w.apply({ c: 'setProp', targets: [10, 11], pset: 'Pset_New', prop: 'A', value: { type: 'IFCLABEL', value: 'x' }, scope: 'occurrence' });
    const r = reopen(await saveBytes(w));
    const p = psetsOf(r, 10).get('Pset_New')!.id;
    expect(psetsOf(r, 11).get('Pset_New')!.id).toBe(p);
    const rels = r.relationsOf(p, 'IFCRELDEFINESBYPROPERTIES');
    expect(rels.map((x) => refs(r.attr(x, 'RelatedObjects')))).toEqual([[10], [11]]);
  });

  it('값 하나짜리가 아닌 속성은 거절하고 아무것도 바꾸지 않는다', () => {
    const { w } = open('wall-ifc2x3.ifc');
    try {
      w.apply({ c: 'setProp', targets: [22], pset: 'Pset_Finish', prop: 'Finish', value: { type: 'IFCLABEL', value: 'Tile' }, scope: 'occurrence' });
      expect.unreachable();
    } catch (e) {
      expect((e as EditError).code).toBe('prop.kind');
    }
    expect(w.overlay.empty).toBe(true);
  });

  it('타입 범위: 타입의 세트를 고치고, 없는 세트는 HasPropertySets에 단다', async () => {
    const { w } = open('wall-ifc2x3.ifc');
    w.apply({ c: 'setProp', targets: [20], pset: 'Pset_WallTypeCommon', prop: 'Reference', value: { type: 'IFCIDENTIFIER', value: 'B250' }, scope: 'type' });
    w.apply({ c: 'setProp', targets: [50], pset: 'Pset_WallTypeCommon', prop: 'IsExternal', value: { type: 'IFCBOOLEAN', value: true }, scope: 'occurrence' });
    w.apply({ c: 'setProp', targets: [21, 22], pset: 'Pset_TypeExtra', prop: 'Code', value: { type: 'IFCLABEL', value: 'T-1' }, scope: 'type' });
    const out = await saveBytes(w);
    const r = reopen(out);
    const tp = psetsOf(r, 21, 'type');
    expect(tp.get('Pset_WallTypeCommon')!.id).toBe(52);
    expect([...tp.get('Pset_WallTypeCommon')!.props]).toEqual([
      ['Reference', 'B250'],
      ['IsExternal', 'T'],
    ]);
    expect(tp.get('Pset_TypeExtra')!.props.get('Code')).toBe('T-1');
    expect(refs(r.attr(50, 'HasPropertySets'))[0]).toBe(52);
    // 고친 원본 세트 #52는 MODIFIED 이력을 단다
    const h = r.get((r.get(52)!.args[1] as StepRef).id)!;
    expect(h.args[3]).toEqual(new StepEnum('MODIFIED'));
    // 타입이 없는 요소에 타입 범위는 거절
    const x = open('wall-ifc4.ifc').w;
    expect(() => x.apply({ c: 'setProp', targets: [10], pset: 'P', prop: 'Q', value: { type: 'IFCLABEL', value: 'v' }, scope: 'type' })).toThrow(/타입/);
    expect((await w.save()).report.problems).toEqual([]);
  });

  it('같은 형식이면 속성 개체의 값 인자만 바꾼다', async () => {
    const { w } = open('wall-ifc2x3.ifc');
    w.apply({ c: 'setProp', targets: [22], pset: 'Pset_Custom', prop: 'Width', value: { type: 'IFCLENGTHMEASURE', value: 250 }, scope: 'occurrence' });
    const out = await saveBytes(w);
    expect(latin1(out)).toContain("#40=IFCPROPERTYSINGLEVALUE('Width',$,IFCLENGTHMEASURE(250.),$);");
  });
});

describe('속성 삭제', () => {
  it('함께 쓰는 세트는 베낀 세트에서 빼고, 마지막 속성을 빼면 세트와 관계를 지운다', async () => {
    const { w } = open('wall-ifc2x3.ifc');
    w.apply({ c: 'deleteProp', targets: [21], pset: 'Pset_WallCommon', prop: 'IsExternal' });
    w.apply({ c: 'deleteProp', targets: [22], pset: 'Pset_Custom', prop: 'Width' });
    const out = await saveBytes(w);
    const r = reopen(out);
    expect([...psetsOf(r, 21).get('Pset_WallCommon')!.props.keys()]).toEqual(['FireRating']);
    expect([...psetsOf(r, 20).get('Pset_WallCommon')!.props.keys()]).toEqual(['FireRating', 'IsExternal']);
    expect(psetsOf(r, 22).has('Pset_Custom')).toBe(false);
    const t = latin1(out);
    expect(t).not.toContain('#41=');
    expect(t).not.toContain('#42=');
    // 원본 속성 개체는 남긴다(다른 개체가 가리킬 수 있어서)
    expect(t).toContain('#40=');
    const { report } = await w.save();
    expect(report.problems).toEqual([]);
    expect(report.deleted).toBe(2);
  });

  it('세션에서 만든 속성은 빠지면 지운다', async () => {
    const { bytes, w } = open('wall-ifc4.ifc');
    w.apply({ c: 'setProp', targets: [30], pset: 'Pset_X', prop: 'A', value: { type: 'IFCLABEL', value: '1' }, scope: 'occurrence' });
    w.apply({ c: 'setProp', targets: [30], pset: 'Pset_X', prop: 'B', value: { type: 'IFCLABEL', value: '2' }, scope: 'occurrence' });
    w.apply({ c: 'deleteProp', targets: [30], pset: 'Pset_X', prop: 'A' });
    expect([...w.overlay.patched.values()].filter((e) => e.type === 'IFCPROPERTYSINGLEVALUE').length).toBe(1);
    w.apply({ c: 'deleteProp', targets: [30], pset: 'Pset_X', prop: 'B' });
    expect(w.overlay.empty).toBe(true);
    expect(sha256(await saveBytes(w))).toBe(sha256(bytes));
  });
});

describe('분류', () => {
  it('IFC2X3: 있는 분류 참조에는 관계 대상만 더하고, 새 체계는 IFC2X3 꼴로 만든다', async () => {
    const { w } = open('wall-ifc2x3.ifc');
    w.apply({ c: 'classify', targets: [21], system: { name: 'Uniclass', edition: '2015' }, ref: { identification: 'EF_25_10' } });
    expect(refs(w.view().attr(62, 'RelatedObjects'))).toEqual([20, 21]);
    w.apply({ c: 'classify', targets: [22], system: { name: 'OmniClass' }, ref: { identification: '23-13 11', name: 'Walls' } });
    // 이미 분류된 요소는 다시 더하지 않는다
    const s = w.apply({ c: 'classify', targets: [20], system: { name: 'Uniclass', edition: '2015' }, ref: { identification: 'EF_25_10' } });
    // 분류 코드(입력 값)는 화면이 명령 이름을 옮길 때 옮기지 않게 FSI…PDI로 갇힌다
    expect(s.undo).toBe('분류 지정: \u206823-13 11\u2069');
    const out = await saveBytes(w);
    const f = new StepFile(out);
    const r = reopen(out);
    const cls = r.idsOf('IFCCLASSIFICATION');
    expect(cls.length).toBe(2);
    const c = f.get(cls[1]!)!;
    expect(c.args).toEqual(['', '', null, 'OmniClass']);
    const ref = f.get(r.idsOf('IFCCLASSIFICATIONREFERENCE')[1]!)!;
    expect(ref.args).toEqual([null, '23-13 11', 'Walls', new StepRef(cls[1]!)]);
    const rel = r.relationsOf(ref.id, 'IFCRELASSOCIATESCLASSIFICATION')[0]!;
    const re = f.get(rel)!;
    expect(re.args.length).toBe(6);
    expect(refs(re.args[4])).toEqual([22]);
    expect(f.get((re.args[1] as StepRef).id)!.type).toBe('IFCOWNERHISTORY');
    expect((await w.save()).report.problems).toEqual([]);
  });

  it('IFC4: Identification·Location·Source 자리', async () => {
    const { w } = open('wall-ifc4.ifc');
    w.apply({
      c: 'classify',
      targets: [10, 11],
      system: { name: 'Uniclass 2015', edition: '1.22', source: 'NBS' },
      ref: { identification: 'Ss_25_10_30', name: 'Wall systems', location: 'https://uniclass.thenbs.com/' },
    });
    const out = await saveBytes(w);
    const f = new StepFile(out);
    const r = reopen(out);
    const c = f.get(r.idsOf('IFCCLASSIFICATION')[0]!)!;
    expect(c.args).toEqual(['NBS', '1.22', null, 'Uniclass 2015', null, null, null]);
    const ref = f.get(r.idsOf('IFCCLASSIFICATIONREFERENCE')[0]!)!;
    expect(ref.args).toEqual(['https://uniclass.thenbs.com/', 'Ss_25_10_30', 'Wall systems', new StepRef(c.id), null, null]);
    const rel = f.get(r.idsOf('IFCRELASSOCIATESCLASSIFICATION')[0]!)!;
    expect(rel.args[1]).toBeNull();
    expect(refs(rel.args[4])).toEqual([10, 11]);
    expect((await w.save()).report.problems).toEqual([]);
  });

  it('IFC4X3: 이력을 쓰는 파일은 같은 방식, 줄바꿈은 파일 것(CRLF)', async () => {
    const { bytes, w } = open('road-ifc4x3.ifc');
    w.apply({ c: 'classify', targets: [10], system: { name: 'CCI' }, ref: { identification: 'L1', location: 'urn:cci:L1' } });
    w.apply({ c: 'setProp', targets: [10], pset: 'Pset_WallCommon', prop: 'IsExternal', value: { type: 'IFCBOOLEAN', value: true }, scope: 'occurrence' });
    const out = await saveBytes(w);
    const t = latin1(out);
    expect(t.replace(/\r\n/g, '')).not.toContain('\n');
    const f = new StepFile(out);
    const r = reopen(out);
    const c = f.get(r.idsOf('IFCCLASSIFICATION')[0]!)!;
    expect(c.args).toEqual([null, null, null, 'CCI', null, null, null]);
    const ref = f.get(r.idsOf('IFCCLASSIFICATIONREFERENCE')[0]!)!;
    expect(ref.args[0]).toBe('urn:cci:L1');
    expect(ref.args[1]).toBe('L1');
    // 새 관계는 세션 ADDED 이력, 고친 원본 세트 #12는 #5를 베낀 MODIFIED 이력
    const rel = f.get(r.idsOf('IFCRELASSOCIATESCLASSIFICATION')[0]!)!;
    expect(f.get((rel.args[1] as StepRef).id)!.args[3]).toEqual(new StepEnum('ADDED'));
    const m = f.get((f.get(12)!.args[1] as StepRef).id)!;
    expect(m.args[3]).toEqual(new StepEnum('MODIFIED'));
    expect(m.args[7]).toBe(1690000000);
    expect(f.get(5)!.args[3]).toEqual(new StepEnum('NOCHANGE'));
    expect([...psetsOf(r, 10).get('Pset_WallCommon')!.props]).toEqual([
      ['LoadBearing', 'F'],
      ['IsExternal', 'T'],
    ]);
    // IFC4X3 IfcPropertySingleValue(Name, Specification, NominalValue, Unit)
    expect(t).toContain("IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.T.),$);\r\n");
    expect((await w.save()).report.problems).toEqual([]);
    while (w.canUndo()) w.undo();
    expect(sha256(await saveBytes(w))).toBe(sha256(bytes));
  });

  it('분류 해제: 빈 관계는 지운다', async () => {
    const { w } = open('wall-ifc2x3.ifc');
    w.apply({ c: 'unclassify', targets: [20], ref: 61 });
    const out = await saveBytes(w);
    expect(latin1(out)).not.toContain('#62=');
    expect(() => w.apply({ c: 'unclassify', targets: [20], ref: 20 })).toThrow(EditError);
    expect((await w.save()).report.problems).toEqual([]);
  });
});

describe('되돌리기', () => {
  it('여러 편집을 모두 되돌리면 원본과 바이트가 같다(다시 하기 후에도)', async () => {
    const { bytes, store, w } = open('wall-ifc2x3.ifc');
    const cmds: EditCommand[] = [
      { c: 'setAttr', targets: [20, 21], attr: 'Name', value: '벽 A' },
      { c: 'setProp', targets: [20], pset: 'Pset_WallCommon', prop: 'FireRating', value: { type: 'IFCLABEL', value: 'EI90' }, scope: 'occurrence' },
      { c: 'setProp', targets: [22], pset: 'Pset_New', prop: 'N', value: { type: 'IFCINTEGER', value: 7 }, scope: 'occurrence' },
      { c: 'classify', targets: [21, 22], system: { name: 'OmniClass' }, ref: { identification: '23' } },
      { c: 'deleteProp', targets: [21], pset: 'Pset_WallCommon', prop: 'IsExternal' },
      { c: 'unclassify', targets: [20], ref: 61 },
      { c: 'setProp', targets: [20], pset: 'Pset_WallTypeCommon', prop: 'Reference', value: { type: 'IFCIDENTIFIER', value: 'Z' }, scope: 'type' },
    ];
    for (const c of cmds) w.apply(c);
    const edited = await saveBytes(w);
    expect(sha256(edited)).not.toBe(sha256(bytes));
    while (w.canUndo()) w.undo();
    expect(w.dirty).toBe(false);
    expect(w.overlay.empty).toBe(true);
    expect(sha256(await saveBytes(w))).toBe(sha256(bytes));
    while (w.canRedo()) w.redo();
    expect(sha256(await saveBytes(w))).toBe(sha256(edited));
    while (w.canUndo()) w.undo();
    expect(sha256(await saveBytes(w))).toBe(sha256(bytes));
    expect(store.get(20)!.args[2]).toBe('Wall-01');
  });

  it('되돌린 뒤 새 편집은 세션 이력을 다시 만든다', async () => {
    const { w } = open('wall-ifc2x3.ifc');
    w.apply({ c: 'setAttr', targets: [20], attr: 'Name', value: 'A' });
    w.undo();
    w.apply({ c: 'setProp', targets: [21], pset: 'P', prop: 'Q', value: { type: 'IFCLABEL', value: 'x' }, scope: 'occurrence' });
    const { blob, report } = await w.save();
    expect(report.problems).toEqual([]);
    const f = new StepFile(new Uint8Array(await blob.arrayBuffer()));
    const r = reopen(new Uint8Array(await blob.arrayBuffer()));
    const p = psetsOf(r, 21).get('P')!.id;
    expect(f.get((f.get(p)!.args[1] as StepRef).id)!.type).toBe('IFCOWNERHISTORY');
  });

  it('요약의 되돌리기·다시 하기 이름과 고침 표시', () => {
    const { w } = open('wall-ifc4.ifc');
    w.apply({ c: 'setAttr', targets: [10], attr: 'Tag', value: 'T' });
    const u = w.undo()!;
    expect(u.label).toBe('Tag 바꾸기');
    expect(u.dirty).toBe(false);
    expect(u.redo).toBe('Tag 바꾸기');
    expect(u.undo).toBeUndefined();
    const r = w.redo()!;
    expect(r.dirty).toBe(true);
    expect(w.undo()).not.toBeNull();
    expect(w.undo()).toBeNull();
  });
});

describe('저장', () => {
  it('머리 갱신은 FILE_NAME의 time_stamp와 전처리기 판만 바꾼다', async () => {
    const { bytes, w } = open('wall-ifc2x3.ifc');
    const out = await saveBytes(w, { touchHeader: true });
    const d = new Date(NOW);
    const p = (n: number) => String(n).padStart(2, '0');
    const ts = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    expect(latin1(out)).toBe(latin1(bytes).replace("'2026-01-02T03:04:05'", `'${ts}'`).replace("'Hand 1.0'", "'OpenCAD IFC 0.1.0'"));
    expect(new StepFile(out).header.preprocessorVersion).toBe('OpenCAD IFC 0.1.0');
  });

  it('.ifczip은 같은 IFC 바이트를 STORE로 싼다', async () => {
    const { w } = open('wall-ifc4.ifc', { fileName: 'C:\\models\\house.ifczip' });
    w.apply({ c: 'setAttr', targets: [11], attr: 'Name', value: '벽 B' });
    const plain = await saveBytes(w);
    const { blob, report } = await w.save({ zip: true });
    const zip = new Uint8Array(await blob.arrayBuffer());
    expect(report.bytes).toBe(zip.length);
    const entries = zipEntries(zip);
    expect(entries.map((e) => [e.name, e.method, e.size])).toEqual([['house.ifc', 0, plain.length]]);
    expect(sha256(await zipEntryData(zip, entries[0]!))).toBe(sha256(plain));
  });

  it('검사: 없는 개체를 가리키는 참조·인자 수·모르는 개체를 알린다', async () => {
    const { w } = open('wall-ifc2x3.ifc');
    w.journal.commit({ label: 'bad ref', ops: [{ k: 'arg', id: 33, arg: 5, before: '#32', after: '#9999' }], elements: [] });
    let { report } = await w.save();
    expect(report.problems.some((p) => p.code === 'ref.dangling' && p.id === 33)).toBe(true);
    expect(w.dirty).toBe(true);
    w.undo();
    w.journal.commit({ label: 'del', ops: [{ k: 'delete', id: 30, type: 'IFCPROPERTYSINGLEVALUE', args: ["'FireRating'", '$', "IFCLABEL('EI60')", '$'] }], elements: [] });
    ({ report } = await w.save());
    expect(report.problems.find((p) => p.code === 'ref.dangling')?.id).toBe(32);
    w.undo();
    w.journal.commit({
      label: 'odd',
      ops: [
        { k: 'create', id: 100, type: 'IFCPROPERTYSINGLEVALUE', args: ["'X'"] },
        { k: 'create', id: 101, type: 'IFCFOO', args: ['1'] },
        { k: 'create', id: 102, type: 'IFCPROPERTYSET', args: ["'0W6zv316LFieDTnheMHISJ'", '#5', "'Dup'", '$', '(#100)'] },
      ],
      elements: [],
    });
    ({ report } = await w.save());
    const codes = report.problems.map((p) => p.code);
    expect(codes).toContain('attr.count');
    expect(codes).toContain('type.unknown');
    expect(codes).toContain('guid.duplicate');
  });

  it('저장 전 요약', () => {
    const { w } = open('wall-ifc2x3.ifc');
    w.apply({ c: 'setAttr', targets: [20], attr: 'Name', value: 'A' });
    w.apply({ c: 'setProp', targets: [20], pset: 'Pset_WallCommon', prop: 'FireRating', value: { type: 'IFCLABEL', value: 'EI90' }, scope: 'occurrence' });
    w.apply({ c: 'classify', targets: [22], system: { name: 'OmniClass' }, ref: { identification: '23' } });
    const o = w.changes();
    expect(o.elements).toBe(2);
    expect(o.attributes).toBe(1);
    expect(o.properties).toBe(2);
    expect(o.psets).toBe(1);
    expect(o.classifications).toBe(3);
    expect(o.header).toBe(false);
    expect(w.changeLines()[0]).toBe('고른 요소 2개');
  });

  it('만든 파일은 디스크에 썼다고 알릴 때(markSaved) 저장한 것이 되고, 저장한 자리는 그 파일에 든 상태다(24차)', async () => {
    const { w } = open('wall-ifc4.ifc');
    const name = (value: string) => w.apply({ c: 'setAttr', targets: [10], attr: 'Name', value });
    name('A');
    const { blob, rev } = await w.save();
    expect(latin1(new Uint8Array(await blob.arrayBuffer()))).toContain("'A',$,$,$,$,'A1'");
    // 전에는 만들기만 해도 저장한 것으로 표시했다
    expect(w.dirty).toBe(true);
    name('B');
    w.markSaved(rev);
    expect(w.dirty).toBe(true);
    w.undo();
    expect(w.dirty).toBe(false);
    w.undo();
    expect(w.dirty).toBe(true);
  });

  it('보고: 만든·고친·지운 수와 걸린 시간', async () => {
    const { w } = open('wall-ifc4.ifc');
    w.apply({ c: 'setProp', targets: [12], pset: 'Pset_DoorCommon', prop: 'HandicapAccessible', value: { type: 'IFCBOOLEAN', value: true }, scope: 'occurrence' });
    const { report, blob } = await w.save();
    expect(report).toMatchObject({ created: 3, modified: 0, deleted: 1, problems: [] });
    expect(report.bytes).toBe(blob.size);
    expect(report.ms).toBeGreaterThanOrEqual(0);
    expect(load('wall-ifc4.ifc').length).toBeLessThan(blob.size);
  });
});
