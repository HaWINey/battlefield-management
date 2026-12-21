import type { SupportSession } from "@/lib/console/support-jeton";
import { formatDateTime } from "@/lib/utils";

/**
 * Bandeau ROUGE permanent d'une session support (module 13 R16) : identité réelle, cible, mode, heure de fin, bouton
 * « Terminer » (POST /api/plateforme/support/fin, seule écriture permise en lecture seule).
 */
export function BandeauSupport({ support }: { support: SupportSession }) {
  return (
    <div role="alert" data-bandeau-support className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 bg-destructive px-4 py-2 text-sm font-medium text-white">
      <span>
        Session support — {support.reelNom} · en tant que {support.cibleNom} ({support.orgCibleNom}) ·{" "}
        {support.lectureSeule ? "lecture seule" : "lecture et écriture"} · fin à {formatDateTime(new Date(support.expireLe))}
      </span>
      <form method="post" action="/api/plateforme/support/fin">
        <button type="submit" className="rounded border border-white/70 px-3 py-1 text-xs font-semibold hover:bg-white/15">
          Terminer la session
        </button>
      </form>
    </div>
  );
}
