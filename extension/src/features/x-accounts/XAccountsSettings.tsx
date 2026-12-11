// Carte « Comptes X » de Réglages : désactiver Barrage pour un compte X utilisé
// dans ce navigateur.
import { User } from "lucide-react";
import type { State } from "@/core/state.ts";
import { write } from "@/core/write.ts";
import { Badge } from "@/ui/components/badge.tsx";
import { Switch } from "@/ui/components/switch.tsx";
import { Panel, StatusMessage } from "@/ui/layout/Section.tsx";
import { cn } from "@/ui/lib/utils.ts";
import { useSafeWrite, type Attempt } from "@/ui/use-safe-write.ts";
import type { XTabStatus } from "../blocking/x-tab.ts";
import { xAccountRows, type XAccountRow } from "./rows.ts";

function XAccountCard({ row, attempt }: { row: XAccountRow; attempt: Attempt }) {
  const { id, name, off } = row;
  return (
    <li
      className={cn(
        "flex items-center gap-4 rounded-step border px-5 py-4",
        off ? "border-dashed border-line-strong bg-list-off" : "border-line",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid size-10 flex-none place-items-center rounded-full text-body font-bold",
          off ? "bg-cream-2 text-disabled" : "bg-coral-soft text-coral-deep",
        )}
      >
        {row.initials ?? <User className="size-5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("text-base font-bold break-all", off ? "text-muted-foreground" : "text-ink")}>{name}</span>
          {row.connected ? <Badge variant="coral">Connecté</Badge> : null}
        </div>
        <p className="m-0 text-label text-muted-foreground">{row.meta}</p>
      </div>
      <label className="flex flex-none cursor-pointer items-center gap-3 text-body font-bold text-muted-foreground">
        {off ? "Désactivé" : <span className="text-ink">Actif</span>}
        <Switch
          checked={!off}
          aria-label={`Barrage actif pour ${name}`}
          onCheckedChange={(enabled) => void attempt(write("setAccountEnabled", id, enabled))}
        />
      </label>
    </li>
  );
}

export function XAccountsSettings({ state, connection }: { state: State; connection: XTabStatus | null }) {
  const { error, attempt } = useSafeWrite();
  const rows = xAccountRows(state, connection === "connected", Date.now());
  return (
    <section>
      <Panel>
        <h2 className="mb-4">Comptes X</h2>
        <p className="m-0 text-body text-muted-foreground">
          Les comptes X utilisés dans ce navigateur, détectés automatiquement. Désactivez Barrage pour un compte : quand
          vous êtes connecté avec lui, rien n'est bloqué ni masqué, et aucune notification ne s'affiche. Les comptes
          qu'il a déjà bloqués le restent.
        </p>
        {rows.length ? (
          <ul className="mt-5 mb-0 flex list-none flex-col gap-3 p-0">
            {rows.map((row) => (
              <XAccountCard key={row.id} row={row} attempt={attempt} />
            ))}
          </ul>
        ) : (
          <p className="mt-4 mb-0 text-body text-ink">
            Aucun compte pour l'instant : connectez-vous sur x.com et il apparaîtra ici.
          </p>
        )}
        <StatusMessage kind="error" message={error} className="mt-3" />
      </Panel>
    </section>
  );
}
