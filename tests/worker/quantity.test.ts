/**
 * 형상에서 셈한 수량(53차) — 진짜 모델 워커로. 답은 모두 손셈이거나, 상자를 칸으로 나눠 따로 셈한 것이다.
 * 부피가 하나로 정해지지 않는 것(겹친 입체·열린 면)은 비우고 까닭을 말하는지를 함께 본다
 */
import { describe, expect, it, vi } from 'vitest';
import type { Filter, ShapeKey, ShapePath, ShapeQuantity } from '../../src/contracts';
import { NO_MATERIAL, NO_SHAPE, SHAPE_NAMES } from '../../src/contracts';
import { Cancelled } from '../../src/app/client';
import { scheduleCsv } from '../../src/app/schedulecsv';
import { WHY } from '../../src/app/solidgauge';
import { QuantityBook } from '../../src/worker/quantity';
import { guid, measured, opened, solidIfc, type El, type Item } from './solidifc';

const KEYS: ShapeKey[] = ['volume', 'surface', 'plan', 'face', 'length', 'height'];
/** 값(없으면 까닭)을 차례대로 */
const said = (q: ShapeQuantity): (number | string)[] => KEYS.map((k) => q.values.find((v) => v.key === k)!).map((v) => v.value ?? v.reason!);
const near = (a: number, b: number, rel = 2e-5): boolean => Math.abs(a - b) <= rel * Math.max(Math.abs(b), 1e-9);
/** 공간 구조가 아닌 모든 것(개구부·부품까지) */
const ALL: Filter = { k: 'tree', spatial: false };
const L_WALL: [number, number][] = [[0, 0], [3000, 0], [3000, 200], [200, 200], [200, 2000], [0, 2000]];

describe('what each kind of element says (hand-worked, mm model with m² and m³)', () => {
  const { bent, plate, apart, kind, overlap, open } = WHY;
  // [이름, 요소, 부피, 겉넓이, 위에서, 넓은 면, 길이, 높이] — 값 하나를 비우면 까닭, null은 보지 않음
  const rows: [string, Omit<El, 'g'>, ...(number | string | null)[]][] = [
    ['곧은 벽', { items: [{ box: [3000, 200, 2400] }] }, 1.44, 16.56, 0.6, 7.2, 3000, 2400],
    ['먼 자리에 돌려 놓은 벽', { at: [2e8, 5.5e8, 0], turn: 33, items: [{ box: [3000, 200, 2400] }] }, 1.44, 16.56, 0.6, 7.2, 3000, 2400],
    ['점을 먼 좌표로 적은 사상 벽', { items: [{ box: [3000, 200, 2400], at: [2e8, 5.5e8, 0] }], map: {} }, 1.44, 16.56, 0.6, 7.2, 3000, 2400],
    // 문 900×2100: 부피 −0.378, 겉 −2·1.89 + 옆 2·0.42 + 위 0.18 − 바닥 0.18, 넓은 면 −1.89. 바닥이 뚫려도 위에서 본 넓이는 그대로
    ['문 뚫린 벽', { items: [{ box: [3000, 200, 2400] }], cuts: [[[900, 200, 2100], [500, 0, 0]]] }, 1.062, 13.62, 0.6, 5.31, 3000, 2400],
    ['켜 100+50+90', { items: [{ box: [3000, 100, 2400] }, { box: [3000, 50, 2400], at: [0, 100, 0] }, { box: [3000, 90, 2400], at: [0, 150, 0] }] }, 1.728, 16.992, 0.72, 7.2, 3000, 2400],
    // 평면이 ㄴ자인 벽 하나: 바닥 0.6 + 0.36, 둘레 10 m. 넓은 면은 바깥 면 5 m × 2.4, 길이는 두께의 가운데로 2.9 + 1.9(67차)
    ['ㄴ자 벽', { items: [{ poly: L_WALL, h: 2400 }] }, 2.304, 25.92, 0.96, 12, 4800, 2400],
    ['거울에 배율 2인 사상', { items: [{ poly: L_WALL, h: 2400 }], map: { mirror: true, scale: 2, at: [100, 0, 0] } }, 18.432, 103.68, 3.84, 48, 9600, 4800],
    // 끝을 비스듬히 자른 벽: 바닥 (3 + 2.8)/2 × 0.2 = 0.58, 옆 7.2 + 6.72 + 0.48 + 0.4√… (빗면 √2·0.2·2.4)
    ['끝을 자른 벽', { items: [{ poly: [[0, 0], [3000, 0], [2800, 200], [0, 200]], h: 2400 }] }, 1.392, 7.2 + 6.72 + 0.48 + Math.SQRT2 * 0.48 + 1.16, 0.58, 7.2, 3000, 2400],
    ['구멍 난 슬래브', { cls: 'IFCSLAB', items: [{ box: [6000, 4000, 200] }], cuts: [[[1000, 1000, 200], [500, 500, 0]]] }, 4.6, 50.8, 23, 23, kind, 200],
    ['기둥', { cls: 'IFCCOLUMN', items: [{ box: [400, 400, 3000] }] }, 0.48, 5.12, 0.16, plate, 3000, 3000],
    ['짧은 받침', { cls: 'IFCCOLUMN', items: [{ box: [300, 300, 200] }] }, 0.018, 0.42, 0.09, plate, bent, 200],
    ['깎은 보', { cls: 'IFCBEAM', items: [{ less: [[6000, 200, 400], [0, 0, 0]], by: [[500, 200, 200], [0, 0, 200]] }] }, 0.46, 7.16, 1.2, plate, 6000, 400],
    // 조각을 나눈 안쪽 면은 길이의 방향이 아니다(3000에 40 기운 빗금). 바닥 0.6, 둘레 6.4 m
    ['빗금으로 나눈 보', { cls: 'IFCBEAM', turn: 33, items: [{ poly: [[0, 0], [3000, 0], [3000, 120], [0, 80]], h: 100 }, { poly: [[0, 80], [3000, 120], [3000, 200], [0, 200]], h: 100 }] }, 0.06, 1.84, 0.6, plate, 3000, 100],
    // 한쪽 옆면만 기운다: 바닥 (0.4 + 0.34)/2 × 3 = 1.11, 두 끝이 똑바로 잘려 길이는 3000
    ['가늘어지는 보', { cls: 'IFCBEAM', turn: 71, items: [{ poly: [[0, 0], [3000, 0], [3000, 340], [0, 400]], h: 100 }] }, 0.111, 2.22 + 0.1 * (3 + 0.34 + Math.hypot(3, 0.06) + 0.4), 1.11, 1.11, 3000, 100],
    // 모따기 3 mm가 만든 실처럼 가는 삼각형도 맞닿은 면이다: 위 상자 바닥 1.3 × 0.4, 아래 넓이 1.2 × 0.3 − 0.0045 m²의 1/1000
    ['모따기한 받침 위의 상자', { cls: 'IFCSLAB', turn: 81.5, tilt: 0.01, items: [{ poly: [[0, 0], [1200, 0], [1200, 297], [1197, 300], [0, 300]], h: 2800 }, { box: [1300, 400, 450], at: [-50, -50, 2800] }] }, (0.36 - 4.5e-6) * 2.8 + 0.234, 1.04 + (2.994 + 0.003 * Math.SQRT2) * 2.8 + 3.4 * 0.45, null, plate, kind, null],
    ['맞닿은 두 상자', { items: [{ box: [1000, 200, 1000] }, { box: [1000, 200, 500], at: [1000, 0, 0] }] }, 0.3, 4.2, 0.4, 1.5, 2000, 1000],
    ['떨어진 두 상자', { items: [{ box: [1000, 200, 1000] }, { box: [1000, 200, 1000], at: [2000, 0, 0] }] }, 0.4, 5.6, 0.4, 2, apart, 1000],
    ['겹친 두 상자', { items: [{ box: [1000, 200, 1000] }, { box: [1000, 200, 1000], at: [500, 0, 0] }] }, overlap, overlap, 0.3, overlap, overlap, 1000],
    ['같은 상자 두 번', { items: [{ box: [1000, 200, 1000] }, { box: [1000, 200, 1000] }] }, overlap, overlap, 0.2, overlap, overlap, 1000],
    ['바닥이 같은 두 상자를 든 사상', { items: [{ box: [1000, 200, 1000] }, { box: [1000, 200, 2000] }], map: {} }, overlap, overlap, 0.2, overlap, overlap, 2000],
    ['한 면이 빠진 껍질', { items: [{ shell: [1000, 200, 1000], skip: 1 }] }, open, open, 0.2, open, open, 1000],
    ['면을 뒤집어 적은 껍질', { items: [{ shell: [1000, 200, 1000], flip: true }] }, 0.2, 2.8, 0.2, 1, 1000, 1000],
    ['실', { cls: 'IFCSPACE', items: [{ box: [4000, 3000, 2700] }] }, 32.4, 61.8, 12, plate, kind, 2700],
    ['형상이 없는 벽', {}, ...KEYS.map(() => NO_SHAPE)],
    ['가상 요소', { cls: 'IFCVIRTUALELEMENT', items: [{ box: [1000, 200, 1000] }] }, ...KEYS.map(() => NO_MATERIAL)],
  ];
  it('gives only values with one meaning, and the reason for the rest', async () => {
    // IfcVirtualElement에는 뒤 속성이 없다
    const text = solidIfc(rows.map(([, e], i) => ({ g: i + 1, ...e }))).replace(/(=IFCVIRTUALELEMENT\([^;]*),\$,\$\);/, '$1,$);');
    const got = await measured(text, rows.map((_, i) => i + 1));
    rows.forEach(([name, , ...want], i) => {
      const is = said(got[i]!);
      expect(is.every((v, k) => (want[k] === null || (typeof v === 'number' && typeof want[k] === 'number' ? near(v, want[k]) : v === want[k]))), `${name}: ${is.join(' · ')} / ${want.join(' · ')}`).toBe(true);
    });
  });

  it('measures round shapes within 0.04% of the true area, not of the 12-sided one on screen', async () => {
    const [pipe, column] = await measured(solidIfc([{ g: 1, cls: 'IFCPIPESEGMENT', items: [{ rod: 50, wall: 4, long: 2000 }] }, { g: 2, cls: 'IFCCOLUMN', items: [{ rod: 300, long: 3000 }] }]), [1, 2]);
    expect(near(said(pipe!)[0] as number, Math.PI * (0.05 ** 2 - 0.046 ** 2) * 2, 5e-4)).toBe(true);
    expect(near(said(column!)[0] as number, Math.PI * 0.3 ** 2 * 3, 5e-4)).toBe(true);
    expect([said(pipe!)[4], said(column!)[4]]).toEqual([2000, 3000]);
  });
});

/** 상자들을 칸으로 나눠 따로 셈한다(m): 부피 · 겉넓이 · 위에서 본 넓이 · 높이, 겹침 */
type Box = { size: [number, number, number]; at: [number, number, number] };
function cells(boxes: readonly Box[], cuts: readonly Box[], s: number): { over: boolean; volume: number; surface: number; plan: number; height: number } {
  const ax = [0, 1, 2].map((k) => [...new Set([...boxes, ...cuts].flatMap((b) => [b.at[k]!, b.at[k]! + b.size[k]!]))].sort((a, b) => a - b));
  const n = ax.map((a) => a.length - 1);
  const inside = (b: Box, c: number[]): boolean => c.every((q, k) => ax[k]![q]! >= b.at[k]! && ax[k]![q + 1]! <= b.at[k]! + b.size[k]!);
  const has = (c: number[]): number => (c.some((q, k) => q < 0 || q >= n[k]!) || cuts.some((b) => inside(b, c)) ? 0 : boxes.filter((b) => inside(b, c)).length);
  const out = { over: false, volume: 0, surface: 0, plan: 0, height: 0 };
  const [seen, zs] = [new Set<string>(), [Infinity, -Infinity]];
  for (let x = 0; x < n[0]!; x++)
    for (let y = 0; y < n[1]!; y++)
      for (let z = 0; z < n[2]!; z++) {
        const [c, times] = [[x, y, z], has([x, y, z])];
        if (!times) continue;
        out.over ||= times > 1;
        const d = c.map((q, k) => ((ax[k]![q + 1]! - ax[k]![q]!) * s) / 1000);
        const v = d[0]! * d[1]! * d[2]!;
        out.volume += v;
        for (let k = 0; k < 3; k++) for (const way of [-1, 1]) if (!has(c.map((q, j) => (j === k ? q + way : q)))) out.surface += v / d[k]!;
        if (!seen.has(`${x},${y}`)) (seen.add(`${x},${y}`), (out.plan += d[0]! * d[1]!));
        zs[0] = Math.min(zs[0]!, ax[2]![z]!);
        zs[1] = Math.max(zs[1]!, ax[2]![z + 1]!);
      }
  return { ...out, height: ((zs[1]! - zs[0]!) * s) / 1000 };
}

it('agrees with a separate cell count on random boxes: several solids, mapped, mirrored, scaled, far away, cut, in mm and in feet', async () => {
  let seed = 53;
  const rnd = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0), ((seed >>> 8) & 0xffffff) / 0x1000000);
  const int = (a: number, b: number): number => a + Math.floor(rnd() * (b - a + 1));
  const FAR: [number, number, number] = [2.1e8, 5.5e8, 1e5];
  const count = { values: 0, overlap: 0, open: 0, 'nothing left': 0 };
  for (const unit of ['mm', 'ft'] as const) {
    const list = Array.from({ length: 36 }, (_, i) => {
      const line = rnd() < 0.85;
      let x = 0;
      const boxes = Array.from({ length: int(1, 4) }, (): Box => {
        const size: Box['size'] = [int(2, 20) * 50, int(2, 12) * 50, int(2, 20) * 50];
        const at: Box['at'] = line ? [x, 0, 0] : [int(0, 12) * 50, int(0, 8) * 50, int(0, 8) * 50];
        x += size[0] + [0, 0, 0, 0, 50, 50, 50, -50][int(0, 7)]!;
        return { size, at };
      });
      const [skip, far] = [rnd() < 0.1, rnd() < 0.4];
      const map = !skip && rnd() < 0.5 ? { scale: [1, 0.5, 2][int(0, 2)]!, mirror: rnd() < 0.5, at: [300, 0, 100] as const, key: String(i) } : undefined;
      const points = far && rnd() < 0.5;
      const cuts: Box[] = !skip && !map && !points && rnd() < 0.6 ? [{ size: [int(1, 8) * 50, 700, int(1, 8) * 50], at: [int(-2, 10) * 50, -20, int(-1, 8) * 50] }] : [];
      const items = boxes.map((b): Item => {
        const at: Box['at'] = [0, 1, 2].map((k) => b.at[k]! + (points ? FAR[k]! : 0)) as Box['at'];
        return skip ? { shell: b.size, at, skip: int(0, 5) } : rnd() < 0.2 ? { shell: b.size, at } : { box: b.size, at };
      });
      const e: El = { g: i + 1, items, turn: int(0, 359), ...(far && !points ? { at: FAR } : {}), ...(map ? { map } : {}), cuts: cuts.map((c) => [c.size, c.at]) };
      return { e, skip, want: cells(boxes, cuts, map?.scale ?? 1) };
    });
    const got = await measured(solidIfc(list.map((x) => x.e), { unit }), list.map((x) => x.e.g));
    const f = unit === 'ft' ? 0.3048 : 1;
    list.forEach(({ e, skip, want }, i) => {
      const [volume, surface, plan, , , height] = said(got[i]!);
      const tell = `${unit} ${JSON.stringify(e)} → ${String(volume)} · ${String(surface)} · ${String(plan)} · ${String(height)}`;
      if (!want.volume) return void (count['nothing left']++, expect(typeof volume, tell).toBe('string'));
      if (skip || want.over) return void (count[skip ? 'open' : 'overlap']++, expect([volume, surface], tell).toEqual(Array(2).fill(skip ? WHY.open : WHY.overlap)));
      count.values++;
      const ok = near((volume as number) * f ** 3, want.volume) && near((surface as number) * f ** 2, want.surface) && near((plan as number) * f ** 2, want.plan) && near((height as number) * (unit === 'ft' ? f : 1e-3), want.height);
      expect(ok, `${tell} / ${JSON.stringify(want)}`).toBe(true);
    });
  }
  // 부피를 견준 것과, 비웠는지만 본 것(겹침·열린 면·개구부가 다 지움)
  expect(count).toEqual({ values: 43, overlap: 19, open: 10, 'nothing left': 0 });
});

describe('quantities written in the file next to the shape', () => {
  const wall = (g: number, set: string, list: NonNullable<El['qty']>[1], more: Partial<El> = {}): El => ({ g, items: [{ box: [3000, 200, 2400] }], qty: [set, list], ...more });
  const Q = 'Qto_WallBaseQuantities';
  const door: El['cuts'] = [[[900, 200, 2100], [500, 0, 0]]];

  it('compares only the ones that mean the same, and calls more than 1% apart different', async () => {
    const got = await measured(
      solidIfc([
        wall(1, Q, [['NetVolume', 'VOLUME', 1.44], ['NetSideArea', 'AREA', 7.2], ['Length', 'LENGTH', 3000]]),
        wall(2, Q, [['NetVolume', 'VOLUME', 1.454], ['NetSideArea', 'AREA', 7.1]]),
        // 1%를 넘으면 다름. 이름이 다른 값(GrossVolume · Width)은 뜻이 달라 견주지 않는다
        wall(3, 'BaseQuantities', [['NetVolume', 'VOLUME', 1.46], ['GrossVolume', 'VOLUME', 9], ['Width', 'LENGTH', 5]]),
        // 문이 뚫린 벽: 순부피와 순면적은 견주고, 깎기 전의 길이는 견주지 않는다
        wall(4, Q, [['NetVolume', 'VOLUME', 1.44], ['NetSideArea', 'AREA', 5.31], ['Length', 'LENGTH', 2100]], { cuts: door }),
        // 다른 이름의 세트와 다른 클래스의 세트는 근거가 없어 견주지 않는다
        wall(5, 'MyQuantities', [['NetVolume', 'VOLUME', 9]]),
        wall(6, Q, [['NetVolume', 'VOLUME', 9]], { cls: 'IFCCOVERING' }),
        // 소수 둘째 자리로 적은 작은 부피는 그 반올림만큼(0.0576을 0.06으로)
        { g: 7, items: [{ box: [600, 40, 2400] }], qty: [Q, [['NetVolume', 'VOLUME', 0.06]]] },
        // 부피를 비운 요소는 견줄 것이 없다
        { g: 8, items: [{ box: [1000, 200, 1000] }, { box: [1000, 200, 1000] }], qty: [Q, [['NetVolume', 'VOLUME', 0.2]]] },
      ]),
      [1, 2, 3, 4, 5, 6, 7, 8],
    );
    expect(got.map((q) => q.matches.map((m) => `${m.name} ${m.file} ${m.same ? '=' : '≠'} ${m.shape} ${m.unit}`))).toEqual([
      ['NetVolume 1.44 = 1.44 m³', 'NetSideArea 7.2 = 7.2 m²', 'Length 3000 = 3000 mm'],
      ['NetVolume 1.454 = 1.44 m³', 'NetSideArea 7.1 ≠ 7.2 m²'],
      ['NetVolume 1.46 ≠ 1.44 m³'],
      ['NetVolume 1.44 ≠ 1.062 m³', 'NetSideArea 5.31 = 5.31 m²'],
      [],
      [],
      ['NetVolume 0.06 = 0.0576 m³'],
      [],
    ]);
  });

  it('puts them in schedule columns and totals, says what it left blank, and never writes over the file', async () => {
    const c = await opened(
      solidIfc([
        wall(1, Q, [['NetVolume', 'VOLUME', 1.44]]),
        wall(2, Q, [['NetVolume', 'VOLUME', 2]], { cuts: door }),
        { g: 3, items: [{ box: [1000, 200, 1000] }, { box: [1000, 200, 1000], at: [500, 0, 0] }] },
        { g: 4 },
        { g: 5, cls: 'IFCSLAB', items: [{ box: [6000, 4000, 200] }] },
      ]),
    );
    const column = (shape: ShapePath) => ({ shape });
    const r = await c.schedule({ filter: ALL, groupBy: [], columns: [{ attr: 'Name' }, column('height'), column('match'), column('differs'), column('reason')], sum: [column('volume'), { qto: Q, q: 'NetVolume' }] });
    expect(r.header).toEqual(['Name', `${SHAPE_NAMES.height} (mm)`, SHAPE_NAMES.match, SHAPE_NAMES.differs, SHAPE_NAMES.reason, `${SHAPE_NAMES.volume} (m³)`, `${Q}.NetVolume (m³)`]);
    expect(r.rows.filter((x) => x[0] !== '개구부')).toEqual([
      ['1', 2400, 'TRUE', null, null, 1.44, 1.44],
      ['2', 2400, 'FALSE', 'NetVolume 2 ≠ 1.062 m³', null, 1.062, 2],
      ['3', 1000, null, null, WHY.overlap, null, null],
      ['4', null, null, null, NO_SHAPE, null, null],
      ['5', 200, null, null, null, 4.8, null],
    ]);
    // 문의 개구부도 요소로 서지만 재료가 없어 부피가 없다 — 합계에 들지 않는다
    expect(r.totals.slice(5).map((v) => Number(v!.toFixed(9)))).toEqual([7.302, 3.44]);
    expect(r.blank!.sort()).toEqual([[WHY.overlap, 1], [NO_MATERIAL, 1], [NO_SHAPE, 1]].sort());
    // CSV의 까닭은 화면 언어로
    expect(scheduleCsv(r, (ko) => (ko === WHY.overlap ? 'OVERLAP' : ko)).split('\r\n').find((l) => l.startsWith('3,'))).toBe('3,1000,,,OVERLAP,,');
    // 까닭이 여럿인 묶은 줄
    const g = await c.schedule({ filter: ALL, groupBy: [{ cls: true }], columns: [column('reason')], sum: [column('volume')] });
    const walls = g.rows.find((x) => x[0] === 'IfcWall')!;
    expect([String(walls[1]).split(', ').sort(), Number((walls[2] as number).toFixed(9)), g.words]).toEqual([[WHY.overlap, NO_SHAPE].sort(), 2.502, [1]]);
    c.dispose();
  });

  it('does not count a wall and its layers twice, but still counts layers alone', async () => {
    const c = await opened(
      solidIfc([
        { g: 1, items: [{ box: [3000, 200, 2400] }] },
        { g: 2, cls: 'IFCBUILDINGELEMENTPART', items: [{ box: [3000, 100, 2400] }], of: 1 },
        { g: 3, cls: 'IFCBUILDINGELEMENTPART', items: [{ box: [3000, 100, 2400], at: [0, 100, 0] }], of: 1 },
        // 형상이 없는 조립품은 부품이 답이다
        { g: 4, cls: 'IFCELEMENTASSEMBLY' },
        { g: 5, cls: 'IFCMEMBER', items: [{ box: [2000, 100, 100] }], of: 4 },
      ]),
    );
    const sum = async (filter: Filter): Promise<[number, number | undefined]> => {
      const r = await c.schedule({ filter, groupBy: [], columns: [{ attr: 'Name' }], sum: [{ shape: 'volume' }] });
      return [Number((r.totals[1] as number).toFixed(9)), r.nested];
    };
    expect(await sum(ALL)).toEqual([1.46, 2]);
    const parts = await c.byGuid([2, 3].map(guid));
    expect(await sum({ k: 'ids', ids: [...parts] })).toEqual([1.44, undefined]);
    const q = await c.measure(await c.byGuid([1, 2, 4, 5].map(guid)));
    // 벽면 길이는 벽만 낸다(부품의 갈래에는 정해진 길이가 없다)
    expect(q.map((x) => x.within)).toEqual([undefined, KEYS, undefined, undefined]);
    c.dispose();
  });
});

it('measures in short turns so other questions get in between, says how far it is, and can be given up', async () => {
  // 한 번에 한 걸음만 가게 한다(진짜 한도는 200 ms)
  const step = QuantityBook.prototype.step;
  const spy = vi.spyOn(QuantityBook.prototype, 'step').mockImplementation(function (this: QuantityBook, ids, split) {
    return step.call(this, ids, split, 0);
  });
  try {
    const c = await opened(solidIfc(Array.from({ length: 6 }, (_, i): El => ({ g: i + 1, at: [i * 4000, 0, 0], items: [{ box: [3000 + i, 200, 2400] }] }))));
    const ids = await c.byGuid([1, 2, 3, 4, 5, 6].map(guid));
    const heard: string[] = [];
    const all = c.measure(ids, { progress: (f) => heard.push(`${Math.floor(f * 6)}`) }).then((q) => (heard.push('끝'), q));
    await c.guids(ids).then(() => heard.push('다른 질의'));
    expect((await all).map((q) => q.values[0]!.value)).toEqual([1.44, 1.44048, 1.44096, 1.44144, 1.44192, 1.4424]);
    expect([heard.indexOf('다른 질의') < heard.indexOf('끝') - 2, new Set(heard).size > 5, heard.at(-1)]).toEqual([true, true, '끝']);
    // 다 셈한 것은 다시 셈하지 않는다
    const turns = spy.mock.calls.length;
    await c.schedule({ filter: { k: 'ids', ids: [...ids] }, groupBy: [], columns: [{ shape: 'volume' }], sum: [] });
    expect(spy.mock.calls.length).toBe(turns + 1);
    c.dispose();
    const d = await opened(solidIfc([1, 2, 3].map((g): El => ({ g, items: [{ box: [3000 + g, 200, 2400] }] }))));
    await expect(d.colorBy({ shape: 'volume' }, { stopped: () => true })).rejects.toBeInstanceOf(Cancelled);
    d.dispose();
  } finally {
    spy.mockRestore();
  }
});
