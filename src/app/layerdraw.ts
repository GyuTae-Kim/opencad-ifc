/**
 * 층 평면·단면 DXF에 켜를 나눠 그리기(71차, 순수 — DOM 없음): 잘린 면을 켜마다의 해치 영역과 켜 사이의 선으로 가른다. 앱은 메뉴의 「DXF에 켜 나눠 그리기」를 켰을 때만 부른다(dxf.ts cutDxf).
 *
 * - 켜의 자리는 재질마다 나눈 물량과 같은 것이다: 모델 워커(질의 layers)가 형상에서 정한 켜의 경계(평면들, 또는 굽거나 꺾인 벽을 따라 놓인 네모 기둥들)를 그대로 도면의 평면과 만나게 한다.
 *   여기서 두께를 따로 더하지 않는다. 자리를 정하지 못한 요소는 한 덩어리로 두고 수만 센다
 * - 켜 하나의 영역 = 잘린 면의 변 가운데 그 켜에 든 것 + 켜의 경계를 따라 닫는 선. 닫는 선은 경계의 직선이 잘린 면을 지나는 구간이다. 경계에 놓인 변(켜 하나를 꼭 파낸 홈의 바닥)은 어느 쪽에도 넣지 않고
 *   닫는 선이 대신하므로, 두 켜가 맞닿은 데만 켜 사이의 선이 되고 홈의 바닥에는 단면선 하나만 남는다
 * - 굽거나 꺾인 벽은 기둥(이웃한 두 마디 사이의 켜 하나)마다 같은 일을 하되, 이웃한 기둥 사이에는 선을 넣지 않는다. 같은 식으로 구한 자리에서 끊으므로 한 켜의 조각들이 그대로 이어진다
 * - 굽은 벽은 단면선도 켜의 경계를 셈한 형상(원 한 바퀴를 적어도 128토막)에서 다시 자른다. 화면의 그물(많아야 64토막)은 반지름 5 m인 벽에서 참된 원과 6 mm까지 벌어져, 얇은 마감이 두꺼워지거나 사라진다
 * - 나눈 영역의 넓이를 모두 더해 잘린 면의 넓이와 맞는지 본다. 맞지 않으면(이을 수 없는 꼴) 한 덩어리로 둔다: 틀린 켜를 그리지 않는다
 * - 일의 양: 곧은 켜는 켜의 수 × 변의 수. 굽은 벽은 요소마다 (마디 수 × 켜의 수) × 변의 수다(온 바퀴 벽이 128마디 · 변 260개). 요소끼리는 곱해지지 않는다
 */
import { AIR_LAYER, type DrawnLayers, type LayerFold, type LayerPlanes } from '../contracts';
import { cutRegions, inLoop, loopArea, traceLoops } from './beyond';
import { wallsOf } from './lapvolume';
import { cutEdges, cutPlan, DRAWING_AXES, drawingSign, growBounds, joinSegments, simplify, type CutElement, type CutOptions, type PlanCut } from './plancut';
import { type Frame, intoFrame, turnElements } from './turnedcut';

/** 켜의 경계에 놓였다고 보는 거리(m). 이보다 얇은 켜가 있으면 그 두께의 1/4까지 줄인다 */
const ON = 1e-4;
/** 굽은 벽의 두 바깥 면과 두 끝을 내미는 거리(m): 꼭 그 자리에 놓인 변이 기둥 밖으로 빠지지 않게 */
const OUT = 1e-3;

/** 도면의 직선(m): a·x + b·y − c가 직선에서 양의 쪽으로 잰 거리. a와 b가 모두 0이면 도면 전체가 −c의 부호 쪽이다 */
interface Line {
  a: number;
  b: number;
  c: number;
}
/** 켜 하나(또는 그 기둥 하나)를 두르는 직선들: 아래 경계 · 위 경계 · 앞 마디 · 뒤 마디. 없으면 그쪽으로 끝이 없다 */
interface Cell {
  layer: number;
  lo?: Line;
  hi?: Line;
  from?: Line;
  to?: Line;
}
type P2 = [number, number];
type Span = [P2, P2];

/** 켜의 경계를 도면의 직선들로. near는 잘린 면의 한 점(도면 좌표, m) — 경계가 자르는 평면과 나란할 때 어느 쪽인지 여기서 본다. round는 잘린 면의 둘레(m) */
function cellsOf(cuts: LayerPlanes | LayerFold, cut: CutOptions, near: Readonly<P2>, round: number, on: number): Cell[] {
  const axis = cut.axis ?? 2;
  const [ua, va] = DRAWING_AXES[axis]!;
  const sign = drawingSign(cut);
  const [su, sv] = [cut.shift[ua] ?? 0, cut.shift[va] ?? 0];
  const lineOf = (n: readonly number[], at: number): Line => {
    const [p, q, w] = [n[ua]! * sign, n[va]!, n[axis]!];
    const off = at + n[ua]! * su + q * sv - w * cut.z;
    const h = Math.hypot(p, q);
    if (h * round > on) return { a: p / h, b: q / h, c: off / h };
    // 경계가 잘린 면 안에서 자르는 평면과 나란하다. 꼭 그 자리를 자르면 plancut.ts cutMesh처럼 축의 +쪽에 있는 것이 잘린 것이다
    const v = p * near[0] + q * near[1] - off;
    return { a: 0, b: 0, c: -(Math.abs(v) > on ? Math.sign(v) : Math.sign(w)) };
  };
  if (!('rows' in cuts)) {
    const lines = cuts.at.map((c) => lineOf(cuts.n, c));
    return [...lines, undefined].map((hi, i) => ({ layer: i, lo: lines[i - 1], hi }));
  }
  const { seams, ribs } = wallsOf(cuts);
  const layers = seams[0]!.length - 1;
  const last = ribs.length - 1;
  const closed = ribs[0] === ribs[last];
  const make = (u: (typeof seams)[0][0], out = 0): Line | undefined => u ? lineOf(u.n, u.c + out) : undefined;
  const S = seams.map((r) => r.map((u, m) => make(u, m === 0 ? -OUT : m === layers ? OUT : 0)));
  const R = ribs.map((r, j) => r.map((u) => make(u, closed ? 0 : j === 0 ? -OUT : j === last ? OUT : 0)));
  if (closed) R[last] = R[0]!;
  return S.flatMap((r, j) => Array.from({ length: layers }, (_, m): Cell => ({ layer: m, lo: r[m], hi: r[m + 1], from: R[j]![m], to: R[j + 1]![m] })));
}

/** 켜의 경계에 놓였다고 볼 거리: 가장 얇은 켜의 1/4을 넘지 않게 */
function onOf(cuts: LayerPlanes | LayerFold): number {
  let on = ON;
  if (!('rows' in cuts)) cuts.at.forEach((v, i) => i && (on = Math.min(on, (v - cuts.at[i - 1]!) / 4)));
  else for (const r of cuts.rows) for (let i = 2; i < r.length; i += 2) on = Math.min(on, Math.hypot(r[i]! - r[i - 2]!, r[i + 1]! - r[i - 1]!) / 4);
  return on;
}

const value = (l: Line, x: number, y: number): number => l.a * x + l.b * y - l.c;

/** 켜의 경계가 잘린 면을 지나는 구간들: up은 경계의 바로 위에서, down은 바로 아래에서 본 것. 경계를 따라(위가 왼쪽) 커지는 차례다 */
function crossings(l: Line, E: readonly number[], snap: (v: number) => number): { up: Span[]; down: Span[] } {
  type Hit = { u: number; p: P2; way: 1 | -1 };
  const [ups, downs]: [Hit[], Hit[]] = [[], []];
  if (!l.a && !l.b) return { up: [], down: [] };
  for (let i = 0; i < E.length; i += 4) {
    const [x0, y0, x1, y1] = [E[i]!, E[i + 1]!, E[i + 2]!, E[i + 3]!];
    const [p, q] = [snap(value(l, x0, y0)), snap(value(l, x1, y1))];
    if ((p > 0 && q > 0) || (p < 0 && q < 0) || (!p && !q)) continue;
    const t = p / (p - q);
    const at: P2 = !p ? [x0, y0] : !q ? [x1, y1] : [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
    // 속이 변의 왼쪽이라, 내려가는 변에서 구간이 시작하고 올라가는 변에서 끝난다
    const hit: Hit = { u: l.b * at[0] - l.a * at[1], p: at, way: p > q ? 1 : -1 };
    if (p > 0 || q > 0) ups.push(hit);
    if (p < 0 || q < 0) downs.push(hit);
  }
  const spans = (list: Hit[]): Span[] => {
    list.sort((a, b) => a.u - b.u || b.way - a.way);
    const out: Span[] = [];
    let depth = 0;
    let from: P2 | null = null;
    for (const h of list) {
      if (h.way > 0 && ++depth === 1) from = h.p;
      else if (h.way < 0 && --depth === 0 && from) out.push([from, h.p]);
    }
    return out;
  };
  return { up: spans(ups), down: spans(downs) };
}

/**
 * 경계 l의 구간을 기둥의 두 마디 사이로 줄인다. 마디에 꼭 놓인 것은 앞 기둥에만 든다. 남는 것이 없으면 null.
 * 구간의 끝은 경계에서 on만큼 벗어난 꼭짓점일 수 있어, 마디에서 끊는 자리는 경계의 직선 위에서 잡는다(이웃한 기둥과 같은 점이 되게)
 */
function between(l: Line, [from0, to0]: Span, { from, to }: Cell): Span | null {
  const onto = (s: P2): P2 => { const v = value(l, ...s); return [s[0] - l.a * v, s[1] - l.b * v]; };
  const [p, q] = [onto(from0), onto(to0)];
  let [a, b] = [0, 1];
  for (const [rib, way] of [[from, 1], [to, -1]] as const) {
    if (!rib) continue;
    const [v, w] = [value(rib, ...p), value(rib, ...q)];
    if (way > 0 ? v <= 0 && w <= 0 : v > 0 && w > 0) return null;
    if (v > 0 === w > 0) continue;
    const t = v / (v - w);
    if (v > 0 === way > 0) b = Math.min(b, t);
    else a = Math.max(a, t);
  }
  const at = (t: number): P2 => (t === 0 ? from0 : t === 1 ? to0 : [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
  return a < b ? [at(a), at(b)] : null;
}

/** 잘린 면 하나([바깥 고리, 구멍 고리…], 도면 좌표 m)를 켜마다의 영역들과 켜 사이의 선분들로. 나눈 것을 더해 처음의 넓이가 되지 않으면 null */
export function splitRegion(region: readonly (readonly number[])[], cuts: LayerPlanes | LayerFold, cut: CutOptions): { layers: number[][][][]; seams: number[] } | null {
  const on = onOf(cuts);
  const snap = (v: number): number => (Math.abs(v) <= on ? 0 : v);
  /** 변들(x0, y0, x1, y1): 속이 왼쪽 */
  const E: number[] = [];
  let [whole, round, far] = [0, 0, 0];
  region.forEach((p, k) => {
    const area = loopArea(p);
    whole += k ? -Math.abs(area) : Math.abs(area);
    const back = area > 0 === k > 0;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      if (back) E.push(p[i]!, p[i + 1]!, p[j]!, p[j + 1]!);
      else E.push(p[j]!, p[j + 1]!, p[i]!, p[i + 1]!);
      round += Math.hypot(p[i]! - p[j]!, p[i + 1]! - p[j + 1]!);
      far = Math.max(far, Math.abs(p[i]!), Math.abs(p[i + 1]!));
    }
  });
  const cells = cellsOf(cuts, cut, [region[0]![0]!, region[0]![1]!], round, on);
  const parts = Array.from({ length: cells.reduce((n, c) => Math.max(n, c.layer + 1), 0) }, (): number[] => []);
  const seams: number[] = [];
  const known = new Map<Line, ReturnType<typeof crossings>>();
  const met = (l: Line): ReturnType<typeof crossings> => {
    let r = known.get(l);
    if (!r) known.set(l, (r = crossings(l, E, snap)));
    return r;
  };
  for (const cell of cells) {
    const { lo, hi, from, to, layer } = cell;
    const out = parts[layer]!;
    let [a, b] = [0, 1];
    /** 변의 두 끝의 값에서 way 쪽에 남는 구간. 직선에 놓인 변은 zero일 때만 든다 */
    const keep = (p: number, q: number, way: 1 | -1, zero: boolean): boolean => {
      const [v, w] = [p * way, q * way];
      if (!v && !w) return zero;
      if (v <= 0 && w <= 0) return false;
      if (v < 0) a = Math.max(a, p / (p - q));
      if (w < 0) b = Math.min(b, p / (p - q));
      return a < b;
    };
    for (let i = 0; i < E.length; i += 4) {
      const [x0, y0, x1, y1] = [E[i]!, E[i + 1]!, E[i + 2]!, E[i + 3]!];
      [a, b] = [0, 1];
      if (from && !keep(value(from, x0, y0), value(from, x1, y1), 1, false)) continue;
      if (to && !keep(value(to, x0, y0), value(to, x1, y1), -1, true)) continue;
      if (lo && !keep(snap(value(lo, x0, y0)), snap(value(lo, x1, y1)), 1, false)) continue;
      if (hi && !keep(snap(value(hi, x0, y0)), snap(value(hi, x1, y1)), -1, false)) continue;
      out.push(...(a ? [x0 + (x1 - x0) * a, y0 + (y1 - y0) * a] : [x0, y0]), ...(b < 1 ? [x0 + (x1 - x0) * b, y0 + (y1 - y0) * b] : [x1, y1]));
    }
    if (lo) {
      const { up, down } = met(lo);
      const at = (p: P2): number => lo.b * p[0] - lo.a * p[1];
      let d = 0;
      for (const s of up) {
        const x = between(lo, s, cell);
        if (x) out.push(...x[0], ...x[1]);
        // 바로 위와 바로 아래가 모두 속인 데가 켜와 켜 사이다. 두 목록 모두 커지는 차례라 한 번씩만 지나간다
        while (d < down.length && at(down[d]![1]) <= at(s[0])) d++;
        for (let e = d; e < down.length && at(down[e]![0]) < at(s[1]); e++) {
          const [p, q] = [at(s[0]) > at(down[e]![0]) ? s[0] : down[e]![0], at(s[1]) < at(down[e]![1]) ? s[1] : down[e]![1]];
          const y = at(q) - at(p) > on && between(lo, [p, q], cell);
          if (y) seams.push(...y[0], ...y[1]);
        }
      }
    }
    if (hi)
      for (const s of met(hi).down) {
        const x = between(hi, s, cell);
        if (x) out.push(...x[1], ...x[0]);
      }
  }
  // 굽은 벽에는 float32의 반올림만큼 짧은(1~5 µm) 기둥이 끼어 있다. 그 길이와 비슷한 거리로 점을 합치면 고리가 끊기므로 훨씬 가까운 것끼리만 먼저 합쳐 보고, 맞지 않으면 넓힌다
  for (const tol of [Math.max(2e-8, far * 2 ** -44), 1e-6, on]) {
    const layers = parts.map((seg) => grouped(traceLoops(seg, tol)));
    const sum = layers.flat().reduce((s, r) => r.reduce((t, p, i) => t + (i ? -1 : 1) * Math.abs(loopArea(p)), s), 0);
    if (Math.abs(sum - whole) <= on * round + 1e-9) return { layers: layers.map((l) => l.map((r) => r.map(tidy))), seams };
  }
  return null;
}
/**
 * 고리들을 [바깥 고리, 구멍 고리…]로 묶는다(바깥은 반시계, 구멍은 시계 방향). 섹션 박스에 잘린 구멍은 변 하나둘이 바깥 고리에 놓이므로 구멍의 변마다 가운데를 보아 가장 많이 든 고리를 고른다
 * (beyond.ts groupLoops는 첫 변 하나만 본다 — 상자로 자르기 전의 고리라 거기서는 넉넉하다)
 */
function grouped(loops: readonly number[][]): number[][][] {
  const list = loops.map((p) => ({ p, a: loopArea(p) })).filter((l) => Math.abs(l.a) > 1e-8);
  const out = list.filter((l) => l.a > 0).sort((x, y) => x.a - y.a).map((l) => [l.p]);
  for (const { p, a } of list) {
    if (a > 0) continue;
    const mids = p.flatMap((v, i): P2[] => (i % 2 ? [] : [[(v + p[(i + 2) % p.length]!) / 2, (p[i + 1]! + p[(i + 3) % p.length]!) / 2]]));
    let [best, most]: [number[][] | null, number] = [null, 0];
    for (const o of out) {
      const n = mids.filter((m) => inLoop(o[0]!, ...m)).length;
      if (n > most) [best, most] = [o, n];
      if (n === mids.length) break;
    }
    best?.push(p);
  }
  return out;
}
/** 고리에서 한 직선 위의 점과 1 µm 안의 토막을 뺀다 */
const tidy = (p: readonly number[]): number[] => simplify(Array.from({ length: p.length / 2 }, (_, i): P2 => [p[i * 2]!, p[i * 2 + 1]!]), true, 1e-6)?.points ?? [...p];

/** 비스듬한 단면과 돌린 층 평면이면 켜의 경계도 그 틀로 */
export const turned = (cuts: LayerPlanes | LayerFold, F: Frame): LayerPlanes | LayerFold => {
  const by = (v: readonly number[]): [number, number, number] => intoFrame(F, v) as [number, number, number];
  return 'rows' in cuts ? { ...cuts, x: by(cuts.x), y: by(cuts.y) } : { ...cuts, n: by(cuts.n) };
};

/**
 * 도면(plan)의 해치를 재질마다의 도면층으로 나누고 켜 사이의 선(seams)을 더한다. list는 plan.fills와 같은 차례의 답이고, cut은 형상을 자른 것 그대로(비스듬하면 틀 F로 옮긴 뒤의 것)다.
 * 재질이 하나뿐인 요소는 해치의 도면층만 바뀐다. 공기층은 비워 둔다. 돌려주는 값은 켜를 나눈 요소 수와, 켜가 있는데 한 덩어리로 둔 요소 수. 요소마다 쉴 자리를 낸다
 */
export function* drawLayers(plan: PlanCut, list: readonly (DrawnLayers | null)[], cut: CutOptions, F?: Frame): Generator<undefined, { split: number; whole: number }, undefined> {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const metres = (r: readonly (readonly number[])[]): number[][] => r.map((p) => p.map((v) => v * k));
  const back = (p: readonly number[]): number[] => p.map((v) => v / k);
  const lines = new Map(plan.elements.map((e) => [e.id, e]));
  const fills: NonNullable<PlanCut['fills']> = [];
  const seams: NonNullable<PlanCut['seams']> = [];
  const count = { split: 0, whole: 0 };
  for (const [i, f] of (plan.fills ?? []).entries()) {
    yield;
    const own = list[i];
    if (!own || own.why !== undefined || !own.cuts) {
      if (own?.why !== undefined) count.whole++;
      const [only] = own?.parts ?? [];
      fills.push(only && !only.word ? { ...f, mat: only.name } : f);
      continue;
    }
    const cuts = F ? turned(own.cuts, F) : own.cuts;
    let regions = f.regions.map(metres);
    let fine: PlanCut | null = null;
    if (own.solids) {
      const made: CutElement = { id: f.id, layer: f.layer, meshes: own.solids.map((P) => ({ positions: P as unknown as Float32Array, origin: own.at!, closed: true })) };
      const [el] = F ? turnElements(F, [made]) : [made];
      fine = cutPlan([el!], cut);
      const [ua, va] = DRAWING_AXES[cut.axis ?? 2]!;
      const sign = drawingSign(cut);
      regions = el!.meshes.flatMap((m) => {
        const raw: number[] = [];
        cutEdges(m, cut, raw);
        return raw.length ? cutRegions(m, raw, cut.clip) : [];
      }).map((r) => r.map((p) => p.map((v, n) => (n % 2 ? v + (cut.shift[va] ?? 0) : sign * (v + (cut.shift[ua] ?? 0))))));
    }
    const got = regions.map((r) => splitRegion(r, cuts, cut));
    if (!got.length || got.some((g) => !g)) {
      count.whole++;
      fills.push(f);
      continue;
    }
    count.split++;
    own.parts.forEach((part, m) => {
      const mine = got.flatMap((g) => g!.layers[m] ?? []);
      // 공기층은 채우지 않고, 재질이 적히지 않은 켜는 클래스의 해치 도면층에 둔다
      if (mine.length && !(part.word && part.name === AIR_LAYER)) fills.push({ id: f.id, layer: f.layer, regions: mine.map((r) => r.map(back)), ...(part.word ? {} : { mat: part.name }), ...(f.twin ? { twin: true } : {}) });
    });
    const seg = got.flatMap((g) => g!.seams);
    if (seg.length) seams.push({ id: f.id, layer: f.layer, lines: joinSegments(seg.map((v) => v / k), 1e-6 / k) });
    const outline = fine?.elements[0];
    if (outline) {
      const e = lines.get(f.id);
      if (e) e.lines = outline.lines;
      if (plan.bounds) for (const l of outline.lines) growBounds(plan.bounds, l.points);
    }
  }
  plan.fills = fills;
  if (seams.length) plan.seams = seams;
  return count;
}
