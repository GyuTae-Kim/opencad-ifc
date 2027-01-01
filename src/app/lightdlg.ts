/**
 * 「방마다 창의 넓이(PDF·DXF·CSV·XLSX)」의 창(125차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 lightjobs.ts, 표와 그림은 lightsheet.ts, 넣은 값은 lightbook.ts.
 * 바라는 몫과 여는 법마다의 몫을 이 창에서 넣는다. 줄을 누르면 모형에서 그 방과 센 창을 보고, 모자란 방을 이슈(BCF)로 보낼 수 있다. 값이 바뀌어도 방을 다시 재지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount } from './format';
import { placeBoard } from './joinerydlg';
import { DOORS, givenIn, givenText, joinedIn, joinedText, keepLights, type LightLack, type LightSet, readLights, SHARE_NAMES, SHARES, type ShareOf, shareSaid, shareText, wantsIn, wantsText } from './lightbook';
import type { LightsFound } from './lightjobs';
import { LightBoard, type LightRowOf } from './lightsheet';
import { LOSS_PEN } from './losssheet';
import { widen } from './planbar';
import { uiText } from './screen';
import { Sheet } from './sheet';

const MUTE = '해석 기능이 멈춰 방과 창을 묻지 못했습니다. 창의 넓이를 셈할 수 없습니다.';
const NONE = '방(IfcSpace)이 없어 창의 넓이를 방마다 나눌 수 없습니다.';
const NOWHERE = '바라는 몫의 줄에 걸리는 방이 없습니다. 방의 이름이나 번호에 든 말로 넣어 주세요.';
const LACKS: Readonly<Record<LightLack, string>> = { cells: '이름 | 몫 | 몫 꼴로 넣어 주세요', value: '몫은 10이나 1/10 꼴로 넣어 주세요. 여는 몫과 유리의 몫은 100을 넘을 수 없습니다', twice: '같은 것이 앞에 있습니다', pair: '거실 + 주방 꼴로 두 방을 넣어 주세요' };

/** 셈한 뒤에 할 말들 */
export function lightText(board: LightBoard): string[] {
  const { counts: { kinds: k, idle }, found } = board;
  const n = fmtCount;
  const blank = new Set(board.rows.flatMap((r) => [...r.light.lacks, ...r.open.lacks]).flatMap((l) => (l.way ? [l.way] : [])));
  const bare = board.rows.some((r) => r.open.lacks.some((l) => l.why === 'way'));
  return [
    ...(k.short ? [`창이 모자란 방이 ${n(k.short)}개 있습니다.`] : []),
    ...(k.unsure ? [`모자란지 알 수 없는 방이 ${n(k.unsure)}개 있습니다.`] : []),
    ...(found.set.rows?.length ? [] : ['바라는 몫을 넣지 않아 넓이와 몫만 냈습니다.']),
    ...(blank.size ? [`${uiText('몫을 넣지 않아 열리거나 유리인 넓이를 모르는 것:')} ${SHARES.filter((s) => blank.has(s)).map((s) => uiText(SHARE_NAMES[s])).join(', ')}`] : []),
    ...(bare ? ['여는 법이 파일에 적히지 않은 창이나 문이 있습니다. 「따로 적는 창」에 창호표의 번호나 타입의 이름과 열리는 몫을 넣으면 셈합니다.'] : []),
    ...(idle ? [`바라는 몫의 줄에 걸리지 않아 보지 않은 방이 ${n(idle)}개 있습니다.`] : []),
    ...board.lost(),
    ...(found.site.mute.length ? [`${uiText('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${found.site.mute.join(' · ')}`] : []),
  ];
}
type Lights = BoardMade & { board: LightBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function lightsMade(found: LightsFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Lights | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.rooms.length) return { why: NONE };
  if (!found.groups.length) return { why: NOWHERE };
  const unit = index.lengthUnit;
  const board = new LightBoard(found, unit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(unit.toMetre);
  return {
    board, pen: LOSS_PEN, count: `방 ${fmtCount(board.counts.rooms)}줄과 창 ${fmtCount(board.counts.panes)}개를 셈했습니다.`,
    notes: lightText(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [48, 192, 96] : [50, 200, 100]),
  };
}
/** 도면 묶음에 넣을 표 */
export const lightBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Lights | { why: string }> => lightsMade(await counted.lights(stopped), index);

/** 살펴볼 방: 모자라거나 알 수 없는 것 */
const shownIn = (board: LightBoard): LightRowOf[] => (['short', 'unsure'] as const).flatMap((s) => board.rows.filter((r) => r.state === s));
const titleOf = (r: LightRowOf): string => [r.floors.map((f) => f?.name ?? '').join(', '), r.title].filter(Boolean).join(' · ');
/** 모자란 방마다의 이슈. 붙일 부재는 처음 연 파일의 것이다 */
export function lightIssues(board: LightBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return board.rows.filter((r) => r.state === 'short').flatMap((r) => {
    const guid = guids.get(board.owner(r)) ?? '';
    const box = board.bounds(r);
    return box ? [{ title: [uiText('창의 넓이'), board.state(r.state), titleOf(r)].join(' · '), description: [board.told(r), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid, box: box.map((v, i) => v + (i < 3 ? -0.2 : 0.2) + (shift[i % 3] ?? 0)), image: null }] : [];
  });
}

interface Tools {
  solve(set: LightSet): void;
  show?: ((rows: readonly LightRowOf[]) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
}
/** 값을 넣는 칸들과, 살펴볼 방의 목록 */
class LightDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  private board: LightBoard | null = null;
  constructor(private readonly set: LightSet, unit: ModelIndexData['lengthUnit'], private readonly to: Tools) {
    const [name, k] = Sheet.feet(unit.toMetre) ? (['in', 0.0254] as const) : (['mm', 1e-3] as const);
    const u = uiText;
    const basis = h('select', {}, h('option', { value: '' }, '개구부'), h('option', { value: 'frame' }, '창틀의 바깥'), h('option', { value: 'glass' }, '유리만'));
    basis.value = set.basis ?? '';
    basis.addEventListener('change', () => (basis.value ? (set.basis = basis.value as 'frame' | 'glass') : delete set.basis, this.keep()));
    const doors = h('input', { type: 'checkbox' });
    doors.checked = !!set.doors;
    doors.addEventListener('change', () => (doors.checked ? (set.doors = true) : delete set.doors, this.keep()));
    const share = (key: ShareOf): HTMLElement => this.text(`${u(SHARE_NAMES[key])} (%)`, shareText(set.shares?.[key]), (v) => {
      const got = v ? shareSaid(v) : undefined;
      if (v && !(got !== undefined && got <= 1)) return u('몫은 0에서 100까지의 수로 넣거나 비워 주세요.');
      const { [key]: _, ...rest } = set.shares ?? {};
      const next = got === undefined ? rest : { ...rest, [key]: got };
      if (Object.keys(next).length) set.shares = next;
      else delete set.shares;
      return undefined;
    });
    const real = (label: string, key: 'roof' | 'low', by: number, most: number, bare: number | undefined, why: string): HTMLElement => this.text(label, set[key] === undefined ? '' : String(Number((set[key] / by).toFixed(3))), (v) => {
      const got = v ? (/^\d{1,6}([.,]\d{1,6})?$/.test(v) ? Number(v.replace(',', '.')) * by : NaN) : undefined;
      if (got !== undefined && !(got >= 0 && got <= most)) return u(why);
      if (got === undefined || got === bare) delete set[key];
      else set[key] = got;
      return undefined;
    });
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    const send = button('이슈로 보내기', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '모자라거나 알 수 없는 방'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 그 층의 평면에서 그 방과 센 창을 보입니다. 모자란 방은 빨강, 알 수 없는 방은 노랑입니다.')] : []), this.lines,
      h('div', { class: 'acts' }, ...(to.show ? [button('모든 방을 모형에서 보기', () => this.board && to.show!(this.board.rows))] : []), ...(to.issue ? [send] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '방마다 바라는 몫'),
        h('p', { class: 'hint', id: 'light-wants' }, '한 줄에 「어느 방 | 빛 드는 창 ÷ 바닥 | 열리는 창 ÷ 바닥」을 넣으세요. 몫은 %(10)나 분수(1/10)이고 비울 수 있습니다. 어느 방은 이름이나 번호에 든 말이고 쉼표로 여럿, *는 모든 방입니다. 앞의 줄부터 맞춰 봅니다.'),
        this.area('바라는 몫', wantsText(set.rows), `${u('거실')}, ${u('침실')} | 1/10 | 1/20`, 'light-wants', wantsIn, (got) => (got.length ? (set.rows = got) : delete set.rows))),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '열린 것으로 셀 몫'),
        h('p', { class: 'hint' }, '여는 법마다 그 창짝의 넓이에서 몇 %를 열린 것으로 셀지 넣으세요. 비운 것은 모르는 것으로 둡니다. 붙박이는 늘 0입니다. 미닫이는 100을 넣어도 곁의 짝에 겹쳐 빌 수 있는 만큼까지만 셉니다.'),
        ...SHARES.filter((s) => s !== 'wall' && !(DOORS as readonly string[]).includes(s)).map(share),
        h('p', { class: 'hint', id: 'light-given' }, '여는 법이 파일에 없거나 덜 열리는 창은 한 줄에 「창 | 열리는 몫 | 유리의 몫」으로 따로 넣으세요. 창은 창호표의 번호나 태그나 타입의 이름에 든 말이고, 몫은 온 창에 견준 %입니다. 파일에 적힌 것보다 먼저 씁니다.'),
        this.area('따로 적는 창', givenText(set.given), 'W3 | 45 | 70', 'light-given', givenIn, (got) => (got.length ? (set.given = got) : delete set.given))),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '무엇을 셀지'),
        h('label', { class: 'field' }, h('span', {}, '잴 넓이'), basis), h('p', { class: 'hint' }, '열리는 넓이는 유리만 고르더라도 창틀의 바깥에서 셉니다.'),
        h('label', { class: 'inline' }, doors, h('span', {}, '밖으로 난 문의 유리와 열리는 넓이도 세기')), ...DOORS.map(share), h('p', { class: 'hint' }, '문을 여는 법은 파일에 적힌 것(OperationType)입니다. 적히지 않은 문은 「따로 적는 창」에 번호나 타입의 이름으로 넣으세요.'), share('wall'),
        real('천창에 곱할 몫', 'roof', 1, 10, 1, '곱할 몫은 0에서 10까지의 수로 넣거나 비워 주세요.'), real(u(`바닥에서 이 높이까지의 유리는 빼기 (${name})`), 'low', k, 10, 0, '높이는 0보다 크고 10 m보다 작은 수로 넣거나 비워 주세요.'),
        this.text('밖으로 볼 방(발코니)의 이름에 든 말', set.through ?? '', (v) => void (v ? (set.through = v) : delete set.through)),
        h('p', { class: 'hint', id: 'light-joined' }, '미닫이로 트인 두 방을 하나로 보려면 한 줄에 「거실 + 주방」을 넣으세요. 문이나 트인 데로 정말 이어진 방만 묶고, 바닥과 창을 더합니다. 바라는 몫은 큰 쪽을 씁니다.'),
        this.area('이어진 것으로 볼 방', joinedText(set.joined), `${u('거실')} + ${u('주방')}`, 'light-joined', joinedIn, (got) => (got.length ? (set.joined = got) : delete set.joined))),
      this.told,
      this.list,
    );
    this.show(null);
  }
  private keep(): void {
    this.told.textContent = keepLights(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  /** 줄로 넣는 표 하나 */
  private area<T>(label: string, value: string, blank: string, by: string, read: (text: string) => T[] | { line: number; why: LightLack }, put: (got: T[]) => unknown): HTMLElement {
    const el = h('textarea', { rows: 3, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', placeholder: blank, 'aria-describedby': by });
    el.value = value;
    let was = value;
    el.addEventListener('change', () => {
      if (el.value === was) return;
      const got = read(el.value);
      const bad = !Array.isArray(got);
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return void this.told.replaceChildren(data(`${uiText('읽지 못한 줄')} ${fmtCount(got.line)}: ${uiText(LACKS[got.why])}`));
      was = el.value;
      put(got);
      this.keep();
    });
    return h('label', { class: 'field tall' }, h('span', {}, label), el);
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(label: string, value: string, put: (v: string) => string | undefined | void): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', value });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.trim();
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
    return h('label', { class: 'field' }, h('span', {}, label), el);
  }
  /** 셈한 표를 보인다 */
  show(board: LightBoard | null): void {
    this.board = board;
    this.list.hidden = !board;
    const rows = board ? shownIn(board) : [];
    this.lines.replaceChildren(...(rows.length ? rows.map((r) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show && board!.bounds(r) ? {} : { disabled: true }) }, data(titleOf(r)), h('span', {}, board!.state(r.state)), h('span', { class: 'sub', translate: 'no' }, board!.told(r)));
      el.addEventListener('click', () => this.to.show?.([r]));
      return el;
    }) : [h('p', { class: 'hint' }, '살펴볼 방이 없습니다.')]));
  }
}

/** 창을 연다 */
export function saveLights(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '방마다 창의 넓이와 열리는 넓이',
    table: '방마다 창의 넓이',
    which: 'lights',
    tail: 'window-area',
    hint: '방마다 밖으로 난 창이 바닥의 몇 %인지와 그 가운데 정말 열리는 넓이를 셈합니다. 바라는 몫과 여는 법마다의 몫은 넣은 것이고, 옆방으로 난 창과 붙박이창은 세지 않습니다. 어느 나라의 기준에 맞는지는 말하지 않습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 창의 넓이를 셈할 수 있습니다.',
    busy: '방과 창과 그 너머를 보는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '방마다 창의 넓이 CSV를 저장했습니다.', dxf: '방마다 창의 넓이 DXF를 저장했습니다.', pdf: '방마다 창의 넓이 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.glazed(stopped);
      if (!site) return { why: MUTE };
      if (!site.rooms.length) return { why: NONE };
      const set = structuredClone(counted.lightSet ?? readLights());
      let now = await counted.lights(stopped);
      const storeys = new Set(index.storeys.map((s) => s.id));
      let turn = 0;
      let board: LightBoard | null = null;
      // 걸리는 방이 없어도 줄을 고칠 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(lightsMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const desk: LightDesk = new LightDesk(set, index.lengthUnit, {
          solve: (next) => {
            counted.lightSet = next;
            const mine = ++turn;
            void counted.lights(() => stopped() || mine !== turn).then((found) => {
              if (!found || mine !== turn || stopped()) return;
              now = found;
              redo(made());
              desk.show(board);
            });
          },
          show: app.show && app.route && ((rows) => {
            const wires = board!.wires(rows);
            const [r] = rows;
            const label = rows.length === 1 ? [titleOf(r!), board!.state(r!.state), board!.told(r!)].filter(Boolean).join(' · ') : uiText(`방 ${fmtCount(rows.length)}개`);
            const floors = [...new Set(rows.flatMap((x) => x.floors.map((f) => Number(f?.key))))];
            // 처음 연 파일의 한 층이면 그 층의 평면에서 위에서 본다: 3D에서는 앞의 벽이 바닥을 가린다
            const storey = floors.length === 1 && storeys.has(floors[0]!) ? floors[0]! : undefined;
            const ids = [...new Set(rows.flatMap((x) => board!.near(x)))];
            const faces = board!.sheets(rows);
            close();
            // 휴대폰에서 이슈로 보낸 뒤에는 이슈 탭이 모형을 덮고 있다
            if (app.stage) widen(app.stage);
            if (storey === undefined) app.show!(ids);
            if (wires) app.route!({ ...(storey === undefined ? {} : { storey }), label, words: ['창의 넓이:', '자리 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: [0.15, 0.3, 0.6, 1], fit: false }, faces });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(board.rows.filter((r) => r.state === 'short').map(board.owner))].filter(Boolean);
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = lightIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift);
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
