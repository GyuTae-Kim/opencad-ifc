/**
 * 시험이 아무 일 없이 기다린 시간을 지킨다(setupFiles — 모든 시험 파일 앞에서 읽힌다). 조건이 끝내 참이 되지 않는데 시간 한도까지 기다린 뒤 그대로 통과하는 시험은 CI와 고치는 사람의 시간만 쓰고,
 * 무엇을 기다렸는지도 지키지 못한다(DWG 717차의 시험 하나가 나오지 않는 물음 글을 15초 기다리고 통과했다).
 * 재는 것은 이벤트 루프가 논 시간이라 기계가 바빠도 늘지 않는다. 1초부터 CI 기록에 한 줄, IDLE_MAX부터 실패.
 * vi.waitFor는 간격을 적지 않으면 5 ms마다 본다(vitest 기본은 50 ms — 바로 참이 되는 조건도 한 번에 50 ms씩 놀아, 많이 쓰는 여덟 파일이 14.1초 가운데 8초를 그렇게 썼다).
 * 얼마나 기다릴지 적지 않으면 10초까지 기다린다(133차. vitest 기본은 1초 — 셈이 나뉘어 도는 화면을 느린 CI가 1초 안에 끝내지 못해 DWG 831차와 STEP 624차의 CI가 떨어졌다)
 */
import { performance as real } from 'node:perf_hooks';
import { afterEach, beforeEach, vi } from 'vitest';

export const IDLE_MAX = 8_000;
/** vi.waitFor가 얼마나 기다릴지 적지 않았을 때(ms) */
export const WAIT = 10_000;
/** 정말 기다려야 하는 시험(자식 프로세스를 돌림) — 파일마다 까닭과 함께 */
export const WAITS: Readonly<Record<string, string>> = {};

/** 논 시간(ms)이 알릴 만하면 그 글, 아니면 null */
export function idleNote(file: string, name: string, idle: number): string | null {
  return idle < 1_000 || file in WAITS ? null : `아무 일 없이 ${(idle / 1000).toFixed(1)}초 기다림: ${file} > ${name}`;
}
/** 논 시간이 IDLE_MAX부터면 던지고, 그 아래면 log로 알린다 */
export function checkIdle(file: string, name: string, idle: number, log: (line: string) => void): void {
  const note = idleNote(file, name, idle);
  if (!note) return;
  if (idle >= IDLE_MAX) throw new Error(`${note} — 기다리는 조건이 참이 되는지 보고, 정말 기다려야 하면 WAITS에 까닭을 적는다(tests/idle-wait.ts)`);
  log(note);
}

let from = real.eventLoopUtilization();
beforeEach(() => {
  from = real.eventLoopUtilization();
});
afterEach((c) => checkIdle(c.task.file.name, c.task.name, real.eventLoopUtilization(from).idle, (line) => console.log(line)));

type How = Parameters<typeof vi.waitFor>[1];
/** vi.waitFor에 넘길 간격과 한도 */
export const waits = (how?: How): { interval?: number; timeout?: number } => ({ interval: 5, timeout: WAIT, ...(typeof how === 'number' ? { timeout: how } : how) });
const waitFor = vi.waitFor;
vi.waitFor = (check, how) => waitFor(check, waits(how));
