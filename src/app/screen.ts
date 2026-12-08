/**
 * 화면 언어(번역층 i18n.ts가 정한다)와 DOM 밖 글 옮기기(CSV 머리·내려받기 이름·문서 제목 등).
 * 번역층을 세우기 전·시험에서는 한국어 그대로다.
 */
import { translate } from '../../site/i18n-core.mjs';

let language = 'ko';

export function setScreenLanguage(code: string): void {
  language = code || 'ko';
}

export function screenLanguage(): string {
  return language;
}

/** 앱이 쓴 한국어 글을 화면 언어로(사전에 없으면 그대로) */
export function uiText(ko: string): string {
  return language === 'ko' ? ko : translate(ko, language, true);
}
