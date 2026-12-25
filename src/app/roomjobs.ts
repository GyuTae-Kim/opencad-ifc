/**
 * 방 마감표에 쓸 방들을 모은다(82차, 순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일의 방에 파일에 적힌 것과 형상과 든 층을 짝지어 잰다. 앱은 표를 고를 때만 받는다(roomdlg.ts). 재는 셈은 roomgauge.ts, 문과 창은 cutjobs.ts joineryIn
 */
import type { ExpressId, FloorSaid, RoomList } from '../contracts';
import { floorsBy, joineryIn, type CutHost } from './cutjobs';
import { pacer } from './dxf';
import type { JoinerySurvey } from './joinery';
import { drawnId, fileOf, planElements, type CutElement } from './plancut';
import { gaugeRooms, loneRooms, type RoomGauge, type RoomIn, type Shell } from './roomgauge';

/** 모든 방(82차 — 마감표). survey는 문과 창의 번호, twins는 다른 파일이 같은 자리에 적어 뺀 방의 수, parted · gross는 부분으로 나눠 적었거나 연면적을 적은 것이라 뺀 방의 수 */
export interface RoomsFound {
  rooms: readonly RoomIn[];
  gauges: ReadonlyMap<ExpressId, RoomGauge>;
  survey: JoinerySurvey;
  /** 처음 연 파일의 넓이 단위 */
  area: RoomList['areaUnit'];
  twins: number;
  parted: number;
  gross: number;
  mute: readonly string[];
  /** 층마다 파일에 적힌 넓이(91차) */
  levels: readonly { id: ExpressId; said: FloorSaid }[];
  /** 드나드는 층이라고 적힌 층들(96차) */
  entrances: readonly ExpressId[];
}
/** 재며 담아 둘 것(89차 — 전개도): 방마다의 면, 방이 아닌 모든 요소, 문과 창을 이루는 부품에서 그 문이나 창으로 */
export interface Around {
  shells: Map<ExpressId, Shell>;
  all: CutElement[];
  owner: ReadonlyMap<ExpressId, ExpressId>;
}
/** 처음 연 파일과 보이는 겹친 파일의 방을 모두 잰다. 창호표처럼 숨기기 · 격리와 상관없다. joinery는 문과 창을 세는 법(84차 — 도면 묶음은 한 번 센 것을 나눠 쓴다). 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function roomsIn(host: CutHost, stopped: () => boolean, joinery: typeof joineryIn = joineryIn, around?: Around): Promise<RoomsFound | null> {
  const { builder, client, tree } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const [own, more] = await Promise.all([client.rooms().catch(() => null), over ? over.rooms() : []]);
  if (!own || stopped()) return null;
  const lists: (RoomList | null)[] = [own, ...more];
  const total = (key: 'parted' | 'gross'): number => lists.reduce((n, l) => n + (l?.[key] ?? 0), 0);
  const base = { area: own.areaUnit, parted: total('parted'), gross: total('gross'), levels: lists.flatMap((l, f) => (l?.floors ?? []).map(({ id, said }) => ({ id: drawnId(f, id), said }))), entrances: lists.flatMap((l, f) => (l?.entrances ?? []).map((id) => drawnId(f, id))), mute: over ? over.names.filter((_, i) => !more[i]) : [] };
  const facts = lists.flatMap((l, f) => (l?.rooms ?? []).map((fact) => ({ id: drawnId(f, fact.id), fact })));
  const none: JoinerySurvey = { kinds: [], of: new Map(), floors: [], tagged: {}, twins: 0 };
  if (!facts.length) return { ...base, rooms: [], gauges: new Map(), survey: none, twins: 0 };
  // 문과 창을 묻지 못했으면 벽에서 뺄 것을 알 수 없다
  const found = await joinery(host, stopped);
  if (!found) return null;
  const floorOf = floorsBy(host, over);
  const scene = over ? over.scene(builder) : builder;
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  const wanted = new Set(facts.map((r) => r.id));
  const all = planElements(scene.products, scene.meshes, (id) => wanted.has(id) || className(id) !== 'IfcSpace', className);
  const shapes = new Map(all.map((e) => [e.id, e]));
  const every = facts.map(({ id, fact }): RoomIn => ({ id, fact, shape: shapes.get(id) ?? null, floor: floorOf(id) }));
  const rooms = loneRooms(every);
  const holes = lists.flatMap((l, f) => (l?.holes ?? []).map((h) => ({ points: h.points, wall: shapes.get(drawnId(f, h.wall)) ?? null, empty: !h.fills })));
  const gauges = await pacer(() => !stopped())(gaugeRooms(rooms, found.survey.of, holes, all, around?.shells));
  if (around) (around.all = all.filter((e) => !wanted.has(e.id))), (around.owner = found.owner);
  return gauges && { ...base, rooms, gauges, survey: found.survey, twins: every.length - rooms.length };
}
