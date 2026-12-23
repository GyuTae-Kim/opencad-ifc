/**
 * 50차: 개발 컴퓨터에서 시험을 돌릴 때 vitest 일꾼은 하나만 띄운다(정하지 않으면 코어 수만큼 떠서 다른 일을 멈춰 세운다). CI는 그대로 둔다.
 */
export const localWorkers: { maxWorkers?: number } = process.env.CI ? {} : { maxWorkers: 1 };
