/**
 * 층 평면 DXF의 바깥벽 치수(72차, 순수 — DOM 없음): 건물을 두르는 벽이 향하는 쪽마다 바깥에 두 줄을 놓는다. 앱은 메뉴의 「DXF에 치수 넣기」를 켰을 때만 부른다(dxf.ts cutDxf).
 *
 * - 안쪽 줄은 벽의 귀 · 개구부의 두 옆 · 안벽의 두 면이 바깥벽과 만나는 자리 사이, 바깥 줄은 첫 자리에서 끝 자리까지. 자리가 둘뿐이면 한 줄이다.
 *   값은 모두 도면에 그린 단면선(절단 높이에서 자른 벽과 기둥)의 꼭짓점 사이를 그 벽을 따라 잰 것이다. 파일에 적힌 길이나 개구부의 크기는 읽지 않는다.
 *   그래서 절단 높이에 잘리지 않는 높은 창과 낮은 창은 도면의 벽에 틈이 없는 것처럼 치수에도 없다
 * - 어느 쪽이 바깥인지: 벽 · 기둥 · 창 · 문의 단면선과 개구부의 틈을 칸에 그려 밖에서부터 채운다(Ground). 채워지지 않고 이어진 덩어리가 건물 한 채이고, 채마다 따로 치수를 둔다.
 *   속에 빈칸이 1 m²도 없는 덩어리(홀로 선 벽, 한쪽이 트인 벽들)는 어느 쪽이 바깥인지 알 수 없어 놓지 않고 벽의 수를 센다. 칸은 고르는 데만 쓰고 자리와 값에는 쓰지 않는다
 * - 치수를 둘 면: 벽이 향하는 쪽 멀리서 곧게 보이는 것만이다(look). 안마당처럼 다른 벽에 가린 바깥벽의 자리를 그 앞의 줄에 섞으면 앞벽의 치수로 읽히므로 놓지 않고 센다.
 *   창이나 개구부로 들여다보이는 방 안의 벽은 그 앞이 방이라 보이는 것이 아니다. 창 · 문의 자리는 치수가 되지 않는다
 * - 굽은 벽은 화면에 그리는 다각형의 변이라 그 귀가 파일의 자리가 아니다. 굽은 면에는 놓지 않고 센다(bend)
 * - 짧은 구간(0.2 m 글자가 들어가지 않는 두께나 문설주)의 값은 줄에서 떼어 위에 적고 구간의 가운데에서 지시선을 긋는다(줄의 끝에서는 보조선 너머에 적는다 — 73차). 이어지면 층을 달리해 겹치지 않게 하고, 세 층으로 모자라면 그 줄의 글자를 함께 줄인다.
 * - 줄은 건물 밖 0.5 m에서 시작한다. 격자의 축 이름 · 격자 치수나 먼저 놓은 줄과 겹치면 그 바깥으로 밀고(그때 보조선은 줄 가까이에서만 긋는다), 이웃한 건물과 겹치면 놓지 않고 센다
 * - 결정(2026-12-25): 안벽은 가운데 선이 아니라 두 면을 적는다 — 도면에 그린 선에서 바로 잴 수 있는 자리다. 글자는 격자 치수처럼 파일의 길이 단위이고, 그물이 float32라 0.1 mm까지만 적는다(좌표가 큰 층은 1 mm)
 * - 일의 양: 채우기는 칸의 수(많아야 2,000 × 2,000), 틈 찾기는 벽마다 (끝의 수)², look은 방향마다 (변의 수) × (한 자리에서 앞뒤로 겹친 변의 수), 안벽 찾기는 방향마다 (벽 뒷면이 놓인 자리의 수) × (변의 수)다
 */
import type { ExpressId } from '../contracts';
import { inLoop, loopArea } from './beyond';
import { acrossOf, DIM, GAP, ROW, TICK } from './griddraw';
import type { CutOptions, PlanCut, PlanLine } from './plancut';
import { widthOf, type TextLine } from './roomtext';

/** 바깥벽 치수: 선과 값, 치수를 둔 쪽의 수 · 바깥벽인데 두지 못한 면의 수(형상이 닫히지 않은 벽까지) · 건물을 두르지 않는 벽의 수 */
export interface WallDims {
  layer: string;
  lines: PlanLine[];
  texts: TextLine[];
  sides: number;
  bare: number;
  loose: number;
}

const WALL = /^IfcWall/;
const COLUMN = /^IfcColumn/;
/** 벽 사이를 막는 것: 뒤를 가리기만 한다 */
const FILLER = /^Ifc(Window|Door|CurtainWall|Plate|Member)/;

/** 같은 자리로 보는 거리 · 벽끼리 덜 닿은 틈으로 보는 거리(m) */
const SAME = 1e-3;
const SLIT = 0.02;
/** 그물의 반올림(float32)으로 어긋난 꼭짓점 사이라 토막으로 보지 않는 폭(m) */
const TINY = 1e-5;
/** 치수를 두는 변의 가장 짧은 길이(m) */
const LEAST = 0.6;
/** 움푹 들어간 자리로 보는 넓이(m²) — 더 넓으면 방이나 안마당이다 */
const NOOK = 100;
/** 나란하다고 보는 각의 sin(0.1° — 10 m에서 길이의 차이 0.02 mm)과, 먼저 놓은 줄과 겹친다고 보는 각의 sin(2°) */
const PARALLEL = 0.00175;
const NEAR = 0.035;
/** 첫 줄이 건물에서 떨어진 거리(m)와 줄의 위로 값을 쌓는 층의 높이(글자 높이의 비), 층의 수가 이보다 많으면 글자를 줄인다 */
export const FIRST = 0.5;
const LANE = 1.4;
const LANES = 3;

type P2 = [number, number];
const dot = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[0] + a[1] * b[1];
const cross = (a: Readonly<P2>, b: Readonly<P2>): number => a[0] * b[1] - a[1] * b[0];

/** 단면선의 변 하나(m). 속이 왼쪽이고 n은 밖을 보는 단위 벡터 */
interface Edge {
  p: P2;
  q: P2;
  n: P2;
  len: number;
  id: ExpressId;
  /** 잘린 면의 번호 */
  part: number;
  wall: boolean;
  /** 굽은 면을 나눈 토막 */
  bent: boolean;
  /** 벽의 끝이나 개구부의 옆일 수 있는지: 두 귀가 모두 볼록하고 벽의 두께만큼 짧은(0.6 m까지) 변 */
  cap: boolean;
  /** 같은 고리의 앞뒤 변 */
  beside: Edge[];
}
type Seg = readonly [P2, P2];

/** 고리 하나의 변(i → i + 1)들과, 꼭짓점 i에서 꺾인 각(도 — 속이 볼록하면 +) */
interface Loop {
  pts: P2[];
  dir: P2[];
  len: number[];
  turn: number[];
}
function loopOf(p: readonly number[], hole: boolean): Loop {
  const pts = Array.from({ length: p.length / 2 }, (_, i): P2 => [p[i * 2]!, p[i * 2 + 1]!]);
  // 바깥 고리는 반시계, 구멍은 시계 방향으로(속이 왼쪽)
  if (loopArea(p) > 0 === hole) pts.reverse();
  const n = pts.length;
  const dir = pts.map((q, i): P2 => [pts[(i + 1) % n]![0] - q[0], pts[(i + 1) % n]![1] - q[1]]);
  return { pts, dir, len: dir.map((d) => Math.hypot(...d)), turn: dir.map((d, i) => (Math.atan2(cross(dir[(i + n - 1) % n]!, d), dot(dir[(i + n - 1) % n]!, d)) * 180) / Math.PI) };
}

/**
 * 벽 하나의 고리들에서 변마다 굽은 면을 나눈 토막인지. 그물은 원 한 바퀴를 12~64토막으로 나눈다(src/ifc/geom/util.ts arcSegments).
 * 30° 안으로 꺾인 꼭짓점이 같은 쪽으로 잇달거나, 앞뒤 변의 길이가 같거나, 한 벽에 같은 각으로 둘 넘게 있으면 나눈 자리다. 한 번만 꺾인 벽은 정말 꺾인 벽이다.
 * 얇은 벽이 두꺼운 벽과 비스듬히 만난 끝도 완만하게 꺾인다: 그 끝의 두 귀는 꺾인 각의 합이 180°다(두 면이 나란하다). 양 끝이 그러면 같은 각이 둘이지만 나눈 자리가 아니다
 */
function bend(loops: readonly Loop[]): boolean[][] {
  const slight = loops.map(({ turn }) => turn.map((t, i) => Math.abs(t) > 0.05 && Math.abs(t) < 30.5 && ![turn.length - 1, 1].some((d) => Math.abs(t + turn[(i + d) % turn.length]! - 180) < 0.5)));
  const all = loops.flatMap((l, k) => l.turn.filter((_, i) => slight[k]![i])).sort((a, b) => a - b);
  if (!all.length) return loops.map((l) => l.len.map(() => false));
  const twice = new Set(all.filter((t, i) => (i > 0 && t - all[i - 1]! < 0.05) || (i + 1 < all.length && all[i + 1]! - t < 0.05)));
  const round = loops.map(({ turn, len }, k) =>
    turn.map((t, i) => {
      if (!slight[k]![i]) return false;
      const n = len.length;
      const back = (i + n - 1) % n;
      return twice.has(t) || Math.abs(len[back]! - len[i]!) < 0.002 * len[i]! || [back, (i + 1) % n].some((j) => slight[k]![j] && turn[j]! > 0 === t > 0);
    }),
  );
  // 토막의 길이: 나눈 자리마다 짧은 쪽(원호에 이어진 곧은 변은 길다). 개구부에 잘린 토막은 짧으므로 두 배까지 토막으로 본다
  const most = loops.reduce((m, { len }, k) => len.reduce((x, l, i) => (round[k]![i] ? Math.max(x, Math.min(l, len[(i + len.length - 1) % len.length]!)) : x), m), 0);
  return loops.map(({ len }, k) => len.map((l, i) => l <= 2.1 * most && (round[k]![i]! || round[k]![(i + 1) % len.length]! || (most > 0 && l > LEAST))));
}

/** 요소 하나의 잘린 면들([바깥 고리, 구멍…], m)의 변들. from은 첫 면의 번호 */
function edgesOf(regions: readonly (readonly (readonly number[])[])[], id: ExpressId, from: number, wall: boolean): Edge[] {
  const loops = regions.flatMap((r, i) => r.map((p, k) => ({ part: from + i, ...loopOf(p, k > 0) })));
  const bent = bend(loops);
  return loops.flatMap(({ part, pts, dir, len, turn }, k) => {
    const n = pts.length;
    const square = (i: number): boolean => turn[i % n]! > 45 && turn[i % n]! < 135;
    const list = pts.flatMap((p, i): Edge[] =>
      len[i]! > 1e-6 ? [{ p, q: pts[(i + 1) % n]!, n: [dir[i]![1] / len[i]!, 0 - dir[i]![0] / len[i]!], len: len[i]!, id, part, wall, bent: bent[k]![i]!, cap: square(i) && square(i + 1) && len[i]! <= LEAST, beside: [] }] : [],
    );
    list.forEach((e, i) => e.beside.push(list[(i + list.length - 1) % list.length]!, list[(i + 1) % list.length]!));
    return list;
  });
}

/** 바깥과 건물을 가르는 칸(맨 위 주석) */
class Ground {
  private readonly cell: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly w: number;
  private readonly h: number;
  /** 0 빈칸 · 1 벽이나 막는 것 · 2 바깥 */
  private readonly at: Uint8Array;
  private readonly part: Int32Array;
  /** 덩어리마다 속의 빈칸 넓이(m²) */
  readonly rooms: number[] = [];
  constructor(segs: readonly Seg[], solid: readonly (readonly (readonly number[])[])[]) {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [p, q] of segs) for (const [x, y] of [p, q]) (box[0] = Math.min(box[0]!, x)), (box[1] = Math.min(box[1]!, y)), (box[2] = Math.max(box[2]!, x)), (box[3] = Math.max(box[3]!, y));
    const c = (this.cell = Math.max(0.05, Math.max(box[2]! - box[0]!, box[3]! - box[1]!) / 2000));
    [this.x0, this.y0] = [box[0]! - 2.5 * c, box[1]! - 2.5 * c];
    [this.w, this.h] = [Math.ceil((box[2]! - this.x0) / c) + 3, Math.ceil((box[3]! - this.y0) / c) + 3];
    this.at = new Uint8Array(this.w * this.h);
    for (const s of segs) this.mark(s);
    for (const region of solid) this.fill(region);
    this.flood();
    this.part = this.join();
  }
  /** 선분이 지나는 칸을 모두: 스치기만 한 칸을 빼면 비스듬한 벽에 바짝 붙어 지나는 눈길이 그 칸을 방으로 본다 */
  private mark([p, q]: Seg): void {
    const [x, y, X, Y] = [(p[0] - this.x0) / this.cell, (p[1] - this.y0) / this.cell, (q[0] - this.x0) / this.cell, (q[1] - this.y0) / this.cell];
    let [i, j] = [Math.floor(x), Math.floor(y)];
    const [di, dj] = [Math.sign(X - x), Math.sign(Y - y)];
    // 다음 세로줄과 가로줄을 넘는 자리(선분의 비)
    let u = di ? (i + (di > 0 ? 1 : 0) - x) / (X - x) : Infinity;
    let v = dj ? (j + (dj > 0 ? 1 : 0) - y) / (Y - y) : Infinity;
    for (let n = Math.abs(Math.floor(X) - i) + Math.abs(Math.floor(Y) - j); n >= 0; n--) {
      this.at[j * this.w + i] = 1;
      if (u < v) (i += di), (u += di / (X - x));
      else (j += dj), (v += dj / (Y - y));
    }
  }
  private spot(x: number, y: number): number {
    return Math.floor((y - this.y0) / this.cell) * this.w + Math.floor((x - this.x0) / this.cell);
  }
  /** 벽의 속(칸보다 두꺼운 벽의 속이 방으로 세어지지 않게) */
  private fill(region: readonly (readonly number[])[]): void {
    const ys = region[0]!.filter((_, i) => i % 2);
    const row = (y: number): number => (y - this.y0) / this.cell - 0.5;
    for (let r = Math.ceil(row(ys.reduce((a, b) => Math.min(a, b)))); r <= row(ys.reduce((a, b) => Math.max(a, b))); r++) {
      const y = this.y0 + (r + 0.5) * this.cell;
      const hits: number[] = [];
      for (const p of region)
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
          if (p[i + 1]! > y !== p[j + 1]! > y) hits.push((p[j]! + ((p[i]! - p[j]!) * (y - p[j + 1]!)) / (p[i + 1]! - p[j + 1]!) - this.x0) / this.cell - 0.5);
      hits.sort((a, b) => a - b);
      for (let i = 0; i + 1 < hits.length; i += 2) for (let x = Math.ceil(hits[i]!); x <= hits[i + 1]!; x++) this.at[r * this.w + x] = 1;
    }
  }
  private flood(): void {
    const { at, w } = this;
    const todo = [0];
    at[0] = 2;
    while (todo.length) {
      const i = todo.pop()!;
      const x = i % w;
      for (const [n, ok] of [[i - 1, x > 0], [i + 1, x < w - 1], [i - w, i >= w], [i + w, i + w < at.length]] as const)
        if (ok && !at[n]) (at[n] = 2), todo.push(n);
    }
  }
  /** 바깥이 아닌 칸들을 여덟 이웃으로 이은 덩어리의 번호(1부터) */
  private join(): Int32Array {
    const { at, w } = this;
    const part = new Int32Array(at.length);
    this.rooms.push(0);
    // 둘레의 칸은 모두 바깥이라 이웃이 배열 밖으로 나가지 않는다
    const around = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
    for (let s = 0; s < at.length; s++) {
      if (at[s] === 2 || part[s]) continue;
      const own = this.rooms.length;
      let empty = 0;
      const todo = [s];
      part[s] = own;
      while (todo.length) {
        const i = todo.pop()!;
        if (!at[i]) empty++;
        for (const d of around) if (at[i + d] !== 2 && !part[i + d]) (part[i + d] = own), todo.push(i + d);
      }
      this.rooms.push(empty * this.cell * this.cell);
    }
    return part;
  }
  /** 벽의 점이 든 덩어리 */
  body(p: Readonly<P2>): number {
    return this.part[this.spot(p[0], p[1])]!;
  }
  /** 벽면의 점 p의 바로 앞(n 쪽)이 바깥인지 */
  open(p: P2, n: P2): boolean {
    return this.at[this.ahead(p, n)] === 2;
  }
  /** 벽면의 점 p의 바로 앞(n 쪽) 칸 */
  ahead(p: Readonly<P2>, n: Readonly<P2>): number {
    return this.spot(p[0] + n[0] * 1.6 * this.cell, p[1] + n[1] * 1.6 * this.cell);
  }
  /** 칸 s에서 이어진 빈칸들. 바깥이거나, 이 건물의 빈칸의 절반이나 NOOK을 넘으면 null */
  nook(s: number): Set<number> | null {
    const { at, w } = this;
    if (at[s]) return null;
    const seen = new Set([s]);
    const most = Math.min(this.rooms[this.part[s]!]! / 2, NOOK) / this.cell / this.cell;
    for (const i of seen) {
      if (seen.size >= most) return null;
      for (const j of [i - 1, i + 1, i - w, i + w]) if (!at[j]) seen.add(j);
    }
    return seen;
  }
  /** 점 p에서 n 쪽으로 끝까지 가는 동안 이 건물(body)의 방을 지나지 않는지 */
  clear(p: P2, n: P2, body: number): boolean {
    for (let d = 1.6 * this.cell; ; d += 2 * this.cell) {
      const [x, y] = [Math.floor((p[0] + n[0] * d - this.x0) / this.cell), Math.floor((p[1] + n[1] * d - this.y0) / this.cell)];
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return true;
      const i = y * this.w + x;
      if (!this.at[i] && this.part[i] === body) return false;
    }
  }
}

/** 개구부의 틈: 마주 보는 두 벽 끝 사이. 두 옆선이 틈의 두 면이다 */
interface Gap {
  id: ExpressId;
  sides: [Seg, Seg];
  /** 두 벽 끝의 안쪽 귀 너머로 벽이 틈을 끼고 더 들어가는 쪽(그쪽을 보는 단위 벡터). 움푹 들어간 자리의 어귀일 수 있다 */
  deep: P2[];
}

/** 점이 어느 벽이나 기둥의 속에 있는지(잘린 면들을 2 m 칸에 나눠 담는다) */
function solidAt(regions: readonly (readonly (readonly number[])[])[]): (p: P2) => boolean {
  const cells = new Map<string, number[]>();
  const c = (v: number): number => Math.floor(v / 2);
  regions.forEach(([loop], i) => {
    const [x0, y0, x1, y1] = loop!.reduce((m, v, k) => ((m[k % 2] = Math.min(m[k % 2]!, v)), (m[2 + (k % 2)] = Math.max(m[2 + (k % 2)]!, v)), m), [Infinity, Infinity, -Infinity, -Infinity]) as [number, number, number, number];
    for (let x = c(x0); x <= c(x1); x++) for (let y = c(y0); y <= c(y1); y++) cells.get(`${x},${y}`)?.push(i) ?? cells.set(`${x},${y}`, [i]);
  });
  return ([x, y]) => (cells.get(`${c(x)},${c(y)}`) ?? []).some((i) => regions[i]!.reduce((on, loop) => on !== inLoop(loop, x, y), false));
}

/**
 * 벽의 끝(cap)마다 같은 벽에서 6 m 안에 마주 보는 끝을 찾는다. 두 끝의 한 면이나 가운데가 한 직선에 놓이고 사이가 비어 있어야 한다.
 * 창 사이의 짧은 벽은 앞면도 두 귀가 볼록해 안마당 건너와 마주 볼 수 있다: 두 끝이 모두 이웃한 면에서 더 가까운 짝을 찾았으면 틈이 아니다.
 * 서로 다른 두 벽 사이가 창 · 문도 없이 비어 있으면 틈이 아니라 바깥으로 본다: 움푹 들어간 현관 앞과 가를 수 없고, 보이는 벽의 치수는 어느 쪽이든 맞다
 */
function gapsOf(edges: readonly Edge[], solid: (p: P2) => boolean): Gap[] {
  const mid = (e: Edge): P2 => [(e.p[0] + e.q[0]) / 2, (e.p[1] + e.q[1]) / 2];
  const faces = (e: Edge, f: Edge): number => {
    const [a, b] = [mid(e), mid(f)];
    const v: P2 = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(e.n[0] - f.n[0], e.n[1] - f.n[1]);
    const m: P2 = [(e.n[0] - f.n[0]) / l, (e.n[1] - f.n[1]) / l];
    const off = (p: P2, q: P2): number => Math.abs(cross([q[0] - p[0], q[1] - p[1]], m));
    if (!(dot(e.n, f.n) < -0.9 && dot(v, m) > SLIT) || Math.min(off(a, b), off(e.p, f.q), off(e.q, f.p)) > 0.005) return Infinity;
    return Math.hypot(...v);
  };
  /** 두 끝 사이에 다른 벽이 있거나, 끝이 다른 벽에 묻혔는지 */
  const filled = (e: Edge, f: Edge, d: number): boolean => {
    const [a, b] = [mid(e), mid(f)];
    const n = Math.max(2, Math.ceil(d / 0.1));
    return Array.from({ length: n + 1 }, (_, i) => (SLIT / 2 + ((d - SLIT) * i) / n) / d).some((t) => solid([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
  };
  const own = new Map<ExpressId, Edge[]>();
  for (const e of edges) if (e.cap && e.wall) own.get(e.id)?.push(e) ?? own.set(e.id, [e]);
  const met = new Map<Edge, { f: Edge; d: number }>();
  for (const list of own.values())
    for (const e of list)
      for (const f of list) {
        const d = faces(e, f);
        if (d <= 6 && d < (met.get(e)?.d ?? Infinity) && !filled(e, f, d)) met.set(e, { f, d });
      }
  const out: Gap[] = [];
  const seen = new Set<Edge>();
  for (const [e, { f, d }] of met) {
    if (seen.has(f) || [e, f].every((x) => x.beside.some((y) => (met.get(y)?.d ?? Infinity) < d))) continue;
    seen.add(e);
    // e의 앞쪽(p) 이웃은 f의 뒤쪽(q) 이웃과 같은 쪽에 있다
    const on = (x: Edge, side: 0 | 1): boolean => dot(x.beside[side]!.beside[side]!.n, x.n) > 0.99;
    const deep = ([0, 1] as const).flatMap((s): P2[] => (on(e, s) && on(f, s ? 0 : 1) ? [[((s ? e.q[0] - e.p[0] : e.p[0] - e.q[0])) / e.len, ((s ? e.q[1] - e.p[1] : e.p[1] - e.q[1])) / e.len]] : []));
    out.push({ id: e.id, sides: [[e.p, f.q], [e.q, f.p]], deep });
  }
  return out;
}

/** 밖에서 본 한 토막 [a, b]: 보이는 변(가린 것이 있으면 null) */
interface Piece {
  a: number;
  b: number;
  e: Edge | null;
}

/** 치수 줄의 방향: n은 벽이 향하는 쪽, u는 줄을 읽는 쪽 */
export interface View {
  n: P2;
  u: P2;
}
/** 변이 (u, n) 좌표에서 지나는 직선 */
const height = (V: View, p: P2, q: P2, t: number): number => {
  const [a, b] = [dot(p, V.u), dot(q, V.u)];
  const [v, w] = [dot(p, V.n), dot(q, V.n)];
  return v + ((w - v) * (t - a)) / (b - a);
};

/** n 쪽 멀리서 곧게 본 것: 자리마다 가장 앞의 변. 그 앞에 방이 있거나 개구부의 뒤이면(들여다본 안쪽) null. 창 · 문(near)의 끝에서도 나눠 본다 */
function look(V: View, edges: readonly Edge[], gaps: readonly Gap[], near: readonly Seg[], clear: (p: P2) => boolean): Piece[] {
  type Item = { a: number; b: number; e: Edge };
  const items: Item[] = [];
  const ends: number[] = [];
  for (const e of edges) {
    const [a, b] = [dot(e.p, V.u), dot(e.q, V.u)];
    if (dot(e.n, V.n) > 1e-6 && Math.abs(a - b) > 1e-7) items.push({ a: Math.min(a, b), b: Math.max(a, b), e });
  }
  // 개구부의 틈: 벽의 뒷면보다 뒤에 있는 것은 방 안의 것이다(두 겹 벽의 안쪽 겹은 사이가 좁아 방으로 가려지지 않는다)
  const holes = gaps.flatMap(({ sides: [x, y] }) => {
    const [p, q] = dot(x[0], V.n) + dot(x[1], V.n) < dot(y[0], V.n) + dot(y[1], V.n) ? x : y;
    const [a, b] = [dot(p, V.u), dot(q, V.u)];
    return Math.abs(a - b) > SAME ? [{ a: Math.min(a, b), b: Math.max(a, b), p, q }] : [];
  });
  holes.sort((x, y) => x.a - y.a);
  for (const h of holes) ends.push(h.a, h.b);
  for (const s of near) for (const p of s) ends.push(dot(p, V.u));
  let open: typeof holes = [];
  let ahead = 0;
  items.sort((x, y) => x.a - y.a);
  const stops = [...new Set([...items.flatMap((i) => [i.a, i.b]), ...ends])].sort((x, y) => x - y);
  const out: Piece[] = [];
  const put = (a: number, b: number, top: Edge): void => {
    const t = (a + b) / 2;
    const w = height(V, top.p, top.q, t);
    const e = !open.some((h) => h.b > t && height(V, h.p, h.q, t) > w + SAME) && clear([V.u[0] * t + V.n[0] * w, V.u[1] * t + V.n[1] * w]) ? top : null;
    const last = out[out.length - 1];
    if (last && last.e === e && a - last.b <= 2 * TINY) last.b = b;
    else out.push({ a, b, e });
  };
  let live: Item[] = [];
  let next = 0;
  const top = (t: number): Edge => live.reduce((m, i) => { const w = height(V, i.e.p, i.e.q, t); return w > m.w ? { e: i.e, w } : m; }, { e: live[0]!.e, w: -Infinity }).e;
  const part = (a: number, b: number, deep: number): void => {
    const d = (b - a) * 1e-3;
    const [x, y] = [top(a + d), top(b - d)];
    if (x === y || deep > 6) return put(a, b, x);
    // 두 변이 도중에 엇갈린다
    const f = (t: number): number => height(V, x.p, x.q, t) - height(V, y.p, y.q, t);
    const [p, q] = [f(a), f(b)];
    const t = p === q ? a : a + ((b - a) * p) / (p - q);
    if (!(t > a + TINY && t < b - TINY)) return put(a, b, top((a + b) / 2));
    part(a, t, deep + 1);
    part(t, b, deep + 1);
  };
  for (let s = 0; s + 1 < stops.length; s++) {
    const [a, b] = [stops[s]!, stops[s + 1]!];
    live = live.filter((i) => i.b > a);
    while (next < items.length && items[next]!.a <= a) live.push(items[next++]!);
    open = open.filter((h) => h.b > a);
    while (ahead < holes.length && holes[ahead]!.a <= a) open.push(holes[ahead++]!);
    if (b - a > TINY && live.length) part(a, b, 0);
  }
  return out;
}

/** 곧게 보이는 벽면 하나: 줄 위의 두 자리와 그 깊이(n 쪽 좌표). ok는 그 끝이 벽의 귀인지(창틀 따위에 가려 끊긴 자리는 아니다) */
interface Run {
  a: number;
  b: number;
  wa: number;
  wb: number;
  okA: boolean;
  okB: boolean;
  /** 귀에서 치수선까지 보조선이 시작하는 깊이 */
  topA: number;
  topB: number;
  wall: boolean;
}

function runsOf(V: View, pieces: readonly Piece[]): Run[] {
  const runs: Run[] = [];
  let front = -Infinity;
  const flat = (e: Edge): boolean => !e.bent && Math.abs(cross(e.n, V.n)) <= PARALLEL;
  const end = (e: Edge, t: number, w: number, side: Piece | undefined): [ok: boolean, top: number] => {
    const beside = side?.e && Math.min(Math.abs(side.a - t), Math.abs(side.b - t)) <= 2 * TINY ? height(V, side.e.p, side.e.q, t) : -Infinity;
    const corner = [e.p, e.q].some((p) => Math.abs(dot(p, V.u) - t) <= 5 * TINY);
    return [corner || (beside > w && !side!.e!.bent), Math.max(w, beside)];
  };
  pieces.forEach(({ a, b, e }, i) => {
    if (!e || !flat(e)) {
      if (e) front = Math.max(front, height(V, e.p, e.q, (a + b) / 2));
      return;
    }
    const [wa, wb] = [height(V, e.p, e.q, a), height(V, e.p, e.q, b)];
    const [okA, topA] = end(e, a, wa, pieces[i - 1]);
    const [okB, topB] = end(e, b, wb, pieces[i + 1]);
    const last = runs[runs.length - 1];
    // 맞닿은 벽들의 한 면. 벽 사이의 덜 닿은 틈은 잇고, 그 사이로 내민 것이 있으면 잇지 않는다
    if (last && a - last.b <= SLIT && Math.abs(last.wb - wa) <= SAME && front <= wa + SAME) Object.assign(last, { b, wb, okB, topB, wall: last.wall || e.wall });
    else runs.push({ a, b, wa, wb, okA, okB, topA, topB, wall: e.wall });
    front = -Infinity;
  });
  return runs;
}

/** 바깥벽의 뒷면에 닿은 안벽들의 두 면이 줄 위에 놓이는 자리 */
function legsOf(V: View, runs: readonly Run[], edges: readonly Edge[], gaps: readonly Gap[]): { t: number; run: Run }[] {
  type Flat = { a: number; b: number; w: number; part: number };
  const flat = (p: P2, q: P2, part: number): Flat => {
    const [a, b] = [dot(p, V.u), dot(q, V.u)];
    return { a: Math.min(a, b), b: Math.max(a, b), w: (dot(p, V.n) + dot(q, V.n)) / 2, part };
  };
  const [backs, fronts]: [Flat[], Map<number, Flat[]>] = [[], new Map()];
  const walls = edges.filter((e) => e.wall);
  for (const e of walls) {
    if (Math.abs(cross(e.n, V.n)) > PARALLEL) continue;
    const f = flat(e.p, e.q, e.part);
    if (dot(e.n, V.n) < 0) backs.push(f);
    else fronts.get(e.part)?.push(f) ?? fronts.set(e.part, [f]);
  }
  // 개구부의 틈도 뒷면이 이어진 것으로 본다(창 바로 곁에 닿은 안벽)
  const holes = gaps.flatMap(({ sides }) => {
    const [x, y] = sides.map(([p, q]) => flat(p, q, -1)) as [Flat, Flat];
    return x.b - x.a > 1e-6 ? [x.w < y.w ? x : y] : [];
  });
  const over = (x: { a: number; b: number }, y: { a: number; b: number }): boolean => Math.min(x.b, y.b) - Math.max(x.a, y.a) > SAME;
  /** 깊이 w의 선이 지나는 벽의 속들 [왼쪽 변, 오른쪽 변] */
  const scan = (w: number): [Edge, Edge][] => {
    const hits = new Map<number, { t: number; e: Edge }[]>();
    for (const e of walls) {
      const [v0, v1] = [dot(e.p, V.n), dot(e.q, V.n)];
      if (v0 > w === v1 > w) continue;
      const t = dot(e.p, V.u) + ((dot(e.q, V.u) - dot(e.p, V.u)) * (w - v0)) / (v1 - v0);
      hits.get(e.part)?.push({ t, e }) ?? hits.set(e.part, [{ t, e }]);
    }
    const spans = [...hits.values()].flatMap((l) => l.sort((x, y) => x.t - y.t).flatMap((x, i) => (i % 2 ? [[l[i - 1]!, x] as const] : [])));
    spans.sort((x, y) => x[0].t - y[0].t);
    const out: { a: Edge; b: Edge; to: number }[] = [];
    for (const [x, y] of spans) {
      const last = out[out.length - 1];
      if (last && x.t <= last.to + SAME) {
        if (y.t > last.to) (last.to = y.t), (last.b = y.e);
      } else out.push({ a: x.e, b: y.e, to: y.t });
    }
    return out.map((s) => [s.a, s.b]);
  };
  const known = new Map<number, [number, number][]>();
  /** 깊이 w의 바로 안쪽에서 0.3 m 넘게 안으로 뻗은 벽들의 두 면 */
  const legs = (w: number): [number, number][] => {
    const key = Math.round(w / SAME);
    let list = known.get(key);
    if (list) return list;
    const deep = new Set(scan(w - 0.3).map(([a]) => a));
    const at = (e: Edge): number => {
      const [v0, v1] = [dot(e.p, V.n), dot(e.q, V.n)];
      return dot(e.p, V.u) + ((dot(e.q, V.u) - dot(e.p, V.u)) * (w - v0)) / (v1 - v0);
    };
    list = scan(w - 1.25 * SLIT).flatMap(([x, y]): [number, number][] => {
      if (!deep.has(x) || x.bent || y.bent) return [];
      const [a, b] = [at(x), at(y)];
      return b > a && b - a <= 1.2 ? [[a, b]] : [];
    });
    known.set(key, list);
    return list;
  };
  const meets = (l: readonly Flat[], w: number, t: number): boolean => l.some((f) => Math.abs(f.w - w) <= 2 * SAME && t >= f.a - SAME && t <= f.b + SAME);
  const out: { t: number; run: Run }[] = [];
  for (const run of runs) {
    if (!run.wall) continue;
    // 앞면에서 이어진 뒷면들: 벽을 여러 겹으로 따로 적은 파일은 겹 사이가 0.15 m 안이면 한 벽으로 본다
    const top = Math.min(run.wa, run.wb);
    const own: Flat[] = [{ a: run.a, b: run.b, w: top, part: -1 }];
    for (const b of backs.filter((x) => over(x, run) && x.w < top - SLIT && x.w > top - 1).sort((x, y) => y.w - x.w)) {
      const both = { a: Math.max(b.a, run.a), b: Math.min(b.b, run.b) };
      const face = (fronts.get(b.part) ?? []).reduce((m, f) => (f.w > b.w && f.w < m && over(f, both) ? f.w : m), Infinity);
      if (face < Infinity && own.some((o) => face >= o.w - 0.15 && over(o, both))) own.push(b);
    }
    own.shift();
    for (const w of new Set(own.map((o) => o.w)))
      for (const [a, b] of legs(w)) {
        // 양쪽에 모두 이 뒷면이 있어야 안벽이다(건물의 귀에서 꺾인 바깥벽은 한쪽에만 있다). 두 창 사이의 짧은 벽을 다 덮은 안벽이면 그 벽의 뒷면은 안벽의 속에 있다
        const [l, r] = [a - 0.01, b + 0.01].map((t) => (meets(own, w, t) ? 2 : meets(holes, w, t) ? 1 : 0)) as [number, number];
        if (l && r && (l + r > 2 || meets(own, w, (a + b) / 2))) for (const t of [a, b]) if (t > run.a + SAME && t < run.b - SAME) out.push({ t, run });
      }
  }
  return out;
}

/** 줄 하나의 값들: 가운데 자리, 글, 놓는 층(0 = 줄 바로 위)과 지시선에서 글이 놓이는 쪽 */
interface Label {
  text: string;
  mid: number;
  width: number;
  lane: number;
  side: -1 | 0 | 1;
}

/** 값들을 겹치지 않게 놓는다(맨 위 주석). size는 글자 높이(m) */
export function labelsOf(spans: readonly { a: number; b: number; text: string }[]): { size: number; lanes: number; labels: Label[] } {
  for (let size = DIM; ; size *= 0.8) {
    const labels = spans.map(({ a, b, text }): Label => ({ text, mid: (a + b) / 2, width: widthOf(text) * size, lane: 0, side: 0 }));
    const short = labels.filter((l, i) => l.width * 1.08 > spans[i]!.b - spans[i]!.a);
    // 떼어 적을 값들의 무리: 왼쪽 반은 지시선 왼쪽으로, 오른쪽 반은 오른쪽으로. 두 무리의 글이 부딪치면 한 무리로 합친다
    const groups: Label[][] = [];
    const half = (g: readonly Label[]): number => g.length >> 1;
    const right = (g: readonly Label[]): number => g.slice(half(g)).reduce((m, l) => Math.max(m, l.mid + l.width), -Infinity);
    const left = (g: readonly Label[]): number => g.slice(0, half(g)).reduce((m, l) => Math.min(m, l.mid - l.width), g[0]!.mid);
    for (const l of short) {
      let g = [l];
      while (groups.length && right(groups[groups.length - 1]!) + size > left(g)) g = [...groups.pop()!, ...g];
      groups.push(g);
    }
    // 바깥 것이 낮은 층에: 안쪽 것의 지시선이 바깥 것의 글을 지나지 않는다
    for (const g of groups) g.forEach((l, i) => Object.assign(l, i < half(g) ? { side: -1, lane: i + 1 } : { side: 1, lane: g.length - i }));
    const lanes = labels.reduce((m, l) => Math.max(m, l.lane), 0);
    if (lanes <= LANES || size < DIM * 0.3) return { size, lanes, labels };
  }
}

/** 줄 위의 자리 하나: 줄을 읽는 쪽의 좌표 t와, 보조선이 시작하는 깊이 w(m) */
export interface Mark {
  t: number;
  w: number;
}

/** 한쪽에 놓는 치수 줄들. foot · depth는 줄들이 차지하는 깊이(건물의 바깥 면에서), lo · hi는 줄 밖까지 나간 값의 끝 */
export interface Chains {
  lo: number;
  hi: number;
  foot: number;
  depth: number;
  /** base는 건물의 바깥 면. shy면 보조선을 줄 가까이에서만 긋는다(격자의 이름과 치수를 비켜 밀린 줄). 선과 글은 m로 넘긴다 */
  draw(base: number, shy: boolean, line: (...p: P2[]) => void, text: (l: TextLine) => void): void;
}

/** 이웃한 자리 사이의 줄과, 자리가 셋 이상이면 첫 자리에서 끝 자리까지의 줄(맨 위 주석). 단면의 층 사이 치수도 이것이다(levelmarks.ts) */
export function chainsOf({ n, u }: View, marks: readonly Mark[], say: (v: number) => string): Chains {
  const [from, to] = [marks[0]!.t, marks[marks.length - 1]!.t];
  const rows = [marks, ...(marks.length > 2 ? [[marks[0]!, marks[marks.length - 1]!]] : [])].map((row) => ({ row, ...labelsOf(row.slice(1).map((m, i) => ({ a: row[i]!.t, b: m.t, text: say(m.t - row[i]!.t) }))) }));
  const up: P2 = [0 - u[1], u[0]];
  const sense = dot(up, n) > 0 ? 1 : -1;
  // 줄마다 위(글이 놓이는 쪽)로 쓰는 높이
  const tall = rows.map((r) => DIM * 0.3 + r.size * (1 + LANE * r.lanes));
  const seat: number[] = [];
  rows.forEach((_, i) => seat.push(i ? seat[i - 1]! + Math.max(ROW, (sense > 0 ? tall[i - 1]! : tall[i]!) + GAP) : sense > 0 ? FIRST : Math.max(FIRST, tall[0]! + 2 * GAP)));
  const depth = seat[seat.length - 1]! + (sense > 0 ? tall[tall.length - 1]! : 0) + GAP;
  const point = (t: number, w: number): P2 => [u[0] * t + n[0] * w, u[1] * t + n[1] * w];
  /**
   * 떼어 적은 값들이 시작하는 자리: 구간의 가운데. 안쪽 줄의 끝에서는 바깥 줄까지 가는 보조선이 글을 지나지 않게 그 너머에서 시작한다.
   * 비스듬해진 지시선이 다른 글을 지나지 않게, 끝까지의 구간이 모두 떼어 적은 것일 때만 함께 옮긴다
   */
  const starts = rows.map(({ labels }, i): number[] => {
    const at = labels.map((l) => l.mid);
    for (const side of [-1, 1] as const) {
      const [end, list] = side < 0 ? [from, labels.map((_, j) => j)] : [to, labels.map((_, j) => labels.length - 1 - j)];
      let near = 0;
      while (near < list.length && labels[list[near]!]!.side === side) near++;
      const over = (l: Label): boolean => (l.mid + side * 1.2 * l.width - end) * side > 0;
      const last = list.slice(0, near).reduce((m, j, n) => (over(labels[j]!) ? n : m), -1);
      if (i + 1 < rows.length) for (const j of list.slice(0, last + 1)) at[j] = end;
    }
    return at;
  });
  // 줄의 끝에서 떼어 적은 값은 줄 밖까지 나간다
  const [lo, hi] = rows.flatMap((r, i) => r.labels.map((l, j) => ({ ...l, at: starts[i]![j]! }))).reduce(([a, b], l) => [Math.min(a, l.at - (l.side < 0 ? 1.2 * l.width : 0)), Math.max(b, l.at + (l.side > 0 ? 1.2 * l.width : 0))], [from, to] as [number, number]);
  const foot = seat[0]! - (sense < 0 ? tall[0]! : 0) - TICK;
  return {
    lo,
    hi,
    foot,
    depth,
    draw(base, shy, line, text) {
      // 아래쪽 · 오른쪽의 줄은 값이 건물 쪽에 있다: 떼어 적은 값이 있으면 보조선이 글을 지나지 않게 그 사이를 띄운다(73차)
      const broken = sense < 0 && rows[0]!.lanes > 0;
      for (const m of marks) {
        const [start, end] = [shy ? base + foot : m.w + GAP, base + seat[rows.length > 1 && (m === marks[0] || m === marks[marks.length - 1]) ? 1 : 0]! + GAP];
        if (broken && base + foot - start >= GAP) line(point(m.t, start), point(m.t, base + foot));
        line(point(m.t, broken ? base + seat[0]! - DIM * 0.2 : start), point(m.t, end));
      }
      const turn = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
      rows.forEach(({ row, size, labels }, i) => {
        const w = base + seat[i]!;
        line(point(from, w), point(to, w));
        for (const m of row) line(point(m.t - TICK, w - sense * TICK), point(m.t + TICK, w + sense * TICK));
        labels.forEach((l, j) => {
          const rise = DIM * 0.3 + l.lane * LANE * size;
          const head = starts[i]![j]!;
          const at = head + (l.side * (l.width + size * 0.2)) / 2;
          if (l.side) line(point(l.mid, w), point(head, w + sense * (rise - size * 0.15)), point(head + l.side * (l.width + size * 0.2), w + sense * (rise - size * 0.15)));
          const [x, y] = point(at, w + sense * (rise + size / 2));
          text({ text: l.text, x, y, height: size, width: l.width, ...(turn ? { turn } : {}) });
        });
      });
    },
  };
}

/** 도면의 네모(m): 네 꼭짓점 */
type Quad = P2[];
/** 두 네모가 떨어져 있는지(변마다 가르는 축을 본다) */
function apart(a: Quad, b: Quad): boolean {
  return [a, b].some((q) =>
    [0, 1].some((i) => {
      const [p, r] = [q[i]!, q[i + 1]!];
      const n: P2 = [r[1] - p[1], p[0] - r[0]];
      if (!n[0] && !n[1]) return false;
      const [x, y] = [a, b].map((s) => s.map((c) => dot(c, n))) as [number[], number[]];
      const low = (l: number[]): number => l.reduce((m, v) => Math.min(m, v));
      const high = (l: number[]): number => l.reduce((m, v) => Math.max(m, v));
      return high(x) <= low(y) || high(y) <= low(x);
    }),
  );
}

/** 층 평면(plan — 해치 영역과 단면선, 이미 놓은 격자와 문 열림)의 바깥벽 치수. 벽이 하나도 없으면 null. digits는 도면 좌표의 소수 자리(dxf.ts coordDecimals) */
export function wallDims(plan: Pick<PlanCut, 'elements' | 'fills' | 'swings' | 'grids'>, cut: Pick<CutOptions, 'shift' | 'toMetre'>, digits: number): WallDims | null {
  const k = cut.toMetre > 0 && Number.isFinite(cut.toMetre) ? cut.toMetre : 1;
  const solids = (plan.fills ?? []).filter((e) => WALL.test(e.layer) || COLUMN.test(e.layer));
  const first = solids.find((e) => WALL.test(e.layer));
  if (!first) return null;
  const [ox, oy] = [first.regions[0]![0]![0]!, first.regions[0]![0]![1]!];
  const metre = (p: readonly number[]): number[] => p.map((v, i) => (v - (i % 2 ? oy : ox)) * k);
  const pairs = (p: readonly number[]): P2[] => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2]!, p[i * 2 + 1]!]);
  const regions: number[][][] = [];
  const edges = solids.flatMap((e) => edgesOf(e.regions.map((r) => (regions.push(r.map(metre)), regions[regions.length - 1]!)), e.id, regions.length - e.regions.length, WALL.test(e.layer)));
  const solid = solidAt(regions);
  let gaps = gapsOf(edges, solid);
  // 창 · 문 · 커튼월과, 닫히지 않아 속을 모르는 벽의 선
  const filled = new Set(solids.map((e) => e.id));
  const open = new Set(plan.elements.filter((e) => WALL.test(e.layer) && e.lines.some((l) => !l.closed)).map((e) => e.id));
  const fillers = plan.elements.flatMap((e): Seg[] =>
    FILLER.test(e.layer) || WALL.test(e.layer) ? e.lines.filter((l) => FILLER.test(e.layer) || !l.closed || !filled.has(e.id)).flatMap((l) => { const p = pairs(metre(l.points)); return p.flatMap((q, i): Seg[] => (i ? [[p[i - 1]!, q]] : l.closed ? [[p[p.length - 1]!, q]] : [])); }) : [],
  );
  const shut = (list: readonly Gap[]): Ground => new Ground([...edges.map((e): Seg => [e.p, e.q]), ...fillers, ...list.flatMap((g) => g.sides)], regions);
  let ground = shut(gaps);
  // 움푹 들어간 자리의 어귀(73차): 밖에서 볼 때 벽이 틈을 끼고 더 들어가고, 창 · 문이 없고, 그 안이 건물의 작은 쪽이고 모두 그 벽으로 둘렸으면 개구부가 아니라 바깥이다(칸막이로 나눈 차고의 어귀는 개구부다)
  const nook = ({ id, sides: [[a, b], [c, d]], deep }: Gap): boolean =>
    !fillers.some(([p, q]) => [0.02, 0.25, 0.5, 0.75, 0.98].some((t) => inLoop([...a, ...b, ...d, ...c], p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))) &&
    deep.some((n) => {
      const mid = ([p, q]: Seg): P2 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const [far, near] = [mid([a, b]), mid([c, d])].sort((x, y) => dot(y, n) - dot(x, n)) as [P2, P2];
      const inside = ground.open(near, [0 - n[0], 0 - n[1]]) ? ground.nook(ground.ahead(far, n)) : null;
      return !!inside && !edges.some((e) => e.id !== id && inside.has(ground.ahead(mid([e.p, e.q]), e.n)));
    });
  const real = gaps.filter((g) => !g.deep.length || !nook(g));
  if (real.length < gaps.length) [gaps, ground] = [real, shut(real)];

  // 건물마다
  const bodies = new Map<number, Edge[]>();
  for (const e of edges) { const b = ground.body(e.p); bodies.get(b)?.push(e) ?? bodies.set(b, [e]); }
  const out: WallDims = { layer: 'IfcWall', lines: [], texts: [], sides: 0, bare: open.size, loose: 0 };
  /** 좌표의 반올림이 0.1 mm에 보일 만큼 장면의 원점에서 먼 층은 한 자리 덜 적는다 */
  const reach = edges.reduce((m, e) => Math.max(m, Math.abs(e.p[0] + ox * k - (cut.shift[0] ?? 0)), Math.abs(e.p[1] + oy * k - (cut.shift[1] ?? 0))), 0);
  const places = Math.max(0, digits - (reach * 2 ** -21 > 1e-4 ? 2 : 1));
  const say = (v: number): string => String(Number((v / k).toFixed(places)));
  const boxed = (l: TextLine): Quad => {
    const a = ((l.turn ?? 0) * Math.PI) / 180;
    const [c, s, w, h] = [Math.cos(a), Math.sin(a), l.width / 2 + DIM / 4 / k, l.height / 2 + DIM / 4 / k];
    return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [(l.x + x! * c - y! * s - ox) * k, (l.y + x! * s + y! * c - oy) * k]);
  };
  /** 비켜 갈 것: 격자의 축 이름과 치수, 먼저 놓은 줄 */
  const taken: Quad[] = (plan.grids ?? []).flatMap((g) => [...g.tags, ...(g.dims?.texts ?? [])].map(boxed));
  for (const l of (plan.grids ?? []).flatMap((g) => g.dims?.lines ?? [])) { const [p, q] = pairs(metre(l.points)) as [P2, P2]; taken.push([p, q, q, p]); }
  const marked = new Set(taken);
  // 홀로 선 벽은 비켜 가고, 이웃한 건물과 겹치면 놓지 않는다
  const quad = (e: Edge): Quad => [e.p, e.q, e.q, e.p];
  const lone = (e: Edge): boolean => ground.rooms[ground.body(e.p)]! < 1;
  for (const e of edges) if (lone(e)) taken.push(quad(e));
  const swung = (plan.swings ?? []).flatMap((s) => s.leaves.map((l) => pairs(metre([...l.tip]))[0]!));

  // 건물을 두르지 않는 벽(한 벽의 토막들이 흩어져 있어도 하나로 센다)
  const [firm, loose] = [false, true].map((x) => new Set(edges.filter((e) => e.wall && lone(e) === x).map((e) => e.id))) as [Set<ExpressId>, Set<ExpressId>];
  out.loose = [...loose].filter((id) => !firm.has(id)).length;
  for (const [body, own] of bodies) {
    if (ground.rooms[body]! < 1) continue;
    const walls = own.filter((e) => e.wall);
    const inside = (p: P2): boolean => ground.body(p) === body;
    const mine = gaps.filter((g) => inside(g.sides[0][0]));
    const near = fillers.filter((s) => inside(s[0]));
    /** 변의 한 자리가 바깥에 드러났는지. 바깥벽에 파고든 안벽의 끝은 바깥에 가까워도 벽면이 아니다 */
    const bare = (e: Edge, f = 0.5): boolean => {
      const p: P2 = [e.p[0] + (e.q[0] - e.p[0]) * f, e.p[1] + (e.q[1] - e.p[1]) * f];
      return ground.open(p, e.n) && !solid([p[0] + (e.n[0] * SLIT) / 4, p[1] + (e.n[1] * SLIT) / 4]);
    };
    const outer = walls.filter((e) => bare(e));
    out.bare += new Set(outer.filter((e) => e.bent).map((e) => e.id)).size;
    // 벽이 향하는 쪽들(긴 변부터)
    const ways: { n: P2; long: number; list: Edge[] }[] = [];
    for (const e of outer.filter((x) => !x.bent && x.len > SLIT).sort((x, y) => y.len - x.len)) {
      const way = ways.find((w) => dot(w.n, e.n) > 0 && Math.abs(cross(w.n, e.n)) <= PARALLEL);
      if (way) (way.long += e.len), way.list.push(e);
      else ways.push({ n: e.n.map((v, i) => (Math.abs(v) < 1e-5 ? 0 : Math.abs(e.n[1 - i]!) < 1e-5 ? Math.sign(v) : v)) as P2, long: e.len, list: [e] });
    }
    const done: P2[] = [];
    for (const { n, list } of ways.filter((w) => w.long >= LEAST).sort((x, y) => y.long - x.long)) {
      const V: View = { n, u: acrossOf(n) };
      const seen = new Map<Edge, number>();
      /** 치수를 두지 못한 면의 수: 한 직선에 놓인 벽면은 창으로 나뉘어도 하나이고, 바깥에 드러난 길이(0.1 m마다 봄 — 겹쳐 적은 벽은 한 번)의 반 넘게 보이면 둔 것이다 */
      const left = (): number => {
        const faces = new Map<number, { spots: Set<number>; shown: number }>();
        for (const e of list) {
          const key = Math.round(dot(e.p, n) / SAME);
          const f = faces.get(key) ?? { spots: new Set(), shown: 0 };
          faces.set(key, f);
          f.shown += seen.get(e) ?? 0;
          const [a, b] = [dot(e.p, V.u), dot(e.q, V.u)];
          for (let t = Math.ceil(Math.min(a, b) * 10); t <= Math.max(a, b) * 10; t++) if (bare(e, (t / 10 - a) / (b - a))) f.spots.add(t);
        }
        return [...faces.values()].filter((f) => f.spots.size / 10 >= LEAST && f.shown < f.spots.size / 20).length;
      };
      if (done.some((d) => dot(d, n) > 0 && Math.abs(cross(d, n)) < NEAR)) {
        out.bare += left();
        continue;
      }
      const pieces = look(V, own, mine, near, (p) => ground.clear(p, n, body));
      const runs = runsOf(V, pieces);
      const fail = (): void => (seen.clear(), void (out.bare += left()));
      if (runs.reduce((m, r) => m + (r.wall ? r.b - r.a : 0), 0) < LEAST) {
        fail();
        continue;
      }
      for (const p of pieces) if (p.e) seen.set(p.e, (seen.get(p.e) ?? 0) + p.b - p.a);
      // 자리: 1 mm 안이면 하나로 — 줄에 가까운 귀를 남긴다
      const found = [
        ...runs.flatMap((r) => [...(r.okA ? [{ t: r.a, w: r.topA }] : []), ...(r.okB ? [{ t: r.b, w: r.topB }] : [])]),
        ...legsOf(V, runs, own, mine).map(({ t, run }) => ({ t, w: run.wa })),
      ].sort((x, y) => x.t - y.t);
      const marks: Mark[] = [];
      for (const m of found) {
        const last = marks[marks.length - 1];
        if (!last || m.t - last.t > SAME) marks.push({ ...m });
        else if (m.w > last.w + SAME) Object.assign(last, m);
      }
      if (marks.length < 2) {
        fail();
        continue;
      }
      const [from, to] = [marks[0]!.t, marks[marks.length - 1]!.t];
      const chains = chainsOf(V, marks, say);
      const { lo, hi, foot, depth } = chains;
      const point = (t: number, w: number): P2 => [V.u[0] * t + n[0] * w, V.u[1] * t + n[1] * w];
      // 이 줄이 지나는 범위에서 가장 바깥에 있는 것(창틀과 바깥으로 여는 문까지)
      const spans = (p: P2, q: P2): boolean => Math.min(dot(p, V.u), dot(q, V.u)) < to + 0.2 && Math.max(dot(p, V.u), dot(q, V.u)) > from - 0.2;
      let base = marks.reduce((m, x) => Math.max(m, x.w), -Infinity);
      for (const [p, q] of [...own.map((e): Seg => [e.p, e.q]), ...near, ...swung.filter((s) => dot(s, V.u) > from && dot(s, V.u) < to && dot(s, n) < base + 2).map((s): Seg => [s, s])]) if (spans(p, q)) base = Math.max(base, dot(p, n), dot(q, n));
      const band = (): Quad => [point(lo - TICK, base + foot), point(hi + TICK, base + foot), point(hi + TICK, base + depth), point(lo - TICK, base + depth)];
      const others = edges.filter((e) => !inside(e.p) && !lone(e));
      let clear = true;
      // 격자를 비켜 밖으로 밀렸는지
      let shy = false;
      for (;;) {
        const q = band();
        if (others.some((e) => !apart(q, quad(e)))) {
          clear = false;
          break;
        }
        const hit = taken.filter((x) => !apart(q, x));
        if (!hit.length) break;
        shy ||= hit.some((x) => marked.has(x));
        base += 0.25;
      }
      if (!clear) {
        fail();
        continue;
      }
      out.bare += left();
      done.push(n);
      out.sides++;
      taken.push(band());
      chains.draw(
        base,
        shy,
        (...p) => void out.lines.push({ points: p.flatMap(([x, y]) => [x / k + ox, y / k + oy]), closed: false }),
        (l) => void out.texts.push({ ...l, x: l.x / k + ox, y: l.y / k + oy, height: l.height / k, width: l.width / k }),
      );
    }
  }
  return out;
}
