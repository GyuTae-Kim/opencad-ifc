/// <reference lib="webworker" />
/**
 * 모델 워커: 파일 하나를 열고 색인·형상·질의·편집·저장을 맡는다(본체는 session.ts).
 * 화면은 src/app/workers.ts가 import.meta.glob으로 이 파일을 찾아 만든다.
 */
import type { ToModel } from '../contracts';
import { ModelSession } from './session';

declare const self: DedicatedWorkerGlobalScope;

const session = new ModelSession((msg, transfer) => self.postMessage(msg, transfer ?? []));

self.addEventListener('message', (e: MessageEvent<ToModel>) => {
  void session.receive(e.data);
});

// 잡지 못한 오류는 req 0 오류로 알린다(화면은 워커가 죽은 것으로 보고 다시 만든다)
self.addEventListener('error', (e) => {
  self.postMessage({ t: 'error', req: 0, code: 'crash', message: e.message || '워커 오류' });
});
