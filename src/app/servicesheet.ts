/**
 * 설비 물량표(94차, 순수 — DOM 없음): 배관 · 덕트 · 전선관 · 보온의 크기마다의 길이와 겉넓이, 이음쇠 · 밸브 · 기구의 수를 계통마다 나눠 적는다. 모으는 것은 servicejobs.ts, 줄을 더하고 쪽에 놓는 것은 물량 내역서(bill.ts · billsheet.ts)와 같다.
 *
 * - 크기는 형상에서 잰 바깥 치수다. 둥근 것은 지름(Ø), 네모는 폭×높이다. 파일에 적힌 호칭은 잰 것과 다를 때만 함께 적는다. 같은 관의 일부에만 적혀 있으면 그렇다고 말한다(95차)
 * - 파일에 적힌 길이가 있으면 비고에 그 합을 적고, 형상과 다른 것의 수를 말한다
 */
import type { ServiceKind } from '../contracts';
import type { BillRow, Group, Measure, RunSize } from './bill';
import { ListBoard, type TitleKey } from './billsheet';
import { fmtCount, fmtNum } from './format';
import type { ServicesFound } from './servicejobs';
import { uiText } from './screen';

/** 설비의 갈래의 이름(사전 열쇠) */
export const SERVICE_WORDS = { pipe: '배관', duct: '덕트', carrier: '전선관과 케이블 트레이', cable: '케이블', flow: '갈래를 모르는 관', cover: '보온과 피복', fitting: '이음쇠', device: '밸브, 기구, 장비' } as const satisfies Record<ServiceKind, string>;
const HEADS: Readonly<Partial<Record<Group, string>>> = SERVICE_WORDS;
/** 이음쇠의 클래스와 종류의 이름(사전 열쇠). 없는 것은 파일의 낱말 그대로 */
const CLASSES: Readonly<Record<string, string>> = { IfcPipeFitting: '배관', IfcDuctFitting: '덕트', IfcCableCarrierFitting: '전선관과 케이블 트레이', IfcCableFitting: '케이블' };
const TYPES: Readonly<Record<string, string>> = { BEND: '엘보', JUNCTION: '티(갈래)', TRANSITION: '리듀서', OBSTRUCTION: '막음쇠', FLEXIBLESEGMENT: '플렉시블', CONDUITSEGMENT: '전선관', CABLETRAYSEGMENT: '케이블 트레이', CABLELADDERSEGMENT: '케이블 래더' };
const typed = (pre: string): string => (Object.hasOwn(TYPES, pre) ? uiText(TYPES[pre]!) : pre);

/** 표에서 센 것 */
export interface ServiceCounts {
  /** 품목의 수, 계통이 적히지 않은 것, 크기를 모르는 입구가 있는 이음쇠, 파일의 값이 형상과 다른 것 */
  kinds: number;
  loose: number;
  blind: number;
  differs: number;
}

export class ServiceBoard extends ListBoard<ServicesFound> {
  protected headOf(group: Group): string {
    return uiText(HEADS[group]!);
  }
  protected wordOf(group: Group): string {
    return uiText(HEADS[group]!);
  }
  protected override markOf(mark: string): string {
    // 더하는 기호(+)와 섞이지 않게 계통끼리는 빗금으로 잇는다
    return mark ? mark.split(' + ').map((s) => s.trim() || uiText('이름 없는 계통')).join(' / ') : uiText('계통 없음');
  }
  /** 계통의 이름은 「SA-1」처럼 수로 끝나기도 한다 */
  protected override pairOf(mark: string, value: number): string {
    return `${this.markOf(mark)}: ${fmtNum(value)}`;
  }
  protected override title(key: TitleKey): string {
    return key === 'name' ? uiText('품목') : key === 'from' || key === 'each' ? uiText('계통마다') : key === 'mark' ? uiText('계통') : super.title(key);
  }
  protected override calledOf(measure: Measure): string {
    return measure === 'area' ? uiText('겉넓이') : super.calledOf(measure);
  }
  private sizeText({ form, w, h }: RunSize): string {
    return form === 'round' ? `Ø${this.say(w)}` : `${this.say(w)}×${this.say(h)}${form === 'oval' ? ` ${uiText('타원형')}` : ''}`;
  }
  private sizesOf({ svc }: BillRow): string {
    const { sizes, least } = svc!;
    return sizes.map((s) => this.sizeText(s)).join(' × ') + (least ? ` → ${this.sizeText(least)}` : '');
  }
  private nominalOf({ svc }: BillRow): string {
    return svc!.nominal?.map((v) => this.say(v)).join('×') ?? '';
  }
  override nameOf(row: BillRow): string {
    const { group, stuff, word } = row;
    const { cls, pre, type, thick, on } = row.svc!;
    const nominal = this.nominalOf(row);
    const sized = [this.sizesOf(row), nominal && uiText(row.parts.some((p) => p.svc!.silent) ? `호칭 ${nominal}(일부에만 적힘)` : `호칭 ${nominal}`)].filter(Boolean).join(', ');
    const made = word ? uiText(stuff) : stuff;
    if (group === 'cover') return [made, thick == null ? uiText('두께 모름') : uiText(`두께 ${this.say(thick)}`), (on!.length ? on!.map((s) => this.sizeText(s)).join(' × ') : this.sizesOf(row))].filter(Boolean).join(' · ');
    if (group === 'fitting') return [Object.hasOwn(CLASSES, cls) ? uiText(CLASSES[cls]!) : cls, typed(pre), type, sized, made].filter(Boolean).join(' · ');
    if (group === 'device') return [cls, pre, type, sized, made].filter(Boolean).join(' · ');
    return [made, typed(pre), sized].filter(Boolean).join(' · ');
  }
  protected override noteOf(row: BillRow): string {
    const count = (of: (p: BillRow['parts'][number]) => unknown): number => row.parts.filter(of).length;
    const [blind, odd] = [count((p) => p.blind), count((p) => p.odd)];
    const told = row.parts.filter((p) => p.told !== undefined);
    const whys = [...new Set(row.parts.flatMap((p) => p.why ?? []))];
    const { toSI, symbol } = this.units.length;
    return [
      super.noteOf(row),
      whys.length ? `${uiText('까닭:')} ${whys.map((w) => uiText(w)).join(', ')}` : '',
      odd ? uiText(`파일의 값이 형상과 다른 것 ${fmtCount(odd)}개`) : '',
      odd && told.length ? uiText(`파일에 적힌 길이의 합 ${fmtNum(Number((told.reduce((s, p) => s + p.told!, 0) / toSI).toPrecision(5)))} ${symbol}(${fmtCount(told.length)}개)`) : '',
      blind ? uiText(`크기를 모르는 입구가 있는 것 ${fmtCount(blind)}개`) : '',
    ].filter(Boolean).join(' · ');
  }
  protected notes(): string[] {
    const { found, rows } = this;
    const has = (...l: Group[]): boolean => rows.some((r) => l.includes(r.group));
    const runs = has('pipe', 'duct', 'carrier', 'cable', 'flow', 'cover');
    return [
      ...(runs ? [uiText('길이와 크기는 형상에서 쟀습니다. 길이는 단면의 가운데를 따라 잰 것이고, 크기는 바깥 치수입니다. 둥근 것은 지름(Ø), 네모난 것은 폭×높이입니다. 호칭은 파일에 적힌 것이고, 잰 크기와 다를 때만 적었습니다.')] : []),
      ...(rows.some((r) => r.lines.some((l) => l.measure === 'area')) ? [uiText('겉넓이는 바깥 둘레에 길이를 곱한 것입니다. 두 끝의 면은 넣지 않았습니다.')] : []),
      ...(found.short ? [uiText(`단면보다 짧은 토막 ${fmtCount(found.short)}개는 파일이 단면을 민 쪽을 길이로 봤습니다.`)] : []),
      ...(found.guessed ? [uiText(`속이 찬 상자로만 그려진 ${fmtCount(found.guessed)}개는 훨씬 긴 쪽을 길이로 봤습니다.`)] : []),
      uiText('계통과 층은 파일에 적힌 것입니다. 이어진 것을 따라가 짐작하지 않았고, 여러 층을 지나는 것은 든 층에 모두 셌습니다.'),
      ...(rows.some((r) => (r.group === 'fitting' || r.group === 'device') && r.svc!.sizes.length) ? [uiText('이음쇠와 밸브의 크기는 거기 닿은 관의 크기입니다.')] : []),
      ...(found.faced ? [uiText(`이음쇠끼리 맞댄 입구 ${fmtCount(found.faced)}개의 크기는 이음쇠의 형상에서 쟀습니다.`)] : []),
      uiText('볼트, 행거, 용접처럼 형상에 없는 것은 세지 않았습니다. 양에는 할증이 들어 있지 않습니다.'),
      ...this.costNotes(),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
  /** CSV의 끝에 재료 · 크기 · 호칭 · 두께 · 클래스 · 종류를 따로 */
  protected override readonly extra = {
    heads: ['재료', '크기', '호칭', '두께', 'IFC 클래스', '종류'],
    of: (row: BillRow): (string | null)[] => {
      const { cls, pre, thick } = row.svc!;
      return [row.word ? uiText(row.stuff) : row.stuff, this.sizesOf(row), this.nominalOf(row), thick == null ? '' : this.say(thick), cls, pre];
    },
  };
  /** 저장하기 전에 말할 수들 */
  tally(): ServiceCounts {
    const { parts } = this.found;
    const count = (of: (p: (typeof parts)[number]) => unknown): number => parts.filter(of).length;
    return { kinds: this.rows.length, loose: count((p) => !p.mark), blind: count((p) => p.blind), differs: count((p) => p.odd) };
  }
}
