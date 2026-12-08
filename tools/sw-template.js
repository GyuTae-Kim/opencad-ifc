/*
 * OpenCAD IFC 뷰어 서비스 워커(빌드가 opencad-site-kit/pwa/sw-plugin으로 dist/sw.js를 만든다 — VERSION·PRECACHE는 빌드 때 채운다).
 *
 * - 오프라인: 설치할 때 앱 파일(쪽·스크립트·스타일·아이콘·앱 정보)을 이 판의 캐시에 담는다.
 *   쪽(HTML)은 네트워크 먼저(새 배포가 곧바로 보이게 — 안 되면 캐시), 캐시 먼저는 미리 담을 목록과 빌드 결과(assets/)뿐이다.
 *   그 밖(?open=으로 받는 IFC 파일 등)과 앱 범위 밖 주소는 손대지 않는다(바뀐 파일이 옛것으로 열리거나 큰 모형이 캐시에 쌓이지 않게).
 * - 새 판: 새 워커는 설치만 하고 기다린다. 앱의 "새 판" 알림에서 새로 고침을 고르면 SKIP_WAITING을 보내 바꾼다(처음 설치는 바로).
 */
const VERSION = '__VERSION__';
const ASSETS = __PRECACHE__;
const PREFIX = 'opencad-ifc-';
const CACHE = PREFIX + VERSION;
const SCOPE = self.registration.scope;
const PRECACHE_PATHS = new Set(ASSETS.map((a) => new URL(a, SCOPE).pathname));

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(ASSETS.map((a) => new Request(new URL(a, SCOPE), { cache: 'reload' })));
      if (!self.registration.active) await self.skipWaiting();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && PRECACHE_PATHS.has(url.pathname)) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(new Request(url.origin + url.pathname), copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(new Request(url.origin + url.pathname)).then((hit) => hit || caches.match(new URL('./', SCOPE).href)).then((hit) => hit || Response.error())),
    );
    return;
  }
  const rel = url.pathname.slice(new URL(SCOPE).pathname.length);
  if (!PRECACHE_PATHS.has(url.pathname) && !rel.startsWith('assets/')) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: url.pathname.endsWith('.webmanifest') }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        }),
    ),
  );
});
