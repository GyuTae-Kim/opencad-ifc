/**
 * 형상 시험용 EntityStore 대역(실제 저장소는 src/ifc/parse — 개발자 A). kernel StepFile을 감싸고,
 * 형상 계층이 이름으로 찾는 속성(제품·관계·프로젝트)만 아는 작은 속성 표와 작은 상속 표를 둔다.
 * 형상 자원 엔터티는 형상 계층이 번호로 읽으므로 표에 없어도 된다.
 *
 * 대역이 가정하는 EntityStore 동작(통합 때 실제 구현이 지켜야 할 것):
 * - typeName(id)는 대문자 엔터티 이름, 없으면 ''. type(id)는 모르면 −1
 * - attr(id, '이름')은 모르는 이름이면 undefined(형상 계층은 그때 세 판본 공통 번호로 물러난다), 값 없음($)은 null
 * - get(id).args는 Part 21 인자 순서 그대로(StepRef·StepEnum·StepTyped·number·string·목록)
 * - idsOf(이름, subtypes)는 하위형 포함 여부를 지킨다(IfcStyledItem 하위형)
 * - relationsOf(대상, 관계형)는 RelatedObjects·RelatingX 어느 쪽에 대상이 있어도 그 관계를 돌려준다
 * - isA(id, '이름')는 하위형까지(IfcWallStandardCase → IfcWall)
 */
import type { AttrIndex, EntityStore, ExpressId, SchemaApi, SchemaId, SchemaTable, TypeCode } from '../../../src/contracts';
import { StepFile, StepRef, type StepEntity, type StepValue } from '../../../src/kernel/part21';

const PRODUCT = ['GlobalId', 'OwnerHistory', 'Name', 'Description', 'ObjectType', 'ObjectPlacement', 'Representation', 'Tag'];
const REL = ['GlobalId', 'OwnerHistory', 'Name', 'Description'];

/** 이름으로 찾는 속성 표(대문자 엔터티 → 속성 이름 차례) */
const ATTRS: Record<string, string[]> = {
  IFCRELVOIDSELEMENT: [...REL, 'RelatingBuildingElement', 'RelatedOpeningElement'],
  IFCRELASSOCIATESMATERIAL: [...REL, 'RelatedObjects', 'RelatingMaterial'],
  IFCRELDEFINESBYTYPE: [...REL, 'RelatedObjects', 'RelatingType'],
  IFCPROJECT: ['GlobalId', 'OwnerHistory', 'Name', 'Description', 'ObjectType', 'LongName', 'Phase', 'RepresentationContexts', 'UnitsInContext'],
};
const PRODUCTS = [
  'IFCWALL',
  'IFCWALLSTANDARDCASE',
  'IFCSLAB',
  'IFCWINDOW',
  'IFCDOOR',
  'IFCOPENINGELEMENT',
  'IFCCOLUMN',
  'IFCBEAM',
  'IFCMEMBER',
  'IFCPLATE',
  'IFCBUILDINGELEMENTPROXY',
  'IFCFURNISHINGELEMENT',
  'IFCSPACE',
  'IFCROOF',
  'IFCFLOWSEGMENT',
];
for (const p of PRODUCTS) ATTRS[p] = PRODUCT;

/** 작은 상속 표(자식 → 부모) */
const PARENT: Record<string, string> = {
  IFCWALLSTANDARDCASE: 'IFCWALL',
  IFCFLOWSEGMENT: 'IFCDISTRIBUTIONELEMENT',
  IFCANNOTATIONOCCURRENCE: 'IFCSTYLEDITEM',
  IFCANNOTATIONSURFACEOCCURRENCE: 'IFCANNOTATIONOCCURRENCE',
};

const REL_TYPES = ['IFCRELVOIDSELEMENT', 'IFCRELASSOCIATESMATERIAL', 'IFCRELDEFINESBYTYPE', 'IFCRELFILLSELEMENT', 'IFCRELCONTAINEDINSPATIALSTRUCTURE', 'IFCRELAGGREGATES'];

export class FakeStore implements EntityStore {
  readonly file: StepFile;
  readonly schemaId: SchemaId;
  readonly schema: SchemaApi;
  private names: string[] = [];
  private codes = new Map<string, number>();
  private rels = new Map<ExpressId, ExpressId[]>();

  constructor(text: string, schemaId?: SchemaId) {
    this.file = new StepFile(new TextEncoder().encode(text));
    const s = (this.file.header.schemas[0] ?? 'IFC4').toUpperCase();
    this.schemaId = schemaId ?? (s.startsWith('IFC2X3') ? 'IFC2X3' : s.startsWith('IFC4X3') ? 'IFC4X3' : 'IFC4');
    for (const id of this.file.allIds()) this.intern(this.file.typeOf(id));
    for (const n of [...Object.keys(ATTRS), ...Object.keys(PARENT), ...Object.values(PARENT)]) this.intern(n);
    const self = this;
    const table: SchemaTable = {
      id: this.schemaId,
      names: this.names,
      display: this.names,
      parent: new Int16Array(0),
      abstract: new Uint8Array(0),
      attrs: [],
      defined: new Map(),
      enums: new Map(),
      selects: new Map(),
    };
    this.schema = {
      table,
      code: (name: string) => self.codes.get(name.toUpperCase()) ?? -1,
      isSubtype: (t: TypeCode, of: TypeCode) => self.isSub(self.names[t] ?? '', self.names[of] ?? ''),
      attrIndex: (t: TypeCode, name: string): AttrIndex => {
        const list = ATTRS[self.names[t] ?? ''];
        return list ? list.indexOf(name) : -1;
      },
      subtypes: (t: TypeCode) => {
        const n = self.names[t] ?? '';
        return self.names.map((_, i) => i).filter((i) => self.isSub(self.names[i]!, n));
      },
    };
    // 관계 역참조
    for (const rt of REL_TYPES)
      for (const rid of this.file.idsOfType(rt)) {
        const e = this.file.get(rid);
        if (!e) continue;
        for (let i = 4; i < e.args.length; i++)
          walk(e.args[i], (ref) => {
            const l = this.rels.get(ref);
            if (l) {
              if (!l.includes(rid)) l.push(rid);
            } else this.rels.set(ref, [rid]);
          });
      }
  }

  private intern(n: string): number {
    if (!n) return -1;
    let c = this.codes.get(n);
    if (c === undefined) {
      c = this.names.length;
      this.names.push(n);
      this.codes.set(n, c);
    }
    return c;
  }

  private isSub(child: string, of: string): boolean {
    for (let n: string | undefined = child, g = 0; n && g < 16; n = PARENT[n], g++) if (n === of) return true;
    return false;
  }

  get header() {
    return this.file.header;
  }
  get count() {
    return this.file.count;
  }
  get maxId() {
    let m = 0;
    for (const id of this.file.allIds()) if (id > m) m = id;
    return m;
  }
  get truncated() {
    return this.file.truncated;
  }
  has(id: ExpressId): boolean {
    return this.file.has(id);
  }
  type(id: ExpressId): TypeCode {
    return this.codes.get(this.file.typeOf(id)) ?? -1;
  }
  typeName(id: ExpressId): string {
    return this.file.typeOf(id);
  }
  isA(id: ExpressId, t: TypeCode | string): boolean {
    const of = typeof t === 'number' ? (this.names[t] ?? '') : t.toUpperCase();
    return this.isSub(this.file.typeOf(id), of);
  }
  idsOf(t: TypeCode | string, subtypes = true): Uint32Array {
    const of = typeof t === 'number' ? (this.names[t] ?? '') : t.toUpperCase();
    const out: number[] = [...this.file.idsOfType(of)];
    if (subtypes) for (const n of this.names) if (n !== of && this.isSub(n, of)) out.push(...this.file.idsOfType(n));
    return Uint32Array.from(out.sort((a, b) => a - b));
  }
  get(id: ExpressId): StepEntity | undefined {
    return this.file.get(id);
  }
  attr(id: ExpressId, a: AttrIndex | string): StepValue | undefined {
    const e = this.file.get(id);
    if (!e) return undefined;
    if (typeof a === 'number') return e.args[a];
    const list = ATTRS[e.type];
    if (!list) return undefined;
    const i = list.indexOf(a);
    return i < 0 ? undefined : e.args[i];
  }
  forEachRef(id: ExpressId, cb: (ref: ExpressId, arg: number) => void): void {
    const e = this.file.get(id);
    if (!e) return;
    e.args.forEach((v, i) => walk(v, (r) => cb(r, i)));
  }
  rawSpan(): readonly [number, number] | null {
    return null;
  }
  argSpans(): Uint32Array | null {
    return null;
  }
  guid(id: ExpressId): string | null {
    const v = this.file.get(id)?.args[0];
    return typeof v === 'string' ? v : null;
  }
  byGuid(g: string): ExpressId {
    for (const id of this.file.allIds()) if (this.guid(id) === g) return id;
    return 0;
  }
  /** 편집 덧층 — 형상 계층은 쓰지 않는다 */
  setOverlay(): void {}
  relationsOf(id: ExpressId, relType?: TypeCode | string): readonly ExpressId[] {
    const l = this.rels.get(id) ?? [];
    if (relType === undefined) return l;
    const of = typeof relType === 'number' ? (this.names[relType] ?? '') : relType.toUpperCase();
    return l.filter((r) => this.isSub(this.file.typeOf(r), of));
  }
}

function walk(v: StepValue | undefined, cb: (ref: ExpressId) => void): void {
  if (v instanceof StepRef) cb(v.id);
  else if (Array.isArray(v)) for (const x of v) walk(x, cb);
}

/** 손으로 쓴 IFC 본문을 Part 21 파일로 */
export function ifc(schema: SchemaId, body: string): string {
  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('test.ifc','2026-12-08T00:00:00',('tester'),('opencad'),'hand','hand','');
FILE_SCHEMA(('${schema}'));
ENDSEC;
DATA;
${body.trim()}
ENDSEC;
END-ISO-10303-21;
`;
}
