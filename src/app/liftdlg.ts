/**
 * 「양중 검토(PDF·DXF·CSV·XLSX)」의 창(127차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 liftjobs.ts, 표와 그림은 liftsheet.ts, 넣은 값은 liftbook.ts.
 * 들 것과 단위 무게와 크레인의 자리와 정격 표를 이 창에서 넣는다. 줄을 누르면 모형에서 그 부재와 크레인에서 가는 길을 보고, 못 드는 것을 이슈(BCF)로 보낼 수 있다. 값이 바뀌어도 이미 잰 부재는 다시 재지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { isFoot } from './footinch';
import { fmtCount } from './format';
import { placeBoard } from './joinerydlg';
import { chartRows, chartText, craneRows, craneText, FEET, keepLifts, type LiftBad, type LiftLack, type LiftSet, type LiftUnit, METRIC, type Misread, readLifts, stuffRows, weightRows, weightText, yardRows, yardText } from './liftbook';
import type { LiftResult, LiftsFound } from './liftjobs';
import { fails, LiftBoard } from './liftsheet';
import { LOSS_PEN } from './losssheet';
import { widen } from './planbar';
import { num } from './reachbook';
import { uiText } from './screen';
import { Sheet } from './sheet';

const MUTE = '해석 기능이 멈춰 부재를 묻지 못했습니다. 양중을 검토할 수 없습니다.';
const NONE = '형상이 있는 부재가 없어 양중을 검토할 수 없습니다.';
const MISS = '넣은 말에 맞는 것이 없어 셈하지 않았습니다. 들 것의 말과 층을 확인해 주세요.';
const LACK_WORDS: Readonly<Record<LiftLack, string>> = { what: '들 것', weight: '단위 무게', hook: '후크의 무게', gear: '매다는 도구의 무게', use: '정격에서 쓸 몫', charts: '정격 표', cranes: '크레인의 자리와 그 정격 표', yards: '쌓아 두는 곳' };
const BAD_WORDS: Readonly<Record<LiftBad, string>> = { cells: '칸의 수가 맞지 않습니다', name: '이름이 비었습니다', number: '수를 읽지 못했거나 너무 큽니다', chart: '정격의 줄 앞에 표의 이름을 [ ]로 적어 주세요', twice: '같은 것이 앞에 있습니다', rows: '정격의 줄이 없는 표입니다' };

/** 셈한 뒤에 할 말들 */
export function liftTell(board: LiftBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  const bad = c.no + c.out + c.low;
  return [
    ...(bad ? [`못 드는 것이 ${n(bad)}개 있습니다.`] : []),
    ...(c.tight ? [`정격 안이지만 쓸 몫을 넘은 것이 ${n(c.tight)}개 있습니다.`] : []),
    ...(c.blind ? [`무게를 몰라 답하지 못한 것이 ${n(c.blind)}개 있습니다.`] : []),
    ...(found.stuffs.length ? [`${uiText('단위 무게를 모르는 재료:')} ${found.stuffs.slice(0, 6).map((s) => `${s.stuff || uiText('재료 모름')} (${n(s.count)})`).join(', ')}${found.stuffs.length > 6 ? ` +${n(found.stuffs.length - 6)}` : ''}`] : []),
    ...((l) => (l.length ? [`${uiText('정격 표에 없는 이름:')} ${l.join(', ')}`] : []))([...new Set(found.cranes.flatMap((x) => x.lost))]),
    ...(found.lostTasks.length ? [`${uiText('맞는 일이 없는 말:')} ${found.lostTasks.join(', ')}`] : []),
    ...(found.bare ? [`형상이 없어 표에 없는 부재가 ${n(found.bare)}개 있습니다.`] : []),
    ...(found.site.mute.length ? [`${uiText('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${found.site.mute.join(' · ')}`] : []),
  ];
}
type Lifts = BoardMade & { board: LiftBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function liftsMade(found: LiftsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Lifts | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.units.whole.length) return { why: NONE };
  if (found.lacks.length) return { why: `${uiText('비어 있어 셈하지 않았습니다:')} ${found.lacks.map((l) => uiText(LACK_WORDS[l])).join(', ')}` };
  if (!found.results.length) return { why: MISS };
  const board = new LiftBoard(found, index.lengthUnit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(index.lengthUnit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `들 것 ${fmtCount(found.results.length)}개 가운데 들 수 있는 것은 ${fmtCount(board.counts.ok)}개입니다.`,
    notes: liftTell(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [96, 384, 192] : [100, 500, 200]),
  };
}
/** 도면 묶음에 넣을 표 */
export const liftBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Lifts | { why: string }> => liftsMade(await counted.lifts(stopped), index);

/** 못 드는 것마다의 이슈. 붙일 부재는 처음 연 파일의 것이다 */
export function liftIssues(board: LiftBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return board.found.results.filter((r) => fails(r.state)).map((r) => {
    const guid = guids.get(board.owner(r)) ?? '';
    const { cg, low, top } = r.piece;
    return {
      title: [uiText('양중'), board.state(r.state).slice(2), board.place(r)].join(' · '), description: [board.told(r), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: [cg[0] - 2, cg[1] - 2, low - 0.5, cg[0] + 2, cg[1] + 2, top + 0.5].map((v, k) => v + (shift[k % 3] ?? 0)), image: null,
    };
  });
}

interface Tools {
  solve(set: LiftSet): void;
  show?: ((rows: readonly LiftResult[] | null) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
  /** 화면에서 고른 것의 한가운데(파일의 좌표 m)와 밑의 높이 */
  spot?: (() => readonly [number, number, number] | null) | undefined;
}
/** 값을 넣는 칸들과, 들지 못하거나 빠듯한 것의 목록 */
class LiftDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  constructor(private readonly set: LiftSet, unit: LiftUnit, private readonly to: Tools) {
    const u = uiText;
    const feet = unit === FEET;
    const say = (v: number | undefined, k: number): string => (v === undefined ? '' : String(Number((v / k).toFixed(4))));
    /** 수 하나. 0도 넣을 수 있다 */
    const real = (label: string, key: 'hook' | 'gear' | 'use' | 'sling' | 'clear' | 'over', k: number, most: number, signed = false): HTMLElement => this.text(label, say(set[key], k), (v) => {
      const minus = signed && /^[-\u2212]/.test(v);
      const got = v ? num(minus ? v.slice(1) : v) * k * (minus ? -1 : 1) : undefined;
      if (got !== undefined && !(Math.abs(got) <= most && (key !== 'use' || got > 0))) return u(key === 'use' ? '몫은 0보다 크고 100까지의 수로 넣거나 비워 주세요.' : '0이거나 그보다 큰 수로 넣거나 비워 주세요.');
      if (got === undefined) delete set[key];
      else set[key] = got;
      return undefined;
    });
    const words = (label: string, key: 'what' | 'floors' | 'task' | 'leave'): HTMLElement => this.text(label, set[key] ?? '', (v) => void (v ? (set[key] = v) : delete set[key]));
    const tick = (label: string, on: boolean, put: (on: boolean) => void): HTMLElement => {
      const box = h('input', { type: 'checkbox' });
      box.checked = on;
      box.addEventListener('change', () => (put(box.checked), this.keep()));
      return h('label', { class: 'inline' }, box, h('span', {}, label));
    };
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    /** 여러 줄을 넣는 칸 */
    const area = <T>(label: string, rows: number, value: string, hint: string, read: (text: string) => T[] | Misread, put: (got: T[]) => void, by: string): { el: HTMLElement; box: HTMLTextAreaElement } => {
      const box = h('textarea', { rows, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: hint, 'aria-describedby': by });
      box.value = value;
      let was = value;
      box.addEventListener('change', () => {
        if (box.value === was) return;
        const got = read(box.value);
        const bad = !Array.isArray(got);
        bad ? box.setAttribute('aria-invalid', 'true') : box.removeAttribute('aria-invalid');
        if (bad) return void this.told.replaceChildren(data(`${label} · ${u('읽지 못한 줄')} ${fmtCount(got.line)}: ${u(BAD_WORDS[got.why])}`));
        was = box.value;
        put(got);
        this.keep();
      });
      return { el: h('label', { class: 'field tall' }, h('span', { translate: 'no' }, label), box), box };
    };
    const [m, t] = [unit.long, unit.heavy];
    const stuffs = area(`${u('재료의 단위 무게')} (${unit.dense})`, 3, weightText(set.stuffs, unit.kgm3), feet ? `${u('콘크리트')} | 150\n${u('강재')} | 490` : `${u('콘크리트')} | 2400\n${u('강재')} | 7850`, (s) => stuffRows(s, unit), (l) => (l.length ? (set.stuffs = l) : delete set.stuffs), 'lift-stuff');
    const each = area(`${u('하나의 무게')} (${t})`, 2, weightText(set.each, unit.kg), feet ? `${u('공조기')} | 1800` : `${u('공조기')} | 0.8`, (s) => weightRows(s, unit.kg), (l) => (l.length ? (set.each = l) : delete set.each), 'lift-stuff');
    const cranes = area(`${u('크레인')} (${m})`, 3, craneText(set.cranes, unit), feet ? `A | 65 | -20 | 0 | ${u('붐')} 100` : `A | 20 | -6 | 0 | ${u('붐')} 30`, (s) => craneRows(s, unit), (l) => (l.length ? (set.cranes = l) : delete set.cranes), 'lift-crane');
    const charts = area(`${u('정격 표')} (${m}, ${t})`, 7, chartText(set.charts, unit), feet ? `[${u('붐')} 100 | 10]\n20 | 50000 | 95\n40 | 21000 | 88\n60 | 11000 | 74` : `[${u('붐')} 30 | 3]\n6 | 25 | 29\n12 | 10.5 | 26\n18 | 5.8 | 22`, (s) => chartRows(s, unit), (l) => (l.length ? (set.charts = l) : delete set.charts), 'lift-chart');
    const yards = area(`${u('쌓아 두는 곳')} (${m})`, 2, yardText(set.yards, unit), feet ? `${u('야적장')} | 30 | -50 | 60 | -35` : `${u('야적장')} | 10 | -15 | 20 | -10`, (s) => yardRows(s, unit), (l) => (l.length ? (set.yards = l) : delete set.yards), 'lift-yard');
    /** 모형에서 고른 것의 자리를 줄로 더한다 */
    const add = (to: HTMLTextAreaElement, name: string, tall: boolean): HTMLElement[] => (this.to.spot ? [button('고른 것의 자리를 줄로 더하기', () => {
      const at = this.to.spot!();
      if (!at) return void (this.told.textContent = u('모형에서 먼저 하나를 고른 뒤 이 창을 여세요.'));
      const no = to.value.split('\n').filter((l) => l.trim()).length + 1;
      to.value = `${to.value.trimEnd()}${to.value.trim() ? '\n' : ''}${[`${name} ${no}`, ...at.slice(0, tall ? 3 : 2).map((v) => say(Number(v.toFixed(3)), unit.m)), ...(tall && set.charts?.[0] ? [set.charts[0].name] : [])].join(' | ')}`;
      to.dispatchEvent(new Event('change'));
    })] : []);
    const send = button('이슈로 보내기', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '들지 못하거나 빠듯한 것'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 모형에서 그 부재와 크레인에서 가는 길을 보입니다.')] : []), this.lines,
      h('div', { class: 'acts' }, ...(to.show ? [button('모두 모형에서 보기', () => to.show!(null))] : []), ...(to.issue ? [send] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '들 것과 무게'),
        h('p', { class: 'hint', id: 'lift-stuff' }, `들 것은 이름 · 형식이나 종류(기둥 · 보 · 벽 · 바닥판 · 모듈 · 설비)에 든 말을 쉼표로 나눠 넣으세요. *는 모두입니다. 단위 무게는 한 줄에 「재료에 든 말 | ${unit.dense}」이고 앞의 줄부터 맞춰 봅니다. 형상으로 무게를 낼 수 없는 설비는 「이름에 든 말 | 하나의 무게」를 넣으세요. 앱은 단위 무게를 정하지 않습니다.`),
        words('들 것의 이름이나 종류', 'what'), words('이 층만', 'floors'), words('공정표의 이 일에 든 것만', 'task'), words('들지 않을 것의 이름이나 종류', 'leave'),
        tick('모듈을 풀어 부재마다 들기', !!set.apart, (on) => (on ? (set.apart = true) : delete set.apart)), stuffs.el, each.el),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '크레인과 정격 표'),
        h('p', { class: 'hint', id: 'lift-chart' }, `정격 표는 「[표의 이름 | 가장 짧은 반경]」 줄 밑에 「반경 | 드는 무게 | 후크가 오르는 높이」를 한 줄씩 넣으세요(${m}, ${t}). 붐의 길이마다 표를 하나씩 둡니다. 두 줄의 사이는 더 먼 줄의 값으로 봅니다. 후크의 높이는 크레인이 놓인 바닥에서 재고, 없으면 비웁니다.`),
        charts.el,
        h('p', { class: 'hint', id: 'lift-crane' }, '크레인은 한 줄에 「이름 | X | Y | 놓인 높이 | 쓸 표의 이름들」이고 파일의 좌표입니다. 표를 비운 줄은 옮겨 놓아 볼 자리입니다.'),
        cranes.el, ...add(cranes.box, u('크레인'), true),
        h('p', { class: 'hint', id: 'lift-yard' }, '쌓아 두는 곳은 「이름 | X | Y」나 네모의 두 귀 「이름 | X1 | Y1 | X2 | Y2」입니다. 네모는 가장 먼 귀에서 셈합니다.'),
        yards.el, ...add(yards.box, u('야적장'), false),
        tick('들어 올리는 데는 보지 않기', !!set.noYard, (on) => (on ? (set.noYard = true) : delete set.noYard))),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '여유와 후크의 높이'),
        h('p', { class: 'hint' }, '후크와 매다는 도구는 없으면 0을 넣으세요. 정격에서 쓸 몫까지만 드는 것으로 보고, 정격 안이지만 그 몫을 넘은 것은 따로 말합니다.'),
        real(`${u('후크의 무게')} (${t})`, 'hook', unit.kg, 2e7), real(`${u('매다는 도구의 무게')} (${t})`, 'gear', unit.kg, 2e7), real(`${u('정격에서 쓸 몫')} (%)`, 'use', 0.01, 1),
        real(`${u('후크에서 부재의 윗면까지')} (${m})`, 'sling', unit.m, 1000), real(`${u('놓을 자리 위로 비울 높이')} (${m})`, 'clear', unit.m, 1000), real(`${u('넘어가야 할 높이(파일의 높이)')} (${m})`, 'over', unit.m, 1e8, true)),
      this.told,
      this.list,
    );
    this.show(null);
  }
  private keep(): void {
    this.told.textContent = keepLifts(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(label: string, value: string, put: (v: string) => string | undefined | void): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', value });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.normalize('NFKC').trim();
      if (v === was) return;
      const bad = put(v) ?? '';
      this.told.textContent = bad;
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return;
      was = v;
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field tall' }, h('span', {}, label), el);
  }
  /** 셈한 표를 보인다 */
  show(board: LiftBoard | null): void {
    this.list.hidden = !board;
    const rows = board ? board.found.results.filter((r) => r.state !== 'ok') : [];
    this.lines.replaceChildren(...(rows.length ? rows.map((r) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show ? {} : { disabled: true }) }, data(board!.place(r)), h('span', { translate: 'no' }, board!.state(r.state)), h('span', { class: 'sub', translate: 'no' }, board!.told(r)));
      el.addEventListener('click', () => this.to.show?.([r]));
      return el;
    }) : [h('p', { class: 'hint' }, '모두 들 수 있습니다.')]));
  }
}

/** 창을 연다 */
export function saveLifts(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '양중 검토',
    table: '양중 검토',
    which: 'lifts',
    tail: 'lifting',
    hint: '부재마다의 무게와 무게 중심을 내고, 크레인을 둔 자리에서의 반경을 넣은 정격 표와 견주어 못 드는 것과 남는 몫을 냅니다. 정격과 여유와 단위 무게는 넣은 것만 쓰고, 무게를 모르는 것은 드는 것으로 세지 않습니다. 바닥이 버티는지와 바람과 어느 규정에 맞는지는 말하지 않습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 양중을 검토할 수 있습니다.',
    busy: '들 부재의 무게를 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '양중 검토 CSV를 저장했습니다.', dxf: '양중 검토 DXF를 저장했습니다.', pdf: '양중 검토 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.liftable(stopped);
      if (!site) return { why: MUTE };
      if (!site.units.whole.length) return { why: NONE };
      const set = structuredClone(counted.liftSet ?? readLifts());
      let now = await counted.lifts(stopped);
      let turn = 0;
      let board: LiftBoard | null = null;
      // 값이 비었어도 넣을 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(liftsMade(now, index));
      const first = made();
      const metric = !isFoot(index.lengthUnit.toMetre) && Math.abs(index.lengthUnit.toMetre - 0.0254) > 1e-9;
      const panel: BoardMade['panel'] = (redo, close) => {
        const desk: LiftDesk = new LiftDesk(set, metric ? METRIC : FEET, {
          solve: (next) => {
            counted.liftSet = next;
            const mine = ++turn;
            void counted.lifts(() => stopped() || mine !== turn).then((found) => {
              if (!found || mine !== turn || stopped()) return;
              now = found;
              redo(made());
              desk.show(board);
            });
          },
          spot: app.chosen && ((): readonly [number, number, number] | null => {
            const boxes = app.chosen!().picked.flatMap((id) => site.kin(id)).flatMap((id) => ((b) => (b ? [b] : []))(site.boxes.get(id)));
            if (!boxes.length) return null;
            const b = boxes.reduce<number[]>((m, x) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, x[k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
            return [(b[0]! + b[3]!) / 2 + index.shift[0]!, (b[1]! + b[4]!) / 2 + index.shift[1]!, b[2]! + (index.shift[2] ?? 0)];
          }),
          show: app.show && app.route && ((rows) => {
            const results = rows ?? board!.found.results.filter((r) => r.state !== 'ok');
            const list = results.length ? results : board!.found.results;
            const wires = board!.wires(list);
            const label = rows ? rows.map((r) => [board!.place(r), board!.told(r)].join(' · ')).join(' / ') : uiText(`들 것 ${fmtCount(list.length)}개`);
            const ids = board!.near(list);
            close();
            // 휴대폰에서 이슈로 보낸 뒤에는 이슈 탭이 모형을 덮고 있다
            if (app.stage) widen(app.stage);
            app.show!(ids);
            if (wires) app.route!({ label, words: ['양중:', '가는 길 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: [0.8, 0.2, 0.1, 1], fit: false } });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(board.found.results.filter((r) => fails(r.state)).map((r) => board!.owner(r)))].filter(Boolean);
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = liftIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift);
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        desk.show(board);
        return desk.el;
      };
      return { ...first, panel };
    },
  });
}
