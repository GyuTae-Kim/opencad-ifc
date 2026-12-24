/**
 * IfcExtrudedAreaSolid(+Tapered): 단면을 Position 좌표계에서 ExtrudedDirection × Depth로 민다(비스듬한 방향 허용).
 * 뚜껑은 kernel triangulateRobust(구멍 포함), 옆면 법선은 단면 꼭짓점의 꺾임이 40° 안이면 매끈하게(원기둥), 넘으면 나눈다.
 * 같은 꼭짓점은 한 번 계산한 위치를 뚜껑·옆면이 함께 써서 비트까지 맞물린다(닫힘 판정·불리언 용접).
 */
import type { ExpressId } from '../../contracts';
import { cross, identity, normalize, type M4, type V3 } from '../../kernel/math';
import { flipMesh, type Region, TriMesh, transformMesh, triangulateRegion } from './mesh';
import { placementMatrix } from './placement';
import { profileOf, taperedPair } from './profiles';
import { argsOf, dirOf, type Geo, numOf, type P2, refOf } from './util';

/** 돌출 입체의 모양(개구부 빠른 길·볼록 나누기가 쓴다): 국소 단면 영역, Position 행렬, 국소 돌출 벡터(길이 = 깊이) */
export interface PrismInfo {
  regions: Region[];
  m: M4;
  dir: V3;
}

const SMOOTH_COS = Math.cos((40 * Math.PI) / 180);

export function extrudedAreaSolid(g: Geo, id: ExpressId): { mesh: TriMesh; prism: PrismInfo | null } | null {
  const s = g.store;
  const t = s.typeName(id);
  const a = argsOf(s, id);
  // (SweptArea, Position, ExtrudedDirection, Depth[, EndSweptArea]) — Position은 IFC4부터 생략 가능
  const prof = profileOf(g, refOf(a[0]));
  if (!prof) return null;
  const m = refOf(a[1]) ? placementMatrix(s, refOf(a[1])) : identity();
  const d0 = dirOf(s, refOf(a[2]));
  const depth = numOf(a[3]);
  if (!d0 || !(depth > 0) || !Number.isFinite(depth)) {
    g.warn('bad-extrusion', `#${id}`);
    return null;
  }
  const dn = normalize(d0);
  if (Math.abs(dn[2]) < 1e-9 && prof.regions.length) {
    g.warn('bad-extrusion', `#${id} direction in profile plane`);
    return null;
  }
  const dir: V3 = [dn[0] * depth, dn[1] * depth, dn[2] * depth];
  let start = prof.regions;
  let end: Region[] | null = null;
  if (t === 'IFCEXTRUDEDAREASOLIDTAPERED') {
    const pair = taperedPair(g, refOf(a[0]), refOf(a[4]));
    if (pair) [start, end] = pair;
    else g.warn('taper-ignored', `#${id}`);
  }
  let made: TriMesh | null = null;
  const build = (): TriMesh => {
    const local = extrudeRegions(start, end, dir, prof.curveOnly);
    for (const c of prof.curves) extrudeStrip(c, dir, local);
    return transformMesh(local, m);
  };
  return {
    // 쓸 때 만든다: 개구부는 대개 단면만 쓴다(70차 — 128각의 슬리브 백 개는 그물을 만들다가 제품당 시간이 다 갔다)
    get mesh() {
      return (made ??= build());
    },
    prism: !end && !prof.curveOnly && prof.regions.length ? { regions: prof.regions, m, dir } : null,
  };
}

/**
 * 국소 좌표(단면 z = 0)에서 영역을 dir만큼 민 그물. end가 있으면 끝 단면(같은 모양)으로 잇는다.
 * curveOnly면 옆면만(열린 띠).
 */
export function extrudeRegions(regions: Region[], end: Region[] | null, dir: V3, curveOnly = false): TriMesh {
  const out = new TriMesh();
  for (let ri = 0; ri < regions.length; ri++) {
    const r = regions[ri]!;
    const e = end?.[ri] ?? null;
    const loops = [r.outer, ...r.holes];
    const eloops = e ? [e.outer, ...e.holes] : null;
    for (let li = 0; li < loops.length; li++) sideWalls(loops[li]!, eloops?.[li] ?? null, dir, out);
    if (curveOnly) continue;
    const tris = triangulateRegion(r);
    if (!tris.length) continue;
    // 끝 단면은 비율이 달라 처음 단면의 삼각형 나눔이 맞지 않을 수 있다
    const etris = e ? triangulateRegion(e) : tris;
    const pts: P2[] = [...r.outer, ...r.holes.filter((h) => h.length >= 3).flat()];
    const ept: P2[] | null = e ? [...e.outer, ...e.holes.filter((h) => h.length >= 3).flat()] : null;
    const b0 = out.vertexCount;
    for (const p of pts) out.vertex(p[0], p[1], 0, 0, 0, -1);
    const b1 = out.vertexCount;
    for (let k = 0; k < pts.length; k++) {
      const p = ept ? ept[k]! : pts[k]!;
      out.vertex(p[0] + dir[0], p[1] + dir[1], dir[2], 0, 0, 1);
    }
    // 한쪽 끝에서만 한 점인 모깎기는 그 끝 뚜껑에 같은 점이 여럿이다 — 넓이 0 삼각형은 뺀다
    const flat = (q: P2[], t: number[], k: number) => !!ept && (samePoint(q[t[k]!]!, q[t[k + 1]!]!) || samePoint(q[t[k + 1]!]!, q[t[k + 2]!]!) || samePoint(q[t[k + 2]!]!, q[t[k]!]!));
    for (let k = 0; k < tris.length; k += 3) if (!flat(pts, tris, k)) out.tri(b0 + tris[k]!, b0 + tris[k + 2]!, b0 + tris[k + 1]!);
    for (let k = 0; k < etris.length; k += 3) if (!flat(ept ?? pts, etris, k)) out.tri(b1 + etris[k]!, b1 + etris[k + 1]!, b1 + etris[k + 2]!);
  }
  // 아래로 민 돌출(dir.z < 0)은 감기가 거꾸로 — 통째로 뒤집는다
  if (dir[2] < 0) flipMesh(out);
  return out;
}

const samePoint = (p: P2, q: P2) => p[0] === q[0] && p[1] === q[1];

/** 네 정점이 한 평면에 놓이지 않는지(셋으로 잡은 평면에서 넷째까지의 높이로) */
function twisted(p: number[], a: number, b: number, c: number, d: number): boolean {
  const v = (i: number): V3 => [p[i * 3]! - p[a * 3]!, p[i * 3 + 1]! - p[a * 3 + 1]!, p[i * 3 + 2]! - p[a * 3 + 2]!];
  const u = v(b), w = v(c), x = v(d);
  const n = cross(u, w);
  const size = Math.max(Math.hypot(...u), Math.hypot(...w), Math.hypot(...x));
  return Math.abs(n[0] * x[0] + n[1] * x[1] + n[2] * x[2]) > 1e-9 * size * size * size;
}

/** 닫힌 고리 하나의 옆면(꺾임 각으로 매끈·각진 정점을 고른다) */
function sideWalls(loop: P2[], eloop: P2[] | null, dir: V3, out: TriMesh): void {
  const n = loop.length;
  if (n < 2) return;
  const top = (k: number): P2 => (eloop ? eloop[k]! : loop[k]!);
  // 변마다 바깥 법선: (변 × dir)
  const en: V3[] = [];
  for (let k = 0; k < n; k++) {
    const a = loop[k]!, b = loop[(k + 1) % n]!;
    const ta = top(k), tb = top((k + 1) % n);
    // 가늘어지는 돌출은 두 끝 변의 평균 방향(한쪽 끝에서만 길이 0인 모깎기 변도 있다)과 변 가운데의 옆면 기울기를 본다
    const e: V3 = eloop ? [b[0] - a[0] + tb[0] - ta[0], b[1] - a[1] + tb[1] - ta[1], 0] : [b[0] - a[0], b[1] - a[1], 0];
    const up: V3 = eloop ? [(ta[0] + tb[0] - a[0] - b[0]) / 2 + dir[0], (ta[1] + tb[1] - a[1] - b[1]) / 2 + dir[1], dir[2]] : dir;
    en.push(normalize(cross(e, up)));
  }
  // 꼭짓점마다 (변 k−1 끝, 변 k 시작) 정점 번호
  const startIdx: [number, number][] = new Array(n);
  const endIdx: [number, number][] = new Array(n);
  for (let k = 0; k < n; k++) {
    const p = loop[k]!;
    const q = top(k);
    const np = en[(k - 1 + n) % n]!;
    const nn = en[k]!;
    const smooth = np[0] * nn[0] + np[1] * nn[1] + np[2] * nn[2] > SMOOTH_COS;
    if (smooth) {
      const avg = normalize([np[0] + nn[0], np[1] + nn[1], np[2] + nn[2]]);
      const v0 = out.vertex(p[0], p[1], 0, avg[0], avg[1], avg[2]);
      const v1 = out.vertex(q[0] + dir[0], q[1] + dir[1], dir[2], avg[0], avg[1], avg[2]);
      startIdx[k] = [v0, v1];
      endIdx[k] = [v0, v1];
    } else {
      const a0 = out.vertex(p[0], p[1], 0, np[0], np[1], np[2]);
      const a1 = out.vertex(q[0] + dir[0], q[1] + dir[1], dir[2], np[0], np[1], np[2]);
      const b0 = out.vertex(p[0], p[1], 0, nn[0], nn[1], nn[2]);
      const b1 = out.vertex(q[0] + dir[0], q[1] + dir[1], dir[2], nn[0], nn[1], nn[2]);
      endIdx[k] = [a0, a1];
      startIdx[k] = [b0, b1];
    }
  }
  for (let k = 0; k < n; k++) {
    const [a0, a1] = startIdx[k]!;
    const [b0, b1] = endIdx[(k + 1) % n]!;
    if (eloop && twisted(out.p, a0, b0, b1, a1)) {
      // 두 끝 변이 나란하지 않으면 옆면은 휜 면이다(맞는 점끼리 이은 선직면) — 어느 대각선으로 접어도 부피가 치우쳐 가운데 점으로 나눈다
      const at = (o: number) => (out.p[a0 * 3 + o]! + out.p[b0 * 3 + o]! + out.p[a1 * 3 + o]! + out.p[b1 * 3 + o]!) / 4;
      const c = out.vertex(at(0), at(1), at(2), ...en[k]!);
      out.tri(a0, b0, c);
      out.tri(b0, b1, c);
      out.tri(b1, a1, c);
      out.tri(a1, a0, c);
      continue;
    }
    // 한쪽 끝에서 한 점으로 모이는 변은 삼각형 하나
    if (!eloop || !samePoint(loop[k]!, loop[(k + 1) % n]!)) out.tri(a0, b0, b1);
    if (!eloop || !samePoint(eloop[k]!, eloop[(k + 1) % n]!)) out.tri(a0, b1, a1);
  }
}

/** 열린 꺾은선을 민 띠 면(IfcArbitraryOpenProfileDef) */
function extrudeStrip(c: P2[], dir: V3, out: TriMesh): void {
  for (let k = 0; k + 1 < c.length; k++) {
    const a = c[k]!, b = c[k + 1]!;
    const nrm = normalize(cross([b[0] - a[0], b[1] - a[1], 0], dir));
    const a0 = out.vertex(a[0], a[1], 0, ...nrm);
    const b0 = out.vertex(b[0], b[1], 0, ...nrm);
    const b1 = out.vertex(b[0] + dir[0], b[1] + dir[1], dir[2], ...nrm);
    const a1 = out.vertex(a[0] + dir[0], a[1] + dir[1], dir[2], ...nrm);
    out.tri(a0, b0, b1);
    out.tri(a0, b1, a1);
  }
}
