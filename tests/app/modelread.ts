/**
 * 저장한 GLB·STL을 다시 읽는 시험용 읽개(54차). 쓰는 쪽(src/app/glb.ts·stl.ts)의 코드를 쓰지 않고, Khronos glTF 2.0 명세를 읽고 따로 만들었다.
 * 명세가 요구하는 것(덩이와 정렬, 뷰와 접근자의 범위, min·max, 색인의 범위, 마디가 나무인 것, 행렬이 이동·회전·배율로 풀리는 것, 법선의 길이)을 어기면 던진다
 */
type M4 = number[];
export interface GlbPiece {
  /** 삼각형마다 아홉 수(파일 좌표 m, +Y위). 앞면이 시계 반대 방향이 되게 돌려 두었다 */
  P: Float64Array;
  /** 정점마다의 법선(같은 차례) */
  N: Float64Array | null;
  /** 재질과 정점 색을 곱한 선형 색(정점마다) */
  color: Float64Array;
  blend: boolean;
  twoSided: boolean;
  mesh: number;
  position: number;
}
export interface GlbNode {
  name: string | undefined;
  extras: Record<string, unknown>;
  parent: number;
  children: number[];
  pieces: GlbPiece[];
}
interface Json {
  asset: { version: string; generator?: string };
  scene: number;
  scenes: { nodes: number[] }[];
  nodes: { name?: string; children?: number[]; mesh?: number; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; extras?: Record<string, unknown> }[];
  meshes?: { primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  materials?: { pbrMetallicRoughness: { baseColorFactor: number[] }; alphaMode?: string; doubleSided?: boolean }[];
  accessors?: { bufferView: number; byteOffset?: number; componentType: number; normalized?: boolean; count: number; type: string; min?: number[]; max?: number[] }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; target?: number }[];
  buffers?: { byteLength: number }[];
}

const must = (ok: unknown, why: string): void => {
  if (!ok) throw new Error(`GLB: ${why}`);
};
const mul = (a: M4, b: M4): M4 => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[(i % 4) + k * 4]! * b[k + (i - (i % 4))]!, 0));
const EYE: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function readGlb(bytes: Uint8Array): { json: Json; nodes: GlbNode[]; roots: number[] } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  must(v.getUint32(0, true) === 0x46546c67 && v.getUint32(4, true) === 2, '머리');
  must(v.getUint32(8, true) === bytes.length, '전체 길이');
  const chunks: { type: number; data: Uint8Array }[] = [];
  for (let o = 12; o < bytes.length; ) {
    const n = v.getUint32(o, true);
    must(o % 4 === 0 && n % 4 === 0 && o + 8 + n <= bytes.length, '덩이의 정렬');
    chunks.push({ type: v.getUint32(o + 4, true), data: bytes.subarray(o + 8, o + 8 + n) });
    o += 8 + n;
  }
  must(chunks[0]?.type === 0x4e4f534a && chunks.length <= 2 && (chunks[1]?.type ?? 0x004e4942) === 0x004e4942, '덩이의 차례');
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(chunks[0]!.data);
  must(text.startsWith('{') && !text.startsWith('\ufeff'), 'JSON의 글');
  const json = JSON.parse(text) as Json;
  // extras에는 값이 없는 속성을 null로 둘 수 있다(61차). 다른 자리의 null은 수가 아닌 수를 적은 것이다
  must(!JSON.stringify(json, (k, v: unknown) => (k === 'extras' ? undefined : v)).includes('null'), 'JSON의 null');
  must(json.asset.version === '2.0', '판');
  for (const list of [json.nodes, json.meshes, json.materials, json.accessors, json.bufferViews, json.buffers, json.scenes[json.scene]!.nodes]) must(!list || list.length, '빈 배열');
  const bin = chunks[1]?.data ?? new Uint8Array(0);
  must((json.buffers?.[0]?.byteLength ?? 0) <= bin.length && bin.length - (json.buffers?.[0]?.byteLength ?? 0) < 4, '버퍼의 길이');
  const cache = new Map<number, Float64Array>();
  const read = (i: number, type: string, kinds: number[], target: number): Float64Array => {
    const a = json.accessors![i]!;
    const b = json.bufferViews![a.bufferView]!;
    must(a.type === type && kinds.includes(a.componentType) && b.target === target && b.buffer === 0, `접근자 ${i}의 꼴`);
    const had = cache.get(i);
    if (had) return had;
    const [size, get] = ({ 5123: [2, 'getUint16'], 5125: [4, 'getUint32'], 5126: [4, 'getFloat32'] } as const)[a.componentType as 5123]!;
    const width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type]!;
    const at = (b.byteOffset ?? 0) + (a.byteOffset ?? 0);
    must(at % size === 0 && (target !== 34962 || (at % 4 === 0 && (size * width) % 4 === 0)), `접근자 ${i}의 정렬`);
    must((a.byteOffset ?? 0) + size * width * a.count <= b.byteLength && (b.byteOffset ?? 0) + b.byteLength <= json.buffers![0]!.byteLength && a.count > 0, `접근자 ${i}의 범위`);
    const d = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const out = new Float64Array(a.count * width);
    for (let k = 0; k < out.length; k++) out[k] = d[get](at + k * size, true) / (a.normalized ? 65535 : 1);
    must(out.every(Number.isFinite), `접근자 ${i}의 수`);
    if (a.min) for (let k = 0; k < width; k++) must(out.reduce((m, x, j) => (j % width === k ? Math.min(m, x) : m), Infinity) === a.min[k] && out.reduce((m, x, j) => (j % width === k ? Math.max(m, x) : m), -Infinity) === a.max![k], `접근자 ${i}의 min·max`);
    cache.set(i, out);
    return out;
  };
  const parent = json.nodes.map(() => -1);
  json.nodes.forEach((n, i) => {
    must(!n.children || n.children.length, `마디 ${i}의 빈 children`);
    for (const c of n.children ?? []) {
      must(parent[c] === -1 && c !== i && json.nodes[c], `마디 ${c}의 부모가 둘`);
      parent[c] = i;
    }
  });
  const roots = json.scenes[json.scene]!.nodes;
  must(roots.every((r) => parent[r] === -1) && new Set(roots).size === roots.length, '뿌리');
  const nodes = json.nodes.map((n, i): GlbNode => ({ name: n.name, extras: n.extras ?? {}, parent: parent[i]!, children: n.children ?? [], pieces: [] }));
  let reached = 0;
  const stack: [number, M4][] = roots.map((r) => [r, EYE]);
  while (stack.length) {
    const [i, up] = stack.pop()!;
    must(++reached <= nodes.length, '마디가 돈다');
    const n = json.nodes[i]!;
    let own = EYE;
    if (n.matrix) {
      const m = n.matrix;
      must(m.length === 16 && !n.translation && !n.rotation && !n.scale && m[3] === 0 && m[7] === 0 && m[11] === 0 && m[15] === 1, `마디 ${i}의 행렬`);
      const c = [0, 4, 8].map((o) => m.slice(o, o + 3));
      const l = c.map((x) => Math.hypot(...x));
      must(l.every((x) => x > 0), `마디 ${i}의 배율`);
      for (const [a, b] of [[0, 1], [1, 2], [0, 2]] as const) must(Math.abs(c[a]!.reduce((s, x, k) => s + x * c[b]![k]!, 0)) <= 2e-6 * l[a]! * l[b]!, `마디 ${i}의 행렬이 이동·회전·배율로 풀리지 않음`);
      own = m;
    } else {
      const [x, y, z, w] = (n.rotation ?? [0, 0, 0, 1]) as [number, number, number, number];
      must(Math.abs(Math.hypot(x, y, z, w) - 1) < 1e-6, `마디 ${i}의 회전`);
      const s = n.scale ?? [1, 1, 1];
      const t = n.translation ?? [0, 0, 0];
      own = [
        ...[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0].map((q) => q * s[0]!),
        ...[2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0].map((q) => q * s[1]!),
        ...[2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0].map((q) => q * s[2]!),
        ...t, 1,
      ];
    }
    const M = mul(up, own);
    for (const p of n.mesh === undefined ? [] : json.meshes![n.mesh]!.primitives) {
      must(p.mode === undefined || p.mode === 4, '삼각형이 아님');
      const a = json.accessors![p.attributes.POSITION!]!;
      must(a.min?.length === 3 && a.max?.length === 3, 'POSITION의 min·max');
      const V = read(p.attributes.POSITION!, 'VEC3', [5126], 34962);
      const N = p.attributes.NORMAL === undefined ? null : read(p.attributes.NORMAL, 'VEC3', [5126], 34962);
      const C = p.attributes.COLOR_0 === undefined ? null : read(p.attributes.COLOR_0, 'VEC4', [5123], 34962);
      must((!N || N.length === V.length) && (!C || C.length / 4 === V.length / 3), '정점 수');
      if (N) for (let k = 0; k < N.length; k += 3) must(Math.abs(Math.hypot(N[k]!, N[k + 1]!, N[k + 2]!) - 1) < 1e-5, '법선의 길이');
      const I = p.indices === undefined ? Float64Array.from({ length: V.length / 3 }, (_, k) => k) : read(p.indices, 'SCALAR', [5123, 5125], 34963);
      const last = p.indices !== undefined && json.accessors![p.indices]!.componentType === 5123 ? 65535 : 0xffffffff;
      must(I.length % 3 === 0 && I.every((k) => k < V.length / 3 && k !== last), '색인');
      const g = json.materials![p.material!]!;
      const factor = g.pbrMetallicRoughness.baseColorFactor;
      must(factor.length === 4 && factor.every((x) => x >= 0 && x <= 1), '재질의 색');
      const det = M[0]! * (M[5]! * M[10]! - M[6]! * M[9]!) - M[4]! * (M[1]! * M[10]! - M[2]! * M[9]!) + M[8]! * (M[1]! * M[6]! - M[2]! * M[5]!);
      const P = new Float64Array(I.length * 3);
      const Q = N && new Float64Array(I.length * 3);
      const color = new Float64Array(I.length * 4);
      I.forEach((_, k) => {
        // 전체 행렬식이 음수면 앞면이 시계 방향이다(3.7.4)
        const v0 = I[det < 0 && k % 3 ? (k % 3 === 1 ? k + 1 : k - 1) : k]!;
        const [x, y, z] = [V[v0 * 3]!, V[v0 * 3 + 1]!, V[v0 * 3 + 2]!];
        for (let e = 0; e < 3; e++) P[k * 3 + e] = M[e]! * x + M[e + 4]! * y + M[e + 8]! * z + M[e + 12]!;
        if (N && Q) Q.set(turned(M, det, [N[v0 * 3]!, N[v0 * 3 + 1]!, N[v0 * 3 + 2]!]), k * 3);
        for (let e = 0; e < 4; e++) color[k * 4 + e] = factor[e]! * (C ? C[v0 * 4 + e]! : 1);
      });
      nodes[i]!.pieces.push({ P, N: Q, color, blend: g.alphaMode === 'BLEND', twoSided: !!g.doubleSided, mesh: n.mesh!, position: p.attributes.POSITION! });
    }
    for (const c of n.children ?? []) stack.push([c, M]);
  }
  must(reached === nodes.length, '뿌리에서 닿지 않는 마디');
  return { json, nodes, roots };
}
/** 법선을 옮긴다(역전치 = 여인수 / 행렬식) */
function turned(M: M4, det: number, n: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = [M[0]!, M[1]!, M[2]!, M[4]!, M[5]!, M[6]!, M[8]!, M[9]!, M[10]!];
  const C = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
  const v = [0, 1, 2].map((k) => (C[k]! * n[0]! + C[k + 3]! * n[1]! + C[k + 6]! * n[2]!) / det);
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
}

/** 이진 STL: 머리의 글과 삼각형(파일 좌표 mm)과 법선 */
export function readStl(bytes: Uint8Array): { head: string; P: Float64Array; N: Float64Array } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = v.getUint32(80, true);
  if (bytes.length !== 84 + 50 * n) throw new Error('STL: 길이');
  const head = new TextDecoder().decode(bytes.subarray(0, 80)).replace(/\0+$/, '');
  if (/^solid/i.test(head)) throw new Error('STL: 글 STL로 읽힌다');
  const [P, N] = [new Float64Array(n * 9), new Float64Array(n * 3)];
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) N[t * 3 + k] = v.getFloat32(84 + t * 50 + k * 4, true);
    for (let k = 0; k < 9; k++) P[t * 9 + k] = v.getFloat32(96 + t * 50 + k * 4, true);
    if (v.getUint16(84 + t * 50 + 48, true)) throw new Error('STL: 속성 바이트');
  }
  if (!P.every(Number.isFinite)) throw new Error('STL: 수');
  return { head, P, N };
}

/** 삼각형들이 두른 부피(첫 점에서 잰다) */
export function volumeOf(P: ArrayLike<number>): number {
  let v = 0;
  const o = [P[0]!, P[1]!, P[2]!];
  for (let i = 0; i < P.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((e) => [0, 1, 2].map((k) => P[i + e + k]! - o[k]!)) as [number[], number[], number[]];
    v += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) + a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
  }
  return v;
}
/** 파일 좌표(+Y위) → IFC 좌표(Z위) */
export function upright(P: Float64Array): Float64Array {
  const out = new Float64Array(P.length);
  for (let i = 0; i < P.length; i += 3) out.set([P[i]!, -P[i + 2]!, P[i + 1]!], i);
  return out;
}
