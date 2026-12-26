/**
 * 층 평면·단면 DXF 쓰기(17차, 순수 — DOM 없음): 단면선(plancut.ts PlanCut)과 19차부터 해치·너머 모서리(beyond.ts)를 AutoCAD 2000 판(R2000, $ACADVER AC1015) ASCII DXF 글 하나로.
 * 앱은 「층 평면 DXF로 저장」·「단면 DXF로 저장」(18차)을 누를 때 이 모듈(자르기 plancut.ts와 앱 장면에서 DXF 글까지 잇는 cutDxf, 지금 켜진 단면에서
 * 자를 평면을 고르는 sectionJob, 알림·메뉴 글, 19차 beyond.ts 포함)을 나눠 받는다 — 첫 화면 JS 밖.
 *
 * 짜임 — R13 이상(AC1015) 파일이라 AutoCAD가 쓰는 꼴의 필수 객체를 모두 둔다(17차 리드 검토: 「Writing a DXF File」의 「빼도 된다」는 R12 무렵 꼴에
 * 기대는 글이라 R2000 머리를 단 파일에는 믿지 않는다 — BLOCK_RECORD 표·*Model_Space/*Paper_Space 블록·OBJECTS 루트 사전·도형 주인이 없으면 열기를 거부할 수 있음):
 * - HEADER: $ACADVER AC1015 · $DWGCODEPAGE · $EXTMIN/$EXTMAX · $INSUNITS · $MEASUREMENT · $HANDSEED(쓴 핸들 최댓값 + 1).
 * - CLASSES(19차): 이 파일에 쓰는 클래스 객체 셋(ACDBDICTIONARYWDFLT · ACDBPLACEHOLDER · LAYOUT) — 1 DXF 이름 · 2 C++ 이름 · 3 응용 프로그램 · 90 · 280 · 281
 *   (OpenCAD DWG 앱 src/io/dxf/writer.ts writeClasses·classes.ts — AutoCAD가 저장한 DXF에서 확인한 값. 91 개수는 R2004부터).
 * - TABLES: VPORT(*ACTIVE — 도면 범위 가운데를 봄) · LTYPE(ByBlock·ByLayer·Continuous) · LAYER(0 + 클래스별) · STYLE(Standard) · VIEW·UCS(빈 표) ·
 *   APPID(ACAD) · DIMSTYLE(Standard) · BLOCK_RECORD(*Model_Space·*Paper_Space). 표 머리는 0 TABLE · 2 이름 · 5 핸들 · 330 0 · 100 AcDbSymbolTable · 70 항목 수,
 *   항목은 5 핸들(DIMSTYLE만 105) · 330 그 표의 핸들 · 100 AcDbSymbolTableRecord · 100 하위 표지 · 2 이름 · 70 플래그.
 *   18차: BLOCK_RECORD 항목은 이름 뒤에 70 대신 340(그 공간의 LAYOUT 객체 — DXF Reference 「BLOCK_RECORD」: 100 AcDbBlockTableRecord · 2 이름 ·
 *   340 LAYOUT 하드 포인터 · 70 삽입 단위 · 280 · 281). 70·280·281은 R2007부터 쓰는 칸이라(OpenCAD DWG 앱 src/io/dxf/WRITER_NOTES.md 「BLOCK_RECORD: 340 배치,
 *   R2007+ 70 단위·280 분해 가능·281 축척 가능」 — R2004·R2000은 단위를 확장 자료로) R2000 파일에는 두지 않는다.
 * - BLOCKS: *Model_Space·*Paper_Space마다 BLOCK·ENDBLK(330 그 BLOCK_RECORD · 100 AcDbEntity · 8 0 · 100 AcDbBlockBegin/AcDbBlockEnd, 도면 공간은 67 1).
 * - ENTITIES: 도형마다 5 핸들 · 330 *Model_Space BLOCK_RECORD · 100 AcDbEntity · 8 도면층 · 100 AcDbPolyline/AcDbLine.
 * - OBJECTS: 루트 DICTIONARY(330 0) 안에 빈 ACAD_GROUP 사전과 ACAD_LAYOUT 사전(18차)(3 이름 · 350 그 사전 핸들, 그 사전의 330은 루트).
 *   18차 배치: ACAD_LAYOUT 사전에 Model·Layout1 두 LAYOUT 객체 — DXF Reference 「LAYOUT」 차례대로 0 LAYOUT · 5 · 102 {ACAD_REACTORS · 330 그 사전 · 102 } ·
 *   330 그 사전 · 100 AcDbPlotSettings(페이지 설정) · 100 AcDbLayout · 1 이름 · 70 플래그 · 71 탭 차례 · 10/20 · 11/21 한계 · 12/22/32 삽입 기준점 ·
 *   14/24/34 · 15/25/35 범위 · 146 고도 · 13/23/33 UCS 원점 · 16/26/36 · 17/27/37 UCS 축 · 76 직교 UCS 종류 · 330 그 공간의 BLOCK_RECORD ·
 *   331 마지막 활성 뷰포트(Model만 — VPORT *ACTIVE). AcDbPlotSettings 칸과 값은 OpenCAD DWG 앱이 AutoCAD 기본 서식을 따라 정한 새 도면 꼴
 *   (src/io/dxf/wobjects.ts plotSettings — R2004 전 판의 칸 차례, src/core/newdoc.ts — 플롯 장치 none_device, 미터법 ISO A3 420 × 297 mm · 영국식 ANSI A,
 *   플래그 Model 1712 · Layout1 688, 플롯 종류 Model 0 · Layout1 5, 표준 축척 Model 0 · Layout1 16)를 그대로 따른다. 소유 사전에는 그 주인을 반응자(102)로 둔다.
 *   19차 나머지 필수 사전: ACAD_MLINESTYLE(Standard 다중선 스타일 — ±0.5 두 줄 BYLAYER), 빈 ACAD_PLOTSETTINGS, ACAD_PLOTSTYLENAME(기본값이 있는 사전
 *   ACDBDICTIONARYWDFLT — Normal 자리 표시 ACDBPLACEHOLDER가 기본값 340)과 도면층마다 370 선가중치 · 390 플롯 스타일(그 Normal). OpenCAD DWG 앱이
 *   「필수 항목(없으면 만든다)」으로 두는 꼴과 값 그대로(WRITER_NOTES.md · wcontext.ts · wobjects.ts · wtables.ts layer). 플롯 스타일 방식은 색 종속($PSTYLEMODE 1 — 그 앱 기본값).
 * 도면층(19차): 단면선은 클래스 이름(17차 그대로), 너머 모서리는 <클래스>-MBND, 잘린 면 해치는 <클래스>-PATT. 미국 CAD 표준(NCS — AIA 「CAD Layer Guidelines」)의
 *   단면·상세 도면층 끝 이름 MBND(Material beyond section cut)·PATT(Textures and hatch patterns)·MCUT(Material cut by section)를 따른다(검색 요지 — 표준 글은 읽지 못했다).
 *   결정(2026-12-22): 단면선 도면층에는 MCUT를 붙이지 않는다(17·18차 파일로 만든 도면층 설정이 그대로 듣게). 너머 선은 진한 회색 8·선가중치 0.13 mm,
 *   해치는 옅은 회색 9 — 검정·흰 바탕 어느 쪽에서도 단면선(클래스 색·기본 선가중치)이 두드러지게.
 * 해치(19차 — DXF Reference 「HATCH」·「Boundary Path Data」): 100 AcDbHatch · 10/20/30(고도) · 210/220/230 · 2 SOLID · 70 1(단색) · 71 0(연관 없음) · 91 경계 수 ·
 *   경계마다 92(1 바깥 + 2 폴리선, 구멍은 16 + 2) · 72 0 · 73 1 · 93 점 수 · 10/20 · 97 0 · 75 0 · 76 1 · 98 0. 무늬 해치(ANSI31 등)는 도면 축척에 맞춘 무늬 크기를
 *   골라야 하는데 저장할 때는 축척을 모르므로 축척과 상관없는 단색으로 채운다(CAD에서 그 도면층의 해치를 골라 무늬를 바꿀 수 있다).
 * 문 열림(20차 doorswing.ts): 열린 문짝은 LINE, 호는 ARC(100 AcDbCircle · 10/20/30 가운데 · 40 반지름 · 100 AcDbArc · 50·51 시작·끝 각, 반시계 도 —
 *   OpenCAD DWG 앱 src/io/dxf/wentities.ts ARC의 칸 차례). 도면층은 <클래스>-SWNG(문 색 3 · 0.13 mm).
 * 절단 높이 위(20차): 층 평면에서 자른 높이보다 위에 있는 보·지붕(처마)의 모서리를 아래에서 올려다본 대로 <클래스>-OVHD 도면층에 파선으로(회색 8 · 0.13 mm).
 *   천장·위층 슬래브처럼 방을 다 덮는 것과 천장 뒤에 숨은 보를 가르지 않고 보·지붕만 그린다 — 벽 단면·해치와 겹치는 자리는 지운다.
 *   21차: 다른 층에 든 보·지붕도 그린다(위층 바닥을 받치는 보가 위층에, 지붕이 지붕층에 든 파일 — 층 평면 보기는 그 층만 격리해 보이지 않는다). 규칙(storeyAbove):
 *   같은 건물에 들어 있고, 층 격리로만 안 보이며(사용자가 숨긴 요소·클래스는 뺀다 — Visibility.outside), 맨 위가 이 층 절단 높이보다 위이고 맨 아래가 바로 위층의 절단 높이보다 아래인 것.
 *   위층 절단 높이까지인 까닭: 층마다 자기 절단 높이에서 다음 층 절단 높이까지를 올려다보면 어느 보·지붕도 바로 아래 층 평면에 한 번 나온다(위층 바닥까지만 보면 바닥에서 시작하는 지붕층의 지붕이 빠진다).
 *   바로 위층은 이 층의 절단 높이보다 바닥이 높은 층 가운데 가장 낮은 층이다(마감 바닥·구조 바닥처럼 몇 cm 차이로 나눈 층은 건너뛴다). 없으면 끝까지 본다.
 *   그 위에 있는 바닥 슬래브(IfcSlab — 어느 층에 들었든)는 그 위의 것을 가린다: 다락 바닥 위로 지붕마루가 비쳐 보이지 않고 처마만 나온다. 다른 층의 것은 파선만 그리고, 절단 높이에 걸려도 단면선·해치는 그리지 않는다.
 *   두 끝 이름도 미국 CAD 표준의 관례다: A-FLOR-OVHD 「머리 위의 것(천창·내민 것 — 흔히 파선)」(오리건 대학교 「AIA CAD Layer Standards」에서 읽음),
 *   A-DOOR-SWNG 「문 열림 호」(검색 요지).
 * 선 종류 DASHED(20차): AutoCAD 기본 선 종류의 이름과 무늬(그음 12.7 · 띔 6.35 — 미터법, 영국식은 0.5 · 0.25. 흔히 쓰는 값이고 원문은 읽지 않았다). 무늬 크기는 도면 단위라 $LTSCALE로
 *   실제 길이 그음 254 mm · 띔 127 mm가 되게 맞춘다(1:100 종이에서 2.5 mm · 1.3 mm). 맞추지 않으면 mm 도면에서는 너무 잘아 실선으로, m 도면에서는 한 토막으로 보인다.
 * 미닫이·접이문(22차 doorswing.ts): 화살표·지그재그를 LINE·LWPOLYLINE으로 여닫이와 같은 -SWNG 도면층에.
 * 계단 오름(22차 planmarks.ts): 층 평면에서 그 층 바닥에서 올라가는 계단의 화살표를 <클래스>-SYMB 도면층에(계단 색 2 · 0.13 mm). 결정(2026-12-22): 꼬리 SYMB는 기호라는 뜻으로 붙였다 —
 *   오름 화살표만 따로 두는 표준 이름은 찾지 못했다. 화살표만 끄고 싶으면 이 도면층을 끈다.
 * 방 글자(36차 roomtext.ts): 층 평면에서 방(IfcSpace)의 번호·이름·면적을 IfcSpace-IDEN 도면층에 TEXT로 한 줄씩. 꼬리 IDEN은 미국 CAD 표준에서 번호·이름표를 이르는 이름이다
 *   (A-AREA-IDEN·A-FLOR-IDEN 「방 번호·이름」 — 검색 요지). 3D 보기에서 방(IfcSpace)은 기본으로 숨어 있으므로 클래스를 숨겼어도 넣고, 그 방을 따로 숨겼거나 격리 밖이면 뺀다.
 *   TEXT는 가운데 맞춤(72 1 · 73 2 — 이때 자리는 둘째 맞춤점 11·21이고 첫 점 10·20은 AutoCAD가 다시 셈한다: DXF Reference 「TEXT」 검색 요지), 하위 표지 AcDbText 둘,
 *   글자 모양은 한글이 든 TrueType을 쓰게 Room(arial.ttf)을 따로 둔다 — 방이 없으면 이 표 항목도 두지 않아 파일이 전과 바이트까지 같다.
 *   이 판(R2000)의 글은 코드 페이지 글자라 ASCII 밖 글자는 \U+XXXX로 적는다(OpenCAD DWG 앱 src/io/dxf/tagwriter.ts와 같은 꼴).
 *   37차: 단면(X·Y·섹션 박스)에도 자른 방의 번호·이름을 넣는다(면적은 바닥에서 본 넓이라 층 평면과 수평 단면 Z에만).
 * 격자 축선(37차 — IfcGrid): 층 평면에서 축선을 IfcGrid-GRID 도면층에 일점쇄선(CENTER)으로, 축 이름을 IfcGrid-IDEN 도면층에 TEXT로 양 끝에(닫힌 원은 한 번) 넣는다. 꺾은 축과 호는 LWPOLYLINE이고
 *   선 무늬가 꺾인 자리마다 다시 시작하지 않게 70에 128을 더한다. 선 종류 CENTER의 무늬(그음 31.75 · 띔 6.35 · 그음 6.35 · 띔 6.35, 영국식 1.25 · 0.25 · 0.25 · 0.25)는 DASHED처럼 흔히 쓰는 값이고
 *   원문은 읽지 않았다($LTSCALE이 같아 실제 길이 635 · 127 · 127 · 127 mm). 결정(2026-12-23): 꼬리 GRID는 격자라는 뜻으로 붙였다 — 구조 격자의 표준 도면층 이름은 확인하지 못했다. 색은 빨강 1 · 0.13 mm.
 *   그릴 격자가 없으면 표 항목과 $LTSCALE을 두지 않아 파일이 전과 바이트까지 같다.
 *   38차: 단면에도 넣는다 — 세로 단면(X·Y)은 자른 평면과 만나는 축을 세로선으로 긋고 이름을 위아래에, 수평 단면(Z)은 층 평면처럼(griddraw.ts).
 * 격자 치수(38차): 층 평면에서 이웃한 축 사이와 전체를 IfcGrid-DIMS 도면층에(초록 3 · 0.13 mm). 결정(2026-12-23): DIMENSION 객체가 아니라 LINE과 TEXT로 낸다 —
 *   DIMENSION은 치수 그림을 담은 이름 없는 블록(2)과 종류(70)·정의점(13·14)·각도(50)·치수 스타일을 서로 맞게 함께 적어야 하는데(「Common Dimension Group Codes」·「Linear and Rotated
 *   Dimension Group Codes」의 검색 요지 — 쪽은 열리지 않아 표를 읽지 못했다) AutoCAD로 열어 확인할 수 없어, 어긋나면 파일 전체가 안 열릴 수 있다. 그래서 축을 옮겨도 값이 따라 바뀌지는 않는다.
 *   꼬리 DIMS는 치수를 이르는 흔한 이름으로 붙였고 표준 글은 확인하지 않았다.
 * 켜(71차 layerdraw.ts — 문서 메뉴의 「DXF에 켜 나눠 그리기」를 켰을 때만): 켜로 된 요소의 해치를 켜마다 나눠 <클래스>-PATT-<재질 이름> 도면층에 놓고, 켜 사이의 선을 <클래스>-LAYR 도면층에 긋는다.
 *   켜지 않았으면 도면이 전과 바이트까지 같다. 결정(2026-12-25):
 *   · 무늬는 고르지 않는다 — 재질의 이름에서 「콘크리트니까 AR-CONC」처럼 짐작하면 틀릴 수 있고, 무늬의 크기는 도면 축척을 알아야 정한다(위 「해치」). 대신 재질마다 도면층을 나눠, 받는 사람이
 *     도면층 하나를 골라 무늬를 한 번에 주게 한다. 재질이 하나뿐인 요소도 같은 규칙으로 놓아 같은 재질이 한 도면층에 모인다. 여러 재질의 자리가 적혀 있지 않은 요소와 켜의 자리를 모르는 요소는
 *     <클래스>-PATT에 그대로 둔다. 공기층(IsVentilated가 참인 켜)은 재료가 아니라 비워 둔다.
 *   · 해치의 색은 이웃한 재질을 눈으로 가르는 것뿐이고 재료의 뜻은 없다. 층마다 저장한 도면에서도 같은 재질은 되도록 같은 색이 되게 이름에서 색을 고르고, 그 색을 다른 재질이 쓰고 있으면 다음 색을 쓴다. 켜 사이의 선은 회색 8 · 0.13 mm로 벽의 단면선보다 가늘다. 꼬리 LAYR은 켜라는 뜻으로 붙였다 —
 *     미국 CAD 표준에서 이 선만 이르는 이름은 찾지 못했다(PATT가 벽의 단열재 · 해치 · 채움을 이른다는 것은 검색 요지).
 *   · 도면층 이름에는 < > / \ " : ; ? * | , = ' `를 쓰지 못하고 255자까지다(AutoCAD 도움말의 검색 요지 — 쪽은 열리지 않아 읽지 못했다). 그런 글자는 _로 바꾸고, ASCII 밖 글자는 방 글자처럼
 *     \U+XXXX로 적는다. AutoCAD는 이름의 크고 작은 글자를 가르지 않으므로, 바꾼 뒤 같아지는 재질에는 -2 · -3을 붙여 다른 재질이 한 도면층에 섞이지 않게 한다.
 * 벽 치수(72차 walldims.ts — 문서 메뉴의 「DXF에 치수 넣기」를 켰을 때만): 층 평면에서 바깥벽의 귀 · 개구부의 옆 · 안벽의 자리 사이와 전체를 IfcWall-DIMS 도면층에. 꼴은 격자 치수와 같다.
 *   높이마다 폭이 다른 개구부의 가장 넓은 자리를 보이는 점선(82차 widest.ts)도 이 도면층이다: 치수가 가리키는 자리라 치수와 함께 켜고 끈다.
 *   켜지 않았으면 도면이 전과 바이트까지 같다.
 * 층 높이(73차 levelmarks.ts — 같은 항목을 켰을 때만): 세로로 자른 단면의 바깥에 층마다의 이름과 높이를 IfcBuildingStorey-IDEN 도면층에, 층 사이의 치수를 IfcBuildingStorey-DIMS 도면층에.
 *   꼬리는 격자의 이름과 치수를 따랐다.
 * 겹친 파일(77차 drawfiles.ts — 겹쳐 연 파일이 화면에 보일 때만): 처음 연 파일의 도면층은 그대로이고, 겹친 파일의 것은 도면층 이름 앞에 <파일 이름>$0$를 붙인다. 외부 참조를 도면에 묶은(BIND) AutoCAD 도면이
 *   쓰는 꼴이라(「About Name Conflicts in External References」의 검색 요지: STAIR|STEEL을 묶으면 STAIR$0$STEEL) CAD에서 이름으로 걸러 파일마다 켜고 끈다. 겹친 파일이 없으면 전과 바이트까지 같다. 결정(2026-12-25):
 *   · 색: 겹친 파일마다 한 색조(FILE_HUES)를 준다. 단면선은 그 색, 너머 · 파선 · 문 · 계단 · 켜 사이의 선은 같은 색조의 어두운 색, 해치는 옅은 색이다. 재질마다의 해치 색과 방 · 격자의 색은 처음 연 파일과 같다
 *   · 두 파일이 꼭 같은 자리에 적은 것(건축과 구조의 같은 기둥)은 두 파일의 도면층에 모두 둔다. 하나만 두면 그 파일의 도면층을 끌 때 다른 파일에서도 사라진다. 바깥벽의 치수를 잴 때는 하나로 친다(markTwins)
 *   · 벽 치수와 층 높이는 한 건물의 것이라 처음 연 파일의 도면층(IfcWall-DIMS · IfcBuildingStorey-…)에 둔다
 * 천장 설비(78차 ceiling.ts — 문서 메뉴의 「DXF에 천장 설비 그리기」를 켰을 때만): 절단 높이 위의 설비 요소를 위에서 본 겉선을 <클래스>-CLNG 도면층에(파랑 5 · 0.18 mm · 실선), 다른 설비에 가려진 데를
 *   <클래스>-CLNG-HIDN 도면층에(회색 8 · 0.13 mm · 파선). 켜지 않았으면 도면이 전과 바이트까지 같다. 결정(2026-12-25):
 *   · 꼬리 CLNG는 미국 CAD 표준에서 천장을 이르는 이름이다(오리건 대학교 「AIA CAD Layer Standards」의 A-CLNG 「Ceiling information」을 읽음. 전등과 공조의 도면층에도 덧붙인다는 것은 검색 요지). HIDN은 스스로 붙였다
 *   · 보와 지붕(-OVHD)처럼 파선으로 하지 않는다: 켠 사람에게는 이 선이 도면의 본론이고, 파선은 다른 설비 밑으로 지나는 데를 말하는 데 쓴다. 겹친 파일의 것은 그 파일의 또렷한 색이다
 *   79차: 다른 층에 적혀 있지만 이 층의 천장에 있는 것도 같은 도면층에(ceiling.ts hangsIn). 글로 적는 크기와 높이(ducttags.ts — 「DXF에 덕트·배관 크기와 높이 넣기」를 켰을 때만)는 <클래스>-DIMS 도면층에, 무엇을 잰 값인지는
 *   IfcDistributionElement-DIMS 도면층에. 겹친 파일의 것은 그 파일의 도면층이라 덕트와 함께 켜고 끈다
 * 문과 창의 번호(80차 joinerymarks.ts — 「DXF에 창호 번호 넣기」를 켰을 때만): <클래스>-IDEN 도면층에 여섯모와 글로. 켜지 않았으면 도면이 전과 바이트까지 같다. 창호표(joinerysheet.ts)도 같은 도면층을 쓴다: 그림은 <클래스>,
 *   여는 선은 <클래스>-SWNG, 치수는 <클래스>-DIMS, 칸과 글은 <클래스>-IDEN
 * 방 안 치수(78차 roomdims.ts — 「DXF에 방 안 치수 넣기」를 켰을 때만): 방마다 안쪽 폭과 깊이를 IfcSpace-DIMS 도면층에. 꼴은 격자 치수와 같다. 켜지 않았으면 도면이 전과 바이트까지 같다.
 * 여러 도면과 배치(87차 dxfset.ts — 도면 묶음을 DXF로): dxfDoc이 도면마다의 도형을 먼저 적어 두고 표를 나중에 적는다. 배치 · 블록 · 뷰포트의 이음은 dxfset.ts 맨 위의 표. 여기서는 모든 도면의 높이가 0이다: 층마다 높이가 다르면 나란히 놓은 도면 사이를 잴 때 비스듬한 거리가 나온다.
 *   도면 하나를 저장하는 planDxf는 전과 바이트까지 같다
 * 도형 차례(뒤에 쓴 것이 위에 그려짐): 해치 → 너머 모서리 → 절단 높이 위 → 문 열림 → 계단 오름 → 켜 사이의 선 → 단면선 → 천장 설비의 가려진 데 → 천장 설비 → 격자 축선 → 격자 치수선 → 벽 치수선(층 사이의 치수선) → 방 안 치수선 → 덕트와 배관의 지시선 → 층 높이의 선 → 방 글자 → 축 이름 → 격자 치수 값 → 벽 치수 값 → 방 안 치수 값 → 덕트와 배관의 크기와 높이 → 층의 이름과 높이.
 * 근거는 Autodesk 「DXF Reference」(AutoCAD DXF 도움말)만 — 읽은 쪽: 「Writing a DXF File」(LTYPE 표는 LAYER 표보다 앞, 끝은 EOF),
 * 「HEADER Section Group Codes」($ACADVER AC1015 = AutoCAD 2000, $HANDSEED = 다음에 쓸 핸들, $INSUNITS 0 단위 없음 · 1 in · 2 ft · 4 mm · 5 cm · 6 m ·
 * 7 km · 10 yd · 14 dm …, $MEASUREMENT 0 영국식 · 1 미터법), 「About Symbol Table Group Codes」(표 머리 0/2/5/100 AcDbSymbolTable/70, LTYPE 표는 늘 LAYER 표보다 앞,
 * 표 끝 ENDTAB, DIMSTYLE 핸들은 5가 아니라 105), 18차 「LAYOUT」·「BLOCK_RECORD」, 19차 「HATCH」·「Boundary Path Data」. 핸들은 겹치지 않는 16진수(1부터 차례로).
 * 이어진 단면선(점 셋 이상이거나 닫힘)은 LWPOLYLINE(90 점 수 · 70 닫힘 1 · 38 높이 · 10/20 점), 선분 하나는 LINE(10/20/30 · 11/21/31).
 * 높이는 PlanCut.z — 수평 단면은 절단 높이, 수직 단면(X·Y — 도면 y가 높이)은 0.
 * 글은 ASCII만(도면층 이름은 IFC 클래스 이름 — 그 밖 글자는 _, 방 글자는 \U+XXXX) · 줄 끝 CRLF · 그룹 코드는 AutoCAD가 쓰는 꼴처럼 세 칸 오른쪽 맞춤.
 * 좌표는 모형 좌표(원점 이동 shift를 되돌린 파일 좌표)·모형 길이 단위이고, 소수 자리는 10 µm까지(mm 2자리, m 5자리 — 장면 그물이 float32라 그 아래는 잡음).
 */
export { measured } from './footinch';
export { floorsOf, type Floors } from './levelmarks';
import type { DoorSwing, DrawnLayers, ExpressId, GridLines, ModelIndexData, PlanSymbols } from '../contracts';
import { beyondSteps, loopArea } from './beyond';
import { ceilingSteps, hangsIn, overCut } from './ceiling';
import { doorSwings, swingPoints } from './doorswing';
import { deckMarks, type DeckMarkSource } from './deckmarks';
import { stairMarks, type StairMarkSource } from './climbmarks';
import { interiorMarks, type InteriorMarkSource } from './interiormarks';
import { wayMarks, type WayMarkSource } from './walkmarks';
import { frameMarks, type FrameMarkSource } from './framemarks';
import { PIECE, soup } from './ductgauge';
import { ductTags, tagNote, type TagCounts } from './ducttags';
import { isFoot, isRough, sayAt, sayer } from './footinch';
import { fmtCount, fmtLength, lengthDecimals } from './format';
import { cutPlan, DRAWING_AXES, drawnId, fileOf, growBounds, ownId, planElements, toEnd, type CutAxis, type CutElement, type CutOptions, type Paced, type PlanCut, type PlanLine, type SceneMesh } from './plancut';
import { arrow, stairClimbs } from './planmarks';
import { gridAxes, gridCuts } from './griddraw';
import { joineryMarks, type MarkCounts, type MarkSource } from './joinerymarks';
import { drawLayers } from './layerdraw';
import { levelSurvey, type Floors, type LevelCounts } from './levelmarks';
import { facadeMarks, GROUND, groundLine, sightsOf, tightened } from './facade';
import { facadeFaces, facadeFills } from './facadehatch';
import { roomDims, type RoomCounts } from './roomdims';
import { PLAIN, roomSurvey, type Around, type Lettering, type RoomSaid, type TextLine } from './roomtext';
import { BOX_IDS, PLAN_CUT_HEIGHT, planCutZ, sectionKind } from './section';
import { degText } from './sectionturn';
import type { TreeModel } from './tree';
import { frameOf, intoFrame, levelFrame, turnCut, turnElements } from './turnedcut';
import { wallsOf, wallSurvey } from './walldims';
import { wallMarks } from './wallmarks';
import type { WallMarkSource } from './wallruns';

/** 절단 높이와 그 아래에 그릴 형상이 없을 때(빈 도면을 저장하지 않는다). 19차: 잘린 형상이 없어도 아래로 보이는 모서리가 있으면 저장한다 */
export const PLAN_DXF_EMPTY = '이 층의 절단 높이(바닥 + 1.2 m)와 그 아래에 보이는 형상이 없어 DXF를 만들지 않았습니다.';
/** 형상을 아직 만드는 중일 때(받은 데까지만 자르지 않는다) */
export const PLAN_DXF_LOADING = '형상을 다 만든 뒤에 DXF로 저장할 수 있습니다.';
/** 만드는 데 오래 걸릴 때(1초 — 큰 모형의 너머 모서리, 19차) */
export const DXF_WORKING = 'DXF를 만드는 중입니다. 큰 모형은 시간이 걸립니다.';
/** 도형 수: 단면선·너머 모서리(LWPOLYLINE·LINE)와 해치(HATCH), 문 열림(짝 수)·절단 높이 위 선(20차 — 층 평면)·계단 오름 화살표(22차), 도형이 놓인 도면층 수 */
export interface DrawingCounts {
  lines: number;
  fills: number;
  beyond: number;
  swings: number;
  climbs: number;
  overhead: number;
  /** 글자를 넣은 방 수(36차) */
  rooms: number;
  /** 글자가 들어갈 자리가 없어 뺀 방 수(38차 — 있을 때만)와, 번호나 이름만 적은 방 수(75차 — 종이에만) */
  tight?: number;
  brief?: number;
  /** 격자 축선 수(37차 — 있을 때만)와 축 사이 치수의 값 수(38차 — 치수가 있을 때만) */
  grids?: number;
  dims?: number;
  layers: number;
  /** 켜를 나눠 그린 요소 수와, 켜의 자리를 알 수 없어 한 덩어리로 둔 요소 수(71차 — 켜를 나눠 그릴 때만) */
  split?: number;
  whole?: number;
  /** 바깥벽 치수(72차 — 층 평면에 치수를 넣을 때만): 치수를 둔 쪽의 수 · 값의 수 · 두지 못한 바깥벽의 면의 수 · 건물을 두르지 않는 벽의 수 */
  walls?: { sides: number; values: number; bare: number; loose: number; /** 바깥벽에 닿는 자리를 적지 못한 굽은 안벽(83차 — 있을 때만) */ legs?: number };
  /** 입면도의 재료의 해치(110차 — 켰을 때만): 재료들의 이름, 재료를 알 수 없어 비운 부재, 셈하지 못한 면의 수 */
  hatched?: { mats: readonly string[]; bare: number; lost: number };
  /** 층 높이(73차 — 단면에 치수를 넣을 때만). 세로로 자른 단면이 아니면 null */
  levels?: LevelCounts | null;
  /** 입면도(85차): 층 높이와 문과 창의 번호(넣을 때만 — 뜻은 levels · marks와 같다. marks의 unseen은 비스듬히 보이거나 반 넘게 가려진 것), 땅 선을 그었는지, 건물에 들지 않아 그리지 않은 요소의 수 */
  facade?: { levels?: LevelCounts | null; marks?: MarkCounts | null; ground: boolean; out: number };
  /** 천장 설비(78차 — 켰을 때만): 그린 요소와, 겉선이 다른 설비와 꼭 겹쳐 보이지 않는 요소의 수. 무엇이 설비인지 묻지 못했으면 null */
  ceiling?: { drawn: number; same: number; /** 다른 층이나 건물에 적힌 것(79차 — 있을 때만) */ hung?: number } | null;
  /** 천장의 덕트와 관의 크기와 높이(79차 — 켰을 때만) */
  tags?: TagCounts;
  /** 방 안 치수(78차 — 켰을 때만) */
  inner?: RoomCounts;
  /** 높이마다 폭이 다른 개구부(82차 — 있을 때만): 가장 넓은 폭을 적은 것과, 이웃한 것과 겹쳐 절단 높이의 폭을 적은 것의 수 */
  wide?: { said: number; kept: number };
  /** 문과 창의 번호(80차 — 켰을 때만). 문과 창을 묻지 못했으면 null */
  marks?: MarkCounts | null;
  /** 벽의 번호(83차 — 켰을 때만): 붙인 번호와 자리가 없던 무리, 이 층의 것이지만 잘리지 않은 벽의 수. 벽을 묻지 못했으면 null */
  types?: MarkCounts | null;
  /** 기둥과 보의 번호(86차 — 켰을 때만) */
  frames?: MarkCounts | null;
  /** 바닥과 지붕과 천장의 번호(88차 — 켰을 때만) */
  decks?: MarkCounts | null;
  /** 전개도의 표시(89차 — 켰을 때만) */
  interiors?: MarkCounts | null;
  /** 계단의 번호(96차 — 켰을 때만) */
  stairs?: MarkCounts | null;
  /** 나가는 길(96차 — 켰을 때만): 길을 그린 방, 거리를 적을 자리가 없던 방, 길이 없는 방 */
  ways?: MarkCounts | null;
  /** 피트 파일에서 1/32인치로 떨어지지 않아 가까운 값을 적은 치수의 수(76차 — 있을 때만) */
  rough?: number;
  /** 겹친 파일들의 이름(77차 — 있을 때만): 이 도면에 그린 것, 그릴 것이 없던 것, 해석이 멈춰 문 · 방 · 위쪽 파선을 묻지 못한 것 */
  over?: { drawn: string[]; bare: string[]; mute: string[] };
  /** 앞 판과 달라진 곳의 구름마다 거기 든 것들(90차 — 켰을 때만. 견준 목록의 차례)과, 앞 판의 선만 있던 자리인지 */
  clouds?: { rows: number[]; was?: true }[];
}
/** 저장한 뒤 알림 */
export const planSavedText = (c: DrawingCounts): string =>
  c.grids
    ? `층 평면 DXF를 저장했습니다(단면선 ${fmtCount(c.lines)}개 · 해치 ${fmtCount(c.fills)}개 · 너머 선 ${fmtCount(c.beyond)}개 · 문 열림 ${fmtCount(c.swings)}개 · 계단 오름 ${fmtCount(c.climbs)}개 · 위쪽 파선 ${fmtCount(c.overhead)}개 · 방 글자 ${fmtCount(c.rooms)}개 · 격자 축선 ${fmtCount(c.grids)}개 · 치수 ${fmtCount(c.dims ?? 0)}개 · 도면층 ${fmtCount(c.layers)}개).`
    : `층 평면 DXF를 저장했습니다(단면선 ${fmtCount(c.lines)}개 · 해치 ${fmtCount(c.fills)}개 · 너머 선 ${fmtCount(c.beyond)}개 · 문 열림 ${fmtCount(c.swings)}개 · 계단 오름 ${fmtCount(c.climbs)}개 · 위쪽 파선 ${fmtCount(c.overhead)}개 · 방 글자 ${fmtCount(c.rooms)}개 · 도면층 ${fmtCount(c.layers)}개).`;
/** 축 단면과 그 너머에 그릴 형상이 없을 때(18차) */
export const SECTION_DXF_EMPTY = '이 단면과 그 너머에 보이는 형상이 없어 DXF를 만들지 않았습니다.';
/** 고른 섹션 박스 면과 상자 안에 그릴 형상이 없을 때(18차 — 19차부터 처음 만든 상자의 면은 형상을 지나지 않아도 그 면에서 본 입면도·평면도를 저장한다) */
export const BOX_DXF_EMPTY = '고른 섹션 박스 면과 상자 안에 보이는 형상이 없어 DXF를 만들지 않았습니다. 손잡이를 끌거나 「범위 입력」으로 상자를 형상에 맞춰 주세요.';
/** 단면 DXF를 저장한 뒤 알림(18차) */
export const sectionSavedText = (c: DrawingCounts): string =>
  c.grids
    ? `단면 DXF를 저장했습니다(단면선 ${fmtCount(c.lines)}개 · 해치 ${fmtCount(c.fills)}개 · 너머 선 ${fmtCount(c.beyond)}개 · 방 글자 ${fmtCount(c.rooms)}개 · 격자 축선 ${fmtCount(c.grids)}개 · 도면층 ${fmtCount(c.layers)}개).`
    : c.rooms
    ? `단면 DXF를 저장했습니다(단면선 ${fmtCount(c.lines)}개 · 해치 ${fmtCount(c.fills)}개 · 너머 선 ${fmtCount(c.beyond)}개 · 방 글자 ${fmtCount(c.rooms)}개 · 도면층 ${fmtCount(c.layers)}개).`
    : `단면 DXF를 저장했습니다(단면선 ${fmtCount(c.lines)}개 · 해치 ${fmtCount(c.fills)}개 · 너머 선 ${fmtCount(c.beyond)}개 · 도면층 ${fmtCount(c.layers)}개).`;
/** 글자를 넣지 못한 방이 있을 때의 알림(38차) */
export const tightText = (n: number): string => `방 ${fmtCount(n)}개는 글자가 들어갈 자리가 없어 번호·이름을 넣지 않았습니다.`;
/** 켜를 나눠 그리기를 켜고 저장했을 때의 알림(71차) */
export const layersText = ({ split = 0, whole = 0 }: DrawingCounts): string =>
  whole
    ? `요소 ${fmtCount(split)}개의 켜를 나눠 그렸습니다. ${fmtCount(whole)}개는 켜의 자리를 알 수 없어 한 덩어리로 그렸습니다. 까닭은 요소를 고르면 속성에 나옵니다.`
    : split
      ? `요소 ${fmtCount(split)}개의 켜를 나눠 그렸습니다.`
      : '자른 요소에 나눠 그릴 켜가 적혀 있지 않습니다.';
/** 입면도에 재료의 해치를 넣었을 때(110차) */
export const hatchedText = ({ mats, bare, lost }: NonNullable<DrawingCounts['hatched']>): string[] => [
  mats.length ? `재료 ${fmtCount(mats.length)}가지의 해치를 넣었습니다.` : '보이는 벽과 지붕에 재료가 적혀 있지 않아 해치를 넣지 않았습니다.',
  ...(mats.length && bare ? [`재료나 켜의 자리를 알 수 없거나 켜의 옆면만 보이는 부재 ${fmtCount(bare)}개에는 해치를 넣지 않았습니다.`] : []),
  ...(lost ? [`도형을 셈하지 못한 면 ${fmtCount(lost)}개에는 해치를 넣지 않았습니다.`] : []),
];
/** 벽 치수 넣기를 켜고 저장했을 때의 알림들(72차). 치수를 두지 못한 것은 까닭과 수를 말한다 */
export const wallsText = ({ sides, values, bare, loose, legs }: NonNullable<DrawingCounts['walls']>): ['info' | 'warn', string][] => [
  ...(sides ? [['info', `건물의 바깥 ${fmtCount(sides)}쪽에 벽 치수 ${fmtCount(values)}개를 넣었습니다.`] as ['info', string]] : bare || loose ? [] : [['warn', '이 층의 절단 높이에서 잘린 벽이 없어 벽 치수를 넣지 않았습니다.'] as ['warn', string]]),
  ...(bare ? [['warn', `바깥벽의 ${fmtCount(bare)}개 면에는 치수를 넣지 않았습니다. 굽었거나, 다른 벽에 가려 밖에서 곧게 보이지 않거나, 놓을 자리가 없거나, 형상이 닫히지 않은 면입니다.`] as ['warn', string]] : []),
  ...(loose ? [['warn', `벽 ${fmtCount(loose)}개는 건물을 두르지 않아 어느 쪽이 바깥인지 알 수 없습니다. 이 벽에는 치수를 넣지 않았습니다.`] as ['warn', string]] : []),
  ...(legs ? [['info', `굽은 안벽이 바깥벽에 닿는 자리 ${fmtCount(legs)}곳은 치수에 적지 않았습니다.`] as ['info', string]] : []),
];
/** 단면에 치수 넣기를 켜고 저장했을 때의 알림들(73차). 놓지 않은 것은 까닭과 수를, 놓은 높이가 파일이나 도면의 다른 값과 다르면 어느 쪽을 적었는지 말한다. unit은 모형의 길이 단위 */
export function levelsText(c: LevelCounts | null, unit: ModelIndexData['lengthUnit']): ['info' | 'warn', string][] {
  if (!c) return [['info', '층 높이는 세로로 자른 단면에만 넣습니다.']];
  const out: ['info' | 'warn', string][] = [];
  if (c.values) out.push(['info', `단면의 바깥에 층 높이 ${fmtCount(c.marks)}개와 층 사이의 치수 ${fmtCount(c.values)}개를 넣었습니다.`]);
  else if (c.marks) out.push(['info', `단면의 바깥에 층 높이 ${fmtCount(c.marks)}개를 넣었습니다.`]);
  else if (!c.unknown && !c.crammed) out.push(['warn', '이 단면에는 높이를 적을 층이 없습니다.']);
  if (c.roofs) out.push(['info', '지붕층의 높이가 없어, 자른 지붕 바닥판의 윗면 높이를 함께 적었습니다.']);
  return [...out, ...levelNotes(c, unit)];
}
/** 층 높이를 놓지 못했거나 파일에 적힌 것과 다를 때의 말들(단면과 입면도) */
function levelNotes(c: LevelCounts, unit: ModelIndexData['lengthUnit']): ['info' | 'warn', string][] {
  const out: ['info' | 'warn', string][] = [];
  if (c.odd) out.push(['info', `맨 위층 ${fmtCount(c.odd)}곳은 층고를 넣지 않았습니다. 지붕의 윗면이 평평하지 않거나 높이가 여럿입니다.`]);
  if (c.moved) out.push(['warn', `층 ${fmtCount(c.moved)}개는 파일에 적힌 높이(Elevation)가 층이 놓인 자리와 다릅니다. 도면에는 놓인 자리의 높이를 적었습니다.`]);
  const most = isFoot(unit.toMetre) ? sayer(unit.toMetre, 0)([c.most / unit.toMetre])[0]! : fmtLength(c.most, unit);
  if (c.off) out.push(['info', `층 ${fmtCount(c.off)}개는 자른 바닥판의 윗면이 층 높이와 다릅니다(가장 큰 차이 ${most}). 도면에는 층 높이를 적었습니다.`]);
  if (c.unknown) out.push(['warn', `층 ${fmtCount(c.unknown)}개는 높이를 확인할 수 없어 넣지 않았습니다. 높이가 적혀 있지 않거나, 적힌 높이에 그 층의 바닥이나 벽이 없는 층입니다.`]);
  if (c.behind) out.push(['info', `층 ${fmtCount(c.behind)}개는 자른 자리에 없고 그 너머로만 보여 높이를 넣지 않았습니다.`]);
  if (c.crammed) out.push(['warn', `건물 ${fmtCount(c.crammed)}채는 옆에 자리가 없어 층 높이를 넣지 않았습니다. 섹션 박스로 그 건물만 담아 저장하면 들어갑니다.`]);
  return out;
}
/** 가장 가까운 값을 적은 치수가 있을 때의 알림(76차) */
export const roughText = (n: number): string => `치수 ${fmtCount(n)}개는 1/32인치로 떨어지지 않습니다. 이어진 치수를 더하면 전체가 되는 가까운 값을 적고 앞에 ~를 붙였습니다.`;
/** 천장 설비 그리기를 켜고 저장했을 때의 알림들(78차) */
export const ceilingText = (c: NonNullable<DrawingCounts['ceiling']> | null): ['info' | 'warn', string][] =>
  !c
    ? [['warn', '해석 기능이 멈춰 어느 것이 설비인지 알 수 없습니다. 천장 설비를 그리지 않았습니다.']]
    : [
        c.drawn || c.same ? ['info', `절단 높이 위의 설비 ${fmtCount(c.drawn)}개를 위에서 본 모양으로 그렸습니다. 다른 설비에 가려진 데는 파선입니다.`] : ['info', '이 층에는 절단 높이 위에 따로 그릴 설비가 없습니다.'],
        ...(c.hung ? [['info', `그 가운데 ${fmtCount(c.hung)}개는 위층이나 건물에 적혀 있지만 이 층의 천장에 있는 것입니다.`] as ['info', string]] : []),
        ...(c.same ? [['info', `설비 ${fmtCount(c.same)}개는 윤곽이 다른 설비와 꼭 겹쳐 따로 보이지 않습니다.`] as ['info', string]] : []),
      ];
/** 덕트와 배관의 크기와 높이 넣기를 켜고 저장했을 때의 알림들(79차). 적지 않은 것은 까닭과 수를 말한다 */
export const tagsText = (c: TagCounts): ['info' | 'warn', string][] => [
  c.said ? ['info', `곧은 덕트와 배관 ${fmtCount(c.said)}곳에 크기와 높이를 적었습니다. 형상의 바깥을 잰 값이고, 높이는 이 층의 바닥에서 밑면까지입니다.`] : ['info', '크기와 높이를 적은 덕트나 배관이 없습니다.'],
  ...(c.odd ? [['info', `덕트·배관·이음쇠 ${fmtCount(c.odd)}개에는 크기를 적지 않았습니다. 이음쇠이거나, 곧지 않거나, 네모나 둥근 모양이 아니거나, 가파르게 서 있거나, 짧아서 어느 쪽이 길이인지 알 수 없는 것입니다.`] as ['info', string]] : []),
  ...(c.tight ? [['warn', `덕트와 배관 ${fmtCount(c.tight)}곳은 글자가 들어갈 자리가 없어 크기와 높이를 적지 않았습니다.`] as ['warn', string]] : []),
];
/** 창호 번호 넣기를 켜고 저장했을 때의 알림들(80차). 붙이지 않은 것은 까닭과 수를 말한다 */
export const marksText = (c: MarkCounts | null): ['info' | 'warn', string][] =>
  !c
    ? [['warn', '해석 기능이 멈춰 문과 창을 묻지 못했습니다. 번호를 붙이지 않았습니다.']]
    : [
        c.said ? ['info', `문과 창 ${fmtCount(c.said)}개에 창호표와 같은 번호를 붙였습니다.`] : ['info', '이 도면에 번호를 붙일 문과 창이 없습니다.'],
        ...(c.unseen ? [['info', `이 층의 문과 창 ${fmtCount(c.unseen)}개는 절단 높이에 걸리지 않거나 형상이 없어 도면에 그려지지 않습니다. 번호도 붙이지 않았습니다.`] as ['info', string]] : []),
        ...(c.tight ? [['warn', `문과 창 ${fmtCount(c.tight)}개는 자리가 없어 번호를 붙이지 않았습니다.`] as ['warn', string]] : []),
      ];
/** 입면도를 저장할 때의 알림들(85차). 넣지 않은 것은 까닭과 수를 말한다 */
export function facadeText({ levels, marks, ground, out }: NonNullable<DrawingCounts['facade']>, unit: ModelIndexData['lengthUnit']): ['info' | 'warn', string][] {
  const list: ['info' | 'warn', string][] = [];
  if (levels?.marks) list.push(['info', '입면도의 바깥에 층 높이와 층 사이의 치수를 넣었습니다.']);
  else if (levels !== undefined && !levels?.unknown && !levels?.crammed) list.push(['warn', '입면도에 높이를 적을 층이 없습니다.']);
  if (levels?.crests || levels?.roofs) list.push(['info', '지붕의 높이는 지붕의 윗면에서 잰 값입니다.']);
  if (levels) list.push(...levelNotes(levels, unit));
  if (marks === null) list.push(...marksText(null));
  else if (marks) {
    list.push(['info', marks.said ? `입면도의 문과 창 ${fmtCount(marks.said)}곳에 창호표와 같은 번호를 붙였습니다.` : '입면도에 번호를 붙일 문과 창이 없습니다.']);
    if (marks.unseen) list.push(['info', `문과 창 ${fmtCount(marks.unseen)}곳은 비스듬히 보이거나 반 넘게 가려져 번호를 붙이지 않았습니다.`]);
    if (marks.tight) list.push(['warn', `입면도의 문과 창 ${fmtCount(marks.tight)}곳은 자리가 없어 번호를 붙이지 않았습니다.`]);
  }
  if (ground) list.push(['info', '땅은 건물의 맨 앞에서 자른 선으로 그리고, 그 아래로 묻힌 선은 뺐습니다.']);
  if (out) list.push(['info', `건물에 들지 않은 요소 ${fmtCount(out)}개(대지의 나무와 담 등)는 그리지 않았습니다.`]);
  return list;
}
/** 벽 번호 넣기를 켜고 저장했을 때의 알림들(83차) */
export const typesText = (c: MarkCounts | null): ['info' | 'warn', string][] =>
  !c
    ? [['warn', '해석 기능이 멈춰 벽을 묻지 못했습니다. 벽 번호를 붙이지 않았습니다.']]
    : [
        c.said ? ['info', `벽 번호 ${fmtCount(c.said)}개를 붙였습니다. 벽 종류표와 같은 번호이고, 이어진 같은 종류의 벽에는 하나만 붙습니다.`] : ['info', '이 도면에 번호를 붙일 벽이 없습니다.'],
        ...(c.once ? [['info', `그 가운데 ${fmtCount(c.once)}개는 문이나 창을 사이에 두고 같은 줄로 이어진 벽들에 하나만 붙인 것입니다.`] as ['info', string]] : []),
        ...(c.unseen ? [['info', `이 층의 벽 ${fmtCount(c.unseen)}개는 절단 높이에 걸리지 않거나 형상이 없어 번호를 붙이지 않았습니다.`] as ['info', string]] : []),
        ...(c.tight ? [['warn', `벽 ${fmtCount(c.tight)}곳은 자리가 없어 번호를 붙이지 않았습니다.`] as ['warn', string]] : []),
      ];
/** 기둥 · 보 번호 넣기를 켜고 저장했을 때의 알림들(86차) */
export const framesText = (c: MarkCounts | null): ['info' | 'warn', string][] =>
  !c
    ? [['warn', '해석 기능이 멈춰 기둥과 보를 묻지 못했습니다. 기둥과 보의 번호를 붙이지 않았습니다.']]
    : [
        c.said ? ['info', `기둥과 보 ${fmtCount(c.said)}개에 기둥·보 일람표와 같은 번호를 붙였습니다.`] : ['info', '이 도면에 번호를 붙일 기둥과 보가 없습니다.'],
        ...(c.unseen ? [['info', `이 층의 기둥과 보 ${fmtCount(c.unseen)}개는 도면에 그려지지 않아 번호를 붙이지 않았습니다. 절단 높이에 걸리지 않는 기둥, 절단 높이보다 낮은 보, 다른 것에 가린 보입니다.`] as ['info', string]] : []),
        ...(c.tight ? [['warn', `기둥과 보 ${fmtCount(c.tight)}개는 자리가 없어 번호를 붙이지 않았습니다.`] as ['warn', string]] : []),
      ];
/** 전개도 표시 넣기를 켜고 저장했을 때의 알림들(89차) */
export const interiorsText = (c: MarkCounts | null): ['info' | 'warn', string][] =>
  !c
    ? [['warn', '해석 기능이 멈춰 방을 묻지 못했습니다. 전개도 표시를 넣지 않았습니다.']]
    : [
        c.said ? ['info', `방의 벽 ${fmtCount(c.said)}곳에 전개도의 글자를 적었습니다. 표시의 뾰족한 쪽이 그 그림이 보는 벽입니다.`] : ['info', '이 도면에 전개도를 표시할 방(IfcSpace)이 없습니다.'],
        ...(c.tight ? [['warn', `방의 벽 ${fmtCount(c.tight)}곳은 자리가 없어 전개도의 글자를 적지 않았습니다.`] as ['warn', string]] : []),
      ];
/** 계단 번호 넣기를 켜고 저장했을 때의 알림들(96차) */
export const stairMarksText = (c: MarkCounts | null): ['info' | 'warn', string][] =>
  !c
    ? [['warn', '해석 기능이 멈춰 계단을 묻지 못했습니다. 계단 번호를 붙이지 않았습니다.']]
    : [
        c.said ? ['info', `계단과 경사로 ${fmtCount(c.said)}개에 계단 상세도와 같은 번호를 붙였습니다.`] : ['info', '이 도면에 번호를 붙일 계단과 경사로가 없습니다.'],
        ...(c.unseen ? [['info', `이 층의 계단과 경사로 ${fmtCount(c.unseen)}개는 도면에 그려지지 않아 번호를 붙이지 않았습니다.`] as ['info', string]] : []),
        ...(c.tight ? [['warn', `계단과 경사로 ${fmtCount(c.tight)}개는 자리가 없어 번호를 붙이지 않았습니다.`] as ['warn', string]] : []),
      ];
/** 나가는 길 넣기를 켜고 저장했을 때의 알림들(96차) */
export const waysText = (c: MarkCounts | null): ['info' | 'warn', string][] =>
  !c
    ? [['warn', '해석 기능이 멈춰 방과 문을 묻지 못했습니다. 나가는 길을 그리지 않았습니다.']]
    : [
        c.said ? ['info', `방 ${fmtCount(c.said)}개의 가장 먼 자리에서 나가는 길과 거리를 그렸습니다.`] : ['info', '이 도면에 나가는 길을 그릴 방이 없습니다.'],
        ...(c.unseen ? [['warn', `방 ${fmtCount(c.unseen)}개는 나가는 길이 없습니다. 까닭은 나가는 길 점검의 표에 있습니다.`] as ['warn', string]] : []),
        ...(c.tight ? [['info', `방 ${fmtCount(c.tight)}개는 자리가 없어 길만 그리고 거리를 적지 않았습니다.`] as ['info', string]] : []),
        ...(c.unnamed ? [['info', `나가는 데 ${fmtCount(c.unnamed)}곳은 자리가 없어 이름을 적지 않았습니다.`] as ['info', string]] : []),
      ];
/** 바닥 · 지붕 · 천장 번호 넣기를 켜고 저장했을 때의 알림들(88차) */
export const decksText = (c: MarkCounts | null): ['info' | 'warn', string][] =>
  !c
    ? [['warn', '해석 기능이 멈춰 바닥과 지붕과 천장을 묻지 못했습니다. 그 번호를 붙이지 않았습니다.']]
    : [
        c.said ? ['info', `바닥·지붕·천장 ${fmtCount(c.said)}개에 바닥·지붕·천장 종류표와 같은 번호를 적었습니다. 번호가 놓인 자리가 그 종류입니다.`] : ['info', '이 도면에 번호를 적을 바닥이나 지붕이나 천장이 없습니다.'],
        ...(c.unseen ? [['info', `이 층의 바닥·지붕·천장 ${fmtCount(c.unseen)}개는 절단 높이보다 위에 있는 바닥판이거나 형상이 없어 번호를 적지 않았습니다.`] as ['info', string]] : []),
        ...(c.tight ? [['warn', `바닥·지붕·천장 ${fmtCount(c.tight)}개는 자리가 없어 번호를 적지 않았습니다.`] as ['warn', string]] : []),
      ];
/** 방 안 치수 넣기를 켜고 저장했을 때의 알림들(78차). 넣지 않은 것은 까닭과 수를 말한다 */
export function innerText(c: RoomCounts, unit: ModelIndexData['lengthUnit']): ['info' | 'warn', string][] {
  const out: ['info' | 'warn', string][] = [];
  if (c.rooms) out.push(['info', `방 ${fmtCount(c.rooms)}개에 안쪽 치수 ${fmtCount(c.values)}개를 넣었습니다. 도면에 그린 벽면 사이를 잰 값입니다.`]);
  else if (!c.vague && !c.tight && !c.bare) out.push(['warn', '벽으로 둘러싸인 방이 없어 안쪽 치수를 넣지 않았습니다.']);
  if (c.walled) out.push(['info', `방 ${fmtCount(c.walled)}개는 폭과 깊이만으로 말할 수 없어 벽마다의 길이를 넣었습니다. 치수선은 제 벽의 바로 앞에 있습니다.`]);
  if (c.holes) out.push(['info', `안벽의 문과 개구부 ${fmtCount(c.holes)}개에 가까운 벽의 귀에서 떨어진 거리와 폭을 넣었습니다.`]);
  if (c.lost) out.push(['warn', `안벽의 문과 개구부 ${fmtCount(c.lost)}개는 글자가 들어갈 자리가 없거나 벽의 귀를 알 수 없어, 떨어진 거리를 넣지 못했습니다.`]);
  if (c.vague) out.push(['warn', `방 ${fmtCount(c.vague)}개는 폭이나 깊이를 하나로 말할 수 없어 그 치수를 넣지 않았습니다. 굽은 벽이 있거나, 유리벽처럼 벽이 아닌 것으로 막혔거나, 옆으로 트인 방입니다.`]);
  if (c.bare) out.push(['warn', `방 ${fmtCount(c.bare)}개는 벽으로 둘러싸이지 않아 안쪽 치수를 넣지 않았습니다.`]);
  if (c.tight) out.push(['warn', `방 ${fmtCount(c.tight)}개는 글자가 들어갈 자리가 없어 안쪽 치수를 다 넣지 못했습니다.`]);
  const most = isFoot(unit.toMetre) ? sayer(unit.toMetre, 0)([c.most / unit.toMetre])[0]! : fmtLength(c.most, unit);
  if (c.off) out.push(['info', `방 ${fmtCount(c.off)}개는 파일에 적힌 방의 윤곽이 벽면과 다릅니다(가장 큰 차이 ${most}). 도면에는 벽면 사이를 적었습니다.`]);
  return out;
}
/** 둥근 창처럼 높이마다 폭이 다른 개구부에 치수를 넣었을 때의 알림들(82차) */
export const wideText = ({ said, kept }: NonNullable<DrawingCounts['wide']>): ['info' | 'warn', string][] => [
  ...(said ? [['info', `둥근 창이나 아치 창처럼 높이마다 폭이 다른 개구부 ${fmtCount(said)}개에는 가장 넓은 폭을 적었습니다. 창호표와 같은 값이고, 치수가 가리키는 자리는 벽 속의 점선입니다.`] as ['info', string]] : []),
  ...(kept ? [['warn', `높이마다 폭이 다른 개구부 ${fmtCount(kept)}개는 가장 넓은 데가 이웃한 벽이나 개구부와 겹쳐, 절단 높이의 폭을 적었습니다.`] as ['warn', string]] : []),
];
/** 그릴 것이 없을 때, 천장 설비 그리기를 켜지 않았으면 덧붙일 말(78차 — 설비만 든 파일) */
export const CEILING_TIP = '천장의 설비만 든 파일이면 문서 메뉴의 「DXF에 천장 설비 그리기」를 켜고 다시 저장해 주세요.';
/** 치수에 대한 알림들: 치수 넣기를 켰으면 층 평면에는 벽 치수, 단면에는 층 높이(여러 장을 한 파일에 넣으면 둘 다 — 76차). 가장 가까운 값을 적은 것은 켜지 않아도(격자 치수) */
export const sizesText = (c: DrawingCounts, unit: ModelIndexData['lengthUnit']): ['info' | 'warn', string][] => [
  ...(c.walls ? wallsText(c.walls) : []),
  ...(c.facade ? facadeText(c.facade, unit) : []),
  ...(c.levels === undefined ? [] : levelsText(c.levels, unit)),
  ...(c.inner ? innerText(c.inner, unit) : []),
  ...(c.wide ? wideText(c.wide) : []),
  ...(c.tags ? tagsText(c.tags) : []),
  ...(c.marks === undefined ? [] : marksText(c.marks)),
  ...(c.types === undefined ? [] : typesText(c.types)),
  ...(c.frames === undefined ? [] : framesText(c.frames)),
  ...(c.decks === undefined ? [] : decksText(c.decks)),
  ...(c.interiors === undefined ? [] : interiorsText(c.interiors)),
  ...(c.stairs === undefined ? [] : stairMarksText(c.stairs)),
  ...(c.ways === undefined ? [] : waysText(c.ways)),
  ...(c.rough ? [['info', roughText(c.rough)] as ['info', string]] : []),
];
/** 만드는 동안 겹친 파일을 목록에서 뺐을 때(77차): 문과 방을 물을 워커가 없어 반쪽 도면이 된다 */
export const OVER_GONE = '도면을 만드는 동안 겹친 파일을 빼서 저장하지 않았습니다. 다시 저장해 주세요.';
/** 겹친 파일이 있을 때의 알림들(77차). far는 멀어서 넣지 않은 파일의 이름들, paper면 도면층이 없는 종이다 */
export const overText = ({ over }: DrawingCounts, far: readonly string[], paper = false): ['info' | 'warn', string][] => {
  const list = (names: readonly string[]): string => names.join(' · ');
  return [
    ...(over?.drawn.length ? [['info', paper ? `함께 그린 겹친 파일: ${list(over.drawn)}` : `겹친 파일 ${fmtCount(over.drawn.length)}개를 함께 그렸습니다. 그 파일의 도면층 이름은 「파일 이름$0$」으로 시작합니다.`] as ['info', string]] : []),
    ...(over?.bare.length ? [['info', `그릴 것이 없는 겹친 파일: ${list(over.bare)}`] as ['info', string]] : []),
    ...(over?.mute.length ? [['warn', `해석 기능이 멈춰 문 열림과 방의 글자, 위쪽의 파선을 넣지 못한 겹친 파일: ${list(over.mute)}`] as ['warn', string]] : []),
    ...(far.length ? [['warn', `아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${list(far)}`] as ['warn', string]] : []),
  ];
};
/** 도면 하나를 DXF로 저장한 뒤의 알림들(112차에 app.ts에서 옮김): 글자가 들지 않은 방, 나눠 그린 켜, 천장 설비, 치수, 겹친 파일 */
export const savedNotes = (c: DrawingCounts, unit: ModelIndexData['lengthUnit'], far: readonly string[] = []): ['info' | 'warn', string][] => [
  ...(c.tight ? [['warn', tightText(c.tight)] as ['warn', string]] : []),
  ...(c.split === undefined ? [] : [[c.whole ? 'warn' : 'info', layersText(c)] as ['info' | 'warn', string]]),
  ...(c.ceiling === undefined ? [] : ceilingText(c.ceiling)),
  ...sizesText(c, unit),
  ...overText(c, far),
];
/** 섹션 박스에서 자를 면을 고르는 메뉴 이름(18차) */
export const BOX_FACE_MENU = '자를 섹션 박스 면';
/**
 * 섹션 박스 면 메뉴 항목(18차): [면 번호(section.ts boxPlanes 차례 +x −x +y −y +z −z), 글]. 차례는 범위 입력 대화 상자처럼 X·Y·Z마다 최소·최대.
 * 앞·뒤·왼쪽·오른쪽은 3D 보기 표준 뷰의 이름 — 「앞」 뷰는 −Y 쪽에서 보므로 Y 최소 면이 앞
 */
export const BOX_FACES: readonly (readonly [number, string])[] = [
  [1, 'X 최소 면(왼쪽)'],
  [0, 'X 최대 면(오른쪽)'],
  [3, 'Y 최소 면(앞)'],
  [2, 'Y 최대 면(뒤)'],
  [5, 'Z 최소 면(아래)'],
  [4, 'Z 최대 면(위)'],
];

/** 모형 길이 단위(m 배율) → $INSUNITS 값(모르는 배율은 0 = 단위 없음) */
export function insUnits(toMetre: number): number {
  const table: [number, number][] = [
    [0.001, 4],
    [0.01, 5],
    [0.1, 14],
    [1, 6],
    [1000, 7],
    [0.0254, 1],
    [0.3048, 2],
    [0.9144, 10],
    [1609.344, 3],
    [1e-6, 13],
  ];
  for (const [k, code] of table) if (Math.abs(toMetre - k) <= k * 1e-6) return code;
  return 0;
}

/** 영국식 단위(in·ft·yd·mi)면 $MEASUREMENT 0, 아니면 1(미터법) */
function measurement(code: number): number {
  return code === 1 || code === 2 || code === 3 || code === 10 ? 0 : 1;
}

/** 좌표 소수 자리: 모형 단위로 10 µm까지(mm 2 · cm 3 · m 5 · in 4 · ft 5) */
export function coordDecimals(toMetre: number): number {
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  return Math.min(10, Math.max(0, Math.ceil(Math.log10(k / 1e-5) - 1e-9)));
}

/** 실수 값 글(지수 꼴 없이, 끝 0은 지우되 소수점 한 자리는 둠 — 「1200.0」, 반올림해 0이면 「0.0」) */
export function dxfReal(v: number, dec: number): string {
  const s = (Math.abs(v) < 0.5 * 10 ** -dec ? 0 : v).toFixed(dec);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '.0') : `${s}.0`;
}

/** 글이 읽히는 쪽의 단위 벡터(돌리지 않은 글과 90도는 꼭 맞는 수) */
function turnOf(l: TextLine): [number, number] {
  if (!l.turn) return [1, 0];
  const a = (l.turn * Math.PI) / 180;
  return l.turn === 90 ? [0, 1] : [Math.cos(a), Math.sin(a)];
}

/** 도면층 이름: ASCII 글자·숫자·_·- 밖은 _(빈 이름은 「0」 도면층 — 호출하는 쪽이 정함) */
export function layerName(s: string): string {
  return s.replace(/[^A-Za-z0-9_-]/g, '_');
}

/** 흔한 건축 클래스의 도면층 색(AutoCAD 색 번호). 나머지는 LAYER_COLORS를 차례로 */
const CLASS_COLORS: Record<string, number> = {
  IfcWall: 7,
  IfcWallStandardCase: 7,
  IfcColumn: 1,
  IfcStair: 2,
  IfcStairFlight: 2,
  IfcDoor: 3,
  IfcWindow: 4,
  IfcCurtainWall: 4,
  IfcBeam: 6,
  IfcSlab: 8,
};
const LAYER_COLORS = [5, 30, 40, 140, 200, 210, 9, 6, 2];

/** 너머 모서리·해치 도면층 꼬리(19차 — 맨 위 주석 「도면층」)와 그 색·선가중치(100분의 1 mm, −3 = 기본값) */
export const BEYOND_LAYER = '-MBND';
export const HATCH_LAYER = '-PATT';
/** 문 열림·절단 높이 위 도면층 꼬리(20차) */
export const SWING_LAYER = '-SWNG';
export const OVERHEAD_LAYER = '-OVHD';
/** 계단 오름 화살표 도면층 꼬리(22차) */
export const CLIMB_LAYER = '-SYMB';
/** 천장 설비의 겉선과, 그 가운데 다른 설비에 가려진 데의 도면층 꼬리(78차) */
export const CEILING_LAYER = '-CLNG';
export const UNDER_LAYER = '-CLNG-HIDN';
/** 방 글자 도면층 꼬리(36차) */
export const ROOM_LAYER = '-IDEN';
/** 격자 축선 도면층 꼬리(37차) */
export const GRID_LAYER = '-GRID';
/** 격자 치수 도면층 꼬리(38차) */
export const DIM_LAYER = '-DIMS';
/** 켜와 켜 사이의 선 도면층 꼬리(71차) */
export const LAYER_LAYER = '-LAYR';
/** 앞 판과 달라진 곳의 구름 · 번호 · 빠진 것(90차)의 도면층 이름과 색 · 선가중치 · 선 종류 */
export const CHANGE_LAYERS = { cloud: ['A-ANNO-REVC', 1, 35, 'Continuous'], number: ['A-ANNO-REVS', 1, 18, 'Continuous'], lost: ['A-ANNO-REVC-DEMO', 1, 18, 'DASHED'] } as const;
/** 재질마다의 해치 색(71차): 회색과 옅은 색들. AutoCAD 색 번호의 끝자리 1이 같은 색조의 옅은 색이라는 것은 흔히 알려진 표에서 옮겼고 원문은 읽지 않았다 */
const HATCH_COLORS = [9, 11, 31, 51, 71, 91, 111, 131, 151, 171, 191, 211, 231];
/** 꼬리마다 색·선가중치·선 종류(꼬리가 없으면 단면선 — 클래스 색·기본 선가중치·실선) */
const TAILS: readonly (readonly [string, number, number, string])[] = [
  [BEYOND_LAYER, 8, 13, 'Continuous'],
  [HATCH_LAYER, 9, -3, 'Continuous'],
  [SWING_LAYER, 3, 13, 'Continuous'],
  [OVERHEAD_LAYER, 8, 13, 'DASHED'],
  [CLIMB_LAYER, 2, 13, 'Continuous'],
  [ROOM_LAYER, 7, -3, 'Continuous'],
  [GRID_LAYER, 1, 13, 'CENTER'],
  [DIM_LAYER, 3, 13, 'Continuous'],
  [LAYER_LAYER, 8, 13, 'Continuous'],
  [CEILING_LAYER, 5, 18, 'Continuous'],
  [UNDER_LAYER, 8, 13, 'DASHED'],
];
/** 입면도의 선가중치(1/100 mm — 105차): 땅을 자른 선, 윤곽, 보이는 선. 종이(sheet.ts)와 같다. 도면층을 더하지 않고 도형마다 적는다: 받은 사람이 클래스마다 켜고 끄는 것은 그대로다 */
const FACADE_WEIGHTS = { cut: 50, rim: 35, seen: 18 } as const;
/** 겹친 파일에서 온 것도 색을 바꾸지 않는 꼬리: 방 · 격자 · 치수의 글과 선 */
const NOTES = [ROOM_LAYER, GRID_LAYER, DIM_LAYER];
/** 파선의 그음 한 토막이 실제로 차지할 길이(m) */
const DASH_METRES = 0.254;
const layerOf = (cls: string, tail = ''): string => (layerName(cls) || '0') + tail;
/** 재질 이름을 도면층 이름에 쓸 수 있게(71차 — 맨 위 주석 「켜」): 쓰지 못하는 글자는 _, 이어진 빈칸은 하나, 길이는 120자까지 */
export const matWord = (s: string): string =>
  [...s.replace(/[\s\x00-\x1f\x7f]+/g, ' ').replace(/[<>/\\":;?*|,=`'^%]/g, '_').trim()].slice(0, 120).join('').trim() || '_';
/** 겹친 파일마다의 색조(77차 — AutoCAD 색 번호의 열 자리. 끝자리 0은 또렷하고 1은 옅고 2는 어둡다는 것도 위의 표에서 옮겼다). 클래스의 색과 겹치지 않는 것만 */
const FILE_HUES = [20, 160, 100, 220, 60, 190, 120, 240];
/** 겹친 파일(차례 1부터)의 또렷한 색 */
export const fileHue = (file: number): number => FILE_HUES[(file - 1) % FILE_HUES.length]!;
/** 겹친 파일마다 도면층 이름의 앞에 붙일 글(77차 — 맨 위 주석 「겹친 파일」). 바꾼 뒤 이름이 같아지면 -2 · -3 */
export function fileTags(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const word = [...matWord(name.replace(/\.(ifczip|ifc|zip)$/i, ''))].slice(0, 60).join('').trim();
    let own = word;
    for (let n = 2; used.has(own.toUpperCase()); n++) own = `${word}-${n}`;
    used.add(own.toUpperCase());
    return `${dxfText(own)}$0$`;
  });
}
/** 도형의 도면층 이름을 짓는 함수: 겹친 파일의 것이면 앞에 그 파일의 글을 */
function namer(cut: PlanCut): (e: { id: ExpressId; layer: string }, tail?: string) => string {
  const tags = fileTags(cut.files ?? []);
  return (e, tail) => (tags[fileOf(e.id) - 1] ?? '') + layerOf(e.layer, tail);
}
/** 도면에 있는 재질의 이름들 */
const matsIn = (cut: PlanCut): string[] => [...new Set((cut.fills ?? []).flatMap((e) => (e.mat === undefined ? [] : [e.mat])))].sort();
/** 재질마다의 해치 도면층 꼬리와 색 */
export type HatchLayers = ReadonlyMap<string, { tail: string; color: number }>;
/** 재질마다의 해치 도면층 꼬리(-PATT-<이름>)와 색. 색은 이름에서 고르고 겹치면 다음 것(재질이 색보다 많으면 겹친다). names는 차례대로 놓은 것 */
export function hatchLayers(names: readonly string[]): HatchLayers {
  const out = new Map<string, { tail: string; color: number }>();
  const used = new Set<string>();
  const taken = new Set<number>();
  for (const name of names) {
    let at = [...name].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 65_521, 7) % HATCH_COLORS.length;
    if (taken.size === HATCH_COLORS.length) taken.clear();
    while (taken.has(at)) at = (at + 1) % HATCH_COLORS.length;
    taken.add(at);
    const word = matWord(name);
    let own = word;
    for (let n = 2; used.has(own.toUpperCase()); n++) own = `${word}-${n}`;
    used.add(own.toUpperCase());
    out.set(name, { tail: `${HATCH_LAYER}-${dxfText(own)}`, color: HATCH_COLORS[at]! });
  }
  return out;
}
/** PlanCut의 도형이 놓일 도면층 이름들과, 겹친 파일의 것이면 그 파일의 차례(그리는 차례 — 해치 · 너머 · 절단 높이 위 · 문 열림 · 계단 오름 · 켜 사이의 선 · 단면선) */
function layersOf(cut: PlanCut, mats = hatchLayers(matsIn(cut))): Map<string, number> {
  const nameOf = namer(cut);
  const all: [ExpressId, string][] = [];
  const add = (list: readonly { id: ExpressId; layer: string }[] | undefined, tail?: string): void => {
    for (const e of list ?? []) all.push([e.id, nameOf(e, tail)]);
  };
  for (const e of cut.fills ?? []) add([e], e.mat === undefined ? HATCH_LAYER : mats.get(e.mat)!.tail);
  add(cut.seams, LAYER_LAYER);
  add(cut.beyond, BEYOND_LAYER);
  add(cut.overhead, OVERHEAD_LAYER);
  add(cut.swings, SWING_LAYER);
  add(cut.climbs, CLIMB_LAYER);
  add(cut.elements);
  add(cut.ceiling?.filter((e) => e.under.length), UNDER_LAYER);
  add(cut.ceiling?.filter((e) => e.lines.length), CEILING_LAYER);
  add(cut.rooms, ROOM_LAYER);
  add(cut.grids, GRID_LAYER);
  add(cut.grids?.filter((e) => e.tags.length), ROOM_LAYER);
  add(cut.grids?.filter((e) => e.dims), DIM_LAYER);
  if (cut.dims) all.push([0, layerOf(cut.dims.layer, DIM_LAYER)]);
  if (cut.inner) all.push([0, layerOf(cut.inner.layer, DIM_LAYER)]);
  add(cut.tags, DIM_LAYER);
  add(cut.signs, ROOM_LAYER);
  if (cut.levels) all.push([0, layerOf(cut.levels.layer, ROOM_LAYER)]);
  return new Map(all.map(([id, name]) => [name, fileOf(id)]));
}

/** 방 글자의 글자 모양 이름 */
const ROOM_STYLE = 'Room';

/**
 * TEXT의 글(36차): 줄바꿈 등 제어 글자는 빈칸으로, ASCII 밖은 \U+XXXX로. AutoCAD가 달리 읽는 글(「%%」 특수 글자, 「\U+」·「\M+」, 「^」)은 적힌 그대로 보이게 바꾼다
 * (「%%%」가 % 하나, 「^ 」가 ^ — OpenCAD DWG 앱 tagwriter.ts caret)
 */
export function dxfText(s: string): string {
  const u = (c: string): string => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  return s
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/%{2,}/g, (m) => '%%%'.repeat(m.length))
    .replace(/\\(?=[UM]\+)/gi, u)
    .replace(/\^/g, '^ ')
    .replace(/[^\x20-\x7e]/g, u);
}

/** 이 파일에 쓰는 클래스 객체(CLASSES 절 — 맨 위 주석): DXF 이름 · C++ 이름 */
const CLASSES = [
  ['ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault'],
  ['ACDBPLACEHOLDER', 'AcDbPlaceHolder'],
  ['LAYOUT', 'AcDbLayout'],
] as const;

/**
 * 층 평면·단면 단면선(19차: 해치·너머 모서리도) → DXF 글. toMetre: 모형 길이 단위의 m 배율($INSUNITS·$MEASUREMENT와 소수 자리, 배치의 용지 단위).
 * 도면층은 「0」과 도형이 있는 도면층(이름 차례), 도형은 해치 · 너머 모서리 · 절단 높이 위 · 문 열림 · 계단 오름 · 단면선 차례로 요소 차례(같은 요소의 선은 이은 차례).
 * 절 차례는 HEADER · CLASSES · TABLES · BLOCKS · ENTITIES · OBJECTS · EOF
 */
export function planDxf(cut: PlanCut, toMetre: number): string {
  const doc = dxfDoc(toMetre, hatchLayers(matsIn(cut)));
  doc.look(cut);
  doc.tables();
  doc.blocks();
  doc.section('ENTITIES', () => doc.drawing(cut));
  doc.objects();
  return doc.parts().join('');
}

/** 배치 하나(87차 — dxfset.ts): 이름(DXF에 적을 글)과 용지(종이의 mm)와 그 이름 */
export interface DxfTab {
  name: string;
  w: number;
  h: number;
  media: string;
}
/** 도형의 색(AutoCAD 색 번호)과 선가중치(100분의 1 mm). 없으면 도면층의 것 */
export interface DxfLook {
  color?: number;
  weight?: number;
}
/** 도형의 클래스와 상관없이 따로 둔 도면층: 인쇄하지 않는 것(mute), 파선인 것(dash — 90차) */
type OwnLayer = Required<DxfLook> & { mute?: true; dash?: true };
export type DxfDoc = ReturnType<typeof dxfDoc>;
/**
 * DXF 하나를 적는 것들(17차 planDxf를 87차에 나눔). 핸들은 부르는 차례대로 나눠 준다. 표에 적을 것(도면층 · 선 종류 · 글자 모양 · 범위)은 look으로 모은다.
 * set이면 여러 도면과 배치를 담는 파일이다(87차): 빈 Layout1 대신 tab으로 배치를, leaf로 도면을 하나씩 더하고 close로 마친다. 도형을 먼저 적어 Blob에 내려놓고 표는 나중에 적으므로 도면을 모두 들고 있지 않는다.
 * 첫 배치가 *Paper_Space이고 다음부터 *Paper_Space0 · *Paper_Space1 …이다
 */
export function dxfDoc(toMetre: number, mats: HatchLayers, set = false) {
  const dec = coordDecimals(toMetre);
  const r = (v: number): string => dxfReal(v, dec);
  let body: string[] = [];
  /** 이미 적은 토막들 */
  let done: (string | Blob)[] = [];
  const flush = (): void => {
    if (body.length) done.push(`${body.join('\r\n')}\r\n`);
    body = [];
  };
  const put = (code: number, value: string | number): void => void body.push(String(code).padStart(3), String(value));
  let next = 1;
  const handle = (): string => (next++).toString(16).toUpperCase();
  /** 표 머리(5 핸들 · 330 0 · 100 AcDbSymbolTable · 70 항목 수) — 표 핸들을 돌려준다 */
  const table = (name: string, count: number): string => {
    const h = handle();
    put(0, 'TABLE');
    put(2, name);
    put(5, h);
    put(330, 0);
    put(100, 'AcDbSymbolTable');
    put(70, count);
    return h;
  };
  /**
   * 표 항목 머리(핸들 — DIMSTYLE만 105 · 330 그 표 · 100 AcDbSymbolTableRecord · 100 하위 표지 · 2 이름 · 70 0) — 항목 핸들을 돌려준다.
   * BLOCK_RECORD는 70을 두지 않는다(R2000 — 부르는 쪽이 340을 잇는다. 맨 위 주석)
   */
  const record = (type: string, owner: string, marker: string, name: string, code = 5, h = handle()): string => {
    put(0, type);
    put(code, h);
    put(330, owner);
    put(100, 'AcDbSymbolTableRecord');
    put(100, marker);
    put(2, name);
    if (type !== 'BLOCK_RECORD') put(70, 0);
    return h;
  };
  /** 주인 owner의 반응자 묶음(102 {ACAD_REACTORS · 330 · 102 })과 주인 330 — 사전에 든 객체(18차) */
  const owned = (owner: string): void => {
    put(102, '{ACAD_REACTORS');
    put(330, owner);
    put(102, '}');
    put(330, owner);
  };
  // OBJECTS 절의 핸들은 먼저 잡는다(BLOCK_RECORD 340이 LAYOUT 객체를 가리킨다 — 18차)
  const root = handle();
  const group = handle();
  const layoutDict = handle();
  const modelLayout = handle();
  const tabs: (DxfTab & { view: string })[] = [];
  const paperLayouts = set ? [] : [handle()];
  const mlineDict = handle();
  const mlineStandard = handle();
  const plotSettingsDict = handle();
  const plotStyleDict = handle();
  const plotStyleNormal = handle();

  const metric = measurement(insUnits(toMetre)) === 1;
  const dash = metric ? 12.7 : 0.5;
  /** 공간의 BLOCK_RECORD(0 모형, 1부터 배치) */
  const spaces: string[] = [];
  const space = (i: number): string => (spaces[i] ??= handle());
  const owners = new Map<string, number>();
  /** 재질마다의 해치 도면층의 색(이름이 다른 꼬리로 끝나는 재질도 있다) */
  const tints = new Map<string, number>();
  /** 배치에 쓰는 도면층: 이름과 색 · 선가중치, 인쇄하지 않는지 */
  const own = new Map<string, OwnLayer>();
  /** 쓰는 선 종류와 글자 모양, 도면들의 범위와 높이 */
  const uses = { dashed: false, chain: false, text: set };
  let b: [number, number, number, number] | null = null;
  let z = '0.0';
  /** 처음 여는 뷰포트(VPORT *ACTIVE) */
  let vport = '';
  /** 도면을 옮겨 적을 거리 */
  let [dx, dy] = [0, 0];
  /** 도형을 적고 있는 공간과, 배치면 그 이름 */
  let [here, tab] = [0, ''];
  const x = (v: number): string => r(v + dx);
  const y = (v: number): string => r(v + dy);

  const look = (cut: PlanCut, by: readonly [number, number] = [0, 0]): void => {
    const nameOf = namer(cut);
    // 표에는 겹친 파일의 이름이 없어 도면층도 처음 연 파일의 것이다
    for (const [name, file] of layersOf(cut, mats)) owners.set(name, set && !cut.files ? 0 : file);
    for (const e of cut.fills ?? []) if (e.mat !== undefined) tints.set(nameOf(e, mats.get(e.mat)!.tail), e.look?.color ?? mats.get(e.mat)!.color);
    for (const [key, on] of [['cloud', cut.clouds?.length], ['number', cut.clouds?.length], ['lost', cut.lost?.length]] as const)
      if (on) ((l) => own.set(l[0], { color: l[1], weight: l[2], ...(l[3] === 'DASHED' ? { dash: true } : {}) }))(CHANGE_LAYERS[key]);
    uses.dashed ||= !!cut.overhead?.length || !!cut.ceiling?.some((e) => e.under.length) || !!cut.lost?.length;
    uses.chain ||= !!cut.grids?.length;
    uses.text ||= !!(cut.rooms?.length || cut.dims || cut.inner || cut.tags || cut.signs || cut.levels || cut.clouds?.length || cut.grids?.some((e) => e.tags.length || e.dims));
    if (cut.bounds) growBounds((b ??= [Infinity, Infinity, -Infinity, -Infinity]), cut.bounds.map((v, i) => v + by[i % 2]!));
    if (!set) z = r(cut.z);
  };

  const tables = (): void => {
    const layers = [...owners.keys()].filter((n) => n !== '0').sort();
    const [x0, y0, x1, y1] = b ?? [0, 0, 0, 0];
    put(0, 'SECTION');
    put(2, 'CLASSES');
    for (const [name, cpp] of CLASSES) {
      put(0, 'CLASS');
      put(1, name);
      put(2, cpp);
      put(3, 'ObjectDBX Classes');
      put(90, 0);
      put(280, 0);
      put(281, 0);
    }
    put(0, 'ENDSEC');
    put(0, 'SECTION');
    put(2, 'TABLES');
    // 뷰포트: 처음 열 때 도면 범위 가운데를 범위보다 조금 크게 본다(41 = 화면 가로세로 비)
    let t = table('VPORT', 1);
    vport = record('VPORT', t, 'AcDbViewportTableRecord', '*ACTIVE');
    const aspect = 1.5;
    const span = Math.max(y1 - y0, (x1 - x0) / aspect);
    put(10, '0.0');
    put(20, '0.0');
    put(11, '1.0');
    put(21, '1.0');
    put(12, r((x0 + x1) / 2));
    put(22, r((y0 + y1) / 2));
    put(40, r(span > 0 ? span * 1.1 : 1));
    put(41, dxfReal(aspect, 1));
    put(0, 'ENDTAB');
    // 선 종류(도면층 표보다 앞): ByBlock · ByLayer · 실선 · 파선(절단 높이 위를 그릴 때만 — 20차)
    // 이름 · 설명 · 무늬(그음 +, 띔 −). 쓰는 것만 둔다
    const patterns = [
      ...(uses.dashed ? [['DASHED', 'Dashed __ __ __ __ __ __ __ __ __ __ __ __ __ _', [dash, -dash / 2]]] : []),
      ...(uses.chain ? [['CENTER', 'Center ____ _ ____ _ ____ _ ____ _ ____ _ ____', [dash * 2.5, -dash / 2, dash / 2, -dash / 2]]] : []),
    ] as [string, string, number[]][];
    t = table('LTYPE', 3 + patterns.length);
    for (const [name, text] of [['ByBlock', ''], ['ByLayer', ''], ['Continuous', 'Solid line']] as const) {
      record('LTYPE', t, 'AcDbLinetypeTableRecord', name);
      put(3, text);
      put(72, 65);
      put(73, 0);
      put(40, '0.0');
    }
    for (const [name, text, marks] of patterns) {
      record('LTYPE', t, 'AcDbLinetypeTableRecord', name);
      put(3, text);
      put(72, 65);
      put(73, marks.length);
      put(40, dxfReal(marks.reduce((n, v) => n + Math.abs(v), 0), 4));
      for (const v of marks) {
        put(49, dxfReal(v, 4));
        put(74, 0);
      }
    }
    put(0, 'ENDTAB');
    // 도면층: 「0」과 클래스별
    t = table('LAYER', layers.length + 1 + own.size);
    let spare = 0;
    for (const name of ['0', ...layers]) {
      record('LAYER', t, 'AcDbLayerTableRecord', name);
      const tint = tints.get(name);
      const tail = tint === undefined ? TAILS.find(([end]) => name.endsWith(end)) : ([name, tint, -3, 'Continuous'] as const);
      const file = owners.get(name);
      const hue = file && tint === undefined && !NOTES.includes(tail?.[0] ?? '') ? fileHue(file) + (!tail || tail[0] === CEILING_LAYER ? 0 : tail[0] === HATCH_LAYER ? 1 : 2) : 0;
      put(62, hue || (tail ? tail[1] : name === '0' ? 7 : (CLASS_COLORS[name] ?? LAYER_COLORS[spare++ % LAYER_COLORS.length]!)));
      put(6, tail ? tail[3] : 'Continuous');
      put(370, tail ? tail[2] : -3);
      put(390, plotStyleNormal);
    }
    for (const [name, { color, weight, mute, dash }] of own) {
      record('LAYER', t, 'AcDbLayerTableRecord', name);
      put(62, color);
      put(6, dash ? 'DASHED' : 'Continuous');
      if (mute) put(290, 0);
      put(370, weight);
      put(390, plotStyleNormal);
    }
    put(0, 'ENDTAB');
    // 글자 모양 Standard(높이 0 = 정하지 않음, 너비 비 1, 글꼴 txt)
    const styles = [['Standard', 'txt'], ...(uses.text ? [[ROOM_STYLE, 'arial.ttf']] : [])] as [string, string][];
    t = table('STYLE', styles.length);
    for (const [name, font] of styles) {
      record('STYLE', t, 'AcDbTextStyleTableRecord', name);
      put(40, '0.0');
      put(41, '1.0');
      put(50, '0.0');
      put(71, 0);
      put(42, '2.5');
      put(3, font);
    }
    put(0, 'ENDTAB');
    // 빈 뷰·UCS 표
    for (const name of ['VIEW', 'UCS']) {
      table(name, 0);
      put(0, 'ENDTAB');
    }
    t = table('APPID', 1);
    record('APPID', t, 'AcDbRegAppTableRecord', 'ACAD');
    put(0, 'ENDTAB');
    t = table('DIMSTYLE', 1);
    record('DIMSTYLE', t, 'AcDbDimStyleTableRecord', 'Standard', 105);
    put(0, 'ENDTAB');
    // 블록 기록: 모형 공간·도면 공간(340 = 그 공간의 배치 — 18차)
    t = table('BLOCK_RECORD', 1 + paperLayouts.length);
    [modelLayout, ...paperLayouts].forEach((layout, i) => {
      record('BLOCK_RECORD', t, 'AcDbBlockTableRecord', spaceName(i), 5, space(i));
      put(340, layout);
    });
    put(0, 'ENDTAB');
    put(0, 'ENDSEC');
  };

  /** 블록: 공간마다의 BLOCK·ENDBLK. 모형 공간과 첫 배치의 도형은 ENTITIES 절에 있어 속이 비었고, 다음 배치들의 도형(inside — 배치의 차례)은 그 속에 적는다(87차) */
  const blocks = (inside?: (i: number) => void): void => {
    put(0, 'SECTION');
    put(2, 'BLOCKS');
    for (let i = 0; i <= paperLayouts.length; i++) {
      const [name, owner, inPaper] = [spaceName(i), space(i), i > 0];
      put(0, 'BLOCK');
      put(5, handle());
      put(330, owner);
      put(100, 'AcDbEntity');
      if (inPaper) put(67, 1);
      put(8, '0');
      put(100, 'AcDbBlockBegin');
      put(2, name);
      put(70, 0);
      put(10, '0.0');
      put(20, '0.0');
      put(30, '0.0');
      put(3, name);
      put(1, '');
      if (i > 1) inside?.(i);
      put(0, 'ENDBLK');
      put(5, handle());
      put(330, owner);
      put(100, 'AcDbEntity');
      if (inPaper) put(67, 1);
      put(8, '0');
      put(100, 'AcDbBlockEnd');
    }
    put(0, 'ENDSEC');
  };

  /** 도형 머리(핸들 · 주인 · 도면층 · 하위 표지. 배치의 것이면 67 1과 배치의 이름 410). 핸들을 돌려준다 */
  const entity = (type: string, layer: string, marker: string, { color, weight }: DxfLook = {}): string => {
    const h = handle();
    put(0, type);
    put(5, h);
    put(330, space(here));
    put(100, 'AcDbEntity');
    if (here) {
      put(67, 1);
      put(410, tab);
    }
    put(8, layer);
    if (color !== undefined) put(62, color);
    if (weight !== undefined) put(370, weight);
    put(100, marker);
    return h;
  };
  const vertices = (p: readonly number[]): void => {
    for (let i = 0; i + 1 < p.length; i += 2) {
      put(10, x(p[i]!));
      put(20, y(p[i + 1]!));
    }
  };
  /** flag: LWPOLYLINE의 70에 더할 비트(128 = 선 무늬를 꼭짓점마다 다시 시작하지 않음) */
  const draw = (l: PlanLine, layer: string, flag = 0, how?: DxfLook): void => {
    const p = l.points;
    if (p.length === 4 && !l.closed) {
      entity('LINE', layer, 'AcDbLine', how);
      put(10, x(p[0]!));
      put(20, y(p[1]!));
      put(30, z);
      put(11, x(p[2]!));
      put(21, y(p[3]!));
      put(31, z);
      return;
    }
    entity('LWPOLYLINE', layer, 'AcDbPolyline', how);
    put(90, p.length / 2);
    put(70, (l.closed ? 1 : 0) + flag);
    put(38, z);
    vertices(p);
  };
  /** 단색 채움: 바깥 고리와 구멍들 */
  const hatch = (region: readonly (readonly number[])[], layer: string, how?: DxfLook): void => {
    entity('HATCH', layer, 'AcDbHatch', how);
    put(10, '0.0');
    put(20, '0.0');
    put(30, z);
    put(210, '0.0');
    put(220, '0.0');
    put(230, '1.0');
    put(2, 'SOLID');
    put(70, 1);
    put(71, 0);
    put(91, region.length);
    region.forEach((p, i) => {
      put(92, i ? 18 : 3);
      put(72, 0);
      put(73, 1);
      put(93, p.length / 2);
      vertices(p);
      put(97, 0);
    });
    put(75, 0);
    put(76, 1);
    put(98, 0);
  };
  /** 글 한 줄: 가운데(left면 왼쪽 끝의 가운데 높이)에 맞춘다 */
  const write = (l: TextLine, layer: string): void => {
    entity('TEXT', layer, 'AcDbText');
    // 왼쪽 아래 점: 가운데에서 읽는 쪽으로 너비의 반, 그 위쪽으로 높이의 반을 뺀다
    const [c, s] = turnOf(l);
    put(10, x(l.x - (l.width * c - l.height * s) / 2));
    put(20, y(l.y - (l.width * s + l.height * c) / 2));
    put(30, z);
    put(40, r(l.height));
    put(1, dxfText(l.text));
    if (l.turn) put(50, dxfReal(l.turn, 9));
    put(7, ROOM_STYLE);
    put(72, l.left ? 0 : 1);
    put(11, x(l.left ? l.x - l.width / 2 : l.x));
    put(21, y(l.y));
    put(31, z);
    put(100, 'AcDbText');
    put(73, 2);
  };
  /** 도면 하나를 by만큼 옮겨 모형 공간에. 도면층은 look으로 먼저 모은다 */
  const drawing = (cut: PlanCut, by: readonly [number, number] = [0, 0]): void => {
    [dx, dy] = by;
    const nameOf = namer(cut);
    const grids = cut.grids ?? [];
    for (const e of cut.fills ?? []) {
      const own = nameOf(e, e.mat === undefined ? HATCH_LAYER : mats.get(e.mat)!.tail);
      if (e.look?.strokes.length) for (const points of e.look.strokes) draw({ points, closed: false }, own);
      else for (const region of e.regions) hatch(region, own);
    }
    for (const e of cut.beyond ?? []) for (const l of e.lines) draw(l, nameOf(e, BEYOND_LAYER), 0, cut.facade && { weight: FACADE_WEIGHTS[l.rim ? 'rim' : 'seen'] });
    for (const e of cut.overhead ?? []) for (const l of e.lines) draw(l, nameOf(e, OVERHEAD_LAYER));
    for (const e of cut.swings ?? []) {
      for (const l of (e.marks ?? []).flat()) draw(l, nameOf(e, SWING_LAYER));
      for (const l of e.leaves) {
        const layer = nameOf(e, SWING_LAYER);
        draw({ points: [...l.hinge, ...l.tip], closed: false }, layer);
        entity('ARC', layer, 'AcDbCircle');
        put(10, x(l.hinge[0]));
        put(20, y(l.hinge[1]));
        put(30, z);
        put(40, r(l.radius));
        put(100, 'AcDbArc');
        put(50, dxfReal(l.from, 6));
        put(51, dxfReal(l.to, 6));
      }
    }
    for (const e of cut.climbs ?? []) for (const l of e.lines) draw(l, nameOf(e, CLIMB_LAYER));
    for (const e of cut.seams ?? []) for (const l of e.lines) draw(l, nameOf(e, LAYER_LAYER));
    for (const e of cut.elements) for (const l of e.lines) draw(l, nameOf(e), 0, cut.facade && { weight: FACADE_WEIGHTS.cut });
    for (const e of cut.ceiling ?? []) for (const l of e.under) draw(l, nameOf(e, UNDER_LAYER));
    for (const e of cut.ceiling ?? []) for (const l of e.lines) draw(l, nameOf(e, CEILING_LAYER));
    for (const e of grids) for (const l of e.lines) draw(l, nameOf(e, GRID_LAYER), 128);
    for (const e of grids) for (const l of e.leads ?? []) draw(l, nameOf(e, ROOM_LAYER));
    for (const e of grids) for (const l of e.dims?.lines ?? []) draw(l, nameOf(e, DIM_LAYER));
    for (const l of cut.dims?.lines ?? []) draw(l, layerOf(cut.dims!.layer, DIM_LAYER));
    for (const l of cut.inner?.lines ?? []) draw(l, layerOf(cut.inner!.layer, DIM_LAYER));
    for (const e of cut.tags ?? []) for (const l of e.lines) draw(l, nameOf(e, DIM_LAYER));
    for (const l of cut.levels?.lines ?? []) draw(l, layerOf(cut.levels!.layer, ROOM_LAYER));
    for (const e of cut.signs ?? []) for (const l of e.lines) draw(l, nameOf(e, ROOM_LAYER));
    const texts: [string, TextLine[]][] = [
      ...(cut.rooms ?? []).map((e): [string, TextLine[]] => [nameOf(e, ROOM_LAYER), e.lines]),
      ...grids.map((e): [string, TextLine[]] => [nameOf(e, ROOM_LAYER), e.tags]),
      ...grids.map((e): [string, TextLine[]] => [nameOf(e, DIM_LAYER), e.dims?.texts ?? []]),
      ...(cut.dims ? [[layerOf(cut.dims.layer, DIM_LAYER), cut.dims.texts] as [string, TextLine[]]] : []),
      ...(cut.inner ? [[layerOf(cut.inner.layer, DIM_LAYER), cut.inner.texts] as [string, TextLine[]]] : []),
      ...(cut.tags ?? []).map((e): [string, TextLine[]] => [nameOf(e, DIM_LAYER), e.texts]),
      ...(cut.levels ? [[layerOf(cut.levels.layer, ROOM_LAYER), cut.levels.texts] as [string, TextLine[]]] : []),
      ...(cut.signs ?? []).map((e): [string, TextLine[]] => [nameOf(e, ROOM_LAYER), e.texts]),
    ];
    for (const [layer, list] of texts) for (const l of list) write(l, layer);
    // 앞 판과 달라진 곳(90차)이 맨 위다
    for (const l of cut.lost ?? []) draw(l, CHANGE_LAYERS.lost[0]);
    for (const c of cut.clouds ?? []) c.lines.forEach((l, i) => draw(l, CHANGE_LAYERS[i < c.lines.length - 1 ? 'cloud' : 'number'][0]));
    for (const c of cut.clouds ?? []) write(c.text, CHANGE_LAYERS.number[0]);
    [dx, dy] = [0, 0];
  };

  const objects = (): void => {
    // 객체: 루트 사전 안에 빈 ACAD_GROUP·ACAD_PLOTSETTINGS와 ACAD_LAYOUT(배치 Model·Layout1 — 18차)·ACAD_MLINESTYLE·ACAD_PLOTSTYLENAME 사전(19차)
    put(0, 'SECTION');
    put(2, 'OBJECTS');
    /** 사전(281 1 = 같은 이름은 있는 것을 둠). 루트(주인 0)만 반응자가 없다. fallback은 기본값이 있는 사전의 기본 객체 */
    const dictionary = (h: string, owner: string, entries: readonly (readonly [string, string])[], fallback?: string): void => {
      put(0, fallback ? 'ACDBDICTIONARYWDFLT' : 'DICTIONARY');
      put(5, h);
      if (owner === '0') put(330, 0);
      else owned(owner);
      put(100, 'AcDbDictionary');
      put(281, 1);
      for (const [name, ref] of entries) {
        put(3, name);
        put(350, ref);
      }
      if (!fallback) return;
      put(100, 'AcDbDictionaryWithDefault');
      put(340, fallback);
    };
    dictionary(root, '0', [
      ['ACAD_GROUP', group],
      ['ACAD_LAYOUT', layoutDict],
      ['ACAD_MLINESTYLE', mlineDict],
      ['ACAD_PLOTSETTINGS', plotSettingsDict],
      ['ACAD_PLOTSTYLENAME', plotStyleDict],
    ]);
    dictionary(group, root, []);
    dictionary(layoutDict, root, [
      ['Model', modelLayout],
      ...paperLayouts.map((h, i): [string, string] => [tabs[i]?.name ?? 'Layout1', h]),
    ]);
    const far = dxfReal(1e20, dec);
    const [x0, y0, x1, y1] = b ?? [0, 0, 0, 0];
    for (const [at, h] of [modelLayout, ...paperLayouts].entries()) {
      const isModel = at === 0;
      const page = isModel ? undefined : tabs[at - 1];
      put(0, 'LAYOUT');
      put(5, h);
      owned(layoutDict);
      // 페이지 설정: 플롯 장치 없음, 여백 없는 A3(미터법) · ANSI A(영국식) 용지, 1:1(OpenCAD DWG 앱 새 도면 꼴 — 맨 위 주석)
      put(100, 'AcDbPlotSettings');
      put(1, '');
      put(2, 'none_device');
      put(4, page?.media ?? (metric ? 'ISO_full_bleed_A3_(420.00_x_297.00_MM)' : 'ANSI_full_bleed_A_(11.00_x_8.50_Inches)'));
      put(6, '');
      for (const code of [40, 41, 42, 43]) put(code, '0.0');
      put(44, page ? dxfReal(page.w, 4) : metric ? '420.0' : '279.4');
      put(45, page ? dxfReal(page.h, 4) : metric ? '297.0' : '215.9');
      for (const code of [46, 47, 48, 49, 140, 141]) put(code, '0.0');
      put(142, '1.0');
      put(143, '1.0');
      put(70, isModel ? 1712 : 688);
      // 배치를 둔 파일의 종이는 모형의 단위와 상관없이 mm로 적는다(87차)
      put(72, metric || page ? 1 : 0);
      put(73, 0);
      put(74, isModel ? 0 : 5);
      put(7, '');
      put(75, isModel ? 0 : 16);
      put(100, 'AcDbLayout');
      put(1, isModel ? 'Model' : (page?.name ?? 'Layout1'));
      // 1은 종이에서의 크기로 선 무늬를 맞추는 것($PSLTSCALE). 배치를 둔 파일은 $LTSCALE을 도면의 축척에 맞춰 두어 끈다
      put(70, page ? 0 : 1);
      put(71, at);
      // 한계: 용지 크기(Model 미터법 420 × 297 · 영국식 12 × 9, Layout1 영국식 11 × 8.5)
      put(10, '0.0');
      put(20, '0.0');
      put(11, page ? dxfReal(page.w, 4) : metric ? '420.0' : isModel ? '12.0' : '11.0');
      put(21, page ? dxfReal(page.h, 4) : metric ? '297.0' : isModel ? '9.0' : '8.5');
      put(12, '0.0');
      put(22, '0.0');
      put(32, '0.0');
      // 범위: Model은 도면 범위($EXTMIN/$EXTMAX), 도형이 없는 Layout1은 빈 범위(최소 > 최대)
      put(14, isModel ? r(x0) : page ? '0.0' : far);
      put(24, isModel ? r(y0) : page ? '0.0' : far);
      put(34, isModel ? z : page ? '0.0' : far);
      put(15, isModel ? r(x1) : page ? dxfReal(page.w, 4) : `-${far}`);
      put(25, isModel ? r(y1) : page ? dxfReal(page.h, 4) : `-${far}`);
      put(35, isModel ? z : page ? '0.0' : `-${far}`);
      put(146, '0.0');
      for (const [code, v] of [[13, 0], [23, 0], [33, 0], [16, 1], [26, 0], [36, 0], [17, 0], [27, 1], [37, 0]] as const) put(code, dxfReal(v, 1));
      put(76, 0);
      put(330, space(at));
      if (isModel) put(331, vport);
      else if (page) put(331, page.view);
    }
    dictionary(mlineDict, root, [['Standard', mlineStandard]]);
    put(0, 'MLINESTYLE');
    put(5, mlineStandard);
    owned(mlineDict);
    put(100, 'AcDbMlineStyle');
    put(2, 'Standard');
    put(70, 0);
    put(3, '');
    put(62, 256);
    put(51, '90.0');
    put(52, '90.0');
    put(71, 2);
    for (const offset of ['0.5', '-0.5']) {
      put(49, offset);
      put(62, 256);
      put(6, 'BYLAYER');
    }
    dictionary(plotSettingsDict, root, []);
    dictionary(plotStyleDict, root, [['Normal', plotStyleNormal]], plotStyleNormal);
    put(0, 'ACDBPLACEHOLDER');
    put(5, plotStyleNormal);
    owned(plotStyleDict);
    put(0, 'ENDSEC');
    put(0, 'EOF');
  };

  /** 머리: 핸들을 다 쓴 뒤라 $HANDSEED(쓴 핸들 최댓값 + 1)를 안다. scale은 파선을 맞출 축척의 분모(배치가 없으면 1:100) */
  const header = (scale = 100): string => {
    const [x0, y0, x1, y1] = b ?? [0, 0, 0, 0];
    const head: string[] = [];
    const hput = (code: number, value: string | number): void => void head.push(String(code).padStart(3), String(value));
    const units = insUnits(toMetre);
    hput(0, 'SECTION');
    hput(2, 'HEADER');
    hput(9, '$ACADVER');
    hput(1, 'AC1015');
    hput(9, '$DWGCODEPAGE');
    hput(3, 'ANSI_1252');
    hput(9, '$EXTMIN');
    hput(10, r(x0));
    hput(20, r(y0));
    hput(30, z);
    hput(9, '$EXTMAX');
    hput(10, r(x1));
    hput(20, r(y1));
    hput(30, z);
    hput(9, '$INSUNITS');
    hput(70, units);
    hput(9, '$MEASUREMENT');
    hput(70, measurement(units));
    if (uses.dashed || uses.chain) {
      hput(9, '$LTSCALE');
      hput(40, dxfReal(((DASH_METRES / dash / (toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1)) * scale) / 100, 6));
    }
    if (set) {
      hput(9, '$PSLTSCALE');
      hput(70, 0);
    }
    hput(9, '$PSTYLEMODE');
    hput(290, 1);
    hput(9, '$HANDSEED');
    hput(5, next.toString(16).toUpperCase());
    hput(0, 'ENDSEC');
    return `${head.join('\r\n')}\r\n`;
  };

  const section = (name: string, run: () => void): void => {
    put(0, 'SECTION');
    put(2, name);
    run();
    put(0, 'ENDSEC');
  };
  /** 머리부터 끝까지의 토막들. set이 아니면 모두 글이다 */
  const parts = (scale?: number): (string | Blob)[] => {
    flush();
    return [header(scale), ...done];
  };
  /** 배치마다와 도면마다 적어 둔 도형들 */
  const papers: Blob[] = [];
  const leaves: Blob[] = [];
  /** run이 적는 것을 Blob으로. i는 그 도형들의 공간(0 모형, 1부터 배치) */
  const capture = (i: number, run: () => void): Blob => {
    [here, tab] = [i, tabs[i - 1]?.name ?? ''];
    run();
    flush();
    const out = new Blob(done);
    [done, here, tab] = [[], 0, ''];
    return out;
  };
  const paste = (piece: Blob): void => {
    flush();
    done.push(piece);
  };

  return {
    put,
    entity,
    draw,
    hatch,
    write,
    look,
    drawing,
    tables,
    blocks,
    objects,
    section,
    parts,
    /** 배치에 쓰는 도면층을 표에 */
    layer: (name: string, how: OwnLayer): void => void own.set(name, how),
    /** 배치 하나를 더한다. run은 그 도형들을 적고, 배치를 여는 뷰포트의 핸들을 준다 */
    tab(page: DxfTab, run: () => string): void {
      const one = { ...page, view: '' };
      const i = tabs.push(one);
      paperLayouts.push(handle());
      papers.push(capture(i, () => void (one.view = run())));
    },
    /** 도면 하나를 by만큼 옮겨 모형 공간에 더한다 */
    leaf(cut: PlanCut, by: readonly [number, number]): void {
      look(cut, by);
      leaves.push(capture(0, () => drawing(cut, by)));
    },
    /** 더한 것들로 파일을 짓는다. scale은 파선을 맞출 축척의 분모 */
    close(scale: number): (string | Blob)[] {
      tables();
      blocks((i) => paste(papers[i - 1]!));
      section('ENTITIES', () => [...papers.slice(0, 1), ...leaves].forEach(paste));
      objects();
      return parts(scale);
    },
  };
}
/** 공간의 블록 이름: 모형, 첫 배치, 다음 배치들(DXF Reference 「BLOCK」 — 검색 요지) */
const spaceName = (i: number): string => (i ? `*Paper_Space${i > 1 ? i - 2 : ''}` : '*Model_Space');

/** 이만큼(ms) 셈할 때마다 화면에 차례를 넘긴다 */
const SLICE_MS = 50;
/** 나눠 도는 셈을 끝까지. 쉬는 동안 live()가 거짓이 되면 그치고 null */
export function pacer(live: () => boolean): <T>(steps: Paced<T>) => Promise<T | null> {
  let from = performance.now();
  return async (steps) => {
    for (;;) {
      const s = steps.next();
      if (s.done) return s.value;
      if (performance.now() - from < SLICE_MS) continue;
      await new Promise((r) => setTimeout(r));
      if (!live()) return null;
      from = performance.now();
    }
  };
}

/** 도형 수와 도형이 놓인 도면층 수 */
export function planCounts(cut: PlanCut): DrawingCounts {
  const grids = (cut.grids ?? []).reduce((n, e) => n + e.lines.length, 0);
  const dims = (cut.grids ?? []).reduce((n, e) => n + (e.dims?.texts.length ?? 0), 0);
  const rough = [...(cut.grids ?? []).flatMap((e) => e.dims?.texts ?? []), ...(cut.dims?.texts ?? []), ...(cut.inner?.texts ?? []), ...(cut.levels?.texts ?? [])].filter((t) => isRough(t.text)).length + (cut.tags ?? []).flatMap((e) => e.texts).filter((t) => t.text.includes('~')).length;
  return {
    lines: cut.elements.reduce((n, e) => n + e.lines.length, 0),
    fills: (cut.fills ?? []).reduce((n, e) => n + e.regions.length, 0),
    beyond: (cut.beyond ?? []).reduce((n, e) => n + e.lines.length, 0),
    swings: (cut.swings ?? []).reduce((n, e) => n + e.leaves.length + (e.marks ?? []).length, 0),
    climbs: (cut.climbs ?? []).length,
    overhead: (cut.overhead ?? []).reduce((n, e) => n + e.lines.length, 0),
    rooms: (cut.rooms ?? []).length,
    ...(cut.tight ? { tight: cut.tight } : {}),
    ...(grids ? { grids } : {}),
    ...(dims ? { dims } : {}),
    ...(rough ? { rough } : {}),
    layers: layersOf(cut).size,
  };
}
/** 도면에 무엇이든 그린 겹친 파일의 차례들(77차) */
export const filesIn = (cut: PlanCut): Set<number> =>
  new Set([cut.elements, cut.fills, cut.beyond, cut.overhead, cut.ceiling, cut.swings, cut.climbs, cut.rooms, cut.grids].flatMap((l) => (l ?? []).map((e) => fileOf(e.id))).filter(Boolean));

/** 글자와 치수를 놓은 도면과, 알림에 쓸 수 */
export interface Dressed {
  plan: PlanCut;
  counts: DrawingCounts;
}
/** 자른 도면(75차): 선과 해치는 한 번 셈하고, 글자와 치수는 부를 때마다 그 크기로 놓는다 — DXF와 종이(sheet.ts)가 같은 선을 쓴다 */
export interface Drawing {
  /** 자른 자리(비스듬한 평면이면 틀까지) */
  cut: CutOptions;
  /** 글자와 치수를 뺀 도면의 범위 */
  bare: readonly [number, number, number, number];
  /** sized면 치수를 넣는다(종이에는 거짓이면 격자 치수도 넣지 않는다 — DXF에는 늘 있다). inside면 층 평면에 방 안 치수를(78차), tagged면 그린 천장 설비에 크기와 높이를(79차) 넣는다. 도면의 선과 해치(배열)는 부를 때마다 같은 것이다 */
  dress(sized: boolean, pen?: Lettering, inside?: boolean, tagged?: boolean): Dressed;
  /** 앞 판과 달라진 데가 있는지(90차 clouds.ts — 견준 도면에만) */
  changed?: boolean;
  /** dress와 같은 것을 나눠서(80차 — 글과 치수가 많은 층에서 화면이 멈추지 않게) */
  dressing(sized: boolean, pen?: Lettering, inside?: boolean, tagged?: boolean): Paced<Dressed>;
}

/** 요소들에 대해 파일 하나의 워커에 묻는 길: 그 파일의 번호들과, 파일의 차례(0이 처음 연 파일 — 77차) */
export type Ask<T> = (ids: Uint32Array, file: number) => Promise<T | null>;
/** 파일마다의 번호들. 처음 연 파일은 물을 것이 없어도 든다 */
function byFile(ids: Iterable<ExpressId>): Map<number, ExpressId[]> {
  const out = new Map<number, ExpressId[]>([[0, []]]);
  for (const id of ids) out.get(fileOf(id))?.push(ownId(id)) ?? out.set(fileOf(id), [ownId(id)]);
  return out;
}
/** 모든 파일의 덧그림 자료(번호는 도면의 번호) */
interface Extra extends RoomSaid {
  doors: DoorSwing[];
  overhead: Iterable<ExpressId>;
  services?: Iterable<ExpressId>;
  levels?: PlanSymbols['levels'];
  holes?: PlanSymbols['holes'];
}
/** 파일마다 묻고 하나로 모은다. 겹친 파일이 답하지 못하면 mute에 적고 그 파일의 것만 뺀다. 모두 답하지 못하면 null */
async function askEach(ask: Ask<PlanSymbols>, ids: Iterable<ExpressId>, mute: Set<number>): Promise<Extra | null> {
  const by = [...byFile(ids)];
  const got = await Promise.all(by.map(([f, own]) => ask(Uint32Array.from(own), f)));
  if (by.length === 1) return got[0]!;
  const all = got.flatMap((r, i) => {
    const f = by[i]![0];
    if (!r && f) mute.add(f);
    return r ? [{ r, at: (id: ExpressId) => drawnId(f, id) }] : [];
  });
  if (!all.length) return null;
  return {
    doors: all.flatMap(({ r, at }) => r.doors.map((d) => ({ ...d, id: at(d.id) }))),
    overhead: all.flatMap(({ r, at }) => Array.from(r.overhead, at)),
    services: all.flatMap(({ r, at }) => Array.from(r.services ?? [], at)),
    rooms: all.flatMap(({ r, at }) => (r.rooms ?? []).map((x) => ({ ...x, id: at(x.id), unit: r.areaUnit }))),
    levels: got[0]?.levels,
    holes: all.flatMap(({ r, at }) => (r.holes ?? []).map((h) => ({ ...h, id: at(h.id) }))),
  };
}

/**
 * 겹친 파일의 잘린 면 가운데 앞 파일의 같은 종류의 것과 꼭 같은 자리(1 mm 안)에 놓인 것을 표시한다(77차). 요소의 면이 모두 그럴 때만이다.
 * 일의 양: 면의 수 + 같은 칸(5 cm)에 가운데가 놓인 면끼리 점의 수의 곱
 */
export function markTwins(fills: Required<PlanCut>['fills'], toMetre: number): void {
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  const NEAR = 1e-3 / k;
  interface Face { kind: string; file: number; region: readonly (readonly number[])[]; box: number[]; area: number }
  const faces = new Map<string, Face[]>();
  const cell = (v: number): number => Math.floor(v / (50 * NEAR));
  const kindOf = (layer: string): string => layer.replace(/StandardCase$/, '');
  const faceOf = (e: (typeof fills)[number], region: readonly (readonly number[])[]): Face => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    region[0]!.forEach((v, i) => ((box[i % 2] = Math.min(box[i % 2]!, v)), (box[2 + (i % 2)] = Math.max(box[2 + (i % 2)]!, v))));
    return { kind: kindOf(e.layer), file: fileOf(e.id), region, box, area: region.reduce((s, p, i) => s + (i ? -1 : 1) * Math.abs(loopArea(p)), 0) };
  };
  /** 고리 p의 점이 모두 q의 변에서 NEAR 안인지 */
  const along = (p: readonly number[], q: readonly number[]): boolean =>
    p.every((x, i) => {
      if (i % 2) return true;
      const y = p[i + 1]!;
      for (let a = 0, b = q.length - 2; a < q.length; b = a, a += 2) {
        const [dx, dy] = [q[a]! - q[b]!, q[a + 1]! - q[b + 1]!];
        const t = Math.max(0, Math.min(1, ((x - q[b]!) * dx + (y - q[b + 1]!) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(x - q[b]! - dx * t, y - q[b + 1]! - dy * t) <= NEAR) return true;
      }
      return false;
    });
  const same = (a: Face, b: Face): boolean =>
    a.file > b.file && a.kind === b.kind && a.region.length === b.region.length && a.box.every((v, i) => Math.abs(v - b.box[i]!) <= NEAR) &&
    Math.abs(a.area - b.area) <= NEAR * 2 * (a.box[2]! - a.box[0]! + a.box[3]! - a.box[1]!) * 2 && a.region.every((p) => b.region.some((q) => along(p, q)));
  for (const e of fills) {
    const own = e.regions.map((r) => faceOf(e, r));
    const at = own.map(({ box }) => [cell((box[0]! + box[2]!) / 2), cell((box[1]! + box[3]!) / 2)] as const);
    if (fileOf(e.id) && own.length && own.every((f, i) => [-1, 0, 1].some((x) => [-1, 0, 1].some((y) => faces.get(`${at[i]![0] + x},${at[i]![1] + y}`)?.some((g) => same(f, g)))))) e.twin = true;
    own.forEach((f, i) => {
      const key = at[i]!.join();
      faces.get(key)?.push(f) ?? faces.set(key, [f]);
    });
  }
}

/**
 * 앱 장면(SceneBuilder의 products·meshes)에서 도면 하나를 만든다: include(id)가 참인 요소를 cut(절단 평면 — 섹션 박스는 면의 사각형 clip까지)에서 자르고
 * 그 너머로 보이는 모서리를 더한다(19차). 그릴 것이 없으면 null(앱이 그 DxfJob의 empty 글을 알린다).
 * 너머 모서리는 큰 모형에서 몇 초 걸리므로 SLICE_MS마다 화면에 차례를 넘기고, 그때 live()가 거짓이면(문서를 바꿈) 그치고 null.
 * symbols(20차 — 층 평면만: 자른 요소 id들의 덧그림 자료를 워커에서 받는 길)를 주면 문 열림과 절단 높이 위의 보·지붕 모서리를 더한다(받지 못하면 null — 빼고 그린다).
 * 22차: 층 평면이면 계단 오름 화살표도 더한다(장면 형상만 쓴다).
 * above(21차)는 그 보·지붕을 다른 층에서도 찾는 범위: include가 참이고 맨 아래가 장면 높이 top보다 낮은 것(맨 위 주석). floor(79차)는 그 요소가 든 층의 바닥(장면 z): 그것으로 이 층의 천장에 있는 설비도 찾는다
 * rooms(36차)는 글자를 넣을 방(IfcSpace)인지 — 보이는 요소가 아니어도 된다. 방만 있고 그릴 형상이 없으면 전처럼 null
 * named(37차)는 단면(symbols가 없는 도면)에서 그 방들의 번호·이름을 받는 길
 * floors(73차)는 세로로 자른 단면에 높이를 적을 층(levelmarks.ts)
 * scene.files(77차)는 장면에 더한 겹친 파일들의 이름. 그 요소의 번호는 plancut.ts drawnId이고, 문 · 방 · 켜는 파일마다 따로 묻는다
 * ceil(78차)이면 층 평면에 절단 높이 위의 설비를 더한다. 그것만 있어도 도면이다
 * marks(80차)를 주면 층 평면의 문과 창에 창호표의 번호를, types(83차)를 주면 벽에 벽 종류표의 번호를, framed(86차)를 주면 기둥과 보에 일람표의 번호를, decked(88차)를 주면 바닥과 지붕과 천장에 종류표의 번호를, faced(89차)를 주면 방마다 전개도의 표시를 붙인다(null은 묻지 못한 것)
 * layered(71차)를 주면 해치가 있는 요소들의 켜를 받아 나눠 그린다(받는 동안 문서를 바꿨으면 null을 받는다). 주지 않으면 도면이 전과 바이트까지 같다
 */
export async function drawCut(
  scene: { products: ReadonlyMap<ExpressId, { meshes: readonly string[]; bbox: ArrayLike<number> }>; meshes: readonly SceneMesh[]; files?: readonly string[] },
  include: (id: ExpressId) => boolean,
  layer: (id: ExpressId) => string,
  cut: CutOptions,
  live: () => boolean = () => true,
  symbols?: Ask<PlanSymbols>,
  above?: { include: (id: ExpressId) => boolean; top: number; floor?: (id: ExpressId) => number | undefined },
  rooms?: (id: ExpressId) => boolean,
  named?: Ask<PlanSymbols>,
  layered?: Ask<(DrawnLayers | null)[]>,
  floors?: Floors,
  ceil = false,
  marks?: MarkSource | null,
  types?: WallMarkSource | null,
  framed?: FrameMarkSource | null,
  decked?: DeckMarkSource | null,
  faced?: InteriorMarkSource | null,
  { stairs: climbed, ways: walked }: PlanExtras = {},
): Promise<Drawing | null> {
  // 비스듬한 평면(55차)이면 형상을 그 틀로 옮겨 축 단면으로 자른다
  const F = cut.frame;
  const gather = (want: (id: ExpressId) => boolean): CutElement[] => {
    const list = planElements(scene.products, scene.meshes, want, layer);
    return F ? turnElements(F, list) : list;
  };
  const whole = gather(include);
  const run = pacer(live);
  // 입면도(85차)의 땅은 가려진 선을 지우는 데 넣지 않고 따로 자른다
  const built = whole.filter((e) => !cut.facade || !GROUND.test(e.layer));
  const elements = cut.facade && F ? await run(tightened(built)) : built;
  if (!elements) return null;
  // 층 높이를 적을 수 있는 단면: 도면의 세로가 모형의 높이다
  const upright = (cut.axis ?? 2) !== 2 && (!F || Math.hypot(F[2]![0]!, F[2]![1]!) < 1e-7);
  if (F) cut = turnCut(cut, whole);
  const plan = cutPlan(elements, cut);
  const sights = cut.facade && marks ? sightsOf(cut, F, marks) : null;
  const made = await run(beyondSteps(elements, cut, undefined, undefined, sights?.probes));
  if (!made) return null;
  const { sights: spied, ...seen } = made;
  Object.assign(plan, seen);
  const { fills } = seen;
  const soil = cut.facade && groundLine(plan, whole.filter((e) => GROUND.test(e.layer)), cut);
  if (soil) plan.facade = true;
  let faced_: DrawingCounts['hatched'];
  // 보이는 면마다의 재료(110차): 보이는 것을 먼저 찾고 그것의 재료만 묻는다
  if (layered && soil) {
    const got = await run(facadeFaces(elements, cut, plan.elements.flatMap((e) => e.lines)));
    if (!got) return null;
    const stuffs = new Map<ExpressId, DrawnLayers | null>();
    for (const [f, ids] of byFile(got.faces.map((x) => x.id))) {
      const own = [...new Set(ids)];
      const list = await layered(Uint32Array.from(own), f);
      if (!list || !live()) return null;
      own.forEach((id, i) => stuffs.set(drawnId(f, id), list[i] ?? null));
    }
    const { fills: seenFills, bare } = facadeFills(got.faces, stuffs, cut.toMetre, F);
    plan.fills = seenFills;
    faced_ = { mats: [...new Set(seenFills.map((e) => e.mat!))], bare, lost: got.lost };
  }
  const mute = new Set<number>();
  if (scene.files?.length) {
    plan.files = scene.files;
    markTwins(fills, cut.toMetre);
  }
  let parted: { split: number; whole: number } | null = null;
  if (layered && !soil) {
    const by = [...byFile(fills.map((e) => e.id))];
    const got = await Promise.all(by.map(([f, own]) => layered(Uint32Array.from(own), f)));
    if (got.some((l) => !l) || !live()) return null;
    // 파일마다의 답을 해치의 차례로
    const next = new Map(by.map(([f], i) => [f, got[i]!.values()]));
    parted = await run(drawLayers(plan, fills.map((e) => next.get(fileOf(e.id))!.next().value ?? null), cut, F));
    if (!parted) return null;
  }
  // 다른 층의 것(21차): 이 층에 그릴 요소가 없으면 찾지 않는다(위층 보만 든 도면을 만들지 않는다)
  // 천장 설비를 그리면 위층에 적힌 것만 있어도 도면이다(79차)
  const others = above && (elements.length || (ceil && symbols)) ? gather(above.include).filter((e) => !e.empty && e.bbox![5]! > cut.z && e.bbox![2]! < above.top) : [];
  const spaces = rooms ? gather((id) => layer(id) === 'IfcSpace' && rooms(id)) : [];
  const extra = await (symbols && askEach(symbols, new Set([...elements, ...others, ...spaces].map((e) => e.id)), mute));
  if (!live()) return null;
  if (symbols) plan.climbs = stairClimbs(elements, cut, cut.z - PLAN_CUT_HEIGHT);
  if (extra) {
    // 문 배치의 두 축도 틀로(69차)
    const into = (v: readonly [number, number]): [number, number] => intoFrame(F!, [...v, 0]).slice(0, 2) as [number, number];
    plan.swings = doorSwings(plan, F ? extra.doors.map((d) => ({ ...d, x: into(d.x), y: into(d.y) })) : extra.doors, cut.toMetre);
    // 절단 높이에서 올려다본다(수평 단면은 어느 쪽에서 봐도 도면 좌표가 같다 — plancut.ts drawingSign)
    const picked = new Set(extra.overhead);
    const slab = (e: { layer: string }): boolean => e.layer.startsWith('IfcSlab');
    const over = picked.size && elements.length
      ? await run(beyondSteps([...elements, ...others.filter((e) => picked.has(e.id) || slab(e))], { ...cut, side: -1 }, picked, new Set([...elements, ...others].filter(slab).map((e) => e.id))))
      : { beyond: [] };
    if (!over) return null;
    plan.overhead = over.beyond;
  }
  let ceiling: DrawingCounts['ceiling'];
  let services: CutElement[] = [];
  if (ceil && symbols) {
    const picked = new Set(extra?.services);
    const hung = others.filter((e) => picked.has(e.id) && above?.floor && hangsIn(e.bbox!, above.floor(e.id), cut.z - PLAN_CUT_HEIGHT, PLAN_CUT_HEIGHT, above.top));
    services = [...elements.filter((e) => picked.has(e.id) && overCut(e, cut.z)), ...hung];
    const own = new Set(hung.map((e) => e.id));
    const got = await run(ceilingSteps(services, cut, plan.elements, own));
    if (!got) return null;
    if (got.ceiling.length) plan.ceiling = got.ceiling;
    const moved = got.ceiling.filter((e) => own.has(e.id)).length;
    ceiling = extra && { drawn: got.ceiling.length, same: got.same, ...(moved ? { hung: moved } : {}) };
  }
  const storeys = !symbols && upright ? (floors?.ids ?? []) : [];
  const said = symbols || !(spaces.length || storeys.length) ? extra : await (named && askEach(named, [...spaces.map((e) => e.id), ...storeys], mute));
  if (!live()) return null;
  // 범위: 너머 모서리·문 열림·계단 오름·절단 높이 위까지(해치는 단면선 안쪽이라 넓히지 않는다)
  const grow = (b: PlanCut['bounds'], p: readonly number[]): [number, number, number, number] => (growBounds((b ??= [Infinity, Infinity, -Infinity, -Infinity]), p), b);
  for (const e of [...plan.beyond!, ...(plan.overhead ?? []), ...(plan.climbs ?? []), ...(plan.ceiling ?? []), ...(plan.ceiling ?? []).map((c) => ({ lines: c.under }))]) for (const l of e.lines) plan.bounds = grow(plan.bounds, l.points);
  for (const e of plan.swings ?? []) {
    for (const l of e.leaves) plan.bounds = grow(plan.bounds, swingPoints(l));
    for (const l of (e.marks ?? []).flat()) plan.bounds = grow(plan.bounds, l.points);
  }
  const bare = plan.bounds;
  if (!bare || !(plan.elements.length || plan.beyond!.length || plan.overhead?.length || plan.ceiling?.length)) return null;
  const digits = coordDecimals(cut.toMetre);
  const said_ = said?.rooms ? roomSurvey(spaces, cut, said, () => around(plan, cut)) : null;
  /** 치수를 잴 벽들: 켜를 나누기 전의 잘린 면. 두 파일이 같은 자리에 적은 것은 하나로(77차) */
  const solid = (): Parameters<typeof wallsOf>[0] => {
    const twins = new Set(fills.flatMap((e) => (e.twin ? [e.id] : [])));
    return twins.size ? { ...plan, elements: plan.elements.filter((e) => !twins.has(e.id)), fills: fills.filter((e) => !e.twin) } : { ...plan, fills };
  };
  // 바깥벽 치수는 이 벽들에서, 층 높이는 단면의 바깥에. 재는 일은 치수를 처음 넣을 때 한 번만 한다
  const holes = (extra?.holes ?? []).map((h) => (F ? { id: h.id, points: h.points.flatMap((_, i) => (i % 3 ? [] : intoFrame(F, h.points, i))) } : h));
  const wallsIn = onceEven(() => wallsOf(solid(), cut, digits, holes, ((all) => (id) => ((e) => e && soup(e))(all.get(id)))(new Map(elements.map((e) => [e.id, e])))));
  const walls = onceEven(function* () {
    return yield* wallSurvey(plan, yield* wallsIn());
  });
  const inners = onceEven(function* () {
    return yield* roomDims({ ...plan, fills, grids: cut.grids?.length ? gridAxes(cut.grids, cut) : undefined }, yield* wallsIn(), said_?.list ?? []);
  });
  const marker = onceEven(() => (soil ? facadeMarks(plan, cut, marks!, sights!, spied ?? new Uint8Array(sights!.probes.at.length / 3), soil.under) : joineryMarks({ ...plan, fills }, cut, F, marks!, include)));
  const typer = onceEven(() => wallMarks({ ...plan, fills }, cut, F, types!, include));
  const framer = onceEven(() => frameMarks({ ...plan, fills }, cut, framed!, include));
  const decker = onceEven(() => deckMarks({ ...plan, fills }, cut, F, decked!, include));
  const facer = onceEven(() => interiorMarks({ ...plan, fills }, cut, F, faced!, rooms ?? include));
  const walker = onceEven(() => wayMarks({ ...plan, fills }, cut, F, walked!, rooms ?? include));
  const climber = onceEven(() => stairMarks({ ...plan, fills }, cut, F, climbed!, include));
  let heights: ReturnType<typeof levelSurvey> | undefined;
  // 숨긴 이음쇠도 덕트의 끝을 말한다
  const tagger = onceEven(() => ductTags(services, gather((id) => !include(id) && PIECE.test(layer(id))), { ...plan, fills }, cut, cut.z - PLAN_CUT_HEIGHT, digits));
  const drawing: Drawing = {
    // 틀은 turnCut이 떼어 냈다: 표제란의 방위가 돌린 도면에서도 맞게 다시 붙인다(90차). shift는 이미 틀의 것이다
    cut: F ? { ...cut, frame: F } : cut,
    bare,
    dress: (...how) => toEnd(drawing.dressing(...how)),
    *dressing(sized, pen = PLAIN, inside = false, tagged = false) {
      const out: PlanCut = { ...plan };
      let brief = 0;
      if (said_) {
        const { texts, tight, brief: few } = said_(pen);
        Object.assign(out, { rooms: texts, tight });
        brief = few;
        yield;
      }
      if (pen.least && plan.climbs) out.climbs = plan.climbs.map((e) => ({ ...e, lines: arrow(e.lines[0]!.points, pen.size / (cut.toMetre > 0 ? cut.toMetre : 1)) }));
      // 격자(층 평면이면 치수까지): 단면의 축선은 형상의 도면 범위를 가로지른다
      if (cut.grids?.length) out.grids = symbols ? gridAxes(cut.grids, cut, sized || !pen.least ? digits : undefined, pen, plan.overhead) : gridCuts(cut.grids, cut, bare, pen);
      // 격자의 이름과 치수를 비켜
      const outside = sized && symbols ? yield* walls() : null;
      const made = outside && (yield* outside(out.grids, pen));
      if (made?.sides) out.dims = made;
      const levels = sized && storeys.length && said?.levels ? (heights ??= levelSurvey(plan, fills, soil ? elements.filter((e) => !soil.buried(e)) : elements, scene.products, layer, said.levels, floors!, cut, digits))(out.grids, pen) : null;
      if (levels?.counts.marks) Object.assign(out, { levels: levels.tags, ...(levels.dims.texts.length ? { dims: levels.dims } : {}) });
      const inner = inside && symbols ? yield* (yield* inners())(pen, out.rooms, out.grids) : null;
      if (inner?.dims.texts.length) out.inner = inner.dims;
      const marked = tagged && ceiling ? yield* (yield* tagger())(pen, out) : null;
      yield;
      if (marked?.tags.length) out.tags = marked.tags;
      // 입면도에서는 층 높이의 줄도 비킨다
      const plates = marks && (symbols || cut.facade) ? yield* (yield* marker())(pen, cut.facade ? { dims: levels ? { layer: '', lines: [...levels.dims.lines, ...levels.tags.lines], texts: [...levels.dims.texts, ...levels.tags.texts] } : undefined } : out) : null;
      if (plates?.signs.length) out.signs = plates.signs;
      // 창호의 번호를 먼저 놓고 기둥과 보, 벽의 번호가 차례로 비킨다: 벽의 번호는 이어진 벽의 아무 데나 놓을 수 있다
      const named = framed && symbols ? yield* (yield* framer())(pen, out) : null;
      if (named?.signs.length) out.signs = [...(out.signs ?? []), ...named.signs];
      // 계단의 번호는 놓을 데가 첫 단의 앞과 참뿐이라 벽보다 먼저
      const stepped = climbed && symbols ? yield* (yield* climber())(pen, out) : null;
      if (stepped?.signs.length) out.signs = [...(out.signs ?? []), ...stepped.signs];
      const typed = types && symbols ? yield* (yield* typer())(pen, out) : null;
      if (typed?.signs.length) out.signs = [...(out.signs ?? []), ...typed.signs];
      const viewed = faced && symbols ? yield* (yield* facer())(pen, out) : null;
      if (viewed?.signs.length) out.signs = [...(out.signs ?? []), ...viewed.signs];
      // 판의 속 어디에나 놓을 수 있는 것이 맨 나중이다
      const laid = decked && symbols ? yield* (yield* decker())(pen, out) : null;
      if (laid?.signs.length) out.signs = [...(out.signs ?? []), ...laid.signs];
      const gone = walked && symbols ? yield* (yield* walker())(pen, out) : null;
      if (gone?.signs.length) out.signs = [...(out.signs ?? []), ...gone.signs];
      const b: [number, number, number, number] = [...bare];
      for (const l of [...(out.grids ?? []).flatMap((e) => [...e.lines, ...(e.leads ?? []), ...(e.dims?.lines ?? [])]), ...(out.dims?.lines ?? []), ...(out.inner?.lines ?? []), ...(out.tags ?? []).flatMap((e) => e.lines), ...(out.signs ?? []).flatMap((e) => e.lines), ...(out.levels?.lines ?? [])]) growBounds(b, l.points);
      const growText = (l: TextLine): void => {
        const [c, s] = turnOf(l).map(Math.abs) as [number, number];
        const [w, h] = [(l.width * c + l.height * s) / 2, (l.width * s + l.height * c) / 2];
        growBounds(b, [l.x - w, l.y - h, l.x + w, l.y + h]);
      };
      for (const l of [...(out.rooms ?? []).flatMap((e) => e.lines), ...(out.grids ?? []).flatMap((e) => [...e.tags, ...(e.dims?.texts ?? [])]), ...(out.dims?.texts ?? []), ...(out.inner?.texts ?? []), ...(out.tags ?? []).flatMap((e) => e.texts), ...(out.levels?.texts ?? [])]) growText(l);
      if (marked?.note.length) {
        const note = tagNote(marked.tags[0]!.id, marked.note, b, pen, cut.toMetre);
        out.tags = [...out.tags!, note];
        note.texts.forEach(growText);
      }
      out.bounds = b;
      const met = plan.files ? filesIn(out) : null;
      return {
        plan: out,
        counts: {
          ...(faced_ ? { hatched: faced_ } : {}),
          ...planCounts(out),
          ...(brief ? { brief } : {}),
          ...parted,
          ...(ceiling === undefined ? {} : { ceiling }),
          ...(inner ? { inner: inner.counts } : {}),
          ...(marked ? { tags: marked.counts } : {}),
          ...(cut.facade ? { facade: { ...(sized && floors ? { levels: levels?.counts ?? null } : {}), ...(marks === undefined ? {} : { marks: plates?.counts ?? null }), ground: plan.elements.length > 0, out: cut.facade.out } } : {}),
          ...(marks === undefined || !symbols ? {} : { marks: plates?.counts ?? null }),
          ...(types === undefined || !symbols ? {} : { types: typed?.counts ?? null }),
          ...(framed === undefined || !symbols ? {} : { frames: named?.counts ?? null }),
          ...(decked === undefined || !symbols ? {} : { decks: laid?.counts ?? null }),
          ...(faced === undefined || !symbols ? {} : { interiors: viewed?.counts ?? null }),
          ...(climbed === undefined || !symbols ? {} : { stairs: stepped?.counts ?? null }),
          ...(walked === undefined || !symbols ? {} : { ways: gone?.counts ?? null }),
          ...(((said, kept) => (said || kept ? { wide: { said, kept } } : {}))((made?.sides ? made.wide : 0) + (inner?.counts.wide ?? 0), (made?.kept ?? 0) + (inner?.counts.kept ?? 0))),
          ...(sized && symbols ? { walls: { sides: made?.sides ?? 0, values: made?.texts.length ?? 0, bare: made?.bare ?? 0, loose: made?.loose ?? 0, ...(made?.legs ? { legs: made.legs } : {}) } } : {}),
          ...(sized && floors && !symbols && !cut.facade && (levels || !upright) ? { levels: levels?.counts ?? null } : {}),
          ...(met ? { over: { drawn: plan.files!.filter((_, i) => met.has(i + 1)), bare: plan.files!.filter((_, i) => !met.has(i + 1) && !mute.has(i + 1)), mute: plan.files!.filter((_, i) => mute.has(i + 1)) } } : {}),
        },
      };
    },
  };
  return drawing;
}

/** 나눠 도는 셈을 한 번만 하고 답을 기억한다. 도중에 그만둔 셈은 다음에 처음부터 한다 */
function onceEven<T>(make: () => Paced<T>): () => Paced<T> {
  let kept: { v: T } | undefined;
  return function* () {
    return (kept ??= { v: yield* make() }).v;
  };
}

/** 방의 글자가 비켜 갈 것(75차): 잘린 것의 고리들과, 문 열림 · 계단 화살표 · 격자 축선의 토막들, 그리고 너머의 선과 절단 높이 위의 선과 천장 설비의 토막들(90차) */
function around(plan: PlanCut, cut: CutOptions): Around {
  const [loose, soft]: [number[], number[]] = [[], []];
  const run = (p: readonly number[], to = loose): void => {
    for (let i = 0; i + 3 < p.length; i += 2) to.push(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
  };
  const ring = (l: PlanLine): readonly number[] => (l.closed ? [...l.points, l.points[0]!, l.points[1]!] : l.points);
  for (const list of [plan.beyond, plan.overhead, plan.ceiling, plan.ceiling?.map((e) => ({ lines: e.under }))]) for (const e of list ?? []) for (const l of e.lines) run(ring(l), soft);
  for (const s of plan.swings ?? []) {
    for (const l of s.leaves) {
      const sweep = ((l.to - l.from + 360) % 360) / 6;
      run([...l.hinge, ...l.tip]);
      run(Array.from({ length: 14 }, (_, i) => ((l.from + sweep * (i >> 1)) * Math.PI) / 180).map((a, i) => l.hinge[i % 2]! + l.radius * (i % 2 ? Math.sin(a) : Math.cos(a))));
    }
    for (const l of (s.marks ?? []).flat()) run(l.points);
  }
  for (const e of plan.climbs ?? []) for (const l of e.lines) run(l.points);
  if ((cut.axis ?? 2) === 2) for (const g of cut.grids?.length ? gridAxes(cut.grids, cut) : []) for (const l of g.lines) run(ring(l));
  return { solid: (plan.fills ?? []).flatMap((e) => e.regions.map((r) => r[0]!)), loose, soft };
}

/** 도면 하나를 DXF 글까지(17차). ceil과 inside(78차)는 천장 설비와 방 안 치수, tagged(79차)는 그 설비의 크기와 높이, marks(80차)는 문과 창의 번호, types(83차)는 벽의 번호, framed(86차)는 기둥과 보의 번호, decked(88차)는 바닥과 지붕과 천장의 번호, faced(89차)는 전개도의 표시. sized(72차)가 참이면 치수를 더한다: 층 평면에는 바깥벽의 치수(walldims.ts), 세로로 자른 단면에는 층 높이(73차). 거짓이면 도면이 전과 바이트까지 같다. 나머지 인자는 drawCut */
export async function cutDxf(...[scene, include, layer, cut, live, symbols, above, rooms, named, layered, sized = false, floors, ceil = false, inside = false, tagged = false, marks, types, framed, decked, faced, more]: [...DrawArgs, sized?: boolean, floors?: Floors, ceil?: boolean, inside?: boolean, tagged?: boolean, marks?: MarkSource | null, types?: WallMarkSource | null, framed?: FrameMarkSource | null, decked?: DeckMarkSource | null, faced?: InteriorMarkSource | null, more?: PlanExtras]): Promise<{ text: string; counts: DrawingCounts } | null> {
  const d = await drawCut(scene, include, layer, cut, live, symbols, above, rooms, named, layered, sized ? floors : undefined, ceil, marks, types, framed, decked, faced, more);
  if (!d) return null;
  const got = await pacer(live ?? (() => true))(d.dressing(sized, PLAIN, inside, tagged));
  if (!got) return null;
  const { plan, counts } = got;
  return { text: planDxf(plan, cut.toMetre), counts };
}
type DrawArgs = Parameters<typeof drawCut> extends [...infer A, floors?: Floors, ceil?: boolean, marks?: MarkSource | null, types?: WallMarkSource | null, framed?: FrameMarkSource | null, decked?: DeckMarkSource | null, faced?: InteriorMarkSource | null, more?: PlanExtras] ? A : never;
/** 층 평면에 더 적을 것(96차): 계단의 번호와 나가는 길. null은 묻지 못한 것 */
export interface PlanExtras {
  stairs?: StairMarkSource | null;
  ways?: WayMarkSource | null;
}

/** 저장할 DXF 하나(18차 — 앱 saveCutDxf가 받는다): 자를 평면, 파일 이름 꼬리(<원본 이름>-<꼬리>.dxf), 잘린 형상이 없을 때 알림, 저장한 뒤 알림 */
export interface DxfJob {
  cut: CutOptions;
  tail: string;
  empty: string;
  saved: (c: DrawingCounts) => string;
  /** 표제란에 적을 이름(75차 — 종이): 도면의 종류, 섹션 박스의 면, 층의 이름, 자른 자리(모형의 길이 단위), 돌린 각(도) */
  title: { what: string; face?: string; storey?: string; at?: string; turn?: string };
  /** 문 열림과 절단 높이 위의 보·지붕을 더하는 도면(20차 — 층 평면) */
  symbols?: true;
  /** 입면도(85차 — elevation.ts) */
  face?: true;
  /** 다른 층에 든 보·지붕을 찾을 범위(21차 — 층 격리가 그대로일 때만) */
  above?: AboveScope;
}

/** 위에서 본 도면을 turn만큼 돌린 틀(69차 — 0이면 두지 않아 도면이 전과 바이트까지 같다)과 파일 이름의 각 */
const levelTurn = (turn: number): { frame?: CutOptions['frame'] } => (turn ? { frame: levelFrame(turn) } : {});
const turnTail = (turn: number): string => (turn ? `-${degText(turn)}deg` : '');

/**
 * 층 평면 DXF(17차): 절단 높이 z(장면 — section.ts planCutZ), 이름 <원본 이름>-<층 이름>-plan.dxf. grids(37차)는 그 층 평면에 그릴 격자.
 * turn(69차)은 「돌리기」에서 고른 각(°): 그 방향이 도면의 오른쪽이 되고, 좌표는 모형 원점에서 돌린 두 축을 따라 잰 값이다(돌린 단면·상자와 같다). 이름 뒤에 각을 더한다
 */
export function planJob(z: number, storey: string, shift: readonly number[], toMetre: number, above?: AboveScope, grids?: readonly GridLines[], turn = 0): DxfJob {
  return { cut: { z, shift, toMetre, ...(grids?.length ? { grids } : {}), ...levelTurn(turn) }, tail: `${storey}-plan${turnTail(turn)}`, empty: PLAN_DXF_EMPTY, saved: planSavedText, title: { what: '층 평면', storey, ...(turn ? { turn: degText(turn) } : {}) }, symbols: true, above };
}

/** 다른 층에 든 보·지붕을 찾을 범위(21차 — 맨 위 주석 「절단 높이 위」): 같은 건물의 요소들과 바로 위층의 절단 높이(장면 z, 위층이 없으면 Infinity) */
export interface AboveScope {
  ids: ReadonlySet<ExpressId>;
  top: number;
}

/** 층 id의 범위: 트리에서 그 층을 감싼 건물(IfcBuilding — 없으면 맨 위 마디) 아래의 모든 요소와, 이 층 절단 높이보다 바닥이 높은 층 가운데 가장 낮은 층의 절단 높이 */
export function storeyAbove(d: Pick<ModelIndexData, 'storeys' | 'shift'>, tree: TreeModel, id: ExpressId): AboveScope {
  let n = tree.nodeOf(id);
  while (n >= 0 && tree.className(n) !== 'IfcBuilding' && tree.t.parent[n]! >= 0) n = tree.t.parent[n]!;
  const ids = new Set(n >= 0 ? tree.subtreeIds(n) : []);
  const floor = d.storeys.find((s) => s.id === id)?.elevation ?? NaN;
  const next = d.storeys.filter((s) => ids.has(s.id) && s.elevation > floor + PLAN_CUT_HEIGHT);
  return { ids, top: Math.min(...next.map((s) => planCutZ(s, d.shift))) };
}

/** 코어 단면 평면(SectionState의 일부 — normal·p = offset, 앱이 단 id, 코어가 알린 축. 비스듬한 평면은 뒤집기 전의 앞 dir과 뒤집었는지 flip) */
export interface SectionPlaneLike {
  normal: ArrayLike<number>;
  offset: number;
  id?: string;
  axis?: 'x' | 'y' | 'z' | null;
  dir?: readonly number[];
  flip?: boolean;
}

/** 모형 X축에서 돌린 각과, 그 이름 꼬리(「-17.3deg」) */
const degOf = (n: ArrayLike<number>): string => degText((Math.atan2(n[1]!, n[0]!) * 180) / Math.PI);
const degTail = (n: ArrayLike<number>): string => `-${degOf(n)}deg`;
/** 단면 메뉴의 이름(이슈 시점의 기운 평면은 메뉴에 없다) */
const CUT_NAMES = { x: '단면 X', y: '단면 Y', z: '단면 Z(수평)', face: '고른 면에 나란한 단면', view: '단면' };

/**
 * 지금 켜진 단면에서 자를 평면(18차 — 「단면 DXF로 저장」). face가 null이면 축 단면(X·Y·Z — 평면 하나), 아니면 섹션 박스의 그 면(section.ts boxPlanes 차례 번호)을
 * 상자의 다른 두 축 범위(clip)로. 켜진 단면이 그 종류가 아니면(그 사이 바꾸거나 껐으면) null.
 * 평면의 축 좌표는 offset ÷ normal[축](±1 — 「방향 뒤집기」로 법선이 −축이어도 같은 좌표), 잘라 낸 쪽(19차 CutOptions.side)은 법선의 부호
 * (코어 규칙 normal·p > offset 쪽을 잘라 낸다 — 상자 면은 바깥쪽)이고 섹션 박스는 맞은편 면까지의 깊이만 너머로 본다. 이름 꼬리는 section-X-<좌표> · box-Zmax-<좌표>
 * (모형 좌표·모형 길이 단위, 소수는 층 높이 글처럼 단위에 맞춰 줄임). grids(38차)는 지금 보이는 격자.
 * 55차: 비스듬한 평면(돌린 X·Y, 고른 면, 시점의 평면)과 돌린 섹션 박스는 틀(turnedcut.ts)을 함께 주고, 이름 꼬리에 각을 더한다. 축에 맞는 평면은 전과 같은 길이다
 * 69차: turn은 수평 단면 Z의 도면을 돌리는 각(평면에는 방향이 없어 따로 받는다 — planJob과 같다)
 */
export function sectionJob(all: readonly SectionPlaneLike[], face: number | null, shift: readonly number[], toMetre: number, grids?: readonly GridLines[], turn = 0): DxfJob | null {
  const lines = grids?.length ? { grids } : {};
  const kind = sectionKind(all);
  const k = toMetre > 0 && Number.isFinite(toMetre) ? toMetre : 1;
  const coord = (p: SectionPlaneLike | undefined, a: number): number => (p ? p.offset / p.normal[a]! : NaN);
  const digits = lengthDecimals(k);
  const pos = (v: number, a: number, by = shift): string => String(Number(((v + (by[a] ?? 0)) / k).toFixed(digits)));
  /** 표제란에 적을 자리: 치수와 같은 꼴(76차 — 피트 파일이면 피트-인치). 파일 이름의 것은 전처럼 수다 */
  const said = (v: number, a: number, by = shift): string => sayAt((v + (by[a] ?? 0)) / k, k, digits);
  if (face === null) {
    if (kind === null || kind === 'plan' || kind === 'box') return null;
    const p = all[0]!;
    const own = p.axis ?? (p.id === undefined ? kind : null);
    if (!own) {
      const dir = p.dir ?? Array.from(p.normal);
      const frame = frameOf(dir);
      const z = p.flip ? -p.offset : p.offset;
      if (!frame || !Number.isFinite(z)) return null;
      // 이름의 좌표는 모형 원점에서 평면의 앞쪽으로 잰 값
      const moved = intoFrame(frame, shift);
      const name = kind === 'x' || kind === 'y' ? kind.toUpperCase() : kind;
      const flat = kind === 'y' ? [dir[1]!, -dir[0]!] : dir;
      return { cut: { z, axis: 0, side: p.flip ? -1 : 1, frame, shift, toMetre, ...lines }, tail: `section-${name}-${pos(z, 0, moved)}${dir[2] ? '' : degTail(flat)}`, empty: SECTION_DXF_EMPTY, saved: sectionSavedText, title: { what: CUT_NAMES[kind], at: said(z, 0, moved), ...(dir[2] ? {} : { turn: degOf(flat) }) } };
    }
    const axis = 'xyz'.indexOf(own) as CutAxis;
    const z = coord(all[0], axis);
    if (!Number.isFinite(z)) return null;
    const by = axis === 2 ? turn : 0;
    return { cut: { z, axis, side: all[0]!.normal[axis]! < 0 ? -1 : 1, shift, toMetre, ...lines, ...levelTurn(by) }, tail: `section-${'XYZ'[axis]}-${pos(z, axis)}${turnTail(by)}`, empty: SECTION_DXF_EMPTY, saved: sectionSavedText, title: { what: CUT_NAMES[own], at: said(z, axis), ...(by ? { turn: degText(by) } : {}) } };
  }
  if (kind !== 'box' || !Number.isInteger(face) || face < 0 || face >= BOX_IDS.length) return null;
  // 상자 [x0, y0, z0, x1, y1, z1](장면 좌표): 평면 i는 축 i >> 1의 최대(짝수)·최소(홀수) 쪽
  const box = [0, 0, 0, 0, 0, 0];
  const turned = all[0]!.normal[0] !== 1;
  // 돌린 상자(55차)의 좌표는 상자의 축을 따라 잰 값: 최대 쪽 면은 offset, 최소 쪽 면은 그 반대 부호
  for (let i = 0; i < BOX_IDS.length; i++) box[(i >> 1) + (i % 2 ? 0 : 3)] = turned ? (i % 2 ? -all[i]!.offset : all[i]!.offset) : coord(all[i], i >> 1);
  if (!box.every(Number.isFinite)) return null;
  const axis = (face >> 1) as CutAxis;
  const [ua, va] = DRAWING_AXES[axis]!;
  const z = box[axis + (face % 2 ? 0 : 3)]!;
  const frame = turned ? [0, 2, 4].map((i) => Array.from(all[i]!.normal)) : null;
  const moved = frame ? intoFrame(frame, shift) : shift;
  return {
    cut: { z, axis, side: face % 2 ? -1 : 1, depth: box[axis + 3]! - box[axis]!, clip: [box[ua]!, box[va]!, box[ua + 3]!, box[va + 3]!], shift, toMetre, ...lines, ...(frame ? { frame } : {}) },
    tail: `box-${'XYZ'[axis]}${face % 2 ? 'min' : 'max'}-${pos(z, axis, moved)}${frame ? degTail(frame[0]!) : ''}`,
    empty: BOX_DXF_EMPTY,
    saved: sectionSavedText,
    title: { what: '섹션 박스', face: BOX_FACES.find(([i]) => i === face)![1], at: said(z, axis, moved), ...(frame ? { turn: degOf(frame[0]!) } : {}) },
  };
}
