/**
 * 켜를 적힌 두께대로 쌓은 그림(83차 벽 종류표, 88차에 바닥 · 지붕 · 천장 종류표와 나눠 쓰게 wallsheet.ts에서 옮김, 순수 — DOM 없음): 무늬를 넣은 띠와 두께의 치수, 켜마다의 재질과 두께를 지시선으로 이은 글. 칸은 kindcell.ts
 *
 * - 무늬는 재질마다 하나이고 표에 나온 차례로 고른다. 결정(2026-12-25): 재질의 이름에서 무늬를 짐작하지 않는다(71차와 같음). 어느 무늬가 어느 재질인지는 지시선으로 잇는다. 공기층과 재질이 적히지 않은 켜는 비운다
 */
import { AIR_LAYER, type ExpressId, type WallFact } from '../contracts';
import { chainsOf, DIM, spread } from './chains';
import { wrapped } from './joinerysheet';
import type { KindCell } from './kindcell';
import type { PlanCut, PlanLine } from './plancut';
import type { Lettering, TextLine } from './roomtext';
import { uiText } from './screen';

type P2 = [number, number];
type Sign = NonNullable<PlanCut['signs']>[number];

/** 무늬마다의 [기울기(도), 사이(글자 높이의 비)] */
const PATTERNS: readonly (readonly (readonly [deg: number, gap: number])[])[] = [
  [[45, 0.9]],
  [[-45, 0.9]],
  [[45, 1.5], [-45, 1.5]],
  [[90, 0.7]],
  [[60, 0.5]],
  [[-60, 0.5]],
  [[90, 1.6], [45, 1.6]],
  [[30, 0.45]],
  [[45, 0.8], [-45, 0.8]],
  [[90, 0.35]],
  [[90, 1.6], [-45, 1.6]],
  [[-30, 0.45]],
];
/** 네모(왼쪽 아래가 원점, 너비 w와 높이 h)에 deg로 기운 줄들을 gap 사이로 */
function hatch(w: number, h: number, deg: number, gap: number): number[][] {
  const a = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const at = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => y! * c - x! * s);
  const [lo, hi] = [at.reduce((m, v) => Math.min(m, v)), at.reduce((m, v) => Math.max(m, v))];
  const out: number[][] = [];
  for (let k = Math.ceil(lo / gap + 0.5) - 0.5; k * gap < hi; k++) {
    // 줄의 한 점에서 네모 안의 구간만
    const [x0, y0] = [-s * k * gap, c * k * gap];
    let [p, q] = [-Infinity, Infinity];
    for (const [d, o, m] of [[c, x0, w], [s, y0, h]] as const) {
      if (Math.abs(d) < 1e-9) continue;
      const [u, v] = [-o / d, (m - o) / d].sort((x, y) => x - y) as P2;
      [p, q] = [Math.max(p, u), Math.min(q, v)];
    }
    if (q - p > 1e-4 * gap) out.push([x0 + c * p, y0 + s * p, x0 + c * q, y0 + s * q]);
  }
  return out;
}

/** 종류의 켜(그림의 위에서부터)나, 켜가 적혀 있지 않으면 두께와 재질의 이름들 */
export interface LayerKind {
  layers: WallFact['layers'];
  materials: readonly string[];
  thick?: number;
}
export class LayerArt {
  private readonly tones = new Map<string, number>();
  constructor(private readonly say: (m: number) => string) {}
  /** 무늬를 고를 차례에 재질을 더한다 */
  note({ layers, materials }: LayerKind): void {
    for (const l of layers) if (!l.word && !this.tones.has(l.name)) this.tones.set(l.name, this.tones.size);
    for (const name of materials) if (!this.tones.has(name)) this.tones.set(name, this.tones.size);
  }
  /** 칸에 놓을 그림. ends는 띠의 위와 아래에 적을 말. 두께를 모르면 null */
  art(id: ExpressId, layer: string, kind: LayerKind, ends: readonly [string, string] | null, pen: Lettering): KindCell['art'] {
    const t = DIM * pen.size;
    const wide = (s: string): number => pen.wide(s) * t;
    const layers = kind.layers.length ? kind.layers.map((l) => ({ ...l, text: `${l.word ? uiText(l.name) : l.name} ${l.thick ? this.say(l.thick) : uiText('(막)')}` })) : (kind.thick ?? 0) > 0 ? [{ name: kind.materials.length === 1 ? kind.materials[0]! : '', thick: kind.thick!, text: kind.materials.length ? kind.materials.join(' + ') : uiText('재질이 적혀 있지 않음') }] : [];
    const high = layers.reduce((s, l) => s + (l.thick > 0 ? l.thick : 0), 0);
    const strip = 11 * t;
    const say = layers.map((l) => wrapped(l.text, 20, pen.wide));
    /** 글마다의 높이와, 띠의 밑에서 잰 글의 가운데: 켜의 가운데에 맞추고 서로 겹치면 벌린다(아래 것부터) */
    const tall = say.map((l) => (l.length * 1.5 + 0.3) * t);
    const mids = ((): number[] => {
      const from = layers.map((_, i) => layers.slice(i + 1).reduce((s, l) => s + Math.max(0, l.thick || 0), 0) + Math.max(0, layers[i]!.thick || 0) / 2).reverse();
      const step = [...tall].reverse();
      const off = step.map((_, i) => step.slice(0, i).reduce((s, h) => s + h, 0) + step[i]! / 2);
      return spread(from.map((v, i) => v - off[i]!), 0).map((v, i) => v + off[i]!).reverse();
    })();
    const chain = high ? chainsOf({ n: [-1, 0], u: [0, 1] }, [{ t: 0, w: 0 }, { t: high, w: 0 }], () => [this.say(high)], pen) : null;
    const left = chain ? chain.depth : 0;
    const [below, over] = high ? [Math.max(ends ? 1.6 * t : 0, tall[tall.length - 1]! / 2 - mids[mids.length - 1]!, -(chain?.lo ?? 0)), Math.max(ends ? 1.6 * t : 0, mids[0]! + tall[0]! / 2 - high, (chain?.hi ?? 0) - high)] : [0, 0];
    const listWide = say.flat().reduce((m, s) => Math.max(m, wide(s)), 0);
    return high ? { wide: left + strip + 2.6 * t + listWide, high, below, over, draw: (sheet, x, base) => {
      // base가 띠의 밑이다
      const from = x + left;
      const box = (y0: number, y1: number): PlanLine => ({ points: [from, y0, from + strip, y0, from + strip, y1, from, y1], closed: true });
      sheet.elements.push({ id, layer, lines: [box(base, base + high)] });
      const art: Sign = { id, layer, lines: [], texts: [] };
      let at = base + high;
      layers.forEach((l, i) => {
        const thick = l.thick > 0 ? l.thick : 0;
        const tone = this.tones.get(l.name);
        if (thick && tone !== undefined && !('word' in l && l.word && l.name === AIR_LAYER))
          for (const [deg, gap] of PATTERNS[tone % PATTERNS.length]!) for (const p of hatch(strip, thick, deg, gap * t)) art.lines.push({ points: p.map((v, k) => v + (k % 2 ? at - thick : from)), closed: false });
        if (i) art.lines.push({ points: [from, at, from + strip, at], closed: false });
        const own = say[i]!;
        const mid = base + mids[i]!;
        // 켜의 가운데에서 글로
        art.lines.push({ points: [from + strip, at - thick / 2, from + strip + 1.6 * t, mid, from + strip + 2.2 * t, mid], closed: false });
        own.forEach((s, j) => art.texts.push({ text: s, x: from + strip + 2.6 * t + wide(s) / 2, y: mid + (own.length / 2 - 0.5 - j) * 1.5 * t, height: t, width: wide(s), left: true }));
        at -= thick;
      });
      ends?.forEach((s, i) => art.texts.push({ text: s, x: from + strip / 2, y: i ? base - 0.9 * t : base + high + 0.9 * t, height: t, width: wide(s) } as TextLine));
      sheet.signs!.push(art);
      const dims: Sign = { id, layer, lines: [], texts: [] };
      chain!.draw(0, false, (...p) => void dims.lines.push({ points: p.flatMap(([px, py]) => [px + from, py + base]), closed: false }), (l) => void dims.texts.push({ ...l, x: l.x + from, y: l.y + base }));
      sheet.tags!.push(dims);
    } } : null;
  }
}
