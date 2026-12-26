/**
 * 천장도(108차)에 사용자가 넣은 값(순수 — DOM 없음): 천장판의 크기와 시작하는 자리. 나누는 셈은 tilegauge.ts, 넣는 칸은 ceilingdlg.ts.
 *
 * - 크기를 넣지 않으면 나누지 않는다. 앱은 판의 크기를 지어내지 않는다: 이 파일의 천장이 몇 mm짜리 판인지는 파일이 말하지 않는다
 * - 크기는 m로 들고, 칸에는 파일의 길이 단위로 적는다. 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 파일에는 적지 않는다
 */
import type { FixtureKind } from '../contracts';
import { safeLocalStorage } from './theme';
import type { TileAsk } from './tilegauge';

const KEY = 'opencad-ifc.ceilingtiles';
/** 넣을 수 있는 크기(m): 나누는 셈이 자리마다 도니 아주 작은 판은 받지 않는다 */
export const TILE_LEAST = 0.05;
export const TILE_MOST = 100;

export type CeilingSet = Partial<Omit<TileAsk, 'start'>> & { start?: 'corner' };
export const FIXTURE_WORDS: Readonly<Record<FixtureKind, string>> = { light: '등', air: '디퓨저와 그릴', sprinkler: '스프링클러', detector: '감지기', hatch: '점검구', etc: '그 밖의 기구' };
export const FIXTURE_MARKS: Readonly<Record<FixtureKind, string>> = { light: 'L', air: 'D', sprinkler: 'SP', detector: 'S', hatch: 'AP', etc: 'E' };
export const FIXTURES = Object.keys(FIXTURE_WORDS) as FixtureKind[];

/** 나눌 판. 두 쪽을 다 넣지 않았으면 null */
export const tileOf = ({ w, h, start, across }: CeilingSet): TileAsk | null => (w && h ? { w, h, start: start ?? 'mid', ...(across ? { across } : {}) } : null);
export const sizeFits = (v: number): boolean => v >= TILE_LEAST - 1e-9 && v <= TILE_MOST;

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function ceilingSetOf(x: unknown): CeilingSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return {
    ...Object.fromEntries((['w', 'h'] as const).flatMap((k) => ((v) => (typeof v === 'number' && sizeFits(v) ? [[k, v]] : []))(f[k]))),
    ...(f.start === 'corner' ? { start: 'corner' as const } : {}),
    ...(f.across === true ? { across: true } : {}),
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
