/** 저장한 GLB·STL을 다시 읽어(modelread.ts) 화면의 요소와, 손으로 셈한 답(modelifc.ts)과 요소마다 견준다(54차). 다르면 던진다 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ModelIndexData, Rgba } from '../../src/contracts';
import { closed } from '../../src/app/solidgauge';
import { finish, shapeOf, trianglesOf } from '../../src/app/clashgeom';
import type { ModelClient } from '../../src/app/client';
import { type ModelFile, type ModelItem, nodesOf } from '../../src/app/glb';
import { SceneBuilder } from '../../src/app/scene';
import { TreeModel } from '../../src/app/tree';
import { client, utf8 } from './house';
import type { Truth } from './modelifc';
import { type GlbPiece, readGlb, readStl, upright, volumeOf } from './modelread';

export interface Opened {
  c: ModelClient;
  index: ModelIndexData;
  tree: TreeModel;
  b: SceneBuilder;
}
/** 진짜 워커로 형상까지 연다 */
export async function opened(text: string): Promise<Opened> {
  const c = client();
  const b = new SceneBuilder(1);
  const r = await c.open(1, 'a.ifc', utf8(text), { geometry: true }, { onBatch: (x) => void b.add(x) }).done;
  return { c, index: r.index!, tree: new TreeModel(r.index!.tree, r.index!.classes), b };
}
/** 연 모형의 모든 요소를 담은 파일. place로 그물을 옮길 수 있다(겹친 파일) */
export async function whole(o: Opened, name: string, place: (m: Mesh3d) => Mesh3d = (m) => m): Promise<ModelFile> {
  const by = new Map<number, Mesh3d[]>();
  for (const m of o.b.meshes) {
    const id = Number(m.group!.split(':')[1]);
    (by.get(id) ?? by.set(id, []).get(id)!).push(place(m));
  }
  const items: ModelItem[] = [...by].map(([id, meshes]) => ({ id, meshes }));
  const ids = Uint32Array.from(nodesOf(o.tree, items), (n) => o.tree.t.ids[n]!);
  const guids = await o.c.guids(ids);
  return { name, tree: o.tree, items, guids: new Map(guids.map((g, i) => [ids[i]!, g])) };
}
/** 쓰개가 준 조각들을 이은 것 */
export function together(parts: readonly BlobPart[]): Uint8Array<ArrayBuffer> {
  const list = (parts as readonly ArrayBufferView[]).map((p) => new Uint8Array(p.buffer, p.byteOffset, p.byteLength));
  const out = new Uint8Array(list.reduce((n, a) => n + a.length, 0));
  list.reduce((o, a) => (out.set(a, o), o + a.length), 0);
  return out;
}

const need = (ok: unknown, why: string): void => {
  if (!ok) throw new Error(why);
};
const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** 두 삼각형 묶음에서 가장 멀리 떨어진 꼭짓점 */
const apart = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let d = 0;
  for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i]! - b[i]!));
  return d;
};
const long = (P: ArrayLike<number>): number => {
  let m = 1;
  for (let i = 0; i < P.length; i++) m = Math.max(m, Math.abs(P[i]!));
  return m;
};
/** 정점마다의 화면 색(선형으로) */
function shades(m: Mesh3d, color: Rgba | undefined): Float64Array {
  const I = m.indices!;
  const out = new Float64Array(I.length * 4);
  I.forEach((v, k) => {
    const c = color ?? (m.colors ? m.colors.subarray(v * 4, v * 4 + 4) : m.color);
    for (let e = 0; e < 4; e++) out[k * 4 + e] = e < 3 ? linear(c[e]!) : c[3]!;
  });
  return out;
}

/** 정점마다의 화면 법선: 그물의 정수 법선을 자리의 역행렬의 전치로 옮긴 것 */
function facing(m: Mesh3d): Float64Array {
  const out = new Float64Array(m.indices!.length * 3);
  // 역행렬의 전치 = 늘어난 자리에서도 접평면에 수직으로 남는 것. 세 축의 상을 풀어 구한다
  const M = m.matrix ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const A = [0, 1, 2].map((r) => [0, 1, 2].map((c) => M[c * 4 + r]!));
  const inverse = [0, 1, 2].map((c) => solve(A, [0, 1, 2].map((r) => (r === c ? 1 : 0))));
  m.indices!.forEach((v, k) => {
    const n = [0, 1, 2].map((e) => m.normals![v * 4 + e]!);
    const t = [0, 1, 2].map((r) => n.reduce((s, x, e) => s + x * inverse[r]![e]!, 0));
    const l = Math.hypot(...t);
    out.set(l ? t.map((x) => x / l) : [0, 0, 1], k * 3);
  });
  return out;
}
/** 3×3 연립 방정식(가우스 소거) */
function solve(A: readonly number[][], b: readonly number[]): number[] {
  const R = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < 3; c++) {
    const p = [c, c + 1, c + 2].filter((i) => i < 3).reduce((x, i) => (Math.abs(R[i]![c]!) > Math.abs(R[x]![c]!) ? i : x), c);
    [R[c], R[p]] = [R[p]!, R[c]!];
    for (let i = 0; i < 3; i++) if (i !== c) ((f) => R[i]!.forEach((_, k) => (R[i]![k]! -= f * R[c]![k]!)))(R[i]![c]! / R[c]![c]!);
  }
  return R.map((row, i) => row[3]! / row[i]!);
}

export interface Tally {
  elements: number;
  pieces: number;
  triangles: number;
  /** 손으로 셈한 꼭짓점·부피와 견준 요소 */
  points: number;
  volumes: number;
  /** 자리에서 가장 많이 틀린 것(m) */
  worst: number;
}
export const tally = (): Tally => ({ elements: 0, pieces: 0, triangles: 0, points: 0, volumes: 0, worst: 0 });

/** 요소의 답: 꼭짓점마다 파일에 그 점이 있고, 파일의 점은 모두 답의 상자 안이고, 부피가 같다 */
function answer(P: Float64Array, t: Truth, shift: readonly number[], slack: number, sum: Tally, what: string): void {
  const lo = [0, 1, 2].map((k) => Math.min(...t.points.map((p) => p[k]!)));
  const hi = [0, 1, 2].map((k) => Math.max(...t.points.map((p) => p[k]!)));
  for (const p of t.points) {
    let best = Infinity;
    for (let i = 0; i < P.length; i += 3) best = Math.min(best, Math.hypot(P[i]! + shift[0]! - p[0], P[i + 1]! + shift[1]! - p[1], P[i + 2]! + shift[2]! - p[2]));
    need(best < slack, `${what}: 꼭짓점 ${p.join()}이 ${best} m 떨어짐`);
    sum.worst = Math.max(sum.worst, best);
  }
  for (let i = 0; i < P.length; i++) need(P[i]! + shift[i % 3]! > lo[i % 3]! - slack && P[i]! + shift[i % 3]! < hi[i % 3]! + slack, `${what}: 상자 밖의 점`);
  sum.points++;
  if (t.vol === null) return;
  const v = volumeOf(P);
  need(Math.abs(v - t.vol) < slack * 10 * Math.max(1, t.vol) + 1e-5 * t.vol, `${what}: 부피 ${v} ≠ ${t.vol}`);
  sum.volumes++;
}

/** GLB를 화면의 요소와 견준다. truth는 첫 파일의 답 */
export function checkGlb(bytes: Uint8Array, files: readonly ModelFile[], shift: readonly [number, number, number], truth: readonly Truth[] = [], sum = tally()): Tally {
  const { json, nodes, roots } = readGlb(bytes);
  const used = files.filter((f) => f.items.length);
  need(roots.length === used.length, `뿌리 ${roots.length} ≠ 파일 ${used.length}`);
  let shown = 0;
  for (const [i, f] of used.entries()) {
    const root = nodes[roots[i]!]!;
    need(root.name === f.name, `뿌리 이름 ${root.name}`);
    need(JSON.stringify(root.extras.originShift ?? [0, 0, 0]) === JSON.stringify(shift), '뺀 원점');
    /** GlobalId → 마디 */
    const at = new Map<unknown, number>();
    const walk = (n: number): void => {
      const { extras, children } = nodes[n]!;
      if (extras.GlobalId) {
        need(!at.has(extras.GlobalId), `GlobalId가 둘 ${String(extras.GlobalId)}`);
        at.set(extras.GlobalId, n);
      }
      children.forEach(walk);
    };
    walk(roots[i]!);
    const wanted = new Set<string>();
    for (const item of f.items) {
      const t = f.tree;
      const g = f.guids.get(item.id)!;
      const what = `${f.name} ${g}`;
      // 나무: 위로 오르며 이름·클래스·GlobalId가 트리와 같다
      let n = at.get(g)!;
      for (let k = t.nodeOf(item.id); k >= 0; k = t.t.parent[k]!) {
        const [x, id] = [nodes[n], f.guids.get(t.t.ids[k]!)!];
        need(x && x.extras.GlobalId === id && x.name === (t.t.names[k] || t.className(k)) && x.extras.class === t.className(k), `${what}: 나무의 마디 ${id}`);
        wanted.add(id);
        n = x!.parent;
      }
      need(n === roots[i], `${what}: 뿌리에 닿지 않음`);
      const me = nodes[at.get(g)!]!;
      const have: GlbPiece[] = [...me.pieces, ...me.children.filter((c) => !nodes[c]!.extras.class).flatMap((c) => nodes[c]!.pieces)];
      shown += have.length;
      need(have.length === item.meshes.length, `${what}: 조각 ${have.length} ≠ ${item.meshes.length}`);
      const all: Float64Array[] = [];
      for (const m of item.meshes) {
        const P = finish(trianglesOf(m));
        const C = shades(m, item.color);
        const slack = 4e-7 * long(m.positions) * (m.matrix ? long(m.matrix.subarray(0, 12)) : 1) + 1e-9 * long(P);
        const k = have.findIndex((p) => p.P.length === P.length && apart(upright(p.P), P) <= slack && apart(p.color, C) <= 1e-4);
        need(k >= 0, `${what}: 자리와 색이 같은 조각이 없음(${have.map((p) => `${p.P.length === P.length ? apart(upright(p.P), P) : 'n'}/${p.color.length === C.length ? apart(p.color, C) : 'n'}`).join()} · ${slack})`);
        const [p] = have.splice(k, 1);
        need(p!.twoSided === (m.doubleSided !== false), `${what}: 양면`);
        need(p!.blend === C.some((v, e) => e % 4 === 3 && v < 0.999), `${what}: 투명`);
        need(apart(upright(p!.N!), facing(m)) <= 1e-5, `${what}: 법선`);
        all.push(upright(p!.P));
        sum.pieces++;
        sum.triangles += P.length / 9;
      }
      const joined = new Float64Array(all.reduce((s, a) => s + a.length, 0));
      all.reduce((o, a) => (joined.set(a, o), o + a.length), 0);
      const mine = i ? undefined : truth.find((x) => x.g === Number(g));
      if (mine) answer(joined, mine, shift, 1e-5, sum, what);
      sum.elements++;
    }
    need(at.size === wanted.size, `${f.name}: 담지 않은 요소의 마디 ${at.size - wanted.size}개`);
  }
  need(nodes.reduce((s, n) => s + n.pieces.length, 0) === shown, '주인 없는 조각');
  need((json.meshes?.length ?? 0) <= shown, '메시 수');
  return sum;
}

/** STL을 화면의 요소와 견준다(요소의 차례대로). open은 쓰개가 센 닫히지 않은 요소 */
export function checkStl(bytes: Uint8Array, files: readonly Pick<ModelFile, 'items' | 'guids'>[], shift: readonly number[], open: readonly { file: number; id: number }[], truth: readonly Truth[] = [], sum = tally()): Tally {
  const { head, P, N } = readStl(bytes);
  need(head.endsWith(` ${shift.join(' ')}`) && head.includes('mm'), `머리 ${head}`);
  let o = 0;
  const torn: string[] = [];
  for (const [i, f] of files.entries())
    for (const item of f.items) {
      const from = o;
      for (const m of item.meshes) {
        const Q = finish(trianglesOf(m)).map((v) => v * 1000);
        need(apart(P.subarray(o, o + Q.length), Q) <= 6e-8 * long(Q) + 1e-9, `STL ${item.id}: 자리`);
        o += Q.length;
        sum.pieces++;
        sum.triangles += Q.length / 9;
      }
      const mine = Float64Array.from(P.subarray(from, o), (v) => v / 1000);
      const t = i ? undefined : truth.find((x) => x.g === Number(f.guids.get(item.id)));
      if (t) answer(mine, t, shift, 1e-5 + 1e-7 * long(mine), sum, `STL ${t.g}`);
      const shape = finish(shapeOf(item.meshes));
      if (!closed(shape) || !shape.solids.length) torn.push(`${i}/${item.id}`);
      sum.elements++;
    }
  need(o === P.length, `STL 삼각형 ${P.length / 9} ≠ ${o / 9}`);
  need(torn.join() === open.map((x) => `${x.file}/${x.id}`).join(), `닫히지 않은 요소 ${open.length} ≠ ${torn.length}`);
  for (let t = 0; t < N.length; t += 3) need(Math.abs(Math.hypot(N[t]!, N[t + 1]!, N[t + 2]!) - 1) < 1e-5 || !N[t] && !N[t + 1] && !N[t + 2], 'STL 법선');
  return sum;
}
