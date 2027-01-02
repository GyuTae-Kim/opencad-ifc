/**
 * 물량 내역서에 적는 흙의 줄(133차 — 순수): 터파기의 켜마다 · 되메우기 · 남는 흙 · 버림과 잡석. 단가의 장부가 이 글(갈래|흙의 이름)을 열쇠로 기억하므로 갈래의 글을 바꾸지 않는다. 양은 digjobs.ts가 셈한다
 */
import type { BillPart } from './bill';
import type { DigsFound } from './digjobs';
import { pourUnit } from './pourbook';
import { uiText } from './screen';

const SOIL_WORDS = { dig: '터파기', fill: '되메우기', spare: '남는 흙 내가기', lack: '모자라는 흙 들여오기', lean: '버림 콘크리트', gravel: '잡석 깔기' } as const;
export const soilName = (code: string): string => (([kind, ...name]) => [uiText(SOIL_WORDS[kind as keyof typeof SOIL_WORDS] ?? SOIL_WORDS.dig), name.join('|')].filter(Boolean).join(': '))(code.split('|'));
/** 셈에 쓴 지금 땅의 높이 */
export const groundText = ({ set }: DigsFound, toMetre: number): string => (({ m, long }) => `${Number(((set.ground ?? 0) / m).toFixed(3)) || 0} ${long}`)(pourUnit(toMetre));
/** 더할 줄들(m³). 파내는 흙과 되메울 부피는 제자리에서 잰 것이고, 내가거나 들여올 흙은 부풀음을 넣었으면 부풀음까지다 */
export function soilParts({ things, pit, soils, lean, gravel, fill, spare, haul }: DigsFound): BillPart[] {
  const id = things[0]?.id;
  if (id === undefined || !pit) return [];
  const part = (stuff: string, volume: number): BillPart[] => (volume > 1e-9 ? [{ id, mark: '', floor: null, group: 'soil', stuff, amounts: { volume }, miss: [] }] : []);
  return [...soils.flatMap((s) => part(`dig|${s.name}`, s.volume)), ...part('lean', lean), ...part('gravel', gravel), ...part('fill', fill), ...(spare === undefined ? [] : part(spare < 0 ? 'lack' : 'spare', haul ?? Math.abs(spare)))];
}
