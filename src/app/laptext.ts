/**
 * 겹친 부피와 켜의 글(62차): 간섭의 목록·자세히 보기·CSV·이슈와 관통 자리가 함께 쓴다. 셈은 laplayers.ts(쓸 때 받는다)
 */
import type { ClashRow } from './clash';
import { data, h } from './dom';

/** 켜(thick이 있다)나 이름 붙은 부분 하나와 거기 겹친 부피(m³) */
export interface PartLap {
  name: string;
  /** name이 화면 낱말이다(공기층 · 재질이 적히지 않은 켜) */
  word?: true;
  thick?: number;
  volume: number;
}
export interface PairLap {
  /** 겹친 부피(m³). 비운 요소가 있으면 없다 */
  volume?: number;
  /** 부피를 비운 까닭(사전 열쇠). 두 요소의 차례 */
  why?: [string | null, string | null];
  /** 두 요소가 저마다 겹친 켜(적힌 차례, 겹친 것만). 켜로 되지 않았으면 null, 자리를 정하지 못했으면 그 까닭(사전 열쇠) */
  sides: [PartLap[] | string | null, PartLap[] | string | null];
}
/** 부피 글의 가장 작은 자리: 0.0001 L(100 mm³) */
const FINE = 4;
/** 켜 하나의 글: 이름, 두께(「200 mm」), 겹친 부피(「2.8 L」 — 관통 자리에는 없다) */
export interface LayerText {
  name: string;
  word?: true;
  thick?: string;
  size?: string;
}
export const thickText = (m: number): string => `${Number((m * 1000).toFixed(1))} mm`;
export interface LapText {
  /** 겹친 부피의 수(L)와 글 */
  litres: number;
  size: string;
  sides: [LayerText[] | string | null, LayerText[] | string | null];
}
/**
 * 화면·CSV·이슈가 함께 쓰는 글. 모두 같은 자리까지 반올림하고(가장 작은 것이 두 자리, 전체가 세 자리는 보이게), 어긋난 끝자리는 가장 큰 켜가 져서 보이는 수를 더하면 보이는 전체다
 */
export function lapText(l: PairLap & { volume: number }): LapText {
  const all = l.sides.flatMap((s) => (Array.isArray(s) && s.length > 1 ? s.map((p) => p.volume) : []));
  /** v가 n자리까지 보이는 소수 자리 수 */
  const digits = (v: number, n: number): number => (v > 0 ? n - 1 - Math.floor(Math.log10(v * 1000)) : 0);
  const d = Math.min(FINE, Math.max(0, digits(l.volume, 3), ...all.map((v) => digits(v, 2))));
  const unit = 10 ** d;
  // 마지막 자리를 1로 센 정수로 더하고 뺀다
  const round = (v: number): number => Math.round(v * 1000 * unit);
  const say = (k: number, v: number): string => (k > 0 || !v ? `${Number((k / unit).toFixed(d))} L` : `< ${1 / unit} L`);
  const whole = round(l.volume);
  const side = (s: PairLap['sides'][0]): LayerText[] | string | null => {
    if (!Array.isArray(s)) return s;
    if (!s.length) return null;
    const list = s.map((p) => round(p.volume));
    const big = s.reduce((a, p, i) => (p.volume > s[a]!.volume ? i : a), 0);
    list[big] = list.reduce((v, x, i) => (i === big ? v : v - x), whole);
    return s.map(({ name, word, thick, volume }, i) => ({ name, ...(word ? { word } : {}), ...(thick === undefined ? {} : { thick: thickText(thick) }), size: say(list[i]!, volume) }));
  };
  return { litres: whole / unit, size: say(whole, l.volume), sides: [side(l.sides[0]), side(l.sides[1])] };
}
/** 두 요소의 켜를 적는 칸(CSV의 머리이자 이슈의 앞말). 1과 2는 간섭 목록의 차례다 */
export const LAYERS = ['겹친 켜 1', '겹친 켜 2'] as const;
/** 켜마다의 것을 적지 못할 때의 앞말 */
export const APART = '켜마다 가르지 못함';
/** 겹친 켜들을 한 줄로(CSV와 이슈). 켜로 되지 않았으면 빈 글 */
export const partsLine = (s: LayerText[] | string | null, text: (ko: string) => string): string =>
  s === null ? '' : typeof s === 'string' ? `${text(APART)}: ${text(s)}` : s.map((p) => [p.word ? text(p.name) : p.name, p.thick, p.size].filter(Boolean).join(' ')).join(' · ');
/** 켜마다의 것을 화면의 글로. 이름은 파일의 글이거나 화면 낱말이다 */
export const layerNodes = (s: LayerText[] | string): (Node | string)[] =>
  typeof s === 'string' ? [h('span', {}, APART), ': ', h('span', {}, s)] : s.flatMap((p, i) => [i ? ' · ' : '', p.word ? h('span', {}, p.name) : data(p.name), h('span', { translate: 'no' }, [p.thick, p.size].flatMap((t) => (t ? [` ${t}`] : [])).join(''))]);
/** 부피가 있는 답인지 */
export const hasVolume = (l: PairLap): l is PairLap & { volume: number } => l.volume !== undefined;
/** 부피를 비운 까닭을 한 줄로: 어느 쪽인지의 번호와 함께 */
export const whyLine = (l: PairLap, text: (ko: string) => string): string => (l.why ?? []).flatMap((w, i) => (w ? [`${i + 1}: ${text(w)}`] : [])).join(' · ');

/** 간섭 CSV에 더할 칸(「겹친 부피 재기」를 누른 뒤에만). 셈하지 않은 짝은 까닭 칸에 그렇다고 적는다 */
export function lapSheet(list: readonly ClashRow[], lapOf: (x: ClashRow) => PairLap | null | undefined, text: (ko: string) => string): { head: string[]; cells(x: ClashRow): (string | number)[] } {
  const said = new Map(list.map((x): [string, (string | number)[]] => {
    const l = lapOf(x);
    if (!l) return [keyOf(x), ['', '', '', text(l === null ? NOT_DONE : '재지 않음')]];
    if (!hasVolume(l)) return [keyOf(x), ['', '', '', whyLine(l, text)]];
    const { litres, sides } = lapText(l);
    return [keyOf(x), [litres, ...sides.map((s) => partsLine(s, text)), '']];
  }));
  const blank = [...said.values()].some((c) => c[3]);
  return { head: ['겹친 부피 (L)', ...LAYERS, ...(blank ? ['부피를 비운 까닭'] : [])], cells: (x) => said.get(keyOf(x))!.slice(0, blank ? 4 : 3) };
}
const keyOf = (x: Pick<ClashRow, 'a' | 'b'>): string => `${x.a},${x.b}`;
/** 메모리가 모자라거나 기능을 받지 못해 셈하지 못한 짝 */
export const NOT_DONE = '재지 못함';
