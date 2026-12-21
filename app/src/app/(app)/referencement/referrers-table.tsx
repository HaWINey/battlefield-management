"use client";

import { useEffect, useState, useTransition, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Phone, Mail, CheckCircle2, Trash2, Send, Square, BellOff, Sparkles, Globe, FileSignature, ExternalLink, UserPlus, Handshake } from "lucide-react";
import type { Referrer } from "@prisma/client";
import { formatDateShort, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { TableauDonnees, type LigneTableau } from "@/components/ui/tableau-donnees";
import { formater } from "@/components/ui/tableau-donnees-logique";
import { EtatVide } from "@/components/ui/etat-vide";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import {
  COLONNES_PARTENAIRES, admissibleSuivi, admissiblesAffiches, cleStatutPartenaire, filtrerType, filtresStatutPartenaire,
  relanceDuePartenaire, texteSuivi, valeursPartenaire,
} from "./referrers-colonnes";
import { ReferrerForm, STATUT_LABEL } from "./referrer-form";
import { Echanges } from "./echanges";
import {
  marquerContactFait,
  setReferrerStatut,
  deleteReferrer,
  demarrerSuiviPartenaires,
  arreterSuiviPartenaire,
  envoyerEntentePartenaire,
} from "./actions";
import { telephoneAffiche } from "@/lib/telephone-affiche";
import { confirmer, demander } from "@/components/ui/confirmation";

/** Étape en attente du suivi automatique (calculée côté serveur). */
/** Colonnes envoyées au navigateur (vitesse, passe 2 : seulement celles du tableau et du formulaire, ~1 100 lignes). */
export type LigneReferrer = Pick<Referrer,
  "id" | "nom" | "agence" | "type" | "phone" | "email" | "ville" | "statut" | "commission" | "nbReferences" | "notes" |
  "rappelContactAt" | "emailOptOut" | "interesseAt" | "interesseMessage" | "website" | "webVerifieAt" | "derniereReponseAt">;

export interface SuiviInfo {
  etape: number;
  total: number;
  prochainAt: string;
}

/** Dernière entente de référencement (hors annulées) d'un partenaire. */
export interface EntenteInfo {
  statut: "ENVOYEE" | "SIGNEE";
  /** Lien vers la copie signée (SIGNEE seulement). */
  lien?: string;
  /** Lien personnel « Référer un client » (entente signée). */
  lienReference?: string;
}

const STATUT_BADGE: Record<string, string> = {
  NOUVEAU: "bg-info-doux text-info",
  CONTACTE: "bg-primary/10 text-primary",
  INTERESSE: "bg-warning-doux text-warning",
  ACTIF: "bg-success-doux text-success",
  INACTIF: "bg-muted text-muted-foreground",
};

const selectCls = "h-8 rounded-md border border-input bg-background px-2 text-xs";
const FILTRES_STATUT = filtresStatutPartenaire(STATUT_LABEL);
const COLONNE_RELANCE = COLONNES_PARTENAIRES.find((c) => c.cle === "relance")!;
/** Les clics des fenêtres (échanges, formulaire) ne remontent pas jusqu'à la ligne. */
const arreterClic = (e: MouseEvent) => e.stopPropagation();

export function ReferrersTable({
  rows,
  types,
  suivis,
  reponses,
  ententes = {},
  adresseManquante,
  boiteCourriel,
  ouvrir = null,
}: {
  /** Passe 17 : partenaire à ouvrir (?partenaire=<id>, lien de la boîte Messages) : filtré par son nom, échanges ouverts. */
  ouvrir?: string | null;
  rows: LigneReferrer[];
  types: string[];
  suivis: Record<string, SuiviInfo>;
  /** Nombre de réponses reçues (courriel/texto) par partenaire. */
  reponses: Record<string, number>;
  /** Dernière entente (hors annulées) par partenaire. */
  ententes?: Record<string, EntenteInfo>;
  adresseManquante: boolean;
  /** Boîte Gmail de l'entreprise (liens « ouvrir dans Gmail »). */
  boiteCourriel: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rechercheInitiale] = useState(() => (ouvrir && rows.find((r) => r.id === ouvrir)?.nom) || "");
  // Passe 17 : ouvre la fenêtre des échanges du partenaire demandé (une fois, au chargement). Le bouton existe deux
  // fois (carte du téléphone et ligne du tableau) : on prend celui qui est affiché.
  useEffect(() => {
    if (!ouvrir) return;
    const boutons = Array.from(document.querySelectorAll<HTMLElement>(`[data-ouvrir-echanges="${CSS.escape(ouvrir)}"]`));
    const b = boutons.find((x) => x.offsetParent !== null) ?? boutons[0];
    if (!b) return;
    b.scrollIntoView({ block: "center" });
    b.click();
  }, [ouvrir]);
  const [type, setType] = useState("");
  // Lignes affichées par le tableau (type, pastilles de statut, recherche) : le suivi en lot ne vise qu'elles, comme avant.
  const [visibles, setVisibles] = useState<string[] | null>(null);

  const filtered = filtrerType(rows, type, types);
  const maintenant = Date.now();
  const admissible = (r: LigneReferrer) => admissibleSuivi(r, suivis);
  const admissiblesFiltres = admissiblesAffiches(filtered, visibles, suivis);

  async function demarrer(ids: string[], libelle: string) {
    if (!(await confirmer(`Démarrer le suivi automatique pour ${libelle}?\n\n4 courriels (aujourd'hui, J+3, J+7, J+14) et 2 textos (aujourd'hui et J+7) si on a un cellulaire, envoyés les jours ouvrables entre 9 h et 17 h. Le suivi s'arrête dès que la personne répond (courriel ou texto), clique « Ça m'intéresse » ou se désabonne : vous recevez alors un texto et une tâche.`))) return;
    start(async () => {
      const r = await demarrerSuiviPartenaires(ids);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success(`Suivi démarré pour ${r.demarres} partenaire(s)${r.ignores ? ` · ${r.ignores} ignoré(s)` : ""}`);
      router.refresh();
    });
  }

  async function arreter(id: string, nom: string) {
    if (!(await confirmer(`Arrêter le suivi automatique de ${nom}? Les courriels pas encore partis sont annulés.`))) return;
    start(async () => {
      const r = await arreterSuiviPartenaire(id, { ia: true });
      if (r.ok) { toast.success("Suivi arrêté"); router.refresh(); }
      else toast.error(r.error ?? "Erreur");
    });
  }

  async function envoyerEntente(id: string, nom: string, renvoi: boolean) {
    const msg = renvoi
      ? `Renvoyer l'entente de référencement à ${nom}? Le même lien de signature lui est renvoyé par courriel.`
      : `Envoyer l'entente de référencement à ${nom}? Un courriel signé l'admin part avec le lien pour la compléter et la signer en ligne.`;
    if (!(await confirmer(msg))) return;
    start(async () => {
      const r = await envoyerEntentePartenaire(id);
      if (r.ok) { toast.success(r.deja ? "Entente renvoyée" : "Entente envoyée"); router.refresh(); }
      else toast.error(r.error ?? "Erreur");
    });
  }

  async function contactFait(id: string, nom: string) {
    const rep = await demander({ titre: `Contact fait avec ${nom}`, libelle: "Prochaine relance dans combien de jours ?", aide: "Vide = aucune relance.", valeur: "60", type: "nombre", action: "Noter le contact" });
    if (rep === null) return;
    const jours = parseInt(rep, 10);
    start(async () => {
      const r = await marquerContactFait(id, Number.isFinite(jours) && jours > 0 ? jours : undefined);
      if (r.ok) { toast.success("Contact noté"); router.refresh(); }
      else toast.error(r.error ?? "Erreur");
    });
  }

  const lignes: LigneTableau[] = filtered.map((r) => {
    const relanceDue = relanceDuePartenaire(r, maintenant);
    const suivi = suivis[r.id];
    const entente = ententes[r.id];
    const v = valeursPartenaire(r, STATUT_LABEL, texteSuivi(r, suivi));
    return {
      id: r.id,
      ton: relanceDue ? "warning" : undefined,
      filtres: [cleStatutPartenaire(r.statut)],
      cellules: {
        nom: {
          v: v.nom,
          aff: (
            <span onClick={arreterClic}>
              <Echanges
                id={r.id}
                nom={r.nom}
                telephone={r.phone ?? null}
                nbReponses={reponses[r.id] ?? 0}
                boiteCourriel={boiteCourriel}
                declencheur={
                  <button type="button" className="text-left font-medium hover:text-primary hover:underline" title="Voir la conversation (textos et courriels)" data-ouvrir-echanges={r.id}>
                    {r.nom}
                  </button>
                }
              />
              {entente && (
                <span
                  data-entente-etat={r.id}
                  className={cn(
                    "ml-1.5 inline-block rounded-full px-1.5 py-0.5 text-2xs font-medium",
                    entente.statut === "SIGNEE" ? "bg-success-doux text-success" : "bg-warning-doux text-warning",
                  )}
                >
                  {entente.statut === "SIGNEE" ? "✍️ Entente signée" : "📄 Entente envoyée"}
                </span>
              )}
              {r.ville && <span className="block text-xs text-muted-foreground">{r.ville}</span>}
            </span>
          ),
        },
        agence: {
          v: v.agence,
          aff: (
            <>
              <span className="block text-sm">{r.agence ?? "—"}</span>
              <span className="text-xs capitalize text-muted-foreground">{r.type}</span>
            </>
          ),
        },
        contact: {
          v: v.contact,
          aff: (
            <>
              <span className="flex gap-2 text-xs">
                {r.phone && <a href={`tel:${r.phone}`} className="flex items-center gap-1 text-primary hover:underline"><Phone className="h-3 w-3" aria-hidden />{telephoneAffiche(r.phone)}</a>}
                {r.email && <a href={`mailto:${r.email}`} aria-label={`Courriel à ${r.nom}`} className="flex items-center gap-1 text-primary hover:underline"><Mail className="h-3 w-3" aria-hidden />courriel</a>}
                {r.website && <a href={r.website} target="_blank" rel="noopener noreferrer" aria-label={`Site web de ${r.nom}`} className="flex items-center gap-1 text-primary hover:underline"><Globe className="h-3 w-3" aria-hidden />site</a>}
              </span>
              {!r.email && r.website && (
                <span data-courriel-etat={r.id} className="block text-xs text-muted-foreground">
                  {r.webVerifieAt ? "aucun courriel trouvé sur le site" : "courriel en recherche…"}
                </span>
              )}
              {r.commission && <span className="block max-w-[200px] truncate text-xs text-muted-foreground" title={r.commission}>{r.commission}</span>}
            </>
          ),
        },
        statut: {
          v: v.statut,
          aff: (
            <select
              aria-label={`Statut de ${r.nom}`}
              className={cn(selectCls, STATUT_BADGE[r.statut])}
              value={r.statut}
              disabled={pending}
              onChange={(e) => start(async () => { await setReferrerStatut(r.id, e.target.value as never); router.refresh(); })}
            >
              {Object.entries(STATUT_LABEL).map(([val, l]) => <option key={val} value={val}>{l}</option>)}
            </select>
          ),
        },
        references: v.references,
        relance: relanceDue
          ? { v: v.relance, aff: <span className="text-sm font-medium text-warning">{formater(COLONNE_RELANCE, v.relance)} ⚠️</span> }
          : v.relance,
        suivi: {
          v: v.suivi,
          aff: (
            <span className="text-xs" data-suivi-etat={r.id}>
              {r.statut === "INACTIF" && !r.emailOptOut ? (
                <span className="flex items-center gap-1 font-medium text-destructive" data-refus="pas_interesse">
                  Contacté · pas intéressé{r.derniereReponseAt ? ` · ${formatDateShort(new Date(r.derniereReponseAt).toISOString())}` : ""}
                </span>
              ) : r.derniereReponseAt && !r.emailOptOut ? (
                <span className="flex items-center gap-1 font-medium text-warning">
                  💬 A répondu · {formatDateShort(new Date(r.derniereReponseAt).toISOString())}
                </span>
              ) : r.interesseAt ? (
                <span className="flex items-center gap-1 font-medium text-warning" title={r.interesseMessage ?? undefined}>
                  <Sparkles className="h-3 w-3" aria-hidden />Intéressé · {formatDateShort(new Date(r.interesseAt).toISOString())}
                  {r.interesseMessage && " 💬"}
                </span>
              ) : r.emailOptOut ? (
                <span className="flex items-center gap-1 text-muted-foreground"><BellOff className="h-3 w-3" aria-hidden />Contacté · STOP (désabonné)</span>
              ) : suivi ? (
                <span>
                  Courriel {suivi.etape}/{suivi.total}
                  <span className="block text-muted-foreground">{formatDateShort(suivi.prochainAt)}</span>
                </span>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </span>
          ),
        },
        actions: {
          v: v.actions,
          aff: (
            <span className="flex justify-end gap-0.5" onClick={arreterClic}>
              {suivi ? (
                <Button variant="ghost" size="icon" title="Arrêter le suivi automatique" aria-label={`Arrêter le suivi automatique de ${r.nom}`} disabled={pending} onClick={() => arreter(r.id, r.nom)}>
                  <Square className="h-4 w-4 text-destructive" />
                </Button>
              ) : admissible(r) ? (
                <Button variant="ghost" size="icon" title="Démarrer le suivi automatique" aria-label={`Démarrer le suivi automatique de ${r.nom}`} disabled={pending || adresseManquante} onClick={() => demarrer([r.id], r.nom)}>
                  <Send className="h-4 w-4 text-primary" />
                </Button>
              ) : null}
              {entente?.statut === "SIGNEE" ? (
                entente.lien && (
                  <Button variant="ghost" size="icon" title="Voir l'entente signée" aria-label={`Voir l'entente signée de ${r.nom}`} asChild>
                    <a href={entente.lien} target="_blank" rel="noopener noreferrer" data-entente-voir={r.id}>
                      <ExternalLink className="h-4 w-4 text-success" />
                    </a>
                  </Button>
                )
              ) : null}
              {entente?.statut === "SIGNEE" && entente.lienReference ? (
                <Button
                  variant="ghost"
                  size="icon"
                  title="Copier son lien « Référer un client »"
                  aria-label={`Copier le lien « Référer un client » de ${r.nom}`}
                  data-lien-reference={r.id}
                  onClick={() => {
                    void navigator.clipboard.writeText(entente.lienReference!).then(
                      () => toast.success(`Lien de référence de ${r.nom} copié`),
                      () => toast.error("Copie impossible"),
                    );
                  }}
                >
                  <UserPlus className="h-4 w-4 text-success" />
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon"
                  title={entente ? "Renvoyer l'entente" : "Envoyer l'entente"}
                  aria-label={`${entente ? "Renvoyer" : "Envoyer"} l'entente à ${r.nom}`}
                  data-entente-envoyer={r.id}
                  disabled={pending || !r.email || r.emailOptOut}
                  onClick={() => envoyerEntente(r.id, r.nom, !!entente)}
                >
                  <FileSignature className={cn("h-4 w-4", entente ? "text-warning" : "text-primary")} />
                </Button>
              )}
              <Echanges id={r.id} nom={r.nom} telephone={r.phone ?? null} nbReponses={reponses[r.id] ?? 0} boiteCourriel={boiteCourriel} />
              <Button variant="ghost" size="icon" title="Contact fait (replanifie la relance)" aria-label={`Contact fait avec ${r.nom} (replanifie la relance)`} disabled={pending} onClick={() => contactFait(r.id, r.nom)}>
                <CheckCircle2 className="h-4 w-4 text-success" />
              </Button>
              <ReferrerForm referrer={r} types={types} />
              <Button
                variant="ghost"
                size="icon"
                title="Supprimer"
                aria-label={`Supprimer ${r.nom}`}
                className="text-destructive"
                disabled={pending}
                onClick={async () => {
                  if (!(await confirmer(`Supprimer « ${r.nom} »?`))) return;
                  start(async () => { await deleteReferrer(r.id); toast.success("Supprimé"); router.refresh(); });
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </span>
          ),
        },
      },
    };
  });

  return (
    <div className="space-y-4">
      {adresseManquante && (
        <p data-suivi="adresse-manquante" className="rounded-md border border-warning-bord bg-warning-doux p-3 text-sm text-warning">
          Le suivi automatique est bloqué : l&apos;adresse postale de Exemple n&apos;est pas configurée (variable
          ADRESSE_POSTALE_OPERATRICE). La loi anti-pourriel l&apos;exige dans chaque courriel.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{visibles?.length ?? filtered.length} référenceur(s)</p>
        <Button
          data-suivi="demarrer-lot"
          size="sm"
          variant="outline"
          disabled={pending || adresseManquante || admissiblesFiltres.length === 0}
          onClick={() => demarrer(admissiblesFiltres.map((r) => r.id), `${admissiblesFiltres.length} partenaire(s) affiché(s)`)}
          title="Partenaires affichés avec courriel ou téléphone, non désabonnés, sans réponse, statut Nouveau ou Contacté, sans suivi en cours"
        >
          <Send className="mr-2 h-4 w-4" />
          Suivi automatique ({admissiblesFiltres.length} admissible{admissiblesFiltres.length > 1 ? "s" : ""})
        </Button>
      </div>

      <TableauDonnees
        data-tableau="partenaires"
        colonnes={COLONNES_PARTENAIRES}
        lignes={lignes}
        recherche="Rechercher (nom, agence, ville…)"
        rechercheInitiale={rechercheInitiale}
        filtres={FILTRES_STATUT}
        urlEtat
        parPage={100}
        surFiltre={setVisibles}
        outils={
          types.length > 0 && (
            <ListeCherchable className="w-full sm:w-56" value={type} onChange={setType} vide="Tous les types" options={types.map((t) => ({ valeur: t, libelle: t }))} />
          )
        }
        vide={
          <EtatVide
            icone={<Handshake />}
            titre="Aucun partenaire de référencement"
            phrase="Ajoutez vos courtiers immobiliers pour garder le contact et les inclure dans vos campagnes."
          />
        }
      />
    </div>
  );
}
