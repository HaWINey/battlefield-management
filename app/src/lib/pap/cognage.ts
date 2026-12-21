/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §5, T2.2, T2.7, T2.8, T2.10, T4.2) — enregistrement des cognages.
 *
 * - IDEMPOTENT par `idClient` (UUID du téléphone) : un renvoi de la file hors ligne ne crée jamais de doublon.
 * - Le cognage est un HISTORIQUE IMMUABLE ; la Porte porte l'état (dernier statut, tentatives, prochaine visite, blocage).
 * - Conflit (T4.2) : le cognage le plus RÉCENT (heure du téléphone corrigée de l'écart avec le serveur) donne l'état ;
 *   un cognage plus ancien arrivé en retard ne fait qu'entrer dans l'historique.
 * - Gardes (lib/pap/gardes.ts) : ville à vérifier / permis invalide = REFUSÉ ; hors des jours et heures = accepté
 *   mais marqué `horsPlage` (le téléphone l'a déjà affiché ; le rapport le montre).
 * - Position (lib/pap/position.ts) : plus de 75 m ou précision de plus de 100 m = `aDistance`.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";
import { journal } from "@/lib/journal";
import { controlerPosition, coordonneesValides } from "./position";
import { evaluerGarde, permisDuVendeur, reglementDe, REFUS_BLOQUANTS, momentQuebec } from "./gardes";
import { JOURS_REPOS_APRES_3_TENTATIVES, MAX_TENTATIVES, statutsDe, type TypeStatut } from "./statuts";
import { adressePlusProche } from "./referentiels/adresses";

const JOUR_MS = 86_400_000;
export const NOTE_MAX = 140;
/** Un cognage daté de plus de 14 jours (horloge folle, file oubliée) est refusé. */
export const AGE_MAX_JOURS = 14;

/** Ce que le téléphone envoie pour un cognage (POST /api/pap/cognages, lot). */
export interface EntreeCognage {
  /** UUID créé sur le téléphone (idempotence). */
  idClient: string;
  /** Porte existante… */
  porteId?: string | null;
  /** …ou adresse du RQA (la porte est créée au premier cognage)… */
  adresseRefId?: string | null;
  /** …ou porte ajoutée à la main (appui long, T2.4). */
  nouvellePorte?: { adresse: string; lat: number; lng: number; ville?: string | null; codeMunicipalite?: string | null; unite?: string | null } | null;
  /** Code du statut (StatutPorte.code), ex. « PAS_LA ». */
  statutCode: string;
  /** Heure du cognage selon le téléphone (ISO). */
  faitLe: string;
  /** Heure du téléphone au moment de l'ENVOI (ISO) : sert à corriger l'horloge du téléphone. */
  envoyeLe?: string | null;
  lat?: number | null;
  lng?: number | null;
  precisionM?: number | null;
  note?: string | null;
  /** « Revenir » : date de la revisite (ISO), obligatoire. */
  revenirLe?: string | null;
  quartId?: string | null;
}

export type ResultatCognage =
  | { ok: true; idClient: string; cognageId: string; porteId: string; deja: boolean; horsPlage: boolean; aDistance: boolean }
  | { ok: false; idClient: string; raison: string };

// ─── Fonctions pures ──────────────────────────────────────────────────────────

/**
 * Corrige l'heure du téléphone : écart = heure de réception − heure d'envoi du téléphone, appliqué à `faitLe`.
 * Jamais dans le futur (plafonné à la réception). Sans `envoyeLe` : `faitLe` tel quel (plafonné).
 */
export function corrigerHorloge(faitLe: Date, envoyeLe: Date | null, recuLe: Date): Date {
  const ecart = envoyeLe && Number.isFinite(envoyeLe.getTime()) ? recuLe.getTime() - envoyeLe.getTime() : 0;
  const t = faitLe.getTime() + ecart;
  return new Date(Math.min(t, recuLe.getTime()));
}

/** Plage horaire d'une visite (heure de Québec) : jour de semaine, soir de semaine (≥ 17 h) ou fin de semaine. */
export type Plage = "jour" | "soir" | "finSemaine";
export function plageDe(d: Date): Plage {
  const m = momentQuebec(d);
  if (m.jourSemaine === 0 || m.jourSemaine === 6) return "finSemaine";
  return m.minutes >= 17 * 60 ? "soir" : "jour";
}

function jourQuebecPlus(d: Date, jours: number): { annee: number; mois: number; jour: number; jourSemaine: number } {
  const q = partiesQuebec(d);
  const c = new Date(Date.UTC(q.annee, q.mois - 1, q.jour + jours));
  return { annee: c.getUTCFullYear(), mois: c.getUTCMonth() + 1, jour: c.getUTCDate(), jourSemaine: c.getUTCDay() };
}

/**
 * Revisite d'une porte « Pas là » à une AUTRE plage (plan §5 : soir ou samedi) :
 * jour de semaine → le soir (17 h) du prochain jour de semaine (le jour même si avant 15 h) ;
 * soir → samedi suivant, 10 h ; fin de semaine → lundi suivant, 17 h.
 */
export function prochaineAutrePlage(faitLe: Date): Date {
  const plage = plageDe(faitLe);
  if (plage === "jour") {
    const m = momentQuebec(faitLe);
    for (let n = m.minutes < 15 * 60 ? 0 : 1; n < 8; n++) {
      const j = jourQuebecPlus(faitLe, n);
      if (j.jourSemaine >= 1 && j.jourSemaine <= 5) return instantQuebec(j.annee, j.mois, j.jour, 17);
    }
  }
  if (plage === "soir") {
    for (let n = 1; n < 8; n++) {
      const j = jourQuebecPlus(faitLe, n);
      if (j.jourSemaine === 6) return instantQuebec(j.annee, j.mois, j.jour, 10);
    }
  }
  for (let n = 1; n < 8; n++) {
    const j = jourQuebecPlus(faitLe, n);
    if (j.jourSemaine === 1) return instantQuebec(j.annee, j.mois, j.jour, 17);
  }
  return new Date(faitLe.getTime() + JOUR_MS);
}

export interface EtatPorte {
  statutId: string | null;
  tentatives: number;
  derniereVisite: Date | null;
  prochaineVisite: Date | null;
  bloqueeJusqua: Date | null;
  bloqueeSansFin: boolean;
  dernierVendeurId: string | null;
  accrocheLaisse: boolean;
}

/**
 * Nouvel état de la porte après un cognage (pur). null = le cognage est plus ancien que la dernière visite connue :
 * il entre dans l'historique sans changer l'état (T4.2).
 */
export function nouvelEtatPorte(
  avant: EtatPorte,
  statut: { id: string; type: TypeStatut | string; blocageJours: number | null },
  c: { faitLe: Date; vendeurId: string; revenirLe?: Date | null },
): EtatPorte | null {
  if (avant.derniereVisite && c.faitLe.getTime() < avant.derniereVisite.getTime()) return null;
  const e: EtatPorte = { ...etatDe(avant), statutId: statut.id, derniereVisite: c.faitLe, dernierVendeurId: c.vendeurId };
  const t = statut.type;
  if (t === "TENTATIVE" || t === "ACCROCHE") {
    e.tentatives = avant.tentatives + 1;
    if (t === "ACCROCHE") e.accrocheLaisse = true;
    if (e.tentatives >= MAX_TENTATIVES) {
      // Après 3 « Pas là » : plus proposée pendant 60 jours.
      e.prochaineVisite = null;
      e.bloqueeJusqua = new Date(c.faitLe.getTime() + JOURS_REPOS_APRES_3_TENTATIVES * JOUR_MS);
    } else {
      e.prochaineVisite = prochaineAutrePlage(c.faitLe);
    }
  } else if (t === "RAPPEL") {
    e.prochaineVisite = c.revenirLe ?? null;
    e.tentatives = 0;
  } else {
    // Quelqu'un a répondu (ou la porte est réglée) : plus de revisite automatique.
    e.prochaineVisite = null;
    if (t !== "BLOCAGE" && t !== "AFFICHE") e.tentatives = 0;
  }
  if (statut.blocageJours === -1) {
    e.bloqueeSansFin = true;
    e.bloqueeJusqua = null;
    e.prochaineVisite = null;
  } else if (statut.blocageJours && statut.blocageJours > 0) {
    e.bloqueeJusqua = new Date(c.faitLe.getTime() + statut.blocageJours * JOUR_MS);
    e.prochaineVisite = null;
  }
  return e;
}

/** Seulement les champs d'état (jamais l'identifiant ni l'organisation dans un update). */
export function etatDe(p: EtatPorte): EtatPorte {
  return {
    statutId: p.statutId, tentatives: p.tentatives, derniereVisite: p.derniereVisite, prochaineVisite: p.prochaineVisite,
    bloqueeJusqua: p.bloqueeJusqua, bloqueeSansFin: p.bloqueeSansFin, dernierVendeurId: p.dernierVendeurId, accrocheLaisse: p.accrocheLaisse,
  };
}

/** Porte bloquée maintenant ? (Ne pas cogner, ou blocage temporaire non échu) */
export function porteBloquee(p: Pick<EtatPorte, "bloqueeJusqua" | "bloqueeSansFin">, maintenant: Date): boolean {
  return p.bloqueeSansFin || (!!p.bloqueeJusqua && p.bloqueeJusqua.getTime() > maintenant.getTime());
}

/** Validation d'une entrée reçue (pure) : message d'erreur, ou null. */
export function validerEntree(e: Partial<EntreeCognage>, recuLe: Date): string | null {
  if (typeof e.idClient !== "string" || !/^[0-9a-zA-Z-]{8,64}$/.test(e.idClient)) return "idClient invalide (UUID attendu).";
  if (typeof e.statutCode !== "string" || !e.statutCode) return "Statut manquant.";
  if (!e.porteId && !e.adresseRefId && !e.nouvellePorte) return "Porte manquante.";
  if (e.nouvellePorte && (!coordonneesValides(e.nouvellePorte.lat, e.nouvellePorte.lng) || !e.nouvellePorte.adresse?.trim())) return "Nouvelle porte invalide (adresse, lat, lng).";
  const f = new Date(e.faitLe ?? "");
  if (!Number.isFinite(f.getTime())) return "Heure du cognage invalide.";
  if (recuLe.getTime() - f.getTime() > AGE_MAX_JOURS * JOUR_MS) return `Cognage de plus de ${AGE_MAX_JOURS} jours : refusé.`;
  if (e.note && e.note.length > NOTE_MAX) return `Note de plus de ${NOTE_MAX} caractères.`;
  return null;
}

// ─── Base ─────────────────────────────────────────────────────────────────────

type Db = ReturnType<typeof prismaPourOrg>;

/** Porte de l'entrée : existante, créée depuis le RQA (au premier cognage) ou ajoutée à la main. */
async function porteDe(db: Db, orgId: string, e: EntreeCognage) {
  if (e.porteId) return db.porte.findFirst({ where: { id: e.porteId, organizationId: orgId } });
  if (e.adresseRefId) {
    const existante = await db.porte.findFirst({ where: { organizationId: orgId, adresseRefId: e.adresseRefId } });
    if (existante) return existante;
    const a = await prisma.adresseRef.findUnique({ where: { id: e.adresseRefId } });
    if (!a) return null;
    try {
      return await db.porte.create({
        data: {
          organizationId: orgId, adresseRefId: a.id, ville: a.ville, codeMunicipalite: a.codeMunicipalite,
          lat: a.lat, lng: a.lng, idBatiment: a.idBatiment, unite: a.unite,
        },
      });
    } catch (err) {
      // Deux cognages simultanés sur une porte neuve : l'autre l'a créée.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        return db.porte.findFirst({ where: { organizationId: orgId, adresseRefId: e.adresseRefId } });
      }
      throw err;
    }
  }
  const n = e.nouvellePorte!;
  let code = n.codeMunicipalite ?? null;
  let ville = n.ville ?? null;
  if (!code) {
    const proche = await adressePlusProche(n.lat, n.lng, 300).catch(() => null);
    code = proche?.codeMunicipalite ?? null;
    ville ??= proche?.ville ?? null;
  }
  return db.porte.create({
    data: { organizationId: orgId, adresseManuelle: n.adresse.trim().slice(0, 200), ville, codeMunicipalite: code, lat: n.lat, lng: n.lng, unite: n.unite ?? null, positionCorrigee: true },
  });
}

/**
 * Contrat D → E : enregistre UN cognage. Idempotent : un idClient déjà reçu renvoie { ok: true, deja: true } sans rien
 * changer. Le vendeur est l'utilisateur de la session (jamais un champ envoyé par le téléphone).
 */
export async function enregistrerCognage(orgId: string, vendeur: { id: string }, e: EntreeCognage, recuLe: Date = new Date()): Promise<ResultatCognage> {
  const idClient = String(e?.idClient ?? "");
  const invalide = validerEntree(e, recuLe);
  if (invalide) return { ok: false, idClient, raison: invalide };
  const db = prismaPourOrg(prisma, orgId);

  const deja = await db.cognage.findFirst({ where: { idClient }, select: { id: true, porteId: true, horsPlage: true, aDistance: true, vendeurId: true } });
  if (deja) {
    if (deja.vendeurId !== vendeur.id) return { ok: false, idClient, raison: "idClient déjà utilisé par un autre vendeur." };
    return { ok: true, idClient, cognageId: deja.id, porteId: deja.porteId, deja: true, horsPlage: deja.horsPlage, aDistance: deja.aDistance };
  }

  const statuts = await statutsDe(orgId);
  const statut = statuts.find((s) => s.code === e.statutCode);
  if (!statut || !statut.actif) return { ok: false, idClient, raison: `Statut inconnu ou désactivé : ${e.statutCode}.` };
  if (statut.automatique) return { ok: false, idClient, raison: `« ${statut.libelle} » est posé automatiquement par le CRM.` };
  const revenirLe = e.revenirLe ? new Date(e.revenirLe) : null;
  if (statut.type === "RAPPEL" && (!revenirLe || !Number.isFinite(revenirLe.getTime()))) return { ok: false, idClient, raison: "« Revenir » : la date de la revisite est obligatoire." };

  const faitLe = corrigerHorloge(new Date(e.faitLe), e.envoyeLe ? new Date(e.envoyeLe) : null, recuLe);
  const porte = await porteDe(db, orgId, e);
  if (!porte) return { ok: false, idClient, raison: "Porte introuvable." };

  const [reglement, permis] = await Promise.all([reglementDe(porte.codeMunicipalite), permisDuVendeur(orgId, vendeur.id)]);
  const garde = evaluerGarde(reglement, permis, faitLe);
  if (!garde.ok && REFUS_BLOQUANTS.includes(garde.code)) return { ok: false, idClient, raison: garde.raison };
  const horsPlage = !garde.ok;
  const pos = controlerPosition(porte, { lat: e.lat, lng: e.lng, precisionM: e.precisionM });

  // Quart : celui donné s'il est à ce vendeur, sinon son quart ouvert.
  const quart = e.quartId
    ? await db.quartPap.findFirst({ where: { id: e.quartId, vendeurId: vendeur.id }, select: { id: true } })
    : await db.quartPap.findFirst({ where: { vendeurId: vendeur.id, fin: null }, orderBy: { debut: "desc" }, select: { id: true } });

  try {
    const cognage = await db.$transaction(async (tx) => {
      const c = await tx.cognage.create({
        data: {
          organizationId: orgId, porteId: porte.id, vendeurId: vendeur.id, statutId: statut.id, faitLe, recuLe,
          lat: coordonneesValides(e.lat, e.lng) ? e.lat! : null, lng: coordonneesValides(e.lat, e.lng) ? e.lng! : null,
          precisionM: typeof e.precisionM === "number" ? e.precisionM : null,
          distanceM: pos.distanceM, aDistance: pos.aDistance, horsPlage,
          note: e.note?.trim() ? e.note.trim().slice(0, NOTE_MAX) : null,
          quartId: quart?.id ?? null, idClient,
        },
      });
      const etat = nouvelEtatPorte(etatDe(porte), statut, { faitLe, vendeurId: vendeur.id, revenirLe });
      if (etat) await tx.porte.updateMany({ where: { id: porte.id }, data: etat });
      return c;
    });
    return { ok: true, idClient, cognageId: cognage.id, porteId: porte.id, deja: false, horsPlage, aDistance: pos.aDistance };
  } catch (err) {
    // Renvoi simultané du même idClient : l'autre requête l'a enregistré → idempotent.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const autre = await db.cognage.findFirst({ where: { idClient }, select: { id: true, porteId: true, horsPlage: true, aDistance: true, vendeurId: true } });
      if (autre && autre.vendeurId === vendeur.id) return { ok: true, idClient, cognageId: autre.id, porteId: autre.porteId, deja: true, horsPlage: autre.horsPlage, aDistance: autre.aDistance };
      return { ok: false, idClient, raison: "idClient déjà utilisé." };
    }
    throw err;
  }
}

/** Lot (file hors ligne) : chaque cognage est indépendant ; une erreur inattendue refuse ce cognage seulement. */
export async function enregistrerCognages(orgId: string, vendeur: { id: string }, entrees: EntreeCognage[], recuLe: Date = new Date()): Promise<{ acceptes: string[]; refuses: { idClient: string; raison: string }[] }> {
  const acceptes: string[] = [];
  const refuses: { idClient: string; raison: string }[] = [];
  // Ordre chronologique : l'état final de chaque porte = le plus récent.
  const tries = [...entrees].sort((a, b) => String(a?.faitLe ?? "").localeCompare(String(b?.faitLe ?? "")));
  for (const e of tries) {
    try {
      const r = await enregistrerCognage(orgId, vendeur, e, recuLe);
      if (r.ok) acceptes.push(r.idClient);
      else refuses.push({ idClient: r.idClient, raison: r.raison });
    } catch (err) {
      journal.error(`[pap] cognage ${String(e?.idClient)} en échec`, err);
      refuses.push({ idClient: String(e?.idClient ?? ""), raison: "Erreur du serveur : réessayer plus tard." });
    }
  }
  return { acceptes, refuses };
}

/**
 * Pose un statut AUTOMATIQUE (Vendu, Déjà client) sur la porte d'un lead, sans cognage (le CRM, pas un vendeur).
 * Au mieux : aucune porte liée = rien.
 */
export async function poserStatutAutomatique(orgId: string, leadId: string, code: string): Promise<number> {
  const db = prismaPourOrg(prisma, orgId);
  const statut = (await statutsDe(orgId)).find((s) => s.code === code);
  if (!statut) return 0;
  const r = await db.porte.updateMany({ where: { leadId }, data: { statutId: statut.id, prochaineVisite: null } });
  return r.count;
}
