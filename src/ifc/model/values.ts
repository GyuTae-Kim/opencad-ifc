/**
 * 값 해독: Part 21 값(IFCLABEL('x')·IFCBOOLEAN(.T.)·IFCLENGTHMEASURE(1.5)·#12·목록)을 contracts PropValue로 바꾼다.
 * 측정 형이면 모형 단위 기호를 붙이고, 검색·일람표가 쓰도록 모형 단위로 맞춘 숫자(norm)를 함께 낸다.
 */
import type { EntityStore, PropValue } from '../../contracts';
import { DERIVED, StepBinary, StepEnum, StepRef, StepTyped, type StepValue } from '../../kernel/part21';
import { measureUnitType, scaleUnit, toModelUnit, type ModelUnits, type UnitInfo } from './units';
import { formatNumber, refLabel, withUnit } from './util';

/** 해독한 값과 비교용 정보 */
export interface Decoded {
  value: PropValue;
  /** 형식 있는 값의 형 이름(IFCLABEL…) */
  valueType?: string;
  /** 숫자면 모형 단위로 맞춘 값 */
  norm?: number;
  /** 숫자의 단위 종류(LENGTHUNIT…) */
  unitType?: string;
  /** norm의 단위(모형 단위, 모형이 그 종류를 정하지 않았으면 속성에 붙은 단위 — units.scaleUnit) */
  scale?: UnitInfo;
}

/** 논리 값 .T./.F./.U. */
function logical(e: StepEnum): boolean | null | undefined {
  const v = e.value;
  if (v === 'T' || v === 'TRUE') return true;
  if (v === 'F' || v === 'FALSE') return false;
  if (v === 'U' || v === 'UNKNOWN') return null;
  return undefined;
}

/**
 * 값 하나를 해독한다.
 * explicit: 속성에 따로 붙은 단위(IfcPropertySingleValue.Unit·IfcPhysicalSimpleQuantity.Unit). 없으면 측정 형으로 모형 단위를 고른다.
 * measure: 형식 없이 숫자만 온 값의 측정 형(엔터티 속성 정의에서 온 것: IfcBuildingStorey.Elevation → IFCLENGTHMEASURE)
 */
export function decodeValue(
  store: EntityStore,
  v: StepValue | undefined,
  units: ModelUnits,
  explicit?: UnitInfo,
  measure?: string,
): Decoded {
  if (v === undefined || v === null || v === DERIVED) return { value: { k: 'none' } };
  if (v instanceof StepTyped) {
    const d = decodeValue(store, v.value, units, explicit, v.type);
    d.valueType = v.type;
    return d;
  }
  if (typeof v === 'number') {
    const unitType = explicit?.type || (measure ? measureUnitType(measure) : undefined);
    const unit = explicit ?? (unitType ? units.byType.get(unitType) : undefined);
    const value: PropValue = unit?.symbol ? { k: 'num', v, unit: unit.symbol } : { k: 'num', v };
    const d: Decoded = { value, norm: toModelUnit(units, v, explicit), unitType };
    const scale = scaleUnit(units, explicit, unitType);
    if (scale) d.scale = scale;
    return d;
  }
  if (typeof v === 'string') return { value: { k: 'text', v } };
  if (v instanceof StepEnum) {
    const b = logical(v);
    if (b !== undefined && (!measure || /boolean|logical/i.test(measure) || v.value.length === 1)) return { value: { k: 'bool', v: b } };
    return { value: { k: 'enum', v: [v.value] } };
  }
  if (v instanceof StepRef) return { value: { k: 'ref', id: v.id, label: refLabel(store, v.id) } };
  if (v instanceof StepBinary) return { value: { k: 'text', v: v.hex } };
  if (Array.isArray(v)) return { value: { k: 'list', v: v.map((x) => decodeValue(store, x, units, explicit, measure).value) } };
  return { value: { k: 'none' } };
}

/** 표시 글(범례·일람표 칸·「~」 검색 대상). 숫자는 단위를 붙인다 */
export function valueLabel(v: PropValue): string {
  switch (v.k) {
    case 'text':
      return v.v;
    case 'num':
      return withUnit(v.v, v.unit);
    case 'bool':
      return v.v === null ? 'UNKNOWN' : v.v ? 'TRUE' : 'FALSE';
    case 'enum':
      return v.v.join(', ');
    case 'list':
      // 목록 안의 목록(표 값 IfcPropertyTableValue의 「정의하는 값, 정의된 값」 줄)은 괄호로 묶는다 — 펼치면 어느 값이 짝인지 모른다
      return v.v.map((x) => (x.k === 'list' ? `(${valueLabel(x)})` : valueLabel(x))).join(', ');
    case 'range': {
      const lo = v.lower === undefined ? '' : formatNumber(v.lower);
      const hi = v.upper === undefined ? '' : formatNumber(v.upper);
      return `${lo} – ${hi}${v.unit ? (v.unit === '°' ? v.unit : ' ' + v.unit) : ''}`.trim();
    }
    case 'ref':
      return v.label;
    case 'none':
      return '';
  }
}
