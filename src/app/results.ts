/**
 * 결과 목록 탭(앞 판과 비교 compareview.ts · IDS 검사 idsview.ts)이 함께 쓰는 것(40차): 앱에 손대는 일(ResultHost), 길어질 수 있는 목록, 결과 색과 범례.
 */
import type { ExpressId, ModelIndexData, Rgba } from '../contracts';
import type { ModelClient } from './client';
import type { ColorGroup } from './colorby';
import { h, type ToastKind } from './dom';
import { fmtCount } from './format';
import { cssColor } from './visibility';
import './compare.css';

export interface ResultHost {
  client: ModelClient;
  index(): ModelIndexData | null;
  /** 형상이 있는 요소 */
  drawn(): Iterable<ExpressId>;
  read(file: Blob): Promise<ArrayBuffer>;
  /** 요소들을 고르고(fit이면 그리로 간다) */
  select(ids: readonly ExpressId[], fit: boolean): void;
  isolate(ids: readonly ExpressId[], label: string): void;
  paint(groups: ColorGroup[], legend: HTMLElement): void;
  unpaint(): void;
  /** 이 요소들을 고른 채 제목·설명(과 종류)을 채운 새 이슈 창을 연다 */
  issue(ids: readonly ExpressId[], title: string, description: string, type?: string): void;
  /** 패널이 3D 보기를 덮는 좁은 화면인지와, 패널을 접는 일 */
  narrow(): boolean;
  peek(): void;
  notify(kind: ToastKind, text: string | (() => string)): void;
  save(blob: Blob, name: string): Promise<boolean>;
  exportName(ext: string, tail: string): string;
}

/** 목록에 한 번에 그리는 줄 수(나머지는 「다음 n개 보기」) */
const LIST_ROWS = 200;

export function action(label: string, run: () => void, attrs: Record<string, string | boolean> = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'mini', ...attrs }, label);
  b.addEventListener('click', run);
  return b;
}

/** 줄이 수만 개여도 바로 뜨는 목록: 처음 몇 줄만 그리고 나머지는 단추로 이어 그린다. show로 줄을 바꾼다 */
export function longList<T>(draw: (row: T) => HTMLElement): { list: HTMLElement; more: HTMLElement; show(rows: readonly T[]): void } {
  const list = h('ul', { class: 'compare-list', role: 'list' });
  const more = h('div');
  let rows: readonly T[] = [];
  let most = LIST_ROWS;
  const fill = (): void => {
    list.append(...rows.slice(list.childElementCount, most).map(draw));
    const left = rows.length - most;
    if (left <= 0) return more.replaceChildren();
    more.replaceChildren(
      action(`다음 ${fmtCount(Math.min(left, LIST_ROWS))}개 보기(남은 ${fmtCount(left)}개)`, () => {
        const at = most;
        most += LIST_ROWS;
        fill();
        list.children[at]?.querySelector('button')?.focus();
      }),
    );
  };
  return {
    list,
    more,
    show: (to) => {
      rows = to;
      most = LIST_ROWS;
      list.replaceChildren();
      fill();
    },
  };
}

/** 누르면 자세한 칸이 열리고 닫히는 줄 */
export function foldRow(lines: (Node | null)[], detail: () => HTMLElement, opened?: () => void): HTMLElement {
  const b = h('button', { type: 'button', class: 'compare-row', 'aria-expanded': 'false' }, ...lines);
  const li = h('li', {}, b);
  b.addEventListener('click', () => {
    const open = li.childElementCount === 1;
    b.setAttribute('aria-expanded', String(open));
    if (!open) return void li.lastElementChild!.remove();
    li.append(detail());
    opened?.();
  });
  return li;
}

/** 결과를 3D 보기에 칠한다: 앞 갈래들에 들지 않은 그려진 요소는 모두 마지막 갈래(rest)로. more는 범례 끝에 더할 줄 */
export function paintResults(host: ResultHost, name: string, sets: [label: string, color: Rgba, ids: readonly ExpressId[]][], rest: string, more?: HTMLElement): void {
  const own = new Set(sets.flatMap((s) => s[2]));
  if (!own.size) return;
  const all: typeof sets = [...sets, [rest, [0.74, 0.76, 0.79, 1], [...host.drawn()].filter((id) => !own.has(id))]];
  const groups = all.filter((s) => s[2].length).map(([label, color, ids]): ColorGroup => ({ label, color, ids: Uint32Array.from(ids) }));
  const item = (g: ColorGroup): HTMLElement => {
    const swatch = h('span', { class: 'swatch', 'aria-hidden': 'true' });
    swatch.style.background = cssColor(g.color);
    const b = h('button', { type: 'button', class: 'legend-item', title: '이 값의 요소 고르기' }, swatch, h('span', {}, g.label), h('span', { class: 'count' }, fmtCount(g.ids.length)));
    b.addEventListener('click', () => host.select([...g.ids], false));
    return h('li', {}, b);
  };
  const head = h('div', { class: 'legend-head' }, h('strong', {}, '범례'), h('span', { class: 'legend-path' }, name), action('색칠 끄기', () => host.unpaint()));
  host.paint(groups, h('section', { class: 'legend', 'aria-label': '범례' }, head, h('ul', { class: 'legend-list', role: 'list' }, ...groups.map(item), more ?? null)));
}
