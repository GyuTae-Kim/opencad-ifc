/**
 * 오른쪽 패널의 「비교」 탭(39차): 지금 연 모형과 앞 판의 IFC 파일을 견줘 더해진 것·빠진 것·바뀐 것을 목록·색·CSV로 보인다. 셈은 compare.ts, 앱에 손대는 일은 CompareHost로만.
 * 앞 판은 따로 띄운 모델 워커에서 형상 없이 읽고, 견주기가 끝나면 그 워커를 버려 메모리를 돌려준다 — 지금 모형·편집은 그대로고 두 모형의 형상을 함께 들고 있지 않는다.
 * 형상은 정의가 다른 요소만 양쪽에서 만들어 견준다. 탭을 열 때 나눠 받는다.
 */
import { trackExport } from 'opencad-site-kit/analytics';
import { TREE_OPENING, type ExpressId, type ModelIndexData } from '../contracts';
import { ModelClient, openErrorText } from './client';
import { CHANGES, comparisonCsv, compareModels, STATES, type Change, type Comparison, type Diff, type Row, type Side } from './compare';
import { csvBlob } from './csv';
import { data, h, logicalText } from './dom';
import { fmtCount, fmtLength, logicalWords } from './format';
import { action, foldRow, longList, paintResults, type ResultHost } from './results';
import { uiText } from './screen';
import { createModelWorker } from './workers';

/** 이 화면이 앱에서 쓰는 것 */
export interface CompareHost extends ResultHost {
  /** 앞 판을 읽을 손님(시험에서 바꿔 끼운다) */
  other?: () => ModelClient;
}

const LOGICAL = /^(TRUE|FALSE|UNKNOWN)?$/;

export class ComparePanel {
  readonly el = h('div', { class: 'compare' });
  private readonly input = h('input', { type: 'file', accept: '.ifc,.ifczip', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
  private file: File | null = null;
  private result: Comparison | null = null;
  /** 견준 뒤에 모형을 고쳤다 */
  private stale = false;
  private state: Row['state'] | null = null;
  private kind: Change | null = null;
  private cls: string | null = null;
  /** 도는 견주기(취소·닫기에서 멈춘다). edited는 도는 동안 모형을 고쳤는지 */
  private running: { client: ModelClient; stop: boolean; edited: boolean } | null = null;

  constructor(private readonly host: CompareHost) {
    this.input.addEventListener('change', () => {
      const f = this.input.files?.[0];
      this.input.value = '';
      if (f) void this.run(f);
    });
    this.draw();
  }

  /** 모형을 닫을 때 */
  close(): void {
    this.stop();
    this.file = this.result = null;
    this.draw();
  }

  /** 모형을 고쳤을 때 */
  changed(): void {
    if (this.running) this.running.edited = true;
    if (!this.result || this.stale) return;
    this.stale = true;
    // 도는 동안에는 진행 화면을 둔다(취소하면 앞 결과를 알림과 함께 다시 그린다)
    if (!this.running) this.draw();
  }

  private stop(): void {
    if (!this.running) return;
    this.running.stop = true;
    this.running.client.dispose();
    this.running = null;
  }

  /** 견주기를 끝내고(취소·실패 포함) 화면을 다시 그린다. 초점이 없어질 「취소」에 있었으면 첫 단추로 */
  private finish(): void {
    const had = this.el.contains(document.activeElement);
    this.stop();
    this.draw();
    if (had) this.el.querySelector('button')?.focus();
  }

  async run(file: File): Promise<void> {
    const index = this.host.index();
    if (!index) return;
    if (!/\.(ifc|ifczip)$/i.test(file.name)) return this.host.notify('error', '.ifc·.ifczip 파일만 열 수 있습니다.');
    this.stop();
    const job = (this.running = { client: this.host.other?.() ?? new ModelClient({ createModelWorker }), stop: false, edited: false });
    const text = h('span', { role: 'status' }, '앞 판을 읽는 중');
    const bar = h('progress', { max: 1, value: 0, 'aria-label': '견주기 진행' });
    const cancel = action('취소', () => this.finish());
    this.el.replaceChildren(this.input, h('div', { class: 'compare-run' }, text, bar, cancel));
    cancel.focus();
    try {
      const bytes = await this.host.read(file);
      if (job.stop) return;
      const { index: before } = await job.client.open(1, file.name, bytes, { geometry: false }, { onProgress: (_, f) => (bar.value = f / 3) }).done;
      if (job.stop || !before) return;
      text.textContent = '견주는 중';
      const sides = await Promise.all([sideOf(this.host.client, index), sideOf(job.client, before)]);
      const r = await compareModels(sides[0], sides[1], (m) => fmtLength(m, index.lengthUnit), (f) => (bar.value = 1 / 3 + (f * 2) / 3), () => job.stop);
      if (job.stop || !r) return;
      this.file = file;
      this.result = r;
      this.stale = job.edited;
      this.state = this.kind = this.cls = null;
      this.finish();
      this.paint();
    } catch (e) {
      if (job.stop) return;
      this.finish();
      this.host.notify('error', () => openErrorText(e));
    }
  }

  // ───────────────────────── 화면 ─────────────────────────

  private draw(): void {
    const r = this.result;
    const open = action(r ? '다른 앞 판 고르기' : '앞 판 고르기', () => this.input.click());
    if (!r) {
      return this.el.replaceChildren(
        this.input,
        h('div', { class: 'compare-acts' }, open),
        h('p', { class: 'empty' }, '지금 연 모형을 앞 판의 IFC 파일과 견줘 더해진 것·빠진 것·바뀐 것을 보입니다. 요소는 GlobalId로 짝을 맞춥니다. 앞 판은 이 기기에서만 읽고 화면에 그리지 않습니다.'),
      );
    }
    const count = (s: Row['state']): number => r.rows.filter((x) => x.state === s).length;
    const acts = h('div', { class: 'compare-acts' }, open);
    const only = action('달라진 것만 보기', () => this.host.isolate(present(rows), '달라진 것'), { title: '아래에 보이는 것만 3D 보기에 남깁니다' });
    if (r.rows.length) {
      acts.append(
        action('색으로 보기', () => this.paint(), { title: '더해진 것과 바뀐 것을 3D 보기에서 색으로 가릅니다' }),
        only,
        action('CSV 저장', () => void this.saveCsv(), { title: '아래에 보이는 줄을 CSV 파일에 적습니다' }),
      );
    }
    const note = (text: string): HTMLElement => h('p', { class: 'note' }, text);
    const notes = [
      this.stale ? h('p', { class: 'note' }, '견준 뒤에 고친 내용은 들어 있지 않습니다.', ' ', action('다시 견주기', () => void this.run(this.file!))) : null,
      r.strangers ? note('GlobalId가 같은 요소가 거의 없습니다. 내보낼 때마다 GlobalId를 새로 붙이는 프로그램의 파일이거나 다른 모형이면 짝을 맞출 수 없어, 대부분이 더해진 것과 빠진 것으로 나옵니다.') : null,
      r.unpaired.now || r.unpaired.old ? note(`GlobalId가 겹치거나 비어 짝을 맞추지 못한 요소: 지금 ${fmtCount(r.unpaired.now)}개, 앞 판 ${fmtCount(r.unpaired.old)}개. 목록에 넣지 않았습니다.`) : null,
    ];
    const head = h('p', { class: 'note compare-file' }, h('span', {}, '앞 판'), ' ', data(this.file!.name), ' · ', h('span', {}, `그대로 ${fmtCount(r.same)}개`));
    const { list, more, show } = longList((x: Row) => this.row(x));
    const found = h('p', { class: 'note', role: 'status' });
    let rows: Row[] = [];
    const redraw = (): void => {
      rows = this.rows();
      only.disabled = !present(rows).length;
      show(rows);
      found.textContent = !r.rows.length ? '두 판에서 달라진 것이 없습니다.' : rows.length < r.rows.length ? (rows.length ? `맞는 것 ${fmtCount(rows.length)}개` : '맞는 것이 없습니다') : '';
    };
    const [added, removed, changed] = (['added', 'removed', 'changed'] as const).map((s) => fmtCount(count(s)));
    const chips = ([['added', `더해진 것 ${added}개`], ['removed', `빠진 것 ${removed}개`], ['changed', `바뀐 것 ${changed}개`]] as const).map(([s, label]) => {
      const b = action(
        label,
        () => {
          const on = this.state !== s;
          this.state = on ? s : null;
          for (const c of chips) c.setAttribute('aria-pressed', String(on && c === b));
          redraw();
        },
        { 'aria-pressed': String(this.state === s), disabled: !count(s) },
      );
      return b;
    });
    redraw();
    this.el.replaceChildren(
      ...[this.input, acts, head, ...notes, r.rows.length ? h('div', { class: 'compare-acts', role: 'group', 'aria-label': '달라진 것 거르기' }, ...chips) : null, r.rows.length > 1 ? this.tools(r, redraw) : null, found, count('removed') ? note('빠진 것은 앞 판에만 있어 3D 보기에는 나오지 않습니다.') : null, list, more].filter((x) => x !== null),
    );
  }

  /** 갈래·클래스 거르기 */
  private tools(r: Comparison, changed: () => void): HTMLElement {
    const pick = <T extends string>(label: string, all: string, options: [T, HTMLOptionElement][], was: T | null, set: (v: T | null) => void): HTMLSelectElement => {
      const el = h('select', { 'aria-label': label }, h('option', { value: '' }, all), ...options.map((o) => o[1]));
      el.value = was ?? '';
      el.addEventListener('change', () => {
        set((el.value || null) as T | null);
        changed();
      });
      return el;
    };
    const kinds = CHANGES.filter(([k]) => r.rows.some((x) => x.diffs.some((d) => d.kind === k)));
    const classes = new Map<string, number>();
    for (const x of r.rows) classes.set(x.cls, (classes.get(x.cls) ?? 0) + 1);
    return h(
      'div',
      { class: 'compare-tools' },
      pick('갈래로 거르기', '바뀐 갈래 모두', kinds.map(([k, word]) => [k, h('option', { value: k }, word)]), this.kind, (v) => (this.kind = v)),
      pick('클래스로 거르기', '모든 클래스', [...classes].sort((a, b) => a[0].localeCompare(b[0])).map(([c, n]) => [c, h('option', { value: c, translate: 'no' }, `${c} (${fmtCount(n)})`)]), this.cls, (v) => (this.cls = v)),
    );
  }

  /** 거른 줄들 */
  private rows(): Row[] {
    return this.result!.rows.filter((r) => (!this.state || r.state === this.state) && (!this.cls || r.cls === this.cls) && (!this.kind || r.diffs.some((d) => d.kind === this.kind)));
  }

  private row(r: Row): HTMLElement {
    const words = CHANGES.filter(([k]) => r.diffs.some((d) => d.kind === k)).map((c) => c[1]);
    return foldRow(
      [
        h('span', { class: 'compare-line' }, h('span', { class: `badge ${r.state}` }, STATES[r.state]), data(r.name || r.guid, 'name')),
        h('span', { class: 'compare-line dim' }, h('span', { class: 'cls', translate: 'no' }, r.cls), r.storey ? data(r.storey) : null, ...words.map((w) => h('span', { class: 'compare-word' }, w))),
      ],
      () => this.detail(r),
      () => void (r.id && this.host.select([r.id], true)),
    );
  }

  private detail(r: Row): HTMLElement {
    const side = (text: string): HTMLElement => (!text ? h('span', { class: 'dim' }, '(없음)') : LOGICAL.test(text) ? logicalText(logicalWords(text)) : data(text));
    const line = (d: Diff): HTMLElement =>
      h('tr', {}, h('th', { scope: 'row' }, d.name ? data(d.name) : d.word!), h('td', {}, ...(d.before === null ? [data(d.after)] : [side(d.before), ' → ', side(d.after)])));
    return h(
      'div',
      { class: 'compare-detail' },
      h('table', { class: 'set-table rel-table' }, h('tbody', {}, ...r.diffs.map(line), h('tr', {}, h('th', { scope: 'row', translate: 'no' }, 'GlobalId'), h('td', {}, data(r.guid))))),
      h('div', { class: 'compare-acts' }, r.id && this.host.narrow() ? action('3D에서 보기', () => this.host.peek()) : null, action('이슈로 적기', () => this.issue(r), { title: '이 줄의 내용과 지금 보는 화면으로 새 이슈를 만듭니다' })),
    );
  }

  // ───────────────────────── 색·저장 ─────────────────────────

  /** 이 줄로 새 이슈 창을 연다(40차). 앞 판에만 있는 요소는 고를 것이 없어 글에만 적는다 */
  private issue(r: Row): void {
    const at = (text: string): string => (!text ? uiText('(없음)') : LOGICAL.test(text) ? uiText(logicalWords(text)[0]!) : text);
    const lines = r.diffs.map((d) => `${d.name ?? uiText(d.word!)}: ${d.before === null ? '' : `${at(d.before)} → `}${at(d.after)}`);
    const title = `${uiText(STATES[r.state])}: ${r.name || r.guid}`;
    this.host.issue(r.id ? [r.id] : [], title, [`${uiText('앞 판과 비교')} — ${this.file!.name}`, [r.cls, r.storey].filter(Boolean).join(' · '), `GlobalId ${r.guid}`, ...lines].filter(Boolean).join('\n'));
  }

  private paint(): void {
    const of = (s: Row['state']): ExpressId[] => present(this.result!.rows.filter((r) => r.state === s));
    paintResults(this.host, '앞 판과 비교', [[STATES.added, [0.18, 0.62, 0.34, 1], of('added')], [STATES.changed, [0.93, 0.55, 0.13, 1], of('changed')]], '그대로인 것');
  }

  private async saveCsv(): Promise<void> {
    try {
      if (await this.host.save(csvBlob(comparisonCsv(this.rows(), uiText)), this.host.exportName('csv', uiText('비교')))) trackExport('csv');
    } catch {
      this.host.notify('error', 'CSV 파일을 저장하지 못했습니다.');
    }
  }
}

/** 지금 모형에 있는 것의 번호 */
const present = (rows: readonly Row[]): ExpressId[] => rows.filter((r) => r.id).map((r) => r.id);

/** 견줄 요소: 공간 트리의 것(개구부는 뚫린 요소의 형상으로 본다. 번호가 0인 마디는 「미배정」 묶음이다) */
export async function sideOf(client: ModelClient, d: ModelIndexData): Promise<Side> {
  const ids = Uint32Array.from(new Set(d.tree.ids.filter((id, i) => id && !(d.tree.flags[i]! & TREE_OPENING))));
  return { ids, guids: await client.guids(ids), query: (q) => client.query(q) };
}
