/**
 * 두 판의 표를 견준다(90차, 순수 — DOM 없음): 종류표와 마감표의 어느 줄이 정말 달라졌고 어느 줄은 번호만 밀렸는지. 앞 판의 표는 같은 코드가 앞 판의 모형에서 지은 것이다(revision.ts). 구름을 두르는 것은 drawset.ts.
 *
 * - 종류의 짝은 번호가 아니라 거기 든 요소로 맞춘다: 지금 종류의 요소들이 앞 판에서 가장 많이 들어 있던 종류이고, 그대로인 요소를 먼저 센다. 그래서 창 하나를 더해 W2가 W3이 되어도 같은 종류로 견주고, 번호가 바뀐 것은 따로 말한다
 * - 요소가 모두 그대로인 종류는 내용을 보지 않고 그대로다(번호만 본다). 나머지는 표를 CSV로 적은 칸끼리 견준다. 형상에서 잰 수는 다섯째 자리의 한 눈금까지 같다고 본다
 * - 마감표의 문과 창 번호는 앞 판의 번호를 지금 번호로 바꿔 견준다: 번호만 밀린 것은 달라진 것이 아니다
 * - 일의 양: 표의 칸의 수
 */
import type { ExpressId } from '../contracts';
import type { JoinerySurvey } from './joinery';
import { change, money, sumOf, type Cash } from './money';
import { uiText } from './screen';

export type Csv = readonly (readonly (string | number | null)[])[];
/** 달라진 줄 하나: 표의 칸의 열쇠(없어진 종류나 방이면 없다)와 무엇이 어떻게 */
export interface TableChange {
  key?: string;
  what: string;
  how: string;
}
export interface TableDiff {
  changes: TableChange[];
  /** 번호만 바뀐 종류: 앞 판의 번호와 지금 번호 */
  renamed: [string, string][];
}
/** 견줄 종류들: 요소마다의 번호와, 번호마다의 칸들 */
export interface Kinds {
  of: ReadonlyMap<ExpressId, string>;
  csv: Csv;
  /** 번호가 적힌 칸 */
  col: number;
}

/** 다섯째 자리의 한 눈금 안에서 같은 수인지 */
const alike = (a: string | number | null | undefined, b: typeof a): boolean =>
  (a ?? '') === (b ?? '') || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1.01 * 10 ** (Math.floor(Math.log10(Math.max(Math.abs(a), Math.abs(b)))) - 4));
const show = (v: string | number | null | undefined): string => (v === null || v === undefined || v === '' ? uiText('(없음)') : String(v));

/** 창호표의 종류들을 표의 칸으로 */
export function joineryCsv({ kinds, floors }: JoinerySurvey, k: number): Csv {
  const u = uiText;
  const len = (v: number): number => Number((v / k).toPrecision(6));
  return [
    [u('번호'), u('타입의 이름'), u('폭'), u('높이'), u('여는 방식'), u('개수'), ...floors.map((f) => f.name)],
    ...kinds.map((x) => [x.mark, x.type, len(x.w), len(x.h), [x.operation, ...x.panels].filter(Boolean).join(' · '), x.items.length, ...floors.map((f) => x.items.filter((i) => i.floor?.key === f.key).length || null)]),
  ];
}

/** 두 줄에서 다른 칸들. 칸은 이름으로 맞춘다 */
function cellsApart(head: Csv[number], now: Csv[number], oldHead: Csv[number], was: Csv[number], skip: ReadonlySet<string>): string[] {
  const names = [...new Set([...head, ...oldHead].map(String))].filter((n) => !skip.has(n));
  const at = (h: Csv[number], r: Csv[number], n: string): Csv[number][number] => ((i) => (i < 0 ? null : (r[i] ?? null)))(h.indexOf(n));
  return names.flatMap((n) => ((a, b) => (alike(a, b) ? [] : [`${n}: ${show(b)} → ${show(a)}`]))(at(head, now, n), at(oldHead, was, n)));
}

/** 종류표끼리. changed는 지금 모형에서 달라지거나 더해진 요소들, pairs는 지금 번호에서 앞 판의 번호로 */
export function kindDiff(now: Kinds, was: Kinds, changed: ReadonlyMap<ExpressId, number>, pairs: ReadonlyMap<ExpressId, ExpressId>): TableDiff {
  const out: TableDiff = { changes: [], renamed: [] };
  const group = ({ csv, col }: Kinds): Map<string, Csv[number][]> => {
    const by = new Map<string, Csv[number][]>();
    for (const r of csv.slice(1)) ((m) => by.get(m)?.push(r) ?? by.set(m, [r]))(String(r[col]));
    return by;
  };
  const [a, b] = [group(now), group(was)];
  const size = new Map<string, number>();
  for (const m of was.of.values()) size.set(m, (size.get(m) ?? 0) + 1);
  const items = new Map<string, ExpressId[]>();
  for (const [id, m] of now.of) items.get(m)?.push(id) ?? items.set(m, [id]);
  const used = new Set<string>();
  const [head, oldHead] = [now.csv[0]!, was.csv[0]!];
  const skip = new Set([String(head[now.col]), String(oldHead[was.col])]);
  /** 종류의 이름: 타입의 이름(계단은 제 이름) */
  const named = (h: Csv[number], r: Csv[number] | undefined): string => ((i) => (i < 0 || !r ? '' : String(r[i] ?? '')))(Math.max(h.indexOf(uiText('타입의 이름')), h.indexOf(uiText('이름'))));
  /** 종류마다의 짝: 그대로인 요소가 많은 것부터, 그다음 함께 든 요소가 많은 것부터. 창 하나만 넓혀 새 종류가 되면 그대로인 창들이 앞 판의 종류를 잇는다 */
  const mates = new Map<string, { old: string; met: number }>();
  const votes = [...a.keys()].flatMap((mark) => {
    const by = new Map<string, { mark: string; old: string; met: number; kept: number }>();
    for (const id of items.get(mark) ?? []) {
      const old = was.of.get(pairs.get(id) ?? -1);
      if (old === undefined) continue;
      const one = by.get(old) ?? { mark, old, met: 0, kept: 0 };
      by.set(old, one);
      one.met++;
      if (!changed.has(id)) one.kept++;
    }
    return [...by.values()];
  });
  for (const { mark, old, met } of votes.sort((p, q) => q.kept - p.kept || q.met - p.met || Number(q.mark === q.old) - Number(p.mark === p.old))) if (!mates.has(mark) && !used.has(old)) (mates.set(mark, { old, met }), used.add(old));
  for (const [mark, rows] of a) {
    const own = items.get(mark) ?? [];
    const { old, met } = mates.get(mark) ?? { old: undefined, met: 0 };
    const what = [mark, named(head, rows.at(-1))].filter(Boolean).join(' ');
    if (old === undefined) {
      out.changes.push({ key: mark, what, how: uiText('더해진 것') });
      continue;
    }
    const same = met === own.length && size.get(old) === own.length && !own.some((id) => changed.has(id));
    const before = b.get(old)!;
    const tag = (h: Csv[number], r: Csv[number]): string => [uiText('구분'), uiText('층'), uiText('켜의 차례')].map((n) => ((i) => (i < 0 ? '' : String(r[i] ?? '')))(h.indexOf(n))).join('|');
    const whole = same ? [] : cellsApart(head, rows.at(-1)!, oldHead, before.at(-1)!, skip);
    const most = new Map(before.map((r) => [tag(oldHead, r), r]));
    const parts = same || whole.length ? [] : [
      ...rows.flatMap((r) => ((o) => (o ? cellsApart(head, r, oldHead, o, skip).slice(0, 2) : [`${uiText('더해진 것')}: ${tag(head, r).split('|').filter(Boolean).join(' ')}`]))(most.get(tag(head, r)))),
      ...before.filter((r) => !rows.some((n) => tag(head, n) === tag(oldHead, r))).map((r) => `${uiText('빠진 것')}: ${tag(oldHead, r).split('|').filter(Boolean).join(' ')}`),
    ];
    const how = [...whole, ...parts];
    if (how.length) out.changes.push({ key: mark, what, how: [...how.slice(0, 6), ...(old === mark ? [] : [`${uiText('번호')}: ${old} → ${mark}`])].join(' · ') });
    else if (old !== mark) out.renamed.push([old, mark]);
  }
  for (const [mark, rows] of b) if (!used.has(mark)) out.changes.push({ what: [mark, named(oldHead, rows.at(-1))].filter(Boolean).join(' '), how: uiText('빠진 것') });
  return out;
}

/** 글 속의 앞 판의 번호를 지금 번호로 */
export function remarked(text: string, marks: ReadonlyMap<string, string>): string {
  return text.split(/([^\p{L}\p{N}_-]+)/u).map((w) => marks.get(w) ?? w).join('');
}
/** 앞 판의 번호마다 지금 번호(요소로 맞춘 것) */
export function marksOver(now: ReadonlyMap<ExpressId, string>, was: ReadonlyMap<ExpressId, string>, pairs: ReadonlyMap<ExpressId, ExpressId>): Map<string, string> {
  const votes = new Map<string, Map<string, number>>();
  for (const [id, m] of now) ((o) => o !== undefined && ((v) => v.set(m, (v.get(m) ?? 0) + 1))(votes.get(o) ?? votes.set(o, new Map()).get(o)!))(was.get(pairs.get(id) ?? -1));
  return new Map([...votes].map(([o, v]) => [o, [...v].sort((p, q) => q[1] - p[1])[0]![0]]));
}
/** 넓이의 표끼리(91차): 층마다 한 줄. ids는 CSV에서 층의 줄의 차례대로, 층과 그 칸의 열쇠. mate는 앞 판에서 짝인 층 */
export function floorDiff(now: { csv: Csv; ids: readonly { floor: string; key: string }[] }, was: { csv: Csv; ids: readonly { floor: string; key: string }[] }, mate: (floor: string) => string | undefined): TableDiff {
  const [head, oldHead] = [now.csv[0]!, was.csv[0]!];
  const rows = ({ csv, ids }: typeof now): { floor: string; key: string; r: Csv[number] }[] => csv.slice(1).filter((r) => r[0] === uiText('층')).map((r, i) => ({ ...ids[i]!, r }));
  const [a, b] = [rows(now), rows(was)];
  const met = new Set<string>();
  const changes: TableChange[] = [];
  for (const { floor, key, r } of a) {
    const old = b.find((x) => x.floor === mate(floor));
    if (!old) {
      changes.push({ key, what: key, how: uiText('더해진 것') });
      continue;
    }
    met.add(old.floor);
    const how = cellsApart(head, r, oldHead, old.r, new Set([uiText('비고')]));
    if (how.length) changes.push({ key, what: key, how: how.slice(0, 6).join(' · ') });
  }
  for (const { floor, key } of b) if (!met.has(floor)) changes.push({ what: key, how: uiText('빠진 것') });
  return { changes, renamed: [] };
}
/** 견줄 재료 하나: 재는 것마다의 양과, 적은 금액(99차) */
export interface BillSide {
  key: string;
  name: string;
  amounts: readonly [string, number][];
  cost?: number | undefined;
}
/**
 * 물량 내역서끼리(93차): 재료마다 양이 얼마나 늘고 줄었는지. 번호가 밀린 것은 보지 않는다. 두 판에 같은 장부를 쓰므로 금액의 차는 양의 차다(99차).
 * 더해진 재료와 빠진 재료의 금액까지 줄마다 있어, 적힌 차를 모두 더하면 금액 합계의 차다. 끝에 그 합계를 적는다
 */
export function billDiff(now: readonly BillSide[], was: typeof now, cash?: Cash): TableDiff {
  const old = new Map(was.map((r) => [r.key, r]));
  const more = (v: number): string => `${v > 0 ? '+' : ''}${Number(v.toPrecision(5))}`;
  const changes = now.flatMap((r): TableChange[] => {
    const before = old.get(r.key);
    old.delete(r.key);
    const spent = ((a, b) => (a === undefined && b === undefined ? 0 : sumOf([a ?? 0, 0 - (b ?? 0)])))(r.cost, before?.cost);
    if (!before) return [{ key: r.key, what: r.name, how: [uiText('더해진 것'), ...(spent ? [`${uiText('금액')}: ${change(spent, cash)}`] : [])].join(' · ') }];
    const names = [...new Set([...r.amounts, ...before.amounts].map(([n]) => n))];
    const at = (l: typeof r.amounts, n: string): number => l.find(([x]) => x === n)?.[1] ?? 0;
    const how = names.flatMap((n) => ((a, b) => (alike(a, b) ? [] : [`${n}: ${b} → ${a} (${more(a - b)})`]))(at(r.amounts, n), at(before.amounts, n)));
    // 재지 못하던 것을 재게 되어 금액이 생긴 재료도 여기 든다
    if (spent || (r.cost === undefined) !== (before.cost === undefined)) how.push(`${uiText('금액')}: ${before.cost === undefined ? uiText('(없음)') : money(before.cost, cash)} → ${r.cost === undefined ? uiText('(없음)') : money(r.cost, cash)} (${change(spent, cash)})`);
    return how.length ? [{ key: r.key, what: r.name, how: how.join(' · ') }] : [];
  });
  const gone = [...old.values()].map((r) => ({ what: r.name, how: [uiText('빠진 것'), ...(r.cost ? [`${uiText('금액')}: ${change(0 - r.cost, cash)}`] : [])].join(' · ') }));
  const [a, b] = [now, was].map((l) => sumOf(l.map((r) => r.cost ?? 0))) as [number, number];
  return { changes: [...changes, ...gone, ...(a === b ? [] : [{ what: uiText('금액 합계'), how: `${money(b, cash)} → ${money(a, cash)} (${change(sumOf([a, 0 - b]), cash)})` }])], renamed: [] };
}
/** 마감표끼리: 방마다 한 줄(ids는 CSV에서 방의 줄의 차례대로) */
export function roomDiff(now: { csv: Csv; ids: readonly ExpressId[] }, was: { csv: Csv; ids: readonly ExpressId[] }, pairs: ReadonlyMap<ExpressId, ExpressId>, marks: ReadonlyMap<string, string>): TableDiff {
  const [head, oldHead] = [now.csv[0]!, was.csv[0]!];
  const rows = (t: typeof now): Map<ExpressId, Csv[number]> => new Map(t.csv.slice(1).filter((r) => r[0] === uiText('방')).map((r, i) => [t.ids[i]!, r]));
  const [a, b] = [rows(now), rows(was)];
  const col = [uiText('번호'), uiText('방 이름')].map((n) => head.indexOf(n));
  const what = (r: Csv[number]): string => col.map((i) => r[i]).filter(Boolean).join(' ');
  const changes: TableChange[] = [];
  const met = new Set<ExpressId>();
  const jobs = [uiText('문'), uiText('창'), uiText('비고')].map((n) => oldHead.indexOf(n));
  for (const [id, r] of a) {
    const o = b.get(pairs.get(id) ?? -1);
    if (!o) {
      changes.push({ key: String(id), what: what(r), how: uiText('더해진 것') });
      continue;
    }
    met.add(pairs.get(id)!);
    const how = cellsApart(head, r, oldHead, o.map((v, i) => (typeof v === 'string' && jobs.includes(i) ? remarked(v, marks) : v)), new Set());
    if (how.length) changes.push({ key: String(id), what: what(r), how: how.slice(0, 6).join(' · ') });
  }
  for (const [id, r] of b) if (!met.has(id)) changes.push({ what: what(r), how: uiText('빠진 것') });
  return { changes, renamed: [] };
}
