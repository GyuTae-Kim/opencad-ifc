/**
 * 나가는 길(96차)에 사용자가 넣은 것을 기억한다(순수 — DOM 없음): 벽에서 띄우는 거리, 한 길로 보는 폭(98차), 가구를 피할지, 한계 값 다섯, 방마다의 사람 수를 셈하는 표와 한 사람에 드는 문의 폭(119차), 그리고 어느 문과 계단으로 나가는지. 셈은 walkjobs.ts.
 *
 * - 거리와 한계는 이 브라우저에 하나다(계단의 한계와 같다 — stairlimits.ts). 결정(2026-12-26): 법의 이름도 값도 앱이 적지 않는다. 처음에는 모두 비어 있고, 빈칸은 견주지 않는다. 띄우는 거리가 비었으면 벽을 스치는 길이다
 * - 사람 수(119차): 한 줄에 방의 이름이나 번호, 한 사람의 바닥 넓이(m²), 또는 사람 수다. 이름이 꼭 같은 것, 가장 긴 낱말, 「*」의 차례로 고르고, 같은 정도로 맞는 줄이 둘이면 사람이 많은 쪽이다. 넓이로 셈한 수는 올린다. 앱은 쓰임에서 짐작하지 않는다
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
export const WALK_LIMITS = ['long', 'alone', 'dead', 'door', 'neck'] as const;
export type WalkLimit = (typeof WALK_LIMITS)[number];
/** 띄우는 거리(off)와 한 길로 보는 폭(lane — 98차, walkforks.ts)과 한계들(m), 가구를 피할지 */
export type WalkSet = Partial<Record<WalkLimit | 'off' | 'lane' | 'each', number>> & { furniture?: true; people?: WalkPeople[] };
/** 방의 사람 수를 셈하는 줄: 한 사람의 바닥 넓이(m²)나 사람 수 */
export interface WalkPeople {
  name: string;
  per?: number;
  count?: number;
}
export type PeopleLack = 'cells' | 'number' | 'both' | 'twice';
const plain = (s: string): string => s.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
const COUNT = /^\d{1,6}$/;
const PER = /^\d{1,4}([.,]\d{1,3})?$/;
/** 넣은 표를 읽는다. 읽지 못한 줄이 있으면 그 줄(1부터)과 까닭 */
export function peopleRows(text: string): WalkPeople[] | { line: number; why: PeopleLack } {
  const out: WalkPeople[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const line = i + 1;
    const [name, per = '', count = '', ...more] = raw.split(/[\t|]/).map((c) => c.trim());
    if (!name || (!per && !count) || more.some(Boolean)) return { line, why: 'cells' };
    if (per && count) return { line, why: 'both' };
    if (per ? !PER.test(per) || !(Number(per.replace(',', '.')) > 0) : !COUNT.test(count)) return { line, why: 'number' };
    if (out.some((x) => plain(x.name) === plain(name))) return { line, why: 'twice' };
    out.push(per ? { name, per: Number(per.replace(',', '.')) } : { name, count: Number(count) });
  }
  return out;
}
export const peopleText = (rows: readonly WalkPeople[] | undefined): string => (rows ?? []).map((r) => (r.per === undefined ? `${r.name} | | ${r.count}` : `${r.name} | ${r.per}`)).join('\n');
/** 방의 사람 수. 맞는 줄이 없으면 undefined */
export function peopleIn(rows: readonly WalkPeople[] | undefined, { number, name }: { number: string; name: string }, area: number): number | undefined {
  const own = [number, name, [number, name].filter(Boolean).join(' ')].map(plain).filter(Boolean);
  let best: { rank: number; n: number } | undefined;
  for (const { name: word, per, count } of rows ?? []) {
    const w = plain(word);
    const rank = own.includes(w) ? 1e6 : w === '*' ? 0 : own.some((s) => s.includes(w)) ? w.length : -1;
    const n = count ?? Math.ceil(area / per! - 1e-6);
    if (rank >= 0 && (!best || rank > best.rank || (rank === best.rank && n > best.n))) best = { rank, n };
  }
  return best?.n;
}

/** 읽은 것에서. 0보다 큰 수만 */
export function walkSetOf(x: unknown): WalkSet {
  const f = (x ?? {}) as Record<string, unknown>;
  const people = (Array.isArray(f.people) ? f.people : []).flatMap((r: unknown): WalkPeople[] => {
    const { name, per, count } = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    if (typeof name !== 'string' || !name.trim()) return [];
    return typeof per === 'number' && per > 0 && per < 1e4 ? [{ name: name.trim(), per }] : typeof count === 'number' && Number.isInteger(count) && count >= 0 && count < 1e6 ? [{ name: name.trim(), count }] : [];
  });
  return { ...(people.length ? { people } : {}), ...Object.fromEntries(['off', 'lane', 'each', ...WALK_LIMITS].flatMap((k) => (typeof f[k] === 'number' && Number.isFinite(f[k]) && f[k] > 0 ? [[k, f[k]]] : []))), ...(f.furniture === true ? { furniture: true as const } : {}) };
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

type Store<V> = [project: string, exits: [guid: string, on: V][]][];
const stored = <V>(at: string, as: 'boolean' | 'string'): Store<V> => ((x) => (Array.isArray(x) ? x.filter((e): e is Store<V>[number] => Array.isArray(e) && typeof e[0] === 'string' && Array.isArray(e[1]) && e[1].every((k: unknown) => Array.isArray(k) && typeof k[0] === 'string' && typeof k[1] === as)) : []))(parsed(at));

/** 이 파일에서 켜고 끈 문과 계단. 글을 적어 두는 것도 된다(126차 — 덕트마다 바꿔 볼 크기) */
export class ExitBook<V extends boolean | string = boolean> {
  readonly picked = new Map<ExpressId, V>();
  private constructor(
    private readonly project: string,
    private readonly guids: ReadonlyMap<ExpressId, string>,
    private readonly at: string,
    private readonly as: 'boolean' | 'string',
  ) {
    const kept = new Map(stored<V>(at, as).find(([p]) => p === project && p)?.[1] ?? []);
    for (const [id, g] of guids) if (g && kept.has(g)) this.picked.set(id, kept.get(g)!);
  }
  /** ids는 켜고 끌 수 있는 문과 계단들. at은 적어 두는 데(116차 — 바퀴로 들어가는 문과 엘리베이터는 따로다) */
  static async open<V extends boolean | string = boolean>({ client, index }: Pick<CutHost, 'client' | 'index'>, ids: readonly ExpressId[], at = EXITS, as: 'boolean' | 'string' = 'boolean'): Promise<ExitBook<V>> {
    const { guids } = client as Partial<Pick<ModelClient, 'guids'>>;
    const own = ids.filter((id) => !fileOf(id));
    if (!guids) return new ExitBook<V>('', new Map(), at, as);
    const ask = (list: Uint32Array): Promise<string[]> => guids.call(client, list);
    const [project, got] = await Promise.all([projectOf(index, ask), ask(Uint32Array.from(own, ownId)).catch(() => [])]);
    return new ExitBook<V>(project, new Map(own.map((id, i) => [id, got[i] ?? ''])), at, as);
  }
  /** 켜거나 끄고, undefined면 파일에서 안 대로 되돌린다. 간직하지 못했으면 false */
  set(id: ExpressId, on: V | undefined): boolean {
    on === undefined ? this.picked.delete(id) : this.picked.set(id, on);
    const guid = this.guids.get(id);
    if (!this.project || !guid) return false;
    const mine = [...this.guids].flatMap(([k, g]): [string, V][] => ((v) => (g && v !== undefined ? [[g, v]] : []))(this.picked.get(k)));
    const known = new Set(this.guids.values());
    const all = stored<V>(this.at, this.as);
    // 지금 파일에 없는 문(다른 판의 것)에 적어 둔 것은 그대로 둔다
    const old = (all.find(([p]) => p === this.project)?.[1] ?? []).filter(([g]) => !known.has(g));
    return keep(this.at, [...all.filter(([p]) => p !== this.project), ...(mine.length || old.length ? [[this.project, [...old, ...mine]]] : [])].slice(-MOST));
  }
}
export const askOf = (set: WalkSet, book: Pick<ExitBook, 'picked'>): WalkAsk => ({ off: set.off ?? 0, ...(set.lane === undefined ? {} : { lane: set.lane }), furniture: !!set.furniture, picked: new Map(book.picked) });

/** 형상의 반올림(m) */
const SLACK = 5e-4;
/** 방의 길이 벗어난 한계들. 길이 없는 방은 한계와 상관없이 따로 적는다 */
export function overOf({ first, alone, dead }: WalkRoom, set: WalkSet): WalkLimit[] {
  if (!first) return [];
  const door = first.doors.reduce((m, d) => Math.min(m, d.w), Infinity);
  return [
    ...(set.long !== undefined && first.long > set.long + SLACK ? ['long' as const] : []),
    ...(set.alone !== undefined && alone !== undefined && alone > set.alone + SLACK ? ['alone' as const] : []),
    ...(set.dead !== undefined && dead && dead.long > set.dead + SLACK ? ['dead' as const] : []),
    ...(set.door !== undefined && door < set.door - SLACK ? ['door' as const] : []),
    ...(set.neck !== undefined && first.neck && first.neck.w < set.neck - SLACK ? ['neck' as const] : []),
  ];
}
