/**
 * 형상 계층 안의 삼각형 그물(float64)과 도구: 합치기·변환·뒤집기, 정확한 위치 용접, 꺾임 각 법선, 닫힘 판정,
 * 2D 고리 삼각화(바깥·구멍 짝짓기).
 */
import { isClosedMesh, watertightness } from '../../kernel/analysis';
import type { Rgba } from '../../contracts';
import type { M4, V3 } from '../../kernel/math';
import { triangulateRobust } from '../../kernel/tessellate';
import { area2, farEps, pointInRing, type P2 } from './util';

export class TriMesh {
  /** 정점 xyz(float64) */
  p: number[] = [];
  /** 정점 법선 xyz(길이 1, 모르면 0) */
  n: number[] = [];
  i: number[] = [];
  /**
   * 삼각형마다 색(IfcIndexedColourMap이 붙은 면 모임만, null = 항목 색). 자르기(boolean/clip.ts)도 이 값을 넘긴다(32차)
   */
  tint?: (Rgba | null)[];
  get vertexCount(): number {
    return this.p.length / 3;
  }
  get triangleCount(): number {
    return this.i.length / 3;
  }
  vertex(x: number, y: number, z: number, nx = 0, ny = 0, nz = 0): number {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    return this.p.length / 3 - 1;
  }
  tri(a: number, b: number, c: number): void {
    this.i.push(a, b, c);
  }
  /** 다른 그물을 덧붙인다(행렬이 있으면 변환해서) */
  append(m: TriMesh, mat?: M4 | null): void {
    const base = this.p.length / 3;
    if (m.tint || this.tint) {
      this.tint ??= new Array<null>(this.triangleCount).fill(null);
      for (let t = 0, n = m.triangleCount; t < n; t++) this.tint.push(m.tint?.[t] ?? null);
    }
    if (!mat) {
      for (const v of m.p) this.p.push(v);
      for (const v of m.n) this.n.push(v);
      for (const v of m.i) this.i.push(v + base);
      return;
    }
    const t = transformMesh(m, mat);
    for (const v of t.p) this.p.push(v);
    for (const v of t.n) this.n.push(v);
    for (const v of t.i) this.i.push(v + base);
  }
}

/** 행렬로 변환한 새 그물. 법선은 역전치로, 거울 변환(행렬식 < 0)이면 감기를 뒤집는다 */
export function transformMesh(m: TriMesh, mat: M4): TriMesh {
  const out = new TriMesh();
  const p = m.p;
  const P = new Array<number>(p.length);
  for (let k = 0; k < p.length; k += 3) {
    const x = p[k]!, y = p[k + 1]!, z = p[k + 2]!;
    P[k] = mat[0]! * x + mat[4]! * y + mat[8]! * z + mat[12]!;
    P[k + 1] = mat[1]! * x + mat[5]! * y + mat[9]! * z + mat[13]!;
    P[k + 2] = mat[2]! * x + mat[6]! * y + mat[10]! * z + mat[14]!;
  }
  out.p = P;
  const nm = normalMatrix(mat);
  const n = m.n;
  const N = new Array<number>(n.length);
  for (let k = 0; k < n.length; k += 3) {
    const x = n[k]!, y = n[k + 1]!, z = n[k + 2]!;
    const a = nm[0] * x + nm[3] * y + nm[6] * z;
    const b = nm[1] * x + nm[4] * y + nm[7] * z;
    const c = nm[2] * x + nm[5] * y + nm[8] * z;
    const l = Math.hypot(a, b, c);
    N[k] = l > 0 ? a / l : 0;
    N[k + 1] = l > 0 ? b / l : 0;
    N[k + 2] = l > 0 ? c / l : 0;
  }
  out.n = N;
  if (nm[9] < 0) {
    const I = m.i.slice();
    for (let k = 0; k < I.length; k += 3) {
      const t = I[k + 1]!;
      I[k + 1] = I[k + 2]!;
      I[k + 2] = t;
    }
    out.i = I;
  } else out.i = m.i.slice();
  if (m.tint) out.tint = m.tint.slice();
  return out;
}

/** 3×3 법선 행렬(역전치의 수반 행렬 꼴 — 배율은 정규화로 지운다)과 [9] = 행렬식 */
function normalMatrix(m: M4): number[] {
  const a = m[0]!, b = m[1]!, c = m[2]!;
  const d = m[4]!, e = m[5]!, f = m[6]!;
  const g = m[8]!, h = m[9]!, i = m[10]!;
  // 열 우선 3×3 A의 여인수 행렬 = det·A^{-T}
  const r = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
  const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
  // 여인수 행렬의 행 k = 원래 열들의 외적 — 열 우선으로 다시 놓는다
  const out = [r[0]!, r[1]!, r[2]!, r[3]!, r[4]!, r[5]!, r[6]!, r[7]!, r[8]!, det];
  if (det < 0) for (let k = 0; k < 9; k++) out[k] = -out[k]!;
  return out;
}

export function flipMesh(m: TriMesh): void {
  for (let k = 0; k < m.i.length; k += 3) {
    const t = m.i[k + 1]!;
    m.i[k + 1] = m.i[k + 2]!;
    m.i[k + 2] = t;
  }
  for (let k = 0; k < m.n.length; k++) m.n[k] = -m.n[k]!;
}

/** 부호 있는 부피. 첫 정점에서 센다 — 원점에서 세면 측량 좌표를 형상에 바로 적은 파일의 작은 입체가 반올림 잡음에 묻혀 부호가 뒤집힌다(32차) */
export function signedVolume({ p, i }: TriMesh): number {
  if (i.length < 3) return 0;
  let s = 0;
  const [ox, oy, oz] = [p[i[0]! * 3]!, p[i[0]! * 3 + 1]!, p[i[0]! * 3 + 2]!];
  for (let t = 0; t + 2 < i.length; t += 3) {
    const [a, b, c] = [i[t]! * 3, i[t + 1]! * 3, i[t + 2]! * 3];
    const bx = p[b]! - ox, by = p[b + 1]! - oy, bz = p[b + 2]! - oz;
    const cx = p[c]! - ox, cy = p[c + 1]! - oy, cz = p[c + 2]! - oz;
    s += (p[a]! - ox) * (by * cz - bz * cy) - (p[a + 1]! - oy) * (bx * cz - bz * cx) + (p[a + 2]! - oz) * (bx * cy - by * cx);
  }
  return s / 6;
}

/** 경계 상자 [lo, hi] */
export function bounds(p: ArrayLike<number>): [V3, V3] {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < p.length; k += 3)
    for (let a = 0; a < 3; a++) {
      const v = p[k + a]!;
      if (v < lo[a]!) lo[a] = v;
      if (v > hi[a]!) hi[a] = v;
    }
  return [lo, hi];
}

/**
 * 위치가 비트까지 같은 정점끼리 같은 번호(열린 주소 해시). 형상 함수는 같은 점을 한 번 계산해 다시 쓰므로
 * 면마다 따로 둔 정점(평면 음영)도 여기서 하나로 모인다.
 */
export function weldExact64(p: ArrayLike<number>): { ids: Int32Array; count: number; rep: Int32Array } {
  const nv = Math.floor(p.length / 3);
  let cap = 1;
  while (cap < nv * 2) cap <<= 1;
  const mask = cap - 1;
  const table = new Int32Array(cap).fill(-1);
  const ids = new Int32Array(nv);
  const rep = new Int32Array(nv);
  const f = new Float64Array(1);
  const u = new Uint32Array(f.buffer);
  const h32 = (v: number) => {
    f[0] = v === 0 ? 0 : v;
    return Math.imul(u[0]! ^ Math.imul(u[1]!, 0x9e3779b1), 0x85ebca6b);
  };
  let n = 0;
  for (let k = 0; k < nv; k++) {
    const x = p[k * 3]!, y = p[k * 3 + 1]!, z = p[k * 3 + 2]!;
    let h = (h32(x) ^ Math.imul(h32(y), 0x27d4eb2f) ^ Math.imul(h32(z), 0x165667b1)) & mask;
    for (;;) {
      const t = table[h]!;
      if (t < 0) {
        table[h] = n;
        rep[n] = k;
        ids[k] = n++;
        break;
      }
      const j = rep[t]! * 3;
      if (p[j] === x && p[j + 1] === y && p[j + 2] === z) {
        ids[k] = t;
        break;
      }
      h = (h + 1) & mask;
    }
  }
  return { ids, count: n, rep: rep.subarray(0, n) };
}

/** 용접한 정점 배열과 삼각형(넓이 0 — 같은 정점 둘 — 삼각형은 뺀다. dropped에 뺀 삼각형 번호) */
export function weldMesh(m: { p: ArrayLike<number>; i: ArrayLike<number> }, dropped?: Set<number>): { pos: number[]; tris: number[] } {
  const w = weldExact64(m.p);
  const pos: number[] = new Array(w.count * 3);
  for (let k = 0; k < w.count; k++) {
    const j = w.rep[k]! * 3;
    pos[k * 3] = m.p[j]!;
    pos[k * 3 + 1] = m.p[j + 1]!;
    pos[k * 3 + 2] = m.p[j + 2]!;
  }
  const tris: number[] = [];
  for (let t = 0; t + 2 < m.i.length; t += 3) {
    const a = w.ids[m.i[t]!]!, b = w.ids[m.i[t + 1]!]!, c = w.ids[m.i[t + 2]!]!;
    if (a === b || b === c || c === a) {
      dropped?.add(t / 3);
      continue;
    }
    tris.push(a, b, c);
  }
  return { pos, tris };
}

/**
 * 용접된 삼각형 그물에 꺾임 각(기본 35°) 법선을 붙여 TriMesh로. 이웃 면 법선이 꺾임 각 안이면 넓이 가중 평균(매끈한 원기둥 옆면),
 * 넘으면 정점을 나눠 면 법선(상자 모서리).
 */
export function withCreaseNormals(pos: ArrayLike<number>, tris: ArrayLike<number>, creaseDeg = 35): TriMesh {
  const nt = Math.floor(tris.length / 3);
  const nv = Math.floor(pos.length / 3);
  const fn = new Float64Array(nt * 3); // 넓이 가중 면 법선
  const fu = new Float64Array(nt * 3); // 단위 면 법선
  for (let t = 0; t < nt; t++) {
    const a = tris[t * 3]! * 3, b = tris[t * 3 + 1]! * 3, c = tris[t * 3 + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    fn[t * 3] = x;
    fn[t * 3 + 1] = y;
    fn[t * 3 + 2] = z;
    const l = Math.hypot(x, y, z);
    if (l > 0) {
      fu[t * 3] = x / l;
      fu[t * 3 + 1] = y / l;
      fu[t * 3 + 2] = z / l;
    }
  }
  // 정점 → 삼각형 목록(CSR)
  const cnt = new Int32Array(nv + 1);
  for (let k = 0; k < nt * 3; k++) cnt[tris[k]! + 1]++;
  for (let v = 0; v < nv; v++) cnt[v + 1] += cnt[v]!;
  const fill = cnt.slice(0, nv);
  const inc = new Int32Array(nt * 3);
  for (let k = 0; k < nt * 3; k++) inc[fill[tris[k]!]++] = (k / 3) | 0;
  const cosLim = Math.cos((creaseDeg * Math.PI) / 180);
  const out = new TriMesh();
  // (정점, 법선 비트) → 새 정점 번호: 같은 법선을 고른 모퉁이끼리 정점을 함께 쓴다
  const memo = new Map<string | number, number>();
  for (let t = 0; t < nt; t++) {
    const ux = fu[t * 3]!, uy = fu[t * 3 + 1]!, uz = fu[t * 3 + 2]!;
    for (let c = 0; c < 3; c++) {
      const v = tris[t * 3 + c]!;
      let x = 0, y = 0, z = 0;
      let mask = '';
      // 이웃이 스물이 안 되는 정점(거의 모두)은 고른 이웃을 비트로 적는다(글을 짓지 않게 — 74차)
      let bits = 0;
      const s = cnt[v]!, e = cnt[v + 1]!;
      const few = e - s < 20;
      // 이웃이 많은 정점(원뿔 꼭짓점 등)은 면 법선만 — 꺾임 비교가 제곱으로 늘지 않게
      if (e - s > 256) {
        x = ux;
        y = uy;
        z = uz;
        mask = `f${t}`;
      } else {
        for (let k = s; k < e; k++) {
          const f = inc[k]!;
          if (fu[f * 3]! * ux + fu[f * 3 + 1]! * uy + fu[f * 3 + 2]! * uz >= cosLim) {
            x += fn[f * 3]!;
            y += fn[f * 3 + 1]!;
            z += fn[f * 3 + 2]!;
            if (few) bits |= 1 << (k - s);
            else mask += `${f},`;
          }
        }
      }
      const key = few ? v * 2 ** 20 + bits : `${v}|${mask}`;
      let id = memo.get(key);
      if (id === undefined) {
        const l = Math.hypot(x, y, z);
        id = out.vertex(pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!, l > 0 ? x / l : ux, l > 0 ? y / l : uy, l > 0 ? z / l : uz);
        memo.set(key, id);
      }
      out.i.push(id);
    }
  }
  return out;
}

/** 위치·삼각형만 있는 그물을 용접하고 꺾임 법선을 붙인다. tint = 삼각형마다 색(TriMesh.tint) */
export function finishMesh(m: { p: ArrayLike<number>; i: ArrayLike<number> }, creaseDeg = 35, tint?: (Rgba | null)[]): TriMesh {
  const dropped = tint ? new Set<number>() : undefined;
  const w = weldMesh(m, dropped);
  const out = withCreaseNormals(w.pos, w.tris, creaseDeg);
  if (tint) out.tint = dropped!.size ? tint.filter((_, t) => !dropped!.has(t)) : tint;
  return out;
}

/** 삼각형 색(tint)을 정점 색(rgba…)으로 — 색이 다른 면이 함께 쓰는 정점은 나눈다. 색이 없는 삼각형은 base */
export function paintVertices(m: TriMesh, base: Rgba): { mesh: TriMesh; colors: number[] } {
  const out = new TriMesh();
  const colors: number[] = [];
  const seen = new Map<Rgba, Map<number, number>>();
  for (let t = 0, n = m.triangleCount; t < n; t++) {
    const c = m.tint?.[t] ?? base;
    let verts = seen.get(c);
    if (!verts) seen.set(c, (verts = new Map()));
    for (let k = 0; k < 3; k++) {
      const v = m.i[t * 3 + k]!;
      let id = verts.get(v);
      if (id === undefined) {
        const j = v * 3;
        id = out.vertex(m.p[j]!, m.p[j + 1]!, m.p[j + 2]!, m.n[j]!, m.n[j + 1]!, m.n[j + 2]!);
        colors.push(c[0], c[1], c[2], c[3]);
        verts.set(v, id);
      }
      out.i.push(id);
    }
  }
  return { mesh: out, colors };
}

/**
 * 삼각형 색 가운데 가장 넓게 쓴 것(없으면 null) — 그물 전체를 한 색으로 볼 때(목록·잘라 새로 생긴 면).
 * all이면 색이 없는 삼각형도 한 색(항목 색 = null)으로 함께 센다
 */
export function mainTint(m: TriMesh, all = false): Rgba | null {
  const area = new Map<Rgba | null, number>();
  for (let t = 0; m.tint && t < m.tint.length; t++) {
    const c = m.tint[t] ?? null;
    if (!c && !all) continue;
    const [a, b, d] = [m.i[t * 3]! * 3, m.i[t * 3 + 1]! * 3, m.i[t * 3 + 2]! * 3];
    const u = [m.p[b]! - m.p[a]!, m.p[b + 1]! - m.p[a + 1]!, m.p[b + 2]! - m.p[a + 2]!] as const;
    const v = [m.p[d]! - m.p[a]!, m.p[d + 1]! - m.p[a + 1]!, m.p[d + 2]! - m.p[a + 2]!] as const;
    area.set(c, (area.get(c) ?? 0) + Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]));
  }
  let best: Rgba | null = null;
  let most = -1;
  for (const [c, s] of area)
    if (s > most) {
      best = c;
      most = s;
    }
  return best;
}

/**
 * 닫힌 입체인지: 먼저 float32 비트 용접(빠름 — kernel isClosedMesh), 아니면 위치 격자 용접(kernel watertightness)으로
 * 모든 모서리가 반대 방향 두 삼각형으로 짝지어지는지(스스로 맞닿은 모서리 — 들고 남이 같은 것 — 는 받는다)
 */
export function isWatertight(p: ArrayLike<number>, i: ArrayLike<number>): boolean {
  if (i.length < 12) return false;
  // 첫 정점에서 잰 좌표로 — 측량 좌표를 float32로 줄이면 0.5 m 격자에 모여 열린 그물도 닫혀 보일 수 있다(33차)
  const at = new Float64Array(p.length);
  for (let k = 0; k < at.length; k++) at[k] = p[k]! - p[k % 3]!;
  if (isClosedMesh(new Float32Array(at), i)) return true;
  const sealed = (q: ArrayLike<number>, weld?: number): boolean => {
    const r = watertightness(q, i, weld);
    return r.triangles > 0 && r.open === 0 && r.bad === r.balanced;
  };
  if (sealed(at)) return true;
  // 먼 좌표에서는 거의 나란한 면끼리 만나는 자리의 반올림이 불어나 이음매가 벌어진다(5000 km에서 0.1 mm 안팎). 좌표 크기의 1e-9로
  // 한 번 더 붙여 본다. 틈이 격자의 금에 걸릴 수 있어 반 칸 옮긴 격자로도 본다
  const weld = farEps(0, p) * 1e5;
  const [lo, hi] = bounds(at);
  return weld > Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 1e-7 && (sealed(at, weld) || sealed(at.map((v) => v + weld / 2), weld));
}

// ── 2D 고리 삼각화 ──

export interface Region {
  /** 바깥 고리(반시계) */
  outer: P2[];
  /** 구멍(시계) */
  holes: P2[][];
}

/**
 * 영역 하나(바깥 + 구멍)를 삼각화: 점 번호(바깥 고리 점, 구멍 점 차례)로 된 반시계 삼각형.
 * kernel triangulateRobust(earcut을 여러 각도로 시도, 폭 0 다리 풀기)를 쓴다.
 */
export function triangulateRegion(r: Region): number[] {
  const xy: number[] = [];
  const holes: number[] = [];
  for (const p of r.outer) xy.push(p[0], p[1]);
  for (const h of r.holes) {
    if (h.length < 3) continue;
    holes.push(xy.length / 2);
    for (const p of h) xy.push(p[0], p[1]);
  }
  const nv = xy.length / 2;
  if (nv < 3) return [];
  let t: number[];
  try {
    t = triangulateRobust(xy, holes, nv);
  } catch {
    t = [];
  }
  // 반시계로 맞춘다. 세 점이 거의 한 직선인 삼각형은 넓이의 부호가 반올림이라 나머지 삼각형이 도는 쪽을 따른다(57차 — 하나만 뒤집히면 이웃과 이어지지 않는다)
  const at = (k: number): [number, number] => {
    const a = t[k]! * 2, b = t[k + 1]! * 2, c = t[k + 2]! * 2;
    const [ux, uy, vx, vy] = [xy[b]! - xy[a]!, xy[b + 1]! - xy[a + 1]!, xy[c]! - xy[a]!, xy[c + 1]! - xy[a + 1]!];
    return [ux * vy - vx * uy, 1e-9 * Math.max(ux * ux + uy * uy, vx * vx + vy * vy, (ux - vx) ** 2 + (uy - vy) ** 2)];
  };
  let sum = 0;
  for (let k = 0; k + 2 < t.length; k += 3) sum += at(k)[0];
  for (let k = 0; k + 2 < t.length; k += 3) {
    const [ar, flat] = at(k);
    if ((Math.abs(ar) > flat ? ar : sum) < 0) {
      const b = t[k + 1]!;
      t[k + 1] = t[k + 2]!;
      t[k + 2] = b;
    }
  }
  return t;
}

/**
 * 방향이 섞인 닫힌 고리들을 홀짝 포함 관계로 영역(바깥 반시계 + 구멍 시계)으로 묶는다.
 * 고리를 넓이 큰 차례로 보며 자기를 품은 고리 수가 짝수면 바깥, 홀수면 가장 안쪽 품은 바깥의 구멍.
 */
export function nestRings(rings: P2[][], minArea = 0): Region[] {
  const rs = rings
    .filter((r) => r.length >= 3)
    .map((r) => ({ r, a: area2(r) }))
    .filter((x) => Math.abs(x.a) > minArea)
    .sort((x, y) => Math.abs(y.a) - Math.abs(x.a));
  const regions: Region[] = [];
  const owner: (Region | null)[] = [];
  for (let i = 0; i < rs.length; i++) {
    const { r, a } = rs[i]!;
    const probe = interiorProbe(r);
    let d = 0;
    let parent = -1;
    for (let j = 0; j < i; j++) {
      if (pointInRing(probe[0], probe[1], rs[j]!.r)) {
        d++;
        if (parent < 0 || Math.abs(rs[j]!.a) < Math.abs(rs[parent]!.a)) parent = j;
      }
    }
    if (d % 2 === 0) {
      const reg: Region = { outer: a < 0 ? r.slice().reverse() : r, holes: [] };
      regions.push(reg);
      owner.push(reg);
    } else {
      const host = parent >= 0 ? owner[parent] : null;
      if (host) host.holes.push(a > 0 ? r.slice().reverse() : r);
      owner.push(null);
    }
  }
  return regions;
}

/** 고리 안쪽 점 하나(첫 변 가운데에서 안쪽으로 조금) — 꼭짓점이 다른 고리 위에 놓여도 판정이 흔들리지 않게 */
function interiorProbe(r: P2[]): P2 {
  const a = area2(r);
  const s = Math.sign(a) || 1;
  let best: P2 = r[0]!;
  let bestLen = -1;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!;
    const q = r[(i + 1) % r.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > bestLen) {
      bestLen = l;
      // 반시계 고리의 안쪽 = 진행 방향 왼쪽
      const nx = (-(q[1] - p[1]) / (l || 1)) * s;
      const ny = ((q[0] - p[0]) / (l || 1)) * s;
      const e = Math.min(l * 1e-3, Math.sqrt(Math.abs(a)) * 1e-4) || 1e-9;
      best = [(p[0] + q[0]) / 2 + nx * e, (p[1] + q[1]) / 2 + ny * e];
    }
  }
  return best;
}
