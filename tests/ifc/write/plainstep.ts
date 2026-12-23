/** 앱의 파서를 쓰지 않는 STEP 글 읽개(58차): 문장을 가르고 참조를 모은다. 합친 파일을 앱의 읽기와 따로 한 번 더 확인하는 데 쓴다 */
export interface Plain {
  id: number;
  /** 문장의 뒷부분(= 다음부터 ; 앞까지). 문자열은 적힌 그대로, 주석과 빈칸은 뺐다 */
  text: string;
  type: string;
  refs: number[];
}
/** 바이트 하나를 글자 하나로 */
export const plainText = (b: Uint8Array): string => Buffer.from(b.buffer, b.byteOffset, b.length).toString('latin1');

/** 문자열·이진값·주석을 통째로, 나머지는 한 글자씩 */
const TOKEN = /'(?:[^']|'')*'|"[^"]*"|\/\*[\s\S]*?\*\/|#\d+|[\s\S]/g;

/** DATA 구역들의 문장들(파일 차례) */
export function plain(text: string): Plain[] {
  const out: Plain[] = [];
  let [now, refs, data]: [string, number[], boolean] = ['', [], false];
  for (const [t] of text.matchAll(TOKEN)) {
    if (t.startsWith('/*') || !t.trim()) continue;
    if (t !== ';') {
      now += t;
      if (t.length > 1 && t[0] === '#') refs.push(Number(t.slice(1)));
      continue;
    }
    if (/^DATA/.test(now)) data = true;
    else if (now === 'ENDSEC') data = false;
    else if (data) {
      const [, id, rest] = /^#(\d+)=([\s\S]*)$/.exec(now)!;
      out.push({ id: Number(id), text: rest!, type: /^\(?(\w*)/.exec(rest!)![1]!, refs: refs.slice(1) });
    }
    [now, refs] = ['', []];
  }
  return out;
}
/** 문장의 인자들(적힌 그대로) */
export function plainArgs(p: Plain): string[] {
  const out: string[] = [];
  let [depth, now] = [0, ''];
  for (const [t] of p.text.slice(p.type.length).matchAll(TOKEN)) {
    if (t === '(' && !depth++) continue;
    if (t === ')' && !--depth) break;
    if (t === ',' && depth === 1) {
      out.push(now);
      now = '';
    } else now += t;
  }
  return [...out, now];
}
/** 없는 번호를 가리키는 수 */
export const plainLost = (list: readonly Plain[]): number => {
  const ids = new Set(list.map((p) => p.id));
  return list.reduce((n, p) => n + p.refs.filter((r) => !ids.has(r)).length, 0);
};
/** 아무도 가리키지 않는 개체들의 클래스(뿌리 개체와 관계, 문맥에 붙는 지도 변환은 본디 그렇다) */
export const plainLoose = (list: readonly Plain[]): string[] => {
  const used = new Set(list.flatMap((p) => p.refs));
  return list.filter((p) => !used.has(p.id) && !/^'[^']{22}'$/.test(plainArgs(p)[0]!)).map((p) => p.type).sort();
};
/** 문자열 토큰이 말하는 글(이스케이프와 UTF-8 날 바이트를 푼다. 줄바꿈은 글이 아니다) */
export const plainSaid = (token: string): string => {
  const s = token.slice(1, -1).replace(/''/g, "'").replace(/[\r\n]/g, '');
  const raw = /[\x80-\xff]/.test(s) ? Buffer.from(s, 'latin1').toString('utf8') : s;
  return raw.replace(/\\X2\\((?:[0-9A-F]{4})+)\\X0\\|\\X\\([0-9A-F]{2})|\\S\\(.)|\\\\/g, (_, wide?: string, one?: string, up?: string) => (wide ? wide.replace(/.{4}/g, (x) => String.fromCharCode(parseInt(x, 16))) : one ? String.fromCharCode(parseInt(one, 16)) : up ? String.fromCharCode(up.charCodeAt(0) + 128) : '\\'));
};
/** 문장의 글에서 문자열을 푼 것으로 바꾼다. digits를 주면 수는 값으로(유효 숫자 그만큼) 적는다 */
export const plainMean = (text: string, ref: (id: number) => string, digits = 0): string =>
  text.replace(/'(?:[^']|'')*'|"[^"]*"|#\d+|(?<![\w])[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?/g, (t) => (t[0] === "'" ? JSON.stringify(plainSaid(t)) : t[0] === '#' ? ref(Number(t.slice(1))) : t[0] === '"' || !digits ? t : String(Number(Number(t).toPrecision(digits)))));
