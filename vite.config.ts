import { defineConfig } from 'vitest/config';

/**
 * 앱(index.html → src/app/main.ts)과 워커(src/worker/*.worker.ts) 빌드, vitest 설정.
 * GitHub Pages 프로젝트 사이트(https://gyutae-kim.github.io/opencad-ifc/)에서 돌도록 상대 경로로 낸다.
 * 언어 페이지·검색 정보·서비스 워커(opencad-site-kit 플러그인)는 앱 화면 작업에서 더한다.
 */
export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: true },
  worker: { format: 'es' },
  server: { port: 4404 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 120_000 },
});
