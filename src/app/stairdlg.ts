/**
 * 「계단 상세도 저장(PDF·DXF·CSV)」의 창(92차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 재고 모으는 것은 stairjobs.ts, 칸을 놓는 것은 stairsheet.ts, 넣은 한계를 기억하는 것은 stairlimits.ts.
 * 「맞춤」은 한 장에 다 들어가는 가장 큰 축척(1:20 ~ 1:50)이고, 한 장에 들어가지 않으면 1:50으로 여러 장이다(칸 하나가 용지보다 크면 들어갈 때까지 줄인다)
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { CutHost } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { fileOf } from './plancut';
import { Sheet } from './sheet';
import type { StairsFound } from './stairjobs';
import { keepLimits, LIMITS, readLimits, type Limits } from './stairlimits';
import { LIMIT_NAMES, STAIR_PEN, StairBoard, type StairCounts } from './stairsheet';

/** 파일 이름의 꼬리 */
const TAIL = 'stair-details';
const EMPTY = '계단(IfcStair · IfcStairFlight)이나 경사로(IfcRamp · IfcRampFlight)가 없어 계단 상세도를 만들 수 없습니다.';
const MUTE = '해석 기능이 멈춰 계단을 묻지 못했습니다. 계단 상세도를 만들 수 없습니다.';

/** 잰 뒤에 할 말들 */
export function stairsText(c: StairCounts, found: StairsFound, far: readonly string[] = []): string[] {
  const n = fmtCount;
  return [
    ...(c.failed ? [`${n(c.failed)}개는 형상에서 단이나 경사를 읽지 못했습니다. 까닭을 칸에 적었습니다.`] : []),
    ...(c.past ? [`${n(c.past)}개는 넣은 한계를 벗어났습니다. 칸마다 어디인지 적었습니다.`] : []),
    ...(c.shut ? [`${n(c.shut)}개는 위에 있는 바닥판이나 보에 머리 위가 막혀 있습니다.`] : []),
    ...(c.uneven ? [`${n(c.uneven)}개는 단 높이가 고르지 않습니다. 가장 낮은 것과 높은 것을 적었습니다.`] : []),
    ...(c.differs ? [`${n(c.differs)}개는 파일에 적힌 값이 형상과 다릅니다. 둘 다 적었습니다.`] : []),
    ...(c.loose ? [`${n(c.loose)}개는 아래나 위의 바닥을 찾지 못해 첫 단이나 마지막 단의 높이를 적지 않았습니다.`] : []),
    ...(found.mute.length ? [`해석 기능이 멈춰 계단을 묻지 못한 겹친 파일: ${found.mute.join(' · ')}`] : []),
    ...(far.length ? [`아주 멀리 떨어져 있어 넣지 않은 겹친 파일: ${far.join(' · ')}`] : []),
  ];
}

/** 요소를 부르는 이름: 클래스와 이름 */
const namer = ({ tree, over }: Pick<CutHost, 'tree' | 'over'>) => (id: ExpressId): string => {
  if (fileOf(id)) return over?.className(id) ?? '';
  const n = tree.nodeOf(id);
  return n >= 0 ? [tree.className(n), tree.label(n)].filter((v, i, l) => v && l.indexOf(v) === i).join(' ') : '';
};

/** 잰 것에서 계단 상세도를. 만들 것이 없으면 그 까닭 */
export function stairsMade(found: StairsFound | null, unit: ModelIndexData['lengthUnit'], host: Pick<CutHost, 'tree' | 'over'>, limits: Limits = readLimits()): BoardMade | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.stairs.length) return { why: EMPTY };
  const feet = Sheet.feet(unit.toMetre);
  const board = new StairBoard(found, unit, limits, namer(host), (host.over?.names ?? []).filter((_, i) => found.stairs.some((s) => fileOf(s.id) === i + 1)));
  const { counts: c } = board;
  const n = fmtCount;
  return {
    board,
    pen: STAIR_PEN,
    count: c.ramps ? `계단 ${n(c.stairs)}개와 경사로 ${n(c.ramps)}개를 그립니다.` : `계단 ${n(c.stairs)}개를 그립니다.`,
    notes: stairsText(c, found, host.over?.far),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [24, 48, 48] : [20, 50, 50]),
  };
}

/** 한계를 넣는 칸들. 빈칸은 보지 않는다 */
function limitPanel(unit: { name: string; toMetre: number }, redo: (limits: Limits) => void): HTMLElement {
  const inches = Sheet.feet(unit.toMetre);
  const [name, scale] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
  const limits = readLimits();
  const told = h('p', { class: 'note', role: 'status' });
  const rows = LIMITS.map((key) => {
    const now = limits[key];
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: now === undefined ? '' : String(Number((now / scale).toFixed(3))), placeholder: '견주지 않음', 'aria-describedby': 'stair-limits' });
    /** 쓰는 동안에도 댄다: 칸을 떠날 때에야 대면 그때 「저장」이 잠깐 꺼져 누른 것이 사라진다. 잘못은 칸을 마칠 때 말한다 */
    const apply = (done: boolean): void => {
      const { v, note } = el.value.trim() ? readNumber(el.value, name) : { v: 0, note: '' };
      const bad = v === undefined ? note! : v < 0 ? '0 이상으로 넣어 주세요' : '';
      if (done || !bad) {
        told.textContent = bad || (note ?? '');
        bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      }
      const next = v ? v * scale : undefined;
      if (bad || next === limits[key]) return;
      if (next === undefined) delete limits[key];
      else limits[key] = next;
      if (!keepLimits(limits)) told.textContent = '한계를 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
      redo({ ...limits });
    };
    el.addEventListener('input', () => apply(false));
    el.addEventListener('change', () => apply(true));
    // Enter는 창의 저장이 아니라 이 칸을 마치는 것이다
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      apply(true);
    });
    return h('label', { class: 'field' }, h('span', {}, LIMIT_NAMES[key]), h('span', { class: 'limit' }, el, data(name)));
  });
  return h('details', { class: 'groups', ...(Object.keys(limits).length ? { open: '' } : {}) }, h('summary', {}, '한계와 견주기'), h('p', { class: 'hint', id: 'stair-limits' }, '넣은 값을 벗어난 데를 칸마다 적습니다. 어떤 값이 법에 맞는지는 앱이 정하지 않습니다. 값은 이 브라우저에만 저장합니다.'), ...rows, told);
}

/** 창을 연다 */
export function saveStairs(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '계단 상세도 저장',
    table: '계단 상세도',
    which: 'stairs',
    tail: TAIL,
    hint: '계단과 경사로마다 층마다의 평면과 오르는 길을 편 단면을 그리고, 단의 수와 높이와 너비, 참, 난간, 가장 낮은 머리 위 높이를 형상에서 재어 적습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 계단 상세도를 저장할 수 있습니다.',
    busy: '계단의 단과 그 위에 있는 것을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '계단 상세도 CSV를 저장했습니다.', dxf: '계단 상세도 DXF를 저장했습니다.', pdf: '계단 상세도 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const found = await counted.stairs(stopped);
      const made = stairsMade(found, unit, host);
      return 'why' in made ? made : { ...made, panel: (redo) => limitPanel(unit, (limits) => redo(stairsMade(found, unit, host, limits) as BoardMade)) };
    },
  });
}
