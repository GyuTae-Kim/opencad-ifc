/** 간섭·관통 셈의 시험이 함께 쓰는 손으로 만든 그물(43차부터 clashgeom.test.ts에 있던 것을 47차에 나눴다) */
import type { Mesh3d } from 'opencad-viewer3d';

export type P3 = [number, number, number];
/** 점을 옮기는 함수(돌리기·반올림) */
export type Turn = (p: P3) => P3;
export const plain: Turn = (p) => p;
/** 수직축으로 돌리고 옮긴 뒤 소수 자릿수로 반올림 */
export const spin = (deg: number, at: P3 = [0, 0, 0], digits?: number): Turn => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const r = (v: number): number => (digits === undefined ? v : Number(v.toFixed(digits)));
  return ([x, y, z]) => [r(x * c - y * s + at[0]), r(x * s + y * c + at[1]), r(z + at[2])];
};

let id = 0;
export function mesh(points: P3[], faces: number[][], o: Partial<Mesh3d> = {}, to: Turn = plain): Mesh3d {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const f of faces) {
    const base = pos.length / 3;
    for (const i of f) pos.push(...to(points[i]!));
    for (let k = 1; k + 1 < f.length; k++) idx.push(base, base + k, base + k + 1);
  }
  return { id: `m${id++}`, positions: Float32Array.from(pos), indices: Uint32Array.from(idx), closed: true, color: [1, 1, 1, 1], ...o } as Mesh3d;
}
export const BOX = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
/** 상자 [자리, 크기] */
export function box(at: P3, size: P3, to: Turn = plain, o: Partial<Mesh3d> = {}, faces = BOX): Mesh3d {
  return mesh([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [at[0] + (i & 1 ? size[0] : 0), at[1] + (i & 2 ? size[1] : 0), at[2] + (i & 4 ? size[2] : 0)]), faces, o, to);
}
/** y축으로 뻗은 각기둥(원을 n조각으로 — 꼭짓점이 반지름 위) */
export function pipe(x: number, z: number, r: number, y0: number, y1: number, n = 32, to: Turn = plain, o: Partial<Mesh3d> = {}): Mesh3d {
  const pts: P3[] = [];
  for (const y of [y0, y1]) for (let i = 0; i < n; i++) pts.push([x + r * Math.cos((2 * Math.PI * i) / n), y, z + r * Math.sin((2 * Math.PI * i) / n)]);
  const faces = [Array.from({ length: n }, (_, i) => i), Array.from({ length: n }, (_, i) => 2 * n - 1 - i), ...Array.from({ length: n }, (_, i) => [i, n + i, n + ((i + 1) % n), (i + 1) % n])];
  return mesh(pts, faces, o, to);
}
/** 가로 L·두께 t·높이 h인 벽에 [x0, x1]×[z0, z1] 구멍들(두께를 뚫음) — 구멍마다 네 옆면 */
export function holed(L: number, t: number, h: number, holes: [number, number, number, number][], to: Turn = plain): Mesh3d {
  const xs = [...new Set([0, L, ...holes.flatMap((q) => [q[0], q[1]])])].sort((a, b) => a - b);
  const zs = [...new Set([0, h, ...holes.flatMap((q) => [q[2], q[3]])])].sort((a, b) => a - b);
  const open = (i: number, k: number): boolean => i < 0 || k < 0 || i > xs.length - 2 || k > zs.length - 2 || holes.some((q) => xs[i]! >= q[0] && xs[i + 1]! <= q[1] && zs[k]! >= q[2] && zs[k + 1]! <= q[3]);
  const pts: P3[] = [];
  const at = (i: number, y: number, k: number): number => pts.push([xs[i]!, y, zs[k]!]) - 1;
  const faces: number[][] = [];
  for (let i = 0; i < xs.length - 1; i++)
    for (let k = 0; k < zs.length - 1; k++) {
      if (open(i, k)) continue;
      faces.push([at(i, 0, k), at(i + 1, 0, k), at(i + 1, 0, k + 1), at(i, 0, k + 1)], [at(i, t, k), at(i, t, k + 1), at(i + 1, t, k + 1), at(i + 1, t, k)]);
      if (open(i - 1, k)) faces.push([at(i, 0, k), at(i, 0, k + 1), at(i, t, k + 1), at(i, t, k)]);
      if (open(i + 1, k)) faces.push([at(i + 1, 0, k), at(i + 1, t, k), at(i + 1, t, k + 1), at(i + 1, 0, k + 1)]);
      if (open(i, k - 1)) faces.push([at(i, 0, k), at(i, t, k), at(i + 1, t, k), at(i + 1, 0, k)]);
      if (open(i, k + 1)) faces.push([at(i, 0, k + 1), at(i + 1, 0, k + 1), at(i + 1, t, k + 1), at(i, t, k + 1)]);
    }
  return mesh(pts, faces, {}, to);
}
