// @vitest-environment jsdom
/** 시험 파일이 끝난 뒤나 문서를 거둔 뒤에 울리는 시계를 부르지 않는다(tests/file-end-timers.ts). 모든 시험에 걸려 있는지는 idlewait.test.ts가 본다 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileTimers } from './file-end-timers';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('시험 파일 끝의 시계', () => {
  it('건 시계는 울리거나 비울 때까지 적혀 있고, 파일이 끝나기 전에 걸었든 뒤에 걸었든 끝난 뒤에는 부르지 않는다', async () => {
    const s = fileTimers();
    const [long, tick] = [setTimeout(() => {}, 60_000), setInterval(() => {}, 60_000)];
    expect([s.open, s.pending.has(long), s.pending.has(tick)]).toEqual([true, true, true]);
    clearTimeout(long);
    clearInterval(tick);
    expect([s.pending.has(long), s.pending.has(tick)]).toEqual([false, false]);
    const calls: string[] = [];
    const before = setTimeout(() => calls.push('끝나기 전에 건 것'), 0);
    s.open = false;
    const after = setTimeout(() => calls.push('끝난 뒤에 건 것'), 0);
    try {
      await vi.waitFor(() => expect([s.pending.has(before), s.pending.has(after)]).toEqual([false, false]));
    } finally {
      s.open = true;
    }
    setTimeout(() => calls.push('다시 연 뒤에 건 것'), 0);
    await vi.waitFor(() => expect(calls).toEqual(['다시 연 뒤에 건 것']));
  });

  it('걸 때의 문서를 거두거나 다른 문서를 심으면 부르지 않는다', async () => {
    const s = fileTimers();
    const calls: string[] = [];
    vi.stubGlobal('document', {});
    const gone = setTimeout(() => calls.push('거둔 문서'), 0);
    vi.unstubAllGlobals();
    setTimeout(() => calls.push('이 문서'), 0);
    await vi.waitFor(() => expect(calls).toContain('이 문서'));
    expect([calls, s.pending.has(gone)]).toEqual([['이 문서'], false]);
  });
});
