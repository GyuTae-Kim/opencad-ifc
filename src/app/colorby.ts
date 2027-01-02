/**
 * 속성별 색칠: 결과(ColorByResult)에 팔레트 색을 붙인 묶음과 범례. 경로를 고르는 창은 누를 때 나눠 받는다(colordlg.ts — 133차).
 * 색은 visibility.ts Visibility.setColors로 상태에 두고 앱이 뷰어 겉모습(setItemLooks)으로 건다.
 */
import type { ColorByResult, PropPath, Rgba } from '../contracts';
import { data, h, logicalText } from './dom';
import { fmtCount, logicalWords, pathLabel } from './format';
import { cssColor, paletteColor } from './visibility';

export interface ColorGroup {
  label: string;
  ids: Uint32Array;
  color: Rgba;
  /** 논리 값의 글(TRUE 등)이라 속성 칸과 같은 화면 글로 보인다 */
  logical?: boolean;
}

/**
 * 워커가 64개를 넘는 값을 줄여 묶은 「기타」 무리의 글(ifc/model colorby.ts OTHER_LABEL — 파일 값이 될 수 없는 NUL 한 글자).
 * 범례는 이 무리를 화면 글 「(기타)」로 보인다(15차 — 전에는 워커의 한국어 「기타」가 파일 글 칸이라 다른 언어 화면에서도 한국어였고,
 * 실제 속성 값 「기타」와 가려지지 않았다)
 */
export const OTHER_GROUP = '\u0000';

/**
 * 결과 → 색 붙인 묶음. 워커가 정한 차례(개수 많은 것부터 — 같으면 수는 작은 것부터, 층은 층 목록 높이 차례)를 그대로 두고,
 * 빈 값 「(값 없음)」만 맨 끝에 회색. 14차: 전에는 여기서 개수·글자순으로 다시 늘어놓아 층 범례의 높이 차례와
 * 같은 개수인 수 무리의 차례(「200 mm」 · 「1000 mm」)가 흐트러졌다.
 * before(24차): 고친 뒤 다시 칠할 때의 앞 묶음 — 남은 값은 앞 색 그대로 두고, 새 값만 쓰지 않은 색을 받는다(하나를 고쳤는데 모형 전체의 색이 바뀌지 않게)
 */
export function colorGroups(r: ColorByResult, before: readonly ColorGroup[] = []): ColorGroup[] {
  const sorted = [...r.groups].sort((a, b) => (a.label === '' ? 1 : 0) - (b.label === '' ? 1 : 0));
  const kept = new Map(before.map((g) => [g.label, g.color]));
  const used = new Set(before.map((g) => cssColor(g.color)));
  let k = 0;
  const next = (): Rgba => {
    for (;;) {
      const c = paletteColor(k++);
      if (!used.has(cssColor(c))) return c;
    }
  };
  return sorted.map((g) => ({ label: g.label, ids: g.ids, color: g.label === '' ? ([0.62, 0.64, 0.67, 1] as Rgba) : (kept.get(g.label) ?? next()), ...(r.logical ? { logical: true } : {}) }));
}

export interface LegendHost {
  selectIds(ids: ArrayLike<number>): void;
  clear(): void;
}

/** 범례(3D 보기 위 떠 있는 칸) */
export function legendView(path: PropPath, groups: readonly ColorGroup[], host: LegendHost): HTMLElement {
  const close = h('button', { type: 'button', class: 'mini' }, '색칠 끄기');
  close.addEventListener('click', () => host.clear());
  const list = h('ul', { class: 'legend-list', role: 'list' });
  for (const g of groups) {
    const sw = h('span', { class: 'swatch', 'aria-hidden': 'true' });
    sw.style.background = cssColor(g.color);
    const name = g.label === '' ? h('span', { class: 'dim' }, '(값 없음)') : g.label === OTHER_GROUP ? h('span', { class: 'dim' }, '(기타)') : g.logical ? logicalText(logicalWords(g.label)) : 'shape' in path && path.shape === 'reason' ? h('span', {}, g.label) : data(g.label);
    const b = h('button', { type: 'button', class: 'legend-item', title: '이 값의 요소 고르기' }, sw, name, h('span', { class: 'count' }, fmtCount(g.ids.length)));
    b.addEventListener('click', () => host.selectIds(g.ids));
    list.append(h('li', {}, b));
  }
  // 경로 이름: 클래스·층·형식·재질은 화면 글(번역층이 옮김), 속성 이름·「세트.속성」은 파일 글(15차 — 전에는 모두 파일 글 칸이라 다른 언어 화면에서도 「층」)
  const named = 'attr' in path || 'pset' in path || 'qto' in path;
  const title = named ? data(pathLabel(path), 'legend-path') : h('span', { class: 'legend-path' }, pathLabel(path));
  return h('section', { class: 'legend', 'aria-label': '범례' }, h('div', { class: 'legend-head' }, h('strong', {}, '범례'), title, close), list);
}
