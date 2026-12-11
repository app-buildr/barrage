// Actions d'une ligne de la liste. Chacune écrit dans le stockage, puis
// s'assure qu'un onglet x.com est là pour l'exécuter.
import { wakeXTab } from "../blocking/x-tab.ts";
import { isAccountOff } from "../../core/state.ts";
import { write } from "../../core/write.ts";

/** Pour un compte X désactivé, un onglet n'aurait rien à faire : la demande attend sa réactivation. */
async function wake(): Promise<void> {
  const { account, accounts } = await chrome.storage.local.get({ account: null, accounts: {} });
  if (!isAccountOff(accounts, typeof account === "string" ? account : null)) await wakeXTab();
}

/** Interrupteur « Blocage automatique ». Sur Off, un compte bloqué par Barrage est débloqué. */
export async function toggle(handle: string, enabled: boolean): Promise<void> {
  await write("setEnabled", handle, enabled);
  if (!enabled) await wake();
}

/** Bloquer à la main : le compte passe en tête de file. */
export async function blockNow(handle: string): Promise<void> {
  await write("requestBlock", handle);
  await wake();
}

/** Débloquer à la main : le blocage automatique passe sur Off. */
export async function unblockNow(handle: string): Promise<void> {
  await write("requestUnblock", handle);
  await wake();
}
