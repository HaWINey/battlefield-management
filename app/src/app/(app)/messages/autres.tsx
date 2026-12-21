import Link from "next/link";
import { AlertTriangle, MessageCircle, Users, Wrench } from "lucide-react";
import { lireAutresCanaux } from "@/lib/messages/autres-canaux";
import { LIBELLE_CANAL_AUTRE, LIBELLE_SANS_REPONSE, type FilAutre } from "@/lib/messages/sources/commun";
import { dureeEnMots, niveauAttente, type CanalBoite, type VueBoite } from "@/lib/messages/boite-logique";
import { formatDateTime } from "@/lib/utils";
import { EtatVide } from "@/components/ui/etat-vide";
import { BoutonTraite } from "./bouton-traite";

const COULEUR_ATTENTE = { normal: "text-muted-foreground", orange: "text-warning", rouge: "text-destructive font-medium" } as const;
const AUTEUR = { client: "Client", nous: "Toi", bot: "Bot" } as const;

function Icone({ canal }: { canal: FilAutre["canal"] }) {
  if (canal === "partenaires") return <Users className="h-3.5 w-3.5" />;
  if (canal === "sous-traitants") return <Wrench className="h-3.5 w-3.5" />;
  return <MessageCircle className="h-3.5 w-3.5" />;
}

/**
 * L7-09 (vague 6) — Messenger, Instagram, partenaires, sous-traitants dans la boîte Messages : LECTURE, plus « Marquer
 * traité » (passe 17, rien n'est envoyé). Chaque ligne mène à l'écran d'origine, où l'on répond déjà (cadre ChatbotX,
 * Référencement, fiche du sous-traitant).
 * Composant serveur, rendu dans un Suspense : ChatbotX est lu au plus 4 s, la page n'attend jamais plus.
 */
export async function ListeAutres({ vue, canal, maintenant, enTete }: { vue: VueBoite; canal: CanalBoite; maintenant: Date; enTete?: boolean }) {
  const { fils, indisponibles } = await lireAutresCanaux({ vue, canal });
  if (enTete && fils.length === 0 && indisponibles.length === 0) return null;
  return (
    <div className="space-y-2">
      {enTete && <h2 className="px-1 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Messenger, Instagram, partenaires, sous-traitants</h2>}
      {indisponibles.map((i) => (
        <p key={i.canal} role="status" className="flex items-start gap-2 rounded-md bg-warning-doux px-3 py-2 text-xs text-warning">
          <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {i.canal} indisponible pour le moment ({i.raison}). Le reste de la boîte est à jour.
        </p>
      ))}
      {fils.length === 0 ? (
        !enTete && <EtatVide cadre titre={vue === "a-repondre" ? "Rien à répondre ici." : "Aucune conversation dans ce filtre"} phrase="Les réponses se font dans l'écran d'origine (ChatbotX, Référencement, fiche du sous-traitant)." />
      ) : (
        <ul className="divide-y rounded-lg border bg-card" data-boite-autres>
          {fils.map((f) => (
            <li key={`${f.canal}:${f.refId}`}>
              <Link href={f.lien} className="block space-y-1 px-3 py-2.5 hover:bg-muted/50" title="Ouvrir l'écran d'origine pour répondre">
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate font-medium">{f.personne}</span>
                  {f.detail && <span className="max-w-[40%] truncate text-xs text-muted-foreground">{f.detail}</span>}
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    <Icone canal={f.canal} />
                    {LIBELLE_CANAL_AUTRE[f.canal]}
                  </span>
                </div>
                {f.dernier.extrait && (
                  <p className="truncate text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">{AUTEUR[f.dernier.auteur]} :</span> {f.dernier.extrait}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                  {f.aRepondre && f.recuLe ? (
                    <span className={COULEUR_ATTENTE[niveauAttente(f.recuLe, maintenant)]} title={`Reçu le ${formatDateTime(f.recuLe)}`}>
                      attend depuis {dureeEnMots(f.recuLe, maintenant)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">{formatDateTime(f.dernier.le)}</span>
                  )}
                  {f.botActif === true && <span className="text-muted-foreground">bot actif</span>}
                  {f.sansReponse && <span className="text-muted-foreground">rien à faire : {LIBELLE_SANS_REPONSE[f.sansReponse]}</span>}
                  <span className="ml-auto text-muted-foreground">Répondre dans l&apos;écran d&apos;origine →</span>
                </div>
              </Link>
              {/* Passe 17 : « Traité » sans répondre (hors du lien : un bouton ne va pas dans un <a>). Rien n'est envoyé. */}
              {f.aRepondre && (
                <div className="px-3 pb-2.5">
                  <BoutonTraite leadId={f.refId} canal={f.canal} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Pendant la lecture (ChatbotX jusqu'à 4 s). */
export function ChargementAutres() {
  return <p className="px-1 py-3 text-xs text-muted-foreground" role="status">Lecture de Messenger, Instagram, partenaires et sous-traitants…</p>;
}
