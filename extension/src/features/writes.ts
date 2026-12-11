// Registre des écritures que le service worker accepte par message : qui peut
// les demander, et ce que valent leurs arguments. Un onglet x.com est moins sûr
// que les options : il n'a accès qu'aux écritures marquées `content`, celles du
// traitement et du fil. Fonctions de contrôle testées dans tests/writer.test.ts.
import { isRecord } from "../core/state.ts";
import type { WriteEntry } from "../core/writer.ts";
import { restoreBackup } from "./backup/store.ts";
import { dismissBadge, recordBlockSuccess, syncBadges } from "./badges/store.ts";
import { isResult } from "./blocking/queue.ts";
import { requestBlock, requestUnblock, setEnabled } from "./accounts/store.ts";
import {
  finishUnblock,
  holdLookups,
  markAlreadyBlocked,
  recordAudit,
  recordBlockFailure,
  recordChecks,
  recordRequest,
  refuseUnblock,
  resumeBlocking,
  setHealth,
  useAccount,
} from "./blocking/store.ts";
import { parseHandle } from "./lists/handles.ts";
import { validateListUrl } from "./lists/import.ts";
import { LIST_NETWORKS } from "./lists/lists.ts";
import {
  acceptPendingList,
  addHandles,
  addList,
  completeOnboarding,
  removeList,
  renameList,
  resolveListUpdate,
  setListActive,
  setListNetworks,
} from "./lists/store.ts";
import { setNotifications } from "./notifications/store.ts";
import { addSeen } from "./timeline/store.ts";
import { setAccountEnabled } from "./x-accounts/store.ts";

type Check = (value: unknown) => boolean;

const isString: Check = (value) => typeof value === "string";
const isBoolean: Check = (value) => typeof value === "boolean";
const isNumber: Check = (value) => typeof value === "number" && Number.isFinite(value);

const orNull = (check: Check): Check => (value) => value === null || check(value);

const arrayOf = (check: Check): Check => (value) => Array.isArray(value) && value.every(check);

const isAnything: Check = () => true;

/** Identifiant normalisé : `addHandles` et les files le supposent, rien d'autre ne le vérifie. */
const isHandle: Check = (value) => typeof value === "string" && parseHandle(value) === value;
const isHandles = arrayOf(isHandle);

const isAccountId: Check = (value) => typeof value === "string" && /^\d+$/.test(value);
/** Compte X visé, facultatif : un argument absent passe par JSON en null ou manque. */
const isAccount: Check = (value) => value === undefined || value === null || isAccountId(value);

const isFailure: Check = (value) =>
  isRecord(value) && isString(value.code) && (value.param === undefined || isNumber(value.param));

/** Seuls ces champs peuvent être levés par message, voir Cleared. */
const isCleared: Check = (value) =>
  isRecord(value) && Object.entries(value).every(([key, flag]) => ["error", "failures", "strikes"].includes(key) && flag === true);

const isResults: Check = (value) =>
  isRecord(value) && Object.entries(value).every(([handle, result]) => isHandle(handle) && isResult(result));

const isNetworks = arrayOf((value) => LIST_NETWORKS.includes(value as (typeof LIST_NETWORKS)[number]));

function isNewList(value: unknown): boolean {
  if (!isRecord(value) || !isHandles(value.handles) || !isNetworks(value.networks)) return false;
  if (value.source === "file") return true;
  return value.source === "github" && typeof value.url === "string" && validateListUrl(value.url).ok;
}

function isOnboardingChoice(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.kind === "later") return true;
  return value.kind === "official" ? isNetworks(value.networks) : value.kind === "list" && isNewList(value.list);
}

const isNotifications: Check = (value) =>
  isRecord(value) && Object.entries(value).every(([key, flag]) => ["notify", "notifyBadges"].includes(key) && isBoolean(flag));

const isHealth = orNull((value) => value === "session" || value === "timeline");
const isRequestKind: Check = (value) => value === "action" || value === "lookup";

/** Comptes reconnus comme bloqués : les badges suivent, dans le même tour de la file. */
async function markAndSyncBadges(handles: readonly string[], account?: string | null): Promise<void> {
  if (await markAlreadyBlocked(handles, account)) await syncBadges(account);
}

async function auditAndSyncBadges(...args: Parameters<typeof recordAudit>): Promise<void> {
  await recordAudit(...args);
  await syncBadges(args[4]);
}

const contentWrite = <F extends WriteEntry["run"]>(run: F, ...checks: Check[]) => ({ run, checks, content: true });
const optionsWrite = <F extends WriteEntry["run"]>(run: F, ...checks: Check[]) => ({ run, checks, content: false });

export const WRITES = {
  acceptPendingList: optionsWrite(acceptPendingList, isString),
  addHandles: optionsWrite(addHandles, isHandles),
  addList: optionsWrite(addList, isNewList),
  addSeen: contentWrite(addSeen, isHandles, isAccount),
  completeOnboarding: optionsWrite(completeOnboarding, isOnboardingChoice),
  dismissBadge: contentWrite(dismissBadge, isNumber, isAccount),
  finishUnblock: contentWrite(finishUnblock, isHandle, orNull(isResult), isCleared, isAccount),
  holdLookups: contentWrite(holdLookups, isNumber, isAccount),
  markAlreadyBlocked: contentWrite(markAndSyncBadges, isHandles, isAccount),
  recordAudit: contentWrite(auditAndSyncBadges, isHandles, isHandles, isHandles, isCleared, isAccount),
  recordBlockFailure: contentWrite(recordBlockFailure, isHandle, isFailure, isNumber, isAccount),
  recordBlockSuccess: contentWrite(recordBlockSuccess, isAccount),
  recordChecks: contentWrite(recordChecks, isResults, isCleared, isAccount),
  recordRequest: contentWrite(recordRequest, isRequestKind, isAccount),
  refuseUnblock: contentWrite(refuseUnblock, isHandle, isFailure, isAccount),
  removeList: optionsWrite(removeList, isString),
  renameList: optionsWrite(renameList, isString, isString),
  requestBlock: optionsWrite(requestBlock, isHandle),
  requestUnblock: optionsWrite(requestUnblock, isHandle),
  resolveListUpdate: optionsWrite(resolveListUpdate, isAccount, isHandles, isHandles, isHandles, isHandles),
  // Relue champ par champ à l'arrivée, voir checkBackup.
  restoreBackup: optionsWrite(restoreBackup, isAnything),
  resumeBlocking: optionsWrite(resumeBlocking, isAccount),
  setAccountEnabled: optionsWrite(setAccountEnabled, isAccountId, isBoolean),
  setEnabled: contentWrite(setEnabled, isHandle, isBoolean),
  setHealth: contentWrite(setHealth, isHealth),
  setListActive: optionsWrite(setListActive, isString, isBoolean),
  setListNetworks: optionsWrite(setListNetworks, isString, isNetworks),
  setNotifications: optionsWrite(setNotifications, isNotifications),
  syncBadges: contentWrite(syncBadges, isAccount),
  useAccount: contentWrite(useAccount, isAccountId, orNull(isHandle)),
};

export type Writes = { [K in keyof typeof WRITES]: (typeof WRITES)[K]["run"] };
