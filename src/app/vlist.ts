/**
 * 가상 목록: 스크롤 상자(scroller) 안 목록(list)에 화면에 보이는 줄과 앞뒤 여유 줄만 만든다(줄 높이 고정).
 * 요소가 수만 개인 공간 트리·검색 결과에서 줄을 모두 만들지 않게 — STEP 뷰어 treeview.ts VList를 줄인 꼴.
 * 높이를 잴 수 없는 환경(숨은 패널·jsdom)에서는 FALLBACK_VIEW 높이만큼 그린다.
 */
export const ROW_H = 28;
const OVERSCAN = 8;
const FALLBACK_VIEW = 600;

export class VList {
  readonly shown = new Map<number, HTMLElement>();
  private raf = 0;
  private readonly ro: ResizeObserver | null = null;
  count = 0;

  constructor(
    readonly list: HTMLElement,
    private readonly scroller: HTMLElement,
    private readonly make: (i: number) => HTMLElement,
    private readonly rowH = ROW_H,
  ) {
    list.classList.add('vlist');
    scroller.addEventListener('scroll', this.onScroll, { passive: true });
    if (typeof ResizeObserver === 'function') (this.ro = new ResizeObserver(() => this.update())).observe(scroller);
  }

  /** 줄 수가 바뀌었거나 줄 내용을 모두 다시 그릴 때 */
  reset(count: number): void {
    this.count = count;
    this.list.style.height = `${count * this.rowH}px`;
    for (const el of this.shown.values()) el.remove();
    this.shown.clear();
    this.update();
  }

  /** 줄 i를 다시 그린다(있을 때만) */
  redraw(i: number): void {
    const old = this.shown.get(i);
    if (!old) return;
    const el = this.place(i);
    old.replaceWith(el);
    this.shown.set(i, el);
  }

  /** 줄 i가 보이게 굴린다 */
  scrollTo(i: number): void {
    const top = i * this.rowH;
    const h = this.scroller.clientHeight || FALLBACK_VIEW;
    const listTop = this.list.offsetTop;
    if (top + listTop < this.scroller.scrollTop) this.scroller.scrollTop = top + listTop;
    else if (top + listTop + this.rowH > this.scroller.scrollTop + h) this.scroller.scrollTop = top + listTop + this.rowH - h;
    this.update();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.scroller.removeEventListener('scroll', this.onScroll);
    this.ro?.disconnect();
  }

  private readonly onScroll = (): void => {
    this.raf ||= requestAnimationFrame(() => {
      this.raf = 0;
      this.update();
    });
  };

  /** 보이는 범위의 줄을 만들고 범위 밖 줄을 뺀다(초점이 든 줄은 남긴다) */
  update(): void {
    const h = this.scroller.clientHeight || FALLBACK_VIEW;
    const top = Math.max(0, this.scroller.scrollTop - this.list.offsetTop);
    const first = Math.max(0, Math.floor(top / this.rowH) - OVERSCAN);
    const last = Math.min(this.count - 1, Math.ceil((top + h) / this.rowH) + OVERSCAN);
    const active = document.activeElement;
    for (const [i, el] of this.shown) {
      if ((i < first || i > last) && !(active && el.contains(active))) {
        el.remove();
        this.shown.delete(i);
      }
    }
    for (let i = first; i <= last; i++) {
      if (this.shown.has(i)) continue;
      const el = this.place(i);
      this.shown.set(i, el);
      // 차례대로 끼운다(화면 읽기·Tab 차례가 줄 차례와 같게)
      let next: HTMLElement | undefined;
      for (const [j, e] of this.shown) if (j > i && (!next || j < Number(next.dataset.i))) next = e;
      if (next && next.parentNode === this.list) this.list.insertBefore(el, next);
      else this.list.append(el);
    }
  }

  private place(i: number): HTMLElement {
    const el = this.make(i);
    el.dataset.i = String(i);
    el.style.position = 'absolute';
    el.style.top = `${i * this.rowH}px`;
    el.style.left = '0';
    el.style.right = '0';
    el.style.height = `${this.rowH}px`;
    return el;
  }
}
