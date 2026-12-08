/**
 * 3D 뷰어 코어(opencad-viewer3d)를 문서를 열 때 나눠 받는다(dynamic import — 첫 화면 JS에서 코어의 그리기·고르기를 뺀다).
 * 시작 화면(열기·최근 문서·언어)은 코어 없이 그린다. 앱은 코어를 형(type)으로만 가져오고 값은 여기서만 받는다.
 * 열기 단추·끌어 놓기에서 미리 받기 시작하고, 받지 못하면(오프라인에서 새 판 등) 약속을 비워 다음 열기에서 다시 받는다.
 */
type Core = typeof import('./viewerkit');

let pending: Promise<Core> | null = null;

export function loadViewerCore(): Promise<Core> {
  if (!pending) {
    const p = import('./viewerkit');
    pending = p;
    p.catch(() => {
      if (pending === p) pending = null;
    });
  }
  return pending;
}
