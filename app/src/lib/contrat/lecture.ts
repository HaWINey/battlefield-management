/**
 * Plan 22 — lectures des contrats SIGNÉS et des garanties en vigueur (fiche du projet, connecteur, appels de service).
 * Lecture seule, toujours dans l'organisation active (prismaOrg).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { etatGaranties } from "./garantie";
import type { LigneGarantie } from "./types";

const lignesDe = (v: unknown): LigneGarantie[] => (Array.isArray(v) ? (v as LigneGarantie[]) : []);
const jour = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/** Aujourd'hui à Québec, comme date sans heure (UTC minuit). */
function aujourdhuiQuebec(): Date {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return new Date(`${p}T00:00:00.000Z`);
}

/** Contrat signé d'une soumission ou d'un projet : clauses retenues, garanties, données figées. null = aucun. */
export async function lireContratSigne(p: { quoteId?: string | null; projectId?: string | null }) {
  const { db } = await prismaOrg();
  if (!p.quoteId && !p.projectId) return null;
  const contrats = await db.contratSigne.findMany({
    where: p.quoteId ? { quoteId: p.quoteId } : { quote: { projectId: p.projectId! } },
    include: { quote: { select: { id: true, numero: true, projectId: true, clientId: true, total: true, project: { select: { name: true, status: true, termineLe: true } }, client: { select: { name: true } } } } },
    orderBy: { signedAt: "asc" },
  });
  return contrats.map((c) => ({
    quoteId: c.quoteId,
    numero: c.quote.numero,
    client: c.quote.client?.name ?? null,
    projet: c.quote.project ? { id: c.quote.projectId, nom: c.quote.project.name, statut: c.quote.project.status } : null,
    modeleVersion: c.modeleVersion,
    signePar: c.signedName,
    signeLe: c.signedAt.toISOString(),
    clausesRetenues: c.clausesRetenues,
    donnees: c.donneesSnapshot,
    garanties: etatGaranties(lignesDe(c.garantiesSnapshot), c.garantieDebutLe, aujourdhuiQuebec()),
    finDesTravaux: jour(c.garantieDebutLe),
    pdfSha256: c.pdfSha256,
    documentId: c.documentId,
    certificatDocumentId: c.certificatDocumentId,
    certificatEnvoyeLe: c.certificatEnvoyeLe?.toISOString() ?? null,
  }));
}

/**
 * Garanties par client ou par projet, avec dates de début et d'expiration (appels de service). Sans filtre : tous les
 * contrats signés. `seulementEnVigueur` (défaut) : garde les garanties en vigueur ou en attente de la fin des travaux.
 */
export async function garantiesActives(p: { clientId?: string | null; projectId?: string | null; recherche?: string | null; seulementEnVigueur?: boolean } = {}) {
  const { db } = await prismaOrg();
  const recherche = p.recherche?.trim();
  const contrats = await db.contratSigne.findMany({
    where: {
      quote: {
        ...(p.clientId ? { clientId: p.clientId } : {}),
        ...(p.projectId ? { projectId: p.projectId } : {}),
        ...(recherche ? { OR: [{ client: { name: { contains: recherche, mode: "insensitive" as const } } }, { project: { name: { contains: recherche, mode: "insensitive" as const } } }, { numero: { contains: recherche, mode: "insensitive" as const } }] } : {}),
      },
    },
    include: { quote: { select: { numero: true, projectId: true, clientId: true, client: { select: { name: true, phone: true } }, project: { select: { name: true, status: true, address: true, city: true } } } } },
    orderBy: { signedAt: "desc" },
    take: 200,
  });
  const jourJ = aujourdhuiQuebec();
  const garder = p.seulementEnVigueur !== false;
  return contrats.flatMap((c) => {
    const garanties = etatGaranties(lignesDe(c.garantiesSnapshot), c.garantieDebutLe, jourJ).filter((g) => !garder || g.etat === "EN_VIGUEUR" || g.etat === "EN_ATTENTE_FIN_TRAVAUX");
    if (!garanties.length) return [];
    return [{
      quoteId: c.quoteId, numero: c.quote.numero,
      clientId: c.quote.clientId, client: c.quote.client?.name ?? null, telephone: c.quote.client?.phone ?? null,
      projectId: c.quote.projectId, projet: c.quote.project?.name ?? null, statutProjet: c.quote.project?.status ?? null,
      adresse: [c.quote.project?.address, c.quote.project?.city].filter(Boolean).join(", ") || null,
      signeLe: jour(c.signedAt), finDesTravaux: jour(c.garantieDebutLe), garanties,
    }];
  });
}
