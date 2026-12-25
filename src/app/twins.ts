/**
 * 물량을 세는 표들이 함께 쓰는 겹침 셈(88차에 framejobs.ts에서 옮김, 순수 — DOM 없음): 꼭 같은 자리에 두 번 적은 것을 찾고, 남은 것끼리 겹쳐 두 번 더해진 부피를 낸다. 기둥 · 보 일람표(86차)와 바닥 · 지붕 · 천장 종류표가 쓴다
 */
import type { ExpressId } from '../contracts';
import { soup } from './clashgeom';
import { lapVolumes, volumeOf } from './lapvolume';
import type { Paced } from './plancut';

/** 같은 것으로 보는, 겹친 부피의 몫 */
const TWIN = 0.99;

/** 겹친 부피. 같은 자리의 것을 먼저 찾아 빼고 남은 것끼리 다시 셈한다 */
export function* laps(all: readonly { id: ExpressId; shape: { solids: readonly Float64Array[]; at: readonly number[] } }[]): Paced<{ gone: Set<ExpressId>; lap: number }> {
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
