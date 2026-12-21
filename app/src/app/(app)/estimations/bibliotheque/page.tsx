import Link from "next/link";
import { prismaOrg } from "@/lib/organisation/db";
import { fournisseursDuCatalogue } from "@/lib/catalogue/fournisseurs";
import { Prisma } from "@prisma/client";
import { requireRole } from "@/lib/session";
import { getIdentite } from "@/lib/organisation/parametres";
import { PageHeader } from "@/components/page-header";
import { OngletsPrix } from "@/components/prix/onglets-prix";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { cn, formatCAD } from "@/lib/utils";
import { ajouterPrixMateriau, appliquerCalibration, majConstante, majEquipement, majPolitique, majTache } from "./actions";
import { precision, proposerTaux } from "@/lib/estimate/calibration";
import type { AjustementLigne } from "@/lib/estimate/types";
import { Tester } from "./tester";
import { DelierProduit, LierProduit } from "./lier-produit";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

export const dynamic = "force-dynamic";

const ONGLETS = [
  { cle: "taches", libelle: "Tâches et taux" },
  { cle: "calibration", libelle: "Calibration et précision" },
  { cle: "materiaux", libelle: "Matériaux et prix" },
  { cle: "equipements", libelle: "Équipements" },
  { cle: "assemblages", libelle: "Assemblages" },
  { cle: "politiques", libelle: "Politiques de prix" },
  { cle: "constantes", libelle: "Constantes" },
] as const;
const champ = "h-8 w-20 rounded-md border border-input bg-background px-2 text-xs";
const SOURCE_TAUX: Record<string, string> = { DEPART_A_CALIBRER: "départ (à calibrer)", CALIBRE: "calibré", MANUEL: "manuel" };
const SOURCE_PRIX: Record<string, string> = { FACTURE: "facture", LISTE_FOURNISSEUR: "liste du fournisseur", IMPORT_COMPTE_PRO: "compte pro", WEB_PUBLIC: "détail en ligne", MANUEL: "grille / manuel" };
const jour = (d: Date) => d.toISOString().slice(0, 10);
const n2 = (x: unknown) => Number(x).toLocaleString("fr-CA", { maximumFractionDigits: 2 });

/** Bibliothèque de l'estimateur V2 (T12.13) : tout ce qui sert au calcul est ici, modifiable, jamais dans le code. */
export default async function BibliothequePage({ searchParams }: { searchParams: { onglet?: string; q?: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const admin = user.role === "SUPERADMIN" || user.role === "ADMIN";
  const onglet = ONGLETS.some((o) => o.cle === searchParams.onglet) ? searchParams.onglet! : "taches";
  const q = (searchParams.q ?? "").trim();
  return (
    <div className="space-y-4">
      <OngletsPrix actif="bibliotheque" />
      <PageHeader title="Bibliothèque de l'estimateur" description="Taux de production, prix des matériaux, équipements, recettes et politique de prix : tout ce que le calcul utilise.">
        <Link href="/clients?tab=estimations" className="text-sm text-primary hover:underline">Estimations →</Link>
      </PageHeader>
      <nav className="flex flex-wrap gap-1 border-b">
        {ONGLETS.map((o) => (
          <Link key={o.cle} href={`/estimations/bibliotheque?onglet=${o.cle}`} className={cn("rounded-t-md px-3 py-2 text-sm", onglet === o.cle ? "border border-b-background bg-card font-medium" : "text-muted-foreground hover:text-foreground")}>{o.libelle}</Link>
        ))}
      </nav>
      {onglet === "taches" && <Taches />}
      {onglet === "calibration" && <Calibration />}
      {onglet === "materiaux" && <Materiaux q={q} />}
      {onglet === "equipements" && <Equipements />}
      {onglet === "assemblages" && <Assemblages />}
      {onglet === "politiques" && <Politiques admin={admin} />}
      {onglet === "constantes" && <Constantes admin={admin} />}
    </div>
  );
}

async function Taches() {
  const { db } = await prismaOrg();
  const taches = await db.workTask.findMany({ where: { actif: true }, orderBy: [{ ordre: "asc" }] });
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="p-2">Tâche</th><th className="p-2">Catégorie</th><th className="p-2">Taux (unités / h-personne)</th><th className="p-2">Équipe</th><th className="p-2">Min. (h)</th><th className="p-2">Séchage (h)</th><th className="p-2" /></tr></thead>
        <tbody className="divide-y">
          {taches.map((t) => (
            <tr key={t.id}>
              <td className="p-2"><span className="font-medium">{t.nom}</span><span className="block text-xs text-muted-foreground">{t.code} · {SOURCE_TAUX[t.tauxSource] ?? t.tauxSource}{t.tauxEchantillons ? ` · ${t.tauxEchantillons} mesures réelles` : ""}</span></td>
              <td className="p-2 text-xs">{t.categorie}</td>
              <td className="p-2" colSpan={5}>
                <form action={majTache} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={t.id} />
                  <input name="tauxProduction" defaultValue={Number(t.tauxProduction)} className={champ} inputMode="decimal" title={`${t.unite} par heure-personne`} /> <span className="text-xs text-muted-foreground">{t.unite}/h</span>
                  <input name="equipeOptimale" defaultValue={t.equipeOptimale} className={cn(champ, "w-14")} inputMode="numeric" />
                  <input name="heuresMinimum" defaultValue={Number(t.heuresMinimum)} className={cn(champ, "w-16")} inputMode="decimal" />
                  <input name="tempsSechageH" defaultValue={t.tempsSechageH === null ? "" : Number(t.tempsSechageH)} className={cn(champ, "w-16")} inputMode="decimal" />
                  <button type="submit" className="rounded-md border px-2 py-1 text-xs hover:bg-muted">Enregistrer</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * R37–R39 — Calibration : taux observés sur les vrais chantiers (tâches terminées), taux proposé (≥ 3 observations,
 * 12 mois, sans aberrantes), précision des heures prévues, et ajustements manuels répétés (signal d'un taux faux).
 */
async function Calibration() {
  const { db } = await prismaOrg();
  const [taches, obs, lignes] = await Promise.all([
    db.workTask.findMany({ where: { actif: true }, orderBy: [{ ordre: "asc" }] }),
    db.taskProductivityObservation.findMany({ orderBy: { date: "desc" } }),
    (await prismaOrg()).db.estimateLine.findMany({ where: { NOT: { ajustements: { equals: Prisma.DbNull } } }, select: { ajustements: true } }),
  ]);
  const maintenant = new Date().toISOString();
  const ajustes = new Map<string, number>();
  for (const l of lignes) for (const a of (l.ajustements as AjustementLigne[] | null) ?? []) if (a.type === "TACHE") ajustes.set(a.ref, (ajustes.get(a.ref) ?? 0) + 1);
  const rangs = taches.map((t) => {
    const o = obs.filter((x) => x.workTaskCode === t.code);
    const prop = proposerTaux(o.map((x) => ({ tauxNormalise: Number(x.tauxNormalise), heuresPersonne: Number(x.heuresPersonne), date: x.date.toISOString() })), maintenant);
    const prec = precision(o.map((x) => ({ heuresPersonne: Number(x.heuresPersonne), heuresPrevues: x.heuresPrevues === null ? null : Number(x.heuresPrevues) })));
    return { t, n: o.length, prop, prec, ajuste: ajustes.get(t.code) ?? 0, dernier: o[0] };
  });
  const actives = rangs.filter((r) => r.n > 0 || r.ajuste > 0);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Chaque tâche terminée sur un chantier (onglet Pointage du projet → « Terminer la tâche ») donne un taux réel. Dès 3 observations sur 12 mois, un taux
        est proposé (moyenne pondérée par les heures, valeurs aberrantes écartées, ramenée aux conditions normales). Rien ne change sans « Appliquer ».
      </p>
      {actives.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground">Aucune observation pour l&apos;instant : elles arriveront avec les premiers chantiers issus d&apos;une estimation V2.</p>
      ) : (
        <TableauDonnees
          data-tableau="calibration-taches"
          exportCsv="calibration-taches"
          recherche={actives.length > 15}
          colonnes={[
            { cle: "tache", titre: "Tâche" },
            { cle: "taux", titre: "Taux actuel", type: "nombre" },
            { cle: "observations", titre: "Observations", type: "nombre" },
            { cle: "precision", titre: "Heures réelles vs prévues", type: "pourcent" },
            { cle: "ajuste", titre: "Ajustée à la main", type: "nombre", secondaire: true },
            { cle: "propose", titre: "Taux proposé", align: "gauche", cherchable: false },
          ]}
          lignes={actives.map(({ t, n, prop, prec, ajuste, dernier }) => ({
            id: t.id,
            cellules: {
              tache: {
                v: t.nom,
                aff: <><span className="font-medium">{t.nom}</span><span className="block text-xs text-muted-foreground">{t.code} · {SOURCE_TAUX[t.tauxSource] ?? t.tauxSource}</span></>,
              },
              taux: { v: Number(t.tauxProduction), aff: <span className="text-xs">{n2(t.tauxProduction)} {t.unite}/h</span> },
              observations: {
                v: n,
                aff: <span className="text-xs">{n}{dernier ? <span className="block text-muted-foreground">dernière : {n2(dernier.tauxObserve)} {t.unite}/h ({jour(dernier.date)})</span> : null}</span>,
              },
              precision: prec ? {
                v: prec.ecartMoyenPct,
                aff: <span className={cn("text-xs", Math.abs(prec.ecartMoyenPct) > 15 && "font-semibold text-destructive")}>{`${prec.ecartMoyenPct > 0 ? "+" : ""}${prec.ecartMoyenPct} % (${prec.n})`}</span>,
              } : null,
              ajuste: ajuste ? { v: ajuste, aff: <span className={cn("text-xs", ajuste >= 3 && "font-semibold text-warning")}>{ajuste} fois</span> } : null,
              propose: {
                v: prop ? prop.taux : null,
                aff: prop ? (
                  <form action={appliquerCalibration} className="flex flex-wrap items-center gap-2 text-xs">
                    <input type="hidden" name="code" value={t.code} />
                    <span>{n2(t.tauxProduction)} → <strong>{n2(prop.taux)}</strong> {t.unite}/h ({prop.retenues} obs.{prop.ecartees ? `, ${prop.ecartees} écartée(s)` : ""})</span>
                    <button type="submit" className="rounded-md border px-2 py-1 hover:bg-muted">Appliquer</button>
                  </form>
                ) : <span className="text-xs text-muted-foreground">{n < 3 ? `encore ${3 - n} observation(s)` : "pas assez d'observations récentes"}</span>,
              },
            },
          }))}
        />
      )}
    </div>
  );
}

async function Materiaux({ q }: { q: string }) {
  // Prix sans fournisseur : « grille Exemple » chez Exemple (inchangé), « grille de l'entreprise » ailleurs.
  const grilleInterne = (await getIdentite()).marque.operatrice ? "grille Exemple" : "grille de l'entreprise";
  const { db } = await prismaOrg();
  const [materiaux, fournisseurs] = await Promise.all([
    db.material.findMany({
      where: { actif: true, ...(q ? { nom: { contains: q, mode: "insensitive" as const } } : {}) },
      include: { prix: { orderBy: { valideDu: "desc" }, take: 3, include: { vendor: { select: { nom: true } } } }, liensProduits: { where: { productListing: { actif: true } }, take: 10, orderBy: { productListing: { prix: "asc" } }, include: { productListing: { select: { id: true, nomProduit: true, prix: true, source: true, recupereLe: true, vendorId: true } } } } },
      orderBy: [{ categorie: "asc" }, { nom: "asc" }],
      take: 300,
    }),
    db.vendor.findMany({ where: { actif: true, OR: [{ typeFournisseur: { not: null } }, { produits: { some: {} } }] }, select: { id: true, nom: true }, orderBy: { nom: "asc" } }),
  ]);
  const fournisseursCatalogue = materiaux.some((m) => m.liensProduits.length) ? await fournisseursDuCatalogue() : new Map<string, { nom: string }>();
  return (
    <div className="space-y-3">
      <form className="flex gap-2" action="/estimations/bibliotheque"><input type="hidden" name="onglet" value="materiaux" /><input name="q" defaultValue={q} placeholder="Rechercher un matériau" className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm" /><button className="rounded-md border px-3 text-sm">Chercher</button></form>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="p-2">Matériau</th><th className="p-2">Prix connus (plus récents)</th><th className="p-2">Ajouter un prix</th></tr></thead>
          <tbody className="divide-y">
            {materiaux.map((m) => (
              <tr key={m.id}>
                <td className="p-2 align-top"><span className="font-medium">{m.nom}</span><span className="block text-xs text-muted-foreground">{m.code} · {m.categorie} · par {m.unite} · achat par {Number(m.incrementAchat)} {m.unite}</span></td>
                <td className="p-2 align-top text-xs">
                  {m.prix.map((p) => <div key={p.id}>{formatCAD(Number(p.prixUnitaire))} · {p.vendor?.nom ?? grilleInterne} · {SOURCE_PRIX[p.source] ?? p.source} · {jour(p.valideDu)}</div>)}
                  {m.liensProduits.map(({ productListing: p, facteurConversion }) => <div key={p.id} className="text-muted-foreground" title={p.nomProduit}>{p.prix !== null ? formatCAD(Number(p.prix) / (Number(facteurConversion) || 1)) : "—"} · {fournisseursCatalogue.get(p.vendorId)?.nom ?? "—"} · {SOURCE_PRIX[p.source] ?? p.source} · {jour(p.recupereLe)}{Number(facteurConversion) && Number(facteurConversion) !== 1 ? ` · ${formatCAD(Number(p.prix))} ÷ ${Number(facteurConversion)}` : ""}<DelierProduit listingId={p.id} /></div>)}
                  {!m.prix.length && !m.liensProduits.length && <span className="text-destructive">aucun prix</span>}
                  <LierProduit materialId={m.id} nom={m.nom} unite={m.unite} />
                </td>
                <td className="p-2 align-top">
                  <form action={ajouterPrixMateriau} className="flex flex-wrap items-center gap-1">
                    <input type="hidden" name="materialId" value={m.id} />
                    <input name="prix" placeholder="$" className={cn(champ, "w-20")} inputMode="decimal" required />
                    <select name="source" className="h-8 rounded-md border border-input bg-background px-1 text-xs" defaultValue="FACTURE">
                      <option value="FACTURE">facture</option><option value="LISTE_FOURNISSEUR">liste du fournisseur</option><option value="IMPORT_COMPTE_PRO">compte pro</option><option value="MANUEL">manuel</option>
                    </select>
                    <ListeCherchable name="vendorId" defaultValue="" className="max-w-[10rem]" vide="fournisseur…" options={fournisseurs.map((f) => ({ valeur: f.id, libelle: f.nom }))} />
                    <button type="submit" className="rounded-md border px-2 py-1 text-xs hover:bg-muted">Ajouter</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function Equipements() {
  const { db } = await prismaOrg();
  const eq = await db.equipmentType.findMany({ where: { actif: true }, orderBy: { nom: "asc" } });
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="p-2">Équipement</th><th className="p-2">Location jour / semaine / mois · possédé (taux interne/jour) · petit outil</th></tr></thead>
        <tbody className="divide-y">
          {eq.map((e) => (
            <tr key={e.id}>
              <td className="p-2 font-medium">{e.nom}</td>
              <td className="p-2">
                <form action={majEquipement} className="flex flex-wrap items-center gap-2 text-xs">
                  <input type="hidden" name="id" value={e.id} />
                  <input name="locationJour" defaultValue={e.locationJour === null ? "" : Number(e.locationJour)} className={champ} placeholder="jour" />
                  <input name="locationSemaine" defaultValue={e.locationSemaine === null ? "" : Number(e.locationSemaine)} className={champ} placeholder="semaine" />
                  <input name="locationMois" defaultValue={e.locationMois === null ? "" : Number(e.locationMois)} className={champ} placeholder="mois" />
                  <label className="flex items-center gap-1"><input type="checkbox" name="possede" defaultChecked={e.possede} /> possédé</label>
                  <input name="tauxInterneJour" defaultValue={e.tauxInterneJour === null ? "" : Number(e.tauxInterneJour)} className={champ} placeholder="taux interne" />
                  <label className="flex items-center gap-1"><input type="checkbox" name="petitOutil" defaultChecked={e.petitOutil} /> petit outil</label>
                  <button type="submit" className="rounded-md border px-2 py-1 hover:bg-muted">Enregistrer</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Assemblages() {
  const { db } = await prismaOrg();
  const rows = await db.assembly.findMany({ where: { actif: true }, include: { lignes: { orderBy: { ordre: "asc" } } }, orderBy: [{ typeSoumission: "asc" }, { nom: "asc" }, { version: "desc" }] });
  const vus = new Set<string>();
  return (
    <div className="space-y-2">
      {rows.filter((a) => (vus.has(a.code) ? false : (vus.add(a.code), true))).map((a) => (
        <details key={a.id} className="rounded-lg border bg-card p-3">
          <summary className="cursor-pointer text-sm"><span className="font-medium">{a.nom}</span> <span className="text-xs text-muted-foreground">{a.code} · v{a.version} · {a.typeSoumission === "EXTERIEUR" ? "extérieur" : "intérieur"} · par {a.uniteMesure}</span></summary>
          <div className="mt-2 space-y-2 text-xs">
            <Tester code={a.code} />
            <p className="text-muted-foreground">Paramètres : {(a.parametres as { cle: string; type: string; defaut?: unknown }[]).map((p) => `${p.cle} (${p.type}${p.defaut !== undefined ? `, défaut ${String(p.defaut)}` : ""})`).join(" · ")}</p>
            <table className="w-full"><tbody className="divide-y">
              {a.lignes.map((l) => <tr key={l.id}><td className="py-1 pr-2">{l.type}</td><td className="pr-2 font-mono">{l.ref}</td><td className="pr-2 font-mono">{l.quantiteFormule}</td><td className="pr-2 font-mono text-muted-foreground">{l.perteFormule ? `perte ${l.perteFormule}` : ""}</td><td className="font-mono text-muted-foreground">{l.condition ? `si ${l.condition}` : ""}</td></tr>)}
            </tbody></table>
            <p className="text-muted-foreground">Étapes client : {a.etapesClient.join(" → ")}</p>
          </div>
        </details>
      ))}
    </div>
  );
}

async function Politiques({ admin }: { admin: boolean }) {
  const { db } = await prismaOrg();
  const pols = await db.pricingPolicy.findMany({ where: { actif: true }, orderBy: { typeSoumission: "asc" } });
  const champs: [string, string][] = [["tauxHoraireCout", "Taux horaire (coût)"], ["repasParPersonneJour", "Repas / pers. / jour"], ["heuresParJour", "Heures / jour"], ["tailleEquipeMax", "Équipe max"], ["markupMainOeuvre", "Markup main-d'œuvre"], ["markupMateriaux", "Markup matériaux"], ["markupEquipement", "Markup équipement"], ["markupSousTraitance", "Markup sous-traitance"], ["contingenceDefautPct", "Contingence (%)"], ["margeBruteMinPct", "Marge brute min. (%)"], ["mobilisationForfait", "Mobilisation ($)"], ["prixMinimumProjet", "Prix minimum ($)"], ["arrondi", "Arrondi ($)"], ["acomptePct", "Acompte (%)"], ["rayonInclusKm", "Trajet compté au-delà de (km)"], ["coutKmCamion", "Coût / km camion"]];
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {pols.map((p) => (
        <form key={p.id} action={majPolitique} className="space-y-2 rounded-lg border bg-card p-3">
          <input type="hidden" name="id" value={p.id} />
          <p className="font-medium">{p.typeSoumission === "EXTERIEUR" ? "Extérieur" : "Rénovation intérieure"} <span className="text-xs text-muted-foreground">· frais fixes {formatCAD((p.fraisFixesParJour as { parJour: number }[]).reduce((s, f) => s + f.parJour, 0))}/jour</span></p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {champs.map(([k, l]) => <label key={k} className="flex items-center justify-between gap-2">{l}<input name={k} disabled={!admin} defaultValue={Number((p as unknown as Record<string, unknown>)[k])} className={champ} inputMode="decimal" /></label>)}
          </div>
          {admin ? <button type="submit" className="rounded-md border px-3 py-1 text-sm hover:bg-muted">Enregistrer</button> : <p className="text-xs text-muted-foreground">Modification réservée aux administrateurs.</p>}
        </form>
      ))}
    </div>
  );
}

async function Constantes({ admin }: { admin: boolean }) {
  const { db } = await prismaOrg();
  const cs = await db.estimateConstant.findMany({ orderBy: { cle: "asc" } });
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm"><tbody className="divide-y">
        {cs.map((c) => (
          <tr key={c.id}><td className="p-2 font-mono text-xs">{c.cle}</td><td className="p-2 text-xs text-muted-foreground">{c.note}</td>
            <td className="p-2"><form action={majConstante} className="flex items-center gap-2"><input type="hidden" name="id" value={c.id} /><input name="valeur" disabled={!admin} defaultValue={Number(c.valeur)} className={cn(champ, "w-24")} inputMode="decimal" /><span className="text-xs text-muted-foreground">{c.unite}</span>{admin && <button type="submit" className="rounded-md border px-2 py-1 text-xs hover:bg-muted">OK</button>}</form></td></tr>
        ))}
      </tbody></table>
    </div>
  );
}
