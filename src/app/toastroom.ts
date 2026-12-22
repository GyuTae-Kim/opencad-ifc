/**
 * 알림이 누를 것을 덮지 않게 자리를 낸다(41차). 작업 화면의 알림은 상태 막대 바로 위 오른쪽에 뜨고, 그 아래에 있던 패널은 알림 높이만큼 짧아져(안은 넘겨 볼 수 있다) 가려지는 단추가 없다.
 * 오른쪽 패널이 접혀 있으면 3D 보기 위에 뜨고, 좁은 화면에서는 왼쪽 아래의 범례·이슈 막대가 그 위로 비킨다. 문서를 열 때 뷰어와 함께 받는다(viewerkit.ts). 꾸밈은 toastroom.css
 */
import './toastroom.css';

/** 알림과 패널 사이, 알림과 상태 막대 사이(px) */
const GAP = 8;
/** 알림이 여럿 쌓여도 패널에 남기는 높이(px) */
const KEEP = 120;

export function toastRoom(toasts: HTMLElement, main: HTMLElement, status: HTMLElement): void {
  const fit = (): void => {
    const area = main.getBoundingClientRect();
    // 시작 화면에서는 styles.css의 자리 그대로
    const work = area.height > 0;
    toasts.style.bottom = work ? `${document.documentElement.clientHeight - area.bottom + GAP}px` : '';
    const room = work && toasts.childElementCount ? Math.max(0, Math.min(toasts.offsetHeight + 2 * GAP, area.height - KEEP)) : 0;
    const at = document.activeElement;
    const panel = at?.closest('.panel');
    const seen = !!panel && at!.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom;
    main.style.setProperty('--toast-room', `${room}px`);
    // 보이던 초점이 짧아진 패널 밖으로 나가면 다시 보이게
    if (seen && at!.getBoundingClientRect().bottom > panel!.getBoundingClientRect().bottom) at!.scrollIntoView({ block: 'nearest' });
  };
  if (typeof ResizeObserver !== 'function') return;
  const watch = new ResizeObserver(fit);
  for (const el of [toasts, main, status]) watch.observe(el);
}
