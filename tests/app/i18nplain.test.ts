// @vitest-environment jsdom
/**
 * 한국어(원문) 화면에서 받은 사전이 없는 동안 화면 번역층이 하는 일: 옮길 것이 없으니 바뀐 요소를 훑지 않고 링크의 주소만 본다(전에는 요소마다 속성 여섯과 글 마디를 모두 봤다).
 * 처음 다른 언어로 바꿀 때는 화면의 글을 모두 원문으로 보므로, 옮긴 화면과 되돌린 화면은 전과 같다.
 */
import { afterAll, expect, it } from 'vitest';
import { installLocalization } from '../../src/app/i18n';

const NAME = '언어 선택';
const root = document.createElement('div');
document.body.append(root);
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const make = (tag: string, text: string, title?: string): HTMLElement => {
  const el = document.createElement(tag);
  el.textContent = text;
  if (title) el.title = title;
  return el;
};
const until = async (ok: () => boolean): Promise<void> => {
  const end = Date.now() + 10_000;
  while (!ok() && Date.now() < end) await settle();
  expect(ok()).toBe(true);
};
const pick = async (label: string, code: string): Promise<void> => {
  const button = root.querySelector<HTMLButtonElement>('button[aria-controls]')!;
  if (button.getAttribute('aria-expanded') !== 'true') button.click();
  [...document.getElementById(button.getAttribute('aria-controls')!)!.querySelectorAll('button')].find((b) => b.textContent!.trim() === label)!.click();
  await until(() => document.documentElement.lang === code);
  await settle();
};

const old = Element.prototype.hasAttribute;
let stop: (() => void) | undefined;
afterAll(() => {
  Element.prototype.hasAttribute = old;
  stop?.();
  root.remove();
});

it('한국어 화면에서 더한 요소는 훑지 않고, 링크의 주소만 전처럼 온 주소로 쓴다', async () => {
  root.append(make('header', ''));
  stop = await installLocalization(root);
  const list = document.createElement('ul');
  for (let i = 0; i < 40; i++) list.append(make('li', `줄 ${i}`, NAME));
  const link = make('a', '도움말') as HTMLAnchorElement;
  link.setAttribute('href', './x?a=1');
  list.lastElementChild!.append(link);
  let seen = 0;
  Element.prototype.hasAttribute = function (this: Element, name: string): boolean {
    // 링크와 그 어버이는 본다(번역하지 않는 칸 안의 링크인지)
    if (list !== this && list.contains(this) && !this.contains(link)) seen++;
    return old.call(this, name);
  };
  root.append(list);
  await settle();
  list.firstElementChild!.setAttribute('title', '다른 말');
  list.children[1]!.firstChild!.nodeValue = '고친 줄';
  await settle();
  Element.prototype.hasAttribute = old;
  expect([seen, link.getAttribute('href')]).toEqual([0, new URL('./x?a=1', document.baseURI).href]);
  link.setAttribute('href', './y');
  await settle();
  expect(link.getAttribute('href')).toBe(new URL('./y', document.baseURI).href);
  list.remove();
});

it('다른 언어로 바꾸면 이미 있던 글과 떼어 둔 글이 옮겨지고, 한국어로 되돌리면 저마다의 원문이다', async () => {
  const shown = make('p', NAME, NAME);
  const away = make('p', NAME, NAME);
  root.append(shown, away);
  await settle();
  // 사전의 번역 글과 똑같은 글이 원문인 것(파일에서 온 영어 이름)
  const english = (await import('../../site/locales/en.json')).default as Record<string, string>;
  const own = make('p', english[NAME]!, english[NAME]);
  root.append(own);
  await settle();
  const said = (el: HTMLElement): string[] => [el.textContent!, el.title];
  await pick('English', 'en');
  expect([said(shown), said(own)]).toEqual([[english[NAME], english[NAME]], [english[NAME], english[NAME]]]);
  away.remove();
  await settle();
  root.append(away, make('p', NAME));
  await settle();
  expect([said(away), root.lastElementChild!.textContent]).toEqual([[english[NAME], english[NAME]], english[NAME]]);
  await pick('한국어', 'ko');
  expect([said(shown), said(away), said(own)]).toEqual([[NAME, NAME], [NAME, NAME], [english[NAME], english[NAME]]]);
});
