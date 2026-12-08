#!/usr/bin/env node
/**
 * IFC EXPRESS(ISO 10303-11) 스키마 → 압축 스키마 표(src/ifc/schema/generated/{ifc2x3,ifc4,ifc4x3}.ts).
 *
 * `npm run gen:schema`로 돈다. 입력은 buildingSMART 공식 EXPRESS 파일이며 저장소에 넣지 않는다(.runtime/schema/).
 * 해석하는 부분집합:
 * - TYPE: 정의형(기본형·다른 정의형·모음), ENUMERATION OF, SELECT
 * - ENTITY: ABSTRACT [SUPERTYPE], SUPERTYPE OF (…), SUBTYPE OF (…), 명시 속성(OPTIONAL, LIST/SET/BAG/ARRAY [l:u] OF,
 *   중첩 모음, 모음 안 OPTIONAL·UNIQUE, SELF\상위.속성 재선언), DERIVE(상위형 속성을 파생으로 재선언한 칸 — Part 21이 `*`를 쓴다),
 *   INVERSE(대상 엔터티·이름·원천 엔터티·원천 속성·모음 범위), UNIQUE(건너뜀), WHERE(건너뜀)
 * - FUNCTION·PROCEDURE·RULE·CONSTANT·SUBTYPE_CONSTRAINT·USE·REFERENCE는 건너뛴다
 *
 * 출력에는 상호 운용에 필요한 사실(이름·순서·형·상속·역속성 대응)만 담는다. 규칙·함수·설명 글은 담지 않는다.
 * 압축 꼴은 src/ifc/schema/compact.ts에 적었다(상속 펼치기는 불러올 때 한다).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * 원본 표: 사용자 승인 뒤 리드가 내려받은 buildingSMART Standards-builds 저장소의 공식 EXPRESS 파일(머리 주석에 주소·SHA-256이 남는다).
 */
export const SOURCES = [
  {
    id: 'IFC2X3',
    file: 'IFC2X3_TC1.exp',
    out: 'ifc2x3.ts',
    release: 'IFC2x3 TC1',
    url: 'https://raw.githubusercontent.com/buildingSMART/Standards-builds/main/IFC/RELEASE/IFC2x3/TC1/EXPRESS/IFC2X3_TC1.exp',
  },
  {
    id: 'IFC4',
    file: 'IFC4.exp',
    out: 'ifc4.ts',
    release: 'IFC4 ADD2 TC1',
    url: 'https://raw.githubusercontent.com/buildingSMART/Standards-builds/main/IFC/RELEASE/IFC4/ADD2_TC1/EXPRESS/IFC4.exp',
  },
  {
    id: 'IFC4X3',
    file: 'IFC4X3_ADD2.exp',
    out: 'ifc4x3.ts',
    release: 'IFC4.3 ADD2 (IFC4X3_ADD2)',
    url: 'https://raw.githubusercontent.com/buildingSMART/Standards-builds/main/IFC/RELEASE/IFC4_3/HTML/IFC4X3_ADD2.exp',
  },
];

// ───────────────────────── 낱말 나누기 ─────────────────────────

const SYMS3 = [':=:', ':<>:'];
const SYMS2 = ['<=', '>=', '<>', ':=', '||', '<*', '**'];

class ExpressError extends Error {}

/** EXPRESS 글 → 낱말 목록. 주석 `(* … *)`(중첩 가능)과 `-- …`(줄 끝까지)은 버린다 */
function tokenize(src, file) {
  const toks = [];
  const n = src.length;
  let i = 0;
  let line = 1;
  const fail = (msg) => {
    throw new ExpressError(`${file}:${line}: ${msg}`);
  };
  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v' || c === '﻿') {
      i++;
      continue;
    }
    if (c === '(' && src[i + 1] === '*') {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (src[i] === '\n') line++;
        if (src[i] === '(' && src[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (src[i] === '*' && src[i + 1] === ')') {
          depth--;
          i += 2;
        } else i++;
      }
      if (depth > 0) fail('닫히지 않은 주석 (*');
      continue;
    }
    if (c === '-' && src[i + 1] === '-') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === "'") {
      let j = i + 1;
      let v = '';
      for (;;) {
        if (j >= n) fail('닫히지 않은 문자열');
        if (src[j] === "'") {
          if (src[j + 1] === "'") {
            v += "'";
            j += 2;
            continue;
          }
          break;
        }
        if (src[j] === '\n') line++;
        v += src[j++];
      }
      toks.push({ t: 'str', v, u: v, line });
      i = j + 1;
      continue;
    }
    if (c === '"') {
      const j = src.indexOf('"', i + 1);
      if (j < 0) fail('닫히지 않은 부호 문자열');
      toks.push({ t: 'str', v: src.slice(i + 1, j), u: src.slice(i + 1, j), line });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      const v = src.slice(i, j);
      toks.push({ t: 'id', v, u: v.toUpperCase(), line });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      const m = /^[0-9]+(\.[0-9]*)?([eE][+-]?[0-9]+)?/.exec(src.slice(i, i + 64));
      toks.push({ t: 'num', v: m[0], u: m[0], line });
      i += m[0].length;
      continue;
    }
    const s3 = SYMS3.find((s) => src.startsWith(s, i));
    const s2 = s3 ? undefined : SYMS2.find((s) => src.startsWith(s, i));
    const sym = s3 ?? s2 ?? c;
    toks.push({ t: 'sym', v: sym, u: sym, line });
    i += sym.length;
  }
  toks.push({ t: 'eof', v: '', u: '', line });
  return toks;
}

// ───────────────────────── 해석 ─────────────────────────

const SIMPLE = new Set(['REAL', 'INTEGER', 'NUMBER', 'BOOLEAN', 'LOGICAL', 'BINARY', 'STRING']);
const AGG = { LIST: 'L', SET: 'S', BAG: 'B', ARRAY: 'A' };
const ENTITY_SECTIONS = new Set(['DERIVE', 'INVERSE', 'UNIQUE', 'WHERE', 'END_ENTITY']);
const BLOCKS = { FUNCTION: 'END_FUNCTION', PROCEDURE: 'END_PROCEDURE', RULE: 'END_RULE' };

class Parser {
  constructor(toks, file) {
    this.toks = toks;
    this.file = file;
    this.p = 0;
  }
  get tok() {
    return this.toks[this.p];
  }
  peek(k = 1) {
    return this.toks[Math.min(this.p + k, this.toks.length - 1)];
  }
  fail(msg, tok = this.tok) {
    throw new ExpressError(`${this.file}:${tok.line}: ${msg}`);
  }
  is(u) {
    return this.tok.u === u && this.tok.t !== 'str';
  }
  take(u) {
    if (!this.is(u)) this.fail(`${u}이(가) 필요한데 '${this.tok.v || '파일 끝'}'`);
    return this.toks[this.p++];
  }
  maybe(u) {
    if (this.is(u)) {
      this.p++;
      return true;
    }
    return false;
  }
  ident() {
    if (this.tok.t !== 'id') this.fail(`이름이 필요한데 '${this.tok.v || '파일 끝'}'`);
    return this.toks[this.p++].v;
  }
  /** 이름 목록 `( a , b , … )` */
  identList() {
    this.take('(');
    const out = [this.ident()];
    while (this.maybe(',')) out.push(this.ident());
    this.take(')');
    return out;
  }
  /** 괄호 짝을 맞추며 ; 까지 건너뛴다(; 도 먹는다) */
  skipStatement() {
    let depth = 0;
    for (;;) {
      const t = this.tok;
      if (t.t === 'eof') this.fail('; 없이 파일이 끝났습니다');
      this.p++;
      if (t.t !== 'sym') continue;
      if (t.v === '(' || t.v === '[') depth++;
      else if (t.v === ')' || t.v === ']') depth--;
      else if (t.v === ';' && depth <= 0) return;
    }
  }
  /** 짝 맞춘 괄호 하나를 건너뛴다(여는 괄호에서 시작) */
  skipParens() {
    this.take('(');
    let depth = 1;
    while (depth > 0) {
      const t = this.toks[this.p++];
      if (t.t === 'eof') this.fail('닫히지 않은 괄호');
      if (t.t !== 'sym') continue;
      if (t.v === '(') depth++;
      else if (t.v === ')') depth--;
    }
  }
  /** 끝 낱말(END_TYPE 등)까지 건너뛰고 그 끝 낱말과 ; 를 먹는다 */
  skipUntil(endKw) {
    while (!this.is(endKw)) {
      if (this.tok.t === 'eof') this.fail(`${endKw}이(가) 없습니다`);
      this.p++;
    }
    this.p++;
    this.take(';');
  }
  /** FUNCTION·PROCEDURE·RULE 덩이(안에 같은 종류가 겹칠 수 있다) */
  skipBlock() {
    const stack = [];
    do {
      const t = this.tok;
      if (t.t === 'eof') this.fail(`${stack[stack.length - 1] ?? 'END'}이(가) 없습니다`);
      this.p++;
      if (t.t !== 'id') continue;
      if (BLOCKS[t.u]) stack.push(BLOCKS[t.u]);
      else if (t.u === stack[stack.length - 1]) stack.pop();
    } while (stack.length);
    this.take(';');
  }

  parseSchema() {
    const model = { name: '', entities: new Map(), types: new Map(), order: [] };
    this.take('SCHEMA');
    model.name = this.ident();
    this.skipStatement();
    for (;;) {
      const t = this.tok;
      if (t.t === 'eof') this.fail('END_SCHEMA가 없습니다');
      switch (t.u) {
        case 'END_SCHEMA':
          this.p++;
          this.maybe(';');
          return model;
        case 'TYPE':
          this.add(model, this.parseType());
          break;
        case 'ENTITY':
          this.add(model, this.parseEntity());
          break;
        case 'FUNCTION':
        case 'PROCEDURE':
        case 'RULE':
          this.skipBlock();
          break;
        case 'CONSTANT':
          this.p++;
          this.skipUntil('END_CONSTANT');
          break;
        case 'SUBTYPE_CONSTRAINT':
          this.p++;
          this.skipUntil('END_SUBTYPE_CONSTRAINT');
          break;
        case 'USE':
        case 'REFERENCE':
          this.skipStatement();
          break;
        default:
          this.fail(`알 수 없는 선언 '${t.v}'`);
      }
    }
  }

  add(model, decl) {
    const key = decl.name.toUpperCase();
    if (model.entities.has(key) || model.types.has(key)) this.fail(`같은 이름이 두 번 선언되었습니다: ${decl.name}`);
    (decl.kind === 'entity' ? model.entities : model.types).set(key, decl);
  }

  /** TYPE 이름 = 밑형 ; [WHERE …] END_TYPE ; */
  parseType() {
    const line = this.take('TYPE').line;
    const name = this.ident();
    this.take('=');
    let decl;
    if (this.maybe('EXTENSIBLE')) this.fail('EXTENSIBLE 형은 지원하지 않습니다');
    if (this.is('ENUMERATION')) {
      this.p++;
      this.take('OF');
      decl = { kind: 'enum', name, values: this.identList(), line };
    } else if (this.is('SELECT')) {
      this.p++;
      decl = { kind: 'select', name, items: this.identList(), line };
    } else decl = { kind: 'defined', name, type: this.parseAttrType(), line };
    this.take(';');
    if (this.is('WHERE')) this.skipUntil('END_TYPE');
    else {
      this.take('END_TYPE');
      this.take(';');
    }
    return decl;
  }

  /** 속성 형: 기본형 | 이름 | 모음 [l:u] OF [OPTIONAL] [UNIQUE] 형 */
  parseAttrType() {
    const t = this.tok;
    if (t.t !== 'id') this.fail(`형이 필요한데 '${t.v || '파일 끝'}'`);
    const agg = AGG[t.u];
    if (agg) {
      this.p++;
      let min = 0;
      let max = -1;
      if (this.maybe('[')) {
        min = this.bound(false);
        this.take(':');
        max = this.bound(true);
        this.take(']');
      } else if (agg === 'A') this.fail('ARRAY에는 범위가 필요합니다');
      this.take('OF');
      this.maybe('OPTIONAL');
      this.maybe('UNIQUE');
      return { k: 'agg', agg, min, max, of: this.parseAttrType() };
    }
    if (SIMPLE.has(t.u)) {
      this.p++;
      // STRING(22) FIXED · BINARY(32) · REAL(15): 폭·정밀도는 버린다
      if (this.is('(')) this.skipParens();
      this.maybe('FIXED');
      return { k: 'base', base: t.u };
    }
    if (t.u === 'GENERIC' || t.u === 'GENERIC_ENTITY' || t.u === 'AGGREGATE') this.fail(`일반형 ${t.v}은(는) 속성 형으로 지원하지 않습니다`);
    this.p++;
    return { k: 'named', name: t.v };
  }

  bound(allowOpen) {
    const t = this.tok;
    if (allowOpen && t.v === '?') {
      this.p++;
      return -1;
    }
    if (t.t !== 'num' || !/^[0-9]+$/.test(t.v)) this.fail(`모음 범위는 정수${allowOpen ? ' 또는 ?' : ''}여야 합니다: '${t.v}'`);
    this.p++;
    return Number(t.v);
  }

  /** 속성 이름 또는 SELF\상위.속성 [RENAMED 새이름] */
  attrDecl() {
    if (this.is('SELF') && this.peek().v === '\\') {
      this.p += 2;
      const entity = this.ident();
      this.take('.');
      const attr = this.ident();
      const renamed = this.maybe('RENAMED') ? this.ident() : undefined;
      return { redeclared: true, entity, name: attr, renamed };
    }
    return { redeclared: false, name: this.ident() };
  }

  parseEntity() {
    const line = this.take('ENTITY').line;
    const name = this.ident();
    const e = { kind: 'entity', name, line, abstract: false, supers: [], attrs: [], redecl: [], inverses: [] };
    // 머리: ABSTRACT [SUPERTYPE [OF (…)]] | SUPERTYPE OF (…) | SUBTYPE OF (…)
    while (!this.is(';')) {
      if (this.maybe('ABSTRACT')) {
        e.abstract = true;
        if (this.maybe('SUPERTYPE') && this.maybe('OF')) this.skipParens();
      } else if (this.maybe('SUPERTYPE')) {
        this.take('OF');
        this.skipParens();
      } else if (this.maybe('SUBTYPE')) {
        this.take('OF');
        e.supers = this.identList();
      } else this.fail(`엔터티 머리에서 알 수 없는 낱말 '${this.tok.v}'`);
    }
    this.take(';');
    // 명시 속성
    while (!ENTITY_SECTIONS.has(this.tok.u)) {
      if (this.tok.t === 'eof') this.fail(`${name}: END_ENTITY가 없습니다`);
      const decls = [this.attrDecl()];
      while (this.maybe(',')) decls.push(this.attrDecl());
      this.take(':');
      const optional = this.maybe('OPTIONAL');
      const type = this.parseAttrType();
      this.take(';');
      for (const d of decls) {
        if (d.redeclared) e.redecl.push({ entity: d.entity, attr: d.name, derived: false, optional, type });
        else e.attrs.push({ name: d.name, optional, type });
      }
    }
    if (this.maybe('DERIVE')) {
      while (!ENTITY_SECTIONS.has(this.tok.u)) {
        const d = this.attrDecl();
        // 새 파생 속성은 Part 21 칸이 아니다. 상위형 칸을 파생으로 바꾼 것만 남긴다
        if (d.redeclared) e.redecl.push({ entity: d.entity, attr: d.name, derived: true });
        this.skipStatement();
      }
    }
    if (this.maybe('INVERSE')) {
      while (!ENTITY_SECTIONS.has(this.tok.u)) {
        const d = this.attrDecl();
        this.take(':');
        let agg = null;
        let min = 1;
        let max = 1;
        if (this.is('SET') || this.is('BAG') || this.is('LIST')) {
          agg = AGG[this.tok.u];
          this.p++;
          min = 0;
          max = -1;
          if (this.maybe('[')) {
            min = this.bound(false);
            this.take(':');
            max = this.bound(true);
            this.take(']');
          }
          this.take('OF');
        }
        let source = this.ident();
        this.take('FOR');
        let attr = this.ident();
        // FOR 엔터티.속성(2판 꼴)
        if (this.maybe('.')) {
          source = attr;
          attr = this.ident();
        }
        this.take(';');
        e.inverses.push({ name: d.name, redeclares: d.redeclared ? d.entity : undefined, agg, min, max, source, attr });
      }
    }
    if (this.maybe('UNIQUE')) {
      while (!ENTITY_SECTIONS.has(this.tok.u)) this.skipStatement();
    }
    if (this.is('WHERE')) this.skipUntil('END_ENTITY');
    else {
      this.take('END_ENTITY');
      this.take(';');
    }
    return e;
  }
}

/**
 * EXPRESS 글을 해석한다. 돌려주는 것: { name, entities: Map<대문자 이름, 엔터티>, types: Map<대문자 이름, 형> }
 * @param {string} text
 * @param {string} [file] 오류 글에 쓸 이름
 */
export function parseExpress(text, file = 'schema.exp') {
  return new Parser(tokenize(text, file), file).parseSchema();
}

// ───────────────────────── 압축 표 만들기 ─────────────────────────

function aggCode(agg, min, max) {
  return `${agg}[${min},${max < 0 ? '?' : max}]`;
}

/**
 * 해석 결과 → CompactSchema(src/ifc/schema/compact.ts). 이름이 풀리지 않거나 상속이 어긋나면 알기 쉬운 오류를 던진다.
 * @param {ReturnType<typeof parseExpress>} model
 * @param {{ id: string; release?: string; source?: string }} meta
 */
export function toCompact(model, meta) {
  const fail = (msg) => {
    throw new ExpressError(`${meta.id}: ${msg}`);
  };
  const ents = [...model.entities.values()].sort((a, b) => cmp(a.name.toUpperCase(), b.name.toUpperCase()));
  const index = new Map(ents.map((e, k) => [e.name.toUpperCase(), k]));
  const declName = (n) => (model.entities.get(n.toUpperCase()) ?? model.types.get(n.toUpperCase()))?.name;
  const typeCode = (t, where) => {
    if (t.k === 'base') return t.base;
    if (t.k === 'agg') return aggCode(t.agg, t.min, t.max) + typeCode(t.of, where);
    const n = declName(t.name);
    if (!n) fail(`알 수 없는 형 이름 ${t.name} (${where})`);
    return n;
  };
  const entityOf = (n, where) => {
    const e = model.entities.get(n.toUpperCase());
    if (!e) fail(`알 수 없는 엔터티 ${n} (${where})`);
    return e;
  };
  // 상위형 하나만(IFC는 단일 상속). 순환 검사
  const parentOf = (e) => {
    if (e.supers.length > 1) fail(`${e.name}: 다중 상속(SUBTYPE OF (${e.supers.join(', ')}))은 지원하지 않습니다`);
    return e.supers.length ? entityOf(e.supers[0], `${e.name}의 상위형`) : null;
  };
  for (const e of ents) {
    const seen = new Set([e]);
    for (let p = parentOf(e); p; p = parentOf(p)) {
      if (seen.has(p)) fail(`상속 순환: ${e.name}`);
      seen.add(p);
    }
  }
  /** 상속을 펼친 명시 속성 이름(대문자 → 원래 이름) */
  const flat = new Map();
  const flatAttrs = (e) => {
    let f = flat.get(e);
    if (!f) {
      const p = parentOf(e);
      f = new Map(p ? flatAttrs(p) : []);
      for (const a of e.attrs) {
        if (f.has(a.name.toUpperCase())) fail(`${e.name}.${a.name}: 상위형 속성과 이름이 겹칩니다(재선언은 SELF\\상위.속성 꼴)`);
        f.set(a.name.toUpperCase(), { name: a.name, owner: e });
      }
      flat.set(e, f);
    }
    return f;
  };
  // 모든 엔터티의 속성 이름 겹침을 미리 본다
  for (const e of ents) flatAttrs(e);
  const isAncestor = (anc, e) => {
    for (let p = parentOf(e); p; p = parentOf(p)) if (p === anc) return true;
    return false;
  };
  const entities = ents.map((e) => {
    const p = parentOf(e);
    const attrs = e.attrs.map((a) => `${a.name}${a.optional ? '?' : ''}:${typeCode(a.type, `${e.name}.${a.name}`)}`).join(';');
    const redecl = e.redecl
      .map((r) => {
        const owner = entityOf(r.entity, `${e.name}의 재선언 SELF\\${r.entity}.${r.attr}`);
        if (!isAncestor(owner, e)) fail(`${e.name}: SELF\\${r.entity}.${r.attr}의 ${r.entity}은(는) 상위형이 아닙니다`);
        const slot = flatAttrs(owner).get(r.attr.toUpperCase());
        if (!slot) fail(`${e.name}: 재선언한 속성 ${r.entity}.${r.attr}이(가) 없습니다`);
        const ref = `${slot.owner.name}.${slot.name}`;
        return r.derived ? `*${ref}` : `=${ref}${r.optional ? '?' : ''}:${typeCode(r.type, `${e.name}의 ${ref} 재선언`)}`;
      })
      .join(';');
    const inverse = e.inverses
      .map((v) => {
        const src = entityOf(v.source, `${e.name}.${v.name} 역속성`);
        const slot = flatAttrs(src).get(v.attr.toUpperCase());
        if (!slot) fail(`${e.name}.${v.name}: 역속성의 원천 속성 ${src.name}.${v.attr}이(가) 없습니다`);
        return `${v.name}:${v.agg ? aggCode(v.agg, v.min, v.max) : ''}${src.name}.${slot.name}`;
      })
      .join(';');
    const row = [e.name, p ? index.get(p.name.toUpperCase()) : -1, e.abstract ? 1 : 0, attrs];
    if (redecl || inverse) row.push(redecl);
    if (inverse) row.push(inverse);
    return row;
  });
  const types = [...model.types.values()].sort((a, b) => cmp(a.name.toUpperCase(), b.name.toUpperCase()));
  const defined = types.filter((t) => t.kind === 'defined').map((t) => [t.name, typeCode(t.type, `TYPE ${t.name}`)]);
  const enums = types.filter((t) => t.kind === 'enum').map((t) => [t.name, t.values.map((v) => v.toUpperCase()).join(',')]);
  const selects = types
    .filter((t) => t.kind === 'select')
    .map((t) => [
      t.name,
      t.items
        .map((n) => {
          const d = declName(n);
          if (!d) fail(`알 수 없는 형 이름 ${n} (SELECT ${t.name})`);
          return d;
        })
        .join(','),
    ]);
  const out = { id: meta.id, release: meta.release ?? meta.id };
  if (meta.source) out.source = meta.source;
  return { ...out, defined, enums, selects, entities };
}

function cmp(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ───────────────────────── 모듈 쓰기 ─────────────────────────

/**
 * CompactSchema → TypeScript 모듈 글. 객체 부분은 그대로 JSON이다(시험이 되읽는다)
 * @param {object} compact
 * @param {{ file?: string; url?: string; sha256?: string }} [meta]
 */
export function emitModule(compact, meta = {}) {
  const abstract = compact.entities.filter((e) => e[2] === 1).length;
  const lines = [
    '/*',
    ' * 자동 생성 파일 — 손으로 고치지 마십시오. `npm run gen:schema`(tools/schema/gen-schema.mjs)로 다시 만듭니다.',
    ' *',
    ` * 원본: ${compact.release} EXPRESS 스키마 — buildingSMART International`,
    ...(meta.url ? [` *   ${meta.url}`] : []),
    ...(meta.file ? [` *   파일 ${meta.file}${meta.sha256 ? `, SHA-256 ${meta.sha256}` : ''}`] : []),
    ' * IFC(Industry Foundation Classes, ISO 16739)는 buildingSMART International Ltd.의 공개 표준입니다.',
    ' *',
    ' * 이 표에는 상호 운용(파일 주고받기)에 필요한 사실(엔터티·형 이름, 속성 순서와 형, 상속 관계, 역속성 대응)만 담았습니다.',
    ' * WHERE 규칙·함수·RULE·설명 글은 담지 않았습니다.',
    ` * 엔터티 ${compact.entities.length}개(ABSTRACT ${abstract}개), 정의형 ${compact.defined.length}개, 열거형 ${compact.enums.length}개, SELECT ${compact.selects.length}개.`,
    ' */',
    "import type { CompactSchema } from '../compact';",
    '',
    'const schema: CompactSchema | null = {',
    `  "id": ${JSON.stringify(compact.id)},`,
    `  "release": ${JSON.stringify(compact.release)},`,
    ...(compact.source ? [`  "source": ${JSON.stringify(compact.source)},`] : []),
  ];
  const table = (key, rows, last) => {
    lines.push(`  ${JSON.stringify(key)}: [`);
    rows.forEach((r, k) => lines.push(`    ${JSON.stringify(r)}${k < rows.length - 1 ? ',' : ''}`));
    lines.push(`  ]${last ? '' : ','}`);
  };
  table('defined', compact.defined);
  table('enums', compact.enums);
  table('selects', compact.selects);
  table('entities', compact.entities, true);
  lines.push('};', 'export default schema;', '');
  return lines.join('\n');
}

// ───────────────────────── 실행 ─────────────────────────

/**
 * .runtime/schema/의 EXPRESS 파일 셋을 읽어 생성 모듈을 쓴다. 하나라도 없으면 아무것도 쓰지 않고 알기 쉬운 오류를 던진다.
 * @param {{ inputDir?: string; outDir?: string; log?: (s: string) => void }} [opts]
 */
export function generate(opts = {}) {
  const inputDir = opts.inputDir ?? join(ROOT, '.runtime/schema');
  const outDir = opts.outDir ?? join(ROOT, 'src/ifc/schema/generated');
  const log = opts.log ?? ((s) => console.log(s));
  const rel = (p) => relative(ROOT, p) || p;
  const missing = SOURCES.filter((s) => !existsSync(join(inputDir, s.file)));
  if (missing.length) {
    throw new ExpressError(
      [
        `IFC 스키마 원본(EXPRESS) 파일이 없습니다: ${missing.map((s) => rel(join(inputDir, s.file))).join(', ')}`,
        `buildingSMART 공식 파일을 받아 ${rel(inputDir)}/ 에 아래 이름으로 두고 다시 실행하십시오(저장소에는 넣지 않습니다).`,
        ...missing.map((s) => `  ${s.file}  ← ${s.release}  ${s.url}`),
      ].join('\n'),
    );
  }
  const results = [];
  const outputs = SOURCES.map((s) => {
    const path = join(inputDir, s.file);
    const raw = readFileSync(path);
    const sha256 = createHash('sha256').update(raw).digest('hex');
    const compact = toCompact(parseExpress(raw.toString('latin1'), s.file), { id: s.id, release: s.release, source: s.url });
    results.push({ id: s.id, out: join(outDir, s.out), entities: compact.entities.length, abstract: compact.entities.filter((e) => e[2] === 1).length });
    return { path: join(outDir, s.out), text: emitModule(compact, { file: s.file, url: s.url, sha256 }) };
  });
  // 셋 다 해석된 뒤에만 쓴다(하나가 깨지면 이전 표를 그대로 둔다)
  mkdirSync(outDir, { recursive: true });
  for (const o of outputs) writeFileSync(o.path, o.text);
  for (const r of results) log(`${r.id}: 엔터티 ${r.entities}개(ABSTRACT ${r.abstract}개) → ${rel(r.out)}`);
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    generate();
  } catch (e) {
    console.error(e instanceof ExpressError ? e.message : e);
    process.exit(1);
  }
}
