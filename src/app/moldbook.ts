/**
 * 거푸집 넓이표(101차)의 규칙으로 사용자가 넣은 값과, 어느 재료를 콘크리트로 볼지(순수 — DOM 없음). 넣는 칸은 molddlg.ts, 셈은 moldgauge.ts.
 *
 * - 콘크리트인지는 재료의 이름으로 알아본다. 이름마다 사용자가 바꿀 수 있다: 거푸집을 댐 · 닿은 데만 뺌(공장에서 만들어 오는 콘크리트) · 세지 않음. 재료가 적히지 않은 것은 고르기 전에는 세지 않고 그렇다고 말한다
 * - 결정(2026-12-26): 규칙의 값은 앱이 정하지 않는다. 처음에는 기운 윗면을 대지 않고, 높은 곳을 가르지 않고, 작은 구멍과 접합부도 모두 뺀다. 땅에 닿은 밑면은 넣을지 고르기 전에는 합에 넣지 않고 얼마인지 말한다.
 *   나라와 계약마다 규칙이 달라, 어느 규칙을 따랐다고 하지 않고 무엇을 넣고 뺐는지를 표에 적는다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다. 파일에는 적지 않는다
 */
import { safeLocalStorage } from './theme';

const KEY = 'opencad-ifc.molds';
export const USES = ['form', 'touch', 'none'] as const;
/** 거푸집을 댐 · 닿은 데만 뺌 · 세지 않음 */
export type MoldUse = (typeof USES)[number];
export interface MoldSet {
  /** 재료의 이름마다 바꾼 것(빈 이름은 재료가 적히지 않은 것) */
  uses?: Record<string, MoldUse>;
  /** 위를 보는 면은 기울기가 이 각(도)보다 클 때 댄다 */
  steep?: number;
  /** 밑면의 높이가 이보다 높은 데를 가른다(m) */
  high?: number;
  /** 넓이가 이보다 작은 구멍은 빼지 않는다(m²) */
  hole?: number;
  /** 다른 부재에 닿은 자리의 넓이가 이보다 작으면 넓은 쪽의 면에서 빼지 않는다(m² — 102차) */
  joint?: number;
  /** 파일에 다른 데서 만든다고 적힌 부재(AssemblyPlace)도 재료의 이름대로만 본다(102차) */
  place?: false;
  /** 땅에 닿은 밑면을 넣을지. 없으면 아직 고르지 않은 것이다 */
  soil?: 'in' | 'out';
  /** 땅의 높이(파일의 층 높이와 같은 기준 — m). 없으면 맨 아래층의 바닥 */
  ground?: number;
  /** 물량 내역서에도 적을지 */
  bill?: true;
}

const CONCRETE = /콘크리트|레미콘|철콘|concrete|b[eé]ton|hormig|コンクリ|混凝土|砼|(^|[^a-z])r\.?c\.?([^a-z]|$)|^c\d\d(\/\d\d)?$/i;
/** 이름에 콘크리트가 들어도 거푸집을 대지 않는 것 */
const UNITS = /블록|벽돌|경량기포|기포콘|block|brick|masonry|mauer|aerated|cellular|porenbeton|gasbeton|ブロック|気泡|砌块|砖|加气|\balc\b|\baac\b/i;
const MADE = /프리캐스트|precast|pre-cast|prefab|fertigteil|プレキャスト|预制|hollow.?core|(^|[^a-z])pc([^a-z]|$)/i;
/** 이름만 보고 아는 것 */
export const useBy = (stuff: string): MoldUse => (UNITS.test(stuff) ? 'none' : MADE.test(stuff) ? 'touch' : CONCRETE.test(stuff) ? 'form' : 'none');
export const useOf = ({ uses }: MoldSet, stuff: string): MoldUse => (uses && Object.hasOwn(uses, stuff) ? uses[stuff]! : useBy(stuff));

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function moldSetOf(x: unknown): MoldSet {
  const f = (x ?? {}) as Record<string, unknown>;
  const real = (k: string, least: number): number | undefined => (typeof f[k] === 'number' && Number.isFinite(f[k]) && f[k] >= least ? f[k] : undefined);
  const uses = Object.entries(f.uses && typeof f.uses === 'object' ? f.uses : {}).filter((e): e is [string, MoldUse] => USES.includes(e[1] as MoldUse));
  const [steep, high, hole, joint, ground] = [real('steep', 0), real('high', 1e-6), real('hole', 1e-9), real('joint', 1e-9), real('ground', -Infinity)];
  return { ...(uses.length ? { uses: Object.fromEntries(uses) } : {}), ...(steep === undefined || steep >= 90 ? {} : { steep }), ...(high === undefined ? {} : { high }), ...(hole === undefined ? {} : { hole }), ...(joint === undefined ? {} : { joint }), ...(f.place === false ? { place: false as const } : {}), ...(f.soil === 'in' || f.soil === 'out' ? { soil: f.soil } : {}), ...(ground === undefined ? {} : { ground }), ...(f.bill === true ? { bill: true as const } : {}) };
}
export function readMolds(): MoldSet {
  try {
    return moldSetOf(JSON.parse(safeLocalStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return {};
  }
}
/** 기억한다. 하지 못했으면 false */
export function keepMolds(of: MoldSet): boolean {
  try {
    const to = safeLocalStorage();
    to?.setItem(KEY, JSON.stringify(of));
    return !!to;
  } catch {
    return false;
  }
}
