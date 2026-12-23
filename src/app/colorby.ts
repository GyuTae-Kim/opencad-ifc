/**
 * 속성별 색칠: 경로(클래스·층·형식·재질·속성)를 고르는 대화 상자와, 결과(ColorByResult)에 팔레트 색을 붙인 범례.
 * 색은 visibility.ts Visibility.setColors로 상태에 두고 앱이 뷰어 겉모습(setItemLooks)으로 건다.
 */
import type { ColorByResult, PropPath, Rgba } from '../contracts';
import { data, dialogFrame, h, logicalText, openDialog } from './dom';
import { fmtCount, logicalWords, parsePath, pathLabel } from './format';
import { cssColor, paletteColor } from './visibility';
import type { Watch } from './client';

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

/** 미리 정한 경로(글 → 경로) */
export const PRESET_PATHS: [string, PropPath][] = [
  ['클래스', { cls: true }],
  ['층', { storey: true }],
  ['형식', { type: true }],
  ['재질', { material: 'name' }],
  ['Name', { attr: 'Name' }],
  ['ObjectType', { attr: 'ObjectType' }],
  ['파일 수량이 형상과 같음', { shape: 'match' }],
];

/** 경로 고르기 칸(미리 정한 것 + 「직접 입력」) — 앱의 색칠·일람표가 함께 쓴다 */
export function pathPicker(label: string, initial = 0): { el: HTMLElement; read: () => PropPath | null } {
  const sel = h('select', { 'aria-label': label });
  PRESET_PATHS.forEach(([name], i) => sel.append(h('option', { value: i }, name)));
  sel.append(h('option', { value: 'custom' }, '직접 입력'));
  sel.value = String(initial);
  const custom = h('input', { type: 'text', placeholder: 'Pset_WallCommon.FireRating', 'aria-label': '속성 경로', hidden: true });
  sel.addEventListener('change', () => (custom.hidden = sel.value !== 'custom'));
  return {
    el: h('span', { class: 'path-pick' }, sel, custom),
    read: () => (sel.value === 'custom' ? parsePath(custom.value) : (PRESET_PATHS[Number(sel.value)]?.[1] ?? null)),
  };
}

/** 색칠 대화 상자 — 고르면 run(path)을 부른다 */
export function colorByDialog(run: (path: PropPath, watch: Watch) => Promise<void>): void {
  const { dlg, body, foot, close } = dialogFrame('속성별 색칠');
  const pick = pathPicker('색칠 기준');
  const msg = h('p', { class: 'note', role: 'status' });
  body.append(h('label', { class: 'field' }, h('span', {}, '기준'), pick.el), h('p', { class: 'hint' }, '직접 입력은 「속성 세트.속성」 꼴입니다. 수량도 같은 꼴로 넣습니다(예: BaseQuantities.NetVolume).'), msg);
  const ok = h('button', { type: 'button', class: 'primary' }, '색칠하기');
  const no = h('button', { type: 'button' }, '취소');
  no.addEventListener('click', close);
  ok.addEventListener('click', async () => {
    const path = pick.read();
    if (!path) {
      msg.textContent = '경로를 읽지 못했습니다. 「속성 세트.속성」 꼴로 넣어 주세요.';
      return;
    }
    ok.disabled = true;
    msg.textContent = '값을 모으는 중…';
    try {
      await run(path, { stopped: () => !dlg.isConnected, progress: (f) => (msg.textContent = `형상을 셈하는 중… ${Math.floor(f * 100)}%`) });
      close();
    } catch {
      msg.textContent = '색칠하지 못했습니다';
      ok.disabled = false;
    }
  });
  foot.append(no, ok);
  openDialog(dlg);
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
