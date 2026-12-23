/**
 * 저장하는 CSV에 적는 「찾은 조건」(45차부터 clashpast.ts에 있던 것을 49차에 나눴다 — 저장할 때는 견주는 기능을 받지 않아도 되게). 읽기는 pastcsv.ts.
 */
import type { ClassPick, ClashResult, FilePick } from './clash';

/** 무엇을 견줬는지: 겹친 곳·가까운 곳·관통 자리·구멍 요청이 함께 적는 것 */
export interface Scope {
  files: string[];
  /** 견준 파일: 두 파일이면 files의 차례 */
  pick: FilePick;
  classes: readonly [string, string];
  /** 저장할 때의 목록: 고른 꼴(없으면 모두) */
  only: string | null;
  /** 파일마다 옮긴 만큼(글 속의 수들) */
  moved: (number[] | null)[];
}
export interface Terms extends Scope {
  /** 2는 거리의 규칙이 여럿인 것(46차) — 1만 아는 앱이 첫 규칙만 보지 않게 */
  'opencad-ifc': 1 | 2;
  find: 'overlap' | 'gap';
  /** 최소 깊이나 떨어진 거리(mm) */
  mm: number;
  /** mm·classes와 함께 찾은 다른 거리의 규칙들 */
  more?: { classes: readonly [string, string]; mm: number }[];
  /** 당연한 짝도 담았는지, 살핀 짝을 뺐는지 */
  usual: boolean;
  unseen: boolean;
  /**
   * 판이 얇은 속 빈 덕트를 어디까지 찾는 앱이 적었는지: 부재의 두 면을 다 지난 것만(49차)이면 true, 끝만 들거나 설비끼리 겹친 것까지(51차)면 2,
   * 속 빈 설비의 깊이를 모두 속이 찬 것으로 보고 재고 가까운 곳에서도 겹친 것으로 세면(52차) 3. 2까지는 가까운 곳에 적지 않았다
   */
  shell?: true | 2 | 3;
}
/** 관통 자리와 구멍 요청(49차) */
export interface PassTerms extends Scope {
  'opencad-ifc': 1;
  find: 'pass' | 'ask';
  /** 구멍의 여유(mm): 「여유 모자람」으로 거른 것을 알아본다 */
  spare: number;
  /** 묶은 거리(mm — 50차). 묶지 않았으면 없다 */
  join?: number;
}

export const mmOf = (m: number): number => Number((m * 1000).toFixed(3));

interface Found {
  files: readonly { k: number; name: string; moved?: string }[];
  ask: { files: FilePick; classes: readonly [ClassPick, ClassPick] };
}
const pickOf = (r: Found): FilePick => {
  const { files: pick } = r.ask;
  const at = (k: number): number => r.files.findIndex((f) => f.k === k);
  return typeof pick === 'string' ? pick : [at(pick[0]), at(pick[1])];
};
const movedOf = (r: Found): Scope['moved'] => r.files.map((f) => f.moved?.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? null);

export function termsOf(r: ClashResult, { only, usual, unseen }: Pick<Terms, 'only' | 'usual' | 'unseen'>): Terms {
  const more = r.rules.slice(1).map(({ classes, gap }) => ({ classes, mm: mmOf(gap) }));
  return {
    'opencad-ifc': more.length ? 2 : 1,
    find: r.ask.gap ? 'gap' : 'overlap',
    mm: mmOf(r.ask.gap ?? r.ask.least),
    files: r.files.map((f) => f.name),
    pick: pickOf(r),
    classes: r.ask.classes,
    ...(more.length ? { more } : {}),
    only,
    usual,
    unseen,
    shell: 3,
    moved: movedOf(r),
  };
}
export const passTerms = (r: Found, find: PassTerms['find'], only: string | null, spare: number, join: number | null = null): PassTerms => ({ 'opencad-ifc': 1, find, spare: mmOf(spare), ...(join === null ? {} : { join: mmOf(join) }), files: r.files.map((f) => f.name), pick: pickOf(r), classes: r.ask.classes, only, moved: movedOf(r) });
