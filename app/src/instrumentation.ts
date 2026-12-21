/** Hook de démarrage Next.js : vérifie la configuration avant de servir la moindre requête. */
export async function register() {
  // Condition POSITIVE (et non « sinon return ») : Next remplace NEXT_RUNTIME à la compilation et retire tout le bloc du
  // paquet « edge ». Avec un retour anticipé, les imports ci-dessous (Prisma, alertes → Gmail) étaient quand même
  // compilés pour le runtime edge : « Module not found: Can't resolve 'http' » au build (2026-12-19).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { verifierConfig } = await import("@/lib/config/verifier");
    verifierConfig();
    // Audit 2e organisation (M4) : la connexion de l'application ne doit pas contourner le RLS (refus de démarrer en production).
    const [{ verifierRoleBase }, { prisma }, { estProduction }] = await Promise.all([
      import("@/lib/config/role-base"),
      import("@/lib/prisma"),
      import("@/lib/environnement"),
    ]);
    await verifierRoleBase(prisma, estProduction());
  }
}
