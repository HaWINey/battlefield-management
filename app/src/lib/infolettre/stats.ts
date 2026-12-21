/**
 * Statistiques de l'infolettre pour Marketing & analyse → Infolettre.
 * Ouvertures : estimation haute (certains lecteurs chargent les images d'office).
 * Clics : un antivirus d'entreprise peut « cliquer » pour vérifier un lien ; on compte les personnes.
 */
import { prismaOrg } from "@/lib/organisation/db";
import type { ContenuInfolettre, Edition, MiseEnPage } from "@/lib/infolettre/gabarit";
import { MISES_EN_PAGE } from "@/lib/infolettre/gabarit";

export interface StatsEdition {
  edition: Edition;
  campagneId: string;
  envoyes: number;
  echecs: number;
  enAttente: number;
  ouvreurs: number;
  cliqueurs: number;
}

export interface NumeroStats {
  id: string;
  numero: number;
  statut: "PRETE" | "BLOQUEE" | "ENVOYEE";
  envoiAt: Date;
  envoyeeAt: Date | null;
  raisonBlocage: string | null;
  problemes: string[];
  mise: MiseEnPage | null;
  sujetClients: string | null;
  projet: string | null;
  recette: string | null;
  conseil: string | null;
  editions: StatsEdition[];
  liens: { url: string; clics: number; personnes: number }[];
  desabonnements: number;
}

export interface StatsInfolettre {
  active: boolean;
  prochainePreparation: Date | null;
  prochain: NumeroStats | null;
  historique: NumeroStats[];
  abonnes: { clients: number; referencement: number; soustraitants: number };
  desabonnes: { type: string; nom: string; quand: Date | null }[];
  prochaineMise: MiseEnPage;
  totaux: { envoyes: number; ouvreurs: number; cliqueurs: number };
}

const EDITION_DE_NOM = (nom: string): Edition => (/Clients$/.test(nom) ? "clients" : /référencement$/i.test(nom) ? "referencement" : "soustraitants");

/** Libellé lisible d'un lien de l'infolettre (pour le tableau des clics). */
export function libelleLien(url: string): string {
  if (/#soumission/.test(url)) return "Demander une soumission";
  if (/\/partenaire\/referer\//.test(url)) return "Référer un client";
  if (/\/recettes\//.test(url)) return `Recette : ${decodeURIComponent(url.replace(/^.*\/recettes\//, "").replace(/[-_]/g, " "))}`;
  if (/renovation-cuisine/.test(url)) return "Réalisations cuisine";
  if (/salle-de-bain/.test(url)) return "Réalisations salle de bain";
  if (/terrassement/.test(url)) return "Réalisations terrassement";
  const racine = /^https?:\/\/(?:www\.)?([^/?#]+)\/?$/.exec(url);
  if (racine) return `Site ${racine[1]}`;
  return url.replace(/^https?:\/\//, "").slice(0, 60);
}

async function statsNumero(inf: { id: string; numero: number; statut: NumeroStats["statut"]; envoiAt: Date; envoyeeAt: Date | null; raisonBlocage: string | null; problemes: string[]; contenu: unknown; campagneIds: string[] }, finPeriode: Date | null): Promise<NumeroStats> {
  const c = inf.contenu as Partial<ContenuInfolettre>;
  const campagnes = inf.campagneIds.length
    ? await (await prismaOrg()).db.campagne.findMany({ where: { id: { in: inf.campagneIds } }, select: { id: true, nom: true } })
    : [];
  const editions: StatsEdition[] = [];
  for (const camp of campagnes) {
    const parStatut = await (await prismaOrg()).db.campagneDestinataire.groupBy({ by: ["statut"], where: { campagneId: camp.id }, _count: { _all: true } });
    const n = (s: string) => parStatut.find((x) => x.statut === s)?._count._all ?? 0;
    const [ouvreurs, cliqueurs] = await Promise.all([
      (await prismaOrg()).db.campagneDestinataire.count({ where: { campagneId: camp.id, ouvertAt: { not: null } } }),
      (await prismaOrg()).db.campagneDestinataire.count({ where: { campagneId: camp.id, clicAt: { not: null } } }),
    ]);
    editions.push({ edition: EDITION_DE_NOM(camp.nom), campagneId: camp.id, envoyes: n("ENVOYE"), echecs: n("ECHEC"), enAttente: n("EN_ATTENTE"), ouvreurs, cliqueurs });
  }
  const ordre: Edition[] = ["clients", "referencement", "soustraitants"];
  editions.sort((a, b) => ordre.indexOf(a.edition) - ordre.indexOf(b.edition));

  let liens: NumeroStats["liens"] = [];
  if (inf.campagneIds.length) {
    const ev = await (await prismaOrg()).db.campagneEvenement.findMany({ where: { campagneId: { in: inf.campagneIds }, type: "CLIC" }, select: { url: true, destinataireId: true } });
    const parLien = new Map<string, { clics: number; personnes: Set<string> }>();
    for (const e of ev) {
      const k = libelleLien(e.url ?? "");
      const v = parLien.get(k) ?? { clics: 0, personnes: new Set<string>() };
      v.clics++;
      v.personnes.add(e.destinataireId);
      parLien.set(k, v);
    }
    liens = [...parLien].map(([url, v]) => ({ url, clics: v.clics, personnes: v.personnes.size })).sort((a, b) => b.personnes - a.personnes);
  }

  let desabonnements = 0;
  if (inf.envoyeeAt) {
    const periode = { gte: inf.envoyeeAt, ...(finPeriode ? { lt: finPeriode } : {}) };
    const [a, b, d] = await Promise.all([
      (await prismaOrg()).db.client.count({ where: { infolettreOptOutAt: periode } }),
      (await prismaOrg()).db.referrer.count({ where: { infolettreOptOutAt: periode } }),
      (await prismaOrg()).db.sousTraitant.count({ where: { infolettreOptOutAt: periode } }),
    ]);
    desabonnements = a + b + d;
  }

  return {
    id: inf.id,
    numero: inf.numero,
    statut: inf.statut,
    envoiAt: inf.envoiAt,
    envoyeeAt: inf.envoyeeAt,
    raisonBlocage: inf.raisonBlocage,
    problemes: inf.problemes,
    mise: c.mise ?? null,
    sujetClients: c.clients?.sujet ?? null,
    projet: c.projet?.titre ?? null,
    recette: c.recette?.titre ?? null,
    conseil: c.conseil?.titre ?? null,
    editions,
    liens,
    desabonnements,
  };
}

export async function chargerStatsInfolettre(): Promise<StatsInfolettre> {
  const { infolettreActive } = await import("@/lib/infolettre/etat");
  const { destinataires } = await import("@/lib/infolettre/envoyer");
  const [active, job, numeros, listes, maxNum] = await Promise.all([
    infolettreActive(),
    (await prismaOrg()).db.scheduledJob.findFirst({ where: { type: "INFOLETTRE_PREPARER", status: { in: ["PENDING", "RUNNING"] } }, orderBy: { runAt: "asc" }, select: { runAt: true } }),
    (await prismaOrg()).db.infolettre.findMany({ orderBy: { numero: "desc" }, take: 30 }),
    destinataires(),
    (await prismaOrg()).db.infolettre.aggregate({ _max: { numero: true } }),
  ]);

  const envoyes = numeros.filter((n) => n.statut === "ENVOYEE");
  const historique: NumeroStats[] = [];
  for (let i = 0; i < envoyes.length; i++) historique.push(await statsNumero(envoyes[i], i > 0 ? envoyes[i - 1].envoyeeAt : null));

  const aVenir = numeros.find((n) => n.statut !== "ENVOYEE" && n.envoiAt.getTime() > Date.now() - 3600_000) ?? null;
  const prochain = aVenir ? await statsNumero(aVenir, null) : null;

  const [dc, dr, ds] = await Promise.all([
    (await prismaOrg()).db.client.findMany({ where: { infolettreOptOut: true }, select: { name: true, infolettreOptOutAt: true } }),
    (await prismaOrg()).db.referrer.findMany({ where: { infolettreOptOut: true }, select: { nom: true, infolettreOptOutAt: true } }),
    (await prismaOrg()).db.sousTraitant.findMany({ where: { infolettreOptOut: true }, select: { nom: true, infolettreOptOutAt: true } }),
  ]);
  const desabonnes = [
    ...dc.map((x) => ({ type: "Client", nom: x.name, quand: x.infolettreOptOutAt })),
    ...dr.map((x) => ({ type: "Partenaire", nom: x.nom, quand: x.infolettreOptOutAt })),
    ...ds.map((x) => ({ type: "Sous-traitant", nom: x.nom, quand: x.infolettreOptOutAt })),
  ].sort((a, b) => (b.quand?.getTime() ?? 0) - (a.quand?.getTime() ?? 0));

  const totaux = historique.flatMap((h) => h.editions).reduce((t, e) => ({ envoyes: t.envoyes + e.envoyes, ouvreurs: t.ouvreurs + e.ouvreurs, cliqueurs: t.cliqueurs + e.cliqueurs }), { envoyes: 0, ouvreurs: 0, cliqueurs: 0 });
  const prochainRang = prochain?.numero ?? (maxNum._max.numero ?? 0) + 1;

  return {
    active,
    prochainePreparation: job?.runAt ?? null,
    prochain,
    historique,
    abonnes: { clients: listes.clients.length, referencement: listes.referencement.length, soustraitants: listes.soustraitants.length },
    desabonnes,
    prochaineMise: prochain?.mise ?? MISES_EN_PAGE[(prochainRang - 1) % MISES_EN_PAGE.length],
    totaux,
  };
}
