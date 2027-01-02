/*
 * OpenCAD IFC 뷰어 서비스 워커(빌드가 opencad-site-kit/pwa/sw-plugin으로 dist/sw.js를 만든다 — VERSION·PRECACHE는 빌드 때 채운다).
 *
 * - 오프라인: 설치할 때 앱 파일(쪽·스크립트·스타일·아이콘·앱 정보)을 이 판의 캐시에 담는다.
 *   쪽(HTML)은 네트워크 먼저(새 배포가 곧바로 보이게 — 안 되면 캐시), 캐시 먼저는 미리 담을 목록과 빌드 결과(assets/)뿐이다.
 *   그 밖(?open=으로 받는 IFC 파일 등)과 앱 범위 밖 주소는 손대지 않는다(바뀐 파일이 옛것으로 열리거나 큰 모형이 캐시에 쌓이지 않게).
 * - 새 판: 새 워커는 설치만 하고 기다린다. 앱의 "새 판" 알림에서 새로 고침을 고르면 SKIP_WAITING을 보내 바꾼다(처음 설치는 바로).
 */
const VERSION = "b60a56f07179d276";
const ASSETS = ["apple-touch-icon.png","assets/align-CsAvVD6-.js","assets/areadlg-CcY4tGfg.js","assets/areagroups-BJf2-sJw.js","assets/areajobs-CyfXmK_7.js","assets/assetdlg-BdpOZ7_Y.js","assets/assetjobs-Bba_A83e.js","assets/assets-DnMtLkhY.js","assets/baybook-LLJ16aQ4.js","assets/baydlg-QcfCTdhL.js","assets/bayjobs-GpjuOeuG.js","assets/bays-BbbgTfd4.js","assets/baysheet-BOdQ_iZY.js","assets/bcfview-BQESikTu.js","assets/bcfview-DGV7Bo-u.css","assets/bill-B2bhPf_Z.js","assets/billdlg-Dy7adPhG.js","assets/billjobs-CSpSPwSA.js","assets/billprices-009hCAvn.js","assets/billsheet-DsOws_0L.js","assets/boardbook-DVWhf_cj.js","assets/boarddlg-B5K3ycow.js","assets/boards-Cdx5ZdxO.js","assets/cardesk-BaQEQ4NQ.js","assets/ceiling-CHk4C2np.js","assets/ceilingbook-B0QN2whc.js","assets/ceilingdlg-C62c2AEL.js","assets/ceilingjobs-DKcol23O.js","assets/ceilingsheet-BZN5QUZt.js","assets/celldlg-CO0jFQ4f.css","assets/celldlg-ChGAYxO4.js","assets/cells-CPKcFoxP.js","assets/changesheet-yM9UofFa.js","assets/check-DU7V6iA1.js","assets/checkbook-BjTaaiS2.js","assets/checkdlg-CPzA5Ivl.js","assets/checkjobs-BQYQ8kpZ.js","assets/checksheet-OC-lE50z.js","assets/clash-B3Vl8RuT.js","assets/clashgeom-C2vIBpqb.js","assets/clashview-BEiNL9RZ.css","assets/clashview-BYCT6wKl.js","assets/closest-D7-BNytc.js","assets/colordlg-CYGXmMQy.js","assets/compare-B0mXeI0N.js","assets/compareview-BklqyaEJ.js","assets/coursebook-B8wGQABy.js","assets/coursedlg-8n0W_mq8.js","assets/coursejobs-DX7J5_qT.js","assets/coursesheet-CfJQl3oa.js","assets/cutjobs-CmOyqQTO.js","assets/de-BeaUQgi2.js","assets/deckdlg-DaUJIFhe.js","assets/deckjobs-CS-VYgmB.js","assets/decksheet-ClrF6c0f.js","assets/density-zbtap5oR.js","assets/dewbook-BJ_UhfHD.js","assets/dewdlg-Ecd1z29t.js","assets/dewjobs-Bm5WyQ8L.js","assets/dewsheet-CX7bVfJF.js","assets/digbook-0-kesnwi.js","assets/digdlg-BwMUgChv.js","assets/digjobs-NXDMBvRA.js","assets/digsheet-Wl0Pg3rA.js","assets/drainbook-CprSEvum.js","assets/draindlg-Bi6Cd1no.js","assets/draingauge-DzS7mj4j.js","assets/drainjobs-BiFS4xeM.js","assets/drainlow-BTOEypRM.js","assets/drains-XQB9ueed.js","assets/drainsheet-DxMyKhXE.js","assets/drawset-CksuZHw0.js","assets/drivebook-DymLHyUM.js","assets/drivedlg-Dkk4hpkp.js","assets/drivejobs-xopJ3ylE.js","assets/dxf-Pyp5tXU7.js","assets/elevation-BWpyHvcE.js","assets/elevationdlg-DBXtcGNi.js","assets/en-CjPIu4a1.js","assets/extras-B85-VrFw.js","assets/fallbook-F2pfrVNQ.js","assets/falldlg-BuwWSUaR.js","assets/falljobs-CcBobCdc.js","assets/fallsend-Boc3Imw5.js","assets/fallsheet-Bl6-Pqb1.js","assets/fire-BfbngN01.js","assets/firebook-Ci7FHKv4.js","assets/firedlg-83jhHASN.js","assets/firegauge-cskkpfp2.js","assets/firejobs-K5mRrgil.js","assets/firesend-CeEnX1iA.js","assets/firesheet-BSCQE_nT.js","assets/floorplan-D6LE8Rdc.js","assets/flowbook-BIfSV8Gk.js","assets/flowdlg-CZZsOG6S.js","assets/flowgrow-Ds5LzdPO.js","assets/flowjobs-CFjnn_Km.js","assets/flowsheet-Dvxd9896.js","assets/format-B_qej0lD.js","assets/framedlg-BXKRQjfk.js","assets/framejobs-CQlhRAX6.js","assets/framesection-DdrdsbGy.js","assets/framesheet-CH4EJg_3.js","assets/gridlayer-BppaQ8le.js","assets/hangbook-DNwkp0Ae.js","assets/hangdlg-CVG2Pnfq.js","assets/hangjobs-DpEgBdnt.js","assets/hangsheet-CQT9wNfm.js","assets/hints-BFbGcBYR.js","assets/holedlg-DTeo9O83.js","assets/holejobs-CgikD0wW.js","assets/idsview-7RShI1XN.css","assets/idsview-DNirvwD-.js","assets/ifc-csv-converter-21bDF5sV.js","assets/ifc-csv-converter-mKc78Wu7.css","assets/ifc2x3-1ScIDS-U.js","assets/ifc4-BogS_OPO.js","assets/ifc4x3-zD2_DEff.js","assets/index-ChA08rEY.css","assets/index-DV1XY9yH.js","assets/inside-BFY0fjf9.js","assets/inspectbar-BbrojdFl.css","assets/inspectbar-COFsy2aC.js","assets/inspectbook-18QQBMY8.js","assets/inspectdlg-D7k4kS2z.js","assets/inspectjobs-VKM6L9tk.js","assets/inspectwork-Dh8-9mK0.js","assets/interiordlg-CuZe4K8G.js","assets/interiorjobs-6Ee0cHR2.js","assets/interiorsheet-1ffPUMdL.js","assets/ja-BKPLnRzv.js","assets/joinery-CrTqHZBz.js","assets/joinerybook-D_KcXgCl.js","assets/joinerydlg-D29RuWbK.js","assets/keysdlg-CcotrmSx.js","assets/kindcell-035aHEjv.js","assets/laplayers-CDgVhY_0.js","assets/lapview-DgKpGMed.js","assets/lapvolume-CQhfi62l.js","assets/layerart-BPEhTEMs.js","assets/liftbook-ZUuQTu5H.js","assets/liftdlg-CJugwBhM.js","assets/liftjobs-Bu2igdpv.js","assets/liftpath-BYQujOfG.js","assets/liftsheet-8QSsJ6z1.js","assets/lightbook-V9g0SBy0.js","assets/lightdlg-cueT_c3Y.js","assets/lightjobs-DGqcFEZO.js","assets/lightsheet-DnQjkacy.js","assets/lossbook-Bm4x1y1H.js","assets/lossdlg-DCJD4BXM.js","assets/lossjobs-BuDqWyIw.js","assets/losssheet-CTAPHN35.js","assets/make-CeX1SeF8.js","assets/measure-N69h33O-.js","assets/mend-CbgoLhBM.js","assets/merge-DbzzKkYs.js","assets/mergegl-Bx5znT5o.js","assets/mergesave-BFCvL2iW.css","assets/mergesave-Dsjj8Xfu.js","assets/mesh-ykWEA3UL.js","assets/model.worker-XtTK9csW.js","assets/model.worker-Y5COvk-F.js","assets/modelsave-Btlwlh0Q.css","assets/modelsave-Lms6mry-.js","assets/moldbook-C-OJxPNg.js","assets/molddlg-BnqhtEeB.js","assets/moldgauge-kxiiTIEH.js","assets/moldjobs-BPwNiWrR.js","assets/moldname-DvkTHfUF.js","assets/money-kDDk5fTh.js","assets/movebook-BMz41w17.js","assets/movedlg-DfZjNnKW.js","assets/movejobs-B1FRZkvs.js","assets/movesheet-DsOXMOUM.js","assets/outlooks-DnPmyYg2.js","assets/overlay-DfbYMfDw.js","assets/overlay-xjoKpxxn.css","assets/pass-C1LDjKL1.js","assets/passjoin-SuVdJGIq.js","assets/pasts-ZIegcHz4.js","assets/place-CpD_Ipyz.js","assets/planbar-BX3HNQsL.js","assets/planbar-DBK-m3YC.css","assets/planbook-BkLP70p5.js","assets/plancal-CrWJSQhO.js","assets/plandays-Bh53GJ9V.js","assets/plandlg-rZ4EAjwd.js","assets/planjobs-CBI7utQk.js","assets/plantags-DHTPrpAP.js","assets/pourbook-i9I-oHBx.js","assets/pourdlg-CwdsCvkE.js","assets/pourgauge-Ch8eg_TX.js","assets/pourjobs-Bpl-OcUe.js","assets/pourpad-6_QDbgiP.css","assets/pourplan-C_FwNBuO.js","assets/poursheet-C9QY73Gg.js","assets/pricelist-DrJZ4iOT.js","assets/pricepanel-B5Dm5Lff.js","assets/progbar-CCrK5BrW.js","assets/progbar-DGxImUmC.css","assets/progbook-CrizAvan.js","assets/progdlg-DXXY4dKc.js","assets/progpad-BP4vQRW6.js","assets/progsheet-lLS26HR3.js","assets/quantity-D4jBz2TQ.js","assets/rainbook-BpRRwVj2.js","assets/raindlg-DVLX5_BX.js","assets/raingauge-B9MBvPQ3.js","assets/rainjobs-CR_4jeiu.js","assets/rainsheet-CEG1uzwA.js","assets/reachbook-CFy8JC-S.js","assets/reachdlg-BnA3Sn47.js","assets/reachjobs-DTSxYOK9.js","assets/reachsheet-Dpk_aOdl.js","assets/results-C5Ivx0Qx.css","assets/results-DuBFjarf.js","assets/revise-apXYg0aX.js","assets/revision-BzxWmc87.js","assets/roomdewbook-DmeFswtX.js","assets/roomdewdlg-DwY6UMMs.js","assets/roomdewjobs-DENFN6nb.js","assets/roomdewsheet-Bw5mKTt7.js","assets/roomdlg-Da-gsx2d.js","assets/roomgauge-BmL6o_6q.js","assets/roomjobs-Dp7Q97bH.js","assets/roomlabels-C5VCO4KA.js","assets/rooms-BabMhvhe.js","assets/ruledesk-C5pckzQL.js","assets/rules-TJaq8BKP.js","assets/runjoints-DBpkYGKZ.js","assets/scafbar-BmYBoYtn.js","assets/scafbook-4S8uBcAP.js","assets/scafdays-CEfUsBMY.js","assets/scafdlg-C-7q-Jy-.js","assets/scafjobs-B5_YyHW_.js","assets/scafrooms-CTET3F46.js","assets/scafsheet-C_qbVqkz.js","assets/schedule-8v84Tmdb.js","assets/schedulecsv-DewHYZZF.js","assets/schedulespec-BLllDBsi.js","assets/seats-DgP3YX0e.js","assets/sectionturn-t5TMJ8Tc.js","assets/servicedlg-DAEuCPLW.js","assets/servicejobs-Daq94WKo.js","assets/services-C0ieKfGX.js","assets/servicesheet-8as7vKAT.js","assets/setdesk-BRtqABVV.js","assets/setdesk-D_U2xghQ.css","assets/share-html-lB6zye-p.js","assets/sheetdlg-DKco7hGS.css","assets/sheetdlg-DvLHJu5k.js","assets/soilname-DdnpZHnL.js","assets/solidcut-D1chhEhl.js","assets/solidgauge-es98fTA7.js","assets/soundbook-DUgsZIYH.js","assets/sounddlg-52uDZDR3.js","assets/soundjobs-Dha6uChI.js","assets/soundsheet-BIPI88-P.js","assets/spacebook-rWVnJJne.js","assets/spacedlg-Ce9mfg79.js","assets/spacegauge-wgqZCSrd.js","assets/spacejobs-_Jf5A81R.js","assets/spacepicks-DQ6GOadt.js","assets/spacesheet-BD9flLmT.js","assets/stairdlg-Di-pTocO.js","assets/stairgauge-DjbqYXR7.js","assets/stairjobs-xJgooAih.js","assets/stairlimits-DNTp1uAH.js","assets/stairs-CYpbuolz.js","assets/stands-Bx2Ra9pw.js","assets/sunbar-DaLZ6R8H.js","assets/sundlg-DcoM5TnO.js","assets/surround-B1TDMwj6.js","assets/tasks-CQhS4ZIa.js","assets/thermal-_jukYuC3.js","assets/thermbook-e_tydsZw.js","assets/thermdlg-CHGb-LoG.js","assets/thermgauge-Z8rMGbSJ.js","assets/thermjobs-BcoA3lEa.js","assets/thermsheet-B7QiRRDx.js","assets/tilegauge-CL_c2UK3.js","assets/turns-Cx4wKhKa.js","assets/twins-DcZPQ-Wj.js","assets/viewerkit-DGoS_glV.css","assets/viewerkit-DoFoFHZK.js","assets/walkbook-D52E_Gj2.js","assets/walkdlg-DoMW_DfP.js","assets/walkjobs-DNzPRbSU.js","assets/walksheet-BDrE__xR.js","assets/walldlg-BmTHTe5Q.js","assets/walljobs-Wo1HtjAK.js","assets/wallsheet-BLgVKl32.js","assets/wechat-wYAD_Im2.js","assets/wheelbook-gG73pUuU.js","assets/wheeldlg-BWpFoZDK.js","assets/wheelgauge-CHXWiCJR.js","assets/wheeljobs-B-xfa5lu.js","assets/wheelsheet-CWRGK7nA.js","assets/workers-DGLnUQZt.js","assets/xlsx-CJQ_5QAF.js","assets/xml-CDHOVuMY.js","assets/zh-CN-DE1MhARe.js","assets/zip-CxVeIVQ_.js","de/","de/manifest.webmanifest","en/","en/manifest.webmanifest","favicon.svg","guide-sample-house-720.webp","icon-192.png","icon-512.png","icon-maskable-512.png","ifc-csv-converter/de/","ifc-csv-converter/en/","ifc-csv-converter/","ifc-csv-converter/ja/","ifc-csv-converter/zh-CN/","./","ja/","ja/manifest.webmanifest","manifest.webmanifest","zh-CN/","zh-CN/manifest.webmanifest"];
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
