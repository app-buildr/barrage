// Lignes de la carte « Comptes X » : un compte X du navigateur par ligne.
// Fonction pure, testée dans tests/x-accounts.test.ts.
import { plural } from "../../core/format.ts";
import { formatAgoLong } from "../../core/intl.ts";
import { isAccountOff, type State } from "../../core/state.ts";
import { initials } from "../profiles/profile.ts";

export type XAccountRow = {
  id: string;
  /** « @pseudo », ou « Compte X {id} » tant que le pseudo est inconnu. */
  name: string;
  /** Initiales du pseudo, ou null s'il est inconnu. */
  initials: string | null;
  /** Compte de la session x.com en cours. */
  connected: boolean;
  /** Barrage désactivé pour ce compte. */
  off: boolean;
  /** « 215 comptes bloqués · utilisé maintenant » */
  meta: string;
};

/** « votre_compte » → « VC ». */
const handleInitials = (handle: string): string => initials({ name: handle.replaceAll("_", " "), screenName: handle });

/**
 * Comptes X connus, le connecté en premier puis du plus récemment utilisé au
 * plus ancien.
 * @param signedIn un onglet x.com connecté est ouvert : le dernier compte vu est alors celui de la session
 */
export function xAccountRows(state: State, signedIn: boolean, now: number): XAccountRow[] {
  const rows = Object.entries(state.accounts).map(([id, account]) => {
    const { handle, lastSeen } = account;
    const connected = signedIn && id === state.account;
    const off = isAccountOff(state.accounts, id);
    const count = state.blockCounts[id] ?? 0;
    // Un compte vu avant que sa dernière utilisation soit notée n'en dit rien.
    const used = connected ? "utilisé maintenant" : lastSeen ? `vu ${formatAgoLong(now - lastSeen)}` : null;
    const blocked = off ? "Barrage désactivé" : plural(count, "compte bloqué", "comptes bloqués");
    const row: XAccountRow = {
      id,
      name: handle ? `@${handle}` : `Compte X ${id}`,
      initials: handle ? handleInitials(handle) : null,
      connected,
      off,
      meta: [blocked, used].filter(Boolean).join(" · "),
    };
    return { row, rank: connected ? Infinity : (lastSeen ?? 0), last: id === state.account };
  });
  // Faute de date, le dernier compte connecté passe devant les autres.
  rows.sort((a, b) => b.rank - a.rank || Number(b.last) - Number(a.last));
  return rows.map(({ row }) => row);
}
