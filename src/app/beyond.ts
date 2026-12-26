/**
 * 절단 평면의 해치와 너머로 보이는 모서리(19차 — README 「아직 안 되는 것」 DXF 단면 해치·너머 모서리, 순수 — DOM·GL 없음).
 * 단면선은 plancut.ts, DXF 쓰기는 dxf.ts. 앱은 DXF를 저장할 때만 받는다(첫 화면 JS 밖).
 *
 * - 보는 틀 (u, v, d): 도면 축 두 장면 좌표와 깊이 d(절단 평면에서 남긴 쪽으로 잰 거리, m). 잘라 낸 쪽(plancut.ts cutSide)에서 남긴 쪽을 바라본다 —
 *   층 평면은 아래로, 축 단면·섹션 박스 면은 3D 보기에 남은 쪽으로. 섹션 박스는 상자 안(clip 사각형 · 깊이 depth까지)만.
 * - 해치 영역: 닫힌 입체의 단면 선분을 방향대로 이은 고리(traceLoops)를 바깥 고리와 그 안의 구멍으로 묶는다(groupLoops). 맞닿은 두 입체도 고리가 따로 나온다.
 *   감기가 한결같지 않은 그물(closed 아님)은 plancut joinSegments가 닫은 선만 쓴다. 열린 면(두께 없는 판)은 채울 속이 없다.
 * - 너머 모서리: 형상 워커가 만든 특징 모서리(그물의 edges — 3D 보기 모서리와 같은 선: 경계와 40° 넘게 꺾인 변)와, 그보다 완만하게 꺾인 변 가운데
 *   보는 방향에서 앞면과 뒷면이 갈리는 것(외형선 — 둥근 기둥·관의 옆 윤곽은 특징 모서리에 없다).
 * - 가려진 선 지우기: 모서리마다 앞을 가리는 삼각형(해치 영역을 채운 삼각형은 깊이 0)이 덮는 매개변수 구간을 구해 뺀다. 삼각형 안쪽(세 변)·삼각형 평면 뒤·
 *   삼각형이 절단 평면 너머인 자리는 모두 모서리의 매개변수 t에 일차식이라 구간 하나로 떨어진다 — 화소로 어림하지 않아 끊긴 자리가 실제 교점이다.
 *   투명한 재질(유리)도 뒤를 가린다(입면도·단면도 관례 — 창 너머를 그리지 않는다). 실·개구부(CutElement.empty)는 가리지 않는다.
 * - 겹친 선: 같은 자리에 놓인 모서리(맞닿은 벽·슬래브의 변, 단면선 위의 변)는 앞의 것 하나만 둔다(같은 깊이면 받은 차례, 단면선이 먼저).
 * - 빠르기: 삼각형·모서리를 크기에 맞는 눈금의 격자(Levels)에 가까운 차례로 넣고, 모서리마다 지나는 칸들의 목록을 앞에 있는 것부터 한데 훑어 다 가려지면 바로 그친다
 *   (건물 안쪽 모서리는 앞 벽 몇 장에서 끝난다). 이웃한 모서리는 대개 같은 면이 가리므로 직전에 가린 삼각형부터 본다. 크기로 자르지 않고(수 한도 없음),
 *   큰 모형에서 화면이 멈추지 않게 beyondSteps를 조금씩 돌릴 수 있다(dxf.ts cutDxf).
 * - 입면도(opts.facade)에서는 보이는 선을 윤곽과 그 밖으로 가른다(105차 — PlanLine.rim): 선에서 0.5 mm 옆으로 나란히 옮긴 선을 어느 삼각형도(깊이와 상관없이) 덮지 않는 구간이 윤곽이다. 건물 뒤가 트인 데는 안쪽의 구멍도 윤곽이다.
 *   일의 양: 보이는 선마다 그 칸의 삼각형의 수 × 2. 건물 속의 선은 대개 삼각형 하나가 다 덮어 바로 그친다
 * - 허용 오차 EPS 0.1 mm: 그보다 덜 뒤에 있는 선은 가려진 것으로 보지 않고(같은 면 위의 선), 그 안에 나란히 겹친 선은 한 선으로 본다.
 *   경계는 허용 오차만큼 넓혀 판단하되 끊는 자리는 넓히지 않은 교점이라 도면 좌표가 0.1 mm씩 어긋나지 않는다.
 */
import earcut from 'earcut';
import type { ExpressId } from '../contracts';
import { weldExact64 } from '../ifc/geom/mesh';
import {
  clipSegments,
  cutEdges,
  cutSide,
  DRAWING_AXES,
  drawingSign,
  growBounds,
  joinSegments,
  joinTol,
  mergeNodes,
  overlaps,
  simplify,
  straddles,
  toEnd,
  type CutElement,
  type CutMesh,
  type CutOptions,
  type Paced,
  type PlanCut,
  type PlanLine,
} from './plancut';

const EPS = 1e-4;
/** 윤곽인지 보려고 선에서 옆으로 비키는 거리(m) */
const ASIDE = 5e-4;
/** 특징 모서리가 되는 꺾임(40°)의 cos */
const CREASE = Math.cos((40 * Math.PI) / 180);

type Pt = [number, number];

/**
 * 방향이 있는 선분(x0, y0 → x1, y1 — cutMesh의 차례)을 고리로 잇는다: 갈래 마디에서는 입체 안쪽으로 가장 크게 꺾는 선분을 따라가(되돌아가는 것은 맨 끝)
 * 맞닿은 입체가 저마다 제 고리로 닫힌다. 안쪽이 왼쪽인지 오른쪽인지는 자르는 축에 따라 달라 선분 전체의 부호 있는 넓이로 정한다(+면 왼쪽).
 * 닫히지 않는 갈래는 버린다. 고리의 점(x, y 차례, 한 직선 위의 가운데 점은 뺌)들
 */
export function traceLoops(seg: readonly number[], tol: number): number[][] {
  const { xs, ys, node } = mergeNodes(tol);
  const from: number[] = [], to: number[] = [];
  const out: number[][] = [];
  let twice = 0;
  for (let i = 0; i + 3 < seg.length; i += 4) {
    twice += (seg[i]! - seg[0]!) * (seg[i + 3]! - seg[1]!) - (seg[i + 2]! - seg[0]!) * (seg[i + 1]! - seg[1]!);
    const p = node(seg[i]!, seg[i + 1]!), q = node(seg[i + 2]!, seg[i + 3]!);
    if (p === q) continue;
    (out[p] ??= []).push(from.length);
    from.push(p);
    to.push(q);
  }
  const inward = twice < 0 ? -1 : 1;
  const used = new Uint8Array(from.length);
  const loops: number[][] = [];
  for (let first = 0; first < from.length; first++) {
    if (used[first]) continue;
    const start = from[first]!;
    const seq: number[] = [];
    let s = first;
    for (;;) {
      used[s] = 1;
      seq.push(from[s]!);
      const at = to[s]!;
      if (at === start) break;
      const dx = xs[at]! - xs[from[s]!]!, dy = ys[at]! - ys[from[s]!]!;
      let best = -1, turn = -Infinity;
      for (const n of out[at] ?? []) {
        if (used[n]) continue;
        const ex = xs[to[n]!]! - xs[at]!, ey = ys[to[n]!]! - ys[at]!;
        // 안쪽으로 꺾을수록 크다(−π ~ π). 되돌아가는 것은 맨 끝
        const turned = dx * ey - dy * ex, along = dx * ex + dy * ey;
        let a = inward * Math.atan2(turned, along);
        // 맞닿은 면의 변은 서로 거꾸로 지나지만 점이 저마다 반올림돼 꼭 π로 꺾이지 않는다. 짧은 쪽의 끝이 긴 쪽의 직선에서 점 셋의 반올림만큼 안에 있으면 되돌아가는 것이다
        // (각으로만 보면 안쪽으로 조금 못 미친 π가 가장 크게 꺾는 것이 되어, 맞닿은 두 입체의 고리가 하나로 이어진다)
        if (along < 0 && Math.abs(turned) <= 4 * tol * Math.max(Math.hypot(dx, dy), Math.hypot(ex, ey))) a = -Math.PI;
        if (a > turn) [best, turn] = [n, a];
      }
      if (best < 0) {
        seq.length = 0;
        break;
      }
      s = best;
    }
    const line = seq.length > 2 ? simplify(seq.map((k): Pt => [xs[k]!, ys[k]!]), true, tol) : null;
    if (line?.closed) loops.push(line.points);
  }
  return loops;
}

/** 고리의 부호 있는 넓이(반시계 +) */
export function loopArea(p: readonly number[]): number {
  let s = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j]! * p[i + 1]! - p[i]! * p[j + 1]!;
  return s / 2;
}

/** 점이 고리 안인지(짝홀) */
export function inLoop(p: readonly number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const yi = p[i + 1]!, yj = p[j + 1]!;
    if (yi > y !== yj > y && x < ((p[j]! - p[i]!) * (y - yi)) / (yj - yi) + p[i]!) inside = !inside;
  }
  return inside;
}

/**
 * 고리들을 영역([바깥 고리, 구멍 고리…])으로 묶는다. 방향이 있는 고리(oriented)는 가장 넓은 고리와 같은 방향이 바깥, 반대 방향이 구멍이고,
 * 방향을 믿을 수 없는 고리는 다른 고리에 든 수가 홀수면 구멍이다. 구멍은 그것을 감싼 바깥 고리 가운데 가장 작은 것에 넣는다. 넓이 없는 고리는 뺀다
 */
export function groupLoops(loops: readonly number[][], oriented: boolean): number[][][] {
  const list = loops.map((p) => ({ p, a: loopArea(p) })).filter((l) => Math.abs(l.a) > EPS * EPS);
  if (!list.length) return [];
  list.sort((x, y) => Math.abs(y.a) - Math.abs(x.a));
  const sign = Math.sign(list[0]!.a);
  // 구멍의 첫 변 가운데에서 본다(꼭짓점은 바깥 고리와 만날 수 있다)
  const holds = (o: number[], p: number[]): boolean => inLoop(o, (p[0]! + p[2]!) / 2, (p[1]! + p[3]!) / 2);
  const regions: number[][][] = [];
  const outers: number[][] = [];
  list.forEach((l, i) => {
    const hole = oriented ? Math.sign(l.a) !== sign : list.slice(0, i).filter((o) => holds(o.p, l.p)).length % 2 === 1;
    if (hole) {
      // 넓은 차례라 뒤에서부터 찾으면 가장 작은 바깥 고리
      for (let k = outers.length - 1; k >= 0; k--) if (holds(outers[k]!, l.p)) return void regions[k]!.push(l.p);
      return;
    }
    outers.push(l.p);
    regions.push([l.p]);
  });
  return regions;
}

/** 고리를 사각형 r 안으로 자른다(섹션 박스 — 네 변을 차례로, 남는 점이 셋보다 적으면 빈 배열) */
function clipLoop(p: readonly number[], r: readonly number[]): number[] {
  let pts = [...p];
  for (let side = 0; side < 4 && pts.length; side++) {
    const c = side & 1, sg = side < 2 ? 1 : -1, lim = r[side]! * sg;
    const next: number[] = [];
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const a = pts[j + c]! * sg - lim, b = pts[i + c]! * sg - lim;
      if (a >= 0 !== b >= 0) {
        const t = a / (a - b);
        const q: Pt = [pts[j]! + (pts[i]! - pts[j]!) * t, pts[j + 1]! + (pts[i + 1]! - pts[j + 1]!) * t];
        q[c] = r[side]!;
        next.push(...q);
      }
      if (b >= 0) next.push(pts[i]!, pts[i + 1]!);
    }
    pts = next;
  }
  return pts.length >= 6 ? pts : [];
}

/** 그물 하나의 잘린 영역들(장면의 도면 축 좌표). raw는 cutEdges가 낸 선분이고, 섹션 박스면 상자의 사각형 안만 */
export function cutRegions(m: Pick<CutMesh, 'closed'>, raw: readonly number[], clip: CutOptions['clip']): number[][][] {
  const tol = joinTol(raw);
  const loops = m.closed ? traceLoops(raw, tol) : joinSegments(raw, tol).filter((l) => l.closed).map((l) => l.points);
  return groupLoops(loops, m.closed === true)
    .map((region) => (clip ? region.map((p) => clipLoop(p, clip)).filter((p, i) => p.length || !i) : region))
    .filter((cut) => cut[0]!.length);
}

/** 그물 정점을 보는 틀 (u, v, d)로 옮긴다 */
function project(m: CutMesh, P: ArrayLike<number>, axis: number, ua: number, va: number, z: number, side: number): Float64Array {
  const M = m.matrix;
  const o = m.origin;
  const ox = o?.[0] ?? 0, oy = o?.[1] ?? 0, oz = o?.[2] ?? 0;
  const out = new Float64Array(P.length);
  const rows = [ua, va, axis].map((i) => (M ? [M[i]!, M[4 + i]!, M[8 + i]!, M[12 + i]!] : [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, 0]));
  for (let i = 0; i + 2 < P.length; i += 3) {
    const x = P[i]! + ox, y = P[i + 1]! + oy, w = P[i + 2]! + oz;
    for (let k = 0; k < 3; k++) {
      const r = rows[k]!;
      const v = r[0]! * x + r[1]! * y + r[2]! * w + r[3]!;
      out[i + k] = k === 2 ? side * (z - v) : v;
    }
  }
  return out;
}

/** 좌우가 뒤집힌 자리인지(삼각형이 도는 쪽이 바뀐다) */
const mirrored = (M: ArrayLike<number>): boolean => M[0]! * (M[5]! * M[10]! - M[6]! * M[9]!) - M[4]! * (M[1]! * M[10]! - M[2]! * M[9]!) + M[8]! * (M[1]! * M[6]! - M[2]! * M[5]!) < 0;

/**
 * 완만하게 꺾인 변 [정점 a, 정점 b, 삼각형 s의 세 정점, 삼각형 t의 세 정점](정점 번호 × 3): 두 삼각형이 한 평면이 아니고 꺾임이 특징 모서리(40°를 넘음 —
 * src/ifc/geom/pack.ts featureEdges)에 못 미치는 변. 둥근 기둥·관의 옆면이 그렇다
 */
function gentleEdges(m: CutMesh): number[] {
  const P = m.positions, I = m.indices;
  const count = Math.floor((I ? I.length : P.length / 3) / 3);
  const { ids } = weldExact64(P);
  const N = new Float64Array(count * 3);
  const first = new Map<number, number>();
  const out: number[] = [];
  const at = (t: number, k: number): number => (I ? I[t * 3 + k]! : t * 3 + k);
  for (let t = 0; t < count; t++) {
    const a = at(t, 0) * 3, b = at(t, 1) * 3, c = at(t, 2) * 3;
    const px = P[b]! - P[a]!, py = P[b + 1]! - P[a + 1]!, pz = P[b + 2]! - P[a + 2]!;
    const qx = P[c]! - P[a]!, qy = P[c + 1]! - P[a + 1]!, qz = P[c + 2]! - P[a + 2]!;
    const x = py * qz - pz * qy, y = pz * qx - px * qz, z = px * qy - py * qx;
    const l = Math.hypot(x, y, z);
    if (!(l > 0)) continue;
    N[t * 3] = x / l;
    N[t * 3 + 1] = y / l;
    N[t * 3 + 2] = z / l;
    for (let e = 0; e < 3; e++) {
      const v = at(t, e), w = at(t, (e + 1) % 3);
      const key = Math.min(ids[v]!, ids[w]!) * 2 ** 26 + Math.max(ids[v]!, ids[w]!);
      const s = first.get(key);
      if (s === undefined) {
        first.set(key, t);
        continue;
      }
      const turn = N[s * 3]! * N[t * 3]! + N[s * 3 + 1]! * N[t * 3 + 1]! + N[s * 3 + 2]! * N[t * 3 + 2]!;
      if (turn < 1 - 1e-6 && turn >= CREASE) out.push(v * 3, w * 3, at(s, 0) * 3, at(s, 1) * 3, at(s, 2) * 3, a, b, c);
    }
  }
  return out;
}

/**
 * 크기마다 눈금이 다른 격자: 물건(상자)을 열여섯 칸까지만 덮는 층 가운데 가장 촘촘한 층에 넣는다(길고 가는 관·보의 삼각형이 성긴 칸에 몰리지 않게).
 * 찾을 때는 층마다 선분이 지나는 칸을 본다.
 * 층은 물건 수에 맞춘다(가장 촘촘한 칸이 물건 수의 1/16쯤 — 더 잘면 긴 모서리가 빈 칸만 많이 지난다). 넣은 차례가 칸 안의 차례다.
 * 칸은 네모(긴 변의 2^층 등분)이고 짧은 변에는 그 칸이 덮을 만큼만 둔다: 길쭉한 층에서도 칸의 수가 물건의 수를 따라간다(79차 — 전에는 두 변에 같은 수를 두어 길이 800 m인 층에서 거의 모든 칸이 비고 한 칸에 몰렸다)
 */
export class Levels {
  private readonly cells: (number[] | undefined)[][] = [];
  private readonly deepest: number;
  /** 긴 변의 길이와, 그것에 견준 두 변의 비 */
  private readonly size: number;
  private readonly part: readonly [number, number];
  constructor(
    private readonly x0: number,
    private readonly y0: number,
    w: number,
    h: number,
    count: number,
  ) {
    this.size = Math.max(w, h);
    this.part = [w / this.size, h / this.size];
    const most = Math.log2((count + 1) / 16);
    this.deepest = Math.max(2, Math.min(12, Math.round(Math.min(most, (most - Math.log2(Math.min(w, h) / this.size)) / 2))));
  }
  /** 그 층에서 변 k(0 가로 · 1 세로)의 칸 수 */
  private count(k: 0 | 1, level: number): number {
    return Math.max(1, Math.ceil(2 ** level * this.part[k] - 1e-9));
  }
  add(id: number, x0: number, y0: number, x1: number, y1: number): void {
    let level = this.deepest;
    for (; level > 0; level--) {
      const s = this.size / 2 ** level;
      if ((Math.ceil((x1 - x0) / s) + 1) * (Math.ceil((y1 - y0) / s) + 1) <= 16) break;
    }
    const [cols, rows] = [this.count(0, level), this.count(1, level)];
    const cells = (this.cells[level] ??= new Array<number[] | undefined>(cols * rows));
    const x = this.at(x0 - EPS - this.x0, level, cols), X = this.at(x1 + EPS - this.x0, level, cols);
    const y = this.at(y0 - EPS - this.y0, level, rows), Y = this.at(y1 + EPS - this.y0, level, rows);
    for (let ix = x; ix <= X; ix++) for (let iy = y; iy <= Y; iy++) (cells[ix * rows + iy] ??= []).push(id);
  }
  private at(v: number, level: number, count: number): number {
    return Math.max(0, Math.min(count - 1, Math.floor((v / this.size) * 2 ** level)));
  }
  /** 선분이 지나는 칸(EPS만큼 넓혀)의 물건 모음들. 같은 물건이 여러 모음에 있을 수 있다 */
  along(x0: number, y0: number, x1: number, y1: number, out: (readonly number[])[]): void {
    if (x1 < x0) [x0, y0, x1, y1] = [x1, y1, x0, y0];
    for (let level = 0; level < this.cells.length; level++) {
      const cells = this.cells[level];
      if (!cells) continue;
      const s = this.size / 2 ** level;
      const [cols, rows] = [this.count(0, level), this.count(1, level)];
      const from = this.at(x0 - EPS - this.x0, level, cols), to = this.at(x1 + EPS - this.x0, level, cols);
      for (let ix = from; ix <= to; ix++) {
        // 이 세로줄 안에서 선분의 y 범위(거의 세로인 선분은 통째로 — 칸 경계에 걸쳐 두 줄을 볼 때 기울기가 0으로 나뉘지 않게)
        let ya = y0, yb = y1;
        if (from !== to && x1 - x0 > EPS) {
          const k = (y1 - y0) / (x1 - x0);
          ya = y0 + (Math.max(x0, Math.min(x1, this.x0 + ix * s - EPS)) - x0) * k;
          yb = y0 + (Math.max(x0, Math.min(x1, this.x0 + (ix + 1) * s + EPS)) - x0) * k;
        }
        const lo = this.at(Math.min(ya, yb) - EPS - this.y0, level, rows), hi = this.at(Math.max(ya, yb) + EPS - this.y0, level, rows);
        for (let iy = lo; iy <= hi; iy++) {
          const list = cells[ix * rows + iy];
          if (list) out.push(list);
        }
      }
    }
  }
}

/** 작은 번호부터 놓인 모음들을 한데 작은 번호부터 훑는다(같은 번호는 한 번). visit가 참을 돌려주면 그친다 */
function ascending(lists: readonly (readonly number[])[], visit: (id: number) => boolean): void {
  // 이진 더미: 모음마다 다음에 볼 자리
  const heap = lists.map((_, i) => i);
  const pos = new Array<number>(lists.length).fill(0);
  const head = (h: number): number => lists[heap[h]!]![pos[heap[h]!]!]!;
  const sink = (h: number): void => {
    for (;;) {
      let least = h;
      for (let c = h * 2 + 1; c <= h * 2 + 2; c++) if (c < heap.length && head(c) < head(least)) least = c;
      if (least === h) return;
      [heap[h], heap[least]] = [heap[least]!, heap[h]!];
      h = least;
    }
  };
  for (let h = heap.length >> 1; h >= 0; h--) if (h < heap.length) sink(h);
  let last = -1;
  while (heap.length) {
    const id = head(0), l = heap[0]!;
    if (id !== last && visit(id)) return;
    last = id;
    if (++pos[l]! >= lists[l]!.length) {
      const end = heap.pop()!;
      if (!heap.length) return;
      if (end !== l) heap[0] = end;
    }
    sink(0);
  }
}

/** 가리는 삼각형 하나의 칸 수: u0 v0 u1 v1 u2 v2(반시계) · 평면 단위 법선 nu nv nd(nd > 0) · w · 가장 가까운 깊이 */
const TRI = 11;
/** 모서리 하나의 칸 수: u0 v0 d0 u1 v1 d1 */
const SEG = 6;

type Beyond = Required<Pick<PlanCut, 'fills' | 'beyond'>>;

/** 요소의 면이 어디에서 보이는지 물을 점들(85차 입면도의 창호 번호): 요소마다의 열쇠(key — 부품도 제 것으로), 점마다 물을 열쇠와 장면의 도면 축 좌표 */
export interface Probes {
  key: (id: ExpressId) => number | undefined;
  /** key, u, v 차례 */
  at: readonly number[];
}
/** 점마다: 그 자리에 제 면이 없음 · 다른 것에 가려짐 · 보임 */
export const [NOWHERE, COVERED, IN_SIGHT] = [0, 1, 2] as const;

/** beyondSteps를 끝까지 한 번에 */
export function lookBeyond(elements: readonly CutElement[], opts: CutOptions): Beyond {
  return toEnd(beyondSteps(elements, opts));
}

/**
 * 보이는 요소의 해치 영역과 너머 모서리(PlanCut의 fills·beyond — 도면 좌표). opts는 cutPlan에 준 것 그대로.
 * 요소마다 모서리를 잇는다(차례는 받은 요소 차례). 요소·모서리 묶음마다 쉴 자리를 내어(yield) 부르는 쪽이 나눠 돌릴 수 있다.
 * only를 주면 그 요소들만 너머 모서리를 그리고 가린다(20차 층 평면 절단 높이 위의 보·지붕 — 다른 요소는 잘린 면과 단면선만 가린다).
 * probes(85차)를 주면 그 점들에서 저마다의 면이 보이는지도 답한다(sights). 일의 양: 점마다 그 칸의 삼각형의 수
 * veil(21차)은 only에 더해 뒤를 가리기만 하는 요소들(모서리는 그리지 않고 겹친 선을 고를 때도 빼 둔다 — 층 사이의 바닥 슬래브)
 */
export function* beyondSteps(elements: readonly CutElement[], opts: CutOptions, only?: ReadonlySet<ExpressId>, veil?: ReadonlySet<ExpressId>, probes?: Probes): Paced<Beyond & { sights?: Uint8Array }> {
  const axis = opts.axis ?? 2;
  const side = cutSide(opts);
  const [ua, va] = DRAWING_AXES[axis]!;
  const { z, clip } = opts;
  const far = opts.depth ?? Infinity;
  const k = opts.toMetre > 0 && Number.isFinite(opts.toMetre) ? opts.toMetre : 1;
  const ku = k * drawingSign(opts);
  const su = opts.shift[ua] ?? 0, sv = opts.shift[va] ?? 0;
  /** 장면 도면 축 좌표(u, v 차례) → 도면 좌표 */
  const drawn = (p: readonly number[]): number[] => p.map((x, i) => (i % 2 ? (x + sv) / k : (x + su) / ku));

  const fills: Required<PlanCut>['fills'] = [];
  const tris: number[] = [];
  /** 삼각형의 요소의 열쇠(probes를 줄 때만) */
  const whose: (number | undefined)[] = [];
  let whom: number | undefined;
  const segs: number[] = [];
  /** 모서리의 요소(−1 = 단면선 — 겹친 모서리를 빼기만 한다) */
  const owner: number[] = [];
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];

  const addTri = (V: ArrayLike<number>, a: number, b: number, c: number): void => {
    const near = Math.min(V[a + 2]!, V[b + 2]!, V[c + 2]!);
    if (!(Math.max(V[a + 2]!, V[b + 2]!, V[c + 2]!) >= -EPS) || near > far) return;
    const u0 = V[a]!, v0 = V[a + 1]!, d0 = V[a + 2]!;
    const p = V[b]! - u0, q = V[b + 1]! - v0, r = V[b + 2]! - d0;
    const s = V[c]! - u0, t = V[c + 1]! - v0, e = V[c + 2]! - d0;
    let nu = q * e - r * t, nv = r * s - p * e, nd = p * t - q * s;
    // 옆에서 본 면(투영한 너비가 허용 오차 안)은 아무것도 가리지 않는다
    if (!(Math.abs(nd) > EPS * Math.max(Math.hypot(p, q), Math.hypot(s, t), Math.hypot(p - s, q - t)))) return;
    const l = Math.hypot(nu, nv, nd) * Math.sign(nd);
    nu /= l;
    nv /= l;
    const ccw = nd > 0;
    nd /= l;
    tris.push(u0, v0, ...(ccw ? [V[b]!, V[b + 1]!, V[c]!, V[c + 1]!] : [V[c]!, V[c + 1]!, V[b]!, V[b + 1]!]), nu, nv, nd, nu * u0 + nv * v0 + nd * d0, near);
    if (probes) whose.push(whom);
  };
  /** 모서리 하나: 남긴 쪽(d ≥ 0)·상자 안으로 자르고, 보는 방향으로 선 것(점으로 보임)은 뺀다 */
  const addSeg = (el: number, u0: number, v0: number, d0: number, u1: number, v1: number, d1: number): void => {
    let t0 = 0, t1 = 1;
    const keep = (a: number, b: number): void => {
      // a, b: 두 끝의 여유(0 이상이면 안) — 경계 위(EPS 안)는 안으로 본다
      if (a >= -EPS && b >= -EPS) return;
      if (a < -EPS && b < -EPS) t1 = -1;
      else if (a < b) t0 = Math.max(t0, a / (a - b));
      else t1 = Math.min(t1, a / (a - b));
    };
    keep(d0, d1);
    if (far < Infinity) keep(far - d0, far - d1);
    if (clip) {
      keep(u0 - clip[0]!, u1 - clip[0]!);
      keep(clip[2]! - u0, clip[2]! - u1);
      keep(v0 - clip[1]!, v1 - clip[1]!);
      keep(clip[3]! - v0, clip[3]! - v1);
    }
    if (!(t0 < t1)) return;
    const at = (a: number, b: number, t: number): number => (t === 0 ? a : t === 1 ? b : a + (b - a) * t);
    const s = [at(u0, u1, t0), at(v0, v1, t0), at(d0, d1, t0), at(u0, u1, t1), at(v0, v1, t1), at(d0, d1, t1)];
    if (!(Math.hypot(s[3]! - s[0]!, s[4]! - s[1]!) > EPS) || !s.every(Number.isFinite)) return;
    segs.push(...s);
    owner.push(el);
    growBounds(box, [s[0]!, s[1]!, s[3]!, s[4]!]);
  };

  // 단면: 해치 영역과 그것을 채운 삼각형(깊이 0), 단면선(겹친 모서리를 빼려고 먼저 넣는다)
  const kept: number[] = [];
  const cutOne = (el: CutElement, n: number): void => {
    if (clip && !overlaps(el.bbox, clip, ua, va)) return;
    const b = el.bbox;
    if (b && b.length >= 6 && Math.max(side * (z - b[axis]!), side * (z - b[axis + 3]!)) < -EPS) return;
    if (!el.empty && (!only || only.has(el.id) || veil?.has(el.id))) kept.push(n);
    if (!straddles(b, z, axis)) return;
    const regions: number[][][] = [];
    for (const m of el.meshes) {
      const raw: number[] = [];
      cutEdges(m, opts, raw);
      const seg = clip ? clipSegments(raw, clip) : raw;
      for (let i = 0; i + 3 < seg.length; i += 4) addSeg(-1, seg[i]!, seg[i + 1]!, 0, seg[i + 2]!, seg[i + 3]!, 0);
      if (el.empty || !raw.length) continue;
      for (const cut of cutRegions(m, raw, clip)) {
        regions.push(cut);
        const flat = cut.flat();
        const holes: number[] = [];
        for (let i = 0, at = 0; i + 1 < cut.length; i++) holes.push((at += cut[i]!.length / 2));
        const V: number[] = [];
        for (let i = 0; i < flat.length; i += 2) V.push(flat[i]!, flat[i + 1]!, 0);
        const idx = earcut(flat, holes.length ? holes : null, 2);
        for (let i = 0; i + 2 < idx.length; i += 3) addTri(V, idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3);
      }
    }
    if (regions.length) fills.push({ id: el.id, layer: el.layer, regions: regions.map((r) => r.map(drawn)) });
  };
  for (let n = 0; n < elements.length; n++) {
    cutOne(elements[n]!, n);
    yield;
  }
  // 너머: 삼각형과 모서리. 같은 그물을 나눠 쓰는 사상 항목은 완만한 변을 한 번만 찾는다
  const gentle = new Map<Float32Array, number[]>();
  for (const n of kept) {
    yield;
    whom = probes?.key(elements[n]!.id);
    for (const m of elements[n]!.meshes) {
      const V = project(m, m.positions, axis, ua, va, z, side);
      const I = m.indices;
      const count = Math.floor((I ? I.length : V.length / 3) / 3);
      for (let t = 0; t < count; t++) addTri(V, (I ? I[t * 3]! : t * 3) * 3, (I ? I[t * 3 + 1]! : t * 3 + 1) * 3, (I ? I[t * 3 + 2]! : t * 3 + 2) * 3);
      if (only && !only.has(elements[n]!.id)) continue;
      if (m.edges) {
        const E = project(m, m.edges, axis, ua, va, z, side);
        for (let i = 0; i + 5 < E.length; i += 6) addSeg(n, E[i]!, E[i + 1]!, E[i + 2]!, E[i + 3]!, E[i + 4]!, E[i + 5]!);
      }
      let round = gentle.get(m.positions);
      if (!round) gentle.set(m.positions, (round = gentleEdges(m)));
      // 보는 쪽을 향한 면인지. 옆으로 선 면은 아니라고 본다: 둥근 귀의 각관을 아래나 뒤에서 볼 때 가까운 쪽의 귀가 외형선이 되게(86차 — 전에는 먼 쪽을 골라 제 몸에 가려졌다)
      const way = side * (axis === 1 ? -1 : 1) * (m.matrix && mirrored(m.matrix) ? -1 : 1);
      const facing = (a: number, b: number, c: number): boolean => {
        const [p, q, r, s, t, e] = [V[b]! - V[a]!, V[b + 1]! - V[a + 1]!, V[b + 2]! - V[a + 2]!, V[c]! - V[a]!, V[c + 1]! - V[a + 1]!, V[c + 2]! - V[a + 2]!];
        const nd = p * t - q * s;
        return nd * way > 1e-5 * Math.hypot(q * e - r * t, r * s - p * e, nd);
      };
      for (let i = 0; i < round.length; i += 8) {
        const [a, b] = [round[i]!, round[i + 1]!];
        if (facing(round[i + 2]!, round[i + 3]!, round[i + 4]!) !== facing(round[i + 5]!, round[i + 6]!, round[i + 7]!))
          addSeg(n, V[a]!, V[a + 1]!, V[a + 2]!, V[b]!, V[b + 1]!, V[b + 2]!);
      }
    }
  }

  const beyond: Required<PlanCut>['beyond'] = [];
  if (!(box[0] <= box[2])) return { fills, beyond };
  const [wide, tall] = [box[2] - box[0] + 4 * EPS, box[3] - box[1] + 4 * EPS];
  /** 가까운 차례(같으면 넣은 차례)로 놓은 번호들. 격자에는 이 차례의 자리를 넣는다 — 작은 자리가 앞에 있다 */
  const nearest = (n: number, near: (i: number) => number): Uint32Array => {
    const depth = Float64Array.from({ length: n }, (_, i) => near(i));
    return Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => depth[a]! - depth[b]! || a - b);
  };
  const front = nearest(tris.length / TRI, (i) => tris[i * TRI + 10]!);
  const walls = new Levels(box[0], box[1], wide, tall, front.length);
  for (let r = 0; r < front.length; r++) {
    const i = front[r]! * TRI;
    const x0 = Math.max(box[0], Math.min(tris[i]!, tris[i + 2]!, tris[i + 4]!)), x1 = Math.min(box[2], Math.max(tris[i]!, tris[i + 2]!, tris[i + 4]!));
    const y0 = Math.max(box[1], Math.min(tris[i + 1]!, tris[i + 3]!, tris[i + 5]!)), y1 = Math.min(box[3], Math.max(tris[i + 1]!, tris[i + 3]!, tris[i + 5]!));
    if (x0 <= x1 + EPS && y0 <= y1 + EPS) walls.add(r, x0, y0, x1, y1);
  }
  const ahead = nearest(owner.length, (i) => Math.min(segs[i * SEG + 2]!, segs[i * SEG + 5]!));
  const lines = new Levels(box[0], box[1], wide, tall, ahead.length);
  for (let r = 0; r < ahead.length; r++) {
    const i = ahead[r]! * SEG;
    lines.add(r, Math.min(segs[i]!, segs[i + 3]!), Math.min(segs[i + 1]!, segs[i + 4]!), Math.max(segs[i]!, segs[i + 3]!), Math.max(segs[i + 1]!, segs[i + 4]!));
  }

  const lists: (readonly number[])[] = [];
  const sights = probes && new Uint8Array(probes.at.length / 3);
  for (let i = 0; sights && i < sights.length; i++) {
    if (i % 1024 === 1023) yield;
    const [key, u, v] = [probes!.at[i * 3]!, probes!.at[i * 3 + 1]!, probes!.at[i * 3 + 2]!];
    if (!(u >= box[0] && u <= box[2] && v >= box[1] && v <= box[3])) continue;
    lists.length = 0;
    walls.along(u, v, u, v, lists);
    let [own, other] = [Infinity, Infinity];
    ascending(lists, (r) => {
      const w = front[r]! * TRI;
      if (tris[w + 10]! > own) return true;
      for (let e = 0; e < 3; e++) {
        const [p, q] = [w + e * 2, w + ((e + 1) % 3) * 2];
        if ((tris[q]! - tris[p]!) * (v - tris[p + 1]!) - (tris[q + 1]! - tris[p + 1]!) * (u - tris[p]!) < 0) return false;
      }
      const d = (tris[w + 9]! - tris[w + 6]! * u - tris[w + 7]! * v) / tris[w + 8]!;
      if (d < -EPS) return false;
      if (whose[front[r]!] === key) own = Math.min(own, d);
      else other = Math.min(other, d);
      return false;
    });
    sights[i] = own === Infinity ? NOWHERE : other < own - EPS ? COVERED : IN_SIGHT;
  }
  /** 지금 보는 것이 가리는 구간 [a, b]를 여유 f(t)가 lim보다 큰 데로 좁힌다(판단은 lim, 끊는 자리는 f = 0) */
  let a = 0, b = 1;
  const narrow = (f0: number, f1: number, lim: number): boolean => {
    const in0 = f0 > lim, in1 = f1 > lim;
    if (in0 && in1) return true;
    if (!in0 && !in1) return false;
    const t = f0 / (f0 - f1);
    if (in0) b = Math.min(b, t);
    else a = Math.max(a, t);
    return a < b;
  };
  /** 앞 모서리들을 가린 삼각형(앞에서 센 자리, 최근 것부터) */
  const recent: number[] = [];
  let raw: number[] = [];
  let rims: number[] = [];
  const flush = (el: number): void => {
    if (!raw.length && !rims.length) return;
    const tol = joinTol([...raw, ...rims]) / k;
    const list = [...joinSegments(drawn(raw), tol), ...joinSegments(drawn(rims), tol).map((l): PlanLine => ({ ...l, rim: true }))];
    if (list.length) beyond.push({ id: elements[el]!.id, layer: elements[el]!.layer, lines: list });
    raw = [];
    rims = [];
  };
  /** 바로 앞에서 토막을 통째로 덮은 삼각형 */
  let whole = -1;
  /** 토막에서 어느 삼각형도 덮지 않는 구간들(비) */
  const bareOn = (u0: number, v0: number, u1: number, v1: number): [number, number][] => {
    const spans: [number, number][] = [];
    const over = (r: number): boolean => {
      const w = front[r]! * TRI;
      a = 0;
      b = 1;
      for (let e = 0; e < 3; e++) {
        const p = w + e * 2, q = w + ((e + 1) % 3) * 2;
        const eu = tris[q]! - tris[p]!, ev = tris[q + 1]! - tris[p + 1]!;
        const l = Math.hypot(eu, ev);
        if (!narrow((eu * (v0 - tris[p + 1]!) - ev * (u0 - tris[p]!)) / l, (eu * (v1 - tris[p + 1]!) - ev * (u1 - tris[p]!)) / l, -EPS)) return false;
      }
      if (a > 0 || b < 1) return spans.push([a, b]), false;
      whole = r;
      return true;
    };
    if (whole >= 0 && over(whole)) return [];
    spans.length = 0;
    lists.length = 0;
    // 격자는 선들의 상자까지다. 그 밖으로 0.5 mm 나간 토막은 가의 칸을 본다
    const [x, y] = [(v: number): number => Math.max(box[0], Math.min(box[2], v)), (v: number): number => Math.max(box[1], Math.min(box[3], v))];
    walls.along(x(u0), y(v0), x(u1), y(v1), lists);
    let all = false;
    ascending(lists, (r) => (all = over(r)));
    if (all) return [];
    const least = (4 * ASIDE) / Math.hypot(u1 - u0, v1 - v0);
    const out: [number, number][] = [];
    let at = 0;
    for (const [s, t] of [...spans.sort((p, q) => p[0] - q[0]), [1, 1] as [number, number]]) {
      if (s - at > least) out.push([at < least ? 0 : at, s > 1 - least ? 1 : s]);
      at = Math.max(at, t);
    }
    return out;
  };
  /** 보이는 토막 하나를 윤곽과 그 밖으로 갈라 담는다 */
  const sort = (u0: number, v0: number, u1: number, v1: number): void => {
    if (!opts.facade) return void raw.push(u0, v0, u1, v1);
    const [du, dv] = [u1 - u0, v1 - v0];
    const l = Math.hypot(du, dv);
    const [nu, nv] = [(-dv / l) * ASIDE, (du / l) * ASIDE];
    const cut = (s: number, t: number, to: number[]): void => void to.push(s ? u0 + du * s : u0, s ? v0 + dv * s : v0, t < 1 ? u0 + du * t : u1, t < 1 ? v0 + dv * t : v1);
    let at = 0;
    for (const [s, t] of [...[1, -1].flatMap((n) => bareOn(u0 + nu * n, v0 + nv * n, u1 + nu * n, v1 + nv * n)).sort((p, q) => p[0] - q[0]), [1, 1] as const]) {
      if (s > at) cut(at, s, raw);
      if (t > Math.max(at, s)) cut(Math.max(at, s), t, rims);
      at = Math.max(at, t);
    }
  };
  let current = -1;
  for (let i = 0; i < segs.length; i += SEG) {
    if (i % (SEG * 256) === 0) yield;
    const el = owner[i / SEG]!;
    if (el < 0) continue;
    if (el !== current) {
      if (current >= 0) flush(current);
      current = el;
    }
    const u0 = segs[i]!, v0 = segs[i + 1]!, d0 = segs[i + 2]!, u1 = segs[i + 3]!, v1 = segs[i + 4]!, d1 = segs[i + 5]!;
    const du = u1 - u0, dv = v1 - v0;
    const len = Math.hypot(du, dv);
    const deep = Math.max(d0, d1);
    const left = Math.min(u0, u1) - EPS, right = Math.max(u0, u1) + EPS, low = Math.min(v0, v1) - EPS, high = Math.max(v0, v1) + EPS;
    /** 보이는 구간들 [t0, t1, …] */
    let see = [0, 1];
    /** 구간 [a, b]를 뺀다(남는 조각이 허용 오차 둘보다 짧으면 버림) */
    const hide = (a: number, b: number): void => {
      if ((b - a) * len <= EPS / 2) return;
      const next: number[] = [];
      const put = (x: number, y: number): void => {
        if ((y - x) * len > 2 * EPS) next.push(x, y);
      };
      for (let j = 0; j < see.length; j += 2) {
        const x = see[j]!, y = see[j + 1]!;
        if (b <= x || a >= y) next.push(x, y);
        else {
          put(x, a);
          put(b, y);
        }
      }
      see = next;
    };
    /** 앞에서 센 r번째 삼각형이 가리는 구간을 뺀다(더 볼 것이 없으면 참) */
    const cover = (r: number): boolean => {
      const w = front[r]! * TRI;
      if (tris[w + 10]! + EPS >= deep) return true;
      // 상자가 겹치지 않는 삼각형은 셈하지 않는다
      const p0 = tris[w]!, p1 = tris[w + 2]!, p2 = tris[w + 4]!, q0 = tris[w + 1]!, q1 = tris[w + 3]!, q2 = tris[w + 5]!;
      if ((p0 > right && p1 > right && p2 > right) || (p0 < left && p1 < left && p2 < left) || (q0 > high && q1 > high && q2 > high) || (q0 < low && q1 < low && q2 < low)) return false;
      a = 0;
      b = 1;
      let hit = true;
      for (let e = 0; e < 3 && hit; e++) {
        const p = w + e * 2, q = w + ((e + 1) % 3) * 2;
        const eu = tris[q]! - tris[p]!, ev = tris[q + 1]! - tris[p + 1]!;
        const l = Math.hypot(eu, ev);
        hit = narrow((eu * (v0 - tris[p + 1]!) - ev * (u0 - tris[p]!)) / l, (eu * (v1 - tris[p + 1]!) - ev * (u1 - tris[p]!)) / l, -EPS);
      }
      if (!hit) return false;
      const nu = tris[w + 6]!, nv = tris[w + 7]!, nd = tris[w + 8]!, nw = tris[w + 9]!;
      const s0 = nu * u0 + nv * v0 - nw, s1 = nu * u1 + nv * v1 - nw;
      // 삼각형 평면 뒤(수직 거리) · 그 자리의 삼각형이 절단 평면 너머(깊이 = −s ÷ nd ≥ 0)
      if (!narrow(s0 + nd * d0, s1 + nd * d1, EPS)) return false;
      if (tris[w + 10]! < 0 && !narrow(-s0 / nd, -s1 / nd, -EPS)) return false;
      hide(Math.max(0, a), Math.min(1, b));
      const known = recent.indexOf(r);
      if (known) {
        recent.splice(known < 0 ? 7 : known, 1);
        recent.unshift(r);
      }
      return !see.length;
    };
    for (const r of [...recent]) {
      cover(r);
      if (!see.length) break;
    }
    if (!see.length) continue;
    lists.length = 0;
    walls.along(u0, v0, u1, v1, lists);
    ascending(lists, cover);
    if (!see.length) continue;
    // 같은 자리에 놓인 앞선 모서리(더 앞이거나, 같은 깊이면 먼저 받은 것)
    lists.length = 0;
    lines.along(u0, v0, u1, v1, lists);
    ascending(lists, (r) => {
      const o = ahead[r]! * SEG;
      if (Math.min(segs[o + 2]!, segs[o + 5]!) > deep + EPS) return true;
      if (o === i) return false;
      const a0 = segs[o]!, b0 = segs[o + 1]!, a1 = segs[o + 3]!, b1 = segs[o + 4]!;
      const ou = a1 - a0, ov = b1 - b0;
      const ol = Math.hypot(ou, ov);
      // 짧은 쪽의 두 끝이 긴 쪽의 직선에서 EPS 안
      const off = ol > len
        ? Math.max(Math.abs(ou * (v0 - b0) - ov * (u0 - a0)), Math.abs(ou * (v1 - b0) - ov * (u1 - a0))) / ol
        : Math.max(Math.abs(du * (b0 - v0) - dv * (a0 - u0)), Math.abs(du * (b1 - v0) - dv * (a1 - u0))) / len;
      if (off > EPS) return false;
      const p = ((a0 - u0) * du + (b0 - v0) * dv) / (len * len), q = ((a1 - u0) * du + (b1 - v0) * dv) / (len * len);
      const from = Math.max(0, Math.min(p, q)), to = Math.min(1, Math.max(p, q));
      if ((to - from) * len <= EPS) return false;
      // 두 선이 앞뒤로 엇갈리면(벽 앞면을 뚫고 나온 기둥의 밑변) 깊이가 같은 자리에서 나눈다: 앞선 쪽만 남아 둘 다 지워지는 자리가 없다
      const behind = (t: number): number => d0 + (d1 - d0) * t - segs[o + 2]! - ((segs[o + 5]! - segs[o + 2]!) * (t - p)) / (q - p);
      a = 0;
      b = 1;
      if (narrow(behind(from), behind(to), o < i ? -EPS : EPS)) hide(from + (to - from) * a, from + (to - from) * b);
      return !see.length;
    });
    for (let j = 0; j < see.length; j += 2) {
      const a = see[j]!, b = see[j + 1]!;
      sort(a === 0 ? u0 : u0 + du * a, a === 0 ? v0 : v0 + dv * a, b === 1 ? u1 : u0 + du * b, b === 1 ? v1 : v0 + dv * b);
    }
  }
  if (current >= 0) flush(current);
  return { fills, beyond, ...(sights ? { sights } : {}) };
}
