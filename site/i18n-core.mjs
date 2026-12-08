// 공용 번역기(opencad-site-kit)에 이 앱의 사이트 정보와 OpenCAD 언어 주소 규칙을 넘긴다. 사전은 site/i18n.mjs(빌드·시험)와 앱(src/app/i18n.ts)이 넣는다.
// site-kit의 OPENCAD_SITE.routes.apps에 아직 /opencad-ifc/가 없어 여기서 더한다(site-kit에 더하면 이 줄은 그대로 두어도 된다 — 겹침은 지운다).
import metadata from './metadata.json' with { type: 'json' };
import { configureI18n } from 'opencad-site-kit/i18n/core';
import { OPENCAD_SITE } from 'opencad-site-kit/presets/opencad';
const apps = [...new Set([...(OPENCAD_SITE.routes.apps ?? []), '/opencad-ifc/'])];
configureI18n({ metadata, ...OPENCAD_SITE, routes: { ...OPENCAD_SITE.routes, apps } });
export * from 'opencad-site-kit/i18n/core';
