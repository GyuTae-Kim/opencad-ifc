/**
 * 차의 크기와 도는 정도와 둘 틈을 넣는 칸들(136차에 drivedlg.ts에서 옮김): 차의 길(135차)과 주차 칸(baydlg.ts)의 창이 같은 차를 쓴다. 넣은 값은 drivebook.ts
 *
 * - 틀린 칸은 쓰지 않고 까닭을 말한다. 다른 칸을 고쳐도 그 말이 남는다
 */
import { data, h } from './dom';
import { DRIVE_MUST, DRIVE_RANGE, type DriveNumber, type DriveSet } from './drivebook';
import { DRIVE_WORDS } from './drivesheet';
import { fmtCount, fmtNum, readNumber } from './format';
import type { PourUnit } from './pourbook';
import { uiText } from './screen';

/** 줄로 적는 칸 하나 */
export interface RowsField<T> {
  label: string;
  rows: number;
  /** 도움말의 id */
  help: string;
  hint: string;
  value: string;
  read(text: string): T[] | { line: number; why: string };
  put(list: T[]): void;
}
export abstract class CarDesk {
  readonly el = h('div', {});
  protected readonly told = h('p', { class: 'note', role: 'status' });
  private readonly wrong = new Map<string, string>();
  protected readonly small: { name: string; m: number };
  constructor(protected readonly car: DriveSet, protected readonly unit: PourUnit) {
    this.small = unit.m !== 1 ? { name: 'in', m: 0.0254 } : { name: 'mm', m: 1e-3 };
  }
  /** 바뀐 값을 기억하고 다시 셈한다. 기억하지 못했으면 false */
  protected abstract save(): boolean;
  /** 쓰지 않은 칸을 말한다 */
  protected refuse(label: string, why: string): void {
    this.wrong.set(label, why);
    this.told.replaceChildren(data([...this.wrong].reverse().map(([k, v]) => `${k} · ${v}`).join(' / ')));
  }
  protected keep(): void {
    if (!this.save()) this.told.textContent = uiText('값을 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
    else if (this.wrong.size) this.refuse(...[...this.wrong].at(-1)!);
    else this.told.textContent = '';
  }
  /** 글 칸 하나. put이 글을 주면 넣지 않은 까닭이다. Enter는 창의 저장이 아니라 이 칸을 마치는 것이다 */
  protected text(label: string, value: string, put: (v: string) => string, hint = '', tail = ''): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', placeholder: hint, value });
    let was = value;
    el.addEventListener('change', () => {
      const v = el.value.normalize('NFKC').trim();
      if (v === was) return;
      const bad = put(v);
      bad ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
      if (bad) return this.refuse(uiText(label), bad);
      this.wrong.delete(uiText(label));
      was = v;
      this.keep();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      el.dispatchEvent(new Event('change'));
    });
    return h('label', { class: 'field' }, h('span', {}, label), tail ? h('span', { class: 'limit' }, el, data(tail)) : el);
  }
  /** 수 칸 하나. k는 적는 단위가 몇인지, 범위는 적힌 단위로 말한다 */
  protected number(label: string, was: number | undefined, [k, tail]: readonly [number, string], [lo, hi]: readonly [number, number], put: (v: number | undefined) => void, hint = ''): HTMLElement {
    return this.text(label, was === undefined ? '' : String(Number((was / k).toFixed(3))), (v) => {
      const { v: got, note } = v ? readNumber(v, tail) : { v: undefined, note: '' };
      if (v && got === undefined) return uiText(note ?? '수로 넣어 주세요');
      if (got !== undefined && !(got * k >= lo - 1e-9 && got * k <= hi + 1e-9)) return uiText(`${fmtNum(Number((lo / k).toPrecision(4)))} 이상이고 ${fmtNum(Number((hi / k).toPrecision(4)))} 이하여야 합니다`);
      put(got === undefined ? undefined : Number((got * k).toPrecision(12)));
      return '';
    }, hint, tail);
  }
  private field(key: DriveNumber): HTMLElement {
    const { car, small } = this;
    const must = (DRIVE_MUST as readonly string[]).includes(key) || key === 'steer' || key === 'round' || key === 'track';
    return this.number(DRIVE_WORDS[key], car[key], key === 'steer' ? [1, '°'] : [small.m, small.name], DRIVE_RANGE[key], (v) => {
      if (v === undefined) delete car[key];
      else car[key] = v;
    }, must ? '' : uiText(key === 'arc' ? '가장 작게' : '비워 둠'));
  }
  protected skip(hint: string): HTMLElement {
    return this.text('없는 것으로 볼 것의 이름에 든 말', this.car.skip ?? '', (v) => {
      if (v) this.car.skip = v;
      else delete this.car.skip;
      return '';
    }, hint);
  }
  protected readonly group = (title: string, hint: string, open: boolean, ...own: HTMLElement[]): HTMLElement => h('details', { class: 'groups', ...(open ? { open: '' } : {}) }, h('summary', {}, title), ...(hint ? [h('p', { class: 'hint' }, hint)] : []), ...own);
  /** 차의 크기 · 도는 정도 · 둘 틈의 칸들. arc는 꺾는 데의 반지름도 */
  protected measures(arc: boolean, open = true): HTMLElement[] {
    const fields = (...keys: DriveNumber[]): HTMLElement => h('div', { class: 'mold-list' }, ...keys.map((k) => this.field(k)));
    return [
      this.group('차의 크기', '차의 제원표를 보고 넣으세요. 앱은 이 값들을 정하지 않습니다. 값은 이 브라우저에만 저장하고, 다른 파일에서도 씁니다.', open, fields('long', 'wide', 'mirror', 'high', 'base', 'front')),
      this.group('도는 정도', arc ? '꺾이는 각이나, 회전 반지름과 좌우 바퀴 사이 가운데 하나를 넣으세요. 둘 다 넣으면 덜 꺾는 쪽으로 봅니다. 꺾는 데를 도는 반지름은 앞바퀴 축의 가운데에서 잰 것이고, 비우면 이 차가 돌 수 있는 가장 작은 것입니다.' : '꺾이는 각이나, 회전 반지름과 좌우 바퀴 사이 가운데 하나를 넣으세요. 둘 다 넣으면 덜 꺾는 쪽으로 봅니다.', open, fields('steer', 'round', 'track', ...(arc ? ['arc' as const] : []))),
      this.group('둘 틈과 낮은 것', '문에서 뺄 값은 문틀과 연 문이 차지하는 만큼이고, 길이 문을 지날 때만 듭니다. 차의 바닥의 높이를 비우면 경사로의 꺾이는 데에서 배가 닿는지 보지 않습니다. 없으면 0을 넣으세요.', open, fields('side', 'over', 'jamb', 'lintel', 'belly')),
    ];
  }
  /** 여러 줄로 적는 칸. 돌려주는 것은 칸과, 다른 데(평면)에서 바꾼 줄을 적는 법이다 */
  protected rows<T>(f: RowsField<T>): { el: HTMLElement; write(text: string): void } {
    const el = h('textarea', { rows: f.rows, spellcheck: 'false', autocomplete: 'off', class: 'dew-rooms', 'aria-describedby': f.help, placeholder: f.hint });
    let was = (el.value = f.value);
    const calm = (): void => {
      el.removeAttribute('aria-invalid');
      this.wrong.delete(f.label);
      was = el.value;
    };
    el.addEventListener('change', () => {
      if (el.value === was) return;
      const got = f.read(el.value);
      if (!Array.isArray(got)) {
        el.setAttribute('aria-invalid', 'true');
        return this.refuse(f.label, `${uiText('읽지 못한 줄')} ${fmtCount(got.line)}: ${uiText(got.why)}`);
      }
      calm();
      f.put(got);
      this.keep();
    });
    return {
      el: h('label', { class: 'field tall' }, h('span', { translate: 'no' }, f.label), el),
      write: (text) => {
        // 평면에서 놓은 것이 줄에 적힌다: 읽지 못한 줄이 남아 있었으면 그 말도 거둔다
        el.value = text;
        calm();
      },
    };
  }
  /** 「이슈로 보내기」 단추 */
  protected sender(issue: () => Promise<string>): HTMLButtonElement {
    const send = h('button', { type: 'button', class: 'mini' }, '이슈로 보내기');
    send.addEventListener('click', () => {
      send.disabled = true;
      void issue().catch(() => '이슈로 보내지 못했습니다.').then((s) => {
        this.told.replaceChildren(h('span', {}, s));
        send.disabled = false;
      });
    });
    return send;
  }
}
