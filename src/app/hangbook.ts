/**
 * 덕트·배관 행거(126차)에 사용자가 넣는 값(순수 — DOM 없음): 종류와 크기마다 가장 먼 간격, 끝과 이음쇠에서의 거리, 달 수 있는 데, 달대의 가장 긴 길이, 보지 않을 것들. 자리를 놓는 셈은 hanggauge.ts, 위를 보는 셈은 hangtop.ts, 모으는 것은 hangjobs.ts, 표와 그림은 hangsheet.ts, 넣는 칸은 hangdlg.ts.
 *
 * - 앱은 간격도 거리도 정하지 않는다. 간격이나 끝의 거리가 비었으면 셈하지 않고 무엇이 비었는지 말한다
 * - 줄은 「무엇 | 크기 | 눕힌 관의 간격 | 세운 관의 간격」이고 앞의 줄부터 맞춰 본다. 「무엇」은 덕트 · 배관 · 전선관 · 트레이 같은 갈래의 말(다섯 언어)이거나, 이름 · 형식 · 재료 · 계통에 든 말이다. *는 모두다
 * - 크기는 「-50」 · 「50-100」 · 「100-」 · 「50」이고 두 끝을 품는다. 그려진 것의 바깥 크기이며 둥글면 지름, 아니면 긴 변이다. 0.5 mm까지 봐준다
 * - 무게(130차): 1 m의 무게를 넣거나 벽의 두께와 재료의 단위 무게와 속에 찬 것의 단위 무게를 넣으면 그려진 크기에서 낸다. 피트 파일은 lb/ft · lb/ft³이고 간직하는 것은 kg/m · kg/m³ · m다. 케이블 트레이는 막힌 단면이 아니라 두께로 내지 않는다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
import { plain, wordsOf } from './checkbook';
import { num, spanOf } from './reachbook';
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.hangers';
export type HangKind = 'duct' | 'pipe' | 'conduit' | 'tray';
export const HANG_KINDS: readonly HangKind[] = ['duct', 'pipe', 'conduit', 'tray'];
export const KIND_WORDS: Readonly<Record<HangKind, string>> = { duct: '덕트', pipe: '배관', conduit: '전선관', tray: '케이블 트레이' };
/** 한 줄(m) */
export interface HangRow {
  what: string;
  /** 이 크기부터, 이 크기까지 */
  from?: number;
  to?: number;
  /** 눕힌 관과 세운 관의 가장 먼 간격 */
  gap?: number;
  rise?: number;
}
/** 무게의 한 줄(130차): 1 m의 무게(kg/m)나, 벽의 두께(m)와 재료 · 속의 단위 무게(kg/m³). most는 행거 하나가 받아도 되는 무게(kg) */
export interface LoadRow extends Pick<HangRow, 'what' | 'from' | 'to'> {
  kgm?: number;
  wall?: number;
  stuff?: number;
  fill?: number;
  most?: number;
}
export interface HangSet {
  rows?: HangRow[];
  /** 열린 끝과 기기에서 첫 행거까지 가장 먼 거리 */
  tip?: number;
  /** 이음쇠에서 첫 행거까지 가장 먼 거리. 없으면 이음쇠를 지나는 사이만 본다 */
  bend?: number;
  /** 이음쇠와 끝에서 띄울 거리 */
  near?: number;
  /** 두 이음쇠 사이가 이보다 짧은 토막에는 달지 않는다 */
  short?: number;
  /** 바닥판의 밑 · 보의 밑에 달지 않는다 */
  noSlab?: true;
  noBeam?: true;
  /** 보의 옆면에서 이만큼 안이면 보의 옆에 단다 */
  side?: number;
  /** 달대가 가장 길어도 되는 길이 */
  most?: number;
  /** 달대의 둘레에 비울 거리. 없으면 ROOM */
  room?: number;
  /** 천장판은 뚫고 올라간다 */
  pierce?: true;
  /** 막는 것으로 보지 않을 것, 달지 않을 관, 그려진 행거의 이름에 든 말 */
  skip?: string;
  leave?: string;
  drawn?: string;
  /** 한 달대에 묶을 것(127차): 한 줄에 한 묶음, 관의 이름이나 계통에 든 말들. 옆면의 사이와 밑면의 높이 차가 이 안인 것만 */
  ties?: string[];
  beside?: number;
  level?: number;
  /** 관마다의 무게, 밸브와 이음쇠처럼 따로 무거운 것(kg), 행거 하나와 가로대 하나가 받아도 되는 무게(kg) — 130차 */
  loads?: LoadRow[];
  hefts?: { what: string; kg: number }[];
  bear?: number;
  bearTie?: number;
}
/** 무게의 단위 */
export interface HeftUnit {
  heavy: string;
  kg: number;
  per: string;
  kgm: number;
  dense: string;
  kgm3: number;
}
const LB = 0.45359237;
export const heftUnit = (feet: boolean): HeftUnit => (feet ? { heavy: 'lb', kg: LB, per: 'lb/ft', kgm: LB / 0.3048, dense: 'lb/ft³', kgm3: LB / 0.3048 ** 3 } : { heavy: 'kg', kg: 1, per: 'kg/m', kgm: 1, dense: 'kg/m³', kgm3: 1 });
/** 달대의 둘레에 비울 거리의 처음 값(m): 스스로 정했다 */
export const ROOM = 0.02;
/** 그려진 행거를 알아보는 말의 처음 값(다섯 언어를 함께 — 화면의 글이 아니라 옮기지 않는다) */
export const DRAWN = /행거, 달대, 지지대, hanger, pipe support, duct support, abhängung, aufhängung, rohrschelle, ハンガー, 吊り金具, 支持金物, 吊架, 支架/.source;
export const LONGS = ['tip', 'bend', 'near', 'short', 'side', 'most', 'room', 'beside', 'level'] as const;
/** 가장 긴 값(m): 단위를 잘못 넣은 것을 알아챈다 */
const FAR = 200;
const ALIKE = 5e-4;
/** 가장 큰 무게(kg · kg/m · kg/m³) */
const HEAVY = 1e5;
const WORDS: Readonly<Record<HangKind, RegExp>> = {
  duct: /^(덕트|ducts?|kanäle?|luftkanäle?|kanal|luftkanal|ダクト|风管|風管)$/i,
  pipe: /^(배관|관|파이프|pipes?|piping|rohre?|rohrleitung(en)?|配管|管道|水管)$/i,
  conduit: /^(전선관|conduits?|elektrorohre?|leerrohre?|電線管|电线管|線管|导管)$/i,
  tray: /^(트레이|케이블 ?트레이|케이블 ?래더|(cable ?)?(trays?|ladders?|trunkings?)|kabelrinnen?|kabeltrassen?|kabelkanäle?|ケーブルラック|ケーブルトレイ|桥架|电缆桥架|线槽|電纜架)$/i,
};
/** 줄의 「무엇」이 이것에 맞는지. 갈래의 말은 갈래만 본다: 「관」이 「전선관」에 맞지 않게 */
const fits = (what: string, kind: HangKind | undefined, words: string): boolean => what.trim() === '*' || ((own) => wordsOf(what).some((w) => ((k) => (k ? k === kind : own.includes(w)))(HANG_KINDS.find((x) => WORDS[x].test(w)))))(plain(words));
/** 이 관에 쓸 줄. 없으면 undefined */
export const rowFor = <R extends Pick<HangRow, 'what' | 'from' | 'to'>>(rows: readonly R[] | undefined, { kind, size, words }: { kind: HangKind | undefined; size: number; words: string }): R | undefined => rows?.find((r) => size >= (r.from ?? 0) - ALIKE && size <= (r.to ?? Infinity) + ALIKE && fits(r.what, kind, words));

export type HangLack = 'cells' | 'size' | 'gap' | 'blank' | 'twice' | 'load' | 'most';
/** 넣은 표를 읽는다. unit은 칸의 길이 단위(m) */
export function hangRows(text: string, unit: number): HangRow[] | { line: number; why: HangLack } {
  const out: HangRow[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const at = { line: i + 1 };
    const [what = '', size = '', ...gaps] = raw.split(/[|\t]/).map((c) => c.normalize('NFKC').trim());
    while (gaps.length && !gaps.at(-1)) gaps.pop();
    if (!what || gaps.length > 2) return { ...at, why: 'cells' };
    const lone = num(size) * unit;
    const span = Number.isFinite(lone) && lone > 0 ? { near: lone, far: lone } : spanOf(size, unit);
    if (span === null) return { ...at, why: 'size' };
    const [gap, rise] = gaps.map((c) => (!c || c === '-' ? undefined : num(c) * unit));
    if ([gap, rise].some((v) => v !== undefined && !(v > 0 && v <= FAR))) return { ...at, why: 'gap' };
    if (gap === undefined && rise === undefined) return { ...at, why: 'blank' };
    const row: HangRow = { what, ...(span?.near === undefined ? {} : { from: span.near }), ...(span?.far === undefined ? {} : { to: span.far }), ...(gap === undefined ? {} : { gap }), ...(rise === undefined ? {} : { rise }) };
    if (out.some((r) => plain(r.what) === plain(what) && r.from === row.from && r.to === row.to)) return { ...at, why: 'twice' };
    out.push(row);
  }
  return out;
}
const said = (v: number | undefined, unit: number, digits = 3): string => (v === undefined ? '' : String(Number((v / unit).toFixed(digits))));
export const spanText = ({ from, to }: Pick<HangRow, 'from' | 'to'>, unit: number): string => (from === undefined && to === undefined ? '*' : from === to ? said(from, unit) : `${said(from, unit)}-${said(to, unit)}`);
export const hangText = (rows: readonly HangRow[] | undefined, unit: number): string => (rows ?? []).map((r) => [r.what, spanText(r, unit), said(r.gap, unit), ...(r.rise === undefined ? [] : [said(r.rise, unit)])].join(' | ')).join('\n');

/** 「무엇 | 크기 | 1 m의 무게나 두께 x 재료 + 속 | 행거 하나의 허용」의 줄들 */
export function loadRows(text: string, unit: number, u: HeftUnit): LoadRow[] | { line: number; why: HangLack } {
  const out: LoadRow[] = [];
  const sane = (v: number, most = HEAVY): boolean => v > 0 && v <= most;
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    if (!raw.trim()) continue;
    const at = { line: i + 1 };
    const [what = '', size = '', heavy = '', allow = '', ...rest] = raw.split(/[|\t]/).map((c) => c.normalize('NFKC').trim());
    if (!what || !heavy || rest.some(Boolean)) return { ...at, why: 'cells' };
    const lone = num(size) * unit;
    const span = Number.isFinite(lone) && lone > 0 ? { near: lone, far: lone } : spanOf(size, unit);
    if (span === null) return { ...at, why: 'size' };
    const [left = '', right, ...more] = heavy.split(/[xX\u00d7]/);
    const row: LoadRow = { what, ...(span?.near === undefined ? {} : { from: span.near }), ...(span?.far === undefined ? {} : { to: span.far }) };
    if (right === undefined) {
      row.kgm = num(left.trim()) * u.kgm;
      if (!sane(row.kgm)) return { ...at, why: 'load' };
    } else {
      const [stuff = '', fill, ...odd] = right.split('+');
      [row.wall, row.stuff] = [num(left.trim()) * unit, num(stuff.trim()) * u.kgm3];
      if (fill !== undefined) row.fill = num(fill.trim()) * u.kgm3;
      if (more.length || odd.length || !sane(row.wall, 1) || !sane(row.stuff) || (row.fill !== undefined && !sane(row.fill))) return { ...at, why: 'load' };
    }
    if (allow && allow !== '-') {
      row.most = num(allow) * u.kg;
      if (!sane(row.most)) return { ...at, why: 'most' };
    }
    if (out.some((r) => plain(r.what) === plain(what) && r.from === row.from && r.to === row.to)) return { ...at, why: 'twice' };
    out.push(row);
  }
  return out;
}
export const heavyText = ({ kgm, wall, stuff, fill }: LoadRow, unit: number, u: HeftUnit): string => (kgm !== undefined ? said(kgm, u.kgm) : `${said(wall, unit, 6)} x ${said(stuff, u.kgm3)}${fill === undefined ? '' : ` + ${said(fill, u.kgm3)}`}`);
export const loadText = (rows: readonly LoadRow[] | undefined, unit: number, u: HeftUnit): string => (rows ?? []).map((r) => [r.what, spanText(r, unit), heavyText(r, unit, u), ...(r.most === undefined ? [] : [said(r.most, u.kg)])].join(' | ')).join('\n');
/** 이 관의 1 m의 무게(kg/m). 그려진 바깥 크기에서 두께를 뺀 속을 채운 것으로 본다. 낼 수 없으면 undefined */
export function perMetre({ kgm, wall = 0, stuff = 0, fill = 0 }: LoadRow, { kind, round, w, h }: { kind: HangKind | undefined; round: boolean; w: number; h: number }): number | undefined {
  if (kgm !== undefined) return kgm;
  if (kind === 'tray' || !(wall > 0) || 2 * wall > Math.min(w, h) + 1e-9) return undefined;
  const area = (a: number, b: number): number => (round ? (Math.PI / 4) * a * b : a * b);
  const hollow = area(w - 2 * wall, h - 2 * wall);
  return (area(w, h) - hollow) * stuff + hollow * fill;
}

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function hangSetOf(x: unknown): HangSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const real = (v: unknown): v is number => typeof v === 'number' && v > 0 && v <= FAR;
  const rows = (Array.isArray(f.rows) ? f.rows : []).flatMap((r: unknown): HangRow[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    return typeof o.what === 'string' && o.what.trim() && (real(o.gap) || real(o.rise)) ? [{ what: o.what.trim(), ...Object.fromEntries((['from', 'to', 'gap', 'rise'] as const).flatMap((k) => (real(o[k]) ? [[k, o[k]]] : []))) }] : [];
  });
  const text = (k: string): object => (typeof f[k] === 'string' && f[k].trim() ? { [k]: f[k].trim() } : {});
  return {
    ...(rows.length ? { rows } : {}), ...Object.fromEntries(LONGS.flatMap((k) => (real(f[k]) ? [[k, f[k]]] : []))),
    ...Object.fromEntries((['noSlab', 'noBeam', 'pierce'] as const).flatMap((k) => (f[k] === true ? [[k, true]] : []))), ...text('skip'), ...text('leave'), ...text('drawn'),
    ...((l) => (l.length ? { loads: l } : {}))((Array.isArray(f.loads) ? f.loads : []).flatMap((r: unknown): LoadRow[] => {
      const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
      const own = (k: string, most: number): object => (((v) => typeof v === 'number' && v > 0 && v <= most)(o[k]) ? { [k]: o[k] } : {});
      const row = { what: typeof o.what === 'string' ? o.what.trim() : '', ...own('from', FAR), ...own('to', FAR), ...(typeof o.kgm === 'number' ? own('kgm', HEAVY) : { ...own('wall', 1), ...own('stuff', HEAVY), ...own('fill', HEAVY) }), ...own('most', HEAVY) } as LoadRow;
      return row.what && (row.kgm !== undefined || (row.wall !== undefined && row.stuff !== undefined)) ? [row] : [];
    })),
    ...((l) => (l.length ? { hefts: l } : {}))((Array.isArray(f.hefts) ? f.hefts : []).flatMap((r: unknown) => ((o) => (typeof o.what === 'string' && o.what.trim() && typeof o.kg === 'number' && o.kg > 0 && o.kg <= HEAVY ? [{ what: o.what.trim(), kg: o.kg }] : []))((r && typeof r === 'object' ? r : {}) as Record<string, unknown>))),
    ...Object.fromEntries((['bear', 'bearTie'] as const).flatMap((k) => (typeof f[k] === 'number' && f[k] > 0 && f[k] <= HEAVY ? [[k, f[k]]] : []))),
    ...((l) => (l.length ? { ties: l } : {}))((Array.isArray(f.ties) ? f.ties : []).flatMap((v: unknown) => (typeof v === 'string' && v.trim() ? [v.trim()] : []))),
  };
}
export function readHangs(): HangSet {
  try {
    return hangSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepHangs(of: HangSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
