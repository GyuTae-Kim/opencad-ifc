/**
 * GLB(glTF 2.0 이진) 쓰기(순수, DOM 없음 — 54차). Khronos의 glTF 2.0 명세를 직접 읽고 그 규칙대로 적는다.
 *
 * - 길이는 m, 위쪽은 +Y(3.4). 파일마다 뿌리 마디 하나를 두고, 그 회전으로 IFC의 Z위를 Y위로 돌린다(북쪽 +Y가 −Z가 되어 남쪽이 glTF의 앞이다).
 *   마디와 정점의 수는 IFC 좌표(장면 좌표 m, Z위) 그대로다. 원점에서 먼 모형에서 뺀 정수 m는 뿌리 마디의 extras.originShift에 적는다
 * - 공간 구조와 조립품의 나무를 마디의 나무로 옮긴다. 마디의 name은 요소 이름(없으면 클래스)이고, extras에 GlobalId와 class를 둔다.
 *   사용자가 고르면 속성·수량·재질·분류를 더한다(61차 — glbextras.ts)
 * - 마디의 matrix는 이동·회전·배율로 풀려야 한다(3.5.3). 비스듬히 늘어난 사상은 정점에 곱해 적는다. 거울 자리(행렬식 < 0)는 읽는 쪽이 감는 방향을 뒤집어 보므로(3.7.4) 색인을 그대로 둔다
 * - 같은 배열을 쓰는 요소들(IfcMappedItem)은 파일에서도 정점과 메시를 나눠 쓴다. 색만 다르면 정점만 나눠 쓴다
 * - POSITION은 min·max가 있어야 하고, 색인은 그 꼴의 가장 큰 수를 쓰지 못한다(3.7.2.1). baseColorFactor와 COLOR_0은 선형 값이다(화면의 색은 sRGB라 푼다)
 * - 덩이는 JSON(빈칸으로 채움)과 BIN(0으로 채움) 차례이고 4바이트에 맞춘다(4.4). 길이 칸이 32비트라 4 GB를 넘는 파일은 적을 수 없다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, Rgba } from '../contracts';
import type { NodeExtras } from './glbextras';
import type { TreeModel } from './tree';

type V3 = readonly [number, number, number];

/** 담을 요소 하나. color를 주면 형상의 색 대신 그 색이다(화면의 색칠) */
export interface ModelItem {
  id: ExpressId;
  meshes: readonly Mesh3d[];
  color?: Rgba | undefined;
}
export interface ModelFile {
  name: string;
  tree: TreeModel;
  items: readonly ModelItem[];
  /** 요소 id → GlobalId(없는 것은 적지 않는다) */
  guids: ReadonlyMap<ExpressId, string>;
  /** 마디마다 더할 속성(고르지 않았으면 없다) */
  extras?: NodeExtras;
}
/** 만든 파일. 큰 모형에서 이은 사본을 또 만들지 않게 조각으로 둔다 */
export interface Written {
  parts: BlobPart[];
  bytes: number;
  /** 좌표가 수가 아니어서 뺀 요소 */
  lost: number;
}
/** 만든 만큼(삼각형 수)을 알린다 */
export type Tick = (triangles: number) => void;

/** GLB의 길이 칸(32비트)을 넘었다 */
export class GlbTooBig extends Error {}
const LIMIT = 0xffffffff;

export const triangles = (m: Mesh3d): number => Math.floor((m.indices ? m.indices.length : m.positions.length / 3) / 3);

/** 요소들과 그 위의 공간 구조·조립품의 트리 마디(트리의 차례) */
export function nodesOf(tree: TreeModel, items: readonly ModelItem[]): number[] {
  const need = new Uint8Array(tree.size);
  for (const { id } of items) for (let n = tree.nodeOf(id); n >= 0 && !need[n]; n = tree.t.parent[n]!) need[n] = 1;
  const out: number[] = [];
  need.forEach((v, n) => v && out.push(n));
  return out;
}

/** 화면의 색(sRGB) → 선형 */
const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const clamp = (v: number): number => Math.min(1, Math.max(0, v));
/** 이보다 진하면 불투명하게 그린다(뷰어와 같은 자) */
const SOLID = 0.999;

/** 세계 = L·점 + t. L은 열 우선 3×3 */
interface Spot {
  L: number[];
  t: number[];
}
function spotOf(m: Mesh3d): Spot {
  const o = m.origin ?? [0, 0, 0];
  const M = m.matrix;
  if (!M) return { L: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [...o] };
  return { L: [M[0]!, M[1]!, M[2]!, M[4]!, M[5]!, M[6]!, M[8]!, M[9]!, M[10]!], t: [0, 1, 2].map((k) => M[k]! * o[0]! + M[k + 4]! * o[1]! + M[k + 8]! * o[2]! + M[k + 12]!) };
}
const plain = (L: readonly number[]): boolean => L.every((v, k) => v === (k % 4 ? 0 : 1));
/** 회전과 축마다의 배율로 풀리는지(열끼리 수직이고 길이가 있다) */
function separable(L: readonly number[]): boolean {
  const len = [0, 3, 6].map((c) => Math.hypot(L[c]!, L[c + 1]!, L[c + 2]!));
  const dot = (a: number, b: number): boolean => Math.abs(L[a]! * L[b]! + L[a + 1]! * L[b + 1]! + L[a + 2]! * L[b + 2]!) <= 1e-6 * len[a / 3]! * len[b / 3]!;
  return len.every((l) => l > 0) && dot(0, 3) && dot(3, 6) && dot(0, 6);
}
/** 여인수 행렬(법선에 곱한다)과 행렬식 */
function cofactor(L: readonly number[]): { C: number[]; det: number } {
  const [a, b, c, d, e, f, g, h, i] = L as [number, number, number, number, number, number, number, number, number];
  const C = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
  return { C, det: a * C[0]! + b * C[1]! + c * C[2]! };
}

const FLOAT = 5126;
const USHORT = 5123;
const UINT = 5125;

export function* glbOf(files: readonly ModelFile[], shift: V3, tick: Tick = () => undefined): Generator<void, Written> {
  const bin: ArrayBufferView<ArrayBuffer>[] = [];
  let bytes = 0;
  const views: string[] = [];
  const accessors: string[] = [];
  const materials: string[] = [];
  const meshes: string[] = [];
  const nodes: string[] = [];
  let lost = 0;

  const accessor = (a: ArrayBufferView<ArrayBuffer>, target: number, about: string): number => {
    views.push(`{"buffer":0,"byteOffset":${bytes},"byteLength":${a.byteLength},"target":${target}}`);
    bin.push(a);
    bytes += a.byteLength;
    const pad = (4 - (bytes % 4)) % 4;
    if (pad) bin.push(new Uint8Array(pad));
    bytes += pad;
    if (bytes > LIMIT) throw new GlbTooBig();
    return accessors.push(`{"bufferView":${views.length - 1},${about}}`) - 1;
  };
  /** 같은 배열은 한 번만 적는다 */
  const once = <K, T>(memo: Map<K, T>, key: K, make: () => T): T => {
    let v = memo.get(key);
    if (v === undefined) memo.set(key, (v = make()));
    return v;
  };
  const points = new Map<object, Map<string, number>>();
  const normals = new Map<object, Map<string, number>>();
  const tints = new Map<object, number>();
  const orders = new Map<object, Map<string, number>>();
  const paints = new Map<string, number>();
  const bodies = new Map<string, number>();
  const bakes = <T>(memo: Map<object, Map<string, T>>, a: object): Map<string, T> => once(memo, a, () => new Map<string, T>());

  /** 정점 좌표. bake가 있으면 곱해 적는다. 수가 아닌 좌표가 있으면 -1 */
  function* position(P: Float32Array, key: string, bake: readonly number[] | null): Generator<void, number> {
    const memo = bakes(points, P);
    const had = memo.get(key);
    if (had !== undefined) return had;
    const Q = bake ? new Float32Array(P.length) : (P as Float32Array<ArrayBuffer>);
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    let sum = 0;
    for (let i = 0; i < P.length; i += 3) {
      if (!(i % 98304) && i) yield;
      if (bake) for (let k = 0; k < 3; k++) Q[i + k] = bake[k]! * P[i]! + bake[k + 3]! * P[i + 1]! + bake[k + 6]! * P[i + 2]!;
      for (let k = 0; k < 3; k++) {
        const v = Q[i + k]!;
        sum += v;
        if (v < lo[k]!) lo[k] = v;
        if (v > hi[k]!) hi[k] = v;
      }
    }
    const at = Number.isFinite(sum) ? accessor(Q, 34962, `"componentType":${FLOAT},"count":${P.length / 3},"type":"VEC3","min":${JSON.stringify(lo)},"max":${JSON.stringify(hi)}`) : -1;
    memo.set(key, at);
    return at;
  }
  function* normal(N: ArrayLike<number>, key: string, bake: readonly number[] | null): Generator<void, number> {
    const memo = bakes(normals, N);
    const had = memo.get(key);
    if (had !== undefined) return had;
    const n = N.length / 4;
    const out = new Float32Array(n * 3);
    const { C, det } = bake ? cofactor(bake) : { C: [1, 0, 0, 0, 1, 0, 0, 0, 1], det: 1 };
    const way = det < 0 ? -1 : 1;
    for (let i = 0; i < n; i++) {
      if (!(i & 0x7fff) && i) yield;
      const [x, y, z] = [N[i * 4]!, N[i * 4 + 1]!, N[i * 4 + 2]!];
      const v = [0, 1, 2].map((k) => way * (C[k]! * x + C[k + 3]! * y + C[k + 6]! * z));
      const l = Math.hypot(v[0]!, v[1]!, v[2]!);
      // 넓이가 없는 면의 법선은 없다. 명세는 길이 1을 요구한다
      if (l > 0) out.set([v[0]! / l, v[1]! / l, v[2]! / l], i * 3);
      else out[i * 3 + 2] = 1;
    }
    const at = accessor(out, 34962, `"componentType":${FLOAT},"count":${n},"type":"VEC3"`);
    memo.set(key, at);
    return at;
  }
  /** 정점 색(면마다 색이 다른 그물). 옅은 정점이 있는지는 부르는 쪽이 본다 */
  const tint = (c: ArrayLike<number>): number =>
    once(tints, c, () => {
      const out = new Uint16Array(c.length);
      for (let i = 0; i < c.length; i++) out[i] = Math.round((i % 4 === 3 ? clamp(c[i]!) : linear(clamp(c[i]!))) * 65535);
      return accessor(out, 34962, `"componentType":${USHORT},"normalized":true,"count":${c.length / 4},"type":"VEC4"`);
    });
  /** 색인. 정점이 적으면 16비트로, 뒤집힌 자리를 곱해 적었으면 감는 방향을 뒤집어 */
  const order = (I: ArrayLike<number>, count: number, flip: boolean): number =>
    once(bakes(orders, I), flip ? 'flip' : '', () => {
      const small = count <= 65535;
      const out = small ? new Uint16Array(I.length) : new Uint32Array(I.length);
      for (let i = 0; i < I.length; i++) out[i] = I[flip && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i]!;
      return accessor(out, 34963, `"componentType":${small ? USHORT : UINT},"count":${I.length},"type":"SCALAR"`);
    });
  const paint = (c: readonly [number, number, number, number] | null, clear: boolean, twoSided: boolean): number => {
    const factor = c ? [...c.slice(0, 3).map((v) => Number(linear(clamp(v)).toFixed(7))), clear ? Number(clamp(c[3]).toFixed(4)) : 1] : [1, 1, 1, 1];
    const text = `{"pbrMetallicRoughness":{"baseColorFactor":${JSON.stringify(factor)},"metallicFactor":0,"roughnessFactor":0.9}${clear ? ',"alphaMode":"BLEND"' : ''}${twoSided ? ',"doubleSided":true' : ''}}`;
    return once(paints, text, () => materials.push(text) - 1);
  };

  /** 그물 하나 → 메시의 한 몫(primitive)과 놓을 자리. 좌표가 수가 아니면 null */
  function* piece(m: Mesh3d, color: Rgba | undefined): Generator<void, { text: string; spot: string } | null> {
    const { L, t } = spotOf(m);
    if (![...L, ...t].every(Number.isFinite)) return null;
    const bake = plain(L) || separable(L) ? null : L;
    const key = bake ? bake.join() : '';
    const pos = yield* position(m.positions as Float32Array, key, bake);
    if (pos < 0) return null;
    const own = color ? null : m.colors;
    let clear = (color ?? m.color ?? [0, 0, 0, 1])[3] < SOLID;
    if (own) {
      clear = false;
      for (let i = 3; i < own.length && !clear; i += 4) clear = own[i]! < SOLID;
    }
    const attributes = `"POSITION":${pos}${m.normals ? `,"NORMAL":${yield* normal(m.normals, key, bake)}` : ''}${own ? `,"COLOR_0":${tint(own)}` : ''}`;
    const indices = m.indices ? `"indices":${order(m.indices, m.positions.length / 3, !!bake && cofactor(bake).det < 0)},` : '';
    const text = `{"attributes":{${attributes}},${indices}"material":${paint(own ? null : (color ?? m.color ?? [0.8, 0.8, 0.8, 1]), clear, m.doubleSided !== false)}}`;
    const spot = bake || plain(L) ? (t.some(Boolean) ? `"translation":${JSON.stringify(t)}` : '') : `"matrix":${JSON.stringify([L[0], L[1], L[2], 0, L[3], L[4], L[5], 0, L[6], L[7], L[8], 0, ...t, 1])}`;
    return { text, spot };
  }

  const roots: number[] = [];
  for (const f of files) {
    const { tree } = f;
    const used = nodesOf(tree, f.items);
    const root = nodes.push('') - 1;
    roots.push(root);
    const at = new Map<number, number>(used.map((n, i) => [n, root + 1 + i]));
    for (let i = 0; i < used.length; i++) nodes.push('');
    const kids = new Map<number, number[]>();
    const hang = (parent: number, child: number): void => void (kids.get(parent) ?? kids.set(parent, []).get(parent)!).push(child);
    for (const n of used) hang(at.get(tree.t.parent[n]!) ?? root, at.get(n)!);
    yield;
    /** 마디마다 더 적을 것(메시와 자리) */
    const more = new Map<number, string>();
    for (const item of f.items) {
      // 자리가 같은 조각들은 메시 하나의 몫으로 묶는다
      const spots = new Map<string, string[]>();
      let bad = false;
      for (const m of item.meshes) {
        if (!m.positions.length || !triangles(m)) continue;
        const p = yield* piece(m, item.color);
        if (p) (spots.get(p.spot) ?? spots.set(p.spot, []).get(p.spot)!).push(p.text);
        else bad = true;
        tick(triangles(m));
        yield;
      }
      if (bad) lost++;
      const n = tree.nodeOf(item.id);
      const own = at.get(n) ?? nodes.push(`{"name":${words(`#${item.id}`)}}`) - 1;
      if (n < 0) hang(root, own);
      for (const [spot, list] of spots) {
        const text = `[${list.join()}]`;
        const about = `"mesh":${once(bodies, text, () => meshes.push(`{"primitives":${text}}`) - 1)}${spot && `,${spot}`}`;
        // 아래에 다른 요소를 두지 않고 자리가 하나면 요소의 마디에 바로 단다. 아니면 그 자리가 아래 요소들까지 옮기므로 마디를 따로 둔다
        if (n >= 0 && spots.size === 1 && !kids.has(own)) more.set(own, about);
        else hang(own, nodes.push(`{"name":${words(n < 0 ? `#${item.id}` : tree.label(n))},${about}}`) - 1);
      }
    }
    const children = (n: number): string => (kids.has(n) ? `,"children":${JSON.stringify(kids.get(n))}` : '');
    for (const [i, n] of used.entries()) {
      if (!(i & 0xfff) && i) yield;
      const me = at.get(n)!;
      const id = tree.t.ids[n]!;
      const guid = f.guids.get(id);
      const told = f.extras?.of.get(id);
      const extra = `${guid ? `"GlobalId":${words(guid)},` : ''}"class":${words(tree.className(n))}${told ? `,${told}` : ''}`;
      nodes[me] = `{"name":${words(tree.label(n))}${more.has(me) ? `,${more.get(me)}` : ''}${children(me)},"extras":{${extra}}}`;
    }
    // 트리에 없는 요소의 마디에도 조각을 단다
    for (const [n, list] of kids) if (n > root + used.length) nodes[n] = nodes[n]!.replace(/\}$/, `,"children":${JSON.stringify(list)}}`);
    const top = [...(shift.some(Boolean) ? [`"originShift":${JSON.stringify(shift)}`] : []), ...(f.extras?.tables ? [f.extras.tables] : [])];
    nodes[root] = `{"name":${words(f.name)},"rotation":[${-Math.SQRT1_2},0,0,${Math.SQRT1_2}]${children(root)}${top.length ? `,"extras":{${top.join()}}` : ''}}`;
  }

  // JSON 덩이도 조각으로 만든다(요소 수십만 개의 글을 한 번에 이으면 화면이 멈춘다)
  const coder = new TextEncoder();
  const json: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const say = (text: string): void => {
    const a = coder.encode(text);
    json.push(a);
    size += a.length;
  };
  say(`{"asset":{"version":"2.0","generator":"OpenCAD IFC"},"scene":0,"scenes":[{"nodes":${JSON.stringify(roots)}}]`);
  for (const [name, list] of Object.entries({ nodes, meshes, materials, accessors, bufferViews: views }))
    for (let i = 0, end = 0; i < list.length; i = end) {
      // 속성을 담은 마디의 글은 길다
      for (let n = 0; end < list.length && end - i < 4096 && n < 1 << 22; end++) n += list[end]!.length;
      say(`${i ? ',' : `,"${name}":[`}${list.slice(i, end).join()}${end >= list.length ? ']' : ''}`);
      yield;
    }
  say(`${bytes ? `,"buffers":[{"byteLength":${bytes}}]` : ''}}`);
  say(' '.repeat((4 - (size % 4)) % 4));
  const total = 12 + 8 + size + (bytes ? 8 + bytes : 0);
  if (total > LIMIT) throw new GlbTooBig();
  const head = Uint32Array.of(0x46546c67, 2, total, size, 0x4e4f534a);
  return { parts: [head, ...json, ...(bytes ? [Uint32Array.of(bytes, 0x004e4942)] : []), ...bin], bytes: total, lost };
}

/** JSON 글. 짝이 없는 대리 문자는 UTF-8로 적을 수 없어 바꾼다 */
const words = (s: string): string => JSON.stringify(s.replace(/[\ud800-\udfff]/gu, '\ufffd'));
