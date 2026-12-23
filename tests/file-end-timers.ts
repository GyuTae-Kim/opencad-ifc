/**
 * 시험 파일이 끝나 화면(jsdom)을 닫은 뒤, 또는 시험이 심은 문서를 거둔 뒤에 앱이 걸어 둔 시계가 울리면 `document is not defined`가 나고, Vitest는 시험이 모두
 * 통과해도 실행을 실패시킨다(「Unhandled Errors」 — NC 266 · 556차와 59차 배포). 배포는 한 러너에서 모든 시험을 돌려 차례가 PR과 달라 거기서만 드러난다.
 * setupFiles의 첫째로 모든 시험 파일 앞에서 읽힌다. 문서가 있는 동안 건 setTimeout · setInterval을 적어 두고, 파일 끝에 남은 것을 비우며,
 * 걸 때의 문서가 전역에 없으면(거뒀거나 다른 것으로 바뀜) 울려도 부르지 않는다. 문서 없이 건 시계와 시험 안의 시계 동작은 그대로다.
 * tests/file-end-timers.test.ts와 idlewait.test.ts가 본다
 */
import { afterAll } from 'vitest';

type SetTimer = (fn: unknown, ms?: number, ...args: unknown[]) => unknown;
type ClearTimer = (id?: unknown) => void;

export interface FileTimers {
  /** 이 파일이 아직 끝나지 않았는가 */
  open: boolean;
  /** 아직 울리지 않은 시계 */
  readonly pending: Set<unknown>;
}

const KEY = '__opencadFileTimers';
const g = globalThis as unknown as Record<string, unknown>;
/** 시험 파일을 읽기 전에 문서가 없었나(node 환경) */
const bare = g.document === undefined;
const clearT = g.clearTimeout as ClearTimer;

/** 지금 시험 파일의 시계 */
export const fileTimers = (): FileTimers => g[KEY] as FileTimers;

function install(): FileTimers {
  const have = g[KEY] as FileTimers | undefined;
  if (have) return have;
  const s: FileTimers = { open: true, pending: new Set() };
  for (const [name, off, repeat] of [['setTimeout', 'clearTimeout', false], ['setInterval', 'clearInterval', true]] as const) {
    const real = g[name] as SetTimer;
    const clear = g[off] as ClearTimer;
    g[name] = (fn: unknown, ms?: number, ...args: unknown[]): unknown => {
      const own = g.document;
      if (typeof fn !== 'function' || (bare && own === undefined)) return real(fn, ms, ...args);
      // 파일이 끝난 뒤에 건 것(늦게 온 답이 건 것)도 부르지 않는다
      const live = s.open;
      const id = real(() => {
        if (!repeat) s.pending.delete(id);
        if (live && s.open && g.document === own) (fn as (...a: unknown[]) => unknown)(...args);
      }, ms);
      s.pending.add(id);
      return id;
    };
    g[off] = (id: unknown): void => {
      s.pending.delete(id);
      clear(id);
    };
  }
  g[KEY] = s;
  return s;
}

const s = install();
s.open = true;
afterAll(() => {
  s.open = false;
  for (const id of s.pending) clearT(id);
  s.pending.clear();
});
