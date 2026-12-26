/**
 * 「방마다의 열손실 저장(PDF·DXF·CSV)」의 창(107차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 lossjobs.ts, 표와 그림은 losssheet.ts, 넣은 값은 lossbook.ts.
 * 온도와 환기 횟수와 여유율을 이 창에서 넣고, 방마다 다른 온도와 횟수는 방을 골라 붙인다. 켜와 열관류율과 ψ와 난방하지 않는 방의 이름은 열관류율 표(thermdlg.ts)의 것이다. 값만 바뀌면 다시 재지 않는다
 */
import type { ModelIndexData } from '../contracts';
import { groupPanel } from './areadlg';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { AIR_HEAT, keepLoss, leastOf, type LossSet, readLoss, roomValue } from './lossbook';
import { type LossFound, roomValues } from './lossjobs';
import { LOSS_PEN, LossBoard, wattText } from './losssheet';
import { uiText } from './screen';
import { Sheet } from './sheet';

const MUTE = '해석 기능이 멈춰 방과 재료를 묻지 못했습니다. 열손실을 셈할 수 없습니다.';
const EMPTY = '방(IfcSpace)이 없어 방마다의 열손실을 셈할 수 없습니다.';
const COOL = '모든 방이 난방하지 않는 방입니다. 「열관류율 표 저장」에서 난방하지 않는 방의 이름을 고쳐 주세요.';

/** 잰 뒤에 할 말들 */
export function lossText({ found, counts, ready }: LossBoard): string[] {
  const { set } = found;
  const n = fmtCount;
  return [
    ...(ready ? [] : ['방의 온도와 바깥의 온도를 넣으면 W로 셈합니다.']),
    ...(ready && found.rows.some((r) => r.change === undefined) ? ['환기 횟수를 넣지 않은 방이 있습니다. 그 방의 환기는 셈하지 않았습니다.'] : []),
    ...(set.earth === undefined && found.rows.some((r) => r.lines.some((l) => l.to === 'ground')) ? ['땅의 온도를 넣지 않아 땅에 닿는 면은 셈하지 않았습니다.'] : []),
    ...(found.rows.some((r) => r.lines.some((l) => l.u === undefined && l.dt !== 0 && !['open', 'blank'].includes(l.to))) ? ['열관류율을 모르는 면이 있습니다. 「열관류율 표 저장」에서 재료의 열전도율이나 부위의 열관류율을 넣어 주세요.'] : []),
    ...(ready && counts.unsure ? [`모르는 면이 있어 합이 확실하지 않은 방이 ${n(counts.unsure)}개 있습니다. 까닭을 비고에 적었습니다.`] : []),
    ...(counts.cools ? [`난방하지 않는 방 ${n(counts.cools)}개는 합에 넣지 않았습니다.`] : []),
  ];
}
type Loss = BoardMade & { board: LossBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function lossMade(found: LossFound | null, unit: ModelIndexData['lengthUnit']): Loss | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.parts.rooms.length) return { why: EMPTY };
  if (!found.rows.length) return { why: COOL };
  const board = new LossBoard(found, unit);
  const feet = Sheet.feet(unit.toMetre);
  const { all } = board;
  return {
    board,
    pen: LOSS_PEN,
    count: board.ready ? (all.least || all.vague ? `방 ${fmtCount(board.counts.rooms)}개의 열손실은 모두 ${wattText(all.total)} W이고, 모르는 면이 있습니다.` : `방 ${fmtCount(board.counts.rooms)}개의 열손실은 모두 ${wattText(all.total)} W입니다.`) : `방 ${fmtCount(board.counts.rooms)}개의 면을 쟀습니다.`,
    notes: lossText(board),
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const lossBound = async (counted: Counted, unit: ModelIndexData['lengthUnit'], stopped: () => boolean): Promise<Loss | { why: string }> => lossMade(await counted.losses(stopped), unit);

const FIELDS: readonly (readonly [key: keyof LossSet, label: string, unit: string])[] = [['inside', '방의 온도', '°C'], ['outside', '바깥의 온도', '°C'], ['earth', '땅의 온도', '°C'], ['change', '환기 횟수', '1/h'], ['air', '공기의 열용량', 'Wh/(m³·K)'], ['spare', '여유율', '%']];
const notNumber = (text: string): string => (roomValue(text) === undefined ? '수로 넣어 주세요' : '');
const TEMP_WORDS = { title: '온도가 다른 방', hint: '방을 골라 온도를 붙입니다. 붙이지 않은 방은 위에 넣은 방의 온도입니다. 난방하지 않는 방에는 그 방의 온도를 붙이세요. 값은 이 브라우저에만 저장합니다.', name: '붙일 온도(°C)', eg: '예: 24', list: 'room-temps', bad: notNumber };
const CHANGE_WORDS = { title: '환기 횟수가 다른 방', hint: '방을 골라 환기 횟수를 붙입니다. 붙이지 않은 방은 위에 넣은 횟수입니다. 값은 이 브라우저에만 저장합니다.', name: '붙일 환기 횟수(1/h)', eg: '예: 1.5', list: 'room-airs', bad: (text: string): string => notNumber(text) || (roomValue(text)! < 0 ? '0 이상으로 넣어 주세요' : '') };

class LossDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  constructor(private readonly set: LossSet, private readonly solve: (set: LossSet) => void, panels: readonly HTMLElement[]) {
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '온도와 환기'), h('p', { class: 'hint' }, '앱은 지역의 기온이나 규격의 값을 적지 않습니다. 쓰는 규격에서 찾아 넣으세요. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'), h('div', { class: 'mold-list' }, ...FIELDS.map((f) => this.field(...f)))),
      ...panels,
      h('p', { class: 'hint' }, '재료의 열전도율, 표면 열저항, 창과 문의 열관류율, 창 둘레의 ψ, 난방하지 않는 방의 이름, 땅의 높이는 「열관류율 표 저장」에 넣은 것을 씁니다.'),
      this.told,
    );
  }
  /** 수를 넣는 칸 하나. 비우면 넣지 않은 것이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private field(key: keyof LossSet, label: string, unit: string): HTMLElement {
    const { set } = this;
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: set[key] === undefined ? '' : String(set[key]), placeholder: key === 'air' ? String(AIR_HEAT) : '' });
    el.addEventListener('change', () => {
      const none = !el.value.trim();
      const { v, note } = none ? { v: undefined, note: '' } : readNumber(el.value.replace(/^\s*[−–]/, '-'), '');
      const bad = none ? '' : v === undefined ? note! : v < leastOf(key) ? (leastOf(key) ? '이보다 낮은 온도는 없습니다' : '0 이상으로 넣어 주세요') : '';
      this.told.textContent = uiText(bad || (note ?? ''));
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad || v === set[key]) return;
      if (v === undefined) delete set[key];
      else set[key] = v;
      if (!keepLoss(set)) this.told.textContent = uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
      this.solve({ ...set });
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data(unit)));
  }
}

/** 창을 연다 */
export function saveLosses(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '방마다의 열손실 저장',
    table: '열손실 표',
    which: 'losses',
    tail: 'heat-loss',
    hint: '방(IfcSpace)을 둘러싼 벽, 창, 문, 바닥, 천장이 저마다 바깥, 땅, 옆방 가운데 무엇에 닿는지 안쪽 치수로 재고, 넣은 온도와 환기 횟수로 방마다의 열손실을 셈합니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 방마다의 열손실을 저장할 수 있습니다.',
    busy: '방을 둘러싼 면과 그 너머를 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '열손실 표 CSV를 저장했습니다.', dxf: '열손실 표 DXF를 저장했습니다.', pdf: '열손실 표 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const found = await counted.losses(stopped);
      const made = lossMade(found, unit);
      if ('why' in made) return made;
      const { temps, changes } = await roomValues(host, found!.parts);
      let turn = 0;
      return {
        ...made,
        panel: (redo) => {
          const again = async (set?: LossSet): Promise<void> => {
            const mine = ++turn;
            if (set) counted.lossSet = set;
            const next = await counted.losses(() => stopped() || mine !== turn, { temps: temps.of, changes: changes.of });
            if (!next || mine !== turn || stopped()) return;
            const fresh = lossMade(next, unit);
            if (!('why' in fresh)) redo(fresh);
          };
          const metre = { symbol: 'm²', toSI: 1 };
          return new LossDesk({ ...(counted.lossSet ?? readLoss()) }, (set) => void again(set), [groupPanel(temps, metre, () => void again(), TEMP_WORDS), groupPanel(changes, metre, () => void again(), CHANGE_WORDS)]).el;
        },
      };
    },
  });
}
