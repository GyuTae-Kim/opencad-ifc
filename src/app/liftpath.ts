/**
 * 부재 하나를 집어 돌리고 내려놓는 길(128차, 순수 — DOM 없음): 어느 쪽으로, 어느 반경에서 돌면 붐과 매단 부재가 이미 선 것에 닿지 않는지. 거리를 재는 것은 liftswing.ts, 무엇이 이미 섰는지는 liftstage.ts.
 *
 * - 길은 셋이다: 들어 올린 데에서 붐을 도는 반경까지 눕히거나 세우고, 그 반경으로 돌고, 내려놓을 데의 반경까지 다시 눕히거나 세운다. 도는 반경은 들어 올린 데의 것, 내려놓을 데의 것, 정격 표의 줄마다의 것을 차례로 대어 본다.
 *   두 쪽(시계 반대 방향과 시계 방향)을 모두 본다. 돌면서 함께 눕히는 것은 보지 않는다
 * - 들어 올리는 데가 네모면 그 안의 어디서 들든 닿지 않아야 한다: 그 네모가 걸친 각과 반경 모두에서 잰다. 무게 중심이 어긋날 수 있으면 그만큼도 같다
 * - 붐은 겉에서 둘 여유보다 가까우면 막힌 것이다. 매단 부재는 어느 쪽으로 돌아 있을지 모르므로 무게 중심을 축으로 한 둥근 통으로 보고, 지나는 데에 선 것 가운데 가장 높은 것을 여유만큼 위로 넘어간다.
 *   그러려면 후크가 올라가야 하는 높이가 붐의 끝과 정격 표의 후크 높이보다 높으면 막힌 것이다
 * - 매단 부재가 제 붐에 닿는지: 가장 짧은 쪽이 붐을 향해도 닿으면 막힌 것이고, 긴 쪽이 향할 때만 닿으면 돌려 잡으라고 말한다(turn)
 * - 내려놓는 동안은 옆의 것과의 사이를 보지 않는다: 맞닿게 놓는 것이 보통이다. 놓을 자리의 바로 위에 선 것은 liftstage.ts가 본다
 */
import type { V3 } from './liftgauge';
import { Bar, type Crowd, Fan, type Flat, highestIn, nearestTo, SURE, type Sweep, turned } from './liftswing';

type P2 = readonly [number, number];
type Range = readonly [number, number];
/** 붐의 길이 · 밑 점의 높이(크레인이 놓인 데에서) · 밑 점이 도는 가운데보다 앞으로 나간 거리(뒤면 음수) · 두께(m). flat은 수평 붐이다: 높이는 foot이고 ahead가 음수면 뒤로 뻗은 팔이다 */
export interface BoomSize {
  long: number;
  foot: number;
  ahead: number;
  thick: number;
  flat?: true;
}
/** 축에서 본 자리의 범위: 각의 가운데와 반, 반경 */
export interface Spot {
  mid: number;
  half: number;
  r: Range;
}
/** 매단 것: 무게 중심에서 가장 먼 데와 가장 가까운 쪽(수평), 놓일 방향에서 크레인 쪽으로 나온 만큼, 높이 */
export interface Burden {
  wide: number;
  slim: number;
  inward: number;
  tall: number;
  /** 놓일 자리의 밑 */
  low: number;
}
export interface PathRule {
  /** 붐과 매단 부재에서 이미 선 것까지 둘 여유 */
  room: number;
  clear?: number | undefined;
  /** 후크에서 부재의 윗면까지. 없으면 매단 부재는 보지 않는다 */
  sling?: number | undefined;
}
/** 막힌 까닭: 붐이 닿거나 여유가 모자람 · 넘어갈 높이가 모자람 · 부재가 제 붐에 닿음 · 붐의 길이로 되지 않는 반경 · 두 반경의 사이에서 정격이 모자람(잘못 적은 표) */
export type PathWhy = 'boom' | 'high' | 'self' | 'reach' | 'rate';
export interface Path {
  /** 1은 시계 반대 방향(위에서 봄), −1은 시계 방향, 0은 내려놓는 데만 본 것 */
  way: 1 | -1 | 0;
  /** 도는 반경 */
  at: number;
  /** 붐의 겉에서 이미 선 것까지 가장 가까운 거리(닿으면 0 밑). 선 것이 없으면 Infinity */
  clear: number;
  who?: number;
  spot?: V3;
  /** 그때의 붐: 향한 각과 반경 */
  boom?: { th: number; r: number };
  /** 넘어갈 때의 후크: 올라가야 하는 높이와 될 수 있는 높이(크레인이 놓인 데에서), 넘을 것과 그때의 반경 */
  need?: number;
  have?: number;
  over?: number;
  high?: { th: number; r: number; z: number };
  why?: PathWhy;
  /** 긴 쪽이 붐을 향하면 닿는다 */
  turn?: true;
  /** 지나는 토막들과 나르는 것의 밑(높이를 모르면 −Infinity). 함께 선 크레인끼리 볼 때 쓴다(132차) */
  moves?: readonly (Move & { low: number })[];
}
/** 들어 올리는 데와 내려놓는 데, 매단 것의 반지름과 놓일 자리의 밑 */
export interface Ends {
  pick: Spot | null;
  put: Spot;
  wide: number;
  low: number;
}
export interface Swing {
  ok: boolean;
  path: Path;
  ends?: Ends;
  /** 반대쪽으로 돌 때 */
  other?: Path;
}
/** 한 변이 두께인 네모의 귀까지 */
export const halfOf = (b: BoomSize): number => b.thick / Math.SQRT2;
/** 반경마다 붐이 선 각. 그 반경이 되지 않으면 null */
export function leanOf(b: BoomSize, r: number): number | null {
  if (b.flat) return r <= b.long + 1e-9 ? 0 : null;
  const k = (r - b.ahead) / b.long;
  return k > 1 + 1e-9 || k < -1e-9 ? null : Math.acos(Math.min(1, Math.max(0, k)));
}
/** 붐의 끝의 높이(크레인이 놓인 데에서) */
export const tipOf = (b: BoomSize, r: number): number => b.foot + (b.flat ? 0 : b.long * Math.sin(leanOf(b, r) ?? 0));

/** 점이나 네모가 축에서 차지하는 각과 반경 */
export function spotOf([cx, cy]: P2, [x0, y0, x1, y1]: readonly [number, number, number, number]): Spot {
  const near = Math.hypot(Math.max(x0 - cx, cx - x1, 0), Math.max(y0 - cy, cy - y1, 0));
  const far = Math.hypot(Math.max(Math.abs(cx - x0), Math.abs(cx - x1)), Math.max(Math.abs(cy - y0), Math.abs(cy - y1)));
  const mid = Math.atan2((y0 + y1) / 2 - cy, (x0 + x1) / 2 - cx);
  return { mid, half: near > 0 ? [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].reduce((m, [x, y]) => Math.max(m, Math.abs(turned(Math.atan2(y! - cy, x! - cx) - mid))), 0) : Math.PI, r: [near, far] };
}
/** 어긋날 수 있는 만큼의 둘레 */
export const spotAround = ([cx, cy]: P2, [x, y]: P2, slack: number): Spot => ((r) => ({ mid: Math.atan2(y - cy, x - cx), half: slack > 0 ? (r > slack ? Math.asin(slack / r) : Math.PI) : 0, r: [Math.max(0, r - slack), r + slack] as const }))(Math.hypot(x - cx, y - cy));

interface Move {
  from: number;
  to: number;
  r: Range;
  /** 도는 토막 */
  round?: true;
}
const hull = (a: Range, b: Range): Range => [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
/** 길 하나를 토막으로 */
function movesOf(pick: Spot | null, put: Spot, at: Range, way: 1 | -1 | 0): Move[] {
  const end = (s: Spot, r: Range): Move => ({ from: s.mid - s.half, to: s.mid + s.half, r });
  if (!pick || !way) return [end(put, put.r)];
  const round = ((put.mid - pick.mid) * way) % (2 * Math.PI);
  const turn = pick.mid + way * (round < 0 ? round + 2 * Math.PI : round);
  const same = (a: Range, b: Range): boolean => a[0] === b[0] && a[1] === b[1];
  return [
    ...(same(at, pick.r) ? [] : [end(pick, hull(pick.r, at))]),
    { from: Math.min(pick.mid - pick.half, turn - put.half), to: Math.max(pick.mid + pick.half, turn + put.half), r: at, round: true },
    ...(same(at, put.r) ? [] : [end(put, hull(at, put.r))]),
  ];
}
/** 매단 부재의 윗면(z — 밑 점에서)에서 제 붐까지: 안쪽으로 a만큼 나온 것을 붐의 선에서 잰다. 눕히는 동안은 잘게 본다 */
function ownGap(b: BoomSize, z: number, a: number, [a0, a1]: Range): number {
  if (b.flat) return 0 - z;
  const at = (f: number): number => (b.long * Math.sin(f) - z) * Math.cos(f) - a * Math.sin(f);
  const most = b.long + Math.abs(z) + a;
  const n = Math.max(1, Math.ceil(((a1 - a0) * most) / 0.02));
  let low = Infinity;
  for (let i = 0; i <= n; i++) low = Math.min(low, at(a0 + ((a1 - a0) * i) / n));
  return a1 > a0 ? low - 0.01 : low;
}

export interface PathAsk {
  boom: BoomSize;
  /** 크레인이 놓인 높이 */
  z: number;
  /** 들어 올리는 데. 보지 않으면 null */
  pick: Spot | null;
  put: Spot;
  load: Burden;
  rule: PathRule;
  /** 이미 선 것들(도는 축도 여기 있다)과, 그 가운데 들 것 스스로 */
  crowd: Crowd;
  skip: ReadonlySet<number>;
  /** 대어 볼 도는 반경들 */
  stops: readonly number[];
  /** 정격 표의 후크 높이. 그 반경들에서 들 수 없으면 null, 적히지 않았으면 Infinity */
  highAt: (r0: number, r1: number) => number | null;
}
/** 길 하나를 잰다 */
function gauge(ask: PathAsk, way: Path['way'], at: Range): Path {
  const { boom, z, pick, put, load, rule, crowd, skip, highAt } = ask;
  const { axis } = crowd;
  const moves = movesOf(pick, put, at, way);
  const path: Path = { way, at: at[1], clear: Infinity };
  const leans = moves.map(({ r }) => [leanOf(boom, r[1]), leanOf(boom, r[0])] as const);
  if (leans.some(([a, b]) => a === null || b === null)) return { ...path, clear: -Infinity, why: 'reach' };
  const sweeps: Sweep[] = [];
  const own: number[] = [];
  moves.forEach(({ from, to }, i) => {
    const put = (s: Sweep): void => void (sweeps.push(s), own.push(i));
    const level = (x0: number, x1: number): Flat => new Bar(x0, x1, z + boom.foot, z + boom.foot);
    if (boom.flat) {
      put({ from, to, of: level(Math.max(0, boom.ahead), boom.long) });
      if (boom.ahead < 0) put({ from: from + Math.PI, to: to + Math.PI, of: level(0, 0 - boom.ahead) });
    } else put({ from, to, of: new Fan(boom.ahead, z + boom.foot, boom.long, leans[i]![0]!, leans[i]![1]!), ...(boom.ahead < 0 ? { back: true as const } : {}) });
  });
  const got = nearestTo(crowd, sweeps, skip);
  if (got.at) {
    const [x, y] = [got.at[0] - axis[0], got.at[1] - axis[1]];
    const sweep = sweeps[got.turn!]!;
    const k = own[got.turn!]!;
    const tail = boom.flat && sweep.from !== moves[k]!.from ? Math.PI : 0;
    const off = turned(Math.atan2(y, x) - (sweep.from + sweep.to) / 2);
    const half = (sweep.to - sweep.from) / 2;
    const th = turned((sweep.from + sweep.to) / 2 + Math.min(half, Math.max(0 - half, off)) - tail);
    const lean = Math.min(leans[k]![1]!, Math.max(leans[k]![0]!, Math.atan2(got.at[2] - z - boom.foot, Math.max(1e-9, Math.hypot(x, y) - boom.ahead))));
    Object.assign(path, { clear: got.d - SURE - halfOf(boom), who: got.id, spot: got.at, boom: { th, r: boom.flat ? moves[k]!.r[1] : boom.ahead + boom.long * Math.cos(lean) } });
  }
  const lows = moves.map(() => -Infinity);
  const lacks: { by: number; why: PathWhy }[] = [];
  if (path.clear < rule.room) lacks.push({ by: rule.room - path.clear, why: 'boom' });
  if (rule.sling !== undefined) {
    const lift = Math.max(rule.room, rule.clear ?? 0);
    /** 가장 빠듯한 토막 */
    let worst = Infinity;
    moves.forEach(({ from, to, r }, i) => {
      const top = highestIn(crowd, { from, to, r0: r[0], r1: r[1] }, load.wide + rule.room, skip);
      // 지나는 데에 아무것도 없으면 놓인 데에서 그만큼만 든다. 끝 토막에서는 놓일 자리의 위로도 그만큼
      const low = Math.max(top.z, z, i === moves.length - 1 ? load.low : -Infinity) + lift;
      lows[i] = low;
      const need = low + load.tall + rule.sling! - z;
      const have = Math.min(tipOf(boom, r[1]), highAt(r[0], r[1]) ?? 0);
      if (have - need < worst) {
        worst = have - need;
        Object.assign(path, { need, have, high: { th: turned((from + to) / 2), r: r[1], z: low } });
        // 놓일 자리가 지나는 것보다 높으면 넘을 것이 아니라 놓일 높이가 까닭이다
        if (top.id === undefined || top.z < low - lift) delete path.over;
        else path.over = top.id;
      }
      const gap = (a: number): number => ownGap(boom, low + load.tall - z - boom.foot, a, leans[i] as Range) - halfOf(boom);
      if (gap(load.slim) < rule.room) lacks.push({ by: rule.room - gap(load.slim), why: 'self' });
      else if (gap(load.wide) < rule.room) path.turn = true;
    });
    if (worst < 0) lacks.push({ by: 0 - worst, why: 'high' });
    // 놓을 방향으로 돌려 내려놓는 동안
    const end = ownGap(boom, load.low + lift + load.tall - z - boom.foot, load.inward, [leanOf(boom, put.r[1])!, leanOf(boom, put.r[0])!]) - halfOf(boom);
    if (end < rule.room) lacks.push({ by: rule.room - end, why: 'self' });
  }
  path.moves = moves.map((m, i) => ({ ...m, low: lows[i]! }));
  const main = lacks.sort((a, b) => b.by - a.by)[0];
  return main ? { ...path, why: main.why } : path;
}
/** 막힌 길끼리는 덜 모자란 것이 앞 */
const short = (p: Path, room: number): number => (!p.why ? 0 : p.why === 'reach' || p.why === 'rate' ? Infinity : p.why === 'boom' ? room - p.clear : p.why === 'high' ? p.need! - p.have! : 1e3);

/** 두 쪽의 길을 모두 보고, 막히지 않은 것 가운데 붐이 더 멀리 지나는 쪽을 고른다 */
export function swingOf(ask: PathAsk): Swing {
  const { pick, put, rule } = ask;
  const best = (way: Path['way']): Path => {
    let kept: Path | null = null;
    const stops: Range[] = pick && way ? [pick.r, put.r, ...ask.stops.map((r): Range => [r, r])] : [put.r];
    for (const at of stops) {
      // 정격이 모자란 반경으로는 돌지 않는다
      if (pick && way && ask.highAt(...hull(hull(pick.r, at), put.r)) === null) continue;
      const one = gauge(ask, way, at);
      if (!kept || short(one, rule.room) < short(kept, rule.room)) kept = one;
      if (!one.why) break;
    }
    return kept ?? { way, at: put.r[1], clear: -Infinity, why: 'rate' };
  };
  const ends: Ends = { pick, put, wide: ask.load.wide, low: ask.load.low };
  if (!pick) return ((path) => ({ ok: !path.why, path, ends }))(best(0));
  const [a, b] = [best(1), best(-1)];
  const [path, other] = (a.why && b.why ? short(a, rule.room) <= short(b, rule.room) : !a.why && (!!b.why || a.clear >= b.clear)) ? [a, b] : [b, a];
  return { ok: !path.why, path, other, ends };
}
