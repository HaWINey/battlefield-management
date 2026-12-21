"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { abonnerLeadAdsConsole, approuverLiaison, refuserLiaison, retirerLiaison, verifierLiaisonConsole } from "@/lib/integrations/liaisons-pub-flux";

/**
 * Console de la plateforme → Liaisons pub (lots I4 / I3) : roles "plateforme" (SUPER_ADMIN, 2FA). Chaque décision est
 * journalisée (journal immuable de la plateforme + journal de l'entreprise) par lib/integrations/liaisons-pub-flux.ts.
 */
const PAGE = "/admin/liaisons-pub";
const texte = (fd: FormData, k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string) : "");
const admin = (u: { id: string; name?: string | null; email?: string | null }) => ({ id: u.id, name: u.name, email: u.email });

export const approuverLiaisonConsole = action({ nom: "console.liaison-pub.approuver", roles: "plateforme" }, () => async (user, id: string, fd: FormData) => {
  const r = await approuverLiaison(id, admin(user), { confirmerDejaLie: texte(fd, "confirmerDejaLie") === "oui" });
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});

export const refuserLiaisonConsole = action({ nom: "console.liaison-pub.refuser", roles: "plateforme" }, () => async (user, id: string, fd: FormData) => {
  const r = await refuserLiaison(id, admin(user), texte(fd, "motif"));
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});

export const retirerLiaisonConsole = action({ nom: "console.liaison-pub.retirer", roles: "plateforme" }, () => async (user, id: string) => {
  const r = await retirerLiaison(id, { admin: admin(user) });
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});

export const verifierLiaisonConsoleAction = action({ nom: "console.liaison-pub.verifier", roles: "plateforme" }, () => async (user, id: string) => {
  const r = await verifierLiaisonConsole(id, admin(user));
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});

export const abonnerLeadAdsConsoleAction = action({ nom: "console.liaison-pub.abonner-lead-ads", roles: "plateforme" }, () => async (user, id: string) => {
  const r = await abonnerLeadAdsConsole(id, admin(user));
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});
