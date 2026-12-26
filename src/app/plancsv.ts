/**
 * 다른 프로그램의 공정표(CSV)에서 일들을 읽는다(102차, 순수 — DOM 없음). 칸을 나누는 것은 pricelist.ts cellsOf, 날의 글은 plandays.ts, 고르는 칸은 plandlg.ts.
 *
 * - 어느 열이 무엇인지는 머리줄의 이름으로 짐작하고, 창에서 바꿀 수 있다. 꼭 있어야 하는 것은 일의 이름뿐이다
 * - 읽지 못한 날은 비우고 몇째 줄인지 말한다. 월과 일의 차례를 알 수 없으면 읽지 않고 묻는다
 * - 앞선 일은 번호나 이름으로 찾는다(`3FS+2d; 5SS`). 번호의 열이 없으면 이름으로, 그것도 없으면 몇째 일인지로 본다. 찾지 못한 것은 말한다
 * - 지연의 주는 이레, 시간은 하루의 몫이다. 몫(%)과 달은 며칠인지 알 수 없어 그 앞뒤를 견주지 않는다
 */
import type { Before, Job, Rule, Task } from './planbook';
import { daysIn, ordersOf, type DayOrder, type Tie } from './plandays';
import { uiText } from './screen';

export const COLUMNS = ['name', 'start', 'end', 'before', 'id', 'job', 'floor', 'mark', 'guid'] as const;
export type Column = (typeof COLUMNS)[number];
export const COLUMN_WORDS: Readonly<Record<Column, string>> = { name: '일 이름', start: '시작', end: '끝', before: '앞선 일', id: '일의 번호', job: '하는 일', floor: '층', mark: '부재 번호', guid: 'GlobalId' };
const NAMES: Readonly<Record<Column, RegExp>> = {
  guid: /^(global ?id|guid|ifc ?guid)$/,
  before: /선행|앞선|predecessor|vorgänger|先行|前置|紧前|前工序|depends/,
  start: /시작|착수|start|begin|anfang|開始|开始|着手/,
  end: /끝|완료|종료|완공|finish|^end|end ?date|ende|終了|完了|完成|结束/,
  id: /^(id|no\.?|nr\.?|#|번호|순번|wbs|코드|code|(activity|task|작업|일의?) ?(id|no\.?|번호|code)|vorgangsnr\.?|編号|番号|编号|序号|标识号|识别码|식별 ?번호)$/,
  name: /작업|공종|활동|^일|이름|task|activity|vorgang|^name|title|description|名称|作業|工程|任务|工序/,
  job: /^(하는 일|작업 ?구분|구분|종류|갈래|type|task ?type|art|種別|类型)$/,
  floor: /^(층|층 이름|floor|storey|story|level|geschoss|ebene|階|楼层)$/,
  mark: /^(부재 ?번호|부재|mark|element ?marks?|member|bauteil(nummer)?|部材番号|构件编号)$/,
};
const plain = (s: string): string => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
export type Columns = Partial<Record<Column, number>>;

/** 머리줄에서 열마다의 자리를 짐작한다. 이름이 꼭 같은 것, 짧은 것부터 */
export function guessColumns(head: readonly string[]): Columns {
  const cells = head.map(plain);
  const out: Columns = {};
  const used = new Set<number>();
  const take = (c: Column, i: number): void => void ((out[c] = i), used.add(i));
  for (const c of COLUMNS) ((i) => i >= 0 && take(c, i))(cells.findIndex((s, k) => !used.has(k) && (s === plain(uiText(COLUMN_WORDS[c])) || s === plain(COLUMN_WORDS[c]))));
  for (const c of Object.keys(NAMES) as Column[]) {
    if (out[c] !== undefined) continue;
    const fit = cells.flatMap((s, i) => (!used.has(i) && s && NAMES[c].test(s) ? [i] : [])).sort((a, b) => cells[a]!.length - cells[b]!.length || a - b);
    if (fit.length) take(c, fit[0]!);
  }
  return out;
}

export interface CsvPlan {
  tasks: Task[];
  /** 날을 읽지 못한 줄(머리줄이 1): 어느 칸의 무엇 */
  bad: { line: number; what: Column; text: string }[];
  /** 읽은 날의 차례. 여럿이면 고르기 전이라 날을 읽지 않았다 */
  orders: DayOrder[];
  /** 일마다 찾지 못한 앞선 일 */
  lost: { task: string; text: string }[];
}

const TIE_WORDS: Readonly<Record<string, Tie>> = { FS: 'FS', SS: 'SS', FF: 'FF', SF: 'SF', EA: 'FS', AA: 'SS', EE: 'FF', AE: 'SF' };
const DAYS: readonly (readonly [RegExp, number | null])[] = [[/^(d|days?|일|tage?|t|日|天|edays?|ed)?$/, 1], [/^(w|wks?|weeks?|주|wochen?|週|周)$/, 7], [/^(h|hrs?|hours?|시간|std|時間|小时)$/, 1 / 24]];
/** 앞선 일 하나의 글. key는 번호나 이름 */
export function tieIn(textIn: string): { key: string; tie: Tie; lag?: number | null } | undefined {
  const s = textIn.normalize('NFKC').trim();
  if (!s) return undefined;
  const m = /^(.*?)\s*(FS|SS|FF|SF|EA|AA|EE|AE)\s*(?:([+-])\s*(\d+(?:[.,]\d+)?)\s*(%|\p{L}*)\.?)?$/iu.exec(s);
  // 꼴을 적지 않은 지연: 3+2d
  const bare = m?.[1] ? null : /^(\d+)\s*([+-])\s*(\d+(?:[.,]\d+)?)\s*(%|\p{L}*)\.?$/u.exec(s);
  const [key, tie, sign, size, unit] = m?.[1] ? [m[1], TIE_WORDS[m[2]!.toUpperCase()]!, m[3], m[4], m[5]] : bare ? [bare[1]!, 'FS' as const, bare[2], bare[3], bare[4]] : [s, 'FS' as const];
  if (!size) return { key, tie };
  const by = DAYS.find(([r]) => r.test((unit ?? '').toLowerCase()))?.[1];
  const lag = by ? (sign === '-' ? -1 : 1) * Number(size.replace(',', '.')) * by : null;
  return { key, tie, ...(lag === 0 ? {} : { lag }) };
}

const DOWN = /철거|해체|demol|dismantl|remov|abbruch|abriss|rückbau|解体|撤去|拆/;
const NONE = /운반|마일스톤|milestone|meilenstein|logistic|搬入|运输|里程碑|マイルストーン/;
/** 표의 줄들에서 일들. cells의 첫 줄이 머리줄이다. order는 사용자가 고른 날의 차례 */
export function tasksIn(cells: readonly (readonly string[])[], at: Columns, order?: DayOrder): CsvPlan {
  const rows = cells.slice(1);
  // 수식이 되지 않게 붙인 따옴표를 뗀다(csv.ts csvCell)
  const cell = (r: readonly string[], c: Column): string => ((i) => (i === undefined ? '' : (r[i] ?? '').trim().replace(/^'(?=[=+\-@])/, '')))(at[c]);
  const kept = rows.map((r, i) => ({ r, line: i + 2 })).filter(({ r }) => cell(r, 'name'));
  const orders = ordersOf(kept.flatMap(({ r }) => [cell(r, 'start'), cell(r, 'end')]).filter(Boolean));
  const use = order && orders.includes(order) ? order : orders.length === 1 ? orders[0] : undefined;
  const out: CsvPlan = { tasks: [], bad: [], orders: use && orders.length > 1 ? [use] : orders, lost: [] };
  const mixed = !use && orders.length !== 1;
  const day = (r: readonly string[], c: 'start' | 'end', line: number): number | undefined => {
    const s = cell(r, c);
    if (!s || /^(na|n\/a|-|–|—)$/i.test(s)) return undefined;
    const d = daysIn(s);
    // 한 차례로 모두 읽을 수 없는 표에서는 차례와 상관없는 날(2026-03-02)만 읽는다
    const v = d && (use ? d[use] : d.ymd !== undefined && d.ymd === d.dmy && d.dmy === d.mdy ? d.ymd : undefined);
    if (v === undefined || v === null) (!d || !mixed || orders.length === 0) && out.bad.push({ line, what: c, text: s });
    return v ?? undefined;
  };
  const ids = kept.map(({ r }, i) => cell(r, 'id') || String(i + 1));
  const seen = new Map<string, number>();
  const own = ids.map((id) => ((n) => (seen.set(id, n), n > 1 ? `${id} (${n})` : id))((seen.get(id) ?? 0) + 1));
  const byId = new Map(ids.map((id, i) => [plain(id), own[i]!] as const).reverse());
  const byName = new Map(kept.map(({ r }, i) => [plain(cell(r, 'name')), own[i]!] as const).reverse());
  const find = (key: string): string | undefined => (at.id === undefined ? (byName.get(plain(key)) ?? byId.get(plain(key))) : (byId.get(plain(key)) ?? byName.get(plain(key))));
  kept.forEach(({ r, line }, i) => {
    const name = cell(r, 'name');
    const [start, end] = [day(r, 'start', line), day(r, 'end', line)];
    // 이름에 쉼표가 든 일을 앞선 일로 적었을 수 있다: 통째로 먼저 찾는다
    const said = cell(r, 'before');
    const list = said && find(said) ? [said] : said.split(/[;,\n]/);
    const before = list.flatMap((s): Before[] => {
      const t = tieIn(s);
      if (!t) return [];
      const id = find(s) ?? find(t.key);
      if (!id) return out.lost.push({ task: name, text: s.trim() }), [];
      return [find(s) ? { id, tie: 'FS' } : { id, tie: t.tie, ...(t.lag === undefined ? {} : { lag: t.lag }) }];
    });
    const word = plain(cell(r, 'job'));
    const job: Job = DOWN.test(word) || (!word && DOWN.test(plain(name))) ? 'remove' : NONE.test(word) ? 'none' : 'build';
    const [floor, mark] = [cell(r, 'floor'), cell(r, 'mark')];
    const rule: Rule = { ...(floor ? { floor } : {}), ...(mark ? { mark } : {}) };
    out.tasks.push({ id: own[i]!, name, ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }), job, before, rules: Object.keys(rule).length ? [rule] : [], picks: cell(r, 'guid').split(/[;,\s]+/).filter((g) => /^[0-3][\w$]{21}$/.test(g)) });
  });
  return out;
}
