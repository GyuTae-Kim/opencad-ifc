/**
 * IfcExtrudedAreaSolid(+Tapered): 단면을 Position 좌표계에서 ExtrudedDirection × Depth로 민다(비스듬한 방향 허용).
 * 뚜껑은 kernel triangulateRobust(구멍 포함), 옆면 법선은 단면 꼭짓점의 꺾임이 40° 안이면 매끈하게(원기둥), 넘으면 나눈다.
 * 같은 꼭짓점은 한 번 계산한 위치를 뚜껑·옆면이 함께 써서 비트까지 맞물린다(닫힘 판정·불리언 용접).
 */
import type { ExpressId } from '../../contracts';
import { cross, identity, normalize, type M4, type V3 } from '../../kernel/math';
import { flipMesh, type Region, TriMesh, transformMesh, triangulateRegion } from './mesh';
import { placementMatrix } from './placement';
import { profileOf } from './profiles';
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
  let end: Region[] | null = null;
  if (t === 'IFCEXTRUDEDAREASOLIDTAPERED') {
    const ep = profileOf(g, refOf(a[4]));
    if (ep && sameShape(prof.regions, ep.regions)) end = ep.regions;
    else g.warn('taper-ignored', `#${id}`);
  }
  const local = extrudeRegions(prof.regions, end, dir, prof.curveOnly);
  for (const c of prof.curves) extrudeStrip(c, dir, local);
  const mesh = transformMesh(local, m);
  const prism = !end && !prof.curveOnly && prof.regions.length ? { regions: prof.regions, m, dir } : null;
  return { mesh, prism };
}

/** 두 단면이 고리 수·점 수가 같은지(가늘어지는 돌출을 점끼리 이을 수 있는지) */
export function sameShape(a: Region[], b: Region[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!, y = b[i]!;
    if (x.outer.length !== y.outer.length || x.holes.length !== y.holes.length) return false;
    for (let k = 0; k < x.holes.length; k++) if (x.holes[k]!.length !== y.holes[k]!.length) return false;
  }
  return true;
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
    const pts: P2[] = [...r.outer, ...r.holes.filter((h) => h.length >= 3).flat()];
    const ept: P2[] | null = e ? [...e.outer, ...e.holes.filter((h) => h.length >= 3).flat()] : null;
    const b0 = out.vertexCount;
    for (const p of pts) out.vertex(p[0], p[1], 0, 0, 0, -1);
    const b1 = out.vertexCount;
    for (let k = 0; k < pts.length; k++) {
      const p = ept ? ept[k]! : pts[k]!;
      out.vertex(p[0] + dir[0], p[1] + dir[1], dir[2], 0, 0, 1);
    }
    for (let k = 0; k < tris.length; k += 3) {
      out.tri(b0 + tris[k]!, b0 + tris[k + 2]!, b0 + tris[k + 1]!);
      out.tri(b1 + tris[k]!, b1 + tris[k + 1]!, b1 + tris[k + 2]!);
    }
  }
  // 아래로 민 돌출(dir.z < 0)은 감기가 거꾸로 — 통째로 뒤집는다
  if (dir[2] < 0) flipMesh(out);
  return out;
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
    const e: V3 = [b[0] - a[0], b[1] - a[1], 0];
    // 가늘어지는 돌출은 변 가운데에서 옆면 기울기를 본다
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
    out.tri(a0, b0, b1);
    out.tri(a0, b1, a1);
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
