// Encart de l'onglet Comptes quand Barrage est désactivé pour le compte X
// affiché, le dernier connecté sur x.com.
import { Info } from "lucide-react";
import type { State } from "@/core/state.ts";
import { write } from "@/core/write.ts";
import { Button } from "@/ui/components/button.tsx";
import { Callout, StatusMessage } from "@/ui/layout/Section.tsx";
import { useSafeWrite } from "@/ui/use-safe-write.ts";

export function DisabledAccountNotice({ state, onEnabled }: { state: State; onEnabled: () => void }) {
  const { error, attempt } = useSafeWrite();
  const { account, accounts, off } = state;
  if (!off || !account) return null;
  const handle = accounts[account]?.handle;

  async function enable(id: string): Promise<void> {
    if (await attempt(write("setAccountEnabled", id, true))) onEnabled();
  }

  return (
    <Callout
      icon={Info}
      className="mb-5"
      action={
        <Button variant="outline" onClick={() => void enable(account)}>
          Réactiver
        </Button>
      }
    >
      Barrage est désactivé pour {handle ? `@${handle}` : `le compte X ${account}`}. Rien n'est bloqué ni masqué avec ce
      compte.
      <StatusMessage kind="error" message={error} />
    </Callout>
  );
}
