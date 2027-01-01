/**
 * 「감지기와 스프링클러가 닿는 범위(PDF·DXF·CSV·XLSX)」의 창(122차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으는 것은 reachjobs.ts, 셈은 reachgauge.ts, 표와 그림은 reachsheet.ts, 규칙은 reachbook.ts.
 * 규칙을 넣거나 CSV로 주고받는다. 줄을 누르면 모형에서 그 방과 비는 데(빨강)를 보고, 걸린 것을 이슈(BCF)로 보낼 수 있다. 규칙이 바뀌어도 형상을 다시 읽지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { csvBlob, exportName, toCsv } from './csv';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { widen } from './planbar';
import { cellsOf as csvCells, textOf } from './pricelist';
import { cellsOf, foldCells, keepReaches, LOW, type ReachLack, type ReachRule, reachRules, type ReachSet, readReaches, rulesIn, rulesText } from './reachbook';
import type { ReachesFound } from './reachjobs';
import { ReachBoard, type ReachLine } from './reachsheet';
import { withRules } from './ruledesk';
import { saveBlob } from './save';
import { screenLanguage, uiText } from './screen';
import { Sheet } from './sheet';

const MUTE = '해석 기능이 멈춰 방과 기구를 묻지 못했습니다. 닿는 범위를 볼 수 없습니다.';
const BLANK = '규칙이 없어 아무것도 보지 않았습니다. 무엇이 어느 방에 얼마나 닿는지 넣어 주세요.';
const NOBODY = '규칙의 말에 맞는 기구가 없어 아무것도 보지 않았습니다. 이름 · 형식 · 종류 · 클래스에 든 말로 넣어 주세요.';
const NOWHERE = '볼 방이 없어 아무것도 보지 않았습니다. 이 파일에 방(IfcSpace)이 적혀 있는지와 규칙의 방 이름을 확인해 주세요.';
const LACKS: Readonly<Record<ReachLack, string>> = {
  cells: '무엇이 | 어느 방에 | 닿는 법 | 값 | 서로의 사이 | 벽까지 | 넓이 | 막는 것 꼴로 넣어 주세요', what: '무엇이 닿는지 넣어 주세요', way: '닿는 법은 반지름 · 정사각형 · 걷는 거리 가운데 하나로 넣어 주세요',
  reach: '닿는 값은 0보다 크고 200 m보다 작은 수로 넣거나 비워 주세요', apart: '서로의 사이는 1800-4600이나 -4600이나 1800- 꼴로 넣거나 비워 주세요', wall: '벽까지는 100-2300이나 -2300이나 100- 꼴로 넣거나 비워 주세요',
  area: '넓이는 0보다 큰 m²로 넣거나 비워 주세요', block: '막는 것은 벽, 보 400, 없음 가운데 하나로 넣거나 비워 주세요', blank: '닿는 값 · 사이 · 벽까지 · 넓이 가운데 하나는 넣어 주세요', twice: '같은 규칙이 앞에 있습니다',
};

/** 본 뒤에 할 말들 */
export function reachText(board: ReachBoard): string[] {
  const { counts: { kinds: k, gaps, loose }, found } = board;
  const n = fmtCount;
  const rules = found.set.rules ?? [];
  const lack = rules.flatMap((r, i) => (found.counts[i]!.eyes ? [] : [r.what]));
  const away = rules.flatMap((r, i) => (found.counts[i]!.eyes && !found.counts[i]!.rooms ? [r.rooms] : []));
  return [
    ...(k.none ? [`기구가 없는 방이 ${n(k.none)}개 있습니다.`] : []),
    ...(k.gap ? [`덮이지 않은 데가 있는 방이 ${n(k.gap)}개 있습니다. 비는 데는 모두 ${n(gaps)}곳입니다.`] : []),
    ...(k.off ? [`닿는 데는 비지 않았지만 간격이나 맡는 넓이가 벗어난 방이 ${n(k.off)}개 있습니다.`] : []),
    ...(k.math ? [`도형을 셈하지 못한 방이 ${n(k.math)}개 있습니다.`] : []),
    ...(k.bare ? [`형상이 없어 보지 못한 방이 ${n(k.bare)}개 있습니다.`] : []),
    ...(k.blind ? [`형상이 없는 벽이 있어 덮였다고 할 수 없는 방이 ${n(k.blind)}개 있습니다.`] : []),
    ...(loose ? [`어느 방의 것인지 모르는 기구가 ${n(loose)}개 있습니다. 이 기구들은 어느 방도 덮지 않는 것으로 보았습니다.`] : []),
    ...(lack.length ? [`걸린 기구가 없는 규칙이 ${n(lack.length)}줄 있습니다: ${lack.join(' / ')}`] : []),
    ...(away.length ? [`걸린 방이 없는 규칙이 ${n(away.length)}줄 있습니다: ${away.join(' / ')}`] : []),
    ...(found.site.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${found.site.mute.join(' · ')}`] : []),
  ];
}
type Reaches = BoardMade & { board: ReachBoard };
/** 본 것에서 표를. 만들 것이 없으면 그 까닭 */
export function reachesMade(found: ReachesFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Reaches | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.set.rules?.length) return { why: BLANK };
  if (!found.eyes.length) return { why: NOBODY };
  if (!found.rows.length) return { why: NOWHERE };
  const unit = index.lengthUnit;
  const board = new ReachBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  const { eyes, rooms, kinds } = board.counts;
  return {
    board, pen: LOSS_PEN, count: `기구 ${fmtCount(eyes)}개로 본 방 ${fmtCount(rooms)}줄 가운데 ${fmtCount(kinds.fine ?? 0)}줄이 넣은 값에서 벗어나지 않았습니다.`,
    notes: reachText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const reachBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Reaches | { why: string }> => reachesMade(await counted.reaches(stopped), index);

const titleOf = (board: ReachBoard, l: ReachLine): string => [l.floor?.name ?? '', l.title, board.found.set.rules![l.rule]!.what].filter(Boolean).join(' · ');
/** 걸린 방마다의 이슈. 붙일 부재는 처음 연 파일의 것이다 */
export function reachIssues(board: ReachBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return board.lines.filter((l) => l.bad).flatMap((l) => {
    const guid = guids.get(board.owner(l)) ?? '';
    const box = board.bounds(l);
    // 형상이 없는 방은 갈 자리가 없다
    if (!box) return [];
    return [{
      title: [uiText('닿는 범위'), board.state(l), titleOf(board, l)].join(' · '), description: [board.told(l), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: box.map((v, i) => v + (i < 3 ? -0.2 : 0.2) + (shift[i % 3] ?? 0)), image: null,
    }];
  });
}

/** 규칙의 CSV: 사이와 벽까지는 두 칸으로 나눈다(1800-4600은 표 프로그램이 날짜로 바꾼다) */
export function rulesCsv(rules: readonly ReachRule[], unit: number, name: string): string[][] {
  const u = uiText;
  const m = ` (${name})`;
  return [
    [u('무엇이'), u('어느 방에'), u('닿는 법'), u('닿는 값') + m, u('가장 가까운 사이') + m, u('가장 먼 사이') + m, u('벽까지 가장 가까운 것') + m, u('벽까지 가장 먼 것') + m, `${u('하나가 맡는 넓이')} (m²)`, u('막는 것')],
    ...rules.map((r) => cellsOf(r, unit, u)),
  ];
}
/** 규칙의 CSV를 읽는다. 첫 줄은 열의 이름이다 */
export const rulesFrom = (text: string, unit: number): ReturnType<typeof reachRules> => {
  const [, ...rows] = csvCells(text.replace(/^\u{feff}/u, ''));
  const got = reachRules(rows.map((r) => (r.some((c) => c.trim()) ? foldCells(r) : [])), unit);
  return Array.isArray(got) ? got : { ...got, line: got.line + 1 };
};

interface Tools {
  solve(set: ReachSet): void;
  show?: ((lines: readonly ReachLine[]) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
  file: string;
}
/** 규칙을 넣는 칸들과, 살펴볼 방의 목록 */
class ReachDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  private board: ReachBoard | null = null;
  private was: string;
  constructor(private readonly set: ReachSet, unit: ModelIndexData['lengthUnit'], private readonly to: Tools) {
    const inches = Sheet.feet(unit.toMetre);
    const [name, k] = inches ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
    const rules = h('textarea', { rows: 5, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', 'aria-describedby': 'reach-rules' });
    const u = uiText;
    const eg = `${u('감지기')} | * | ${u('반지름')} | ${inches ? '240 | -360 | -180' : '6000 | -9000 | -4500'} | 60 | ${u('벽')}`;
    rules.placeholder = eg;
    rules.value = this.was = rulesText(set.rules, k, u);
    const use = (got: ReturnType<typeof reachRules>): boolean => {
      const bad = !Array.isArray(got);
      bad ? rules.setAttribute('aria-invalid', 'true') : rules.removeAttribute('aria-invalid');
      if (bad) {
        this.told.replaceChildren(data(`${u('읽지 못한 줄')} ${fmtCount(got.line)}: ${u(LACKS[got.why])}`));
        return false;
      }
      if (got.length) set.rules = got;
      else delete set.rules;
      this.was = rules.value;
      this.keep();
      return true;
    };
    rules.addEventListener('change', () => void (rules.value !== this.was && use(rulesIn(rules.value, k))));
    const input = h('input', { type: 'file', accept: '.csv,.txt,text/csv', hidden: true, 'aria-hidden': 'true', tabindex: -1 });
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      input.value = '';
      if (f) void f.arrayBuffer().then((bytes) => {
        const got = rulesFrom(textOf(bytes, screenLanguage()), k);
        if (Array.isArray(got) && !got.length) return void (this.told.textContent = u('이 파일에서 규칙을 읽지 못했습니다. 첫 줄은 열의 이름이고, 다음 줄부터 규칙입니다.'));
        if (!use(got)) return;
        rules.value = this.was = rulesText(got as ReachRule[], k, u);
        this.told.replaceChildren(h('span', {}, `규칙 ${fmtCount((got as ReachRule[]).length)}줄을 읽었습니다.`));
      }, () => void (this.told.textContent = u('파일을 읽지 못했습니다.')));
    });
    const acts = h('div', { class: 'acts' }, button('규칙을 CSV로 저장', () => saveBlob(csvBlob(toCsv(rulesCsv(set.rules ?? [], k, name))), exportName(to.file, 'reach-rules', 'csv'))), button('CSV에서 규칙 읽기', () => input.click()), input);
    const low = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: String(Number(((set.low ?? LOW) / k).toFixed(3))) });
    let old = low.value;
    const lowered = (): void => {
      const text = low.value.trim();
      if (text === old) return;
      const v = Number(text.replace(',', '.')) * k;
      const bad = !!text && !(v > 0 && v <= 10);
      bad ? low.setAttribute('aria-invalid', 'true') : low.removeAttribute('aria-invalid');
      if (bad) return void (this.told.textContent = u('높이는 0보다 크고 10 m보다 작은 수로 넣어 주세요.'));
      if (!text || Math.abs(v - LOW) < 1e-9) delete set.low;
      else set.low = v;
      low.value = old = text || String(Number((LOW / k).toFixed(3)));
      this.keep();
    };
    low.addEventListener('change', lowered);
    // Enter는 창의 저장이 아니라 이 칸을 마치는 것이다
    low.addEventListener('keydown', (e) => void (e.key === 'Enter' && !e.isComposing && (e.preventDefault(), lowered())));
    const send = h('button', { type: 'button', class: 'mini' }, '이슈로 보내기');
    send.addEventListener('click', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '살펴볼 방'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 그 층의 평면에서 그 방과 닿는 데를 보입니다. 덮이지 않은 데는 빨강입니다.')] : []), this.lines,
      h('div', { class: 'acts' }, ...(to.show ? [button('모든 방을 모형에서 보기', () => this.board && to.show!(this.board.lines))] : []), ...(to.issue ? [send] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '닿는 범위의 규칙'),
        h('p', { class: 'hint', id: 'reach-rules' }, `한 줄에 「무엇이 | 어느 방에 | 닿는 법 | 값 | 서로의 사이 | 벽까지 | 넓이 | 막는 것」을 넣으세요(${eg}). 무엇이에는 이름 · 형식 · 종류 · 클래스에 든 말이고 쉼표로 여럿을 적습니다(IfcSensor, SPRINKLER). 어느 방에는 방의 번호나 이름에 든 말이고 *는 모든 방입니다.`),
        h('p', { class: 'hint' }, `닿는 법은 반지름 · 정사각형(값은 한 변) · 걷는 거리입니다. 사이와 벽까지는 「가까운 것-먼 것」이고 한쪽을 비울 수 있습니다. 막는 것은 벽(비우면 이것) · 보 400(천장에서 그보다 내려온 보까지) · 없음입니다. 길이는 ${name}, 넓이는 m²입니다. 비운 칸은 보지 않습니다. 앱은 규정의 값을 적지 않습니다.`),
        h('label', { class: 'field tall' }, h('span', {}, '규칙'), rules), acts,
        h('label', { class: 'field' }, h('span', {}, `막지 않는 칸막이의 높이 (${name})`), low)),
      this.told,
      this.list,
    );
    this.show(null);
  }
  private keep(): void {
    this.told.textContent = keepReaches(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  /** 본 표를 보인다 */
  show(board: ReachBoard | null): void {
    this.board = board;
    this.list.hidden = !board;
    const rows = board?.lines.filter((l) => l.bad) ?? [];
    this.lines.replaceChildren(...(rows.length ? rows.map((l) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show && l.room >= 0 ? {} : { disabled: true }) }, data(titleOf(board!, l)), h('span', {}, board!.state(l)), h('span', { class: 'sub', translate: 'no' }, board!.told(l)));
      el.addEventListener('click', () => this.to.show?.([l]));
      return el;
    }) : [h('p', { class: 'hint' }, '살펴볼 방이 없습니다.')]), ...(board?.loose() ?? []).map(({ eye, no, why }) => h('p', { class: 'hint', translate: 'no' }, [no, eye.floor?.name ?? '', eye.name, `${uiText('방을 모르는 기구')}(${why})`].filter(Boolean).join(' · '))));
  }
}

/** 창을 연다 */
export function saveReaches(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '감지기와 스프링클러가 닿는 범위',
    table: '닿는 범위',
    which: 'reaches',
    tail: 'reach',
    hint: '감지기나 스프링클러나 소화기나 무선 중계기가 방마다 비는 데 없이 닿는지 봅니다. 닿는 값과 서로의 간격과 벽까지의 거리는 넣은 규칙의 것이고, 벽과 칸막이와 기둥 너머는 덮지 않는 것으로 봅니다. 방으로 적힌 데만 봅니다. 어느 규정에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 닿는 범위를 볼 수 있습니다.',
    busy: '방과 기구와 막는 것을 보는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '닿는 범위 CSV를 저장했습니다.', dxf: '닿는 범위 DXF를 저장했습니다.', pdf: '닿는 범위 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.reachable(stopped);
      if (!site) return { why: MUTE };
      const set = structuredClone(counted.reachSet ?? readReaches());
      let now = await counted.reaches(stopped);
      const storeys = new Set(index.storeys.map((s) => s.id));
      let turn = 0;
      let board: ReachBoard | null = null;
      // 규칙이 없어도 넣을 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(reachesMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const solve = (next: ReachSet): void => {
          counted.reachSet = next;
          const mine = ++turn;
          void counted.reaches(() => stopped() || mine !== turn).then((found) => {
            if (!found || mine !== turn || stopped()) return;
            now = found;
            redo(made());
            desk.show(board);
          });
        };
        const build = (): ReachDesk => new ReachDesk(set, index.lengthUnit, {
          file: app.name,
          solve,
          show: app.show && app.route && ((lines) => {
            const wires = board!.wires(lines);
            const [l] = lines;
            const label = lines.length === 1 ? [titleOf(board!, l!), board!.state(l!), board!.told(l!)].filter(Boolean).join(' · ') : uiText(`방 ${fmtCount(lines.length)}개`);
            const floors = [...new Set(lines.flatMap((x) => (x.room < 0 ? [] : [Number(x.floor?.key)])))];
            // 처음 연 파일의 한 층이면 그 층의 평면에서 위에서 본다: 3D에서는 앞의 벽이 바닥을 가린다
            const storey = floors.length === 1 && storeys.has(floors[0]!) ? floors[0]! : undefined;
            close();
            // 휴대폰에서 이슈로 보낸 뒤에는 이슈 탭이 모형을 덮고 있다
            if (app.stage) widen(app.stage);
            if (storey === undefined) app.show!([...new Set(lines.flatMap((x) => board!.near(x)))]);
            if (wires) app.route!({ ...(storey === undefined ? {} : { storey }), label, words: ['닿는 범위:', '범위 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: [0.15, 0.3, 0.6, 1], fit: false }, faces: board!.sheets(lines) });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(board.lines.filter((x) => x.bad).map(board.owner))].filter(Boolean);
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = reachIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift);
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        let desk = build();
        const fresh = (): HTMLElement => ((desk = build()).show(board), desk.el);
        desk.show(board);
        return withRules(desk.el, { kind: 'reach', set, toMetre: index.lengthUnit.toMetre, counted, fresh, solve });
      };
      return { ...first, panel };
    },
  });
}
