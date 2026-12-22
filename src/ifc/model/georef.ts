/**
 * 지도 좌표(34차): IfcMapConversion으로 요소 배치 원점의 지도 좌표를 셈해 속성 칸에 보이기만 한다. 화면·측정·DXF의 좌표는 파일의 모형 좌표 그대로다.
 *
 * 근거(buildingSMART IFC4.3 IfcMapConversion·IfcProjectedCRS 쪽):
 * - 모형 좌표 x·y·z에 Scale을 똑같이 곱하고, z축으로 θ = arctan(XAxisOrdinate / XAxisAbscissa)만큼 시계 반대로 돌린 뒤 Eastings·Northings·OrthogonalHeight를 더한다.
 * - 지도 축의 단위는 MapUnit이고 없으면 모형 단위다. 두 단위가 다르면 Scale은 꼭 있어야 하고 그 단위의 비여야 한다. 단위가 같으면 없는 Scale은 1이다.
 * - IfcMapConversionScaled의 FactorX·Y·Z는 단위가 아니라 x·y·z를 따로 늘리는 배율이다.
 */
import type { EntityStore, ExpressId, PropertySetView, PropertyView } from '../../contracts';
import { modelUnits, readUnit, type UnitInfo } from './units';
import { attr, classOf, idsOf, numOf, ref, str } from './util';

export interface MapConversion {
  id: ExpressId;
  crs: ExpressId;
  /** 지도 축의 단위 */
  unit: UnitInfo;
  /** 모형 좌표 → 지도 좌표의 배율 */
  scale: number;
  /** 파일의 Scale이 단위의 비와 1% 넘게 다르거나, 단위가 다른데 없다 */
  odd: boolean;
}

/** 모형 맥락(context)의 지도 변환. 그 맥락의 것이 없으면 파일의 첫 변환. 지도 투영 좌표계로 가는 것이 없으면 undefined */
export function mapConversion(store: EntityStore, context: ExpressId = 0): MapConversion | undefined {
  const all = [...idsOf(store, 'IfcMapConversion')].filter((c) => Number.isFinite(numOf(attr(store, c, 'Eastings')) + numOf(attr(store, c, 'Northings'))));
  const id = all.find((c) => ref(attr(store, c, 'SourceCRS')) === context) ?? all[0];
  if (id === undefined) return undefined;
  const crs = ref(attr(store, id, 'TargetCRS'));
  const model = modelUnits(store).length;
  const unit = readUnit(store, ref(attr(store, crs, 'MapUnit'))) ?? model;
  const ratio = model.toSI / unit.toSI;
  const given = numOf(attr(store, id, 'Scale'));
  // 단위가 다른데 Scale이 없는 파일은 명세가 정한 값(단위의 비)으로 셈하고 진단이 알린다. 1로 두면 mm 모형이 1000배로 벌어진다
  const scale = given > 0 ? given : ratio;
  return { id, crs, unit, scale, odd: Math.abs((given > 0 ? given : 1) / ratio - 1) > 0.01 };
}

/** 모형 좌표(파일 단위, WorldCoordinateSystem 포함)의 지도 좌표 [동, 북, 높이](지도 단위) */
export function toMap(store: EntityStore, m: MapConversion, p: readonly [number, number, number]): [number, number, number] {
  const n = (name: string, none: number): number => {
    const v = numOf(attr(store, m.id, name));
    return Number.isFinite(v) ? v : none;
  };
  const [ax, ay] = [n('XAxisAbscissa', 0), n('XAxisOrdinate', 0)];
  const l = Math.hypot(ax, ay);
  // 방향이 없으면 돌리지 않는다
  const [c, s] = l > 0 ? [ax / l, ay / l] : [1, 0];
  const [x, y, z] = [p[0] * m.scale * n('FactorX', 1), p[1] * m.scale * n('FactorY', 1), p[2] * m.scale * n('FactorZ', 1)];
  return [x * c - y * s + n('Eastings', 0), x * s + y * c + n('Northings', 0), z + n('OrthogonalHeight', 0)];
}

/** 이 세트의 이름(화면 사전 열쇠 — app/propsview KIND_TEXT.map과 같은 글) */
export const MAP_SET_NAME = '지도 좌표(배치 원점)';

/** 속성 칸에 더할 지도 좌표 세트. 줄 이름은 IFC 속성 이름 그대로 */
export function mapSet(store: EntityStore, m: MapConversion, p: readonly [number, number, number]): PropertySetView {
  const props: PropertyView[] = [];
  const add = (id: ExpressId, name: string, v: string): void => {
    if (v) props.push({ id, name, value: { k: 'text', v }, entity: classOf(store, id), editable: false });
  };
  // 측량 좌표는 정수 자리가 길다. 속성 칸의 유효 숫자 6자리 대신 mm까지 적는다
  const digits = m.unit.toSI <= 0.001 ? 1 : m.unit.toSI <= 0.01 ? 2 : 3;
  const at = toMap(store, m, p);
  ['Eastings', 'Northings', 'OrthogonalHeight'].forEach((name, i) => add(m.id, name, `${Number(at[i]!.toFixed(digits)) || 0} ${m.unit.symbol}`));
  add(m.crs, 'TargetCRS', str(attr(store, m.crs, 'Name')));
  for (const name of ['GeodeticDatum', 'VerticalDatum', 'MapProjection', 'MapZone']) add(m.crs, name, str(attr(store, m.crs, name)));
  return { id: m.id, name: MAP_SET_NAME, kind: 'map', source: 'occurrence', sharedBy: 1, props };
}
