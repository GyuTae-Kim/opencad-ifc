/**
 * 저장 검사와 저장 전 요약.
 *
 * validateOutput: 쓴 바이트를 kernel StepFile로 다시 읽어 본다 — 모든 `#n` 참조가 있는 개체를 가리키는지, 고치거나 만든 개체의 인자 수가
 * 스키마와 맞는지, 새 GlobalId가 겹치지 않는지, 개체 수가 맞는지. 문제는 SaveReport.problems로 돌려주고 저장을 막지는 않는다(화면이 묻는다).
 *
 * summarizeChanges: 2dcad-viewer saveloss처럼 저장 전에 보일 「무엇이 바뀌는지」(요소·속성·분류 수)를 덧층에서 센다.
 */
import type { SaveReport, Transaction } from '../../contracts/edit';
import type { ExpressId } from '../../contracts/ids';
import type { EntityStore } from '../../contracts/store';
import { StepFile } from '../../kernel/part21';
import { isValidGuid } from './guid';
import type { OverlayState } from './journal';
import { parseRaw, textOf } from './raw';
import type { ModelView } from './view';

type Problem = SaveReport['problems'][number];

/** 같은 갈래 문제를 이만큼까지만 낱낱이 적는다 */
const PROBLEM_LIMIT = 50;

function isSpace(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x0b;
}

/**
 * 출력 바이트를 한 번 훑어 정의되지 않은 개체를 가리키는 `#n`을 찾는다(문자열·주석·2진 값은 건너뜀).
 * `;` 바로 뒤의 `#n`은 문장 이름이고, 그 밖은 참조다
 */
export function danglingRefs(b: Uint8Array, has: (id: number) => boolean, report: (owner: number, ref: number) => void): void {
  const len = b.length;
  let i = 0;
  let last = 0x3b;
  let owner = 0;
  while (i < len) {
    const c = b[i]!;
    if (c === 0x27) {
      i++;
      while (i < len) {
        if (b[i] === 0x27) {
          if (b[i + 1] === 0x27) i += 2;
          else break;
        } else i++;
      }
      i++;
      last = 0x27;
      continue;
    }
    if (c === 0x2f && b[i + 1] === 0x2a) {
      i += 2;
      while (i < len && !(b[i] === 0x2a && b[i + 1] === 0x2f)) i++;
      i += 2;
      continue;
    }
    if (c === 0x22) {
      i++;
      while (i < len && b[i] !== 0x22) i++;
      i++;
      last = 0x22;
      continue;
    }
    if (c === 0x23) {
      let j = i + 1;
      let id = 0;
      while (j < len && b[j]! >= 0x30 && b[j]! <= 0x39) id = id * 10 + (b[j++]! - 0x30);
      if (last === 0x3b) owner = id;
      else if (j > i + 1 && !has(id)) report(owner, id);
      last = 0x23;
      i = j;
      continue;
    }
    if (!isSpace(c)) last = c;
    i++;
  }
}

export interface ValidateInput {
  output: Uint8Array;
  store: EntityStore;
  overlay: OverlayState;
  /**
   * 편집 전 원본 개체 수(Writer가 만들 때 쥔 store.count). 실제 저장소(parse)의 count는 덧층(setOverlay)을 따라 이미 만든·지운 개체를 셈에 넣어,
   * 그것으로 세면 두 번 세어 속성을 더하거나 빼기만 해도 「개체 수가 맞지 않습니다」가 떴다
   */
  baseCount: number;
  /** 원본 바이트(다시 읽을 수 없는 문장이 원본에도 있었는지 견줄 때만 쓴다) */
  source?: Uint8Array;
}

export function validateOutput({ output, store, overlay, baseCount, source }: ValidateInput): Problem[] {
  const problems: Problem[] = [];
  const counts = new Map<string, number>();
  const add = (p: Problem) => {
    const n = (counts.get(p.code) ?? 0) + 1;
    counts.set(p.code, n);
    if (n <= PROBLEM_LIMIT) problems.push(p);
  };
  let f: StepFile;
  try {
    f = new StepFile(output);
  } catch (e) {
    return [{ code: 'parse.failed', message: `저장한 파일을 다시 읽지 못했습니다: ${(e as Error).message}` }];
  }
  if (f.truncated && !store.truncated) add({ code: 'parse.truncated', message: '저장한 파일이 끝까지 읽히지 않습니다' });
  if (f.skipped > 0) {
    // 원본에도 있던 문법 오류인지 견준다(드물어 이때만 원본을 다시 센다)
    const before = source ? new StepFile(source).skipped : 0;
    if (f.skipped > before) add({ code: 'parse.skipped', message: `저장한 파일에 읽을 수 없는 문장이 ${f.skipped - before}개 생겼습니다` });
  }
  let created = 0;
  for (const e of overlay.patched.values()) if (e.created) created++;
  const expected = baseCount - overlay.deleted.size + created;
  if (f.count !== expected) add({ code: 'count.mismatch', message: `개체 수가 맞지 않습니다(예상 ${expected}, 실제 ${f.count})` });

  danglingRefs(output, (id) => f.has(id), (owner, ref) => add({ code: 'ref.dangling', id: owner || undefined, message: `#${owner}이 없는 개체 #${ref}를 가리킵니다` }));

  const schema = store.schema;
  const root = schema.code('IFCROOT');
  const guids = new Map<string, ExpressId>();
  for (const [id, ent] of overlay.patched) {
    const e = f.get(id);
    if (!e) {
      add({ code: 'entity.unreadable', id, message: `#${id}를 다시 읽지 못했습니다` });
      continue;
    }
    const code = schema.code(e.type);
    if (code < 0) {
      add({ code: 'type.unknown', id, message: `#${id} ${e.type}는 이 스키마(${store.schemaId})에 없는 개체입니다` });
      continue;
    }
    const want = schema.table.attrs[code]?.length ?? 0;
    if (e.args.length !== want) add({ code: 'attr.count', id, message: `#${id} ${e.type} 인자 수가 ${e.args.length}개입니다(스키마 ${want}개)` });
    if (!ent.created || root < 0 || !schema.isSubtype(code, root)) continue;
    let g: string | null = null;
    try {
      g = textOf(parseRaw(ent.args[0] ?? '$'));
    } catch {
      g = null;
    }
    if (!g || !isValidGuid(g)) add({ code: 'guid.invalid', id, message: `#${id}의 GlobalId가 올바르지 않습니다` });
    else {
      // 덧층을 보는 저장소는 새 개체 자신을 돌려줄 수 있다 — 다른 개체일 때만 겹침
      const other = store.byGuid(g);
      if (guids.has(g) || (other !== 0 && other !== id)) add({ code: 'guid.duplicate', id, message: `#${id}의 GlobalId ${g}가 겹칩니다` });
      else guids.set(g, id);
      continue;
    }
  }
  for (const [code, n] of counts) if (n > PROBLEM_LIMIT) problems.push({ code, message: `같은 문제가 ${n - PROBLEM_LIMIT}건 더 있습니다` });
  return problems;
}

/** 저장 전 요약(덧층 기준 — 고쳤다 되돌린 것은 세지 않는다) */
export interface ChangeOverview {
  /** 편집 명령이 고른 요소 수(되돌릴 수 있는 기록 기준) */
  elements: number;
  /** 이름·설명 등 특성을 고친 개체 수 */
  attributes: number;
  /** 새로 만들거나 고치거나 지운 속성 개체 수 */
  properties: number;
  /** 새로 만들거나 고치거나 지운 속성 세트 수 */
  psets: number;
  /** 분류 개체·분류 연결 바뀜 수 */
  classifications: number;
  created: number;
  modified: number;
  deleted: number;
  header: boolean;
}

const CLASS_TYPES = ['IFCCLASSIFICATION', 'IFCCLASSIFICATIONREFERENCE', 'IFCRELASSOCIATESCLASSIFICATION'];

export function summarizeChanges(view: ModelView, history: readonly Transaction[]): ChangeOverview {
  const st = view.state;
  const o: ChangeOverview = { elements: 0, attributes: 0, properties: 0, psets: 0, classifications: 0, created: 0, modified: 0, deleted: 0, header: st.header.size > 0 };
  const els = new Set<ExpressId>();
  for (const tx of history) for (const id of tx.elements) els.add(id);
  o.elements = els.size;
  const kind = (type: string): 'prop' | 'pset' | 'class' | 'other' => {
    if (view.isTypeA(type, 'IFCPROPERTY')) return 'prop';
    if (view.isTypeA(type, 'IFCPROPERTYSET')) return 'pset';
    if (CLASS_TYPES.some((t) => view.isTypeA(type, t))) return 'class';
    return 'other';
  };
  const count = (type: string) => {
    const k = kind(type);
    if (k === 'prop') o.properties++;
    else if (k === 'pset') o.psets++;
    else if (k === 'class') o.classifications++;
  };
  for (const [id, e] of st.patched) {
    if (e.created) {
      o.created++;
      count(e.type);
      continue;
    }
    o.modified++;
    const k = kind(e.type);
    if (k !== 'other') {
      count(e.type);
      continue;
    }
    // 이력만 바꾼 개체·관계(대상 목록)는 특성 편집으로 세지 않는다
    if (view.isTypeA(e.type, 'IFCRELATIONSHIP')) continue;
    const base = st.src.baseArgs(id);
    const oh = view.attrIndex(id, 'OwnerHistory');
    if (base && e.args.some((a, i) => i !== oh && a !== base[i])) o.attributes++;
  }
  for (const id of st.deleted) {
    o.deleted++;
    count(st.src.baseType(id));
  }
  return o;
}

/** 요약 → 화면 줄(한국어 원문 — 번역 사전의 열쇠). 바뀐 갈래만 */
export function changeLines(o: ChangeOverview): string[] {
  const out: string[] = [];
  if (o.elements) out.push(`고른 요소 ${o.elements}개`);
  if (o.attributes) out.push(`특성(이름 등)을 고친 개체 ${o.attributes}개`);
  if (o.properties) out.push(`바뀐 속성 ${o.properties}개`);
  if (o.psets) out.push(`바뀐 속성 세트 ${o.psets}개`);
  if (o.classifications) out.push(`바뀐 분류 ${o.classifications}건`);
  if (o.header) out.push('파일 머리 정보 바뀜');
  if (o.created || o.modified || o.deleted) out.push(`새 개체 ${o.created} · 고친 개체 ${o.modified} · 지운 개체 ${o.deleted}`);
  return out;
}
