/**
 * 「물매와 고이는 자리(PDF·DXF·CSV·XLSX)」의 창(114차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모아 재는 것은 rainjobs.ts, 표와 그림은 rainsheet.ts, 넣은 값은 rainbook.ts.
 * 덜 기울었다고 알릴 물매, 메운 것으로 볼 틈, 비의 세기, 함께 볼 방의 이름을 이 창에서 넣는다. 틈과 방이 바뀔 때만 다시 잰다. 물이 가는 데와 고이는 물을 모형에 칠해 볼 수 있다
 */
import { triangulateRegion } from '../ifc/geom/mesh';
import type { ModelIndexData, Rgba } from '../contracts';
import { patchesOf } from './areagauge';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { loopsIn, type Segs } from './planarea';
import { keepRain, RAIN_MOST, type RainSet, readRain } from './rainbook';
import { steep } from './raingauge';
import type { RainsFound } from './rainjobs';
import { RainBoard } from './rainsheet';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { paintFaces } from './thermdlg';

const MUTE = '해석 기능이 멈춰 바닥판과 지붕을 묻지 못했습니다. 물매를 잴 수 없습니다.';
const EMPTY = '위가 트인 지붕이나 바깥 바닥을 찾지 못했습니다. 건물 안의 바닥(주차장)은 방의 이름을 넣으면 봅니다.';
const COLORS: Readonly<Record<'flow' | 'low' | 'pond' | 'level' | 'water', Rgba>> = { flow: [0.45, 0.72, 0.42, 1], low: [0.95, 0.55, 0.15, 1], pond: [0.62, 0.55, 0.85, 1], level: [0.6, 0.6, 0.63, 1], water: [0.13, 0.4, 0.8, 1] };

/** 잰 뒤에 할 말들 */
export function rainText(board: RainBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  return [
    ...(c.ponds ? [`물이 고이는 자리가 ${n(c.ponds)}곳이고, 가장 깊은 데는 ${board.long(c.deepest)}입니다.`] : ['물이 고이는 자리는 없습니다.']),
    ...(c.drains ? [] : ['지붕에 놓인 드레인을 찾지 못했습니다. 물은 가장자리로 흐르거나 고이는 것으로 셈했습니다.']),
    ...(c.low > 0.01 ? [`넣은 물매보다 덜 기운 면이 ${fmtNum(Number(c.low.toFixed(1)))} m²입니다.`] : []),
    ...(c.level > 0.01 ? [`평평하게 그려 물이 어디로 가는지 알 수 없는 데가 ${fmtNum(Number(c.level.toFixed(1)))} m²입니다.`] : []),
    ...(c.tilts ? [`적힌 물매(PitchAngle)와 그린 윗면이 다른 판이 ${n(c.tilts)}장 있습니다. 표에 적었습니다.`] : []),
    ...(found.stray ? [`지붕에 놓이지 않은 드레인 ${n(found.stray)}개는 넣지 않았습니다.`] : []),
    ...(found.odd ? [`형상을 셈하지 못한 지붕이 ${n(found.odd)}개 있습니다.`] : []),
  ];
}
type Rains = BoardMade & { board: RainBoard };
/** 잰 것에서 표를. 만들 것이 없으면 그 까닭 */
export function rainsMade(found: RainsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Rains | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.roofs.length) return { why: EMPTY };
  const unit = index.lengthUnit;
  const board = new RainBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `지붕과 바깥 바닥 ${fmtCount(board.counts.roofs)}곳, 드레인 ${fmtCount(board.counts.drains)}개를 쟀습니다.`,
    notes: rainText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const rainBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Rains | { why: string }> => rainsMade(await counted.rains(stopped), index);

/** 물이 가는 데와 고이는 물을 장면에 얹을 면들 */
export function rainFaces({ found }: RainBoard): Parameters<typeof paintFaces>[0] {
  const { least } = found.set;
  return found.roofs.flatMap((r) => {
    const [ox, oy] = r.origin;
    const solid = (segs: Segs, z: (x: number, y: number) => number): number[] => patchesOf(loopsIn(segs)).flatMap(({ loops }) => {
      const rings = loops.map((l) => Array.from({ length: l.length / 2 }, (_, i): [number, number] => [l[i * 2]!, l[i * 2 + 1]!]));
      const pts = rings.flat();
      return triangulateRegion({ outer: rings[0]!, holes: rings.slice(1) }).flatMap((i) => ((p) => [p[0] + ox, p[1] + oy, z(p[0], p[1])])(pts[i]!));
    });
    const by = new Map<Rgba, number[]>();
    for (const p of r.found.pieces) {
      const { plane } = r.found.faces[p.face]!;
      const color = COLORS[p.to === 'level' ? 'level' : least !== undefined && steep(plane) * 100 < least - 5e-3 ? 'low' : p.pond === undefined ? 'flow' : 'pond'];
      const own = by.get(color) ?? by.set(color, []).get(color)!;
      for (const v of solid(p.segs, (x, y) => plane[0] * x + plane[1] * y + plane[2])) own.push(v);
    }
    const water = r.found.ponds.flatMap((p, i) => (p.level === undefined ? [] : solid(r.pools[i]!.rim, () => p.level!)));
    const { id } = [...r.parts.values()][0]!;
    return [...by, ...(water.length ? [[COLORS.water, water] as const] : [])].map(([color, P]) => ({ P, part: 'roof' as const, id, color }));
  });
}

/** 값을 넣는 칸들. 고칠 때마다 다시 셈한다 */
class RainDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  constructor(private readonly set: RainSet, private readonly unit: ModelIndexData['lengthUnit'], private readonly solve: (set: RainSet) => void, paint?: () => void) {
    const show = h('button', { type: 'button', class: 'mini' }, '물이 가는 데를 모형에 칠해 보기');
    show.addEventListener('click', () => paint?.());
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '물매와 비'), h('p', { class: 'hint' }, '모두 비워 두어도 됩니다. 앱은 기준의 물매나 지역의 비의 세기를 적지 않습니다. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'), h('div', { class: 'mold-list' },
        this.field('least', '덜 기울었다고 알릴 물매', '%', 1),
        this.field('gap', '메운 것으로 볼 틈의 폭', unit.name, k),
        this.field('fall', '비의 세기', 'mm/h', 1),
        this.names())),
      this.told,
      ...(paint ? [h('p', { class: 'hint' }, show, ' ', '초록은 드레인이나 가장자리로 흐르는 데, 보라는 고이는 데로 흐르는 데, 파랑은 고인 물, 주황은 덜 기운 데, 회색은 평평해서 알 수 없는 데입니다.')] : []),
    );
  }
  private keep(): void {
    this.told.textContent = keepRain(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.solve({ ...this.set });
  }
  /** Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private entered(el: HTMLInputElement): void {
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
  }
  /** 0보다 큰 수 칸. k는 칸의 단위에서 넣는 값으로. 비우면 넣지 않은 것이다 */
  private field(key: keyof typeof RAIN_MOST, label: string, unit: string, k: number): HTMLElement {
    const { set } = this;
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: set[key] === undefined ? '' : String(Number((set[key]! / k).toFixed(4))) });
    el.addEventListener('change', () => {
      const none = !el.value.trim();
      const { v, note } = none ? { v: undefined, note: '' } : readNumber(el.value, key === 'gap' ? this.unit.name : '');
      const m = v === undefined ? undefined : v * k;
      const most = fmtNum(Number((RAIN_MOST[key] / k).toPrecision(4)));
      const bad = none ? '' : m === undefined ? (note ?? '수로 넣어 주세요') : m > 0 && m <= RAIN_MOST[key] ? '' : `0보다 크고 ${most} ${unit} 안이어야 합니다`;
      this.told.textContent = uiText(bad || (note ?? ''));
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad || m === set[key]) return;
      if (m === undefined) delete set[key];
      else set[key] = m;
      this.keep();
    });
    this.entered(el);
    return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data(unit)));
  }
  private names(): HTMLElement {
    const { set } = this;
    const el = h('input', { type: 'text', autocomplete: 'off', value: set.rooms ?? '', placeholder: '예: 주차장, 램프' });
    el.addEventListener('change', () => {
      const v = el.value.trim();
      if (v === (set.rooms ?? '')) return;
      if (v) set.rooms = v;
      else delete set.rooms;
      this.keep();
    });
    this.entered(el);
    return h('label', { class: 'field' }, h('span', {}, '함께 볼 안쪽 방의 이름'), el);
  }
}

/** 창을 연다 */
export function saveRains(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '물매와 고이는 자리',
    table: '물매와 고이는 자리',
    which: 'rains',
    tail: 'roof-drainage',
    hint: '지붕과 발코니와 테라스의 맨 위에 드러난 면에서 물이 흐르는 쪽과 물매를 재고, 드레인과 가장자리마다 모이는 넓이와 아무 데로도 나가지 못하고 고이는 자리의 깊이와 부피를 냅니다. 숨기거나 격리한 것과 상관없습니다. 어느 기준에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 물매를 잴 수 있습니다.',
    busy: '지붕과 바깥 바닥의 면을 모으고 물이 가는 데를 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '물매와 고이는 자리 CSV를 저장했습니다.', dxf: '물매와 고이는 자리 DXF를 저장했습니다.', pdf: '물매와 고이는 자리 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      let now = await counted.rains(stopped);
      const set = structuredClone(counted.rainSet ?? readRain());
      let turn = 0;
      const panel: BoardMade['panel'] = (redo, close) => new RainDesk(set, index.lengthUnit, (next) => {
        const mine = ++turn;
        counted.rainSet = next;
        void counted.rains(() => stopped() || mine !== turn).then((found) => {
          if (!found || mine !== turn || stopped()) return;
          now = found;
          redo(made());
        });
      }, app.show && app.route && ((): void => {
        const board = now && new RainBoard(now, index.lengthUnit);
        const route = board && paintFaces(rainFaces(board), host, uiText(`지붕과 바깥 바닥 ${fmtCount(board.counts.roofs)}곳`), '물이 가는 데의 색:');
        if (!route || stopped()) return;
        close();
        app.show!([...new Set(now!.roofs.flatMap((r) => [...r.parts.values()].map((p) => p.id)))]);
        app.route!(route);
      })).el;
      // 지붕이 없어도 방의 이름을 넣어 볼 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => ('why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m))(rainsMade(now, index));
      if (!now) return { why: MUTE };
      return { ...made(), panel };
    },
  });
}
