/** 헛기다림 지킴이(tests/idle-wait.ts)가 모든 시험에 걸려 있고, 문턱에서 알리거나 실패하며, vi.waitFor를 촘촘히 보게 하는지 */
import { afterEach, expect, it, vi } from 'vitest';
import config from '../vite.config';
import { checkIdle, IDLE_MAX, waits } from './idle-wait';

afterEach(() => vi.useRealTimers());

it('모든 시험 파일 앞에서 읽힌다. 시계 지킴이(file-end-timers.ts)가 첫째라 뒤에 걸리는 시계를 모두 본다', () => {
  expect((config as { test: { setupFiles: string[] } }).test.setupFiles).toEqual(['./tests/compile-cache.ts', './tests/file-end-timers.ts', './tests/idle-wait.ts', './tests/fast-dom.ts']);
});
it('1초부터 알리고, IDLE_MAX부터 실패한다', () => {
  const said: string[] = [];
  const say = (line: string): void => void said.push(line);
  checkIdle('a.test.ts', '짧음', 999, say);
  expect(said).toEqual([]);
  checkIdle('a.test.ts', '물음', IDLE_MAX - 1, say);
  expect(said).toEqual(['아무 일 없이 8.0초 기다림: a.test.ts > 물음']);
  expect(() => checkIdle('a.test.ts', '물음', IDLE_MAX, say)).toThrow('아무 일 없이 8.0초 기다림: a.test.ts > 물음');
});
it('vi.waitFor는 5 ms마다 보고, 적은 간격과 시간 한도는 그대로 따른다', async () => {
  // 가짜 시계에서는 볼 때마다 간격만큼 시계가 간다
  vi.useFakeTimers();
  const spent = async (how?: Parameters<typeof vi.waitFor>[1]): Promise<number> => {
    const from = Date.now();
    let n = 0;
    await vi.waitFor(() => expect(++n).toBe(3), how);
    return Date.now() - from;
  };
  expect(await spent()).toBe(15);
  expect(await spent(2_000)).toBe(15);
  expect(await spent({ interval: 20 })).toBe(60);
  await expect(vi.waitFor(() => expect(0).toBe(1), 30)).rejects.toThrow();
  // 얼마나 기다릴지 적지 않으면 1초가 아니라 10초까지(133차)
  expect([waits(), waits(30), waits({ interval: 20 }), waits({ timeout: 1_000 }), (config as { test: { hookTimeout: number } }).test.hookTimeout]).toEqual([{ interval: 5, timeout: 10_000 }, { interval: 5, timeout: 30 }, { interval: 20, timeout: 10_000 }, { interval: 5, timeout: 1_000 }, 120_000]);
});
