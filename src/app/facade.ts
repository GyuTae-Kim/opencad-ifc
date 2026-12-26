/**
 * 입면도에만 있는 것(85차, 순수 — DOM 없음): 땅 선, 문과 창의 번호, 여러 방향을 한 DXF에 나란히 놓기. 앱은 입면도를 저장할 때만 받는다. 어느 방향에서 무엇을 보는지는 elevation.ts, 선은 단면과 같은 셈(beyond.ts)이다.
 *
 * - 땅: 대지와 지형(GROUND)이 있는 파일에서만 그린다. 건물의 맨 앞에 세운 평면으로 자른 윗선이고, 건물의 폭에서 양쪽으로 MARGIN까지다. 그 아래로 묻힌 건물의 선은 뺀다.
 *   결정(2026-12-25): 지형의 모서리는 그리지 않는다. 지형은 건물보다 훨씬 넓어 다 담으면 건물이 종이에서 작아지고, 앞에 선 언덕이 건물을 가린다. 건물의 뒤로 갈수록 땅이 높아지는 데서는 묻힌 벽이 조금 보일 수 있다
 * - 번호: 창호표와 같은 번호(joinery.ts)를, 앞면이 이쪽을 보고(60° 안) 제 면이 반 넘게 보이는 문과 창에 하나씩(선이 아니라 면으로 셈한다 — sightsOf). 제 네모 속에 다른 선에 닿지 않게 놓고(글자는 0.64배까지 줄임),
 *   그럴 자리가 없으면 바로 위아래의 빈 벽에, 그것도 없으면 평면의 번호와 같은 법으로 떨어진 데에 놓는다(joinerymarks.ts seater). 비스듬히 보이는 것과 반 넘게 가려진 것은 붙이지 않고 센다
 * - 일의 양: 땅을 자른 토막의 수 × 한 자리에 겹친 토막의 수, 건물의 선의 수 × log(땅 선의 점), 문과 창마다 점 36개 × (그 칸의 삼각형)과 (글의 크기 × 자리) × (그 둘레의 선)
 */
import type { ExpressId } from '../contracts';
import { IN_SIGHT, NOWHERE, type Probes } from './beyond';
import type { JoineryKind } from './joinery';
import { seater, type Marker, type MarkSource, type Seat, type Spot } from './joinerymarks';
import { plate } from './joinerysheet';
import { cutPlan, drawingSign, DRAWING_AXES, growBounds, type CutElement, type CutOptions, type Paced, type PlanCut, type PlanLine } from './plancut';
import { boundsIn } from './sectionturn';
import type { Box } from './shelf';
import { intoFrame, type Frame } from './turnedcut';

/** 땅이 될 수 있는 클래스 */
export const GROUND = /^Ifc(Site|GeographicElement)$/;
/** 땅 선이 건물의 양쪽으로 나가는 길이(m). 층 높이의 줄은 그 밖에 놓는다(levelmarks.ts) */
const MARGIN = 1;
type P2 = [number, number];

/** 토막들(x0, y0, x1, y1 차례)에서 [from, to] 사이의 맨 윗선. 토막이 없는 데서는 끊기고, 높이가 뛰는 데는 곧게 선 선으로 잇는다 */
export function skyline(segs: readonly number[], from: number, to: number): number[][] {
  const list: [number, number, number, number][] = [];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const [a, b, c, d] = [segs[i]!, segs[i + 1]!, segs[i + 2]!, segs[i + 3]!];
    if (Math.max(a, c) > from && Math.min(a, c) < to && a !== c) list.push(a < c ? [a, b, c, d] : [c, d, a, b]);
  }
  list.sort((p, q) => p[0] - q[0]);
  const xs = [...new Set([from, to, ...list.flatMap((s) => [s[0], s[2]])])].filter((x) => x >= from && x <= to).sort((a, b) => a - b);
  const at = ([a, b, c, d]: (typeof list)[number], x: number): number => (x === a ? b : x === c ? d : b + ((d - b) * (x - a)) / (c - a));
  const out: number[][] = [];
  let live: typeof list = [];
  let next = 0;
  let run: number[] | null = null;
  const put = (x: number, y: number): void => {
    const n = run!.length;
    // 한 줄에 놓인 점은 하나로
    if (n >= 4 && Math.abs((run![n - 2]! - run![n - 4]!) * (y - run![n - 3]!) - (run![n - 1]! - run![n - 3]!) * (x - run![n - 4]!)) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y))) run!.splice(n - 2, 2);
    if (run!.length < 2 || run![run!.length - 2] !== x || run![run!.length - 1] !== y) run!.push(x, y);
  };
  xs.slice(1).forEach((x1, i) => {
    const x0 = xs[i]!;
    while (next < list.length && list[next]![0] <= x0) live.push(list[next++]!);
    live = live.filter((s) => s[2] > x0);
    if (!live.length) return void (run = null);
    // 이 칸에서 맨 위에 있는 것: 왼쪽 끝에서 가장 높은 것부터, 앞지르는 것으로 옮겨 간다
    const higher = (x: number): (typeof list)[number] => live.reduce((m, s) => (at(s, x) > at(m, x) + 1e-12 || (Math.abs(at(s, x) - at(m, x)) <= 1e-12 && at(s, x1) > at(m, x1)) ? s : m));
    let [x, top] = [x0, higher(x0)];
    if (!run) out.push((run = []));
    put(x, at(top, x));
    for (;;) {
      let [cross, over]: [number, typeof top | null] = [x1, null];
      for (const s of live) {
        const [p, q] = [at(s, x) - at(top, x), at(s, x1) - at(top, x1)];
        if (s === top || !(p <= 1e-12 && q > 1e-12)) continue;
        const z = x + ((x1 - x) * Math.max(0, -p)) / (q - p);
        if (z > x + 1e-12 && z < cross - 1e-12) [cross, over] = [z, s];
      }
      put(cross, at(top, cross));
      if (!over) break;
      [x, top] = [cross, over];
    }
  });
  return out.filter((r) => r.length >= 4);
}

/** 선들에서 땅 선 위에 있는 것만. 땅 선이 없는 자리의 것은 그대로다 */
export function above(ground: readonly (readonly number[])[], lines: readonly PlanLine[], eps: number): PlanLine[] {
  /** 땅 선의 토막들(왼쪽부터) */
  const bits: [number, number, number, number][] = ground.flatMap((g) => Array.from({ length: g.length / 2 - 1 }, (_, i): [number, number, number, number] => [g[i * 2]!, g[i * 2 + 1]!, g[i * 2 + 2]!, g[i * 2 + 3]!])).filter((s) => s[2] > s[0]);
  const first = (x: number): number => {
    let [lo, hi] = [0, bits.length];
    while (lo < hi) ((m) => (bits[m]![2] <= x ? (lo = m + 1) : (hi = m)))((lo + hi) >> 1);
    return lo;
  };
  return lines.flatMap((l): PlanLine[] => {
    const p = l.points;
    const n = p.length / 2;
    const parts: number[][] = [];
    let whole = true;
    let run: number[] | null = null;
    const keep = (a: P2, b: P2): void => {
      if (run && run[run.length - 2] === a[0] && run[run.length - 1] === a[1]) run.push(...b);
      else parts.push((run = [...a, ...b]));
    };
    for (let i = 0; i < (l.closed ? n : n - 1); i++) {
      const [a, b]: P2[] = [[p[i * 2]!, p[i * 2 + 1]!], [p[((i + 1) % n) * 2]!, p[((i + 1) % n) * 2 + 1]!]];
      const [u, v] = [b![0] - a![0], b![1] - a![1]];
      const [lo, hi] = [Math.min(a![0], b![0]), Math.max(a![0], b![0])];
      /** 땅 밑인 구간들(토막의 비) */
      const hid: P2[] = [];
      for (let k = Math.max(0, first(lo) - 1); k < bits.length && bits[k]![0] <= hi; k++) {
        const [x0, y0, x1, y1] = bits[k]!;
        const slope = (y1 - y0) / (x1 - x0);
        // 이 땅 토막의 폭에 든 구간에서, 땅까지의 높이(eps까지는 땅 위로 본다)
        let [s, t] = u ? [(x0 - a![0]) / u, (x1 - a![0]) / u] : [0, 1];
        if (s > t) [s, t] = [t, s];
        [s, t] = [Math.max(0, s), Math.min(1, t)];
        if (u ? !(s < t) : a![0] < x0 || a![0] > x1 || (a![0] === x1 && bits[k + 1]?.[0] === x1)) continue;
        const deep = (r: number): number => y0 + slope * (a![0] + u * r - x0) - (a![1] + v * r);
        const [d0, d1] = [deep(s), deep(t)];
        if (d0 <= eps && d1 <= eps) continue;
        const z = s + ((t - s) * d0) / (d0 - d1);
        hid.push([d0 > eps ? s : Math.max(s, Math.min(t, z)), d1 > eps ? t : Math.max(s, Math.min(t, z))]);
      }
      let from = 0;
      for (const [s, t] of [...hid.sort((x, y) => x[0] - y[0]), [1, 1] as P2]) {
        if (s > from + 1e-9) keep(from ? [a![0] + u * from, a![1] + v * from] : a!, s < 1 ? [a![0] + u * s, a![1] + v * s] : b!);
        from = Math.max(from, t);
      }
      if (hid.length) whole = false;
    }
    return whole ? [l] : parts.map((points) => ({ points, closed: false, ...(l.rim ? { rim: l.rim } : {}) }));
  });
}

/** 땅: 요소가 통째로 묻혔는지와, 도면의 자리가 땅 밑인지 */
export interface Soil {
  buried: (e: CutElement) => boolean;
  under: (x: number, y: number) => boolean;
}
/** 돌린 건물의 요소는 상자가 돌린 상자를 다시 감싼 것이라 실제보다 넓다(turnedcut.ts). 층의 줄을 건물 바로 곁에 놓고 지붕이 층을 덮는지 보려고 형상에서 다시 잰다. 일의 양: 점의 수 */
export function* tightened(elements: readonly CutElement[]): Paced<CutElement[]> {
  const out: CutElement[] = [];
  for (const e of elements) {
    out.push({ ...e, bbox: boundsIn(e.meshes, 0) ?? e.bbox });
    if (out.length % 64 === 0) yield;
  }
  return out;
}

/** 땅 선을 긋고 그 아래로 묻힌 선을 뺀다. 건물의 맨 앞(cut)에서 땅이 잘리지 않으면 아무것도 하지 않는다. 땅은 건물의 폭의 반 넘게 걸친 것이다(지형으로 적은 나무 한 그루가 아니라). 요소가 그 자리의 땅에 통째로 묻혔는지, 도면의 자리가 땅 밑인지 보는 함수를 준다 */
export function groundLine(plan: PlanCut, ground: readonly CutElement[], cut: CutOptions): Soil {
  const gone: Soil = { buried: () => false, under: () => false };
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const e of plan.beyond ?? []) for (const l of e.lines) growBounds(b, l.points);
  if (!ground.length || !(b[0] < b[2])) return gone;
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const pad = MARGIN / k;
  const cuts = cutPlan(ground, cut).elements.flatMap((e) => {
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const l of e.lines) growBounds(box, l.points);
    return Math.min(box[2], b[2]) - Math.max(box[0], b[0]) > (b[2] - b[0]) / 2 ? [e] : [];
  });
  const segs = cuts.flatMap((e) => e.lines.flatMap(({ points: p, closed }) => Array.from({ length: p.length / 2 - (closed ? 0 : 1) }, (_, i) => [p[i * 2]!, p[i * 2 + 1]!, p[(i * 2 + 2) % p.length]!, p[(i * 2 + 3) % p.length]!]).flat()));
  const top = skyline(segs, b[0] - pad, b[2] + pad);
  if (!top.length) return gone;
  plan.beyond = plan.beyond!.flatMap((e) => {
    const lines = above(top, e.lines, 1e-4 / k);
    return lines.length ? [{ ...e, lines }] : [];
  });
  plan.elements = [{ id: cuts[0]!.id, layer: cuts[0]!.layer, lines: top.map((points) => ({ points, closed: false })) }];
  const all: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const e of [...plan.elements, ...plan.beyond]) for (const l of e.lines) growBounds(all, l.points);
  plan.bounds = all;
  const [ua, va] = DRAWING_AXES[cut.axis!]!;
  const sign = drawingSign(cut);
  const [su, sv] = [cut.shift[ua] ?? 0, cut.shift[va] ?? 0];
  const peak = top.reduce((m, g) => g.reduce((n, v, i) => (i % 2 ? Math.max(n, v) : n), m), -Infinity);
  const under: Soil['under'] = (x, y) => top.some((g) => g[0]! <= x && g[g.length - 2]! >= x && g.some((x0, i) => !(i % 2) && x0 <= x && g[i + 2]! > x && y < g[i + 1]! + ((g[i + 3]! - g[i + 1]!) * (x - x0)) / (g[i + 2]! - x0)));
  const buried: Soil['buried'] = ({ bbox }) => {
    if (!bbox || (bbox[va + 3]! + sv) / k > peak) return false;
    const [p, q] = [bbox[ua]!, bbox[ua + 3]!].map((v) => ((v + su) * sign) / k).sort((x, y) => x - y) as P2;
    const y = (bbox[va + 3]! + sv) / k + 1e-4 / k;
    // 폭이 땅 선에 다 들고, 그 폭의 땅이 모두 요소의 꼭대기보다 높다
    return top.some((g) => g[0]! <= p && g[g.length - 2]! >= q && Array.from({ length: g.length / 2 - 1 }, (_, i) => i * 2).every((i) => {
      const [x0, y0, x1, y1] = [g[i]!, g[i + 1]!, g[i + 2]!, g[i + 3]!];
      if (x1 < p || x0 > q) return true;
      const at = (x: number): number => (x1 > x0 ? y0 + ((y1 - y0) * (Math.max(x0, Math.min(x1, x)) - x0)) / (x1 - x0) : Math.min(y0, y1));
      return at(p) >= y && at(q) >= y;
    }));
  };
  return { buried, under };
}

/** 이쪽을 보는 것으로 치는, 앞면의 방향과 보는 방향 사이의 cos. 옆으로 선 것(EDGE)은 비스듬히 보이는 것으로도 세지 않는다 */
const FACING = 0.5;
const EDGE = 0.1;
/** 번호를 붙일 만큼 보이는, 제 면에서 남은 몫 */
const SEEN = 0.5;
/** 창마다 가로세로로 물어 보는 점의 수 */
const GRID = 6;
/** 칸 안에서 점의 자리. 가운데에서 조금 비킨다: 치수가 딱 떨어지는 집에서 앞 벽 둘의 이음매에 점이 놓이면 반올림의 틈으로 뒤쪽 창이 보인다고 답한다 */
const [ACROSS, UPWARD] = [0.4873, 0.5131];

/** 이쪽에서 볼 수 있는 문이나 창 하나: 도면의 네모(m)와, 앞을 보는지 */
interface Sight {
  id: ExpressId;
  kind: JoineryKind;
  box: Box;
  ahead: boolean;
}
export interface Sights {
  list: readonly Sight[];
  probes: Probes;
}
/** 입면도에서 볼 수 있는 문과 창과, 저마다 어디가 보이는지 물을 점들(beyond.ts beyondSteps에 준다). 선으로는 알 수 없다: 틀이 개구부에 꼭 맞으면 창의 선은 벽의 선과 겹쳐 하나도 남지 않고, 앞 창의 틀 둘레의 틈으로는 뒤쪽 창의 선이 조각조각 보인다 */
export function sightsOf(cut: CutOptions, F: Frame | undefined, { of, owner }: MarkSource): Sights {
  const axis = cut.axis!;
  const [ua, va] = DRAWING_AXES[axis]!;
  const sign = drawingSign(cut);
  const [su, sv] = [cut.shift[ua] ?? 0, cut.shift[va] ?? 0];
  const list: Sight[] = [];
  const at: number[] = [];
  for (const [id, { kind, one: { frame, box, sized } }] of [...of].sort(([a], [b]) => a - b)) {
    if (!box) continue;
    const [X, Y, Z] = frame.map((v) => (F ? intoFrame(F, v) : v)) as [number[], number[], number[]];
    if (Math.abs(Y[axis]!) < EDGE) continue;
    const [a, b, c, d]: Box = [Infinity, Infinity, -Infinity, -Infinity];
    const own: Box = [a, b, c, d];
    for (const p of [sized[0], sized[2]]) for (const q of [sized[1], sized[3]]) for (const w of [box[4], box[5]]) growBounds(own, [ua, va].map((i) => X[i]! * p + Y[i]! * w + Z[i]! * q));
    for (let i = 0; i < GRID * GRID; i++) at.push(id, own[0] + ((own[2] - own[0]) * ((i % GRID) + ACROSS)) / GRID, own[1] + ((own[3] - own[1]) * (Math.floor(i / GRID) + UPWARD)) / GRID);
    list.push({ id, kind, box: own, ahead: Math.abs(Y[axis]!) >= FACING });
  }
  // 장면의 좌표에서 도면의 m로
  const go = ([a, b, c, d]: Box): Box => ((p, q): Box => [Math.min(p, q), b + sv, Math.max(p, q), d + sv])((a + su) * sign, (c + su) * sign);
  return { list: list.map((s) => ({ ...s, box: go(s.box) })), probes: { key: (id) => owner.get(id), at } };
}

/** 입면도(plan)에서 번호를 붙일 문과 창을 한 번 고르고, 글자의 크기와 이미 놓은 것을 받아 번호를 놓는 함수를 돌려준다. seen은 점마다의 답(beyondSteps), under는 도면의 자리가 땅 밑인지 */
export function* facadeMarks(plan: PlanCut, cut: CutOptions, { owner }: MarkSource, { list }: Sights, seen: Uint8Array, under: (x: number, y: number) => boolean): Paced<Marker> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const sign = drawingSign(cut);
  // 자리는 모두 도면의 m로 센다(원점은 도면의 것)
  const flat: CutOptions = { ...cut, shift: [0, 0, 0] };
  const spots: Spot[] = [];
  /** 조금만 보이거나 비스듬히 보여 번호를 붙이지 않은 것 */
  const bare: Spot[] = [];
  for (const [n, { id, kind, box: [a, b, c, d], ahead }] of list.entries()) {
    if (n % 256 === 255) yield;
    const [w, h] = [(c - a) / GRID, (d - b) / GRID];
    let [all, on] = [0, 0];
    const left: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < GRID * GRID; i++) {
      const s = seen[n * GRID * GRID + i]!;
      if (s === NOWHERE) continue;
      all++;
      // 뒤집어 그린 쪽에서는 점의 차례도 거꾸로다
      const p = sign > 0 ? i % GRID : GRID - 1 - (i % GRID);
      const [x, y] = [a + w * p, b + h * Math.floor(i / GRID)];
      if (s !== IN_SIGHT || under((x + w / 2) / k, (y + h / 2) / k)) continue;
      on++;
      growBounds(left, [x, y, x + w, y + h]);
    }
    if (!on) continue;
    // 앞 건물이나 땅에 가려진 데는 빼고, 도면에 남은 데만 제 네모다
    const spot: Spot = { id, key: id, mark: kind.mark, layer: kind.door ? 'IfcDoor' : 'IfcWindow', at: [(left[0] + left[2]) / 2, (left[1] + left[3]) / 2], u: [1, 0], n: [0, 1], w: (left[2] - left[0]) / 2, d: (left[3] - left[1]) / 2 };
    (ahead && on >= SEEN * all ? spots : bare).push(spot);
  }
  // 땅 밑에는 놓지 않는다
  const deep = plan.beyond?.length ? plan.bounds![1] - 100 / k : 0;
  const soil = plan.elements.flatMap((e) => e.lines.map(({ points: p }) => ({ id: e.id, layer: e.layer, regions: [[[p[0]!, deep, ...p, p[p.length - 2]!, deep]]] })));
  // 번호 없이 조금만 보이는 창도 비켜, 그 창의 번호로 읽히지 않게 한다
  const place = yield* seater({ ...plan, fills: soil }, flat, (id) => owner.get(id), [...spots, ...bare], plate);
  return function* (pen, laid) {
    const { seat, within, put } = place(pen, laid);
    const signs: NonNullable<PlanCut['signs']> = [];
    let tight = 0;
    for (const s of spots) {
      yield;
      const got: Seat | null = within(s, 0.64) ?? seat(s, true) ?? seat(s);
      if (got) signs.push(put(s, got));
      else tight++;
    }
    return { signs, counts: { said: signs.length, tight, unseen: bare.length } };
  };
}

/** 한 파일에 놓을 입면도 하나와 그 이름 */
export interface Named {
  title: string;
  plan: PlanCut;
}
/** 여러 입면도를 한 도면에 왼쪽부터 나란히(DXF). 높이는 모두 모형의 것 그대로이고, 첫 입면도는 가로도 제자리다. 이름은 저마다의 밑에 적는다. wide는 글자 높이 1에 견준 글의 너비 */
export function sideBySide(list: readonly Named[], toMetre: number, wide: (s: string) => number): PlanCut {
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  const [gap, high, foot] = [4 / k, 0.4 / k, 0.8 / k];
  const low = list.reduce((m, { plan }) => Math.min(m, plan.bounds![1]), Infinity);
  const out: PlanCut = { z: 0, axis: 1, at: 0, elements: [], beyond: [], signs: [], bounds: null, facade: true };
  const fills: NonNullable<PlanCut['fills']> = [];
  const all: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  let from: number | null = null;
  const dims = { layer: 'IfcBuildingStorey', lines: [] as PlanLine[], texts: [] as NonNullable<PlanCut['dims']>['texts'] };
  const tags = { layer: 'IfcBuildingStorey', lines: [] as PlanLine[], texts: [] as typeof dims.texts };
  const clouds: NonNullable<PlanCut['clouds']> = [];
  const lost: PlanLine[] = [];
  for (const { title, plan } of list) {
    const b = plan.bounds!;
    const long = wide(title) * high;
    const by: number = from === null ? 0 : from - Math.min(b[0], (b[0] + b[2] - long) / 2);
    const go = (lines: readonly PlanLine[]): PlanLine[] => (by ? lines.map((l) => ({ ...l, points: l.points.map((v, i) => (i % 2 ? v : v + by)) })) : [...lines]);
    const say = <T extends { x: number }>(texts: readonly T[]): T[] => texts.map((t) => ({ ...t, x: t.x + by }));
    const each = <T extends { lines: PlanLine[] }>(l: readonly T[] | undefined): T[] => (l ?? []).map((e) => ({ ...e, lines: go(e.lines) }));
    out.files ??= plan.files;
    out.elements.push(...each(plan.elements));
    out.beyond!.push(...each(plan.beyond));
    // 재료의 해치(110차)
    fills.push(...(plan.fills ?? []).map((f) => ({ ...f, regions: f.regions.map((r) => r.map((l) => l.map((v, i) => (i % 2 ? v : v + by)))) })));
    out.signs!.push(...each(plan.signs).map((e) => ({ ...e, texts: say(e.texts) })));
    for (const [to, have] of [[dims, plan.dims], [tags, plan.levels]] as const) if (have) (to.lines.push(...go(have.lines)), to.texts.push(...say(have.texts)));
    // 앞 판과 달라진 곳(96차)
    clouds.push(...each(plan.clouds).map((c) => ({ ...c, text: say([c.text])[0]! })));
    lost.push(...go(plan.lost ?? []));
    const [mid, y] = [(b[0] + b[2]) / 2 + by, low - foot - high / 2];
    out.signs!.push({ id: 0, layer: 'IfcBuilding', lines: [{ points: [mid - long / 2, y - high * 0.8, mid + long / 2, y - high * 0.8], closed: false }], texts: [{ text: title, x: mid, y, height: high, width: long }] });
    const [x0, x1] = [Math.min(b[0] + by, mid - long / 2), Math.max(b[2] + by, mid + long / 2)];
    growBounds(all, [x0, y - high, x1, b[3]]);
    from = x1 + gap;
  }
  return { ...out, ...(fills.length ? { fills } : {}), ...(dims.texts.length ? { dims } : {}), ...(tags.texts.length ? { levels: tags } : {}), ...(clouds.length ? { clouds } : {}), ...(lost.length ? { lost } : {}), bounds: all };
}
