"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.6, §7 règle 5, chantier F) — fiche d'un vendeur porte-à-porte : profil
 * VendeurPap (identifiant public /v/<slug>, téléphone, présentation, photo), taux de commission propre (le taux par
 * défaut est dans Réglages → Porte-à-porte), permis municipaux par ville (alerte 14 jours), quarts récents, journal des
 * cognages « à distance », carte QR (chantier G), désactivation avec remplaçant (ADMIN).
 * Actions : pap.vendeurs.profil / permis / supprimerPermis / desactiver (server/pap/gestion.ts).
 */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Trash2 } from "lucide-react";
import { desactiverVendeurAction, enregistrerPermisAction, modifierProfilVendeurAction, supprimerPermisAction } from "@/server/pap/gestion";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { QrVendeur } from "@/components/pap/motivation";
import { cn } from "@/lib/utils";
import { etatPermis } from "./permis";
import { confirmer } from "@/components/ui/confirmation";

export interface DonneesFicheVendeur {
  id: string;
  nom: string;
  email: string | null;
  actif: boolean;
  slug: string | null;
  telephone: string | null;
  presentation: string | null;
  photoDocumentId: string | null;
  /** Fraction (0.05) ou null = taux de l'entreprise. */
  tauxCommission: number | null;
  tauxDefaut: number;
  permis: { id: string; codeMunicipalite: string; numero: string | null; debut: string | null; fin: string; documentId: string | null }[];
  quarts: { id: string; debut: string; fin: string | null; heures: number | null; territoire: string | null }[];
  aDistance: { faitLe: string; adresse: string | null; statut: string; distanceM: number | null; note: string | null }[];
  aujourdhui: string;
}

const CHAMP = "h-11 w-full rounded-md border border-input bg-background px-2 text-base";
const dateHeure = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const heureSeule = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const pct = (f: number) => `${Math.round(f * 100_000) / 1000} %`;

function Carte({ titre, children, actions }: { titre: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{titre}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function FicheVendeur({ v, villes, remplacants, peutDesactiver }: { v: DonneesFicheVendeur; villes: { code: string; ville: string }[]; remplacants: { id: string; nom: string }[]; peutDesactiver: boolean }) {
  const router = useRouter();
  const [enCours, setEnCours] = useState(false);
  const [slug, setSlug] = useState(v.slug ?? "");
  const [telephone, setTelephone] = useState(v.telephone ?? "");
  const [presentation, setPresentation] = useState(v.presentation ?? "");
  const [photo, setPhoto] = useState(v.photoDocumentId ?? "");
  const [taux, setTaux] = useState(v.tauxCommission == null ? "" : String(Math.round(v.tauxCommission * 100_000) / 1000));
  const [permis, setPermis] = useState<{ id: string | null; code: string; numero: string; debut: string; fin: string } | null>(null);
  const [remplacant, setRemplacant] = useState("");

  async function faire<T extends { ok: boolean; error?: string }>(f: () => Promise<T>, message: string): Promise<boolean> {
    setEnCours(true);
    try {
      const r = await f();
      if (!r.ok) {
        toast.error(r.error ?? "Erreur");
        return false;
      }
      toast.success(message);
      router.refresh();
      return true;
    } catch {
      toast.error("Erreur inattendue");
      return false;
    } finally {
      setEnCours(false);
    }
  }

  const nomVille = (code: string) => villes.find((x) => x.code === code)?.ville ?? code;
  const alertes = v.permis.map((p) => ({ p, ...etatPermis(p.fin, v.aujourdhui) })).filter((x) => x.etat !== "valide");

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-4">
        {alertes.length > 0 && (
          <div className="space-y-1.5">
            {alertes.map(({ p, etat, jours }) => (
              <p key={p.id} className={cn("flex items-center gap-2 rounded-lg border p-3 text-sm", etat === "expire" ? "border-destructive/50 bg-destructive/10 text-destructive" : "border-warning/60 bg-warning-doux text-warning")}>
                <AlertTriangle className="h-4 w-4 flex-none" />
                Permis de {nomVille(p.codeMunicipalite)} : {etat === "expire" ? `expiré depuis ${-jours} jour(s) — cognage bloqué dans cette ville` : `échoit dans ${jours} jour(s) (le ${p.fin})`}
              </p>
            ))}
          </div>
        )}

        <Carte titre="Profil">
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const t = taux.trim() === "" ? null : Number(taux.replace(",", ".")) / 100;
              if (t != null && !Number.isFinite(t)) return toast.error("Taux invalide.");
              void faire(
                () => modifierProfilVendeurAction(v.id, { slug: slug.trim() || undefined, telephone: telephone.trim() || null, presentation: presentation.trim() || null, photoDocumentId: photo.trim() || null, tauxCommission: t }),
                "Profil enregistré",
              );
            }}
          >
            <label className="space-y-1">
              <span className="text-sm font-medium">Identifiant public (carte /v/…)</span>
              <input className={CHAMP} value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]" placeholder="prenom-nom" />
            </label>
            <label className="space-y-1">
              <span className="text-sm font-medium">Téléphone affiché</span>
              <input className={CHAMP} type="tel" inputMode="tel" value={telephone} onChange={(e) => setTelephone(e.target.value)} placeholder="418 555-0123" />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-sm font-medium">Présentation (page publique)</span>
              <textarea className="min-h-[88px] w-full rounded-md border border-input bg-background p-2 text-base" maxLength={1000} value={presentation} onChange={(e) => setPresentation(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-sm font-medium">Photo (identifiant du document)</span>
              <input className={CHAMP} value={photo} onChange={(e) => setPhoto(e.target.value)} placeholder="Document déposé dans Documents" />
            </label>
            <label className="space-y-1">
              <span className="text-sm font-medium">Taux de commission propre (%)</span>
              <input className={CHAMP} inputMode="decimal" value={taux} onChange={(e) => setTaux(e.target.value)} placeholder={`Taux de l'entreprise : ${pct(v.tauxDefaut)}`} />
              <span className="block text-xs text-muted-foreground">
                Vide = taux de l&apos;entreprise ({pct(v.tauxDefaut)}), réglé dans{" "}
                <Link href="/reglages/porte-a-porte" className="underline">
                  Réglages → Porte-à-porte
                </Link>
                . Le taux en vigueur à la signature est figé sur la commission.
              </span>
            </label>
            {photo.trim() && (
              // eslint-disable-next-line @next/next/no-img-element -- fichier du CRM servi par /api/files
              <img src={`/api/files/${encodeURIComponent(photo.trim())}`} alt={`Photo de ${v.nom}`} className="h-24 w-24 rounded-full border object-cover sm:col-span-2" />
            )}
            <div className="sm:col-span-2">
              <button type="submit" disabled={enCours} className="min-h-[44px] rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-60">
                Enregistrer le profil
              </button>
            </div>
          </form>
        </Carte>

        <Carte
          titre="Permis municipaux"
          actions={
            <button type="button" onClick={() => setPermis({ id: null, code: "", numero: "", debut: "", fin: "" })} className="min-h-[40px] rounded-lg border px-3 text-sm hover:bg-muted">
              Ajouter un permis
            </button>
          }
        >
          {v.permis.length === 0 && !permis && <p className="text-sm text-muted-foreground">Aucun permis. Les villes qui en exigent un bloquent le cognage sans permis valide.</p>}
          <ul className="divide-y">
            {v.permis.map((p) => {
              const e = etatPermis(p.fin, v.aujourdhui);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <strong>{nomVille(p.codeMunicipalite)}</strong>
                    {p.numero && <span className="text-muted-foreground"> · n° {p.numero}</span>}
                    <span className="block text-xs text-muted-foreground">
                      {p.debut ? `du ${p.debut} ` : ""}au {p.fin}
                    </span>
                  </span>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs", e.etat === "expire" ? "bg-destructive/15 text-destructive" : e.etat === "bientot" ? "bg-warning-doux text-warning" : "bg-success-doux text-success")}>
                    {e.etat === "expire" ? "expiré" : e.etat === "bientot" ? `${e.jours} j` : "valide"}
                  </span>
                  <button type="button" onClick={() => setPermis({ id: p.id, code: p.codeMunicipalite, numero: p.numero ?? "", debut: p.debut ?? "", fin: p.fin })} className="min-h-[40px] rounded-md px-2 text-xs hover:bg-muted">
                    Modifier
                  </button>
                  <button
                    type="button"
                    aria-label="Supprimer le permis"
                    onClick={async () => (await confirmer("Supprimer ce permis ?")) && void faire(() => supprimerPermisAction(p.id), "Permis supprimé")}
                    className="flex h-10 w-10 items-center justify-center rounded-md text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              );
            })}
          </ul>
          {permis && (
            <form
              className="mt-3 grid gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await faire(
                  () => enregistrerPermisAction({ vendeurId: v.id, codeMunicipalite: permis.code, numero: permis.numero.trim() || null, debut: permis.debut || null, fin: permis.fin }, permis.id),
                  "Permis enregistré",
                );
                if (ok) setPermis(null);
              }}
            >
              <label className="space-y-1 sm:col-span-2">
                <span className="text-sm font-medium">Ville</span>
                <ListeCherchable options={villes.map((x) => ({ valeur: x.code, libelle: x.ville, detail: x.code }))} value={permis.code} onChange={(code) => setPermis({ ...permis, code })} aria-label="Ville du permis" placeholder="Choisir la ville" />
              </label>
              <label className="space-y-1">
                <span className="text-sm font-medium">Numéro</span>
                <input className={CHAMP} value={permis.numero} onChange={(e) => setPermis({ ...permis, numero: e.target.value })} />
              </label>
              <span />
              <label className="space-y-1">
                <span className="text-sm font-medium">Début</span>
                <input type="date" className={CHAMP} value={permis.debut} onChange={(e) => setPermis({ ...permis, debut: e.target.value })} />
              </label>
              <label className="space-y-1">
                <span className="text-sm font-medium">Fin (obligatoire)</span>
                <input type="date" required className={CHAMP} value={permis.fin} min={permis.debut || undefined} onChange={(e) => setPermis({ ...permis, fin: e.target.value })} />
              </label>
              <div className="flex gap-2 sm:col-span-2">
                <button type="submit" disabled={enCours || !permis.code || !permis.fin} className="min-h-[44px] rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60">
                  Enregistrer
                </button>
                <button type="button" onClick={() => setPermis(null)} className="min-h-[44px] rounded-lg border px-4 text-sm">
                  Annuler
                </button>
              </div>
            </form>
          )}
        </Carte>

        <Carte titre="Quarts récents">
          {v.quarts.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun quart.</p>
          ) : (
            <ul className="divide-y text-sm">
              {v.quarts.map((q) => (
                <li key={q.id} className="flex justify-between gap-2 py-2">
                  <span>
                    {dateHeure(q.debut)}
                    {q.fin ? ` → ${heureSeule(q.fin)}` : " → en cours"}
                    {q.territoire && <span className="text-muted-foreground"> · {q.territoire}</span>}
                  </span>
                  <span className="tabular-nums text-muted-foreground">{q.heures != null ? `${q.heures.toFixed(1).replace(".", ",")} h` : "—"}</span>
                </li>
              ))}
            </ul>
          )}
        </Carte>

        <Carte titre="Journal des cognages « à distance »">
          <p className="mb-2 text-xs text-muted-foreground">Cognages enregistrés à plus de 75 m de la porte (ou avec un GPS imprécis) : à vérifier avec le vendeur.</p>
          {v.aDistance.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun.</p>
          ) : (
            <ul className="divide-y text-sm">
              {v.aDistance.map((c, i) => (
                <li key={i} className="py-2">
                  <span className="font-medium">{c.adresse ?? "Porte"}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {c.statut} · {dateHeure(c.faitLe)}
                    {c.distanceM != null ? ` · à ${Math.round(c.distanceM)} m` : ""}
                  </span>
                  {c.note && <span className="block text-xs text-muted-foreground">{c.note}</span>}
                </li>
              ))}
            </ul>
          )}
        </Carte>
      </div>

      <aside className="space-y-4">
        <Carte titre="Carte d'affaires QR">
          {v.slug ? (
            <div className="flex justify-center">
              <QrVendeur slug={v.slug} taille={176} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Enregistrez le profil pour créer l&apos;identifiant public.</p>
          )}
        </Carte>

        <Carte titre="Compte">
          <p className="text-sm">{v.email ?? "—"}</p>
          <p className="mt-1 text-sm">{v.actif ? <span className="text-success">Actif</span> : <span className="text-muted-foreground">Désactivé</span>}</p>
          {v.actif && peutDesactiver && (
            <div className="mt-3 space-y-2 border-t pt-3">
              <p className="text-sm font-medium">Départ du vendeur</p>
              <p className="text-xs text-muted-foreground">Le compte est coupé tout de suite ; ses territoires, ses leads ouverts et ses revisites passent au remplaçant. Ses commissions dues restent dues.</p>
              <ListeCherchable options={remplacants.map((r) => ({ valeur: r.id, libelle: r.nom }))} value={remplacant} onChange={setRemplacant} vide="— Aucun remplaçant —" aria-label="Remplaçant" />
              <button
                type="button"
                disabled={enCours}
                onClick={async () =>
                  (await confirmer(`Désactiver ${v.nom}${remplacant ? ` et tout passer à ${remplacants.find((r) => r.id === remplacant)?.nom}` : " sans remplaçant"} ?`)) &&
                  void faire(() => desactiverVendeurAction(v.id, remplacant || null), `${v.nom} désactivé`)
                }
                className="min-h-[44px] w-full rounded-lg bg-destructive px-4 text-sm font-medium text-destructive-foreground disabled:opacity-60"
              >
                Désactiver le vendeur
              </button>
            </div>
          )}
        </Carte>
      </aside>
    </div>
  );
}
