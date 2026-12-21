import Link from "next/link";
import { requireComptabilite } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ComptabiliteNav } from "../comptabilite-nav";
import { BankAccountForm } from "./bank-account-form";
import { ImporterAuto } from "./importer-auto";
import { responsableCourant } from "@/lib/finances-privees/verrou";
import { SITES, etatService, serviceConfigure, type EtatService } from "@/lib/compta-chrome/client";
import { reglagesOrg } from "@/lib/reglages";
import { numeroComptePortail } from "@/lib/banque/numero-compte-portail";
import { formatDate, formatDateTime } from "@/lib/utils";

/** Libellé d'un site du poste local (bnc n'est pas dans SITES). */
const nomSite = (s: string) => (SITES as Record<string, string>)[s] ?? (s === "bnc" ? "Banque Nationale" : s);

/**
 * L2B-44 — état de l'import automatique : dernier import réussi (réglage importBancaire:etat) et sessions expirées
 * selon le dernier état connu du poste local (/sante, ne navigue pas ; 4 s au plus pour ne pas ralentir la page).
 */
async function etatImport() {
  const brut = await (await reglagesOrg()).lire("importBancaire:etat").catch(() => null);
  let lastRun: string | undefined;
  try {
    lastRun = brut ? (JSON.parse(brut) as { lastRun?: string }).lastRun : undefined;
  } catch {
    lastRun = undefined;
  }
  const jours = lastRun ? Math.max(0, Math.floor((Date.now() - Date.parse(`${lastRun}T12:00:00Z`)) / 86_400_000)) : null;
  if (!serviceConfigure()) return { lastRun, jours, joignable: false, expirees: [] as { site: string; verifieLe?: string; detail?: string }[] };
  const sante = await etatService(4_000);
  const joignable = sante.ok !== false;
  const sessions: NonNullable<EtatService["sessions"]> = ("sessions" in sante && sante.sessions) || {};
  const expirees = Object.entries(sessions)
    .filter(([, e]) => e?.etat === "expiree")
    .map(([site, e]) => ({ site, verifieLe: e?.verifieLe, detail: e?.detail }));
  return { lastRun, jours, joignable, expirees };
}

export default async function BanquePage() {
  await requireComptabilite();
  const orgId = await getOrgId();
  const db = prismaPourOrg(prisma, orgId);
  const [comptes, banques] = await Promise.all([
    db.account.findMany({ where: { numero: { in: ["1000", "1010", "1050"] }, actif: true }, select: { id: true, numero: true, nom: true } }),
    db.bankAccount.findMany({ include: { account: { select: { numero: true, nom: true } }, _count: { select: { transactions: true } } }, orderBy: { nom: "asc" } }),
  ]);
  const services = await responsableCourant(); // plan 20 : services du poste local
  // Indice du numéro du compte dans le portail : réglage de l'organisation (repli de l'opératrice), jamais en dur.
  const exemple = services ? await numeroComptePortail(orgId) : null;
  const relies = banques.filter((b) => b.sourceChrome).map((b) => b.sourceChrome as string);
  const imp = services && relies.length ? await etatImport() : null;
  const expirees = imp ? imp.expirees.filter((e) => relies.includes(e.site)) : [];

  return (
    <div>
      <PageHeader title="Banque" description="Comptes bancaires et rapprochement" />
      <ComptabiliteNav />
      {services && (
        <p className="mb-4 text-sm">
          <Link className="underline" href="/comptabilite/connexions">Connexions financières (portail bancaire, portail de paie, Revenu Québec)</Link>
        </p>
      )}
      {imp && (
        <Card className={`mb-4 ${expirees.length || !imp.joignable || (imp.jours ?? 0) >= 2 ? "border-destructive" : ""}`}>
          <CardContent className="space-y-1 pt-4 text-sm">
            <p>
              Dernier import réussi :{" "}
              <strong>{imp.lastRun ? `${formatDate(`${imp.lastRun}T12:00:00Z`)} (${imp.jours === 0 ? "aujourd'hui" : `il y a ${imp.jours} jour${imp.jours === 1 ? "" : "s"}`})` : "jamais"}</strong>
            </p>
            {!imp.joignable && <p className="text-destructive">Service du poste local injoignable : portable éteint ou service arrêté.</p>}
            {expirees.map((e) => (
              <p key={e.site} className="text-destructive">
                {nomSite(e.site)} : session expirée{e.verifieLe ? ` (constaté le ${formatDateTime(new Date(e.verifieLe))})` : ""}
                {imp.lastRun ? `, aucune transaction importée depuis le ${formatDate(`${imp.lastRun}T12:00:00Z`)}` : ""}.
              </p>
            ))}
            {expirees.length > 0 && (
              <p>
                À faire : reconnecte-toi dans le profil Chrome « Exemple-Compta » du poste local (RDP ou Sunshine), puis « Importer les
                transactions maintenant ». Détail : <Link className="underline" href="/comptabilite/connexions">Connexions financières</Link>.
              </p>
            )}
          </CardContent>
        </Card>
      )}
      {services && banques.some((b) => b.sourceChrome) && <ImporterAuto />}
      <p className="mb-4 text-sm">
        <Link className="font-medium underline" href="/comptabilite/banque/tresorerie">Trésorerie en direct</Link>
        <span className="text-muted-foreground"> — soldes, prévision 30 jours et alertes</span>
        {" · "}
        <Link className="font-medium underline" href="/comptabilite/banque/classer">Classer les transactions</Link>
        <span className="text-muted-foreground"> — une décision par marchand</span>
        {" · "}
        <Link className="font-medium underline" href="/comptabilite/banque/virements-clients">Virements clients</Link>
        <span className="text-muted-foreground"> — qui a payé quoi</span>
        {" · "}
        <Link className="font-medium underline" href="/comptabilite/banque/payer">Payer et virer</Link>
        <span className="text-muted-foreground"> — Interac, factures, Visa (approuvés par vous)</span>
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Comptes bancaires</CardTitle></CardHeader>
          <CardContent>
            {banques.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucun compte bancaire. Créez-en un.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {banques.map((b) => (
                  <li key={b.id} className="flex justify-between border-b pb-2 last:border-0">
                    <Link href={`/comptabilite/banque/${b.id}`} className="font-medium hover:underline">{b.nom}</Link>
                    <span className="text-muted-foreground">
                      {b.account.numero} · {b._count.transactions} transactions
                      {b.sourceChrome ? ` · auto ${b.sourceChrome === "accesd" ? "portail bancaire" : "carte"} ${b.refExterne ?? ""}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <BankAccountForm comptes={comptes} services={services} numeroPortail={exemple} />
      </div>
    </div>
  );
}
