/**
 * PDF의 기본 글꼴에 없는 글자(한글 · 한자 · 가나 …)의 윤곽선(75차). 같은 주인의 OpenCAD STEP 앱(src/app/nameink.ts)에서 필요한 만큼 가져왔다.
 * 브라우저 글꼴로 캔버스에 그리고 윤곽선을 딴다(glyphtrace.ts). 글꼴 파일은 내려받지도 PDF에 넣지도 않는다
 */
import { traceGlyph } from './glyphtrace';

const FONT_PX = 64;
const FONT = `${FONT_PX}px system-ui, -apple-system, "Segoe UI", "Noto Sans", "Noto Sans CJK KR", "Apple SD Gothic Neo", "Malgun Gothic", "Hiragino Sans", "Microsoft YaHei", sans-serif`;

/** 이어 쓰거나 오른쪽에서 쓰는 글자 */
export const SHAPED = /[\u0590-\u08ff\u1800-\u18af\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
const HIDDEN = /\p{Cf}+$/u;
/** 눈에 보이는 글자마다 나눈다(바탕 글자에 붙는 기호 · 이은 그림 글자는 하나로) */
let segmenter: Intl.Segmenter | undefined;
export const letters = (s: string): string[] => (/^[ -~]*$/.test(s) || !('Segmenter' in Intl) ? [...s] : Array.from((segmenter ??= new Intl.Segmenter()).segment(s), (x) => x.segment));
/** 글로 찾을 글자: 자모를 나눠 적은 이름(macOS)도 모아 쓴 글자로, 보이지 않는 글자는 뺀다 */
export const plainOf = (c: string): string => c.replace(HIDDEN, '').normalize('NFC');

/** 글 한 줄의 윤곽선: 대문자 높이를 1로 한 닫힌 꺾은선들(기준선이 y 0)과 너비 */
export interface Ink {
  lines: [number, number][][];
  wide: number;
}
/** 글을 브라우저 글꼴로 그려 윤곽선을 따는 것(길이는 대문자 높이의 배수) */
export interface Inker {
  /** 빈칸이면 윤곽선이 없다. 그리지 못했거나 그린 것을 읽지 못하게 막으면 null */
  ink(s: string): Ink | null;
}
/** 캔버스를 쓸 수 없으면 null */
export function inker(): Inker | null {
  const canvas = document.createElement('canvas');
  const set = (): CanvasRenderingContext2D => {
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.font = FONT;
    c.textBaseline = 'alphabetic';
    return c;
  };
  let c: CanvasRenderingContext2D;
  let cap: number;
  try {
    c = set();
    cap = c.measureText('H').actualBoundingBoxAscent || FONT_PX * 0.7;
  } catch {
    return null;
  }
  return {
    ink(text) {
      const w = c.measureText(text).width;
      // 글자가 칸 밖으로 나가는 만큼(기울인 글꼴 · 받침 기호)의 자리를 두른다. 크기를 바꾸면 글꼴 설정이 지워진다
      const [pad, base] = [Math.round(FONT_PX * 0.3), Math.round(FONT_PX * 1.4)];
      canvas.width = Math.ceil(w) + 2 * pad;
      canvas.height = Math.round(FONT_PX * 2);
      c = set();
      c.fillText(text, pad, base);
      const { data, width, height } = c.getImageData(0, 0, canvas.width, canvas.height);
      const alpha = new Uint8Array(width * height);
      for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]!;
      // 그림 읽기를 막는 브라우저는 온통 칠한 그림이나 뒤섞은 값을 준다: 글자가 닿지 않는 위아래 끝줄이 비어 있어야 한다(값을 조금씩만 흔드는 브라우저의 것은 쓴다)
      let ink = 0;
      for (let x = 0; x < width; x++) if (alpha[x]! >= 128 || alpha[(height - 1) * width + x]! >= 128) return null;
      for (const v of alpha) if (v >= 128) ink++;
      if (!ink) return /^[\p{White_Space}\p{Cf}]*$/u.test(text) ? { lines: [], wide: w / cap } : null;
      return { lines: traceGlyph(alpha, width, height).map((l) => l.map(([x, y]): [number, number] => [(x + 0.5 - pad) / cap, (base - y - 0.5) / cap])), wide: w / cap };
    },
  };
}
