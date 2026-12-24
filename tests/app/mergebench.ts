/**
 * 「겹친 파일과 합쳐 IFC로 저장」 창만 떼어 모는 받침(64차). 파일마다의 합치기는 진짜 셈(mergeStep)이고, 앱과 3D 화면은 없다.
 * 같은 파일의 새 판을 짓도록 층·건물·대지의 GlobalId를 정해 줄 수 있고, 저장한 바이트가 늘 같도록 새로 짓는 GlobalId의 난수를 저장하는 동안 고정한다
 */
import { Blob as NodeBlob } from 'node:buffer';
import type { MergeSeat } from '../../src/contracts';
import type { MergeMemo } from '../../src/app/mergememo';
import { type MergeFile, mergeDialog } from '../../src/app/mergesave';
import { mergeStep } from '../../src/ifc/write/merge';
import { opened } from '../ifc/write/mergekit';
import { make, type Floor, type House, type Spec } from '../ifc/write/storeymake';
import { turn, until } from './fakes';

/** 이름표마다의 GlobalId */
export const guidFor = (mark: string): string => `2${mark.replace(/[^\w$]/g, '_').padStart(21, '0').slice(-21)}`;
/** 표로 지은 파일. ids는 대지·건물, 층(안의 층은 그 바깥 층 다음)의 차례로 GlobalId의 이름표다. 빈 글이면 지은 그대로다 */
export function issue(spec: Spec, ids: readonly string[] = []): string {
  const { text, halls, floors } = make(spec);
  const to = new Map([...halls, ...floors].flatMap((f, i): [string, string][] => (ids[i] ? [[f.guid, guidFor(ids[i])]] : [])));
  return text.replace(/'(\d{22})'/g, (all, g: string) => (to.has(g) ? `'${to.get(g)}'` : all));
}
export const floor = (name: string | null, z: number, more: Partial<Floor> = {}): Floor => ({ name, z, walls: 1, ...more });
/** 층의 [GlobalId의 이름표, 이름, 높이]로 지은 건물 하나짜리 파일 */
export function block(mark: number, house: string, floors: readonly (readonly [string, string | null, number, Partial<Floor>?])[], more: Partial<Spec> & { house?: Partial<House>; tag?: string } = {}): string {
  const { house: extra, tag = `f${mark}`, ...rest } = more;
  return issue({ mark, houses: [{ name: house, z: 0, floors: floors.map(([, name, z, f]) => floor(name, z, f)), ...extra }], ...rest }, [`${tag}site`, `${tag}house`, ...floors.map(([id]) => id && `${tag}${id}`)]);
}

export interface Laid {
  name: string;
  text: string;
  seat?: MergeSeat;
  far?: boolean;
}
type Opened = Awaited<ReturnType<typeof opened>>;
const HERE: MergeSeat = { c: 1, s: 0, at: [0, 0, 0] };
const all = <T extends HTMLElement>(q: string, at: ParentNode = document): T[] => [...at.querySelectorAll<T>(q)];
const seen = (el: Element | null | undefined): boolean => !!el && !el.closest('[hidden]');
const said = (el: Element | null | undefined): string => (seen(el) ? el!.textContent!.trim() : '');

/** 저장하는 동안 새로 짓는 GlobalId를 늘 같게 하고, 워커의 것처럼 바이트를 내주는 Blob을 쓴다(jsdom의 것에는 arrayBuffer가 없다) */
function steady(): () => void {
  let n = 1;
  const [own, blob] = [Object.getOwnPropertyDescriptor(crypto, 'getRandomValues'), globalThis.Blob];
  globalThis.Blob = NodeBlob as unknown as typeof Blob;
  Object.defineProperty(crypto, 'getRandomValues', { configurable: true, writable: true, value: (b: Uint8Array) => b.map((_, i) => ((b[i] = (n = (Math.imul(n, 1103515245) + 12345) >>> 0) >>> 16), b[i]!)) && b });
  return () => {
    globalThis.Blob = blob;
    if (own) Object.defineProperty(crypto, 'getRandomValues', own);
    else Reflect.deleteProperty(crypto, 'getRandomValues');
  };
}

export class Bench {
  memo: MergeMemo = {};
  alive = true;
  readonly saved: string[] = [];
  files: MergeFile[] = [];
  private serial = 0;
  private constructor(
    readonly name: string,
    private readonly first: Opened,
  ) {}

  static async of(first: Laid, ...later: Laid[]): Promise<Bench> {
    const b = new Bench(first.name, await opened(first.text));
    await b.lay(...later);
    return b;
  }
  async lay(...later: Laid[]): Promise<void> {
    for (const { name, text, seat = HERE, far = false } of later) {
      const { store, w } = await opened(text);
      this.files.push({ name, elements: 1, seat, moved: '', far, key: String(++this.serial), picks: new Map(), ask: async (step) => mergeStep(store, w, step) });
    }
  }
  drop(name: string): void {
    this.files = this.files.filter((f) => f.name !== name);
  }

  async open(): Promise<this> {
    mergeDialog({
      name: this.name,
      elements: 1,
      ask: async (step) => mergeStep(this.first.store, this.first.w, step),
      mapped: false,
      unit: { name: 'mm', toMetre: 0.001 },
      files: this.files,
      memo: this.memo,
      zip: false,
      alive: () => this.alive,
      save: async (blob) => {
        this.saved.push(new TextDecoder().decode(await blob.arrayBuffer()));
        return true;
      },
      open: () => undefined,
    });
    await this.ready();
    return this;
  }
  close(): void {
    this.body.querySelector<HTMLButtonElement>('.dlg-foot button')!.click();
  }
  /** 살피기와 간직하기가 끝날 때까지 */
  async ready(): Promise<void> {
    const [save, status] = [this.primary, this.body.querySelector('[role=status]')!];
    await until(() => !this.body.textContent!.includes('살펴보는 중') && (!save.disabled || !!status.textContent));
    for (let i = 0; i < 4; i++) await turn();
  }
  async save(): Promise<string> {
    const [n, undo] = [this.saved.length, steady()];
    try {
      this.primary.click();
      await until(() => this.saved.length > n && this.button('닫기'));
      await this.ready();
    } finally {
      undo();
    }
    return this.saved.at(-1)!;
  }

  get body(): HTMLElement {
    return document.querySelector<HTMLElement>('.merge-dlg')!;
  }
  get primary(): HTMLButtonElement {
    return this.body.querySelector<HTMLButtonElement>('button.primary')!;
  }
  /** 층 묶기와 건물·대지 묶기 */
  get join(): [boolean, boolean] {
    const [a, b] = all<HTMLInputElement>('.dlg-body > label input', this.body);
    return [a!.checked, b!.checked];
  }
  /** 같은 재질·분류·도면층은 하나로(65차) */
  get same(): boolean {
    return all<HTMLInputElement>('.dlg-body > label input', this.body)[2]!.checked;
  }
  async turn(which: 0 | 1 | 2): Promise<void> {
    all<HTMLInputElement>('.dlg-body > label input', this.body)[which]!.click();
    await this.ready();
  }
  /** 겹친 차례 i(0은 처음 연 파일)의 줄 */
  row(i: number): HTMLElement {
    return this.body.querySelector<HTMLElement>(`.merge-list > li:nth-child(${i + 1})`)!;
  }
  async take(i: number): Promise<void> {
    this.row(i).querySelector('input')!.click();
    await this.ready();
  }
  /** 고를 수 있는 층마다: 층의 글, 고른 것의 글, 까닭 */
  picks(i: number): string[][] {
    return all('.merge-picks li', this.row(i)).filter(seen).map((li) => [li.querySelector('span')!.textContent!, li.querySelector('select')?.selectedOptions[0]!.textContent ?? '×', ...all('.note', li).filter(seen).map((p) => p.textContent!)]);
  }
  async choose(i: number, name: string, to: string): Promise<void> {
    const select = all('.merge-picks li', this.row(i)).find((li) => seen(li) && li.querySelector('span')!.textContent!.startsWith(name))!.querySelector('select')!;
    select.dispatchEvent(new Event('focus'));
    select.value = to && [...select.options].find((o) => o.textContent!.startsWith(to) && !o.disabled)!.value;
    select.dispatchEvent(new Event('change'));
    await this.ready();
  }
  button(text: string, at: ParentNode = this.body): HTMLButtonElement | undefined {
    return all<HTMLButtonElement>('button', at).find((b) => b.textContent === text && seen(b));
  }
  async click(text: string, at?: ParentNode): Promise<void> {
    const b = this.button(text, at)!;
    b.focus();
    b.click();
    for (let i = 0; i < 4; i++) await turn();
    await this.ready();
  }
  /** 다시 쓴 짝을 말하는 위쪽 글 */
  get top(): string {
    return said(this.body.querySelector('.dlg-body > .merge-memo'));
  }
  /** 파일마다의 말(다시 쓰지 않은 짝의 목록은 빼고) */
  note(i: number): string[] {
    return all('.merge-memo p', this.row(i)).filter((p) => seen(p) && !p.closest('li li')).map((p) => p.textContent!);
  }
  /** 쓰지 않은 짝마다: 짝, 까닭들, 쓸 수 있으면 「쓰기」 */
  odd(i: number): string[][] {
    return all('.merge-memo li', this.row(i)).filter(seen).map((li) => [...all('p', li).filter((p) => !p.querySelector('button')).map((p) => p.textContent!), ...(this.button('이 짝 쓰기', li) ? ['쓰기'] : [])]);
  }
  /** k째 쓰지 않은 짝을 쓰거나 지운다 */
  async use(i: number, k: number, what = '이 짝 쓰기'): Promise<void> {
    this.button(what, all('.merge-memo li', this.row(i))[k]!)!.click();
    await this.ready();
  }
  get shelf(): string {
    return said(this.body.querySelector('.merge-shelf'));
  }
}
