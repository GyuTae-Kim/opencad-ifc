# OpenCAD IFC 뷰어

> **English:** A free IFC (BIM) program that runs entirely in the browser. Open IFC2X3, IFC4 and IFC4X3 models (`.ifc`, `.ifczip`),
> browse the spatial tree, properties, quantities and materials, colour by property, export schedules to CSV, and edit names and
> properties and save a valid IFC again. Files never leave your browser. The parser, geometry and writer are clean-room code written
> from the public buildingSMART specifications. MIT licence.

건축 BIM 파일(IFC, ISO 16739)을 설치 없이 브라우저에서 열고, 살펴보고, 고쳐 저장하는 프로그램입니다.
파일은 서버로 보내지 않고 브라우저의 웹 워커에서 처리합니다. 파서·형상·저장기는 다른 IFC 라이브러리를 쓰지 않고
buildingSMART의 공개 명세만 보고 새로 작성했습니다.

**앱 주소:** https://gyutae-kim.github.io/opencad-ifc/

함께 쓰는 저장소: [opencad-viewer3d](https://github.com/GyuTae-Kim/opencad-viewer3d)(3D 뷰어 코어) ·
[opencad-site-kit](https://github.com/GyuTae-Kim/opencad-site-kit)(다국어·검색 정보·서비스 워커) ·
[opencad-step](https://github.com/GyuTae-Kim/opencad-step) · [opencad-skp](https://github.com/GyuTae-Kim/opencad-skp) ·
[opencad-nc](https://github.com/GyuTae-Kim/opencad-nc) · [opencad-dwgdxf](https://github.com/GyuTae-Kim/opencad-dwgdxf)

## 할 수 있는 것

- **열기**: IFC2X3 TC1, IFC4 ADD2 TC1, IFC4X3 ADD2 스키마의 `.ifc`와 `.ifczip`. 색인을 먼저 보내고 형상은 받는 대로 그립니다.
  진행률과 취소가 있고(형상을 만들다 실패해도 상태 막대의 진행 막대·취소 단추를 걷고 받은 데까지 보임), `\X2\…\X0\`·`\X4\` 꼴 중국어·한국어 문자열을 풀어 보여 줍니다. 원점에서 1 km 넘게 떨어진 모형은 화면 좌표를 옮겨 떨리지 않게 그립니다.
  메모리가 모자라 해석 기능(워커)이 멈추면 「IFC 파일이 맞는지 확인해 주세요」가 아니라 멈춘 까닭을 알립니다(IFC CSV 변환 쪽 결과 줄도 같은 글).
  크기로 막지 않고, 해석 기능이 메모리를 잡지 못하면(할당 실패) 엔진 글(「Array buffer allocation failed」) 대신 「브라우저 메모리가 모자랍니다」로,
  큰 파일(300 MB 넘음)을 읽지 못하면 「파일을 읽지 못했습니다(브라우저 메모리가 모자랄 수 있습니다)」로 알립니다(IFC CSV 변환 쪽도 같은 글).
  파일 여럿을 끌어 놓거나 설치 앱·넣은 화면으로 넘기면 첫 IFC 하나만 열고 「파일 3개 가운데 "b.ifc"만 엽니다」처럼 그 이름을 알립니다.
  연 뒤에 멈추면 그려 둔 모델·트리는 그대로 두고, 저장하지 않은 편집을 잃었는지와 속성·검색·편집·저장은 다시 열어야 쓸 수 있음을 알리며
  「다시 열기」 단추로 연 원본을 다시 엽니다(고르기·끌어 놓기로 연 디스크 파일은 크기와 상관없이 그 파일 손잡이로, 주소로 받은 파일은 200 MB까지 붙잡아 둔 바이트로,
  그보다 크면 그 주소에서 다시 받음). 그 사이 고치기·저장 실패 알림과 속성 칸은 「열린 파일이 없습니다」·「속성을 불러오지 못했습니다.」만이 아니라 멈춘 까닭을 보입니다.
- **형상**: 배치(IfcLocalPlacement), 단면 정의, 돌출·회전·쓸기, 면 B-rep·고급 B-rep, 삼각형·다각형 면 집합, 반복 형상(IfcMappedItem),
  반공간 자르기, 개구부 뚫기(실패하면 자르지 않은 형상을 그대로 둠), 표면 양식 색
- **살펴보기**: 공간 트리(대지·건물·층·실·요소 — 층은 낮은 층부터 높이순, 높이를 모르는 층은 그 뒤, 건물에 바로 든 실처럼 층이 아닌 공간 구조는 층 뒤에 파일 차례로),
  클래스·타입·층 트리, 숨기기·격리·X-ray(파일을 읽는 동안 켜도 연 뒤 그대로 켜져 단추 눌림과 같음), 3D와 트리에서 서로 맞물리는 고르기
- **보기와 측정**: 표준 뷰, X·Y·Z 단면, 고른 요소(없으면 보이는 것 전체) 둘레의 섹션 박스(여섯 면 가운데의 축 색 손잡이를 마우스·펜·손가락으로 끌어
  그 면만 옮김 — 끄는 동안 상태 막대에 상자 크기 「섹션 박스 X … · Y … · Z …」를 모형 길이 단위로 보이고, 맞은편 면과 1 cm는 남김,
  Esc는 끌던 면을 누르기 전 자리로, 단면 막대 「처음 크기로」는 만든 크기로. 단면 막대 「범위 입력」은 여섯 면의 자리를 모형 좌표(모형 길이 단위)로
  넣는 대화 상자 — 키보드만으로 다룸, Enter·「적용」은 바꾼 면만 옮기고 수가 아니거나 맞은편과 1 cm가 안 되면 까닭을 보이며 그 칸에 머묾, Esc·「취소」는 그대로 닫음),
  층 평면 보기(그 층만 보이고 바닥에서 1.2 m 위를 잘라 위에서 평행 투영으로 봄 — 단면 메뉴 「단면 끄기」는 자르기와 평행 투영을 걷고 층 격리는 두며, 층 목록 「평면」 눌림도 함께 걷음.
  층 바닥은 그 층 요소가 놓이는 층 배치의 높이이고, 건물의 층 배치가 모두 건물 높이 그대로인 파일만 건물 높이 + IfcBuildingStorey.Elevation이라
  건물을 들어 올렸거나 Elevation을 다른 기준(해발 등)으로 적은 파일에서도 형상과 같은 높이를 자름. 층 목록의 층 높이도 이 모형 좌표라 섹션 박스 「범위 입력」 값과 같은 기준.
  3D 보기를 시작하지 못했거나(WebGL2) 층 바닥 높이를 모르면 「평면」을 누르지 않고 까닭을 알리고, 형상이 오기 전에 눌러도 형상이 온 뒤 그대로 자름).
  단면 메뉴의 체크는 실제로 켜진 것(축 단면 X·Y·Z 또는 섹션 박스, 층 평면 보기는 어느 것도 아님)에만 붙고, 단면이 켜진 동안 도구 막대 단면 단추가 눌려 보입니다.
  두 점 거리 측정(M), 세 점 각도 측정(A — 가운데 점이 꼭짓점, 거리 측정처럼 꼭짓점·모서리·가운데 점에 붙잡고 마우스를 옮기는 동안 각을 미리 보임),
  면적 측정(R — 누른 면과 같은 평면에서 변을 맞대고 이어진 삼각형 무리의 넓이, 그 면을 강조하고 모형의 넓이 단위(IfcUnitAssignment AREAUNIT — 속성 칸 Qto 넓이와 같은 단위,
  정하지 않은 모형은 `m²`)로 보임, 삼각형 수로 자르지 않음, 마우스·펜 아래 면을 미리 강조, Shift·Ctrl·⌘를 누른 채 누르면 면을 더해 합계와 면 수를 보이고
  이미 든 면이면 뺌, 터치는 누를 때마다 면을 더하고 빈 곳을 누르면 지움 — 잰 면마다 넓이 글과 테두리), 화면 그림 PNG 저장.
  측정 단추 메뉴에서 세 측정을 고르고, Esc는 그리던 각·잰 면을 지우고 한 번 더 누르면 측정을 끝냅니다.
  3D 보기를 시작하지 못했으면(WebGL2) 전체 보기(단추·F)·표준 뷰 메뉴·단면 메뉴(축 단면·섹션 박스)와 측정(메뉴·M·A·R)은 아무 일 없이 돌아오지 않고 「3D 보기가 없어 전체 보기·표준 뷰·단면·측정을 쓸 수 없습니다」를 알립니다
  (3D 보기가 서는 동안 고른 측정은 선 뒤 켜고, 서지 못하면 측정 단추 눌림·상태 막대 안내를 걷고 알림). 측정 값(거리·각도·면적)은 float32 그물에서 셈한 값이라
  유효 숫자 6자리로 줄여 끝자리 잡음을 걷습니다(4.8 m × 3.2 m 판이 「15360001 mm²」가 아니라 「15.36 m²」, 각도는 소수 4자리까지 「90°」 — 속성 칸의 파일 값은 정수 자리를 그대로 둠).
  형상 크기는 속성·Qto·측정 글과 같은 모형 길이 단위로 읽어, 환산 배율이 깨진 피트 단위나 IfcProject에 단위 지정이 없는 파일에서도 측정 값이 Qto와 같은 기준입니다
- **속성**: 기본 속성, Pset, Qto(단위 포함), 타입에서 물려받은 속성, 재질과 재질 층, 분류, GUID 복사.
  열거 값은 열거 정의(IfcPropertyEnumeration)의 단위로, 표 값(IfcPropertyTableValue)은 정의하는 값·정의된 값 각자의 단위로 보이고 줄마다 괄호로 묶습니다(`(0 °C, 100 W), (10 °C, 200 W)`).
  범위 값(IfcPropertyBoundedValue)의 설정값(IFC4 SetPointValue)은 「이름.SetPointValue」 줄로 보여 검색·색칠·일람표에도 쓰고, 상한·하한이 없으면 빈 범위 「~」 대신 빈칸입니다.
  범위 글은 속성 칸·색칠 범례·일람표가 같은 「10 ~ 30 °C」 꼴이고, 한쪽만 있으면 단위를 그 수에 붙여 「10 °C ~」·「~ 30 °C」로 보입니다.
  겹친 속성(IfcComplexProperty) 안의 값은 「겹친 이름.속성 이름」으로 보이며 고치지 않습니다(세트 바로 아래 속성만 고칩니다).
  속성에 따로 붙은 단위(°C·kW 등)는 모형(IfcUnitAssignment)이 그 종류 단위를 정했을 때만 모형 단위로 바꾸고, 정하지 않았으면 붙은 단위 그대로
  검색·색칠 범례·일람표에 써서 속성 칸과 같은 값으로 보입니다(온도 단위가 없는 모형의 21 °C가 일람표에 「294.15 (K)」로 바뀌지 않음).
  범위 값의 상한·하한이 글(IfcDate·IfcLabel 등)이면 빈칸 대신 「하한 ~ 상한」 글로 보입니다.
  수는 정수 자리를 줄이지 않고(1234567이 1234570으로, 25억이 2.500e+9로 보이지 않음) 각도는 「30°」처럼 붙여 써서, 속성 칸·색칠 범례·일람표 미리 보기가 같은 글이고 CSV와 정수 자리가 같습니다.
- **검색과 색칠**: 클래스·이름·속성 조건 검색, 속성 값별 색칠과 범례. 범위 값의 `<`·`>` 검색은 주어진 하한·상한 중 하나라도 맞으면 찾습니다(상한만 있는 범위 포함).
  목록·열거 값(`10 mm, 30 mm`)의 `=`·`<`·`>`도 값 하나라도 맞으면 찾고, 숫자는 단위 없이(`= 30`) 모형 단위 값으로 비교합니다
- **진단**: 스키마, 작성 프로그램, 단위, 프록시 비율, 층에 들지 않은 요소, 수량(Qto) 누락, 원점 거리
- **일람표**: 클래스·층별로 묶어 개수와 수량 합계를 내고 CSV로 저장. 층 줄(층으로 묶은 줄과 층 열)은 층 이름 글자순(1F · 2F · B1 · Roof)이 아니라
  층 목록·공간 트리와 같은 높이 차례(B1 · 1F · 2F · Roof — 높이를 모르는 층은 그 뒤, 층이 없는 줄은 맨 뒤)이고, 이름·속성을 고친 뒤에도 같은 차례입니다
- **IFC CSV 변환 쪽**([`/opencad-ifc/ifc-csv-converter/`](https://gyutae-kim.github.io/opencad-ifc/ifc-csv-converter/)): 3D 화면 없이 여러 `.ifc`·`.ifczip`의 일람표를
  앱 「일람표」(대상 「모든 요소」)와 같은 고르기·같은 CSV 바이트로 한꺼번에 만들고, 파일마다 또는 ZIP으로 받습니다.
  읽을 때 난 경고(ZIP 안 IFC 여러 개·정식 판이 아닌 스키마·FILE_SCHEMA 없음·문법 오류로 건너뛴 문장·잘린 파일)는 앱 「진단」 탭과 같은 글로 「완료」 줄 아래에 모두 보입니다
- **편집과 저장**: 이름·속성·분류를 고치고 되돌리기·다시 하기. 편집 없이 저장하면 원본과 바이트가 같고, 편집하면 고친 개체만 바뀝니다.
  새 GUID는 IFC 22자 꼴로 만들고, 저장 전에 결과 파일을 다시 읽어 확인합니다(속성·분류를 더하거나 빼거나 IFC2X3 파일의 이름을 바꿔 개체가 늘고 줄어도
  개체 수를 바르게 세어, 저장 보고에 「개체 수가 맞지 않습니다」라는 거짓 「확인할 것」을 띄우지 않고 저장한 지점을 기록합니다).
- **화면**: 한국어·영어·일본어·중국어(간체)·독일어, 밝은·어두운 테마, 터치 조작, 홈 화면에 추가하면 인터넷 없이도 열림
- **예제**: 「예제 열기」나 `?sample`로 2층 집 예제(`public/samples/opencad-sample-house.ifc`, 벽 8·슬래브 3·창 12·문 1·실 2)를 엽니다.
- **파일 주소로 열기**: 앱 주소 뒤에 `?open=<파일 주소>`를 붙이면 그 파일을 바로 엽니다(포럼·메신저에 붙이는 「이 파일 보기」 링크).
  같은 사이트 파일은 그대로 열고, 다른 사이트 파일은 https 주소만 받으며 받기 전에 확인 창으로 사이트 이름과 주소 전체를 보입니다.
  GitHub 파일 쪽 주소(`github.com/<소유자>/<저장소>/blob/<브랜치>/<경로>`)는 원본 파일 주소(`raw.githubusercontent.com/…`)로 바꿉니다.
  문서 이름은 주소 끝 마디를 푼 글에서 마지막 마디만(`%2F`·`%5C`를 풀어 생긴 경로는 뗌) 쓰고 제어 글자(`%0A` 등)는 걷습니다(RFC 6266 §4.3).
  파일은 OpenCAD 서버를 거치지 않고 브라우저가 그 사이트에서 쿠키·보낸 쪽 주소 없이 직접 받습니다(그 사이트에는 이 기기의 IP가 전해집니다).
  그 사이트가 다른 사이트의 읽기(CORS)를 막으면 받지 못하니, 그때는 파일을 내려받아 직접 엽니다. `file:`·`data:`·`javascript:` 주소, 다른 사이트의 http 주소,
  사용자 이름·암호가 든 주소는 열지 않습니다. 시작 화면 「주소로 열기」로 주소를 직접 넣을 수도 있고(직접 넣은 주소는 확인 창 없이 받음),
  주소로 연 문서는 문서 메뉴 「링크 복사」로 같은 파일을 이 앱에서 여는 링크를 복사합니다. 규칙은 opencad-site-kit의 `opencad-site-kit/open-url`입니다.
- **공유용 HTML로 저장**: 문서 메뉴 「공유용 HTML로 저장」은 지금 문서를 품은 HTML 파일 하나(`<원본 이름>.html`, 예: `house.ifc.html`)를 만듭니다.
  받는 사람은 설치 없이 아무 브라우저에서 그 파일을 열어 이 앱으로 모형을 봅니다(보기 화면은 인터넷에서 OpenCAD 앱을 불러옵니다).
  편집하지 않은 문서는 연 원본 바이트를 그대로, 편집한 문서는 「저장」과 같은 파일(원본이 `.ifczip`이면 `.ifczip`)을 넣습니다.
  파일이 그대로 들어가므로 받는 사람이 원본 파일도 꺼낼 수 있습니다. 200 MB까지이고(받는 사람의 브라우저가 파일 전체를 한 번에 풀어야 하고 메일·메신저로 보내기도 어려운 크기 —
  넘으면 그 까닭과 원본 파일을 그대로 보내라는 안내를 알림), 만드는 규칙은 opencad-site-kit의 `opencad-site-kit/share-html`입니다.
- **위챗 안 브라우저**: 위챗(MicroMessenger) 안에서 열면 시작 화면 맨 위에 「오른쪽 위 ··· → 브라우저에서 열기」 알림 띠를 보입니다(그 안에서는 저장·내보내기가 막힘).
  닫으면 그 탭에서는 다시 띄우지 않고, 띠 모듈(`opencad-site-kit/wechat`)은 위챗 안에서만 받습니다. 다른 웹페이지에 넣은 화면에서는 띄우지 않습니다.

## 방문 통계

공식 주소(gyutae-kim.github.io)에서는 다른 OpenCAD 앱과 같은 동의 상자를 띄우고 Google Analytics로 방문과 기능 사용(파일 열기 성공·실패, 저장·일람표 CSV·그림·공유용 HTML 내보내기)을 셉니다.
파일 이름·내용·입력한 주소는 보내지 않습니다. 「수집 안 함」을 고르면 보내지 않고, 다른 웹페이지에 넣은 화면(iframe)과 로컬 실행에서는 켜지지 않습니다.
설정과 이벤트는 [opencad-site-kit](https://github.com/GyuTae-Kim/opencad-site-kit)의 `OPENCAD_ANALYTICS`, 쿠키와 광고는 [개인정보 처리 안내](https://gyutae-kim.github.io/privacy.html)에 있습니다.

## 아직 안 되는 것

- 섹션 박스는 모형 축에 맞춘 상자만입니다(돌리지 못함).
- BCF 이슈, 여러 모델 겹쳐 보기, IDS 검사, 버전 비교, DXF 평면 출력
- 형상을 바꾸는 편집(요소 이동·추가·삭제). 지금은 이름·속성·분류만 고칩니다.
- 아주 큰 모형용 형상 워커 여러 개. 지금은 워커 하나가 색인과 형상을 함께 맡습니다.

납품이나 검토에 쓰는 모델은 원본 BIM 프로그램과 발주처 기준으로 다시 확인하십시오. buildingSMART 공식 제품이 아닌 개인 오픈소스 프로젝트입니다.

## 개발

CI와 같은 Node 22를 씁니다.

```bash
npm ci
npm run dev         # http://localhost:4404/
npm run typecheck
npm test
npm run build       # 형 검사, 빌드, 검색 정보와 다국어 검사
```

### 구조

| 폴더 | 하는 일 |
|---|---|
| `src/kernel/` | Part 21 글 읽기 등 공용 코드(opencad-step 사본에 덧붙이기만 함 — `src/kernel/README.md`) |
| `src/contracts/` | 모듈 사이 경계 형식(스키마 표, 개체 저장소, 모델 색인, 형상 묶음, 편집 명령, 워커 메시지) |
| `src/ifc/schema/` | EXPRESS에서 만든 스키마 표(`generated/`)와 머리의 FILE_SCHEMA로 스키마 고르기 |
| `src/ifc/parse/` | `.ifc`·`.ifczip` 열기, 개체 저장소, 역참조, 편집 덧층 |
| `src/ifc/model/` | 공간 트리·타입·속성·수량·재질·분류·진단·검색·색칠·일람표 |
| `src/ifc/geom/` | 배치·단면·돌출·회전·쓸기·B-rep·면 집합·사상 항목·불리언·개구부·색 |
| `src/ifc/write/` | 원본 바이트를 보존하는 저장, 편집 기록, 문자열 부호화, GUID, 결과 확인 |
| `src/worker/` | 모델 워커(`session.ts`): 열기 → 색인 → 형상 묶음 → 질의·편집·저장 |
| `src/app/` | 화면(시작 화면, 작업 화면, 트리, 속성, 검색, 색칠, 일람표, 저장) |
| `src/convert/`, `ifc-csv-converter/` | 앱 안 도구 쪽 「IFC CSV 변환」(정적 안내 HTML과 파일 차례·결과 목록·ZIP — 모델 워커를 형상 없이 열어 앱과 같은 일람표 질의·CSV 쓰기) |
| `site/` | 검색 정보(`metadata.json`, 도구 쪽은 `pages.mjs`·`pages/`), 다국어 사전(`locales/`), 콘텐츠 수정일 |
| `tools/` | 스키마 표 생성기, 예제 집 생성기, 공유 표지 배치, 사이트 설정 |

### 스키마 표 다시 만들기

buildingSMART가 공개한 EXPRESS 파일 세 개를 `.runtime/schema/`에 받은 뒤(저장소에는 넣지 않음) 실행합니다.
받을 주소와 확인할 SHA-256은 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)에 있습니다.

```bash
npm run gen:schema
```

### 예제 집과 공유 표지

```bash
node tools/sample/make-sample.mjs       # public/samples/opencad-sample-house.ifc
node tools/cover/make-cover.mjs <앱 화면 1440×900 PNG>   # .runtime/cover/cover.html → 1200×630 JPEG로 찍어 public/og-opencad-ifc.jpg
```

### 콘텐츠 수정일

앱 기능이나 화면이 바뀌면 `npm run update:content-dates`로 `site/content-history.json`을 갱신합니다. 빠지면 빌드의 검색 정보 검사가 실패합니다.

## 라이선스

[MIT](LICENSE). 스키마 표의 출처는 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)에 있습니다.
기여 방법은 [CONTRIBUTING.md](CONTRIBUTING.md), 보안 신고는 [SECURITY.md](SECURITY.md), 행동 강령은 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)를 보십시오.
