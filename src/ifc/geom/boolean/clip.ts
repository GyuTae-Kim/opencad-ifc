/**
 * 그물에서 볼록 영역 빼기(A − R, R = 평면 반공간들의 교집합)와 볼록 영역과의 교집합.
 *
 * 1. A의 삼각형을 R의 평면 차례로 나눈다: 평면 i 밖으로 나간 조각은 남기고(이미 R 밖), 안쪽 조각만 다음 평면으로 넘긴다.
 *    모든 평면 안쪽에 남은 조각(= A ∩ R의 겉면)은 버린다. A − R = ∪ᵢ (A ∩ in₁…in₍ᵢ₋₁₎ ∩ outᵢ)라 겹치는 조각이 없다.
 * 2. 잘린 자리를 막는다: 평면 i마다 원래 A의 단면 고리를 이어 다른 평면들의 반공간으로 자르고(3D Sutherland–Hodgman),
 *    고리를 포함 관계로 묶어 삼각화한다. 뚜껑 법선은 −nᵢ(R 안쪽 — 남은 재료 바깥).
 *
 * 점 분류는 거리 d = n·x − c가 eps보다 크면 밖, −eps보다 작으면 안, 그 사이는 「위」. 위 점은 R 안으로 친다 —
 * R을 eps만큼 키운 것과 같아, R 면과 같은 평면에 놓인 A의 면(벽 아랫면과 같은 높이의 문 개구부 등)이 얇은 막으로 남지 않는다.
 * 한 변의 교점은 (평면, 작은 번호, 큰 번호)로 기억해 이웃 삼각형과 단면 고리가 같은 정점을 쓴다.
 */
import type { V3 } from '../../../kernel/math';
import { type Region, triangulateRegion, type TriMesh, weldMesh, withCreaseNormals } from '../mesh';
import { area2, type P2 } from '../util';

/** 반공간 n·x ≤ c(n은 R 바깥쪽 단위 법선) */
export interface Plane {
  n: V3;
  c: number;
}

export function flipPlane(p: Plane): Plane {
  return { n: [-p.n[0], -p.n[1], -p.n[2]], c: -p.c };
}

/** 4×4 열 우선 행렬로 평면을 옮긴다(일반 아핀 — 법선은 역전치) */
export function transformPlane(p: Plane, m: Float64Array): Plane {
  const a = m[0]!, b = m[1]!, c = m[2]!, d = m[4]!, e = m[5]!, f = m[6]!, g = m[8]!, h = m[9]!, i = m[10]!;
  const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
  const x = p.n[0], y = p.n[1], z = p.n[2];
  // n' ∝ A^{-T} n = (c1×c2·nx + c2×c0·ny + c0×c1·nz) / det
  let nx = (e * i - f * h) * x + (h * c - i * b) * y + (b * f - c * e) * z;
  let ny = (f * g - d * i) * x + (i * a - g * c) * y + (c * d - a * f) * z;
  let nz = (d * h - e * g) * x + (g * b - h * a) * y + (a * e - b * d) * z;
  if (det < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  // 평면 위 한 점 c·n을 옮긴다
  const q: V3 = [x * p.c, y * p.c, z * p.c];
  const qx = a * q[0] + d * q[1] + g * q[2] + m[12]!;
  const qy = b * q[0] + e * q[1] + h * q[2] + m[13]!;
  const qz = c * q[0] + f * q[1] + i * q[2] + m[14]!;
  const n: V3 = [nx / l, ny / l, nz / l];
  return { n, c: n[0] * qx + n[1] * qy + n[2] * qz };
}

export interface ClipResult {
  mesh: TriMesh;
  /** 모든 단면 고리를 이어 막았다 */
  capsOk: boolean;
}

/**
 * A − R. A와 R이 겹치지 않으면 null(그대로 쓰면 된다). A는 닫힌 그물이어야 뚜껑이 맞는다(열린 그물이면 capsOk = false일 수 있다).
 *
 * 차례로 쪼개면 평면 i에서 남긴 조각의 긴 변을 남은 조각이 뒤 평면에서 더 잘게 나눠 T자 이음이 생긴다. 끝에 평면 위에 놓인 변마다
 * 그 평면 위의 정점 가운데 변 안쪽에 놓인 것을 끼워 넣고(T자 메우기), 아주 가까운 정점을 하나로 모아(뚜껑 교점과 쪼갠 교점)
 * 닫힌 그물로 낸다.
 */
export function subtractConvex(m: TriMesh, planes: Plane[], eps0: number): ClipResult | null {
  const w = weldMesh(m);
  const pos = w.pos;
  const tris0 = w.tris;
  const nv0 = pos.length / 3;
  if (!planes.length || !tris0.length) return null;
  // 원점에서 먼 좌표(형상을 세계 좌표로 쓴 파일)는 반올림 잡음이 커서 허용 거리를 좌표 크기에 맞춰 키운다
  let big = 0;
  for (let k = 0; k < pos.length; k++) big = Math.max(big, Math.abs(pos[k]!));
  const eps = Math.max(eps0, big * 1e-14);
  const dist = (pi: number, v: number) => {
    const p = planes[pi]!;
    return p.n[0] * pos[v * 3]! + p.n[1] * pos[v * 3 + 1]! + p.n[2] * pos[v * 3 + 2]! - p.c;
  };
  // 겹침 없음: 어느 한 평면 밖에 모든 정점이 있다
  for (let pi = 0; pi < planes.length; pi++) {
    let allOut = true;
    for (let v = 0; v < nv0 && allOut; v++) if (dist(pi, v) <= eps) allOut = false;
    if (allOut) return null;
  }
  const cls = (pi: number, v: number) => {
    const x = dist(pi, v);
    return x > eps ? 1 : x < -eps ? -1 : 0;
  };
  const K = 2 ** 26;
  const memo: Map<number, number>[] = planes.map(() => new Map());
  const crossing = (pi: number, a: number, b: number): number => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = lo * K + hi;
    const mm = memo[pi]!;
    const hit = mm.get(key);
    if (hit !== undefined) return hit;
    const da = dist(pi, lo);
    const db = dist(pi, hi);
    const t = da / (da - db);
    const id = pos.length / 3;
    pos.push(pos[lo * 3]! + (pos[hi * 3]! - pos[lo * 3]!) * t, pos[lo * 3 + 1]! + (pos[hi * 3 + 1]! - pos[lo * 3 + 1]!) * t, pos[lo * 3 + 2]! + (pos[hi * 3 + 2]! - pos[lo * 3 + 2]!) * t);
    mm.set(key, id);
    return id;
  };
  const face = planarFaces(pos, tris0, eps);
  const polys: number[][] = [];
  const polyFace: number[] = [];
  const touched = new Uint8Array(face.count);
  let changed = false;
  for (let t = 0; t < tris0.length; t += 3) {
    const f = face.of[t / 3]!;
    let poly = [tris0[t]!, tris0[t + 1]!, tris0[t + 2]!];
    let kept = false;
    for (let pi = 0; pi < planes.length; pi++) {
      let hasIn = false;
      let hasOut = false;
      for (let k = 0; k < poly.length; k++) {
        const x = dist(pi, poly[k]!);
        if (x > eps) hasOut = true;
        else if (x < -eps) hasIn = true;
      }
      if (!hasIn) {
        if (hasOut) {
          polys.push(poly);
          polyFace.push(f);
          kept = true;
          break;
        }
        continue; // 평면 위에 누운 조각: R 안으로
      }
      if (!hasOut) continue;
      const cs = poly.map((v) => cls(pi, v));
      const po: number[] = [];
      const pn: number[] = [];
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k]!, b = poly[(k + 1) % poly.length]!;
        const ca = cs[k]!, cb = cs[(k + 1) % poly.length]!;
        if (ca >= 0) po.push(a);
        if (ca <= 0) pn.push(a);
        if ((ca > 0 && cb < 0) || (ca < 0 && cb > 0)) {
          const x = crossing(pi, a, b);
          po.push(x);
          pn.push(x);
        }
      }
      if (po.length >= 3) {
        polys.push(po);
        polyFace.push(f);
      }
      poly = pn;
      changed = true;
      touched[f] = 1;
    }
    if (!kept) {
      changed = true;
      touched[f] = 1;
    }
  }
  if (!changed) return null;
  // 뚜껑 고리(정점 번호)
  let capsOk = true;
  const caps: { pi: number; rings: number[][] }[] = [];
  for (let pi = 0; pi < planes.length; pi++) {
    const r = capRings(pi, planes, tris0, nv0, dist, crossing, eps);
    if (!r.ok) capsOk = false;
    if (r.rings.length) caps.push({ pi, rings: r.rings });
  }
  // 쓰인 정점마다 놓인 평면(버린 조각의 교점은 보지 않는다)
  const nv = pos.length / 3;
  const used = new Uint8Array(nv);
  for (const poly of polys) for (const v of poly) used[v] = 1;
  for (const c of caps) for (const r of c.rings) for (const v of r) used[v] = 1;
  const onList: (number[] | undefined)[] = new Array(nv);
  for (let v = 0; v < nv; v++)
    if (used[v])
      for (let pi = 0; pi < planes.length; pi++)
        if (Math.abs(dist(pi, v)) <= eps) (onList[v] ??= []).push(pi);
  // 다른 셈으로 같은 자리에 생긴 정점(세 평면이 만나는 점, 앞 평면이 자른 변 토막과 원래 변에서 각각 구한 교점 — 쪼개기·뚜껑 자르기)을
  // 하나로: 조각 변이 서로 지워지고 T자 메우기가 맞는다. 그런 점은 새로 만든 교점뿐이라 그것만 x로 정렬해 훑는다
  const rep = new Int32Array(nv);
  for (let v = 0; v < nv; v++) rep[v] = v;
  const cand: number[] = [];
  for (let v = nv0; v < nv; v++) if (used[v]) cand.push(v);
  cand.sort((a, b) => pos[a * 3]! - pos[b * 3]!);
  const t2 = 16 * eps * eps;
  for (let i = 0; i < cand.length; i++) {
    const a = cand[i]!;
    if (rep[a] !== a) continue;
    for (let j = i + 1; j < cand.length; j++) {
      const b = cand[j]!;
      const dx = pos[b * 3]! - pos[a * 3]!;
      if (dx > 4 * eps) break;
      const dy = pos[b * 3 + 1]! - pos[a * 3 + 1]!, dz = pos[b * 3 + 2]! - pos[a * 3 + 2]!;
      if (rep[b] === b && dx * dx + dy * dy + dz * dz <= t2) rep[b] = a;
    }
  }
  const canon = (poly: number[]): number[] => {
    const out: number[] = [];
    for (const v of poly) {
      const r = rep[v]!;
      if (out[out.length - 1] !== r) out.push(r);
    }
    while (out.length > 1 && out[0] === out[out.length - 1]) out.pop();
    return out;
  };
  for (let i = 0; i < polys.length; i++) polys[i] = canon(polys[i]!);
  for (const c of caps) c.rings = c.rings.map(canon).filter((r) => r.length >= 3);
  // T자 메우기: 평면마다 놓인 대표 정점
  const onPlane: number[][] = planes.map(() => []);
  for (let v = 0; v < nv; v++) if (rep[v] === v) for (const pi of onList[v] ?? []) onPlane[pi]!.push(v);
  const fill = (poly: number[]): number[] => {
    let grew = false;
    const out: number[] = [];
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k]!, b = poly[(k + 1) % poly.length]!;
      out.push(a);
      const la = onList[a], lb = onList[b];
      if (!la || !lb) continue;
      let ins: [number, number][] | null = null;
      const e4 = eps * 4;
      const x0 = Math.min(pos[a * 3]!, pos[b * 3]!) - e4, x1 = Math.max(pos[a * 3]!, pos[b * 3]!) + e4;
      const y0 = Math.min(pos[a * 3 + 1]!, pos[b * 3 + 1]!) - e4, y1 = Math.max(pos[a * 3 + 1]!, pos[b * 3 + 1]!) + e4;
      const z0 = Math.min(pos[a * 3 + 2]!, pos[b * 3 + 2]!) - e4, z1 = Math.max(pos[a * 3 + 2]!, pos[b * 3 + 2]!) + e4;
      for (const pi of la) {
        if (!lb.includes(pi)) continue;
        for (const v of onPlane[pi]!) {
          if (v === a || v === b) continue;
          const vx = pos[v * 3]!, vy = pos[v * 3 + 1]!, vz = pos[v * 3 + 2]!;
          if (vx < x0 || vx > x1 || vy < y0 || vy > y1 || vz < z0 || vz > z1) continue;
          const t = onSegment(pos, a, b, v, eps);
          if (t > 0 && !(ins ??= []).some((x) => x[1] === v)) ins.push([t, v]);
        }
      }
      if (ins) {
        for (const [, v] of ins.sort((x, y) => x[0] - y[0])) out.push(v);
        grew = true;
      }
    }
    return grew ? out : poly;
  };
  const outTris: number[] = [];
  // 면마다: 손대지 않은 면은 원래 삼각형, 손댄 면은 조각들의 경계(안쪽 변은 서로 지워진다)를 고리로 이어 다시 삼각화
  const filled: number[][] = polys.map((poly, i) => {
    const f = fill(poly);
    if (f !== poly) touched[polyFace[i]!] = 1;
    return f;
  });
  const byFace = new Map<number, number[][]>();
  for (let i = 0; i < filled.length; i++) {
    const f = polyFace[i]!;
    if (!touched[f]) continue;
    let l = byFace.get(f);
    if (!l) byFace.set(f, (l = []));
    l.push(filled[i]!);
  }
  for (let t = 0; t < tris0.length; t += 3) if (!touched[face.of[t / 3]!]) outTris.push(rep[tris0[t]!]!, rep[tris0[t + 1]!]!, rep[tris0[t + 2]!]!);
  for (const [f, list] of byFace) {
    const n = face.normal[f];
    if (!n || !retriangulateFace(list, n, pos, eps, outTris)) for (const poly of list) triangulateConvex(poly, hasCollinear(pos, poly), pos, outTris);
  }
  // 뚜껑 삼각화: 평면 좌표로 투영(뚜껑 법선 −n)
  for (const { pi, rings } of caps) {
    const n = planes[pi]!.n;
    const ax: V3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const dn = ax[0] * n[0] + ax[1] * n[1] + ax[2] * n[2];
    let u: V3 = [ax[0] - n[0] * dn, ax[1] - n[1] * dn, ax[2] - n[2] * dn];
    const ul = Math.hypot(u[0], u[1], u[2]);
    u = [u[0] / ul, u[1] / ul, u[2] / ul];
    // v = (−n) × u — (u, v)가 −n 둘레 반시계
    const vv: V3 = [-(n[1] * u[2] - n[2] * u[1]), -(n[2] * u[0] - n[0] * u[2]), -(n[0] * u[1] - n[1] * u[0])];
    const prj: P2i[][] = rings.map((ring) =>
      fill(ring).map((id) => [pos[id * 3]! * u[0] + pos[id * 3 + 1]! * u[1] + pos[id * 3 + 2]! * u[2], pos[id * 3]! * vv[0] + pos[id * 3 + 1]! * vv[1] + pos[id * 3 + 2]! * vv[2], id] as P2i),
    );
    let span = 0;
    for (const r of prj) for (const p of r) span = Math.max(span, Math.abs(p[0]), Math.abs(p[1]));
    for (const reg of nestIdRings(prj, Math.max(eps * eps, span * span * 1e-18))) {
      const t = triangulateRegion(reg as unknown as Region);
      const ids = [...reg.outer, ...reg.holes.filter((h) => h.length >= 3).flat()].map((p) => p[2]);
      for (let k = 0; k < t.length; k += 3) outTris.push(ids[t[k]!]!, ids[t[k + 1]!]!, ids[t[k + 2]!]!);
    }
  }
  const fin = compact(pos, outTris);
  return { mesh: withCreaseNormals(fin.pos, fin.tris), capsOk };
}

/**
 * 같은 평면에서 변으로 이어진 삼각형끼리 한 면으로 묶는다(합집합 찾기). 면 번호·면 법선.
 * 넓이 0 삼각형은 홀로 둔다(법선 없음 — 다시 삼각화하지 않고 조각 그대로 낸다).
 */
function planarFaces(pos: number[], tris: number[], eps: number): { of: Int32Array; count: number; normal: (V3 | null)[] } {
  const nt = tris.length / 3;
  const parent = new Int32Array(nt);
  for (let i = 0; i < nt; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  const nrm: (V3 | null)[] = new Array(nt);
  const off = new Float64Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = tris[t * 3]! * 3, b = tris[t * 3 + 1]! * 3, c = tris[t * 3 + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    if (l > 0) {
      nrm[t] = [x / l, y / l, z / l];
      off[t] = (x * pos[a]! + y * pos[a + 1]! + z * pos[a + 2]!) / l;
    } else nrm[t] = null;
  }
  const K = 2 ** 26;
  const edge = new Map<number, number>();
  for (let t = 0; t < nt; t++) {
    const n0 = nrm[t];
    if (!n0) continue;
    for (let e = 0; e < 3; e++) {
      const a = tris[t * 3 + e]!, b = tris[t * 3 + ((e + 1) % 3)]!;
      // 이웃은 같은 변을 거꾸로 쓴다
      const other = edge.get(b * K + a);
      if (other !== undefined) {
        const n1 = nrm[other]!;
        if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] > 1 - 1e-12 && Math.abs(off[t]! - off[other]!) <= eps * 4) {
          const ra = find(t), rb = find(other);
          if (ra !== rb) parent[ra] = rb;
        }
      } else edge.set(a * K + b, t);
    }
  }
  const of = new Int32Array(nt);
  const ids = new Map<number, number>();
  const normal: (V3 | null)[] = [];
  for (let t = 0; t < nt; t++) {
    const r = find(t);
    let id = ids.get(r);
    if (id === undefined) {
      id = normal.length;
      ids.set(r, id);
      normal.push(nrm[r] ?? null);
    }
    of[t] = id;
  }
  return { of, count: normal.length, normal };
}

/** 한 면의 조각들 → 경계 고리 → 평면 좌표 삼각화(법선 n 쪽 반시계). 고리를 잇지 못하면 false */
function retriangulateFace(list: number[][], n: V3, pos: number[], eps: number, out: number[]): boolean {
  const K = 2 ** 26;
  const cnt = new Map<number, number>();
  for (const poly of list)
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k]!, b = poly[(k + 1) % poly.length]!;
      if (a === b) continue;
      cnt.set(a * K + b, (cnt.get(a * K + b) ?? 0) + 1);
    }
  const next = new Map<number, number[]>();
  let edges = 0;
  for (const [key, c] of cnt) {
    const a = Math.floor(key / K), b = key - a * K;
    const r = cnt.get(b * K + a) ?? 0;
    for (let i = 0; i < c - r; i++) {
      let l = next.get(a);
      if (!l) next.set(a, (l = []));
      l.push(b);
      edges++;
    }
  }
  if (!edges) return true; // 모두 지워졌다(면이 통째로 빠짐)
  const rings: number[][] = [];
  for (const start of [...next.keys()]) {
    while ((next.get(start)?.length ?? 0) > 0) {
      const ring = [start];
      let cur = next.get(start)!.pop()!;
      let guard = 0;
      while (cur !== start && guard++ <= edges) {
        ring.push(cur);
        const l = next.get(cur);
        if (!l || !l.length) return false;
        cur = l.pop()!;
      }
      if (cur !== start) return false;
      if (ring.length >= 3) rings.push(ring);
    }
  }
  const ax: V3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const dn = ax[0] * n[0] + ax[1] * n[1] + ax[2] * n[2];
  let u: V3 = [ax[0] - n[0] * dn, ax[1] - n[1] * dn, ax[2] - n[2] * dn];
  const ul = Math.hypot(u[0], u[1], u[2]);
  u = [u[0] / ul, u[1] / ul, u[2] / ul];
  const v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const prj: P2i[][] = rings.map((r) => r.map((id) => [pos[id * 3]! * u[0] + pos[id * 3 + 1]! * u[1] + pos[id * 3 + 2]! * u[2], pos[id * 3]! * v[0] + pos[id * 3 + 1]! * v[1] + pos[id * 3 + 2]! * v[2], id] as P2i));
  let span = 0;
  for (const r of prj) for (const p of r) span = Math.max(span, Math.abs(p[0]), Math.abs(p[1]));
  const before = out.length;
  for (const reg of nestIdRings(prj, Math.max(eps * eps, span * span * 1e-18))) {
    const t = triangulateRegion(reg as unknown as Region);
    if (!t.length) {
      out.length = before;
      return false;
    }
    const ids = [...reg.outer, ...reg.holes.filter((h) => h.length >= 3).flat()].map((p) => p[2]);
    for (let k = 0; k < t.length; k += 3) out.push(ids[t[k]!]!, ids[t[k + 1]!]!, ids[t[k + 2]!]!);
  }
  return true;
}

/** v가 선분 ab 안쪽(끝점에서 떨어진 곳)에 놓였으면 그 비율(0~1), 아니면 −1 */
function onSegment(pos: number[], a: number, b: number, v: number, eps: number): number {
  const ax = pos[a * 3]!, ay = pos[a * 3 + 1]!, az = pos[a * 3 + 2]!;
  const dx = pos[b * 3]! - ax, dy = pos[b * 3 + 1]! - ay, dz = pos[b * 3 + 2]! - az;
  const l2 = dx * dx + dy * dy + dz * dz;
  if (!(l2 > 0)) return -1;
  const vx = pos[v * 3]! - ax, vy = pos[v * 3 + 1]! - ay, vz = pos[v * 3 + 2]! - az;
  const t = (vx * dx + vy * dy + vz * dz) / l2;
  const l = Math.sqrt(l2);
  if (t * l <= eps * 4 || (1 - t) * l <= eps * 4) return -1;
  const ex = vx - dx * t, ey = vy - dy * t, ez = vz - dz * t;
  return ex * ex + ey * ey + ez * ez <= eps * eps * 16 ? t : -1;
}

function hasCollinear(pos: number[], poly: number[]): boolean {
  if (poly.length <= 3) return false;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[(k + poly.length - 1) % poly.length]! * 3, b = poly[k]! * 3, c = poly[(k + 1) % poly.length]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[b]!, vy = pos[c + 1]! - pos[b + 1]!, vz = pos[c + 2]! - pos[b + 2]!;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const l = (ux * ux + uy * uy + uz * uz) * (vx * vx + vy * vy + vz * vz);
    if (cx * cx + cy * cy + cz * cz <= 1e-18 * l) return true;
  }
  return false;
}

/** 볼록 다각형 삼각화: 한 직선 위 점이 있으면 무게 중심을 꼭짓점으로(넓이 0 삼각형 없이), 아니면 부채꼴 */
function triangulateConvex(poly: number[], center: boolean, pos: number[], out: number[]): void {
  if (poly.length < 3) return;
  if (!center || poly.length === 3) {
    for (let k = 1; k + 1 < poly.length; k++) {
      const a = poly[0]!, b = poly[k]!, c = poly[k + 1]!;
      if (a !== b && b !== c && c !== a) out.push(a, b, c);
    }
    return;
  }
  let x = 0, y = 0, z = 0;
  for (const v of poly) {
    x += pos[v * 3]!;
    y += pos[v * 3 + 1]!;
    z += pos[v * 3 + 2]!;
  }
  const c = pos.length / 3;
  pos.push(x / poly.length, y / poly.length, z / poly.length);
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k]!, b = poly[(k + 1) % poly.length]!;
    if (a !== b) out.push(c, a, b);
  }
}

/** 쓰인 정점만 남기고 번호를 다시 매긴다(같은 정점 둘을 가진 삼각형은 뺀다) */
function compact(pos: number[], tris: number[]): { pos: number[]; tris: number[] } {
  const map = new Int32Array(pos.length / 3).fill(-1);
  const out: number[] = [];
  const T: number[] = [];
  for (let k = 0; k + 2 < tris.length; k += 3) {
    const a = tris[k]!, b = tris[k + 1]!, c = tris[k + 2]!;
    if (a === b || b === c || c === a) continue;
    for (const v of [a, b, c]) {
      if (map[v]! < 0) {
        map[v] = out.length / 3;
        out.push(pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!);
      }
      T.push(map[v]!);
    }
  }
  return { pos: out, tris: T };
}

/** A ∩ R: 평면마다 바깥 반공간을 빼 나간다 */
export function intersectConvex(m: TriMesh, planes: Plane[], eps: number): ClipResult {
  let cur = m;
  let ok = true;
  for (const p of planes) {
    const r = subtractConvex(cur, [flipPlane(p)], eps);
    if (!r) continue;
    cur = r.mesh;
    if (!r.capsOk) ok = false;
  }
  return { mesh: cur, capsOk: ok };
}

type P2i = [number, number, number];

/** 평면 pi에서 원래 A의 단면 고리를 잇고 다른 평면들의 반공간으로 잘라(3D) 정점 번호 고리로 */
function capRings(
  pi: number,
  planes: Plane[],
  tris: number[],
  nv0: number,
  dist: (pi: number, v: number) => number,
  crossing: (pi: number, a: number, b: number) => number,
  eps: number,
): { rings: number[][]; ok: boolean } {
  // 원래 A의 단면 선분: 위 점은 안(−)으로 — 쪼개기와 같은 규칙
  const sgn = (v: number) => (dist(pi, v) > eps ? 1 : -1);
  const on = (v: number) => Math.abs(dist(pi, v)) <= eps;
  const pointOf = (a: number, b: number): number => {
    // 바뀌는 변: 안쪽 끝이 「위」 점이면 그 점, 아니면 교점
    const inner = sgn(a) < 0 ? a : b;
    if (on(inner)) return inner;
    return crossing(pi, a, b);
  };
  const adj = new Map<number, number[]>();
  const link = (x: number, y: number) => {
    let l = adj.get(x);
    if (!l) adj.set(x, (l = []));
    l.push(y);
  };
  for (let t = 0; t < tris.length; t += 3) {
    const v = [tris[t]!, tris[t + 1]!, tris[t + 2]!];
    if (v.some((x) => x >= nv0)) continue;
    const s = v.map(sgn);
    if (s[0] === s[1] && s[1] === s[2]) continue;
    const pts: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = v[k]!, b = v[(k + 1) % 3]!;
      if (s[k] !== s[(k + 1) % 3]) pts.push(pointOf(a, b));
    }
    if (pts.length !== 2 || pts[0] === pts[1]) continue;
    link(pts[0]!, pts[1]!);
    link(pts[1]!, pts[0]!);
  }
  if (!adj.size) return { rings: [], ok: true };
  // 고리 잇기
  let ok = true;
  const seen = new Set<number>();
  const loops: number[][] = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop = [start];
    seen.add(start);
    let prev = -1;
    let cur = start;
    let closed = false;
    for (let guard = 0; guard < adj.size + 2; guard++) {
      const nb = adj.get(cur)!;
      if (nb.length !== 2) ok = false;
      const next = nb.find((x) => x !== prev && (!seen.has(x) || (x === start && loop.length > 2))) ?? -1;
      if (next < 0) break;
      if (next === start) {
        closed = true;
        break;
      }
      loop.push(next);
      seen.add(next);
      prev = cur;
      cur = next;
    }
    if (closed && loop.length >= 3) loops.push(loop);
    else ok = false;
  }
  const rings: number[][] = [];
  for (const loop of loops) {
    let poly = loop;
    for (let pj = 0; pj < planes.length && poly.length >= 3; pj++) {
      if (pj === pi) continue;
      poly = clipPolygon(poly, pj, dist, crossing, eps);
    }
    if (poly.length >= 3) rings.push(poly);
  }
  return { rings, ok };
}

/** 정점 번호 다각형을 반공간 pj(d ≤ eps)로 자른다. 교점은 쪼개기와 같은 기억표(crossing)를 써서 같은 정점이 된다 */
function clipPolygon(poly: number[], pj: number, dist: (pi: number, v: number) => number, crossing: (pi: number, a: number, b: number) => number, eps: number): number[] {
  const ds = poly.map((v) => dist(pj, v));
  if (ds.every((d) => d <= eps)) return poly;
  const out: number[] = [];
  const n = poly.length;
  for (let k = 0; k < n; k++) {
    const a = poly[k]!, b = poly[(k + 1) % n]!;
    const da = ds[k]!, db = ds[(k + 1) % n]!;
    if (da <= eps) out.push(a);
    // 밖(> eps)과 안(< −eps) 사이만 교점 — 「위」 점이 끝이면 그 점이 곧 교점
    if ((da > eps && db < -eps) || (da < -eps && db > eps)) out.push(crossing(pj, a, b));
  }
  return out;
}

interface IdRegion {
  outer: P2i[];
  holes: P2i[][];
}

/** mesh.nestRings와 같은 홀짝 묶기(점에 정점 번호를 달고) */
function nestIdRings(rings: P2i[][], minArea: number): IdRegion[] {
  const rs = rings
    .map((r) => ({ r, a: area2(r as unknown as P2[]) }))
    .filter((x) => Math.abs(x.a) > minArea)
    .sort((x, y) => Math.abs(y.a) - Math.abs(x.a));
  const regions: IdRegion[] = [];
  const owner: (IdRegion | null)[] = [];
  for (let i = 0; i < rs.length; i++) {
    const { r, a } = rs[i]!;
    const probe = probeOf(r);
    let d = 0;
    let parent = -1;
    for (let j = 0; j < i; j++)
      if (inRing(probe[0], probe[1], rs[j]!.r)) {
        d++;
        if (parent < 0 || Math.abs(rs[j]!.a) < Math.abs(rs[parent]!.a)) parent = j;
      }
    if (d % 2 === 0) {
      const reg: IdRegion = { outer: a < 0 ? r.slice().reverse() : r, holes: [] };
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

function inRing(x: number, y: number, ring: P2i[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function probeOf(r: P2i[]): [number, number] {
  const a = area2(r as unknown as P2[]);
  const s = Math.sign(a) || 1;
  let best: [number, number] = [r[0]![0], r[0]![1]];
  let bl = -1;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > bl) {
      bl = l;
      const e = Math.min(l * 1e-3, Math.sqrt(Math.abs(a)) * 1e-4) || 1e-12;
      best = [(p[0] + q[0]) / 2 + (-(q[1] - p[1]) / (l || 1)) * s * e, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / (l || 1)) * s * e];
    }
  }
  return best;
}

/** 볼록 그물 → 평면들(볼록이 아니면 null). 같은 평면 삼각형은 하나로 */
export function convexPlanes(m: TriMesh, eps: number): Plane[] | null {
  const w = weldMesh(m);
  const pos = w.pos;
  const planes: Plane[] = [];
  let size = 0;
  for (let k = 0; k < pos.length; k++) size = Math.max(size, Math.abs(pos[k]!));
  const tolN = 1e-9;
  for (let t = 0; t < w.tris.length; t += 3) {
    const a = w.tris[t]! * 3, b = w.tris[t + 1]! * 3, c = w.tris[t + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (!(l > 1e-12 * (size * size || 1))) continue;
    nx /= l;
    ny /= l;
    nz /= l;
    const cc = nx * pos[a]! + ny * pos[a + 1]! + nz * pos[a + 2]!;
    if (planes.some((p) => Math.abs(p.n[0] - nx) < tolN && Math.abs(p.n[1] - ny) < tolN && Math.abs(p.n[2] - nz) < tolN && Math.abs(p.c - cc) <= eps * 10)) continue;
    planes.push({ n: [nx, ny, nz], c: cc });
  }
  if (planes.length < 4) return null;
  const tol = Math.max(eps * 10, size * 1e-9);
  for (const p of planes)
    for (let v = 0; v < pos.length; v += 3) if (p.n[0] * pos[v]! + p.n[1] * pos[v + 1]! + p.n[2] * pos[v + 2]! - p.c > tol) return null;
  return planes;
}

/** 단순 다각형(구멍 없음, 반시계)을 볼록 조각들로(삼각화 뒤 이웃끼리 볼록이 유지되면 합친다 — Hertel–Mehlhorn) */
export function convexPartition(ring: P2[]): P2[][] {
  if (isConvex(ring)) return [ring];
  const t = triangulateRegion({ outer: ring, holes: [] });
  let polys: number[][] = [];
  for (let k = 0; k < t.length; k += 3) polys.push([t[k]!, t[k + 1]!, t[k + 2]!]);
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < polys.length; i++)
      for (let j = i + 1; j < polys.length; j++) {
        const m = mergeShared(polys[i]!, polys[j]!);
        if (m && isConvex(m.map((k) => ring[k]!))) {
          polys[i] = m;
          polys = polys.filter((_, x) => x !== j);
          merged = true;
          break outer;
        }
      }
  }
  return polys.map((p) => p.map((k) => ring[k]!));
}

function mergeShared(a: number[], b: number[]): number[] | null {
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!, q = a[(i + 1) % a.length]!;
    for (let j = 0; j < b.length; j++) {
      if (b[j] === q && b[(j + 1) % b.length] === p) {
        // a: … p q …, b: … q p … → a의 q부터 p까지 + b의 p 다음부터 q 앞까지
        const out: number[] = [];
        for (let k = 0; k < a.length; k++) out.push(a[(i + 1 + k) % a.length]!);
        for (let k = 2; k < b.length; k++) out.push(b[(j + k) % b.length]!);
        return out;
      }
    }
  }
  return null;
}

export function isConvex(r: P2[]): boolean {
  const n = r.length;
  if (n < 3) return false;
  const s = Math.sign(area2(r));
  let span = 0;
  for (const p of r) span = Math.max(span, Math.abs(p[0]), Math.abs(p[1]));
  const tol = span * span * 1e-12;
  for (let i = 0; i < n; i++) {
    const a = r[i]!, b = r[(i + 1) % n]!, c = r[(i + 2) % n]!;
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cr * s < -tol) return false;
  }
  return true;
}
