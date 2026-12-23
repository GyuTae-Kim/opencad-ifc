/**
 * 간섭 탭의 「관통 자리」 결과(47차): 관이 벽·바닥을 지나는 자리의 목록과 CSV. 셈은 pass.ts, 찾을 것을 고르는 칸과 3D에서 짚는 일은 clashview.ts.
 * 구멍의 여유는 결과에서 넣는다: 다시 찾지 않고 필요한 구멍의 크기와 「여유 모자람」만 새로 셈한다. 처음 값 0은 아무 기준도 대지 않았다는 뜻이다
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { Rgba } from '../contracts';
import { guidsOf, named, type Members } from './clash';
import type { ClashHost } from './clashview';
import { csvBlob, toCsv } from './csv';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { DOUBTS, gapWord, needed, passSheet, sizeOf, STATES, tight, type PassResult, type PassRow } from './pass';
import type { State } from './passgeom';
import { action, foldRow, longList } from './results';
import { uiText } from './screen';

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
  colors: readonly [Rgba, Rgba];
  who(r: Members, e: number, color?: Rgba): HTMLElement;
  show(r: Members, spot: Spot, li: HTMLElement): void;
  /** 같은 파일과 요소에서 겹친 곳을 찾는다 */
  overlaps(r: PassResult): void;
}

type Chip = State | 'tight';
const CHIPS: readonly [Chip, (n: string) => string][] = [
  ['none', (n) => `구멍 없음 ${n}개`],
  ['short', (n) => `구멍 모자람 ${n}개`],
  ['tight', (n) => `여유 모자람 ${n}개`],
  ['hole', (n) => `구멍 있음 ${n}개`],
  ['unsure', (n) => `확실하지 않음 ${n}개`],
];
const MISSED = { end: '끝이 속에 있음', along: '나란히 묻힘', edge: '모서리에 걸침' } as const;
const mm = (m: number): string => `${Number((m * 1000).toFixed(1))} mm`;

export class PassList {
  /** 탭에 놓을 것들 */
  readonly nodes: HTMLElement[];
  private chip: Chip | null = null;

  /** spare: 구멍의 여유(m). 다시 찾아도 남게 탭이 쥔다 */
  constructor(
    readonly r: PassResult,
    private readonly kit: PassKit,
    private readonly keep: { spare: number },
  ) {
    this.nodes = this.build();
  }

  private chipOf(x: PassRow): Chip {
    return tight(x, this.keep.spare) ? 'tight' : x.state;
  }

  private shown(): PassRow[] {
    return this.chip ? this.r.list.filter((x) => this.chipOf(x) === this.chip) : this.r.list;
  }

  private build(): HTMLElement[] {
    const { r } = this;
    const note = (...text: (Node | string | null)[]): HTMLElement => h('p', { class: 'note' }, ...text);
    const lost = r.missed.end + r.missed.along + r.missed.edge;
    const body = h('div');
    const fill = (): void => {
      const count = { none: 0, short: 0, tight: 0, hole: 0, unsure: 0 };
      for (const x of r.list) count[this.chipOf(x)]++;
      if (this.chip && !count[this.chip]) this.chip = null;
      chips.forEach((b, i) => {
        const [k, label] = CHIPS[i]!;
        b.textContent = label(fmtCount(count[k]));
        b.disabled = !count[k];
        b.setAttribute('aria-pressed', String(this.chip === k));
      });
      const { list, more, show } = longList((x: PassRow) => this.row(x));
      show(this.shown());
      body.replaceChildren(list, more);
    };
    const chips = CHIPS.map(([k]) =>
      action('', () => {
        this.chip = this.chip === k ? null : k;
        fill();
      }),
    );
    const said = h('span', { id: 'pass-said', class: 'sub', role: 'status' });
    const spare = h('input', { type: 'text', inputmode: 'decimal', value: String(Number((this.keep.spare * 1000).toFixed(3))), 'aria-describedby': 'pass-said' });
    spare.addEventListener('change', () => {
      const { v, note: why } = readNumber(spare.value, 'mm');
      const bad = v === undefined ? why! : v < 0 ? '0 이상으로 넣어 주세요' : '';
      said.textContent = bad;
      if (bad) return spare.setAttribute('aria-invalid', 'true');
      spare.removeAttribute('aria-invalid');
      this.keep.spare = v! / 1000;
      this.kit.host.spot(null);
      fill();
    });
    fill();
    return [
      h('p', { class: 'note', role: 'status' }, `설비 ${fmtCount(r.runs)}개와 부재 ${fmtCount(r.parts)}개에서 관통 자리 ${fmtCount(r.list.length)}곳`),
      ...(lost
        ? [
            note(
              h('span', {}, `겹쳤지만 두 면을 다 지나지 않은 짝 ${fmtCount(lost)}개는 넣지 않았습니다.`),
              ' ',
              ...(['end', 'along', 'edge'] as const).filter((k) => r.missed[k]).flatMap((k, i) => [i ? ' · ' : null, h('span', {}, MISSED[k]), ': ', h('span', {}, `${fmtCount(r.missed[k])}개`)]),
              ' ',
              action('겹친 곳 찾기', () => this.kit.overlaps(r)),
            ),
          ]
        : []),
      ...(r.failed ? [note(`메모리가 모자라 견주지 못한 요소 ${fmtCount(r.failed)}개`)] : []),
      ...(r.unmade ? [note(`형상을 만들지 못해 견주지 못한 요소 ${fmtCount(r.unmade)}개`)] : []),
      ...(r.cut ? [note('형상 만들기를 도중에 그만둔 모형이라, 만든 형상만 견줬습니다.')] : []),
      ...r.blind.map((name) => note(data(name), ' ', h('span', {}, '해석 기능이 멈춘 파일이라 어느 요소가 설비나 부재인지 읽지 못해 견주지 못했습니다.'))),
      ...(r.list.length
        ? [
            h('div', { class: 'clash-least' }, h('label', { class: 'clash-least', title: '필요한 구멍의 크기에 사방으로 더할 만큼입니다. 구멍이 있어도 이보다 좁으면 「여유 모자람」으로 가릅니다. 처음 값 0은 기준을 정하지 않았다는 뜻입니다' }, h('span', {}, '구멍 여유'), spare, h('span', { translate: 'no' }, 'mm')), said),
            h('div', { class: 'compare-acts', role: 'group', 'aria-label': '결과로 거르기' }, ...chips),
            h('div', { class: 'compare-acts' }, action('CSV 저장', () => void this.save(), { title: '보이는 자리들을 층·격자·크기·필요한 구멍과 함께 CSV 파일에 적습니다' })),
            body,
          ]
        : [h('p', { class: 'empty' }, '관이나 덕트가 부재의 두 면을 다 지나는 자리를 찾지 못했습니다.')]),
    ];
  }

  /** 층·높이·격자 한 줄 */
  private where(x: PassRow): HTMLElement | null {
    if (!x.floor && !x.axes.length) return null;
    return h(
      'span',
      { class: 'sub' },
      ...(x.floor ? [data(x.floor.name), ' · ', h('span', {}, `바닥에서 ${mm(x.up)}`)] : []),
      ...x.axes.flatMap((a, i) => [i ? ', ' : x.floor ? ' · ' : null, i ? null : h('span', {}, '격자 축'), i ? null : ' ', data(a.tag), h('span', { translate: 'no' }, ` (${mm(a.far)})`)]),
    );
  }

  private row(x: PassRow): HTMLElement {
    const { r, kit } = this;
    const chip = this.chipOf(x);
    const go = (): void => {
      const parts = [{ e: x.part, color: kit.colors[0] }, ...[x.run, x.also].filter((e) => e >= 0).map((e) => ({ e, color: kit.colors[1] }))];
      kit.show(r, { parts, title: '관통 자리', size: sizeOf(x), at: x.at, radius: Math.max(1, x.t * 2, Math.hypot(x.w, x.h) * 1.5) }, li);
    };
    const li = foldRow(
      [
        h('span', { class: 'compare-line' }, h('span', { class: 'badge clash-depth', translate: 'no' }, sizeOf(x)), h('span', { class: 'badge clash-plain' }, chip === 'tight' ? '여유 모자람' : STATES[x.state])),
        kit.who(r, x.part, kit.colors[0]),
        kit.who(r, x.run, kit.colors[1]),
        x.also < 0 ? null : kit.who(r, x.also, kit.colors[1]),
        this.where(x),
        x.doubt && h('span', { class: 'sub' }, DOUBTS[x.doubt]),
      ],
      () => {
        const line = (label: string, ...cells: (Node | string)[]): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, ...cells));
        const plain = (text: string): HTMLElement => h('span', { translate: 'no' }, text);
        const shift = kit.host.index()?.shift ?? [0, 0, 0];
        return h(
          'div',
          { class: 'compare-detail' },
          h(
            'table',
            { class: 'set-table rel-table' },
            h(
              'tbody',
              {},
              x.t ? line('필요한 구멍', plain(sizeOf(needed(x, this.keep.spare)))) : null,
              x.t && x.dia && x.angle > 0.05 ? line('면에서 자른 크기', plain(sizeOf({ ...x, dia: 0 }))) : null,
              x.turn > 0.05 ? line('돌아간 각', plain(`${Number(x.turn.toFixed(1))}°`)) : null,
              x.t ? line('부재 두께', plain(mm(x.t))) : null,
              x.angle > 0.05 ? line('비스듬한 각', plain(`${Number(x.angle.toFixed(1))}°`)) : null,
              x.depth ? line('겹친 깊이', plain(mm(x.depth))) : null,
              x.gap === null ? null : line('구멍 벽까지', gapWord(x.gap, (t) => t)),
              line('가운데 자리', plain(`${x.at.map((v, k) => (v + shift[k]!).toFixed(3)).join(', ')} m`)),
            ),
          ),
          h(
            'div',
            { class: 'compare-acts' },
            action('다시 보기', go, { title: '그 자리로 가서 두 요소를 색으로 가릅니다' }),
            kit.host.narrow() ? action('3D에서 보기', () => kit.host.peek()) : null,
            action('이슈로 적기', () => void this.issue(x), { title: '이 줄의 내용과 지금 보는 화면으로 새 이슈를 만듭니다. 이슈가 가리키는 요소는 처음 연 파일의 것만이고, 겹친 파일의 요소는 글로 적습니다' }),
          ),
        );
      },
      go,
    );
    return li;
  }

  private async issue(x: PassRow): Promise<void> {
    const { r, kit } = this;
    const all = [x.part, x.run, ...(x.also < 0 ? [] : [x.also])];
    const guids = await guidsOf(r, all);
    if (!this.nodes[0]!.isConnected) return;
    const say = all.map((e, i) => {
      const o = named(r, e);
      return [`${i + 1}. ${o.cls}`, o.name, r.files[o.file]!.name, guids.get(e) && `GlobalId ${guids.get(e)}`].filter(Boolean).join(' · ');
    });
    const shift = kit.host.index()?.shift ?? [0, 0, 0];
    const own = all.filter((e) => r.files[r.file[e]!]!.k === 0).flatMap((e) => [...r.own(e)]);
    const lines = [
      `${uiText(this.chipOf(x) === 'tight' ? '여유 모자람' : STATES[x.state])} · ${sizeOf(x)}${x.doubt ? ` · ${uiText(DOUBTS[x.doubt])}` : ''}`,
      ...(x.t ? [`${uiText('필요한 구멍')}: ${sizeOf(needed(x, this.keep.spare))} · ${uiText('부재 두께')}: ${mm(x.t)}`] : []),
      [...(x.floor ? [`${x.floor.name} · ${uiText(`바닥에서 ${mm(x.up)}`)}`] : []), ...(x.axes.length ? [`${uiText('격자 축')} ${x.axes.map((a) => `${a.tag} (${mm(a.far)})`).join(', ')}`] : [])].join(' · '),
      `${uiText('가운데 자리')}: ${x.at.map((v, k) => (v + shift[k]!).toFixed(3)).join(', ')} m`,
      ...say,
      ...[...new Set(all.map((e) => r.files[r.file[e]!]!))].flatMap((f) => (f.moved ? [`${f.name}: ${uiText(f.moved)}`] : [])),
    ];
    kit.host.issue(own, `${uiText('관통 자리')}: ${[x.run, x.part].map((e) => named(r, e)).map((o) => o.name || o.cls).join(' → ')}`, lines.filter(Boolean).join('\n'));
  }

  private async save(): Promise<void> {
    const { host } = this.kit;
    try {
      const sheet = await passSheet(this.r, this.shown(), this.keep.spare, host.index()?.shift ?? [0, 0, 0], uiText);
      if (await host.save(csvBlob(toCsv(sheet)), host.exportName('csv', uiText('관통 자리')))) trackExport('csv');
    } catch {
      host.notify('error', 'CSV 파일을 저장하지 못했습니다.');
    }
  }
}
