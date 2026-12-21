"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { attribuerCanal, basculerCanal, retirerCanal } from "@/lib/organisation/canaux-console";

/**
 * Console de la plateforme → Canaux entrants (audit 2e organisation, lot 11) : roles "plateforme" (SUPER_ADMIN, 2FA).
 * Attribuer un numéro, un site, un compte ChatbotX, une page ou une boîte à UNE compagnie ; chaque décision est
 * journalisée (journal immuable de la plateforme) par lib/organisation/canaux-console.ts.
 */
const PAGE = "/admin/canaux-entrants";
const texte = (fd: FormData, k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string) : "");
const admin = (u: { id: string; name?: string | null; email?: string | null }) => ({ id: u.id, name: u.name, email: u.email });

export const attribuerCanalConsole = action({ nom: "console.canal-entrant.attribuer", roles: "plateforme" }, () => async (user, fd: FormData) => {
  const r = await attribuerCanal(texte(fd, "organizationId"), texte(fd, "type"), texte(fd, "valeur"), admin(user));
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});

export const basculerCanalConsole = action({ nom: "console.canal-entrant.basculer", roles: "plateforme" }, () => async (user, id: string, actif: boolean) => {
  const r = await basculerCanal(id, actif, admin(user));
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});

export const retirerCanalConsole = action({ nom: "console.canal-entrant.retirer", roles: "plateforme" }, () => async (user, id: string) => {
  const r = await retirerCanal(id, admin(user));
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});
