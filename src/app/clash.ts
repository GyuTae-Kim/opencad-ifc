/**
 * 간섭 찾기(43차)의 셈: 견줄 짝을 상자 나무로 추리고(clashgeom.ts BoxTree), 짝마다 깊이를 재고, 겹쳐 있는 것이 당연한 짝을 가른다. 화면은 clashview.ts.
 *
 * - 요소 n개를 상자로 나무에 넣고 요소마다 겹친 상자만 본다: n·log n + 상자가 겹친 짝의 수. 모든 짝(n²)을 견주지 않는다
 * - 한 번에 SLICE ms씩만 셈하고 화면에 넘긴다. 형상은 짝에서 처음 쓸 때 만들고, 삼각형 수로 센 자리(KEEP)를 넘으면 오래 안 쓴 것부터 버린다(다시 쓰면 다시 만든다)
 * - 찾은 짝은 객체가 아니라 수 여덟(64바이트)과 차례(4바이트)로 둔다: 백만 짝에 68 MB이고, 목록은 200줄씩만 그린다(results.ts longList)
 *
 * 당연한 겹침(2026-12-23 결정 — 원칙: 모형에 적힌 관계나 요소의 뜻으로 「하나로 만들어지는 것」이 분명한 짝만. 버리지 않고 까닭별로 세어 화면에 적고 켜서 볼 수 있다):
 *  문·창과 그것을 끼운 벽 · 한 조립품에 든 것끼리 · 포트로 이어진 설비 · 이어 놓은 요소 · 마감과 그것이 덮은 요소 · 덧붙임과 그 주인 · 철근과 콘크리트 부재 · 파스너와 부재 · 땅과 그 안의 것.
 *  같은 자리에 똑같이 겹친 것은 어느 규칙으로도 빼지 않는다(두 번 넣은 것). 한 조립품 안이라도 설비와 건축·구조 사이는 빼지 않는다. 관계가 없는 파일 사이에는 요소의 뜻으로 가르는 규칙만 든다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, TieData } from '../contracts';
import { TIE, TIED } from '../contracts';
import { BoxTree, clashOf, shapeOf, type Kind, type Shape } from './clashgeom';
import type { ModelClient } from './client';
import { toCsv } from './csv';
import type { TreeModel } from './tree';

type V3 = [number, number, number];

/** 견줄 파일 하나(첫 모형이나 겹친 파일). 자리는 모두 첫 모형의 장면 좌표(m) */
export interface ClashFile {
  /** 0이면 첫 모형 */
  k: number;
  name: string;
  client: ModelClient;
  tree: TreeModel;
  /** 그물들(묶음 이름이 `…:<요소 id>`)과 요소의 상자 */
  meshes: readonly Mesh3d[];
  box(id: ExpressId): ArrayLike<number> | undefined;
  /** 형상을 만들지 못한 요소 수 */
  failed: number;
  /** 형상 만들기를 도중에 그만두어 만든 것만 있다 */
  cut?: boolean;
  /** 보기에서만 옮긴 파일이면 얼마나 옮겼는지(한국어 원문 — 44차) */
  moved?: string;
}
interface Part {
  id: ExpressId;
  box: ArrayLike<number>;
  meshes: Mesh3d[];
}
/** 파일의 그물을 요소마다 모은다 */
export function partsOf(f: ClashFile): Part[] {
  const by = new Map<ExpressId, Part>();
  for (const m of f.meshes) {
    const id = Number(m.group!.split(':')[1]);
    const p = by.get(id);
    const box = p ? null : f.box(id);
    if (p) p.meshes.push(m);
    else if (box) by.set(id, { id, box, meshes: [m] });
  }
  return [...by.values()];
}

/** 파일 고르기: 다른 파일끼리 · 한 파일 안 · 모두 · 두 파일(차례) */
export type FilePick = 'across' | 'within' | 'all' | readonly [number, number];
/** 요소 고르기: 모두 · 설비 · 설비가 아닌 것 · 클래스 이름 */
export type ClassPick = '' | '@mep' | '@built' | (string & {});
export interface ClashAsk {
  files: FilePick;
  classes: readonly [ClassPick, ClassPick];
  /** 이보다 얕으면 부딪힌 것으로 보지 않는다(m) */
  least: number;
}

/**
 * 기본 최소 깊이(m): 좌표가 m의 셋째 자리로 반올림된 두 면은 저마다 √3/2 mm까지 어긋나 1.8 mm쯤 겹칠 수 있고, 곡면은 현 높이 1 mm 안쪽으로 나눠 그린다(geom/util.ts).
 * 두 까닭을 합친 것보다 조금 큰 값이다
 */
export const LEAST = 0.003;

/** 당연한 겹침의 까닭(ties의 수 다음에 뜻으로 가르는 것) */
export const WHYS = ['', '문·창과 그것을 끼운 벽', '포트로 이어진 설비', '이어 놓은 요소', '마감과 그것이 덮은 요소', '덧붙임과 그 주인', '한 조립품', '철근과 콘크리트 부재', '파스너와 부재', '땅과 그 안의 것'] as const;
const WHOLE = TIED.add + 1;
const REBAR = WHOLE + 1;
const BOLT = WHOLE + 2;
const GROUND = WHOLE + 3;

export const KINDS: Record<Kind, string> = { cross: '파고듦', in: '1이 2 안에 듦', holds: '2가 1 안에 듦', same: '같은 자리에 똑같음', sheet: '면이 뚫음' };
const KIND_LIST: Kind[] = ['cross', 'in', 'holds', 'same', 'sheet'];

/** 찾은 짝 하나(배열에서 꺼낸 꼴) */
export interface ClashRow {
  a: number;
  b: number;
  depth: number;
  at: V3;
  kind: Kind;
  why: number;
}

export interface ClashResult {
  ask: ClashAsk;
  files: { k: number; name: string; client: ModelClient; tree: TreeModel; moved?: string }[];
  /** 요소 번호 → 파일의 차례와 id, 상자 */
  file: Uint16Array;
  id: Uint32Array;
  boxes: Float64Array;
  /** 짝의 수와 꺼내기(깊은 것부터) */
  count: number;
  row(i: number): ClashRow;
  /** 견준 요소 수와, 상자가 겹쳐 형상까지 견준 짝의 수 */
  elements: number;
  tested: number;
  /** 형상까지 본 요소 가운데 닫히지 않은 면이 있는 것 */
  open: number[];
  /** 메모리가 모자라 재지 못한 요소 */
  failed: number[];
  /** 깊이를 덜 촘촘히 잰 짝의 수 */
  rough: number;
  /** 관계를 읽지 못한 파일의 이름 */
  blind: string[];
  /** 견준 파일들에서 형상을 만들지 못한 요소 수와, 형상 만들기를 도중에 그만둔 파일이 있는지 */
  unmade: number;
  cut: boolean;
}

/** 한 번에 셈하는 시간(ms)과 쥐고 있을 형상의 삼각형 수(하나에 200바이트쯤) */
const SLICE = 10;
const KEEP = 300_000;

/** 파일 하나의 관계를 찾기 쉽게 */
class Ties {
  private readonly up = new Map<ExpressId, ExpressId>();
  private readonly tied = new Map<ExpressId, Map<ExpressId, number>>();
  constructor(t: TieData | null) {
    if (!t) return;
    for (let i = 0; i < t.up.length; i += 2) if (!this.up.has(t.up[i]!)) this.up.set(t.up[i]!, t.up[i + 1]!);
    for (let i = 0; i < t.pairs.length; i += 3) {
      const [a, b] = [Math.min(t.pairs[i]!, t.pairs[i + 1]!), Math.max(t.pairs[i]!, t.pairs[i + 1]!)];
      let m = this.tied.get(a);
      if (!m) this.tied.set(a, (m = new Map()));
      if (!m.has(b)) m.set(b, t.pairs[i + 2]!);
    }
  }
  /** 자신과 그것을 담은 것들(안쪽부터) */
  private chain(id: ExpressId): ExpressId[] {
    const out = [id];
    for (let u = this.up.get(id); u !== undefined && !out.includes(u); u = this.up.get(u)) out.push(u);
    return out;
  }
  /** 관계가 적힌 짝의 까닭. 겹겹이 벽의 켜처럼 부품이면 그것을 담은 것의 관계도 본다 */
  why(a: ExpressId, b: ExpressId, mixed: boolean): number {
    const [p, q] = [this.chain(a), this.chain(b)];
    for (const x of p) for (const y of q) {
      const w = this.tied.get(Math.min(x, y))?.get(Math.max(x, y));
      if (w) return w;
    }
    return !mixed && p.at(-1) === q.at(-1) ? WHOLE : 0;
  }
}

/** 요소의 뜻으로 가르는 까닭 */
function byKind(a: number, b: number): number {
  const either = (x: number): boolean => (a & x) !== (b & x);
  if (either(TIE.GROUND)) return GROUND;
  if (either(TIE.REBAR) && (a | b) & TIE.CAST) return REBAR;
  if (either(TIE.BOLT) && !((a | b) & TIE.MEP)) return BOLT;
  return 0;
}

/** 짝을 찾는다. 다 볼 때까지 조금씩(generator) — progress는 0~1 */
export function* findClashes(files: readonly ClashFile[], parts: readonly Part[][], tied: readonly (TieData | null)[], ask: ClashAsk, progress: (f: number) => void): Generator<void, ClashResult> {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const file = new Uint16Array(total);
  const id = new Uint32Array(total);
  const kind = new Uint8Array(total);
  /** 요소가 고른 두 쪽 가운데 어느 쪽에 드는지(비트) */
  const side = new Uint8Array(total);
  const boxes = new Float64Array(total * 6);
  const meshes: Mesh3d[][] = [];
  const shut = new Uint8Array(total);
  let n = 0;
  const fits = (pick: ClassPick, k: number, cls: string): boolean => (pick === '' ? true : pick === '@mep' ? !!(k & TIE.MEP) : pick === '@built' ? !(k & TIE.MEP) : pick === cls);
  const wanted = (f: number): boolean => typeof ask.files === 'string' || ask.files.includes(files[f]!.k);
  for (const [f, src] of files.entries()) {
    if (!wanted(f)) continue;
    for (const [i, p] of parts[f]!.entries()) {
      if (!(i & 0xfff) && i) yield;
      const k = tied[f]?.kind[i] ?? 0;
      if (k & TIE.SKIP) continue;
      const cls = src.tree.nodeOf(p.id);
      const name = cls < 0 ? '' : src.tree.className(cls);
      const s = (fits(ask.classes[0], k, name) ? 1 : 0) | (fits(ask.classes[1], k, name) ? 2 : 0);
      if (!s) continue;
      file[n] = f;
      id[n] = p.id;
      kind[n] = k;
      side[n] = s;
      for (let q = 0; q < 6; q++) boxes[n * 6 + q] = p.box[q]!;
      meshes.push(p.meshes);
      shut[n] = p.meshes.every((m) => m.closed) ? 1 : 0;
      n++;
    }
  }
  const tree = yield* BoxTree.grow(n, boxes.subarray(0, n * 6));
  const place = new Uint32Array(n);
  tree.order.forEach((e, i) => (place[e] = i));
  const known = tied.map((t) => new Ties(t));

  const shapes = new Map<number, Shape>();
  let held = 0;
  const open = new Set<number>();
  const failed = new Set<number>();
  function* shape(e: number): Generator<void, Shape | null> {
    let s = shapes.get(e);
    if (s) {
      // 방금 쓴 것을 맨 뒤로(오래 안 쓴 것이 앞에 남는다)
      shapes.delete(e);
      shapes.set(e, s);
      return s;
    }
    if (failed.has(e)) return null;
    try {
      s = yield* shapeOf(meshes[e]!);
    } catch (err) {
      if (!(err instanceof RangeError)) throw err;
      failed.add(e);
      return null;
    }
    if (s.sheet) open.add(e);
    shapes.set(e, s);
    held += s.tris;
    for (const [k, old] of shapes) {
      if (held <= KEEP || shapes.size <= 2) break;
      shapes.delete(k);
      held -= old.tris;
    }
    return s;
  }

  const hits: number[] = [];
  let tested = 0;
  let rough = 0;
  const near: number[] = [];
  for (let at = 0; at < n; at++) {
    const a = tree.order[at]!;
    progress(at / n);
    yield;
    near.length = 0;
    const A = boxes.subarray(a * 6, a * 6 + 6);
    for (const b of tree.hits(A, near)) {
      if (place[b]! <= at) continue;
      const apart = file[a] !== file[b];
      if (typeof ask.files === 'string' ? (ask.files === 'across' && !apart) || (ask.files === 'within' && apart) : (ask.files[0] !== ask.files[1]) !== apart) continue;
      if (!((side[a]! & 1 && side[b]! & 2) || (side[a]! & 2 && side[b]! & 1))) continue;
      // 닫힌 것끼리는 상자가 세 축 모두 최소 깊이보다 깊이 겹쳐야 그 안에 공이 든다. 면이 끼면 상자의 두께가 0일 수 있고, 두 번 넣은 얇은 판은 최소 깊이보다 얇아도 찾는다
      const twin = [0, 1, 2, 3, 4, 5].every((k) => Math.abs(A[k]! - boxes[b * 6 + k]!) <= 1e-3);
      if (!twin && shut[a] && shut[b] && [0, 1, 2].some((k) => Math.min(A[k + 3]!, boxes[b * 6 + k + 3]!) - Math.max(A[k]!, boxes[b * 6 + k]!) < ask.least)) continue;
      yield;
      const sa = yield* shape(a);
      const sb = sa && (yield* shape(b));
      if (!sa || !sb) continue;
      tested++;
      const c = yield* clashOf(sa, sb, ask.least);
      if (!c) continue;
      if (c.rough) rough++;
      const mixed = (kind[a]! & TIE.MEP) !== (kind[b]! & TIE.MEP);
      const why = c.kind === 'same' ? 0 : (!apart && known[file[a]!]!.why(id[a]!, id[b]!, mixed)) || byKind(kind[a]!, kind[b]!);
      // 앞 파일의 요소를 앞에, 같은 파일이면 작은 번호를 앞에
      const turn = file[a]! > file[b]! || (!apart && id[a]! > id[b]!);
      const k = turn && c.kind === 'in' ? 'holds' : turn && c.kind === 'holds' ? 'in' : c.kind;
      hits.push(turn ? b : a, turn ? a : b, c.depth, c.at[0], c.at[1], c.at[2], KIND_LIST.indexOf(k), why);
    }
  }
  progress(1);
  const count = hits.length / WIDE;
  const rows = Float64Array.from(hits);
  const order = Uint32Array.from({ length: count }, (_, i) => i).sort((x, y) => rows[y * WIDE + 2]! - rows[x * WIDE + 2]! || x - y);
  return {
    ask,
    files: files.map(({ k, name, client, tree: t, moved }) => ({ k, name, client, tree: t, moved })),
    file: file.slice(0, n),
    id: id.slice(0, n),
    boxes: boxes.slice(0, n * 6),
    count,
    row: (i) => {
      const o = order[i]! * WIDE;
      return { a: rows[o]!, b: rows[o + 1]!, depth: rows[o + 2]!, at: [rows[o + 3]!, rows[o + 4]!, rows[o + 5]!], kind: KIND_LIST[rows[o + 6]!]!, why: rows[o + 7]! };
    },
    elements: n,
    tested,
    open: [...open],
    failed: [...failed],
    rough,
    blind: files.filter((_, i) => wanted(i) && !tied[i]).map((f) => f.name),
    unmade: files.reduce((s, f, i) => s + (wanted(i) ? f.failed : 0), 0),
    cut: files.some((f, i) => wanted(i) && !!f.cut),
  };
}
/** 짝마다의 수 */
const WIDE = 8;

/** 관계를 묻고, 화면을 쉬게 하며 끝까지 셈한다. 멈추면 null */
export async function runClashes(files: readonly ClashFile[], ask: ClashAsk, progress: (f: number) => void, stopped: () => boolean): Promise<ClashResult | null> {
  const tied: (TieData | null)[] = [];
  const parts = files.map(partsOf);
  for (const [i, f] of files.entries()) {
    // 해석 기능이 멈춘 겹친 파일은 관계 없이 견주고 그렇다고 알린다. 첫 모형이 멈추면 앱이 통째로 알린다
    tied.push(await f.client.query<TieData>({ q: 'ties', ids: Uint32Array.from(parts[i]!, (p) => p.id) }).catch(() => null));
    if (stopped()) return null;
  }
  // setTimeout은 뒤로 간 탭에서 1초에 한 번으로 늦춰지므로 메시지로 차례를 넘긴다
  const { port1, port2 } = new MessageChannel();
  const rest = (): Promise<void> =>
    new Promise((go) => {
      port1.onmessage = () => go();
      port2.postMessage(0);
    });
  let f = 0;
  const run = findClashes(files, parts, tied, ask, (v) => (f = v));
  try {
    for (;;) {
      const until = performance.now() + SLICE;
      do {
        const r = run.next();
        if (r.done) return r.value;
      } while (performance.now() < until);
      progress(f);
      await rest();
      if (stopped()) return null;
    }
  } finally {
    port1.close();
  }
}

/** 요소의 이름·클래스·파일 */
export function named(r: ClashResult, e: number): { id: ExpressId; name: string; cls: string; file: number } {
  const f = r.file[e]!;
  const { tree } = r.files[f]!;
  const node = tree.nodeOf(r.id[e]!);
  return { id: r.id[e]!, name: node < 0 ? '' : tree.t.names[node] || '', cls: node < 0 ? '' : tree.className(node), file: f };
}

/** 깊이 글(mm). 같은 자리의 면처럼 깊이가 없으면 '-' */
export const depthText = (m: number): string => (m > 0 ? `${m >= 0.1 ? Math.round(m * 1000) : Number((m * 1000).toFixed(1))} mm` : '-');

/** 두 요소의 GlobalId. 해석 기능이 멈춘 파일이면 빈 글 */
export async function guidsOf(r: ClashResult, elements: Iterable<number>): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const by = r.files.map((): number[] => []);
  for (const e of new Set(elements)) by[r.file[e]!]!.push(e);
  for (const [f, list] of by.entries()) {
    if (!list.length) continue;
    const guids = await r.files[f]!.client.guids(Uint32Array.from(list, (e) => r.id[e]!)).catch((): string[] => []);
    list.forEach((e, i) => out.set(e, guids[i] ?? ''));
  }
  return out;
}

/** 결과 CSV. shift는 첫 모형의 원점 — 자리는 모형 좌표(m). 보기에서 옮겨 견준 파일이 있으면 끝에 옮긴 만큼을 적은 열 둘을 더한다(44차) */
export async function clashCsv(r: ClashResult, rows: Iterable<number>, shift: readonly number[], text: (ko: string) => string): Promise<string> {
  const list = Array.from(rows, (i) => r.row(i));
  const ids = new Set<number>();
  for (const x of list) ids.add(x.a).add(x.b);
  const guids = await guidsOf(r, ids);
  const whom = (e: number): string[] => {
    const x = named(r, e);
    return [r.files[x.file]!.name, x.cls, x.name, guids.get(e) ?? ''];
  };
  const head = ['깊이 (mm)', '겹친 꼴', '당연한 겹침', '파일 1', '클래스 1', '이름 1', 'GlobalId 1', '파일 2', '클래스 2', '이름 2', 'GlobalId 2', 'X (m)', 'Y (m)', 'Z (m)'];
  const moved = r.files.some((f) => f.moved);
  if (moved) head.push('파일 1을 옮긴 만큼', '파일 2를 옮긴 만큼');
  const by = (e: number): string => text(r.files[r.file[e]!]!.moved ?? '');
  return toCsv([
    head.map(text),
    ...list.map((x) => [x.depth > 0 ? Number((x.depth * 1000).toFixed(1)) : '', text(KINDS[x.kind]), x.why ? text(WHYS[x.why]!) : '', ...whom(x.a), ...whom(x.b), ...x.at.map((v, k) => Number((v + shift[k]!).toFixed(3))), ...(moved ? [by(x.a), by(x.b)] : [])]),
  ]);
}

/** 볼 만큼의 반지름(m): 작은 쪽 요소가 들되, 긴 배관이면 부딪힌 자리 둘레만 */
export function viewRadius(r: ClashResult, x: ClashRow): number {
  const side = (e: number, k: number): number => r.boxes[e * 6 + k + 3]! - r.boxes[e * 6 + k]!;
  const half = (e: number): number => Math.hypot(side(e, 0), side(e, 1), side(e, 2)) / 2;
  return Math.max(0.3, x.depth * 1.5, Math.min(1.5, half(x.a), half(x.b)));
}
