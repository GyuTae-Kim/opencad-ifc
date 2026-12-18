// 이 앱의 사이트 설정(opencad-site-kit): 검색 정보·언어 페이지·앱 정보와 오프라인 서비스 워커. vite.config.ts와 시험이 같이 쓴다.
import metadata from '../site/metadata.json' with { type: 'json' };
import history from '../site/content-history.json' with { type: 'json' };
import '../site/i18n.mjs';
import { pages } from '../site/pages.mjs';
import { defineSite } from 'opencad-site-kit/seo/site-metadata';
import { templateSource } from 'opencad-site-kit/pwa/sw-plugin';

// 앱 정보 원본은 public/manifest.webmanifest(한국어는 그대로 복사): 언어별 앱 정보만 빌드가 쓰고, 링크·홈 화면 이름은 index.html의 것을 언어마다 바꾼다.
// pages: 앱 안 도구 쪽(IFC CSV 변환 — site/pages.mjs). 쪽마다 검색 정보·다섯 언어 쪽·사이트맵 줄·내용 수정일(history.pages)
export const site = defineSite({ metadata, history, manifest: { source: new URL('../public/manifest.webmanifest', import.meta.url) }, pages });

/** 미리 담을 파일: 앱 쪽(뿌리·언어 쪽, 도구 쪽 ifc-csv-converter/와 그 언어 쪽의 index.html), assets의 스크립트·스타일·JSON, 그림·앱 정보, 시작 페이지 안내 그림(guide-*.webp). 소스 맵·공유 그림·사이트맵은 뺀다 */
export const precache = (f) =>
  f !== 'sw.js' && !f.endsWith('.map') && !/(^|\/)(sitemap\.xml|robots\.txt|og-opencad-ifc\.jpg)$/.test(f) &&
  (/^assets\/.+\.(js|css|json)$/.test(f) || /\.(png|svg|ico|webmanifest|webp)$/.test(f) || /(^|\/)index\.html$/.test(f));

/** serviceWorker(offline): 워커 본문은 tools/sw-template.js(새 앱이라 판 이름은 site-kit 기본 규칙) */
export const offline = { source: templateSource(new URL('./sw-template.js', import.meta.url)), precache };
