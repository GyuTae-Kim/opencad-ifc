/*
 * OpenCAD IFC 뷰어 서비스 워커(빌드가 opencad-site-kit/pwa/sw-plugin으로 dist/sw.js를 만든다 — VERSION·PRECACHE는 빌드 때 채운다).
 *
 * - 오프라인: 설치할 때 앱 파일(쪽·스크립트·스타일·아이콘·앱 정보)을 이 판의 캐시에 담는다.
 *   쪽(HTML)은 네트워크 먼저(새 배포가 곧바로 보이게 — 안 되면 캐시), 캐시 먼저는 미리 담을 목록과 빌드 결과(assets/)뿐이다.
 *   그 밖(?open=으로 받는 IFC 파일 등)과 앱 범위 밖 주소는 손대지 않는다(바뀐 파일이 옛것으로 열리거나 큰 모형이 캐시에 쌓이지 않게).
 * - 새 판: 새 워커는 설치만 하고 기다린다. 앱의 "새 판" 알림에서 새로 고침을 고르면 SKIP_WAITING을 보내 바꾼다(처음 설치는 바로).
 */
const VERSION = "cfff5034a69005af";
const ASSETS = ["apple-touch-icon.png","assets/align-CsAvVD6-.js","assets/areadlg-7rylCjWH.js","assets/areagroups-Dfj2j_F4.js","assets/areajobs-YLXGkI45.js","assets/bcfview-BNqDm16h.js","assets/bcfview-DGV7Bo-u.css","assets/billdlg-CUVEqbaP.js","assets/billjobs-5g0kTDlg.js","assets/billprices-DU5Pcy3W.js","assets/billsheet-BW5NyHWl.js","assets/boardbook-C12c-xWb.js","assets/boarddlg-Dw0RBhxF.js","assets/boards-CMzO2_Z1.js","assets/ceiling-4zUJiipZ.js","assets/ceilingbook-F1yL1yCy.js","assets/ceilingdlg-BdaEcEov.js","assets/ceilingjobs-Ds_WbEQf.js","assets/ceilingsheet-4lGS-ujc.js","assets/celldlg-CO0jFQ4f.css","assets/celldlg-Cg5X3MQj.js","assets/cells-DIcrvq31.js","assets/changesheet-CGSWybUL.js","assets/check-CHotJzXj.js","assets/checkbook-BkI2fc2K.js","assets/checkdlg-D20_cdbr.js","assets/checkjobs-BFcjl6ns.js","assets/checksheet-CmgC9oN7.js","assets/clash-BJXF-g5D.js","assets/clashgeom-C2vIBpqb.js","assets/clashview-B2gDQRQx.js","assets/clashview-BEiNL9RZ.css","assets/closest-D7-BNytc.js","assets/compare-lSwUyjFz.js","assets/compareview-Doe-XHEV.js","assets/coursebook-DeyZNEfh.js","assets/coursedlg-DG5e6L-O.js","assets/coursejobs-B9C4Vvs8.js","assets/coursesheet-BjqGTmaA.js","assets/cutjobs-BiEp7hNZ.js","assets/de-BRHC_6Jb.js","assets/deckdlg-Cai30WS5.js","assets/deckjobs-DoS63_Nf.js","assets/decksheet-BbkJKs0p.js","assets/density-Cb70t3JI.js","assets/drawset-oXpmL7qA.js","assets/dxf-CNcilguy.js","assets/elevation-xFctj4CG.js","assets/elevationdlg-BfwaWiWb.js","assets/en-47FBxVze.js","assets/extras-D0btOcQK.js","assets/fire-9j4rXXgU.js","assets/firebook-CyMczF-v.js","assets/firedlg-DNl_WeQU.js","assets/firejobs-DZgKe_Ei.js","assets/firesend-BNQcGruw.js","assets/firesheet-D_QbbmAF.js","assets/format-DIfy6XhJ.js","assets/framedlg-B183hocc.js","assets/framejobs-C4ctO8Cw.js","assets/framesection-DdrdsbGy.js","assets/framesheet-CET0pQza.js","assets/gridlayer-BWsmry6q.js","assets/hints-Cgtn-r4i.js","assets/holedlg-DW5a4IS-.js","assets/holejobs-7JPgQsmV.js","assets/idsview-7RShI1XN.css","assets/idsview-DH5Qevvm.js","assets/ifc-csv-converter-BzQOdT1J.js","assets/ifc-csv-converter-mKc78Wu7.css","assets/ifc2x3-1ScIDS-U.js","assets/ifc4-BogS_OPO.js","assets/ifc4x3-zD2_DEff.js","assets/index-C69tsmW1.js","assets/index-ChA08rEY.css","assets/inspectbar-BFbcwt2U.js","assets/inspectbar-BbrojdFl.css","assets/inspectbook-BYs3cmSv.js","assets/inspectdlg-BBr_Zd5X.js","assets/inspectjobs-B7gG0QDy.js","assets/inspectwork-wB_uOKVQ.js","assets/interiordlg-EeQXK8Ne.js","assets/interiorjobs-DaVkPe-0.js","assets/interiorsheet-Dgh4oc7P.js","assets/ja-C9fNm6w1.js","assets/joinery-Cz7K3bGE.js","assets/joinerybook-D-On10cK.js","assets/joinerydlg-9LecnDP0.js","assets/kindcell-B2XgBkVD.js","assets/laplayers-DUm1jnYV.js","assets/lapview-B-VmqJLw.js","assets/lapvolume-CU-Y97vW.js","assets/layerart-CUgMQ-x6.js","assets/lossbook-CDmdMz4W.js","assets/lossdlg-BvULXZnm.js","assets/lossjobs-DqLUeSp0.js","assets/losssheet-ZsygYcNe.js","assets/make-B316Dynb.js","assets/measure-D9jYypJ5.js","assets/merge-CQYDjCtJ.js","assets/mergegl-CmWompYi.js","assets/mergesave-B4CCBfXU.js","assets/mergesave-BFCvL2iW.css","assets/mesh-ykWEA3UL.js","assets/model.worker-CeM9UWwK.js","assets/model.worker-D_RxnkLY.js","assets/modelsave-Btlwlh0Q.css","assets/modelsave-D6wSi7uT.js","assets/moldbook-DvowduxL.js","assets/molddlg-SHHDHb9n.js","assets/moldgauge-BSZzZbPC.js","assets/moldjobs-BVXEx0wN.js","assets/moldname-CFH-c3Vu.js","assets/overlay-BZerZ4NQ.js","assets/overlay-xjoKpxxn.css","assets/pass-KAqo6u2F.js","assets/passjoin-DxTE2i3c.js","assets/pasts-DAcx34Vz.js","assets/planbar-BqRy5iER.js","assets/planbar-DBK-m3YC.css","assets/planbook-ChvOGjhc.js","assets/plandlg-BJw49Fz-.js","assets/planjobs-Ca_8E5Oa.js","assets/pricelist-CYbCRhXO.js","assets/pricepanel-DBZ81nXf.js","assets/progbar-CrNX2iXL.js","assets/progbar-DGxImUmC.css","assets/progdlg-B7XyK4Nb.js","assets/quantity-D9uvuMXe.js","assets/results-C5Ivx0Qx.css","assets/results-kIIfK33E.js","assets/revise-BS5UGa9-.js","assets/revision-ZNhH1gDS.js","assets/roomdlg-CSrcC4eP.js","assets/roomgauge-CkdZFrf3.js","assets/roomjobs-DiQfbkt7.js","assets/rooms-CIOx88fU.js","assets/rules-Z7xwsXDC.js","assets/schedule-BtxaheO-.js","assets/schedulespec-CQPMIUex.js","assets/seats-3ZQYt0BF.js","assets/sectionturn-DYu65Dut.js","assets/servicedlg-MwaBzmX2.js","assets/servicejobs-DbQYi6D7.js","assets/services-EYrSUbh4.js","assets/setdesk-C7lQFkkK.js","assets/setdesk-D_U2xghQ.css","assets/share-html-lB6zye-p.js","assets/sheetdlg-COCA6j3r.js","assets/sheetdlg-D_fgxYYM.css","assets/solidcut-D4iHVh0f.js","assets/solidgauge-es98fTA7.js","assets/stairdlg-Bs1sEDJj.js","assets/stairgauge-Dgen9AB8.js","assets/stairjobs-v60Y3uRI.js","assets/stairlimits-Dt32Sn15.js","assets/stairs-DdLJG-Bc.js","assets/tasks-CeitIdty.js","assets/thermal-CrXX5G_N.js","assets/thermbook-Chdl3-nO.js","assets/thermdlg-e3BqU8EH.js","assets/thermgauge-bnAq6ol_.js","assets/thermjobs-DAt3ffCy.js","assets/thermsheet-eEjRaSnW.js","assets/tilegauge-CY7apW-X.js","assets/turns-D_XW99NL.js","assets/twins-DkEln1oB.js","assets/viewerkit-Bo8jx0aa.js","assets/viewerkit-DGoS_glV.css","assets/walkbook-BG6e4RVb.js","assets/walkdlg-D1p3Wnzx.js","assets/walkjobs-BRjp6-Ri.js","assets/walksheet-DSnFiAgp.js","assets/walldlg-TbRX9JD7.js","assets/walljobs-ydZmER0i.js","assets/wallsheet-CUW5Lbki.js","assets/wechat-wYAD_Im2.js","assets/workers-RQZIG998.js","assets/xlsx-lAX9yl4w.js","assets/xml-CDHOVuMY.js","assets/zh-CN-CtOcpjtv.js","assets/zip-BzXOg8TH.js","de/","de/manifest.webmanifest","en/","en/manifest.webmanifest","favicon.svg","guide-sample-house-720.webp","icon-192.png","icon-512.png","icon-maskable-512.png","ifc-csv-converter/de/","ifc-csv-converter/en/","ifc-csv-converter/","ifc-csv-converter/ja/","ifc-csv-converter/zh-CN/","./","ja/","ja/manifest.webmanifest","manifest.webmanifest","zh-CN/","zh-CN/manifest.webmanifest"];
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
