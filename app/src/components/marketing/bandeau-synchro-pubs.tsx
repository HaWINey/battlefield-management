import { getOrgId } from "@/lib/organisation/contexte";
import { etatSynchroPubs } from "@/lib/marketing/etat-synchro";

/**
 * L2A-40 : bandeau « données en retard » de /pubs et /marketing (Server Component). Rien d'affiché tant que la synchro
 * de chaque plateforme réussit ; sinon la date de la dernière réussite et la dernière erreur.
 */
export async function BandeauSynchroPubs({ className = "" }: { className?: string }) {
  const etats = await etatSynchroPubs(await getOrgId()).catch(() => []);
  const enRetard = etats.filter((e) => e.enRetard);
  if (!enRetard.length) return null;
  const date = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" }) : "inconnue";
  return (
    <div className={`rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm ${className}`} role="status">
      {enRetard.map((e) => (
        <p key={e.plateforme}>
          <strong>Données {e.nom} en retard</strong> depuis le {date(e.retardDepuis)} : la synchro a échoué {e.echecs} fois de suite
          {e.dernierMessage ? ` (${e.dernierMessage})` : ""}. Les chiffres de dépense peuvent être incomplets.
        </p>
      ))}
    </div>
  );
}
