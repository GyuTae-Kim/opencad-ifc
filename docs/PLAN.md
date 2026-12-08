# opencad-ifc 작업 계획 (1단계)

브라우저에서 IFC(ISO 16739) 파일을 열고, 살펴보고, 고쳐 저장하는 프로그램입니다. 뷰어에 그치지 않고 실무에 쓸 수 있는 수준을 목표로 합니다.
OpenCAD 원칙을 따릅니다.

- 직접 만든 클린룸 코드만 씁니다. web-ifc·IfcOpenShell·xeokit 등의 코드와 시험 파일은 보지도 쓰지도 않습니다. 공개 명세(buildingSMART)만 참고합니다.
- 파일은 서버로 보내지 않고 브라우저(워커)에서 처리합니다.
- 화면 문구는 다섯 언어입니다. 한국어 원문이 사전 열쇠이고 en·ja·zh-CN·de 사전을 둡니다.
- 라이선스는 MIT입니다.

## 1차 출시 범위 (A)

1. `.ifc`·`.ifczip` 열기(IFC2X3·IFC4·IFC4X3). 워커에서 파싱하고 형상은 받는 대로 표시. 진행률·취소·메모리 경고
2. 모델 진단: 스키마, 작성 프로그램, 단위, 프록시 비율, 층 미배정, 수량(Qto) 누락, 원점 거리
3. 공간 트리(대지·건물·층·실·요소)와 클래스·타입 트리
4. 숨김·격리·X-ray·층 격리. IfcSpace·개구부는 기본으로 숨김
5. 속성 패널: Pset·Qto(단위 포함), 타입에서 물려받은 속성, 재질 층, 분류, GUID 복사
6. 속성 조건 검색·필터, 속성별 색칠과 범례
7. 측정(거리·면적·각도·스냅), 단면 평면·섹션 박스·층 평면 보기
8. 일람표·수량 CSV 내보내기
9. 속성·이름·분류 편집과 유효한 IFC 저장. 편집 없이 저장하면 원본과 바이트가 같아야 합니다
10. 터치 조작, 중국어 문자열(\X2\·\X4\·\X\) 해독, 큰 좌표 처리(shift)

BCF·여러 모델·IDS·버전 비교·DXF 평면 출력은 2단계로 미룹니다.

## 모듈과 소유 폴더

경계 형식은 `src/contracts/`에 있습니다(contracts v1). 리드만 고치며, 바꿔야 하면 리드에게 알립니다.

| 모듈 | 폴더 | 담당 | 가져올 수 있는 것 |
|---|---|---|---|
| 공용 코드 | `src/kernel/` | 리드(`part21.ts`에 덧붙이는 API는 A) | 없음. STEP 사본이며 덧붙이기만 합니다. `README.md` 참고 |
| 스키마 | `src/ifc/schema/`, `tools/schema/` | A | contracts |
| 파싱 | `src/ifc/parse/` | A | kernel, schema, contracts |
| 모델 | `src/ifc/model/` | B | parse, schema, contracts, `kernel/part21`(값 형식) |
| 형상 | `src/ifc/geom/` | C | kernel, parse, schema, contracts. viewer3d는 형식만 |
| 쓰기 | `src/ifc/write/` | E | kernel, parse, schema, model, contracts |
| 워커 | `src/worker/` | 리드 | `src/ifc/*` 전부 |
| 화면 | `src/app/`, `index.html`, `site/`, `public/`, `tools/site*`, `vite.config.ts` | D | contracts, `worker/protocol` 형식, viewer3d, site-kit. `src/ifc/*`는 값으로 가져오지 않음 |

시험은 같은 구조로 `tests/<모듈>/` 아래에 두고, 각 폴더 주인이 맡습니다.

## 함께 지킬 규칙

- 자기 폴더 밖의 파일은 고치지 않습니다. `package.json`·`tsconfig.json`·`src/contracts/`는 리드만 고칩니다. 필요한 것이 있으면 보고에 적습니다.
- 다른 모듈이 아직 없으면 경계 형식(`src/contracts`)에 맞춘 작은 시험용 대역(가짜 저장소·작은 스키마 표)을 자기 시험 폴더 안에 만들어 씁니다. 통합 때 리드가 실제 구현으로 바꿉니다.
- 커밋하지 않습니다. 리드가 통합해서 커밋합니다.
- 낮은 부하를 지킵니다. 시험은 자기 시험 파일만, 아래 꼴로 한 번에 하나씩 돌립니다.
  `nice -n 19 /usr/bin/lockf -k /private/tmp/claude-501/s/267902617853/scratchpad/opencad-node.lock npx vitest run tests/<자기 폴더>`
  전체 시험·빌드·헤드리스 브라우저·큰 표본 측정은 돌리지 않습니다.
- 시험 자료는 손으로 쓴 작은 `.ifc` 글만 커밋합니다. 인터넷에서 파일을 내려받지 않습니다.
- 코드 주석은 한국어로, 기존 OpenCAD 코드처럼 「왜」를 짧게 적습니다.
- 속성은 번호보다 이름으로 찾습니다(`schema.attrIndex`). 단, 형상 자원 엔터티(IfcCartesianPoint 등)처럼 스키마 판본 사이에 순서가 같은 것은 번호를 써도 되며, 그때는 판본별 차이를 주석에 적습니다.
