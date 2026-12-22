/**
 * 닫힌 그물 하나를 볼록 칸들로 나눈다(31차 — 돌출이 아닌 오목한 입체로 빼기·교집합·합집합).
 * 회전·쓸기·면으로 적은 입체는 단면을 모르므로, 그물 자신의 면이 놓인 평면으로 공간을 거듭 둘로 나눈다(이진 공간 분할).
 * 1. 껍질: 경계 상자를 그물이 온통 한쪽에 놓이는 면의 평면들로 깎은 볼록 다면체.
 * 2. 남은 면 가운데 하나의 평면으로 칸을 둘로 나누기를 면이 남지 않을 때까지 되풀이한다. 마지막에 나눈 면의 법선 쪽 칸이 그물 밖, 반대쪽이 안이다.
 * 3. 안쪽 칸들의 부피 합이 그물의 부피와 다르면(제 몸을 지나는 그물, 면 방향이 섞인 그물) null — 부르는 쪽이 자르지 않고 알린다.
 * 같은 평면은 번호 하나를 함께 쓴다. clip.ts가 같은 번호로 맞닿은 칸들의 뚜껑을 서로 지운다.
 *
 * meshBoolean은 두 그물 가운데 삼각형이 적은 쪽을 칸으로 나누고 다른 쪽 그물을 그 칸들로 자른다(벽 하나에 고리 하나를 빼면 벽을 나눈다).
 */
import type { Rgba } from '../../../contracts';
import type { V3 } from '../../../kernel/math';
import { bounds, flipMesh, isWatertight, mainTint, signedVolume, TriMesh, weldMesh } from '../mesh';
import { type CutRegion, type Facet, OUT_OF_TIME, planarFaces, type Plane, subtractRegion } from './clip';

/** 볼록 칸 = 그 면들 */
type Cell = Facet[];

interface Cells {
  planes: Plane[];
  shell: Cell;
  /** 껍질 안에서 그물 안쪽·바깥쪽 칸들 */
  inside: Cell[];
  outside: Cell[];
}

const at = (pos: ArrayLike<number>, v: number): V3 => [pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!];

/** 닫힌 그물이 아니거나 칸으로 나눈 부피가 맞지 않으면 null. over가 참이 되면 OUT_OF_TIME을 던진다 */
function meshCells(m: TriMesh, eps0: number, over: () => boolean): Cells | null {
  const { pos, tris } = weldMesh(m);
  if (!isWatertight(pos, tris)) return null;
  const [lo, hi] = bounds(pos);
  const eps = Math.max(eps0, Math.max(...lo.map(Math.abs), ...hi.map(Math.abs)) * 1e-14);
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  let volume = 0;
  for (let t = 0; t < tris.length; t += 3) volume += det(lo, at(pos, tris[t]!), at(pos, tris[t + 1]!), at(pos, tris[t + 2]!));
  if (!(Math.abs(volume) > eps * size * size)) return null;
  // 면이 안쪽을 보게 적힌 입체는 뒤집어 읽는다
  if (volume < 0)
    for (let t = 0; t < tris.length; t += 3) {
      const x = tris[t + 1]!;
      tris[t + 1] = tris[t + 2]!;
      tris[t + 2] = x;
    }

  // 한 평면에서 이어진 면마다 평면 하나(넓이로 무게를 준 법선)
  const face = planarFaces(pos, tris, eps);
  const sum: V3[] = Array.from({ length: face.count }, () => [0, 0, 0]);
  const on: number[][] = Array.from({ length: face.count }, () => []);
  for (let t = 0; t < tris.length; t += 3) {
    const f = face.of[t / 3]!;
    const a = at(pos, tris[t]!), b = at(pos, tris[t + 1]!), c = at(pos, tris[t + 2]!);
    const s = sum[f]!;
    s[0] += (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    s[1] += (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    s[2] += (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    on[f]!.push(tris[t]!, tris[t + 1]!, tris[t + 2]!);
  }
  const planes: Plane[] = [];
  const side = (ref: number, p: V3): number => {
    const q = planes[ref < 0 ? ~ref : ref]!;
    const d = q.n[0] * p[0] + q.n[1] * p[1] + q.n[2] * p[2] - q.c;
    return ref < 0 ? -d : d;
  };
  const normal = (ref: number): V3 => (ref < 0 ? (planes[~ref]!.n.map((x) => -x) as V3) : planes[ref]!.n);
  const refs = new Array<number>(face.count).fill(NaN);
  const candidate: (Plane | null)[] = sum.map((s, f) => {
    const l = Math.hypot(s[0], s[1], s[2]);
    if (!(l > eps * eps)) return null;
    const n: V3 = [s[0] / l, s[1] / l, s[2] / l];
    let c = 0;
    for (const v of on[f]!) c += n[0] * pos[v * 3]! + n[1] * pos[v * 3 + 1]! + n[2] * pos[v * 3 + 2]!;
    return { n, c: c / on[f]!.length };
  });
  const register = (f: number, p: Plane): number => {
    for (let i = 0; i < planes.length; i++) {
      const q = planes[i]!.n;
      const d = q[0] * p.n[0] + q[1] * p.n[1] + q[2] * p.n[2];
      if (Math.abs(d) > 1 - 1e-9 && on[f]!.every((v) => Math.abs(side(i, at(pos, v))) <= eps)) return d > 0 ? i : ~i;
    }
    return planes.push(p) - 1;
  };
  // 1. 껍질: 그물이 온통 안쪽에 놓이는 면의 평면(법선이 바깥)들로 경계 상자를 깎는다
  let shell = boxCell(lo, hi);
  const nv = pos.length / 3;
  candidate.forEach((p, f) => {
    if (!p) return;
    for (let v = 0; v < nv; v++) if (p.n[0] * pos[v * 3]! + p.n[1] * pos[v * 3 + 1]! + p.n[2] * pos[v * 3 + 2]! - p.c > eps) return;
    const known = planes.length;
    const ref = (refs[f] = register(f, p));
    if (ref < known) return;
    const [back] = splitCell(shell, ref, normal(ref), (q) => side(ref, q), eps);
    if (back) shell = back;
    // 상자의 면과 같은 평면이면 그 면이 이 평면이다
    for (const x of shell) if (Number.isNaN(x.ref) && x.ring.every((q) => Math.abs(side(ref, q)) <= eps)) x.ref = ref;
  });
  const bearing = planes.length;
  candidate.forEach((p, f) => {
    if (p && Number.isNaN(refs[f]!)) refs[f] = register(f, p);
  });
  // 상자에서 남은 면(그물이 점이나 변으로만 닿는 쪽)
  for (const x of shell)
    if (Number.isNaN(x.ref)) {
      const n = normalOf(x.ring);
      x.ref = planes.push({ n, c: n[0] * x.ring[0]![0] + n[1] * x.ring[0]![1] + n[2] * x.ring[0]![2] }) - 1;
    }

  // 2. 껍질에 놓이지 않은 면들로 거듭 나눈다
  const polys: Facet[] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const ref = refs[face.of[t / 3]!]!;
    if (Number.isNaN(ref) || (ref >= 0 && ref < bearing)) continue;
    polys.push({ ref, ring: [at(pos, tris[t]!), at(pos, tris[t + 1]!), at(pos, tris[t + 2]!)] });
  }
  const inside: Cell[] = [], outside: Cell[] = [];
  const stack: { cell: Cell; polys: Facet[]; out: boolean }[] = [{ cell: shell, polys, out: false }];
  while (stack.length) {
    if (over()) throw OUT_OF_TIME;
    const { cell, polys: list, out } = stack.pop()!;
    if (!list.length) {
      (out ? outside : inside).push(cell);
      continue;
    }
    const ref = pickPlane(list, side, eps);
    const [back, front] = splitCell(cell, ref, normal(ref), (p) => side(ref, p), eps);
    const pb: Facet[] = [], pf: Facet[] = [];
    for (const p of list) {
      if (p.ref === ref || p.ref === ~ref) continue;
      const [b, f] = splitRing(p.ring, p.ring.map((q) => side(ref, q)), eps);
      if (b) pb.push(b === p.ring ? p : { ref: p.ref, ring: b });
      if (f) pf.push(f === p.ring ? p : { ref: p.ref, ring: f });
    }
    if (back) stack.push({ cell: back, polys: pb, out: false });
    if (front) stack.push({ cell: front, polys: pf, out: true });
  }

  // 3. 부피 검산
  let got = 0;
  for (const c of inside) got += cellVolume(c);
  if (Math.abs(got - Math.abs(volume) / 6) > (1e-6 * Math.abs(volume)) / 6 + eps * size * size * 8) return null;
  const solid = (c: Cell): Cell => c.filter((x) => ringArea(x.ring) > eps * size);
  const thick = (c: Cell): boolean => cellVolume(c) > 4 * eps * c.reduce((a, x) => a + ringArea(x.ring), 0);
  return { planes, shell: solid(shell), inside: inside.filter(thick).map(solid), outside: outside.filter(thick).map(solid) };
}

export type BooleanOp = 'DIFFERENCE' | 'INTERSECTION' | 'UNION';

/**
 * 두 닫힌 그물의 불리언. 어느 쪽도 칸으로 나눌 수 없거나 결과가 닫히지 않으면 null(부르는 쪽이 원래 모양을 두고 알린다).
 * over가 참이 되면 OUT_OF_TIME을 던진다.
 * 면마다 색(tint)은 A의 것만 남는다. A를 칸으로 나눈 길은 A의 면을 새로 만들어 짝이 없으니 A에서 가장 넓게 쓴 색 하나로 둔다.
 */
export function meshBoolean(op: BooleanOp, a: TriMesh, b: TriMesh, eps: number, over: () => boolean): TriMesh | null {
  const [al, ah] = bounds(a.p), [bl, bh] = bounds(b.p);
  if (al.some((x, k) => x > bh[k]! + eps || bl[k]! > ah[k]! + eps)) {
    const out = new TriMesh();
    if (op !== 'INTERSECTION') out.append(a);
    if (op === 'UNION') out.append(b);
    return out;
  }
  if (!isWatertight(a.p, a.i) || !isWatertight(b.p, b.i)) return null;
  if (signedVolume(b) < 0) {
    const t = new TriMesh();
    t.append(b);
    flipMesh(t);
    b = t;
  }
  for (const other of a.triangleCount < b.triangleCount ? [a, b] : [b, a]) {
    const cells = meshCells(other, eps, over);
    if (!cells) continue;
    const m = other === a ? b : a;
    let r: TriMesh;
    if (op === 'DIFFERENCE' && other === a) {
      // A의 겉면에서 (B ∩ A)를 뺀 것: 안쪽 칸만 남기는 영역에 A의 겉면을 뒤집어 더하면 −(A − B)이다
      const { region, surface } = solidKeep(cells);
      const x = subtractRegion(m, region, eps, surface, over);
      if (!x?.capsOk) continue;
      r = x.mesh;
      flipMesh(r);
    } else {
      const { region, surface } = op === 'INTERSECTION' ? solidKeep(cells) : solidCut(cells);
      const x = subtractRegion(m, region, eps, op === 'UNION' ? surface : [], over);
      if (x && !x.capsOk) continue;
      r = new TriMesh();
      r.append(x ? x.mesh : m);
      if (!x && op === 'UNION') r.append(other);
    }
    if (m !== a) {
      delete r.tint;
      if (a.tint) r.tint = new Array<Rgba | null>(r.triangleCount).fill(mainTint(a, true));
    }
    if (!r.triangleCount || isWatertight(r.p, r.i)) return r;
  }
  return null;
}

const refsOfCell = (c: Cell) => c.map((x) => x.ref);

/** 그물 안쪽을 빼는 영역과, 그 겉면(합집합에서 도로 붙일 면) */
function solidCut(c: Cells): { region: CutRegion; surface: Facet[] } {
  // 껍질의 면은 바깥을, 바깥쪽 칸의 면은 그 칸의 바깥(= 그물 안)을 본다. 뒤쪽은 뒤집어 넣는다
  return {
    region: { planes: c.planes, shell: refsOfCell(c.shell), keep: c.outside.map(refsOfCell) },
    surface: [...c.shell, ...c.outside.flat().map((x) => ({ ref: ~x.ref, ring: x.ring }))],
  };
}

/** 그물 안쪽만 남기는 영역(껍질 없음 — 온 공간에서 안쪽 칸만 남긴다)과, 안팎을 뒤집은 겉면 */
function solidKeep(c: Cells): { region: CutRegion; surface: Facet[] } {
  return {
    region: { planes: c.planes, shell: [], keep: c.inside.map(refsOfCell) },
    surface: c.inside.flat().map((x) => ({ ref: ~x.ref, ring: x.ring })),
  };
}

/** 여섯 배 부피 */
function det(o: V3, a: V3, b: V3, c: V3): number {
  const x = a[0] - o[0], y = a[1] - o[1], z = a[2] - o[2];
  const u = b[0] - o[0], v = b[1] - o[1], w = b[2] - o[2];
  const p = c[0] - o[0], q = c[1] - o[1], r = c[2] - o[2];
  return x * (v * r - w * q) + y * (w * p - u * r) + z * (u * q - v * p);
}

function cellVolume(c: Cell): number {
  const o = c[0]!.ring[0]!;
  let v = 0;
  for (const { ring } of c) for (let k = 1; k + 1 < ring.length; k++) v += det(o, ring[0]!, ring[k]!, ring[k + 1]!);
  return v / 6;
}

/** 고리의 넓이 벡터(길이 = 넓이의 두 배) */
function areaVector(r: V3[]): V3 {
  const o = r[0]!;
  const s: V3 = [0, 0, 0];
  for (let k = 1; k + 1 < r.length; k++) {
    const a = r[k]!, b = r[k + 1]!;
    s[0] += (a[1] - o[1]) * (b[2] - o[2]) - (a[2] - o[2]) * (b[1] - o[1]);
    s[1] += (a[2] - o[2]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[2] - o[2]);
    s[2] += (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  }
  return s;
}
const ringArea = (r: V3[]) => Math.hypot(...areaVector(r)) / 2;
function normalOf(r: V3[]): V3 {
  const s = areaVector(r);
  const l = Math.hypot(...s) || 1;
  return [s[0] / l, s[1] / l, s[2] / l];
}

/** 경계 상자의 여섯 면(번호는 아직 없음 — NaN) */
function boxCell(lo: V3, hi: V3): Cell {
  const p = (x: number, y: number, z: number): V3 => [x ? hi[0] : lo[0], y ? hi[1] : lo[1], z ? hi[2] : lo[2]];
  return [
    [p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0)],
    [p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)],
    [p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)],
    [p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0)],
    [p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)],
    [p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)],
  ].map((ring) => ({ ref: NaN, ring }));
}

/** 볼록 고리를 거리 d로 [안쪽, 바깥쪽]으로 나눈다. 한쪽에만 놓이면 그 고리 그대로, 평면에 누운 고리는 어느 쪽도 아니다 */
function splitRing(ring: V3[], d: number[], eps: number): [V3[] | null, V3[] | null] {
  const hasIn = d.some((x) => x < -eps), hasOut = d.some((x) => x > eps);
  if (!hasIn || !hasOut) return [hasIn ? ring : null, hasOut ? ring : null];
  const b: V3[] = [], f: V3[] = [];
  for (let k = 0; k < ring.length; k++) {
    const j = (k + 1) % ring.length;
    const p = ring[k]!, q = ring[j]!, dp = d[k]!, dq = d[j]!;
    if (dp <= eps) b.push(p);
    if (dp >= -eps) f.push(p);
    if ((dp > eps && dq < -eps) || (dp < -eps && dq > eps)) {
      const t = dp / (dp - dq);
      const x: V3 = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      b.push(x);
      f.push(x);
    }
  }
  return [b.length >= 3 ? b : null, f.length >= 3 ? f : null];
}

/** 볼록 칸을 평면 ref로 [안쪽, 바깥쪽]으로 나눈다. 평면이 칸을 지나지 않으면 한쪽은 null */
function splitCell(cell: Cell, ref: number, n: V3, dist: (p: V3) => number, eps: number): [Cell | null, Cell | null] {
  const ds = cell.map((x) => x.ring.map(dist));
  const hasIn = ds.some((d) => d.some((x) => x < -eps)), hasOut = ds.some((d) => d.some((x) => x > eps));
  if (!hasIn || !hasOut) return [hasIn ? cell : null, hasIn ? null : cell];
  const back: Cell = [], front: Cell = [];
  const rim: V3[] = [];
  cell.forEach((x, i) => {
    const [b, f] = splitRing(x.ring, ds[i]!, eps);
    if (b) back.push(b === x.ring ? x : { ref: x.ref, ring: b });
    if (f) front.push(f === x.ring ? x : { ref: x.ref, ring: f });
    for (const p of b ?? f ?? []) if (Math.abs(dist(p)) <= eps && !rim.some((q) => Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) <= 2 * eps)) rim.push(p);
  });
  if (rim.length >= 3) {
    // 자른 자리: 볼록 다각형의 꼭짓점들을 가운데 둘레로 차례를 매긴다(법선 n 쪽에서 반시계)
    const c: V3 = [0, 0, 0];
    for (const p of rim) for (let k = 0; k < 3; k++) c[k] = c[k]! + p[k]! / rim.length;
    const far = rim.reduce((a, p) => (Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) ? p : a));
    const u: V3 = [far[0] - c[0], far[1] - c[1], far[2] - c[2]];
    const v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const angle = (p: V3) => {
      const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2];
      return Math.atan2(x * v[0] + y * v[1] + z * v[2], x * u[0] + y * u[1] + z * u[2]);
    };
    const ring = rim.map((p) => [angle(p), p] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    back.push({ ref, ring });
    front.push({ ref: ~ref, ring: ring.slice().reverse() });
  }
  return [back, front];
}

/** 나눌 평면: 다른 면을 가장 적게 쪼개는 것, 같으면 양쪽을 고르게 나누는 것(평면이 많으면 고르게 뽑은 열여섯만 견준다) */
function pickPlane(polys: Facet[], side: (ref: number, p: V3) => number, eps: number): number {
  const refs = [...new Set(polys.map((p) => p.ref))];
  const step = Math.max(1, refs.length / 16);
  let best = refs[0]!, bestScore = Infinity;
  for (let i = 0; i < refs.length; i += step) {
    const ref = refs[Math.floor(i)]!;
    let cut = 0, balance = 0;
    for (const p of polys) {
      let hasIn = false, hasOut = false;
      for (const q of p.ring) {
        const d = side(ref, q);
        if (d > eps) hasOut = true;
        else if (d < -eps) hasIn = true;
      }
      if (hasIn && hasOut) cut++;
      else balance += hasOut ? 1 : hasIn ? -1 : 0;
    }
    const score = cut * 4 + Math.abs(balance);
    if (score < bestScore) {
      bestScore = score;
      best = ref;
    }
  }
  return best;
}
