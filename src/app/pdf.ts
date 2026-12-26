/**
 * 벡터 PDF 쓰기(75차, 순수 — DOM 없음. 76차부터 여러 쪽과 책갈피, 84차부터 쪽으로 가는 링크). 같은 주인의 OpenCAD STEP 앱(src/app/pdf.ts)에서 필요한 만큼 가져왔다. PDF 1.4의 기본만 쓴다: 압축하지 않은 쪽 내용, 선 · 원호 · 채움,
 * 뷰어가 늘 가진 글꼴 Helvetica(넣지 않음). 라이브러리를 쓰지 않는다.
 * - 좌표는 종이의 mm(왼쪽 아래가 원점)로 받아 그대로 적고, 쪽의 처음에 1 mm = 72/25.4 pt로 한 번 늘린다. 소수 넷째 자리(0.0001 mm)까지 적는다
 * - 기본 글꼴에 없는 글자는 pdftext.ts가 글꼴(Type 3)을 더해 적는다
 */
const PT = 72 / 25.4;
/** 글꼴 크기 1000에서 대문자 · 숫자의 높이(Helvetica의 CapHeight) */
export const CAP = 718;
/** 소수 넷째 자리까지, 끝 0은 지운 수 */
export const num = (v: number): string => String(Number(v.toFixed(4)) + 0);
/** 내용이 든 개체 */
export const stream = (body: string): string => `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
/** 글 → 16진수로 적은 UTF-16(제목 · 글로 찾을 글자) */
export const hex16 = (s: string): string => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('');

type P2 = readonly [number, number];

/** 쪽에 넣을 사진(103차): JPEG 그대로 넣는다. 점의 수와 색의 가짓수는 inspectfile.ts jpegOf가 읽는다 */
export interface Photo {
  jpeg: Uint8Array;
  w: number;
  h: number;
  /** 회색이면 1 */
  tones: 1 | 3;
}
/** 쪽에 그린다 */
export class Page {
  private readonly out: string[] = [];
  /** 이 쪽의 사진들. 이름은 차례다 */
  readonly photos: Photo[] = [];
  /** w · h는 종이의 mm */
  constructor(
    readonly w: number,
    readonly h: number,
  ) {}
  /** 선의 굵기(mm) · 끊긴 꼴([] = 이어진 선) · 회색(0 검정 ~ 1 흰색 — 선과 채움에 함께). 이어진 선은 끝을 둥글게: 따로 적은 두 선이 만나는 귀가 비지 않는다 */
  pen(width: number, dash: readonly number[] = [], tint = 0): void {
    this.put(`${num(width)} w ${dash.length ? 0 : 1} J 1 j [${dash.map(num).join(' ')}] 0 d ${num(tint)} G ${num(tint)} g`);
  }
  /** 다른 데서 만든 명령을 그대로(글 — pdftext.ts) */
  put(op: string): void {
    this.out.push(op);
  }
  /** 꺾은선(x, y 차례의 종이 좌표). close면 닫는다 */
  poly(p: readonly number[], close = false): void {
    if (p.length >= 4) this.put(`${ring(p)}\n${close ? 'h S' : 'S'}`);
  }
  line(a: P2, b: P2): void {
    this.poly([...a, ...b]);
  }
  /** 닫힌 꺾은선들을 채운다(겹친 데는 빈다 — 구멍과 글자의 속). whole은 고리들이 한 그림인지(95차 로고 — DXF의 배치에서만 가린다) */
  fill(rings: readonly (readonly number[])[], _whole?: boolean): void {
    if (rings.length) this.put(`${rings.map(ring).join('\n')}\nf*`);
  }
  /** 사진을 종이의 네모(왼쪽 · 아래 · 너비 · 높이)에 */
  picture(photo: Photo, [x, y, w, h]: readonly [number, number, number, number]): void {
    this.put(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(y)} cm /P${this.photos.push(photo)} Do Q`);
  }
  /** 닫힌 꺾은선들의 속에 빗금을 긋는다(그 속만 보이게 가린다). slope 1은 오른쪽 위로, -1은 오른쪽 아래로, gap은 가로로 잰 사이. 자리는 쪽에서 정해져 이웃한 채움의 빗금이 이어진다 */
  shade(rings: readonly (readonly number[])[], slope: 1 | -1, gap: number, width: number): void {
    const [x, y] = [0, 1].map((k) => rings[0]!.filter((_, i) => i % 2 === k)) as [number[], number[]];
    const [x0, x1, y0, y1] = [x.reduce((a, b) => Math.min(a, b)), x.reduce((a, b) => Math.max(a, b)), y.reduce((a, b) => Math.min(a, b)), y.reduce((a, b) => Math.max(a, b))];
    const [from, to] = slope > 0 ? [x0 - y1, x1 - y0] : [x0 + y0, x1 + y1];
    const out: string[] = [];
    for (let n = Math.ceil(from / gap); n * gap < to; n++) out.push(`${num(n * gap + slope * y0)} ${num(y0)} m ${num(n * gap + slope * y1)} ${num(y1)} l`);
    if (out.length) this.put(`q ${rings.map((r) => `${ring(r)} h`).join('\n')}\nW* n\n${num(width)} w 0 J [] 0 d 0 G\n${out.join('\n')}\nS Q`);
  }
  /** 원호: 가운데 c, 반지름 r, from에서 반시계로 sweep(도)만큼. 45°마다 3차 베지에 하나라 반지름의 4백만분의 1보다 덜 벗어난다 */
  arc(c: P2, r: number, from: number, sweep: number): void {
    const n = Math.max(1, Math.ceil(sweep / 45 - 1e-9));
    const step = ((sweep / n) * Math.PI) / 180;
    const k = (4 / 3) * Math.tan(step / 4) * r;
    const out: string[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (from * Math.PI) / 180 + step * i;
      const [cos, sin] = [Math.cos(a), Math.sin(a)];
      const at = [c[0] + r * cos, c[1] + r * sin] as const;
      if (i) out.push(`${num(at[0] + k * sin)} ${num(at[1] - k * cos)} ${num(at[0])} ${num(at[1])} c`);
      else out.push(`${num(at[0])} ${num(at[1])} m`);
      if (i < n) out.push(`${num(at[0] - k * sin)} ${num(at[1] + k * cos)}`);
    }
    this.put(`${out.join('\n')}\nS`);
  }
  /** 쪽 내용 */
  body(): string {
    return `${PT.toFixed(9)} 0 0 ${PT.toFixed(9)} 0 0 cm\n${this.out.join('\n')}`;
  }
}
/**
 * 테두리 · 표제란 · 도면 목록을 쪽(Page) 대신 받아 적는 것(87차 — DXF의 배치, dxfset.ts). 선과 채움은 쪽과 같은 명령이고, 글은 그린 꼴이 아니라 글자 그대로 받는다
 */
export interface Scribe extends Pick<Page, 'pen' | 'poly' | 'line' | 'fill' | 'shade'> {
  /** 글 한 줄. at은 기준선의 왼쪽(mid면 글자의 가운데), h는 대문자의 높이, wide는 너비(mm), turn은 읽는 쪽의 각(도) */
  say(text: string, at: P2, h: number, wide: number, how: { mid: boolean; turn: number }): void;
  /** 도면 아래에 적는 이름의 견본(종이의 네모): of는 재질의 이름이나 파일의 차례(0이 처음 연 파일) */
  chip(box: readonly number[], of: string | number): void;
}
const ring = (p: readonly number[]): string => {
  const out: string[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push(`${num(p[i]!)} ${num(p[i + 1]!)} ${i ? 'l' : 'm'}`);
  return out.join('\n');
};

/** 더 쓰는 글꼴: 첫 개체의 번호를 받아 쪽에 적을 이름표와 개체들을 돌려준다 */
export type MoreFonts = (first: number) => { names: string; objects: string[] };

/** 파일에 이어 붙일 토막: 글(아스키만이라 글자 수가 곧 바이트 수)이나, 이미 적어 둔 쪽의 내용 */
type Piece = string | Blob;
const sizeOf = (p: Piece): number => (typeof p === 'string' ? p.length : p.size);
interface Leaf {
  w: number;
  h: number;
  body: Piece;
  /** 책갈피의 이름(여러 쪽인 표의 둘째 쪽처럼 책갈피가 없으면 빈 글 — 84차) */
  name: string;
  /** 이 쪽에서 누르면 다른 쪽으로 가는 자리들(84차) */
  links: readonly PageLink[];
  photos: readonly Photo[];
}
/** 종이의 네모(mm — 왼쪽 · 아래 · 오른쪽 · 위)와, 누르면 갈 쪽의 차례(0부터) */
export interface PageLink {
  box: readonly [number, number, number, number];
  to: number;
}

/** 쪽들 → 파일의 토막들. 쪽이 둘 이상이면 이름이 있는 쪽마다 책갈피를 넣고, 뷰어가 책갈피를 편 채로 열게 한다 */
function assemble(leaves: readonly Leaf[], title: string, more: MoreFonts): Piece[] {
  const first = 5 + 2 * leaves.length;
  const own = more(first);
  const root = first + own.objects.length;
  const marked = leaves.length > 1 ? leaves.flatMap(({ name }, i) => (name ? [{ name, i }] : [])) : [];
  const many = marked.length > 0;
  /** 링크들의 개체 번호: 책갈피 다음 */
  let next = root + (many ? 1 + marked.length : 0);
  const linked = leaves.map(({ links }) => links.map(() => next++));
  const pictured = leaves.map(({ photos }) => photos.map(() => next++));
  const objects: Piece[] = [
    // 인쇄 창의 처음 배율을 100%로(PrintScaling — 따르지 않는 뷰어도 있다)
    `<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >>${many ? ` /Outlines ${root} 0 R /PageMode /UseOutlines` : ''} >>`,
    `<< /Type /Pages /Count ${leaves.length} /Kids [${leaves.map((_, i) => `${5 + 2 * i} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Title <feff${hex16(title)}> /Producer (OpenCAD IFC) >>`,
    ...leaves.flatMap(({ w, h, body }, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(w * PT)} ${num(h * PT)}] /Resources << /Font << /F1 3 0 R${own.names ? ` ${own.names}` : ''} >>${pictured[i]!.length ? ` /XObject << ${pictured[i]!.map((n, k) => `/P${k + 1} ${n} 0 R`).join(' ')} >>` : ''} >> /Contents ${6 + 2 * i} 0 R${linked[i]!.length ? ` /Annots [${linked[i]!.map((n) => `${n} 0 R`).join(' ')}]` : ''} >>`,
      body,
    ]),
    ...own.objects,
  ];
  if (many) {
    const at = (i: number): number => root + 1 + i;
    objects.push(
      `<< /Type /Outlines /First ${at(0)} 0 R /Last ${at(marked.length - 1)} 0 R /Count ${marked.length} >>`,
      ...marked.map(({ name, i: leaf }, i) => `<< /Title <feff${hex16(name)}> /Parent ${root} 0 R${i ? ` /Prev ${at(i - 1)} 0 R` : ''}${i + 1 < marked.length ? ` /Next ${at(i + 1)} 0 R` : ''} /Dest [${5 + 2 * leaf} 0 R /Fit] >>`),
    );
  }
  // 테두리를 그리지 않는 링크: 인쇄에 남지 않는다
  for (const { links } of leaves) for (const { box, to } of links) objects.push(`<< /Type /Annot /Subtype /Link /Rect [${box.map((v) => num(v * PT)).join(' ')}] /Border [0 0 0] /Dest [${5 + 2 * to} 0 R /Fit] >>`);
  for (const { photos } of leaves) for (const { jpeg, w, h, tones } of photos) objects.push(new Blob([`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /Device${tones === 1 ? 'Gray' : 'RGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg as BlobPart, '\nendstream']));
  let at = 0;
  const parts: Piece[] = [];
  const put = (p: Piece): void => {
    parts.push(p);
    at += sizeOf(p);
  };
  put('%PDF-1.4\n');
  const seats = objects.map((o, i) => {
    const from = at;
    put(`${i + 1} 0 obj\n`);
    put(o);
    put('\nendobj\n');
    return from;
  });
  const table = at;
  put(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${seats.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return parts;
}

/** 쪽 하나 → PDF 글. title은 뷰어의 제목에 보일 글 — 어느 글자든 된다 */
export const pdfFile = (page: Page, title: string, more: MoreFonts): string => assemble([{ w: page.w, h: page.h, body: stream(page.body()), name: '', links: [], photos: [] }], title, more).join('');

/** 여러 쪽을 한 파일에(76차). 쪽의 내용은 받는 대로 Blob에 옮겨, 다 적을 때까지 쪽마다의 도면을 들고 있지 않는다 */
export class PdfBook {
  private readonly leaves: Leaf[] = [];
  add(page: Page, name: string, links: readonly PageLink[] = []): void {
    this.leaves.push({ w: page.w, h: page.h, body: new Blob([stream(page.body())]), name, links, photos: page.photos });
  }
  /** 다 더한 뒤에(글꼴은 모든 쪽을 그린 뒤에야 정해진다) */
  file(title: string, more: MoreFonts): Blob {
    return new Blob(assemble(this.leaves, title, more), { type: 'application/pdf' });
  }
}
