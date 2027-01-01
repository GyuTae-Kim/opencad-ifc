/**
 * 천장도(108차)에 사용자가 넣은 값(순수 — DOM 없음): 천장판의 크기와 시작하는 자리, 기구를 기호로 그릴지 둘레로 그릴지(114차). 나누는 셈은 tilegauge.ts, 넣는 칸은 ceilingdlg.ts.
 *
 * - 크기를 넣지 않으면 나누지 않는다. 앱은 판의 크기를 지어내지 않는다: 이 파일의 천장이 몇 mm짜리 판인지는 파일이 말하지 않는다
 * - 방마다 다른 크기(109차)는 방에 붙인 글로 기억한다: 「300 × 600」, 나누지 않을 방이면 「-」. 단위를 적지 않으면 파일의 단위이고 m를 붙이면 m다. 틀에 담을 때는 m로 바꿔 담는다(다른 단위의 파일에서도 같은 크기이게)
 * - 크기는 m로 들고, 칸에는 파일의 길이 단위로 적는다. 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 파일에는 적지 않는다
 */
import type { FixtureKind, RunKind } from '../contracts';
import { readNumber } from './format';
import { safeLocalStorage } from './theme';
import type { TileAsk } from './tilegauge';

const KEY = 'opencad-ifc.ceilingtiles';
/** 방에 붙인 판의 크기를 기억하는 열쇠(109차 — areagroups.ts RoomGroups) */
export const TILES_KEY = 'opencad-ifc.roomtiles';
/** 넣을 수 있는 크기(m): 나누는 셈이 자리마다 도니 아주 작은 판은 받지 않는다 */
export const TILE_LEAST = 0.05;
export const TILE_MOST = 100;

export type CeilingSet = Partial<Omit<TileAsk, 'start'>> & { start?: 'corner'; /** 기구를 기호 대신 위에서 본 둘레로(114차) */ rims?: true; /** 행거의 자리와 번호를 함께(126차) */ hangs?: true };
export const FIXTURE_WORDS: Readonly<Record<FixtureKind, string>> = { light: '등', air: '디퓨저와 그릴', sprinkler: '스프링클러', detector: '감지기', hatch: '점검구', etc: '그 밖의 기구' };
export const FIXTURE_MARKS: Readonly<Record<FixtureKind, string>> = { light: 'L', air: 'D', sprinkler: 'SP', detector: 'S', hatch: 'AP', etc: 'E' };
export const RUN_WORDS: Readonly<Record<RunKind, string>> = { duct: '덕트', pipe: '배관', cable: '케이블과 받침', run: '그 밖의 설비' };
export const FIXTURES = Object.keys(FIXTURE_WORDS) as FixtureKind[];

/** 나눌 판. 두 쪽을 다 넣지 않았으면 null */
export const tileOf = ({ w, h, start, across }: CeilingSet): TileAsk | null => (w && h ? { w, h, start: start ?? 'mid', ...(across ? { across } : {}) } : null);
export const sizeFits = (v: number): boolean => v >= TILE_LEAST - 1e-9 && v <= TILE_MOST;

type Unit = { name: string; toMetre: number };
/** 방에 붙인 글에서 판의 두 쪽(m)을. 「-」면 나누지 않는 것(null), 읽을 수 없으면 undefined */
export function tileText(text: string, { name, toMetre }: Unit): Pick<TileAsk, 'w' | 'h'> | null | undefined {
  const s = text.normalize('NFKC').trim();
  if (/^[-\u2212\u2013]$/.test(s)) return null;
  const parts = s.split(/[x\u00d7*]/i);
  if (parts.length !== 2) return undefined;
  // 「mm」의 m이 아니라 수나 빈칸 뒤의 m
  const metre = s.endsWith('m') && /[\d\s]/.test(s.at(-2) ?? '');
  const k = metre ? 1 : toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  const [w, h] = parts.map((p) => ((v) => (v === undefined ? NaN : v * k))(readNumber(metre ? p.replace('m', '') : p, name).v)) as [number, number];
  return sizeFits(w) && sizeFits(h) ? { w, h } : undefined;
}
/** 방에 붙인 글을 m로 적은 글로(틀에 담을 것) */
export const tileInMetres = (text: string, unit: Unit): string => ((t) => (t ? `${Number(t.w.toFixed(6))} × ${Number(t.h.toFixed(6))} m` : text))(tileText(text, unit));

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function ceilingSetOf(x: unknown): CeilingSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return {
    ...Object.fromEntries((['w', 'h'] as const).flatMap((k) => ((v) => (typeof v === 'number' && sizeFits(v) ? [[k, v]] : []))(f[k]))),
    ...(f.start === 'corner' ? { start: 'corner' as const } : {}),
    ...(f.across === true ? { across: true } : {}),
    ...(f.rims === true ? { rims: true as const } : {}),
    ...(f.hangs === true ? { hangs: true as const } : {}),
  };
}
export function readCeiling(): CeilingSet {
  try {
    return ceilingSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepCeiling(of: CeilingSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
