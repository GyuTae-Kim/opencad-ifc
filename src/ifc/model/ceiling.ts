/**
 * 천장에 달 수 있는 것들(108차 천장도): 등, 디퓨저와 그릴, 스프링클러, 감지기, 점검구, 그 밖의 기구. 천장에 정말 있는지는 화면 쪽(src/app/ceilingjobs.ts)이 형상으로 가린다.
 *
 * - 갈래는 클래스와 종류에서 안다(IFC4.3의 클래스 이름): IfcLightFixture · IfcLamp는 등, IfcAirTerminal은 디퓨저와 그릴, IfcFireSuppressionTerminal은 스프링클러(호스릴과 소화전은 아니다), IfcSensor는 감지기.
 *   IFC2X3은 요소에 갈래가 없어 형식(IfcLightFixtureType …)으로 안다(services.ts와 같다)
 * - 점검구에는 따로 정한 클래스가 없어 이름이나 형식의 이름으로 안다(HATCH). 짐작이므로 화면에서 그렇다고 말한다. 문(IfcDoor)의 종류가 뚜껑문(TRAPDOOR)인 것도 점검구로 본다
 * - 관과 덕트와 이음쇠처럼 지나가는 것, 다른 설비를 이루는 부품은 넣지 않는다
 */
import type { EntityStore, ExpressId, FixtureFact, FixtureKind } from '../../contracts';
import { kindOf } from './plansymbols';
import { PLAIN } from './services';
import { wholeOf } from './spatial';
import { typeObjectOf } from './types';
import { classOf, idsOf, isA, nameOf, textAttr } from './util';

/** 점검구를 이르는 말들 */
const HATCH = /점검구|access\s*(panel|hatch|door)|revisions(klappe|öffnung)|点検口|检修(口|门)|檢修口/i;
/** 이름으로 점검구인지 보는 클래스 */
const LIDS = ['IfcDoor', 'IfcWindow', 'IfcPlate', 'IfcCovering', 'IfcBuildingElementProxy', 'IfcDiscreteAccessory', 'IfcElementAssembly', 'IfcFurnishingElement', 'IfcDistributionElement'] as const;
const KINDS: readonly (readonly [RegExp, FixtureKind])[] = [
  [/^Ifc(LightFixture|Lamp)$/, 'light'],
  [/^IfcAirTerminal$/, 'air'],
  [/^IfcSensor$/, 'detector'],
];
/** 지나가거나 천장 속에 두는 것 */
const PASSES = /(Segment|Fitting)$|^Ifc(JunctionBox|DistributionChamberElement|Valve|Damper|AirTerminalBox|DuctSilencer|Filter|FlowMeter)$/;

export function fixtureFacts(store: EntityStore): FixtureFact[] {
  const whole = wholeOf(store);
  const out: FixtureFact[] = [];
  const seen = new Set<ExpressId>();
  const put = (id: ExpressId, kind: FixtureKind, type: ExpressId, pre = ''): void => {
    seen.add(id);
    const words = [nameOf(store, type), textAttr(store, id, 'ObjectType'), pre && !/^(NOT|USER)DEFINED$/.test(pre) ? pre : '', nameOf(store, id)].map((s) => s.trim());
    out.push({ id, kind, name: words.find(Boolean) ?? '' });
  };
  for (const cls of LIDS)
    for (const id of idsOf(store, cls)) {
      const type = typeObjectOf(store, id);
      if (!seen.has(id) && (HATCH.test([nameOf(store, id), textAttr(store, id, 'ObjectType'), nameOf(store, type)].join(' ')) || (cls === 'IfcDoor' && kindOf(store, id, 'PredefinedType') === 'TRAPDOOR'))) put(id, 'hatch', type);
    }
  for (const id of idsOf(store, 'IfcDistributionElement')) {
    if (seen.has(id) || whole(id).some((w) => isA(store, w, 'IfcDistributionElement'))) continue;
    const type = typeObjectOf(store, id);
    const own = classOf(store, id);
    const cls = PLAIN.test(own) && type ? classOf(store, type).replace(/Type$/, '') : own;
    if (PASSES.test(cls)) continue;
    const pre = kindOf(store, id, 'PredefinedType');
    if (cls === 'IfcFireSuppressionTerminal') {
      if (!/^(BREECHINGINLET|FIREHYDRANT|FIREMONITOR|HOSEREEL)$/.test(pre)) put(id, 'sprinkler', type, pre);
      continue;
    }
    put(id, KINDS.find(([r]) => r.test(cls))?.[1] ?? 'etc', type, pre);
  }
  return out;
}
