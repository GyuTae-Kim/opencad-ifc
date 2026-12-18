// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIAGNOSTIC_TEXT, diagnosticsView } from '../../src/app/panels';

const root = join(import.meta.dirname, '../..');
const source = (path: string): string => readFileSync(join(root, path), 'utf8');

/** 진단을 내는 곳의 코드: 모델 진단(diagnose), 열기 경고(OpenWarning — 워커 session.ts가 진단에 더한다), 앱의 형상 진단(renderDiagnostics) */
function emittedCodes(): string[] {
  const model = [...source('src/ifc/model/diagnostics.ts').matchAll(/out\.push\(\{ code: '([\w-]+)'/g)].map((m) => m[1]!);
  const warning = /export interface OpenWarning \{\s*code: ([^;]+);/.exec(source('src/ifc/parse/open.ts'))![1]!;
  const open = [...warning.matchAll(/'([\w-]+)'/g)].map((m) => m[1]!);
  const app = [...source('src/app/app.ts').matchAll(/list\.push\(\{ code: '([\w-]+)'/g)].map((m) => m[1]!);
  return [...new Set([...model, ...open, ...app])].sort();
}

describe('diagnostics panel', () => {
  it('labels exactly the codes the model, the open warnings and the app emit (no code shows bare)', () => {
    const codes = emittedCodes();
    // 훑기가 세 곳을 모두 찾았는지
    for (const code of ['noQuantities', 'uncontained', 'farFromOrigin', 'zip-multiple', 'schema-alias', 'geometryFailed']) expect(codes).toContain(code);
    expect(Object.keys(DIAGNOSTIC_TEXT).sort()).toEqual(codes);
  });

  it('shows the label with the count and the file text, not the code', () => {
    const el = diagnosticsView([
      { code: 'noQuantities', level: 'info', count: 14 },
      { code: 'zip-multiple', level: 'warn', count: 2, detail: 'model.ifc' },
    ]);
    const text = el.textContent!;
    expect(text).toContain('수량(Qto)이 없는 요소');
    expect(text).toContain('14');
    expect(text).toContain('ZIP 안 IFC 파일 가운데 가장 큰 것을 열었습니다');
    expect(text).toContain('model.ifc');
    expect(text).not.toMatch(/noQuantities|zip-multiple/);
  });
});
