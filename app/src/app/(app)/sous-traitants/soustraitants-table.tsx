"use client";

import { useMemo, useState, useTransition, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Phone, Mail, CheckCircle2, Trash2, Globe, Facebook, Instagram, Linkedin, HardHat } from "lucide-react";
import type { SousTraitant } from "@prisma/client";
import { SPECIALITES } from "@/lib/sous-traitants/specialites";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EtatVide } from "@/components/ui/etat-vide";
import { TableauDonnees, type LigneTableau } from "@/components/ui/tableau-donnees";
import { formater } from "@/components/ui/tableau-donnees-logique";
import { SousTraitantForm, STATUT_LABEL } from "./soustraitant-form";
import { marquerContactFait, setSousTraitantStatut, deleteSousTraitant } from "./actions";
import { EchangesPrix } from "./echanges-prix";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { telephoneAffiche } from "@/lib/telephone-affiche";
import { confirmer, demander } from "@/components/ui/confirmation";
import {
  COLONNES_SOUS_TRAITANTS, cleStatutSousTraitant, filtrerSpecialite, filtresStatutSousTraitant, relanceDue, specialitesPresentes,
  valeursSousTraitant,
} from "./soustraitants-colonnes";

const STATUT_BADGE: Record<string, string> = {
  NOUVEAU: "bg-blue-100 text-blue-800",
  RENCONTRE: "bg-violet-100 text-violet-800",
  ACTIF: "bg-emerald-100 text-emerald-800",
  INACTIF: "bg-muted text-muted-foreground",
};

const selectCls = "h-8 rounded-md border border-input bg-background px-2 text-xs";

/** Statut de référencement (designers copiés depuis Référencement), calculé côté serveur. */
/** Colonnes envoyées au navigateur (vitesse, passe 2 : seulement celles du tableau et du formulaire). */
export type ColonnesSousTraitant = Pick<SousTraitant,
  "id" | "nom" | "contactNom" | "specialite" | "phone" | "email" | "website" | "facebook" | "instagram" | "linkedin" | "ville" |
  "statut" | "tarifs" | "notes" | "gamme" | "dernierContactAt" | "rappelContactAt" | "demandePrixAt" | "derniereReponseAt" | "formulairePrixAt">;

export type LigneSousTraitant = ColonnesSousTraitant & {
  referencement: { label: string; ton: "ok" | "attente" | "refus" | "neutre" } | null;
  /** Demande de prix : nombre de prix reçus à valider / validés. */
  prixCompte: { aValider: number; valides: number };
};

const GAMME_COURTE: Record<string, string> = { ECONOMIQUE: "Économique", MILIEU: "Milieu de gamme", HAUT_DE_GAMME: "Haut de gamme" };

/** « Prix : demandés / a répondu / 3 à valider · 5 validés » (null = jamais demandé). */
function etatPrix(r: LigneSousTraitant): string | null {
  const { aValider, valides } = r.prixCompte;
  if (aValider || valides) return [aValider ? `${aValider} à valider` : null, valides ? `${valides} validé(s)` : null].filter(Boolean).join(" · ");
  if (r.formulairePrixAt) return "formulaire reçu";
  if (r.derniereReponseAt) return "a répondu";
  if (r.demandePrixAt) return "demandés";
  return null;
}

const TON_REF: Record<string, string> = {
  ok: "bg-emerald-100 text-emerald-800",
  attente: "bg-amber-100 text-amber-800",
  refus: "bg-red-100 text-red-800",
  neutre: "bg-muted text-muted-foreground",
};

const FILTRES_STATUT = filtresStatutSousTraitant(STATUT_LABEL);
const COLONNE_RELANCE = COLONNES_SOUS_TRAITANTS.find((c) => c.cle === "relance")!;
/** Les fenêtres (prix, modification) sont des portails : leurs clics remontent dans l'arbre React jusqu'à la ligne
 *  cliquable. On les arrête ici pour qu'un clic dans une fenêtre n'ouvre jamais la fiche. */
const arreter = (e: MouseEvent) => e.stopPropagation();

/** L11-06 : liste des sous-traitants sur le tableau commun (recherche, pastilles de statut et tri gardés dans
 *  l'adresse ; spécialité par menu cherchable). Actions de ligne inchangées. */
export function SousTraitantsTable({ rows, boiteCourriel }: { rows: LigneSousTraitant[]; boiteCourriel: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [specialite, setSpecialite] = useState("");

  const specialites = useMemo(() => specialitesPresentes(rows, SPECIALITES), [rows]);
  const filtered = useMemo(() => filtrerSpecialite(rows, specialite, specialites), [rows, specialite, specialites]);

  async function contactFait(id: string, nom: string) {
    const rep = await demander({ titre: `Contact fait avec ${nom}`, libelle: "Prochaine relance dans combien de jours ?", aide: "Vide = aucune relance.", valeur: "60", type: "nombre", action: "Noter le contact" });
    if (rep === null) return;
    const jours = parseInt(rep, 10);
    start(async () => {
      const r = await marquerContactFait(id, Number.isFinite(jours) && jours > 0 ? jours : undefined);
      if (r.ok) {
        toast.success("Contact noté");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  const maintenant = Date.now();
  const lignes: LigneTableau[] = filtered.map((r) => {
    const v = valeursSousTraitant(r, STATUT_LABEL);
    const due = relanceDue(r, maintenant);
    const prix = etatPrix(r);
    return {
      id: r.id,
      href: `/sous-traitants/${r.id}`,
      ton: due ? "warning" : undefined,
      filtres: [cleStatutSousTraitant(r.statut)],
      cellules: {
        nom: {
          v: v.nom,
          aff: (
            <span title="Voir la fiche (infos et prix)">
              {r.nom}
              {r.contactNom && <span className="block text-xs font-normal">{r.contactNom}</span>}
              {r.ville && <span className="block text-xs font-normal text-muted-foreground">{r.ville}</span>}
            </span>
          ),
        },
        specialite: {
          v: v.specialite,
          aff: (
            <>
              {r.specialite}
              {r.referencement && (
                <span
                  title="Statut dans la campagne de référencement"
                  className={cn("mt-1 block w-fit rounded px-1.5 py-0.5 text-2xs", TON_REF[r.referencement.ton])}
                >
                  Référencement : {r.referencement.label}
                </span>
              )}
              {prix && (
                <span className="mt-1 block w-fit rounded bg-violet-100 px-1.5 py-0.5 text-2xs text-violet-900 dark:bg-violet-900/40 dark:text-violet-100">
                  Prix : {prix}
                </span>
              )}
              {r.gamme && <span className="mt-1 block w-fit rounded bg-sky-100 px-1.5 py-0.5 text-2xs text-sky-900">{GAMME_COURTE[r.gamme] ?? r.gamme}</span>}
            </>
          ),
        },
        contact: {
          v: v.contact,
          aff: (
            <>
              <span className="block text-sm">{r.contactNom ?? "—"}</span>
              <span className="flex gap-2 text-xs">
                {r.phone && (
                  <a href={`tel:${r.phone}`} className="flex items-center gap-1 text-primary hover:underline">
                    <Phone className="h-3 w-3" aria-hidden />
                    {telephoneAffiche(r.phone)}
                  </a>
                )}
                {r.email && (
                  <a href={`mailto:${r.email}`} aria-label={`Courriel à ${r.nom}`} className="flex items-center gap-1 text-primary hover:underline">
                    <Mail className="h-3 w-3" aria-hidden />
                    courriel
                  </a>
                )}
                {r.website && (
                  <a href={r.website} target="_blank" rel="noreferrer" title={r.website} aria-label={`Site web de ${r.nom}`} className="flex items-center gap-1 text-primary hover:underline">
                    <Globe className="h-3 w-3" aria-hidden />
                    site
                  </a>
                )}
              </span>
              {(r.facebook || r.instagram || r.linkedin) && (
                <span className="flex gap-2 pt-1 text-muted-foreground">
                  {r.facebook && <a href={r.facebook} target="_blank" rel="noreferrer" title="Facebook" aria-label={`Facebook de ${r.nom}`} className="hover:text-primary"><Facebook className="h-3.5 w-3.5" aria-hidden /></a>}
                  {r.instagram && <a href={r.instagram} target="_blank" rel="noreferrer" title="Instagram" aria-label={`Instagram de ${r.nom}`} className="hover:text-primary"><Instagram className="h-3.5 w-3.5" aria-hidden /></a>}
                  {r.linkedin && <a href={r.linkedin} target="_blank" rel="noreferrer" title="LinkedIn" aria-label={`LinkedIn de ${r.nom}`} className="hover:text-primary"><Linkedin className="h-3.5 w-3.5" aria-hidden /></a>}
                </span>
              )}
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
              onChange={(e) =>
                start(async () => {
                  await setSousTraitantStatut(r.id, e.target.value as never);
                  router.refresh();
                })
              }
            >
              {Object.entries(STATUT_LABEL).map(([val, l]) => (
                <option key={val} value={val}>
                  {l}
                </option>
              ))}
            </select>
          ),
        },
        tarifs: {
          v: v.tarifs,
          aff: (
            <span className="line-clamp-2 max-w-[220px] text-xs" title={r.tarifs ?? undefined}>
              {r.tarifs ?? "—"}
            </span>
          ),
        },
        dernierContact: v.dernierContact ? v.dernierContact : { v: null, aff: "jamais" },
        relance: due
          ? { v: v.relance, aff: <span className="font-medium text-warning">{formater(COLONNE_RELANCE, v.relance)} ⚠️</span> }
          : v.relance,
        actions: {
          v: v.actions,
          aff: (
            <span className="flex justify-end gap-0.5" onClick={arreter}>
              <EchangesPrix id={r.id} nom={r.nom} aValider={r.prixCompte.aValider} nbPrix={r.prixCompte.valides} boiteCourriel={boiteCourriel} />
              <Button
                variant="ghost"
                size="icon"
                title="Contact fait (replanifie la relance)"
                aria-label={`Contact fait avec ${r.nom} (replanifie la relance)`}
                disabled={pending}
                onClick={() => contactFait(r.id, r.nom)}
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </Button>
              <SousTraitantForm sousTraitant={r} specialites={[]} />
              <Button
                variant="ghost"
                size="icon"
                title="Supprimer"
                aria-label={`Supprimer ${r.nom}`}
                className="text-destructive"
                disabled={pending}
                onClick={async () => {
                  if (!(await confirmer(`Supprimer « ${r.nom} »?`))) return;
                  start(async () => {
                    await deleteSousTraitant(r.id);
                    toast.success("Supprimé");
                    router.refresh();
                  });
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
    <TableauDonnees
      data-tableau="sous-traitants"
      colonnes={COLONNES_SOUS_TRAITANTS}
      lignes={lignes}
      recherche="Rechercher (nom, spécialité, notes…)"
      filtres={FILTRES_STATUT}
      urlEtat
      parPage={100}
      outils={
        <ListeCherchable className="w-full sm:w-64" value={specialite} onChange={setSpecialite} vide="Toutes les spécialités" options={specialites.map((s) => ({ valeur: s, libelle: s }))} />
      }
      vide={
        <EtatVide
          icone={<HardHat />}
          titre="Aucun sous-traitant"
          phrase="Ajoutez vos personnes-ressources (céramique, plomberie…) pour garder leurs prix et rester en contact."
          action={<SousTraitantForm />}
        />
      }
    />
  );
}
