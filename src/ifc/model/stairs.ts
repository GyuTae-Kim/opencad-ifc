/**
 * 계단 상세도(92차)에 쓸 계단(IfcStair)과 경사로(IfcRamp)와 그것을 이루는 오르는 부분(IfcStairFlight · IfcRampFlight)에 적힌 것: 이름, 단의 수와 높이와 너비. 형상에서 재는 것은 화면 쪽(src/app/stairgauge.ts)이다.
 *
 * 근거(buildingSMART IFC4.3 — 92차에 읽음):
 * - 「IfcStairFlight」: NumberOfRisers · NumberOfTreads · RiserHeight · TreadLength 속성은 더 쓰지 말고 Pset_StairFlightCommon의 같은 값을 적는다. 이 판 앞의 파일은 속성에 적으므로 둘 다 읽는다(속성이 먼저). IFC2X3의 이름은 NumberOfRiser다
 * - 「Pset_StairFlightCommon」: NumberOfRiser · NumberOfTreads는 모두의 수, RiserHeight는 한 디딤면에서 다음 디딤면까지의 높이, TreadLength는 한 디딤판의 앞에서 다음 디딤판의 앞까지의 수평 거리(걷는 선에서),
 *   Headroom은 지금 설계의 머리 위 높이다. 형상과 다르면 형상이 앞선다. Pset_StairCommon에도 같은 이름의 단의 수 · 높이 · 너비가 있다
 */
import type { EntityStore, ExpressId, StairFact, StairSaid } from '../../contracts';
import { propEntry } from './psets';
import { wholeOf } from './spatial';
import { modelUnits } from './units';
import { attrAny, idsOf, isA, nameOf, numOf } from './util';

const COUNTS = { risers: ['NumberOfRisers', 'NumberOfRiser'], treads: ['NumberOfTreads'] } as const;
const LENGTHS = { rise: ['RiserHeight'], going: ['TreadLength'], head: ['Headroom'] } as const;

export function stairFacts(store: EntityStore): StairFact[] {
  const { toMetre, length } = modelUnits(store);
  const whole = wholeOf(store);
  return (['IfcStair', 'IfcRamp', 'IfcStairFlight', 'IfcRampFlight'] as const).flatMap((cls) =>
    [...idsOf(store, cls)].map((id): StairFact => {
      const said: StairSaid = {};
      const set = `Pset_${cls.slice(3)}Common`;
      const held = (names: readonly string[]) => names.reduce((m, n) => m ?? propEntry(store, id, set, n), undefined as ReturnType<typeof propEntry>);
      for (const [key, names] of Object.entries(COUNTS) as [keyof typeof COUNTS, readonly string[]][]) {
        const v = numOf(attrAny(store, id, names)) || held(names)?.norm || 0;
        if (v > 0) said[key] = v;
      }
      for (const [key, names] of Object.entries(LENGTHS) as [keyof typeof LENGTHS, readonly string[]][]) {
        const e = held(names);
        const v = numOf(attrAny(store, id, names)) * toMetre || (e?.unitType === 'LENGTHUNIT' ? (e.norm ?? 0) * (e.scale?.toSI ?? length.toSI) : 0);
        if (v > 0) said[key] = v;
      }
      const up: ExpressId = whole(id).filter((w) => isA(store, w, 'IfcStair') || isA(store, w, 'IfcRamp')).at(-1) ?? 0;
      const exit = propEntry(store, id, set, 'FireExit')?.bool;
      return { id, cls, name: nameOf(store, id).trim(), up, said, ...(typeof exit === 'boolean' ? { exit } : {}) };
    }),
  );
}
