import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { orgDeLigne } from "@/lib/organisation/ligne";
import { exportTelechargeable, verifierJetonExport } from "@/lib/organisation/export";
import { verifierSecondFacteur } from "@/lib/securite/deux-facteurs";
import { ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { servirFichier } from "@/lib/file-serve";

export const dynamic = "force-dynamic";

/**
 * Téléchargement de l'export d'une entreprise par SON PROPRIÉTAIRE (module 13 R17), y compris quand l'entreprise est
 * fermée (aucune session possible) : lien signé 7 jours lié à SON compte + courriel, mot de passe et code 2FA redemandés.
 * Limité à 5 essais / min par IP et par export. Erreur → retour à la page avec un code (rien d'autre n'est révélé).
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ error: "Envoi illisible." }, { status: 400 });
  }
  const champ = (k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string) : "");
  const jeton = champ("jeton").slice(0, 200);
  const retour = (erreur: string) =>
    new NextResponse(null, { status: 303, headers: { Location: `/export/${encodeURIComponent(params.id)}/${encodeURIComponent(jeton)}?erreur=${erreur}` } });

  const ip = ipPourLimite(req);
  const [a, b] = await Promise.all([limiteParFenetre(`export:ip:${ip}`, 5, 60_000), limiteParFenetre(`export:id:${params.id}`, 5, 60_000)]);
  if (!a.ok || !b.ok) return retour("essais");

  const j = verifierJetonExport(params.id, jeton);
  if (!j) return retour("lien");
  const org = await orgDeLigne("ExportOrganisation", "id", params.id);
  const e = org ? await exportTelechargeable(org, params.id) : null;
  if (!org || !e?.cle) return retour("lien");

  const user = await prisma.user.findUnique({ where: { id: j.userId }, select: { id: true, name: true, email: true, passwordHash: true, active: true } });
  const membre = user ? await prisma.membership.findUnique({ where: { userId_organizationId: { userId: user.id, organizationId: org } }, select: { role: true, actif: true } }) : null;
  const ok =
    !!user && user.active && !!membre?.actif && membre.role === "ADMIN" &&
    user.email.toLowerCase() === champ("courriel").trim().toLowerCase() &&
    (await bcrypt.compare(champ("motDePasse"), user.passwordHash));
  if (!ok) return retour("identifiants");
  const deux = await verifierSecondFacteur(user!.id, champ("code") || null);
  if (deux === "requis") return retour("code");
  if (deux === "invalide") return retour("code-invalide");

  await prismaPourOrg(prisma, org).auditLog
    .create({ data: { organizationId: org, entityType: "ORGANISATION", entityId: org, action: "UPDATE", userId: user!.id, userName: user!.name, summary: `Export complet téléchargé par ${user!.name}` } })
    .catch((err) => journal.error("[export] journal du téléchargement impossible", err));
  return avecOrganisation(org, () => servirFichier(e.cle!, { type: "application/zip", filename: `export-${e.createdAt.toISOString().slice(0, 10)}.zip`, download: true }));
}
