/**
 * 비계의 물량과 자리(131차)에 사용자가 넣는 값(순수 — DOM 없음): 벽에서 떨어지는 거리, 비계의 폭, 기둥의 간격, 단의 높이, 맨 위가 더 올라가는 높이, 묶는 간격, 발판을 까는 단, 땅의 높이, 곧게 지나갈 들쭉날쭉, 없는 것으로 볼 것, 세우지 않을 면. 모으는 것은 scafjobs.ts, 도형은 scafgauge.ts, 표와 그림은 scafsheet.ts, 넣는 칸은 scafdlg.ts.
 *
 * - 앱은 이 값들을 정하지 않는다: 앞의 다섯과 땅의 높이가 비었으면 셈하지 않고 무엇이 비었는지 말한다. 땅의 높이는 모형에 대지의 형상이 있으면 그것을 쓰고, 넣은 것은 형상이 없는 데에서만 쓴다
 * - 묶는 간격이나 발판을 까는 단이 비었으면 그것만 세지 않고 말한다
 * - 길이는 m(피트 파일은 ft)로 넣고 m로 간직한다. 땅의 높이는 층의 높이와 같은 기준이고, 세우지 않을 면은 그 면의 한 점(파일의 좌표)으로 적어 번호가 달라져도 그 면이다
 * - 값은 이 브라우저에 하나이고 도면 묶음의 틀에도 담긴다
 */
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
};
/** 가장 큰 값들(m): 단위를 잘못 넣은 것을 알아챈다. 0을 넣을 수 있는 것은 떨어지는 거리와 더 올라가는 높이와 들쭉날쭉이다 */
export const SCAF_MOST: Readonly<Record<ScafLength, number>> = { gap: 5, deep: 5, bay: 10, lift: 6, above: 10, tieX: 50, tieY: 50, jog: 3 };
export const canZero = (k: ScafLength): boolean => k === 'gap' || k === 'above' || k === 'jog';
export const PLANKS = 50;
/** 다 채운 것 */
export type ScafRule = ScafSet & Record<(typeof SCAF_MUST)[number], number>;
export const filled = (s: ScafSet): s is ScafRule => SCAF_MUST.every((k) => s[k] !== undefined);

/** 읽은 것에서. 꼴이 아닌 것은 버린다 */
export function scafSetOf(x: unknown): ScafSet {
  const f = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const real = (v: unknown, most: number): v is number => typeof v === 'number' && Math.abs(v) <= most;
  const off = (Array.isArray(f.off) ? f.off : []).filter((p): p is [number, number, number] => Array.isArray(p) && p.length === 3 && p.every((v) => real(v, 1e8)));
  return {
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
