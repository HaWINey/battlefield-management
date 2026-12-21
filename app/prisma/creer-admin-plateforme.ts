// Compte de la PLATEFORME (décision de l'admin, 2026-11-16) : crée le compte (mot de passe inutilisable), son appartenance
// ADMIN dans l'organisation opératrice (la connexion exige un Membership actif), et envoie un lien d'activation 72 h
// (même page que l'invitation d'un propriétaire). Le rôle SUPER_ADMIN est transféré APRÈS l'activation de la 2FA
// (migrations-manuelles/2026-11-17-platform-role-transfert.sql).
// usage : crm-script.sh creer-admin-plateforme.ts <courriel> "<nom>"
import { prisma } from "../src/lib/prisma";
import { prismaPourOrg } from "../src/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "../src/lib/organisation/parametres";
import { emettreJeton, envoyerInvitation, hashInutilisable } from "../src/lib/organisation/invitation";

async function main() {
  const [courriel, nom] = process.argv.slice(2);
  if (!courriel || !nom || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel)) throw new Error("usage : creer-admin-plateforme.ts <courriel> \"<nom>\"");
  const email = courriel.trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email } })) throw new Error(`Un compte ${email} existe déjà : rien n'est fait.`);
  const hash = await hashInutilisable();
  const db = prismaPourOrg(prisma, ORG_OPERATEUR_ID);
  const { userId, jeton } = await db.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { email, name: nom, passwordHash: hash, role: "ADMIN", active: true } });
    await tx.membership.create({ data: { userId: u.id, organizationId: ORG_OPERATEUR_ID, role: "ADMIN" } });
    const j = await emettreJeton(tx as never, ORG_OPERATEUR_ID, u.id);
    return { userId: u.id, jeton: j.jeton };
  });
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: ORG_OPERATEUR_ID }, select: { nom: true } });
  const envoye = await envoyerInvitation({ organizationId: ORG_OPERATEUR_ID, organisation: org.nom, nom, courriel: email, jeton }, { id: userId, name: "Plateforme (script)" });
  process.stdout.write(`compte ${userId} créé ; courriel d'activation ${envoye ? "ENVOYÉ" : "NON envoyé (voir le journal)"} à ${email}\n`);
}
main().then(() => process.exit(0), (e) => { process.stderr.write(`✗ ${(e as Error).message}\n`); process.exit(1); });
