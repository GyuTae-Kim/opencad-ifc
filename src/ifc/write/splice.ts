/**
 * 바이트를 지키는 쓰기: 원본 바이트를 차례로 옮기며 고친 곳만 갈아 끼운다. 결과는 Blob 조각(Uint8Array 목록)이고
 * 파일 전체를 JS 문자열 하나로 잇지 않는다(수백 MB 파일).
 *
 * - 고친 원본 개체: 바뀐 맨 바깥 인자만 새 원문으로 바꾸고 나머지 인자·빈칸·주석 바이트는 그대로(저장소 argSpans 자리).
 * - 지운 원본 개체: `#n=…;` 문장 전체와 바로 뒤 줄바꿈 하나를 뺀다.
 * - 새 개체: 마지막 DATA 구역의 `ENDSEC;` 바로 앞에 번호 차례로, 파일의 줄바꿈으로 넣는다.
 * - 머리: 바뀐 FILE_NAME·FILE_DESCRIPTION 인자만 바꾼다.
 * 편집이 없으면 원본 그대로 한 조각이다(바이트가 같다).
 */
import type { RawArg } from '../../contracts/edit';
import type { ExpressId } from '../../contracts/ids';
import type { SaveReport } from '../../contracts/edit';
import { EditError } from './errors';
import type { HeaderField, OverlayState } from './journal';
import { rawToBytes } from './raw';
import { dataInsertAt, newlineOf } from './scan';
import type { FileBase } from './view';

export interface SpliceResult {
  parts: Uint8Array[];
  bytes: number;
  created: number;
  modified: number;
  deleted: number;
  problems: SaveReport['problems'];
  /** room을 주었을 때: 새 개체들 뒤, 다른 문장들을 더 끼울 조각 자리(58차 — merge.ts) */
  room?: number;
}

interface Cut {
  s: number;
  e: number;
  text: Uint8Array | null;
  room?: boolean;
}

const EMPTY = new Uint8Array(0);

/**
 * header: 쓸 머리 인자(필드 → 인자 원문 전체). 원본과 다른 인자만 바뀐다.
 * newline: 새 개체 줄 끝(없으면 파일에서 찾는다). room: 새 개체가 없어도 그 자리를 찾아 준다
 */
export function splice(base: FileBase, overlay: OverlayState, header?: ReadonlyMap<HeaderField, readonly RawArg[]>, newline?: string, room = false): SpliceResult {
  const bytes = base.bytes;
  const problems: SaveReport['problems'] = [];
  const cuts: Cut[] = [];
  let modified = 0;
  const created: [ExpressId, string, readonly RawArg[]][] = [];

  for (const [id, ent] of overlay.patched) {
    if (ent.created) {
      created.push([id, ent.type, ent.args]);
      continue;
    }
    const be = base.entry(id);
    if (!be?.args || !be.argSpans) throw new EditError('splice.unpatchable', `#${id}: 원본 인자 자리를 알 수 없어 쓸 수 없습니다`, id);
    if (be.args.length !== ent.args.length) throw new EditError('splice.arity', `#${id}: 인자 수가 원본과 다릅니다`, id);
    let changed = false;
    for (let i = 0; i < ent.args.length; i++) {
      if (ent.args[i] === be.args[i]) continue;
      cuts.push({ s: be.argSpans[2 * i]!, e: be.argSpans[2 * i + 1]!, text: rawToBytes(ent.args[i]!) });
      changed = true;
    }
    if (changed) modified++;
  }

  for (const id of overlay.deleted) {
    const be = base.entry(id);
    if (!be) throw new EditError('splice.missing', `#${id}: 지울 원본 문장을 찾지 못했습니다`, id);
    let [s, e] = be.stmt;
    // 문장 뒤 줄바꿈 하나도 함께 빼 빈 줄이 남지 않게
    if (bytes[e] === 0x0d && bytes[e + 1] === 0x0a) e += 2;
    else if (bytes[e] === 0x0a) e += 1;
    cuts.push({ s, e, text: null });
  }

  if (header)
    for (const [field, args] of header) {
      const h = base.header(field);
      if (!h) {
        problems.push({ code: 'header.missing', message: `${field} 머리 문장을 찾지 못해 바꾸지 못했습니다` });
        continue;
      }
      if (h.args.length !== args.length) throw new EditError('splice.header', `${field}: 머리 인자 수가 원본과 다릅니다`);
      for (let i = 0; i < args.length; i++) if (args[i] !== h.args[i]) cuts.push({ s: h.spans[2 * i]!, e: h.spans[2 * i + 1]!, text: rawToBytes(args[i]!) });
    }

  if (created.length || room) {
    const nl = newline ?? newlineOf(bytes);
    created.sort((a, b) => a[0] - b[0]);
    let at = dataInsertAt(bytes);
    let lead = '';
    if (at < 0) {
      // 잘린 파일: DATA 끝을 모르면 파일 끝에 붙인다(저장 보고에 알린다)
      problems.push({ code: 'data.end_missing', message: 'DATA 구역 끝(ENDSEC)을 찾지 못해 새 개체를 파일 끝에 붙였습니다' });
      at = bytes.length;
      if (at > 0 && bytes[at - 1] !== 0x0a) lead = nl;
    } else if (at > 0 && bytes[at - 1] !== 0x0a) lead = nl;
    let text = lead;
    for (const [id, type, args] of created) text += `#${id}=${type}(${args.join(',')});${nl}`;
    cuts.push({ s: at, e: at, text: rawToBytes(text), room });
  }

  if (!cuts.length) return { parts: [bytes], bytes: bytes.length, created: 0, modified: 0, deleted: 0, problems };

  // 같은 자리에서는 넣기(빈 범위)를 먼저
  cuts.sort((a, b) => a.s - b.s || a.e - a.s - (b.e - b.s));
  const parts: Uint8Array[] = [];
  let pos = 0;
  let total = 0;
  let gap: number | undefined;
  const add = (u: Uint8Array) => {
    if (!u.length) return;
    parts.push(u);
    total += u.length;
  };
  for (const c of cuts) {
    if (c.s < pos) throw new EditError('splice.overlap', `고칠 자리가 겹칩니다 @${c.s}`);
    add(bytes.subarray(pos, c.s));
    add(c.text ?? EMPTY);
    if (c.room) gap = parts.length;
    pos = c.e;
  }
  add(bytes.subarray(pos));
  return { parts, bytes: total, created: created.length, modified, deleted: overlay.deleted.size, problems, ...(gap === undefined ? {} : { room: gap }) };
}

/** 조각들을 한 버퍼로(검사용) */
export function joinParts(parts: readonly Uint8Array[], total?: number): Uint8Array {
  if (parts.length === 1) return parts[0]!;
  const out = new Uint8Array(total ?? parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
