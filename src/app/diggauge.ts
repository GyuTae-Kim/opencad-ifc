/**
 * 기초와 지하층을 지을 구덩이의 도형(133차, 순수 — DOM 없음): 땅에 닿는 밑면마다 작업 폭만큼 넓힌 바닥에서 켜마다의 비탈로 올라온 것을 모두 더한 구덩이의 단면과, 그것을 높이로 쌓은 부피. 밑면을 넓히는 도형은 digshape.ts, 사이에 좁게 남는 흙은 digridge.ts, 기운 땅은 landgauge.ts, 무엇이 묻히는지와 켜와 두께는 digjobs.ts, 넣은 값은 digbook.ts.
 *
 * - 밑면 하나의 구덩이는 높이 z에서 「밑면의 둘레를 작업 폭 + 거기까지 비탈로 벌어진 만큼 옮긴 것」이다. 귀에서는 두 면의 비탈이 만나는 데까지다. 60°보다 뾰족한 귀는 둘로 나눠 끊는다: 그래도 어느 쪽으로나 그만큼은 떨어져 있다
 * - 온 구덩이는 그것들을 더한 것이라 겹친 데는 한 번만 센다. 깊은 기초의 비탈이 얕은 기초의 밑으로 들어가는 것도 그대로 나온다
 * - 사이에 남는 흙: 어느 높이에서든 남는 흙의 폭이 넣은 값보다 좁으면 그 높이에서 함께 판다. 위로 갈수록 좁으므로 위가 남고 밑이 파이는 일은 없다
 * - 부피는 밑면마다 낸다: 그 밑면의 구덩이에서, 더 깊은 이웃 구덩이들과 겹친 데를 뺀 것을 높이로 쌓는다. 홀로 선 볼록한 밑면의 넓이는 「밑 + 둘레 × 폭 + 귀 × 폭²」의 식 그대로다
 * - 부피는 단면의 넓이를 높이로 쌓은 것이다. 비탈의 넓이는 높이의 제곱까지라 세 높이에서 재면 꼭 맞고, 구덩이들이 만나기 시작하는 높이에서는 반으로 나눠 다시 잰다
 * - 기운 땅(134차): 단면에서 땅이 그 높이보다 높은 데만 센다. 켜는 어디서나 그 자리의 땅에서부터 잰 깊이라, 켜 하나의 흙은 「땅을 켜의 위만큼 내린 면 밑의 흙 − 밑만큼 내린 면 밑의 흙」이다.
 *   켜마다 비탈이 다르면 밑면의 변마다 밖으로 나가며 그 자리의 켜의 비탈로 오른다. 변을 따라 땅의 높이가 다르면 거기 걸칠 수 있는 켜 가운데 가장 눕는 비탈로 하고(조금 넓게 판다. 모자라게 파지 않는다), 긴 변은 나눠 그 몫을 줄인다
 * - 기운 땅에서 윗가는 비탈의 쪽마다 땅과 만나는 줄까지다. 밑면에서 이어지지 않은 조각(구덩이 너머의 더 높은 언덕)은 파지 않는다
 * - 일의 양: 밑면마다 곁에 있는 밑면의 변의 수 × 재는 높이 몇. 기운 땅이면 거기 걸친 세모의 수를 더한다
 */
import { patchesOf } from './areagauge';
import { ridgesIn } from './digridge';
import { type Box, type DigBed, type DigLayer, facetsOf, meet, type P2, reachOf, rimsOf, runIn, type Shape, shapeOf, type Side, sidesOf, spread, stacked, stripOf, widened } from './digshape';
import type { Land } from './landgauge';
import { areaOf, Cover, type Loops, loopsIn, Mass, outlineOf, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { Near } from './shelf';

export { OFF, reachOf, stacked, widened } from './digshape';
export type { DigBed, DigLayer, P2 } from './digshape';

/** 이보다 얕게 남은 가는 땅과 만난 것이다(m), 땅을 아는 데의 가에 닿은 것으로 보는 거리(m) */
const SHALLOW = 0.01;
const BY = 1e-3;
/** 땅에 걸친 높이를 재기 앞서 나누는 가장 큰 간격(m) */
const SPAN = 0.5;
/** 기운 땅에서 토막 하나의 다르지 않은 것으로 보는 부피(m³): 세모의 변을 지날 때마다 넓이가 조금씩 꺾여, 평평한 땅의 것으로 재면 몇 배가 더 든다 */
const ROUGH = 1e-4;
/** 좁은 흙까지 판 윗가를 그릴 때 땅의 높이를 끊는 걸음(m)과 가장 많은 수 */
const STEP = 0.1;
const STEPS = 40;
/** 볼록한 것을 넓힌 토막들을 고리 하나로 */
const ringOf = (segs: Segs): number[] => segs.filter((_, i) => i % 4 > 1);

export class Pit {
  private readonly covers: Cover[];
  private readonly shapes: Shape[];
  private readonly lands = new Map<string, { land: Land; low: number; high: number }>();
  /** 이어지지 않은 조각을 뺀 윗가. 뺄 것이 없으면 null */
  private kept: Segs | null = null;
  /** beds는 깊은 것부터, layers는 위의 것부터. neck은 함께 파는 남는 흙의 폭(넣지 않았으면 0). land가 있으면 기운 땅이다 */
  constructor(readonly beds: readonly DigBed[], readonly layers: readonly DigLayer[], readonly work: number, readonly neck = 0, readonly land?: Land) {
    this.covers = beds.map((b) => new Cover(b.loops.flatMap((l) => segsOf(l))));
    this.shapes = beds.map((b) => shapeOf(b.loops, b.side));
  }
  /** 밑면을 높이 z에서 넓히는 폭 */
  private wide({ floor, layers = this.layers, work = this.work }: DigBed, z: number): number {
    return work + runIn(layers, floor, z);
  }
  /** 밑면 i의 구덩이를 높이 z에서 두르는 상자 */
  private reach(i: number, z: number): Box {
    const { box, far } = this.shapes[i]!;
    const d = this.wide(this.beds[i]!, z) * far;
    return [box[0] - d, box[1] - d, box[2] + d, box[3] + d];
  }
  /** 밑면 i의 구덩이가 닿을 수 있는 데의 땅과, 거기서 가장 낮은 데와 높은 데. 땅을 돋운 면(drop이 음수)이면 그만큼 더 멀리 닿는다 */
  private around(i: number, drop: number): { land: Land; low: number; high: number } {
    const up = Math.max(0, 0 - drop);
    const key = `${i} ${up}`;
    const known = this.lands.get(key);
    if (known) return known;
    const keep = (got: { land: Land; low: number; high: number }): typeof got => (this.lands.set(key, got), got);
    let [near, low, high] = [this.land!, this.land!.low, this.land!.high];
    // 높이를 좁히면 닿는 데가 좁아지고, 그러면 높이가 더 좁아진다
    for (let k = 0; k < 4; k++) {
      const [x0, y0, x1, y1] = this.reach(i, high + up);
      near = near.near([x0, y0, x1, y1]);
      const ends = near.ends([[x0 - 1e-6, y0 - 1e-6, x1 + 1e-6, y0 - 1e-6, x1 + 1e-6, y1 + 1e-6, x0 - 1e-6, y1 + 1e-6]]);
      if (!ends) return keep({ land: near, low: Infinity, high: -Infinity });
      const same = high - ends.high[2] < 1e-6;
      [low, high] = [ends.low[2], ends.high[2]];
      if (same) break;
    }
    return keep({ land: near, low, high });
  }
  /** 높이 a에서 b까지 파내는 부피. 기운 땅이면 땅을 drop만큼 내린 면의 밑만 센다. except는 세지 않을 데. 셈하지 못하면 null */
  *volume(a: number, b: number, drop = 0, except?: Segs): Paced<number | null> {
    return (yield* this.volumes(a, b, [drop], except))?.[0] ?? null;
  }
  /** 땅을 내리는 깊이마다의 부피. 높이마다의 둘레는 깊이와 상관없으므로 한 번만 짓는다 */
  *volumes(a: number, b: number, drops: readonly number[], except?: Segs): Paced<number[] | null> {
    const { land, kept } = this;
    const sums = drops.map(() => 0);
    const least = drops.reduce((m, d) => Math.min(m, d), Infinity);
    const lands = this.beds.map((_, i) => (land ? this.around(i, least) : undefined));
    const tops = lands.map((l) => (l ? Math.min(b, l.high - least) : b));
    const boxes = this.beds.map((_, i) => this.reach(i, tops[i]!));
    for (const [i, bed] of this.beds.entries()) {
      const top = tops[i]!;
      if (bed.floor >= top) continue;
      yield;
      // 깊은 것부터 놓여 있다: 앞선 것과 겹친 데는 앞선 것의 몫이다
      const near = boxes.flatMap((x, j) => (j < i && this.beds[j]!.floor < top && meet(x, boxes[i]!) && (bed.foot === undefined || this.beds[j]!.foot !== bed.foot) ? [j] : []));
      const own = this.shapes[i]!.own;
      const mine = lands[i];
      /** 깊이마다 온통 땅속인 높이와 땅 위로 나오는 높이 */
      const ends = drops.map((d) => (mine ? { low: mine.low - d, high: Math.min(b, mine.high - d) } : { low: Infinity, high: b }));
      const low = ends.reduce((m, e) => Math.min(m, e.low), Infinity);
      const known = new Map<number, { area: number; loops: Loops | null } | null>();
      /** 이 밑면의 몫의 둘레와 넓이 */
      const ring = function* (this: Pit, z: number): Paced<{ area: number; loops: Loops | null } | null> {
        const d = this.wide(bed, z);
        const here = this.reach(i, z);
        const others = near.filter((j) => this.beds[j]!.floor <= z && meet(this.reach(j, z), here));
        if (own && !others.length && !except && !kept) return { area: own.a + own.b * d + own.c * d * d, loops: z <= low ? null : [ringOf(spread(bed, d))] };
        const parts = spread(bed, d);
        const rest: Segs = [];
        for (const j of others) spread(this.beds[j]!, this.wide(this.beds[j]!, z), rest);
        // 기운 땅에서는 이웃이 변마다의 조각들이라 많다: 이 조각의 곁에 있는 토막만 본다
        const got = yield* outlineOf([parts, land && rest.length > 64 ? new Mass(rest) : rest, ...(except ? [except] : []), ...(kept ? [kept] : [])], (has) => has(0) && !has(1) && !(except && has(2)) && (!kept || has(except ? 3 : 2)));
        return got && { area: areaOf(got), loops: z <= low ? null : loopsIn(got) };
      }.bind(this);
      const from = Math.max(a, bed.floor);
      const marks = [...near.map((j) => this.beds[j]!.floor), ...ends.flatMap((e) => [e.low, e.high]), ...(bed.layers ?? []).map((l) => l.top)];
      const stops = [from, ...marks.filter((z) => z > from + 1e-6 && z < top - 1e-6), top].sort((p, q) => p - q);
      for (let k = 1; k < stops.length; k++) {
        // 땅에 걸친 높이에서는 넓이가 좁은 사이에만 있을 수 있다: 재는 높이가 그 사이를 건너뛰지 않게 나눈다
        const [x, y] = [stops[k - 1]!, stops[k]!];
        const count = y > low + 1e-6 ? Math.ceil((y - x) / SPAN) : 1;
        for (const [n, drop] of drops.entries()) {
          const end = ends[n]!;
          if (x >= end.high - 1e-9) continue;
          const area = function* (z: number): Paced<number | null> {
            let got = known.get(z);
            if (got === undefined) known.set(z, (got = yield* ring(z)));
            return got && (z <= end.low ? got.area : mine!.land.areaOver(got.loops!, z + drop));
          };
          for (let j = 0; j < count; j++) {
            const got = yield* stacked(area, j ? x + ((y - x) * j) / count : x, j + 1 < count ? x + ((y - x) * (j + 1)) / count : y, undefined, undefined, land && ROUGH);
            if (got === null) return null;
            sums[n]! += got;
          }
        }
      }
    }
    if (this.neck > 0) for (const [n, drop] of drops.entries()) {
      const more = yield* ridgesIn(this.beds, this.layers, this.work, this.neck, a, land ? Math.min(b, land.high - drop) : b, land && { land, drop });
      if (more === null) return null;
      sums[n]! += more;
    }
    return sums;
  }
  /** 밑면들의 구덩이의 조각들(서로 겹친다). more만큼 더 넓힌 것 */
  private parts(z: number, more = 0): Segs {
    const all: Segs = [];
    for (const b of this.beds) if (b.floor <= z) spread(b, this.wide(b, z) + more, all);
    return all;
  }
  /** 높이 z의 단면의 둘레(기운 땅에서는 땅 위로 나온 몫까지다). 셈하지 못하면 null */
  *at(z: number): Paced<Segs | null> {
    const own = this.parts(z);
    if (!own.length) return own;
    const { kept } = this;
    const in_ = (has: (g: number) => boolean, g: number): boolean => !kept || has(g);
    if (!(this.neck > 0)) return yield* outlineOf(kept ? [own, kept] : [own], (has) => has(0) && in_(has, 1));
    const wide = yield* outlineOf([this.parts(z, this.neck / 2)], (has) => has(0));
    return wide && (yield* outlineOf([wide, rimsOf(loopsIn(wide), this.neck / 2), own, ...(kept ? [kept] : [])], (has) => (has(2) && in_(has, 3)) || (has(0) && !has(1))));
  }
  /** 높이 z에서 사이에 좁게 남아 함께 파는 데만 */
  private *gaps(z: number): Paced<Segs | null> {
    const wide = yield* outlineOf([this.parts(z, this.neck / 2)], (has) => has(0));
    return wide && (wide.length ? yield* outlineOf([wide, rimsOf(loopsIn(wide), this.neck / 2), this.parts(z)], (has) => has(0) && !has(1) && !has(2)) : wide);
  }
  /** 점에서 구덩이의 바닥의 높이(사이에 남는 흙은 보지 않은 것). 파지 않는 데면 Infinity */
  under(x: number, y: number): number {
    let best = Infinity;
    this.beds.forEach((b, i) => {
      const { box: o, far } = this.shapes[i]!;
      const { layers = this.layers, work = this.work } = b;
      if (b.floor >= best) return;
      const most = this.wide(b, layers[0]!.top) * far;
      if (Math.max(o[0] - x, x - o[2], o[1] - y, y - o[3]) > most) return;
      let rest = reachOf(b.loops, this.covers[i]!, x, y, b.side) - work;
      let z = b.floor;
      for (const l of [...layers].reverse()) {
        if (rest <= 0) break;
        const high = l.top - Math.max(z, l.bottom);
        if (high <= 0) continue;
        const go = l.slope * high;
        if (go >= rest) ((z = Math.max(z, l.bottom) + rest / l.slope), (rest = 0));
        else ((z = l.top), (rest -= go));
      }
      if (rest <= 0) best = Math.min(best, z);
    });
    return best;
  }
  /** 선 a → b의 곁에 있는 밑면들만의 구덩이: 그 선 위의 답은 같다 */
  along(a: readonly [number, number], b: readonly [number, number]): Pit {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const beds = this.beds.filter((bed, i) => {
      const { layers = this.layers } = bed;
      const [x0, y0, x1, y1] = this.reach(i, layers[0]!.top);
      const sides = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => (y! - a[1]) * ux - (x! - a[0]) * uy);
      const by = 2 * this.neck + 0.1;
      return sides.some((s) => s < by) && sides.some((s) => s > 0 - by);
    });
    const own = new Pit(beds, this.layers, this.work, this.neck, this.land);
    own.kept = this.kept;
    return own;
  }

  // ───────── 기운 땅 ─────────
  /** 땅을 drop만큼 내린 면과 만나는 데의 둘레(drop이 0이면 윗가)와, 밑면에서 이어지지 않아 뺀 조각이 있는지. except는 뺄 데. 셈하지 못하면 null */
  *daylight(drop = 0, except?: Segs): Paced<{ edge: Segs; cut: boolean } | null> {
    const all: Segs = [];
    /** 바닥마다의 속의 점 */
    const seeds: [number, number][] = [];
    for (const [i, bed] of this.beds.entries()) {
      yield;
      const { land: near, low, high } = this.around(i, drop);
      if (high - drop <= bed.floor) continue;
      const base = spread(bed, bed.work ?? this.work);
      if (!base.length && !bed.side) continue;
      // 바닥이 없는 변에서는 변의 바로 밖에서 땅속인 데가 이어지는 첫 자리다
      if (!base.length) {
        const { a, b, n } = bed.side!;
        const [p, q] = [[a[0] + n[0] * BY, a[1] + n[1] * BY], [b[0] + n[0] * BY, b[1] + n[1] * BY]] as [[number, number], [number, number]];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        for (const [s, e, zs, ze] of near.along(...p, ...q)) if (Math.max(zs, ze) - drop > bed.floor + BY) ((t) => seeds.push([p[0] + ((q[0] - p[0]) * t) / l, p[1] + ((q[1] - p[1]) * t) / l]))(zs > ze ? s + (e - s) * 0.02 : e - (e - s) * 0.02);
      }
      const whole = !base.length || low - drop > bed.floor && this.shapes[i]!.own && near.known([ringOf(base)]) > areaOf(base) * (1 - 1e-9);
      const floor = whole ? base : yield* outlineOf([base, near.over(bed.floor + drop)], (has) => has(0) && has(1));
      if (!floor) return null;
      for (const p of !base.length ? [] : whole ? [{ loops: [ringOf(base)] }] : patchesOf(loopsIn(floor))) ((at) => at && seeds.push(at))(insideOf(p.loops));
      for (const v of floor) all.push(v);
      for (const v of near.over(drop, facetsOf(bed, bed.layers ?? this.layers, bed.work ?? this.work, high - drop))) all.push(v);
    }
    const edge = all.length ? yield* outlineOf(except ? [all, except] : [all], (has) => has(0) && !(except && has(1))) : all;
    if (!edge) return null;
    const patches = patchesOf(loopsIn(edge));
    const own = patches.filter((p) => ((cover, [x0, y0, x1, y1]) => seeds.some(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1 && cover.has(x, y)))(new Cover(p.loops.flatMap((l) => segsOf(l))), shapeOf(p.loops).box));
    return own.length === patches.length ? { edge, cut: false } : { edge: own.flatMap((p) => p.loops.flatMap((l) => segsOf(l))), cut: true };
  }
  /** 이어지지 않은 조각을 뺀 윗가의 속만 본다 */
  keep(edge: Segs): void {
    this.kept = edge;
  }
  /** 사이에 좁게 남아 함께 파는 흙까지 더한 윗가. 땅의 높이를 몇으로 끊어 그 높이의 둘레로 본다: 한 걸음만큼 넓게 그려질 수 있다 */
  *shut(edge: Segs): Paced<Segs | null> {
    const ends = this.neck > 0 && edge.length ? this.land!.ends(loopsIn(edge)) : null;
    if (!ends) return edge;
    const near = this.land!.near(shapeOf(loopsIn(edge)).box);
    const [lo, hi] = [ends.low[2], ends.high[2] + 1e-6];
    const count = Math.max(1, Math.min(STEPS, Math.ceil((hi - lo) / STEP)));
    const all: Segs = [...edge];
    for (let k = 1; k <= count; k++) {
      const z = lo + ((hi - lo) * k) / count;
      const own = yield* this.gaps(z);
      if (own && !own.length) continue;
      const [under, over] = [k > 1 ? near.over(lo + ((hi - lo) * (k - 1)) / count) : near.over(-Infinity), near.over(z)];
      const got = own && (yield* outlineOf([own, under, over, edge], (has) => has(0) && has(1) && !has(2) && !has(3)));
      if (!got) return null;
      for (const v of got) all.push(v);
    }
    return yield* outlineOf([all], (has) => has(0));
  }
  /** 땅을 drop만큼 내린 면의 윗가(edge)에서 땅을 아는 데의 끝에 닿아, 그 밖까지 파야 하는 길이(m) */
  beyondLand(edge: Segs, drop = 0): number {
    const rim = this.land!.rim();
    const near = new Near(rim);
    let long = 0;
    for (let i = 0; i + 3 < edge.length; i += 4) {
      const [ax, ay, bx, by] = [edge[i]!, edge[i + 1]!, edge[i + 2]!, edge[i + 3]!];
      const l = Math.hypot(bx - ax, by - ay);
      if (l < 5 * BY) continue;
      const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
      const on = near.at([mx - BY, my - BY, mx + BY, my + BY]).some((j) => ((px, py, dx, dy) => Math.abs(dx * (my - py) - dy * (mx - px)) < BY * Math.hypot(dx, dy))(rim[j]!, rim[j + 1]!, rim[j + 2]! - rim[j]!, rim[j + 3]! - rim[j + 1]!));
      if (!on) continue;
      // 속으로 조금 들어간 데에서 아직 얼마나 깊은지
      const [x, y] = [mx - ((by - ay) / l) * 2 * BY, my + ((bx - ax) / l) * 2 * BY];
      if (this.land!.at(x, y) - drop - this.under(x, y) > SHALLOW) long += l;
    }
    return long;
  }
}
/** 고리들 속의 점 하나 */
function insideOf(loops: readonly (readonly number[])[]): [number, number] | null {
  const segs = loops.flatMap((l) => segsOf(l));
  const cover = new Cover(segs);
  for (const by of [1e-3, 1e-4, 1e-5]) for (let i = 0; i + 3 < segs.length; i += 4) {
    const [dx, dy] = [segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
    const l = Math.hypot(dx, dy);
    if (l < 1e-4) continue;
    const at: [number, number] = [(segs[i]! + segs[i + 2]!) / 2 - (dy / l) * by, (segs[i + 1]! + segs[i + 3]!) / 2 + (dx / l) * by];
    if (cover.has(...at)) return at;
  }
  return null;
}

/** 켜 하나: 그 자리의 땅에서부터의 깊이와 비탈. 맨 밑의 켜는 끝이 없을 수 있다 */
export interface Stratum {
  from: number;
  to: number;
  slope: number;
}
/** 밖으로 나가며 땅의 높이를 보는 걸음(m)과 그 가장 많은 수, 변을 따라 땅이 기울어 더 넓게 파는 폭이 이보다 크면 변을 나눈다(m)와 나누는 가장 많은 수 */
const PACE = 0.25;
const PACES = 400;
const LOOSE = 0.1;
const MANY = 24;
/** 변 하나의 바깥에서 밖으로 나가며 오르는 켜들(높이로, 위의 것부터). 걸음마다 거기 땅의 가장 낮은 데와 높은 데로 걸칠 수 있는 켜 가운데 가장 눕는 비탈이다 */
function climbed(side: Side, floor: number, soils: readonly Stratum[], work: number, land: Land): DigLayer[] {
  const out: DigLayer[] = [];
  let [r, z] = [work, floor];
  const put = (top: number, slope: number): void => {
    const last = out.at(-1);
    if (top - z > 1e-9) last && Math.abs(last.slope - slope) < 1e-9 ? (last.top = top) : out.push({ top, bottom: z, slope });
    z = Math.max(z, top);
  };
  let was: readonly [number, number] = [land.low, land.high];
  for (let k = 0; k < PACES; k++) {
    const end = r + PACE;
    const ends = land.ends([stripOf(side, Math.max(0, r - 1e-6), end)]);
    // 땅을 모르는 데에서는 바로 앞의 것으로: 거기까지 파야 하면 부르는 쪽이 셈하지 않는다
    const [lo, hi] = (was = ends ? [ends.low[2], ends.high[2]] : was);
    while (z < hi - 1e-9 && r < end - 1e-9) {
      // 지금 높이의 바로 위에 걸칠 수 있는 켜들과, 그 짝이 그대로인 높이까지
      let [slope, to] = [0, hi];
      for (const s of soils) for (const stop of [hi - s.from, lo - s.to]) if (stop > z + 1e-9) to = Math.min(to, stop);
      const mid = z + Math.min(1e-9, (to - z) / 2);
      for (const s of soils) if (mid <= hi - s.from && mid >= lo - s.to) slope = Math.max(slope, s.slope);
      const top = slope > 0 ? Math.min(to, z + (end - r) / slope) : to;
      r += (top - z) * slope;
      put(top, slope);
    }
    // 땅 위로 나온 줄도 맨 위의 켜의 비탈로 이어 간다: 밑면이 비스듬히 땅에 묻히면 곁의 구덩이와 이어진 더 먼 데가 다시 땅속일 수 있다. 이어지지 않은 데는 윗가를 낼 때 뺀다
    const slope = soils[0]!.slope;
    if (r < end && z >= hi - 1e-9) slope > 0 ? put(z + (end - r) / slope, slope) : put(land.high, 0);
    if (z >= land.high - 1e-9) break;
    r = end;
  }
  return out.reverse();
}
/** 밑면마다 기운 땅의 켜를 단다. 비탈이 하나면 그대로, 켜마다 다르면 바닥과 변마다의 바깥으로 나눈다 */
export function* hangOn(beds: readonly DigBed[], soils: readonly Stratum[], work: number, land: Land): Paced<DigBed[]> {
  const [least, most] = soils.reduce(([a, b], s) => [Math.min(a, s.slope), Math.max(b, s.slope)], [Infinity, 0]);
  const out: DigBed[] = [];
  for (const [foot, bed] of beds.entries()) {
    yield;
    const steady = (slope: number): DigLayer[] => [{ top: Math.max(land.high, bed.floor) + 1, bottom: bed.floor - 1, slope }];
    if (most === least) {
      out.push({ ...bed, layers: steady(most) });
      continue;
    }
    // 볼록한 밑면의 조각들은 서로 겹치지 않는다
    const { own: round, box, far } = shapeOf(bed.loops);
    const own = round ? { foot } : {};
    // 비탈이 닿을 수 있는 데의 땅만 본다
    let here = land;
    for (let i = 0; i < 4; i++) ((d) => (here = here.near([box[0] - d, box[1] - d, box[2] + d, box[3] + d])))((work + Math.max(0, here.high - bed.floor) * most) * far + PACE);
    out.push({ ...bed, ...own, work: 0, layers: steady(0) });
    for (const side of sidesOf(bed.loops)) {
      const { a, b, n, ma, mb } = side;
      const ends = here.ends([stripOf({ ...side, ma: n, mb: n }, 0, Math.max(work, 1e-3))]);
      const parts = ends ? Math.max(1, Math.min(MANY, Math.ceil(((ends.high[2] - ends.low[2]) * (most - least)) / LOOSE))) : 1;
      for (let k = 0; k < parts; k++) {
        const at = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const one: Side = { a: at(k / parts), b: at((k + 1) / parts), n, ma: k ? n : ma, mb: k < parts - 1 ? n : mb };
        const layers = climbed(one, bed.floor, soils, work, here);
        out.push({ loops: [[...one.a, ...one.b]], floor: bed.floor, side: one, work, ...own, layers: layers.length ? layers : steady(0) });
      }
    }
  }
  return out;
}

/** 도형 what이 within을 얼마나 벗어나는지: within을 몇 m 넓히면 다 드는지(1 cm까지, 모자라지 않게). 벗어나지 않으면 0 */
export function* beyond(what: Segs, within: Segs): Paced<number | null> {
  const loops = loopsIn(within);
  const left = function* (d: number): Paced<number | null> {
    const got = yield* outlineOf([what, widened(loops, d, [], true)], (has) => has(0) && !has(1));
    return got && patchesOf(loopsIn(got)).reduce((s, p) => s + p.area, 0);
  };
  return yield* leastOf(left, within, what);
}
/** 도형 what에 든 other를 비키려면 what을 몇 m 물려야 하는지(1 cm까지, 모자라지 않게). 들지 않으면 0 */
export function* intrusion(what: Segs, other: Segs): Paced<number | null> {
  const rims = loopsIn(what);
  const left = function* (d: number): Paced<number | null> {
    const bands = rimsOf(rims, d, true);
    const got = yield* outlineOf([what, other, bands], (has) => has(0) && has(1) && !has(2));
    return got && patchesOf(loopsIn(got)).reduce((s, p) => s + p.area, 0);
  };
  return yield* leastOf(left, what, other);
}
/** 남는 넓이가 없어지는 가장 작은 거리 */
function* leastOf(left: (d: number) => Paced<number | null>, a: Segs, b: Segs): Paced<number | null> {
  const first = yield* left(0);
  if (first === null) return null;
  if (first < 1e-4) return 0;
  const all = [...a, ...b];
  const [xs, ys] = [0, 1].map((k) => all.filter((_, i) => i % 2 === k)) as [number[], number[]];
  const wide = (l: readonly number[]): number => l.reduce((m, v) => Math.max(m, v), -Infinity) - l.reduce((m, v) => Math.min(m, v), Infinity);
  let [lo, hi] = [0, Math.hypot(wide(xs), wide(ys))];
  while (hi - lo > 5e-3) {
    const m = (lo + hi) / 2;
    const got = yield* left(m);
    if (got === null) return null;
    if (got < 1e-6) hi = m;
    else lo = m;
  }
  return hi;
}
export const areaIn = (segs: Segs | null): number | null => segs && areaOf(segs);
/** 두 둘레 사이의 가장 가까운 거리 */
export function roomFor(a: Segs, b: Segs): number {
  let best = Infinity;
  const point = (px: number, py: number, s: Segs, i: number): number => {
    const [ax, ay, dx, dy] = [s[i]!, s[i + 1]!, s[i + 2]! - s[i]!, s[i + 3]! - s[i + 1]!];
    const k = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - ax - dx * k, py - ay - dy * k);
  };
  for (let i = 0; i + 3 < a.length; i += 4) for (let j = 0; j + 3 < b.length; j += 4) best = Math.min(best, point(a[i]!, a[i + 1]!, b, j), point(b[j]!, b[j + 1]!, a, i));
  return best;
}
