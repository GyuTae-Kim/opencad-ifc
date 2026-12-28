/**
 * 방과 방 사이의 소리(118차)에 사용자가 넣는 값과, 파일에 적힌 글을 읽는 법(순수 — DOM 없음). 재는 것은 soundgauge.ts, 모으고 합치는 것은 soundjobs.ts, 표와 그림은 soundsheet.ts, 넣는 칸은 sounddlg.ts.
 *
 * - 벽 · 바닥 · 문 · 창의 종류마다 소리를 막는 값(dB) 하나와, 방의 갈래끼리 바라는 값의 표다. 어느 지수인지(Rw · STC · 현장에서 잰 값)는 앱이 바꾸지 않는다: 넣은 값끼리만 견준다
 * - 파일의 글(「Pset_WallCommon」 AcousticRating, buildingSMART IFC4.3에서 읽음: 나라의 건축 규정에 따른 분류이고 소리를 막는 정도를 지수로 적는 IfcLabel)은 수 하나로만 읽힐 때 쓴다. 범위(50-55)와 등급의 글자(A · 1급)는 읽지 않고 그대로 보인다. 앱은 무게나 두께에서 짐작하지 않는다
 * - 바라는 값의 줄은 앞뒤를 가리지 않는다. 두 이름이 꼭 같은 것 · 가장 긴 낱말 · 「*」의 차례로 고르고, 같은 정도로 맞는 줄이 둘이면 큰 값을 쓴다(결정 2026-12-28 — 원칙: 막는다고 틀리게 말하지 않는다)
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 파일에는 적지 않는다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.sound';
/** 바라는 값 한 줄 */
export interface SoundWant {
  a: string;
  b: string;
  db: number;
}
export interface SoundSet {
  /** 종류의 열쇠(soundjobs.ts kindKey)마다 넣은 dB */
  given?: Record<string, number>;
  wants?: SoundWant[];
}
/** 넣을 수 있는 값(dB) */
export const DB_SPAN = [1, 100] as const;

const plain = (s: string): string => s.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
/** 수 앞에 올 수 있는 지수의 이름과, 뒤에 올 수 있는 스펙트럼 보정 */
const INDEX = /^(?:r['’]?\s?w|r['’]?\s?a|d\s?_?n\s?t?\s?,?\s?w|f?stc|a?stc|oitc|nic|nnic|al,?w|schalldämm(?:maß|wert)|차음(?:성능|값)?|音響透過損失|隔声量?)(?:\s?\+\s?c(?:tr)?)?\s*[:=]?\s*/i;
const VALUE = /^(?:(?:≥|>=|min\.?|mind\.?|적어도)\s*)?(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:db(?:\s?\(a\))?)?\s*(?:\(\s*[-–−+\d;,.\s]*\))?(?:\s*(?:이상|以上))?$/i;
/** 글에서 dB. 수 하나로만 읽히지 않으면 undefined */
export function decibelsOf(text: string): number | undefined {
  const got = VALUE.exec(text.normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 80).replace(INDEX, ''));
  const v = got ? Number(got[1]!.replace(',', '.')) : NaN;
  return v >= DB_SPAN[0] && v <= DB_SPAN[1] ? v : undefined;
}

export type WantLack = 'cells' | 'number' | 'range' | 'twice';
/** 넣은 표를 읽는다. 읽지 못한 줄이 있으면 그 줄(1부터)과 까닭 */
export function wantRows(text: string): SoundWant[] | { line: number; why: WantLack } {
  const out: SoundWant[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const cells = raw.split(/[\t|]/).map((c) => c.trim());
    const line = i + 1;
    const [a, b, v, ...more] = cells;
    if (!a || !b || !v || more.some(Boolean)) return { line, why: 'cells' };
    const db = /^\d{1,3}([.,]\d{1,2})?$/.test(v) ? Number(v.replace(',', '.')) : NaN;
    if (!Number.isFinite(db)) return { line, why: 'number' };
    if (db < DB_SPAN[0] || db > DB_SPAN[1]) return { line, why: 'range' };
    const same = (x: SoundWant): boolean => (plain(x.a) === plain(a) && plain(x.b) === plain(b)) || (plain(x.a) === plain(b) && plain(x.b) === plain(a));
    if (out.some(same)) return { line, why: 'twice' };
    out.push({ a, b, db });
  }
  return out;
}
export const wantsText = (rows: readonly SoundWant[] | undefined): string => (rows ?? []).map((r) => [r.a, r.b, r.db].join('\t')).join('\n');

interface Named {
  number: string;
  name: string;
}
/** 낱말이 방에 얼마나 맞는지: 꼭 같음 · 든 낱말의 길이 · 「*」. 맞지 않으면 -1 */
function fit(word: string, { number, name }: Named): number {
  const own = [number, name, [number, name].filter(Boolean).join(' ')].map(plain).filter(Boolean);
  const w = plain(word);
  return own.includes(w) ? 1e6 + w.length : w === '*' ? 0 : own.some((s) => s.includes(w)) ? w.length : -1;
}
/** 두 방의 줄 */
export function wantFor(rows: readonly SoundWant[] | undefined, p: Named, q: Named): SoundWant | undefined {
  let best: { row: SoundWant; rank: number } | undefined;
  for (const row of rows ?? []) for (const [a, b] of [[p, q], [q, p]] as const) {
    const [x, y] = [fit(row.a, a), fit(row.b, b)];
    if (x < 0 || y < 0) continue;
    const rank = x + y;
    if (!best || rank > best.rank || (rank === best.rank && row.db > best.row.db)) best = { row, rank };
  }
  return best?.row;
}

const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= DB_SPAN[0] && v <= DB_SPAN[1];
/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function soundSetOf(x: unknown): SoundSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const given = Object.entries(f.given && typeof f.given === 'object' ? f.given : {}).filter((e): e is [string, number] => real(e[1]));
  const wants = (Array.isArray(f.wants) ? f.wants : []).flatMap((r: unknown): SoundWant[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    return typeof o.a === 'string' && typeof o.b === 'string' && o.a.trim() && o.b.trim() && real(o.db) ? [{ a: o.a.trim(), b: o.b.trim(), db: o.db }] : [];
  });
  return { ...(given.length ? { given: Object.fromEntries(given) } : {}), ...(wants.length ? { wants } : {}) };
}
export function readSound(): SoundSet {
  try {
    return soundSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepSound(of: SoundSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}

/** 넓이마다 막는 값에서 합친 값: 지나가는 비율(10^(−dB/10))을 넓이로 고르게 한 것 */
export const passed = (parts: readonly { area: number; db: number }[]): number => parts.reduce((s, p) => s + p.area * 10 ** (-p.db / 10), 0);
export const combined = (parts: readonly { area: number; db: number }[]): number => -10 * Math.log10(passed(parts) / parts.reduce((s, p) => s + p.area, 0));
/** 0.1 dB까지 적은 글의 수: 모자란 것이 꼭 맞는 것으로 보이지 않게 내린다 */
export const downTenth = (v: number): number => Math.floor(v * 10 + 1e-6) / 10;
