/**
 * 관통 자리 찾기(47차): 곧은 관·덕트가 벽·바닥 같은 부재의 넓은 두 면을 다 지나는 자리를 모아, 구멍(슬리브·개구부)을 낼 자리의 크기와 위치를 적는다.
 * 하나씩의 셈은 passgeom.ts, 화면은 passview.ts. 견줄 파일·관계·형상 쥐기는 간섭 찾기(clash.ts)와 함께 쓴다.
 *
 * - 지나는 쪽은 설비(IfcDistributionElement)이고 부재는 벽·슬래브·보·기둥·기초·지붕과 그 부품(TIE.CAST)이다. 클래스를 직접 고르면 그 밖의 것도 본다(판이나 프록시로 적은 벽·관)
 * - 켜마다 부품으로 나뉜 벽은 그 전체를 한 부재로 본다: 켜마다 한 줄이 아니라 두께를 합친 한 줄이다
 * - 부재마다 관의 상자가 닿은 것만 본다(상자 나무): n·log n + 닿은 짝의 수
 * - 한 벽을 나란히 지나는 관들도 저마다 한 줄이다. 하나로 뚫을 만큼 가까운지는 사람이 거리를 넣어 정하고, 그러면 passjoin.ts가 찾은 것을 묶는다(50차)
 *
 * 구멍 요청(48차): 설비 쪽이 「여기에 구멍을 내 달라」고 적은 상자(TIE.ASK — 무엇을 요청으로 보는지는 ifc/model/ties.ts)가 있으면 셋을 더 본다.
 * - 요청마다 걸친 부재와, 두 면을 다 지나는지, 그 자리에 개구부가 이미 났는지
 * - 관통 자리마다 요청에 담기는지: 부재의 두 면 사이에 든 관의 기둥이 요청 밖으로 3 mm 넘게 나가지 않으면 담긴 것이다
 * - 닿는 설비가 없는 요청
 * 요청은 견줄 짝의 한쪽이 아니라 둘 사이에 낀 것이라, 고른 파일의 것이면 「다른 파일끼리」와 고른 클래스에 매이지 않고 모든 부재·설비와 맞춘다
 */
import type { ExpressId, TieData } from '../contracts';
import { TIE, TREE_SPATIAL } from '../contracts';
import { ODDS, oddOf, SHAPES, type Odd, type Said } from './asksize';
import type { Joined } from './passjoin';
import { fits, guidsOf, inTurns, LEAST, named, partsOf, picked, Shapes, type ClashFile, type ClassPick, type FilePick, type Members, type Part } from './clash';
import { BoxTree, clashOf, type Shape } from './clashgeom';
import { unfinished } from './mend';
import { boxFree, boxThrough, fitOf, passesOf, plotsOf, sizeAlone, sunk, WIDEST, type Cut, type Doubt, type End, type Fit, type Miss, type P2, type Pass, type Plot, type PlotState, type State } from './passgeom';

export interface PassAsk {
  files: FilePick;
  classes: readonly [ClassPick, ClassPick];
}
/** 가까운 격자 축과 그 거리(m) */
export interface Near {
  tag: string;
  far: number;
}
/** 자리의 층(없으면 null)과 그 바닥에서 가운데까지의 높이(m), 가까운 격자 축 */
export interface Where {
  floor: { name: string; z: number } | null;
  up: number;
  axes: Near[];
}
export interface PassRow extends Pass, Where {
  /** 관과 부재의 번호. 속에서 이어진 두 관이면 다른 관도 */
  run: number;
  part: number;
  also: number;
  /** 구멍 요청과 맞춘 것과 그 요청의 번호(없으면 -1). 견준 파일에 요청이 없으면 null */
  fit: Fit | 'bare' | null;
  ask: number;
}
/** 구멍 하나로 묶은 자리들(50차): 크기·상태·요청은 묶은 네모의 것이고, run은 그 가운데 한 관이다. rows는 묶은 자리들(결과에서의 차례) */
export interface JoinRow extends PassRow {
  rows: readonly number[];
  /** 묶을 때 더한 여유(m — 101차) */
  spare: number;
}
/** 필요한 구멍 하나: 자리 하나이거나 묶은 것 */
export type Hole = PassRow | JoinRow;
export const isJoin = (x: Hole): x is JoinRow => 'rows' in x;
/** 구멍 요청 하나가 부재 하나에 걸친 꼴(48차) */
export interface AskRow extends Plot, Where {
  ask: number;
  /** 걸친 부재(없으면 -1) */
  part: number;
  /** 요청에 닿은 설비의 수 */
  runs: number;
  /** 요청의 속성에 적힌 크기(50차 — 없으면 null)와, 형상과 다른 것 */
  said: Said | null;
  odd: readonly Odd[];
}
export interface PassResult extends Members {
  ask: PassAsk;
  /** 형상이 달린 요소들(켜로 나뉜 벽이면 켜들) */
  own(e: number): readonly ExpressId[];
  /** 층의 차례, 그 안에서 부재의 차례 */
  list: PassRow[];
  /** 구멍 요청의 수와, 요청이 걸친 부재마다 한 줄(걸친 것이 없으면 요청에 한 줄), 요청과 맞춘 설비의 수(48차) */
  asked: number;
  asks: AskRow[];
  mep: number;
  /** 겹쳤지만 지나지 않은 짝의 수(까닭마다) */
  missed: Record<Miss, number>;
  runs: number;
  parts: number;
  /** 메모리가 모자라 형상을 재지 못한 것들 */
  failed: ReadonlySet<number>;
  blind: string[];
  unmade: number;
  /** 견준 파일들에서 구멍이 덜 뚫렸거나 덜 잘린 요소의 수(132차) */
  half: number;
  cut: boolean;
  /** 앞 결과와 견줄 때(passpast.ts): 요소의 갈래(TIE), 켜마다 따로 본 것들, 파일 f의 요소가 형상이 있는지 */
  kind: Uint32Array;
  layers: ReadonlySet<number>;
  drawn(f: number, id: ExpressId): boolean;
  /** 묶을 때(50차 — passjoin.ts): 두 면 위의 네모 P를 그 부재에서 다시 가린 것과, 그 네모가 이미 난 구멍 속인지. 메모리가 모자라 형상을 만들지 못하면 null */
  boxed(part: number, cut: Cut, P: readonly P2[]): Generator<void, PassRow | null>;
  clear(part: number, cut: Cut, P: readonly P2[]): Generator<void, boolean>;
}

/** 파일의 층(바닥 높이)과 격자(첫 모형의 장면 좌표, m) */
export interface Site {
  floors: readonly { node: number; name: string; z: number }[];
  axes: readonly { tag: string; points: readonly number[] }[];
}
function siteOf(f: ClashFile): Site {
  const p = f.place?.();
  if (!p) return { floors: [], axes: [] };
  const into = p.into ?? ((x: readonly number[]) => x);
  const { shift, storeys, grids } = p.index;
  return {
    floors: storeys.map(({ node, id, name, elevation }) => ({ node, name: name || `#${id}`, z: into([0, 0, elevation - shift[2]])[2]! })),
    axes: (grids ?? []).flatMap((g) => g.axes.map(({ tag, points }) => ({ tag, points: points.flatMap((_, i) => (i % 3 ? [] : into(points.slice(i, i + 3)))) }))),
  };
}

interface Item {
  f: number;
  id: ExpressId;
  ids: ExpressId[];
  meshes: Part['meshes'][number][];
  box: Float64Array;
  /** 고른 두 쪽 가운데 드는 쪽(비트): 관으로, 부재로 */
  run: number;
  part: number;
  /** 구멍 요청이거나, 요청과 맞출 부재·설비 */
  role: 'ask' | 'host' | 'mep' | null;
  /** 부품의 클래스를 골라 전체에서 떼어 본 켜 */
  layer?: boolean;
}

const OTHER = TIE.REBAR | TIE.BOLT | TIE.GROUND | TIE.SKIP | TIE.ASK;
/** 고른 두 쪽 가운데 어느 쪽에 드는지(비트). 클래스를 직접 고른 것은 뜻이 다른 것만 아니면 받는다 */
export const sideOf = (classes: PassAsk['classes'], kind: number, cls: string, own: number, not: number): number =>
  classes.reduce((bits, pick, i) => (fits(pick, kind, cls) && (kind & own || (pick === cls && !(kind & (not | OTHER)))) ? bits | (1 << i) : bits), 0);

export function* findPasses(files: readonly ClashFile[], parts: readonly Part[][], tied: readonly (TieData | null)[], kinds: readonly ReadonlyMap<ExpressId, number>[], ask: PassAsk, progress: (f: number) => void): Generator<void, PassResult> {
  const wanted = (f: number): boolean => typeof ask.files === 'string' || ask.files.includes(files[f]!.k);
  const half = files.reduce((s, f, i) => s + (f.late && wanted(i) ? unfinished(f.late).size : 0), 0);
  const items: Item[] = [];
  const places = files.map(siteOf);
  const drawn = files.map(() => new Set<ExpressId>());
  /** 고른 파일에 구멍 요청이 있는지. 없으면 고른 두 쪽만 본다 */
  const asking = files.some((_, f) => wanted(f) && parts[f]!.some((p) => (kinds[f]!.get(p.id) ?? 0) & TIE.ASK));
  for (const [f, src] of files.entries()) {
    if (!wanted(f)) continue;
    const { tree } = src;
    const kind = (id: ExpressId): number => kinds[f]!.get(id) ?? 0;
    const cls = (id: ExpressId): string => {
      const n = tree.nodeOf(id);
      return n < 0 ? '' : tree.className(n);
    };
    /** 부재의 부품이면 그 전체(맨 위) */
    const whole = (id: ExpressId): ExpressId => {
      for (let n = tree.nodeOf(id); n >= 0; ) {
        n = tree.t.parent[n]!;
        if (n < 0 || tree.t.flags[n]! & TREE_SPATIAL || !(kind(tree.t.ids[n]!) & TIE.CAST)) break;
        id = tree.t.ids[n]!;
      }
      return id;
    };
    const groups = new Map<ExpressId, Item>();
    for (const [i, p] of parts[f]!.entries()) {
      if (!(i & 0xfff) && i) yield;
      const k = kind(p.id);
      drawn[f]!.add(p.id);
      if (k & TIE.ASK) items.push({ f, id: p.id, ids: [p.id], meshes: p.meshes, box: Float64Array.from(p.box), run: 0, part: 0, role: 'ask' });
      if (k & (TIE.SKIP | TIE.ASK)) continue;
      const top = k & TIE.CAST ? whole(p.id) : p.id;
      drawn[f]!.add(top);
      const run = sideOf(ask.classes, k, cls(p.id), TIE.MEP, TIE.CAST);
      let part = sideOf(ask.classes, kind(top), cls(top), TIE.CAST, TIE.MEP);
      let id = top;
      // 부품의 클래스를 직접 골랐으면 부품마다 본다
      if (!part && top !== p.id && (part = sideOf(ask.classes, k, cls(p.id), TIE.CAST, TIE.MEP))) id = p.id;
      const role = !asking ? null : part || k & TIE.CAST ? 'host' : run || k & TIE.MEP ? 'mep' : null;
      if (!run && !part && !role) continue;
      const had = part || role === 'host' ? groups.get(id) : undefined;
      if (had) {
        had.ids.push(p.id);
        for (const m of p.meshes) had.meshes.push(m);
        for (let q = 0; q < 3; q++) {
          had.box[q] = Math.min(had.box[q]!, p.box[q]!);
          had.box[q + 3] = Math.max(had.box[q + 3]!, p.box[q + 3]!);
        }
        continue;
      }
      const it: Item = { f, id, ids: [p.id], meshes: [...p.meshes], box: Float64Array.from(p.box), run, part, role, layer: id !== top };
      items.push(it);
      if (part || role === 'host') groups.set(id, it);
    }
  }

  const n = items.length;
  const shapes = new Shapes((e) => items[e]!.meshes);
  /** 파일마다 개구부가 뚫린 요소 */
  const holed = tied.map((t) => new Set(t?.holed));
  /** 파일마다 구멍 요청에 적힌 크기 */
  const sizes = tied.map((t) => {
    const by = new Map<ExpressId, Said>();
    for (let i = 0; i < (t?.sizes.length ?? 0); i += 6) {
      const [id, shape, dia, w, h, deep] = t!.sizes.subarray(i, i + 6) as unknown as [number, number, number, number, number, number];
      by.set(id, { shape, dia, w, h, deep });
    }
    return by;
  });
  function* grown(list: readonly number[]): Generator<void, BoxTree> {
    const B = new Float64Array(list.length * 6);
    list.forEach((e, i) => B.set(items[e]!.box, i * 6));
    return yield* BoxTree.grow(list.length, B);
  }
  const all = items.map((_, i) => i);
  const [runs, members] = [all.filter((e) => items[e]!.run), all.filter((e) => items[e]!.part)];
  const [runTree, partTree] = [yield* grown(runs), yield* grown(members)];
  const [asks, hosts, meps] = (['ask', 'host', 'mep'] as const).map((k) => all.filter((e) => items[e]!.role === k)) as [number[], number[], number[]];
  const [askTree, hostTree, mepTree] = [yield* grown(asks), yield* grown(hosts), yield* grown(meps)];
  const around = (box: ArrayLike<number>): Float64Array => Float64Array.from(box, (v, k) => (k < 3 ? v - LEAST : v + LEAST));
  const isHoled = (x: Item): boolean => [x.id, ...x.ids].some((id) => holed[x.f]!.has(id));
  const steps = runs.length + asks.length;
  const list: PassRow[] = [];
  const missed: Record<Miss, number> = { end: 0, along: 0, edge: 0 };
  /** 부재마다 한쪽으로 들어와 속에서 끝난 관들. counted는 겹쳐서 수에 든 것 */
  const ends = new Map<number, { e: number; end: End; counted: boolean }[]>();
  /** 자리의 층과 격자: 요소 e의 파일에서 읽고, 거기 없으면 다른 파일에서 */
  const where = (e: number, at: Pass['at']): Where => {
    const { f, id } = items[e]!;
    const pick = <T>(of: (x: Site) => readonly T[]): { from: number; list: readonly T[] } => {
      const from = [f, ...places.keys()].find((i) => of(places[i]!).length);
      return { from: from ?? -1, list: from === undefined ? [] : of(places[from]!) };
    };
    const floors = pick((x) => x.floors);
    return { ...levelOf(floors.list, floors.from === f ? files[f]!.tree : null, id, at[2]), axes: nearAxes(pick((x) => x.axes).list, at) };
  };
  /** 관의 기둥을 담는 요청. 하나가 담으면 그것이고, 둘 넘게 걸치는데 어느 하나도 담지 못하거나 관의 꼴이 분명하지 않으면 알 수 없음 */
  function* matched(bar: Shape, vague: boolean, from = shapes): Generator<void, Pick<PassRow, 'fit' | 'ask'>> {
    if (!asks.length) return { fit: null, ask: -1 };
    let [fit, ask, near] = ['bare' as Fit | 'bare', -1, 0];
    for (const i of askTree.hits(around(bar.box))) {
      const s = yield* from.of(asks[i]!);
      const got = s && (yield* fitOf(bar, s));
      if (!got) continue;
      near++;
      if (fit === 'bare' || got === 'in') [fit, ask] = [got, asks[i]!];
      if (got === 'in') break;
    }
    return { fit: fit !== 'bare' && (vague || (near > 1 && fit !== 'in')) ? 'unsure' : fit, ask };
  }
  function* add(run: number, part: number, also: number, p: Pass, bar: Shape): Generator<void, void> {
    list.push({ ...p, run, part, also, ...where(part, p.at), ...(yield* matched(bar, p.doubt === 'split' || p.doubt === 'bent')) });
  }
  for (const [i, at] of runTree.order.entries()) {
    progress(i / steps);
    yield;
    const r = runs[at]!;
    const a = items[r]!;
    for (const m of partTree.hits(around(a.box))) {
      const e = members[m]!;
      const b = items[e]!;
      // 고른 두 쪽이 서로 엇갈려야 한 짝이다
      if (e === r || !((a.run & 1 && b.part & 2) || (a.run & 2 && b.part & 1)) || !picked(ask.files, files[a.f]!.k, files[b.f]!.k)) continue;
      yield;
      const s = yield* shapes.of(r);
      const t: Shape | null = s && (yield* shapes.of(e));
      if (!s || !t) continue;
      const got = yield* passesOf(s, t, isHoled(b));
      for (const [i, p] of got.list.entries()) yield* add(r, e, -1, p, got.bars[i]!);
      if (got.miss) missed[got.miss]++;
      for (const end of got.ends) (ends.get(e) ?? ends.set(e, []).get(e)!).push({ e: r, end, counted: got.miss === 'end' });
    }
  }
  /** 두 관 사이의 빈 데(m)를 다른 설비가 채우는지 */
  const bridged = (x: number, y: number, p: ArrayLike<number>): boolean => runTree.hits([p[0]!, p[1]!, p[2]!, p[0]!, p[1]!, p[2]!]).some((q) => runs[q] !== x && runs[q] !== y);
  for (const [e, own] of ends) {
    yield;
    const high = own.filter((x) => x.end.way < 0);
    const tree = yield* BoxTree.grow(high.length, Float64Array.from(high.flatMap(({ end: { c, size } }) => [c[0] - size, c[1] - size, 0, c[0] + size, c[1] + size, 0])));
    for (const x of own) {
      const { c, a, b, family, pass, to } = x.end;
      if (x.end.way < 0) continue;
      const y = tree.hits([c[0], c[1], 0, c[0], c[1], 0]).map((i) => high[i]!).find((y) => {
        if (y.e === x.e || y.end.family !== family || Math.abs(y.end.a - a) > LEAST || Math.abs(y.end.b - b) > LEAST || Math.abs(dot(y.end.pass.dir, pass.dir)) < 0.99) return false;
        const back = ((to + y.end.to) / 2 - (a + b) / 2) / dot(pass.dir, pass.n);
        return y.end.to - to <= LEAST || bridged(x.e, y.e, pass.at.map((v, k) => v + pass.dir[k]! * back));
      });
      if (!y) continue;
      yield* add(x.e, e, y.e, pass, yield* x.end.bar());
      for (const z of [x, y]) if (z.counted) missed.end--;
    }
  }
  const told: AskRow[] = [];
  for (const [i, ask] of asks.entries()) {
    progress((runs.length + i) / steps);
    yield;
    const s = yield* shapes.of(ask);
    if (!s) continue;
    const near = around(items[ask]!.box);
    let touched = 0;
    for (const m of mepTree.hits(near)) {
      yield;
      const t = yield* shapes.of(meps[m]!);
      // 판이 얇은 속 빈 덕트는 겹친 데에 3 mm의 공이 들지 않으므로, 속이 찬 것으로도 본다(51차 — 전에는 요청을 뚫고 지나야만 닿은 것으로 셌다)
      if (t && ((yield* clashOf(t, s, LEAST)) || (yield* sunk(t, s, LEAST)) || (yield* passesOf(t, s, false)).list.length)) touched++;
    }
    const plots: (Plot & { part: number })[] = [];
    for (const m of hostTree.hits(near)) {
      yield;
      const t = yield* shapes.of(hosts[m]!);
      if (t) for (const p of yield* plotsOf(s, t, isHoled(items[hosts[m]!]!))) plots.push({ ...p, part: hosts[m]! });
    }
    if (!plots.length) plots.push({ ...(yield* sizeAlone(s, 'away')), part: -1 });
    const said = sizes[items[ask]!.f]!.get(items[ask]!.id) ?? null;
    // 여러 부재에 걸친 요청: 두 면을 다 지난 부재에서 본 것만 견주고, 하나라도 맞으면 적힌 대로다(직각으로 만나는 옆 벽에서는 폭과 깊이가 바뀐다)
    const sure = plots.some((p) => p.t);
    const odds = plots.map((p) => (said && (p.t || !sure) ? oddOf(said, p) : null));
    const fine = odds.some((x) => x && !x.length);
    for (const [i, p] of plots.entries()) told.push({ ...p, ask, runs: touched, ...where(p.part < 0 ? ask : p.part, p.at), said, odd: fine ? [] : (odds[i] ?? []) });
  }
  progress(1);
  list.sort(inOrder);
  told.sort((x, y) => order(x, y, x.ask - y.ask));
  // 결과를 쥐고 있는 동안 다 쓴 형상까지 쥐지 않게, 묶을 때는 새로 만든다
  const late = new Shapes((e) => items[e]!.meshes);
  const boxes = new Float64Array(n * 6);
  items.forEach((x, i) => boxes.set(x.box, i * 6));
  return {
    ask,
    files: files.map(({ k, name, client, tree, moved }) => ({ k, name, client, tree, moved })),
    file: Uint16Array.from(items, (x) => x.f),
    id: Uint32Array.from(items, (x) => x.id),
    boxes,
    own: (e) => items[e]!.ids,
    list,
    asked: asks.length,
    asks: told,
    mep: meps.length,
    missed,
    runs: runs.length,
    parts: members.length,
    failed: shapes.failed,
    blind: files.filter((_, i) => wanted(i) && !tied[i]).map((f) => f.name),
    unmade: files.reduce((s, f, i) => s + (wanted(i) ? f.failed : 0), 0),
    half,
    cut: files.some((f, i) => wanted(i) && !!f.cut),
    kind: Uint32Array.from(items, (x) => kinds[x.f]!.get(x.id) ?? 0),
    layers: new Set(all.filter((e) => items[e]!.layer)),
    drawn: (f, id) => drawn[f]!.has(id),
    *boxed(part, cut, P) {
      const t = yield* late.of(part);
      const got = t && (yield* boxThrough(t, isHoled(items[part]!), cut, P));
      return got && { ...got.pass, run: -1, part, also: -1, ...where(part, got.pass.at), ...(yield* matched(got.bar, false, late)) };
    },
    *clear(part, cut, P) {
      const t = yield* late.of(part);
      return !!t && (yield* boxFree(t, cut, P));
    },
  };
}
const order = (x: Where & Pick<Pass, 'at'>, y: Where & Pick<Pass, 'at'>, own: number): number => (x.floor?.z ?? -Infinity) - (y.floor?.z ?? -Infinity) || own || x.at[0] - y.at[0] || x.at[1] - y.at[1] || x.at[2] - y.at[2];
/** 목록의 차례: 층, 그 안에서 부재, 그 안에서 자리 */
export const inOrder = (x: PassRow, y: PassRow): number => order(x, y, x.part - y.part);
const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

/** 부재가 든 층. 그 위층의 바닥을 넘은 자리면(여러 층에 걸친 벽) 높이로 고르고, 부재가 층에 없어도 높이로 고른다 */
export function levelOf(floors: Site['floors'], tree: ClashFile['tree'] | null, id: ExpressId, z: number): { floor: PassRow['floor']; up: number } {
  const list = floors.filter((f) => Number.isFinite(f.z)).sort((a, b) => a.z - b.z);
  let own: (typeof list)[number] | undefined;
  for (let n = tree?.nodeOf(id) ?? -1; n >= 0 && !own; n = tree!.t.parent[n]!) own = list.find((f) => f.node === n);
  const next = own && list.find((f) => f.z > own!.z + LEAST);
  if (!own || (next && z >= next.z)) own = list.filter((f) => f.z <= z).at(-1) ?? list[0];
  return { floor: own ? { name: own.name, z: own.z } : null, up: own ? z - own.z : 0 };
}

/** 가장 가까운 이름 있는 축과, 그와 나란하지 않은(30° 넘게 어긋난) 축 가운데 가장 가까운 것. 고르기는 그려진 선까지로, 거리는 곧은 축이면 늘인 선에 수직으로 */
export function nearAxes(axes: Site['axes'], p: ArrayLike<number>): Near[] {
  const list = axesBy(axes, p);
  const [one] = list;
  const two = one && list.find((x) => Math.abs(x.dir[0] * one.dir[1] - x.dir[1] * one.dir[0]) > 0.5);
  return [one, two].flatMap((x) => (x ? [{ tag: x.tag, far: x.far }] : []));
}
/** 이름 있는 축들을 그려진 선이 가까운 것부터(100차 구멍 도면과 나눠 쓴다). foot은 거리 far를 잰 축 위의 점, dir은 거기서 축의 방향, line은 곧은 축인지, i는 받은 차례 */
export function axesBy(axes: Site['axes'], p: ArrayLike<number>): (Near & { i: number; d: number; foot: [number, number]; dir: [number, number]; line: boolean })[] {
  const list = axes.flatMap(({ tag, points: q }, n) => {
    if (!tag.trim() || q.length < 6) return [];
    const line = q.length === 6;
    let best = { d: Infinity, far: 0, dir: [1, 0] as [number, number], foot: [0, 0] as [number, number] };
    for (let i = 0; i + 5 < q.length; i += 3) {
      const [x, y] = [q[i + 3]! - q[i]!, q[i + 4]! - q[i + 1]!];
      const l = Math.hypot(x, y);
      if (!l) continue;
      const [a, b] = [p[0]! - q[i]!, p[1]! - q[i + 1]!];
      const along = (a * x + b * y) / (l * l);
      const f = Math.min(1, Math.max(0, along));
      const d = Math.hypot(a - x * f, b - y * f);
      const g = line ? along : f;
      if (d < best.d) best = { d, far: line ? Math.abs(a * y - b * x) / l : d, dir: [x / l, y / l], foot: [q[i]! + x * g, q[i + 1]! + y * g] };
    }
    return Number.isFinite(best.d) ? [{ i: n, tag, line, ...best }] : [];
  });
  return list.sort((a, b) => a.d - b.d);
}

/** 관계를 묻고, 화면을 쉬게 하며 끝까지 찾는다. 멈추면 null */
export async function runPasses(files: readonly ClashFile[], ask: PassAsk, progress: (f: number) => void, stopped: () => boolean): Promise<PassResult | null> {
  const got = await askTies(files, stopped);
  if (!got) return null;
  let f = 0;
  return inTurns(findPasses(files, got.parts, got.tied, got.kinds, ask, (v) => (f = v)), () => progress(f), stopped);
}
/** 견줄 파일마다의 그물과, 요소의 갈래와 관계. 멈추면 null */
export async function askTies(files: readonly ClashFile[], stopped: () => boolean): Promise<{ parts: Part[][]; tied: (TieData | null)[]; kinds: Map<ExpressId, number>[] } | null> {
  const tied: (TieData | null)[] = [];
  const kinds: Map<ExpressId, number>[] = [];
  const parts = files.map(partsOf);
  for (const [i, f] of files.entries()) {
    const { t } = f.tree;
    // 형상은 켜에 있고 벽에는 없을 수 있으므로 담은 요소의 갈래도 묻는다
    const ids = new Set<ExpressId>();
    for (const p of parts[i]!) {
      ids.add(p.id);
      for (let n = f.tree.nodeOf(p.id); n >= 0 && (n = t.parent[n]!) >= 0 && !(t.flags[n]! & TREE_SPATIAL); ) ids.add(t.ids[n]!);
    }
    const asked = Uint32Array.from(ids);
    const got = await f.client.query<TieData>({ q: 'ties', ids: asked }).catch(() => null);
    if (stopped()) return null;
    tied.push(got);
    kinds.push(new Map(got ? Array.from(asked, (id, k) => [id, got.kind[k]!]) : []));
  }
  return { parts, tied, kinds };
}

// ───────────────────────── 글과 표 ─────────────────────────

export const STATES: Record<State, string> = { none: '구멍 없음', short: '구멍 모자람', hole: '구멍 있음', unsure: '확실하지 않음' };
export const DOUBTS: Record<Doubt, string> = {
  open: '닫히지 않은 형상이라 안과 밖을 알 수 없음',
  split: '한 요소가 이 부재를 여러 갈래로 지남',
  bent: '곧게 지나지 않거나 끝이 면에 걸침',
  brim: '가장자리까지 트인 개구부나 문 자리를 지남',
  thick: '지나는 길이가 면의 폭보다 김',
  curved: '두 면이 평평하지 않거나 나란하지 않음',
  joined: '두 관이 부재 속에서 이어짐',
  over: '묶은 네모가 부재의 가장자리를 넘음',
};
/** 요청이 부재에 걸친 꼴의 이름(48차) */
export const PLOTS: Record<PlotState, string> = { none: '개구부 없음', short: '개구부 모자람', hole: '개구부 있음', part: '두 면을 다 지나지 않음', edge: '가장자리에 걸침', away: '걸친 부재 없음', unsure: '확실하지 않음' };
/** 관통 자리와 요청을 맞춘 것의 이름 */
export const FITS: Record<Fit | 'bare', string> = { in: '요청에 담김', off: '요청을 벗어남', bare: '요청 없음', unsure: '요청 확인 필요' };
/** 여유와 같게 보일 만큼(m)은 모자란 것이 아니다 */
const SAME = 5e-5;
/** 구멍은 있지만 정한 여유보다 좁은지 */
export const tight = (x: PassRow, spare: number): boolean => x.state === 'hole' && x.gap !== null && x.gap < spare - SAME;

/** 면에 곧게 뚫어 두 면의 단면을 모두 담는 구멍: 둥근 관이면 지름(dia), 모두에게 폭과 높이(m) */
export function needed(x: Pass, spare: number): { dia: number; w: number; h: number } {
  const lean = Math.hypot(...x.slip);
  const tilt = x.t ? lean / x.t : 0;
  return { dia: x.dia ? x.dia * Math.hypot(1, tilt) + lean + spare * 2 : 0, w: x.w + x.slip[0] + spare * 2, h: x.h + x.slip[1] + spare * 2 };
}

const mm = (m: number): number => Number((m * 1000).toFixed(1));
/** 「Ø 110 mm」나 「400 × 300 mm」 */
export const sizeOf = ({ dia, w, h }: { dia: number; w: number; h: number }): string => (dia ? `Ø ${mm(dia)} mm` : `${mm(w)} × ${mm(h)} mm`);
export const gapWord = (gap: number, text: (ko: string) => string): string => (gap === Infinity ? text(`${WIDEST * 1000} mm 넘음`) : `${mm(gap)} mm`);

const HEAD = [
  '구멍 상태', '확실하지 않은 까닭', '층', '층 바닥에서 높이 (mm)', '격자 축 1', '축 1까지 (mm)', '격자 축 2', '축 2까지 (mm)',
  '부재 파일', '부재 클래스', '부재 이름', '부재 GlobalId', '설비 파일', '설비 클래스', '설비 이름', '설비 GlobalId',
  '지름 (mm)', '폭 (mm)', '높이 (mm)', '돌아간 각 (°)', '부재 두께 (mm)', '비스듬한 각 (°)', '겹친 깊이 (mm)', '구멍 벽까지 (mm)',
  '정한 여유 (mm)', '필요한 구멍 지름 (mm)', '필요한 구멍 폭 (mm)', '필요한 구멍 높이 (mm)', 'X (m)', 'Y (m)', 'Z (m)',
];
/** 요소의 [파일, 클래스, 이름, GlobalId]. 없으면(-1) 빈 칸 넷 */
const whomOf =
  (r: PassResult, guids: ReadonlyMap<number, string>) =>
  (e: number): string[] => {
    if (e < 0) return ['', '', '', ''];
    const x = named(r, e);
    return [r.files[x.file]!.name, x.cls, x.name, guids.get(e) ?? ''];
  };
const some = (v: number, on: unknown = v): number | string => (on ? mm(v) : '');
const placeCells = (x: Where): (string | number)[] => [x.floor?.name ?? '', some(x.up, x.floor), ...[0, 1].flatMap((i) => [x.axes[i]?.tag ?? '', some(x.axes[i]?.far ?? 0, x.axes[i])])];
const leanCell = (x: Pick<Pass, 'angle'>): string | number => (Number.isFinite(x.angle) ? Number(x.angle.toFixed(1)) : '');
const gapCell = (gap: number | null): string | number => (gap === null ? '' : gap === Infinity ? `> ${WIDEST * 1000}` : mm(gap));

/** 묶었을 때(50차) 한 줄이 적는 것: 묶지 않은 자리 · 묶은 구멍 · 그 구멍에 든 자리 */
export const KINDS = { one: '구멍 하나', all: '묶은 구멍', in: '묶은 구멍 속의 관' } as const;
const JOIN_HEAD = ['줄의 뜻', '묶음 번호', '묶은 구멍 폭 (mm)', '묶은 구멍 높이 (mm)', '묶은 구멍 X (m)', '묶은 구멍 Y (m)', '묶은 구멍 Z (m)'];
/** 자리들의 관(속에서 이어진 두 관이면 둘 다) */
export const runsOf = (r: PassResult, x: Hole): number[] => [...new Set((isJoin(x) ? x.rows.map((i) => r.list[i]!) : [x]).flatMap((y) => (y.also < 0 ? [y.run] : [y.run, y.also])))];

/**
 * 저장할 표. shift는 첫 모형의 원점 — 자리는 모형 좌표(m). 구멍 요청이 있으면 맞춘 것을(48차), 옮겨 견준 파일이 있으면 옮긴 만큼을 뒤에 더한다.
 * 묶었으면(joined — 50차) 묶은 구멍 한 줄 아래에 거기 든 자리마다 묶지 않았을 때와 같은 한 줄을 적고, 끝에 줄의 뜻과 묶은 구멍을 더한다: 앞 결과와 견줄 때는 늘 자리마다 견준다(passpast.ts)
 * layers를 주면(62차) 그 답(지나는 켜)을 한 칸 더한다. 켜로 된 부재가 하나도 없으면 칸도 없다
 */
export async function passSheet(r: PassResult, list: readonly Hole[], spare: number, shift: readonly number[], text: (ko: string) => string, joined: Joined | null = null, layers?: (list: readonly Hole[]) => Promise<readonly string[]>): Promise<(string | number)[][]> {
  const lines = list.flatMap((x): Hole[] => (isJoin(x) ? [x, ...x.rows.map((i) => r.list[i]!)] : [x]));
  const whom = whomOf(r, await guidsOf(r, lines.flatMap((x) => [x.part, x.run, x.also, x.ask].filter((e) => e >= 0))));
  const told = (await layers?.(lines)) ?? [];
  const layered = told.some(Boolean);
  const meters = (at: readonly number[]): number[] => at.map((v, k) => Number((v + shift[k]!).toFixed(3)));
  const numbers = new Map<PassRow, number>([...(joined?.by.values() ?? [])].map(({ hole, no }) => [hole, no]));
  const joinCells = (x: Hole): (string | number)[] => {
    if (!joined) return [];
    const hole = isJoin(x) ? x : joined.by.get(x)?.hole;
    if (!hole) return [text(KINDS.one), '', '', '', '', '', ''];
    const { dia, w, h } = needed(hole, spare);
    return [text(isJoin(x) ? KINDS.all : KINDS.in), numbers.get(hole)!, ...(hole.t ? [mm(dia || w), mm(dia || h)] : ['', '']), ...meters(hole.at)];
  };
  const shifted = r.files.some((f) => f.moved);
  const by = (e: number): string => text((e < 0 ? '' : r.files[r.file[e]!]!.moved) ?? '');
  return [
    [...HEAD, ...(r.asked ? ['구멍 요청', '요청 파일', '요청 이름', '요청 GlobalId', ...(shifted ? ['요청 파일을 옮긴 만큼'] : [])] : []), ...(shifted ? ['부재 파일을 옮긴 만큼', '설비 파일을 옮긴 만큼'] : []), ...(layered ? ['지나는 켜'] : []), ...(joined ? JOIN_HEAD : [])].map(text),
    ...lines.map((x, i) => {
      const need = needed(x, spare);
      // 두께를 모르면(굽은 벽) 크기는 관에 수직인 단면의 것이라, 구멍의 크기는 적지 않는다
      const known = !!x.t;
      const runs = runsOf(r, x);
      const own = runs.map(whom);
      return [
        text(tight(x, spare) ? '여유 모자람' : STATES[x.state]),
        x.doubt ? text(DOUBTS[x.doubt]) : '',
        ...placeCells(x),
        ...whom(x.part),
        ...own[0]!.map((_, i) => [...new Set(own.map((v) => v[i]!))].join(' + ')),
        some(x.dia),
        mm(x.w),
        mm(x.h),
        Number(x.turn.toFixed(1)),
        some(x.t),
        leanCell(x),
        some(x.depth),
        gapCell(x.gap),
        mm(spare),
        some(need.dia, known && need.dia),
        some(need.w, known),
        some(need.h, known),
        ...meters(x.at),
        ...(r.asked ? [x.fit ? text(FITS[x.fit]) : '', ...whom(x.ask).filter((_, i) => i !== 1), ...(shifted ? [by(x.ask)] : [])] : []),
        ...(shifted ? [by(x.part), isJoin(x) ? [...new Set(runs.map(by))].join(' + ') : by(x.run)] : []),
        ...(layered ? [told[i]!] : []),
        ...joinCells(x),
      ];
    }),
  ];
}

const ASK_HEAD = [
  '요청 상태', '확실하지 않은 까닭', '닿은 설비 수', '층', '층 바닥에서 높이 (mm)', '격자 축 1', '축 1까지 (mm)', '격자 축 2', '축 2까지 (mm)',
  '요청 파일', '요청 클래스', '요청 이름', '요청 GlobalId', '부재 파일', '부재 클래스', '부재 이름', '부재 GlobalId',
  '지름 (mm)', '폭 (mm)', '높이 (mm)', '돌아간 각 (°)', '요청 깊이 (mm)', '부재 두께 (mm)', '비스듬한 각 (°)', '겹친 깊이 (mm)', '구멍 벽까지 (mm)', 'X (m)', 'Y (m)', 'Z (m)',
];
/** 요청에 적힌 크기가 있는 결과에만 더하는 칸(50차) */
const SAID_HEAD = ['적힌 크기와 다른 것', '적힌 꼴', '적힌 지름 (mm)', '적힌 폭 (mm)', '적힌 높이 (mm)', '적힌 깊이 (mm)'];
/** 구멍 요청의 표(48차) */
export async function askSheet(r: PassResult, list: readonly AskRow[], shift: readonly number[], text: (ko: string) => string): Promise<(string | number)[][]> {
  const whom = whomOf(r, await guidsOf(r, list.flatMap((x) => (x.part < 0 ? [x.ask] : [x.ask, x.part]))));
  const shifted = r.files.some((f) => f.moved);
  const sized = r.asks.some((x) => x.said);
  const by = (e: number): string => text((e < 0 ? '' : r.files[r.file[e]!]!.moved) ?? '');
  return [
    [...ASK_HEAD, ...(shifted ? ['요청 파일을 옮긴 만큼', '부재 파일을 옮긴 만큼'] : []), ...(sized ? SAID_HEAD : [])].map(text),
    ...list.map((x) => [
      text(PLOTS[x.state]),
      x.doubt ? text(DOUBTS[x.doubt]) : '',
      r.mep ? x.runs : '',
      ...placeCells(x),
      ...whom(x.ask),
      ...whom(x.part),
      some(x.dia),
      mm(x.w),
      mm(x.h),
      Number(x.turn.toFixed(1)),
      mm(x.deep),
      some(x.t),
      x.t ? leanCell(x) : '',
      some(x.depth),
      gapCell(x.gap),
      ...x.at.map((v, k) => Number((v + shift[k]!).toFixed(3))),
      ...(shifted ? [by(x.ask), by(x.part)] : []),
      ...(sized ? [x.odd.map(({ k }) => text(ODDS[k])).join(' · '), text(SHAPES[x.said?.shape ?? 0]!), ...(['dia', 'w', 'h', 'deep'] as const).map((k) => some(x.said?.[k] || 0))] : []),
    ]),
  ];
}
