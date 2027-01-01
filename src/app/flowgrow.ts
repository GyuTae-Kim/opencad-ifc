/**
 * 덕트를 한 치수 크게 해 보기(125차, 순수 — DOM 없음): 넣은 빠르기나 1 m의 마찰을 넘는 덕트마다 넣은 크기의 표에서 한계에 드는 가장 작은 크기를 고르고, 그것들을 모두 바꾼 그물을 다시 푼다(flowgauge.ts). 표에 적는 것은 flowsheet.ts.
 *
 * - 풍량은 끝에서 정해지므로 크기를 바꿔도 그대로다. 그래서 덕트마다 따로 고를 수 있다. 가장 불리한 끝은 바뀔 수 있어 압력은 처음부터 다시 더한다
 * - 바꾸는 것은 덕트 하나(요소)다: 옆구리에 가지가 붙어 구간이 여럿인 덕트는 그 구간이 모두 한계에 드는 크기다
 * - 둥근 덕트는 지름의 표에서, 네모 덕트는 높이를 그대로 두고 폭만 변의 표에서 고른다. 높이도 키우기로 했으면 폭과 높이를 모두 표에서 골라 넓이가 가장 작은 것이다. 지금보다 작은 변은 쓰지 않는다. 타원 덕트는 바꿔 보지 않는다
 * - 사람이 직접 바꾼 덕트(126차)는 넣은 크기 그대로다: 한계를 넘지 않는 것도, 작게 하는 것도, 꼴을 바꾸는 것도 된다. 표에서 고른 것보다 먼저이고, 직접 바꾼 것만의 답을 따로 준다
 * - 이음쇠는 이어진 덕트의 크기로 셈하던 것이라 함께 커진다. 크기가 달라지는 데에 새로 들 리듀서의 손실은 넣지 않는다
 * - 일의 양: 넘는 덕트마다 표의 크기(높이도 키우면 크기의 제곱)와, 그물을 한 번 더 푸는 일
 */
import type { FlowSet } from './flowbook';
import { type Air, type AirSize, areaIn, blowIn, type FlowNet, type FlowPiece, type FlowPlace, type FlowsSolved, gaugeFlows, rimIn } from './flowgauge';

/** 바꿔 볼 덕트: run은 flowjobs.ts parts의 차례. now가 없으면 표에 드는 크기가 없다 */
export interface Grow {
  run: number;
  was: AirSize;
  now?: AirSize;
  /** 사람이 직접 바꾼 것(126차) */
  hand?: true;
  /** 그 꼴의 크기를 넣지 않았거나(둥근 · 네모) 타원이라 바꿔 보지 못한 것 */
  why?: 'table' | 'round' | 'rect' | 'oval';
}
export interface Grown {
  grows: Map<number, Grow>;
  solved: FlowsSolved;
  /** 직접 바꾼 것과 표에서 고른 것이 섞였으면, 직접 바꾼 것만의 답 */
  hand?: FlowsSolved;
}

/** 넘지 말 빠르기. 주덕트인지 가지인지 가를 수 없으면 둘 가운데 작은 것 */
export const limitAt = (set: FlowSet, place: FlowPlace): number | undefined => (place !== 'either' ? set[place] : set.main === undefined || set.leg === undefined ? (set.main ?? set.leg) : Math.min(set.main, set.leg));
/** 넣은 한계를 넘었는지: 빠르기와 1 m의 마찰. 마찰을 모르면 견주지 않는다 */
export const overBy = (set: FlowSet, { place, speed, rate }: Pick<FlowPiece, 'place' | 'speed' | 'rate'>): { speed: boolean; rate: boolean } => ({
  speed: ((top) => top !== undefined && speed !== undefined && speed > top * (1 + 1e-6))(limitAt(set, place)), rate: set.rate !== undefined && rate !== undefined && rate > set.rate * (1 + 1e-6),
});
/** 지금보다 큰 크기들을 넓이가 작은 것부터. 넓이가 같으면 높이가 그대로인 것, 그다음 둘레가 짧은 것 */
export function largerIn(was: AirSize, { round = [], rect = [], both }: Pick<FlowSet, 'round' | 'rect' | 'both'>): AirSize[] {
  const least = (v: number, now: number): boolean => v >= now - 1e-6;
  const all = was.form === 'round' ? round.map((d): AirSize => ({ form: 'round', w: d, h: d }))
    : was.form === 'rect' ? (both ? [was.h, ...rect.filter((h) => h > was.h + 1e-6)] : [was.h]).flatMap((h) => rect.filter((w) => least(w, was.w)).map((w): AirSize => ({ form: 'rect', w, h }))) : [];
  return all.filter((s) => areaIn(s) > areaIn(was) * (1 + 1e-6)).sort((a, b) => ((d) => (Math.abs(d) > 1e-9 ? d : Number(a.h !== was.h) - Number(b.h !== was.h) || rimIn(a) - rimIn(b)))(areaIn(a) - areaIn(b)));
}
/** 빠르기와 마찰의 한계에 드는 크기인지 */
const holds = (set: FlowSet, { place, flow }: FlowPiece, size: AirSize, air: Air | null, rough: number | undefined): boolean => ((o) => !o.speed && !o.rate)(overBy(set, { place, ...blowIn(flow!, size, air, rough) }));
/** 둥글거나 높이를 그대로 둔 네모에서, 한계에 꼭 드는 크기(표와 상관없이). 낼 수 없으면 없다 */
export function justFits(set: FlowSet, piece: FlowPiece, was: AirSize, air: Air | null, rough: number | undefined): AirSize | undefined {
  if (was.form === 'oval' || piece.flow === null) return undefined;
  const at = (v: number): AirSize => (was.form === 'round' ? { form: 'round', w: v, h: v } : { form: 'rect', w: v, h: was.h });
  let [lo, hi] = [was.w, was.w * 2];
  for (let i = 0; i < 20 && !holds(set, piece, at(hi), air, rough); i++) [lo, hi] = [hi, hi * 2];
  if (!holds(set, piece, at(hi), air, rough)) return undefined;
  for (let i = 0; i < 50; i++) ((m) => (holds(set, piece, at(m), air, rough) ? (hi = m) : (lo = m)))((lo + hi) / 2);
  return at(hi);
}

/** 넘는 덕트를 모두 표의 크기로, 직접 바꾼 덕트(hand — run마다)는 넣은 크기로 바꿔 다시 푼다. 바꿀 것이 없으면 null */
export function growFlows(net: FlowNet, was: FlowsSolved, set: FlowSet, air: Air | null, hand: ReadonlyMap<number, AirSize> = new Map()): Grown | null {
  const tables = !!(set.round || set.rect);
  if (!tables && !hand.size) return null;
  const runs = new Map<number, FlowPiece[]>();
  for (const p of was.pieces) if (p.flow !== null && net.edges[p.edge]!.size) ((run) => (runs.get(run) ?? runs.set(run, []).get(run)!).push(p))(net.edges[p.edge]!.run);
  const grows = new Map<number, Grow>();
  for (const [run, pieces] of runs) {
    const given = hand.get(run);
    if (given) grows.set(run, { run, was: net.edges[pieces[0]!.edge]!.size!, now: given, hand: true });
    if (given || !tables) continue;
    if (!pieces.some((p) => ((o) => o.speed || o.rate)(overBy(set, p)))) continue;
    const { size, rough } = net.edges[pieces[0]!.edge]!;
    const now = largerIn(size!, set).find((s) => pieces.every((p) => holds(set, p, s, air, rough)));
    const { form } = size!;
    grows.set(run, { run, was: size!, ...(now ? { now } : { why: form === 'oval' ? 'oval' as const : set[form] ? 'table' as const : form }) });
  }
  if (!grows.size) return null;
  const mixed = [...grows.values()].some((g) => g.hand) && [...grows.values()].some((g) => !g.hand && g.now);
  return { grows, solved: changed(net, grows, air, set), ...(mixed ? { hand: changed(net, new Map([...grows].filter(([, g]) => g.hand)), air, set) } : {}) };
}
/** 고른 크기로 모두 바꾼 그물의 답 */
function changed(net: FlowNet, grows: ReadonlyMap<number, Grow>, air: Air | null, set: FlowSet): FlowsSolved {
  const edges = net.edges.map((e) => {
    // 입구는 곁의 같은 크기의 덕트를 모두 키울 때만, 그 가운데 작은 것으로: 어느 덕트의 것인지 몰라 압력을 적게 말하지 않는 쪽이다
    const list = (e.run >= 0 ? [e.run] : (e.like ?? [])).map((run) => grows.get(run)?.now);
    const now = list.length && list.every((s) => s) ? list.reduce((a, b) => (areaIn(b!) < areaIn(a!) ? b : a)) : undefined;
    return now ? { ...e, size: now } : e;
  });
  const alike = (a: AirSize | null | undefined, b: AirSize | null | undefined): boolean => !!a && !!b && Math.abs(areaIn(a) - areaIn(b)) <= 0.01 * areaIn(a);
  const sizeOn = (n: number): AirSize | null | undefined => edges.find((e) => e.run === net.nodes[n]!.of && (e.a === n || e.b === n))?.size;
  for (const [i, e] of edges.entries()) {
    // 바로 맞댄 두 덕트의 크기가 같아졌으면 거기의 리듀서는 없어진다
    if (e.turn?.kind !== 'trans' || !alike(sizeOn(e.a), sizeOn(e.b))) continue;
    const { turn: _, ...rest } = e;
    edges[i] = rest;
  }
  return gaugeFlows({ ...net, edges }, air, set.side);
}
