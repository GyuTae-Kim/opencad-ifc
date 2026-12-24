/**
 * 층과 건물·대지 직접 짝짓기(61·63차 — 「겹친 파일과 합쳐 IFC로 저장」 창의 파일마다): 이름이나 높이가 달라 저절로 묶이지 않는 층을 앞에 담은 어느 층과 묶을지 사람이 고른다.
 * 처음 값은 「묶지 않음」이고, 높이가 가까운 층을 위에 두기만 한다. 앞에 고른 짝을 간직한 것이 있으면 그것을 넣고 그렇다고 적는다(64차 — mergememo.ts). 건물·대지는 몇 안 되므로 이름과 자리가 같아 저절로 묶이는 것도 골라 둔 채로 보이고 「묶지 않음」으로 바꿀 수 있다. 고른 것은 겹친 파일이 쥐므로(MergePicks) 창을 닫고 자리를 다시 맞춰도 남는다.
 * 짝은 층의 열쇠(파일과 그 파일의 번호)로 적는다: 담는 파일이나 차례가 달라져도 다른 층을 가리키지 않는다. 묶는 셈은 src/ifc/write/storeys.ts
 */
import type { ExpressId, MergeLoose, MergePlace, MergeRank } from '../contracts';
import { data, h } from './dom';
import { fmtLength } from './format';

/** 고른 층의 열쇠(MergePlace.from. 빈 글이면 저절로 묶이는 것을 묶지 않기로 고른 것이다)와, 그 층이 든 파일을 담지 않는 동안 보일 이름 */
export interface MergePick {
  to: string;
  name: string;
  /** 건물이나 대지다 */
  hall?: boolean;
  /** 저절로 묶이는 것을 묶지 않기로 골랐으면 그 상대의 열쇠(64차) */
  rival?: string;
  /** 저절로 묶이는 다른 것이 있는데도 이것을 골랐다(64차) */
  over?: boolean;
}
export type MergePicks = Map<ExpressId, MergePick>;

/** 고를 것이 이보다 많으면 고르기 칸을 누를 때 채운다(층이 수백 개인 파일끼리에서 창이 멈추지 않게) */
const EAGER = 20_000;
export const STUCK = {
  inner: '층 안의 층이라 묶을 수 없습니다.',
  loose: '프로젝트에 이어지지 않아 묶을 수 없습니다.',
  shape: '층에 형상이 있어 묶을 수 없습니다.',
};
export const HALL = { ...STUCK, inner: '건물 안의 건물이나 대지 안의 대지라 묶을 수 없습니다.', shape: '형상이 있어 묶을 수 없습니다.' };
/** 고를 수 없는 앞의 층(MergeLevel.kind)과 그 까닭 */
const INNER: Record<MergeRank, (name: string) => string> = { storey: (name) => `${name} — 층 안의 층`, building: (name) => `${name} — 건물 안의 건물`, site: (name) => `${name} — 대지 안의 대지` };
const barredBy = ({ kind, rank }: MergePlace): ((name: string) => string) | undefined => (kind === '-' ? INNER[rank] : kind === '?' ? (name) => `${name} — 프로젝트에 이어지지 않음` : undefined);
/** 건물과 대지는 한 목록에 있으므로 이름 앞에 클래스를 적는다 */
export const CLASS: Record<MergeRank, string> = { site: 'IfcSite ', building: 'IfcBuilding ', storey: '' };
/** 열쇠의 파일 이름표 */
export const fileOf = (key: string): string => key.slice(0, key.lastIndexOf('#'));

/** 두 자리의 거리(m) */
const apartBy = (a: Pick<MergeLoose, 'z' | 'spot'>, b: Pick<MergeLoose, 'z' | 'spot'>): number => Math.hypot(a.z - b.z, ...[0, 1].map((i) => (a.spot?.[i] ?? NaN) - (b.spot?.[i] ?? NaN)));

interface Row {
  loose: MergeLoose;
  select?: HTMLSelectElement;
  fill: () => void;
  said: HTMLElement;
}

export class PlacePicks {
  readonly el = h('details', { class: 'merge-picks', hidden: true });
  private readonly count = h('summary', {});
  private readonly list = h('ul', { role: 'list' });
  private rows: Row[] = [];
  private seen = '';

  /** hall이면 건물·대지의 목록이고 아니면 층의 목록이다. names는 파일의 이름표마다의 파일 이름, unit은 처음 연 파일의 길이 단위 */
  constructor(
    private readonly hall: boolean,
    private readonly picks: MergePicks,
    private readonly names: ReadonlyMap<string, string>,
    private readonly unit: { name: string; toMetre: number },
    /** 고른 것이 바뀌었다 */
    private readonly changed: (id: ExpressId) => void,
    /** 간직한 것에서 넣은 짝인지 */
    private readonly kept: (id: ExpressId) => boolean = () => false,
  ) {
    this.el.open = [...picks.values()].some((p) => !!p.hall === hall);
    const hint = hall ? '요소는 제자리에 있고 드는 건물·대지만 바뀝니다. 괄호 안은 고를 것이 놓인 자리가 이것에서 떨어진 거리입니다.' : '요소는 제자리에 있고 드는 층만 바뀝니다. 괄호 안은 고를 층의 바닥이 이 층보다 얼마나 높은지(+) 낮은지(-)입니다.';
    this.el.append(this.count, h('p', { class: 'hint' }, hint), this.list);
  }

  /** 짝지을 수 있는 층들과 앞에 담은 층들 */
  show(both: readonly MergeLoose[], places: readonly MergePlace[]): void {
    const mine = ({ rank }: { rank: MergeRank }): boolean => (rank !== 'storey') === this.hall;
    const [loose, storeys] = [both.filter(mine), places.filter(mine)];
    this.el.hidden = !loose.length || !storeys.length;
    if (this.el.hidden) return;
    // 고르기만 바뀌었으면 칸을 그대로 두어 키보드 초점과 펼친 목록을 지킨다
    const seen = JSON.stringify([loose.map(({ id, name, z, spot, stuck, detail }) => [id, name, z, spot, stuck, detail]), storeys.map(({ from, z, spot }) => [from[0], z, spot])]);
    if (seen !== this.seen) {
      this.seen = seen;
      this.draw(loose, storeys);
    }
    const keys = new Map(storeys.flatMap((s) => s.from.map((key) => [key, s.from[0]!])));
    for (const [i, row] of this.rows.entries()) {
      const { to, failed, auto } = (row.loose = loose[i]!);
      const { select, said } = row;
      if (!select) continue;
      const pick = this.picks.get(row.loose.id);
      const now = to ?? (pick ? (keys.get(pick.to) ?? pick.to) : '');
      const away = !!pick?.to && !keys.has(pick.to);
      select.querySelector('[data-away]')?.remove();
      if (away && !to) select.options[0]!.after(h('option', { value: pick.to, translate: 'no', 'data-away': true }, pick.name));
      else if (now && ![...select.options].some((o) => o.value === now)) row.fill();
      select.value = now;
      said.textContent = failed ? `함께 옮길 수 없는 관계가 있어 고른 것과 묶지 않습니다(${failed}).` : away ? '고른 것이 든 파일을 담지 않아 묶지 않습니다.' : auto && !pick ? '이름과 자리가 같아 묶습니다. 같은 것이 아니면 「묶지 않음」을 고르세요.' : this.kept(row.loose.id) ? '앞에 고른 짝입니다.' : '';
      said.hidden = !said.textContent;
    }
  }

  lock(on: boolean): void {
    for (const { select } of this.rows) if (select) select.disabled = on;
  }

  private length(metres: number): string {
    // 셈의 끝자리를 턴다
    return Number.isFinite(metres) ? fmtLength(Number(metres.toFixed(6)), this.unit) : '?';
  }

  private draw(loose: readonly MergeLoose[], storeys: readonly MergePlace[]): void {
    const at = this.rows.find(({ select }) => select && select === document.activeElement)?.loose.id;
    const free = loose.filter((s) => !s.stuck).length;
    this.count.textContent = this.hall ? `건물·대지 직접 짝짓기(고를 수 있는 건물·대지 ${free}개)` : `층 직접 짝짓기(고를 수 있는 층 ${free}개)`;
    // 파일마다의 층. 건물이 여럿인 파일에서는 건물 이름도 적는다(건물에는 대지 이름)
    const files = new Map<string, MergePlace[]>();
    for (const s of storeys) (files.get(fileOf(s.from[0]!)) ?? files.set(fileOf(s.from[0]!), []).get(fileOf(s.from[0]!))!).push(s);
    const named = new Map<MergePlace, string>();
    for (const list of files.values()) {
      const several = new Set(list.map((s) => s.houseName).filter(Boolean)).size > 1;
      for (const s of list) named.set(s, [several ? s.houseName : '', s.label || s.from[0]!.slice(s.from[0]!.lastIndexOf('#'))].filter(Boolean).join(' · '));
    }
    const eager = free * storeys.length <= EAGER;
    this.rows = loose.map((s) => {
      const said = h('p', { class: 'note', hidden: true });
      if (s.stuck) {
        said.textContent = s.stuck === 'link' ? `옮길 수 없는 관계가 있어 묶을 수 없습니다(${s.detail ?? ''}).` : (this.hall ? HALL : STUCK)[s.stuck];
        said.hidden = false;
        return { loose: s, fill: () => undefined, said };
      }
      const select = h('select', {}, h('option', { value: '' }, '묶지 않음'));
      let full = false;
      const fill = (): void => {
        if (full) return;
        full = true;
        const was = select.value;
        for (const [key, list] of files) {
          // 고를 수 없는 층은 끝에, 나머지는 높이(건물·대지는 자리)가 가까운 차례로(모르는 높이는 그 뒤). 똑같이 가까우면 이름이 같은 것부터
          const gap = (x: MergePlace): number => Number((this.hall ? apartBy(x, s) : x.z - s.z).toFixed(6));
          const far = (x: MergePlace): number => (barredBy(x) ? 2e9 : Number.isFinite(gap(x)) ? Math.abs(gap(x)) : 1e9);
          const other = (x: MergePlace): number => +(x.label.toLowerCase() !== s.name.toLowerCase());
          const near = list.filter((x) => x.rank === s.rank).map((x) => ({ x, far: far(x), other: this.hall ? other(x) : 0 }));
          if (!near.length) continue;
          const group = h('optgroup', { label: this.names.get(key) ?? '' });
          for (const { x } of near.sort((a, b) => a.far - b.far || a.other - b.other)) {
            const [name, by] = [this.hall ? named.get(x)! : `${named.get(x)!} · ${this.length(x.z)}`, gap(x)];
            const barred = barredBy(x);
            if (barred) group.append(h('option', { value: x.from[0], disabled: true }, barred(name)));
            else group.append(h('option', { value: x.from[0], translate: 'no' }, Number.isFinite(by) ? `${name} (${by > 0 && !this.hall ? '+' : ''}${this.length(by)})` : name));
          }
          select.append(group);
        }
        select.value = was;
      };
      if (eager) fill();
      else for (const e of ['pointerdown', 'focus']) select.addEventListener(e, fill);
      select.addEventListener('change', () => {
        const x = storeys.find((t) => t.from[0] === select.value);
        const hall = this.hall ? { hall: true } : {};
        // 고르지 않았으면 저절로 묶였을 것
        const now = this.rows.find((r) => r.loose.id === s.id)?.loose;
        const rival = now?.rival ?? (now?.auto ? now.to : undefined);
        if (x) this.picks.set(s.id, { to: select.value, name: `${named.get(x)!} · ${this.names.get(fileOf(select.value)) ?? ''}`, ...hall, ...(rival && rival !== select.value ? { over: true } : {}) });
        // 저절로 묶이는 것은 고르지 않은 채로 두면 다시 묶이므로, 묶지 않기로 골랐다고 적는다
        else if (!select.value && now?.auto) this.picks.set(s.id, { to: '', name: '', ...hall, ...(rival ? { rival } : {}) });
        else if (!select.value) this.picks.delete(s.id);
        this.changed(s.id);
      });
      return { loose: s, select, fill, said };
    });
    this.list.replaceChildren(
      ...this.rows.map(({ loose: s, select, said }) => {
        const name = data(this.hall ? `${CLASS[s.rank]}${s.name || `#${s.id}`}` : `${s.name || `#${s.id}`} · ${this.length(s.z)}`);
        return h('li', {}, select ? h('label', { class: 'merge-pick' }, name, select) : name, said);
      }),
    );
    if (at !== undefined) this.rows.find((r) => r.loose.id === at)?.select?.focus({ preventScroll: true });
  }
}
