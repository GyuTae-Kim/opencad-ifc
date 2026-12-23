/**
 * 앞에 저장한 CSV와 견주는 기능의 문(49차). 견줄 CSV를 고를 때 받는 조각이라, 간섭 탭(clashview.ts)은 여기서 형만 바로 읽고 나머지는 `import('./pasts')`로 쓴다.
 */
import { clashTable, halfClash, type Past } from './clashpast';
import { halfPass, passTable, type PassPast } from './passpast';
import { heads, PastError } from './pastcsv';

export { comparePast, GROUPS, REASONS, turnsCsv } from './clashpast';
export { comparePass } from './passpast';
export { passTurns } from './passturns';
export { PastError };

/** 저장한 간섭·관통 자리·구멍 요청의 CSV를 읽는다. 칸의 차례와 구분자(쉼표·쌍반점·탭)를 가리지 않는다. 읽지 못하면 PastError */
export function* readPast(name: string, bytes: ArrayBuffer): Generator<void, Past | PassPast> {
  let half = '';
  for (const head of heads(bytes)) {
    const past = (yield* clashTable(name, head)) ?? (yield* passTable(name, head));
    if (past) return past;
    if (!half && halfClash(head)) half = '「깊이 (mm)」나 「떨어진 거리 (mm)」 칸을 찾지 못해 견줄 수 없습니다.';
    if (!half && halfPass(head)) half = '「X (m)」·「Y (m)」·「Z (m)」 칸을 찾지 못해 견줄 수 없습니다.';
  }
  throw new PastError(half || '간섭 탭에서 저장한 CSV가 아닙니다. 두 요소의 GlobalId 칸을 찾지 못했습니다(겹친 곳과 가까운 곳은 「GlobalId 1」·「GlobalId 2」, 관통 자리는 「부재 GlobalId」·「설비 GlobalId」, 구멍 요청은 「요청 GlobalId」·「부재 GlobalId」).');
}
