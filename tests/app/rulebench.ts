/** 「규칙을 한 파일로」 칸(129차 — ruledesk.ts)을 모는 도우미: 네 창의 시험이 함께 쓴다 */
import { until } from './fakes';

export const ruleDesk = (): HTMLElement => [...document.querySelectorAll('.sheet-dlg details')].find((d) => d.querySelector('summary')!.textContent === '규칙을 한 파일로') as HTMLElement;
export const ruleSaid = (): string => ruleDesk().querySelector('.rule-told')!.textContent!;
export const pressRule = (label: string): void => [...ruleDesk().querySelectorAll('button')].find((b) => b.textContent === label)!.click();
/** 규칙 파일을 연다 */
export async function openRules(rules: object): Promise<void> {
  const input = ruleDesk().querySelector<HTMLInputElement>('input[type="file"]')!;
  // jsdom의 File에는 arrayBuffer가 없다
  const bytes = new TextEncoder().encode(JSON.stringify({ app: 'opencad-ifc', kind: 'rules', version: 1, rules }));
  Object.defineProperty(input, 'files', { configurable: true, value: [Object.assign(new File([bytes], '규칙.json'), { arrayBuffer: async () => bytes })] });
  const was = ruleSaid();
  input.dispatchEvent(new Event('change'));
  await until(() => ruleSaid() !== was);
}
/** 열고, 그 갈래를 파일의 것으로 골라 바꾼다 */
export async function takeRules(kind: string, rules: object): Promise<void> {
  await openRules({ [kind]: rules });
  ruleDesk().querySelectorAll<HTMLInputElement>(`input[name="rule-${kind}"]`)[1]!.click();
  pressRule('고른 대로 바꾸기');
}
