"use server";

import { action, type ResultatAction } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { chargerFiche } from "@/lib/fiches/donnees";
import { fichesAvecPresents, presentsFiche } from "@/lib/fiches/direct/bus";
import { phrasePresence, type PresencePublique } from "@/lib/fiches/direct/salle";
import { interpreter, libelleCommande, type CommandeVoix } from "@/lib/fiches/voix/commandes";
import type { UniteDictee } from "@/lib/fiches/voix/nombres";
import type { FicheSaisie } from "@/lib/fiches/types";

/**
 * Relevé sur le terrain (lot I : voix, relevé à deux en direct, hors ligne). Lectures seulement : le direct ne
 * garde rien en base (bus en mémoire, lib/fiches/direct/bus.ts) et la voix ne fait qu'interpréter.
 */
const ROLES = ["ADMIN", "OFFICE"] as const;
const ID = /^[a-z0-9]{10,40}$/i;
const UNITES: readonly UniteDictee[] = ["po", "pi", "mm", "cm", "m"];

type Present = Omit<PresencePublique, "appareil"> & { phrase: string };
const publics = (l: PresencePublique[]): Present[] => l.map(({ appareil: _a, ...p }) => { void _a; return { ...p, phrase: phrasePresence(p) }; });

/** Qui est sur ce relevé en ce moment (« Jean mesure le mur 3 », « L'admin regarde depuis le bureau »). */
export const presentsReleve = action({ nom: "fiches.direct.presents", roles: [...ROLES] }, () => async (
  _user,
  ficheId: string,
): Promise<ResultatAction & { presents?: Present[] }> => {
  await exigerFonctionActive("fiches");
  if (typeof ficheId !== "string" || !ID.test(ficheId)) return { ok: false, error: "Fiche introuvable." };
  const { db, orgId } = await prismaOrg();
  if (!(await db.fichePiece.findUnique({ where: { id: ficheId }, select: { id: true } }))) return { ok: false, error: "Fiche introuvable." };
  return { ok: true, presents: publics(presentsFiche(orgId, ficheId)) };
});

/** Relevés ouverts en ce moment dans l'entreprise, avec qui est dessus. */
export const relevesEnCours = action({ nom: "fiches.direct.enCours", roles: [...ROLES] }, () => async (): Promise<ResultatAction & {
  releves?: { ficheId: string; nom: string; lien: string; presents: Present[] }[];
}> => {
  await exigerFonctionActive("fiches");
  const { db, orgId } = await prismaOrg();
  const l = fichesAvecPresents(orgId);
  if (!l.length) return { ok: true, releves: [] };
  // Relu par prismaOrg : seules les fiches de l'organisation sortent, avec leur nom.
  const fiches = await db.fichePiece.findMany({ where: { id: { in: l.map((x) => x.ficheId) } }, select: { id: true, nom: true } });
  const nom = new Map(fiches.map((f) => [f.id, f.nom]));
  return {
    ok: true,
    releves: l.filter((x) => nom.has(x.ficheId)).map((x) => ({ ficheId: x.ficheId, nom: nom.get(x.ficheId)!, lien: `/fiches/${x.ficheId}/croquis`, presents: publics(x.presents) })),
  };
});

/**
 * Saisie ENREGISTRÉE d'une fiche, pour un appareil du direct qui a manqué des opérations (« trou ») : il la relit
 * puis repart du numéro actuel du flux.
 */
export const relireSaisieDirect = action({ nom: "fiches.direct.relire", roles: [...ROLES] }, () => async (
  _user,
  ficheId: string,
): Promise<ResultatAction & { saisie?: FicheSaisie; enregistreLe?: string | null }> => {
  await exigerFonctionActive("fiches");
  if (typeof ficheId !== "string" || !ID.test(ficheId)) return { ok: false, error: "Fiche introuvable." };
  const f = await chargerFiche(ficheId);
  if (!f) return { ok: false, error: "Fiche introuvable." };
  return { ok: true, saisie: f.saisie, enregistreLe: f.mesureLe?.toISOString() ?? null };
});

/** Ce que le relevé comprendrait d'une phrase dite (même lecteur que le bouton « Appuyer pour parler »). N'écrit rien. */
export const interpreterVoix = action({ nom: "fiches.voix.interpreter", roles: [...ROLES] }, () => async (
  _user,
  texte: string,
  uniteNue: string = "po",
): Promise<ResultatAction & { commande?: CommandeVoix; libelle?: string }> => {
  await exigerFonctionActive("fiches");
  if (typeof texte !== "string" || texte.length > 500) return { ok: false, error: "Texte invalide (500 caractères au plus)." };
  const u = UNITES.includes(uniteNue as UniteDictee) ? (uniteNue as UniteDictee) : "po";
  const commande = interpreter(texte, { uniteNue: u });
  return { ok: true, commande, libelle: libelleCommande(commande) };
});
