/**
 * 창과 문과 유리벽의 겉에 맺히는지(120차, 순수 — DOM 없음): 결로 보기(dewjobs.ts)와 방마다의 결로(roomdewjobs.ts)가 함께 쓴다. 넣은 값은 dewbook.ts(유리와 틀)와 thermbook.ts(온 창의 열관류율 — 번호마다).
 *
 * - 겉의 온도 = 방 − (방 − 맞은쪽) × 방 쪽 표면 열저항 × 열관류율. 켜가 없어도 겉은 안다
 * - 온 창의 열관류율은 유리와 틀을 고르게 본 값이다: 그 값으로 맺히면 유리와 틀 가운데 적어도 한쪽은 맺힌다. 그 값으로 맺히지 않아도 더 찬 쪽은 맺힐 수 있어, 맺히지 않는다고 하지 않고 「평균으로는」이라고 한다
 * - 유리(문이면 문짝)와 틀의 값을 따로 넣으면 저마다 본다. 하나만 넣으면 다른 쪽은 모르는 것이다
 * - 유리의 가장자리(간봉)는 가운데와 틀보다 차다. 보지 않고 그렇다고 말한다. 값을 하나도 넣지 않은 것은 줄을 만들지 않고 넓이만 말한다
 */
import type { DewSet } from './dewbook';
import { dewPoint, satOf } from './dewgauge';
import type { Part } from './thermbook';

export type PanePart = Extract<Part, 'window' | 'door' | 'glass'>;
/** 온 창 · 유리(문이면 문짝) · 틀 */
export type PaneWhat = 'whole' | 'pane' | 'rim';
export const isPane = (part: string): part is PanePart => part === 'window' || part === 'door' || part === 'glass';
/** 그 조각의 이름. 온 창이면 빈 글 */
export const paneWord = (part: PanePart, what: PaneWhat): string => (what === 'whole' ? '' : what === 'rim' ? (part === 'door' ? '문틀' : '창틀') : part === 'door' ? '문짝' : '유리');

/** 값을 넣을 번호 하나. key는 온 창의 열관류율을 넣은 열쇠(열관류율 표와 같다), told는 파일에 적힌 것들 */
export interface PaneKind {
  part: PanePart;
  mark: string;
  told: number[];
}
/** 유리와 틀의 값을 적는 열쇠. 유리벽의 이름은 화면의 언어를 따르니 쓰지 않는다 */
export const paneKey = ({ part, mark }: Pick<PaneKind, 'part' | 'mark'>): string => (part === 'glass' ? '유리벽' : mark);
/** 번호마다 하나로 */
export function paneKinds(list: readonly { part: PanePart; mark: string; told?: number | undefined }[]): PaneKind[] {
  const out = new Map<string, PaneKind>();
  for (const { part, mark, told } of list) {
    const own = out.get(`${part} ${mark}`) ?? { part, mark, told: [] };
    out.set(`${part} ${mark}`, own);
    if (told !== undefined && !own.told.some((v) => Math.abs(v - told) < 5e-3)) own.told.push(told);
  }
  return [...out.values()].sort((a, b) => a.mark.localeCompare(b.mark, 'en', { numeric: true }));
}
const own = (of: Record<string, number> | undefined, key: string): number | undefined => (of && Object.hasOwn(of, key) ? of[key] : undefined);
/** 번호 하나에서 볼 것들. 값을 하나도 모르면 없다 */
export function panesOf({ pane, rim }: Pick<DewSet, 'pane' | 'rim'>, of: Pick<PaneKind, 'part' | 'mark'>, whole: number | undefined): { what: PaneWhat; u?: number }[] {
  const [a, b] = [own(pane, paneKey(of)), own(rim, paneKey(of))];
  if (a === undefined && b === undefined) return whole === undefined ? [] : [{ what: 'whole', u: whole }];
  return [{ what: 'pane', ...(a === undefined ? {} : { u: a }) }, { what: 'rim', ...(b === undefined ? {} : { u: b }) }];
}
/** 때마다의 겉의 온도와 방의 이슬점, 맺히는 때들, 가장 가까운(또는 가장 많이 넘은) 때 */
export interface Face {
  t: number[];
  dew: number[];
  wet: number[];
  worst: number;
}
/** 겉의 온도와 방의 온도 · 습도(비)에서 */
export function faceOf(t: number[], ti: readonly number[], hi: readonly number[]): Face {
  const dew = t.map((_, m) => dewPoint(hi[m]! * satOf(ti[m]!)));
  // 끝자리만 넘은 것은 맺힌 것이 아니다(결로 보기와 같은 허용)
  const wet = t.flatMap((v, m) => (hi[m]! * satOf(ti[m]!) > satOf(v) * (1 + 1e-9) ? [m] : []));
  return { t, dew, wet, worst: t.reduce((w, v, m) => (dew[m]! - v > dew[w]! - t[w]! ? m : w), 0) };
}
