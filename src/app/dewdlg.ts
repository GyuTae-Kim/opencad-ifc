/**
 * 「결로 보기(PDF·DXF·CSV·XLSX)」의 창(113차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모아 셈하는 것은 dewjobs.ts, 표와 그림은 dewsheet.ts, 넣은 값을 기억하는 것은 dewbook.ts.
 * 온도와 습도, 재료마다의 값을 이 창에서 넣는다. 열전도율과 표면 열저항과 공기층의 열저항은 열관류율 표의 것과 하나다. 값만 바뀌면 다시 재지 않는다. 맺히는 데를 색으로 모형에 칠해 볼 수 있다
 */
import type { ModelIndexData, Rgba } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { AIR_UNITS, AIR_WORDS, airsIn, AIRS, airText, type DewSet, keepDew, readDew } from './dewbook';
import type { DewPart, DewsFound, Lack } from './dewjobs';
import { type PaneKind, paneKey } from './dewpanes';
import { type Damp, dampIn, DewBoard, LACK_WORDS, neverOnly } from './dewsheet';
import { data, h } from './dom';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { uiText } from './screen';
import { Sheet } from './sheet';
import { FILM_WORDS, ISO_FILMS, keepTherm, PART_WORDS, plainStuff, readTherm, stackText, type ThermSet } from './thermbook';
import { paintFaces } from './thermdlg';

const MUTE = '해석 기능이 멈춰 재료를 묻지 못했습니다. 결로를 셈할 수 없습니다.';
const EMPTY = '밖의 공기에 닿는 벽이나 지붕이나 바닥을 찾지 못했습니다. 벽이 이어져 건물을 두르는 층이 있어야 합니다.';
/** 칠하는 색(평면의 무늬와 같은 갈래) */
const COLORS: Readonly<Record<Damp, Rgba>> = { both: [0.8, 0.15, 0.2, 1], skin: [0.95, 0.5, 0.15, 1], inner: [0.13, 0.4, 0.75, 1], dry: [0.45, 0.72, 0.42, 1], blind: [0.55, 0.55, 0.58, 1] };

/** 잰 뒤에 할 말들: 무엇을 넣어야 하는지 */
export function dewText(board: DewBoard): string[] {
  const names = (why: Lack): string[] => [...new Set(board.parts.flatMap((p) => p.lacks.flatMap((l) => (l.why === why ? l.names : []))))];
  const has = (why: Lack): boolean => board.parts.some((p) => p.lacks.some((l) => l.why === why));
  const list = (text: string, why: Lack): string[] => ((l) => (l.length ? [`${uiText(text)} ${l.map((n) => n || uiText('재료 모름')).join(', ')}`] : []))(names(why));
  const never = board.parts.filter(neverOnly);
  const inner = board.parts.filter((p) => p.solved?.year && p.solved.innerWet.length);
  const kept = inner.filter((p) => p.solved!.year!.left);
  return [
    ...(kept.length ? [`${uiText('켜 사이에 맺힌 물이 한 해가 지나도 다 마르지 않아 해마다 쌓이는 부위:')} ${kept.map((p) => stackText(p.name)).join(', ')}`] : inner.length ? ['켜 사이에 맺힌 물은 한 해 안에 모두 마릅니다.'] : []),
    ...((wet) => (wet.length ? [`${uiText('안쪽 표면에 맺히는 창과 문과 유리벽:')} ${wet.join(', ')}`] : []))([...new Set(board.panes.flatMap((p) => (p.face?.wet.length ? [stackText(p.mark)] : [])))]),
    ...(has('air') ? ['안과 밖의 온도와 상대습도를 넣어 주세요.'] : []),
    ...(has('film') ? ['표면 열저항을 넣어 주세요. 넣지 않으면 안쪽 표면의 온도를 알 수 없습니다.'] : []),
    ...list('열전도율을 넣어야 하는 재료:', 'lambda'), ...list('습기 저항을 넣어야 하는 재료:', 'damp'), ...list('두께가 없어 sd를 넣어야 하는 켜:', 'thin'), ...list('파일에 습기 저항이 둘 적혀 있어 하나를 골라 넣어야 하는 재료:', 'both'),
    ...(has('gap') ? ['공기층의 열저항과 sd를 넣어 주세요.'] : []),
    ...never.map((p) => `${stackText(p.name)}: ${p.lacks.map((l) => uiText(LACK_WORDS[l.why])).join(' · ')}`),
  ];
}
type Dews = BoardMade & { board: DewBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function dewsMade(found: DewsFound | null, unit: ModelIndexData['lengthUnit']): Dews | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.parts.length) return { why: EMPTY };
  const board = new DewBoard(found, unit);
  const { counts: c } = board;
  const [all, wet] = [board.parts.length, c.both + c.skin + c.inner];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN,
    count: c.blind === all ? `부위 ${fmtCount(all)}가지를 찾았습니다. 아직 셈하지 못했습니다.` : `부위 ${fmtCount(all)}가지 가운데 ${fmtCount(wet)}가지에 맺힙니다.${c.blind ? ` ${uiText(`셈하지 못한 부위가 ${fmtCount(c.blind)}가지 있습니다.`)}` : ''}`,
    notes: dewText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const dewBound = async (counted: Counted, unit: ModelIndexData['lengthUnit'], stopped: () => boolean): Promise<Dews | { why: string }> => dewsMade(await counted.dews(stopped), unit);

/** 이름마다의 값 하나를 고친다. 비면 지운다 */
function put(at: { [k: string]: Record<string, number> | undefined }, of: string, name: string, v: number | undefined): void {
  const own = { ...at[of] };
  if (v === undefined) delete own[name];
  else own[name] = v;
  if (Object.keys(own).length) at[of] = own;
  else delete at[of];
}
/** 값을 넣는 칸들. 고칠 때마다 다시 셈한다. outer면 밖의 온도와 습도만 묻는다(방의 것은 따로 넣는다 — roomdewdlg.ts) */
export class DewDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly stuffs = h('div', { class: 'mold-list' });
  private readonly films = h('div', { class: 'mold-list' });
  constructor(private readonly parts: readonly Pick<DewPart, 'layers'>[], private readonly file: Pick<DewsFound['therms']['parts'], 'damp' | 'known'>, private readonly set: DewSet, private readonly therm: ThermSet, private readonly solve: () => void, paint?: () => void, outer = false, lights: readonly PaneKind[] = []) {
    const iso = h('button', { type: 'button', class: 'mini' }, 'EN ISO 6946의 값 쓰기');
    iso.addEventListener('click', () => ((therm.film = { ...therm.film, ...ISO_FILMS }), this.drawFilms(), this.keep()));
    const show = h('button', { type: 'button', class: 'mini' }, '맺히는 데를 모형에 칠해 보기');
    show.addEventListener('click', () => paint?.());
    const airs = AIRS.filter((k) => !outer || k.startsWith('out')).map((k) => this.text(h('span', {}, AIR_WORDS[k]), airText(set[k]), AIR_UNITS[k], (v) => {
      if (!v) return void delete set[k];
      const got = airsIn(k, v);
      if (!Array.isArray(got)) return got.why === 'number' ? '수로 넣어 주세요' : got.why === 'range' ? (k.endsWith('H') ? '습도는 0에서 100까지입니다' : '온도는 −60에서 60까지입니다') : `수 하나나 열두 수를 넣어 주세요(지금 ${fmtCount(got.count)}개)`;
      set[k] = got;
      return undefined;
    }));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, outer ? '밖의 온도와 습도' : '안과 밖의 온도와 습도'), h('p', { class: 'hint' }, '수 하나를 넣으면 그 한 때를, 1월부터의 열두 수를 빈칸으로 나눠 넣으면 달마다 셈합니다. 표 계산에서 한 줄을 붙여 넣어도 됩니다. 앱은 지역의 기후를 적지 않습니다.'), ...airs),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '재료의 값'), h('p', { class: 'hint' }, 'μ는 공기의 몇 배로 습기를 막는지이고, 방습지처럼 얇은 것은 켜 하나의 sd(m)를 넣습니다. 둘 다 넣으면 sd가 앞섭니다. 파일에 적힌 값은 흐리게 보입니다. 앱은 재료의 이름으로 값을 짐작하지 않습니다.'), this.stuffs),
      h('details', { class: 'groups', ...(therm.film ? {} : { open: '' }) }, h('summary', {}, '표면과 공기층'), h('p', { class: 'hint' }, iso, ' ', '열전도율과 열저항은 「열관류율 표 저장」의 것과 하나입니다. 공기층은 바람이 지나지 않을 때의 값입니다.'), this.films),
      ...(lights.length ? [this.panes(lights)] : []),
      this.told,
      ...(paint ? [h('p', { class: 'hint' }, show, ' ', '빨강은 안쪽 표면과 켜 사이, 주황은 안쪽 표면, 파랑은 켜 사이에 맺히는 데이고, 초록은 맺히지 않는 데, 회색은 셈하지 못한 데입니다.')] : []),
    );
    this.drawStuffs();
    this.drawFilms();
  }
  private keep(): void {
    if (!keepDew(this.set) || !keepTherm(this.therm)) this.told.textContent = uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.solve();
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(label: HTMLElement, value: string, unit: string, put: (v: string) => string | undefined | void, blank = ''): HTMLElement {
    const el = h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', value, placeholder: blank });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.trim();
      if (v === was) return;
      const bad = put(v) ?? '';
      this.told.textContent = uiText(bad);
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return;
      was = v;
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, label, unit ? h('span', { class: 'limit' }, el, data(unit)) : el);
  }
  /** 0보다 큰 수 칸 */
  private real(label: HTMLElement, value: number | undefined, unit: string, put: (v: number | undefined) => void, blank = '', least = 1e-9): HTMLElement {
    return this.text(label, value === undefined ? '' : String(value), unit, (text) => {
      const { v, note } = text ? readNumber(text, '') : { v: undefined, note: '' };
      if (text && v === undefined) return note ?? '수로 넣어 주세요';
      if (v !== undefined && v < least) return '0보다 큰 값으로 넣어 주세요';
      return put(v);
    }, blank);
  }
  /** 창과 문과 유리벽의 번호마다: 온 것, 유리나 문짝, 틀의 열관류율 */
  private panes(lights: readonly PaneKind[]): HTMLElement {
    const { set, therm } = this;
    const [least, own] = [1e-9, (of: Record<string, number> | undefined, k: string): number | undefined => (of && Object.hasOwn(of, k) ? of[k] : undefined)];
    return h('details', { class: 'groups' }, h('summary', {}, '창과 문과 유리벽의 열관류율'),
      h('p', { class: 'hint' }, '온 창의 열관류율은 「열관류율 표 저장」의 것과 하나이고, 파일에 적힌 값은 흐리게 보입니다. 그 값만으로는 유리와 틀을 고르게 본 어림입니다. 유리와 틀의 값을 따로 넣으면 저마다 봅니다. 값이 없으면 보지 않습니다.'),
      h('div', { class: 'mold-list' }, ...lights.map((l) => h('fieldset', { class: 'sun-box' }, h('legend', {}, data(l.part === 'glass' ? stackText(l.mark) : `${l.mark} · ${uiText(PART_WORDS[l.part])}`)),
        this.real(h('span', {}, '온 창이나 문'), own(therm.given, l.mark), 'W/(m²·K)', (v) => put(therm as never, 'given', l.mark, v), l.told.map((v) => fmtNum(v)).join(' / '), least),
        this.real(h('span', {}, l.part === 'door' ? '문짝' : '유리'), own(set.pane, paneKey(l)), 'W/(m²·K)', (v) => put(set as never, 'pane', paneKey(l), v)),
        this.real(h('span', {}, l.part === 'door' ? '문틀' : '창틀'), own(set.rim, paneKey(l)), 'W/(m²·K)', (v) => put(set as never, 'rim', paneKey(l), v))))));
  }
  private drawStuffs(): void {
    const { set, therm, file } = this;
    const all = new Map<string, number>();
    for (const l of this.parts.flatMap((p) => p.layers ?? [])) if (!l.air && !l.bare) ((n) => all.set(n, Math.max(all.get(n) ?? 0, l.thick)))(plainStuff(l.name));
    const text = (v: number | undefined): string => (v === undefined ? '' : fmtNum(Number(v.toPrecision(4))));
    const own = (of: Record<string, number> | undefined, k: string): number | undefined => (of && Object.hasOwn(of, k) ? of[k] : undefined);
    this.stuffs.replaceChildren(...[...all.keys()].sort((a, b) => (a < b ? -1 : 1)).map((name) => {
      const damp = file.damp.get(name);
      const told = [...new Set([damp?.dry, damp?.wet].flatMap((v) => (v === undefined ? [] : [text(v)])))].join(' / ');
      return h('fieldset', { class: 'sun-box' }, h('legend', {}, data(name)),
        // 두께가 없는 막은 열을 막지 않는 것으로 셈하고, μ로는 셈할 수 없다
        ...(all.get(name)! > 0 ? [this.real(h('span', {}, '열전도율'), own(therm.lambda, name), 'W/(m·K)', (v) => put(therm as never, 'lambda', name, v), text(file.known.get(name))), this.real(h('span', {}, '습기 저항', ' ', data('μ')), own(set.mu, name), '', (v) => put(set as never, 'mu', name, v), told)] : []),
        this.real(h('span', {}, '켜 하나의', ' ', data('sd')), own(set.sd, name), 'm', (v) => put(set as never, 'sd', name, v)));
    }));
  }
  private drawFilms(): void {
    const { therm, set } = this;
    this.films.replaceChildren(
      ...(['wall', 'roof', 'floor', 'air'] as const).map((k) => this.real(h('span', {}, FILM_WORDS[k]), therm.film?.[k], 'm²·K/W', (v) => {
        const own = { ...therm.film };
        if (v === undefined) delete own[k];
        else own[k] = v;
        if (Object.keys(own).length) therm.film = own;
        else delete therm.film;
      }, '', 0)),
      this.real(h('span', {}, '공기층의 열저항'), therm.gap, 'm²·K/W', (v) => (v === undefined ? delete therm.gap : (therm.gap = v), undefined), '', 0),
      this.real(h('span', {}, '공기층의', ' ', data('sd')), set.gap, 'm', (v) => (v === undefined ? delete set.gap : (set.gap = v), undefined)),
    );
  }
}

/** 창을 연다 */
export function saveDews(app: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '결로 보기',
    table: '결로 보기',
    which: 'dews',
    tail: 'condensation',
    hint: '밖의 공기에 닿는 벽, 지붕, 바닥의 켜를 밖에서 안으로 놓고, 켜의 경계마다 온도와 이슬점을 셈해 안쪽 표면과 켜 사이의 어디에 얼마나 맺히는지 냅니다. 숨기거나 격리한 것과 상관없습니다. 어느 기준에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 결로를 셈할 수 있습니다.',
    busy: '밖에 닿는 면과 그 뒤의 켜를 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '결로 보기 CSV를 저장했습니다.', dxf: '결로 보기 DXF를 저장했습니다.', pdf: '결로 보기 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      let found = await counted.dews(stopped);
      const made = dewsMade(found, unit);
      if ('why' in made) return made;
      const [set, therm] = [structuredClone(counted.dewSet ?? readDew()), structuredClone(counted.thermSet ?? readTherm())];
      let turn = 0;
      return {
        ...made,
        panel: (redo, close) => new DewDesk(found!.parts, found!.therms.parts, set, therm, () => {
          const mine = ++turn;
          (counted.dewSet = structuredClone(set)), (counted.thermSet = structuredClone(therm));
          void counted.dews(() => stopped() || mine !== turn).then((next) => {
            if (!next || mine !== turn || stopped()) return;
            const fresh = dewsMade(next, unit);
            if ('why' in fresh) return;
            found = next;
            redo(fresh);
          });
        }, app.show && app.route && ((): void => {
          const rows = found!.parts.flatMap((p) => p.faces.map((f) => ({ P: f.P, part: p.part, id: p.ids[0]!, color: COLORS[dampIn(p)] })));
          const route = paintFaces(rows, host, uiText(`부위 ${fmtCount(found!.parts.length)}가지`), '맺히는 데의 색:');
          if (!route || stopped()) return;
          close();
          app.show!([...new Set(found!.parts.flatMap((p) => p.ids))]);
          app.route!(route);
        }), false, found!.lights).el,
      };
    },
  });
}
