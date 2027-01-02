/**
 * 「콘크리트를 치는 구획(PDF·DXF·CSV·XLSX)」의 창(130차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 나누는 것은 pourjobs.ts, 표와 그림은 poursheet.ts, 넣은 값은 pourbook.ts, 선을 긋는 평면은 pourpad.ts, 모형에서 차례로 보는 막대는 pourbar.ts.
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount } from './format';
import { placeBoard } from './joinerydlg';
import { LOSS_PEN } from './losssheet';
import { widen } from './planbar';
import { dayRows, dayText, groupRows, groupText, keepPours, kitRows, kitText, liftRows, liftText, lineRows, lineText, type Misread, type PourBad, type PourSet, type PourUnit, pourUnit, readPours, type REALS, turnRows, turnText } from './pourbook';
import { pourBar } from './pourbar';
import { formSum } from './pourforms';
import type { Pour, PourSite, PoursFound } from './pourjobs';
import { PourPad } from './pourpad';
import { PourBoard } from './poursheet';
import { num } from './reachbook';
import { uiText } from './screen';
import { Sheet } from './sheet';

const MUTE = '해석 기능이 멈춰 부재를 묻지 못했습니다. 구획을 나눌 수 없습니다.';
const NONE = '거푸집을 대는 콘크리트 부재가 없습니다. 거푸집 넓이표에서 콘크리트로 볼 재료를 골라 주세요.';
const EMPTY = '함께 칠 것을 넣지 않아 나누지 않았습니다. 묶음마다 층과 부재를 넣어 주세요.';
const MISS = '넣은 묶음에 맞는 콘크리트 부재가 없습니다. 층의 이름과 부재의 말을 확인해 주세요.';
const BAD_WORDS: Readonly<Record<PourBad, string>> = { cells: '칸의 수가 맞지 않습니다', name: '묶음이나 구획의 이름을 넣어 주세요', number: '수를 확인해 주세요', twice: '같은 것이 앞에 있습니다', day: '날짜는 2027-01-08 꼴로 넣어 주세요' };

/** 셈한 뒤에 할 말들 */
export function pourTell(board: PourBoard): string[] {
  const { found, sums, unit } = board;
  const n = fmtCount;
  const loose = found.slips.filter((s) => s.why === 'loose');
  return [
    ...(sums.over ? [`한 번에 칠 수 있는 양을 넘는 구획이 ${n(sums.over)}개 있습니다.`] : []),
    ...(loose.length ? [`부재를 다 가르지 못한 선이 ${n(loose.length)}개 있습니다. 그 선은 구획을 나누지 않습니다.`] : []),
    ...(found.slips.length - loose.length ? [`부재를 지나지 않은 선이 ${n(found.slips.length - loose.length)}개 있습니다.`] : []),
    ...(found.lostAxes.length ? [`${uiText('파일에 없는 축:')} ${found.lostAxes.join(', ')}`] : []),
    ...(found.groups.some((g) => g.broken) ? ['둘레를 내지 못해 나누지 못한 묶음이 있습니다.'] : []),
    ...(found.free.length ? [`어느 묶음에도 들지 않은 콘크리트가 ${n(found.free.length)}개, ${board.cube(sums.free)} ${unit.cube} 있습니다.`] : []),
    ...(found.site.blind.length ? [`형상을 재지 못해 넣지 못한 콘크리트 부재가 ${n(found.site.blind.length)}개 있습니다.`] : []),
    ...(sums.form > 1e-4 ? [`구획마다의 거푸집을 모두 더하면 ${board.area(sums.form)} ${unit.long}²입니다.`] : []),
    ...found.kits.map((k) => `돌려 쓰는 한 벌(${k.name})은 ${board.area(formSum(k.need))} ${unit.long}²이고 ${fmtCount(k.pours.length)}번 씁니다.`),
    ...found.kits.flatMap((k) => (k.early.length ? [`${uiText('앞의 구획보다 늦게 치지 않아 거푸집을 옮겨 쓸 수 없는 구획:')} ${k.early.map((i) => found.pours[i]!.name).join(', ')}`] : [])),
    ...(found.seams.length ? [`이음은 ${n(found.seams.length)}곳이고 막음판은 ${board.area(sums.stops)} ${unit.long}²입니다.`] : []),
    ...(found.idle.length ? [`${uiText('맞는 것이 없는 줄:')} ${found.idle.join(' / ')}`] : []),
    ...(found.site.mute.length ? [`${uiText('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${found.site.mute.join(' · ')}`] : []),
  ];
}
type Pours = BoardMade & { board: PourBoard };
/** 셈한 것에서 표를. 만들 것이 없으면 그 까닭 */
export function poursMade(found: PoursFound | null, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>): Pours | { why: string } {
  if (!found) return { why: MUTE };
  if (!found.site.parts.length) return { why: NONE };
  if (!found.set.groups?.length) return { why: EMPTY };
  if (!found.pours.length) return { why: MISS };
  const board = new PourBoard(found, index.lengthUnit);
  board.shift = [index.shift[0]!, index.shift[1]!, index.shift[2] ?? 0];
  const feet = Sheet.feet(index.lengthUnit.toMetre);
  const { sums, unit } = board;
  return {
    board, pen: LOSS_PEN, count: `구획 ${fmtCount(found.pours.length)}개에 칠 콘크리트는 ${board.cube(sums.volume)} ${unit.cube}입니다.${sums.trucks === undefined ? '' : ` ${uiText(`차는 모두 ${fmtCount(sums.trucks)}대입니다.`)}`}`,
    notes: pourTell(board), place: (type, ask) => placeBoard(board, type, ask, feet, feet ? [96, 384, 192] : [100, 500, 200]),
  };
}
/** 도면 묶음에 넣을 표 */
export const pourBound = async (counted: Counted, index: Pick<ModelIndexData, 'lengthUnit' | 'shift'>, stopped: () => boolean): Promise<Pours | { why: string }> => poursMade(await counted.pours(stopped), index);

/** 한 번에 칠 양을 넘은 구획과, 다 가르지 못한 선마다의 이슈 */
export function pourIssues(board: PourBoard, guids: ReadonlyMap<ExpressId, string>): NewIssue[] {
  const { shift, found } = board;
  const box = (p: Pour): number[] => {
    const l = p.cell.parts.flat(2);
    const [xs, ys] = [0, 1].map((k) => l.filter((_, i) => i % 2 === k));
    const least = (v: number[]): number => v.reduce((a, b) => Math.min(a, b));
    const most = (v: number[]): number => v.reduce((a, b) => Math.max(a, b));
    return [least(xs!), least(ys!), p.low, most(xs!), most(ys!), p.high].map((v, k) => v + shift[k % 3]!);
  };
  return [
    ...board.pours.filter((p) => p.over !== undefined).map((p): NewIssue => {
      const guid = guids.get(board.owner(p)) ?? '';
      return { title: [uiText('콘크리트 구획'), uiText('한 번에 칠 양을 넘음'), p.name].join(' · '), description: [board.told(p), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid, box: box(p), image: null };
    }),
    ...found.slips.filter((s) => s.why === 'loose').map((s): NewIssue => {
      const near = found.pours.find((p) => p.group === s.group)!;
      const [x, y] = s.at!;
      return { title: [uiText('콘크리트 구획'), uiText('다 가르지 못한 선'), found.groups[s.group]!.name].join(' · '), description: board.slip(s), guid: '', box: [x - 1, y - 1, near.low, x + 1, y + 1, near.high].map((v, k) => v + shift[k % 3]!), image: null };
    }),
  ];
}
/** 층마다 바닥과 벽 · 기둥으로 묶은 줄들: 사용자가 단추를 눌렀을 때만 */
export function floorRows(site: PourSite): NonNullable<PourSet['groups']> {
  const u = uiText;
  const has = (key: string | undefined, kinds: readonly string[]): boolean => site.parts.some((p) => p.floor?.key === key && kinds.includes(p.kind));
  return [
    ...(site.parts.some((p) => p.kind === 'footing') ? [{ name: u('기초'), floor: '*', what: u('기초') }] : []),
    ...site.floors.flatMap((f) => [
      ...(has(f.key, ['slab', 'roof', 'beam']) ? [{ name: `${f.name} ${u('바닥')}`, floor: f.name, what: [u('바닥판'), u('지붕판'), u('보')].join(', ') }] : []),
      ...(has(f.key, ['wall', 'column', 'stair']) ? [{ name: `${f.name} ${u('벽과 기둥')}`, floor: f.name, what: [u('벽'), u('기둥'), u('계단')].join(', ') }] : []),
    ]),
  ];
}

interface Tools {
  solve(set: PourSet): void;
  show?: ((p: Pour) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
  fill(): NonNullable<PourSet['groups']>;
  shift: readonly [number, number];
}
/** 값을 넣는 칸들과 구획의 목록 */
class PourDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly list: HTMLElement;
  private readonly pad: PourPad;
  private board: PourBoard | null = null;
  constructor(private readonly set: PourSet, unit: PourUnit, private readonly to: Tools) {
    const u = uiText;
    const { long: m, cube: q } = unit;
    const feet = unit.m !== 1;
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = h('button', { type: 'button', class: 'mini' }, label);
      b.addEventListener('click', run);
      return b;
    };
    const area = <T>(label: string, rows: number, value: string, hint: string, by: string, read: (text: string) => T[] | Misread, put: (got: T[]) => void): { el: HTMLElement; box: HTMLTextAreaElement } => {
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
    const real = (label: string, key: (typeof REALS)[number], k: number, most: number): HTMLElement => this.text(label, set[key] === undefined ? '' : String(Number((set[key]! / k).toFixed(4))), (v) => {
      const got = v ? num(v) * k : undefined;
      if (got !== undefined && !(got > 0 && got <= most)) return u('0보다 큰 수로 넣거나 비워 주세요.');
      if (got === undefined) delete set[key];
      else set[key] = got;
      return undefined;
    });
    const [low, upper] = [u('바닥'), u('벽과 기둥')];
    const groups = area(u('함께 칠 것'), 3, groupText(set.groups), `2F ${low} | 2F | ${u('바닥판')}, ${u('보')}\n1F ${upper} | 1F | ${u('벽')}, ${u('기둥')}`, 'pour-groups', groupRows, (l) => void (l.length ? (set.groups = l) : delete set.groups));
    const axis = u('축');
    const lines = area(`${u('나누는 선')} (${m})`, 3, lineText(set.lines, unit, axis), feet ? `* | ${axis} | C | 5\n2F ${low} | 60 | -3 | 60 | 80` : `* | ${axis} | C | 1.5\n2F ${low} | 18 | -1 | 18 | 24`, 'pour-lines', (s) => lineRows(s, unit), (l) => void (l.length ? (set.lines = l) : delete set.lines));
    const turns = area(u('치는 차례'), 2, turnText(set.turns), `2F ${low} | 1, 3, 2`, 'pour-turns', turnRows, (l) => void (l.length ? (set.turns = l) : delete set.turns));
    const lifts = area(`${u('한 번에 칠 높이')} (${m})`, 2, liftText(set.lifts, unit), feet ? `1F ${upper} | 10` : `1F ${upper} | 3`, 'pour-lifts', (s) => liftRows(s, unit), (l) => void (l.length ? (set.lifts = l) : delete set.lifts));
    const days = area(u('치는 날'), 2, dayText(set.days), `2F ${low}-1 | 2027-01-08`, 'pour-days', dayRows, (l) => void (l.length ? (set.days = l) : delete set.days));
    const kits = area(u('돌려 쓰는 거푸집'), 2, kitText(set.kits), `${u('바닥 거푸집')} | 2F ${low}-1, 2F ${low}-2, 3F ${low}-1`, 'pour-kits', kitRows, (l) => void (l.length ? (set.kits = l) : delete set.kits));
    /** 줄을 더하고 읽힌다 */
    const more = (box: HTMLTextAreaElement, rows: string): void => {
      box.value = [box.value.trimEnd(), rows].filter(Boolean).join('\n');
      box.dispatchEvent(new Event('change'));
    };
    this.pad = new PourPad(unit, to.shift, (group, points) => more(lines.box, lineText([{ group, points }], unit, axis)));
    const send = button('이슈로 보내기', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '구획'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 모형에서 그 구획을 보입니다. 밑의 막대로 치는 차례대로 켜 봅니다.')] : []), this.lines,
      h('div', { class: 'acts' }, ...(to.show ? [button('처음부터 차례로 켜 보기', () => this.board && to.show!(this.board.pours[0]!))] : []), ...(to.issue ? [send] : [])));
    this.el.append(
      h('details', { class: 'groups', open: '' }, h('summary', {}, '함께 칠 것'),
        h('p', { class: 'hint', id: 'pour-groups' }, '한 줄에 「묶음의 이름 | 층 | 무엇」을 넣으세요. 무엇은 바닥판 · 지붕판 · 보 · 기둥 · 벽 · 기초 · 계단 · 말뚝이거나 부재의 이름 · 번호 · 재료에 든 말이고, 층이나 무엇을 비우면 모두입니다. 이름이 같은 줄은 한 묶음이고, 부재는 앞의 줄에 먼저 듭니다. 벽과 기둥을 먼저 치면 묶음을 따로 두세요. 콘크리트로 볼 재료는 거푸집 넓이표에서 고른 것입니다.'),
        groups.el, h('div', { class: 'acts' }, button('층마다 바닥과 벽 · 기둥으로 채우기', () => {
          const rows = to.fill().filter((r) => !set.groups?.some((x) => x.name === r.name));
          rows.length ? more(groups.box, groupText(rows)) : (this.told.textContent = u('더할 줄이 없습니다.'));
        }))),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '나누는 선'),
        h('p', { class: 'hint', id: 'pour-lines' }, `한 줄에 「묶음 | X | Y | X | Y …」(파일의 좌표, ${m})나 「묶음 | 축 | 축의 이름 | 옮길 거리」를 넣거나, 아래 평면을 눌러 그으세요. 묶음이 *면 모든 묶음을 나눕니다. 이음을 어디에 둘지는 앱이 정하지 않고, 기둥과 보의 면까지의 거리만 잽니다.`),
        lines.el, this.pad.el),
      h('details', { class: 'groups', ...(set.lifts ? { open: '' } : {}) }, h('summary', {}, '높이로 나눠 치기'),
        h('p', { class: 'hint', id: 'pour-lifts' }, '「묶음 | 높이, 높이 …」를 밑에서부터 넣으세요. 마지막 높이를 꼭대기까지 되풀이합니다. 그 묶음의 가장 낮은 데부터 수평으로 끊고, 단마다의 콘크리트와 차와 거푸집과 이어 치는 면의 넓이를 냅니다. 벽만 나누려면 벽을 따로 묶으세요. 비우면 한 번에 다 치는 것으로 봅니다. 거푸집을 미는 힘은 보지 않습니다.'), lifts.el),
      h('details', { class: 'groups', ...(set.turns || set.days ? { open: '' } : {}) }, h('summary', {}, '치는 차례와 날'),
        h('p', { class: 'hint', id: 'pour-turns' }, '「묶음 | 구획의 번호들」입니다. 비우면 번호의 차례로 칩니다. 막음판은 먼저 치는 구획에 댑니다.'), turns.el,
        h('p', { class: 'hint', id: 'pour-days' }, '「구획의 이름 | 날짜」입니다. 날짜마다의 양과 차의 수를 함께 적고, 공정표에도 적습니다.'), days.el),
      h('details', { class: 'groups', ...(set.kits ? { open: '' } : {}) }, h('summary', {}, '돌려 쓰는 거푸집'),
        h('p', { class: 'hint', id: 'pour-kits' }, '「벌의 이름 | 구획, 구획 …」을 쓰는 차례로 넣으세요. 한 벌에 드는 넓이는 그 구획들 가운데 면마다 가장 많이 드는 것입니다. 비우면 돌려 쓰지 않는 것으로 보고, 앱이 짐작하지 않습니다.'), kits.el),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '한 번에 칠 양과 차'),
        h('p', { class: 'hint' }, '넣은 것만 셈합니다. 한 번에 칠 수 있는 양은 양으로 넣거나, 시간당 양과 시간으로 넣으세요. 둘 다 넣으면 작은 쪽입니다.'),
        real(`${u('한 번에 칠 수 있는 양')} (${q})`, 'most', unit.m3, 1e5), real(`${u('시간당 칠 수 있는 양')} (${q}/h)`, 'rate', unit.m3, 1e5), real(`${u('한 번에 치는 시간')} (h)`, 'hours', 1, 1000), real(`${u('차 한 대의 양')} (${q})`, 'truck', unit.m3, 1e5), real(`${u('버리는 몫')} (%)`, 'waste', 0.01, 1)),
      this.told,
      this.list,
    );
    this.show(null, null);
  }
  private keep(): void {
    this.told.textContent = keepPours(this.set) ? '' : uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    this.to.solve(structuredClone(this.set));
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  private text(label: string, value: string, put: (v: string) => string | undefined): HTMLElement {
    const el = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value });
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
    return h('label', { class: 'field tall' }, h('span', { translate: 'no' }, label), el);
  }
  /** 셈한 표를 보인다. found는 표를 만들지 못했어도 평면을 그릴 것 */
  show(board: PourBoard | null, found: PoursFound | null): void {
    this.board = board;
    this.list.hidden = !board;
    this.pad.show((found?.groups ?? []).map((g, i) => ({ name: g.name, outline: g.outline, posts: found!.shades(i, 'column'), cells: found!.pours.filter((p) => p.group === i).map((p) => ({ name: String(p.no), cell: p.cell })), seams: found!.seams.filter((s) => s.group === i).flatMap((s) => s.bits) })));
    this.lines.replaceChildren(...(board?.pours ?? []).map((p) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.show ? {} : { disabled: true }) }, data(p.name), h('span', {}, p.over === undefined ? `${fmtCount(p.turn)}번째로 침` : '한 번에 칠 양을 넘음'), h('span', { class: 'sub', translate: 'no' }, board!.told(p)));
      el.addEventListener('click', () => this.to.show?.(p));
      return el;
    }));
  }
}

/** 창을 연다 */
export function savePours(app: BoardApp): void {
  const { index } = app;
  boardDialog(app, {
    title: '콘크리트를 치는 구획',
    table: '콘크리트를 치는 구획',
    which: 'pours',
    tail: 'pours',
    hint: '함께 칠 부재를 넣은 선으로 나눠 구획마다의 콘크리트의 양과 차의 수와 거푸집, 이어 치는 면의 길이와 넓이와 막음판을 냅니다. 겹쳐 그린 보와 바닥판은 한 번만 세고, 구획을 더하면 나누기 전과 같습니다. 한 번에 칠 양과 차 한 대의 양과 버리는 몫은 넣은 것만 쓰고, 이음을 어디에 두어야 하는지와 온도와 양생과 펌프는 말하지 않습니다. 숨기거나 격리한 것과 상관없습니다.',
    early: '형상을 다 만든 뒤에 구획을 나눌 수 있습니다.',
    busy: '콘크리트 부재를 모으는 중입니다. 큰 모형은 시간이 걸립니다.',
    saved: { csv: '콘크리트를 치는 구획 CSV를 저장했습니다.', dxf: '콘크리트를 치는 구획 DXF를 저장했습니다.', pdf: '콘크리트를 치는 구획 PDF를 저장했습니다.' },
    scaled: true,
    find: async (host, stopped, counted) => {
      const site = await counted.pourable(stopped);
      if (!site) return { why: MUTE };
      if (!site.parts.length) return { why: NONE };
      const set = structuredClone(counted.pourSet ?? readPours());
      let now = await counted.pours(stopped);
      let turn = 0;
      let board: PourBoard | null = null;
      // 묶음이 비었어도 넣을 수 있게 칸은 남긴다
      const made = (): BoardMade => ((m) => {
        board = 'why' in m ? null : m.board;
        return 'why' in m ? { count: '', notes: [], empty: m.why, place: () => null as never, board: { width: () => 1, lay: function* () { yield; return null; }, csv: () => [] } } : m;
      })(poursMade(now, index));
      const first = made();
      const panel: BoardMade['panel'] = (redo, close) => {
        const desk = new PourDesk(set, pourUnit(index.lengthUnit.toMetre), {
          shift: [index.shift[0]!, index.shift[1]!],
          fill: () => floorRows(site),
          solve: (next) => {
            counted.pourSet = next;
            const mine = ++turn;
            void counted.pours(() => stopped() || mine !== turn).then((found) => {
              if (!found || mine !== turn || stopped()) return;
              now = found;
              redo(made());
              desk.show(board, now);
            });
          },
          show: app.stage && ((p) => {
            const own = board!;
            close();
            widen(app.stage!);
            pourBar(own, p, host, app.stage!, app.alive);
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(board.pours.filter((p) => p.over !== undefined).map((p) => board!.owner(p)))].filter(Boolean);
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = pourIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])));
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        desk.show(board, now);
        return desk.el;
      };
      return { ...first, panel };
    },
  });
}
