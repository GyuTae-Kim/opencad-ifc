/**
 * 쓰기 시험용 EntityStore 대역. 실제 저장소(src/ifc/parse, A)가 오기 전까지 contracts 꼴에 맞춰 kernel StepFile 위에 만든다.
 *
 * 쓰기가 기대는 약속(통합 때 실제 저장소도 지켜야 한다):
 * - rawSpan(id): 원본 문장 전체 [`#` 자리, `;` 다음) — 덧층과 무관하게 원본 바이트 자리. 새로 만든 개체는 null.
 *   (spanStyle 'kernel'이면 [개체 이름 첫 바이트, `;` 자리]로 돌려 쓰기 쪽 stmtBounds가 둘 다 받는지 본다)
 * - argSpans(id): 맨 바깥 인자들의 [시작, 끝) 쌍(끝 배타, 앞뒤 빈칸 뺌), 원본 바이트 자리. 복합 인스턴스는 null.
 * - setOverlay(patched, deleted): 쓰기가 넘기는 덧층. 인자 원문은 바이트 글자(한 글자 = 한 바이트)라 Latin-1로 되돌려 해석한다.
 *   has·get·typeName·idsOf·byGuid가 편집을 본다.
 * - relationsOf: 일부러 원본만 색인한다(덧층을 모르는 낡은 색인) — 쓰기 쪽이 덧층 관계를 직접 살펴야 맞는지 본다.
 */
import type { ExpressId, SchemaId, TypeCode } from '../../../src/contracts/ids';
import type { AttrIndex } from '../../../src/contracts/ids';
import type { SchemaApi } from '../../../src/contracts/schema';
import type { EntityStore } from '../../../src/contracts/store';
import { StepFile, StepRef, StepTyped, type StepEntity, type StepHeader, type StepValue } from '../../../src/kernel/part21';
import { miniSchema } from './minischema';

const SP = (c: number | undefined) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;
const DIGIT = (c: number | undefined) => c !== undefined && c >= 0x30 && c <= 0x39;
const KEY = (c: number | undefined) => c !== undefined && ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || DIGIT(c) || c === 0x5f || c === 0x2d);

function latin1(b: Uint8Array, s: number, e: number): string {
  let r = '';
  for (let i = s; i < e; i++) r += String.fromCharCode(b[i]!);
  return r;
}

/** 문자열·주석을 건너뛰며 다음 ;까지 */
function toSemi(b: Uint8Array, i: number): number {
  while (i < b.length) {
    const c = b[i];
    if (c === 0x3b) return i;
    if (c === 0x27) {
      i++;
      while (i < b.length && !(b[i] === 0x27 && b[i + 1] !== 0x27)) i += b[i] === 0x27 ? 2 : 1;
    } else if (c === 0x2f && b[i + 1] === 0x2a) {
      i += 2;
      while (i < b.length && !(b[i] === 0x2a && b[i + 1] === 0x2f)) i++;
      i++;
    }
    i++;
  }
  return b.length;
}

function skipWs(b: Uint8Array, i: number): number {
  for (;;) {
    if (SP(b[i])) i++;
    else if (b[i] === 0x2f && b[i + 1] === 0x2a) {
      i += 2;
      while (i < b.length && !(b[i] === 0x2a && b[i + 1] === 0x2f)) i++;
      i += 2;
    } else return i;
  }
}

/** ( 자리에서 맨 바깥 인자 [시작, 끝) 쌍 */
function topArgs(b: Uint8Array, lp: number): Uint32Array {
  const out: number[] = [];
  let depth = 0;
  let s = skipWs(b, lp + 1);
  if (b[s] === 0x29) return new Uint32Array(0);
  const close = (e: number) => {
    while (e > s && SP(b[e - 1])) e--;
    out.push(s, e);
  };
  for (let i = s; i < b.length; i++) {
    const c = b[i];
    if (c === 0x27) {
      i++;
      while (!(b[i] === 0x27 && b[i + 1] !== 0x27)) i += b[i] === 0x27 ? 2 : 1;
    } else if (c === 0x28) depth++;
    else if (c === 0x29) {
      if (depth === 0) {
        close(i);
        break;
      }
      depth--;
    } else if (c === 0x2c && depth === 0) {
      close(i);
      s = skipWs(b, i + 1);
      i = s - 1;
    }
  }
  return Uint32Array.from(out);
}

interface Span {
  stmt: [number, number];
  typeAt: number;
  semi: number;
  args: Uint32Array | null;
}

/** DATA 구역의 문장 자리 색인(대역 자체의 간단한 훑개 — 쓰기 모듈의 scan.ts와 따로 만든다) */
function indexStatements(b: Uint8Array): Map<number, Span> {
  const out = new Map<number, Span>();
  let i = 0;
  let inData = false;
  while (i < b.length) {
    i = skipWs(b, i);
    if (i >= b.length) break;
    if (b[i] === 0x23 && inData) {
      const s = i;
      let j = i + 1;
      let id = 0;
      while (DIGIT(b[j])) id = id * 10 + (b[j++]! - 0x30);
      j = skipWs(b, j);
      j = skipWs(b, j + 1); // =
      const typeAt = j;
      let args: Uint32Array | null = null;
      if (b[j] !== 0x28) {
        while (KEY(b[j])) j++;
        j = skipWs(b, j);
        args = topArgs(b, j);
      }
      const semi = toSemi(b, j);
      out.set(id, { stmt: [s, semi + 1], typeAt, semi, args });
      i = semi + 1;
      continue;
    }
    let k = i;
    while (KEY(b[k])) k++;
    const kw = latin1(b, i, k).toUpperCase();
    if (kw === 'DATA') inData = true;
    else if (kw === 'ENDSEC') inData = false;
    i = toSemi(b, k) + 1;
  }
  return out;
}

export interface FakeStoreOptions {
  spanStyle?: 'statement' | 'kernel';
}

export class FakeStore implements EntityStore {
  readonly file: StepFile;
  readonly schemaId: SchemaId;
  readonly schema: SchemaApi;
  readonly header: StepHeader;
  readonly count: number;
  readonly maxId: number;
  readonly truncated: boolean;
  /** setOverlay를 부른 횟수 */
  overlayCalls = 0;
  private readonly spans: Map<number, Span>;
  private patched = new Map<number, { type: string; args: readonly string[] }>();
  private deleted = new Set<number>();
  private readonly parsed = new Map<number, StepEntity>();
  private relIndex: Map<number, number[]> | null = null;
  private guidIndex: Map<string, number> | null = null;

  constructor(
    readonly bytes: Uint8Array,
    private readonly opts: FakeStoreOptions = {},
  ) {
    this.file = new StepFile(bytes);
    const s = (this.file.header.schemas[0] ?? '').toUpperCase();
    this.schemaId = s.startsWith('IFC4X3') ? 'IFC4X3' : s.startsWith('IFC4') ? 'IFC4' : 'IFC2X3';
    this.schema = miniSchema(this.schemaId);
    this.header = this.file.header;
    this.count = this.file.count;
    this.truncated = this.file.truncated;
    let max = 0;
    for (const id of this.file.allIds()) if (id > max) max = id;
    this.maxId = max;
    this.spans = indexStatements(bytes);
  }

  setOverlay(patched: ReadonlyMap<number, { type: string; args: readonly string[] }>, deleted: ReadonlySet<number>): void {
    this.patched = new Map(patched);
    this.deleted = new Set(deleted);
    this.parsed.clear();
    this.overlayCalls++;
  }

  has(id: ExpressId): boolean {
    if (this.deleted.has(id)) return false;
    return this.patched.has(id) || this.file.has(id);
  }

  typeName(id: ExpressId): string {
    if (this.deleted.has(id)) return '';
    return this.patched.get(id)?.type ?? this.file.typeOf(id);
  }

  type(id: ExpressId): TypeCode {
    const t = this.typeName(id);
    return t ? this.schema.code(t) : -1;
  }

  private codeOf(t: TypeCode | string): TypeCode {
    return typeof t === 'number' ? t : this.schema.code(t);
  }

  isA(id: ExpressId, t: TypeCode | string): boolean {
    const c = this.type(id);
    const of = this.codeOf(t);
    return c >= 0 && of >= 0 && this.schema.isSubtype(c, of);
  }

  idsOf(t: TypeCode | string, subtypes = true): Uint32Array {
    const of = this.codeOf(t);
    const out: number[] = [];
    const ok = (id: number) => {
      const c = this.type(id);
      return c >= 0 && (subtypes ? this.schema.isSubtype(c, of) : c === of);
    };
    for (const id of this.file.allIds()) if (!this.deleted.has(id) && ok(id)) out.push(id);
    for (const id of this.patched.keys()) if (!this.file.has(id) && ok(id)) out.push(id);
    return Uint32Array.from(out);
  }

  get(id: ExpressId): StepEntity | undefined {
    if (this.deleted.has(id)) return undefined;
    const p = this.patched.get(id);
    if (!p) return this.file.get(id);
    let e = this.parsed.get(id);
    if (!e) {
      // 덧층 인자 원문(바이트 글자)을 문장 하나짜리 파일로 감싸 kernel로 해석한다
      const text = `ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\n#${id}=${p.type}(${p.args.join(',')});\nENDSEC;\nEND-ISO-10303-21;\n`;
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      e = new StepFile(bytes).get(id);
      if (!e) return undefined;
      this.parsed.set(id, e);
    }
    return e;
  }

  attr(id: ExpressId, a: AttrIndex | string): StepValue | undefined {
    const i = typeof a === 'number' ? a : this.schema.attrIndex(this.type(id), a);
    return i < 0 ? undefined : this.get(id)?.args[i];
  }

  forEachRef(id: ExpressId, cb: (ref: ExpressId, arg: number) => void): void {
    const walk = (v: StepValue, arg: number) => {
      if (v instanceof StepRef) cb(v.id, arg);
      else if (Array.isArray(v)) for (const x of v) walk(x, arg);
      else if (v instanceof StepTyped) walk(v.value, arg);
    };
    this.get(id)?.args.forEach((v, i) => walk(v, i));
  }

  rawSpan(id: ExpressId): readonly [number, number] | null {
    const s = this.spans.get(id);
    if (!s) return null;
    return this.opts.spanStyle === 'kernel' ? [s.typeAt, s.semi] : s.stmt;
  }

  argSpans(id: ExpressId): Uint32Array | null {
    return this.spans.get(id)?.args ?? null;
  }

  guid(id: ExpressId): string | null {
    if (!this.isA(id, 'IFCROOT')) return null;
    const g = this.get(id)?.args[0];
    return typeof g === 'string' ? g : null;
  }

  byGuid(g: string): ExpressId {
    if (!this.guidIndex) {
      this.guidIndex = new Map();
      for (const id of this.file.allIds()) {
        const v = this.isA(id, 'IFCROOT') ? this.file.get(id)?.args[0] : undefined;
        if (typeof v === 'string') this.guidIndex.set(v, id);
      }
    }
    const id = this.guidIndex.get(g);
    if (id && !this.deleted.has(id)) return id;
    for (const pid of this.patched.keys()) if (this.guid(pid) === g) return pid;
    return 0;
  }

  /** 원본만 본 역참조(덧층을 모른다 — 일부러) */
  relationsOf(id: ExpressId, relType?: TypeCode | string): readonly ExpressId[] {
    if (!this.relIndex) {
      const m = new Map<number, number[]>();
      const rel = this.schema.code('IFCRELATIONSHIP');
      for (const rid of this.file.allIds()) {
        const c = this.schema.code(this.file.typeOf(rid));
        if (c < 0 || !this.schema.isSubtype(c, rel)) continue;
        const defs = this.schema.table.attrs[c]!;
        const args = this.file.get(rid)?.args ?? [];
        defs.forEach((d, i) => {
          if (!/^Relat(ed|ing)/.test(d.name)) return;
          const refs: number[] = [];
          const v = args[i];
          if (v instanceof StepRef) refs.push(v.id);
          else if (Array.isArray(v)) for (const x of v) if (x instanceof StepRef) refs.push(x.id);
          for (const r of refs) {
            let l = m.get(r);
            if (!l) m.set(r, (l = []));
            l.push(rid);
          }
        });
      }
      this.relIndex = m;
    }
    const list = this.relIndex.get(id) ?? [];
    if (relType === undefined) return list;
    const of = this.codeOf(relType);
    return list.filter((r) => {
      const c = this.schema.code(this.file.typeOf(r));
      return c >= 0 && this.schema.isSubtype(c, of);
    });
  }
}
