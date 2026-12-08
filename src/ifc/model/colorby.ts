/**
 * 속성별 색칠: 형상이 있는 제품(개구부 제외)을 경로 값의 표시 글로 무리 짓는다.
 * 무리는 개수 많은 순, 64개를 넘으면 63개 + 「기타」로 줄인다. 값이 없는 제품은 맨 끝 「값 없음」 무리.
 * 숫자는 단위를 붙인 표시 글(유효 숫자 6자리)로 묶으므로 부동소수 찌꺼기가 다른 무리를 만들지 않는다.
 */
import type { ColorByResult, EntityStore, ExpressId, PropPath } from '../../contracts';
import { TREE_HAS_GEOMETRY, TREE_OPENING } from '../../contracts';
import { pathValue } from './paths';
import { spatialTree } from './spatial';
import { naturalCompare } from './util';

/** 화면 사전 열쇠(한국어 원문) */
export const OTHER_LABEL = '기타';
export const NO_VALUE_LABEL = '값 없음';
export const MAX_GROUPS = 64;

/** 색칠 대상: 형상이 있고 개구부가 아닌 제품 */
export function colorTargets(store: EntityStore): ExpressId[] {
  const t = spatialTree(store).tree;
  const out: ExpressId[] = [];
  for (let n = 0; n < t.ids.length; n++) {
    const f = t.flags[n]!;
    if (t.ids[n] && f & TREE_HAS_GEOMETRY && !(f & TREE_OPENING)) out.push(t.ids[n]!);
  }
  return out.sort((a, b) => a - b);
}

export function colorBy(store: EntityStore, path: PropPath, maxGroups = MAX_GROUPS): ColorByResult {
  const groups = new Map<string, { ids: ExpressId[]; num?: number }>();
  const missing: ExpressId[] = [];
  for (const id of colorTargets(store)) {
    const v = pathValue(store, id, path);
    if (!v || v.label === '') {
      missing.push(id);
      continue;
    }
    let g = groups.get(v.label);
    if (!g) {
      g = { ids: [] };
      if (v.num !== undefined) g.num = v.num;
      groups.set(v.label, g);
    }
    g.ids.push(id);
  }
  const rows = [...groups].map(([label, g]) => ({ label, ids: g.ids, num: g.num }));
  rows.sort((a, b) => b.ids.length - a.ids.length || (a.num !== undefined && b.num !== undefined ? a.num - b.num : naturalCompare(a.label, b.label)));
  let kept = rows;
  if (rows.length > maxGroups) {
    kept = rows.slice(0, maxGroups - 1);
    const rest: ExpressId[] = [];
    for (const r of rows.slice(maxGroups - 1)) rest.push(...r.ids);
    kept.push({ label: OTHER_LABEL, ids: rest.sort((a, b) => a - b), num: undefined });
  }
  const out: ColorByResult = { path, groups: kept.map((r) => ({ label: r.label, ids: Uint32Array.from(r.ids) })) };
  if (missing.length) out.groups.push({ label: NO_VALUE_LABEL, ids: Uint32Array.from(missing) });
  return out;
}
