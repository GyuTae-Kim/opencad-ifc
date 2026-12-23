/**
 * 구멍 요청의 속성에 적힌 크기와 형상을 견준다(순수 — 50차). 적힌 값은 ifc/model/ties.ts가 읽고, 화면은 askview.ts.
 *
 * buildingSMART의 글(IFC2x3 구현 합의 CV-2x3-157 · IFC4 · IFC4.3)이 정한 뜻: 폭은 입면에서 수평으로, 높이는 수직으로 간 길이이고 네모일 때만, 지름은 둥글 때만 적는다. 깊이는 요청의 깊이(두께)다. 여기서 정한 것:
 * - 1 mm부터 다른 것으로 본다(앞 결과와 견줄 때의 크기와 같다). 적히지 않은 값에는 아무 말도 하지 않는다
 * - 바닥처럼 누운 면에는 입면이 없어 어느 쪽이 폭인지 글이 정하지 않는다: 두 변이 어느 차례로든 맞으면 맞은 것이다. 45°쯤 돌아간 네모도 그렇다
 * - 부재의 두 면을 다 지나지 않는 요청은 뚫는 방향을 몰라, 적힌 세 길이가 어느 차례로든 맞으면 맞은 것이다
 * - 비스듬한 요청은 면에서 자른 크기가 아니라 요청에 수직인 크기로 견준다. 폭과 높이 쪽으로 모두 기울었으면 네모의 변을 알 수 없어 견주지 않는다
 */
import type { Plot } from './passgeom';

/** 적힌 크기(m). 적히지 않았으면 NaN */
export interface Said {
  /** 1이면 둥근 것, 2면 네모, 0이면 적히지 않았거나 다른 말이다 */
  shape: number;
  dia: number;
  w: number;
  h: number;
  deep: number;
}
/** 다른 것 하나: 꼴 · 폭과 높이가 뒤바뀜 · 적힌 길이와 형상의 길이(m) */
export type Odd = { k: 'shape' | 'swap' } | { k: 'dia' | 'w' | 'h' | 'deep'; said: number; is: number };

const mm = (m: number): number => Math.round(m * 1e4) / 10;
/** 적혔고 1 mm부터 다른지 */
const off = (said: number, is: number): boolean => said > 0 && Math.abs(mm(said) - mm(is)) >= 1 - 1e-6;
const WAYS = [[0, 1, 2], [1, 0, 2], [0, 2, 1], [2, 1, 0], [1, 2, 0], [2, 0, 1]] as const;

export function oddOf(said: Said, x: Plot): Odd[] {
  const out: Odd[] = [];
  if (x.rough) return out;
  const put = (k: 'dia' | 'w' | 'h' | 'deep', a: number, b: number): void => void (off(a, b) && out.push({ k, said: a, is: b }));
  const round = said.shape === 1 || (!said.shape && said.dia > 0 && !(said.w > 0) && !(said.h > 0));
  // 둥근 요청도 부재의 면이 옆을 보고 있으면 네모로 잘린다: 뚫는 방향이 분명할 때만 꼴을 말한다
  if (round && !x.dia && !x.t && x.state !== 'away') return out;
  if (x.dia ? said.shape === 2 : round) {
    out.push({ k: 'shape' });
    put('deep', said.deep, x.deep);
    return out;
  }
  if (x.dia) {
    if (said.dia > 0) put('dia', said.dia, x.dia);
    else {
      put('w', said.w, x.dia);
      put('h', said.h, x.dia);
    }
    put('deep', said.deep, x.deep);
    return out;
  }
  const own = (v: number, slip: number): number => (x.t ? v / Math.hypot(1, slip / x.t) : v);
  const sides = [own(x.w, x.slip[0]), own(x.h, x.slip[1]), x.deep];
  const size = [said.w, said.h, said.deep];
  /** 그 차례로 맞췄을 때 다른 것의 수가 먼저, 어긋난 길이의 합이 다음이다 */
  const cost = (way: readonly number[]): number => size.reduce((sum, v, i) => sum + (v > 0 ? Math.abs(v - sides[way[i]!]!) + (off(v, sides[way[i]!]!) ? 1e4 : 0) : 0), 0);
  const free: readonly (readonly number[])[] = !x.t ? WAYS : Math.abs(x.n[2]) > Math.SQRT1_2 || x.turn > 44 ? WAYS.slice(0, 2) : WAYS.slice(0, 1);
  const way = free.reduce((a, b) => (cost(b) < cost(a) - 1e-6 ? b : a));
  const [w, h, deep] = way.map((i) => sides[i]!) as [number, number, number];
  if (!x.t || Math.min(...x.slip) <= x.t * 0.01) {
    if (free.length === 1 && off(said.w, w) && said.h > 0 && !off(said.w, h) && !off(said.h, w)) out.push({ k: 'swap' });
    else {
      put('w', said.w, w);
      put('h', said.h, h);
    }
  }
  put('deep', said.deep, deep);
  return out;
}

/** 다른 것의 이름과 글 */
export const ODDS: Record<Odd['k'], string> = { shape: '요청에 적힌 꼴과 형상이 다름', swap: '폭과 높이가 뒤바뀌어 적힘', dia: '지름', w: '폭', h: '높이', deep: '요청 깊이' };
/** 적힌 꼴의 이름 */
export const SHAPES = ['', '둥근 것', '네모'] as const;
