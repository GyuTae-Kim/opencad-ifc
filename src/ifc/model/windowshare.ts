/**
 * 창에서 열리는 넓이의 몫(97차, 섞인 창과 세 짝 미닫이는 106차 — 순수): 창짝마다의 여는 방식과, 창을 나누는 선의 자리에서. 온 창에 견준 가장 작을 때와 클 때를 준다. 하나도 알 수 없으면 undefined
 *
 * 근거(buildingSMART IFC4.3 「IfcWindowLiningProperties」 · 「IfcWindowPanelProperties」 읽음): FirstMullionOffset · SecondMullionOffset은 세로 중간틀, FirstTransomOffset · SecondTransomOffset은 가로 중간틀의 가운데 선의 자리로, 창 전체에 견준 비율이다(0.5가 가운데).
 *   세로 틀 하나는 DOUBLE_PANEL_VERTICAL과 TRIPLE_PANEL_BOTTOM · TOP · LEFT · RIGHT, 둘째 세로 틀은 TRIPLE_PANEL_VERTICAL, 가로 틀은 그 반대다. PanelPosition과 나눈 꼴이 함께 어느 짝인지 말한다. 자리를 밑에서 재는 것(가로 틀 — 배치의 Z)과 왼쪽에서 재는 것(세로 틀 — X)은 배치의 축에서 읽었다
 * - 경첩이나 축으로 여는 것과 떼어 내는 것은 그 짝의 온 넓이, 붙박이는 0. 여는 방식을 모르는 짝은 0에서 온 넓이까지다
 * - 미닫이(결정 2026-12-26): 미는 쪽으로 나란한 짝에 겹쳐야 열린다. 둘이면 좁은 짝만큼, 셋이면 레일의 수를 몰라 가장 덜 열릴 때(한 짝이 곁의 짝에 겹침)에서 가장 많이 열릴 때(가장 넓은 짝만 남고 겹침)까지다. 곁에 나란한 짝이 없으면(벽 속으로 드는 것일 수 있다) 0에서 온 넓이까지다
 * - 나누는 선의 자리가 적히지 않았으면 모든 짝이 같은 쪽일 때(다 붙박이, 다 여닫이, 두 짝이 다 미닫이)만 안다. 붙박이와 미닫이 한 짝씩이면 절반을 넘지 않는다는 것까지만 안다. 짝의 자리가 적히지 않았으면 자리를 바꿔 놓은 것들의 가장 작은 것과 큰 것이다
 */
import type { Sash, SashParts, SashWay } from '../../contracts';

type Kind = Sash['kind'];
/** 나누는 선의 속성들: 세로 틀 둘, 가로 틀 둘 */
export const SPLITS = ['FirstMullionOffset', 'SecondMullionOffset', 'FirstTransomOffset', 'SecondTransomOffset'] as const;
export interface Pane {
  /** 짝의 자리(IfcWindowPanelPositionEnum)와 여는 방식(IfcWindowPanelOperationEnum) */
  at: string;
  way: string;
}
type Span = [number, number];
/** 나란한 짝들: 자리마다 폭의 몫. slide는 거기서 미는 쪽, by는 이 줄이 온 창에서 차지하는 몫 */
interface Row {
  panes: { at: string; w: number }[];
  slide: 'SLIDINGHORIZONTAL' | 'SLIDINGVERTICAL';
  by: number;
}

const HORIZONTAL = 'SLIDINGHORIZONTAL';
const VERTICAL = 'SLIDINGVERTICAL';
const between = (v: number | undefined, least = 0): v is number => typeof v === 'number' && v > least && v < 1;

/** 나눈 꼴마다의 줄들. 나누는 선의 자리가 없거나 어긋나면 null */
function rowsOf(shape: string, [m1, m2, t1, t2]: readonly (number | undefined)[]): Row[] | null {
  const pair = (a: string, b: string, w: number, slide: Row['slide'], by: number): Row => ({ panes: [{ at: a, w }, { at: b, w: 1 - w }], slide, by });
  const lone = (at: string, by: number): Row => ({ panes: [{ at, w: 1 }], slide: HORIZONTAL, by });
  switch (shape) {
    case 'DOUBLE_PANEL_VERTICAL':
      return between(m1) ? [pair('LEFT', 'RIGHT', m1, HORIZONTAL, 1)] : null;
    case 'DOUBLE_PANEL_HORIZONTAL':
      return between(t1) ? [pair('BOTTOM', 'TOP', t1, VERTICAL, 1)] : null;
    case 'TRIPLE_PANEL_VERTICAL':
      return between(m1) && between(m2, m1) ? [{ panes: [{ at: 'LEFT', w: m1 }, { at: 'MIDDLE', w: m2 - m1 }, { at: 'RIGHT', w: 1 - m2 }], slide: HORIZONTAL, by: 1 }] : null;
    case 'TRIPLE_PANEL_HORIZONTAL':
      return between(t1) && between(t2, t1) ? [{ panes: [{ at: 'BOTTOM', w: t1 }, { at: 'MIDDLE', w: t2 - t1 }, { at: 'TOP', w: 1 - t2 }], slide: VERTICAL, by: 1 }] : null;
    case 'TRIPLE_PANEL_BOTTOM':
      return between(m1) && between(t1) ? [lone('BOTTOM', t1), pair('LEFT', 'RIGHT', m1, HORIZONTAL, 1 - t1)] : null;
    case 'TRIPLE_PANEL_TOP':
      return between(m1) && between(t1) ? [lone('TOP', 1 - t1), pair('LEFT', 'RIGHT', m1, HORIZONTAL, t1)] : null;
    case 'TRIPLE_PANEL_LEFT':
      return between(m1) && between(t1) ? [lone('LEFT', m1), pair('BOTTOM', 'TOP', t1, VERTICAL, 1 - m1)] : null;
    case 'TRIPLE_PANEL_RIGHT':
      return between(m1) && between(t1) ? [lone('RIGHT', 1 - m1), pair('BOTTOM', 'TOP', t1, VERTICAL, m1)] : null;
    default:
      return null;
  }
}

/** 한 줄이 열리는 몫. slides면 미닫이가 겹쳐 비는 몫만 */
function rowOpens({ panes, slide }: Row, wayAt: ReadonlyMap<string, string>, slides = false): Span {
  let [lo, hi] = [0, 0];
  /** 서로 겹쳐 밀 수 있게 이어진 미닫이와 붙박이 */
  let run: { w: number; moves: boolean }[] = [];
  const close = (): void => {
    const moving = run.filter((p) => p.moves);
    const all = run.reduce((s, p) => s + p.w, 0);
    if (moving.length && run.length === 1) hi += all;
    else if (moving.length) {
      lo += run.reduce((m, p, i) => (p.moves ? Math.min(m, p.w, Math.min(run[i - 1]?.w ?? Infinity, run[i + 1]?.w ?? Infinity)) : m), Infinity);
      hi += Math.min(moving.reduce((s, p) => s + p.w, 0), all - run.reduce((m, p) => Math.max(m, p.w), 0));
    }
    run = [];
  };
  for (const { at, w } of panes) {
    const way = wayAt.get(at)!;
    const kind = kindOf(way);
    if (kind === 'fixed' || way === slide) {
      run.push({ w, moves: kind === 'slide' });
      continue;
    }
    close();
    if (slides && kind !== 'slide') continue;
    if (kind === 'turn') lo += w;
    hi += w;
  }
  close();
  return [lo, hi];
}

/** 짝마다의 네모: 왼쪽 · 밑 · 오른쪽 · 위(온 창에 견준 몫). 나누는 세로 틀의 자리를 모르면 왼쪽과 오른쪽이 없다 */
type Rect = [x0: number | null, y0: number, x1: number | null, y1: number];
function rectsOf(shape: string, [m1, m2, t1, t2]: readonly (number | undefined)[]): Map<string, Rect> | null {
  const [m, t] = [between(m1), between(t1)];
  const map = (l: Record<string, Rect>): Map<string, Rect> => new Map(Object.entries(l));
  switch (shape) {
    case 'DOUBLE_PANEL_VERTICAL':
      return map(m ? { LEFT: [0, 0, m1!, 1], RIGHT: [m1!, 0, 1, 1] } : { LEFT: [null, 0, null, 1], RIGHT: [null, 0, null, 1] });
    case 'TRIPLE_PANEL_VERTICAL':
      return map(m && between(m2, m1) ? { LEFT: [0, 0, m1!, 1], MIDDLE: [m1!, 0, m2, 1], RIGHT: [m2, 0, 1, 1] } : { LEFT: [null, 0, null, 1], MIDDLE: [null, 0, null, 1], RIGHT: [null, 0, null, 1] });
    case 'DOUBLE_PANEL_HORIZONTAL':
      return t ? map({ BOTTOM: [0, 0, 1, t1!], TOP: [0, t1!, 1, 1] }) : null;
    case 'TRIPLE_PANEL_HORIZONTAL':
      return t && between(t2, t1) ? map({ BOTTOM: [0, 0, 1, t1!], MIDDLE: [0, t1!, 1, t2], TOP: [0, t2, 1, 1] }) : null;
    case 'TRIPLE_PANEL_BOTTOM':
      return t ? map({ BOTTOM: [0, 0, 1, t1!], LEFT: [m ? 0 : null, t1!, m ? m1! : null, 1], RIGHT: [m ? m1! : null, t1!, m ? 1 : null, 1] }) : null;
    case 'TRIPLE_PANEL_TOP':
      return t ? map({ TOP: [0, t1!, 1, 1], LEFT: [m ? 0 : null, 0, m ? m1! : null, t1!], RIGHT: [m ? m1! : null, 0, m ? 1 : null, t1!] }) : null;
    case 'TRIPLE_PANEL_LEFT':
      return t ? map({ LEFT: [m ? 0 : null, 0, m ? m1! : null, 1], BOTTOM: [m ? m1! : null, 0, m ? 1 : null, t1!], TOP: [m ? m1! : null, t1!, m ? 1 : null, 1] }) : null;
    case 'TRIPLE_PANEL_RIGHT':
      return t ? map({ RIGHT: [m ? m1! : null, 0, m ? 1 : null, 1], BOTTOM: [m ? 0 : null, 0, m ? m1! : null, t1!], TOP: [m ? 0 : null, t1!, m ? m1! : null, 1] }) : null;
    default:
      return null;
  }
}
/**
 * 창짝마다의 자리와, 다 열었을 때 비는 폭과 높이의 몫(119차 — 떨어질 수 있는 가장자리의 창). 짝의 자리(PanelPosition)나 가로 틀의 자리를 몰라 어느 높이에 있는지 알 수 없으면 undefined.
 * 여닫이와 젖히는 창과 떼어 내는 창은 그 짝의 크기다: 얼마까지 열리게 묶었는지는 명세의 속성에 없다. 미닫이는 겹칠 수 있는 만큼(레일의 수를 모르므로 가장 많이 열릴 때)이고, 곁에 나란한 짝이 없으면 그 짝의 크기다. 모르는 폭이나 높이는 null
 */
export function sashesOf(partition: string, panes: readonly Pane[], splits: readonly (number | undefined)[] = []): Sash[] | undefined {
  if (panes.length === 1 && !/^(DOUBLE|TRIPLE)/.test(partition)) return ((kind) => [{ at: [0, 0, 1, 1], kind, clear: kind === 'turn' || kind === 'slide' ? [1, 1] : [null, null] }] as Sash[])(kindOf(panes[0]!.way));
  const rects = rectsOf(partition, splits);
  if (!rects || panes.length !== rects.size || new Set(panes.map((p) => p.at)).size !== panes.length || !panes.every((p) => rects.has(p.at))) return undefined;
  const list = panes.map(({ at, way }) => ({ rect: rects.get(at)!, way, kind: kindOf(way) }));
  return list.map(({ rect, way, kind }): Sash => {
    const size = ([x0, y0, x1, y1]: Rect): [number | null, number] => [x0 === null || x1 === null ? null : x1 - x0, y1 - y0];
    const own = size(rect);
    if (kind !== 'slide') return { at: rect, kind, clear: kind === 'turn' ? own : [null, null] };
    // 미는 쪽으로 나란한 짝들. 다른 방식의 짝이 섞였으면 어디까지 겹치는지 모른다: 그 짝의 크기를 넘지는 않는다
    const k = way === HORIZONTAL ? 0 : 1;
    const row = list.filter((o) => Math.abs((o.rect[1 - k] ?? 0) - (rect[1 - k] ?? 0)) < 1e-9 && Math.abs((o.rect[3 - k] ?? 0) - (rect[3 - k] ?? 0)) < 1e-9);
    if (row.length < 2 || row.some((o) => o.kind !== 'fixed' && o.way !== way)) return { at: rect, kind, clear: own };
    const longs = row.map((o) => size(o.rect)[k]);
    if (longs.some((l) => l === null)) return { at: rect, kind, clear: [null, own[1]] };
    const all = (longs as number[]).reduce((s, l) => s + l, 0);
    const most = Math.min((longs as number[]).reduce((s, l, i) => s + (row[i]!.kind === 'slide' ? l : 0), 0), all - (longs as number[]).reduce((m, l) => Math.max(m, l), 0));
    return { at: rect, kind, clear: k ? [own[0], most] : [most, own[1]] };
  });
}

const kindOf = (way: string): Kind => (way === 'FIXEDCASEMENT' ? 'fixed' : /^(SIDEHUNG|TILTANDTURN|TOPHUNG|BOTTOMHUNG|PIVOT|REMOVABLE)/.test(way) ? 'turn' : way.startsWith('SLIDING') ? 'slide' : 'none');
const orders = <T>(l: readonly T[]): T[][] => (l.length < 2 ? [[...l]] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((rest) => [x, ...rest])));

/** 열리는 넓이의 몫. partition은 창의 나눈 꼴, splits는 SPLITS의 값들(없으면 undefined) */
export function openShare(partition: string, panes: readonly Pane[], splits: readonly (number | undefined)[] = []): [number, number] | undefined {
  const many = ({ SINGLE: 1, DOUBLE: 2, TRIPLE: 3 } as Partial<Record<string, number>>)[partition.split('_')[0]!];
  if (!panes.length || (many !== undefined && many !== panes.length)) return undefined;
  const kinds = panes.map((p) => kindOf(p.way));
  if (kinds.every((k) => k === 'fixed')) return [0, 0];
  if (kinds.every((k) => k === 'turn')) return [1, 1];
  const rows = rowsOf(partition, splits);
  if (!rows) {
    if (panes.length !== 2 || !kinds.every((k) => k === 'slide' || k === 'fixed')) return undefined;
    return kinds.every((k) => k === 'slide') ? [0.5, 0.5] : [0, 0.5];
  }
  const seats = rows.flatMap((r) => r.panes.map((p) => p.at));
  const told = new Set(panes.map((p) => p.at)).size === seats.length && panes.every((p) => seats.includes(p.at));
  let out: Span | undefined;
  for (const list of told ? [panes] : orders(panes)) {
    const wayAt = new Map(told ? list.map((p) => [p.at, p.way]) : seats.map((at, i) => [at, list[i]!.way]));
    const [lo, hi] = rows.reduce<Span>((s, r) => (([a, b]) => [s[0] + a * r.by, s[1] + b * r.by] as Span)(rowOpens(r, wayAt)), [0, 0]);
    out = out ? [Math.min(out[0], lo), Math.max(out[1], hi)] : [lo, hi];
  }
  return out && out[1] - out[0] < 1 - 1e-9 ? out : undefined;
}

const wayOf = (way: string): SashWay => (way === 'FIXEDCASEMENT' ? 'fixed' : /^(SIDEHUNG|TILTANDTURN)/.test(way) ? 'side' : /^(TOPHUNG|BOTTOMHUNG)/.test(way) ? 'hung' : way.startsWith('PIVOT') ? 'pivot' : way.startsWith('SLIDING') ? 'slide' : way.startsWith('REMOVABLE') ? 'off' : 'none');
/**
 * 여는 갈래마다 온 창에서 차지하는 몫(125차 — 방마다 창의 넓이에서 사람이 갈래마다 열린 것으로 셀 몫을 넣는다). 나누는 선을 몰라 몫을 모르면 갈래만 준다. 짝의 수가 나눈 꼴과 다르면 모르는 짝이 더 있는 것이다
 */
export function sashWays(partition: string, panes: readonly Pane[], splits: readonly (number | undefined)[] = []): { ways: SashWay[]; parts?: SashParts[] } | undefined {
  if (!panes.length) return undefined;
  const many = ({ SINGLE: 1, DOUBLE: 2, TRIPLE: 3 } as Partial<Record<string, number>>)[partition.split('_')[0]!];
  const odd = many !== undefined && many !== panes.length;
  const ways = [...new Set([...panes.map((p) => wayOf(p.way)), ...(odd ? ['none' as const] : [])])];
  if (odd) return { ways };
  const rows = rowsOf(partition, splits);
  if (!rows) {
    if (ways.length > 1) return { ways };
    const slides: Span = ways[0] !== 'slide' ? [0, 0] : panes.length === 2 ? [0.5, 0.5] : [0, 1];
    return { ways, parts: [{ share: { [ways[0]!]: 1 }, slides }] };
  }
  const seats = rows.flatMap((r) => r.panes.map((p) => p.at));
  const told = new Set(panes.map((p) => p.at)).size === seats.length && panes.every((p) => seats.includes(p.at));
  const parts = (told ? [panes] : orders(panes)).map((list): SashParts => {
    const wayAt = new Map(told ? list.map((p) => [p.at, p.way]) : seats.map((at, i) => [at, list[i]!.way]));
    const share: SashParts['share'] = {};
    for (const r of rows) for (const p of r.panes) ((w) => (share[w] = (share[w] ?? 0) + p.w * r.by))(wayOf(wayAt.get(p.at)!));
    return { share, slides: rows.reduce<Span>((s, r) => (([a, b]) => [s[0] + a * r.by, s[1] + b * r.by] as Span)(rowOpens(r, wayAt, true)), [0, 0]) };
  });
  return { ways, parts: [...new Map(parts.map((p) => [JSON.stringify(p), p])).values()] };
}
