/**
 * 물량을 세는 표들이 함께 쓰는 겹침 셈(88차에 framejobs.ts에서 옮김, 순수 — DOM 없음): 꼭 같은 자리에 두 번 적은 것을 찾고, 남은 것끼리 겹쳐 두 번 더해진 부피를 낸다. 기둥 · 보 일람표(86차)와 바닥 · 지붕 · 천장 종류표와 물량 내역서(93차)가 쓴다.
 *
 * - 같은 것: 겹친 부피가 두 쪽 다의 99%를 넘는 둘. 개구부를 한쪽에만(또는 서로 다르게) 낸 둘은, 상자와 개구부를 메운 부피가 같고 둘을 합친 부피가 그 메운 부피를 넘지 않으면 같은 것이다(93차 — 구조 파일의 판에는 작은 구멍이 없다)
 * - 부피가 없는 것(면만 적은 판, 닫히지 않은 형상)은 상자와 넓이와 넓이의 가운데와 보는 쪽이 같으면 같은 것이다(93차)
 */
import type { ExpressId } from '../contracts';
import { soup } from './clashgeom';
import { lapVolumes, volumeOf } from './lapvolume';
import type { Paced } from './plancut';
import { byNumber, type Turn } from './turns';

/** 같은 것으로 보는, 겹친 부피의 몫 */
const TWIN = 0.99;
/** 같은 자리로 보는 차이(m) */
const NEAR = 1e-3;

export interface Lapping {
  id: ExpressId;
  shape: { solids: readonly Float64Array[]; at: readonly number[] };
  /** 개구부를 메운 부피(m³). 없으면 겹친 부피만 본다 */
  full?: number;
  /** 부피가 없는 것 */
  open?: boolean;
}
type Box = Float64Array;
const alike = (a: ArrayLike<number>, b: ArrayLike<number>, tol: number): boolean => {
  for (let k = 0; k < a.length; k++) if (Math.abs(a[k]! - b[k]!) > tol) return false;
  return true;
};

/** 면들의 넓이, 넓이의 가운데, 위를 보게 돌린 법선의 합 */
function leaf(solids: readonly Float64Array[]): { area: number; mid: number[]; way: number[] } {
  let area = 0;
  const [mid, way] = [[0, 0, 0], [0, 0, 0]];
  for (const P of solids)
    for (let o = 0; o < P.length; o += 9) {
      const [ax, ay, az, bx, by, bz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
      const n = [(ay * bz - az * by) / 2, (az * bx - ax * bz) / 2, (ax * by - ay * bx) / 2];
      const a = Math.hypot(...n);
      area += a;
      for (let k = 0; k < 3; k++) {
        mid[k]! += (a * (P[o + k]! + P[o + 3 + k]! + P[o + 6 + k]!)) / 3;
        way[k]! += n[2]! < 0 ? 0 - n[k]! : n[k]!;
      }
    }
  return { area, mid: mid.map((v) => v / (area || 1)), way: way.map((v) => v / (area || 1)) };
}

/** 겹친 부피. 같은 자리의 것을 먼저 찾아 turn이 뒤인 것을 빼고 남은 것끼리 다시 셈한다 */
export function* laps(all: readonly Lapping[], turn: Turn = byNumber): Paced<{ gone: Set<ExpressId>; lap: number }> {
  const bodies: { id: ExpressId; volume: number; full?: number | undefined; solids: ReturnType<typeof soup>[]; box: Box }[] = [];
  const leaves: ({ id: ExpressId; box: Box } & ReturnType<typeof leaf>)[] = [];
  for (const { id, shape: { solids, at }, full, open } of all) {
    if (!solids.length) continue;
    yield;
    const list = solids.map((P) => soup(P.map((v, i) => v + at[i % 3]!)));
    const box = list.reduce((m, s) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, s.box[k]!)), new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]));
    if (open) leaves.push({ id, box, ...leaf(list.map((s) => s.P)) });
    else bodies.push({ id, volume: list.reduce((v, x) => v + volumeOf(x.P), 0), full, solids: list, box });
  }
  const gone = new Set<ExpressId>();
  const later = (a: ExpressId, b: ExpressId): ExpressId => (turn(a, b) < 0 ? b : a);
  const twin = (a: (typeof bodies)[number], b: (typeof bodies)[number], volume: number): boolean =>
    volume >= TWIN * Math.max(a.volume, b.volume) ||
    (!!a.full && !!b.full && Math.abs(a.full - b.full) <= (1 - TWIN) * a.full && alike(a.box, b.box, NEAR) && a.volume + b.volume - volume <= (2 - TWIN) * Math.max(a.full, b.full));
  const run = function* (list: typeof bodies, twins: boolean): Paced<number> {
    if (list.length < 2) return 0;
    const g = lapVolumes(list.length, new Float64Array(list.flatMap((b) => [...b.box])), function* (i) {
      return { shape: list[i]!, at: [0, 0, 0] as const };
    }, { kin: () => 0, ...(twins ? { pair: ({ a, b, volume }) => void (twin(list[a]!, list[b]!, volume) && gone.add(later(list[a]!.id, list[b]!.id))) } : {}) });
    for (;;) {
      const r = g.next();
      if (r.done) return r.value.volume.reduce((s, v) => s + v, 0);
      yield;
    }
  };
  // 상자의 왼쪽 끝이 1 mm 안인 것끼리만 견준다
  leaves.sort((a, b) => a.box[0]! - b.box[0]! || a.id - b.id);
  for (const [i, a] of leaves.entries())
    for (let j = i + 1; j < leaves.length && leaves[j]!.box[0]! - a.box[0]! <= NEAR; j++) {
      yield;
      const b = leaves[j]!;
      if (alike(a.box, b.box, NEAR) && Math.abs(a.area - b.area) <= NEAR * a.area && alike(a.mid, b.mid, NEAR) && alike(a.way, b.way, NEAR)) gone.add(later(a.id, b.id));
    }
  const lap = yield* run(bodies, true);
  const left = bodies.filter((b) => !gone.has(b.id));
  return { gone, lap: left.length < bodies.length ? yield* run(left, false) : lap };
}
