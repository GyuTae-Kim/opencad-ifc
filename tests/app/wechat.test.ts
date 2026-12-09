// @vitest-environment jsdom
/**
 * 위챗 안 브라우저 알림 띠(opencad-site-kit/wechat): 위챗 UA면 시작 카드 맨 위에 띠, 위챗 밖·넣은 화면(iframe)이면 없음,
 * 닫으면 그 탭에서 다시 안 띄움, 화면 언어를 따라감, 모듈은 위챗 안에서만 나눠 받음(실행 확인 + 정적 감사).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isFramed } from 'opencad-site-kit/embed/app';
import { IfcApp } from '../../src/app/app';
import { ModelClient } from '../../src/app/client';
import { setScreenLanguage } from '../../src/app/screen';
import { FakeWorker, tick } from './fakes';

const WECHAT_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 MicroMessenger/8.0.47.2560 NetType/WIFI Language/zh_CN';

// 모듈을 처음 가져올 때 센다(파일 안 시험은 차례로 돈다 — 위챗 밖 시험을 먼저 둔다)
const loads = vi.hoisted(() => ({ wechat: 0 }));
vi.mock('opencad-site-kit/wechat', async (importOriginal) => {
  loads.wechat++;
  return importOriginal();
});
vi.mock('opencad-site-kit/embed/app', async (importOriginal) => ({ ...(await importOriginal<typeof import('opencad-site-kit/embed/app')>()), isFramed: vi.fn(() => false) }));

function mountApp(): { app: IfcApp; root: HTMLElement } {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app')!;
  const app = new IfcApp(root, { client: new ModelClient({ createModelWorker: () => new FakeWorker() }), noViewer: true });
  app.mount();
  return { app, root };
}

/** 띠 넣기가 끝날 때까지(모듈을 처음 받는 데 걸리는 시간이 환경마다 다르다) */
async function settle(app: IfcApp): Promise<void> {
  await app.weChatNoticeReady;
  await tick();
}

const notice = (root: HTMLElement): HTMLElement | null => root.querySelector('.opencad-wechat-notice');

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(isFramed).mockReturnValue(false);
});

afterEach(() => {
  vi.restoreAllMocks();
  setScreenLanguage('ko');
  sessionStorage.clear();
  document.body.innerHTML = '';
});

describe('WeChat notice', () => {
  it('stays away outside WeChat and does not even load the module', async () => {
    const { app, root } = mountApp();
    await settle(app);
    expect(notice(root)).toBeNull();
    expect(loads.wechat).toBe(0);
  });

  it('stays away inside a page that embeds the app (iframe), even in WeChat', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(WECHAT_UA);
    vi.mocked(isFramed).mockReturnValue(true);
    const { app, root } = mountApp();
    await settle(app);
    expect(notice(root)).toBeNull();
    expect(loads.wechat).toBe(0);
  });

  it('shows the bar at the top of the start card in WeChat, and closing keeps it away for the tab', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(WECHAT_UA);
    const { app, root } = mountApp();
    await settle(app);
    expect(loads.wechat).toBe(1);
    const bar = notice(root)!;
    expect(bar).not.toBeNull();
    const card = root.querySelector('.start-card')!;
    expect(card.firstElementChild).toBe(bar);
    // 파일 열기 단추 묶음보다 위
    expect(bar.compareDocumentPosition(card.querySelector('.dropzone')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.getAttribute('role')).toBe('note');
    expect(bar.lang).toBe('ko');
    expect(bar.getAttribute('translate')).toBe('no');
    expect(bar.textContent).toContain('브라우저에서 열기');
    expect(bar.querySelector('a')!.getAttribute('href')).toBe('https://gyutae-kim.github.io/opencad-dwgdxf/wechat/');
    bar.querySelector('button')!.click();
    expect(notice(root)).toBeNull();
    // 같은 탭에서 다시 열어도 띄우지 않는다
    const again = mountApp();
    await settle(again.app);
    expect(notice(again.root)).toBeNull();
  });

  it('follows the screen language and keeps the bar closed after a language change', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(WECHAT_UA);
    setScreenLanguage('zh-CN');
    const { app, root } = mountApp();
    await settle(app);
    expect(notice(root)!.lang).toBe('zh-CN');
    expect(notice(root)!.textContent).toContain('在浏览器打开');
    expect(notice(root)!.querySelector('a')!.getAttribute('href')).toBe('https://gyutae-kim.github.io/opencad-dwgdxf/wechat/zh-CN/');
    setScreenLanguage('de');
    root.dispatchEvent(new CustomEvent('languagechange', { detail: 'de' }));
    expect(root.querySelectorAll('.opencad-wechat-notice')).toHaveLength(1);
    expect(notice(root)!.lang).toBe('de');
    expect(notice(root)!.textContent).toContain('Im Browser öffnen');
    notice(root)!.querySelector('button')!.click();
    setScreenLanguage('en');
    root.dispatchEvent(new CustomEvent('languagechange', { detail: 'en' }));
    expect(notice(root)).toBeNull();
  });
});

describe('WeChat module audit', () => {
  it('loads opencad-site-kit/wechat only through a dynamic import behind the MicroMessenger check', () => {
    const roots = [join(import.meta.dirname, '../../src/app'), join(import.meta.dirname, '../../src/convert')];
    const uses: string[] = [];
    for (const dir of roots)
      for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
        const src = readFileSync(join(dir, f), 'utf8');
        for (const line of src.split('\n')) {
          if (!line.includes("'opencad-site-kit/wechat'") || /^\s*(\/\/|\*)/.test(line)) continue;
          // 형만 가져오기는 빌드에서 지워진다
          if (/^import type /.test(line) || line.includes("typeof import('opencad-site-kit/wechat')")) continue;
          uses.push(`${f}: ${line.trim()}`);
        }
      }
    expect(uses).toEqual(["app.ts: ({ weChatNotice: notice } = await import('opencad-site-kit/wechat'));"]);
    const app = readFileSync(join(roots[0]!, 'app.ts'), 'utf8');
    const guard = app.indexOf("if (isFramed() || !/MicroMessenger/i.test(navigator.userAgent)) return;");
    const load = app.indexOf("await import('opencad-site-kit/wechat')");
    expect(guard).toBeGreaterThan(0);
    expect(load).toBeGreaterThan(guard);
    expect(app.slice(guard, load)).not.toMatch(/\n {2}(private |async |[a-z]+\()/);
  });
});
