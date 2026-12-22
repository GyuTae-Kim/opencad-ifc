/**
 * 저장소마다 한 번 만든 색인(단위·공간 트리·타입·속성 세트 연결)을 들고 있는 캐시.
 * 검색·색칠·일람표는 같은 색인을 다시 쓰므로 처음 물을 때 만든다. 편집 뒤에는 invalidateModel로 버린다.
 */
import type { EntityStore } from '../../contracts';
import type { ModelUnits } from './units';
import type { SpatialTree } from './spatial';
import type { TypeIndex } from './types';
import type { PsetIndex } from './psets';

export interface ModelCache {
  units?: ModelUnits;
  tree?: SpatialTree;
  types?: TypeIndex;
  psets?: PsetIndex;
  /** 존·시스템·그룹 → 든 요소들(relations.ts) */
  groups?: Map<number, number[]>;
  /** 검색 attr 조건용: 속성 이름 → (id → 값) */
  attrs?: Map<string, Map<number, string>>;
}

const caches = new WeakMap<EntityStore, ModelCache>();

export function cacheOf(store: EntityStore): ModelCache {
  let c = caches.get(store);
  if (!c) caches.set(store, (c = {}));
  return c;
}

/** 편집(속성·이름·분류 바꾸기) 뒤 부른다 — 다음 질의에서 색인을 새로 만든다 */
export function invalidateModel(store: EntityStore): void {
  caches.delete(store);
}
