/**
 * 도면마다 무엇을 어떻게 자르는지(76차에 app.ts에서 옮김, 순수 — DOM 없음): 화면에 켜 둔 층 평면이나 단면 하나와, PDF 한 파일에 함께 넣을 수 있는 다른 층들. 앱은 도면을 저장할 때만 받는다.
 *
 * - 켜 둔 도면은 화면에서 보이는 요소다: 숨긴 것 · 숨긴 클래스(실 · 개구부) · 격리 밖의 것 · X-ray로 옅게 그린 것을 뺀다
 * - 켜지 않은 층은 층 목록에서 그 층의 「평면」을 켰을 때와 같은 요소다: 그 층에 든 것(위쪽의 보 · 지붕과 격자를 고르는 법까지). 화면의 상태는 읽기만 한다
 * - 결정(2026-12-25): 사용자가 따로 숨긴 요소는 켜지 않은 층에서도 뺀다(「평면」을 켜면 그 층의 숨김이 풀리는 것과 다르다). 숨긴 것이 말없이 도면에 나오는 것보다, 뺀 수를 알리는 것이 낫다
 * - 결정(2026-12-25): 고른 것이나 찾은 것만 보는 중(narrow)이면 켜지 않은 층도 그 안의 것만 그린다. 벽만 찾아 격리하고 모든 층을 저장하면 모든 쪽이 벽만이다
 * - 겹친 파일이 화면에 보이면 함께 자른다(77차 — drawfiles.ts). 숨기기와 격리는 처음 연 파일의 것이라, 겹친 파일은 고른 것만 보는 중에도 화면에서처럼 그 층의 것을 모두 그린다
 */
import type { ExpressId, GridLines, JoineryList, ModelIndexData } from '../contracts';
import type { ModelClient } from './client';
import { DrawFiles, gateOf, type Drafts } from './drawfiles';
import { hangsIn } from './ceiling';
import type { AreasFound } from './areajobs';
import type { BillFound } from './billjobs';
import type { PriceBook } from './billprices';
import type { DecksFound } from './deckjobs';
import type { StairsFound } from './stairjobs';
import type { Around, RoomsFound } from './roomjobs';
import type { WalksFound, WalkSite } from './walkjobs';
import type { WalkSet } from './walkbook';
import type { CheckSet } from './checkbook';
import type { ChecksFound } from './checkjobs';
import type { WayMarkSource } from './walkmarks';
import type { ServicesFound } from './servicejobs';
import type { FramesFound } from './framejobs';
import type { InteriorsFound } from './interiorjobs';
import type { HolesFound } from './holejobs';
import type { HoleSet } from './holebook';
import type { MoldSet } from './moldbook';
import type { MoldsFound } from './moldjobs';
import type { ThermSet } from './thermbook';
import type { ThermsFound } from './thermjobs';
import type { FallSet } from './fallbook';
import type { FallsFound, FallSite } from './falljobs';
import type { RoomDewSet } from './roomdewbook';
import type { RoomDewFound } from './roomdewjobs';
import type { SoundSet } from './soundbook';
import type { SoundFound, SoundSite } from './soundjobs';
import type { WheelSet } from './wheelbook';
import type { WheelsFound, WheelSite } from './wheeljobs';
import type { MoveSet } from './movebook';
import type { MovesFound, MoveSite } from './movejobs';
import type { FlowSet } from './flowbook';
import type { FlowsFound, FlowSite } from './flowjobs';
import type { LightSet } from './lightbook';
import type { LightSite, LightsFound } from './lightjobs';
import type { RainSet } from './rainbook';
import type { RainsFound } from './rainjobs';
import type { CeilingSet } from './ceilingbook';
import type { CeilingFound, CeilingSite } from './ceilingjobs';
import type { CourseSet } from './coursebook';
import type { CoursesFound, CourseSite } from './coursejobs';
import type { DewSet } from './dewbook';
import type { DrainSet } from './drainbook';
import type { DrainFit, DrainsFound } from './drainjobs';
import type { LowsFound } from './drainlow';
import type { SpaceSet } from './spacebook';
import type { SpaceSite, SpacesFound } from './spacejobs';
import type { FrontBook } from './spacepicks';
import type { HangSet } from './hangbook';
import type { HangSite, HangsFound } from './hangjobs';
import type { LiftSet } from './liftbook';
import type { LiftSite, LiftsFound } from './liftjobs';
import type { PourSet } from './pourbook';
import type { PourSite, PoursFound } from './pourjobs';
import type { ScafSet } from './scafbook';
import type { ScafSite, ScafsFound } from './scafjobs';
import type { DigSet } from './digbook';
import type { DigsFound, DigSite } from './digjobs';
import type { DriveSet } from './drivebook';
import type { DrivesFound, DriveSite } from './drivejobs';
import type { BaySet } from './baybook';
import type { BaysFound, BaySite } from './bayjobs';
import type { ReachSet } from './reachbook';
import type { ReachesFound, ReachSite } from './reachjobs';
import type { Surround } from './surround';
import type { DewsFound } from './dewjobs';
import type { LossSet } from './lossbook';
import type { LossFound, LossParts } from './lossjobs';
import type { FireSet } from './firebook';
import type { RoomGroups } from './areagroups';
import type { FireFound, FireSite } from './firejobs';
import type { Plan } from './planbook';
import { cutDxf, drawCut, floorsOf, pacer, planJob, storeyAbove, type Drawing, type DrawingCounts, type DxfJob, type Floors } from './dxf';
import { surveyJoinery, type Fitting, type JoineryFloor, type JoinerySurvey } from './joinery';
import type { MarkSource } from './joinerymarks';
import { drawnId, fileOf, ownId, planElements, type CutOptions } from './plancut';
import type { SceneBuilder } from './scene';
import { PLAN_CUT_HEIGHT, planCutZ } from './section';
import type { TreeModel } from './tree';
import type { Visibility } from './visibility';
import type { WallsFound } from './walljobs';
import type { WallMarkSource } from './wallruns';

export interface CutHost {
  index: ModelIndexData;
  tree: TreeModel;
  builder: SceneBuilder;
  vis: Visibility;
  client: Pick<ModelClient, 'planSymbols' | 'layers' | 'joinery' | 'rooms' | 'walls' | 'frames' | 'decks' | 'stairs' | 'services' | 'densities' | 'weights' | 'measure' | 'solids' | 'query'>;
  /** 함께 자를 겹친 파일들(77차 — 없으면 처음 연 파일만) */
  over?: DrawFiles;
}
/** 겹친 파일들(overlay.ts drafts). 보이는 것이 하나도 없으면 없는 것과 같다 */
export const filesOf = (index: ModelIndexData, now: Drafts | undefined): DrawFiles | undefined => (now && (now.files.length || now.far.length) ? new DrawFiles(index, now) : undefined);
/** 화면에 켜지 않은 층과 그 요소들, 지금 격리한 것 안에서만 볼지 */
interface Own {
  /** 없으면 모든 층(85차 입면도) */
  storey?: ModelIndexData['storeys'][number];
  ids: Pick<ReadonlySet<ExpressId>, 'has'>;
  narrow: boolean;
}

/** drawCut에 줄 것. own이 없으면 화면에서 보이는 대로 */
function waysOf(host: CutHost, job: DxfJob, layered: boolean, stopped: () => boolean, own?: Own) {
  const { index, tree, builder, vis, client, over: all } = host;
  const over = all?.names.length ? all : undefined;
  const s = own?.storey;
  /** 처음 연 파일의 것이면 a, 겹친 파일의 것이면 b */
  const either = (a: (id: ExpressId) => boolean, b: (id: ExpressId) => boolean) => (over ? (id: ExpressId): boolean => (fileOf(id) ? b(id) : a(id)) : a);
  const grids = over?.grids(job.cut.grids, !!job.symbols, s);
  const kept = (id: ExpressId): boolean => !vis.hidden.has(id) && !vis.classHidden(id);
  const mine = own && ((id: ExpressId): boolean => own.ids.has(id) && (!own.narrow || vis.isolated!.has(id)));
  const symbols = (ids: Uint32Array, file: number) => (file ? over!.symbols(ids, file) : client.planSymbols(ids).catch(() => null));
  const above = job.above;
  // 요소가 든 층의 바닥(장면 z — 79차). 겹친 파일의 것은 짝인 층의 것이고, 짝이 없으면 그 파일의 층의 것이다
  let floors: Floors | undefined;
  const floorOf = (id: ExpressId): number | undefined => {
    const [at] = (floors ??= floorsIn(host)).of(id);
    const z = at === undefined ? (fileOf(id) ? over!.floorOf(id) : undefined) : index.storeys.find((x) => x.id === at)!.elevation;
    return z === undefined || !Number.isFinite(z) ? undefined : z - (index.shift[2] ?? 0);
  };
  return [
    over ? over.scene(builder) : builder,
    either(mine ? (id) => mine(id) && kept(id) : (id) => vis.visible(id) && !vis.ghosted(id), (id) => over!.drawn(id, s)),
    (id: ExpressId) => {
      if (fileOf(id)) return over!.className(id);
      const n = tree.nodeOf(id);
      return n >= 0 ? tree.className(n) : '';
    },
    grids?.length ? { ...job.cut, grids } : job.cut,
    () => !stopped(),
    // 문 열림·위쪽 보·지붕(20차): 모델 워커가 멈췄으면(따로 알렸다) 그것만 빼고 저장한다
    job.symbols && symbols,
    above && { include: either((id) => above.ids.has(id) && (own ? !own.ids.has(id) && kept(id) : vis.outside(id)), (id) => over!.above(id, s)), top: above.top, floor: floorOf },
    // 방 글자(36차 — 37차부터 단면에도): 실 클래스는 기본으로 숨어 있으므로 클래스를 숨긴 것과 상관없이, 그 방을 따로 숨겼거나 격리 밖이면 뺀다
    either(mine ? (id) => mine(id) && !vis.hidden.has(id) : (id) => !vis.hidden.has(id) && !vis.ghosted(id) && (!vis.isolated || vis.isolated.has(id)), (id) => over!.drawn(id, s, true)),
    symbols,
    // 켜(71차): 형상을 재는 동안 문서를 바꾸면 그만둔다
    layered ? (ids: Uint32Array, file: number) => (file ? over!.layers(ids, file, { stopped }) : client.layers(ids, { stopped })).catch((e: unknown) => (stopped() ? null : Promise.reject(e))) : undefined,
  ] as const;
}

/** 요소가 든 건물의 마디(없으면 -1) */
export const hallsIn = (tree: TreeModel) => (id: ExpressId): number => {
  let n = tree.nodeOf(id);
  while (n >= 0 && tree.className(n) !== 'IfcBuilding') n = tree.t.parent[n]!;
  return n;
};
/** 요소가 어느 층에 들었는지(겹친 파일의 것까지) */
export const floorsIn = ({ index, tree, over }: CutHost): Floors => (over ? over.floorsWith(floorsOf(index.storeys, tree)) : floorsOf(index.storeys, tree));

/** 층의 이름. 비었거나 빈칸뿐이면(98차) 번호다: 이름 없는 층을 다른 파일의 이름 없는 층과 같은 층으로 보지 않는다 */
const nameOf = (s: { id: ExpressId; name: string }): string => (s.name.trim() ? s.name : `#${s.id}`);
/** 요소가 든 층: 건물이 여럿이면 이름 앞에 건물의 이름을 붙인다. 겹친 파일의 것은 높이가 같은 처음 연 파일의 층, 없으면 그 파일의 층 */
export function floorsBy(host: CutHost, over: DrawFiles | undefined): ((id: ExpressId) => JoineryFloor | null) & { all: JoineryFloor[] } {
  const { index, tree } = host;
  const floors = floorsIn(host);
  const houseOf = hallsIn(tree);
  const many = new Set(index.storeys.map((s) => houseOf(s.id))).size > 1;
  const known = new Map<ExpressId, JoineryFloor>(index.storeys.map((s) => {
    const house = many && houseOf(s.id) >= 0 ? tree.label(houseOf(s.id)) : '';
    return [s.id, { key: String(s.id), name: `${house && `${house} · `}${nameOf(s)}`, z: s.elevation - (index.shift[2] ?? 0), ...(house ? { house } : {}) }];
  }));
  const of = (id: ExpressId): JoineryFloor | null => {
    const at = floors.of(id)[0];
    if (at !== undefined) return known.get(at) ?? null;
    const s = fileOf(id) ? over!.storeyOf(id) : undefined;
    return s ? { key: `${fileOf(id)}:${s.id}`, name: nameOf(s), z: s.elevation - (index.shift[2] ?? 0) } : null;
  };
  return Object.assign(of, { all: [...known.values()] });
}

/** 층을 가리지 않고 그릴 수 있는 모든 것(85차 입면도): 숨긴 것과 숨긴 클래스를 빼고, narrow면 고른 것이나 찾은 것 안에서만. draw는 그 가운데 include인 것을 cut에서 본 도면을 만든다 */
export function drawWhole(host: CutHost, narrow: boolean) {
  const all: CutHost = { ...host, over: host.over?.whole() };
  const own: Own = { ids: { has: () => true }, narrow };
  const ways = (cut: CutOptions, stopped: () => boolean, layered = false) => waysOf(all, { cut, tail: '', empty: '', saved: () => '', title: { what: '' } }, layered, stopped, own);
  const [scene, include, layer] = ways({ z: 0, shift: [], toMetre: 1 }, () => false);
  const floors = floorsIn(all);
  return {
    scene,
    include,
    layer,
    draw: (cut: CutOptions, include: (id: ExpressId) => boolean, stopped: () => boolean, marks: JoineryFound | null | undefined, layered = false): Promise<Drawing | null> => {
      const [, , , , live, , , , named, stuffs] = ways(cut, stopped, layered);
      return drawCut(scene, include, layer, cut, live, undefined, undefined, undefined, named, stuffs, floors, false, marksOf(marks));
    },
  };
}

/** 모든 문과 창(80차 — 창호표와 평면의 번호). owner는 문과 창을 이루는 부품에서 그 문이나 창으로, mute는 해석이 멈춰 세지 못한 겹친 파일의 이름들, curtains는 커튼월의 수 */
export interface JoineryFound {
  survey: JoinerySurvey;
  owner: ReadonlyMap<ExpressId, ExpressId>;
  mute: readonly string[];
  curtains: number;
}
/** 처음 연 파일과 보이는 겹친 파일의 문과 창을 모두 재고 묶는다. 결정(2026-12-25): 숨기기 · 격리와 상관없이 파일의 모든 것이다(물건을 세는 표라 화면의 상태로 개수가 달라지면 안 된다). 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function joineryIn(host: CutHost, stopped: () => boolean): Promise<JoineryFound | null> {
  const { tree, builder, client } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const [own, more] = await Promise.all([client.joinery().catch(() => null), over ? over.joinery() : []]);
  if (!own || stopped()) return null;
  const lists: (JoineryList | null)[] = [own, ...more];
  const floorOf = floorsBy(host, over);
  // 제 형상 없이 부품으로 이룬 문과 창까지
  const parts = new Map<ExpressId, ExpressId>();
  const said = lists.flatMap((l, f) => (l?.items ?? []).map((i) => ({ id: drawnId(f, i.id), i })));
  for (const { id } of said) {
    const n = fileOf(id) ? -1 : tree.nodeOf(id);
    for (const p of fileOf(id) ? over!.partsOf(id) : n >= 0 ? tree.subtreeIds(n) : [id]) parts.set(p, id);
  }
  const scene = over ? over.scene(builder) : builder;
  const shapes = new Map<ExpressId, NonNullable<Fitting['shape']>>();
  for (const e of planElements(scene.products, scene.meshes, (id) => parts.has(id), () => '')) {
    const id = parts.get(e.id)!;
    const was = shapes.get(id);
    const b = Array.from(e.bbox!);
    shapes.set(id, was ? { ...was, meshes: [...was.meshes, ...e.meshes], bbox: b.map((v, k) => (k < 3 ? Math.min : Math.max)(v, was.bbox![k]!)) } : { ...e, id, bbox: b });
  }
  const survey = await pacer(() => !stopped())(surveyJoinery(said.map(({ id, i }): Fitting => ({ id, said: i, shape: shapes.get(id) ?? null, floor: floorOf(id) })), fileOf));
  return survey && { survey, owner: parts, mute: over ? over.names.filter((_, i) => !more[i]) : [], curtains: lists.reduce((n, l) => n + (l?.curtains ?? 0), 0) };
}

/** 한 번 세어 나눠 쓰는 문과 창과 벽(84차), 기둥과 보(86차), 바닥과 지붕과 천장(88차): 한 파일에 넣는 층들과 표들의 번호가 같은 셈에서 나온다. 그만둔 것은 기억하지 않는다 */
export class Counted {
  /** 표를 잴 때 구멍이 덜 뚫려 있던 요소들(132차 — mend.ts) */
  readonly rough = new Set<ExpressId>();
  private found: JoineryFound | null = null;
  private walling: WallsFound | null = null;
  private framing: FramesFound | null = null;
  private decking: DecksFound | null = null;
  private facing: InteriorsFound | null = null;
  private sizing: AreasFound | null = null;
  private climbing: StairsFound | null = null;
  private billing: BillFound | null = null;
  /** 묶음의 틀이나 창에서 고치는 중인 재료의 장부(99차 — 앞 판과 견줄 때도 같은 것을 쓴다). 없으면 이 브라우저에 적어 둔 것 */
  prices?: PriceBook;
  private piping: ServicesFound | null = null;
  private piercing: HolesFound | null = null;
  /** 틀에 든 구멍 도면의 값(100차). 없으면 이 브라우저에 기억해 둔 것이다 */
  holeSet?: HoleSet | undefined;
  /** 틀에 든 거푸집의 규칙(101차). 없으면 이 브라우저에 기억해 둔 것이다 */
  moldSet?: MoldSet | undefined;
  /** 공정표의 창에서 고치는 공정(102차 — 앞 판과 견줄 때도 같은 것을 쓴다) */
  planning?: Plan;
  private molding: { key: string; found: MoldsFound } | null = null;
  private housing: RoomsFound | null = null;
  private shelling: { found: RoomsFound; around: Around } | null = null;
  private walking: WalkSite | null = null;
  private walked: { key: string; found: WalksFound; set: WalkSet } | null = null;
  /** 틀에 든 나가는 길의 값(96차). 없으면 이 브라우저에 기억해 둔 것이다 */
  walkSet?: WalkSet;
  /** 틀에 든 점검의 한계들(97차). 없으면 이 브라우저에 기억해 둔 것이다 */
  checkSet?: CheckSet | undefined;
  private warming: ThermsFound | null = null;
  /** 틀에 든 열관류율 표의 값들(104차). 없으면 이 브라우저에 기억해 둔 것이다 */
  thermSet?: ThermSet | undefined;
  private chilling: ThermsFound | null = null;
  private losing: LossParts | null = null;
  /** 방의 면마다 켜와 자리까지 잰 것(117차 — 방마다의 결로) */
  private tracing: LossParts | null = null;
  private hearing: SoundSite | null = null;
  /** 틀에 든 방과 방 사이의 소리의 값(118차). 없으면 이 브라우저에 기억해 둔 것이다 */
  soundSet?: SoundSet | undefined;
  /** 틀에 든 방마다의 결로의 값(117차). 없으면 이 브라우저에 기억해 둔 것이다 */
  roomDewSet?: RoomDewSet | undefined;
  /** 틀에 든 열손실의 값들과 방마다의 온도와 환기 횟수(107차). 없으면 이 브라우저에 기억해 둔 것이다 */
  /** 틀에 든 결로의 값(113차) */
  dewSet?: DewSet | undefined;
  lossSet?: LossSet | undefined;
  lossRooms?: { temps: readonly (readonly [spot: string, group: string])[]; changes: readonly (readonly [spot: string, group: string])[] } | undefined;
  private raining: RainsFound | null = null;
  /** 틀에 든 물매와 고이는 자리의 값(114차). 없으면 이 브라우저에 기억해 둔 것이다 */
  rainSet?: RainSet | undefined;
  private draining: DrainFit | null = null;
  private lowing: { key: string; lows: LowsFound | null } | null = null;
  private surround: Surround | null = null;
  private clearing: SpaceSite | null = null;
  /** 틀에 든 비워 둘 자리의 규칙(121차)과, 창에서 고른 것과 고른 앞. 없으면 이 브라우저에 기억해 둔 것이다 */
  spaceSet?: SpaceSet | undefined;
  spaceItems?: ReadonlySet<ExpressId> | undefined;
  spaceFronts?: FrontBook | undefined;
  private fronted: ReadonlySet<ExpressId> = new Set();
  private reaching: ReachSite | null = null;
  /** 틀에 든 닿는 범위의 규칙(122차). 없으면 이 브라우저에 기억해 둔 것이다 */
  reachSet?: ReachSet | undefined;
  /** 틀에 든 배수관의 물매의 값(120차)과, 창에서 고른 나가는 관. 없으면 이 브라우저에 기억해 둔 것이다 */
  drainSet?: DrainSet | undefined;
  drainPicks?: ReadonlyMap<ExpressId, boolean> | undefined;
  private falling: { key: string; found: FallsFound } | null = null;
  private edging: FallSite | null = null;
  private wheeling: { key: string; found: WheelsFound } | null = null;
  private wheelin: WheelSite | null = null;
  /** 틀에 든 바퀴로 갈 수 있는 길의 값(116차)과, 창에서 고른 문과 엘리베이터. 없으면 이 브라우저에 기억해 둔 것이다 */
  wheelSet?: WheelSet | undefined;
  wheelPicks?: ReadonlyMap<ExpressId, boolean> | undefined;
  private moving: { key: string; found: MovesFound } | null = null;
  private movein: MoveSite | null = null;
  /** 틀에 든 설비를 꺼내 갈 길의 값(123차)과, 창에서 고른 나갈 문과 엘리베이터와 설비. 없으면 이 브라우저에 기억해 둔 것이다 */
  moveSet?: MoveSet | undefined;
  movePicks?: ReadonlyMap<ExpressId, boolean> | undefined;
  moveItems?: ReadonlySet<ExpressId> | undefined;
  private airing: FlowSite | null = null;
  /** 틀에 든 덕트의 바람의 값(124차)과, 창에서 켜고 끈 송풍기. 없으면 이 브라우저에 기억해 둔 것이다 */
  flowSet?: FlowSet | undefined;
  flowPicks?: ReadonlyMap<ExpressId, boolean> | undefined;
  /** 덕트마다 직접 바꿔 볼 크기(126차 — flowbook.ts sizeKept의 글) */
  flowSizes?: ReadonlyMap<ExpressId, string> | undefined;
  private hanging: HangSite | null = null;
  /** 틀에 든 행거의 값(126차). 없으면 이 브라우저에 기억해 둔 것이다 */
  hangSet?: HangSet | undefined;
  private hoisting: LiftSite | null = null;
  /** 틀에 든 양중의 값(127차). 없으면 이 브라우저에 기억해 둔 것이다 */
  liftSet?: LiftSet | undefined;
  private casting: PourSite | null = null;
  pourSet?: PourSet | undefined;
  private scaffolding: ScafSite | null = null;
  private digging: DigSite | null = null;
  private driving: DriveSite | null = null;
  scafSet?: ScafSet | undefined;
  digSet?: DigSet | undefined;
  driveSet?: DriveSet | undefined;
  private baying: BaySite | null = null;
  baySet?: BaySet | undefined;
  private glazing: LightSite | null = null;
  /** 틀에 든 방마다 창의 넓이의 값(125차). 없으면 이 브라우저에 기억해 둔 것이다 */
  lightSet?: LightSet | undefined;
  /** 틀에 든 떨어질 수 있는 가장자리의 값(115차). 없으면 이 브라우저에 기억해 둔 것이다 */
  fallSet?: FallSet | undefined;
  private lifting: CeilingSite | null = null;
  /** 틀에 든 천장판의 크기와 놓는 법(108차). 없으면 이 브라우저에 기억해 둔 것이다 */
  ceilingSet?: CeilingSet | undefined;
  /** 틀에 든 방마다의 판의 크기(109차) */
  ceilingRooms?: readonly (readonly [spot: string, group: string])[] | undefined;
  private laying: CourseSite | null = null;
  /** 틀에 든 벽 나눔도의 값들(109차). 없으면 이 브라우저에 기억해 둔 것이다 */
  courseSet?: CourseSet | undefined;
  private burning: FireSite | null = null;
  /** 틀에 든 방화구획도의 값들(106차). 없으면 이 브라우저에 기억해 둔 것이다 */
  fireSet?: FireSet | undefined;
  /** 틀에 든 구획의 이름들(107차): 방의 [층 · 번호 · 이름]과 이름. 없으면 이 브라우저에 기억해 둔 것이다 */
  fireNames?: readonly (readonly [spot: string, group: string])[] | undefined;
  constructor(private readonly host: CutHost) {}
  async joinery(stopped: () => boolean): Promise<JoineryFound | null> {
    return (this.found ??= await joineryIn(this.host, stopped));
  }
  /** 재는 셈은 고를 때 나눠 받는다 */
  async walls(stopped: () => boolean): Promise<WallsFound | null> {
    return (this.walling ??= await (await import('./walljobs')).wallsIn(this.host, stopped));
  }
  async frames(stopped: () => boolean): Promise<FramesFound | null> {
    return (this.framing ??= await (await import('./framejobs')).framesIn(this.host, stopped));
  }
  async decks(stopped: () => boolean): Promise<DecksFound | null> {
    return (this.decking ??= await (await import('./deckjobs')).decksIn(this.host, stopped));
  }
  /** 층마다의 바닥 넓이(91차) */
  async areas(stopped: () => boolean): Promise<AreasFound | null> {
    return (this.sizing ??= await (await import('./areajobs')).areasIn(this.host, stopped, this));
  }
  /** 계단과 경사로(92차) */
  async stairs(stopped: () => boolean): Promise<StairsFound | null> {
    return (this.climbing ??= await (await import('./stairjobs')).stairsIn(this.host, stopped));
  }
  /** 방들(96차부터 넓이의 표와 나가는 길이 나눠 쓴다) */
  async rooms(stopped: () => boolean): Promise<RoomsFound | null> {
    return (this.housing ??= await (await import('./roomjobs')).roomsIn(this.host, stopped, (_, s) => this.joinery(s)));
  }
  /** 방들과, 방마다의 면과 방이 아닌 모든 요소(97차 설계 점검표). 여기서 잰 방들을 다른 표도 쓴다 */
  async shelled(stopped: () => boolean): Promise<{ found: RoomsFound; around: Around } | null> {
    if (this.shelling) return this.shelling;
    const around: Around = { shells: new Map(), all: [], owner: new Map() };
    const found = await (await import('./roomjobs')).roomsIn(this.host, stopped, (_, s) => this.joinery(s), around);
    if (!found) return null;
    this.housing ??= found;
    return (this.shelling = { found, around });
  }
  /** 걸을 수 있는 바닥과 문과 계단(96차 나가는 길) */
  async walks(stopped: () => boolean): Promise<WalkSite | null> {
    return (this.walking ??= await (await import('./walkjobs')).walkSite(this.host, stopped, this));
  }
  /** 기억해 둔 띄우는 거리와 켜고 끈 문으로 셈한 길들(96차 — 도면 묶음의 평면과 표가 나눠 쓴다) */
  async routes(stopped: () => boolean): Promise<{ key: string; found: WalksFound; set: WalkSet } | null> {
    const site = await this.walks(stopped);
    if (!site) return null;
    const [{ walkOut }, { askOf, ExitBook, readWalk }] = await Promise.all([import('./walkjobs'), import('./walkbook')]);
    const set = this.walkSet ?? readWalk();
    const book = await ExitBook.open(this.host, [...site.doors, ...site.panes, ...site.stairs].map((x) => x.id));
    const ask = askOf(set, book);
    const key = JSON.stringify([set, [...ask.picked]]);
    if (this.walked?.key === key) return this.walked;
    const found = await pacer(() => !stopped())(walkOut(site, ask));
    return found && !stopped() ? (this.walked = { key, found, set }) : null;
  }
  /** 평면에 그릴 길들과 적을 거리(96차) */
  async ways(stopped: () => boolean): Promise<WayMarkSource | null> {
    const got = await this.routes(stopped);
    if (!got) return null;
    const [{ exitName, outward, WalkBoard }, { overOf }] = await Promise.all([import('./walksheet'), import('./walkbook')]);
    const { found, set } = got;
    const board = new WalkBoard(found, this.host.index.lengthUnit, set);
    return { rooms: found.rooms, text: (r) => board.far(r.first!.long) + (overOf(r, set).length ? ' !' : ''), gates: found.floors.flatMap(({ rooms, gates }) => gates.map(({ gate, at }) => ({ rooms, id: gate.id, at, name: exitName(gate), from: outward(at, rooms) }))) };
  }
  /** 밖에 닿는 면과 부위마다의 열관류율(104차). 넣은 값만 바뀌면 다시 모으지 않는다 */
  async therms(stopped: () => boolean): Promise<ThermsFound | null> {
    const [{ thermParts, thermsOf }, { readTherm }] = await Promise.all([import('./thermjobs'), import('./thermbook')]);
    const set = this.thermSet ?? readTherm();
    const parts = this.warming?.parts ?? this.chilling?.parts ?? (await thermParts(this.host, stopped, this));
    const found = parts && (await thermsOf(parts, set, stopped, this.warming ?? undefined));
    return found && (this.warming = found);
  }
  /** 부위마다의 결로(113차). 넣은 값만 바뀌면 다시 재지 않는다 */
  async dews(stopped: () => boolean): Promise<DewsFound | null> {
    const [{ dewsOf }, { readDew }] = await Promise.all([import('./dewjobs'), import('./dewbook')]);
    const therms = await this.therms(stopped);
    return therms && dewsOf(this.host, therms, this.dewSet ?? readDew());
  }
  /** 방마다의 결로(117차). 값만 바뀌면 다시 재지 않는다. 땅의 높이가 바뀌면 다시 잰다 */
  async roomDews(stopped: () => boolean): Promise<RoomDewFound | null> {
    const [{ roomDewsOf }, { lossParts }, { readRoomDew }, { readDew }, { readTherm }] = await Promise.all([import('./roomdewjobs'), import('./lossjobs'), import('./roomdewbook'), import('./dewbook'), import('./thermbook')]);
    const therm = this.thermSet ?? readTherm();
    if (!this.tracing || this.tracing.therm.set.ground !== therm.ground) this.tracing = await lossParts(stopped, this, true);
    return !this.tracing || stopped() ? null : roomDewsOf(this.host, this.tracing, this.roomDewSet ?? readRoomDew(), this.dewSet ?? readDew(), therm);
  }
  /** 지붕과 바깥 바닥의 물매와 고이는 자리(114차). 틈과 함께 볼 방이 바뀔 때만 다시 잰다 */
  async rains(stopped: () => boolean): Promise<RainsFound | null> {
    const [{ rainsIn }, { readRain }] = await Promise.all([import('./rainjobs'), import('./rainbook')]);
    const set = this.rainSet ?? readRain();
    const was = this.raining;
    if (was && was.set.gap === set.gap && was.set.rooms === set.rooms) return (this.raining = { ...was, set });
    const found = await rainsIn(this.host, stopped, this, set);
    return found && (this.raining = found);
  }
  /** 배수관의 물매에 쓸 관과 이음(120차). 계통과 값과 나가는 관이 바뀌어도 다시 읽지 않는다 */
  async drainage(stopped: () => boolean): Promise<DrainFit | null> {
    return (this.draining ??= await (await import('./drainjobs')).drainSite(this.host, stopped));
  }
  async drains(stopped: () => boolean): Promise<DrainsFound | null> {
    const site = await this.drainage(stopped);
    if (!site || stopped()) return null;
    const [{ drainsOf }, { LOW, OUTFALLS, readDrains }, { ExitBook }, { lowsOf }] = await Promise.all([import('./drainjobs'), import('./drainbook'), import('./walkbook'), import('./drainlow')]);
    const picked = this.drainPicks ?? (await ExitBook.open(this.host, site.tubes.map((t) => t.id), OUTFALLS)).picked;
    if (stopped()) return null;
    const set = this.drainSet ?? readDrains();
    const found = drainsOf(site, set, picked);
    // 가는 관은 계통을 가리지 않는다(121차)
    const low = set.low ?? LOW;
    const key = `${low.d} ${low.h} ${low.wall}`;
    if (this.lowing?.key !== key) {
      const around = await this.around(stopped);
      const lows = around && (await pacer(() => !stopped())(lowsOf(site.tubes, around, low, site.tails)));
      if (stopped()) return null;
      this.lowing = { key, lows };
    }
    return { ...found, lows: this.lowing.lows };
  }
  /** 비워 둘 자리(121차)에 쓸 둘레와 문. 규칙과 앞이 바뀌어도 다시 읽지 않는다 */
  async clearings(stopped: () => boolean): Promise<SpaceSite | null> {
    return (this.clearing ??= await (await import('./spacejobs')).spaceSite(this.host, stopped, this));
  }
  async spaces(stopped: () => boolean): Promise<SpacesFound | null> {
    const site = await this.clearings(stopped);
    if (!site || stopped()) return null;
    const [{ spacesOf }, { readSpaces }, { FrontBook, openPicks }] = await Promise.all([import('./spacejobs'), import('./spacebook'), import('./spacepicks')]);
    const set = this.spaceSet ?? readSpaces();
    if (set.rules?.some((r) => !r.what)) this.spaceItems ??= new Set([...(await openPicks(this.host, [...site.facts.keys()])).picked].flatMap(([id, on]) => (on ? [id] : [])));
    const items = this.spaceItems ?? new Set<ExpressId>();
    const first = await spacesOf(site, set, { items, fronts: this.spaceFronts?.sides ?? new Map() }, stopped);
    if (!first || stopped()) return null;
    // 새로 걸린 기구가 있으면 그 앞을 고른 것도 읽는다
    if (first.items.every((i) => this.fronted.has(i.id))) return first;
    const ids = first.items.map((i) => i.id);
    const old = this.spaceFronts?.sides;
    this.spaceFronts = await FrontBook.open(this.host, ids);
    // 간직하지 못한 것(겹친 파일의 기구)도 이 창에서는 남긴다
    for (const [id, side] of old ?? []) if (!this.spaceFronts.sides.has(id)) this.spaceFronts.sides.set(id, side);
    this.fronted = new Set(ids);
    return this.spaceFronts.sides.size ? spacesOf(site, set, { items, fronts: this.spaceFronts.sides }, stopped) : stopped() ? null : first;
  }
  /** 감지기와 스프링클러가 닿는 범위(122차)에 쓸 방과 둘레. 규칙이 바뀌어도 다시 읽지 않는다 */
  async reachable(stopped: () => boolean): Promise<ReachSite | null> {
    return (this.reaching ??= await (await import('./reachjobs')).reachSite(stopped, this));
  }
  async reaches(stopped: () => boolean): Promise<ReachesFound | null> {
    const site = await this.reachable(stopped);
    if (!site || stopped()) return null;
    const [{ reachesOf }, { readReaches }] = await Promise.all([import('./reachjobs'), import('./reachbook')]);
    return stopped() ? null : reachesOf(site, this.reachSet ?? readReaches(), stopped);
  }
  /** 어떤 자리의 둘레에 무엇이 있는지(121차 — 가는 관과 비워 둘 자리가 함께 쓴다) */
  async around(stopped: () => boolean): Promise<Surround | null> {
    return (this.surround ??= await (await import('./surround')).surroundings(this.host, stopped, this));
  }
  /** 떨어질 수 있는 가장자리(115차). 값만 바뀌면 다시 모으지 않는다 */
  async falls(stopped: () => boolean): Promise<FallsFound | null> {
    const [{ fallsOf }, { readFalls }] = await Promise.all([import('./falljobs'), import('./fallbook')]);
    const set = this.fallSet ?? readFalls();
    const key = JSON.stringify(set);
    if (this.falling?.key === key) return this.falling.found;
    const site = await this.ledges(stopped);
    const found = site && (await fallsOf(site, set, stopped));
    return found && (this.falling = { key, found }).found;
  }
  /** 디디는 윗면과 선 것들(115차 — 116차의 바퀴로 갈 수 있는 길과 나눠 쓴다) */
  async ledges(stopped: () => boolean): Promise<FallSite | null> {
    return (this.edging ??= await (await import('./falljobs')).fallSite(this.host, stopped, this));
  }
  /** 바퀴로 갈 수 있는 길에 쓸 것(116차). 값과 고른 문이 바뀌어도 다시 모으지 않는다 */
  async wheelbase(stopped: () => boolean): Promise<WheelSite | null> {
    return (this.wheelin ??= await (await import('./wheeljobs')).wheelSite(this.host, stopped, this));
  }
  async wheels(stopped: () => boolean): Promise<WheelsFound | null> {
    const site = await this.wheelbase(stopped);
    if (!site) return null;
    const [{ wheelsOf }, { readWheels, WHEEL_DOORS }, { ExitBook }] = await Promise.all([import('./wheeljobs'), import('./wheelbook'), import('./walkbook')]);
    const set = this.wheelSet ?? readWheels();
    const picked = this.wheelPicks ?? (await ExitBook.open(this.host, [...site.doors, ...site.lifts].map((x) => x.id), WHEEL_DOORS)).picked;
    const key = JSON.stringify([set, [...picked]]);
    if (this.wheeling?.key === key) return this.wheeling.found;
    const found = await wheelsOf(site, set, picked, stopped);
    return found && !stopped() ? (this.wheeling = { key, found }).found : null;
  }
  /** 설비를 꺼내 갈 길(123차)에 쓸 바닥과 문과 막는 것과 설비. 값이 바뀌어도 다시 읽지 않는다 */
  async movable(stopped: () => boolean): Promise<MoveSite | null> {
    return (this.movein ??= await (await import('./movejobs')).moveSite(this.host, stopped, this));
  }
  async moves(stopped: () => boolean): Promise<MovesFound | null> {
    const site = await this.movable(stopped);
    if (!site || stopped()) return null;
    const [{ movesOf }, { readMoves, MOVE_DOORS, MOVE_PICKS }, { ExitBook }] = await Promise.all([import('./movejobs'), import('./movebook'), import('./walkbook')]);
    const set = this.moveSet ?? readMoves();
    const { lifts } = site.wheel;
    const doors = [...site.wheel.doors, ...site.holes];
    const on = (l: readonly { id: ExpressId }[], picked: ReadonlyMap<ExpressId, boolean>): ReadonlySet<ExpressId> => new Set(l.flatMap(({ id }) => (picked.get(id) ? [id] : [])));
    const picked = this.movePicks ?? (await ExitBook.open(this.host, [...doors, ...lifts].map((x) => x.id), MOVE_DOORS)).picked;
    if (set.rules?.some((r) => !r.what)) this.moveItems ??= new Set([...(await ExitBook.open(this.host, [...site.space.facts.keys()], MOVE_PICKS)).picked].flatMap(([id, yes]) => (yes ? [id] : [])));
    const items = this.moveItems ?? new Set<ExpressId>();
    const key = JSON.stringify([set, [...picked], [...items]]);
    if (this.moving?.key === key) return this.moving.found;
    const found = await movesOf(site, set, { doors: on(doors, picked), lifts: on(lifts, picked), items }, stopped);
    return found && !stopped() ? (this.moving = { key, found }).found : null;
  }
  /** 덕트의 바람(124차)에 쓸 덕트와 이음과 끝. 값이 바뀌어도 다시 읽지 않는다 */
  async airway(stopped: () => boolean): Promise<FlowSite | null> {
    return (this.airing ??= await (await import('./flowjobs')).flowSite(this.host, stopped));
  }
  /** 방마다 창의 넓이(125차)에 쓸 방과 창. 값이 바뀌어도 다시 모으지 않는다 */
  async glazed(stopped: () => boolean): Promise<LightSite | null> {
    return (this.glazing ??= await (await import('./lightjobs')).lightSite(stopped, this));
  }
  async lights(stopped: () => boolean): Promise<LightsFound | null> {
    const site = await this.glazed(stopped);
    if (!site || stopped()) return null;
    const [{ lightsOf }, { readLights }] = await Promise.all([import('./lightjobs'), import('./lightbook')]);
    return stopped() ? null : pacer(() => !stopped())(lightsOf(site, this.lightSet ?? readLights()));
  }
  /** 행거를 달 덕트와 배관과 그 이음과 둘레(126차). 한 번 모으면 값을 바꿔도 다시 모으지 않는다 */
  async hangable(stopped: () => boolean): Promise<HangSite | null> {
    return (this.hanging ??= await (await import('./hangjobs')).hangSite(this.host, stopped, this));
  }
  async hangs(stopped: () => boolean): Promise<HangsFound | null> {
    const site = await this.hangable(stopped);
    if (!site || stopped()) return null;
    const [{ hangsOf }, { readHangs }] = await Promise.all([import('./hangjobs'), import('./hangbook')]);
    return stopped() ? null : pacer(() => !stopped())(hangsOf(site, this.hangSet ?? readHangs()));
  }
  /** 들 것들과 적힌 무게(127차 양중). 한 번 모으고 한 번 잰 것은 값을 바꿔도 다시 재지 않는다 */
  async liftable(stopped: () => boolean): Promise<LiftSite | null> {
    return (this.hoisting ??= await (await import('./liftjobs')).liftSite(this.host, stopped));
  }
  async lifts(stopped: () => boolean): Promise<LiftsFound | null> {
    const site = await this.liftable(stopped);
    if (!site || stopped()) return null;
    const [{ liftsOf }, { readLifts }] = await Promise.all([import('./liftjobs'), import('./liftbook')]);
    return stopped() ? null : liftsOf(this.host, site, this.liftSet ?? readLifts(), stopped, this);
  }
  /** 콘크리트를 치는 구획(130차). 부재는 한 번 모으고, 선과 양만 바뀌면 다시 나누기만 한다 */
  async pourable(stopped: () => boolean): Promise<PourSite | null> {
    // 콘크리트로 볼 재료를 거푸집 넓이표에서 바꾸면 다시 모은다
    const molds = await this.molds(stopped);
    if (this.casting && molds?.site !== this.casting.molds.site) this.casting = null;
    return (this.casting ??= await (await import('./pourjobs')).pourSite(this.host, stopped, this));
  }
  async pours(stopped: () => boolean): Promise<PoursFound | null> {
    const site = await this.pourable(stopped);
    if (!site || stopped()) return null;
    const [{ poursOf }, { readPours }] = await Promise.all([import('./pourjobs'), import('./pourbook')]);
    return stopped() ? null : poursOf(site, this.pourSet ?? readPours(), this.host.index.shift, stopped);
  }
  /** 비계의 물량과 자리(131차). 둘레와 설 데는 한 번 모으고, 값만 바뀌면 다시 셈하기만 한다 */
  async staging(stopped: () => boolean): Promise<ScafSite | null> {
    return (this.scaffolding ??= await (await import('./scafjobs')).scafSite(this.host, stopped, this));
  }
  async scaffolds(stopped: () => boolean): Promise<ScafsFound | null> {
    const site = await this.staging(stopped);
    if (!site || stopped()) return null;
    const [{ scafsOf }, { readScafs }] = await Promise.all([import('./scafjobs'), import('./scafbook')]);
    const found = stopped() ? null : await scafsOf(site, this.scafSet ?? readScafs(), stopped, this.host.index.shift);
    return found && (await (await import('./scafdays')).staged(this.host, this, found, stopped)) ? found : null;
  }
  /** 터파기와 되메우기(133차). 묻히는 것과 둘레는 한 번 모으고, 값만 바뀌면 다시 셈하기만 한다 */
  async soil(stopped: () => boolean): Promise<DigSite | null> {
    return (this.digging ??= await (await import('./digjobs')).digSite(this.host, stopped, this));
  }
  async digs(stopped: () => boolean): Promise<DigsFound | null> {
    const site = await this.soil(stopped);
    if (!site || stopped()) return null;
    const [{ digsOf }, { readDigs }] = await Promise.all([import('./digjobs'), import('./digbook')]);
    return stopped() ? null : digsOf(site, this.digSet ?? readDigs(), stopped);
  }
  /** 차가 들어가 도는 길(135차)에 쓸 둘레의 것과 문. 값이 바뀌어도 다시 모으지 않는다 */
  async drivable(stopped: () => boolean): Promise<DriveSite | null> {
    return (this.driving ??= await (await import('./drivejobs')).driveSite(this.host, stopped, this));
  }
  async drives(stopped: () => boolean): Promise<DrivesFound | null> {
    const site = await this.drivable(stopped);
    if (!site || stopped()) return null;
    const [{ drivesOf }, { readDrives }] = await Promise.all([import('./drivejobs'), import('./drivebook')]);
    return stopped() ? null : drivesOf(site, this.driveSet ?? readDrives(), stopped);
  }
  /** 주차 칸(136차)에 쓸 둘레의 것과 방. 값이 바뀌어도 다시 모으지 않는다 */
  async bayable(stopped: () => boolean): Promise<BaySite | null> {
    return (this.baying ??= await (await import('./bayjobs')).baySite(stopped, this));
  }
  async bays(stopped: () => boolean, told?: (done: number, all: number) => void): Promise<BaysFound | null> {
    const site = await this.bayable(stopped);
    if (!site || stopped()) return null;
    const [{ baysOf }, { readBays }, { readDrives }] = await Promise.all([import('./bayjobs'), import('./baybook'), import('./drivebook')]);
    return stopped() ? null : baysOf(site, this.baySet ?? readBays(), this.driveSet ?? readDrives(), stopped, told);
  }
  async flows(stopped: () => boolean): Promise<FlowsFound | null> {
    const site = await this.airway(stopped);
    if (!site || stopped()) return null;
    const [{ flowsOf }, { FANS, readFlows, sizeSaid, SIZES }, { ExitBook }] = await Promise.all([import('./flowjobs'), import('./flowbook'), import('./walkbook')]);
    const picked = this.flowPicks ?? (await ExitBook.open(this.host, site.roots.map((r) => site.parts[r.part]!.id), FANS)).picked;
    const sizes = this.flowSizes ?? (await ExitBook.open<string>(this.host, site.parts.flatMap((p) => (p.run ? [p.id] : [])), SIZES, 'string')).picked;
    return stopped() ? null : flowsOf(site, this.flowSet ?? readFlows(), picked, new Map([...sizes].flatMap(([id, s]) => ((z) => (z ? [[id, z] as const] : []))(sizeSaid(s)))));
  }
  /** 난방하지 않는 방을 가르지 않은 바깥쪽 면들(107차 — 열손실). 고른 방이 없으면 열관류율 표의 것이다 */
  async envelope(stopped: () => boolean): Promise<ThermsFound | null> {
    const [{ thermParts, thermsOf }, { readTherm }] = await Promise.all([import('./thermjobs'), import('./thermbook')]);
    const { cool, ...set } = this.thermSet ?? readTherm();
    if (!cool) return this.therms(stopped);
    const parts = this.warming?.parts ?? this.chilling?.parts ?? (await thermParts(this.host, stopped, this));
    const found = parts && (await thermsOf(parts, set, stopped, this.chilling ?? undefined));
    return found && (this.chilling = found);
  }
  /** 방마다의 열손실(107차). 온도와 열관류율만 바뀌면 다시 재지 않는다. 땅의 높이가 바뀌면 다시 잰다 */
  async losses(stopped: () => boolean, names?: { temps: ReadonlyMap<ExpressId, string>; changes: ReadonlyMap<ExpressId, string> }): Promise<LossFound | null> {
    const [{ lossOf, lossParts, roomValues }, { readLoss }, { readTherm }, { keptIn }] = await Promise.all([import('./lossjobs'), import('./lossbook'), import('./thermbook'), import('./areagroups')]);
    const therm = this.thermSet ?? readTherm();
    if (!this.losing || this.losing.therm.set.ground !== therm.ground) this.losing = await lossParts(stopped, this);
    if (!this.losing || stopped()) return null;
    const { temps, changes } = await roomValues(this.host, this.losing);
    const kept = this.lossRooms;
    return lossOf(this.losing, this.lossSet ?? readLoss(), therm, names ?? (kept ? { temps: keptIn(temps.rooms, kept.temps).of, changes: keptIn(changes.rooms, kept.changes).of } : { temps: temps.of, changes: changes.of }));
  }
  /** 방마다의 테두리와 올려다본 천장(108차 — 122차부터 닿는 범위도 쓴다) */
  async lifted(stopped: () => boolean): Promise<CeilingSite | null> {
    return (this.lifting ??= await (await import('./ceilingjobs')).ceilingSite(this.host, stopped, this));
  }
  /** 천장도(108차). 판의 크기만 바뀌면 다시 재지 않는다. rooms는 방마다의 판의 크기(글) */
  async ceilings(stopped: () => boolean, rooms?: ReadonlyMap<ExpressId, string>): Promise<CeilingFound | null> {
    const [{ ceilingOf, tileRooms, tilesFrom }, { readCeiling }] = await Promise.all([import('./ceilingjobs'), import('./ceilingbook')]);
    const site = await this.lifted(stopped);
    const set = this.ceilingSet ?? readCeiling();
    const hung = site && set.hangs ? await this.hangs(stopped) : null;
    const marks = hung && new (await import('./hangsheet')).HangBoard(hung, this.host.index.lengthUnit).marks();
    const found = site && (await ceilingOf(site, set, stopped, tilesFrom(rooms ?? (await tileRooms(this.host, site, this.ceilingRooms)).of, this.host.index.lengthUnit)));
    return found && { ...found, ...(set.hangs ? { hangs: marks ?? [] } : {}) };
  }
  /** 벽 나눔도(109차). 크기와 놓는 법만 바뀌면 벽을 다시 모으지 않는다 */
  async courses(stopped: () => boolean): Promise<CoursesFound | null> {
    const [{ ceilingShelf, courseSite, coursesOf }, { readCourses }] = await Promise.all([import('./coursejobs'), import('./coursebook')]);
    const site = (this.laying ??= await courseSite(this.host, stopped, this));
    if (!site) return null;
    const set = this.courseSet ?? readCourses();
    // 천장은 보드를 거기까지만 붙일 때만 모은다(110차)
    if (set.ceil && !site.tops) {
      const tops = await ceilingShelf(this.host, stopped, this);
      if (!tops) return null;
      site.tops = tops;
    }
    return coursesOf(site, set, stopped);
  }
  /** 방화구획도에 쓸 것을 모은 것: 방과 방 사이의 소리(118차)도 함께 쓴다 */
  async fireBase(stopped: () => boolean): Promise<FireSite | null> {
    return (this.burning ??= await (await import('./firejobs')).fireSite(this.host, stopped, this));
  }
  /** 방화구획도의 방들과 거기 붙인 구획의 이름(107차) */
  async fireRooms(stopped: () => boolean): Promise<RoomGroups | null> {
    const { fireGroups } = await import('./firejobs');
    const site = await this.fireBase(stopped);
    return site && fireGroups(this.host, site);
  }
  /** 방과 방 사이의 소리(118차). 값만 바뀌면 다시 재지 않는다 */
  async sounds(stopped: () => boolean): Promise<SoundFound | null> {
    const [{ soundSite, soundsOf }, { readSound }] = await Promise.all([import('./soundjobs'), import('./soundbook')]);
    this.hearing ??= await soundSite(this.host, stopped, this);
    return !this.hearing || stopped() ? null : soundsOf(this.hearing, this.soundSet ?? readSound());
  }
  /** 방화구획과 뚫린 데(106차). 넣은 값이나 방에 붙인 구획의 이름만 바뀌면 다시 모으지 않는다 */
  async fires(stopped: () => boolean, names?: ReadonlyMap<ExpressId, string>): Promise<FireFound | null> {
    const [{ fireOf }, { readFire }, { keptIn }, groups] = await Promise.all([import('./firejobs'), import('./firebook'), import('./areagroups'), this.fireRooms(stopped)]);
    return groups && this.burning && fireOf(this.burning, this.fireSet ?? readFire(), names ?? (this.fireNames ? keptIn(groups.rooms, this.fireNames).of : groups.of), stopped);
  }
  /** 설계 점검(97차): 방과 계단마다 잰 값. through는 밖으로 볼 방의 이름, bare면 넣은 띄우는 거리와 켜고 끈 문을 쓰지 않는다(앞 판과 견줄 때) */
  async checks(stopped: () => boolean, through = '', bare = false): Promise<ChecksFound | null> {
    return (await import('./checkjobs')).checksIn(stopped, this, through, bare);
  }
  /** 재료마다의 물량(93차): 벽과 기둥과 바닥의 번호는 여기서 센 것이다 */
  async bill(stopped: () => boolean): Promise<BillFound | null> {
    return (this.billing ??= await (await import('./billjobs')).billIn(this.host, stopped, this));
  }
  /** 거푸집을 대는 넓이(101차): 부재의 형상과 번호와 재료는 물량에서 모은 것이다. 규칙만 바뀌면 면만 새로 잰다 */
  async molds(stopped: () => boolean): Promise<MoldsFound | null> {
    const [{ moldsIn }, { readMolds }] = await Promise.all([import('./moldjobs'), import('./moldbook')]);
    const set = this.moldSet ?? readMolds();
    const key = JSON.stringify(set);
    if (this.molding?.key === key) return this.molding.found;
    const found = await moldsIn(this.host, stopped, this, set, this.molding?.found);
    if (found) this.molding = { key, found };
    return found;
  }
  /** 물량 내역서에 적을 것: 거푸집의 줄도 적기로 했으면 그것까지(101차) */
  async billed(stopped: () => boolean, soil = true): Promise<BillFound | null> {
    const own = await this.bill(stopped);
    if (!own) return own;
    const parts = [...own.parts];
    if ((this.moldSet ?? (await import('./moldbook')).readMolds()).bill) {
      const molds = await this.molds(stopped);
      if (!molds) return null;
      parts.push(...molds.parts);
    }
    // 흙(133차)은 부재의 것이 아니라, 부재마다 나누는 공정표와 기성에는 넣지 않는다
    if (soil && (this.digSet ?? (await import('./digbook')).readDigs()).bill) {
      const digs = await this.digs(stopped);
      if (!digs) return null;
      const { soilParts, groundText, gradeSaid } = await import('./soilname');
      const soils = soilParts(digs);
      parts.push(...soils);
      const said = gradeSaid(digs);
      // 켜 두었는데 셈하지 못했으면 말없이 빠뜨리지 않는다. 구덩이의 값을 하나도 넣지 않고 땅고르기만 하는 것은 빠뜨린 것이 아니다
      const { work, lean, gravel, soils: layers } = digs.set;
      const asked = !digs.grade || [work, lean, gravel, layers].some((v) => v !== undefined);
      const dry = asked && (digs.missing.length > 0 || digs.broken || digs.short !== undefined || !!digs.blind || !!digs.lost);
      if (dry || said || digs.pit || soils.length) return { ...own, parts, ...(dry ? { dry: true as const } : {}), ...(said ? { soilSaid: said } : {}), ...(digs.pit || soils.length ? { groundAt: groundText(digs, this.host.index.lengthUnit.toMetre), ...(digs.earth ? { landed: true as const } : {}) } : {}) };
    }
    return parts.length > own.parts.length ? { ...own, parts } : own;
  }
  /** 배관과 덕트와 기구의 물량(94차) */
  async services(stopped: () => boolean): Promise<ServicesFound | null> {
    return (this.piping ??= await (await import('./servicejobs')).servicesFound(this.host, stopped));
  }
  /** 설비가 벽과 바닥과 보를 지나는 자리들(100차 구멍 도면) */
  async holes(stopped: () => boolean): Promise<HolesFound | null> {
    return (this.piercing ??= await (await import('./holejobs')).holesIn(this.host, stopped));
  }
  /** 방마다의 전개도(89차): 문과 창과 벽의 번호는 여기서 센 것이다 */
  async interiors(stopped: () => boolean): Promise<InteriorsFound | null> {
    return (this.facing ??= await (await import('./interiorjobs')).interiorsIn(this.host, stopped, (_, s) => this.joinery(s), () => this.walls(stopped)));
  }
}

/** 층 평면에 고르는 것(78차): 절단 높이 위의 설비, 방 안의 치수, 설비의 크기와 높이(79차 — 설비도 함께 그린다), 문과 창의 번호(80차) */
export interface PlanMore {
  ceiling?: boolean;
  inside?: boolean;
  tags?: boolean;
  marks?: boolean;
  /** 벽의 번호(83차) */
  walls?: boolean;
  /** 기둥과 보의 번호(86차) */
  frames?: boolean;
  /** 바닥과 지붕과 천장의 번호(88차) */
  decks?: boolean;
  /** 전개도의 표시(89차) */
  interiors?: boolean;
  /** 계단의 번호(96차) */
  stairs?: boolean;
  /** 나가는 길(96차) */
  ways?: boolean;
}
/** 화면에 켜 둔 도면을 DXF로(sized면 치수까지) */
export async function jobDxf(host: CutHost, job: DxfJob, layered: boolean, sized: boolean, stopped: () => boolean, more: PlanMore = {}): Promise<{ text: string; counts: DrawingCounts } | null> {
  const marks = more.marks && job.symbols ? await joineryIn(host, stopped) : undefined;
  const walls = more.walls && job.symbols ? typesOf(host, await new Counted(host).walls(stopped)) : undefined;
  const frames = more.frames && job.symbols ? framedOf(await new Counted(host).frames(stopped)) : undefined;
  const decks = more.decks && job.symbols ? framedOf(await new Counted(host).decks(stopped)) : undefined;
  const views = more.interiors && job.symbols ? await new Counted(host).interiors(stopped) : undefined;
  const stairs = more.stairs && job.symbols ? await new Counted(host).stairs(stopped) : undefined;
  const ways = more.ways && job.symbols ? await new Counted(host).ways(stopped) : undefined;
  return stopped() ? null : cutDxf(...waysOf(host, job, layered, stopped), sized, floorsIn(host), more.ceiling || more.tags, more.inside, more.tags, marksOf(marks), walls, frames, decks, views, { stairs, ways });
}
/** 벽 종류표와 같은 벽의 번호(83차). 해석이 멈췄으면 null */
const typesOf = (host: CutHost, found: WallsFound | null): WallMarkSource | null => found && { of: found.survey.of, gone: found.survey.gone, gate: (id) => (fileOf(id) ? host.over!.gateOf(id) : gateOf(host.tree, id)) };
/** 기둥 · 보 일람표(86차)나 바닥 · 지붕 · 천장 종류표(88차)와 같은 번호. 해석이 멈췄으면 null */
const framedOf = <K>(found: { survey: { of: ReadonlyMap<ExpressId, K> }; owner: ReadonlyMap<ExpressId, ExpressId> } | null): { of: ReadonlyMap<ExpressId, K>; owner: ReadonlyMap<ExpressId, ExpressId> } | null => found && { of: found.survey.of, owner: found.owner };
/** 도면에 줄 번호들. 켜지 않았으면 undefined, 해석이 멈췄으면 null */
const marksOf = (found: JoineryFound | null | undefined): MarkSource | null | undefined => found && { of: found.survey.of, owner: found.owner };

/** 화면에 켜 둔 층 평면에 설비 요소가 있는지(78차 — 그릴 것이 없을 때 천장 설비를 켜 보라고 말하려고) */
export async function servicesIn(host: CutHost, job: DxfJob): Promise<boolean> {
  const [scene, include, , , , symbols, above] = waysOf(host, job, false, () => false);
  if (!symbols) return false;
  const by = new Map<number, ExpressId[]>();
  for (const [id, { bbox }] of scene.products) if (include(id) || (above?.include(id) && hangsIn(bbox, above.floor(id), job.cut.z - PLAN_CUT_HEIGHT, PLAN_CUT_HEIGHT, above.top))) by.get(fileOf(id))?.push(ownId(id)) ?? by.set(fileOf(id), [ownId(id)]);
  for (const [file, ids] of by) if ((await symbols(Uint32Array.from(ids), file))?.services?.length) return true;
  return false;
}

/** PDF의 쪽이 될 수 있는 도면 하나 */
export interface SheetPick {
  job: DxfJob;
  /** 층 평면이면 바닥의 높이(m)와 그 층(90차 — 앞 판에서 짝인 층을 찾는다) */
  floor?: number;
  storey?: ExpressId;
  /** 입면도를 본 각(90차) */
  turn?: number;
  /** 건물마다의 번호(층 평면만): 같은 건물의 층은 종이의 같은 자리에 놓는다 */
  house?: number;
  /** 창을 열 때 골라 둘지 */
  on: boolean;
  /** 화면에 켜 둔 도면이 아니다 */
  other: boolean;
  /** 이 층에서 사용자가 따로 숨겨 뺀 요소의 수(켜지 않은 층만) */
  hidden: number;
  draw: (layered: boolean, stopped: () => boolean, ceiling?: boolean, marks?: boolean, walls?: boolean, frames?: boolean, decks?: boolean, interiors?: boolean, stairs?: boolean, ways?: boolean) => Promise<Drawing | null>;
}
/** 화면의 상태: 켜 둔 층 평면의 층, 고른 것이나 찾은 것만 보는 중인지, 도면을 돌린 각, 층마다 그릴 격자 */
export interface CutView {
  planned: ExpressId | null;
  narrow: boolean;
  turn: number;
  grids: (s: ModelIndexData['storeys'][number]) => GridLines[];
}

/**
 * 쪽이 될 수 있는 도면들을 쪽의 차례대로: 건물마다 낮은 층부터, 끝에 단면. now는 화면에 켜 둔 층 평면이나 단면(없으면 null), sure면 now를 골라 두고 아니면 층을 모두 골라 둔다.
 * counted는 번호를 세는 곳(표도 함께 넣는 도면 묶음이 나눠 쓴다 — 84차).
 * lost는 바닥 높이를 알 수 없어 층 평면으로 자를 수 없는 층의 수
 */
export function sheetPicks(host: CutHost, view: CutView, now: DxfJob | null, sure: boolean, counted = new Counted(host)): { picks: SheetPick[]; lost: number } {
  const { index, tree, builder, vis } = host;
  const { storeys, shift, lengthUnit } = index;
  const floors = floorsIn(host);
  const houseOf = hallsIn(tree);
  const list = storeys.filter((s) => Number.isFinite(planCutZ(s, shift))).map((s) => ({ s, house: houseOf(s.id) }));
  const many = new Set(list.map((x) => x.house)).size > 1;
  list.sort((a, b) => a.house - b.house || a.s.elevation - b.s.elevation);
  const picks = list.map(({ s, house }): SheetPick => {
    const here = !!now?.symbols && s.id === view.planned;
    const n = tree.nodeOf(s.id);
    const own: Own | undefined = here ? undefined : { storey: s, ids: new Set(n >= 0 ? tree.subtreeIds(n) : [s.id]), narrow: view.narrow };
    const job = here ? now : planJob(planCutZ(s, shift), s.name || `#${s.id}`, shift, lengthUnit.toMetre, view.narrow ? undefined : storeyAbove(index, tree, s.id), view.grids(s), view.turn);
    return {
      job: many && house >= 0 ? { ...job, title: { ...job.title, storey: `${tree.label(house)} · ${job.title.storey}` } } : job,
      floor: s.elevation,
      storey: s.id,
      house,
      on: sure ? here : true,
      other: !here,
      hidden: own ? [...vis.hidden].filter((id) => own.ids.has(id) && builder.products.has(id) && !vis.classHidden(id)).length : 0,
      draw: async (layered, stopped, ceiling, marked, typed, framed, decked, faced, climbed, walked) => {
        const marks = marked ? await counted.joinery(stopped) : undefined;
        const walls = typed ? typesOf(host, await counted.walls(stopped)) : undefined;
        const frames = framed ? framedOf(await counted.frames(stopped)) : undefined;
        const decks = decked ? framedOf(await counted.decks(stopped)) : undefined;
        const views = faced ? await counted.interiors(stopped) : undefined;
        const stairs = climbed ? await counted.stairs(stopped) : undefined;
        const ways = walked ? await counted.ways(stopped) : undefined;
        return stopped() ? null : drawCut(...waysOf(host, job, layered, stopped, own), floors, ceiling, marksOf(marks), walls, frames, decks, views, { stairs, ways });
      },
    };
  });
  if (now && !now.symbols) picks.push({ job: now, on: sure, other: false, hidden: 0, draw: (layered, stopped) => drawCut(...waysOf(host, now, layered, stopped), floors) });
  return { picks, lost: storeys.length - list.length };
}
