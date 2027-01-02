/**
 * 비계의 물량과 자리(131차)에 사용자가 넣는 값(순수 — DOM 없음): 벽에서 떨어지는 거리, 비계의 폭, 기둥의 간격, 단의 높이, 맨 위가 더 올라가는 높이, 묶는 간격, 발판을 까는 단, 땅의 높이, 곧게 지나갈 들쭉날쭉, 없는 것으로 볼 것, 세우지 않을 면. 모으는 것은 scafjobs.ts, 도형은 scafgauge.ts, 표와 그림은 scafsheet.ts, 넣는 칸은 scafdlg.ts.
 *
 * - 앱은 이 값들을 정하지 않는다: 앞의 다섯과 땅의 높이가 비었으면 셈하지 않고 무엇이 비었는지 말한다. 땅의 높이는 모형에 대지의 형상이 있으면 그것을 쓰고, 넣은 것은 형상이 없는 데에서만 쓴다
 * - 묶는 간격이나 발판을 까는 단이 비었으면 그것만 세지 않고 말한다
 * - 길이는 m(피트 파일은 ft)로 넣고 m로 간직한다. 땅의 높이는 층의 높이와 같은 기준이고, 세우지 않을 면은 그 면의 한 점(파일의 좌표)으로 적어 번호가 달라져도 그 면이다
 * - 층마다 세우고 헐 날(132차)은 「층 | 세우는 날 | 허는 날 | 동」의 줄로, 안쪽 비계는 「방 | 꼴 | 세우는 날 | 허는 날」의 줄로 넣는다. 날은 앱이 짐작하지 않는다: 비우면 공정표에서 가져올 일의 이름을 넣었을 때만 그 일의 날이다. 허는 날도 서 있는 날이다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { plain } from './checkbook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.scaffolds';
export const SCAF_MUST = ['gap', 'deep', 'bay', 'lift', 'above'] as const;
export const SCAF_MAY = ['tieX', 'tieY', 'jog'] as const;
export type ScafLength = (typeof SCAF_MUST)[number] | (typeof SCAF_MAY)[number];
export type ScafSet = Partial<Record<ScafLength, number>> & {
  /** 몇 단마다 발판을 까는지(맨 위부터) */
  plank?: number;
  ground?: number;
  /** 없는 것으로 볼 것의 말(클래스 · 이름 · 형식) */
  skip?: string;
  off?: [number, number, number][];
  /** 층마다 세우고 헐 날(132차). 같은 층을 여러 줄로 넣으면 모두 더한 날들이다 */
  days?: ScafDayRow[];
  /** 공정표에서 날을 가져올 일의 이름에 든 말: 그 층의 일이 처음 시작할 때 세우고, 마지막으로 끝날 때 헌다 */
  upTask?: string;
  downTask?: string;
  /** 안쪽 비계를 세울 방들 */
  rooms?: ScafRoomRow[];
  /** 천장에서 발판까지 비울 높이, 이보다 높은 방에만(m) */
  work?: number;
  tall?: number;
};
export interface ScafDayRow {
  /** 층의 이름들(쉼표로). *면 모든 층 */
  floor: string;
  from?: string;
  to?: string;
  /** 동의 이름. 없으면 모든 동 */
  lump?: string;
}
/** 방을 가득 채우거나(부피) 벽을 따라 두 줄로(넓이) */
export type RoomWay = 'full' | 'wall';
export interface ScafRoomRow {
  /** 번호 · 이름 · 층에 든 말들. *면 모든 방 */
  rooms: string;
  way: RoomWay;
  from?: string;
  to?: string;
}
/** 가장 큰 값들(m): 단위를 잘못 넣은 것을 알아챈다. 0을 넣을 수 있는 것은 떨어지는 거리와 더 올라가는 높이와 들쭉날쭉이다 */
export const SCAF_MOST: Readonly<Record<ScafLength, number>> = { gap: 5, deep: 5, bay: 10, lift: 6, above: 10, tieX: 50, tieY: 50, jog: 3 };
export const canZero = (k: ScafLength): boolean => k === 'gap' || k === 'above' || k === 'jog';
export const PLANKS = 50;
/** 방의 높이로 넣을 수 있는 가장 큰 값(m) */
export const HIGH = 100;
/** 다 채운 것 */
export type ScafRule = ScafSet & Record<(typeof SCAF_MUST)[number], number>;
export const filled = (s: ScafSet): s is ScafRule => SCAF_MUST.every((k) => s[k] !== undefined);

export type ScafBad = 'cells' | 'name' | 'way' | 'day' | 'order';
export type Misread = { line: number; why: ScafBad };
const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && ((d) => !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s)(new Date(`${s}T00:00:00Z`));
/** 칸 하나의 날. 비었거나 「-」면 없는 것이고, 날이 아니면 null */
const dayIn = (s: string): string | undefined | null => (!s || s === '-' ? undefined : ((m) => ((at) => (isDay(at) ? at : null))(m ? `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}` : ''))(/^(\d{4})\s?[-./년]\s?(\d{1,2})\s?[-./월]\s?(\d{1,2})\s?[.일]?$/.exec(s)));
function rowsIn<T>(text: string, read: (cells: string[]) => T | ScafBad): T[] | Misread {
  const out: T[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const got = read(raw.split(/[|\t]/).map((c) => c.normalize('NFKC').trim()));
    if (typeof got === 'string') return { line: i + 1, why: got as ScafBad };
    out.push(got);
  }
  return out;
}
/** 세우는 날과 허는 날의 두 칸 */
const spanIn = (a = '', b = ''): { from?: string; to?: string } | ScafBad => {
  const [from, to] = [dayIn(a), dayIn(b)];
  if (from === null || to === null) return 'day';
  return from && to && from > to ? 'order' : { ...(from ? { from } : {}), ...(to ? { to } : {}) };
};
/** 「층 | 세우는 날 | 허는 날 | 동」의 줄들 */
export const scafDayRows = (text: string): ScafDayRow[] | Misread => rowsIn<ScafDayRow>(text, ([floor = '', a, b, lump = '', ...rest]) => {
  const span = spanIn(a, b);
  if (rest.some(Boolean)) return 'cells';
  if (!floor) return 'name';
  return typeof span === 'string' ? span : { floor, ...span, ...(lump && lump !== '*' && lump !== '-' ? { lump } : {}) };
});
export const WAYS: Readonly<Record<RoomWay, readonly string[]>> = { full: ['가득', 'full', 'voll', '全面', '満堂', '满堂'], wall: ['벽', 'wall', 'wand', '壁', '墙'] };
/** 「방 | 가득 또는 벽 | 세우는 날 | 허는 날」의 줄들 */
export const scafRoomRows = (text: string): ScafRoomRow[] | Misread => rowsIn<ScafRoomRow>(text, ([rooms = '', kind = '', a, b, ...rest]) => {
  const span = spanIn(a, b);
  const way = (Object.keys(WAYS) as RoomWay[]).find((k) => WAYS[k].some((w) => plain(w) === plain(kind)));
  if (rest.some(Boolean)) return 'cells';
  if (!rooms) return 'name';
  if (!way) return 'way';
  return typeof span === 'string' ? span : { rooms, way, ...span };
});
const tailed = (l: readonly string[]): string => l.join(' | ').replace(/( \| -)+$/, '');
export const scafDayText = (rows: readonly ScafDayRow[] | undefined): string => (rows ?? []).map((r) => tailed([r.floor, r.from ?? '-', r.to ?? '-', r.lump ?? '-'])).join('\n');
export const scafRoomText = (rows: readonly ScafRoomRow[] | undefined, words: Readonly<Record<RoomWay, string>>): string => (rows ?? []).map((r) => tailed([r.rooms, words[r.way], r.from ?? '-', r.to ?? '-'])).join('\n');

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function scafSetOf(x: unknown): ScafSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const real = (v: unknown, most: number): v is number => typeof v === 'number' && Math.abs(v) <= most;
  const off = (Array.isArray(f.off) ? f.off : []).filter((p): p is [number, number, number] => Array.isArray(p) && p.length === 3 && p.every((v) => real(v, 1e8)));
  const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : []).flatMap((r: unknown) => (r && typeof r === 'object' ? [r as Record<string, unknown>] : []));
  const span = (r: Record<string, unknown>): { from?: string; to?: string } | null => ((a, b) => (a && b && a > b ? null : { ...(a ? { from: a } : {}), ...(b ? { to: b } : {}) }))(...(['from', 'to'].map((k) => (typeof r[k] === 'string' && isDay(r[k]) ? r[k] : undefined)) as [string | undefined, string | undefined]));
  const days = list(f.days).flatMap((r): ScafDayRow[] => ((s) => (text(r.floor) && s ? [{ floor: r.floor.trim(), ...s, ...(text(r.lump) ? { lump: r.lump.trim() } : {}) }] : []))(span(r)));
  const rooms = list(f.rooms).flatMap((r): ScafRoomRow[] => ((s) => (text(r.rooms) && (r.way === 'full' || r.way === 'wall') && s ? [{ rooms: r.rooms.trim(), way: r.way, ...s }] : []))(span(r)));
  return {
    ...(days.length ? { days } : {}), ...(rooms.length ? { rooms } : {}), ...Object.fromEntries((['upTask', 'downTask'] as const).flatMap((k) => (text(f[k]) ? [[k, f[k].trim()]] : []))),
    ...Object.fromEntries((['work', 'tall'] as const).flatMap((k) => (real(f[k], HIGH) && f[k] >= 0 ? [[k, f[k]]] : []))),
    ...Object.fromEntries([...SCAF_MUST, ...SCAF_MAY].flatMap((k) => ((v) => (real(v, SCAF_MOST[k]) && (v > 0 || (v === 0 && canZero(k))) ? [[k, v]] : []))(f[k]))),
    ...(Number.isInteger(f.plank) && real(f.plank, PLANKS) && f.plank > 0 ? { plank: f.plank } : {}), ...(real(f.ground, 1e4) ? { ground: f.ground } : {}),
    ...(typeof f.skip === 'string' && f.skip.trim() ? { skip: f.skip.trim() } : {}), ...(off.length ? { off } : {}),
  };
}
export function readScafs(): ScafSet {
  try {
    return scafSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepScafs(of: ScafSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
