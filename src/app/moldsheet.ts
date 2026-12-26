/**
 * 거푸집 넓이표(101차, 순수 — DOM 없음): 콘크리트 부재의 갈래와 면마다 거푸집을 대는 넓이를 번호와 층으로 나눠 적는다. 모아 재는 것은 moldjobs.ts, 줄을 더하고 쪽에 놓는 것은 물량 내역서(bill.ts · billsheet.ts)와 같다.
 *
 * - 셈의 규칙은 나라와 계약마다 다르다. 어느 규칙을 따랐다고 적지 않고, 표의 머리에 무엇을 넣고 무엇을 뺐는지와 그 넓이를 적는다
 * - 끝에 닿아서 뺀 넓이를 번호의 짝마다 적는다: 앞의 번호의 면에서 뒤의 번호에 닿은 만큼이다. 두 부재가 닿으면 저마다의 면에서 뺀다
 */
import type { BillRow, Group } from './bill';
import { ListBoard, type TitleKey } from './billsheet';
import { fmtCount, fmtNum } from './format';
import type { MoldsFound } from './moldjobs';
import { MEMBER_WORDS, MEMBERS, moldKind } from './moldname';
import { sumOf } from './money';
import { uiText } from './screen';

export class MoldBoard extends ListBoard<MoldsFound> {
  get stuffs(): MoldsFound['stuffs'] {
    return this.found.stuffs;
  }
  protected headOf(_: Group): string {
    return uiText('거푸집을 대는 넓이');
  }
  protected wordOf(_: Group): string {
    return uiText('거푸집');
  }
  protected override title(key: TitleKey): string {
    return key === 'name' ? uiText('부재와 면') : super.title(key);
  }
  protected override lapIn(): ReturnType<ListBoard['lapIn']> {
    return { head: '다른 콘크리트에 닿아서 뺀 넓이', csv: '닿아서 뺀 것', measure: 'area', at: (to) => uiText(`${to}에 닿은 자리`) };
  }
  /** 넓이 하나를 단위와 함께 */
  areaText(v: number): string {
    const { symbol, toSI } = this.units.area;
    return `${fmtNum(Number((v / toSI).toPrecision(5)))} ${symbol}`;
  }
  /** 줄들에 적은 넓이의 합 */
  private wholeText(rows: readonly BillRow[]): string {
    return this.areaText(sumOf(rows.flatMap((r) => r.lines.map((l) => l.total))) * this.units.area.toSI);
  }
  /** 땅의 높이(파일의 층 높이와 같은 기준) */
  private get groundText(): string {
    return this.found.set.ground === undefined ? uiText('맨 아래층의 바닥') : this.say(this.found.set.ground);
  }
  protected notes(): string[] {
    const { found: { sums: s, set, site, stuffs } } = this;
    const area = (v: number): string => this.areaText(v);
    const named = (use: string): string => stuffs.filter((x) => x.use === use).map((x) => x.name || uiText('재료 모름')).join(' · ');
    const [forms, touch] = [named('form'), named('touch')];
    return [
      ...(this.rows.length ? [`${uiText(`거푸집을 모두 더하면 ${this.wholeText(this.rows)}입니다.`)} ${MEMBERS.flatMap((m) => ((l) => (l.length ? [`${uiText(MEMBER_WORDS[m])} ${this.wholeText(l)}`] : []))(this.rows.filter((r) => moldKind(r.stuff).member === m))).join(' · ')}`] : []),
      uiText('넣은 것: 콘크리트 부재의 옆면과 밑면, 벽과 바닥판의 속에 뚫린 개구부의 옆면. 층마다 나누는 층은 부재가 든 층입니다.'),
      uiText('뺀 것: 다른 콘크리트에 닿거나 파고든 데(틈 2 mm까지). 두 부재가 닿으면 저마다의 면에서 뺍니다. 콘크리트가 아닌 것에 닿은 데는 빼지 않았습니다.'),
      ...(s.shared > 1e-6 ? [uiText(`두 부재의 겉이 한자리에 겹쳐 그려진 ${area(s.shared)}는 한 번만 셌습니다. 앞선 것이 셉니다: 기초, 바닥판, 기둥, 보, 벽, 계단, 그 밖.`)] : []),
      set.steep === undefined ? uiText('위를 보는 면에는 대지 않습니다.') + (s.tilted > 1e-6 ? ` ${uiText(`기울기가 45°까지인 기운 윗면 ${area(s.tilted)}가 거기 들어 있습니다.`)}` : '') : uiText(`위를 보는 면은 기울기가 ${fmtNum(set.steep)}°보다 클 때만 댑니다.`) + (s.tilted > 1e-6 ? ` ${uiText(`대지 않은 기운 윗면은 ${area(s.tilted)}입니다.`)}` : ''),
      ...(s.ground > 1e-6 ? [`${uiText(`땅에 닿은 밑면: 기초의 밑면과, 높이가 ${this.groundText}보다 높지 않은 밑면입니다.`)} ${set.soil === 'in' ? uiText('표에 넣었습니다.') : set.soil === 'out' ? uiText(`넣지 않은 넓이는 ${area(s.ground)}입니다.`) : uiText(`넣지 않은 넓이는 ${area(s.ground)}입니다. 넣을지 아직 고르지 않았습니다: 땅에 바로 치는지 버림 콘크리트가 있는지는 파일에 적혀 있지 않습니다.`)}`] : []),
      uiText('땅에 바로 대고 치는 옆면이 있는지는 파일에 적혀 있지 않아 모두 넣었습니다.'),
      set.hole === undefined ? uiText('구멍은 크기와 상관없이 빼고, 그 옆면을 넣었습니다.') : uiText(`넓이가 ${area(set.hole)}보다 작은 구멍은 빼지 않고 그 옆면도 넣지 않았습니다: ${fmtCount(s.holes)}개. 부재의 가장자리에 닿은 구멍은 크기와 상관없이 뺍니다.`),
      ...(set.joint === undefined ? [] : [uiText(`닿은 자리의 넓이가 ${area(set.joint)}보다 작은 접합부는 넓은 쪽의 면에서 빼지 않았습니다: ${fmtCount(s.joints)}곳, ${area(s.joined)}. 닿은 부재의 좁은 끝은 넣지 않았습니다.`)]),
      ...(set.high === undefined ? [] : [uiText(`높은 곳: 밑면에서 바로 밑의 콘크리트까지가 ${this.say(set.high)}보다 높은 데입니다. 밑에 콘크리트가 없으면 맨 아래층의 바닥까지로 봤습니다(${area(s.bare)}).`)]),
      ...(this.rows.some((r) => r.stuff.split('.')[2] !== '0') ? [uiText('굽은 면은 원호로 바로잡은 넓이입니다. 기운 면은 수직이나 수평에서 0.5° 넘게 벗어난 것이고, 면을 따라 잰 넓이입니다.')] : []),
      ...(forms ? [`${uiText('콘크리트로 본 재료:')} ${forms}`] : []),
      ...(touch ? [`${uiText('닿은 데만 뺀 재료:')} ${touch}`] : []),
      ...(site.made && set.place !== false ? [uiText(`공장이나 현장 밖에서 만든다고 파일에 적힌 부재 ${fmtCount(site.made)}개는 제 면을 넣지 않고 닿은 데만 뺐습니다.`)] : []),
      ...(site.thick ? [uiText(`켜의 자리를 알 수 없어 온 두께의 겉으로 잰 것 ${fmtCount(site.thick)}개`)] : []),
      ...(site.piles ? [uiText(`말뚝 ${fmtCount(site.piles)}개의 면은 넣지 않았습니다.`)] : []),
      ...this.costNotes(),
      ...(this.files.length ? [`${uiText('함께 센 겹친 파일:')} ${this.files.join(' · ')}`] : []),
    ];
  }
}
