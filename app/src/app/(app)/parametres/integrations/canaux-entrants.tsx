import type { CanalEntrant } from "@prisma/client";
import { LIBELLE_CANAL } from "@/lib/organisation/canaux-valeurs";

/**
 * Réglages → Intégrations : canaux ENTRANTS de la compagnie (lot 11), en lecture. Un texto, un formulaire du site,
 * une demande ChatbotX ou un lead Facebook n'arrive chez elle que par un de ces canaux ; l'attribution se fait par la
 * plateforme (console), après vérification que le canal lui appartient.
 */
export function CanauxEntrants({ canaux, operatrice }: { canaux: CanalEntrant[]; operatrice: boolean }) {
  return (
    <section className="space-y-2 rounded-lg border bg-card p-6 text-sm" data-canaux-entrants>
      <h2 className="text-base font-medium">Canaux entrants</h2>
      <p className="text-muted-foreground">
        Numéros, sites, comptes et pages par lesquels vos clients vous joignent. Un message reçu ailleurs n&apos;arrive pas chez vous.
        Pour en ajouter un, écrivez au soutien de Battlefield.
      </p>
      {canaux.length === 0 ? (
        <p className="text-muted-foreground">
          {operatrice ? "Canaux de la configuration du serveur (numéro de textos, site, page Facebook, ChatbotX)." : "Aucun canal pour l'instant."}
        </p>
      ) : (
        <ul className="space-y-1">
          {canaux.map((c) => (
            <li key={c.id}>
              {LIBELLE_CANAL[c.type]} : <span className="font-mono">{c.valeur}</span>
              {!c.actif && <span className="text-muted-foreground"> (inactif)</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
