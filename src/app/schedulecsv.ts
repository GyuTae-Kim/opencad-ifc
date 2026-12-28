/**
 * 일람표 결과(ScheduleResult)를 CSV로(순수 — DOM 없음, 122차에 csv.ts에서 나눔): 머리의 화면 낱말, 겹친 부피의 열과 줄. 앱의 일람표(schedule.ts)와 변환 쪽(convert/make.ts)이 함께 쓴다
 */
import type { OverlapPart, ScheduleResult } from '../contracts';
import { SHAPE_NAMES } from '../contracts';
import { toCsv } from './csv';

/** 겹친 곳을 잰 표에 붙는 줄과 열의 이름(57·58차) */
const LAP_WORDS = ['겹친 부피', '한 번만 센 부피'] as const;

/**
 * 일람표 머리 가운데 워커가 쓴 화면 낱말(사전 열쇠 — ifc/model paths.ts pathHeader의 클래스·층·형식·재질·재질 두께, schedule.ts COUNT_HEADER)과 겹친 부피의 열(lapColumns).
 * 속성 이름(Name 등 IFC 이름)·「세트.속성」 머리는 파일 글이라 이 낱말과 겹치지 않는다(속성 경로 머리에는 늘 점이 든다)
 */
const HEADER_WORDS = new Set(['클래스', '층', '형식', '재질', '재질 두께', '나눈 재질', '개수', ...LAP_WORDS, ...Object.values(SHAPE_NAMES)]);

/** 머리 칸 → 화면 낱말과 단위 꼬리(「재질 두께 (mm)」 → 「재질 두께」 · 「 (mm)」). 파일 글 머리면 null */
export function headerWord(cell: string): { word: string; unit: string } | null {
  const m = /^(.*?)( \([^()]*\))?$/.exec(cell)!;
  return HEADER_WORDS.has(m[1]!) ? { word: m[1]!, unit: m[2] ?? '' } : null;
}

/** 글 칸을 「, 」로 나눈 조각과 그것이 화면 낱말인지(비운 까닭 열은 모두, 「나눈 재질」 열은 공기층 같은 정해진 낱말만) */
export function cellWords(r: ScheduleResult, col: number, v: string): [text: string, screen: boolean][] {
  return v.split(', ').map((w) => [w, !!r.words?.includes(col) || !!r.terms?.words.includes(w)]);
}

/**
 * 일람표 결과 → CSV 글(머리 줄, 본문, 합계가 있으면 끝에 「합계」 줄). text: 화면 글(머리의 화면 낱말·「합계」)을 화면 언어로(앱·변환 쪽은 uiText).
 * 15차: 전에는 「합계」만 옮겨 영어 화면의 CSV 머리가 「층,클래스,…,개수」였다(속성 이름·파일 값은 그대로)
 */
export function scheduleCsv(made: ScheduleResult, text: (ko: string) => string = (ko) => ko): string {
  const r = lapColumns(made);
  const header = r.header.map((c) => {
    const w = headerWord(c);
    return w ? text(w.word) + w.unit : c;
  });
  // 형상 수량을 비운 까닭은 화면 글이라 화면 언어로(53차)
  const body = r.words || r.terms ? r.rows.map((row) => row.map((v, i) => (typeof v === 'string' && (r.words?.includes(i) || r.terms?.cols.includes(i)) ? cellWords(r, i, v).map(([w, screen]) => (screen ? text(w) : w)).join(', ') : v))) : r.rows;
  const rows: (string | number | null)[][] = [header, ...body];
  for (const [name, cells] of lapAside(r)) rows.push([text(name), ...cells.slice(1)]);
  if (r.totals.some((t) => t !== null)) {
    const t: (string | number | null)[] = r.totals.map((x) => x);
    if (t[0] === null || t[0] === undefined) t[0] = text('합계');
    rows.push(t);
  }
  for (const [name, v] of lapTotals(r)) rows.push(r.totals.map((_, i) => (i === 0 ? text(name) : i === r.overlap!.col ? v : null)));
  return toCsv(rows);
}

/** 합계 줄 밑의 줄: 요소끼리 겹친 부피와 한 번만 센 부피(57차). 형상 부피가 첫 열이면 이름을 적을 칸이 없어 두지 않는다 */
export function lapTotals(r: ScheduleResult): [name: string, volume: number][] {
  const o = r.overlap;
  return o?.lap.pairs && o.col && !o.lap.rows ? [[LAP_WORDS[0], o.lap.volume], [LAP_WORDS[1], once(r.totals[o.col]!, o.lap.volume)]] : [];
}

/**
 * 묶은 표에서 겹친 곳을 줄마다 쟀으면(58차) 끝에 「겹친 부피」·「한 번만 센 부피」 열을 붙인 표. 줄에는 그 줄의 요소끼리 겹친 것만 적고, 서로 다른 줄끼리 겹친 것과 어느 줄인지 모르는 것은
 * 합계 위에 따로 한 줄씩(lapAside) 둔다 — 두 열 모두 위의 칸을 더하면 합계다. 형상 부피를 비운 줄은 두 칸도 비운다
 */
export function lapColumns(r: ScheduleResult): ScheduleResult {
  const o = r.overlap;
  const { rows, pairs, unit, volume } = o?.lap ?? {};
  if (!o || !rows || !pairs) return r;
  const more = (v: string | number | null | undefined, lap: number): (number | null)[] => (typeof v === 'number' ? [lap, once(v, lap)] : [null, null]);
  return {
    ...r,
    header: [...r.header, ...LAP_WORDS.map((w) => `${w} (${unit})`)],
    rows: r.rows.map((row, i) => [...row, ...more(row[o.col], rows[i] ?? 0)]),
    totals: [...r.totals, ...more(r.totals[o.col], volume!)],
  };
}
const once = (v: number, lap: number): number => Number((v - lap).toPrecision(9));

/** 어느 줄에도 들지 않은 겹친 부피의 줄들(lapColumns를 거친 표에서): 서로 다른 줄끼리 겹친 것과, 켜의 자리를 몰라 줄을 정하지 못한 것(62차) */
export function lapAside(r: ScheduleResult): [name: string, cells: (number | null)[]][] {
  const { across, loose } = r.overlap?.lap ?? {};
  const line = (name: string, p: OverlapPart | undefined): [string, (number | null)[]][] => (p?.pairs ? [[name, r.header.map((_, i) => (i === r.header.length - 2 ? p.volume : i === r.header.length - 1 ? 0 - p.volume : null))]] : []);
  return [...line('서로 다른 줄끼리 겹친 부피', across), ...line('어느 줄인지 정할 수 없는 겹친 부피', loose)];
}

/** 겹친 곳을 잴 열: 합계가 있는 「형상 부피」 열의 번호. 없으면 −1 */
export function lapColumn(r: ScheduleResult): number {
  const col = r.header.findIndex((c) => headerWord(c)?.word === SHAPE_NAMES.volume);
  return r.totals[col] ? col : -1;
}
