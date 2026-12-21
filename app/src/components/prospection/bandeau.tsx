import { currentUser } from "@/lib/session";
import { MESSAGE_PAUSE, prospectionEnPause, type DomaineProspection } from "@/lib/prospection/pause";
import { InterrupteurProspection } from "./interrupteur";

/**
 * Bandeau de la pause de la prospection (L2A-41), en tête de /referencement (partenaires) et /sous-traitants.
 * En pause : message + bouton « Rouvrir » (ADMIN). Active : rappel discret + bouton « Mettre en pause » (ADMIN).
 */
export async function BandeauProspection({ domaine }: { domaine: DomaineProspection }) {
  const [enPause, user] = await Promise.all([prospectionEnPause(domaine), currentUser()]);
  const admin = user?.role === "ADMIN" || user?.role === "SUPERADMIN";
  return (
    <div
      role="status"
      data-prospection={enPause ? "pause" : "active"}
      className={
        enPause
          ? "mb-4 flex flex-wrap items-center gap-3 rounded-md border border-warning-bord bg-warning-doux px-4 py-2 text-sm text-warning"
          : "mb-4 flex flex-wrap items-center gap-3 rounded-md border px-4 py-2 text-sm text-muted-foreground"
      }
    >
      <span className="min-w-0 flex-1">
        {enPause ? MESSAGE_PAUSE[domaine] : `Prospection ${domaine === "partenaires" ? "des partenaires" : "des sous-traitants"} ouverte : les nouveaux contacts sont permis.`}
      </span>
      {admin && <InterrupteurProspection domaine={domaine} enPause={enPause} />}
    </div>
  );
}
