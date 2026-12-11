// Écriture de la carte « Comptes X » : désactiver Barrage pour un compte X du
// navigateur. Les comptes eux-mêmes sont déclarés par les onglets x.com, voir
// useAccount.
import { accountsOf } from "../../core/state.ts";

/**
 * Active ou désactive Barrage pour un compte X, voir Account.disabled. Rien
 * d'autre n'est touché : files et résultats restent en l'état et reprennent à
 * la réactivation, les comptes déjà bloqués le restent. Un compte inconnu est
 * ignoré.
 */
export async function setAccountEnabled(account: string, enabled: boolean): Promise<void> {
  const accounts = accountsOf(await chrome.storage.local.get({ accounts: {} }));
  if (!Object.hasOwn(accounts, account)) return;
  const { disabled: _, ...known } = { ...accounts[account] };
  await chrome.storage.local.set({
    accounts: { ...accounts, [account]: enabled ? known : { ...known, disabled: true } },
  });
}
