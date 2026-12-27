/**
 * 「떨어질 수 있는 가장자리(PDF·DXF·CSV·XLSX)」의 창(115차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으는 것은 falljobs.ts, 셈은 fallgauge.ts, 표와 그림은 fallsheet.ts, 넣은 값은 fallbook.ts.
 * 떨어지는 높이와 막는 높이를 넣어야 셈한다. 가장자리를 누르면 그 층의 평면에서 자리를 보고, 모두 모형에 칠해 보거나 이슈(BCF)나 현장 점검(116차 — fallsend.ts)으로 보낼 수 있다
 */
import type { ExpressId, ModelIndexData, Rgba } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import { lineAt } from './checkdlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { FALL_MOST, type FallSet, keepFalls, REACH, readFalls } from './fallbook';
import type { FallKind } from './fallgauge';
import type { FallsFound } from './falljobs';
import { FallBoard, type FallLine, middleOf } from './fallsheet';
import { fmtCount, fmtNum, readNumber } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { fileOf } from './plancut';
import { uiText } from './screen';
import { projectOf } from './seats';
import { Sheet } from './sheet';
import { paintFaces } from './thermdlg';

const MUTE = '해석 기능이 멈춰 바닥과 난간을 묻지 못했습니다. 떨어질 수 있는 가장자리를 찾을 수 없습니다.';
const ASK = '떨어지는 높이와 막는 높이를 넣으면 셈합니다. 앱은 규정의 값을 정하지 않습니다.';
const BARE = '바닥판이나 지붕이나 계단이 없어 가장자리를 찾을 수 없습니다.';
const SAFE = '넣은 높이보다 많이 떨어지는데 막히지 않은 가장자리를 찾지 못했습니다.';
const COLORS: Readonly<Record<FallKind, Rgba>> = { open: [0.85, 0.12, 0.1, 1], door: [0.62, 0.1, 0.5, 1], low: [0.95, 0.5, 0.1, 1], gap: [0.9, 0.75, 0.1, 1], window: [0.25, 0.5, 0.85, 1] };

/** 잰 뒤에 할 말들 */
export function fallText(board: FallBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  const { solved, site } = found;
  const blind = site.blind.reduce((s, b) => s + b.count, 0);
  return [
    ...(c.runs ? [`모두 ${board.long(c.long)}이고, 가장 많이 떨어지는 데는 ${c.deepest ? board.long(c.deepest) : '?'}입니다.`] : [SAFE]),
    ...(c.kinds.door ? [`문 밖에 바닥이 없는 문이 ${n(c.kinds.door)}곳 있습니다.`] : []),
    ...(c.blind ? [`${n(c.blind)}곳은 아래에 그려진 것이 없어 떨어지는 높이를 모릅니다. 땅의 높이를 넣으면 셈합니다.`] : []),
    ...(blind ? [`형상이 없는 난간이 ${n(blind)}개 있습니다. 어디를 막는지 몰라 막은 것으로 보지 않았습니다.`] : []),
    ...(solved && solved.outside > 0.01 ? [`들어가는 데를 찾지 못한 바닥과 난간 밖의 턱의 가장자리 ${board.long(solved.outside)}는 넣지 않았습니다.`] : []),
    ...(solved?.odd ? [`형상을 셈하지 못해 막혔는지 모르는 가장자리가 ${n(solved.odd)}곳 있습니다.`] : []),
    ...(site.mute.length ? [`해석 기능이 멈춰 묻지 못한 겹친 파일: ${site.mute.join(' · ')}`] : []),
  ];
}
type Falls = BoardMade & { board: FallBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭. more는 그래도 할 말들 */
export function fallsMade(found: FallsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Falls | { why: string; more?: string[] } {
  if (!found) return { why: MUTE };
  if (!found.site.world.tops.some((t) => t.walk)) return { why: BARE };
  if (!found.solved) return { why: ASK };
  const unit = index.lengthUnit;
  const board = new FallBoard(found, unit);
  if (!board.lines.length) return { why: SAFE, more: fallText(board).slice(1) };
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `막히지 않은 가장자리 ${fmtCount(board.counts.runs)}곳을 찾았습니다.`,
    notes: fallText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const fallBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Falls | { why: string }> => fallsMade(await counted.falls(stopped), index);

/** 바닥에 까는 띠의 폭(m) */
const STRIP = 0.15;
/** 가장자리에 세운 면들: 바닥에서 막아야 하는 높이까지 */
export function fallFaces(board: FallBoard): Parameters<typeof paintFaces>[0] {
  const { tops } = board.found.site.world;
  return board.lines.map(({ run }) => ({
    part: 'wall' as const, id: tops[run.top]!.id, color: COLORS[run.kind],
    P: run.lines.flatMap((l) => l.slice(1).flatMap((b, i) => {
      const a = l[i]!;
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      // 위에서 보는 층 평면에서도 보이게 가장자리의 안쪽(왼쪽)에 띠를 깐다
      const [ix, iy] = [((a[1] - b[1]) / long) * STRIP, ((b[0] - a[0]) / long) * STRIP];
      const [c, d] = [[b[0] + ix, b[1] + iy, b[2]], [a[0] + ix, a[1] + iy, a[2]]] as const;
      return [...a, ...b, b[0], b[1], b[2] + run.need, ...a, b[0], b[1], b[2] + run.need, a[0], a[1], a[2] + run.need, ...a, ...b, ...c, ...a, ...c, ...d];
    })),
  }));
}
/** 가장자리마다의 이슈: 제목은 무엇과 층, 설명은 길이와 높이와 방. 상자는 그 둘레(모형 좌표) */
export function fallIssues(board: FallBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return board.lines.map(({ run, floor }) => {
    const id = idOf(board, { run });
    const points = run.lines.flat();
    return {
      title: [uiText('떨어질 수 있는 가장자리'), board.kind(run), board.by(run), floor?.name ?? ''].filter(Boolean).join(' · '),
      description: [board.told(run), [board.base(run), board.room(run)].filter(Boolean).join(' · '), guids.get(id) ? `GlobalId ${guids.get(id)}` : ''].filter(Boolean).join('\n'),
      guid: guids.get(id) ?? '',
      box: [Math.min, Math.max].flatMap((far, s) => [0, 1, 2].map((k) => points.reduce((m, p) => far(m, p[k]!), s ? -Infinity : Infinity) + (s ? 0.5 : -0.5) + (shift[k] ?? 0))),
      image: null,
    };
  });
}
/** 이슈를 붙일 부재: 문이나 창이나 낮은 난간, 없으면 그 바닥(처음 연 파일의 것) */
function idOf({ found: { site } }: FallBoard, { run }: Pick<FallLine, 'run'>): ExpressId {
  return [run.by, run.base, site.world.tops[run.top]!.id].find((id) => id && !fileOf(id)) ?? 0;
}

interface Tools {
  solve(set: FallSet): void;
  paint?: (() => void) | undefined;
  show?: ((l: FallLine) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
  /** 현장 점검에 적는다(116차) */
  inspect?: (() => Promise<string[]>) | undefined;
}
/** 값을 넣는 칸들과 가장자리의 목록. 고칠 때마다 다시 셈한다 */
class FallDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  constructor(private readonly set: FallSet, private readonly unit: ModelIndexData['lengthUnit'], private readonly to: Tools) {
    const all = h('input', { type: 'checkbox' });
    all.checked = !!set.all;
    all.addEventListener('change', () => {
      if (all.checked) set.all = true;
      else delete set.all;
      this.keep();
    });
    const fixed = h('input', { type: 'checkbox' });
    fixed.checked = !!set.fixed;
    fixed.addEventListener('change', () => {
      if (fixed.checked) set.fixed = true;
      else delete set.fixed;
      this.keep();
    });
    const visit = h('button', { type: 'button', class: 'mini' }, '현장 점검으로 보내기');
    visit.addEventListener('click', () => {
      visit.disabled = true;
      void to.inspect!().catch(() => ['현장 점검으로 보내지 못했습니다.']).then((l) => {
        this.told.replaceChildren(...l.flatMap((s, i) => [...(i ? [' '] : []), h('span', {}, s)]));
        visit.disabled = false;
      });
    });
    const paint = h('button', { type: 'button', class: 'mini' }, '모형에 칠해 보기');
    paint.addEventListener('click', () => to.paint?.());
    const send = h('button', { type: 'button', class: 'mini' }, '이슈로 보내기');
    send.addEventListener('click', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '막히지 않은 가장자리'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 그 층의 평면에서 자리를 보입니다.')] : []), this.lines, h('div', { class: 'acts' }, ...(to.paint ? [paint] : []), ...(to.issue ? [send] : []), ...(to.inspect ? [visit] : [])),
      ...(to.paint ? [h('p', { class: 'hint' }, '빨강은 막은 것이 없는 데, 보라는 문 밖, 주황은 낮은 것, 노랑은 구멍이 큰 것, 파랑은 창입니다.')] : []));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '견줄 높이'), h('p', { class: 'hint' }, '규정의 높이는 나라와 쓰임마다 달라 앱이 적지 않습니다. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.'), h('div', { class: 'mold-list' },
        this.field('drop', '이보다 많이 떨어지는 데', k),
        this.field('high', '막는 것의 높이', k),
        this.field('stair', '계단과 경사로 옆의 높이', k, '막는 것의 높이와 같음'),
        this.field('ball', '지나가면 안 되는 공의 지름', k),
        this.field('reach', '이어진 것으로 볼 거리', k, fmtNum(Number((REACH / k).toFixed(3)))),
        this.field('ground', '땅의 높이(층의 높이와 같은 기준)', k)),
      h('div', {}, h('label', { class: 'inline' }, all, h('span', {}, '들어가는 데를 찾지 못한 바닥과 지붕까지 보기'))),
      h('div', {}, h('label', { class: 'inline' }, fixed, h('span', {}, '열리지 않는 창(고정창)은 막은 것으로 보기')))),
      this.told,
      this.list,
    );
    this.show(null);
  }
  /** 셈한 표를 보인다 */
  show(board: FallBoard | null): void {
    this.list.hidden = !board;
    this.lines.replaceChildren(...(board?.lines ?? []).map((l) => {
      const { no, run, floor } = l;
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show ? {} : { disabled: true }) }, data([no, floor?.name ?? '', board!.by(run) || board!.base(run)].filter(Boolean).join(' · ')), h('span', {}, board!.kind(run)), h('span', { class: 'sub', translate: 'no' }, board!.told(run)));
      el.addEventListener('click', () => this.to.show?.(l));
      return el;
    }));
  }
  private keep(): void {
    this.told.textContent = keepFalls(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve({ ...this.set });
  }
  /** 길이 칸. 비우면 넣지 않은 것이다. 땅의 높이는 0보다 작을 수 있다 */
  private field(key: Exclude<keyof FallSet, 'all' | 'fixed'>, label: string, k: number, blank = ''): HTMLElement {
    const { set, unit } = this;
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: blank, value: set[key] === undefined ? '' : String(Number((set[key]! / k).toFixed(4))) });
    el.addEventListener('change', () => {
      const none = !el.value.trim();
      const { v, note } = none ? { v: undefined, note: '' } : readNumber(el.value, unit.name);
      const m = v === undefined ? undefined : v * k;
      const most = key === 'ground' ? undefined : FALL_MOST[key];
      const bad = none ? '' : m === undefined ? (note ?? '수로 넣어 주세요') : most === undefined || (m > 0 && m <= most) ? '' : `0보다 크고 ${fmtNum(Number((most / k).toPrecision(4)))} ${unit.name} 안이어야 합니다`;
      this.told.textContent = uiText(bad || (note ?? ''));
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad || m === set[key]) return;
      if (m === undefined) delete set[key];
      else set[key] = m;
      this.keep();
    });
    // Enter는 창의 저장이 아니라 이 칸을 마치는 것이다
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), h('span', { class: 'limit' }, el, data(unit.name)));
  }
}

/** 창을 연다 */
export function saveFalls(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '떨어질 수 있는 가장자리',
    table: '떨어질 수 있는 가장자리',
    which: 'falls',
    tail: 'fall-edges',
    hint: '바닥과 지붕과 발코니와 바닥의 개구부와 계단의 옆에서, 넣은 높이보다 많이 떨어지는데 벽이나 난간이 없거나 낮거나 구멍이 큰 가장자리를 찾아 길이와 떨어지는 높이를 냅니다. 숨기거나 격리한 것과 상관없습니다. 안전한지와 규정에 맞는지는 말하지 않습니다.',
    early: '형상을 다 만든 뒤에 떨어질 수 있는 가장자리를 찾을 수 있습니다.',
    busy: '바닥의 가장자리와 막는 것을 모아 재는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '떨어질 수 있는 가장자리 CSV를 저장했습니다.', dxf: '떨어질 수 있는 가장자리 DXF를 저장했습니다.', pdf: '떨어질 수 있는 가장자리 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      let now = await counted.falls(stopped);
      if (!now) return { why: MUTE };
      const set = structuredClone(counted.fallSet ?? readFalls());
      const storeys = new Set(index.storeys.map((s) => s.id));
      let turn = 0;
      let board: FallBoard | null = null;
      // 가장자리가 없어도 값을 고쳐 볼 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: m.more ?? [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(fallsMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const desk: FallDesk = new FallDesk(set, index.lengthUnit, {
          solve: (next) => {
            const mine = ++turn;
            counted.fallSet = next;
            void counted.falls(() => stopped() || mine !== turn).then((found) => {
              if (!found || mine !== turn || stopped()) return;
              now = found;
              redo(made());
              desk.show(board);
            });
          },
          paint: app.show && app.route && (() => {
            const route = board && paintFaces(fallFaces(board), host, uiText(`막히지 않은 가장자리 ${fmtCount(board.counts.runs)}곳`), '가장자리의 색:');
            if (!route || stopped()) return;
            close();
            const { tops, bodies } = board!.found.site.world;
            app.show!([...new Set([...tops.flatMap((t) => t.owners.map((o) => o.id)), ...bodies.map((b) => b.el.id)])]);
            app.route!(route);
          }),
          show: app.route && (({ run, floor }) => {
            close();
            const own = Number(floor?.key);
            const [x, y, z] = middleOf(run);
            app.route!({ label: [floor?.name ?? '', board!.kind(run), board!.told(run)].filter(Boolean).join(' · '), words: ['떨어질 수 있는 가장자리:', '자리 지우기'], ...(storeys.has(own) ? { storey: own } : {}), line: lineAt([...run.lines, [[x - 0.25, y - 0.25, z], [x + 0.25, y + 0.25, z]], [[x - 0.25, y + 0.25, z], [x + 0.25, y - 0.25, z]]], z) });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(board.lines.map((l) => idOf(board!, l)))].filter(Boolean);
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const n = await app.issues!(fallIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift), '');
            return n ? `가장자리 ${fmtCount(n)}곳을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
          inspect: async () => {
            if (!board) return [];
            const [{ sendFalls }, { inspectSite }, { Inspection }] = await Promise.all([import('./fallsend'), import('./inspectjobs'), import('./inspectwork')]);
            const site = await inspectSite(host, stopped, counted);
            if (!site) throw new Error('inspect');
            const own = await Inspection.open(host, site, await projectOf(host.index, (ids) => host.client.query<string[]>({ q: 'guids', ids })), app.name);
            const { put, same, lost, past, saved } = await sendFalls(board, own);
            return [
              put ? `가장자리 ${fmtCount(put)}곳을 현장 점검에 적었습니다. 「현장 점검」에서 부재의 구획으로 보입니다.` : same ? '모두 이미 현장 점검에 적혀 있습니다.' : '현장 점검에 적을 자리가 없습니다.',
              ...(put && same ? [`${fmtCount(same)}곳은 이미 적혀 있습니다.`] : []),
              ...(lost ? [`${fmtCount(lost)}곳은 겹친 파일의 것이거나 붙일 부재가 없어 적지 못했습니다.`] : []),
              ...(past ? [`앞에 보낸 ${fmtCount(past)}곳은 이제 막히지 않은 가장자리가 아닙니다. 적은 것은 그대로 두었습니다.`] : []),
              ...(saved ? [] : ['이 기기에 저장하지 못했습니다. 「현장 점검」에서 표시를 파일로 저장하세요.']),
            ];
          },
        });
        desk.show(board);
        return desk.el;
      };
      return { ...first, panel };
    },
  });
}
