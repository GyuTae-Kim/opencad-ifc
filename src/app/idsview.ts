/**
 * 오른쪽 패널의 「IDS」 탭(40차): buildingSMART IDS 1.0 요구 파일(.ids)을 골라 지금 연 모형이 요구마다 맞는지, 어긋난 요소와 그 까닭을 보인다.
 * 파일 읽기는 idsfile.ts, 묻기와 글은 idscheck.ts, 셈은 모델 워커(src/ifc/ids). 앱에 손대는 일은 ResultHost로만. 탭을 열거나 .ids 파일을 고를 때 나눠 받는다.
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { ExpressId, IdsFile, IdsMiss, IdsNeed, IdsRow } from '../contracts';
import { csvBlob } from './csv';
import { data, h } from './dom';
import { fmtCount } from './format';
import { counted, facetText, idsCsv, MUSTS, NO_TARGET, needText, runIds, STATES, TROUBLES, whyText, type IdsResult, type IdsState, type Piece } from './idscheck';
import { IdsFileError, readIds } from './idsfile';
import { action, foldRow, longList, paintResults, type ResultHost } from './results';
import { uiText } from './screen';
import './ids.css';

const CHIPS: [IdsState, (n: string) => string][] = [
  ['fail', (n) => `실패 ${n}개`],
  ['pass', (n) => `통과 ${n}개`],
  ['unsure', (n) => `셈하지 못함 ${n}개`],
  ['version', (n) => `다른 IFC 판 ${n}개`],
];

export class IdsPanel {
  readonly el = h('div', { class: 'compare ids' });
  private readonly input = h('input', { type: 'file', accept: '.ids', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  private file: { ids: IdsFile; name: string } | null = null;
  private results: IdsResult[] | null = null;
  /** 검사한 뒤에 모형을 고쳤다 */
  private stale = false;
  private state: IdsState | null = null;
  private running: { stop: boolean; edited: boolean } | null = null;
  /** 지금 모형의 고를 수 있는 것: 트리의 요소는 자신, 형식 개체는 그 형식의 요소들 */
  private reach: { tree: Set<ExpressId>; types: Map<ExpressId, Uint32Array> } = { tree: new Set(), types: new Map() };

  constructor(private readonly host: ResultHost) {
    this.input.addEventListener('change', () => {
      const f = this.input.files?.[0];
      this.input.value = '';
      if (f) void this.load(f, f.name);
    });
    this.draw();
  }

  /** 어긋난 요소들(105차 — 속성 표) */
  get odd(): ExpressId[] {
    return this.results ? this.go(this.results.flatMap((r) => r.rows.map((x) => x.id))) : [];
  }

  /** 모형을 닫을 때 */
  close(): void {
    this.stop();
    this.file = this.results = null;
    this.draw();
  }

  /** 모형을 고쳤을 때 */
  changed(): void {
    if (this.running) this.running.edited = true;
    if (!this.results || this.stale) return;
    this.stale = true;
    if (!this.running) this.draw();
  }

  async load(file: Blob, name: string): Promise<boolean> {
    try {
      const ids = readIds(new Uint8Array(await this.host.read(file)));
      return await this.run({ ids, name });
    } catch (e) {
      this.host.notify('error', e instanceof IdsFileError ? e.message : 'IDS 파일을 읽지 못했습니다.');
      return false;
    }
  }

  private stop(): void {
    if (this.running) this.running.stop = true;
    this.running = null;
  }

  /** 검사를 끝내고(취소·실패 포함) 화면을 다시 그린다. 초점이 없어질 「취소」에 있었으면 첫 단추로 */
  private finish(): void {
    const had = this.el.contains(document.activeElement);
    this.stop();
    this.draw();
    if (had) this.el.querySelector('button')?.focus();
  }

  private async run(file: { ids: IdsFile; name: string }): Promise<boolean> {
    const index = this.host.index();
    if (!index) return false;
    this.stop();
    const job = (this.running = { stop: false, edited: false });
    const bar = h('progress', { max: 1, value: 0, 'aria-label': '검사 진행' });
    const cancel = action('취소', () => this.finish());
    this.el.replaceChildren(this.input, h('div', { class: 'compare-run' }, h('span', { role: 'status' }, '요구를 모형에 대는 중'), bar, cancel));
    cancel.focus();
    try {
      const results = await runIds(file.ids, index.schema, (q) => this.host.client.query(q), (f) => (bar.value = f), () => job.stop);
      if (job.stop || !results) return false;
      this.file = file;
      this.results = results;
      this.stale = job.edited;
      this.state = null;
      this.reach = { tree: new Set(index.tree.ids), types: new Map(index.types.map((t) => [t.id, t.instances])) };
      this.finish();
      return true;
    } catch {
      if (job.stop) return false;
      this.finish();
      this.host.notify('error', '요구를 모형에 대지 못했습니다.');
      return false;
    }
  }

  // ───────────────────────── 화면 ─────────────────────────

  private draw(): void {
    const all = this.results;
    const open = action(all ? '다른 IDS 파일 고르기' : 'IDS 파일 고르기', () => this.input.click());
    if (!all) {
      return this.el.replaceChildren(
        this.input,
        h('div', { class: 'compare-acts' }, open),
        h('p', { class: 'empty' }, '납품 요구 파일(buildingSMART IDS 1.0, .ids)을 골라 지금 연 모형이 요구마다 맞는지 봅니다. 어긋난 요소와 까닭을 목록·색·CSV로 보이고, 이슈로 적을 수 있습니다. 파일은 이 기기에서만 읽습니다.'),
      );
    }
    const { ids, name } = this.file!;
    const shown = (): IdsResult[] => all.filter((r) => !this.state || r.state === this.state);
    const failed = this.go(all.flatMap((r) => r.rows.map((x) => x.id)));
    const acts = h(
      'div',
      { class: 'compare-acts' },
      open,
      action('어긋난 것만 보기', () => this.only(shown()), { title: '아래 요구들에서 어긋난 요소만 3D 보기에 남깁니다', disabled: !failed.length }),
      action('색으로 보기', () => this.paint(shown()), { title: '어긋난 것과 맞는 것을 3D 보기에서 색으로 가릅니다', disabled: !all.some((r) => r.applied.length) }),
      action('CSV 저장', () => void this.saveCsv(shown()), { title: '아래 요구들의 결과를 CSV 파일에 적습니다' }),
    );
    const head = h('p', { class: 'note compare-file' }, data(ids.title || name), ids.version ? ' ' : null, ids.version ? data(ids.version) : null, ' · ', h('span', {}, `요구 ${fmtCount(all.length)}개`));
    const { list, more, show } = longList((r: IdsResult) => this.spec(r));
    const chips = CHIPS.filter(([s]) => s === 'fail' || s === 'pass' || all.some((r) => r.state === s)).map(([s, label]) => {
      const n = all.filter((r) => r.state === s).length;
      const b = action(
        label(fmtCount(n)),
        () => {
          this.state = this.state === s ? null : s;
          for (const c of chips) c.setAttribute('aria-pressed', String(c === b && this.state === s));
          show(shown());
        },
        { 'aria-pressed': String(this.state === s), disabled: !n },
      );
      return b;
    });
    show(shown());
    this.el.replaceChildren(
      this.input,
      acts,
      head,
      ...(this.stale ? [h('p', { class: 'note' }, '검사한 뒤에 고친 내용은 들어 있지 않습니다.', ' ', action('다시 검사', () => void this.run(this.file!)))] : []),
      ...(all.length ? [h('div', { class: 'compare-acts', role: 'group', 'aria-label': '결과로 거르기' }, ...chips)] : []),
      list,
      more,
    );
  }

  private spec(r: IdsResult): HTMLElement {
    const { spec } = r;
    return foldRow(
      [
        h('span', { class: 'compare-line' }, h('span', { class: `badge ids-${r.state}` }, STATES[r.state]), data(spec.name || spec.identifier || '-', 'name')),
        h('span', { class: 'compare-line dim' }, ...(r.state === 'version' ? [data(spec.versions.join(', '))] : [counted(r) ? h('span', {}, `대상 ${fmtCount(r.applied.length)}개`) : null, r.rows.length ? h('span', {}, `어긋난 것 ${fmtCount(r.rows.length)}개`) : null])),
      ],
      () => this.detail(r),
    );
  }

  private detail(r: IdsResult): HTMLElement {
    const { spec } = r;
    const note = (...text: (Node | string)[]): HTMLElement => h('p', { class: 'note' }, ...text);
    const missed = spec.needs.map(() => 0);
    for (const row of r.rows) for (const m of row.misses) missed[m[0]]!++;
    const line = (label: string, ...cells: (Node | string | null)[]): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, ...cells));
    const need = (n: IdsNeed, i: number): HTMLElement =>
      line(
        MUSTS[n.must],
        pieces(facetText(n)),
        n.note ? h('div', { class: 'dim' }, data(n.note)) : null,
        ...r.troubles.filter((t) => t[0] === i && n.k !== 'broken').map((t) => h('div', { class: 'ids-miss' }, h('span', {}, TROUBLES[t[1]]), ' ', data(t[2]))),
        missed[i] ? h('div', { class: 'ids-miss' }, `어긋난 것 ${fmtCount(missed[i])}개`) : null,
      );
    const { list, more, show } = longList((x: IdsRow) => this.row(r, x));
    show(r.rows);
    const pick = this.go(r.rows.map((x) => x.id)).length > 0;
    return h(
      'div',
      { class: 'compare-detail' },
      ...[spec.description, spec.instructions, spec.wants].filter((x) => x !== undefined).map((x) => note(data(x))),
      h('table', { class: 'set-table rel-table' }, h('tbody', {}, ...(spec.occurs === 'prohibited' ? [line(MUSTS.prohibited, ...spec.applies.map((f) => h('div', {}, pieces(facetText(f)))))] : [line('대상', ...spec.applies.map((f) => h('div', {}, pieces(facetText(f))))), ...spec.needs.map(need)]))),
      ...r.troubles.filter((t) => t[0] < 0).map((t) => note(h('span', {}, TROUBLES[t[1]]), ' ', data(t[2]))),
      r.state === 'fail' && !r.applied.length ? note(NO_TARGET) : null,
      r.strange.length ? note(h('span', {}, '이 모형의 IFC 판에 없는 클래스 이름'), ' ', data(r.strange.join(', '))) : null,
      r.unknown ? note(`값이 UNKNOWN인 요소 ${fmtCount(r.unknown)}개는 값이 적힌 것으로 보았습니다.`) : null,
      pick ? h('div', { class: 'compare-acts' }, action('어긋난 것만 보기', () => this.only([r])), action('색으로 보기', () => this.paint([r]))) : null,
      list,
      more,
    );
  }

  private row(r: IdsResult, x: IdsRow): HTMLElement {
    const why = [...new Set(x.misses.map((m) => whyText(m[1])))];
    const ids = this.go([x.id]);
    return foldRow(
      [h('span', { class: 'compare-line' }, data(x.name || x.guid || `#${x.id}`, 'name')), h('span', { class: 'compare-line dim' }, h('span', { class: 'cls', translate: 'no' }, x.cls), ...why.map((w) => h('span', {}, w)))],
      () =>
        h(
          'div',
          { class: 'compare-detail' },
          h(
            'table',
            { class: 'set-table rel-table' },
            h(
              'tbody',
              {},
              ...x.misses.map(([i, w, detail]: IdsMiss) => h('tr', {}, h('th', { scope: 'row' }, pieces(facetText(r.spec.needs[i]!))), h('td', {}, h('div', {}, whyText(w)), detail ? h('div', {}, data(detail)) : null))),
              x.guid ? h('tr', {}, h('th', { scope: 'row', translate: 'no' }, 'GlobalId'), h('td', {}, data(x.guid))) : null,
            ),
          ),
          h('div', { class: 'compare-acts' }, ids.length && this.host.narrow() ? action('3D에서 보기', () => this.host.peek()) : null, action('이슈로 적기', () => this.issue(r, x), { title: '이 줄의 내용과 지금 보는 화면으로 새 이슈를 만듭니다' })),
        ),
      () => void (ids.length && this.host.select(ids, true)),
    );
  }

  // ───────────────────────── 3D·저장·이슈 ─────────────────────────

  /** 개체들 → 화면에서 고를 수 있는 요소들(형식 개체면 그 형식의 요소들). 재질처럼 3D에 없는 것은 빠진다 */
  private go(ids: readonly ExpressId[]): ExpressId[] {
    return [...new Set(ids.flatMap((id) => (this.reach.tree.has(id) ? [id] : [...(this.reach.types.get(id) ?? [])])))];
  }

  private only(list: readonly IdsResult[]): void {
    const ids = this.go(list.flatMap((r) => r.rows.map((x) => x.id)));
    if (ids.length) this.host.isolate(ids, '어긋난 것');
    else this.host.notify('info', '아래 요구들에는 3D 보기에서 고를 수 있는 어긋난 요소가 없습니다.');
  }

  private paint(list: readonly IdsResult[]): void {
    const bad = this.go(list.flatMap((r) => r.rows.map((x) => x.id)));
    const wrong = new Set(bad);
    // 셈하지 못한 요구의 대상은 맞는다고 칠하지 않는다
    const good = this.go(list.filter((r) => r.state !== 'unsure' && !r.troubles.length).flatMap((r) => r.applied)).filter((id) => !wrong.has(id));
    if (!bad.length && !good.length) return this.host.notify('info', '아래 요구들에는 3D 보기에서 칠할 요소가 없습니다.');
    paintResults(this.host, 'IDS 검사', [['어긋난 것', [0.84, 0.24, 0.22, 1], bad], ['맞는 것', [0.18, 0.62, 0.34, 1], good]], '대상이 아닌 것');
  }

  private issue(r: IdsResult, x: IdsRow): void {
    const lines = x.misses.map(([i, w, detail]) => `${needText(r.spec.needs[i]!, uiText)}: ${uiText(whyText(w))}${detail ? ` — ${detail}` : ''}`);
    const about = [`${uiText('IDS 검사')} — ${this.file!.ids.title || this.file!.name}`, r.spec.name, [x.cls, x.name].filter(Boolean).join(' · '), x.guid && `GlobalId ${x.guid}`, ...(x.misses.length ? lines : [uiText(whyText('present'))])];
    this.host.issue(this.go([x.id]), `${r.spec.name || 'IDS'}: ${x.name || x.guid || x.cls}`, about.filter(Boolean).join('\n'));
  }

  private async saveCsv(list: readonly IdsResult[]): Promise<void> {
    try {
      if (await this.host.save(csvBlob(idsCsv(list, uiText)), this.host.exportName('csv', 'IDS'))) trackExport('csv');
    } catch {
      this.host.notify('error', 'CSV 파일을 저장하지 못했습니다.');
    }
  }
}

/** 조건 글: 화면 글은 번역층이 옮기고 파일 글은 그대로 */
const pieces = (all: readonly Piece[]): HTMLElement => h('span', { class: 'ids-facet' }, ...all.flatMap((p, i) => [i ? ' ' : null, 'ui' in p ? h('span', { class: 'dim' }, p.ui) : data(p.file)]));
