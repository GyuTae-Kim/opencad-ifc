/**
 * 작은 띄움 메뉴(표준 뷰·단면·문서 메뉴)와 패널 탭. WAI-ARIA menu·tablist 꼴로 키보드(↑↓·←→·Home·End·Esc)를 받는다.
 */
import { h } from './dom';

export interface MenuItem {
  label: string;
  run: () => void;
  checked?: boolean;
  /** 홀로 켜고 끄는 항목(checked 대신): 지금 켜져 있는지. 눌러도 메뉴를 닫지 않고 표시만 바꾼다(71차). 하나가 다른 것도 켜고 끄므로 모두 다시 묻는다(79차) */
  toggle?: () => boolean;
  disabled?: boolean;
  /** 단축키 표시(글 그대로) */
  key?: string;
  /** 짧은 안내(툴팁) */
  title?: string;
}

let openMenuEl: HTMLElement | null = null;
let closeOpen: (() => void) | null = null;

/** 열린 메뉴를 닫는다 */
export function closeMenu(): void {
  closeOpen?.();
}

/** anchor 아래에 메뉴를 연다(같은 단추로 다시 누르면 닫힌다) */
export function openMenu(anchor: HTMLElement, items: readonly (MenuItem | 'sep')[], label: string): void {
  if (openMenuEl && anchor.getAttribute('aria-expanded') === 'true') return closeMenu();
  closeMenu();
  const menu = h('div', { class: 'menu', role: 'menu', 'aria-label': label });
  const buttons: HTMLButtonElement[] = [];
  const marks: (() => void)[] = [];
  for (const it of items) {
    if (it === 'sep') {
      menu.append(h('div', { class: 'menu-sep', role: 'separator' }));
      continue;
    }
    const b = h('button', { type: 'button', class: 'menu-item', role: it.toggle ? 'menuitemcheckbox' : it.checked === undefined ? 'menuitem' : 'menuitemradio', tabindex: -1, disabled: !!it.disabled, title: it.title });
    const check = h('span', { class: 'check', 'aria-hidden': 'true' });
    const mark = (): void => {
      const on = it.toggle ? it.toggle() : it.checked;
      if (on !== undefined) b.setAttribute('aria-checked', String(on));
      check.textContent = on ? '✓' : '';
    };
    mark();
    if (it.toggle) marks.push(mark);
    b.append(check, h('span', { class: 'menu-label' }, it.label));
    if (it.key) b.append(h('span', { class: 'menu-key', translate: 'no' }, it.key));
    b.addEventListener('click', () => {
      if (it.toggle) {
        it.run();
        return marks.forEach((m) => m());
      }
      closeMenu();
      // 누른 항목은 메뉴와 함께 없어지므로 초점을 메뉴를 연 단추로 돌린다(24차 — 전에는 문서로 빠졌다. 항목이 대화 상자를 열면 닫은 뒤 여기로 돌아온다)
      anchor.focus({ preventScroll: true });
      it.run();
    });
    buttons.push(b);
    menu.append(b);
  }
  const r = anchor.getBoundingClientRect();
  menu.style.top = `${r.bottom + 4}px`;
  // 가로로 든 휴대폰처럼 낮은 화면에서는 남은 높이 안에서 굴린다(71차 — 항목이 하나 늘자 마지막 항목이 화면 밖으로 나갔다)
  menu.style.maxHeight = `${Math.max(120, (window.innerHeight || 600) - r.bottom - 8)}px`;
  document.body.append(menu);
  // 가장 긴 항목만큼 넓은 메뉴를 화면 안에 놓는다(21차 — 너비를 240 px로 쳐 긴 번역이 화면 끝에서 두 줄로 접혔다).
  // 번역층(i18n.ts)은 붙은 뒤의 마이크로태스크(MutationObserver)에서 글을 바꾸므로, 너비는 그다음 마이크로태스크에서 잰다(그리기 전이라 움직여 보이지 않는다)
  queueMicrotask(() => {
    menu.style.left = `${Math.max(4, Math.min(r.left, (window.innerWidth || 800) - menu.offsetWidth - 4))}px`;
  });
  anchor.setAttribute('aria-expanded', 'true');
  const focusAt = (i: number): void => {
    const enabled = buttons.filter((b) => !b.disabled);
    if (!enabled.length) return;
    enabled[(i + enabled.length) % enabled.length]!.focus();
  };
  const onKey = (e: KeyboardEvent): void => {
    const enabled = buttons.filter((b) => !b.disabled);
    const at = enabled.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') focusAt(at + 1);
    else if (e.key === 'ArrowUp') focusAt(at - 1);
    else if (e.key === 'Home') focusAt(0);
    else if (e.key === 'End') focusAt(enabled.length - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') {
      closeMenu();
      anchor.focus({ preventScroll: true });
    } else return;
    e.preventDefault();
  };
  const onDown = (e: PointerEvent): void => {
    if (!menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) closeMenu();
  };
  menu.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', onDown, true);
  openMenuEl = menu;
  closeOpen = () => {
    menu.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDown, true);
    openMenuEl = null;
    closeOpen = null;
  };
  focusAt(Math.max(0, items.filter((x) => x !== 'sep').findIndex((x) => (x as MenuItem).checked)));
}

export interface TabDef {
  id: string;
  label: string;
  body: HTMLElement;
}

/** 탭 묶음(탭 줄 + 패널). select(id)로 바꾼다 */
export function tabs(defs: readonly TabDef[], label: string, onChange?: (id: string) => void): { el: HTMLElement; select: (id: string) => void; current: () => string } {
  const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': label });
  const panels = h('div', { class: 'tab-panels' });
  const btns = new Map<string, HTMLButtonElement>();
  let cur = defs[0]?.id ?? '';
  const select = (id: string, focus = false): void => {
    cur = id;
    for (const d of defs) {
      const b = btns.get(d.id)!;
      const on = d.id === id;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      d.body.hidden = !on;
      if (on && focus) b.focus();
    }
    onChange?.(id);
  };
  for (const d of defs) {
    const b = h('button', { type: 'button', role: 'tab', id: `tab-${d.id}`, 'aria-controls': `panel-${d.id}`, class: 'tab' }, d.label);
    b.addEventListener('click', () => select(d.id));
    b.addEventListener('keydown', (e) => {
      const i = defs.findIndex((x) => x.id === d.id);
      let j = -1;
      if (e.key === 'ArrowRight') j = (i + 1) % defs.length;
      else if (e.key === 'ArrowLeft') j = (i - 1 + defs.length) % defs.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = defs.length - 1;
      if (j < 0) return;
      e.preventDefault();
      select(defs[j]!.id, true);
    });
    btns.set(d.id, b);
    list.append(b);
    d.body.id = `panel-${d.id}`;
    d.body.setAttribute('role', 'tabpanel');
    d.body.setAttribute('aria-labelledby', `tab-${d.id}`);
    d.body.classList.add('tab-panel');
    panels.append(d.body);
  }
  select(cur);
  return { el: h('div', { class: 'tabbox' }, list, panels), select: (id) => select(id), current: () => cur };
}
