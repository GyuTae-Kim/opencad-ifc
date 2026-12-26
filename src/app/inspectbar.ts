/**
 * 현장에서 점검하는 막대(103차): 3D 보기 밑에 달고, 고른 부재의 결과 · 항목 · 잰 값 · 메모 · 사진을 적는다. 「현장 점검」 창에서 「모형에서 점검하기」를 누를 때 나눠 받는다. 적고 저장하는 것은 inspectwork.ts다.
 *
 * - 부재는 3D 보기나 층 평면에서 누르거나, 번호로 찾거나, 「다음」으로 간다. 번호는 꼭 같은 것만 찾고(C1이 C10에 걸리지 않는다), 없을 때만 이름과 Tag의 일부로 찾는다. 같은 번호가 여럿이면 몇째인지 말한다
 * - 합격은 청록, 고칠 것은 주홍, 다시 볼 것은 노랑이다. 아직인 것은 제 색 그대로다. 색만으로 가르지 않게 막대에 글로도 적는다
 * - 항목에 고칠 것이 있으면 합격을 누를 수 없고 까닭을 말한다
 * - 좁은 화면에서는 결과 단추와 「다음」만 보이고 항목과 메모와 사진은 접어 둔다: 막대가 모형을 가리지 않게. 펼친 것은 다음 부재에서도 그대로다
 * - 구획(104차): 부재를 나눠 구획마다 적는다. 부재를 고르면 남은 구획으로 가고, 「다음」은 그 부재의 남은 구획을 먼저 지난다. 색은 부재 하나에 하나다: 앱은 구획이 어디까지인지 모른다
 * - 다른 탭이 적으면 바로 보인다(104차). 글을 적는 중이면 칸은 그대로 두고, 마칠 때 그 사이 적힌 글에 잇는다
 * - 「다음」은 낮은 층부터, 갈래마다, 한쪽 줄에서 다음 줄로 간다(2 m 안에 놓인 것은 같은 줄로 본다)
 * - 색과 보이기와 층은 막대를 닫으면 앞의 것으로 돌아간다. 문서를 닫으면 막대도 없어진다
 */
import type { ExpressId, Rgba } from '../contracts';
import type { CutHost } from './cutjobs';
import { data, h, keepFocus } from './dom';
import { fmtCount } from './format';
import { type Answer, type Edits, logOf, newName, type Verdict, verdictOf } from './inspectbook';
import { redrawn } from './inspectfile';
import { type InspectElement, isLeft, type Standing, type State } from './inspectjobs';
import { changeText, STATE_WORDS, titleOf } from './inspectsheet';
import type { Inspection } from './inspectwork';
import { type PlanStage, widen } from './planbar';
import { uiText } from './screen';
import { KIND_WORDS, KINDS, type PartKind } from './planbook';
import { faceOf } from './inspectjobs';
import './planbar.css';
import './inspectbar.css';

const COLORS: Readonly<Record<Exclude<State, 'none'>, Rgba>> = { ok: [0.08, 0.6, 0.56, 1], fix: [0.88, 0.27, 0.1, 1], again: [0.96, 0.72, 0.1, 1] };
const plain = (s: string): string => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

/** 번호로 찾기: 번호가 꼭 같은 것, 없으면 이름이나 GlobalId에 든 것 */
export function findIn(list: readonly InspectElement[], text: string): InspectElement[] {
  const want = plain(text);
  if (!want) return [];
  const same = list.filter((e) => plain(e.mark) === want || plain(e.name) === want);
  return same.length ? same : list.filter((e) => plain(e.name).includes(want) || e.key.startsWith(text.trim()));
}

/** 칸을 그릴 때(was)와 달라진 글(now) 위에 다르게 적은 것(typed): 그 사이 다른 탭이 적은 것을 지우지 않게 뒤에 잇는다 */
export const beside = (was = '', now = '', typed: string, by: string): string => (now === was || now === typed || !now ? typed : [now, typed].filter(Boolean).join(by));

/** 글 칸 하나: 마칠 때 적는다. 칸을 보이거나 여기서 적은 뒤에 다른 탭이 고친 글이면 지우지 않고 잇고, 이은 글을 칸에도 보인다 */
function heeding(el: HTMLInputElement | HTMLTextAreaElement, now: () => string | undefined, by: string, put: (v: string) => void): void {
  let was = now();
  el.addEventListener('change', () => {
    const v = beside(was, now(), el.value.trim(), by);
    put(v);
    was = now();
    if (v !== el.value.trim()) el.value = v;
  });
}

/** 막대를 단다. 닫는 것을 준다. only면 그 부재들만 차례로 본다(공정표에서 끝났다고 한 일의 부재) */
export function inspectBar(own: Inspection, { vis }: Pick<CutHost, 'vis'>, stage: PlanStage, alive: () => boolean, only?: readonly InspectElement[], shrink: (f: Blob) => Promise<Blob> = redrawn): () => void {
  const { site } = own;
  const was = { isolated: vis.isolated, label: vis.isolateLabel, ui: vis.isolateUi, hidden: [...vis.hidden] };
  stage.box.querySelector<HTMLElement>('.plan-bar')?.dispatchEvent(new Event('drop'));
  stage.clear();
  widen(stage);
  let now: InspectElement | null = null;
  /** 고른 구획의 열쇠. 없으면 온 부재다 */
  let part: string | undefined;
  let note = '';
  /** 구획을 나누는 칸을 펼쳤는지 */
  let dividing = false;
  /** 고른 부재나 구획의 결과 */
  const at = (e: InspectElement): Standing => own.stand.at(e, part);
  const tell = (e: InspectElement, to: Edits, photos?: ReadonlyMap<string, Blob>, key = part): Promise<boolean> => own.say(e, to, photos, key);
  /** 화면에 그린 사진의 주소. 다시 그릴 때 거둔다 */
  let urls: string[] = [];

  const button = (label: string, run: () => void, cls = 'mini'): HTMLButtonElement => {
    const b = h('button', { type: 'button', class: cls }, label);
    b.addEventListener('click', run);
    return b;
  };
  const pick = (label: string, options: readonly (readonly [string, string, boolean?])[]): [HTMLSelectElement, HTMLElement] => {
    const el = h('select', {}, ...options.map(([v, text, file]) => h('option', { value: v, ...(file ? { translate: 'no' } : {}) }, text)));
    return [el, h('label', { class: 'field' }, h('span', {}, label), el)];
  };
  const [floor, floorRow] = pick('층', [['', '모든 층'], ...site.floors.filter((f) => site.elements.some((e) => e.floor?.key === f.key)).map((f) => [f.key, f.name, true] as const)]);
  const [kind, kindRow] = pick('부재의 갈래', [['', '모든 갈래'], ...KINDS.filter((k) => site.elements.some((e) => e.kind === k)).map((k) => [k, KIND_WORDS[k]] as const)]);
  const flat = h('input', { type: 'checkbox', checked: true });
  const left = h('input', { type: 'checkbox' });
  const find = h('input', { type: 'search', placeholder: 'C1', autocomplete: 'off', 'aria-label': '부재 번호나 이름' });
  const head = h('strong', { class: 'plan-when' });
  const told = h('p', { class: 'plan-day', role: 'status' });
  const says = h('p', { class: 'note', role: 'status' });
  const desk = h('div', { class: 'inspect-desk' });
  /** 접어 두어도 적은 것이 몇 가지인지 보이게 */
  const written = h('span', { class: 'sub' });
  const sums = (): void => ((m) => void (written.textContent = ((n) => (n ? fmtCount(n) : ''))((m?.answers.length ?? 0) + (m?.memo ? 1 : 0) + (m?.photos.length ?? 0))))(now ? at(now).mark : undefined);
  const more = h('details', { class: 'groups', ...(stage.box.clientWidth >= 700 && stage.box.clientHeight >= 480 ? { open: '' } : {}) });

  const rank = new Map(site.floors.map((f, i) => [f.key, i]));
  const walk = new Map((only ?? site.elements).map((e): [InspectElement, number[]] => ((b) => [e, [rank.get(e.floor?.key ?? '') ?? Infinity, KINDS.indexOf(e.kind), b ? Math.floor((b[1]! + b[4]!) / 4) : 0, b ? b[0]! : 0, e.id]])(site.sig(e)?.box)));
  const route = [...walk.keys()].sort((p, q) => ((a, b) => a.reduce((s, v, i) => s || v - b[i]!, 0))(walk.get(p)!, walk.get(q)!));
  /** 고른 층과 갈래의 부재들. 걸어가는 차례다 */
  const listed = (): InspectElement[] => route.filter((e) => (!floor.value || e.floor?.key === floor.value) && (!kind.value || e.kind === (kind.value as PartKind)));
  const paint = (): void => {
    const by: Record<State, ExpressId[]> = { none: [], again: [], fix: [], ok: [] };
    for (const e of site.elements) for (const id of site.drawn(e)) by[own.stand.of(e).state].push(id);
    vis.setColors((['ok', 'fix', 'again'] as const).map((s) => ({ ids: by[s], color: COLORS[s] })));
    if (left.checked || only) {
      const ids = new Set(listed().flatMap((e) => (!left.checked || isLeft(own.stand.of(e).state) || e === now ? [...site.drawn(e)] : [])));
      vis.isolate(ids, '점검할 것', true);
    }
    stage.redraw();
  };
  const tally = (): void => {
    const list = listed();
    const c = own.stand.count(list);
    const n = fmtCount;
    told.replaceChildren(h('span', {}, `남은 것 ${n(c.none + c.again)}개 / 모두 ${n(list.length)}개`), ' ', h('span', { class: 'inspect-ok' }, `합격 ${n(c.ok)}개`), ...(c.fix ? [' ', h('span', { class: 'inspect-fix' }, `고칠 것 ${n(c.fix)}개`)] : []), ...(c.again ? [' ', h('span', { class: 'inspect-again' }, `다시 볼 것 ${n(c.again)}개`)] : []));
    undo.disabled = !own.marks.undoable;
    const lost = own.unsaved;
    says.replaceChildren(...[
      ...(note ? [note] : []),
      ...(lost ? [`표시 ${n(lost)}개를 이 기기에 저장하지 못했습니다. 저장 공간을 비우고 다시 적거나, 「현장 점검」 창에서 표시를 파일로 저장하세요.`] : []),
      ...(own.brief ? ['이 브라우저는 표시를 저장하지 못합니다. 문서를 닫기 전에 「현장 점검」 창에서 표시를 파일로 저장하세요.'] : []),
      ...(own.joined ? [`다른 탭에서 적은 표시 ${n(own.joined)}개와 합쳤습니다.`] : []),
    ].flatMap((t, i) => [...(i ? [' '] : []), h('span', {}, t)]));
  };
  /** 부재 하나로 간다. go면 화면에서도 고르고 맞춘다. key가 없으면 남은 구획으로 간다 */
  const open = (e: InspectElement | null, go = false, key?: string): void => {
    now = e;
    const pieces = e ? own.stand.of(e).pieces : [];
    part = key ?? (pieces.find((p) => isLeft(p.state)) ?? pieces[0])?.mark.key;
    note = '';
    if (e && go) {
      if (floor.value && e.floor?.key !== floor.value) (floor.value = e.floor?.key ?? ''), level();
      stage.pick?.(e.id);
      if (!floor.value || !flat.checked) stage.fit(site.drawn(e));
    }
    draw();
    if (left.checked) paint();
  };
  const step = (way: 1 | -1): void => {
    const list = listed();
    const from = now ? list.indexOf(now) : way > 0 ? -1 : 0;
    /** 이 부재에서 아직인 다른 구획들 */
    const pieces = now ? own.stand.of(now).pieces : [];
    const here = pieces.findIndex((p) => p.mark.key === part);
    const left = (l: typeof pieces): string | undefined => (way > 0 ? l : l.toReversed()).find((p) => isLeft(p.state))?.mark.key;
    const next = left(way > 0 ? pieces.slice(here + 1) : pieces.slice(0, Math.max(0, here))) ?? left(pieces.filter((p) => p.mark.key !== part));
    if (next) return open(now, false, next);
    for (let i = 1; i <= list.length; i++) {
      const e = list[(from + way * i + list.length * 2) % list.length]!;
      if (e !== now && isLeft(own.stand.of(e).state)) return open(e, true, left(own.stand.of(e).pieces));
    }
    note = list.length ? '남은 것이 없습니다.' : '이 층과 갈래에는 부재가 없습니다.';
    tally();
  };
  const seek = (): void => {
    const all = findIn(site.elements, find.value);
    if (!all.length) {
      note = '그 번호나 이름의 부재가 없습니다.';
      return tally();
    }
    // 같은 말로 다시 찾으면 다음 것
    const at = now ? all.indexOf(now) : -1;
    const e = all[(at + 1) % all.length]!;
    open(e, true);
    if (all.length > 1) note = `${fmtCount(all.length)}개 가운데 ${fmtCount(all.indexOf(e) + 1)}번째입니다. 다시 누르면 다음 것으로 갑니다.`;
    tally();
  };
  const level = (): void => {
    const id = Number(floor.value);
    flatRow.hidden = !floor.value;
    stage.floor?.(floor.value ? id : null, flat.checked);
    paint();
    tally();
  };
  const said = (done: Promise<boolean>): void => {
    note = '';
    draw();
    paint();
    void done;
  };

  /** 글을 적었을 때: 다시 그리지 않는다. 칸을 떠나며 누른 단추가 새 단추로 갈리면 그 누름이 사라진다 */
  const typed = (done: Promise<boolean>): void => {
    note = '';
    paint();
    tally();
    sums();
    void done;
  };

  /** 고른 부재의 칸들 */
  const draw = (): void => keepFocus(bar, render);
  const render = (): void => {
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    tally();
    const e = now;
    if (!e) {
      head.replaceChildren('부재를 고르세요');
      more.hidden = true;
      return desk.replaceChildren(h('p', { class: 'hint' }, '3D 보기나 층 평면에서 부재를 누르거나, 번호로 찾거나, 「다음」을 누르세요.'), h('div', { class: 'plan-row' }, button('다음', () => step(1), ''), undo));
    }
    more.hidden = false;
    const { pieces } = own.stand.of(e);
    // 되돌리거나 다른 탭이 뺀 구획이면 온 부재로
    if (part !== undefined && !pieces.some((p) => p.mark.key === part)) part = undefined;
    const { state, mark, changes } = at(e);
    const verdict = verdictOf(mark);
    head.replaceChildren(data(titleOf(faceOf(e)) || e.cls), ' ', h('span', { class: 'sub' }, h('span', {}, KIND_WORDS[e.kind]), ...(e.floor ? [' · ', data(e.floor.name)] : []), ...((s) => (s ? [' · ', data(s)] : []))(site.spot(e)), ...(pieces.length ? [' · ', h('span', {}, `구획 ${fmtCount(pieces.length)}개 가운데 합격 ${fmtCount(pieces.filter((p) => p.state === 'ok').length)}개`)] : [])));
    const bad = mark?.answers.some((a) => a.verdict === 'fix') ?? false;
    const big = (v: Verdict | undefined, label: string, cls: string): HTMLButtonElement => {
      // 바뀐 부재를 다시 보고 합격이라고 하면, 적은 것은 같아도 지금의 꼴로 새로 적는다
      const b = button(label, () => said(v === 'ok' && state === 'again' ? own.confirm(e, part) : tell(e, v ? { verdict: v } : { verdict: undefined, answers: (at(e).mark?.answers ?? []).map(({ verdict: _, ...a }) => a) })), `inspect-big ${cls}`);
      b.setAttribute('aria-pressed', String(verdict === v && state !== 'again'));
      return b;
    };
    const ok = big('ok', STATE_WORDS.ok, 'inspect-ok');
    ok.disabled = bad;
    const asks = own.asks(e.kind);
    // 틀에 없어도 앞에 적은 항목은 보인다
    const names = [...new Set([...asks, ...(mark?.answers.map((a) => a.ask) ?? [])])];
    const answer = (ask: string, to: Partial<Answer>): Promise<boolean> => {
      const old = at(e).mark?.answers ?? [];
      const next: Answer = { ...(old.find((a) => a.ask === ask) ?? { ask }), ...to };
      return tell(e, { answers: names.flatMap((x) => (x === ask ? [next] : (old.find((a) => a.ask === x) ?? []))) });
    };
    const memo = h('textarea', { rows: '2', autocomplete: 'off', 'aria-label': '메모' });
    memo.value = mark?.memo ?? '';
    heeding(memo, () => at(e).mark?.memo, '\n', (v) => typed(tell(e, { memo: v })));
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      const shot = part;
      note = '사진을 넣는 중입니다…';
      tally();
      void shrink(f).then(
        (b) => {
          if (!alive() || !bar.isConnected) return;
          const name = newName();
          // 줄이는 동안 다른 부재나 구획을 골랐어도 찍은 데에 넣는다
          const done = tell(e, { photos: [...(own.stand.at(e, shot).mark?.photos ?? []), name] }, new Map([[name, b]]), shot);
          if (now === e && part === shot) said(done);
          else (note = ''), paint(), tally();
        },
        () => ((note = '이 사진은 이 브라우저에서 읽지 못합니다. JPEG이나 PNG로 바꿔 넣어 주세요.'), tally()),
      );
    });
    const shots = h('div', { class: 'inspect-shots' }, ...(mark?.photos ?? []).map((name, i) => {
      const img = h('img', { alt: '' });
      void own.photo(name).then((b) => {
        if (!img.isConnected) return;
        if (!b) return img.replaceWith(h('span', { class: 'dim' }, '사진 없음'));
        const url = URL.createObjectURL(b);
        urls.push(url);
        img.src = url;
      });
      const drop = button('사진 빼기', () => said(tell(e, { photos: (at(e).mark?.photos ?? []).filter((x) => x !== name) })));
      drop.setAttribute('aria-label', `${i + 1}번째 사진 빼기`);
      return h('figure', {}, img, drop);
    }));
    /** 구획을 고르는 단추. key가 없으면 온 부재다 */
    const piece = (name: HTMLElement, s: Standing, key?: string): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: `mini${s.state === 'none' ? '' : ` inspect-${s.state}`}` }, name, ' ', h('span', { class: 'sub' }, STATE_WORDS[s.state]));
      b.addEventListener('click', () => ((part = key), (note = ''), draw()));
      b.setAttribute('aria-pressed', String(part === key));
      return b;
    };
    desk.replaceChildren(
      ...(pieces.length ? [h('div', { class: 'inspect-pieces', role: 'group', 'aria-label': '구획' }, piece(h('span', {}, '부재 전체'), own.stand.at(e)), ...pieces.map((p) => piece(data(p.mark.part!.name), p, p.mark.key)))] : []),
      ...(changes.length ? [h('p', { class: 'inspect-again' }, h('span', {}, state === 'again' ? '합격이라고 적은 뒤에 바뀌었습니다:' : '적은 뒤에 바뀌었습니다:'), ' ', data(changeText(changes, own.unit)))] : []),
      h('div', { class: 'inspect-bigs', role: 'group', 'aria-label': '결과' }, ok, big('fix', STATE_WORDS.fix, 'inspect-fix'), big(undefined, STATE_WORDS.none, '')),
      ...(state === 'again' ? [h('p', { class: 'hint' }, '다시 보고 그대로면 「합격」을 누르세요.')] : []),
      ...(bad ? [h('p', { class: 'hint' }, '고칠 것으로 적은 항목이 있어 합격으로 적을 수 없습니다.')] : []),
      h('div', { class: 'plan-row' }, button('이전', () => step(-1), ''), button('다음', () => step(1), ''), undo),
    );
    sums();
    more.replaceChildren(
      h('summary', {}, '항목 · 메모 · 사진', ' ', written),
      ...(names.length ? [h('div', { class: 'inspect-asks' }, ...names.map((ask, i) => {
        const a = mark?.answers.find((x) => x.ask === ask);
        const mini = (v: Verdict): HTMLButtonElement => {
          const b = button(STATE_WORDS[v], () => said(answer(ask, { verdict: a?.verdict === v ? undefined : v })), `mini inspect-${v}`);
          b.setAttribute('aria-pressed', String(a?.verdict === v));
          return b;
        };
        const got = h('input', { type: 'text', autocomplete: 'off', value: a?.got ?? '', placeholder: '잰 값', 'aria-label': '잰 값' });
        heeding(got, () => at(e).mark?.answers.find((x) => x.ask === ask)?.got, ' / ', (v) => typed(answer(ask, { got: v })));
        const name = data(ask);
        name.id = `inspect-ask-${i}`;
        return h('div', { class: 'inspect-ask', role: 'group', 'aria-labelledby': name.id }, name, h('span', { class: 'inspect-pair' }, mini('ok'), mini('fix'), got));
      }))] : []),
      h('label', { class: 'field' }, h('span', {}, '메모'), memo),
      h('div', { class: 'plan-row' }, button('사진 찍기나 고르기', () => file.click()), file, ...(mark ? [h('span', { class: 'dim' }, data(mark.at.replace('T', ' ')), ...(mark.by ? [' · ', data(mark.by)] : []))] : [])),
      shots,
      ...(logOf(mark).length > 1 ? [h('ul', { class: 'inspect-log', 'aria-label': '결과가 바뀐 이력' }, ...logOf(mark).map((t) => h('li', {}, data(t.at.replace('T', ' ')), ' ', h('span', {}, STATE_WORDS[t.verdict ?? 'none']), ...(t.by || t.note ? [' ', data([t.by, t.note].filter(Boolean).join(' · '))] : []))))] : []),
      divide(e, pieces.length),
    );
  };
  /** 구획을 더하고, 고른 구획의 이름을 고치거나 빼는 칸 */
  const divide = (e: InspectElement, many: number): HTMLElement => {
    const field = (label: string, value: string, go: string, run: (v: string) => void): HTMLElement[] => {
      const el = h('input', { type: 'text', autocomplete: 'off', value });
      el.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' || ev.isComposing) return;
        ev.preventDefault();
        run(el.value);
      });
      return [h('label', { class: 'field' }, h('span', {}, label), el), button(go, () => run(el.value))];
    };
    const taken = (ok: unknown): void => {
      if (!ok) note = '이름이 비었거나 그 이름의 구획이 이미 있습니다.';
      if (ok) said(Promise.resolve(true));
      else tally();
    };
    const box = h('details', { class: 'groups', ...(dividing ? { open: '' } : {}) }, h('summary', {}, '구획으로 나누기'),
      h('p', { class: 'hint' }, '바닥판 하나를 여러 날에 치거나 검측할 때처럼, 부재 하나에 구획마다 따로 적습니다. 구획이 모두 합격이어야 그 부재가 합격입니다.'),
      h('div', { class: 'plan-row' }, ...field('새 구획의 이름', uiText(`${fmtCount(many + 1)}구획`), '구획 더하기', (v) => taken(((key) => key && (part = key))(own.split(e, v))))),
      ...((p) => (p ? [h('div', { class: 'plan-row' }, ...field('이 구획의 이름', p.mark!.part!.name, '이름 고치기', (v) => taken(own.rename(e, part!, v))), button('이 구획 빼기', () => (own.unsplit(e, part!), (part = undefined), said(Promise.resolve(true)))))] : []))(part === undefined ? undefined : at(e)));
    box.addEventListener('toggle', () => void (dividing = box.open));
    return box;
  };

  const undo = button('되돌리기', () => {
    const [key] = own.undo();
    note = key ? '' : '되돌릴 것이 없습니다.';
    const e = key === undefined ? undefined : site.byKey.get(key);
    if (e && e !== now) open(e, true, own.stand.of(e).pieces.some((p) => p.mark.key === part) ? part : undefined);
    else draw();
    paint();
  });
  find.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing) return;
    ev.preventDefault();
    seek();
  });
  const flatRow = h('label', { class: 'inline', hidden: true }, flat, h('span', {}, '평면으로 보기'));
  floor.addEventListener('change', level);
  flat.addEventListener('change', level);
  kind.addEventListener('change', () => (paint(), tally()));
  left.addEventListener('change', () => {
    if (!left.checked) restore();
    paint();
  });
  /** 숨긴 것과 격리한 것을 앞의 것으로 */
  const restore = (): void => {
    if (floor.value) return void stage.floor?.(Number(floor.value), flat.checked);
    if (was.isolated) vis.isolate(was.isolated, was.label, was.ui);
    else vis.showAll();
    vis.hide(was.hidden);
  };
  const deaf = stage.hear?.((id) => {
    const e = id === null ? undefined : site.of(id);
    if (e && e !== now) open(e);
  });
  // 저장을 마친 뒤에는 수와 말만, 다른 탭의 것을 가져오면 색까지 새로. 글을 적는 중인 칸은 그대로 둔다
  const heard = (keys?: ReadonlySet<string>): void => {
    if (!bar.isConnected) return;
    if (!keys) return tally();
    const el = document.activeElement;
    if (now && keys.has(now.key) && !(more.contains(el) && el?.matches('input[type=text], textarea'))) draw();
    else tally();
    paint();
  };
  own.heard.add(heard);
  const drop = (): void => {
    deaf?.();
    own.heard.delete(heard);
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    if (!bar.isConnected) return;
    bar.remove();
    if (!alive()) return;
    vis.clearColors();
    if (floor.value) stage.floor?.(null, false);
    floor.value = '';
    restore();
    stage.redraw();
  };
  const bar = h('section', { class: 'plan-bar inspect-bar', 'aria-label': '현장 점검' },
    h('div', { class: 'plan-row plan-top' }, head, button('점검 닫기', drop)),
    desk,
    told, says, more,
    h('details', { class: 'groups' }, h('summary', {}, '찾기와 볼 부재 고르기'), h('div', { class: 'plan-row' }, h('span', { class: 'inspect-find' }, find, button('찾기', seek))), h('div', { class: 'plan-row' }, floorRow, kindRow, flatRow, h('label', { class: 'inline' }, left, h('span', {}, '남은 것만 보이기')))));
  bar.addEventListener('drop', drop);
  stage.box.append(bar);
  draw();
  paint();
  const first = [...vis.selected].map((id) => site.of(id)).find((e) => !!e);
  if (first) open(first);
  bar.querySelector('button')?.focus({ preventScroll: true });
  return drop;
}
