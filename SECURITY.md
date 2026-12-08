# 보안 문제 신고

> **English:** Please report vulnerabilities privately through
> [GitHub's private vulnerability reporting](https://github.com/GyuTae-Kim/opencad-ifc/security/advisories/new).
> If that form isn't available, open an issue asking for a contact, without technical details. Only the deployed app (the `main` branch) is supported.

## 신고하는 곳

[GitHub 비공개 취약점 신고](https://github.com/GyuTae-Kim/opencad-ifc/security/advisories/new)로 알려 주십시오.
신고 내용은 관리자에게만 보입니다.
그 양식이 열리지 않으면 공개 이슈에 재현 방법이나 공격 방법은 쓰지 말고, 연락 방법만 요청해 주십시오.

## 지원하는 판

배포된 앱([gyutae-kim.github.io/opencad-ifc](https://gyutae-kim.github.io/opencad-ifc/), `main` 브랜치)만 고칩니다. 고친 내용은 `main`에 병합되면 바로 배포됩니다.

## 특히 살펴 주실 곳

- **파일 읽기**
  - 조작한 IFC·IFCZIP 파일로 앱이 멈추거나(끝나지 않는 반복, 메모리를 끝없이 씀, 작은 파일이 크게 풀리는 압축 폭탄) 탭이 죽는 길
  - 파일 안의 글(요소 이름, 속성 값, 분류, 작성 프로그램)이 페이지에 HTML이나 스크립트로 들어가는 길
- **저장**: 편집한 값이 저장한 IFC의 다른 개체나 머리를 깨뜨리거나, 편집하지 않은 바이트를 바꾸는 길
- **서비스 워커와 방문 통계**: 다른 출처의 응답을 담거나 내주는 길, 파일 이름이나 내용이 통계로 나가는 길

다국어 페이지, 검색 정보, 서비스 워커, 방문 통계는 공용 도구 [opencad-site-kit](https://github.com/GyuTae-Kim/opencad-site-kit)에서 옵니다.
그 코드의 문제는 [opencad-site-kit의 비공개 신고](https://github.com/GyuTae-Kim/opencad-site-kit/security/advisories/new)로 알려 주셔도 됩니다.
