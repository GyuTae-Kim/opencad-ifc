/**
 * 「열관류율 표 저장(PDF·DXF·CSV)」의 창(104차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모아 재는 것은 thermjobs.ts, 표는 thermsheet.ts, 넣은 값을 기억하는 것은 thermbook.ts.
 * 열전도율과 표면 열저항과 ψ와 한계를 이 창에서 넣는다. 값만 바뀌면 다시 재지 않는다. 밖에 닿는 면은 열관류율의 색으로 모형에 칠해 볼 수 있다
 */
import type { Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData, Rgba } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { fileOf } from './plancut';
import { placeRooms } from './roomdlg';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { FILM_WORDS, FILMS, ISO_FILMS, keepTherm, PART_WORDS, PARTS, type Part, plainStuff, readTherm, SEAM_WORDS, SEAMS, stackText, type ThermSet } from './thermbook';
import type { ThermsFound } from './thermjobs';
import { ThermBoard } from './thermsheet';
import type { Route } from './walkdlg';

const MUTE = '해석 기능이 멈춰 재료를 묻지 못했습니다. 열관류율 표를 만들 수 없습니다.';
const EMPTY = '밖에 닿는 벽이나 지붕이나 바닥을 찾지 못했습니다. 벽이 이어져 건물을 두르는 층이 있어야 합니다.';
/** 칠하는 색: 열관류율이 이 값까지면. 끝은 그보다 큰 것 */
const BANDS: readonly (readonly [most: number, color: Rgba])[] = [[0.2, [0.13, 0.4, 0.75, 1]], [0.5, [0.2, 0.65, 0.6, 1]], [1, [0.95, 0.8, 0.25, 1]], [2, [0.95, 0.5, 0.15, 1]], [Infinity, [0.8, 0.15, 0.2, 1]]];
const BLIND: Rgba = [0.55, 0.55, 0.58, 1];
const LIFT = 4e-3;

/** 잰 뒤에 할 말들 */
export function thermText(board: ThermBoard): string[] {
  const { found, sums, lacks, over, differs } = board;
  const n = fmtCount;
  return [
    ...(lacks.length ? [`열전도율을 몰라 열관류율을 내지 못한 재료 ${n(lacks.length)}가지: ${lacks.map((l) => l || uiText('재료 모름')).join(', ')}`] : []),
    ...(found.kinds.some((k) => k.solved.u === undefined && k.solved.gap) ? ['공기층의 열저항을 넣어 주세요.'] : []),
    ...(sums.blind > 0.005 ? [`열관류율을 모르는 면이 ${fmtNum(Number(sums.blind.toFixed(1)))} m² 있습니다.`] : []),
    ...(over.length ? [`넣은 한계를 넘은 부위가 ${n(over.length)}가지 있습니다: ${over.map((k) => stackText(k.name)).join(', ')}`] : []),
    ...(differs.length ? [`켜에서 낸 값이 파일에 적힌 값과 다른 부위가 ${n(differs.length)}가지 있습니다: ${differs.map((k) => stackText(k.name)).join(', ')}`] : []),
    ...(found.split.length ? [`밖에 쓰는 것인지가 속성과 형상에서 다른 부재가 ${n(found.split.length)}개 있습니다.`] : []),
    ...(found.found.lost.length ? [`외곽선을 찾지 못해 넣지 못한 층이 ${n(found.found.lost.length)}개 있습니다.`] : []),
    ...(found.set.film ? [] : ['표면 열저항을 넣지 않아 켜만으로 셈했습니다.']),
  ];
}
type Thermal = BoardMade & { board: ThermBoard };
/** 모은 것에서 표를. 만들 것이 없으면 그 까닭 */
export function thermsMade(found: ThermsFound | null, unit: Pick<ModelIndexData['lengthUnit'], 'toMetre'>): Thermal | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.rows.length) return { why: EMPTY };
  const board = new ThermBoard(found, unit.toMetre);
  const { mean, area } = board.sums;
  return { board, count: `부위 ${fmtCount(board.size)}가지, ${fmtNum(Number(area.toFixed(1)))} m²를 적습니다.${mean === undefined ? '' : ` ${uiText(`평균 열관류율은 ${fmtNum(Number(mean.toFixed(3)))} W/(m²·K)입니다.`)}`}`, notes: thermText(board), place: (type, ask) => placeRooms(board, type, ask) };
}

/** 값을 넣는 칸들. 고칠 때마다 새로 낸다. redo가 그 표를 준다 */
class ThermDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly stuffs = h('div', { class: 'mold-list' });
  private readonly parts = h('div', { class: 'mold-list' });
  private readonly films = h('div', { class: 'mold-list' });
  constructor(private board: ThermBoard, private readonly set: ThermSet, private readonly solve: (set: ThermSet) => Promise<ThermBoard | null>, inches: boolean, paint?: () => void) {
    const [len, by] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
    const cool = h('input', { type: 'text', autocomplete: 'off', value: set.cool ?? '', placeholder: uiText('차고, 창고') });
    this.text(cool, () => {
      const v = cool.value.trim();
      if (v === (set.cool ?? '')) return;
      if (v) set.cool = v;
      else delete set.cool;
      this.keep();
    });
    const iso = h('button', { type: 'button', class: 'mini' }, 'EN ISO 6946의 값 쓰기');
    iso.addEventListener('click', () => ((set.film = { ...set.film, ...ISO_FILMS }), this.keep()));
    const show = h('button', { type: 'button', class: 'mini' }, '밖에 닿는 면을 모형에 칠해 보기');
    show.addEventListener('click', () => paint?.());
    this.el.append(
      h('details', { class: 'groups', ...(board.lacks.length ? { open: '' } : {}) }, h('summary', {}, '재료의 열전도율', ' ', data('W/(m·K)')), h('p', { class: 'hint' }, '파일에 적힌 값이 있으면 흐리게 보이고, 넣은 값이 앞섭니다. 앱은 재료의 이름으로 값을 짐작하지 않습니다. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'), this.stuffs),
      h('details', { class: 'groups' }, h('summary', {}, '표면과 공기층의 열저항', ' ', data('m²·K/W')), h('p', { class: 'hint' }, iso, ' ', '안쪽은 열이 가는 쪽마다 다르고, 공기층과 땅과 난방하지 않는 방 쪽의 값은 따로 넣습니다. 넣지 않은 쪽은 0으로 셈합니다.'), this.films),
      h('details', { class: 'groups' }, h('summary', {}, '부위에 바로 넣는 열관류율', ' ', data('W/(m²·K)')), h('p', { class: 'hint' }, '창과 문처럼 켜가 없는 것에 넣습니다. 켜가 있는 부위에 넣으면 켜에서 낸 값보다 앞섭니다.'), this.parts),
      h('details', { class: 'groups' }, h('summary', {}, '열이 새는 이음', ' ', data('ψ W/(m·K)')), h('div', { class: 'mold-list' }, ...SEAMS.map((s) => this.field(h('span', {}, SEAM_WORDS[s]), () => this.set.psi?.[s], (v) => this.put('psi', s, v), { least: -Infinity })))),
      h('details', { class: 'groups' }, h('summary', {}, '견줄 한계', ' ', data('W/(m²·K)')), h('p', { class: 'hint' }, '넣은 값보다 큰 부위를 표시합니다. 밖의 공기에 닿는 것만 견줍니다. 법의 값은 나라와 해마다 달라 앱이 적지 않습니다.'), h('div', { class: 'mold-list' }, ...PARTS.map((p) => this.field(h('span', {}, PART_WORDS[p]), () => this.set.limit?.[p], (v) => this.put('limit', p, v), {})))),
      h('details', { class: 'groups' }, h('summary', {}, '난방하지 않는 방과 땅'), h('label', { class: 'field' }, h('span', {}, '난방하지 않는 방의 이름에 든 말'), cool), this.field(h('span', {}, '땅의 높이'), () => this.set.ground, (v) => (v === undefined ? delete this.set.ground : (this.set.ground = v)), { unit: len, per: by, blank: '0', least: -Infinity })),
      this.told,
      ...(paint ? [h('p', { class: 'hint' }, show, ' ', '파랑은 0.2까지, 청록은 0.5까지, 노랑은 1까지, 주황은 2까지, 빨강은 그보다 큰 열관류율이고 회색은 모르는 것입니다.')] : []),
    );
    this.draw();
  }
  private keep(): void {
    if (!keepTherm(this.set)) this.told.textContent = '값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.';
    void this.solve({ ...this.set }).then((b) => b && ((this.board = b), this.draw()));
  }
  private put(of: 'lambda' | 'given' | 'film' | 'psi' | 'limit', key: string, v: number | undefined): void {
    const own: Record<string, number> = { ...this.set[of] };
    if (v === undefined) delete own[key];
    else own[key] = v;
    if (Object.keys(own).length) (this.set as Record<string, unknown>)[of] = own;
    else delete this.set[of];
  }
  /** 글 칸: Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(el: HTMLInputElement, done: () => void): void {
    el.addEventListener('change', done);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
  }
  /** 수를 넣는 칸 하나. 비우면 넣지 않은 것이다 */
  private field(label: HTMLElement, get: () => number | undefined, put: (v: number | undefined) => void, { blank = '', least = 1e-9, unit = '', per = 1 }: { blank?: string; least?: number; unit?: string; per?: number }): HTMLElement {
    const was = get();
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: was === undefined ? '' : String(Number((was / per).toPrecision(9))), placeholder: blank });
    this.text(el, () => {
      const none = !el.value.trim();
      const { v, note } = none ? { v: undefined, note: '' } : readNumber(el.value, unit);
      const bad = none ? '' : v === undefined ? note! : v < least ? '0보다 큰 값으로 넣어 주세요' : '';
      this.told.textContent = bad || (note ?? '');
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      const next = v === undefined ? undefined : v * per;
      if (bad || next === get()) return;
      put(next);
      this.keep();
    });
    return h('label', { class: 'field' }, label, unit ? h('span', { class: 'limit' }, el, data(unit)) : el);
  }
  /** 부위와 재료가 달라질 때마다 다시 놓는 칸들. 적고 있던 칸은 그대로 둔다 */
  private draw(): void {
    const { found } = this.board;
    const focus = document.activeElement;
    const fill = (box: HTMLElement, key: string, make: () => HTMLElement[]): void => {
      if (box.dataset.of === key || (box.contains(focus) && box.childElementCount && box.dataset.of !== undefined && key.split('|')[0] === box.dataset.of.split('|')[0])) return;
      box.dataset.of = key;
      box.replaceChildren(...make());
    };
    const stuffs = [...new Set(found.kinds.flatMap((k) => (k.layers ?? []).flatMap((l) => (l.air || l.bare || !(l.thick > 0) ? [] : [plainStuff(l.name)]))))].sort((a, b) => Number(found.parts.known.has(a)) - Number(found.parts.known.has(b)) || (a < b ? -1 : 1));
    fill(this.stuffs, stuffs.join('\n'), () => stuffs.map((s) => this.field(h('span', {}, data(s)), () => this.set.lambda?.[s], (v) => this.put('lambda', s, v), { blank: ((k) => (k === undefined ? '' : fmtNum(k)))(found.parts.known.get(s)) })));
    fill(this.films, JSON.stringify(this.set.film ?? {}), () => [...FILMS.map((f) => this.field(h('span', {}, FILM_WORDS[f]), () => this.set.film?.[f], (v) => this.put('film', f, v), { least: 0 })), this.field(h('span', {}, '공기층'), () => this.set.gap, (v) => (v === undefined ? delete this.set.gap : (this.set.gap = v)), { least: 0 })]);
    const own = new Map(found.kinds.map((k) => [k.key, k]));
    fill(this.parts, [...own.keys()].join('\n'), () => [...own.values()].sort((a, b) => Number(!!a.layers) - Number(!!b.layers) || PARTS.indexOf(a.part) - PARTS.indexOf(b.part)).map((k) => this.field(h('span', {}, data(stackText(k.name)), ' ', h('span', { class: 'sub' }, PART_WORDS[k.part])), () => this.set.given?.[k.key], (v) => this.put('given', k.key, v), { blank: ((v) => (v === undefined ? '' : fmtNum(Number(v.toFixed(3)))))(k.solved.made ?? (k.told.length === 1 ? k.told[0] : undefined)) })));
  }
}

/** 밖에 닿는 면들을 장면에 얹을 그물로 */
export function painted(found: ThermsFound, host: CutHost): Route | null {
  return paintFaces(found.rows.map(({ kind, P }) => ({ P, part: kind.part, id: kind.ids[0]!, color: ((u) => (u === undefined ? BLIND : BANDS.find(([most]) => u <= most)![1]))(kind.solved.u) })), host, uiText(`부위 ${fmtCount(found.kinds.length)}가지`), '열관류율의 색:');
}
/** 면들을 저마다의 색으로(113차부터 결로 보기도 쓴다). say는 알림의 앞말 */
export function paintFaces(rows: readonly { P: readonly number[]; part: Part; id: ExpressId; color: Rgba }[], host: CutHost, label: string, say: string): Route | null {
  const faces: Mesh3d[] = [];
  const seg: number[] = [];
  const first = rows.find((r) => r.P.length);
  if (!first) return null;
  const origin = [0, 1, 2].map((k) => Math.round(first.P[k]!)) as [number, number, number];
  for (const { P, part, id, color } of rows) {
    if (!P.length) continue;
    const positions = new Float32Array(P.length);
    for (let o = 0; o < P.length; o += 9) {
      const [ux, uy, uz, vx, vy, vz] = [P[o + 3]! - P[o]!, P[o + 4]! - P[o + 1]!, P[o + 5]! - P[o + 2]!, P[o + 6]! - P[o]!, P[o + 7]! - P[o + 1]!, P[o + 8]! - P[o + 2]!];
      // 지붕은 위로, 바닥은 아래로, 벽면은 바깥으로 띄운다
      const N = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const s = part === 'roof' ? Math.sign(N[2]!) || 1 : part === 'floor' ? 0 - (Math.sign(N[2]!) || 1) : 1;
      const l = (Math.hypot(...N) || 1) * s;
      for (let i = 0; i < 9; i++) positions[o + i] = P[o + i]! + (N[i % 3]! / l) * LIFT - origin[i % 3]!;
    }
    seg.push(...positions.subarray(0, 6));
    const name = host.builder.products.get(id)?.meshes[0];
    faces.push({ id: name && !fileOf(id) ? `${name.split('/')[0]!}/${900_001 + faces.length}` : `thermal ${faces.length}`, color, origin, positions, triangleEdges: false });
  }
  return { label, words: [say, '칠 지우기'], line: { id: 'way', positions: Float32Array.from(seg), origin, color: [0, 0, 0, 0], fit: false }, faces };
}

/** 도면 묶음에 넣을 표 */
export const thermBound = async (counted: Counted, unit: ModelIndexData['lengthUnit'], stopped: () => boolean): Promise<Thermal | { why: string }> => thermsMade(await counted.therms(stopped), unit);

/** 창을 연다 */
export function saveTherm(app: BoardApp): void {
  boardDialog(app, {
    title: '열관류율 표 저장',
    table: '열관류율 표',
    which: 'therm',
    tail: 'u-values',
    hint: '밖의 공기와 땅에 닿는 벽, 지붕, 바닥, 창, 문의 넓이를 층과 방위마다 형상에서 재고, 켜의 두께와 열전도율로 열관류율을 냅니다. 켜가 끊겨 열이 새는 이음의 길이도 적습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 열관류율 표를 저장할 수 있습니다.',
    busy: '밖에 닿는 면과 그 뒤의 켜를 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '열관류율 표 CSV를 저장했습니다.', dxf: '열관류율 표 DXF를 저장했습니다.', pdf: '열관류율 표 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      let found = await counted.therms(stopped);
      const unit = app.index.lengthUnit;
      const made = thermsMade(found, unit);
      if ('why' in made) return made;
      let turn = 0;
      return {
        ...made,
        panel: (redo, close) => new ThermDesk(made.board, { ...(counted.thermSet ?? readTherm()) }, async (set) => {
          const mine = ++turn;
          counted.thermSet = set;
          const next = await counted.therms(() => stopped() || mine !== turn);
          if (!next || mine !== turn || stopped()) return null;
          const fresh = thermsMade(next, unit);
          if ('why' in fresh) return null;
          found = next;
          redo(fresh);
          return fresh.board;
        }, Sheet.feet(unit.toMetre), app.show && app.route && ((): void => {
          const route = painted(found!, host);
          if (!route || stopped()) return;
          close();
          app.show!([...new Set(found!.kinds.flatMap((k) => k.ids))]);
          app.route!(route);
        })).el,
      };
    },
  });
}
