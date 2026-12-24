/**
 * contracts EntityStore 구현: kernel StepFile(바이트 색인·지연 해석) 위에 스키마 형 번호와 편집 덧층을 얹는다.
 *
 * 색인 때 개체마다 JS 객체를 만들지 않는다. 형 번호는 파일의 형식 이름 표(수백 개)를 스키마 번호로 한 번 바꿔 두고 자리별 형식 번호로
 * 찾는다. 형별 목록·관계 역참조·GlobalId 표는 처음 물을 때 typed array(CSR)·Map으로 한 번 만든다.
 *
 * 편집 덧층(setOverlay — 쓰기 층이 바뀔 때마다 준다): 고친·새로 만든 개체(patched — 형 이름과 Part 21 인자 원문)와 지운 번호(deleted).
 * 지움이 고침보다 앞선다. 덧층 개체들은 `#n=TYPE(인자…);` 문장으로 다시 써 작은 버퍼 하나에 모아 kernel 해석기로 읽는다(처음 물을 때 한 번).
 * get·has·type·attr·idsOf·forEachRef·guid·byGuid·relationsOf·count·maxId는 덧층을 반영하고, rawSpan·argSpans·header는 원본 파일 기준이다.
 * 넘긴 Map·Set은 그대로 붙들고 읽으므로, 내용을 바꾼 뒤에는 setOverlay를 다시 불러 파생 캐시를 버리게 한다.
 */
import type { AttrIndex, EntityStore, ExpressId, OverlayEntity, SchemaApi, SchemaId, TypeCode } from '../../contracts';
import { COMPLEX_TYPE, decodeStepString, StepFile, type StepEntity, type StepHeader, type StepValue } from '../../kernel/part21';
import { ifcRawDecoder } from './text';

/** parse 층 저장소: EntityStore(편집 덧층 포함) + 원본 파일 */
export interface IfcStore extends EntityStore {
  readonly file: StepFile;
  /** 원본 파일 기준의 관계 역참조 표(처음 물을 때 짓는다) — 관계를 묻기 전에 미리 지어 둘 때 */
  readonly links: Csr;
}

const EMPTY_IDS = new Uint32Array(0);
const EMPTY_MAP: ReadonlyMap<number, OverlayEntity> = new Map();
const EMPTY_SET: ReadonlySet<number> = new Set();
const RELATED = /^(Related|Relating)/;
const QUOTE = 0x27;

/** CSR: 열쇠 k의 값들은 vals[off[k] … off[k+1]-1] */
interface Csr {
  off: Uint32Array;
  vals: Uint32Array;
}

class Store implements IfcStore {
  readonly schemaId: SchemaId;
  readonly header: StepHeader;
  readonly truncated: boolean;

  /** 파일 형식 이름 번호 → 스키마 번호(-2 = 아직 모름, -1 = 스키마에 없음) */
  private codeOfNo = new Int16Array(0);
  private readonly typeNos: Uint32Array;
  private byType: Csr | null = null;
  private idsCache = new Map<string, Uint32Array>();
  /** 형 번호 → 역참조로 훑을 인자 칸 표시(null = 관계가 아님) */
  private relMasks: (Uint8Array | null | undefined)[] = [];
  private rel: Csr | null = null;
  private guids: GuidIndex | null = null;
  private readonly ROOT: TypeCode;
  private readonly RELATIONSHIP: TypeCode;
  private readonly extraRel: readonly [TypeCode, string][];

  private patched: ReadonlyMap<number, OverlayEntity> = EMPTY_MAP;
  /** 덧층 개체들을 문장으로 다시 쓴 작은 파일(처음 물을 때 만든다) */
  private ovFile: StepFile | null = null;
  /** 덧층 인자 원문의 날 바이트는 원본 파일과 같은 글자표로 푼다 */
  private readonly rawDecode: (bytes: Uint8Array) => string;
  private deleted: ReadonlySet<number> = EMPTY_SET;
  private live = 0;
  private top = 0;
  private overlayGuids: Map<string, number> | null = null;
  private overlayRel: Map<number, number[]> | null = null;

  constructor(
    readonly file: StepFile,
    readonly schema: SchemaApi,
  ) {
    this.schemaId = schema.table.id;
    this.header = file.header;
    this.truncated = file.truncated;
    this.typeNos = file.typeIndices();
    this.ROOT = schema.code('IFCROOT');
    this.RELATIONSHIP = schema.code('IFCRELATIONSHIP');
    // IfcRelationship 밖이지만 역참조로 찾는 연결(표현 항목의 스타일·도면층, 재질의 표현)
    this.extraRel = (
      [
        ['IFCSTYLEDITEM', 'Item'],
        ['IFCPRESENTATIONLAYERASSIGNMENT', 'AssignedItems'],
        ['IFCMATERIALDEFINITIONREPRESENTATION', 'RepresentedMaterial'],
      ] as const
    )
      .map(([n, a]) => [schema.code(n), a] as [TypeCode, string])
      .filter(([t]) => t >= 0);
    this.live = file.count;
    this.top = file.maxId;
    this.rawDecode = ifcRawDecoder(file.bytes);
  }

  get count(): number {
    return this.live;
  }
  get maxId(): number {
    return this.top;
  }

  setOverlay(patched: ReadonlyMap<ExpressId, OverlayEntity>, deleted: ReadonlySet<ExpressId>): void {
    this.patched = patched;
    this.deleted = deleted;
    this.ovFile = null;
    let live = this.file.count;
    let top = this.file.maxId;
    for (const id of deleted) if (this.file.has(id)) live--;
    for (const id of patched.keys()) {
      if (deleted.has(id) || this.file.has(id)) continue;
      live++;
      if (id > top) top = id;
    }
    this.live = live;
    this.top = top;
    this.idsCache.clear();
    this.overlayGuids = null;
    this.overlayRel = null;
  }

  private get overlaid(): boolean {
    return this.patched.size > 0 || this.deleted.size > 0;
  }

  /** 덧층 개체(지운 것 빼고)를 `DATA; #n=TYPE(…); … ENDSEC;` 바이트(Latin-1 — 한 글자 = 한 바이트)로 써서 해석기에 맡긴다 */
  private overlayFile(): StepFile {
    if (this.ovFile) return this.ovFile;
    const parts: string[] = ['DATA;\n'];
    for (const [id, e] of this.patched) if (!this.deleted.has(id)) parts.push(`#${id}=${e.type}(${e.args.join(',')});\n`);
    parts.push('ENDSEC;\n');
    const text = parts.join('');
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
    return (this.ovFile = new StepFile(bytes, { decodeRaw: this.rawDecode }));
  }

  // ── 형 ──

  private codeOfTypeNo(t: number): TypeCode {
    if (t >= this.codeOfNo.length) {
      const g = new Int16Array(Math.max(16, this.file.typeNames.length, t + 1)).fill(-2);
      g.set(this.codeOfNo);
      this.codeOfNo = g;
    }
    let c = this.codeOfNo[t]!;
    if (c === -2) this.codeOfNo[t] = c = this.schema.code(this.file.typeNames[t] ?? '');
    return c;
  }

  /** 파일 자리 q의 스키마 형 번호(복합·모르는 이름 -1) */
  private codeAt(q: number): TypeCode {
    const t = this.typeNos[q]!;
    return t === COMPLEX_TYPE ? -1 : this.codeOfTypeNo(t);
  }

  private codeOfEntity(e: OverlayEntity): TypeCode {
    return this.schema.code(e.type);
  }

  has(id: ExpressId): boolean {
    if (this.deleted.has(id)) return false;
    return this.patched.has(id) || this.file.has(id);
  }

  type(id: ExpressId): TypeCode {
    if (this.overlaid) {
      if (this.deleted.has(id)) return -1;
      const p = this.patched.get(id);
      if (p) return this.codeOfEntity(p);
    }
    const q = this.file.slot(id);
    return q < 0 ? -1 : this.codeAt(q);
  }

  typeName(id: ExpressId): string {
    if (this.overlaid) {
      if (this.deleted.has(id)) return '';
      const p = this.patched.get(id);
      if (p) return p.type.toUpperCase();
    }
    const q = this.file.slot(id);
    if (q < 0) return '';
    const t = this.typeNos[q]!;
    if (t !== COMPLEX_TYPE) return this.file.typeNames[t]!;
    return this.file.partNames(id)?.join('+') ?? '';
  }

  /** 복합 인스턴스의 부분 이름(아니면 null) */
  private partsOf(id: ExpressId): readonly string[] | null {
    if (this.overlaid && this.patched.has(id)) return null;
    const q = this.file.slot(id);
    return q >= 0 && this.typeNos[q] === COMPLEX_TYPE ? (this.file.partNames(id) ?? null) : null;
  }

  isA(id: ExpressId, t: TypeCode | string): boolean {
    if (!this.has(id)) return false;
    const want = typeof t === 'number' ? t : this.schema.code(t);
    if (want < 0) {
      // 스키마에 없는 이름: 형식 이름이 같거나 복합 인스턴스의 부분 이름
      if (typeof t !== 'string') return false;
      const name = t.toUpperCase();
      return this.typeName(id) === name || !!this.partsOf(id)?.includes(name);
    }
    const c = this.type(id);
    if (c >= 0) return this.schema.isSubtype(c, want);
    const parts = this.partsOf(id);
    return !!parts?.some((n) => this.schema.isSubtype(this.schema.code(n), want));
  }

  // ── 형별 목록 ──

  /** 스키마 형별 CSR(파일 기준, 형마다 번호 오름차순). 복합·모르는 이름은 넣지 않는다 */
  private typeCsr(): Csr {
    if (this.byType) return this.byType;
    const n = this.file.count;
    const T = this.schema.table.names.length;
    const off = new Uint32Array(T + 1);
    for (let q = 0; q < n; q++) {
      const c = this.codeAt(q);
      if (c >= 0) off[c + 1]++;
    }
    for (let c = 0; c < T; c++) off[c + 1] += off[c]!;
    const vals = new Uint32Array(off[T]!);
    const pos = off.slice(0, T);
    const ids = this.file.allIds();
    for (let q = 0; q < n; q++) {
      const c = this.codeAt(q);
      if (c >= 0) vals[pos[c]!++] = ids[q]!;
    }
    // 파일 순서가 번호 순서가 아니면 형마다 정렬
    for (let c = 0; c < T; c++) {
      const s = off[c]!;
      const e = off[c + 1]!;
      for (let k = s + 1; k < e; k++)
        if (vals[k]! < vals[k - 1]!) {
          vals.subarray(s, e).sort();
          break;
        }
    }
    return (this.byType = { off, vals });
  }

  private exact(code: TypeCode): Uint32Array {
    const { off, vals } = this.typeCsr();
    return vals.subarray(off[code]!, off[code + 1]!);
  }

  /**
   * 그 형(subtypes면 하위형까지)의 개체 번호, 오름차순. subtypes 기본값은 false(그 형만).
   * 덧층이 없으면 내부 배열의 보기(subarray)를 돌려줄 수 있으니 읽기만 한다
   */
  idsOf(t: TypeCode | string, subtypes = false): Uint32Array {
    const code = typeof t === 'number' ? t : this.schema.code(t);
    if (code < 0 || code >= this.schema.table.names.length) return typeof t === 'string' ? this.idsOfName(t.toUpperCase()) : EMPTY_IDS;
    const key = `${code}${subtypes ? '+' : ''}`;
    const hit = this.idsCache.get(key);
    if (hit) return hit;
    let base: Uint32Array;
    const subs = subtypes ? this.schema.subtypes(code) : [code];
    if (subs.length === 1) base = this.exact(code);
    else {
      let len = 0;
      for (const s of subs) len += this.exact(s).length;
      base = new Uint32Array(len);
      let p = 0;
      for (const s of subs) {
        const part = this.exact(s);
        base.set(part, p);
        p += part.length;
      }
      base.sort();
    }
    if (this.overlaid) base = this.withOverlay(base, (e) => {
      const c = this.codeOfEntity(e);
      return c >= 0 && (subtypes ? this.schema.isSubtype(c, code) : c === code);
    });
    this.idsCache.set(key, base);
    return base;
  }

  /** 스키마에 없는 이름(사용자 정의·다른 판의 엔터티): 파일 형식 이름이 같은 것 */
  private idsOfName(name: string): Uint32Array {
    const key = `#${name}`;
    const hit = this.idsCache.get(key);
    if (hit) return hit;
    const no = this.file.typeNames.indexOf(name);
    let out: Uint32Array = EMPTY_IDS;
    if (no >= 0) {
      const ids = this.file.allIds();
      const found: number[] = [];
      for (let q = 0; q < this.typeNos.length; q++) if (this.typeNos[q] === no) found.push(ids[q]!);
      out = Uint32Array.from(found).sort();
    }
    if (this.overlaid) out = this.withOverlay(out, (e) => e.type.toUpperCase() === name);
    this.idsCache.set(key, out);
    return out;
  }

  /** 파일 기준 목록에서 지운 것·고친 것을 빼고, 조건에 맞는 고친·새 개체를 더한다 */
  private withOverlay(base: Uint32Array, match: (e: OverlayEntity) => boolean): Uint32Array {
    const out: number[] = [];
    for (let k = 0; k < base.length; k++) {
      const id = base[k]!;
      if (!this.deleted.has(id) && !this.patched.has(id)) out.push(id);
    }
    for (const [id, e] of this.patched) if (!this.deleted.has(id) && match(e)) out.push(id);
    return Uint32Array.from(out).sort();
  }

  // ── 값 ──

  get(id: ExpressId): StepEntity | undefined {
    if (this.overlaid) {
      if (this.deleted.has(id)) return undefined;
      if (this.patched.has(id)) return this.overlayFile().get(id);
    }
    return this.file.get(id);
  }

  /** 이름은 펼친 속성 목록에서 찾는다(대소문자 무시). 없는 속성·짧은 인자 목록은 undefined */
  attr(id: ExpressId, a: AttrIndex | string): StepValue | undefined {
    const e = this.get(id);
    if (!e) return undefined;
    const k = typeof a === 'number' ? a : this.schema.attrIndex(this.type(id), a);
    return k < 0 ? undefined : e.args[k];
  }

  forEachRef(id: ExpressId, cb: (ref: ExpressId, arg: number) => void): void {
    if (this.overlaid) {
      if (this.deleted.has(id)) return;
      if (this.patched.has(id)) return this.overlayFile().forEachRef(id, cb);
    }
    this.file.forEachRef(id, cb);
  }

  rawSpan(id: ExpressId): readonly [number, number] | null {
    return this.file.span(id);
  }

  argSpans(id: ExpressId): Uint32Array | null {
    return this.file.argSpans(id);
  }

  // ── GlobalId ──

  private isRootCode(c: TypeCode): boolean {
    return this.ROOT >= 0 && c >= 0 && this.schema.isSubtype(c, this.ROOT);
  }

  /** 원본 파일에서 0번 인자 글을 값 해석 없이 읽는다 */
  private fileGuid(id: ExpressId): string | null {
    const sp = this.file.argSpans(id, 1);
    if (!sp || sp.length < 2) return null;
    const s = sp[0]!;
    const e = sp[1]!;
    const b = this.file.bytes;
    if (b[s] !== QUOTE || e - s < 2 || b[e - 1] !== QUOTE) return null;
    return decodeStepString(b, s + 1, e - 1);
  }

  guid(id: ExpressId): string | null {
    if (!this.isRootCode(this.type(id))) return null;
    if (this.overlaid && this.patched.has(id)) return this.overlayGuid(id);
    return this.fileGuid(id);
  }

  private overlayGuid(id: ExpressId): string | null {
    const g = this.overlayFile().get(id)?.args[0];
    return typeof g === 'string' ? g : null;
  }

  /** 파일 기준 GlobalId 색인(IfcRoot 하위형 전부, 처음 물을 때 한 번) */
  private guidIndex(): GuidIndex {
    if (this.guids) return this.guids;
    const roots: Uint32Array[] = [];
    const T = this.schema.table.names.length;
    for (const c of this.schema.subtypes(this.ROOT)) if (c < T) roots.push(this.exact(c));
    return (this.guids = new GuidIndex(this.file, roots));
  }

  /** GlobalId → 번호(없으면 0). 같은 GlobalId가 여럿이면(잘못된 파일) 파일에서 먼저 나온 것 */
  byGuid(g: string): ExpressId {
    if (this.ROOT < 0) return 0;
    const index = this.guidIndex();
    if (this.overlaid) {
      if (!this.overlayGuids) {
        const m = new Map<string, number>();
        for (const [id, e] of this.patched) {
          if (this.deleted.has(id) || !this.isRootCode(this.codeOfEntity(e))) continue;
          const g = this.overlayGuid(id);
          if (g !== null && !m.has(g)) m.set(g, id);
        }
        this.overlayGuids = m;
      }
      const o = this.overlayGuids.get(g);
      if (o !== undefined) return o;
      const id = index.get(g);
      // 지웠거나 GlobalId가 바뀐(고친) 개체는 원본 색인으로 찾지 않는다
      return id === 0 || this.deleted.has(id) || this.patched.has(id) ? 0 : id;
    }
    return index.get(g);
  }

  // ── 관계 역참조 ──

  /**
   * 형 번호 → 역참조로 훑을 인자 칸(1 = 훑음). IfcRelationship 하위형은 이름이 Related*·Relating*인 속성,
   * IfcStyledItem.Item·IfcPresentationLayerAssignment.AssignedItems·IfcMaterialDefinitionRepresentation.RepresentedMaterial
   */
  private relMask(c: TypeCode): Uint8Array | null {
    if (c < 0) return null;
    let m = this.relMasks[c];
    if (m !== undefined) return m;
    m = null;
    const attrs = this.schema.table.attrs[c] ?? [];
    let mark: (name: string) => boolean = () => false;
    if (this.RELATIONSHIP >= 0 && this.schema.isSubtype(c, this.RELATIONSHIP)) mark = (n) => RELATED.test(n);
    else
      for (const [t, a] of this.extraRel)
        if (this.schema.isSubtype(c, t)) {
          mark = (n) => n === a;
          break;
        }
    for (let k = 0; k < attrs.length; k++)
      if (mark(attrs[k]!.name)) {
        m ??= new Uint8Array(attrs.length);
        m[k] = 1;
      }
    return (this.relMasks[c] = m);
  }

  get links(): Csr {
    return this.relCsr();
  }

  /** 파일 기준 역참조 CSR(대상의 파일 자리 → 관계 번호, 관계마다 파일 순서). 한 번 만든다 */
  private relCsr(): Csr {
    if (this.rel) return this.rel;
    const file = this.file;
    const n = file.count;
    const ids = file.allIds();
    let tgt = new Uint32Array(1024);
    let rel = new Uint32Array(1024);
    let m = 0;
    let mask: Uint8Array = new Uint8Array(0);
    let cur = 0;
    const visit = (ref: number, arg: number) => {
      if (arg >= mask.length || !mask[arg]) return;
      const tq = file.slot(ref);
      if (tq < 0) return;
      if (m === tgt.length) {
        const g1 = new Uint32Array(m * 2);
        g1.set(tgt);
        tgt = g1;
        const g2 = new Uint32Array(m * 2);
        g2.set(rel);
        rel = g2;
      }
      tgt[m] = tq;
      rel[m++] = cur;
    };
    for (let q = 0; q < n; q++) {
      const mk = this.relMask(this.codeAt(q));
      if (!mk) continue;
      mask = mk;
      cur = ids[q]!;
      file.forEachRef(cur, visit);
    }
    // 대상 자리별로 센 뒤 채운다(안정 — 관계는 파일 순서)
    const off = new Uint32Array(n + 1);
    for (let k = 0; k < m; k++) off[tgt[k]! + 1]++;
    for (let q = 0; q < n; q++) off[q + 1] += off[q]!;
    const vals = new Uint32Array(m);
    const pos = off.slice(0, n);
    for (let k = 0; k < m; k++) vals[pos[tgt[k]!]!++] = rel[k]!;
    return (this.rel = { off, vals });
  }

  /** 덧층의 고친·새 관계: 대상 → 관계 번호 */
  private overlayRelations(): Map<number, number[]> {
    if (this.overlayRel) return this.overlayRel;
    const m = new Map<number, number[]>();
    for (const [id, e] of this.patched) {
      if (this.deleted.has(id)) continue;
      const mask = this.relMask(this.codeOfEntity(e));
      if (!mask) continue;
      this.overlayFile().forEachRef(id, (ref, k) => {
        if (k >= mask.length || !mask[k]) return;
        let l = m.get(ref);
        if (!l) m.set(ref, (l = []));
        if (l[l.length - 1] !== id) l.push(id);
      });
    }
    return (this.overlayRel = m);
  }

  /**
   * 그 개체를 Related*·Relating* 속성(과 위 세 연결)에서 가리키는 관계 번호들(관계마다 한 번, 파일 순서 뒤에 덧층 것).
   * relType을 주면 그 형(하위형 포함)의 관계만
   */
  relationsOf(id: ExpressId, relType?: TypeCode | string): readonly ExpressId[] {
    const { off, vals } = this.relCsr();
    const out: number[] = [];
    const q = this.file.slot(id);
    const overlaid = this.overlaid;
    if (q >= 0 && !(overlaid && this.deleted.has(id))) {
      let prev = -1;
      for (let k = off[q]!; k < off[q + 1]!; k++) {
        const r = vals[k]!;
        if (r === prev) continue;
        prev = r;
        if (overlaid && (this.deleted.has(r) || this.patched.has(r))) continue;
        out.push(r);
      }
    }
    if (overlaid) for (const r of this.overlayRelations().get(id) ?? []) out.push(r);
    if (relType === undefined) return out;
    return out.filter((r) => this.isA(r, relType));
  }
}

/**
 * GlobalId → 개체 번호 색인. 글을 만들지 않고 원본 바이트를 해시하는 열린 주소 해시 표(typed array 셋 — 개체당 약 20바이트).
 * 이스케이프·8비트가 든 GlobalId(드묾 — 표준은 64진 22자)만 풀어서 Map에 둔다
 */
class GuidIndex {
  private readonly mask: number;
  /** 칸 → 파일 자리 + 1(0 = 빈칸) */
  private readonly slot: Uint32Array;
  /** 칸 → GlobalId 글 바이트 시작·길이 */
  private readonly start: Uint32Array;
  private readonly len: Uint16Array;
  private readonly odd = new Map<string, number>();

  constructor(
    private readonly file: StepFile,
    lists: readonly Uint32Array[],
  ) {
    let n = 0;
    for (const l of lists) n += l.length;
    let size = 16;
    while (size < n * 2) size *= 2;
    this.mask = size - 1;
    this.slot = new Uint32Array(size);
    this.start = new Uint32Array(size);
    this.len = new Uint16Array(size);
    const b = file.bytes;
    // 파일 순서로 넣어야 같은 GlobalId에서 먼저 나온 것이 남는다
    const all = new Uint32Array(n);
    let p = 0;
    for (const l of lists) {
      all.set(l, p);
      p += l.length;
    }
    all.sort();
    for (let k = 0; k < n; k++) {
      const id = all[k]!;
      const sp = file.argSpans(id, 1);
      if (!sp || sp.length < 2) continue;
      const s = sp[0]! + 1;
      const e = sp[1]! - 1;
      if (b[s - 1] !== QUOTE || e < s || b[e] !== QUOTE) continue;
      let plain = e - s < 0xffff;
      for (let i = s; i < e && plain; i++) if (b[i] === 0x5c || b[i] === QUOTE || b[i]! >= 0x80) plain = false;
      if (!plain) {
        const g = decodeStepString(b, s, e);
        if (!this.odd.has(g)) this.odd.set(g, id);
        continue;
      }
      let h = 0x811c9dc5;
      for (let i = s; i < e; i++) h = Math.imul(h ^ b[i]!, 0x01000193);
      for (let q = h & this.mask; ; q = (q + 1) & this.mask) {
        if (!this.slot[q]) {
          this.slot[q] = file.slot(id) + 1;
          this.start[q] = s;
          this.len[q] = e - s;
          break;
        }
        if (this.same(q, b, s, e)) break;
      }
    }
  }

  private same(q: number, b: Uint8Array, s: number, e: number): boolean {
    if (this.len[q] !== e - s) return false;
    const o = this.start[q]! - s;
    for (let i = s; i < e; i++) if (b[i + o] !== b[i]) return false;
    return true;
  }

  /** 없으면 0 */
  get(g: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < g.length; i++) {
      const c = g.charCodeAt(i);
      // 이스케이프가 필요한 글자가 든 GlobalId는 풀어 둔 Map에서
      if (c >= 0x80 || c === 0x5c || c === QUOTE) return this.odd.get(g) ?? 0;
      h = Math.imul(h ^ c, 0x01000193);
    }
    const b = this.file.bytes;
    for (let q = h & this.mask; this.slot[q]; q = (q + 1) & this.mask) {
      if (this.len[q] !== g.length) continue;
      const s = this.start[q]!;
      let k = 0;
      while (k < g.length && b[s + k] === g.charCodeAt(k)) k++;
      if (k === g.length) return this.file.allIds()[this.slot[q]! - 1]!;
    }
    return this.odd.get(g) ?? 0;
  }
}

/** StepFile과 스키마 조회기로 저장소를 만든다(색인은 처음 물을 때 만든다) */
export function createStore(file: StepFile, schema: SchemaApi): IfcStore {
  return new Store(file, schema);
}
