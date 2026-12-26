/**
 * 「해와 그늘(PDF·DXF·CSV·XLSX)」의 창(112차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 sunjobs.ts, 표와 그림은 sunsheet.ts, 넣은 값은 sunbook.ts, 3D의 막대는 sunbar.ts.
 *
 * - 시간대를 고르기 전이나 북쪽이나 자리를 모르면 무엇을 넣어야 하는지 말하고 표를 만들지 않는다
 * - 창을 열면 한 번 모으고, 값을 바꾸면 다시 셈하기만 한다
 */
import type { ModelIndexData } from '../contracts';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { saveErrorText } from './client';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { isFoot } from './footinch';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { dayText } from './plandays';
import { dayIn } from './progpad';
import { uiText } from './screen';
import { projectOf } from './seats';
import { Sheet } from './sheet';
import { clock, degreesIn, hourOf, keepSun, type Neighbor, readSun, type Side, SIDES, STEPS, type SunSet } from './sunbook';
import { type Part, PARTS } from './sungauge';
import { degOf, groundOf, type Lack, type SunFound, sunOf, sunSite, type SunSite } from './sunjobs';
import { TURNS } from './sunpath';
import { PART_WORDS, placeText, SIDE_WORDS, SUN_PEN, SunBoard, TURN_WORDS, zoneText } from './sunsheet';

const MUTE = '해석 기능이 멈춰 창과 방을 묻지 못했습니다. 해와 그늘을 셈할 수 없습니다.';
const LACKS: Readonly<Record<Lack, string>> = {
  place: '위도와 경도를 넣어 주세요. 파일에 적혀 있지 않습니다.',
  zone: '시각을 세는 법을 골라 주세요. 경도에서 어림하지 않습니다.',
  north: '북쪽을 넣어 주세요. 파일에 적혀 있지 않습니다.',
};
/** 쓰이는 시간대들(세계시보다 앞선 시) */
const ZONES = [-12, -11, -10, -9.5, -9, -8, -7, -6, -5, -4, -3.5, -3, -2.5, -2, -1, 0, 1, 2, 3, 3.5, 4, 4.5, 5, 5.5, 5.75, 6, 6.5, 7, 8, 8.75, 9, 9.5, 10, 10.5, 11, 12, 12.75, 13, 13.75, 14];

type Made = BoardMade & { found: SunFound };
export function sunMade(found: SunFound, unit: ModelIndexData['lengthUnit']): Made {
  const n = fmtCount;
  if (!found.sun) {
    const none = function* (): Generator<undefined, null, void> {
      return null;
    };
    return { found, board: { width: () => 1, lay: none, csv: () => [] }, empty: LACKS[found.lack[0]!], count: '', notes: found.lack.slice(1).map((k) => LACKS[k]), place: none };
  }
  const board = new SunBoard(found, unit);
  const { windows, rooms, lacks, roomLacks, buried } = board.counts;
  const { sun, site, set } = found;
  const feet = Sheet.feet(unit.toMetre);
  return {
    found, board, pen: SUN_PEN,
    count: `창 ${n(windows)}개와 방 ${n(rooms)}개에 해가 드는 시간을 셈했습니다.`,
    notes: [
      ...(sun.light ? [] : ['이날 이곳에서는 해가 뜨지 않습니다.']),
      ...(sun.light && !sun.look ? ['본 때에 해가 떠 있지 않습니다. 보는 시각을 고치세요.'] : []),
      ...(board.asked ? [`넣은 시간보다 모자란 창이 ${n(lacks)}개, 방이 ${n(roomLacks)}개입니다.`] : []),
      ...(windows ? [] : ['밖으로 난 창이 없어 땅의 그늘만 그립니다.']),
      ...(buried ? [`벽이 뚫려 있지 않아 해가 드는지 알 수 없는 창이 ${n(buried)}개 있습니다.`] : []),
      ...(site.windows.some((w) => w.inner && !w.door) && !set.inner ? ['두 방 사이의 창은 넣지 않았습니다. 발코니를 방으로 그렸으면 「두 방 사이의 창도 세기」를 켜세요.'] : []),
    ],
    place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [96, 1200, 480] : [100, 1000, 500]),
  };
}
async function siteIn(host: CutHost, counted: Counted, stopped: () => boolean): Promise<{ site: SunSite; project: string } | { why: string }> {
  const site = await sunSite(host, stopped, counted);
  return site ? { site, project: await projectOf(host.index, (ids) => host.client.query<string[]>({ q: 'guids', ids })) } : { why: MUTE };
}
/** 도면 묶음에 넣을 것: 이 브라우저에 기억해 둔 값으로 */
export async function sunBound(host: CutHost, counted: Counted, stopped: () => boolean): Promise<Made | { why: string }> {
  const own = await siteIn(host, counted, stopped);
  if ('why' in own) return own;
  const found = await sunOf(own.site, readSun(own.project), stopped);
  return !found ? { why: MUTE } : found.sun ? sunMade(found, host.index.lengthUnit) : { why: `${uiText(LACKS[found.lack[0]!])} ${uiText('「해와 그늘」 창에서 먼저 넣으세요.')}` };
}

class SunDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly beside = h('div', {});
  /** 옆 건물의 길이를 넣는 단위 */
  private readonly metre: { name: string; by: number };
  constructor(site: SunSite, private readonly set: SunSet, unit: ModelIndexData['lengthUnit'], private readonly project: string, private readonly solve: () => void, film?: (tell: (text: string) => void) => void) {
    this.metre = isFoot(unit.toMetre) ? { name: 'ft', by: 0.3048 } : { name: 'm', by: 1 };
    const place = site.places.find((p) => p.lat !== undefined && p.lon !== undefined);
    const row = (label: string, ...el: HTMLElement[]): HTMLElement => h('label', { class: 'field' }, h('span', {}, label), el.length > 1 ? h('span', { class: 'limit' }, ...el) : el[0]!);
    const pick = (label: string, options: readonly (readonly [string, string])[], value: string, put: (v: string) => void): HTMLElement => {
      const el = h('select', {}, ...options.map(([v, text]) => h('option', { value: v }, text)));
      el.value = value;
      el.addEventListener('change', () => (put(el.value), this.keep()));
      return row(label, el);
    };
    const check = (label: string, key: 'doors' | 'inner'): HTMLElement => {
      const el = h('input', { type: 'checkbox', checked: !!set[key] });
      el.addEventListener('change', () => (el.checked ? (set[key] = true) : delete set[key], this.keep()));
      return h('label', { class: 'inline' }, el, h('span', {}, label));
    };
    const plain = (least: number, most: number, whole = false) => (text: string): number | string => {
      const { v, note } = readNumber(text.replace(/^\s*[−–]/, '-'), '');
      return v === undefined ? (note ?? '수를 넣어 주세요') : v < least || v > most || (whole && !Number.isInteger(v)) ? `${fmtNum(least)}부터 ${fmtNum(most)}까지로 넣어 주세요` : v;
    };
    const place_ = (lat: boolean) => (text: string): number | string => degreesIn(text, lat) ?? (lat ? '위도는 37.5665나 37°33\'59"N처럼 넣어 주세요' : '경도는 126.978이나 126°58\'41"E처럼 넣어 주세요');
    const time = (text: string): number | string => hourOf(text) ?? '시각은 9:30처럼 넣어 주세요';
    type Key = 'lat' | 'lon' | 'north' | 'year' | 'from' | 'to' | 'need' | 'run' | 'ground';
    const field = (label: string, key: Key, read: (text: string) => number | string, show: (v: number) => string, hint = '', unit_ = ''): HTMLElement => {
      const el = this.box(set[key] === undefined ? '' : show(set[key]), read, (v) => (v === undefined ? delete set[key] : (set[key] = v)), true);
      el.placeholder = hint;
      return row(label, el, ...(unit_ ? [data(unit_)] : []));
    };
    const at = this.box(clock(set.at), time, (v) => (set.at = v!));
    const day = h('input', { type: 'date', value: typeof set.day === 'number' ? dayText(set.day) : '' });
    day.addEventListener('change', () => ((v) => v !== undefined && ((set.day = v), this.keep()))(dayIn(day)));
    const dayRow = row('고른 날', day);
    const yearRow = field('해', 'year', plain(1900, 2199, true), String, String(new Date().getFullYear()));
    const swap = (): void => void ((dayRow.hidden = typeof set.day !== 'number' && which.querySelector('select')!.value !== 'own'), (yearRow.hidden = !dayRow.hidden));
    const which = pick('날', [...(['winter', 'spring', 'summer', 'autumn'] as const).map((t) => [t, TURN_WORDS[t]] as const), ['own', '날을 고르기']], typeof set.day === 'number' ? 'own' : set.day, (v) => {
      if (Object.hasOwn(TURNS, v)) set.day = v as SunSet['day'];
      else ((d) => d !== undefined && (set.day = d))(dayIn(day));
      swap();
    });
    const hours = (v: number): string => fmtNum(Number(v.toFixed(3)));
    const north = site.north && ((degOf(site.north.way) % 360) + 360) % 360;
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '자리와 북쪽'), h('p', { class: 'hint' }, '비워 둔 칸은 파일에 적힌 것을 씁니다. 북쪽은 도면의 위(+Y)에서 시계 방향으로 몇 도인지입니다. 값은 이 브라우저에만 저장합니다.'),
        field('위도', 'lat', place_(true), (v) => String(v), place ? placeText(place.lat!, true) : uiText('예: 37.5665')), field('경도', 'lon', place_(false), (v) => String(v), place ? placeText(place.lon!, false) : uiText('예: 126.978')),
        field('북쪽', 'north', plain(-360, 360), (v) => String(v), north === null ? '' : fmtNum(Number(north.toFixed(2))), '°'),
        pick('시각을 세는 법', [['', '고르세요'], ['solar', '진태양시(해가 가장 높을 때가 12시)'], ...ZONES.map((z) => [String(z), zoneText(z)] as const)], set.zone === undefined ? '' : String(set.zone), (v) => (v === '' ? delete set.zone : (set.zone = v === 'solar' ? v : Number(v)))),
        h('p', { class: 'hint' }, '한국과 일본은 UTC+09:00, 중국은 UTC+08:00입니다. 서머타임이면 한 시간을 더한 것을 고르세요.')),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '날과 시각'), which, yearRow, dayRow,
        field('보는 시각의 처음', 'from', time, (v) => clock(v), uiText('해가 뜰 때')), field('보는 시각의 끝', 'to', time, (v) => clock(v), uiText('해가 질 때')),
        pick('몇 분마다', STEPS.map((s) => [String(s), uiText(`${s}분`)] as const), String(set.step), (v) => (set.step = Number(v))), row('그늘을 그릴 시각', at)),
      h('details', { class: 'groups' }, h('summary', {}, '세는 법과 넣은 시간'), h('p', { class: 'hint' }, '시간을 넣으면 그보다 모자란 창과 방을 표시합니다. 앱은 어느 나라의 기준도 적지 않습니다. 쓰는 기준에서 찾아 넣으세요.'),
        pick('드는 것으로 셀 때', PARTS.map((p) => [p, PART_WORDS[p]] as const), set.part, (v) => (set.part = v as Part)),
        field('모두 더해 적어도', 'need', plain(0, 24), hours, '', 'h'), field('이어서 적어도', 'run', plain(0, 24), hours, '', 'h'),
        ...(site.houses.length > 1 ? [pick('건물', [['', '모든 건물'], ...site.houses.map((x) => [x, x] as const)], set.house ?? '', (v) => (v ? (set.house = v) : delete set.house))] : []),
        check('밖으로 난 문도 세기', 'doors'), check('두 방 사이의 창도 세기', 'inner'),
        field('땅의 높이', 'ground', (text) => ((v) => (typeof v === 'number' ? v * unit.toMetre : v))(plain(-1e8, 1e8)(text)), (v) => fmtNum(v / unit.toMetre), fmtNum(Number(((groundOf(site, {}) + site.shift) / unit.toMetre).toFixed(3))), unit.name)),
      h('details', { class: 'groups', ...(set.boxes.length ? { open: '' } : {}) }, h('summary', {}, '옆 건물'), h('p', { class: 'hint' }, '파일에 없는 옆 건물을 네모로 놓습니다. 거리는 이 건물을 두르는 네모의 그 쪽에서 재고, 높이는 땅에서 잽니다. 비킨 거리는 가운데에서 위나 오른쪽이 +입니다.'), this.beside),
      ...(film ? [h('div', { class: 'acts sun-acts' }, ((b) => (b.addEventListener('click', () => film((text) => (this.told.textContent = uiText(text)))), b))(h('button', { type: 'button', class: 'mini' }, '3D에서 시각마다 보기')))] : []),
      this.told,
    );
    swap();
    this.fresh();
  }
  /** 값을 넣는 칸 하나. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private box(value: string, read: (text: string) => number | string, put: (v: number | undefined) => void, blank = false): HTMLInputElement {
    const el = h('input', { type: 'text', autocomplete: 'off', value });
    el.addEventListener('change', () => {
      const v = blank && !el.value.trim() ? undefined : read(el.value);
      const bad = typeof v === 'string';
      this.told.textContent = bad ? uiText(v) : '';
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return;
      put(v);
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return el;
  }
  private keep(): void {
    this.told.textContent = keepSun(this.project, this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.solve();
  }
  /** 옆 건물들의 칸 */
  private fresh(): void {
    const { set, metre: { name, by } } = this;
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', () => (run(), this.fresh(), this.keep()));
      return b;
    };
    const FIELDS: readonly (readonly [key: Exclude<keyof Neighbor, 'side'>, label: string, least: number])[] = [['gap', '떨어진 거리', 0], ['wide', '너비', 0.01], ['deep', '깊이', 0.01], ['high', '높이', 0.01], ['slide', '비킨 거리', -1e4]];
    this.beside.replaceChildren(
      ...set.boxes.map((b, i) => {
        const side = h('select', { 'aria-label': uiText('어느 쪽에') }, ...SIDES.map((s) => h('option', { value: s }, SIDE_WORDS[s])));
        side.value = b.side;
        side.addEventListener('change', () => ((b.side = side.value as Side), this.keep()));
        return h('fieldset', { class: 'sun-box' }, h('legend', {}, `옆 건물 ${fmtCount(i + 1)}`), h('label', { class: 'field' }, h('span', {}, '어느 쪽에'), side),
          ...FIELDS.map(([key, label, least]) => h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, this.box(fmtNum(b[key] / by), (text) => ((v) => (typeof v === 'number' ? (v * by < least || v * by > 1e4 ? '너무 작거나 큽니다' : v * by) : v))(((r) => r.v ?? r.note ?? '수를 넣어 주세요')(readNumber(text.replace(/^\s*[−–]/, '-'), ''))), (v) => (b[key] = v!)), data(name)))),
          h('div', { class: 'acts' }, button('지우기', () => set.boxes.splice(i, 1))));
      }),
      h('div', { class: 'acts' }, button('옆 건물 놓기', () => set.boxes.push({ side: 'down', gap: 10, wide: 20, deep: 10, high: 10, slide: 0 }))),
    );
  }
}

/** 창을 연다 */
export function saveSun({ past: _, ...app }: BoardApp): void {
  const unit = app.index.lengthUnit;
  boardDialog(app, {
    title: '해와 그늘',
    table: '해와 그늘',
    which: 'sun',
    tail: 'sunlight',
    hint: '고른 날에 창과 방마다 해가 몇 시간 드는지와 땅에 지는 그늘을 셈합니다. 겹친 파일의 옆 건물도 해를 막습니다. 숨기거나 격리한 것과 상관없습니다. 어느 나라의 일조 기준에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 해와 그늘을 셈할 수 있습니다.',
    busy: '창과 해를 막는 것을 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '해와 그늘 CSV를 저장했습니다.', dxf: '해와 그늘 DXF를 저장했습니다.', pdf: '해와 그늘 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const own = await siteIn(host, counted, stopped);
      if ('why' in own) return own;
      const { site, project } = own;
      const set = readSun(project);
      const first = await sunOf(site, set, stopped);
      if (!first) return { why: MUTE };
      let turn = 0;
      return {
        ...sunMade(first, unit),
        panel: (redo, close) => new SunDesk(site, set, unit, project, () => {
          const mine = ++turn;
          void sunOf(site, structuredClone(set), () => stopped() || mine !== turn).then((next) => next && mine === turn && redo(sunMade(next, unit)), (e: unknown) => app.notify('error', saveErrorText(e)));
        }, app.stage?.extra && ((tell) => void Promise.all([import('./sunbar'), sunOf(site, structuredClone(set), stopped)]).then(([{ sunBar }, now]) => {
          if (!now || stopped()) return;
          // 모르는 값이 있으면 창을 닫지 않고 무엇을 넣을지 말한다
          if (!now.sun) return tell(LACKS[now.lack[0]!]);
          close();
          return sunBar(site, set, now.sun, app, app.stage!, () => keepSun(project, set));
        }).catch((e: unknown) => app.notify('error', saveErrorText(e))))).el,
      };
    },
  });
}
