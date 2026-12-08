/**
 * .ifczip 쓰기: IFC 파일 하나를 저장(STORE, 압축 없음) 방식 ZIP으로 싼다. 의존성 없음.
 * 내용은 Blob 조각 그대로 두고 앞뒤 머리만 만든다(큰 파일을 한 버퍼로 잇지 않는다). CRC-32는 조각을 이어 센다.
 * 2dcad-viewer edit/transmit/zip.ts의 머리 꼴을 따랐다. ZIP64는 없다(4 GB까지 — 해석기 색인이 2 GB까지라 넘지 않는다).
 */
import { EditError } from './errors';

let table: Uint32Array | null = null;

function crcTable(): Uint32Array {
  if (table) return table;
  table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}

/** CRC-32(ZIP 다항식). crc는 앞 조각까지 센 값 */
export function crc32(data: Uint8Array, crc = 0): number {
  const t = crcTable();
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) c = t[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d: Date): { time: number; date: number } {
  const y = Math.min(2107, Math.max(1980, d.getFullYear()));
  return {
    time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | (Math.floor(d.getSeconds() / 2) & 31),
    date: (((y - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31),
  };
}

/** 원본 파일 이름 → ZIP 안 이름(경로·확장자를 떼고 .ifc) */
export function zipEntryName(fileName?: string): string {
  const base = (fileName ?? '').split(/[\\/]/).pop() ?? '';
  const stem = base.replace(/\.(ifczip|ifc|zip)$/i, '').trim();
  return `${stem || 'model'}.ifc`;
}

/** 파일 하나짜리 STORE ZIP의 Blob 조각 */
export function zipStored(name: string, parts: readonly Uint8Array[], modified = new Date()): Uint8Array[] {
  const nameBytes = new TextEncoder().encode(name);
  let size = 0;
  let crc = 0;
  for (const p of parts) {
    size += p.length;
    crc = crc32(p, crc);
  }
  if (size + nameBytes.length * 2 + 30 + 46 + 22 >= 0xffffffff) throw new EditError('zip.too_large', 'ZIP64 없이 4 GB를 넘는 .ifczip은 만들 수 없습니다');
  const { time, date } = dosTime(modified);
  const local = new Uint8Array(30 + nameBytes.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(6, 0x0800, true); // 이름이 UTF-8
  lv.setUint16(8, 0, true); // STORE
  lv.setUint16(10, time, true);
  lv.setUint16(12, date, true);
  lv.setUint32(14, crc, true);
  lv.setUint32(18, size, true);
  lv.setUint32(22, size, true);
  lv.setUint16(26, nameBytes.length, true);
  lv.setUint16(28, 0, true);
  local.set(nameBytes, 30);
  const cen = new Uint8Array(46 + nameBytes.length);
  const cv = new DataView(cen.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(8, 0x0800, true);
  cv.setUint16(10, 0, true);
  cv.setUint16(12, time, true);
  cv.setUint16(14, date, true);
  cv.setUint32(16, crc, true);
  cv.setUint32(20, size, true);
  cv.setUint32(24, size, true);
  cv.setUint16(28, nameBytes.length, true);
  cv.setUint32(42, 0, true); // 지역 머리 위치
  cen.set(nameBytes, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, cen.length, true);
  ev.setUint32(16, local.length + size, true);
  return [local, ...parts, cen, end];
}
