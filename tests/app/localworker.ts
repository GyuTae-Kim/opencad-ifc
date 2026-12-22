/**
 * 진짜 모델 워커 본체(ModelSession)를 그 자리에서 돌리는 워커(24차). 앱과 워커의 「고친 내용」 셈이 갈라지는지, 고친 뒤 화면이 새 값을 보이는지는
 * 정해 둔 답을 내는 가짜 워커(fakes.ts)로는 볼 수 없다. 답은 진짜 워커처럼 다음 차례(매크로태스크)에 온다
 */
import type { WorkerLike } from '../../src/app/client';
import type { ToModel } from '../../src/contracts';
import { ModelSession } from '../../src/worker/session';

export class LocalWorker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onerror = null;
  onmessageerror = null;
  private readonly session = new ModelSession((data) => setTimeout(() => this.onmessage?.({ data } as MessageEvent), 0));

  postMessage(msg: unknown): void {
    void this.session.receive(msg as ToModel);
  }
  terminate(): void {}
}
