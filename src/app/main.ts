import { installLocalization } from './i18n';
/**
 * 앱 입구: 스타일을 불러오고, 앱을 붙이고, 주소 인자(?open=·?sample)·설치 앱 파일 열기·넣은 화면 파일 받기·서비스 워커를 잇는다.
 * 자동 확인용으로 window.opencadApp을 둔다.
 */
import './styles.css';
import { initAnalytics } from 'opencad-site-kit/analytics';
import { OPENCAD_ANALYTICS } from 'opencad-site-kit/presets/opencad';
import { acceptEmbeddedFiles } from 'opencad-site-kit/embed/app';
import { canUseServiceWorker, consumeLaunchFiles, registerServiceWorker, whenVisible, type SwContainer } from 'opencad-site-kit/pwa/client';
import { IfcApp, type AppSnapshot } from './app';

/** 통계 도구에서 이 앱 이름. site-kit의 OPENCAD_ANALYTICS.apps에 아직 ifc가 없으면 통계·광고를 켜지 않는다 */
const TOOL = 'ifc';

export interface OpencadAppHandle {
  readonly app: IfcApp;
  state(): AppSnapshot;
  openUrl(url: string): Promise<boolean>;
  openSample(): Promise<boolean>;
  cancel(): void;
}

declare global {
  interface Window {
    opencadApp?: OpencadAppHandle;
  }
}

const root = document.getElementById('app');
if (root) {
  // 알 수 없는 앱 이름이면 initAnalytics가 아무것도 하지 않지만, 설정을 바꾸기 전까지 부르지 않는 것을 분명히 해 둔다
  if (Object.prototype.hasOwnProperty.call(OPENCAD_ANALYTICS.apps, TOOL)) initAnalytics(OPENCAD_ANALYTICS, TOOL);
  const app = new IfcApp(root);
  app.mount();
  window.opencadApp = {
    app,
    state: () => app.snapshot(),
    openUrl: (url) => app.openUrl(url),
    openSample: () => app.openSample(),
    cancel: () => app.cancel(),
  };
  // 상대 ?open= 주소는 쪽의 기준 주소로 푼다(언어 쪽은 <base href="../">)
  void app.launch(location.search);
  // 데스크톱 설치 앱으로 연 .ifc(file_handlers)
  consumeLaunchFiles((files) => void app.openFirst(files));
  // 다른 웹페이지에 넣었을 때(iframe) 부모 페이지가 넘기는 파일. 크기로 거르지 않고 앱의 열기와 같은 한도로
  acceptEmbeddedFiles((files) => app.openFirst(files), { accept: ['.ifc', '.ifczip'], maxBytes: Infinity });
  // 오프라인·새 판 알림(배포 빌드만). 워커는 앱 뿌리(assets의 한 단계 위)의 sw.js — 경로를 변수로 둔다(Vite가 묶을 파일로 바꾸지 않게)
  const swPath = '../sw.js';
  if (import.meta.env.PROD && canUseServiceWorker(location, navigator))
    void registerServiceWorker(navigator.serviceWorker as unknown as SwContainer, new URL(swPath, import.meta.url), (apply) => app.offerUpdate(apply), undefined, { onVisible: whenVisible });
  void installLocalization(root, (e, retry) => app.loadFailed(e, retry));
}
