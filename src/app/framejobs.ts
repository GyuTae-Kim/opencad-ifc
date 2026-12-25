/**
 * 기둥 · 보 일람표와 평면의 번호에 쓸 기둥과 보를 모은다(86차, 순수 — DOM 없음): 처음 연 파일과 보이는 겹친 파일의 것에 든 층을 짝지어 묶는다. 앱은 그것을 고를 때만 받는다. 재는 것은 모델 워커(framegauge.ts), 묶는 것은 frametypes.ts.
 *
 * - 꼭 같은 자리에 두 번 적은 것(겹친 부피가 두 쪽 다 99%를 넘는 것 — 구조 파일과 건축 파일에 함께 든 기둥)은 앞의 것 하나만 센다
 * - 결정(2026-12-25): 부재끼리 겹친 데(기둥 속까지 그린 보의 끝, 끝까지 그린 두 보의 귀)는 빼지 않고, 두 번 더해진 부피를 셈해 말한다. 벽(83차)과 달리 이음을 어느 쪽에 셈할지가 구조마다 다르고(철골의 보는 제 길이가 재단 길이다),
 *   명세의 Length와 NetVolume도 다른 부재에 묻힌 데를 말하지 않는다
 */
import type { ExpressId, FrameList } from '../contracts';
import { soup } from './clashgeom';
import { floorsBy, type CutHost } from './cutjobs';
import { pacer } from './dxf';
import { surveyFrames, type FrameIn, type FrameSurvey } from './frametypes';
import { lapVolumes, volumeOf } from './lapvolume';
import { drawnId, fileOf, type Paced } from './plancut';

/** 모든 기둥과 보. owner는 부품에서 그 기둥이나 보로(제 것도), twins는 같은 자리에 적혀 세지 않은 것의 수, lap은 부재끼리 겹쳐 두 번 더해진 부피(m³), members는 넣지 않은 다른 부재(IfcMember)의 수, mute는 해석이 멈춘 겹친 파일의 이름들 */
export interface FramesFound {
  survey: FrameSurvey;
  owner: ReadonlyMap<ExpressId, ExpressId>;
  twins: number;
  lap: number;
  members: number;
  area: FrameList['areaUnit'];
  volume: FrameList['volumeUnit'];
  mute: readonly string[];
}
/** 같은 것으로 보는, 겹친 부피의 몫 */
const TWIN = 0.99;

/** 겹친 부피. 같은 자리의 것을 먼저 찾아 빼고 남은 것끼리 다시 셈한다 */
function* laps(all: readonly FrameIn[]): Paced<{ gone: Set<ExpressId>; lap: number }> {
  const bodies: { id: ExpressId; volume: number; solids: ReturnType<typeof soup>[]; box: Float64Array }[] = [];
  for (const { id, shape: { solids, at } } of all) {
    if (!solids.length) continue;
    yield;
    const list = solids.map((P) => soup(P.map((v, i) => v + at[i % 3]!)));
    bodies.push({ id, volume: list.reduce((v, x) => v + volumeOf(x.P), 0), solids: list, box: list.reduce((m, s) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, s.box[k]!)), new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity])) });
  }
  const gone = new Set<ExpressId>();
  const run = function* (list: typeof bodies, twins: boolean): Paced<number> {
    if (list.length < 2) return 0;
    const g = lapVolumes(list.length, new Float64Array(list.flatMap((b) => [...b.box])), function* (i) {
      return { shape: list[i]!, at: [0, 0, 0] as const };
    }, { kin: () => 0, ...(twins ? { pair: ({ a, b, volume }) => void (volume >= TWIN * Math.max(list[a]!.volume, list[b]!.volume) && gone.add(Math.max(list[a]!.id, list[b]!.id))) } : {}) });
    for (;;) {
      const r = g.next();
      if (r.done) return r.value.volume.reduce((s, v) => s + v, 0);
      yield;
    }
  };
  const lap = yield* run(bodies, true);
  return { gone, lap: gone.size ? yield* run(bodies.filter((b) => !gone.has(b.id)), false) : lap };
}

/** 처음 연 파일과 보이는 겹친 파일의 기둥과 보를 모두 묶는다. 벽 종류표처럼 숨기기 · 격리와 상관없다. 그만두었거나 처음 연 파일의 해석이 멈췄으면 null */
export async function framesIn(host: CutHost, stopped: () => boolean): Promise<FramesFound | null> {
  const { client, tree } = host;
  const over = host.over?.names.length ? host.over : undefined;
  const watch = { stopped };
  const [own, more] = await Promise.all([client.frames(watch).catch(() => null), over ? over.frames(watch) : []]);
  if (!own || stopped()) return null;
  const lists: (FrameList | null)[] = [own, ...more];
  const floorOf = floorsBy(host, over);
  const all = lists.flatMap((l, f) => (l?.frames ?? []).map(({ shape, ...fact }): FrameIn => ((id) => ({ id, fact, shape, floor: floorOf(id) }))(drawnId(f, fact.id))));
  const met = await pacer(() => !stopped())(laps(all));
  if (!met) return null;
  const owner = new Map<ExpressId, ExpressId>();
  for (const { id } of all) {
    const n = fileOf(id) ? -1 : tree.nodeOf(id);
    for (const p of fileOf(id) ? over!.partsOf(id) : n >= 0 ? tree.subtreeIds(n) : [id]) owner.set(p, id);
  }
  return {
    survey: surveyFrames(all.filter((f) => !met.gone.has(f.id))),
    owner,
    twins: met.gone.size,
    lap: met.lap,
    members: lists.reduce((n, l) => n + (l?.members ?? 0), 0),
    area: own.areaUnit,
    volume: own.volumeUnit,
    mute: over ? over.names.filter((_, i) => !more[i]) : [],
  };
}
