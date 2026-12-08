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
