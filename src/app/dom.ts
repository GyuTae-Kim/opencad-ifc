/**
 * 작은 DOM 도우미: 요소 만들기(h), 아이콘(icon), 아이콘 단추(iconButton), 알림(toast), 다음 프레임 한 번(nextFrame).
 * 파일에서 읽은 글(요소 이름·속성 값·GUID)은 data()로 감싸 번역층과 브라우저 번역이 건드리지 않게 한다(translate="no").
 */
import { ICONS, type IconName } from './icons';

type Attrs = Record<string, string | number | boolean | null | undefined>;
export type Child = Node | string | null | undefined | false;

/**
 * 요소 만들기. attrs의 class·text·hidden·disabled를 다루고, 값이 false·null·undefined면 넣지 않는다.
 * html 속성은 두지 않는다 — 아이콘은 icon()이 고정 SVG로 만들고, 파일 글은 늘 글 마디로 넣는다.
 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'hidden') el.hidden = !!v;
    else if (k === 'disabled') (el as HTMLButtonElement).disabled = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** 파일 글 칸: 번역하지 않고 방향을 가둔다(이름에 섞인 방향 바꾸기 글자가 뒤 화면 글까지 뒤집지 않게) */
export function data(text: string, cls = ''): HTMLSpanElement {
  return h('span', { class: `ftext ${cls}`.trim(), translate: 'no', dir: 'auto' }, text);
}

/**
 * 붙여 쓴 이름(ThermalTransmittance)의 파일 글 칸: 좁은 칸에서 낱말 머리(대문자 + 소문자) 앞에서 먼저 줄을 바꾸게 자리(<wbr>)를 둔다.
 * 31차 — 전에는 칸이 차는 글자에서 잘려 「ThermalTransmittanc / e」로 보였다. 글(textContent·복사)은 그대로다
 */
export function nameData(text: string, cls = ''): HTMLSpanElement {
  const el = data('', cls);
  text.split(/(?=[A-Z][a-z])/).forEach((w, i) => el.append(...(i ? [h('wbr', {}), w] : [w])));
  return el;
}

const iconCache = new Map<string, SVGSVGElement>();

/** 아이콘 SVG(이름·크기마다 한 번 만들어 복제 — 큰 나무는 줄마다 아이콘을 만든다) */
export function icon(name: IconName, size = 18): SVGSVGElement {
  const k = `${name}/${size}`;
  let svg = iconCache.get(k);
  if (!svg) {
    const t = document.createElement('template');
    t.innerHTML = `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
    iconCache.set(k, (svg = t.content.firstElementChild as SVGSVGElement));
  }
  return svg.cloneNode(true) as SVGSVGElement;
}

/** 아이콘 + 글 단추(hideLabel이면 글은 화면 읽기에만) */
export function iconButton(name: IconName, label: string, opts: { title?: string; cls?: string; hideLabel?: boolean } = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', class: `btn ${opts.cls ?? ''}`.trim(), title: opts.title ?? label });
  b.append(icon(name), h('span', { class: opts.hideLabel ? 'btn-label sr-only' : 'btn-label' }, label));
  if (opts.hideLabel) b.setAttribute('aria-label', label);
  return b;
}

/** 켜고 끄는 단추의 눌림 상태(aria-pressed와 모양) */
export function setPressed(b: HTMLElement, on: boolean): void {
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.classList.toggle('on', on);
}

/** 논리 값 글(format.ts logicalWords) — 낱말마다 따로 두어 번역층이 옮긴다 */
export function logicalText(words: readonly string[]): HTMLElement {
  return h('span', {}, ...words.flatMap((w, i) => (i ? [', ', h('span', {}, w)] : [h('span', {}, w)])));
}

export type ToastKind = 'info' | 'warn' | 'error';
export interface ToastAction {
  label: string;
  run: () => void;
}

/**
 * 알림 칸(box)에 알림을 넣는다. 많이 쌓이면 오래된 것부터 빼고, ms를 주면 그 뒤 닫는다(마우스·초점이 안에 있으면 미룬다).
 * 돌려준 함수가 알림을 닫는다
 */
export function toast(box: HTMLElement, kind: ToastKind, text: string, opts: { action?: ToastAction; ms?: number; max?: number } = {}): () => void {
  const close = (): void => {
    clearTimeout(timer);
    t.remove();
  };
  const t = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, h('span', { class: 'toast-text' }, text));
  if (opts.action) {
    const a = opts.action;
    const b = h('button', { type: 'button', class: 'toast-act' }, a.label);
    b.addEventListener('click', () => {
      close();
      a.run();
    });
    t.append(b);
  }
  const x = h('button', { type: 'button', class: 'toast-close', title: '닫기', 'aria-label': '닫기' });
  x.append(icon('close', 14));
  x.addEventListener('click', close);
  t.append(x);
  box.append(t);
  const max = opts.max ?? 4;
  while (box.children.length > max) box.firstElementChild?.remove();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  const arm = (): void => {
    clearTimeout(timer);
    if (opts.ms !== undefined && !held) timer = setTimeout(close, opts.ms);
  };
  t.addEventListener('pointerenter', () => ((held = true), arm()));
  t.addEventListener('pointerleave', () => ((held = false), arm()));
  t.addEventListener('focusin', () => ((held = true), arm()));
  t.addEventListener('focusout', (e) => ((held = t.contains((e as FocusEvent).relatedTarget as Node | null)), arm()));
  arm();
  return close;
}

/** 다음 프레임에 한 번(앞 예약은 지운다). 돌려준 수를 다음 부름의 prev로 */
export function nextFrame(prev: number, cb: FrameRequestCallback): number {
  if (prev) cancelAnimationFrame(prev);
  return requestAnimationFrame(cb);
}

/** 글 칸·편집 칸에서 누른 키인지(단축키를 가로채지 않게) */
export function isTextTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/** box 안을 다시 그려도(draw) 그 안에 있던 키보드 초점을 같은 차례의 단추에 남긴다(24차) */
export function keepFocus(box: HTMLElement, draw: () => void): void {
  const at = [...box.querySelectorAll('button')].findIndex((b) => b === document.activeElement);
  draw();
  if (at >= 0) box.querySelectorAll('button')[at]?.focus({ preventScroll: true });
}

/** Blob을 파일로 내려받기 */
export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** 모달 대화 상자(<dialog>) — showModal이 없는 환경(jsdom·옛 브라우저)은 open 속성으로 */
export function openDialog(dlg: HTMLDialogElement): void {
  if (!dlg.isConnected) document.body.append(dlg);
  if (typeof dlg.showModal === 'function') {
    try {
      dlg.showModal();
      return;
    } catch {
      /* 이미 열림 등 — 아래로 */
    }
  }
  dlg.setAttribute('open', '');
}

export function closeDialog(dlg: HTMLDialogElement): void {
  if (typeof dlg.close === 'function') dlg.close();
  else dlg.removeAttribute('open');
  dlg.remove();
}

/**
 * 제목·본문·닫기 단추가 있는 대화 상자 틀. 돌려준 body에 내용을 넣는다.
 * onClose: 어느 길로 닫든(닫기 단추·Esc·돌려준 close) 닫힌 뒤 한 번 부른다
 */
export function dialogFrame(title: string, cls = '', onClose?: () => void): { dlg: HTMLDialogElement; body: HTMLElement; foot: HTMLElement; close: () => void } {
  const dlg = h('dialog', { class: `dlg ${cls}`.trim(), 'aria-labelledby': 'dlg-title' });
  const body = h('div', { class: 'dlg-body' });
  const foot = h('div', { class: 'dlg-foot' });
  const x = h('button', { type: 'button', class: 'dlg-x', title: '닫기', 'aria-label': '닫기' });
  x.append(icon('close', 16));
  let closed = false;
  const close = (): void => {
    closeDialog(dlg);
    if (closed) return;
    closed = true;
    onClose?.();
  };
  x.addEventListener('click', close);
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  dlg.append(h('div', { class: 'dlg-head' }, h('h2', { id: 'dlg-title' }, title), x), body, foot);
  return { dlg, body, foot, close };
}
