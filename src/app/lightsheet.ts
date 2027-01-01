/**
 * 방마다 창의 넓이와 열리는 넓이의 표와 그림(125차, 순수 — DOM 없음): 방마다의 바닥과 창의 넓이와 몫과 모자란 넓이, 창마다의 넓이, 셈한 조건, 층마다의 평면, 모형에 얹을 면. 모으고 셈하는 것은 lightjobs.ts, 넣은 값은 lightbook.ts, 칸은 kindcell.ts와 thermsheet.ts tableCells.
 *
 * - 번호: 창은 G1(낮은 층부터, 층 안에서는 방의 차례). 두 방에 걸친 창은 번호가 하나이고 방마다 한 줄이다
 * - 구간인 값: 적어도 얼마인지 알면 「≥ 1.2」, 적어도도 모르면 「알 수 없음」이다. 까닭을 비고에 적는다
 * - 모자란 넓이는 바라는 몫 × 바닥에서 가장 크게 본 창을 뺀 것이다: 구간이면 「≥」다
 * - 평면: 방을 결과로 칠하고(모자람은 촘촘한 빗금, 모름은 성긴 빗금), 방마다 두 몫을, 창마다 번호를 적는다
 * - 어느 나라의 기준에 맞는지, 바람이 통하는지, 얼마나 밝은지는 말하지 않는다
 */
import type { LineSet3d, Mesh3d } from 'opencad-viewer3d';
import type { ExpressId, ModelIndexData } from '../contracts';
import { patchesOf } from './areagauge';
import { DIM } from './chains';
import { plaque } from './climbmarks';
import { coordDecimals } from './dxf';
import { isFoot, sayer, type Say } from './footinch';
import { fmtCount, fmtNum } from './format';
import type { JoineryFloor } from './joinery';
import { layCells, widthFor, type Cell, type Room } from './joinerysheet';
import { kindCell, type KindCell } from './kindcell';
import { DOORS, doorShare, SHARE_NAMES, SHARES, shareText, WAY_NAMES } from './lightbook';
import { type Lack, type LightGroup, type LightLine, type LightPane, type LightsFound, type LightState, type LightSum, type LightWhy, type Span } from './lightjobs';
import { type P2, spotOf, type V3 } from './outlooks';
import { loopsIn, outlineOf } from './planarea';
import { fileOf, type Paced, type PlanCut, toEnd } from './plancut';
import { clipped, PlanTags } from './plantags';
import { strokesIn } from './progsheet';
import { laid, roomy } from './reachsheet';
import type { Lettering } from './roomtext';
import { uiText } from './screen';
import { type Box, boxOf } from './shelf';
import { tableCells, type Table } from './thermsheet';

const LAYER = 'IfcWindow';
export const STATE_WORDS: Readonly<Record<LightState, string>> = { short: '넓이가 모자람', unsure: '알 수 없음', fine: '바라는 몫이 됨' };
export const LACK_WORDS: Readonly<Record<Exclude<LightWhy, 'share'>, string>> = {
  way: '여는 법이 파일에 없음', split: '나누는 선이 적히지 않아 짝마다의 넓이를 모름', seat: '걸친 창에서 열리는 짝이 어느 방 쪽인지 모름', slide: '미닫이가 얼마나 겹치는지 모름', leaf: '붙박이 짝이 섞인 문', glass: '유리의 몫을 모름', shape: '창의 형상이 없음',
  top: '창이 방의 형상보다 높이 올라감', side: '너머가 밖인지 모름', told: '바깥 창이라고 적혔지만 너머가 방이나 건물 안임', wall: '창 너머를 벽이 막음',
};
const BY_WORDS = { given: '넣은 값', file: '파일에 적힘', shape: '형상에서 잼' } as const;
const BASIS_WORDS = { hole: '개구부', frame: '창틀의 바깥', glass: '유리만' } as const;
const LOOKS: Readonly<Record<LightState, { tone: number; color: number; slope?: 1 | -1; gap?: number }>> = { short: { tone: 0.82, color: 10, slope: 1, gap: 0.5 }, unsure: { tone: 0.92, color: 50, slope: -1, gap: 1.2 }, fine: { tone: 0.95, color: 90 } };
const FACES: Readonly<Record<LightState | 'none', readonly number[]>> = { short: [0.86, 0.15, 0.12, 0.45], unsure: [0.92, 0.7, 0.1, 0.35], fine: [0.12, 0.62, 0.3, 0.28], none: [0.5, 0.5, 0.5, 0.2] };
/** 반올림: 꼭 경계(…5)에 놓인 값이 좌표의 끝자리 때문에 판마다 다르게 적히지 않게 조금 올려 자른다 */
const cut = (v: number, digits: number, by: number): number => Number((v + by).toFixed(digits));
const m2 = (v: number): string => fmtNum(cut(v, 2, 1e-5));
const pct = (v: number, digits = 2): number => cut(v * 100, digits, digits > 2 ? 0 : 1e-4);
const ORDER: readonly (LightState | 'none')[] = ['short', 'unsure', 'fine', 'none'];

/** 방 하나(묶었으면 여럿)의 줄 */
export interface LightRowOf extends LightGroup {
  title: string;
  floors: (JoineryFloor | null)[];
  /** 두 몫 가운데 나쁜 쪽. 바라는 몫이 없으면 none */
  state: LightState | 'none';
}
export class LightBoard {
  readonly rows: LightRowOf[];
  readonly counts: { rooms: number; kinds: Record<LightState | 'none', number>; panes: number; idle: number };
  readonly say: Say;
  /** 장면 좌표에 더하면 파일의 좌표(m)가 되는 것 */
  shift: readonly [number, number, number] = [0, 0, 0];
  private readonly unit: { name: string; toMetre: number };
  private readonly nos = new Map<number, string>();
  constructor(readonly found: LightsFound, unit: ModelIndexData['lengthUnit']) {
    const k = unit.toMetre > 0 && Number.isFinite(unit.toMetre) ? unit.toMetre : 1;
    this.unit = { name: unit.name, toMetre: k };
    const words = sayer(k, Math.max(0, coordDecimals(k) - 1));
    this.say = (row, total) => words(row.map((v) => v / k), total === undefined ? total : total / k);
    const { site: { rooms, panes }, groups, idle } = found;
    const names = new Intl.Collator('en', { numeric: true });
    const level = (i: number): number => rooms[i]!.room.floor?.z ?? Infinity;
    this.rows = groups.map((g): LightRowOf => {
      const list = [...g.rooms].sort((a, b) => level(a) - level(b) || names.compare(rooms[a]!.title, rooms[b]!.title) || a - b);
      const states = [g.light.state, g.open.state];
      const lost = g.floor === null && (g.light.want !== undefined || g.open.want !== undefined);
      return { ...g, rooms: list, title: list.map((i) => rooms[i]!.title).join(' + '), floors: [...new Map(list.map((i) => [rooms[i]!.room.floor?.key ?? '', rooms[i]!.room.floor])).values()], state: states.includes('short') ? 'short' : lost || states.includes('unsure') ? 'unsure' : states.includes('fine') ? 'fine' : 'none' };
    }).sort((a, b) => (a.floors[0]?.house ?? '').localeCompare(b.floors[0]?.house ?? '') || level(a.rooms[0]!) - level(b.rooms[0]!) || names.compare(a.title, b.title) || a.rooms[0]! - b.rooms[0]!);
    // 창의 번호: 줄의 차례로. 두 방에 걸친 창은 하나다
    const by = new Map<ExpressId, string>();
    let n = 0;
    for (const r of this.rows) for (const l of r.lines) {
      const { id } = panes[l.pane]!.seen;
      const no = (id === undefined ? undefined : by.get(id)) ?? `G${++n}`;
      if (id !== undefined) by.set(id, no);
      this.nos.set(l.pane, no);
    }
    const kinds = Object.fromEntries(ORDER.map((s) => [s, this.rows.filter((r) => r.state === s).length])) as Record<LightState | 'none', number>;
    this.counts = { rooms: this.rows.length, kinds, panes: n, idle: idle.length };
  }
  one(v: number): string {
    return this.say([v])[0]!;
  }
  long(v: number): string {
    return isFoot(this.unit.toMetre) ? this.one(v) : `${this.one(v)} ${this.unit.name}`;
  }
  no(l: Pick<LightLine, 'pane'>): string {
    return this.nos.get(l.pane)!;
  }
  pane(l: Pick<LightLine, 'pane'>): LightPane {
    return this.found.site.panes[l.pane]!;
  }
  state(s: LightState | 'none'): string {
    return s === 'none' ? '' : uiText(STATE_WORDS[s]);
  }
  /** 구간을 글로: 아는 값, 적어도의 값, 모름 */
  span([lo, hi]: Span, say = m2): string {
    return hi - lo < 1e-9 || say(lo) === say(hi) ? say(hi) : say(lo) !== say(0) ? `≥ ${say(lo)}` : uiText('알 수 없음');
  }
  /** 몫(%). 바라는 몫에 아주 조금 못 미치는 것을 반올림해 같아 보이게 적지 않는다 */
  ratio({ v, want, state }: LightSum, floor: number | null): string {
    if (!floor) return '-';
    const edge = state === 'short' ? v[1] : state === 'unsure' ? v[0] : undefined;
    const digits = edge !== undefined && pct(edge / floor) >= pct(want!) ? 5 : 2;
    return this.span([v[0] / floor, v[1] / floor], (x) => fmtNum(pct(x, digits)));
  }
  /** 단위를 붙인 몫: 「12.5 %」 · 「알 수 없음」 */
  percent(s: LightSum, floor: number | null): string {
    return ((v) => (/\d/.test(v) ? `${v} %` : v))(this.ratio(s, floor));
  }
  private want(s: LightSum): string {
    return s.want === undefined ? '' : fmtNum(Number(shareText(s.want)));
  }
  /** 모자란 넓이. 모자라지 않으면 빈 글 */
  short({ v, need, state }: LightSum): string {
    if (state !== 'short') return '';
    const [lo, hi] = [need! - v[1], need! - v[0]];
    const say = (x: number): string => (x < 0.005 ? '< 0.01' : m2(x));
    return hi - lo < 1e-9 ? say(lo) : `≥ ${say(lo)}`;
  }
  lack({ why, way }: Lack): string {
    return why === 'share' ? `${uiText('몫을 넣지 않음:')} ${uiText(SHARE_NAMES[way!])}` : uiText(LACK_WORDS[why]);
  }
  private lacks(list: readonly Lack[]): string[] {
    return [...new Set(list.map((l) => this.lack(l)))];
  }
  /** 창 하나를 넓혀 채우려면: 「G3의 폭 +312(빛)」 */
  private widen({ widen }: LightGroup): string[] {
    const up = (v: number): number => ((q) => Math.ceil(v / q - 1e-3) * q)(isFoot(this.unit.toMetre) ? 0.0254 : 1e-3);
    return widen.map(({ what, line, by }) => `${this.no(line)}: ${uiText(what === 'light' ? '빛을 채우려면 지금 높이로 폭을 더' : '열림을 채우려면 지금 높이로 폭을 더')} ${this.long(up(by))}`);
  }
  /** 방의 비고 */
  why(r: LightRowOf): string {
    const u = uiText;
    const past = (s: LightSum, name: string): string[] => (s.past[1] > 1e-6 ? [`${u(name)} ${this.span(s.past)} m²`] : []);
    return [
      ...(r.floor === null ? [u('방의 형상이 없어 바닥을 모름')] : []), ...(r.lines.some((l) => l.to !== 'room') ? [] : [u('밖으로 난 창이 없음')]), ...(r.open.v[1] < 1e-9 && r.lines.some((l) => l.to !== 'room') ? [u('열리는 창이 없음')] : []),
      ...past(r.light, '그 가운데 밖으로 볼 방의 너머로 든 빛'), ...past(r.open, '그 가운데 밖으로 볼 방의 너머로 열리는 것'),
      ...this.lacks([...r.light.lacks, ...r.open.lacks]), ...this.widen(r),
      ...((n) => (n ? [u(`다른 방으로 난 창 ${fmtCount(n)}개는 세지 않음`)] : []))(r.lines.filter((l) => l.to === 'room').length),
    ].join(' · ');
  }
  /** 방 하나를 한 줄로 */
  told(r: LightRowOf): string {
    const u = uiText;
    const say = (s: LightSum, name: string): string[] => [`${u(name)} ${this.percent(s, r.floor)}${s.want === undefined ? '' : ` (${u('바라는 몫')} ${this.want(s)} %)`}${s.state === 'short' ? ` · ${u('모자란 넓이')} ${this.short(s)} m²` : ''}`];
    return [...say(r.light, '빛 드는 창'), ...say(r.open, '열리는 창'), this.why(r)].filter(Boolean).join(' · ');
  }
  /** 창이 난 데 */
  to(l: LightLine): string {
    return l.to === 'out' ? uiText('바로 밖') : l.to === 'past' ? `${uiText('밖으로 볼 방:')} ${l.past.join(', ')}` : l.to === 'room' ? `${uiText('다른 방:')} ${l.past.join(', ')}` : l.past.length ? `${uiText('알 수 없음')} (${l.past.join(', ')})` : uiText('알 수 없음');
  }
  ways(l: LightLine): string {
    const { one, door } = this.pane(l).seen;
    return !one ? uiText('유리벽') : door ? uiText(((w) => (w ? SHARE_NAMES[w] : '밖으로 난 문'))(doorShare(one.said.operation))) : (one.said.ways ?? ['none' as const]).map((w) => uiText(WAY_NAMES[w])).join(' + ');
  }
  /** 창의 비고 */
  about(l: LightLine): string {
    return [...(l.twin ? [uiText('안팎으로 겹친 창이라 앞의 것과 함께 한 번만 셈')] : []), ...(this.pane(l).roof ? [uiText('천창')] : []), ...this.lacks(l.lacks), ...(l.inner ? [uiText('파일에는 바깥 창이 아니라고 적힘')] : [])].join(' · ');
  }

  notes(): string[] {
    const u = uiText;
    const { set, idle, site } = this.found;
    return [
      u('방으로 적힌 데만 보았습니다. 바라는 몫과 여는 법마다의 몫은 넣은 것이고, 어느 나라의 기준에 맞는지와 바람이 통하는지와 얼마나 밝은지는 말하지 않습니다.'),
      u('「≥」는 적어도의 값입니다. 모르는 것은 0에서 전체까지로 두어, 가장 작게 보아도 될 때만 된다고 하고 가장 크게 보아도 모자랄 때만 모자라다고 합니다.'),
      u(set.basis ? '빛 드는 넓이는 고른 넓이에서, 열리는 넓이는 창틀의 바깥에서 셈했습니다. 그 방의 벽면에 든 만큼만 셉니다.' : '빛 드는 넓이와 열리는 넓이를 모두 개구부에서 셈했습니다. 그 방의 벽면에 든 만큼만 셉니다.'),
      u('앞 건물과 처마의 그늘은 보지 않습니다. 해와 그늘의 표에서 봅니다.'),
      ...(set.rows?.length ? [] : [u('바라는 몫을 넣지 않아 모자란지 견주지 않았습니다.')]),
      ...(this.rows.some((r) => r.widen.length) ? [u('창을 넓히는 폭은 그 창 하나만 지금 높이와 여는 법 그대로 넓힐 때입니다. 벽에 그만한 자리가 있는지는 보지 않습니다.')] : []),
      ...(set.low !== undefined ? [u(`바닥에서 ${this.long(set.low)}까지의 유리는 빛 드는 넓이에서 뺐습니다.`)] : []),
      ...(idle.length ? [`${u('바라는 몫의 줄에 걸리지 않아 보지 않은 방:')} ${idle.map((i) => site.rooms[i]!.title).slice(0, 40).join(', ')}${idle.length > 40 ? ' …' : ''}`] : []),
      ...this.lost(),
      ...(site.outside ? [u(`밖의 공간으로 적힌 방 ${fmtCount(site.outside)}개는 방으로 세지 않았습니다.`)] : []),
      ...(site.loose ? [u(`어느 방의 벽에도 붙지 않아 세지 않은 창이 ${fmtCount(site.loose)}개 있습니다.`)] : []),
      ...(site.mute.length ? [`${u('해석 기능이 멈춰 넣지 못한 겹친 파일:')} ${site.mute.join(' · ')}`] : []),
    ];
  }
  /** 쓰이지 않은 줄들 */
  lost(): string[] {
    const { rows, joined, given } = this.found.lost;
    return [
      ...(rows.length ? [`${uiText('걸린 방이 없는 바라는 몫의 줄:')} ${rows.map((r) => r.rooms).join(' / ')}`] : []),
      ...(joined.length ? [`${uiText('문이나 트인 데로 이어진 데를 찾지 못해 묶지 않은 방:')} ${joined.map((r) => r.join(' + ')).join(' / ')}`] : []),
      ...(given.length ? [`${uiText('맞는 창이 없는 따로 적은 줄:')} ${given.join(' / ')}`] : []),
    ];
  }
  /** 두 판을 견줄 때: 방마다 */
  totals(): { key: string; name: string; text: string }[] {
    const used = new Map<string, number>();
    return this.rows.map((r) => {
      const name = [r.floors.map((f) => f?.name ?? '').join(', '), r.title].filter(Boolean).join(' · ');
      const n = (used.get(name) ?? 0) + 1;
      used.set(name, n);
      return { key: `${name} ${n}`, name, text: [`${uiText('빛 드는 창')} ${this.percent(r.light, r.floor)}`, `${uiText('열리는 창')} ${this.percent(r.open, r.floor)}`, this.state(r.state)].filter(Boolean).join(', ') };
    });
  }

  tables(): Table[] {
    const u = uiText;
    const { set } = this.found;
    const all = (n: number): string => u(`모두 ${fmtCount(n)}개`);
    const ranked = [...this.rows].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
    const lines = this.rows.flatMap((r) => r.lines);
    const cells = (s: LightSum, floor: number | null): string[] => [this.span(s.v), this.ratio(s, floor), this.want(s), this.short(s)];
    const room = (l: LightLine): string => this.found.site.rooms[this.pane(l).room]!.title;
    const floorOf = (l: LightLine): string => this.found.site.rooms[this.pane(l).room]!.room.floor?.name ?? '';
    return [
      {
        mark: u('방마다 창의 넓이와 몫'), count: all(ranked.length),
        heads: [u('방'), u('층'), `${u('바닥 넓이')} (m²)`, `${u('빛 드는 창')} (m²)`, `${u('빛 드는 창 ÷ 바닥')} (%)`, `${u('바라는 몫')} (%)`, `${u('모자란 넓이')} (m²)`, `${u('열리는 창')} (m²)`, `${u('열리는 창 ÷ 바닥')} (%)`, `${u('바라는 열림')} (%)`, `${u('모자란 열림')} (m²)`, u('결과'), u('비고')],
        rows: ranked.map((r) => [r.title, r.floors.map((f) => f?.name ?? '').join(', '), r.floor === null ? '-' : m2(r.floor), ...cells(r.light, r.floor), ...cells(r.open, r.floor), this.state(r.state), this.why(r)]),
      },
      ...(lines.length ? [{
        mark: u('창마다의 넓이'), count: all(this.counts.panes),
        heads: [u('번호'), u('창호표의 번호'), u('방'), u('층'), u('어디로 났는지'), `${u('개구부')} (m²)`, `${u('창틀의 바깥')} (m²)`, `${u('유리')} (m²)`, u('유리를 안 데'), u('여는 법'), `${u('열리는 몫')} (%)`, `${u('빛으로 센 넓이')} (m²)`, `${u('열림으로 센 넓이')} (m²)`, u('비고')],
        rows: lines.map((l) => [this.no(l), this.pane(l).seen.mark, room(l), floorOf(l), this.to(l), m2(l.hole), l.frame === undefined ? '' : m2(l.frame), l.glass ? this.span(l.glass) : '', l.glassBy ? u(BY_WORDS[l.glassBy]) : '', this.ways(l), l.to === 'room' || l.twin ? '' : this.span(l.share, (v) => fmtNum(Number((v * 100).toFixed(1)))), l.to === 'room' ? '' : this.span(l.light), l.to === 'room' ? '' : this.span(l.open), this.about(l)]),
      }] : []),
      {
        mark: u('셈한 조건'), count: '', heads: [u('무엇'), u('값')],
        rows: [
          [u('잴 넓이'), u(BASIS_WORDS[set.basis ?? 'hole'])],
          ...(set.rows ?? []).map((r) => [`${u('바라는 몫')}: ${r.rooms === '*' ? u('모든 방') : r.rooms}`, `${u('빛 드는 창')} ${r.light === undefined ? '-' : `${shareText(r.light)} %`} · ${u('열리는 창')} ${r.open === undefined ? '-' : `${shareText(r.open)} %`}`]),
          ...SHARES.filter((k) => set.doors || !(DOORS as readonly string[]).includes(k)).map((k) => [`${u(k === 'wall' ? '유리로 셀 몫' : '열린 것으로 셀 몫')}: ${u(SHARE_NAMES[k])}`, set.shares?.[k] === undefined ? u('몫이 비었음') : `${shareText(set.shares[k])} %`]),
          [`${u('열린 것으로 셀 몫')}: ${u('붙박이')}`, '0 %'],
          ...(set.given ?? []).map((g) => [`${u('따로 적은 창')}: ${g.what}`, [...(g.open === undefined ? [] : [`${u('열리는 몫')} ${shareText(g.open)} %`]), ...(g.glass === undefined ? [] : [`${u('유리')} ${shareText(g.glass)} %`])].join(' · ')]),
          [u('밖으로 난 문'), u(set.doors ? '유리와 열리는 넓이를 셈' : '세지 않음')],
          ...(set.roof === undefined ? [] : [[u('천창에 곱한 몫'), `${fmtNum(set.roof)}`]]), ...(set.through ? [[u('밖으로 볼 방'), set.through]] : []), ...(set.joined ?? []).map((p) => [u('이어진 것으로 본 방'), p.join(' + ')]),
        ],
      },
    ];
  }

  private get id(): ExpressId {
    const { site } = this.found;
    return site.rooms[this.rows[0]?.rooms[0] ?? 0]?.room.id ?? 0;
  }
  private cells(pen: Lettering, room: Room): Cell[] {
    const { id } = this;
    const { rooms } = this.found.site;
    const [first, ...rest] = this.tables().map((x) => tableCells([x], { id, layer: LAYER }, pen, room));
    const floors = [...new Map(this.rows.flatMap((r) => r.rooms.map((i) => rooms[i]!.room.floor)).map((f) => [f?.key ?? '', f])).values()].sort((a, b) => (a?.z ?? Infinity) - (b?.z ?? Infinity));
    const plans = floors.flatMap((f) => {
      const own = this.rows.flatMap((r) => r.rooms.filter((i) => (rooms[i]!.room.floor?.key ?? '') === (f?.key ?? '') && rooms[i]!.segs.length).map((i) => ({ r, i })));
      return own.length ? [kindCell({ id, layer: LAYER, plate: (...at: Parameters<typeof plaque>) => plaque(...at), heads: [], lines: [], rows: [], mark: `${f?.name ?? uiText('층 없음')} ${uiText('창의 평면')}`, count: uiText(`방 ${fmtCount(own.length)}개`), art: this.plan(f, own, pen) }, pen)] : [];
    });
    return [...first!, ...plans, ...rest.flat()];
  }
  /** 창이 놓인 자리: 벽의 창은 면을 따라 잰 두 끝, 천창은 둘레 */
  private bar({ seen, roof }: LightPane): V3[] {
    const { ring } = seen;
    if (roof) return ring.map((p) => spotOf(seen, p));
    const [x0, y0, x1] = boxOf(ring.flat());
    return [[x0, y0], [x1, y0]].map((p) => spotOf(seen, p as P2));
  }
  private readonly drawn = new Map<string, number[][]>();
  /** 층의 벽의 둘레: 창턱의 윗면을 나눈 선은 지운다. 축척마다 다시 셈하지 않는다 */
  private walls(key: string, solids: () => number[]): number[][] {
    const own = this.drawn.get(key) ?? ((segs) => loopsIn(toEnd(outlineOf([segs], (has) => has(0))) ?? segs))(solids());
    this.drawn.set(key, own);
    return own;
  }
  /** 층 하나의 평면 */
  private plan(floor: JoineryFloor | null, own: readonly { r: LightRowOf; i: number }[], pen: Lettering): KindCell['art'] {
    const { id, found: { site } } = this;
    const { rooms } = site;
    const t = DIM * pen.size;
    const loops = new Map(own.map(({ i }) => [i, loopsIn(rooms[i]!.segs)]));
    const key = floor?.key ?? '';
    const lines = own.flatMap(({ r }) => r.lines.filter((l) => !l.twin && (rooms[this.pane(l).room]!.room.floor?.key ?? '') === key)).filter((l, k, all) => all.indexOf(l) === k);
    const bars = new Map(lines.map((l) => [l, this.bar(this.pane(l))]));
    const [x0, y0, x1, y1] = boxOf([...own.flatMap(({ i }) => boxOf(rooms[i]!.segs) as number[]), ...[...bars.values()].flatMap((b) => b.flatMap((p) => [p[0], p[1]]))]);
    const pad = 4 * t;
    const base = own.reduce((m, { i }) => Math.min(m, rooms[i]!.room.shape!.bbox![2]!), Infinity);
    const walls = this.walls(key, () => site.solidIn(base, [x0 - 1, y0 - 1, x1 + 1, y1 + 1]));
    const states = ORDER.filter((s): s is LightState => s !== 'none' && own.some(({ r }) => r.state === s));
    const legend = [...states.map((s) => uiText(STATE_WORDS[s])), uiText('번호가 붙은 창과 천창'), uiText('방의 두 수: 빛 드는 창 ÷ 바닥 / 열리는 창 ÷ 바닥')];
    const say = (r: LightRowOf): string => [r.light, r.open].map((s) => this.percent(s, r.floor)).join(' / ');
    return {
      wide: Math.max(x1 - x0 + 2 * pad, (3.4 + legend.reduce((m, s) => Math.max(m, pen.wide(s)), 0)) * t), high: y1 - y0 + 2 * pad, below: (1.8 + 1.7 * legend.length) * t, over: 0,
      draw: (sheet, x, low, room): void => {
        const [dx, dy] = [x + (room - (x1 - x0)) / 2 - x0, low + pad - y0];
        const frame: Box = [x0 + dx - pad, y0 + dy - pad, x1 + dx + pad, y1 + dy + pad];
        type Sign = NonNullable<PlanCut['signs']>[number];
        const wall: Sign = { id, layer: 'IfcWall', lines: walls.flatMap((p) => clipped(p, dx, dy, frame)), texts: [] };
        const thin: Sign = { id, layer: LAYER, lines: [], texts: [] };
        const bold: Sign = { id, layer: LAYER, lines: [], texts: [], bold: true };
        const tags = new PlanTags(thin, frame, pen, t);
        const go = (l: readonly number[]): number[] => l.map((v, k) => v + (k % 2 ? dy : dx));
        const paint = (rings: readonly number[][], s: LightState): void => ((look) => void (sheet.fills ??= []).push({ id, layer: LAYER, regions: [rings.map((l) => [...l])], mat: uiText(STATE_WORDS[s]), look: { tone: look.tone, color: look.color, strokes: look.slope ? strokesIn(rings, look.slope, look.gap! * t) : [] } }))(LOOKS[s]);
        for (const { r, i } of own) {
          const rings = loops.get(i)!.map(go);
          if (r.state !== 'none') paint(rings, r.state);
          for (const p of rings) thin.lines.push({ points: p, closed: true });
        }
        for (const [l, bar] of bars) {
          const pts = go(bar.flatMap((p) => [p[0], p[1]]));
          bold.lines.push({ points: pts, closed: this.pane(l).roof });
          const [a, b, c, d] = boxOf(pts);
          tags.block([a - 0.2 * t, b - 0.2 * t, c + 0.2 * t, d + 0.2 * t]);
        }
        const told = new Set<string>();
        for (const [l] of [...bars].sort(([a], [b]) => Number(a.to === 'room') - Number(b.to === 'room'))) {
          const pts = go(bars.get(l)!.flatMap((p) => [p[0], p[1]]));
          const [a, b, c, d] = boxOf(pts);
          const mid: P2 = [(a + c) / 2, (b + d) / 2];
          const { n } = this.pane(l).seen.face;
          const flat = Math.hypot(n[0], n[1]);
          const [ux, uy] = this.pane(l).roof || flat < 1e-6 ? [0, 0] : [n[0] / flat, n[1] / flat];
          const no = this.no(l);
          // 두 방에 걸친 창의 번호는 한 번만
          if (told.has(no)) continue;
          told.add(no);
          const off = (Math.abs(ux) * pen.wide(no) + Math.abs(uy) * 1.2) * (t / 2) + 0.5 * t;
          // 벽의 두께를 건너 밖에, 자리가 없으면 방 안에
          const along = [0, 0.8, -0.8, 1.6, -1.6].map((k) => k * (Math.abs(uy) > Math.abs(ux) ? pen.wide(no) + 0.4 : 1.4) * t);
          tags.put(no, mid, ux || uy ? [0.35, 0.6, 0.9, -0.1, -0.35].flatMap((w) => along.map((k): P2 => [mid[0] + ux * (w > 0 ? w + off : w - off) - uy * k, mid[1] + uy * (w > 0 ? w + off : w - off) + ux * k])) : [mid, [mid[0], mid[1] + 1.4 * t], [mid[0], mid[1] - 1.4 * t]], l.to !== 'room');
        }
        for (const { r, i } of own) {
          const [name, two] = [rooms[i]!.title, say(r)];
          const rings = loops.get(i)!.map(go);
          const fits = (w: number, h: number): P2[] => roomy(rings, (w * t) / 2, h * t);
          const pair = fits(Math.max(pen.wide(name), pen.wide(two)), 1.5).map(([cx, cy]): [P2, P2] => [[cx, cy + 0.8 * t], [cx, cy - 0.8 * t]]).find(([a, b]) => tags.free(name, a) && tags.free(two, b));
          if (pair) {
            [name, two].forEach((text, k) => tags.put(text, pair[k]!, [pair[k]!], true));
            continue;
          }
          fits(pen.wide(name), 0.6).some((s) => tags.put(name, s, [s], false));
        }
        legend.forEach((text, i) => {
          const y = low - (1.1 + 1.7 * i) * t;
          const ring = [x, y - 0.5 * t, x + 2.2 * t, y - 0.5 * t, x + 2.2 * t, y + 0.5 * t, x, y + 0.5 * t];
          if (i < states.length) paint([ring], states[i]!), thin.lines.push({ points: ring, closed: true });
          else if (i === states.length) bold.lines.push({ points: [x, y, x + 2.2 * t, y], closed: false });
          const from = i > states.length ? x : x + 3 * t;
          thin.texts.push({ text, x: from + (pen.wide(text) * t) / 2, y, height: t, width: pen.wide(text) * t, left: true });
        });
        sheet.signs!.push(wall, thin, bold);
      },
    };
  }
  width(pen: Lettering): number {
    return widthFor(this.cells(pen, { w: Infinity, h: Infinity }), pen);
  }
  *lay(pen: Lettering, room: Room): Paced<PlanCut[] | null> {
    yield;
    return layCells(this.cells(pen, room), { id: this.id, layer: LAYER, notes: this.notes() }, this.unit.toMetre, pen, room);
  }
  /** CSV: 방마다 한 줄, 그 아래에 그 방의 창마다 한 줄. 구간은 가장 작을 때와 클 때를 두 칸에 */
  csv(): (string | number | null)[][] {
    const u = uiText;
    const { toMetre: k } = this.unit;
    const unit = ` (${isFoot(k) ? 'ft' : this.unit.name})`;
    const len = (v: number): number => Number((v / k).toFixed(Math.max(0, coordDecimals(k))));
    const size = (v: number | undefined | null): number | null => (v === undefined || v === null ? null : Number(v.toFixed(4)));
    const both = (s: Span): (number | null)[] => [size(s[0]), size(s[1])];
    const share = (v: number | undefined): number | null => (v === undefined ? null : Number((v * 100).toFixed(4)));
    const house = (f: JoineryFloor | null): [string, string] => [f?.house ?? '', !f ? '' : f.house && f.name.startsWith(`${f.house} · `) ? f.name.slice(f.house.length + 3) : f.name];
    const at = (p: Readonly<V3> | null): (number | null)[] => [0, 1, 2].map((i) => (p ? len(p[i]! + this.shift[i]!) : null));
    const { rooms } = this.found.site;
    const sum = (s: LightSum, floor: number | null): (number | null)[] => [...both(s.v), floor ? share(s.v[0] / floor) : null, floor ? share(s.v[1] / floor) : null, share(s.want), s.state === 'short' ? size(s.need! - s.v[1]) : null];
    return [
      [
        u('구분'), u('번호'), u('건물'), u('층'), u('방'), u('창호표의 번호'), u('어디로 났는지'), `${u('바닥 넓이')} (m²)`, `${u('개구부')} (m²)`, `${u('창틀의 바깥')} (m²)`, `${u('유리')} (m²)`, u('여는 법'), `${u('열리는 몫')} (%)`,
        ...(['빛 드는 창', '열리는 창'] as const).flatMap((w) => [`${u(w)} ${u('가장 작을 때')} (m²)`, `${u(w)} ${u('가장 클 때')} (m²)`, `${u(w)} ${u('가장 작을 때')} (%)`, `${u(w)} ${u('가장 클 때')} (%)`, `${u(w)}: ${u('바라는 몫')} (%)`, `${u(w)}: ${u('모자란 넓이')} (m²)`]), u('결과'), u('비고'), `X${unit}`, `Y${unit}`, `Z${unit}`,
      ],
      ...this.rows.flatMap((r): (string | number | null)[][] => {
        const [first] = r.rooms;
        const { room } = rooms[first!]!;
        const b = room.shape?.bbox;
        return [
          [u('방'), null, ...house(r.floors[0] ?? null), r.title, '', '', size(r.floor), null, null, null, '', null, ...sum(r.light, r.floor), ...sum(r.open, r.floor), this.state(r.state), this.why(r), ...at(b ? [(b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2, b[2]!] : null)],
          ...r.lines.map((l): (string | number | null)[] => {
            const p = this.pane(l);
            const own = rooms[p.room]!;
            const [x0, y0, x1, y1] = boxOf(p.seen.ring.flat());
            const exact = (s: Span | undefined): number | null => (s && s[1] - s[0] < 1e-9 ? s[1] : null);
            const counted = l.to !== 'room';
            return [u('창'), this.no(l), ...house(own.room.floor), own.title, p.seen.mark, this.to(l), null, size(l.hole), size(l.frame), size(exact(l.glass)), this.ways(l), counted && !l.twin ? share(exact(l.share) ?? undefined) : null, ...(counted ? both(l.light) : [null, null]), null, null, null, null, ...(counted ? both(l.open) : [null, null]), null, null, null, null, '', this.about(l), ...at(spotOf(p.seen, [(x0 + x1) / 2, (y0 + y1) / 2]))];
          }),
        ];
      }),
    ];
  }

  /** 모형에서 볼 요소들: 방의 창과 문 */
  near(r: LightRowOf): ExpressId[] {
    return [...new Set(r.lines.flatMap((l) => ((id) => (id === undefined ? [] : [id]))(this.pane(l).seen.id)))];
  }
  /** 방의 바닥을 결과의 색으로 */
  sheets(list: readonly LightRowOf[]): Mesh3d[] {
    const { rooms } = this.found.site;
    return list.flatMap((r) => r.rooms.flatMap((i) => ((b) => (b && rooms[i]!.segs.length ? patchesOf(loopsIn(rooms[i]!.segs)).flatMap((p, k) => laid(p.loops, b[2]! + 0.01, `light ${i} ${k}`, FACES[r.state] as unknown as Mesh3d['color'])) : []))(rooms[i]!.room.shape?.bbox)));
  }
  /** 방의 둘레와 센 창의 둘레를 선으로 */
  wires(list: readonly LightRowOf[]): Pick<LineSet3d, 'origin' | 'positions'> | null {
    const { rooms } = this.found.site;
    const all: V3[] = [];
    const round = (p: readonly V3[]): void => p.forEach((a, i) => all.push(a, p[(i + 1) % p.length]!));
    for (const r of list) {
      for (const i of r.rooms) ((b) => b && loopsIn(rooms[i]!.segs).forEach((p) => round(Array.from({ length: p.length / 2 }, (_, k): V3 => [p[k * 2]!, p[k * 2 + 1]!, b[2]! + 0.04]))))(rooms[i]!.room.shape?.bbox);
      for (const l of r.lines) if (l.to !== 'room' && !l.twin) ((p) => round(p.seen.ring.map((q) => spotOf(p.seen, q))))(this.pane(l));
      // 평면에서는 자른 높이 위의 창이 보이지 않는다: 바닥 위에도 창의 폭을 긋는다
      for (const l of r.lines) if (l.to !== 'room' && !l.twin && !this.pane(l).roof) ((b, z) => all.push(...b.map((p): V3 => [p[0], p[1], z])))(this.bar(this.pane(l)), (rooms[this.pane(l).room]!.room.shape!.bbox![2] ?? 0) + 0.06);
    }
    const [origin] = all;
    return origin ? { origin, positions: Float32Array.from(all.flatMap((p) => p.map((v, k) => v - origin[k]!))) } : null;
  }
  /** 이슈에 붙일 부재: 처음 연 파일의 것 */
  owner = (r: LightRowOf): ExpressId => r.rooms.map((i) => this.found.site.rooms[i]!.room.id).find((id) => !fileOf(id)) ?? 0;
  /** 줄의 상자(장면 m) */
  bounds(r: LightRowOf): number[] | null {
    const list = r.rooms.flatMap((i) => ((b) => (b ? [b] : []))(this.found.site.rooms[i]!.room.shape?.bbox));
    return list.length ? [0, 1, 2, 3, 4, 5].map((k) => list.reduce((m, b) => (k < 3 ? Math.min(m, b[k]!) : Math.max(m, b[k]!)), k < 3 ? Infinity : -Infinity)) : null;
  }
}
