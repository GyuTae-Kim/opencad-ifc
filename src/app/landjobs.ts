/**
 * 지금 땅을 얻는다(134차, 순수 — DOM 없음): 넣은 점을 세모로 잇거나, 말로 고른 모형의 지형에서 위에서 보이는 면을 고른다. 무엇으로 보았는지와 구멍과 겹친 면을 함께 낸다. 세모는 landmesh.ts, 셈은 landgauge.ts, 넣은 값은 digbook.ts.
 *
 * - 점의 X와 Y는 파일의 좌표이고 높이는 층의 높이와 같은 기준이다. 측량의 좌표는 X가 북쪽이라, 점들이 건물에서 떨어져 있고 X와 Y를 바꾸면 건물을 덮을 때는 그렇다고 말한다: 바꿔 넣지는 않는다
 * - 지형은 대지(IfcSite) · IfcGeographicElement · IfcEarthworks… 와 그 밖의 것에서 말로 고른 것이다. 점들 밖과 지형의 구멍에서는 땅을 모른다
 */
import type { ExpressId } from '../contracts';
import { patchesOf } from './areagauge';
import { namedIn } from './checkbook';
import { type DigSet, landBy } from './digbook';
import type { Land, Spot } from './landgauge';
import { landOf, spotsIn, type Terrain, terrainOf } from './landmesh';
import { loopsIn, segsOf, type Segs } from './planarea';
import { boxOf } from './shelf';
import type { Surround, Thing } from './surround';

/** 땅을 얻지 못한 까닭 */
export type LandBad = 'line' | 'twice' | 'none' | 'steep';
export interface Ground {
  land: Land;
  by: 'spots' | 'terrain';
  /** 이은 점의 수(점으로 넣었을 때) */
  spots: number;
  /** 지형으로 본 것들 */
  ids: readonly ExpressId[];
  twice: Terrain['twice'];
  /** 지형에 난 구멍들의 수와 넓이 */
  holes: { count: number; area: number };
  /** 땅을 아는 데의 둘레 */
  rim: Segs;
  /** X와 Y를 바꾸면 건물을 덮는다 */
  swapped: boolean;
}
/** 좁은 틈은 구멍으로 세지 않는다(m²) */
const HOLE = 0.01;

/** 지형으로 고른 것들 */
export const terrainIn = (around: Surround, set: DigSet, wordsOn: (t: Thing) => string): Thing[] => (landBy(set) === 'terrain' ? around.things.filter((t) => namedIn(set.terrain!, wordsOn(t))) : []);

/** 기운 땅. 높이 하나로 넣었으면 null */
export function groundIn(around: Surround, set: DigSet, wordsOn: (t: Thing) => string, shift: readonly [number, number], zero: number): Ground | LandBad | null {
  const by = landBy(set);
  if (by !== 'spots' && by !== 'terrain') return null;
  const made = (land: Land, more: Pick<Ground, 'spots' | 'ids' | 'twice'>): Ground => {
    const rim = land.rim();
    const loops = loopsIn(rim);
    const holes = patchesOf(loops).flatMap((p) => p.loops.slice(1)).map((l) => 0 - areaOfLoop(l)).filter((a) => a > HOLE);
    return { land, by, ...more, holes: { count: holes.length, area: holes.reduce((s, a) => s + a, 0) }, rim, swapped: false };
  };
  if (by === 'spots') {
    const got = spotsIn(set.spots!.map(([x, y, z]): Spot => [x - shift[0], y - shift[1], z + zero]));
    if ('twice' in got) return 'twice';
    const land = landOf(got.spots);
    if (!land) return 'line';
    const ground = made(land, { spots: got.spots.length, ids: [], twice: { area: 0, volume: 0, most: 0 } });
    const house = around.things.filter((t) => t.role !== 'etc' && !/^Ifc(Site|Geographic|Earthworks)/.test(t.cls)).reduce<[number, number, number, number]>((b, t) => [Math.min(b[0], t.box[0]!), Math.min(b[1], t.box[1]!), Math.max(b[2], t.box[3]!), Math.max(b[3], t.box[4]!)], [Infinity, Infinity, -Infinity, -Infinity]);
    const covers = (b: readonly number[]): boolean => b[0]! < house[2] && b[2]! > house[0] && b[1]! < house[3] && b[3]! > house[1];
    const flat = set.spots!;
    ground.swapped = house[2] > house[0] && !covers(boxOf(ground.rim)) && covers(boxOf(flat.flatMap(([x, y]) => [y - shift[0], x - shift[1]])));
    return ground;
  }
  const own = terrainIn(around, set, wordsOn);
  if (!own.length) return 'none';
  const got = terrainOf(own.map((t) => around.soup(t)));
  return got ? made(got.land, { spots: 0, ids: [...new Set(own.map((t) => t.of))], twice: got.twice }) : 'steep';
}
const areaOfLoop = (l: readonly number[]): number => {
  const s = segsOf(l);
  let a = 0;
  for (let i = 0; i < s.length; i += 4) a += (s[i]! - s[0]!) * (s[i + 3]! - s[1]!) - (s[i + 2]! - s[0]!) * (s[i + 1]! - s[1]!);
  return a / 2;
};
