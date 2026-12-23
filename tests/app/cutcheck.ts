/**
 * 자른 입체(solidcut.ts)를 앱의 자르기·뚜껑·닫힘 셈을 쓰지 않고 견준다(55차). 다르면 까닭을 던진다.
 * 부피는 뚜껑을 만들지 않고 구한다: 평면들이 만나는 한 점에서 잰 사면체의 합에서는 그 평면에 놓인 뚜껑이 0이므로, 잘린 겉면만 더하면 닫힌 입체의 부피가 된다. 상자는 여덟 귀퉁이의 합과 차로 편다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { CutPlane } from '../../src/app/solidcut';

type P3 = number[];
type Tri = [P3, P3, P3];
export const flat = (P: ArrayLike<number>): Tri[] => Array.from({ length: P.length / 9 }, (_, t) => [0, 3, 6].map((e) => [0, 1, 2].map((k) => P[t * 9 + e + k]!)) as Tri);
/** 그물의 삼각형들(장면 좌표). 거울 자리는 겉이 바깥을 향하게 뒤집는다 */
export function soup(m: Mesh3d): Tri[] {
  const [o, M, I] = [m.origin ?? [0, 0, 0], m.matrix, m.indices ?? Array.from({ length: m.positions.length / 3 }, (_, i) => i)];
  const at = (v: number): P3 => {
    const p = [0, 1, 2].map((k) => m.positions[v * 3 + k]! + o[k]!);
    return M ? [0, 1, 2].map((k) => M[k]! * p[0]! + M[k + 4]! * p[1]! + M[k + 8]! * p[2]! + M[k + 12]!) : p;
  };
  const turned = M && dot([M[0]!, M[1]!, M[2]!], cross([M[4]!, M[5]!, M[6]!], [M[8]!, M[9]!, M[10]!])) < 0;
  return Array.from({ length: I.length / 3 }, (_, t) => [0, turned ? 2 : 1, turned ? 1 : 2].map((e) => at(I[t * 3 + e]!)) as Tri);
}
export const dot = (a: P3, b: P3): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
export const cross = (a: P3, b: P3): P3 => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const less = (a: P3, b: P3): P3 => a.map((v, k) => v - b[k]!);
const facing = ([a, b, c]: Tri): P3 => cross(less(b, a), less(c, a)).map((v) => v / 2);
const height = (p: P3, q: CutPlane): number => dot(q.normal as P3, p) - q.offset;

/** 남는 쪽의 삼각형들 */
export function clipped(tris: readonly Tri[], planes: readonly CutPlane[]): Tri[] {
  return planes.reduce<Tri[]>((list, q) => list.flatMap((t) => {
    const out: P3[] = [];
    t.forEach((a, i) => {
      const b = t[(i + 1) % 3]!;
      const [u, v] = [height(a, q), height(b, q)];
      if (u <= 0) out.push(a);
      if (u * v < 0) out.push(a.map((x, k) => x + ((b[k]! - x) * u) / (u - v)));
    });
    return out.slice(2).map((c, i): Tri => [out[0]!, out[i + 1]!, c]);
  }), [...tris]);
}
/** 세 평면 이하가 만나는 점(모자라면 아무 수직 평면으로 채운다) */
function meet(planes: readonly CutPlane[], near: P3): P3 {
  let p = near;
  const done: P3[] = [];
  for (const q of planes) {
    // 앞의 평면들을 벗어나지 않는 방향으로 다음 평면까지 간다
    const way = done.reduce((d, n) => less(d, n.map((x) => x * dot(d, n))), [...q.normal]);
    const s = height(p, q) / dot(way, q.normal as P3);
    p = p.map((x, k) => x - way[k]! * s);
    const l = Math.hypot(...way);
    done.push(way.map((x) => x / l));
  }
  return p;
}
/** 닫힌 입체에서 남는 쪽의 부피. 평행한 두 평면은 큰 쪽에서 작은 쪽을 뺀다 */
export function keptVolume(tris: readonly Tri[], planes: readonly CutPlane[]): number {
  if (!tris.length) return 0;
  for (const [i, a] of planes.entries())
    for (const [j, b] of planes.entries())
      if (i < j && dot(a.normal as P3, b.normal as P3) < -1 + 1e-9) {
        const rest = planes.filter((_, k) => k !== i && k !== j);
        // b의 반대쪽
        return keptVolume(tris, [...rest, a]) - keptVolume(tris, [...rest, { normal: b.normal.map((v) => -v), offset: -b.offset }]);
      }
  const o = meet(planes, tris[0]![0]);
  return clipped(tris, planes).reduce((s, t) => s + dot(less(t[0], o), cross(less(t[1], o), less(t[2], o))) / 6, 0);
}
export const areaOf = (tris: readonly Tri[]): number => tris.reduce((s, t) => s + Math.hypot(...facing(t)), 0);
/** 변마다 맞은편 방향의 변과 짝이 맞지 않는 것의 수(꼭짓점은 자리가 똑같은 것끼리) */
export function unpaired(tris: readonly Tri[]): number {
  const n = new Map<string, number>();
  for (const t of tris) {
    const k = t.map((p) => p.map((v) => v || 0).join());
    k.forEach((a, i) => {
      const b = k[(i + 1) % 3]!;
      const [key, d] = a < b ? [`${a}|${b}`, 1] : [`${b}|${a}`, -1];
      if (a !== b) n.set(key, (n.get(key) ?? 0) + d);
    });
  }
  return [...n.values()].reduce((s, v) => s + Math.abs(v), 0);
}

export interface CutTally {
  cuts: number;
  crossed: number;
  gone: number;
  /** 부피를 견준 것과 닫힘을 본 것 */
  volumes: number;
  open: number;
  caps: number;
  /** 뚜껑을 나누지 못해 평면을 조금 옮겨 자른 것 */
  nudged: number;
  /** 부피에서 가장 많이 틀린 것(m³)과 그때의 겉넓이로 나눈 두께(m) */
  worst: number;
}
export const cutTally = (): CutTally => ({ cuts: 0, crossed: 0, gone: 0, volumes: 0, open: 0, caps: 0, nudged: 0, worst: 0 });

/** 삼각형의 색 */
const hue = (m: Mesh3d, t: number): string => ((v) => [...(m.colors ? m.colors.subarray(v * 4, v * 4 + 4) : (m.color ?? []))].map((x) => x.toFixed(4)).join())(m.indices ? m.indices[t * 3]! : t * 3);
type Cut = { meshes: readonly Mesh3d[]; open: boolean };
/** 자르기 전후를 견준다. solid = 답이 닫힌 입체인지 */
export function checkCut(before: readonly Mesh3d[], after: Cut, planes: readonly CutPlane[], solid: boolean, sum = cutTally()): CutTally {
  try {
    return compare(before, after, planes, solid, sum, 1);
  } catch {
    // 평면을 옮겨 자른 것은 29배까지 떨어진다. 그 밖은 여기서도 던진다
    const out = compare(before, after, planes, solid, sum, 7);
    out.nudged++;
    return out;
  }
}
function compare(before: readonly Mesh3d[], after: Cut, planes: readonly CutPlane[], solid: boolean, total: CutTally, loose: number): CutTally {
  const sum = { ...total };
  const need = (ok: unknown, why: string): void => {
    if (!ok) throw new Error(why);
  };
  const [was, now] = [before.flatMap(soup), after.meshes.flatMap(soup)];
  const far = Math.max(1, ...was.map((t) => Math.max(...t[0].map(Math.abs))));
  // 평면에 놓인 것으로 보는 거리(좌표의 2.5e-7, 8 m 안에서는 0.002 mm)의 네 곱까지 옮겨 앉을 수 있다
  const slack = loose * 1.2e-6 * Math.max(8, far);
  sum.cuts++;
  const on = (t: Tri, d = slack): boolean => planes.some((q) => t.every((p) => Math.abs(height(p, q)) <= d));
  for (const t of now) for (const p of t) for (const q of planes) need(height(p, q) <= slack, `잘라 낸 쪽에 남은 점 ${height(p, q)}`);
  // 잘리지 않은 겉은 그대로 남는다. 평면에 놓인 것은 뚜껑이라 뺀다
  const kept = clipped(was, planes);
  const rim = was.reduce((s, t) => s + Math.hypot(...less(t[1], t[0])), 0);
  for (const [a, b, what] of [[now, kept, '늘었다'], [kept, now, '줄었다']] as const) {
    const [much, most] = [areaOf(a.filter((t) => !on(t, 2 * slack))), areaOf(b.filter((t) => !on(t, slack / 2)))];
    need(much <= most * (1 + 1e-6) + 4 * slack * rim, `겉이 ${what}: ${much} > ${most}`);
  }
  // 색마다의 겉넓이도 그대로고, 뚜껑은 요소의 색이다
  const base = before.map((m) => m.color?.join());
  const [old, fresh] = [before.flatMap((m) => soup(m).map((t, i) => [hue(m, i), t] as const)), after.meshes.flatMap((m) => soup(m).map((t, i) => [hue(m, i), t] as const))];
  for (const c of new Set([...old, ...fresh].map((x) => x[0]))) {
    const mine = (l: typeof old): Tri[] => l.flatMap(([k, t]) => (k === c ? [t] : []));
    const [far0, far1] = [clipped(mine(old), planes), mine(fresh)];
    need(areaOf(far1.filter((t) => !on(t, 2 * slack))) <= areaOf(far0.filter((t) => !on(t, slack / 2))) * (1 + 1e-6) + 4 * slack * rim, `색 ${c}의 겉`);
  }
  const crosses = areaOf(kept) < areaOf(was) * (1 - 1e-9);
  if (crosses) now.length ? sum.crossed++ : sum.gone++;
  if (!solid) {
    if (after.open) sum.open++;
    return Object.assign(total, sum);
  }
  need(!after.open, '닫힌 입체인데 막지 못했다고 함');
  const gap = after.meshes.reduce((s, m) => s + (m.closed ? unpaired(soup(m)) : 0), 0);
  need(!gap, `짝이 없는 변 ${gap}`);
  need(after.meshes.every((m) => m.closed) || !before.every((m) => m.closed), '닫혔다는 표시가 없음');
  const [v, w] = [keptVolume(now, []), keptVolume(was, planes)];
  const size = areaOf(was);
  need(Math.abs(v - w) <= slack * size + 1e-9, `부피 ${v} ≠ ${w} (겉넓이 ${size})`);
  sum.worst = Math.max(sum.worst, Math.abs(v - w) / size);
  sum.volumes++;
  if (now.some((t) => on(t))) sum.caps++;
  if (crosses && now.length) {
    const lid = fresh.filter(([, t]) => on(t, slack / 4) && areaOf([t]) > 100 * slack * rim);
    const stay = old.filter(([, t]) => on(t));
    if (!stay.length) need(lid.every(([c]) => before.some((m) => c === (m.color ?? []).map((x) => x.toFixed(4)).join())), `뚜껑의 색 ${lid.map((x) => x[0])} ≠ ${base}`);
  }
  return Object.assign(total, sum);
}
