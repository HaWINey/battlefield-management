import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { formatDateTime } from "@/lib/utils";
import { chiffrementDisponible } from "@/lib/securite/chiffrement";
import { ROLES_2FA_OBLIGATOIRE } from "@/lib/securite/deux-facteurs";
import { Activation2fa, Regeneration } from "./deux-facteurs";

export default async function SecuritePage() {
  const user = await requireUser();
  const [tf, connexions] = await Promise.all([
    prisma.userTwoFactor.findUnique({ where: { userId: user.id }, select: { actifDepuis: true, codesSecours: true } }),
    prisma.loginEvent.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const actif = !!tf?.actifDepuis;
  const obligatoire = ROLES_2FA_OBLIGATOIRE.includes(user.role);
  return (
    <div className="space-y-8">
      <PageHeader title="Sécurité du compte" description="Validation en deux étapes et historique de vos connexions." />
      <section className="space-y-2">
        <h2 className="text-base font-medium">Validation en deux étapes</h2>
        {!chiffrementDisponible() ? (
          <p className="text-sm text-destructive">Configuration manquante (APP_ENCRYPTION_KEY) : prévenez l'admin.</p>
        ) : actif ? (
          <>
            <p className="text-sm">Active depuis le {formatDateTime(tf!.actifDepuis!)} · {tf!.codesSecours.length} code(s) de secours restant(s).</p>
            <Regeneration />
          </>
        ) : (
          <>
            {obligatoire && <p className="text-sm font-medium">Obligatoire pour votre rôle : activez-la pour accéder au reste de l&apos;application.</p>}
            <Activation2fa />
          </>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-medium">Dernières connexions</h2>
        <ul className="divide-y rounded-md border text-sm">
          {connexions.length === 0 && <li className="px-4 py-3 text-muted-foreground">Aucune connexion enregistrée.</li>}
          {connexions.map((c) => (
            <li key={c.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
              <span>{formatDateTime(c.createdAt)} · {c.succes ? "réussie" : `refusée (${c.motif ?? "?"})`}</span>
              <span className="text-muted-foreground">{c.ip ?? "IP inconnue"}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
