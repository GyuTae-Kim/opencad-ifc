/**
 * PropPath(속성 경로) 값 꺼내기: 색칠·일람표가 함께 쓴다.
 * 숫자는 모형 단위로 맞춘 값(norm)을 쓰고, 단위 기호는 그 척도 단위(모형 단위, 모형이 그 종류를 정하지 않았으면 속성에 붙은 단위)의 것을 붙인다
 * — 같은 값이 같은 칸·같은 무리에 모이고, 속성 칸과 같은 값·같은 단위로 보이게.
 */
import type { EntityStore, ExpressId, MaterialSplit, PropPath, PropValue, ShapeKey, ShapePath } from '../../contracts';
import { SHAPE_NAMES } from '../../contracts';
import { materialNames } from './materialform';
import { materialOf, propEntry } from './psets';
import { storeyOf } from './spatial';
import { typeObjectOf } from './types';
import { modelUnits, type UnitInfo } from './units';
import { decodeValue, valueLabel } from './values';
import { attr, classOf, nameOf, withUnit } from './util';

export interface PathValue {
  label: string;
  /** 숫자면 모형 단위 값 */
  num?: number;
  /** num의 단위 기호 */
  unit?: string;
  /** num의 단위(일람표가 한 열에 섞인 단위를 머리 단위로 바꿀 때) */
  scale?: UnitInfo;
  /** 논리 값(label은 TRUE·FALSE·UNKNOWN) — 같은 글의 글 값과 가려 범례·일람표 미리 보기가 화면 글로 보인다 */
  logical?: true;
}

/** 형상에서 셈한 값을 주는 곳(53차 — 셈은 src/worker/quantity.ts가 나눠 받아 하고, 셈하기 전에는 값이 없다) */
export interface ShapeValues {
  value(id: ExpressId, path: ShapePath): PathValue | undefined;
  /** 값을 비운 까닭(사전 열쇠) */
  why(id: ExpressId, key: ShapeKey): string | undefined;
  /** 재질마다 나눈 몫(56차 — 부피를 비웠으면 없다) */
  split(id: ExpressId): MaterialSplit | undefined;
}
const shapes = new WeakMap<EntityStore, ShapeValues>();
export const setShapeValues = (store: EntityStore, v: ShapeValues): void => void shapes.set(store, v);
export const shapeValues = (store: EntityStore): ShapeValues | undefined => shapes.get(store);

const labelled = (label: string, v: PropValue): PathValue => (v.k === 'bool' ? { label, logical: true } : { label });

function numeric(v: number, scale: UnitInfo | undefined): PathValue {
  const unit = scale?.symbol || undefined;
  const pv: PathValue = { label: withUnit(v, unit), num: v };
  if (unit) pv.unit = unit;
  if (scale) pv.scale = scale;
  return pv;
}

/** 요소의 경로 값(없으면 undefined) */
export function pathValue(store: EntityStore, id: ExpressId, path: PropPath): PathValue | undefined {
  if ('attr' in path) {
    const raw = attr(store, id, path.attr);
    if (raw === undefined || raw === null) return undefined;
    const t = store.type(id);
    const def = store.schema.table.attrs[t]?.[store.schema.attrIndex(t, path.attr)];
    const measure = def && (def.type.k === 'defined' || def.type.k === 'enum') ? def.type.name : undefined;
    const d = decodeValue(store, raw, modelUnits(store), undefined, measure);
    if (d.value.k === 'none' || d.value.k === 'ref') return d.value.k === 'ref' ? { label: d.value.label } : undefined;
    if (d.value.k === 'num' && d.norm !== undefined) return numeric(d.norm, d.scale);
    const label = valueLabel(d.value);
    return label ? labelled(label, d.value) : undefined;
  }
  if ('pset' in path || 'qto' in path) {
    const e = 'pset' in path ? propEntry(store, id, path.pset, path.prop) : propEntry(store, id, path.qto, path.q);
    if (!e || e.view.value.k === 'none') return undefined;
    if (e.norm !== undefined) return numeric(e.norm, e.scale);
    // 범위·목록도 모형 단위로 맞춘 글(35차 — 전에는 mm 모형의 「0.1 ~ 0.2 m」와 「100 ~ 200 mm」가 범례의 두 줄로 갈렸다)
    return e.label ? labelled(e.common ?? e.label, e.view.value) : undefined;
  }
  if ('material' in path) {
    if (path.material === 'part') {
      // 일람표는 나눈 요소를 재질마다 한 줄로 펴고(schedule.ts), 나누지 못한 요소와 색칠은 낱 재질을 이은 글이다
      const label = materialNames(store, id);
      return label ? { label } : undefined;
    }
    const m = materialOf(store, id);
    if (!m) return undefined;
    if (path.material === 'name') return m.name ? { label: m.name } : undefined;
    return m.thickness === undefined ? undefined : numeric(m.thickness, modelUnits(store).length);
  }
  if ('shape' in path) return shapes.get(store)?.value(id, path.shape);
  if ('cls' in path) return { label: classOf(store, id) };
  if ('storey' in path) {
    const s = storeyOf(store, id);
    return s ? { label: nameOf(store, s) || `#${s}` } : undefined;
  }
  if ('type' in path) {
    const t = typeObjectOf(store, id);
    return t ? { label: nameOf(store, t) || `#${t}` } : undefined;
  }
  return undefined;
}

/**
 * 열 머리 글(화면 사전 열쇠가 되는 한국어 낱말 또는 IFC 이름). 경로 이름은 고르기·범례(app/format.ts pathLabel)와 같은 낱말 —
 * 16차: 전에는 형식 경로만 목록 탭 이름 「타입」이라 「형식」을 골라도 머리가 「타입」(영어 화면 「Types」)이었다
 */
export function pathHeader(path: PropPath): string {
  if ('attr' in path) return path.attr;
  if ('pset' in path) return `${path.pset}.${path.prop}`;
  if ('qto' in path) return `${path.qto}.${path.q}`;
  if ('material' in path) return { name: '재질', thickness: '재질 두께', part: '나눈 재질' }[path.material];
  if ('shape' in path) return SHAPE_NAMES[path.shape];
  if ('cls' in path) return '클래스';
  if ('storey' in path) return '층';
  return '형식';
}
