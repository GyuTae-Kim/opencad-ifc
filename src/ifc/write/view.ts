/**
 * 편집 명령이 읽는 모형 보기와 거래 만들기.
 *
 * - FileBase: 원본 파일에 대한 물음(덧층과 무관). 저장소 rawSpan·argSpans로 원본 인자 원문을 잘라 오고, 처음 본 값을 기억해
 *   나중에 저장소가 덧층을 반영하더라도(지운 개체의 rawSpan 등) 원본 답이 흔들리지 않게 한다.
 * - ModelView: 저장소 + 덧층. 저장소가 덧층을 반영하지 않아도(relationsOf의 역참조 색인 등) 덧층 쪽을 직접 살펴 맞는 답을 낸다.
 * - TxBuilder: 확정 덧층의 사본에 작업을 바로 적용하며 거래를 쌓는다. 명령이 앞서 만든 개체를 다음 단계에서 그대로 읽는다.
 */
import type { EditOp, RawArg } from '../../contracts/edit';
import type { ExpressId } from '../../contracts/ids';
import type { AttrDef, SchemaApi } from '../../contracts/schema';
import type { EntityStore } from '../../contracts/store';
import type { StepValue } from '../../kernel/part21';
import { strRaw } from './encode';
import { EditError } from './errors';
import type { BaseSource, HeaderField, OverlayEntity, OverlayState } from './journal';
import { bytesToRaw, parseRaw, refsIn } from './raw';
import { headerArgSpans, stmtBounds, stmtType } from './scan';

interface BaseEntry {
  stmt: [number, number];
  type: string;
  argSpans: Uint32Array | null;
  args: readonly RawArg[] | null;
}

export class FileBase implements BaseSource {
  private readonly entries = new Map<ExpressId, BaseEntry>();
  private readonly headers = new Map<HeaderField, { spans: Uint32Array; args: readonly RawArg[] } | null>();

  constructor(
    readonly store: Pick<EntityStore, 'rawSpan' | 'argSpans'>,
    readonly bytes: Uint8Array,
  ) {}

  isOriginal(id: ExpressId): boolean {
    return this.entries.has(id) || this.store.rawSpan(id) !== null;
  }

  /** 원본 문장 정보(처음 물을 때 한 번 읽어 기억한다) */
  entry(id: ExpressId): BaseEntry | null {
    const hit = this.entries.get(id);
    if (hit) return hit;
    const span = this.store.rawSpan(id);
    if (!span) return null;
    const stmt = stmtBounds(this.bytes, span);
    const type = stmtType(this.bytes, stmt[0]);
    let argSpans: Uint32Array | null = null;
    let args: RawArg[] | null = null;
    if (type !== 'COMPLEX') {
      argSpans = this.store.argSpans(id);
      if (argSpans) {
        args = [];
        for (let i = 0; i + 1 < argSpans.length; i += 2) args.push(bytesToRaw(this.bytes, argSpans[i]!, argSpans[i + 1]!));
      }
    }
    const e: BaseEntry = { stmt, type, argSpans, args };
    this.entries.set(id, e);
    return e;
  }

  baseType(id: ExpressId): string {
    return this.entry(id)?.type ?? '';
  }
  baseArgs(id: ExpressId): readonly RawArg[] | null {
    return this.entry(id)?.args ?? null;
  }

  header(field: HeaderField): { spans: Uint32Array; args: readonly RawArg[] } | null {
    if (this.headers.has(field)) return this.headers.get(field)!;
    const spans = headerArgSpans(this.bytes, field);
    const v = spans ? { spans, args: Array.from({ length: spans.length / 2 }, (_, i) => bytesToRaw(this.bytes, spans[2 * i]!, spans[2 * i + 1]!)) } : null;
    this.headers.set(field, v);
    return v;
  }
  baseHeader(field: HeaderField): readonly RawArg[] | null {
    return this.header(field)?.args ?? null;
  }
}

const parsedCache = new WeakMap<OverlayEntity, StepValue[]>();

function parsedArgs(e: OverlayEntity): StepValue[] {
  let v = parsedCache.get(e);
  if (!v) {
    v = e.args.map(parseRaw);
    parsedCache.set(e, v);
  }
  return v;
}

/** 관계 개체에서 대상을 가리키는 속성(RelatedObjects·RelatingPropertyDefinition 등) */
const REL_SLOT = /^relat(ed|ing)/i;

export class ModelView {
  private relIndex: { version: number; map: Map<ExpressId, ExpressId[]> } | null = null;

  constructor(
    readonly store: EntityStore,
    readonly state: OverlayState,
    /** 저장소에 걸린 덧층(확정 상태). state가 그 사본이면 넘긴다 — 둘 다 손대지 않은 원본만 저장소에서 읽는다 */
    private readonly committed: OverlayState | null = null,
  ) {}

  get schema(): SchemaApi {
    return this.store.schema;
  }

  has(id: ExpressId): boolean {
    return this.state.exists(id);
  }

  /** 대문자 개체 이름(없으면 '') */
  typeName(id: ExpressId): string {
    const p = this.state.patched.get(id);
    if (p) return p.type;
    if (this.state.deleted.has(id) || !this.state.src.isOriginal(id)) return '';
    return this.state.src.baseType(id);
  }

  isTypeA(type: string, name: string): boolean {
    const s = this.schema;
    const t = s.code(type);
    const of = s.code(name);
    return t >= 0 && of >= 0 && s.isSubtype(t, of);
  }

  isA(id: ExpressId, name: string): boolean {
    const t = this.typeName(id);
    return !!t && this.isTypeA(t, name);
  }

  /** 지금 인자 원문(없거나 고칠 수 없는 꼴이면 null) */
  raw(id: ExpressId): readonly RawArg[] | null {
    const p = this.state.patched.get(id);
    if (p) return p.args;
    if (this.state.deleted.has(id) || !this.state.src.isOriginal(id)) return null;
    return this.state.src.baseArgs(id);
  }

  /** 지금 인자 값 */
  args(id: ExpressId): readonly StepValue[] | null {
    const p = this.state.patched.get(id);
    if (p) return parsedArgs(p);
    if (this.state.deleted.has(id) || !this.state.src.isOriginal(id)) return null;
    const c = this.committed;
    if (!c || (!c.patched.has(id) && !c.deleted.has(id))) {
      // 손대지 않은 원본은 저장소가 해석한 값을 쓴다(파일 전체로 정한 CP949 추정 등이 같게)
      const e = this.store.get(id);
      if (e && !e.parts) return e.args;
    }
    const raw = this.state.src.baseArgs(id);
    return raw ? raw.map(parseRaw) : null;
  }

  attrIndex(id: ExpressId, name: string): number {
    const t = this.typeName(id);
    const c = t ? this.schema.code(t) : -1;
    return c < 0 ? -1 : this.schema.attrIndex(c, name);
  }

  attrDef(id: ExpressId, name: string): AttrDef | undefined {
    const t = this.typeName(id);
    const c = t ? this.schema.code(t) : -1;
    if (c < 0) return undefined;
    const i = this.schema.attrIndex(c, name);
    return i < 0 ? undefined : this.schema.table.attrs[c]?.[i];
  }

  attr(id: ExpressId, name: string): StepValue | undefined {
    const i = this.attrIndex(id, name);
    return i < 0 ? undefined : this.args(id)?.[i];
  }

  attrRaw(id: ExpressId, name: string): RawArg | undefined {
    const i = this.attrIndex(id, name);
    return i < 0 ? undefined : this.raw(id)?.[i];
  }

  /**
   * 관계 역참조(대상 → 관계). 저장소 답 가운데 손대지 않은 원본 관계만 믿고, 고치거나 새로 만든 관계는 덧층 인자로 다시 본다
   * (저장소 색인이 덧층을 모르거나 낡았어도 맞게)
   */
  relationsOf(id: ExpressId, relType?: string): ExpressId[] {
    const out: ExpressId[] = [];
    const seen = new Set<ExpressId>();
    for (const r of this.store.relationsOf(id, relType)) {
      if (seen.has(r) || this.state.patched.has(r) || this.state.deleted.has(r) || !this.state.src.isOriginal(r)) continue;
      seen.add(r);
      out.push(r);
    }
    for (const r of this.overlayRelations().get(id) ?? []) {
      if (seen.has(r) || (relType && !this.isA(r, relType))) continue;
      seen.add(r);
      out.push(r);
    }
    return out;
  }

  private overlayRelations(): Map<ExpressId, ExpressId[]> {
    if (this.relIndex && this.relIndex.version === this.state.version) return this.relIndex.map;
    const map = new Map<ExpressId, ExpressId[]>();
    const s = this.schema;
    const rel = s.code('IFCRELATIONSHIP');
    for (const [rid, e] of this.state.patched) {
      const c = s.code(e.type);
      if (c < 0 || rel < 0 || !s.isSubtype(c, rel)) continue;
      const defs = s.table.attrs[c] ?? [];
      const args = parsedArgs(e);
      for (let i = 0; i < defs.length; i++) {
        if (!REL_SLOT.test(defs[i]!.name)) continue;
        // 세트 묶음(IFCPROPERTYSETDEFINITIONSET((#1,#2)))처럼 형식 있는 목록 안도 본다
        for (const t of refsIn(args[i])) {
          let l = map.get(t);
          if (!l) map.set(t, (l = []));
          if (!l.includes(rid)) l.push(rid);
        }
      }
    }
    this.relIndex = { version: this.state.version, map };
    return map;
  }

  /** 그 형(하위형 포함)의 지금 개체들: 지운 원본은 빼고 새로 만든 것은 넣는다 */
  idsOf(name: string): ExpressId[] {
    const out: ExpressId[] = [];
    for (const id of this.store.idsOf(name, true)) {
      if (this.state.deleted.has(id) || !this.state.src.isOriginal(id)) continue;
      out.push(id);
    }
    for (const [id, e] of this.state.patched) if (e.created && this.isTypeA(e.type, name)) out.push(id);
    return out;
  }
}

/**
 * 스키마 속성 이름으로 새 개체 인자를 만든다. 빠진 선택 속성은 `$`, 빠진 필수 속성이나 그 형에 없는 이름은 EditError
 * (스키마 판본마다 다른 이름 — IFC2X3 ItemReference / IFC4 Identification 등 — 을 잘못 쓰면 바로 드러나게)
 */
export function buildArgs(schema: SchemaApi, type: string, values: Readonly<Record<string, RawArg | undefined>>): RawArg[] {
  const code = schema.code(type);
  if (code < 0) throw new EditError('schema.type', `이 스키마에 없는 개체입니다: ${type}`);
  const defs = schema.table.attrs[code] ?? [];
  const used = new Set<string>();
  const args = defs.map((d) => {
    const v = values[d.name];
    if (v !== undefined) {
      used.add(d.name);
      return v;
    }
    if (!d.optional) throw new EditError('schema.required', `${type}.${d.name}은 꼭 있어야 합니다`);
    return '$';
  });
  for (const k of Object.keys(values)) if (values[k] !== undefined && !used.has(k)) throw new EditError('schema.attr', `${type}에 ${k} 속성이 없습니다`);
  return args;
}

/** 확정 덧층의 사본에 바로 적용하며 쌓는 거래 */
export class TxBuilder {
  readonly ops: EditOp[] = [];
  readonly state: OverlayState;
  readonly view: ModelView;
  private nextId: number;
  private guids: Set<string> | null = null;

  constructor(
    readonly store: EntityStore,
    committed: OverlayState,
    /** 원본 파일의 가장 큰 번호(지운 원본 번호를 새 개체에 다시 쓰지 않게) */
    baseMaxId: number,
    private readonly makeGuid: () => string,
  ) {
    this.state = committed.fork();
    this.view = new ModelView(store, this.state, committed);
    this.nextId = Math.max(baseMaxId, this.state.maxCreated()) + 1;
  }

  get schema(): SchemaApi {
    return this.store.schema;
  }

  newId(): ExpressId {
    return this.nextId++;
  }

  /** 원본·새 개체 어느 것과도 겹치지 않는 새 GlobalId */
  guid(): string {
    if (!this.guids) {
      this.guids = new Set();
      for (const [, e] of this.state.patched) if (e.created && e.args[0]) this.guids.add(e.args[0]);
    }
    for (let k = 0; k < 16; k++) {
      const g = this.makeGuid();
      const raw = strRaw(g);
      if (this.guids.has(raw) || this.store.byGuid(g) !== 0) continue;
      this.guids.add(raw);
      return g;
    }
    throw new EditError('guid.exhausted', '겹치지 않는 GlobalId를 만들지 못했습니다');
  }

  private push(op: EditOp): void {
    this.state.apply(op);
    this.ops.push(op);
  }

  create(type: string, args: readonly RawArg[]): ExpressId {
    const id = this.newId();
    this.push({ k: 'create', id, type: type.toUpperCase(), args: args.slice() });
    return id;
  }

  /** 인자 하나 바꾸기(같으면 아무것도 하지 않는다) */
  setArg(id: ExpressId, index: number, after: RawArg): void {
    const cur = this.state.current(id);
    if (!cur) throw new EditError('target.missing', `#${id} 개체가 없습니다`, id);
    const before = cur.args[index];
    if (before === undefined) throw new EditError('op.arg', `#${id}: 인자 번호 ${index}가 범위 밖입니다`, id);
    if (before === after) return;
    this.push({ k: 'arg', id, arg: index, before, after });
  }

  setAttr(id: ExpressId, name: string, after: RawArg): void {
    const i = this.view.attrIndex(id, name);
    if (i < 0) throw new EditError('attr.missing', `#${id} ${this.view.typeName(id)}에 ${name} 속성이 없습니다`, id);
    this.setArg(id, i, after);
  }

  remove(id: ExpressId): void {
    const cur = this.state.current(id);
    if (!cur) throw new EditError('target.missing', `#${id} 개체가 없습니다`, id);
    this.push({ k: 'delete', id, type: cur.type, args: cur.args.slice() });
  }

  /** 이 세션에서 새로 만든 개체인지(앞 거래 포함) */
  isCreated(id: ExpressId): boolean {
    return this.state.patched.get(id)?.created === true;
  }
}
