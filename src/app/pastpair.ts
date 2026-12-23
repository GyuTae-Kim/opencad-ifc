/**
 * 앞 CSV의 줄과 지금 찾은 줄의 짝을 맞춘다(순수, DOM 없음). 46차의 셈을 49차에 clashpast.ts에서 나눴다 — 간섭의 짝과 관통 자리·구멍 요청(passpast.ts)이 함께 쓴다.
 *
 * 줄마다 요소들의 GlobalId로 만든 열쇠가 같은 것끼리 맞춘다. 같은 GlobalId가 여러 파일에 있을 수 있다(같은 모형의 두 판을 함께 겹친 것 — 46차에 고침). 그래서 파일도 짝을 맞춘다:
 *  이름이 같으면 같은 파일이고, 이름이 바뀐 것은 상대 쪽에 그 이름이 없는 것끼리만이다. 옛 판만 열었을 때 새 판의 짝을 「풀림」이라 하지 않는다.
 *  이름이 바뀐 것이 여럿이면 값까지 같은 짝이 많은 것부터 맞추고, 한 모형의 두 판(같은 GlobalId를 함께 지닌 파일)이 한 파일로 몰리지 않게 한다. 두 판이 아니면 몰릴 수 있다(파일을 합친 것).
 *  꼭 맞는 줄을 모두 먼저 맞추고(이름이 바뀐 파일이 적은 것, 그 안에서 값이 같은 것부터) 나머지를 맞춘다. 앞 줄이 뒤 줄의 짝을 가져가지 않는다
 */
import type { ExpressId } from '../contracts';
import type { Members } from './clash';
import type { PastSide } from './pastcsv';

type Side = Pick<PastSide, 'file' | 'guid'>;
export type Ends = readonly number[];
/** 앞 파일과 지금 파일: 2 같은 이름 · 1 이름이 바뀐 것 · 0 다른 파일 */
export type Alike = (file: string, now: string) => 0 | 1 | 2;

export interface Lines {
  r: Members;
  /** 결과에 든 요소의 GlobalId */
  guids: ReadonlyMap<number, string>;
  /** 앞 줄마다의 요소들과, 앞에 견준 파일들(조건에 적힌 차례) */
  then: readonly { sides: readonly Side[] }[];
  files: readonly string[] | undefined;
  /** 지금 줄의 수 */
  count: number;
  /** 줄의 열쇠. 가릴 GlobalId가 없으면 null */
  keyNow(i: number): string | null;
  keyThen(j: number): string | null;
  /** 앞 줄 j의 요소들에 드는 지금 줄 i의 요소들(같은 차례) */
  ends(i: number, j: number, alike: Alike): Ends;
  /** 두 줄의 값이 다른 만큼(mm)과, 이보다 가까우면 같은 것으로 볼 만큼 */
  apart(i: number, j: number): number;
  near: number;
  /** 열쇠가 같은 줄들(is — 지금, js — 앞)을 맞추는 법. equal이면 fits가 값까지 같은 것만 받는다. 없으면 먼저 나온 것끼리다 */
  settle?(is: readonly number[], js: readonly number[], fits: (i: number, j: number) => boolean, equal: boolean): Generator<void, [number, number][]>;
}

export interface Paired {
  /** 지금 줄 → 맞는 앞 줄(없으면 -1)과, 맞춘 앞 줄 */
  was: Int32Array;
  used: Uint8Array;
  /** 파일까지 같은 열쇠가 앞에 두 번 적힌 줄(간섭에서는 그때 한 파일의 두 요소가 GlobalId를 함께 쓴 것이다) */
  vague: ReadonlySet<number>;
  /** 열쇠가 없는 줄들 */
  bare: { now: number[]; then: number[] };
  /** 해석 기능이 멈춰 물어보지 못한 파일이 있다 */
  dead: boolean;
  /** 이름이 같거나, 두 이름이 저마다 상대 쪽에 없다 */
  maybe(file: string, now: string): boolean;
  nameOf(e: number): string;
  /** 줄 하나를 맞춘다 */
  take(i: number, j: number, ends: Ends): void;
  /** 남은 앞 줄들. 이것을 부른 뒤에 아래를 쓴다 */
  left(): number[];
  /** 앞의 요소가 지금 있는 곳(파일의 차례와 id) */
  spot(s: Side): Spot | undefined;
  /** 그 GlobalId가 지금 어느 파일에든 있는지(남은 앞 줄의 것만 물어보았다) */
  alive(guid: string): boolean;
  /** 결과에 든 요소면 그 번호, 아니면 -1 */
  element(at: Spot | undefined): number;
  /** 앞의 파일이 지금 열려 있는지(이름이 바뀐 것까지) */
  opened(file: string): boolean;
  /** 지금 파일마다 앞에 견준 파일의 차례(열지 않았으면 -1). 이름이 같은 것부터 하나씩, 이름이 바뀐 것은 남은 것에서 */
  before(files: readonly string[]): number[];
}
export type Spot = readonly [file: number, id: ExpressId];
const FAR = 2 ** 32;

export async function* pairUp(q: Lines): AsyncGenerator<void, Paired> {
  const { r, guids, then: rows, count } = q;
  const name = (e: number): string => r.files[r.file[e]!]!.name;

  // 1. 파일: 두 쪽의 이름과, 같은 GlobalId를 함께 지닌 파일들(같은 모형의 두 판 — 한 뿌리로 묶는다)
  const [nowNames, pastNames] = [new Set(r.files.map((f) => f.name)), new Set(q.files)];
  const up = new Map<string, string>();
  const root = (f: string): string => {
    while (up.has(f)) f = up.get(f)!;
    return f;
  };
  const join = (f: string, f2: string): void => {
    const [p, q] = [root(f), root(f2)];
    if (p !== q) up.set(q, p);
  };
  const kin = (first: Map<string, string>, guid: string, file: string): void => {
    const other = guid ? first.get(guid) : file;
    if (other === undefined) first.set(guid, file);
    else join(other, file);
  };
  /** 이름이 바뀐 것으로 본 앞 파일 → 지금 파일들. 정하기 전(null)에는 상대 쪽에 그 이름이 없는 것끼리 모두 */
  let renamed: Map<string, Set<string>> | null = null;
  const maybe = (file: string, now: string): boolean => file === now || (!nowNames.has(file) && !pastNames.has(now));
  const alike: Alike = (file, now) => (file === now ? 2 : (renamed ? renamed.get(file)?.has(now) : maybe(file, now)) ? 1 : 0);

  // 2. 열쇠가 같은 줄끼리
  const by = new Map<string, number[]>();
  const bare: Paired['bare'] = { now: [], then: [] };
  const holders = [new Map<string, string>(), new Map<string, string>()] as const;
  for (let j = 0; j < rows.length; j++) {
    const key = q.keyThen(j);
    if (key) (by.get(key) ?? by.set(key, []).get(key)!).push(j);
    else bare.then.push(j);
    for (const s of rows[j]!.sides) {
      pastNames.add(s.file);
      kin(holders[0], s.guid, s.file);
    }
    if (!(j & 0xfff)) yield;
  }
  for (const [e, guid] of guids) kin(holders[1], guid, name(e));
  const vague = new Set<number>();
  for (const list of by.values()) {
    if (list.length < 2) continue;
    const seen = new Map<string, number>();
    for (const j of list) {
      const files = JSON.stringify(rows[j]!.sides.map((s) => s.file));
      const other = seen.get(files);
      if (other === undefined) seen.set(files, j);
      else vague.add(other).add(j);
    }
  }
  const used = new Uint8Array(rows.length);
  const was = new Int32Array(count).fill(-1);
  /** 이름이 바뀐 앞 파일 → 그 요소가 있는 지금 파일들 */
  const places = new Map<string, Set<number>>();
  const lies = (file: string, f: number): void => void (places.get(file) ?? places.set(file, new Set()).get(file)!).add(f);
  const take = (i: number, j: number, ends: Ends): void => {
    was[i] = j;
    used[j] = 1;
    ends.forEach((e, s) => lies(rows[j]!.sides[s]!.file, r.file[e]!));
  };
  /** 열쇠마다 아직 맞추지 못한 지금 줄들(열쇠가 같은 앞 줄이 있는 것만) */
  const open = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    if (!(i & 0xfff)) yield;
    const key = q.keyNow(i);
    if (!key) bare.now.push(i);
    else if (by.has(key)) (open.get(key) ?? open.set(key, []).get(key)!).push(i);
  }
  // 이름이 바뀐 파일을 정한다
  const [lost, came] = [[...pastNames].filter((f) => !nowNames.has(f)), [...nowNames].filter((f) => !pastNames.has(f))];
  const next = new Map<string, Set<string>>();
  if (lost.length && came.length) {
    /** 앞 파일 → 지금 파일 → 열쇠가 같은 짝 가운데 값까지 같은 것과 모두의 수 */
    const votes = new Map(lost.map((p) => [p, new Map(came.map((n) => [n, [0, 0] as [number, number]]))]));
    let n = 0;
    for (const [key, is] of open)
      for (const i of is) {
        if (!(n++ & 0xfff)) yield;
        for (const j of by.get(key)!)
          q.ends(i, j, alike).forEach((e, s) => {
            const vote = votes.get(rows[j]!.sides[s]!.file)?.get(name(e));
            if (!vote) return;
            vote[1]++;
            if (q.apart(i, j) < q.near) vote[0]++;
          });
      }
    const order = new Map(q.files?.map((f, k) => [f, k]));
    const all = lost.flatMap((p) => came.map((n) => ({ p, n, vote: votes.get(p)!.get(n)! })));
    all.sort((x, y) => y.vote[0] - x.vote[0] || y.vote[1] - x.vote[1] || (order.get(y.p) ?? -1) - (order.get(x.p) ?? -1));
    const taken = new Set<string>();
    const picks: typeof all = [];
    for (const x of all) {
      const [mine, yours] = [JSON.stringify([0, root(x.p), x.n]), JSON.stringify([1, x.p, root(x.n)])];
      if (taken.has(mine) || taken.has(yours)) continue;
      taken.add(mine).add(yours);
      picks.push(x);
    }
    for (const { p, n } of picks) {
      (next.get(p) ?? next.set(p, new Set()).get(p)!).add(n);
      join(p, n);
    }
  }
  renamed = next;
  /** fits에 맞는 줄끼리. equal이면 값까지 같은 것만 */
  function* match(fits: (ends: Ends, j: number) => boolean, equal: boolean): Generator<void> {
    let n = 0;
    for (const [key, is] of open) {
      if (!(n++ & 0xfff)) yield;
      const js = by.get(key)!;
      const good = (i: number, j: number): boolean => fits(q.ends(i, j, alike), j) && (!equal || q.apart(i, j) < q.near);
      const free = new Set(js);
      const pairs: readonly [number, number][] = q.settle
        ? yield* q.settle(is, js, good, equal)
        : is.flatMap((i): [number, number][] => {
            const j = js.find((j) => free.has(j) && good(i, j));
            return j !== undefined && free.delete(j) ? [[i, j]] : [];
          });
      if (!pairs.length) continue;
      for (const [i, j] of pairs) take(i, j, q.ends(i, j, alike));
      const [rest, still] = [is.filter((i) => was[i]! < 0), js.filter((j) => !used[j])];
      by.set(key, still);
      if (rest.length && still.length) open.set(key, rest);
      else open.delete(key);
    }
  }
  for (const changed of [0, 1, 2])
    for (const equal of [true, false])
      yield* match((ends, j) => {
        const how = rows[j]!.sides.map((s, k) => alike(s.file, name(ends[k]!)));
        return how.every(Boolean) && Math.min(2, how.filter((x) => x === 1).length) === changed;
      }, equal);

  // 3. 앞 CSV에만 있는 줄: 그 GlobalId가 지금 어느 파일에 있는지 묻는다
  const ask = [...new Set(rows.flatMap((x, j) => (used[j] ? [] : x.sides.map((s) => s.guid))))].filter(Boolean);
  const found = new Map<string, Spot[]>();
  let dead = false;
  for (const [f, { client }] of r.files.entries()) {
    if (!ask.length) break;
    const ids = await client.byGuid(ask).catch(() => null);
    if (!ids) dead = true;
    ids?.forEach((id, i) => id && (found.get(ask[i]!) ?? found.set(ask[i]!, []).get(ask[i]!)!).push([f, id]));
    yield;
  }
  /** 지금 그 이름이 없지만 이름이 바뀌었거나 다른 파일에 합쳐져 열려 있는 앞 파일들(left가 정한다) */
  const merged = new Set<string>();
  /** 그 파일, 이름이 바뀐 파일, 두 판이 아닌 다른 파일로 옮겨 간 것의 차례. 그 파일을 열지 않았으면 파일을 합친 것이 드러났을 때만 다른 파일에서 찾는다 */
  const opened = (file: string): boolean => nowNames.has(file) || merged.has(file);
  const spot = (s: Side, joined = opened(s.file)): Spot | undefined => {
    const list = found.get(s.guid) ?? [];
    const at = (fits: (f: string) => boolean): Spot | undefined => list.find(([f]) => fits(r.files[f]!.name));
    return at((f) => alike(s.file, f) === 2) ?? at((f) => alike(s.file, f) === 1) ?? (joined ? at((f) => root(f) !== root(s.file)) : undefined);
  };
  // 다른 파일로 옮겨 간(파일을 합친) 요소의 짝. 제 파일에 그대로 있으면 다른 판의 요소다
  if (!dead)
    for (const equal of [true, false]) yield* match((ends, j) => ends.every((e, k) => alike(rows[j]!.sides[k]!.file, name(e)) || spot(rows[j]!.sides[k]!, true)?.[0] === r.file[e]), equal);

  const elements = new Map<number, number>();
  return {
    was,
    used,
    vague,
    bare,
    dead,
    maybe,
    nameOf: name,
    take,
    left: () => {
      const alone: number[] = [];
      for (let j = 0; j < rows.length; j++) if (!used[j]) alone.push(j);
      const seek = (joined?: false): void => {
        for (const j of alone)
          for (const s of rows[j]!.sides) {
            const at = spot(s, joined);
            if (at) lies(s.file, at[0]);
          }
      };
      seek(false);
      // 이름이 없어진 앞 파일의 요소가 지금 연 파일에 있어도 한둘이면 그것만 옮겨 간 것이고, 그 파일은 열지 않은 것이다(49차 — 전에는 하나만 옮겨 가도 나머지를 모두 지워졌다고 했다).
      // 적힌 요소의 절반이 있거나, 이름이 새로운 지금 파일에 가장 많이 옮겨 온 파일이라야 열린 것으로 본다
      const kept = new Map<string, Map<string, boolean>>();
      rows.forEach(({ sides }, j) => {
        for (const { file, guid } of sides) {
          if (nowNames.has(file) || !places.has(file)) continue;
          const own = kept.get(file) ?? kept.set(file, new Map()).get(file)!;
          own.set(guid, !!own.get(guid) || !!used[j] || found.has(guid));
        }
      });
      const main = new Map<number, [file: string, n: number]>();
      for (const [file, own] of kept) {
        const n = [...own.values()].filter(Boolean).length;
        if (n * 2 >= own.size) merged.add(file);
        for (const f of places.get(file)!) if (alike(file, r.files[f]!.name) && n > (main.get(f)?.[1] ?? 0)) main.set(f, [file, n]);
      }
      for (const [file] of main.values()) merged.add(file);
      seek();
      const want = new Set<number>();
      for (const list of found.values()) for (const [f, id] of list) want.add(f * FAR + id);
      if (want.size) for (let e = 0; e < r.id.length; e++) if (want.has(r.file[e]! * FAR + r.id[e]!)) elements.set(r.file[e]! * FAR + r.id[e]!, e);
      return alone;
    },
    spot: (s) => spot(s),
    alive: (guid) => found.has(guid),
    element: (at) => (at ? (elements.get(at[0] * FAR + at[1]) ?? -1) : -1),
    opened,
    before: (files) => {
      const kept = new Set<number>();
      const before = r.files.map((f) => {
        const at = files.findIndex((n, k) => n === f.name && !kept.has(k));
        kept.add(at);
        return at;
      });
      before.forEach((at, i) => at < 0 && (before[i] = files.findIndex((n, k) => !kept.has(k) && places.get(n)?.has(i))));
      return before;
    },
  };
}
