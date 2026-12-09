// 앱 안 도구 쪽 목록(opencad-site-kit 「도구 쪽」 — README "도구 쪽"). 빌드의 tools/site.mjs와 도구 쪽 화면(src/convert)이 같이 쓰도록 node 모듈을 가져오지 않는다.
// 쪽의 사이트 정보는 준 열쇠만 앱의 site/metadata.json을 바꾼다(공유 그림·작성자·사이트 이름은 앱 것). 다른 언어 쪽은 앱 사전(site/locales)으로 옮긴다
import csv from './pages/ifc-csv-converter.json' with { type: 'json' };

export const pages = [{ path: 'ifc-csv-converter/', name: 'IFC CSV 변환', metadata: csv }];
