"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { CIBLE_PLATEFORME, supprimerBoite } from "@/lib/courriel/boite";
import { sendEmailPlateforme } from "@/lib/gmail";
import { journaliserPlateformeAuMieux } from "@/lib/console/journal";

/** Boîte courriel de la PLATEFORME (console, SUPER_ADMIN) : test et déconnexion. */
export const testerBoitePlateforme = action({ nom: "plateforme.courriel.tester", roles: "plateforme" }, () => async (user) => {
  if (!user.email) return { ok: false, error: "Votre compte n'a pas d'adresse courriel." };
  try {
    await sendEmailPlateforme({
      to: user.email,
      subject: "Test — boîte courriel de la plateforme Battlefield",
      text: "Ceci est un courriel de test envoyé par la boîte de la plateforme Battlefield (invitations, courriels système).",
      html: "<p>Ceci est un courriel de test envoyé par la boîte de la plateforme <strong>Battlefield</strong> (invitations, courriels système).</p>",
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  return { ok: true };
});

export const deconnecterBoitePlateforme = action({ nom: "plateforme.courriel.deconnecter", roles: "plateforme" }, () => async (user) => {
  await supprimerBoite(CIBLE_PLATEFORME);
  await journaliserPlateformeAuMieux({ admin: { id: user.id, name: user.name ?? "" }, orgCibleId: null, action: "MODIFICATION", ressource: "courriel-plateforme", ressourceId: CIBLE_PLATEFORME, details: "Boîte courriel de la plateforme déconnectée" });
  revalidatePath("/admin/courriel");
  return { ok: true };
});
