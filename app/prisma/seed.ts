import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.SUPERADMIN_EMAIL ?? "admin@exemple.ca").toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD;
  const name = process.env.SUPERADMIN_NAME ?? "Alex Admin";

  const existant = await prisma.user.findUnique({ where: { email } });
  if (existant) {
    // Compte déjà là : on garantit le rôle, JAMAIS le mot de passe.
    await prisma.user.update({ where: { email }, data: { role: Role.SUPERADMIN, active: true, name } });
    console.log(`✓ Super-administrateur : ${email}`);
    return;
  }
  if (!password) {
    // Plus de mot de passe par défaut connu (ex-« ChangeMoi123! ») : sans SUPERADMIN_PASSWORD, rien n'est créé.
    console.warn(`⚠ Super-administrateur ${email} absent et SUPERADMIN_PASSWORD non défini : compte NON créé.`);
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.create({ data: { email, name, passwordHash, role: Role.SUPERADMIN, memberships: { create: [{ organizationId: "org_principale", role: Role.SUPERADMIN }] } } });
  console.log(`✓ Super-administrateur créé : ${email}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
