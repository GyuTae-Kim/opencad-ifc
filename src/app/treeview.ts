/**
 * 공간 트리 화면(대지 → 건물 → 층 → 실 → 요소): 가상 목록(VList)으로 보이는 줄만 그린다.
 * WAI-ARIA tree — 줄마다 aria-level·aria-setsize·aria-posinset, 탭 멈춤은 한 줄(roving tabindex).
 * ↑↓ 앞뒤 줄, → 펼치기·첫 자식, ← 접기·부모, Home·End, Enter·Space 고르기(Ctrl·⌘이면 더해 고르기).
 * 줄 누르기 = 고르기, 두 번 누르기 = 맞춰 보기, 눈 단추 = 그 아래까지 숨기기·보이기.
 */
import type { ExpressId } from '../contracts';
import { data, h, icon } from './dom';
import type { TreeModel } from './tree';
import { ROW_H, VList } from './vlist';

export interface TreeViewHost {
  /** 마디를 골랐다(additive: Ctrl·⌘·Shift) */
  select(node: number, additive: boolean): void;
  /** 마디(그 아래까지)를 맞춰 본다 */
  fit(node: number): void;
  /** 눈 단추: 마디 아래까지 보이기를 뒤집는다 */
  toggleVisible(node: number): void;
  /** 마디가 보이는지 */
  isVisible(node: number): boolean;
  /** 고른 요소인지 */
  isSelected(id: ExpressId): boolean;
}

export class TreeView {
  readonly el: HTMLElement;
  private readonly list: HTMLElement;
  private readonly vlist: VList;
  /** 탭 멈춤 줄(보이는 줄 차례) */
  private focusRow = 0;

  constructor(
    readonly model: TreeModel,
    private readonly host: TreeViewHost,
  ) {
    this.list = h('div', { class: 'tree', role: 'tree', 'aria-label': '공간 트리', 'aria-multiselectable': 'true' });
    this.el = h('div', { class: 'tree-scroll' }, this.list);
    this.vlist = new VList(this.list, this.el, (i) => this.row(i), ROW_H);
    this.list.addEventListener('keydown', (e) => this.onKey(e));
    this.vlist.reset(model.rows.length);
  }

  /**
   * 줄을 새로 만들어도 트리 안에 있던 초점을 탭 멈춤 줄에 남긴다(24차 — 전에는 줄을 누르거나 Enter로 고르면 누른 줄이 새 줄로 바뀌며
   * 초점이 문서로 빠져, 화살표 키가 이어지지 않았다)
   */
  private draw(run: () => void): void {
    const had = this.list.contains(document.activeElement);
    run();
    if (had) this.vlist.shown.get(this.focusRow)?.focus({ preventScroll: true });
  }

  /** 펼침·이름·고르기·보이기가 바뀐 뒤 다시 그린다 */
  refresh(): void {
    this.focusRow = Math.min(this.focusRow, Math.max(0, this.model.rows.length - 1));
    this.draw(() => this.vlist.reset(this.model.rows.length));
  }

  /** 마디를 보이게(조상을 펼치고 굴린다) — 3D에서 고른 것을 트리에서 찾을 때 */
  reveal(node: number): void {
    if (node < 0) return;
    this.draw(() => {
      if (this.model.reveal(node)) this.vlist.reset(this.model.rows.length);
      const r = this.model.rowOf(node);
      if (r < 0) return;
      this.focusRow = r;
      this.vlist.scrollTo(r);
      this.redrawAll();
    });
  }

  /** 지금 보이는 줄만 다시 그린다(고르기·보이기 바뀜) */
  redrawAll(): void {
    this.draw(() => {
      for (const i of [...this.vlist.shown.keys()]) this.vlist.redraw(i);
    });
  }

  dispose(): void {
    this.vlist.dispose();
  }

  private row(i: number): HTMLElement {
    const m = this.model;
    const n = m.rows[i]!;
    const id = m.t.ids[n]!;
    const kids = m.hasChildren(n);
    const open = !!m.expanded[n];
    const [setsize, pos] = m.siblingInfo(n);
    const vis = this.host.isVisible(n);
    const sel = this.host.isSelected(id);
    const row = h('div', {
      class: `tree-row${sel ? ' sel' : ''}${vis ? '' : ' off'}`,
      role: 'treeitem',
      'aria-level': m.depth[n]! + 1,
      'aria-setsize': setsize,
      'aria-posinset': pos,
      'aria-selected': sel ? 'true' : 'false',
      'aria-expanded': kids ? (open ? 'true' : 'false') : null,
      tabindex: i === this.focusRow ? 0 : -1,
    });
    row.style.paddingLeft = `${4 + m.depth[n]! * 14}px`;
    const tw = h('button', { type: 'button', class: 'tw', tabindex: -1, 'aria-hidden': 'true', hidden: !kids });
    tw.append(icon(open ? 'chevronDown' : 'chevronRight', 14));
    tw.addEventListener('click', (e) => {
      e.stopPropagation();
      m.toggle(n);
      this.focusRow = m.rowOf(n);
      this.refresh();
    });
    const eye = h('button', { type: 'button', class: 'eye', tabindex: -1, title: vis ? '숨기기' : '보이기', 'aria-label': vis ? '숨기기' : '보이기' });
    eye.append(icon(vis ? 'eye' : 'eyeOff', 15));
    eye.addEventListener('click', (e) => {
      e.stopPropagation();
      this.focusRow = i;
      this.host.toggleVisible(n);
    });
    // 번호 0 마디는 워커가 층에 들지 않은 요소를 모은 「미배정」 마디(ifc/model spatial.ts UNASSIGNED_NAME — 파일 개체가 아님): 이름은 화면 글(번역층이 옮김),
    // 클래스 칸은 비운다(15차 — 전에는 파일 글 칸이라 다른 언어 화면에서도 「미배정」이었고 클래스 칸에 「#65535」가 보였다)
    const virtual = id === 0;
    row.append(tw, eye, h('span', { class: 'cls', translate: 'no' }, virtual ? '' : m.className(n)), virtual ? h('span', { class: 'name' }, m.label(n)) : data(m.label(n), 'name'));
    row.addEventListener('click', (e) => {
      this.focusRow = i;
      this.host.select(n, e.ctrlKey || e.metaKey || e.shiftKey);
      if (e.detail === 2) this.host.fit(n);
    });
    return row;
  }

  private focus(i: number): void {
    const rows = this.model.rows;
    if (!rows.length) return;
    this.focusRow = Math.max(0, Math.min(rows.length - 1, i));
    this.vlist.scrollTo(this.focusRow);
    for (const [j, el] of this.vlist.shown) el.tabIndex = j === this.focusRow ? 0 : -1;
    this.vlist.shown.get(this.focusRow)?.focus();
  }

  private onKey(e: KeyboardEvent): void {
    const m = this.model;
    const n = m.rows[this.focusRow];
    if (n === undefined) return;
    let handled = true;
    switch (e.key) {
      case 'ArrowDown':
        this.focus(this.focusRow + 1);
        break;
      case 'ArrowUp':
        this.focus(this.focusRow - 1);
        break;
      case 'Home':
        this.focus(0);
        break;
      case 'End':
        this.focus(m.rows.length - 1);
        break;
      case 'ArrowRight':
        if (m.hasChildren(n) && !m.expanded[n]) {
          m.toggle(n, true);
          this.refresh();
          this.focus(this.focusRow);
        } else if (m.hasChildren(n)) this.focus(this.focusRow + 1);
        break;
      case 'ArrowLeft':
        if (m.expanded[n] && m.hasChildren(n)) {
          m.toggle(n, false);
          this.refresh();
          this.focus(this.focusRow);
        } else {
          const p = m.t.parent[n]!;
          if (p >= 0) this.focus(m.rowOf(p));
        }
        break;
      case 'Enter':
      case ' ':
        this.host.select(n, e.ctrlKey || e.metaKey || e.shiftKey);
        break;
      default:
        handled = false;
    }
    if (handled) e.preventDefault();
  }
}
