/**
 * 같은 스레드 워커(localworker.ts)의 늦은 답(60차 준비): 시험 파일이 끝나 화면이 걷힌 뒤에 온 답이 화면 글을 쓰려다 「document is not defined」를 내면,
 * 시험은 모두 통과해도 묶음이 실패한다(59차의 배포가 그랬다)
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { until } from './fakes';
import { LocalWorker } from './localworker';

afterEach(() => void vi.unstubAllGlobals());

it('그만둔 워커와 화면이 걷힌 뒤의 답은 넘기지 않는다', async () => {
  const heard: string[] = [];
  const ask = (name: string): LocalWorker => {
    const worker = new LocalWorker();
    worker.onmessage = () => heard.push(name);
    worker.postMessage({ t: 'query', req: 1, q: { q: 'element', id: 1 } });
    return worker;
  };
  vi.stubGlobal('document', {});
  ask('걷힌 화면');
  vi.stubGlobal('document', undefined);
  ask('그만둠').terminate();
  // 뒤에 물은 것이 답을 받았으면 앞의 둘도 답할 때가 지났다
  ask('그대로');
  await until(() => heard.includes('그대로'));
  expect(heard).toEqual(['그대로']);
});

it('모델 워커 본체를 돌리는 대역은 localworker.ts 하나뿐이다', () => {
  const root = join(import.meta.dirname, '..');
  const own = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && /class \w+ implements WorkerLike[^]*?= new ModelSession\(/.test(readFileSync(join(root, f), 'utf8')));
  expect(own).toEqual([join('app', 'localworker.ts')]);
});
