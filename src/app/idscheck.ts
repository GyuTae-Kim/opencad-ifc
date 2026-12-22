/**
 * IDS 검사(40차)의 화면 쪽 셈(DOM 없음): 요구마다 워커에 묶음으로 나눠 묻고(워커가 한 물음에 오래 매이지 않아 도는 동안에도 3D·속성 칸이 답한다), 통과·실패를 정하고, 조건을 글로 풀고, CSV를 만든다.
 */
import type { ExpressId, IdsCandidates, IdsChecked, IdsFacet, IdsFile, IdsMust, IdsNeed, IdsRow, IdsSpec, IdsTrouble, IdsTroubleKind, IdsValue, IdsWhy, Query, SchemaId } from '../contracts';
import { toCsv } from './csv';

/** 한 번에 묻는 개체 수 */
const CHUNK = 500;

/** pass 통과 · fail 실패 · unsure 셈하지 못함 · version 다른 IFC 판의 요구 */
export type IdsState = 'pass' | 'fail' | 'unsure' | 'version';

export interface IdsResult {
  spec: IdsSpec;
  state: IdsState;
  applied: ExpressId[];
  rows: IdsRow[];
  troubles: IdsTrouble[];
  /** 이 스키마에 없는 클래스 이름 */
  strange: string[];
  unknown: number;
}

/** IDS가 부르는 판 이름 → 모형의 스키마. IFC4X3은 XSD에 없지만 뜻이 하나뿐이라 함께 받는다 */
const VERSIONS: Record<string, SchemaId> = { IFC2X3: 'IFC2X3', IFC4: 'IFC4', IFC4X3_ADD2: 'IFC4X3', IFC4X3: 'IFC4X3' };

export async function runIds(file: IdsFile, schema: SchemaId, query: <T>(q: Query) => Promise<T>, progress: (fraction: number) => void, stopped: () => boolean): Promise<IdsResult[] | null> {
  const out: IdsResult[] = [];
  for (const [n, spec] of file.specs.entries()) {
    const r: IdsResult = { spec, state: 'version', applied: [], rows: [], troubles: [...spec.troubles], strange: [], unknown: 0 };
    out.push(r);
    progress(n / file.specs.length);
    if (!spec.versions.some((v) => VERSIONS[v.toUpperCase()] === schema)) continue;
    if (!spec.troubles.length) {
      const found = await query<IdsCandidates>({ q: 'idsFind', applies: spec.applies });
      r.troubles.push(...found.troubles);
      r.strange = found.strange;
      const needs = spec.occurs === 'prohibited' ? null : spec.needs;
      // 후보가 없어도 한 번은 물어 요구 쪽의 셈할 수 없는 조건을 안다
      for (let at = 0; !found.troubles.length && (at === 0 || at < found.ids.length); at += CHUNK) {
        if (stopped()) return null;
        const c = await query<IdsChecked>({ q: 'idsCheck', ids: found.ids.slice(at, at + CHUNK), applies: spec.applies, needs });
        for (const id of c.applied) r.applied.push(id);
        r.rows.push(...c.rows);
        r.unknown += c.unknown;
        for (const t of c.troubles) if (!r.troubles.some((x) => String(x) === String(t))) r.troubles.push(t);
        progress((n + Math.min(1, (at + CHUNK) / found.ids.length)) / file.specs.length);
      }
    }
    r.state = stateOf(r);
  }
  return stopped() ? null : out;
}

/** 대상을 가리지 못했으면(-1) 어긋난 것이 보여도 판정하지 않는다. 요구 하나를 셈하지 못했으면 다른 요구에서 어긋난 것이 있을 때만 실패다 */
function stateOf(r: IdsResult): IdsState {
  if (r.troubles.some((t) => t[0] < 0)) return 'unsure';
  if (r.rows.length || (r.spec.occurs === 'required' && !r.applied.length)) return 'fail';
  return r.troubles.length ? 'unsure' : 'pass';
}

// ───────────────────────── 글 ─────────────────────────

/** 글 조각: 화면 글(사전으로 옮긴다)이거나 파일 글 */
export type Piece = { ui: string } | { file: string };
const ui = (text: string): Piece => ({ ui: text });
const own = (text: string): Piece => ({ file: text });

export const STATES: Record<IdsState, string> = { pass: '통과', fail: '실패', unsure: '셈하지 못함', version: '다른 IFC 판' };
export const MUSTS: Record<IdsMust, string> = { required: '꼭 있어야 함', optional: '있으면 맞아야 함', prohibited: '있으면 안 됨' };

export const TROUBLES: Record<IdsTroubleKind, string> = {
  missing: '꼭 적어야 할 칸이 없습니다',
  setting: 'IDS 1.0에 없는 설정입니다',
  case: '이름을 대문자로 적지 않았습니다',
  pattern: '읽을 수 없는 패턴입니다',
  restriction: '다루지 않는 제한입니다',
  bound: '범위의 끝이 값의 형에 맞지 않습니다',
  realPattern: '실수에는 패턴을 댈 수 없습니다',
  length: '글이 아닌 값에는 글자 수를 댈 수 없습니다',
  everything: '대상 조건이 하나도 없습니다',
};

const WHY: Record<IdsWhy, string> = {
  class: '클래스가 다름',
  predefined: '미리 정한 형식이 다름',
  none: '속성이 없음',
  empty: '값이 비어 있음',
  value: '값이 다름',
  noSet: '속성 세트가 없음',
  type: '자료형이 다름',
  kind: 'IDS가 다루지 않는 속성 꼴',
  noClassification: '분류가 없음',
  system: '분류 체계가 다름',
  code: '분류 번호가 다름',
  noMaterial: '재질이 없음',
  noWhole: '속한 곳이 없음',
  whole: '속한 곳이 다름',
  present: '있으면 안 되는 것이 있음',
};
export const whyText = (w: IdsWhy): string => WHY[w];

/** 값 조건 → 글. 등호·범위는 수학 기호로 */
function valueText(v: IdsValue | undefined): Piece[] {
  if (!v) return [];
  if (v.one !== undefined) return [own(`= ${v.one}`)];
  const out: Piece[] = [];
  if (v.enums) out.push(own(`= ${v.enums.join(' | ')}`));
  if (v.patterns) out.push(ui('패턴'), own(v.patterns.join(' | ')));
  const range = [v.min && `${v.min[1] ? '≥' : '>'} ${v.min[0]}`, v.max && `${v.max[1] ? '≤' : '<'} ${v.max[0]}`].filter(Boolean).join(', ');
  if (range) out.push(own(range));
  const count = [v.length !== undefined && `= ${v.length}`, v.minLength !== undefined && `≥ ${v.minLength}`, v.maxLength !== undefined && `≤ ${v.maxLength}`].filter(Boolean).join(', ');
  if (count) out.push(ui('글자 수'), own(count));
  if (v.other) out.push(own(v.other));
  return out;
}
/** 이름 자리의 조건: 낱 값이면 이름만 */
const nameText = (v: IdsValue): Piece[] => (v.one !== undefined ? [own(v.one)] : v.enums && !v.patterns ? [own(v.enums.join(' | '))] : valueText(v));

const entityText = (name: IdsValue, predefined?: IdsValue): Piece[] => [...nameText(name), ...(predefined ? [ui('미리 정한 형식'), ...nameText(predefined)] : [])];

/** 조건 하나 → 글 조각 */
export function facetText(f: IdsFacet): Piece[] {
  switch (f.k) {
    case 'entity':
      return [ui('클래스'), ...entityText(f.name, f.predefined)];
    case 'attribute':
      return [ui('기본 속성'), ...nameText(f.name), ...valueText(f.value)];
    case 'property': {
      const plain = f.set.one !== undefined && f.name.one !== undefined;
      return [ui('속성 세트'), ...(plain ? [own(`${f.set.one}.${f.name.one}`)] : [...nameText(f.set), own('.'), ...nameText(f.name)]), ...(f.type ? [own(f.type)] : []), ...valueText(f.value)];
    }
    case 'classification':
      return [ui('분류'), ...nameText(f.system), ...valueText(f.value)];
    case 'material':
      return [ui('재질'), ...valueText(f.value)];
    case 'partOf':
      return [ui('속한 곳'), ...entityText(f.entity.name, f.entity.predefined), ...(f.relation ? [own(f.relation)] : [])];
    case 'broken':
      return [ui(TROUBLES[f.why]), own(f.detail)];
  }
}

const joined = (pieces: readonly Piece[], text: (ko: string) => string): string => pieces.map((p) => ('ui' in p ? text(p.ui) : p.file)).join(' ');

/** 대상을 다 가려냈는가. 대상 조건을 셈하지 못했으면 0개라고 하지 않는다 */
export const counted = (r: IdsResult): boolean => r.state !== 'version' && r.troubles.every((t) => t[0] >= 0);

/** 줄마다 요구 하나와 개체 하나, 어긋난 조건 하나. 어긋난 것이 없는 요구도 한 줄은 적는다 */
export function idsCsv(results: readonly IdsResult[], text: (ko: string) => string): string {
  const out: string[][] = [['요구', '결과', '대상 수', '클래스', '이름', 'GlobalId', '조건', '까닭', '적힌 값'].map(text)];
  for (const r of results) {
    const head = [r.spec.name, text(STATES[r.state]), counted(r) ? String(r.applied.length) : ''];
    const need = (i: number): string => (r.spec.needs[i] ? needText(r.spec.needs[i]!, text) : '');
    for (const [i, why, detail] of r.troubles) out.push([...head, '', '', '', need(i), text(TROUBLES[why]), detail]);
    for (const row of r.rows) {
      const who = [row.cls, row.name, row.guid];
      if (!row.misses.length) out.push([...head, ...who, '', text(WHY.present), '']);
      for (const [i, why, detail] of row.misses) out.push([...head, ...who, need(i), text(WHY[why]), detail]);
    }
    if (!r.troubles.length && !r.rows.length) out.push([...head, '', '', '', '', r.state === 'fail' ? text(NO_TARGET) : '', '']);
  }
  return toCsv(out);
}
/** 요구 하나를 한 줄로 */
export const needText = (n: IdsNeed, text: (ko: string) => string): string => `${joined(facetText(n), text)} (${text(MUSTS[n.must])})`;
export const NO_TARGET = '있어야 할 대상이 하나도 없음';
