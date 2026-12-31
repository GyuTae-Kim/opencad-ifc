/**
 * 계단이나 경사로 하나를 형상에서 잰다(92차, 순수 — DOM 없음): 단의 수 · 높이 · 너비, 참, 난간, 머리 위 높이, 오르는 길을 편 단면. 밟는 면을 찾아 잇는 것은 stairtops.ts, 계단마다 모으는 것은 stairjobs.ts, 도면에 놓는 것은 stairsheet.ts.
 *
 * - 단 높이: 이어진 두 디딤면의 높이의 차이. 첫 단은 아래 바닥에서, 마지막 단은 위 바닥까지다. 바닥은 계단 밖의 바닥판 · 마감의 윗면에서 찾고, 없으면 층의 높이다. 둘 다 없으면 그 단은 모른다고 한다.
 *   바닥에 묻히거나 바닥과 높이가 같은 디딤면은 단이 아니다
 * - 단 너비: 디딤판의 앞 끝에서 다음 디딤판의 앞 끝까지의 수평 거리(IFC의 TreadLength와 같다). 챌면이 기울었거나 디딤판이 겹쳐도 겹친 만큼은 들지 않는다. 앞 끝은 위쪽 면의 둘레에서 아래쪽 면에 닿은 변이다.
 *   돌음단은 가운데에서 잰 것과, 좁은 끝에서 0.3 m 떨어진 데서 잰 것을 둘 다 준다
 * - 참: 길이 60° 넘게 꺾이는 면, 곧게 지나가면 다른 단의 1.5배보다 깊은 면, 비스듬히 지나가면 1.8배보다 깊은 면
 * - 머리 위 높이: 디딤판의 앞 끝들을 이은 선(참에서는 바닥)에서 위에 있는 것의 밑까지의 가장 짧은 연직 거리. 계단의 폭 전체에서 본다: 밟는 면의 드러난 데와 위에 있는 것의 아래를 보는 면을 겹쳐 그 귀에서 셈하므로 어림이 아니다.
 *   디딤면에서 잰 것도 함께 준다(이은 선보다 단 하나까지 길다). 난간과 문은 보지 않고, 1.3 m보다 낮은 것은 바닥판 · 보 · 지붕만 본다(옆판 · 난간벽 · 제 디딤판의 밑). 밟는 면의 옆 끝 3 cm와, 벽이나 기둥이 선 데는 뺀다
 * - 굽은 경사로(기운 면이 조금씩 꺾이며 이어짐)는 재지 않고 그렇다고 한다
 * - 결정(2026-12-26): 60° · 1.5배 · 1.8배 · 0.3 m · 1.3 m · 3 cm는 스스로 정했다
 * - 일의 양: 디딤면마다 그 위에 있는 것의 삼각형, 편 단면의 토막마다 곁에 있는 것의 삼각형
 */
import earcut from 'earcut';
import type { ExpressId } from '../contracts';
import { patchesOf } from './areagauge';
import { cutRegions } from './beyond';
import { soup } from './ductgauge';
import { areaOf, loopsIn, outlineOf, segsOf, type Loops, type Segs } from './planarea';
import { clipSegments, cutEdges, joinSegments, joinTol, simplify, type CutElement, type Paced, type PlanLine } from './plancut';
import { clip } from './roomgauge';
import { boxOf, Shelf, type Box } from './shelf';
import { dot, go, HIGH, LOW, nearby, normalOf, routesIn, sideOf, sidesOn, sub, topsIn, TOUCH, type P2, type Side, type Top } from './stairtops';

export type StairKind = 'straight' | 'turned' | 'back' | 'winding' | 'ramp';
/** 재지 못한 까닭: 형상이 없음, 밟는 면이 없음, 밟는 면이 이어지지 않음, 굽은 경사로 */
export type StairWhy = 'bare' | 'flat' | 'apart' | 'curved';
/** 층 하나의 높이(장면 z)와 이름 */
export interface Level {
  z: number;
  name: string;
}
/** 디딤판의 앞 끝: 오르는 쪽을 보고 왼쪽 p, 오른쪽 q, 가운데 m, 내려가는 쪽 n */
export interface Nose {
  p: P2;
  q: P2;
  m: P2;
  n: P2;
}
/** 두 끝(바닥) 사이의 면 하나: 디딤판이나 참 */
export interface Tread {
  ids: ReadonlySet<ExpressId>;
  z: number;
  landing: boolean;
  /** 앞 끝에서 다음 앞 끝까지(가운데에서). 참이면 들어온 쪽으로 잰 깊이 */
  going: number;
  /** 돌음단이면 좁은 끝에서 0.3 m인 데서 잰 것 */
  inner?: number;
  /** 디딤판의 앞 끝의 길이, 참이면 옆으로 잰 폭 */
  wide: number;
  /** 길이 꺾인 각(도, 왼쪽이 +) */
  turn: number;
  /** 기운 면(경사로)의 기울기 */
  slope?: number;
  loops: Loops;
  /** 가장 낮은 머리 위 높이: 앞 끝을 이은 선에서, 디딤면에서 */
  head?: Head;
}
export interface Head {
  clear: number;
  tread: number;
  at: P2;
  /** 편 단면에서의 자리와 그 밑의 높이 */
  s: number;
  z: number;
  id: ExpressId;
}
/** 두 끝의 바닥: 어디서 알았는지(바닥판 · 계단의 면이 바닥과 같은 높이 · 층의 높이) */
export interface End {
  z: number;
  from: 'slab' | 'level' | 'storey';
}
/** 참이나 바닥 사이의 이어진 단들. first와 last는 단의 차례(rises의 자리) */
export interface Flight {
  first: number;
  last: number;
  /** 모르는 단(바닥을 찾지 못함)은 뺀 것의 가장 낮은 것과 높은 것, 모두 더한 높이 */
  low: number;
  high: number;
  total: number;
  /** 디딤판의 수와 너비의 가장 좁은 것과 넓은 것(돌음단은 가운데와 좁은 끝 쪽), 다 더한 길이, 폭 */
  treads: number;
  goings: [number, number] | null;
  inners: [number, number] | null;
  run: number;
  wides: [number, number] | null;
  slope?: number;
  /** 왼쪽과 오른쪽 난간의 높이(앞 끝에서 — 가장 낮은 것과 높은 것) */
  rails: [[number, number] | null, [number, number] | null];
}
export interface StairRun {
  kind: StairKind;
  treads: Tread[];
  /** 단마다의 높이. 모르면 null. 첫 단은 아래 바닥에서 첫 면까지다 */
  rises: (number | null)[];
  ends: [End | null, End | null];
  flights: Flight[];
  /** 단마다의 앞 끝과, 편 단면에서의 자리 */
  noses: Nose[];
  stations: number[];
  /** 가운데를 따라가는 길 */
  path: P2[];
  /** 가장 낮은 머리 위 높이(clear와 tread는 저마다 가장 낮은 것). 위에 아무것도 없으면 null */
  head: (Head & { tread_: number }) | null;
  /** 평면의 조각들: 면의 차례 [처음, 끝](겹쳐 보이지 않게, 층마다 나눈 것)과 아래 층의 이름 */
  parts: { from: number; to: number; level: string }[];
  /** 두 끝의 층의 이름(모르면 빈 글) */
  names: [string, string];
  /** 층의 높이와 같은 참의 이름(면의 차례마다) */
  stops: Map<number, string>;
  /** 편 단면에서 자른 것들(가로는 길을 따라 잰 것, 세로는 장면의 z)과 난간의 윗선 */
  cuts: { id: ExpressId; layer: string; own: boolean; regions: number[][][]; lines: PlanLine[] }[];
  rail: PlanLine[];
  /** 평면에 함께 그릴 벽과 기둥(조각마다) */
  walls: PlanLine[][];
}
export interface StairGauge {
  runs: StairRun[];
  why?: StairWhy;
}

/** 바닥이 될 수 있는 것, 머리 위로 보지 않는 것, 낮게 걸려도 머리 위로 보는 것, 평면에 함께 그리는 것 */
const FLOOR = /^Ifc(Slab|Covering|Footing|Roof|Plate|BuildingElementProxy|Stair|Ramp|Site|Geographic|Pavement|Course)/;
const NOT_OVER = /^Ifc(Space|SpatialZone|External|Opening|Voiding|Virtual|Annotation|Grid|Site|Geographic|Railing|Door|Reinforc|Tendon|Furni|SystemFurniture)/;
const HUNG = /^Ifc(Slab|Roof|Beam|Footing)/;
const UPRIGHT = /^Ifc(Wall|Column|CurtainWall)/;
const CUT = /^Ifc(Slab|Roof|Beam|Footing|Covering|Wall|Stair|Ramp|Plate|Member|Column|BuildingElement)/;
const RAIL = /^IfcRailing/;
const OWN_LOW = 1.3;
const EDGE = 0.03;
const INNER = 0.3;
/** 편 단면을 두 끝에서 더 그리는 길이(m) */
export const PAST = 0.9;

const unit = (d: Readonly<P2>): P2 => ((l) => [d[0] / l, d[1] / l] as P2)(Math.hypot(d[0], d[1]) || 1);
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];
const rightOf = (n: Readonly<P2>): P2 => [0 - n[1], n[0]];
const mid = (a: Readonly<P2>, b: Readonly<P2>): P2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const span = (l: readonly number[]): [number, number] | null => (l.length ? [l.reduce((m, v) => Math.min(m, v)), l.reduce((m, v) => Math.max(m, v))] : null);
const touches = (a: Box, b: ArrayLike<number>, by = 0): boolean => a[0] <= b[3]! + by && a[2] >= b[0]! - by && a[1] <= b[4]! + by && a[3] >= b[1]! - by;

/** 닿은 변들을 향한 쪽이 비슷한 것끼리(20°). 긴 것부터 */
function facing(sides: readonly Side[]): { n: P2; len: number; list: Side[] }[] {
  const out: { n: P2; len: number; list: Side[] }[] = [];
  for (const s of [...sides].sort((a, b) => b.len - a.len)) {
    const own = out.find((g) => dot(g.n, s.n) > 0.94);
    if (own) (own.list.push(s), (own.len += s.len));
    else out.push({ n: s.n, len: s.len, list: [s] });
  }
  return out.sort((a, b) => b.len - a.len);
}
type Facing = ReturnType<typeof facing>[number];
/** 변들을 한 직선으로 */
function noseOf({ list: [main, ...rest] }: Pick<Facing, 'list'>, n = main!.n): Nose {
  const r = rightOf(n);
  const at = dot(main!.a, r);
  const own = [main!, ...rest.filter((s) => Math.abs(dot(sub(mid(s.a, s.b), main!.a), n)) < 0.05)];
  const [lo, hi] = span(own.flatMap((s) => [dot(s.a, r) - at, dot(s.b, r) - at]))!;
  const [p, q] = [go(main!.a, r, lo), go(main!.a, r, hi)];
  return { p, q, m: mid(p, q), n };
}

interface Node {
  /** 바닥을 층의 높이로만 알면 면이 없다 */
  top?: Top;
  at: (p: Readonly<P2>) => number;
  end?: End['from'];
}

/** 길 하나의 두 끝을 바닥에 잇는다. 묻힌 면은 뺀다. 마지막 면 위에 덮인 바닥들의 둘레도 준다 */
function* ground(route: Top[], near: readonly CutElement[], levels: readonly Level[]): Paced<{ nodes: Node[]; known: [boolean, boolean]; lids: Segs[] }> {
  const floors = near.filter((e) => FLOOR.test(e.layer));
  const around = function* (t: Top, low: number, high: number): Paced<Top[]> {
    const box: Box = [t.box[0] - 1, t.box[1] - 1, t.box[2] + 1, t.box[3] + 1];
    const own = floors.filter((e) => touches(box, e.bbox!) && e.bbox![2]! <= high && e.bbox![5]! >= low);
    return own.length ? (yield* topsIn(own, false, { box, low, high })).filter((f) => f.z >= low && f.z <= high) : [];
  };
  const total = (sides: readonly Side[]): number => sides.reduce((s, x) => s + x.len, 0);
  const centre = (sides: readonly Side[]): P2 => ((s) => mid(s.a, s.b))(sides.reduce((m, x) => (x.len > m.len ? x : m)));
  const list = [...route];
  let bottom: Node | null = null;
  while (list.length) {
    const b = list[0]!;
    const met = (yield* around(b, b.z - HIGH - 0.05, b.z + 0.3)).flatMap((f) => {
      const sides = sidesOn(b.edges, f);
      const len = total(sides);
      if (len < TOUCH) return [];
      const at = centre(sides);
      return [{ f, len, up: b.at(at) - f.at(at) }];
    });
    const most = met.reduce((m, x) => Math.max(m, x.len), 0);
    // 경사로의 낮은 끝은 바닥과 높이가 같다
    const foot = b.grade && met.find((x) => Math.abs(x.up) <= 0.03 && x.len > most * 0.4);
    if (foot) {
      bottom = { top: foot.f, at: foot.f.at, end: 'slab' };
      break;
    }
    const under = met.filter((x) => x.up > LOW && x.up <= HIGH && x.len > most * 0.4).sort((x, y) => x.up - y.up)[0];
    if (under) {
      bottom = { top: under.f, at: under.f.at, end: 'slab' };
      break;
    }
    // 둘레의 바닥보다 낮거나 바닥이 덮은 면은 묻힌 것이다
    const heart: P2 = [(b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2];
    if (met.some((x) => x.up < 0 - LOW || (x.up < -1e-3 && x.f.cover.has(...heart))) && list.length > 1) {
      list.shift();
      continue;
    }
    if (met.some((x) => Math.abs(x.up) <= LOW)) {
      bottom = { top: list.shift()!, at: b.at, end: 'level' };
      break;
    }
    const level = levels.filter((l) => b.z - l.z > LOW && b.z - l.z <= HIGH).sort((x, y) => y.z - x.z)[0];
    if (level) bottom = { at: () => level.z, end: 'storey' };
    else if (levels.some((l) => Math.abs(b.z - l.z) <= LOW) && list.length > 1) bottom = { top: list.shift()!, at: b.at, end: 'level' };
    break;
  }
  let head: Node | null = null;
  const lids: Segs[] = [];
  const t = list.at(-1);
  if (t) {
    const all = yield* around(t, t.z - 0.05, t.z + HIGH + 0.05);
    const met = all.flatMap((f) => {
      const [on, by] = [sidesOn(f.edges, t), sidesOn(t.edges, f)];
      const sides = total(on) > total(by) ? on : by;
      if (total(sides) < TOUCH) return [];
      const at = centre(sides);
      return [{ f, len: total(on), beside: total(by), up: f.at(at) - t.at(at) }];
    });
    for (const { f } of met.filter((x) => x.up > LOW)) lids.push(f.rim);
    const most = met.reduce((m, x) => Math.max(m, x.len), 0);
    const over = met.filter((x) => x.up > LOW && x.up <= HIGH && x.len >= TOUCH && x.len > most * 0.4).sort((x, y) => y.up - x.up)[0];
    const crest = t.grade && met.filter((x) => Math.abs(x.up) <= 0.03).sort((x, y) => y.len + y.beside - x.len - x.beside)[0];
    if (crest) head = { top: crest.f, at: crest.f.at, end: 'slab' };
    else if (met.some((x) => Math.abs(x.up) <= LOW && x.beside >= TOUCH)) head = { top: list.pop()!, at: t.at, end: 'level' };
    else if (over) head = { top: over.f, at: over.f.at, end: 'slab' };
    else {
      const level = levels.filter((l) => l.z - t.z > LOW && l.z - t.z <= HIGH).sort((x, y) => x.z - y.z)[0];
      if (levels.some((l) => Math.abs(t.z - l.z) <= LOW) && (list.length > 1 || bottom)) head = { top: list.pop()!, at: t.at, end: 'level' };
      else if (level) head = { at: () => level.z, end: 'storey' };
    }
  }
  return { nodes: [bottom ?? { at: () => NaN }, ...list.map((top): Node => ({ top, at: top.at })), head ?? { at: () => NaN }], known: [!!bottom, !!head], lids };
}

/** 면의 변 모두 */
const all = (t: Top): Side[] => sidesOn(t.edges, { box: [-Infinity, -Infinity, Infinity, Infinity], cover: { has: () => true } as unknown as Top['cover'] });
/** 이웃한 면들 사이의 앞 끝: 변이 여러 쪽에 닿았으면(바닥 위에 놓인 첫 단) 다음 앞 끝과 같은 쪽 */
function nosesOf(nodes: readonly Node[]): Nose[] | null {
  const groups = nodes.slice(1).map((b, i): Facing[] => {
    const a = nodes[i]!;
    if (b.top && a.top) {
      const met = facing(sidesOn(b.top.edges, a.top, !b.end));
      // 기운 면이 바닥판에 이어진 데는 어느 쪽의 변으로도 닿는다
      return met.length ? met : facing(sidesOn(a.top.edges, b.top).map((s) => ({ ...s, a: s.b, b: s.a, n: [0 - s.n[0], 0 - s.n[1]] })));
    }
    // 바닥의 면이 없으면 그 면의 변 모두에서 고른다. 위쪽이 없으면 먼 쪽의 변이다
    return b.top ? facing(all(b.top)) : a.top ? facing(all(a.top).map((s) => ({ ...s, a: s.b, b: s.a, n: [0 - s.n[0], 0 - s.n[1]] }))) : [];
  });
  if (groups.some((g) => !g.length)) return null;
  // 바닥에 놓인 첫 단은 뒤쪽 변도 바닥에 닿는다
  const sure = groups.map((g, i) => (i > 0 || groups.length === 1) && !!nodes[i]!.top && !!nodes[i + 1]!.top && (g.length === 1 || g[0]!.len >= 2.5 * g[1]!.len));
  const out: (Nose | undefined)[] = groups.map((g, i) => (sure[i] ? noseOf(g[0]!) : undefined));
  for (let i = groups.length - 1; i >= 0; i--) {
    if (out[i]) continue;
    const slope = (nodes[i + 1]!.top?.grade ?? nodes[i]!.top?.grade)?.up;
    const hint = slope ? ([0 - slope[0], 0 - slope[1]] as P2) : (out[i + 1] ?? out.slice(0, i).reverse().find(Boolean))?.n;
    const pick = (list: readonly Facing[], way: P2): Facing => list.reduce((m, g) => (((x: Facing) => dot(x.n, way) + (0.3 * x.len) / list[0]!.len)(g) > dot(m.n, way) + (0.3 * m.len) / list[0]!.len ? g : m));
    let best = hint ? pick(groups[i]!, hint) : groups[i]![0]!;
    // 앞이 묻힌 단은 옆으로만 바닥에 닿는다: 제 변 모두에서 고른다
    if (!i && hint && nodes[1]!.top && dot(best.n, hint) < 0.5) best = pick(facing(all(nodes[1]!.top)), hint);
    out[i] = noseOf(best);
  }
  return out as Nose[];
}

/** 길이 꺾인 각(도): 내려가는 쪽 a에서 b로 */
const turnOf = (a: Nose, b: Nose): number => (Math.atan2(cross(a.n, b.n), dot(a.n, b.n)) * 180) / Math.PI;
/** 좁은 쪽 끝에서 INNER인 데의 거리 */
function innerOf(a: Nose, b: Nose): number {
  const [left, right] = [Math.hypot(...sub(a.p, b.p)), Math.hypot(...sub(a.q, b.q))];
  const at = ({ p, q }: Nose): P2 => ((l) => go(left < right ? p : q, unit(left < right ? sub(q, p) : sub(p, q)), Math.min(INNER, l / 2)))(Math.hypot(...sub(q, p)));
  return Math.hypot(...sub(at(a), at(b)));
}

/** 길 하나를 잰다 */
function* runOf(route: Top[], near: readonly CutElement[], levels: readonly Level[]): Paced<{ run: StairRun; nodes: Node[]; lids: Segs[] } | null> {
  const { nodes, known, lids } = yield* ground(route, near, levels);
  if (nodes.length < 3 && !(known[0] && known[1])) return null;
  const noses = nosesOf(nodes);
  if (!noses) return null;
  const inner = nodes.slice(1, -1).map((n) => n.top!);
  const rises = noses.map((l, i) => ((v) => (Number.isFinite(v) ? v : null))(nodes[i + 1]!.at(l.m) - nodes[i]!.at(l.m)));
  const depth = (i: number): number => {
    const [a, b] = [noses[i]!, noses[i + 1]!];
    return Math.abs(turnOf(a, b)) <= 2 ? 0 - dot(sub(b.m, a.m), a.n) : Math.hypot(...sub(b.m, a.m));
  };
  let deep = inner.map((_, i) => depth(i));
  const flat = deep.filter((_, i) => !inner[i]!.grade).sort((a, b) => a - b);
  // 참이 많아도 여느 단의 너비가 기준이 되게 아래쪽 가운데값
  const usual = flat[(flat.length - 1) >> 1] ?? 0.3;
  const ramp = inner.some((t) => t.grade);
  const lands = inner.map((t, i) => ((bend) => !t.grade && (ramp || bend >= 60 || (inner.length > 1 && deep[i]! > (bend <= 2 ? Math.max(1.5 * usual, usual + 0.15) : 1.8 * usual))))(Math.abs(turnOf(noses[i]!, noses[i + 1]!))));
  // 되돌아 오르는 계단의 참은 변이 옆 줄까지 이어진다: 앞 끝은 밑의 단에 닿은 데까지다. 그러지 않으면 오르는 길의 가운데가 두 줄의 사이로 비킨다(115차)
  inner.forEach((t, i) => {
    const below = lands[i] && !nodes[i]!.end && nodes[i]!.top;
    const own = below && facing(sidesOn(t.edges, below, false)).find((g) => dot(g.n, noses[i]!.n) > 0.94);
    if (own) noses[i] = noseOf(own);
  });
  deep = inner.map((_, i) => depth(i));
  const treads = inner.map((t, i): Tread => {
    const [a, b] = [noses[i]!, noses[i + 1]!];
    const turn = turnOf(a, b);
    const bend = Math.abs(turn);
    const landing = lands[i]!;
    const [across, along] = [rightOf(a.n), [0 - a.n[0], 0 - a.n[1]] as P2].map((d) => span(t.edges.flatMap((_, k) => (k % 2 ? [] : [dot(sub([t.edges[k]!, t.edges[k + 1]!], a.m), d)])))!) as [[number, number], [number, number]];
    const going = landing && bend > 2 ? along[1] : deep[i]!;
    return {
      ids: t.ids,
      z: t.at(a.m),
      landing,
      going,
      ...(!landing && !t.grade && bend > 2 ? { inner: innerOf(a, b) } : {}),
      wide: landing || t.grade ? across[1] - across[0] : Math.hypot(...sub(a.q, a.p)),
      turn,
      ...(t.grade ? { slope: t.grade.slope } : {}),
      loops: t.loops,
    };
  });
  // 길: 참에서는 들어온 쪽으로 가다 나가는 쪽으로 꺾는다
  const path: P2[] = [noses[0]!.m];
  const at = [0];
  treads.forEach((t, i) => {
    const [a, b] = [noses[i]!, noses[i + 1]!];
    if (t.landing && Math.abs(t.turn) >= 30) {
      const c = cross(a.n, b.n);
      const X = Math.abs(t.turn) < 150 ? go(a.m, a.n, cross(sub(b.m, a.m), b.n) / c) : null;
      if (X && dot(sub(X, a.m), a.n) < 0 && dot(sub(X, b.m), b.n) > 0) path.push(X);
      else path.push(go(a.m, a.n, -t.going / 2), go(b.m, b.n, dot(sub(go(a.m, a.n, -t.going / 2), b.m), b.n)));
    }
    path.push(b.m);
    at.push(path.length - 1);
  });
  const far: number[] = [0];
  for (let i = 1; i < path.length; i++) far.push(far[i - 1]! + Math.hypot(...sub(path[i]!, path[i - 1]!)));
  const flights: Flight[] = [];
  for (let first = 0; first < rises.length; ) {
    let last = first;
    while (last < treads.length && !treads[last]!.landing) last++;
    const own = treads.slice(first, last);
    const known_ = rises.slice(first, last + 1).flatMap((r) => r ?? []);
    const [steps, slopes] = [own.filter((t) => t.slope === undefined), own.filter((t) => t.slope !== undefined)];
    const heights = span(slopes.length ? [] : known_) ?? [0, 0];
    flights.push({
      first,
      last,
      low: heights[0],
      high: heights[1],
      total: known_.reduce((s, v) => s + v, 0) + slopes.reduce((s, t) => s + t.going * t.slope!, 0),
      treads: steps.length,
      goings: span(steps.map((t) => t.going)),
      inners: span(steps.flatMap((t) => (t.inner === undefined ? [] : [Math.min(t.inner, t.going)]))),
      run: own.reduce((s, t) => s + t.going, 0),
      wides: span(own.map((t) => t.wide)),
      ...(slopes.length ? { slope: slopes.reduce((m, t) => Math.max(m, t.slope!), 0) } : {}),
      rails: [null, null],
    });
    first = last + 1;
  }
  const turns = treads.filter((t) => t.landing).map((t) => Math.abs(t.turn));
  const kind: StairKind = ramp ? 'ramp' : treads.some((t) => t.inner !== undefined) ? 'winding' : turns.some((v) => v >= 150) || turns.filter((v) => v >= 60).length > 1 ? 'back' : turns.some((v) => v >= 30) ? 'turned' : 'straight';
  const ends = [0, 1].map((k): End | null => ((n) => (known[k as 0 | 1] ? { z: n.at(noses[k ? noses.length - 1 : 0]!.m), from: n.end! } : null))(nodes[k ? nodes.length - 1 : 0]!)) as [End | null, End | null];
  return { run: { kind, treads, rises, ends, flights, noses, stations: at.map((i) => far[i]!), path, head: null, parts: [], names: ['', ''], stops: new Map(), cuts: [], rail: [], walls: [] }, nodes, lids };
}

/** 위에 있는 것의 아래를 보는 삼각형 하나 */
interface Lid {
  id: ExpressId;
  ring: P2[];
  at: (p: Readonly<P2>) => number;
  hung: boolean;
}
/** 요소들에서 아래를 보는 면들 */
function* lidsOf(own: ReadonlySet<CutElement>, all: readonly CutElement[], box: Box, low: number): Paced<Shelf<Lid>> {
  const out = new Shelf<Lid>();
  for (const el of all) {
    if (NOT_OVER.test(el.layer) || el.empty || !touches(box, el.bbox!) || el.bbox![5]! <= low) continue;
    yield;
    const hung = HUNG.test(el.layer) && !own.has(el);
    for (const m of el.meshes) {
      const { P, T } = soup({ ...el, meshes: [m] });
      const side = sideOf(P, T, m.closed);
      for (let t = 0; t + 2 < T.length; t += 3) {
        const [a, b, c] = [T[t]!, T[t + 1]!, T[t + 2]!];
        if (Math.max(P[a + 2]!, P[b + 2]!, P[c + 2]!) <= low) continue;
        const n = normalOf(P, a, b, c);
        const size = Math.hypot(...n);
        if (!(Math.abs(n[2]) > 0.02 * size) || size < 1e-10 || (side && n[2] * side > 0)) continue;
        const ring = [a, b, c].map((i): P2 => [P[i]!, P[i + 1]!]);
        const rim = boxOf(ring.flat());
        if (rim[0] > box[2] || rim[2] < box[0] || rim[1] > box[3] || rim[3] < box[1]) continue;
        const o = [P[a]!, P[a + 1]!, P[a + 2]!] as const;
        out.add(rim, { id: el.id, ring: n[2] > 0 ? ring : ring.reverse(), at: ([x, y]) => o[2] - (n[0] * (x - o[0]) + n[1] * (y - o[1])) / n[2], hung });
      }
    }
  }
  return out;
}

/** 면마다 가장 낮은 머리 위 높이 */
function* overhead(run: StairRun, nodes: readonly Node[], lids: readonly Segs[], hung: Shelf<Lid>, walls: readonly CutElement[]): Paced<void> {
  const { noses, treads, stations } = run;
  for (const [i, t] of treads.entries()) {
    yield;
    const top = nodes[i + 1]!.top!;
    const [a, b] = [noses[i]!, noses[i + 1]!];
    const rise = run.rises[i + 1];
    const z = (p: Readonly<P2>): number => top.at(p);
    /** 앞 끝을 이은 선의 높이 */
    const line = (p: Readonly<P2>): number => {
      if (t.landing || t.slope !== undefined || rise === null || rise === undefined) return z(p);
      const [d0, d1] = [Math.max(0, 0 - dot(sub(p, a.m), a.n)), Math.max(0, dot(sub(p, b.m), b.n))];
      return z(p) + (d0 + d1 > 0 ? (rise * d0) / (d0 + d1) : 0);
    };
    // 마지막 디딤판에서 위 바닥이 덮은 데는 밟지 않는다
    let bare = top.bare;
    if (i === treads.length - 1 && lids.length) bare = (yield* outlineOf([bare, ...lids], (has) => has(0) && !lids.some((_, k) => has(k + 1)))) ?? bare;
    // 디딤판이 다음 앞 끝에 못 미치면(챌면 없는 철제 계단의 틈) 거기까지 본다
    if (!t.landing && t.slope === undefined && bare.every((_, k) => k % 2 || dot(sub([bare[k]!, bare[k + 1]!], b.m), b.n) > 1e-3)) {
      const quad = segsOf([...a.p, ...a.q, ...b.q, ...b.p]);
      bare = (yield* outlineOf([bare, areaOf(quad) > 0 ? quad : segsOf([...b.p, ...b.q, ...a.q, ...a.p])], (has) => has(0) || has(1))) ?? bare;
    }
    // 옆 끝의 띠와 벽이 선 데를 뺀다
    const side: Segs = [];
    const on = (p: P2): boolean => [a, b].some((l) => Math.abs(dot(sub(p, l.m), l.n)) < 8e-3);
    for (let k = 0; k + 3 < bare.length; k += 4) {
      const [p, q]: [P2, P2] = [[bare[k]!, bare[k + 1]!], [bare[k + 2]!, bare[k + 3]!]];
      if ([a, b].some((l) => Math.abs(dot(sub(p, l.m), l.n)) < 8e-3 && Math.abs(dot(sub(q, l.m), l.n)) < 8e-3)) continue;
      const u = unit(sub(q, p));
      const v: P2 = [0 - u[1], u[0]];
      // 앞 끝에 닿은 귀에서는 띠의 안쪽 변이 앞 끝의 선에 닿을 때까지만 늘인다: 돌음단처럼 귀가 90°보다 벌어졌으면 띠와 앞 끝 사이에 가는 쐐기가 남는다(97차)
      const past = (c: P2, way: 1 | -1): number => {
        const l = [a, b].find((x) => Math.abs(dot(sub(c, x.m), x.n)) < 8e-3)!;
        const w: P2 = [0 - l.n[1], l.n[0]];
        const deep = dot(w, v);
        return Math.abs(deep) < 0.3 ? 0 : EDGE * Math.max(0, (way * dot(w, u)) / deep);
      };
      const [s, e] = [on(p) ? past(p, -1) : EDGE, on(q) ? past(q, 1) : EDGE];
      segsOf([...go(go(p, u, -s), v, -EDGE), ...go(go(q, u, e), v, -EDGE), ...go(go(q, u, e), v, EDGE), ...go(go(p, u, -s), v, EDGE)], side);
    }
    const solid: Segs = [];
    for (const w of walls) {
      if (!touches(top.box, w.bbox!) || w.bbox![2]! > t.z + 0.9 || w.bbox![5]! < t.z + 0.9) continue;
      for (const m of w.meshes) {
        const seg: number[] = [];
        cutEdges(m, { z: t.z + 0.9, shift: [0, 0, 0], toMetre: 1 }, seg);
        if (seg.length) for (const region of cutRegions(m, seg, undefined)) region.forEach((p, k) => segsOf(areaOf(segsOf(p)) > 0 === !k ? p : turned(p), solid));
      }
    }
    const free = yield* outlineOf([bare, side, solid], (has) => has(0) && !has(1) && !has(2));
    const put = (at: P2, clear: number, tread: number, z: number, id: ExpressId): void => {
      if (!t.head || clear < t.head.clear - 1e-6) t.head = { clear, tread: Math.min(tread, t.head?.tread ?? Infinity), at, s: 0, z, id };
      else t.head.tread = Math.min(t.head.tread, tread);
    };
    // 걸린 것이 선보다 밑에 묻힌 것인지는 그것 하나를 통째로 보고 정한다: 조각마다 정하면 앞 끝에 걸친 보의 가장 낮은 조각이 빠진다(123차)
    const [low, seen] = [new Map<ExpressId, (() => void)[]>(), new Set<ExpressId>()];
    for (const { loops } of patchesOf(loopsIn(free ?? bare))) {
      const flat = loops.flat();
      const holes = loops.slice(1).reduce<number[]>((l, _, k) => [...l, (l.at(-1) ?? 0) + loops[k]!.length / 2], []);
      const ears = earcut(flat, holes);
      for (let e = 0; e + 2 < ears.length; e += 3) {
        const tri = [0, 1, 2].map((k): P2 => [flat[ears[e + k]! * 2]!, flat[ears[e + k]! * 2 + 1]!]);
        if (cross(sub(tri[1]!, tri[0]!), sub(tri[2]!, tri[0]!)) < 0) tri.reverse();
        hung.some(boxOf(tri.flat()), (lid) => {
          const met = clip(tri, lid.ring);
          if (met.length < 3) return false;
          const high = met.map((p) => lid.at(p) - line(p));
          const [lo, hi] = span(high)!;
          // 밑에 있거나, 낮게 걸린 것이 아니다
          if ((!lid.hung && (hi <= LOW || lo < OWN_LOW)) || Math.abs(met.reduce((s, p, k) => s + cross(p, met[(k + 1) % met.length]!), 0)) < 1e-6) return false;
          const clear = Math.max(0, lo);
          // 같은 높이인 귀가 여럿이면(뚫린 데의 곧은 변) 그 가운데
          const least = met.filter((_, i) => high[i]! - lo < 1e-5);
          const spot: P2 = [0, 1].map((k) => least.reduce((s, p) => s + p[k]!, 0) / least.length) as P2;
          const tread = Math.max(0, met.reduce((m, p) => Math.min(m, lid.at(p) - z(p)), Infinity));
          const add = (): void => put(spot, clear, tread, lid.at(spot) - clear, lid.id);
          if (hi > LOW) (seen.add(lid.id), add());
          else (low.get(lid.id) ?? low.set(lid.id, []).get(lid.id)!).push(add);
          return false;
        });
      }
    }
    for (const [id, list] of low) if (seen.has(id)) for (const add of list) add();
    if (t.head) {
      const [d0, d1] = [Math.max(0, 0 - dot(sub(t.head.at, a.m), a.n)), Math.max(0, dot(sub(t.head.at, b.m), b.n))];
      const long = stations[i + 1]! - stations[i]!;
      t.head.s = stations[i]! + (t.landing && Math.abs(t.turn) >= 30 ? Math.min(d0, long) : d0 + d1 > 0 ? (long * d0) / (d0 + d1) : 0);
    }
  }
  const all = treads.flatMap((t, i) => (t.head ? [{ ...t.head, tread_: i }] : []));
  run.head = all.length ? { ...all.reduce((m, h) => (h.clear < m.clear - 1e-6 ? h : m)), tread: all.reduce((m, h) => Math.min(m, h.tread), Infinity) } : null;
}
const turned = (p: readonly number[]): number[] => p.reduceRight<number[]>((l, _, k) => (k % 2 ? l : (l.push(p[k]!, p[k + 1]!), l)), []);

/** 그물을 점 o를 지나 d로 가는 세로 평면에서 자른 토막들(d를 따라 잰 것과 높이) */
function sliced({ P, T }: ReturnType<typeof soup>, o: P2, d: P2): number[] {
  const out: number[] = [];
  const far = (i: number): number => cross(d, [P[i]! - o[0], P[i + 1]! - o[1]]);
  const on = (i: number, v: number, j: number, w: number): [number, number] => {
    const t = v / (v - w);
    return [dot([P[i]! + (P[j]! - P[i]!) * t - o[0], P[i + 1]! + (P[j + 1]! - P[i + 1]!) * t - o[1]], d), P[i + 2]! + (P[j + 2]! - P[i + 2]!) * t];
  };
  for (let t = 0; t + 2 < T.length; t += 3) {
    const c = [T[t]!, T[t + 1]!, T[t + 2]!];
    const v = c.map(far);
    const up = v.map((x) => x > 0);
    if (up[0] === up[1] && up[1] === up[2]) continue;
    const ends: [number, number][] = [];
    for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) if (up[i] !== up[j]) ends.push(on(c[i]!, v[i]!, c[j]!, v[j]!));
    if (ends.length !== 2 || !ends.flat().every(Number.isFinite)) continue;
    out.push(...(up[0] ? [...ends[1]!, ...ends[0]!] : [...ends[0]!, ...ends[1]!]));
  }
  return out;
}

/** 편 단면: 길을 따라 세운 평면마다 자른 것을 이어 붙인다 */
function* unfolded(run: StairRun, own: readonly CutElement[], near: readonly CutElement[]): Paced<void> {
  const { path, treads, ends } = run;
  const zs = [...treads.map((t) => t.z), ...ends.flatMap((e) => e?.z ?? [])];
  const [low, high] = span(zs)!;
  const top = Math.max(high + 1.2, ...(run.head ? [run.head.z + run.head.clear + 0.35] : []));
  // 한 직선으로 이어진 것은 한 토막으로
  const line = simplify(path.map((p): P2 => [...p]), false, 2e-3)?.points ?? path.flat();
  const points = Array.from({ length: line.length / 2 }, (_, i): P2 => [line[i * 2]!, line[i * 2 + 1]!]);
  if (points.length < 2) points.push(go(points[0]!, run.noses[0]!.n, -0.01));
  const soups = new Map<CutElement, ReturnType<typeof soup>[]>();
  const by = new Map<CutElement, StairRun['cuts'][number]>();
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const long = Math.hypot(...sub(b, a));
    const d = unit(sub(b, a));
    const [from, to] = [i === 1 ? -PAST : 0, i === points.length - 1 ? long + PAST : long];
    const [p, q] = [go(a, d, from), go(a, d, to)];
    // 두 입체가 맞닿은 면이나 가운데의 옆판에 꼭 놓이지 않게 7 mm 비킨다
    const o = go(a, rightOf([0 - d[0], 0 - d[1]]), 7e-3);
    const rim: Box = [Math.min(p[0], q[0]) - 0.02, Math.min(p[1], q[1]) - 0.02, Math.max(p[0], q[0]) + 0.02, Math.max(p[1], q[1]) + 0.02];
    for (const [list, mine] of [[own, true], [near, false]] as const) {
      // 두 끝에서 더 그리는 데에는 바닥만: 나선이나 되돌아 오르는 계단의 다른 줄이 거기 걸린다
      const box = [mine && ends[0]?.from !== 'level' ? Math.max(0, from) : from, low - 0.5, mine && ends[1]?.from !== 'level' ? Math.min(long, to) : to, top] as const;
      for (const el of list) {
        if (RAIL.test(el.layer) || el.empty || !CUT.test(el.layer) || !touches(rim, el.bbox!) || el.bbox![5]! < box[1] || el.bbox![2]! > top) continue;
        yield;
        const made = soups.get(el) ?? soups.set(el, el.meshes.map((m) => soup({ ...el, meshes: [m] }))).get(el)!;
        made.forEach((m, k) => {
          const seg = sliced(m, o, d);
          if (!seg.length) return;
          const one = by.get(el) ?? by.set(el, { id: el.id, layer: el.layer, own: mine, regions: [], lines: [] }).get(el)!;
          const move = (p: readonly number[]): number[] => p.map((v, j) => (j % 2 ? v : v + s));
          one.regions.push(...cutRegions(el.meshes[k]!, seg, box).map((r) => r.map(move)));
          // 길이 꺾이는 자리의 챌면이 빠지지 않게 선은 4 mm씩 넘겨 그린다
          const kept = clipSegments(seg, [box[0] - (i > 1 ? 4e-3 : 1e-3), box[1], box[2] + (i < points.length - 1 ? 4e-3 : 1e-3), box[3]]);
          if (kept.length) one.lines.push(...joinSegments(kept, joinTol(kept)).map((l) => ({ ...l, points: move(l.points) })));
        });
      }
    }
    s += long;
  }
  run.cuts = [...by.values()];
}

/**
 * 앞 끝마다 옆에 있는 난간의 높이를 재고, 편 단면에 그 윗선을 그린다. 되돌아 오르는 계단의 가운데에는 옆 줄의 난간도 있고, 두 줄의 난간이 한 요소일 때도 있다.
 * 제 난간은 단마다 높이가 같으므로, 앞 끝의 반 넘게에서 1 cm 안으로 같은 높이 가운데 가장 높은 것이다. 그런 높이가 없으면(단과 나란하지 않은 난간) 앞 끝마다 1.3 m 안의 가장 높은 것의 처음과 끝이다.
 * 오를수록 내려가는 것은 옆 줄의 난간이다(109차): 옆 줄이 짧거나 이 줄이 짧으면 그 난간이 앞 끝의 반 넘게에서 1.3 m 안에 든다
 */
function* railed(run: StairRun, rails: readonly CutElement[]): Paced<void> {
  const soups = rails.map((e) => ({ e, m: soup(e) }));
  if (!soups.length) return;
  const top = (i: number): number | undefined => (i < run.treads.length ? run.treads[i]!.z : run.ends[1]?.z);
  for (const f of run.flights) {
    /** 난간의 기울기로 보는 것 */
    const pitch = f.slope ?? (f.treads ? (f.low + f.high) / 2 / (f.run / f.treads) : 0);
    /** 왼쪽과 오른쪽마다: 앞 끝의 차례와 거기서 잰 높이들 */
    const got: [[number, number[]][], [number, number[]][]] = [[], []];
    for (let i = f.first; i <= f.last; i++) {
      yield;
      const nose = run.noses[i]!;
      // 단의 앞 끝에서만: 마지막 단의 앞 끝은 참이나 바닥의 끝이다
      const z = top(i);
      if (z === undefined) continue;
      const d = rightOf(nose.n);
      const wide = dot(sub(nose.q, nose.p), d);
      const met: [number[], number[]] = [[], []];
      for (const { e, m } of soups) {
        if (!touches(boxOf([...nose.p, ...nose.q]), e.bbox!, 0.3) || e.bbox![5]! < z || e.bbox![2]! > z + 1.8) continue;
        // 앞 끝에서 1 mm 뒤: 앞 끝에 꼭 맞춰 시작한 난간도 잡는다
        const seg = sliced(m, go(nose.p, nose.n, -1e-3), d);
        for (let k = 0; k + 1 < seg.length; k += 2) {
          const [u, v] = [seg[k]!, seg[k + 1]! - pitch * 1e-3];
          if (v < z + 0.3 || v > z + 1.8) continue;
          if (u > -0.3 && u < Math.min(0.2, wide / 2)) met[0].push(v - z);
          else if (u < wide + 0.3 && u > wide - Math.min(0.2, wide / 2)) met[1].push(v - z);
        }
      }
      met.forEach((l, side) => l.length && got[side]!.push([i, [...new Set(l.map((v) => Math.round(v * 1e4) / 1e4))]]));
    }
    const half = (f.last - f.first + 1) / 2;
    const lines = got.map((l): [number, number][] => {
      if (l.length <= half) return [];
      const near = (h: number): [number, number][] => l.flatMap(([i, list]): [number, number][] => ((v) => (Math.abs(v - h) <= 0.01 ? [[i, v]] : []))(list.reduce((m, v) => (Math.abs(v - h) < Math.abs(m - h) ? v : m))));
      const [even] = [...new Set(l.flatMap((x) => x[1]))].sort((a, b) => b - a).map(near).filter((x) => x.length > half);
      if (even) return even;
      const loose = l.flatMap(([i, list]): [number, number][] => ((v) => (v.length ? [[i, v.reduce((m, x) => Math.max(m, x))]] : []))(list.filter((v) => v <= OWN_LOW)));
      const [low, high] = [loose[0], loose.at(-1)];
      return low && high && top(high[0])! + high[1] < top(low[0])! + low[1] - 0.05 ? [] : loose;
    });
    f.rails = lines.map((l) => (l.length > half ? span(l.map((x) => x[1])) : null)) as Flight['rails'];
    const own = lines[f.rails[0] ? 0 : 1]!;
    if (f.rails.some(Boolean)) run.rail.push({ points: own.flatMap(([i, h]) => [run.stations[i]!, top(i)! + h]), closed: false });
  }
}

/** 평면의 조각: 층의 높이인 참에서 나누고, 앞의 단과 겹치는 데(나선)에서도 나눈다 */
function* split(run: StairRun, nodes: readonly Node[], levels: readonly Level[], walls: readonly CutElement[]): Paced<void> {
  const tops = nodes.slice(1, -1).map((n) => n.top!);
  const nameOf = (z: number | undefined): string => (z === undefined ? '' : (levels.filter((l) => Math.abs(l.z - z) < 0.16).sort((a, b) => Math.abs(a.z - z) - Math.abs(b.z - z))[0]?.name ?? ''));
  let from = 0;
  run.names = [nameOf(run.ends[0]?.z), nameOf(run.ends[1]?.z)];
  let [level] = run.names;
  const close = (to: number, next: number, name: string): void => {
    run.parts.push({ from, to, level });
    from = next;
    level = name;
  };
  for (const [i, t] of tops.entries()) {
    yield;
    const name = run.treads[i]!.landing ? nameOf(t.z) : '';
    if (name && i > 0 && i < tops.length - 1) {
      run.stops.set(i, name);
      close(i, i, name);
      continue;
    }
    for (let j = from; j < i; j++) {
      const o = tops[j]!;
      if (t.z - o.z < 0.5 || o.box[0] >= t.box[2] || o.box[2] <= t.box[0] || o.box[1] >= t.box[3] || o.box[3] <= t.box[1]) continue;
      const met = yield* outlineOf([t.bare, o.bare], (has) => has(0) && has(1));
      if (met && areaOf(met) > 0.15 * areaOf(o.bare)) {
        close(i - 1, i, '');
        break;
      }
    }
  }
  close(tops.length - 1, 0, '');
  // 곁의 벽과 기둥: 조각의 가장 낮은 면에서 1.2 m 위
  for (const { from: a, to: b } of run.parts) {
    const own = tops.slice(a, b + 1);
    const box = own.reduce<Box>((m, t) => [Math.min(m[0], t.box[0]), Math.min(m[1], t.box[1]), Math.max(m[2], t.box[2]), Math.max(m[3], t.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const wide: Box = [box[0] - 0.3, box[1] - 0.3, box[2] + 0.3, box[3] + 0.3];
    const z = (own[0]?.z ?? 0) + 1.2;
    const lines: PlanLine[] = [];
    for (const w of walls) {
      if (!own.length || !touches(wide, w.bbox!) || w.bbox![2]! > z || w.bbox![5]! < z) continue;
      yield;
      const seg: number[] = [];
      for (const m of w.meshes) cutEdges(m, { z, shift: [0, 0, 0], toMetre: 1 }, seg);
      const kept = clipSegments(seg, wide);
      if (kept.length) lines.push(...joinSegments(kept, joinTol(kept)));
    }
    run.walls.push(lines);
  }
}

/** 계단이나 경사로 하나. parts는 그것을 이루는 요소들(난간까지), near는 그 곁과 위의 다른 요소들, levels는 층들 */
export function* gaugeStair(parts: readonly CutElement[], near: readonly CutElement[], levels: readonly Level[], ramp: boolean): Paced<StairGauge> {
  const solid = parts.filter((e) => !RAIL.test(e.layer) && e.bbox);
  if (!solid.length) return { runs: [], why: 'bare' };
  // 단 위에 따로 그린 마감: 윗면이 계단의 면에서 12 cm 안의 위에 있는 것
  let tops = yield* topsIn(solid, ramp);
  if (!tops.length) return { runs: [], why: 'flat' };
  const whole = solid.reduce<number[]>((b, e) => b.map((v, k) => (k < 3 ? Math.min : Math.max)(v, e.bbox![k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  const skins = near.filter((e) => /^IfcCovering/.test(e.layer) && [0, 1, 2].every((k) => e.bbox![k]! >= whole[k]! - 0.1 && e.bbox![k + 3]! <= whole[k + 3]! + 0.2));
  if (skins.length) {
    const more = (yield* topsIn(skins, ramp)).filter((t) => tops.some((o) => ((p: P2) => ((up) => up > 0 && up <= 0.12)(t.at(p) - o.at(p)) && o.cover.has(...p))(((l) => [(l[0]! + l[2]!) / 2, (l[1]! + l[3]!) / 2])(t.box))));
    const own = new Set(more.flatMap((t) => [...t.ids]));
    if (own.size) tops = yield* topsIn([...solid, ...skins.filter((e) => own.has(e.id))], ramp);
  }
  // 굽은 경사로는 조금씩 꺾인 조각들이다: 가운데를 따라 잰 길이와 폭을 낼 수 없어 재지 않는다
  if (ramp && tops.some((a, i) => a.grade && tops.some((b, j) => j > i && b.grade && ((c) => c > 0.5 && c < 0.9998)(dot(a.grade!.up, b.grade.up)) && nearby(a, b)))) return { runs: [], why: 'curved' };
  const routes = (yield* routesIn(tops)).filter((r) => !ramp || r.some((i) => tops[i]!.grade)).sort((a, b) => b.length - a.length);
  // 앞의 길과 거의 같은 길은 곁가지다(옆판의 턱에서 시작한 것)
  const kept: number[][] = [];
  for (const r of routes) if (!kept.some((o) => r.filter((i) => !o.includes(i)).length < 2)) kept.push(r);
  if (!kept.length) return { runs: [], why: ramp ? 'flat' : 'apart' };
  const long = kept.some((r) => r.length > 1) ? kept.filter((r) => r.length > 1) : kept;
  const runs: StairRun[] = [];
  const mine = new Set([...parts, ...skins]);
  const others = near.filter((e) => !mine.has(e) && e.bbox && !e.empty);
  const walls = others.filter((e) => UPRIGHT.test(e.layer));
  const box: Box = [whole[0]!, whole[1]!, whole[3]!, whole[4]!];
  let hung: Shelf<Lid> | undefined;
  for (const r of long) {
    const made = yield* runOf(r.map((i) => tops[i]!), others, levels);
    if (!made) continue;
    const { run, nodes, lids } = made;
    if (!run.rises.some((v) => v !== null) && !run.treads.some((t) => t.slope !== undefined)) continue;
    hung ??= yield* lidsOf(mine, [...solid, ...others], box, whole[2]!);
    yield* overhead(run, nodes, lids, hung, walls);
    yield* unfolded(run, [...solid, ...skins], others);
    yield* railed(run, [...parts, ...near].filter((e) => RAIL.test(e.layer) && e.bbox && touches(box, e.bbox, 0.3)));
    yield* split(run, nodes, levels, walls);
    runs.push(run);
  }
  return runs.length ? { runs } : { runs, why: 'apart' };
}
