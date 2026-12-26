/**
 * 창에서 열리는 넓이의 몫(97차, 섞인 창과 세 짝 미닫이는 106차 — 순수): 창짝마다의 여는 방식과, 창을 나누는 선의 자리에서. 온 창에 견준 가장 작을 때와 클 때를 준다. 하나도 알 수 없으면 undefined
 *
 * 근거(buildingSMART IFC4.3 「IfcWindowLiningProperties」 · 「IfcWindowPanelProperties」 읽음): FirstMullionOffset · SecondMullionOffset은 세로 중간틀, FirstTransomOffset · SecondTransomOffset은 가로 중간틀의 가운데 선의 자리로, 창 전체에 견준 비율이다(0.5가 가운데).
 *   세로 틀 하나는 DOUBLE_PANEL_VERTICAL과 TRIPLE_PANEL_BOTTOM · TOP · LEFT · RIGHT, 둘째 세로 틀은 TRIPLE_PANEL_VERTICAL, 가로 틀은 그 반대다. PanelPosition과 나눈 꼴이 함께 어느 짝인지 말한다. 자리를 밑에서 재는 것(가로 틀 — 배치의 Z)과 왼쪽에서 재는 것(세로 틀 — X)은 배치의 축에서 읽었다
 * - 경첩이나 축으로 여는 것과 떼어 내는 것은 그 짝의 온 넓이, 붙박이는 0. 여는 방식을 모르는 짝은 0에서 온 넓이까지다
 * - 미닫이(결정 2026-12-26): 미는 쪽으로 나란한 짝에 겹쳐야 열린다. 둘이면 좁은 짝만큼, 셋이면 레일의 수를 몰라 가장 덜 열릴 때(한 짝이 곁의 짝에 겹침)에서 가장 많이 열릴 때(가장 넓은 짝만 남고 겹침)까지다. 곁에 나란한 짝이 없으면(벽 속으로 드는 것일 수 있다) 0에서 온 넓이까지다
 * - 나누는 선의 자리가 적히지 않았으면 모든 짝이 같은 쪽일 때(다 붙박이, 다 여닫이, 두 짝이 다 미닫이)만 안다. 붙박이와 미닫이 한 짝씩이면 절반을 넘지 않는다는 것까지만 안다. 짝의 자리가 적히지 않았으면 자리를 바꿔 놓은 것들의 가장 작은 것과 큰 것이다
 */
/** 나누는 선의 속성들: 세로 틀 둘, 가로 틀 둘 */
export const SPLITS = ['FirstMullionOffset', 'SecondMullionOffset', 'FirstTransomOffset', 'SecondTransomOffset'] as const;
export interface Pane {
  /** 짝의 자리(IfcWindowPanelPositionEnum)와 여는 방식(IfcWindowPanelOperationEnum) */
  at: string;
  way: string;
}
type Kind = 'fixed' | 'turn' | 'slide' | 'none';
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

/** 한 줄이 열리는 몫 */
function rowOpens({ panes, slide }: Row, wayAt: ReadonlyMap<string, string>): Span {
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
    if (kind === 'turn') lo += w;
    hi += w;
  }
  close();
  return [lo, hi];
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
