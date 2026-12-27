/**
 * 방마다의 결로(117차)에 사용자가 넣는 값(순수 — DOM 없음): 방의 갈래마다의 온도와 상대습도, 땅의 온도와 습도, 온도를 셈할 방의 환기, 이음의 찬 겉의 값. 셈은 roomdewjobs.ts, 표와 그림은 roomdewsheet.ts, 넣는 칸은 roomdewdlg.ts.
 *
 * - 밖의 온도와 습도, 재료의 습기 저항은 결로 보기(113차 — dewbook.ts)에, 열전도율과 표면 열저항과 공기층은 열관류율 표(104차 — thermbook.ts)에 넣은 것을 함께 쓴다
 * - 방은 표로 넣는다: 한 줄에 이름이나 번호, 온도, 상대습도. 표 계산에서 붙여 넣어도 된다. 온도와 습도는 수 하나이거나 1월부터의 열두 수다. 온도 자리에 「=」를 넣으면 난방하지 않는 방이고, 둘레로 드나드는 열에서 온도를 셈한다. 습도는 그 온도에서의 것이다
 * - 이름이나 번호가 꼭 같은 줄이 먼저고, 없으면 방의 이름에 든 낱말 가운데 가장 긴 줄이다(「욕실」과 「욕실 앞 복도」). 어느 줄에도 맞지 않으면 「*」의 줄이고, 그것도 없으면 모르는 방이다: 앱이 짐작하지 않는다
 * - 이음의 값은 온도 계수 f다: 겉의 온도 = 밖 + f × (방 − 밖). 열교 카탈로그나 셈 프로그램에서 읽은 것을 넣는다. 넣지 않은 이음은 보지 않고 그렇다고 말한다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 파일에는 적지 않는다
 */
import { airsIn, airText } from './dewbook';
import { safeLocalStorage } from './theme';
import { SEAMS, type Seam } from './thermbook';

const KEY = 'opencad-ifc.roomdew';
/** 방의 갈래 하나. t가 null이면 둘레에서 셈한다 */
export interface RoomAir {
  word: string;
  t: number[] | null;
  h: number[];
}
export interface RoomDewSet {
  rooms?: RoomAir[];
  earthT?: number[];
  /** 넣지 않으면 땅에 닿은 면의 속은 모른다 */
  earthH?: number[];
  /** 온도를 셈할 방의 환기 횟수(1/h) */
  change?: number;
  f?: Partial<Record<Seam, number>>;
}

const plain = (s: string): string => s.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
export type RowLack = 'cells' | 'count' | 'number' | 'range' | 'twice';
/** 넣은 표를 읽는다. 읽지 못한 줄이 있으면 그 줄(1부터)과 까닭 */
export function roomRows(text: string): RoomAir[] | { line: number; why: RowLack } {
  const out: RoomAir[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const at = { line: i + 1 };
    let cells = raw.split(/[\t|]/).map((c) => c.trim());
    if (cells.length < 2) {
      // 칸을 나누지 않고 적은 줄: 끝의 두 낱말이 온도와 습도다
      const words = raw.trim().split(/\s+/);
      if (words.length < 3) return { ...at, why: 'cells' };
      cells = [words.slice(0, -2).join(' '), ...words.slice(-2)];
    }
    const word = cells[0]!;
    const rest = cells.slice(1).filter(Boolean);
    const own = rest[0] === '=';
    const values = own ? rest.slice(1) : rest;
    // 표 계산의 한 줄: 온도 열두 칸과 습도 열두 칸
    const pair = own ? (values.length === 1 || values.length === 12 ? [values.join(' ')] : []) : values.length === 2 ? values : values.length === 24 ? [values.slice(0, 12).join(' '), values.slice(12).join(' ')] : [];
    if (!word || !pair.length) return { ...at, why: rest.length < 2 ? 'cells' : 'count' };
    const read = pair.map((v, k) => airsIn(own || k ? 'inH' : 'inT', v));
    for (const r of read) if (!Array.isArray(r)) return { ...at, why: r.why };
    if (out.some((r) => plain(r.word) === plain(word))) return { ...at, why: 'twice' };
    out.push({ word, t: own ? null : (read[0] as number[]), h: read.at(-1) as number[] });
  }
  return out;
}
/** 표의 글로 되돌린다 */
export const rowsText = (rows: readonly RoomAir[] | undefined): string => (rows ?? []).map((r) => [r.word, r.t ? airText(r.t) : '=', airText(r.h)].join('\t')).join('\n');

/** 그 방의 줄 */
export function airFor(rows: readonly RoomAir[] | undefined, { number, name }: { number: string; name: string }): RoomAir | undefined {
  const own = [number, name, [number, name].filter(Boolean).join(' ')].map(plain).filter(Boolean);
  const list = (rows ?? []).map((row) => ({ row, word: plain(row.word) }));
  const same = list.find(({ word }) => own.includes(word));
  if (same) return same.row;
  const inside = list.filter(({ word }) => word !== '*' && own.some((s) => s.includes(word))).sort((a, b) => b.word.length - a.word.length)[0];
  return (inside ?? list.find(({ word }) => word === '*'))?.row;
}

const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const airs = (key: 'inT' | 'inH', v: unknown): number[] | undefined => ((r) => (Array.isArray(r) ? r : undefined))(Array.isArray(v) && v.every(real) ? airsIn(key, airText(v)) : undefined);
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function roomDewSetOf(x: unknown): RoomDewSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const rooms = (Array.isArray(f.rooms) ? f.rooms : []).flatMap((r: unknown): RoomAir[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const [t, h] = [o.t === null ? null : airs('inT', o.t), airs('inH', o.h)];
    return typeof o.word === 'string' && o.word.trim() && t !== undefined && h ? [{ word: o.word.trim(), t, h }] : [];
  });
  const [earthT, earthH] = [airs('inT', f.earthT), airs('inH', f.earthH)];
  const own = (f.f && typeof f.f === 'object' ? f.f : {}) as Record<string, unknown>;
  const seams = Object.fromEntries(SEAMS.flatMap((s) => ((v) => (real(v) && v >= 0 && v <= 1 ? [[s, v]] : []))(own[s]))) as Partial<Record<Seam, number>>;
  return { ...(rooms.length ? { rooms } : {}), ...(earthT ? { earthT } : {}), ...(earthH ? { earthH } : {}), ...(real(f.change) && f.change >= 0 ? { change: f.change } : {}), ...(Object.keys(seams).length ? { f: seams } : {}) };
}
export function readRoomDew(): RoomDewSet {
  try {
    return roomDewSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepRoomDew(of: RoomDewSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
