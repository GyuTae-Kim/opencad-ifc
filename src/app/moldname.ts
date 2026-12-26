/**
 * 거푸집의 갈래(101차 — 순수): 부재 · 면 · 굽거나 기운 것 · 높은 곳을 물량의 줄 하나의 이름으로. 단가의 장부가 이 글을 열쇠로 기억하므로 차례를 바꾸지 않는다: 더할 것은 끝에 더한다.
 */
import { BENDS, FACES, type MoldFace } from './moldgauge';
import { uiText } from './screen';

export const MEMBERS = ['footing', 'column', 'beam', 'wall', 'slab', 'roof', 'stair', 'other'] as const;
export type Member = (typeof MEMBERS)[number];
export const MEMBER_WORDS: Readonly<Record<Member, string>> = { footing: '기초', column: '기둥', beam: '보', wall: '벽', slab: '바닥판', roof: '지붕판', stair: '계단과 경사로', other: '그 밖의 콘크리트' };
const FACE_WORDS = { side: '옆면', soffit: '밑면', hole: '개구부의 옆면', slant: '기운 윗면', ground: '땅에 닿은 밑면' } as const;

export const moldCode = (member: Member, { face, bend, high }: Omit<MoldFace, 'area'>): string => [MEMBERS.indexOf(member), FACES.indexOf(face), BENDS.indexOf(bend), Number(high)].join('.');
export interface MoldKind extends Omit<MoldFace, 'area'> {
  member: Member;
}
export function moldKind(code: string): MoldKind {
  const [m, f, b, h] = code.split('.').map(Number) as [number, number, number, number];
  return { member: MEMBERS[m] ?? 'other', face: FACES[f] ?? 'side', bend: BENDS[b] ?? '', high: h === 1 };
}
export function moldName(code: string): string {
  const { member, face, bend, high } = moldKind(code);
  const more = [...(bend === 'curved' ? ['굽은 면'] : bend === 'sloped' && face !== 'slant' ? ['기운 면'] : []), ...(high ? ['높은 곳'] : [])].map((w) => uiText(w));
  return `${uiText(MEMBER_WORDS[member])}: ${uiText(member === 'stair' && face === 'side' ? '옆면과 단 앞' : FACE_WORDS[face])}${more.length ? ` (${more.join(', ')})` : ''}`;
}
