/**
 * 방의 묶음(91차, 순수 — DOM 없음): 사용자가 방에 붙인 묶음의 이름(전용 · 공용처럼 스스로 정한 것)을 기억한다. 넓이의 표(areasheet.ts)가 묶음마다의 합을 낸다. 고르는 칸은 areadlg.ts.
 *
 * - 맞춘 자리(seats.ts)처럼 이 브라우저의 localStorage에만 두고 파일에는 적지 않는다. 어느 파일인지는 IfcProject의 GlobalId로 안다. 그래서 같은 파일의 새 판에서도 이어진다
 * - 방은 GlobalId로 찾고, 없으면(내보낼 때마다 새로 붙이는 파일) 층의 이름과 번호와 이름이 모두 같은 하나뿐인 방으로 찾는다
 * - 도면 묶음의 틀(95차 — setform.ts)에는 층 · 번호 · 이름과 묶음만 넣는다(keptGroups). 다른 파일에서는 그 셋이 모두 같은 방에만 붙인다(keptIn)
 * - GlobalId가 없는 프로젝트와 저장이 막힌 브라우저에서는 창을 닫을 때까지만 남는다
 */
import type { ExpressId } from '../contracts';
import type { CutHost } from './cutjobs';
import type { AreasFound } from './areajobs';
import type { ModelClient } from './client';
import { fileOf, ownId } from './plancut';
import { projectOf } from './seats';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.roomgroups';
/** 두는 파일의 수. 넘으면 오래된 것부터 버린다(맞춘 자리와 같다) */
const MOST = 200;

/** 묶을 수 있는 방 하나 */
export interface GroupRoom {
  id: ExpressId;
  floor: string;
  number: string;
  name: string;
  area: number;
  guid: string;
}
/** 적어 둔 것: 방의 GlobalId와 [층 · 번호 · 이름], 묶음 */
type Kept = [guid: string, spot: string, group: string];
type Store = [project: string, rooms: Kept[]][];
const spotOf = ({ floor, number, name }: GroupRoom): string => JSON.stringify([floor, number, name]);

function read(key: string): Store {
  try {
    const x: unknown = JSON.parse(safeLocalStorage()?.getItem(key) ?? '[]');
    return Array.isArray(x) ? x.filter((e): e is Store[number] => Array.isArray(e) && typeof e[0] === 'string' && Array.isArray(e[1]) && e[1].every((k: unknown) => Array.isArray(k) && k.length === 3 && k.every((v) => typeof v === 'string'))) : [];
  } catch {
    return [];
  }
}

/** 이름을 견줄 꼴(95차): 나눠 적은 자모 · 전각 · 빈칸의 수만 다른 것은 같은 이름이다 */
export const nameKey = (s: string): string => s.normalize('NFKC').replace(/\s+/g, ' ').trim();
const spotKey = (spot: string): string => {
  try {
    return JSON.stringify((JSON.parse(spot) as unknown[]).map((v) => nameKey(String(v))));
  } catch {
    return spot;
  }
};
/** 이 파일에 적어 둔 묶음들: 방의 [층 · 번호 · 이름]과 묶음(95차) */
export async function keptGroups({ client, index }: Pick<CutHost, 'client' | 'index'>): Promise<(readonly [spot: string, group: string])[]> {
  const { guids } = client as Partial<Pick<ModelClient, 'guids'>>;
  const project = guids ? await projectOf(index, (ids) => guids.call(client, ids)) : '';
  return project ? (read(KEY).find(([p]) => p === project)?.[1] ?? []).map(([, spot, group]) => [spot, group] as const) : [];
}
/** 적힌 묶음을 이 파일의 방에. 층 · 번호 · 이름이 같은 방이 여럿이면, 적힌 것도 같은 수이고 묶음이 모두 같을 때만 붙인다 */
export function keptIn(rooms: readonly GroupRoom[], groups: readonly (readonly [spot: string, group: string])[]): { of: Map<ExpressId, string>; lost: string[]; twice: string[] } {
  const mine = new Map<string, GroupRoom[]>();
  for (const r of rooms) ((k) => mine.get(k)?.push(r) ?? mine.set(k, [r]))(spotKey(spotOf(r)));
  const told = new Map<string, string[]>();
  for (const [spot, group] of groups) ((k) => told.get(k)?.push(group) ?? told.set(k, [group]))(spotKey(spot));
  const out = { of: new Map<ExpressId, string>(), lost: [] as string[], twice: [] as string[] };
  for (const [key, list] of told) {
    const met = mine.get(key) ?? [];
    const name = (): string => {
      const [floor, number, label] = JSON.parse(key) as string[];
      return [floor, number, label === number ? '' : label].filter(Boolean).join(' · ');
    };
    if (!met.length) out.lost.push(name());
    else if (new Set(list).size > 1 || (met.length > 1 && met.length !== list.length)) out.twice.push(name());
    else for (const r of met) out.of.set(r.id, list[0]!);
  }
  return out;
}

export class RoomGroups {
  readonly of = new Map<ExpressId, string>();
  private constructor(
    readonly rooms: readonly GroupRoom[],
    private readonly project: string,
    /** 무엇의 묶음인지(106차 — 방화구획의 이름은 넓이의 묶음과 따로 둔다) */
    private readonly key = KEY,
    /** 파일에 적힌 묶음(107차). 이 브라우저에 적어 둔 것이 없을 때만 쓴다 */
    private readonly said: ReadonlyMap<ExpressId, string> = new Map(),
  ) {
    const own = read(key).find(([p]) => p === project && p)?.[1];
    if (!own) for (const r of rooms) ((g) => g && this.of.set(r.id, g))(said.get(r.id));
    const kept = own ?? [];
    const byGuid = new Map(kept.map((k) => [k[0], k[2]]));
    const spots = (l: readonly string[]): Set<string> => new Set(l.filter((s, _, all) => all.indexOf(s) === all.lastIndexOf(s)));
    const [mine, theirs] = [spots(rooms.map(spotOf)), spots(kept.map((k) => k[1]))];
    const bySpot = new Map(kept.filter((k) => theirs.has(k[1])).map((k) => [k[1], k[2]]));
    for (const r of rooms) {
      const group = (r.guid ? byGuid.get(r.guid) : undefined) ?? (mine.has(spotOf(r)) ? bySpot.get(spotOf(r)) : undefined);
      if (group) this.of.set(r.id, group);
    }
  }
  /** 잰 방들과 기억해 둔 묶음. 겹친 파일의 방은 GlobalId 없이 층과 번호와 이름으로 기억한다 */
  static open(host: CutHost, found: AreasFound): Promise<RoomGroups> {
    return RoomGroups.of(host, found.floors.flatMap((f) => f.rooms.map(({ room, area }) => ({ id: room.id, floor: f.floor.name, number: room.fact.number, name: room.fact.name, area }))), KEY);
  }
  static async of({ client, index }: CutHost, list: readonly Omit<GroupRoom, 'guid'>[], key: string, said?: ReadonlyMap<ExpressId, string>): Promise<RoomGroups> {
    const { guids } = client as Partial<Pick<ModelClient, 'guids'>>;
    const ask = (ids: Uint32Array): Promise<string[]> => (guids ? guids.call(client, ids) : Promise.resolve([...ids].map(() => '')));
    const own = list.filter((r) => !fileOf(r.id));
    const [project, got] = await Promise.all([projectOf(index, ask), ask(Uint32Array.from(own, (r) => ownId(r.id))).catch(() => [])]);
    const by = new Map(own.map((r, i) => [r.id, got[i] ?? '']));
    return new RoomGroups(list.map((r) => ({ ...r, guid: by.get(r.id) ?? '' })), project, key, said);
  }
  /** 방의 [층 · 번호 · 이름]과 묶음(틀에 담을 것 — 107차) */
  spots(): [spot: string, group: string][] {
    return this.rooms.flatMap((r) => ((g) => (g ? [[spotOf(r), g] as [string, string]] : []))(this.of.get(r.id)));
  }
  /** 쓰고 있는 묶음의 이름들 */
  get names(): string[] {
    return [...new Set(this.of.values())].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }
  /** 방들에 묶음을 붙이고(빈 이름이면 떼고) 기억한다. 간직하지 못했으면 false */
  set(ids: Iterable<ExpressId>, group: string): boolean {
    const name = group.trim();
    for (const id of ids) name ? this.of.set(id, name) : this.of.delete(id);
    if (!this.project) return false;
    const mine = this.rooms.flatMap((r): Kept[] => ((g) => (g ? [[r.guid, spotOf(r), g]] : []))(this.of.get(r.id)));
    // 지금 파일에 없는 방(겹치지 않은 파일의 것, 다른 판의 것)에 적어 둔 것은 그대로 둔다
    const [guids, spots] = [new Set(this.rooms.map((r) => r.guid).filter(Boolean)), new Set(this.rooms.map(spotOf))];
    const store = read(this.key);
    const old = (store.find(([p]) => p === this.project)?.[1] ?? []).filter(([g, s]) => !guids.has(g) && !spots.has(s));
    // 파일에 적힌 것을 모두 뗐으면 빈 것을 적어 둔다: 다시 열 때 되살아나지 않게
    const next: Store = [...store.filter(([p]) => p !== this.project), ...(mine.length || old.length || this.said.size ? [[this.project, [...old, ...mine]] as Store[number]] : [])].slice(-MOST);
    try {
      const to = safeLocalStorage();
      to?.setItem(this.key, JSON.stringify(next));
      return !!to;
    } catch {
      return false;
    }
  }
}
