/**
 * 간섭 탭의 「관통 자리」 결과(47차): 관이 벽·바닥을 지나는 자리의 목록과 CSV. 셈은 pass.ts, 찾을 것을 고르는 칸과 3D에서 짚는 일은 clashview.ts.
 * 구멍 요청이 있으면(48차) 자리마다 요청에 담기는지를 함께 적고, 요청의 목록(askview.ts)으로 바꿔 볼 수 있다.
 * 앞에 저장한 CSV와 견주면(49차 — passturns.ts) 그 목록이 갈래로 나뉜다.
 * 구멍의 여유와 묶는 거리(50차 — passjoin.ts)는 결과에서 넣는다: 다시 찾지 않고 필요한 구멍의 크기와 「여유 모자람」, 묶은 것만 새로 셈한다.
 * 처음 값은 여유 0과 묶지 않음이다: 아무 기준도 대지 않았다는 뜻이다
 */
import type { Watch } from './client';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { AskList, Chips, detail, fileIssue, layerLines, line, mm, onlyOf, placeLine, plain, sheetTool, whereLine, type PassKit, type Turned } from './askview';
import { inTurns, named, withTerms } from './clash';
import { layerNodes, type LayerText } from './laptext';
import { DOUBTS, FITS, gapWord, isJoin, needed, passSheet, runsOf, sizeOf, STATES, tight, type Hole, type PassResult, type PassRow } from './pass';
import type { State } from './passgeom';
import { joinPasses, type Joined } from './passjoin';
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
/** 결과에서 넣는 값. 다시 찾아도 남게 탭이 쥔다 */
export interface PassKeep {
  /** 구멍의 여유와 묶는 거리(m). 묶지 않으면 null */
  spare: number;
  join: number | null;
  /** 요청의 목록을 보는지 */
  asks: boolean;
  /** 묶는 셈의 차례: 값을 바꾸거나 다시 찾으면 앞의 셈은 그만둔다 */
  turn: number;
}
/** 묶은 것의 줄에 이름을 다 적는 관의 수 */
const NAMED = 3;
const MISSED = { end: '끝이 속에 있음', along: '나란히 묻힘', edge: '모서리에 걸침' } as const;

export class PassList {
  /** 탭에 놓을 것들 */
  readonly nodes: HTMLElement[];
  private readonly chips = new Chips('결과로 거르기', CHIPS, () => this.fill());
  private readonly fits = new Chips('요청으로 거르기', FIT_CHIPS, () => this.fill());
  private readonly body = h('div');
  /** 묶은 결과를 알리는 줄 */
  private readonly told = h('p', { class: 'note', role: 'status', hidden: true });
  /** 적힌 크기가 형상과 다른 요청들. 담기는지는 형상으로 보았다 */
  private readonly odd: ReadonlySet<number>;
  /** 지금 보이는 목록의 여유와 묶은 것: 셈하는 동안은 앞의 것 그대로다 */
  private spare = 0;
  private joined: Joined | null = null;

  /** turned: 앞 결과와 견줬으면 그것 */
  constructor(
    readonly r: PassResult,
    private readonly kit: PassKit,
    private readonly keep: PassKeep,
    readonly turned: Turned | null = null,
  ) {
    this.odd = new Set(r.asks.filter((x) => x.odd.length).map((x) => x.ask));
    this.nodes = this.build();
  }

  private chipOf(x: PassRow): Chip {
    return tight(x, this.spare) ? 'tight' : x.state;
  }

  /** 넣은 여유와 거리로 다시 셈해 그린다. 묶지 않으면 바로, 묶으면 조금씩 셈해 다 되었을 때 한꺼번에 */
  private async refresh(): Promise<void> {
    const { join, spare } = this.keep;
    const mine = ++this.keep.turn;
    let joined: Joined | null = null;
    if (join !== null && this.r.list.length) {
      this.told.hidden = false;
      this.told.replaceChildren(h('span', {}, '묶는 중…'));
      joined = await inTurns(joinPasses(this.r, join, spare), () => undefined, () => this.keep.turn !== mine);
      if (!joined || this.keep.turn !== mine) return;
    }
    [this.spare, this.joined] = [spare, joined];
    this.told.hidden = !joined;
    if (joined)
      this.told.replaceChildren(
        h('span', {}, joined.by.size ? `관통 자리 ${fmtCount(joined.by.size)}곳을 구멍 ${fmtCount(joined.holes.filter(isJoin).length)}개로 묶었습니다.` : '이 거리 안에 묶을 자리가 없습니다.'),
        ...(joined.lost ? [' ', h('span', {}, `메모리가 모자라 묶지 못한 자리 ${fmtCount(joined.lost)}곳`)] : []),
      );
    this.fill();
  }

  private holes(): readonly Hole[] {
    return this.joined?.holes ?? this.r.list;
  }
  private shown(): Hole[] {
    return this.holes().filter((x) => (!this.chips.now || this.chipOf(x) === this.chips.now) && (!this.fits.now || x.fit === this.fits.now));
  }
  private fill(): void {
    if (this.turned?.find === 'pass') return this.turned.show((i, more) => this.row(this.r.list[i]!, more), this.spare, this.joined);
    // 두 묶음은 함께 거른다: 한쪽의 수는 다른 쪽으로 거른 것 가운데서 센다
    const tally = (list: readonly string[]): ((k: string) => number) => {
      const by = new Map<string, number>();
      for (const k of list) by.set(k, (by.get(k) ?? 0) + 1);
      return (k) => by.get(k) ?? 0;
    };
    const list = this.holes();
    this.chips.count(tally(list.filter((x) => !this.fits.now || x.fit === this.fits.now).map((x) => this.chipOf(x))));
    this.fits.count(tally(list.filter((x) => !this.chips.now || this.chipOf(x) === this.chips.now).map((x) => x.fit ?? '')));
    const { list: el, more, show } = longList((x: Hole) => this.row(x));
    show(this.shown());
    this.body.replaceChildren(el, more);
  }

  private build(): HTMLElement[] {
    const { r } = this;
    const note = (...text: (Node | string | null)[]): HTMLElement => h('p', { class: 'note' }, ...text);
    const lost = r.missed.end + r.missed.along + r.missed.edge;
    /** 거리를 넣는 칸 하나(mm)와 그 잘못을 알리는 글. 비울 수 있으면 빈 칸은 null */
    const field = (label: string, title: string, id: string, now: number | null, set: (v: number | null) => void, blank?: string): HTMLElement => {
      const said = h('span', { id, class: 'sub', role: 'status' });
      const el = h('input', { type: 'text', inputmode: 'decimal', value: now === null ? '' : String(Number((now * 1000).toFixed(3))), 'aria-describedby': id, ...(blank ? { placeholder: blank } : {}) });
      el.addEventListener('change', () => {
        const none = !!blank && !el.value.trim();
        const { v, note: why } = none ? { v: 0 } : readNumber(el.value, 'mm');
        const bad = v === undefined ? why! : v < 0 ? '0 이상으로 넣어 주세요' : '';
        said.textContent = bad;
        if (bad) return el.setAttribute('aria-invalid', 'true');
        el.removeAttribute('aria-invalid');
        set(none ? null : v! / 1000);
        this.kit.host.spot(null);
        void this.refresh();
      });
      return h('div', { class: 'clash-least' }, h('label', { class: 'clash-least', title }, h('span', {}, label), el, h('span', { translate: 'no' }, 'mm')), said);
    };
    this.spare = this.keep.spare;
    this.fill();
    if (this.keep.join !== null) void this.refresh();
    const turned = this.turned?.find === 'pass' ? this.turned.nodes : null;
    const sheet = async (watch: Watch): Promise<string> => {
      // 조건은 누른 때의 것: 만드는 동안 거르기나 여유를 바꾸면 줄과 어긋난다(69차)
      const terms = passTerms(r, 'pass', onlyOf(this.chips.now, this.fits.now), this.spare, this.joined?.join ?? null);
      const [head, ...rows] = await passSheet(r, this.shown(), this.spare, this.kit.host.index()?.shift ?? [0, 0, 0], uiText, this.joined, (list) => layerLines(this.kit, r, list, watch));
      return withTerms(head as string[], rows, uiText, terms);
    };
    const passes = r.list.length
      ? [
          field('구멍 여유', '필요한 구멍의 크기에 사방으로 더할 만큼입니다. 구멍이 있어도 이보다 좁으면 「여유 모자람」으로 가릅니다. 처음 값 0은 기준을 정하지 않았다는 뜻입니다', 'pass-said', this.keep.spare, (v) => (this.keep.spare = v!)),
          field('묶는 거리', '같은 부재의 같은 두 면을 지나는 관들의 필요한 구멍이 이 거리 안에 있으면 네모 구멍 하나로 묶습니다. 거리는 구멍 여유를 더한 뒤의 구멍 가장자리끼리, 곧 두 구멍 사이에 남을 살의 폭입니다. 비워 두면 묶지 않습니다', 'pass-join-said', this.keep.join, (v) => (this.keep.join = v), '묶지 않음'),
          this.told,
          ...(turned ?? [
            this.chips.el,
            ...(r.asked ? [this.fits.el] : []),
            h('div', { class: 'compare-acts' }, ...sheetTool(this.kit.host, () => uiText('관통 자리'), '보이는 자리들을 층·격자·크기·필요한 구멍과 함께 CSV 파일에 적습니다. 다음에 이 파일을 골라 견줄 수 있습니다', sheet)),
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
      ...(r.half ? [note(`형상을 끝까지 만들지 못한 요소 ${fmtCount(r.half)}개는 구멍이 덜 뚫리거나 덜 잘린 모양입니다. 이미 난 구멍을 지나는 배관과 덕트도 겹친 것으로 나올 수 있습니다.`)] : []),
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

  /** 줄 하나. 묶은 것이면 든 자리마다의 줄이 펼친 칸에 있다. inner: 그 안의 줄인지 */
  private row(x: Hole, more: (HTMLElement | null)[] = [], inner = false): HTMLElement {
    const { r, kit } = this;
    const chip = this.chipOf(x);
    const runs = runsOf(r, x);
    const rows = isJoin(x) ? x.rows.map((i) => r.list[i]!) : [];
    const hole = rows.length || inner ? null : this.joined?.by.get(x)?.hole;
    const go = (): void => {
      const parts = [{ e: x.part, color: kit.colors[0] }, ...runs.map((e) => ({ e, color: kit.colors[1] })), ...(x.ask < 0 ? [] : [{ e: x.ask, color: kit.colors[2] }])];
      kit.show(r, { parts, title: rows.length ? '묶은 구멍' : '관통 자리', size: sizeOf(x), at: x.at, radius: Math.max(1, x.t * 2, Math.hypot(x.w, x.h) * 1.5) }, li);
    };
    const li = foldRow(
      [
        h('span', { class: 'compare-line' }, h('span', { class: 'badge clash-depth', translate: 'no' }, sizeOf(x)), h('span', { class: 'badge clash-plain' }, chip === 'tight' ? '여유 모자람' : STATES[x.state]), x.fit && h('span', { class: 'badge clash-plain' }, FITS[x.fit]), rows.length ? h('span', { class: 'badge clash-plain' }, `자리 ${fmtCount(rows.length)}곳 묶음`) : null),
        kit.who(r, x.part, kit.colors[0]),
        ...runs.slice(0, NAMED).map((e) => kit.who(r, e, kit.colors[1])),
        runs.length > NAMED ? h('span', { class: 'sub' }, `그 밖의 설비 ${fmtCount(runs.length - NAMED)}개`) : null,
        x.ask < 0 ? null : kit.who(r, x.ask, kit.colors[2]),
        whereLine(x),
        x.doubt && h('span', { class: 'sub' }, DOUBTS[x.doubt]),
        this.odd.has(x.ask) ? h('span', { class: 'sub' }, '요청에 적힌 크기가 형상과 다름') : null,
        hole ? h('span', { class: 'sub' }, h('span', {}, '묶은 구멍'), ': ', plain(sizeOf(needed(hole, this.spare)))) : null,
        ...more,
      ],
      () => {
        const el = detail(
          kit,
          [
            x.t ? line('필요한 구멍', plain(sizeOf(needed(x, this.spare)))) : null,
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
        );
        // 켜로 된 부재면 지나는 켜들을 물어 표에 더한다(62차)
        const told = (s: LayerText[] | string): (Node | string)[] => (typeof s === 'string' ? layerNodes(s) : s.map((p) => h('div', {}, ...layerNodes([p]))));
        void kit.layers(r, [x]).then(
          ([s]) => void (s && el.querySelector('tbody')!.append(line('지나는 켜', ...told(s)))),
          () => undefined,
        );
        if (rows.length) {
          const { list, more, show } = longList((y: PassRow) => this.row(y, [], true));
          show(rows);
          el.append(h('span', { class: 'sub' }, '묶은 구멍에 든 자리'), list, more);
        }
        return el;
      },
      go,
    );
    return li;
  }

  private async issue(x: Hole): Promise<void> {
    const { r, kit, joined } = this;
    const [layers] = await layerLines(kit, r, [x]).catch(() => []);
    const runs = runsOf(r, x);
    const [run, part] = [x.run, x.part].map((e) => named(r, e)).map((o) => o.name || o.cls);
    // 요청은 GlobalId 없이 이름만 적는다: 설명에 GlobalId가 셋이면 간섭 목록이 어느 짝의 이슈인지 알아보지 못한다
    const ask = x.ask < 0 ? null : named(r, x.ask);
    return fileIssue(
      kit,
      r,
      x,
      [x.part, ...runs],
      `${uiText('관통 자리')}: ${run}${isJoin(x) && runs.length > 1 ? ` (+${runs.length - 1})` : ''} → ${part}`,
      [
        `${uiText(this.chipOf(x) === 'tight' ? '여유 모자람' : STATES[x.state])} · ${sizeOf(x)}${x.doubt ? ` · ${uiText(DOUBTS[x.doubt])}` : ''}`,
        ...(x.fit ? [`${uiText('구멍 요청')}: ${uiText(FITS[x.fit])}${ask ? ` · ${ask.name || ask.cls}` : ''}`] : []),
        ...(x.t ? [`${uiText('필요한 구멍')}: ${sizeOf(needed(x, this.spare))} · ${uiText('부재 두께')}: ${mm(x.t)}`] : []),
        ...(layers ? [`${uiText('지나는 켜')}: ${layers}`] : []),
        ...(isJoin(x) && joined ? [`${uiText(`자리 ${fmtCount(x.rows.length)}곳 묶음`)} · ${uiText('묶는 거리')}: ${mm(joined.join)} · ${uiText('구멍 여유')}: ${mm(joined.spare)}`] : []),
      ],
      () => this.nodes[0]!.isConnected,
    );
  }
}
