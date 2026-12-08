# 제3자 고지

## IFC 스키마 (buildingSMART International)

`src/ifc/schema/generated/`의 표는 buildingSMART International Ltd.가 공개한 IFC EXPRESS 스키마에서
`tools/schema/gen-schema.mjs`로 생성했습니다. 표에는 파일을 주고받는 데 필요한 사실(엔터티·형 이름,
속성 순서와 형, 상속 관계, 역속성 대응)만 담았고, WHERE 규칙·함수·RULE·설명 글은 담지 않았습니다.
EXPRESS 원본 파일은 이 저장소에 넣지 않습니다.

| 판 | 원본 | SHA-256 |
|---|---|---|
| IFC2X3 TC1 | https://raw.githubusercontent.com/buildingSMART/Standards-builds/main/IFC/RELEASE/IFC2x3/TC1/EXPRESS/IFC2X3_TC1.exp | `bf89eda341bccec041df37dffb79f0b8d4e3d5411d07541560d05bf69d53fc3a` |
| IFC4 ADD2 TC1 | https://raw.githubusercontent.com/buildingSMART/Standards-builds/main/IFC/RELEASE/IFC4/ADD2_TC1/EXPRESS/IFC4.exp | `a3e46d39a85c2b683e7167572165d74b4ff6f8ef7e7c1e7f314a4980a63c9edb` |
| IFC4X3 ADD2 | https://raw.githubusercontent.com/buildingSMART/Standards-builds/main/IFC/RELEASE/IFC4_3/HTML/IFC4X3_ADD2.exp | `f67c8762b13a099c28082061e6f16b9ef1284ceec34069792afc702725675860` |

IFC(Industry Foundation Classes, ISO 16739)는 buildingSMART International Ltd.의 공개 표준입니다.
Copyright © buildingSMART International Limited. 출처: https://www.buildingsmart.org/

## opencad-step (같은 저자, MIT)

`src/kernel/`은 같은 저자의 `opencad-step`(MIT)에서 복사한 코드입니다. 출처 커밋은 `src/kernel/README.md`에 있습니다.
