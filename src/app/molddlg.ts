/**
 * 「거푸집 넓이표 저장(PDF·DXF·CSV)」의 창(101차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모아 재는 것은 moldjobs.ts, 표는 moldsheet.ts, 넣은 규칙을 기억하는 것은 moldbook.ts, 단가의 장부는 물량 내역서(pricepanel.ts)와 같다.
 * 어느 재료를 콘크리트로 볼지와 규칙의 값을 이 창에서 고른다. 고르면 물량을 다시 모으지 않고 면만 새로 잰다. 세는 면은 화면에 칠해 볼 수 있다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData, Rgba } from '../contracts';
import { type PriceBook, readPrices } from './billprices';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { keepMolds, type MoldSet, type MoldUse, readMolds, USES } from './moldbook';
import type { Face, MoldFace } from './moldgauge';
import { moldPaint, type MoldsFound, type MoldStuff } from './moldjobs';
import { MoldBoard } from './moldsheet';
import type { Cash } from './money';
import { fileOf } from './plancut';
import { costText, pricePanel } from './pricepanel';
import { placeRooms } from './roomdlg';
import { uiText } from './screen';
import { Sheet } from './sheet';
import type { Route } from './walkdlg';

const TAIL = 'formwork';
const EMPTY = '벽, 바닥, 기둥, 보, 기초, 계단이 없어 거푸집 넓이표를 만들 수 없습니다.';
const MUTE = '해석 기능이 멈춰 재료를 묻지 못했습니다. 거푸집 넓이표를 만들 수 없습니다.';
const PRICE_HINT = '넓이마다 단가를 넣으면 금액을 셈합니다. 할증은 양에 더하는 몫(%)입니다. 값은 갈래마다 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.';
const USE_WORDS: Readonly<Record<MoldUse, string>> = { form: '거푸집을 댐', touch: '닿은 데만 뺌', none: '세지 않음' };
/** 칠하는 색: 옆면 · 밑면 · 개구부 · 기운 윗면 · 땅, 높은 곳 */
const COLORS: Readonly<Record<Face, Rgba>> = { side: [0.16, 0.47, 0.9, 1], soffit: [0.95, 0.55, 0.1, 1], hole: [0.1, 0.65, 0.4, 1], slant: [0.6, 0.35, 0.8, 1], ground: [0.55, 0.42, 0.3, 1] };
const HIGH: Rgba = [0.85, 0.15, 0.2, 1];
/** 형상의 면과 다투지 않게 띄우는 거리(m) */
const LIFT = 4e-3;

/** 잰 뒤에 할 말들 */
export function moldText(board: MoldBoard, { sums: s, set, site, stuffs, twins, mute, parts }: MoldsFound, far: readonly string[] = [], cash: Cash = {}): string[] {
  const n = fmtCount;
  const { counts: c } = board;
  const blank = stuffs.find((x) => !x.name);
  return [
    ...costText(c, cash),
    ...(stuffs.some((x) => x.use === 'form') ? [] : ['콘크리트로 보이는 재료가 없습니다. 거푸집을 댈 재료를 아래에서 골라 주세요.']),
    ...(blank?.use === 'none' ? [`재료가 적히지 않은 부재 ${n(blank.count)}개는 세지 않았습니다. 콘크리트면 아래에서 「거푸집을 댐」으로 고르세요.`] : []),
    ...(s.ground > 1e-6 && !set.soil ? [`땅에 닿은 밑면 ${board.areaText(s.ground)}는 넣지 않았습니다. 넣을지 아래에서 골라 주세요.`] : []),
    ...(s.holes ? [`작은 구멍 ${n(s.holes)}개는 빼지 않았습니다.`] : []),
    ...(s.joints ? [`작은 접합부 ${n(s.joints)}곳은 빼지 않았습니다.`] : []),
    ...(site.made && set.place !== false ? [`공장이나 현장 밖에서 만든다고 파일에 적힌 부재 ${n(site.made)}개는 닿은 데만 뺐습니다.`] : []),
    ...(site.thick ? [`켜의 자리를 알 수 없는 ${n(site.thick)}개는 콘크리트만이 아니라 온 두께의 겉으로 쟀습니다.`] : []),
    ...(site.blind.length ? [`형상이 닫혀 있지 않아 재지 못한 콘크리트 부재는 ${n(site.blind.length)}개입니다. 비고에 번호가 있습니다.`] : []),
    ...(c.skips.price && parts.length ? [`단가를 넣지 않은 갈래 ${n(c.skips.price)}가지는 합계에 넣지 않았습니다.`] : []),
    ...(twins ? [`다른 것과 같은 자리에 두 번 적힌 요소 ${n(twins)}개는 한 번만 셌습니다.`] : []),
    ...(mute.length ? [`해석 기능이 멈춰 재료를 세지 못한 겹친 파일: ${mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

type Moulded = BoardMade & { board: MoldBoard };
/** 모은 것에서 거푸집 넓이표를. 만들 것이 없으면 그 까닭 */
export function moldsMade(found: MoldsFound | null, unit: ModelIndexData['lengthUnit'], over?: CutHost['over'], book: PriceBook = readPrices()): Moulded | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.stuffs.length) return { why: EMPTY };
  const board = new MoldBoard(found, unit, book, (over?.names ?? []).filter((_, i) => found.site.ids.some((id) => fileOf(id) === i + 1)));
  return { board, ...(found.parts.length ? {} : { empty: '거푸집 넓이표에 적을 콘크리트 부재가 없습니다.' }), count: `콘크리트 부재 ${fmtCount(new Set(found.parts.map((p) => p.id)).size)}개에서 거푸집 ${board.areaText(found.sums.faces)}를 갈래 ${fmtCount(board.rows.length)}가지로 적습니다.`, notes: moldText(board, found, over?.far, book.cash), place: (type, ask) => placeRooms(board, type, ask) };
}

/** 어느 재료를 콘크리트로 볼지와 규칙의 칸들. 고칠 때마다 새로 잰다 */
function rulePanel(stuffs: readonly MoldStuff[], made: number, solve: (set: MoldSet) => Promise<void>, { inches, area }: { inches: boolean; area: { symbol: string; toSI: number } }): HTMLElement {
  const set = readMolds();
  const told = h('p', { class: 'note', role: 'status' });
  const keep = (): void => {
    if (!keepMolds(set)) told.textContent = '값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
    void solve({ ...set });
  };
  const uses = stuffs.map((s) => {
    const el = h('select', {}, ...USES.map((u) => h('option', { value: u }, USE_WORDS[u])));
    el.value = s.use;
    el.addEventListener('change', () => {
      const own = { ...set.uses };
      if (el.value === s.auto) delete own[s.name];
      else own[s.name] = el.value as MoldUse;
      if (Object.keys(own).length) set.uses = own;
      else delete set.uses;
      keep();
    });
    return h('label', { class: 'field' }, h('span', {}, s.name ? data(s.name) : '재료 모름', ' ', data(`×${fmtCount(s.count)}`)), el);
  });
  const [len, by] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
  const field = (key: 'steep' | 'high' | 'hole' | 'joint' | 'ground', label: string, blank: string, unit: string, per: number): HTMLElement => {
    const was = set[key];
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: was === undefined ? '' : String(Number((was / per).toFixed(4))), placeholder: blank });
    el.addEventListener('change', () => {
      const none = !el.value.trim();
      const length = key === 'high' || key === 'ground';
      const { v, note } = none ? { v: undefined, note: '' } : length ? readNumber(el.value, len) : readNumber(el.value);
      const bad = none ? '' : v === undefined ? note! : key === 'steep' ? (v < 0 || v >= 90 ? '0보다 크거나 같고 90보다 작은 각으로 넣어 주세요' : '') : key !== 'ground' && v <= 0 ? '0보다 큰 값으로 넣어 주세요' : '';
      told.textContent = bad || (note ?? '');
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      const next = v === undefined ? undefined : v * per;
      if (bad || next === set[key]) return;
      if (next === undefined) delete set[key];
      else set[key] = next;
      keep();
    });
    // Enter는 창의 저장이 아니라 이 칸을 마치는 것이다
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data(unit)));
  };
  const soil = h('select', {}, h('option', { value: '' }, '고르지 않음(넣지 않고 넓이만 말함)'), h('option', { value: 'in' }, '넣음'), h('option', { value: 'out' }, '넣지 않음'));
  soil.value = set.soil ?? '';
  soil.addEventListener('change', () => {
    if (soil.value) set.soil = soil.value as 'in' | 'out';
    else delete set.soil;
    keep();
  });
  const place = h('input', { type: 'checkbox' });
  place.checked = set.place !== false;
  place.addEventListener('change', () => {
    if (place.checked) delete set.place;
    else set.place = false;
    keep();
  });
  const bill = h('input', { type: 'checkbox' });
  bill.checked = !!set.bill;
  bill.addEventListener('change', () => {
    if (bill.checked) set.bill = true;
    else delete set.bill;
    keep();
  });
  return h('div', {},
    h('details', { class: 'groups', ...(stuffs.some((s) => s.use === 'form') ? {} : { open: '' }) }, h('summary', {}, '콘크리트로 볼 재료'), h('p', { class: 'hint' }, '재료의 이름으로 알아본 것입니다. 공장에서 만들어 오는 콘크리트는 「닿은 데만 뺌」으로 두면 제 면은 세지 않고, 거기 닿은 다른 부재의 면에서 뺍니다.'), h('div', { class: 'mold-list' }, ...uses), ...(made ? [h('label', { class: 'inline' }, place, h('span', {}, `공장이나 현장 밖에서 만든다고 파일에 적힌 부재 ${fmtCount(made)}개는 닿은 데만 빼기`))] : [])),
    h('details', { class: 'groups', open: '' },
      h('summary', {}, '무엇을 넣고 뺄지'),
      h('p', { class: 'hint' }, '셈의 규칙은 나라와 계약마다 다릅니다. 어떤 값이 맞는지는 앱이 정하지 않고, 넣은 값과 뺀 넓이를 표에 적습니다. 값은 이 브라우저에만 저장합니다.'),
      h('label', { class: 'field' }, h('span', {}, '땅에 닿은 밑면 넣기'), soil),
      field('ground', '땅의 높이', '맨 아래층의 바닥', len, by),
      field('hole', '빼지 않을 구멍의 넓이', '모두 뺌', area.symbol, area.toSI),
      field('joint', '빼지 않을 접합부의 넓이', '모두 뺌', area.symbol, area.toSI),
      field('steep', '윗면에도 댈 기울기', '대지 않음', '°', 1),
      field('high', '높은 곳으로 가를 높이', '가르지 않음', len, by),
      h('label', { class: 'inline' }, bill, h('span', {}, '물량 내역서에도 적기')), told),
  );
}

/** 세는 면들을 장면에 얹을 그물로. 부재와 갈래마다 하나다 */
async function painted(found: MoldsFound, host: CutHost, stopped: () => boolean, only?: ReadonlySet<ExpressId>): Promise<Route | null> {
  const by = new Map<string, { id: ExpressId; color: Rgba; P: number[] }>();
  const tint = ({ face, high }: Omit<MoldFace, 'area'>): Rgba => (high ? HIGH : COLORS[face]);
  const put = (id: ExpressId, of: Omit<MoldFace, 'area'>, P: readonly number[]): void => {
    const key = `${id} ${of.face} ${of.high}`;
    const own = by.get(key) ?? { id, color: tint(of), P: [] };
    by.set(key, own);
    // 펼쳐 넣으면 조각이 많은 바닥판에서 인자의 수가 넘친다
    for (const v of P) own.P.push(v);
  };
  if (!(await moldPaint(found, stopped, put, only))) return null;
  let n = 0;
  const seg: number[] = [];
  const all = [...by.values()];
  const origin = ((p) => [0, 1, 2].map((k) => Math.round(p?.[k] ?? 0)) as [number, number, number])(all[0]?.P);
  const faces = all.map(({ id, color, P }): Mesh3d => {
    const positions = new Float32Array(P.length);
    for (let o = 0; o < P.length; o += 9) {
      const [ux, uy, uz, vx, vy, vz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
      const N = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(...N) || 1;
      for (let i = 0; i < 9; i++) positions[o + i] = P[o + i]! + (N[i % 3]! / l) * LIFT - origin[i % 3]!;
    }
    seg.push(...positions.subarray(0, 6));
    // 누르면 그 부재가 골라지게 그 부재의 그물 이름을 따른다
    const name = host.builder.products.get(id)?.meshes[0];
    return { id: name ? `${name.split('/')[0]!}/${900_001 + n++}` : `mold ${n++}`, color, origin, positions, triangleEdges: false };
  });
  return { label: uiText(`부재 ${fmtCount(new Set(all.map((x) => x.id)).size)}개`), words: ['거푸집을 대는 면:', '칠 지우기'], line: { id: 'way', positions: Float32Array.from(seg), origin, color: [0, 0, 0, 0], fit: false }, faces };
}

/** 창을 연다 */
export function saveMolds(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '거푸집 넓이표 저장',
    table: '거푸집 넓이표',
    which: 'molds',
    tail: TAIL,
    hint: '콘크리트 기초, 기둥, 보, 벽, 바닥판, 계단마다 거푸집을 대는 면의 넓이를 형상에서 잽니다. 다른 콘크리트에 닿은 데는 빼고, 겹쳐 그린 면은 한 번만 셉니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 거푸집 넓이표를 저장할 수 있습니다.',
    busy: '콘크리트 부재의 면을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '거푸집 넓이표 CSV를 저장했습니다.', dxf: '거푸집 넓이표 DXF를 저장했습니다.', pdf: '거푸집 넓이표 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      let found = await counted.molds(stopped);
      const book = (counted.prices = readPrices());
      const made = moldsMade(found, unit, host.over, book);
      if ('why' in made) return made;
      let turn = 0;
      return {
        ...made,
        panel: (redo, close) => {
          const show = app.show && app.route && ((ids?: readonly ExpressId[]): void => {
            const now = found!;
            void painted(now, host, stopped, ids && new Set(ids)).then((r) => {
              if (!r || stopped() || now !== found) return;
              close();
              app.show!(ids ?? [...new Set(now.parts.map((p) => p.id))]);
              app.route!(r);
            });
          });
          const redone = (next: MoldsFound): MoldBoard => ((m) => (redo(m), m.board))(moldsMade(next, unit, host.over, book) as Moulded);
          const prices = (board: MoldBoard): HTMLElement => pricePanel(board, book, { redo: () => redone(found!), show, hint: PRICE_HINT });
          const paint = h('button', { type: 'button', class: 'mini' }, '세는 면을 모형에 칠해 보기');
          paint.addEventListener('click', () => show?.());
          let money = prices(made.board);
          const rules = rulePanel(made.board.stuffs, found!.site.made, async (set) => {
            const mine = ++turn;
            counted.moldSet = set;
            const next = await counted.molds(() => stopped() || mine !== turn);
            if (!next || mine !== turn || stopped()) return;
            found = next;
            const fresh = prices(redone(next));
            money.replaceWith(fresh);
            money = fresh;
          }, { inches: Sheet.feet(unit.toMetre), area: found!.area });
          return h('div', {}, rules, ...(show ? [h('p', { class: 'hint' }, paint, ' ', '파랑은 옆면, 주황은 밑면, 초록은 개구부의 옆면, 보라는 기운 윗면, 갈색은 땅에 닿은 밑면, 빨강은 높은 곳입니다.')] : []), money);
        },
      };
    },
  });
}
