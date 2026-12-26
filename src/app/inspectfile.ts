/**
 * 현장 점검의 표시를 다른 기기와 주고받는 파일과 사진(103차). 표시와 틀은 inspectbook.ts.
 *
 * - 파일은 ZIP 하나다: 표시를 적은 inspection.json과 photos 폴더의 사진들. 사용자가 저장하고 사용자가 연다. 앱이 보내는 곳은 없다
 * - 사진은 긴 변 1,600점으로 줄여 새 JPEG로 적는다. 카메라가 적은 위치와 기기 정보는 그때 빠진다
 * - 받은 파일의 사진은 JPEG인지 머리를 보고 넣는다. 읽지 못한 사진과 표시의 수를 말한다
 */
import { buildZip } from '../convert/zip';
import { zipEntries, zipEntryData } from '../kernel/archive';
import { type Mark, markIn } from './inspectbook';
import type { Photo } from './pdf';

const FORMAT = 'opencad-ifc inspection';
const LIST = 'inspection.json';
const SIDE = 1600;

export interface Parcel {
  project: string;
  marks: Mark[];
  photos: Map<string, Blob>;
  /** 읽지 못한 표시와 사진의 수 */
  bad: number;
}
export async function packMarks(project: string, name: string, marks: readonly Mark[], photo: (name: string) => Promise<Blob | null>): Promise<{ blob: Blob; lost: number }> {
  const entries = [{ name: LIST, data: new TextEncoder().encode(JSON.stringify({ format: FORMAT, version: 1, project, file: name, marks }, null, 1)) }];
  let lost = 0;
  for (const p of new Set(marks.flatMap((m) => m.photos))) {
    const b = await photo(p);
    if (b) entries.push({ name: `photos/${p}.jpg`, data: new Uint8Array(await b.arrayBuffer()) });
    else lost++;
  }
  return { blob: await buildZip(entries), lost };
}
/** 표시 파일. 이 앱의 것이 아니면 null */
export async function unpackMarks(bytes: Uint8Array): Promise<Parcel | null> {
  try {
    const entries = zipEntries(bytes);
    const list = entries.find((e) => e.name === LIST);
    if (!list) return null;
    const f = JSON.parse(new TextDecoder().decode(await zipEntryData(bytes, list))) as { format?: unknown; project?: unknown; marks?: unknown };
    if (f?.format !== FORMAT || !Array.isArray(f.marks)) return null;
    const photos = new Map<string, Blob>();
    let bad = 0;
    for (const e of entries) {
      const m = /^photos\/([0-9a-z]+)\.jpg$/.exec(e.name);
      if (!m) continue;
      const data = await zipEntryData(bytes, e).catch(() => null);
      if (data && jpegOf(data)) photos.set(m[1]!, new Blob([data as BlobPart], { type: 'image/jpeg' }));
      else bad++;
    }
    const marks = f.marks.flatMap((x) => markIn(x) ?? (bad++, []));
    return { project: typeof f.project === 'string' ? f.project : '', marks, photos, bad };
  } catch {
    return null;
  }
}

/** JPEG의 크기와 색의 가짓수(SOF 토막). JPEG가 아니거나 PDF가 그대로 받지 못하는 것(CMYK · 산술 부호화)이면 null */
export function jpegOf(b: Uint8Array): Photo | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return null;
    const type = b[i + 1]!;
    if (type === 0xff) {
      i++;
      continue;
    }
    const long = b[i + 2]! * 256 + b[i + 3]!;
    if (type >= 0xc0 && type <= 0xc2) {
      const [h, w, tones] = [b[i + 5]! * 256 + b[i + 6]!, b[i + 7]! * 256 + b[i + 8]!, b[i + 9]];
      return w && h && (tones === 1 || tones === 3) ? { jpeg: b, w, h, tones } : null;
    }
    if (type === 0xda || long < 2) return null;
    i += 2 + long;
  }
  return null;
}

/** 고른 사진을 줄여 새 그림으로. 이 브라우저가 읽지 못하는 꼴이면 던진다 */
export async function redrawn(file: Blob, side = SIDE, type: 'image/jpeg' | 'image/png' = 'image/jpeg'): Promise<Blob> {
  // 카메라를 돌려 찍은 방향은 그림에 옮긴다(적힌 방향은 새 파일에 남지 않는다)
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const k = Math.min(1, side / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k))];
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.82));
    if (!out) throw new Error('canvas');
    return out;
  } finally {
    image.close();
  }
}
