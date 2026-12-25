/**
 * 도면 묶음의 창에서 표제란에 더 적을 것과 번호의 규칙을 고치는 칸(95차). 값과 규칙은 titleblock.ts, 로고의 테두리를 따는 것은 logotrace.ts
 */
import { data, h } from './dom';
import { SIZE, traceLogo } from './logotrace';
import { uiText } from './screen';
import type { Logo } from './sheet';
import type { NumberRule, TitleBook } from './titleblock';

/** 그림 파일에서 로고를. 읽지 못했거나 어두운 데가 없으면 그 까닭 */
async function readLogo(file: File): Promise<Logo | { why: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // 크기를 적지 않은 SVG는 0이다
    const [w, high] = [img.naturalWidth || 300, img.naturalHeight || 150];
    const k = Math.min(SIZE[0] / w, SIZE[1] / high);
    const canvas = h('canvas', { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(high * k)) });
    const ctx = canvas.getContext('2d');
    if (!ctx) return { why: '이 브라우저에서는 로고 그림을 읽을 수 없습니다.' };
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return traceLogo(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height) ?? { why: '로고에서 종이보다 어두운 데를 찾지 못했습니다. 흰색으로만 된 로고는 어두운 것으로 바꿔 넣으세요.' };
  } catch {
    return { why: '그림 파일을 읽지 못했습니다. PNG, JPEG, SVG 파일을 고르세요.' };
  } finally {
    URL.revokeObjectURL(url);
  }
}
/** 종이에 적힐 꼴 그대로 */
export function logoView({ w, h: high, rings }: Logo): SVGSVGElement {
  const make = <K extends 'svg' | 'path'>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const svg = make('svg', { viewBox: `0 0 ${w} ${high}`, class: 'logo', role: 'img', 'aria-label': uiText('로고') });
  svg.append(make('path', { d: rings.map((r) => `${r.map((v, i) => `${i ? (i % 2 ? ' ' : 'L') : 'M'}${v}`).join('')}Z`).join(''), 'fill-rule': 'evenodd' }));
  return svg;
}

/** 고치는 칸들. redo는 고친 뒤에 묶음을 다시 놓는다 */
export function titlePanel(book: TitleBook, redo: () => void): HTMLElement {
  const told = h('p', { class: 'note', role: 'status' });
  const keep = (): void => {
    told.textContent = book.keep() ? '' : '표제란의 값을 이 브라우저에 다 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
    redo();
  };
  const field = (label: string, value: string, set: (v: string) => void): HTMLElement => {
    const el = h('input', { type: 'text', autocomplete: 'off', value });
    el.addEventListener('input', () => {
      set(el.value.replace(/\s+/g, ' ').trim());
      keep();
    });
    return h('label', { class: 'field' }, h('span', {}, label), el);
  };
  const way = h('select', { 'aria-label': '번호를 매기는 법' }, ...([['kind', '갈래마다(101, 201, 601)'], ['1', '쪽의 차례대로(1, 2, 3)'], ['2', '쪽의 차례대로(01, 02, 03)'], ['3', '쪽의 차례대로(001, 002, 003)']] as const).map(([v, name]) => h('option', { value: v }, name)));
  way.value = String(book.rule.way);
  way.addEventListener('change', () => {
    book.rule = { ...book.rule, way: way.value === 'kind' ? 'kind' : (Number(way.value) as NumberRule['way']) };
    keep();
  });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/svg+xml,image/webp,image/gif', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  const pick = h('button', { type: 'button', class: 'mini' }, '로고 고르기');
  const drop = h('button', { type: 'button', class: 'mini' }, '로고 빼기');
  const seen = h('span', { class: 'logo-view' });
  const show = (): void => {
    seen.replaceChildren(...(book.logo ? [logoView(book.logo)] : []));
    drop.disabled = !book.logo;
  };
  pick.addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    void readLogo(f).then((got) => {
      if ('why' in got) return void told.replaceChildren(h('span', {}, got.why), ' ', data(f.name));
      book.logo = got;
      show();
      keep();
    });
  });
  drop.addEventListener('click', () => {
    delete book.logo;
    show();
    keep();
  });
  show();
  return h(
    'details',
    { class: 'groups' },
    h('summary', {}, '표제란과 도면 번호'),
    field('공사 이름', book.work, (v) => void (book.work = v)),
    field('설계자', book.author, (v) => void (book.author = v)),
    h('div', { class: 'field' }, h('span', {}, '로고'), h('div', { class: 'acts' }, pick, drop, seen, file)),
    field('번호 앞의 글', book.rule.lead, (v) => void (book.rule = { ...book.rule, lead: v })),
    h('label', { class: 'field' }, h('span', {}, '번호를 매기는 법'), way),
    told,
    h('p', { class: 'hint' }, '이 값들은 이 브라우저에만 저장합니다. 틀의 파일에도 넣지 않습니다. 공사 이름과 하나씩 고친 번호는 파일마다 따로 기억합니다. 로고는 검은 데와 흰 데로만 적습니다. 번호 하나는 아래의 미리 보기에서 고칩니다.'),
  );
}
