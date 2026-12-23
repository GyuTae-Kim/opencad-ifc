/**
 * 진짜 모델 워커 본체(ModelSession)를 그 자리에서 돌리는 워커(24차). 앱과 워커의 「고친 내용」 셈이 갈라지는지, 고친 뒤 화면이 새 값을 보이는지는
 * 정해 둔 답을 내는 가짜 워커(fakes.ts)로는 볼 수 없다. 메시지는 다음 차례에 넘기고, 답은 진짜 워커처럼 다음 차례(매크로태스크)에 온다.
 * 그만둔 워커의 답과, 시험 파일이 끝나 화면(document)이 걷힌 뒤의 답은 넘기지 않는다: 고른 요소의 형상을 셈하던 답이 늦게 와 화면 글을 쓰려다
 * 「document is not defined」로 배포가 실패했다(59차 — 시험은 모두 통과했다). 시험마다 따로 적던 같은 대역 다섯을 여기로 모았다
 */
import type { WorkerLike } from '../../src/app/client';
import type { ToModel } from '../../src/contracts';
import { ModelSession } from '../../src/worker/session';

export class LocalWorker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onerror: ((ev: ErrorEvent) => unknown) | null = null;
  onmessageerror: ((ev: MessageEvent) => unknown) | null = null;
  /** 받은 메시지의 종류 */
  readonly got: string[] = [];
  terminated = false;
  private readonly screen = globalThis.document;
  private readonly session = new ModelSession((data) =>
    setTimeout(() => {
      if (!this.terminated && globalThis.document === this.screen) this.onmessage?.({ data } as MessageEvent);
    }, 0),
  );

  postMessage(msg: unknown): void {
    this.got.push((msg as ToModel).t);
    void Promise.resolve().then(() => this.session.receive(msg as ToModel));
  }
  terminate(): void {
    this.terminated = true;
  }
}
