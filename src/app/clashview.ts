/**
 * 오른쪽 패널의 「간섭」 탭(43차): 견줄 파일·요소·최소 깊이을 고르고, 실제로 겹친 짝을 깊은 것부터 보인다. 누르면 그 자리로 가서 두 요소를 색으로 가른다.
 * 셈은 clash.ts, 깊이는 clashgeom.ts. 앱에 손대는 일은 ClashHost로만. 탭을 열 때 나눠 받는다.
 */
import { trackExport } from 'opencad-site-kit/analytics';
import type { Rgba } from '../contracts';
import { clashCsv, depthText, guidsOf, KINDS, LEAST, named, runClashes, viewRadius, WHYS, type ClashAsk, type ClashFile, type ClashResult, type ClashRow, type ClassPick, type FilePick } from './clash';
import { pairKey, SeenPairs, type SeenState } from './clashseen';
import { csvBlob } from './csv';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { action, foldRow, longList, type ResultHost } from './results';
import { uiText } from './screen';
import { cssColor } from './visibility';
import './clash.css';

/** 두 요소를 가르는 색(색을 가려 보기 어려운 눈에도 갈리는 주황과 파랑) */
const COLORS: readonly [Rgba, Rgba] = [[0.93, 0.42, 0.05, 1], [0.1, 0.42, 0.88, 1]];

export interface ClashHost extends ResultHost {
  /** 견줄 파일들(첫 모형이 맨 앞). 형상을 아직 만들고 있으면 null */
  files(): ClashFile[] | null;
  /** 요소의 그물 id(겹친 파일은 k > 0). 걷은 파일이면 빈 목록 */
  meshesOf(k: number, id: number): readonly string[];
  /** 이 그물들을 색으로 가르고 나머지는 옅게 한 뒤 그 자리로 간다. null이면 끈다 */
  spot(colors: Map<string, Rgba> | null, legend?: HTMLElement, at?: [number, number, number], radius?: number): void;
}

type Chip = 'cross' | 'in' | 'same';
const CHIPS: [Chip, (n: string) => string][] = [
  ['cross', (n) => `파고듦 ${n}개`],
  ['in', (n) => `안에 듦 ${n}개`],
  ['same', (n) => `같은 자리 ${n}개`],
];
const chipOf = (x: ClashRow): Chip => (x.kind === 'same' ? 'same' : x.kind === 'in' || x.kind === 'holds' ? 'in' : 'cross');
const SHORT: Record<Chip, string> = { cross: '파고듦', in: '안에 듦', same: '같은 자리' };

const keyOf = (files: readonly ClashFile[]): string => files.map((f) => f.k).join();

export class ClashPanel {
  readonly el = h('div', { class: 'compare clash' });
  private result: ClashResult | null = null;
  /** 찾은 뒤에 모형이나 겹친 파일이 바뀌었다 */
  private stale = false;
  private running: { stop: boolean; edited: boolean } | null = null;
  private ask: ClashAsk = { files: 'across', classes: ['', ''], least: LEAST };
  private chip: Chip | null = null;
  /** 당연한 겹침도 보기 · 요소마다 묶기 */
  private natural = false;
  private grouped = false;
  /** 살핀 짝(이 기기에만 — 44차), 결과에 든 요소의 GlobalId, 살핀 것 숨기기, 짝마다 보이는 줄의 표시를 다시 쓰는 일 */
  private readonly seen = new SeenPairs();
  private guids = new Map<number, string>();
  private unseen = false;
  private marks = new Map<string, (() => void)[]>();
  /** 지금 짚은 줄 */
  private lit: HTMLElement | null = null;
  /** 폼을 그릴 때의 파일들(바뀌었는지 가린다) */
  private drawn = '';

  constructor(private readonly host: ClashHost) {
    this.draw();
  }

  /** 모형을 닫을 때 */
  close(): void {
    this.stop();
    this.result = null;
    this.ask = { ...this.ask, files: 'across' };
    this.draw();
  }

  /** 모형을 고쳤거나 겹친 파일이 바뀌었을 때 */
  changed(): void {
    if (this.running) {
      this.running.edited = true;
      return;
    }
    const now = this.host.files() ?? [];
    const has = (k: number): boolean => now.some((x) => x.k === k);
    // 이미 바뀌었다고 알린 뒤라면 고칠 때마다 목록을 새로 그려 펼친 줄과 굴린 자리를 잃게 하지 않는다
    if (keyOf(now) === this.drawn && (this.stale || !this.result)) return;
    // 결과에 든 파일을 걷었으면 그 줄들은 가리킬 것이 없다
    if (this.result?.files.some((f) => !has(f.k))) {
      this.host.spot(null);
      this.result = null;
    }
    if (typeof this.ask.files !== 'string' && !this.ask.files.every(has)) this.ask = { ...this.ask, files: 'across' };
    this.stale = !!this.result;
    this.draw();
  }

  /** 3D의 강조가 꺼졌을 때(앱도 숨기기·색칠·Esc로 끈다) */
  unlit(): void {
    this.lit?.classList.remove('on');
    this.lit = null;
  }

  private stop(): void {
    if (this.running) this.running.stop = true;
    this.running = null;
  }

  /** 찾기를 끝내고(취소·실패 포함) 다시 그린다. 초점이 없어질 「취소」에 있었으면 찾기 단추로 */
  private finish(): void {
    const had = this.el.contains(document.activeElement);
    this.stop();
    this.draw();
    if (had) this.el.querySelector<HTMLElement>('.clash-go')?.focus();
  }

  private async run(ask: ClashAsk): Promise<void> {
    const files = this.host.files();
    if (!files) {
      this.host.notify('info', '형상을 다 만든 뒤에 찾을 수 있습니다.');
      return;
    }
    this.stop();
    this.host.spot(null);
    this.ask = ask;
    const job = (this.running = { stop: false, edited: false });
    const bar = h('progress', { max: 1, value: 0, 'aria-label': '간섭 찾기 진행' });
    const cancel = action('취소', () => this.finish());
    this.el.replaceChildren(h('div', { class: 'compare-run' }, h('span', { role: 'status' }, '간섭을 찾는 중'), bar, cancel));
    cancel.focus();
    try {
      const r = await runClashes(files, ask.files === 'across' && files.length < 2 ? { ...ask, files: 'within' } : ask, (f) => (bar.value = f), () => job.stop);
      if (job.stop || !r) return;
      const guids = await this.known(r);
      if (job.stop) return;
      this.guids = guids;
      this.result = r;
      this.stale = false;
      this.chip = null;
      this.finish();
      // 찾는 동안 고쳤거나 겹친 파일을 걷었다
      if (job.edited) this.changed();
    } catch (e) {
      if (job.stop) return;
      this.finish();
      this.host.notify('error', e instanceof RangeError ? '메모리가 모자라 간섭을 끝까지 찾지 못했습니다. 견줄 파일이나 클래스를 좁혀 주세요.' : '간섭을 찾지 못했습니다.');
    }
  }

  /** 부딪힌 요소의 GlobalId. 한 파일의 두 요소가 같은 것을 쓰면 어느 것인지 가릴 수 없어 뺀다 */
  private async known(r: ClashResult): Promise<Map<number, string>> {
    const ids = new Set<number>();
    for (let i = 0; i < r.count; i++) ids.add(r.row(i).a).add(r.row(i).b);
    const guids = await guidsOf(r, ids);
    const owner = new Map<string, number>();
    const twice: number[] = [];
    for (const [e, guid] of guids) {
      const key = `${r.file[e]} ${guid}`;
      const first = owner.get(key);
      if (first === undefined) owner.set(key, e);
      else twice.push(first, e);
    }
    for (const e of twice) guids.set(e, '');
    return guids;
  }

  private keyOf(x: ClashRow): string | null {
    return pairKey(this.guids.get(x.a), this.guids.get(x.b));
  }

  private state(x: ClashRow): SeenState {
    return this.seen.state(this.keyOf(x), x.depth);
  }

  // ───────────────────────── 화면 ─────────────────────────

  private draw(): void {
    this.lit = null;
    const r = this.result;
    const form = this.form();
    if (!r) {
      return this.el.replaceChildren(
        form,
        h('p', { class: 'empty' }, '두 요소의 입체가 실제로 겹친 곳을 찾습니다. 면이나 모서리만 맞닿은 것은 부딪힌 것이 아닙니다. 다른 IFC를 겹쳐 두면 건축·구조·설비 사이도 볼 수 있습니다. 파일은 이 기기에서만 읽습니다.'),
      );
    }
    const why = new Map<number, number>();
    const count = { cross: 0, in: 0, same: 0 };
    for (let i = 0; i < r.count; i++) {
      const x = r.row(i);
      if (x.why) why.set(x.why, (why.get(x.why) ?? 0) + 1);
      if ((!x.why || this.natural) && !(this.unseen && this.state(x) === 'seen')) count[chipOf(x)]++;
    }
    const usual = [...why.values()].reduce((a, b) => a + b, 0);
    /** 거른 줄의 번호(깊은 것부터) */
    const shown = (): number[] => {
      const out: number[] = [];
      for (let i = 0; i < r.count; i++) {
        const x = r.row(i);
        if ((!x.why || this.natural) && (!this.chip || chipOf(x) === this.chip) && !(this.unseen && this.state(x) === 'seen')) out.push(i);
      }
      return out;
    };
    const known = h('p', { class: 'note' });
    /** 살핀 수를 다시 센다(표시를 바꿀 때마다) */
    const tally = (): void => {
      let n = 0;
      for (let i = 0; i < r.count; i++) {
        const x = r.row(i);
        if ((!x.why || this.natural) && this.state(x) === 'seen') n++;
      }
      known.hidden = hide.hidden = !n && !this.unseen;
      known.textContent = `살핀 짝 ${fmtCount(n)}개. 이 표시는 이 기기의 이 브라우저에만 저장합니다.`;
    };
    const body = h('div');
    const fill = (): void => {
      this.lit = null;
      this.marks = new Map();
      const rows = shown();
      if (!rows.length) return body.replaceChildren(h('p', { class: 'empty' }, this.unseen && pairs ? '살핀 것을 빼면 남은 짝이 없습니다.' : '부딪힌 곳을 찾지 못했습니다.'));
      if (!this.grouped) {
        const { list, more, show } = longList((i: number) => this.pair(r, r.row(i), tally));
        show(rows);
        return body.replaceChildren(list, more);
      }
      const by = new Map<number, number[]>();
      for (const i of rows) for (const e of [r.row(i).a, r.row(i).b]) (by.get(e) ?? by.set(e, []).get(e)!).push(i);
      const { list, more, show } = longList(([e, own]: [number, number[]]) => this.element(r, e, own, tally));
      // 부딪힌 곳이 많은 것부터, 같으면 깊은 것부터(줄 번호가 곧 깊이의 차례다)
      show([...by].sort((x, y) => y[1].length - x[1].length || x[1][0]! - y[1][0]!));
      body.replaceChildren(list, more);
    };
    const toggle = (label: string, on: boolean, run: () => void, attrs: Record<string, string | boolean> = {}): HTMLButtonElement => action(label, run, { 'aria-pressed': String(on), ...attrs });
    const chips = CHIPS.map(([k, label]) =>
      toggle(
        label(fmtCount(count[k])),
        this.chip === k,
        () => {
          this.chip = this.chip === k ? null : k;
          chips.forEach((c, i) => c.setAttribute('aria-pressed', String(CHIPS[i]![0] === this.chip)));
          fill();
        },
        { disabled: !count[k] },
      ),
    );
    const again = (key: string, run: () => void) => (): void => {
      run();
      this.host.spot(null);
      this.draw();
      this.el.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus();
    };
    const pairs = r.count - (this.natural ? 0 : usual);
    const hide = toggle('살핀 것 숨기기', this.unseen, again('seen', () => (this.unseen = !this.unseen)), { 'data-key': 'seen' });
    tally();
    const note = (...text: (Node | string | null)[]): HTMLElement => h('p', { class: 'note' }, ...text);
    const failed = r.failed.length;
    this.el.replaceChildren(
      form,
      h('p', { class: 'note', role: 'status' }, `요소 ${fmtCount(r.elements)}개에서 부딪힌 짝 ${fmtCount(pairs)}개`),
      ...(this.stale ? [note('찾은 뒤에 바뀐 내용은 들어 있지 않습니다.', ' ', action('다시 찾기', () => void this.run(this.ask)))] : []),
      ...(usual
        ? [
            note(
              h('span', {}, this.natural ? `당연한 겹침 ${fmtCount(usual)}개를 함께 보입니다.` : `당연한 겹침 ${fmtCount(usual)}개를 뺐습니다.`),
              ' ',
              ...[...why].sort((a, b) => b[1] - a[1]).flatMap(([w, n], i) => [i ? ' · ' : null, h('span', {}, WHYS[w]!), ` ${fmtCount(n)}`]),
            ),
          ]
        : []),
      ...(r.open.length ? [note(`닫히지 않은 형상 ${fmtCount(r.open.length)}개는 안과 밖을 알 수 없어, 면이 뚫고 지나간 것만 찾았습니다.`, ' ', this.pickOpen(r))] : []),
      ...(failed ? [note(`메모리가 모자라 견주지 못한 요소 ${fmtCount(failed)}개`)] : []),
      ...(r.unmade ? [note(`형상을 만들지 못해 견주지 못한 요소 ${fmtCount(r.unmade)}개`)] : []),
      ...(r.cut ? [note('형상 만들기를 도중에 그만둔 모형이라, 만든 형상만 견줬습니다.')] : []),
      ...(r.rough ? [note(`형상이 복잡해 깊이를 어림한 짝 ${fmtCount(r.rough)}개`)] : []),
      ...r.blind.map((name) => note(data(name), ' ', h('span', {}, '해석 기능이 멈춘 파일이라 요소의 관계를 읽지 못했습니다. 당연한 겹침이 섞여 있을 수 있습니다.'))),
      ...(r.count
        ? [
            known,
            h('div', { class: 'compare-acts', role: 'group', 'aria-label': '결과로 거르기' }, ...chips),
            h(
              'div',
              { class: 'compare-acts' },
              toggle('요소마다 묶기', this.grouped, again('group', () => (this.grouped = !this.grouped)), { 'data-key': 'group', title: '요소마다 부딪힌 곳을 모읍니다. 짝은 두 요소에 모두 나옵니다' }),
              usual ? toggle('당연한 겹침도 보기', this.natural, again('usual', () => (this.natural = !this.natural)), { 'data-key': 'usual' }) : null,
              hide,
              action('CSV 저장', () => void this.saveCsv(r, shown()), { title: '아래 짝들을 CSV 파일에 적습니다' }),
            ),
          ]
        : []),
      body,
    );
    fill();
  }

  private pickOpen(r: ClashResult): HTMLElement | null {
    const own = r.open.filter((e) => r.files[r.file[e]!]!.k === 0).map((e) => r.id[e]!);
    return own.length ? action('이 요소 고르기', () => this.host.select(own, false), { title: '처음 연 파일의 닫히지 않은 요소를 고릅니다' }) : null;
  }

  /** 견줄 것 고르기 */
  private form(): HTMLElement {
    const files = this.host.files() ?? [];
    this.drawn = keyOf(files);
    const pick = h('select', {});
    const option = (value: FilePick, label: string, file = false): HTMLOptionElement => {
      const o = h('option', { value: JSON.stringify(value), translate: file ? 'no' : null }, label);
      o.selected = JSON.stringify(value) === JSON.stringify(this.ask.files);
      return o;
    };
    if (files.length > 1) {
      pick.append(option('across', '다른 파일끼리'), option('within', '한 파일 안의 요소끼리'), option('all', '모두'));
      for (const [i, a] of files.entries()) for (const b of files.slice(i + 1)) pick.append(option([a.k, b.k], `${a.name} ↔ ${b.name}`, true));
      for (const a of files) pick.append(option([a.k, a.k], a.name, true));
    }
    const names = new Set<string>();
    for (const f of files) for (const id of new Set(f.tree.t.cls)) names.add(f.tree.className(f.tree.t.cls.indexOf(id)));
    const classes = [...names].filter((n) => /^Ifc/.test(n) && !/^Ifc(Project|Site|Building|BuildingStorey|Space|SpatialZone|OpeningElement|OpeningStandardCase|Grid|Annotation)$/.test(n)).sort();
    const sides = this.ask.classes.map((now, i) => {
      const s = h('select', { 'aria-label': i ? '둘째 쪽 요소' : '첫째 쪽 요소' });
      for (const [v, label] of [['', '모든 요소'], ['@mep', '설비'], ['@built', '설비가 아닌 요소']] as const) s.append(h('option', { value: v }, label));
      for (const c of classes) s.append(h('option', { value: c, translate: 'no' }, c));
      s.value = classes.includes(now) || now.startsWith('@') ? now : '';
      return s;
    });
    const least = h('input', { type: 'text', inputmode: 'decimal', 'aria-describedby': 'clash-said', value: String(Number((this.ask.least * 1000).toFixed(3))) });
    const said = h('span', { id: 'clash-said', class: 'sub', role: 'status' });
    const go = h('button', { type: 'submit', class: 'mini clash-go' }, '간섭 찾기');
    const form = h(
      'form',
      { class: 'clash-form', novalidate: true },
      files.length > 1 ? h('label', { class: 'field' }, h('span', {}, '견줄 파일'), pick) : null,
      h('div', { class: 'clash-pair', role: 'group', 'aria-label': '견줄 요소' }, sides[0]!, h('span', { 'aria-hidden': 'true' }, '↔'), sides[1]!),
      h('label', { class: 'clash-least', title: '이보다 얕게 겹친 것은 반올림으로 보고 뺍니다. 깊이는 겹친 부분 안에 들어가는 가장 큰 공의 지름입니다' }, h('span', {}, '최소 깊이'), least, h('span', { translate: 'no' }, 'mm'), said),
      h('div', { class: 'compare-acts' }, go),
    );
    const asked = (): Pick<ClashAsk, 'files' | 'classes'> => ({ files: files.length > 1 ? (JSON.parse(pick.value) as FilePick) : 'across', classes: [sides[0]!.value as ClassPick, sides[1]!.value as ClassPick] });
    // 찾기 전에 겹친 파일이 바뀌어 폼을 새로 그려도 고른 것이 남는다
    form.addEventListener('change', () => {
      const v = readNumber(least.value, 'mm').v;
      this.ask = { ...asked(), least: v !== undefined && v >= 0.1 ? v / 1000 : this.ask.least };
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const { v, note } = readNumber(least.value, 'mm');
      if (v === undefined || v < 0.1) {
        said.textContent = v === undefined ? note! : '0.1 이상으로 넣어 주세요';
        least.setAttribute('aria-invalid', 'true');
        least.focus();
        return;
      }
      void this.run({ ...asked(), least: v / 1000 });
    });
    return form;
  }

  /** 요소 한 줄: 색 점, 이름, 클래스와 파일 */
  private who(r: ClashResult, e: number, color?: Rgba): HTMLElement {
    const x = named(r, e);
    const dot = h('span', { class: 'swatch', 'aria-hidden': 'true', hidden: !color });
    if (color) dot.style.background = cssColor(color);
    return h(
      'span',
      { class: 'clash-who' },
      dot,
      h('span', {}, data(x.name || `#${x.id}`, 'name'), ' ', h('span', { class: 'cls dim', translate: 'no' }, x.cls), r.files.length > 1 ? h('span', { class: 'dim' }, ' · ', data(r.files[x.file]!.name)) : null),
    );
  }

  /** tally: 살핀 수를 다시 적는 일 */
  private pair(r: ClashResult, x: ClashRow, tally: () => void): HTMLElement {
    const key = this.keyOf(x);
    const seen = h('span', { class: 'badge clash-plain' });
    const li = foldRow(
      [
        h('span', { class: 'compare-line' }, h('span', { class: 'badge clash-depth', translate: 'no' }, depthText(x.depth)), h('span', { class: 'badge clash-plain' }, SHORT[chipOf(x)]), x.why ? h('span', { class: 'badge clash-plain' }, '당연한 겹침') : null, seen),
        this.who(r, x.a, COLORS[0]),
        this.who(r, x.b, COLORS[1]),
      ],
      () => {
        const inner = x.kind === 'in' ? x.a : x.kind === 'holds' ? x.b : -1;
        const shift = this.host.index()?.shift ?? [0, 0, 0];
        const mark = action('살핌', () => this.mark(key!, this.state(x) === 'seen' ? null : x.depth, tally), {
          class: 'mini clash-mark',
          disabled: !key,
          'aria-pressed': String(this.state(x) === 'seen'),
          title: key ? '이 짝을 살폈다고 표시합니다. 이 기기의 이 브라우저에만 저장하고, 더 깊어지면 다시 살필 것으로 봅니다' : '두 요소를 가릴 GlobalId가 없거나 겹쳐 표시할 수 없습니다',
        });
        const line = (label: string, ...cells: (Node | string | null)[]): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, ...cells));
        return h(
          'div',
          { class: 'compare-detail' },
          h(
            'table',
            { class: 'set-table rel-table' },
            h(
              'tbody',
              {},
              inner >= 0 ? line('안에 든 것', data(named(r, inner).name || `#${r.id[inner]}`)) : null,
              x.kind === 'same' ? line('겹친 꼴', '같은 자리에 똑같이 겹쳤습니다. 두 번 넣은 요소일 수 있습니다.') : null,
              x.kind === 'sheet' ? line('겹친 꼴', '면만 있는 형상이 뚫고 지나갔습니다.') : null,
              x.why ? line('당연한 겹침', WHYS[x.why]!) : null,
              line('자리', h('span', { translate: 'no' }, `${x.at.map((v, k) => (v + shift[k]!).toFixed(3)).join(', ')} m`)),
            ),
          ),
          h(
            'div',
            { class: 'compare-acts' },
            mark,
            action('다시 보기', () => this.show(r, x, li), { title: '그 자리로 가서 두 요소를 색으로 가릅니다' }),
            this.host.narrow() ? action('3D에서 보기', () => this.host.peek()) : null,
            action('이슈로 적기', () => void this.issue(r, x), { title: '이 줄의 내용과 지금 보는 화면으로 새 이슈를 만듭니다. 이슈가 가리키는 요소는 처음 연 파일의 것만이고, 겹친 파일의 요소는 글로 적습니다' }),
          ),
        );
      },
      () => this.show(r, x, li),
    );
    const write = (): void => {
      const now = this.state(x);
      seen.hidden = !now;
      seen.textContent = now === 'deeper' ? '살핀 뒤 깊어짐' : '살핌';
      li.firstElementChild!.classList.toggle('seen', now === 'seen');
      li.querySelector('.clash-mark')?.setAttribute('aria-pressed', String(now === 'seen'));
    };
    write();
    if (key) (this.marks.get(key) ?? this.marks.set(key, []).get(key)!).push(write);
    return li;
  }

  /** 살핌을 적거나 지운다. 누른 줄은 「살핀 것 숨기기」여도 그 자리에 두어 초점과 차례를 잃지 않는다 */
  private mark(key: string, depth: number | null, tally: () => void): void {
    if (!this.seen.set(key, depth)) this.host.notify('info', '살핌 표시를 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    for (const write of this.marks.get(key) ?? []) write();
    tally();
  }

  /** 요소 하나와 그것이 부딪힌 짝들 */
  private element(r: ClashResult, e: number, rows: readonly number[], tally: () => void): HTMLElement {
    return foldRow([this.who(r, e), h('span', { class: 'compare-line dim' }, h('span', {}, `부딪힌 곳 ${fmtCount(rows.length)}개`), h('span', {}, '가장 깊은 것', ' ', h('span', { translate: 'no' }, depthText(r.row(rows[0]!).depth))))], () => {
      const { list, more, show } = longList((i: number) => this.pair(r, r.row(i), tally));
      show(rows);
      return h('div', { class: 'compare-detail' }, list, more);
    });
  }

  // ───────────────────────── 3D·저장·이슈 ─────────────────────────

  private show(r: ClashResult, x: ClashRow, li: HTMLElement): void {
    this.unlit();
    const colors = new Map<string, Rgba>();
    [x.a, x.b].forEach((e, i) => {
      for (const m of this.host.meshesOf(r.files[r.file[e]!]!.k, r.id[e]!)) colors.set(m, COLORS[i]!);
    });
    const legend = h(
      'section',
      { class: 'legend clash-legend', 'aria-label': '간섭' },
      h('div', { class: 'legend-head' }, h('strong', {}, '간섭'), h('span', { class: 'legend-path', translate: 'no' }, depthText(x.depth)), action('강조 끄기', () => this.host.spot(null))),
      h('div', { class: 'legend-list' }, h('div', { class: 'legend-item' }, this.who(r, x.a, COLORS[0])), h('div', { class: 'legend-item' }, this.who(r, x.b, COLORS[1]))),
    );
    this.host.spot(colors, legend, x.at, viewRadius(r, x));
    this.lit = li.querySelector('button');
    this.lit?.classList.add('on');
  }

  private async issue(r: ClashResult, x: ClashRow): Promise<void> {
    const guids = await guidsOf(r, [x.a, x.b]);
    if (this.result !== r) return;
    const both = [x.a, x.b].map((e) => named(r, e));
    const say = both.map((o, i) => [`${i + 1}. ${o.cls}`, o.name, r.files[o.file]!.name, guids.get(i ? x.b : x.a) && `GlobalId ${guids.get(i ? x.b : x.a)}`].filter(Boolean).join(' · '));
    const own = [x.a, x.b].filter((e) => r.files[r.file[e]!]!.k === 0).map((e) => r.id[e]!);
    // 옮겨 맞춘 파일은 받는 사람이 그대로 겹치면 이 자리에서 부딪히지 않는다(44차)
    const moved = [...new Set(both.map((o) => r.files[o.file]!))].flatMap((f) => (f.moved ? [`${f.name}: ${uiText(f.moved)}`] : []));
    this.host.issue(own, `${uiText('간섭')}: ${both.map((o) => o.name || o.cls).join(' ↔ ')}`, [`${uiText(KINDS[x.kind])} · ${depthText(x.depth)}`, ...say, ...moved].join('\n'), 'Clash');
  }

  private async saveCsv(r: ClashResult, rows: number[]): Promise<void> {
    try {
      const csv = await clashCsv(r, rows, this.host.index()?.shift ?? [0, 0, 0], uiText);
      if (await this.host.save(csvBlob(csv), this.host.exportName('csv', uiText('간섭')))) trackExport('csv');
    } catch {
      this.host.notify('error', 'CSV 파일을 저장하지 못했습니다.');
    }
  }
}
