/** 겹친 파일을 합치며 이름과 내용이 모두 같은 재질·분류·도면층을 하나로(65차 — same.ts). 답은 표(samemake.ts)와, 실제로 일하는 차례를 밟은 보기의 손으로 적은 수에서 낸다 */
import { describe, expect, it } from 'vitest';
import type { MergeNote } from '../../../src/contracts';
import { dice } from './mergejumble';
import { merge, sound } from './mergekit';
import { plain, plainArgs, plainText } from './plainstep';
import { dealSame, makeSame, readSame, type Mat, type Pack, type SameSpec, type Sheet, type Sys } from './samemake';
import { checkSame } from './sameround';
import { deals } from './storeyround';

const spec = (o: Partial<SameSpec>): SameSpec => ({ schema: 'IFC4', unit: 'mm', walls: [], ...o });
/** 창이 말할 것: 갈래마다 하나로 한 수와, 따로 둔 것마다 다른 칸 */
const says = (notes: readonly MergeNote[]) => ({
  one: notes.find((n) => n.code === 'one')?.per,
  held: notes.find((n) => n.code === 'oneHeld')?.detail,
  apart: notes.filter((n) => n.code === 'oneApart').flatMap((n) => n.unlike!.map(([name, f]) => `${n.kin} ${name}: ${f}`)),
});
const concrete = (o: Partial<Mat> = {}): Mat => ({ n: '콘크리트', props: [['Pset_MaterialCommon', [['MassDensity', ['density', 2400]]]]], look: { rgb: [0.5, 0.5, 0.5], n: '회색' }, ...o });
const uniclass = (edition = '1'): Sys => ({ sys: true, n: 'Uniclass 2015', source: 'NBS', edition, date: '2020-01-02' });
const wall = (n: string, m?: Mat | Pack, more: Partial<SameSpec['walls'][number]> = {}): SameSpec['walls'][number] => ({ n, m, ...more });
const layers = (parts: Pack['parts'], n = '외벽'): Pack => ({ k: 'layers', n, parts });

describe('같은 재질·분류·도면층을 하나로', () => {
  it('건축(mm) → 구조(m) → 설비(ft)를 합치면 받는 쪽의 재질 목록에 콘크리트가 하나다', async () => {
    const insulation = (thick: number): Mat => ({ n: '단열재', props: [['치수', [['두께', ['len', thick]]]]] });
    const outer = (): Pack => layers([{ m: concrete(), thick: 0.2, vent: 'F' }, { m: insulation(0.05), thick: 0.05, vent: 'F' }]);
    const { made, want } = await checkSame([
      spec({ walls: [wall('건축 벽', outer(), { on: 'usage', cls: [{ code: 'Ss_25', n: 'Wall', up: uniclass() }], sheets: [[{ n: 'A-WALL' }, 'rep']] })] }),
      spec({ unit: 'm', walls: [wall('구조 벽', outer(), { cls: [{ code: 'Ss_25', n: 'Wall', up: uniclass() }], sheets: [[{ n: 'A-WALL' }, 'item']] }), wall('구조 기둥', concrete())] }),
      spec({ unit: 'ft', walls: [wall('설비 받침', concrete(), { sheets: [[{ n: 'A-WALL' }, 'rep'], [{ n: 'M-DUCT' }, 'item']] }), wall('설비 벽', layers([{ m: concrete(), thick: 0.2, vent: 'F' }]), { cls: [{ code: 'Ss_25', n: 'Wall', up: uniclass('2') }] })] }),
    ]);
    // 손으로 센 것: 재질은 콘크리트와 단열재, 켜 세트는 외벽(두 켜)과 외벽(한 켜), 분류는 두 판의 체계와 항목, 도면층은 A-WALL과 M-DUCT
    expect(want.left).toEqual([2, 2, 4, 2]);
    // 구조의 콘크리트는 켜와 기둥이 저마다 지은 둘이다
    expect(says(made.parts[0]!.notes)).toEqual({ one: [3, 1, 2, 1], apart: [] });
    expect(says(made.parts[1]!.notes)).toEqual({ one: [2, 0, 0, 1], apart: ['build 외벽: count', 'class Uniclass 2015: edition', 'class Ss_25: parent'] });
  });

  it('하나만 다르면 따로 두고 무엇이 다른지 말한다', async () => {
    const base = spec({ walls: [wall('가', concrete({ text: '구조용', cat: 'concrete', cls: [{ code: 'Pr_20', n: 'Structural', up: uniclass() }] }))] });
    const tries: [string, Partial<Mat>][] = [
      ['text', { text: '무근' }],
      ['category', { cat: '' }],
      ['props', { props: [['Pset_MaterialCommon', [['MassDensity', ['density', 2400.001]]]]] }],
      ['props', { props: [['Pset_Concrete', [['MassDensity', ['density', 2400]]]]] }],
      ['look', { look: { rgb: [0.5, 0.5, 0.501], n: '회색' } }],
      ['class', { cls: [{ code: 'Pr_20', n: 'Structural', up: uniclass('2') }] }],
      ['class', { cls: [] }],
      ['name', { n: '콘크리트 ' }],
      ['links', { mix: [{ n: 'Steel' }] }],
    ];
    for (const [field, change] of tries) {
      const { made } = await checkSame([base, spec({ walls: [wall('나', { ...concrete({ text: '구조용', cat: 'concrete', cls: [{ code: 'Pr_20', n: 'Structural', up: uniclass() }] }), ...change })] })]);
      expect(says(made.parts[0]!.notes).apart).toContain(`material ${change.n ?? '콘크리트'}: ${field}`);
    }
  });

  it('켜의 두께·차례·통기·재질과 단면·비율을 가른다', async () => {
    const steel: Mat = { n: 'Steel' };
    const pack = (o: Partial<Pack> = {}): Pack => ({ ...layers([{ m: concrete(), thick: 0.2, vent: 'F' }, { m: steel, thick: 0.01, vent: 'F' }]), ...o });
    const [a, b] = pack().parts as [Pack['parts'][0], Pack['parts'][0]];
    const bits = (share: number): Pack => ({ k: 'bits', n: '창', parts: [{ n: '틀', m: steel, share }, { n: '유리', m: { n: 'Glass' }, share: 0.5 }] });
    const beam = (w: number): Pack => ({ k: 'profiles', n: '보', parts: [{ m: steel, rect: [w, 0.3] }] });
    for (const [field, was, now] of [
      ['thick', pack(), pack({ parts: [{ ...a, thick: 0.2001 }, b] })],
      ['vent', pack(), pack({ parts: [{ ...a, vent: 'U' }, b] })],
      ['order', pack(), pack({ parts: [b, a] })],
      ['count', pack(), pack({ parts: [a, b, b] })],
      ['stuff', pack(), pack({ parts: [{ ...a, m: concrete({ n: 'Concrete' }) }, b] })],
      ['said', pack(), pack({ parts: [{ ...a, n: '바깥' }, b] })],
      ['props', pack(), pack({ parts: [{ ...a, props: [['켜', [['등급', ['label', 'A']]]]] }, b] })],
      ['share', bits(0.5), bits(0.4)],
      ['profile', beam(0.15), beam(0.1501)],
    ] as [string, Pack, Pack][]) {
      const { made } = await checkSame([spec({ walls: [wall('가', was)] }), spec({ unit: 'in', walls: [wall('나', now)] })]);
      expect(says(made.parts[0]!.notes).apart).toEqual([`build ${was.n}: ${field}`]);
      // 같은 것은 단위가 달라도 하나다
      const same = await checkSame([spec({ walls: [wall('가', was)] }), spec({ unit: 'ft', walls: [wall('나', structuredClone(was))] })]);
      expect(says(same.made.parts[0]!.notes).one![1]).toBe(1);
    }
  });

  it('도면층은 항목을 이어 하나로 하고, 뒤의 파일끼리만 같은 것도 그렇게 한다', async () => {
    const [plan, styled]: Sheet[] = [{ n: 'S-COL' }, { n: 'E-LIGHT', shown: ['T', 'F', 'F'], rgb: [1, 0, 0] }];
    const { made } = await checkSame([
      spec({ walls: [wall('가', undefined, { sheets: [[{ n: 'A-WALL' }, 'rep']] })] }),
      spec({ walls: [wall('나', undefined, { sheets: [[plan!, 'rep'], [styled!, 'item']] })], lost: true }),
      spec({ walls: [wall('다', undefined, { sheets: [[structuredClone(plan!), 'item'], [structuredClone(styled!), 'rep'], [{ ...styled!, shown: ['F', 'F', 'F'] }, 'rep']] })] }),
    ], () => 0.3);
    expect(says(made.parts[1]!.notes)).toEqual({ one: [0, 0, 0, 2], apart: ['sheet E-LIGHT: shown'] });
    const list = plain(plainText(made.out)).filter((p) => p.type.startsWith('IFCPRESENTATIONLAYER'));
    expect(list.map((p) => [plainArgs(p)[0], plainArgs(p)[2]!.split(',').length])).toEqual([["'A-WALL'", 1], ["'S-COL'", 3], ["'E-LIGHT'", 3], ["'E-LIGHT'", 1]]);
  });

  it('한 파일 안의 같은 것끼리는 그대로 두고, 앞 파일에 같은 것이 있으면 둘 다 그것이 된다', async () => {
    const twice = (): SameSpec => spec({ walls: [wall('가', concrete()), wall('나', concrete())] });
    const alone = await checkSame([spec({ walls: [wall('다')] }), twice()]);
    expect(alone.want.left[0]).toBe(2);
    const both = await checkSame([{ ...twice(), walls: [wall('라', concrete()), wall('마', concrete())] }, twice()]);
    // 처음 연 파일의 둘은 그대로다
    expect([both.want.left[0], says(both.made.parts[0]!.notes).one![0]]).toEqual([2, 2]);
  });

  /** 문장을 그대로 더한다 */
  const plus = (text: string, lines: string): string => text.replace(/\nENDSEC;\nEND-ISO/, `\n${lines.trim()}\nENDSEC;\nEND-ISO`);
  const idOf = (text: string, type: string, nth = 0): string => `#${plain(text).filter((p) => p.type === type)[nth]!.id}`;

  it('켜만 따로 가리키는 것이 있거나 분류 체계에 항목의 나무가 달렸으면 따로 둔다', async () => {
    const set = spec({ walls: [wall('가', layers([{ m: concrete(), thick: 0.2, vent: 'F' }]))] });
    const [a, b] = [makeSame(set), makeSame({ ...set, walls: [{ ...set.walls[0]!, n: '나' }] })];
    const odd = plus(b, `#9001=IFCRELASSOCIATESMATERIAL('0000000000000000009001',$,$,$,(${idOf(b, 'IFCBUILDING')}),${idOf(b, 'IFCMATERIALLAYER')});`);
    const m = await merge(a, [[odd]], { same: true });
    expect(says(m.parts[0]!.notes)).toEqual({ one: [1, 0, 0, 0], held: '외벽', apart: [] });
    sound(m, a, odd);

    const old = spec({ schema: 'IFC2X3', walls: [wall('가', undefined, { cls: [{ code: 'Ss_25', n: 'Wall', up: uniclass() }] })] });
    const [c, d] = [makeSame(old), makeSame({ ...old, walls: [{ ...old.walls[0]!, n: '나' }] })];
    const tree = plus(d, `#9001=IFCCLASSIFICATIONNOTATIONFACET('Ss');\n#9002=IFCCLASSIFICATIONITEM(#9001,${idOf(d, 'IFCCLASSIFICATION')},'Systems');`);
    const n = await merge(c, [[tree]], { same: true });
    // 체계는 남지만 항목은 내용이 같은 체계의 것이라 하나로 한다
    expect(says(n.parts[0]!.notes)).toEqual({ one: [0, 0, 1, 0], held: 'Uniclass 2015', apart: [] });
    sound(n, c, tree);
    // 나무가 처음 연 파일에 있으면 그것을 쓴다
    const back = await merge(tree, [[c]], { same: true });
    expect(says(back.parts[0]!.notes)).toEqual({ one: [0, 0, 2, 0], apart: [] });
  });

  it('서로를 가리키는 재질은 하나로 하지 않고, IFC2X3의 표기는 조각의 글로 견준다', async () => {
    const ring = (n: string): string => {
      const t = makeSame(spec({ walls: [wall(n, { n: '갑' })], idle: [{ n: '을' }] }));
      const [x, y] = [idOf(t, 'IFCMATERIAL'), idOf(t, 'IFCMATERIAL', 1)];
      return plus(t, `#9001=IFCMATERIALRELATIONSHIP($,$,${x},(${y}),$);\n#9002=IFCMATERIALRELATIONSHIP($,$,${y},(${x}),$);`);
    };
    const [a, b] = [ring('가'), ring('나')];
    const m = await merge(a, [[b]], { same: true });
    expect(says(m.parts[0]!.notes)).toEqual({ one: [0, 0, 0, 0], apart: ['material 갑: links', 'material 을: links'] });
    expect(sound(m, a, b).filter((p) => p.type === 'IFCMATERIAL').length).toBe(4);

    const note = (n: string, codes: string[]): string => {
      const t = makeSame(spec({ schema: 'IFC2X3', walls: [wall(n)] }));
      return plus(t, `${codes.map((c, i) => `#${9001 + i}=IFCCLASSIFICATIONNOTATIONFACET('${c}');`).join('\n')}\n#9010=IFCCLASSIFICATIONNOTATION((${codes.map((_, i) => `#${9001 + i}`)}));\n#9011=IFCRELASSOCIATESCLASSIFICATION('0000000000000000009011',$,$,$,(${idOf(t, 'IFCWALL')}),#9010);`);
    };
    const files = [note('가', ['A', '12']), note('나', ['12', 'A']), note('다', ['A', '13'])];
    const o = await merge(files[0]!, [[files[1]!], [files[2]!]], { same: true });
    expect(o.parts.map((p) => says(p.notes).one![2])).toEqual([1, 0]);
    expect(sound(o, ...files).filter((p) => /NOTATION/.test(p.type)).length).toBe(6);
  });

  it('속성에 단 바깥 참조와 여럿을 한 번에 가리키는 승인도 내용이고, 빠진 것만 목록에서 뺀다', async () => {
    const one = (n: string, where: string, all: boolean): string => {
      const t = makeSame(spec({ walls: [wall(n, concrete()), wall(`${n}2`, { n: `홀로 ${n}` })] }));
      const list = plain(t).filter((p) => p.type === 'IFCMATERIAL').map((p) => `#${p.id}`);
      return plus(t, `#9001=IFCLIBRARYREFERENCE('${where}',$,$,$,$,$);\n#9002=IFCEXTERNALREFERENCERELATIONSHIP($,$,#9001,(${idOf(t, 'IFCPROPERTYSINGLEVALUE')}));\n#9003=IFCAPPROVAL('1','승인',$,$,$,$,$,$,$);\n#9004=IFCRESOURCEAPPROVALRELATIONSHIP($,$,(${all ? list : list[0]}),#9003);`);
    };
    const [a, b, c] = [one('가', 'https://a.test/1', false), one('나', 'https://a.test/1', true), one('다', 'https://a.test/2', false)];
    const m = await merge(a, [[b], [c]], { same: true });
    expect(m.parts.map((p) => says(p.notes))).toEqual([{ one: [1, 0, 0, 0], apart: [] }, { one: [0, 0, 0, 0], apart: ['material 콘크리트: props'] }]);
    const list = sound(m, a, b, c);
    // 둘째 파일의 승인은 하나로 하지 않은 재질만 가리킨다. 속성에 단 참조는 속성과 함께 빠진다
    expect(list.filter((p) => p.type === 'IFCRESOURCEAPPROVALRELATIONSHIP').map((p) => p.refs.length - 1)).toEqual([1, 1, 1]);
    expect(list.filter((p) => p.type === 'IFCLIBRARYREFERENCE').length).toBe(2);
  });

  it('켜지 않으면 견주지 않고, 켜면 처음 연 파일은 도면층의 목록 말고는 바이트가 그대로다', async () => {
    const [a, b] = ['가', '나'].map((n) => makeSame(spec({ walls: [wall(n, concrete(), { sheets: [[{ n: 'A-WALL' }, 'rep']] })] })));
    const off = await merge(a!, [[b!]]);
    expect(off.parts[0]!.notes.filter((n) => /^one/.test(n.code))).toEqual([]);
    expect(sound(off, a!, b!).filter((p) => p.type === 'IFCMATERIAL').length).toBe(2);
    const on = plainText((await merge(a!, [[b!]], { same: true })).out);
    const lines = a!.split('ENDSEC;\nEND-ISO')[0]!.trimEnd().split('\n').filter((l) => /^#/.test(l));
    const kept = new Set(on.split('\n'));
    expect(lines.map((l) => Buffer.from(l).toString('latin1')).filter((l) => !kept.has(l))).toEqual([expect.stringMatching(/IFCPRESENTATIONLAYERASSIGNMENT/)]);
  });

  it('앱에서 붙인 분류도 처음 연 파일의 것으로 보고, .ifczip의 안도 같다', async () => {
    const file = (n: string, code: string): string => makeSame(spec({ schema: 'IFC4X3_ADD2', walls: [wall(n, undefined, { cls: [{ code, n: 'Wall', up: { sys: true, n: 'Uniclass 2015' } }], sheets: [[{ n: 'A-WALL' }, 'rep']] })] }));
    const [a, b] = [file('가', 'Ss_20'), file('나', 'Ss_25')];
    const edit = (w: Parameters<NonNullable<NonNullable<Parameters<typeof merge>[2]>['edit']>>[0]): void =>
      void w.apply({ c: 'classify', targets: [plain(a).find((p) => p.type === 'IFCWALL')!.id], system: { name: 'Uniclass 2015' }, ref: { identification: 'Ss_25', name: 'Wall' } });
    const [m, zipped] = [await merge(a, [[b]], { same: true, edit }), await merge(a, [[b]], { same: true, edit, zip: true })];
    expect(says(m.parts[0]!.notes)).toEqual({ one: [0, 0, 2, 1], apart: [] });
    const list = sound(m, a, b);
    expect(list.filter((p) => /^IFCCLASSIFICATION/.test(p.type)).length).toBe(3);
    expect(zipped.out.length).toBeGreaterThan(m.out.length);
    // 압축하지 않고 넣으므로 안의 글이 그대로 들어 있다(머리와, 앱이 붙인 관계의 GlobalId는 때마다 다르다)
    const [one, two] = [m, zipped].map((x) => plainText(x.out).replace(/IFCRELASSOCIATESCLASSIFICATION\('[^']*'/g, ''));
    expect(two).toContain(one!.slice(one!.indexOf('DATA;')));
  });

  it('층·건물 묶기와 함께 켜도 층과 자리와 관계는 그 묶기의 답과 같다', async () => {
    const sum: Record<string, number> = {};
    for (let seed = 1; seed <= 40; seed++) await deals(seed, sum, seed % 2 === 0, seed % 3 > 0, true);
    expect(sum['하나로 한 재질·분류']).toBeGreaterThan(5);
    expect(sum['묶은 층']).toBeGreaterThan(10);
  });

  it('무작위 표 40벌: 다른 것을 하나로 하지 않고 같은 것을 따로 두지 않는다', async () => {
    const seen = new Map<string, number>();
    const up = (k: string, n = 1): void => void seen.set(k, (seen.get(k) ?? 0) + n);
    for (let seed = 1; seed <= 40; seed++) {
      const r = dice(seed);
      const specs = dealSame(r, up);
      const { made, want, texts } = await checkSame(specs, r);
      want.joined.slice(1).forEach((l) => l.forEach((n, i) => up(`하나로 ${i}`, n)));
      if (seed % 4) continue;
      // 한 번에 셋 = 둘을 합쳐 저장하고 다시 열어 셋째
      const half = await merge(texts[0]!, [[texts[1]!]], { same: true });
      const twice = await merge(half.out, [[texts[2]!]], { same: true });
      expect(readSame(plain(plainText(twice.out)), specs[0]!.unit)).toEqual(readSame(plain(plainText(made.out)), specs[0]!.unit));
      expect(says(twice.parts[0]!.notes)).toEqual(says(made.parts[1]!.notes));
    }
    for (const kin of [0, 1, 2, 3]) expect(seen.get(`하나로 ${kin}`)).toBeGreaterThan(10);
  });
});
