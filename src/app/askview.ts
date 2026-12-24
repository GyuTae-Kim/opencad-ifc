/**
 * 「관통 자리」 결과에서 보는 구멍 요청의 목록(48차): 요청마다 걸친 부재와, 두 면을 다 지나는지·개구부가 이미 났는지·닿는 설비가 있는지. 셈은 pass.ts.
 * 관통 자리의 줄(passview.ts)과 함께 쓰는 자리 글·표의 줄·이슈 적기도 여기 둔다
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { Rgba } from '../contracts';
import { Cancelled, type Watch } from './client';
import { guidsOf, named, withTerms, type Members } from './clash';
import type { ClashHost } from './clashview';
import { csvBlob } from './csv';
import { data, h } from './dom';
import { fmtCount } from './format';
import { ODDS, type Odd } from './asksize';
import { askSheet, DOUBTS, gapWord, PLOTS, sizeOf, type AskRow, type Hole, type PassResult, type Where } from './pass';
import { partsLine, type LayerText } from './laptext';
import type { PlotState } from './passgeom';
import type { Joined } from './passjoin';
import type { PastSide } from './pastcsv';
import { action, foldRow, longList } from './results';
import { uiText } from './screen';
import { passTerms } from './terms';
import { cssColor } from './visibility';

/** 3D에서 짚을 것: 요소와 색, 그 자리와 볼 만큼의 반지름(m) */
export interface Spot {
  parts: { e: number; color: Rgba }[];
  title: string;
  size: string;
  at: [number, number, number];
  radius: number;
}
export interface PassKit {
  host: ClashHost;
  /** 부재 · 설비 · 구멍 요청의 색 */
  colors: readonly [Rgba, Rgba, Rgba];
  who(r: Members, e: number, color?: Rgba): HTMLElement;
  show(r: Members, spot: Spot, li: HTMLElement): void;
  /** 같은 파일과 요소에서 겹친 곳을 찾는다 */
  overlaps(r: PassResult): void;
  /** 자리마다 부재의 두 면 사이에 있는 켜(62차 — laplayers.ts). 켜로 되지 않았으면 null, 자리를 모르면 그 까닭. 그만두거나 결과가 바뀌면 Cancelled */
  layers(r: PassResult, list: readonly Hole[], watch?: Watch): Promise<readonly (LayerText[] | string | null)[]>;
}
/** 지나는 켜들을 한 줄로(CSV와 이슈). 켜로 되지 않았으면 빈 글 */
export const layerLines = async (kit: PassKit, r: PassResult, list: readonly Hole[], watch?: Watch): Promise<string[]> => (await kit.layers(r, list, watch)).map((s) => partsLine(s, uiText));

/** 목록 대신 보일, 앞 결과와 견준 것(49차 — passturns.ts) */
export interface Turned {
  find: 'pass' | 'ask';
  nodes: HTMLElement[];
  /** 다시 그린다. row는 지금 줄 하나를 그리는 일이고 more는 그 줄에 더할 것. 구멍의 여유와 묶은 것이 바뀌면 그것까지 다시 견준다(50차) */
  show(row: (i: number, more: (HTMLElement | null)[]) => HTMLElement, spare?: number, joined?: Joined | null): void;
}
/** 앞 CSV에만 있는 줄의 요소 한 줄. color는 지금도 있어 3D에서 짚을 때의 색 */
export function pastWho(s: PastSide, color: Rgba | null): HTMLElement {
  const dot = h('span', { class: 'swatch', 'aria-hidden': 'true', hidden: !color });
  if (color) dot.style.background = cssColor(color);
  return h('span', { class: 'clash-who' }, dot, h('span', {}, data(s.name || s.guid, 'name'), ' ', h('span', { class: 'cls dim', translate: 'no' }, s.cls), s.file ? h('span', { class: 'dim' }, ' · ', data(s.file)) : null));
}

export const mm = (m: number): string => `${Number((m * 1000).toFixed(1))} mm`;
export const plain = (text: string): HTMLElement => h('span', { translate: 'no' }, text);
export const line = (label: string, ...cells: (Node | string)[]): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, ...cells));
const placeText = (at: readonly number[], host: ClashHost): string => {
  const shift = host.index()?.shift ?? [0, 0, 0];
  return `${at.map((v, k) => (v + shift[k]!).toFixed(3)).join(', ')} m`;
};
export const placeLine = (at: readonly number[], host: ClashHost): HTMLElement => line('가운데 자리', plain(placeText(at, host)));

/** 층·높이·격자 한 줄 */
export function whereLine(x: Where): HTMLElement | null {
  if (!x.floor && !x.axes.length) return null;
  return h(
    'span',
    { class: 'sub' },
    ...(x.floor ? [data(x.floor.name), ' · ', h('span', {}, `바닥에서 ${mm(x.up)}`)] : []),
    ...x.axes.flatMap((a, i) => [i ? ', ' : x.floor ? ' · ' : null, i ? null : h('span', {}, '격자 축'), i ? null : ' ', data(a.tag), h('span', { translate: 'no' }, ` (${mm(a.far)})`)]),
  );
}

/** 펼친 줄의 표와 단추 */
export function detail(kit: PassKit, lines: (HTMLElement | null)[], go: () => void, issue: () => Promise<void>): HTMLElement {
  return h(
    'div',
    { class: 'compare-detail' },
    h('table', { class: 'set-table rel-table' }, h('tbody', {}, ...lines)),
    h(
      'div',
      { class: 'compare-acts' },
      action('다시 보기', go, { title: '그 자리로 가서 두 요소를 색으로 가릅니다' }),
      kit.host.narrow() ? action('3D에서 보기', () => kit.host.peek()) : null,
      action('이슈로 적기', () => void issue(), { title: '이 줄의 내용과 지금 보는 화면으로 새 이슈를 만듭니다. 이슈가 가리키는 요소는 처음 연 파일의 것만이고, 겹친 파일의 요소는 글로 적습니다' }),
    ),
  );
}

/** 자리 하나를 새 이슈로: 앞줄들, 층과 격자, 가운데 자리, 요소마다 한 줄 */
export async function fileIssue(kit: PassKit, r: PassResult, x: Where & { at: readonly number[] }, els: readonly number[], title: string, first: readonly string[], still: () => boolean): Promise<void> {
  const guids = await guidsOf(r, els);
  if (!still()) return;
  const say = els.map((e, i) => {
    const o = named(r, e);
    return [`${i + 1}. ${o.cls}`, o.name, r.files[o.file]!.name, guids.get(e) && `GlobalId ${guids.get(e)}`].filter(Boolean).join(' · ');
  });
  const own = els.filter((e) => r.files[r.file[e]!]!.k === 0).flatMap((e) => [...r.own(e)]);
  const lines = [
    ...first,
    [...(x.floor ? [`${x.floor.name} · ${uiText(`바닥에서 ${mm(x.up)}`)}`] : []), ...(x.axes.length ? [`${uiText('격자 축')} ${x.axes.map((a) => `${a.tag} (${mm(a.far)})`).join(', ')}`] : [])].join(' · '),
    `${uiText('가운데 자리')}: ${placeText(x.at, kit.host)}`,
    ...say,
    ...[...new Set(els.map((e) => r.files[r.file[e]!]!))].flatMap((f) => (f.moved ? [`${f.name}: ${uiText(f.moved)}`] : [])),
  ];
  kit.host.issue(own, title, lines.filter(Boolean).join('\n'));
}
/** name은 화면 언어의 파일 이름 꼬리 */
export async function saveSheet(host: ClashHost, sheet: () => Promise<string>, name: string): Promise<void> {
  try {
    if (await host.save(csvBlob(await sheet()), host.exportName('csv', name))) trackExport('csv');
  } catch (e) {
    if (!(e instanceof Cancelled)) host.notify('error', 'CSV 파일을 저장하지 못했습니다.');
  }
}

/** 이보다 오래 걸리면 진행을 보인다(ms) */
const SLOW = 300;
/**
 * 관통 자리의 CSV 단추와 곁의 글(69차). 「지나는 켜」는 부재마다 형상을 다시 만들어 읽으므로, 뚫린 부재가 많으면 단추를 누르고 몇 초를 기다린다(개구부가 많은 벽 하나에 10 ms 남짓).
 * 전에는 그동안 아무 말이 없어 다시 누르면 파일이 두 번 저장되었다. 이제 단추가 「그만두기」가 되고 곁에 진행을 적는다
 */
export function sheetTool(host: ClashHost, name: () => string, title: string, sheet: (watch: Watch) => Promise<string>): HTMLElement[] {
  const said = h('span', { role: 'status' });
  type Job = { stop: boolean; at: number; slow: boolean };
  let job: Job | null = null;
  const write = (): void => {
    act.textContent = job?.slow ? '그만두기' : 'CSV 저장';
    said.textContent = job?.slow ? `만드는 중… ${Math.floor(job.at * 100)}%` : '';
  };
  const act = action(
    '',
    () => {
      if (job) {
        if (!job.slow) return;
        job.stop = true;
        job = null;
        return write();
      }
      const mine: Job = { stop: false, at: 0, slow: false };
      job = mine;
      const tell = (): void => void (job === mine && write());
      const timer = setTimeout(() => ((mine.slow = true), tell()), SLOW);
      const made = sheet({ progress: (f) => ((mine.at = f), tell()), stopped: () => mine.stop }).finally(() => {
        clearTimeout(timer);
        if (job === mine) job = null;
        write();
      });
      void saveSheet(host, () => made, name());
    },
    { title },
  );
  write();
  return [act, said];
}

/** 거른 것들을 찾은 조건에 적는 글(passpast.ts가 읽는다). 모두 보고 있으면 null */
export const onlyOf = (...picked: (string | null)[]): string | null => (picked.some(Boolean) ? picked.map((x) => x ?? '').join('/') : null);

/** 거르는 단추 한 묶음: 하나만 고르고, 다시 누르면 푼다. 수가 0이면 누를 수 없다 */
export class Chips<K extends string> {
  now: K | null = null;
  readonly el: HTMLElement;
  private readonly buttons: HTMLButtonElement[];
  constructor(
    name: string,
    private readonly list: readonly (readonly [K, (n: string) => string])[],
    changed: () => void,
  ) {
    this.buttons = list.map(([k]) =>
      action('', () => {
        this.now = this.now === k ? null : k;
        changed();
      }),
    );
    this.el = h('div', { class: 'compare-acts', role: 'group', 'aria-label': name }, ...this.buttons);
  }
  /** 갈래마다의 수를 적는다. 고른 갈래에 남은 것이 없으면 푼다 */
  count(of: (k: K) => number): void {
    this.list.forEach(([k, label], i) => {
      const n = of(k);
      if (!n && this.now === k) this.now = null;
      const b = this.buttons[i]!;
      b.textContent = label(fmtCount(n));
      b.disabled = !n;
      b.setAttribute('aria-pressed', String(this.now === k));
    });
  }
}

const STATES: readonly [PlotState, (n: string) => string][] = [
  ['none', (n) => `개구부 없음 ${n}개`],
  ['short', (n) => `개구부 모자람 ${n}개`],
  ['hole', (n) => `개구부 있음 ${n}개`],
  ['part', (n) => `두 면을 다 지나지 않음 ${n}개`],
  ['edge', (n) => `가장자리에 걸침 ${n}개`],
  ['away', (n) => `걸친 부재 없음 ${n}개`],
  ['unsure', (n) => `확실하지 않음 ${n}개`],
];

const oddText = (o: Extract<Odd, { said: number }>): string => `적힌 값 ${mm(o.said)} · 형상 ${mm(o.is)}`;

export class AskList {
  readonly nodes: HTMLElement[];
  private readonly state = new Chips('결과로 거르기', STATES, () => this.fill());
  private readonly idle = new Chips('설비로 거르기', [['idle', (n: string) => `닿은 설비 없음 ${n}개`]], () => this.fill());
  private readonly odd = new Chips('적힌 크기로 거르기', [['odd', (n: string) => `적힌 크기와 다름 ${n}개`]], () => this.fill());
  private readonly body = h('div');

  constructor(
    private readonly r: PassResult,
    private readonly kit: PassKit,
    turned: Turned | null = null,
  ) {
    if (turned) {
      turned.show((i, more) => this.row(r.asks[i]!, more));
      this.nodes = turned.nodes;
      return;
    }
    this.fill();
    const sheet = async (): Promise<string> => {
      const [head, ...rows] = await askSheet(r, this.shown(), kit.host.index()?.shift ?? [0, 0, 0], uiText);
      return withTerms(head as string[], rows, uiText, passTerms(r, 'ask', onlyOf(this.state.now, this.idle.now, ...(this.odd.now ? [this.odd.now] : [])), 0));
    };
    this.nodes = [
      this.state.el,
      ...(r.mep ? [this.idle.el] : []),
      ...(r.asks.some((x) => x.said) ? [this.odd.el] : []),
      h('div', { class: 'compare-acts' }, action('CSV 저장', () => void saveSheet(kit.host, sheet, uiText('구멍 요청')), { title: '보이는 요청들을 걸친 부재·층·격자·크기와 함께 CSV 파일에 적습니다. 다음에 이 파일을 골라 견줄 수 있습니다' })),
      this.body,
    ];
  }

  private readonly bare = (x: AskRow): boolean => !!this.r.mep && !x.runs;
  /** 고른 것들로 거른다. 빼고 볼 것(skip)의 수를 셀 때 쓴다 */
  private shown(skip?: Chips<string>): AskRow[] {
    const on = (c: Chips<string>, pass: boolean): boolean => c === skip || !c.now || pass;
    return this.r.asks.filter((x) => on(this.state, x.state === this.state.now) && on(this.idle, this.bare(x)) && on(this.odd, !!x.odd.length));
  }
  private fill(): void {
    this.state.count((k) => this.shown(this.state).filter((x) => x.state === k).length);
    this.idle.count(() => this.shown(this.idle).filter((x) => this.bare(x)).length);
    this.odd.count(() => this.shown(this.odd).filter((x) => x.odd.length).length);
    const { list, more, show } = longList((x: AskRow) => this.row(x));
    show(this.shown());
    this.body.replaceChildren(list, more);
  }

  private row(x: AskRow, more: (HTMLElement | null)[] = []): HTMLElement {
    const { r, kit } = this;
    const els = x.part < 0 ? [x.ask] : [x.ask, x.part];
    const go = (): void =>
      kit.show(r, { parts: els.map((e, i) => ({ e, color: kit.colors[i ? 0 : 2] })), title: '구멍 요청', size: sizeOf(x), at: x.at, radius: Math.max(1, x.deep, x.t * 2, Math.hypot(x.w, x.h) * 1.5) }, li);
    const li = foldRow(
      [
        h('span', { class: 'compare-line' }, h('span', { class: 'badge clash-depth', translate: 'no' }, sizeOf(x)), h('span', { class: 'badge clash-plain' }, PLOTS[x.state]), this.bare(x) ? h('span', { class: 'badge clash-plain' }, '닿은 설비 없음') : null, x.odd.length ? h('span', { class: 'badge clash-plain' }, '적힌 크기와 다름') : null),
        kit.who(r, x.ask, kit.colors[2]),
        x.part < 0 ? null : kit.who(r, x.part, kit.colors[0]),
        whereLine(x),
        x.doubt && h('span', { class: 'sub' }, DOUBTS[x.doubt]),
        ...x.odd.map((o) => h('span', { class: 'sub' }, h('span', {}, ODDS[o.k]), ...('said' in o ? [': ', h('span', {}, oddText(o))] : []))),
        ...more,
      ],
      () =>
        detail(
          kit,
          [
            line('요청 깊이', plain(mm(x.deep))),
            x.t ? line('부재 두께', plain(mm(x.t))) : null,
            x.turn > 0.05 ? line('돌아간 각', plain(`${Number(x.turn.toFixed(1))}°`)) : null,
            x.t && x.angle > 0.05 ? line('비스듬한 각', plain(`${Number(x.angle.toFixed(1))}°`)) : null,
            x.depth ? line('겹친 깊이', plain(mm(x.depth))) : null,
            x.gap === null ? null : line('구멍 벽까지', gapWord(x.gap, (t) => t)),
            r.mep ? line('닿은 설비', `${fmtCount(x.runs)}개`) : null,
            placeLine(x.at, kit.host),
          ],
          go,
          () =>
            fileIssue(
              kit,
              r,
              x,
              els,
              `${uiText('구멍 요청')}: ${els.map((e) => named(r, e)).map((o) => o.name || o.cls).join(' → ')}`,
              [
                `${uiText(PLOTS[x.state])} · ${sizeOf(x)}${x.doubt ? ` · ${uiText(DOUBTS[x.doubt])}` : ''}${this.bare(x) ? ` · ${uiText('닿은 설비 없음')}` : ''}`,
                ...x.odd.map((o) => `${uiText(ODDS[o.k])}${'said' in o ? `: ${uiText(oddText(o))}` : ''}`),
                `${uiText('요청 깊이')}: ${mm(x.deep)}${x.t ? ` · ${uiText('부재 두께')}: ${mm(x.t)}` : ''}`,
              ],
              () => li.isConnected,
            ),
        ),
      go,
    );
    return li;
  }
}
