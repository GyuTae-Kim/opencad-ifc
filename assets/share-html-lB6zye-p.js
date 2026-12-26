const d="https://gyutae-kim.github.io/",A=["ko","en","ja","zh-CN","de"],O=["nc","ngc","gcode","gco","gc","g","tap","cnc","ncc","nc1","mpf","spf","eia","iso","anc","din","ptp","fnc","min","hnc","ncd","xpi","cut","h","i","mpr","pgi","xml"],a={dwgdxf:{path:"opencad-dwgdxf/",extensions:["dwg","dxf"],label:{ko:"OpenCAD DWG/DXF 캐드",en:"OpenCAD DWG/DXF CAD"}},step:{path:"opencad-step/",extensions:["step","stp","p21","stpz"],label:{ko:"OpenCAD STEP 뷰어",en:"OpenCAD STEP viewer"}},skp:{path:"opencad-skp/",extensions:["skp"],label:{ko:"OpenCAD SKP 뷰어",en:"OpenCAD SKP viewer"}},nc:{path:"opencad-nc/",extensions:O,label:{ko:"OpenCAD NC 뷰어",en:"OpenCAD NC viewer"}},ifc:{path:"opencad-ifc/",extensions:["ifc","ifczip"],label:{ko:"OpenCAD IFC 뷰어",en:"OpenCAD IFC viewer"}}},D=3e4,u=":host{display:block;position:relative;height:480px;min-height:200px;border:1px solid #8886;border-radius:6px;overflow:hidden;background:Canvas;color:CanvasText}iframe{display:block;width:100%;height:100%;border:0}p{margin:0;padding:16px;font:14px/1.5 system-ui,sans-serif}";let h=null;function v(n){if("adoptedStyleSheets"in n&&typeof CSSStyleSheet=="function")try{if(!h){const t=new CSSStyleSheet;t.replaceSync(u),h=t}n.adoptedStyleSheets=[h];return}catch{}const e=document.createElement("style");e.textContent=u,n.append(e)}function x(n){const e=Object.prototype.toString.call(n);return e==="[object Blob]"||e==="[object File]"}function f(n,e=a){const t=/\.([^./\\?#]+)$/.exec(String(n??""))?.[1]?.toLowerCase();return t?Object.keys(e).find(s=>e[s].extensions.includes(t))??null:null}function m(n,e=typeof document>"u"?"http://localhost/":document.baseURI){try{const t=new URL(n,e).pathname.split("/").pop()??"";try{return decodeURIComponent(t)}catch{return t}}catch{return""}}function C(n,{base:e=d,lang:t="ko",sample:s=!1}={},i=a,r=typeof document>"u"?"http://localhost/":document.baseURI){const o=i[n];if(!o)throw new Error(`Unknown OpenCAD app: ${n}`);const p=A.includes(t)&&t!=="ko"?`${t}/`:"",c=new URL(o.path+p,new URL(e||d,r));return s&&(c.search="sample"),c.href}const k=typeof HTMLElement>"u"?class{}:HTMLElement;class E extends k{static apps=a;static observedAttributes=["src","app","name","lang","base","sample","title","loading"];#e=null;#f="";#l=null;#t=!1;#m=[];#n=new Map;#D=0;#p=0;#r=null;#a=null;#g=null;#c=!1;#o=!1;#s=null;#A=e=>this.#x(e);constructor(){super(),v(this.attachShadow({mode:"open"}))}connectedCallback(){if(window.addEventListener("message",this.#A),this.#c=!0,!this.#o&&this.#S()){this.#v();return}this.#o=!0,this.#h()}disconnectedCallback(){this.#c=!1,window.removeEventListener("message",this.#A),this.#u(null,"disconnected",!1),this.#e?.remove(),this.#e=null,this.#l=null,clearTimeout(this.#p),this.#s?.disconnect(),this.#s=null}attributeChangedCallback(e,t,s){if(!(!this.#c||t===s)){if(e==="loading"){this.#S()||this.#y();return}(e==="src"||e==="name")&&(this.#a=null),!this.#h()&&((e==="src"||e==="name")&&this.#t&&this.#O(),e==="title"&&this.#e&&(this.#e.title=this.#C()))}}get app(){return this.#d()}set app(e){e==null||e===""?this.removeAttribute("app"):this.setAttribute("app",String(e))}get sample(){return this.hasAttribute("sample")}set sample(e){this.toggleAttribute("sample",!!e)}open(e,t){if(!x(e))return Promise.reject(new Error("bad-request"));const s=String(t??e.name??"").trim(),i=this.constructor.apps;if(!this.getAttribute("app")||!i[this.getAttribute("app")]){const p=f(s,i);if(!p)return this.#i("opencad-error",{id:null,code:"unsupported"}),Promise.reject(new Error("unsupported"));p!==this.#d()&&(this.#a=p,this.#r=this.getAttribute("src"),this.#h())}this.#y();const r=`f${++this.#D}`,o={type:"opencad:open",protocol:1,id:r,files:[{name:s||"file",data:e}]};return new Promise((p,c)=>{this.#n.set(r,{resolve:p,reject:c}),this.#t?this.#w(o):this.#m.push(o)})}#d(){const e=this.constructor.apps,t=this.getAttribute("app");if(t&&e[t])return t;if(this.#a)return this.#a;const s=this.getAttribute("src");return f(this.getAttribute("name")||(s?m(s):""),e)}#b(){const e=this.getAttribute("lang");return A.includes(e)?e:"ko"}#C(){const e=this.constructor.apps[this.#d()];return this.getAttribute("title")||(e?.label?.[this.#b()==="ko"?"ko":"en"]??"OpenCAD")}#S(){return this.getAttribute("loading")==="lazy"&&typeof IntersectionObserver=="function"}#v(){this.#s?.disconnect(),this.#s=new IntersectionObserver(e=>{e.some(t=>t.isIntersecting)&&this.#y()},{rootMargin:"200px"}),this.#s.observe(this)}#y(){this.#s?.disconnect(),this.#s=null,!this.#o&&(this.#o=!0,this.#c&&this.#h())}#h(){if(!this.#o)return!1;const e=this.#d();let t="";try{e&&(t=C(e,{base:this.getAttribute("base")||d,lang:this.#b(),sample:this.hasAttribute("sample")},this.constructor.apps))}catch{t=""}if(t===this.#l)return!1;if(this.#l&&this.#u(null,"replaced",!1),this.#l=t,this.#t=!1,clearTimeout(this.#p),this.#e?.remove(),this.#e=null,this.#g?.remove(),this.#g=null,!t){this.#r=null;const i=document.createElement("p");return i.setAttribute("part","message"),i.textContent=this.#b()==="ko"?"OpenCAD로 열 파일 형식을 알 수 없습니다. app 속성(dwgdxf·step·skp·nc·ifc)이나 파일 주소(src)를 주십시오.":"Unknown file type for OpenCAD. Set the app attribute (dwgdxf, step, skp, nc, ifc) or a file address (src).",this.shadowRoot.append(i),this.#g=i,this.#u(null,"unsupported",!0),!0}this.#a||(this.#r=null),this.#f=new URL(t).origin;const s=document.createElement("iframe");return s.title=this.#C(),s.allow="fullscreen; clipboard-write",s.addEventListener("load",()=>{this.#t||this.#w({type:"opencad:ping",protocol:1})}),s.src=t,this.shadowRoot.append(s),this.#e=s,this.#p=setTimeout(()=>{this.#t||this.#u(null,"timeout",!0)},D),!0}#w(e){try{this.#e?.contentWindow?.postMessage(e,this.#f)}catch{}}#x(e){if(!this.#e||e.source!==this.#e.contentWindow||e.origin!==this.#f)return;const t=e.data;if(!(!t||typeof t!="object"||t.protocol!==1||typeof t.type!="string")){if(t.type==="opencad:ready"){if(this.#t)return;this.#t=!0,clearTimeout(this.#p),this.#i("opencad-ready",{accept:Array.isArray(t.accept)?t.accept:null});for(const s of this.#m.splice(0))this.#w(s);this.#O()}else if(t.type==="opencad:done"){const s=typeof t.id=="string"?t.id:null;this.#n.get(s)?.resolve(),this.#n.delete(s),this.#i("opencad-done",{id:s})}else if(t.type==="opencad:error"){const s=typeof t.id=="string"?t.id:null,i=typeof t.code=="string"?t.code.slice(0,40):"open-failed";this.#n.get(s)?.reject(new Error(i)),this.#n.delete(s),this.#i("opencad-error",{id:s,code:i})}}}async#O(){const e=this.getAttribute("src");if(!e||this.#r===e||this.hasAttribute("sample"))return;this.#r=e;let t;try{const s=await fetch(new URL(e,document.baseURI),{credentials:"same-origin"});if(!s.ok)throw new Error(String(s.status));t=await s.blob()}catch{this.getAttribute("src")===e&&this.#i("opencad-error",{id:null,code:"fetch-failed"});return}this.getAttribute("src")===e&&this.open(t,this.getAttribute("name")||m(e)).catch(()=>{})}#u(e,t,s){for(const[i,r]of this.#n)e!==null&&i!==e||(r.reject(new Error(t)),this.#n.delete(i));this.#m.length=0,s&&this.#i("opencad-error",{id:e,code:t})}#i(e,t){this.dispatchEvent(new CustomEvent(e,{detail:t,bubbles:!0}))}}typeof customElements<"u"&&!customElements.get("opencad-viewer")&&customElements.define("opencad-viewer",E);const T=`/**
 * <opencad-viewer> — 내 웹페이지에 OpenCAD 앱(DWG·DXF 2D CAD, STEP·SketchUp·NC 3D 뷰어)을 넣는 요소. 의존 없는 한 파일, MIT.
 *
 *   <script type="module" src="https://cdn.jsdelivr.net/gh/GyuTae-Kim/opencad-site-kit@v0.3.3/embed/opencad-embed.js"><\/script>
 *   <opencad-viewer src="/models/bracket.step" style="height: 480px"></opencad-viewer>
 *
 * 속성
 * - src     이 페이지가 받아(fetch) 앱에 넘길 파일 주소. 이 페이지와 같은 출처이거나 CORS를 허용한 주소여야 한다. 앱은 이 주소를 부르지 않는다
 * - app     dwgdxf · step · skp · nc. 없으면 name·src의 확장자로 고른다
 * - name    앱에 보일 파일 이름(없으면 src 주소의 마지막 조각)
 * - lang    ko(기본) · en · ja · zh-CN · de
 * - base    앱들이 있는 곳(기본 https://gyutae-kim.github.io/). 앱을 직접 배포했으면 그 주소 — <base>opencad-step/ 꼴로 찾는다
 * - sample  파일 대신 그 앱의 예제를 연다(app과 함께)
 * - title   iframe의 접근성 이름
 * - loading lazy면 요소가 화면 가까이(200px) 올 때 앱을 띄운다(open()을 부르면 바로). 한 페이지에 여럿 넣을 때
 * 값     app(읽기: 지금 띄운 앱, 쓰기: app 속성) · sample(불리언) · lang · title — 속성과 같다(React 19·Vue가 속성 대신 넣는 곳)
 * 함수   open(file | blob, name?) → Promise<void> — 사용자가 고른 파일 등을 넘긴다(형식이 다르면 그 앱으로 바꾼다)
 * 이벤트 opencad-ready { accept } · opencad-done { id } · opencad-error { id, code }
 *        code: timeout(앱이 답하지 않음) · fetch-failed · unsupported · too-large · bad-request · open-failed
 *        (open()의 Promise는 그 밖에 replaced(다른 앱으로 바뀜)·disconnected(요소를 뺌)로도 끝난다)
 *
 * 파일은 이 페이지가 읽어 postMessage로 앱(iframe)에 넘기고, 답은 그 앱의 출처에서 온 것만 듣는다.
 * 약속은 opencad-site-kit/embed/app의 EMBED_PROTOCOL과 같다.
 */

export const EMBED_PROTOCOL = 1;
export const DEFAULT_BASE = 'https://gyutae-kim.github.io/';
export const LANGUAGES = ['ko', 'en', 'ja', 'zh-CN', 'de'];

const NC = ['nc', 'ngc', 'gcode', 'gco', 'gc', 'g', 'tap', 'cnc', 'ncc', 'nc1', 'mpf', 'spf', 'eia', 'iso', 'anc', 'din', 'ptp', 'fnc', 'min', 'hnc', 'ncd', 'xpi', 'cut', 'h', 'i', 'mpr', 'pgi', 'xml'];

/** 앱 이름 → base 아래 경로·여는 확장자·이름 */
export const APPS = {
  dwgdxf: { path: 'opencad-dwgdxf/', extensions: ['dwg', 'dxf'], label: { ko: 'OpenCAD DWG/DXF 캐드', en: 'OpenCAD DWG/DXF CAD' } },
  step: { path: 'opencad-step/', extensions: ['step', 'stp', 'p21', 'stpz'], label: { ko: 'OpenCAD STEP 뷰어', en: 'OpenCAD STEP viewer' } },
  skp: { path: 'opencad-skp/', extensions: ['skp'], label: { ko: 'OpenCAD SKP 뷰어', en: 'OpenCAD SKP viewer' } },
  nc: { path: 'opencad-nc/', extensions: NC, label: { ko: 'OpenCAD NC 뷰어', en: 'OpenCAD NC viewer' } },
  ifc: { path: 'opencad-ifc/', extensions: ['ifc', 'ifczip'], label: { ko: 'OpenCAD IFC 뷰어', en: 'OpenCAD IFC viewer' } },
};

const TIMEOUT_MS = 30_000;

const CSS = ':host{display:block;position:relative;height:480px;min-height:200px;border:1px solid #8886;border-radius:6px;overflow:hidden;background:Canvas;color:CanvasText}iframe{display:block;width:100%;height:100%;border:0}p{margin:0;padding:16px;font:14px/1.5 system-ui,sans-serif}';
let sharedSheet = null;

/**
 * 요소의 스타일. 만든 스타일시트(adoptedStyleSheets)는 CSP style-src에 걸리지 않아, 인라인 스타일을 막은 페이지에서도 크기가 맞는다.
 * 지원하지 않는 브라우저(Safari 16.3 이하 등)만 <style>을 넣는다
 */
function applyStyles(root) {
  if ('adoptedStyleSheets' in root && typeof CSSStyleSheet === 'function') {
    try {
      if (!sharedSheet) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(CSS);
        sharedSheet = sheet;
      }
      root.adoptedStyleSheets = [sharedSheet];
      return;
    } catch {
      /* 만들 수 없는 브라우저 */
    }
  }
  const style = document.createElement('style');
  style.textContent = CSS;
  root.append(style);
}

/** 다른 창(realm)에서 만든 Blob·File도 받게 instanceof 대신 꼬리표로 본다 */
function isBlob(value) {
  const tag = Object.prototype.toString.call(value);
  return tag === '[object Blob]' || tag === '[object File]';
}

/** 파일 이름의 확장자로 앱 이름(없으면 null) */
export function appForName(name, apps = APPS) {
  const ext = /\\.([^./\\\\?#]+)$/.exec(String(name ?? ''))?.[1]?.toLowerCase();
  if (!ext) return null;
  return Object.keys(apps).find((key) => apps[key].extensions.includes(ext)) ?? null;
}

/** 주소의 마지막 조각(파일 이름) */
export function fileNameOf(src, base = typeof document === 'undefined' ? 'http://localhost/' : document.baseURI) {
  try {
    const last = new URL(src, base).pathname.split('/').pop() ?? '';
    try {
      return decodeURIComponent(last);
    } catch {
      return last;
    }
  } catch {
    return '';
  }
}

/** 앱 iframe 주소 */
export function appUrl(app, { base = DEFAULT_BASE, lang = 'ko', sample = false } = {}, apps = APPS, documentBase = typeof document === 'undefined' ? 'http://localhost/' : document.baseURI) {
  const entry = apps[app];
  if (!entry) throw new Error(\`Unknown OpenCAD app: \${app}\`);
  const language = LANGUAGES.includes(lang) && lang !== 'ko' ? \`\${lang}/\` : '';
  const url = new URL(entry.path + language, new URL(base || DEFAULT_BASE, documentBase));
  if (sample) url.search = 'sample';
  return url.href;
}

const Base = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;

export class OpenCadViewer extends Base {
  /** 고를 수 있는 앱(직접 배포한 앱의 경로가 다르면 바꾼다) */
  static apps = APPS;
  static observedAttributes = ['src', 'app', 'name', 'lang', 'base', 'sample', 'title', 'loading'];

  #frame = null;
  #origin = '';
  /** 띄운 앱 주소(null = 아직 그리지 않음, '' = 열 앱 없음) */
  #url = null;
  #ready = false;
  #queue = [];
  #pending = new Map();
  #seq = 0;
  #timer = 0;
  #loadedSrc = null;
  #fileApp = null;
  #message = null;
  #started = false;
  /** 앱을 띄워도 되는지(loading="lazy"면 처음 화면 가까이 올 때까지 false) */
  #visible = false;
  #observer = null;
  #onMessage = (event) => this.#receive(event);

  constructor() {
    super();
    applyStyles(this.attachShadow({ mode: 'open' }));
  }

  connectedCallback() {
    window.addEventListener('message', this.#onMessage);
    this.#started = true;
    if (!this.#visible && this.#lazy()) {
      this.#watch();
      return;
    }
    this.#visible = true;
    this.#render();
  }

  disconnectedCallback() {
    this.#started = false;
    window.removeEventListener('message', this.#onMessage);
    this.#fail(null, 'disconnected', false);
    this.#frame?.remove();
    this.#frame = null;
    this.#url = null;
    clearTimeout(this.#timer);
    this.#observer?.disconnect();
    this.#observer = null;
  }

  attributeChangedCallback(name, before, after) {
    // 붙기 전(파서가 요소를 올리며 속성마다 부르는 때)에는 그리지 않는다 — connectedCallback이 모든 속성으로 한 번 그린다
    if (!this.#started || before === after) return;
    if (name === 'loading') {
      if (!this.#lazy()) this.#wake();
      return;
    }
    if (name === 'src' || name === 'name') this.#fileApp = null;
    if (this.#render()) return;
    if ((name === 'src' || name === 'name') && this.#ready) this.#loadSrc();
    if (name === 'title' && this.#frame) this.#frame.title = this.#title();
  }

  /** 열린 앱 이름 */
  get app() {
    return this.#app();
  }

  /** app 속성을 바꾼다(null·빈 값이면 지운다). React 19·Vue는 요소에 같은 이름의 값이 있으면 속성 대신 여기에 넣는다 */
  set app(value) {
    if (value === null || value === undefined || value === '') this.removeAttribute('app');
    else this.setAttribute('app', String(value));
  }

  /** sample 속성이 있는지. false를 넣으면 속성을 지운다(프레임워크가 false를 문자열 "false" 속성으로 남기지 않게) */
  get sample() {
    return this.hasAttribute('sample');
  }

  set sample(value) {
    this.toggleAttribute('sample', Boolean(value));
  }

  /** 파일(File·Blob)을 앱에 넘긴다. app 속성이 없고 형식이 다르면 그 형식의 앱으로 바꾼다 */
  open(file, name) {
    if (!isBlob(file)) return Promise.reject(new Error('bad-request'));
    const fileName = String(name ?? file.name ?? '').trim();
    const apps = this.constructor.apps;
    if (!this.getAttribute('app') || !apps[this.getAttribute('app')]) {
      const wanted = appForName(fileName, apps);
      if (!wanted) {
        this.#emit('opencad-error', { id: null, code: 'unsupported' });
        return Promise.reject(new Error('unsupported'));
      }
      if (wanted !== this.#app()) {
        this.#fileApp = wanted;
        // 새 앱에는 src를 다시 싣지 않는다 — 사용자가 고른 파일을 연다
        this.#loadedSrc = this.getAttribute('src');
        this.#render();
      }
    }
    // loading="lazy"로 아직 띄우지 않았으면 지금 띄운다
    this.#wake();
    const id = \`f\${++this.#seq}\`;
    const message = { type: 'opencad:open', protocol: EMBED_PROTOCOL, id, files: [{ name: fileName || 'file', data: file }] };
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      if (this.#ready) this.#post(message);
      else this.#queue.push(message);
    });
  }

  #app() {
    const apps = this.constructor.apps;
    const chosen = this.getAttribute('app');
    if (chosen && apps[chosen]) return chosen;
    if (this.#fileApp) return this.#fileApp;
    const src = this.getAttribute('src');
    return appForName(this.getAttribute('name') || (src ? fileNameOf(src) : ''), apps);
  }

  #lang() {
    const lang = this.getAttribute('lang');
    return LANGUAGES.includes(lang) ? lang : 'ko';
  }

  #title() {
    const app = this.constructor.apps[this.#app()];
    return this.getAttribute('title') || (app?.label?.[this.#lang() === 'ko' ? 'ko' : 'en'] ?? 'OpenCAD');
  }

  #lazy() {
    return this.getAttribute('loading') === 'lazy' && typeof IntersectionObserver === 'function';
  }

  /** 화면 가까이 오면 앱을 띄운다 */
  #watch() {
    this.#observer?.disconnect();
    this.#observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) this.#wake();
    }, { rootMargin: '200px' });
    this.#observer.observe(this);
  }

  /** 아직 띄우지 않은 앱을 띄운다 */
  #wake() {
    this.#observer?.disconnect();
    this.#observer = null;
    if (this.#visible) return;
    this.#visible = true;
    if (this.#started) this.#render();
  }

  /** 앱 주소가 바뀌었으면 iframe을 새로 띄우고 true */
  #render() {
    if (!this.#visible) return false;
    const app = this.#app();
    let url = '';
    try {
      if (app) url = appUrl(app, { base: this.getAttribute('base') || DEFAULT_BASE, lang: this.#lang(), sample: this.hasAttribute('sample') }, this.constructor.apps);
    } catch {
      url = '';
    }
    if (url === this.#url) return false;
    // 앞 앱에 넘기던 열기는 끝나지 않는다
    if (this.#url) this.#fail(null, 'replaced', false);
    this.#url = url;
    this.#ready = false;
    clearTimeout(this.#timer);
    this.#frame?.remove();
    this.#frame = null;
    this.#message?.remove();
    this.#message = null;
    if (!url) {
      this.#loadedSrc = null;
      const note = document.createElement('p');
      note.setAttribute('part', 'message');
      note.textContent = this.#lang() === 'ko' ? 'OpenCAD로 열 파일 형식을 알 수 없습니다. app 속성(dwgdxf·step·skp·nc·ifc)이나 파일 주소(src)를 주십시오.' : 'Unknown file type for OpenCAD. Set the app attribute (dwgdxf, step, skp, nc, ifc) or a file address (src).';
      this.shadowRoot.append(note);
      this.#message = note;
      this.#fail(null, 'unsupported', true);
      return true;
    }
    if (!this.#fileApp) this.#loadedSrc = null;
    this.#origin = new URL(url).origin;
    const frame = document.createElement('iframe');
    frame.title = this.#title();
    frame.allow = 'fullscreen; clipboard-write';
    frame.addEventListener('load', () => {
      if (!this.#ready) this.#post({ type: 'opencad:ping', protocol: EMBED_PROTOCOL });
    });
    frame.src = url;
    this.shadowRoot.append(frame);
    this.#frame = frame;
    this.#timer = setTimeout(() => {
      if (!this.#ready) this.#fail(null, 'timeout', true);
    }, TIMEOUT_MS);
    return true;
  }

  #post(message) {
    try {
      this.#frame?.contentWindow?.postMessage(message, this.#origin);
    } catch {
      /* 앱이 아직 없다 */
    }
  }

  #receive(event) {
    if (!this.#frame || event.source !== this.#frame.contentWindow || event.origin !== this.#origin) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.protocol !== EMBED_PROTOCOL || typeof data.type !== 'string') return;
    if (data.type === 'opencad:ready') {
      if (this.#ready) return;
      this.#ready = true;
      clearTimeout(this.#timer);
      this.#emit('opencad-ready', { accept: Array.isArray(data.accept) ? data.accept : null });
      for (const message of this.#queue.splice(0)) this.#post(message);
      this.#loadSrc();
    } else if (data.type === 'opencad:done') {
      const id = typeof data.id === 'string' ? data.id : null;
      this.#pending.get(id)?.resolve();
      this.#pending.delete(id);
      this.#emit('opencad-done', { id });
    } else if (data.type === 'opencad:error') {
      const id = typeof data.id === 'string' ? data.id : null;
      const code = typeof data.code === 'string' ? data.code.slice(0, 40) : 'open-failed';
      this.#pending.get(id)?.reject(new Error(code));
      this.#pending.delete(id);
      this.#emit('opencad-error', { id, code });
    }
  }

  async #loadSrc() {
    const src = this.getAttribute('src');
    if (!src || this.#loadedSrc === src || this.hasAttribute('sample')) return;
    this.#loadedSrc = src;
    let blob;
    try {
      const response = await fetch(new URL(src, document.baseURI), { credentials: 'same-origin' });
      if (!response.ok) throw new Error(String(response.status));
      blob = await response.blob();
    } catch {
      if (this.getAttribute('src') === src) this.#emit('opencad-error', { id: null, code: 'fetch-failed' });
      return;
    }
    if (this.getAttribute('src') !== src) return;
    // 결과는 opencad-done·opencad-error 이벤트로 알린다
    this.open(blob, this.getAttribute('name') || fileNameOf(src)).catch(() => {});
  }

  /** 기다리던 열기를 code로 끝낸다(emit이면 이벤트도) */
  #fail(id, code, emit) {
    for (const [key, waiter] of this.#pending) {
      if (id !== null && key !== id) continue;
      waiter.reject(new Error(code));
      this.#pending.delete(key);
    }
    this.#queue.length = 0;
    if (emit) this.#emit('opencad-error', { id, code });
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true }));
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('opencad-viewer')) customElements.define('opencad-viewer', OpenCadViewer);
`,L=200*1024*1024;class g extends Error{constructor(e){super(e),this.code=e,this.name="ShareHtmlError"}}const b={ko:{download:"원본 파일 받기",open:"{0} 열기",loading:"불러오는 중…",note:"OpenCAD로 만든 공유 파일입니다. 모형은 이 파일 안에 들어 있고, 보기 화면은 {0}에서 OpenCAD 앱을 불러와 이 브라우저 안에서 엽니다(파일은 서버로 보내지 않습니다).",decompress:"이 브라우저는 공유 파일을 풀지 못합니다. 최신 Chrome·Edge·Safari·Firefox로 여십시오.",load:"OpenCAD 앱을 불러오지 못했습니다. 인터넷 연결을 확인하십시오. 원본 파일은 「원본 파일 받기」로 받을 수 있습니다.",failed:"파일을 열지 못했습니다({0}). 원본 파일은 「원본 파일 받기」로 받을 수 있습니다.",noscript:"이 공유 파일은 JavaScript가 필요합니다."},en:{download:"Download original file",open:"Open {0}",loading:"Loading…",note:"A share file made with OpenCAD. The model is stored inside this file; the viewer loads the OpenCAD app from {0} and opens the model in this browser (the file is not uploaded).",decompress:"This browser cannot unpack the share file. Open it in a current Chrome, Edge, Safari or Firefox.",load:'Could not load the OpenCAD app. Check your internet connection. You can still get the original file with "Download original file".',failed:'Could not open the file ({0}). You can still get the original file with "Download original file".',noscript:"This share file needs JavaScript."},ja:{download:"元のファイルをダウンロード",open:"{0}を開く",loading:"読み込み中…",note:"OpenCAD で作成した共有ファイルです。モデルはこのファイルの中にあり、表示画面は {0} から OpenCAD アプリを読み込んでこのブラウザ内で開きます(ファイルはサーバーに送信されません)。",decompress:"このブラウザでは共有ファイルを展開できません。最新の Chrome・Edge・Safari・Firefox で開いてください。",load:"OpenCAD アプリを読み込めませんでした。インターネット接続を確認してください。元のファイルは「元のファイルをダウンロード」で入手できます。",failed:"ファイルを開けませんでした({0})。元のファイルは「元のファイルをダウンロード」で入手できます。",noscript:"この共有ファイルには JavaScript が必要です。"},"zh-CN":{download:"下载原始文件",open:"打开{0}",loading:"正在加载…",note:"这是用 OpenCAD 制作的分享文件。模型保存在此文件中，查看界面从 {0} 加载 OpenCAD 应用，并在此浏览器中打开(文件不会上传到服务器)。",decompress:"此浏览器无法解压分享文件。请使用最新版 Chrome、Edge、Safari 或 Firefox 打开。",load:"无法加载 OpenCAD 应用。请检查网络连接。仍可通过“下载原始文件”获取原始文件。",failed:"无法打开文件({0})。仍可通过“下载原始文件”获取原始文件。",noscript:"此分享文件需要 JavaScript。"},de:{download:"Originaldatei herunterladen",open:"{0} öffnen",loading:"Wird geladen …",note:"Mit OpenCAD erstellte Freigabedatei. Das Modell steckt in dieser Datei; die Ansicht lädt die OpenCAD-App von {0} und öffnet das Modell in diesem Browser (die Datei wird nicht hochgeladen).",decompress:"Dieser Browser kann die Freigabedatei nicht entpacken. Öffnen Sie sie in einem aktuellen Chrome, Edge, Safari oder Firefox.",load:"Die OpenCAD-App konnte nicht geladen werden. Prüfen Sie die Internetverbindung. Die Originaldatei erhalten Sie weiterhin über „Originaldatei herunterladen“.",failed:"Die Datei konnte nicht geöffnet werden ({0}). Die Originaldatei erhalten Sie weiterhin über „Originaldatei herunterladen“.",noscript:"Diese Freigabedatei benötigt JavaScript."}},U={dwgdxf:{ko:a.dwgdxf.label.ko,en:a.dwgdxf.label.en,ja:"OpenCAD DWG/DXF CAD","zh-CN":"OpenCAD DWG/DXF CAD",de:"OpenCAD DWG/DXF-CAD"},step:{ko:a.step.label.ko,en:a.step.label.en,ja:"OpenCAD STEPビューア","zh-CN":"OpenCAD STEP 查看器",de:"OpenCAD STEP-Viewer"},skp:{ko:a.skp.label.ko,en:a.skp.label.en,ja:"OpenCAD SKPビューア","zh-CN":"OpenCAD SKP 查看器",de:"OpenCAD SKP-Viewer"},nc:{ko:a.nc.label.ko,en:a.nc.label.en,ja:"OpenCAD NCビューア","zh-CN":"OpenCAD NC 查看器",de:"OpenCAD NC-Viewer"},ifc:{ko:a.ifc.label.ko,en:a.ifc.label.en,ja:"OpenCAD IFCビューア","zh-CN":"OpenCAD IFC 查看器",de:"OpenCAD IFC-Viewer"}},y=(n,e)=>n.replace("{0}",e);function l(n){return n.replace(/[&<>"']/g,e=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[e])}function w(n){return n.replace(/<\/(script)/gi,"<\\/$1").replace(/<!--/g,"<\\!--")}function M(n){return`${n.replace(/^.*[\\/]/,"").replace(/[\u0000-\u001f<>:"|?*]/g,"").trim()||"opencad-share"}.html`}async function P(n){return n instanceof Uint8Array?n:n instanceof ArrayBuffer?new Uint8Array(n):new Uint8Array(await n.arrayBuffer())}function B(n){const e=[];for(let s=0;s<n.length;s+=49152){const i=n.subarray(s,s+49152);let r="";for(let o=0;o<i.length;o+=8192)r+=String.fromCharCode(...i.subarray(o,o+8192));e.push(btoa(r))}return e.join("")}async function R(n){if(typeof CompressionStream!="function")return null;const e=new Blob([n]).stream().pipeThrough(new CompressionStream("gzip"));return new Uint8Array(await new Response(e).arrayBuffer())}function N(n){const e=n.lang&&n.lang in b?n.lang:"ko",t=b[e],s=U[n.app][e],i=n.base||d,r=new URL(C(n.app,{base:i,lang:e},void 0,i));r.searchParams.set("utm_source","opencad_share"),r.searchParams.set("utm_medium","html");const o=new URL(i).host,p=n.base&&n.base!==d?` base="${l(n.base)}"`:"",S=`const T = ${JSON.stringify({decompress:t.decompress,load:t.load,failed:t.failed})};
const box = document.getElementById('opencad-file');
const status = document.getElementById('opencad-status');
const viewer = document.querySelector('opencad-viewer');
const download = document.getElementById('opencad-download');
const say = (text) => { status.textContent = text; status.hidden = false; };
function bytes(text) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(text);
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
let file;
try {
  let blob = new Blob([bytes(box.textContent.trim())]);
  if (box.dataset.encoding === 'gzip') {
    if (typeof DecompressionStream !== 'function') throw new Error('decompress');
    blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
  }
  file = new File([blob], box.dataset.name, { type: 'application/octet-stream' });
  download.href = URL.createObjectURL(file);
  download.hidden = false;
} catch (error) {
  say(error && error.message === 'decompress' ? T.decompress : T.failed.replace('{0}', String((error && error.message) || error)));
}
if (file) {
  const open = () => viewer.open(file).then(() => { status.hidden = true; });
  await customElements.whenDefined('opencad-viewer');
  open().catch((error) => {
    const code = (error && error.message) || String(error);
    if (code === 'timeout') {
      say(T.load);
      viewer.addEventListener('opencad-ready', () => open().catch((again) => say(T.failed.replace('{0}', (again && again.message) || String(again)))), { once: true });
    } else say(T.failed.replace('{0}', code));
  });
}`;return`<!doctype html>
<html lang="${e}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="generator" content="OpenCAD share">
<title>${l(n.name)} — ${l(s)}</title>
<style>html,body{margin:0;height:100%}body{display:flex;flex-direction:column;font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;background:Canvas;color:CanvasText}header{display:flex;flex-wrap:wrap;gap:4px 16px;align-items:center;padding:8px 12px;border-bottom:1px solid #8886}header b{overflow-wrap:anywhere}a{color:LinkText}#opencad-status{margin:0;padding:8px 12px}opencad-viewer{flex:1 1 auto;height:auto;min-height:240px;border:0;border-radius:0}footer{padding:6px 12px;font-size:12px;opacity:.8;border-top:1px solid #8886}</style>
</head>
<body>
<header><b>${l(n.name)}</b><a id="opencad-download" download="${l(n.name)}" hidden>${l(t.download)}</a><a href="${l(r.href)}" target="_blank" rel="noopener">${l(y(t.open,s))}</a></header>
<p id="opencad-status" role="status">${l(t.loading)}</p>
<noscript><p>${l(t.noscript)}</p></noscript>
<opencad-viewer app="${n.app}" lang="${e}"${p}></opencad-viewer>
<footer>${l(y(t.note,o))}</footer>
<script type="text/plain" id="opencad-file" data-name="${l(n.name)}" data-encoding="${n.encoding}" data-size="${n.size}">${n.payload}<\/script>
<script type="module">${w(T)}<\/script>
<script type="module">${w(S)}<\/script>
</body>
</html>
`}async function F(n){const e=n.data instanceof Blob?n.data.size:n.data.byteLength;if(e===0)throw new g("empty");if(e>L)throw new g("too-large");const t=await P(n.data),s=await R(t),i=s&&s.byteLength<t.byteLength?s:null,r=N({app:n.app,name:n.name,lang:n.lang,base:n.base,payload:B(i??t),encoding:i?"gzip":"identity",size:t.byteLength});return new Blob([r],{type:"text/html;charset=utf-8"})}export{L as SHARE_HTML_MAX_BYTES,g as ShareHtmlError,F as shareHtml,M as shareHtmlName,N as shareHtmlText,B as toBase64};
//# sourceMappingURL=share-html-lB6zye-p.js.map
