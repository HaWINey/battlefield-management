/**
 * Frise des jalons d'un projet, de la signature au paiement, avec les dates RÉELLES quand elles existent :
 * signature → dépôt → matériel reçu → début → fin → facturé → payé. Un jalon sans objet (pas de dépôt à suivre, pas de
 * liste d'achat) n'est pas montré. `jalonsDepuis` est PUR (testé).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { jourQuebec, versJour, type Jour } from "./calendrier";
import { revenuProjet } from "./revenu";

export interface Jalon {
  cle: "signature" | "depot" | "materiel" | "debut" | "fin" | "facture" | "paye";
  libelle: string;
  /** fait ; en_cours = le prochain à franchir ; a_venir. */
  etat: "fait" | "en_cours" | "a_venir";
  /** Date réelle (fait) ou prévue (à venir). */
  date: Jour | null;
  detail: string | null;
}

export interface DonneesJalons {
  status: string;
  signature: Jour | null;
  depot: { recuLe: Jour | null } | null;
  /** Articles non annulés de la liste d'achat et combien sont reçus ; dernière réception. */
  materiel: { total: number; recus: number; dernierRecu: Jour | null } | null;
  dateDebut: Jour | null;
  dateFin: Jour | null;
  facture: number;
  vendu: number | null;
  paye: boolean;
  payeLe: Jour | null;
}

export function jalonsDepuis(d: DonneesJalons, aujourdhui: Jour): Jalon[] {
  const termine = d.status === "TERMINE";
  const brut: (Omit<Jalon, "etat"> & { fait: boolean })[] = [];
  if (d.signature) brut.push({ cle: "signature", libelle: "Signature", fait: true, date: d.signature, detail: null });
  if (d.depot) brut.push({ cle: "depot", libelle: "Dépôt", fait: !!d.depot.recuLe, date: d.depot.recuLe, detail: d.depot.recuLe ? "reçu" : "attendu" });
  if (d.materiel && d.materiel.total > 0) {
    const tout = d.materiel.recus >= d.materiel.total;
    brut.push({ cle: "materiel", libelle: "Matériel", fait: tout, date: tout ? d.materiel.dernierRecu : null, detail: tout ? "tout reçu" : `${d.materiel.recus} / ${d.materiel.total} reçus` });
  }
  const commence = termine || d.status === "EN_COURS" || (!!d.dateDebut && d.dateDebut <= aujourdhui && d.status !== "ANNULE");
  brut.push({ cle: "debut", libelle: "Début", fait: commence, date: d.dateDebut, detail: commence ? null : !d.dateDebut ? "à planifier" : "prévu" });
  brut.push({ cle: "fin", libelle: "Fin des travaux", fait: termine, date: d.dateFin, detail: termine ? null : d.dateFin && d.dateFin < aujourdhui && commence ? "prévue, dépassée" : d.dateFin ? "prévue" : null });
  // Un projet marqué payé est réglé, même sans facture dans le CRM (anciens chantiers) : le jalon « Facturé » ne reste pas en attente.
  const facture = d.paye || (d.facture > 0 && (d.vendu == null || d.facture >= d.vendu - 0.01));
  brut.push({ cle: "facture", libelle: "Facturé", fait: facture, date: null, detail: facture ? null : d.facture > 0 ? "en partie" : null });
  brut.push({ cle: "paye", libelle: "Payé", fait: d.paye, date: d.payeLe, detail: null });
  const prochain = brut.findIndex((j) => !j.fait);
  return brut.map(({ fait, ...j }, i) => ({ ...j, etat: fait ? "fait" : i === prochain ? "en_cours" : "a_venir" }));
}

export async function jalonsProjet(projectId: string, maintenant = new Date()): Promise<Jalon[]> {
  const { db } = await prismaOrg();
  const [p, ps, achats, rev, q] = await Promise.all([
    db.project.findUnique({ where: { id: projectId }, select: { status: true, dateDebut: true, dateFin: true, paye: true, payeAt: true } }),
    db.projectStart.findUnique({ where: { projectId }, select: { acompteMontant: true, acompteRecuLe: true, dateSignature: true } }),
    db.shoppingItem.findMany({ where: { projectId, statut: { not: "ANNULE" } }, select: { statut: true, recuLe: true } }),
    revenuProjet(projectId),
    db.quote.findFirst({ where: { projectId, status: "ACCEPTE" }, orderBy: { signedAt: "desc" }, select: { signedAt: true } }),
  ]);
  if (!p) return [];
  const recus = achats.filter((a) => a.statut === "RECU");
  const dernier = recus.map((a) => a.recuLe).filter((x): x is Date => !!x).sort((a, b) => b.getTime() - a.getTime())[0];
  return jalonsDepuis({
    status: p.status,
    signature: q?.signedAt ? jourQuebec(q.signedAt) : ps?.dateSignature ? versJour(ps.dateSignature) : null,
    depot: ps?.acompteMontant != null ? { recuLe: ps.acompteRecuLe ? jourQuebec(ps.acompteRecuLe) : null } : null,
    materiel: achats.length ? { total: achats.length, recus: recus.length, dernierRecu: dernier ? jourQuebec(dernier) : null } : null,
    dateDebut: p.dateDebut ? versJour(p.dateDebut) : null, dateFin: p.dateFin ? versJour(p.dateFin) : null,
    facture: rev?.facture ?? 0, vendu: rev?.vendu ?? null, paye: p.paye, payeLe: p.payeAt ? jourQuebec(p.payeAt) : null,
  }, jourQuebec(maintenant));
}
