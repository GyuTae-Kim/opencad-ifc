/**
 * 간섭 찾기(43차)의 셈: 견줄 짝을 상자 나무로 추리고(clashgeom.ts BoxTree), 짝마다 깊이를 재고, 겹쳐 있는 것이 당연한 짝을 가른다. 화면은 clashview.ts.
 *
 * - 요소 n개를 상자로 나무에 넣고 요소마다 겹친 상자만 본다: n·log n + 상자가 겹친 짝의 수. 모든 짝(n²)을 견주지 않는다
 * - 한 번에 SLICE ms씩만 셈하고 화면에 넘긴다. 형상은 짝에서 처음 쓸 때 만들고, 삼각형 수로 센 자리(KEEP)를 넘으면 오래 안 쓴 것부터 버린다(다시 쓰면 다시 만든다)
 * - 찾은 짝은 객체가 아니라 수 여덟(64바이트 — 떨어진 짝은 열하나)과 차례(4바이트)로 둔다: 백만 짝에 68 MB이고, 목록은 200줄씩만 그린다(results.ts longList)
 *
 * 당연한 겹침(2026-12-23 결정 — 원칙: 모형에 적힌 관계나 요소의 뜻으로 「하나로 만들어지는 것」이 분명한 짝만. 버리지 않고 까닭별로 세어 화면에 적고 켜서 볼 수 있다):
 *  문·창과 그것을 끼운 벽 · 한 조립품에 든 것끼리 · 포트로 이어진 설비 · 이어 놓은 요소 · 마감과 그것이 덮은 요소 · 덧붙임과 그 주인 · 철근과 콘크리트 부재 · 파스너와 부재 · 땅과 그 안의 것 · 구멍 요청과 그 자리의 부재·설비(48차).
 *  같은 자리에 똑같이 겹친 것은 어느 규칙으로도 빼지 않는다(두 번 넣은 것). 한 조립품 안이라도 설비와 건축·구조 사이는 빼지 않는다. 관계가 없는 파일 사이에는 요소의 뜻으로 가르는 규칙만 든다
 *
 * 떨어진 거리(45차): ask.gap을 주면 겹치지 않은 짝 가운데 면 사이가 그보다 가까운 것을 가까운 것부터 찾는다(거리는 gapgeom.ts). 겹친 짝은 같은 셈(clashOf, 3 mm)으로 가려 수만 센다.
 *  당연히 가까운 짝은 위의 까닭에 둘을 더해 가른다 — 맞닿은 것(3 mm 안. 관·덕트가 벽·보 같은 부재에 닿은 것은 빼지 않는다: 여유가 아예 없는 것이다)과,
 *  이음쇠를 사이에 두고 이어진 설비(joined — 관계로 이어졌어도 나란히 가며 가까운 것은 빼지 않는다)
 * 갈래마다의 거리(46차): ask.more를 주면 두 쪽의 요소마다 다른 거리를 한 번에 찾는다. 찾은 것은 규칙마다 따로 찾은 것을 합친 것과 같고,
 *  여러 규칙에 걸린 짝은 한 번만 거리가 가장 큰 규칙으로 적는다(그것을 지키면 나머지도 지킨다)
 * 얇은 속 빈 덕트(49차, 51차에 넓힘): 최소 깊이만큼 겹치지 않은 짝에 판이 얇은 속 빈 설비가 있으면, 속이 찬 것으로 보아 겹쳤고 판이 정말 상대의 속에 들었는지 한 번 더 본다(passgeom.ts sunk).
 *  49차에는 부재의 두 면을 다 지나는 것만 찾았다. 벽 속에서 끝나거나 벽을 따라 묻힌 것, 설비끼리 겹친 것은 51차부터다. 관통 자리도 같은 셈으로 센다
 * 속 빈 설비의 깊이(52차): 살이 최소 깊이보다 두꺼운 것도 속이 찬 것으로 보고 잰다(clashfull.ts). 겹쳤는지와 겹친 꼴은 그대로이고 깊이와 자리만 달라진다.
 *  51차까지의 앱이 적은 깊이(raw)를 함께 두어, 앞에 저장한 CSV와 살핌 표시를 그때의 셈으로 견준다. 가까운 곳에서도 얇은 덕트가 겹친 것은 「맞닿음」이 아니라 겹친 짝으로 센다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData, TieData } from '../contracts';
import { TIE, TIED } from '../contracts';
import { solidly } from './clashfull';
import { BoxTree, boxGap2, clashOf, shapeOf, type Clash, type Kind, type Shape } from './clashgeom';
import type { ModelClient } from './client';
import { toCsv } from './csv';
import { gapOf, reaches, type Gap } from './gapgeom';
import { unfinished } from './mend';
import { fullOf, shellThrough, sunk, thin } from './passgeom';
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
  /** 구멍이 덜 뚫렸거나 덜 잘린 요소들(132차 — mend.ts). 없으면 모른다 */
  late?: Parameters<typeof unfinished>[0] | undefined;
  /** 형상 만들기를 도중에 그만두어 만든 것만 있다 */
  cut?: boolean;
  /** 보기에서만 옮긴 파일이면 얼마나 옮겼는지(한국어 원문 — 44차) */
  moved?: string;
  /** 관통 자리에 적을 층과 격자(47차) */
  place?(): Place;
}
export interface Place {
  index: Pick<ModelIndexData, 'storeys' | 'grids' | 'shift'>;
  /** 그 파일의 장면 좌표를 첫 모형의 장면 좌표로 */
  into?(p: readonly number[]): readonly number[];
}
export interface Part {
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
export const PICKS: readonly (readonly [ClassPick, string])[] = [['', '모든 요소'], ['@mep', '설비'], ['@built', '설비가 아닌 요소']];
/** 두 쪽의 요소와 그 사이에 두어야 할 거리(겹친 곳을 찾으면 0) */
export interface Rule {
  classes: readonly [ClassPick, ClassPick];
  gap: number;
}
export interface ClashAsk {
  files: FilePick;
  classes: readonly [ClassPick, ClassPick];
  /** 이보다 얕으면 부딪힌 것으로 보지 않는다(m) */
  least: number;
  /** 주면 겹친 곳이 아니라 면 사이가 이보다(m) 가까운 곳을 찾는다(45차) */
  gap?: number;
  /** 가까운 곳을 찾을 때 classes·gap과 함께 볼 다른 규칙(거리는 m — 46차) */
  more?: readonly Rule[];
}
export const rulesOf = (ask: ClashAsk): Rule[] => [{ classes: ask.classes, gap: ask.gap ?? 0 }, ...((ask.gap && ask.more) || [])];
/** 맞는 규칙 가운데 거리가 가장 큰 것의 번호(같으면 앞의 것). 없으면 -1 */
export const strictest = (rules: readonly Rule[], hit: (r: Rule, i: number) => boolean): number => rules.reduce((best, r, i) => (hit(r, i) && (best < 0 || r.gap > rules[best]!.gap) ? i : best), -1);

/** 고른 파일들 사이에 드는 짝인지(a, b는 파일의 k) */
export const picked = (pick: FilePick, a: number, b: number): boolean => (typeof pick === 'string' ? pick === 'all' || (pick === 'across') === (a !== b) : (pick[0] === a && pick[1] === b) || (pick[0] === b && pick[1] === a));
/** 고른 갈래에 드는 요소인지. kind는 TIE의 비트 */
export const fits = (pick: ClassPick, kind: number, cls: string): boolean => (pick === '' ? true : pick === '@mep' ? !!(kind & TIE.MEP) : pick === '@built' ? !(kind & TIE.MEP) : pick === cls);

/**
 * 기본 최소 깊이(m): 좌표가 m의 셋째 자리로 반올림된 두 면은 저마다 √3/2 mm까지 어긋나 1.8 mm쯤 겹칠 수 있고, 곡면은 현 높이 1 mm 안쪽으로 나눠 그린다(geom/util.ts).
 * 두 까닭을 합친 것보다 조금 큰 값이다
 */
export const LEAST = 0.003;
/** 거리는 0.1 mm까지 보이므로, 정한 거리와 같게 보일 것은 그보다 가까운 것으로 세지 않는다(m) */
const SAME = 5e-5;

/** 당연한 겹침의 까닭(ties의 수 다음에 뜻으로 가르는 것) */
export const WHYS = ['', '문·창과 그것을 끼운 벽', '포트로 이어진 설비', '이어 놓은 요소', '마감과 그것이 덮은 요소', '덧붙임과 그 주인', '한 조립품', '철근과 콘크리트 부재', '파스너와 부재', '땅과 그 안의 것', '맞닿은 것', '이음쇠를 사이에 두고 이어진 설비', '구멍 요청과 그 자리의 부재·설비'] as const;
const WHOLE = TIED.add + 1;
const REBAR = WHOLE + 1;
const BOLT = WHOLE + 2;
const GROUND = WHOLE + 3;
const TOUCH = WHOLE + 4;
const JOINED = WHOLE + 5;
const ASKED = WHOLE + 6;

/** 겹친 꼴이나, 떨어진 짝(gap)과 3 mm 안으로 붙은 짝(touch) */
export type PairKind = Kind | 'gap' | 'touch';
export const KINDS: Record<PairKind, string> = { cross: '파고듦', in: '1이 2 안에 듦', holds: '2가 1 안에 듦', same: '같은 자리에 똑같음', sheet: '면이 뚫음', gap: '떨어짐', touch: '맞닿음' };
const KIND_LIST: PairKind[] = ['cross', 'in', 'holds', 'same', 'sheet', 'gap', 'touch'];

/** 찾은 짝 하나(배열에서 꺼낸 꼴) */
export interface ClashRow {
  a: number;
  b: number;
  /** 겹친 깊이(m). 떨어진 짝이면 거리에 -를 붙인 수라, 클수록 살필 것이다 */
  depth: number;
  /** 겹친 자리, 떨어진 짝이면 a의 가장 가까운 점 */
  at: V3;
  /** 떨어진 짝의 b의 가장 가까운 점 */
  to?: V3;
  kind: PairKind;
  why: number;
  /** 판이 얇은 속 빈 관이라 속이 찬 것으로 보고 잰 깊이다: 부재의 두 면을 다 지나 49차의 앱부터 찾은 것은 1, 51차부터 찾은 것은 2 */
  shell?: 1 | 2;
  /** 속이 찬 것으로 보고 잰 짝이면, 51차까지의 앱이 적은 깊이(m — 살이 두꺼운 것은 살의 두께쯤이다). 같을 수 있다 */
  raw?: number;
}

export interface ClashResult {
  ask: ClashAsk;
  files: { k: number; name: string; client: ModelClient; tree: TreeModel; moved?: string }[];
  /** 요소 번호 → 파일의 차례와 id, 갈래(TIE의 비트), 상자 */
  file: Uint16Array;
  id: Uint32Array;
  kind: Uint16Array;
  boxes: Float64Array;
  /** 찾은 규칙들과, 두 요소에 걸리는 규칙의 번호(없으면 -1) */
  rules: readonly Rule[];
  rule(a: number, b: number): number;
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
  /** 떨어진 거리를 볼 때 뺀 겹친 짝의 수(당연한 겹침은 세지 않는다)와, 당연한 것까지 그 짝들의 두 요소 */
  over: number;
  laps: Uint32Array;
  /** laps의 짝마다, 판이 얇아 51차까지는 「맞닿음」으로 적힌 것이면 1 */
  slim: Uint8Array;
  /** 관계를 읽지 못한 파일의 이름 */
  blind: string[];
  /** 견준 파일들에서 형상을 만들지 못한 요소 수와, 형상 만들기를 도중에 그만둔 파일이 있는지 */
  unmade: number;
  /** 견준 파일들에서 구멍이 덜 뚫렸거나 덜 잘린 요소의 수(132차) */
  half: number;
  cut: boolean;
}

/** 한 번에 셈하는 시간(ms)과 쥐고 있을 형상의 삼각형 수(하나에 200바이트쯤) */
const SLICE = 10;
const KEEP = 300_000;

/** 형상을 처음 쓸 때 만들어 쥔다. 삼각형이 KEEP을 넘으면 오래 안 쓴 것부터 버린다 */
export class Shapes {
  private readonly own = new Map<number, Shape>();
  private held = 0;
  /** 닫히지 않은 면이 있는 것과, 메모리가 모자라 만들지 못한 것 */
  readonly open = new Set<number>();
  readonly failed = new Set<number>();
  constructor(private readonly meshes: (e: number) => readonly Mesh3d[]) {}
  *of(e: number): Generator<void, Shape | null> {
    let s = this.own.get(e);
    if (s) {
      // 방금 쓴 것을 맨 뒤로(오래 안 쓴 것이 앞에 남는다)
      this.own.delete(e);
      this.own.set(e, s);
      return s;
    }
    if (this.failed.has(e)) return null;
    try {
      s = yield* shapeOf(this.meshes(e));
    } catch (err) {
      if (!(err instanceof RangeError)) throw err;
      this.failed.add(e);
      return null;
    }
    if (s.sheet) this.open.add(e);
    this.own.set(e, s);
    this.held += s.tris;
    for (const [k, old] of this.own) {
      if (this.held <= KEEP || this.own.size <= 2) break;
      this.own.delete(k);
      this.held -= old.tris;
    }
    return s;
  }
}

/** 파일 하나의 관계를 찾기 쉽게 */
class Ties {
  private readonly up = new Map<ExpressId, ExpressId>();
  private readonly tied = new Map<ExpressId, Map<ExpressId, number>>();
  /** 요소마다 포트로 바로 이어진 것들 */
  private readonly ports = new Map<ExpressId, Set<ExpressId>>();
  constructor(t: TieData | null) {
    if (!t) return;
    for (let i = 0; i < t.up.length; i += 2) if (!this.up.has(t.up[i]!)) this.up.set(t.up[i]!, t.up[i + 1]!);
    for (let i = 0; i < t.pairs.length; i += 3) {
      const [a, b] = [Math.min(t.pairs[i]!, t.pairs[i + 1]!), Math.max(t.pairs[i]!, t.pairs[i + 1]!)];
      let m = this.tied.get(a);
      if (!m) this.tied.set(a, (m = new Map()));
      if (!m.has(b)) m.set(b, t.pairs[i + 2]!);
      if (t.pairs[i + 2] === TIED.port) for (const [x, y] of [[a, b], [b, a]] as const) (this.ports.get(x) ?? this.ports.set(x, new Set()).get(x)!).add(y);
    }
  }
  /**
   * a와 b를 잇는 것이 셋 안쪽인 길의 두 끝(a 쪽, b 쪽 — 하나를 사이에 두면 같다). 끝마다 near에 맞는 것만. 엘보 – 짧은 관 – 엘보까지 보고, 더 돌아온 것은 이어졌어도 남으로 본다
   */
  between(a: ExpressId, b: ExpressId, near: (a: ExpressId, b: ExpressId) => boolean): readonly [ExpressId, ExpressId] | null {
    const [p, q] = [a, b].map((x) => [...(this.ports.get(x) ?? [])].filter((m) => m !== a && m !== b));
    for (const m of p!)
      for (const n of q!) {
        if (!near(m, n)) continue;
        const by = this.ports.get(m)!;
        if (m === n || by.has(n) || [...by].some((x) => x !== a && x !== b && this.ports.get(n)!.has(x))) return [m, n];
      }
    return null;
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
  // 구멍 요청은 부재에 아직 없는 구멍의 자리다(48차): 뚫을 부재와 마감, 지날 설비와 겹치라고 둔 것이다. 철근·파스너·문·창·가구나 다른 요청과 겹친 것은 살필 것으로 남긴다
  if (either(TIE.ASK)) return (a | b) & (TIE.CAST | TIE.MEP | TIE.COVER) ? ASKED : either(TIE.GROUND) ? GROUND : 0;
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
  const kind = new Uint16Array(total);
  const rules = rulesOf(ask);
  /** 규칙마다 어느 쪽에 드는지(비트)가 같은 요소끼리 한 모둠. 0번은 어느 쪽에도 들지 않는 것 — 관을 잇는지 보려고 넣는다 */
  const sides: number[][] = [rules.map(() => 0)];
  const groups = new Map<string, number>();
  const side = new Uint16Array(total);
  const boxes = new Float64Array(total * 6);
  const meshes: Mesh3d[][] = [];
  const shut = new Uint8Array(total);
  let n = 0;
  let elements = 0;
  const wanted = (f: number): boolean => typeof ask.files === 'string' || ask.files.includes(files[f]!.k);
  const half = files.reduce((s, f, i) => s + (f.late && wanted(i) ? unfinished(f.late).size : 0), 0);
  for (const [f, src] of files.entries()) {
    if (!wanted(f)) continue;
    for (const [i, p] of parts[f]!.entries()) {
      if (!(i & 0xfff) && i) yield;
      const k = tied[f]?.kind[i] ?? 0;
      if (k & TIE.SKIP) continue;
      const cls = src.tree.nodeOf(p.id);
      const name = cls < 0 ? '' : src.tree.className(cls);
      const key = `${k & TIE.MEP} ${name}`;
      let s = groups.get(key);
      if (s === undefined) {
        const own = rules.map(({ classes: [p, q] }) => (fits(p, k, name) ? 1 : 0) | (fits(q, k, name) ? 2 : 0));
        s = sides.findIndex((x) => x.every((v, j) => v === own[j]));
        if (s < 0) s = sides.push(own) - 1;
        groups.set(key, s);
      }
      if (s) elements++;
      // 떨어진 거리를 볼 때는 고르지 않은 이음쇠와 관도 나무에 넣는다: 고른 둘을 잇는지 본다
      else if (!ask.gap || !(k & (TIE.RUN | TIE.JOINT))) continue;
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
  /** 두 모둠에 걸리는 규칙과, 모둠마다 가장 큰 거리 */
  const law = sides.map((p) => sides.map((q) => strictest(rules, (_, i) => !!((p[i]! & 1 && q[i]! & 2) || (p[i]! & 2 && q[i]! & 1)))));
  const rule = (a: number, b: number): number => law[side[a]!]![side[b]!]!;
  const reach = law.map((row) => row.reduce((m, i) => (i < 0 ? m : Math.max(m, rules[i]!.gap)), 0));
  const tree = yield* BoxTree.grow(n, boxes.subarray(0, n * 6));
  const place = new Uint32Array(n);
  tree.order.forEach((e, i) => (place[e] = i));
  const known = tied.map((t) => new Ties(t));

  const shapes = new Shapes((e) => meshes[e]!);

  /** 한 파일의 두 설비 a·b가 가까운 것이 그 둘을 잇는 이음쇠 때문인지. 포트로 이어졌거나, 관계가 없어도 이음쇠 하나에 함께 닿아 있으면 */
  function* joined(a: number, b: number, sa: Shape, sb: Shape, g: Gap): Generator<void, boolean> {
    const own = files[file[a]!]!;
    const holds = (box: ArrayLike<number> | undefined, p: V3): boolean => !!box && p.every((v, k) => v >= box[k]! - LEAST && v <= box[k + 3]! + LEAST);
    /** 잇는 것에서 그 크기의 반쯤 멀어져도 거리가 그대로면 나란히 가는 것이다: 이어졌어도 여유가 모자란 것이라 빼지 않는다 */
    function* aside(p: ArrayLike<number>, q: ArrayLike<number>): Generator<void, boolean> {
      const wide = [p, q].reduce((w, x) => Math.max(w, (x[3]! - x[0]!) / 2, (x[4]! - x[1]!) / 2, (x[5]! - x[2]!) / 2), g.dist) + LEAST;
      const box = [0, 1, 2, 3, 4, 5].map((k) => (k < 3 ? Math.min(p[k]!, q[k]!) - wide : Math.max(p[k]!, q[k]!) + wide));
      return (yield* reaches(sa, sb, box, g.dist + LEAST)) || (yield* reaches(sb, sa, box, g.dist + LEAST));
    }
    const ends = known[file[a]!]!.between(id[a]!, id[b]!, (m, q) => holds(own.box(m), g.a) && holds(own.box(q), g.b));
    if (ends) return !(yield* aside(own.box(ends[0])!, own.box(ends[1])!));
    const both = [0, 1, 2, 3, 4, 5].map((k) => (k < 3 ? Math.min(g.a[k]!, g.b[k]!) - LEAST : Math.max(g.a[k - 3]!, g.b[k - 3]!) + LEAST));
    for (const m of tree.hits(both)) {
      if (m === a || m === b || file[m] !== file[a] || !(kind[m]! & TIE.JOINT || (kind[m]! & TIE.RUN && kind[a]! & kind[b]! & TIE.JOINT))) continue;
      const box = boxes.subarray(m * 6, m * 6 + 6);
      if (!holds(box, g.a) || !holds(box, g.b)) continue;
      const sm = yield* shapes.of(m);
      if (sm && (yield* gapOf(sm, sa, LEAST)) && (yield* gapOf(sm, sb, LEAST))) return !(yield* aside(box, box));
    }
    return false;
  }

  const hits: number[] = [];
  /** 속이 찬 것으로 보고 잰 짝의 차례 */
  const shells = new Map<number, 1 | 2>();
  /** 속이 찬 것으로 보고 깊이를 잰 짝의 차례 → 51차까지의 깊이 */
  const raws = new Map<number, number>();
  let tested = 0;
  let rough = 0;
  let over = 0;
  const laps: number[] = [];
  const slim: number[] = [];
  const near: number[] = [];
  const far = ask.gap ?? 0;
  const wide = far ? WIDE + 3 : WIDE;
  for (let at = 0; at < n; at++) {
    const a = tree.order[at]!;
    progress(at / n);
    yield;
    if (!side[a]) continue;
    near.length = 0;
    const A = boxes.subarray(a * 6, a * 6 + 6);
    const wider = reach[side[a]!]!;
    for (const b of tree.hits(A.map((v, k) => (k < 3 ? v - wider : v + wider)), near)) {
      if (place[b]! <= at) continue;
      const apart = file[a] !== file[b];
      if (!picked(ask.files, files[file[a]!]!.k, files[file[b]!]!.k)) continue;
      const own = rule(a, b);
      if (own < 0) continue;
      const limit = rules[own]!.gap - SAME;
      // 닫힌 것끼리는 상자가 세 축 모두 최소 깊이보다 깊이 겹쳐야 그 안에 공이 든다. 면이 끼면 상자의 두께가 0일 수 있고, 두 번 넣은 얇은 판은 최소 깊이보다 얇아도 찾는다
      const twin = [0, 1, 2, 3, 4, 5].every((k) => Math.abs(A[k]! - boxes[b * 6 + k]!) <= 1e-3);
      const lap = shut[a] && shut[b] ? ask.least : 0;
      const deep = twin || [0, 1, 2].every((k) => Math.min(A[k + 3]!, boxes[b * 6 + k + 3]!) - Math.max(A[k]!, boxes[b * 6 + k]!) >= lap);
      if (far ? boxGap2(boxes, a * 6, boxes, b * 6) >= limit * limit : !deep) continue;
      yield;
      const sa = yield* shapes.of(a);
      const sb = sa && (yield* shapes.of(b));
      if (!sa || !sb) continue;
      tested++;
      let c = deep ? yield* clashOf(sa, sb, ask.least) : null;
      const [ma, mb] = [!!(kind[a]! & TIE.MEP), !!(kind[b]! & TIE.MEP)];
      // 판이 최소 깊이보다 얇은 속 빈 덕트
      const got = !c && deep && !((kind[a]! | kind[b]!) & (TIE.REBAR | TIE.BOLT | TIE.GROUND | TIE.ASK)) ? yield* hollow(sa, sb, ask.least, ma, mb) : null;
      if (got) c = got.hit;
      if (c && !far) {
        const full = ma || mb ? yield* solidly(sa, sb, ma, mb, ask.least, c, !got) : null;
        if (got) shells.set(hits.length / wide, got.shell);
        if (got || full) raws.set(hits.length / wide, c.depth);
        if (full) c = { ...c, ...full };
      }
      const g = far && !c ? yield* gapOf(sa, sb, limit) : null;
      if (!c && !g) continue;
      const mixed = (kind[a]! & TIE.MEP) !== (kind[b]! & TIE.MEP);
      const why = c?.kind === 'same' ? 0 : (!apart && known[file[a]!]!.why(id[a]!, id[b]!, mixed)) || byKind(kind[a]!, kind[b]!);
      // 앞 파일의 요소를 앞에, 같은 파일이면 작은 번호를 앞에
      const turn = file[a]! > file[b]! || (!apart && id[a]! > id[b]!);
      const [one, two] = turn ? [b, a] : [a, b];
      if (g) {
        const touch = g.dist <= LEAST;
        const both = kind[a]! | kind[b]!;
        const [p, q] = turn ? [g.b, g.a] : [g.a, g.b];
        const usual = why || (touch ? (both & TIE.RUN && both & TIE.CAST ? 0 : TOUCH) : !apart && kind[a]! & kind[b]! & TIE.MEP && (yield* joined(a, b, sa, sb, g)) ? JOINED : 0);
        hits.push(one, two, -g.dist, p[0], p[1], p[2], KIND_LIST.indexOf(touch ? 'touch' : 'gap'), usual, q[0], q[1], q[2]);
      } else if (far) {
        if (!why) over++;
        laps.push(a, b);
        slim.push(got ? 1 : 0);
      } else if (c) {
        if (c.rough) rough++;
        const k = turn && c.kind === 'in' ? 'holds' : turn && c.kind === 'holds' ? 'in' : c.kind;
        hits.push(one, two, c.depth, c.at[0], c.at[1], c.at[2], KIND_LIST.indexOf(k), why);
      }
    }
  }
  progress(1);
  const count = hits.length / wide;
  const rows = Float64Array.from(hits);
  const order = Uint32Array.from({ length: count }, (_, i) => i).sort((x, y) => rows[y * wide + 2]! - rows[x * wide + 2]! || x - y);
  return {
    ask,
    files: files.map(({ k, name, client, tree: t, moved }) => ({ k, name, client, tree: t, moved })),
    file: file.slice(0, n),
    id: id.slice(0, n),
    kind: kind.slice(0, n),
    boxes: boxes.slice(0, n * 6),
    rules,
    rule,
    count,
    row: (i) => {
      const [o, raw] = [order[i]! * wide, raws.get(order[i]!)];
      return { a: rows[o]!, b: rows[o + 1]!, depth: rows[o + 2]!, at: [rows[o + 3]!, rows[o + 4]!, rows[o + 5]!], ...(far ? { to: [rows[o + 8]!, rows[o + 9]!, rows[o + 10]!] as V3 } : {}), kind: KIND_LIST[rows[o + 6]!]!, why: rows[o + 7]!, ...(shells.has(order[i]!) ? { shell: shells.get(order[i]!)! } : {}), ...(raw === undefined ? {} : { raw }) };
    },
    elements,
    tested,
    open: [...shapes.open],
    failed: [...shapes.failed],
    rough,
    over,
    laps: Uint32Array.from(laps),
    slim: Uint8Array.from(slim),
    blind: files.filter((_, i) => wanted(i) && !tied[i]).map((f) => f.name),
    unmade: files.reduce((s, f, i) => s + (wanted(i) ? f.failed : 0), 0),
    half,
    cut: files.some((f, i) => wanted(i) && !!f.cut),
  };
}
/** 짝마다의 수(떨어진 짝은 b의 점 셋을 더 적는다) */
const WIDE = 8;
/** 둘 가운데 판이 얇은 속 빈 설비가 상대와 겹친 것. 49차의 앱도 찾았을 것(설비가 아닌 부재의 두 면을 다 지난 것)이면 shell이 1이다 */
function* hollow(a: Shape, b: Shape, least: number, ma: boolean, mb: boolean): Generator<void, { hit: Clash; shell: 1 | 2 } | null> {
  for (const [run, other, mine, its] of [[a, b, ma, mb], [b, a, mb, ma]] as const) {
    if (!mine || !thin(run, least)) continue;
    const now = yield* sunk(run, other, least);
    // 속을 메울 수 있으면 그 셈이 답이다. 메울 수 없는 것은 두 면을 다 지나는 자리에서 잰 깊이가 더 촘촘하다
    const sure = !!(yield* fullOf(run)).it;
    if (!now && sure) continue;
    const old = its ? null : yield* shellThrough(run, other, least);
    const c = sure ? now : (old ?? now);
    if (c) return { hit: run === b && (c.kind === 'in' || c.kind === 'holds') ? { ...c, kind: c.kind === 'in' ? 'holds' : 'in' } : c, shell: old ? 1 : 2 };
  }
  return null;
}
/** 두 형상이 겹쳤는지와 그 깊이(122차 — 파일에 적힌 빈 자리와 그 속에 든 것): 떨어진 거리를 묻지 않은 간섭 찾기와 같은 답이다. ma와 mb는 설비인지 */
export function* overlapOf(a: Shape, b: Shape, ma: boolean, mb: boolean, least = LEAST): Generator<void, Clash | null> {
  const c = yield* clashOf(a, b, least);
  const got = c ? null : yield* hollow(a, b, least, ma, mb);
  const hit = c ?? got?.hit;
  if (!hit) return null;
  const full = ma || mb ? yield* solidly(a, b, ma, mb, least, hit, !got) : null;
  return full ? { ...hit, ...full } : hit;
}

/** 관계를 묻고, 화면을 쉬게 하며 끝까지 셈한다. 멈추면 null */
export async function runClashes(files: readonly ClashFile[], ask: ClashAsk, progress: (f: number) => void, stopped: () => boolean): Promise<ClashResult | null> {
  const tied: (TieData | null)[] = [];
  const parts = files.map(partsOf);
  for (const [i, f] of files.entries()) {
    // 해석 기능이 멈춘 겹친 파일은 관계 없이 견주고 그렇다고 알린다. 첫 모형이 멈추면 앱이 통째로 알린다
    tied.push(await f.client.query<TieData>({ q: 'ties', ids: Uint32Array.from(parts[i]!, (p) => p.id) }).catch(() => null));
    if (stopped()) return null;
  }
  let f = 0;
  return inTurns(findClashes(files, parts, tied, ask, (v) => (f = v)), () => progress(f), stopped);
}

/** 셈을 SLICE씩 나눠 화면이 멈추지 않게 돌린다. 도중에 그만두면 null */
export async function inTurns<T>(run: Iterator<void, T> | AsyncIterator<void, T>, each: () => void, stopped: () => boolean): Promise<T | null> {
  // setTimeout은 뒤로 간 탭에서 1초에 한 번으로 늦춰지므로 메시지로 차례를 넘긴다
  const { port1, port2 } = new MessageChannel();
  const rest = (): Promise<void> =>
    new Promise((go) => {
      port1.onmessage = () => go();
      port2.postMessage(0);
    });
  try {
    for (;;) {
      const until = performance.now() + SLICE;
      do {
        const next = run.next();
        const r = 'then' in next ? await next : next;
        if (r.done) return r.value;
      } while (performance.now() < until);
      each();
      await rest();
      if (stopped()) return null;
    }
  } finally {
    port1.close();
  }
}

/** 결과에 든 요소들: 파일과 id, 상자. 형상이 다른 요소들에 나뉘어 있으면 그것들(own) */
export type Members = Pick<ClashResult, 'files' | 'file' | 'id' | 'boxes'> & { own?(e: number): readonly ExpressId[] };
/** 요소의 이름·클래스·파일 */
export function named(r: Members, e: number): { id: ExpressId; name: string; cls: string; file: number } {
  const f = r.file[e]!;
  const { tree } = r.files[f]!;
  const node = tree.nodeOf(r.id[e]!);
  return { id: r.id[e]!, name: node < 0 ? '' : tree.t.names[node] || '', cls: node < 0 ? '' : tree.className(node), file: f };
}

/** 깊이 글(mm). 같은 자리의 면처럼 깊이가 없으면 '-' */
export const depthText = (m: number): string => (m > 0 ? `${m >= 0.1 ? Math.round(m * 1000) : Number((m * 1000).toFixed(1))} mm` : '-');
/** 거리 글(mm, 0.1까지) */
export const gapText = (m: number): string => `${Number((m * 1000).toFixed(1))} mm`;
/** 짝의 깊이나 거리 글 */
export const sizeText = (x: ClashRow): string => (x.to ? gapText(Math.abs(x.depth)) : depthText(x.depth));

/** 두 요소의 GlobalId. 해석 기능이 멈춘 파일이면 빈 글 */
export async function guidsOf(r: Members, elements: Iterable<number>): Promise<Map<number, string>> {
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

/** 규칙의 글: 두 쪽의 요소와 거리 */
export const ruleText = ({ classes, gap }: Rule, text: (ko: string) => string): string => `${classes.map((c) => text(PICKS.find(([v]) => v === c)?.[1] ?? c)).join(' ↔ ')} · ${gapText(gap)}`;

type Cell = string | number;
/** 표에 더할 칸들: 적을 짝들을 주면 머리(사전 열쇠)와 짝마다의 칸 */
export type MoreCells = (list: readonly ClashRow[]) => { head: string[]; cells(x: ClashRow): Cell[] };
/**
 * 저장할 표의 머리와 짝마다의 칸. 떨어진 짝이면 깊이 대신 거리와 두 점을 적는다. shift는 첫 모형의 원점 — 자리는 모형 좌표(m).
 * 있을 때만 뒤에 더하는 칸: 보기에서 옮겨 견준 파일이 있으면 옮긴 만큼(44차), 규칙이 여럿이면 걸린 규칙, 겹친 부피를 쟀으면 그것과 켜(more — 62차, laplayers.ts), seen을 주면 살핀 때의 값(맨 끝 — 46차)
 */
export async function sheetOf(r: ClashResult, list: readonly ClashRow[], shift: readonly number[], text: (ko: string) => string, seen?: (x: ClashRow) => number | undefined, more?: MoreCells): Promise<{ head: string[]; cells(x: ClashRow): Cell[] }> {
  const ids = new Set<number>();
  for (const x of list) ids.add(x.a).add(x.b);
  const guids = await guidsOf(r, ids);
  const whom = (e: number): string[] => {
    const x = named(r, e);
    return [r.files[x.file]!.name, x.cls, x.name, guids.get(e) ?? ''];
  };
  const far = !!r.ask.gap;
  const head = [...(far ? ['떨어진 거리 (mm)', '가까운 꼴', '당연히 가까움'] : ['깊이 (mm)', '겹친 꼴', '당연한 겹침']), '파일 1', '클래스 1', '이름 1', 'GlobalId 1', '파일 2', '클래스 2', '이름 2', 'GlobalId 2', ...(far ? ['X1 (m)', 'Y1 (m)', 'Z1 (m)', 'X2 (m)', 'Y2 (m)', 'Z2 (m)'] : ['X (m)', 'Y (m)', 'Z (m)'])];
  const moved = r.files.some((f) => f.moved);
  if (moved) head.push('파일 1을 옮긴 만큼', '파일 2를 옮긴 만큼');
  const many = r.rules.length > 1;
  if (many) head.push('걸린 규칙');
  const extra = more?.(list);
  if (extra) head.push(...extra.head);
  if (seen) head.push(far ? '살핀 거리 (mm)' : '살핀 깊이 (mm)');
  const by = (e: number): string => text(r.files[r.file[e]!]!.moved ?? '');
  return {
    head: head.map(text),
    cells: (x) => [far || x.depth > 0 ? Number(Math.abs(x.depth * 1000).toFixed(1)) : '', text(KINDS[x.kind]), x.why ? text(WHYS[x.why]!) : '', ...whom(x.a), ...whom(x.b), ...[...x.at, ...(x.to ?? [])].map((v, k) => Number((v + shift[k % 3]!).toFixed(3))), ...(moved ? [by(x.a), by(x.b)] : []), ...(many ? [ruleText(r.rules[r.rule(x.a, x.b)]!, text)] : []), ...(extra?.cells(x) ?? []), ...(seen ? [mmCell(seen(x))] : [])],
  };
}
/** 살핀 때의 값(떨어진 짝은 -를 붙여 기억한다) */
export const mmCell = (v: number | undefined): Cell => (v === undefined ? '' : Math.abs(v));
/** 찾은 조건을 머리 줄의 맨 끝 칸 이름에 적은 CSV(clashpast.ts가 읽는다) */
export const withTerms = (head: string[], rows: Cell[][], text: (ko: string) => string, terms?: object): string => toCsv(terms ? [[...head, `${text('찾은 조건')} ${JSON.stringify(terms)}`], ...rows.map((x) => [...x, ''])] : [head, ...rows]);

/** 결과 CSV */
export async function clashCsv(r: ClashResult, rows: Iterable<number>, shift: readonly number[], text: (ko: string) => string, terms?: object, seen?: (x: ClashRow) => number | undefined, more?: MoreCells): Promise<string> {
  const list = Array.from(rows, (i) => r.row(i));
  const { head, cells } = await sheetOf(r, list, shift, text, seen, more);
  return withTerms(head, list.map(cells), text, terms);
}

/** 볼 만큼의 반지름(m): 작은 쪽 요소가 들되, 긴 배관이면 부딪힌 자리 둘레만. 떨어진 짝은 치수선이 점으로 보이지 않게 틈의 여덟 배까지 다가간다 */
export function viewRadius(r: Members, x: ClashRow): number {
  const side = (e: number, k: number): number => r.boxes[e * 6 + k + 3]! - r.boxes[e * 6 + k]!;
  const half = (e: number): number => Math.hypot(side(e, 0), side(e, 1), side(e, 2)) / 2;
  const whole = Math.min(1.5, half(x.a), half(x.b));
  return x.depth < 0 ? Math.max(0.2, Math.min(whole, -x.depth * 8)) : Math.max(0.3, x.depth * 1.5, whole);
}
