// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TreeModel } from '../../src/app/tree';
import { TreeView, type TreeViewHost } from '../../src/app/treeview';
import { Visibility, XRAY_ALPHA, defaultHiddenClasses } from '../../src/app/visibility';
import { smallIndex } from './fakes';

afterEach(() => {
  document.body.innerHTML = '';
});

function host(model: TreeModel, vis = new Visibility(model)) {
  return {
    select: vi.fn<TreeViewHost['select']>(),
    fit: vi.fn<TreeViewHost['fit']>(),
    toggleVisible: vi.fn<TreeViewHost['toggleVisible']>(),
    isVisible: (n) => vis.visible(model.t.ids[n]!),
    isSelected: () => false,
  } satisfies TreeViewHost;
}

describe('TreeModel', () => {
  it('expands down to the storeys at first and lists visible rows in tree order', () => {
    const d = smallIndex();
    const m = new TreeModel(d.tree, d.classes);
    expect([...m.rows]).toEqual([0, 1, 2, 3, 7]);
    expect(m.depth[3]).toBe(3);
    expect(m.label(5)).toBe('IfcDoor'); // 이름이 빈 요소는 클래스 이름
    expect(m.elementCount()).toBe(4);
    m.toggle(3);
    expect([...m.rows]).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect([...m.subtreeIds(3)].sort((a, b) => a - b)).toEqual([4, 10, 11, 12]);
    expect(m.siblingInfo(7)).toEqual([2, 2]);
  });

  it('reveals a hidden node by opening its ancestors', () => {
    const d = smallIndex();
    const m = new TreeModel(d.tree, d.classes);
    expect(m.rowOf(8)).toBe(-1);
    expect(m.reveal(m.nodeOf(13))).toBe(true);
    expect(m.rowOf(8)).toBe(5);
  });
});

describe('TreeView', () => {
  it('renders ARIA tree rows with level, set size, class and file-text names', () => {
    const d = smallIndex();
    const m = new TreeModel(d.tree, d.classes);
    const view = new TreeView(m, host(m));
    document.body.append(view.el);
    const rows = [...view.el.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    expect(rows).toHaveLength(5);
    const storey = rows[3]!;
    expect(storey.getAttribute('aria-level')).toBe('4');
    expect(storey.getAttribute('aria-setsize')).toBe('2');
    expect(storey.getAttribute('aria-expanded')).toBe('false');
    expect(storey.querySelector('.cls')!.textContent).toBe('IfcBuildingStorey');
    const name = storey.querySelector('.name')!;
    expect(name.textContent).toBe('1층');
    expect(name.getAttribute('translate')).toBe('no');
    // 탭 멈춤은 한 줄
    expect(rows.filter((r) => r.tabIndex === 0)).toHaveLength(1);
  });

  it('expands with the chevron, selects on click and fits on double click', () => {
    const d = smallIndex();
    const m = new TreeModel(d.tree, d.classes);
    const h = host(m);
    const view = new TreeView(m, h);
    document.body.append(view.el);
    const storey = view.el.querySelectorAll<HTMLElement>('[role="treeitem"]')[3]!;
    storey.querySelector<HTMLButtonElement>('.tw')!.click();
    expect(view.el.querySelectorAll('[role="treeitem"]')).toHaveLength(8);
    const wall = [...view.el.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((r) => r.querySelector('.name')!.textContent === '벽-01')!;
    wall.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(h.select).toHaveBeenCalledWith(4, false);
    wall.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2, ctrlKey: true }));
    expect(h.select).toHaveBeenLastCalledWith(4, true);
    expect(h.fit).toHaveBeenCalledWith(4);
  });

  it('shows IfcSpace as hidden by default and toggles visibility through the host', () => {
    const d = smallIndex();
    const m = new TreeModel(d.tree, d.classes);
    m.toggle(3);
    const h = host(m);
    const view = new TreeView(m, h);
    document.body.append(view.el);
    const space = [...view.el.querySelectorAll<HTMLElement>('[role="treeitem"]')].find((r) => r.querySelector('.name')!.textContent === '거실')!;
    expect(space.classList.contains('off')).toBe(true);
    space.querySelector<HTMLButtonElement>('.eye')!.click();
    expect(h.toggleVisible).toHaveBeenCalledWith(6);
  });

  it('moves with arrow keys and opens with ArrowRight', () => {
    const d = smallIndex();
    const m = new TreeModel(d.tree, d.classes);
    const view = new TreeView(m, host(m));
    document.body.append(view.el);
    const list = view.el.querySelector<HTMLElement>('[role="tree"]')!;
    for (let i = 0; i < 3; i++) list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(m.expanded[3]).toBe(1);
  });
});

describe('Visibility', () => {
  it('hides spaces by default, isolates, and ghosts the rest with X-ray', () => {
    const d = smallIndex();
    const m = new TreeModel(d.tree, d.classes);
    expect([...defaultHiddenClasses(m)]).toEqual([7]);
    const v = new Visibility(m);
    expect(v.visible(12)).toBe(false);
    expect(v.visible(10)).toBe(true);
    v.isolate([10, 11], '고른 것');
    expect(v.visible(13)).toBe(false);
    v.xray = true;
    expect(v.visible(13)).toBe(true);
    expect(v.look(13)).toEqual({ opacity: XRAY_ALPHA, pickable: false });
    expect(v.look(10)).toBeNull();
    v.showAll();
    v.setClassVisible(7, true);
    expect(v.visible(12)).toBe(true);
    expect(v.xrayAll).toBe(true);
  });

  // 37차: 존의 실을 함께 고르고 「고른 것만 보기」를 누르면 빈 화면이었다
  it('shows picked elements of a hidden class only while they are isolated', () => {
    const d = smallIndex();
    const v = new Visibility(new TreeModel(d.tree, d.classes));
    v.isolate([12, 10], '고른 것', true, [12]);
    expect([v.visible(12), v.visible(10), v.visible(13), v.hiddenClasses.has(7)]).toEqual([true, true, false, true]);
    v.showAll();
    expect(v.visible(12)).toBe(false);
    v.isolate([12, 10], '고른 것', true, [12]);
    // 다른 격리(층)는 실을 보이지 않는다
    v.isolate([12, 10], '1층');
    expect(v.visible(12)).toBe(false);
  });

  it('shows one element of a hidden class from its tree row, but not the hidden-class elements under a parent row', () => {
    const d = smallIndex();
    const m = new TreeModel(d.tree, d.classes);
    const v = new Visibility(m);
    const storey = m.nodeOf(4);
    // 층을 끄고 다시 켜도 그 안의 실(클래스째 숨김)은 나오지 않는다
    v.setNodeVisible(4, m.subtreeIds(storey), false);
    expect(v.visible(10)).toBe(false);
    v.setNodeVisible(4, m.subtreeIds(storey), true);
    expect(v.visible(10)).toBe(true);
    expect(v.visible(12)).toBe(false);
    // 실 줄의 보이기 단추: 그 실만 켠다(클래스 체크는 그대로 꺼짐)
    v.setNodeVisible(12, m.subtreeIds(m.nodeOf(12)), true);
    expect(v.visible(12)).toBe(true);
    expect(v.hiddenClasses.has(7)).toBe(true);
    // 「모두 보이기」는 따로 켠 것을 그대로 두고, 줄에서 다시 끄면 클래스 숨김으로 돌아간다
    v.showAll();
    expect(v.visible(12)).toBe(true);
    v.setNodeVisible(12, m.subtreeIds(m.nodeOf(12)), false);
    v.showAll();
    expect(v.visible(12)).toBe(false);
    // 클래스 체크가 정한다: 따로 켠 것도 클래스를 끄면 숨는다
    v.setNodeVisible(12, [12], true);
    v.setClassVisible(7, false);
    expect(v.visible(12)).toBe(false);
  });
});
