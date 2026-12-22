/**
 * 속성별 색칠: 형상이 있는 제품(개구부 제외)을 경로 값의 표시 글로 무리 짓는다.
 * 무리는 개수 많은 순, 64개를 넘으면 63개 + 「기타」(NUL 글 OTHER_LABEL)로 줄인다. 값이 없는 제품은 맨 끝 빈 글('') 무리.
 * 층으로 색칠하면 남긴 무리를 층 목록 높이 차례(일람표 층 줄과 같은 — 낮은 층부터, 높이를 모르는 층은 그 뒤)로 늘어놓는다(14차).
 * 숫자는 단위를 붙인 표시 글(유효 숫자 6자리)로 묶으므로 부동소수 찌꺼기가 다른 무리를 만들지 않는다.
 */
import type { ColorByResult, EntityStore, ExpressId, PropPath } from '../../contracts';
import { TREE_HAS_GEOMETRY, TREE_OPENING } from '../../contracts';
import { pathValue } from './paths';
import { compareStorey, spatialTree, storeyRanks } from './spatial';
import { naturalCompare } from './util';

/**
 * 「기타」 무리(64개를 넘어 줄인 나머지)의 표시 글: 파일 값이 될 수 없는 NUL 한 글자(U+0000 — 파일 값의 NUL은 colorBy가 걷는다).
 * 앱 범례(app colorby.ts OTHER_GROUP)가 이 무리를 화면 글 「(기타)」로 보인다. 15차: 전에는 한국어 「기타」를 보내
 * 파일 글 칸(translate=no)이라 다른 언어 화면에서도 한국어로 보였고, 실제 속성 값 「기타」(한국어 파일에 흔함)와 범례에서 가려지지 않았다
 */
export const OTHER_LABEL = '\u0000';
/**
 * 값 없음 무리의 표시 글: 빈 글. 앱 범례(app colorby.ts colorGroups)가 빈 글 무리를 회색·맨 끝에 화면 글 「(값 없음)」으로 보인다.
 * 값이 빈 글인 제품도 이 무리라 실제 값과 겹치지 않는다. 14차: 전에는 「값 없음」을 보내 앱이 알아보지 못하고
 * 팔레트 색·개수 차례로 섞었으며 다른 언어 화면에서도 한국어로 보였다
 */
export const NO_VALUE_LABEL = '';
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
  let logical = true;
  for (const id of colorTargets(store)) {
    const v = pathValue(store, id, path);
    // 파일 값의 NUL은 걷는다(보이지 않는 글자 — 「기타」 무리 글 OTHER_LABEL과 겹치지 않게)
    const label = v ? v.label.replace(/\u0000/g, '') : '';
    if (!v || label === '') {
      missing.push(id);
      continue;
    }
    if (!v.logical) logical = false;
    let g = groups.get(label);
    if (!g) {
      g = { ids: [] };
      if (v.num !== undefined) g.num = v.num;
      groups.set(label, g);
    }
    g.ids.push(id);
  }
  const rows = [...groups].map(([label, g]) => ({ label, ids: g.ids, num: g.num }));
  rows.sort((a, b) => b.ids.length - a.ids.length || (a.num !== undefined && b.num !== undefined ? a.num - b.num : naturalCompare(a.label, b.label)));
  let kept = rows;
  if (rows.length > maxGroups) kept = rows.slice(0, maxGroups - 1);
  // 층은 개수 순이 아니라 층 목록 높이 차례로(14차 — 전에는 1F(3) · 2F(2) · B1(2) · Annex(1) · Roof(1)처럼 개수·글자순이었다).
  // 64개를 넘는 층은 위처럼 개수 많은 63개를 남기고 나머지를 「기타」로 묶는다
  if ('storey' in path) {
    const ranks = storeyRanks(store);
    kept.sort((a, b) => compareStorey(a.label, b.label, ranks));
  }
  if (rows.length > maxGroups) {
    const rest: ExpressId[] = [];
    for (const r of rows.slice(maxGroups - 1)) rest.push(...r.ids);
    kept.push({ label: OTHER_LABEL, ids: rest.sort((a, b) => a - b), num: undefined });
  }
  const out: ColorByResult = { path, groups: kept.map((r) => ({ label: r.label, ids: Uint32Array.from(r.ids) })) };
  if (logical && groups.size) out.logical = true;
  if (missing.length) out.groups.push({ label: NO_VALUE_LABEL, ids: Uint32Array.from(missing) });
  return out;
}
