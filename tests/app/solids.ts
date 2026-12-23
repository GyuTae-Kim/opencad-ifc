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
/** 속이 빈 것의 단면(x·z 평면의 점들, 시계 반대): 네모와 둥근 것. grow만큼 키우거나(음수면 줄인다) */
export type Section = (grow: number) => [number, number][];
export const rect = (w: number, h: number): Section => (g) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [x! * (w / 2 + g), z! * (h / 2 + g)]);
export const round = (r: number, n = 32): Section => (g) => Array.from({ length: n }, (_, i) => [(r + g) * Math.cos((2 * Math.PI * i) / n), (r + g) * Math.sin((2 * Math.PI * i) / n)]);
/**
 * 단면을 자세들(stations)로 이어 만든 관(51차). 자세는 단면의 점 (x, 0, z)를 제자리로 옮긴다: 둘이면 곧은 덕트, 여럿이면 엘보나 꺾인 것이다.
 * wall을 주면 판의 두께가 그만한 속 빈 관이고(양 끝이 트임), 아니면 속이 찬 것이다. 단면을 자세마다 다르게 주면 축소관이 된다
 */
export function tube(section: Section | readonly Section[], stations: readonly Turn[], wall = 0): Mesh3d {
  const at = (i: number): Section => (typeof section === 'function' ? section : section[i]!);
  const pts: P3[] = [];
  const n = at(0)(0).length;
  for (const g of wall ? [0, -wall] : [0]) stations.forEach((to, i) => pts.push(...at(i)(g).map(([x, z]) => to([x, 0, z]))));
  const [m, all] = [stations.length, stations.length * n];
  const id = (i: number, k: number, inner = 0): number => inner * all + i * n + (k % n);
  const ks = Array.from({ length: n }, (_, k) => k);
  const faces: number[][] = [];
  for (let i = 0; i + 1 < m; i++) for (const k of ks) for (const q of wall ? [0, 1] : [0]) faces.push(q ? [id(i, k, 1), id(i, k + 1, 1), id(i + 1, k + 1, 1), id(i + 1, k, 1)] : [id(i, k), id(i + 1, k), id(i + 1, k + 1), id(i, k + 1)]);
  for (const [i, back] of [[0, false], [m - 1, true]] as const) {
    const own = wall ? ks.map((k) => [id(i, k), id(i, k + 1), id(i, k + 1, 1), id(i, k, 1)]) : [ks.map((k) => id(i, k))];
    faces.push(...own.map((f) => (back ? [...f].reverse() : f)));
  }
  return mesh(pts, faces);
}
/** 곧은 관: y축으로 from에서 to까지(그 뒤에 자세로 옮긴다) */
export const straight = (section: Section, from: number, to: number, wall = 0, place: Turn = plain): Mesh3d => tube(section, [from, to].map((s): Turn => ([x, , z]) => place([x, s, z])), wall);
/** 90° 엘보: 원점에서 +y로 떠나 +x로 꺾는다(가운데 선의 반지름 r, 조각 n) */
export const elbow = (section: Section, r: number, wall = 0, n = 8, place: Turn = plain): Mesh3d =>
  tube(section, Array.from({ length: n + 1 }, (_, i): Turn => ([x, , z]) => {
    const a = (Math.PI / 2) * (i / n);
    return place([r - (r - x) * Math.cos(a), (r - x) * Math.sin(a), z]);
  }), wall);
/** 축에 나란한 칸들로 만든 입체(51차): 상자들(더하는 것)에서 상자들(빼는 것)을 뺀다. 티·테두리 달린 덕트·뚫린 상자처럼 sweep으로 만들 수 없는 것. 상자는 [x0,y0,z0,x1,y1,z1] */
export type Cell = readonly [number, number, number, number, number, number];
export function cells(add: readonly Cell[], cut: readonly Cell[] = [], place: Turn = plain): Mesh3d {
  const lines = [0, 1, 2].map((k) => [...new Set([...add, ...cut].flatMap((b) => [b[k]!, b[k + 3]!]))].sort((a, b) => a - b));
  const has = (list: readonly Cell[], p: readonly number[]): boolean => list.some((b) => p.every((v, k) => v > b[k]! && v < b[k + 3]!));
  const full = (i: readonly number[]): boolean => {
    if (i.some((v, k) => v < 0 || v >= lines[k]!.length - 1)) return false;
    const p = i.map((v, k) => (lines[k]![v]! + lines[k]![v + 1]!) / 2);
    return has(add, p) && !has(cut, p);
  };
  const pts: P3[] = [];
  const faces: number[][] = [];
  const ids = new Map<string, number>();
  const id = (i: readonly number[]): number => ids.get(i.join()) ?? (ids.set(i.join(), pts.push(place([lines[0]![i[0]!]!, lines[1]![i[1]!]!, lines[2]![i[2]!]!])) - 1), pts.length - 1);
  lines[0]!.forEach((_, x) => lines[1]!.forEach((_, y) => lines[2]!.forEach((_, z) => {
    if (!full([x, y, z])) return;
    for (let k = 0; k < 3; k++) for (const side of [0, 1]) {
      const next = [x, y, z].map((v, q) => (q === k ? v + (side ? 1 : -1) : v));
      if (full(next)) continue;
      const [u, v] = [(k + 1) % 3, (k + 2) % 3];
      const f = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([p, q]) => id([x, y, z].map((c, e) => c + (e === k ? side : e === u ? p! : e === v ? q! : 0))));
      faces.push(side ? f : f.reverse());
    }
  })));
  return mesh(pts, faces);
}
