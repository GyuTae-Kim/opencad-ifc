/** 합치기 시험이 함께 쓰는 것(58차 merge.test.ts에서 59차에 나눴다): 화면이 하는 차례대로 합치고, 앱의 파서를 쓰지 않는 읽개로 합친 파일을 본다 */
import { expect } from 'vitest';
import type { MergeBase, MergedFile, MergeNote, MergePart, MergeRank, MergeSeat, MergeStop } from '../../../src/contracts';
import { openIfc } from '../../../src/ifc/parse';
import { Writer } from '../../../src/ifc/write';
import { mergeStep } from '../../../src/ifc/write/merge';
import { plain, plainArgs, plainLost, plainText, type Plain } from './plainstep';

export const HERE: MergeSeat = { c: 1, s: 0, at: [0, 0, 0] };
export const turned = (deg: number, at: [number, number, number]): MergeSeat => ({ c: Math.cos((deg * Math.PI) / 180), s: Math.sin((deg * Math.PI) / 180), at });
export const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);
export type Input = string | Uint8Array;
export const opened = async (text: Input) => {
  const bytes = typeof text === 'string' ? bytesOf(text) : text;
  const { store } = await openIfc(bytes);
  return { store, w: new Writer(store, store.file.bytes, { fileName: 'a.ifc', now: () => 0 }) };
};

export interface Merged {
  first: Awaited<ReturnType<typeof opened>>;
  parts: MergePart[];
  /** 합친 파일(하나라도 거절되면 그것을 뺀 것) */
  out: Uint8Array;
  file: MergedFile;
}
/** 화면이 하는 차례대로: 첫 파일의 사실 → 파일마다 살피고 쓰기 → 끼우기 */
export async function merge(first: Input, others: [Input, MergeSeat?][], o: { zip?: boolean; join?: readonly MergeRank[]; same?: boolean; edit?: (w: Writer) => void } = {}): Promise<Merged> {
  const a = await opened(first);
  o.edit?.(a.w);
  let base = mergeStep(a.store, a.w, { do: 'base', join: o.join, same: o.same }) as MergeBase;
  expect(base.stops).toEqual([]);
  const parts: MergePart[] = [];
  for (const [text, seat = HERE] of others) {
    const b = await opened(text);
    const look = mergeStep(b.store, b.w, { do: 'part', base, seat, write: false }) as MergePart;
    const part = mergeStep(b.store, b.w, { do: 'part', base, seat, write: true }) as MergePart;
    // 미리 본 것과 쓴 것이 같은 말을 한다
    expect(part.notes).toEqual(look.notes);
    expect(part.stops).toEqual(look.stops);
    expect(part.base.next).toBe(look.base.next);
    parts.push(part);
    base = part.base;
  }
  const made = (await mergeStep(a.store, a.w, { do: 'file', base, blobs: parts.flatMap((p) => p.blob ?? []), zip: !!o.zip })) as MergedFile;
  return { first: a, parts, file: made, out: new Uint8Array(await made.blob.arrayBuffer()) };
}
export const stops = async (first: Input, other: Input, seat?: MergeSeat): Promise<MergeStop[]> => (await merge(first, [[other, seat]])).parts[0]!.stops;
/** 말마다의 수. 건물·대지의 말은 앞에 「건물 」을 붙인다 */
export const notes = (list: MergeNote[]): Record<string, number> => Object.fromEntries(list.map((n) => ({ ...n, code: `${n.on ? '건물 ' : ''}${n.code}` })).flatMap((n) => [[n.code, n.n], ...(n.of ? [[`${n.code}.of`, n.of]] : [])]));

/** 글 읽개로 본 합본: 번호가 겹치지 않고, 끊긴 참조와 떨어진 개체가 늘지 않고, 프로젝트가 하나다 */
export function sound(m: Merged, ...inputs: string[]): Plain[] {
  const list = plain(plainText(m.out));
  expect(new Set(list.map((p) => p.id)).size).toBe(list.length);
  expect(list.filter((p) => p.type === 'IFCPROJECT').length).toBe(1);
  expect(plainLost(list)).toBe(inputs.reduce((n, t) => n + plainLost(plain(t)), 0));
  const guids = list.flatMap((p) => /^'([^']{22})'$/.exec(plainArgs(p)[0]!)?.[1] ?? []);
  expect(new Set(guids).size).toBe(guids.length);
  expect(m.file.problems).toEqual([]);
  return list;
}
