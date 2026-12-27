/**
 * 바닥과 지붕의 물을 받는 것들(114차 물매와 고이는 자리): 루프 드레인, 바닥 배수구, 빗물받이. 어느 지붕에 놓였는지는 화면 쪽(src/app/rainjobs.ts)이 형상으로 가린다.
 *
 * - 갈래는 클래스와 종류에서 안다(114차에 읽음 — buildingSMART IFC4.3의 「IfcWasteTerminalTypeEnum」): 지붕의 빗물을 모으는 ROOFDRAIN, 바닥에 묻는 FLOORWASTE와 FLOORTRAP, 겉의 물을 받는 GULLYSUMP와 GULLYTRAP. 음식물 분쇄기(WASTEDISPOSALUNIT)와 기구 곁의 트랩(WASTETRAP)은 바닥의 물을 받는 것이 아니다.
 *   IfcStackTerminal은 빗물받이(RAINWATERHOPPER)만이다. IFC2X3은 요소에 갈래가 없어 형식으로 안다(services.ts와 같다)
 * - 종류가 적히지 않은 IfcWasteTerminal은 배수구로 본다. 다른 클래스로 적은 것은 이름이나 형식의 이름으로 알아보고 그렇다고 표시한다(guess)
 */
import type { DrainFact, EntityStore, ExpressId } from '../../contracts';
import { kindOf } from './plansymbols';
import { PLAIN } from './services';
import { wholeOf } from './spatial';
import { typeObjectOf } from './types';
import { classOf, idsOf, isA, nameOf, textAttr } from './util';

/** 배수구를 이르는 말들 */
const NAMED = /드레인|배수구|빗물\s*받이|(roof|floor|balcony|deck|area)\s*drain|\bgully\b|\bscupper\b|dachablauf|dachgully|bodenablauf|bodeneinlauf|ルーフドレン|排水口|排水目皿|雨水斗|地漏/i;
const NOT = /^(WASTEDISPOSALUNIT|WASTETRAP)$/;

export function drainFacts(store: EntityStore): DrainFact[] {
  const out: DrainFact[] = [];
  const seen = new Set<ExpressId>();
  const whole = wholeOf(store);
  const put = (id: ExpressId, type: ExpressId, guess: boolean): void => {
    seen.add(id);
    const words = [nameOf(store, type), textAttr(store, id, 'ObjectType'), nameOf(store, id)].map((s) => s.trim());
    out.push({ id, name: words.find(Boolean) ?? '', ...(guess ? { guess: true as const } : {}) });
  };
  const said = (id: ExpressId, type: ExpressId): boolean => NAMED.test([nameOf(store, id), textAttr(store, id, 'ObjectType'), nameOf(store, type)].join(' '));
  for (const id of idsOf(store, 'IfcDistributionElement')) {
    if (seen.has(id) || whole(id).some((w) => isA(store, w, 'IfcDistributionElement'))) continue;
    const type = typeObjectOf(store, id);
    const own = classOf(store, id);
    const cls = PLAIN.test(own) && type ? classOf(store, type).replace(/Type$/, '') : own;
    const pre = kindOf(store, id, 'PredefinedType');
    if (cls === 'IfcWasteTerminal' ? !NOT.test(pre) : cls === 'IfcStackTerminal' && pre === 'RAINWATERHOPPER') put(id, type, false);
    // 관과 이음쇠는 이름에 드레인이 들었어도 물을 받는 데가 아니다
    else if (!/(Segment|Fitting)$|^Ifc(WasteTerminal|SanitaryTerminal|Interceptor|DistributionPort)/.test(cls) && said(id, type)) put(id, type, true);
  }
  for (const id of idsOf(store, 'IfcBuildingElementProxy')) ((type) => !seen.has(id) && said(id, type) && put(id, type, true))(typeObjectOf(store, id));
  return out;
}
