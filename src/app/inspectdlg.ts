/**
 * 「현장 점검(PDF·DXF·CSV)」의 창(103차). 누를 때 나눠 받는다. 표의 창은 boarddlg.ts, 부재를 모으고 잇는 것은 inspectjobs.ts, 적고 저장하는 것은 inspectwork.ts, 표는 inspectsheet.ts, 모형에서 적는 막대는 inspectbar.ts.
 *
 * - 표시와 사진은 이 기기에만 있다. 다른 사람과 합치는 길은 사용자가 저장하고 여는 파일뿐이다
 * - 창을 연 동안 다른 탭이 적거나 점검의 틀을 고치면 바로 따라간다(104차)
 * - 받은 표시가 내 것과 다르면 부재마다 묻는다. 다른 프로젝트의 파일이거나 이 모형의 부재가 하나도 없는 파일이면 먼저 묻는다
 */
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted, CutHost } from './cutjobs';
import { data, h } from './dom';
import { exportName } from './csv';
import { fmtCount, readErrorText } from './format';
import { asksIn, type Clash, type Form, FORMS_KEY, homeOf, packForms, settle, unpackForms, verdictOf, type Way, WAYS, type Mark } from './inspectbook';
import { packMarks, type Parcel, redrawn, unpackMarks } from './inspectfile';
import { faceOf, inspectSite, type InspectElement, isLeft, overdue } from './inspectjobs';
import { InspectBoard, type InspectAsk, remarkOf, type Show, SHOWS, STATE_WORDS, titleOf } from './inspectsheet';
import { Inspection } from './inspectwork';
import { KIND_WORDS, KINDS, type PartKind } from './planbook';
import { dayOf, dayText, type Day } from './plandays';
import type { PlanFound } from './planjobs';
import { placeRooms } from './roomdlg';
import { saveBlob } from './save';
import { uiText } from './screen';
import { projectOf } from './seats';

const EMPTY = '벽, 바닥, 기둥, 보, 마감, 문과 창처럼 점검할 부재가 없습니다.';
const MUTE = '해석 기능이 멈춰 부재를 묻지 못했습니다. 현장 점검을 할 수 없습니다.';
const SHOW_WORDS: Readonly<Record<Show, string>> = { said: '적은 부재', fix: '고칠 것만', all: '모든 부재' };
const WAY_WORDS: Readonly<Record<Way, string>> = { mine: '내 것', theirs: '받은 것', both: '둘 다 남기기' };
const WAY_ALL: Readonly<Record<Way, string>> = { mine: '모두 내 것', theirs: '모두 받은 것', both: '모두 둘 다 남기기' };

/** 표와, 창에 적을 말 */
export function inspectMade(own: Inspection, ask: InspectAsk): BoardMade & { board: InspectBoard } {
  const board = new InspectBoard(own, own.unit, ask);
  const n = fmtCount;
  const { count: c } = board;
  return {
    board,
    ...(board.empty ? { empty: ask.show === 'fix' ? '고칠 것으로 적은 부재가 없습니다.' : '아직 적은 것이 없습니다. 「모형에서 점검하기」로 시작하거나, 「모든 부재」를 골라 빈 점검표를 저장하세요.' } : {}),
    count: `부재 ${n(board.size)}개를 적습니다. 남은 것은 ${n(c.none + c.again)}개입니다.`,
    notes: [
      ...(c.again ? [`합격이라고 적은 뒤에 바뀐 부재가 ${n(c.again)}개 있습니다.`] : []),
      ...(own.joined ? [`다른 탭에서 적은 표시 ${n(own.joined)}개와 합쳤습니다.`] : []),
      ...(board.gone.length ? [`적은 표시 가운데 ${n(board.gone.length)}개는 이 판에 없는 부재의 것입니다.`] : []),
      ...(ask.late ? [`${dayText(ask.late.day)}까지 끝나는 일의 부재 가운데 ${n(ask.late.list.length)}개를 아직 보지 않았습니다.`] : []),
      ...(own.unsaved ? [`표시 ${n(own.unsaved)}개를 이 기기에 저장하지 못했습니다. 표시를 파일로 저장하세요.`] : []),
      ...(own.brief ? ['이 브라우저는 표시를 저장하지 못합니다. 문서를 닫기 전에 표시를 파일로 저장하세요.'] : []),
    ],
    place: function* (type, to) {
      yield board.ready();
      return yield* placeRooms(board, type, to);
    },
  };
}
/** 도면 묶음에 넣을 점검표(104차): 이 기기에 적어 둔 것이다. 표시는 프로젝트의 것이라 틀에는 담지 않는다 */
export async function inspectBound(host: CutHost, counted: Counted, name: string, stopped: () => boolean): Promise<BoardMade | { why: string }> {
  const site = await inspectSite(host, stopped, counted);
  if (!site) return { why: MUTE };
  if (!site.elements.length) return { why: EMPTY };
  const own = await Inspection.open(host, site, await projectOf(host.index, (ids) => host.client.query<string[]>({ q: 'guids', ids })), name);
  const made = inspectMade(own, { show: 'said' });
  return made.empty ? { why: '적은 점검이 없어 현장 점검표를 넣지 못했습니다. 「현장 점검」에서 먼저 적으세요.' } : made;
}
/** 고칠 것들을 이슈로: 제목은 부재와 구획과 층, 설명은 항목과 메모 */
export async function issuesOf(own: Inspection, png: (b: Blob) => Promise<Blob> = (b) => redrawn(b, 1024, 'image/png')): Promise<NewIssue[]> {
  const out: NewIssue[] = [];
  for (const e of own.site.elements) {
    const { own: whole, pieces } = own.stand.of(e);
    const sig = own.site.sig(e);
    for (const { state, mark } of [whole, ...pieces]) {
      if (state !== 'fix' || !mark || !sig) continue;
      const shot = mark.photos[0] ? await own.photo(mark.photos[0]) : null;
      const image = shot && (await png(shot).then(async (b) => new Uint8Array(await b.arrayBuffer()), () => null));
      out.push({
        title: [titleOf(faceOf(e)) || e.cls, mark.part?.name ?? '', e.floor?.name ?? ''].filter(Boolean).join(' · '),
        description: [remarkOf(mark), [uiText('현장 점검'), mark.at.replace('T', ' '), mark.by ?? ''].filter(Boolean).join(' · '), `GlobalId ${e.key.split('@')[0]}`].filter(Boolean).join('\n'),
        guid: e.key.split('@')[0]!, box: sig.box, image,
      });
    }
  }
  return out;
}

const act = (label: string, run: () => void, cls = 'mini'): HTMLButtonElement => {
  const b = h('button', { type: 'button', class: cls }, label);
  b.addEventListener('click', run);
  return b;
};
/** 고를 파일의 칸과 그것을 여는 단추 */
const chooser = (label: string, accept: string, read: (f: File) => void): HTMLElement[] => {
  const file = h('input', { type: 'file', accept, hidden: true });
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (f) read(f);
  });
  return [act(label, () => file.click()), file];
};

class InspectDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly left = h('div', { class: 'plan-looks' });
  private readonly form = h('details', { class: 'groups' });
  private readonly asked = h('div', {});
  private readonly late = h('div', { class: 'acts' });
  constructor(
    private readonly own: Inspection,
    private readonly ask: InspectAsk,
    private readonly ways: {
      redo(ask: InspectAsk): void;
      /** 막대를 단다. 창은 닫힌다 */
      start?: (only?: readonly InspectElement[]) => void;
      plan(): Promise<PlanFound | null>;
      issue?: () => Promise<string>;
      name(tail: string, ext: string): string;
      live(): boolean;
    },
  ) {
    const show = h('select', {}, ...SHOWS.map((s) => h('option', { value: s }, SHOW_WORDS[s])));
    show.value = ask.show;
    show.addEventListener('change', () => this.redo({ show: show.value as Show }));
    const author = h('input', { type: 'text', autocomplete: 'name', value: own.author });
    author.addEventListener('change', () => (own.author = author.value));
    const { start, issue } = ways;
    this.el.append(
      h('div', { class: 'acts' }, ...(start ? [act('모형에서 점검하기', () => start(), '')] : [])),
      this.left,
      h('label', { class: 'field' }, h('span', {}, '점검하는 사람'), author),
      this.form,
      h('details', { class: 'groups' }, h('summary', {}, '표시 주고받기'),
        h('div', { class: 'acts' }, act('표시를 파일로 저장', () => void this.pack()), ...chooser('표시 파일 합치기', '.zip', (f) => void this.read(f)), ...(issue ? [act('고칠 것을 이슈(BCF)로', () => void issue().then((t) => this.say(t)))] : [])),
        h('p', { class: 'hint' }, '표시와 사진은 이 기기에만 저장하고 어디로도 보내지 않습니다. 다른 사람의 표시와 합치려면 저장한 파일을 서로 주고받으세요. 사진에 적힌 위치 정보는 넣을 때 지웁니다.')),
      h('details', { class: 'groups' }, h('summary', {}, '공정표와 견주기'), this.late, h('p', { class: 'hint' }, '「공정표 저장」에 넣은 일정에서 그날까지 끝나는 일의 부재 가운데 아직 보지 않은 것을 찾습니다.')),
      this.asked, this.told,
      h('label', { class: 'field' }, h('span', {}, '표에 넣을 것'), show),
    );
    this.formed();
    this.dated();
    this.counts();
    // 다른 탭: 표시는 선반이, 점검의 틀은 브라우저가 알린다. 창을 닫은 뒤에 온 것에서 그만 듣는다
    const heard = (keys?: ReadonlySet<string>): void => void (ways.live() ? keys && this.redo({}) : own.heard.delete(heard));
    own.heard.add(heard);
    const stored = (e: StorageEvent): void => {
      if (!ways.live()) return removeEventListener('storage', stored);
      if (e.key !== null && e.key !== FORMS_KEY) return;
      this.formed();
      ways.redo(ask);
    };
    addEventListener('storage', stored);
  }
  private say(...text: string[]): void {
    this.told.replaceChildren(...text.flatMap((t, i) => [...(i ? [' '] : []), h('span', {}, t)]));
  }
  private redo(to: Partial<InspectAsk>): void {
    Object.assign(this.ask, to);
    this.ways.redo(this.ask);
    this.counts();
  }
  /** 층과 갈래마다 남은 것. 누르면 그것만 점검한다 */
  private counts(): void {
    const { own, ways } = this;
    const groups = new Map<string, InspectElement[]>();
    for (const e of own.site.elements) ((k) => (groups.get(k) ?? groups.set(k, []).get(k)!).push(e))(`${e.floor?.key ?? ''} ${e.kind}`);
    const floors = [...own.site.floors.map((f) => f.key), ''];
    const list = [...groups.values()].map((l) => ({ l, left: l.filter((e) => isLeft(own.stand.of(e).state)) })).filter((x) => x.left.length);
    list.sort((a, b) => floors.indexOf(a.l[0]!.floor?.key ?? '') - floors.indexOf(b.l[0]!.floor?.key ?? '') || KINDS.indexOf(a.l[0]!.kind) - KINDS.indexOf(b.l[0]!.kind));
    this.left.replaceChildren(...list.map(({ l, left }) => {
      const e = l[0]!;
      const words = [...(e.floor ? [data(e.floor.name), ' '] : []), h('span', {}, KIND_WORDS[e.kind]), ' ', h('span', { class: 'sub' }, `남은 것 ${fmtCount(left.length)}개 / 모두 ${fmtCount(l.length)}개`)];
      if (!ways.start) return h('span', {}, ...words);
      const b = h('button', { type: 'button', class: 'mini' }, ...words);
      b.addEventListener('click', () => ways.start!(left));
      return b;
    }));
  }

  // ───────────────────────── 점검의 틀 ─────────────────────────

  private formed(): void {
    const { own } = this;
    const { list, use } = own.forms;
    const pick = h('select', {}, h('option', { value: '' }, '없음'), ...list.map((f) => h('option', { value: f.name, translate: 'no' }, f.name)));
    pick.value = use ?? '';
    const keep = (next: Form[], name?: string): void => {
      if (!own.keepForms({ list: next, ...(name ? { use: name } : {}) })) this.say('점검의 틀을 이 브라우저에 저장하지 못했습니다.');
      this.formed();
      this.ways.redo(this.ask);
    };
    pick.addEventListener('change', () => keep(list, pick.value));
    const now = list.find((f) => f.name === use);
    const change = (f: Form): void => keep(list.map((x) => (x === now ? f : x)), f.name);
    /** 이미 있는 이름이면 뒤에 수를 붙인다 */
    const free = (name: string, but?: Form): string => {
      for (let n = 1; ; n++) {
        const next = n > 1 ? `${name} (${n})` : name;
        if (!list.some((f) => f !== but && f.name === next)) return next;
      }
    };
    const rows = now ? [
      ((el) => (el.addEventListener('change', () => el.value.trim() && change({ ...now, name: free(el.value.trim(), now) })), h('label', { class: 'field' }, h('span', {}, '틀의 이름'), el)))(h('input', { type: 'text', autocomplete: 'off', value: now.name })),
      ...KINDS.filter((k) => now.asks[k]?.length || own.site.elements.some((e) => e.kind === k)).map((k: PartKind) => {
        const el = h('textarea', { rows: String(Math.min(6, Math.max(2, (now.asks[k]?.length ?? 0) + 1))), autocomplete: 'off' });
        el.value = (now.asks[k] ?? []).join('\n');
        el.addEventListener('change', () => ((asks) => change({ ...now, asks: Object.fromEntries(KINDS.flatMap((x) => ((l) => (l?.length ? [[x, l]] : []))(x === k ? asks : now.asks[x]))) }))(asksIn(el.value)));
        return h('label', { class: 'field' }, h('span', {}, KIND_WORDS[k]), el);
      }),
    ] : [];
    const open = this.form.open;
    this.form.replaceChildren(
      h('summary', {}, '점검의 틀', ...(now ? [' ', data(now.name)] : [])),
      h('p', { class: 'hint' }, '부재의 갈래마다 볼 것을 한 줄에 하나씩 적습니다. 앱은 무엇을 봐야 하는지나 얼마여야 하는지를 정하지 않습니다. 틀을 고쳐도 이미 적은 결과는 남습니다.'),
      ...(list.length ? [h('label', { class: 'field' }, h('span', {}, '쓸 틀'), pick)] : []),
      h('div', { class: 'acts' },
        act('새 틀', () => ((f) => keep([...list, f], f.name))({ name: free(uiText('내 점검')), asks: {} })),
        ...(now ? [act('이 틀 지우기', () => keep(list.filter((f) => f !== now)))] : []),
        ...(list.length ? [act('틀을 파일로 저장', () => void saveBlob(new Blob([packForms(list)], { type: 'application/json' }), this.ways.name('inspection-forms', 'json')).catch(() => this.say('파일을 저장하지 못했습니다.')))] : []),
        ...chooser('틀 파일 읽기', '.json,application/json', (f) => void f.text().then((t) => {
          const got = unpackForms(t);
          if (!got) return this.say('이 앱에서 저장한 점검의 틀 파일이 아닙니다.');
          // 이름과 내용이 같은 것은 다시 넣지 않는다
          const fresh = got.filter((g) => !list.some((x) => JSON.stringify(x) === JSON.stringify(g)));
          const next = [...list];
          for (const g of fresh) next.push({ ...g, name: ((n) => { let k = 1; let name = n; while (next.some((x) => x.name === name)) name = `${n} (${++k})`; return name; })(g.name) });
          keep(next, own.forms.use ?? next[0]?.name);
          this.say(`점검의 틀 ${fmtCount(fresh.length)}개를 넣었습니다.`);
        }, (e: unknown) => this.say(readErrorText(e, false))))),
      ...rows,
    );
    this.form.open = open;
  }

  // ───────────────────────── 주고받기 ─────────────────────────

  private async pack(): Promise<void> {
    const { own } = this;
    const all = [...own.marks.of.values()];
    if (!all.length) return this.say('저장할 표시가 없습니다.');
    try {
      const { blob, lost } = await packMarks(own.project, own.name, all, (p) => own.photo(p));
      if ((await saveBlob(blob, this.ways.name('inspection', 'zip'))).via === 'cancelled') return;
      this.say(`표시 ${fmtCount(all.length)}개를 파일로 저장했습니다.`, ...(lost ? [`읽지 못해 넣지 못한 사진 ${fmtCount(lost)}장`] : []));
    } catch {
      this.say('파일을 저장하지 못했습니다.');
    }
  }
  private async read(f: File): Promise<void> {
    this.asked.replaceChildren();
    let why = '';
    const bytes = await f.arrayBuffer().catch((e: unknown) => ((why = readErrorText(e, false)), null));
    const got = bytes && (await unpackMarks(new Uint8Array(bytes)));
    if (!this.ways.live()) return;
    if (!got) return this.say(why || '이 앱에서 저장한 표시 파일이 아닙니다.');
    const { own } = this;
    const here = got.marks.filter((m) => own.site.byKey.has(homeOf(m))).length;
    const other = !!got.project && !!own.project && got.project !== own.project;
    if (!other && (here || !got.marks.length)) return this.match(got);
    this.say(other ? '다른 프로젝트의 표시 파일입니다.' : '이 파일의 표시에는 이 모형의 부재가 하나도 없습니다.');
    this.asked.replaceChildren(h('div', { class: 'acts' }, act('그래도 합치기', () => this.match(got)), act('그만두기', () => (this.asked.replaceChildren(), this.say('')))));
  }
  /** 받은 표시를 견주어, 다르게 적은 것이 있으면 부재마다 묻는다 */
  private match(got: Parcel): void {
    const { own } = this;
    const { take, clashes } = own.compare(got.marks);
    const put = (more: readonly Mark[]): void => {
      this.asked.replaceChildren();
      const all = [...take, ...more];
      const fresh = all.filter((m) => !own.marks.of.has(m.key)).length;
      void own.join(all, got.photos).then(() => this.redo({}));
      const n = fmtCount;
      this.say(`새로 넣은 표시 ${n(fresh)}개, 고친 표시 ${n(all.length - fresh)}개, 그대로인 표시 ${n(got.marks.length - all.length)}개입니다.`, ...(got.bad ? [`읽지 못한 표시와 사진이 ${n(got.bad)}개 있습니다.`] : []), ...(all.length ? ['되돌리려면 점검 막대의 「되돌리기」를 누르세요.'] : []));
      this.redo({});
    };
    if (!clashes.length) return put([]);
    this.say(`${fmtCount(clashes.length)}개 부재에 서로 다르게 적었습니다. 어느 것을 쓸지 고르세요.`);
    const picks = clashes.map((c): [Clash, HTMLSelectElement] => [c, h('select', { 'aria-label': [titleOf(c.mine.face), (c.theirs.part ?? c.mine.part)?.name].filter(Boolean).join(' · ') }, h('option', { value: '' }, '고르세요'), ...WAYS.map((w) => h('option', { value: w }, WAY_WORDS[w])))]);
    const go = act('합치기', () => put(picks.map(([c, s]) => settle(c, s.value as Way))), 'primary');
    const ready = (): void => void (go.disabled = picks.some(([, s]) => !s.value));
    ready();
    for (const [, s] of picks) s.addEventListener('change', ready);
    const line = (label: string, m: Mark): HTMLElement => h('p', {}, h('span', { class: 'sub' }, label), ' ', h('span', {}, STATE_WORDS[verdictOf(m) ?? 'none']), ' ', data([remarkOf(m), m.at.replace('T', ' '), m.by ?? ''].filter(Boolean).join(' · ')), ...(m.photos.length ? [' ', h('span', {}, `사진 ${fmtCount(m.photos.length)}장`)] : []));
    this.asked.replaceChildren(
      h('div', { class: 'acts' }, ...WAYS.map((w) => act(WAY_ALL[w], () => (picks.forEach(([, s]) => (s.value = w)), ready()))), act('그만두기', () => (this.asked.replaceChildren(), this.say('')))),
      ...picks.map(([c, s]) => h('fieldset', { class: 'plan-rule' }, h('legend', {}, data([titleOf(c.mine.face), (c.theirs.part ?? c.mine.part)?.name, c.mine.face.floor].filter(Boolean).join(' · '))), line('내 것', c.mine), line('받은 것', c.theirs), s)),
      go,
    );
  }

  // ───────────────────────── 공정표 ─────────────────────────

  private dated(): void {
    const { own } = this;
    const d = new Date();
    const day = h('input', { type: 'date', 'aria-label': '이날까지 끝나는 일', value: dayText(dayOf(d.getFullYear(), d.getMonth() + 1, d.getDate())!) });
    const see = act('보지 않은 부재 찾기', () => {
      const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day.value);
      const at: Day | undefined = m ? dayOf(Number(m[1]), Number(m[2]), Number(m[3])) : undefined;
      if (at === undefined) return this.say('날짜를 넣어 주세요.');
      see.disabled = true;
      this.say('일정을 부재에 잇는 중입니다…');
      void this.ways.plan().then((plan) => {
        see.disabled = false;
        if (!plan) return this.ways.live() ? this.say('일정을 읽지 못했습니다.') : undefined;
        if (!plan.range) return this.say('날짜가 있는 일이 없습니다. 「공정표 저장」에서 먼저 일정을 넣으세요.');
        const list = overdue(plan, own.stand, at);
        this.say(list.length ? `그날까지 끝나는 일의 부재 가운데 ${fmtCount(list.length)}개를 아직 보지 않았습니다. 표에도 적습니다.` : '그날까지 끝나는 일의 부재는 모두 보았습니다.');
        this.redo({ late: { day: at, list } });
        go.hidden = !list.length;
      }, () => ((see.disabled = false), this.say('일정을 읽지 못했습니다.')));
    });
    const go = act('이 부재들을 점검하기', () => this.ways.start?.(this.ask.late!.list.map((x) => x.e)));
    go.hidden = true;
    this.late.replaceChildren(day, see, ...(this.ways.start ? [go] : []));
  }
}

/** 창을 연다 */
export function saveInspect({ past: _, drafts: __, ...app }: BoardApp): void {
  boardDialog(app, {
    title: '현장 점검',
    table: '현장 점검표',
    which: 'inspect',
    tail: 'inspection',
    hint: uiText('부재마다 합격인지 고칠 것인지, 잰 값과 메모와 사진을 적고 점검표로 저장합니다. 고친 판을 열면 표시가 이어지고, 합격한 뒤에 바뀐 부재는 다시 보라고 말합니다. 사진은 PDF에 들어갑니다.'),
    early: '형상을 다 만든 뒤에 현장 점검을 할 수 있습니다.',
    busy: '점검할 부재를 모으고 번호를 매기는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '점검표 CSV를 저장했습니다.', dxf: '점검표 DXF를 저장했습니다.', pdf: '점검표 PDF를 저장했습니다.' },
    find: async (host, stopped, counted) => {
      const site = await inspectSite(host, stopped, counted);
      if (!site) return { why: MUTE };
      if (!site.elements.length) return { why: EMPTY };
      const project = await projectOf(host.index, (ids) => host.client.query<string[]>({ q: 'guids', ids }));
      const own = await Inspection.open(host, site, project, app.name);
      const ask: InspectAsk = { show: 'said' };
      return {
        ...inspectMade(own, ask),
        panel: (redo, close) => new InspectDesk(own, ask, {
          redo: (next) => redo(inspectMade(own, next)),
          plan: async () => (await import('./plandlg')).planNow(host, counted, stopped),
          name: (tail, ext) => exportName(app.name, tail, ext),
          live: () => !stopped(),
          ...(app.stage ? {
            start: (only) => void import('./inspectbar').then(({ inspectBar }) => {
              if (stopped()) return;
              close();
              inspectBar(own, app, app.stage!, app.alive, only);
            }),
          } : {}),
          ...(app.issues ? {
            issue: async () => {
              const list = await issuesOf(own);
              if (!list.length) return '고칠 것으로 적은 부재가 없습니다.';
              const n = await app.issues!(list, own.author);
              return n ? `고칠 것 ${fmtCount(n)}개를 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
            },
          } : {}),
        }).el,
      };
    },
  });
}
