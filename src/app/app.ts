/**
 * OpenCAD IFC 앱 화면: 시작 화면(열기·끌어 놓기·최근 문서·안내·광고 자리)과 작업 화면(도구 막대·왼쪽 패널·3D 보기·오른쪽 패널·상태 막대).
 *
 * 흐름
 * - 파일을 고르면 ModelClient.open으로 모델 워커에 넘긴다. index(공간 트리·클래스·형식·층·진단)가 오면 패널을 그리고,
 *   형상 묶음(GeometryBatch)은 오는 대로 SceneBuilder가 그물로 바꿔 뷰어에 더한다(처음 것은 장면으로, 뒤 것은 setMesh 또는 모아서 다시 장면으로).
 * - 3D 뷰어 코어는 열 때 나눠 받는다(core.ts). WebGL2가 없으면 패널만으로 살펴볼 수 있게 둔다.
 * - 보이기·겉모습은 Visibility 상태 하나에서 제품마다 물어 뷰어에 건다(바뀐 그물만).
 * - 편집은 edit 메시지(EditCommand), 되돌리기·다시 하기는 undo·redo, 저장은 save → 파일 시스템 접근 또는 내려받기.
 * - src/ifc/*는 값으로 가져오지 않는다(형은 contracts에서만).
 */
import type { LineSet3d, Mesh3d, Pick3d, PickEvent, MeasureResult, Scene3d, SectionState, Viewer3d } from 'opencad-viewer3d';
import type { ViewName } from 'opencad-viewer3d/viewkeys';
import { adSlot } from 'opencad-site-kit/ads';
import { beginOpen, showAnalyticsSettings, trackExport, type InputKind, type OpenAttempt } from 'opencad-site-kit/analytics';
import { isFramed } from 'opencad-site-kit/embed/app';
import { openUrlFinalAllowed, openUrlInit, openUrlLink, resolveOpenUrl, type OpenUrlTarget } from 'opencad-site-kit/open-url';
import type { ShareLanguage } from 'opencad-site-kit/share-html';
import type { WeChatLanguage } from 'opencad-site-kit/wechat';
import { TREE_SPATIAL, type ChangeSummary, type EditCommand, type ElementInfo, type ExpressId, type Filter, type GeometryBatch, type GridLines, type ModelIndexData, type PropPath, type Rgba, type TypeCode } from '../contracts';
import { Cancelled, editErrorText, ModelClient, ModelError, openErrorText, propsErrorText, saveErrorText, skippedText, type OpenResult, type Stage, type Watch } from './client';
import { colorByDialog, colorGroups, legendView, type ColorGroup } from './colorby';
import { loadViewerCore } from './core';
import { exportName } from './csv';
import { data, dialogFrame, h, icon, iconButton, isTextTarget, keepFocus, openDialog, setPressed, toast, type ToastAction, type ToastKind } from './dom';
import { fmtBytes, fmtCount, readErrorText, unitSymbol } from './format';
import { closeMenu, openMenu, tabs, type MenuItem } from './menu';
import { REDIRECT_TEXT, REFUSAL_TEXT, addressDialog, confirmCrossOrigin, crossOriginFailText } from './openurl';
import { classList, diagnosticsView, storeyList, typeList, type Diagnostic } from './panels';
import { propsView, replaceProps, withSameType } from './propsview';
import { forgetRecent, listRecent, loadRecent, rememberFile, type RecentEntry } from './recent';
import { saveBlob, saveReportDialog, type FileHandleLike, type SaveOutcome } from './save';
import type { BcfPanel } from './bcfview';
import type { ClashPanel } from './clashview';
import type { ComparePanel } from './compareview';
import type { CutHost } from './cutjobs';
import type { Extra } from './gonelayer';
import type { PastReader } from './pastpick';
import type { Route } from './walkdlg';
import type { IdsPanel } from './idsview';
import type { ResultHost } from './results';
import type { GridLayer } from './gridlayer';
import type { MeasureKind, MeasureTool } from './measure';
import type { Overlays } from './overlay';
import { SceneBuilder, parseMeshId } from './scene';
import { planCutZ, planPlane, sectionKind, type Box6, type PlaneSpec } from './section';
import type { Around, SectionTool } from './sectiontool';
import { SearchPanel } from './filter';
import { screenLanguage, uiText } from './screen';
import { SAMPLE } from './sample';
import { applyTheme, readStoredTheme, resolveTheme, safeLocalStorage, systemDark, writeStoredTheme, type Theme } from './theme';
import { TreeModel } from './tree';
import { TreeView } from './treeview';
import { spotLook, Visibility, wear } from './visibility';
import { createModelWorker, helperCount } from './workers';

export const TOOLS_URL = 'https://gyutae-kim.github.io/opencad';
export const REPO_URL = 'https://github.com/GyuTae-Kim/opencad-ifc';
export const APP_NAME = 'OpenCAD IFC 뷰어';
export const ACCEPT = '.ifc,.ifczip';
/** BCF 이슈 파일 이름(38차) */
const BCF_NAME = /\.bcf(zip)?$/i;
const IDS_NAME = /\.ids$/i;
const IFC_NAME = /\.(ifc|ifczip)$/i;
/** 앱 안 도구 쪽(site/pages.mjs — 앱 뿌리 기준 상대 주소. 번역층이 화면 언어의 도구 쪽 주소로 바꾼다) */
export const CSV_TOOL_URL = 'ifc-csv-converter/';
/** 이보다 큰 파일은 메모리 경고 */
export const LARGE_FILE = 300 * 1024 * 1024;
/**
 * 공유용 HTML에 넣을 수 있는 가장 큰 파일 — opencad-site-kit/share-html의 SHARE_HTML_MAX_BYTES와 같은 값(시험이 견준다).
 * 그 모듈은 요소 원문을 품어 커서 쓸 때 나눠 받으므로 값만 여기 둔다. 주소로 받은 원본(메모리의 Blob)이 이보다 크면 열 때 붙잡아 두지 않는다
 */
export const SHARE_LIMIT = 200 * 1024 * 1024;
/**
 * 공유용 HTML 한도를 넘었을 때의 알림: 한도의 까닭(site-kit SHARE_HTML_MAX_BYTES 주석 — 받는 쪽 브라우저가 한 번에 풀어야 하고 메일·메신저로 보내기 어려운 크기)과
 * 할 일까지. 6차: 전에는 「만들 수 없습니다」만이라 왜 안 되는지·어떻게 보낼지를 알 수 없었다
 */
export const SHARE_TOO_LARGE =
  '200 MB보다 큰 파일은 공유용 HTML로 만들 수 없습니다(받는 사람의 브라우저가 파일 전체를 한 번에 풀어야 하고 메일·메신저로 보내기도 어렵습니다). 원본 파일을 그대로 보내 주세요.';
/** 3D 보기 없이 층 「평면」을 눌렀을 때(11차 — 전에는 칩이 눌리고 그 층만 격리됐지만 자르는 것은 없었다) */
export const PLAN_NO_VIEWER = '3D 보기가 없어 층 평면으로 자를 수 없습니다(WebGL2가 필요합니다).';
/**
 * 3D 보기 없이 단면 메뉴(축 단면·섹션 박스)나 측정을 골랐을 때 — 단면·측정이 함께 쓰는 글(12차). 전에는 단면 메뉴가 아무 일 없이 닫혔고,
 * 측정은 단추가 눌리고 상태 막대에 「두 점을 누르세요」가 떴지만 누를 3D 보기가 없었다.
 * 13차: 전체 보기(단추·F)와 표준 뷰 메뉴도 아무 알림 없이 돌아왔다 — 같은 글로 알리고 글에 두 기능을 넣는다
 */
export const TOOLS_NO_VIEWER = '3D 보기가 없어 전체 보기·표준 뷰·단면·측정을 쓸 수 없습니다(WebGL2가 필요합니다).';
/** 「다른 IFC 겹쳐 보기」 곁 안내(툴팁, 42차) */
export const OVERLAY_HINT = '연 모형 위에 다른 IFC 파일을 보기만으로 얹습니다. 여러 개를 고를 수 있고, 파일에 적힌 모형 좌표 그대로 겹칩니다.';
/** 「층 평면 DXF로 저장」 곁 안내(툴팁, 17차). 층 평면 보기에서만 쓸 수 있다는 것까지 */
export const PLAN_DXF_HINT = '층 평면 보기의 절단 높이(층 바닥 + 1.2 m)에서 보이는 요소를 자른 단면선과 해치, 그 아래로 보이는 모서리, 문 열림, 계단 오름 화살표, 위쪽의 보·지붕(파선), 방의 번호·이름·면적을 IFC 클래스별 도면층의 DXF로 저장합니다. 층 목록에서 「평면」을 켜면 쓸 수 있습니다.';
/** 「단면 DXF로 저장」 곁 안내(툴팁, 18차). 쓸 수 있는 때(축 단면·섹션 박스)와 섹션 박스는 고른 면 하나에서 상자 안만 그린다는 것까지 */
export const SECTION_DXF_HINT = '단면 메뉴의 단면이나 섹션 박스가 켜졌을 때 보이는 요소를 그 단면에서 자른 단면선과 해치, 그 너머로 보이는 모서리, 방의 번호·이름을 IFC 클래스별 도면층의 DXF로 저장합니다. 섹션 박스는 고른 면 하나에서 상자 안만 그립니다.';
/** 「층 평면 PDF로 저장」·「단면 PDF로 저장」 곁 안내(툴팁, 75차) */
export const SHEET_HINT = 'DXF와 같은 도면을 용지와 축척을 골라 벡터 PDF로 저장합니다. 층을 여럿 고르면 같은 축척으로 한 장에 하나씩 한 파일에 넣습니다. CAD가 없어도 열고 축척대로 인쇄할 수 있습니다.';
/** 「DXF에 켜 나눠 그리기」 곁 안내(툴팁, 71차) */
export const LAYERS_HINT = '층 평면과 단면 DXF에서 재질의 켜가 적힌 벽·바닥·지붕을 켜 사이의 선으로 나누고, 해치를 재질마다의 도면층에 둡니다. 켜의 자리를 알 수 없는 요소는 한 덩어리로 그리고 수를 알립니다.';
/** 「DXF에 치수 넣기」 곁 안내(툴팁, 72차 층 평면 · 73차 단면) */
export const DIMS_HINT = '층 평면에는 건물의 바깥에 벽의 귀, 개구부의 두 옆, 안벽이 만나는 자리 사이의 치수를 넣습니다. 도면에 그린 벽에서 잰 값이라, 절단 높이(층 바닥 + 1.2 m)에 잘리지 않는 창은 없습니다. 둥근 창처럼 높이마다 폭이 다른 것은 가장 넓은 폭을 적습니다. 세로로 자른 단면에는 파일에 적힌 층의 이름과 높이, 층 사이의 치수를 넣습니다.';
/** 「DXF에 천장 설비 그리기」 · 「DXF에 방 안 치수 넣기」 곁 안내(툴팁, 78차)와, 「DXF에 덕트·배관 크기와 높이 넣기」의 것(79차) */
export const CEILING_HINT = '층 평면에 절단 높이(층 바닥 + 1.2 m)보다 위에 있는 덕트·배관·전등 같은 설비 요소를 위에서 본 모양으로 넣습니다. 위층에 적혀 있어도 이 층의 천장에 있으면 넣습니다. 다른 설비에 가려진 데는 파선입니다. 겹쳐 연 설비 파일도 됩니다.';
export const TAGS_HINT = '천장에 그린 설비 가운데 곧은 덕트와 배관에 크기(폭×높이나 지름)와, 이 층의 바닥에서 밑면까지의 높이를 적습니다. 형상의 바깥을 잰 값이고, 이어진 것에는 한 번만 적습니다.';
export const INSIDE_HINT = '층 평면에 방마다 안쪽 폭과 깊이를, 안벽의 문에는 가까운 벽의 귀에서 떨어진 거리와 폭을 넣습니다. 도면에 그린 벽면 사이를 잰 값입니다. ㄱ자처럼 폭과 깊이만으로 말할 수 없는 방에는 벽마다의 길이를 넣고, 굽은 벽이 있는 방은 넣지 않은 치수의 수를 알립니다.';
/** 「창호표 DXF로 저장」 · 「창호표 PDF로 저장」과 「DXF에 창호 번호 넣기」의 것(80차) */
export const JOINERY_HINT = '파일의 모든 문과 창을 종류마다 묶어 번호, 앞에서 본 그림, 형상에서 잰 크기, 층마다의 개수를 한 표로 저장합니다. 겹쳐 연 파일의 것도 셉니다.';
export const MARKS_HINT = '층 평면에 그린 문과 창 곁에 창호표와 같은 번호를 붙입니다. 자리가 없으면 붙이지 않고 수를 알립니다.';
/** 「방 마감표 저장(PDF·DXF·CSV)」의 것(82차) */
export const ROOMS_HINT = '방마다 바닥·벽·천장의 넓이와 둘레, 천장 높이, 문과 창의 번호, 파일에 적힌 마감을 층마다의 합과 함께 한 표로 저장합니다. 방의 형상에서 재고, 파일에 적힌 수량이 다르면 둘 다 적습니다.';
/** 「벽 종류표 저장(PDF·DXF·CSV)」과 「DXF에 벽 번호 넣기」의 것(83차) */
export const WALLS_HINT = '벽을 종류마다 묶어 번호, 켜의 재질과 두께, 수평으로 자른 그림, 층마다의 길이·넓이·부피를 한 표로 저장합니다. 켜는 파일에 적힌 것이고 물량은 형상에서 잽니다. 겹쳐 연 파일의 것도 셉니다.';
export const WALL_MARKS_HINT = '층 평면에서 자른 벽 곁에 벽 종류표와 같은 번호를 붙입니다. 이어진 같은 종류의 벽에는 하나만 붙입니다. 자리가 없으면 붙이지 않고 수를 알립니다.';
/** 「기둥·보 일람표 저장(PDF·DXF·CSV)」과 「DXF에 기둥·보 번호 넣기」의 것(86차) */
export const FRAMES_HINT = '기둥과 보를 종류마다 묶어 번호, 단면의 그림과 치수, 재질, 층마다의 개수·길이·부피를 한 표로 저장합니다. 단면과 물량은 형상에서 잽니다. 겹쳐 연 파일의 것도 셉니다.';
export const FRAME_MARKS_HINT = '층 평면에서 자른 기둥과 점선으로 그린 위쪽의 보 곁에 기둥·보 일람표와 같은 번호를 붙입니다. 자리가 없으면 붙이지 않고 수를 알립니다.';
/** 「바닥·지붕·천장 종류표 저장(PDF·DXF·CSV)」과 「DXF에 바닥·지붕·천장 번호 넣기」의 것(88차) */
export const DECKS_HINT = '바닥과 지붕과 천장을 종류마다 묶어 번호, 켜의 재질과 두께, 세로로 자른 그림, 층마다의 넓이와 부피를 한 표로 저장합니다. 켜는 파일에 적힌 것이고 물량은 형상에서 잽니다. 겹쳐 연 파일의 것도 셉니다.';
export const DECK_MARKS_HINT = '층 평면에 바닥·지붕·천장 종류표와 같은 번호를 적습니다. 번호가 놓인 자리의 바닥과 지붕과 천장이 그 종류입니다. 자리가 없으면 적지 않고 수를 알립니다.';
/** 「전개도 저장(PDF·DXF·CSV)」과 「DXF에 전개도 표시 넣기」의 것(89차) */
export const INTERIORS_HINT = '방 안에서 벽을 하나씩 마주 보고 그린 실내 입면도입니다. 벽마다의 폭과 높이, 문과 창의 자리, 벽에 붙은 가구와 위생기구를 그립니다. 모든 방이나 한 층의 방, 방 하나를 고를 수 있습니다.';
/** 「구멍 도면 저장(PDF·DXF·CSV)」의 것(100차) */
export const HOLES_HINT = '배관과 덕트가 바닥, 벽, 보를 지나는 자리마다 구멍의 크기와 축에서의 거리와 층 바닥에서의 높이를 평면과 벽의 그림과 표로 저장합니다. 이미 난 개구부가 모자라면 얼마나 모자라는지도 적습니다.';
export const WALKS_HINT = '방마다 걸어서 가장 먼 자리에서 밖으로 나가는 문이나 계단까지의 가장 짧은 길과 거리, 지나는 문의 가장 좁은 폭을 셈해 표와 그림으로 저장합니다. 방을 누르면 길을 평면에서 봅니다.';
export const CHECKS_HINT = '방마다 창 넓이의 비, 반자 높이, 문과 방의 폭, 나가는 거리를, 계단마다 단과 폭을 재어 넣은 한계와 견준 표로 저장합니다. 넘은 것을 누르면 그 자리를 봅니다.';
export const WAYS_HINT = '층 평면에 방마다 가장 먼 자리에서 나가는 길과 그 거리를 그립니다. 띄우는 거리와 나가는 문은 「나가는 길 점검」에서 고른 것입니다.';
export const STAIR_MARKS_HINT = '층 평면의 계단과 경사로에 계단 상세도와 같은 번호를 적습니다. 자리가 없으면 적지 않고 수를 알립니다.';
export const INTERIOR_MARKS_HINT = '층 평면의 방마다 어느 벽이 전개도의 몇째 그림인지 글자로 적습니다. 표시의 뾰족한 쪽이 그 벽입니다. 자리가 없으면 적지 않고 수를 알립니다.';
/** 「넓이 표 저장(PDF·DXF·CSV)」의 것(91차) */
export const STAIRS_HINT = '계단과 경사로마다 층마다의 평면과 오르는 길을 편 단면을 그리고, 단의 수와 높이와 너비, 참, 난간, 가장 낮은 머리 위 높이를 형상에서 재어 한 장에 적습니다. 넣은 한계를 벗어난 데를 알립니다.';
export const AREAS_HINT = '층마다의 바닥 넓이와 둘레를 바깥벽의 바깥 면, 중심선, 안쪽 면으로 재어 재는 선의 그림과 함께 한 표로 저장합니다. 뚫린 데와 발코니와 필로티는 따로 적고, 방을 묶음으로 나눠 합을 냅니다.';
/** 「물량 내역서 저장(PDF·DXF·CSV)」의 것(93차) */
export const BILL_HINT = '벽과 바닥의 켜, 기둥, 보, 계단, 기초, 난간, 방의 마감, 문과 창을 재료마다 모아 부피·넓이·길이·무게·개수를 한 표로 저장합니다. 어느 표의 어느 번호에서 온 것인지 적고, 겹친 자리는 한 번만 셉니다. 단가와 할증률을 넣으면 금액을 셈합니다.';
/** 「설비 물량표 저장(PDF·DXF·CSV)」의 것(94차) */
export const SERVICES_HINT = '배관, 덕트, 전선관, 보온의 길이와 겉넓이를 크기마다, 이음쇠와 밸브와 기구의 수를 종류마다 계통과 층으로 나눠 한 표로 저장합니다. 크기는 형상에서 재고, 파일의 호칭이 다르면 함께 적습니다. 단가와 할증률을 넣으면 금액을 셈합니다.';
/** 「입면도 저장(PDF·DXF)」의 것(85차) */
export const SIDES_HINT = '건물을 네 방향에서 똑바로 본 모습을 저장합니다. 밖에서 보이는 모서리와 층의 높이, 처마와 용마루의 높이, 창호 번호를 넣습니다.';
/** 「도면 묶음 저장(PDF·DXF)」의 것(84차) */
export const SET_HINT = '층 평면들과 입면도 네 방향, 켜 둔 단면, 방의 전개도, 계단 상세도, 창호표, 방 마감표, 벽 종류표, 기둥·보 일람표, 바닥·지붕·천장 종류표, 넓이 표, 물량 내역서, 설비 물량표, 나가는 길의 표, 설계 점검표를 골라 여러 장짜리 PDF나, 장마다 배치(Layout)가 있는 DXF 하나로 묶습니다. 첫 장에 도면 목록을 넣고, 평면과 표의 번호를 한 번에 세어 서로 맞춥니다. 앞 판의 파일을 고르면 달라진 곳에 구름과 번호를 두르고 바뀐 곳의 목록을 넣습니다. 고른 것을 틀로 저장해 다른 파일에도 쓸 수 있습니다.';
/** 「공유용 HTML로 저장」 곁 안내(툴팁). 파일이 HTML 안에 그대로 든다는 것까지 */
export const SHARE_HINT = '받는 사람이 설치 없이 브라우저에서 바로 보는 HTML 파일 하나로 저장합니다. 보기 화면은 인터넷에서 OpenCAD 앱을 불러옵니다. 파일이 그대로 들어가므로 받는 사람이 원본 파일도 꺼낼 수 있습니다.';

const STAGE_TEXT: Record<Stage, string> = {
  unpack: '압축 푸는 중',
  index: '파일 읽는 중',
  model: '모델 정리 중',
  geometry: '형상 만드는 중',
  save: '저장하는 중',
};

/** 측정 종류의 이름·단축키·첫 안내(상태 막대). 7차: 거리만 있던 측정에 각도·면적을 더했다 */
const MEASURES: [MeasureKind, string, string, string][] = [
  ['distance', '거리 측정', 'M', '두 점을 누르세요'],
  ['angle', '각도 측정', 'A', '세 점을 누르세요(가운데 점이 꼭짓점)'],
  ['area', '면적 측정', 'R', '잴 면을 누르세요(Shift를 누른 채 누르면 면을 더함, 터치는 누를 때마다 더함)'],
];

const VIEWS: [ViewName, string, string][] = [
  ['seIso', '남동 등각', '7'],
  ['top', '위', '5'],
  ['front', '앞', '1'],
  ['back', '뒤', '2'],
  ['left', '왼쪽', '3'],
  ['right', '오른쪽', '4'],
  ['bottom', '아래', '6'],
];

export interface AppSnapshot {
  ready: boolean;
  busy: boolean;
  docName: string | null;
  schema: string | null;
  elements: number;
  products: number;
  failed: number;
  dirty: boolean;
  selected: number[];
}

export interface AppOptions {
  client?: ModelClient;
  /** 시험에서 비교 탭이 앞 판을, 겹쳐 보기가 얹을 파일을 읽을 손님 */
  otherClient?: () => ModelClient;
  /** 시험에서 3D 뷰어를 만들지 않게 */
  noViewer?: boolean;
  /** 시험에서 3D 뷰어 대신 쓸 가짜(뷰어 코어 조각은 그대로 받는다) */
  viewer?: (host: HTMLElement) => Viewer3d;
}

/** Blob 바이트 읽기(Blob.arrayBuffer가 없는 옛 브라우저는 FileReader로) */
export function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error ?? new Error('read'));
    r.readAsArrayBuffer(blob);
  });
}

export class IfcApp {
  readonly client: ModelClient;
  private readonly startEl: HTMLElement;
  private readonly workEl: HTMLElement;
  private readonly toasts: HTMLElement;
  /** 알림의 자리를 내는 일을 걸었는지(41차 — toastroom.ts) */
  private toastRoom = false;
  private readonly recentList: HTMLElement;
  private readonly recentCard: HTMLElement;
  private readonly fileInput: HTMLInputElement;
  // 작업 화면 칸
  private readonly docNameEl: HTMLElement;
  private readonly viewHost: HTMLElement;
  private readonly busyEl: HTMLElement;
  private readonly busyText: HTMLElement;
  private readonly busyBar: HTMLProgressElement;
  private readonly leftBody: { tree: HTMLElement; classes: HTMLElement; types: HTMLElement; storeys: HTMLElement; search: HTMLElement };
  private readonly rightBody: { props: HTMLElement; issues: HTMLElement; compare: HTMLElement; ids: HTMLElement; clash: HTMLElement; diag: HTMLElement };
  private readonly leftTabs: ReturnType<typeof tabs>;
  private readonly rightTabs: ReturnType<typeof tabs>;
  private readonly leftPanel: HTMLElement;
  private readonly rightPanel: HTMLElement;
  /** 패널이 3D 보기 위에 겹치는 좁은 화면인지(styles.css와 같은 폭) */
  private readonly narrow: MediaQueryList | null;
  private readonly legendSlot: HTMLElement;
  /** 이슈의 시점을 보는 동안 뜨는 막대(범례 아래 — 38차) */
  private readonly issueSlot: HTMLElement;
  /** 겹친 파일의 목록 자리(범례 위 — 42차) */
  private readonly overSlot: HTMLElement;
  private readonly sectionBar: HTMLElement;
  /** 섹션 박스 손잡이 칸(3D 보기 위 — 손잡이는 섹션 박스 도구가 넣는다, 9차) */
  private readonly boxLayer: HTMLElement;
  /** 격자 축 이름 칸(3D 보기 위 — 이름은 GridLayer가 넣는다, 37차) */
  private readonly gridTags: HTMLElement;
  private readonly status: { schema: HTMLElement; unit: HTMLElement; count: HTMLElement; geom: HTMLElement; progress: HTMLProgressElement; sel: HTMLElement; iso: HTMLElement; measure: HTMLElement; map: HTMLElement; box: HTMLElement; dirty: HTMLElement; cancel: HTMLButtonElement };
  private readonly btn: Record<'open' | 'fit' | 'views' | 'section' | 'measure' | 'xray' | 'color' | 'schedule' | 'undo' | 'redo' | 'save' | 'left' | 'right' | 'theme' | 'more', HTMLButtonElement>;

  // 문서 상태
  private docName: string | null = null;
  private model = 0;
  private index: ModelIndexData | null = null;
  private tree: TreeModel | null = null;
  private treeView: TreeView | null = null;
  private search: SearchPanel | null = null;
  private vis: Visibility = new Visibility(null);
  private builder: SceneBuilder | null = null;
  private result: OpenResult | null = null;
  private busy = false;
  private dirty = false;
  private undoLabel: string | undefined;
  private redoLabel: string | undefined;
  private saveHandle: FileHandleLike | undefined;
  /** 주소로 연 문서의 받은 주소(「링크 복사」). 끌어 놓기·파일 고르기로 연 문서는 null */
  private sourceUrl: string | null = null;
  /** 받는 중인 주소 파일(다른 파일을 열거나 취소하면 멈춘다) */
  private download: AbortController | null = null;
  /**
   * 연 원본 파일(「다시 열기」, 「공유용 HTML로 저장」 — 편집하지 않은 문서는 이 바이트 그대로). 디스크 파일 손잡이(File — 고르기·끌어 놓기·설치 앱·넣은 화면)는
   * 바이트를 메모리에 두지 않으므로 크기와 상관없이 쥐고, 주소로 받은 Blob(바이트가 메모리에 있다)은 SHARE_LIMIT까지만 쥔다(7차 — 전에는 File도 200 MB까지만)
   */
  private docFile: Blob | null = null;
  /** 고쳐 저장해 주소(sourceUrl)의 파일이 이 문서와 다른지(23차 — 「다시 열기」가 그 주소에서 옛 파일을 받지 않게) */
  private sourceStale = false;
  private readonly selected = new Set<ExpressId>();
  private primary: ExpressId | null = null;
  private propsToken = 0;
  /** 3D 뷰어 조각을 받았는지(속성 칸이 형상 수량까지 한 번에 그린다) */
  private kitted = false;
  /** 속성 칸에 보이는 요소(같은 요소를 다시 읽는 동안은 앞 표를 둔다) */
  private propsOf: ExpressId | null = null;
  /** 켜 둔 색칠(범례) */
  private colored: { path: PropPath | null; groups: ColorGroup[] } | null = null;
  private storeyOnly: ExpressId | null = null;
  private planned: ExpressId | null = null;
  private theme: Theme;
  private readonly themeButtons: HTMLButtonElement[] = [];

  // 뷰어
  private viewer: Viewer3d | null = null;
  private viewerStart: Promise<Viewer3d | null> | null = null;
  private sceneSet = false;
  private queue: Mesh3d[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private lastFlush = 0;
  private flushCost = 0;
  private readonly shown = new Map<string, boolean>();
  private readonly looks = new Map<string, string>();
  /** 측정 중인 종류(null = 측정 안 함) */
  private measureKind: MeasureKind | null = null;
  /** 마지막 거리 측정 — 층 평면을 켜고 끌 때 상태 막대 글을 「평면 거리」·「거리」로 다시 쓴다(27차) */
  private measured: MeasureResult | null = null;
  /** 옮겨 넣은 상태 막대 글의 한국어 원문(say) */
  private readonly said = new Map<HTMLElement, () => string>();
  /** 각도·면적 측정(뷰어와 함께 받는다) */
  private mtool: MeasureTool | null = null;
  /** 격자 축선(37차)과 장면에 넣은 선 묶음 — 형상을 다 만든 뒤에 넣는다 */
  private gridLayer: GridLayer | null = null;
  private gridSets: LineSet3d[] = [];
  /** 비교 탭이 장면에 얹은 앞 판의 요소(41차) */
  private extra: Extra | null = null;
  /** 겹친 파일들(42차 — 처음 겹칠 때 나눠 받는다) */
  private overlay: Overlays | null = null;
  private overlayStart: Promise<Overlays | null> | null = null;
  /** 단면과 섹션 박스(뷰어와 함께 받는다, 9·55차) */
  private cutter: SectionTool | null = null;
  /** 3D 보기에서 마지막에 누른 면(고르기가 바뀌면 비운다, 55차) */
  private pressed: Pick3d | null = null;
  /** 층 평면·단면 DXF를 만드는 중(19차 — 큰 모형은 나눠 만들어 그 사이 다시 누를 수 있다) */
  private dxfBusy = false;
  /** 층 평면·단면 DXF에 켜를 나눠 그린다(71차 — 문서 메뉴에서 켠다. 화면을 닫을 때까지 남는다) */
  private dxfLayers = false;
  /** 층 평면 DXF에 바깥벽의 치수를 넣는다(72차 — dxfLayers와 같다) */
  private dxfDims = false;
  /** 층 평면 DXF에 절단 높이 위의 설비와 방 안의 치수를 넣는다(78차 — dxfLayers와 같다) */
  private dxfCeiling = false;
  private dxfInside = false;
  private dxfTags = false;
  /** 층 평면 DXF의 문과 창에 창호표의 번호를 붙인다(80차 — dxfLayers와 같다) */
  private dxfMarks = false;
  /** 입면도의 창에서 지난번에 고른 것(85차) */
  private readonly sides: import('./elevationdlg').SideMemo = {};
  /** 창호표 PDF 창에서 지난번에 고른 것 */
  private readonly joinery: import('./joinerydlg').JoineryMemo = {};
  /** 방 마감표 창에서 지난번에 고른 것(82차) */
  private readonly rooms: import('./boarddlg').BoardMemo = {};
  /** 층 평면 DXF의 벽에 벽 종류표의 번호를 붙인다(83차 — dxfLayers와 같다)와, 벽 종류표 창에서 지난번에 고른 것 */
  private dxfWalls = false;
  /** 층 평면 DXF의 기둥과 보에 일람표의 번호를 붙인다(86차) */
  private dxfFrames = false;
  /** 층 평면 DXF에 바닥과 지붕과 천장의 번호를 적는다(88차) */
  private dxfDecks = false;
  /** 층 평면 DXF에 전개도의 표시를 적는다(89차) */
  private dxfInteriors = false;
  /** 층 평면 DXF에 계단 상세도의 번호를(96차) */
  private dxfStairs = false;
  /** 층 평면 DXF에 나가는 길을(96차) */
  private dxfWays = false;
  /** 화면에 그린 나가는 길(96차) */
  private wayLine: LineSet3d | null = null;
  private readonly walls: import('./boarddlg').BoardMemo = {};
  private readonly frames: import('./boarddlg').BoardMemo = {};
  private readonly decks: import('./boarddlg').BoardMemo = {};
  private readonly interiors: import('./boarddlg').BoardMemo = {};
  private readonly areas: import('./boarddlg').BoardMemo = {};
  private readonly stairs: import('./boarddlg').BoardMemo = {};
  private readonly bill: import('./boarddlg').BoardMemo = {};
  private readonly services: import('./boarddlg').BoardMemo = {};
  private readonly walks: import('./boarddlg').BoardMemo = {};
  private readonly checks: import('./boarddlg').BoardMemo = {};
  private readonly holes: import('./boarddlg').BoardMemo = {};
  /** 층 평면·단면 PDF의 창에서 마지막으로 저장한 것(75차 — 용지와 축척) */
  private sheetChoice?: import('./sheetdlg').SheetChoice;
  /** 도면 묶음의 창에서 마지막으로 저장한 것(84차) */
  private setChoice?: import('./sheetdlg').SheetChoice;
  /** 「이슈」 탭(BCF, 38차 — 처음 열 때 나눠 받는다) */
  private issueStart: Promise<BcfPanel | null> | null = null;
  /** 비교 탭(39차). 탭을 처음 열 때 나눠 받는다 */
  private comparePanel: ComparePanel | null = null;
  private compareStart: Promise<void> | null = null;
  private idsPanel: IdsPanel | null = null;
  private idsStart: Promise<IdsPanel | null> | null = null;
  private issuePanel: BcfPanel | null = null;
  private clashPanel: ClashPanel | null = null;
  private clashStart: Promise<void> | null = null;
  /** 받을 형상을 다 받았는지(취소·실패로 끝낸 것까지) */
  private made = false;
  /** 간섭 탭이 짚은 두 요소(43차): 그물 id → 색. 켜 둔 동안 나머지는 옅게 그린다 */
  private spot: ReadonlyMap<string, Rgba> | null = null;
  private readonly spotSlot = h('div', { class: 'legend-box' });
  private issuesDirty = false;
  /** 지금 속성 칸에 이 요소가 걸린 이슈를 보인다(이슈 탭을 처음 열 때도 부른다) */
  private markIssues: (() => void) | null = null;
  private touchedView = false;
  private cubeLabels: string[] | null = null;

  constructor(
    readonly root: HTMLElement,
    private readonly opts: AppOptions = {},
  ) {
    this.client = opts.client ?? new ModelClient({ createModelWorker, helpers: helperCount });
    this.client.onCrash(() => this.workerStopped());
    this.theme = resolveTheme(readStoredTheme(safeLocalStorage()), systemDark());
    applyTheme(this.theme);
    this.toasts = h('div', { class: 'toasts', 'aria-live': 'polite' });
    this.fileInput = h('input', { type: 'file', accept: ACCEPT, hidden: true, 'aria-hidden': 'true', tabindex: -1 });
    this.fileInput.addEventListener('change', () => {
      const files = [...(this.fileInput.files ?? [])];
      this.fileInput.value = '';
      // 여럿을 고르는 창은 겹쳐 보기가 연 것이다(chooseOver)
      if (this.fileInput.multiple) void this.layOver(files);
      else if (files[0]) void this.openFile(files[0], files[0].name);
    });
    this.recentList = h('ul', { class: 'recent-list', role: 'list', 'aria-labelledby': 'recent-title' });
    this.recentCard = h('section', { class: 'recent', 'aria-labelledby': 'recent-title', hidden: true });
    this.startEl = this.buildStart();

    // 작업 화면
    this.btn = {
      open: iconButton('open', '열기', { hideLabel: true, title: '파일 열기 (Ctrl+O)' }),
      fit: iconButton('fit', '전체 보기', { hideLabel: true, title: '전체 보기 (F)' }),
      views: iconButton('views', '표준 뷰', { hideLabel: true }),
      section: iconButton('section', '단면', { hideLabel: true }),
      measure: iconButton('measure', '측정', { hideLabel: true, title: '거리·각도·면적 측정' }),
      xray: iconButton('xray', 'X-ray', { hideLabel: true, title: '고른 것 밖을 투명하게 (X)' }),
      color: iconButton('palette', '속성별 색칠', { hideLabel: true }),
      schedule: iconButton('table', '일람표', { hideLabel: true, title: '일람표·수량 CSV' }),
      undo: iconButton('undo', '되돌리기', { hideLabel: true, title: '되돌리기 (Ctrl+Z)' }),
      redo: iconButton('redo', '다시 하기', { hideLabel: true, title: '다시 하기 (Ctrl+Shift+Z)' }),
      save: iconButton('save', '저장', { hideLabel: true, title: '저장 (Ctrl+S)' }),
      left: iconButton('panel', '왼쪽 패널', { hideLabel: true }),
      right: iconButton('panelRight', '오른쪽 패널', { hideLabel: true }),
      theme: iconButton(this.theme === 'dark' ? 'sun' : 'moon', '테마 바꾸기', { hideLabel: true, title: this.theme === 'dark' ? '밝은 테마' : '어두운 테마' }),
      more: iconButton('more', '문서 메뉴', { hideLabel: true }),
    };
    for (const b of [this.btn.views, this.btn.section, this.btn.measure, this.btn.more]) {
      b.setAttribute('aria-haspopup', 'menu');
      b.setAttribute('aria-expanded', 'false');
    }
    this.themeButtons.push(this.btn.theme);
    setPressed(this.btn.xray, false);
    setPressed(this.btn.left, true);
    setPressed(this.btn.right, true);
    this.docNameEl = h('span', { class: 'doc-name', translate: 'no' });
    const toolbar = h(
      'div',
      { class: 'toolbar', role: 'toolbar', 'aria-label': '도구' },
      this.btn.open,
      this.btn.save,
      h('span', { class: 'tsep' }),
      this.btn.undo,
      this.btn.redo,
      h('span', { class: 'tsep' }),
      this.btn.fit,
      this.btn.views,
      this.btn.section,
      this.btn.measure,
      this.btn.xray,
      this.btn.color,
      this.btn.schedule,
      h('span', { class: 'tsep' }),
      this.btn.left,
      this.btn.right,
      this.btn.theme,
      this.btn.more,
    );
    const top = h('header', { class: 'topbar work-top' }, h('span', { class: 'brand' }, icon('building', 18), h('span', { class: 'brand-name' }, 'IFC 뷰어')), this.docNameEl, toolbar);

    this.leftBody = { tree: h('div', { class: 'pane' }), classes: h('div', { class: 'pane' }), types: h('div', { class: 'pane' }), storeys: h('div', { class: 'pane' }), search: h('div', { class: 'pane' }) };
    this.leftTabs = tabs(
      [
        { id: 'tree', label: '공간 트리', body: this.leftBody.tree },
        { id: 'classes', label: '클래스', body: this.leftBody.classes },
        { id: 'types', label: '타입', body: this.leftBody.types },
        { id: 'storeys', label: '층', body: this.leftBody.storeys },
        { id: 'search', label: '검색', body: this.leftBody.search },
      ],
      '모델 탐색',
    );
    const hideBtn = iconButton('eyeOff', '숨기기', { cls: 'mini', title: '고른 것 숨기기 (H)' });
    const isoBtn = iconButton('isolate', '격리', { cls: 'mini', title: '고른 것만 보기 (I)' });
    const allBtn = iconButton('eye', '모두 보이기', { cls: 'mini', title: '숨김·격리 풀기 (Shift+H)' });
    hideBtn.addEventListener('click', () => this.hideSelected());
    isoBtn.addEventListener('click', () => this.isolateSelected());
    allBtn.addEventListener('click', () => this.showAll());
    this.leftPanel = h('aside', { class: 'panel left', 'aria-label': '모델 탐색' }, h('div', { class: 'panel-acts' }, hideBtn, isoBtn, allBtn), this.leftTabs.el);

    this.rightBody = { props: h('div', { class: 'pane' }), issues: h('div', { class: 'pane' }), compare: h('div', { class: 'pane' }), ids: h('div', { class: 'pane' }), clash: h('div', { class: 'pane' }), diag: h('div', { class: 'pane' }) };
    this.rightTabs = tabs(
      [
        { id: 'props', label: '속성', body: this.rightBody.props },
        { id: 'issues', label: '이슈', body: this.rightBody.issues },
        { id: 'compare', label: '비교', body: this.rightBody.compare },
        { id: 'ids', label: 'IDS', body: this.rightBody.ids },
        { id: 'clash', label: '간섭', body: this.rightBody.clash },
        { id: 'diag', label: '진단', body: this.rightBody.diag },
      ],
      '정보',
      (id) => void (id === 'issues' ? this.issues() : id === 'compare' ? this.compare() : id === 'clash' ? this.clash() : id === 'ids' && this.ids()),
    );
    this.rightPanel = h('aside', { class: 'panel right', 'aria-label': '정보' }, this.rightTabs.el);
    // 좁은 화면은 패널이 3D 보기를 덮으므로 처음에는 접어 둔다(도구 막대의 패널 단추로 연다)
    this.narrow = typeof matchMedia === 'function' ? matchMedia('(max-width: 759px)') : null;
    if (this.narrow?.matches) {
      this.showPanel('left', false);
      this.showPanel('right', false);
    }
    // 두 패널을 연 채 휴대폰을 세로로 돌리면 겹치므로 위에 놓이는 오른쪽만 남긴다(23차)
    this.narrow?.addEventListener?.('change', (e) => e.matches && !this.rightPanel.hidden && this.showPanel('left', false));

    this.viewHost = h('div', { class: 'viewport', tabindex: -1 });
    this.busyText = h('span', { class: 'busy-text' }, '');
    this.busyBar = h('progress', { max: 1, value: 0 });
    const busyCancel = h('button', { type: 'button' }, '취소');
    busyCancel.addEventListener('click', () => this.cancel());
    this.busyEl = h('div', { class: 'busy', role: 'status', hidden: true }, h('div', { class: 'busy-card' }, this.busyText, this.busyBar, busyCancel));
    this.legendSlot = h('div', { class: 'legend-box' });
    this.issueSlot = h('div');
    this.overSlot = h('div', { class: 'legend-box' });
    this.sectionBar = h('div', { class: 'section-bar', hidden: true });
    this.boxLayer = h('div', { class: 'box-handles', hidden: true });
    this.gridTags = h('div', { class: 'grid-tags', 'aria-hidden': 'true' });
    const view = h('main', { class: 'view', 'aria-label': '3D 보기' }, this.viewHost, this.gridTags, this.boxLayer, this.sectionBar, h('div', { class: 'legend-slot' }, this.overSlot, this.legendSlot, this.spotSlot, this.issueSlot), this.busyEl);

    const cancel = h('button', { type: 'button', class: 'mini', hidden: true }, '취소');
    cancel.addEventListener('click', () => this.cancel());
    this.status = {
      schema: h('span', { class: 'st', translate: 'no' }),
      unit: h('span', { class: 'st' }),
      count: h('span', { class: 'st' }),
      geom: h('span', { class: 'st' }),
      progress: h('progress', { max: 1, value: 0, hidden: true }),
      sel: h('span', { class: 'st' }),
      iso: h('span', { class: 'st iso', hidden: true }),
      measure: h('span', { class: 'st measure', hidden: true }),
      map: h('span', { class: 'st map', hidden: true }),
      box: h('span', { class: 'st box', hidden: true }),
      dirty: h('span', { class: 'st dirty', hidden: true }, '● 고친 내용 있음'),
      cancel,
    };
    const s = this.status;
    const statusBar = h('footer', { class: 'status', role: 'status' }, s.schema, s.unit, s.count, s.geom, s.progress, s.cancel, s.sel, s.iso, s.measure, s.map, s.box, s.dirty);
    this.workEl = h('div', { class: 'work', hidden: true }, top, h('div', { class: 'main' }, this.leftPanel, view, this.rightPanel), statusBar);
    this.wireToolbar();
    this.viewHost.addEventListener('pointerdown', () => (this.touchedView = true));
    // 각도 측정: 코어가 캔버스 떼기에서 찍은 점을 그 뒤에 가져온다(캔버스 → 이 칸으로 올라오는 떼기)
    this.viewHost.addEventListener('pointerup', () => this.mtool?.afterPointer());
  }

  /** 화면을 붙인다(시작 화면부터) */
  mount(): void {
    this.root.replaceChildren(this.startEl, this.workEl, this.toasts, this.fileInput);
    this.root.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      this.root.classList.add('dragging');
      void loadViewerCore().catch(() => undefined);
    });
    this.root.addEventListener('dragleave', (e) => {
      if (e.target === this.root || !this.root.contains(e.relatedTarget as Node | null)) this.root.classList.remove('dragging');
    });
    this.root.addEventListener('drop', (e) => {
      e.preventDefault();
      this.root.classList.remove('dragging');
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) void this.openFirst(files);
    });
    document.addEventListener('keydown', (e) => this.onKey(e));
    this.root.addEventListener('languagechange', () => this.relabel());
    void this.refreshRecent();
    this.weChatNoticeReady = this.showWeChatNotice();
  }

  /** 위챗 알림 띠를 넣는 일이 끝나는 약속(위챗 밖이면 곧바로 — 자동 확인용) */
  weChatNoticeReady: Promise<void> = Promise.resolve();

  /**
   * 위챗 안 브라우저 알림 띠(opencad-site-kit/wechat — 그 안에서는 저장·내보내기가 막혀 「··· → 브라우저에서 열기」를 알린다).
   * 첫 화면 크기를 아끼려고 위챗 사용자 에이전트일 때만 모듈을 나눠 받고, 다른 웹페이지에 넣은 화면(iframe)에서는 띄우지 않는다.
   * 띠는 시작 카드 맨 위(파일 열기 단추 묶음 위). 글은 site-kit 것이라 번역층이 건드리지 않게 하고(translate="no"), 화면 언어를 바꾸면 그 언어로 다시 만든다
   */
  private async showWeChatNotice(): Promise<void> {
    if (isFramed() || !/MicroMessenger/i.test(navigator.userAgent)) return;
    let notice: typeof import('opencad-site-kit/wechat').weChatNotice;
    try {
      ({ weChatNotice: notice } = await import('opencad-site-kit/wechat'));
    } catch {
      return;
    }
    const card = this.startEl.querySelector('.start-card');
    if (!card) return;
    const place = (): void => {
      const old = card.querySelector('.opencad-wechat-notice');
      const bar = notice({ lang: screenLanguage() as WeChatLanguage });
      if (!bar) return void old?.remove();
      bar.setAttribute('translate', 'no');
      if (old) old.replaceWith(bar);
      else card.prepend(bar);
    };
    place();
    this.root.addEventListener('languagechange', place);
  }

  /** 지금 상태(자동 확인용 복사본) */
  snapshot(): AppSnapshot {
    return {
      ready: true,
      busy: this.busy,
      docName: this.docName,
      schema: this.index?.schema ?? null,
      elements: this.tree?.elementCount() ?? 0,
      products: this.result?.products ?? this.builder?.products.size ?? 0,
      failed: this.result?.failed ?? this.builder?.failed.length ?? 0,
      dirty: this.dirty,
      selected: [...this.selected],
    };
  }

  get viewerRef(): Viewer3d | null {
    return this.viewer;
  }

  // ───────────────────────── 시작 화면 ─────────────────────────

  private buildStart(): HTMLElement {
    const openBtn = h('button', { type: 'button', class: 'primary' }, icon('open', 18), h('span', {}, '파일 열기'));
    openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.chooseFile();
    });
    const sampleBtn = h('button', { type: 'button', class: 'secondary', hidden: !SAMPLE }, icon('sample', 18), h('span', {}, '예제 열기'));
    sampleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.openSample();
    });
    // 공개 파일 주소(GitHub 등)로 열기 — 파일 열기 곁에 작게
    const urlBtn = h('button', { type: 'button', class: 'link-btn' }, icon('link', 15), h('span', {}, '주소로 열기'));
    urlBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.chooseAddress();
    });
    const zone = h(
      'div',
      { class: 'dropzone' },
      h('div', { class: 'dz-icon' }, icon('drop', 34)),
      h('p', { class: 'dz-main fine-only' }, '.ifc·.ifczip 파일을 여기에 끌어다 놓으세요'),
      h('p', { class: 'dz-sub fine-only' }, '창 어디에 놓아도 열립니다'),
      h('p', { class: 'dz-main coarse-only' }, '.ifc·.ifczip 파일을 골라 여세요'),
      h('div', { class: 'dz-actions' }, openBtn, sampleBtn),
      h('p', { class: 'dz-more' }, urlBtn),
    );
    zone.addEventListener('click', () => this.chooseFile());
    const theme = iconButton(this.theme === 'dark' ? 'sun' : 'moon', '테마 바꾸기', { hideLabel: true, title: this.theme === 'dark' ? '밝은 테마' : '어두운 테마' });
    theme.addEventListener('click', () => this.toggleTheme());
    this.themeButtons.push(theme);
    this.buildRecent();
    // 시작 페이지 안내(site/start-guide.html — 예제로 따라 하기·결과 읽는 법·안 보일 때 점검): 빌드가 최초 HTML에 넣은 절을 떼어 카드의 꼬리 줄 앞으로 옮긴다.
    // 앱이 뿌리를 갈아도(mount) 같은 글이 시작 화면에 남는다 — 언어 쪽은 이미 그 언어, 언어를 바꾸면 화면 번역층이 원문을 거꾸로 찾아 옮긴다.
    // 없으면(시험·개발) 그대로. 다른 웹페이지에 넣은 화면(iframe)에서는 뷰어만 두려고 넣지 않는다(도구 줄과 같은 규칙)
    const guide = document.getElementById('start-guide');
    guide?.remove();
    return h(
      'div',
      { class: 'start-screen' },
      h('header', { class: 'topbar start-top' }, h('span', { class: 'brand' }, icon('building', 18), h('span', { class: 'brand-name' }, APP_NAME)), h('span', { class: 'grow' }), theme),
      h(
        'div',
        { class: 'start' },
        h(
          'div',
          { class: 'start-card' },
          h('h1', {}, 'IFC 건축 모델을 브라우저에서 열기'),
          h('p', { class: 'lead' }, '설치 없이 IFC(BIM) 모델을 열어 공간 구조와 속성을 살펴보고, 수량 일람표를 내보내고, 속성을 고쳐 저장하세요.'),
          zone,
          this.recentCard,
          h(
            'ul',
            { class: 'facts', role: 'list' },
            h('li', {}, h('b', {}, '지원 형식'), h('span', {}, 'IFC2X3·IFC4·IFC4X3 (확장자 .ifc, 압축 .ifczip)')),
            h('li', {}, h('b', {}, '할 수 있는 일'), h('span', {}, '공간 트리·속성·수량 보기, 단면과 측정, 속성별 색칠, 일람표 CSV, 속성 편집과 저장')),
            h('li', {}, h('span', { class: 'lock' }, icon('lock', 15)), h('b', {}, '파일은 이 브라우저 밖으로 나가지 않습니다.'), h('span', {}, '서버로 올리지 않고 이 컴퓨터에서 읽습니다. 주소로 여는 파일은 그 사이트에서 바로 받습니다.')),
            // 도구 쪽(여러 파일 일람표 CSV). 다른 웹페이지에 넣은 화면(iframe)에서는 뷰어만 두려고 뺀다
            ...(isFramed() ? [] : [h('li', {}, h('b', {}, '도구'), h('a', { href: CSV_TOOL_URL }, 'IFC CSV 변환'), h('span', {}, '여러 IFC 파일의 일람표를 CSV로 한꺼번에 받습니다'))]),
          ),
          h('p', { class: 'keys fine-only' }, '왼쪽 끌기 돌리기 · 오른쪽 끌기 옮기기 · 휠 확대 · F 전체 보기 · 1~7 표준 뷰'),
          h('p', { class: 'keys coarse-only' }, '한 손가락 끌기 돌리기 · 두 손가락 옮기기·확대'),
          ...(guide && !isFramed() ? [guide] : []),
          h(
            'p',
            { class: 'foot' },
            h('span', {}, 'OpenCAD 오픈소스 프로젝트(MIT)'),
            ' · ',
            h('a', { href: TOOLS_URL, target: '_blank', rel: 'noopener noreferrer' }, 'OpenCAD 도구 목록'),
            ' · ',
            h('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer' }, 'GitHub'),
            // 동의 상자 글이 「푸터나 앱 메뉴에서 변경」이라 파일을 열기 전(문서 메뉴가 없는 시작 화면)에도 바꿀 길. 넣은 화면(iframe)에서는 통계를 켜지 않아 뺀다
            ...(isFramed() ? [] : [' · ', analyticsLink()]),
          ),
          // 시작 화면 광고 자리(opencad-site-kit/ads): 카드 끝. 「수집 안 함」을 고르지 않은 방문자에게 파일을 열기 전까지 보이고, 아니면 숨은 채
          adSlot(),
        ),
      ),
    );
  }

  private buildRecent(): void {
    const clear = h('button', { type: 'button', class: 'mini', title: '최근 문서 목록을 모두 지웁니다(원래 파일은 그대로)' }, '모두 지우기');
    clear.addEventListener('click', () => void forgetRecent(null).then(() => this.refreshRecent()));
    this.recentCard.append(
      h('div', { class: 'recent-head' }, h('h2', { id: 'recent-title' }, '최근 문서'), clear),
      this.recentList,
      h('p', { class: 'recent-note' }, '사본은 이 기기의 이 브라우저에만 저장되고, 서버로 보내지 않습니다.'),
    );
  }

  private async refreshRecent(): Promise<void> {
    const list = await listRecent();
    this.recentList.replaceChildren(...list.map((e) => this.recentRow(e)));
    this.recentCard.hidden = !list.length;
  }

  private recentRow(e: RecentEntry): HTMLElement {
    // 시각까지 적는다(23차): 고쳐 저장하면 같은 이름의 사본이 하나 더 생겨 날짜만으로는 앞뒤를 가를 수 없다
    const when = new Date(e.time).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
    const open = h('button', { type: 'button', class: 'recent-open' }, data(e.name, 'name'), h('span', { class: 'sub', translate: 'no' }, `${fmtBytes(e.size)} · ${when}`));
    open.addEventListener('click', async () => {
      const blob = await loadRecent(e.id);
      if (!blob) {
        this.notify('error', `"${e.name}" 사본을 찾지 못했습니다. 파일을 다시 골라 여세요.`);
        await forgetRecent(e.id);
        return void this.refreshRecent();
      }
      void this.openFile(blob, e.name, 'local', false);
    });
    const del = h('button', { type: 'button', class: 'icon-btn', title: '목록에서 빼기', 'aria-label': '목록에서 빼기' });
    del.append(icon('close', 14));
    del.addEventListener('click', () => void forgetRecent(e.id).then(() => this.refreshRecent()));
    return h('li', { class: 'recent-row' }, open, del);
  }

  chooseFile(): void {
    void loadViewerCore().catch(() => undefined);
    this.client.warm();
    this.fileInput.multiple = false;
    this.fileInput.click();
  }

  async openSample(): Promise<boolean> {
    if (!SAMPLE) return false;
    return this.openUrl(SAMPLE.url, SAMPLE.name, 'sample');
  }

  /** 「주소로 열기」 대화 상자(직접 넣은 주소라 다른 사이트여도 확인 창 없이 받는다) */
  chooseAddress(): HTMLDialogElement {
    if (!this.opts.noViewer) void loadViewerCore().catch(() => undefined);
    this.client.warm();
    return addressDialog(document.baseURI, (raw) => void this.openUrl(raw));
  }

  /**
   * 주소의 파일 열기(시작 주소 ?open=·「주소로 열기」·예제·자동 확인). 규칙은 opencad-site-kit/open-url:
   * 같은 사이트는 지금처럼, 다른 사이트는 https만 쿠키·보낸 쪽 주소 없이 받고 GitHub 파일 쪽 주소는 원본 파일 주소로 바꾼다.
   * ask면(시작 주소) 다른 사이트 파일은 받기 전에 확인 창을 띄우고, 취소하면 주소의 ?open을 지운다.
   * 상대 주소는 쪽의 기준 주소로 푼다(언어 쪽은 <base href="../"> — 앱 뿌리 기준, 지금과 같음).
   */
  async openUrl(url: string, name?: string, input: InputKind = 'url', ask = false): Promise<boolean> {
    const target = resolveOpenUrl(url, document.baseURI);
    if (!target.ok) {
      this.notify('error', REFUSAL_TEXT[target.reason]);
      return false;
    }
    if (ask && target.crossOrigin && !(await confirmCrossOrigin(target))) {
      dropOpenParam();
      return false;
    }
    return this.fetchAndOpen(target, url, name, input);
  }

  private async fetchAndOpen(target: OpenUrlTarget, raw: string, name: string | undefined, input: InputKind): Promise<boolean> {
    this.download?.abort();
    const ctl = new AbortController();
    this.download = ctl;
    let blob: Blob;
    try {
      const res = await fetch(target.url, { signal: ctl.signal, ...openUrlInit(target) });
      if (!openUrlFinalAllowed(res.url, target, location.href)) {
        this.notify('error', REDIRECT_TEXT);
        return false;
      }
      if (!res.ok) throw new Error(String(res.status));
      blob = await res.blob();
    } catch (e) {
      if (ctl.signal.aborted) return false;
      if (target.crossOrigin && e instanceof TypeError) {
        // 원래 주소(GitHub 파일 쪽 등)를 새 창에서 열어 내려받게 — 이 쪽 정보는 넘기지 않는다
        const page = new URL(raw.trim(), document.baseURI).href;
        this.notify('error', crossOriginFailText(target.host), { label: '원래 주소 열기', run: () => void window.open(page, '_blank', 'noopener') });
      } else this.notify('error', '파일을 받지 못했습니다. 주소와 인터넷 연결을 확인해 주세요.');
      return false;
    } finally {
      if (this.download === ctl) this.download = null;
    }
    return this.openFile(blob, name ?? fileNameOf(target.url), input, false, target.url);
  }

  /**
   * 여러 파일 가운데 첫 IFC를 연다(끌어 놓기·설치 앱·넣은 화면). 여럿이면 여는 파일의 이름을 알린다(SKP 526차와 같은 판단).
   * 6차: 전에는 「첫 파일을 엽니다」라 앞에 IFC가 아닌 파일이 있으면 다른 파일을 열면서 첫 파일이라 했고, IFC가 하나도 없으면 그 글 뒤에 형식 오류가 겹쳤다
   */
  async openFirst(files: readonly File[]): Promise<boolean> {
    const ifc = files.find((x) => IFC_NAME.test(x.name));
    // 모형 위에서 보는 것: 이슈(BCF)와 요구(IDS). 모형과 함께 놓으면 모형을 연 뒤에 하나씩 연다(38차)
    const above = [BCF_NAME, IDS_NAME].flatMap((name) => files.find((x) => name.test(x.name)) ?? []);
    if (ifc && above.length) {
      let ok = await this.openFirst(files.filter((x) => !above.includes(x)));
      for (const x of above) ok &&= await this.openFile(x, x.name);
      return ok;
    }
    const f = ifc ?? above[0] ?? files[0];
    if (!f) return false;
    const opened = this.openFile(f, f.name);
    // 나머지 IFC는 연 모형 위에 겹쳐 볼 수 있다(42차). 그 사이 다른 파일을 열었으면 얹지 않는다
    const rest = files.filter((x) => x !== ifc && IFC_NAME.test(x.name));
    const model = opened.then((ok) => (ok ? this.model : 0));
    const over = { label: '나머지 겹쳐 보기', run: () => void model.then((m) => (m && m === this.model ? this.layOver(rest) : 0)) };
    if (ifc && files.length > 1) this.notify('info', `파일 ${fmtCount(files.length)}개 가운데 "${ifc.name}"만 엽니다. 파일은 하나씩 엽니다.`, rest.length ? over : undefined, 15000);
    return opened;
  }

  /** 주소 인자 처리(?open=·?sample). 다른 사이트의 ?open= 파일은 받기 전에 묻는다 */
  async launch(search: string): Promise<void> {
    const q = new URLSearchParams(search);
    const url = q.get('open');
    if (url?.trim()) await this.openUrl(url, undefined, 'url', true);
    else if (q.has('sample')) await this.openSample();
  }

  // ───────────────────────── 열기 ─────────────────────────

  /** source: 주소로 받은 파일의 주소(「링크 복사」) */
  async openFile(file: Blob, name: string, input: InputKind = 'local', remember = true, source?: string): Promise<boolean> {
    if (BCF_NAME.test(name)) return this.openIssues(file, name);
    if (IDS_NAME.test(name)) return this.openIds(file, name);
    const ext = /\.ifczip$/i.test(name) ? 'ifczip' : /\.ifc$/i.test(name) ? 'ifc' : '';
    if (!ext) {
      this.notify('error', '.ifc·.ifczip 파일만 열 수 있습니다.');
      return false;
    }
    if (this.unsaved && !window.confirm(uiText('저장하지 않은 편집이 있습니다. 버리고 새 파일을 열까요?'))) return false;
    if (this.client.openReq) this.client.cancel();
    this.download?.abort();
    this.download = null;
    const attempt = beginOpen(input, ext);
    this.closeDoc();
    this.docName = name;
    this.sourceUrl = source ?? null;
    this.docFile = file instanceof File || file.size <= SHARE_LIMIT ? file : null;
    this.model++;
    const model = this.model;
    this.builder = new SceneBuilder(model);
    this.showWork();
    this.docNameEl.textContent = name;
    document.title = `${name} — ${APP_NAME}`;
    this.setBusy(true, '파일 읽는 중', 0);
    if (file.size > LARGE_FILE) this.notify('warn', `큰 파일입니다(${fmtBytes(file.size)}). 브라우저 메모리가 모자라면 열기가 멈출 수 있습니다.`);
    void this.ensureViewer();
    let bytes: ArrayBuffer;
    try {
      bytes = await readBytes(file);
    } catch (e) {
      this.setBusy(false);
      attempt.error('read_error');
      this.notify('error', readErrorText(e, file.size > LARGE_FILE));
      this.showStart();
      return false;
    }
    if (!bytes.byteLength) {
      this.setBusy(false);
      attempt.error('empty');
      this.notify('error', '빈 파일입니다.');
      this.showStart();
      return false;
    }
    const { done } = this.client.open(model, name, bytes, { geometry: true }, {
      onProgress: (stage, f) => model === this.model && this.progress(stage, f),
      onIndex: (d) => {
        if (model !== this.model) return;
        this.onIndex(d);
        // 최근 문서에는 IFC로 읽은 파일만 둔다(24차 — 전에는 읽기 전에 넣어, 열리지 않은 파일도 목록에 남았다)
        if (remember) void rememberFile(file, name).then((ok) => ok && void this.refreshRecent());
      },
      onBatch: (b) => model === this.model && this.onBatch(b),
    });
    return this.finishOpen(model, done, attempt);
  }

  private async finishOpen(model: number, done: Promise<OpenResult>, attempt: OpenAttempt): Promise<boolean> {
    try {
      const r = await done;
      if (model !== this.model) return false;
      if (!this.index && r.index) this.onIndex(r.index);
      this.result = r;
      attempt.success();
      this.onGeometryDone(r);
      return true;
    } catch (e) {
      if (model !== this.model) return false;
      this.setBusy(false);
      if (e instanceof Cancelled) {
        this.notify('info', '열기를 취소했습니다.');
        if (!this.index) this.showStart();
        else this.onGeometryDone({ index: this.index, products: this.builder?.products.size ?? 0, failed: this.builder?.failed.length ?? 0 });
        return false;
      }
      attempt.error(e instanceof ModelError && e.code === 'unsupported' ? 'unsupported' : 'parse_error');
      this.notify('error', () => openErrorText(e));
      if (!this.index) this.showStart();
      // 색인 뒤(형상을 만들던 중) 실패해도 상태 막대의 진행 막대·취소 단추와 「형상 만드는 중」을 걷는다 — 취소처럼 받은 만큼으로 끝낸다
      else this.onGeometryDone({ index: this.index, products: this.builder?.products.size ?? 0, failed: this.builder?.failed.length ?? 0 });
      return false;
    }
  }

  /**
   * 모델 워커가 멈춤(메모리 부족 등 — client.ts onCrash): 워커가 쥔 문서(속성·검색·편집·저장의 바탕)와 저장하지 않은 편집이 없어졌다.
   * 그려 둔 모델·트리는 그대로 둔다(형상 중 멈춤 finishOpen과 같은 끝 — 받은 데까지 끝까지 본다). 편집 표시·되돌리기를 걷고 다시 열어야 쓸 수 있다고 알린다.
   * 그 사이 속성·고치기·저장은 손님이 멈춘 까닭으로 끝낸다(새 워커에는 문서가 없다). 「다시 열기」는 붙잡아 둔 원본(docFile — 디스크 파일은 크기와 상관없이)을 열고,
   * 주소로 받아 붙잡지 않은 큰 파일(SHARE_LIMIT 넘음)은 그 주소에서 다시 받는다(7차 — 전에는 200 MB 넘는 파일에 「다시 열기」가 없었다).
   * 열기를 마치기 전(색인 전·형상 중)이면 finishOpen이 열기 실패로 알린다
   */
  private workerStopped(): void {
    const name = this.docName;
    if (!this.index || !this.result || !name) return;
    const lostEdits = this.dirty;
    this.setDirty(false);
    this.undoLabel = this.redoLabel = undefined;
    this.updateEditButtons();
    const file = this.docFile;
    const source = this.sourceUrl ?? undefined;
    const again = file ? () => void this.openFile(file, name, source ? 'url' : 'local', false, source) : source && !this.sourceStale ? () => void this.openUrl(source, name) : null;
    this.notify(
      'error',
      lostEdits
        ? '해석 기능이 멈춰 저장하지 않은 편집을 잃었습니다(메모리가 모자랄 수 있습니다). 속성·검색·편집·저장은 파일을 다시 열어야 쓸 수 있습니다.'
        : '해석 기능이 멈췄습니다(메모리가 모자랄 수 있습니다). 속성·검색·편집·저장은 파일을 다시 열어야 쓸 수 있습니다.',
      again ? { label: '다시 열기', run: again } : undefined,
    );
  }

  cancel(): void {
    this.download?.abort();
    this.download = null;
    if (this.client.openReq) this.client.cancel();
  }

  private progress(stage: Stage, f: number): void {
    const text = STAGE_TEXT[stage] ?? '';
    if (!this.index) this.setBusy(true, text, f);
    const s = this.status;
    s.progress.hidden = false;
    s.progress.value = Math.max(0, Math.min(1, f));
    s.cancel.hidden = stage === 'save';
    s.geom.textContent = text;
  }

  private setBusy(on: boolean, text = '', f = 0): void {
    this.busy = on;
    this.busyEl.hidden = !on;
    if (on) {
      this.busyText.textContent = text;
      this.busyBar.value = Math.max(0, Math.min(1, f));
    }
  }

  private onIndex(d: ModelIndexData): void {
    this.index = d;
    this.tree = new TreeModel(d.tree, d.classes);
    // 파일을 읽는 동안(색인 전) 켠 X-ray는 새 보이기 상태에도 건다(10차 — 단추는 눌린 채 X-ray만 꺼져 한 번 더 눌러야 켜졌다)
    const xray = this.vis.xray;
    this.vis = new Visibility(this.tree);
    this.vis.xray = xray;
    this.setBusy(false);
    const s = this.status;
    s.schema.textContent = d.schema;
    s.unit.textContent = `단위 ${unitSymbol(d.lengthUnit.name)}`;
    s.count.textContent = `요소 ${fmtCount(this.tree.elementCount())}개`;
    this.renderLeft();
    this.renderDiagnostics();
    this.renderProps();
    this.updateEditButtons();
    // 형상이 이미 온 것(색인보다 먼저 온 묶음)에도 기본 숨김을 건다
    this.applyVisibility();
  }

  private onBatch(b: GeometryBatch): void {
    const builder = this.builder;
    if (!builder) return;
    const fresh = builder.add(b);
    if (!fresh.length) return;
    this.queue.push(...fresh);
    this.scheduleFlush();
  }

  private onGeometryDone(r: OpenResult): void {
    this.setBusy(false);
    this.flush();
    // 다시 만드느라 늦게 온 제품이 있으면 늘 같은 차례로 다시 놓는다. 겹친 면은 먼저 그린 것이 보이므로 열 때마다 달라지지 않게 한다(74차)
    if (r.order && this.builder?.arrange(r.order) && this.viewer) this.restage(this.viewer);
    const s = this.status;
    s.progress.hidden = true;
    s.cancel.hidden = true;
    s.geom.textContent = r.failed ? `형상 ${fmtCount(r.products)}개 · 실패 ${fmtCount(r.failed)}개` : `형상 ${fmtCount(r.products)}개`;
    this.renderDiagnostics();
    this.drawGrids();
    this.made = true;
    this.clashPanel?.changed();
    if (!this.touchedView && this.viewer && this.sceneSet) void this.viewer.fit();
  }

  /**
   * 격자 축선을 장면에 넣는다(37차 — 형상을 다 만든 뒤 한 번). 장면 범위는 형상만으로 주어 단면·측정·전체 보기가 격자가 없을 때와 같게 한다.
   * 형상이 하나도 없는 파일은 격자만으로 장면을 세운다
   */
  private drawGrids(): void {
    const grids = this.index?.grids;
    const v = this.viewer;
    const b = this.builder;
    if (!grids || !v || !b || !this.gridLayer || this.gridSets.length || this.client.openReq) return;
    this.gridSets = this.gridLayer.load(grids, !b.meshes.length);
    this.restage(v);
  }

  /** 격자나 앞 판의 요소, 다른 파일을 얹고 걷을 때 장면을 다시 세운다(보기와 단면은 그대로) */
  private restage(v: Viewer3d): void {
    const first = !this.sceneSet;
    v.setScene(this.scene(), first ? { incremental: true } : { keepView: true, incremental: true });
    this.sceneSet = true;
    this.resetApplied();
    if (first && this.planned !== null) this.cutter?.plan();
    this.applyVisibility();
    this.applyLooks();
    this.applyHighlight();
  }

  /** 뷰어에 줄 장면 */
  private scene(): Scene3d {
    const { gridSets, extra } = this;
    const over = this.overlay?.meshes() ?? [];
    const b = gridSets.length || extra || over.length ? this.wholeBox() : null;
    return {
      name: this.docName ?? '',
      units: 'm',
      meshes: [...this.builder!.meshes, ...(extra?.meshes ?? []), ...over],
      lines: [...gridSets, ...(this.wayLine ? [this.wayLine] : []), ...(extra?.lines ?? []), ...(this.overlay?.lines() ?? [])],
      ...(b ? { bounds: { min: [b[0], b[1], b[2]], max: [b[3], b[4], b[5]] } } : {}),
      // 멀리 있는 겹친 파일은 장면 범위(단면이 오가는 폭·측정 자릿수)에 들지 않으므로, 그리는 깊이는 보이는 것에서 센다
      ...(over.length ? { fitRange: 'visible' } : {}),
    };
  }

  /** 단면이 오가는 범위: 첫 모형과 그 가까이에 겹친 파일들 */
  private wholeBox(): Box6 | null {
    const own = this.builder!.bounds();
    return this.overlay ? this.overlay.bounds(own) : own;
  }

  /** 층 평면에 그릴 격자(37차 — GridLayer.forPlan). 층 평면이 아니면 없다 */
  private planGrids(s = this.index?.storeys.find((x) => x.id === this.planned), whole = this.storeyOnly === s?.id): GridLines[] {
    return (s && this.tree && this.gridLayer?.forPlan(this.index!.storeys, s, this.tree, this.vis, whole)) || [];
  }

  /** 문서를 닫고 상태를 비운다(작업 화면은 그대로 — 부르는 쪽이 정한다) */
  private closeDoc(): void {
    this.client.close();
    clearTimeout(this.flushTimer);
    // 단면·층 평면(평행 투영)·측정·X-ray는 상태를 비우기 전에 끈다(층 평면을 끄는 길이 planned를 본다)
    this.clearSection();
    this.cutter?.forget();
    this.pressed = null;
    this.setMeasure(null);
    setPressed(this.btn.xray, false);
    this.treeView?.dispose();
    this.search?.dispose();
    this.treeView = null;
    this.search = null;
    this.index = null;
    this.tree = null;
    this.vis = new Visibility(null);
    this.builder = null;
    this.gridLayer?.clear();
    this.gridSets = [];
    this.extra = null;
    this.wayLine = null;
    this.overlay?.clear();
    this.issuePanel?.close();
    this.comparePanel?.close();
    this.idsPanel?.close();
    this.made = false;
    this.setSpot(null);
    this.clashPanel?.close();
    this.result = null;
    this.setDirty(false);
    this.undoLabel = this.redoLabel = undefined;
    this.saveHandle = undefined;
    this.sourceUrl = null;
    this.docFile = null;
    this.sourceStale = false;
    this.selected.clear();
    this.primary = this.propsOf = null;
    this.storeyOnly = this.planned = null;
    this.colored = null;
    this.legendSlot.replaceChildren();
    this.queue = [];
    this.sceneSet = false;
    this.shown.clear();
    this.looks.clear();
    this.touchedView = false;
    this.viewer?.clear();
    for (const el of Object.values(this.leftBody)) el.replaceChildren();
    for (const el of [this.rightBody.props, this.rightBody.diag]) el.replaceChildren();
    for (const k of ['schema', 'unit', 'count', 'geom', 'sel'] as const) this.status[k].textContent = '';
    this.status.iso.hidden = true;
    this.status.dirty.hidden = true;
    this.status.progress.hidden = true;
    this.status.cancel.hidden = true;
  }

  /** 문서를 닫고 시작 화면으로 */
  closeToStart(): void {
    if (this.unsaved && !window.confirm(uiText('저장하지 않은 편집이 있습니다. 버리고 닫을까요?'))) return;
    this.closeDoc();
    this.docName = null;
    document.title = APP_NAME;
    this.showStart();
  }

  private showWork(): void {
    this.startEl.hidden = true;
    this.workEl.hidden = false;
  }

  private showStart(): void {
    this.workEl.hidden = true;
    this.startEl.hidden = false;
    void this.refreshRecent();
  }

  // ───────────────────────── 3D 뷰어 ─────────────────────────

  private ensureViewer(): Promise<Viewer3d | null> {
    if (this.opts.noViewer) return Promise.resolve(null);
    if (this.viewer) return Promise.resolve(this.viewer);
    if (this.viewerStart) return this.viewerStart;
    const start = (async (): Promise<Viewer3d | null> => {
      let core: typeof import('./viewerkit');
      try {
        core = await loadViewerCore();
        if (!this.toastRoom) core.toastRoom(this.toasts, this.rightPanel.parentElement!, this.workEl.lastElementChild as HTMLElement);
        this.toastRoom = true;
      } catch {
        this.notify('error', '3D 보기 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.');
        return null;
      }
      try {
        const v = this.opts.viewer?.(this.viewHost) ?? new core.PlanViewer(this.viewHost, { theme: this.theme, grid: false, viewCube: true, axes: true });
        this.viewer = v;
        this.cubeLabels = core.CUBE_FACES.map((f) => f.label);
        void this.relabelCube();
        this.wireViewer(v);
        this.mtool = new core.MeasureTool(v, {
          status: (text) => this.measureStatus(text),
          units: () => ({ length: this.index?.lengthUnit ?? { name: 'm', toMetre: 1 }, area: this.index?.areaUnit }),
          mesh: (id) => this.builder?.mesh(id) ?? this.overlay?.mesh(id),
          plan: () => this.planned !== null,
          turn: () => this.cutter!.turned,
          map: () => this.index?.map,
          mapped: (text) => this.mapStatus(text),
        });
        this.gridLayer = new core.GridLayer(v, this.gridTags);
        // 면적 측정: 마우스·펜 아래 면 미리 강조(8차)
        this.mtool.watchHover(this.viewHost);
        this.cutter = new core.SectionTool(v, this.sectionBar, this.boxLayer, {
          status: (text) => this.boxStatus(text),
          unit: () => this.index?.lengthUnit ?? { name: 'm', toMetre: 1 },
          shift: () => this.index?.shift ?? [0, 0, 0],
          around: () => this.around(),
          meshes: (ids) => [...(this.builder?.meshes ?? []), ...(this.overlay?.sheets() ?? []).flatMap((s) => s.meshes)].filter((m) => ids.has(m.id)),
          grids: () => this.index?.grids ?? [],
          face: () => this.pressed && { point: this.pressed.point, normal: this.pressed.normal! },
          notify: (kind, text) => void this.notify(kind, text),
          plan: () => this.planView(),
          turned: () => this.onMeasure(this.measured),
          clear: () => this.clearSection(),
        });
        // 뷰어를 받기 전에 고른 측정도 건다
        if (this.measureKind) this.setMeasure(this.measureKind);
        return v;
      } catch {
        this.notify('warn', '3D 보기를 시작하지 못했습니다(WebGL2가 필요합니다). 패널로 모델을 살펴볼 수 있습니다.');
        return null;
      }
    })();
    this.viewerStart = start;
    void start.then((v) => {
      this.viewerStart = null;
      if (v && this.builder?.meshes.length) {
        this.queue = [];
        this.sceneSet = false;
        this.queue.push(...this.builder.meshes);
        this.flush();
      }
      if (v) this.drawGrids();
      // 서는 동안 고른 측정(12차): 서지 못했으면 단추 눌림·상태 막대 안내를 걷고 알린다(섰으면 위에서 이미 걸었다)
      if (!v && this.measureKind) {
        this.setMeasure(null);
        this.notify('warn', TOOLS_NO_VIEWER);
      }
      // 서는 동안 누른 층 평면(11차): 섰으면 자르고(형상이 있으면 flush가 이미 잘랐다), 서지 못했으면 걷고 알린다
      if (this.planned === null) return;
      if (v) {
        if (!this.sceneSet) this.cutter?.plan();
      } else {
        this.planned = null;
        this.notify('warn', PLAN_NO_VIEWER);
        if (!this.leftBody.storeys.contains(document.activeElement)) this.renderLeftTab('storeys');
      }
    });
    return start;
  }

  private async relabelCube(): Promise<void> {
    if (!this.cubeLabels) return;
    const core = await loadViewerCore();
    core.CUBE_FACES.forEach((f, i) => ((f as { label: string }).label = uiText(this.cubeLabels![i] ?? f.label)));
  }

  /**
   * 연 채로 화면 언어를 바꾼 뒤(27차), 옮긴 글을 넣어 번역층이 원문을 모르는 자리를 새 언어로 다시 쓴다: 되돌리기·다시 하기 설명글,
   * 상태 막대의 측정·섹션 박스 글, 캔버스에 그린 뷰 큐브 면 글과 거리 글상자(그릴 때마다 만든다). 28차: 떠 있는 오류 알림과 속성 칸 실패 글도
   */
  private relabel(): void {
    this.updateEditButtons();
    for (const [el, text] of this.said) {
      // 닫은 알림·새로 그린 속성 칸
      if (this.root.contains(el)) el.textContent = text();
      else this.said.delete(el);
    }
    void this.relabelCube().then(() => this.viewer?.renderNow());
  }

  /** 화면 언어로 옮긴 글을 넣고 만드는 법을 기억한다(언어를 바꾸면 relabel이 다시 만든다) */
  private sayWith(el: HTMLElement, text: () => string): void {
    this.said.set(el, text);
    el.textContent = text();
  }

  /** 한국어 원문을 화면 언어로(sayWith) */
  private say(el: HTMLElement, ko: string): void {
    this.sayWith(el, () => uiText(ko));
  }

  private wireViewer(v: Viewer3d): void {
    v.onPick((p: Pick3d | null, e: PickEvent) => this.onPick(p, e));
    v.onMeasure((m: MeasureResult | null) => this.onMeasure(m));
    v.onSectionChange((s: SectionState | null, all: SectionState[]) => this.onSection(s, all));
    // 섹션 박스 손잡이는 면 가운데의 화면 자리를 따른다(카메라·3D 보기 크기가 바뀐 그림마다)
    v.onCameraChange(() => {
      this.cutter?.box.place();
      this.gridLayer?.place();
    });
    v.onContextLost(() => this.notify('warn', '그래픽 문맥을 잃었습니다. 브라우저가 되찾으면 다시 그립니다.'));
    // 측정 길이 글은 측정 도구가 만든다(8차 — 유효 숫자로 줄여 float32 그물의 끝자리 잡음을 걷는다). 도구는 이 알림 전에 만든다
    v.setMeasureFormat((m, core) => {
      const lines = this.mtool?.distanceLines(m);
      return lines ? [uiText(lines[0]), lines[1]] : core.lines;
    });
  }

  private scheduleFlush(): void {
    if (!this.viewer) return;
    if (!this.sceneSet) return this.flush();
    if (this.flushTimer !== undefined) return;
    // 다시 장면을 세우는 값이 커지면 간격도 늘린다(최소 0.4초)
    const wait = Math.max(400, this.flushCost * 4 - (performance.now() - this.lastFlush));
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined;
      this.flush();
    }, wait);
  }

  /** 모인 그물을 뷰어에 넣는다: 처음은 장면으로, 적게 늘면 setMesh, 많이 늘면 장면을 다시(보기는 그대로) */
  private flush(): void {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    const v = this.viewer;
    const b = this.builder;
    if (!v || !b || !this.queue.length) return;
    const t0 = performance.now();
    const fresh = this.queue.splice(0);
    const total = b.meshes.length;
    if (!this.sceneSet) {
      v.setScene(this.scene(), { incremental: true });
      this.sceneSet = true;
      this.resetApplied();
      // 새 장면(keepView 없이)은 코어가 단면을 걷고 시점을 돌린다 — 형상보다 먼저 누른 층 평면을 다시 건다(11차)
      if (this.planned !== null) this.cutter?.plan();
    } else if (fresh.length * total < 4_000_000 && fresh.length < 2000) {
      // setMesh는 장면 그물 목록을 복사하므로 (새 그물 × 전체)가 작을 때만
      for (const m of fresh) v.setMesh(m);
    } else {
      v.setScene(this.scene(), { keepView: true, incremental: true });
      this.resetApplied();
    }
    this.applyVisibility();
    this.applyLooks();
    this.applyHighlight();
    this.flushCost = performance.now() - t0;
    this.lastFlush = performance.now();
  }

  /** 장면을 새로 세운 뒤(뷰어가 숨김·겉모습·강조를 풀었다) 기억한 값을 지운다 */
  private resetApplied(): void {
    this.shown.clear();
    this.looks.clear();
    this.comparePanel?.dress(true);
    this.overlay?.dress(true);
  }

  /** 보이기 상태를 뷰어에 건다(바뀐 그물만) */
  private applyVisibility(): void {
    const v = this.viewer;
    const b = this.builder;
    if (!v || !b) return;
    for (const [id, info] of b.products) {
      const on = this.vis.visible(id) || !!this.spot?.has(info.meshes[0]!);
      for (const m of info.meshes) {
        if ((this.shown.get(m) ?? true) === on) continue;
        this.shown.set(m, on);
        v.setItemVisible(m, on);
      }
    }
    this.comparePanel?.dress();
    if (!this.gridSets.length) return;
    // 층 평면에서는 절단 높이 바로 아래로 옮겨 바닥에 가리지 않게
    const s = this.index?.storeys.find((x) => x.id === this.planned);
    const plan = s && new Set(this.planGrids().map((g) => g.id));
    this.gridLayer?.show((id) => (plan ? plan.has(id) : this.vis.visible(id)), s && planCutZ(s, this.index!.shift) - 0.001);
  }

  /** 겉모습(X-ray·색칠)을 뷰어에 건다(바뀐 그물만) */
  private applyLooks(): void {
    const v = this.viewer;
    const b = this.builder;
    if (!v || !b) return;
    this.vis.selected = this.selected;
    // 남길 것이 없는 X-ray는 뷰어 전체 X-ray 그리기로, 아니면 기본(면 + 모서리)
    const mode = this.vis.xrayAll && !this.spot ? 'xray' : 'shadedEdges';
    if (v.getRenderMode() !== mode) v.setRenderMode(mode);
    const entries: [string, ReturnType<typeof wear>][] = [];
    for (const [id, info] of b.products) {
      const look = this.spot ? spotLook(this.spot.get(info.meshes[0]!)) : this.vis.look(id);
      const key = look ? JSON.stringify(look) : '';
      for (const m of info.meshes) {
        if ((this.looks.get(m) ?? '') === key) continue;
        if (key) this.looks.set(m, key);
        else this.looks.delete(m);
        entries.push([m, wear(look)]);
      }
    }
    if (entries.length) v.setItemLooks(entries);
    this.overlay?.dress();
  }

  private applyHighlight(): void {
    const v = this.viewer;
    if (!v) return;
    const all = this.expandSelection();
    const ids = [...this.meshesFor(all), ...this.gridsFor(all), ...(this.overlay?.highlighted() ?? [])];
    v.highlight(ids.length ? ids : null);
  }

  /** 고른 것 + 공간 마디면 그 아래 요소들 */
  private expandSelection(): ExpressId[] {
    const t = this.tree;
    const out: ExpressId[] = [];
    for (const id of this.selected) {
      const n = t ? t.nodeOf(id) : -1;
      if (t && n >= 0 && t.t.flags[n]! & TREE_SPATIAL) out.push(...t.subtreeIds(n));
      else out.push(id);
    }
    return out;
  }

  private meshesFor(ids: Iterable<ExpressId>): string[] {
    const b = this.builder;
    if (!b) return [];
    const out: string[] = [];
    for (const id of ids) out.push(...b.meshesOf(id));
    return out;
  }

  /** 그 가운데 격자의 선 묶음 */
  private gridsFor(ids: readonly ExpressId[]): string[] {
    return this.gridSets.filter((_, i) => ids.includes(this.index!.grids![i]!.id)).map((g) => g.id);
  }

  private onPick(p: Pick3d | null, e: PickEvent): void {
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    if (this.measureKind) {
      // 면적 측정은 누른 면을 잰다(고르기는 그대로 — 더하기 키면 면을 합계에 더하거나 뺀다, 8차). 거리·각도는 코어 측정 모드라 고르기 알림이 오지 않는다.
      // 9차: 터치는 더하기 키가 없으므로 누를 때마다 더하고(이미 든 면이면 뺀다) 빈 곳을 누르면 지운다 — 거리·각도 측정이 터치로 누른 점을 차례로 모으는 것과 같다
      if (this.measureKind === 'area') this.mtool?.pickFace(p, additive || (e.pointerType === 'touch' && !!p));
      return;
    }
    const hit = p ? parseMeshId(p.id) : null;
    // 「고른 면에 나란한 단면」과 「돌리기」가 쓴다(고르기가 비운 뒤에 적는다)
    const face = p?.kind === 'mesh' && p.normal && !p.section ? p : null;
    if (!hit || hit[0] !== this.model) {
      // 겹친 파일의 요소는 하나만, 첫 모형의 것과 섞지 않고 고른다(42차)
      const over = !!p && !!this.overlay?.owns(p.id);
      if (!additive) {
        this.select([], false, over ? p!.id : '');
        if (over) this.pressed = face;
      } else if (over) this.notify('info', '겹친 파일의 요소는 다른 것과 함께 고를 수 없습니다.');
      if (over && e.clicks === 2) void this.viewer?.fitItems(this.overlay!.highlighted());
      return;
    }
    this.select([hit[1]], additive);
    if (this.selected.has(hit[1])) this.pressed = face;
    if (e.clicks === 2) this.fitTo([hit[1]]);
  }

  // ───────────────────────── 고르기 ─────────────────────────

  /** 요소 고르기(additive면 더하거나 빼기). over는 겹친 파일에서 고른 그물 id — 첫 모형의 것을 고르면 풀린다 */
  select(ids: readonly ExpressId[], additive = false, over = ''): void {
    this.overlay?.pick(over);
    this.pressed = null;
    if (!additive) this.selected.clear();
    let last: ExpressId | null = null;
    for (const id of ids) {
      // 하나를 더해 고를 때 이미 고른 것이면 뺀다(Ctrl·⌘ 누르기)
      if (additive && ids.length === 1 && this.selected.has(id)) this.selected.delete(id);
      else {
        this.selected.add(id);
        last = id;
      }
    }
    this.primary = last ?? (this.selected.size ? [...this.selected][this.selected.size - 1]! : null);
    this.applyHighlight();
    if (this.vis.xray) this.applyLooks();
    if (this.treeView && this.tree && this.primary !== null) this.treeView.reveal(this.tree.nodeOf(this.primary));
    else this.treeView?.redrawAll();
    this.status.sel.textContent = this.selected.size ? `고른 것 ${fmtCount(this.selected.size)}개` : this.overlay?.picked ? '겹친 파일의 요소 1개' : '';
    this.renderProps();
  }

  /** 존·시스템·그룹에 든 요소를 함께 고른다(37차). 보던 요소(id)는 맨 뒤에 두어 속성 칸이 그대로 그 요소를 보인다 */
  private async selectGroup(group: ExpressId, id: ExpressId): Promise<void> {
    const model = this.model;
    try {
      const ids = await this.client.members(group);
      if (model !== this.model) return;
      this.select(ids.includes(id) ? [...ids.filter((x) => x !== id), id] : ids);
      this.notify('info', `${fmtCount(ids.length)}개를 함께 골랐습니다. 「격리」로 이것만 볼 수 있고, 일람표의 대상에서 「지금 고른 요소」를 고를 수 있습니다.`);
    } catch (e) {
      if (model === this.model) this.notify('error', () => propsErrorText(e));
    }
  }

  private fitTo(ids: Iterable<ExpressId>): void {
    let m = this.meshesFor(ids);
    // 격자만 골랐을 때는 그 축선에(층처럼 형상이 있는 것은 형상에만 맞춘다)
    if (!m.length) m = this.gridsFor([...ids]);
    if (m.length) void this.viewer?.fitItems(m);
  }

  private selectedOrWarn(): ExpressId[] | null {
    if (!this.selected.size) {
      this.notify('info', this.overlay?.picked ? '겹친 파일의 요소는 따로 숨기거나 격리할 수 없습니다. 「겹친 파일」 목록에서 파일을 통째로 숨길 수 있습니다.' : '먼저 요소를 골라 주세요.');
      return null;
    }
    return this.expandSelection();
  }

  hideSelected(): void {
    const ids = this.selectedOrWarn();
    if (!ids) return;
    this.vis.hide(ids);
    this.select([], false);
    this.visChanged();
  }

  isolateSelected(): void {
    const ids = this.selectedOrWarn();
    if (!ids) return;
    this.leavePlan(ids);
    this.storeyOnly = null;
    this.vis.isolate(ids, '고른 것', true, this.selected);
    this.visChanged();
  }

  /** 나가는 길이나 점검한 자리(97차) 하나를 그 층의 평면에 그린다(96차). 층 평면을 끄거나 다른 층의 것을 켜면 걷는다 */
  private showRoute({ label, storey, line, spot }: Route): void {
    const v = this.viewer;
    if (!v) return void this.notify('info', label);
    if (storey !== undefined && this.planned !== storey) this.planStorey(storey);
    this.wayLine = line;
    this.restage(v);
    // 층 평면이면 위에서 그 층 전체를, 아니면 길만
    if (this.planned !== null) this.cutter?.plan();
    else void v.fitItems([line.id]);
    this.notify('info', () => `${uiText(spot ? '점검한 자리:' : '나가는 길:')} ${label}`, { label: spot ? '자리 지우기' : '길 지우기', run: () => this.dropRoute() }, 12_000);
  }
  private dropRoute(): void {
    if (!this.wayLine) return;
    this.wayLine = null;
    if (this.viewer) this.restage(this.viewer);
  }

  /** 이 요소들만 보이고 거기로 간다(검색 결과·앞 판과 달라진 것·물량 내역서의 재료). own은 숨긴 클래스(실)라도 보일 것 */
  private isolate(ids: Iterable<ExpressId>, label: string, own: Iterable<ExpressId> = []): void {
    this.leavePlan(ids);
    this.storeyOnly = null;
    this.vis.isolate(ids, label, true, own);
    this.visChanged();
    this.fitTo(ids);
  }

  showAll(): void {
    this.vis.showAll();
    this.storeyOnly = null;
    if (this.planned !== null) this.planStorey(null);
    this.visChanged();
  }

  private visChanged(): void {
    this.setSpot(null, undefined, false);
    this.onMeasure(this.measured);
    this.applyVisibility();
    this.applyLooks();
    this.renderIsolated();
    this.treeView?.redrawAll();
    // 목록 체크·눌림을 새 상태로 — 초점이 든 목록은 다시 그리지 않는다(초점을 잃지 않게. 그 목록은 스스로 맞췄다)
    const active = document.activeElement;
    for (const id of ['classes', 'types', 'storeys'] as const) if (!this.leftBody[id].contains(active)) this.renderLeftTab(id);
  }

  /** 상태 막대의 격리 글 */
  private renderIsolated(): void {
    const iso = this.vis.isolated;
    this.status.iso.hidden = !iso;
    if (iso) {
      const b = h('button', { type: 'button', class: 'mini' }, '모두 보이기');
      b.addEventListener('click', () => this.showAll());
      // 「고른 것」·「검색 결과」는 화면 글(번역층이 옮김 — 15차: 전에는 연 때의 언어로 옮겨 파일 글 칸에 두어 화면 언어를 바꾸면 그대로 남았다), 층 이름은 파일 글
      const why = this.vis.isolateUi ? h('span', {}, this.vis.isolateLabel) : data(this.vis.isolateLabel);
      this.status.iso.replaceChildren(h('span', {}, '격리: '), why, ' ', b);
    }
  }

  setXray(on = !this.vis.xray): void {
    this.vis.xray = on;
    setPressed(this.btn.xray, on);
    this.setSpot(null, undefined, false);
    this.applyVisibility();
    this.applyLooks();
  }

  // ───────────────────────── 패널 ─────────────────────────

  private renderLeft(): void {
    const t = this.tree;
    const d = this.index;
    if (!t || !d) return;
    this.treeView?.dispose();
    this.treeView = new TreeView(t, {
      select: (n, additive) => this.select([t.t.ids[n]!], additive),
      fit: (n) => this.fitTo(t.subtreeIds(n)),
      toggleVisible: (n) => this.toggleNode(n),
      isVisible: (n) => this.vis.visible(t.t.ids[n]!),
      isSelected: (id) => this.selected.has(id),
    });
    this.leftBody.tree.replaceChildren(this.treeView.el);
    this.search?.dispose();
    this.search = new SearchPanel(d, {
      search: (f: Filter) => this.client.search(f),
      isolate: (ids, label) => this.isolate(ids, label),
      selectIds: (ids) => this.select(Array.from(ids), false),
      select: (id) => this.select([id], false),
      tree: () => this.tree,
    });
    this.leftBody.search.replaceChildren(this.search.el);
    for (const id of ['classes', 'types', 'storeys']) this.renderLeftTab(id);
  }

  private renderLeftTab(id: string): void {
    const d = this.index;
    const t = this.tree;
    if (!d || !t) return;
    if (id === 'classes')
      this.leftBody.classes.replaceChildren(
        classList(d.classes, {
          classVisible: (cls: TypeCode) => !this.vis.hiddenClasses.has(cls),
          setClassVisible: (cls, on) => {
            this.vis.setClassVisible(cls, on);
            this.visChanged();
          },
          selectClass: (cls) => this.select(t.idsOfClass(cls), false),
        }),
      );
    else if (id === 'types')
      this.leftBody.types.replaceChildren(
        typeList(d.types, {
          selectIds: (ids) => this.select(Array.from(ids), false),
          hideIds: (ids, hide) => {
            for (let i = 0; i < ids.length; i++) {
              if (hide) this.vis.hidden.add(ids[i]!);
              else this.vis.hidden.delete(ids[i]!);
            }
            this.visChanged();
          },
          idsVisible: (ids) => Array.from(ids).some((x) => !this.vis.hidden.has(x)),
          className: (cls) => d.classes.find((c) => c.cls === cls)?.name ?? `#${cls}`,
        }),
      );
    else if (id === 'storeys') {
      const app = this;
      this.leftBody.storeys.replaceChildren(
        storeyList(d, {
          selectStorey: (sid) => this.select([sid], false),
          onlyStorey: (sid) => this.onlyStorey(sid),
          planStorey: (sid) => this.planStorey(sid),
          get storeyOnly() {
            return app.storeyOnly;
          },
          get planned() {
            return app.planned;
          },
        }),
      );
    }
  }

  private toggleNode(n: number): void {
    const t = this.tree;
    if (!t) return;
    const id = t.t.ids[n]!;
    // 숨긴 클래스(실·개구부)의 요소는 줄의 보이기 단추로 그 요소만 따로 켠다(Visibility.setNodeVisible)
    this.vis.setNodeVisible(id, t.subtreeIds(n), !this.vis.visible(id));
    this.visChanged();
  }

  onlyStorey(id: ExpressId | null): void {
    const t = this.tree;
    if (!t) return;
    if (id === null && this.planned !== null) return this.planStorey(null);
    this.storeyOnly = id;
    if (id === null) {
      this.vis.showAll();
    } else {
      const n = t.nodeOf(id);
      const s = this.index?.storeys.find((x) => x.id === id);
      const ids = n >= 0 ? t.subtreeIds(n) : [id];
      this.leavePlan(ids);
      this.vis.isolate(ids, s?.name || `#${id}`);
    }
    this.visChanged();
  }

  /**
   * 층 평면을 보던 중 그 층에 하나도 없는 요소들(ids)만 보게 되면 층 평면을 끈다(23차). 전에는 자른 높이가 그대로 남아
   * 1층 평면에서 2층 「이 층만 보기」를 누르면 2층이 모두 잘려 빈 화면이었다. 그 층의 요소가 들었으면 평면 안에서 추려 보는 것이라 그대로 둔다
   */
  private leavePlan(ids: Iterable<ExpressId>): void {
    const t = this.tree;
    if (!t || this.planned === null) return;
    const n = t.nodeOf(this.planned);
    const own = new Set(n >= 0 ? t.subtreeIds(n) : [this.planned]);
    for (const id of ids) if (own.has(id)) return;
    this.clearSection();
  }

  /**
   * 층 평면 보기: 그 층만 보이고 바닥 + 1.2 m 위를 잘라 위에서 평행 투영으로 본다(null = 끄기).
   * 11차: 자를 수 없으면 「평면」을 누르지 않고 까닭을 알린다 — 3D 보기가 없거나(WebGL2로 시작하지 못함) 층 바닥 높이를 모를 때.
   * 3D 보기가 아직 서는 중이면 누르고 선 뒤에 자른다(서지 못하면 걷고 알림). 첫 형상 묶음(새 장면 — 코어가 단면을 걷음) 뒤에도 다시 자른다(flush)
   */
  planStorey(id: ExpressId | null): void {
    const d = this.index;
    const t = this.tree;
    const v = this.viewer;
    if (!d || !t) return;
    if (id !== this.planned) this.dropRoute();
    if (id === null) {
      this.planned = null;
      v?.setSections(null);
      v?.setProjection('perspective');
      this.vis.showAll();
      this.storeyOnly = null;
      this.visChanged();
      return;
    }
    const s = d.storeys.find((x) => x.id === id);
    if (!s) return;
    if (!v && !this.viewerStart) return void this.notify('warn', PLAN_NO_VIEWER);
    if (!Number.isFinite(planCutZ(s, d.shift))) return void this.notify('warn', '이 층의 바닥 높이를 알 수 없어 층 평면으로 자를 수 없습니다.');
    this.planned = id;
    this.storeyOnly = id;
    const n = t.nodeOf(id);
    const ids = n >= 0 ? t.subtreeIds(n) : [id];
    this.vis.isolate(ids, s.name || `#${id}`);
    this.visChanged();
    this.cutter?.plan();
  }

  /** 누른 층 평면의 자를 평면(층 바닥 + 1.2 m)과 화면에 맞출 보이는 그물(sectiontool.ts plan이 3D 보기에 건다) */
  private planView(): { cut: PlaneSpec; ids: string[] } | null {
    const d = this.index;
    const s = d?.storeys.find((x) => x.id === this.planned);
    if (!s || !this.tree) return null;
    const n = this.tree.nodeOf(s.id);
    const ids = (n >= 0 ? this.tree.subtreeIds(n) : [s.id]).filter((id) => this.vis.visible(id));
    const m = this.meshesFor(ids);
    return { cut: planPlane(planCutZ(s, d!.shift)), ids: m.length ? m : this.gridsFor(ids) };
  }

  private renderDiagnostics(): void {
    const d = this.index;
    if (!d) return;
    const list: Diagnostic[] = [...d.diagnostics];
    const b = this.builder;
    if (b?.failed.length) list.push({ code: 'geometryFailed', level: 'warn', count: b.failed.length });
    if (b) {
      const byCode = new Map<string, number>();
      for (const w of b.warnings) byCode.set(w.code, (byCode.get(w.code) ?? 0) + 1);
      for (const [code, count] of byCode) list.push({ code: 'geometryWarning', level: 'info', count, detail: code });
    }
    this.rightBody.diag.replaceChildren(
      diagnosticsView(list, {
        canSelect: (code) => code === 'geometryFailed',
        selectFor: (code) => {
          if (code === 'geometryFailed' && this.builder) this.select([...this.builder.failed], false);
        },
      }),
    );
  }

  private renderProps(): void {
    const box = this.rightBody.props;
    const id = this.primary;
    if (!this.index) return;
    const token = ++this.propsToken;
    // 같은 요소를 다시 읽는 동안(고친 뒤·되돌리기)은 앞 표를 그대로 둔다(24차 — 전에는 고칠 때마다 비웠다 채워 굴림이 맨 위로 튀었다)
    const same = id === this.propsOf;
    // 관계에서 다른 요소로 옮겨 가면(37차) 초점을 새 표의 같은 자리에 둔다 — 칸을 비우면 초점이 문서로 빠진다
    const inside = !same && box.contains(document.activeElement);
    this.propsOf = id;
    if (id === null) {
      if (this.overlay?.show(box)) return;
      box.replaceChildren(h('p', { class: 'empty' }, '3D 보기나 트리에서 요소를 고르면 속성이 보입니다.'));
      return;
    }
    if (!same) box.replaceChildren(h('p', { class: 'note' }, '속성을 불러오는 중…'));
    const targets = (): number[] => {
      const own = [...this.selected].filter((x) => !(this.tree && this.tree.flagsOf(x) & TREE_SPATIAL) || x === id);
      return own.length ? own : [id];
    };
    this.client.element(id).then(
      async (info: ElementInfo) => {
        // 관계 칸과 형상 수량 칸은 3D 뷰어 조각에 든다. 받지 못했으면(따로 알렸다) 그 칸만 뺀다
        const kit = info.relations || this.kitted ? await loadViewerCore().catch(() => null) : null;
        if (token !== this.propsToken) return;
        const view = propsView(
          info,
          {
            edit: (cmd) => this.edit(cmd),
            copy: (text, what) => this.copy(text, what),
            targets,
            reach: () => withSameType(this.index?.types ?? [], targets()),
          },
          this.selected.size,
          kit && info.relations && kit.relationsView(info.relations, { select: (ids) => this.select(ids), selectGroup: (g) => void this.selectGroup(g, id) }),
        );
        // 조각을 아직 받는 중이면 속성부터 보이고 형상 수량은 받은 뒤 끼운다
        const shape = (k: Awaited<ReturnType<typeof loadViewerCore>>): void => {
          this.kitted = true;
          if (token !== this.propsToken) return;
          const all = [...this.selected];
          const solid = all.filter((x) => !(this.tree && this.tree.flagsOf(x) & TREE_SPATIAL));
          const el = k.shapeView(all.length > 1 ? (solid.length ? solid : all) : [id], { measure: (ids, watch) => this.client.measure(ids, watch), overlap: (ids, watch) => this.client.overlap(ids, watch), stopped: () => token !== this.propsToken, doc: this.index! });
          (view.querySelector('.relations') ?? view.lastElementChild)!.before(el);
        };
        if (kit) shape(kit);
        else void loadViewerCore().then(shape, () => undefined);
        this.markIssues = () => this.issuePanel?.mark(info.guid, view);
        this.markIssues();
        replaceProps(box, view);
        if (inside) (box.querySelector<HTMLElement>('.relations summary') ?? box.querySelector('button'))?.focus({ preventScroll: true });
      },
      (e: unknown) => {
        if (token !== this.propsToken) return;
        const p = h('p', { class: 'empty' });
        box.replaceChildren(p);
        this.sayWith(p, () => propsErrorText(e));
      },
    );
  }

  private copy(text: string, what: string): void {
    this.writeClipboard(text, `${what}를 복사했습니다.`);
  }

  private writeClipboard(text: string, doneText: string): void {
    const done = (): void => void this.notify('info', doneText, undefined, 2500);
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => this.notify('error', '클립보드에 복사하지 못했습니다.'));
    else this.notify('error', '클립보드에 복사하지 못했습니다.');
  }

  /** 주소로 연 문서를 이 앱으로 바로 여는 공유 링크(지금 쪽 주소 + ?open=<받은 주소>)를 복사한다 */
  copyLink(): void {
    if (this.sourceUrl) this.writeClipboard(openUrlLink(location.href, this.sourceUrl), '링크를 복사했습니다.');
  }

  // ───────────────────────── 편집·저장 ─────────────────────────

  async edit(cmd: EditCommand): Promise<void> {
    try {
      const s = await this.client.edit(cmd);
      this.afterChange(s);
      this.saySkipped(s);
    } catch (e) {
      this.notify('error', () => editErrorText(e));
      throw e;
    }
  }

  async undo(): Promise<void> {
    if (!this.index || !this.undoLabel) return;
    try {
      this.afterChange(await this.client.undo());
    } catch {
      this.notify('error', '되돌리지 못했습니다.');
    }
  }

  async redo(): Promise<void> {
    if (!this.index || !this.redoLabel) return;
    try {
      this.afterChange(await this.client.redo());
    } catch {
      this.notify('error', '다시 하지 못했습니다.');
    }
  }

  /** 함께 고른 요소 가운데 고치지 않은 것이 있으면 그 수와 까닭을 알린다(36차 — 전에는 하나라도 섞이면 고치기 전체를 거절했다). 단추로 그 요소만 고른다 */
  private saySkipped(s: ChangeSummary): void {
    if (!s.skipped?.length) return;
    const ids = [...new Set(s.skipped.flatMap((x) => x.ids))];
    this.notify('warn', () => skippedText(s), { label: '고치지 않은 요소 고르기', run: () => this.select(ids, false) }, 15000);
  }

  private afterChange(s: ChangeSummary): void {
    this.setDirty(s.dirty);
    this.undoLabel = s.undo;
    this.redoLabel = s.redo;
    this.updateEditButtons();
    // 바뀐 이름은 워커가 한 번에 준다(25차 — 전에는 요소마다 물어 앞 200개까지만 새 이름이었다)
    if (s.names && this.tree) {
      this.tree.rename(s.names);
      for (const [id, name] of s.names) this.renameStorey(id, name);
      this.treeView?.redrawAll();
      this.search?.redraw();
    }
    if (this.primary !== null) this.renderProps();
    void this.recolor();
    this.comparePanel?.changed();
    this.idsPanel?.changed();
    this.clashPanel?.changed();
  }

  /** 층의 이름이 바뀌었으면 층 탭·상태 막대의 격리 글·검색의 층 고르기도 새 이름으로(24차 — 전에는 다시 열 때까지 앞 이름이었다. 층 평면 DXF의 이름도 이 값) */
  private renameStorey(id: ExpressId, name: string): void {
    const s = this.index?.storeys.find((x) => x.id === id);
    if (!s || s.name === name) return;
    s.name = name;
    this.search?.renameStorey(id, name);
    keepFocus(this.leftBody.storeys, () => this.renderLeftTab('storeys'));
    if (this.storeyOnly !== id) return;
    this.vis.isolateLabel = name || `#${id}`;
    this.renderIsolated();
  }

  /**
   * 고친 내용이 있는지를 정한다. 있는 동안만 beforeunload를 들어 탭을 닫거나 새로 고칠 때 브라우저가 묻게 한다(25차 — 전에는 묻지 않고 고침을 버렸다).
   * 늘 들어 두지 않는다: MDN 「beforeunload」는 저장하지 않은 것이 있을 때만 듣고 필요 없으면 떼라고 하고, web.dev 「Back/forward cache」는 이 듣기가
   * 전에는 뒤로 가기 캐시를 막았다며 같은 꼴을 권한다
   */
  private setDirty(on: boolean): void {
    this.dirty = on;
    this.holdLeaving();
  }

  /** 저장하지 않은 편집이나 이슈가 있는지 */
  private get unsaved(): boolean {
    return this.dirty || this.issuesDirty;
  }

  private holdLeaving(): void {
    if (this.unsaved) window.addEventListener('beforeunload', askBeforeLeaving);
    else window.removeEventListener('beforeunload', askBeforeLeaving);
  }

  private updateEditButtons(): void {
    const has = !!this.index;
    const { undo, redo } = this.btn;
    const focused = document.activeElement;
    undo.disabled = !has || !this.undoLabel;
    redo.disabled = !has || !this.redoLabel;
    // 누른 단추가 꺼지면 초점이 문서로 빠지므로 짝 단추로 옮긴다(26차 — 더 되돌릴 것이 없으면 「다시 하기」로, 그 반대도)
    if (focused === undo && undo.disabled) redo.focus({ preventScroll: true });
    else if (focused === redo && redo.disabled) undo.focus({ preventScroll: true });
    // 명령 이름(워커 src/ifc/write labelOf — 속성·분류 값은 갇혀 있다)을 먼저 옮긴 뒤 틀에 넣는다(editErrorText와 같은 까닭)
    this.btn.undo.title = this.undoLabel ? uiText(`되돌리기: ${uiText(this.undoLabel)}`) : uiText('되돌리기 (Ctrl+Z)');
    this.btn.redo.title = this.redoLabel ? uiText(`다시 하기: ${uiText(this.redoLabel)}`) : uiText('다시 하기 (Ctrl+Shift+Z)');
    this.status.dirty.hidden = !this.dirty;
    this.docNameEl.classList.toggle('dirty', this.dirty);
  }

  async save(): Promise<void> {
    const name = this.docName;
    if (!this.index || !name || this.busy) return;
    const zip = /\.ifczip$/i.test(name);
    const b = this.builder;
    this.status.progress.hidden = false;
    this.status.geom.textContent = STAGE_TEXT.save;
    try {
      const { file, report, rev, edited } = await this.client.save({ zip, touchHeader: true }, (stage, f) => this.progress(stage, f));
      const out = await saveBlob(file, name, this.saveHandle, zip);
      if (out.via === 'cancelled') return;
      trackExport('ifc');
      // 저장하는 사이 문서를 닫거나 다른 파일을 열었으면 그 문서의 상태는 건드리지 않는다
      if (b === this.builder) {
        this.saveHandle = out.handle ?? this.saveHandle;
        void this.keepSaved(file, out, edited);
        // 고친 내용이 남았는지는 워커의 편집 기록이 정한다(24차): 파일을 만들고 디스크에 쓰는 사이 더 고쳤으면 고친 채로 남는다. 워커가 멈췄으면 남은 편집도 없다
        const dirty = await this.client.markSaved(rev).catch(() => false);
        if (b === this.builder) {
          this.setDirty(dirty);
          this.updateEditButtons();
        }
      }
      saveReportDialog(out.name, report, out);
    } catch (e) {
      this.notify('error', () => saveErrorText(e));
    } finally {
      this.saveDone();
    }
  }

  /**
   * 저장한 파일을 이 문서의 원본으로 삼는다(23차). 전에는 처음 연 파일을 그대로 쥐어, 고쳐 저장한 뒤의 「공유용 HTML로 저장」이 고치기 전 파일을 넣고
   * 워커가 멈춘 뒤의 「다시 열기」와 시작 화면 「최근 문서」도 고치기 전 것을 열었다. 쥐는 크기는 여는 때와 같다 — 메모리의 Blob은 SHARE_LIMIT까지,
   * 더 크면 저장한 디스크 파일(고르기 창으로 저장한 때만). 최근 문서는 여는 때처럼 주소로 연 문서는 넣지 않고, 앞 사본은 그대로 둔다(이름·크기로 나뉜다)
   */
  private async keepSaved(file: Blob, out: SaveOutcome, edited: boolean): Promise<void> {
    const b = this.builder;
    const name = /\.ifc(zip)?$/i.test(out.name) ? out.name : this.docName!;
    if (edited) {
      this.sourceStale = true;
      if (!this.sourceUrl) void rememberFile(file, name).then((ok) => ok && void this.refreshRecent());
    }
    const kept = file.size <= SHARE_LIMIT ? file : await out.handle?.getFile?.().catch(() => undefined);
    // 고치지 않고 저장했으면 연 파일과 바이트가 같다 — 새로 쥐지 못해도 그것을 그대로 쓴다
    if (b === this.builder && (kept || edited)) this.docFile = kept ?? null;
  }

  /** 저장 진행을 걷고 상태 막대를 형상 글로 되돌린다 */
  private saveDone(): void {
    this.status.progress.hidden = true;
    this.status.cancel.hidden = true;
    if (this.result) this.status.geom.textContent = this.result.failed ? `형상 ${fmtCount(this.result.products)}개 · 실패 ${fmtCount(this.result.failed)}개` : `형상 ${fmtCount(this.result.products)}개`;
  }

  /**
   * 공유용 HTML로 저장(opencad-site-kit/share-html): 받는 사람이 아무 브라우저에서 이 앱으로 모형을 보는 HTML 한 파일.
   * 편집하지 않은 문서는 연 원본(고쳐 저장했으면 저장한 파일 — keepSaved) 바이트를 그대로, 편집한 문서는 「저장」이 만드는 바이트(원본이 .ifczip이면 .ifczip, 머리 시각 갱신)를 품는다.
   * 이름은 원본 이름 그대로(<이름>.html), 언어는 지금 화면 언어. 공유 모듈은 이때 나눠 받는다.
   * 방문 통계: 저장을 마치면(고르기 창 취소가 아니면) 내보내기 html로 센다(export_complete — 파일 이름·내용은 보내지 않음).
   */
  async saveShareHtml(): Promise<void> {
    const name = this.docName;
    if (!name) return;
    const model = this.model;
    const edited = this.dirty;
    try {
      const share = await import('opencad-site-kit/share-html');
      let file: Blob;
      if (edited) {
        this.status.progress.hidden = false;
        this.status.geom.textContent = STAGE_TEXT.save;
        try {
          file = (await this.client.save({ zip: /\.ifczip$/i.test(name), touchHeader: true }, (stage, f) => this.progress(stage, f))).file;
        } finally {
          this.saveDone();
        }
      } else if (this.docFile) file = this.docFile;
      else throw new share.ShareHtmlError('too-large');
      if (file.size > share.SHARE_HTML_MAX_BYTES) throw new share.ShareHtmlError('too-large');
      // 원본 Blob은 여기서 읽는다(Blob.arrayBuffer가 없는 옛 브라우저도). 빈 파일·크기는 shareHtml이 다시 본다
      const html = await share.shareHtml({ app: 'ifc', name, data: new Uint8Array(await readBytes(file)), lang: screenLanguage() as ShareLanguage });
      if (model !== this.model) return;
      const out = await saveBlob(html, share.shareHtmlName(name));
      if (out.via === 'cancelled') return;
      trackExport('html');
      this.notify('info', '공유용 HTML로 저장했습니다. 받는 사람이 원본 파일도 꺼낼 수 있습니다.');
    } catch (e) {
      if (model !== this.model) return;
      const code = (e as { name?: string; code?: string } | null)?.name === 'ShareHtmlError' ? (e as { code: string }).code : '';
      if (code === 'empty') this.notify('error', '빈 파일은 공유용 HTML로 만들 수 없습니다.');
      else if (code === 'too-large') this.notify('error', SHARE_TOO_LARGE);
      else this.notify('error', () => saveErrorText(e));
    }
  }

  // ───────────────────────── 도구 ─────────────────────────

  private wireToolbar(): void {
    const b = this.btn;
    b.open.addEventListener('click', () => this.chooseFile());
    b.fit.addEventListener('click', () => this.fitAll());
    b.views.addEventListener('click', () =>
      openMenu(
        b.views,
        VIEWS.map(([name, label, key]) => ({ label, key, run: () => this.standardView(name) })),
        '표준 뷰',
      ),
    );
    b.section.addEventListener('click', () => openMenu(b.section, this.sectionItems(), '단면'));
    b.measure.addEventListener('click', () =>
      openMenu(
        b.measure,
        [
          ...MEASURES.map(([kind, label, key]): MenuItem => ({ label, key, checked: this.measureKind === kind, run: () => this.setMeasure(kind) })),
          'sep',
          { label: '측정 끝내기', key: 'Esc', run: () => this.setMeasure(null), disabled: !this.measureKind },
        ],
        '측정',
      ),
    );
    b.xray.addEventListener('click', () => this.setXray());
    b.color.addEventListener('click', () => this.index && colorByDialog((p, watch) => this.colorBy(p, watch)));
    b.schedule.addEventListener('click', () => void this.openSchedule());
    b.undo.addEventListener('click', () => void this.undo());
    b.redo.addEventListener('click', () => void this.redo());
    b.save.addEventListener('click', () => void this.save());
    b.left.addEventListener('click', () => this.togglePanel('left'));
    b.right.addEventListener('click', () => this.togglePanel('right'));
    b.theme.addEventListener('click', () => this.toggleTheme());
    b.more.addEventListener('click', () => {
      const noCut = [null, 'plan'].includes(sectionKind(this.viewer?.sections ?? []));
      openMenu(
        b.more,
        [
          { label: '파일 열기', key: 'Ctrl+O', run: () => this.chooseFile() },
          // 형상을 다 만든 뒤에(단면의 범위와 자리를 첫 모형과 견준다)
          { label: '다른 IFC 겹쳐 보기', title: OVERLAY_HINT, run: () => this.chooseOver(), disabled: !this.index || !!this.client.openReq },
          { label: '저장', key: 'Ctrl+S', run: () => void this.save(), disabled: !this.index },
          ...(this.overlay?.merging().length ? [{ label: '겹친 파일과 합쳐 IFC로 저장', run: () => void this.saveMerged() }] : []),
          { label: '화면 그림 저장(PNG)', run: () => void this.saveImage(), disabled: !this.viewer },
          ...(this.docName ? [{ label: '공유용 HTML로 저장', title: SHARE_HINT, run: () => void this.saveShareHtml() }] : []),
          { label: '3D 모델로 저장(GLB·STL)', run: () => void this.saveModel(), disabled: !this.viewer },
          // DXF는 층 평면 보기가 켜졌을 때만(17차). PDF는 켜지 않아도 층을 골라 만든다(76차)
          { label: '층 평면 DXF로 저장', title: PLAN_DXF_HINT, run: () => void this.savePlanDxf(), disabled: this.planned === null },
          { label: '층 평면 PDF로 저장', title: SHEET_HINT, run: () => void this.savePlanDxf(true), disabled: !this.index?.storeys.some((s) => Number.isFinite(s.elevation)) },
          // 축 단면·섹션 박스가 켜졌을 때만(18차)
          { label: '단면 DXF로 저장', title: SECTION_DXF_HINT, run: () => void this.saveSectionDxf(), disabled: noCut },
          { label: '단면 PDF로 저장', title: SHEET_HINT, run: () => void this.saveSectionDxf(undefined, true), disabled: noCut },
          { label: '입면도 저장(PDF·DXF)', title: SIDES_HINT, run: () => void this.saveSides(), disabled: !this.index },
          { label: '창호표 DXF로 저장', title: JOINERY_HINT, run: () => void this.saveJoinery(false), disabled: !this.index },
          { label: '창호표 PDF로 저장', title: JOINERY_HINT, run: () => void this.saveJoinery(true), disabled: !this.index },
          { label: '전개도 저장(PDF·DXF·CSV)', title: INTERIORS_HINT, run: () => void this.saveBoard('interiors'), disabled: !this.index },
          { label: '구멍 도면 저장(PDF·DXF·CSV)', title: HOLES_HINT, run: () => void this.saveBoard('holes'), disabled: !this.index },
          { label: '계단 상세도 저장(PDF·DXF·CSV)', title: STAIRS_HINT, run: () => void this.saveBoard('stairs'), disabled: !this.index },
          { label: '방 마감표 저장(PDF·DXF·CSV)', title: ROOMS_HINT, run: () => void this.saveBoard('rooms'), disabled: !this.index },
          { label: '벽 종류표 저장(PDF·DXF·CSV)', title: WALLS_HINT, run: () => void this.saveBoard('walls'), disabled: !this.index },
          { label: '기둥·보 일람표 저장(PDF·DXF·CSV)', title: FRAMES_HINT, run: () => void this.saveBoard('frames'), disabled: !this.index },
          { label: '바닥·지붕·천장 종류표 저장(PDF·DXF·CSV)', title: DECKS_HINT, run: () => void this.saveBoard('decks'), disabled: !this.index },
          { label: '넓이 표 저장(PDF·DXF·CSV)', title: AREAS_HINT, run: () => void this.saveBoard('areas'), disabled: !this.index },
          { label: '물량 내역서 저장(PDF·DXF·CSV)', title: BILL_HINT, run: () => void this.saveBoard('bill'), disabled: !this.index },
          { label: '설비 물량표 저장(PDF·DXF·CSV)', title: SERVICES_HINT, run: () => void this.saveBoard('services'), disabled: !this.index },
          { label: '나가는 길 점검(PDF·DXF·CSV)', title: WALKS_HINT, run: () => void this.saveBoard('walks'), disabled: !this.index },
          { label: '설계 점검표 저장(PDF·DXF·CSV)', title: CHECKS_HINT, run: () => void this.saveBoard('checks'), disabled: !this.index },
          { label: '도면 묶음 저장(PDF·DXF)', title: SET_HINT, run: () => void this.savePlanDxf('set'), disabled: !this.index },
          { label: 'DXF에 켜 나눠 그리기', title: LAYERS_HINT, toggle: () => this.dxfLayers, run: () => (this.dxfLayers = !this.dxfLayers) },
          { label: 'DXF에 치수 넣기', title: DIMS_HINT, toggle: () => this.dxfDims, run: () => (this.dxfDims = !this.dxfDims) },
          { label: 'DXF에 방 안 치수 넣기', title: INSIDE_HINT, toggle: () => this.dxfInside, run: () => (this.dxfInside = !this.dxfInside) },
          { label: 'DXF에 천장 설비 그리기', title: CEILING_HINT, toggle: () => this.dxfCeiling, run: () => ((this.dxfCeiling = !this.dxfCeiling), (this.dxfTags &&= this.dxfCeiling)) },
          { label: 'DXF에 덕트·배관 크기와 높이 넣기', title: TAGS_HINT, toggle: () => this.dxfTags, run: () => ((this.dxfTags = !this.dxfTags), (this.dxfCeiling ||= this.dxfTags)) },
          { label: 'DXF에 창호 번호 넣기', title: MARKS_HINT, toggle: () => this.dxfMarks, run: () => (this.dxfMarks = !this.dxfMarks) },
          { label: 'DXF에 벽 번호 넣기', title: WALL_MARKS_HINT, toggle: () => this.dxfWalls, run: () => (this.dxfWalls = !this.dxfWalls) },
          { label: 'DXF에 기둥·보 번호 넣기', title: FRAME_MARKS_HINT, toggle: () => this.dxfFrames, run: () => (this.dxfFrames = !this.dxfFrames) },
          { label: 'DXF에 바닥·지붕·천장 번호 넣기', title: DECK_MARKS_HINT, toggle: () => this.dxfDecks, run: () => (this.dxfDecks = !this.dxfDecks) },
          { label: 'DXF에 계단 번호 넣기', title: STAIR_MARKS_HINT, toggle: () => this.dxfStairs, run: () => (this.dxfStairs = !this.dxfStairs) },
          { label: 'DXF에 전개도 표시 넣기', title: INTERIOR_MARKS_HINT, toggle: () => this.dxfInteriors, run: () => (this.dxfInteriors = !this.dxfInteriors) },
          { label: 'DXF에 나가는 길 넣기', title: WAYS_HINT, toggle: () => this.dxfWays, run: () => (this.dxfWays = !this.dxfWays) },
          // 주소로 연 문서만(끌어 놓기·파일 고르기로 연 문서는 주소가 없다)
          ...(this.sourceUrl ? [{ label: '링크 복사', run: () => this.copyLink() }] : []),
          'sep',
          { label: '단축키', run: () => this.showKeys() },
          { label: '문서 닫기', run: () => this.closeToStart() },
          ...(isFramed() ? [] : ['sep' as const, { label: '방문 통계 설정', run: showAnalyticsSettings }]),
        ],
        '문서 메뉴',
      );
    });
  }

  /**
   * 단면 메뉴. 체크는 켜진 단면의 종류로 단다(10차 — section.ts sectionKind: 코어 section.axis는 섹션 박스의 첫 평면을 축 단면 x로,
   * 층 평면을 z로 알려 「단면 X」·「단면 Z」에 체크가 붙었다). 층 평면 보기는 어느 항목도 아니다(층 목록 「평면」이 눌림)
   */
  private sectionItems(): (MenuItem | 'sep')[] {
    const all = this.viewer?.sections ?? [];
    const kind = sectionKind(all);
    return [
      { label: '단면 X', checked: kind === 'x', run: () => this.sectionAxis('x') },
      { label: '단면 Y', checked: kind === 'y', run: () => this.sectionAxis('y') },
      { label: '단면 Z(수평)', checked: kind === 'z', run: () => this.sectionAxis('z') },
      { label: '고른 면에 나란한 단면', title: '3D 보기에서 누른 면과 나란하게 자릅니다. 기운 지붕면도 됩니다', checked: kind === 'face', run: () => this.cutWith((c) => c.face()), disabled: !this.pressed },
      { label: '섹션 박스(고른 것 둘레)', checked: kind === 'box', run: () => this.sectionBox() },
      'sep',
      { label: '단면 끄기', run: () => this.clearSection(), disabled: !all.length },
    ];
  }

  /**
   * 3D 보기가 없고 서는 중도 아니면(WebGL2로 시작하지 못함·3D 보기 없이 연 앱) 전체 보기·표준 뷰·단면·측정을 쓸 수 없다고 알리고 true.
   * 12차: 전에는 단면 메뉴가 아무 알림 없이 돌아오고, 측정은 단추가 눌리고 상태 막대 안내가 떴지만 잴 수 없었다(13차: 전체 보기·표준 뷰도)
   */
  private toolsWithoutViewer(): boolean {
    if (this.viewer || this.viewerStart) return false;
    this.notify('warn', TOOLS_NO_VIEWER);
    return true;
  }

  /** 전체 보기(단추·F). 3D 보기가 없으면 까닭을 알린다(13차 — 전에는 아무 일 없이 돌아왔다) */
  private fitAll(): void {
    if (this.viewer) void this.viewer.fit();
    else this.toolsWithoutViewer();
  }

  /** 표준 뷰 메뉴 항목. 3D 보기가 없으면 까닭을 알린다(13차 — 전에는 메뉴만 닫혔다) */
  private standardView(name: ViewName): void {
    if (this.viewer) void this.viewer.setView(name);
    else this.toolsWithoutViewer();
  }

  /** 단면 도구에 시킨다. 3D 보기가 없으면 까닭을 알리고, 층 평면을 보던 중이면 끈다 */
  private cutWith(run: (c: SectionTool) => void): void {
    if (!this.cutter) return void this.toolsWithoutViewer();
    if (this.planned !== null) this.planStorey(null);
    run(this.cutter);
  }

  private sectionAxis(axis: 'x' | 'y' | 'z'): void {
    this.cutWith((c) => c.axis(axis));
  }

  private onSection(s: SectionState | null, all: readonly SectionState[] = []): void {
    this.cutter?.sync(s, all);
    // 잘려 나간 축선의 이름은 걷는다(37차)
    this.gridLayer?.place();
    // 잰 면의 넓이는 자르고 남은 부분이라 자르는 자리를 따라간다(28차)
    this.mtool?.recut();
    // 단면(축 단면·섹션 박스·층 평면)이 켜진 동안 단면 단추를 눌린 모양으로(측정 단추와 같게 — 10차)
    this.btn.section.classList.toggle('on', all.length > 0);
  }

  /** 섹션 박스: 고른 것(없으면 보이는 것 전체) 둘레 상자 밖을 잘라 낸다(9차 — 상자의 방향·손잡이·단면 막대는 sectiontool.ts) */
  sectionBox(): void {
    this.cutWith((c) => {
      if (this.builder) c.wrap();
    });
  }

  /** 고른 것(없으면 보이는 것 전체)의 둘레. 겹친 파일에서 고른 것이 있으면 그 둘레, 고른 것이 없으면 보이는 겹친 파일까지 감싼다(42차) */
  private around(): Around | null {
    const b = this.builder;
    if (!b) return null;
    const over = this.overlay?.pickedBox();
    const all = !this.selected.size && !over;
    const ids = over ? [] : all ? [...b.products.keys()].filter((id) => this.vis.visible(id)) : this.expandSelection();
    const own = ids.length ? b.bounds(ids) : null;
    const box = over ?? (all && this.overlay ? this.overlay.bounds(own, true) : own);
    if (!box) return null;
    return { box, picked: !all, ids: [...this.meshesFor(ids), ...(over ? this.overlay!.highlighted() : all ? (this.overlay?.seen() ?? []) : [])] };
  }

  clearSection(): void {
    this.cutter?.off();
    if (this.planned !== null) {
      this.planned = null;
      this.onMeasure(this.measured);
      this.viewer?.setProjection('perspective');
      // 층 목록 「평면」 눌림도 걷는다(10차 — 단면 메뉴 「단면 끄기」로 끈 뒤에도 눌려 보였다. 층 격리는 그대로라 「이 층만 보기」는 눌린 채).
      // 초점이 든 목록은 다시 그리지 않는다(visChanged와 같은 규칙)
      if (!this.leftBody.storeys.contains(document.activeElement)) this.renderLeftTab('storeys');
    }
  }

  /**
   * 측정 종류를 고른다(null이면 끝낸다). 거리·각도는 코어 측정 모드(점 붙잡기 — 각도는 찍은 점을 measure.ts가 가져간다), 면적은 고르기 알림으로 면을 잰다.
   * 종류를 바꾸면 그리던 측정은 지운다. 3D 보기가 서는 중이면 골라 두고 선 뒤 건다(서지 못하면 걷고 알림), 없으면 고르지 않고 알린다(12차)
   */
  setMeasure(kind: MeasureKind | null): void {
    if (kind && this.toolsWithoutViewer()) return;
    this.overlay?.halt();
    this.measureKind = kind;
    this.measured = null;
    this.btn.measure.classList.toggle('on', !!kind);
    const v = this.viewer;
    if (v) {
      const points = kind === 'distance' || kind === 'angle';
      if (points) v.setMeasureSnap({ midpoints: true, edges: true });
      v.setMeasureMode(points);
      v.clearMeasure();
    }
    this.mtool?.setKind(kind);
    this.measureStatus(null);
  }

  /** 같은 종류면 끝내고 아니면 그 종류로(단축키 M·A·R) */
  private toggleMeasure(kind: MeasureKind): void {
    this.setMeasure(this.measureKind === kind ? null : kind);
  }

  /** 측정 상태 막대 글(한국어 원문 — null이면 지금 종류의 첫 안내) */
  private measureStatus(text: string | null): void {
    const kind = this.measureKind;
    this.status.measure.hidden = !kind;
    if (kind) this.say(this.status.measure, text ?? MEASURES.find((m) => m[0] === kind)![3]);
  }

  /** 섹션 박스 크기 글(한국어 원문 — null이면 감춘다) */
  private boxStatus(text: string | null): void {
    this.status.box.hidden = !text;
    this.say(this.status.box, text ?? '');
  }

  /** 찍은 점의 지도 좌표 글(한국어 원문 — null이면 감춘다) */
  private mapStatus(text: string | null): void {
    this.status.map.hidden = !text;
    this.say(this.status.map, text ?? '');
  }

  private onMeasure(m: MeasureResult | null): void {
    this.measured = m;
    this.mtool?.tellPoint();
    if (this.measureKind !== 'distance') return;
    this.status.measure.hidden = false;
    this.say(this.status.measure, (m && this.mtool?.distanceLines(m)[0]) || '두 점을 누르세요');
  }

  private async colorBy(path: PropPath, watch?: Watch): Promise<void> {
    this.paint(path, colorGroups(await this.client.colorBy(path, watch)));
  }

  /** 고친 뒤 켜 둔 색칠을 새 값으로 다시(24차 — 전에는 색칠을 다시 고를 때까지 범례와 색이 앞 값이었다). 남은 값의 색은 그대로 */
  private async recolor(): Promise<void> {
    const path = this.colored?.path;
    if (!path) return;
    const r = await this.client.colorBy(path).catch(() => null);
    // 그 사이 색칠을 끄거나 다른 기준으로 바꿨으면(문서를 닫은 것 포함) 그대로 둔다
    if (r && this.colored?.path === path) this.paint(path, colorGroups(r, this.colored.groups));
  }

  /** path가 null이면 속성이 아니라 앞 판과 견준 색(39차 — 고쳐도 다시 칠하지 않는다). 범례는 비교 탭이 준다 */
  private paint(
    path: PropPath | null,
    groups: ColorGroup[],
    legend = legendView(path!, groups, {
      selectIds: (ids) => this.select(Array.from(ids), false),
      clear: () => this.clearColors(),
    }),
  ): void {
    this.setSpot(null);
    this.colored = { path, groups };
    this.vis.setColors(groups);
    this.applyLooks();
    const slot = this.legendSlot;
    const top = slot.querySelector('.legend-list')?.scrollTop ?? 0;
    keepFocus(slot, () => slot.replaceChildren(legend));
    slot.querySelector('.legend-list')!.scrollTop = top;
  }

  clearColors(): void {
    this.colored = null;
    this.vis.clearColors();
    this.applyLooks();
    this.legendSlot.replaceChildren();
  }

  /** 일람표 창은 쓸 때 나눠 받는다(39차 — 첫 묶음을 줄인다) */
  private async openSchedule(): Promise<void> {
    const d = this.index;
    if (!d) return;
    const part = await import('./schedule').catch(() => null);
    if (!part) return void this.notify('error', '일람표 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
    if (d !== this.index) return;
    part.scheduleDialog(
      {
        schedule: (spec, watch) => this.client.schedule(spec, watch),
        overlap: async (filter, watch, of) => this.client.overlap(of?.ids ?? (await this.client.search(filter)), watch, of),
        save: (blob, name) => void saveBlob(blob, name).then((out) => {
          if (out.via !== 'cancelled') trackExport('csv');
        }),
        docName: () => this.docName ?? 'model',
        index: () => d,
        selected: () => [...new Set(this.expandSelection())],
      },
      (tail, ext) => exportName(this.docName ?? 'model', tail, ext),
    );
  }

  /** 3D 보기의 그림(PNG — 화면에 보이는 격자 축 이름까지). maxSide를 주면 긴 변을 그 화소 안으로 줄인다 */
  private async viewImage(maxSide = Infinity): Promise<Blob> {
    const v = this.viewer!;
    const size = Number.isFinite(maxSide) ? v.snapshotSize({ scale: 1 }) : null;
    const scale = size ? maxSide / Math.max(size.width, size.height) : 1;
    const blob = await v.toBlob(scale < 1 ? { type: 'image/png', scale } : 'image/png');
    const own = (await this.gridLayer?.stamp(blob)) ?? blob;
    return this.overlay?.stamp(own) ?? own;
  }

  private async saveImage(): Promise<void> {
    const v = this.viewer;
    if (!v) return;
    try {
      const out = await saveBlob(await this.viewImage(), exportName(this.docName ?? 'model', '', 'png'));
      if (out.via !== 'cancelled') trackExport('png');
    } catch {
      this.notify('error', '그림을 저장하지 못했습니다.');
    }
  }

  /** 겹친 파일과 합쳐 IFC로 저장(58차). 내보내기라서 연 문서의 저장 안 한 편집은 그대로 남는다 */
  private async saveMerged(): Promise<void> {
    const [d, tree, b, name, files] = [this.index, this.tree, this.builder, this.docName, this.overlay?.merging() ?? []];
    if (!d || !tree || !b || !name || !files.length) return;
    const part = await import('./mergesave').catch(() => null);
    if (!part) return void this.notify('error', '합쳐 저장하는 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
    if (b !== this.builder) return;
    const zip = /\.ifczip$/i.test(name);
    const as = exportName(name, 'merged', zip ? 'ifczip' : 'ifc');
    part.mergeDialog({
      name,
      elements: tree.elementCount(),
      ask: (step) => this.client.query({ q: 'merge', step }),
      mapped: !!d.map,
      unit: d.lengthUnit,
      files,
      memo: this.overlay!.memo,
      zip,
      alive: () => b === this.builder,
      save: async (blob) => {
        const out = await saveBlob(blob, as, undefined, zip);
        if (out.via !== 'cancelled') trackExport('ifc');
        return out.via !== 'cancelled';
      },
      open: (blob) => void this.openFile(blob, as),
    });
  }

  /** 3D 모델로 저장(54차). 무엇을 담는지는 나눠 받는 창(modelsave.ts)에 적는다 */
  private async saveModel(): Promise<void> {
    const [d, tree, b] = [this.index, this.tree, this.builder];
    if (!d || !tree || !b) return;
    const part = await import('./modelsave').catch(() => null);
    if (!part) return void this.notify('error', '3D 모델 저장 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
    if (b !== this.builder) return;
    if (this.client.openReq) return void this.notify('warn', '형상을 다 만든 뒤에 3D 모델로 저장할 수 있습니다.');
    part.modelDialog({
      sources: [part.firstSource(this.docName ?? 'model', tree, b, this.vis, this.client), ...(this.overlay?.sheets() ?? [])],
      shift: d.shift,
      planes: this.viewer?.sections ?? [],
      alive: () => b === this.builder,
      save: async (blob, ext, cut) => {
        const out = await saveBlob(blob, exportName(this.docName ?? 'model', cut ? 'cut' : '', ext));
        // 방문 통계의 형식 목록에 GLB는 없다
        if (out.via !== 'cancelled' && ext === 'stl') trackExport('stl');
        return out.via !== 'cancelled';
      },
      select: (ids) => this.select(ids),
    });
  }

  /**
   * 층 평면 DXF로 저장(17차 — README 「아직 안 되는 것」 DXF 평면 출력): 층 평면 보기의 절단 높이(층 바닥 + 1.2 m)에서 보이는 요소
   * (그 층 격리 안 — 숨긴 것·숨긴 클래스(실·개구부)·X-ray로 옅게 그린 것 빼고)의 그물을 잘라 단면선(19차: 해치·아래로 보이는 모서리도)을 DXF로 저장한다.
   * 이름은 <원본 이름>-<층 이름>-plan.dxf(exportName).
   * 21차: 층 격리가 그대로면(고른 것·검색 결과만 보기로 바꾸지 않았으면) 그 격리로만 안 보이는 바로 위의 보·지붕도 파선으로 넣는다(dxf.ts storeyAbove)
   * 75차: pdf면 같은 도면을 용지와 축척을 고르는 창(sheetdlg.ts)에 넘긴다. 84차: 'set'이면 같은 창에서 표까지 골라 묶는다(drawset.ts)
   */
  async savePlanDxf(pdf: boolean | 'set' = false): Promise<void> {
    const d = this.index;
    const s = d?.storeys.find((x) => x.id === this.planned);
    const t = this.tree;
    if (!d || !t || !(s || pdf)) return;
    // 층 평면을 켜지 않았으면 층을 모두 골라 둔 창을 연다. 켜 둔 단면도 고를 수 있다
    if (!s) return this.saveCutDxf((dxf) => this.sectionJob(dxf, d, null), pdf, false);
    return this.saveCutDxf((dxf) => dxf.planJob(planCutZ(s, d.shift), s.name || `#${s.id}`, d.shift, d.lengthUnit.toMetre, this.storeyOnly === s.id ? dxf.storeyAbove(d, t, s.id) : undefined, this.planGrids(s), this.cutter?.turned), pdf, pdf !== 'set');
  }
  private sectionJob(dxf: typeof import('./dxf'), d: ModelIndexData, face: number | null): import('./dxf').DxfJob | null {
    return dxf.sectionJob(this.viewer?.sections ?? [], face, d.shift, d.lengthUnit.toMetre, this.gridLayer?.seen(this.vis), this.cutter?.turned);
  }

  /**
   * 단면 DXF로 저장(18차): 단면 메뉴의 축 단면(X·Y·Z)이면 그 평면에서, 섹션 박스면 고른 면(face — section.ts boxPlanes 차례)에서 상자 안만 보이는 요소를 자른다
   * (dxf.ts sectionJob — 도면 축·이름은 그쪽). 섹션 박스에서 면을 주지 않으면 문서 메뉴 단추 아래에 면 메뉴(dxf.ts BOX_FACES)를 연다. pdf는 savePlanDxf와 같다
   */
  async saveSectionDxf(face?: number, pdf = false): Promise<void> {
    const v = this.viewer;
    if (!v || !this.index) return;
    if (face === undefined && sectionKind(v.sections) === 'box') {
      const model = this.model;
      try {
        const dxf = await import('./dxf');
        if (model !== this.model) return;
        openMenu(this.btn.more, dxf.BOX_FACES.map(([i, label]) => ({ label, run: () => void this.saveSectionDxf(i, pdf) })), dxf.BOX_FACE_MENU);
      } catch (e) {
        if (model === this.model) this.notify('error', () => saveErrorText(e));
      }
      return;
    }
    return this.saveCutDxf((dxf, d) => this.sectionJob(dxf, d, face ?? null), pdf);
  }

  /**
   * 층 평면·단면 DXF 저장의 공통 길(17·18차): 자르기·DXF 쓰기와 알림 글(dxf.ts·plancut.ts)은 이때 나눠 받는다(첫 화면 JS 밖).
   * 자를 요소는 보이는 요소(숨긴 것·숨긴 클래스(실·개구부)·X-ray로 옅게 그린 것 빼고), 도면층은 IFC 클래스, 좌표는 모형 좌표(shift를 되돌림)·모형 길이 단위.
   * 형상을 만드는 중이면 다 만든 뒤에 하라고 알리고, 그릴 형상이 없으면 빈 파일을 만들지 않고 알린다. 방문 통계: 저장을 마치면 내보내기 dxf로 센다
   */
  private async saveCutDxf(job: (dxf: typeof import('./dxf'), d: ModelIndexData) => import('./dxf').DxfJob | null, pdf: boolean | 'set', sure = true): Promise<void> {
    const d = this.index;
    const t = this.tree;
    const b = this.builder;
    if (!d || !t || !b) return;
    const model = this.model;
    try {
      const [dxf, cuts, part] = await Promise.all([import('./dxf'), import('./cutjobs'), pdf ? import('./sheetdlg') : null]);
      if (model !== this.model) return;
      if (this.client.openReq) return void this.notify('warn', pdf ? '형상을 다 만든 뒤에 PDF로 저장할 수 있습니다.' : dxf.PLAN_DXF_LOADING);
      const j = job(dxf, d);
      if (this.dxfBusy || (sure && !j)) return;
      const over = cuts.filesOf(d, this.overlay?.drafts());
      const host = { index: d, tree: t, builder: b, vis: this.vis, client: this.client, over };
      if (part) {
        const narrow = !!this.vis.isolated && this.storeyOnly === null;
        const name = this.docName ?? 'model';
        const counted = new cuts.Counted(host);
        const [binder, desks] = pdf === 'set' ? await Promise.all([import('./drawset'), import('./setdesk')]) : [];
        if (b !== this.builder) return;
        const turn = this.cutter?.turned ?? 0;
        const view = { planned: this.planned, narrow, turn, grids: (s: ModelIndexData['storeys'][number]) => this.planGrids(s, !narrow) };
        const { picks: flat, lost } = cuts.sheetPicks(host, view, j, sure, counted);
        const [picks, sides] = binder?.withSides(flat, host, { turn, narrow, index: d }, counted) ?? [flat];
        const old = this.pastReader();
        const set = binder && new binder.DrawSet(host, counted, name, d.lengthUnit);
        const desk = set && (await desks!.deskFor({ host, counted, view, job: j, set, read: readBytes }));
        if (b !== this.builder) return;
        return part.sheetDialog({
          title: binder ? '도면 묶음 저장' : j && !j.symbols && sure ? '단면 PDF로 저장' : '층 평면 PDF로 저장',
          name,
          index: d,
          narrow,
          over,
          // 묶음에는 켜 둔 단면도 처음부터 골라 둔다
          picks: binder ? picks.map((p) => ({ ...p, on: true })) : picks,
          lost,
          sides,
          ...(binder ? { bound: { set: set!, desk, tables: binder.TABLES, nos: binder.numbersOf, bare: binder.DrawSet.bare } } : {}),
          past: {
            file: old.file,
            open: async (file, tell, stopped, picks) => {
              const rev = await old.read(host, file, tell, stopped);
              return rev && ('why' in rev ? rev : (await import('./revision')).pastSet(rev, host, view, picks));
            },
          },
          choice: binder ? this.setChoice : this.sheetChoice,
          alive: () => b === this.builder,
          save: async (blob, at, tail, n, choice) => {
            const form = choice.form ?? 'pdf';
            if ((await saveBlob(blob, exportName(name, tail, form))).via === 'cancelled') return false;
            if (binder) this.setChoice = choice;
            else this.sheetChoice = choice;
            trackExport(form);
            this.notify('info', form === 'csv' ? '바뀐 곳의 목록을 CSV로 저장했습니다.' : form === 'dxf' ? `배치 ${fmtCount(n)}개가 든 DXF를 저장했습니다(${at}).` : n > 1 ? `${fmtCount(n)}장짜리 PDF를 저장했습니다(${at}).` : `PDF를 저장했습니다(${at}).`);
            return true;
          },
          why: saveErrorText,
        });
      }
      if (!j) return;
      const out = await this.making(dxf.DXF_WORKING, cuts.jobDxf(host, j, this.dxfLayers, this.dxfDims, () => b !== this.builder || !!over?.gone, { ceiling: this.dxfCeiling, inside: this.dxfInside, tags: this.dxfTags, marks: this.dxfMarks, walls: this.dxfWalls, frames: this.dxfFrames, decks: this.dxfDecks, interiors: this.dxfInteriors, stairs: this.dxfStairs, ways: this.dxfWays }));
      // 문서를 닫기만 하면 model은 그대로라 장면으로 가린다
      if (b !== this.builder) return;
      if (over?.gone) return void this.notify('warn', dxf.OVER_GONE);
      if (!out) {
        this.notify('warn', j.empty);
        // 설비만 든 파일이면 켜지 않은 천장 설비뿐일 수 있다(78차)
        if (j.symbols && !this.dxfCeiling && (await cuts.servicesIn(host, j)) && b === this.builder) this.notify('info', dxf.CEILING_TIP);
        return;
      }
      const saved = await saveBlob(new Blob([out.text], { type: 'image/vnd.dxf' }), exportName(this.docName ?? 'model', j.tail, 'dxf'));
      if (saved.via === 'cancelled') return;
      trackExport('dxf');
      this.notify('info', j.saved(out.counts));
      if (out.counts.tight) this.notify('warn', dxf.tightText(out.counts.tight));
      if (out.counts.split !== undefined) this.notify(out.counts.whole ? 'warn' : 'info', dxf.layersText(out.counts));
      for (const [kind, text] of [...(out.counts.ceiling === undefined ? [] : dxf.ceilingText(out.counts.ceiling)), ...dxf.sizesText(out.counts, d.lengthUnit), ...dxf.overText(out.counts, over?.far ?? [])]) this.notify(kind, text);
    } catch (e) {
      if (model === this.model) this.notify('error', () => saveErrorText(e));
    }
  }

  /** 도면과 표에 구름을 두를 앞 판을 읽는 길(90차. 96차부터 저마다의 창에서도). 처음에는 「비교」 탭에서 견준 것이다 */
  private pastReader(): PastReader<CutHost> {
    return {
      file: this.comparePanel?.past ?? null,
      read: async (host, file, tell, stopped) => (await import('./revision')).readPast({ ...host, client: this.client }, !!this.vis.isolated && this.storeyOnly === null, { name: file.name, bytes: () => readBytes(file), client: this.opts.otherClient ?? (() => new ModelClient({ createModelWorker })) }, tell, stopped),
    };
  }

  /** DXF를 만드는 동안 다시 누르지 못하게 하고, 1초가 넘으면 만드는 중이라고 알린다 */
  private making<T>(text: string, run: Promise<T>): Promise<T> {
    this.dxfBusy = true;
    let hush: (() => void) | undefined;
    const wait = setTimeout(() => (hush = this.notify('info', text, undefined, 600_000)), 1000);
    return run.finally(() => {
      clearTimeout(wait);
      hush?.();
      this.dxfBusy = false;
    });
  }

  /** 창호표(80차): 파일의 모든 문과 창을 종류마다. DXF는 바로 저장하고, PDF는 용지와 축척을 고르는 창을 연다(나눠 받는 joinerydlg.ts) */
  async saveJoinery(pdf: boolean): Promise<void> {
    const [index, tree, builder] = [this.index, this.tree, this.builder];
    if (!index || !tree || !builder || this.dxfBusy) return;
    const alive = (): boolean => builder === this.builder;
    const { vis, client } = this;
    try {
      const part = await import('./joinerydlg');
      if (alive()) await part.saveJoinery({ index, tree, builder, vis, client, name: this.docName ?? 'model', drafts: this.overlay?.drafts(), alive, notify: (kind, text) => this.notify(kind, text), making: (text, run) => this.making(text, run), memo: this.joinery, past: this.pastReader() }, pdf);
    } catch (e) {
      if (alive()) this.notify('error', () => saveErrorText(e));
    }
  }

  /** 입면도(85차): 방향과 형식과 용지를 고르는 창을 연다(나눠 받는 elevationdlg.ts) */
  async saveSides(): Promise<void> {
    const [index, tree, builder] = [this.index, this.tree, this.builder];
    if (!index || !tree || !builder) return;
    const alive = (): boolean => builder === this.builder;
    const { vis, client } = this;
    try {
      const { saveSides } = await import('./elevationdlg');
      if (alive()) saveSides({ index, tree, builder, vis, client, name: this.docName ?? 'model', drafts: this.overlay?.drafts(), alive, notify: (kind, text) => this.notify(kind, text), memo: this.sides, past: this.pastReader(), turn: this.cutter?.turned ?? 0, narrow: !!vis.isolated && this.storeyOnly === null });
    } catch (e) {
      if (alive()) this.notify('error', () => saveErrorText(e));
    }
  }

  /** 방 마감표(82차)와 벽 종류표(83차)와 기둥 · 보 일람표(86차)와 바닥 · 지붕 · 천장 종류표(88차)와 전개도(89차)와 넓이의 표(91차)와 계단 상세도(92차)와 물량 내역서(93차)와 설비 물량표(94차)와 나가는 길(96차)과 설계 점검표(97차)와 구멍 도면(100차): 형식과 용지를 고르는 창을 연다(나눠 받는 roomdlg.ts · walldlg.ts · framedlg.ts · deckdlg.ts · interiordlg.ts · areadlg.ts · stairdlg.ts · billdlg.ts · servicedlg.ts) */
  async saveBoard(which: 'rooms' | 'walls' | 'frames' | 'decks' | 'interiors' | 'areas' | 'stairs' | 'bill' | 'services' | 'walks' | 'checks' | 'holes'): Promise<void> {
    const [index, tree, builder] = [this.index, this.tree, this.builder];
    if (!index || !tree || !builder) return;
    const alive = (): boolean => builder === this.builder;
    const { vis, client } = this;
    try {
      const open = which === 'rooms' ? (await import('./roomdlg')).saveRooms : which === 'walls' ? (await import('./walldlg')).saveWalls : which === 'frames' ? (await import('./framedlg')).saveFrames : which === 'decks' ? (await import('./deckdlg')).saveDecks : which === 'areas' ? (await import('./areadlg')).saveAreas : which === 'stairs' ? (await import('./stairdlg')).saveStairs : which === 'bill' ? (await import('./billdlg')).saveBill : which === 'services' ? (await import('./servicedlg')).saveServices : which === 'walks' ? (await import('./walkdlg')).saveWalks : which === 'checks' ? (await import('./checkdlg')).saveChecks : which === 'holes' ? (await import('./holedlg')).saveHoles : (await import('./interiordlg')).saveInteriors;
      if (alive()) open({ index, tree, builder, vis, client, name: this.docName ?? 'model', drafts: this.overlay?.drafts(), alive, notify: (kind, text) => this.notify(kind, text), memo: this[which], past: this.pastReader(), route: (r) => this.showRoute(r), show: (ids) => this.isolate(ids, which === 'services' ? '설비 물량표' : '물량 내역서', ids) });
    } catch (e) {
      if (alive()) this.notify('error', () => saveErrorText(e));
    }
  }

  // ───────────────────────── 이슈(BCF) ─────────────────────────

  /** BCF 이슈 파일을 연다(38차). 이슈는 연 모형 위에서 보므로 모형이 먼저다 */
  private async openIssues(file: Blob, name: string): Promise<boolean> {
    if (!this.index) {
      this.notify('info', '먼저 IFC 파일을 연 뒤에 BCF 파일을 여세요. BCF에는 이슈와 시점만 있고 모형은 없습니다.');
      return false;
    }
    this.openIssueTab();
    const model = this.model;
    const [panel, bytes] = await Promise.all([this.issues(), readBytes(file).catch(() => new ArrayBuffer(0))]);
    return !!panel && model === this.model && panel.load(new Uint8Array(bytes), name);
  }

  private openIssueTab(): void {
    if (this.rightPanel.hidden) this.togglePanel('right');
    this.rightTabs.select('issues');
  }

  /** 「이슈」 탭을 나눠 받아 채운다(받지 못하면 다음에 탭을 누를 때 다시) */
  private issues(): Promise<BcfPanel | null> {
    return (this.issueStart ??= import('./bcfview').then(
      ({ BcfPanel }) => {
        const p = new BcfPanel({
          viewer: () => this.viewer,
          tree: () => this.tree,
          builder: () => this.builder,
          vis: () => this.vis,
          shift: () => this.index?.shift ?? [0, 0, 0],
          selected: () => [...this.selected],
          aspect: () => this.viewHost.clientWidth / this.viewHost.clientHeight || 1,
          docName: () => this.docName ?? '',
          guids: (ids) => this.client.guids(ids),
          byGuid: (guids) => this.client.byGuid(guids),
          select: (ids) => this.select(ids),
          reset: () => {
            this.touchedView = true;
            if (this.planned !== null) this.planStorey(null);
            this.clearSection();
            this.setXray(false);
            this.clearColors();
            this.showAll();
            this.viewer?.setProjection('perspective');
          },
          refresh: () => this.visChanged(),
          cut: (c) => this.cutter?.planes(c),
          read: readBytes,
          image: (side) => this.viewImage(side),
          peek: () => this.peek(),
          open: () => this.openIssueTab(),
          bar: (el) => this.issueSlot.replaceChildren(...(el ? [el] : [])),
          dirty: (on) => {
            this.issuesDirty = on;
            this.holdLeaving();
            this.clashPanel?.issued();
          },
          notify: (kind, text) => void this.notify(kind, text),
          save: async (blob, name) => (await saveBlob(blob, name)).via !== 'cancelled',
          exportName: (ext, tail = '') => exportName(this.docName ?? 'model', tail, ext),
        });
        this.rightBody.issues.replaceChildren(p.el);
        this.issuePanel = p;
        this.markIssues?.();
        return p;
      },
      () => {
        this.issueStart = null;
        this.notify('error', '이슈 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
        return null;
      },
    ));
  }

  /** 좁은 화면에서 패널을 접어 3D 보기를 드러낸다 */
  private peek(): boolean {
    return !!this.narrow?.matches && (this.showPanel('right', false), true);
  }

  // ───────────────────────── 다른 IFC 겹쳐 보기 ─────────────────────────

  /** 겹칠 파일을 고르는 창(여럿을 고를 수 있다 — fileInput의 change가 layOver로 넘긴다) */
  chooseOver(): void {
    if (!this.index || this.client.openReq) return;
    this.fileInput.multiple = true;
    this.fileInput.click();
  }

  /** 다른 IFC를 연 모형 위에 보기만으로 얹는다(42차). 얹은 파일 수를 준다 */
  async layOver(files: readonly File[]): Promise<number> {
    const ifc = files.filter((f) => IFC_NAME.test(f.name));
    if (ifc.length < files.length) this.notify('error', '.ifc·.ifczip 파일만 열 수 있습니다.');
    if (!ifc.length || !this.index) return 0;
    const model = this.model;
    const [v, layers] = await Promise.all([this.ensureViewer(), this.layers()]);
    if (model !== this.model || !this.index || !layers) return 0;
    if (!v) {
      this.notify('warn', '3D 보기가 없어 다른 파일을 겹쳐 볼 수 없습니다(WebGL2가 필요합니다).');
      return 0;
    }
    return layers.add(ifc);
  }

  private layers(): Promise<Overlays | null> {
    return (this.overlayStart ??= import('./overlay').then(
      ({ Overlays }) => {
        const o = (this.overlay = new Overlays({
          viewer: () => this.viewer,
          first: () => (this.index && this.builder ? { index: this.index, box: this.builder.bounds() } : null),
          made: () => (this.builder && this.tree ? { b: this.builder, tree: this.tree } : null),
          name: () => this.docName ?? '',
          guids: (ids) => this.client.guids(ids),
          client: this.opts.otherClient,
          read: readBytes,
          unread: (e, file) => readErrorText(e, file.size > LARGE_FILE),
          stageText: (stage) => STAGE_TEXT[stage],
          stage: () => {
            this.restageAll();
            this.clashPanel?.changed();
          },
          xray: () => this.vis.xray && !this.vis.xrayAll,
          lit: () => this.spot,
          storey: () => {
            const storey = this.index?.storeys.find((x) => x.id === (this.storeyOnly ?? this.planned));
            return storey ? { storey, plan: this.planned !== null } : null;
          },
          fade: (on) => this.setSpot(on ? new Map() : null),
          measureOff: () => this.setMeasure(null),
          tags: this.gridTags,
          unpick: () => this.select([], false),
          say: (el, text) => this.sayWith(el, text),
          copy: (text, what) => this.copy(text, what),
          notify: (kind, text, action) => this.notify(kind, text, action, action ? 15000 : undefined),
          merge: () => void this.saveMerged(),
          home: this.btn.more,
        }));
        this.overSlot.replaceChildren(o.el);
        return o;
      },
      () => {
        this.overlayStart = null;
        this.notify('error', '겹쳐 보기 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
        return null;
      },
    ));
  }

  /** 얹은 것이 바뀌어 장면을 다시 세운다. 찍던 측정 점은 장면과 함께 지워진다 */
  private restageAll(): void {
    if (!this.viewer || !this.builder) return;
    this.restage(this.viewer);
    if (this.measureKind) this.setMeasure(this.measureKind);
  }

  // ───────────────────────── 앞 판과 비교 · IDS 검사 ─────────────────────────

  /** 결과 목록 탭(비교·IDS)이 앱에서 쓰는 것 */
  private results(): ResultHost {
    return {
      client: this.client,
      index: () => this.index,
      drawn: () => this.builder?.products.keys() ?? [],
      read: readBytes,
      select: (ids, fit) => {
        this.select(ids);
        if (fit) this.fitTo(ids);
      },
      isolate: (ids, label) => this.isolate(ids, label),
      paint: (groups, legend) => this.paint(null, groups, legend),
      unpaint: () => this.clearColors(),
      issue: (ids, title, description, type) => {
        // 이슈의 시점에 이 요소만 고른 것으로 적히게 한다
        this.select(ids);
        void this.issues().then((p) => p?.compose(title, description, type));
      },
      narrow: () => !!this.narrow?.matches,
      peek: () => {
        this.peek();
        // 누른 단추가 접힌 패널에 있으니 초점은 패널을 다시 여는 단추로
        this.btn.right.focus();
      },
      notify: (kind, text) => void this.notify(kind, text),
      save: async (blob, name) => (await saveBlob(blob, name)).via !== 'cancelled',
      exportName: (ext, tail) => exportName(this.docName ?? 'model', tail, ext),
    };
  }

  /** 「비교」 탭을 나눠 받아 채운다(39차) */
  private compare(): Promise<void> {
    return (this.compareStart ??= import('./compareview').then(
      ({ ComparePanel }) => {
        const p = (this.comparePanel = new ComparePanel({
          ...this.results(),
          other: this.opts.otherClient,
          viewer: () => this.viewer,
          stage: (extra) => {
            this.extra = extra;
            this.restageAll();
          },
          only: () => (this.vis.isolated && !this.vis.xray ? this.vis.isolateLabel : null),
        }));
        this.rightBody.compare.replaceChildren(p.el);
      },
      () => {
        this.compareStart = null;
        this.notify('error', '비교 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
      },
    ));
  }

  /** 「IDS」 탭을 나눠 받아 채운다(40차) */
  private ids(): Promise<IdsPanel | null> {
    return (this.idsStart ??= import('./idsview').then(
      ({ IdsPanel }) => {
        const p = (this.idsPanel = new IdsPanel(this.results()));
        this.rightBody.ids.replaceChildren(p.el);
        return p;
      },
      () => {
        this.idsStart = null;
        this.notify('error', 'IDS 검사 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
        return null;
      },
    ));
  }

  /** 「간섭」 탭을 나눠 받아 채운다(43차) */
  private clash(): Promise<void> {
    return (this.clashStart ??= import('./clashview').then(
      ({ ClashPanel }) => {
        const p = (this.clashPanel = new ClashPanel({
          ...this.results(),
          files: () => {
            const [tree, b] = [this.tree, this.builder];
            if (!tree || !b || !this.made) return null;
            return [{ k: 0, name: this.docName ?? '', client: this.client, tree, meshes: b.meshes, box: (id) => b.products.get(id)?.bbox, failed: b.failed.length, cut: !this.result, place: () => ({ index: this.index! }) }, ...(this.overlay?.sources() ?? [])];
          },
          meshesOf: (k, id) => (k ? (this.overlay?.meshesOf(k, id) ?? []) : (this.builder?.meshesOf(id) ?? [])),
          spot: (colors, legend) => this.setSpot(colors, legend),
          viewer: () => this.viewer,
          measuring: (stop) => {
            if (stop && this.measureKind) this.setMeasure(null);
            return !!this.measureKind;
          },
          issues: () => this.issuePanel?.topics() ?? [],
          openIssue: (t) => this.issuePanel?.visit(t),
        }));
        this.rightBody.clash.replaceChildren(p.el);
      },
      () => {
        this.clashStart = null;
        this.notify('error', '간섭 찾기 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
      },
    ));
  }

  /** 두 요소만 색으로 짚는다(null이면 끈다). 앞에 고른 것의 강조가 색을 덮지 않게 푼다 */
  private setSpot(colors: ReadonlyMap<string, Rgba> | null, legend?: HTMLElement, draw = true): void {
    if (!colors && !this.spot) return;
    this.spot = colors;
    this.spotSlot.replaceChildren(...(legend ? [legend] : []));
    if (!colors) this.clashPanel?.unlit();
    if (colors && (this.selected.size || this.overlay?.picked)) this.select([]);
    if (!draw) return;
    this.applyVisibility();
    this.applyLooks();
  }

  /** 끌어 놓은 IDS 요구 파일을 지금 모형에 댄다(40차) */
  private async openIds(file: Blob, name: string): Promise<boolean> {
    if (!this.index) {
      this.notify('info', '먼저 IFC 파일을 연 뒤에 IDS 파일을 여세요. IDS에는 요구만 있고 모형은 없습니다.');
      return false;
    }
    if (this.rightPanel.hidden) this.togglePanel('right');
    this.rightTabs.select('ids');
    const model = this.model;
    const panel = await this.ids();
    return !!panel && model === this.model && panel.load(file, name);
  }

  private showKeys(): void {
    const { dlg, body, foot, close } = dialogFrame('단축키');
    const rows: [string, string][] = [
      ['F', '전체 보기'],
      ['1~7', '표준 뷰'],
      ['H', '고른 것 숨기기'],
      ['I', '고른 것만 보기'],
      ['Shift+H', '모두 보이기'],
      ['X', 'X-ray'],
      ...MEASURES.map(([, label, key]): [string, string] => [key, label]),
      ['Shift', '면적 측정에서 Shift를 누른 채 누르면 면을 더함(터치는 누를 때마다 더함)'],
      ['Esc', '측정 끝내기·고르기 풀기'],
      ['Ctrl+Z', '되돌리기'],
      ['Ctrl+Shift+Z', '다시 하기'],
      ['Ctrl+S', '저장'],
      ['Ctrl+O', '파일 열기'],
    ];
    const dl = h('dl', { class: 'keys-list' });
    for (const [k, v] of rows) dl.append(h('dt', { translate: 'no' }, k), h('dd', {}, v));
    body.append(dl);
    const ok = h('button', { type: 'button', class: 'primary' }, '닫기');
    ok.addEventListener('click', close);
    foot.append(ok);
    openDialog(dlg);
  }

  /** 패널 단추. 좁은 화면은 두 패널이 같은 자리에 겹치므로 하나를 열면 다른 하나를 접는다(23차 — 전에는 속성을 연 채 「왼쪽 패널」을 누르면 단추만 눌리고 패널은 속성 밑에 가려졌다) */
  private togglePanel(side: 'left' | 'right'): void {
    const on = !!(side === 'left' ? this.leftPanel : this.rightPanel).hidden;
    this.showPanel(side, on);
    if (on && this.narrow?.matches) this.showPanel(side === 'left' ? 'right' : 'left', false);
  }

  private showPanel(side: 'left' | 'right', on: boolean): void {
    (side === 'left' ? this.leftPanel : this.rightPanel).hidden = !on;
    setPressed(side === 'left' ? this.btn.left : this.btn.right, on);
  }

  toggleTheme(): void {
    this.setTheme(this.theme === 'dark' ? 'light' : 'dark');
  }

  setTheme(t: Theme | null): void {
    writeStoredTheme(safeLocalStorage(), t);
    this.theme = resolveTheme(t, systemDark());
    applyTheme(this.theme);
    this.viewer?.setTheme(this.theme);
    for (const b of this.themeButtons) {
      b.title = this.theme === 'dark' ? '밝은 테마' : '어두운 테마';
      b.querySelector('svg')?.replaceWith(icon(this.theme === 'dark' ? 'sun' : 'moon'));
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (this.workEl.hidden || isTextTarget(e.target) || e.defaultPrevented) return;
    if (document.querySelector('dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'z') {
      e.preventDefault();
      void (e.shiftKey ? this.redo() : this.undo());
    } else if (mod && k === 'y') {
      e.preventDefault();
      void this.redo();
    } else if (mod && k === 's') {
      e.preventDefault();
      void this.save();
    } else if (mod && k === 'o') {
      e.preventDefault();
      this.chooseFile();
    } else if (mod || e.altKey) return;
    else if (k === 'escape') {
      closeMenu();
      // 끌던 섹션 박스 면이 있으면 누르기 전 자리로(9차). 그리던 각도·면적이 있으면 그것만 지우고, 없으면 측정을 끝낸다(거리는 찍은 점을 코어가 먼저 지운다)
      if (this.cutter?.box.cancelDrag()) return void e.preventDefault();
      if (this.measureKind) {
        if (this.mtool?.cancel()) this.measureStatus(null);
        else this.setMeasure(null);
      } else if (this.selected.size || this.overlay?.picked) this.select([], false);
      else this.setSpot(null);
    } else if (k === 'f') this.fitAll();
    else if (k === 'h' && e.shiftKey) this.showAll();
    else if (k === 'h') this.hideSelected();
    else if (k === 'i') this.isolateSelected();
    else if (k === 'x') this.setXray();
    else if (k === 'm') this.toggleMeasure('distance');
    else if (k === 'a') this.toggleMeasure('angle');
    else if (k === 'r') this.toggleMeasure('area');
    else return;
    e.preventDefault();
  }

  // ───────────────────────── 알림 ─────────────────────────

  /**
   * 알림. text: 한국어 글(번역층이 옮기고 언어를 바꾸면 다시 옮긴다) 또는 이미 화면 언어로 옮긴 글을 만드는 함수(client.ts의 오류 글 — 까닭까지 옮긴다).
   * 함수면 떠 있는 동안 화면 언어를 바꿀 때 다시 만든다(28차 — 전에는 앞 언어의 오류 글이 그대로 남았다)
   */
  notify(kind: ToastKind, text: string | (() => string), action?: ToastAction, ms = kind === 'error' ? 12000 : 6000): () => void {
    const close = toast(this.toasts, kind, typeof text === 'string' ? text : text(), { action, ms });
    if (typeof text !== 'string') this.said.set(this.toasts.lastElementChild!.querySelector<HTMLElement>('.toast-text')!, text);
    return close;
  }

  /** 번역 사전을 받지 못함(i18n.ts) — 다시 시도 단추와 함께 */
  loadFailed(e: unknown, retry: () => void): void {
    console.error(e);
    this.notify('warn', '고른 언어를 받지 못했습니다.', { label: '다시 시도', run: retry });
  }

  /**
   * 새 판 알림(서비스 워커). 고친 내용이 있으면 새 판으로 바꾸기 전에 묻는다(25차 — 전에는 묻지 않고 다시 읽어 고침을 버렸다). 바꾼 뒤 다시 읽을 때
   * 브라우저가 묻게 두면, 거기서 취소한 화면은 새 판의 서비스 워커 밑에 앞 판 코드로 남아 아직 받지 않은 묶음을 못 받을 수 있다
   */
  offerUpdate(apply: () => void): void {
    const run = (): void => {
      if (this.unsaved && !window.confirm(uiText('저장하지 않은 편집이 있습니다. 버리고 새로 고칠까요?'))) return;
      window.removeEventListener('beforeunload', askBeforeLeaving);
      apply();
    };
    this.notify('info', '새 판이 있습니다.', { label: '새로 고침', run }, 30000);
  }
}

/** 떠나기 전에 브라우저가 묻게 한다(글은 브라우저가 정한다). returnValue는 preventDefault를 모르는 옛 브라우저(Chrome·Edge 119 전)용 — MDN 「beforeunload」 */
function askBeforeLeaving(e: BeforeUnloadEvent): void {
  e.preventDefault();
  e.returnValue = true;
}

/**
 * 받은 주소의 파일 이름(경로 끝 — 풀 수 없는 %는 그대로). 푼 뒤에 생긴 경로 나눔(%2F·%5C → /·\)은 마지막 마디만 남기고 제어 글자(%0A 등)와
 * 앞뒤 빈칸은 걷는다(RFC 6266 §4.3 — 이름의 폴더 정보는 믿지 않고 마지막 마디만, 제어 글자는 걷거나 바꾼다. SKP 524차와 같은 판단).
 * 이 이름이 문서 이름·창 제목과 저장·내보내기·공유용 HTML 이름이 된다
 */
export function fileNameOf(url: string): string {
  const last = new URL(url).pathname.split('/').pop() || '';
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    /* 풀 수 없는 %는 그대로 */
  }
  return name.split(/[\\/]/).pop()!.replace(/\p{Cc}/gu, '').trim() || 'model.ifc';
}

/** 시작 주소의 ?open 인자를 지운다(확인 창에서 취소 — 새로 고침이 다시 묻지 않게) */
function dropOpenParam(): void {
  const url = new URL(location.href);
  if (!url.searchParams.has('open')) return;
  url.searchParams.delete('open');
  try {
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  } catch {
    /* 출처 없는 틀(다른 사이트에 넣은 화면)은 주소만 그대로 */
  }
}

/** 시작 화면 아래쪽 줄의 「방문 통계 설정」(링크처럼 보이는 단추 — 쪽을 떠나지 않고 설정 상자를 연다) */
function analyticsLink(): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'link-btn' }, '방문 통계 설정');
  b.addEventListener('click', () => showAnalyticsSettings());
  return b;
}
