/**
 * 땅고르기와 구덩이의 차례(135차, 순수 — DOM 없음): 먼저 고르고 파는지, 먼저 파고 고르는지를 사람이 정하면 겹친 데의 흙을 한 번만 센다. 구덩이는 digjobs.ts, 땅고르기는 gradejobs.ts
 *
 * - 먼저 고르고 파기: 땅고르기는 그대로 두고, 구덩이는 고른 뒤의 땅(그 구역의 높이)에서 판다. 비탈도 거기까지만 오르고 되메우는 것도 거기까지다. 켜는 지금 땅에서 잰 자리 그대로 두되 깎인 만큼은 없고, 돋운 데에는 돋운 흙이 한 켜 더 있다(비탈은 맨 위 켜의 것)
 * - 먼저 파고 고르기: 구덩이는 지금 땅에서 판 그대로이고, 이미 파낸 흙은 깎는 흙과 걷는 겉흙에서 뺀다. 되메우는 것은 고른 뒤의 땅과 겉흙을 걷은 땅 가운데 낮은 데까지다
 * - 온 구덩이의 윗가가 한 구역의 속에 들 때만 셈한다. 비탈이나 두 구역에 걸치면 고른 뒤의 땅이 한 높이가 아니라 셈하지 않고 까닭을 말한다: 그때는 앞의 셈(저마다 지금 땅에서) 그대로이고 더하지 말라고 말한다
 * - 지금 땅이 기울었으면 먼저 파고 고르는 차례는 셈하지 않는다(되메우는 높이가 자리마다 다르다). 먼저 고르는 차례는 켜가 하나일 때만 셈한다(켜의 깊이가 자리마다 다르다)
 * - 일의 양: 구덩이를 한 번 더 셈하는 것
 */
import { type DigSet } from './digbook';
import type { DigsFound } from './digjobs';
import { type GradeFound, settle } from './gradejobs';
import type { Land } from './landgauge';
import { areaOf, outlineOf, type Segs } from './planarea';
import type { Paced } from './plancut';

/** 셈하지 못한 까닭: 구덩이나 땅고르기가 온전하지 않음 · 한 구역에 들지 않음 · 기운 땅의 켜가 둘이 넘음 · 기운 땅에서 먼저 팜 */
export type OrderWhy = 'lack' | 'edge' | 'soils' | 'slope';
export interface DigOrder {
  by: 'grade' | 'pit';
  /** 셈하지 못했으면 그 까닭, 셈했으면 구덩이가 든 구역 */
  why?: OrderWhy;
  zone?: string;
  /** 먼저 팠을 때: 구덩이를 팔 때 이미 나와 깎는 흙과 겉흙에서 뺀 것(m³) */
  cut?: number;
  strip?: number;
}
type Soils = NonNullable<DigSet['soils']>;
/** 켜들에서 위의 by만큼을 걷어 낸 것 */
function shaved(soils: Soils, by: number): Soils {
  let left = by;
  return soils.flatMap((s) => {
    const gone = s.thick === undefined ? 0 : Math.min(left, s.thick);
    left -= gone;
    return s.thick !== undefined && s.thick - gone < 1e-9 ? [] : [{ ...s, ...(s.thick === undefined ? {} : { thick: s.thick - gone }) }];
  });
}
/** 도형이 둘레의 속에 다 드는지 */
function* within(what: Segs, rim: Segs): Paced<boolean> {
  const out = yield* outlineOf([what, rim], (has) => has(0) && !has(1));
  return !!out && areaOf(out) < 1e-3;
}
/** 차례대로 다시 셈한 것. solve는 높이 하나의 땅에서 구덩이를 셈하는 것이고 brim은 되메우는 높이(장면)다 */
export function* ordered(found: DigsFound, grade: GradeFound, set: DigSet, land: Land | undefined, now: number, zero: number, filled: string, solve: (set: DigSet, brim?: number) => Paced<DigsFound>): Paced<DigsFound> {
  const by = set.first!;
  const why = (w: OrderWhy): DigsFound => ((found.order = { by, why: w }), found);
  if (grade.missing.length || grade.lost || grade.lap || grade.none || grade.broken || grade.blind.area || grade.blind.long) return why('lack');
  const bare = set.strip ?? 0;
  const soils = set.soils ?? [];
  if (by === 'grade') {
    if (land && soils.length > 1) return why('soils');
    for (const zone of grade.zones) {
      // 묻히는 것이 그 구역에 있어야 볼 것이 있다
      const one = found.things[0];
      if (one && !(yield* within(boxed(one.box), zone.rim))) continue;
      const { spots: _s, terrain: _t, ...rest } = set;
      const up = zone.z - (now - bare);
      const layers = land || !soils.length ? soils : up > 1e-9 ? [{ name: filled, thick: up, slope: soils[0]!.slope }, ...shaved(soils, bare)] : shaved(soils, now - zone.z);
      const again = yield* solve({ ...rest, soils: layers, ground: zone.z - zero });
      if (!one && !again.things.length) continue;
      if (!again.pit || again.broken || again.blind || again.short !== undefined) return why('lack');
      if (!(yield* within(again.top, zone.rim))) return why('edge');
      grade.pit = 0;
      again.set = set;
      again.order = { by, zone: zone.name };
      for (const c of again.cuts) c.land = land ? land.profile(c.a, c.b) : [[[0, now], [Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), now]]];
      return again;
    }
    return why('edge');
  }
  if (land) return why('slope');
  const { pit, top } = found;
  if (!pit) return why('lack');
  for (const zone of grade.zones) {
    if (!(yield* within(top, zone.rim))) continue;
    const brim = Math.min(now - bare, zone.z);
    const strip = bare ? yield* pit.volume(now - bare, now) : 0;
    const cut = zone.z < now - bare ? yield* pit.volume(zone.z, now - bare) : 0;
    const again = yield* solve(set, brim);
    if (strip === null || cut === null || !again.pit) return why('lack');
    // 그 구역의 깎는 흙과 온 겉흙에서 뺀다
    zone.cut = Math.max(0, zone.cut - cut);
    grade.cut = Math.max(0, grade.cut - cut);
    grade.strip = Math.max(0, grade.strip - strip);
    grade.pit = 0;
    settle(grade, set);
    again.order = { by, zone: zone.name, cut, strip };
    return again;
  }
  return why('edge');
}
const boxed = (b: ArrayLike<number>): Segs => [b[0]!, b[1]!, b[3]!, b[1]!, b[3]!, b[1]!, b[3]!, b[4]!, b[3]!, b[4]!, b[0]!, b[4]!, b[0]!, b[4]!, b[0]!, b[1]!];
