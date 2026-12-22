/**
 * 오른쪽 패널의 「비교」 탭(39차): 지금 연 모형과 앞 판의 IFC 파일을 견줘 더해진 것·빠진 것·바뀐 것을 목록·색·CSV로 보인다. 셈은 compare.ts, 앱에 손대는 일은 CompareHost로만.
 * 앞 판은 따로 띄운 모델 워커에서 형상 없이 읽고, 견주기가 끝나면 그 워커를 버려 메모리를 돌려준다 — 지금 모형·편집은 그대로고 두 모형의 형상을 함께 들고 있지 않는다(빠진 것의 형상만 옮겨 온다 — 41차 gonelayer.ts).
 * 형상은 정의가 다른 요소만 양쪽에서 만들어 견준다. 탭을 열 때 나눠 받는다.
 */
import { trackExport } from 'opencad-site-kit/analytics';
import { TREE_OPENING, type ExpressId, type GroupMembers, type ModelIndexData } from '../contracts';
import { ModelClient, openErrorText } from './client';
import { BLOCKS, CHANGES, comparisonCsv, compareModels, STATES, wholeDiffs, type Block, type Change, type Comparison, type Diff, type Row, type Side, type Whole } from './compare';
import { csvBlob } from './csv';
import { data, h, logicalText } from './dom';
import { fmtCount, fmtLength, logicalWords } from './format';
import { GoneLayer, type Extra, type GoneHost } from './gonelayer';
import { action, foldRow, longList, paintResults, type ResultHost } from './results';
import { uiText } from './screen';
import { createModelWorker } from './workers';

/** 이 화면이 앱에서 쓰는 것 */
export interface CompareHost extends ResultHost {
  /** 앞 판을 읽을 손님(시험에서 바꿔 끼운다) */
  other?: () => ModelClient;
  viewer: GoneHost['viewer'];
  /** 앞 판의 요소를 장면에 얹거나(null이면) 걷는다 */
  stage(extra: Extra | null): void;
  /** 3D 보기에 일부만 남겼으면 그 까닭의 글 */
  only(): string | null;
}

/** 「달라진 것만 보기」의 격리 이름 */
const ONLY = '달라진 것';
/** 따로 옮겨진 동이 이보다 많으면 접어 둔다 */
const OPEN_BLOCKS = 5;

const LOGICAL = /^(TRUE|FALSE|UNKNOWN)?$/;

interface Job {
  client: ModelClient;
  stop: boolean;
  edited: boolean;
}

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
  private running: Job | null = null;
  /** 3D 보기에 옅게 얹은 빠진 것(41차)과, 「달라진 것만 보기」에 함께 남길 것, 범례의 그 줄 */
  private readonly gone: GoneLayer;
  private left: ReadonlySet<ExpressId> = new Set();
  private goneKey: HTMLElement | null = null;

  constructor(private readonly host: CompareHost) {
    this.gone = new GoneLayer({
      viewer: () => host.viewer(),
      stage: (extra) => host.stage(extra),
      only: () => {
        const why = host.only();
        return why === null ? null : why === ONLY ? this.left : new Set();
      },
    });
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
    this.gone.clear();
    this.file = this.result = null;
    this.draw();
  }

  /** 앱이 보이기를 다시 걸 때(fresh는 장면을 새로 세운 뒤) */
  dress(fresh = false): void {
    this.gone.dress(fresh);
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
    await this.work(file, 1 / 3, async (job, before, say, bar) => {
      say('견주는 중');
      const sides = await Promise.all([sideOf(this.host.client, index), sideOf(job.client, before)]);
      const r = await compareModels(sides[0], sides[1], (m) => fmtLength(m, index.lengthUnit), (f) => (bar.value = 1 / 3 + f / 2), () => job.stop);
      if (job.stop || !r) return;
      // 앞 판의 워커를 버리기 전에 빠진 것의 형상을 옮겨 온다. 짝을 맞출 수 없던 파일이면 거의 모두가 빠진 것이라, 단추를 누를 때만
      const got = !r.strangers && (await this.fetchGone(job, r, index, say, (f) => (bar.value = 5 / 6 + f / 6)));
      if (job.stop) return;
      if (!got) this.gone.clear();
      this.file = file;
      this.result = r;
      this.stale = job.edited;
      this.state = this.kind = this.cls = null;
      this.finish();
      this.paint();
    });
  }

  /** 앞 판을 따로 띄운 워커로 읽어(진행 막대의 share까지) 일을 시킨다 */
  private async work(file: File, share: number, then: (job: Job, index: ModelIndexData, say: (text: string) => void, bar: HTMLProgressElement) => Promise<void>): Promise<void> {
    this.stop();
    const job: Job = (this.running = { client: this.host.other?.() ?? new ModelClient({ createModelWorker }), stop: false, edited: false });
    const text = h('span', { role: 'status' }, '앞 판을 읽는 중');
    const bar = h('progress', { max: 1, value: 0, 'aria-label': '견주기 진행' });
    const cancel = action('취소', () => this.finish());
    this.el.replaceChildren(this.input, h('div', { class: 'compare-run' }, text, bar, cancel));
    cancel.focus();
    try {
      const bytes = await this.host.read(file);
      if (job.stop) return;
      const { index } = await job.client.open(1, file.name, bytes, { geometry: false }, { onProgress: (_, f) => (bar.value = f * share) }).done;
      if (job.stop || !index) return;
      await then(job, index, (s) => (text.textContent = s), bar);
    } catch (e) {
      if (job.stop) return;
      this.finish();
      this.host.notify('error', () => openErrorText(e));
    }
  }

  /** 빠진 것의 형상을 앞 판에서 옮겨 와 얹는다. 얹을 것이 없거나 만들지 못했으면 false(목록은 그대로 쓴다) */
  private async fetchGone(job: Job, r: Comparison, index: ModelIndexData, say: (text: string) => void, progress: (f: number) => void): Promise<boolean> {
    const lost = r.rows.filter((x) => x.was && !x.group);
    if (!lost.length || !this.host.viewer()) return false;
    say('빠진 것의 형상을 가져오는 중');
    const parts = new Map(lost.map((x) => [x.was!, x.part?.motion]));
    try {
      return await this.gone.load(job.client, lost.map((x) => x.was!), new Set(lost.filter((x) => x.cls === 'IfcSpace').map((x) => x.was!)), index.shift, (id) => parts.get(id) ?? r.whole?.motion, progress, () => job.stop);
    } catch {
      return false;
    }
  }

  /** 「빠진 것 보기」: 아직 옮겨 오지 않았으면 앞 판을 다시 읽는다 */
  private async showGone(on: boolean): Promise<void> {
    const [file, r, index] = [this.file, this.result, this.host.index()];
    if (this.gone.ready || !on || !file || !r || !index) return this.gone.show(on);
    await this.work(file, 2 / 3, async (job, _before, say, bar) => {
      const got = await this.fetchGone(job, r, index, say, (f) => (bar.value = (2 + f) / 3));
      if (job.stop) return;
      this.finish();
      if (got) this.paint();
      else this.host.notify('error', '빠진 것의 형상을 가져오지 못했습니다.');
    });
  }

  // ───────────────────────── 화면 ─────────────────────────

  private draw(): void {
    const r = this.result;
    const open = action(r ? '다른 앞 판 고르기' : '앞 판 고르기', () => this.input.click());
    if (!r) {
      return this.el.replaceChildren(
        this.input,
        h('div', { class: 'compare-acts' }, open),
        h('p', { class: 'empty' }, '지금 연 모형을 앞 판의 IFC 파일과 견줘 더해진 것·빠진 것·바뀐 것을 보입니다. 요소는 GlobalId로 짝을 맞춥니다. 앞 판은 이 기기에서만 읽고, 빠진 것만 3D 보기에 옅게 그립니다.'),
      );
    }
    const count = (s: Row['state']): number => r.rows.filter((x) => x.state === s).length;
    const acts = h('div', { class: 'compare-acts' }, open);
    const only = action('달라진 것만 보기', () => {
      this.left = new Set(rows.flatMap((x) => (x.was && !x.group ? [x.was] : [])));
      this.host.isolate(present(rows), ONLY);
    }, { title: '아래에 보이는 것만 3D 보기에 남깁니다' });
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
    const lost = this.host.viewer() ? r.rows.filter((x) => x.was && !x.group).length : 0;
    if (lost) {
      const see = action('빠진 것 보기', () => {
        const on = !this.gone.on;
        see.setAttribute('aria-pressed', String(on));
        if (this.goneKey) this.goneKey.hidden = !on;
        void this.showGone(on);
      }, { 'aria-pressed': String(this.gone.on), title: '앞 판에만 있는 요소를 3D 보기에 붉고 옅은 면과 점선으로 보입니다. 저장·일람표·측정에는 들어가지 않습니다' });
      acts.append(see);
    }
    const whole = r.whole && this.whole(r.whole);
    const parts = r.parts ? this.blocks(r.parts, r.whole) : [];
    const head = h('p', { class: 'note compare-file' }, h('span', {}, '앞 판'), ' ', data(this.file!.name), ' · ', h('span', {}, `그대로 ${fmtCount(r.same)}개`));
    const { list, more, show } = longList((x: Row) => this.row(x));
    const found = h('p', { class: 'note', role: 'status' });
    let rows: Row[] = [];
    const redraw = (): void => {
      rows = this.rows();
      only.disabled = !present(rows).length;
      show(rows);
      found.textContent = !r.rows.length ? ([r.whole, ...(r.parts ?? [])].some((w) => w && !w.motion.still) ? '함께 옮겨진 것 말고는 달라진 것이 없습니다.' : '두 판에서 달라진 것이 없습니다.') : rows.length < r.rows.length ? (rows.length ? `맞는 것 ${fmtCount(rows.length)}개` : '맞는 것이 없습니다') : '';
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
      ...[this.input, acts, head, whole ?? null, ...parts, ...notes, r.rows.length ? h('div', { class: 'compare-acts', role: 'group', 'aria-label': '달라진 것 거르기' }, ...chips) : null, r.rows.length > 1 ? this.tools(r, redraw) : null, found, count('removed') && !this.host.viewer() ? note('빠진 것은 앞 판에만 있어 3D 보기에는 나오지 않습니다.') : null, list, more].filter((x) => x !== null),
    );
  }

  /** 모형 전체의 이동(41차): 목록의 자리와 형상은 이것을 뺀 차이다 */
  private whole(w: NonNullable<Comparison['whole']>): HTMLElement {
    if (w.motion.still) return h('p', { class: 'note' }, `두 판의 좌표를 적은 자릿수가 다릅니다. ${this.near(w)}까지 어긋난 것은 같은 자리로 보았습니다.`);
    return h(
      'div',
      { class: 'compare-whole' },
      h('p', { class: 'note' }, `모형 전체가 함께 옮겨졌습니다(견준 요소 ${fmtCount(w.of)}개 가운데 ${fmtCount(w.together)}개). 아래의 자리와 형상은 이 이동을 뺀 차이입니다.`),
      h('table', { class: 'set-table rel-table' }, h('tbody', {}, ...this.moved(w).map(line))),
    );
  }

  /** 저마다 옮겨진 동들(42차). 동이 많으면 접어 둔다. 자릿수만 다른 동은 하나씩 적지 않고 한 줄로 */
  private blocks(all: NonNullable<Comparison['parts']>, whole: Whole | undefined): HTMLElement[] {
    const [parts, still] = [all.filter((p) => !p.motion.still), all.filter((p) => p.motion.still).sort((p, q) => q.motion.near - p.motion.near)[0]];
    const also = !!whole && !whole.motion.still;
    const box = h(
      'details',
      { class: 'compare-whole', open: parts.length <= OPEN_BLOCKS },
      h('summary', {}, `따로 옮겨진 동·현장 ${fmtCount(parts.length)}개`),
      h('p', { class: 'note' }, also ? '이 이동은 모형 전체의 이동에 더한 것이 아니라 앞 판의 자리에서 잰 것입니다. 거기 든 요소의 자리와 형상은 이 이동을 뺀 차이입니다.' : '거기 든 요소의 자리와 형상은 아래의 이동을 뺀 차이입니다.'),
      ...parts.map((p) =>
        h(
          'div',
          { class: 'compare-block' },
          h('p', { class: 'note' }, p.cls === 'IfcSite' ? h('span', {}, '동에 들지 않은 현장 부재') : data(p.name || p.guid), ' ', h('span', {}, `(견준 요소 ${fmtCount(p.of)}개 가운데 ${fmtCount(p.together)}개)`)),
          h('table', { class: 'set-table rel-table' }, h('tbody', {}, ...this.moved(p).map(line))),
        ),
      ),
    );
    return [...(still && !whole ? [this.whole(still)] : []), ...(parts.length ? [box] : [])];
  }

  private near(w: Whole): string {
    return fmtLength(w.motion.near, this.host.index()!.lengthUnit);
  }

  private moved(w: Whole | undefined = this.result?.whole): Diff[] {
    return w && !w.motion.still ? wholeDiffs(w.motion, (m) => fmtLength(m, this.host.index()!.lengthUnit)) : [];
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
      () => void this.go(r),
    );
  }

  /** 줄을 눌렀을 때: 지금 모형의 요소는 고르고(묶음은 그 구성원을), 빠진 것은 앞 판의 자리로 간다 */
  private async go(r: Row): Promise<void> {
    this.gone.go(r.was ?? 0);
    const ids = await this.ids(r);
    if (ids.length) this.host.select(ids, true);
  }

  private async ids(r: Row): Promise<ExpressId[]> {
    return !r.id ? [] : r.group ? this.host.client.members(r.id).catch(() => []) : [r.id];
  }

  private detail(r: Row): HTMLElement {
    return h(
      'div',
      { class: 'compare-detail' },
      h('table', { class: 'set-table rel-table' }, h('tbody', {}, ...r.diffs.map(line), h('tr', {}, h('th', { scope: 'row', translate: 'no' }, 'GlobalId'), h('td', {}, data(r.guid))))),
      h('div', { class: 'compare-acts' }, (r.id || (this.gone.on && this.gone.has(r.was))) && this.host.narrow() ? action('3D에서 보기', () => this.host.peek()) : null, action('이슈로 적기', () => void this.issue(r), { title: '이 줄의 내용과 지금 보는 화면으로 새 이슈를 만듭니다' })),
    );
  }

  // ───────────────────────── 색·저장 ─────────────────────────

  /** 이 줄로 새 이슈 창을 연다(40차). 앞 판에만 있는 요소는 고를 것이 없어 글에만 적는다 */
  private async issue(r: Row): Promise<void> {
    const at = (text: string): string => (!text ? uiText('(없음)') : LOGICAL.test(text) ? uiText(logicalWords(text)[0]!) : text);
    const say = (d: Diff): string => `${[d.word && uiText(d.word), d.name].filter(Boolean).join(' ')}${d.before === null && !d.after ? '' : ': '}${d.before === null ? d.after : `${at(d.before)} → ${at(d.after)}`}`;
    const title = `${uiText(STATES[r.state])}: ${r.name || r.guid}`;
    // 자리의 차이는 모형 전체(따로 옮겨진 동이면 그 동)의 이동을 뺀 것이라 그 이동도 함께 적는다
    const of = r.part ? `${uiText(BLOCKS[r.part.cls])}${r.part.cls === 'IfcSite' ? '' : ` ${r.part.name || r.part.guid}`}` : uiText('모형 전체');
    const whole = r.diffs.some((d) => d.kind === 'place') ? this.moved(r.part ?? this.result?.whole).map((d) => `${of} — ${say(d)}`) : [];
    this.host.issue(await this.ids(r), title, [`${uiText('앞 판과 비교')} — ${this.file!.name}`, [r.cls, r.storey].filter(Boolean).join(' · '), `GlobalId ${r.guid}`, ...r.diffs.map(say), ...whole].filter(Boolean).join('\n'));
  }

  private paint(): void {
    const of = (s: Row['state']): ExpressId[] => present(this.result!.rows.filter((r) => r.state === s));
    this.goneKey = this.gone.ready ? h('li', { class: 'legend-item legend-gone' }, h('span', { class: 'swatch', 'aria-hidden': 'true' }), h('span', {}, STATES.removed), h('span', { class: 'count' }, fmtCount(this.gone.count))) : null;
    if (this.goneKey) this.goneKey.hidden = !this.gone.on;
    paintResults(this.host, '앞 판과 비교', [[STATES.added, [0.18, 0.62, 0.34, 1], of('added')], [STATES.changed, [0.93, 0.55, 0.13, 1], of('changed')]], '그대로인 것', this.goneKey ?? undefined);
  }

  private async saveCsv(): Promise<void> {
    try {
      if (await this.host.save(csvBlob(comparisonCsv(this.rows(), uiText, this.moved(), (this.result!.parts ?? []).map((p) => [p, this.moved(p)]))), this.host.exportName('csv', uiText('비교')))) trackExport('csv');
    } catch {
      this.host.notify('error', 'CSV 파일을 저장하지 못했습니다.');
    }
  }
}

/** 바뀐 칸 한 줄 */
function line(d: Diff): HTMLElement {
  const side = (text: string): HTMLElement => (!text ? h('span', { class: 'dim' }, '(없음)') : LOGICAL.test(text) ? logicalText(logicalWords(text)) : data(text));
  const name = d.name ? [data(d.name)] : [];
  return h('tr', {}, h('th', { scope: 'row' }, ...(d.word ? [h('span', {}, d.word), ...(d.name ? [' '] : [])] : []), ...name), h('td', {}, ...(d.before === null ? [data(d.after)] : [side(d.before), ' → ', side(d.after)])));
}

/** 지금 모형에 있는 요소의 번호(존·시스템·그룹은 뺀다) */
const present = (rows: readonly Row[]): ExpressId[] => rows.filter((r) => r.id && !r.group).map((r) => r.id);

/** 구조 자료의 마디마다 그것이 든 가장 가까운 동(IfcBuilding), 없으면 현장(IfcSite) */
function blocksOf({ tree: t, classes }: ModelIndexData): (node: number) => number {
  const code = (name: string): number => classes.find((c) => c.name === name)?.cls ?? -1;
  const [building, site] = [code('IfcBuilding'), code('IfcSite')];
  return (node) => {
    let n = node;
    while (n >= 0 && t.cls[n] !== building) n = t.parent[n]!;
    if (n >= 0) return n;
    for (n = node; n >= 0 && t.cls[n] !== site; ) n = t.parent[n]!;
    return n;
  };
}

/** 견줄 것: 공간 트리의 요소(개구부는 뚫린 요소의 형상으로 본다. 번호가 0인 마디는 「미배정」 묶음이다)와 존·시스템·그룹(41차) */
export async function sideOf(client: ModelClient, d: ModelIndexData): Promise<Side> {
  const lists = await client.query<GroupMembers[]>({ q: 'groups' });
  const ids = Uint32Array.from(new Set([...d.tree.ids.filter((id, i) => id && !(d.tree.flags[i]! & TREE_OPENING)), ...lists.map((g) => g.id)]));
  const members = Uint32Array.from(new Set(lists.flatMap((g) => Array.from(g.members))));
  const [guids, names] = await Promise.all([client.guids(ids), client.guids(members)]);
  const guid = new Map(Array.from(members, (id, i) => [id, names[i]!]));
  const { shift, tree } = d;
  const block = blocksOf(d);
  const at = new Map(Array.from(tree.ids, (id, n) => [id, block(n)]));
  const tops = [...new Set(at.values())].filter((n) => n >= 0);
  const named = await client.guids(Uint32Array.from(tops, (n) => tree.ids[n]!));
  const blocks = new Map(tops.map((n, i): [number, Block] => [n, { cls: d.classes.find((c) => c.cls === tree.cls[n])!.name as Block['cls'], guid: named[i]!, name: tree.names[n]! }]));
  return {
    ids,
    guids,
    query: (q) => client.query(q),
    grids: new Map(d.grids?.map((g) => [g.id, g.axes.map((a) => ({ tag: a.tag, points: a.points.map((v, i) => v + shift[i % 3]!) }))])),
    blocks: Array.from(ids, (id) => blocks.get(at.get(id) ?? -1)),
    groups: new Map(lists.map((g) => [g.id, { ids: Array.from(g.members), guids: Array.from(g.members, (id) => guid.get(id)!) }])),
  };
}
