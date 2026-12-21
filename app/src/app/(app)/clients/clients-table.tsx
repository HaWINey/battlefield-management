"use client";

import { LienTel, LienCourriel } from "@/components/liens-contact";
import { useMemo } from "react";
import { Users } from "lucide-react";
import { EtatVide } from "@/components/ui/etat-vide";
import { TableauDonnees, type LigneTableau } from "@/components/ui/tableau-donnees";
import type { ClientType } from "@prisma/client";
import { clientTypeLabel } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { COLONNES_CLIENTS, FILTRES_CLIENTS, filtresClient, suiviDu, valeursClient } from "./clients-colonnes";

export interface ClientRow {
  id: string;
  name: string;
  type: ClientType;
  contactName: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  projets: number;
  devis: number;
  // Réglages rapides (docs/plan/17)
  responsableId: string | null;
  responsable: string | null;
  attenteDe: "CLIENT" | "FOURNISSEUR" | "NOUS" | null;
  attenteDepuis: string | null;
  prochainSuiviLe: string | null;
  priorite: "NORMALE" | "HAUTE" | "CHAUD";
  statut?: string;
}

const libAttente = { CLIENT: "Client", FOURNISSEUR: "Fournisseur", NOUS: "Nous" } as const;
// L11-03 : couleurs en jetons du thème (clair + sombre) au lieu des palettes codées en dur.
const couleurAttente = {
  CLIENT: "bg-info-doux text-info",
  FOURNISSEUR: "bg-warning-doux text-warning",
  NOUS: "bg-primary/10 text-primary",
} as const;
const joursDepuis = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
const fmtSuivi = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short", timeZone: "America/Toronto" });

/** Nom + pastilles de suivi (responsable, attente, prochain suivi, priorité, soumission à faire). */
function NomClient({ c, maintenant }: { c: ClientRow; maintenant: Date }) {
  const du = suiviDu(c.prochainSuiviLe, maintenant);
  return (
    <>
      {c.name}
      {(c.responsable || c.attenteDe || c.prochainSuiviLe || c.priorite !== "NORMALE" || c.statut === "SOUMISSION_A_FAIRE") && (
        <span className="mt-1 flex flex-wrap gap-1 text-xs font-normal">
          {c.statut === "SOUMISSION_A_FAIRE" && <span className="rounded bg-primary/10 px-1.5 text-primary">📝 Soumission à faire</span>}
          {c.priorite === "CHAUD" && <span className="rounded bg-destructive-doux px-1.5 text-destructive">🔥 Chaud</span>}
          {c.priorite === "HAUTE" && <span className="rounded bg-warning-doux px-1.5 text-warning">Haute</span>}
          {c.attenteDe && (
            <span className={`rounded px-1.5 ${couleurAttente[c.attenteDe]}`}>
              ⏳ {libAttente[c.attenteDe]}{c.attenteDepuis ? ` · ${joursDepuis(c.attenteDepuis)} j` : ""}
            </span>
          )}
          {c.prochainSuiviLe && (
            <span className={cn("rounded px-1.5", du ? "bg-destructive-doux text-destructive" : "bg-muted text-muted-foreground")}>
              📞 {fmtSuivi.format(new Date(c.prochainSuiviLe))}
            </span>
          )}
          {c.responsable && <span className="rounded bg-muted px-1.5 text-muted-foreground">👤 {c.responsable.split(" ")[0]}</span>}
        </span>
      )}
    </>
  );
}

export function ClientsTable({ clients, moi }: { clients: ClientRow[]; moi?: string }) {
  const lignes = useMemo<LigneTableau[]>(() => {
    const maintenant = new Date();
    return clients.map((c) => {
      const v = valeursClient(c, clientTypeLabel[c.type]);
      return {
        id: c.id,
        href: `/clients/${c.id}`,
        filtres: filtresClient(c, moi, maintenant),
        cellules: {
          nom: { v: v.nom, aff: <NomClient c={c} maintenant={maintenant} /> },
          type: { v: v.type, aff: <Badge variant="outline">{clientTypeLabel[c.type]}</Badge> },
          ville: v.ville,
          contact: {
            v: v.contact,
            aff: c.phone ? <LienTel tel={c.phone} /> : c.email ? <LienCourriel courriel={c.email} /> : (c.contactName ?? "—"),
          },
          projets: v.projets,
          devis: v.devis,
        },
      };
    });
  }, [clients, moi]);

  // Pas d'état dans l'adresse : l'onglet Devis de la même page s'en sert déjà (un seul tableau par page).
  return (
    <TableauDonnees
      data-tableau="clients"
      colonnes={COLONNES_CLIENTS}
      lignes={lignes}
      recherche="Rechercher un client…"
      filtres={FILTRES_CLIENTS}
      vide={
        <EtatVide
          icone={<Users />}
          titre="Aucun client acquis pour l'instant"
          phrase="Un lead devient client quand sa soumission est signée. Pour un client déjà acquis : « Nouveau client » en haut de la page."
        />
      }
    />
  );
}
