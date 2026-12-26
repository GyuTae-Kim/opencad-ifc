/**
 * 벽 나눔도(109차)에 사용자가 넣은 값(순수 — DOM 없음): 블록의 크기 · 줄눈 · 쌓는 법, 스터드의 간격과 보드의 크기와 겹수, 벽 종류마다 무엇으로 나누는지. 놓는 셈은 coursegauge.ts, 넣는 칸은 coursedlg.ts.
 *
 * - 앱은 제품의 치수를 지어내지 않는다: 처음에는 모두 비었고, 비었으면 그 갈래의 벽을 나누지 않는다. 어느 규격에 맞는지도 말하지 않는다
 * - 벽 종류는 벽 종류표와 같은 이름과 켜로 안다. 고르지 않은 종류는 재료와 타입의 이름에 든 낱말로 고르고(GUESS), 그렇게 골랐다고 말한다
 * - 길이는 m로 들고 칸에는 파일의 길이 단위로 적는다. 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 파일에는 적지 않는다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.wallcourses';
export type CourseUse = 'block' | 'board' | 'none';
/** 쌓는 법: 반 장씩 엇갈림 · 삼분의 일 · 통줄눈 */
export type Bond = 'half' | 'third' | 'stack';
/** 길이를 넣는 칸들(m)과 넣을 수 있는 가장 작은 값 */
export const SIZES = {
  /** 블록의 길이 · 높이 · 줄눈 · 인방의 높이 · 인방이 한쪽 벽에 물리는 길이 */
  bw: 0.05, bh: 0.02, joint: 0, lintel: 0, bear: 0,
  /** 스터드의 간격 · 폭 · 위아래 러너의 두께, 보드의 짧은 쪽 · 긴 쪽 */
  gap: 0.1, stud: 0.01, plate: 0, pw: 0.1, ph: 0.1,
  /** 보드를 천장보다 더 올려 붙이는 높이(110차) */
  rise: 0,
  /** 이보다 좁은 조각을 세어 말한다 */
  least: 0,
} as const;
export type SizeKey = keyof typeof SIZES;
export const SIZE_MOST = 20;
export type CourseSet = Partial<Record<SizeKey, number>> & {
  bond?: Exclude<Bond, 'half'>;
  /** 오른쪽 끝에서 시작 */
  right?: true;
  /** 보드를 눕혀 붙임, 두 면 가운데 한 면만, 겹수 */
  lie?: true;
  single?: true;
  plies?: 2 | 3;
  /** 보드를 천장 높이까지만 붙임(110차) */
  ceil?: true;
  /** 좁은 조각(least)이 남는 벽은 덜 남는 자리에서 시작(110차 — courseseek.ts) */
  seek?: true;
  /** 더 살 몫(%) */
  more?: number;
  /** 벽 종류(이름과 켜)마다 고른 것 */
  kinds?: Record<string, CourseUse>;
};
export interface BlockAsk {
  w: number;
  h: number;
  joint: number;
  bond: Bond;
  lintel: number;
  bear: number;
}
export interface BoardAsk {
  gap: number;
  stud: number;
  plate: number;
  w: number;
  h: number;
  lie: boolean;
  sides: 1 | 2;
  plies: number;
}
/** 블록을 놓을 수 있을 만큼 넣었는지 */
export const blockOf = ({ bw, bh, joint = 0, bond, lintel = 0, bear = 0 }: CourseSet): BlockAsk | null => (bw && bh ? { w: bw, h: bh, joint, bond: bond ?? 'half', lintel, bear } : null);
/** 스터드와 보드를 놓을 수 있을 만큼 넣었는지. 보드의 크기는 두 쪽을 가리지 않는다 */
export const boardOf = ({ gap, stud, plate = 0, pw, ph, lie, single, plies }: CourseSet): BoardAsk | null => (gap && stud && pw && ph ? { gap, stud, plate, w: Math.min(pw, ph), h: Math.max(pw, ph), lie: !!lie, sides: single ? 1 : 2, plies: plies ?? 1 } : null);

const GUESS: readonly (readonly [RegExp, CourseUse])[] = [
  [/스터드|석고|경량\s*철골|건식|\bstuds?\b|gypsum|plasterboard|dry\s*wall|gipskarton|gipsplatte|trockenbau|石膏|軽鉄|轻钢|輕鋼/i, 'board'],
  [/블록|벽돌|조적|\bbricks?\b|\bblocks?\b|blockwork|masonry|\bcmu\b|\balc\b|\baac\b|mauerwerk|ziegel|kalksandstein|porenbeton|ブロック|れんが|レンガ|煉瓦|砌块|砌塊|砖|磚/i, 'block'],
];
/** 재료의 이름이 블록이나 벽돌인지(110차 — 켜 가운데 블록 켜를 찾는다) */
export const isBlock = (word: string): boolean => GUESS[1]![0].test(word.normalize('NFKC'));
/** 재료와 타입의 이름에서 짐작한 것 */
export const guessed = (words: readonly string[]): CourseUse => GUESS.find(([r]) => words.some((w) => r.test(w.normalize('NFKC'))))?.[1] ?? 'none';

const USES: readonly string[] = ['block', 'board', 'none'];
export const sizeOk = (key: SizeKey, v: number): boolean => v >= SIZES[key] - 1e-9 && v <= SIZE_MOST;
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function courseSetOf(x: unknown): CourseSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const kinds = Object.fromEntries(Object.entries(f.kinds && typeof f.kinds === 'object' ? f.kinds : {}).filter((e): e is [string, CourseUse] => USES.includes(e[1] as string)));
  return {
    ...Object.fromEntries((Object.keys(SIZES) as SizeKey[]).flatMap((k) => ((v) => (real(v) && sizeOk(k, v) && v > 0 ? [[k, v]] : []))(f[k]))),
    ...(f.bond === 'third' || f.bond === 'stack' ? { bond: f.bond } : {}),
    ...(f.right === true ? { right: true as const } : {}),
    ...(f.lie === true ? { lie: true as const } : {}),
    ...(f.single === true ? { single: true as const } : {}),
    ...(f.plies === 2 || f.plies === 3 ? { plies: f.plies } : {}),
    ...(f.ceil === true ? { ceil: true as const } : {}),
    ...(f.seek === true ? { seek: true as const } : {}),
    ...(real(f.more) && f.more > 0 && f.more <= 100 ? { more: f.more } : {}),
    ...(Object.keys(kinds).length ? { kinds } : {}),
  };
}
export function readCourses(): CourseSet {
  try {
    return courseSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepCourses(of: CourseSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
