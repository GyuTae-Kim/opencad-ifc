/**
 * 물량 내역서에 적는 흙의 줄(133차 — 순수): 터파기의 켜마다 · 되메우기 · 남는 흙 · 버림과 잡석 · 땅고르기(134차). 단가의 장부가 이 글(갈래|흙의 이름)을 열쇠로 기억하므로 갈래의 글을 바꾸지 않는다. 양은 digjobs.ts가 셈한다
 */
import type { BillPart } from './bill';
import type { DigsFound } from './digjobs';
import type { GradeFound } from './gradejobs';
import { pourUnit } from './pourbook';
import { uiText } from './screen';

const SOIL_WORDS = { dig: '터파기', fill: '되메우기', spare: '남는 흙 내가기', lack: '모자라는 흙 들여오기', lean: '버림 콘크리트', gravel: '잡석 깔기', strip: '겉흙 걷기', shave: '땅 깎기', raise: '땅 돋우기', away: '땅고르기에서 남는 흙 내가기', bring: '땅고르기에 모자라는 흙 들여오기' } as const;
export const soilName = (code: string): string => (([kind, ...name]) => [uiText(SOIL_WORDS[kind as keyof typeof SOIL_WORDS] ?? SOIL_WORDS.dig), name.join('|')].filter(Boolean).join(': '))(code.split('|'));
/** 셈에 쓴 지금 땅: 높이 하나거나, 점이나 지형 */
export const groundText = ({ set, earth }: DigsFound, toMetre: number): string => (earth ? uiText(earth.by === 'spots' ? '넣은 점을 이은 면' : '모형의 지형') : (({ m, long }) => `${Number(((set.ground ?? 0) / m).toFixed(3)) || 0} ${long}`)(pourUnit(toMetre)));
/** 더할 줄들(m³). 파내는 흙과 되메울 부피는 제자리에서 잰 것이고, 내가거나 들여올 흙은 부풀음을 넣었으면 부풀음까지다 */
export function soilParts(found: DigsFound): BillPart[] {
  const { things, pit, soils, lean, gravel, fill, spare, haul, earth, site } = found;
  const grade = gradedFor(found);
  const id = things[0]?.id ?? earth?.ids[0] ?? site.around.things[0]?.id;
  if (id === undefined) return [];
  const part = (stuff: string, volume: number): BillPart[] => (volume > 1e-9 ? [{ id, mark: '', floor: null, group: 'soil', stuff, amounts: { volume }, miss: [] }] : []);
  return [
    ...(pit ? [...soils.flatMap((s) => part(`dig|${s.name}`, s.volume)), ...part('lean', lean), ...part('gravel', gravel), ...part('fill', fill), ...(spare === undefined ? [] : part(spare < 0 ? 'lack' : 'spare', haul ?? Math.abs(spare)))] : []),
    ...(grade === 'lap' || !grade ? [] : [...part('strip', grade.strip), ...part('shave', grade.cut), ...part('raise', grade.fill), ...(grade.spare === undefined ? [] : part(grade.spare < 0 ? 'bring' : 'away', grade.haul ?? Math.abs(grade.spare)))]),
  ];
}
/** 내역서에 적을 땅고르기. 구덩이와 겹치면 같은 흙을 두 번 세므로 적지 않고(lap), 온 것이 아니면 적지 않는다(null) */
export const gradedFor = ({ grade: g, pit }: DigsFound): GradeFound | 'lap' | null => (!g || g.missing.length || g.lost || g.lap || g.none || g.broken || g.blind.area || g.blind.long ? null : pit && g.pit > 0.05 ? 'lap' : g);
/** 켜 두었는데 땅고르기의 줄을 넣지 않은 까닭. 구덩이를 셈하지 못한 것은 dry가 말한다 */
export function gradeSaid(found: DigsFound): string | null {
  const g = gradedFor(found);
  if (g === 'lap') return '땅고르기는 구덩이와 겹쳐 같은 흙을 두 번 세게 되므로 내역서에 넣지 않았습니다.';
  return found.grade && !g ? '땅고르기를 셈하지 못했거나 땅의 높이를 모르는 데가 있어 그 흙의 줄을 내역서에 넣지 않았습니다.' : null;
}
