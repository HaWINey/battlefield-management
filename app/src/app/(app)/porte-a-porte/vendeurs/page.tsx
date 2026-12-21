/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.6 ; chantier F) — /porte-a-porte/vendeurs (ADMIN, OFFICE) : liste des
 * vendeurs porte-à-porte, taux, permis (alerte 14 jours), lien vers la fiche ; inviter = page des utilisateurs (rôle
 * « Vendeur porte-à-porte »).
 */
import Link from "next/link";
import { AlertTriangle, ChevronRight, UserPlus } from "lucide-react";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { listerVendeurs } from "@/lib/pap/vendeurs";
import { lireReglagesPap } from "@/lib/pap/reglages";
import { etatPermis } from "@/components/pap/gestion/permis";

export const metadata = { title: "Vendeurs | Porte-à-porte" };
export const dynamic = "force-dynamic";

const pct = (f: number) => `${Math.round(f * 100_000) / 1000} %`;

export default async function PageVendeursPap() {
  const user = await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const [vendeurs, reglages] = await Promise.all([listerVendeurs(orgId), lireReglagesPap(orgId)]);
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
  const tries = [...vendeurs].sort((a, b) => Number(b.actif) - Number(a.actif) || a.nom.localeCompare(b.nom, "fr"));
  const peutInviter = user.role === "SUPERADMIN" || user.role === "ADMIN";
  return (
    <div>
      <PageHeader eyebrow="Porte-à-porte" title="Vendeurs" description={`Profil, carte QR, taux de commission (entreprise : ${pct(reglages.taux)}), permis municipaux, quarts et journal « à distance ».`}>
        {peutInviter && (
          <Link href="/admin/utilisateurs" className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
            <UserPlus className="h-4 w-4" /> Inviter un vendeur
          </Link>
        )}
      </PageHeader>
      {peutInviter && <p className="-mt-3 mb-4 text-xs text-muted-foreground">Invitez la personne avec le rôle « Vendeur porte-à-porte » : elle n&apos;aura accès qu&apos;à l&apos;appli terrain.</p>}
      {tries.length === 0 ? (
        <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">Aucun vendeur porte-à-porte pour l&apos;instant.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {tries.map((v) => {
            const alertes = v.permis.filter((p) => etatPermis(p.fin, aujourdhui).etat !== "valide");
            return (
              <li key={v.id}>
                <Link href={`/porte-a-porte/vendeurs/${v.id}`} className={`flex min-h-[88px] items-center gap-3 rounded-xl border bg-card p-4 hover:bg-muted/50 ${v.actif ? "" : "opacity-60"}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{v.nom}</span>
                    <span className="block truncate text-xs text-muted-foreground">{v.email}</span>
                    <span className="mt-1 flex flex-wrap gap-1.5 text-xs">
                      <span className="rounded-full bg-muted px-2 py-0.5">{v.actif ? "actif" : "désactivé"}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5">commission {pct(v.tauxCommission ?? reglages.taux)}{v.tauxCommission == null ? " (entreprise)" : ""}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5">{v.permis.length} permis</span>
                      {alertes.length > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-warning-doux px-2 py-0.5 text-warning">
                          <AlertTriangle className="h-3 w-3" /> {alertes.length} permis à renouveler
                        </span>
                      )}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 flex-none text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
