/**
 * 이웃한 구덩이의 사이에 좁게 남아 함께 파는 흙(133차의 셈을 134차에 diggauge.ts에서 옮겨 다시 지음, 순수 — DOM 없음).
 *
 * - 어느 높이에서든 남는 흙의 폭이 넣은 값보다 좁으면 그 높이에서 함께 판다: 구덩이를 그 폭의 반만큼 넓혀 합쳐진 것을 다시 반만큼 줄인 것이다
 * - 자리를 칸으로 나눠 저마다 곁의 밑면만으로 높이를 따라 쌓는다. 앞에서는 잴 높이마다 온 둘레를 다시 더해, 기초 225개에 20초가 들었다
 * - 마주 보는 나란한 가의 사이가 꼭 그 폭이 되는 높이에서 넓이가 뛴다. 그 높이를 식으로 찾아 양쪽에서 따로 쌓으므로, 뛰는 데를 찾아 잘게 나누지 않는다
 * - 밑면의 변이 모두 서로 직각이면(돌려 놓았어도) 가의 좌표로 나눈 칸에서 바로 센다: 둘레를 잇지 않아 스무 배쯤 빠르고 답은 같다
 * - 일의 양: 칸마다 그 곁의 밑면에서 마주 보는 변의 짝의 수(재는 높이의 수) × 밑면의 수의 제곱
 */
import { patchesOf } from './areagauge';
import { type Box, boxSegs, type DigBed, type DigLayer, type Edge, edgesIn, meet, type P2, rimsOf, runIn, type Shape, shapeOf, type Side, spread, stacked } from './digshape';
import type { Land } from './landgauge';
import { areaOf, Cover, loopsIn, Mass, outlineOf, segsOf, type Segs } from './planarea';
import type { Paced } from './plancut';
import { boxOf } from './shelf';

/** 좁은 흙을 셀 때 높이를 끊는 가장 작은 간격과, 넓이가 뛰는 높이에서 띄우는 거리(m): 둘레를 잇는 허용보다 넓게 */
const LEAST = 1e-3;
const ASIDE = 1e-4;
/** 직각으로 보는 어긋남(m): 그물의 반올림까지 */
const SQUARE = 5e-5;

interface Near {
  bed: DigBed;
  layers: readonly DigLayer[];
  shape: Shape;
  /** 밑면을 덮는 네모들. 직각이 아니면 null */
  blocks: Box[] | null;
}
/** 기운 땅: 땅이 높이 z + drop보다 높은 데만 센다 */
export interface Cap {
  land: Land;
  drop: number;
}

/** 밖으로 넓히는 변들 */
const facesOf = ({ loops, side }: DigBed): Edge[] => (side ? [{ a: side.a, b: side.b, n: side.n, l: Math.hypot(side.b[0] - side.a[0], side.b[1] - side.a[1]) }] : loops.flatMap((l) => edgesIn(l)));
/** 변이 모두 두 축과 나란한 고리들을 겹치지 않는 네모들로 */
function blocksOf(bed: DigBed): Box[] | null {
  if (bed.side) return null;
  const edges = bed.loops.flatMap((l) => edgesIn(l));
  if (edges.some(({ n, l }) => Math.min(Math.abs(n[0]), Math.abs(n[1])) * l > SQUARE)) return null;
  if (edges.length === 4) return [boxOf(bed.loops.flat())];
  const ends = (k: 0 | 1): number[] => lined(edges.map((e) => e.a[k]), 2 * SQUARE);
  const [xs, ys] = [ends(0), ends(1)];
  const cover = new Cover(bed.loops.flatMap((l) => segsOf(l)));
  const out: Box[] = [];
  for (let j = 0; j + 1 < ys.length; j++) for (let i = 0, from = -1; i < xs.length; i++) {
    const on = i + 1 < xs.length && cover.has((xs[i]! + xs[i + 1]!) / 2, (ys[j]! + ys[j + 1]!) / 2);
    if (on && from < 0) from = i;
    if (!on && from >= 0) (out.push([xs[from]!, ys[j]!, xs[i]!, ys[j + 1]!]), (from = -1));
  }
  return out;
}
/** 커지는 차례로 늘어놓고 by 안의 것은 하나로 */
const lined = (l: number[], by: number): number[] => l.sort((a, b) => a - b).reduce<number[]>((m, v) => (m.length && v - m.at(-1)! <= by ? m : (m.push(v), m)), []);
/** v보다 작거나 같은 마지막 차례. 없으면 -1 */
const rank = (l: readonly number[], v: number): number => {
  let [lo, hi] = [0, l.length];
  while (lo < hi) ((m) => (l[m]! <= v ? (lo = m + 1) : (hi = m)))((lo + hi) >> 1);
  return lo - 1;
};
/** 네모들(저마다 d만큼 넓힌 구덩이)의 사이에서 폭 neck보다 좁게 남는 데를 칸 tile 안에서 */
function between(all: readonly { box: Box; d: number }[], tile: Box, neck: number): Box[] {
  const h = neck / 2;
  const wide = all.map(({ box: [x0, y0, x1, y1], d }): Box => [x0 - d - h, y0 - d - h, x1 + d + h, y1 + d + h]);
  const [X, Y] = ([0, 1] as const).map((k) => lined(wide.flatMap((b) => [b[k]!, b[k + 2]!]), 1e-9)) as [number[], number[]];
  const [nx, ny] = [X.length - 1, Y.length - 1];
  // 넓힌 것에 들지 않은 칸을 왼쪽 밑에서부터 더한 수
  const out = new Int32Array((nx + 1) * (ny + 1));
  const full = new Uint8Array(nx * ny);
  for (const b of wide) for (let j = rank(Y, b[1] + 1e-9), je = rank(Y, b[3] + 1e-9); j < je; j++) full.fill(1, j * nx + rank(X, b[0] + 1e-9), j * nx + rank(X, b[2] + 1e-9));
  for (let j = 0; j < ny; j++) for (let i = 0, row = 0; i < nx; i++) ((row += 1 - full[j * nx + i]!), (out[(j + 1) * (nx + 1) + i + 1] = out[j * (nx + 1) + i + 1]! + row));
  const fine = (l: readonly number[], lo: number, hi: number): number[] => lined([lo, hi, ...l.flatMap((v) => [v - h, v + h]).filter((v) => v > lo && v < hi)], 1e-9);
  const [xs, ys] = [fine(X, tile[0], tile[2]), fine(Y, tile[1], tile[3])];
  const rooms: Box[] = [];
  /** 가운데에서 반만큼 넓힌 네모가 걸친 칸들: 밖이면 null */
  const spans = (l: readonly number[], L: readonly number[]): ([number, number] | null)[] => l.slice(1).map((v, i) => ((c) => ((a, b) => (a < 0 || b >= L.length - 1 ? null : [a, b + 1]))(rank(L, c - h), rank(L, c + h)))((v + l[i]!) / 2));
  const [si, sj] = [spans(xs, X), spans(ys, Y)];
  for (let j = 0; j + 1 < ys.length; j++) {
    const v = sj[j];
    if (!v) continue;
    const cy = (ys[j]! + ys[j + 1]!) / 2;
    const row = all.filter(({ box, d }) => box[1] - d < cy && box[3] + d > cy);
    let from = -1;
    for (let i = 0; i < xs.length; i++) {
      const u = i + 1 < xs.length ? si[i] : null;
      let on = false;
      if (u) {
        const w = nx + 1;
        const bare = out[v[1] * w + u[1]]! - out[v[0] * w + u[1]]! - out[v[1] * w + u[0]]! + out[v[0] * w + u[0]]!;
        const cx = (xs[i]! + xs[i + 1]!) / 2;
        on = !bare && !row.some(({ box, d }) => box[0] - d < cx && box[2] + d > cx);
      }
      if (on && from < 0) from = i;
      if (!on && from >= 0) (rooms.push([xs[from]!, ys[j]!, xs[i]!, ys[j + 1]!]), (from = -1));
    }
  }
  return rooms;
}

/** 높이 a에서 b까지, 사이에 좁게 남아 함께 파는 흙의 부피. layers는 저마다의 켜가 없는 밑면의 것. 셈하지 못하면 null */
export function* ridgesIn(beds: readonly DigBed[], layers: readonly DigLayer[], work: number, neck: number, a: number, b: number, cap?: Cap): Paced<number | null> {
  const live = beds.filter((bed) => bed.floor < b);
  if (!live.length || (live.length < 2 && shapeOf(live[0]!.loops, live[0]!.side).own)) return 0;
  // 가장 긴 변의 쪽으로 돌려 본다: 돌려 놓은 건물도 변이 축과 나란해진다
  const long = live.flatMap((bed) => bed.loops.flatMap((l) => edgesIn(l))).reduce<Edge | null>((m, e) => (m && m.l >= e.l * (1 - 1e-6) ? m : e), null)!;
  const [ux, uy] = Math.min(Math.abs(long.n[0]), Math.abs(long.n[1])) < 1e-9 ? [1, 0] : [0 - long.n[1], long.n[0]];
  const go = (l: readonly number[]): number[] => (uy ? l.map((v, i) => (i % 2 ? v * ux - l[i - 1]! * uy : v * ux + l[i + 1]! * uy)) : [...l]);
  const home = (l: readonly number[]): number[] => (uy ? l.map((v, i) => (i % 2 ? l[i - 1]! * uy + v * ux : v * ux - l[i + 1]! * uy)) : [...l]);
  const turned = (v: P2): P2 => go(v) as unknown as P2;
  const sided = ({ a: p, b: q, n, ma, mb }: Side): Side => ({ a: turned(p), b: turned(q), n: turned(n), ma: turned(ma), mb: turned(mb) });
  const all = live.map((bed): Near => {
    const own = { ...bed, loops: bed.loops.map(go), ...(bed.side ? { side: sided(bed.side) } : {}) };
    return { bed: own, layers: bed.layers ?? layers, shape: shapeOf(own.loops, own.side), blocks: blocksOf(own) };
  });
  const most = all.map((n) => (n.bed.work ?? work) + runIn(n.layers, n.bed.floor, b));
  const boxes = all.map(({ shape: { box, far } }, i): Box => ((d) => [box[0] - d, box[1] - d, box[2] + d, box[3] + d])(most[i]! * far));
  const [x0, y0, x1, y1] = boxes.reduce<Box>((m, o) => [Math.min(m[0], o[0]), Math.min(m[1], o[1]), Math.max(m[2], o[2]), Math.max(m[3], o[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const edges = live.reduce((n, bed) => n + bed.loops.reduce((m, l) => m + l.length / 2, 0), 0);
  const size = Math.max(4, 3 * Math.sqrt(((x1 - x0) * (y1 - y0)) / edges), 2 * neck);
  const [nx, ny] = [Math.ceil((x1 - x0) / size), Math.ceil((y1 - y0) / size)];
  const [w, h] = [(x1 - x0) / nx, (y1 - y0) / ny];
  // 넓혔다 줄이는 것이 닿는 데는 폭의 1.75배까지다(60°의 귀를 넓힌 것과 직각을 줄인 것)
  const far = 1.75 * neck + 0.05;
  let sum = 0;
  for (let n = 0; n < nx * ny; n++) {
    const tile: Box = [x0 + w * (n % nx), y0 + h * Math.floor(n / nx), x0 + w * ((n % nx) + 1), y0 + h * (Math.floor(n / nx) + 1)];
    const near = all.flatMap((o, i) => (meet(boxes[i]!, tile, far) ? [{ o, i }] : []));
    if (!near.length || (near.length < 2 && near[0]!.o.shape.own)) continue;
    yield;
    const own: Near[] = [];
    for (const { o, i } of near) {
      // 온 건물을 도는 줄기초는 이 칸에 닿을 수 있는 데까지만
      const room = most[i]! * o.shape.far * 2 + far + 1;
      const box: Box = [tile[0] - room, tile[1] - room, tile[2] + room, tile[3] + room];
      if (o.blocks) {
        const blocks = o.blocks.filter((q) => meet(q, box));
        if (blocks.length) own.push({ ...o, blocks });
        continue;
      }
      if (o.shape.own || Math.max(boxes[i]![2] - boxes[i]![0], boxes[i]![3] - boxes[i]![1]) < 2 * (Math.max(w, h) + 2 * room)) {
        own.push(o);
        continue;
      }
      const part = yield* outlineOf([o.bed.loops.flatMap((l) => segsOf(l)), boxSegs(box)], (has) => has(0) && has(1));
      if (!part) return null;
      for (const p of patchesOf(loopsIn(part))) own.push({ bed: { ...o.bed, loops: p.loops }, layers: o.layers, shape: shapeOf(p.loops), blocks: null });
    }
    const got = yield* tiled(own, work, neck, tile, a, b, cap, home);
    if (got === null) return null;
    sum += got;
  }
  return sum;
}
/** 칸 하나에서 함께 파는 흙 */
function* tiled(own: readonly Near[], work: number, neck: number, tile: Box, a: number, b: number, cap: Cap | undefined, home: (l: readonly number[]) => number[]): Paced<number | null> {
  const frame = boxSegs(tile);
  const square = own.every((o) => o.blocks);
  const wide = (o: Near, z: number): number => (o.bed.work ?? work) + runIn(o.layers, o.bed.floor, z);
  const reach = (o: Near, z: number): Box => (({ box, far }, d) => [box[0] - d * far, box[1] - d * far, box[2] + d * far, box[3] + d * far] as const)(o.shape, wide(o, z));
  const round = home([tile[0], tile[1], tile[2], tile[1], tile[2], tile[3], tile[0], tile[3]]);
  const near = cap?.land.near(boxOf(round));
  // 칸 속의 땅의 가장 낮은 데와 높은 데: 그 사이에서만 넓이가 땅을 따라 준다
  const ends = near?.ends([round]);
  const land = cap && near && { land: near, drop: cap.drop, low: (ends?.low[2] ?? Infinity) - cap.drop, high: (ends?.high[2] ?? -Infinity) - cap.drop };
  const area = function* (z: number): Paced<number | null> {
    const on = own.filter((o) => o.bed.floor <= z);
    if (land && land.high <= z) return 0;
    // 사이가 이 칸에 걸친 짝이 없으면 잴 것이 없다: 볼록한 것 하나는 저 혼자 사이를 두지 않는다
    if (on.every((o) => o.shape.own)) {
      const boxes = on.map((o) => reach(o, z));
      if (!boxes.some((x, i) => boxes.some((y, j) => j < i && meet(x, y, neck) && meet([Math.max(x[0], y[0]), Math.max(x[1], y[1]), Math.min(x[2], y[2]), Math.min(x[3], y[3])], tile, neck)))) return 0;
    }
    if (square) {
      const rooms = between(on.flatMap((o) => ((d) => o.blocks!.map((box) => ({ box, d })))(wide(o, z))), tile, neck);
      return land ? land.land.areaOver(rooms.map(([p, q, r, s]) => home([p, q, r, q, r, s, p, s])), z + land.drop) : rooms.reduce((s, r) => s + (r[2] - r[0]) * (r[3] - r[1]), 0);
    }
    const parts = (more: number): Segs => on.reduce<Segs>((l, o) => spread(o.bed, wide(o, z) + more, l), []);
    const grown = yield* outlineOf([parts(neck / 2)], (has) => has(0));
    // 반씩 넓혀 합쳐진 것을 다시 반씩 줄여, 저마다의 구덩이 밖에 남은 것
    const left = grown && (yield* outlineOf([new Mass(grown), new Mass(rimsOf(loopsIn(grown), neck / 2)), new Mass(parts(0)), frame], (has) => has(3) && has(0) && !has(1) && !has(2)));
    return left && (land ? land.land.areaOver(loopsIn(left).map(home), z + land.drop) : areaOf(left));
  };
  // 새 바닥이 드는 높이는 그때 벌써 이웃과 가까운 것만 본다
  const beside = (o: Near): boolean => !o.shape.own || ((x) => own.some((q) => q !== o && q.bed.floor <= o.bed.floor && meet(x, reach(q, o.bed.floor), neck)))(reach(o, o.bed.floor));
  const jumps = [...leaps(own, wide, tile, neck, a, b), ...own.filter((o) => o.bed.floor > a + 1e-6 && o.bed.floor < b - 1e-6 && beside(o)).map((o) => o.bed.floor), ...(land ? [land.low, land.high].filter((z) => z > a && z < b) : [])].sort((p, q) => p - q);
  const stops = [...jumps.reduce<number[]>((l, z) => (z - l.at(-1)! < LEAST ? l : [...l, z]), [a]), b];
  let sum = 0;
  for (let k = 1; k < stops.length; k++) {
    // 비스듬히 마주 본 사이는 높이 neck ÷ (2 × 비탈) 안에 생겼다 없어진다: 그 안에 둘은 재게 나눈다
    const [x, y] = [stops[k - 1]!, stops[k]!];
    const run = own.reduce((m, o) => Math.max(m, runIn(o.layers, x, y)), 0);
    const parts = Math.max(1, Math.ceil((run / neck) * 1.01));
    for (let i = 0; i < parts; i++) {
      const got = yield* stacked(area, x + ((y - x) * i) / parts, x + ((y - x) * (i + 1)) / parts, 1e-4, ASIDE);
      if (got === null) return null;
      sum += got;
    }
  }
  return sum;
}
/** 칸의 곁에서 나란히 마주 보는 두 가의 사이가 꼭 neck이 되는 높이들(넓이가 뛴다)과, 서로 만나는 높이들(넓이가 꺾인다) */
function leaps(own: readonly Near[], wide: (o: Near, z: number) => number, tile: Box, neck: number, a: number, b: number): number[] {
  const out: number[] = [];
  const sides = own.flatMap((o) => {
    const most = wide(o, b);
    const span = Math.sqrt(o.shape.far * o.shape.far - 1) + 1e-6;
    return facesOf(o.bed).filter((e) => meet([Math.min(e.a[0], e.b[0]), Math.min(e.a[1], e.b[1]), Math.max(e.a[0], e.b[0]), Math.max(e.a[1], e.b[1])], tile, 2 * most + neck)).map((e) => ({ e, o, most, span }));
  });
  sides.forEach((s, n) => sides.slice(0, n).forEach((t) => {
    const [e, f] = [s.e, t.e];
    if (e.n[0] * f.n[0] + e.n[1] * f.n[1] > -0.9999995) return;
    const apart = (f.a[0] - e.a[0]) * e.n[0] + (f.a[1] - e.a[1]) * e.n[1];
    if (apart <= 0 || apart - neck > s.most + t.most) return;
    const along = (p: P2): number => (p[1] - e.a[1]) * e.n[0] - (p[0] - e.a[0]) * e.n[1];
    const [p, q] = [along(f.a), along(f.b)];
    for (const left of [apart - neck, apart]) {
      let [lo, hi] = [a, b];
      const shut = (z: number): boolean => wide(s.o, z) + wide(t.o, z) >= left;
      if (shut(lo) || !shut(hi)) continue;
      for (let k = 0; k < 40; k++) ((mid) => (shut(mid) ? (hi = mid) : (lo = mid)))((lo + hi) / 2);
      // 그 높이에서 마주 본 사이의 네모가 이 칸에 걸친 것만. 가는 넓어진 만큼 귀 쪽으로도 길어진다
      const [di, dj] = [wide(s.o, hi) * s.span, wide(t.o, hi) * t.span];
      const [from, to] = [Math.max(0 - di, Math.min(p, q) - dj), Math.min(e.l + di, Math.max(p, q) + dj)];
      if (to >= from && meet(boxOf([from, to].flatMap((u) => [0, apart].flatMap((v) => [e.a[0] - e.n[1] * u + e.n[0] * v, e.a[1] + e.n[0] * u + e.n[1] * v]))), tile)) out.push(hi);
    }
  }));
  return out;
}
