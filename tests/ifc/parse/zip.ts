/** 시험 도우미: 작은 ZIP(저장·deflate) 만들기 — 스키마 시험 파일을 읽지 않아 jsdom 시험에서도 쓴다(open.test·워커 session.test·앱 i18n.test) */
import { crc32 } from '../../../src/kernel/archive';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** ZIP 항목 하나 */
export interface ZipItem {
  name: string;
  data: Uint8Array;
  /** 압축한 바이트(method 8) — 없으면 저장 */
  packed?: Uint8Array;
  method?: number;
  flags?: number;
}
/** 작은 ZIP(저장·deflate) 만들기 */
export function zip(items: ZipItem[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const it of items) {
    const name = enc(it.name);
    const body = it.packed ?? it.data;
    const method = it.method ?? (it.packed ? 8 : 0);
    const crc = crc32(it.data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, it.flags ?? 0, true);
    lh.setUint16(8, method, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, body.length, true);
    lh.setUint32(22, it.data.length, true);
    lh.setUint16(26, name.length, true);
    locals.push(new Uint8Array(lh.buffer), name, body);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, it.flags ?? 0, true);
    ch.setUint16(10, method, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, body.length, true);
    ch.setUint32(24, it.data.length, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    centrals.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const cd = concat(...centrals);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, items.length, true);
  end.setUint16(10, items.length, true);
  end.setUint32(12, cd.length, true);
  end.setUint32(16, offset, true);
  return concat(...locals, cd, new Uint8Array(end.buffer));
}
