/**
 * IFC 문자열의 날 바이트(이스케이프 없이 쓴 8비트 글) 풀기.
 *
 * Part 21 이스케이프(\X2\·\X4\·\X\·\S\·\P?\)와 날 UTF-8은 kernel decodeStepString이 푼다. 여기서는 UTF-8이 아닌 날 바이트만 맡는다.
 * 중국 도구(GBK·GB18030)·국내 도구(CP949)·유럽 도구(windows-1252)가 이스케이프 없이 쓴 글이 섞여 나오므로, 파일 전체의 UTF-8이 아닌
 * 글을 한 번 훑어 어느 글자표인지 정하고(guessLegacyEncoding) 글마다 그 표로 엄격하게 풀어 본 뒤 GB18030 → windows-1252 순서로 물러선다.
 * 글마다 따로 GB18030을 먼저 시도하지 않는 까닭: 「Außenwand」(ß 뒤 ASCII)처럼 Latin 글의 바이트 짝도 GBK로는 「풀려」 한자로 깨진다.
 */
import { decodeStepString } from '../../kernel/part21';

export type LegacyEncoding = 'cp949' | 'gb18030' | 'windows-1252';

const decoders = new Map<string, TextDecoder | null>();
function decoder(label: string, fatal: boolean): TextDecoder | null {
  const key = `${label}:${fatal ? 1 : 0}`;
  let d = decoders.get(key);
  if (d === undefined) {
    try {
      d = new TextDecoder(label, { fatal });
    } catch {
      d = null; // 그 글자표가 없는 실행 환경
    }
    decoders.set(key, d);
  }
  return d;
}

function strict(label: string, raw: Uint8Array): string | null {
  const d = decoder(label, true);
  if (!d) return null;
  try {
    return d.decode(raw);
  } catch {
    return null;
  }
}

/**
 * 엄격 CP949. 실행 환경(ICU) euc-kr 풀개는 fatal이어도 앞 바이트 뒤 ASCII를 C1 제어 글자(U+0081)로, 사용자 정의 칸(0xC9·0xFE 줄)을
 * 사용자 영역(U+E000~)으로 내보내므로 그런 글자가 나오면 풀리지 않은 것으로 본다
 */
function strictKr(raw: Uint8Array): string | null {
  const s = strict('euc-kr', raw);
  return s === null || /[\u0080-\u009f\ue000-\uf8ff]/.test(s) ? null : s;
}

/** 날 바이트 조각 하나를 정한 글자표로 푼다(엄격하게 풀리지 않으면 GB18030 → windows-1252) */
export function decodeLegacy(raw: Uint8Array, enc: LegacyEncoding): string {
  if (enc === 'cp949') {
    const s = strictKr(raw);
    if (s !== null) return s;
  }
  if (enc !== 'windows-1252') {
    const s = strict('gb18030', raw);
    if (s !== null) return s;
  }
  const w = decoder('windows-1252', false);
  if (w) return w.decode(raw);
  let s = '';
  for (let i = 0; i < raw.length; i++) s += String.fromCharCode(raw[i]!);
  return s;
}

const isHangul = (u: number) => u >= 0xac00 && u <= 0xd7a3;
/** 한자·CJK 문장 부호·전각 꼴(GBK 글이 풀리면 대부분 이 칸) */
const isCjk = (u: number) => (u >= 0x4e00 && u <= 0x9fff) || (u >= 0x3400 && u <= 0x4dbf) || (u >= 0x3000 && u <= 0x303f) || (u >= 0xff00 && u <= 0xffef) || (u >= 0xf900 && u <= 0xfaff);

/** 표본으로 볼 UTF-8이 아닌 글 수 상한(큰 파일에서 훑기를 짧게) */
const MAX_SAMPLES = 2000;

/**
 * 파일의 UTF-8이 아닌 따옴표 글(주석 밖)로 글자표를 한 번 정한다.
 * - CP949: 모든 글이 엄격 CP949로 풀리고 풀린 비ASCII 글자의 90% 이상이 한글 음절이며, 잇달아 나온 한글 음절이 있음
 *   (「20°C」의 B0 43도 CP949 확장 칸으로는 한글 한 자로 풀린다 — 홀로 나온 한 자로는 정하지 않는다)
 * - GB18030: 모든 글이 엄격 GB18030으로 풀리고 비ASCII 글자의 90% 이상이 한자·CJK 부호(두 자 이상)이며, 8비트 바이트의 90% 이상이
 *   8비트 바이트와 붙어 있음(GB2312 한자는 두 바이트 모두 0xA1 이상 — Latin 글은 8비트 바이트가 ASCII 사이에 홀로 온다.
 *   「Größe」의 ö ß처럼 붙어 나와도 한 자뿐이면 정하지 않는다)
 * - 그 밖(표본 없음 포함): windows-1252
 * 한국어 판정을 먼저 한다: CP949 한글도 GB18030으로는 한자로 「풀리기」 때문이다. 짧은 중국어 글이 모두 CP949 한글 칸에 들면 한국어로 볼 수 있다(한계).
 */
export function guessLegacyEncoding(b: Uint8Array): LegacyEncoding {
  const utf8 = decoder('utf-8', true);
  let samples = 0;
  let krFail = false;
  let krNon = 0;
  let krHangul = 0;
  let krLinked = 0;
  let gbFail = false;
  let gbNon = 0;
  let gbCjk = 0;
  let paired = 0;
  let lone = 0;
  for (let i = 0; i < b.length && samples < MAX_SAMPLES; i++) {
    const c = b[i]!;
    if (c === 0x2f && b[i + 1] === 0x2a) {
      for (i += 2; i < b.length && !(b[i] === 0x2a && b[i + 1] === 0x2f); i++);
      i++;
      continue;
    }
    if (c !== 0x27) continue;
    const s = i + 1;
    let high = false;
    for (i = s; i < b.length; i++) {
      if (b[i] === 0x27) {
        if (b[i + 1] !== 0x27) break;
        i++;
      } else if (b[i]! >= 0x80) high = true;
    }
    if (!high) continue;
    const raw = b.subarray(s, i);
    if (utf8) {
      try {
        utf8.decode(raw);
        continue; // UTF-8 글은 UTF-8로 읽힌다
      } catch {
        /* UTF-8이 아닌 글 */
      }
    }
    samples++;
    for (let k = 0; k < raw.length; k++) {
      if (raw[k]! < 0x80) continue;
      if ((k > 0 && raw[k - 1]! >= 0x80) || (k + 1 < raw.length && raw[k + 1]! >= 0x80)) paired++;
      else lone++;
    }
    const kr = strictKr(raw);
    if (kr === null) krFail = true;
    else {
      let run = 0;
      for (let k = 0; k < kr.length; k++) {
        const u = kr.charCodeAt(k);
        if (u < 0x80) {
          run = 0;
          continue;
        }
        krNon++;
        if (isHangul(u)) {
          krHangul++;
          run++;
          if (run >= 2) krLinked += run === 2 ? 2 : 1;
        } else run = 0;
      }
    }
    const gb = strict('gb18030', raw);
    if (gb === null) gbFail = true;
    else
      for (let k = 0; k < gb.length; k++) {
        const u = gb.charCodeAt(k);
        if (u < 0x80) continue;
        gbNon++;
        if (isCjk(u)) gbCjk++;
      }
  }
  if (!samples) return 'windows-1252';
  if (!krFail && krNon > 0 && krHangul >= krNon * 0.9 && krLinked >= 2) return 'cp949';
  if (!gbFail && gbCjk >= 2 && gbCjk >= gbNon * 0.9 && paired >= (paired + lone) * 0.9) return 'gb18030';
  return 'windows-1252';
}

/**
 * StepFile decodeRaw로 넘길 풀개. 처음 쓸 때(UTF-8이 아닌 글을 처음 만날 때) 파일 전체로 글자표를 한 번 정한다 —
 * 날 바이트 글이 없는 파일(대부분)은 훑지 않는다
 */
export function ifcRawDecoder(fileBytes: Uint8Array): (raw: Uint8Array) => string {
  let enc: LegacyEncoding | undefined;
  return (raw) => decodeLegacy(raw, (enc ??= guessLegacyEncoding(fileBytes)));
}

/** 따옴표 안쪽 바이트 [s, e)를 IFC 규칙으로 푼다(이스케이프는 kernel, 날 바이트는 raw — 없으면 b 전체로 추정) */
export function decodeIfcString(b: Uint8Array, s: number, e: number, raw?: (bytes: Uint8Array) => string): string {
  return decodeStepString(b, s, e, undefined, raw ?? ifcRawDecoder(b));
}
