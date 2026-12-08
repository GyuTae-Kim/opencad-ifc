import type { ExpressId } from '../../contracts/ids';

/**
 * 편집·저장 오류. code는 화면이 번역 사전에서 찾는 열쇠이고 message는 한국어 원문이다.
 * 워커는 이 오류를 그대로 'error' 알림(code·message)으로 돌려준다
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
