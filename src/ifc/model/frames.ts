/**
 * 기둥 · 보 일람표(86차)에 쓸 기둥(IfcColumn)과 보(IfcBeam)에 적힌 것: 타입의 이름, 재질, 수량. 형상은 src/worker/quantity.ts가 함께 주고, 단면과 길이를 재는 것은 src/app/framegauge.ts, 묶는 것은 src/app/frametypes.ts다.
 *
 * 근거(buildingSMART IFC4 ADD2 TC1):
 * - 「Pset_ColumnCommon」(86차에 읽음): Reference는 이 프로젝트에서 그 종류를 부르는 이름이다(보기 「A-1」). 보의 Pset_BeamCommon도 같은 이름의 속성이다
 * - 「Qto_BeamBaseQuantities」(86차에 읽음): Length는 파내거나 가공한 데를 셈에 넣지 않은 전체 길이, CrossSectionArea는 단면의 넓이, GrossVolume은 가공과 개구부를 빼지 않은 것, NetVolume은 뺀 것이다. 기둥의 세트도 뜻이 같다(67차에 읽음)
 * - 다른 기둥이나 보를 이루는 부품인 것은 따로 세지 않는다. 제 형상이 없으면 부품들의 형상이 그 부재다
 */
import type { EntityStore, FrameFact, FrameSaid } from '../../contracts';
import { materialSet } from './materialform';
import { propEntry } from './psets';
import { wholeOf } from './spatial';
import { typeObjectOf } from './types';
import { modelUnits } from './units';
import { idsOf, isA, nameOf, textAttr } from './util';

const SAID: Readonly<Record<keyof FrameSaid, readonly [name: string, unit: string]>> = {
  long: ['Length', 'LENGTHUNIT'],
  area: ['CrossSectionArea', 'AREAUNIT'],
  gross: ['GrossVolume', 'VOLUMEUNIT'],
  volume: ['NetVolume', 'VOLUMEUNIT'],
};

export function frameFacts(store: EntityStore): FrameFact[] {
  const { length, area, volume } = modelUnits(store);
  const whole = wholeOf(store);
  const scale: Readonly<Record<string, number>> = { LENGTHUNIT: length.toSI, AREAUNIT: area.toSI, VOLUMEUNIT: volume.toSI };
  const list = (['IfcColumn', 'IfcBeam'] as const).flatMap((cls) => [...idsOf(store, cls)].map((id) => ({ id, beam: cls === 'IfcBeam' })));
  return list.filter(({ id }) => !whole(id).some((w) => isA(store, w, 'IfcColumn') || isA(store, w, 'IfcBeam'))).map(({ id, beam }): FrameFact => {
    const name = beam ? 'Beam' : 'Column';
    const said: FrameSaid = {};
    for (const [key, [quantity, unit]] of Object.entries(SAID) as [keyof FrameSaid, readonly [string, string]][]) {
      const e = [`Qto_${name}BaseQuantities`, 'BaseQuantities'].reduce((m, set) => m ?? propEntry(store, id, set, quantity), undefined as ReturnType<typeof propEntry>);
      if (e && e.unitType === unit && e.norm! > 0) said[key] = e.norm! * (e.scale?.toSI ?? scale[unit]!);
    }
    return {
      id,
      beam,
      type: (nameOf(store, typeObjectOf(store, id)) || textAttr(store, id, 'ObjectType')).trim(),
      reference: (propEntry(store, id, `Pset_${name}Common`, 'Reference')?.label ?? '').trim(),
      materials: [...(materialSet(store, id) ?? [])],
      said,
    };
  });
}
