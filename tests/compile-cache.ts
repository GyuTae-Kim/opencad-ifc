/**
 * 시험 파일마다 앱의 코드를 다시 컴파일하지 않게 V8의 컴파일 결과를 디스크에 두고 다시 쓴다(시간만 — 실행하는 코드는 같다). 시험 도우미이고 앱에는 들지 않는다.
 *
 * - 까닭: vitest는 시험 파일마다 새 프로세스에서 모듈 수백 개를 vm.runInThisContext(글)로 처음부터 컴파일한다. 불러오는 CPU의 40%가 그것이었다(2026-12-25 프로파일).
 * - 이름은 글 전체의 해시다: 글이 한 글자라도 다르면 다른 것을 쓴다(V8은 글의 길이만 보므로 여기서 가른다). V8의 판이나 설정이 다르면 V8이 거절하고, 그러면 그냥 컴파일한다.
 * - 파일이 끝날 때 적는다: 그때까지 부른 함수의 것까지 들어 다음 파일에서 다시 컴파일할 것이 적다. 다른 일꾼이 함께 적어도 되게 새 이름으로 적고 옮긴다.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { afterAll } from 'vitest';

const DIR = join(process.cwd(), 'node_modules/.cache/opencad-compile', process.versions.v8);
/** 이보다 짧은 글은 컴파일이 더 빠르다 */
const LEAST = 1024;

type Run = typeof vm.runInThisContext & { fresh?: [at: string, script: vm.Script][] };
if (!(vm.runInThisContext as Run).fresh) {
  const plain = vm.runInThisContext;
  const run = ((code: string, options?: vm.RunningCodeOptions | string) => {
    if (typeof options !== 'object' || code.length < LEAST) return plain(code, options);
    const at = join(DIR, createHash('sha1').update(code).digest('hex'));
    let cachedData: Buffer | undefined;
    try {
      cachedData = readFileSync(at);
    } catch {
      // 처음 보는 글이다
    }
    const script = new vm.Script(code, { ...options, cachedData });
    if (!cachedData || script.cachedDataRejected) run.fresh!.push([at, script]);
    return script.runInThisContext(options);
  }) as Run;
  run.fresh = [];
  vm.runInThisContext = run;
}
// 맨 앞의 앞채비라 이 고리는 파일의 맨 끝에 돈다. 한 일꾼에서 여러 파일이 잇달아 돌아도 파일마다 적는다
afterAll(() => {
  const list = (vm.runInThisContext as Run).fresh?.splice(0) ?? [];
  if (!list.length) return;
  mkdirSync(DIR, { recursive: true });
  for (const [at, script] of list) {
    const part = `${at}.${process.pid}`;
    writeFileSync(part, script.createCachedData());
    renameSync(part, at);
  }
});
