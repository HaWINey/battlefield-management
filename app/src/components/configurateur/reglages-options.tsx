"use client";

/**
 * Formulaire Réglages → Configurateur 3D : pour chaque option (style), offerte d'office ou non, valeur par défaut,
 * valeurs offertes au client, visible ou non par le client ; finis offerts par rôle ; règles de goût. S'applique aux
 * NOUVEAUX configurateurs (coquille, gabarit intégré) ; un configurateur existant : bouton de l'éditeur ou MCP
 * configurateur.reglagesAppliquer.
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { reglagesOptionsAction } from "@/app/(app)/configurateurs/actions";

interface Valeur { cle: string; nom: string }
interface StyleAffiche { cle: string; titre: string; valeurs: Valeur[]; reglage: { offert: boolean; defaut: string; valeurs?: string[]; visibleClient?: boolean } }
interface RoleAffiche { role: string; titre: string; finis: Valeur[]; reglage: { offerts?: string[]; defaut?: string; visibleClient?: boolean } }
interface RegleAffichee { id: string; genre: string; titre: string; description: string; desactivable: boolean; active: boolean }

const GENRES: Record<string, string> = { faisabilite: "Faisabilité", securite: "Sécurité", gout: "Goût" };

export function ReglagesConfigurateur({ styles: s0, roles: r0, regles, reglesDesactivees, amenagements = [], amenagementsReglage = null }: {
  styles: StyleAffiche[]; roles: RoleAffiche[]; regles: RegleAffichee[]; reglesDesactivees: string[];
  /** Aménagements intérieurs (registre) et réglage enregistré (null : tous offerts). */
  amenagements?: Valeur[]; amenagementsReglage?: { offerts: string[]; visibleClient?: boolean } | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [styles, setStyles] = useState(() => Object.fromEntries(s0.map((s) => [s.cle, s.reglage])));
  const [roles, setRoles] = useState(() => Object.fromEntries(r0.map((r) => [r.role, r.reglage])));
  const [off, setOff] = useState<string[]>(reglesDesactivees);
  const [ouvert, setOuvert] = useState<string | null>(null);
  // aménagements intérieurs : tous offerts par défaut, l'admin décoche ce qu'il n'installe pas
  const [amOfferts, setAmOfferts] = useState<string[]>(() => amenagementsReglage?.offerts ?? amenagements.map((a) => a.cle));
  const [amVisible, setAmVisible] = useState(amenagementsReglage?.visibleClient !== false);

  const majStyle = (k: string, ch: Partial<StyleAffiche["reglage"]>) => setStyles((x) => ({ ...x, [k]: { ...x[k], ...ch } }));
  const majRole = (k: string, ch: Partial<RoleAffiche["reglage"]>) => setRoles((x) => ({ ...x, [k]: { ...x[k], ...ch } }));

  function enregistrer() {
    start(async () => {
      const r = await reglagesOptionsAction({ styles, finis: roles, reglesDesactivees: off, ...(amenagements.length ? { amenagements: { offerts: amOfferts, ...(amVisible ? {} : { visibleClient: false }) } } : {}) });
      if (!r.ok) return void toast.error(r.error ?? "Erreur");
      toast.success("Réglages du configurateur enregistrés");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Ce qui est offert d&apos;office dans les <b>nouveaux</b> configurateurs (depuis une fiche de mesures ou un gabarit). Les configurateurs
        existants ne changent pas ; dans l&apos;éditeur, « Appliquer les réglages » les met à jour un par un.
      </p>

      <section className="space-y-2">
        <h3 className="font-semibold">Options offertes</h3>
        {s0.map((st) => {
          const r = styles[st.cle];
          const choisies = r.valeurs?.length ? r.valeurs : st.valeurs.map((v) => v.cle);
          return (
            <div key={st.cle} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={r.offert} onChange={(e) => majStyle(st.cle, { offert: e.target.checked })} />
                  {st.titre}
                </label>
                {r.offert && (
                  <>
                    <label className="flex items-center gap-1 text-sm">Défaut
                      <select className="rounded border bg-background px-1 py-0.5 text-sm" value={r.defaut} onChange={(e) => majStyle(st.cle, { defaut: e.target.value })}>
                        {st.valeurs.filter((v) => choisies.includes(v.cle)).map((v) => <option key={v.cle} value={v.cle}>{v.nom}</option>)}
                      </select>
                    </label>
                    <label className="flex items-center gap-1 text-sm">
                      <input type="checkbox" checked={r.visibleClient !== false} onChange={(e) => majStyle(st.cle, { visibleClient: e.target.checked ? undefined : false })} />
                      Le client choisit
                    </label>
                    <button type="button" className="text-sm underline" onClick={() => setOuvert(ouvert === st.cle ? null : st.cle)}>
                      {choisies.length === st.valeurs.length ? "Toutes les valeurs" : `${choisies.length} valeur(s) sur ${st.valeurs.length}`}
                    </button>
                  </>
                )}
              </div>
              {r.offert && ouvert === st.cle && (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  {st.valeurs.map((v) => (
                    <label key={v.cle} className="flex items-center gap-1 text-sm">
                      <input type="checkbox" checked={choisies.includes(v.cle)} disabled={v.cle === r.defaut}
                        onChange={(e) => {
                          const n = e.target.checked ? [...choisies, v.cle] : choisies.filter((x) => x !== v.cle);
                          majStyle(st.cle, { valeurs: n.length === st.valeurs.length ? undefined : st.valeurs.map((x) => x.cle).filter((x) => n.includes(x)) });
                        }} />
                      {v.nom}
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>

      <section className="space-y-2">
        <h3 className="font-semibold">Finis offerts par défaut</h3>
        <p className="text-sm text-muted-foreground">Pour les rôles présents dans le gabarit ou la coquille. Aucun fini coché : tout le catalogue.</p>
        {r0.filter((r) => r.finis.length).map((ro) => {
          const r = roles[ro.role];
          const choisis = r.offerts ?? [];
          return (
            <div key={ro.role} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium">{ro.titre}</span>
                <label className="flex items-center gap-1 text-sm">Défaut
                  <select className="rounded border bg-background px-1 py-0.5 text-sm" value={r.defaut ?? ""} onChange={(e) => majRole(ro.role, { defaut: e.target.value || undefined })}>
                    <option value="">Celui du gabarit</option>
                    {ro.finis.filter((f) => !choisis.length || choisis.includes(f.cle)).map((f) => <option key={f.cle} value={f.cle}>{f.nom}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={r.visibleClient !== false} onChange={(e) => majRole(ro.role, { visibleClient: e.target.checked ? undefined : false })} />
                  Le client choisit
                </label>
                <button type="button" className="text-sm underline" onClick={() => setOuvert(ouvert === ro.role ? null : ro.role)}>
                  {choisis.length ? `${choisis.length} fini(s)` : "Tout le catalogue"}
                </button>
              </div>
              {ouvert === ro.role && (
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  {ro.finis.map((f) => (
                    <label key={f.cle} className="flex items-center gap-1 text-sm">
                      <input type="checkbox" checked={choisis.includes(f.cle)}
                        onChange={(e) => majRole(ro.role, { offerts: e.target.checked ? [...choisis, f.cle] : choisis.filter((x) => x !== f.cle) })} />
                      {f.nom}
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {amenagements.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-semibold">Aménagements intérieurs</h3>
          <p className="text-sm text-muted-foreground">
            Ce que vous installez : le client les choisit armoire par armoire en ouvrant une porte (seulement ceux qui vont dans l&apos;armoire).
            Décochez ce que vous n&apos;offrez pas.
          </p>
          <div className="rounded-md border p-3">
            <div className="grid gap-1 sm:grid-cols-2">
              {amenagements.map((a) => (
                <label key={a.cle} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={amOfferts.includes(a.cle)}
                    onChange={(e) => setAmOfferts((x) => (e.target.checked ? amenagements.map((y) => y.cle).filter((k) => k === a.cle || x.includes(k)) : x.filter((k) => k !== a.cle)))} />
                  {a.nom}
                </label>
              ))}
            </div>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={amVisible} onChange={(e) => setAmVisible(e.target.checked)} />
              Le client choisit (sinon : posés par l&apos;équipe seulement)
            </label>
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="font-semibold">Règles</h3>
        <p className="text-sm text-muted-foreground">La logique entre les options : une valeur impossible est grisée chez le client, avec la raison. Seules les règles de goût se désactivent.</p>
        {regles.map((r) => (
          <div key={r.id} className="rounded-md border p-3">
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" disabled={!r.desactivable} checked={!off.includes(r.id)}
                onChange={(e) => setOff((x) => (e.target.checked ? x.filter((y) => y !== r.id) : [...x, r.id]))} />
              <span>
                <span className="font-medium">{r.titre}</span> <span className="text-sm text-muted-foreground">({GENRES[r.genre] ?? r.genre})</span>
                <span className="block text-sm text-muted-foreground">{r.description}</span>
              </span>
            </label>
          </div>
        ))}
      </section>

      <Button type="button" onClick={enregistrer} disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
    </div>
  );
}
