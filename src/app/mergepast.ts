/**
 * 고른 층·건물·대지의 짝을 간직했다가 다시 쓴다(64차 — mergememo.ts). 맞춘 자리(seats.ts)처럼 이 브라우저의 localStorage에만 두고 파일에는 적지 않는다:
 * 주마다 오는 구조·설비 파일의 새 판을 다시 겹쳐 하나로 저장할 때 전에 고른 짝을 다시 고르지 않아도 된다. 화면을 모르는 셈만 둔다
 *
 * - 같은 파일의 새 판인지는 대지·건물·층과 프로젝트의 GlobalId가 절반 넘게 같은지와 파일 이름으로 본다. 둘 다 맞아야(판 번호와 날짜만 다른 이름도 맞는 것이다) 바로 쓰고, 하나만 맞으면 묻는다
 * - 층은 GlobalId로, 없으면 이름과 높이(건물·대지는 자리)로 찾는다. 이름이나 높이가 달라졌으면 쓰지 않고 무엇이 달라졌는지 적어 묻는다
 * - 짝은 두 파일 사이의 것이라 겹친 차례를 가리지 않는다. 거꾸로 겹치면 뒤집어 쓰되, 둘 이상을 하나에 묶은 것은 뒤집을 수 없다
 * - 어느 것인지 하나로 정할 수 없으면 쓰지 않고 까닭을 준다
 */
import type { ExpressId, MergeFace, MergeFaces, MergeRank } from '../contracts';
import { fileOf, type MergePick, type MergePicks } from './mergepick';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.merge-picks';
/** 두는 파일 쌍의 수. 넘으면 오래된 것부터 버린다 */
const MOST = 100;
/** 같은 높이·자리로 보는 차이(m). 저절로 묶는 규칙과 같다(write/storeys.ts) */
const SAME = 0.005 + 1e-9;

/** 간직한 층·건물·대지 하나. at은 그 파일의 모형 좌표(m, 모르면 null)이고, 층은 [바닥 높이]다 */
export interface Face {
  rank: MergeRank;
  guid: string;
  name: string;
  at: (number | null)[];
  house: string;
}
/** 간직한 파일. guids는 프로젝트·대지·건물·층의 GlobalId */
export interface Mark {
  name: string;
  guids: string[];
}
export interface KeptPick {
  own: Face;
  to: Face;
  /** 저절로 맞는 둘을 묶지 않기로 골랐다 */
  apart?: boolean;
  /** 저절로 맞는 다른 것이 있는데도 이것을 골랐다 */
  over?: boolean;
}
/** 두 파일(뒤에 겹친 것과 앞의 것)의 짝들. beside는 그때 함께 있던 다른 파일들, join은 켜 두었던 묶기, used는 사람이 이 두 파일에 쓰겠다고 한, 이름이 다른 파일들의 묶음(keyOf)이다 */
export interface KeptLink {
  own: Mark;
  to: Mark;
  beside: string[];
  join: MergeRank[];
  used?: string[];
  picks: KeptPick[];
}

/** 지금 연 파일 하나 */
export interface PastFile {
  key: string;
  name: string;
  guids: ReadonlySet<string>;
  ids: ReadonlyMap<ExpressId, MergeFace>;
  /** GlobalId와 이름으로 찾는 표(등급마다) */
  known: ReadonlyMap<string, readonly MergeFace[]>;
}

const plain = (s: string): string => s.normalize('NFC').trim().toLowerCase();
const byGuid = (f: { rank: MergeRank; guid: string }): string => `${f.rank} ${f.guid}`;
const byName = (f: { rank: MergeRank; name: string }): string => `${f.rank}:${plain(f.name)}`;

export function pastFile(key: string, name: string, { project, faces }: MergeFaces): PastFile {
  const known = new Map<string, MergeFace[]>();
  const add = (k: string, f: MergeFace): void => void (known.get(k) ?? known.set(k, []).get(k)!).push(f);
  for (const f of faces) {
    if (f.guid) add(byGuid(f), f);
    add(byName(f), f);
  }
  return { key, name, guids: new Set([project, ...faces.map((f) => f.guid)].filter(Boolean)), ids: new Map(faces.map((f) => [f.id, f])), known };
}

const digits = (t: string | undefined, low: number, high: number): boolean => !!t && /^\d{1,4}$/.test(t) && +t >= low && +t <= high;
/** 파일 이름에서 확장자, 판 번호(v2 · r3 · rev 4 · ver1.2), 날짜(20261224 · 261224 · 2026-12-24), 사본 표시((2))를 뺀 것. 남는 것이 없으면 빈 글 */
export function stem(name: string): string {
  const words = plain(name)
    .replace(/\.(ifc|ifczip|ifcxml)$/, '')
    .replace(/\(\d+\)$/, '')
    .match(/[\p{L}\p{N}]+/gu) ?? [];
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const mark = /^(v|r|rev|ver)(\d+)?$/.exec(w);
    if (mark && (mark[2] || /^(\d+|[a-z])$/.test(words[i + 1] ?? ''))) {
      if (!mark[2]) i++;
      // ver1.2의 뒷자리
      while (/^\d{1,2}$/.test(words[i + 1] ?? '')) i++;
    } else if (/^(\d\d)?\d{6}$/.test(w) && digits(w.slice(-4, -2), 1, 12) && digits(w.slice(-2), 1, 31)) continue;
    else if (/^(\d\d)?\d\d$/.test(w) && digits(words[i + 1], 1, 12) && digits(words[i + 2], 1, 31)) i += 2;
    else out.push(w);
  }
  return out.join(' ');
}

/** 이만큼이면 묻지 않고 쓴다 */
const SURE = 4;
/**
 * 지금 파일이 간직한 파일의 새 판으로 보이는 만큼: 5 이름과 GlobalId, 4 판 번호·날짜만 다른 이름과 GlobalId, 3 GlobalId만, 2 이름만, 1 판 번호·날짜만 다른 이름, 0 모두 다름.
 * GlobalId는 절반 넘게 같아야 같은 것으로 친다: 한 템플릿에서 나온 파일들은 프로젝트의 GlobalId가 같다.
 * others는 그때 함께 있던 다른 파일들이다: 그것이거나 그것의 새 판이면 -1
 */
function likeness(was: Mark, now: PastFile, others: readonly string[]): number {
  const [a, b] = [plain(was.name), plain(now.name)];
  const shared = was.guids.reduce((n, g) => n + +now.guids.has(g), 0);
  const most = shared > 0 && shared * 2 >= Math.min(was.guids.length, now.guids.size);
  if (a === b) return most ? 5 : 2;
  const [s, t, crowd] = [stem(was.name), stem(now.name), new Set(others.map(stem))];
  if (others.some((o) => plain(o) === b) || (t && t !== s && crowd.has(t))) return -1;
  // 그때 줄기가 같은 파일이 둘이었으면(구조-v1, 구조-v2) 이름으로는 어느 것의 새 판인지 모른다
  const near = !!s && s === t && !crowd.has(s);
  return most ? (near ? 4 : 3) : +near;
}

const near = (a: readonly (number | null)[], b: readonly number[]): boolean => a.length === b.length && a.every((v, k) => (v === null ? !Number.isFinite(b[k]!) : Math.abs(v - b[k]!) <= SAME));
const named = (a: { name: string }, b: { name: string }): boolean => plain(a.name) === plain(b.name);
/** 그때와 달라진 것: 이름, 높이나 자리. 없어짐, 여럿이라 모름 */
export type Shift = 'name' | 'at' | 'gone' | 'twice';
export interface Traced {
  now?: MergeFace;
  shift: Shift[];
}
/** 간직한 층을 지금 파일에서 찾는다 */
export function trace(was: Face, file: PastFile): Traced {
  const same = file.known.get(byName(was)) ?? [];
  const exact = same.filter((f) => near(was.at, f.at));
  const held = (was.guid && file.known.get(byGuid(was))) || [];
  if (held.length > 1) return { shift: ['twice'] };
  if (held[0]) {
    const now = held[0];
    const shift: Shift[] = [...(named(was, now) ? [] : (['name'] as const)), ...(near(was.at, now.at) ? [] : (['at'] as const))];
    // GlobalId는 다른 층으로 옮겨 가고 이름과 높이가 같은 층이 따로 있으면 어느 것인지 알 수 없다
    return shift.length && exact.length ? { shift: ['twice'] } : { now, shift };
  }
  const housed = (list: readonly MergeFace[]): readonly MergeFace[] => (list.length > 1 ? list.filter((f) => plain(f.house) === plain(was.house)) : list);
  if (exact.length) return housed(exact).length === 1 ? { now: housed(exact)[0]!, shift: [] } : { shift: ['twice'] };
  if (!plain(was.name) || !same.length) return { shift: ['gone'] };
  return housed(same).length === 1 ? { now: housed(same)[0]!, shift: ['at'] } : { shift: ['twice'] };
}

/** 간직한 짝 하나를 지금 파일들에서 찾은 것. many면 하나를 둘 이상과 짝지은 것이라 정할 수 없다 */
export interface PastPick {
  /** 지금 겹친 차례로 뒤집은 것 */
  was: KeptPick;
  own: Traced;
  to: Traced;
  many?: boolean;
}
export interface PastLink {
  /** 간직한 것. 거꾸로 겹쳤으면 뒤집은 것이다 */
  was: KeptLink;
  kept: KeptLink;
  /** 뒤에 겹친 것과 앞의 것 */
  own: PastFile;
  to: PastFile;
  /** 두 파일마다 같은 파일로 보는 만큼(likeness) */
  like: [number, number];
  sure: boolean;
  picks: PastPick[];
  /** 같은 두 파일의 다른 판들과 지은, 이것보다 앞서지 않는 것들 */
  more: KeptLink[];
}
export interface Recalled {
  /** 두 파일에 여럿일 수 있다: 둘을 합쳐 저장한 파일에 셋째를 다시 겹치면, 셋째가 그 둘과 지은 짝이 모두 한 파일에 닿는다 */
  links: PastLink[];
  /** 같은 파일로 보이는 것이 둘 이상이라 쓰지 않은 것 */
  twins: { kept: KeptLink; files: PastFile[] }[];
  /** 한 파일은 있고 상대가 지금 없는 것 */
  absent: KeptLink[];
}
export const usable = (p: PastPick): boolean => !p.many && !p.own.shift.length && !p.to.shift.length;
const keyOf = ({ own, to }: KeptLink): string => [own.name, to.name].map(plain).sort().join('\n');
/** 사람이 같은 파일의 새 판이라고 한 것의 열쇠 */
export const agreeOf = (own: PastFile, to: PastFile, kept: KeptLink): string => `${own.key} ${to.key} ${keyOf(kept)}`;
/** 이름이 같거나 판 번호·날짜만 다르다 */
const kin = (a: { name: string }, b: { name: string }): boolean => named(a, b) || (!!stem(a.name) && stem(a.name) === stem(b.name));
const flip = (l: KeptLink): KeptLink => ({ ...l, own: l.to, to: l.own, picks: l.picks.map((p) => ({ ...p, own: p.to, to: p.own })) });

/** 지금 파일들(겹친 차례대로)에 쓸 간직한 짝들. agreed는 사람이 같은 파일의 새 판이라고 한 것(agreeOf)들 */
export function recall(list: readonly KeptLink[], files: readonly PastFile[], agreed: ReadonlySet<string> = new Set()): Recalled {
  const [twins, absent]: [Recalled['twins'], KeptLink[]] = [[], []];
  const found: { kept: KeptLink; turned: boolean; i: number; j: number; like: [number, number]; sure: boolean; rank: number }[] = [];
  for (const kept of list) {
    const ends = [kept.own, kept.to];
    const like = ends.map((m, e) => files.map((f) => likeness(m, f, [ends[1 - e]!.name, ...kept.beside])));
    // 이름도 GlobalId도 모두 바뀐 파일은 상대 파일이 확실하고 층의 이름과 높이가 절반 넘게 맞는 것이 하나뿐일 때만 묻는다
    for (const e of [0, 1]) {
      if (like[e]!.some((n) => n > 0) || !like[1 - e]!.some((n) => n >= SURE)) continue;
      const faces = kept.picks.map((p) => (e ? p.to : p.own));
      const alike = files.flatMap((f, i) => (like[e]![i] === 0 && like[1 - e]![i]! < SURE && faces.filter((x) => !trace(x, f).shift.length).length * 2 >= faces.length ? [i] : []));
      if (alike.length === 1) like[e]![alike[0]!] = 1;
    }
    let best: typeof found = [];
    for (const [i, a] of like[0]!.entries())
      for (const [j, b] of a > 0 ? like[1]!.entries() : []) {
        if (b <= 0 || i === j) continue;
        const [own, to] = i > j ? [i, j] : [j, i];
        const sure = Math.min(a, b) >= SURE || agreed.has(agreeOf(files[own]!, files[to]!, kept));
        const rank = (sure ? 100 : 0) + a + b;
        const one = { kept, turned: i < j, i: own, j: to, like: (i > j ? [a, b] : [b, a]) as [number, number], sure, rank };
        if (!best.length || rank > best[0]!.rank) best = [one];
        else if (rank === best[0]!.rank) best.push(one);
      }
    if (best.length === 1) found.push(best[0]!);
    else if (best[0]?.sure) twins.push({ kept, files: [...new Set(best.flatMap((x) => [x.i, x.j]))].filter((i) => !best.every((x) => x.i === i || x.j === i)).map((i) => files[i]!) });
    else if (like.some((l) => l.some((n) => n >= SURE))) absent.push(kept);
  }
  const links: PastLink[] = [];
  for (const { kept, turned, i, j, like, sure } of found.sort((a, b) => b.rank - a.rank)) {
    const [own, to] = [files[i]!, files[j]!];
    const was = turned ? flip(kept) : kept;
    const here = links.filter((l) => l.own === own && l.to === to);
    const older = here.find((l) => kin(l.was.own, was.own) && kin(l.was.to, was.to));
    if (older && sure) older.more.push(kept);
    if (older || here.some((l) => l.sure && l.was.used?.includes(keyOf(kept)))) continue;
    links.push({ was, kept, own, to, like, sure, more: [], picks: was.picks.map((p) => ({ was: p, own: trace(p.own, own), to: trace(p.to, to) })) });
  }
  // 한 층을 둘 이상과 짝지은 것(거꾸로 겹쳤거나, 때마다 다른 파일의 층과 짝지은 것)은 어느 것인지 모른다
  const claims = new Map<string, { p: PastPick; to: string }[]>();
  for (const { own, to, sure, picks } of links)
    for (const p of sure ? picks : [])
      if (usable(p)) {
        const at = `${own.key}#${p.own.now!.id}`;
        claims.set(at, [...(claims.get(at) ?? []), { p, to: `${to.key}#${p.to.now!.id}${p.was.apart ? '!' : ''}` }]);
      }
  for (const same of claims.values()) if (same.some((x) => x.to !== same[0]!.to)) for (const { p } of same) p.many = true;
  return { links, twins, absent };
}

const label = (f: MergeFace): string => f.name || `#${f.id}`;
/** 찾은 짝을 고르기에 넣을 것으로 */
export function pickOf({ was }: PastPick, to: MergeFace, file: PastFile): MergePick {
  const key = `${file.key}#${to.id}`;
  const hall = to.rank === 'storey' ? {} : { hall: true };
  return was.apart ? { to: '', name: '', rival: key, ...hall } : { to: key, name: `${label(to)} · ${file.name}`, ...(was.over ? { over: true } : {}), ...hall };
}

/** 지금 연 파일과 그 고르기 */
export interface PastState {
  file: PastFile;
  picks: MergePicks;
  /** 사람이 고르거나 푼 것 */
  mine: ReadonlySet<ExpressId>;
  /** 간직한 것에서 넣은 것 */
  past: MergePicks;
}
const faceOf = ({ rank, guid, name, at, house }: MergeFace): Face => ({ rank, guid, name, at: at.map((v) => (Number.isFinite(v) ? Number(v.toFixed(6)) : null)), house });
const markOf = (f: PastFile): Mark => ({ name: f.name, guids: [...f.guids] });

/**
 * 지금 고른 것을 적은 새 목록. 바뀐 것이 없으면 받은 목록 그대로다. 지금 파일에서 찾지 못했거나 쓰지 않은 짝은 그대로 남기고,
 * dropped면(되돌린 채 저장했으면) 되돌린 짝은 지운다. 이름과 GlobalId가 같은 파일이 둘 이상이면 다음에 어느 것인지 알 수 없어 적지 않는다
 */
export function renew(list: readonly KeptLink[], states: readonly PastState[], join: readonly MergeRank[], agreed: ReadonlySet<string>, dropped: boolean): readonly KeptLink[] {
  const files = states.map((s) => s.file);
  const at = new Map(files.map((f, i) => [f.key, i]));
  const pairs = new Map<string, { i: number; j: number; links: PastLink[]; picks: KeptPick[] }>();
  const pair = (i: number, j: number): { links: PastLink[]; picks: KeptPick[] } => pairs.get(`${i} ${j}`) ?? pairs.set(`${i} ${j}`, { i, j, links: [], picks: [] }).get(`${i} ${j}`)!;
  for (const link of recall(list, files, agreed).links) if (link.sure) pair(at.get(link.own.key)!, at.get(link.to.key)!).links.push(link);
  const twin = twinsOf(files);
  for (const [i, { file, picks }] of states.entries())
    for (const [id, p] of picks) {
      const key = p.to || p.rival || '';
      const j = at.get(fileOf(key));
      const [own, to] = [file.ids.get(id), files[j ?? -1]?.ids.get(Number(key.slice(key.lastIndexOf('#') + 1)))];
      if (!key || j === undefined || !own || !to || twin.has(file) || twin.has(files[j]!)) continue;
      pair(i, j).picks.push({ own: faceOf(own), to: faceOf(to), ...(p.to ? (p.over ? { over: true } : {}) : { apart: true }) });
    }
  const [gone, fresh] = [new Set<KeptLink>(), [] as KeptLink[]];
  for (const { i, j, links, picks } of pairs.values()) {
    const { picks: now, mine, past } = states[i]!;
    const rest = links.flatMap((l) => l.picks).filter(({ own }) => {
      const id = own.now?.id;
      return id === undefined || !(now.has(id) || mine.has(id) || (dropped && past.has(id)));
    });
    // 이름이 다른 파일과 지은 것은 그 파일들을 다시 열 때 쓰도록 남기고, 여기에 옮겨 적었다고만 한다
    const [here, away] = [links.filter((l) => kin(l.was.own, files[i]!) && kin(l.was.to, files[j]!)), links.filter((l) => !(kin(l.was.own, files[i]!) && kin(l.was.to, files[j]!)))];
    const used = [...new Set([...links.flatMap((l) => l.was.used ?? []), ...away.map((l) => keyOf(l.kept))])];
    const next: KeptLink = { own: markOf(files[i]!), to: markOf(files[j]!), beside: files.filter((_, k) => k !== i && k !== j).map((f) => f.name), join: [...join], ...(used.length ? { used } : {}), picks: [...picks, ...rest.map((p) => p.was)] };
    if (links.length === 1 && here[0] && next.picks.length && !here[0].more.length && JSON.stringify(next) === JSON.stringify(here[0].was)) continue;
    for (const l of here) for (const old of [l.kept, ...l.more]) gone.add(old);
    if (next.picks.length) fresh.push(next);
  }
  return gone.size || fresh.length ? [...fresh, ...list.filter((l) => !gone.has(l))].slice(0, MOST) : list;
}
/** 간직한 짝 하나를 뺀 목록. 뒤집어 본 짝이어도 된다 */
export function without(list: readonly KeptLink[], kept: KeptLink, { was }: PastPick): readonly KeptLink[] {
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const hit = (p: KeptPick): boolean => (same(p.own, was.own) && same(p.to, was.to)) || (same(p.own, was.to) && same(p.to, was.own));
  return list.flatMap((l) => (same(l, kept) ? (l.picks.every(hit) ? [] : [{ ...l, picks: l.picks.filter((p) => !hit(p)) }]) : [l]));
}
/** 이름과 GlobalId가 같은 다른 파일이 함께 있는 파일들 */
export function twinsOf(files: readonly PastFile[]): Set<PastFile> {
  const same = new Map<string, PastFile[]>();
  for (const f of files) same.set(plain(f.name), [...(same.get(plain(f.name)) ?? []), f]);
  return new Set([...same.values()].flatMap((l) => (l.length > 1 ? l.filter((f) => l.some((g) => g !== f && likeness(markOf(f), g, []) >= SURE)) : [])));
}

const text = (...xs: unknown[]): boolean => xs.every((x) => typeof x === 'string');
const RANK = ['site', 'building', 'storey'];
const texts = (x: unknown): boolean => Array.isArray(x) && text(...x);
const faced = (x: Partial<Face> | undefined): boolean => !!x && text(x.guid, x.name, x.house) && RANK.includes(x.rank!) && Array.isArray(x.at) && x.at.length === (x.rank === 'storey' ? 1 : 3) && x.at.every((v) => v === null || Number.isFinite(v));
const marked = (x: Partial<Mark> | undefined): boolean => !!x && text(x.name) && texts(x.guids);
const sound = (x: Partial<KeptLink> | null): x is KeptLink =>
  marked(x?.own) && marked(x?.to) && texts(x?.beside) && Array.isArray(x?.join) && x.join.every((r) => RANK.includes(r)) && (x.used === undefined || texts(x.used)) && Array.isArray(x.picks) && x.picks.length > 0 && x.picks.every((p) => faced(p?.own) && faced(p?.to) && p.own.rank === p.to.rank);

/** 다른 기기나 브라우저로 옮길 파일의 글(69차) */
export const packPairs = (list: readonly KeptLink[]): string => JSON.stringify({ 'opencad-ifc': 1, picks: list }, null, 1);
/** 그 글을 읽는다. 짝을 저장한 파일이 아니면 null, bad는 깨져서 뺀 파일 쌍의 수 */
export function unpackPairs(text: string): { list: KeptLink[]; bad: number } | null {
  let x: { 'opencad-ifc'?: unknown; picks?: unknown } | null;
  try {
    x = JSON.parse(text.replace(/^\ufeff/, '')) as typeof x;
  } catch {
    return null;
  }
  if (!x?.['opencad-ifc'] || !Array.isArray(x.picks)) return null;
  const list = (x.picks as unknown[]).filter((l) => sound(l as Partial<KeptLink> | null)) as KeptLink[];
  return { list, bad: x.picks.length - list.length };
}

/** 이름이 같고 GlobalId가 절반 넘게 같다: 「구조.ifc」 같은 흔한 이름은 다른 프로젝트에도 있다 */
const sameMark = (a: Mark, b: Mark): boolean => {
  if (!named(a, b)) return false;
  const own = new Set(a.guids);
  const shared = b.guids.filter((g) => own.has(g)).length;
  return shared > 0 && shared * 2 >= Math.min(own.size, b.guids.length);
};
const sameFace = (a: Face, b: Face): boolean => a.rank === b.rank && (a.guid || b.guid ? a.guid === b.guid : named(a, b) && JSON.stringify(a.at) === JSON.stringify(b.at));
export interface Brought {
  list: KeptLink[];
  /** 새로 생긴 짝과, 같은 층의 앞 짝을 바꾼 것, 100쌍을 넘어 버린 파일 쌍의 수 */
  fresh: number;
  swapped: number;
  cut: number;
}
/** 불러온 짝을 간직한 것에 합친다. 같은 두 파일의 것이면 한데 모으되 같은 층에는 불러온 짝을 쓴다. 불러온 것이 새것이다 */
export function bringPairs(list: readonly KeptLink[], brought: readonly KeptLink[]): Brought {
  let left = [...list];
  let [fresh, swapped] = [0, 0];
  const made = brought.map((b): KeptLink => {
    const old = left.flatMap((l) => (sameMark(l.own, b.own) && sameMark(l.to, b.to) ? [{ l, was: l }] : sameMark(l.own, b.to) && sameMark(l.to, b.own) ? [{ l, was: flip(l) }] : []));
    left = left.filter((l) => !old.some((o) => o.l === l));
    const had = old.flatMap((o) => o.was.picks);
    for (const p of b.picks) {
      const own = had.filter((q) => sameFace(q.own, p.own));
      if (!own.length) fresh++;
      else if (!own.some((q) => sameFace(q.to, p.to) && !q.apart === !p.apart)) swapped++;
    }
    const rest = had.filter((q) => !b.picks.some((p) => sameFace(p.own, q.own)));
    return rest.length ? { ...b, join: [...new Set([...b.join, ...old.flatMap((o) => o.was.join)])], picks: [...b.picks, ...rest] } : b;
  });
  const all = [...made, ...left];
  return { list: all.slice(0, MOST), fresh, swapped, cut: Math.max(0, all.length - MOST) };
}

export class PastPairs {
  private list: readonly KeptLink[] = [];
  /** 마지막에 적은 것이 저장됐는가. 아니면 이 탭에만 있다 */
  kept = true;

  /** 간직한 것들(새것부터). 다른 탭이 그사이 적은 것도 보게 늘 다시 읽는다. 깨진 것은 뺀다 */
  all(): readonly KeptLink[] {
    if (!this.kept) return this.list;
    try {
      const x: unknown = JSON.parse(safeLocalStorage()?.getItem(KEY) ?? '[]');
      return (this.list = Array.isArray(x) ? x.filter(sound) : []);
    } catch {
      return (this.list = []);
    }
  }

  put(list: readonly KeptLink[]): void {
    this.list = list;
    try {
      const store = safeLocalStorage();
      if (list.length) store?.setItem(KEY, JSON.stringify(list));
      else store?.removeItem(KEY);
      this.kept = !!store;
    } catch {
      this.kept = false;
    }
  }
}
