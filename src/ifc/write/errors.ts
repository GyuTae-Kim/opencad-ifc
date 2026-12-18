import type { ExpressId } from '../../contracts/ids';
import { bidiEdges } from '../../kernel/archive';

/**
 * 편집·저장 오류. code는 갈래 이름이고 message는 한국어 원문이다.
 * 워커는 이 오류를 그대로 'error' 알림(code·message)으로 돌려주고, 화면은 message를 번역 사전(site/locales)으로 옮긴다
 * (app/client.ts editErrorText·saveErrorText — 틀 {n} 자리의 번호·파일 값은 그대로). 이 폴더에 한국어 글을 새로 쓰면
 * 사전에도 넣는다(tests/app/i18n.test.ts가 빠진 것을 잡는다)
 */
export class EditError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly id?: ExpressId,
  ) {
    super(message);
    this.name = 'EditError';
  }
}

/**
 * 오류 글·명령 이름에 넣는 파일·입력 값(속성 세트·속성 이름, 분류 코드, 넣은 값, 인자 원문)을 FSI…PDI로 가둔다(kernel archive·parse/open과 같은 꼴).
 * 화면은 이 글을 틀 자리 값까지 옮기므로(uiText), 갇히지 않은 값이 사전 열쇠와 같으면(「형식」「분류」 등) 함께 옮겨졌다. 값의 방향 글자도 앞뒤 글을 뒤집지 않는다
 */
export const fileValue = (s: string): string => (s ? String.fromCharCode(0x2068) + bidiEdges(s) + String.fromCharCode(0x2069) : s);
