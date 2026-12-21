/**
 * Demande au fabricant d'armoires (plan 26 §5-§6) — préparation SANS ENVOI : traduction de la version figée, plan et
 * élévations (PDF), page de présentation remplie (xlsx), pièces enregistrées au dossier « Fabricants d'armoires »
 * (jamais visibles du client), DemandeFabricant en BROUILLON (avertissements bloquants) ou PRETE.
 *
 * Aucun nom de client dans les documents : la référence est « OPERATRICE-<configurateur>-<pièce> » ; l'adresse de livraison
 * est celle de Exemple (défaut) ou du chantier selon le réglage du fabricant.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { stockage, nouvelleCle } from "@/lib/storage";
import { lienCrm } from "@/lib/notify-admin";
import { journal } from "@/lib/journal";
import { ErreurFabricant, fabricantParCle, sourceFigee, traduireConfigurateur } from "./serveur";
import { croquisParLigne, elevationsFabricant, planFabricantSvg } from "./plans-svg";
import { remplirPresentationMilmonde, type DossierXlsx, type LivraisonFabricant } from "./milmonde/xlsx";
import type { Avertissement } from "./types";

export type TypeDemande = "SOUMISSION" | "COMMANDE" | "EXTRA" | "SERVICE";

export interface OptionsPreparation {
  type?: TypeDemande;
  version?: number | null;
  /** Remplace l'adresse de livraison (sinon : réglage du fabricant, Exemple ou chantier). */
  livraison?: LivraisonFabricant | null;
  dateRequise?: string | null;
  /** Électros donnés par leurs codes (Milmonde l'accepte) : lève l'avertissement « fiches à joindre ». */
  codesElectrosSeulement?: boolean;
  notes?: string | null;
  poMilmonde?: string | null;
}

const slug = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20);

/** « 100, rue Principale » + « Québec, QC G1A 1A1 » → champs de livraison. */
export function livraisonDepuisAdresse(rue: string | null, villeLigne: string | null, telephone: string | null): LivraisonFabricant {
  const r = /^\s*(\d+[A-Za-z]?)[,\s]+(.+)$/.exec(rue ?? "");
  const v = /^(.*?),\s*([A-Z]{2})\s+([A-Z]\d[A-Z]\s?\d[A-Z]\d)\s*$/i.exec(villeLigne ?? "");
  return {
    noCivique: r?.[1], rue: r?.[2] ?? rue ?? undefined,
    ville: v?.[1] ?? villeLigne ?? undefined, province: v?.[2]?.toUpperCase() ?? "QC", pays: "Canada", codePostal: v?.[3]?.toUpperCase(),
    telephone: telephone ?? undefined,
  };
}

async function dossierFabricants(): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const nom = "Fabricants d'armoires";
  const f = await db.folder.findFirst({ where: { nom, parentId: null } });
  if (f) return f.id;
  return (await db.folder.create({ data: { organizationId: orgId, nom, parentId: null } })).id;
}

async function enregistrer(octets: Buffer, nom: string, type: string, liens: { leadId: string | null; clientId: string | null; projectId: string | null }) {
  const { db, orgId } = await prismaOrg();
  const ext = nom.split(".").pop() ?? "bin";
  const cle = await nouvelleCle(`${randomUUID()}.${ext}`);
  await stockage().put(cle, octets, type);
  const d = await db.document.create({
    data: { organizationId: orgId, nom, cheminFichier: cle, type, taille: octets.length, categorie: "AUTRE", folderId: await dossierFabricants(), leadId: liens.leadId, clientId: liens.clientId, projectId: liens.projectId, visibleClient: false },
  });
  return { id: d.id, nom, lien: lienCrm(`/api/files/${d.id}`) };
}

const png = async (svg: string) => {
  const buf = await sharp(Buffer.from(svg)).flatten({ background: "#ffffff" }).png({ compressionLevel: 9 }).toBuffer();
  const m = await sharp(buf).metadata();
  return { png: buf, largeur: m.width ?? 1600, hauteur: m.height ?? 900 };
};

/** Prépare (ou refait) la demande au fabricant d'un configurateur. Rien n'est envoyé. */
export async function preparerDemandeFabricant(configurateurId: string, cle: string, o: OptionsPreparation = {}) {
  const fab = await fabricantParCle(cle);
  if (!fab) throw new ErreurFabricant(`${cle} n'est pas installé : fournisseurs.fabricantInstaller d'abord.`);
  const { db, orgId } = await prismaOrg();
  const c = await db.configurateur.findUnique({ where: { id: configurateurId }, select: { id: true, titre: true, leadId: true, clientId: true, projectId: true, estimateId: true } });
  if (!c) throw new ErreurFabricant("Configurateur introuvable.");
  const t = await traduireConfigurateur(configurateurId, cle, o.version ?? null);
  const src = await sourceFigee(configurateurId, t.version);

  const piece = src.scene.pieces.find((p) => !p.contexte)?.nom ?? "Piece";
  const reference = `OPERATRICE-${configurateurId.slice(-6).toUpperCase()}-${slug(piece)}`;
  const avert: Avertissement[] = [...t.avertissements];
  if (o.codesElectrosSeulement) {
    const i = avert.findIndex((a) => a.message.startsWith("Fiches techniques des électros"));
    if (i >= 0) avert[i] = { niveau: "info", message: `${avert[i].message.replace("à joindre (ou leurs codes)", "données par leurs codes")}` };
  }

  // livraison : Exemple (défaut) ou le chantier (adresse du lead, sinon du client)
  const ident = await getIdentite();
  let livraison: LivraisonFabricant;
  let secteur: string | null = null;
  const lead = c.leadId ? await db.lead.findUnique({ where: { id: c.leadId }, select: { address: true, city: true, postalCode: true } }) : null;
  secteur = lead?.city ?? null;
  if (o.livraison) livraison = o.livraison;
  else if (fab.livraisonDefaut === "CHANTIER") {
    const r = /^\s*(\d+[A-Za-z]?)[,\s]+(.+)$/.exec(lead?.address ?? "");
    livraison = { noCivique: r?.[1], rue: r?.[2] ?? lead?.address ?? undefined, ville: lead?.city ?? undefined, province: "QC", pays: "Canada", codePostal: lead?.postalCode ?? undefined, telephone: ident.telephoneSoumissions ?? ident.telephone ?? undefined };
  } else livraison = livraisonDepuisAdresse(ident.adresseRue, ident.adresseVille, ident.telephoneSoumissions ?? ident.telephone);
  if (!livraison.rue || !livraison.ville || !livraison.codePostal) avert.push({ niveau: "bloquant", message: "Adresse de livraison incomplète (obligatoire chez Milmonde) : rue, ville et code postal." });
  avert.push({ niveau: "attention", message: `Livraison ${o.livraison ? "donnée" : fab.livraisonDefaut === "CHANTIER" ? "au chantier" : "à l'adresse de l'entreprise"} : à confirmer (réglage provisoire, question 1 du plan).` });

  // plans et élévations
  const elevs = elevationsFabricant(src.scene, src.choix, t.lignes, t.accessoires);
  const croquis = croquisParLigne(elevs);
  const titre = `${reference}${secteur ? ` — ${piece}, secteur ${secteur}` : ` — ${piece}`}`;
  const pages = [
    { titre: "Vue en plan", ...(await png(planFabricantSvg(src.scene, src.choix, t.lignes, { titre: reference }))) },
    ...(await Promise.all(elevs.map(async (e) => ({ titre: `${e.id} — ${e.titre}`, ...(await png(e.svg)) })))),
  ];
  const { pdfPlansFabricant } = await import("@/lib/pdf/fabricant-plans-pdf");
  const pdf = await pdfPlansFabricant(reference, `${piece}${secteur ? `, secteur ${secteur}` : ""} · version ${t.version}${t.source === "signee" ? " signée" : ""}`, pages);

  // page de présentation
  const gabarit = await readFile(path.join(process.cwd(), fab.gabaritPresentation));
  const electrosJoints = false; // fiches PDF des électros : phase 4 (documents du dossier)
  const dossier: DossierXlsx = {
    type: o.type ?? "SOUMISSION",
    poMilmonde: o.poMilmonde ?? undefined,
    distributeur: `${ident.nom} (${ident.raisonSociale})`,
    reference,
    contact: ident.representant ?? ident.nom,
    dateRequise: o.dateRequise ?? undefined,
    livraison,
    entete: { ...t.entete, notes: o.notes ?? t.entete.notes },
    lignes: t.lignes.map((l) => ({ ...l, croquis: croquis.get(l.ligne) })),
    accessoires: t.accessoires,
    verification: {
      presentation: true, plans: true, descriptions: true, options: t.lignes.some((l) => l.options.length > 0),
      moulures: t.accessoires.some((a) => /^(TM|BB|LV)-/.test(a.code)), fillers: t.accessoires.some((a) => a.code === "F" || a.code.startsWith("CF")),
      electros: electrosJoints || !!o.codesElectrosSeulement, autre: false,
    },
  };
  const xlsx = await remplirPresentationMilmonde(gabarit, dossier);

  const liens = { leadId: c.leadId, clientId: c.clientId, projectId: c.projectId };
  const docs = [
    await enregistrer(xlsx, `${reference} - page de presentation ${fab.nom}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", liens),
    await enregistrer(pdf, `${reference} - plans et elevations.pdf`, "application/pdf", liens),
  ];

  const bloquants = avert.filter((a) => a.niveau === "bloquant").length;
  const statut = bloquants ? "BROUILLON" : "PRETE";
  const existante = await db.demandeFabricant.findFirst({ where: { fabricantId: fab.id, configurateurId, statut: { in: ["BROUILLON", "PRETE"] } }, orderBy: { createdAt: "desc" } });
  const data = {
    configurateurVersion: t.version, type: dossier.type, reference, estimateId: c.estimateId,
    entete: { ...dossier.entete, livraison, dateRequise: o.dateRequise ?? null, poMilmonde: o.poMilmonde ?? null } as unknown as Prisma.InputJsonValue,
    lignes: dossier.lignes as unknown as Prisma.InputJsonValue,
    accessoires: t.accessoires as unknown as Prisma.InputJsonValue,
    avertissements: avert as unknown as Prisma.InputJsonValue,
    pieces: { xlsx: docs[0].id, plans: docs[1].id, electros: [] } as Prisma.InputJsonValue,
    statut,
  };
  const d = existante
    ? await db.demandeFabricant.update({ where: { id: existante.id }, data })
    : await db.demandeFabricant.create({ data: { organizationId: orgId, fabricantId: fab.id, configurateurId, ...data } });
  journal.info(`[fabricants] demande ${d.id} (${reference}) préparée : ${t.lignes.length} modules, ${t.accessoires.length} accessoires, ${bloquants} bloquant(s)`);
  return {
    demandeId: d.id, reference, statut, version: t.version, source: t.source,
    lignes: t.lignes.map((l) => ({ ligne: l.ligne, qte: l.qte, code: l.codeComplet, pentures: l.pentures, cotesFinis: l.cotesFinis, interieurFini: l.interieurFini, description: l.description, croquis: croquis.get(l.ligne) ?? null })),
    accessoires: t.accessoires.map((a) => ({ ligne: a.ligne, qte: a.qte, code: a.code, description: a.description })),
    entete: dossier.entete, livraison, avertissements: avert, documents: docs, elevations: elevs.map((e) => ({ id: e.id, titre: e.titre, lignes: e.lignes })),
    pages,
  };
}

/** Lecture d'une demande au fabricant (sans les images). */
export async function lireDemandeFabricant(id: string) {
  const { db } = await prismaOrg();
  const d = await db.demandeFabricant.findUnique({ where: { id }, include: { fabricant: { select: { cle: true, nom: true, courrielSoumission: true } } } });
  if (!d) throw new ErreurFabricant("Demande au fabricant introuvable.");
  const pieces = (d.pieces ?? {}) as { xlsx?: string; plans?: string };
  return { ...d, documents: [pieces.xlsx, pieces.plans].filter(Boolean).map((x) => ({ id: x, lien: lienCrm(`/api/files/${x}`) })) };
}
