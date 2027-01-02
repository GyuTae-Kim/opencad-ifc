/// <reference lib="webworker" />
/**
 * 주차 칸마다 대는 길을 찾는 워커(136차): 칸의 묶음 하나를 받아 하나씩 찾는 대로 알린다. 찾는 셈은 app/bayfind.ts, 나눠 맡기고 멈추는 것은 app/bayjobs.ts
 * 이름이 *.worker.ts가 아닌 까닭: 첫 화면이 모델 워커를 찾는 표(app/workers.ts의 glob)에 들지 않게 한다. 멈출 때는 워커를 끝낸다
 */
import { type BayFound, type BayWorld, findBays } from '../app/bayfind';

declare const self: DedicatedWorkerGlobalScope;
export type FromBays = { i: number; found: BayFound } | { done: true };

self.addEventListener('message', ({ data }: MessageEvent<BayWorld>) => {
  const tell = (m: FromBays): void => self.postMessage(m);
  const steps = findBays(data, (i, found) => tell({ i, found }));
  while (!steps.next().done);
  tell({ done: true });
});
