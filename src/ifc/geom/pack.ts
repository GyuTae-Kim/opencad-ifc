/**
 * 배치용 그물 묶기: 한 배치의 모든 MeshBuffer를 큰 형식 배열 몇 개(위치·법선·번호·모서리)의 부분 배열로 만든다
 * (워커 사이 옮기기 — 버퍼 몇 개만 transfer). 법선은 opencad-viewer3d packNormals(int8, 정점 4값, 넷째 0)와 같은 꼴.
 * 특징 모서리: 위치로 용접한 뒤 한 삼각형만 쓰는 변(경계)과 두 면 사이 각이 40°를 넘는 변.
 */
import type { MeshBuffer } from '../../contracts';
import type { TriMesh } from './mesh';
import { weldExact64 } from './mesh';

interface Entry {
  key: string;
  p: number[];
  n: number[];
  i: number[];
  closed: boolean;
  /** 정점 색 rgba…(면마다 색이 다른 그물만) */
  colors: number[] | null;
  edges: number[] | null;
  /** 위치에 곱할 배율(공유 그물: 파일 단위 → 미터) */
  scale: number;
}

/** viewer3d packNormals('int8', 4)와 같은 셈: 정점마다 단위 길이로 맞춰 ×127 반올림, 길이 0이면 0 */
export function packNormalsInt8(n: ArrayLike<number>, out: Int8Array, offset = 0): void {
  const nv = Math.floor(n.length / 3);
  for (let i = 0, j = 0, o = offset; i < nv; i++, j += 3, o += 4) {
    const x = n[j]!, y = n[j + 1]!, z = n[j + 2]!;
    const l = Math.hypot(x, y, z);
    if (!(l > 0) || !Number.isFinite(l)) continue;
    out[o] = Math.round((x / l) * 127);
    out[o + 1] = Math.round((y / l) * 127);
    out[o + 2] = Math.round((z / l) * 127);
  }
}

/** 특징 모서리 선분 쌍(xyz,xyz…) */
export function featureEdges(p: ArrayLike<number>, idx: ArrayLike<number>, creaseDeg = 40): number[] {
  const w = weldExact64(p);
  const ids = w.ids;
  const nt = Math.floor(idx.length / 3);
  const fn = new Float64Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const a = idx[t * 3]! * 3, b = idx[t * 3 + 1]! * 3, c = idx[t * 3 + 2]! * 3;
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z);
    if (l > 0) {
      fn[t * 3] = x / l;
      fn[t * 3 + 1] = y / l;
      fn[t * 3 + 2] = z / l;
    }
  }
  const cosLim = Math.cos((creaseDeg * Math.PI) / 180);
  const K = 2 ** 26;
  // 변 → 첫 삼각형(+1), 처리 끝이면 0
  const first = new Map<number, number>();
  const out: number[] = [];
  const push = (va: number, vb: number) => {
    const a = w.rep[va]! * 3, b = w.rep[vb]! * 3;
    out.push(p[a]!, p[a + 1]!, p[a + 2]!, p[b]!, p[b + 1]!, p[b + 2]!);
  };
  for (let t = 0; t < nt; t++) {
    if (fn[t * 3] === 0 && fn[t * 3 + 1] === 0 && fn[t * 3 + 2] === 0) continue;
    for (let e = 0; e < 3; e++) {
      const a = ids[idx[t * 3 + e]!]!;
      const b = ids[idx[t * 3 + ((e + 1) % 3)]!]!;
      if (a === b) continue;
      const key = a < b ? a * K + b : b * K + a;
      const f = first.get(key);
      if (f === undefined) first.set(key, t + 1);
      else if (f > 0) {
        const s = f - 1;
        const d = fn[s * 3]! * fn[t * 3]! + fn[s * 3 + 1]! * fn[t * 3 + 1]! + fn[s * 3 + 2]! * fn[t * 3 + 2]!;
        if (d < cosLim) push(a, b);
        first.set(key, 0);
      }
    }
  }
  for (const [key, f] of first)
    if (f > 0) {
      const a = Math.floor(key / K);
      push(a, key - a * K);
    }
  return out;
}

export class Packer {
  private entries: Entry[] = [];
  constructor(readonly withEdges: boolean) {}

  add(key: string, m: TriMesh, closed: boolean, scale = 1, colors: number[] | null = null): void {
    const edges = this.withEdges ? featureEdges(m.p, m.i) : null;
    this.entries.push({ key, p: m.p, n: m.n, i: m.i, closed, colors, edges, scale });
  }

  get size(): number {
    return this.entries.length;
  }

  /** from번째부터 넣은 것 가운데 out이 고른 열쇠의 것을 뺀다 */
  drop(from: number, out: (key: string) => boolean): void {
    this.entries.push(...this.entries.splice(from).filter((e) => !out(e.key)));
  }

  finish(): MeshBuffer[] {
    let nv = 0;
    let ni = 0;
    let ne = 0;
    for (const e of this.entries) {
      nv += e.p.length / 3;
      ni += e.i.length;
      ne += e.edges ? e.edges.length : 0;
    }
    const P = new Float32Array(nv * 3);
    const N = new Int8Array(nv * 4);
    const I = new Uint32Array(ni);
    const E = ne ? new Float32Array(ne) : null;
    let ov = 0;
    let oi = 0;
    let oe = 0;
    const out: MeshBuffer[] = [];
    for (const e of this.entries) {
      const v = e.p.length / 3;
      const s = e.scale;
      for (let k = 0; k < e.p.length; k++) P[ov * 3 + k] = e.p[k]! * s;
      packNormalsInt8(e.n, N, ov * 4);
      for (let k = 0; k < e.i.length; k++) I[oi + k] = e.i[k]!;
      const mb: MeshBuffer = {
        key: e.key,
        positions: P.subarray(ov * 3, (ov + v) * 3),
        normals: N.subarray(ov * 4, (ov + v) * 4),
        indices: I.subarray(oi, oi + e.i.length),
        closed: e.closed,
      };
      if (e.colors) mb.colors = Float32Array.from(e.colors);
      if (E && e.edges && e.edges.length) {
        for (let k = 0; k < e.edges.length; k++) E[oe + k] = e.edges[k]! * s;
        mb.edges = E.subarray(oe, oe + e.edges.length);
        oe += e.edges.length;
      }
      out.push(mb);
      ov += v;
      oi += e.i.length;
    }
    this.entries = [];
    return out;
  }
}
