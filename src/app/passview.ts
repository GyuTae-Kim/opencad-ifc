/**
 * 간섭 탭의 「관통 자리」 결과(47차): 관이 벽·바닥을 지나는 자리의 목록과 CSV. 셈은 pass.ts, 찾을 것을 고르는 칸과 3D에서 짚는 일은 clashview.ts.
 * 구멍 요청이 있으면(48차) 자리마다 요청에 담기는지를 함께 적고, 요청의 목록(askview.ts)으로 바꿔 볼 수 있다.
 * 앞에 저장한 CSV와 견주면(49차 — passturns.ts) 그 목록이 갈래로 나뉜다.
 * 구멍의 여유는 결과에서 넣는다: 다시 찾지 않고 필요한 구멍의 크기와 「여유 모자람」만 새로 셈한다. 처음 값 0은 아무 기준도 대지 않았다는 뜻이다
 */
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { AskList, Chips, detail, fileIssue, line, mm, onlyOf, placeLine, plain, saveSheet, whereLine, type PassKit, type Turned } from './askview';
import { named, withTerms } from './clash';
import { DOUBTS, FITS, gapWord, needed, passSheet, sizeOf, STATES, tight, type PassResult, type PassRow } from './pass';
import type { State } from './passgeom';
import { action, foldRow, longList } from './results';
import { uiText } from './screen';
import { passTerms } from './terms';

type Chip = State | 'tight';
const CHIPS: readonly [Chip, (n: string) => string][] = [
  ['none', (n) => `구멍 없음 ${n}개`],
  ['short', (n) => `구멍 모자람 ${n}개`],
  ['tight', (n) => `여유 모자람 ${n}개`],
  ['hole', (n) => `구멍 있음 ${n}개`],
  ['unsure', (n) => `확실하지 않음 ${n}개`],
];
const FIT_CHIPS: readonly [NonNullable<PassRow['fit']>, (n: string) => string][] = [
  ['in', (n) => `요청에 담김 ${n}개`],
  ['off', (n) => `요청을 벗어남 ${n}개`],
  ['bare', (n) => `요청 없음 ${n}개`],
  ['unsure', (n) => `요청 확인 필요 ${n}개`],
];
const MISSED = { end: '끝이 속에 있음', along: '나란히 묻힘', edge: '모서리에 걸침' } as const;

export class PassList {
  /** 탭에 놓을 것들 */
  readonly nodes: HTMLElement[];
  private readonly chips = new Chips('결과로 거르기', CHIPS, () => this.fill());
  private readonly fits = new Chips('요청으로 거르기', FIT_CHIPS, () => this.fill());
  private readonly body = h('div');

  /** spare: 구멍의 여유(m), asks: 요청의 목록을 보는지. 다시 찾아도 남게 탭이 쥔다. turned: 앞 결과와 견줬으면 그것 */
  constructor(
    readonly r: PassResult,
    private readonly kit: PassKit,
    private readonly keep: { spare: number; asks: boolean },
    readonly turned: Turned | null = null,
  ) {
    this.nodes = this.build();
  }

  private chipOf(x: PassRow): Chip {
    return tight(x, this.keep.spare) ? 'tight' : x.state;
  }

  private shown(): PassRow[] {
    return this.r.list.filter((x) => (!this.chips.now || this.chipOf(x) === this.chips.now) && (!this.fits.now || x.fit === this.fits.now));
  }
  private fill(): void {
    if (this.turned?.find === 'pass') return this.turned.show((i, more) => this.row(this.r.list[i]!, more));
    // 두 묶음은 함께 거른다: 한쪽의 수는 다른 쪽으로 거른 것 가운데서 센다
    const tally = (list: readonly string[]): ((k: string) => number) => {
      const by = new Map<string, number>();
      for (const k of list) by.set(k, (by.get(k) ?? 0) + 1);
      return (k) => by.get(k) ?? 0;
    };
    const { list } = this.r;
    this.chips.count(tally(list.filter((x) => !this.fits.now || x.fit === this.fits.now).map((x) => this.chipOf(x))));
    this.fits.count(tally(list.filter((x) => !this.chips.now || this.chipOf(x) === this.chips.now).map((x) => x.fit ?? '')));
    const { list: el, more, show } = longList((x: PassRow) => this.row(x));
    show(this.shown());
    this.body.replaceChildren(el, more);
  }

  private build(): HTMLElement[] {
    const { r } = this;
    const note = (...text: (Node | string | null)[]): HTMLElement => h('p', { class: 'note' }, ...text);
    const lost = r.missed.end + r.missed.along + r.missed.edge;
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
      this.fill();
    });
    this.fill();
    const turned = this.turned?.find === 'pass' ? this.turned.nodes : null;
    const sheet = async (): Promise<string> => {
      const [head, ...rows] = await passSheet(r, this.shown(), this.keep.spare, this.kit.host.index()?.shift ?? [0, 0, 0], uiText);
      return withTerms(head as string[], rows, uiText, passTerms(r, 'pass', onlyOf(this.chips.now, this.fits.now), this.keep.spare));
    };
    const passes = r.list.length
      ? [
          h('div', { class: 'clash-least' }, h('label', { class: 'clash-least', title: '필요한 구멍의 크기에 사방으로 더할 만큼입니다. 구멍이 있어도 이보다 좁으면 「여유 모자람」으로 가릅니다. 처음 값 0은 기준을 정하지 않았다는 뜻입니다' }, h('span', {}, '구멍 여유'), spare, h('span', { translate: 'no' }, 'mm')), said),
          ...(turned ?? [
            this.chips.el,
            ...(r.asked ? [this.fits.el] : []),
            h('div', { class: 'compare-acts' }, action('CSV 저장', () => void saveSheet(this.kit.host, sheet, uiText('관통 자리')), { title: '보이는 자리들을 층·격자·크기·필요한 구멍과 함께 CSV 파일에 적습니다. 다음에 이 파일을 골라 견줄 수 있습니다' })),
            this.body,
          ]),
        ]
      : [h('p', { class: 'empty' }, '관이나 덕트가 부재의 두 면을 다 지나는 자리를 찾지 못했습니다.'), ...(turned ?? [])];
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
      ...(r.failed.size ? [note(`메모리가 모자라 견주지 못한 요소 ${fmtCount(r.failed.size)}개`)] : []),
      ...(r.unmade ? [note(`형상을 만들지 못해 견주지 못한 요소 ${fmtCount(r.unmade)}개`)] : []),
      ...(r.cut ? [note('형상 만들기를 도중에 그만둔 모형이라, 만든 형상만 견줬습니다.')] : []),
      ...r.blind.map((name) => note(data(name), ' ', h('span', {}, '해석 기능이 멈춘 파일이라 어느 요소가 설비나 부재인지 읽지 못해 견주지 못했습니다.'))),
      ...(r.asked || this.turned?.find === 'ask' ? this.withAsks(passes) : passes),
    ];
  }

  /** 관통 자리와 구멍 요청의 목록을 바꿔 보는 단추와 그 목록(48차) */
  private withAsks(passes: HTMLElement[]): HTMLElement[] {
    const { r, turned } = this;
    const asks = new AskList(r, this.kit, turned?.find === 'ask' ? turned : null).nodes;
    const idle = new Set(r.asks.filter((x) => !x.runs).map((x) => x.ask)).size;
    const view = h('div');
    const turn = (on: boolean): void => {
      this.keep.asks = on;
      tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(!!i === on)));
      view.replaceChildren(...(on ? asks : passes));
    };
    const tabs = [`관통 자리 ${fmtCount(r.list.length)}곳`, `구멍 요청 ${fmtCount(r.asked)}개`].map((text, i) =>
      action(text, () => {
        this.kit.host.spot(null);
        turn(!!i);
      }),
    );
    turn(turned ? turned.find === 'ask' : this.keep.asks || !r.list.length);
    return [
      h('p', { class: 'note' }, !r.asked ? '견준 파일에 구멍 요청이 없습니다.' : r.mep ? `구멍 요청 ${fmtCount(r.asked)}개 가운데 닿은 설비가 없는 것 ${fmtCount(idle)}개` : '설비가 든 파일이 없어, 구멍 요청에 닿는 설비는 보지 못했습니다.'),
      h('div', { class: 'compare-acts', role: 'group', 'aria-label': '볼 목록' }, ...tabs),
      view,
    ];
  }

  private row(x: PassRow, more: (HTMLElement | null)[] = []): HTMLElement {
    const { r, kit } = this;
    const chip = this.chipOf(x);
    const go = (): void => {
      const parts = [{ e: x.part, color: kit.colors[0] }, ...[x.run, x.also].filter((e) => e >= 0).map((e) => ({ e, color: kit.colors[1] })), ...(x.ask < 0 ? [] : [{ e: x.ask, color: kit.colors[2] }])];
      kit.show(r, { parts, title: '관통 자리', size: sizeOf(x), at: x.at, radius: Math.max(1, x.t * 2, Math.hypot(x.w, x.h) * 1.5) }, li);
    };
    const li = foldRow(
      [
        h('span', { class: 'compare-line' }, h('span', { class: 'badge clash-depth', translate: 'no' }, sizeOf(x)), h('span', { class: 'badge clash-plain' }, chip === 'tight' ? '여유 모자람' : STATES[x.state]), x.fit && h('span', { class: 'badge clash-plain' }, FITS[x.fit])),
        kit.who(r, x.part, kit.colors[0]),
        kit.who(r, x.run, kit.colors[1]),
        x.also < 0 ? null : kit.who(r, x.also, kit.colors[1]),
        x.ask < 0 ? null : kit.who(r, x.ask, kit.colors[2]),
        whereLine(x),
        x.doubt && h('span', { class: 'sub' }, DOUBTS[x.doubt]),
        ...more,
      ],
      () =>
        detail(
          kit,
          [
            x.t ? line('필요한 구멍', plain(sizeOf(needed(x, this.keep.spare)))) : null,
            x.t && x.dia && x.angle > 0.05 ? line('면에서 자른 크기', plain(sizeOf({ ...x, dia: 0 }))) : null,
            x.turn > 0.05 ? line('돌아간 각', plain(`${Number(x.turn.toFixed(1))}°`)) : null,
            x.t ? line('부재 두께', plain(mm(x.t))) : null,
            x.angle > 0.05 ? line('비스듬한 각', plain(`${Number(x.angle.toFixed(1))}°`)) : null,
            x.depth ? line('겹친 깊이', plain(mm(x.depth))) : null,
            x.gap === null ? null : line('구멍 벽까지', gapWord(x.gap, (t) => t)),
            placeLine(x.at, kit.host),
          ],
          go,
          () => this.issue(x),
        ),
      go,
    );
    return li;
  }

  private issue(x: PassRow): Promise<void> {
    const { r, kit } = this;
    // 요청은 GlobalId 없이 이름만 적는다: 설명에 GlobalId가 셋이면 간섭 목록이 어느 짝의 이슈인지 알아보지 못한다
    const ask = x.ask < 0 ? null : named(r, x.ask);
    return fileIssue(
      kit,
      r,
      x,
      [x.part, x.run, ...(x.also < 0 ? [] : [x.also])],
      `${uiText('관통 자리')}: ${[x.run, x.part].map((e) => named(r, e)).map((o) => o.name || o.cls).join(' → ')}`,
      [
        `${uiText(this.chipOf(x) === 'tight' ? '여유 모자람' : STATES[x.state])} · ${sizeOf(x)}${x.doubt ? ` · ${uiText(DOUBTS[x.doubt])}` : ''}`,
        ...(x.fit ? [`${uiText('구멍 요청')}: ${uiText(FITS[x.fit])}${ask ? ` · ${ask.name || ask.cls}` : ''}`] : []),
        ...(x.t ? [`${uiText('필요한 구멍')}: ${sizeOf(needed(x, this.keep.spare))} · ${uiText('부재 두께')}: ${mm(x.t)}`] : []),
      ],
      () => this.nodes[0]!.isConnected,
    );
  }
}
