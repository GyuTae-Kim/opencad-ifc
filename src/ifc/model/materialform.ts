/**
 * 요소의 재질이 어떤 꼴로 적혔는지(56차): 재질 하나 · 켜(IfcMaterialLayerSet) · 이름 붙은 부분(IfcMaterialConstituentSet) · 자리를 알 수 없는 여럿(목록 · 단면마다의 재질).
 * 속성 칸의 재질 줄(psets.ts materialOf)이 읽은 것을 그대로 쓰고, 재질마다 형상을 나눌 때 더 드는 값만 여기서 읽는다.
 */
import type { EntityStore, ExpressId } from '../../contracts';
import { AIR_LAYER, UNNAMED_LAYER } from '../../contracts';
import { StepEnum } from '../../kernel/part21';
import { materialOf } from './psets';
import { attr, isA, numOf, str } from './util';

export interface MaterialName {
  name: string;
  /** 화면 낱말(사전 열쇠) */
  word?: true;
}
export interface LayerForm extends MaterialName {
  /** 모형 단위 */
  thick: number;
}
export type MaterialForm =
  | ({ k: 'one' } & MaterialName)
  | { k: 'layers'; layers: LayerForm[]; use?: { axis: 0 | 1 | 2; sense: 1 | -1; offset: number }; varies: boolean }
  | { k: 'parts'; parts: { name: string; at: string }[] }
  /** 여러 재질이지만 어디가 어느 재질인지 적혀 있지 않다 */
  | { k: 'many'; names: string[] };

const isTrue = (v: unknown): boolean => v instanceof StepEnum && /^T(RUE)?$/i.test(v.value);

/** 요소의 재질 꼴(재질이 없으면 null). 재질이 하나뿐이면 어떤 꼴로 적혔든 one이다 — 켜 하나는 두께가 있어 layers로 둔다 */
export function materialForm(store: EntityStore, id: ExpressId): MaterialForm | null {
  const views = materialOf(store, id)?.views;
  if (!views?.length) return null;
  const all = views.flatMap((v) => namesIn(store, v));
  if (!all.length) return null;
  const v = views[0]!;
  const rows = v.props.filter((p) => isA(store, p.id, 'IfcMaterialLayer'));
  if (views.length === 1 && rows.length) {
    const layers = rows.map((p): LayerForm => ({ ...layerName(store, p.id, p.name), thick: p.value.k === 'num' ? p.value.v : NaN }));
    const varies = rows.some((p) => {
      const off = isA(store, p.id, 'IfcMaterialLayerWithOffsets') && attr(store, p.id, 'OffsetValues');
      return Array.isArray(off) && off.some((x) => numOf(x) !== 0);
    });
    const of = (name: string) => v.props.find((p) => p.entity === 'IfcMaterialLayerSetUsage' && p.name === name)?.value;
    const [axis, sense, offset] = [of('LayerSetDirection'), of('DirectionSense'), of('OffsetFromReferenceLine')];
    const n = axis?.k === 'text' ? ['AXIS1', 'AXIS2', 'AXIS3'].indexOf(axis.v.toUpperCase()) : -1;
    const use = n >= 0 && sense?.k === 'text' ? { axis: n as 0 | 1 | 2, sense: sense.v.toUpperCase() === 'NEGATIVE' ? (-1 as const) : (1 as const), offset: offset?.k === 'num' ? offset.v : NaN } : undefined;
    return { k: 'layers', layers, varies, ...(use ? { use } : {}) };
  }
  if (new Set(all.map((x) => x.name)).size === 1) return { k: 'one', ...all[0]! };
  const parts = v.props.filter((p) => isA(store, p.id, 'IfcMaterialConstituent'));
  if (views.length === 1 && parts.length) return { k: 'parts', parts: parts.map((p) => ({ name: p.description ?? p.name, at: str(attr(store, p.id, 'Name')) })) };
  return { k: 'many', names: [...new Set(all.map((x) => x.name))] };
}

/** 켜의 이름: 공기가 흐르는 켜(IsVentilated가 참)는 재료가 아니라 공기층이다. 참인지 모른다고 적은 켜(.U.)는 재질을 따른다 */
function layerName(store: EntityStore, id: ExpressId, name: string): MaterialName {
  if (isTrue(attr(store, id, 'IsVentilated'))) return { name: AIR_LAYER, word: true };
  return name === `#${id}` ? { name: UNNAMED_LAYER, word: true } : { name };
}

/** 재질 줄에 든 재질 이름들 */
function namesIn(store: EntityStore, view: { id: ExpressId; props: { id: ExpressId; name: string; description?: string; value: { k: string; v?: unknown } }[] }): MaterialName[] {
  if (isA(store, view.id, 'IfcMaterial')) return [{ name: String(view.props[0]?.value.v ?? '') }];
  return view.props.flatMap((p): MaterialName[] => {
    if (isA(store, p.id, 'IfcMaterialLayer')) return [layerName(store, p.id, p.name)];
    if (isA(store, p.id, 'IfcMaterialConstituent')) return [{ name: p.description ?? p.name }];
    if (isA(store, p.id, 'IfcMaterialProfile')) return [{ name: p.name }];
    return p.name === 'Material' && isA(store, view.id, 'IfcMaterialList') ? [{ name: String(p.value.v ?? '') }] : [];
  });
}

/** 요소에 적힌 낱 재질들 */
function namesOf(store: EntityStore, id: ExpressId): MaterialName[] {
  const f = materialForm(store, id);
  return !f ? [] : f.k === 'one' ? [f] : f.k === 'layers' ? f.layers : f.k === 'parts' ? f.parts : f.names.map((name) => ({ name }));
}

/** 나누지 않은 채로 보일 때의 이름: 낱 재질을 「 + 」로 잇는다(공기층과 이름 없는 켜는 뺀다). 재질이 없으면 빈 글 */
export function materialNames(store: EntityStore, id: ExpressId): string {
  return [...new Set(namesOf(store, id).flatMap((x) => (x.word ? [] : [x.name])))].join(' + ');
}

/** 낱 재질의 이름들(57차 — 두 요소의 재질이 같은지 볼 때). 재질이 없거나 재질을 적지 않은 켜가 있으면 null */
export function materialSet(store: EntityStore, id: ExpressId): ReadonlySet<string> | null {
  const list = namesOf(store, id);
  return !list.length || list.some((x) => x.word && x.name === UNNAMED_LAYER) ? null : new Set(list.map((x) => x.name));
}
