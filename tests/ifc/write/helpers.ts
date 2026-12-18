/** 쓰기 시험 도우미: 시험 파일 읽기, 고정 시각·GUID의 Writer, 저장 바이트, SHA-256, 저장 결과 다시 읽기 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExpressId } from '../../../src/contracts/ids';
import { Writer, compressGuid, type SaveOptions, type WriterOptions } from '../../../src/ifc/write';
import { StepRef, StepTyped, type StepValue } from '../../../src/kernel/part21';
import { FakeStore, type FakeStoreOptions } from './fakestore';

/** 고정 시각 2026-12-08T12:00:00Z */
export const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
export const NOW_S = Math.floor(NOW / 1000);

export function load(name: string): Uint8Array {
  // import.meta.url은 jsdom 시험(tests/app)에서 파일 주소가 아니다 — 폴더 경로로 읽는다
  return new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', name)));
}

/** 차례대로 늘어나는 GUID(겹침·꼴 검사가 정해진 값으로 돌게) */
export function seqGuid(start = 1): () => string {
  let n = start;
  return () => compressGuid(`00000000-0000-4000-8000-${(n++).toString(16).padStart(12, '0')}`);
}

export function open(name: string, opts: WriterOptions = {}, storeOpts: FakeStoreOptions = {}) {
  const bytes = load(name);
  const store = new FakeStore(bytes, storeOpts);
  const w = new Writer(store, bytes, { now: () => NOW, newGuid: seqGuid(), fileName: name, ...opts });
  return { bytes, store, w };
}

export async function saveBytes(w: Writer, opts: SaveOptions = {}): Promise<Uint8Array> {
  const { blob } = await w.save(opts);
  return new Uint8Array(await blob.arrayBuffer());
}

export function sha256(b: Uint8Array): string {
  return createHash('sha256').update(b).digest('hex');
}

/** 바이트를 바이트 글자로(바이트 하나 = 글자 하나 — 원문 비교용) */
export function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 4096)));
  return s;
}

export function refs(v: StepValue | undefined): number[] {
  if (v instanceof StepRef) return [v.id];
  return Array.isArray(v) ? v.filter((x): x is StepRef => x instanceof StepRef).map((x) => x.id) : [];
}

export function valueOf(v: StepValue | undefined): unknown {
  if (v instanceof StepTyped) {
    const x = v.value;
    return x && typeof x === 'object' && 'value' in x ? (x as { value: unknown }).value : x;
  }
  return v;
}

/**
 * 저장 결과를 새 대역 저장소로 다시 열어 요소의 속성을 모은다(쓰기 쪽 덧층과 무관한 확인).
 * 결과: 세트 이름 → { id, 속성 이름 → 값 }
 */
export function psetsOf(store: FakeStore, el: ExpressId, scope: 'occurrence' | 'type' = 'occurrence'): Map<string, { id: number; props: Map<string, unknown> }> {
  const out = new Map<string, { id: number; props: Map<string, unknown> }>();
  let holders: number[] = [];
  const psetIds: number[] = [];
  if (scope === 'type') {
    for (const r of store.relationsOf(el, 'IFCRELDEFINESBYTYPE')) if (refs(store.attr(r, 'RelatedObjects')).includes(el)) holders = refs(store.attr(r, 'RelatingType'));
    for (const t of holders) psetIds.push(...refs(store.attr(t, 'HasPropertySets')));
  } else {
    for (const r of store.relationsOf(el, 'IFCRELDEFINESBYPROPERTIES')) if (refs(store.attr(r, 'RelatedObjects')).includes(el)) psetIds.push(...refs(store.attr(r, 'RelatingPropertyDefinition')));
  }
  for (const p of psetIds) {
    const props = new Map<string, unknown>();
    for (const x of refs(store.attr(p, 'HasProperties'))) {
      const nv = store.attr(x, 'NominalValue');
      props.set(String(store.attr(x, 'Name')), nv === undefined ? store.attr(x, 'EnumerationValues') : valueOf(nv));
    }
    out.set(String(store.attr(p, 'Name')), { id: p, props });
  }
  return out;
}

/** 저장 결과를 새 대역 저장소로 */
export function reopen(out: Uint8Array): FakeStore {
  return new FakeStore(out);
}
