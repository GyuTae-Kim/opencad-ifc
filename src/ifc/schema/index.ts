/**
 * IFC 스키마 표 불러오기와 조회(contracts SchemaApi 구현).
 *
 * 생성 표(generated/*.ts, 압축 꼴 — compact.ts)를 처음 쓸 때 동적으로 가져와 상속을 펼친다(판마다 한 번, 캐시).
 * isSubtype은 상속 나무를 깊이 우선으로 번호 매겨(들어갈 때 번호·아래 개수) 비교 두 번으로 답한다.
 */
import type { AttrDef, AttrIndex, AttrType, BaseType, SchemaApi, SchemaId, SchemaTable, TypeCode } from '../../contracts';
import type { CompactSchema } from './compact';

export type { CompactEntity, CompactSchema } from './compact';

export const SCHEMA_IDS: readonly SchemaId[] = ['IFC2X3', 'IFC4', 'IFC4X3'];

/** 역속성(INVERSE) 하나 */
export interface InverseDef {
  /** 역속성 이름(IsDecomposedBy 등) */
  name: string;
  /** 역속성을 선언한 엔터티(하위형은 물려받는다) */
  owner: TypeCode;
  /** 정방향 속성을 가진 원천 엔터티(IfcRelAggregates 등) */
  source: TypeCode;
  /** 원천 속성 이름과 원천 엔터티의 펼친 속성 목록에서의 번호 */
  attr: string;
  attrIndex: AttrIndex;
  /** 모음 종류(null = 모음이 아닌 하나) */
  aggregate: 'set' | 'bag' | 'list' | null;
  min: number;
  /** 상한(-1 = 없음 `?`) */
  max: number;
}

/** loadSchema가 돌려주는 조회기: contracts SchemaApi + 스키마 쪽 도우미 */
export interface IfcSchemaApi extends SchemaApi {
  /** 판 이름(IFC4 ADD2 TC1 등) */
  readonly release: string;
  /** 대문자 이름(IFCWALL·IFCLABEL) → 선언된 대소문자(IfcWall·IfcLabel). 모르는 이름은 그대로 */
  caseName(name: string): string;
  /** 파생(`*`)으로 재선언된 속성 칸 번호(오름차순). 하위형은 물려받는다 */
  derivedSlots(t: TypeCode): readonly AttrIndex[];
  /** 그 엔터티가 가진(물려받은 것 포함) 역속성 */
  inverses(t: TypeCode): readonly InverseDef[];
  /** 정의형의 밑형 전체(모음 포함). table.defined는 기본형만 */
  definedType(name: string): AttrType | undefined;
}

const BASES: ReadonlySet<string> = new Set<BaseType>(['STRING', 'REAL', 'INTEGER', 'NUMBER', 'BOOLEAN', 'LOGICAL', 'BINARY']);
const NONE: readonly never[] = Object.freeze([]);

type NamedKind = 'defined' | 'entity' | 'select' | 'enum';

/** 압축 표 → 조회기. 시험은 손으로 쓴 EXPRESS에서 만든 표를 바로 넣는다 */
export function buildSchema(c: CompactSchema): IfcSchemaApi {
  const fail = (msg: string): never => {
    throw new Error(`스키마 표 ${c.id}: ${msg}`);
  };
  const N = c.entities.length;
  const names = c.entities.map((e) => e[0].toUpperCase());
  const codes = new Map<string, TypeCode>();
  names.forEach((n, t) => codes.set(n, t));
  const kinds = new Map<string, NamedKind>();
  const caseOf = new Map<string, string>();
  for (const e of c.entities) {
    kinds.set(e[0].toUpperCase(), 'entity');
    caseOf.set(e[0].toUpperCase(), e[0]);
  }
  for (const [list, k] of [
    [c.defined, 'defined'],
    [c.enums, 'enum'],
    [c.selects, 'select'],
  ] as const) {
    for (const [n] of list) {
      kinds.set(n.toUpperCase(), k);
      caseOf.set(n.toUpperCase(), n);
    }
  }

  // 형 부호 → AttrType(같은 부호는 같은 객체를 함께 쓴다)
  const typeCache = new Map<string, AttrType>();
  const parseType = (code: string): AttrType => {
    let hit = typeCache.get(code);
    if (hit) return hit;
    const ch = code[0];
    if ((ch === 'L' || ch === 'S' || ch === 'B' || ch === 'A') && code[1] === '[') {
      const close = code.indexOf(']');
      const [lo, hi] = code.slice(2, close).split(',');
      hit = { k: ch === 'L' ? 'list' : ch === 'A' ? 'array' : 'set', of: parseType(code.slice(close + 1)), min: Number(lo), max: hi === '?' ? -1 : Number(hi) };
    } else if (BASES.has(code)) hit = { k: 'base', base: code as BaseType };
    else {
      const up = code.toUpperCase();
      const k = kinds.get(up) ?? fail(`알 수 없는 형 ${code}`);
      hit = { k, name: up };
    }
    typeCache.set(code, hit);
    return hit;
  };
  /** `이름[?]:형` */
  const parseAttr = (s: string): AttrDef => {
    const colon = s.indexOf(':');
    const optional = s[colon - 1] === '?';
    return { name: s.slice(0, optional ? colon - 1 : colon), type: parseType(s.slice(colon + 1)), optional };
  };

  const parent = new Int16Array(N);
  const abstract = new Uint8Array(N);
  c.entities.forEach((e, t) => {
    if (e[1] < -1 || e[1] >= N) fail(`${e[0]}의 상위형 번호 ${e[1]}`);
    parent[t] = e[1];
    abstract[t] = e[2] ? 1 : 0;
  });

  // 상속 펼치기: 상위형 목록 뒤에 자기 속성, 그다음 재선언 반영
  const attrs: AttrDef[][] = new Array(N);
  const derived: (readonly AttrIndex[])[] = new Array(N);
  const visiting = new Uint8Array(N);
  const flatten = (t: TypeCode): void => {
    if (attrs[t]) return;
    if (visiting[t]) fail(`상속 순환 ${c.entities[t]![0]}`);
    visiting[t] = 1;
    const e = c.entities[t]!;
    const p = parent[t]!;
    let base: readonly AttrDef[] = NONE;
    let der: readonly AttrIndex[] = NONE;
    if (p >= 0) {
      flatten(p);
      base = attrs[p]!;
      der = derived[p]!;
    }
    const list = base.concat(e[3] ? e[3].split(';').map(parseAttr) : NONE);
    let d = der;
    if (e[4]) {
      for (const r of e[4].split(';')) {
        const derivedSlot = r[0] === '*';
        const body = r.slice(1);
        const dot = body.indexOf('.');
        const colon = body.indexOf(':');
        let name = colon < 0 ? body.slice(dot + 1) : body.slice(dot + 1, colon);
        const optional = name.endsWith('?');
        if (optional) name = name.slice(0, -1);
        const k = list.findIndex((a) => a.name === name);
        if (k < 0) fail(`${e[0]}: 재선언한 속성 ${body}이(가) 상위형에 없습니다`);
        if (derivedSlot) {
          if (!d.includes(k)) d = [...d, k].sort((x, y) => x - y);
        } else list[k] = { name, type: parseType(body.slice(colon + 1)), optional };
      }
    }
    attrs[t] = list;
    derived[t] = d.length ? d : NONE;
    visiting[t] = 0;
  };
  for (let t = 0; t < N; t++) flatten(t);

  // 깊이 우선 번호: t의 하위형은 order[pre[t] … pre[t]+size[t]-1]
  const children: TypeCode[][] = Array.from({ length: N }, () => []);
  const roots: TypeCode[] = [];
  for (let t = 0; t < N; t++) (parent[t]! >= 0 ? children[parent[t]!]! : roots).push(t);
  const pre = new Int32Array(N);
  const size = new Int32Array(N);
  const order = new Int32Array(N);
  let k = 0;
  const number = (t: TypeCode): void => {
    pre[t] = k;
    order[k++] = t;
    for (const ch of children[t]!) number(ch);
    size[t] = k - pre[t]!;
  };
  for (const r of roots) number(r);

  // 정의형: 전체 밑형과 기본형
  const definedFull = new Map<string, AttrType>();
  for (const [n, code] of c.defined) definedFull.set(n.toUpperCase(), parseType(code));
  const baseOf = (t: AttrType, depth = 0): BaseType | undefined => {
    if (depth > 64) return undefined;
    if (t.k === 'base') return t.base;
    if (t.k === 'list' || t.k === 'set' || t.k === 'array') return baseOf(t.of, depth + 1);
    if (t.k === 'defined') {
      const u = definedFull.get(t.name);
      return u && baseOf(u, depth + 1);
    }
    return undefined;
  };
  const defined = new Map<string, BaseType>();
  for (const [n, t] of definedFull) {
    const b = baseOf(t);
    if (b) defined.set(n, b);
  }
  const enums = new Map<string, readonly string[]>(c.enums.map(([n, v]) => [n.toUpperCase(), v ? v.split(',') : NONE]));
  const selects = new Map<string, readonly string[]>(c.selects.map(([n, v]) => [n.toUpperCase(), v ? v.split(',').map((x) => x.toUpperCase()) : NONE]));

  const display = c.entities.map((e) => e[0]);
  const table: SchemaTable = { id: c.id, names, display, parent, abstract, attrs, defined, enums, selects };

  const code = (name: string): TypeCode => codes.get(name) ?? codes.get(name.toUpperCase()) ?? -1;
  const valid = (t: TypeCode) => t >= 0 && t < N;
  const isSubtype = (t: TypeCode, of: TypeCode): boolean => valid(t) && valid(of) && pre[t]! >= pre[of]! && pre[t]! < pre[of]! + size[of]!;
  const subCache: (readonly TypeCode[] | undefined)[] = new Array(N);
  const subtypes = (t: TypeCode): readonly TypeCode[] => {
    if (!valid(t)) return NONE;
    return (subCache[t] ??= Array.from(order.subarray(pre[t]!, pre[t]! + size[t]!)));
  };
  const attrMaps: (Map<string, AttrIndex> | undefined)[] = new Array(N);
  const attrIndex = (t: TypeCode, name: string): AttrIndex => {
    if (!valid(t)) return -1;
    let m = attrMaps[t];
    if (!m) {
      m = new Map();
      const list = attrs[t]!;
      // 대문자 열쇠를 먼저 넣고 원래 이름을 덮는다(원래 이름이 늘 이긴다)
      for (let i = 0; i < list.length; i++) if (!m.has(list[i]!.name.toUpperCase())) m.set(list[i]!.name.toUpperCase(), i);
      for (let i = 0; i < list.length; i++) m.set(list[i]!.name, i);
      attrMaps[t] = m;
    }
    return m.get(name) ?? m.get(name.toUpperCase()) ?? -1;
  };

  // 역속성: 상위형 것 + 자기 것(같은 이름이면 자기 것이 덮는다)
  const invCache: (readonly InverseDef[] | undefined)[] = new Array(N);
  const AGG: Record<string, InverseDef['aggregate']> = { S: 'set', B: 'bag', L: 'list' };
  const inverses = (t: TypeCode): readonly InverseDef[] => {
    if (!valid(t)) return NONE;
    let hit = invCache[t];
    if (hit) return hit;
    const p = parent[t]!;
    const inherited = p >= 0 ? inverses(p) : NONE;
    const spec = c.entities[t]![5];
    if (!spec) return (invCache[t] = inherited);
    const own = spec.split(';').map((s): InverseDef => {
      const colon = s.indexOf(':');
      const name = s.slice(0, colon);
      let rest = s.slice(colon + 1);
      let aggregate: InverseDef['aggregate'] = null;
      let min = 1;
      let max = 1;
      const m = /^([SBL])\[(\d+),(\d+|\?)\]/.exec(rest);
      if (m) {
        aggregate = AGG[m[1]!]!;
        min = Number(m[2]);
        max = m[3] === '?' ? -1 : Number(m[3]);
        rest = rest.slice(m[0].length);
      }
      const dot = rest.indexOf('.');
      const source = code(rest.slice(0, dot));
      const attr = rest.slice(dot + 1);
      if (source < 0) fail(`역속성 ${name}의 원천 ${rest.slice(0, dot)}`);
      return { name, owner: t, source, attr, attrIndex: attrIndex(source, attr), aggregate, min, max };
    });
    const mine = new Set(own.map((v) => v.name));
    hit = inherited.filter((v) => !mine.has(v.name)).concat(own);
    return (invCache[t] = hit);
  };

  const api: IfcSchemaApi = {
    table,
    release: c.release,
    code,
    isSubtype,
    attrIndex,
    subtypes,
    caseName: (name) => caseOf.get(name.toUpperCase()) ?? name,
    derivedSlots: (t) => (valid(t) ? derived[t]! : NONE),
    inverses,
    definedType: (name) => definedFull.get(name.toUpperCase()),
  };
  return api;
}

/** 스키마 표를 아직 만들지 않았거나(unavailable) 파일 스키마를 지원하지 않는다(unsupported) */
export class SchemaError extends Error {
  constructor(
    readonly code: 'unsupported' | 'unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'SchemaError';
  }
}

const loaded = new Map<SchemaId, Promise<IfcSchemaApi>>();

async function importTable(id: SchemaId): Promise<CompactSchema | null> {
  // 판마다 따로 가져온다(번들러가 판별 조각으로 나눈다 — 연 파일의 판만 내려받는다)
  switch (id) {
    case 'IFC2X3':
      return (await import('./generated/ifc2x3')).default;
    case 'IFC4':
      return (await import('./generated/ifc4')).default;
    case 'IFC4X3':
      return (await import('./generated/ifc4x3')).default;
  }
  throw new SchemaError('unsupported', `지원하지 않는 스키마입니다: ${String(id)}`);
}

/** 스키마 조회기(판마다 한 번 만들어 캐시). 생성 표가 아직 없으면 SchemaError('unavailable') */
export function loadSchema(id: SchemaId): Promise<IfcSchemaApi> {
  let p = loaded.get(id);
  if (!p) {
    p = importTable(id).then((c) => {
      if (!c)
        throw new SchemaError(
          'unavailable',
          `${id} 스키마 표가 아직 만들어지지 않았습니다. buildingSMART EXPRESS 파일을 .runtime/schema/에 두고 npm run gen:schema를 돌리십시오.`,
        );
      return buildSchema(c);
    });
    // 실패는 캐시하지 않는다(표를 만든 뒤 다시 부를 수 있게)
    p.catch(() => {
      if (loaded.get(id) === p) loaded.delete(id);
    });
    loaded.set(id, p);
  }
  return p;
}

/** 파생 칸 번호(loadSchema·buildSchema가 만든 조회기가 아니면 빈 목록) */
export function derivedSlots(schema: SchemaApi, t: TypeCode): readonly AttrIndex[] {
  return (schema as Partial<IfcSchemaApi>).derivedSlots?.(t) ?? NONE;
}

/** 역속성 목록(loadSchema·buildSchema가 만든 조회기가 아니면 빈 목록) */
export function inverses(schema: SchemaApi, t: TypeCode): readonly InverseDef[] {
  return (schema as Partial<IfcSchemaApi>).inverses?.(t) ?? NONE;
}

/**
 * FILE_SCHEMA 값 → 읽을 스키마 판. 받는 이름: IFC2X3, IFC4, IFC4X1·IFC4X2(→ IFC4X3, 경고), IFC4X3, IFC4X3_ADD1, IFC4X3_ADD2,
 * IFC4X3_TC1, IFC4X3_RC*(→ IFC4X3). 대소문자·뒤 꾸밈(`IFC4 {…}`)은 무시하고, IFC2X3_·IFC4_ 뒤 판 표시(TC1·ADD2)도 같은 판으로 본다.
 * FILE_SCHEMA가 비었으면 IFC4로 읽고 경고, 알 수 없는 이름이면 SchemaError('unsupported')
 */
export function schemaIdFromHeader(fileSchema: readonly string[]): { id: SchemaId; warning?: string } {
  const list = fileSchema.map((s) => /^[A-Z0-9_]+/.exec(s.trim().toUpperCase())?.[0] ?? '').filter(Boolean);
  if (!list.length) return { id: 'IFC4', warning: '파일 머리에 FILE_SCHEMA가 없어 IFC4로 읽습니다. 속성이 어긋나 보이면 작성 프로그램에서 다시 내보내십시오.' };
  for (const s of list) {
    if (s === 'IFC2X3' || s.startsWith('IFC2X3_')) return { id: 'IFC2X3' };
    if (s === 'IFC4' || s.startsWith('IFC4_')) return { id: 'IFC4' };
    if (s === 'IFC4X3' || s.startsWith('IFC4X3_')) return { id: 'IFC4X3' };
    if (/^IFC4X[12](_|$)/.test(s))
      return { id: 'IFC4X3', warning: `${s}는 정식 판이 아니어서 가장 가까운 IFC4X3 스키마로 읽습니다. 일부 엔터티·속성이 다를 수 있습니다.` };
  }
  throw new SchemaError('unsupported', `지원하지 않는 IFC 스키마입니다(FILE_SCHEMA: ${fileSchema.join(', ')}). IFC2X3·IFC4·IFC4X3 파일을 여십시오.`);
}
