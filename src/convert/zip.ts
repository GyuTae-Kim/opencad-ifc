/**
 * ZIP 쓰기(IFC CSV 변환 쪽 「모두 ZIP으로 받기」 — 의존 없음, STEP 앱 도구 쪽 convert/zip.ts를 옮겼다): 항목마다 DEFLATE(CompressionStream('deflate-raw'))로
 * 줄어들면 그것, 아니면 저장. CRC-32는 .ifczip 풀기와 같은 함수(kernel/archive.ts crc32), 이름은 UTF-8(일반 목적 플래그 비트 11), 날짜·시각은 DOS 꼴.
 * ZIP64는 없다(4GB·항목 65,535개까지). 「모두 ZIP으로 받기」를 누를 때 받는 조각(tool.ts) — 쪽 첫 화면에 끌어오지 않는다.
 */
import { crc32 } from '../kernel/archive';
import { ZIP_TOO_LARGE } from './rules';

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  modified?: Date;
}

/** DEFLATE 원시 흐름(CompressionStream이 없거나 실패하면 null — 저장으로) */
async function deflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
  const CS = (globalThis as { CompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array> }).CompressionStream;
  if (!CS) return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CS('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function dosTime(d: Date): { time: number; date: number } {
  const y = Math.min(2107, Math.max(1980, d.getFullYear()));
  return {
    time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | (Math.floor(d.getSeconds() / 2) & 31),
    date: (((y - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31),
  };
}

/** ZIP 파일을 만든다(항목 이름은 부르는 쪽이 다듬는다 — rules.ts zipEntryNames). 넘치면 ZIP_TOO_LARGE 오류 */
export async function buildZip(entries: readonly ZipEntry[]): Promise<Blob> {
  if (entries.length > 0xffff) throw new Error(ZIP_TOO_LARGE);
  const enc = new TextEncoder();
  const LIMIT = 0xffffffff;
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    if (e.data.length >= LIMIT) throw new Error(ZIP_TOO_LARGE);
    const crc = crc32(e.data);
    let method = 0;
    let body = e.data;
    const packed = e.data.length ? await deflateRaw(e.data) : null;
    if (packed && packed.length < e.data.length) {
      method = 8;
      body = packed;
    }
    const { time, date } = dosTime(e.modified ?? new Date());
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    if (offset + local.length + body.length >= LIMIT) throw new Error(ZIP_TOO_LARGE);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    parts.push(local, body);
    central.push(cen);
    offset += local.length + body.length;
  }
  const cenSize = central.reduce((n, c) => n + c.length, 0);
  if (offset + cenSize >= LIMIT) throw new Error(ZIP_TOO_LARGE);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cenSize, true);
  ev.setUint32(16, offset, true);
  // 조각을 한 버퍼로 잇지 않고 Blob으로 묶는다(큰 STL 여럿을 한 번 더 복사하지 않게 — 브라우저가 디스크로 내릴 수 있다)
  return new Blob([...parts, ...central, end] as BlobPart[], { type: 'application/zip' });
}
