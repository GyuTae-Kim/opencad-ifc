/**
 * 겹친 파일도 도면에(77차, 순수 — DOM 없음): 처음 연 파일의 층 평면과 단면에 함께 자를 겹친 파일들. 앱은 도면을 저장할 때만 받는다(cutjobs.ts).
 *
 * - 겹친 파일들을 처음 연 파일의 장면에 더해 한 건물처럼 자른다: 가려진 선 지우기, 바깥벽의 치수, 방 글자의 자리가 모두 파일을 넘어서 된다.
 *   형상의 점은 옮겨 담지 않는다. 화면에 놓은 그물(원점과 행렬만 그 자리의 것)을 그대로 쓴다
 * - 어느 파일의 것인지는 번호가 말한다(plancut.ts drawnId). 문 · 방 · 켜는 그 파일의 워커에 묻고, 답의 방향과 자리를 맞춘 자리로 돌린다
 * - 무엇을 자르는지: 화면에서 보이는 파일의, 화면에서 보이는 것이다. 층은 3D의 층 평면과 같은 짝(절대 높이로 0.5 m 안 — align.ts sameLevel)이고, 켜지 않은 층도 그 층을 켰을 때와 같다.
 *   아주 멀리 떨어진 파일은 넣지 않고 말한다(전체 보기의 범위에 넣지 않는 것과 같은 판정)
 * - 위쪽의 보와 지붕은 짝인 층이 든 건물에서 찾는다. 짝인 층이 없으면 건물이 하나뿐인 파일에서만 찾는다(어느 동의 위인지 알 수 없다)
 * - 층의 이름과 높이는 처음 연 파일의 층만 적고, 겹친 파일의 요소는 짝인 층에 든 것으로 친다(floorsWith)
 * - 결정(2026-12-25): 격자는 파일마다 겹쳐 그리지 않는다. 이름이 같고 1 cm 안에서 같은 줄에 놓인 축은 앞 파일의 것 하나만 두고, 그런 축이 있는 격자에서 나머지 축은 앞 파일의 격자에 이어
 *   축 사이의 치수를 한 줄로 놓는다(joinGrids). 같은 축이 없으면 따로 둔다. 처음 연 파일에 격자가 있는데 이 도면에 나오지 않으면(숨겼거나 격리 밖) 겹친 파일의 격자도 목록에서 켠 것만 그린다
 * - 일의 양: 요소의 수, 겹친 격자의 축 × 앞 파일들의 축
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { TREE_SPACE, type DeckList, type DrawnLayers, type ExpressId, type FrameList, type GridLines, type Joinery, type JoineryList, type LapSolid, type LayerFold, type LayerPlanes, type ModelIndexData, type PlanSymbols, type RoomList, type ServiceList, type ShapeQuantity, type StairFact, type WallList, type WallShape, type Weights } from '../contracts';
import { into, sameLevel, seated, seatedBox, type Box, type Frame } from './align';
import type { ClashFile } from './clash';
import type { ModelClient, Watch } from './client';
import { gridsOn } from './gridlayer';
import { floorsOf, type Floors } from './levelmarks';
import { drawnId, fileOf, ownId, type SceneMesh } from './plancut';
import type { TreeModel } from './tree';

type Storey = ModelIndexData['storeys'][number];

/** 겹친 파일 하나를 도면을 만들기 시작한 때의 것으로(overlay.ts drafts). 만드는 동안 자리를 옮겨도 도면은 이때의 것이다 */
export interface Draft {
  name: string;
  tree: TreeModel;
  client: Pick<ModelClient, 'planSymbols' | 'layers' | 'joinery' | 'rooms' | 'walls' | 'frames' | 'decks' | 'stairs' | 'services' | 'densities' | 'weights' | 'measure' | 'solids' | 'query'>;
  index: Pick<ModelIndexData, 'storeys' | 'grids'>;
  /** 파일에 적힌 자리의 그물과 상자(실까지)와, 거기서 지금 자리로 */
  raw: { meshes: readonly Mesh3d[]; boxes: ReadonlyMap<ExpressId, { meshes: readonly string[]; box: ArrayLike<number> }>; rough?: ReadonlySet<ExpressId> };
  at: Frame;
  /** 보기에서 올린 높이(m) */
  rise: number;
  /** 화면에 놓은 그물과 상자 */
  meshes: readonly Mesh3d[];
  parts: ReadonlyMap<ExpressId, { meshes: readonly string[]; box: Box }>;
  /** 목록에서 실과 격자를 켰는지 */
  rooms: boolean;
  grids: boolean;
  /** 그 사이 목록에서 뺐는지(워커가 없다) */
  gone: () => boolean;
}
/** 부른 때의 겹친 파일들과, 화면에서 보는 층(고르지 않았으면 null), X-ray로 처음 연 파일의 일부만 남겼는지, 멀어서 뺀 파일의 이름들 */
export interface Drafts {
  files: readonly Draft[];
  far: readonly string[];
  storey: Storey | null;
  xray: boolean;
}

/** 도면 하나에서 겹친 파일 하나의 요소: floor는 짝인 층에 든 것(null이면 층을 고르지 않아 모두), above는 그 건물의 것, paired는 짝인 층들 */
interface Scope {
  floor: ReadonlySet<ExpressId> | null;
  above: ReadonlySet<ExpressId>;
  paired: readonly Storey[];
}

export class DrawFiles {
  private readonly scopes = new Map<string, Scope>();
  private made?: ReturnType<DrawFiles['build']>;
  constructor(
    private readonly first: Pick<ModelIndexData, 'storeys' | 'grids'>,
    private readonly now: Drafts,
  ) {}

  /** 화면에서 보는 층과 상관없이 모든 층의 것을 그릴 것(85차 입면도) */
  whole(): DrawFiles {
    return new DrawFiles(this.first, { ...this.now, storey: null, xray: false });
  }
  get names(): string[] {
    return this.now.files.map((f) => f.name);
  }
  get far(): readonly string[] {
    return this.now.far;
  }
  /** 겹친 파일에서 형상을 끝까지 만들지 못한 요소들(131차) */
  get rough(): ExpressId[] {
    return this.now.files.flatMap((f, i) => [...(f.raw.rough ?? [])].map((id) => drawnId(i + 1, id)));
  }
  /** 만드는 동안 목록에서 뺀 파일이 있는지 */
  get gone(): boolean {
    return this.now.files.some((f) => f.gone());
  }
  /** 처음 연 파일에 높이가 같은 층이 없어 어느 층 평면에도 나오지 않는 층의 수 */
  get lone(): number {
    const floors = this.first.storeys.map((s) => s.elevation);
    return this.now.files.reduce((n, f) => n + f.index.storeys.filter((s) => !floors.some((z) => sameLevel(floors, z, s.elevation + f.rise))).length, 0);
  }
  private file(drawn: ExpressId): Draft {
    return this.now.files[fileOf(drawn) - 1]!;
  }

  /** 처음 연 파일의 장면에 겹친 파일들을 더한 것. 실은 화면에서 켜지 않았어도 글자를 놓으려고 함께 담는다 */
  scene(own: { products: ReadonlyMap<ExpressId, { meshes: readonly string[]; bbox: ArrayLike<number> }>; meshes: readonly SceneMesh[] }): ReturnType<DrawFiles['build']> {
    return (this.made ??= this.build(own));
  }
  private build(own: Parameters<DrawFiles['scene']>[0]) {
    const products = new Map(own.products);
    const meshes: SceneMesh[] = [...own.meshes];
    this.now.files.forEach((f, i) => {
      for (const m of f.meshes) meshes.push(m);
      const unseen = new Set([...f.raw.boxes].flatMap(([id, b]) => (f.parts.has(id) ? [] : b.meshes)));
      const more = new Map(f.raw.meshes.filter((m) => unseen.has(m.id)).map((m) => [m.id, { ...m, ...seated(m, f.at) }]));
      for (const m of more.values()) meshes.push(m);
      for (const [id, { meshes: ids, box }] of f.raw.boxes) {
        const part = f.parts.get(id);
        products.set(drawnId(i + 1, id), { meshes: ids, bbox: part?.box ?? seatedBox(box, f.at, () => ids.flatMap((m) => more.get(m) ?? [])) });
      }
    });
    return { products, meshes, files: this.names };
  }

  /** 층 s(없으면 화면에서 보는 대로)에서 이 파일의 무엇을 그릴지 */
  private scope(drawn: ExpressId, s?: Storey): Scope {
    const at = s ?? this.now.storey;
    const key = `${fileOf(drawn)} ${at?.id}`;
    let out = this.scopes.get(key);
    if (!out) this.scopes.set(key, (out = this.look(this.file(drawn), at)));
    return out;
  }
  private look({ tree, index, rise }: Draft, s: Storey | null): Scope {
    if (!s) return { floor: null, above: new Set(), paired: [] };
    const floors = this.first.storeys.map((x) => x.elevation);
    const paired = index.storeys.filter((x) => sameLevel(floors, s.elevation, x.elevation + rise));
    const { parent } = tree.t;
    const hall = (n: number): number => {
      while (parent[n]! >= 0 && tree.className(n) !== 'IfcBuilding') n = parent[n]!;
      return n;
    };
    const halls = new Set((paired.length ? paired : index.storeys).map((x) => hall(x.node)));
    return {
      floor: new Set(paired.flatMap((x) => tree.subtreeIds(x.node))),
      above: new Set(paired.length || halls.size === 1 ? [...halls].flatMap((n) => tree.subtreeIds(n)) : []),
      paired,
    };
  }

  className(drawn: ExpressId): string {
    const { tree } = this.file(drawn);
    const n = tree.nodeOf(ownId(drawn));
    return n >= 0 ? tree.className(n) : '';
  }
  private space(drawn: ExpressId): boolean {
    return !!(this.file(drawn).tree.flagsOf(ownId(drawn)) & TREE_SPACE);
  }
  /** 이 도면에 그릴 요소인지. 화면에서처럼 X-ray로 일부만 남기면 고른 층에 든 것만 그린다. 실은 목록에서 켠 파일의 것만(rooms면 글자를 넣을 실이라 켜지 않아도) */
  drawn(drawn: ExpressId, s?: Storey, rooms = false): boolean {
    const { floor } = this.scope(drawn, s);
    return (floor ? floor.has(ownId(drawn)) : !this.now.xray) && (rooms || this.file(drawn).rooms || !this.space(drawn));
  }
  /** 다른 층에 든 것 가운데 절단 높이 위에서 보와 지붕을 찾을 요소인지 */
  above(drawn: ExpressId, s?: Storey): boolean {
    const { floor, above } = this.scope(drawn, s);
    return above.has(ownId(drawn)) && !floor?.has(ownId(drawn)) && !this.space(drawn);
  }

  /** 요소가 든 그 파일의 층의 높이(처음 연 파일의 모형 좌표 — 79차). 층에 들지 않았으면 없다 */
  floorOf(drawn: ExpressId): number | undefined {
    return this.storeyOf(drawn)?.elevation;
  }
  /** 요소가 든 그 파일의 층(높이는 처음 연 파일의 모형 좌표) */
  storeyOf(drawn: ExpressId): Storey | undefined {
    const { tree, index, rise } = this.file(drawn);
    const [at] = floorsOf(index.storeys, tree).of(ownId(drawn));
    const s = at === undefined ? undefined : index.storeys.find((x) => x.id === at);
    return s && { ...s, elevation: s.elevation + rise };
  }
  /** 요소와 그 부품들의 도면 번호(80차) */
  partsOf(drawn: ExpressId): ExpressId[] {
    const { tree } = this.file(drawn);
    const n = tree.nodeOf(ownId(drawn));
    return n >= 0 ? tree.subtreeIds(n).map((id) => drawnId(fileOf(drawn), id)) : [drawn];
  }
  /** 요소가 문이나 창(그 부품까지)이면 그 문이나 창의 도면 번호(84차) */
  gateOf(drawn: ExpressId): ExpressId | undefined {
    const id = gateOf(this.file(drawn).tree, ownId(drawn));
    return id === undefined ? undefined : drawnId(fileOf(drawn), id);
  }
  /** 파일마다의 문과 창(80차 — 맞춘 자리로. 번호는 그 파일의 것). 워커가 멈춘 파일은 null */
  joinery(): Promise<(JoineryList | null)[]> {
    return Promise.all(this.now.files.map(async ({ client, at }) => {
      const got = await client.joinery().catch(() => null);
      return got && { ...got, items: got.items.map((i) => seatJoinery(i, at)) };
    }));
  }

  /** 파일마다의 방(82차 — 맞춘 자리로. 번호는 그 파일의 것). 워커가 멈춘 파일은 null */
  rooms(): Promise<(RoomList | null)[]> {
    return Promise.all(this.now.files.map(async ({ client, at }) => {
      const got = await client.rooms().catch(() => null);
      return got && { ...got, holes: got.holes.map((h) => ({ ...h, points: threes(h.points, (p) => into(at, p)) })) };
    }));
  }

  /** 파일마다의 벽(83차 — 맞춘 자리로. 번호는 그 파일의 것). 워커가 멈춘 파일은 null */
  walls(watch: Watch): Promise<(WallList | null)[]> {
    return Promise.all(this.now.files.map(async ({ client, at }) => {
      const got = await client.walls(watch).catch(() => null);
      return got && { ...got, walls: got.walls.map((w) => ({ ...w, shape: seatWall(w.shape, at) })) };
    }));
  }

  /** 파일마다의 기둥과 보(86차 — 맞춘 자리로. 번호는 그 파일의 것). 워커가 멈춘 파일은 null */
  frames(watch: Watch): Promise<(FrameList | null)[]> {
    return Promise.all(this.now.files.map(async ({ client, at }) => {
      const got = await client.frames(watch).catch(() => null);
      return got && { ...got, frames: got.frames.map((f) => ({ ...f, shape: seatSolids(f.shape, at) })) };
    }));
  }
  /** 파일마다의 바닥과 지붕과 천장(88차 — 맞춘 자리로) */
  decks(watch: Watch): Promise<(DeckList | null)[]> {
    return Promise.all(this.now.files.map(async ({ client, at }) => {
      const got = await client.decks(watch).catch(() => null);
      return got && { ...got, decks: got.decks.map((d) => ({ ...d, shape: seatSolids(d.shape, at) })) };
    }));
  }

  /** 파일마다의 계단과 경사로에 적힌 것(92차. 번호는 그 파일의 것). 워커가 멈춘 파일은 null */
  stairs(): Promise<(StairFact[] | null)[]> {
    return Promise.all(this.now.files.map(({ client }) => client.stairs().catch(() => null)));
  }

  /** 파일마다의 설비(94차 — 관의 두 끝은 맞춘 자리로. 번호는 그 파일의 것). 워커가 멈춘 파일은 null */
  services(watch: Watch): Promise<(ServiceList | null)[]> {
    return Promise.all(this.now.files.map(async ({ client, at }) => {
      const got = await client.services(watch).catch(() => null);
      const seat = (p: readonly number[]): [number, number, number] => into(at, p) as [number, number, number];
      return got && { ...got, services: got.services.map((s) => ({ ...s, ...(s.flows ? { flows: s.flows.map((x) => (x.at ? { ...x, at: seat(x.at) } : x)) } : {}), ...(s.shape?.ends ? { shape: { ...s.shape, ends: [seat(s.shape.ends[0]), seat(s.shape.ends[1])] as [[number, number, number], [number, number, number]] } } : {}) })) };
    }));
  }

  /** 파일마다 맞춘 자리로 옮기는 틀(121차 — 틀의 축을 돌릴 때) */
  get turns(): Frame[] {
    return this.now.files.map((f) => f.at);
  }

  /** 관통 자리를 찾을 파일들(100차 구멍 도면): 맞춘 자리의 그물과, 맞춘 자리의 층과 격자. shift는 처음 연 파일의 것 */
  piercing(shift: readonly number[]): ClashFile[] {
    return this.now.files.map((f, i): ClashFile => ({
      k: i + 1,
      name: f.name,
      client: f.client as ModelClient,
      tree: f.tree,
      meshes: f.meshes,
      box: (id) => f.parts.get(id)?.box,
      failed: 0,
      place: () => ({ index: { shift: [...shift], storeys: f.index.storeys.map((s) => ({ ...s, elevation: s.elevation + f.rise })), grids: (f.index.grids ?? []).map((g) => ({ ...g, axes: g.axes.map((a) => ({ ...a, points: threes(a.points, (p) => into(f.at, p)) })) })) } as Pick<ModelIndexData, 'storeys' | 'grids' | 'shift'> }),
    }));
  }
  /** 파일마다의 모든 요소의 도면 번호와, 재질의 밀도(93차 물량 내역서). 워커가 멈춘 파일은 null */
  elements(): ExpressId[] {
    return this.now.files.flatMap(({ tree }, i) => Array.from(tree.t.ids, (id) => drawnId(i + 1, id)));
  }
  densities(): Promise<({ name: string; density: number }[] | null)[]> {
    return Promise.all(this.now.files.map(({ client }) => client.densities().catch(() => null)));
  }
  /** 겹친 파일마다 적힌 무게(99차). 요소의 번호는 겹친 파일의 것이다 */
  weights(): Promise<(Weights | null)[]> {
    return Promise.all(this.now.files.map(({ client }, i) => client.weights().then((w) => ({ ...w, list: w.list.map((x) => ({ ...x, id: drawnId(i + 1, x.id) })), made: w.made.map((id) => drawnId(i + 1, id)) }), () => null)));
  }
  /** 그 파일의 요소들의 수량과 형상(93차 — 맞춘 자리로). 멈췄으면 버린다 */
  measure(ids: Uint32Array, file: number, watch: Watch): Promise<ShapeQuantity[]> {
    return this.now.files[file - 1]!.client.measure(ids, watch);
  }
  /** 그 파일의 요소들의 GlobalId(103차) */
  guids(ids: Uint32Array, file: number): Promise<string[]> {
    return this.now.files[file - 1]!.client.query<string[]>({ q: 'guids', ids });
  }
  async solids(ids: Uint32Array, file: number, watch: Watch): Promise<LapSolid[]> {
    const { client, at } = this.now.files[file - 1]!;
    return (await client.solids(ids, watch)).map((s) => seatSolids(s, at));
  }

  /** 덧그림 자료를 그 파일의 워커에. 멈췄으면 null */
  async symbols(ids: Uint32Array, file: number): Promise<PlanSymbols | null> {
    const { client, at } = this.now.files[file - 1]!;
    const got = await client.planSymbols(ids).catch(() => null);
    const turn = ([x, y]: readonly [number, number]): [number, number] => [at.c * x - at.s * y, at.s * x + at.c * y];
    if (!got) return got;
    return { ...got, ...(at.s || at.c !== 1 ? { doors: got.doors.map((d) => ({ ...d, x: turn(d.x), y: turn(d.y) })) } : {}), ...(got.holes ? { holes: got.holes.map((h) => ({ ...h, points: threes(h.points, (p) => into(at, p)) })) } : {}) };
  }
  /** 켜의 자리를 그 파일의 워커에. 멈췄으면 자리를 모르는 것으로 */
  async layers(ids: Uint32Array, file: number, watch: Watch): Promise<(DrawnLayers | null)[]> {
    const { client, at } = this.now.files[file - 1]!;
    const got = await client.layers(ids, watch).catch((e: unknown) => (watch.stopped?.() ? Promise.reject(e) : Array.from(ids, (): DrawnLayers => ({ parts: [], why: '' }))));
    return got.map((l) => l && seatLayers(l, at));
  }

  /**
   * 이 도면에 그릴 격자: 처음 연 파일의 것(own)에 겹친 파일들의 것을 잇는다. plan이면 층 평면이라 격자를 한 층에만 적은 파일도 가까운 층의 것을 쓴다(gridlayer.ts gridsOn)
   */
  grids(own: readonly GridLines[] | undefined, plan: boolean, s?: Storey): GridLines[] {
    const quiet = !!this.first.grids?.length && !own?.length;
    let out = [...(own ?? [])];
    this.now.files.forEach((f, i) => {
      const all = f.index.grids ?? [];
      if (!all.length || (quiet && !f.grids)) return;
      const at = s ?? this.now.storey;
      const { floor, paired } = this.scope(drawnId(i + 1, 0), s);
      let list = !floor ? (this.now.xray ? [] : all) : all.filter((g) => floor.has(g.id));
      if (plan && at) list = gridsOn(all, f.index.storeys, paired[0] ?? { node: -2, elevation: at.elevation - f.rise }, f.tree);
      out = joinGrids(out, list.map((g) => ({ id: drawnId(i + 1, g.id), axes: g.axes.map(({ tag, points }) => ({ tag, points: points.flatMap((_, k) => (k % 3 ? [] : into(f.at, points.slice(k, k + 3)))) })) })));
    });
    return out;
  }

  /** 단면의 층 높이에 쓸, 요소가 든 층: 겹친 파일의 요소는 처음 연 파일에서 짝인 층에 든 것으로 친다. 짝이 없는 층의 요소는 어느 층에도 들지 않는다 */
  floorsWith(own: Floors): Floors {
    const zs = this.first.storeys.map((s) => s.elevation);
    const all = this.now.files.map(({ index, tree, rise }) => ({
      floors: floorsOf(index.storeys, tree),
      to: new Map(index.storeys.map((x) => [x.id, this.first.storeys.filter((s) => sameLevel(zs, s.elevation, x.elevation + rise)).map((s) => s.id)])),
    }));
    return {
      ids: own.ids,
      of: (id) => {
        const f = all[fileOf(id) - 1];
        return f ? [...new Set(f.floors.of(ownId(id)).flatMap((x) => f.to.get(x)!))] : own.of(id);
      },
      housed: (id) => all[fileOf(id) - 1]?.floors.housed(ownId(id)) ?? own.housed(id),
    };
  }
}

/** 요소가 문이나 창이거나 그것을 이룬 부품이면 그 문이나 창(84차) */
export function gateOf(tree: TreeModel, id: ExpressId): ExpressId | undefined {
  let n = tree.nodeOf(id);
  while (n >= 0 && !/^Ifc(Door|Window)/.test(tree.className(n))) n = tree.t.parent[n]!;
  return n >= 0 ? tree.t.ids[n] : undefined;
}
/** 셋씩 옮긴 수들 */
const threes = (l: readonly number[], to: (p: number[]) => readonly number[]): number[] => l.flatMap((_, k) => (k % 3 ? [] : to(l.slice(k, k + 3))));
/** 문과 창의 축과 개구부를 맞춘 자리로(80차) */
export function seatJoinery(i: Joinery, f: Frame): Joinery {
  const three = threes;
  return { ...i, ...(i.axes ? { axes: three(i.axes, ([x, y, z]) => [f.c * x! - f.s * y!, f.s * x! + f.c * y!, z!]) } : {}), ...(i.opening ? { opening: three(i.opening, (p) => into(f, p)) } : {}), ...(i.rim ? { rim: three(i.rim, (p) => into(f, p)) } : {}) };
}

/** 입체마다의 삼각형을 돌린 것(돌리지 않았으면 그대로) */
const turned = (l: readonly Float64Array[], f: Frame): Float64Array[] => (f.s || f.c !== 1 ? l.map((P) => P.map((v, i) => (i % 3 === 0 ? f.c * v - f.s * P[i + 1]! : i % 3 === 1 ? f.s * P[i - 1]! + f.c * v : v))) : [...l]);
/** 벽의 형상과 두께의 방향을 맞춘 자리로(83차) */
export function seatWall(w: WallShape, f: Frame): WallShape {
  const turn = (v: readonly number[]): [number, number, number] => [f.c * v[0]! - f.s * v[1]!, f.s * v[0]! + f.c * v[1]!, v[2]!];
  const move = (p: readonly number[]): [number, number, number] => [...into(f, p)] as [number, number, number];
  return { ...w, solids: turned(w.solids, f), ...(w.whole ? { whole: turned(w.whole, f) } : {}), at: move(w.at), ...(w.n ? { n: turn(w.n) } : {}), ...(w.way ? { way: { ...w.way, p: move(w.way.p), d: turn(w.way.d) } } : {}) };
}

/** 기둥이나 보(86차), 바닥이나 지붕이나 천장(88차)의 형상을 맞춘 자리로. 위아래로는 돌리지 않으므로 단면과 넓이는 그대로다 */
export const seatSolids = <T extends { solids: Float64Array[]; at: [number, number, number] }>(s: T, f: Frame): T => ({ ...s, solids: turned(s.solids, f), at: [...into(f, s.at)] as [number, number, number] });

/** 켜의 자리(그 파일의 장면 좌표)를 맞춘 자리로 */
export function seatLayers(l: DrawnLayers, f: Frame): DrawnLayers {
  const turn = (v: readonly number[]): [number, number, number] => [f.c * v[0]! - f.s * v[1]!, f.s * v[0]! + f.c * v[1]!, v[2]!];
  const along = (v: readonly number[]): number => v[0]! * f.at[0] + v[1]! * f.at[1] + v[2]! * f.at[2];
  const cuts = (c: LayerPlanes | LayerFold): LayerPlanes | LayerFold => {
    if (!('rows' in c)) {
      const n = turn(c.n);
      return { n, at: c.at.map((v) => v + along(n)) };
    }
    const [x, y] = [turn(c.x), turn(c.y)];
    const by = [along(x), along(y)];
    return { x, y, rows: c.rows.map((r) => r.map((v, i) => v + by[i % 2]!)) };
  };
  return {
    ...l,
    ...(l.cuts ? { cuts: cuts(l.cuts) } : {}),
    ...(l.solids ? { solids: turned(l.solids, f), at: into(f, l.at!) } : {}),
  };
}

/** 두 축을 한 줄로 보는 거리(m — 스스로 정한 값): 단위와 자릿수가 다른 두 파일의 반올림보다 넉넉하고, 따로 그을 축 사이보다는 훨씬 짧다 */
const AXIS_SLACK = 0.01;
type Axis = GridLines['axes'][number];

/** 이름이 같고 위에서 보아 같은 줄에 겹쳐 놓인 축인지: 한 축의 점이 모두 다른 축에 놓이거나, 곧은 두 축이 한 직선에서 겹친다 */
function sameAxis(a: Axis, b: Axis): boolean {
  if (a.tag.trim() !== b.tag.trim()) return false;
  const off = (x: number, y: number, p: readonly number[]): number => {
    let least = Infinity;
    for (let i = 0; i + 5 < p.length; i += 3) {
      const [dx, dy] = [p[i + 3]! - p[i]!, p[i + 4]! - p[i + 1]!];
      const t = Math.max(0, Math.min(1, ((x - p[i]!) * dx + (y - p[i + 1]!) * dy) / (dx * dx + dy * dy || 1)));
      least = Math.min(least, Math.hypot(x - p[i]! - dx * t, y - p[i + 1]! - dy * t));
    }
    return least;
  };
  const on = (p: readonly number[], q: readonly number[]): boolean => p.every((_, i) => i % 3 > 0 || off(p[i]!, p[i + 1]!, q) <= AXIS_SLACK);
  if (on(a.points, b.points) || on(b.points, a.points)) return true;
  // 끝이 서로 엇갈린 곧은 두 축
  if (a.points.length !== 6 || b.points.length !== 6) return false;
  const [[x0, y0, , x1, y1], q] = [a.points as [number, number, number, number, number], b.points];
  const l = Math.hypot(x1 - x0, y1 - y0);
  if (!(l > 0)) return false;
  const [u, v] = [(x1 - x0) / l, (y1 - y0) / l];
  const [s, t] = [0, 3].map((i) => (q[i]! - x0) * u + (q[i + 1]! - y0) * v) as [number, number];
  return [0, 3].every((i) => Math.abs((q[i + 1]! - y0) * u - (q[i]! - x0) * v) <= AXIS_SLACK) && Math.min(l, Math.max(s, t)) - Math.max(0, Math.min(s, t)) > AXIS_SLACK;
}

/** 앞 파일들의 격자(own)에 파일 하나의 격자들(more)을 잇는다(맨 위 주석) */
export function joinGrids(own: readonly GridLines[], more: readonly GridLines[]): GridLines[] {
  const out = own.map((g) => ({ id: g.id, axes: [...g.axes] }));
  for (const g of more) {
    // 같은 축이 가장 많은 앞 격자에
    const met = own.map((o) => g.axes.map((a) => o.axes.some((b) => sameAxis(a, b))));
    const count = met.map((l) => l.filter(Boolean).length);
    const most = count.reduce((m, n) => Math.max(m, n), 0);
    if (!most) out.push({ id: g.id, axes: [...g.axes] });
    else g.axes.forEach((a, i) => met.some((l) => l[i]) || out[count.indexOf(most)]!.axes.push({ ...a, of: g.id }));
  }
  return out;
}
