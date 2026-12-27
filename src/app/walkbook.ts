/**
 * 나가는 길(96차)에 사용자가 넣은 것을 기억한다(순수 — DOM 없음): 벽에서 띄우는 거리, 한 길로 보는 폭(98차), 가구를 피할지, 한계 값 셋, 그리고 어느 문과 계단으로 나가는지. 셈은 walkjobs.ts.
 *
 * - 거리와 한계는 이 브라우저에 하나다(계단의 한계와 같다 — stairlimits.ts). 결정(2026-12-26): 법의 이름도 값도 앱이 적지 않는다. 처음에는 모두 비어 있고, 빈칸은 견주지 않는다. 띄우는 거리가 비었으면 벽을 스치는 길이다
 * - 켜고 끈 문과 계단은 파일마다다(방의 묶음과 같다 — areagroups.ts): IfcProject의 GlobalId로 파일을, 요소의 GlobalId로 문을 안다. 어느 하나라도 없거나 겹친 파일의 것이면 창을 닫을 때까지만 남는다
 */
import type { ExpressId } from '../contracts';
import type { CutHost } from './cutjobs';
import type { ModelClient } from './client';
import { fileOf, ownId } from './plancut';
import { projectOf } from './seats';
import { safeLocalStorage } from './theme';
import type { WalkAsk, WalkRoom } from './walkjobs';

const KEY = 'opencad-ifc.walkways';
const EXITS = 'opencad-ifc.exits';
/** 두는 파일의 수(맞춘 자리와 같다) */
const MOST = 200;
export const WALK_LIMITS = ['long', 'door', 'neck'] as const;
export type WalkLimit = (typeof WALK_LIMITS)[number];
/** 띄우는 거리(off)와 한 길로 보는 폭(lane — 98차, walkforks.ts)과 한계들(m), 가구를 피할지 */
export type WalkSet = Partial<Record<WalkLimit | 'off' | 'lane', number>> & { furniture?: true };

/** 읽은 것에서. 0보다 큰 수만 */
export function walkSetOf(x: unknown): WalkSet {
  const f = (x ?? {}) as Record<string, unknown>;
  return { ...Object.fromEntries(['off', 'lane', ...WALK_LIMITS].flatMap((k) => (typeof f[k] === 'number' && Number.isFinite(f[k]) && f[k] > 0 ? [[k, f[k]]] : []))), ...(f.furniture === true ? { furniture: true as const } : {}) };
}
const parsed = (key: string): unknown => {
  try {
    return JSON.parse(safeLocalStorage()?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
/** 기억한다. 하지 못했으면 false */
function keep(key: string, value: unknown): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(key, JSON.stringify(value));
    return !!to;
  } catch {
    return false;
  }
}
export const readWalk = (): WalkSet => walkSetOf(parsed(KEY));
export const keepWalk = (of: WalkSet): boolean => keep(KEY, of);

type Store = [project: string, exits: [guid: string, on: boolean][]][];
const stored = (at: string): Store => ((x) => (Array.isArray(x) ? x.filter((e): e is Store[number] => Array.isArray(e) && typeof e[0] === 'string' && Array.isArray(e[1]) && e[1].every((k: unknown) => Array.isArray(k) && typeof k[0] === 'string' && typeof k[1] === 'boolean')) : []))(parsed(at));

/** 이 파일에서 켜고 끈 문과 계단 */
export class ExitBook {
  readonly picked = new Map<ExpressId, boolean>();
  private constructor(
    private readonly project: string,
    private readonly guids: ReadonlyMap<ExpressId, string>,
    private readonly at: string,
  ) {
    const kept = new Map(stored(at).find(([p]) => p === project && p)?.[1] ?? []);
    for (const [id, g] of guids) if (g && kept.has(g)) this.picked.set(id, kept.get(g)!);
  }
  /** ids는 켜고 끌 수 있는 문과 계단들. at은 적어 두는 데(116차 — 바퀴로 들어가는 문과 엘리베이터는 따로다) */
  static async open({ client, index }: Pick<CutHost, 'client' | 'index'>, ids: readonly ExpressId[], at = EXITS): Promise<ExitBook> {
    const { guids } = client as Partial<Pick<ModelClient, 'guids'>>;
    const own = ids.filter((id) => !fileOf(id));
    if (!guids) return new ExitBook('', new Map(), at);
    const ask = (list: Uint32Array): Promise<string[]> => guids.call(client, list);
    const [project, got] = await Promise.all([projectOf(index, ask), ask(Uint32Array.from(own, ownId)).catch(() => [])]);
    return new ExitBook(project, new Map(own.map((id, i) => [id, got[i] ?? ''])), at);
  }
  /** 켜거나 끄고, undefined면 파일에서 안 대로 되돌린다. 간직하지 못했으면 false */
  set(id: ExpressId, on: boolean | undefined): boolean {
    on === undefined ? this.picked.delete(id) : this.picked.set(id, on);
    const guid = this.guids.get(id);
    if (!this.project || !guid) return false;
    const mine = [...this.guids].flatMap(([k, g]): [string, boolean][] => ((v) => (g && v !== undefined ? [[g, v]] : []))(this.picked.get(k)));
    const known = new Set(this.guids.values());
    const all = stored(this.at);
    // 지금 파일에 없는 문(다른 판의 것)에 적어 둔 것은 그대로 둔다
    const old = (all.find(([p]) => p === this.project)?.[1] ?? []).filter(([g]) => !known.has(g));
    return keep(this.at, [...all.filter(([p]) => p !== this.project), ...(mine.length || old.length ? [[this.project, [...old, ...mine]]] : [])].slice(-MOST));
  }
}
export const askOf = (set: WalkSet, book: Pick<ExitBook, 'picked'>): WalkAsk => ({ off: set.off ?? 0, ...(set.lane === undefined ? {} : { lane: set.lane }), furniture: !!set.furniture, picked: new Map(book.picked) });

/** 형상의 반올림(m) */
const SLACK = 5e-4;
/** 방의 길이 벗어난 한계들. 길이 없는 방은 한계와 상관없이 따로 적는다 */
export function overOf({ first }: WalkRoom, set: WalkSet): WalkLimit[] {
  if (!first) return [];
  const door = first.doors.reduce((m, d) => Math.min(m, d.w), Infinity);
  return [
    ...(set.long !== undefined && first.long > set.long + SLACK ? ['long' as const] : []),
    ...(set.door !== undefined && door < set.door - SLACK ? ['door' as const] : []),
    ...(set.neck !== undefined && first.neck && first.neck.w < set.neck - SLACK ? ['neck' as const] : []),
  ];
}
