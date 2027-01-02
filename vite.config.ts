import { siteLocalization } from 'opencad-site-kit/i18n/localization-plugin';
import { siteInputs, siteMetadata } from 'opencad-site-kit/seo/site-plugin';
import { serviceWorker } from 'opencad-site-kit/pwa/sw-plugin';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { localWorkers } from './tests/local-workers';
import { offline, site } from './tools/site.mjs';

/**
 * 앱(index.html → src/app/main.ts)·앱 안 도구 쪽(ifc-csv-converter/index.html → src/convert/main.ts)과 워커(src/worker/*.worker.ts) 빌드, vitest 설정.
 * GitHub Pages 프로젝트 사이트(https://gyutae-kim.github.io/opencad-ifc/)에서 돌도록 상대 경로로 낸다.
 * 언어 페이지·검색 정보·언어별 앱 정보와 빌드 끝의 오프라인 서비스 워커(dist/sw.js)는 공용 도구(opencad-site-kit)가 tools/site.mjs 설정으로 만든다.
 */
/** 시작 페이지 안내(site/start-guide.html)를 index.html의 <!-- start-guide --> 자리에 넣는다 — 번역(post)보다 먼저라 언어 쪽도 사전으로 옮긴다 */
const startGuide = (): Plugin => {
  let root = '.';
  return {
    name: 'opencad-ifc-start-guide',
    configResolved: (config) => {
      root = config.root;
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace('<!-- start-guide -->', () => readFileSync(join(root, 'site/start-guide.html'), 'utf8').trim()),
    },
  };
};

export default defineConfig({
  base: './',
  plugins: [startGuide(), siteLocalization(site), siteMetadata(site), serviceWorker(offline)],
  build: {
    target: 'es2022',
    sourcemap: true,
    // 입구: 앱 뿌리(index)와 도구 쪽(tools/site.mjs의 pages — IFC CSV 변환 ifc-csv-converter/index.html). 검색 정보·언어 쪽은 공용 사이트 도구가 쪽마다 만든다
    rollupOptions: { input: siteInputs(site) },
  },
  worker: { format: 'es' },
  // 워커만 쓰는 earcut을 처음부터 미리 묶어, 첫 해석 때 개발 서버가 페이지를 다시 읽지 않게 한다
  optimizeDeps: { include: ['earcut'] },
  server: {
    port: 4404,
    // .runtime/(확인용 표본·임시 파일)이 바뀌어도 페이지를 다시 읽지 않는다
    watch: { ignored: ['**/.runtime/**'] },
  },
  // 53차: 아무 일 없이 오래 기다리는 시험을 알리고 막는다(tests/idle-wait.ts). 61차: 파일이 끝난 뒤 울리는 시계를 부르지 않는다(tests/file-end-timers.ts — 첫째여야 모든 시계를 본다)
  // 133차: beforeAll에서 모델을 여는 시험이 많아 그 한도(기본 10초)도 시험과 같게 둔다
  test: { include: ['tests/**/*.test.ts'], testTimeout: 120_000, hookTimeout: 120_000, setupFiles: ['./tests/compile-cache.ts', './tests/file-end-timers.ts', './tests/idle-wait.ts', './tests/fast-dom.ts'], ...localWorkers },
});
