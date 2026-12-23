/**
 * 관통 자리 찾기(47차): 곧은 관·덕트가 벽·바닥 같은 부재의 넓은 두 면을 다 지나는 자리를 모아, 구멍(슬리브·개구부)을 낼 자리의 크기와 위치를 적는다.
 * 하나씩의 셈은 passgeom.ts, 화면은 passview.ts. 견줄 파일·관계·형상 쥐기는 간섭 찾기(clash.ts)와 함께 쓴다.
 *
 * - 지나는 쪽은 설비(IfcDistributionElement)이고 부재는 벽·슬래브·보·기둥·기초·지붕과 그 부품(TIE.CAST)이다. 클래스를 직접 고르면 그 밖의 것도 본다(판이나 프록시로 적은 벽·관)
 * - 켜마다 부품으로 나뉜 벽은 그 전체를 한 부재로 본다: 켜마다 한 줄이 아니라 두께를 합친 한 줄이다
 * - 부재마다 관의 상자가 닿은 것만 본다(상자 나무): n·log n + 닿은 짝의 수
 * - 한 벽을 나란히 지나는 관들은 묶지 않는다: 하나로 뚫을지 저마다 뚫을지는 사람이 정한다
 */
import type { ExpressId, TieData } from '../contracts';
import { TIE, TREE_SPATIAL } from '../contracts';
import { fits, guidsOf, inTurns, LEAST, named, partsOf, picked, Shapes, type ClashFile, type ClassPick, type FilePick, type Members, type Part } from './clash';
import { BoxTree, type Shape } from './clashgeom';
import { passesOf, WIDEST, type Doubt, type End, type Miss, type Pass, type State } from './passgeom';

export interface PassAsk {
  files: FilePick;
  classes: readonly [ClassPick, ClassPick];
}
/** 가까운 격자 축과 그 거리(m) */
export interface Near {
  tag: string;
  far: number;
}
export interface PassRow extends Pass {
  /** 관과 부재의 번호. 속에서 이어진 두 관이면 다른 관도 */
  run: number;
  part: number;
  also: number;
  /** 층(없으면 null)과 그 바닥에서 가운데까지의 높이(m) */
  floor: { name: string; z: number } | null;
  up: number;
  axes: Near[];
}
export interface PassResult extends Members {
  ask: PassAsk;
  /** 형상이 달린 요소들(켜로 나뉜 벽이면 켜들) */
  own(e: number): readonly ExpressId[];
  /** 층의 차례, 그 안에서 부재의 차례 */
  list: PassRow[];
  /** 겹쳤지만 지나지 않은 짝의 수(까닭마다) */
  missed: Record<Miss, number>;
  runs: number;
  parts: number;
  failed: number;
  blind: string[];
  unmade: number;
  cut: boolean;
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
}

const OTHER = TIE.REBAR | TIE.BOLT | TIE.GROUND | TIE.SKIP;
/** 고른 두 쪽 가운데 어느 쪽에 드는지(비트). 클래스를 직접 고른 것은 뜻이 다른 것만 아니면 받는다 */
const sideOf = (classes: PassAsk['classes'], kind: number, cls: string, own: number, not: number): number =>
  classes.reduce((bits, pick, i) => (fits(pick, kind, cls) && (kind & own || (pick === cls && !(kind & (not | OTHER)))) ? bits | (1 << i) : bits), 0);

export function* findPasses(files: readonly ClashFile[], parts: readonly Part[][], tied: readonly (TieData | null)[], kinds: readonly ReadonlyMap<ExpressId, number>[], ask: PassAsk, progress: (f: number) => void): Generator<void, PassResult> {
  const wanted = (f: number): boolean => typeof ask.files === 'string' || ask.files.includes(files[f]!.k);
  const items: Item[] = [];
  const places = files.map(siteOf);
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
      if (k & TIE.SKIP) continue;
      const top = k & TIE.CAST ? whole(p.id) : p.id;
      const run = sideOf(ask.classes, k, cls(p.id), TIE.MEP, TIE.CAST);
      let part = sideOf(ask.classes, kind(top), cls(top), TIE.CAST, TIE.MEP);
      let id = top;
      // 부품의 클래스를 직접 골랐으면 부품마다 본다
      if (!part && top !== p.id) part = sideOf(ask.classes, k, cls((id = p.id)), TIE.CAST, TIE.MEP);
      if (!run && !part) continue;
      const had = part ? groups.get(id) : undefined;
      if (had) {
        had.ids.push(p.id);
        for (const m of p.meshes) had.meshes.push(m);
        for (let q = 0; q < 3; q++) {
          had.box[q] = Math.min(had.box[q]!, p.box[q]!);
          had.box[q + 3] = Math.max(had.box[q + 3]!, p.box[q + 3]!);
        }
        continue;
      }
      const it: Item = { f, id, ids: [p.id], meshes: [...p.meshes], box: Float64Array.from(p.box), run, part };
      items.push(it);
      if (part) groups.set(id, it);
    }
  }

  const n = items.length;
  const shapes = new Shapes((e) => items[e]!.meshes);
  /** 파일마다 개구부가 뚫린 요소 */
  const holed = tied.map((t) => new Set(t?.holed));
  function* grown(list: readonly number[]): Generator<void, BoxTree> {
    const B = new Float64Array(list.length * 6);
    list.forEach((e, i) => B.set(items[e]!.box, i * 6));
    return yield* BoxTree.grow(list.length, B);
  }
  const all = items.map((_, i) => i);
  const [runs, members] = [all.filter((e) => items[e]!.run), all.filter((e) => items[e]!.part)];
  const [runTree, partTree] = [yield* grown(runs), yield* grown(members)];
  const list: PassRow[] = [];
  const missed: Record<Miss, number> = { end: 0, along: 0, edge: 0 };
  /** 부재마다 한쪽으로 들어와 속에서 끝난 관들. counted는 겹쳐서 수에 든 것 */
  const ends = new Map<number, { e: number; end: End; counted: boolean }[]>();
  const row = (run: number, part: number, also: number, p: Pass): void => {
    const f = items[part]!.f;
    const pick = <T>(of: (x: Site) => readonly T[]): { from: number; list: readonly T[] } => {
      const from = [f, ...places.keys()].find((i) => of(places[i]!).length);
      return { from: from ?? -1, list: from === undefined ? [] : of(places[from]!) };
    };
    const floors = pick((x) => x.floors);
    const { floor, up } = levelOf(floors.list, floors.from === f ? files[f]!.tree : null, items[part]!.id, p.at[2]);
    list.push({ ...p, run, part, also, floor, up, axes: nearAxes(pick((x) => x.axes).list, p.at) });
  };
  for (const [i, at] of runTree.order.entries()) {
    progress(i / runs.length);
    yield;
    const r = runs[at]!;
    const a = items[r]!;
    for (const m of partTree.hits(a.box.map((v, k) => (k < 3 ? v - LEAST : v + LEAST)))) {
      const e = members[m]!;
      const b = items[e]!;
      // 고른 두 쪽이 서로 엇갈려야 한 짝이다
      if (e === r || !((a.run & 1 && b.part & 2) || (a.run & 2 && b.part & 1)) || !picked(ask.files, files[a.f]!.k, files[b.f]!.k)) continue;
      yield;
      const s = yield* shapes.of(r);
      const t: Shape | null = s && (yield* shapes.of(e));
      if (!s || !t) continue;
      const got = yield* passesOf(s, t, [b.id, ...b.ids].some((id) => holed[b.f]!.has(id)));
      for (const p of got.list) row(r, e, -1, p);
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
      row(x.e, e, y.e, pass);
      for (const z of [x, y]) if (z.counted) missed.end--;
    }
  }
  progress(1);
  list.sort((x, y) => (x.floor?.z ?? -Infinity) - (y.floor?.z ?? -Infinity) || x.part - y.part || x.at[0] - y.at[0] || x.at[1] - y.at[1] || x.at[2] - y.at[2]);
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
    missed,
    runs: runs.length,
    parts: members.length,
    failed: shapes.failed.size,
    blind: files.filter((_, i) => wanted(i) && !tied[i]).map((f) => f.name),
    unmade: files.reduce((s, f, i) => s + (wanted(i) ? f.failed : 0), 0),
    cut: files.some((f, i) => wanted(i) && !!f.cut),
  };
}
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
  const list = axes.flatMap(({ tag, points: q }) => {
    if (!tag.trim() || q.length < 6) return [];
    let best = { d: Infinity, far: 0, dir: [1, 0] as [number, number] };
    for (let i = 0; i + 5 < q.length; i += 3) {
      const [x, y] = [q[i + 3]! - q[i]!, q[i + 4]! - q[i + 1]!];
      const l = Math.hypot(x, y);
      if (!l) continue;
      const [a, b] = [p[0]! - q[i]!, p[1]! - q[i + 1]!];
      const f = Math.min(1, Math.max(0, (a * x + b * y) / (l * l)));
      const d = Math.hypot(a - x * f, b - y * f);
      if (d < best.d) best = { d, far: q.length === 6 ? Math.abs(a * y - b * x) / l : d, dir: [x / l, y / l] };
    }
    return Number.isFinite(best.d) ? [{ tag, ...best }] : [];
  });
  list.sort((a, b) => a.d - b.d);
  const [one] = list;
  const two = one && list.find((x) => Math.abs(x.dir[0] * one.dir[1] - x.dir[1] * one.dir[0]) > 0.5);
  return [one, two].flatMap((x) => (x ? [{ tag: x.tag, far: x.far }] : []));
}

/** 관계를 묻고, 화면을 쉬게 하며 끝까지 찾는다. 멈추면 null */
export async function runPasses(files: readonly ClashFile[], ask: PassAsk, progress: (f: number) => void, stopped: () => boolean): Promise<PassResult | null> {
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
  let f = 0;
  return inTurns(findPasses(files, parts, tied, kinds, ask, (v) => (f = v)), () => progress(f), stopped);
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
};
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
/** 저장할 표. shift는 첫 모형의 원점 — 자리는 모형 좌표(m). 옮겨 견준 파일이 있으면 옮긴 만큼을 뒤에 더한다 */
export async function passSheet(r: PassResult, list: readonly PassRow[], spare: number, shift: readonly number[], text: (ko: string) => string): Promise<(string | number)[][]> {
  const guids = await guidsOf(r, list.flatMap((x) => [x.part, x.run, ...(x.also < 0 ? [] : [x.also])]));
  const whom = (e: number): string[] => {
    const x = named(r, e);
    return [r.files[x.file]!.name, x.cls, x.name, guids.get(e) ?? ''];
  };
  const shifted = r.files.some((f) => f.moved);
  const by = (e: number): string => text(r.files[r.file[e]!]!.moved ?? '');
  const some = (v: number, on: unknown = v): number | string => (on ? mm(v) : '');
  return [
    [...HEAD, ...(shifted ? ['부재 파일을 옮긴 만큼', '설비 파일을 옮긴 만큼'] : [])].map(text),
    ...list.map((x) => {
      const need = needed(x, spare);
      // 두께를 모르면(굽은 벽) 크기는 관에 수직인 단면의 것이라, 구멍의 크기는 적지 않는다
      const known = !!x.t;
      const [one, two] = [whom(x.run), x.also < 0 ? null : whom(x.also)];
      return [
        text(tight(x, spare) ? '여유 모자람' : STATES[x.state]),
        x.doubt ? text(DOUBTS[x.doubt]) : '',
        x.floor?.name ?? '',
        some(x.up, x.floor),
        ...[0, 1].flatMap((i) => [x.axes[i]?.tag ?? '', some(x.axes[i]?.far ?? 0, x.axes[i])]),
        ...whom(x.part),
        ...one.map((v, i) => (two && two[i] !== v ? `${v} + ${two[i]}` : v)),
        some(x.dia),
        mm(x.w),
        mm(x.h),
        Number(x.turn.toFixed(1)),
        some(x.t),
        Number.isFinite(x.angle) ? Number(x.angle.toFixed(1)) : '',
        some(x.depth),
        x.gap === null ? '' : x.gap === Infinity ? `> ${WIDEST * 1000}` : mm(x.gap),
        mm(spare),
        some(need.dia, known && need.dia),
        some(need.w, known),
        some(need.h, known),
        ...x.at.map((v, k) => Number((v + shift[k]!).toFixed(3))),
        ...(shifted ? [by(x.part), by(x.run)] : []),
      ];
    }),
  ];
}
