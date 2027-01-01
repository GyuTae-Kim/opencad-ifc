/**
 * 그물에서 영역 빼기(A − R)와 볼록 영역과의 교집합. R은 볼록 껍질(평면 반공간들의 교집합)에서 남길 볼록 덩이들을 뺀 것이다.
 *
 * 1. A의 삼각형을 R의 평면 차례로 나눈다: 평면 i 밖으로 나간 조각은 남기고(이미 R 밖), 안쪽 조각만 다음 평면으로 넘긴다.
 *    모든 평면 안쪽에 남은 조각(= A ∩ R의 겉면)은 버린다. A − R = ∪ᵢ (A ∩ in₁…in₍ᵢ₋₁₎ ∩ outᵢ)라 겹치는 조각이 없다.
 * 2. 잘린 자리를 막는다: 평면 i마다 원래 A의 단면 고리를 이어 다른 평면들의 반공간으로 자르고(3D Sutherland–Hodgman),
 *    고리를 포함 관계로 묶어 삼각화한다. 뚜껑 법선은 −nᵢ(R 안쪽 — 남은 재료 바깥).
 * 3. 오목하거나 속이 빈 단면은 껍질 안에 남길 덩이(관의 심, ㄷ자의 오목한 데)가 있다(30차): 1에서 껍질 안에 남은 조각을 덩이마다 잘라 도로 살리고,
 *    덩이의 평면에도 뚜껑을 만든다. 껍질과 덩이, 덩이와 덩이가 같은 평면에서 맞닿은 자리는 뚜껑 둘의 겹친 만큼이 서로 지워져 한 몸으로 이어진다.
 *    조각을 하나씩 차례로 빼면 두 조각이 꼭짓점 하나로 맞닿은 중간 그물에서 단면 고리를 잇지 못해 열린 그물이 되었다.
 *
 * 점 분류는 거리 d = n·x − c가 eps보다 크면 밖, −eps보다 작으면 안, 그 사이는 「위」. 위 점은 R 안으로 친다 —
 * R을 eps만큼 키운 것과 같아, R 면과 같은 평면에 놓인 A의 면(벽 아랫면과 같은 높이의 문 개구부 등)이 얇은 막으로 남지 않는다.
 * 한 변의 교점은 (평면, 작은 번호, 큰 번호)로 기억해 이웃 삼각형과 단면 고리가 같은 정점을 쓴다.
 */
import type { Rgba } from '../../../contracts';
import type { V3 } from '../../../kernel/math';
import { bounds, mainTint, type Region, triangulateRegion, type TriMesh, weldMesh, withCreaseNormals } from '../mesh';
import { area2, farEps, type P2 } from '../util';

/** 반공간 n·x ≤ c(n은 R 바깥쪽 단위 법선) */
export interface Plane {
  n: V3;
  c: number;
}

/** 빼는 영역: shell의 평면들 안쪽에서 keep의 볼록 덩이들을 뺀 것. 번호 i는 planes[i], ~i는 그 평면을 뒤집은 것(안쪽 = n·x ≥ c) */
export interface CutRegion {
  planes: Plane[];
  shell: number[];
  keep: number[][];
}

/** 볼록 다면체의 면: 바깥 법선이 planes[i]와 같으면 i, 반대면 ~i. ring은 그 평면 위의 볼록 고리 */
export interface Facet {
  ref: number;
  ring: V3[];
}

/** 자르다가 시간 예산을 넘겼다(subtractRegion·meshCells가 던진다) */
export const OUT_OF_TIME = new Error('time-budget');

/** 볼록 영역 하나 */
export function convexRegion(planes: Plane[]): CutRegion {
  return { planes, shell: planes.map((_, i) => i), keep: [] };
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
 *
 * surface(31차)는 R의 겉면이다. 주면 뚜껑과 함께 그 평면에서 더한다: 뚜껑이 난 자리는 지워지고 A 밖에 드러난 겉면만 남아 A와 R이 한 몸이 된다(합집합).
 * over가 참이 되면 OUT_OF_TIME을 던진다.
 *
 * 면마다 색이 다른 A(TriMesh.tint)는 색이 다른 면을 한 면으로 묶지 않고, 낸 삼각형마다 제 면의 색을 준다(32차). 새로 생긴 면에는
 * 색을 정한 글이 명세에 없어 A에서 가장 넓게 쓴 색(번호가 없는 면은 항목 색으로 친다)을 준다.
 *
 * near(113차)는 R의 상자다. 주면 거기 닿지 않는 면은 나누지 않고 그대로 낸다: 앞서 판 홈들의 옆면과 바닥을 홈 하나를 팔 때마다 다시 나누지 않는다.
 * 그런 면과 맞댄 변에 이웃 면을 나누며 생긴 점은 곧은 변의 가운데라 끝에서 빠진다. 빠지지 않을 수 있으면(고리를 잇지 못한 면 · 넓이가 0인 조각) 모든 면을 나눠 다시 자른다.
 * 그렇게 낸 것이 닫히지 않거나 빼기 전보다 커졌어도 모든 면을 나눠 다시 자른다: 빠른 길이 틀려도 틀린 형상은 나가지 않는다
 */
export function subtractRegion(m: TriMesh, region: CutRegion, eps0: number, surface: Facet[] = [], over?: () => boolean, near?: readonly [V3, V3]): ClipResult | null {
  const { planes, shell, keep } = region;
  const dropped = m.tint ? new Set<number>() : undefined;
  const w = weldMesh(m, dropped);
  const tint = m.tint?.filter((_, t) => !dropped!.has(t));
  const pos = w.pos;
  const tris0 = w.tris;
  const nv0 = pos.length / 3;
  if (!planes.length || !tris0.length) return null;
  // 원점에서 먼 좌표(형상을 세계 좌표로 쓴 파일)는 반올림 잡음이 커서 허용 거리를 좌표 크기에 맞춰 키운다
  const eps = farEps(eps0, pos);
  const far = (p: Plane, v: number) => p.n[0] * pos[v * 3]! + p.n[1] * pos[v * 3 + 1]! + p.n[2] * pos[v * 3 + 2]! - p.c;
  /** 평면마다 A의 정점까지의 거리. 쪼개기와 뚜껑이 같은 짝을 여러 번 묻는다(113차) */
  const known: (Float64Array | undefined)[] = new Array(planes.length);
  const dist = (pi: number, v: number) => {
    if (v >= nv0) return far(planes[pi]!, v);
    let d = known[pi];
    if (!d) {
      d = known[pi] = new Float64Array(nv0);
      for (let k = 0; k < nv0; k++) d[k] = far(planes[pi]!, k);
    }
    return d[v]!;
  };
  /** 부호 있는 번호(i 또는 ~i)의 거리 — 안쪽이 음수 */
  const side = (ref: number, v: number) => (ref >= 0 ? dist(ref, v) : -dist(~ref, v));
  // 겹침 없음: 껍질의 어느 한 평면 밖에 모든 정점이 있다
  for (const pi of shell) {
    let allOut = true;
    for (let v = 0; v < nv0 && allOut; v++) if (dist(pi, v) <= eps) allOut = false;
    if (allOut) return null;
  }
  const cls = (pi: number, v: number) => {
    const x = dist(pi, v);
    return x > eps ? 1 : x < -eps ? -1 : 0;
  };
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
  const face = planarFaces(pos, tris0, eps, tint);
  const polys: number[][] = [];
  const polyFace: number[] = [];
  const touched = new Uint8Array(face.count);
  // 처음부터 열린 그물은 낸 것이 맞는지 볼 수 없어 모든 면을 나눈다
  const away = near && paired(tris0) && farFaces(pos, tris0, face, near, 16 * eps);
  /** 버린 조각이 있는지(나누기만 하고 모두 남았으면 A의 겉은 그대로다) */
  let changed = false;
  for (let t = 0; t < tris0.length; t += 3) {
    if (over?.()) throw OUT_OF_TIME;
    const f = face.of[t / 3]!;
    if (away && away[f]) continue;
    const tri = [tris0[t]!, tris0[t + 1]!, tris0[t + 2]!];
    let poly = tri;
    let kept = false;
    for (const pi of shell) {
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
      touched[f] = 1;
    }
    if (kept) continue;
    // 껍질 안에 남은 조각에서 덩이 안에 드는 만큼은 살린다. 덩이의 평면에 놓인 면은 버리고 그 덩이의 뚜껑이 다시 만든다
    for (const core of keep) {
      let q = poly;
      for (const ref of core) {
        if (!q.some((v) => side(ref, v) < -eps)) q = [];
        else q = clipPolygon(q, ref, side, crossing, eps);
        if (q.length < 3) break;
      }
      if (q.length < 3) continue;
      polys.push(q);
      polyFace.push(f);
      kept = q === tri; // 원래 삼각형이 통째로 한 덩이 안
      if (kept) break;
    }
    if (!kept) {
      changed = true;
      touched[f] = 1;
    }
  }
  // 뚜껑 고리(정점 번호): 껍질의 단면과, 같은 평면에 놓인 덩이의 단면(flip: 덩이의 바깥 법선이 +n이라 뚜껑이 껍질 것과 반대쪽을 본다)
  let capsOk = true;
  const section = (ref: number, others: number[], d: (v: number) => number): number[][] => {
    const r = capRings(ref, others, tris0, nv0, d, side, crossing, eps);
    if (!r.ok) capsOk = false;
    return r.rings;
  };
  const caps: { pi: number; rings: number[][]; kept: { rings: number[][]; flip: boolean }[] }[] = [];
  for (let pi = 0; pi < planes.length; pi++) {
    if (over?.()) throw OUT_OF_TIME;
    const rings = shell.includes(pi) ? section(pi, shell, (v) => dist(pi, v)) : [];
    const kept: { rings: number[][]; flip: boolean }[] = [];
    for (const core of keep)
      for (const ref of core)
        if (ref === pi || ref === ~pi) {
          const r = section(ref, core, (v) => -side(ref, v));
          if (r.length) kept.push({ rings: r, flip: ref >= 0 });
        }
    for (const { ref, ring } of surface) if (ref === pi || ref === ~pi) kept.push({ rings: [ring.map((p) => pos.push(p[0], p[1], p[2]) / 3 - 1)], flip: ref >= 0 });
    if (rings.length || kept.length) caps.push({ pi, rings, kept });
  }
  // 쓰인 정점마다 놓인 평면(버린 조각의 교점은 보지 않는다)
  const nv = pos.length / 3;
  const used = new Uint8Array(nv);
  for (const poly of polys) for (const v of poly) used[v] = 1;
  for (const c of caps) for (const rings of [c.rings, ...c.kept.map((k) => k.rings)]) for (const r of rings) for (const v of r) used[v] = 1;
  const onList: (number[] | undefined)[] = new Array(nv);
  for (let v = 0; v < nv; v++)
    if (used[v])
      for (let pi = 0; pi < planes.length; pi++)
        if (Math.abs(dist(pi, v)) <= eps) (onList[v] ??= []).push(pi);
  // 다른 셈으로 같은 자리에 생긴 정점(세 평면이 만나는 점, 앞 평면이 자른 변 토막과 원래 변에서 각각 구한 교점 — 쪼개기·뚜껑 자르기)을
  // 하나로: 조각 변이 서로 지워지고 T자 메우기가 맞는다. 짝의 한쪽은 늘 새로 만든 교점이고, 다른 쪽은 R의 평면에 놓인 원래 정점일 수 있다(57차 — 앞 개구부와
  // 모서리를 나누는 개구부. R의 겉면을 붙일 때는 모두). 그런 점만 한 방향으로 정렬해 훑는다. 축에 비스듬한 방향이라 한 면(x = 일정)에 늘어선 정점들도 서로 떨어진다
  const rep = new Int32Array(nv);
  for (let v = 0; v < nv; v++) rep[v] = v;
  const cand: number[] = [];
  for (let v = 0; v < nv; v++) if (used[v] && (v >= nv0 || onList[v] || surface.length)) cand.push(v);
  const along = new Float64Array(nv);
  for (const v of cand) along[v] = 0.41329 * pos[v * 3]! + 0.71274 * pos[v * 3 + 1]! + 0.56311 * pos[v * 3 + 2]!; // 길이 1 아래라 두 점의 거리보다 멀어지지 않는다
  cand.sort((a, b) => along[a]! - along[b]!);
  const t2 = 16 * eps * eps;
  const rootOf = (v: number): number => {
    while (rep[v] !== v) v = rep[v]!;
    return v;
  };
  for (let i = 0; i < cand.length; i++) {
    const a = cand[i]!;
    for (let j = i + 1; j < cand.length; j++) {
      const b = cand[j]!;
      if (along[b]! - along[a]! > 4 * eps) break;
      const dx = pos[b * 3]! - pos[a * 3]!, dy = pos[b * 3 + 1]! - pos[a * 3 + 1]!, dz = pos[b * 3 + 2]! - pos[a * 3 + 2]!;
      if ((a < nv0 && b < nv0) || dx * dx + dy * dy + dz * dz > t2) continue;
      // 원래 정점이 있으면 그것으로 모은다(손대지 않은 면이 그 정점을 쓰고, 아래 corner도 원래 정점은 빼지 않는다)
      const ra = rootOf(a), rb = rootOf(b);
      if (ra === rb || (ra < nv0 && rb < nv0)) continue;
      if (rb < nv0 || (ra >= nv0 && pos[rb * 3]! < pos[ra * 3]!)) rep[ra] = rb;
      else rep[rb] = ra;
    }
  }
  for (const v of cand) rep[v] = rootOf(v);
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
  for (const c of caps) for (const o of [c, ...c.kept]) o.rings = o.rings.map(canon).filter((r) => r.length >= 3);
  // T자 메우기: 평면마다 놓인 대표 정점(along의 차례 — 변마다 두 끝 사이에 든 것만 본다. 113차: 전에는 변마다 그 평면의 정점을 모두 봐, 바닥이 한 평면에
  // 놓인 홈이 여럿이면 홈 하나를 팔 때마다 정점 수의 제곱만큼 걸렸다)
  const onPlane: number[][] = planes.map(() => []);
  for (const v of cand) if (rep[v] === v) for (const pi of onList[v] ?? []) onPlane[pi]!.push(v);
  /** list(along의 차례)에서 along이 x보다 작지 않은 첫 자리 */
  const from = (list: number[], x: number): number => {
    let [lo, hi] = [0, list.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (along[list[mid]!]! < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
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
      const s0 = Math.min(along[a]!, along[b]!) - e4, s1 = Math.max(along[a]!, along[b]!) + e4;
      for (const pi of la) {
        if (!lb.includes(pi)) continue;
        const list = onPlane[pi]!;
        for (let i = from(list, s0); i < list.length; i++) {
          const v = list[i]!;
          if (along[v]! > s1) break;
          if (v === a || v === b) continue;
          const vx = pos[v * 3]!, vy = pos[v * 3 + 1]!, vz = pos[v * 3 + 2]!;
          if (vx < x0 || vx > x1 || vy < y0 || vy > y1 || vz < z0 || vz > z1) continue;
          const t = onSegment(pos, a, b, v, eps);
          if (t > 0 && !(ins ??= []).some((x) => x[1] === v)) ins.push([t, v]);
        }
      }
      if (ins) {
        for (const [, v] of ins.sort((x, y) => x[0] - y[0] || x[1] - y[1])) out.push(v);
        grew = true;
      }
    }
    return grew ? out : poly;
  };
  /**
   * 단면 고리들에서 서로 반대로 지나는 변을 지운다(57차). 앞 개구부가 이미 뚫어 놓은 자리에 걸치면 바깥 고리와 구멍을 하나씩 자른 것이 같은 변을 반대로 지난다
   * (통째로 그 자리에 들면 두 고리가 똑같다). 그대로 두면 폭 0인 자리가 남아 삼각화하지 못한다
   */
  const settle = (rings: number[][]): number[][] => {
    const list = rings.map(fill);
    const cnt = edgesOf(list);
    let twice = false;
    for (const [key, c] of cnt) if (c > 1 || cnt.has((key % K) * K + Math.floor(key / K))) twice = true;
    if (!twice) return list;
    const r = traceRings(cnt);
    return r.ok ? r.rings : list;
  };
  for (const c of caps) for (const o of [c, ...c.kept]) o.rings = settle(o.rings);
  const drawn = caps.filter((c) => c.rings.length || c.kept.some((k) => k.rings.length));
  // 겉면이 하나도 안 걸려도 뚜껑이 있으면 R이 재료 속에 통째로 든 빈 칸이다. 뚜껑도 없으면 뺄 것이 없다(이미 빈 자리에 든 개구부)
  if (!changed && !drawn.length) return null;
  const outTris: number[] = [];
  /** 낸 삼각형마다 색 */
  const outTint: (Rgba | null)[] | undefined = tint && [];
  const faceTint: (Rgba | null)[] = [];
  tint?.forEach((c, t) => (faceTint[face.of[t]!] = c));
  const fresh = tint ? mainTint(m, true) : null;
  // 면마다: 손대지 않은 면은 원래 삼각형, 손댄 면은 조각들의 경계(안쪽 변은 서로 지워진다)를 고리로 이어 다시 삼각화. 뚜껑도 그 평면에서 삼각화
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
  /** 손대지 않은 넓이 0인 삼각형이 outTris에 놓인 자리 */
  const still: number[] = [];
  for (let t = 0; t < tris0.length; t += 3)
    if (!touched[face.of[t / 3]!]) {
      if (!face.normal[face.of[t / 3]!]) still.push(outTris.length);
      outTris.push(rep[tris0[t]!]!, rep[tris0[t + 1]!]!, rep[tris0[t + 2]!]!);
      outTint?.push(tint![t / 3]!);
    }
  /** 다시 삼각화할 자리: 손댄 면(pieces가 있음)과 뚜껑. 고리를 잇지 못한 면은 n이 없다(조각 그대로 낸다) */
  const patches: { n: V3 | null; rings: number[][]; signed: boolean; pieces: number[][] | null; tint: Rgba | null; thin?: boolean }[] = [];
  for (const [f, list] of byFace) {
    const n = face.normal[f];
    const r = n ? traceRings(edgesOf(list)) : null;
    patches.push({ n: r?.ok ? n! : null, rings: r?.ok ? r.rings : [], signed: false, pieces: list, tint: faceTint[f] ?? null, thin: !n });
  }
  for (const { pi, rings, kept } of drawn) {
    const N = flipPlane(planes[pi]!).n; // 뚜껑 법선 −n
    if (!kept.length) {
      patches.push({ n: N, rings, signed: false, pieces: null, tint: fresh });
      continue;
    }
    // 껍질의 뚜껑과 덩이의 뚜껑을 방향 있는 변으로 더한다: 겹친 만큼은 변이 서로 지워지고 드러난 자리만 남는다
    const list: number[][] = [];
    for (const { rings: rs, flip } of [{ rings, flip: false }, ...kept])
      for (const reg of idRegions(rs, N, pos, eps))
        for (const r of [reg.outer, ...reg.holes]) {
          const ids = r.map((p) => p[2]);
          list.push(flip ? ids.reverse() : ids);
        }
    const r = traceRings(edgesOf(list));
    if (r.ok) patches.push({ n: N, rings: r.rings, signed: true, pieces: null, tint: fresh });
    else capsOk = false;
  }
  const all = (): ClipResult | null => subtractRegion(m, region, eps0, surface, over);
  if (away && away.includes(1) && patches.some((p) => !p.n && p.pieces?.some((x) => x.length > 3 || x.some((v) => v >= nv0)))) return all();
  // 넓이가 0인 조각의 두 쪽이 한 면이면, 그 면의 고리에서 넓이가 없어 버리는 자리를 그 조각이 메우고 있었다: 함께 버린다(108차)
  const thin = patches.filter((p) => p.thin);
  if (thin.length || still.length) {
    // 먼 좌표에서는 한 줄에 놓인 고리의 넓이가 반올림만큼 남아 버려지지 않는다. 그 고리가 반올림으로 거꾸로 돌면 조각과 같은 쪽을 보아 겉이 열린다: 조각과 변을 모두 거꾸로 맞댄 것은 함께 버린다(127차)
    const zero = [...still.map((t) => outTris.slice(t, t + 3)), ...thin.flatMap((p) => p.pieces!)];
    const lean = patches.flatMap((p) => (p.n && p.pieces ? p.rings.filter((r) => slim(r, p.n!, pos, eps)) : []));
    const shut = lean.length ? closedGroups([...zero, ...lean]) : null;
    if (shut?.size) {
      still.forEach((t, i) => shut.has(i) && outTris.fill(outTris[t]!, t, t + 3));
      const out = new Set([...shut].map((i) => [...zero, ...lean][i]));
      for (const p of patches) [p.rings, p.pieces] = [p.rings.filter((r) => !out.has(r)), p.thin ? p.pieces!.filter((x) => !out.has(x)) : p.pieces];
    }
    const slits: number[][] = [];
    for (const p of patches) if (p.n && p.pieces) idRegions(p.rings, p.n, pos, eps, slits);
    const list = [...still.map((t) => outTris.slice(t, t + 3)), ...thin.flatMap((p) => p.pieces!)];
    const gone = idle(list, slits);
    // 정점이 같은 삼각형은 끝에서 빠진다(compact)
    still.forEach((t, i) => gone.has(i) && outTris.fill(outTris[t]!, t, t + 3));
    const idles = new Set([...gone].map((i) => list[i]));
    if (gone.size) for (const p of thin) p.pieces = p.pieces!.filter((x) => !idles.has(x));
  }
  // 새로 생긴 정점 가운데 지나는 고리마다 곧은 변 가운데에 놓인 것은 뺀다(31차 — 조각을 나누다 원래 면의 바깥 변까지 찍은 점이다.
  // 두면 개구부를 뺄 때마다 삼각형이 불어 다음 빼기가 느려지고, 맞닿은 구멍 둘의 삼각화가 틀어졌다)
  const corner = new Uint8Array(nv);
  for (const p of patches) {
    for (const r of p.rings) for (let k = 0; k < r.length; k++) if (r[k]! < nv0 || onSegment(pos, r[(k || r.length) - 1]!, r[(k + 1) % r.length]!, r[k]!, eps) < 0) corner[r[k]!] = 1;
    if (!p.n) for (const poly of p.pieces!) for (const v of poly) corner[v] = 1;
  }
  const whole = outTris.length;
  const emit = (thin: boolean): boolean => {
    for (const p of patches) {
      const before = outTris.length;
      const rings = thin ? p.rings.map((r) => r.filter((v) => corner[v])).filter((r) => r.length >= 3) : p.rings;
      if (!p.n || !fillRegions(idRegions(rings, p.n, pos, eps), outTris, p.signed, eps)) {
        if (thin && p.n) return false;
        if (p.pieces) {
          outTris.length = before;
          for (const poly of p.pieces) triangulateConvex(poly, hasCollinear(pos, poly), pos, outTris);
        } else capsOk = false;
      }
      for (let t = before; outTint && t < outTris.length; t += 3) outTint.push(p.tint);
    }
    return true;
  };
  if (!emit(true)) {
    if (away && away.includes(1)) return all();
    outTris.length = whole;
    if (outTint) outTint.length = whole / 3;
    emit(false);
  }
  const fin = compact(pos, outTris, outTint);
  if (away && away.includes(1) && (!paired(fin.tris) || (!surface.length && volumeAt(fin) > volumeAt(w) + eps * span(fin.pos) ** 2))) return all();
  const mesh = withCreaseNormals(fin.pos, fin.tris);
  if (fin.tint) mesh.tint = fin.tint;
  return { mesh, capsOk };
}

/** 삼각형마다의 변이 모두 거꾸로인 짝을 가졌는지(닫힘) */
function paired(tris: readonly number[]): boolean {
  const cnt = new Map<number, number>();
  for (let k = 0; k < tris.length; k++) {
    const [a, b] = [tris[k]!, tris[k % 3 === 2 ? k - 2 : k + 1]!];
    const back = cnt.get(b * K + a);
    if (back === undefined) cnt.set(a * K + b, (cnt.get(a * K + b) ?? 0) + 1);
    else if (back > 1) cnt.set(b * K + a, back - 1);
    else cnt.delete(b * K + a);
  }
  return !cnt.size;
}
/** 두른 부피(첫 점에서 잰다 — 먼 좌표의 반올림) */
function volumeAt({ pos, tris }: { pos: readonly number[]; tris: readonly number[] }): number {
  const [x, y, z] = [pos[0] ?? 0, pos[1] ?? 0, pos[2] ?? 0];
  let v = 0;
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const [a, b, c] = [tris[t]! * 3, tris[t + 1]! * 3, tris[t + 2]! * 3];
    const [bx, by, bz, cx, cy, cz] = [pos[b]! - x, pos[b + 1]! - y, pos[b + 2]! - z, pos[c]! - x, pos[c + 1]! - y, pos[c + 2]! - z];
    v += (pos[a]! - x) * (by * cz - bz * cy) + (pos[a + 1]! - y) * (bz * cx - bx * cz) + (pos[a + 2]! - z) * (bx * cy - by * cx);
  }
  return v / 6;
}
/** 첫 점에서 가장 먼 좌표까지 */
const span = (pos: readonly number[]): number => pos.reduce((m, v, k) => Math.max(m, Math.abs(v - pos[k % 3]!)), 0);

/**
 * 면마다 상자 near에서 margin보다 멀리 떨어졌으면 1. 넓이가 0인 삼각형(법선이 없는 면)과, 그것과 변을 나누는 면은 늘 0이다: 한 줄에 놓인 세 점을 이은 삼각형이 갈리면
 * 긴 변의 교점이 가운데 점과 하나가 되어 삼각형은 사라지고, 긴 변을 쓰는 이웃은 그 점을 지나야 한다(113차 검토 — 이웃을 그대로 두어 겉이 열렸다)
 */
function farFaces(pos: number[], tris: number[], face: { of: Int32Array; count: number; normal: (V3 | null)[] }, near: readonly [V3, V3], margin: number): Uint8Array {
  const box = new Float64Array(face.count * 6).fill(Infinity);
  for (let k = 0; k < tris.length; k++) {
    const [f, v] = [face.of[(k / 3) | 0]! * 6, tris[k]! * 3];
    for (let a = 0; a < 3; a++) {
      const x = pos[v + a]!;
      if (x < box[f + a]!) box[f + a] = x;
      if (-x < box[f + 3 + a]!) box[f + 3 + a] = -x;
    }
  }
  const thin = new Set<number>();
  tris.forEach((a, k) => face.normal[face.of[(k / 3) | 0]!] ?? thin.add(tris[k % 3 === 2 ? k - 2 : k + 1]! * K + a));
  const beside = new Set<number>();
  if (thin.size) tris.forEach((a, k) => thin.has(a * K + tris[k % 3 === 2 ? k - 2 : k + 1]!) && beside.add(face.of[(k / 3) | 0]!));
  return Uint8Array.from(face.normal, (n, f) => (n && !beside.has(f) && [0, 1, 2].some((a) => box[f * 6 + a]! > near[1][a]! + margin || -box[f * 6 + 3 + a]! < near[0][a]! - margin) ? 1 : 0));
}

/**
 * 넓이가 0인 조각들 가운데 함께 버릴 것의 번호(108차). 고리에서 곧은 변의 가운데에 놓인 점은 넓이 0인 삼각형으로 이웃과 이어지기도 하는데, 그 두 쪽이 한 면이면 면의 고리에는
 * 넓이 0인 고리(slits — idRegions가 버린 것)로 남는다. 고리를 버리고 조각만 남기면 겉이 열린다. 변을 맞댄 조각들을 묶어, 밖으로 난 변이 모두 버린 고리와 맞닿은 묶음만 버린다
 */
export function idle(thin: readonly number[][], slits: number[][]): Set<number> {
  const out = new Set<number>();
  if (!slits.length) return out;
  const held = edgesOf(slits);
  const at = new Map<number, number>();
  thin.forEach((p, i) => p.forEach((a, k) => at.set(a * K + p[(k + 1) % p.length]!, i)));
  const seen = new Set<number>();
  for (const first of thin.keys()) {
    if (seen.has(first)) continue;
    const group = [first];
    seen.add(first);
    let whole = true;
    for (const i of group)
      thin[i]!.forEach((a, k) => {
        const b = thin[i]![(k + 1) % thin[i]!.length]!;
        const next = at.get(b * K + a);
        if (next === undefined) whole &&= a === b || held.has(b * K + a);
        else if (!seen.has(next)) seen.add(next), group.push(next);
      });
    if (whole) for (const i of group) out.add(i);
  }
  return out;
}

/** 폭이 허용 거리도 안 되는 고리인지: 넓이 ≤ eps × 둘레 */
function slim(ring: readonly number[], n: V3, pos: readonly number[], eps: number): boolean {
  const o = ring[0]! * 3;
  let [x, y, z, round] = [0, 0, 0, 0];
  for (let k = 0; k < ring.length; k++) {
    const [a, b] = [ring[k]! * 3, ring[(k + 1) % ring.length]! * 3];
    const [ux, uy, uz, vx, vy, vz] = [pos[a]! - pos[o]!, pos[a + 1]! - pos[o + 1]!, pos[a + 2]! - pos[o + 2]!, pos[b]! - pos[o]!, pos[b + 1]! - pos[o + 1]!, pos[b + 2]! - pos[o + 2]!];
    x += uy * vz - uz * vy;
    y += uz * vx - ux * vz;
    z += ux * vy - uy * vx;
    round += Math.hypot(ux - vx, uy - vy, uz - vz);
  }
  return Math.abs(x * n[0] + y * n[1] + z * n[2]) / 2 <= eps * round;
}
/** 변을 맞댄 다각형끼리 묶어, 저희끼리 모든 변이 거꾸로인 짝을 가진 묶음에 든 것의 번호(127차): 통째로 빼도 나머지의 이음은 그대로다 */
export function closedGroups(list: readonly number[][]): Set<number> {
  const out = new Set<number>();
  const at = new Map<number, number[]>();
  list.forEach((p, i) => p.forEach((a, k) => ((key) => at.get(key)?.push(i) ?? at.set(key, [i]))(a * K + p[(k + 1) % p.length]!)));
  const seen = new Set<number>();
  for (const first of list.keys()) {
    if (seen.has(first)) continue;
    const group = [first];
    seen.add(first);
    for (const i of group) list[i]!.forEach((a, k) => at.get(list[i]![(k + 1) % list[i]!.length]! * K + a)?.forEach((j) => !seen.has(j) && (seen.add(j), group.push(j))));
    const cnt = edgesOf(group.map((i) => list[i]!));
    if (group.length > 1 && [...cnt].every(([key, c]) => cnt.get((key % K) * K + Math.floor(key / K)) === c)) for (const i of group) out.add(i);
  }
  return out;
}

/** 법선 n인 평면 위의 정점 번호 고리들 → 평면 좌표(n 둘레 반시계) → 바깥·구멍 짝. 넓이가 없어 버린 고리는 lost에 */
export function idRegions(rings: number[][], n: V3, pos: number[], eps: number, lost?: number[][]): IdRegion[] {
  const ax: V3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const dn = ax[0] * n[0] + ax[1] * n[1] + ax[2] * n[2];
  let u: V3 = [ax[0] - n[0] * dn, ax[1] - n[1] * dn, ax[2] - n[2] * dn];
  const ul = Math.hypot(u[0], u[1], u[2]);
  u = [u[0] / ul, u[1] / ul, u[2] / ul];
  const v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  // 첫 정점에서 잰 좌표로 — 원점에서 재면 측량 좌표를 형상에 바로 적은 파일에서 넓이 문턱(좌표 크기의 제곱)이 5 mm 구멍까지 버린다(33차)
  const o = (rings[0]?.[0] ?? 0) * 3;
  const on = (id: number, d: V3) => (pos[id * 3]! - pos[o]!) * d[0] + (pos[id * 3 + 1]! - pos[o + 1]!) * d[1] + (pos[id * 3 + 2]! - pos[o + 2]!) * d[2];
  const prj: P2i[][] = rings.map((r) => r.map((id) => [on(id, u), on(id, v), id] as P2i));
  let span = 0;
  for (const r of prj) for (const p of r) span = Math.max(span, Math.abs(p[0]), Math.abs(p[1]));
  const least = Math.max(eps * eps, span * span * 1e-18);
  if (lost) prj.forEach((r, i) => Math.abs(area2(r as unknown as P2[])) > least || lost.push(rings[i]!));
  return nestIdRings(prj, least);
}

/** 영역들을 삼각화해 덧붙인다(signed면 거꾸로 돌던 영역은 뒤집어서). 못 나누었거나 넓이가 맞지 않는 영역이 있으면 false */
export function fillRegions(regions: IdRegion[], out: number[], signed: boolean, eps: number): boolean {
  let ok = true;
  for (const reg of regions) {
    const flip = signed && reg.cw;
    const at = out.length;
    if (fillRegion(reg, out, flip, eps)) continue;
    // 고리끼리 꼭짓점에서 맞닿은 영역(접한 두 구멍, 창의 모서리에 닿은 창)은 재료를 따라 다시 이어 한 번 더 나눈다
    const joined = splitAtTouch(reg);
    const more: number[] = [];
    if (joined && joined.map((r) => fillRegion(r, more, flip, eps)).every((x) => x)) {
      out.length = at;
      for (const v of more) out.push(v);
    } else ok = false;
  }
  return ok;
}

/** 영역 하나를 삼각화해 덧붙인다. 못 나누었거나 넓이가 맞지 않거나 고리의 변을 다 쓰지 않았으면 false(그래도 나눈 만큼은 덧붙인다) */
function fillRegion(reg: IdRegion, out: number[], flip: boolean, eps: number): boolean {
  const t = triangulateRegion(reg as unknown as Region);
  const pts = [...reg.outer, ...reg.holes.filter((h) => h.length >= 3).flat()];
  const ids = pts.map((p) => p[2]);
  let want = 0, got = 0, round = 0;
  for (const r of [reg.outer, ...reg.holes]) {
    want += area2(r as unknown as P2[]);
    for (let k = 0; k < r.length; k++) round += Math.hypot(r[k]![0] - r[(k + 1) % r.length]![0], r[k]![1] - r[(k + 1) % r.length]![1]);
  }
  for (let k = 0; k < t.length; k += 3) got += area2([pts[t[k]!]!, pts[t[k + 1]!]!, pts[t[k + 2]!]!] as unknown as P2[]);
  const [b, c] = flip ? [2, 1] : [1, 2];
  for (let k = 0; k < t.length; k += 3) out.push(ids[t[k]!]!, ids[t[k + b]!]!, ids[t[k + c]!]!);
  if (!t.length || Math.abs(got - want) > 1e-6 * want + eps * round) return false;
  // 곧은 변 가운데의 점을 뺀 채 나누면 넓이는 맞아도 그 점을 쓰는 이웃 면과 이어지지 않는다(57차)
  const used = new Set<number>();
  for (let k = 0; k < t.length; k++) used.add(ids[t[k]!]! * K + ids[t[k % 3 === 2 ? k - 2 : k + 1]!]!);
  return [reg.outer, ...reg.holes].every((r) => r.length < 3 || r.every((p, k) => used.has(p[2] * K + r[(k + 1) % r.length]![2])));
}

/**
 * 고리들이 꼭짓점을 나누는 영역을 재료의 덩어리마다 다시 잇는다(57차). 나누는 꼭짓점에서 재료 쪽으로 가장 바짝 꺾으면, 맞닿은 구멍들은 한 고리가 되고
 * 구멍들에 둘러싸여 꼭짓점으로만 이어진 자리는 따로 떨어진 영역이 된다. 나누는 꼭짓점이 없으면 null
 */
function splitAtTouch(reg: IdRegion): IdRegion[] | null {
  const edges: { a: P2i; b: P2i; used: boolean }[] = [];
  const from = new Map<number, number[]>();
  let touch = false;
  for (const r of [reg.outer, ...reg.holes])
    r.forEach((a, k) => {
      const l = from.get(a[2]);
      if (l) {
        l.push(edges.length);
        touch = true;
      } else from.set(a[2], [edges.length]);
      edges.push({ a, b: r[(k + 1) % r.length]!, used: false });
    });
  if (!touch) return null;
  const turn = (a: P2i, b: P2i): number => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const out: P2i[][] = [];
  edges.forEach((e, first) => {
    if (e.used) return;
    const ring: P2i[] = [];
    let cur = first;
    do {
      const { a, b } = edges[cur]!;
      edges[cur]!.used = true;
      ring.push(a);
      // 재료는 변의 왼쪽: 온 쪽에서 시계 방향으로 처음 만나는 변으로 나간다
      const back = turn(b, a);
      let least = Infinity;
      cur = first;
      for (const k of from.get(b[2])!) {
        if (edges[k]!.used && k !== first) continue;
        const w = (back - turn(b, edges[k]!.b) + 4 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
        if (w < least) [cur, least] = [k, w];
      }
    } while (cur !== first);
    out.push(ring);
  });
  return nestIdRings(out, 0);
}

/**
 * 같은 평면에서 변으로 이어진 삼각형끼리 한 면으로 묶는다(합집합 찾기). 면 번호·면 법선.
 * 넓이 0 삼각형(높이가 eps 아래)은 홀로 둔다(법선 없음 — 다시 삼각화하지 않고 조각 그대로 낸다). tint를 주면 색이 다른 삼각형은 묶지 않는다.
 */
export function planarFaces(pos: number[], tris: number[], eps: number, tint?: readonly (Rgba | null)[]): { of: Int32Array; count: number; normal: (V3 | null)[] } {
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
  for (let t = 0; t < nt; t++) {
    const a = tris[t * 3]! * 3, b = tris[t * 3 + 1]! * 3, c = tris[t * 3 + 2]! * 3;
    const ux = pos[b]! - pos[a]!, uy = pos[b + 1]! - pos[a + 1]!, uz = pos[b + 2]! - pos[a + 2]!;
    const vx = pos[c]! - pos[a]!, vy = pos[c + 1]! - pos[a + 1]!, vz = pos[c + 2]! - pos[a + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    // 높이가 eps도 안 되는 삼각형(한 직선 위의 세 점을 이은 것)의 법선은 반올림이다(57차 — 그것으로 고리의 방향을 정하면 거꾸로 돌 수 있다)
    nrm[t] = l > eps * Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) ? [x / l, y / l, z / l] : null;
  }
  const edge = new Map<number, number>();
  for (let t = 0; t < nt; t++) {
    const n0 = nrm[t];
    if (!n0) continue;
    for (let e = 0; e < 3; e++) {
      const a = tris[t * 3 + e]!, b = tris[t * 3 + ((e + 1) % 3)]!;
      // 이웃은 같은 변을 거꾸로 쓴다
      const other = edge.get(b * K + a);
      if (other !== undefined) {
        if (tint && tint[t] !== tint[other]) continue;
        const n1 = nrm[other]!;
        // 이웃의 셋째 정점이 이 평면에 놓이는지. 원점에서 잰 두 평면의 거리를 견주면 먼 좌표에서는 법선의 반올림이 좌표만큼 커져 한 면이 갈라진다(33차)
        const w = tris.slice(other * 3, other * 3 + 3).find((v) => v !== a && v !== b)! * 3, p = a * 3;
        const off = n0[0] * (pos[w]! - pos[p]!) + n0[1] * (pos[w + 1]! - pos[p + 1]!) + n0[2] * (pos[w + 2]! - pos[p + 2]!);
        if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] > 1 - 1e-12 && Math.abs(off) <= eps * 4) {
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

/** 정점 번호 짝의 열쇠: a·K + b (번호는 2^26 아래) */
const K = 2 ** 26;

/**
 * 방향 있는 변의 묶음(a·K + b → 개수)에서 서로 거꾸로인 변을 지우고 남은 변을 고리들로 잇는다. 이어지지 않는 변이 남으면 ok = false.
 * 지나온 정점에 다시 오면 그 사이를 고리 하나로 떼어 낸다(두 영역이 꼭짓점 하나로 맞닿아도 고리마다 단순하게).
 */
export function traceRings(cnt: Map<number, number>): { rings: number[][]; ok: boolean } {
  const next = new Map<number, number[]>();
  for (const [key, c] of cnt) {
    const a = Math.floor(key / K), b = key - a * K;
    for (let i = cnt.get(b * K + a) ?? 0; i < c; i++) {
      const l = next.get(a);
      if (l) l.push(b);
      else next.set(a, [b]);
    }
  }
  const rings: number[][] = [];
  let ok = true;
  for (const start of [...next.keys()]) {
    while ((next.get(start)?.length ?? 0) > 0) {
      const path = [start];
      const at = new Map<number, number>([[start, 0]]);
      let cur = next.get(start)!.pop()!;
      for (;;) {
        const i = at.get(cur);
        if (i !== undefined) {
          const ring = path.splice(i);
          for (const v of ring) at.delete(v);
          if (ring.length >= 3) rings.push(ring);
          if (!i) break;
        }
        at.set(cur, path.length);
        path.push(cur);
        const l = next.get(cur);
        if (!l || !l.length) {
          ok = false;
          break;
        }
        cur = l.pop()!;
      }
    }
  }
  return { rings, ok };
}

/** 다각형들의 방향 있는 변(a·K + b → 개수) */
export function edgesOf(list: number[][]): Map<number, number> {
  const cnt = new Map<number, number>();
  for (const poly of list)
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k]!, b = poly[(k + 1) % poly.length]!;
      if (a !== b) cnt.set(a * K + b, (cnt.get(a * K + b) ?? 0) + 1);
    }
  return cnt;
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

/** 쓰인 정점만 남기고 번호를 다시 매긴다(같은 정점 둘을 가진 삼각형은 색과 함께 뺀다) */
function compact(pos: number[], tris: number[], tint?: (Rgba | null)[]): { pos: number[]; tris: number[]; tint?: (Rgba | null)[] } {
  const map = new Int32Array(pos.length / 3).fill(-1);
  const out: number[] = [];
  const T: number[] = [];
  const C: (Rgba | null)[] = [];
  for (let k = 0; k + 2 < tris.length; k += 3) {
    const a = tris[k]!, b = tris[k + 1]!, c = tris[k + 2]!;
    if (a === b || b === c || c === a) continue;
    if (tint) C.push(tint[k / 3]!);
    for (const v of [a, b, c]) {
      if (map[v]! < 0) {
        map[v] = out.length / 3;
        out.push(pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!);
      }
      T.push(map[v]!);
    }
  }
  return tint ? { pos: out, tris: T, tint: C } : { pos: out, tris: T };
}

/** A ∩ R: 평면마다 바깥 반공간을 빼 나간다 */
export function intersectConvex(m: TriMesh, planes: Plane[], eps: number): ClipResult {
  let cur = m;
  let ok = true;
  for (const p of planes) {
    const r = subtractRegion(cur, convexRegion([flipPlane(p)]), eps);
    if (!r) continue;
    cur = r.mesh;
    if (!r.capsOk) ok = false;
  }
  return { mesh: cur, capsOk: ok };
}

type P2i = [number, number, number];

/** 평면 ref에서 원래 A의 단면 고리를 잇고 볼록 영역 others의 다른 평면들의 반공간으로 잘라(3D) 정점 번호 고리로. d는 버리는 쪽이 음수인 거리 */
function capRings(
  ref: number,
  others: number[],
  tris: number[],
  nv0: number,
  d: (v: number) => number,
  side: (ref: number, v: number) => number,
  crossing: (pi: number, a: number, b: number) => number,
  eps: number,
): { rings: number[][]; ok: boolean } {
  const pi = ref < 0 ? ~ref : ref;
  // 원래 A의 단면 선분: 위 점은 버리는 쪽(−)으로 — 쪼개기와 같은 규칙
  const signs = new Int8Array(nv0);
  for (let v = 0; v < nv0; v++) signs[v] = d(v) > eps ? 1 : -1;
  const on = (v: number) => Math.abs(d(v)) <= eps;
  const pointOf = (a: number, b: number): number => {
    // 바뀌는 변: 안쪽 끝이 「위」 점이면 그 점, 아니면 교점
    const inner = signs[a]! < 0 ? a : b;
    if (on(inner)) return inner;
    return crossing(pi, a, b);
  };
  const adj = new Map<number, number[]>();
  /** 삼각형 감기를 따라 방향을 준 단면 선분(a·K + b → 개수) */
  const directed = new Map<number, number>();
  const link = (x: number, y: number) => {
    let l = adj.get(x);
    if (!l) adj.set(x, (l = []));
    l.push(y);
  };
  for (let t = 0; t < tris.length; t += 3) {
    const [i, j, k] = [tris[t]!, tris[t + 1]!, tris[t + 2]!];
    if (signs[i] === signs[j] && signs[j] === signs[k]) continue;
    const v = [i, j, k];
    const s = [signs[i]!, signs[j]!, signs[k]!];
    const pts: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = v[k]!, b = v[(k + 1) % 3]!;
      // 안에서 밖으로 나가는 변에서 시작해 들어오는 변에서 끝난다(이웃 삼각형은 그 변에서 잇는다)
      if (s[k] !== s[(k + 1) % 3]) s[k]! < 0 ? pts.unshift(pointOf(a, b)) : pts.push(pointOf(a, b));
    }
    if (pts.length !== 2 || pts[0] === pts[1]) continue;
    const key = pts[0]! * K + pts[1]!;
    directed.set(key, (directed.get(key) ?? 0) + 1);
    link(pts[0]!, pts[1]!);
    link(pts[1]!, pts[0]!);
  }
  if (!adj.size) return { rings: [], ok: true };
  // 고리 잇기. 평면이 A의 모서리를 스치면(둥근 구멍의 접선 등) 그 모서리의 선분이 오가며 두 번 나와 갈림길이 된다 —
  // 방향으로 지우고 잇는다. 면 방향이 섞인 그물은 방향으로 이어지지 않으니 전처럼 방향 없이 따라간다
  let ok = true;
  const seen = new Set<number>();
  let loops: number[][] = [];
  const traced = [...adj.values()].some((l) => l.length !== 2 || l[0] === l[1]) ? traceRings(directed) : null;
  if (traced?.ok) loops = traced.rings;
  else ok = !traced;
  for (const start of traced?.ok ? [] : adj.keys()) {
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
    // 방향 없이 이은 고리도 단면 선분의 방향으로 돌려, 자른 뒤 겹친 변이 서로 지워지게 한다
    let poly = directed.has(loop[0]! * K + loop[1]!) ? loop : loop.slice().reverse();
    for (const o of others) {
      if (o === ref) continue;
      if (poly.length < 3) break;
      poly = clipPolygon(poly, o, side, crossing, eps);
    }
    if (poly.length >= 3) rings.push(poly);
  }
  return { rings, ok };
}

/** 정점 번호 다각형을 평면 ref의 안쪽(d ≤ eps)으로 자른다. 교점은 쪼개기와 같은 기억표(crossing)를 써서 같은 정점이 된다 */
function clipPolygon(poly: number[], ref: number, side: (ref: number, v: number) => number, crossing: (pi: number, a: number, b: number) => number, eps: number): number[] {
  const ds = poly.map((v) => side(ref, v));
  if (ds.every((d) => d <= eps)) return poly;
  const out: number[] = [];
  const n = poly.length;
  for (let k = 0; k < n; k++) {
    const a = poly[k]!, b = poly[(k + 1) % n]!;
    const da = ds[k]!, db = ds[(k + 1) % n]!;
    if (da <= eps) out.push(a);
    // 밖(> eps)과 안(< −eps) 사이만 교점 — 「위」 점이 끝이면 그 점이 곧 교점
    if ((da > eps && db < -eps) || (da < -eps && db > eps)) out.push(crossing(ref < 0 ? ~ref : ref, a, b));
  }
  return out;
}

export interface IdRegion {
  outer: P2i[];
  holes: P2i[][];
  /** 바깥 고리가 시계 방향이던 것(반시계로 돌려 담는다) */
  cw: boolean;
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
      const reg: IdRegion = { outer: a < 0 ? r.slice().reverse() : r, holes: [], cw: a < 0 };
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
  // 크기는 원점에서 잰 좌표가 아니라 그물의 크기로 — 좌표로 재면 측량 좌표를 형상에 바로 적은 상자의 면이 모두 「넓이 0」이 된다(33차)
  const [lo, hi] = bounds(pos);
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const far = farEps(eps, pos);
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
    // 먼 좌표에서는 한 면을 나눈 두 삼각형의 법선도 반올림만큼 다르다. 세 꼭짓점이 이미 있는 평면에 놓이면 같은 평면이다
    if (far > eps && planes.some((p) => p.n[0] * nx + p.n[1] * ny + p.n[2] * nz > 1 - 1e-9 && [a, b, c].every((v) => Math.abs(p.n[0] * pos[v]! + p.n[1] * pos[v + 1]! + p.n[2] * pos[v + 2]! - p.c) <= far))) continue;
    planes.push({ n: [nx, ny, nz], c: cc });
  }
  if (planes.length < 4) return null;
  const tol = Math.max(eps * 10, size * 1e-9, far);
  for (const p of planes)
    for (let v = 0; v < pos.length; v += 3) if (p.n[0] * pos[v]! + p.n[1] * pos[v + 1]! + p.n[2] * pos[v + 2]! - p.c > tol) return null;
  return planes;
}

/**
 * 단순 다각형(구멍 없음, 반시계)을 볼록 조각들로(점 번호): 삼각화 뒤 맞닿은 변을 하나씩 보며 볼록이 유지되면 두 조각을 합친다(Hertel–Mehlhorn).
 * 조각의 변은 모두 다각형의 변이거나 이웃 조각과 똑같이 나누는 변이다.
 */
export function convexPartition(ring: P2[]): number[][] {
  if (isConvex(ring)) return [ring.map((_, k) => k)];
  const n = ring.length;
  const t = triangulateRegion({ outer: ring, holes: [] });
  const polys: number[][] = [];
  /** 변 a→b를 가진 삼각형 */
  const of = new Map<number, number>();
  for (let k = 0; k < t.length; k += 3) {
    const tri = [t[k]!, t[k + 1]!, t[k + 2]!];
    for (let e = 0; e < 3; e++) of.set(tri[e]! * n + tri[(e + 1) % 3]!, k / 3);
    polys.push(tri);
  }
  /** 삼각형이 지금 든 조각 */
  const into = polys.map((_, k) => k);
  for (const [k, i] of of) {
    const a = Math.floor(k / n), b = k % n;
    const j = of.get(b * n + a);
    if (j === undefined || into[i] === into[j]) continue;
    const p = into[i]!, q = into[j]!;
    const m = joinAt(polys[p]!, polys[q]!, a, b);
    if (!m || !isConvex(m.map((v) => ring[v]!))) continue;
    polys[p] = m;
    polys[q] = [];
    for (let x = 0; x < into.length; x++) if (into[x] === q) into[x] = p;
  }
  return polys.filter((p) => p.length);
}

/** 변 p→q를 가진 조각 a와 q→p를 가진 조각 b를 그 변에서 잇는다 */
function joinAt(a: number[], b: number[], p: number, q: number): number[] | null {
  const i = a.findIndex((v, k) => v === p && a[(k + 1) % a.length] === q);
  const j = b.findIndex((v, k) => v === q && b[(k + 1) % b.length] === p);
  if (i < 0 || j < 0) return null;
  const out: number[] = [];
  // a: … p q …, b: … q p … → a의 q부터 p까지 + b의 p 다음부터 q 앞까지
  for (let k = 0; k < a.length; k++) out.push(a[(i + 1 + k) % a.length]!);
  for (let k = 2; k < b.length; k++) out.push(b[(j + k) % b.length]!);
  return out;
}

export function isConvex(r: P2[]): boolean {
  const n = r.length;
  if (n < 3) return false;
  const s = Math.sign(area2(r));
  // 문턱은 고리의 크기와 좌표의 반올림으로 정한다. 좌표 크기의 제곱으로 재면 측량 좌표로 적은 단면은 어떤 오목한 고리도 볼록해진다(33차)
  let span = 0, big = 0;
  for (const p of r) {
    span = Math.max(span, Math.abs(p[0] - r[0]![0]), Math.abs(p[1] - r[0]![1]));
    big = Math.max(big, Math.abs(p[0]), Math.abs(p[1]));
  }
  const tol = span * (span * 1e-12 + big * 1e-15);
  for (let i = 0; i < n; i++) {
    const a = r[i]!, b = r[(i + 1) % n]!, c = r[(i + 2) % n]!;
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cr * s < -tol) return false;
  }
  return true;
}
