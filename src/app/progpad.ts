/**
 * 진도를 적는 칸들(110차): 공종 · 누계 % · 한 날과 「적기」 · 「지우기」 · 「되돌리기」. 창(progdlg.ts)과 3D 보기 밑의 막대(progbar.ts)가 함께 쓴다. 적는 것은 progwork.ts.
 *
 * - 적는 것은 그날까지의 누계다. 이미 그만큼이거나 더 한 공종은 그대로이고 그 수를 말한다
 * - 공종은 지금 고른 부재들에 있는 재료만 고를 수 있다
 */
import { h } from './dom';
import { fmtCount, readNumber } from './format';
import { dayOf, dayText, type Day } from './plandays';
import { Records } from './progbook';
import type { ProgElement } from './progjobs';
import type { ProgWork } from './progwork';
import { uiText } from './screen';

/** 날 칸의 값. 비었거나 달력에 없는 날이면 undefined */
export function dayIn(el: HTMLInputElement): Day | undefined {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(el.value);
  return m ? dayOf(Number(m[1]), Number(m[2]), Number(m[3])) : undefined;
}
export class MarkPad {
  readonly el: HTMLElement;
  readonly told = h('p', { class: 'note', role: 'status' });
  private readonly work = h('select', {});
  private readonly pct = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: '100' });
  private readonly day: HTMLInputElement;
  private readonly put = h('button', { type: 'button', class: 'mini' });
  private readonly wipe = h('button', { type: 'button', class: 'mini' }, '표시 지우기');
  private readonly back = h('button', { type: 'button', class: 'mini' }, '되돌리기');
  constructor(private readonly own: ProgWork, private readonly targets: () => readonly ProgElement[], private readonly names: ReadonlyMap<string, string>, private readonly after: () => void, /** 적은 뒤에 고른 것을 푼다(3D의 막대): 고른 색이 새 색을 가린다 */ private readonly loose?: () => void) {
    this.day = h('input', { type: 'date', value: dayText(own.period.day) });
    this.put.addEventListener('click', () => this.say(false));
    this.wipe.addEventListener('click', () => this.say(true));
    this.back.addEventListener('click', () => {
      own.undo();
      this.told.textContent = '';
      this.done();
    });
    this.pct.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      this.say(false);
    });
    this.el = h('div', { class: 'prog-pad' },
      h('label', { class: 'field' }, h('span', {}, '재료'), this.work),
      h('label', { class: 'field' }, h('span', {}, '그날까지의 누계'), h('span', { class: 'limit' }, this.pct, h('span', { translate: 'no' }, '%'))),
      h('label', { class: 'field' }, h('span', {}, '한 날'), this.day),
      h('div', { class: 'acts' }, this.put, this.wipe, this.back), this.told);
    this.show();
  }
  /** 고른 부재가 바뀌었으면 고칠 수 있는 재료와 단추의 수를 다시 */
  show(): void {
    const list = this.targets();
    const was = this.work.value;
    const works = [...new Set(list.flatMap((e) => [...e.works.keys()]))].map((k): [string, string] => [k, this.names.get(k) ?? k]).sort((a, b) => (a[1] < b[1] ? -1 : 1));
    this.work.replaceChildren(h('option', { value: '' }, '모두'), ...works.map(([k, name]) => h('option', { value: k, translate: 'no' }, name)));
    this.work.value = works.some(([k]) => k === was) ? was : '';
    this.put.textContent = `부재 ${fmtCount(list.length)}개에 적기`;
    this.put.disabled = this.wipe.disabled = !list.length;
    this.back.disabled = !this.own.book.acts.length;
  }
  private done(): void {
    if (this.own.unsaved) this.told.textContent = '표시를 이 브라우저에 저장하지 못했습니다. 닫기 전에 표시를 파일로 저장하세요.';
    this.show();
    this.after();
  }
  private say(clear: boolean): void {
    const [list, day, work] = [this.targets(), dayIn(this.day), this.work.value];
    const { v, note } = clear ? { v: 0, note: '' } : readNumber(this.pct.value, '%');
    const bad = v === undefined ? note! : !clear && !(v > 0 && v <= 100) ? '0보다 크고 100 이하로 넣어 주세요' : day === undefined ? '한 날을 넣어 주세요' : '';
    v === undefined || (!clear && !(v > 0 && v <= 100)) ? this.pct.setAttribute('aria-invalid', 'true') : this.pct.removeAttribute('aria-invalid');
    if (bad || !list.length) return void (this.told.textContent = bad);
    const own = work ? list.filter((e) => e.works.has(work)) : list;
    const records = new Records(this.own.book.acts);
    const same = clear ? 0 : own.filter((e) => [...(work ? [work] : e.works.keys())].every((w) => records.done(e.key, w, day!) >= v!)).length;
    const n = fmtCount;
    const text = clear ? `부재 ${n(own.length)}개의 표시를 지웠습니다.` : same ? `부재 ${n(own.length)}개에 적었습니다. 그 가운데 ${n(same)}개는 이미 그만큼 하거나 더 한 것이라 그대로입니다.` : `부재 ${n(own.length)}개에 적었습니다.`;
    this.own.mark(own, { day: day!, work, pct: v!, clear });
    this.loose?.();
    this.told.textContent = uiText(text);
    this.done();
  }
}
