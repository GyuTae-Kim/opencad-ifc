// @vitest-environment jsdom
/** 알림이 누를 것을 덮지 않게 패널이 비키는 셈(41차 — toastroom.ts). jsdom은 놓지 않으므로 높이는 손으로 준다 */
import { afterEach, expect, it, vi } from 'vitest';
import { toastRoom } from '../../src/app/toastroom';

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

it('알림 높이만큼 패널을 줄이고, 가려질 초점은 다시 보이게 하며, 시작 화면에서는 손대지 않는다', () => {
  let fit = (): void => undefined;
  const seen: Element[] = [];
  vi.stubGlobal('ResizeObserver', class {
    constructor(run: () => void) {
      fit = run;
    }
    observe(el: Element): void {
      seen.push(el);
    }
  });
  document.body.innerHTML = '<div class="toasts"></div><div class="main"><aside class="panel right"><button></button></aside></div><footer></footer>';
  const [toasts, main, status, panel, button] = ['.toasts', '.main', 'footer', '.panel', 'button'].map((s) => document.querySelector<HTMLElement>(s)!) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  let [mainBottom, height, focusBottom] = [360, 60, 350];
  const room = (): number => parseFloat(main.style.getPropertyValue('--toast-room') || '0');
  const rect = (bottom: () => number, h: () => number) => () => ({ bottom: bottom(), height: h() }) as DOMRect;
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(390);
  Object.defineProperty(toasts, 'offsetHeight', { get: () => height });
  main.getBoundingClientRect = rect(() => mainBottom, () => Math.max(0, mainBottom - 50));
  panel.getBoundingClientRect = rect(() => mainBottom - room(), () => 0);
  button.getBoundingClientRect = rect(() => focusBottom, () => 20);
  const scrolled = (button.scrollIntoView = vi.fn());
  toastRoom(toasts, main, status);
  expect(seen).toEqual([toasts, main, status]);
  fit();
  expect([room(), toasts.style.bottom]).toEqual([0, '38px']);
  button.focus();
  toasts.append('알림', document.createElement('div'));
  fit();
  expect([room(), scrolled.mock.calls]).toEqual([76, [[{ block: 'nearest' }]]]);
  // 이미 넘겨서 보이지 않던 초점은 끌어오지 않는다
  toasts.replaceChildren();
  fit();
  focusBottom = 900;
  toasts.append(document.createElement('div'));
  fit();
  expect([room(), scrolled.mock.calls.length]).toEqual([76, 1]);
  // 많이 쌓여도 패널은 남긴다
  height = 400;
  fit();
  expect(room()).toBe(310 - 120);
  mainBottom = 0;
  fit();
  expect([room(), toasts.style.bottom]).toEqual([0, '']);
});
