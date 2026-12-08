/**
 * IFC GlobalId(IfcGloballyUniqueId): 128비트 UUID를 22글자 64진수로 줄인 것(buildingSMART 공개 알고리즘).
 * UUID 16진 글자를 그대로 큰 정수로 보고 6비트씩 위에서부터 쓴다. 22 × 6 = 132비트라 첫 글자는 2비트만 써서 0~3이다
 */

export const GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

const GUID_RE = /^[0-3][0-9A-Za-z_$]{21}$/;

/** 22글자 IFC GUID 꼴인지 */
export function isValidGuid(g: string): boolean {
  return GUID_RE.test(g);
}

/** UUID(8-4-4-4-12, 중괄호·대문자 허용) → 22글자 IFC GUID */
export function compressGuid(uuid: string): string {
  const hex = uuid.replace(/[{}-]/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error(`UUID 꼴이 아닙니다: ${uuid}`);
  let n = BigInt('0x' + hex);
  const out: string[] = new Array(22);
  for (let i = 21; i >= 0; i--) {
    out[i] = GUID_CHARS[Number(n & 63n)]!;
    n >>= 6n;
  }
  return out.join('');
}

/** 22글자 IFC GUID → UUID(소문자 8-4-4-4-12) */
export function expandGuid(g: string): string {
  if (!isValidGuid(g)) throw new Error(`IFC GUID 꼴이 아닙니다: ${g}`);
  let n = 0n;
  for (let i = 0; i < 22; i++) n = n * 64n + BigInt(GUID_CHARS.indexOf(g[i]!));
  const h = n.toString(16).padStart(32, '0');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** 새 IFC GUID(무작위 UUID v4) */
export function newGuid(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return compressGuid(c.randomUUID());
  // randomUUID가 없는(보안 문맥이 아닌) 곳: 같은 v4 꼴을 직접 만든다
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  return compressGuid(Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''));
}
