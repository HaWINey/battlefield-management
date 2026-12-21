"use server";

import { action } from "@/server/action";
import QRCode from "qrcode";
import { commencerInscription2fa, confirmerInscription2fa, regenererCodesSecours } from "@/lib/securite/deux-facteurs";
import { getIdentite } from "@/lib/organisation/parametres";
import { recordAudit } from "@/lib/audit";
import { journaliserPlateformeAuMieux } from "@/lib/console/journal";
import type { SessionUser } from "@/lib/session";

/** Compte de la plateforme (aucune organisation) : journal de la plateforme ; sinon journal de l'entreprise. */
async function tracer(user: SessionUser, summary: string): Promise<void> {
  if (user.plateforme) return journaliserPlateformeAuMieux({ admin: user, ressource: "compte", ressourceId: user.id, action: "MODIFICATION", details: summary });
  await recordAudit({ entityType: "USER", entityId: user.id, action: "UPDATE", user, summary });
}

export const commencer2fa = action({ nom: "securite.commencer2fa", roles: "connecte" }, () => async (user) => {
  const { secret, uri } = await commencerInscription2fa(user.id, user.email ?? user.id, user.plateforme ? "Battlefield" : (await getIdentite()).nom);
  const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, width: 192 });
  return { ok: true, secret, qrSvg };
});

export const confirmer2fa = action({ nom: "securite.confirmer2fa", roles: "connecte" }, () => async (user, code: string) => {
  const r = await confirmerInscription2fa(user.id, String(code));
  if (r.ok) await tracer(user, "2FA activée");
  return r;
});

export const regenererCodes = action({ nom: "securite.regenererCodes", roles: "connecte" }, () => async (user, code: string) => {
  const r = await regenererCodesSecours(user.id, String(code));
  if (r.ok) await tracer(user, "Codes de secours 2FA régénérés");
  return r;
});
