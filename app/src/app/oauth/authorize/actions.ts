"use server";

import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { emettreCode, ROLES_OAUTH, urlRetour, validerDemande } from "@/lib/mcp/oauth";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";

/** Consentement du connecteur MCP : « Autoriser » émet un code à usage unique (5 min), « Refuser » renvoie access_denied. */
export async function repondre(formData: FormData) {
  const p: Record<string, string> = {};
  for (const k of ["client_id", "redirect_uri", "response_type", "state", "code_challenge", "code_challenge_method", "resource"]) {
    const v = formData.get(k);
    if (typeof v === "string" && v) p[k] = v;
  }
  const v = validerDemande(p);
  if (!v.ok) redirect("/dashboard");
  const user = await currentUser();
  if (!user || !(ROLES_OAUTH as readonly string[]).includes(user.role)) redirect("/dashboard");

  if (formData.get("decision") !== "autoriser") {
    redirect(urlRetour(v.d.redirectUri, { error: "access_denied", state: v.d.state }));
  }
  // Le connecteur n'opère QUE dans l'organisation active du compte au moment du consentement (rôle = son Membership).
  const orgId = await getOrgId();
  const code = await emettreCode(v.d, user.id, orgId);
  await (await prismaOrg()).db.auditLog
    .create({
      data: {
        organizationId: orgId,
        entityType: "USER",
        entityId: user.id,
        action: "UPDATE",
        userId: user.id,
        userName: user.name ?? user.email ?? "?",
        summary: `Accès au CRM de cette entreprise autorisé pour « ${v.d.nomClient} » (${new URL(v.d.redirectUri).host}, connecteur MCP, OAuth)`,
        changes: { redirectUri: v.d.redirectUri },
      },
    })
    .catch(() => undefined);
  redirect(urlRetour(v.d.redirectUri, { code, state: v.d.state }));
}
