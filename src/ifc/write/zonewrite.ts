/**
 * 방에 붙인 방화구획의 이름을 파일의 존(IfcZone)으로 적는다(107차). 무엇을 적을지는 화면 쪽(src/app/firedlg.ts)이 정하고, 다시 읽는 것은 src/ifc/model/fire.ts다.
 *
 * - 꼴: 이름마다 IfcZone 하나(ObjectType은 FireCompartment)와, 방들을 넣는 IfcRelAssignsToGroup
 * - 근거(buildingSMART IFC4.3.2 「IfcZone」에서 읽음): 존은 방 · 부분 방 · 다른 존의 묶음이고 붙어 있지 않아도 된다. IfcRelAssignsToGroup으로 넣고, 한 방이 여러 존에 들 수 있다. 방화구획이면 ObjectType에 FireCompartment를 권한다
 * - 이미 있는 방화구획의 존은 이름으로 알아보고 고친다. 다른 프로그램이 적은 것도 같은 구획이라 함께 고친다. 갈래가 다른 존(임대 · 공조)은 건드리지 않는다
 * - 이름을 바꾼 방은 앞의 방화구획에서 빼고, 이름을 뗀 방도 뺀다. 그래서 비게 된 존은 다른 것이 가리키지 않으면 지운다
 * - 일의 양: 방화구획인 존과 거기 든 방의 수
 */
import type { EditCommand } from '../../contracts/edit';
import type { ExpressId } from '../../contracts/ids';
import { refListRaw, refRaw, strRaw } from './encode';
import { EditError } from './errors';
import type { OwnerHistories } from './ownerhistory';
import { refOf, refsOf, textOf } from './raw';
import { isFireZone } from '../model/util';
import { buildArgs, type TxBuilder } from './view';

const REL = 'IFCRELASSIGNSTOGROUP';
const FIRE = 'FireCompartment';
/** 이름을 견줄 꼴 */
const zoneKey = (name: string): string => name.normalize('NFKC').replace(/\s+/g, ' ').trim();

export function writeZones(b: TxBuilder, oh: OwnerHistories, { rooms }: Extract<EditCommand, { c: 'zones' }>): void {
  const v = b.view;
  if (!rooms.length) throw new EditError('target.empty', '적을 방이 없습니다');
  for (const { id } of rooms) if (!v.has(id) || !v.isA(id, 'IFCSPACE')) throw new EditError('target.missing', `#${id} 개체가 없습니다`, id);
  const want = new Map(rooms.map(({ id, name }) => [id, zoneKey(name ?? '')]));
  const relsOf = (zone: ExpressId): ExpressId[] => v.relationsOf(zone, REL).filter((r) => refOf(v.attr(r, 'RelatingGroup')) === zone);
  const zones = v.idsOf('IFCZONE').filter((z) => isFireZone(textOf(v.attr(z, 'ObjectType')) ?? ''));
  const keys = new Map(zones.map((z) => [z, zoneKey(textOf(v.attr(z, 'Name')) || (v.attrIndex(z, 'LongName') < 0 ? '' : textOf(v.attr(z, 'LongName'))) || '')]));
  /** 이미 제 구획에 든 방들 */
  const seated = new Set<ExpressId>();
  const cut = new Set<ExpressId>();
  for (const [z, key] of keys)
    for (const r of relsOf(z)) {
      const had = refsOf(v.attr(r, 'RelatedObjects'));
      const next = had.filter((x) => !want.has(x) || want.get(x) === key);
      for (const x of next) if (want.has(x)) seated.add(x);
      if (next.length === had.length) continue;
      cut.add(z);
      if (next.length) b.setAttr(r, 'RelatedObjects', refListRaw(next));
      else b.remove(r);
    }
  const groups = new Map<string, { name: string; ids: ExpressId[] }>();
  for (const { id, name } of rooms) if (want.get(id) && !seated.has(id)) ((k) => (groups.get(k) ?? groups.set(k, { name: name!.trim(), ids: [] }).get(k)!).ids.push(id))(want.get(id)!);
  const root = (type: string, values: Record<string, string>): ExpressId => b.create(type, buildArgs(b.schema, type, { GlobalId: strRaw(b.guid()), OwnerHistory: oh.forNew(b), ...values }));
  for (const [key, { name, ids }] of groups) {
    const zone = zones.find((z) => keys.get(z) === key) ?? root('IFCZONE', { Name: strRaw(name), ObjectType: strRaw(FIRE) });
    const [rel] = relsOf(zone);
    if (rel) b.setAttr(rel, 'RelatedObjects', refListRaw([...refsOf(v.attr(rel, 'RelatedObjects')), ...ids]));
    else root(REL, { RelatedObjects: refListRaw(ids), RelatingGroup: refRaw(zone) });
  }
  for (const z of cut) if (!v.relationsOf(z).some((r) => v.has(r))) b.remove(z);
}
