/**
 * Job INFOLETTRE_ENVOYER (mardi 9 h) : si le numéro est encore PRÊT (pas bloqué), une Campagne par
 * édition est créée et confiée au moteur des campagnes (envoi étalé, lib/actions/campagne.ts).
 *
 * Destinataires (décisions de l'admin, 2026-11-08) :
 *  - clients : tous les clients avec courriel (pas les leads);
 *  - référencement : SEULEMENT les partenaires qui ont signé l'entente ou se sont montrés intéressés;
 *  - sous-traitants : ceux au statut ACTIF.
 * Exclus partout : emailOptOut, infolettreOptOut. Une adresse ne reçoit qu'une édition.
 */
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { planifierEnvoiCampagne } from "@/lib/actions/campagne";
import { rendreEdition, sujetEdition, type ContenuInfolettre, type Edition } from "@/lib/infolettre/gabarit";
import { getIdentite } from "@/lib/organisation/parametres";
import { adressePostale, garantirPreparation } from "@/lib/infolettre/preparer";
import { controler } from "@/lib/infolettre/controles";

const COURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Dest {
  nom: string;
  email: string;
  clientId?: string;
  referrerId?: string;
  sousTraitantId?: string;
}

export async function destinataires(): Promise<Record<Edition, Dest[]>> {
  const clients = await (await prismaOrg()).db.client.findMany({ where: { email: { not: null }, emailOptOut: false, infolettreOptOut: false }, select: { id: true, name: true, email: true } });
  const partenaires = await (await prismaOrg()).db.referrer.findMany({
    where: {
      email: { not: null },
      emailOptOut: false,
      infolettreOptOut: false,
      statut: { not: "INACTIF" },
      OR: [{ ententes: { some: { statut: "SIGNEE" } } }, { statut: { in: ["INTERESSE", "ACTIF"] } }, { interesseAt: { not: null } }],
    },
    select: { id: true, nom: true, email: true },
  });
  const st = await (await prismaOrg()).db.sousTraitant.findMany({
    where: { statut: "ACTIF", email: { not: null }, emailOptOut: false, infolettreOptOut: false },
    select: { id: true, nom: true, contactNom: true, email: true },
  });

  const vus = new Set<string>();
  const garder = (d: Dest) => {
    const e = d.email.trim().toLowerCase();
    if (!COURRIEL.test(e) || vus.has(e)) return false;
    vus.add(e);
    d.email = e;
    return true;
  };
  return {
    clients: clients.map((c) => ({ nom: c.name, email: c.email!, clientId: c.id })).filter(garder),
    referencement: partenaires.map((p) => ({ nom: p.nom, email: p.email!, referrerId: p.id })).filter(garder),
    soustraitants: st.map((s) => ({ nom: s.contactNom || s.nom, email: s.email!, sousTraitantId: s.id })).filter(garder),
  };
}

const NOMS: Record<Edition, string> = { clients: "Clients", referencement: "Partenaires référencement", soustraitants: "Sous-traitants" };

export async function envoyerInfolettre(job: { payload: unknown }): Promise<string> {
  const { infolettreId } = job.payload as { infolettreId: string };
  await garantirPreparation().catch(() => undefined);
  const inf = await (await prismaOrg()).db.infolettre.findUnique({ where: { id: infolettreId } });
  if (!inf || inf.statut !== "PRETE") return "saute"; // bloquée entre-temps, ou déjà envoyée
  const { infolettreActive } = await import("@/lib/infolettre/etat");
  if (!(await infolettreActive())) {
    await (await prismaOrg()).db.infolettre.update({ where: { id: inf.id }, data: { statut: "BLOQUEE", raisonBlocage: "infolettre en pause", bloqueeAt: new Date() } });
    return "saute";
  }

  const c = inf.contenu as unknown as ContenuInfolettre;
  const adresse = adressePostale();
  const identite = await getIdentite();
  // Dernier filet avant l'envoi.
  const probleme = controler(c, { projets: [], recettes: [], sujetsConseil: [] }, { nomsInterdits: [] });
  if (probleme.length) {
    await (await prismaOrg()).db.infolettre.update({ where: { id: inf.id }, data: { statut: "BLOQUEE", problemes: probleme, raisonBlocage: "contrôle avant envoi", bloqueeAt: new Date() } });
    await texterAdminSeulement(`📰 Infolettre nº ${inf.numero} bloquée au moment de l'envoi : ${probleme.slice(0, 2).join(" ; ")}`);
    return "saute";
  }

  const listes = await destinataires();
  const ids: string[] = [];
  const bilan: string[] = [];
  for (const e of Object.keys(listes) as Edition[]) {
    const dests = listes[e];
    if (!dests.length) continue;
    const organizationId = await getOrgId();
    const campagne = await (await prismaOrg()).db.campagne.create({
      data: {
        organizationId,
        nom: `Infolettre nº ${inf.numero} · ${NOMS[e]}`,
        objectif: "Infolettre hebdomadaire : rester présent dans l'esprit des clients et partenaires",
        sujet: sujetEdition(c, e),
        corps: rendreEdition(identite, c, e, adresse),
        estHtml: true,
        statut: "EN_COURS",
        lanceeAt: new Date(),
        destinataires: { create: dests.map((d) => ({ organizationId, nom: d.nom, email: d.email, clientId: d.clientId, referrerId: d.referrerId, sousTraitantId: d.sousTraitantId })) },
      },
    });
    await planifierEnvoiCampagne(campagne.id, "ENVOI", new Date());
    ids.push(campagne.id);
    bilan.push(`${dests.length} ${NOMS[e].toLowerCase()}`);
  }
  await (await prismaOrg()).db.infolettre.update({ where: { id: inf.id }, data: { statut: "ENVOYEE", envoyeeAt: new Date(), campagneIds: ids } });
  journal.info(`[infolettre] nº ${inf.numero} envoyée : ${bilan.join(", ")}`);
  return "envoyee";
}
