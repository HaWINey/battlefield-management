import Link from "next/link";
import { redirect } from "next/navigation";
import { Check, ChevronRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { ETAPES, LIBELLE_ETAPE, estEtape, lireEtat, marquerVu, nbTraitees, prochaineEtape, type Etape } from "@/lib/demarrage/etat";
import { ROLES_INVITABLES } from "@/lib/organisation/invitation";
import { PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormulaireConsole } from "@/components/console/formulaire";
import { cn } from "@/lib/utils";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";
import { enregistrerFinancesDemarrage, enregistrerInfosDemarrage, importerClientsDemarrage, inviterMembreDemarrage, marquerEtapeDemarrage, masquerDemarrage, terminerDemarrage } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Démarrage" };

const LIBELLE_ROLE: Record<string, string> = { ADMIN: "Administrateur", OFFICE: "Bureau", CHARGE_PROJET: "Chargé de projet", COMPTABLE: "Comptable", FIELD: "Terrain", VENDEUR_PAP: "Vendeur porte-à-porte" };

/**
 * Assistant de démarrage (module 13 R14) : propriétaire d'une organisation NON opératrice (jamais Exemple). Progression
 * enregistrée, reprenable ; chaque étape peut être passée.
 */
export default async function PageDemarrage({ searchParams }: { searchParams?: { etape?: string } }) {
  const user = await requireRole("ADMIN");
  const org = await getOrgId();
  if (org === ORG_OPERATEUR_ID || user.support) redirect("/dashboard");
  await marquerVu(org);
  const etat = await lireEtat(org);
  const etape: Etape = estEtape(searchParams?.etape) ? searchParams!.etape as Etape : prochaineEtape(etat) ?? "infos";
  const n = nbTraitees(etat);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Bienvenue" title="Démarrage de votre entreprise" description={`${n} étape${n > 1 ? "s" : ""} sur ${ETAPES.length}. Vous pouvez passer une étape et y revenir plus tard.`} />
      <nav aria-label="Étapes" className="flex flex-wrap gap-2 text-sm" data-demarrage-etapes="">
        {ETAPES.map((e, i) => (
          <Link
            key={e}
            href={`/demarrage?etape=${e}`}
            data-etape={e}
            data-etat={etat.etapes[e] ?? "a-faire"}
            className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1", e === etape ? "border-primary bg-primary/10 font-medium" : "text-muted-foreground hover:text-foreground")}
          >
            {etat.etapes[e] === "fait" ? <Check className="h-3.5 w-3.5 text-primary" /> : <span className="text-xs">{i + 1}</span>}
            {LIBELLE_ETAPE[e]}
            {etat.etapes[e] === "passe" && <span className="text-xs">(passée)</span>}
          </Link>
        ))}
      </nav>

      <section className="max-w-2xl space-y-4 rounded-lg border bg-card p-5" data-etape-courante={etape}>
        <h2 className="text-lg font-medium">{LIBELLE_ETAPE[etape]}</h2>
        <Contenu etape={etape} org={org} />
        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          {etat.etapes[etape] !== "fait" && (
            <FormulaireConsole action={marquerEtapeDemarrage.bind(null, etape, "passe")} bouton="Passer cette étape" variante="outline" succes="Étape passée" />
          )}
          {suivante(etape) && (
            <Link href={`/demarrage?etape=${suivante(etape)}`} className="flex items-center text-sm text-muted-foreground hover:text-foreground">
              Étape suivante <ChevronRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </section>

      <div className="flex flex-wrap gap-3">
        {etat.termineLe ? (
          <p className="text-sm text-muted-foreground">Assistant terminé. <Link href="/dashboard" className="underline">Aller au tableau de bord</Link></p>
        ) : (
          <>
            <FormulaireConsole action={terminerDemarrage} bouton="J'ai terminé" succes="Assistant terminé" />
            <FormulaireConsole action={masquerDemarrage.bind(null, true)} bouton="Plus tard" variante="outline" succes="Vous pourrez reprendre depuis /demarrage" />
          </>
        )}
      </div>
    </div>
  );
}

const suivante = (e: Etape): Etape | null => ETAPES[ETAPES.indexOf(e) + 1] ?? null;

async function Contenu({ etape, org }: { etape: Etape; org: string }) {
  const db = prismaPourOrg(prisma, org);
  if (etape === "infos") {
    const s = await db.organizationSettings.findUnique({ where: { organizationId: org } });
    const champ = (nom: string, libelle: string, valeur: string | null | undefined, props: Record<string, unknown> = {}) => (
      <div className="space-y-1">
        <Label htmlFor={nom}>{libelle}</Label>
        <Input id={nom} name={nom} defaultValue={valeur ?? ""} {...props} />
      </div>
    );
    return (
      <FormulaireConsole action={enregistrerInfosDemarrage} bouton="Enregistrer" succes="Infos enregistrées">
        <div className="grid gap-3 sm:grid-cols-2">
          {champ("nomCommercial", "Nom de l'entreprise", s?.nomCommercial, { required: true, minLength: 2 })}
          {champ("raisonSociale", "Raison sociale", s?.raisonSociale)}
          {champ("neq", "NEQ", s?.neq)}
          {champ("licenceRbq", "Licence RBQ", s?.licenceRbq)}
          {champ("adresse", "Adresse", s?.adresse)}
          {champ("ville", "Ville", s?.ville)}
          {champ("codePostal", "Code postal", s?.codePostal)}
          {champ("telephone", "Téléphone", s?.telephone)}
          {champ("courriel", "Courriel", s?.courriel, { type: "email" })}
          {champ("siteWeb", "Site web", s?.siteWeb)}
          {champ("representant", "Représentant", s?.representant)}
        </div>
      </FormulaireConsole>
    );
  }
  if (etape === "marque") {
    const bk = await db.brandKit.findUnique({ where: { organizationId: org }, select: { valideLe: true } });
    return (
      <div className="space-y-3 text-sm">
        <p>Logo, couleurs et polices : déposez votre guide de marque ou l&apos;adresse de votre site, puis validez chaque valeur. Vos soumissions, factures, courriels et pages publiques les utiliseront.</p>
        <p>{bk?.valideLe ? "Image de marque validée." : "Pas encore d'image de marque validée."}</p>
        <div className="flex flex-wrap gap-3">
          <Link href="/parametres/marque" className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground">Ouvrir l&apos;image de marque</Link>
          <FormulaireConsole action={marquerEtapeDemarrage.bind(null, "marque", "fait")} bouton="C'est fait" variante="outline" succes="Étape terminée" />
        </div>
      </div>
    );
  }
  if (etape === "equipe") {
    const membres = await prisma.membership.findMany({
      where: { organizationId: org },
      select: { role: true, actif: true, user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    });
    return (
      <div className="space-y-4 text-sm">
        <ul className="divide-y rounded-md border" data-membres="">
          {membres.map((m) => (
            <li key={m.user.id} className="flex justify-between gap-2 p-2">
              <span>{m.user.name} · {m.user.email}</span>
              <span className="text-muted-foreground">{LIBELLE_ROLE[m.role] ?? m.role}{m.actif ? "" : " · inactif"}</span>
            </li>
          ))}
        </ul>
        <FormulaireConsole action={inviterMembreDemarrage} bouton="Envoyer l'invitation" succes="Invitation envoyée" vider>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1"><Label htmlFor="nom">Nom</Label><Input id="nom" name="nom" required minLength={2} /></div>
            <div className="space-y-1"><Label htmlFor="courriel">Courriel</Label><Input id="courriel" name="courriel" type="email" required /></div>
            <div className="space-y-1">
              <Label htmlFor="role">Rôle</Label>
              <select id="role" name="role" defaultValue="OFFICE" className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                {ROLES_INVITABLES.map((r) => <option key={r} value={r}>{LIBELLE_ROLE[r]}</option>)}
              </select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">La personne reçoit un lien (72 h, une seule fois) pour choisir son mot de passe.</p>
        </FormulaireConsole>
        <FormulaireConsole action={marquerEtapeDemarrage.bind(null, "equipe", "fait")} bouton="L'équipe est invitée" variante="outline" succes="Étape terminée" />
      </div>
    );
  }
  if (etape === "clients") {
    const nb = await db.client.count();
    return (
      <div className="space-y-3 text-sm">
        <p>Fichier CSV (Excel : « Enregistrer sous → CSV ») avec une ligne d&apos;en-tête. Colonnes reconnues : nom (requis), courriel, téléphone, adresse, ville, code postal, type, notes. Un courriel déjà présent n&apos;est pas importé deux fois.</p>
        <p data-nb-clients={nb}>{nb} client{nb > 1 ? "s" : ""} dans votre entreprise.</p>
        <FormulaireConsole action={importerClientsDemarrage} bouton="Importer" succes="Clients importés" vider>
          <div className="space-y-1"><Label htmlFor="fichier">Fichier CSV</Label><Input id="fichier" name="fichier" type="file" accept=".csv,text/csv,text/plain" /></div>
          <div className="space-y-1"><Label htmlFor="csv">… ou collez le contenu</Label><Textarea id="csv" name="csv" rows={4} placeholder={"nom;courriel;téléphone\nJean Tremblay;jean@exemple.com;418 555-0100"} /></div>
        </FormulaireConsole>
      </div>
    );
  }
  // finances
  const [s, taxes, comptes, banques] = await Promise.all([
    db.organizationSettings.findUnique({ where: { organizationId: org }, select: { numeroTps: true, numeroTvq: true } }),
    db.taxCode.findMany({ where: { actif: true }, select: { code: true, nom: true }, orderBy: { code: "asc" } }),
    db.account.findMany({ where: { type: "ACTIF", actif: true, sousType: "Trésorerie" }, select: { id: true, numero: true, nom: true }, orderBy: { numero: "asc" } }),
    // Plan 20 : la banque de Exemple est réservée à Alex Admin.
    accesBanqueCourant().then((ok) => (ok ? db.bankAccount.findMany({ select: { id: true, nom: true } }) : [])),
  ]);
  return (
    <FormulaireConsole action={enregistrerFinancesDemarrage} bouton="Enregistrer" succes="Taxes et compte enregistrés">
      <p className="text-sm">Codes de taxe déjà configurés (Québec) : {taxes.map((t) => t.code).join(", ") || "—"}.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="numeroTps">Numéro de TPS</Label><Input id="numeroTps" name="numeroTps" defaultValue={s?.numeroTps ?? ""} /></div>
        <div className="space-y-1"><Label htmlFor="numeroTvq">Numéro de TVQ</Label><Input id="numeroTvq" name="numeroTvq" defaultValue={s?.numeroTvq ?? ""} /></div>
      </div>
      {banques.length ? (
        <p className="text-sm text-muted-foreground">Compte bancaire : {banques.map((b) => b.nom).join(", ")}.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label htmlFor="banqueNom">Premier compte bancaire</Label><Input id="banqueNom" name="banqueNom" placeholder="Compte courant" /></div>
          <div className="space-y-1"><Label htmlFor="numeroCompte">Numéro (facultatif)</Label><Input id="numeroCompte" name="numeroCompte" /></div>
          <div className="space-y-1">
            <Label htmlFor="accountId">Compte du grand livre</Label>
            <select id="accountId" name="accountId" defaultValue={comptes[0]?.id} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
              {comptes.map((c) => <option key={c.id} value={c.id}>{c.numero} — {c.nom}</option>)}
            </select>
          </div>
        </div>
      )}
    </FormulaireConsole>
  );
}
