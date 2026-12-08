import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSchema } from '../../../src/ifc/schema';
import { emitModule, generate, parseExpress, SOURCES, toCompact } from '../../../tools/schema/gen-schema.mjs';
import { fixture } from '../parse/helpers';

const text = fixture('constructs.exp');
const compact = toCompact(parseExpress(text, 'constructs.exp'), { id: 'IFC4', release: 'test constructs', source: 'https://example.invalid/constructs.exp' });
const s = buildSchema(compact);
const T = (n: string) => s.code(n);
const names = (t: number) => s.table.attrs[t]!.map((a) => a.name);

describe('EXPRESS 해석 — 형(TYPE)', () => {
  it('정의형: 기본형·폭·정밀도·사슬·모음은 기본형으로, 전체 밑형은 definedType으로', () => {
    const d = s.table.defined;
    expect(d.get('IFCLABEL')).toBe('STRING');
    expect(d.get('IFCTEXT')).toBe('STRING');
    expect(d.get('IFCGLOBALLYUNIQUEID')).toBe('STRING');
    expect(d.get('IFCPOSITIVELENGTHMEASURE')).toBe('REAL');
    expect(d.get('IFCPRECISE')).toBe('REAL');
    expect(d.get('IFCNUMERIC')).toBe('NUMBER');
    expect(d.get('IFCBOOL')).toBe('BOOLEAN');
    expect(d.get('IFCLOGIC')).toBe('LOGICAL');
    expect(d.get('IFCBLOB')).toBe('BINARY');
    expect(d.get('IFCCOMPOUNDANGLE')).toBe('INTEGER');
    expect(d.get('IFCLINEINDEX')).toBe('INTEGER');
    expect(s.definedType('IfcCompoundAngle')).toEqual({ k: 'list', of: { k: 'base', base: 'INTEGER' }, min: 3, max: 4 });
    expect(s.definedType('IFCCOMPLEXNUMBER')).toEqual({ k: 'array', of: { k: 'base', base: 'REAL' }, min: 1, max: 2 });
    expect(s.definedType('ifclineindex')).toEqual({ k: 'list', of: { k: 'defined', name: 'IFCCOUNT' }, min: 2, max: -1 });
    expect(s.definedType('IfcPositiveLengthMeasure')).toEqual({ k: 'defined', name: 'IFCLENGTHMEASURE' });
  });

  it('열거형(값은 대문자)과 SELECT(엔터티·정의형·다른 SELECT 섞임)', () => {
    expect(s.table.enums.get('IFCKINDENUM')).toEqual(['ALPHA', 'BETA', 'USERDEFINED', 'NOTDEFINED']);
    expect(s.table.selects.get('IFCVALUE')).toEqual(['IFCMEASUREVALUE', 'IFCLABEL', 'IFCTHING']);
    expect(s.table.selects.get('IFCMEASUREVALUE')).toEqual(['IFCLENGTHMEASURE', 'IFCPOSITIVELENGTHMEASURE']);
    expect(s.table.selects.get('IFCSEGMENTINDEXSELECT')).toEqual(['IFCLINEINDEX', 'IFCCOMPOUNDANGLE']);
  });

  it('FUNCTION·PROCEDURE·RULE·CONSTANT·SUBTYPE_CONSTRAINT·USE·REFERENCE는 건너뛴다', () => {
    const m = parseExpress(text);
    expect(m.name).toBe('TEST_CONSTRUCTS');
    expect([...m.entities.keys()].sort()).toEqual(
      ['IFCCARTESIAN', 'IFCDEEPERTHING', 'IFCOTHERTHING', 'IFCOWNERREL', 'IFCPOINT', 'IFCREL', 'IFCROOT', 'IFCSPECIALTHING', 'IFCTHING'],
    );
    expect(m.types.has('IFCHELPER')).toBe(false);
    expect(m.types.has('DUMMYCONSTANT')).toBe(false);
  });
});

describe('EXPRESS 해석 — 엔터티', () => {
  it('ABSTRACT·SUPERTYPE OF(ANDOR 포함)·SUBTYPE OF, 이름 표는 대문자·이름순', () => {
    expect(s.table.names).toEqual([...s.table.names].sort());
    expect(s.table.abstract[T('IFCROOT')]).toBe(1);
    expect(s.table.abstract[T('IFCPOINT')]).toBe(1);
    expect(s.table.abstract[T('IFCTHING')]).toBe(0);
    expect(s.table.parent[T('IFCTHING')]).toBe(T('IFCROOT'));
    expect(s.table.parent[T('IFCROOT')]).toBe(-1);
    expect(s.table.display[T('IFCSPECIALTHING')]).toBe('IfcSpecialThing');
    expect(s.table.display.map((n) => n.toUpperCase())).toEqual(s.table.names);
    expect(s.caseName('IFCSPECIALTHING')).toBe('IfcSpecialThing');
    expect(s.caseName('ifckindenum')).toBe('IfcKindEnum');
    expect(s.caseName('NOT_THERE')).toBe('NOT_THERE');
  });

  it('명시 속성: 상속 펼치기, OPTIONAL, 여러 이름 한 줄, 모음 범위·중첩·OPTIONAL/UNIQUE 원소, BAG', () => {
    const t = T('IfcThing');
    expect(names(t)).toEqual(['GlobalId', 'Name', 'Kind', 'Width', 'Height', 'Points', 'Grid', 'Tags', 'Corners', 'Bag', 'Unbounded', 'Angle', 'Flag', 'Logic', 'Raw', 'Seg']);
    const a = (n: string) => s.table.attrs[t]![s.attrIndex(t, n)]!;
    expect(a('GlobalId')).toEqual({ name: 'GlobalId', optional: false, type: { k: 'defined', name: 'IFCGLOBALLYUNIQUEID' } });
    expect(a('Kind').type).toEqual({ k: 'enum', name: 'IFCKINDENUM' });
    expect(a('Width')).toEqual({ name: 'Width', optional: true, type: { k: 'defined', name: 'IFCPOSITIVELENGTHMEASURE' } });
    expect(a('Height').optional).toBe(true);
    expect(a('Points').type).toEqual({ k: 'list', min: 2, max: -1, of: { k: 'entity', name: 'IFCPOINT' } });
    expect(a('Grid').type).toEqual({ k: 'list', min: 2, max: -1, of: { k: 'list', min: 2, max: -1, of: { k: 'entity', name: 'IFCPOINT' } } });
    expect(a('Tags').type).toEqual({ k: 'set', min: 1, max: -1, of: { k: 'defined', name: 'IFCLABEL' } });
    expect(a('Corners').type).toEqual({ k: 'array', min: 1, max: 3, of: { k: 'entity', name: 'IFCPOINT' } });
    expect(a('Bag')).toEqual({ name: 'Bag', optional: true, type: { k: 'set', min: 0, max: -1, of: { k: 'select', name: 'IFCVALUE' } } });
    expect(a('Unbounded').type).toEqual({ k: 'list', min: 0, max: -1, of: { k: 'defined', name: 'IFCCOUNT' } });
    expect(a('Flag').type).toEqual({ k: 'base', base: 'BOOLEAN' });
    expect(a('Logic')).toEqual({ name: 'Logic', optional: false, type: { k: 'base', base: 'LOGICAL' } });
    expect(a('Raw').type).toEqual({ k: 'base', base: 'BINARY' });
    expect(a('Seg').type).toEqual({ k: 'select', name: 'IFCSEGMENTINDEXSELECT' });
    // 새 DERIVE 속성(Area·Dim)은 Part 21 칸이 아니다
    expect(s.attrIndex(t, 'Area')).toBe(-1);
    expect(names(T('IfcPoint'))).toEqual(['Coordinates']);
    expect(names(T('IfcOwnerRel'))).toEqual(['GlobalId', 'Name', 'Relating', 'Related', 'Owned']);
  });

  it('재선언: 명시(형 좁히기)는 칸 수를 그대로, DERIVE 재선언은 파생 칸(하위형이 물려받음, RENAMED 포함)', () => {
    const sp = T('IfcSpecialThing');
    expect(names(sp)).toEqual([...names(T('IfcThing')), 'Extra']);
    expect(s.table.attrs[sp]![s.attrIndex(sp, 'Points')]!.type).toEqual({ k: 'list', min: 3, max: -1, of: { k: 'entity', name: 'IFCPOINT' } });
    // 상위형 표는 그대로
    expect(s.table.attrs[T('IfcThing')]![5]!.type).toMatchObject({ min: 2 });
    expect(s.derivedSlots(T('IfcThing'))).toEqual([]);
    expect(s.derivedSlots(sp)).toEqual([1, 3]); // Name(RENAMED Label), Width
    expect(s.derivedSlots(T('IfcDeeperThing'))).toEqual([1, 3, 4]);
    expect(s.derivedSlots(-1)).toEqual([]);
  });

  it('INVERSE: 대상·이름·원천 엔터티·원천 속성(펼친 번호)·모음 범위, 하위형 재선언이 덮는다', () => {
    const inv = s.inverses(T('IfcThing'));
    expect(inv.map((v) => v.name)).toEqual(['RelatedBy', 'SingleOwner', 'Listed']);
    expect(inv[0]).toEqual({ name: 'RelatedBy', owner: T('IfcThing'), source: T('IfcRel'), attr: 'Related', attrIndex: 3, aggregate: 'set', min: 0, max: -1 });
    expect(inv[1]).toEqual({ name: 'SingleOwner', owner: T('IfcThing'), source: T('IfcOwnerRel'), attr: 'Owned', attrIndex: 4, aggregate: null, min: 1, max: 1 });
    expect(inv[2]).toEqual({ name: 'Listed', owner: T('IfcThing'), source: T('IfcRel'), attr: 'Relating', attrIndex: 2, aggregate: 'bag', min: 0, max: -1 });
    const sub = s.inverses(T('IfcSpecialThing'));
    expect(sub.map((v) => v.name)).toEqual(['SingleOwner', 'Listed', 'RelatedBy']);
    expect(sub[2]).toMatchObject({ owner: T('IfcSpecialThing'), min: 1, max: 1 });
    expect(s.inverses(T('IfcDeeperThing'))).toBe(s.inverses(T('IfcDeeperThing')));
    expect(s.inverses(T('IfcPoint'))).toEqual([]);
  });

  it('조회: code 대소문자 무시, isSubtype(자기 포함), subtypes, attrIndex 이름(대소문자 무시)', () => {
    expect(T('ifcthing')).toBe(T('IFCTHING'));
    expect(T('IfcThing')).toBeGreaterThanOrEqual(0);
    expect(T('IfcNope')).toBe(-1);
    expect(s.isSubtype(T('IfcDeeperThing'), T('IfcRoot'))).toBe(true);
    expect(s.isSubtype(T('IfcDeeperThing'), T('IfcSpecialThing'))).toBe(true);
    expect(s.isSubtype(T('IfcThing'), T('IfcThing'))).toBe(true);
    expect(s.isSubtype(T('IfcThing'), T('IfcSpecialThing'))).toBe(false);
    expect(s.isSubtype(T('IfcCartesian'), T('IfcRoot'))).toBe(false);
    expect(s.isSubtype(-1, T('IfcRoot'))).toBe(false);
    expect(s.isSubtype(T('IfcThing'), -1)).toBe(false);
    expect([...s.subtypes(T('IfcThing'))].map((t) => s.table.names[t]).sort()).toEqual(['IFCDEEPERTHING', 'IFCOTHERTHING', 'IFCSPECIALTHING', 'IFCTHING']);
    expect(s.subtypes(T('IfcCartesian'))).toEqual([T('IfcCartesian')]);
    expect(s.subtypes(-1)).toEqual([]);
    expect(s.attrIndex(T('IfcThing'), 'Width')).toBe(3);
    expect(s.attrIndex(T('IfcThing'), 'width')).toBe(3);
    expect(s.attrIndex(T('IfcThing'), 'WIDTH')).toBe(3);
    expect(s.attrIndex(T('IfcThing'), 'Nope')).toBe(-1);
    expect(s.attrIndex(-1, 'Width')).toBe(-1);
  });
});

describe('생성 모듈과 실행', () => {
  it('모듈 글: 머리 주석(원본 주소·판·출처·사실만 담았다는 말)과 그대로 되읽히는 JSON 표', () => {
    const mod = emitModule(compact, { file: 'constructs.exp', url: 'https://example.invalid/constructs.exp', sha256: 'abc123' });
    expect(mod).toContain('https://example.invalid/constructs.exp');
    expect(mod).toContain('test constructs');
    expect(mod).toContain('buildingSMART International');
    expect(mod).toContain('SHA-256 abc123');
    expect(mod).toMatch(/사실\(엔터티·형 이름, 속성 순서와 형, 상속 관계, 역속성 대응\)만/);
    expect(mod).toContain("import type { CompactSchema } from '../compact';");
    const json = mod.slice(mod.indexOf('= {') + 2, mod.lastIndexOf('};') + 1);
    expect(JSON.parse(json)).toEqual(JSON.parse(JSON.stringify(compact)));
    // 엔터티 한 줄에 하나(차이 보기 쉽게)
    expect(mod.split('\n').filter((l) => l.startsWith('    ["Ifc')).length).toBeGreaterThanOrEqual(compact.entities.length);
  });

  it('원본 파일이 없으면 아무것도 쓰지 않고 세 파일 이름·받을 곳을 알린다', () => {
    const outDir = join(tmpdir(), `opencad-ifc-gen-${process.pid}-${Date.now()}`);
    let msg = '';
    try {
      generate({ inputDir: join(tmpdir(), 'opencad-ifc-no-such-dir'), outDir, log: () => {} });
    } catch (e) {
      msg = (e as Error).message;
    }
    for (const src of SOURCES) {
      expect(msg).toContain(src.file);
      expect(msg).toContain(src.url);
    }
    expect(msg).toContain('없습니다');
    expect(existsSync(outDir)).toBe(false);
  });

  it('잘못된 스키마는 줄 번호·이름과 함께 알기 쉬운 오류', () => {
    const wrap = (body: string) => `SCHEMA X;\nTYPE IfcLabel = STRING; END_TYPE;\n${body}\nEND_SCHEMA;`;
    const compile = (body: string) => toCompact(parseExpress(wrap(body), 'bad.exp'), { id: 'IFC4' });
    expect(() => compile('ENTITY A; x : IfcMissing; END_ENTITY;')).toThrow(/알 수 없는 형 이름 IfcMissing \(A\.x\)/);
    expect(() => compile('ENTITY A SUBTYPE OF (B); END_ENTITY;')).toThrow(/알 수 없는 엔터티 B/);
    expect(() => compile('ENTITY B; END_ENTITY; ENTITY C; END_ENTITY; ENTITY A SUBTYPE OF (B, C); END_ENTITY;')).toThrow(/다중 상속/);
    expect(() => compile('ENTITY B; END_ENTITY; ENTITY A; INVERSE r : SET OF B FOR nothing; END_ENTITY;')).toThrow(/원천 속성 B\.nothing/);
    expect(() => compile('ENTITY B; y : IfcLabel; END_ENTITY; ENTITY A SUBTYPE OF (B); DERIVE SELF\\B.z : IfcLabel := y; END_ENTITY;')).toThrow(/재선언한 속성 B\.z/);
    expect(() => compile('ENTITY B; y : IfcLabel; END_ENTITY; ENTITY A SUBTYPE OF (B); y : IfcLabel; END_ENTITY;')).toThrow(/이름이 겹칩니다/);
    expect(() => parseExpress(wrap('ENTITY A;\n  x IfcLabel;\nEND_ENTITY;'), 'bad.exp')).toThrow(/^bad\.exp:4: :이\(가\) 필요한데 'IfcLabel'/);
    expect(() => parseExpress('SCHEMA X; (* 닫히지 않음', 'bad.exp')).toThrow(/닫히지 않은 주석/);
    expect(() => parseExpress(wrap('ENTITY A; x : LIST [1:n] OF IfcLabel; END_ENTITY;'), 'bad.exp')).toThrow(/모음 범위/);
  });
});
