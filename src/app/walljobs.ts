/**
 * 벽 종류표와 평면의 벽 번호에 쓸 벽들을 모은다(83차, 순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일의 벽에 든 층을 짝지어 재고 묶는다. 앱은 그것을 고를 때만 받는다. 재는 셈은 wallgauge.ts, 묶는 것은 walltypes.ts
 */
import type { ExpressId, WallList } from '../contracts';
import { floorsBy, type CutHost } from './cutjobs';
import { pacer } from './dxf';
import { cutMesh, drawnId, fileOf, planElements } from './plancut';
import { turnOf } from './turns';
import type { Seg } from './walldims';
import { gaugeWalls, type WallIn } from './wallgauge';
import { surveyWalls, type WallSurvey } from './walltypes';

/** 모든 벽(83차). mute는 해석이 멈춰 세지 못한 겹친 파일의 이름들, curtains는 커튼월의 수, area · volume은 처음 연 파일의 단위 */
export interface WallsFound {
  survey: WallSurvey;
  area: WallList['areaUnit'];
  volume: WallList['volumeUnit'];
  curtains: number;
  mute: readonly string[];
  /** 모은 벽과 형상(109차 벽 나눔도) */
  walls: readonly WallIn[];
}
/** 벽이 아니면서 건물을 두르는 것 */
const FENCE = /^Ifc(Column|CurtainWall|Window|Door|Plate|Member)/;

/** 처음 연 파일과 보이는 겹친 파일의 벽을 모두 재고 묶는다. 창호표처럼 숨기기 · 격리와 상관없다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function wallsIn(host: CutHost, stopped: () => boolean): Promise<WallsFound | null> {
  const { builder, client, tree } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const watch = { stopped };
  const [own, more] = await Promise.all([client.walls(watch).catch(() => null), over ? over.walls(watch) : []]);
  if (!own || stopped()) return null;
  const lists: (WallList | null)[] = [own, ...more];
  const floorOf = floorsBy(host, over);
  const walls = lists.flatMap((l, f) => (l?.walls ?? []).map(({ shape, ...fact }): WallIn => ((id) => ({ id, fact, shape, floor: floorOf(id) }))(drawnId(f, fact.id))));
  const scene = over ? over.scene(builder) : builder;
  const className = (id: ExpressId): string => (fileOf(id) ? over!.className(id) : ((n) => (n >= 0 ? tree.className(n) : ''))(tree.nodeOf(id)));
  let round: ReturnType<typeof planElements> | undefined;
  const turn = await turnOf({ client, ...(over ? { over } : {}) }, walls.map((w) => w.id));
  const gauges = await pacer(() => !stopped())(gaugeWalls(walls, ({ z }): Seg[] => {
    const out: number[] = [];
    for (const e of (round ??= planElements(scene.products, scene.meshes, (id) => FENCE.test(className(id)), className))) if (e.bbox![2]! < z + 1.2 && e.bbox![5]! > z + 1.2) for (const m of e.meshes) cutMesh(m, z + 1.2, out);
    return Array.from({ length: out.length / 4 }, (_, i): Seg => [[out[i * 4]!, out[i * 4 + 1]!], [out[i * 4 + 2]!, out[i * 4 + 3]!]]);
  }, turn));
  return gauges && {
    walls,
    survey: surveyWalls(walls, gauges),
    area: own.areaUnit,
    volume: own.volumeUnit,
    curtains: lists.reduce((n, l) => n + (l?.curtains ?? 0), 0),
    mute: over ? over.names.filter((_, i) => !more[i]) : [],
  };
}
