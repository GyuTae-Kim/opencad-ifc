/**
 * 덕트의 바람 빠르기와 압력(124차)의 셈(순수 — DOM 없음): 공기의 밀도와 점도, 마찰 계수, 뿌리(송풍기)에서 끝까지의 풍량과 압력. 덕트와 이음을 모으는 것은 flowjobs.ts, 넣은 값은 flowbook.ts, 표와 그림은 flowsheet.ts. 길이는 m, 풍량은 m³/s, 압력은 Pa.
 *
 * 근거(124차에 읽음):
 * - 곧은 데의 마찰: Darcy-Weisbach — Δp = f · L ÷ Dh · ρV²/2. 둥글지 않은 덕트는 수력 지름 Dh = 4A/P와 실제 단면의 빠르기를 쓴다(Wikipedia 「Darcy–Weisbach equation」)
 * - 마찰 계수: 층류는 64/Re(같은 쪽), 레이놀즈 수 4000부터는 Colebrook-White 1/√f = −2 log(ε/(3.7 Dh) + 2.51/(Re √f))(Wikipedia 「Darcy friction factor formulae」). 2300에서 4000 사이는 어느 쪽인지 정해지지 않는다고 적혀 있다
 * - 점도: 공기의 μ = 2.791e-7 · T^0.7355(−20 ~ 400 °C, T는 K — Wikipedia 「Viscosity」, 25 °C에 18.5 μPa·s라고도 적혀 있다). NASA Glenn의 쪽에 적힌 Sutherland의 식과 상수는 20 °C에서 이보다 3.6% 작은 값을 내어 쓰지 않았다. 밀도: 마른 공기의 ρ = p ÷ (287.05 T)(Wikipedia 「Density of air」)
 * - 네모 덕트의 등가 지름: 1.30 (ab)^0.625 ÷ (a + b)^0.25(Huebscher — Engineering ToolBox). 같은 풍량에서 같은 손실이 나는 둥근 덕트의 지름이고 수력 지름과 다르다. 표에 적기만 하고 셈에는 쓰지 않는다
 *
 * - 풍량은 끝의 것을 뿌리 쪽으로 더한다. 풍량을 모르는 끝이 하나라도 너머에 있으면 그 토막의 풍량은 모르는 것이다. 다른 뿌리가 너머에 있어도 그렇다
 * - 고리: 끊어도 이어지는 토막은 어느 쪽으로 얼마가 지나는지 알 수 없다. 고리의 앞과 뒤의 풍량은 안다
 * - 압력은 모두 전압이다. 뿌리에서 끝까지의 마찰과 이음과 기기의 손실을 더한다. 계수나 기기의 압력이 빠진 데는 0으로 세되 빠졌다고 함께 준다: 그 길의 압력은 「적어도」다
 * - 가장 불리한 끝은 압력이 가장 큰 끝이다. 가장 먼 끝이 아니다
 * - 결정(2026-12-31): 레이놀즈 수 2300 ~ 4000에서는 두 식 가운데 큰 쪽을 쓰고 그런 토막의 수를 말하는 것, 너머에 끝이 하나뿐인 토막을 「끝」, 그 뿌리의 풍량의 절반이 넘게 지나는 토막을 「주덕트」, 나머지를 「가지」로 보는 것, 바람이 곧은 데에서 25° 안으로 꺾이면 티를 곧게 지나는 것으로 보는 것은 스스로 정했다
 * - 일의 양: 뿌리마다 이은 자리와 토막의 수, 끝마다 뿌리까지의 토막의 수
 */
import type { FlowRow } from './flowbook';

export type V3 = [number, number, number];
export interface AirSize {
  form: 'round' | 'rect' | 'oval';
  w: number;
  h: number;
}
export const areaIn = ({ form, w, h }: AirSize): number => (form === 'round' ? (Math.PI * w * w) / 4 : form === 'rect' ? w * h : (Math.PI * Math.min(w, h) ** 2) / 4 + Math.min(w, h) * Math.abs(w - h));
export const rimIn = ({ form, w, h }: AirSize): number => (form === 'round' ? Math.PI * w : form === 'rect' ? 2 * (w + h) : Math.PI * Math.min(w, h) + 2 * Math.abs(w - h));
/** 수력 지름 */
export const wetOf = (s: AirSize): number => (4 * areaIn(s)) / rimIn(s);
/** 등가 지름. 타원 덕트의 식은 읽지 않아 비운다 */
export const equalOf = ({ form, w, h }: AirSize): number | undefined => (form === 'round' ? w : form === 'rect' ? (1.3 * (w * h) ** 0.625) / (w + h) ** 0.25 : undefined);

export interface Air {
  rho: number;
  mu: number;
}
export const airOf = (celsius: number, press: number): Air => ((k) => ({ rho: press / (287.05 * k), mu: 2.791e-7 * k ** 0.7355 }))(celsius + 273.15);
export type Zone = 'smooth' | 'between' | 'rough';
/** 마찰 계수. rel은 거칠기 ÷ 수력 지름 */
export function frictionOf(re: number, rel: number): { f: number; zone: Zone } {
  const lam = 64 / re;
  if (re <= 2300) return { f: lam, zone: 'smooth' };
  // 1/√f = x를 되풀이해 푼다: 오른쪽은 x에 천천히만 달라져 몇 번에 모인다
  let x = 7;
  for (let i = 0; i < 60; i++) {
    const next = -2 * Math.log10(rel / 3.7 + (2.51 * x) / re);
    if (Math.abs(next - x) < 1e-13) break;
    x = next;
  }
  const f = 1 / (x * x);
  return re < 4000 ? { f: Math.max(f, lam), zone: 'between' } : { f, zone: 'rough' };
}

/** 그 단면으로 그 풍량이 지날 때의 빠르기와, 공기를 알면 레이놀즈 수, 거칠기까지 알면 1 m의 마찰(Pa/m) */
export function blowIn(flow: number, size: AirSize, air: Air | null, rough: number | undefined): { speed: number; re?: number; zone?: Zone; rate?: number } {
  const speed = flow / areaIn(size);
  if (!air) return { speed };
  if (!speed) return { speed, re: 0, rate: 0 };
  const d = wetOf(size);
  const re = (air.rho * speed * d) / air.mu;
  if (rough === undefined) return { speed, re };
  const { f, zone } = frictionOf(re, rough / d);
  return { speed, re, zone, rate: (f / d) * ((air.rho * speed * speed) / 2) };
}
/** 토막 하나: 덕트의 두 자리 사이(run), 또는 이음만(long 0, run -1) */
export interface FlowEdge {
  a: number;
  b: number;
  long: number;
  run: number;
  /** 덕트의 안쪽 단면. 이음이면 맞댄 입구를 잰 것 */
  size: AirSize | null;
  rough?: number;
  /** a와 b에서 이 토막 쪽으로 나가는 방향 */
  ways?: readonly [V3 | null, V3 | null];
  /** 덕트의 옆구리에 붙은 이음 */
  side?: true;
  /** 이음쇠끼리 맞댄 입구의 곁에 있는 같은 크기의 덕트들(125차): 모두 키우면 입구도 커진다 */
  like?: readonly number[];
  /** 바로 맞댄 두 덕트가 꺾이거나 크기가 달라진 데: 이음쇠가 없어도 손실이 있다 */
  turn?: { row?: FlowRow; kind: 'bend' | 'trans' };
}
export type NodePart = 'duct' | 'fitting' | 'device' | 'root';
export interface FlowNode {
  part: NodePart;
  at: V3;
  /** 부재의 차례(flowjobs.ts parts). 덕트의 자리면 그 덕트 */
  of: number;
  /** 바람이 드나드는 끝: 풍량(m³/s). 모르면 null, 끝이 아니면 없다 */
  flow?: number | null;
  /** 이 이음에 맞은 손실 계수의 줄과 기기의 압력의 줄 */
  coef?: FlowRow;
  drop?: FlowRow;
  /** 티: 계수의 줄에 꺾인 쪽이 없으면 곧은 쪽의 것을 대신 쓰지 않는다 */
  tee?: true;
  /** 지나는 동안 단면이 바뀔 수 있는 것(리듀서 · 장비) */
  varies?: true;
  /** 송풍기 자체라 속의 손실을 묻지 않는다 */
  bare?: true;
}
export interface FlowNet {
  nodes: readonly FlowNode[];
  edges: readonly FlowEdge[];
  roots: readonly number[];
}
/** 손실을 모르는 까닭: 계수가 없음 · 티의 꺾인 쪽 계수가 없음 · 기기의 압력이 없음 · 단면을 모름 · 거칠기가 없음 · 지나는 풍량을 모름 */
export type Lack = 'coef' | 'side' | 'drop' | 'size' | 'rough' | 'flow';
export interface FlowMiss {
  why: Lack;
  /** 이음이나 기기(nodes의 차례)거나 토막(edges의 차례) */
  node?: number;
  edge?: number;
}
export interface FlowPiece {
  edge: number;
  net: number;
  /** 뿌리 쪽 자리와 끝 쪽 자리 */
  from: number;
  to: number;
  /** 모르면 null. least는 아는 끝만 더한 것 */
  flow: number | null;
  least: number;
  why?: 'end' | 'loop' | 'root';
  speed?: number;
  re?: number;
  zone?: Zone;
  /** Pa/m와 마찰 손실 */
  rate?: number;
  pa?: number;
  ends: number;
  place: FlowPlace;
}
/** 너머에 끝이 하나뿐이면 tail, 송풍기의 풍량의 절반이 넘게 지나면 main, 나머지는 leg. 모르는 풍량이 얼마이냐에 따라 갈리면 either */
export type FlowPlace = 'main' | 'leg' | 'tail' | 'either';
/** 이은 자리에서의 손실(뿌리 쪽에서 to의 토막으로) */
export interface FlowLoss {
  node: number;
  edge: number;
  pa: number;
  miss?: Lack;
  kind: 'one' | 'straight' | 'side' | 'drop' | 'turn';
}
export interface FlowEnd {
  node: number;
  net: number;
  flow: number | null;
  /** 뿌리에서 이 끝까지의 토막들 */
  path: number[];
  long: number;
  /** 압력을 모르면 null과 까닭 */
  pa: number | null;
  why?: 'end' | 'loop' | 'root' | 'air';
  miss: FlowMiss[];
}
/** 뿌리에서 나가는 갈래 하나 */
export interface FlowTree {
  root: number;
  /** 뿌리에 붙은 토막 */
  edge: number;
  flow: number | null;
  least: number;
  ends: number[];
  /** 가장 불리한 끝(ends의 차례)과 그 압력. 하나도 모르면 -1 */
  worst: number;
  pa: number;
  /** 모든 끝의 압력을 빠짐없이 알고, 이어지지 않은 끝도 없을 때만 참 */
  sure: boolean;
  loops: number;
  /** 너머에 있는 다른 뿌리들 */
  rivals: number[];
  /** 같은 계통에 있지만 어느 뿌리에도 이어지지 않은 끝의 수(flowjobs.ts가 센다) */
  stray?: number;
}
export interface FlowsSolved {
  pieces: FlowPiece[];
  losses: FlowLoss[];
  ends: FlowEnd[];
  nets: FlowTree[];
  /** 고리를 이루는 토막들 */
  loops: number[];
  /** 어느 뿌리에서도 닿지 않은 자리들 */
  adrift: Uint8Array;
}
/**
 * 아는 몫 sum을 아는 전체 total과 견준다. 풍량을 모르는 끝 hidden 가운데 inside가 이 토막 너머에 있다(막은 끝은 모르는 것이 아니니 모르는 것은 0보다 크다).
 * 똑같이 둘로 갈린 가지는 꼭 절반이라 더한 차례의 마지막 자리가 이름을 정하지 않게 한다.
 */
const placeIn = (sum: number, total: number, inside: number, hidden: number): 'main' | 'leg' | 'either' => {
  const past = sum - total / 2;
  const edge = total * 1e-9;
  if (!hidden) return past > edge ? 'main' : 'leg';
  if (hidden === Infinity) return 'either';
  // 모르는 것이 모두 이 너머면 더할수록 절반에서 커지고, 모두 밖이면 작아진다
  if (inside === hidden) return past >= -edge ? 'main' : 'either';
  return !inside && past <= edge ? 'leg' : 'either';
};
const STRAIGHT = Math.cos((25 * Math.PI) / 180);
const dot = (a: Readonly<V3>, b: Readonly<V3>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function gaugeFlows({ nodes, edges, roots }: FlowNet, air: Air | null, side: 'fan' | undefined): FlowsSolved {
  const legs: number[][] = nodes.map(() => []);
  edges.forEach((e, i) => (legs[e.a]!.push(i), e.a === e.b || legs[e.b]!.push(i)));
  const rooted = new Set(roots);
  const other = (e: number, n: number): number => (edges[e]!.a === n ? edges[e]!.b : edges[e]!.a);
  const wayAt = (e: number, n: number): V3 | null => edges[e]!.ways?.[edges[e]!.a === n ? 0 : 1] ?? null;
  const pieces: FlowPiece[] = [];
  const losses: FlowLoss[] = [];
  const ends: FlowEnd[] = [];
  const nets: FlowTree[] = [];
  const ringed = new Set<number>();
  const adrift = new Uint8Array(nodes.length).fill(1);
  const speedIn = (flow: number, s: AirSize): number => flow / areaIn(s);
  /** 이음에서 from의 반대쪽으로, 단면이 바뀌지 않는 이음쇠를 지나 가장 가까운 덕트의 단면. 가다가 갈라지거나 단면이 바뀔 수 있는 것을 만나면 모른다 */
  const beyond = (e: number, from: number): AirSize | null | undefined => {
    let [edge, node] = [e, from];
    for (let i = 0; i < 40; i++) {
      const { size, run } = edges[edge]!;
      if (run >= 0) return size;
      node = other(edge, node);
      const on = legs[node]!.filter((x) => x !== edge);
      if (on.length !== 1 || nodes[node]!.part === 'root' || nodes[node]!.varies) return undefined;
      edge = on[0]!;
    }
    return undefined;
  };
  /** 이음의 단면: 그 너머의 덕트, 없으면 이 이음쇠가 단면을 바꾸지 않을 때 반대쪽의 덕트, 그것도 없으면 맞댄 입구를 잰 것 */
  const sizeAt = (e: number, from: number): AirSize | null => {
    const ahead = beyond(e, from);
    if (ahead !== undefined) return ahead;
    const back = nodes[from]!.varies || legs[from]!.length !== 2 ? undefined : beyond(legs[from]!.find((x) => x !== e)!, from);
    return back ?? edges[e]!.size;
  };

  for (const root of roots) {
    adrift[root] = 0;
    // ───────── 뿌리에서 깊이 먼저: 차례와 되돌아가는 가장 이른 자리로 끊으면 갈라지는 토막을 안다 ─────────
    const seat = new Map<number, number>([[root, 0]]);
    const low = new Map<number, number>([[root, 0]]);
    /** 자리마다 뿌리 쪽 토막 */
    const up = new Map<number, number>();
    const order: number[] = [root];
    const stack: { n: number; k: number }[] = [{ n: root, k: 0 }];
    while (stack.length) {
      const top = stack.at(-1)!;
      const e = legs[top.n]![top.k++];
      if (e === undefined) {
        stack.pop();
        const p = stack.at(-1)?.n;
        if (p !== undefined) low.set(p, Math.min(low.get(p)!, low.get(top.n)!));
        continue;
      }
      if (e === up.get(top.n)) continue;
      const m = other(e, top.n);
      if (seat.has(m)) {
        low.set(top.n, Math.min(low.get(top.n)!, seat.get(m)!));
        continue;
      }
      seat.set(m, order.length);
      low.set(m, order.length);
      up.set(m, e);
      order.push(m);
      adrift[m] = 0;
      // 다른 뿌리 너머는 그 뿌리의 것이다
      if (!rooted.has(m)) stack.push({ n: m, k: 0 });
    }
    const bridge = (m: number): boolean => low.get(m)! === seat.get(m)!;
    const parent = (m: number): number => other(up.get(m)!, m);
    // ───────── 끝에서 뿌리로 더한다 ─────────
    const least = new Map<number, number>();
    const count = new Map<number, number>();
    const blind = new Map<number, 'end' | 'root'>();
    /** 너머에 있는, 풍량을 모르는 끝의 수. 다른 송풍기 너머는 어느 쪽으로 얼마인지도 모른다 */
    const hidden = new Map<number, number>();
    for (let i = order.length - 1; i > 0; i--) {
      const m = order[i]!;
      const { flow } = nodes[m]!;
      const rival = rooted.has(m);
      const own = (least.get(m) ?? 0) + (rival ? 0 : (flow ?? 0));
      const n = (count.get(m) ?? 0) + (flow === undefined || flow === 0 || rival ? 0 : 1);
      const dark = rival ? ('root' as const) : flow === null ? ('end' as const) : blind.get(m);
      least.set(m, own);
      count.set(m, n);
      if (dark) blind.set(m, dark);
      const p = parent(m);
      least.set(p, (least.get(p) ?? 0) + own);
      count.set(p, (count.get(p) ?? 0) + n);
      if (dark) blind.set(p, blind.get(p) ?? dark);
      const unseen = (hidden.get(m) ?? 0) + (rival ? Infinity : flow === null ? 1 : 0);
      if (unseen) (hidden.set(m, unseen), hidden.set(p, (hidden.get(p) ?? 0) + unseen));
    }
    // 고리의 토막: 끊어도 이어지는 것과, 되돌아가는 것
    const looped = new Set<number>();
    for (const m of order.slice(1)) if (!bridge(m)) looped.add(up.get(m)!);
    for (const m of order) for (const e of rooted.has(m) && m !== root ? [] : legs[m]!) if (up.get(m) !== e && up.get(other(e, m)) !== e && seat.has(other(e, m)) && !(rooted.has(other(e, m)) && other(e, m) !== root)) looped.add(e);
    for (const e of looped) ringed.add(e);

    const netOf = new Map<number, number>();
    const about = new Map<number, { flow: number | null; why?: 'end' | 'loop' | 'root'; loop: boolean }>();
    for (const m of order.slice(1)) {
      const e = up.get(m)!;
      const p = parent(m);
      if (p === root) {
        netOf.set(m, nets.length);
        nets.push({ root, edge: e, flow: null, least: 0, ends: [], worst: -1, pa: 0, sure: true, loops: 0, rivals: [] });
      } else netOf.set(m, netOf.get(p)!);
      const net = netOf.get(m)!;
      const loop = looped.has(e);
      const why = loop ? ('loop' as const) : blind.get(m);
      const flow = why ? null : least.get(m)!;
      about.set(e, { flow, ...(why ? { why } : {}), loop });
      if (p === root) Object.assign(nets[net]!, { flow, least: least.get(m)! });
      if (rooted.has(m)) nets[net]!.rivals.push(m);
    }
    for (const e of looped) ((n) => n !== undefined && nets[n]!.loops++)(netOf.get(edges[e]!.a) ?? netOf.get(edges[e]!.b));

    // ───────── 토막마다의 빠르기와 마찰 ─────────
    const mine = new Map<number, FlowPiece>();
    const pieceOf = (e: number, from: number, to: number, net: number, n: number, sum: number, info: { flow: number | null; why?: 'end' | 'loop' | 'root' }): void => {
      const { size, long, rough, run } = edges[e]!;
      if (run < 0) return;
      const top = nets[net]!;
      // 송풍기에 붙은 토막은 그 풍량이 모두 지난다
      const place = n <= 1 ? 'tail' : info.why === 'loop' ? 'either' : from === root ? 'main' : placeIn(sum, top.least, hidden.get(to) ?? 0, hidden.get(other(top.edge, root)) ?? 0);
      const piece: FlowPiece = { edge: e, net, from, to, flow: info.flow, least: sum, ends: n, place, ...(info.why ? { why: info.why } : {}) };
      if (info.flow !== null && size) {
        const ran = blowIn(info.flow, size, air, rough);
        Object.assign(piece, ran, ran.rate === undefined ? {} : { pa: ran.rate * long });
      }
      mine.set(e, piece);
      pieces.push(piece);
    };
    for (const m of order.slice(1)) ((e) => pieceOf(e, parent(m), m, netOf.get(m)!, count.get(m)!, least.get(m)!, about.get(e)!))(up.get(m)!);
    // 고리에서 되돌아가는 토막은 나무에 들지 않는다
    for (const e of looped) if (!about.has(e)) ((n) => n !== undefined && pieceOf(e, edges[e]!.a, edges[e]!.b, n, 0, 0, { flow: null, why: 'loop' }))(netOf.get(edges[e]!.a) ?? netOf.get(edges[e]!.b));

    // ───────── 이은 자리마다의 손실 ─────────
    /** 동압(Pa). 모르면 그 까닭 */
    const pv = (e: number, at: number): number | 'flow' | 'size' => {
      const flow = about.get(e)?.flow;
      if (flow === null || flow === undefined || !air) return 'flow';
      const s = sizeAt(e, at);
      return s ? (air.rho * speedIn(flow, s) ** 2) / 2 : 'size';
    };
    const lossAt = (n: number, pe: number, ce: number): FlowLoss | null => {
      const node = nodes[n]!;
      const base = { node: n, edge: ce };
      const by = (v: number | undefined, lack: Lack, kind: FlowLoss['kind']): FlowLoss => {
        if (v === undefined) return { ...base, pa: 0, miss: lack, kind };
        if (!v) return { ...base, pa: 0, kind };
        // 옆구리에 붙은 이음쇠의 모인 쪽은 그 덕트의 뿌리 쪽 토막이다
        const p = pv(side !== 'fan' ? ce : edges[pe]!.side ? (up.get(parent(n)) ?? pe) : pe, n);
        return typeof p === 'string' ? { ...base, pa: 0, miss: p, kind } : { ...base, pa: v * p, kind };
      };
      const { coef, drop } = node;
      if (node.part === 'device') return drop ? { ...base, pa: drop.v, kind: 'drop' } : by(coef?.v, 'drop', 'drop');
      const tee = legs[n]!.length > 2;
      if (node.part === 'duct') {
        if (!tee) return null;
        // 옆구리에 붙은 이음쇠로 나가는 손실은 그 이음쇠의 것이다
        if (nodes[other(ce, n)]!.part === 'fitting' || nodes[other(pe, n)]!.part === 'fitting') return null;
      } else if (!tee && !edges[pe]!.side && !edges[ce]!.side) return by(coef?.v, 'coef', 'one');
      const [p, c] = [wayAt(pe, n), wayAt(ce, n)];
      const straight = !edges[pe]!.side && !edges[ce]!.side && (edges[pe]!.run >= 0 && edges[ce]!.run >= 0 && node.part === 'duct' ? true : !!p && !!c && dot(p, c) < -STRAIGHT);
      if (straight) return by(coef?.v, 'coef', 'straight');
      return by(coef?.side ?? (tee || node.tee ? undefined : coef?.v), coef ? 'side' : 'coef', 'side');
    };
    const own = new Map<number, FlowLoss>();
    for (const m of order.slice(1)) {
      const p = parent(m);
      const ce = up.get(m)!;
      // 바로 맞댄 두 덕트의 꺾임과 단면의 바뀜
      const { turn } = edges[ce]!;
      if (turn) {
        const flow = about.get(ce)!.flow;
        const near = legs[side === 'fan' ? p : m]!.map((e) => edges[e]!.size).find((s) => s);
        const l: FlowLoss = { node: p, edge: ce, kind: 'turn', ...(!turn.row ? { pa: 0, miss: 'coef' as const } : flow !== null && near && air ? { pa: (turn.row.v * air.rho * speedIn(flow, near) ** 2) / 2 } : { pa: 0, miss: flow === null || !air ? ('flow' as const) : ('size' as const) }) };
        own.set(ce, l);
        losses.push(l);
      }
      if (p === root) continue;
      const l = lossAt(p, up.get(p)!, ce);
      if (l) (losses.push(l), own.set(ce, ((was) => (was ? { ...was, pa: was.pa + l.pa, ...(l.miss ? { miss: l.miss } : {}) } : l))(own.get(ce))));
    }
    // ───────── 끝마다의 압력 ─────────
    const start = nodes[root]!;
    for (const m of order.slice(1)) {
      const { flow, drop, coef, part } = nodes[m]!;
      if (flow === undefined || rooted.has(m)) continue;
      const path: number[] = [];
      for (let n = m; n !== root; n = parent(n)) path.push(up.get(n)!);
      path.reverse();
      const end: FlowEnd = { node: m, net: netOf.get(m)!, flow, path, long: path.reduce((s, e) => s + edges[e]!.long, 0), pa: null, miss: [] };
      ends.push(end);
      nets[end.net]!.ends.push(ends.length - 1);
      // 풍량을 모르는 이음도 거기 손실이 없으면 압력을 가르지 않는다(송풍기에 바로 붙은 티의 아는 쪽)
      const dark = path.find((e) => about.get(e)!.why && (edges[e]!.run >= 0 || about.get(e)!.loop || own.get(e)?.miss === 'flow')) ?? path.find((e) => own.get(e)?.miss === 'flow');
      if (!air) end.why = 'air';
      else if (dark !== undefined) end.why = path.some((e) => about.get(e)!.loop) ? 'loop' : (about.get(dark)!.why ?? path.map((e) => about.get(e)!.why).find((w) => w) ?? 'end');
      if (!flow || end.why) continue;
      let pa = 0;
      const lose = (v: number | undefined, miss: FlowMiss | null): void => void ((pa += v ?? 0), miss && end.miss.push(miss));
      if (start.drop) lose(start.drop.v, null);
      else if (!start.bare) lose(0, { why: 'drop', node: root });
      for (const e of path) {
        const piece = mine.get(e);
        if (piece) lose(piece.pa, piece.pa !== undefined ? null : { why: piece.speed === undefined ? 'size' : 'rough', edge: e });
        const l = own.get(e);
        if (l) lose(l.pa, l.miss ? { why: l.miss, ...(l.kind === 'turn' ? { edge: e } : { node: l.node }) } : null);
      }
      // 끝 기기의 압력. 열린 끝은 나가는 쪽 동압에 곱한다
      if (drop) lose(drop.v, null);
      else if (part === 'device') lose(0, { why: 'drop', node: m });
      else ((p) => lose(coef && typeof p === 'number' ? coef.v * p : 0, coef && typeof p === 'number' ? null : { why: coef ? 'size' : 'coef', node: m }))(pv(path.at(-1)!, m));
      end.pa = pa;
    }
  }
  for (const net of nets) {
    for (const i of net.ends) {
      const e = ends[i]!;
      if (e.flow === 0) continue;
      if (e.pa === null || e.miss.length) net.sure = false;
      if (e.pa !== null && (net.worst < 0 || e.pa > net.pa + 1e-9)) (net.worst = i), (net.pa = e.pa);
    }
    if (net.flow === null) net.sure = false;
  }
  return { pieces, losses, ends, nets, loops: [...ringed], adrift };
}
