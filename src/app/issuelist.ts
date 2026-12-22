/**
 * 이슈 목록의 셈(39차, 순수 — DOM 없음): 거르기·찾기·차례, 기한이 지났는지, 목록 CSV. 화면은 bcfview.ts.
 *
 * - 날짜: 시간대가 없는 3.0 날짜는 UTC다(3.0 문서). 기한은 이 기기 시간대의 날로 보고, 그날이 다 지난 뒤부터 「기한 지남」이다(기한 날 당일은 아니다)
 * - 다 끝난 상태(닫힘·해결…)의 이슈는 기한이 지나도 알리지 않는다. 상태 이름은 파일마다 자유로워 흔한 말만 알고, 모르는 말은 끝나지 않은 것으로 본다
 * - 우선순위도 자유로운 글이라 흔한 말만 급한 차례를 알고, 모르는 말(「P1」·「2」 등)은 그 뒤에 글자 차례로, 비운 것은 맨 끝에 둔다
 */
import type { BcfTopic } from './bcf';
import { toCsv } from './csv';

export type IssueSort = 'file' | 'created' | 'due' | 'priority';

export interface IssueFilter {
  /** 상태·담당: null은 모두, 빈 글은 적지 않은 것 */
  status: string | null;
  who: string | null;
  text: string;
  sort: IssueSort;
}

export const noFilter = (): IssueFilter => ({ status: null, who: null, text: '', sort: 'file' });

/** 날짜 글 → 시각. 읽지 못하면 null */
export function timeOf(text: string, version: string): Date | null {
  const d = new Date(version === '3.0' && /T[\d:.]+$/.test(text) ? `${text}Z` : text);
  return Number.isNaN(d.getTime()) ? null : d;
}

const two = (n: number): string => String(n).padStart(2, '0');

/** 날짜 글 → 이 기기 시간대의 날(YYYY-MM-DD). 읽지 못하면 빈 글 */
export function dayOf(text: string, version: string): string {
  const d = text ? timeOf(text, version) : null;
  return d ? `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}` : '';
}

const DONE = /^(closed?|done|resolved|completed?|finished|fixed|solved|verified|approved|cancell?ed|rejected|종료|종결|완료|닫힘|해결|처리 ?완료|취소|반려|geschlossen|erledigt|gelöst|abgeschlossen|完了|終了|解決済み?|クローズ|已?关闭|已?完成|已?解决|已?取消)$/i;

/** 기한이 지났는데 끝나지 않은 이슈 */
export function overdue(t: Pick<BcfTopic, 'due' | 'status'>, version: string, now = new Date()): boolean {
  const d = t.due && !DONE.test(t.status) ? timeOf(t.due, version) : null;
  return !!d && new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) <= now;
}

const URGENCY = [
  /^(blocker|critical|urgent|immediate|very high|highest|긴급|매우 높음|최상|kritisch|dringend|sehr hoch|緊急|至急|紧急)$/i,
  /^(high|major|important|높음|상|중요|hoch|wichtig|高|重要)$/i,
  /^(normal|medium|moderate|보통|중간|중|mittel|中|普通|通常|一般)$/i,
  /^(low|minor|낮음|하|niedrig|gering|低)$/i,
  /^(very low|lowest|trivial|매우 낮음|최하|sehr niedrig|最低)$/i,
];

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function byPriority(a: string, b: string): number {
  const rank = (p: string): number => {
    const i = URGENCY.findIndex((r) => r.test(p));
    return i >= 0 ? i : p ? URGENCY.length : URGENCY.length + 1;
  };
  return rank(a) - rank(b) || natural.compare(a, b);
}

const plain = (s: string): string => s.normalize('NFC').toLowerCase();

/** 거르고 차례를 바꾼 목록. 글은 빈칸으로 나눈 낱말이 모두 든 이슈만(제목·설명·댓글·사람·이름표…). hay는 찾을 글을 외워 두는 곳 */
export function arrange(topics: readonly BcfTopic[], version: string, f: IssueFilter, hay = new WeakMap<BcfTopic, string>()): BcfTopic[] {
  const words = plain(f.text).split(/\s+/).filter(Boolean);
  const textOf = (t: BcfTopic): string => {
    let s = hay.get(t);
    if (s === undefined) {
      s = plain([t.title, t.description, t.type, t.status, t.priority, t.stage, t.assignedTo, t.author, t.guid, ...t.labels, ...t.comments.flatMap((c) => [c.author, c.text])].join('\n'));
      hay.set(t, s);
    }
    return s;
  };
  const out = topics.filter((t) => (f.status === null || t.status === f.status) && (f.who === null || t.assignedTo === f.who) && words.every((w) => textOf(t).includes(w)));
  if (f.sort === 'priority') return out.sort((a, b) => byPriority(a.priority, b.priority));
  if (f.sort === 'file') return out;
  const [field, sign] = f.sort === 'due' ? (['due', 1] as const) : (['created', -1] as const);
  // 날짜가 없거나 읽지 못하면 맨 끝
  const at = new Map(out.map((t) => [t, timeOf(t[field], version)?.getTime() ?? null]));
  return out.sort((a, b) => {
    const [x, y] = [at.get(a)!, at.get(b)!];
    return x === null || y === null ? Number(x === null) - Number(y === null) : (x - y) * sign;
  });
}

/** 목록 → CSV(일람표 CSV와 같은 규칙 — csv.ts). text: 화면 글을 화면 언어로. 날짜는 이 기기 시간대의 YYYY-MM-DD HH:MM */
export function issueCsv(topics: readonly BcfTopic[], version: string, text: (ko: string) => string, now = new Date()): string {
  const time = (s: string): string => {
    const d = s ? timeOf(s, version) : null;
    return d ? `${dayOf(s, version)} ${two(d.getHours())}:${two(d.getMinutes())}` : s;
  };
  const header = ['제목', '상태', '종류', '우선순위', '단계', '담당', '기한', '기한 지남', '이름표', '만든 사람', '만든 날짜', '고친 사람', '고친 날짜', '설명', '댓글 수', 'GUID'];
  const rows = topics.map((t) => [
    t.title,
    t.status,
    t.type,
    t.priority,
    t.stage,
    t.assignedTo,
    dayOf(t.due, version) || t.due,
    overdue(t, version, now) ? text('기한 지남') : '',
    t.labels.join(', '),
    t.author,
    time(t.created),
    t.modifiedBy,
    time(t.modified),
    t.description,
    t.comments.length,
    t.guid,
  ]);
  return toCsv([header.map((c) => (c === 'GUID' ? c : text(c))), ...rows]);
}
