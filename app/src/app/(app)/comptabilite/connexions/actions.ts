"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { exigerResponsableFinances } from "@/lib/finances-privees/verrou";
import { etatService, verifierSessions } from "@/lib/compta-chrome/client";

/** Plan 20 : services du poste local, l'administrateur désigné seulement (vérifié ici, en plus du rôle et de la fonction). */
export const etatConnexions = action({ nom: "compta_chrome.etat", roles: ["SUPERADMIN"] }, () => async () => {
  await exigerResponsableFinances();
  const r = await etatService();
  return { ...r, ok: r.ok !== false };
});

export const verifierConnexions = action({ nom: "compta_chrome.verifier", roles: ["SUPERADMIN"] }, () => async () => {
  await exigerResponsableFinances();
  const r = await verifierSessions();
  revalidatePath("/comptabilite/connexions");
  if ("error" in r && r.error) return { ok: false, error: r.error };
  return { ok: true };
});
