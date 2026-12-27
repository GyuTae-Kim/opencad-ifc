/**
 * 바닥 · 지붕 · 천장 종류표(88차)에 쓸 바닥판(IfcSlab)과 지붕(IfcRoof)과 마감(IfcCovering)에 적힌 것: 어느 갈래인지, 타입의 이름, 켜, 수량. 형상은 src/worker/quantity.ts가 함께 주고, 재는 것은 src/app/deckgauge.ts, 묶는 것은 src/app/decktypes.ts다.
 *
 * - 바닥: 지붕이 아닌 바닥판과 FLOORING 마감. 지붕: PredefinedType이 ROOF이거나 IfcRoof를 이루는 바닥판, 제 형상이나 다른 부품으로 된 IfcRoof, ROOFING 마감. 천장: CEILING 마감. 타입이 정한 PredefinedType이 먼저다(plansymbols.ts kindOf)
 * - 바닥판으로 이룬 IfcRoof는 그 바닥판들을 세고 지붕은 세지 않는다. 지붕에 적힌 수량은 바닥판들의 합과 견준다. 바닥판에 타입의 이름이나 재질이 없으면 지붕의 것을 쓴다
 * - 계단과 경사로를 이루는 바닥판(계단참)은 계단의 것이라 세지 않고 수를 말한다. 다른 바닥판이나 마감을 이루는 부품도 따로 세지 않는다
 *
 * 근거(buildingSMART IFC4 ADD2 TC1):
 * - 「Qto_RoofBaseQuantities」(88차에 읽음): GrossArea는 지붕 바깥 면의 넓이로 지붕판들의 것을 더한 것이고 천창 같은 개구부를 빼지 않는다. NetArea는 뺀 것, ProjectedArea는 개구부를 빼지 않은 것을 땅에 내려 본 것이다
 * - 「Qto_CoveringBaseQuantities」(88차에 읽음): Width는 두께가 고를 때만 적고, GrossArea · NetArea는 방을 보는 면의 넓이로 마감에 난 개구부를 빼지 않은 것 · 뺀 것이다
 * - IFC4.3 「Pset_SlabCommon」의 PitchAngle(115차에 읽음): 지붕의 부품으로 쓴 판이 수평과 이루는 각(IfcPlaneAngleMeasure). 지붕의 부품이 아니면 0으로 적거나 적지 않는다. 그린 형상과 다르면 형상이 앞선다
 * - 「Qto_SlabBaseQuantities」(53차에 읽음): Width · GrossArea · NetArea · NetVolume. Reference는 벽의 것(Pset_WallCommon — 83차에 읽음)과 같은 이름의 속성이다
 */
import type { DeckFact, DeckList, DeckSaid, EntityStore, ExpressId } from '../../contracts';
import { kindOf } from './plansymbols';
import { propEntry } from './psets';
import { wholeOf } from './spatial';
import { modelUnits } from './units';
import { idsOf, isA } from './util';
import { namesIn, saidIn, stuffIn } from './walls';

const SAID: Readonly<Record<keyof DeckSaid, readonly [name: string, unit: string]>> = {
  thick: ['Width', 'LENGTHUNIT'],
  gross: ['GrossArea', 'AREAUNIT'],
  net: ['NetArea', 'AREAUNIT'],
  plan: ['ProjectedArea', 'AREAUNIT'],
  volume: ['NetVolume', 'VOLUMEUNIT'],
};
const COVERS: Readonly<Record<string, DeckFact['role']>> = { FLOORING: 'floor', ROOFING: 'roof', CEILING: 'ceiling' };

export function deckFacts(store: EntityStore): Pick<DeckList, 'roofs' | 'stairs' | 'others'> & { facts: DeckFact[] } {
  const up = wholeOf(store);
  const over = (id: ExpressId, ...classes: string[]): ExpressId | undefined => up(id).find((w) => classes.some((c) => isA(store, w, c)));
  const said = (id: ExpressId, cls: DeckFact['cls']): DeckSaid => saidIn(store, id, [`Qto_${cls.slice(3)}BaseQuantities`, 'BaseQuantities'], SAID);
  const fact = (id: ExpressId, role: DeckFact['role'], cls: DeckFact['cls'], roof?: ExpressId): DeckFact => {
    const [own, stuff] = [namesIn(store, id, `Pset_${cls.slice(3)}Common`), stuffIn(store, id)];
    const whole = roof === undefined ? own : namesIn(store, roof, 'Pset_RoofCommon');
    return { id, role, cls, type: own.type || whole.type, reference: own.reference || whole.reference, ...(roof !== undefined && !stuff.layers.length && !stuff.materials.length ? stuffIn(store, roof) : stuff), said: said(id, cls) };
  };
  const facts: DeckFact[] = [];
  const parts = new Map<ExpressId, ExpressId[]>();
  let [stairs, others] = [0, 0];
  for (const id of idsOf(store, 'IfcSlab')) {
    if (over(id, 'IfcSlab')) continue;
    if (over(id, 'IfcStair', 'IfcStairFlight', 'IfcRamp', 'IfcRampFlight')) {
      stairs++;
      continue;
    }
    const roof = over(id, 'IfcRoof');
    if (roof !== undefined) parts.get(roof)?.push(id) ?? parts.set(roof, [id]);
    const role = roof !== undefined || kindOf(store, id, 'PredefinedType') === 'ROOF' ? 'roof' : 'floor';
    const e = propEntry(store, id, 'Pset_SlabCommon', 'PitchAngle');
    const pitch = e?.unitType === 'PLANEANGLEUNIT' && e.norm !== undefined ? Math.abs(e.norm) * (e.scale ?? modelUnits(store).angle).toSI : NaN;
    facts.push({ ...fact(id, role, 'IfcSlab', roof), ...(pitch > 0 || (pitch === 0 && role === 'roof') ? { pitch } : {}) });
  }
  const roofs = [...idsOf(store, 'IfcRoof')];
  /** 바닥판이 아닌 것으로 된 지붕: 그 부품인 마감은 지붕의 형상에 든다 */
  const whole = new Set(roofs.filter((id) => !parts.has(id) && !over(id, 'IfcRoof')));
  for (const id of whole) facts.push(fact(id, 'roof', 'IfcRoof'));
  for (const id of idsOf(store, 'IfcCovering')) {
    const roof = over(id, 'IfcRoof');
    if (over(id, 'IfcCovering') || (roof !== undefined && whole.has(roof))) continue;
    const role = COVERS[kindOf(store, id, 'PredefinedType')];
    if (role) facts.push(fact(id, role, 'IfcCovering'));
    else others++;
  }
  return { facts, roofs: roofs.flatMap((id) => (parts.has(id) ? [{ said: said(id, 'IfcRoof'), parts: parts.get(id)! }] : [])), stairs, others };
}
