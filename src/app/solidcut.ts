/**
 * 단면에서 남은 쪽의 입체 만들기(55차, 순수 — DOM 없음). 3D 모델 저장의 「자른 모양」이 쓴다. 고를 때 나눠 받는다.
 *
 * - 자르기와 뚜껑은 개구부를 빼는 셈(ifc/geom/boolean/clip.ts)을 그대로 쓴다. 평면에 놓인 점은 잘라 내는 쪽으로 세고 그 자리에 뚜껑을 다시 만들므로, 평면이 면·모서리·꼭짓점과
 *   겹쳐도 두께 없는 면이 남지 않는다. 뚜껑의 색은 그 요소의 색이다(면마다 색이 다르면 화면이 요소의 색으로 삼는 가장 넓은 색).
 * - 뚜껑은 닫힌 입체에만 만든다. 닫혔는지는 간섭·형상 수량·STL과 같은 셈(shapeOf · solidgauge.ts torn)으로 보고, 요소 안의 입체마다 따로 자른다(겹쳐 놓인 두 입체의 단면을 한데 이으면
 *   겹친 곳이 구멍이 된다). 닫히지 않은 면은 자르기만 하고 부르는 쪽에 알린다. 속이 어디인지 모르는 면에 뚜껑을 지어내지 않는다.
 * - 단면에 걸치지 않는 그물은 그대로 둔다: 같은 형상을 나눠 쓰는 요소들이 파일에서도 나눠 쓰이고 법선도 바뀌지 않는다.
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { Rgba } from '../contracts';
import { convexRegion, edgesOf, flipPlane, subtractRegion, traceRings } from '../ifc/geom/boolean/clip';
import { finishMesh, paintVertices, TriMesh, triangulateRegion, weldExact64 } from '../ifc/geom/mesh';
import { packNormalsInt8 } from '../ifc/geom/pack';
import { shapeOf, trianglesOf, weld } from './clashgeom';
import { torn } from './solidgauge';

type V3 = [number, number, number];

/** 단면 평면 하나(코어 규칙: normal·p > offset 쪽을 잘라 낸다) */
export interface CutPlane {
  normal: readonly number[];
  offset: number;
}
export interface CutItem {
  /** 남은 형상(모두 잘려 나갔으면 빈 배열) */
  meshes: Mesh3d[];
  /** 닫히지 않아 잘린 자리를 막지 못했다 */
  open: boolean;
}

/** 평면에 놓인 것으로 보는 거리(m). 형상의 좌표는 float32라 원점에서 멀수록 반올림이 커진다(±10 m에서 0.0025 mm, ±100 m에서 0.025 mm). 자른 자리도 이만큼까지 옮겨 앉을 수 있다 */
export function epsOf(P: ArrayLike<number>): number {
  let far = 8;
  for (let i = 0; i < P.length; i++) far = Math.max(far, Math.abs(P[i]!));
  return far * 2.5e-7;
}
/** 색이 다른 면마다 나뉜 그물을 잇는 거리(m — shapeOf와 같다) */
const JOIN = 1e-5;

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const over = (p: CutPlane, P: ArrayLike<number>, i: number): number => p.normal[0]! * P[i]! + p.normal[1]! * P[i + 1]! + p.normal[2]! * P[i + 2]! - p.offset;

/** 점들이 평면들의 남는 쪽에 다 들면 1, 한 평면에서 다 잘려 나가면 −1, 걸치면 0 */
function side(P: ArrayLike<number>, planes: readonly CutPlane[], eps = epsOf(P)): -1 | 0 | 1 {
  let all: 0 | 1 = 1;
  for (const p of planes) {
    let [inside, outside] = [true, true];
    for (let i = 0; i < P.length && (inside || outside); i += 3) {
      const d = over(p, P, i);
      if (d > eps) inside = false;
      else if (d < -eps) outside = false;
    }
    if (inside) continue;
    if (outside) return -1;
    all = 0;
  }
  return all;
}

/** 그물을 감싸는 상자의 여덟 꼭짓점(장면 좌표). 걸치지 않는 그물을 삼각형을 펴 보지 않고 고른다 */
function corners(m: Mesh3d, boxes: Map<object, number[]>): number[] {
  let b = boxes.get(m.positions);
  if (!b) {
    b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < m.positions.length; i++) {
      const v = m.positions[i]!;
      // Math.min·Math.max는 읽을 수 없는 값(NaN)을 끝까지 남긴다
      b[i % 3] = Math.min(b[i % 3]!, v);
      b[(i % 3) + 3] = Math.max(b[(i % 3) + 3]!, v);
    }
    boxes.set(m.positions, b);
  }
  const [o, M] = [m.origin ?? [0, 0, 0], m.matrix];
  const out: number[] = [];
  for (let c = 0; c < 8; c++) {
    const p = [0, 1, 2].map((k) => b[c & (1 << k) ? k + 3 : k]! + o[k]!);
    out.push(...(M ? [0, 1, 2].map((k) => M[k]! * p[0]! + M[k + 4]! * p[1]! + M[k + 8]! * p[2]! + M[k + 12]!) : p));
  }
  return out;
}

/**
 * 뚜껑과 겉면을 다시 삼각화할 때 거의 한 직선에 놓인 점을 버려 생긴 실 같은 틈을 메운다(두면 다음 평면이 그 틈에서 고리를 잇지 못한다). 짝이 없는 변이 남지 않으면 true.
 * wide이면 빠진 뚜껑까지 채운다: 고리에서 거의 한 직선인 점을 빼고 나눈 뒤 뺀 점마다 실을 붙인다. 한 평면에서 경계가 정해지면 채울 자리도 하나로 정해진다
 */
function mend(m: TriMesh, eps: number, wide = false): boolean {
  const { ids, rep } = weldExact64(m.p);
  const { rings } = traceRings(edgesOf(Array.from({ length: m.triangleCount }, (_, t) => [ids[m.i[t * 3]!]!, ids[m.i[t * 3 + 1]!]!, ids[m.i[t * 3 + 2]!]!])));
  const add = (a: number, b: number, c: number): void => {
    m.tri(rep[a]!, rep[c]!, rep[b]!);
    m.tint?.push(null);
  };
  let [whole, again] = [true, false];
  for (const ring of rings) {
    const at = (v: number): V3 => [m.p[rep[v]! * 3]!, m.p[rep[v]! * 3 + 1]!, m.p[rep[v]! * 3 + 2]!];
    const from = (v: number, o: V3): V3 => ((p) => [p[0] - o[0], p[1] - o[1], p[2] - o[2]])(at(v));
    const o = at(ring[0]!);
    const n: V3 = [0, 0, 0];
    let round = 0;
    ring.forEach((v, i) => {
      const w = ring[(i + 1) % ring.length]!;
      round += len(from(v, at(w)));
      cross(from(v, o), from(w, o)).forEach((x, k) => (n[k]! += x / 2));
    });
    const area = len(n);
    if (area <= 4 * eps * round) {
      for (let k = 1; k + 1 < ring.length; k++) add(ring[0]!, ring[k]!, ring[k + 1]!);
      continue;
    }
    if (!wide) {
      whole = false;
      continue;
    }
    const bent = (v: number, i: number, r: readonly number[]): boolean => {
      const [a, b] = [r[(i || r.length) - 1]!, r[(i + 1) % r.length]!];
      const u = from(b, at(a));
      return len(cross(u, from(v, at(a)))) > 8 * eps * len(u);
    };
    let keep = ring;
    for (let i = 0; i < keep.length && keep.length > 3; ) keep = bent(keep[i]!, i, keep) ? (i++, keep) : keep.filter((_, k) => k !== i);
    const x = from(keep[1]!, at(keep[0]!));
    const X = x.map((v) => v / len(x)) as V3;
    const Y = cross(n.map((v) => v / area) as V3, X);
    const t = triangulateRegion({ outer: keep.map((v) => ((p) => [dot(p, X), dot(p, Y)])(from(v, o))), holes: [] });
    for (let k = 0; k < t.length; k += 3) add(keep[t[k]!]!, keep[t[k + 1]!]!, keep[t[k + 2]!]!);
    // 뺀 점은 남은 두 점 사이의 실로
    const first = ring.indexOf(keep[0]!);
    const path = [...ring.slice(first), ...ring.slice(0, first), keep[0]!];
    const stay = new Set(keep);
    let last = 0;
    for (let k = 1; k < path.length; k++) {
      if (!stay.has(path[k]!)) continue;
      for (let e = last + 1; e < k; e++) add(path[last]!, path[e]!, path[e + 1]!);
      last = k;
    }
    again = true;
  }
  return again ? mend(m, eps) : whole;
}

/**
 * 거의 한 직선인 꼭짓점들이 평면에 걸리면 뚜껑을 나누지 못할 때가 있다. 그때만 평면을 남는 쪽으로 이만큼(epsOf의 곱) 옮겨 다시 자른다(±8 m에서 0.012~0.06 mm).
 * 그래도 안 되면 제자리에서 자르고 빠진 뚜껑을 채운다
 */
const NUDGES = [0, 6, 13, 29, 0];

/** 닫힌 입체를 평면마다 자르고 막는다. 막지 못하면 null */
function* sealed(m: TriMesh, planes: readonly CutPlane[], eps: number): Generator<void, TriMesh | null> {
  let cur = m;
  for (const p of planes) {
    let done: TriMesh | null = null;
    for (const [i, k] of NUDGES.entries()) {
      yield;
      const c = p.offset - k * eps;
      const r = subtractRegion(cur, convexRegion([flipPlane({ n: [p.normal[0]!, p.normal[1]!, p.normal[2]!], c })]), eps);
      if (!r) done = cur;
      else if ((mend(r.mesh, eps) && r.capsOk) || (i === NUDGES.length - 1 && mend(r.mesh, eps, true))) {
        done = r.mesh;
        // 뚜껑은 면마다의 색이 아니라 요소의 색으로
        const { p: P, i: I, tint } = done;
        const on = (v: number): boolean => Math.abs(over(p, P, v * 3) + k * eps) <= 5 * eps;
        tint?.forEach((_, t) => {
          if (on(I[t * 3]!) && on(I[t * 3 + 1]!) && on(I[t * 3 + 2]!)) tint[t] = null;
        });
      }
      if (done) break;
    }
    if (!done?.i.length) return done;
    cur = done;
  }
  return cur;
}

/** 삼각형마다 잘라 낸 쪽을 버린다(뚜껑 없이). 실제로 걸친 것이 있으면 crossed */
function trim(P: Float64Array, planes: readonly CutPlane[], tint: readonly (Rgba | null)[] | undefined, to: TriMesh): boolean {
  const eps = epsOf(P);
  let crossed = false;
  const p: number[] = [], idx: number[] = [], colors: (Rgba | null)[] = [];
  for (let o = 0; o < P.length; o += 9) {
    let poly = [0, 3, 6].map((e) => [P[o + e]!, P[o + e + 1]!, P[o + e + 2]!]);
    for (const plane of planes) {
      const d = poly.map((v) => over(plane, v, 0));
      if (d.every((x) => x <= eps)) continue;
      crossed = true;
      poly = poly.flatMap((a, i) => {
        const j = (i + 1) % poly.length;
        const [b, u, v] = [poly[j]!, d[i]!, d[j]!];
        const cut = (u > eps && v < -eps) || (u < -eps && v > eps);
        return [...(u <= eps ? [a] : []), ...(cut ? [a.map((x, k) => x + ((b[k]! - x) * u) / (u - v))] : [])];
      });
      if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;
    const at = p.length / 3;
    for (const v of poly) p.push(v[0]!, v[1]!, v[2]!);
    for (let k = 1; k + 1 < poly.length; k++) {
      idx.push(at, at + k, at + k + 1);
      colors.push(tint?.[o / 9] ?? null);
    }
  }
  if (idx.length) to.append(finishMesh({ p, i: idx }, undefined, tint && colors));
  return crossed;
}

/** 함께 닫히는 그물들(하나이거나, 색마다 나뉜 것)을 자른다 */
function* cutGroup(group: readonly Mesh3d[], planes: readonly CutPlane[], seal: boolean): Generator<void, CutItem> {
  const first = group[0]!;
  const base = (first.color ?? [0.8, 0.8, 0.8, 1]) as Rgba;
  // 면마다 색이 다르면 삼각형의 자리로 색을 찾는다
  const plain = group.every((m) => !m.colors && (m.color ?? base).every((v, k) => v === base[k]));
  const paint = new Map<string, Rgba>();
  const key = (P: Float64Array, o: number): string => [0, 3, 6].map((e) => `${P[o + e]} ${P[o + e + 1]} ${P[o + e + 2]}`).sort().join();
  if (!plain) {
    const same = new Map<string, Rgba>();
    for (const m of group) {
      const P = yield* trianglesOf(m);
      for (let t = 0; t * 9 < P.length; t++) {
        const v = (m.indices ? m.indices[t * 3]! : t * 3) * 4;
        const c = (m.colors ? [m.colors[v]!, m.colors[v + 1]!, m.colors[v + 2]!, m.colors[v + 3]!] : (m.color ?? base)) as Rgba;
        const name = c.join();
        if (!same.has(name)) same.set(name, c);
        paint.set(key(P, t * 9), same.get(name)!);
      }
    }
  }
  const tintOf = (P: Float64Array): (Rgba | null)[] | undefined => (plain ? undefined : Array.from({ length: P.length / 9 }, (_, t) => paint.get(key(P, t * 9)) ?? null));

  const shape = yield* shapeOf(group);
  const out = new TriMesh();
  let open = false;
  for (const s of shape.solids) {
    yield;
    const where = side(s.P, planes);
    if (where < 0) continue;
    const tint = tintOf(s.P);
    let P = s.P;
    if (!seal) {
      // 0.01 mm 안에서 이어 닫은 것은 같은 자리로 모은다
      P = P.slice();
      (yield* weld(s.P, JOIN)).forEach((j, v) => P.set(s.P.subarray(j * 3, j * 3 + 3), v * 3));
    }
    if (!where && !torn(s)) {
      const m = new TriMesh();
      m.p = Array.from(P);
      m.n = m.p.map(() => 0);
      m.i = Array.from({ length: P.length / 3 }, (_, v) => v);
      if (tint) m.tint = tint;
      const r = yield* sealed(m, planes, epsOf(P));
      if (r) {
        if (r.triangleCount) out.append(r);
        continue;
      }
    }
    if (trim(P, planes, tint, out)) open = true;
  }
  if (shape.sheet && trim(shape.sheet.P, planes, tintOf(shape.sheet.P), out)) open = true;
  if (!out.triangleCount) return { meshes: [], open: false };

  const { mesh, colors } = plain ? { mesh: out, colors: null } : paintVertices(out, base);
  const origin = [0, 1, 2].map((k) => Math.round(mesh.p[k]!)) as [number, number, number];
  const normals = new Int8Array((mesh.p.length / 3) * 4);
  packNormalsInt8(mesh.n, normals);
  const { matrix: _, edges: __, colors: ___, ...rest } = first;
  return {
    meshes: [{ ...rest, origin, positions: Float32Array.from(mesh.p, (v, i) => v - origin[i % 3]!), normals, indices: Uint32Array.from(mesh.i), ...(colors ? { colors: Float32Array.from(colors) } : {}), closed: !open && !shape.sheet, doubleSided: open || !!shape.sheet }],
    open,
  };
}

/** 요소 하나의 그물들을 평면들로 자른다. boxes는 여러 요소에 걸쳐 함께 쓰는 기억표 */
export function* cutShape(meshes: readonly Mesh3d[], planes: readonly CutPlane[], boxes = new Map<object, number[]>()): Generator<void, CutItem> {
  const out: CutItem = { meshes: [], open: false };
  const take = function* (group: readonly Mesh3d[], seal: boolean): Generator<void, void> {
    const all = group.map((m) => side(corners(m, boxes), planes));
    if (all.every((s) => s > 0)) return void out.meshes.push(...group);
    if (all.every((s) => s < 0)) return;
    const r = yield* cutGroup(group, planes, seal);
    out.meshes.push(...r.meshes);
    out.open ||= r.open;
  };
  const real = meshes.filter((m) => {
    if (!m.positions.length) return false;
    // 읽을 수 없는 좌표가 든 그물은 그대로 넘긴다: 쓰는 쪽(glb.ts · stl.ts)이 빼고 그 수를 알린다
    const read = corners(m, boxes).every(Number.isFinite);
    if (!read) out.meshes.push(m);
    return read;
  });
  for (const m of real) if (m.closed) yield* take([m], true);
  // 닫혔다고 적히지 않은 그물들은 모여서 닫힐 수 있다(색이 다른 면마다 나뉜 입체)
  const loose = real.filter((m) => !m.closed);
  if (loose.length) yield* take(loose, false);
  return out;
}
