/**
 * 「양중 검토(PDF·DXF·CSV·XLSX)」의 창(127차). 누를 때 나눠 받는다. 창은 boarddlg.ts, 모으고 셈하는 것은 liftjobs.ts, 표와 그림은 liftsheet.ts, 넣은 값은 liftbook.ts.
 * 들 것과 단위 무게와 크레인의 자리와 정격 표를 이 창에서 넣는다. 줄을 누르면 모형에서 그 부재와 크레인에서 가는 길을 보고, 못 드는 것을 이슈(BCF)로 보낼 수 있다. 붐의 치수와 서는 차례를 넣으면 도는 길을, 놓을 수 있는 데를 넣으면 놓을 자리를 본다(128차). 한 대로 모자라면 여러 대로 나누고, 크레인마다 맡길 것을 고친다(129차). 값이 바뀌어도 이미 잰 부재는 다시 재지 않는다
 */
import type { ExpressId, ModelIndexData } from '../contracts';
import type { NewIssue } from './bcfview';
import { boardDialog, type BoardApp, type BoardMade } from './boarddlg';
import type { Counted } from './cutjobs';
import { data, h } from './dom';
import { fmtCount } from './format';
import { placeBoard } from './joinerydlg';
import { bodyRows, bodyText, boomRows, boomText, chartRows, chartText, craneRows, craneText, FEET, handRows, handText, keepLifts, type LiftBad, type LiftLack, type LiftSet, type LiftUnit, type Misread, orderRows, orderText, readLifts, type StandWay, storeRows, storeText, stuffRows, unitFor, weightRows, weightText, yardRows, yardText, zoneRows, zoneText } from './liftbook';
import { crewTell, pairsIn, TURN } from './crewsheet';
import { type LiftMate, type LiftResult, type LiftsFound, rimOf } from './liftjobs';
import { fails, LiftBoard, SWING_LACKS } from './liftsheet';
import { LOSS_PEN } from './losssheet';
import { widen } from './planbar';
import { num } from './reachbook';
import { withRules } from './ruledesk';
import { uiText } from './screen';
import { Sheet } from './sheet';

const MUTE = '해석 기능이 멈춰 부재를 묻지 못했습니다. 양중을 검토할 수 없습니다.';
const NONE = '형상이 있는 부재가 없어 양중을 검토할 수 없습니다.';
const MISS = '넣은 말에 맞는 것이 없어 셈하지 않았습니다. 들 것의 말과 층을 확인해 주세요.';
const LACK_WORDS: Readonly<Record<LiftLack, string>> = { what: '들 것', weight: '단위 무게', hook: '후크의 무게', gear: '매다는 도구의 무게', use: '정격에서 쓸 몫', charts: '정격 표', cranes: '크레인의 자리와 그 정격 표', yards: '쌓아 두는 곳' };
const BAD_WORDS: Readonly<Record<LiftBad, string>> = { cells: '칸의 수가 맞지 않습니다', name: '이름이 비었습니다', number: '수를 읽지 못했거나 너무 큽니다', chart: '정격의 줄 앞에 표의 이름을 [ ]로 적어 주세요', twice: '같은 것이 앞에 있습니다', rows: '정격의 줄이 없는 표입니다', ring: '둘레가 저와 만나거나 넓이가 없습니다' };

/** 셈한 뒤에 할 말들 */
export function liftTell(board: LiftBoard): string[] {
  const { counts: c, found } = board;
  const n = fmtCount;
  const bad = c.no + c.out + c.low + c.hit;
  const { set, desk, places } = found;
  return [
    ...(bad ? [`못 드는 것이 ${n(bad)}개 있습니다.`] : []),
    ...(c.hit ? [`그 가운데 ${n(c.hit)}개는 무게는 되지만 도는 길이 막혔습니다.`] : []),
    ...(board.joined ? [`놓을 자리에서 겹쳐 그렸거나 맞물린 것이 있어 그것과는 견주지 않은 부재가 ${n(board.joined)}개 있습니다.`] : []),
    ...(places ?? []).map((p) => board.placed(p)),
    ...(found.crew ? crewTell(found.crew) : set.share && !set.zones ? ['놓을 수 있는 데가 비어 여러 대로 나누지 않았습니다.'] : []),
    ...((k) => (k ? [`함께 서 있다고 넣은 크레인 가운데 붐이 서로 닿을 수 있는 두 대가 ${n(k)}쌍 있습니다.`] : []))(pairsIn(found.pairs, 'touch')),
    ...((k) => (k ? [TURN(k)] : []))(pairsIn(found.pairs, 'turn')),
    ...(found.lostHands.length ? [`${uiText('맡긴 크레인 가운데 정격 표가 있는 줄에 없는 이름(가장 넉넉한 크레인으로 봄):')} ${found.lostHands.join(', ')}`] : []),
    ...found.cranes.flatMap(({ row }, i) => ((s) => (s?.why ? [`${row.name}: ${board.seat(s)}`] : []))(found.seats[i])),
    ...(!desk && (set.booms || set.order || set.byPlan || set.room !== undefined) ? [`${uiText('붐이 이미 선 것에 닿는지는 보지 않았습니다. 비어 있는 것:')} ${found.swingLacks.map((l) => uiText(SWING_LACKS[l])).join(', ')}`] : []),
    ...(found.lostYards.length ? [`${uiText('쌓아 두는 곳에 없는 이름(그 부재는 모든 곳에서 들 수 있어야 되는 것으로 봄):')} ${found.lostYards.join(', ')}`] : []),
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

/** 못 드는 것과, 여러 대로 나누어도 들 크레인이 없는 것마다의 이슈. 붙일 부재는 처음 연 파일의 것이다 */
export function liftIssues(board: LiftBoard, guids: ReadonlyMap<ExpressId, string>, shift: readonly number[]): NewIssue[] {
  return wanting(board).map((r) => {
    const guid = guids.get(board.owner(r)) ?? '';
    const { cg, low, top } = r.piece;
    return {
      title: [uiText('양중'), fails(r.state) ? board.state(r.state).slice(2) : uiText('나누어도 들 크레인이 없음'), board.place(r)].join(' · '), description: [board.told(r), guid ? `GlobalId ${guid}` : ''].filter(Boolean).join('\n'), guid,
      box: [cg[0] - 2, cg[1] - 2, low - 0.5, cg[0] + 2, cg[1] + 2, top + 0.5].map((v, k) => v + (shift[k % 3] ?? 0)), image: null,
    };
  });
}

const wanting = ({ found: { results, crew } }: LiftBoard): LiftResult[] => results.filter((r) => fails(r.state) || crew?.missed.some((m) => m.piece === r.piece));

interface Tools {
  solve(set: LiftSet): void;
  show?: ((rows: readonly LiftResult[] | null) => void) | undefined;
  /** 나눈 크레인 하나가 맡은 것들을 보인다(129차) */
  team?: ((mate: LiftMate) => void) | undefined;
  issue?: (() => Promise<string>) | undefined;
  /** 화면에서 고른 것의 한가운데(파일의 좌표 m)와 밑의 높이 */
  spot?: (() => readonly [number, number, number] | null) | undefined;
  /** 화면에서 고른 것의 둘레(파일의 좌표 m)와 윗면의 높이(128차) */
  rim?: (() => { z: number; ring: (readonly [number, number])[] } | null) | undefined;
}
/** 값을 넣는 칸들과, 들지 못하거나 빠듯한 것의 목록 */
class LiftDesk {
  readonly el = h('div', {});
  private readonly told = h('p', { class: 'note', role: 'status' });
  private readonly lines = h('div', { class: 'leaf-list walk-list' });
  private readonly teams = h('div', { class: 'leaf-list walk-list' });
  private readonly team: HTMLElement;
  private readonly list: HTMLElement;
  constructor(private readonly set: LiftSet, unit: LiftUnit, private readonly to: Tools) {
    const u = uiText;
    const feet = unit === FEET;
    const say = (v: number | undefined, k: number): string => (v === undefined ? '' : String(Number((v / k).toFixed(4))));
    /** 수 하나. 0도 넣을 수 있다 */
    const real = (label: string, key: 'hook' | 'gear' | 'use' | 'sling' | 'clear' | 'over' | 'room', k: number, most: number, signed = false): HTMLElement => this.text(label, say(set[key], k), (v) => {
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
    const stores = area(u('야적장마다 쌓는 것'), 2, storeText(set.stores), `${u('야적장')} | ${u('기둥')}, ${u('보')}`, storeRows, (l) => (l.length ? (set.stores = l) : delete set.stores), 'lift-store');
    const hands = area(u('크레인마다 맡길 것'), 2, handText(set.hands), `A | ${u('기둥')}, ${u('보')}`, handRows, (l) => (l.length ? (set.hands = l) : delete set.hands), 'lift-hand');
    // ───────── 붐과 이미 선 것, 놓을 자리(128차) ─────────
    const booms = area(`${u('붐의 치수')} (${m})`, 2, boomText(set.booms, unit, u('수평')), feet ? `${u('붐')} 100 | 100 | 7 | -5 | 3` : `${u('붐')} 30 | 30 | 2.2 | -1.5 | 0.9`, (s) => boomRows(s, unit), (l) => (l.length ? (set.booms = l) : delete set.booms), 'lift-boom');
    const order = area(u('서는 차례'), 4, orderText(set.order), `1F | ${u('기둥')}, ${u('벽')}\n1F | ${u('보')}\n1F | ${u('바닥판')}\n2F`, orderRows, (l) => (l.length ? (set.order = l) : delete set.order), 'lift-order');
    const zones = area(`${u('놓을 수 있는 데')} (${m})`, 2, zoneText(set.zones, unit), feet ? `${u('앞마당')} | 0 | -60 | -70 | 90 | -20` : `${u('앞마당')} | 0 | -20 | -22 | 28 | -6`, (s) => zoneRows(s, unit), (l) => (l.length ? (set.zones = l) : delete set.zones), 'lift-zone');
    const bodies = area(`${u('차지하는 크기')} (${m})`, 2, bodyText(set.bodies, unit), feet ? 'A | 26 | 24 | 14 | 40' : 'A | 7.9 | 7.2 | 4.2 | 12', (s) => bodyRows(s, unit), (l) => (l.length ? (set.bodies = l) : delete set.bodies), 'lift-body');
    const rim = to.rim && button('고른 것의 둘레를 줄로 더하기', () => {
      const got = to.rim!();
      if (!got) return void (this.told.textContent = u('모형에서 대지나 포장처럼 넓은 것 하나를 고른 뒤 이 창을 여세요.'));
      const box = zones.box;
      const no = box.value.split('\n').filter((l) => l.trim()).length + 1;
      box.value = `${box.value.trimEnd()}${box.value.trim() ? '\n' : ''}${zoneText([{ name: `${u('놓을 데')} ${no}`, z: got.z, ring: got.ring.map(([x, y]) => [x, y]) }], unit)}`;
      box.dispatchEvent(new Event('change'));
    });
    /** 찾은 자리를 크레인의 줄로 */
    const take = button('찾은 자리를 크레인의 줄로 더하기', () => {
      const found = this.board?.found.places ?? [];
      const rows = found.flatMap((p) => (p.best ? [[`${p.crane} ${u('찾은 자리')}`, ...[p.best.at[0], p.best.at[1], p.best.zone.z].map((v, k) => say(Number((v + this.board!.shift[k]!).toFixed(3)), unit.m)), (set.cranes?.find((c) => c.name === p.crane)?.charts ?? []).join(', ')].join(' | ')] : [])).filter((l) => !cranes.box.value.split('\n').some((x) => x.split('|')[0]!.trim() === l.split('|')[0]!.trim()));
      if (!rows.length) return void (this.told.textContent = u(found.length ? '더할 자리가 없거나 이미 더했습니다.' : '먼저 놓을 수 있는 데를 넣고 자리 찾기를 켜세요.'));
      // 차지하는 크기도 그 크레인의 것이다
      const more = found.flatMap((p) => ((b) => (p.best && b ? [{ ...b, name: `${p.crane} ${u('찾은 자리')}` }] : []))(set.bodies?.find((b) => b.name === p.crane))).filter((b) => !set.bodies!.some((x) => x.name === b.name));
      if (more.length) ((set.bodies = [...set.bodies!, ...more]), (bodies.box.value = bodyText(set.bodies, unit)));
      cranes.box.value = [cranes.box.value.trimEnd(), ...rows].filter(Boolean).join('\n');
      cranes.box.dispatchEvent(new Event('change'));
    });
    /** 나눈 크레인들을 크레인의 줄로(129차): 이름마다 차지하는 크기도 */
    const gather = button('나눈 크레인을 줄로 더하기', () => {
      const mates = this.board?.found.crew?.mates ?? [];
      const rows = (set.cranes ?? []).filter((c) => c.charts.length);
      // 이미 그 자리에 같은 표로 선 줄이 있으면 또 더하지 않는다
      const fresh = mates.flatMap((c) => {
        const at = [c.post.at[0], c.post.at[1], c.zone.z].map((v, k) => Number((v + this.board!.shift[k]!).toFixed(3)));
        const charts = c.post.charts.map((x) => x.name);
        return rows.some((r) => Math.hypot(r.x - at[0]!, r.y - at[1]!) < 0.01 && r.charts.join() === charts.join()) ? [] : [{ c, line: [c.name, ...at.map((v) => say(v, unit.m)), charts.join(', ')].join(' | ') }];
      });
      if (!fresh.length) return void (this.told.textContent = u(mates.length ? '더할 자리가 없거나 이미 더했습니다.' : '먼저 놓을 수 있는 데를 넣고 여러 대로 나누기를 켜세요.'));
      const more = fresh.flatMap(({ c }) => (c.body ? [{ ...c.body, name: c.name }] : []));
      if (more.length) ((set.bodies = [...(set.bodies ?? []), ...more]), (bodies.box.value = bodyText(set.bodies, unit)));
      cranes.box.value = [cranes.box.value.trimEnd(), ...fresh.map((f) => f.line)].filter(Boolean).join('\n');
      cranes.box.dispatchEvent(new Event('change'));
    });
    const stand = h('select', {}, h('option', { value: '' }, '정하지 않음'), h('option', { value: 'together' }, '함께 서 있음'), h('option', { value: 'turns' }, '차례로 씀(한 대를 치운 뒤 다음 대)'));
    stand.value = set.stand ?? '';
    stand.addEventListener('change', () => {
      if (stand.value) set.stand = stand.value as StandWay;
      else delete set.stand;
      this.keep();
    });
    const live = (on: boolean): { open?: string } => (on ? { open: '' } : {});
    const send = button('이슈로 보내기', () => {
      send.disabled = true;
      void to.issue!().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    this.list = h('details', { class: 'groups', open: '' }, h('summary', {}, '들지 못하거나 빠듯한 것'), ...(to.show ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 모형에서 그 부재와 크레인에서 가는 길을 보입니다.')] : []), this.lines,
      h('div', { class: 'acts' }, ...(to.show ? [button('모두 모형에서 보기', () => to.show!(null))] : []), ...(to.issue ? [send] : [])));
    this.team = h('details', { class: 'groups', open: '' }, h('summary', {}, '나눈 크레인'), ...(to.team ? [h('p', { class: 'hint' }, '줄을 누르면 이 창을 닫고 모형에서 그 크레인이 맡은 부재와 가는 길을 보입니다.')] : []), this.teams);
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
        h('p', { class: 'hint', id: 'lift-store' }, '야적장마다 쌓는 것을 나누려면 한 줄에 「야적장의 이름 | 쌓는 것의 이름이나 종류」를 넣으세요. 넣은 부재는 그곳에서만 재고, 넣지 않은 것은 어느 야적장에서 들어도 되는 것으로 봅니다. 두 곳에 맞는 부재는 모든 곳에서 들 수 있어야 합니다.'),
        stores.el,
        h('p', { class: 'hint', id: 'lift-hand' }, '부재는 가장 넉넉히 드는 크레인이 맡습니다. 고치려면 한 줄에 「크레인의 이름 | 들 것의 이름이나 종류」를 넣으세요. 앞의 줄부터 맞춰 보고, 넣은 부재는 그 크레인으로만 답합니다.'),
        hands.el,
        h('label', { class: 'field' }, h('span', {}, '크레인 여러 대를 쓰는 법'), stand),
        tick('들어 올리는 데는 보지 않기', !!set.noYard, (on) => (on ? (set.noYard = true) : delete set.noYard))),
      h('details', { class: 'groups', ...live(!!set.booms) }, h('summary', {}, '붐이 이미 선 것에 닿는지'),
        h('p', { class: 'hint', id: 'lift-boom' }, `붐의 치수는 한 줄에 「정격 표의 이름 | 붐의 길이 | 밑 점의 높이 | 밑 점이 앞으로 나간 거리 | 붐의 두께」입니다(${m}). 밑 점은 붐이 눕고 서는 축이고, 높이는 크레인이 놓인 바닥에서, 앞으로 나간 거리는 도는 가운데에서 잽니다(뒤에 있으면 음수). 타워크레인처럼 수평인 붐은 줄의 끝에 「| 수평」을 붙이고 뒤로 뻗은 팔의 길이를 음수로 넣으세요. 붐 위로 솟은 머리와 붐을 매단 줄은 이미 선 것과는 견주지 않습니다. 다른 크레인과는 차지하는 크기에 꼭대기 높이를 넣으면 견줍니다.`),
        booms.el,
        real(`${u('붐과 매단 부재에서 둘 여유')} (${m})`, 'room', unit.m, 1000),
        h('p', { class: 'hint', id: 'lift-order' }, '무엇이 이미 섰는지는 먼저 서는 것부터 한 줄에 「층의 말 | 이름이나 종류나 구역의 말」로 넣으세요. 비우거나 *를 넣은 칸은 모두입니다. 같은 줄의 것은 이미 선 것으로 보고, 어느 줄에도 없는 것은 처음부터 선 것으로 봅니다.'),
        order.el,
        tick('서는 차례를 비웠으면 공정표의 날짜로 알기', !!set.byPlan, (on) => (on ? (set.byPlan = true) : delete set.byPlan))),
      h('details', { class: 'groups', ...live(!!set.zones) }, h('summary', {}, '크레인을 놓을 자리'),
        h('p', { class: 'hint', id: 'lift-zone' }, '놓을 수 있는 데는 한 줄에 「이름 | 놓인 높이 | X | Y | X | Y …」이고 파일의 좌표입니다. 두 점이면 네모의 두 귀입니다.'),
        zones.el, ...(rim ? [rim] : []),
        h('p', { class: 'hint', id: 'lift-body' }, '크레인이 차지하는 크기는 한 줄에 「크레인의 이름 | 아우트리거를 편 길이 | 폭 | 뒤로 도는 반지름 | 꼭대기 높이」입니다. 넣지 않은 것은 걸리는지 보지 않고, 다른 크레인과는 도는 가운데의 기둥만 견줍니다. 꼭대기 높이는 놓인 데에서 기둥의 머리 끝까지입니다. 비우면 기둥을 끝없이 높은 것으로 봅니다.'),
        bodies.el,
        tick('넣은 데에서 모두 들 수 있는 자리 찾기', !!set.seek, (on) => (on ? (set.seek = true) : delete set.seek)), h('div', { class: 'acts' }, take),
        tick('한 대로 모자라면 여러 대로 나누기', !!set.share, (on) => (on ? (set.share = true) : delete set.share)),
        h('p', { class: 'hint' }, '넣은 크레인의 정격 표와 크기로 몇 대를 어디에 세워야 하는지와 부재마다 어느 크레인이 드는지를 냅니다. 적어도 몇 대는 있어야 하는지도 함께 말합니다. 함께 서 있으면 서로 겹치지 않게 놓습니다.'),
        h('div', { class: 'acts' }, gather)),
      h('details', { class: 'groups', open: '' }, h('summary', {}, '여유와 후크의 높이'),
        h('p', { class: 'hint' }, '후크와 매다는 도구는 없으면 0을 넣으세요. 정격에서 쓸 몫까지만 드는 것으로 보고, 정격 안이지만 그 몫을 넘은 것은 따로 말합니다.'),
        real(`${u('후크의 무게')} (${t})`, 'hook', unit.kg, 2e7), real(`${u('매다는 도구의 무게')} (${t})`, 'gear', unit.kg, 2e7), real(`${u('정격에서 쓸 몫')} (%)`, 'use', 0.01, 1),
        real(`${u('후크에서 부재의 윗면까지')} (${m})`, 'sling', unit.m, 1000), real(`${u('놓을 자리 위로 비울 높이')} (${m})`, 'clear', unit.m, 1000), real(`${u('넘어가야 할 높이(파일의 높이)')} (${m})`, 'over', unit.m, 1e8, true)),
      this.told,
      this.team,
      this.list,
    );
    this.show(null);
  }
  private board: LiftBoard | null = null;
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
    this.board = board;
    const mates = board?.found.crew?.mates ?? [];
    this.team.hidden = !mates.length;
    this.teams.replaceChildren(...mates.map((c, i) => {
      const el = h('button', { type: 'button', class: 'walk-row', ...(this.to.team ? {} : { disabled: true }) }, data(`${i + 1}. ${c.name}`), h('span', { translate: 'no' }, `${uiText('맡은 것')} ${fmtCount(c.own.length)}`), h('span', { class: 'sub', translate: 'no' }, [`${c.zone.name} (${board!.long(c.post.at[0] + board!.shift[0])}, ${board!.long(c.post.at[1] + board!.shift[1])})`, c.own.map((o) => o.piece.no).join(', ')].join(' · ')));
      el.addEventListener('click', () => this.to.team?.(c));
      return el;
    }));
    const crew = board?.found.crew;
    const rows = board ? board.found.results.filter((r) => r.state !== 'ok' || crew?.missed.some((m) => m.piece === r.piece)) : [];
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
    hint: '부재마다의 무게와 무게 중심을 내고, 크레인을 둔 자리에서의 반경을 넣은 정격 표와 견주어 못 드는 것과 남는 몫을 냅니다. 정격과 여유와 단위 무게는 넣은 것만 쓰고, 무게를 모르는 것은 드는 것으로 세지 않습니다. 붐의 치수와 서는 차례를 넣으면 붐이 이미 선 것에 닿는지를, 놓을 수 있는 데를 넣으면 모두 들 수 있는 자리를 보고, 한 대로 모자라면 여러 대로 나눕니다. 바닥이 버티는지와 바람과 어느 규정에 맞는지는 말하지 않습니다. 숨기거나 격리한 것과 상관없습니다.',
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
      const panel: BoardMade['panel'] = (redo, close) => {
        const solve = (next: LiftSet): void => {
          counted.liftSet = next;
          const mine = ++turn;
          void counted.lifts(() => stopped() || mine !== turn).then((found) => {
            if (!found || mine !== turn || stopped()) return;
            now = found;
            redo(made());
            desk.show(board);
          });
        };
        const build = (): LiftDesk => new LiftDesk(set, unitFor(index.lengthUnit.toMetre), {
          solve,
          spot: app.chosen && ((): readonly [number, number, number] | null => {
            const boxes = app.chosen!().picked.flatMap((id) => site.kin(id)).flatMap((id) => ((b) => (b ? [b] : []))(site.boxes.get(id)));
            if (!boxes.length) return null;
            const b = boxes.reduce<number[]>((m, x) => m.map((v, k) => (k < 3 ? Math.min : Math.max)(v, x[k]!)), [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
            return [(b[0]! + b[3]!) / 2 + index.shift[0]!, (b[1]! + b[4]!) / 2 + index.shift[1]!, b[2]! + (index.shift[2] ?? 0)];
          }),
          rim: app.chosen && (() => ((r) => r && { z: r.z + (index.shift[2] ?? 0), ring: r.ring.map(([x, y]) => [x + index.shift[0]!, y + index.shift[1]!] as const) })(rimOf(site, app.chosen!().picked))),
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
          team: app.show && app.route && ((c) => {
            const wires = board!.teamWires(c);
            close();
            if (app.stage) widen(app.stage);
            app.show!(c.own.map((o) => o.piece.id));
            if (wires) app.route!({ label: [c.name, uiText(`들 것 ${fmtCount(c.own.length)}개`)].join(' · '), words: ['양중:', '가는 길 지우기'], line: { id: 'way', positions: wires.positions, origin: wires.origin!, color: [0.8, 0.2, 0.1, 1], fit: false } });
          }),
          issue: app.issues && (async () => {
            if (!board) return '';
            const ids = [...new Set(wanting(board).map((r) => board!.owner(r)))].filter(Boolean);
            const got = ids.length ? await host.client.query<string[]>({ q: 'guids', ids: Uint32Array.from(ids) }) : [];
            const list = liftIssues(board, new Map(ids.map((id, i) => [id, got[i] ?? ''])), index.shift);
            if (!list.length) return '이슈로 보낼 것이 없습니다.';
            const n = await app.issues!(list, '');
            return n ? `${fmtCount(n)}건을 새 이슈로 적었습니다. 「이슈」 탭에서 BCF 파일로 저장하세요.` : '모두 이미 이슈로 적혀 있습니다.';
          }),
        });
        let desk = build();
        const fresh = (): HTMLElement => ((desk = build()).show(board), desk.el);
        desk.show(board);
        return withRules(desk.el, { kind: 'lift', set, toMetre: index.lengthUnit.toMetre, counted, fresh, solve });
      };
      return { ...first, panel };
    },
  });
}
