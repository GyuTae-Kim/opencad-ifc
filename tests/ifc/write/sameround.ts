/** 같은 재질·분류·도면층을 하나로 하기(65차)의 견줌 한 벌: 표에서 만든 파일들을 합쳐, 벽마다의 답과 남은 수와 저장 창이 말할 수를 표에서 낸 답과 견준다 */
import { expect } from 'vitest';
import { merge, notes, sound, type Merged } from './mergekit';
import { plain, plainLoose } from './plainstep';
import { answerSame, makeSame, readSame, wantWalls, type SameSpec } from './samemake';

export async function checkSame(specs: readonly SameSpec[], r: () => number = () => 0.99): Promise<{ texts: string[]; made: Merged; want: ReturnType<typeof answerSame> }> {
  const texts = specs.map((s) => makeSame(s, r));
  const want = answerSame(specs);
  // 파일 하나씩은 표와 같은 말을 한다(만든 것과 읽개가 맞는지)
  specs.forEach((s, i) => expect(readSame(plain(texts[i]!), s.unit).walls, `파일 ${i}`).toEqual(wantWalls(s)));
  const made = await merge(texts[0]!, texts.slice(1).map((t) => [t]), { same: true });
  for (const p of made.parts) expect(p.stops).toEqual([]);
  const out = sound(made, ...texts);
  const now = readSame(out, specs[0]!.unit);
  // 다른 것을 하나로 하지 않았다
  expect(now.walls).toEqual(new Map(specs.flatMap((s) => [...wantWalls(s)])));
  // 같은 것을 따로 두지 않았다
  expect(now.counts).toEqual(want.left);
  made.parts.forEach((p, i) => {
    expect(p.notes.find((n) => n.code === 'one')!.per).toEqual(want.joined[i + 1]);
    expect(notes(p.notes).oneBlank ?? 0).toBe(want.blank[i + 1]);
  });
  // 떠도는 것이 새로 생기지 않는다
  const loose = (list: string[]): Record<string, number> => list.reduce<Record<string, number>>((n, c) => ({ ...n, [c]: (n[c] ?? 0) + 1 }), {});
  const was = loose(texts.flatMap((t) => plainLoose(plain(t))));
  expect(Object.entries(loose(plainLoose(out))).filter(([cls, n]) => n > (was[cls] ?? 0))).toEqual([]);
  return { texts, made, want };
}
