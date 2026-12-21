"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { journal } from "@/lib/journal";
import { sendEmail } from "@/lib/gmail";
import { getOrgId } from "@/lib/organisation/contexte";
import { getIdentite } from "@/lib/organisation/parametres";
import { estOperatrice, supprimerBoite } from "@/lib/courriel/boite";
import { recordAudit } from "@/lib/audit";

/** Onglet Courriel des Réglages (fenêtre ou pleine page) ; /admin/gmail y redirige. */
const PAGE = "/reglages/courriel";

/** Déconnecte la boîte de l'organisation ACTIVE (jamais celle d'une autre). */
export const deconnecterBoite = action({ nom: "admin.gmail.deconnecter", roles: ["ADMIN"] }, () => async (user) => {
  const orgId = await getOrgId();
  await supprimerBoite(orgId);
  await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user, summary: "Boîte courriel (Gmail) déconnectée" });
  revalidatePath(PAGE);
  return { ok: true };
});

/** Courriel de test depuis la boîte de l'organisation active. Opératrice : à l'admin, comme avant ; autre : à l'utilisateur. */
export const testerBoite = action({ nom: "admin.gmail.tester", roles: ["ADMIN"] }, () => async (user) => {
  const orgId = await getOrgId();
  const to = estOperatrice(orgId) ? process.env.NOTIFY_ADMIN_EMAIL || user.email : user.email;
  if (!to) return { ok: false, error: "Votre compte n'a pas d'adresse courriel." };
  try {
    const { nom, courriel } = await getIdentite(orgId);
    await sendEmail({
      to,
      subject: `Test Gmail — ${nom} CRM`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #e11d48;">${nom}</h2>
          <p>Ceci est un courriel de test envoyé depuis le CRM ${nom}.</p>
          <p>L'intégration Gmail fonctionne correctement.</p>
          <hr />
          <p style="color: #6b7280; font-size: 12px;">${[nom, courriel].filter(Boolean).join(" · ")}</p>
        </div>
      `,
      text: `Test Gmail — ${nom} CRM\n\nCeci est un courriel de test envoyé depuis le CRM ${nom}.\nL'intégration Gmail fonctionne correctement.`,
      envoi: { categorie: "INTERNE", source: "test de la boîte Gmail" },
    });
  } catch (e) {
    journal.error("[Gmail] Erreur test email:", e);
    revalidatePath(PAGE);
    return { ok: false, error: (e as Error).message };
  }
  revalidatePath(PAGE);
  return { ok: true };
});
