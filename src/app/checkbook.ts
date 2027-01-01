/**
 * 설계 점검표(97차)의 갈래와, 사용자가 넣은 한계(순수 — DOM 없음). 잰 값은 checkjobs.ts, 표는 checksheet.ts.
 *
 * - 결정(2026-12-26): 법의 이름도 값도 앱이 적지 않는다(계단과 나가는 길의 한계와 같다). 처음에는 한계가 하나도 없고, 그때는 잰 값만 적는다
 * - 한계 하나는 갈래 · 방의 이름에 든 글(여럿이면 쉼표로) · 값이다. 글이 비었으면 모든 방의 것이다. 한 방에 이름으로 고른 한계가 있으면 모든 방의 것은 쓰지 않는다. 이름으로 고른 것이 여럿이면 가장 까다로운 것이다
 * - 잰 값은 구간일 수 있다: 창의 유리 비율이 적혀 있지 않은 것처럼 어디까지인지만 아는 값이다. 구간이 모두 한계 안이면 맞고, 모두 밖이면 넘은 것이고, 걸치면 견줄 수 없는 것이다. 짐작해서 한쪽으로 몰지 않는다
 */
import { safeLocalStorage } from './theme';

/** 갈래마다의 이름(사전의 열쇠), 값의 꼴(비 · 치수 · 거리 · 개수), 한계보다 크면 넘은 것인지, 계단이나 층의 것인지. 나가는 길의 것(98차)은 한계를 넣었을 때만 층의 표에 적는다(late): 잰 값은 나가는 길의 표에 있다 */
export const CHECKS = {
  light: { name: '창 넓이의 비', form: 'ratio' },
  glass: { name: '유리 넓이의 비', form: 'ratio' },
  air: { name: '열리는 넓이의 비', form: 'ratio' },
  low: { name: '반자 높이(가장 낮은 데)', form: 'size' },
  mean: { name: '반자 높이(평균)', form: 'size' },
  beam: { name: '보 아래 높이', form: 'size' },
  door: { name: '방의 문 폭', form: 'size' },
  wide: { name: '방의 폭(가장 좁은 데)', form: 'size' },
  long: { name: '나가는 거리', form: 'far', most: true },
  way: { name: '나가는 길의 문 폭', form: 'size', late: true },
  ways: { name: '갈라져 나가는 길의 수', form: 'count', late: true },
  alone: { name: '함께 가는 거리', form: 'far', most: true, late: true },
  dead: { name: '막다른 거리', form: 'far', most: true, late: true },
  pass: { name: '나가며 지나는 방의 수', form: 'count', most: true, late: true },
  out: { name: '밖까지의 거리', form: 'far', most: true, late: true },
  apart: { name: '두 나가는 데의 사이(대각선의 비)', form: 'ratio', on: 'floor', late: true },
  rise: { name: '계단의 단 높이', form: 'size', most: true, on: 'stair' },
  going: { name: '계단의 단 너비', form: 'size', on: 'stair' },
  tread: { name: '계단의 폭', form: 'size', on: 'stair' },
  head: { name: '계단의 머리 위 높이', form: 'size', on: 'stair' },
} as const satisfies Record<string, { name: string; form: 'ratio' | 'size' | 'far' | 'count'; most?: true; on?: 'stair' | 'floor'; late?: true }>;
export type CheckKind = keyof typeof CHECKS;
export const KINDS = Object.keys(CHECKS) as CheckKind[];
export const mostOf = (kind: CheckKind): boolean => 'most' in CHECKS[kind];
/** 무엇을 점검하는 갈래인지: 방 · 계단 · 층 */
export type CheckOn = 'room' | 'stair' | 'floor';
export const onWhat = (kind: CheckKind): CheckOn => ((c) => ('on' in c ? c.on : 'room'))(CHECKS[kind]);
export const isLate = (kind: CheckKind): boolean => 'late' in CHECKS[kind];

/** 한계 하나. limit는 비(0.1 = 10%)나 m */
export interface CheckRule {
  kind: CheckKind;
  names: string;
  limit: number;
}
/** 사용자가 넣은 것. through는 창이 그리로 났을 때 밖으로 볼 방의 이름에 든 글(발코니) */
export interface CheckSet {
  rules: CheckRule[];
  through?: string;
}
const KEY = 'opencad-ifc.checks';
/** 형상의 반올림: 치수(m)와 비 */
const SLACK = { size: 5e-4, far: 5e-4, ratio: 1e-6, count: 1e-6 } as const;

/** 읽은 것에서. 모르는 갈래와 0 이하의 값은 뺀다 */
export function checkSetOf(x: unknown): CheckSet {
  const f = (x ?? {}) as Partial<Record<keyof CheckSet, unknown>>;
  const rules = (Array.isArray(f.rules) ? f.rules : []).flatMap((r: Partial<Record<keyof CheckRule, unknown>> | null): CheckRule[] => (r && typeof r.kind === 'string' && Object.hasOwn(CHECKS, r.kind) && typeof r.limit === 'number' && Number.isFinite(r.limit) && r.limit > 0 ? [{ kind: r.kind as CheckKind, names: typeof r.names === 'string' ? r.names.trim() : '', limit: r.limit }] : []));
  return { rules, ...(typeof f.through === 'string' && f.through.trim() ? { through: f.through.trim() } : {}) };
}
export function readChecks(): CheckSet {
  try {
    return checkSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return { rules: [] };
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepChecks(set: CheckSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(set));
    return !!to;
  } catch {
    return false;
  }
}

export const plain = (s: string): string => s.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
/** 적은 글을 낱말로: 쉼표 · 가운뎃점 · 빗금 · 줄바꿈에서 나눈다 */
export const wordsOf = (names: string): string[] => names.normalize('NFKC').split(/[,;/\n\u00b7\u3001\u30fb]/).map(plain).filter(Boolean);
/** 이름에 그 글이 들었는지. 글이 비었으면 아니다 */
export const namedIn = (names: string | undefined, title: string): boolean => ((own) => wordsOf(names ?? '').some((w) => own.includes(w)))(plain(title));

/** 이 이름의 방(계단)에 댈 한계. 없으면 undefined */
export function limitOf(rules: readonly CheckRule[], kind: CheckKind, title: string): number | undefined {
  const own = rules.filter((r) => r.kind === kind);
  const named = own.filter((r) => wordsOf(r.names).length && namedIn(r.names, title));
  const list = (named.length ? named : own.filter((r) => !wordsOf(r.names).length)).map((r) => r.limit);
  return list.length ? list.reduce((a, b) => (mostOf(kind) ? Math.min(a, b) : Math.max(a, b))) : undefined;
}
/** 잰 값: 가장 작을 때와 클 때 */
export type Range = readonly [lo: number, hi: number];
export type Verdict = 'over' | 'unsure' | 'fine';
export function judge(kind: CheckKind, [lo, hi]: Range, limit: number): Verdict {
  const slack = SLACK[CHECKS[kind].form];
  const [worst, best] = mostOf(kind) ? [limit - hi, limit - lo] : [lo - limit, hi - limit];
  return worst >= -slack ? 'fine' : best < -slack ? 'over' : 'unsure';
}
/** 한계까지의 여유(모자라면 음수). 구간이면 나쁜 쪽 */
export const marginOf = (kind: CheckKind, [lo, hi]: Range, limit: number): number => (mostOf(kind) ? limit - hi : lo - limit);
