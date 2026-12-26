/**
 * 종류표의 칸 하나(86차에 wallsheet.ts에서 옮김, 순수 — DOM 없음): 머리(두른 번호와 개수) · 그림 · 글 · 층마다의 표. 벽 종류표(83차)와 기둥 · 보 일람표(86차)가 함께 쓴다. 칸들을 늘어놓는 것은 joinerysheet.ts layCells
 */
import type { ExpressId } from '../contracts';
import { DIM } from './chains';
import { wrapped, type Cell } from './joinerysheet';
import type { PlanCut, PlanLine } from './plancut';
import type { Lettering } from './roomtext';

type P2 = [number, number];
type Sign = NonNullable<PlanCut['signs']>[number];
/** 표의 줄 사이(글자 높이의 비) */
const ROW = 1.75;

export interface KindCell {
  id: ExpressId;
  layer: string;
  mark: string;
  /** 번호를 두르는 테두리(가운데와 글의 너비 · 높이) */
  plate: (x: number, y: number, wide: number, high: number) => PlanLine;
  /** 모두 몇 개인지(없으면 빈 글) */
  count: string;
  /** 그림과 표 사이의 글들 */
  rows: readonly string[];
  /** 그 가운데 꺾지 않을 글(치수의 수가 두 줄로 갈리지 않게 칸을 넓힌다) */
  whole?: string;
  /** 표의 칸 이름들(첫 칸은 왼쪽, 나머지는 오른쪽에 맞춘다)과 줄들. line이면 그 줄의 위에 선을 긋는다 */
  heads: readonly string[];
  /** 칸 이름을 꺾는 너비(글자 높이의 배수 — 없으면 7) */
  fold?: number;
  lines: readonly { words: readonly string[]; line?: boolean }[];
  /** 그림(m): 너비와 높이, 그 밑과 위에 더 드는 높이. draw의 x와 y는 그림 칸의 왼쪽과 그림의 밑이고, room은 칸의 너비다 */
  art: { wide: number; high: number; below: number; over: number; draw: (sheet: PlanCut, x: number, y: number, room: number) => void } | null;
}

export function kindCell({ id, layer, mark, plate, count, rows: said, whole = '', heads: titles, fold = 7, lines, art }: KindCell, pen: Lettering): Cell {
  const t = DIM * pen.size;
  const pad = 0.6 * t;
  const wide = (s: string): number => pen.wide(s) * t;
  const heads = titles.map((s) => wrapped(s, fold, pen.wide));
  const widths = heads.map((h, i) => [...h, ...lines.map((l) => l.words[i]!)].reduce((m, s) => Math.max(m, wide(s)), 0) + 1.2 * t);
  const full = widths.reduce((s, w) => s + w, 0);
  const headRows = heads.reduce((m, l) => Math.max(m, l.length), 1);
  const tableHigh = ((headRows + lines.length) * ROW + 0.6) * t;
  const long = wide(mark);
  const most = Math.max((art?.wide ?? 0) + 2 * pad, full + 2 * pad, 26 * t, wide(whole) * 1.001 + 2 * pad, long + 3 * t + wide(count) + 3 * pad);
  const rows = said.flatMap((r) => wrapped(r, (most - 2 * pad) / t, pen.wide));
  return {
    w: most,
    head: 2.4 * t,
    tall: art ? art.high + art.below + art.over + 2 * pad : 0,
    drop: (art?.below ?? 0) + pad,
    foot: rows.length * 1.6 * t + tableHigh + 2 * pad,
    key: mark,
    marked: false,
    put: (sheet, x, top, base, floor, low) => {
      const sign: Sign = { id, layer, lines: [], texts: [] };
      /** 표가 없는 칸의 표 선은 길이가 0이라 종이에 점으로 찍혔다(108차) */
      const line = (...p: P2[]): void => void ((p[0]![0] !== p[1]![0] || p[0]![1] !== p[1]![1]) && sign.lines.push({ points: p.flat(), closed: false }));
      const text = (s: string, at: number, y: number): void => void sign.texts.push({ text: s, x: at + wide(s) / 2, y, height: t, width: wide(s), left: true });
      sign.lines.push({ points: [x, low, x + most, low, x + most, top, x, top], closed: true });
      const cut = top - 2.4 * t;
      line([x, cut], [x + most, cut]);
      if (floor < cut - 1e-9) line([x, floor], [x + most, floor]);
      sign.lines.push(plate(x + pad + long / 2 + 0.8 * t, cut + 1.2 * t, long, t));
      text(mark, x + pad + 0.8 * t, cut + 1.2 * t);
      if (count) text(count, x + most - pad - wide(count), cut + 1.2 * t);
      rows.forEach((r, i) => text(r, x + pad, floor - pad / 2 - (0.8 + 1.6 * i) * t));
      // 표
      let y = floor - pad - rows.length * 1.6 * t;
      const edges = widths.reduce((l, w) => [...l, l[l.length - 1]! + w], [x + pad]);
      line([x + pad, y], [x + pad + full, y]);
      y -= 0.2 * t;
      heads.forEach((l, i) => l.forEach((s, j) => text(s, i ? edges[i + 1]! - 0.6 * t - wide(s) : edges[0]! + 0.1 * t, y - (0.5 + j) * ROW * t)));
      y -= headRows * ROW * t;
      line([x + pad, y], [x + pad + full, y]);
      lines.forEach((l, k) => {
        if (l.line) line([x + pad, y], [x + pad + full, y]);
        l.words.forEach((s, i) => s && text(s, i ? edges[i + 1]! - 0.6 * t - wide(s) : edges[0]! + 0.1 * t, y - (ROW / 2) * t));
        y -= ROW * t;
        if (k === lines.length - 1) line([x + pad, y - 0.1 * t], [x + pad + full, y - 0.1 * t]);
      });
      sheet.signs!.push(sign);
      art?.draw(sheet, x + pad, base, most - 2 * pad);
    },
  };
}
