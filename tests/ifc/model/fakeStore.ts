/**
 * 시험용 EntityStore 대역: kernel StepFile 위에 작은 스키마 표(miniSchema)를 얹는다.
 * 파싱 계층(src/ifc/parse, A)이 아직 없어서 모델 시험만을 위해 만든 것 — contracts EntityStore의 뜻을 그대로 따른다.
 *
 * 실제 구현이 지켜야 할 가정(보고서에 같이 적는다):
 * - type()은 스키마 표의 TypeCode, 모르는 형·복합 인스턴스는 -1. typeName()은 대문자 이름
 * - isA()는 하위형까지, 문자열 형 이름은 대소문자 무시
 * - idsOf(t, subtypes)는 subtypes가 참이면 하위형 인스턴스까지, 기본은 거짓(파싱 계층과 같게). 모델 계층은 늘 값을 넘긴다
 * - attr(id, 이름|번호)는 상속을 펼친 속성 순서(Part 21 인자 순서). 없는 속성이면 undefined
 * - guid()는 IfcRoot의 0번 인자, 아니면 null
 * - relationsOf(id, relType)는 IfcRelationship 하위형 중 이름이 Related…/Relating…으로 시작하는 속성 어디에든
 *   id가 들어 있는 관계 id들(relType을 주면 그 형과 하위형만). 어느 쪽(Related/Relating)인지는 부르는 쪽이 본다
 */
import type { AttrIndex, EntityStore, ExpressId, SchemaApi, SchemaId, TypeCode } from '../../../src/contracts';
import { StepFile, StepRef, StepTyped, type StepEntity, type StepHeader, type StepValue } from '../../../src/kernel/part21';
import { miniSchema } from './miniSchema';

function schemaIdOf(header: StepHeader): SchemaId {
  const s = (header.schemas[0] ?? '').toUpperCase();
  if (s.startsWith('IFC2X3')) return 'IFC2X3';
  if (s.startsWith('IFC4X3')) return 'IFC4X3';
  return 'IFC4';
}

function collectRefs(v: StepValue | undefined, out: number[]): void {
  if (v instanceof StepRef) out.push(v.id);
  else if (v instanceof StepTyped) collectRefs(v.value, out);
  else if (Array.isArray(v)) for (const x of v) collectRefs(x, out);
}

export class FakeStore implements EntityStore {
  readonly file: StepFile;
  readonly schemaId: SchemaId;
  readonly schema: SchemaApi;
  readonly header: StepHeader;
  readonly count: number;
  readonly maxId: number;
  readonly truncated: boolean;
  private rel: Map<ExpressId, ExpressId[]> | null = null;
  private guids: Map<string, ExpressId> | null = null;

  constructor(text: string) {
    this.file = new StepFile(new TextEncoder().encode(text));
    this.header = this.file.header;
    this.schemaId = schemaIdOf(this.header);
    this.schema = miniSchema(this.schemaId);
    this.count = this.file.count;
    let max = 0;
    for (const id of this.file.allIds()) if (id > max) max = id;
    this.maxId = max;
    this.truncated = this.file.truncated;
  }

  private code(t: TypeCode | string): TypeCode {
    return typeof t === 'string' ? this.schema.code(t) : t;
  }
  has(id: ExpressId): boolean {
    return this.file.has(id);
  }
  type(id: ExpressId): TypeCode {
    const n = this.file.typeOf(id);
    return n && n !== 'COMPLEX' ? this.schema.code(n) : -1;
  }
  typeName(id: ExpressId): string {
    return this.file.typeOf(id);
  }
  isA(id: ExpressId, t: TypeCode | string): boolean {
    const ty = this.type(id);
    const of = this.code(t);
    return ty >= 0 && of >= 0 && this.schema.isSubtype(ty, of);
  }
  idsOf(t: TypeCode | string, subtypes = false): Uint32Array {
    const c = this.code(t);
    if (c < 0) return new Uint32Array(0);
    const out: number[] = [];
    for (const s of subtypes ? this.schema.subtypes(c) : [c]) out.push(...this.file.idsOfType(this.schema.table.names[s]!));
    return Uint32Array.from(out).sort();
  }
  get(id: ExpressId): StepEntity | undefined {
    return this.file.get(id);
  }
  attr(id: ExpressId, a: AttrIndex | string): StepValue | undefined {
    const e = this.file.get(id);
    if (!e) return undefined;
    const i = typeof a === 'number' ? a : this.schema.attrIndex(this.type(id), a);
    return i < 0 || i >= e.args.length ? undefined : e.args[i];
  }
  forEachRef(id: ExpressId, cb: (ref: ExpressId, arg: number) => void): void {
    const e = this.file.get(id);
    if (!e) return;
    e.args.forEach((v, i) => {
      const out: number[] = [];
      collectRefs(v, out);
      for (const r of out) cb(r, i);
    });
  }
  rawSpan(): readonly [number, number] | null {
    return null;
  }
  argSpans(): Uint32Array | null {
    return null;
  }
  guid(id: ExpressId): string | null {
    if (!this.isA(id, 'IfcRoot')) return null;
    const v = this.file.get(id)?.args[0];
    return typeof v === 'string' ? v : null;
  }
  byGuid(g: string): ExpressId {
    if (!this.guids) {
      this.guids = new Map();
      for (const id of this.idsOf('IfcRoot', true)) {
        const s = this.guid(id);
        if (s && !this.guids.has(s)) this.guids.set(s, id);
      }
    }
    return this.guids.get(g) ?? 0;
  }
  /** 편집 덧층(모델 시험은 쓰지 않음) */
  setOverlay(): void {}

  relationsOf(id: ExpressId, relType?: TypeCode | string): readonly ExpressId[] {
    if (!this.rel) {
      const m = new Map<ExpressId, ExpressId[]>();
      for (const r of this.idsOf('IfcRelationship', true)) {
        const t = this.type(r);
        const defs = this.schema.table.attrs[t] ?? [];
        defs.forEach((d, i) => {
          if (!d.name.startsWith('Related') && !d.name.startsWith('Relating')) return;
          const out: number[] = [];
          collectRefs(this.attr(r, i), out);
          for (const target of out) {
            let l = m.get(target);
            if (!l) m.set(target, (l = []));
            if (!l.includes(r)) l.push(r);
          }
        });
      }
      this.rel = m;
    }
    const all = this.rel.get(id) ?? [];
    return relType === undefined ? all : all.filter((r) => this.isA(r, relType));
  }
}
