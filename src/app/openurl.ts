/**
 * 파일 주소로 열기(opencad-site-kit/open-url 규칙)의 화면: 받지 않는 까닭 글, 다른 사이트 확인 창, 「주소로 열기」 대화 상자.
 * 받기와 열기는 app.ts(IfcApp.openUrl)가 한다. 글은 다른 OpenCAD 앱과 같은 공통 사양 그대로다.
 */
import { resolveOpenUrl, type OpenUrlRefusal, type OpenUrlTarget } from 'opencad-site-kit/open-url';
import { dialogFrame, h, openDialog } from './dom';

/** 받지 않은 까닭마다 알림 글 */
export const REFUSAL_TEXT: Record<OpenUrlRefusal, string> = {
  empty: '파일 주소를 넣어 주세요.',
  invalid: '파일 주소를 읽지 못했습니다. 주소를 확인해 주세요.',
  scheme: 'http·https 주소의 파일만 열 수 있습니다.',
  insecure: '다른 사이트의 파일은 https 주소만 열 수 있습니다.',
  credentials: '사용자 이름이나 암호가 든 주소는 열 수 없습니다.',
};

/** 넘겨진(redirect) 끝 주소가 규칙 밖일 때 */
export const REDIRECT_TEXT = '파일 주소가 다른 곳으로 넘겨져 받지 않았습니다.';

/** 다른 사이트에서 받지 못함(TypeError — 그 사이트의 읽기 막음(CORS)과 연결 끊김을 가를 수 없다) */
export function crossOriginFailText(host: string): string {
  return `${host}에서 파일을 받지 못했습니다. 그 사이트가 다른 사이트의 파일 읽기를 막았거나 인터넷 연결이 끊겼습니다. 파일을 내려받아 직접 여십시오.`;
}

/**
 * 다른 사이트 파일을 받기 전 확인 창(시작 주소 ?open=). 「열기」면 true, 「취소」·닫기·Esc면 false.
 * 주소는 전체를 고정폭으로 보이고 길면 줄을 바꾼다(가로로 넘치지 않게).
 */
export function confirmCrossOrigin(target: Pick<OpenUrlTarget, 'host' | 'url'>): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const answer = (ok: boolean): void => {
      if (answered) return;
      answered = true;
      resolve(ok);
    };
    const { dlg, body, foot, close } = dialogFrame('다른 사이트의 파일 열기', 'open-url-dlg', () => answer(false));
    body.append(
      h('p', {}, `${target.host}에서 파일을 받아 이 브라우저에서 엽니다. 파일은 OpenCAD 서버를 거치지 않지만, 그 사이트에는 이 기기의 인터넷 주소(IP)가 전해집니다.`),
      h('p', { class: 'url-full', translate: 'no', dir: 'ltr' }, target.url),
    );
    const no = h('button', { type: 'button' }, '취소');
    const ok = h('button', { type: 'button', class: 'primary' }, '열기');
    no.addEventListener('click', close);
    ok.addEventListener('click', () => {
      answer(true);
      close();
    });
    // showModal이 없는 환경(옛 브라우저)도 Esc로 닫는다(모달은 cancel 사건으로도 닫힌다)
    dlg.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      close();
    });
    foot.append(no, ok);
    openDialog(dlg);
    ok.focus();
  });
}

/**
 * 「주소로 열기」 대화 상자: 주소(type=url)를 넣고 「열기」(Enter). 규칙(resolveOpenUrl, base 기준)에 맞지 않으면 까닭을 상자 안에 보이고 둔다.
 * 맞으면 닫고 open(넣은 글)을 부른다 — 사용자가 직접 넣은 주소라 다른 사이트여도 확인 창을 다시 띄우지 않는다.
 */
export function addressDialog(base: string, open: (raw: string) => void): HTMLDialogElement {
  const { dlg, body, foot, close } = dialogFrame('주소로 열기', 'open-url-dlg');
  const input = h('input', { type: 'url', inputmode: 'url', autocomplete: 'url', spellcheck: 'false', placeholder: 'https://', 'aria-describedby': 'open-url-hint' });
  const msg = h('p', { class: 'form-error', role: 'alert' });
  body.append(
    h('label', { class: 'url-field' }, h('span', {}, '파일 주소'), input),
    h('p', { class: 'hint', id: 'open-url-hint' }, '.ifc·.ifczip 파일의 주소를 붙여 넣으세요. GitHub 파일 주소도 됩니다.'),
    msg,
  );
  const no = h('button', { type: 'button' }, '취소');
  const ok = h('button', { type: 'button', class: 'primary' }, '열기');
  const submit = (): void => {
    const target = resolveOpenUrl(input.value, base);
    if (!target.ok) {
      msg.textContent = REFUSAL_TEXT[target.reason];
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    const raw = input.value;
    close();
    open(raw);
  };
  no.addEventListener('click', close);
  ok.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    submit();
  });
  input.addEventListener('input', () => {
    if (!msg.textContent) return;
    msg.textContent = '';
    input.removeAttribute('aria-invalid');
  });
  foot.append(no, ok);
  openDialog(dlg);
  input.focus();
  return dlg;
}
