/**
 * 「요소끼리 겹친 곳」의 화면(57차): 속성 칸의 합(shapeview.ts)과 일람표(schedule.ts)가 함께 쓰는 단추와 글. 합계는 바꾸지 않고, 겹친 부피와 한 번만 센 부피를 따로 보인다.
 * 부피의 합보다 오래 걸리므로 누를 때만 셈하고, 진행과 「그만두기」를 보인다. 셈은 src/app/lapvolume.ts
 */
import type { OverlapPart, ShapeOverlap } from '../contracts';
import type { Watch } from './client';
import { h } from './dom';
import { fmtCount, fmtValue } from './format';

/** 누르면 셈하는 단추. gone이면 화면이 바뀐 것이라 답을 버린다 */
export function lapButton(measure: (watch: Watch) => Promise<ShapeOverlap>, gone: () => boolean, done: (o: ShapeOverlap) => void): HTMLElement {
  const line = h('span', { role: 'status' });
  const act = h('button', { type: 'button', class: 'mini' }, '겹친 곳 재기');
  const box = h('div', { class: 'note lap' }, act, ' ', line);
  let quit: (() => void) | null = null;
  const rest = (text = ''): void => {
    quit = null;
    act.textContent = '겹친 곳 재기';
    line.textContent = text;
  };
  // 단추 하나가 「재기」와 「그만두기」를 번갈아 맡아, 키보드로 누른 자리의 초점이 그대로 남는다
  act.addEventListener('click', async () => {
    if (quit) return quit();
    let off = false;
    quit = () => {
      off = true;
      rest();
    };
    act.textContent = '그만두기';
    line.textContent = '겹친 곳을 셈하는 중…';
    try {
      const o = await measure({ stopped: () => off || gone(), progress: (f) => void (off || (line.textContent = `겹친 곳을 셈하는 중… ${Math.floor(f * 100)}%`)) });
      if (!off && !gone()) done(o);
    } catch {
      if (!off && !gone()) rest('겹친 곳을 셈하지 못했습니다');
    }
  });
  return box;
}

const KINDS: readonly (readonly [keyof ShapeOverlap['kinds'], (size: string, n: string) => string])[] = [
  ['same', (size, n) => `같은 재질끼리 ${size}(짝 ${n}개)`],
  ['other', (size, n) => `다른 재질끼리 ${size}(짝 ${n}개)`],
  ['unsure', (size, n) => `같은 재질인지 정할 수 없음 ${size}(짝 ${n}개)`],
];

/** 겹친 짝의 수와 재질마다의 몫, 보지 못한 요소의 수 */
export function lapNotes(o: ShapeOverlap): string[] {
  const part = (p: OverlapPart): [string, string] => [fmtValue({ k: 'num', v: p.volume, unit: o.unit }), fmtCount(p.pairs)];
  const across = ([size, n]: [string, string]): string => `서로 다른 줄끼리 겹친 ${size}(짝 ${n}개)는 어느 줄에도 넣지 않음`;
  const loose = ([size, n]: [string, string]): string => `어느 쪽부터 쌓은 켜인지 정해지지 않아 ${size}(짝 ${n}개)는 어느 줄에도 넣지 않음`;
  return [...(o.pairs ? [`겹친 짝 ${fmtCount(o.pairs)}개`, ...KINDS.flatMap(([k, say]) => (o.kinds[k].pairs ? [say(...part(o.kinds[k]))] : [])), ...(o.across?.pairs ? [across(part(o.across))] : []), ...(o.loose?.pairs ? [loose(part(o.loose))] : [])] : ['겹친 곳 없음']), ...(o.left ? [`부피를 비운 요소 ${fmtCount(o.left)}개는 보지 않음`] : [])];
}

/** 합에서 겹친 곳을 한 번만 센 부피 */
export const onceOf = (sum: number, o: ShapeOverlap): number => Number((sum - o.volume).toPrecision(9));
