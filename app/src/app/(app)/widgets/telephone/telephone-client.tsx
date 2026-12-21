"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Copy, Link2, Smartphone, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmer, montrerACopier } from "@/components/ui/confirmation";
import type { WidgetPose } from "@/lib/widgets/types";
import type { FormuleKwgt } from "@/lib/widgets/android";
import { creerLienWidgets, revoquerLienWidgets } from "./actions";

export interface ChoixWidget {
  pose: WidgetPose;
  titre: string;
  description: string;
}

export interface LienExistant {
  id: string;
  nom: string;
  widgets: string[];
  creeLe: string;
  dernierUsageLe: string | null;
}

interface LienCree {
  url: string;
  script: string | null;
  kwgt: FormuleKwgt[];
  origine: string;
}

const MAX = 6;

const quandQc = (iso: string) =>
  new Date(iso).toLocaleString("fr-CA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" });

async function copier(texte: string, quoi: string) {
  try {
    await navigator.clipboard.writeText(texte);
    toast.success(`${quoi} copié`);
  } catch {
    await montrerACopier(`Copier : ${quoi.toLowerCase()}`, texte);
  }
}

const ETAPES_IPHONE = [
  "Installez l'app gratuite « Scriptable » depuis l'App Store.",
  "Ci-dessous, cochez jusqu'à 6 widgets, puis touchez « Créer le lien ».",
  "Touchez « Copier le script Scriptable ». Ouvrez Scriptable → « + » en haut → collez → donnez-lui un nom (ex. CRM).",
  "Écran d'accueil : appui long → « + » → Scriptable → choisissez la taille → touchez le widget → Script : CRM. Paramètre (facultatif) : « 2 » ou « 1,3 » pour choisir les widgets montrés.",
];

const ETAPES_ANDROID = [
  "Installez « KWGT Kustom Widget Maker » depuis le Play Store (gratuit ; la version Pro n'est pas nécessaire ici).",
  "Créez le lien ci-dessous, puis posez un widget KWGT sur l'écran d'accueil (appui long → Widgets → KWGT) et touchez-le.",
  "Ajoutez un élément « Texte » par ligne ; dans son champ Texte, collez une formule ci-dessous (titre ou résumé du widget voulu).",
  "Dans « Touch » de l'élément : « Open link » vers l'adresse du CRM. Enregistrez. KWGT relit les données à son rythme (souvent 15 à 60 min).",
];

export function TelephoneClient({ choix, liens, retour }: { choix: ChoixWidget[]; liens: LienExistant[]; retour: string }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [choisis, setChoisis] = useState<string[]>(() => choix.slice(0, Math.min(3, MAX)).map((c) => c.pose.cle));
  const [nom, setNom] = useState("Mon téléphone");
  const [cree, setCree] = useState<LienCree | null>(null);

  function basculer(cle: string) {
    setChoisis((l) => (l.includes(cle) ? l.filter((x) => x !== cle) : l.length >= MAX ? l : [...l, cle]));
  }

  function creer() {
    const poses = choisis.map((cle) => choix.find((c) => c.pose.cle === cle)?.pose).filter((p): p is WidgetPose => !!p);
    if (!poses.length) return toast.error("Choisissez au moins un widget.");
    demarrer(async () => {
      const r = await creerLienWidgets(nom, poses);
      if (!r.ok || !("url" in r)) return void toast.error(("error" in r && r.error) || "Création impossible.");
      setCree({ url: r.url, script: r.script, kwgt: r.kwgt, origine: r.origine });
      toast.success("Lien créé : copiez-le maintenant, il ne sera plus montré.");
      router.refresh();
    });
  }

  async function revoquer(l: LienExistant) {
    const ok = await confirmer({
      titre: `Révoquer « ${l.nom} » ?`,
      message: "Le widget du téléphone qui l'utilise affichera « Lien invalide ». C'est définitif : il faudra créer un nouveau lien.",
      action: "Révoquer",
      destructif: true,
    });
    if (!ok) return;
    demarrer(async () => {
      const r = await revoquerLienWidgets(l.id);
      if (!r.ok) return void toast.error(("error" in r && r.error) || "Révocation impossible.");
      toast.success("Lien révoqué.");
      router.refresh();
    });
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-3 py-4">
      <div className="flex items-center gap-2">
        <Link href={retour} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Mes widgets
        </Link>
      </div>
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Smartphone className="h-5 w-5" /> Mes widgets sur l&apos;écran d&apos;accueil
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Le CRM est une application web : il ne peut pas poser lui-même un widget sur votre téléphone. On passe donc par une app
          gratuite qui lit un <strong>lien personnel en lecture seule</strong> : Scriptable sur iPhone, KWGT sur Android. Le lien
          montre seulement les widgets choisis, avec vos droits d&apos;aujourd&apos;hui ; vous pouvez le révoquer en tout temps.
        </p>
      </div>

      <section className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border bg-card p-3">
          <h2 className="mb-2 text-sm font-semibold">iPhone (Scriptable)</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm">{ETAPES_IPHONE.map((e) => <li key={e}>{e}</li>)}</ol>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <h2 className="mb-2 text-sm font-semibold">Android (KWGT)</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm">{ETAPES_ANDROID.map((e) => <li key={e}>{e}</li>)}</ol>
        </div>
      </section>

      <section className="space-y-3 rounded-lg border bg-card p-3">
        <h2 className="text-sm font-semibold">Créer un lien ({choisis.length} / {MAX} widgets)</h2>
        {choix.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Votre planche « téléphone » est vide : ajoutez d&apos;abord des widgets dans <Link href={retour} className="underline">Mes widgets</Link>.
          </p>
        ) : (
          <ul className="space-y-1">
            {choix.map((c) => {
              const coche = choisis.includes(c.pose.cle);
              return (
                <li key={c.pose.cle}>
                  <label className="flex cursor-pointer items-start gap-2 rounded-md p-1.5 hover:bg-muted">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={coche}
                      disabled={!coche && choisis.length >= MAX}
                      onChange={() => basculer(c.pose.cle)}
                    />
                    <span>
                      <span className="text-sm font-medium">{c.titre}</span>
                      {c.description ? <span className="block text-xs text-muted-foreground">{c.description}</span> : null}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input value={nom} onChange={(e) => setNom(e.target.value)} maxLength={60} className="max-w-xs" aria-label="Nom du lien" placeholder="Nom du lien (ex. iPhone de Marc)" />
          <Button type="button" onClick={creer} disabled={enCours || !choisis.length}>
            <Link2 className="mr-1 h-4 w-4" /> Créer le lien
          </Button>
        </div>
      </section>

      {cree ? (
        <section className="space-y-3 rounded-lg border border-warning-bord bg-warning-doux p-3">
          <p className="text-sm font-semibold">Copiez-le maintenant : ce lien ne sera plus jamais montré.</p>
          <p className="break-all rounded bg-background p-2 font-mono text-xs">{cree.url}</p>
          <div className="flex flex-wrap gap-2">
            {cree.script ? (
              <Button type="button" onClick={() => copier(cree.script as string, "Script Scriptable")}>
                <Copy className="mr-1 h-4 w-4" /> Copier le script Scriptable
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={() => copier(cree.url, "Lien")}>
              <Copy className="mr-1 h-4 w-4" /> Copier le lien
            </Button>
          </div>
          {cree.kwgt.length ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">Formules KWGT (Android) — adresse à mettre dans « Open link » : {cree.origine}</p>
              {cree.kwgt.map((f) => (
                <div key={f.numero} className="rounded bg-background p-2 text-xs">
                  <p className="font-medium">{f.numero}. {f.titre}</p>
                  {[["Titre", f.formuleTitre], ["Résumé", f.formuleResume]].map(([quoi, formule]) => (
                    <div key={quoi} className="mt-1 flex items-start gap-2">
                      <code className="flex-1 break-all">{formule}</code>
                      <button type="button" className="text-muted-foreground hover:text-foreground" aria-label={`Copier la formule ${quoi}`} onClick={() => copier(formule, `Formule ${quoi.toLowerCase()}`)}>
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-2 rounded-lg border bg-card p-3">
        <h2 className="text-sm font-semibold">Mes liens actifs</h2>
        {liens.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun lien pour l&apos;instant.</p>
        ) : (
          <ul className="divide-y">
            {liens.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{l.nom}</p>
                  <p className="text-xs text-muted-foreground">{l.widgets.join(" · ")}</p>
                  <p className="text-xs text-muted-foreground">
                    Créé le {quandQc(l.creeLe)} · {l.dernierUsageLe ? `lu le ${quandQc(l.dernierUsageLe)}` : "jamais lu"}
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => revoquer(l)} disabled={enCours}>
                  <Trash2 className="mr-1 h-4 w-4" /> Révoquer
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
