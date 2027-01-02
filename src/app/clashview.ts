/**
 * 오른쪽 패널의 「간섭」 탭(43차): 견줄 파일·요소·최소 깊이를 고르고, 실제로 겹친 짝을 깊은 것부터 보인다. 누르면 그 자리로 가서 두 요소를 색으로 가른다.
 * 45차: 「가까운 곳」을 고르면 겹치지 않고 정한 거리보다 가까운 짝을 가까운 것부터 보이고, 누르면 가장 가까운 두 점을 잇는 치수선도 그린다.
 * 앞에 저장한 CSV를 고르면 그것과 견준 갈래로 목록을 바꾼다(clashpast.ts). 견준 것도 CSV로 저장해 다음에 이어 쓰고, CSV에 적힌 살핌 표시는 눌러야 가져온다(46차).
 * 46차: 가까운 곳의 거리를 두 쪽의 요소마다 다르게 적어 한 번에 찾는다. 이슈로 적은 짝(이슈 설명의 두 GlobalId)을 알아본다.
 * 47차: 「관통 자리」를 고르면 관이 벽·바닥을 지나는 자리를 찾는다(목록은 passview.ts, 셈은 pass.ts). 견줄 파일·요소를 고르고 색으로 짚는 일이 같아 이 탭의 한 갈래로 둔다.
 * 48차: 견줄 파일에 구멍 요청이 있으면 관통 자리의 결과에서 요청의 목록도 본다(askview.ts).
 * 49차: 관통 자리와 구멍 요청도 앞에 저장한 CSV와 견준다. 견주는 셈과 읽기는 CSV를 고를 때 받는다(pasts.ts).
 * 62차: 겹친 짝의 부피와, 켜로 된 요소에서는 어느 켜와 얼마나 겹쳤는지를 잰다. 줄을 펼치거나 이슈로 적으면 그 짝만, 「겹친 부피 재기」를 누르면 보이는 짝을 모두(laplayers.ts — 처음 잴 때 받는다).
 * 셈은 clash.ts, 깊이는 clashgeom.ts, 거리는 gapgeom.ts. 앱에 손대는 일은 ClashHost로만. 탭을 열 때 나눠 받는다.
 */
import type { Viewer3d } from 'opencad-viewer3d';
import type { Rgba } from '../contracts';
import type { BcfTopic } from './bcf';
import { clashCsv, depthText, guidsOf, inTurns, KINDS, LEAST, named, PICKS, ruleText, runClashes, sizeText, viewRadius, WHYS, type ClashAsk, type ClashFile, type ClashResult, type ClashRow, type ClassPick, type FilePick, type Members, type MoreCells, type Rule } from './clash';
import { pastWho, saveSheet, type PassKit } from './askview';
import { aim, MOST } from './clashaim';
import { Cancelled } from './client';
import { finish, trianglesOf } from './clashgeom';
import type { Diff, Group, Past } from './clashpast';
import { NEAR_KEY, pairKey, SeenPairs, type SeenState } from './clashseen';
import { data, h } from './dom';
import { fmtCount, readNumber } from './format';
import { runPasses } from './pass';
import type { CrossedLayers, Into } from './laplayers';
import { hasVolume, lapSheet, lapText, layerNodes, LAYERS, NOT_DONE, partsLine, whyLine, type PairLap } from './laptext';
import type { PassPast } from './passpast';
import { PassList, type PassKeep } from './passview';
import { action, foldRow, longList, type ResultHost } from './results';
import { uiText } from './screen';
import { termsOf, type PassTerms, type Terms } from './terms';
import { cssColor } from './visibility';
import './clash.css';

/** 두 요소를 가르는 색(색을 가려 보기 어려운 눈에도 갈리는 주황과 파랑). 셋째는 구멍 요청(48차): 그 속의 관이 보이게 비치는 초록 */
const COLORS: readonly [Rgba, Rgba, Rgba] = [[0.93, 0.42, 0.05, 1], [0.1, 0.42, 0.88, 1], [0, 0.62, 0.45, 0.75]];

export interface ClashHost extends ResultHost {
  /** 견줄 파일들(첫 모형이 맨 앞). 형상을 아직 만들고 있으면 null */
  files(): ClashFile[] | null;
  /** 요소의 그물 id(겹친 파일은 k > 0). 걷은 파일이면 빈 목록 */
  meshesOf(k: number, id: number): readonly string[];
  /** 이 그물들을 색으로 가르고 나머지는 옅게 한다. null이면 끈다 */
  spot(colors: Map<string, Rgba> | null, legend?: HTMLElement): void;
  viewer(): Viewer3d | null;
  /** 측정하는 중인지. stop이면 끝낸다 */
  measuring(stop?: boolean): boolean;
  /** 연 BCF의 이슈들과, 그 하나를 이슈 탭에서 여는 일(46차) */
  issues(): readonly BcfTopic[];
  openIssue(t: BcfTopic): void;
}

/** 짝 열쇠 → 그 짝을 적은 이슈들: 「이슈로 적기」가 설명에 적는 두 요소의 GlobalId로 안다. 둘보다 적거나 많으면 어느 짝인지 몰라 뺀다 */
function issuesByPair(topics: readonly BcfTopic[]): Map<string, BcfTopic[]> {
  const by = new Map<string, BcfTopic[]>();
  for (const t of topics) {
    const ids = t.description.split(/[^\w$]+/).filter((x) => /^[0-3][\w$]{21}$/.test(x));
    const key = ids.length === 2 ? pairKey(ids[0], ids[1]) : null;
    if (key) (by.get(key) ?? by.set(key, []).get(key)!).push(t);
  }
  return by;
}

type Chip = 'cross' | 'in' | 'same' | 'gap' | 'touch';
const chipOf = (x: ClashRow): Chip => (x.kind === 'holds' ? 'in' : x.kind === 'sheet' ? 'cross' : x.kind);
const SHORT: Record<Chip, string> = { cross: '파고듦', in: '안에 듦', same: '같은 자리', gap: '떨어짐', touch: '맞닿음' };

/** 찾은 것에 따라 다른 화면 글: 겹친 곳과 가까운 곳(45차) */
interface Words {
  chips: [Chip, (n: string) => string][];
  found(n: string, pairs: string, least: string | null): string;
  none: string;
  usual: string;
  kept(n: string): string;
  left(n: string): string;
  also: string;
  open(n: string): string;
  blind: string;
  group: string;
  count(n: string): string;
  first: string;
  worse: string;
  mark: string;
  title: string;
}
const CLASH: Words = {
  chips: [
    ['cross', (n) => `파고듦 ${n}개`],
    ['in', (n) => `안에 듦 ${n}개`],
    ['same', (n) => `같은 자리 ${n}개`],
  ],
  found: (n, pairs) => `요소 ${n}개에서 부딪힌 짝 ${pairs}개`,
  none: '부딪힌 곳을 찾지 못했습니다.',
  usual: '당연한 겹침',
  kept: (n) => `당연한 겹침 ${n}개를 함께 보입니다.`,
  left: (n) => `당연한 겹침 ${n}개를 뺐습니다.`,
  also: '당연한 겹침도 보기',
  open: (n) => `닫히지 않은 형상 ${n}개는 안과 밖을 알 수 없어, 면이 뚫고 지나간 것만 찾았습니다.`,
  blind: '해석 기능이 멈춘 파일이라 요소의 관계를 읽지 못했습니다. 당연한 겹침이 섞여 있을 수 있습니다.',
  group: '요소마다 부딪힌 곳을 모읍니다. 짝은 두 요소에 모두 나옵니다',
  count: (n) => `부딪힌 곳 ${n}개`,
  first: '가장 깊은 것',
  worse: '살핀 뒤 깊어짐',
  mark: '이 짝을 살폈다고 표시합니다. 이 기기의 이 브라우저에만 저장하고, 더 깊어지면 다시 살필 것으로 봅니다',
  title: '간섭',
};
const NEAR: Words = {
  chips: [
    ['gap', (n) => `떨어짐 ${n}개`],
    ['touch', (n) => `맞닿음 ${n}개`],
  ],
  found: (n, pairs, least) => (least ? `요소 ${n}개에서 ${least}보다 가까운 짝 ${pairs}개` : `요소 ${n}개에서 정한 거리보다 가까운 짝 ${pairs}개`),
  none: '이보다 가까운 곳을 찾지 못했습니다.',
  usual: '당연히 가까움',
  kept: (n) => `당연히 가까운 짝 ${n}개를 함께 보입니다.`,
  left: (n) => `당연히 가까운 짝 ${n}개를 뺐습니다.`,
  also: '당연히 가까운 짝도 보기',
  open: (n) => `닫히지 않은 형상 ${n}개는 안과 밖을 알 수 없어, 속에 든 것도 면까지의 거리만 쟀습니다.`,
  blind: '해석 기능이 멈춘 파일이라 요소의 관계를 읽지 못했습니다. 당연히 가까운 짝이 섞여 있을 수 있습니다.',
  group: '요소마다 가까운 곳을 모읍니다. 짝은 두 요소에 모두 나옵니다',
  count: (n) => `가까운 곳 ${n}개`,
  first: '가장 가까운 것',
  worse: '살핀 뒤 가까워짐',
  mark: '이 짝을 살폈다고 표시합니다. 이 기기의 이 브라우저에만 저장하고, 더 가까워지면 다시 살필 것으로 봅니다',
  title: '떨어진 거리',
};
const wordsOf = (r: ClashResult): Words => (r.ask.gap ? NEAR : CLASH);
const mm = (m: number): string => String(Number((m * 1000).toFixed(3)));

/** 앞 결과와 견준 갈래의 이름과 뜻(45차) */
const TURNS: Record<Group, [chip: (n: string) => string, about: string]> = {
  new: [(n) => `새로 생김 ${n}개`, '앞 CSV에 없던 짝입니다.'],
  moved: [(n) => `달라짐 ${n}개`, '앞에도 있었고 깊이나 거리가 1 mm 이상 달라진 짝입니다.'],
  solved: [(n) => `풀림 ${n}개`, '두 요소가 모두 지금 파일에 있고, 같은 조건에서 이제 찾히지 않는 짝입니다.'],
  lapped: [(n) => `이제 겹침 ${n}개`, '앞에는 떨어져 있었는데 지금은 겹친 짝입니다. 깊이는 「겹친 곳」으로 찾으면 나옵니다.'],
  removed: [(n) => `요소가 지워짐 ${n}개`, '한쪽이나 두 쪽의 GlobalId가 지금 파일에 없는 짝입니다.'],
  closed: [(n) => `열지 않은 파일 ${n}개`, '지금 열지 않은 파일의 요소가 든 짝입니다. 그 파일을 겹치고 다시 찾으면 견줄 수 있습니다.'],
  unsure: [(n) => `알 수 없음 ${n}개`, '조건이 달라 한쪽에서 볼 수 없던 짝입니다. 까닭은 줄마다 적었습니다.'],
  same: [(n) => `그대로 ${n}개`, '앞과 같은 짝입니다. 깊이나 거리의 차이가 1 mm보다 작습니다.'],
};

/** 짝의 겹친 부피를 적어 두는 열쇠. 살핌 표시의 열쇠(GlobalId)와 섞이지 않는다 */
const lapKey = (x: Pick<ClashRow, 'a' | 'b'>): string => `lap ${x.a} ${x.b}`;
/** 겹친 부피를 재는 기능. 받지 못하면 null이고 다음에 다시 받는다 */
const lapPart = (): Promise<typeof import('./laplayers') | null> => import('./laplayers').catch(() => null);

const keyOf = (files: readonly ClashFile[]): string => files.map((f) => f.k).join();

export class ClashPanel {
  readonly el = h('div', { class: 'compare clash' });
  private result: ClashResult | null = null;
  /** 찾은 뒤에 모형이나 겹친 파일이 바뀌었다 */
  private stale = false;
  private running: { stop: boolean; edited: boolean } | null = null;
  private ask: ClashAsk = { files: 'across', classes: ['', ''], least: LEAST };
  /** 가까운 곳을 찾을지와 그 거리(m). 처음 값 50 mm는 스스로 정한 것이다 */
  private near = false;
  private gap = 0.05;
  /** 아직 찾은 것이 없을 때의 안내. 고른 것에 맞춘다 */
  private readonly intro = h('p', { class: 'empty' });
  /** 관통 자리를 찾을지와 찾은 것, 구멍의 여유(47차) */
  private through = false;
  private passes: PassList | null = null;
  private readonly spare: PassKeep = { spare: 0, join: null, asks: false, turn: 0 };
  /** 가까운 곳에서 폼의 첫 줄과 함께 찾을 다른 거리들(46차) */
  private more: readonly Rule[] = [];
  /** 규칙이 여럿인 결과에서 모든 요소의 겹친 곳을 보러 갔을 때, 돌아올 첫 줄의 요소 */
  private first: ClashAsk['classes'] | null = null;
  /** 이슈로 적은 짝(이슈가 바뀌면 비운다) */
  private noted: Map<string, BcfTopic[]> | null = null;
  private chip: Chip | null = null;
  /** 당연한 겹침도 보기 · 요소마다 묶기 */
  private natural = false;
  private grouped = false;
  /** 살핀 짝(이 기기에만 — 44차), 결과에 든 요소의 GlobalId, 살핀 것 숨기기, 짝마다 보이는 줄의 표시를 다시 쓰는 일 */
  private readonly seen = [new SeenPairs(), new SeenPairs(NEAR_KEY)] as const;
  private guids = new Map<number, string>();
  private unseen = false;
  private marks = new Map<string, (() => void)[]>();
  /** 지금 짚은 줄 */
  private lit: HTMLElement | null = null;
  /** 치수선을 그려 두었다 */
  private line = false;
  /** 폼을 그릴 때의 파일들(바뀌었는지 가린다) */
  private drawn = '';
  /** 견줄 앞 결과(CSV)와 견준 것, 보고 있는 갈래. twice는 한 파일에서 두 요소가 함께 쓰는 GlobalId */
  private past: Past | PassPast | null = null;
  private diff: Diff | null = null;
  /** 앞 결과를 읽고 견주는 기능. CSV를 처음 고를 때 받는다 */
  private pasts: typeof import('./pasts') | null = null;
  private group: Group = 'new';
  private twice = new Set<string>();
  /** 겹친 부피를 잰 짝(재지 못했으면 null)과, 찾을 때의 파일마다의 자리(그 뒤에 옮겨도 찾은 것과 같은 자리에서 잰다) */
  private laps = new Map<string, PairLap | null>();
  private intos: Into[] = [];
  private crossed: CrossedLayers | null = null;
  /** 보이는 짝을 모두 재는 일과 그 진행. asked면 「겹친 부피 재기」를 눌러 CSV에도 적는다 */
  private lapping: { stop: boolean; at: number } | null = null;
  private asked = false;
  private readonly input = h('input', { type: 'file', accept: '.csv,.txt,text/csv', hidden: true, 'aria-hidden': 'true', tabindex: -1 });

  constructor(private readonly host: ClashHost) {
    this.input.addEventListener('change', () => {
      const f = this.input.files?.[0];
      this.input.value = '';
      if (f) void this.open(f);
    });
    this.draw();
  }

  /** 모형을 닫을 때 */
  close(): void {
    this.stop();
    this.unlap();
    this.result = this.past = this.diff = this.passes = null;
    this.ask = { ...this.ask, files: 'across' };
    this.draw();
  }

  /** 모형을 고쳤거나 겹친 파일이 바뀌었을 때 */
  changed(): void {
    if (this.running) {
      this.running.edited = true;
      return;
    }
    const now = this.host.files() ?? [];
    const has = (k: number): boolean => now.some((x) => x.k === k);
    // 이미 바뀌었다고 알린 뒤라면 고칠 때마다 목록을 새로 그려 펼친 줄과 굴린 자리를 잃게 하지 않는다
    const found = (): Members | undefined => this.result ?? this.passes?.r;
    if (keyOf(now) === this.drawn && (this.stale || !found())) return;
    // 결과에 든 파일을 걷었으면 그 줄들은 가리킬 것이 없다
    if (found()?.files.some((f) => !has(f.k))) {
      this.host.spot(null);
      this.unlap();
      this.result = this.diff = this.passes = null;
    }
    if (typeof this.ask.files !== 'string' && !this.ask.files.every(has)) this.ask = { ...this.ask, files: 'across' };
    this.stale = !!found();
    this.draw();
  }

  /** 이슈를 더하거나 고치거나 BCF를 열고 닫았을 때 */
  issued(): void {
    this.noted = null;
    for (const list of this.marks.values()) for (const write of list) write();
  }

  private issuesOf(key: string | null): readonly BcfTopic[] {
    this.noted ??= issuesByPair(this.host.issues());
    return (key && this.noted.get(key)) || [];
  }

  /** 3D의 강조가 꺼졌을 때(앱도 숨기기·색칠·Esc로 끈다) */
  unlit(): void {
    this.lit?.classList.remove('on');
    this.lit = null;
    // 그사이 측정을 시작했으면 치수선은 이미 걷혔고, 덧그림은 측정 도구의 것이다
    if (this.line && !this.host.measuring()) this.host.viewer()?.setAnnotations(null);
    this.line = false;
  }

  private stop(): void {
    if (this.running) this.running.stop = true;
    this.running = null;
  }

  /** 찾기를 끝내고(취소·실패 포함) 다시 그린다. 초점이 없어질 「취소」에 있었으면 찾기 단추로 */
  private finish(): void {
    const had = this.el.contains(document.activeElement);
    this.stop();
    this.draw();
    if (had) this.el.querySelector<HTMLElement>('.clash-go')?.focus();
  }

  /** 진행 막대와 「취소」 */
  private busy(text: string): { job: { stop: boolean; edited: boolean }; bar: HTMLProgressElement } {
    this.stop();
    this.host.spot(null);
    const job = (this.running = { stop: false, edited: false });
    const bar = h('progress', { max: 1, value: 0, 'aria-label': '간섭 찾기 진행' });
    const cancel = action('취소', () => this.finish());
    this.el.replaceChildren(h('div', { class: 'compare-run' }, h('span', { role: 'status' }, text), bar, cancel));
    cancel.focus();
    return { job, bar };
  }

  /** 폼에 고른 것을 찾는다 */
  private async run(ask: ClashAsk): Promise<void> {
    const files = this.host.files();
    if (!files) {
      this.host.notify('info', '형상을 다 만든 뒤에 찾을 수 있습니다.');
      return;
    }
    const { through } = this;
    const { job, bar } = this.busy(through ? '관통 자리를 찾는 중' : '간섭을 찾는 중');
    if (ask.files === 'across' && files.length < 2) ask = { ...ask, files: 'within' };
    const [progress, stopped] = [(f: number): void => void (bar.value = f), (): boolean => job.stop];
    const intos = files.map((f) => f.place?.().into);
    try {
      if (through) {
        const r = await runPasses(files, ask, progress, stopped);
        if (job.stop || !r) return;
        this.unlap(intos);
        this.result = this.diff = null;
        this.passes = new PassList(r, this.kit(), this.spare);
        this.stale = false;
        await this.versus(job);
        if (job.stop) return;
      } else {
        const r = await runClashes(files, ask, progress, stopped);
        if (job.stop || !r) return;
        const guids = await this.known(r);
        if (job.stop) return;
        this.guids = guids;
        this.unlap(intos);
        this.result = r;
        this.diff = this.passes = null;
        this.stale = false;
        this.chip = null;
        await this.versus(job);
        if (job.stop) return;
      }
      this.finish();
      // 찾는 동안 고쳤거나 겹친 파일을 걷었다
      if (job.edited) this.changed();
    } catch (e) {
      if (job.stop) return;
      this.finish();
      this.host.notify('error', e instanceof RangeError ? '메모리가 모자라 간섭을 끝까지 찾지 못했습니다. 견줄 파일이나 클래스를 좁혀 주세요.' : '간섭을 찾지 못했습니다.');
    }
  }

  /** 부딪힌 요소의 GlobalId. 한 파일의 두 요소가 같은 것을 쓰면 어느 것인지 가릴 수 없어 뺀다 */
  private async known(r: ClashResult): Promise<Map<number, string>> {
    const ids = new Set<number>();
    for (let i = 0; i < r.count; i++) ids.add(r.row(i).a).add(r.row(i).b);
    const guids = await guidsOf(r, ids);
    const owner = new Map<string, number>();
    const twice: number[] = [];
    for (const [e, guid] of guids) {
      const key = `${r.file[e]} ${guid}`;
      const first = owner.get(key);
      if (first === undefined) owner.set(key, e);
      else twice.push(first, e);
    }
    this.twice = new Set(twice.map((e) => guids.get(e)!));
    for (const e of twice) guids.set(e, '');
    return guids;
  }

  /**
   * 앞에 저장한 CSV를 읽는다. 지금 결과와 견줄 수 있으면 바로 견주고, 결과가 없으면 그 CSV의 조건으로 찾는다. 겹친 곳과 가까운 곳은 한 칸만 다른 것이라 서로 다르면 다시 찾지만,
   * 관통 자리와 간섭은 찾는 것이 달라 결과를 그대로 두고 무엇이 다른지 말한다(other)
   */
  private async open(file: File): Promise<void> {
    const { job } = this.busy('앞 결과를 읽는 중');
    const pasts = (this.pasts ??= await import('./pasts').catch(() => null));
    if (job.stop) return;
    if (!pasts) {
      this.finish();
      this.host.notify('error', '비교 기능을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.');
      return;
    }
    try {
      const bytes = await this.host.read(file);
      const past = job.stop ? null : await inTurns(pasts.readPast(file.name, bytes), () => undefined, () => job.stop);
      if (!past) return;
      this.past = past;
      this.diff = null;
      const found = this.stale ? null : (this.passes ?? this.result);
      if (found && (found === this.passes || 'find' in past || !!this.result!.ask.gap === past.near)) await this.versus(job);
      else if (this.host.files()) return void this.seek(past);
      if (job.stop) return;
      this.finish();
      if (job.edited) this.changed();
    } catch (e) {
      if (job.stop) return;
      this.finish();
      this.host.notify('error', e instanceof pasts.PastError ? e.message : e instanceof RangeError ? '메모리가 모자라 앞 결과를 견주지 못했습니다.' : '파일을 읽지 못했습니다. 다시 골라 주세요.');
    }
  }

  /** 앞 결과가 있고 찾은 것이 같으면 지금 결과와 견준다 */
  private async versus(job: { stop: boolean }): Promise<void> {
    const { result: r, passes, past, pasts } = this;
    if (!past || !pasts) return;
    if ('find' in past) {
      if (!passes) return;
      const d = await inTurns(pasts.comparePass(passes.r, past, this.host.index()?.shift ?? [0, 0, 0], this.spare.spare), () => undefined, () => job.stop);
      if (d) this.passes = new PassList(passes.r, this.kit(), this.spare, pasts.passTurns(passes.r, d, this.kit(), this.spare, { again: past.terms && (() => this.again(past.terms!)), leave: this.leave() }));
      return;
    }
    if (!r || past.near !== !!r.ask.gap) return;
    const d = await inTurns(pasts.comparePast(r, past, this.guids, this.twice, chipOf, (x) => this.state(x) === 'seen'), () => undefined, () => job.stop);
    if (!d) return;
    this.diff = d;
    this.chip = null;
    this.group = pasts.GROUPS.find((g) => d.groups[g].length) ?? 'same';
  }

  /** 앞 결과와 같은 것을 찾는다: 적힌 조건이 있으면 그 조건으로 */
  private seek(past: Past | PassPast): void {
    if (past.terms) return this.again(past.terms);
    if (!('find' in past)) return this.find(past.near);
    this.turn(false, true);
    void this.run(this.wanted());
  }

  /** 겹친 곳이나 가까운 곳을 폼에 고른 대로 찾는다 */
  private find(near: boolean): void {
    this.turn(near);
    void this.run(this.wanted());
  }

  private turn(near: boolean, through = false): void {
    if (near && this.first && !this.ask.classes.some(Boolean)) this.ask = { ...this.ask, classes: this.first };
    this.first = null;
    this.near = near;
    this.through = through;
  }

  /** 관통 자리의 목록이 이 탭에서 쓰는 것 */
  private kit(): PassKit {
    return {
      host: this.host,
      colors: COLORS,
      who: (r, e, color) => this.who(r, e, color),
      show: (r, { parts, title, size, at, radius }, li) => {
        this.light(r, parts, li, { title, size }, null);
        this.fly(at, radius);
        this.line = true;
        this.host.viewer()?.setAnnotations([{ kind: 'point', a: at, label: size }]);
      },
      overlaps: (r) => {
        this.turn(false);
        this.ask = { ...this.ask, ...r.ask };
        void this.run(this.ask);
      },
      layers: async (r, list, watch) => {
        const { intos } = this;
        const part = await lapPart();
        // 기다리는 동안 다시 찾았거나 문서를 닫았으면 앞 결과의 것이다
        if (this.intos !== intos) throw new Cancelled();
        const crossed = (this.crossed ??= part && new part.CrossedLayers(r, intos));
        if (!crossed) return list.map(() => null);
        const got = await crossed.of(list, { ...watch, stopped: () => !!watch?.stopped?.() || this.crossed !== crossed });
        if (!got) throw new Cancelled();
        return got;
      },
    };
  }

  // ───────────────────────── 겹친 부피(62차) ─────────────────────────

  /** 결과가 바뀌면 잰 것을 버린다. 재던 일도 그만둔다 */
  private unlap(intos: Into[] = []): void {
    if (this.lapping) this.lapping.stop = true;
    this.lapping = this.crossed = null;
    this.laps = new Map();
    this.asked = false;
    this.intos = intos;
  }

  /** 아직 재지 않은 짝들을 차례로 잰다. 줄이 보이면 재는 대로 적는다 */
  private async measure(r: ClashResult, rows: readonly ClashRow[], progress: (f: number) => void, stopped: () => boolean): Promise<void> {
    const { laps } = this;
    const left = rows.filter((x) => !laps.get(lapKey(x)));
    const gone = (): boolean => stopped() || this.laps !== laps;
    const put = (x: ClashRow, lap: PairLap | null): void => {
      laps.set(lapKey(x), lap);
      for (const write of this.marks.get(lapKey(x)) ?? []) write();
    };
    const part = left.length ? await lapPart() : null;
    if (!left.length || gone()) return;
    try {
      if (part) await part.measurePairs(r, this.intos, left, (i, lap) => put(left[i]!, lap), progress, gone);
    } finally {
      // 받지 못했거나 도중에 멈춘 것을 「재는 중」으로 남기지 않는다. 그만둔 것은 재지 않은 것이다
      if (!gone()) for (const x of left) if (!laps.has(lapKey(x))) put(x, null);
    }
  }

  /** 보이는 짝을 모두 재는 단추. 다시 그려도 재던 일은 이어진다 */
  private lapTool(r: ClashResult, rows: () => ClashRow[]): HTMLElement {
    const line = h('span', { role: 'status' });
    const write = (...said: string[]): void => {
      const job = this.lapping;
      act.textContent = job ? '그만두기' : '겹친 부피 재기';
      line.replaceChildren(...(job ? [`겹친 부피를 재는 중… ${Math.floor(job.at * 100)}%`] : said).flatMap((t, i) => [i ? ' ' : '', h('span', {}, t)]));
    };
    // 단추 하나가 「재기」와 「그만두기」를 번갈아 맡아, 키보드로 누른 자리의 초점이 그대로 남는다
    const act = action(
      '',
      () => {
        if (this.lapping) {
          this.lapping.stop = true;
          this.lapping = null;
          return tell();
        }
        const job = (this.lapping = { stop: false, at: 0 });
        this.asked = true;
        const list = rows();
        tell();
        void this.measure(r, list, (f) => {
          job.at = f;
          if (!job.stop) tell();
        }, () => job.stop).catch(() => undefined).then(() => {
          if (job.stop) return;
          this.lapping = null;
          const blank = list.filter((x) => this.laps.get(lapKey(x))?.volume === undefined).length;
          tell(`짝 ${fmtCount(list.length - blank)}개의 겹친 부피를 쟀습니다.`, ...(blank ? [`재지 못한 짝 ${fmtCount(blank)}개는 줄을 펼치면 까닭이 나옵니다.`] : []));
        });
      },
      { title: '보이는 짝마다 겹친 부피를 잽니다. 켜로 된 요소면 어느 켜와 얼마나 겹쳤는지도 적습니다. 잰 뒤에 저장한 CSV에도 들어갑니다' },
    );
    const tell = (...said: string[]): void => this.told(...said);
    this.told = write;
    write();
    return h('div', { class: 'note lap' }, act, ' ', line);
  }
  /** 지금 보이는 단추 옆의 글을 다시 쓴다 */
  private told: (...said: string[]) => void = () => undefined;

  /** 잰 것을 적는 자리들: 목록의 부피와 두 요소의 켜 */
  private lapBadges(x: ClashRow): { size: HTMLElement; layers: [HTMLElement, HTMLElement] } {
    const size = h('span', { class: 'badge clash-plain', translate: 'no' });
    const layers: [HTMLElement, HTMLElement] = [h('span', { class: 'clash-layers' }), h('span', { class: 'clash-layers' })];
    this.watch(lapKey(x), () => {
      const l = this.laps.get(lapKey(x));
      const text = l && hasVolume(l) ? lapText(l) : null;
      size.hidden = !text;
      size.textContent = text?.size ?? '';
      layers.forEach((el, i) => {
        const s = text?.sides[i] ?? null;
        el.hidden = !s;
        el.replaceChildren(...(s ? layerNodes(s) : []));
      });
    });
    return { size, layers };
  }

  /** 펼친 표의 겹친 부피와 켜의 줄들. 아직이면 이 짝만 잰다 */
  private lapLines(r: ClashResult, x: ClashRow): HTMLElement {
    const body = h('tbody');
    const line = (label: string, ...cells: (Node | string)[]): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, ...cells));
    const name = (e: number): HTMLElement => data(named(r, e).name || `#${r.id[e]}`);
    this.watch(lapKey(x), () => {
      const l = this.laps.get(lapKey(x));
      if (!l) return body.replaceChildren(line('겹친 부피', h('span', { role: 'status' }, l === null ? NOT_DONE : '재는 중…')));
      if (!hasVolume(l)) return body.replaceChildren(line('겹친 부피', h('span', {}, NOT_DONE), ...l.why!.flatMap((w, i) => (w ? [h('div', {}, name(i ? x.b : x.a), ': ', h('span', {}, w))] : []))));
      const { size, sides } = lapText(l);
      body.replaceChildren(
        line('겹친 부피', h('span', { translate: 'no' }, size)),
        ...sides.flatMap((s, i) => (s ? [line(Array.isArray(s) && s.length && s.every((p) => !p.thick) ? '겹친 부분' : '겹친 켜', h('div', {}, name(i ? x.b : x.a)), ...(typeof s === 'string' ? [h('div', {}, ...layerNodes(s))] : s.map((p) => h('div', {}, ...layerNodes([p])))))] : [])),
      );
    });
    if (!this.laps.has(lapKey(x))) void this.measure(r, [x], () => undefined, () => false).catch(() => undefined);
    return body;
  }

  /** 앞에 찾은 조건으로 찾는다. 그때의 파일이 지금 없으면 다른 파일끼리 */
  private again(t: Terms | PassTerms): void {
    const now = this.host.files() ?? [];
    const ends = typeof t.pick === 'string' ? [] : t.pick.map((i) => now.find((f) => f.name === t.files[i])?.k);
    const files: FilePick = typeof t.pick === 'string' ? t.pick : ends.includes(undefined) ? 'across' : (ends as [number, number]);
    if ('spare' in t) {
      this.turn(false, true);
      this.ask = { ...this.ask, files, classes: t.classes };
      if (t.find === 'pass') [this.spare.spare, this.spare.join] = [t.spare / 1000, t.join === undefined ? null : t.join / 1000];
      return void this.run(this.wanted());
    }
    const near = t.find === 'gap';
    if (near) {
      this.gap = t.mm / 1000;
      this.more = (t.more ?? []).map(({ classes, mm }) => ({ classes, gap: mm / 1000 }));
    }
    this.ask = { files, classes: t.classes, least: near ? this.ask.least : t.mm / 1000 };
    this.first = null;
    this.find(near);
  }

  private keyOf(x: ClashRow): string | null {
    return pairKey(this.guids.get(x.a), this.guids.get(x.b));
  }

  private state(x: ClashRow): SeenState {
    return this.seen[x.to ? 1 : 0].state(this.keyOf(x), x.depth, x.raw);
  }

  /** 폼에 고른 대로 찾을 것 */
  private wanted(): ClashAsk {
    return this.near ? { ...this.ask, least: LEAST, gap: this.gap, more: this.more } : this.ask;
  }

  // ───────────────────────── 화면 ─────────────────────────

  private draw(): void {
    this.lit = null;
    const r = this.result;
    const form = this.form();
    if (this.passes) return this.el.replaceChildren(form, ...this.old(), ...this.other(), ...this.passes.nodes);
    if (!r) {
      return this.el.replaceChildren(
        form,
        ...(this.past ? [h('p', { class: 'note' }, data(this.past.name), ' ', h('span', {}, '찾기가 끝나면 이 CSV와 견줍니다.'), ' ', this.leave())] : []),
        this.intro,
      );
    }
    const w = wordsOf(r);
    const why = new Map<number, number>();
    const count = { cross: 0, in: 0, same: 0, gap: 0, touch: 0 };
    const caught = r.rules.map(() => 0);
    for (let i = 0; i < r.count; i++) {
      const x = r.row(i);
      if (x.why) why.set(x.why, (why.get(x.why) ?? 0) + 1);
      if (!x.why || this.natural) caught[r.rule(x.a, x.b)]!++;
      if ((!x.why || this.natural) && !(this.unseen && this.state(x) === 'seen')) count[chipOf(x)]++;
    }
    const usual = [...why.values()].reduce((a, b) => a + b, 0);
    /** 거른 줄의 번호(깊은 것부터) */
    const shown = (): number[] => {
      const out: number[] = [];
      for (let i = 0; i < r.count; i++) {
        const x = r.row(i);
        if ((!x.why || this.natural) && (!this.chip || chipOf(x) === this.chip) && !(this.unseen && this.state(x) === 'seen')) out.push(i);
      }
      return out;
    };
    const known = h('p', { class: 'note' });
    /** 살핀 수를 다시 센다(표시를 바꿀 때마다) */
    const tally = (): void => {
      let n = 0;
      for (let i = 0; i < r.count; i++) {
        const x = r.row(i);
        if ((!x.why || this.natural) && this.state(x) === 'seen') n++;
      }
      known.hidden = hide.hidden = !n && !this.unseen;
      known.textContent = `살핀 짝 ${fmtCount(n)}개. 이 표시는 이 기기의 이 브라우저에만 저장합니다.`;
    };
    const body = h('div');
    const fill = (): void => {
      this.lit = null;
      this.marks = new Map();
      const rows = shown();
      if (!rows.length) return body.replaceChildren(h('p', { class: 'empty' }, this.unseen && pairs ? '살핀 것을 빼면 남은 짝이 없습니다.' : w.none));
      if (!this.grouped) {
        const { list, more, show } = longList((i: number) => this.pair(r, r.row(i), tally));
        show(rows);
        return body.replaceChildren(list, more);
      }
      const by = new Map<number, number[]>();
      for (const i of rows) for (const e of [r.row(i).a, r.row(i).b]) (by.get(e) ?? by.set(e, []).get(e)!).push(i);
      const { list, more, show } = longList(([e, own]: [number, number[]]) => this.element(r, e, own, tally));
      // 부딪힌 곳이 많은 것부터, 같으면 깊은(가까운) 것부터(줄 번호가 곧 그 차례다)
      show([...by].sort((x, y) => y[1].length - x[1].length || x[1][0]! - y[1][0]!));
      body.replaceChildren(list, more);
    };
    const toggle = (label: string, on: boolean, run: () => void, attrs: Record<string, string | boolean> = {}): HTMLButtonElement => action(label, run, { 'aria-pressed': String(on), ...attrs });
    const chips = w.chips.map(([k, label]) =>
      toggle(
        label(fmtCount(count[k])),
        this.chip === k,
        () => {
          this.chip = this.chip === k ? null : k;
          chips.forEach((c, i) => c.setAttribute('aria-pressed', String(w.chips[i]![0] === this.chip)));
          fill();
        },
        { disabled: !count[k] },
      ),
    );
    const again = (key: string, run: () => void) => (): void => {
      run();
      this.host.spot(null);
      this.draw();
      this.el.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus();
    };
    const pairs = r.count - (this.natural ? 0 : usual);
    const hide = toggle('살핀 것 숨기기', this.unseen, again('seen', () => (this.unseen = !this.unseen)), { 'data-key': 'seen' });
    tally();
    const note = (...text: (Node | string | null)[]): HTMLElement => h('p', { class: 'note' }, ...text);
    const failed = r.failed.length;
    const save = action('CSV 저장', () => void this.saveCsv(r, shown()), {
      title: this.diff ? '견준 결과를 상태·앞의 값·까닭과 함께 CSV 파일에 적습니다. 다음에 이 파일을 골라 이어서 견줄 수 있습니다' : '찾은 짝들과 살핌 표시를 CSV 파일에 적습니다. 다음에 이 파일을 골라 견줄 수 있습니다',
    });
    this.el.replaceChildren(
      form,
      h('p', { class: 'note', role: 'status' }, w.found(fmtCount(r.elements), fmtCount(pairs), r.rules.length > 1 ? null : `${mm(r.ask.gap ?? 0)} mm`)),
      ...(r.rules.length > 1 ? [note(...r.rules.flatMap((x, i) => [i ? ' · ' : null, ...this.rule(x), ': ', h('span', {}, `${fmtCount(caught[i]!)}개`)]))] : []),
      ...this.old(),
      ...(r.over ? [note(`겹친 짝 ${fmtCount(r.over)}개는 넣지 않았습니다.`, ' ', action('겹친 곳 찾기', () => this.overlaps(r)))] : []),
      ...(usual
        ? [
            note(
              h('span', {}, (this.natural ? w.kept : w.left)(fmtCount(usual))),
              ' ',
              ...[...why].sort((a, b) => b[1] - a[1]).flatMap(([k, n], i) => [i ? ' · ' : null, h('span', {}, WHYS[k]!), ` ${fmtCount(n)}`]),
            ),
          ]
        : []),
      ...(r.open.length ? [note(w.open(fmtCount(r.open.length)), ' ', this.pickOpen(r))] : []),
      ...(failed ? [note(`메모리가 모자라 견주지 못한 요소 ${fmtCount(failed)}개`)] : []),
      ...(r.unmade ? [note(`형상을 만들지 못해 견주지 못한 요소 ${fmtCount(r.unmade)}개`)] : []),
      ...(r.half ? [note(`형상을 끝까지 만들지 못한 요소 ${fmtCount(r.half)}개는 구멍이 덜 뚫리거나 덜 잘린 모양입니다. 이미 난 구멍을 지나는 배관과 덕트도 겹친 것으로 나올 수 있습니다.`)] : []),
      ...(r.cut ? [note('형상 만들기를 도중에 그만둔 모형이라, 만든 형상만 견줬습니다.')] : []),
      ...(r.rough ? [note(`형상이 복잡해 깊이를 어림한 짝 ${fmtCount(r.rough)}개`)] : []),
      ...r.blind.map((name) => note(data(name), ' ', h('span', {}, w.blind))),
      ...this.other(),
      ...(this.diff ? this.turns(r, this.diff, save) : []),
      ...(r.count && !this.diff
        ? [
            known,
            h('div', { class: 'compare-acts', role: 'group', 'aria-label': '결과로 거르기' }, ...chips),
            h(
              'div',
              { class: 'compare-acts' },
              toggle('요소마다 묶기', this.grouped, again('group', () => (this.grouped = !this.grouped)), { 'data-key': 'group', title: w.group }),
              usual ? toggle(w.also, this.natural, again('usual', () => (this.natural = !this.natural)), { 'data-key': 'usual' }) : null,
              hide,
              save,
            ),
            ...(r.ask.gap || !pairs ? [] : [this.lapTool(r, () => shown().map((i) => r.row(i)))]),
          ]
        : []),
      ...(this.diff ? [] : [body]),
    );
    if (!this.diff) fill();
  }

  /** 찾은 뒤에 모형이 바뀌었다는 알림 */
  private old(): HTMLElement[] {
    return this.stale ? [h('p', { class: 'note' }, '찾은 뒤에 바뀐 내용은 들어 있지 않습니다.', ' ', action('다시 찾기', () => void this.run(this.wanted())))] : [];
  }

  /** 고른 앞 결과가 지금 찾은 것과 다른 것을 적은 CSV라는 알림 */
  private other(): HTMLElement[] {
    const { past, passes } = this;
    if (!past || this.diff || passes?.turned) return [];
    const [said, go] =
      'find' in past
        ? [past.find === 'ask' ? '구멍 요청을 적은 CSV라 겹친 곳이나 가까운 곳과는 견줄 수 없습니다.' : '관통 자리를 적은 CSV라 겹친 곳이나 가까운 곳과는 견줄 수 없습니다.', '관통 자리 찾기']
        : past.near
          ? [passes ? '떨어진 거리를 적은 CSV라 관통 자리나 구멍 요청과는 견줄 수 없습니다.' : '떨어진 거리를 적은 CSV라 겹친 곳과는 견줄 수 없습니다.', '가까운 곳 찾기']
          : [passes ? '겹친 깊이를 적은 CSV라 관통 자리나 구멍 요청과는 견줄 수 없습니다.' : '겹친 깊이를 적은 CSV라 가까운 곳과는 견줄 수 없습니다.', '겹친 곳 찾기'];
    return [h('p', { class: 'note' }, data(past.name), ' ', h('span', {}, said), ' ', action(go, () => this.seek(past)), ' ', this.leave())];
  }

  /** 견주기를 끝내는 단추 */
  private leave(): HTMLElement {
    return action('견주기 끝내기', () => {
      this.past = this.diff = null;
      if (this.passes?.turned) this.passes = new PassList(this.passes.r, this.kit(), this.spare);
      this.host.spot(null);
      this.draw();
      this.el.querySelector<HTMLElement>('.clash-past')?.focus();
    });
  }

  /** 앞 결과와 견준 것: 조건이 달라 알릴 것, 갈래마다의 수, 고른 갈래의 짝들 */
  private turns(r: ClashResult, d: Diff, save: HTMLElement): HTMLElement[] {
    const { GROUPS, REASONS } = this.pasts!;
    const about = h('p', { class: 'note' });
    const { list, more, show } = longList((i: number) => (i < 0 ? this.lost(r, d, ~i) : this.pair(r, r.row(i), () => undefined, d.was[i]! >= 0 ? this.was(d, i) : d.now[i] ? h('span', { class: 'sub' }, REASONS[d.now[i]!]!) : null)));
    const pick = (g: Group): void => {
      this.group = g;
      this.lit = null;
      this.marks = new Map();
      chips.forEach((c, i) => c.setAttribute('aria-pressed', String(GROUPS[i] === g)));
      about.textContent = d.groups[g].length ? TURNS[g][1] : '두 결과에 모두 짝이 없습니다.';
      show(d.groups[g]);
    };
    const chips = GROUPS.map((g) => action(TURNS[g][0](fmtCount(d.groups[g].length)), () => pick(g), { disabled: !d.groups[g].length, 'data-key': g }));
    pick(this.group);
    const { terms } = d.past;
    return [
      h('p', { class: 'note' }, data(d.past.name), ' ', h('span', {}, `앞에 저장한 짝 ${fmtCount(d.past.rows.length)}개와 견줬습니다.`)),
      ...d.notes.map((t) => h('p', { class: 'note' }, t)),
      ...this.offer(d.past),
      h('div', { class: 'compare-acts' }, terms && d.apart ? action('앞 조건으로 찾기', () => this.again(terms), { title: '파일·요소·값을 앞에 찾을 때와 같게 고르고 다시 찾습니다' }) : null, save, this.leave()),
      ...(r.ask.gap || !r.count ? [] : [this.lapTool(r, () => d.groups[this.group].flatMap((i) => (i < 0 ? [] : [r.row(i)])))]),
      h('div', { class: 'compare-acts', role: 'group', 'aria-label': '결과로 거르기' }, ...chips.filter((_, i) => d.groups[GROUPS[i]!].length || GROUPS[i] !== 'lapped')),
      about,
      list,
      more,
    ];
  }

  /** CSV에 살핀 것으로 적혔는데 이 브라우저에는 없는 짝이 있으면 가져올지 묻는다. 있는 표시는 바꾸지 않는다 */
  private offer(past: Past): HTMLElement[] {
    const store = this.seen[past.near ? 1 : 0];
    const fresh = [...past.seen.keys()].filter((k) => store.at(k) === undefined).length;
    if (!fresh) return [];
    const take = action(
      '살핌 가져오기',
      () => {
        if (store.take(past.seen, Number(past.terms?.shell ?? 0) >= 3)) this.host.notify('info', `살핌 표시 ${fmtCount(fresh)}개를 이 브라우저에 더했습니다.`);
        else this.unkept();
        this.host.spot(null);
        this.draw();
        this.el.querySelector<HTMLElement>(`[data-key="${this.group}"]`)?.focus();
      },
      { title: '이 브라우저에 없는 표시만 더합니다. 이미 있는 표시는 바꾸지 않습니다' },
    );
    return [h('p', { class: 'note' }, h('span', {}, `이 CSV에는 이 브라우저에 없는 살핌 표시가 ${fmtCount(fresh)}개 있습니다.`), ' ', take)];
  }

  private unkept(): void {
    this.host.notify('info', '살핌 표시를 이 브라우저에 저장하지 못했습니다. 이 창을 닫으면 사라집니다.');
  }

  /** 규칙 하나: 두 쪽의 요소와 거리 */
  private rule({ classes, gap }: Rule): (Node | string)[] {
    const one = (c: ClassPick): HTMLElement => {
      const word = PICKS.find(([v]) => v === c)?.[1];
      return h('span', { translate: word ? null : 'no' }, word ?? c);
    };
    return [one(classes[0]), ' ↔ ', one(classes[1]), ' ', h('span', { translate: 'no' }, `${mm(gap)} mm`)];
  }

  /** 앞에 적힌 깊이나 거리 */
  private was(d: Diff, i: number): HTMLElement | null {
    const { mm } = d.past.rows[d.was[i]!]!;
    const { raw } = d.now[i] ? this.result!.row(i) : {};
    return this.group === 'moved' || this.group === 'unsure'
      ? h('span', { class: 'sub' }, '앞에는', ' ', h('span', { translate: 'no' }, mm === null ? '-' : `${mm} mm`), ...(raw === undefined ? [] : this.group === 'moved' ? [' · ', '그때처럼 재면', ' ', h('span', { translate: 'no' }, depthText(raw))] : [' · ', this.pasts!.REASONS[d.now[i]!]!]))
      : null;
  }

  /** 앞 CSV에만 있는 짝 한 줄. 지금 있는 요소는 3D에서 짚는다 */
  private lost(r: ClashResult, d: Diff, j: number): HTMLElement {
    const { mm, why, sides } = d.past.rows[j]!;
    const now = [0, 1].map((i) => d.ends[j * 2 + i]!);
    const here = now.flatMap((e, i) => (e < 0 ? [] : [{ e, color: COLORS[i]! }]));
    const key = pairKey(sides[0].guid, sides[1].guid);
    const issued = this.issueBadge(key);
    const show = (): void => {
      if (here.length) this.light(r, here, li, { title: '앞에 찾은 짝', size: mm === null ? '-' : `${mm} mm` });
    };
    const li = foldRow(
      [h('span', { class: 'compare-line' }, h('span', { class: 'badge clash-depth', translate: 'no' }, mm === null ? '-' : `${mm} mm`), why ? h('span', { class: 'badge clash-plain' }, wordsOf(r).usual) : null, issued), ...sides.map((s, i) => pastWho(s, now[i]! < 0 ? null : COLORS[i]!)), d.then[j] ? h('span', { class: 'sub' }, this.pasts!.REASONS[d.then[j]!]!) : null],
      () =>
        h(
          'div',
          { class: 'compare-detail' },
          h('table', { class: 'set-table rel-table' }, h('tbody', {}, ...sides.map((s) => h('tr', {}, h('th', { scope: 'row', translate: 'no' }, 'GlobalId'), h('td', { translate: 'no' }, s.guid || '-')))), this.issueLines(key)),
          here.length ? h('div', { class: 'compare-acts' }, action('다시 보기', show, { title: '지금 파일에 있는 요소를 색으로 가리고 그리로 갑니다' }), this.host.narrow() ? action('3D에서 보기', () => this.host.peek()) : null) : null,
        ),
      show,
    );
    return li;
  }

  /** 짝의 표시를 쓰고, 표시가 바뀌면(살핌·이슈) 다시 쓰게 둔다 */
  private watch(key: string | null, write: () => void): void {
    write();
    if (key) (this.marks.get(key) ?? this.marks.set(key, []).get(key)!).push(write);
  }

  /** 이슈로 적은 짝의 표시 */
  private issueBadge(key: string | null): HTMLElement {
    const badge = h('span', { class: 'badge clash-plain' }, '이슈로 적음');
    this.watch(key, () => void (badge.hidden = !this.issuesOf(key).length));
    return badge;
  }

  /** 자세한 칸에 적는, 이 짝을 적은 이슈의 줄들 */
  private issueLines(key: string | null): HTMLElement {
    const body = h('tbody');
    this.watch(key, () =>
      body.replaceChildren(
        ...this.issuesOf(key).map((t) => {
          const go = h('button', { type: 'button', class: 'rel-go', title: '이 이슈로 가기' }, data(t.title || t.guid));
          go.addEventListener('click', () => this.host.openIssue(t));
          return h('tr', {}, h('th', { scope: 'row' }, '이슈'), h('td', {}, go, ...(t.status ? [' ', h('span', { class: 'badge' }, data(t.status))] : [])));
        }),
      ),
    );
    return body;
  }

  private pickOpen(r: ClashResult): HTMLElement | null {
    const own = r.open.filter((e) => r.files[r.file[e]!]!.k === 0).map((e) => r.id[e]!);
    return own.length ? action('이 요소 고르기', () => this.host.select(own, false), { title: '처음 연 파일의 닫히지 않은 요소를 고릅니다' }) : null;
  }

  /** 떨어진 거리를 본 파일과 요소에서 겹친 곳을 찾는다. 거리의 규칙이 여럿이면 모든 요소에서 */
  private overlaps(r: ClashResult): void {
    const many = r.rules.length > 1;
    this.turn(false);
    this.first = many ? r.ask.classes : null;
    this.ask = { ...this.ask, files: r.ask.files, classes: many ? ['', ''] : r.ask.classes };
    void this.run(this.ask);
  }

  /** 견줄 것 고르기 */
  private form(): HTMLElement {
    const files = this.host.files() ?? [];
    this.drawn = keyOf(files);
    const pick = h('select', {});
    const option = (value: FilePick, label: string, file = false): HTMLOptionElement => {
      const o = h('option', { value: JSON.stringify(value), translate: file ? 'no' : null }, label);
      o.selected = JSON.stringify(value) === JSON.stringify(this.ask.files);
      return o;
    };
    if (files.length > 1) {
      pick.append(option('across', '다른 파일끼리'), option('within', '한 파일 안의 요소끼리'), option('all', '모두'));
      for (const [i, a] of files.entries()) for (const b of files.slice(i + 1)) pick.append(option([a.k, b.k], `${a.name} ↔ ${b.name}`, true));
      for (const a of files) pick.append(option([a.k, a.k], a.name, true));
    }
    const names = new Set<string>();
    for (const f of files) for (const id of new Set(f.tree.t.cls)) names.add(f.tree.className(f.tree.t.cls.indexOf(id)));
    const classes = [...names].filter((n) => /^Ifc/.test(n) && !/^Ifc(Project|Site|Building|BuildingStorey|Space|SpatialZone|OpeningElement|OpeningStandardCase|Grid|Annotation)$/.test(n)).sort();
    const sidesOf = (picked: readonly ClassPick[]): HTMLSelectElement[] =>
      picked.map((now, i) => {
        const s = h('select', { 'aria-label': i ? '둘째 쪽 요소' : '첫째 쪽 요소' });
        for (const [v, label] of PICKS) s.append(h('option', { value: v }, label));
        // 고른 클래스가 지금 파일에 없어도 남긴다: 조용히 「모든 요소」가 되면 엉뚱한 짝까지 나온다
        for (const c of !now || now.startsWith('@') || classes.includes(now) ? classes : [now, ...classes]) s.append(h('option', { value: c, translate: 'no' }, c));
        s.value = now;
        return s;
      });
    const pairOf = (sides: HTMLSelectElement[], name: string): HTMLElement => h('div', { class: 'clash-pair', role: 'group', 'aria-label': name }, sides[0]!, h('span', { 'aria-hidden': 'true' }, '↔'), sides[1]!);
    const picksOf = (sides: HTMLSelectElement[]): [ClassPick, ClassPick] => [sides[0]!.value, sides[1]!.value];
    const sides = sidesOf(this.ask.classes);
    const least = h('input', { type: 'text', inputmode: 'decimal', 'aria-describedby': 'clash-said' });
    const label = h('span', {});
    const said = h('span', { id: 'clash-said', class: 'sub', role: 'status' });
    const go = h('button', { type: 'submit', class: 'mini clash-go' }, '간섭 찾기');
    const size = h('label', { class: 'clash-least' }, label, least, h('span', { translate: 'no' }, 'mm'), said);
    /** 둘째 줄부터의 거리 */
    let lines: { el: HTMLElement; sides: HTMLSelectElement[]; input: HTMLInputElement; said: HTMLElement }[] = [];
    const rest = h('div', { class: 'clash-more' });
    let made = 0;
    const addLine = ({ classes: picked, gap }: Rule): (typeof lines)[number] => {
      const own = sidesOf(picked);
      const id = `clash-said-${++made}`;
      const input = h('input', { type: 'text', inputmode: 'decimal', value: mm(gap), 'aria-describedby': id });
      const told = h('span', { id, class: 'sub', role: 'status' });
      const drop = action('빼기', () => {
        const at = lines.indexOf(line);
        lines = lines.filter((x) => x !== line);
        line.el.remove();
        take();
        (lines[at] ?? lines.at(-1))?.input.focus();
        if (!lines.length) add.focus();
      });
      const line = { el: h('div', { class: 'clash-rule' }, pairOf(own, '견줄 요소'), h('div', { class: 'clash-least' }, h('label', { class: 'clash-least' }, h('span', {}, '떨어진 거리'), input, h('span', { translate: 'no' }, 'mm')), drop, told)), sides: own, input, said: told };
      lines.push(line);
      rest.append(line.el);
      return line;
    };
    this.more.forEach(addLine);
    const add = action(
      '거리 더하기',
      () => {
        addLine({ classes: ['', ''], gap: this.gap }).sides[0]!.focus();
        take();
      },
      { title: '요소의 종류마다 다른 거리를 적어 한 번에 찾습니다. 여러 줄에 걸린 짝은 거리가 가장 큰 줄로 적습니다' },
    );
    const modes = ['겹친 곳', '가까운 곳', '관통 자리'].map((name, i) =>
      action(name, () => {
        this.turn(i === 1, i === 2);
        this.ask.classes.forEach((c, i) => (sides[i]!.value = c));
        mode();
      }),
    );
    const past = this.past ? null : action('앞 결과와 견주기', () => this.input.click(), { class: 'mini clash-past' });
    /** 고른 것에 맞는 칸으로 */
    const mode = (): void => {
      modes.forEach((b, i) => b.setAttribute('aria-pressed', String(i === (this.through ? 2 : +this.near))));
      this.intro.textContent = this.through
        ? '곧은 관·덕트가 벽·바닥·보·기둥 같은 부재의 두 면을 다 지나는 자리와 뚫을 구멍의 크기를 찾습니다. 끝만 박혔거나 나란히 묻혔거나 모서리를 스친 것은 넣지 않습니다.'
        : '두 요소의 입체가 실제로 겹친 곳을 찾습니다. 면이나 모서리만 맞닿은 것은 부딪힌 것이 아닙니다. 「가까운 곳」을 고르면 겹치지 않았어도 정한 거리보다 가까운 짝을 찾습니다. 다른 IFC를 겹쳐 두면 건축·구조·설비 사이도 볼 수 있습니다. 파일은 이 기기에서만 읽습니다.';
      size.hidden = this.through;
      if (past) past.title = this.through ? '앞에 저장한 관통 자리나 구멍 요청의 CSV를 골라 새로 생긴 것과 없어진 것, 달라진 것을 가립니다. 지금 결과가 없으면 그 CSV에 적힌 조건으로 찾습니다' : '앞에 저장한 간섭 CSV를 골라 새로 생긴 짝과 풀린 짝을 가립니다. 지금 결과가 없으면 그 CSV에 적힌 조건으로 찾습니다';
      go.textContent = this.through ? '관통 자리 찾기' : '간섭 찾기';
      label.textContent = this.near ? '떨어진 거리' : '최소 깊이';
      size.title = this.near ? '두 요소의 면 사이가 이보다 가까운 짝을 찾습니다. 둥근 면은 화면에 그리는 다각형으로 재어 실제보다 1~2 mm 멀게 나올 수 있습니다' : '이보다 얕게 겹친 것은 반올림으로 보고 뺍니다. 깊이는 겹친 부분 안에 들어가는 가장 큰 공의 지름이고, 속이 빈 설비는 속이 찬 것으로 보고 잽니다';
      least.value = mm(this.near ? this.gap : this.ask.least);
      least.removeAttribute('aria-invalid');
      said.textContent = '';
      rest.hidden = add.hidden = !this.near;
    };
    mode();
    const form = h(
      'form',
      { class: 'clash-form', novalidate: true },
      files.length > 1 ? h('label', { class: 'field' }, h('span', {}, '견줄 파일'), pick) : null,
      pairOf(sides, '견줄 요소'),
      h('div', { class: 'compare-acts', role: 'group', 'aria-label': '찾을 것' }, ...modes),
      size,
      rest,
      add,
      h('div', { class: 'compare-acts' }, go, past),
      this.input,
    );
    const asked = (): Pick<ClashAsk, 'files' | 'classes'> => ({ files: files.length > 1 ? (JSON.parse(pick.value) as FilePick) : 'across', classes: picksOf(sides) });
    const sizeOf = (input: HTMLInputElement): { v: number; bad?: undefined } | { v?: undefined; bad: string } => {
      const { v, note } = readNumber(input.value, 'mm');
      return v === undefined ? { bad: note! } : v < 0.1 ? { bad: '0.1 이상으로 넣어 주세요' } : { v: v / 1000 };
    };
    // 찾기 전에 겹친 파일이 바뀌어 폼을 새로 그려도 고른 것이 남는다. 읽지 못한 칸들을 준다
    const take = (): { input: HTMLInputElement; said: HTMLElement; bad: string }[] => {
      this.ask = { ...asked(), least: this.ask.least };
      const first = sizeOf(least);
      if (first.v && this.near) this.gap = first.v;
      else if (first.v) this.ask.least = first.v;
      const all = [{ input: least, said, bad: first.bad }];
      if (this.near) {
        this.more = lines.map(({ sides: own, input }, i) => ({ classes: picksOf(own), gap: sizeOf(input).v ?? this.more[i]?.gap ?? this.gap }));
        all.push(...lines.map((x) => ({ input: x.input, said: x.said, bad: sizeOf(x.input).bad })));
      }
      return all.filter((x): x is typeof x & { bad: string } => !!x.bad);
    };
    form.addEventListener('change', take);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const [bad] = take();
      for (const x of [{ input: least, said }, ...lines]) {
        x.input.removeAttribute('aria-invalid');
        x.said.textContent = '';
      }
      if (!bad) return void this.run(this.wanted());
      bad.said.textContent = bad.bad;
      bad.input.setAttribute('aria-invalid', 'true');
      bad.input.focus();
    });
    return form;
  }

  /** 요소 한 줄: 색 점, 이름, 클래스와 파일 */
  private who(r: Members, e: number, color?: Rgba): HTMLElement {
    const x = named(r, e);
    const dot = h('span', { class: 'swatch', 'aria-hidden': 'true', hidden: !color });
    if (color) dot.style.background = cssColor(color);
    return h(
      'span',
      { class: 'clash-who' },
      dot,
      h('span', {}, data(x.name || `#${x.id}`, 'name'), ' ', h('span', { class: 'cls dim', translate: 'no' }, x.cls), r.files.length > 1 ? h('span', { class: 'dim' }, ' · ', data(r.files[x.file]!.name)) : null),
    );
  }

  /** tally: 살핀 수를 다시 적는 일. more: 줄에 더할 것 */
  private pair(r: ClashResult, x: ClashRow, tally: () => void, more: HTMLElement | null = null): HTMLElement {
    const w = wordsOf(r);
    const key = this.keyOf(x);
    const seen = h('span', { class: 'badge clash-plain' });
    const rule = r.rules.length > 1 ? r.rules[r.rule(x.a, x.b)]! : null;
    const lap = x.to ? null : this.lapBadges(x);
    const li = foldRow(
      [
        h('span', { class: 'compare-line' }, h('span', { class: 'badge clash-depth', translate: 'no' }, sizeText(x)), lap && lap.size, h('span', { class: 'badge clash-plain' }, SHORT[chipOf(x)]), x.why ? h('span', { class: 'badge clash-plain' }, w.usual) : null, seen, this.issueBadge(key)),
        this.who(r, x.a, COLORS[0]),
        lap && lap.layers[0],
        this.who(r, x.b, COLORS[1]),
        lap && lap.layers[1],
        rule && h('span', { class: 'sub' }, ...this.rule(rule)),
        more,
      ],
      () => {
        const inner = x.kind === 'in' ? x.a : x.kind === 'holds' ? x.b : -1;
        const shift = this.host.index()?.shift ?? [0, 0, 0];
        const mark = action('살핌', () => this.mark(key!, this.state(x) === 'seen' ? null : x, tally), {
          class: 'mini clash-mark',
          disabled: !key,
          'aria-pressed': String(this.state(x) === 'seen'),
          title: key ? w.mark : '두 요소를 가릴 GlobalId가 없거나 겹쳐 표시할 수 없습니다',
        });
        const line = (label: string, ...cells: (Node | string | null)[]): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, label), h('td', {}, ...cells));
        return h(
          'div',
          { class: 'compare-detail' },
          h(
            'table',
            { class: 'set-table rel-table' },
            h(
              'tbody',
              {},
              inner >= 0 ? line('안에 든 것', data(named(r, inner).name || `#${r.id[inner]}`)) : null,
              x.kind === 'same' ? line('겹친 꼴', '같은 자리에 똑같이 겹쳤습니다. 두 번 넣은 요소일 수 있습니다.') : null,
              x.kind === 'sheet' ? line('겹친 꼴', '면만 있는 형상이 뚫고 지나갔습니다.') : null,
              x.shell ? line('겹친 꼴', '판이 얇은 설비입니다. 깊이는 속이 찬 것으로 보고 쟀고, 속을 메울 수 없는 꼴이면 판이 들어간 거리입니다.') : null,
              !x.shell && depthText(x.raw ?? x.depth) !== depthText(x.depth) ? line('겹친 꼴', '속이 빈 설비입니다. 깊이는 속이 찬 것으로 보고 쟀습니다. 살만 재면', ' ', h('span', { translate: 'no' }, depthText(x.raw!))) : null,
              x.why ? line(w.usual, WHYS[x.why]!) : null,
              line(x.to ? '가장 가까운 두 점' : '자리', ...(x.to ? [x.at, x.to] : [x.at]).map((p) => h('div', { translate: 'no' }, `${p.map((v, k) => (v + shift[k]!).toFixed(3)).join(', ')} m`))),
            ),
            lap && this.lapLines(r, x),
            this.issueLines(key),
          ),
          h(
            'div',
            { class: 'compare-acts' },
            mark,
            action('다시 보기', () => this.show(r, x, li), { title: '그 자리로 가서 두 요소를 색으로 가릅니다' }),
            this.host.narrow() ? action('3D에서 보기', () => this.host.peek()) : null,
            action('이슈로 적기', () => void this.issue(r, x), { title: '이 줄의 내용과 지금 보는 화면으로 새 이슈를 만듭니다. 이슈가 가리키는 요소는 처음 연 파일의 것만이고, 겹친 파일의 요소는 글로 적습니다' }),
          ),
        );
      },
      () => this.show(r, x, li),
    );
    const write = (): void => {
      const now = this.state(x);
      seen.hidden = !now;
      seen.textContent = now === 'deeper' ? w.worse : '살핌';
      li.firstElementChild!.classList.toggle('seen', now === 'seen');
      li.querySelector('.clash-mark')?.setAttribute('aria-pressed', String(now === 'seen'));
    };
    this.watch(key, write);
    return li;
  }

  /** 살핌을 적거나 지운다. 누른 줄은 「살핀 것 숨기기」여도 그 자리에 두어 초점과 차례를 잃지 않는다 */
  private mark(key: string, x: ClashRow | null, tally: () => void): void {
    if (!this.seen[this.result!.ask.gap ? 1 : 0].set(key, x && x.depth, x?.raw !== undefined)) this.unkept();
    for (const write of this.marks.get(key) ?? []) write();
    tally();
  }

  /** 요소 하나와 그것이 부딪힌 짝들 */
  private element(r: ClashResult, e: number, rows: readonly number[], tally: () => void): HTMLElement {
    return foldRow([this.who(r, e), h('span', { class: 'compare-line dim' }, h('span', {}, wordsOf(r).count(fmtCount(rows.length))), h('span', {}, wordsOf(r).first, ' ', h('span', { translate: 'no' }, sizeText(r.row(rows[0]!)))))], () => {
      const { list, more, show } = longList((i: number) => this.pair(r, r.row(i), tally));
      show(rows);
      return h('div', { class: 'compare-detail' }, list, more);
    });
  }

  // ───────────────────────── 3D·저장·이슈 ─────────────────────────

  private show(r: ClashResult, x: ClashRow, li: HTMLElement): void {
    this.light(r, [{ e: x.a, color: COLORS[0] }, { e: x.b, color: COLORS[1] }], li, { title: wordsOf(r).title, size: sizeText(x) }, x);
  }

  /** 요소들을 색으로 가르고 범례를 띄운 뒤 그 자리로 간다. x가 없으면(앞 CSV에만 있는 짝) 두 상자의 사이로, null이면 부르는 쪽이 간다 */
  private light(r: Members, parts: { e: number; color: Rgba }[], li: HTMLElement, words: { title: string; size: string }, x?: ClashRow | null): void {
    this.unlit();
    const colors = new Map<string, Rgba>();
    for (const { e, color } of parts) for (const id of r.own?.(e) ?? [r.id[e]!]) for (const m of this.host.meshesOf(r.files[r.file[e]!]!.k, id)) colors.set(m, color);
    const legend = h(
      'section',
      { class: 'legend clash-legend', 'aria-label': words.title },
      h('div', { class: 'legend-head' }, h('strong', {}, words.title), h('span', { class: 'legend-path', translate: 'no' }, words.size), action('강조 끄기', () => this.host.spot(null))),
      h('div', { class: 'legend-list' }, ...parts.map(({ e, color }) => h('div', { class: 'legend-item' }, this.who(r, e, color)))),
    );
    // 치수선과 측정은 같은 덧그림을 쓴다
    if (x === null || x?.to) this.host.measuring(true);
    this.host.spot(colors, legend);
    if (x !== null) {
      const [a, b] = [parts[0]!.e, parts.at(-1)!.e];
      const mid = (k: number): number => (Math.max(r.boxes[a * 6 + k]!, r.boxes[b * 6 + k]!) + Math.min(r.boxes[a * 6 + k + 3]!, r.boxes[b * 6 + k + 3]!)) / 2;
      this.go(r, x ?? { a, b, depth: 0, at: [mid(0), mid(1), mid(2)], kind: 'cross', why: 0 });
    }
    this.lit = li.querySelector('button');
    this.lit?.classList.add('on');
  }

  /** 두 요소의 삼각형들(너무 많으면 비운다 — 가리는지 보지 않고 선이 보이는 쪽으로만 돈다) */
  private soups(r: Members, x: ClashRow): Float64Array[] {
    const files = this.host.files() ?? [];
    const meshes = [x.a, x.b].flatMap((e) => {
      const { k } = r.files[r.file[e]!]!;
      const own = new Set(this.host.meshesOf(k, r.id[e]!));
      return files.find((f) => f.k === k)?.meshes.filter((m) => own.has(m.id)) ?? [];
    });
    return meshes.reduce((n, m) => n + (m.indices ?? m.positions).length / 3, 0) > MOST ? [] : meshes.map((m) => finish(trianglesOf(m)));
  }

  /** 그 자리로 간다. 떨어진 짝이면 두 점을 잇는 치수선을 그리고, 그 사이가 보이는 쪽으로 돌아선다 */
  private go(r: Members, x: ClashRow): void {
    const v = this.host.viewer();
    if (!v) return;
    const cam = v.getCamera();
    const to = x.to ?? x.at;
    this.fly(x.at.map((q, k) => (q + to[k]!) / 2) as [number, number, number], viewRadius(r, x), x.to && aim(this.soups(r, x), x.at, x.to, cam));
    if (!x.to) return;
    this.line = true;
    v.setAnnotations([x.depth ? { kind: 'distance', a: x.at, b: to, label: sizeText(x) } : { kind: 'point', a: x.at, label: sizeText(x) }]);
  }

  /** 보던 방향(turn을 주면 그 방향)에서 그 자리가 반지름만큼 들게 다가간다 */
  private fly(target: [number, number, number], radius: number, turn?: object): void {
    const v = this.host.viewer();
    if (!v) return;
    const cam = v.getCamera();
    const { clientWidth: w, clientHeight: t } = v.canvas;
    const wide = Math.min(1, w / (t || 1) || 1);
    void v.flyTo({ ...cam, ...turn, target, distance: (radius * 1.5) / (Math.tan(cam.fovY / 2) * wide) });
  }

  private async issue(r: ClashResult, x: ClashRow): Promise<void> {
    const guids = await guidsOf(r, [x.a, x.b]);
    if (!x.to) await this.measure(r, [x], () => undefined, () => false).catch(() => undefined);
    if (this.result !== r) return;
    const lap = this.laps.get(lapKey(x));
    const text = lap && hasVolume(lap) ? lapText(lap) : null;
    const laps = text
      ? [`${uiText('겹친 부피')}: ${text.size}`, ...text.sides.flatMap((s, i) => (s ? [`${uiText(LAYERS[i]!)}: ${partsLine(s, uiText)}`] : []))]
      : lap
        ? [`${uiText('겹친 부피')}: ${uiText(NOT_DONE)} (${whyLine(lap, uiText)})`]
        : [];
    const both = [x.a, x.b].map((e) => named(r, e));
    const say = both.map((o, i) => [`${i + 1}. ${o.cls}`, o.name, r.files[o.file]!.name, guids.get(i ? x.b : x.a) && `GlobalId ${guids.get(i ? x.b : x.a)}`].filter(Boolean).join(' · '));
    const own = [x.a, x.b].filter((e) => r.files[r.file[e]!]!.k === 0).map((e) => r.id[e]!);
    // 옮겨 맞춘 파일은 받는 사람이 그대로 겹치면 이 자리에서 부딪히지 않는다(44차)
    const moved = [...new Set(both.map((o) => r.files[o.file]!))].flatMap((f) => (f.moved ? [`${f.name}: ${uiText(f.moved)}`] : []));
    this.host.issue(own, `${uiText(wordsOf(r).title)}: ${both.map((o) => o.name || o.cls).join(' ↔ ')}`, [`${uiText(KINDS[x.kind])} · ${sizeText(x)}`, ...laps, ...say, ...(r.rules.length > 1 ? [`${uiText('걸린 규칙')}: ${ruleText(r.rules[r.rule(x.a, x.b)]!, uiText)}`] : []), ...moved].join('\n'), 'Clash');
  }

  private saveCsv(r: ClashResult, rows: number[]): Promise<void> {
    const [d, shift] = [this.diff, this.host.index()?.shift ?? [0, 0, 0]];
    const store = this.seen[r.ask.gap ? 1 : 0];
    const more: MoreCells | undefined = this.asked ? (list) => lapSheet(list, (x) => this.laps.get(lapKey(x)), uiText) : undefined;
    const sheet = (): Promise<string> => (d ? this.pasts!.turnsCsv(d, r, shift, uiText, { at: (...of) => store.at(...of), keyOf: (x) => this.keyOf(x) }, more) : clashCsv(r, rows, shift, uiText, termsOf(r, { only: this.chip, usual: this.natural, unseen: this.unseen }), (x) => store.at(this.keyOf(x), x.depth, x.raw), more));
    // 앞에 저장한 파일과 이름이 같으면 덮어쓰기 쉽다
    return saveSheet(this.host, sheet, uiText(wordsOf(r).title) + (d ? `-${uiText('견준 결과')}` : ''));
  }
}
