# kernel (공용 코드 임시 사본)

형식과 무관한 Part 21 파서·수학·NURBS·곡선·곡면·면 삼각화·메시 분석·압축 해제 코드입니다.
`opencad-step`의 `a7ef451b`(origin/main, 2026-12-08)에서 고치지 않고 복사했습니다.

| 파일 | 원본 |
|---|---|
| `part21.ts` | `opencad-step/src/part21.ts` |
| `math.ts` | `opencad-step/src/math.ts` |
| `nurbs.ts` | `opencad-step/src/nurbs.ts` |
| `curves.ts` | `opencad-step/src/curves.ts` |
| `surfaces.ts` | `opencad-step/src/surfaces.ts` |
| `tessellate.ts` | `opencad-step/src/tessellate.ts` |
| `analysis.ts` | `opencad-step/src/analysis.ts` |
| `archive.ts` | `opencad-step/src/archive.ts` |

나중에 공용 패키지(`opencad-kernel`)로 떼어 STEP과 함께 쓸 계획입니다. 그 전까지 이 폴더를 고칠 때는
같은 고침을 STEP에도 넣을지 함께 적습니다. IFC 쪽 필요로 덧붙이는 API(`span`·`argSpans`·`forEachRef`·
`encodeStepString`·`formatReal` 등)는 덧붙이기만 해서 STEP 동작을 바꾸지 않습니다.

## IFC 쪽 덧붙임(`part21.ts`, 파싱 담당 A — 2026-12-09)

덧붙이기만 했고 기존 동작은 그대로입니다(`tests/kernel/part21.test.ts` 통과). 시험은 `tests/ifc/parse/part21-additions.test.ts`.
STEP에 되돌려 넣을지: 모두 STEP 동작을 바꾸지 않는 선택 기능이라, 공용 패키지로 뗄 때 그대로 넣으면 됩니다.

| 덧붙인 것 | 하는 일 |
|---|---|
| `new StepFile(bytes, opts?: StepFileOptions)` | `cacheLimit`(캐시 상한, 기본 400,000 — compact면 20,000), `onProgress(fraction)`(읽은 바이트 기준 약 1%마다, 끝에 1), `compact`(번호 찾기를 밀집 표·Map 대신 정렬 번호 이분 탐색으로 — 번호가 오름차순이면 추가 메모리 0), `decodeRaw(bytes)`(UTF-8이 아닌 따옴표 글 날 바이트 풀개 — 주면 CP949 추정·Latin-1 대신) |
| `decodeStepString(b, s, e, legacy?, raw?)` | 다섯째 인자 `raw` — 위 `decodeRaw`와 같은 풀개(주지 않으면 예전과 같다) |
| `get maxId` | 가장 큰 인스턴스 번호 |
| `get dataRange` · `get headerRange` | DATA 구역 내용 [첫 `DATA;` 뒤, 마지막 DATA를 닫는 `ENDSEC` 첫 바이트) · HEADER 구역 내용. 없으면 [0, 0], 닫히지 않은 DATA는 끝이 파일 길이 |
| `slot(id)` · `typeIndices()` · `COMPLEX_TYPE` | 색인 자리(파일 순서, `allIds()` 첨자)와 자리별 형식 이름 번호(`typeNames` 첨자, 복합은 `COMPLEX_TYPE`) — 개체 객체 없이 형별 색인을 만들려고 |
| `span(id)` | 문장 전체 원본 바이트 [`#` 위치, `;` 다음). 이 때문에 개체당 4바이트(문장 시작 위치 배열)가 늘었다 |
| `argSpans(id, maxArgs?)` | 단순 인스턴스의 맨 바깥 인자 바이트 [시작, 끝) 쌍(앞뒤 공백·주석 제외, 빈 인자는 시작 = 끝, `()`은 0개). 복합·없는 번호는 null. `maxArgs`면 앞 인자만 |
| `forEachRef(id, cb(ref, argIndex))` | 값을 만들지 않고 인자 안 `#n`(과 `@n`)만 훑는다. 문자열·2진·주석 안은 건너뛴다. 복합 인스턴스는 부분마다 인자 번호를 이어 센다 |
| `get index` · `opts.index` | 다 훑은 색인(structured clone으로 넘길 수 있는 값)과, 그것을 받아 바이트를 다시 훑지 않고 세우는 길(74차 — 형상을 나눠 만드는 워커) |

74차에 형식 이름 찾기(`internBytes`)를 고쳤습니다. 개체마다 이름 글을 만들어 표에서 찾던 것을, 바이트의 해시로 앞서 본 이름과 먼저 견줍니다. 이름과 번호는 같습니다. 짧은 글을 만들 때(`latin1`)도 글마다 배열을 새로 만들지 않습니다.
STEP에도 그대로 쓸 수 있습니다: 개체가 많은 파일의 색인 시간에서 이름 글을 만드는 몫(IFC 68 MB에서 0.5초 가운데 0.16초)이 거의 없어집니다.

102차에 `tessellatePlanarLoops`에 넷째 인자 `every`를 덧붙였습니다. 참이면 `earcut` 대신 `triangulateRobust`로 나눠, 곧은 변 가운데의 고리 점까지 모두 씁니다(이웃 면이 그 점을 쓰면 빼는 것이 틈이 됩니다). 주지 않으면 전과 같습니다.
STEP의 평면 면도 같은 셈을 쓰면 같은 틈이 날 수 있으니, 공용 패키지로 뗄 때 함께 봅니다.
