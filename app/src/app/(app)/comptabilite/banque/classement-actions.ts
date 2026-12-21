"use server";

/**
 * Plan 20 phase 3 — classement en masse des transactions bancaires (lib/banque/classement.ts) :
 * reçus saisis sur le mauvais compte de paiement corrigés, règles de marchand sûres appliquées, et décisions de l'admin
 * par groupe de marchand. Chez Exemple : l'administrateur désigné seulement (peutVoirBanqueDe).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { peutVoirBanqueDe, MESSAGE_FINANCES_PRIVEES } from "@/lib/finances-privees/verrou";
import { chargerContexte, classerAutomatiquement, classerGroupe, groupesAClasser, type DecisionGroupe } from "@/lib/banque/classement";
import type { SessionUser } from "@/lib/session";

async function contexte(user: SessionUser) {
  if (!peutVoirBanqueDe(user)) return { refus: MESSAGE_FINANCES_PRIVEES } as const;
  const organizationId = await getOrgId();
  return { db: prismaPourOrg(prisma, organizationId), organizationId } as const;
}

const rafraichir = () => {
  revalidatePath("/comptabilite/banque");
  revalidatePath("/comptabilite/banque/classer");
  revalidatePath("/comptabilite/depenses");
};

/** Groupes de marchands encore à classer (lecture). */
export const groupesBanqueAClasser = action({ nom: "comptabilite.groupesBanqueAClasser", roles: "finance" }, () => async (user) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false as const, error: c.refus };
  return { ok: true as const, groupes: await groupesAClasser(c.db) };
});

/** Classement automatique : reçus sur le mauvais compte corrigés + règles sûres (dépenses créées, personnel ignoré). */
export const classerBanqueAuto = action({ nom: "comptabilite.classerBanqueAuto", roles: "finance" }, () => async (user, appliquer: boolean = true) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const ctx = await chargerContexte(c.db, c.organizationId, user.id);
  const { parGroupe: _g, ...bilan } = await classerAutomatiquement(c.db, ctx, Boolean(appliquer));
  if (appliquer) rafraichir();
  return { ok: true, ...bilan };
});

/**
 * Décision de l'admin pour un groupe entier : PERSONNEL (ignorées, aucune écriture) ou DEPENSE (une dépense par sortie,
 * compte de charge choisi, taxes QC incluses ou aucune). Clé spéciale « __inconnus__ » = tous les marchands inconnus du compte.
 */
export const classerGroupeBanque = action({ nom: "comptabilite.classerGroupeBanque", roles: "finance" }, () => async (user, bankAccountId: string, cle: string, decision: DecisionGroupe) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  if (!bankAccountId || !cle) return { ok: false, error: "Compte bancaire et groupe requis." };
  if (decision?.type !== "PERSONNEL" && decision?.type !== "DEPENSE") return { ok: false, error: "Décision inconnue (PERSONNEL ou DEPENSE)." };
  let d: DecisionGroupe = { type: "PERSONNEL" };
  if (decision.type === "DEPENSE") {
    const compte = await c.db.account.findFirst({ where: { id: String(decision.compteId), type: "CHARGES", actif: true }, select: { id: true } });
    if (!compte) return { ok: false, error: "Compte de charge introuvable." };
    d = { type: "DEPENSE", compteId: compte.id, taxe: decision.taxe === "QC" ? "QC" : "AUCUNE" };
  }
  const ctx = await chargerContexte(c.db, c.organizationId, user.id);
  const r = await classerGroupe(c.db, ctx, String(bankAccountId), String(cle), d);
  rafraichir();
  return { ok: true, ...r };
});
