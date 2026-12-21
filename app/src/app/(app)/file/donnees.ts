/**
 * L4-07 — Données de la « File du jour » (page /file et outil MCP `tableau_bord.file`). Lecture seulement, par prismaOrg
 * (entreprise courante). La file = leads des listes « Urgent » et « À appeler » du Bilan (getBilanFunnel, même vue, même
 * ordre), chacun avec sa carte réduite (demande, ville, prochain pas, 3 derniers messages) et ce qu'il faut à la fenêtre
 * « Résultat de l'appel » (mêmes champs que la fiche du lead).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { getBilanFunnel, type VueBilan } from "@/lib/tableau-bord/bilan";
import { extraireFile, garderPourFile, type ListeFile } from "@/lib/tableau-bord/file";
import { appelsSansReponse } from "@/lib/leads/appels";
import { prochainsPas } from "@/lib/leads/prochain-pas";
import { lireDetails, resumeCompact, texteLibre } from "@/lib/leads/details";
import { prenomDe } from "@/lib/leads/modeles-texto";
import type { LeadAppel } from "@/components/leads/resultat-appel";
import type { ChronoAppel } from "@/lib/tableau-bord/regles";

/** Au plus : une file se vide en une séance. */
const MAX_FILE = 60;

export interface MessageFile {
  sortant: boolean;
  ia: boolean;
  canal: string;
  texte: string;
  le: string;
}

export interface CarteFile {
  id: string;
  titre: string;
  /** « Pourquoi » du Bilan (« nouveau depuis 40 min », « 2e appel sans réponse »…). */
  pourquoi: string;
  groupe: string | null;
  typeTravaux: string | null;
  demande: string | null;
  ville: string | null;
  prochainPas: string | null;
  chronoAppel: ChronoAppel | null;
  messages: MessageFile[];
  /** null = aucun numéro : pas de bouton Appeler. */
  appel: LeadAppel | null;
}

export interface FileDuJour {
  vue: VueBilan;
  liste: ListeFile;
  cartes: CarteFile[];
}

export async function fileDuJour(opts: { userId: string; vue: VueBilan; liste: ListeFile }): Promise<FileDuJour> {
  const bilan = await getBilanFunnel({ userId: opts.userId, vue: opts.vue, montants: false, finance: false });
  const elements = extraireFile(bilan, opts.liste).slice(0, MAX_FILE);
  if (!elements.length) return { vue: opts.vue, liste: opts.liste, cartes: [] };
  const ids = elements.map((e) => e.leadId);
  const { db } = await prismaOrg();
  const [leads, textos, identite] = await Promise.all([
    db.lead.findMany({
      where: { id: { in: ids } },
      select: {
        id: true, title: true, phone: true, stage: true, rdvAt: true, city: true, address: true, description: true, details: true,
        optOut: true, archivedAt: true,
        categorieTravaux: { select: { libelle: true } },
        contacts: { orderBy: { ordre: "asc" }, select: { nom: true, email: true, isPrimary: true } },
        messages: { orderBy: { createdAt: "desc" }, take: 3, select: { direction: true, body: true, createdAt: true, channel: true, aiGenerated: true } },
      },
    }),
    // Dernier texto parti par lead : pas de nouveau texto proposé dans les 24 h (règle de la fenêtre « Résultat de l'appel »).
    db.leadMessage.findMany({
      where: { leadId: { in: ids }, direction: "OUTBOUND", channel: { not: "EMAIL" } },
      orderBy: { createdAt: "desc" },
      distinct: ["leadId"],
      select: { leadId: true, createdAt: true },
    }),
    getIdentite(),
  ]);
  const gardes = leads.filter(garderPourFile);
  const [appels, pas] = await Promise.all([
    appelsSansReponse(gardes.map((l) => l.id)),
    prochainsPas(gardes.map((l) => ({ id: l.id, stage: l.stage, rdvAt: l.rdvAt }))),
  ]);
  const parId = new Map(gardes.map((l) => [l.id, l]));
  const dernierTexto = new Map(textos.map((t) => [t.leadId, t.createdAt.toISOString()]));

  const cartes: CarteFile[] = [];
  for (const e of elements) {
    const l = parId.get(e.leadId);
    if (!l) continue;
    const det = lireDetails(l.details);
    const principal = l.contacts.find((c) => c.isPrimary) ?? l.contacts[0];
    const appel: LeadAppel | null = l.phone
      ? {
          id: l.id,
          nom: l.title,
          telephone: l.phone,
          etape: l.stage,
          appelsSansReponse: appels.get(l.id)?.n ?? 0,
          prenom: prenomDe(principal?.nom),
          typeTravaux: l.categorieTravaux?.libelle ?? null,
          signature: identite.signature,
          optOut: l.optOut,
          dernierTextoSortant: dernierTexto.get(l.id) ?? null,
          hasEmail: l.contacts.some((c) => !!c.email),
          defaultEndroit: [l.address, l.city].filter(Boolean).join(", "),
        }
      : null;
    cartes.push({
      id: l.id,
      titre: l.title,
      pourquoi: e.pourquoi,
      groupe: e.groupe ?? null,
      typeTravaux: l.categorieTravaux?.libelle ?? det?.typeTravaux ?? null,
      demande: resumeCompact(det, 200) ?? (texteLibre(l.description).slice(0, 200) || null),
      ville: l.city ?? null,
      prochainPas: pas.get(l.id)?.libelle ?? null,
      chronoAppel: e.chronoAppel ?? null,
      messages: [...l.messages].reverse().map((m) => ({
        sortant: m.direction === "OUTBOUND", ia: m.aiGenerated, canal: m.channel, texte: m.body.replace(/\s+/g, " ").slice(0, 200), le: m.createdAt.toISOString(),
      })),
      appel,
    });
  }
  return { vue: opts.vue, liste: opts.liste, cartes };
}
