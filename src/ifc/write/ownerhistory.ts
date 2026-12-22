/**
 * IfcOwnerHistory 붙이기.
 *
 * - IFC2X3: IfcRoot.OwnerHistory가 필수다. 새 IfcRoot에는 세션 이력(ChangeAction .ADDED.) 하나를 함께 쓰고, 고친 원본 IfcRoot는
 *   원래 가리키던 이력을 베낀 세션 이력(.MODIFIED., LastModifiedDate·LastModifyingUser·LastModifyingApplication)으로 바꿔 가리킨다.
 *   원본 이력은 여러 개체가 함께 쓰므로 제자리에서 고치지 않는다(고치지 않은 개체까지 「고침」으로 바뀌므로). 베끼면 만든 사람·만든 날은 남는다.
 * - IFC4·IFC4X3: 선택 속성이다. 파일이 이력을 쓰면 같은 방식을 따르고(이력이 `$`인 개체는 그대로 둔다), 쓰지 않으면 새 개체도 `$`.
 * 날짜는 IfcTimeStamp(1970년부터 초, INTEGER)다.
 *
 * 세션 이력·응용 프로그램 개체는 처음 필요한 거래에서 만들고 번호를 기억한다. 그 거래를 되돌리면 개체가 사라지므로
 * 쓸 때마다 같은 개체(이름·인자)가 아직 있는지 보고, 없으면 다시 만든다.
 */
import type { RawArg } from '../../contracts/edit';
import type { ExpressId } from '../../contracts/ids';
import type { EntityStore } from '../../contracts/store';
import { optStrRaw, refRaw, strRaw } from './encode';
import { sameArgs } from './journal';
import { rawRef, textOf } from './raw';
import { buildArgs, type TxBuilder } from './view';

export type OwnerHistoryMode = 'required' | 'reuse' | 'none';

export interface SessionUser {
  familyName?: string;
  givenName?: string;
  organization?: string;
}

export interface OwnerHistoryOptions {
  /** 지금 시각(ms) */
  now: () => number;
  /** IfcApplication.Version */
  appVersion: string;
  /** 고친 사람. 없으면 파일의 첫 IfcPersonAndOrganization을 쓰고, 그것도 없으면 이름 없는 사람을 만든다 */
  user?: SessionUser;
}

export const APP_NAME = 'OpenCAD IFC';
const APP_ID = 'OpenCAD-IFC';
const APP_DEVELOPER = 'OpenCAD';

export function ownerHistoryMode(store: Pick<EntityStore, 'schemaId' | 'idsOf'>): OwnerHistoryMode {
  if (store.schemaId === 'IFC2X3') return 'required';
  return store.idsOf('IFCOWNERHISTORY', true).length > 0 ? 'reuse' : 'none';
}

interface Made {
  id: ExpressId;
  type: string;
  args: readonly RawArg[];
}

export class OwnerHistories {
  private app: Made | null = null;
  private user: Made | null = null;
  private added: Made | null = null;
  /** 원본 이력 번호(0 = 없음) → 그것을 베낀 세션 MODIFIED 이력 */
  private readonly modified = new Map<ExpressId, Made>();

  constructor(
    readonly mode: OwnerHistoryMode,
    private readonly opts: OwnerHistoryOptions,
  ) {}

  private alive(b: TxBuilder, m: Made | null | undefined): m is Made {
    return !!m && b.view.typeName(m.id) === m.type && sameArgs(b.view.raw(m.id), m.args);
  }

  private make(b: TxBuilder, type: string, values: Record<string, RawArg | undefined>): Made {
    const args = buildArgs(b.schema, type, values);
    return { id: b.create(type, args), type, args };
  }

  private known(b: TxBuilder, id: ExpressId): Made {
    return { id, type: b.view.typeName(id), args: b.view.raw(id) ?? [] };
  }

  private stamp(): RawArg {
    return String(Math.floor(this.opts.now() / 1000));
  }

  /** 세션의 IfcApplication(앞서 이 판으로 저장한 파일이면 그것을 다시 쓴다) */
  application(b: TxBuilder): ExpressId {
    if (this.alive(b, this.app)) return this.app.id;
    for (const id of b.view.idsOf('IFCAPPLICATION')) {
      if (textOf(b.view.attr(id, 'ApplicationFullName')) === APP_NAME && textOf(b.view.attr(id, 'Version')) === this.opts.appVersion) {
        this.app = this.known(b, id);
        return id;
      }
    }
    const org = this.make(b, 'IFCORGANIZATION', { Name: strRaw(APP_DEVELOPER) });
    this.app = this.make(b, 'IFCAPPLICATION', {
      ApplicationDeveloper: refRaw(org.id),
      Version: strRaw(this.opts.appVersion),
      ApplicationFullName: strRaw(APP_NAME),
      ApplicationIdentifier: strRaw(APP_ID),
    });
    return this.app.id;
  }

  /** 세션 사용자(IfcPersonAndOrganization) */
  person(b: TxBuilder): ExpressId {
    if (this.alive(b, this.user)) return this.user.id;
    const u = this.opts.user;
    if (!u) {
      const first = b.view.idsOf('IFCPERSONANDORGANIZATION').find((id) => b.state.src.isOriginal(id));
      if (first) {
        this.user = this.known(b, first);
        return first;
      }
    }
    // IfcPerson WHERE 규칙: 성이나 이름 가운데 하나는 있어야 한다
    const family = u?.familyName ?? (u?.givenName ? undefined : 'Unknown');
    const person = this.make(b, 'IFCPERSON', { FamilyName: optStrRaw(family), GivenName: optStrRaw(u?.givenName) });
    const org = this.make(b, 'IFCORGANIZATION', { Name: strRaw(u?.organization ?? 'Unknown') });
    this.user = this.make(b, 'IFCPERSONANDORGANIZATION', { ThePerson: refRaw(person.id), TheOrganization: refRaw(org.id) });
    return this.user.id;
  }

  /** 새 IfcRoot의 OwnerHistory 인자(`#n` 또는 `$`) */
  forNew(b: TxBuilder): RawArg {
    if (this.mode === 'none') return '$';
    if (!this.alive(b, this.added)) {
      const user = refRaw(this.person(b));
      const app = refRaw(this.application(b));
      // IFC4 IfcOwnerHistory의 WHERE 규칙 CorrectChangeAction: LastModifiedDate가 없으면 ChangeAction은 NOTDEFINED·NOCHANGE만 — 28차 전에는 날짜 없이 ADDED로 적었다
      const now = this.stamp();
      this.added = this.make(b, 'IFCOWNERHISTORY', { OwningUser: user, OwningApplication: app, ChangeAction: '.ADDED.', LastModifiedDate: now, CreationDate: now });
    }
    return refRaw(this.added.id);
  }

  /** 세션이 만든 이력인지 */
  private isSession(b: TxBuilder, id: ExpressId): boolean {
    if (this.alive(b, this.added) && this.added.id === id) return true;
    for (const m of this.modified.values()) if (m.id === id && this.alive(b, m)) return true;
    return false;
  }

  /** 고친 원본 IfcRoot의 OwnerHistory를 세션 MODIFIED 이력으로 바꾼다 */
  touch(b: TxBuilder, id: ExpressId): void {
    if (this.mode === 'none') return;
    const idx = b.view.attrIndex(id, 'OwnerHistory');
    if (idx < 0) return;
    const cur = b.view.raw(id)?.[idx];
    if (cur === undefined) return;
    if (this.mode === 'reuse' && cur.trim() === '$') return;
    const orig = rawRef(cur);
    if (orig && this.isSession(b, orig)) return;
    let made = this.modified.get(orig);
    if (!this.alive(b, made)) {
      made = this.makeModified(b, orig);
      this.modified.set(orig, made);
    }
    b.setArg(id, idx, refRaw(made.id));
  }

  private makeModified(b: TxBuilder, orig: ExpressId): Made {
    const user = refRaw(this.person(b));
    const app = refRaw(this.application(b));
    const now = this.stamp();
    const v = b.view;
    if (orig && v.typeName(orig) === 'IFCOWNERHISTORY' && v.raw(orig)) {
      const args = v.raw(orig)!.slice();
      const set = (name: string, raw: RawArg) => {
        const i = v.attrIndex(orig, name);
        if (i >= 0) args[i] = raw;
      };
      set('ChangeAction', '.MODIFIED.');
      set('LastModifiedDate', now);
      set('LastModifyingUser', user);
      set('LastModifyingApplication', app);
      return { id: b.create('IFCOWNERHISTORY', args), type: 'IFCOWNERHISTORY', args };
    }
    return this.make(b, 'IFCOWNERHISTORY', {
      OwningUser: user,
      OwningApplication: app,
      ChangeAction: '.MODIFIED.',
      LastModifiedDate: now,
      LastModifyingUser: user,
      LastModifyingApplication: app,
      CreationDate: now,
    });
  }
}
